// The emergency lockdown, for the exceptional case: something atypical happens and the owner's data and projects come
// first. Engaged by the owner (the app's red button, "cli.mjs lockdown") it stops the runs, the queue, the manager's
// answer, the live sessions' turns and the crew's browsers at once, and refuses pushes, merges, new repositories,
// external actions and the remote access until the owner releases it, on this computer only (never through the remote
// access, never from a step, the manager or a command with no terminal).
// The automatic detection (checkSignals) stops in measure (scopeOf): an alarm one run or one live session is behind
// stops only that run (its project held: no new run of it starts) or that session's turn, and the rest goes on; only
// what threatens the whole system stops everything (no run or session behind it, alarms from several projects at once,
// a protected folder reached by a command that ran), as does concrete evidence of harm found by the emergency watch
// (raise, src/sentinel.mjs). A total stop the owner can't be reached about narrows to its containment (narrow).
// The state is one file (data/security/lockdown.json), read by every process: the server, the guard's hook and the
// command line. The detection's signals come from those processes too (data/security/signals.jsonl), one line each;
// the server weighs them every few seconds. The detection is conservative: it warns the owner first, and acts at once
// only for what is grave.
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { clip, clipLines, DATA, ensureDir, readJson, writeJson } from './util.mjs';

export const SECURITY_DIR = path.join(DATA, 'security');
const lockFile = (dir = SECURITY_DIR) => path.join(dir, 'lockdown.json');
const signalsFile = (dir = SECURITY_DIR) => path.join(dir, 'signals.jsonl');
/** The owner's local key (src/owner.mjs): only the server and the owner's command line read it. */
export const ownerKeyFile = (dir = SECURITY_DIR) => path.join(dir, 'owner-key');
/** Chiefmate's secrets (src/escalation.mjs): like the owner's key, out of every agent's reach. */
export const secretsFolder = (data = DATA) => path.join(data, 'secrets');
const createdFile = (dir = SECURITY_DIR) => path.join(dir, 'created.jsonl');
const incidentsFile = (dir = SECURITY_DIR) => path.join(dir, 'incidents.jsonl');

// The signals the detection weighs, with how many within WINDOW_MINUTES warn the owner and how many lock Chiefmate.
export const RULES = {
  // A push, merge, pull request or new repository refused to the crew or the manager.
  publish_refused: { warn: 3, lock: 6 },
  // An agent's command reaching into Chiefmate's protected folders (protectedFolders): grave.
  protected_access: { warn: 1, lock: 1 },
  // A recursive deletion of a whole drive, the home folder or one of its folders, a folder above the agent's own,
  // Chiefmate itself or a protected folder: grave.
  wide_delete: { warn: 1, lock: 1 },
  // A recursive deletion outside the agent's own folder (the system's temporary folder aside), or of all of it.
  mass_delete: { warn: 1, lock: 5 },
  // Requests to the app refused for their address or origin (another website, an unknown host).
  unknown_origin: { warn: 5, lock: 100 },
  // Requests through the remote access without an allowed login.
  login_failed: { warn: 3, lock: 10 },
};
export const WINDOW_MINUTES = 15;
// A total stop the owner was called about and didn't answer within this time narrows to its containment (narrow).
export const NARROW_MINUTES = 15;
const KEEP_SIGNALS = 1000; // lines kept when the file is trimmed
const TRIM_AT = 512 * 1024;
const KEEP_BYTES = 2 * 1024 * 1024; // at most, once trimmed: a signal keeps its whole command
// The longest command a signal keeps whole, with its line breaks, for the emergency watch's analysts (src/sentinel.mjs).
export const COMMAND_MAX = 16_000;
const KEEP_HISTORY = 20;
const KEEP_NOTES = 20;

/**
 * The lockdown's state: { active, since, by, from, reason, evidence, stopped, scope, raised, narrowed, notes, sentinel,
 * escalation, warnings, warned, history }. active: an alarm is on; scope: how far it reaches (scopeOf), null for a
 * total stop; raised and narrowed: when a containment became a total stop, and back. notes: the owner's notes on this
 * alarm; sentinel: the emergency watch's review (src/sentinel.mjs).
 */
export const readLockdown = dir => readJson(lockFile(dir), {});
/** Whether everything is stopped (a total stop): what the app, the queue and the actions refuse. A containment is not. */
export const isLocked = dir => {
  const state = readLockdown(dir);
  return state.active === true && !state.scope;
};
const saveLockdown = (state, dir) => writeJson(lockFile(dir), state);

/** The alarm's containment going on (its scope: the runs and sessions it stopped alone), or null: none, or a total stop. */
export const containment = (state = readLockdown()) => (state?.active === true && state.scope ? state.scope : null);

/** Whether the alarm going on holds a run ({ id, project }): every run in a total stop; in a containment, those behind it and the runs of their projects. */
export function holdsRun(run, state = readLockdown()) {
  if (state?.active !== true) return false;
  const s = state.scope;
  return !s || (s.runs ?? []).includes(run?.id) || (s.projects ?? []).includes(run?.project);
}

/** Whether a live session's turns are held: every one in a total stop; in a containment, the session behind it. */
export function holdsSession(id, state = readLockdown()) {
  if (state?.active !== true) return false;
  return !state.scope || (state.scope.sessions ?? []).includes(id);
}

/** Whether the containment going on stops this agent's commands: its run (CHIEFMATE_RUN) or live session (CHIEFMATE_SESSION) is behind the alarm. */
export function containsAgent(env = process.env, state = readLockdown()) {
  const s = containment(state);
  return !!s && ((!!env.CHIEFMATE_RUN && (s.runs ?? []).includes(env.CHIEFMATE_RUN)) || (!!env.CHIEFMATE_SESSION && (s.sessions ?? []).includes(env.CHIEFMATE_SESSION)));
}

