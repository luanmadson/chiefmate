// The manager's news: when something the owner should know happens (a run ends, fails or pauses, a pull request
// waits for approval or the owner merges a run's work from the app (or the merge fails), a step needs the owner, an update is installed or
// blocked, a memory or usage alert, a live session ends, the crew proposes items for the planning board, the autopilot
// finds a project's queue empty or sends its daily report, the watchdog finds Chiefmate stuck, the owner decides a card
// in the app, the agent in charge of a project sends a request from its talk with the owner, an agent reports a defect of Chiefmate
// (src/defects.mjs), the session would renew with much of it unused (src/spending.mjs), a window reset of claude.ai
// (src/windowreset.mjs)), Chiefmate tells the manager in a short system message. Each event has a class
// (NEWS_CLASSES): what depends on the owner or is urgent becomes the manager's notice in the conversation at once; what
// is the manager's to act on reaches it at once, and it acts quietly; what asks nothing of anyone waits for the
// summaries of the day ("manager_summary_times", 08:00 and 18:00 by default), where the manager also tells what it did
// quietly. Events close together (within WINDOW_MS) go as one message; while the manager answers, they wait in the
// conversation's queue. The setting "manager_updates" turns this off or picks the events.
//
// Away mode: the owner tells the manager from the app that they are away ("away"), or turns on energy saving
// (src/energy.mjs), which turns it on too. Turning it on is the owner's alone: in away mode the manager's restart of the
// computer skips the owner's card (src/server.mjs), so the manager only turns it off ("back"). The work goes on
// alone; the events that only inform (HELD_WHILE_AWAY) wait in data/state.json ("away") and go together when the owner
// is back ("back"), for the manager's summary. The others still wake the manager, which does its own part and asks
// nothing that can wait. The Windows notifications that aren't urgent wait too (src/notify.mjs). The owner's own button
// ends it only with its click; turned on by energy saving, it also ends when the owner uses the app again (backOnUse)
// or turns energy saving off.
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { formatDateTime, formatDuration, t } from './i18n.mjs';
import { notOwnerWords, ownerWordsFound } from './needs.mjs';
import { reminderNews, takeDueReminders } from './reminders.mjs';
import { listRuns, readState, runEnded, saveState } from './store.mjs';
import { DATA, clip, ensureDir, now, readJson, writeJson } from './util.mjs';

/** The events Chiefmate tells the manager about, by name (as in "manager_updates"). */
export const NEWS_EVENTS = [
  'run_finished', 'run_failed', 'run_paused', 'pr_ready', 'merged', 'merge_failed', 'needs_you',
  'update_installed', 'update_blocked', 'memory_alert', 'usage_alert', 'session_ended', 'plan_proposed',
  'idle', 'autopilot_report', 'watchdog', 'away', 'back', 'owner_decided', 'push_allowed', 'cleanup_allowed', 'owner_request',
  'power', 'owner_working', 'defect', 'focus', 'run_parked', 'quarantine', 'session_spare',
  'conflict', 'question_closed', 'lead_forward', 'window_reset', 'account_identity', 'login_ending', 'account_signin', 'account_twins',
  'pr_accepted', 'send_unblocked', 'reminder', 'external_message', 'message_box', 'summary',
];

// The owner's own switches (away mode, the power modes of src/power.mjs, the focus of src/steer.mjs), a push or a
// cleanup the owner allowed (for a short time), the owner's "Work now" sessions (src/worknow.mjs), the session put in "Spend all" for the owner or offered to them (src/spending.mjs), a window
// reset of claude.ai used, refused or waiting for the owner (src/windowreset.mjs) and a Claude account's folder showing
// another identity, the same as another account's or no one signed in (src/identity.mjs, which holds its crew until the
// manager confirms it), the result of an assisted sign-in (src/signin.mjs) and two accounts showing identical usage
// readings (the identity check's second net): always told to the manager, whatever "manager_updates" says.
// The manager's own reminders (src/reminders.mjs) always reach it too: it set them, and so do the messages of a
// project's message box (src/messagebox.mjs), which the owner set up for it.
const OWNER_EVENTS = ['away', 'back', 'push_allowed', 'cleanup_allowed', 'power', 'owner_working', 'focus', 'session_spare', 'window_reset', 'account_identity', 'account_signin', 'account_twins', 'reminder', 'external_message', 'message_box'];

