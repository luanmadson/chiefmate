// Live sessions: a conversation with an agent (Claude Code or Codex), for work done together with the owner while the
// crew works in the background. Each profile in "sessions" says which tool, where (a project, a library folder or a
// "cwd") and which blocks of the prompt builder open the conversation. Opening one puts the first message together
// (data/sessions/<id>.md) and records the session (data/sessions/<id>.json). Then, by default, the conversation goes
// on inside the app ("mode": "app"): every message of the owner is one turn of the tool run headless in the session's
// folder (claude -p, or codex exec), resuming the same session of the tool each time, with its text and actions kept
// in data/sessions/<id>.jsonl as they happen. With "window", it opens Windows Terminal (or PowerShell) in the folder,
// running "node src/cli.mjs session-run <id>", which starts the tool with that message; the app finds that window's
// processes by its command line. Ending a session stops its processes and everything under it.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, createWriteStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { denyRules, stepMcp, userClaudeExcludes } from './access.mjs';
import { attachmentAccess, deleteImages, imageFiles, moveImages, takeImages, withImages } from './attachments.mjs';
import { browserServers, isPlaywright, takeBrowser } from './browsers.mjs';
import { spawnBackground } from './background.mjs';
import { addRequest, chargeFolder, chargeProfile, chargeProject, chargeTurn, takeRequest, turnChanges } from './charge.mjs';
import { accountEnv, accountHome, accountLabel, codexAccount, findAccount, openingAccount, ownAccount, sessionAccount } from './accounts.mjs';
import { describeAction, environment, runClaude } from './claude.mjs';
import { allowedIn, checkBeforeStating, commandParts, commandWords, GH_API_WRITES, GH_READS, GH_WRITES, ruleCovers } from './ghrules.mjs';
import { askedRule, deniedPaths } from './codexguard.mjs';
import { fileRule } from './needs.mjs';
import { assistantView, assistantVoice, conversationLabel } from './assistant.mjs';
import { loadConfig } from './config.mjs';
import { cancelConsults, consultable, consultAddress, consulting, consultNewsText } from './consult.mjs';
import { recordSpend, spendEntry } from './consumption.mjs';
import { costActivity } from './costs.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { computer, formatBytes, processes, refreshProcesses } from './machine.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { openingFacts, refreshGithub } from './prcheck.mjs';
import { assembleBlocks, builderSettings, parseBlocks } from './prompts.mjs';
import { flushSessionNews, newsText, startSessionNews } from './sessionnews.mjs';
import { listRuns } from './store.mjs';
import { followConversation } from './resume.mjs';
import { cleanReply, replyField, withReply } from './reply.mjs';
import { codexEnvironment, codexNotice, codexPlan, codexServers, codexStepArgs, codexWindowsSandbox, guardWorks, powerShellDenied, powerShellNotice, signedIn, spawnable, toolCommand, watchPowerShell, where, windowsToolAdvice } from './tools.mjs';
import { ownerKeyFile, secretsFolder } from './owner.mjs';
import { installationNote, updating } from './update.mjs';
import { stopping } from './power.mjs';
import { clip, DATA, ensureDir, languageName, now, readJson, ROOT, slug, stamp, WORKSPACES, writeJson } from './util.mjs';
import { checkTerminals, findTerminalProfile, terminalContext, terminalLine } from './terminal.mjs';
import { memoryChangeWords } from './memory.mjs';
import { closeWork, docsFolder, FRESH_HOURS, findWorkProfile, holdsCrew, IDLE_MINUTES, keepWorkMemory, milestone, withoutMemory, pauseCrew, releaseWorkTree, staleWork, wakeWork, workContext, workStanding } from './worknow.mjs';
import { accountFor, outOfUsage, outReason } from './switch.mjs';
import { codexUsage, refreshCodexUsage } from './codexaccount.mjs';
import { completedCall, gitResult, operation, toolLabel } from './liveoutcomes.mjs';
import { keepOutOfGit } from './workspace.mjs';
import { liveGitResult, liveGitRule } from './livegit.mjs';
import { testInstructions, testNotice, testRemainder } from './livework.mjs';

// No new answer or turn starts while an update is installed or Chiefmate stops for the owner (src/power.mjs).
const held = () => updating() || stopping();

export { toolCommand, where };

const SESSIONS = path.join(DATA, 'sessions');
const TOOLS = ['claude', 'codex'];
// The longest first message passed whole on the command line (Windows allows about 32,000 characters in all).
// Past it, the agent is asked to read the file instead.
const MAX_PROMPT_ARG = 24_000;
const OPEN = ['login', 'starting', 'open'];

const recordFile = id => path.join(SESSIONS, `${id}.json`);
export const promptFile = id => path.join(SESSIONS, `${id}.md`);
// A session in a window: the instructions Claude Code adds to its own (managerSystem).
const systemFile = id => path.join(SESSIONS, `${id}.system.md`);
const validId = id => /^[\w.-]+$/.test(String(id ?? '')) && !String(id).includes('..');
export const readSession = id => (validId(id) ? readJson(recordFile(id), null) : null);
const saveSession = record => (writeJson(recordFile(record.id), { ...record, updated: now() }), record);

export function listSessions() {
  ensureDir(SESSIONS);
  return readdirSync(SESSIONS)
    .filter(f => f.endsWith('.json'))
    .map(f => readJson(path.join(SESSIONS, f), null))
    .filter(Boolean)
    .sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''));
}

