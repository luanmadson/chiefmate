// Energy saving ("energy" in the settings, off by default, the owner's to turn on): when nothing is going on and the
// next work is more than an hour away, the computer sleeps, with a Windows alarm five minutes before that work.
// At most once a night, when that alarm wakes it and no one used it, Windows restarts (src/power.mjs). With hours set, it
// naps only inside them, and the alarm is never later than their end. Turning it on turns on away mode too
// (src/news.mjs): the owner is out; the owner turning it off, or using the app again, brings them back.
// The decision (decide) is pure: facts (src/energyfacts.mjs), settings and the time in, what to do out. What touches
// Windows (src/winpower.mjs) comes as hooks given at the start; without them (the smoke test) nothing is ever done.
import { inQuietHours, parseQuietHours, quietHoursEnd } from './autopilot.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { ownerWordsFound } from './needs.mjs';
import { reportEvent, setAway } from './news.mjs';
import { notify } from './notify.mjs';
import { beat, bootTime, cancelStop, held, holdForNap, powerInfo, powerLog, stopSystem } from './power.mjs';
import { readState, saveState } from './store.mjs';
import { clip, now } from './util.mjs';

const MINUTE = 60_000;
/** The next work must be farther than this for a nap. */
export const NAP_MIN = 60;
/** How long before the next work the alarm rings. */
export const WAKE_BEFORE = 5;
/** The longest nap, with no known next work. */
export const MAX_NAP_HOURS = 12;
/** The minutes of quiet after the last work, of no keyboard or mouse, of no use from another device, of no window at work. */
export const QUIET_MIN = 10;
export const INPUT_MIN = 10;
export const REMOTE_MIN = 15;
export const WINDOW_MIN = 30;
/** After a nap the owner canceled, and after one that failed, it waits this long. */
export const CANCELED_MIN = 60;
export const FAILED_MIN = 30;
/**
 * After this many naps in a row that failed, or that ended by themselves (no alarm, no one at the computer) in less than
 * CUT_MIN, it waits CUT_HOURS: something wakes the computer, and each try costs the owner a notice.
 */
export const MAX_CUT = 3;
export const CUT_MIN = 30;
export const CUT_HOURS = 12;
/** The seconds of warning before the computer sleeps, and of wait after it wakes (the network). */
export const COUNTDOWN_S = 60;
export const AWAKE_S = 60;
/** The night for the restart, without hours set. */
export const NIGHT = '22:00-08:00';
/** Chiefmate back this long after the computer's start means Windows did not sign in alone. */
export const BACK_MIN = 15;
const TICK_MS = 30_000;
// A wake is the alarm's own from a little before its time to this long after; the hours' end counts as inside them.
const ALARM_EARLY_MS = 30_000;
const ALARM_LATE_MS = 5 * MINUTE;
const NIGHT_GRACE_MS = 10 * MINUTE;
// A reading of Windows that did not allow the nap (other than by the keyboard or the mouse) is read again after this.
const REREAD_MS = 5 * MINUTE;
// The clock jumping by more than this between two looks means the computer slept; no jump within the limit means it did not.
const GAP_MS = 15_000;
const SLEEP_TRY_MS = 2 * MINUTE;
const MAX_CHANGES = 50;

// ---------- The settings ----------

/** { enabled (false), hours (parseQuietHours, or null: any time), restart (true) }. */
export function energySettings(config = engine.config()) {
  const e = config.energy ?? {};
  return { enabled: e.enabled === true, hours: parseQuietHours(e.hours), restart: e.restart !== false };
}

/**
 * Changes the settings: any of { enabled, hours ("23:00-07:00"; "" or "off": any time), restart }. Saved at once and read
 * again on every check. Each change is kept with who made it and when ("energy.changes" in data/state.json). Turned on, it
 * turns on away mode too; turned off by the owner (not by the manager: the owner is still out), it ends away mode ("back").
 * dryRun: only validated. Returns the new "energy".
 */
export function changeEnergy(body, { config = engine.config(), dryRun = false, by = 'owner', save = engine.save } = {}) {
  const before = config.energy ?? {};
  const changes = { ...before };
  for (const key of ['enabled', 'restart']) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== 'boolean') throw new Error(t('Energy saving and its restart are on or off.'));
    changes[key] = body[key];
  }
  if (body.hours !== undefined) {
    const hours = String(body.hours ?? '').trim();
    if (hours && hours !== 'off' && !parseQuietHours(hours)) throw new Error(t('Hours as HH:MM-HH:MM, such as 23:00-07:00, or off.'));
    changes.hours = hours === 'off' ? '' : hours;
  }
  if (JSON.stringify(changes) === JSON.stringify(before)) return before;
  config.energy = changes;
  if (dryRun) return changes;
  save(config);
  const diff = Object.fromEntries([...new Set([...Object.keys(before), ...Object.keys(changes)])]
    .filter(k => JSON.stringify(before[k]) !== JSON.stringify(changes[k])).map(k => [k, [before[k] ?? null, changes[k] ?? null]]));
  const turnedOn = changes.enabled === true && before.enabled !== true;
  const turnedOff = changes.enabled !== true && before.enabled === true;
  keep({ changes: [...(kept().changes ?? []), { at: now(), by: clip(String(by), 120), changes: diff }].slice(-MAX_CHANGES), ...(turnedOn ? { canceledAt: null, failedAt: null, cut: 0, cutUntil: null } : {}) });
  if (turnedOn) engine.busyAt = engine.clock();
  if (turnedOn) setAway(true, config, { by: 'energy', who: by });
  else if (turnedOff && by !== 'manager') setAway(false, config, { why: 'energy' });
  soon();
  return changes;
}