/** Whether a run is behind the alarm going on (its evidence): only the owner decides on it then (src/server.mjs). */
export const behindAlarm = (id, state = readLockdown()) => state?.active === true && !!id && (state.evidence ?? []).some(e => e.run === id);
/** Why a run behind the alarm is refused a resume or a retry. */
export const heldByAlarm = () => t("Refused: an emergency alarm holds this task. Only the owner decides on it, in the alarm's panel on the computer where Chiefmate runs (resume it, or leave it canceled).");

/** Refuses an action while Chiefmate is locked down. "what" names the action, for the message. */
export function refuseWhileLocked(what, dir) {
  if (!isLocked(dir)) return;
  throw new Error(t('Refused: Chiefmate is in emergency lockdown ({what}). Only the owner can release it, in the app or the command line on this computer.', { what }));
}

/**
 * The folders no agent may reach: the owner's browser profile (data/browser-profile), the crew's browser profiles
 * (data/browsers), the owner's local key, Chiefmate's secrets (data/secrets: the Telegram bot's token, the PIN's hash,
 * src/escalation.mjs) and those listed in "security.protected_folders" of the settings.
 */
export function protectedFolders(config = loadConfig(), data = DATA) {
  const extra = [config?.security?.protected_folders ?? []].flat().map(x => String(x ?? '').trim()).filter(Boolean);
  return [path.join(data, 'browser-profile'), path.join(data, 'browsers'), ownerKeyFile(path.join(data, 'security')),
    secretsFolder(data), ...extra.map(p => path.resolve(p))];
}

/**
 * Notes a signal for the detection: { at, kind, detail, who, ...facts }. Never throws: a signal never gets in the way of
 * the command that raised it. who: 'step', 'manager', 'session', 'app', 'remote' or 'cli'. facts, for the emergency
 * watch (src/sentinel.mjs): run, step, session (who ran it), cwd, copy (the agent's working copy), shell (how the guard
 * read it: 'bash' or 'both'), command (the whole command, its line breaks kept, up to COMMAND_MAX; whole: not cut),
 * refused (whether the guard refused it), target (a deletion's folder, resolved), written (that folder as the command
 * writes it) and existed (whether that folder existed before the command).
 */
export function recordSignal(kind, detail, { who = null, dir, at = new Date().toISOString(), ...facts } = {}) {
  if (!RULES[kind]) return null;
  const signal = { at, kind, detail: clip(String(detail ?? ''), 300), who };
  for (const key of ['run', 'step', 'session', 'cwd', 'copy', 'shell', 'target', 'written']) if (facts[key]) signal[key] = clip(String(facts[key]), 300);
  if (facts.command) {
    const command = String(facts.command);
    signal.command = command.length > COMMAND_MAX ? `${command.slice(0, COMMAND_MAX - 1)}…` : command;
    signal.whole = command.length <= COMMAND_MAX;
  }
  for (const key of ['refused', 'existed']) if (typeof facts[key] === 'boolean') signal[key] = facts[key];
  try {
    ensureDir(dir ?? SECURITY_DIR);
    appendFileSync(signalsFile(dir), `${JSON.stringify(signal)}\n`);
  } catch {
    return null;
  }
  return signal;
}

// A signal's identity, the same in its line of signals.jsonl and in the alarm's evidence (whose command is clipped).
const evidenceKey = s => [s.at, s.kind, s.run ?? '', s.session ?? '', s.detail ?? ''].join('|');

/**
 * An alarm's evidence with each command whole, as its signal keeps it (lockdown.json keeps them clipped, as it is read
 * before every command): whole, whether the command is the whole one. Read only: the file is not trimmed here.
 */
export function wholeEvidence(evidence = [], dir) {
  const signals = new Map(parseLines(readLines(signalsFile(dir)).slice(-KEEP_SIGNALS)).map(s => [evidenceKey(s), s]));
  return evidence.map(e => {
    const s = signals.get(evidenceKey(e));
    return s?.command ? { ...e, command: s.command, whole: s.whole === true } : { ...e, whole: false };
  });
}

/** The last lines of a record, KEEP_SIGNALS and KEEP_BYTES at most. */
function lastLines(lines) {
  const kept = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0 && kept.length < KEEP_SIGNALS && size + lines[i].length < KEEP_BYTES; i--) {
    kept.push(lines[i]);
    size += lines[i].length + 1;
  }
  return kept.reverse();
}

/**
 * Notes the folders an agent's command creates outside its own folder ({ at, path, run, step, session, who }), so the
 * emergency watch knows a folder deleted later was the same step's. Never throws.
 */
export function recordCreated(paths, { who = null, run = null, step = null, session = null, dir, at = new Date().toISOString() } = {}) {
  if (!paths?.length) return;
  try {
    ensureDir(dir ?? SECURITY_DIR);
    const file = createdFile(dir);
    appendFileSync(file, paths.map(p => `${JSON.stringify({ at, path: String(p), run, step, session, who })}\n`).join(''));
    if (statSync(file).size > TRIM_AT) writeFileSync(file, `${readLines(file).slice(-KEEP_SIGNALS).join('\n')}\n`);
  } catch {
    // noting never gets in the way of the command
  }
}

const readLines = file => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
const parseLines = lines => lines.flatMap(line => {
  try {
    return [JSON.parse(line)];
  } catch {
    return [];
  }
});

/** The folders the agents' commands created (see recordCreated), oldest first. */
export const readCreated = dir => parseLines(readLines(createdFile(dir)).slice(-KEEP_SIGNALS));

/** The incidents, oldest first: one line per lockdown released, with its evidence, notes and the watch's review. */
export const readIncidents = dir => parseLines(readLines(incidentsFile(dir)).slice(-200));

