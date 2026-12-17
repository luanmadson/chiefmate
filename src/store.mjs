// What Chiefmate keeps: runs, account usage, the conversation with the manager, notifications and the schedule state.
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { accountData, defaultAccount } from './accounts.mjs';
import { DATA, ensureDir, now, readJson, RUNS, writeJson } from './util.mjs';

ensureDir(RUNS);
// Each Claude account's usage is its own (src/accounts.mjs): Claude Code's own configuration keeps these files in the
// data folder, as before accounts; another account, in data/accounts/<id>.
const usageFile = account => path.join(accountData(account), 'usage.json');
export const usageWindows = account => path.join(accountData(account), 'usage-windows');
const STATE_FILE = path.join(DATA, 'state.json');
const CONVERSATION_FILE = path.join(DATA, 'manager', 'conversation.json');
const PENDING_FILE = path.join(DATA, 'manager', 'pending.json');
const WINDOWS_FILE = path.join(DATA, 'context-windows.json');
const NOTIFICATIONS_FILE = path.join(DATA, 'notifications.json');

// ---------- Runs (missions and tasks) ----------

export const runFile = id => path.join(RUNS, `${id}.json`);
export const runDir = id => ensureDir(path.join(RUNS, id));
export const runEnded = run => ['done', 'failed', 'canceled'].includes(run.status);

/** Drops how an earlier attempt of the run ended (its result and final summary), as the run goes back to work. */
export function forgetEnd(run) {
  run.result = null;
  delete run.outcome;
  delete run.prOutcome;
  return run;
}

/**
 * Before a run goes back to the queue: one that had ended (failed or canceled) waits its turn as a new one, without the
 * place a move gave it nor its mark to go first (requeued: since when it waits). One paused or waiting keeps its place.
 */
export function asNew(run) {
  if (!runEnded(run)) return run;
  for (const key of ['rank', 'movedBy', 'movedAt', 'resumeFirst']) delete run[key];
  run.requeued = now();
  return run;
}

function closeRunRequests(run) {
  if (run && runEnded(run)) {
    for (const request of run.requests ?? []) {
      if (request.status === 'open') Object.assign(request, { status: 'closed', closed: run.ended ?? run.updated ?? null });
    }
  }
  return run;
}

// Older runs can have open requests on disk. Normalize them on read, including before a resume.
export const readRun = id => closeRunRequests(readJson(runFile(id), null));

// Called after every save of a run (the planning board follows the runs its items are linked to).
const runListeners = [];
export const onRunSaved = listener => runListeners.push(listener);

export function saveRun(run) {
  run.updated = now();
  closeRunRequests(run);
  writeJson(runFile(run.id), run);
  for (const listener of runListeners) {
    try {
      listener(run);
    } catch (error) {
      console.error('After saving a run:', error.message);
    }
  }
  return run;
}

/** Records a merge or closure observed outside Chiefmate using the latest run on disk. */
export function settleRunOutside(listed, reason, url) {
  const run = listed && readRun(listed.id);
  if (!run || run.status !== 'done' || run.merged || run.discarded) return run;
  const local = reason === 'branch' || reason === 'deleted';
  if (local ? !run.branch || run.branch !== listed.branch || (reason === 'deleted' && run.pullRequest) : run.pullRequest !== url) return null;
  const discarded = reason === 'closed' || reason === 'deleted';
  run[discarded ? 'discarded' : 'merged'] = { at: now(), by: 'outside', how: local ? 'local' : 'pr' };
  return saveRun(run);
}

// The runs' files as last read, by name: { mtimeMs, size, ino, readAt, text }. listRuns() reads a file again only when
// its date, size or identity changed, or when it changed too close to the last reading to tell (two writes within one
// tick of the clock can leave the same date): the app lists every run every few seconds, and reading all of them each
// time was much of the server's work. Each call parses its own copy, so what a caller changes in a run reaches no other.
const runTexts = new Map();
const SETTLED_MS = 2000;