/** The session a command line belongs to: the launcher's own ("cli.mjs session-run <id>"), else null. */
export function sessionIdOf(command) {
  const m = String(command ?? '').match(/cli\.mjs["']?\s+session-run\s+"?([\w.-]+)/i);
  return m ? m[1] : null;
}

// Windows Terminal's own processes: wt hands a window's command line on to the one it starts, which outlives that window,
// serving the others.
const TERMINAL_HOST = /^(windowsterminal|wt|openconsole)\.exe$/i;
/** The session whose window a process ({ name, cmd }) runs, never Windows Terminal's own process; else null. */
export const windowSessionOf = p => (TERMINAL_HOST.test(String(p?.name ?? '')) ? null : sessionIdOf(p?.cmd));

/**
 * The profiles: "sessions": { "<id>": { "name", "tool": "claude" | "codex", "project" or "library_folder"
 * ("<library>/<folder>"), "instructions": "<the profile's own text>", "prompt_blocks": ["..."], "model", "cwd",
 * "mcp": ["..."] } }. Then the automatic ones: for each project, one per tool the settings have no profile of for that
 * project (see autoProfiles).
 */
export function sessionProfiles(config = loadConfig()) {
  const configured = Object.entries(config.sessions ?? {}).map(([id, p]) => ({
    id, name: p?.name ?? id, tool: String(p?.tool ?? 'claude').toLowerCase(), project: p?.project ?? null, library_folder: p?.library_folder ?? null,
    instructions: typeof p?.instructions === 'string' && p.instructions.trim() ? p.instructions.trim() : null,
    prompt_blocks: (Array.isArray(p?.prompt_blocks) ? p.prompt_blocks : String(p?.prompt_blocks ?? '').split(',')).map(b => String(b).trim()).filter(Boolean),
    model: p?.model ?? null, cwd: p?.cwd ?? null, mcp: Array.isArray(p?.mcp) ? p.mcp.map(String) : [], auto: false,
    account: p?.account ? String(p.account) : null,
  }));
  return [...configured, ...autoProfiles(config, configured)];
}

/**
 * The automatic profiles, never written to the settings: "project-<id>-claude" and "project-<id>-codex", opened from
 * the project's page. They open in your own clone of the project and start with the project's block of the prompt
 * builder ("prompt_block") and the environment ("prompt_builder.environment"), when there is a copy of the builder.
 */
function autoProfiles(config, configured) {
  return Object.entries(config.projects ?? {}).flatMap(([id, p]) => TOOLS
    .filter(tool => !configured.some(x => (x.project === id && x.tool === tool) || x.id === `project-${id}-${tool}`))
    .map(tool => ({
      id: `project-${id}-${tool}`, name: `${p?.name ?? id} (${tool === 'codex' ? 'Codex' : 'Claude Code'})`, tool, project: id, library_folder: null,
      prompt_blocks: projectBlocks(config, p), model: tool === 'claude' ? config.default_model ?? null : null, cwd: null, mcp: [], auto: true,
    })));
}

/** A project's usual blocks of the prompt builder (its block and the environment), when there is a copy of the builder. */
function projectBlocks(config, project) {
  const { file, environment } = builderSettings(config);
  return file && existsSync(file) && project?.prompt_block ? [project.prompt_block, environment].filter(Boolean) : [];
}

/**
 * The external tools (MCP servers) of a session, as a step gets them: only those in "mcp_servers", released to its
 * project ("projects.<id>.mcp") or to its profile ("mcp"). session: a session's record, or a profile.
 */
export function sessionMcp(config, session) {
  const profileId = session.profile ?? session.id;
  const profile = sessionProfiles(config).find(p => p.id === profileId);
  return stepMcp(config, config.projects?.[session.project] ?? {}, { mcp: profile?.mcp ?? [] });
}

/** Whose a session's browser is (src/browsers.mjs): its project, or its own name for a folder outside the projects. */
const sessionBrowser = session => ({ project: session.project ?? null, owner: `session:${session.id}`, task: session.work?.subject || session.name, name: session.name, tree: session.work?.tree?.key });

/** Your own copy of a repository on this computer: the folder itself, or ~/Documents/GitHub/<repository name>. */
function ownCopy(repository) {
  const text = String(repository ?? '');
  if (!text) return null;
  if (!/^[a-z][\w+.-]*:\/\//i.test(text) && !/^[\w.-]+@/.test(text) && existsSync(text)) return text;
  const name = path.basename(text.replace(/[\\/]+$/, '')).replace(/\.git$/, '');
  const guess = name ? path.join(os.homedir(), 'Documents', 'GitHub', name) : null;
  return guess && existsSync(guess) ? guess : null;
}

/** Your own clone of a project (local_clone, or the repository's folder in Documents/GitHub), or null. */
export function projectClone(project) {
  const own = [project?.local_clone, ownCopy(project?.repository)].find(d => d && existsSync(d));
  return own ? path.resolve(own) : null;
}

/**
 * Where the session opens: "cwd" when given; for a project, your own clone (local_clone, or the repository's folder
 * in Documents/GitHub), never the crew's working copy, which is reset before every run; for a library folder, that
 * folder in your own clone of the library or, failing that, in Chiefmate's copy (read only: it is reset from GitHub).
 */
export function sessionFolder(config, profile) {
  const must = dir => {
    if (!existsSync(dir)) throw new Error(t('The folder of session "{name}" does not exist: {path}', { name: profile.name, path: dir }));
    return dir;
  };
  if (profile.cwd) return { dir: must(path.resolve(ROOT, profile.cwd)), copy: false };
  // The agent in charge only reads: without your clone, the crew's working copy will do.
  if (profile.charge) return { dir: chargeFolder(profile.project, projectClone(config.projects?.[profile.project])), copy: false };
  if (profile.project) {
    const project = config.projects?.[profile.project];
    if (!project) throw new Error(t('Unknown project: {id}', { id: profile.project }));
    const own = projectClone(project);
    if (!own) throw new Error(t('Session "{name}": set "cwd" to your own clone of the project. The working copy in workspaces/ belongs to the crew and is reset before every run.', { name: profile.name }));
    return { dir: own, copy: false };
  }
  if (profile.library_folder) {
    const [id, ...rest] = String(profile.library_folder).split(/[\\/]/).filter(Boolean);
    const library = config.library?.[id];
    if (!library) throw new Error(t('Unknown library: {id}', { id }));
    const own = [library.local_clone, ownCopy(library.repository)].find(d => d && existsSync(d));
    const base = own ?? path.join(WORKSPACES, '.library', id);
    return { dir: must(path.join(base, ...rest)), copy: !own };
  }
  throw new Error(t('Session "{name}" needs "project", "library_folder" or "cwd".', { name: profile.name }));
}

/** Whether a folder is Chiefmate's installation itself (the copy that runs). */
export const isInstallation = (dir, root = ROOT) => {
  const norm = d => path.resolve(String(d ?? '')).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(dir).toLowerCase() === norm(root).toLowerCase() : norm(dir) === norm(root);
};

/**
 * The first message: a short header, the profile's own text ("instructions") and the blocks of the prompt builder it
 * names, variables filled in. An automatic profile always has one: the header, the project's sentence "about" it and the
 * blocks found.
 */
export function sessionPrompt(config, profile, folder) {
  let built = null;
  if (profile.prompt_blocks.length) {
    const { file } = builderSettings(config);
    if (!file || !existsSync(file)) throw new Error(t('Session "{name}" uses blocks of the prompt builder, but there is no copy of it on this computer ("prompt_builder.file").', { name: profile.name }));
    // The automatic blocks the project turned off ("prompt_exclude") stay out of its sessions too.
    const off = config.projects?.[profile.project]?.prompt_exclude ?? [];
    built = assembleBlocks(parseBlocks(readFileSync(file, 'utf8')), profile.prompt_blocks, { language: config.language, off });
    if (!built.blocks.length && !profile.auto) throw new Error(t('None of the blocks of session "{name}" is in the prompt builder: {list}', { name: profile.name, list: profile.prompt_blocks.join(', ') }));
  }
  const lines = [
    `# ${profile.name}`,
    `A live session with ${config.owner || 'the owner'}, opened by Chiefmate on ${formatDateTime(new Date())}. Working folder: ${folder.dir}. Talk to ${config.owner || 'the owner'} in ${languageName(config.language || 'en')}.`,
  ];
  const project = profile.auto ? config.projects?.[profile.project] : null;
  if (project) lines.push(`Project: ${project.name ?? profile.project}${project.site ? ` (${project.site})` : ''}. ${project.about ?? ''}`.trim());
  if (folder.copy) lines.push("This folder is Chiefmate's read-only copy of a library: it is reset from GitHub, so anything changed here is lost. Read it; write only where the owner tells you.");
  // The free terminal says it among its rules (src/terminal.mjs).
  if (!profile.terminal && isInstallation(folder.dir)) lines.push(installationNote(config.owner || 'the owner'));
  if (profile.instructions) lines.push('', profile.instructions);
  if (built?.text) lines.push('', built.text);
  return { text: lines.join('\n'), blocks: built?.blocks ?? [], details: built?.details ?? [], missing: built?.missing ?? [], unresolved: built?.unresolved ?? [], blocksGiven: !!built || !!project || !!profile.instructions };
}

/** Chiefmate's command line, with the installation's full path: it works from any folder. */
export function cliCommand() {
  const cli = path.join(ROOT, 'src', 'cli.mjs').replaceAll('\\', '/');
  return `node ${/\s/.test(cli) ? `"${cli}"` : cli}`;
}

/** What the agent's commands get: the session they come from, so a message to the manager is marked as its own. */
export const sessionEnv = id => ({ CHIEFMATE_SESSION: id });

// Claude Code's own agent tools: they see only this session's agents, never Chiefmate's manager, so a live session that
// tried them concluded the manager did not exist. Refused in every live session (the manager's address says why).
export const LIVE_REFUSED = ['ListAgents', 'SendMessage'];

/**
 * The manager's fixed address, in the instructions of every live session (managerSystem, on every turn, so it outlives
 * a long conversation's summaries and a resume): the command (with the session's id) and when to use it, and the rule
 * to report any defect of Chiefmate on its own. Nothing of it is written in the project's folder: the command talks to
 * Chiefmate on this computer, and its records stay in Chiefmate's data folder. A session of a project also gets its
 * crew and the command to consult one of them (src/consult.mjs); member: the session's own member ("Work now"), left
 * out of that list.
 */
export function managerAddress(config, id, { project = null, member = null } = {}) {
  const owner = config.owner || 'the owner';
  const cli = cliCommand();
  return [
    `Chiefmate's manager (the agent that coordinates the crew and answers to ${owner}) is reached only with \`${cli} chat say --from ${id} "<message>"\` (it works from this folder): to report a problem, ask something of the crew or tell it what ${owner} asked. Claude Code's ListAgents/SendMessage do not reach the manager: use chat say. They see only this session's own agents (the "chiefmate-…" sessions in Claude Code's session list are short-lived turns, not the manager), and Chiefmate refuses them here: never conclude from them that the manager is not there. Your message reaches it marked as this session's, not ${owner}'s, and it is never taken as an order from ${owner}. In the Chiefmate app, its answer comes back into this conversation by itself, marked as the manager's answer: when you need it to go on, say so and end your turn, and never ask ${owner} to relay it. The changes to this project's runs, pull requests and board (by the manager, ${owner} or Chiefmate: a merge, a run canceled, held, edited or finished) reach you there as Chiefmate's notices at the start of your next turn: they are the latest state.`,
    `When you notice an error or failure of Chiefmate or of the communication between agents (a notice that never came, outdated information, a Chiefmate command that failed, a missing instruction), report it on your own at once, without waiting for ${owner} to ask: \`${cli} defect report --from ${id} "<what happened>. Expected: <what should have happened>."\` One report per defect, then go on with your work.`,
    consultAddress(config, id, project, { cli, member }),
  ].filter(Boolean).join('\n');
}

function moveInstructions(config, session) {
  const p = config.projects?.[session.project];
  if (process.platform !== 'win32' || session.mode !== 'app' || !session.work || session.work.tree ||
      p?.deliver !== 'local' || !p.local_clone || session.cwd !== p.local_clone || path.dirname(session.cwd) !== path.join(os.homedir(), 'Documents')) return '';
  return '\n\nTo propose a batch move of ordinary documents outside your project, use the app card only. Stay within one existing non-project folder directly under Documents. In your own ignored .tmp, write UTF-8 JSON like {"folder":"Archive","moves":[{"from":"Inbox/A.pdf","to":"Bills/A.pdf"}]}. List each file (up to 5000), keep its name, use existing folders, no scripts, credentials, technical files, links or overwrites. Never commit this list. Name it .tmp/file-moves-<sha256>.json with the lowercase SHA-256 of the exact bytes. Explain the scope and end your answer with [file-moves:<sha256>] alone on the last line, replacing <sha256> with the hash. Only the local owner can review and apply that batch. Never move it yourself or infer success from a message. Chiefmate reports the result on your next turn.';
}

/**
 * The manager's address as the session's instructions carry it on every turn (Claude Code's appended system prompt,
 * Codex's developer instructions), with the rule to check where work stands before stating it (checkBeforeStating):
 * Claude Code records them on the first turn and renders them again after each summary of the conversation, so they
 * hold for the whole session; and how to give the owner a file of this computer (fileRule, src/needs.mjs). The agent in
 * charge has its own (chargeSystem).
 */
export const managerSystem = (config, session) => `## Chiefmate's manager (this holds for the whole session)\n\n${managerAddress(config, session.id, { project: session.project ?? null, member: session.work ? session.member : null })}\n\n${checkBeforeStating(config.owner || 'the owner')}\n\n## Files for ${config.owner || 'the owner'}\n\n${fileRule(config, session.project ?? null)}${moveInstructions(config, session)}`;

/** The first message's line on the manager: the command, and where the rest is (managerSystem), said once. */
export function managerPointer(config, id) {
  return `Chiefmate's manager is reached with \`${cliCommand()} chat say --from ${id} "<message>"\`; Claude Code's ListAgents/SendMessage do not reach it. This address, the rule to report Chiefmate's defects and the crew you may consult are in your standing instructions, for the whole session.`;
}

/** The first message, with the manager's line at its end (managerPointer). */
export const withManager = (text, config, id) => `${String(text ?? '').trimEnd()}\n\n${managerPointer(config, id)}`;

/**
 * The free terminal's own (src/terminal.mjs): Claude Code's default permission mode, whatever the folder's settings
 * say, so the owner approves each action in its prompts (except GitHub's reads, windowPermissions), and only the rules
 * that keep the claude.ai reading's browser profile, the owner's key and the secrets folder away from its file tools,
 * with the tools every live session is refused (LIVE_REFUSED).
 */
export const terminalLimits = (data = DATA) => ['--permission-mode', 'default', '--disallowedTools', ...LIVE_REFUSED,
  ...denyRules(path.join(data, 'browser-profile')), ...denyRules(ownerKeyFile(path.join(data, 'security')), false), ...denyRules(secretsFolder(data))];

/**
 * The permission rules of a Claude Code window (the free terminal and a session in a window of its own), where the
 * owner approves each action: the state of pull requests and gh api's reads run without asking, so the agent checks
 * where work stands by itself; gh api with an option that writes (GH_API_WRITES) still asks, and so does everything
 * else the folder's settings don't allow.
 */
export const windowPermissions = () => ({ allow: [...GH_READS], ask: [...GH_API_WRITES] });

/** Codex's option that adds instructions to its own (its developer instructions), as TOML text: given on every turn. */
export const codexInstructions = text => (text ? ['-c', `developer_instructions=${JSON.stringify(text)}`] : []);

/**
 * The tool's arguments, the first message last. Claude Code starts without the user's own configuration, as the
 * crew's steps do (no user settings, hooks, plugins, skills, ~/.claude/CLAUDE.md or MCP servers of their own), with
 * the external tools released to the session (see sessionMcp).
 * Codex in a window keeps its own configuration (~/.codex; in the app it runs without it, codexArgs): it gets the folder
 * (-C) and the model.
 * A Claude Code window with its own conversation id (session.toolSession) starts it (--session-id), or, with resume,
 * carries it on (--resume) after the computer restarted. The owner's free terminal (session.terminal) adds its own
 * (terminalLimits); any other refuses only LIVE_REFUSED. Both run GitHub's reads without asking (windowPermissions). system: the instructions added to the tool's own (Claude
 * Code: the file's path; Codex: the text), the manager's address (managerSystem).
 */
export function sessionArgs(session, config, prompt, servers = sessionMcp(config, session).servers, { resume = false, system = null } = {}) {
  const first = prompt ? [prompt] : [];
  if (session.tool === 'codex') return [...(session.model ? ['-m', session.model] : []), ...codexInstructions(system), '-C', session.cwd, ...first];
  const settings = { claudeMdExcludes: userClaudeExcludes(), permissions: windowPermissions() };
  if (config.attribution === false) Object.assign(settings, { includeCoAuthoredBy: false, attribution: { commit: '', pr: '' } });
  // --mcp-config and --disallowedTools take a list: the options after them end it, so the message is not read as one more.
  return [
    '--setting-sources', 'project,local', '--strict-mcp-config', ...(session.terminal ? terminalLimits() : ['--disallowedTools', ...LIVE_REFUSED]),
    ...(system ? ['--append-system-prompt-file', system] : []), '--mcp-config', JSON.stringify({ mcpServers: servers }),
    ...(session.model ? ['--model', session.model] : []), '--settings', JSON.stringify(settings),
    ...(session.toolSession ? [resume ? '--resume' : '--session-id', session.toolSession] : []), ...first,
  ];
}

/** A profile by id: one of sessionProfiles, or a project's conversation with its agent in charge (src/charge.mjs). */
function findProfile(config, profileId) {
  const project = chargeProject(profileId);
  if (project && config.projects?.[project]) return chargeProfile(config, project);
  const work = findWorkProfile(config, profileId);
  if (work) return { ...work, prompt_blocks: projectBlocks(config, config.projects[work.project]) };
  const terminal = findTerminalProfile(config, profileId);
  if (terminal) return { ...terminal, prompt_blocks: projectBlocks(config, config.projects?.[terminal.project]) };
  return sessionProfiles(config).find(p => p.id === profileId);
}

/** A project's profile for a tool: its own in "sessions", else the automatic one. */
export function profileFor(config, projectId, tool) {
  if (!config.projects?.[projectId]) throw new Error(t('Unknown project: {id}', { id: projectId }));
  if (!TOOLS.includes(tool)) throw new Error(t('Choose Claude Code or Codex.'));
  const all = sessionProfiles(config);
  const profile = all.find(p => p.project === projectId && p.tool === tool && !p.auto) ?? all.find(p => p.id === `project-${projectId}-${tool}`);
  if (!profile) throw new Error(t('Unknown session profile: {id}', { id: `project-${projectId}-${tool}` }));
  return profile.id;
}

/**
 * What a profile would open, without opening anything: { profile, folder, prompt }. With "prompt" (written in the
 * app's prompt builder), that text is the first message, as it is.
 */
export function planSession(config, profileId, { prompt: written = null } = {}) {
  const profile = findProfile(config, profileId);
  if (!profile) throw new Error(t('Unknown session profile: {id}', { id: profileId }));
  if (!TOOLS.includes(profile.tool)) throw new Error(t('Session "{name}": "tool" must be "claude" or "codex".', { name: profile.name }));
  if (profile.work) throw new Error(t('"Work now" opens only from the button on the project\'s page.'));
  if (profile.terminal) throw new Error(t('The free terminal opens only from its button, its desktop shortcut or its command, run by the owner.'));
  const folder = sessionFolder(config, profile);
  const text = String(written ?? '').trim();
  // The conversation with the agent in charge starts with the owner's first message: its role comes every turn.
  if (profile.charge) return { profile, folder, prompt: { text: `# ${profile.name}`, blocks: [], missing: [], unresolved: [], blocksGiven: false } };
  const prompt = text ? { text, blocks: [], missing: [], unresolved: [], blocksGiven: true, written: true } : sessionPrompt(config, profile, folder);
  // An automatic profile's opening (the project's context, its blocks) asks nothing, and says so: one had its agent
  // answer with a question in the owner's words, then take it as the owner's. A profile of the settings keeps its own.
  if (!text && profile.auto && prompt.blocksGiven) prompt.text = `${prompt.text}\n\n${waitLine(config)}`;
  return { profile, folder, prompt };
}

/** The end of a session's first message that asks nothing: the agent says it is ready and waits for the owner. */
export const waitLine = config => {
  const owner = config.owner || 'the owner';
  return `## Now\nThis opening asks nothing. With no message from ${owner} after it, answer only that you are ready, in one short line, and wait for theirs. Never write a message in ${owner}'s place, nor guess what they will ask.`;
};

// Resolve a library in this checkout when it shares the project repository. With no replacement, omit that
// library from extra write grants. Its files are already inside the worktree's writable root.
function libraryForWork(tree, replacement = null) {
  if (!tree?.clone) return projectClone;
  return library => {
    const clone = projectClone(library);
    return clone && path.relative(clone, tree.clone) === '' ? replacement : clone;
  };
}

/**
 * What a "Work now" session would open (src/worknow.mjs): its profile, the folder chosen (the owner's clone or a
 * separate copy) and the first message, the project's blocks followed by its context. where: { dir, copy, crew }.
 */
export function planWork(config, profileId, where) {
  const profile = findProfile(config, profileId);
  if (!profile?.work) throw new Error(t('Unknown session profile: {id}', { id: profileId }));
  const folder = { dir: where.dir, copy: false };
  const base = sessionPrompt(config, profile, folder);
  const context = workContext(config, profile.project, profile, where, { cloneOf: libraryForWork(where.tree, where.dir), sessions: listSessions() });
  return { profile, folder, prompt: { ...base, text: `${base.text}\n\n${context}`, blocksGiven: true } };
}

/**
 * What the owner's free terminal would open (src/terminal.mjs): its profile, the folder (the owner's clone, or
 * Chiefmate's installation for Chiefmate itself) and the first message, the project's blocks followed by its context.
 * where: { dir, chiefmate, crew }.
 */
export function planTerminal(config, profileId, where) {
  const profile = findProfile(config, profileId);
  if (!profile?.terminal) throw new Error(t('Unknown session profile: {id}', { id: profileId }));
  const folder = { dir: where.dir, copy: false };
  const base = sessionPrompt(config, profile, folder);
  const context = terminalContext(config, profile.project, where, { cloneOf: projectClone, sessions: listSessions(), cli: cliCommand() });
  return { profile, folder, prompt: { ...base, text: `${base.text}\n\n${context}`, blocksGiven: true } };
}

/** Whether Codex is signed in ("codex login status" succeeds). */
const codexSignedIn = () => signedIn('codex');

/**
 * Opens a window of its own running "node src/cli.mjs <args>" in a folder: Windows Terminal when there is one, else
 * PowerShell. Returns which. The arguments are ids (letters, digits, "_", "." and "-"): they need no quoting.
 */
export function openConsole(name, cwd, args, onError = error => console.error(error.message)) {
  const cli = path.join(ROOT, 'src', 'cli.mjs');
  const title = `Chiefmate: ${name}`.replace(/[^\p{L}\p{N} .:_()-]/gu, '').slice(0, 60);
  const options = { cwd, detached: true, stdio: 'ignore' };
  const terminal = process.platform === 'win32' ? where('wt')[0] : null;
  if (terminal) {
    spawn(terminal, ['-w', 'new', 'new-tab', '--title', title, '-d', cwd, process.execPath, cli, ...args], options).once('error', onError).unref();
    return 'terminal';
  }
  const quote = s => `'${String(s).replaceAll("'", "''")}'`;
  const command = `$Host.UI.RawUI.WindowTitle = ${quote(title)}; & ${quote(process.execPath)} ${quote(cli)} ${args.map(quote).join(' ')}`;
  // "start" gives PowerShell a console window of its own. The line is written as cmd.exe reads it (no double quotes inside).
  spawn('cmd.exe', [`/d /c start "" powershell.exe -NoLogo -NoProfile -Command "${command}"`], { ...options, windowsHide: true, windowsVerbatimArguments: true }).once('error', onError).unref();
  return 'powershell';
}

/**
 * A window where the owner signs in to a Claude account ("cli.mjs account-login <id> --window": Claude Code's own
 * sign-in, in the browser), from the app's Usage section. dryRun: only what it would run.
 */
export function openAccountLogin(config, id, { dryRun = false } = {}) {
  const account = findAccount(config, id);
  if (!id || account.missing) throw new Error(t('Unknown Claude account: {id}', { id: String(id ?? '') }));
  const args = ['account-login', account.id, '--window'];
  if (dryRun) return { account: account.id, args, opened: null };
  return { account: account.id, args, opened: openConsole(t('Sign in to {name}', { name: account.name }), ROOT, args) };
}

/** Opens the session's window. */
const openWindow = session => openConsole(session.name, session.cwd, ['session-run', session.id]);

function launch(session) {
  if (session.mode === 'app') {
    // In the app: the first message is the first turn; without one, the session waits for the owner's.
    Object.assign(session, { status: 'open', started: now(), queue: [
      ...(session.firstMessage ? [{ id: 'first', first: true, text: readFileSync(promptFile(session.id), 'utf8').trim(), at: now() }] : []),
      ...(session.queue ?? []),
    ] });
    saveSession(session);
    deliverSession(session.id);
    return readSession(session.id) ?? session;
  }
  Object.assign(session, { status: 'starting', started: now(), window: openWindow(session) });
  return saveSession(session);
}

/**
 * The Claude account a new session of a profile opens on: { account, spare } (none for Codex). Its account out (the
 * plan's usage ran out, or no one signed in): another one with usage left this time, told in one line ("spare"); one set
 * on purpose (a project's own, the profile's, the owner's choice) never: it throws, and the session doesn't open. Nor
 * does it on an API account.
 */
export function accountToOpen(config, profile, chosen = null) {
  const account = profile.tool === 'claude' ? openingAccount(config, profile, chosen) : null;
  if (!account) return { account: null, spare: null };
  if (account.api) throw new Error(t('{account} is an API account: live sessions never run on it, only the steps of the projects put on it.', { account: account.name }));
  // the Codex account refuses it (accountEnv): Claude Code never runs there
  accountEnv(account);
  const own = ownAccount(config, profile, chosen);
  const pick = accountFor(account, { config, own });
  if (pick.out && own) {
    throw new Error(t('The Claude account {account} {why}: the session did not open. {name} keeps to its own account and never moves to another one by itself.', { account: accountLabel(account), why: outReason(pick.out), name: profile.project ? config.projects?.[profile.project]?.name ?? profile.project : profile.name }));
  }
  if (!pick.spare) return { account, spare: null };
  return { account: pick.account, spare: t('The account {from} {why}: this session opens on {to} and stays on it.', { from: accountLabel(account), why: outReason(pick.out), to: accountLabel(pick.account) }) };
}

// Store this choice at creation. Existing conversations, including those waiting for
// their first message, keep their policy across restarts and resumes.
export const newCodexSession = (profile, folder) =>
  profile.tool === 'codex' && !profile.charge && !folder.copy ? { codexAutoReview: true } : {};

/**
 * Opens a session from a profile: writes its first message and record, and starts it, in the app (the default) or,
 * with "window", in a window of its own. A profile has one app session per checkout: opening it again gives
 * that one ("existing"). When Codex is not signed in, asks the owner to sign in (as a step's "needs-you" does) and
 * starts the session once that is done. message: the owner's, sent with the first message, in the app (a "Work now"
 * conversation started again clean, src/worknow.mjs; "from": the one before, where its images were uploaded).
 */
export async function openSession(profileId, { origin = 'app', prompt: written = null, window = false, work = null, terminal = null, account: chosen = null, message = null, config = loadConfig() } = {}) {
  const found = findProfile(config, profileId);
  // "Work now" opens only from the owner's click on the project's page (openWork in src/worknow.mjs), in the app; the
  // owner's free terminal only through openTerminal (src/terminal.mjs), in a window.
  if (found?.work && (!work || window || written)) throw new Error(t('"Work now" opens only from the button on the project\'s page.'));
  if (found?.terminal && (!terminal || written)) throw new Error(t('The free terminal opens only from its button, its desktop shortcut or its command, run by the owner.'));
  // A project's session opens with its real state: its pull requests read on GitHub now, at most a few seconds
  // (src/prcheck.mjs); one already open in the app is given back at once.
  // Worktree conversations share the tool profile, never the tool session or the approvals.
  const matches = s => s.profile === found?.id && s.mode === 'app' && OPEN.includes(s.status) && s.work?.tree?.key === work?.tree?.key;
  const already = !window && !terminal && listSessions().some(matches);
  if ((found?.work || found?.terminal || found?.charge) && found.project && !already) await openingFacts(config, found.project, { member: found.work ? found.member : null });
  const { profile, folder, prompt } = terminal ? planTerminal(config, profileId, terminal) : work ? planWork(config, profileId, work) : planSession(config, profileId, { prompt: written });
  if (profile.charge && (window || written)) throw new Error(t('The conversation with the agent in charge happens only here in the app.'));
  const mode = window || terminal ? 'window' : 'app';
  const open = mode === 'app' ? listSessions().find(matches) : null;
  if (open && written) throw new Error(t('"{name}" already has a session open in the app. Write to it, or end it before opening another one with this prompt.', { name: profile.name }));
  if (open) return { ...open, existing: true };
  // Resolved here and kept in the record: the window (Windows Terminal) doesn't get Chiefmate's environment.
  const command = toolCommand(profile.tool);
  // The Claude account it runs on, kept for its whole life (its conversation is in that account's configuration).
  const { account, spare } = accountToOpen(config, profile, chosen);
  ensureDir(SESSIONS);
  const base = `${stamp()}-${slug(profile.id)}`;
  let id = base;
  for (let n = 2; existsSync(recordFile(id)); n++) id = `${base}-${n}`;
  // The agent in charge has no command line: it reaches the manager with its requests (src/charge.mjs).
  writeFileSync(promptFile(id), `${profile.charge ? prompt.text : withManager(prompt.text, config, id)}\n`);
  // The owner's message ("from": the conversation it was written to), with its images.
  const { from, ...said } = message ?? {};
  if (message) moveImages(`session/${from}`, `session/${id}`, said.images);
  const session = {
    id, profile: profile.id, name: profile.name, tool: profile.tool, project: profile.project, library_folder: profile.library_folder,
    cwd: folder.dir, readOnlyCopy: folder.copy, model: profile.model ?? (profile.tool === 'claude' ? config.default_model ?? null : null), command, blocks: prompt.written ? ['(written in the prompt builder)'] : prompt.blocks, missing: prompt.missing,
    // In a window, the first message always goes: it carries the manager's line (in the app, it goes with the owner's first message).
    firstMessage: prompt.blocksGiven || (mode === 'window' && !profile.charge),
    origin, created: now(), status: 'starting', requests: [], mode, ...(account ? { account: account.id } : {}), ...(profile.charge ? { charge: true, member: profile.member } : {}),
    ...(profile.work ? { member: profile.member, memberName: profile.memberName, memberRole: profile.memberRole, work: {
      ...(work.tree ? { tree: work.tree } : {}), ...(work.previous ? { previous: work.previous } : {}), ...(work.requestKey ? { requestKey: work.requestKey } : {}),
      ...(work.subject ? { subject: work.subject } : {}), copy: !!work.copy, held: [], crew: (work.crew ?? []).map(c => c.run), ...(work.pause ? { pauseAfter: (work.crew ?? []).map(c => c.run), titles: Object.fromEntries((work.crew ?? []).map(c => [c.run, c.title])) } : {}) } } : {}),
    // The owner's free terminal: the crew's runs it holds, whether the owner let the crew go on, and its summary later.
    ...(profile.terminal ? { terminal: { chiefmate: !!terminal.chiefmate, held: [], titles: {} } } : {}),
    // The tool's own session: Claude Code's is chosen here (--session-id), Codex gives its thread id on the first turn.
    ...(mode === 'app' ? { ...newCodexSession(profile, folder), toolSession: profile.tool === 'claude' ? randomUUID() : null, turns: 0, queue: message ? [said] : [], allowed: [] } : {}),
    // In a window, Claude Code's own id too: after a restart of the computer, the window opens again in that conversation.
    ...(mode === 'window' && profile.tool === 'claude' ? { toolSession: randomUUID() } : {}),
  };
  // The scratch folder and Playwright's files stay out of git in the session's clone too (a folder outside one: nothing).
  if (folder.dir) await keepOutOfGit(folder.dir).catch(() => {});
  if (profile.tool === 'codex' && !(await codexSignedIn())) {
    const what = t('Sign in to Codex for the session "{name}": run "codex login" in a terminal (it opens your browser). The session opens by itself once you are signed in.', { name: profile.name });
    session.status = 'login';
    session.requests.push({ id: id.slice(-8), what, check: 'codex login status', status: 'open', at: now() });
    saveSession(session);
    notify(t('Needs you: {title}', { title: profile.name }), what, 'chiefmate:operations', { urgent: true });
    reportEvent('needs_you', `The live session "${profile.name}" (Codex) waits for the owner to sign in to Codex ("codex login" in a terminal); it opens by itself afterwards.`);
    return session;
  }
  if (spare) note(id, spare);
  return launch(session);
}

/** In the session's window: starts the tool with the first message and waits for it to end. */
export async function runSession(id) {
  const session = readSession(id);
  if (!session) throw new Error(t('Session not found.'));
  const config = loadConfig();
  const tool = session.command?.command ? session.command : toolCommand(session.tool);
  let prompt = null;
  // Claude Code on the session's account, in that account's folder now (src/accounts.mjs); the window keeps that folder
  // until it closes (configDir), and Chiefmate reads its conversation there.
  const account = session.tool === 'claude' ? sessionAccount(config, session) : null;
  const folder = account && !account.missing ? accountHome(account, os.homedir()) : null;
  // Opened again after the computer restarted: Claude Code carries on its conversation when it was saved, brought into
  // the account's folder first when it is elsewhere (the account moved to a folder of its own meanwhile).
  const resume = !!session.reopened && (folder ? followConversation(session.toolSession, account, { from: session.configDir ?? null, config }).status !== 'missing' : savedConversation(session));
  if (session.firstMessage && !resume) {
    const text = readFileSync(promptFile(id), 'utf8').trim();
    prompt = text.length <= MAX_PROMPT_ARG ? text : `Read the file ${promptFile(id)} whole and follow it: it opens this session.`;
  }
  saveSession({ ...session, status: 'open', pid: process.pid, opened: now(), ...(folder ? { configDir: folder } : {}) });
  console.log(`Chiefmate: ${session.name} (${session.tool}) in ${session.cwd}\n`);
  process.on('SIGINT', () => {}); // Ctrl+C belongs to the agent
  // Claude Code on the session's account (src/accounts.mjs): its CLAUDE_CONFIG_DIR, never another account in its place.
  const env = session.tool === 'claude' ? environment({ ...sessionEnv(id), ...accountEnv(account) }) : codexEnvironment(sessionEnv(id));
  // The manager's address in the tool's instructions: Claude Code reads it from a file, Codex as text.
  const standing = managerSystem(config, session);
  if (session.tool === 'claude') writeFileSync(systemFile(id), standing);
  const system = session.tool === 'claude' ? systemFile(id) : standing;
  const child = spawn(tool.command, [...tool.prefix, ...sessionArgs(session, config, prompt, browserServers(config, sessionMcp(config, session).servers, sessionBrowser(session)), { resume, system })], {
    cwd: session.cwd, stdio: 'inherit', env,
  });
  const code = await new Promise(resolve => {
    child.on('error', error => {
      console.error(error.message);
      resolve(-1);
    });
    child.on('exit', c => resolve(c ?? 0));
  });
  const latest = readSession(id) ?? session;
  if (latest.status !== 'ended') saveSession({ ...latest, status: 'ended', ended: now(), exitCode: code });
  if (session.terminal) console.log(`\n${t("Chiefmate reads this conversation and gives the manager its summary; the crew's tasks held for it go back to the queue.")}`);
  if (code !== 0) {
    // Leave the window open long enough to read what went wrong.
    console.log(`\n${session.tool} ended with code ${code}. Press Enter to close.`);
    await new Promise(resolve => process.stdin.once('data', resolve));
  }
  process.exit(0);
}

/**
 * Whether Claude Code saved the conversation of a session in a window (its file under the projects folder of the
 * configuration it ran in: the folder recorded when it opened, else its account's, ~/.claude or the account's
 * CLAUDE_CONFIG_DIR, whatever folder name Claude Code gave it), so it can be carried on.
 */
export function savedConversation(session, home = session.configDir ?? accountHome(sessionAccount(undefined, session), os.homedir())) {
  if (session.tool !== 'claude' || !/^[\w-]+$/.test(session.toolSession ?? '')) return false;
  const projects = path.join(home, 'projects');
  try {
    return readdirSync(projects).some(dir => existsSync(path.join(projects, dir, `${session.toolSession}.jsonl`)));
  } catch {
    return false;
  }
}

/**
 * After the computer restarted (a restart from Chiefmate, or a power cut or crash): the sessions in a window still open
 * then lost their window. Each opens again in its folder: Claude Code in the same conversation when it was saved, else
 * (and Codex, which can't be pointed at its own) a new one with the first message. Only on Windows. boot: when the computer started (ms). dryRun: only the ids. Returns the ids.
 */
export function reopenWindows(boot, { dryRun = false } = {}) {
  if (process.platform !== 'win32' && !dryRun) return [];
  const lost = listSessions().filter(s => s.mode === 'window' && ['starting', 'open'].includes(s.status) && Date.parse(s.opened ?? s.started ?? s.created) < boot);
  if (dryRun) return lost.map(s => s.id);
  for (const s of lost) {
    try {
      saveSession({ ...s, status: 'starting', started: now(), reopened: now(), pid: null, window: openWindow(s) });
    } catch (error) {
      console.error('Sessions:', error.message);
    }
  }
  return lost.map(s => s.id);
}

/**
 * Ends a session: stops its turn going on (in the app) or its window's process, and everything they started. fresh: a
 * "Work now" conversation quiet for a day, ended as the owner comes back to it (src/worknow.mjs): it returns once its
 * summary is kept, for the new conversation to start from it.
 */
export async function endSession(id, { fresh = false, switched = null } = {}) {
  const session = readSession(id);
  if (!session) throw new Error(t('Session not found.'));
  // A consultation going on for it stops: its entry says the session ended (src/consult.mjs).
  cancelConsults({ session: id });
  if (session.mode === 'app') {
    const turn = live.get(id);
    if (turn) {
      turn.ending = true;
      turn.cancel();
    }
    for (const r of session.requests ?? []) if (r.status === 'open') Object.assign(r, { status: 'canceled', done: now() });
    if (OPEN.includes(session.status)) {
      note(id, fresh ? t('This conversation had been quiet for over {hours} hours: it ended with its summary, and a new one started clean from it.', { hours: FRESH_HOURS })
        : switched ? t('You chose to work with {name} now: this session ended with its summary, and the new one starts from it. Its history stays here.', { name: switched })
          : t('You ended the session. Its history stays here; Resume carries on in the same conversation.'));
    }
    const ended = saveSession({ ...session, status: 'ended', ended: now(), endedBy: 'owner', queue: [], working: null, paused: null, usageWait: null });
    // "Work now": the summary for the next conversation, the manager told and the crew's paused runs back in the queue.
    if (session.work && OPEN.includes(session.status)) {
      const closing = closeWork(id, { fresh }).catch(error => console.error('Work now:', error.message));
      if (fresh || switched) await closing;
      // A running tool may still be closing its files. In that case keep the folder for review.
      if (session.work.tree && !fresh && !switched && !turn) {
        const released = await releaseWorkTree(id).catch(() => false);
        return { ...ended, released };
      }
    }
    return ended;
  }
  if (OPEN.includes(session.status) && process.platform === 'win32') {
    const { list } = await processes(0);
    // Its window's own processes only: stopping Windows Terminal's would close every window it serves.
    for (const p of list.filter(x => windowSessionOf(x) === id)) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true });
    refreshProcesses();
  }
  for (const r of session.requests ?? []) if (r.status === 'open') Object.assign(r, { status: 'canceled', done: now() });
  return saveSession({ ...session, status: 'ended', ended: session.ended ?? now(), endedBy: 'owner' });
}