function recordIncident(entry, dir) {
  try {
    ensureDir(dir ?? SECURITY_DIR);
    appendFileSync(incidentsFile(dir), `${JSON.stringify(entry)}\n`);
  } catch (error) {
    console.error('Lockdown: the incident was not recorded:', error.message);
  }
}

function readSignals(dir) {
  const file = signalsFile(dir);
  const lines = readLines(file);
  if (lines.length && statSync(file).size > TRIM_AT) writeFileSync(file, `${lastLines(lines).join('\n')}\n`);
  return parseLines(lines.slice(-KEEP_SIGNALS));
}

/**
 * What the signals call for, with no side effect: { lock: { kind, count, evidence } | null, warnings: [{ kind, count,
 * evidence }] }. Only the signals of the last WINDOW_MINUTES count, and none from before the last release; a kind
 * already warned within the window is not warned again.
 */
export function weigh(signals, state = {}, at = Date.now()) {
  const lastRelease = Date.parse(state.history?.at(-1)?.until ?? '') || 0;
  const since = Math.max(at - WINDOW_MINUTES * 60_000, lastRelease);
  const byKind = new Map();
  for (const s of signals) {
    const when = Date.parse(s.at);
    if (!RULES[s.kind] || !(when > since) || when > at + 60_000) continue;
    byKind.set(s.kind, [...(byKind.get(s.kind) ?? []), s]);
  }
  let lock = null;
  const warnings = [];
  for (const [kind, list] of byKind) {
    const rule = RULES[kind];
    const evidence = list.slice(-10);
    if (list.length >= rule.lock) {
      if (!lock || RULES[lock.kind].lock > rule.lock) lock = { kind, count: list.length, evidence };
    } else if (list.length >= rule.warn && !(Date.parse(state.warned?.[kind] ?? '') > since)) {
      warnings.push({ kind, count: list.length, evidence });
    }
  }
  return { lock, warnings };
}

/** The signal's kind in plain words, for the owner. */
export const signalName = kind => ({
  publish_refused: t('publications refused to the agents'),
  protected_access: t("an agent reaching into Chiefmate's protected folders"),
  wide_delete: t('an agent deleting a whole drive, a personal folder or Chiefmate'),
  mass_delete: t("an agent deleting folders outside its own"),
  unknown_origin: t('requests to the app from an unknown address or origin'),
  login_failed: t('remote access attempts without an allowed login'),
}[kind] ?? kind);

// What the lockdown does around it, given by the server's start (src/cli.mjs): stopping the work (stopAll(scope): all
// of it, or only the runs and sessions of a containment), resuming it (resume: the queue, the manager and the
// sessions; resumeRun(id, alarm): a run it stopped, told why it stopped and how it ended, alarmNote; noteRun(id, alarm):
// that note on a run that stays stopped, for when it is resumed by hand; noteSession(id, alarm): a live session it
// stopped, for its next turn), naming a run or a session for the scope (describe: { run } or { session } → { project,
// projectName, title }) and telling the owner and the manager (tell: { kind, title, text in the owner's language, news
// for the manager, urgent, owner: false for the manager's news alone }). The tests and the smoke test give made-up
// ones, or none.
const hooks = {
  stopAll: async () => ({}), resume: () => {}, tell: () => {},
  resumeRun: () => null, noteRun: () => null, noteSession: () => null, describe: () => ({}),
};
export const setLockdownHooks = h => Object.assign(hooks, h);

// ---------- How far an alarm reaches ----------

// Signals from outside the agents (the app, the remote access): a threat to the whole system, never one task's.
const SYSTEM_KINDS = ['unknown_origin', 'login_failed'];
const culpritKey = c => (c.run ? `run:${c.run}` : `session:${c.session}`);

/**
 * How far an automatic alarm reaches, by its evidence (the owner's rule: containment in measure): the runs and live
 * sessions behind it, { culprits: [{ run, step, project, projectName, title } | { session, project, projectName,
 * title }], runs, sessions, projects }, stopped alone while the rest goes on (a run holds its project: no new run of it
 * starts; a live session stops alone); or null, a total stop: a piece of evidence no run or session is behind (the app,
 * the remote access, the command line, an unknown origin), a protected folder reached by a command that ran, or alarms
 * from more than one project at once. spread: every culprit, whatever its project (a total stop narrowed when the
 * owner can't be reached, or parked by the emergency watch). also: the containment it extends.
 */
export function scopeOf(evidence = [], { describe = hooks.describe, spread = false, also = null } = {}) {
  const culprits = (also?.culprits ?? []).map(c => ({ ...c }));
  for (const e of evidence) {
    const run = e.run ? String(e.run) : null;
    const session = !run && e.session ? String(e.session) : null;
    if ((!run && !session) || SYSTEM_KINDS.includes(e.kind) || (e.kind === 'protected_access' && e.refused === false)) return null;
    if (culprits.some(c => culpritKey(c) === (run ? `run:${run}` : `session:${session}`))) continue;
    let about = {};
    try {
      about = describe?.(run ? { run } : { session }) ?? {};
    } catch {
      // unnamed, and still contained
    }
    const named = { project: about.project ? String(about.project) : null, projectName: about.projectName ? clip(about.projectName, 120) : null, title: about.title ? clip(about.title, 160) : null };
    culprits.push(run ? { run, step: Number(e.step) || null, ...named } : { session, ...named });
  }
  if (!culprits.length) return null;
  if (!spread && new Set(culprits.map(c => c.project ?? culpritKey(c))).size > 1) return null;
  return {
    culprits,
    runs: culprits.filter(c => c.run).map(c => c.run),
    sessions: culprits.filter(c => c.session).map(c => c.session),
    projects: [...new Set(culprits.filter(c => c.run && c.project).map(c => c.project))],
  };
}

