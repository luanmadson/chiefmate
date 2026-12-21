// The tools a crew member's steps may run on: Claude Code (src/claude.mjs, the default), the Codex CLI and the Grok
// CLI, each headless, in the run's working copy, with the same rules: the agent's and the project's instructions, the
// time limit, the step's log, the refusal of anything that publishes and the final report. The tool is the member's
// ("tool" in its settings) or the one chosen for a task (--tool), or Codex for the crew of a project on the Codex account
// (src/accounts.mjs), its team lead's steps too. A project may opt into Codex for the manager's final review.
import { exec, execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, closeSync, createWriteStream, existsSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { codexAccount, codexEnv } from './accounts.mjs';
import { GUARD_PROBE, shellPauseFile } from './codexguard.mjs';
import { spawnBackground } from './background.mjs';
import { describeAction, describeDoing, environment, executable as claudeExecutable, shellCommand, writtenFile } from './claude.mjs';
import { loadConfig } from './config.mjs';
import { recordSpend, spendEntry } from './consumption.mjs';
import { t } from './i18n.mjs';
import { clip, DATA, ensureDir, now, workedSince } from './util.mjs';

export const TOOLS = ['claude', 'codex', 'grok'];
export const TOOL_NAMES = { claude: 'Claude Code', codex: 'Codex', grok: 'Grok' };

// ---------- Which tool a member uses ----------

/** A day as "YYYY-MM-DD", in this computer's time zone. */
export const localDay = (date = new Date()) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The last day a tool may be chosen ("tools.<tool>.available_until": "YYYY-MM-DD"), or null when it has none. */
export function toolUntil(config, tool) {
  const until = config?.tools?.[tool]?.available_until;
  return typeof until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(until) ? until : null;
}

/**
 * Whether a tool may be chosen on that day: Claude Code always; Codex and Grok unless "tools.<tool>.enabled" is false
 * or their "available_until" day has passed.
 */
export function toolAvailable(config, tool, date = new Date()) {
  if (tool === 'claude') return true;
  if (!TOOLS.includes(tool) || config?.tools?.[tool]?.enabled === false) return false;
  const until = toolUntil(config, tool);
  return !until || localDay(date) <= until;
}

/** The tools that may be chosen on that day. */
export const availableTools = (config, date = new Date()) => TOOLS.filter(x => toolAvailable(config, x, date));

/**
 * The tool a member's steps run on: { tool, asked, until, reason }. asked: its "tool" setting (claude by default);
 * reason, when the tool is not the one asked: "lead" (the manager and the team leads stay on Claude Code; a project on the
 * Codex account runs its lead there, src/runs.mjs), "unknown" (not a tool Chiefmate knows), "off" or "expired" (its
 * "available_until" day passed: back to Claude Code by itself).
 */
export function agentTool(config, agent, date = new Date()) {
  const asked = String(agent?.tool ?? 'claude').toLowerCase();
  const until = toolUntil(config, asked);
  const back = reason => ({ tool: 'claude', asked, until, reason });
  if (asked === 'claude') return { tool: 'claude', asked, until: null, reason: null };
  if (agent?.id === 'manager' || agent?.lead) return back('lead');
  if (!TOOLS.includes(asked)) return back('unknown');
  if (config?.tools?.[asked]?.enabled === false) return back('off');
  if (!toolAvailable(config, asked, date)) return back('expired');
  return { tool: asked, asked, until, reason: null };
}

/** A tool given for a task (--tool): claude, codex or grok; empty: none (null). Anything else is refused. */
export function parseTool(value) {
  const tool = String(value ?? '').trim().toLowerCase();
  if (!tool) return null;
  if (!TOOLS.includes(tool)) throw new Error(t('Unknown tool "{tool}". Use: {list}.', { tool, list: TOOLS.join(', ') }));
  return tool;
}

/**
 * The tool a step runs on: { tool, asked, until, reason, task }. Only a project's review_tool selects the manager's
 * final review, independently of the crew. Availability is checked before the review, without a fallback. Else the tool
 * chosen for the task (task: true), if any, else the member's own (agentTool).
 */
export function chooseTool(config, agent, { finalReview = false, asked = null, project = null, date = new Date() } = {}) {
  if (finalReview) {
    const tool = agent?.id === 'manager' && project?.review_tool === 'codex' ? 'codex' : 'claude';
    return { tool, asked: tool, until: toolUntil(config, tool), reason: null, task: false };
  }
  const task = !!asked;
  const choice = agentTool(config, task ? { ...agent, tool: asked } : agent, date);
  return { ...choice, task };
}

/** The model for a tool: the member's own, unless it names a Claude model and the tool is another (its default then). */
export const toolModel = (tool, model) => (tool !== 'claude' && /^(claude|opus|sonnet|haiku|fable)\b/i.test(String(model ?? '')) ? null : model || null);

/**
 * The tools other than Claude Code a run's crew steps ran on, or were chosen to run on while still to come (--tool, a
 * mission step's "tool"), for the app. A manager's review or team lead's step counts once it ran on
 * another tool (a project on the Codex account).
 */
export function runTools(run) {
  const found = new Set();
  const crew = (run.steps ?? []).filter(s => s.agent !== 'manager' && (s.agent !== 'lead' || s.tool));
  for (const s of crew) {
    const tool = s.tool ?? (s.status === 'pending' ? s.toolAsked ?? run.tool : null);
    if (tool && tool !== 'claude') found.add(tool);
  }
  // A request not planned yet: its tasks will take the run's tool.
  if (run.kind === 'ask' && !run.lead?.plan && run.tool && run.tool !== 'claude') found.add(run.tool);
  if (run.review?.tool === 'codex') found.add('codex');
  return [...found];
}

// ---------- How each step did, by tool and by agent: data/manager/tools-quality.jsonl ----------

export const QUALITY_FILE = () => path.join(DATA, 'manager', 'tools-quality.jsonl');

/** The one line the final review wrote on what it had to fix ("Corrections: ..."), or null. */
export function correctionLine(report) {
  const m = String(report ?? '').match(/^[\s>*_-]*Corrections?\**:\**\s*(.+)$/im);
  return m ? clip(m[1].replace(/[*_`]+/g, '').trim(), 300) : null;
}

/** The line the final review wrote on what it only polished ("Retouches: ..."), or null: none before that line was asked. */
export function retouchLine(report) {
  const m = String(report ?? '').match(/^[\s>*_-]*Retouch(?:es)?\**:\**\s*(.+)$/im);
  return m ? clip(m[1].replace(/[*_`]+/g, '').trim(), 300) : null;
}

// "none", "none (a word changed)", "no fixes", never "no source for the date".
const NONE = /^(?:none|nothing|nenhum|nenhuma|nada|n[aã]o)\b|^no(?:\s*$|\s*[.;,:(]|\s+(?:[\w-]+\s+){0,2}?(?:fix|change|correction|issue|problem|error|bug|mistake)(?:es|s)?\b(?!\s+(?:handling|check|message|path|case)))/i;

// What a fix was, read from the words of an older line (from before "Retouches:" was asked): a real error (a fact, a
// source, content, code, a check that failed) or a retouch (style, a word, formatting, an optional addition).
const ERROR_WORDS = /\b(?:wrong|incorrect|inaccura\w*|mistak\w*|bugs?|buggy|broke|broken|breaks?|fail\w*|crash\w*|regressions?|errors?|exceptions?|unsourced|sources?|outdated|stale|out of date|false|misleading|invalid|leak\w*|vulnerab\w*|security|injection|undefined|did ?n[o']t (?:work|pass|run|build|compile)|does ?n[o']t (?:work|pass|run|build|compile)|not working|missing|lack\w*|omit\w*|forg[oe]t\w*|did ?n[o']t (?:implement|include|add|cover)|faltav\w*|faltand\w*|esquec\w*|errad\w*|incorret\w*|falh\w*|quebr\w*|fontes?|desatualizad\w*|erros?|inv[aá]lid\w*)\b/i;
const RETOUCH_WORDS = /\b(?:words?|wording|reword\w*|rephras\w*|phrasing|styles?|stylistic|format\w*|typos?|spelling|punctuation|capitaliz\w*|cosmetic|nits?|polish\w*|tid(?:y|ied)|clean ?up|clarif\w*|comments?|renam\w*|optional|minor|whitespace|indent\w*|readab\w*|tone|added an? (?:note|line|sentence|caveat|example|mention|link)|palavras?|reda[cç][aã]o|reescr\w*|estilo|formata\w*|ortogra\w*|pontua\w*|cosm[eé]tic\w*|opciona\w*|acr[eé]scimo|retoques?|coment[aá]rios?|renome\w*)\b/i;

/** What a line of an older review says was fixed: 'none', 'error', 'retouch' or null when its words can't tell. */
export function fixKindOf(text) {
  const said = String(text ?? '').trim();
  if (!said || NONE.test(said)) return 'none';
  if (ERROR_WORDS.test(said)) return 'error';
  return RETOUCH_WORDS.test(said) ? 'retouch' : null;
}

/**
 * What the "Corrections:" line says of each member it names ("writer: two claims without a source; curator: none"):
 * Map of member id to what was fixed ('' for none). Empty when it names no member: then it is about the whole work.
 * members: the run's crew, { id: name }.
 */
export function namedCorrections(said, members = {}) {
  const found = new Map();
  const ids = Object.fromEntries(Object.entries(members).flatMap(([id, name]) => [[id.toLowerCase(), id], ...(name ? [[String(name).toLowerCase(), id]] : [])]));
  for (const part of String(said ?? '').split(/;\s*/)) {
    const m = part.match(/^\s*([^:]{1,40}?)\s*:\s*(.*)$/);
    const id = m && ids[m[1].replace(/[`"']/g, '').trim().toLowerCase()];
    if (id) found.set(id, NONE.test(m[2].trim()) || !m[2].trim() ? '' : clip(m[2].trim(), 200));
  }
  return found;
}

/**
 * What the final review had to correct in each member's work: a function of the member id to { corrected (null: no
 * review), note, split?, unclear? }. Only a real error counts (a wrong fact or source, wrong content, a code bug, a
 * check that failed), never a retouch (style, a word, formatting, an optional addition). The review's "Corrections:"
 * line decides, for each member it names; else a line about the whole work, or with no line its commits, count for
 * every step, as the fixes a team lead's final review sent back do in a delegated review. split: the review told an
 * error from a retouch itself (a "Retouches:" line, or each fix sent back with its kind); else the words of the line,
 * the fixes or the commits are read (fixKindOf), and unclear when they can't tell: counted as corrected, as before.
 * reviewCommits: the subjects of the commits the final review made; names: { member id: name }, to read the line.
 */
export function reviewVerdict(run, reviewCommits = [], names = {}) {
  const review = run.review && ['done', 'failed'].includes(run.review.status) ? run.review : null;
  // A run its team lead reviewed (delegated review, src/leads.mjs): corrected when the lead sent an error back, as a
  // line about the whole work (its fixes name who fixes, not whose work was wrong).
  const fixes = !review && run.review?.delegated ? (run.steps ?? []).filter(s => s.fix) : null;
  if (fixes) {
    const kinds = fixes.map(s => (['error', 'retouch'].includes(s.fixKind) ? s.fixKind : fixKindOf(s.part)));
    const counted = fixes.filter((s, i) => kinds[i] === 'error' || kinds[i] === null);
    const whole = {
      corrected: counted.length > 0, note: clip(counted.map(s => s.part).join('; '), 200),
      ...(fixes.length && fixes.every(s => s.fixKind) ? { split: true } : {}), ...(counted.length && !kinds.includes('error') ? { unclear: true } : {}),
    };
    return () => whole;
  }
  if (!review) return () => ({ corrected: null, note: '' });
  const said = correctionLine(review.report);
  const split = said !== null && retouchLine(review.report) !== null;
  const judge = text => {
    const kind = split ? (fixKindOf(text) === 'none' ? 'none' : 'error') : fixKindOf(text);
    const found = kind === null ? { corrected: true, note: clip(text, 200), unclear: true } : { corrected: kind === 'error', note: kind === 'error' ? clip(text, 200) : '' };
    return split ? { ...found, split } : found;
  };
  // Every member of the run may be named, the ones recorded before too: a line that names any member is read by member.
  const crew = (run.steps ?? []).filter(s => s.agent !== 'manager' && s.agent !== 'lead');
  const named = said && fixKindOf(said) !== 'none' ? namedCorrections(said, Object.fromEntries(crew.map(s => [s.agent, names[s.agent] ?? null]))) : new Map();
  if (named.size) return agent => judge(named.get(agent) ?? '');
  // No line: the review's commits, which may be a retouch as well as a fix.
  const whole = judge(said ?? (reviewCommits.length ? reviewCommits.join('; ') : ''));
  return () => whole;
}

/**
 * The records of a run that ended, one per crew step due (stepDue: never the manager's nor the team lead's; in a
 * failed run, only the step that failed): the tool, the kind of task, how long it took, whether the checks passed
 * (null: none ran) and whether the final review had to correct the step's work (reviewVerdict), with one line on what.
 * reviewCommits: the subjects of the commits the final review made. who: the agent behind a member id (src/agents.mjs,
 * agentKey); names: { member id: name }, to read the line; only: which of the steps that ran (the ones not recorded
 * yet). Each record has v: 2 (every crew step of its run is recorded), and the model and effort the step ran with
 * (levels: "task" when chosen for the task, src/effort.mjs) and its tokens, to compare them (levelSummary).
 */
export function stepRecords(run, reviewCommits = [], { who = () => null, names = {}, only = () => true } = {}) {
  const ran = (run.steps ?? []).filter(s => stepDue(run, s) && only(s));
  if (!ran.length) return [];
  const at = now();
  const checks = run.checks?.length ? run.checks.every(c => c.ok) : null;
  const verdict = reviewVerdict(run, reviewCommits, names);
  return ran.map(s => ({
    v: 2, at, ended: s.ended ?? null, run: run.id, project: run.project, tool: s.tool ?? 'claude', agent: s.agent, who: who(s.agent) ?? null,
    kind: run.kind, mission: run.mission ?? null, task: clip(run.title, 100), chosen: (s.toolAsked ?? run.tool) ? 'task' : 'member', status: s.status,
    durationMs: s.durationMs ?? null, checks, run_status: run.status, ...verdict(s.agent),
    // A step from before the effort was kept says neither (hasLevels): it stays out of the comparison.
    ...('effort' in s ? { model: s.model ?? null, effort: s.effort ?? null } : {}), levels: s.levels ?? 'member', tokens: stepTokens(s.tokens),
  }));
}

/** A step's tokens, all kinds summed as the plan's usage weighs them (src/costs.mjs); null when none were read. */
export const stepTokens = tokens => {
  const n = ['input', 'output', 'cacheRead', 'cacheWrite'].reduce((sum, k) => sum + (Number(tokens?.[k]) > 0 ? Number(tokens[k]) : 0), 0);
  return n || null;
};

/**
 * Whether a step of a run that ended is recorded now: a crew step (never the manager's nor the team lead's) that
 * failed, or that was done in a run done. In a failed run the steps done wait for its end after a retry or resume,
 * with its checks and review: a failure after them (another member's step, the review, the delivery) is not theirs.
 */
export const stepDue = (run, s) => s.agent !== 'manager' && s.agent !== 'lead' && (s.status === 'failed' || (s.status === 'done' && run.status === 'done'));

/** The records of a run's steps that ran on Codex or Grok (how each tool does: node src/cli.mjs tools). */
export const qualityRecords = (run, reviewCommits = [], options = {}) => stepRecords(run, reviewCommits, options).filter(r => r.tool !== 'claude');

/** Appends the records (src/runs.mjs calls it once per run, when it ends). */
export function recordQuality(records) {
  if (!records.length) return;
  const file = QUALITY_FILE();
  ensureDir(path.dirname(file));
  appendFileSync(file, records.map(r => `${JSON.stringify(r)}\n`).join(''));
}

// Read again only when the file changes: the app's state reads it every few seconds (the agents' records). Not to be changed.
let qualityRead = { key: null, list: [] };

export function readQuality() {
  try {
    const file = QUALITY_FILE();
    const { size, mtimeMs } = statSync(file);
    const key = `${file}|${size}|${mtimeMs}`;
    if (qualityRead.key !== key) {
      const list = readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      }).filter(Boolean);
      qualityRead = { key, list };
    }
    return qualityRead.list;
  } catch {
    return [];
  }
}

/**
 * The register's records read again by reviewVerdict's rule: a record from before the review told an error from a
 * retouch (no split) gets its verdict from its run when the run is still there, else from the words of its note
 * (fixKindOf; unclear when they can't tell, still counted as corrected). runs: the runs known; namesOf: a project's
 * { member id: name }, to read the line.
 */
export function rereadRecords(records, runs = [], namesOf = () => ({})) {
  const byId = new Map(runs.map(r => [r.id, r]));
  const verdicts = new Map();
  return records.map(r => {
    if (r.split || r.corrected == null) return r;
    const { unclear, ...base } = r;
    const run = byId.get(r.run);
    if (run) {
      if (!verdicts.has(run.id)) verdicts.set(run.id, reviewVerdict(run, run.review?.commits ?? [], namesOf(run.project)));
      const v = verdicts.get(run.id)(r.agent);
      if (v.corrected !== null) return { ...base, ...v };
    }
    if (r.corrected !== true) return base;
    const kind = fixKindOf(r.note);
    return kind === null ? { ...base, unclear: true } : { ...base, corrected: kind === 'error', note: kind === 'error' ? r.note : '' };
  });
}

/** Whether a record's step was approved with no correction: done, no check failed, the run done and the review fixed nothing. */
export const cleanRecord = r => r.status === 'done' && r.checks !== false && r.run_status === 'done' && r.corrected !== true;

/** Records summed up: how many, approved with no correction, corrected by the review (unclear: of them, read from an older line that can't tell), failed, a step's mean time and tokens. */
export function sumRecords(list) {
  const mean = (field, round = 1) => {
    const known = list.filter(r => Number(r[field]) > 0);
    return known.length ? Math.round(known.reduce((n, r) => n + Number(r[field]), 0) / known.length / round) * round : null;
  };
  return {
    count: list.length, clean: list.filter(cleanRecord).length, corrected: list.filter(r => r.corrected === true).length,
    unclear: list.filter(r => r.corrected === true && r.unclear).length,
    failed: list.filter(r => r.status === 'failed' || r.run_status === 'failed').length,
    meanMs: mean('durationMs'), meanTokens: mean('tokens', 1000),
  };
}

/** Whether a record says what model and effort its step ran with (the ones made before that was recorded don't). */
export const hasLevels = r => 'effort' in r && 'model' in r;

/**
 * The records summed up by model and effort, most steps first: { model, effort, count, clean, corrected, failed,
 * meanMs, meanTokens, task (how many had them chosen for the task) }. Only records that say both (hasLevels).
 */
export function levelSummary(records) {
  const groups = new Map();
  for (const r of records.filter(hasLevels)) {
    const key = `${r.model ?? ''}|${r.effort ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()]
    .map(list => ({ model: list[0].model ?? null, effort: list[0].effort ?? null, ...sumRecords(list), task: list.filter(r => r.levels === 'task').length }))
    .sort((a, b) => b.count - a.count || String(a.model).localeCompare(String(b.model)) || String(a.effort).localeCompare(String(b.effort)));
}

/**
 * The records summed up by tool, and by tool and kind of task: how many, how many approved with no correction (the
 * step done, no check failed, the run done and the review fixed nothing), and the mean time of a step.
 */
export function qualitySummary(records = readQuality()) {
  const sum = sumRecords;
  return TOOLS.filter(x => x !== 'claude').map(tool => {
    const mine = records.filter(r => r.tool === tool);
    const kinds = [...new Set(mine.map(r => r.mission ? `mission ${r.mission}` : r.kind))];
    return { tool, ...sum(mine), kinds: kinds.map(kind => ({ kind, ...sum(mine.filter(r => (r.mission ? `mission ${r.mission}` : r.kind) === kind)) })), last: mine.at(-1)?.at ?? null };
  });
}

// ---------- Each tool's usage: its plan's limits, as the tool last read them, and the steps it ran ----------

// The Codex account, read again at most once a second: the app's state asks for Codex's folder every few seconds.
let codexKept = { at: 0, account: null };

/** The Codex account of the settings (src/accounts.mjs), or null, also when the settings can't be read now. */
function theCodexAccount() {
  if (Date.now() - codexKept.at < 1000) return codexKept.account;
  let account = null;
  try {
    account = codexAccount(loadConfig());
  } catch {}
  codexKept = { at: Date.now(), account };
  return account;
}

/** Codex's folder: the Codex account's own (its "config_dir"), else CODEX_HOME, else ~/.codex. */
export const codexHome = () => theCodexAccount()?.configDir || process.env.CODEX_HOME || path.join(os.homedir(), '.codex');

// Codex's dedicated Windows accounts can use pipes between their own processes. Never trigger initial provisioning
// (administrator consent, local users and firewall rules) from a scheduled job. Only inspect the non-secret marker
// in the active Codex home, never a user's settings or credentials.
export function codexWindowsSandbox(home = codexHome(), platform = process.platform) {
  if (platform !== 'win32') return null;
  try {
    const marker = JSON.parse(readFileSync(path.join(home, '.sandbox', 'setup_marker.json'), 'utf8'));
    if (Number.isInteger(marker?.version) && marker.version > 0 && marker.online_username && marker.offline_username) return 'elevated';
  } catch {
    // No usable setup marker. Keep the restricted token.
  }
  return 'unelevated';
}

/**
 * What an agent on Codex is told of Windows (mode: codexWindowsSandbox's, null elsewhere). full: it runs without Codex's
 * sandbox (codexStepArgs' fullAccess), on the owner's own account, so only what Chiefmate's guard still holds is said.
 */
export function windowsToolAdvice(mode, { full = false } = {}) {
  if (!mode) return '';
  const browser = 'For browser work prefer the project’s Playwright tools when available. Never launch a browser executable directly or retry with weaker protection. If blocked, report exactly which visual checks remain. A reconstruction is not a screenshot.';
  if (full) {
    return 'Your commands run on the owner’s own Windows account, without Codex’s sandbox, as Claude Code’s do: Docker Desktop (start it with docker desktop start when it is off), local servers and the installed programs work for you as for them. Change and delete only what your work needs: everything else on this computer is the owner’s. Codex sends a command it flags, such as a recursive deletion, to its own reviewer: save results in an earlier command, and if a deletion is still refused, report what remains. Never generate scripts that execute fragments of other files as code. ' +
      `${browser} For public HTTPS downloads run curl.exe -fsSL -o .tmp/file https://example.org/file by itself, with a new relative filename: Chiefmate downloads it with Node HTTPS (64 MiB maximum). For other requests use Node or Python with certificate verification on.`;
  }
  const local = mode === 'elevated'
    ? 'The Windows sandbox uses a dedicated account. Run the normal tests. For a local test page you can use installed Playwright headless with a fresh offline context and a short timeout.'
    : 'The restricted Windows token blocks child process pipes. Skip shell launches of Playwright and Chromium, which can open error dialogs on the owner’s desktop.';
  const downloads = 'For public HTTPS downloads run curl.exe -fsSL -o .tmp/file https://example.org/file by itself, with a new relative filename. Chiefmate uses Node HTTPS inside the sandbox for simple downloads (64 MiB maximum). For other requests use Node or Python with certificate verification on.';
  const shell = 'Never generate scripts that execute fragments of other files as code. If Windows refuses to start PowerShell (SpawnChild, CreateProcessAsUserW failed: 5), check once with Get-Location alone. If it fails, report the interruption. Do not switch shells, weaken protection or replay earlier actions. Check what already completed before continuing.';
  return `${local} ${shell} If a Node test runner fails with EPERM, run one test file at a time with node --test --test-isolation=none where supported. Do not change the project to work around a sandbox error. ${browser} ${downloads}`;
}

/** The end of a text file, at most "bytes" of it, from its first whole line. */
function fileTail(file, bytes) {
  const size = statSync(file).size;
  const start = Math.max(0, size - bytes);
  const buffer = Buffer.alloc(size - start);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buffer, 0, buffer.length, start);
  } finally {
    closeSync(fd);
  }
  const text = buffer.toString('utf8');
  return start ? text.slice(text.indexOf('\n') + 1) : text;
}

/** The last line of a JSON Lines text that contains "needle", parsed, or null. */
function lastLine(text, needle) {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes(needle)) continue;
    try {
      return JSON.parse(lines[i]);
    } catch {}
  }
  return null;
}

// A file is read again only once it changed (the app asks for the state every few seconds).
const readings = new Map();
function readCached(file, read) {
  let s;
  try {
    s = statSync(file);
  } catch {
    return null;
  }
  const key = `${s.mtimeMs}:${s.size}`;
  const hit = readings.get(file);
  if (hit?.key === key) return hit.value;
  let value = hit?.value ?? null;
  try {
    value = read(file, value);
  } catch {}
  readings.set(file, { key, value });
  return value;
}

const iso = ms => (Number.isFinite(ms) ? new Date(ms).toISOString() : null);

/** Codex's newest sessions (sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl), at most "count". */
export function codexSessions(home, count) {
  const found = [];
  const numbered = dir => {
    try {
      return readdirSync(dir).filter(x => /^\d+$/.test(x)).sort().reverse().map(x => path.join(dir, x));
    } catch {
      return [];
    }
  };
  for (const year of numbered(path.join(home, 'sessions'))) for (const month of numbered(year)) for (const day of numbered(month)) {
    let files = [];
    try {
      files = readdirSync(day).filter(f => /^rollout-.*\.jsonl$/.test(f)).sort().reverse();
    } catch {}
    for (const f of files) {
      found.push(path.join(day, f));
      if (found.length >= count) return found;
    }
  }
  return found;
}

// A turn can include many requests. Its total input is not the space occupied by the conversation.
// Use the last token count of the exact thread, never the account's most recent unrelated session.
export function codexThreadContext(thread, home = codexHome()) {
  if (!/^[a-zA-Z0-9_-]+$/.test(thread)) return null;
  try {
    const file = codexSessions(home, 1000).find(f => f.endsWith('-' + thread + '.jsonl'));
    if (!file) return null;
    const info = lastLine(fileTail(file, 512 * 1024), '"last_token_usage"')?.payload?.info;
    const used = info?.last_token_usage?.total_tokens;
    const window = info?.model_context_window;
    if (Number.isSafeInteger(used) && used > 0 && Number.isSafeInteger(window) && window > 0) return { used, window };
  } catch {}
  return null;
}

/**
 * Codex's plan (ChatGPT's), as Codex last reported it in a session on this computer, the owner's own or a step's:
 * { plan, updated, windows: [{ minutes, used (0 to 1), resets }] } (its 5-hour window and its week), or null.
 */
export function codexPlan(home = codexHome()) {
  let best = null;
  for (const file of codexSessions(home, 8)) {
    const reading = readCached(file, f => {
      const line = lastLine(fileTail(f, 512 * 1024), '"rate_limits":{');
      const limits = line?.payload?.rate_limits;
      if (!limits) return null;
      const at = Date.parse(line.timestamp);
      const window = w => (typeof w?.used_percent === 'number' ? {
        minutes: w.window_minutes ?? null, used: w.used_percent / 100,
        // older versions of Codex give the seconds left instead of the moment
        resets: w.resets_at ? iso(w.resets_at * 1000) : w.resets_in_seconds != null ? iso(at + w.resets_in_seconds * 1000) : null,
      } : null);
      return { plan: limits.plan_type ?? null, updated: iso(at), windows: [window(limits.primary), window(limits.secondary)].filter(Boolean) };
    });
    if (reading && (!best || (reading.updated ?? '') > (best.updated ?? ''))) best = reading;
  }
  return best;
}

/**
 * Grok's plan (SuperGrok's credits), as Grok last fetched it and wrote in its log (logs/unified.jsonl, when it starts
 * in a terminal): { plan, updated, windows: [{ minutes, used (0 to 1), resets }] }, or null. Its log only grows at the
 * end, so the reading found once is kept until a newer one.
 */
export function grokPlan(home = grokHome()) {
  return readCached(path.join(home, 'logs', 'unified.jsonl'), (f, before) => {
    const line = lastLine(fileTail(f, 2 * 1024 * 1024), '"creditUsagePercent"');
    const config = line?.ctx?.config;
    if (typeof config?.creditUsagePercent !== 'number') return before;
    const start = Date.parse(config.currentPeriod?.start);
    const end = Date.parse(config.currentPeriod?.end);
    return {
      plan: line.ctx.subscriptionTier ?? null, updated: iso(Date.parse(line.ts)),
      windows: [{ minutes: Number.isFinite(start) && Number.isFinite(end) ? Math.round((end - start) / 60_000) : null, used: config.creditUsagePercent / 100, resets: iso(end) }],
    };
  });
}

/** How many steps each tool ran (a step without one: Claude Code), started since "since" (ms): { claude, codex, grok }. */
export function stepsByTool(runs, since) {
  const counts = Object.fromEntries(TOOLS.map(x => [x, 0]));
  for (const run of runs) {
    for (const s of [...(run.steps ?? []), ...(run.review ? [run.review] : [])]) {
      if (s.started && Date.parse(s.started) >= since) counts[TOOLS.includes(s.tool) ? s.tool : 'claude']++;
    }
  }
  return counts;
}

/** For the app's Usage section: the plans of Codex and Grok, and the steps of each tool today and in the last 7 days. */
export function toolsUsage(runs, at = new Date()) {
  const midnight = new Date(at);
  midnight.setHours(0, 0, 0, 0);
  const today = stepsByTool(runs, midnight.getTime());
  const week = stepsByTool(runs, at.getTime() - 7 * 24 * 3600_000);
  return { codex: codexPlan(), grok: grokPlan(), steps: TOOLS.map(tool => ({ tool, name: TOOL_NAMES[tool], today: today[tool], week: week[tool] })) };
}

// ---------- Finding and starting the programs ----------

/** Every path Windows finds for a command, through where.exe. */
export function where(name) {
  const r = spawnSync('where.exe', [name], { encoding: 'utf8', windowsHide: true });
  return r.status === 0 ? r.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : [];
}

// The script behind each tool's npm shim (codex.cmd, claude.cmd), run with Node directly so the message reaches it whole.
const NPM_SCRIPTS = { claude: ['@anthropic-ai', 'claude-code', 'cli.js'], codex: ['@openai', 'codex', 'bin', 'codex.js'] };
const VARIABLES = { claude: 'CHIEFMATE_CLAUDE', codex: 'CHIEFMATE_CODEX', grok: 'CHIEFMATE_GROK' };

/** Grok's home folder (GROK_HOME, else ~/.grok): its installer puts the program in bin/, its sign-in in auth.json. */
const grokHome = () => process.env.GROK_HOME || path.join(os.homedir(), '.grok');

/** How to start a tool: { command, prefix } (prefix: the script, when it is an npm install run by Node). */
export function toolCommand(tool) {
  const variable = VARIABLES[tool] ?? 'CHIEFMATE_CLAUDE';
  if (process.env[variable]) return { command: process.env[variable], prefix: [] };
  if (tool === 'claude' && claudeExecutable() !== 'claude') return { command: claudeExecutable(), prefix: [] };
  if (tool === 'grok') {
    const installed = path.join(grokHome(), 'bin', process.platform === 'win32' ? 'grok.exe' : 'grok');
    if (existsSync(installed)) return { command: installed, prefix: [] };
  }
  if (process.platform !== 'win32') return { command: tool, prefix: [] };
  const found = where(tool);
  const exe = found.find(f => /\.exe$/i.test(f));
  if (exe) return { command: exe, prefix: [] };
  for (const shim of found.filter(f => /\.cmd$/i.test(f))) {
    const script = path.join(path.dirname(shim), 'node_modules', ...(NPM_SCRIPTS[tool] ?? []));
    if (NPM_SCRIPTS[tool] && existsSync(script)) return { command: process.execPath, prefix: [script] };
  }
  throw new Error(t("Couldn't find {tool} on this computer. Install it, or set {variable} to its program.", { tool, variable }));
}

/** How to run a tool from here: an npm script or a stand-in .mjs (tests) goes through this Node.js. */
export function spawnable(tool) {
  const { command, prefix } = toolCommand(tool);
  return /\.m?js$/i.test(command) ? { command: process.execPath, prefix: [command, ...prefix] } : { command, prefix };
}

/**
 * Codex's environment: this computer's, without the folders of the Store's apps (…\Microsoft\WindowsApps and
 * …\Program Files\WindowsApps, and theirs) on the PATH, and with Chiefmate's own Node.js first. Codex's sandbox runs each
 * command with a restricted token, which may not start a Store app: with PowerShell 7 installed from the Store, its
 * pwsh.exe there failed every command with "CreateProcessAsUserW failed: 5 (Access is denied)". Without those folders,
 * Codex uses Windows PowerShell (System32), which the sandbox starts.
 */
export function codexEnvironment(extra = {}, { liveReview = false } = {}) {
  // every Codex process on the Codex account's folder, when it has one (its sign-in and its plan)
  const env = environment({ ...codexEnv(theCodexAccount()), ...extra });
  // Chiefmate's own Node.js first, for the guard Codex runs before each command (guardCommand).
  const node = path.dirname(process.execPath);
  // A Store module inherited from PowerShell 7 can shadow the Windows PowerShell
  // utility module, hiding Get-FileHash when a new session verifies its output.
  const store = /[\\/]WindowsApps([\\/]|$)/i;
  for (const key of Object.keys(env)) {
    if (liveReview && process.platform === 'win32' && key.toLowerCase() === 'psmodulepath') {
      env[key] = String(env[key]).split(';').filter(p => !store.test(p)).join(';');
    }
    if (key.toLowerCase() !== 'path') continue;
    const parts = String(env[key]).split(path.delimiter).filter(p => p && !(process.platform === 'win32' && store.test(p)));
    env[key] = [node, ...parts.filter(p => path.resolve(p).toLowerCase() !== path.resolve(node).toLowerCase())].join(path.delimiter);
  }
  return env;
}

/**
 * Whether a tool is signed in: Claude Code is assumed (its own checks tell); Codex when "codex login status" succeeds;
 * Grok when it keeps a sign-in (auth.json in its home folder) or XAI_API_KEY is set.
 */
export function signedIn(tool, account = null) {
  if (tool === 'grok') return Promise.resolve(!!process.env.XAI_API_KEY || existsSync(path.join(grokHome(), 'auth.json')) || !!process.env.CHIEFMATE_GROK);
  if (tool !== 'codex') return Promise.resolve(true);
  return codexSignIn(account).then(state => state === 'yes');
}

/**
 * Codex's sign-in as "codex login status" tells it: "yes", "no" (it answered so), or "unknown" when it could not be
 * asked from here: its program not found, or not started (a restricted environment, as the manager's on Codex, may
 * start no program), or no answer in time.
 */
export function codexSignIn(account = null) {
  return new Promise(resolve => {
    let program;
    try {
      program = spawnable('codex');
    } catch {
      return resolve('unknown');
    }
    execFile(program.command, [...program.prefix, 'login', 'status'], { windowsHide: true, timeout: 30_000, env: codexEnvironment(codexEnv(account)) }, error =>
      resolve(!error ? 'yes' : typeof error.code === 'number' && !error.killed ? 'no' : 'unknown'),
    );
  });
}

/** What the owner runs to sign a tool in, in a terminal. */
export const LOGIN_COMMAND = { codex: 'codex login', grok: 'grok login' };

// ---------- What each tool refuses ----------

/**
 * Grok's steps get deny rules (--deny), checked by Grok on every part of a command (split at &&, ;, |), inside
 * "bash -c" and on the whole line: they refuse every git push and change of remotes, any gh pr, gh repo, gh api, gh gist, gh release, gh workflow or gh secret, and any web request to
 * GitHub's API, and any tailscale serve or funnel (status too, tailscale.exe too), however written; a refusal comes back
 * to the agent as a failed action.
 */
export const GROK_DENY = [
  'Bash(*git *push*)', 'Bash(*send-pack*)', 'Bash(*git *remote*)', 'Bash(*gh *pr*)', 'Bash(*gh *repo*)', 'Bash(*gh *api*)',
  'Bash(*gh *gist*)', 'Bash(*gh *release*)', 'Bash(*gh *workflow*)', 'Bash(*gh *secret*)', 'Bash(*api.github.com*)', 'Bash(*uploads.github.com*)',
  'Bash(*tailscale*serve*)', 'Bash(*tailscale*funnel*)',
];

// What Grok would otherwise read of the owner's own Claude Code and Cursor configuration: hooks, MCP servers, skills,
// rules and instructions. A step gets none of it, as on Claude Code (the project's own CLAUDE.md still applies).
const GROK_NO_COMPAT = Object.fromEntries(['CLAUDE', 'CURSOR'].flatMap(v => ['HOOKS', 'MCPS', 'SKILLS', 'RULES', 'AGENTS'].map(k => [`GROK_${v}_${k}_ENABLED`, '0'])));

// ---------- The command lines ----------

// The levels Codex took before its catalog listed them model by model: no "max".
const CODEX_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh'];
// The levels in order, for the nearest one a model takes; one beyond them (Codex's "ultra") goes only to a model that takes it.
const LEVEL_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
let catalogKept = { at: 0, home: null, models: null };

/** The models of Codex's own catalog (models_cache.json in its folder, which Codex refreshes), or null; read at most once a minute. */
function codexCatalog(home = codexHome()) {
  if (catalogKept.home === home && Date.now() - catalogKept.at < 60_000) return catalogKept.models;
  let models = null;
  try {
    models = JSON.parse(readFileSync(path.join(home, 'models_cache.json'), 'utf8')).models;
  } catch {
    // no catalog yet: the levels Codex took before
  }
  catalogKept = { at: Date.now(), home, models: Array.isArray(models) ? models : null };
  return catalogKept.models;
}

/**
 * The levels a Codex model takes, as Codex's catalog lists them: the model's own; with no model (Codex's default), the
 * ones every model it lists takes; with no catalog, or a model it doesn't list, the ones Codex took before.
 */
export function codexLevels(model, catalog = codexCatalog()) {
  const levels = m => (m?.supported_reasoning_levels ?? []).map(l => l?.effort ?? l).filter(l => typeof l === 'string');
  if (!catalog?.length) return CODEX_EFFORTS;
  if (model) {
    const own = levels(catalog.find(m => m?.slug === model));
    return own.length ? own : CODEX_EFFORTS;
  }
  const listed = catalog.filter(m => m?.visibility === 'list' && levels(m).length);
  return listed.length ? levels(listed[0]).filter(l => listed.every(m => levels(m).includes(l))) : CODEX_EFFORTS;
}

/** The level among "levels" nearest to "effort" (the lower one on a tie), or null for a level of no known order. */
function nearestLevel(effort, levels) {
  if (levels.includes(effort)) return effort;
  const at = LEVEL_ORDER.indexOf(effort);
  if (at < 0) return null;
  let best = null;
  for (const level of LEVEL_ORDER.filter(l => levels.includes(l))) {
    if (best === null || Math.abs(LEVEL_ORDER.indexOf(level) - at) < Math.abs(LEVEL_ORDER.indexOf(best) - at)) best = level;
  }
  return best;
}
// Grok refuses a level it doesn't know and the step dies at its start: the others go as the nearest one it takes.
const GROK_EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const GROK_NEAREST = new Map([['max', 'xhigh'], ['minimal', 'low'], ['none', 'low']]);
/**
 * The effort a step's tool is given: the level asked (on Codex, the nearest one its model takes, codexLevels; on Grok,
 * the nearest one it takes), or null when there is none (the tool's own default). catalog: Codex's (the tests give their own).
 */
export function toolEffort(tool, effort, model = null, catalog = undefined) {
  if (!effort) return null;
  if (tool === 'codex') return nearestLevel(effort, codexLevels(model, catalog === undefined ? codexCatalog() : catalog));
  if (tool === 'grok') {
    const level = GROK_NEAREST.get(effort) ?? effort;
    return GROK_EFFORTS.includes(level) ? level : null;
  }
  return effort;
}

// A value of Codex's settings as TOML on one line, for -c: strings as JSON writes them (TOML reads them alike), lists,
// and tables inline.
const tomlKey = key => (/^[A-Za-z0-9_-]+$/.test(key) ? key : JSON.stringify(key));
export function toml(value) {
  if (Array.isArray(value)) return `[${value.map(toml).join(', ')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${tomlKey(k)} = ${toml(v)}`).join(', ')}}`;
  return typeof value === 'number' || typeof value === 'boolean' ? String(value) : JSON.stringify(String(value ?? ''));
}

/** Codex's warning about a flag Chiefmate gives it on purpose (--dangerously-bypass-hook-trust, for its guard): not a failure. */
export const codexNotice = message => /--dangerously-bypass-hook-trust/.test(String(message ?? ''));

// The variables of Codex's environment that carry an MCP server's headers: never on its command line, never given to
// the step's shell commands (shell_environment_policy.exclude).
const SECRET_PREFIX = 'CHIEFMATE_MCP_';
// A server's environment values Codex can't carry for it: Codex's own settings (its folder, its sign-in) would change
// Codex itself; this computer's folders go as they are (they are no secret and Codex needs its own).
const CODEX_OWN = /^(CODEX_|OPENAI_)/i;
const COMPUTER = /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TEMP|TMP|HOME|USERPROFILE|APPDATA|LOCALAPPDATA)$/i;

/** Runs a server's headersHelper as Claude Code does (a command whose output is its headers, as JSON): { headers } or { error }, never its output. */
export const runHeadersHelper = (command, { name, url }) => new Promise(resolve => {
  exec(String(command), { encoding: 'utf8', timeout: 15_000, windowsHide: true, env: { ...process.env, CLAUDE_CODE_MCP_SERVER_NAME: name, CLAUDE_CODE_MCP_SERVER_URL: url } }, (error, stdout) => {
    let headers = null;
    try {
      headers = JSON.parse(stdout);
    } catch {}
    if (!error && headers && typeof headers === 'object' && !Array.isArray(headers)) return resolve({ headers: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, String(v)])) });
    resolve({ error: error?.killed ? 'its headersHelper took more than 15 s' : error ? `its headersHelper failed (code ${error.code ?? '?'})` : 'its headersHelper gave no headers' });
  });
});

/**
 * The step's MCP servers (the settings' shape, Claude Code's: command, args and env; or type, url, headers and
 * headersHelper) as Codex takes them: { config: { name: server }, env, hidden, problems }. No secret goes on Codex's
 * command line nor in the step's records: a server's environment values reach it by name (env_vars) and its headers
 * through variables (env_http_headers), all in Codex's environment, kept from the step's shell commands (hidden). Codex
 * gives a name one value, so a server whose value differs from another's under the same name is left out, and so is
 * one that sets Codex's own settings. A headersHelper runs here, outside the sandbox, as Claude Code runs it: a server
 * whose headers it can't give is left out. Their tools are used without asking (no one is there to answer). What was
 * left out, and why, is in problems.
 */
export async function codexServers(servers = {}, { helper = runHeadersHelper } = {}) {
  const config = {};
  const env = {};
  const hidden = new Set([`${SECRET_PREFIX}*`]);
  const problems = [];
  let n = 0;
  const kept = value => {
    const name = `${SECRET_PREFIX}${++n}`;
    env[name] = String(value);
    return name;
  };
  // a server started by npx may take a while the first time
  const common = { default_tools_approval_mode: 'approve', startup_timeout_sec: 60 };
  for (const [name, server] of Object.entries(servers ?? {})) {
    if (!server || typeof server !== 'object') continue;
    if (server.command) {
      const all = Object.entries(server.env ?? {}).map(([k, v]) => [k, String(v)]);
      const own = all.find(([k]) => CODEX_OWN.test(k));
      if (own) {
        problems.push(`${name}: its environment sets ${own[0]}, one of Codex's own settings`);
        continue;
      }
      const carried = all.filter(([k]) => !COMPUTER.test(k));
      const clash = carried.find(([k, v]) => k in env && env[k] !== v);
      if (clash) {
        problems.push(`${name}: its ${clash[0]} differs from another server's, and Codex gives a name one value`);
        continue;
      }
      for (const [k, v] of carried) {
        env[k] = v;
        hidden.add(k);
      }
      const plain = all.filter(([k]) => COMPUTER.test(k));
      config[name] = {
        command: server.command, args: server.args ?? [], ...(plain.length ? { env: Object.fromEntries(plain) } : {}),
        ...(carried.length ? { env_vars: carried.map(([k]) => k) } : {}), ...(server.cwd ? { cwd: server.cwd } : {}), ...common,
      };
    } else if (server.url && server.type !== 'sse') {
      let headers = { ...(server.headers ?? {}) };
      if (server.headersHelper) {
        const got = await helper(server.headersHelper, { name, url: server.url });
        if (!got.headers) {
          problems.push(`${name}: ${got.error}`);
          continue;
        }
        headers = { ...headers, ...got.headers };
      }
      const entries = Object.entries(headers);
      config[name] = { url: server.url, ...(entries.length ? { env_http_headers: Object.fromEntries(entries.map(([k, v]) => [k, kept(v)])) } : {}), ...common };
    } else problems.push(`${name}: Codex can't start this kind of server`);
  }
  return { config, env, hidden: [...hidden], problems };
}

