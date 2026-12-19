// The settings (config/chiefmate.json, created from config/example.json on the first run) and the crew (agents/*.md).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assistantView, assistantVoice, customLabel, functionLabel, reviewLabel } from './assistant.mjs';
import { DATA, languageName, now, readJson, ROOT, writeJson } from './util.mjs';

export const CONFIG_FILE = path.join(ROOT, 'config', 'chiefmate.json');
const EXAMPLE_FILE = path.join(ROOT, 'config', 'example.json');
const AGENTS_DIR = path.join(ROOT, 'agents');

export function loadConfig() {
  if (!existsSync(CONFIG_FILE) && existsSync(EXAMPLE_FILE)) copyFileSync(EXAMPLE_FILE, CONFIG_FILE);
  const config = readJson(CONFIG_FILE, null);
  if (!config) throw new Error(`Settings not found or invalid: ${CONFIG_FILE}`);
  return config;
}

export function saveConfig(config) {
  writeJson(CONFIG_FILE, config);
  languageKept = null;
  backupConfig(config);
}

// The settings' language for t() (src/i18n.mjs), read again at most once a second, and at once after a save in this
// process: t() runs hundreds of times for each state the app asks for, and reading the whole settings file each time
// was most of the server's work. A change made by another process (the command line) shows within a second.
let languageKept = null;
const LANGUAGE_KEPT_MS = 1000;

export function settingsLanguage() {
  if (languageKept && Date.now() - languageKept.at < LANGUAGE_KEPT_MS) return languageKept.code;
  let code = 'en';
  try {
    code = loadConfig().language || 'en';
  } catch {
    // no settings yet, or invalid ones: English, as before
  }
  languageKept = { code, at: Date.now() };
  return code;
}

/** Where the full copy of the settings stays: Chiefmate's own data folder, on this computer only and never in git. */
export const FULL_BACKUP_DIR = path.join(DATA, 'config-backup');
/** The copies of the settings failing now (backupConfig), for the app's notice, the manager and the watch in src/plan.mjs. */
export const BACKUP_PROBLEMS = path.join(DATA, 'backup-problems.json');

/**
 * With "backup_dir" or "full_backup_dir" in the settings, keeps up-to-date copies of the settings, on every save and
 * whenever Chiefmate starts. In "backup_dir" (a folder of your own, such as one in a private repository), a redacted
 * one (redactConfig), since that folder is usually pushed somewhere. The full copy goes to FULL_BACKUP_DIR, on this
 * computer only, and to "full_backup_dir" when set (a private folder off this computer, such as a synced cloud one).
 * A copy refused or failing is kept in "problems" (backupProblems) by its place and cause, never with the settings'
 * values, from the first time ("since") while that cause lasts; it leaves once the copy works or is no longer asked for.
 */
export function backupConfig(config = loadConfig(), { fullDir = FULL_BACKUP_DIR, problems = BACKUP_PROBLEMS } = {}) {
  const failed = [];
  const copy = (target, dir, value) => {
    const problem = writeIfChanged(dir, value);
    if (problem) failed.push({ target, ...problem, log: `${target === 'local' ? 'the full copy on this computer' : target}: ${problem.log}` });
  };
  if (config.backup_dir || config.full_backup_dir) {
    if (config.backup_dir) copy('backup_dir', config.backup_dir, redactConfig(config));
    copy('local', fullDir, config);
    const refused = config.full_backup_dir && refusedFullDir(config.full_backup_dir, config.backup_dir);
    if (refused) failed.push({ target: 'full_backup_dir', ...refused, log: `full_backup_dir ${refused.log}, so the full copy is not written there.` });
    else if (config.full_backup_dir) copy('full_backup_dir', config.full_backup_dir, config);
  }
  recordProblems(failed, problems);
}

