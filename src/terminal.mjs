// "Open in terminal": the owner's free Claude Code, in a window of its own (Windows Terminal, else PowerShell), on a
// project (in the owner's clone) or on Chiefmate itself (its installation folder), outside the queue, the reviews and
// the cards. Claude Code runs in its default permission mode with no guard hook: the owner approves each action in its
// own prompts. Only the rules that keep the claude.ai reading's browser profile, the owner's key and the secrets folder
// away from its file tools stay (terminalLimits in src/sessions.mjs). Its first message carries what "Work now" gives
// (src/worknow.mjs: the project, its notes, what the crew does there, what waits for the owner), the rules that always
// hold and the manager's line (its whole address goes in the instructions Claude Code adds to its own, managerSystem in
// src/sessions.mjs, so it holds for the whole conversation); the commands of Chiefmate run there carry the session's
// id (CHIEFMATE_SESSION), so they are the session's, never the owner's. Only the owner opens it: the project page's button (/api/terminal, with
// the owner's key, never from another device), the desktop shortcut (scripts/terminal.vbs) and "cli.mjs terminal" in
// their own terminal; never a step, the manager or a live session. While it is open, the crew's runs of the
// project wait (those going on pause at a safe point, and none starts) unless the owner lets them go on
// (releaseTerminal). Once its window closes, Chiefmate reads the conversation Claude Code saved (it opens with
// --session-id), summarizes it (what was done, the commits and files, the decisions, what is left), keeps the summary
// for the next conversation and tells the manager (checkTerminals, every 15 seconds in the server).
import { readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountHome, knownHomes, sessionAccount } from './accounts.mjs';
import { describeAction } from './claude.mjs';
import { loadConfig } from './config.mjs';
import { chiefmateProject } from './gaps.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { conversationFile, newestConversation } from './resume.mjs';
import { readRun } from './store.mjs';
import { clip, DATA, languageName, now, readJson, ROOT, WORKSPACES } from './util.mjs';
import { historyDigest, openingAnswer, projectSections, saveWorkNote, tellManager } from './worknow.mjs';
import { installationNote } from './update.mjs';
import { noTrace } from './workspace.mjs';

const OPEN = ['starting', 'open'];
// The profile of Chiefmate's own free terminal when the settings have no project for Chiefmate.
const CHIEFMATE_ID = 'chiefmate-terminal';

/** The profile id of a free terminal: "project-<id>-terminal", or Chiefmate's own without a project. */
export const terminalProfileId = projectId => (projectId ? `project-${projectId}-terminal` : CHIEFMATE_ID);

/** Whether a project is Chiefmate itself (its own project in the settings, or none). */
const isChiefmate = (config, projectId) => !projectId || projectId === chiefmateProject(config);

/**
 * The profile of a free terminal (never written to the settings): Claude Code, the project's blocks of the prompt builder
 * as an automatic profile has them (added by findProfile in src/sessions.mjs) and the project's external tools.
 */
export function terminalProfile(config, projectId = null) {
  const project = projectId ? config.projects?.[projectId] : null;
  if (projectId && !project) throw new Error(t('Unknown project: {id}', { id: projectId }));
  const name = isChiefmate(config, projectId) ? t('Free terminal') : t('Free terminal: {project}', { project: project.name ?? projectId });
  return {
    id: terminalProfileId(projectId), name, tool: 'claude', project: projectId ?? null, library_folder: null, prompt_blocks: [],
    model: config.default_model ?? null, cwd: null, mcp: [], auto: true, terminal: true,
  };
}

/** The profile behind a free terminal's profile id, or null when it is not one. */
export function findTerminalProfile(config, profileId) {
  if (profileId === CHIEFMATE_ID) return terminalProfile(config, null);
  const project = /^project-(.+)-terminal$/.exec(String(profileId ?? ''))?.[1];
  return project && config.projects?.[project] ? terminalProfile(config, project) : null;
}

/**
 * Where a free terminal opens: Chiefmate's installation folder for Chiefmate itself (the copy that runs, where its
 * state and its log are), else the owner's own clone of the project. cloneOf: projectClone of src/sessions.mjs.
 */
export function terminalWhere(config, projectId, cloneOf) {
  if (isChiefmate(config, projectId)) return { dir: ROOT, chiefmate: true };
  const dir = cloneOf(config.projects[projectId]);
  if (!dir) throw new Error(t('No clone of yours on this computer: set "local_clone" in its settings.'));
  return { dir, chiefmate: false };
}