// The addresses the git of a step on Codex pushes to: every one rewritten to a kind git has no way to reach
// (url.<base>.pushInsteadOf, in the environment of its commands only), so a plain git push fails from a script too. A
// script that gives a push address of its own (remote.<name>.pushurl) or its own git settings is beyond it.
const NO_PUSH = ['https://', 'http://', 'ssh://', 'git://', 'git@'];
const noPushEnvironment = windows => ({
  GIT_CONFIG_COUNT: String(NO_PUSH.length + (windows ? 3 : 0)),
  ...Object.fromEntries(NO_PUSH.flatMap((prefix, i) => [[`GIT_CONFIG_KEY_${i}`, 'url.no-push://.pushInsteadOf'], [`GIT_CONFIG_VALUE_${i}`, prefix]])),
  ...(windows ? {
    GIT_TERMINAL_PROMPT: '0',
    [`GIT_CONFIG_KEY_${NO_PUSH.length}`]: 'http.sslBackend', [`GIT_CONFIG_VALUE_${NO_PUSH.length}`]: 'openssl',
    [`GIT_CONFIG_KEY_${NO_PUSH.length + 1}`]: 'http.sslVerify', [`GIT_CONFIG_VALUE_${NO_PUSH.length + 1}`]: 'true',
    [`GIT_CONFIG_KEY_${NO_PUSH.length + 2}`]: 'credential.helper', [`GIT_CONFIG_VALUE_${NO_PUSH.length + 2}`]: '',
  } : {}),
});