/** Why "full_backup_dir" may not take the full copy, or null: not a path, backup_dir's own folder, or inside git. */
function refusedFullDir(dir, redactedDir) {
  if (typeof dir !== 'string') return { cause: 'invalid', log: 'is not a folder path' };
  // path.relative ignores the case on Windows, where "C:\Backup" and "c:\backup" are the same folder
  if (typeof redactedDir === 'string' && redactedDir && path.relative(redactedDir, dir) === '') return { cause: 'same_folder', log: 'is the same folder as backup_dir' };
  // a git working tree: the folder or a parent has ".git" (a folder, or a file in a worktree or submodule)
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (existsSync(path.join(at, '.git'))) return { cause: 'in_git', log: `is inside a git repository (${at})` };
    if (path.dirname(at) === at) return null;
  }
}

/** null once the copy is in "dir", else { cause, code, log }: the cause from the error's code, the log with its message. */
function writeIfChanged(dir, value) {
  if (typeof dir !== 'string') return { cause: 'invalid', code: null, log: 'not a folder path.' };
  try {
    const target = path.join(dir, 'chiefmate.json');
    const text = `${JSON.stringify(value, null, 2)}\n`;
    if (existsSync(target) && readFileSync(target, 'utf8') === text) return null;
    mkdirSync(dir, { recursive: true });
    writeFileSync(target, text);
    return null;
  } catch (error) {
    return { cause: backupCause(error), code: error.code ?? null, log: error.message };
  }
}

// A missing drive and a name Windows doesn't allow both give ENOENT; a file where the folder should be, EEXIST or ENOTDIR.
const CAUSES = {
  invalid: ['ENOENT', 'ENOTDIR', 'EEXIST', 'EISDIR', 'EINVAL', 'ENAMETOOLONG'],
  no_access: ['EACCES', 'EPERM', 'EROFS'],
  disk_full: ['ENOSPC', 'EDQUOT'],
};

/** A failed write's cause, in a word the notices explain: "invalid", "no_access", "disk_full", else "failed" (with its code). */
export const backupCause = error => Object.keys(CAUSES).find(cause => CAUSES[cause].includes(error?.code)) ?? 'failed';

// The problems this process already wrote in its log: once per cause, not again at each retry while it lasts.
const logged = new Set();
const problemKey = p => `${p.target}:${p.cause}`;

/** Keeps the problems found now, each with its first time ("since") and whether the owner was told, in "file". */
function recordProblems(failed, file) {
  try {
    const before = backupProblems(file);
    const at = now();
    const list = failed.map(f => {
      const old = before.find(p => problemKey(p) === problemKey(f));
      return { target: f.target, cause: f.cause, code: f.code ?? null, since: old?.since ?? at, told: old?.told ?? null };
    });
    for (const f of failed.filter(f => !logged.has(problemKey(f)))) {
      logged.add(problemKey(f));
      console.error(`Settings backup: ${f.log}`);
    }
    for (const key of logged) if (!failed.some(f => problemKey(f) === key)) logged.delete(key);
    if (JSON.stringify(list) !== JSON.stringify(before) && (list.length || existsSync(file))) writeJson(file, list);
  } catch (error) {
    console.error('Settings backup:', error.message); // a backup never gets in the way of a save or of the start
  }
}

/** The copies of the settings failing now: [{ target: "backup_dir" | "local" | "full_backup_dir", cause, code, since, told }]. */
export function backupProblems(file = BACKUP_PROBLEMS) {
  const list = readJson(file, []);
  return Array.isArray(list) ? list : [];
}

/** Marks these problems as told to the owner (src/plan.mjs): each cause is told once while it lasts. */
export function markBackupTold(told, file = BACKUP_PROBLEMS) {
  const at = now();
  const list = backupProblems(file);
  const marked = list.map(p => (told.some(x => problemKey(x) === problemKey(p) && x.since === p.since) ? { ...p, told: p.told ?? at } : p));
  if (JSON.stringify(marked) !== JSON.stringify(list)) writeJson(file, marked);
}