/**
 * The free terminal's first message, after the prompt builder's blocks: who the agent is and how it works here, where,
 * the rules that always hold, the project's documentation, notes, memory, open matters and subjects left open (as
 * "Work now" gives them, projectSections in src/worknow.mjs), what happens when the window closes, and what to do
 * first. The manager's line goes at its end (withManager in src/sessions.mjs). where: { dir, chiefmate, crew (the
 * crew's runs in the project: { run, title, paused }) }. sessions: the live sessions; cli: Chiefmate's command line
 * (cliCommand in src/sessions.mjs).
 */
export function terminalContext(config, projectId, where, { cloneOf = () => null, sessions = [], cli = 'node src/cli.mjs', port = config.port || 4747 } = {}) {
  const owner = config.owner || 'the owner';
  const project = projectId ? config.projects[projectId] : null;
  const name = project?.name ?? projectId ?? 'Chiefmate';
  const parts = [];
  parts.push(`## You: Claude Code, working freely with ${owner}
${owner} opened this session with "Open in terminal": Claude Code in a window of its own, outside Chiefmate's queue, reviews and cards. You are not a member of Chiefmate's crew nor a step of a run: you work directly with ${owner}, who approves each of your actions in Claude Code's own permission prompts. No guard of Chiefmate checks your commands here. Talk in ${languageName(config.language || 'en')}, short and plain.`);
  const crew = where.crew ?? [];
  parts.push(`## Where you work
${where.chiefmate ? `Chiefmate's installation folder, the copy of Chiefmate that is running: ${where.dir}. Its app answers at http://localhost:${port}, \`${cli} status\` says what it is doing, and its server's log is ${path.join(DATA, 'server.log')}.` : `${owner}'s own clone of ${name}: ${where.dir}.`}${crew.length ? `\nThe crew's run${crew.length > 1 ? 's' : ''} in this project: ${crew.map(c => `"${c.title}"${c.paused ? ' (paused at a safe point while this window is open; it resumes when it closes)' : ''}`).join('; ')}.` : ''}${projectId ? `\nWhile this window is open, no run of the crew starts in ${name}, unless ${owner} lets the crew go on from the app.` : ''}`);
  const rules = [
    ...(project && noTrace(project) ? ['This project carries no trace of Chiefmate: no mention of Chiefmate, its crew or its agents in commits, branches, files or messages, and no co-author line.'] : []),
    `Personal data (names, e-mail addresses, paths with the user folder, keys and passwords, ${owner}'s own notes) never goes into a public repository.`,
    ...(project?.docs ? [`The personal documentation is ${owner}'s own: it never goes into the project's repository.`] : []),
    ...(where.chiefmate ? [`This folder is the running installation: a tracked file changed here and left uncommitted blocks Chiefmate's automatic update. Change nothing here: work in a separate copy (a git worktree, such as ${path.join(WORKSPACES, '.work', 'chiefmate-terminal')}) and end with a commit and a pull request; commit on the main branch here only if ${owner} tells you to.`, installationNote(owner)] : []),
    "Chiefmate's owner key, its secrets folder and the browser profile of its claude.ai reading are out of reach of your file tools: leave them alone.",
  ];
  parts.push(`## The rules that always hold\n${rules.map(r => `- ${r}`).join('\n')}`);
  // A window of its own: Chiefmate's notices don't reach it, so its state is said to be the opening's only.
  if (project) parts.push(...projectSections(config, projectId, { cloneOf, sessions, live: false }));
  parts.push(`## When the window closes
Chiefmate reads this conversation and gives its manager a summary: what was done, the commits and files, what ${owner} decided and what is left open. You don't need to report the end yourself.`);
  parts.push(`## Now
Read the documentation's index (when there is one) and what you need of the above, then ${openingAnswer(owner, `where ${name} stands and what is open`)} Then wait for what ${owner} wants to do.`);
  return parts.join('\n\n');
}

// ---------- The manager, told ----------

const projectName = (config, projectId) => (projectId ? config.projects?.[projectId]?.name ?? projectId : 'Chiefmate itself');
const sessionAbout = (config, s) => `${config.owner || 'The owner'}'s free terminal on ${projectName(config, s.project)} (Claude Code in a window of its own, session ${s.id}, in ${s.cwd})`;