/**
 * The command Codex runs before each shell command of a step: Chiefmate's guard (src/codexguard.mjs) with the step's
 * rules. It starts with a bare "node" (Chiefmate's own, first on the path of Codex's environment, codexEnvironment): a
 * command that starts with a quoted program doesn't run on Windows, and Codex lets the call through when its hook fails.
 */
export const guardCommand = rulesFile => {
  const quote = p => `"${String(p).replaceAll('\\', '/')}"`;
  return `node ${quote(fileURLToPath(new URL('./codexguard.mjs', import.meta.url)))} ${quote(rulesFile)}`;
};

/**
 * Whether the guard answers as it should here, as Codex will run it (through a shell, its "node" from the path): refusing
 * its probe (GUARD_PROBE) and letting a harmless command run, each within 20 seconds, without holding Chiefmate meanwhile.
 */
export async function guardWorks(rulesFile, env = process.env, options = {}) {
  return (await checkGuard(rulesFile, env, options)).ok;
}

// Return only fixed outcomes and elapsed time. Neither the rules nor a child's output belongs in diagnostics.
export async function checkGuard(rulesFile, env = process.env, { summary = false } = {}) {
  const start = performance.now();
  const ask = command => new Promise(resolve => {
    let stderr = '';
    let child;
    try {
      child = spawn(guardCommand(rulesFile), { shell: true, env, windowsHide: true });
    } catch {
      return resolve({ failure: 'spawn' });
    }
    const timer = setTimeout(() => {
      child.kill();
      resolve({ failure: 'timeout' });
    }, 20_000);
    child.stderr.on('data', d => (stderr += d));
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ failure: 'process' });
    });
    child.on('close', status => {
      clearTimeout(timer);
      resolve({ status, stderr });
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: process.cwd() }));
  });
  const [refused, allowed] = await Promise.all([ask(GUARD_PROBE), ask('git status')]);
  const probe = refused.failure ?? (refused.status === 2 && /Chiefmate/.test(refused.stderr) ? 'ok' : 'unexpected');
  const expected = summary ? allowed.status === 2 && /summary/.test(allowed.stderr) : allowed.status === 0;
  const read = allowed.failure ?? (expected ? 'ok' : 'unexpected');
  return { ok: probe === 'ok' && read === 'ok', probe, read, ms: Math.round(performance.now() - start) };
}