/**
 * While the owner is away, these events wait for the summary when they are back (such as the session put in "Spend
 * all" until its renewal, src/spending.mjs). The rest still go at once: the proposals to triage, the autopilot's empty
 * queues, a step that needs the owner and the watchdog.
 */
export const HELD_WHILE_AWAY = [
  'run_finished', 'run_failed', 'run_paused', 'pr_ready', 'merged', 'update_installed', 'update_blocked',
  'memory_alert', 'usage_alert', 'session_ended', 'autopilot_report', 'defect', 'run_parked', 'session_spare', 'conflict', 'window_reset', 'question_closed',
];

// Events within a minute of the first one go to the manager together.
export const WINDOW_MS = 60_000;

/**
 * What each event is for the owner, in three classes:
 * - "now": it depends on the owner or is urgent. It reaches the manager within its minute, and its notice shows in the
 *   conversation at once.
 * - "quiet": the manager has its part to do (merge a level 1 pull request, triage proposals, the autopilot's next
 *   item, a command the owner allowed). It reaches the manager within its minute and the manager acts, but its answer
 *   stays out of the conversation: it is kept for the next summary (src/manager.mjs, answer). Only an answer that
 *   begins with [alarm], [failure] or [needs-you] shows at once.
 * - "summary": it asks nothing of anyone (a merge, an update installed, the app's own usage alert). It doesn't wake the
 *   manager: it waits for the next summary (see summaryTimes).
 * Each kind: its class as reported, and, when its reporter marks it "routine" (a run ended with nothing pending, a pull
 * request its team lead reviewed at level 1) or "urgent", the class it takes then.
 */
export const NEWS_CLASSES = {
  run_finished: { class: 'now', routine: 'summary' },
  run_failed: { class: 'now' },
  run_paused: { class: 'now', routine: 'summary' },
  pr_ready: { class: 'now', routine: 'quiet' },
  merged: { class: 'summary' },
  merge_failed: { class: 'now' },
  needs_you: { class: 'now' },
  update_installed: { class: 'summary' },
  update_blocked: { class: 'now' },
  memory_alert: { class: 'now' },
  usage_alert: { class: 'summary' },
  session_ended: { class: 'summary' },
  plan_proposed: { class: 'quiet' },
  idle: { class: 'quiet' },
  autopilot_report: { class: 'summary' },
  watchdog: { class: 'now' },
  away: { class: 'now' },
  back: { class: 'now' },
  owner_decided: { class: 'quiet', routine: 'summary' },
  push_allowed: { class: 'quiet' },
  cleanup_allowed: { class: 'quiet' },
  owner_request: { class: 'now' },
  power: { class: 'quiet', routine: 'summary', urgent: 'now' },
  owner_working: { class: 'quiet' },
  defect: { class: 'quiet' },
  focus: { class: 'quiet' },
  run_parked: { class: 'quiet' },
  quarantine: { class: 'now', routine: 'summary' },
  session_spare: { class: 'summary' },
  conflict: { class: 'quiet' },
  question_closed: { class: 'summary' },
  lead_forward: { class: 'quiet' },
  window_reset: { class: 'quiet' },
  account_identity: { class: 'now' },
  login_ending: { class: 'now' },
  account_signin: { class: 'quiet', urgent: 'now' },
  account_twins: { class: 'now' },
  pr_accepted: { class: 'quiet' },
  send_unblocked: { class: 'quiet' },
  reminder: { class: 'now', routine: 'quiet' },
  // A message from a project's message box (src/messagebox.mjs): someone outside the crew wrote; and the box itself.
  external_message: { class: 'now' },
  message_box: { class: 'quiet' },
  summary: { class: 'now' },
};

/** An event's class ("now", "quiet" or "summary") by its kind and what its reporter says. */
export function newsClass(kind, { routine = false, urgent = false } = {}) {
  const c = NEWS_CLASSES[kind] ?? { class: 'now' };
  return (urgent && c.urgent) || (routine === true && c.routine) || c.class;
}

/** The class of an event already kept; one kept before the classes (an old "digest") waits for the summary. */
export const eventClass = e => e?.class ?? (e?.digest ? 'summary' : 'now');

/** When the gathered news goes (ms): a minute after the first event. */
export function newsDue(events) {
  const due = events.map(e => Date.parse(e.at) + WINDOW_MS);
  return due.length ? Math.min(...due) : null;
}

const MAX_EVENTS = 30;