// Free text written by the owner (notes, instructions, descriptions): it is where personal data ends up, so the
// redacted copy drops it whole, wherever it is (projects, their crews and leads, the crew, the agents, missions, libraries).
const FREE_TEXT_KEYS = new Set(['about', 'notes', 'agent_notes', 'extra_instructions', 'live_instructions', 'instructions', 'description', 'part', 'note', 'reason', 'standing_rules']);
// What names a secret: a setting's key, a command's flag ("--api-key") or an address's parameter ("?token=").
const SECRET = String.raw`token|secret|passw(?:or)?d|api[_-]?key|access[_-]?key|private[_-]?key|auth(?:orization)?(?![a-z])|cookie|credential|(?<![a-z])pin(?![a-z])`;
const SECRET_KEY = new RegExp(SECRET, 'i');
const SECRET_FLAG = new RegExp(String.raw`^--?[\w-]*(?:${SECRET})[\w-]*$`, 'i');
const MARK = { text: '[removed from this copy]', secret: '[secret]', id: '[id]', login: '[login]' };
// What is left in the other strings: secrets (a login inside an address, a key in an address's path, the value after a
// flag, parameter or header named like one, known token formats), then e-mails (not "git@host" nor "package@1.2.3"), Brazilian documents,
// phone numbers and amounts of money.
const PATTERNS = [
  [/(\/\/)[^\s/@:]+:[^\s/@]+@/g, '$1[secret]@'],
  // a key in an address's path (an audience endpoint's, src/audience.mjs): a long segment of letters and digits
  [/(https?:\/\/[^\s/?#@]+(?:\/[^\s/?#]*)*?\/)(?=[\w-]*\d)[\w-]{32,}(?=[/?#\s"']|$)/gi, '$1[secret]'],
  [new RegExp(String.raw`((?:(?:${SECRET})[\w-]*(?:=|:\s*)|--?[\w-]*(?:${SECRET})[\w-]*\s+(?!-))['"]?(?:(?:Bearer|Basic)\s+)?)[^\s&#"']+`, 'gi'), '$1[secret]'],
  [/\b(?:(?:gh[pousr]|github_pat|sk_live|sk_test|rk_live|sbp)_|(?:sk|xai|glpat|xox[abprs])-)[\w-]{16,}|\bAKIA[0-9A-Z]{16}\b|\bAIza[\w-]{35}\b/g, '[secret]'],
  [/(?<![\w.+-])(?!git@)[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, '[email]'],
  [/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b|\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[document]'],
  [/(\+\d{2}\s?)?\(?\b\d{2}\)?\s?9?\d{4}-\d{4}\b/g, '[phone]'],
  [/(R\$|US\$|U\$|€|£|\$)\s?\d[\d.,]*|\b\d[\d.]*,\d{2}\b|\b\d[\d.,]*\s?(mil\s)?(reais|real|d[oó]lares|euros)\b/gi, '[amount]'],
];
const scrub = text => PATTERNS.reduce((t, [re, mark]) => t.replace(re, mark), text);

/**
 * The settings without personal data, for a copy kept in a repository: the free text becomes a marker, secrets
 * (in MCP servers' env and headers, under any key named like a secret, or after such a flag in a list of arguments),
 * remote logins and document ids are masked, and what PATTERNS finds in the other strings is replaced. The structure
 * stays, enough to rebuild the installation with the full local copy at hand.
 */
export function redactConfig(config) {
  // "mark": what every string or number inside becomes, once a key on the way says it is free text or a secret.
  const walk = (value, key = '', mark = null) => {
    mark ??= FREE_TEXT_KEYS.has(key) ? MARK.text : SECRET_KEY.test(key) ? MARK.secret : null;
    if (Array.isArray(value)) return value.map((v, i) => walk(v, key, mark ?? (i > 0 && SECRET_FLAG.test(value[i - 1]) ? MARK.secret : null)));
    if (value && typeof value === 'object') {
      const inner = mark ?? (key === 'env' || key === 'headers' ? MARK.secret : null);
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k, inner)]));
    }
    if (value === '' || (typeof value !== 'string' && typeof value !== 'number')) return value;
    if (mark) return mark;
    if (typeof value === 'number') return value;
    if (key === 'logins') return MARK.login;
    if (key === 'doc_id') return MARK.id;
    return scrub(value);
  };
  return {
    backup_note: 'Redacted copy: notes, instructions, secrets and personal data are replaced by markers. The full copy stays on the computer, in data/config-backup/chiefmate.json of the installation, and in full_backup_dir when set.',
    ...walk(config),
  };
}

/** Reads an agent's header: "key: value", "key: [a, b]", "key: {JSON}" or a list of "- item" lines. */
function parseHeader(text) {
  const header = {};
  let openList = null;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && openList) {
      header[openList].push(parseValue(item[1]));
      continue;
    }
    const pair = line.match(/^([\w-]+):\s*(.*)$/);
    if (!pair) continue;
    const [, key, raw] = pair;
    if (raw === '') {
      header[key] = [];
      openList = key;
    } else if (raw.startsWith('{')) {
      header[key] = parseObject(raw);
      openList = null;
    } else {
      header[key] = raw.startsWith('[') ? raw.slice(1, -1).split(',').map(parseValue).filter(v => v !== '') : parseValue(raw);
      openList = null;
    }
  }
  return header;
}