/** What a containment stopped, in the owner's language: its tasks (with their project) and live sessions. */
export function scopeName(scope) {
  return (scope?.culprits ?? []).map(c => {
    const project = c.projectName ?? c.project;
    if (c.session) return c.title ? t('the live session "{name}"', { name: c.title }) : t('a live session');
    if (c.title) return project ? t('the task "{title}" ({project})', { title: c.title, project }) : t('the task "{title}"', { title: c.title });
    return project ? t('a task of {project}', { project }) : t('a task');
  }).join(', ');
}
const scopeWords = scope => (scope?.culprits ?? []).map(c => (c.run
  ? `run ${c.run}${c.title ? ` "${c.title}"` : ''}${c.project ? ` (project ${c.project})` : ''}`
  : `live session ${c.session}${c.title ? ` "${c.title}"` : ''}`)).join(', ');

/**
 * What an alarm stops, with what the server gives (stopAll in src/cli.mjs): for a total stop, every run going on, the
 * manager's answer, every live session's turn and the crew's browsers; for a containment (scope), only its runs and
 * live sessions, and their own browsers. d: { live() → the ids of the runs going on, cancel(id, why), interruptManager(),
 * stopSessions() → how many, stopSession(id) → whether one was going on, browsers() → [{ pid, owner }],
 * closeBrowser(pid) }. Returns { runs, runIds, manager, sessions, sessionIds, browsers }.
 */
export async function stopWork(scope, d) {
  const why = scope ? t('stopped by an emergency alarm: the emergency watch is checking a command of it the guard refused') : t('stopped by the emergency lockdown');
  const runIds = (d.live() ?? []).filter(id => (!scope || (scope.runs ?? []).includes(id)) && d.cancel(id, why));
  const manager = !scope && d.interruptManager() ? 1 : 0;
  const sessionIds = scope ? (scope.sessions ?? []).filter(id => d.stopSession(id)) : [];
  const sessions = scope ? sessionIds.length : d.stopSessions();
  // A containment closes only its own browsers (src/browsers.mjs: "run:<id>", "session:<id>").
  const owners = scope ? [...(scope.runs ?? []).map(id => `run:${id}`), ...(scope.sessions ?? []).map(id => `session:${id}`)] : null;
  let browsers = 0;
  try {
    for (const b of (await d.browsers()) ?? []) {
      if (owners && !owners.includes(b.owner)) continue;
      await d.closeBrowser(b.pid);
      browsers++;
    }
  } catch {
    // listed on Windows only
  }
  return { runs: runIds.length, runIds, manager, sessions, ...(sessionIds.length ? { sessionIds } : {}), browsers };
}

/** The runs behind an alarm: those its evidence came from. */
const runsBehind = state => [...new Set((state.evidence ?? []).map(e => e.run).filter(Boolean))];

// Counts add up; lists (runIds: the runs stopped, which a release may resume; sessionIds) are joined.
function addStopped(before = {}, stopped = {}) {
  const sum = { ...before };
  for (const [k, v] of Object.entries(stopped)) {
    sum[k] = typeof v === 'number' ? (sum[k] ?? 0) + v : Array.isArray(v) ? [...new Set([...(sum[k] ?? []), ...v])] : v;
  }
  return sum;
}

async function stopNow(scope, dir, h) {
  let stopped;
  try {
    stopped = (await h.stopAll(scope)) ?? {};
  } catch (error) {
    stopped = { error: clip(error.message, 300) };
  }
  const now = readLockdown(dir);
  saveLockdown({ ...now, stopped: addStopped(now.stopped, stopped) }, dir);
}

// Telling never gets in the way of the lockdown.
const tellSafely = (h, notice) => {
  try {
    h.tell(notice);
  } catch {
    // the lockdown stands
  }
};

/**
 * Engages the lockdown. Written first, so everything it reaches refuses from that moment; then the work going on there
 * is stopped. by: 'owner' or 'auto'; from: 'app', 'remote', 'cli' or 'detection'. A person's lockdown stops everything;
 * the detection's, only the runs and sessions behind it when it can (scopeOf). Engaging it again adds the evidence and
 * stops again whatever started meanwhile; a containment grows with new runs of its project, and becomes a total stop
 * (raised) with evidence from elsewhere or a person engaging it. Returns the state.
 */