/** The news when a free terminal opens: what it is, the crew's runs it paused and what the manager may do meanwhile. */
export function openedNews(config, session, paused = []) {
  const owner = config.owner || 'the owner';
  const name = projectName(config, session.project);
  const runs = paused.length ? ` The crew's run${paused.length > 1 ? 's' : ''} ${paused.map(c => `"${c.title}" [${c.run}]`).join('; ')} pause${paused.length > 1 ? '' : 's'} at a safe point and resume${paused.length > 1 ? '' : 's'} when it closes.` : '';
  const wait = session.project ? ` While it is open, no run of the crew starts in ${name} unless ${owner} lets the crew go on; queue no new work on it meanwhile unless ${owner} asks for it.` : '';
  return `${owner} opened a free terminal on ${name}: Claude Code in a window of its own (session ${session.id}, in ${session.cwd}), outside the queue, the reviews and the cards, with no guard of Chiefmate (${owner} approves each action in Claude Code's own prompts).${runs}${wait} Nothing waits for your answer. Its commands of Chiefmate come marked as this session's. When it closes, you get its summary.`;
}

/** A list of files on one line, with how many more past max. */
const fileList = (files, max = 20) => files.slice(0, max).join(', ') + (files.length > max ? `, and ${files.length - max} more` : '');

/** The news when a free terminal closed: its summary, its commits and files, and the crew's runs given back. */
export function closedNews(config, session, summary, talk, resumed = []) {
  const said = summary
    ? ` Done: ${clip(summary.done, 500)}${summary.decided ? ` Decided: ${clip(summary.decided, 300)}` : ''}${summary.open ? ` Left open: ${clip(summary.open, 400)}` : ''}`
    : talk ? ' Nothing was said in it after its opening.' : ' Claude Code saved no conversation of it.';
  const commits = talk?.commits.length ? ` Commits: ${talk.commits.map(c => `${c.sha} "${clip(c.subject, 80)}" (${c.branch})`).join('; ')}.` : '';
  const files = talk?.files.length ? ` Files changed: ${fileList(talk.files, 12)}.` : '';
  const back = resumed.length ? ` The crew's run ${resumed.join(', ')} went back to the queue.` : '';
  return `${sessionAbout(config, session)} closed at ${formatDateTime(session.ended ?? now())}.${said}${commits}${files}${back} Its whole conversation: node src/cli.mjs session log ${session.id}.`;
}

// ---------- Opening, letting the crew go on ----------

/** The crew's runs going on in a project: { run, title, agent }. */
async function crewOn(projectId) {
  const { liveRuns } = await import('./runs.mjs');
  return liveRuns().filter(l => l.project === projectId).map(l => ({ run: l.run, title: l.title, agent: l.agent }));
}

/**
 * Opens the owner's free terminal (or gives the one open: "existing"), on a project, or on Chiefmate itself with none
 * (its own project when the settings have one). The crew's runs going on in the project pause at a safe point, held
 * while the window is open and the owner hasn't let them go on; the manager is told. by: "app", "shortcut" or
 * "terminal". dryRun: only what it would open ({ profile, cwd, crew, prompt, args }). Never opened by an agent: only
 * the routes and the command the owner uses call it.
 */
export async function openTerminal(projectId = null, { by = 'app', dryRun = false, config = loadConfig() } = {}) {
  const project = projectId ? String(projectId) : chiefmateProject(config);
  if (project && !config.projects?.[project]) throw new Error(t('Unknown project: {id}', { id: project }));
  const sessions = await import('./sessions.mjs');
  const open = sessions.listSessions().find(s => s.terminal && (s.project ?? null) === project && OPEN.includes(s.status));
  if (open && !dryRun) return { ...open, existing: true };
  const profileId = terminalProfileId(project);
  const crew = project ? await crewOn(project) : [];
  const where = { ...terminalWhere(config, project, sessions.projectClone), crew: crew.map(c => ({ ...c, paused: true })) };
  if (dryRun) {
    const { profile, prompt } = sessions.planTerminal(config, profileId, where);
    const args = sessions.sessionArgs({ ...profile, cwd: where.dir }, config, '<first message>');
    return { dryRun: true, profile: profile.id, cwd: where.dir, crew: where.crew, prompt: sessions.withManager(prompt.text, config, '<session id>', { project: profile.project, member: profile.work ? profile.member : null }), args };
  }
  const session = await sessions.openSession(profileId, { origin: by, window: true, terminal: where, config });
  let paused = [];
  if (crew.length) {
    const { pauseLive } = await import('./runs.mjs');
    // Held while the window is open and the owner hasn't let the crew go on; otherwise, at its safe point, the run goes
    // back to the queue (src/runs.mjs).
    const holdWhile = run => () => {
      const s = sessions.readSession(session.id);
      return s?.status !== 'ended' && (s?.terminal?.held ?? []).includes(run);
    };
    paused = crew.filter(c => pauseLive(c.run, 'owner', { holdWhile: holdWhile(c.run) }));
    sessions.updateTerminal(session.id, { held: paused.map(c => c.run), titles: Object.fromEntries(paused.map(c => [c.run, c.title])) });
  }
  cached = null;
  tellManager(openedNews(config, session, paused), config);
  return sessions.readSession(session.id) ?? session;
}