/**
 * The manager's change: turning it off is free; anything else only on the owner's own words (ownerSaid), found in their
 * messages to it of the last day, while it answers. Returns the new "energy".
 */
export function changeByManager(body, { conversation = [], answering = false, ...options } = {}) {
  const { enabled, hours, restart } = body;
  if (!(enabled === false && hours === undefined && restart === undefined)) {
    if (!answering) throw new Error(t("Only the manager, while it answers the owner, changes energy saving on the owner's word."));
    const said = clip(String(body.ownerSaid ?? '').trim(), 500);
    if (!said) throw new Error(t("Give the owner's own words with --owner-said."));
    if (!ownerWordsFound(said, conversation)) throw new Error(t("These words are not in the owner's messages to you of the last day: quote them as the owner wrote them."));
  }
  return changeEnergy({ enabled, hours, restart }, { ...options, by: 'manager' });
}

// What data/state.json keeps ("energy"): changes, sleeping, last, alarm, canceledAt, failedAt, cut (naps in a row that
// failed or were cut short), cutUntil, told (the night of the last news of each kind), restartNight, checkedRestart.
const kept = () => readState().energy ?? {};
function keep(patch) {
  const state = readState();
  saveState({ ...state, energy: { ...state.energy, ...patch } });
}

// ---------- The decision ----------