/**
 * Keeps the latest events of a list within max: the older ones are folded into one "older" event at its start, with
 * how many of each kind, so none is lost without a word. It counts as "now" when it folded one of those.
 */
export function foldOlder(list, max = MAX_EVENTS) {
  if (list.length <= max) return list;
  const cut = list.length - max + 1;
  const gone = list.slice(0, cut);
  const kinds = {};
  let count = 0;
  let now = false;
  for (const e of gone) {
    const each = e.kind === 'older' ? Object.entries(e.kinds ?? {}) : [[e.kind, 1]];
    for (const [k, n] of each) kinds[k] = (kinds[k] ?? 0) + n;
    count += e.kind === 'older' ? e.count ?? 0 : 1;
    now ||= eventClass(e) === 'now';
  }
  const named = Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ');
  const older = { kind: 'older', at: gone[0].at, count, kinds, class: now ? 'now' : 'quiet', text: `${count} earlier event(s) left out for room (${named}): the records (runs, board, decisions) have them.` };
  return [older, ...list.slice(cut)];
}
// Kept on disk: an update is installed right before Chiefmate restarts, and the news must survive it.
const newsFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'news.json');
const readNews = () => readJson(newsFile(), []);

/**
 * Which events wake the manager: "manager_updates" is true (the default: all), false (none), a list of event names,
 * or { "enabled": true, "events": [...] }.
 */
export function newsSettings(config = loadConfig()) {
  const value = config.manager_updates;
  const pick = list => new Set(list.filter(e => NEWS_EVENTS.includes(e)));
  if (value === false) return { enabled: false, events: new Set() };
  if (Array.isArray(value)) return { enabled: value.length > 0, events: pick(value) };
  if (value && typeof value === 'object') {
    const events = Array.isArray(value.events) ? pick(value.events) : new Set(NEWS_EVENTS);
    return { enabled: value.enabled !== false && events.size > 0, events };
  }
  return { enabled: true, events: new Set(NEWS_EVENTS) };
}

let timer = null;
let timerDue = null;
// Sets the flush for the earliest due event; a later timer gives way to an earlier one.
function schedule(events) {
  const due = newsDue(events);
  if (due == null || (timer && timerDue <= due)) return;
  clearTimeout(timer);
  timerDue = due;
  timer = setTimeout(() => flushNews().catch(error => console.error('News:', error.message)), Math.max(0, due - Date.now()));
  timer.unref?.();
}

/** A live session used within this long counts as the owner working on its project now (liveWork). */
export const LIVE_HOURS = 6;

/**
 * The owner's live "Work now" session open in the app on a project and used in the last LIVE_HOURS (src/worknow.mjs),
 * read from the sessions' records: its id, or null. While it lasts, the owner is at work on that project and hears of
 * what happens in it at once (reportEvent), and its agent too (src/manager.mjs, liveAnswer).
 */
export function liveWork(project, at = Date.now()) {
  if (!project) return null;
  const dir = path.join(DATA, 'sessions');
  let files;
  try {
    files = readdirSync(dir).filter(f => f.endsWith('.json'));
  } catch {
    return null;
  }
  for (const f of files) {
    const s = readJson(path.join(dir, f), null);
    if (s?.project !== project || !s.work || s.mode !== 'app' || s.status !== 'open') continue;
    const last = [s.lastTurn?.at, s.resumed, s.started, s.created].filter(Boolean).sort().pop();
    if (last && at - Date.parse(last) < LIVE_HOURS * 3_600_000) return s.id;
  }
  return null;
}

/**
 * Records an event for the manager. "text" describes it for the manager, in English, with the run or session it is
 * about. Returns the event, or null when the settings leave it out. The smoke test's server and the unit tests
 * (CHIEFMATE_TEST) never tell the manager.
 * later: only kept on disk, for the next Chiefmate to start (the watchdog, when Chiefmate doesn't answer).
 * urgent: handed over at once, without waiting for the minute (an owner's merge that failed).
 * routine: it asks nothing of the owner now (see NEWS_CLASSES): quiet, or kept for the summary.
 * project: the project it is about; with the owner at work on it in a live session (liveWork), it goes now, whatever
 * its class, marked with that session ("live"), so the manager tells them at once and its answer reaches the session.
 */