/**
 * Codex's arguments for a step: "codex exec" the first time, "codex exec resume <thread>" to go on, the events as JSON
 * lines and the prompt through standard input. Without the owner's own configuration (--ignore-user-config; the sign-in
 * stays), never asking (no one is there to answer), in its sandbox: workspace-write (it writes only the working copy
 * and keeps .git read-only; it reads the step's other folders without writing there), or read-only for an agent that
 * doesn't edit (readOnly: a team lead); with the network (its unelevated sandbox on Windows never closes it). fullAccess
 * (a crew member that edits, a live session: the owner's decision of 20/12/2026): no sandbox at all
 * (danger-full-access), on the owner's own account as Claude Code, so no writable folders, with Codex's reviewer for
 * the commands it flags; read-only
 * still wins, and with no guard it stays in the sandbox. With its
 * guard (guardFile, src/codexguard.mjs, tried first: guardWorks; a step whose guard doesn't answer doesn't start, in
 * src/runs.mjs) Codex runs Chiefmate's checks before each shell command; its git never has an address to push to.
 * servers: the step's MCP servers, from codexServers. A live session in the app (src/sessions.mjs) takes the same, with
 * its own: writable (the folders it writes besides its own: the repository's .git, the project's personal
 * documentation), push (its git keeps its addresses: the guard holds a push until the owner allows it), images (the
 * owner's, -i) and instructions (added to Codex's own on every turn, its developer instructions).
 */