function runText(file, readAt) {
  const full = path.join(RUNS, file);
  let info;
  try {
    info = statSync(full);
  } catch {
    return null; // gone, or not readable right now: left out, as before
  }
  const kept = runTexts.get(file);
  if (kept && kept.mtimeMs === info.mtimeMs && kept.size === info.size && kept.ino === info.ino && info.mtimeMs < kept.readAt - SETTLED_MS) return kept.text;
  try {
    const text = readFileSync(full, 'utf8');
    runTexts.set(file, { mtimeMs: info.mtimeMs, size: info.size, ino: info.ino, readAt, text });
    return text;
  } catch {
    runTexts.delete(file);
    return null;
  }
}

export function listRuns() {
  const files = readdirSync(RUNS).filter(f => f.endsWith('.json'));
  const listed = new Set(files);
  for (const file of runTexts.keys()) if (!listed.has(file)) runTexts.delete(file);
  const readAt = Date.now();
  return files
    .map(file => {
      const text = runText(file, readAt);
      try {
        return text === null ? null : closeRunRequests(JSON.parse(text));
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''));
}

/** The steps of a run, with the final review last. */
export const stepsOf = run => [...(run.steps ?? []), ...(run.review ? [run.review] : [])];

// ---------- Account usage (the plan's 5-hour and 7-day windows) ----------

/** An account's usage (src/accounts.mjs; the default one when none is given). */
export const readUsage = (account = defaultAccount()) => readJson(usageFile(account), {});

/**
 * An account's usage as shown to the owner and the manager: a window whose renewal already passed with no reading
 * since is "expired" (used: null, the old share kept as "last"), never shown as if it still held.
 */
export function shownUsage(usage = {}, at = Date.now()) {
  const shown = { ...usage };
  for (const kind of ['five_hour', 'seven_day']) {
    const w = usage[kind];
    if (typeof w?.used === 'number' && w.resets && Date.parse(w.resets) <= at) shown[kind] = { ...w, used: null, last: w.used, expired: true };
  }
  return shown;
}

/** Keeps what Claude Code reports in the rate_limit_event of every run, as the usage of the account it ran on. */
export function recordUsage(info, account = defaultAccount()) {
  const windows = info?.unifiedWindows ?? {};
  const window = w => w && { used: w.utilization, resets: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null, status: w.status };
  const usage = {
    updated: now(),
    status: info?.status,
    five_hour: window(windows.five_hour),
    seven_day: window(windows.seven_day),
    overage: info?.isUsingOverage ?? false,
  };
  writeJson(usageFile(account), usage);
  for (const kind of ['five_hour', 'seven_day']) {
    const sample = usage[kind];
    const end = Date.parse(sample?.resets);
    if (!Number.isFinite(end) || !Number.isFinite(sample?.used)) continue;
    try {
      writeJson(path.join(usageWindows(account), kind, `${end}.json`), sample);
    } catch (error) {
      console.error('Recording a cost window:', error.message);
    }
  }
}

/** Keeps an account's usage as read another way than Claude Code's (the Codex account's, src/codexaccount.mjs). */
export const keepUsage = (usage, account) => writeJson(usageFile(account), usage);

/**
 * After a window reset used on claude.ai (src/windowreset.mjs): the 5-hour window as the page shows it then ("used",
 * 0 when it showed none), with no renewal yet and nothing refused, until Claude Code reports it again on the next call.
 * The week stays as reported.
 */
export function noteWindowReset(account = defaultAccount(), used = 0) {
  const usage = readUsage(account);
  writeJson(usageFile(account), {
    ...usage, updated: now(), status: 'allowed',
    five_hour: { used: Number.isFinite(used) ? used : 0, resets: null, status: 'allowed', source: 'window_reset' },
  });
}

/** The context window of each model, in tokens, as Claude Code last reported it (src/claude.mjs). */
export const readContextWindows = () => Object.fromEntries(Object.entries(readJson(WINDOWS_FILE, null) ?? {}).filter(([, size]) => Number.isFinite(size) && size > 0));

/** Keeps a model's window for after a restart; a failure to write it never stops the call that reported it. */
export function saveContextWindow(model, size) {
  try {
    const saved = readContextWindows();
    if (saved[model] !== size) writeJson(WINDOWS_FILE, { ...saved, [model]: size });
  } catch (error) {
    console.error('Recording a context window:', error.message);
  }
}

// ---------- State (schedule, reminders already sent, the manager's session) ----------

export const readState = () => readJson(STATE_FILE, { schedule: {}, reminders_sent: {}, manager: {} });
export const saveState = state => writeJson(STATE_FILE, state);

// ---------- The owner's decisions on record (data/manager/decision-log.json) ----------
// Every decision from a card, a request or the board: who, when, from where, from what to what, and what undoing it
// needs ("undo"; none when it can't be undone, "final"). The undoing itself is in src/decisions.mjs (undoDecision).

const DECISION_LOG_FILE = path.join(DATA, 'manager', 'decision-log.json');
const DECISION_LOG_MAX = 300;
// The undo window: the app's "Done: … Undo" band shows for 10 seconds, so an owner's answer to a request reaches the
// agent, and a task the owner approves starts, only after this, while the band can still take it back.
export const UNDO_GRACE_MS = 12_000;
export const readDecisionLog = () => readJson(DECISION_LOG_FILE, []);
export const saveDecisionLog = list => writeJson(DECISION_LOG_FILE, list.slice(-DECISION_LOG_MAX));

/**
 * Records a decision: { kind (seen, plan, question, push, repo, request, merge), ref, label, title, from, to, answer,
 * by (owner, manager, autopilot), via (app, remote, cli), undo (what reverses it) or final, news (the ref of its news) }.
 */
export function recordDecision({ kind, ref, label = '', title = '', from = '', to = '', answer = null, by = 'owner', via = 'app', undo = null, news = null, undoes = null }) {
  ensureDir(path.dirname(DECISION_LOG_FILE));
  const list = readDecisionLog();
  const entry = {
    id: `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: now(), kind, ref: String(ref ?? ''),
    label: String(label).slice(0, 160), title: String(title).slice(0, 240), from, to, by, via,
    ...(answer ? { answer: String(answer).slice(0, 300) } : {}), ...(undo ? { undo } : { final: true }), ...(news ? { news } : {}), ...(undoes ? { undoes } : {}),
  };
  saveDecisionLog([...list, entry]);
  return entry;
}

// ---------- The conversation with the manager ----------

export const readConversation = () => readJson(CONVERSATION_FILE, []);

/** who: "you", "manager" or "system". Each message has an id (a reply in the app points to it): the queue's, or a new one. */
export function addMessage(who, text, extra = {}) {
  const conversation = readConversation();
  conversation.push({ id: randomUUID().slice(0, 8), who, text, at: now(), ...extra });
  writeJson(CONVERSATION_FILE, conversation.slice(-400));
}

/** Takes the messages "match" picks out of the conversation. Returns how many went. */
export function dropMessages(match) {
  const conversation = readConversation();
  const kept = conversation.filter(m => !match(m));
  if (kept.length !== conversation.length) writeJson(CONVERSATION_FILE, kept);
  return conversation.length - kept.length;
}

/** The messages waiting for the manager to finish its answer: [{ id, text, at, queued, edited }], oldest first. */
export const readPending = () => readJson(PENDING_FILE, []);
export const savePending = list => writeJson(PENDING_FILE, list);

// ---------- Notifications sent to Windows ----------

export const readNotifications = () => readJson(NOTIFICATIONS_FILE, []);

export function recordNotification(title, text, level = null) {
  const list = readNotifications();
  list.push({ title, text, at: now(), ...(level ? { level } : {}) });
  writeJson(NOTIFICATIONS_FILE, list.slice(-100));
}