function parseObject(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function parseValue(raw) {
  const text = raw.trim().replace(/^["']|["']$/g, '');
  if (text === 'true') return true;
  if (text === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  return text;
}

/**
 * The team leads' own base (agents/lead.md): only a project's team lead is built on it (projectLead), so it is never a
 * crew member, never a base for one and never in loadAgents. "crew.lead" in the settings adjusts it for this
 * installation, as for the other agents.
 */
export const LEAD_BASE = 'lead';

// "Needs you" in each language, read once from ui/locales: the dictionary is large, and the crew is read many times
// for each state of the app (src/i18n.mjs keeps its dictionaries the same way).
const needsYouIn = new Map();
const needsYouOf = lang => {
  if (lang.startsWith('en')) return 'Needs you';
  if (!needsYouIn.has(lang)) needsYouIn.set(lang, readJson(path.join(ROOT, 'ui', 'locales', `${lang}.json`), {})['Needs you'] ?? 'Needs you');
  return needsYouIn.get(lang);
};

/**
 * One agent of agents/ (file: its name there), with the installation's settings for it ("crew.<id>"); null when the file
 * has no header.
 * {{owner}} and {{language}} in the instructions are filled in from the settings, {{needs_you}} with the app's section
 * "Needs you" as the owner sees it (ui/locales), and "crew" in the settings adjusts an agent for this installation
 * only: { "writer": { "model": "...", "max_minutes": 90, "extra_instructions": "...", "live_instructions": "..." } }.
 * "live_instructions" go only to its live sessions ("Work now": memberSections in src/worknow.mjs), never to its steps
 * (CH-771: rules for working live with the owner, read at every step to be skipped there): kept apart, as
 * "liveInstructions", out of its instructions; its project's members and its agents of the settings take them from it.
 */
function readAgent(file, config) {
  const lang = config.language || 'en';
  const needsYou = needsYouOf(lang);
  const fill = text =>
    text.replaceAll('{{owner}}', config.owner || 'the owner').replaceAll('{{language}}', languageName(lang)).replaceAll('{{needs_you}}', needsYou);
  let text;
  try {
    text = readFileSync(path.join(AGENTS_DIR, file), 'utf8');
  } catch {
    return null;
  }
  const parts = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!parts) return null;
  const id = file.replace(/\.md$/, '');
  const { extra_instructions: extra, live_instructions: live, ...settings } = config.crew?.[id] ?? {};
  // Each part of the instructions with where it comes from (the project's Context tab shows them); joined, they are
  // the instructions, as they are sent.
  const instructionParts = [{ key: 'agent', source: `agents/${file}`, text: fill(parts[2].trim()) }];
  if (extra) instructionParts.push({ key: 'installation', source: `crew.${id}.extra_instructions`, text: `\n\n## Notes for this installation\n\n${fill(extra)}` });
  const header = parseHeader(parts[1]);
  if (assistantView(config)) {
    settings.name = id === 'manager' ? 'Chiefmate' : functionLabel(settings, header.name ?? header.title);
    instructionParts.push({ key: 'assistant', source: 'ui.assistant_view', text: `\n\n${assistantVoice}` });
  }
  return {
    id, ...header, ...settings, instructions: joinParts(instructionParts), instructionParts, file: `agents/${file}`,
    ...(typeof live === 'string' && live.trim() ? { liveInstructions: fill(live.trim()) } : {}),
  };
}

/** The crew: one agent per file in agents/ (but the team leads' base, LEAD_BASE), sorted by "order". */
export function loadAgents(config = loadConfig()) {
  const agents = {};
  for (const file of readdirSync(AGENTS_DIR).filter(f => f.endsWith('.md') && f !== `${LEAD_BASE}.md`)) {
    const agent = readAgent(file, config);
    if (agent) agents[agent.id] = agent;
  }
  return Object.fromEntries(Object.entries(agents).sort(([, a], [, b]) => (a.order ?? 99) - (b.order ?? 99)));
}

/** The team leads' base (agents/lead.md) with the installation's "crew.lead"; null when the file is missing. */
export const leadBase = (config = loadConfig()) => readAgent(`${LEAD_BASE}.md`, config);

const joinParts = parts => parts.map(p => p.text).join('');
// A base agent without what is each agent's own (src/agents.mjs): a project's member or lead never takes its base's
// status, so deactivating an agent of the general crew leaves them as they are, nor its look: each agent has a face of
// its own (ui/looks.js makes one from its id when its settings give none). Nor a "rank" an older setting still has.
const NOT_INHERITED = new Set(['status', 'rank', 'look']);
const baseOf = agent => Object.fromEntries(Object.entries(agent).filter(([k]) => !NOT_INHERITED.has(k)));
/** An agent's instruction parts; an agent made elsewhere (without them) has one: its whole instructions. */
const partsOf = agent => agent.instructionParts ?? [{ key: 'agent', source: agent.file ?? `agents/${agent.id}.md`, text: agent.instructions ?? '' }];

/** What an agent's portrait is drawn from when its look doesn't say: its id, with its project for a project's own member or lead. */
export const faceSeed = agent => (agent.project && !agent.explicit ? `${agent.id}@${agent.project}` : agent.id);

// The effort levels Claude Code takes (--effort); see src/effort.mjs and docs/effort.md.
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

/** A project's own effort for its members: projects.<id>.effort, { "<member id>": "<level>" }. */
export function projectEfforts(config, projectId) {
  const map = config.projects?.[projectId]?.effort;
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

/** The members of a team with the project's own effort applied (effortFrom: 'project'). */
function withProjectEfforts(team, config, projectId) {
  const own = projectEfforts(config, projectId);
  if (!Object.keys(own).length) return team;
  return Object.fromEntries(Object.entries(team).map(([id, m]) => [id, EFFORTS.includes(own[id]) ? { ...m, effort: own[id], effortFrom: 'project' } : m]));
}

/** A project's "crew" setting as [member id, settings] pairs: a list of agent ids, or { "<member id>": { ... } }. */
export function memberSpecs(crew) {
  if (Array.isArray(crew)) return crew.map(x => (typeof x === 'string' ? [x, {}] : [x?.id ?? x?.agent, x ?? {}])).filter(([id]) => id);
  return Object.entries(crew ?? {}).map(([id, spec]) => [id, spec ?? {}]);
}

/**
 * The crew of one project. With "projects.<id>.crew", only its members (plus the manager, who stays global):
 * { "<member id>": { "agent": "<base agent, the member id by default>", "name": "...", "extra_instructions": "...",
 * "model": "...", "effort": "high", "max_minutes": 60, "mcp": ["playwright"] } } or simply ["generalist", "designer"].
 * Without it, the general crew. Each member keeps its base agent's instructions; its "look" (its portrait) is its own.
 * The agents of the settings ("agents", docs/crew.md) that list the project join its crew, either way; one with the id
 * of a member of the project's own crew takes its place.
 * "projects.<id>.effort" ({ "<member id>": "<level>" }) sets the effort of any member for this project only, the manager's
 * reviews of its runs included.
 * A member with "status": "inactive" takes no new work, so it is left out; inactive: true keeps it (a run already
 * queued for it still runs).
 */
export function projectCrew(config = loadConfig(), projectId, agents = loadAgents(config), { inactive = false } = {}) {
  const project = config.projects?.[projectId];
  const lead = projectLead(config, projectId, agents);
  let team;
  if (!project?.crew) team = lead ? { ...agents, lead } : { ...agents };
  else {
    team = agents.manager ? { manager: agents.manager } : {};
    if (lead) team.lead = lead;
    for (const [id, spec] of memberSpecs(project.crew)) {
      const baseId = spec.agent ?? id;
      const base = agents[baseId];
      if (!base || baseId === 'manager' || id === 'lead') continue;
      const { agent: _base, id: _id, extra_instructions: extra, ...settings } = spec;
      const instructionParts = [
        ...partsOf(base),
        ...(extra ? [{ key: 'project-member', source: `projects.${projectId}.crew.${id}.extra_instructions`, text: `\n\n## Notes for this project's crew (${project.name ?? projectId})\n\n${extra}` }] : []),
      ];
      if (assistantView(config)) settings.name = functionLabel(settings, base.name);
      team[id] = { ...baseOf(base), ...settings, id, base: baseId, project: projectId, instructions: joinParts(instructionParts), instructionParts };
    }
  }
  if (project) {
    for (const [id, spec] of Object.entries(config.agents ?? {})) {
      if (!(spec?.projects ?? []).includes(projectId)) continue;
      const member = explicitAgent(config, id, agents, projectId);
      if (member) team[id] = member;
    }
  }
  if (!inactive) for (const [id, m] of Object.entries(team)) if (id !== 'manager' && m.status === 'inactive') delete team[id];
  return withProjectEfforts(team, config, projectId);
}

/** A member's id in a project's crew, from what a person wrote: an agent's key "<member>@<project>" counts for that project. */
export function memberId(agent, projectId) {
  const id = String(agent ?? '').trim();
  return projectId && id.endsWith(`@${projectId}`) ? id.slice(0, -projectId.length - 1) : id;
}

// The ids an agent of the settings may not take: the manager, the team lead and the agents' files (the roles).
export const reservedAgentId = (id, agents) => id === 'manager' || id === 'lead' || Object.hasOwn(agents, id);

/**
 * An agent of the settings ("agents.<id>", docs/crew.md) as a crew member: its base agent's face, tools and
 * instructions, its own name, specialty and instructions, and its own model, effort, tool and time limit over the
 * base's (the agents have no ranks: a "rank" an older setting still has is left out). projectId: the project it works
 * in now (its notes and memory are that project's). null when the id is reserved or its base is not an agent (the
 * manager is never a base).
 */
export function explicitAgent(config, id, agents = loadAgents(config), projectId = null) {
  const spec = config.agents?.[id];
  if (!spec || typeof spec !== 'object' || reservedAgentId(id, agents)) return null;
  const { base: baseId, projects, instructions, extra_instructions: extra, specialty, name, rank: _rank, status, hired_at: hired, ...settings } = spec;
  const base = agents[baseId];
  if (!base || baseId === 'manager') return null;
  const shown = assistantView(config)
    ? customLabel(config, id, spec)
    : name || id;
  const who = [`In this crew you are ${shown} (\`${id}\`): the role above is your base.`];
  if (specialty) who.push(`Your specialty: ${specialty}.`);
  const instructionParts = [
    ...partsOf(base),
    { key: 'agent-identity', source: `agents.${id}`, text: `\n\n## Who you are\n\n${who.join(' ')}` },
    ...(instructions ? [{ key: 'agent-own', source: `agents.${id}.instructions`, text: `\n\n## Your own instructions\n\n${instructions}` }] : []),
    // The field the crew's roles use: an agent's own takes "instructions", but one written here still reaches it.
    ...(extra ? [{ key: 'agent-extra', source: `agents.${id}.extra_instructions`, text: `\n\n## Notes for this installation\n\n${extra}` }] : []),
  ];
  return {
    ...baseOf(base), ...settings, id, name: shown, base: baseId, explicit: true, specialty: specialty || null, status: status || 'active',
    hired_at: hired || null, projects: Array.isArray(projects) ? projects : [], role: specialty || base.role,
    ...(projectId ? { project: projectId } : {}), instructions: joinParts(instructionParts), instructionParts,
  };
}

// The lead reads and judges; it never changes the project's files.
const LEAD_NO_EDIT = ['Edit', 'Write', 'NotebookEdit', 'MultiEdit'];

/**
 * A project's team lead, from "projects.<id>.lead": { "name": "...", "agent": "<base agent: the team leads' own,
 * agents/lead.md, by default; "manager" or a crew agent also work>", "extra_instructions": "...", "model": "...",
 * "max_minutes": 30, "delegated_review": true }. It is a member of the project's crew with the id "lead": it keeps the
 * project's memory, plans the requests sent with "ask", reviews the crew's work (the final review of the level 1 runs,
 * unless "delegated_review" is false) and hears its crew first (src/leads.mjs). It sees only its project. null when the
 * project has no lead.
 */
export function projectLead(config, projectId, agents = loadAgents(config)) {
  const project = config.projects?.[projectId];
  const spec = project?.lead === true ? {} : project?.lead;
  if (!spec || typeof spec !== 'object') return null;
  const { agent: baseId = LEAD_BASE, name, extra_instructions: extra, delegated_review: delegated, ...settings } = spec;
  const base = (baseId !== LEAD_BASE && agents[baseId]) || leadBase(config) || agents.manager;
  if (!base) return null;
  const own = base.id === LEAD_BASE;
  const projectName = project.name ?? projectId;
  const owner = config.owner || 'the owner';
  const review = delegated === false
    ? `- You do the first review of the crew's work and write your opinion for the manager, who does the final review and talks with ${owner}.`
    : `- You review the crew's work. In a level 1 run your review is the final one (delegated review): you approve it, and your report becomes the text that goes to ${owner}; you send it back to the crew with what to fix; or you escalate it to the manager. In any other run you do the first review and write your opinion for the manager, who does the final review and talks with ${owner}.`;
  // On another base (the manager's, a crew agent's), its own work is not the lead's.
  const role = `In this run you work only as the team lead of the project ${projectName}${own ? '' : ": not as Chiefmate's manager, and not as any other agent the instructions above describe"}. You don't talk to ${owner}, you don't queue work with Chiefmate's command line (proposing items for the planning board, as the crew's rules say, is fine) and you don't look at other projects: you see only this project, its working copy and its own documentation.
- You answer to the manager, and the project's crew answers to you: what its members write to the manager (their messages and the defects they report) reaches you first. You answer what you can settle and pass on to the manager only what is the manager's to decide.
- You keep the project's memory: the decisions, the history, ${owner}'s preferences in this project and what was tried. Chiefmate gives it to you in each prompt and saves the version you return.
- You plan each request sent to this project into a few tasks for the project's crew.
${review}
- You read, search and run commands that change nothing. You never edit, write or commit the project's files, and you never merge, push or publish anything: the merge is the manager's to decide, with ${owner}'s authorization.`;
  const instructionParts = [
    ...partsOf(base),
    { key: 'lead-role', source: 'Chiefmate (src/config.mjs, projectLead)', text: `\n\n## Your role here: team lead of ${projectName}\n\n${role}` },
    ...(extra ? [{ key: 'lead-notes', source: `projects.${projectId}.lead.extra_instructions`, text: `\n\n## Notes for the team lead of ${projectName}\n\n${extra}` }] : []),
  ];
  return {
    ...baseOf(base),
    ...settings,
    id: 'lead',
    name: assistantView(config) ? reviewLabel(config, spec) : name || 'Team lead',
    title: 'Team lead',
    role: delegated === false
      ? "Keeps the project's memory, plans each request into tasks for the crew, reviews their work first and hears them first."
      : "Keeps the project's memory, plans each request into tasks for the crew, reviews their work (the final review of level 1 runs) and hears them first.",
    base: base.id,
    project: projectId,
    lead: true,
    tools: (base.tools ?? []).filter(x => !LEAD_NO_EDIT.includes(x)),
    disallowed: [...new Set([...(base.disallowed ?? []), ...LEAD_NO_EDIT, 'Bash(git commit:*)'])],
    instructions: joinParts(instructionParts),
    instructionParts,
    ...(EFFORTS.includes(projectEfforts(config, projectId).lead) ? { effort: projectEfforts(config, projectId).lead, effortFrom: 'project' } : {}),
  };
}

/** Whether a project has a crew of its own. */
export const hasOwnCrew = (config, projectId) => !!config.projects?.[projectId]?.crew;