export function reportEvent(kind, text, { config, later = false, urgent = false, ref = null, routine = false, project = null } = {}) {
  if (process.env.CHIEFMATE_SMOKE || process.env.CHIEFMATE_TEST || !NEWS_EVENTS.includes(kind)) return null;
  try {
    config ??= loadConfig();
    const settings = newsSettings(config);
    if (!OWNER_EVENTS.includes(kind) && (!settings.enabled || !settings.events.has(kind))) return null;
    // With the summaries off, what would wait for one goes at once, as a notice.
    const found = newsClass(kind, { routine, urgent });
    // With the owner at work on the event's project in a live session (liveWork), it goes now: they hear of it there.
    const live = project ? liveWork(project) : null;
    const cls = live || (found === 'summary' && !summaryTimes(config).length) ? 'now' : found;
    // ref: lets an owner's decision undone take its news back before the manager reads it (withdrawNews).
    const event = { kind, text: String(text ?? '').trim(), at: now(), class: cls, ...(ref ? { ref } : {}), ...(live ? { project, live } : {}) };
    const state = readState();
    if (state.away && HELD_WHILE_AWAY.includes(kind)) {
      saveState({ ...state, away: { ...state.away, held: foldOlder([...(state.away.held ?? []), event]) } });
      return event;
    }
    if (cls === 'summary') {
      keepForSummary([event]);
      return event;
    }
    const list = foldOlder([...readNews(), event]);
    writeJson(newsFile(), list);
    if (urgent && !later) flushNews().catch(error => console.error('News:', error.message));
    else if (!later) schedule(list);
    return event;
  } catch (error) {
    console.error('News:', error.message); // the news never gets in the way of what happened
    return null;
  }
}

/**
 * The events gathered and not handed to the manager yet (not the ones away mode holds): { count, due (ms, or null) },
 * and what waits for the next summary: { summary: { count, at (ms of its time, or null) } }.
 */
export function newsWaiting(config = loadConfig(), at = Date.now()) {
  const events = readNews();
  const s = readSummary();
  const times = summaryTimes(config);
  const count = s.events.length + s.notes.length;
  return { count: events.length, due: newsDue(events), summary: { count, at: count && times.length ? nextSlot(times, at) : null } };
}

/**
 * Takes the events gathered so far out of the news, for a message that goes now. only: which ones (the rest stay,
 * with their minute), such as the "now" ones that go with a message of the owner's.
 */
export function takeNews({ only = null } = {}) {
  const events = readNews();
  const taken = only ? events.filter(only) : events;
  const kept = only ? events.filter(e => !only(e)) : [];
  if (!kept.length) {
    clearTimeout(timer);
    timer = null;
    timerDue = null;
  }
  if (taken.length) writeJson(newsFile(), kept);
  return taken;
}

/** Hands the events gathered so far to the manager (as one message, or into its queue). Returns the queued item. */
export async function flushNews() {
  const events = takeNews();
  if (!events.length) return null;
  const { deliverNews } = await import('./manager.mjs'); // here, not at the top: manager.mjs imports runs.mjs
  return deliverNews(events);
}

/** Whether the news with this ref still waits, not handed to the manager yet (in its minute, for the summary or held while away). */
export function newsPending(ref) {
  if (!ref) return false;
  return readNews().some(e => e.ref === ref) || readSummary().events.some(e => e.ref === ref) || (readState().away?.held ?? []).some(e => e.ref === ref);
}

/** The refs of all the news still waiting, as newsPending tells of one: for many at once, each file read once. */
export function pendingNewsRefs(state = readState()) {
  return new Set([...readNews(), ...readSummary().events, ...(state.away?.held ?? [])].map(e => e.ref).filter(Boolean));
}

/** Takes back the news with this ref before the manager reads it. True when it was still waiting. */
export function withdrawNews(ref) {
  if (!ref) return false;
  const list = readNews();
  const kept = list.filter(e => e.ref !== ref);
  if (kept.length !== list.length) {
    writeJson(newsFile(), kept);
    return true;
  }
  const s = readSummary();
  if (s.events.some(e => e.ref === ref)) {
    writeSummary({ ...s, events: s.events.filter(e => e.ref !== ref) });
    return true;
  }
  const state = readState();
  const held = state.away?.held ?? [];
  if (!held.some(e => e.ref === ref)) return false;
  saveState({ ...state, away: { ...state.away, held: held.filter(e => e.ref !== ref) } });
  return true;
}

/**
 * At start, the news left when Chiefmate stopped: what is within an hour goes once its minute is up (such as "update
 * installed" right before the restart); older (Chiefmate was off for long) waits for the next summary instead of being
 * dropped, and so does what waited for a summary before the classes (an old "digest").
 */