/**
 * "Let the crew go on", the owner's click: the crew's runs the free terminal paused go back to the queue, and the
 * project's runs may start again while the window stays open. Returns the runs given back.
 */
export async function releaseTerminal(id) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (!session?.terminal) throw new Error(t('Session not found.'));
  if (session.terminal.released || session.status === 'ended') return [];
  const held = session.terminal.held ?? [];
  sessions.updateTerminal(id, { held: [], released: now() });
  cached = null;
  const { resume } = await import('./queue.mjs');
  for (const run of held) if (readRun(run)?.status === 'paused') resume(run);
  const config = loadConfig();
  tellManager(`${sessionAbout(config, session)}: ${config.owner || 'the owner'} let the crew go on in ${projectName(config, session.project)} while the window stays open${held.length ? `; the run ${held.join(', ')} went back to the queue` : ''}.`, config);
  return held;
}

// ---------- The queue's wait ----------

// The free terminals open, read again at most every 10 seconds: the queue asks at each of its ticks.
let cached = null;

/** The free terminals open, from their records in data/sessions (read here: src/sessions.mjs imports this module). */
function openTerminals(at = Date.now()) {
  if (cached && at - cached.at < 10_000) return cached.list;
  const dir = path.join(DATA, 'sessions');
  let list = [];
  try {
    list = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => readJson(path.join(dir, f), null)).filter(s => s?.terminal && OPEN.includes(s.status));
  } catch {
    // no session yet
  }
  cached = { at, list };
  return list;
}

/** Whether the crew's runs of a project wait for the owner's free terminal: one is open on it, and the crew wasn't let go on. */
export const terminalHold = (projectId, records = openTerminals()) => !!projectId && records.some(s => s.project === projectId && !s.terminal?.released);

// ---------- The conversation, from Claude Code's own file ----------

const WRITES = /^(Write|Edit|MultiEdit|NotebookEdit)$/;
const SHELL = /^(Bash|PowerShell)$/;
const textOf = content => (typeof content === 'string' ? content : Array.isArray(content) ? content.map(b => (typeof b === 'string' ? b : b?.text ?? '')).join('\n') : '');

/**
 * Claude Code's saved conversation of a session in a window (src/resume.mjs, conversationFile), or null: in the folder
 * it ran in (recorded when it opened; else its account's), else the newest copy in another folder Chiefmate knows.
 */
export function conversationOf(session, home = os.homedir(), config = undefined) {
  if (session?.tool !== 'claude' || !session.toolSession) return null;
  const ranIn = session.configDir ?? accountHome(sessionAccount(config, session), home);
  return conversationFile(ranIn, session.toolSession) ?? newestConversation(session.toolSession, knownHomes(config, home))?.file ?? null;
}

/**
 * What a conversation Claude Code saved says (its JSONL file): { items (as a session's history in the app has them:
 * owner, say and action, with "first" on the opening message), files (written by the agent), commits ({ branch, sha,
 * subject }, from git's answers to the agent's commits) }. Its own commands and notes, a compaction's summary and the
 * subagents' turns are left out. dir: the session's folder, for the files' names.
 */