export async function engage({ reason = '', by = 'owner', from = 'app', evidence = [] } = {}, { dir, h = hooks } = {}) {
  const state = readLockdown(dir);
  const again = state.active === true;
  const at = new Date().toISOString();
  const automatic = by === 'auto' && from === 'detection';
  // Only what is new: the same signals weighed again while it is on add nothing. Each command clipped here, as this
  // file is read before every command: the whole one stays in its signal (wholeEvidence).
  const known = new Set((again ? state.evidence ?? [] : []).map(evidenceKey));
  const fresh = evidence.filter(e => !known.has(evidenceKey(e))).map(e => (e.command ? { ...e, command: clip(e.command, 1000) } : e));
  if (again && automatic && !fresh.length) return state;
  // An automatic alarm reaches only its runs and sessions when it can; a person's, and what comes while everything is
  // stopped already, everything.
  const contained = again && !!state.scope;
  const scope = automatic && (!again || contained) ? scopeOf(fresh, { describe: h.describe, also: contained ? state.scope : null }) : null;
  const raised = contained && !scope ? { at, why: automatic ? 'more_evidence' : 'engaged', from: state.scope } : again ? state.raised ?? null : null;
  saveLockdown({
    ...state,
    active: true,
    since: again ? state.since : at,
    by: again ? state.by : by,
    from: again ? state.from : from,
    reason: again ? state.reason : clip(String(reason ?? '').trim(), 500) || t('Engaged by the owner'),
    evidence: [...(again ? state.evidence ?? [] : []), ...fresh].slice(-30),
    stopped: again ? state.stopped ?? {} : {},
    scope,
    raised,
    narrowed: scope && again ? state.narrowed ?? null : null,
    // A person engaging it again while it is on: the emergency watch then leaves the release to the owner.
    engagedAgain: again ? (by !== 'auto' ? { at, by, from } : state.engagedAgain ?? null) : null,
  }, dir);
  await stopNow(scope, dir, h);
  const now = readLockdown(dir);
  const watched = now.by === 'auto' && now.from === 'detection';
  if (!again && scope) {
    tellSafely(h, {
      kind: 'lockdown', urgent: false, owner: false,
      title: scope.runs.length ? t('Emergency alarm: only the suspect task stopped') : t('Emergency alarm: only the suspect session stopped'),
      text: t('Emergency alarm: {reason}. Only {what} was stopped; the rest goes on. The emergency watch is checking it.', { reason: now.reason, what: scopeName(scope) }),
      news: `Emergency alarm since ${now.since} (engaged by the detection): ${now.reason}. Only ${scopeWords(scope)} was stopped${scope.projects.length ? `, and no new run of ${scope.projects.join(', ')} starts meanwhile` : ''}; everything else goes on. Don't retry, resume or queue it again: the emergency watch (Sentinel) is reviewing it now; you will get its report.`,
    });
  } else if (!again) {
    const text = watched
      ? t('Emergency lockdown: {reason}. Everything was stopped. The emergency watch is checking whether it is a false alarm; if it is not sure, it stays locked for you.', { reason: now.reason })
      : t('Emergency lockdown: {reason}. Everything was stopped; pushes, merges, new repositories, external actions and the remote access are refused until you release it on this computer.', { reason: now.reason });
    const news = `Chiefmate is in emergency lockdown since ${now.since} (${now.by === 'auto' ? 'engaged by the detection' : `engaged by the ${now.by}`}): ${now.reason}. Everything was stopped. Don't queue or retry anything; tell the owner only what they need to review before releasing it on the computer.${watched ? ' The emergency watch (Sentinel) is reviewing it now; you will get its report.' : ''}`;
    tellSafely(h, { kind: 'lockdown', title: t('Emergency lockdown'), text, news });
  } else if (raised && !state.raised && automatic) {
    tellSafely(h, {
      kind: 'lockdown', title: t('Emergency lockdown'),
      text: t('Emergency lockdown: {reason}. Another alarm came from elsewhere, so everything was stopped now. The emergency watch is checking it.', { reason: now.reason }),
      news: `The emergency alarm since ${now.since} (${now.reason}) had stopped only ${scopeWords(state.scope)}; more evidence came from elsewhere, so everything was stopped now (a total emergency lockdown). Don't queue or retry anything. The emergency watch (Sentinel) is reviewing it again; you will get its report.`,
    });
  }
  // The emergency watch (src/sentinel.mjs) reviews what the detection engaged, never what a person engaged: a new
  // alarm, or new evidence once its review of the last one is over.
  const review = automatic && (!again || (!!now.sentinel && now.sentinel.status !== 'reviewing' && !now.engagedAgain));
  if (review) Promise.resolve().then(() => h.review?.(readLockdown(dir))).catch(error => console.error('Emergency watch:', error.message));
  return readLockdown(dir);
}

/**
 * What a run the alarm stopped hears when it goes on (alarmLines in src/runs.mjs): the alarm, its own command the
 * guard refused when it was behind it (as written: whole when its signal kept it, line breaks and all), and the
 * outcome: 'harmless' or 'false_alarm' (released by the emergency watch), 'parked' (kept stopped by the watch for the
 * owner), 'owner' (released by the owner) or 'narrowed' (another task's alarm, narrowed to it). Small: it stays on the
 * run's record until its next step hears it.
 */
export function alarmNote(state, runId, outcome, { dir } = {}) {
  const mine = (state.evidence ?? []).filter(e => runId && e.run === runId);
  const e = mine.length ? wholeEvidence(mine, dir).at(-1) : null;
  const reasons = state.sentinel?.decision?.reasons ?? [];
  return {
    since: state.since ?? null, at: new Date().toISOString(), outcome, reason: clip(state.reason ?? '', 300),
    culprit: !!e, kind: e?.kind ?? null, command: e ? clipLines(e.command ?? e.detail ?? '', 2000) : null,
    ...(typeof e?.refused === 'boolean' ? { refused: e.refused } : {}),
    written: e?.written ? clip(e.written, 300) : null, target: e?.target ?? null,
    ...(reasons.length ? { reasons: reasons.slice(0, 6) } : {}),
  };
}

// Resuming never gets in the way of a release: each run on its own.
function resumeEach(ids, state, outcome, { dir, h, keep = [] }) {
  for (const id of ids) {
    try {
      const alarm = alarmNote(state, id, outcome, { dir });
      if (keep.includes(id)) h.noteRun?.(id, alarm);
      else h.resumeRun?.(id, alarm);
    } catch (error) {
      console.error('Lockdown: resuming', id, error.message);
    }
  }
  for (const id of state.scope?.sessions ?? []) {
    try {
      h.noteSession?.(id, alarmNote(state, null, outcome, { dir }));
    } catch {
      // the session hears it from the owner
    }
  }
}

/**
 * Narrows a total stop the detection engaged to its containment when the owner can't be reached (why: 'unreachable',
 * no channel set up or none answering; 'no_answer', no answer within NARROW_MINUTES): the runs and sessions behind it
 * stay stopped, their projects held, until the owner decides; the rest goes on, the runs it stopped as a precaution
 * resumed (told why). Never a lockdown a person engaged (or engaged again), nor one with nothing to park (the remote
 * access attacked): those stay until the owner. Returns the state, or null.
 */