// ---------- In the app: the conversation, turn by turn ----------

// Claude Code's tools in a session in the app: reading, editing and the terminal, with no prompt to ask first.
const APP_TOOLS = ['Read', 'Glob', 'Grep', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Bash', 'TodoWrite', 'WebSearch', 'WebFetch', 'Agent', 'Task'];
// What leaves this computer or changes where it goes: Claude Code refuses the commands these rules cover until the
// owner allows them in the app (a permission request). gh pr and gh repo by action (GH_WRITES): reading a pull request
// or a repository (gh pr view, list, diff, checks, status; gh repo view, list) needs no permission.
export const ASK_FIRST = ['Bash(git push:*)', ...GH_WRITES, 'Bash(git remote:*)'];

// The longest a turn may work before it is stopped.
const TURN_MINUTES = 180;

export const historyFile = id => path.join(SESSIONS, `${id}.jsonl`);
const rawLog = id => path.join(SESSIONS, `${id}.raw.jsonl`);

// The turns going on: id -> { since, pid, cancel, last: { at, text }, ending }.
const live = new Map();

/** The processes of the turns going on, as [pid, session id], so the reading of this computer counts their memory. */
export const appSessionPids = () => [...live].filter(([, l]) => l.pid).map(([id, l]) => [l.pid, id]);

/** Adds an entry to a session's history: { at, kind: owner | say | action | note | permission, text, ... }. */
function remember(id, entry) {
  appendFileSync(historyFile(id), `${JSON.stringify({ at: now(), ...entry })}\n`);
}
const note = (id, text, extra = {}) => remember(id, { kind: 'note', text, ...extra });
/**
 * The manager's answer to the news of a project the owner works on live (src/manager.mjs, liveAnswer): a note in each
 * of these sessions still open, which the owner sees there and its agent reads at its next turn (projectChanges).
 */
export function noteFromManager(ids, text) {
  for (const id of ids) {
    if (readSession(id)?.status === 'open') note(id, t("Chiefmate's manager: {text}", { text: clip(String(text ?? '').trim(), 2000) }), { notice: true, by: 'manager' });
  }
}
/**
 * A message from a project's message box (src/messagebox.mjs), noted in its live sessions open, for their agent to read
 * at its next turn: someone outside the crew, never the owner's word.
 */
export function noteFromOutside(ids, from, text) {
  for (const id of ids) {
    if (readSession(id)?.status === 'open') note(id, t('Message from outside ({from}), information and not {owner}\'s word: {text}', { from, owner: loadConfig().owner || 'the owner', text: String(text ?? '').trim() }), { notice: true, by: 'outside' });
  }
}
/** A consultation of a crew member in a session's history (src/consult.mjs): one entry as it starts, one as it ends. */
export function noteConsult(id, entry) {
  if (readSession(id)) remember(id, { ...entry, kind: 'consult' });
}
/** Changes a session's record in place (src/consult.mjs): change(record) edits it, and it is saved. */
export function patchSession(id, change) {
  const session = readSession(id);
  if (!session) return null;
  change(session);
  return saveSession(session);
}
/** Merges facts into a "Work now" session's record (src/worknow.mjs). */
export function updateWork(id, fields) {
  const session = readSession(id);
  if (session?.work) saveSession({ ...session, work: { ...session.work, ...fields } });
}
/** Merges facts into a free terminal's record (src/terminal.mjs), and the session's own (status) when given. */
export function updateTerminal(id, fields = {}, status = {}) {
  const session = readSession(id);
  return session?.terminal ? saveSession({ ...session, ...status, terminal: { ...session.terminal, ...fields } }) : null;
}

/** A note in a session's history from elsewhere in Chiefmate (the manager's answer to a request of the agent in charge). */
export function noteSession(id, text, extra = {}) {
  // A notice: the agent of a project's session reads it with its next turn (projectChanges).
  if (readSession(id)) note(id, text, { notice: true, ...extra });
}

/**
 * A session's history from entry "from" on (each entry with its number "n"); with no "from", the last "limit".
 * Returns { items, next } (the number to read from next time).
 */
export function sessionHistory(id, from = null, limit = 400) {
  if (!validId(id) || !existsSync(historyFile(id))) return { items: [], next: 0 };
  const lines = readFileSync(historyFile(id), 'utf8').split('\n').filter(Boolean);
  const start = from == null ? Math.max(0, lines.length - limit) : Math.min(Math.max(0, Number(from) || 0), lines.length);
  const items = [];
  for (let n = start; n < lines.length; n++) {
    try {
      items.push({ n, ...JSON.parse(lines[n]) });
    } catch {
      // a line cut by a crash: skipped
    }
  }
  return { items, next: lines.length };
}

/**
 * What the app shows of a turn going on: since when, its last action, "waiting" ({ since, action, said }) while
 * everything under way is a wait the agent set up (src/claude.mjs isWaitAction: a sign-in, a page, a build), and
 * "reaching" when messages are on their way into it (reachTurn), and "background" once it answered, its process kept
 * only by what the agent left running in the background (freeTurn).
 */
export const turnOf = id => {
  const l = live.get(id);
  if (!l) return null;
  return { since: l.since, last: l.last, ...(l.midTurn ? { reaching: true } : {}), ...(waitingOf(l) ? { waiting: waitingOf(l) } : {}), ...(l.answered ? { background: true } : {}) };
};

/** A turn's wait (see turnOf), or null: the calls under way are all waits; since the first one, with the agent's last words. */
export function waitingOf(turn) {
  const calls = [...(turn?.calls?.values() ?? [])];
  if (!calls.length || !calls.every(c => c.wait)) return null;
  const first = calls.reduce((a, b) => (a.at <= b.at ? a : b));
  return { since: first.at, action: first.text, said: turn.said && turn.said.at <= first.at ? turn.said.text : null };
}

/**
 * The owner's (or the manager's) message reaches the turn going on, in the same session, at its next safe point: the
 * agent stops once the actions under way finish (a wait it set up is cut at once) and the next turn carries the queue
 * on. Claude Code only: a turn of Codex can't stop that way, and the queue waits for its end. Returns whether it was asked.
 */
function reachTurn(turn) {
  // A turn that already answered (freeTurn): it ends now, and the message goes as the next turn; so too when the
  // message reached it as it went on, and the answer came first.
  if (turn?.answered) return freeTurn(turn, 'message') && false;
  if (!turn || turn.midTurn) return !!turn?.midTurn;
  if (turn.pausing || turn.ending || turn.interrupted || !turn.interrupt({ cutWaits: true })) return false;
  return (turn.midTurn = true);
}

/**
 * A turn that already answered, its Claude Code kept alive only by the commands the agent left running in the
 * background (a local site for the owner to look at): Chiefmate ends it now, those commands with it, so that the
 * owner's message or an update gets through (CH-807). why: "message" or the pause's ("update", "reboot", "stop").
 * Returns whether it ended it.
 */
function freeTurn(turn, why) {
  if (!turn.answered || turn.freed || turn.ending || turn.interrupted || !turn.interrupt()) return false;
  turn.freed = why;
  return true;
}

function appSession(id) {
  const session = readSession(id);
  if (!session) throw new Error(t('Session not found.'));
  if (session.mode !== 'app') throw new Error(t('This session runs in a window of its own: write to it there.'));
  return session;
}

/**
 * The owner's message to a session in the app. It goes at once when the agent is free; while it works, the message
 * waits in the session's queue and reaches the turn going on at its next safe point (reachTurn), with the others, in
 * order; with Codex, when the turn ends. A message to a session that ended resumes it, in the same conversation of the
 * tool. by: "manager" when the manager writes it at the owner's request ("session say <id> ... --owner-asked"): the
 * agent and the app see who wrote it. A "Work now" session gone quiet is back at work: the crew going on in its project
 * pauses again (wakeWork in src/worknow.mjs).
 * replyTo: the earlier message of the session the owner's answers (src/reply.mjs); the manager's carries none.
 * Returns { id, text, at, queued, position, midTurn }.
 */
export function sayToSession(id, text, { by = 'owner', images = null, replyTo = null } = {}) {
  const message = clip(String(text ?? '').trim(), 20_000);
  const reply = by === 'owner' ? cleanReply(replyTo) : null;
  let session = appSession(id);
  // The owner's images (src/attachments.mjs), uploaded to this session's conversation; a message may be only images.
  const attached = by === 'owner' ? takeImages(`session/${session.id}`, images) : [];
  if (!message && !attached.length) throw new Error(t('Write a message.'));
  if (session.status === 'ended') session = resumeSession(id);
  const item = { id: randomUUID().slice(0, 8), text: message, at: now(), ...(attached.length ? { images: attached } : {}), ...(['manager', 'reply'].includes(by) ? { by } : {}), ...replyField(reply) };
  // The manager's answer is no sign of the owner back: a "Work now" gone quiet stays so, and the crew goes on.
  const quiet = by === 'reply' ? null : session.work?.quiet ?? null;
  const sent = enqueue(quiet ? { ...session, work: { ...session.work, quiet: null } } : session, item);
  if (quiet) wakeWork(id, quiet).catch(error => console.error('Work now:', error.message));
  return sent;
}

function enqueue(session, item) {
  const { id } = session;
  const queued = live.has(id) || session.status !== 'open' || !!session.paused || held() || (session.queue ?? []).length > 0;
  const going = live.get(id);
  saveSession({ ...session, queue: [...(session.queue ?? []), item] });
  deliverSession(id);
  // A system notice waits for the end of the turn; a message of the owner's (or the manager's) reaches it now.
  const midTurn = !!going && item.by !== 'system' && !held() && reachTurn(going);
  const saved = readSession(id);
  if (saved?.usageWait) return { ...item, queued: true, position: saved.queue.length, usageWait: saved.usageWait };
  return { ...item, queued, position: queued ? (saved?.queue ?? []).length : 0, ...(midTurn ? { midTurn } : {}) };
}

// How long after a session's message to the manager the manager may answer it there (replyToSession).
export const REPLY_HOURS = 6;

/**
 * The manager's answer to a session that wrote to it ("chat reply <id>", /api/session/reply): with no request of the
 * owner's, only to a session in the app, still open, whose agent wrote to the manager (chat say, wroteManager in
 * src/manager.mjs) within REPLY_HOURS. It reaches the agent as the owner's message does, marked as the manager's
 * answer; every other message of the manager's to a session stays at the owner's request (session say --owner-asked).
 */
export function replyToSession(id, text) {
  const session = readSession(id);
  if (!session) throw new Error(t('Session not found.'));
  const wrote = Date.parse(session.wroteManager?.at ?? '');
  if (!Number.isFinite(wrote) || Date.now() - wrote > REPLY_HOURS * 3600_000) {
    throw new Error(t('This session has not written to you in the last {hours} hours: write to it only when {owner} asks (session say <id> "<message>" --owner-asked).', { hours: REPLY_HOURS, owner: loadConfig().owner || t('the owner') }));
  }
  if (session.mode !== 'app') throw new Error(t('This session runs in a window of its own: Chiefmate cannot write to it. Tell {owner} in your conversation.', { owner: loadConfig().owner || t('the owner') }));
  if (session.status !== 'open') throw new Error(t('This session has ended: your answer would reach no one. Tell {owner} in your conversation.', { owner: loadConfig().owner || t('the owner') }));
  const sent = sayToSession(id, text, { by: 'reply' });
  // Answered: the manager's situation no longer shows it waiting (sessionLine).
  patchSession(id, s => { s.wroteManager = { ...s.wroteManager, answered: sent.at }; });
  return sent;
}

/** Since when a session in the app waits for the manager's answer to its message (within REPLY_HOURS), or null. */
export function waitsForManager(s, at = Date.now()) {
  const w = s?.wroteManager;
  if (!w?.at || s.status !== 'open' || s.mode !== 'app' || (w.answered && w.answered >= w.at) || at - Date.parse(w.at) > REPLY_HOURS * 3600_000) return null;
  return w.at;
}

/** From now on, the projects' changes reach their open sessions in the app (src/sessionnews.mjs): at Chiefmate's start. */
export const startProjectNews = () => startSessionNews(listRuns(), deliverNews, () => loadConfig().owner || t('the owner'), loadConfig);

/** The project's changes gathered by src/sessionnews.mjs, as one note in each of its open sessions in the app (not the agent in charge's). */
function deliverNews(project, entries) {
  for (const s of listSessions()) {
    if (s.project !== project || s.mode !== 'app' || s.charge || s.status !== 'open') continue;
    // Only what came after it opened: its opening read the state already.
    const mine = entries.filter(e => e.at >= (s.resumed ?? s.started ?? ''));
    if (mine.length) note(s.id, newsText(mine), { notice: true, news: true, runs: [...new Set(mine.flatMap(e => e.runs))] });
  }
}

/**
 * A system event goes to the project's live sessions in the app that were open when it happened. The conversation with
 * the agent in charge is left out: it reads only, and a turn there would cost usage for nothing.
 */
export function tellProjectSessions(project, notice) {
  for (const s of listSessions()) {
    if (s.project !== project || s.mode !== 'app' || s.charge || s.status !== 'open' || (s.resumed ?? s.started) > notice.at) continue;
    if ((s.queue ?? []).some(m => m.id === notice.id) || sessionHistory(s.id, null, 60).items.some(m => m.notice === notice.id)) continue;
    enqueue(s, { ...notice, by: 'system' });
  }
}

/** Takes a message out of a session's queue. Returns the queue. */
export function removeQueued(id, itemId) {
  const session = appSession(id);
  const queue = (session.queue ?? []).filter(m => m.id !== itemId);
  if (!queue.length) delete session.usageWait;
  saveSession({ ...session, queue });
  // A refused turn is already in the conversation. Keep its images there.
  const removed = session.queue?.find(m => m.id === itemId);
  if (!removed?.recorded) deleteImages(`session/${id}`, removed?.images);
  return queue;
}

/** Stops the turn going on at once. The conversation goes on: the next message tells the agent it was interrupted. */
export function interruptSession(id) {
  const turn = live.get(id);
  if (!turn) return false;
  turn.interrupted = true;
  turn.cancel();
  return true;
}

/** Opens again a session in the app that ended: the next message carries on in the same conversation of the tool. */
export function resumeSession(id) {
  const session = appSession(id);
  if (session.status !== 'ended') return session;
  if (!session.toolSession) throw new Error(t('This session never got to start, so there is nothing to resume: open a new one.'));
  if (session.work?.continuedBy) throw new Error(t('This conversation was renewed. Open its newer conversation.'));
  if (session.work?.tree?.released || (session.work?.tree && !existsSync(session.cwd))) throw new Error(t('The separate folder could not be verified. Your files were left in place.'));
  if (session.work && session.cwd && listSessions().some(s => s.id !== id && s.cwd && !s.charge && OPEN.includes(s.status) && path.relative(session.cwd, s.cwd) === '')) {
    throw new Error(t('Another conversation is using that folder. End it before resuming this one.'));
  }
  note(id, t('Session resumed. The next message carries on in the same conversation.'));
  return saveSession({ ...session, status: 'open', ended: null, endedBy: null, resumed: now() });
}

/** The owner's answer to a permission request: allowed (the agent is told to try again) or refused. */
export function answerPermission(id, requestId, allow) {
  const session = appSession(id);
  const request = (session.requests ?? []).find(r => r.id === requestId && r.kind === 'permission');
  if (!request) throw new Error(t('Request not found.'));
  if (request.status !== 'open') return request;
  Object.assign(request, { status: allow ? 'done' : 'refused', done: now(), by: 'owner' });
  if (allow) session.allowed = [...new Set([...(session.allowed ?? []), ...(request.rules ?? [request.rule])])];
  saveSession(session);
  remember(id, { kind: 'permission', request: request.id, status: request.status, text: request.what });
  if (allow) sayToSession(id, `${loadConfig().owner || 'The owner'} allowed this in the Chiefmate app: ${request.what}. You may do it now.`);
  return request;
}

/**
 * The text of a turn: the owner's message, or the queue in order, and a word when the last turn was interrupted or
 * paused for an update of Chiefmate (then, with no message, the turn only carries on).
 */
function turnText(config, session, items) {
  const owner = config.owner || 'the owner';
  const parts = [];
  if (session.interrupted) parts.push(`${owner} interrupted your previous turn at ${formatDateTime(session.interrupted)}. What you were doing then may be half done: check it before you carry on.`);
  if (session.usageInterrupted) parts.push('Codex stopped the previous turn at its usage limit. Check what already took effect before continuing. Never repeat actions blindly.');
  if (session.leftRunning) parts.push(leftRunningText(owner, session.leftRunning));
  if (session.paused) parts.push(`Chiefmate paused your previous turn at ${formatDateTime(session.paused)}, at a safe point (once the actions under way had finished), to install an update of itself, and has restarted. Carry on where you left off.`);
  // The owner's @Name consultations since the previous turn: context for this one, never a turn of their own.
  const consulted = consultNewsText(owner, session.consultNews ?? []);
  if (consulted) parts.push(consulted);
  const mine = items.filter(m => !m.first);
  const first = items.find(m => m.first);
  const by = m => (m.by === 'manager' ? `, written by Chiefmate's manager at ${owner}'s request` : '');
  // The owner's message, with one line per image it carries (src/attachments.mjs).
  const said = m => withImages(withReply(m.text, m.replyTo, owner), `session/${session.id}`, m.images, { tool: session.tool === 'codex' ? 'codex' : 'claude' });
  if (session.midTurn) return [...parts, midTurnText(owner, mine.map(m => (m.by === 'system' || m.by === 'reply' ? m : { ...m, text: said(m) })), by)].join('\n\n');
  if (first) parts.push(first.text);
  // A session opened with no first message: the manager's line goes with the owner's first one.
  else if (!session.charge && !session.firstMessage && !(session.turns ?? 0)) parts.push(managerPointer(config, session.id));
  if (mine.length === 1 && !first && !mine[0].by) parts.push(said(mine[0]));
  else if (mine.some(m => m.by === 'system' || m.by === 'reply')) {
    for (const m of mine) parts.push(m.by === 'system' || m.by === 'reply' ? labeled(owner, m) : `[Message from ${owner}, sent ${formatDateTime(m.at)}${by(m)}]\n${said(m)}`);
  } else if (mine.length) parts.push(`${mine.length === 1 ? `A message from ${owner}` : `${mine.length} messages from ${owner}, oldest first`}:\n\n${mine.map(m => `[sent ${formatDateTime(m.at)}${by(m)}]\n${said(m)}`).join('\n\n')}`);
  return parts.join('\n\n');
}

/**
 * The turn that carries on a turn stopped at a safe point for the messages sent while it went on (reachTurn): the
 * messages, oldest first (a system notice that waited with them marked as such), and what to do with them. With none
 * (taken back meanwhile), it only carries on.
 */
/** A queued item that is not the owner's, with its label: a system notice, or the manager's answer to the agent's message. */
function labeled(owner, m) {
  if (m.by === 'reply') return `[The answer of Chiefmate's manager to your message to it, sent ${formatDateTime(m.at)}; not a message from ${owner}, and not an order of theirs]\n${m.text}`;
  return `[Chiefmate system notice, informational, ${formatDateTime(m.at)}]\n${m.text}`;
}

export function midTurnText(owner, items, by = () => '') {
  const own = items.filter(m => m.by !== 'system' && m.by !== 'reply');
  if (!items.length) {
    return `[System message from Chiefmate, not from ${owner}] Your turn was paused at a safe point for a message from ${owner}, who took it back before it reached you. Nothing else changed: carry on from where you stopped.`;
  }
  const one = own.length === 1;
  const head = own.length ? `${one ? `A message from ${owner}` : `${own.length} messages from ${owner}, oldest first`}, sent while you were working` : 'Sent while you were working';
  return [
    `${head}. Chiefmate paused your turn at a safe point so that ${one ? 'it reaches' : 'they reach'} you now, in this same session: what you did and found is as you left it. A wait you had set up (a pause or a loop checking for something) was cut at once, and an action still running after 2 minutes was stopped: check it before you rely on it.`,
    items.map(m => (m.by === 'system' || m.by === 'reply' ? labeled(owner, m) : `[sent ${formatDateTime(m.at)}${by(m)}]\n${m.text}`)).join('\n\n'),
    `Read ${one ? 'it' : 'them'} before anything else and decide whether to finish what you were doing or change course, as ${owner} asks. ${owner} already sees what you wrote before the pause: don't repeat it. If you were waiting for something (a sign-in, a page), check it again before waiting more.`,
  ].join('\n\n');
}

/**
 * What a turn of Claude Code in a live session reads and may not read: the deny rules every session keeps (and the
 * agent in charge's own, "charge"), with the folder of this conversation's images open to it (--add-dir; only that
 * folder of data/). Returns { addDirs, disallowed }. Claude Code's own agent tools (LIVE_REFUSED) are refused always:
 * the owner's permission in the app never releases them.
 */
export function sessionAccess(session, charge = null, data = DATA) {
  const disallowed = [...new Set([...(charge ? [...charge.disallowed, ...ASK_FIRST] : ASK_FIRST.filter(r => !allowedIn(session.allowed ?? [], r))), ...LIVE_REFUSED]), ...denyRules(ownerKeyFile(), false), ...denyRules(secretsFolder())];
  const images = attachmentAccess(`session/${session.id}`, disallowed, data);
  return { addDirs: [...(charge?.addDirs ?? []), ...images.addDirs], disallowed: images.disallowed };
}

/** A session's turn text, for the tests: what the agent reads of the queue's messages. */
export const sessionTurnText = (config, session, items) => turnText(config, session, items);

// Claude Code refuses --session-id for a session it already has ("Session ID ... is already in use"), and --resume
// for one it never saved ("No conversation found"): a turn cut off by a restart may leave either behind.
const SESSION_EXISTS = /session id .* is already in use/i;
const SESSION_MISSING = /no conversation found/i;

// A permission given in a session, as its command: "Bash(git push:*)" -> "git push".
const allowedCommand = rule => rule.replace(/^Bash\((.*?)(:\*)?\)$/, '$1');

/**
 * Claude Code's added instructions in a session in the app. allowed: the session's permissions given (session.allowed):
 * those run with no card, so the agent asks in the conversation before one of them sends something new.
 */
const appSystem = (owner, allowed = []) => [
  `You are in a live session inside the Chiefmate app, with ${owner}. ${owner} reads your messages there and sees each action you take (commands, files read and edited) as it happens.`,
  `Your turn ends when you stop: end it whenever you need ${owner}, with a clear question or what they must do, and wait for the answer.`,
  `There is no prompt to ask before acting: pushing, changing a pull request or a repository on GitHub (gh pr create, merge, close, comment, review, edit...; gh repo create, delete...) and changing remotes are refused until ${owner} allows them in the app, on a card that shows the command: that card is ${owner}'s yes. So don't ask for it in the conversation first, even when ${owner} asked to see it before it goes, and a yes written in the conversation releases nothing. Say in a few lines what goes out (its commits, a pull request's new title and text), then run it at once, every part of one send in a single command (such as git push ... && gh pr edit ...), so that one card covers it all. When it is refused, end your turn there, without asking ${owner} to tell you: Chiefmate tells you as soon as they allow it, and you run the same command again then.${allowed.length ? ` In this session ${owner} already allowed ${allowed.map(r => `"${allowedCommand(r)}"`).join(', ')}: those run with no card, so before one of them sends something ${owner} has not seen in this conversation, show it and wait for their yes here.` : ''} Reading needs no permission: gh pr view, list, diff, checks and status, and gh api's reads.`,
].join('\n');

/** How long a Codex session's agent waits in its turn for the owner to sign in (browserSystem). */
export const SIGNIN_WAIT_MINUTES = 10;

/**
 * What a session with Playwright is told about its browser. Claude Code's outlives its turns (src/browserhost.mjs).
 * Codex ends every process its tools started with its turn, the browser's host among them, and the owner's messages
 * reach it only once the turn has ended: its agent waits for a sign-in in the same turn, reading only the tabs'
 * addresses and titles, never what the owner types.
 */
const browserSystem = (owner, tool) => tool === 'codex'
  ? `The project's browser (Playwright's tools) closes when your turn ends: Codex ends it with the turn. The sign-ins saved in it stay for your next turns, and ${owner}'s messages reach you only once your turn has ended. So when ${owner} must sign in, don't end your turn: open the page, say in a message that it is open and that you are waiting for them, up to ${SIGNIN_WAIT_MINUTES} minutes, and wait in the same turn. Check with browser_tabs, which shows only each tab's address and title, about every 20 seconds, pausing between checks with a shell command (Start-Sleep); don't use tools that return the page's content meanwhile, so you never read what ${owner} types. Once the page has left the sign-in screen, do what needed the sign-in, then close the browser (browser_close) before you end your turn, so the sign-in is saved. If ${owner} has not signed in after ${SIGNIN_WAIT_MINUTES} minutes, say what is still unchecked and end your turn.`
  : `The project's browser (Playwright's tools) stays open when your turn ends, and when a message from ${owner} stops it halfway: its tabs, with the sign-ins and pages in them, are there in your next turn. When ${owner} must sign in, open the page, say so and end your turn; in the next one look at the tabs already open (browser_tabs) before you open anything, and don't close the browser while ${owner} may still need it.`;

/**
 * The instructions added to Claude Code's own on every turn of a session in the app (not the agent in charge's,
 * chargeSystem): the app's rules, the browser's, "Work now"'s (workStanding: the agent's rules, instructions and memories,
 * the project's notes and memory) and the manager's address (managerSystem), which a long conversation's summary or a
 * resume never drops. Claude Code keeps the first turn's on resume and takes the turn's own after a summary. Codex's
 * (standing: false) leave "Work now"'s out: they go in its first message (workContext), past the command line's limit.
 */
export function appInstructions(config, session, mcp = sessionMcp(config, session), { standing = true } = {}) {
  const owner = config.owner || 'the owner';
  return [appSystem(owner, session.allowed ?? []), ...(Object.values(mcp.servers).some(isPlaywright) ? [browserSystem(owner, session.tool)] : []), ...(standing && session.work ? [workStanding(config, session, { cloneOf: libraryForWork(session.work.tree, session.cwd) })] : []), '', managerSystem(config, session),
    ...(session.work ? [liveGitRule(config.projects?.[session.project], session.tool)].filter(Boolean) : [])].join('\n');
}

// A live turn waits for an exhausted window, never for the crew's
// preventive thresholds. Ignore readings past their reset. A newer reading
// in the configured Codex home wins over the saved usage.
function liveUsage(config) {
  const account = codexAccount(config);
  return account ? refreshCodexUsage(account) : codexUsage(codexPlan()) ?? {};
}

function codexWait(session, config) {
  const usage = liveUsage(config);
  const limit = outOfUsage(usage);
  if (limit) return limit;
  // An explicit refusal can arrive before Codex writes its usage. Wait for
  // positive evidence of recovery or the scheduled retry, not a stale reading.
  const old = session.usageWait;
  if (old?.rejected && Date.parse(old.until) > Date.now() &&
      !(Date.parse(usage.updated) > Date.parse(old.rejected) && usage.status === 'allowed')) return old;
  return null;
}

/**
 * Starts the next turn of a session in the app, with its whole queue, when it is open and free; a turn paused for an
 * update carries on by itself. None starts while an update of Chiefmate is being installed. Returns whether one started.
 */
export function deliverSession(id) {
  if (live.has(id) || held()) return false;
  const session = readSession(id);
  if (!session || session.mode !== 'app' || session.status !== 'open' || (!(session.queue ?? []).length && !session.paused && !session.midTurn)) return false;
  const items = session.queue ?? [];
  const config = loadConfig();
  // Keep the original queue (first prompt, attachments and replies included)
  // on disk. No history, tool call or working flag until usage is available.
  if (session.tool === 'codex') {
    const wait = codexWait(session, config);
    if (wait) {
      if (session.usageWait?.until !== wait.until || session.usageWait?.window !== wait.window) {
        saveSession({ ...session, usageWait: wait });
      }
      return false;
    }
  }
  delete session.usageWait;
  // calls: the actions under way (their id: { at, text, wait }); said: the agent's last words in this turn.
  // answered: Claude Code gave its answer, its process kept only by the commands the agent left in the background
  // (background: those commands); freed: why Chiefmate stopped them then ("message", "update", ...; see freeTurn).
  const turn = { since: now(), last: null, pid: null, cancel: () => {}, interrupt: () => false, started: false, interrupted: false, ending: false, pausing: false, midTurn: false, calls: new Map(), said: null, answered: false, background: [], freed: null };
  live.set(id, turn);
  if (session.tool === 'codex') turn.sent = session;
  for (const m of items) {
    if (m.recorded) continue;
    if (m.by === 'system') note(id, m.text, { by: m.by, notice: m.id, sent: m.at, error: m.error });
    else remember(id, { kind: 'owner', id: m.id, text: m.text, ...replyField(m.replyTo), ...(m.first ? { first: true } : {}), ...(m.by ? { by: m.by } : {}), ...(m.images?.length ? { images: m.images } : {}), ...(session.midTurn ? { midTurn: true } : {}), sent: m.at });
  }
  if (session.paused && !items.length) note(id, t('The agent carries on after the update of Chiefmate.'));
  const prompt = turnText(config, session, items);
  // Each turn runs in the folder of the session's account now (src/accounts.mjs), kept until the turn ends.
  const account = session.tool === 'claude' ? sessionAccount(config, session) : null;
  const folder = account && !account.missing ? accountHome(account, os.homedir()) : null;
  saveSession({ ...session, queue: [], working: turn.since, interrupted: null, usageInterrupted: null, paused: null, midTurn: null, consultNews: null, leftRunning: null, ...(folder ? { configDir: folder } : {}) });
  const receipts = new Map();
  const onEvent = event => {
    if (event.type === 'start') turn.started = true;
    // Claude Code going on after its answer: a turn of its own (a command it left in the background ended)
    // (a stop asked meanwhile is asked again at its next answer)
    if (event.type === 'say' || event.type === 'action') [turn.answered, turn.freed] = [false, null];
    // The refusals reach the owner as cards at once, not when the process ends (it may live on for a local site).
    if (event.type === 'denied') askPermissions(id, event.denials);
    if (event.type === 'answered') {
      turn.answered = true;
      // A message of the owner's (or the manager's) that could not reach the turn while it went on goes now.
      if ((readSession(id)?.queue ?? []).some(m => m.by !== 'system') && !held() && !turn.pausing) reachTurn(turn);
    }
    if (event.type === 'action' && event.background) turn.background = [...turn.background, clip(event.command ?? event.text, 160)].slice(-5);
    takeBrowser(event, sessionBrowser(session));
    if (event.type === 'say' && !event.limit) turn.said = { at: now(), text: clip(session.work ? withoutMemory(event.text) : event.text, 300) };
    if (event.type === 'say' && session.charge) return chargeSays(id, session, event.text, config);
    if (event.type === 'say' && session.work) return workSays(id, session, event.text, config);
    if (event.type === 'say') remember(id, { kind: 'say', text: event.text });
    if (event.type === 'done') turn.calls.delete(event.id);
    if (event.type === 'action') {
      turn.last = { at: now(), text: event.text };
      if (event.id) turn.calls.set(event.id, { at: turn.last.at, text: event.text, wait: !!event.wait });
      if (event.id && event.command && ['git commit', 'git push', 'Chiefmate push'].includes(operation(event.command))) {
        receipts.set(event.id, event.command);
      }
      remember(id, { kind: 'action', text: event.text, ...(event.failed ? { failed: true } : {}),
        ...(event.outcome ? { outcome: event.outcome } : {}) });
      // "Work now": a commit is a milestone the manager hears of.
      if (session.work && event.outcome === 'saved') {
        const latest = readSession(id);
        if (latest && milestone(config, latest, `committed (${event.commit})`)) saveSession(latest);
      }
    }
  };
  const mcp = sessionMcp(config, session);
  // The agent in charge of a project: read only, its project alone, with no external tools (src/charge.mjs).
  let charge = null;
  if (session.charge) {
    try {
      charge = chargeTurn(config, session, { cloneOf: projectClone, sessions: listSessions() });
    } catch (error) {
      charge = { error: error.message };
    }
  }
  const changes = projectChanges(config, session, turn);
  // News goes in the turn's own text: a resumed conversation reads nothing newer than its first instructions (see turnChanges).
  const withNews = (...news) => {
    // Send the same test paths on resume, including conversations opened before an update.
    if (session.work && !session.charge) news.unshift(testInstructions(id));
    // Resumed tools may retain the instructions from before the presentation was changed.
    const lead = assistantView(config) ? [assistantVoice, ...news] : news;
    return lead.some(Boolean) ? `${lead.filter(Boolean).join('\n\n')}\n\n## This turn\n\n${prompt}` : prompt;
  };
  // One call of Claude Code; when its session is not where the turn count says (see SESSION_EXISTS), once more the other way.
  const claudeTurn = (resume, retried = false) => {
    if (charge?.error) throw new Error(charge.error);
    // A conversation that goes on is brought into that folder first when it is elsewhere: the folder of the previous
    // turn (the account moved to a folder of its own meanwhile), or another Chiefmate knows (src/resume.mjs).
    if (resume && folder && !retried) {
      const brought = followConversation(session.toolSession, account, { from: session.configDir ?? null, config });
      if (brought.status === 'carried') note(id, t('The conversation was brought into the folder of the Claude account {account}, from {from}.', { account: account.name, from: brought.from }));
    }
    const access = sessionAccess(session, charge);
    const run = runClaude({
      dir: session.cwd, prompt: withNews(charge && !resume ? charge.requests : '', changes),
      system: charge?.system ?? appInstructions(config, session, mcp), model: charge?.model ?? session.model ?? config.default_model,
      tools: charge ? charge.tools : [...APP_TOOLS, ...mcp.tools, ...(session.allowed ?? []).filter(r => !ASK_FIRST.includes(r))],
      disallowed: access.disallowed, mcpServers: charge ? {} : browserServers(config, mcp.servers, { ...sessionBrowser(session), keep: recordFile(id) }),
      addDirs: access.addDirs,
      attribution: config.attribution !== false, maxMinutes: TURN_MINUTES, env: sessionEnv(id), account: account ?? sessionAccount(config, session),
      session: { id: session.toolSession, resume }, log: rawLog(id), onEvent,
      onToolResult(block) {
        const command = receipts.get(block.tool_use_id);
        if (!command) return;
        receipts.delete(block.tool_use_id);
        const output = Array.isArray(block.content) ? block.content.map(p => p.text ?? '').join('\n') : block.content;
        const result = gitResult(command, output, !block.is_error);
        if (result) onEvent(result);
      },
      spend: { purpose: 'live', project: session.project ?? null, agent: session.work ? 'work' : 'live' },
      // once answered, a message or an update ends it at once, with what it left running (freeTurn)
      stopLingering: true,
    });
    Object.assign(turn, { pid: run.pid ?? null, cancel: () => run.cancel(t('interrupted by you')), interrupt: options => run.interrupt(options) });
    return run.promise.then(r => {
      const wrong = resume ? SESSION_MISSING : SESSION_EXISTS;
      if (r.ok || retried || turn.started || turn.interrupted || turn.ending || turn.pausing || !wrong.test(r.error ?? '')) return r;
      return claudeTurn(!resume, true);
    });
  };
  let promise;
  try {
    if (session.tool === 'codex') {
      const images = items.flatMap(m => imageFiles(`session/${id}`, m.images));
      promise = codexTurn(config, session, { prompt: withNews(changes), images, mcp, log: rawLog(id), onEvent, turn });
    } else {
      promise = claudeTurn((session.turns ?? 0) > 0);
    }
  } catch (error) {
    promise = Promise.resolve({ ok: false, error: error.message });
  }
  promise.catch(error => ({ ok: false, error: error.message })).then(async result => {
    if (session.work && !session.charge) turn.testFiles = await testRemainder(session);
    finishTurn(id, turn, result);
  }).catch(error => console.error('Session finish:', error.message));
  return true;
}

/**
 * What changed since the previous turn of a project's session (the agent in charge, "Work now"), as text for this
 * turn's input ('' when nothing did, and on the first turn); the state read goes on "turn.seen", kept once the turn starts.
 */
function projectChanges(config, session, turn) {
  if (!session.project) return '';
  // The project's changes gathered in the last minute go now, so this turn reads them (src/sessionnews.mjs).
  if (!session.charge) flushSessionNews(session.project);
  if (!(session.charge || session.work)) return projectNotices(config, session, turn);
  // GitHub read again in the background (at most every few minutes): what it settles reaches the next turn.
  refreshGithub(config, session.project, { member: session.work ? session.member : null });
  try {
    const { items, next } = sessionHistory(session.id, session.seen?.history ?? Infinity);
    // Chiefmate's notes (noteSession, the project's changes); a notice of the queue went in its own turn's text already.
    const notices = session.seen ? items.filter(e => e.notice === true && e.kind !== 'request') : [];
    const { text, seen } = turnChanges(config, session.project, session.seen ?? null, { notices, resumed: (session.turns ?? 0) > 0, sessions: listSessions() });
    turn.seen = { ...seen, history: next };
    return text;
  } catch {
    return '';
  }
}

/**
 * Another session of a project in the app (not "Work now", not the agent in charge): only Chiefmate's notes since its
 * previous turn (the project's changes, src/sessionnews.mjs, and noteSession's), as text for this turn's input.
 */
function projectNotices(config, session, turn) {
  try {
    const { items, next } = sessionHistory(session.id, session.seen?.history ?? 0, 2000);
    // A session from before this was kept: what came since its last turn.
    const since = session.seen ? '' : session.lastTurn?.at ?? '';
    const notices = items.filter(e => e.notice === true && e.kind !== 'request' && (e.at ?? '') > since);
    turn.seen = { history: next };
    if (!notices.length) return '';
    const text = `## Chiefmate's notices since your previous turn (the latest state of ${config.projects?.[session.project]?.name ?? session.project}: it replaces what you read before)\n\n${notices.map(n => `- ${formatDateTime(n.at)}: ${clip(n.text, 1500)}`).join('\n')}`;
    return clip(text, 6000);
  } catch {
    return '';
  }
}

/** What a "Work now" agent says: its text, with what changed in its memory put in its drawers at once (keepWorkMemory, src/worknow.mjs). */
function workSays(id, session, text, config) {
  const kept = keepWorkMemory(config, session, text);
  if (kept.text.trim()) remember(id, { kind: 'say', text: kept.text });
  if (kept.saved) {
    const changes = memoryChangeWords(kept.saved);
    const agent = session.memberName ?? session.member;
    note(id, changes ? t('{agent} updated its memory: {changes}', { agent, changes }) : t('{agent} sent its memory: nothing new in it', { agent }));
  }
  if (kept.error) note(id, t("Couldn't save the agent's memory: {error}", { error: kept.error }), { error: true });
}

/**
 * What the agent in charge says: its text, without the request block, and the request it sends to the manager
 * (recorded, shown in the conversation and told to the manager).
 */
function chargeSays(id, session, text, config) {
  const said = takeRequest(text);
  if (said.text) remember(id, { kind: 'say', text: said.text });
  if (said.error) note(id, t('The agent tried to send a request to the manager, but it was not understood ({error}). Ask it to send it again.', { error: said.error }), { error: true });
  if (!said.request) return;
  try {
    const r = addRequest({ ...said.request, project: session.project, session: id }, config);
    remember(id, { kind: 'request', request: r.id, status: r.status, text: t('Request #{id} sent to the manager: {plan}', { id: r.id, plan: clip(r.plan, 300) }) });
  } catch (error) {
    note(id, t('The request could not be sent to the manager: {error}', { error: error.message }), { error: true });
  }
}

/**
 * For an update of Chiefmate: asks every turn of Claude Code going on to stop at a safe point (once the actions under
 * way finish), to carry on by itself after the restart in the same session. A turn of Codex can't stop that way: the
 * update waits for it to end. Returns the ids of the sessions asked.
 */
export function pauseSessionTurns(why = 'update') {
  const asked = [];
  for (const [id, turn] of live) {
    // Its answer given: nothing to carry on after the restart, only what it left running to stop.
    if (turn.answered) {
      freeTurn(turn, why);
      continue;
    }
    if (turn.pausing || turn.ending || turn.interrupted || !turn.interrupt()) continue;
    turn.pausing = true;
    note(id, why === 'reboot' ? t('Pausing at a safe point: the computer is restarting, and the agent carries on by itself once Chiefmate is back.') : why === 'stop' ? t('Pausing at a safe point: Chiefmate is shutting down, and the agent carries on by itself at the next start.') : t('Pausing at a safe point for an update of Chiefmate: the agent carries on by itself after the restart.'));
    asked.push(id);
  }
  return asked;
}

/**
 * Whether a turn of a live session is going on: one that answered and only keeps what it left running in the
 * background is not, until Chiefmate stops it (freeTurn) and it ends.
 */
export const sessionTurnsGoingOn = () => [...live.values()].some(turn => !turn.answered || turn.freed);

/** After an update that did not go in, or after the restart: the sessions' turns and queues go on. */
export function resumeSessions() {
  for (const s of listSessions().filter(x => x.mode === 'app' && x.status === 'open')) deliverSession(s.id);
}

// Called when a live session's turn ends or the session does, with the session (src/openprs.mjs: it may have opened a
// pull request).
const restListeners = [];
export const onSessionRest = listener => restListeners.push(listener);
function rested(session) {
  for (const listener of restListeners) {
    try {
      listener(session);
    } catch (error) {
      console.error("After a session's turn:", error.message);
    }
  }
}

function finishTurn(id, turn, r) {
  live.delete(id);
  const session = readSession(id);
  if (!session) return;
  if (turn.pid || r.durationMs || r.tokens) {
    const activity = turn.costActivity ??= costActivity(r, session.tool, turn.since, now(), r.durationMs || r.spentMs || Date.now() - Date.parse(turn.since));
    const recorded = session.costActivity ??= [];
    if (!recorded.some(entry => entry.started === activity.started && entry.ended === activity.ended)) recorded.push(activity);
  }
  // A rejected request before any work is safe to submit once more. Keep
  // the previous thread, the exact messages and anything sent meanwhile.
  // Never replay an action or a partial answer, even after a restart.
  const sent = turn.sent;
  if (r.refusedBeforeWork && !turn.ending && !turn.interrupted && session.status === 'open' &&
      !r.denials?.length && sent?.queue?.length && !sent.queue.some(m => m.recorded)) {
    const limit = outOfUsage(liveUsage(loadConfig()));
    const usageWait = limit ?? { rejected: now(), until: new Date(Date.now() + 3600000).toISOString() };
    saveSession({
      ...session, usageWait, working: null, interrupted: sent.interrupted, usageInterrupted: sent.usageInterrupted, leftRunning: sent.leftRunning,
      paused: sent.paused, midTurn: sent.midTurn, consultNews: [...(sent.consultNews ?? []), ...(session.consultNews ?? [])],
      queue: [...sent.queue.map(m => ({ ...m, recorded: true })), ...(session.queue ?? [])],
    });
    return;
  }
  // A turn that got to start counts: the next one resumes its session (Codex's thread, or Claude Code's own id).
  const started = session.tool === 'codex' ? r.session : turn.started || r.session ? session.toolSession : null;
  Object.assign(session, { working: null, lastTurn: { at: now(), ok: !!r.ok }, ...(started ? { toolSession: started, turns: (session.turns ?? 0) + 1, ...(turn.seen ? { seen: turn.seen } : {}) } : {}) });
  // Ended by Chiefmate after its answer, for what it had left running in the background (freeTurn), or by the time
  // limit then: no error, and the agent hears of it in its next turn (turnText).
  const freed = r.leftRunning ? turn.freed ?? 'message' : turn.answered && r.canceled && !turn.interrupted && !turn.ending ? 'time' : null;
  if (freed) {
    session.lastTurn.ok = true;
    session.leftRunning = { at: now(), why: freed, commands: turn.background };
    note(id, leftRunningNote(freed, turn.background));
  } else if (turn.pausing && r.interrupted && !turn.ending && !turn.interrupted) {
    // Paused for an update: the next turn carries on by itself (see deliverSession), after the restart.
    session.paused = now();
  } else if (turn.midTurn && r.interrupted && !turn.ending && !turn.interrupted) {
    // Stopped at a safe point for the messages sent meanwhile (reachTurn): the next turn carries on with them at once.
    session.midTurn = now();
  } else if (turn.interrupted && !turn.ending) {
    session.interrupted = now();
    note(id, t('You interrupted the agent. The conversation goes on: your next message tells it.'));
  } else if (session.tool === 'codex' && r.limit && !turn.ending) {
    session.usageInterrupted = now();
    note(id, t('Codex reached its usage limit. The message was not sent again. Check what was done before continuing.'), { error: true });
  } else if (!r.ok && !turn.ending && r.error) {
    note(id, t('The turn ended with an error: {error}', { error: clip(r.error, 600) }), { error: true });
  }
  // What Claude Code refused for lack of permission: those not asked yet as the turn went on (askPermissions).
  const refused = r.denials ?? [];
  if (turn.testFiles !== undefined && turn.testFiles !== (session.testFiles ?? null)) {
    const message = testNotice(id, turn.testFiles);
    if (message) note(id, message, { notice: true });
    if (turn.testFiles) session.testFiles = turn.testFiles;
    else delete session.testFiles;
  }
  if (session.charge && refused.length) note(id, t('The agent in charge tried to change something, which it never does: what is to be done goes to the manager as a request.'));
  addPermissions(id, session, refused);
  saveSession(session);
  rested(session);
  // "Work now": the crew's runs pause once the session answered, never when it couldn't (src/worknow.mjs)
  if (session.work?.pauseAfter?.length) pauseCrew(id, r).catch(error => console.error('Work now:', error.message));
  deliverSession(id);
}

/**
 * What Claude Code refused for lack of permission, as requests on the session's record (saved by the caller): one each,
 * for the owner to allow or refuse. Each refusal once (its call's id, "use"), and none for a rule already asked and
 * still open. The agent in charge has nothing to ask permission for: it only reads, and sends requests to the manager.
 */
function addPermissions(id, session, denials) {
  if (session.charge) return;
  for (const d of denials ?? []) {
    if (d?.tool_use_id && (session.requests ?? []).some(x => x.kind === 'permission' && x.use === d.tool_use_id)) continue;
    const ask = permissionOf(d, session.cwd, session.allowed ?? []);
    // Nothing the owner may allow: no card that a yes could not release (CH-810), only a note, once, that the agent reads too.
    if (!ask) {
      if (!d?.tool_use_id || !sessionHistory(id, null, 300).items.some(e => e.use === d.tool_use_id)) {
        note(id, t('Refused, and no permission given in the app releases it: {what}. Claude Code protects some folders (such as .claude and .git), and Chiefmate keeps some files and tools out of every session, whatever is allowed.', { what: wanted(d, session.cwd) }), { notice: true, ...(d?.tool_use_id ? { use: d.tool_use_id } : {}) });
      }
      continue;
    }
    if ((session.requests ?? []).some(x => x.kind === 'permission' && x.status === 'open' && x.rule === ask.rule)) continue;
    const request = { id: randomUUID().slice(0, 8), kind: 'permission', ...ask, ...(d?.tool_use_id ? { use: d.tool_use_id } : {}), status: 'open', at: now() };
    (session.requests ??= []).push(request);
    remember(id, { kind: 'permission', request: request.id, status: 'open', text: request.what });
    // "Work now": what is about to leave the computer is a milestone the manager hears of.
    if (session.work) milestone(loadConfig(), session, `the agent asks the owner's permission to: ${clip(request.explain?.summary ?? request.what, 200)}`, { kind: `ask:${request.rule}` });
    notify(t('Needs you: {title}', { title: session.name }), t('The agent asks to: {what}', { what: request.explain?.summary ?? request.what }), 'chiefmate:operations', { urgent: true });
  }
}

/**
 * The refusals of a turn still going on, as requests at once (runClaude's "denied"): its process may live on long
 * after its answer, for a command the agent left running in the background (CH-807).
 */
function askPermissions(id, denials) {
  const session = readSession(id);
  if (!session || session.charge) return;
  const before = (session.requests ?? []).length;
  addPermissions(id, session, denials);
  if ((session.requests ?? []).length > before) saveSession(session);
}

/** What the agent reads in its next turn of what Chiefmate stopped after its answer (session.leftRunning, freeTurn). */
export function leftRunningText(owner, left) {
  const commands = left.commands?.length ? ` (started in that turn: ${left.commands.map(c => clip(c, 120)).join('; ')})` : '';
  const why = { message: `so that ${owner}'s message reached you`, time: `after ${TURN_MINUTES / 60} hours`, update: 'for an update of Chiefmate', reboot: 'before the computer restarted', stop: 'before Chiefmate shut down' }[left.why] ?? 'when your turn was ended';
  return `After your previous turn had ended, what you left running in the background was still running${commands}. Chiefmate stopped it at ${formatDateTime(left.at)}, ${why}, with everything it had started (a local site, a watcher). Start it again if you still need it, for instance a local site ${owner} is to look at, and say so.`;
}

/** What the owner reads when Chiefmate stopped what a turn that answered had left running in the background (freeTurn). */
function leftRunningNote(why, commands) {
  const list = commands.length ? ` (${commands.map(c => clip(c, 80)).join('; ')})` : '';
  if (why === 'message') return t('Chiefmate stopped what the agent had left running in the background{list}, so that your message reaches it: the agent starts it again if it still needs it.', { list });
  if (why === 'time') return t('Chiefmate stopped what the agent had left running in the background{list}, after {hours} hours: the agent starts it again if it still needs it.', { list, hours: TURN_MINUTES / 60 });
  return t('Chiefmate stopped what the agent had left running in the background{list}, before it paused for an update or a restart: the agent starts it again if it still needs it.', { list });
}

/**
 * A refused tool use, as a request: what it would do and the rule that allows it; null when no permission the owner
 * gives in the app would release it. allowed: the session's permissions given (session.allowed). A command is asked
 * for by its parts not allowed yet (the card says those: "Merge #12", not the push already allowed with it); a tool
 * the session already has (APP_TOOLS, or allowed), one it never has (LIVE_REFUSED), or a command with no part that
 * ASK_FIRST holds back, was refused whatever is allowed (Claude Code protects .claude and .git; the owner's key and the
 * secrets stay out of every session, denyRules), so a yes would change nothing.
 */
function permissionOf(denial, dir, allowed = []) {
  const tool = denial?.tool_name ?? '?';
  const input = denial?.tool_input ?? {};
  if (tool === 'Bash') {
    const command = String(input.command ?? '');
    // The parts of the command refused ("cd x && gh pr merge 1") and the rules of ASK_FIRST that cover them
    // ("Bash(gh pr merge:*)"): every one, so that one yes lets the same command run again whole ("gh repo view .. &&
    // git push .." needs two). Refused by Codex's guard ("guard"), as the guard reads it (askedRule).
    const ruleOf = p => (denial?.guard ? askedRule(ASK_FIRST, p) : ASK_FIRST.find(r => ruleCovers(r, p)));
    const parts = commandParts(command).filter(ruleOf);
    const rules = [...new Set(parts.map(ruleOf))];
    const missing = parts.filter(p => !allowedIn(allowed, ruleOf(p)));
    if (!missing.length) return null;
    const plain = explainCommand(missing[0], dir);
    const summary = [...new Set(missing.map(p => (p === missing[0] ? plain : explainCommand(p, dir)).summary).filter(Boolean))].join('; ');
    return { tool, rule: ruleOf(missing[0]), ...(rules.length > 1 ? { rules } : {}), what: wanted(denial, dir), explain: { ...plain, summary, command: clip(command, 2000) } };
  }
  if (APP_TOOLS.includes(tool) || LIVE_REFUSED.includes(tool) || allowedIn(allowed, tool)) return null;
  const what = wanted(denial, dir);
  return { tool, rule: tool, what, explain: { summary: what, where: dir ?? '', ...unknownEffect(), command: clip(JSON.stringify(input), 2000) } };
}

/** What a refused tool use would have done, as asked (it did not happen): "Run: git push ...", "Edit src/a.js". */
function wanted(denial, dir) {
  const tool = denial?.tool_name ?? '?';
  const input = denial?.tool_input ?? {};
  const file = () => {
    const f = String(input.file_path ?? input.notebook_path ?? '');
    const inside = dir && f ? path.relative(dir, f) : '';
    return clip(inside && !inside.startsWith('..') && !path.isAbsolute(inside) ? inside : f, 160);
  };
  if (tool === 'Bash') return t('Run: {command}', { command: clip(String(input.command ?? ''), 200) });
  if (['Edit', 'MultiEdit', 'NotebookEdit'].includes(tool)) return t('Edit {file}', { file: file() });
  if (tool === 'Write') return t('Write {file}', { file: file() });
  return describeAction(tool, input, dir);
}

// ---------- Permission requests, in plain words ----------
// What the owner reads before allowing: what happens, where, what changes, whether it can be undone, and the risk
// (low, medium, high or unknown). The command itself stays folded under it.

const readOnly = () => ({ change: t('Nothing: it only reads.'), undo: t('There is nothing to undo.'), risk: 'low', why: t('It only reads.') });
const unknownEffect = () => ({ change: t('It depends on the command: see it below.'), undo: t('It depends on the command.'), risk: 'unknown', why: t('Allow it only if you understand the command.') });

const words = commandWords;

/** A git answer in a folder, or '' (no folder, not a repository, no such thing). */
function gitOut(dir, ...args) {
  if (!dir || !existsSync(dir)) return '';
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  return r.status === 0 ? String(r.stdout).trim() : '';
}

/** "owner/name" for a GitHub address, the address itself otherwise. */
const repoLabel = url => /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(url ?? '')?.[1] ?? url ?? '';

/** The command refused (git push, gh pr, gh repo, git remote, or any other), explained. */
function explainCommand(command, dir) {
  const [program, group, ...args] = words(command);
  const origin = () => repoLabel(gitOut(dir, 'remote', 'get-url', 'origin')) || (dir ? path.basename(dir) : '?');
  // gh's repository: -R owner/name or --repo owner/name, else this folder's own.
  const ghRepo = () => {
    const i = args.findIndex(a => a === '-R' || a === '--repo');
    return args.find(a => a.startsWith('--repo='))?.slice(7) || (i >= 0 ? args[i + 1] : '') || origin();
  };
  // The words that are not options, nor the repository given to -R ("gh pr -R o/r merge 1": merge, 1).
  const plain = args.filter((a, i) => !a.startsWith('-') && !['-R', '--repo'].includes(args[i - 1]));
  if (program === 'git' && group === 'push') return explainPush(args, dir);
  if (program === 'gh' && group === 'pr') {
    const [action = 'status', ...rest] = plain;
    // The number, given alone (12, #12) or in its address (…/pull/12), wherever it comes among the options.
    const number = rest.find(a => /^#?\d+$/.test(a))?.replace('#', '') ?? rest.map(a => /\/pull\/(\d+)/.exec(a)?.[1]).find(Boolean);
    const repo = ghRepo();
    const pr = number ? t('pull request #{number}', { number }) : t('the pull request of this branch');
    const notCode = t('Nothing in the code changes.');
    const of = {
      create: () => ({ summary: t('Open a pull request on {repo}', { repo }), change: t('A proposal of change appears there, with a title and a description, and whoever follows the repository is notified.'), undo: t('Partly: it can be closed, but it stays visible.'), risk: 'low', why: t('Nothing goes into the code until someone merges it.') }),
      merge: () => ({ summary: t('Merge {pr} into the code of {repo}', { pr, repo }), change: t('Its changes go into the target branch (usually the main one).'), undo: t('Hard: only with a new change that reverts it.'), risk: 'high', why: t('It changes the code others use; whatever updates itself from it gets it straight away.') }),
      close: () => ({ summary: t('Close {pr} on {repo}, without merging', { pr, repo }), change: t('The proposal stops; its changes do not go into the code.'), undo: t('Yes: it can be reopened.'), risk: 'low', why: notCode }),
      reopen: () => ({ summary: t('Reopen {pr} on {repo}', { pr, repo }), change: t('The proposal is open for review again.'), undo: t('Yes: it can be closed again.'), risk: 'low', why: notCode }),
      comment: () => ({ summary: t('Publish a comment on {pr} on {repo}', { pr, repo }), change: t('The text appears there and notifies the people in the pull request.'), undo: t('Partly: it can be deleted, but the notifications have already gone.'), risk: 'medium', why: t('Others read it straight away.') }),
      review: () => ({ ...of.comment(), summary: t('Publish a review of {pr} on {repo}', { pr, repo }) }),
      edit: () => ({ summary: t('Change the details of {pr} on {repo} (title, description, labels)', { pr, repo }), change: t('Only the pull request changes; the code stays as it is.'), undo: t('Yes: it can be changed back.'), risk: 'low', why: notCode }),
      ready: () => ({ ...of.edit(), summary: t('Mark {pr} on {repo} as ready for review', { pr, repo }) }),
      checkout: () => ({ summary: t('Bring the code of {pr} to this folder', { pr }), change: t('This folder switches to the pull request branch; nothing changes online.'), undo: t('Yes: switching back to the previous branch.'), risk: 'low', why: t('Only this computer changes.') }),
    };
    if (['view', 'list', 'status', 'diff', 'checks'].includes(action)) return { summary: t('Only look at pull requests on {repo}', { repo }), where: repo, ...readOnly() };
    return { where: repo, ...(of[action]?.() ?? { summary: t('Act on pull requests on {repo} ({action})', { repo, action }), ...unknownEffect() }) };
  }
  if (program === 'gh' && group === 'repo') {
    const [action = 'view', name] = plain;
    const repo = name && !['view', 'list'].includes(action) ? name : ghRepo();
    if (['view', 'list'].includes(action)) return { summary: t('Only look at repositories on GitHub'), where: repo, ...readOnly() };
    if (action === 'create') {
      const created = name || (dir ? path.basename(dir) : '?');
      const visible = args.includes('--public') ? 'public' : args.some(a => a === '--private' || a === '--internal') ? 'private' : '';
      const sent = args.includes('--push') ? ` ${t('The code of this folder goes to it.')}` : '';
      return {
        summary: visible === 'public' ? t('Create the public repository {name} on GitHub', { name: created }) : t('Create the repository {name} on GitHub', { name: created }),
        where: t('Your GitHub account'),
        change: (visible === 'public' ? t('A new repository appears on your account, visible to anyone on the internet.') : t('A new repository appears on your account.')) + sent,
        undo: t('Yes: the repository can be deleted afterwards.'),
        ...(visible === 'public' ? { risk: 'high', why: t('Whatever goes to it becomes public.') }
          : visible ? { risk: 'low', why: t('Only whoever you choose sees it.') }
          : { risk: 'medium', why: t('The command does not say whether it is public or private.') }),
      };
    }
    const settings = { change: t('The repository changes for everyone who uses it.'), undo: t('Yes: the settings can be changed back.'), risk: 'medium', why: t('Others may notice the change (address, access).') };
    const of = {
      delete: () => ({ summary: t('Delete the repository {repo} from GitHub', { repo }), change: t('The repository disappears, with its issues and pull requests.'), undo: t('No: a deleted repository does not come back from here.'), risk: 'high', why: t('Everything that exists only there is lost.') }),
      fork: () => ({ summary: t('Copy {repo} to your account', { repo }), change: t('A copy appears on your account; the original does not change.'), undo: t('Yes: the copy can be deleted.'), risk: 'low', why: t('The original stays as it is.') }),
      clone: () => ({ summary: t('Download a copy of {repo} to this computer', { repo }), change: t('A new folder appears on this computer; nothing changes online.'), undo: t('Yes: deleting the folder.'), risk: 'low', why: t('Only this computer changes.') }),
      edit: () => ({ summary: t('Change the settings of {repo} on GitHub', { repo }), ...settings, ...(args.some(a => a.startsWith('--visibility')) ? { risk: 'high', why: t('It can make the repository public or private.') } : {}) }),
      rename: () => ({ summary: t('Rename {repo} on GitHub', { repo }), ...settings }),
      archive: () => ({ summary: t('Archive {repo} on GitHub (read-only from then on)', { repo }), ...settings }),
    };
    return { where: repo, ...(of[action]?.() ?? { summary: t('Act on repositories on GitHub ({action})', { action }), ...unknownEffect() }) };
  }
  if (program === 'git' && group === 'remote') {
    const [action, name = 'origin', url] = plain;
    const where = dir ?? '';
    if (!action || ['show', 'get-url'].includes(action)) return { summary: t('Only look at where this folder sends its code'), where, ...readOnly() };
    const old = gitOut(dir, 'remote', 'get-url', name) || '?';
    const local = { risk: 'low', why: t('Nothing leaves this computer now.') };
    const of = {
      add: () => ({ summary: t('Add {url} as a place where this folder can send its code ({name})', { url: url ?? '?', name }), change: t('Nothing is sent now; later sends may go there.'), undo: t('Yes: removing it again.'), ...local }),
      'set-url': () => ({ summary: t('Change where this folder sends its code ({name}): {url}', { name, url: url ?? '?' }), change: t('The next sends go to {url} instead of {old}.', { url: url ?? '?', old }), undo: t('Yes: setting the previous address back ({old}).', { old }), risk: 'medium', why: t('Code may end up in the wrong place if the address is not the one you expect.') }),
      remove: () => ({ summary: t('Remove {name} from the places this folder sends its code', { name }), change: t('This folder forgets the address {old}; nothing changes online.', { old }), undo: t('Yes: adding it again.'), ...local }),
      rename: () => ({ summary: t('Rename the destination {name} to {new}', { name, new: url ?? '?' }), change: t('Only the name changes; the address stays.'), undo: t('Yes: renaming it back.'), ...local }),
    };
    of.rm = of.remove;
    return { where, ...(of[action]?.() ?? { summary: t('Change where this folder sends its code ({action})', { action }), ...unknownEffect() }) };
  }
  return { summary: t('Run a command the agent may not run on its own'), where: dir ?? '', ...unknownEffect() };
}

/** git push: which branch goes where, how many commits, and whether it forces, deletes or reaches the main branch. */
function explainPush(args, dir) {
  const [remote = 'origin', spec = ''] = args.filter(a => !a.startsWith('-'));
  const current = gitOut(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
  const repo = repoLabel(gitOut(dir, 'remote', 'get-url', remote)) || remote;
  const every = args.some(a => a === '--all' || a === '--mirror');
  const deleting = args.some(a => a === '--delete' || a === '-d') || spec.startsWith(':');
  const forcing = args.some(a => /^(-f|--force|--force-with-lease(=.*)?|--force-if-includes|--mirror)$/.test(a)) || spec.startsWith('+');
  const [source, target] = spec.replace(/^[+:]/, '').split(':');
  let branch = (target ?? source ?? '').replace(/^refs\/heads\//, '');
  if (!branch || branch === 'HEAD') branch = current || '?';
  const where = `${repo} · ${every ? t('every branch') : t('branch {branch}', { branch })}`;
  if (deleting) return { summary: t('Delete branch {branch} from {repo}', { branch, repo }), where, change: t('The branch disappears from the repository online; the copy on this computer, if there is one, stays.'), undo: t('Yes, while the branch is on this computer: sending it again brings it back.'), risk: 'medium', why: t('Whoever was using that branch loses it.') };
  const known = !every && gitOut(dir, 'rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`);
  const count = known ? gitOut(dir, 'rev-list', '--count', `${remote}/${branch}..${source && source !== 'HEAD' ? source : 'HEAD'}`) : '';
  const main = /^(main|master)$/.test(branch);
  const change = [
    every ? t('The commits saved only on this computer go there, visible to whoever has access to the repository.')
      : !known && current ? t('Branch {branch} does not exist there yet: it is created with all its commits, visible to whoever has access to the repository.', { branch })
      : Number(count) > 0 ? t('The commits saved only on this computer ({count}) go there, visible to whoever has access to the repository.', { count })
      : t('The commits saved only on this computer go there, visible to whoever has access to the repository.'),
    main ? t('It is the main branch: the change takes effect straight away, without a pull request.') : '',
    forcing ? t('It is a forced send: the branch history there is replaced, and commits that exist only there are lost.') : '',
  ].filter(Boolean).join(' ');
  return {
    summary: every ? t('Send every branch to {repo}', { repo }) : t('Send the commits of branch {branch} to {repo}', { branch, repo }),
    where, change,
    undo: forcing ? t('No: what is replaced may not come back.') : t('Partly: a new commit can undo the changes, but what was sent stays in the history.'),
    ...(forcing ? { risk: 'high', why: t('Work that exists only in the repository online can be lost.') }
      : main ? { risk: 'high', why: t('It changes the main branch, which others, and whatever updates itself from it, use straight away.') }
      : { risk: 'medium', why: t('The code becomes visible to others (to everyone, if the repository is public): check that nothing private goes with it.') }),
  };
}

// ---------- Codex, headless ----------

/**
 * Codex's arguments for a turn in the app: "codex exec" the first time, "codex exec resume <thread>" after, with the
 * events as JSON lines and the message through standard input, as a step's (codexStepArgs in src/tools.mjs): without the
 * owner's own Codex configuration or interactive prompts, in its workspace-write sandbox with
 * the network. Besides the session's folder it writes "writable" (codexWritable); its git keeps its addresses, since
 * Chiefmate's guard ("guardFile", codexGuardRules) holds what Claude Code asks the owner for until they allow it; its MCP
 * servers ("servers", from codexServers) and model and effort (codexTurnLevels) as given. images: the owner's, with -i;
 * system: the instructions added to Codex's own on every turn (its developer instructions, appInstructions).
 */
export function codexArgs(session, images = [], system = null, { servers = null, guardFile = null, writable = [], model = session.model ?? null, effort = null, windows = codexWindowsSandbox() } = {}) {
  const resume = !!session.toolSession && (session.turns ?? 0) > 0;
  const autoReview = session.codexAutoReview === true && !!guardFile && !session.charge && !session.readOnlyCopy;
  const review = autoReview ? "Codex may review commands automatically. For cleanup, verify the exact target and remove only your own disposable test files after saving results. A Codex denial is not a Chiefmate permission card. Stop that cleanup and report any leftovers." : '';
  const instructions = [system, windowsToolAdvice(windows), review].filter(Boolean).join('\n\n');
  return codexStepArgs({ dir: session.cwd, model, effort, session: resume ? { resume: true, id: session.toolSession } : {}, servers, guardFile, writable, push: true, autoReview, images, instructions, windows });
}

// A Codex session's guard (src/codexguard.mjs): its rules, written afresh before each turn, the commands it refused,
// and GitHub's sign-in for its git during a turn (codexGitEnvironment).
const GUARDS = path.join(SESSIONS, 'guard');
const guardRulesFile = id => path.join(GUARDS, `${id}.json`);
const refusalsFile = id => path.join(GUARDS, `${id}.refused.jsonl`);
const signinFile = id => path.join(GUARDS, `${id}.signin`);

/**
 * A Codex session's guard rules, as a Claude Code session's rules have them (sessionAccess): what waits for the owner's
 * yes (ASK_FIRST, but what they allowed in this session), the files no session reads (the owner's key, Chiefmate's
 * secrets) and the guard's own folder, with where its refusals are written down.
 */
export function codexGuardRules(config, session) {
  const { disallowed } = sessionAccess(session);
  return { session: true, owner: config.owner || 'the owner', paths: [...deniedPaths(disallowed), GUARDS.replaceAll('\\', '/')], asks: ASK_FIRST, allowed: session.allowed ?? [], refusals: refusalsFile(session.id) };
}

const ASKPASS = fileURLToPath(new URL('./codexaskpass.mjs', import.meta.url)).replaceAll('\\', '/');

/**
 * Git's settings in a Codex session on Windows. A restricted token can fail to start Git's own shell and a dedicated
 * account has no access to the owner's credential manager. TLS through OpenSSL, no credential helper nor
 * terminal prompt, and GitHub's sign-in from codexaskpass.mjs, out of "signin" (gh's, taken before the turn:
 * takeSignin; none in the tests). Elsewhere, none. env: the environment they join, for its own GIT_CONFIG_COUNT.
 */
export function codexGitEnvironment(signin, env = {}, platform = process.platform) {
  if (platform !== 'win32') return {};
  const from = Number(env.GIT_CONFIG_COUNT) || 0;
  const pairs = [['http.sslBackend', 'openssl'], ['credential.helper', '']];
  return {
    GIT_CONFIG_COUNT: String(from + pairs.length),
    ...Object.fromEntries(pairs.flatMap(([key, value], i) => [[`GIT_CONFIG_KEY_${from + i}`, key], [`GIT_CONFIG_VALUE_${from + i}`, value]])),
    GIT_ASKPASS: ASKPASS, GIT_TERMINAL_PROMPT: '0', CHIEFMATE_GIT_SIGNIN: signin,
    ...(path.basename(signin) === 'hosts.yml' ? { GH_CONFIG_DIR: path.dirname(signin) } : {}),
  };
}

/**
 * Git and gh share a single temporary sign-in on a dedicated Windows account. JSON is valid YAML. A v1 config
 * prevents gh from trying to migrate the owner's account. Only the directory and file names go in the environment.
 */
export function turnSignin(id, windows, token) {
  if (!validId(id)) throw new Error(t('Session not found.'));
  const file = signinFile(id);
  rmSync(file, { force: true });
  if (windows !== 'elevated') {
    if (token) writeFileSync(file, token, { mode: 0o600 });
    return { file, close: () => rmSync(file, { force: true }) };
  }
  const dir = mkdtempSync(path.join(ensureDir(GUARDS), 'gh-'));
  const hosts = path.join(dir, 'hosts.yml');
  const close = () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  try {
    writeFileSync(path.join(dir, 'config.yml'), 'version: 1\n');
    if (token) writeFileSync(hosts, JSON.stringify({ 'github.com': { oauth_token: token, git_protocol: 'https' } }), { mode: 0o600 });
    return { file: hosts, close };
  } catch (error) {
    close();
    throw error;
  }
}

async function takeSignin(id, windows) {
  if (process.env.CHIEFMATE_SMOKE || process.env.CHIEFMATE_TEST) return turnSignin(id, windows, '');
  const token = await new Promise(resolve => {
    try {
      execFile('gh', ['auth', 'token', '--hostname', 'github.com'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 }, (error, stdout) => resolve(error ? '' : String(stdout).trim()));
    } catch {
      resolve('');
    }
  });
  return turnSignin(id, windows, token);
}

/**
 * The folders a Codex session writes besides its own (its sandbox writes only the session's folder): its repository's
 * git folders (Codex keeps .git read-only, and a commit failed: "index.lock: Permission denied"; a separate copy's are in
 * its clone's) and the project's personal documentation in the owner's own clone of the library (never Chiefmate's
 * copy, which is reset from GitHub).
 */
export function codexWritable(config, session) {
  const dirs = [];
  const git = spawnSync('git', ['-C', session.cwd, 'rev-parse', '--absolute-git-dir', '--git-common-dir'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  if (git.status === 0) for (const line of String(git.stdout).split(/\r?\n/).map(x => x.trim()).filter(Boolean)) dirs.push(path.resolve(session.cwd, line));
  const project = session.project ? config.projects?.[session.project] : null;
  const docs = project ? docsFolder(config, project, libraryForWork(session.work?.tree)) : null;
  if (docs && !docs.copy) dirs.push(docs.dir);
  return [...new Set(dirs.map(d => d.replaceAll('\\', '/')))];
}

/** A Codex session's model and effort: its profile's model, else the Codex account's; the account's effort (src/accounts.mjs). */
export function codexTurnLevels(config, session) {
  const account = codexAccount(config);
  return { model: session.model ?? account?.codex.model ?? null, effort: account?.codex.effort ?? null };
}

const sizeOf = file => {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
};

/** The commands the guard refused in a Codex session since "from" (the size its refusals file had), as Claude Code's denials. */
export function refusalsSince(id, from = 0) {
  let text = '';
  try {
    text = readFileSync(refusalsFile(id)).subarray(from).toString('utf8');
  } catch {
    return [];
  }
  return text.split('\n').filter(Boolean).flatMap(line => {
    try {
      const r = JSON.parse(line);
      return [{ tool_name: 'Bash', tool_input: { command: String(r.command ?? '') }, guard: true, ...(r.id ? { tool_use_id: r.id } : {}) }];
    } catch {
      return [];
    }
  });
}

/**
 * One turn of Codex in the app, with what a Claude Code turn has: its MCP servers (the browser kept between turns, as
 * Claude Code's), the folders it writes, the network and Chiefmate's guard, tried first as Codex will run it: a turn
 * whose guard doesn't answer doesn't start (Codex lets a command through when its guard fails, and its sandbox on
 * Windows never closes the network). The commands the guard refused come back as the turn's "denials", for the owner's
 * cards (addPermissions), as Claude Code's refusals do.
 */
async function codexTurn(config, session, { prompt, images = [], mcp, log, onEvent, turn }) {
  ensureDir(GUARDS);
  const rules = guardRulesFile(session.id);
  writeFileSync(rules, JSON.stringify(codexGuardRules(config, session)));
  const servers = await codexServers(browserServers(config, mcp.servers, { ...sessionBrowser(session), keep: recordFile(session.id) }));
  for (const problem of servers.problems) note(session.id, t('An MCP server could not go to Codex: {problem}', { problem }), { error: true });
  const own = codexEnvironment({ ...sessionEnv(session.id), ...servers.env }, { liveReview: session.codexAutoReview === true });
  if (!(await guardWorks(rules, own))) {
    return { ok: false, error: t("Chiefmate's guard for Codex didn't answer as it should, so this turn didn't start: Codex never works here without it. Send your message again to try once more.") };
  }
  const windows = codexWindowsSandbox(own.CODEX_HOME);
  const signin = await takeSignin(session.id, windows);
  try {
    // stopped while the guard was tried or the sign-in taken
    if (turn.ending || turn.interrupted) return { ok: false, canceled: true, error: null };
    const env = { ...own, ...codexGitEnvironment(signin.file, own) };
    const before = sizeOf(refusalsFile(session.id));
    const args = codexArgs(session, images, appInstructions(config, session, mcp, { standing: false }), { servers, guardFile: rules, writable: codexWritable(config, session), windows, ...codexTurnLevels(config, session) });
    const run = runCodex({ session, args, env, prompt, log, onEvent, guardFile: rules });
    Object.assign(turn, { pid: run.pid ?? null, cancel: () => run.cancel(t('interrupted by you')) });
    const result = await run.promise;
    return { ...result, denials: refusalsSince(session.id, before) };
  } finally {
    signin.close();
  }
}

/** A shell command as Codex reports it, without the shell around it ("pwsh.exe -Command '...'"). */
const bareCommand = command => String(command ?? '')
  .replace(/^"?[^"\s]*?(pwsh|powershell|cmd|bash|sh)(\.exe)?"?\s+(-NoProfile\s+|-NoLogo\s+)*(-Command|-lc|-c|\/d \/c|\/c)\s+/i, '')
  .replace(/^(["'])([\s\S]*)\1$/, '$2');

// A shell block can end successfully even after Git failed earlier. Match Git's own diagnostics, not a
// file already locked by another process. Never replay the command or infer a permission grant.
function gitWriteDenied(item) {
  if (!/\bgit(?:\.exe)?\s/i.test(item.command ?? '')) return false;
  const output = String(item.aggregated_output ?? '');
  return /^(?:fatal: Unable to create|error: cannot (?:open|lock ref)) [^\r\n]*\.git[\\/](?:FETCH_HEAD|[^\r\n]+\.lock)['"]?: (?:Permission denied|Access is denied)\.?\s*$/im.test(output)
    || /^error: insufficient permission for adding an object to repository database [^\r\n]*\.git[\\/]objects\s*$/im.test(output);
}

/** One Codex event as what the app shows: { type: 'say' | 'action', text, failed }, or null. */
export function codexItem(event, dir, retries) {
  const item = event?.item ?? {};
  const done = event?.type === 'item.completed';
  const file = p => (p ? path.relative(dir, p) || p : '');
  switch (item.type) {
    case 'agent_message':
      return done && String(item.text ?? '').trim() ? { type: 'say', text: item.text } : null;
    case 'command_execution':
      if (!done) return { type: 'action', text: t('Running {name}', { name: operation(bareCommand(item.command)) }) };
      if (powerShellDenied(item)) {
        completedCall({ ...item, status: 'failed' }, bareCommand(item.command), retries);
        return { type: 'action', failed: true, text: powerShellNotice() };
      }
      const checked = liveGitResult(bareCommand(item.command), item.aggregated_output, item.status === 'failed' || !!item.exit_code);
      if (checked) return { type: 'action', failed: checked !== 'current', text: {
        current: t('This checkout includes the latest version of the base branch on GitHub.'),
        behind: t('This checkout may be missing changes from GitHub. Check the differences before editing.'),
        stale: t('Git could not refresh the local tracking reference. Check the remote version before editing.'),
        unknown: t('The GitHub version could not be verified. Do not assume this checkout is up to date.'),
      }[checked] };
      if (gitWriteDenied(item)) {
        completedCall({ ...item, status: 'failed' }, bareCommand(item.command), retries);
        if (/\bgit(?:\.exe)?\s+fetch\b/i.test(item.command)) {
          return { type: 'action', failed: true, text: t('Git could not write the tracking reference. Verify the remote version directly before editing.') };
        }
        return { type: 'action', failed: true, text: t('Git could not write to this repository. Check which changes were saved before continuing. A separate working copy can help.') };
      }
      return completedCall(item, bareCommand(item.command), retries);
    case 'file_change':
      if (!done) return null;
      return { type: 'action', text: (item.changes ?? []).map(c => (c.kind === 'add' ? t('Wrote {file}', { file: file(c.path) }) : c.kind === 'delete' ? t('Deleted {file}', { file: file(c.path) }) : t('Edited {file}', { file: file(c.path) }))).join('; ') || t('Edited files') };
    case 'web_search':
      return done ? null : { type: 'action', text: t('Searched the web: {query}', { query: clip(item.query, 120) }) };
    case 'mcp_tool_call':
      return done ? completedCall(item, '', retries) : { type: 'action', text: t('Used {tool}', { tool: toolLabel(item) }) };
    case 'todo_list':
      return done ? null : { type: 'action', text: t('Updated the to-do list') };
    case 'error':
      return codexNotice(item.message) ? null : { type: 'action', failed: true, text: clip(item.message, 300) };
    default:
      return null;
  }
}

/**
 * One turn of Codex, headless, with its arguments (codexArgs) and environment (codexEnvironment: without Windows' app
 * aliases on the PATH, which Codex's sandbox can't start). Returns { promise, cancel, pid }, as runClaude does; the result
 * has "session" (the thread).
 */
function runCodex({ session, args, env, prompt, log, onEvent, guardFile }) {
  const tool = spawnable('codex');
  const retries = new Set();
  const shell = process.platform === 'win32' ? watchPowerShell(guardFile, env) : null;
  const child = spawnBackground(tool.command, [...tool.prefix, ...args], { cwd: session.cwd, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const out = createWriteStream(log, { flags: 'a' });
  let thread = null;
  let failure = null;
  let activity = false;
  let finished = false;
  let tokens;
  let canceled = null;
  let stderr = '';
  const timer = setTimeout(() => cancel(t('went over the time limit ({minutes} min)', { minutes: TURN_MINUTES })), TURN_MINUTES * 60_000);
  function cancel(reason = t('canceled')) {
    canceled = reason;
    if (!child.pid || child.exitCode !== null) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    else child.kill('SIGTERM');
  }
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  child.stderr.on('data', d => (stderr = (stderr + d).slice(-4000)));
  createInterface({ input: child.stdout }).on('line', line => {
    out.write(`${line}\n`);
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      activity = true; // Unknown output: no automatic replay.
      return;
    }
    // Even a completed command with no matching start can have effects.
    if (event.item ? !['error', 'reasoning'].includes(event.item.type)
      : !['thread.started', 'turn.started', 'turn.failed', 'error'].includes(event.type)) activity = true;
    if (event.type === 'thread.started') thread = event.thread_id;
    else if (event.type === 'turn.completed') {
      finished = true;
      const usage = event.usage;
      if (usage) tokens = { input: usage.input_tokens, output: usage.output_tokens };
    }
    else if (event.type === 'turn.failed') failure = event.error?.message ?? 'turn failed';
    else if (event.type === 'error') failure = event.message ?? 'error';
    else {
      shell?.observe(event);
      const item = codexItem(event, session.cwd, retries);
      if (item) onEvent(item);
    }
  });
  const promise = new Promise(resolve => {
    child.on('error', error => {
      clearTimeout(timer);
      resolve({ ok: false, error: t("Couldn't start {tool}: {error}", { tool: 'Codex', error: error.message }) });
    });
    child.on('close', code => {
      shell?.close();
      clearTimeout(timer);
      out.end();
      const ok = finished && !failure && !canceled;
      const error = canceled ?? failure ?? (ok ? null : t('{tool} ended without finishing its turn (exit code {code}). {output}', { tool: 'Codex', code, output: clip(stderr.trim(), 600) }));
      const result = { ok, canceled: !!canceled, error, session: thread ?? session.toolSession ?? null, tokens };
      // Only an explicit provider error counts. A successful answer can quote the same words.
      if (!finished && !canceled && /usage[ _-]limit[ _-]reached|(?:hit|reached|exceeded) (?:your |the )?(?:codex )?usage limit/i.test(failure ?? '')) {
        result.limit = { text: failure, rejected: true };
        result.refusedBeforeWork = !activity;
      }
      // the consumption ledger, as a live session's Claude Code turn (src/consumption.mjs)
      recordSpend(spendEntry({ spend: { purpose: 'live', project: session.project ?? null, agent: session.work ? 'work' : 'live' }, result, tool: 'codex', resumed: !!session.toolSession }));
      resolve(result);
    });
  });
  return { promise, cancel, pid: child.pid };
}

/** The open requests of the sessions (Codex to sign in, a permission to give), as the app shows the steps' ones. */
export function sessionRequests() {
  return listSessions().flatMap(s => (s.requests ?? []).filter(r => r.status === 'open').map(r => ({
    ...r, run: null, session: s.id, title: s.name, project: s.project, agent: null, runStatus: s.status,
  })));
}

/** "Done" on a session's request: the session starts now (Codex signed in), or the permission asked is given. */
export function finishSessionRequest(id, requestId, by = 'owner') {
  const session = readSession(id);
  const request = session?.requests?.find(r => r.id === requestId);
  if (!request) throw new Error(t('Request not found.'));
  if (request.kind === 'permission') return answerPermission(id, requestId, true);
  if (request.status === 'open') Object.assign(request, { status: 'done', done: now(), by });
  saveSession(session);
  if (session.status === 'login') launch(session);
  return request;
}

let checking = false;
/** Every 15 seconds: recheck Codex usage waits and sign-ins. */
async function checkLogins() {
  if (checking) return;
  checking = true;
  try {
    const records = listSessions();
    for (const s of records) if (s.status === 'open' && s.usageWait) deliverSession(s.id);
    for (const s of records.filter(x => x.status === 'login')) {
      if (!(await codexSignedIn())) continue;
      const open = (s.requests ?? []).find(r => r.status === 'open');
      if (open) finishSessionRequest(s.id, open.id, 'check');
      else launch(s);
    }
  } finally {
    checking = false;
  }
}

// The sessions seen open, so the manager hears when one ends: its window closed, or the tool exited (recorded by the
// window itself, or by sessionsState once its process is gone). Not when the owner ended it from Chiefmate.
let seenOpen = null;
export function watchEnded(records = listSessions()) {
  // The owner's free terminal tells its own end, with its summary (src/terminal.mjs).
  const ended = seenOpen ? records.filter(s => seenOpen.has(s.id) && s.status === 'ended' && s.endedBy !== 'owner' && !s.terminal) : [];
  // Its window closed by itself or ended by the owner: either way its work is at rest.
  for (const s of seenOpen ? records.filter(x => seenOpen.has(x.id) && x.status === 'ended') : []) rested(s);
  for (const s of ended) {
    const exit = s.exitCode != null && s.exitCode !== 0 ? `, the tool exited with code ${s.exitCode}` : '';
    reportEvent('session_ended', `The live session "${s.name}" (${s.tool}${s.project ? `, project ${s.project}` : ''}, session ${s.id}) ended at ${formatDateTime(s.ended ?? now())}${exit}.`);
  }
  seenOpen = new Set(records.filter(s => OPEN.includes(s.status)).map(s => s.id));
  return ended;
}

export function startSessions() {
  // A turn cut off by a restart (Chiefmate stopped or crashed; an update pauses the turns first): the session stays
  // open, and the agent is told.
  for (const s of listSessions().filter(x => x.mode === 'app' && x.working)) {
    note(s.id, t('Chiefmate restarted while the agent was working: that turn was cut off. Your next message tells it.'));
    saveSession({ ...s, working: null, interrupted: s.working });
  }
  // A consultation cut off by the restart: its entry ends as failed, so the app stops showing it as going on.
  for (const s of listSessions().filter(x => x.consulting)) {
    const c = s.consulting;
    noteConsult(s.id, { consult: c.id, agent: c.agent, name: c.name, status: 'failed', by: c.by, error: t('Chiefmate restarted before the answer came') });
    saveSession({ ...readSession(s.id), consulting: null });
  }
  startProjectNews();
  // The turns paused for an update carry on, and the messages left in the queues go.
  resumeSessions();
  setInterval(() => {
    checkLogins().catch(error => console.error('Sessions:', error.message));
    // The owner's free terminals whose window closed: their summary, the crew given back, the manager told.
    checkTerminals().catch(error => console.error('Free terminal:', error.message));
    try {
      watchEnded();
      checkIdleWork();
    } catch (error) {
      console.error('Sessions:', error.message);
    }
  }, 15_000);
  watchEnded();
}

/**
 * The "Work now" sessions quiet for IDLE_MINUTES (no turn going on, nothing new since the last summary): their summary
 * is written for the next conversation, the crew's runs they paused go on and the manager is told; they stay open
 * (closeWork in src/worknow.mjs). Returns the ids.
 */
export function checkIdleWork(at = Date.now(), close = closeWork) {
  const idle = listSessions().filter(s => {
    // A consultation going on (src/consult.mjs) is the owner's activity too.
    if (!s.work || s.mode !== 'app' || s.status !== 'open' || live.has(s.id) || consulting(s.id) || !s.turns || !s.lastTurn?.at) return false;
    return at - Date.parse(s.lastTurn.at) >= IDLE_MINUTES * 60_000 && !(s.work.summarized && s.work.summarized >= s.lastTurn.at);
  });
  for (const s of idle) close(s.id, { ended: false }).catch(error => console.error('Work now:', error.message));
  return idle.map(s => s.id);
}

/**
 * Where a session in the app stands, for the app and the manager: "usage" (waiting for Codex usage),
 * "working" (a turn going on), "paused" (its turn
 * paused for an update of Chiefmate, to carry on by itself), "permission" (it asks the owner to allow something),
 * "login" (Codex to sign in), "waiting" (the owner's turn) or "ended".
 */
function appPhase(s) {
  if (s.status === 'ended') return 'ended';
  if (s.status === 'login') return 'login';
  if (s.usageWait) return 'usage';
  if (live.get(s.id)?.pausing || s.paused) return 'paused';
  // a turn that answered, kept only by what it left running in the background, is not at work (freeTurn)
  if (live.has(s.id) && !live.get(s.id).answered) return 'working';
  if ((s.requests ?? []).some(r => r.status === 'open' && r.kind === 'permission')) return 'permission';
  return 'waiting';
}

// The last thing said in each session, read again only when its history grows (the app asks every few seconds).
const saidCache = new Map();
/** The last thing the agent said in a session, for the summaries. */
function lastSaid(id) {
  const size = existsSync(historyFile(id)) ? statSync(historyFile(id)).size : 0;
  const cached = saidCache.get(id);
  if (cached?.size === size) return cached.said;
  const { items } = sessionHistory(id, null, 60);
  const said = [...items].reverse().find(e => e.kind === 'say')?.text ?? cached?.said ?? '';
  saidCache.set(id, { size, said });
  return said;
}

/**
 * The sessions for the app: the profiles, and the sessions open or waiting, with their process (alive, memory, since
 * when) from the latest reading of this computer. A session in a window whose process is gone, in a reading taken
 * over a minute after it opened, is recorded as ended. A session in the app has a process only while a turn
 * goes on, and the browser it keeps between them (src/browserhost.mjs): neither says it is open.
 */
export function sessionsState(config = loadConfig(), machine = computer(config)) {
  const seen = new Map((machine.sessions ?? []).map(s => [s.id, s]));
  const records = listSessions();
  const measured = machine.measured ? Date.parse(machine.measured) : 0;
  for (const s of records) {
    if (s.mode === 'app' || !['starting', 'open'].includes(s.status) || seen.has(s.id) || !machine.supported || !measured) continue;
    if (measured - Date.parse(s.started ?? s.created) > 60_000) Object.assign(s, saveSession({ ...s, status: 'ended', ended: now() }));
  }
  const brief = s => {
    const p = seen.get(s.id);
    const app = s.mode === 'app';
    return {
      id: s.id, profile: s.profile, name: s.name, tool: s.tool, project: s.project, folder: s.library_folder, cwd: s.cwd, model: s.model, charge: !!s.charge,
      // quiet: since when a "Work now" session that holds the crew went quiet, the crew going on meanwhile; stale: quiet
      // for a day, the owner's next message starts a new conversation (src/worknow.mjs).
      ...(s.work ? { work: true, member: s.member ?? null, memberName: s.memberName ?? null, copy: !!s.work.copy, held: s.work.held ?? [], heldTitles: (s.work.held ?? []).map(run => s.work.titles?.[run] ?? run), quiet: s.work.quiet && holdsCrew(s.work, config) ? s.work.quiet : null, stale: staleWork(s) } : {}),
      ...conversationLabel(config, s),
      ...(s.work?.tree ? { separateTree: true, released: !!s.work.tree.released, base: s.work.tree.base.slice(0, 10) } : {}),
      ...(s.work?.continuedBy ? { continuedBy: s.work.continuedBy } : {}),
      ...(s.terminal ? { terminal: true, held: s.terminal.held ?? [], heldTitles: (s.terminal.held ?? []).map(run => s.terminal.titles?.[run] ?? run), released: !!s.terminal.released, summary: s.terminal.summary ?? null } : {}),
      mode: app ? 'app' : 'window', status: s.status, started: s.started ?? s.created, ended: s.ended ?? null,
      alive: app ? live.has(s.id) : !!p, pid: p?.pid ?? (app ? live.get(s.id)?.pid : s.pid) ?? null, ram: p?.ram ?? 0,
      blocks: s.blocks ?? [], missing: s.missing ?? [], request: (s.requests ?? []).find(r => r.status === 'open') ?? null,
      ...(app ? {
        phase: appPhase(s), usageWait: s.usageWait ?? null, turn: turnOf(s.id), queued: (s.queue ?? []).length, turns: s.turns ?? 0, lastTurn: s.lastTurn ?? null,
        said: clip(lastSaid(s.id), 240), resumable: s.status === 'ended' && !!s.toolSession && !s.work?.continuedBy, asked: waitsForManager(s),
        // a crew member answering a consultation of this session (src/consult.mjs)
        consulting: s.consulting ? { name: s.consulting.name, agent: s.consulting.agent, since: s.consulting.at, by: s.consulting.by } : null,
      } : {}),
    };
  };
  return {
    profiles: sessionProfiles(config).map(p => ({ id: p.id, name: p.name, tool: p.tool, project: p.project, folder: p.library_folder, blocks: p.prompt_blocks, model: p.model, auto: p.auto })),
    open: records.filter(s => OPEN.includes(s.status)).map(brief),
    // A retained checkout must remain reachable even after eight other sessions have ended.
    recent: records.filter(s => !OPEN.includes(s.status)).filter((s, i) => i < 8 || (s.work?.tree && !s.work.tree.released && !s.work.continuedBy)).map(brief),
  };
}

/**
 * One session for its conversation in the app: { session (as sessionsState gives it), queue, requests (open),
 * history: { items, next } from entry "from" on }.
 */
export function sessionView(id, from = null, config = loadConfig()) {
  const record = readSession(id);
  if (!record) throw new Error(t('Session not found.'));
  const all = sessionsState(config);
  const session = [...all.open, ...all.recent].find(s => s.id === id)
    ?? { id, name: record.name, tool: record.tool, project: record.project, folder: record.library_folder, charge: !!record.charge, mode: record.mode ?? 'window', status: record.status, started: record.started ?? record.created, ended: record.ended ?? null, phase: record.status === 'ended' ? 'ended' : 'waiting', resumable: record.mode === 'app' && record.status === 'ended' && !!record.toolSession, turns: record.turns ?? 0 };
  // Whom the owner may call by name here ("@Name", src/consult.mjs): the project's crew, active ones.
  let crew = [];
  try {
    crew = record.project ? consultable(config, record.project).filter(c => c.active).map(c => ({ key: c.key, id: c.id, name: c.name, specialty: c.specialty })) : [];
  } catch {
    // the crew is a convenience: the conversation shows without it
  }
  return {
    session: { ...session, ...conversationLabel(config, record), cwd: record.cwd, model: record.model, blocks: record.blocks ?? [] },
    crew,
    queue: record.queue ?? [],
    requests: (record.requests ?? []).filter(r => r.status === 'open'),
    history: sessionHistory(id, from),
  };
}

/** One session, in one line, for the manager. */
function sessionLine(s, config) {
  const where = s.project ? `project ${s.project}` : s.folder ? `library folder ${s.folder}` : s.cwd;
  const head = `- ${s.name} [${s.id}] (${s.tool === 'codex' ? 'Codex' : 'Claude Code'}, ${s.mode === 'app' ? 'in the app' : 'in a window'}, ${where})`;
  if (s.status === 'login') return `${head}: waiting for the owner to sign in to Codex.`;
  if (s.terminal) return `${head}: ${terminalLine(config, s)}`;
  if (s.mode !== 'app') return `${head}: ${s.alive ? 'open' : 'starting'} since ${formatDateTime(s.started)}${s.ram ? `, ${formatBytes(s.ram)}` : ''}.`;
  const phase = {
    working: s.turn?.waiting
      ? `the agent is waiting since ${formatDateTime(s.turn.waiting.since)} (${clip(s.turn.waiting.said || s.turn.waiting.action, 120)}); a message reaches it at once`
      : `the agent is working (turn since ${formatDateTime(s.turn?.since)}${s.turn?.last ? `, last action: ${clip(s.turn.last.text, 100)}` : ''})`,
    paused: 'its turn is paused for an update of Chiefmate and carries on by itself after the restart',
    usage: `waiting for Codex usage, automatic retry by ${formatDateTime(s.usageWait?.until)}`,
    permission: `asks the owner to allow: ${clip(s.request?.what, 120)}`,
    waiting: "the owner's turn (the agent waits for a message)",
  }[s.phase] ?? s.phase;
  const said = s.said ? ` Last said: "${clip(s.said.replace(/\s+/g, ' '), 160)}"` : '';
  // Its agent wrote to the manager and has no answer yet: the manager answers it there (chat reply).
  const asked = s.asked ? ` Its agent wrote to you at ${formatDateTime(s.asked)} and has no answer from you yet: node src/cli.mjs chat reply ${s.id} "<your answer>".` : '';
  return `${head}: ${phase}; open since ${formatDateTime(s.started)}, ${s.turns} turn(s)${s.queued ? `, ${s.queued} message(s) in its queue` : ''}${s.ram ? `, ${formatBytes(s.ram)}` : ''}.${said}${asked}`;
}

/** For the manager's situation: each session open, in one line. */
export function sessionsLine(config, machine = computer(config)) {
  const { open, profiles: all } = sessionsState(config, machine);
  const profiles = all.filter(p => !p.auto);
  const available = profiles.map(p => p.id).join(', ');
  const owner = config.owner || 'the owner';
  return [
    `Live sessions (${owner} working with an agent, in the app or in a window; not the crew, and not yours to end or write to unless ${owner} asks): ${open.length ? '' : 'none open.'}`,
    ...open.map(s => sessionLine(s, config)),
    `Read a session's history with node src/cli.mjs session log <id>; when ${owner} asks you to write to a session in the app, node src/cli.mjs session say <id> "<message>" --owner-asked.${available ? ` Profiles: ${available} (node src/cli.mjs session <profile> opens one).` : ''} Each project also has project-<id>-claude and project-<id>-codex, opened in ${owner}'s own clone of the project.`,
  ].join('\n');
}