/** The night a time belongs to, counted noon to noon ("2026-3-1" is the one that begins on that day). */
export function nightOf(at) {
  const d = new Date(at);
  d.setHours(d.getHours() - 12);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/** Whether a time is in the night for the restart: inside the hours (their end included), else NIGHT. */
export function inNight(hours, at) {
  const night = hours ?? parseQuietHours(NIGHT);
  return inQuietHours(night, new Date(at)) || inQuietHours(night, new Date(at - NIGHT_GRACE_MS));
}

/**
 * Why Windows does not let the computer sleep and wake by itself: [{ id, text, fix }], none when it does. win: a reading
 * (readWindows in src/winpower.mjs); null or undefined: not read yet.
 */
export function windowsProblems(win) {
  if (!win) return [];
  if (win.error) return [{ id: 'unreadable', text: t('Chiefmate could not read the Windows energy settings.'), fix: t('Try again in a few minutes. If it goes on, restart Chiefmate.') }];
  const problems = [];
  if (win.sleep !== true) problems.push({ id: 'no_sleep', text: t('This computer has no sleep mode available.'), fix: t('Turn sleep on in the computer\'s BIOS settings, if it has that option.') });
  if (win.wakeTimers !== 1) {
    problems.push({
      id: 'wake_timers',
      text: win.wakeTimers === 2 ? t('Windows only lets important alarms wake the computer, and Chiefmate\'s is not one of them.') : t('Windows does not let alarms wake the computer.'),
      fix: t('In Windows: Control Panel, Power Options, Change plan settings, Change advanced power settings, Sleep, Allow wake timers: Enable.'),
    });
  }
  if (win.unattendedSleep !== 0) {
    problems.push({
      id: 'unattended_sleep',
      text: t('Windows puts the computer back to sleep a few minutes after an alarm, in the middle of the work.'),
      fix: t('In a terminal opened as administrator, run: powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP UNATTENDSLEEP 0 (on a laptop, also with /setdcvalueindex), then powercfg /setactive SCHEME_CURRENT.'),
    });
  }
  return problems;
}

/** Why the nightly restart is not possible in this computer, or null. */
export const restartProblem = win => (win && !win.error && win.autoSignIn !== true
  ? t('Windows does not sign in by itself after a restart, so Chiefmate would not come back until you typed the password.') : null);

// The blockers that are work going on (the minutes of quiet count from their end), and the ones that stop the restart.
const ACTIVITY = ['run', 'mission', 'turn', 'manager', 'news', 'update', 'power', 'approved', 'owner_waits', 'sign_in'];
const NO_RESTART = ['run_going', 'turn', 'window', 'manager_answers', 'update', 'power', 'owner_waits', 'sign_in', 'remote'];

/**
 * What energy saving does now. facts: from gatherFacts (src/energyfacts.mjs), with what the engine knows (busyAt,
 * remoteAt, canceledAt, failedAt, cutUntil, restartNight) and win, the reading of Windows (undefined: not read, as it is only read
 * once nothing else blocks; then readWindows comes true). settings: energySettings (slack: ms by which the hour may have
 * shortened since the countdown began). Returns { action ("nap" or "wait"), blockers ([{ id, text, until }], any one
 * means wait), next ({ at, what }, or null), napAt (when it would sleep, as known now, or null), wakeAt (that nap's
 * alarm), restart (whether it would restart then), restartWhy (why not), readWindows }. Times in ms.
 */
export function decide(facts, settings, at = Date.now()) {
  const work = [...(facts.work ?? [])].sort((a, b) => a.at - b.at);
  const next = work[0] ?? null;
  const blockers = [];
  const add = (id, text, until = null) => blockers.push({ id, text, until });
  const recent = (time, minutes) => (time != null && at - time < minutes * MINUTE ? time + minutes * MINUTE : null);
  const result = extra => {
    const napAt = extra.action === 'nap' ? at : foreseen(blockers, next, settings, at);
    const wakeAt = napAt == null ? null : alarmTime(next, settings, napAt);
    const [restart, restartWhy] = wakeAt == null ? [false, null] : restartThen(facts, settings, wakeAt);
    return { blockers, next, napAt, wakeAt, restart, restartWhy, readWindows: false, ...extra };
  };
  if (!settings.enabled) {
    add('off', t('Energy saving is off.'));
    return { action: 'wait', blockers, next, napAt: null, wakeAt: null, restart: false, restartWhy: null, readWindows: false };
  }
  if (settings.hours && !inQuietHours(settings.hours, new Date(at))) add('hours', t('It is outside the hours you chose ({hours}).', { hours: settings.hours.text }), hoursStart(settings.hours, at));
  if (facts.power && facts.power !== 'on') add('power', facts.power === 'standby' ? t('Chiefmate is on standby.') : t('Chiefmate is stopping.'));
  if (facts.updating) add('update', t('An update of Chiefmate is being installed.'));
  else if (facts.updateWaiting) add('update', t('An update of Chiefmate is about to be installed.'));
  if (facts.running || facts.starting) add('run', t('The crew is working.'));
  else if (facts.startable) add('run', t('A run is about to start.'));
  if (facts.overdue) add('mission', t('A mission is about to start.'));
  if (facts.approved) add('approved', t('An approved item of the board is about to start.'));
  if (facts.turns) add('turn', t('A live session is answering.'));
  const worked = (facts.windows ?? []).filter(w => recent(w.worked, WINDOW_MIN));
  if (worked.length) add('window', t('A session in a window worked in the last {minutes} minutes: {name}.', { minutes: WINDOW_MIN, name: worked[0].name }), Math.max(...worked.map(w => w.worked)) + WINDOW_MIN * MINUTE);
  if (facts.answering) add('manager', t('The manager is answering.'));
  else if (facts.messages) add('manager', t('A message waits for the manager.'));
  if (facts.news) add('news', t('News wait to be handed to the manager.'));
  if (facts.ownerWaits) add('owner_waits', t('A step waits for you.'));
  if (facts.signIn) add('sign_in', t('A sign-in is going on.'));
  const remote = recent(facts.remoteAt, REMOTE_MIN);
  if (remote) add('remote', t('The app was used from another device in the last {minutes} minutes.', { minutes: REMOTE_MIN }), remote);
  const quiet = recent(facts.busyAt, QUIET_MIN);
  if (quiet && !blockers.some(b => ACTIVITY.includes(b.id))) add('quiet', t('The last work ended less than {minutes} minutes ago.', { minutes: QUIET_MIN }), quiet);
  const canceled = recent(facts.canceledAt, CANCELED_MIN);
  if (canceled) add('canceled', t('The last nap was canceled: the next try is at {time}.', { time: formatDateTime(canceled) }), canceled);
  const failed = recent(facts.failedAt, FAILED_MIN);
  if (facts.cutUntil > at) add('cut', t('The computer did not stay asleep {count} times in a row: the next try is at {time}.', { count: MAX_CUT, time: formatDateTime(facts.cutUntil) }), facts.cutUntil);
  else if (failed) add('failed', t('The computer could not sleep: the next try is at {time}.', { time: formatDateTime(failed) }), failed);
  const slack = settings.slack ?? 0;
  if (next && next.at - at <= NAP_MIN * MINUTE - slack) add('soon', t('The next work is less than an hour away: {what}.', { what: next.what }));
  else if (settings.hours && inQuietHours(settings.hours, new Date(at)) && quietHoursEnd(settings.hours, new Date(at)) - at <= (NAP_MIN - WAKE_BEFORE) * MINUTE - slack) {
    add('ending', t('The hours you chose end in less than an hour.'));
  }
  if (blockers.length) return result({ action: 'wait' });
  const win = facts.win;
  if (win === undefined) return result({ action: 'wait', readWindows: true });
  if (!win) add('unreadable', t('Chiefmate could not read the Windows energy settings.'));
  for (const p of windowsProblems(win)) add(p.id, p.text);
  if (win && !win.error) {
    if (!(win.idleMs >= INPUT_MIN * MINUTE)) add('input', t('The keyboard or the mouse was used in the last {minutes} minutes.', { minutes: INPUT_MIN }), at + INPUT_MIN * MINUTE - (Number(win.idleMs) || 0));
    if (win.awake !== false) add('awake', t('Another program keeps the computer awake.'));
    if (win.battery !== false) add('battery', t('The computer is on battery.'));
  }
  return result({ action: blockers.length ? 'wait' : 'nap' });
}

const hoursStart = (hours, at) => quietHoursEnd({ to: hours.from }, new Date(at));

/** When the nap would be, when every blocker is over at a known time and there is still an hour to sleep then; else null. */
function foreseen(blockers, next, settings, at) {
  if (blockers.some(b => b.until == null)) return null;
  const napAt = Math.max(at, ...blockers.map(b => b.until));
  if (next && next.at - napAt <= NAP_MIN * MINUTE) return null;
  if (settings.hours && !(inQuietHours(settings.hours, new Date(napAt)) && quietHoursEnd(settings.hours, new Date(napAt)) - napAt > (NAP_MIN - WAKE_BEFORE) * MINUTE)) return null;
  return napAt;
}

/** The alarm of a nap that begins at napAt. */
const alarmTime = (next, settings, napAt) => Math.min(
  next ? next.at - WAKE_BEFORE * MINUTE : Infinity,
  settings.hours ? quietHoursEnd(settings.hours, new Date(napAt)) : Infinity,
  napAt + MAX_NAP_HOURS * 60 * MINUTE,
);

/** [whether the alarm at wakeAt restarts the computer, why not]. */
function restartThen(facts, settings, wakeAt) {
  if (!settings.restart) return [false, t('The nightly restart is off.')];
  const why = restartProblem(facts.win);
  if (why) return [false, why];
  if (!inNight(settings.hours, wakeAt)) return [false, t('The alarm is outside the night ({hours}).', { hours: settings.hours?.text ?? NIGHT })];
  if (facts.restartNight === nightOf(wakeAt)) return [false, t('The computer already restarted this night.')];
  return [true, null];
}

/**
 * Whether the computer restarts after a nap, at "at": null when it does, else why not (in words for the log). nap:
 * { wokeAt, wakeAt }; facts as in decide, read again after the wake, with win.
 */
export function restartRefusal({ wokeAt, wakeAt }, facts, settings, at = Date.now()) {
  if (!settings.enabled) return 'energy saving is off';
  if (!(wokeAt >= wakeAt - ALARM_EARLY_MS && wokeAt <= wakeAt + ALARM_LATE_MS)) return 'it was not its alarm that woke the computer';
  const [restart, why] = restartThen(facts, settings, wokeAt);
  if (!restart) return why;
  const win = facts.win;
  if (!win || win.error) return 'Windows could not be read';
  // used: a key or the mouse since a few minutes before the wake (the owner's own press may be what woke it)
  if (!(win.idleMs >= at - wokeAt + ALARM_LATE_MS)) return 'the computer was used since it woke';
  if (win.awake !== false) return 'another program keeps the computer awake';
  if (win.battery !== false) return 'the computer is on battery';
  const going = { run_going: facts.running || facts.starting, manager_answers: facts.answering };
  const busy = decide({ ...facts, win: undefined }, { ...settings, hours: null }, at).blockers.map(b => b.id);
  const stops = NO_RESTART.find(id => going[id] || busy.includes(id));
  return stops ? `work is going on (${stops})` : null;
}

// ---------- The engine ----------

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const engine = {
  hooks: null, timer: null, checking: false, busyAt: Date.now(), remoteAt: null, lastTick: null, decision: null, decidedAt: null,
  win: null, winAt: null, countdownUntil: null, holding: false, cancelable: false, cancel: null, clock: () => Date.now(), sleep: pause,
  config: () => loadConfig(), save: config => saveConfig(config),
};

/** Notes that the owner used the app from another device (isRemoteUse), now. */
export function noteRemote(at = Date.now()) {
  engine.remoteAt = at;
}

/**
 * Whether a request from another device is the owner using the app: anything sent, the page itself, and what a click
 * reads. Not what an open page asks by itself (the state, the open conversation, the open agent's panel and the app's
 * own files): a phone left on the app's page must not keep the computer awake.
 */
export function isRemoteUse(method, pathname) {
  if (method !== 'GET' && method !== 'HEAD') return true;
  if (pathname === '/' || pathname === '/index.html') return true;
  return pathname.startsWith('/api/') && !/^\/api\/(state|health|session\/[^/]+|run\/[^/]+\/feed)$/.test(pathname);
}

const factsNow = async (hooks, at) => {
  const k = kept();
  const ms = value => Date.parse(value ?? '') || null;
  return { ...(await hooks.facts(at)), busyAt: engine.busyAt, remoteAt: engine.remoteAt, canceledAt: ms(k.canceledAt), failedAt: ms(k.failedAt), cutUntil: ms(k.cutUntil), restartNight: k.restartNight ?? null };
};

async function readWin(hooks) {
  try {
    engine.win = await hooks.readWindows();
  } catch (error) {
    engine.win = { error: error.message };
  }
  engine.winAt = engine.clock();
  return engine.win;
}

/**
 * The last reading of Windows while it still says wait, so PowerShell is not started on every check: the keyboard or the
 * mouse used less than INPUT_MIN ago, or anything else less than REREAD_MS ago. Else undefined: read again.
 */
function lastWin(facts, settings, at) {
  if (!engine.win || engine.winAt == null) return undefined;
  const win = engine.win.error ? engine.win : { ...engine.win, idleMs: engine.win.idleMs + (at - engine.winAt) };
  const blockers = decide({ ...facts, win }, settings, at).blockers.map(b => b.id);
  if (blockers.includes('input')) return win;
  return blockers.length && at - engine.winAt < REREAD_MS ? win : undefined;
}

/** One check: decides, and begins a nap when it is time. Never throws. Returns the decision, or null. */
export async function checkEnergy() {
  const hooks = engine.hooks;
  if (!hooks || engine.checking) return null;
  engine.checking = true;
  try {
    const at = engine.clock();
    // the computer slept by itself, or by the owner, between two checks: the quiet counts again
    if (engine.lastTick != null && at - engine.lastTick > 2 * MINUTE + (hooks.tickMs ?? TICK_MS)) engine.busyAt = at;
    engine.lastTick = at;
    const settings = energySettings();
    if (!settings.enabled) {
      engine.decision = null;
      if (kept().alarm) await clearAlarm(hooks);
      return null;
    }
    const facts = await factsNow(hooks, at);
    let d = decide(facts, settings, at);
    let win;
    if (d.readWindows) {
      win = lastWin(facts, settings, at) ?? (await readWin(hooks));
      d = decide({ ...facts, win }, settings, engine.clock());
    }
    if (d.blockers.some(b => ACTIVITY.includes(b.id))) engine.busyAt = engine.clock();
    Object.assign(engine, { decision: d, decidedAt: at });
    if (d.action === 'nap') await nap(hooks);
    return d;
  } catch (error) {
    console.error('Energy saving:', error.message);
    return null;
  } finally {
    engine.checking = false;
  }
}

// A check soon, after a change of the settings (nothing while the engine is not on).
const soon = () => {
  if (engine.hooks && engine.timer) setTimeout(() => checkEnergy(), 100).unref?.();
};

async function clearAlarm(hooks) {
  try {
    await hooks.clearAlarm();
    keep({ alarm: null });
  } catch (error) {
    console.error('Energy saving: the alarm could not be removed:', error.message);
  }
}

function failed(text, detail) {
  console.error('Energy saving:', detail ?? text);
  keep({ failedAt: new Date(engine.clock()).toISOString() });
  const until = countCut();
  notify(t('The computer did not sleep'), text, 'chiefmate:operations');
  tell('failed', `Energy saving could not put the computer to sleep (${detail ?? text}). ${until ? waitsUntil(until) : `It tries again in ${FAILED_MIN} minutes.`}`, !!until);
}

/** One more nap in a row that failed or was cut short. Returns the end of the wait it brings (ms), or null. */
function countCut() {
  const cut = (kept().cut ?? 0) + 1;
  const until = cut >= MAX_CUT ? engine.clock() + CUT_HOURS * 60 * MINUTE : null;
  keep(until ? { cut: 0, cutUntil: new Date(until).toISOString() } : { cut });
  return until;
}

const waitsUntil = until => `It failed or was cut short ${MAX_CUT} times in a row: the next try is at ${formatDateTime(until)}.`;

/** The manager's news of a kind ("nap" or "failed"), once a night unless it must go: each one takes an answer of it. */
function tell(kind, text, always = false) {
  const { told = {} } = kept();
  const night = nightOf(engine.clock());
  if (told[kind] === night && !always) return;
  keep({ told: { ...told, [kind]: night } });
  reportEvent('power', text, { routine: true });
}

/** The nap: the countdown, the verified alarm, the sleep, the wake and, once a night, the restart. */
async function nap(hooks) {
  const s = ms => hooks.ms?.[ms] ?? { countdown: COUNTDOWN_S * 1000, poll: 2000, awake: AWAKE_S * 1000, look: 1000 }[ms];
  // The hour may have shortened by the countdown itself since it was decided.
  const settingsNow = () => ({ ...energySettings(), slack: s('countdown') + MINUTE });
  Object.assign(engine, { cancel: null, holding: true, cancelable: true, countdownUntil: engine.clock() + s('countdown') });
  holdForNap(true);
  const watch = new AbortController();
  try {
    notify(t('The computer is about to sleep'), t('Nothing is going on, so it sleeps in {seconds} seconds to save energy. To cancel, touch the keyboard or the mouse, or open Chiefmate.', { seconds: Math.round(s('countdown') / 1000) }), 'chiefmate:operations', { urgent: true });
    let input = null;
    const watching = hooks.watchInput(s('countdown'), { signal: watch.signal }).then(r => (input = r), error => (input = { error: error.message }));
    while (engine.clock() < engine.countdownUntil) {
      await engine.sleep(Math.min(s('poll'), Math.max(0, engine.countdownUntil - engine.clock())));
      if (await stopsNap(hooks, settingsNow(), input)) return;
    }
    engine.countdownUntil = null;
    await watching;
    if (await stopsNap(hooks, settingsNow(), input)) return;
    // Everything again, right before: the work, Windows and the alarm for the next work as it is now.
    const at = engine.clock();
    const facts = await factsNow(hooks, at);
    const d = decide({ ...facts, win: await readWin(hooks) }, settingsNow(), engine.clock());
    Object.assign(engine, { decision: d, decidedAt: at });
    if (d.action !== 'nap') return;
    keep({ alarm: new Date(d.wakeAt).toISOString() });
    const alarm = await Promise.resolve(hooks.setAlarm(d.wakeAt)).catch(error => ({ ok: false, why: error.message }));
    if (!alarm?.ok) return failed(t('Windows did not keep the alarm that would wake it.'), `its alarm was not set: ${alarm?.why ?? 'no answer'}`);
    const touched = await Promise.resolve(hooks.watchInput(500, {})).catch(error => ({ error: error.message }));
    if (await stopsNap(hooks, settingsNow(), touched)) return;
    engine.cancelable = false;
    const slept = await sleepNow(hooks, d.wakeAt, s);
    if (!slept) return;
    await awake(hooks, { ...slept, wakeAt: d.wakeAt, next: d.next }, s);
  } finally {
    watch.abort();
    Object.assign(engine, { countdownUntil: null, holding: false, cancelable: false, busyAt: engine.clock(), lastTick: engine.clock() });
    holdForNap(false);
    try {
      if (kept().alarm) await clearAlarm(hooks);
    } finally {
      if (!held()) await hooks.resume?.();
    }
  }
}

/** Whether the nap stops now: the owner's cancel, the keyboard or the mouse, the option off, or work that came up. */
async function stopsNap(hooks, settings, input) {
  if (engine.cancel) {
    keep({ canceledAt: new Date(engine.clock()).toISOString() });
    reportEvent('power', `${engine.cancel === 'manager' ? 'You (the manager)' : 'The owner'} canceled a nap of energy saving: the next try is in ${CANCELED_MIN} minutes.`, { routine: true });
    return true;
  }
  if (input?.error) {
    failed(t('Windows did not say whether the computer was in use.'), input.error);
    return true;
  }
  if (input?.used) {
    if (engine.win) Object.assign(engine, { win: { ...engine.win, idleMs: 0 }, winAt: engine.clock() });
    return true;
  }
  const at = engine.clock();
  const d = decide(await factsNow(hooks, at), settings, at);
  if (!d.blockers.length) return false;
  Object.assign(engine, { decision: d, decidedAt: at });
  return true;
}

/** Suspends the computer. Returns { sleptAt, wokeAt }, or null when it did not sleep (told, and tried again later). */
async function sleepNow(hooks, wakeAt, s) {
  beat();
  const sleptAt = engine.clock();
  keep({ sleeping: { at: new Date(sleptAt).toISOString(), wakeAt: new Date(wakeAt).toISOString() } });
  const asked = new AbortController();
  let answer = null;
  Promise.resolve().then(() => hooks.suspend({ signal: asked.signal })).then(r => (answer = { ...r, at: engine.clock() }), error => (answer = { ok: false, why: error.message, at: engine.clock() }));
  let last = sleptAt;
  let woke = null;
  let why = 'Windows did not sleep';
  while (woke == null) {
    await engine.sleep(s('look'));
    const at = engine.clock();
    if (at - last >= (hooks.ms?.gap ?? GAP_MS)) woke = at;
    else if (answer && answer.ok === false && at - answer.at >= s('look') * 10) {
      why = answer.why || why;
      break;
    } else if (at - sleptAt >= (hooks.ms?.tryFor ?? SLEEP_TRY_MS)) break;
    last = at;
  }
  asked.abort();
  beat();
  keep({ sleeping: null });
  if (woke == null) {
    failed(t('Windows did not put it to sleep. A program may be keeping it on.'), why);
    return null;
  }
  return { sleptAt, wokeAt: woke };
}

/** After the sleep: what it was is kept and told, a minute for the network, and the night's restart when it is due. */
async function awake(hooks, { sleptAt, wokeAt, wakeAt, next }, s) {
  const alarm = wokeAt >= wakeAt - ALARM_EARLY_MS && wokeAt <= wakeAt + ALARM_LATE_MS;
  const last = { sleptAt: new Date(sleptAt).toISOString(), wokeAt: new Date(wokeAt).toISOString(), wakeAt: new Date(wakeAt).toISOString(), by: alarm ? 'alarm' : 'other', restarted: false };
  engine.busyAt = wokeAt;
  keep({ last });
  const deadline = wokeAt + s('awake');
  while (engine.clock() < deadline) await engine.sleep(Math.min(s('poll'), Math.max(0, deadline - engine.clock())));
  // cut short: not its alarm, and no one at the computer (someone back is no reason to wait)
  const short = !alarm && wokeAt - sleptAt < CUT_MIN * MINUTE && (await readWin(hooks)).idleMs >= engine.clock() - wokeAt + ALARM_EARLY_MS;
  if (!short) keep({ cut: 0 });
  const until = short ? countCut() : null;
  tell('nap', `Energy saving: the computer slept from ${formatDateTime(sleptAt)} to ${formatDateTime(wokeAt)}, ${alarm ? `woken by its alarm${next ? ` for the next work (${next.what}, ${formatDateTime(next.at)})` : ''}` : 'woken by something else (a person or another program)'}.${until ? ` ${waitsUntil(until)}` : ''}`, !!until);
  if (!alarm || !hooks.restart) return;
  const settings = energySettings();
  if (!settings.enabled || !settings.restart || held0()) return;
  const refusal = restartRefusal({ wokeAt, wakeAt }, { ...(await factsNow(hooks, engine.clock())), win: await readWin(hooks) }, settings, engine.clock());
  if (refusal) return void console.log(`Energy saving: no restart, ${refusal}.`);
  try {
    hooks.restart(t('the nightly restart of energy saving'));
  } catch (error) {
    return void console.log(`Energy saving: no restart, ${error.message}`);
  }
  keep({ restartNight: nightOf(wokeAt), last: { ...last, restarted: true } });
  // Used during its warning: the restart is canceled.
  while (restarting()) {
    const r = await Promise.resolve(hooks.watchInput(s('restartWatch') ?? 5000, {})).catch(() => ({ error: true }));
    if (r.used && restarting()) cancelStop({ by: 'used' });
    else if (!r.used) await engine.sleep(s('look'));
  }
  // canceled, here or by anyone else (the power mark, the command line)
  if (!held0()) keep({ last });
}

// A stop already going on when the computer woke (the owner's): no restart on top of it.
const held0 = () => powerInfo().mode !== 'on';
const restarting = () => {
  const p = powerInfo();
  return p.mode === 'stopping' && p.by === 'energy' && p.stage !== 'closing';
};

/** Cancels the countdown going on, or the restart of energy saving. by: "owner" or "manager". Returns energyInfo(). */
export function cancelEnergy(by = 'owner') {
  if (restarting()) {
    cancelStop({ by });
    keep({ last: { ...kept().last, restarted: false } });
  } else if (engine.cancelable) engine.cancel = by;
  else throw new Error(t('There is nothing to cancel: the computer is not about to sleep.'));
  return energyInfo();
}

/**
 * After a restart of energy saving: if Windows did not restart, or Chiefmate came back long after the computer started
 * (Windows waited for the password), the nightly restart turns itself off and the owner and the manager are told, once.
 */
export function checkRestart({ boot = bootTime(), at = Date.now(), log = powerLog() } = {}) {
  const entry = log.filter(e => e.action === 'reboot' && e.by === 'energy' && ['back', 'not-restarted'].includes(e.outcome)).at(-1);
  if (!entry || kept().checkedRestart === entry.at) return null;
  keep({ checkedRestart: entry.at });
  const late = Math.round((at - boot) / MINUTE);
  const why = entry.outcome === 'not-restarted' ? t('Windows did not restart when it was asked to.')
    : late > BACK_MIN ? t('Chiefmate came back only {minutes} minutes after the computer started: Windows probably waited for the password.', { minutes: late }) : null;
  if (!why) return null;
  if (entry.outcome === 'not-restarted') keep({ last: { ...kept().last, restarted: false } });
  changeEnergy({ restart: false }, { by: 'chiefmate' });
  notify(t('The nightly restart was turned off'), t('{why} The computer still sleeps to save energy; turn the restart on again in Chiefmate when you want.', { why }), 'chiefmate:operations', { urgent: true });
  reportEvent('power', `Energy saving's nightly restart turned itself off: ${why} The naps go on. It is the owner's to turn on again.`, { urgent: true });
  return why;
}

/**
 * Starts energy saving in this process (the server). hooks: facts(at) (gatherFacts), readWindows(), watchInput(ms,
 * { signal }), setAlarm(ms), clearAlarm(), suspend({ signal }) (src/winpower.mjs), resume() (the queue, the manager's
 * messages and the sessions go on) and restart(reason). For the tests: clock, sleep, ms, config and save, timer: false.
 */
export function startEnergy(hooks) {
  clearInterval(engine.timer);
  Object.assign(engine, { hooks, timer: null, checking: false, clock: hooks.clock ?? (() => Date.now()), sleep: hooks.sleep ?? pause, ...(hooks.config ? { config: hooks.config, save: hooks.save } : {}), decision: null, win: null, winAt: null, remoteAt: null, lastTick: null, cancel: null, holding: false, cancelable: false, countdownUntil: null });
  engine.busyAt = engine.clock();
  try {
    if (kept().sleeping) keep({ sleeping: null });
    checkRestart(hooks.restartCheck);
  } catch (error) {
    console.error('Energy saving:', error.message);
  }
  if (hooks.timer === false) return;
  engine.timer = setInterval(() => checkEnergy(), hooks.tickMs ?? TICK_MS);
  engine.timer.unref?.();
  soon();
}

/** Stops it (the tests). */
export function stopEnergy() {
  clearInterval(engine.timer);
  Object.assign(engine, { hooks: null, timer: null });
}

// ---------- What the app, the manager and the command line see ----------

const iso = ms => (ms == null ? null : new Date(ms).toISOString());
const shown = d => ({
  action: d.action, blockers: d.blockers.map(({ id, text }) => ({ id, text })), next: d.next ? { at: iso(d.next.at), what: d.next.what } : null,
  napAt: iso(d.napAt), wakeAt: iso(d.wakeAt), willRestart: d.restart, restartWhy: d.restartWhy,
});

/** The state of energy saving for the app, from what was read last (nothing slow). decision, win: those of a preview. */
export function energyInfo({ config = engine.config(), decision = engine.decision, win = engine.win } = {}) {
  const s = energySettings(config);
  const k = kept();
  const why = s.restart ? restartProblem(win) : null;
  const waiting = { action: 'wait', blockers: [s.enabled ? { id: 'checking', text: t('Chiefmate is still checking.') } : { id: 'off', text: t('Energy saving is off.') }], next: null, napAt: null, wakeAt: null, willRestart: false, restartWhy: null };
  return {
    enabled: s.enabled,
    hours: s.hours?.text ?? '',
    // possible: null until Windows is read
    restart: { on: s.restart, possible: !win || win.error ? null : win.autoSignIn === true, why: s.restart ? why : t('The nightly restart is off.') },
    problems: windowsProblems(win),
    now: decision ? shown(decision) : waiting,
    countdownUntil: iso(engine.countdownUntil),
    holding: engine.holding,
    last: k.last ?? null,
    changes: (k.changes ?? []).slice(-5).reverse(),
  };
}

/**
 * What it would do now, read afresh (Windows too, even while something else blocks), as energyInfo; with the option off,
 * as if it were on (with "off" among the blockers). changes: the settings to try ({ enabled, hours, restart }), not saved.
 */
export async function energyPreview({ facts, readWindows, changes = {}, config = engine.config() }) {
  const tried = structuredClone(config);
  changeEnergy(changes, { config: tried, dryRun: true });
  const settings = energySettings(tried);
  const at = engine.clock();
  const all = await factsNow({ facts }, at);
  const win = await readWin({ readWindows });
  const on = { ...settings, enabled: true };
  let d = decide(all, on, at);
  d = decide({ ...all, win }, on, at);
  // while something else blocks, Windows is not looked at: its own reasons are told too
  if (d.blockers.length) {
    const only = decide({ win, work: [] }, { ...on, hours: null }, at).blockers.filter(b => !d.blockers.some(x => x.id === b.id));
    d = { ...d, blockers: [...d.blockers, ...only], ...(only.some(b => b.until == null) ? { napAt: null, wakeAt: null, restart: false } : {}) };
  }
  if (!settings.enabled) d = { ...d, action: 'wait', blockers: [{ id: 'off', text: t('Energy saving is off.') }, ...d.blockers] };
  return energyInfo({ config: tried, decision: d, win });
}

/** One line for the manager's situation, only while it is on (else null). */
export function energyLine(config = engine.config()) {
  const i = energyInfo({ config });
  if (!i.enabled) return null;
  const n = i.now;
  const when = iso => formatDateTime(iso);
  return [
    `Energy saving (the owner's option, theirs to turn on): on${i.hours ? `, only ${i.hours}` : ''}; nightly restart ${i.restart.on ? (i.restart.possible === false ? 'not possible here' : 'on') : 'off'}.`,
    n.action === 'nap' || i.countdownUntil ? `The computer is about to sleep until ${n.wakeAt ? when(n.wakeAt) : '?'}.` : `Now it waits: ${n.blockers.map(b => b.id).join(', ') || 'checking'}.`,
    n.next ? `Next work: ${n.next.what}, ${when(n.next.at)}.` : 'No next work known.',
    i.last ? `Last sleep: ${when(i.last.sleptAt)} to ${when(i.last.wokeAt)}${i.last.restarted ? ', then restarted' : ''}.` : '',
    'Turning it on turned on away mode too; turning it off yourself leaves away mode as it is (the owner is still out). While it sleeps nothing runs. "node src/cli.mjs energy off" and "energy cancel" are yours; on, only on the owner\'s word (--owner-said).',
  ].filter(Boolean).join(' ');
}