export function codexStepArgs({ dir, model, effort, session, servers = null, guardFile = null, readOnly = false, fullAccess = false, autoReview = false, writable = [], push = false, images = [], instructions = null, manager = false, review = false, consult = false, reader = false, ephemeral = false, windows = codexWindowsSandbox() }) {
  // Never without the guard: then nothing would hold what publishes.
  const full = fullAccess && !readOnly && !!guardFile;
  const hidden = [...(servers?.hidden ?? [])];
  if (windows && !push) hidden.push('GH_TOKEN', 'GITHUB_TOKEN', 'GH_CONFIG_DIR', 'GIT_ASKPASS', 'GIT_SSL_NO_VERIFY', 'CHIEFMATE_GIT_SIGNIN', 'CHIEFMATE_READS');
  // A guarded live session in the sandbox that opts in, and every run without it: Codex's own reviewer decides a
  // command Codex flags as dangerous (a recursive deletion), which approval_policy="never" would reject outright (the
  // owner's decision of 21/12/2026). It cannot approve an escalation, a rule prompt or a new permission.
  const granular = { sandbox_approval: false, rules: false, skill_approval: false, request_permissions: false, mcp_elicitations: false };
  const approvals = full || (autoReview && push && guardFile && !readOnly)
    ? ['-c', 'approval_policy=' + toml({ granular }), '-c', 'approvals_reviewer="auto_review"']
    : ['-c', 'approval_policy="never"'];
  const sandboxed = !readOnly && !full;
  const common = [
    // the owner's images, each with its own -i: a list option, ended by the flag after it (--json)
    ...images.flatMap(file => ['-i', file]),
    '--json', '--skip-git-repo-check', '--ignore-user-config', '-c', `sandbox_mode="${readOnly ? 'read-only' : full ? 'danger-full-access' : 'workspace-write'}"`, ...approvals,
    ...(reader || consult ? [
      ...(ephemeral ? ['--ephemeral'] : []),
      ...(consult ? ['-c', 'web_search="live"'] : []),
      ...['shell_tool', 'apps', 'plugins', 'browser_use', 'multi_agent_v2', 'view_image', 'image_generation', 'goals'].flatMap(f => ['-c', 'features.' + f + '=false']),
    ] : []),
    ...(windows && !full ? ['-c', windows === 'elevated' ? 'windows.sandbox="elevated"' : 'windows.sandbox="unelevated"'] : []),
    ...(guardFile ? ['--dangerously-bypass-hook-trust', '-c', `hooks.PreToolUse=${toml([{ matcher: 'Bash', hooks: [{ type: 'command', command: guardCommand(guardFile), timeout: windows && !push && !readOnly ? 150 : 30 }] }])}`] : []),
    // read-only has no setting for it: its unelevated sandbox on Windows leaves the network open anyway; no sandbox, no limit
    ...(sandboxed ? ['-c', 'sandbox_workspace_write.network_access=true'] : []),
    ...(writable.length && sandboxed ? ['-c', `sandbox_workspace_write.writable_roots=${toml(writable)}`] : []),
    ...(push ? [] : ['-c', `shell_environment_policy.set=${toml(noPushEnvironment(windows))}`]),
    ...(hidden.length ? ['-c', `shell_environment_policy.exclude=${toml(hidden)}`] : []),
    ...Object.entries(servers?.config ?? {}).flatMap(([name, server]) => ['-c', `mcp_servers.${tomlKey(name)}=${toml(server)}`]),
    ...(toolModel('codex', model) ? ['-m', toolModel('codex', model)] : []),
    ...(toolEffort('codex', effort, toolModel('codex', model)) ? ['-c', `model_reasoning_effort="${toolEffort('codex', effort, toolModel('codex', model))}"`] : []),
    ...(instructions ? ['-c', `developer_instructions=${toml(String(instructions))}`] : []),
  ];
  // Codex retains --no-subagents on the thread and rejects the flag on resume.
  const start = ['exec', ...((manager || review || consult) && !session?.resume ? ['--no-subagents'] : []), ...(manager ? ['-c', 'web_search="disabled"'] : [])];
  return session?.resume ? [...start, 'resume', ...common, session.id, '-'] : [...start, ...common, '-C', dir, '-'];
}