export function restartNews(events, at = Date.now()) {
  const late = e => e.digest || eventClass(e) === 'summary' || at - Date.parse(e.at) >= 3600_000;
  return { keep: events.filter(e => !late(e)), summary: events.filter(late).map(({ digest, ...e }) => ({ ...e, class: 'summary' })) };
}

export function startNews() {
  const all = readNews();
  const { keep, summary } = restartNews(all);
  if (summary.length) keepForSummary(summary);
  if (keep.length !== all.length) writeJson(newsFile(), keep);
  if (keep.length) schedule(keep);
  startSummary();
}

// ---------- The summaries of the day ----------

/** The summaries' times by default: the morning and the late afternoon. */
export const SUMMARY_TIMES = ['08:00', '18:00'];
// The most a summary holds: the older events and notes are counted, not listed.
const MAX_SUMMARY_EVENTS = 50;
const MAX_NOTES = 30;

/** "08:00" as minutes of the day, or null when it is not a time. */
export const minutesOf = text => {
  const m = String(text ?? '').trim().match(/^(\d{1,2}):(\d{2})$/);
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/**
 * The times of the manager's summaries ("manager_summary_times"), as minutes of the day, in order: a list of "HH:MM"
 * (or one text, "08:00, 18:00"); SUMMARY_TIMES when unset or when none is a time; [] when false, "off" or an empty list
 * (then what waits for a summary goes at once, as a notice).
 */
export function summaryTimes(config = {}) {
  const v = config?.manager_summary_times;
  if (v === false || (Array.isArray(v) && !v.length) || String(v ?? '').trim().toLowerCase() === 'off') return [];
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : SUMMARY_TIMES;
  const found = [...new Set(list.map(minutesOf).filter(n => n != null))].sort((a, b) => a - b);
  return found.length ? found : SUMMARY_TIMES.map(minutesOf);
}

// The time (ms) of a summary on the day "offset" days from "at", at "minutes" past midnight, in local time.
function slotAt(at, offset, minutes) {
  const d = new Date(at);
  d.setDate(d.getDate() + offset);
  d.setHours(0, minutes, 0, 0);
  return d.getTime();
}

/** The latest summary time at or before "at" (ms), or null with none. */
export function lastSlot(times, at = Date.now()) {
  for (const offset of [0, -1]) for (const m of [...times].reverse()) if (slotAt(at, offset, m) <= at) return slotAt(at, offset, m);
  return null;
}

/** The next summary time after "at" (ms), or null with none. */
export function nextSlot(times, at = Date.now()) {
  for (const offset of [0, 1]) for (const m of times) if (slotAt(at, offset, m) > at) return slotAt(at, offset, m);
  return null;
}

/**
 * Whether a summary is due now: a time passed since the last one handled ("last", ISO), once, even when several passed
 * while the computer was off or asleep. Returns that time (ms) or null.
 */
export function summaryDue(times, last, at = Date.now()) {
  const slot = lastSlot(times, at);
  return slot != null && last && slot > Date.parse(last) ? slot : null;
}

// Kept on disk, so a restart loses nothing: { last (the last summary time handled), events, notes }.
const summaryFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'summary.json');
function readSummary() {
  const s = readJson(summaryFile(), null);
  const ok = s && typeof s === 'object' && !Array.isArray(s);
  return { last: ok && typeof s.last === 'string' ? s.last : null, events: ok && Array.isArray(s.events) ? s.events : [], notes: ok && Array.isArray(s.notes) ? s.notes : [], olderNotes: ok ? Number(s.olderNotes) || 0 : 0 };
}
const writeSummary = s => writeJson(summaryFile(), s);

/** Keeps events for the next summary. */
export function keepForSummary(events) {
  if (!events.length) return;
  const s = readSummary();
  writeSummary({ ...s, last: s.last ?? now(), events: foldOlder([...s.events, ...events.map(e => ({ ...e, class: 'summary' }))], MAX_SUMMARY_EVENTS) });
}

/**
 * Keeps, for the next summary, what the manager did quietly (src/manager.mjs): the events it acted on ({ kind, text })
 * and its answer, kept out of the conversation (null when it answered in the conversation, with the owner's message).
 */