export function readConversation(file, dir = '') {
  const out = { items: [], files: [], commits: [] };
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return out;
  }
  const shown = p => {
    const r = dir ? path.relative(dir, p) : '';
    return (r && !r.startsWith('..') && !path.isAbsolute(r) ? r : String(p)).replaceAll('\\', '/');
  };
  const commitCalls = new Set();
  let first = true;
  for (const line of text.split('\n')) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (!['user', 'assistant'].includes(e?.type) || e.isSidechain || e.isMeta || e.isCompactSummary) continue;
    const at = e.timestamp ?? null;
    const content = e.message?.content;
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
    for (const b of blocks) {
      if (e.type === 'user' && b?.type === 'tool_result') {
        if (!commitCalls.has(b.tool_use_id)) continue;
        for (const m of textOf(b.content).matchAll(/^\[(.+?) ([0-9a-f]{7,40})\] (.+)$/gm)) {
          if (!out.commits.some(c => c.sha === m[2])) out.commits.push({ branch: m[1], sha: m[2], subject: m[3].trim() });
        }
      } else if (e.type === 'user' && b?.type === 'text' && b.text?.trim()) {
        const said = b.text.trim();
        // Claude Code's own lines: a slash command, its output, the caveat before them.
        if (/^<(command-|local-command-)/.test(said) || /^Caveat: /.test(said)) continue;
        out.items.push({ at, kind: 'owner', text: said, ...(first ? { first: true } : {}) });
        first = false;
      } else if (e.type === 'assistant' && b?.type === 'text' && b.text?.trim()) {
        out.items.push({ at, kind: 'say', text: b.text.trim() });
      } else if (e.type === 'assistant' && b?.type === 'tool_use') {
        const input = b.input ?? {};
        out.items.push({ at, kind: 'action', text: describeAction(b.name, input, dir || undefined) });
        const written = WRITES.test(b.name) ? input.file_path ?? input.notebook_path : null;
        if (written && !out.files.includes(shown(written))) out.files.push(shown(written));
        if (SHELL.test(b.name) && /\bgit\b.*\bcommit\b/.test(String(input.command ?? ''))) commitCalls.add(b.id);
      }
    }
  }
  return out;
}

// ---------- The summary, for the manager and the next conversation ----------

const LABELS = { done: /^(done|feito)$/i, decided: /^(decided|decidido|decisões|decisoes)$/i, open: /^(open|em aberto|pendente|pendências|pendencias)$/i };
const nothing = text => (/^(none|nothing|nada|nenhum|nenhuma)\.?$/i.test(text) ? '' : clip(text, 1200));

/** The summary's parts from the quick model's answer ("Done:", "Decided:" and "Open:", also in Portuguese), or null. */
export function parseTerminalSummary(answer) {
  const text = String(answer ?? '').replace(/\*\*/g, '').trim();
  if (!text) return null;
  const parts = { done: '', decided: '', open: '' };
  let key = null;
  for (const line of text.split('\n')) {
    const m = /^\s*([^:\n]{2,20}):\s*(.*)$/.exec(line);
    const label = m ? Object.keys(LABELS).find(k => LABELS[k].test(m[1].trim())) : null;
    if (label) [key, parts[label]] = [label, m[2].trim()];
    else if (key && line.trim()) parts[key] = `${parts[key]} ${line.trim()}`.trim();
  }
  if (!key) return { done: clip(text, 1200), decided: '', open: '' };
  return { done: clip(parts.done, 1200), decided: nothing(parts.decided), open: nothing(parts.open) };
}

/**
 * The free terminal's summary from its conversation (readConversation): what was done (with the commits and files),
 * what the owner decided and what is left open, through the quick model (ask: askQuick of src/digest.mjs); without
 * it, the agent's last words. Returns { done, decided, open }, or null when nothing was said after the opening.
 */
export async function terminalSummary(config, session, talk, ask) {
  const digest = historyDigest(talk.items);
  if (!digest.trim()) return null;
  const owner = config.owner || 'the owner';
  const facts = [
    talk.commits.length ? `Commits made in the session: ${talk.commits.map(c => `${c.sha} "${c.subject}" (${c.branch})`).join('; ')}` : 'No commit was made in the session.',
    talk.files.length ? `Files the agent changed: ${fileList(talk.files)}` : '',
  ].filter(Boolean).join('\n');
  const prompt = `Below is a working session between ${owner} and Claude Code, in a terminal window of its own, on ${projectName(config, session.project)}. Write a summary for the manager of Chiefmate's crew and for whoever works on it next, in exactly this shape and nothing else, the labels "Done:", "Decided:" and "Open:" as they are and the rest in ${languageName(config.language || 'en')}:
Done: <what was done, one to three sentences, with the commits and files that matter>
Decided: <what ${owner} decided, one or two sentences, or "none">
Open: <what was left open or still to decide, one to three sentences, or "none">
Take every fact (commits, pull requests, branches, files) only from the session below: name none it doesn't name.

${facts}

${digest}`;
  const answer = ask ? await ask(prompt, config, { project: session.project, tool: session.tool ?? 'claude', trigger: 'terminal' }).catch(() => null) : null;
  const lastSaid = [...talk.items].reverse().find(e => e.kind === 'say')?.text ?? '';
  return parseTerminalSummary(answer) ?? { done: clip(lastSaid, 600), decided: '', open: '' };
}

