// The manager's news: when something the owner should know happens (a run ends, fails or pauses, a pull request
// waits for approval or the owner merges a run's work from the app (or the merge fails), a step needs the owner, an update is installed or
// blocked, a memory or usage alert, a live session ends, the crew proposes items for the planning board, the autopilot
// finds a project's queue empty or sends its daily report, the watchdog finds Chiefmate stuck, the owner decides a card
// in the app, the agent in charge of a project sends a request from its talk with the owner, an agent reports a defect of Chiefmate
// (src/defects.mjs), the session would renew with much of it unused (src/spending.mjs), a window reset of claude.ai
// (src/windowreset.mjs)), Chiefmate tells the manager in a short system message, and
// the manager writes the owner a notice in the conversation (and triages the proposals). Events close together (within
// WINDOW_MS) go as one message, and the routine ones wait for a digest (ROUTINE_EVENTS); while the manager answers,
// they wait in the conversation's queue. The setting
// "manager_updates" turns this off or picks the events.
//
// Away mode: the owner tells the manager from the app that they are away ("away"), or turns on energy saving
// (src/energy.mjs), which turns it on too. Turning it on is the owner's alone: in away mode the manager's restart of the
// computer skips the owner's card (src/server.mjs), so the manager only turns it off ("back"). The work goes on
// alone; the events that only inform (HELD_WHILE_AWAY) wait in data/state.json ("away") and go together when the owner
// is back ("back"), for the manager's summary. The others still wake the manager, which does its own part and asks
// nothing that can wait. The Windows notifications that aren't urgent wait too (src/notify.mjs). The owner's own button
// ends it only with its click; turned on by energy saving, it also ends when the owner uses the app again (backOnUse)
// or turns energy saving off.
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { formatDateTime, formatDuration, t } from './i18n.mjs';
import { ownerWordsFound } from './needs.mjs';
import { listRuns, readState, runEnded, saveState } from './store.mjs';
import { DATA, clip, ensureDir, now, readJson, writeJson } from './util.mjs';

/** The events Chiefmate tells the manager about, by name (as in "manager_updates"). */
export const NEWS_EVENTS = [
  'run_finished', 'run_failed', 'run_paused', 'pr_ready', 'merged', 'merge_failed', 'needs_you',
  'update_installed', 'update_blocked', 'memory_alert', 'usage_alert', 'session_ended', 'plan_proposed',
  'idle', 'autopilot_report', 'watchdog', 'away', 'back', 'owner_decided', 'push_allowed', 'cleanup_allowed', 'owner_request',
  'power', 'owner_working', 'defect', 'focus', 'run_parked', 'quarantine', 'session_spare',
  'conflict', 'question_closed', 'lead_forward', 'window_reset', 'account_identity', 'login_ending', 'account_signin', 'account_twins',
];

// The owner's own switches (away mode, the power modes of src/power.mjs, the focus of src/steer.mjs), a push or a
// cleanup the owner allowed (for a short time), the owner's "Work now" sessions (src/worknow.mjs), the session put in "Spend all" for the owner or offered to them (src/spending.mjs), a window
// reset of claude.ai used, refused or waiting for the owner (src/windowreset.mjs) and a Claude account's folder showing
// another identity, the same as another account's or no one signed in (src/identity.mjs, which holds its crew until the
// manager confirms it), the result of an assisted sign-in (src/signin.mjs) and two accounts showing identical usage
// readings (the identity check's second net): always told to the manager, whatever "manager_updates" says.
const OWNER_EVENTS = ['away', 'back', 'push_allowed', 'cleanup_allowed', 'power', 'owner_working', 'focus', 'session_spare', 'window_reset', 'account_identity', 'account_signin', 'account_twins'];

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
 * Routine news that asks nothing of the manager now: always these kinds, and the ones whose reporter says so (a run
 * ended with nothing pending, a pull request its team lead reviewed at level 1, a low-priority proposal). They wait
 * for a digest every "manager_digest_minutes" (DIGEST_MINUTES; 0 or "off": at once, as the rest), or go earlier with
 * an event that can't wait or a message of the owner's.
 */
export const ROUTINE_EVENTS = ['update_installed', 'session_ended', 'merged'];
export const DIGEST_MINUTES = 30;
export const isRoutine = (kind, routine = false) => ROUTINE_EVENTS.includes(kind) || routine === true;

/** How long routine news waits for its digest, in ms (5 to 240 minutes), or 0 when it goes at once. */
export function digestMs(config = {}) {
  const v = config?.manager_digest_minutes;
  if (v === 0 || v === false || String(v).trim().toLowerCase() === 'off') return 0;
  const n = Number(v);
  return (v != null && v !== '' && Number.isFinite(n) ? Math.min(240, Math.max(5, n)) : DIGEST_MINUTES) * 60_000;
}

/** When the gathered news goes (ms): a minute after the first event that can't wait, or the digest's time after the first routine one. */
export function newsDue(events, digest) {
  const due = events.map(e => Date.parse(e.at) + (e.digest ? digest : WINDOW_MS));
  return due.length ? Math.min(...due) : null;
}

const MAX_EVENTS = 30;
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
function schedule(events, config) {
  const due = newsDue(events, digestMs(config ?? loadConfig()));
  if (due == null || (timer && timerDue <= due)) return;
  clearTimeout(timer);
  timerDue = due;
  timer = setTimeout(() => flushNews().catch(error => console.error('News:', error.message)), Math.max(0, due - Date.now()));
  timer.unref?.();
}