export function noteQuiet(events, answer = null, at = now()) {
  if (!events.length && !answer) return;
  const s = readSummary();
  const note = { at, events: events.map(e => ({ kind: e.kind, text: clip(String(e.text ?? ''), 200) })), ...(answer ? { answer: clip(String(answer), 600) } : {}) };
  const notes = [...s.notes, note];
  const over = Math.max(0, notes.length - MAX_NOTES);
  writeSummary({ ...s, last: s.last ?? now(), notes: notes.slice(over), olderNotes: s.olderNotes + over });
}

/** Takes what waits for the summary out of its file: { events, notes, olderNotes }; marks "at" as the last time handled. */
export function takeSummary(at = Date.now()) {
  const s = readSummary();
  writeSummary({ last: new Date(at).toISOString(), events: [], notes: [], olderNotes: 0 });
  return s;
}

/** The manager's lines for what it did quietly, or '' with none. */
export function notesText(notes, olderNotes = 0) {
  if (!notes.length && !olderNotes) return '';
  const line = n => `- [${formatDateTime(n.at)}] ${n.events.map(e => `${e.kind}: ${e.text}`).join('; ') || 'a message'}${n.answer ? `\n  What you did: ${n.answer}` : ' (handled in a message of the conversation)'}`;
  return `What you did quietly, your answers kept out of the conversation, oldest first:\n${notes.map(line).join('\n')}${olderNotes ? `\n- ${olderNotes} earlier note(s) left out for room.` : ''}`;
}

/** The summary's event: what waited for it, as one text for the manager. */
export function summaryEvent({ events, notes, olderNotes }, { since = null, at = Date.now(), check = '' } = {}) {
  const lines = events.map(e => `- [${formatDateTime(e.at)}] ${e.kind}: ${clip(String(e.text ?? ''), 400)}`);
  const parts = [
    `The summary is due${since ? ` (since ${formatDateTime(since)})` : ''}: ${events.length ? `${events.length} event(s) that waited for it` : 'no events'} and ${notes.length + olderNotes} note(s) of what you did quietly.`,
    lines.length ? `The events, oldest first:\n${lines.join('\n')}` : '',
    notesText(notes, olderNotes),
    check,
  ];
  return { kind: 'summary', text: parts.filter(Boolean).join('\n\n'), at: new Date(at).toISOString(), class: 'now' };
}

/**
 * The summary, at its time: what waited goes to the manager as one "summary" event, which it turns into one message.
 * Nothing waiting, no summary (the time is marked handled). In away mode it waits: "back" takes it.
 */
export async function flushSummary({ at = Date.now(), check = '' } = {}) {
  const s = readSummary();
  if (!s.events.length && !s.notes.length && !check) {
    writeSummary({ ...s, last: new Date(at).toISOString() });
    return null;
  }
  takeSummary(at);
  const event = summaryEvent(s, { since: s.last, at, check });
  const { deliverNews } = await import('./manager.mjs'); // here, not at the top: manager.mjs imports runs.mjs
  return deliverNews([event]);
}

/** Looks whether a summary is due (each minute, and at start): its time passed since the last one, the owner not away. */
export async function checkSummary(config = loadConfig(), at = Date.now()) {
  const s = readSummary();
  const times = summaryTimes(config);
  // Turned off with something waiting: it goes now, once.
  if (!times.length) return s.events.length || s.notes.length ? flushSummary({ at }) : null;
  if (!s.last) {
    writeSummary({ ...s, last: new Date(at).toISOString() });
    return null;
  }
  const slot = summaryDue(times, s.last, at);
  if (slot == null || readState().away) return null;
  return flushSummary({ at, check: await morningCheck(config, times, slot, at) });
}

/**
 * The daily check (src/dailycheck.mjs) goes with the day's first summary ("manager_daily_check": false turns it off).
 * '' at the other times, or when it fails: the summary never waits for it.
 */
export async function morningCheck(config, times, slot, at = Date.now()) {
  if (config?.manager_daily_check === false || !times.length || new Date(slot).getHours() * 60 + new Date(slot).getMinutes() !== times[0]) return '';
  try {
    return await (await import('./dailycheck.mjs')).dailyCheck(config, at);
  } catch (error) {
    console.error('Daily check:', error.message);
    return '';
  }
}

/** The manager's reminders whose time came (src/reminders.mjs), each told once as a "reminder" event. */
export function checkReminders(config = loadConfig(), at = Date.now()) {
  try {
    const due = takeDueReminders(at);
    for (const r of due) reportEvent('reminder', reminderNews(r), { config, routine: !!r.quiet, ref: `reminder:${r.id}` });
    return due;
  } catch (error) {
    console.error('Reminders:', error.message);
    return [];
  }
}