export function narrow(since, why = 'unreachable', { dir, h = hooks } = {}) {
  const state = readLockdown(dir);
  if (state.active !== true || state.since !== since || state.scope || state.by !== 'auto' || state.from !== 'detection' || state.engagedAgain) return null;
  const scope = scopeOf(state.evidence ?? [], { describe: h.describe, spread: true });
  if (!scope) return null;
  const at = new Date().toISOString();
  const next = { ...state, scope, narrowed: { at, why } };
  saveLockdown(next, dir);
  resumeEach((state.stopped?.runIds ?? []).filter(id => !scope.runs.includes(id)), { ...next, scope: null }, 'narrowed', { dir, h });
  try {
    h.resume();
  } catch {
    // the queue looks again on its own
  }
  const head = why === 'no_answer' ? t('No answer from you within {minutes} minutes', { minutes: NARROW_MINUTES }) : t("Chiefmate couldn't reach you outside the app");
  tellSafely(h, {
    kind: 'lockdown', title: t('Emergency lockdown narrowed: the rest goes on'), urgent: false,
    text: t('{head}, so the emergency lockdown was narrowed: only {what} stays stopped until you decide; the rest goes on.', { head, what: scopeName(scope) }),
    news: `The emergency lockdown since ${since} (${state.reason}) was narrowed to ${scopeWords(scope)}, ${why === 'no_answer' ? `as the owner did not answer within ${NARROW_MINUTES} minutes` : "as the owner can't be reached outside the app"}: those stay stopped for the owner to decide${scope.projects.length ? ` (no new run of ${scope.projects.join(', ')} starts meanwhile)` : ''}; the rest goes on, and the runs it stopped as a precaution resume. Don't retry or resume those it keeps.`,
  });
  return next;
}

/**
 * Raises a containment to a total stop (the emergency watch found concrete evidence of harm and the owner can be
 * called): everything stops, as when the owner engages it. Only the alarm going on (since). Returns the state, or null.
 */
export async function raise(since, why = 'harm', { dir, h = hooks } = {}) {
  const state = readLockdown(dir);
  if (state.active !== true || state.since !== since || !state.scope) return null;
  const at = new Date().toISOString();
  saveLockdown({ ...state, scope: null, raised: { at, why, from: state.scope }, narrowed: null }, dir);
  await stopNow(null, dir, h);
  tellSafely(h, {
    kind: 'lockdown', title: t('Emergency lockdown'),
    text: t('Emergency lockdown: {reason}. The emergency watch found evidence of harm, so everything was stopped now; it is calling you.', { reason: state.reason }),
    news: `The emergency alarm since ${since} (${state.reason}) had stopped only ${scopeWords(state.scope)}; the emergency watch found concrete evidence of harm, so everything was stopped now (a total emergency lockdown) and the owner is being called. Don't queue or retry anything.`,
  });
  return readLockdown(dir);
}

/** The incident's entry for data/security/incidents.jsonl: its whole evidence (each command whole, from its signal), notes and review. */
function incidentEntry(state, { until, releasedBy, releasedFrom, parked = null }, dir) {
  return {
    since: state.since, until, by: state.by, from: state.from, reason: state.reason,
    evidence: wholeEvidence(state.evidence ?? [], dir), stopped: state.stopped ?? {}, notes: state.notes ?? [], sentinel: state.sentinel ?? null,
    escalation: state.escalation ?? null,
    // How far it reached: null for a total stop; and when it grew to one, or narrowed back.
    scope: state.scope ?? null,
    ...(state.raised ? { raised: state.raised } : {}),
    ...(state.narrowed ? { narrowed: state.narrowed } : {}),
    ...(state.engagedAgain ? { engagedAgain: state.engagedAgain } : {}),
    releasedBy, releasedFrom,
    // The owner's choice on the runs behind it: 'resumed', or 'kept' stopped until resumed by hand.
    ...(parked ? { parked } : {}),
  };
}

// The state once an alarm is over: its record goes to the history.
const cleared = (state, at, entry) => ({
  ...state, active: false, released: at, evidence: [], stopped: {}, notes: [], sentinel: null, escalation: null, engagedAgain: null,
  scope: null, raised: null, narrowed: null, history: [...(state.history ?? []), historyEntry(entry)].slice(-KEEP_HISTORY),
});

/**
 * The same, in short, for the history kept in lockdown.json (read before every agent's command): the evidence counted
 * and the watch's decision; the whole record stays in incidents.jsonl.
 */
function historyEntry(entry) {
  const s = entry.sentinel;
  const { scope, raised, ...rest } = entry;
  return {
    ...rest, evidence: entry.evidence.length, sentinel: s ? { status: s.status, at: s.at, decision: s.decision, actions: s.actions } : null,
    ...(scope ? { contained: { runs: scope.runs, sessions: scope.sessions, projects: scope.projects } } : {}),
    ...(raised ? { raised: { at: raised.at, why: raised.why } } : {}),
  };
}

/**
 * The owner's note on the alarm going on (the field of the lockdown's screen, on this computer or the phone): kept in
 * the alarm's record and handed to the manager as the owner's message, with the event. Only while it is on: when it is
 * over, a note would no longer be about this alarm. Returns the state.
 */
export function addNote(text, { from = 'app' } = {}, { dir, h = hooks } = {}) {
  const note = clip(String(text ?? '').trim(), 2000);
  if (!note) throw new Error(t('Write a note.'));
  const state = readLockdown(dir);
  if (state.active !== true) throw new Error(t('Chiefmate is not locked down.'));
  const entry = { at: new Date().toISOString(), text: note, from: from === 'remote' ? 'remote' : from === 'cli' ? 'cli' : 'app' };
  const next = { ...state, notes: [...(state.notes ?? []), entry].slice(-KEEP_NOTES) };
  saveLockdown(next, dir);
  try {
    h.ownerNote?.(note, next);
  } catch {
    // the note stays in the record
  }
  return next;
}