/**
 * Records an event for the manager. "text" describes it for the manager, in English, with the run or session it is
 * about. Returns the event, or null when the settings leave it out. The smoke test's server and the unit tests
 * (CHIEFMATE_TEST) never tell the manager.
 * later: only kept on disk, for the next Chiefmate to start (the watchdog, when Chiefmate doesn't answer).
 * urgent: handed over at once, without waiting for the minute (an owner's merge that failed).
 * routine: it asks nothing now, so it waits for the digest (see ROUTINE_EVENTS).
 */
export function reportEvent(kind, text, { config, later = false, urgent = false, ref = null, routine = false } = {}) {
  if (process.env.CHIEFMATE_SMOKE || process.env.CHIEFMATE_TEST || !NEWS_EVENTS.includes(kind)) return null;
  try {
    config ??= loadConfig();
    const settings = newsSettings(config);
    if (!OWNER_EVENTS.includes(kind) && (!settings.enabled || !settings.events.has(kind))) return null;
    // ref: lets an owner's decision undone take its news back before the manager reads it (withdrawNews).
    const digest = !urgent && isRoutine(kind, routine) && digestMs(config) > 0;
    const event = { kind, text: String(text ?? '').trim(), at: now(), ...(ref ? { ref } : {}), ...(digest ? { digest: true } : {}) };
    const state = readState();
    if (state.away && HELD_WHILE_AWAY.includes(kind)) {
      saveState({ ...state, away: { ...state.away, held: [...(state.away.held ?? []), event].slice(-MAX_EVENTS) } });
      return event;
    }
    const list = readNews();
    list.push(event);
    writeJson(newsFile(), list.slice(-MAX_EVENTS));
    if (urgent && !later) flushNews().catch(error => console.error('News:', error.message));
    else if (!later) schedule(list.slice(-MAX_EVENTS), config);
    return event;
  } catch (error) {
    console.error('News:', error.message); // the news never gets in the way of what happened
    return null;
  }
}

/** The events gathered and not handed to the manager yet (not the ones away mode holds): { count, due (ms, or null) }. */
export function newsWaiting(config = loadConfig()) {
  const events = readNews();
  return { count: events.length, due: newsDue(events, digestMs(config)) };
}

/** Takes the events gathered so far out of the news (the digest's too), for a message that goes now. */
export function takeNews() {
  clearTimeout(timer);
  timer = null;
  timerDue = null;
  const events = readNews();
  if (events.length) writeJson(newsFile(), []);
  return events;
}

/** Hands the events gathered so far to the manager (as one message, or into its queue). Returns the queued item. */
export async function flushNews() {
  const events = takeNews();
  if (!events.length) return null;
  const { deliverNews } = await import('./manager.mjs'); // here, not at the top: manager.mjs imports runs.mjs
  return deliverNews(events);
}

/** Whether the news with this ref still waits, not handed to the manager yet (in its minute or held while away). */
export function newsPending(ref) {
  if (!ref) return false;
  return readNews().some(e => e.ref === ref) || (readState().away?.held ?? []).some(e => e.ref === ref);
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
  const state = readState();
  const held = state.away?.held ?? [];
  if (!held.some(e => e.ref === ref)) return false;
  saveState({ ...state, away: { ...state.away, held: held.filter(e => e.ref !== ref) } });
  return true;
}

/** At start: the news left when Chiefmate stopped (such as "update installed") goes once its minute is up. */
export function startNews() {
  // Older than an hour past its time (Chiefmate was off for long): no longer news.
  const all = readNews();
  const digest = digestMs(loadConfig());
  const events = all.filter(e => Date.now() - Date.parse(e.at) < 3600_000 + (e.digest ? digest : 0));
  if (events.length !== all.length) writeJson(newsFile(), events);
  if (events.length) schedule(events);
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
  return `Away mode: ${owner} has been away since ${formatDateTime(away.since)}.${how} The work goes on alone; the news that only informs waits for your summary when ${owner} is back (${events(away.held)} so far). Do your own part (the triage, the autopilot) and ask ${owner} nothing in the conversation: what depends on them waits as a card in "${t('Needs you')}". If ${owner} writes to you meanwhile, answer as usual. "node src/cli.mjs away off" when ${owner} tells you they are back.`;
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
    const held = away.held ?? [];
    // The held events go first, then "back", all in one message: the summary.
    if (held.length && !process.env.CHIEFMATE_SMOKE) writeJson(newsFile(), [...readNews(), ...held].slice(-MAX_EVENTS));
    const gone = formatDuration(Date.now() - Date.parse(away.since));
    const how = { use: ` (they used the app again)`, energy: ' (they turned energy saving off)', manager: ' (you turned it off on their word)' }[why] ?? '';
    reportEvent('back', `${owner} is back: away mode off${how}, after ${gone} away (since ${formatDateTime(away.since)}), ${events(held.length)} held meanwhile.${waitingLine()}`, { config });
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
 * The manager's switch ("node src/cli.mjs away on|off"): off freely, when the owner tells it they are back; on only
 * while it answers the owner and with the owner's own words (ownerSaid) found in their messages to it of the last day,
 * since in away mode the manager's restart of the computer skips the owner's card. Its away waits for the owner like
 * the button's (not ended by using the app). Returns awayInfo().
 */
export function awayByManager(on, config = loadConfig(), { ownerSaid = null, conversation = [], answering = false } = {}) {
  if (!on) return setAway(false, config, { why: 'manager' });
  if (!answering) throw new Error(t("Only the manager, while it answers the owner, turns away mode on, on the owner's word."));
  const said = clip(String(ownerSaid ?? '').trim(), 500);
  if (!said) throw new Error(t("Give the owner's own words with --owner-said."));
  if (!ownerWordsFound(said, conversation)) throw new Error(t("These words are not in the owner's messages to you of the last day: quote them as the owner wrote them."));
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