let summaryTimer = null;
// Checked every minute rather than set for its time: a computer asleep or a time changed in the settings is caught.
function startSummary() {
  if (summaryTimer || process.env.CHIEFMATE_SMOKE || process.env.CHIEFMATE_TEST) return;
  const check = () => {
    checkReminders();
    return checkSummary().catch(error => console.error('Summary:', error.message));
  };
  check();
  summaryTimer = setInterval(check, 60_000);
  summaryTimer.unref?.();
}

// ---------- Away mode ----------

/** Who turned away mode on, besides the owner's own button: energy saving, or the manager on the owner's words. */
export const AWAY_BY = ['energy', 'manager'];
/** Away mode turned on by energy saving ends when the app is used again, but not in its first minute. */
export const BACK_ON_USE_AFTER_MS = 60_000;

/**
 * The away mode, for the app and the manager: { since, held, by } (held: the events waiting for the owner; by: "energy"
 * when energy saving turned it on, "manager" when the manager did on the owner's words), or null.
 */
export function awayInfo(state = readState()) {
  if (!state.away) return null;
  return { since: state.away.since, held: state.away.held?.length ?? 0, ...(AWAY_BY.includes(state.away.by) ? { by: state.away.by } : {}) };
}

const events = n => (n === 1 ? '1 event' : `${n} events`);

/** The manager's line while the owner is away, or null. */
export function awayLine(owner = 'the owner', away = awayInfo()) {
  if (!away) return null;
  const how = away.by === 'energy' ? ` It came on with energy saving: it ends when ${owner} uses the app again or turns energy saving off.`
    : away.by === 'manager' ? ` You turned it on, on ${owner}'s words: it ends when ${owner} clicks the app's button or tells you they are back.` : '';
  return `Away mode: ${owner} has been away since ${formatDateTime(away.since)}.${how} The work goes on alone; the news that only informs waits for your summary when ${owner} is back (${events(away.held)} so far), and so does the summary of the day. Do your own part (the triage, the autopilot) and ask ${owner} nothing in the conversation: what depends on them waits as a card in "${t('Needs you')}". If ${owner} writes to you meanwhile, answer as usual. "node src/cli.mjs away off" when ${owner} tells you they are back.`;
}

/**
 * What still waits for the owner, for the summary when they are back: the open calls of the runs not ended (each run
 * parked or still waiting). One line, or '' when nothing waits.
 */
export function waitingLine(runs = listRuns()) {
  const calls = runs.filter(r => !runEnded(r)).flatMap(r => (r.requests ?? []).filter(q => q.status === 'open').map(q => ({ r, q })));
  if (!calls.length) return '';
  const how = (r, q) => (r.parked?.request === q.id && r.status === 'paused' ? 'parked: it resumes first once answered'
    : q.deferred ? 'left for later by the owner; the step went on' : !q.wait || q.waitEnded ? 'the step went on; the request stays open' : 'still waiting');
  const list = calls.map(({ r, q }) => `run ${r.id} "${r.title}" (project ${r.project}, ${how(r, q)}): ${clip(q.what, 500)}`);
  return ` Crew calls still waiting for the owner (${calls.length}), all in "${t('Needs you')}": ${list.join('; ')}. Don't list them in the summary: say how many wait there, in one line.`;
}

/**
 * Turns the away mode on or off and tells the manager: within a minute when turning it on (the window of an Undo), at
 * once when turning it off. Turning it off hands the manager the events held meanwhile, with "back", for its summary.
 * by: who turns it on ("owner", the app's button or the owner's terminal; "energy", energy saving turned on; "manager",
 * on the owner's words, said), and who (who turned energy saving on: "app", "cli", "manager", "remote:<login>"). why,
 * turning it off: "use" (the app used again), "energy" (energy saving turned off), "manager" (the owner told it they are
 * back), or none (the button). Returns awayInfo().
 */