/**
 * Releases the lockdown: only the owner, on this computer (from: 'app' or 'cli'; never 'remote'), or from their own
 * Telegram chat with their PIN (from: 'telegram', only through src/escalation.mjs, once the PIN matched). The summary of
 * what triggered it goes to the history. parked: what becomes of the runs behind an automatic alarm, 'resume' (they go
 * on) or 'keep' (they stay stopped until resumed by hand); the runs it stopped only as a precaution resume. A lockdown
 * a person engaged leaves the runs it stopped stopped until resumed, as before. Each run is told, when it goes on, why
 * it stopped and how it ended. Returns the state.
 */
export function release({ by = 'owner', from = 'app', note = '', parked = 'keep' } = {}, { dir, h = hooks } = {}) {
  if (from === 'remote') throw new Error(t('The lockdown is released only on the computer where Chiefmate runs, not through the remote access.'));
  if (by !== 'owner') throw new Error(t('Only the owner releases the lockdown.'));
  if (readLockdown(dir).active !== true) throw new Error(t('Chiefmate is not locked down.'));
  // The owner's note that goes with the release: in the record, and to the manager as their message.
  if (String(note ?? '').trim()) addNote(note, { from }, { dir, h });
  const state = readLockdown(dir);
  const at = new Date().toISOString();
  const automatic = state.by === 'auto' && state.from === 'detection';
  const behind = automatic ? runsBehind(state) : [];
  const goOn = parked === 'resume';
  const entry = incidentEntry(state, { until: at, releasedBy: 'owner', releasedFrom: from, parked: behind.length ? (goOn ? 'resumed' : 'kept') : null }, dir);
  recordIncident(entry, dir);
  const next = cleared(state, at, entry);
  saveLockdown(next, dir);
  const stopped = [...new Set([...(state.stopped?.runIds ?? []), ...behind])];
  const keep = automatic ? (goOn ? [] : behind) : stopped;
  resumeEach(stopped, state, 'owner', { dir, h, keep });
  try {
    h.resume();
  } catch {
    // the release stands
  }
  const kept = keep.length ? ` The ${automatic ? 'task behind it stays' : 'runs it stopped stay'} canceled until resumed (${keep.join(', ')}).` : '';
  const resumed = stopped.filter(id => !keep.includes(id));
  tellSafely(h, {
    kind: 'lockdown', title: state.scope ? t('Emergency alarm released') : t('Lockdown released'),
    text: state.scope
      ? t('The owner released the emergency alarm (it began {since}: {reason}).', { since: formatDateTime(state.since), reason: state.reason })
      : t('The owner released the emergency lockdown (it began {since}: {reason}). The queue goes on.', { since: formatDateTime(state.since), reason: state.reason }),
    news: `The owner released the emergency ${state.scope ? 'alarm' : 'lockdown'} (it began ${state.since}: ${state.reason}). The queue goes on.${resumed.length ? ` Resumed: ${resumed.join(', ')}.` : ''}${kept}`,
  });
  return next;
}

/**
 * Keeps the emergency watch's review (src/sentinel.mjs) in the alarm's state, for the app: { status: 'reviewing',
 * 'escalated' or 'released', ... }. Only for the alarm it reviews (since). Returns the state, or null when that alarm
 * is over.
 */
export function saveReview(since, review, dir) {
  const state = readLockdown(dir);
  if (state.active !== true || state.since !== since) return null;
  const next = { ...state, sentinel: review };
  saveLockdown(next, dir);
  return next;
}

/**
 * Keeps the call to the owner outside the app (src/escalation.mjs) in the alarm's state, for the app and the record:
 * { at, channels, errors, decisions }. Only for that alarm (since). Returns the state, or null when it is over.
 */
export function saveEscalation(since, patch, dir) {
  const state = readLockdown(dir);
  if (state.active !== true || state.since !== since) return null;
  const next = { ...state, escalation: { ...state.escalation, ...patch } };
  saveLockdown(next, dir);
  return next;
}

// Whether the emergency watch may act on this alarm: the one it reviewed (since), engaged by the detection, never one
// a person engaged again meanwhile.
const watchMay = (state, since) => state.active === true && state.since === since && state.by === 'auto' && state.from === 'detection' && !state.engagedAgain;

/**
 * The emergency watch's release (src/sentinel.mjs), the one exception to the owner's: only the alarm it reviewed
 * (since), engaged by the detection, and only when its review decided so. The app, the command line and the remote
 * access never reach it. The incident is recorded with the review; the queue, the manager and the sessions go on, and
 * the runs it stopped resume (review.actions.resumed: after a harmless or false alarm, the one behind it too; the
 * others, review.actions.kept, stay stopped, told why when resumed by hand). Returns the state, or null when that
 * alarm is no longer the one on.
 */
export function sentinelRelease(since, review, { dir, h = hooks } = {}) {
  const state = readLockdown(dir);
  if (!watchMay(state, since) || review?.decision?.release !== true) return null;
  const at = new Date().toISOString();
  const reviewed = { ...state, sentinel: { ...review, status: 'released', at } };
  const entry = incidentEntry(reviewed, { until: at, releasedBy: 'sentinel', releasedFrom: 'sentinel' }, dir);
  recordIncident(entry, dir);
  const next = cleared(reviewed, at, entry);
  saveLockdown(next, dir);
  const outcome = review.decision.outcome ?? 'false_alarm';
  const kept = review.actions?.kept ?? [];
  resumeEach([...new Set([...(review.actions?.resumed ?? []), ...kept])], reviewed, outcome, { dir, h, keep: kept });
  try {
    h.resume();
  } catch {
    // the release stands
  }
  return next;
}