/**
 * Grok's arguments for a step: headless with the prompt from a file, its events as JSON lines, approving its own
 * actions (no one is there to answer) except what the deny rules refuse, a session of its own (-s) or the same one
 * resumed (-r), no memory across sessions and no update while it works.
 */
export function grokStepArgs({ dir, model, effort, session, promptFile }) {
  return [
    '--prompt-file', promptFile, '--output-format', 'streaming-json', '--always-approve', '--no-auto-update', '--no-memory', '--cwd', dir,
    ...GROK_DENY.flatMap(rule => ['--deny', rule]),
    ...(toolModel('grok', model) ? ['-m', toolModel('grok', model)] : []),
    ...(toolEffort('grok', effort) ? ['--effort', toolEffort('grok', effort)] : []),
    ...(session?.resume ? ['-r', session.id] : session?.id ? ['-s', session.id] : []),
  ];
}

// ---------- Running a step ----------

/** Ends the process and everything it started (on Windows, the whole tree). */
function stop(child) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

/** A shell command as Codex reports it, without the shell around it ("pwsh.exe -Command '...'"). */
export const bareCommand = command => String(command ?? '')
  .replace(/^"?[^"\s]*?(pwsh|powershell|cmd|bash|sh)(\.exe)?"?\s+(-NoProfile\s+|-NoLogo\s+)*(-Command|-lc|-c|\/d \/c|\/c)\s+/i, '')
  .replace(/^(["'])([\s\S]*)\1$/, '$2');

// Match the outer executable and the runner's own failure before launch. A program inside
// PowerShell can also report access denied, even after part of its work has succeeded.
function powerShellCommand(item) {
  const launch = /^("[^"]+"|\S+)\s+(?:-No(?:Profile|Logo)\s+)*-Command\s+([\s\S]+)$/i.exec(item.command ?? '');
  if (!launch || !/(?:^|[\\/])(?:powershell|pwsh)(?:\.exe)?$/i.test(launch[1].replaceAll('"', ''))) return null;
  return launch[2].trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
}

export function powerShellDenied(item) {
  return item.status === 'failed' && item.exit_code === -1 && powerShellCommand(item) !== null &&
    /^Failed to create unified exec process: runner failed during SpawnChild: CreateProcessAsUserW failed: 5\b/.test(item.aggregated_output);
}

export const powerShellNotice = () => t('Windows blocked PowerShell before this command started. Check earlier results before continuing. If the block persists, check Windows security notifications.');

// Only a failed launch creates a file. Never run a command from the event or interrupt other
// work in flight. A new Codex process has a fresh turn id, including on resume after a crash.
export function watchPowerShell(guardFile, env) {
  const turn = randomUUID();
  const pause = shellPauseFile(guardFile, turn);
  if (!pause) return null;
  env.CHIEFMATE_SHELL_TURN = turn;
  let paused = false;
  let probe = null;
  return {
    observe({ type, item }) {
      if (item?.type !== 'command_execution') return;
      try {
        if (!paused && type === 'item.completed' && powerShellDenied(item)) {
          writeFileSync(pause, '', { flag: 'wx' });
          paused = true;
        } else if (paused && item.id && /^Get-Location$/i.test(powerShellCommand(item))) {
          if (type === 'item.started') probe = item.id;
          if (type === 'item.completed' && probe === item.id && item.exit_code === 0 && item.status === 'completed') {
            unlinkSync(pause + '.checking');
            paused = false;
            probe = null;
          }
        }
      } catch (error) {
        console.error('PowerShell pause:', error.code);
      }
    },
    close() {
      if (paused) for (const file of [pause, pause + '.checking']) rm(file, { force: true }).catch(error => console.error('PowerShell cleanup:', error.code));
    },
  };
}

// Keep credentials, query strings and fragments out of the step log. In a signed-in
// browser even the path can identify a person or a session, so keep only the origin.
function visitUrl(value, browser = false) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return browser ? url.origin : url.origin + url.pathname;
  } catch {
    return null;
  }
}

// The start is often an empty placeholder. The completed action distinguishes a
// query from opening a result or finding a pattern within it. Never copy results.
function codexWebActions(item) {
  if (item.status && item.status !== 'completed') return [];
  const action = item.action;
  if (action?.type === 'open_page') {
    const url = visitUrl(action.url ?? item.query);
    return url ? [{ kind: 'action', tool: 'WebFetch', input: { url } }] : [];
  }
  if (action?.type && action.type !== 'search') return [];
  const list = Array.isArray(action?.queries) && action.queries.length ? action.queries : [action?.query || item.query];
  const queries = list.filter(q => typeof q === 'string').map(q =>
    q.trim().replace(/https?:\/\/\S+/gi, value => visitUrl(value) ?? '[URL]'));
  return [...new Set(queries.filter(Boolean))].map(query => ({ kind: 'action', tool: 'WebSearch', input: { query } }));
}

/**
 * One event of Codex as what a step does: [{ kind: 'start' | 'say' | 'call' | 'done' | 'action' | 'end' | 'fail' |
 * 'usage', ... }]. call/done: an action that starts and ends (an interruption waits for it); action: one already over
 * (unlogged: told to onEvent, kept out of the step's log).
 */
export function codexEvents(event) {
  const item = event?.item ?? {};
  const started = event?.type === 'item.started';
  const done = event?.type === 'item.completed';
  switch (event?.type) {
    case 'thread.started':
      return [{ kind: 'start', session: event.thread_id }];
    case 'turn.completed':
      return [{ kind: 'usage', usage: { input: event.usage?.input_tokens ?? 0, cacheRead: event.usage?.cached_input_tokens ?? 0, output: event.usage?.output_tokens ?? 0 } }, { kind: 'end' }];
    case 'turn.failed':
      return [{ kind: 'fail', error: event.error?.message ?? 'turn failed' }];
    case 'error':
      return [{ kind: 'fail', error: event.message ?? 'error' }];
    default:
  }
  switch (item.type) {
    case 'agent_message':
      return done && String(item.text ?? '').trim() ? [{ kind: 'say', text: item.text }] : [];
    case 'command_execution': {
      const command = bareCommand(item.command);
      if (started) return [{ kind: 'call', id: item.id, tool: 'Bash', input: { command } }];
      if (!done) return [];
      if (powerShellDenied(item)) return [{ kind: 'done', id: item.id, failed: true, text: powerShellNotice() }];
      const failed = item.status === 'failed' || (item.exit_code != null && item.exit_code !== 0);
      return [{ kind: 'done', id: item.id, failed, text: failed ? t('Failed: {command} ({output})', { command: clip(command, 100), output: clip(String(item.aggregated_output ?? '').trim() || `exit ${item.exit_code}`, 160) }) : null }];
    }
    case 'file_change':
      // A file deleted is no write: gone at the step's end, it is no quarantine.
      return done ? (item.changes ?? []).map(c => ({ kind: 'action', tool: { add: 'Write', delete: 'Delete' }[c.kind] ?? 'Edit', input: { file_path: c.path } })) : [];
    case 'web_search':
      // Its start, often with no query yet, still counts as an action for the callers that allow none (src/digest.mjs,
      // src/missionreader.mjs), but stays out of the step's log: the completed search records what was looked up.
      if (started) return [{ kind: 'action', tool: 'WebSearch', input: {}, unlogged: true }];
      return done ? codexWebActions(item) : [];
    case 'mcp_tool_call':
      if (done && item.tool === 'browser_navigate' && item.status === 'completed' && !item.error && !item.result?.isError) {
        const url = visitUrl(item.arguments?.url, true);
        return url ? [{ kind: 'action', tool: 'WebFetch', input: { url } }] : [];
      }
      return started ? [{ kind: 'action', tool: `mcp__${item.server}__${item.tool}`, input: {} }] : [];
    case 'todo_list':
      return started ? [{ kind: 'action', tool: 'TodoWrite', input: {} }] : [];
    case 'error':
      return codexNotice(item.message) ? [] : [{ kind: 'action', failed: true, text: clip(item.message, 300) }];
    default:
      return [];
  }
}

// Grok's tools as Claude Code's, so the logbook and the app describe them the same way.
const GROK_TOOL = {
  run_terminal_command: 'Bash', run_terminal_cmd: 'Bash', read_file: 'Read', hashline_read: 'Read', search_replace: 'Edit', hashline_edit: 'Edit',
  write: 'Write', grep: 'Grep', hashline_grep: 'Grep', list_dir: 'Glob', web_search: 'WebSearch', web_fetch: 'WebFetch', spawn_subagent: 'Agent',
  task: 'Agent', todo_write: 'TodoWrite',
};

/** A Grok tool call's input, in Claude Code's words (command, file_path, pattern, query, url). */
function grokInput(raw = {}) {
  const r = raw ?? {};
  return {
    command: r.command, file_path: r.file_path ?? r.path ?? r.target_file ?? r.filePath, pattern: r.pattern ?? r.query ?? r.glob,
    query: r.query ?? r.search_term, url: r.url, description: r.description, prompt: r.prompt,
  };
}

/** One event of Grok (streaming-json) as what a step does, in the same kinds as codexEvents; "text" is a piece of text. */
export function grokEvents(event) {
  switch (event?.type) {
    case 'text':
      return typeof event.data === 'string' ? [{ kind: 'text', text: event.data }] : [];
    case 'tool_call': {
      const tool = GROK_TOOL[event.toolName] ?? event.toolName ?? event.title ?? 'tool';
      return [{ kind: 'call', id: event.toolCallId, tool, input: grokInput(event.rawInput) }];
    }
    case 'tool_call_update': {
      if (event.status !== 'completed' && event.status !== 'failed') return [];
      const said = (event.content ?? []).map(c => c?.content?.text ?? '').join(' ').trim();
      const denied = event.status === 'failed' && /denied by permission policy/i.test(said);
      return [{ kind: 'done', id: event.toolCallId, failed: event.status === 'failed', denied, text: event.status === 'failed' ? clip(said || t('The action failed'), 300) : null }];
    }
    case 'usage': {
      const u = event.usage ?? {};
      return [{ kind: 'context', used: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) }];
    }
    case 'end': {
      const u = event.usage ?? {};
      return [
        { kind: 'start', session: event.sessionId },
        { kind: 'usage', usage: { input: u.input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0 }, turns: event.num_turns ?? 0 },
        event.stopReason === 'end_turn' ? { kind: 'end' } : { kind: 'fail', error: event.error ?? t('Grok stopped: {reason}', { reason: event.stopReason ?? '?' }) },
      ];
    }
    case 'error':
      return [{ kind: 'fail', error: clip(event.message ?? 'error', 600), text: event.text }];
    default:
      return [];
  }
}