export function setAway(on, config = loadConfig(), { by = 'owner', who = null, why = null, said = null } = {}) {
  const state = readState();
  if (!!on === !!state.away) return awayInfo(state);
  const owner = config.owner || 'the owner';
  if (on) {
    const since = now();
    saveState({ ...state, away: { since, held: [], ...(AWAY_BY.includes(by) ? { by } : {}), ...(by === 'manager' && said ? { said } : {}) } });
    const text = by === 'energy'
      ? `Energy saving was turned on ${who === 'manager' ? `by you, on ${owner}'s words` : `by ${owner}${String(who ?? '').startsWith('remote:') ? ' from another device' : ''}`}, and away mode with it: ${owner} is away until they use the app again or turn energy saving off.`
      : by === 'manager' ? `You turned on away mode on ${owner}'s words ("${clip(String(said ?? ''), 300)}"): ${owner} is away until they click the app's button or tell you they are back.`
        : `${owner} turned on away mode in the app.`;
    // gathered for a minute (not flushed at once): an Undo right after takes it back before the manager reads it
    reportEvent('away', text, { config, ref: awayRef(since) });
    return awayInfo(readState());
  } else {
    const { away, ...rest } = state;
    saveState(rest);
    // What waited for a summary meanwhile goes with "back": one summary, not two.
    const kept = process.env.CHIEFMATE_SMOKE ? { events: [], notes: [], olderNotes: 0 } : takeSummary();
    const held = [...(away.held ?? []), ...kept.events].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    // The held events go first, then "back", all in one message: the summary.
    if (held.length && !process.env.CHIEFMATE_SMOKE) writeJson(newsFile(), foldOlder([...readNews(), ...held]));
    const gone = formatDuration(Date.now() - Date.parse(away.since));
    const how = { use: ` (they used the app again)`, energy: ' (they turned energy saving off)', manager: ' (you turned it off on their word)' }[why] ?? '';
    const quietly = notesText(kept.notes, kept.olderNotes);
    reportEvent('back', `${owner} is back: away mode off${how}, after ${gone} away (since ${formatDateTime(away.since)}), ${events(held.length)} held meanwhile.${waitingLine()}${quietly ? `\n\n${quietly}` : ''}`, { config });
  }
  // The smoke test's server never wakes the manager.
  if (!process.env.CHIEFMATE_SMOKE) flushNews().catch(error => console.error('News:', error.message));
  return awayInfo(readState());
}

const awayRef = since => `away:${since}`;

/**
 * The owner used the app again (a press or a key after a while without any, ui/app.js): away mode turned on by energy
 * saving ends ("back"), once its first minute is over. The button's own away waits for its click.
 * Returns { away (awayInfo()), back (whether it ended now) }.
 */
export function backOnUse(config = loadConfig(), at = Date.now()) {
  const away = readState().away;
  if (!away || away.by !== 'energy' || at - Date.parse(away.since) < BACK_ON_USE_AFTER_MS) return { away: awayInfo(), back: false };
  return { away: setAway(false, config, { why: 'use' }), back: true };
}

/**
 * The manager's switch ("node src/cli.mjs away on|off"): off freely, when the owner tells it they are back; on only with
 * the owner's own words (ownerSaid) found in their messages of the last day (ownerWordsFound), since in away mode the
 * manager's restart of the computer skips the owner's card. Its away waits for the owner like the button's (not ended
 * by using the app). Returns awayInfo().
 */
export function awayByManager(on, config = loadConfig(), { ownerSaid = null, conversation } = {}) {
  if (!on) return setAway(false, config, { why: 'manager' });
  const said = clip(String(ownerSaid ?? '').trim(), 500);
  if (!said) throw new Error(t("Give the owner's own words with --owner-said."));
  if (!ownerWordsFound(said, conversation)) throw new Error(notOwnerWords());
  return setAway(true, config, { by: 'manager', said });
}

/**
 * The app's Undo of the away button (src/modeundo.mjs): "before" is the away state before the click (null: here).
 * Undoing "away" takes its news back when the manager has not read it yet; undoing "I'm back" turns away mode on again
 * since the same time (the notices already handed over for the summary are not held again).
 */
export function restoreAway(before, config = loadConfig()) {
  const state = readState();
  const owner = config.owner || 'the owner';
  if (before) {
    saveState({ ...state, away: { ...before, held: [] } });
    reportEvent('owner_decided', `${owner} undid "I'm back" in the app a moment later: away mode is on again, since ${formatDateTime(before.since)}. Keep what is not urgent for when they are really back.`, { config });
  } else {
    const { away, ...rest } = state;
    saveState(rest);
    if (away && !withdrawNews(awayRef(away.since))) reportEvent('owner_decided', `${owner} undid away mode in the app a moment after turning it on: they are here, no summary needed.`, { config });
  }
  return awayInfo(readState());
}