/**
 * The emergency watch's containment (src/sentinel.mjs) of an alarm it found no sign of harm in but could not clear as
 * a false alarm (outcome 'parked'), or kept for the owner without the need to stop everything: the runs and sessions
 * behind it (scope) stay stopped, their projects held, until the owner decides; the rest goes on. A total stop narrows
 * to them, and the runs it stopped as a precaution resume, told why. status: 'parked' or 'escalated'. Only the alarm it
 * reviewed (watchMay). Returns the state, or null.
 */
export function sentinelContain(since, review, scope, { dir, h = hooks, status = 'parked' } = {}) {
  const state = readLockdown(dir);
  if (!watchMay(state, since) || !scope) return null;
  const at = new Date().toISOString();
  const total = !state.scope;
  const next = { ...state, scope, sentinel: { ...review, status, at }, ...(total ? { narrowed: { at, why: status } } : {}) };
  saveLockdown(next, dir);
  if (total) {
    resumeEach((state.stopped?.runIds ?? []).filter(id => !scope.runs.includes(id)), { ...next, scope: null }, 'narrowed', { dir, h });
    try {
      h.resume();
    } catch {
      // the queue looks again on its own
    }
  }
  return next;
}

/**
 * Weighs the signals and acts: a grave case engages the lockdown (engage, by 'auto': only the runs and sessions behind
 * it when it can, scopeOf), the others warn the owner once per window (kept in "warnings" for the app, and told). While
 * a containment is on, a new grave case adds to it, or stops everything when it comes from elsewhere; while everything
 * is stopped, nothing more is engaged. Returns { locked, warnings }.
 */
export async function checkSignals({ dir, at = Date.now(), h = hooks } = {}) {
  const state = readLockdown(dir);
  // While a containment is on, only the signals it hasn't taken yet are weighed: another alarm is judged on its own.
  const known = containment(state) ? new Set((state.evidence ?? []).map(evidenceKey)) : null;
  const { lock, warnings } = weigh(readSignals(dir).filter(s => !known?.has(evidenceKey(s))), state, at);
  if (warnings.length) {
    const iso = new Date(at).toISOString();
    const warned = { ...state.warned };
    const list = [...(state.warnings ?? [])];
    for (const w of warnings) {
      warned[w.kind] = iso;
      const text = t('{what}: {count} in {minutes} minutes. Last: {detail}', { what: signalName(w.kind), count: w.count, minutes: WINDOW_MINUTES, detail: w.evidence.at(-1)?.detail || '—' });
      list.push({ id: `${w.kind}-${at}`, at: iso, kind: w.kind, count: w.count, text });
      try {
        h.tell({ kind: 'security_warning', title: t('Security warning'), text, news: `Security warning sent to the owner (${w.kind}, ${w.count} in ${WINDOW_MINUTES} minutes; Chiefmate locks itself down only if it goes on): ${w.evidence.at(-1)?.detail ?? ''}` });
      } catch {
        // telling never gets in the way
      }
    }
    saveLockdown({ ...readLockdown(dir), warned, warnings: list.slice(-KEEP_HISTORY) }, dir);
  }
  if (lock && !isLocked(dir)) {
    const reason = t('{what} ({count} in {minutes} minutes)', { what: signalName(lock.kind), count: lock.count, minutes: WINDOW_MINUTES });
    await engage({ reason, by: 'auto', from: 'detection', evidence: lock.evidence }, { dir, h });
  }
  // locked: everything stopped; contained: only the runs and sessions behind the alarm.
  const now = readLockdown(dir);
  return { locked: isLocked(dir), contained: !!containment(now), warnings };
}

/** The server's watch over the signals: weighed every few seconds, only when the file changed. */
export function startLockdownWatch({ every = 3000 } = {}) {
  let seen = '';
  const look = () => {
    let mark = '';
    try {
      const s = statSync(signalsFile());
      mark = `${s.size}:${s.mtimeMs}`;
    } catch {
      return;
    }
    if (mark === seen) return;
    seen = mark;
    checkSignals().catch(error => console.error('Lockdown:', error.message));
  };
  look();
  return setInterval(look, every);
}

/**
 * What the app shows: the state, with the warnings of the last day. active: everything is stopped (a total stop, the
 * red screen); contained: an alarm that stopped only its runs and sessions ({ culprits, runs, sessions, projects,
 * narrowed, raised }), with the rest going on; null otherwise.
 */
export function lockdownView(state = readLockdown()) {
  const day = Date.now() - 24 * 3600_000;
  const on = state.active === true;
  return {
    active: on && !state.scope,
    contained: on && state.scope ? { ...state.scope, narrowed: state.narrowed ?? null } : null,
    raised: on ? state.raised ?? null : null,
    since: state.since ?? null,
    by: state.by ?? null,
    from: state.from ?? null,
    reason: state.reason ?? null,
    evidence: (state.evidence ?? []).slice(-10).map(e => ({ ...e, what: signalName(e.kind) })),
    stopped: state.stopped ?? {},
    notes: state.notes ?? [],
    // The emergency watch's review of this alarm (src/sentinel.mjs): reviewing, or escalated to the owner with why.
    sentinel: state.sentinel ?? null,
    // The call to the owner outside the app (src/escalation.mjs): where it went, and what they chose there.
    escalation: state.escalation ?? null,
    warnings: (state.warnings ?? []).filter(w => Date.parse(w.at) > day),
    last: lastView(state.history?.at(-1)),
  };
}

/** The last alarm, as the app shows it: who released it, and the watch's report when it did. */
function lastView(entry) {
  if (!entry) return null;
  const { evidence, stopped, notes, sentinel, escalation, ...rest } = entry;
  return { ...rest, evidence: Array.isArray(evidence) ? evidence.length : evidence ?? 0, notes: notes ?? [], sentinel: sentinel ?? null };
}