/**
 * A free terminal that ended: its summary is written (once: marked at once, so the next check doesn't write it again)
 * and kept in its record and, for a project, in its work notes (src/worknow.mjs) for the next conversation; the crew's
 * runs it paused, still paused, go back to the queue; the manager is told. ask: the quick model (askQuick by default).
 * Returns the summary, or null.
 */
export async function closeTerminal(id, { ask = null, config = loadConfig(), home = os.homedir() } = {}) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (!session?.terminal || session.terminal.summarized || session.status !== 'ended') return null;
  sessions.updateTerminal(id, { summarized: now() });
  cached = null;
  const file = conversationOf(session, home, config);
  const talk = file ? readConversation(file, session.cwd) : null;
  const quick = ask ?? (await import('./digest.mjs')).askQuick;
  const summary = talk ? await terminalSummary(config, session, talk, quick) : null;
  if (summary) {
    sessions.updateTerminal(id, { summary: { ...summary, commits: talk.commits, files: talk.files } });
    // Read after the window closed: "at" is still the session's end, as for "Work now".
    if (session.project) saveWorkNote(session.project, { session: id, tool: 'claude', kind: 'terminal', started: session.started ?? session.created ?? null, ...(session.ended ? { at: session.ended } : {}), ...summary });
  }
  const paused = (session.terminal.held ?? []).filter(run => readRun(run)?.status === 'paused');
  let resumed = [];
  if (paused.length) {
    const { resume } = await import('./queue.mjs');
    resumed = paused.filter(run => resume(run) === 'queued');
  }
  sessions.updateTerminal(id, { held: [] });
  tellManager(closedNews(config, session, summary, talk, resumed), config);
  return summary;
}

let checking = false;
/**
 * Every 15 seconds in the server (startSessions in src/sessions.mjs): a free terminal whose window is gone (no runner of
 * its own, "node ... cli.mjs session-run <id>", in a reading taken over a minute after it opened) is recorded as ended,
 * then each one ended and not summarized yet is closed (closeTerminal). Only the runner counts: Windows Terminal's own
 * process, started with the same words, may outlive the window, serving other windows. Not in Chiefmate's first
 * minute, while the windows a restart of the computer closed open again (reopenWindows). read: the processes' reading
 * (src/machine.mjs); close: closeTerminal. Returns the ids closed.
 */
export async function checkTerminals({ read = null, close = closeTerminal, uptime = process.uptime(), platform = process.platform } = {}) {
  if (checking) return [];
  checking = true;
  try {
    const sessions = await import('./sessions.mjs');
    const open = sessions.listSessions().filter(s => s.terminal && OPEN.includes(s.status));
    if (open.length && uptime >= 60 && platform === 'win32') {
      const reading = await (read ?? (await import('./machine.mjs')).processes)(15_000);
      if (reading && !reading.error) {
        const runner = path.basename(process.execPath).toLowerCase();
        const alive = new Set(reading.list.filter(p => String(p.name ?? '').toLowerCase() === runner).map(p => sessions.sessionIdOf(p.cmd)).filter(Boolean));
        for (const s of open) {
          if (alive.has(s.id) || reading.at - Date.parse(s.started ?? s.created) <= 60_000) continue;
          sessions.updateTerminal(s.id, {}, { status: 'ended', ended: now() });
          cached = null;
        }
      }
    }
    const due = sessions.listSessions().filter(s => s.terminal && s.status === 'ended' && !s.terminal.summarized);
    for (const s of due) await close(s.id);
    return due.map(s => s.id);
  } finally {
    checking = false;
  }
}

/** For the manager's situation: a free terminal open, in a few words (sessionLine in src/sessions.mjs). */
export function terminalLine(config, s) {
  const owner = config.owner || 'the owner';
  const crew = !s.project ? ''
    : s.released ? `; ${owner} let the crew go on in it`
      : `; the crew's runs of this project wait while it is open${s.held?.length ? ` (paused: ${s.held.join(', ')})` : ''}`;
  return `${owner}'s free terminal (Claude Code with no guard of Chiefmate; ${owner} approves each action), open since ${formatDateTime(s.started)}${crew}. Its summary comes to you when it closes.`;
}