/**
 * Runs one step on Codex or Grok, as runClaude does on Claude Code (same options, same result): { promise, cancel,
 * interrupt, pid, args }. The agent's instructions go at the top of the first prompt (neither tool takes a system
 * prompt to add to its own). The step's log (.jsonl) gets the agent's text and actions in Claude Code's shape, so the
 * agent's panel and the logbook read every tool alike; the tool's own output goes to <log>.raw.jsonl.
 * interrupt() waits for the actions under way (at most 2 minutes; with { patient: true }, however long they take), then
 * stops the tool: the same session goes on with session.resume.
 */
export function runTool(tool, options) {
  const { dir, prompt, system, model, effort, env = {}, maxMinutes = 60, isHeld = () => false, log, onEvent = () => {}, spentMs = 0, session = {} } = options;
  const first = session.resume || !system ? prompt : `## Your role (the agent's instructions)\n\n${system}\n\n---\n\n${prompt}`;
  let promptFile = null;
  if (tool === 'grok') {
    promptFile = `${log}.prompt.md`;
    writeFileSync(promptFile, first);
  }
  // On Codex, the step's MCP servers (codexServers, their secrets in Codex's environment), its guard and its sandbox, or
  // none for a crew member that edits (fullAccess, src/runs.mjs) (on Grok, none of them).
  const servers = tool === 'codex' ? options.codexServers ?? null : null;
  const args = tool === 'codex'
    ? codexStepArgs({ dir, model, effort, session, servers, guardFile: options.guardFile ?? null, readOnly: !!options.readOnly, fullAccess: !!options.fullAccess, windows: options.windows,
        manager: !!options.manager, review: !!options.review, consult: !!options.consult, reader: !!options.reader, ephemeral: !!options.ephemeral, images: options.images, instructions: options.instructions })
    : grokStepArgs({ dir, model, effort, session, promptFile });
  const childEnv = tool === 'codex' ? codexEnvironment({ ...env, ...(servers?.env ?? {}) }) : environment({ ...GROK_NO_COMPAT, ...env });
  if (options.hideEnv) {
    for (const key of Object.keys(childEnv)) if (key.toUpperCase() === options.hideEnv) delete childEnv[key];
  }
  let program;
  try {
    program = spawnable(tool);
  } catch (error) {
    return { promise: Promise.resolve({ ok: false, error: error.message, tokens: {}, turns: 0 }), cancel() {}, interrupt: () => false, pid: null, args };
  }
  const reads = tool === 'codex' && options.reads && options.guardFile ? mkdtempSync(path.join(os.tmpdir(), 'chiefmate-read-')) : null;
  if (reads) childEnv.CHIEFMATE_READS = reads;
  const shell = tool === 'codex' && process.platform === 'win32' ? watchPowerShell(options.guardFile, childEnv) : null;
  const cleanup = () => reads && rm(reads, { recursive: true, force: true, maxRetries: 3 }).catch(error => console.error('Temporary GitHub read:', error.code));
  let child;
  try {
    child = spawnBackground(program.command, [...program.prefix, ...args], { cwd: dir, env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  } catch (error) {
    cleanup();
    throw error;
  }
  const logStream = log ? createWriteStream(log, { flags: 'a' }) : null;
  const raw = log ? createWriteStream(`${log.replace(/\.jsonl$/, '')}.raw.jsonl`, { flags: 'a' }) : null;
  const write = event => logStream?.write(`${JSON.stringify(event)}\n`);
  const name = TOOL_NAMES[tool];
  let cancelReason = null;
  let failure = null;
  let finished = false;
  // Codex assigns a new thread id itself. Never try to resume a locally generated id.
  const scoped = options.manager || options.review || options.consult;
  let thread = scoped && !session.resume ? null : session.id ?? null;
  let stderr = '';
  let text = '';
  let lastText = '';
  let turns = 0;
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const context = { used: 0, window: 0, compactions: 0 };
  const started = Date.now();

  let spent = spentMs;
  let last = Date.now();
  const timer = setInterval(() => {
    const at = Date.now();
    if (!isHeld()) spent += workedSince(last, at);
    last = at;
    if (spent >= maxMinutes * 60_000) cancel(t('went over the time limit ({minutes} min)', { minutes: maxMinutes }));
  }, 5000);
  function cancel(reason = t('canceled')) {
    cancelReason = reason;
    stop(child);
  }
  let acted = false;
  const inFlight = new Map();
  let browserResult = null;
  // Codex can wrap several actions in one exec call. Its result belongs to the thread only
  // after that outer call finishes. Track both levels, independently of display/log events.
  function observeCall(event) {
    const { type, item } = event ?? {};
    if (item?.id == null || !(item.type === 'mcp_tool_call' || (item.type === 'tool_call' && item.tool === 'exec'))) return;
    const key = item.type + ':' + item.id;
    const browser = item.type === 'mcp_tool_call' && /^browser_/.test(item.tool);
    if (type === 'item.started') {
      inFlight.set(key, browser ? 'browser' : 'call');
      acted = true;
    } else if (type === 'item.completed' && inFlight.delete(key)) {
      if (browser) {
        // Never copy tool arguments, page contents or credentials into a guidance message.
        const confirmed = item.status === 'completed' && !item.error && item.result && !item.result.isError && !item.result.is_error;
        if (!confirmed) browserResult = 'uncertain';
        else browserResult ??= 'returned';
      }
      if (interrupting && !inFlight.size) stop(child);
    }
  }
  let interrupting = null;
  function interrupt(options = {}) {
    if (cancelReason || interrupting || child.exitCode !== null || finished) return false;
    // Before the first action or response the prompt may not be saved yet. Keep the new message in the queue.
    if (options.manager && (!thread || (!inFlight.size && !lastText && !acted))) return false;
    // patient (a message to hand over, not a pause): no cap, the actions under way always finish
    interrupting = options.patient ? true : setTimeout(() => stop(child), 120_000);
    if (!inFlight.size) stop(child);
    return true;
  }

  // Grok streams its text in pieces: what came since the last action is one message.
  const flush = () => {
    const said = text.trim();
    text = '';
    if (!said) return;
    lastText = said;
    write({ type: 'assistant', message: { content: [{ type: 'text', text: said }] } });
    onEvent({ type: 'say', text: said });
  };
  const handle = e => {
    switch (e.kind) {
      case 'start':
        if (e.session && e.session !== thread) {
          thread = e.session;
          onEvent({ type: 'start', session: thread, model: toolModel(tool, model) });
        }
        break;
      case 'text':
        text += e.text;
        break;
      case 'say':
        flush();
        lastText = e.text.trim();
        write({ type: 'assistant', message: { content: [{ type: 'text', text: e.text }] } });
        onEvent({ type: 'say', text: e.text });
        break;
      case 'call':
      case 'action':
        flush();
        acted = true;
        if (e.kind === 'call') inFlight.set(e.id, e.input);
        if (e.failed) {
          onEvent({ type: 'action', tool, text: e.text, failed: true });
          break;
        }
        if (!e.unlogged) write({ type: 'assistant', message: { content: [{ type: 'tool_use', id: e.id ?? `a${Date.now()}`, name: e.tool, input: e.input }] } });
        onEvent({
          type: 'action', tool: e.tool, text: describeAction(e.tool, e.input, dir), doing: describeDoing(e.tool, e.input, dir), file: writtenFile(e.tool, e.input),
          command: shellCommand(e.tool, e.input),
        });
        break;
      case 'done':
        inFlight.delete(e.id);
        // Grok's deny rules refused a command.
        if (e.failed && e.text) onEvent({ type: 'action', failed: true, text: e.denied ? t("Refused by Chiefmate's rules: {reason}", { reason: e.text }) : e.text });
        if (interrupting && !inFlight.size) stop(child);
        break;
      case 'context':
        if (e.used) {
          context.used = e.used;
          onEvent({ type: 'context', used: e.used, window: context.window || null });
        }
        break;
      case 'usage':
        for (const k of Object.keys(tokens)) tokens[k] += e.usage[k] ?? 0;
        turns += e.turns ?? 1;
        break;
      case 'end':
        flush();
        finished = true;
        break;
      case 'fail':
        flush();
        failure = e.error;
        if (e.text) lastText = String(e.text).trim();
        break;
      default:
    }
  };

  child.stdin.on('error', () => {});
  child.stdin.end(tool === 'codex' ? first : '');
  child.stderr.on('data', d => (stderr = (stderr + d).slice(-4000)));
  createInterface({ input: child.stdout }).on('line', line => {
    raw?.write(`${line}\n`);
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    shell?.observe(event);
    if (tool === 'codex') observeCall(event);
    for (const e of tool === 'codex' ? codexEvents(event) : grokEvents(event)) handle(e);
  });

  const promise = new Promise(resolve => {
    child.on('error', error => {
      clearInterval(timer);
      clearTimeout(interrupting);
      resolve({ ok: false, error: t("Couldn't start {tool}: {error}", { tool: name, error: error.message }), tokens, turns: 0 });
    });
    child.on('close', code => {
      shell?.close();
      clearInterval(timer);
      clearTimeout(interrupting);
      flush();
      logStream?.end();
      raw?.end();
      const interrupted = !!interrupting && !cancelReason;
      const ok = finished && !failure && !cancelReason && !interrupted;
      const result = {
        ok, canceled: !!cancelReason, interrupted, spentMs: spent + (isHeld() ? 0 : Date.now() - last),
        text: lastText, turns, durationMs: Date.now() - started, session: thread, tokens, context: { ...context }, subagents: 0, end: finished ? 'success' : null, denials: [],
      };
      if ([...inFlight.values()].includes('browser')) browserResult = 'uncertain';
      if (browserResult) result.browserResult = browserResult;
      if (cancelReason) result.error = cancelReason;
      else if (interrupted) result.error = null;
      else if (failure) result.error = t('Ended with an error ({kind}). {output}', { kind: name, output: clip(failure, 600) });
      else if (!ok) result.error = t('{tool} ended without finishing its turn (exit code {code}). {output}', { tool: name, code, output: clip(stderr.trim(), 600) });
      // The manager reads its context from this exact thread before recording the turn.
      if (scoped && thread) {
        const reading = codexThreadContext(thread, childEnv.CODEX_HOME || codexHome());
        if (reading) Object.assign(result.context, reading);
      }
      // the consumption ledger, as runClaude does (no Claude account: another tool's own plan)
      if (options.spend !== false) recordSpend(spendEntry({ spend: options.spend ?? {}, result, tool, account: scoped ? options.account?.id : null, model: model ?? null, effort: effort ?? null, resumed: !!session.resume }));
      resolve(result);
    });
  });
  return { promise: reads ? promise.finally(cleanup) : promise, cancel, interrupt, pid: child.pid, args };
}
