// How much of the account's usage the crew spends, chosen in the app's Usage section: the session (the plan's 5-hour
// window, "current session" on claude.ai) and the plan's week (the autopilot's pace, src/autopilot.mjs).
// The session has two settings: how many runs go on at once ("max_parallel", 1 to 4 from the app) and the share of the
// window at which the crew pauses ("limits.pause_at_5h_window"; off: only the safety margin, SAFETY, which leaves the
// owner room to work live). Its modes fill both (SESSION_MODES): "save" (1 at a time, no early pause), "normal" (the
// settings' defaults: 3 at a time, 85%) and "all" (4 at a time, 97%); any other pair is "custom". Saving means going
// slower, not stopping.
// The safety margin only makes sense far from the window's renewal. forecast() estimates, roughly, how much will be left
// unused when it renews (the usage, its pace over the last hour, the time left and what the crew could spend with more
// runs at once). When spending it is worth it, checkSpending() puts the session in "all" until the renewal by itself
// while the owner is away (told in their summary when back), or offers it once per window (the app's notice with
// "Spend all until HH:MM" and "Not now", and the manager's news). The boost never changes the settings: once the window
// renews, the mode before it holds again. The week's pause never changes.
// Each Claude account (src/accounts.mjs) has its own session: its window, its samples, boost and offer (in its own
// data folder), and its own settings when its entry in "accounts" has them ("max_parallel", "pause_at_5h_window",
// "start_at_5h_window", "pause_at_plan_week"; else the general ones). So one account may spend all, with more runs at once, while another
// keeps a margin for the owner; a project waits only for its own account.
import path from 'node:path';
import { afterWaits } from './after.mjs';
import { accountData, accountLabel, codexAccount, defaultAccount, findAccount, listAccounts, manyAccounts, projectAccount } from './accounts.mjs';
import { creditNow } from './credit.mjs';
import { frontUnits } from './fronts.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { formatPercent, locale, t } from './i18n.mjs';
import { reportEvent } from './news.mjs';
import { CLOSED, planItems } from './planning.mjs';
import { quarantineHold } from './quarantine.mjs';
import { activeDoNow, heldByDoNow } from './queue.mjs';
import { holdReason, readSteer } from './steer.mjs';
import { listRuns, readState, readUsage, saveState, shownUsage } from './store.mjs';
import { terminalHold } from './terminal.mjs';
import { clip, now, readJson, writeJson } from './util.mjs';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const WINDOW = 5 * HOUR; // the session: 5 hours from its first use

/** The safety margin: with no early pause, the crew still pauses at this share of the window. */
export const SAFETY = 0.85;
/** "Spend all" pauses at this share of the window. */
export const SPEND_TO = 0.97;
/** The most runs at once the app sets (the settings may hold more). */
export const MAX_AT_ONCE = 4;
/** "max_parallel" when the settings have none. */
export const DEFAULT_AT_ONCE = 3;
/** The session's modes: runs at once and the pause (null: off, only the safety margin). */
export const SESSION_MODES = {
  save: { parallel: 1, pause: null },
  normal: { parallel: DEFAULT_AT_ONCE, pause: SAFETY },
  all: { parallel: MAX_AT_ONCE, pause: SPEND_TO },
};

// When spending all is worth it, in minutes before the renewal and shares of the window.
export const NEAR_MAX = 120; // never earlier: until then the margin is the owner's
export const NEAR_LEAD = 60; // within this whenever worth it; earlier only when spending it all takes longer
export const NEAR_MIN = 15; // with less left, nothing would start in time
export const SPARE_MIN = 0.15; // at least this would be left unused...
export const GAIN_MIN = 0.05; // ...and spending all would use at least this much more of it
export const RUN_PACE = 0.1; // a run's pace (a share of the window per hour) until one is measured
const SPAN_MIN = 10 * MINUTE; // a pace measured over less than this is not trusted
const KEEP = 2 * HOUR; // the samples kept
const MAX_CHANGES = 50;

/** An account's spending file: data/spending.json for Claude Code's own configuration, else in data/accounts/<id>. */
export const spendingFile = (account = defaultAccount()) => path.join(accountData(account), 'spending.json');
/** What the spending keeps in data/spending.json: { samples, boost, offer, warned, dismissed, run_pace }. */
export const readSpending = (file = spendingFile()) => readJson(file, {});

/** An account's own entry in "accounts" (where its own session settings go), or null with no list. */
export function accountEntry(config, account) {
  if (!account || !Array.isArray(config?.accounts)) return null;
  return config.accounts.find(a => String(a?.id ?? '').trim().toLowerCase() === account.id) ?? null;
}
const own = (entry, key) => entry && Object.hasOwn(entry, key) && entry[key] !== '' && entry[key] !== undefined;
/** The account's own value of a session setting, else the general one. */
const setting = (config, account, key, general) => {
  const entry = accountEntry(config, account);
  return own(entry, key) ? entry[key] : general;
};

const iso = at => new Date(at).toISOString();
const clock = when => new Date(when).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
const pct = formatPercent;
/** A window still running (its value is not from before a reset). */
const current = (w, at = Date.now()) => typeof w?.used === 'number' && (!w.resets || Date.parse(w.resets) > at);

/**
 * "max_parallel": how many runs (of different projects) may go on at once, on one account: its own, else the general
 * one. 3 by default, at least 1. An API account's own only (1 without it): its runs share the month's credit. The
 * Codex account's own only too (1 without it).
 */
export const configuredParallel = (config = loadConfig(), account = defaultAccount(config)) =>
  account?.api ? account.api.parallel
    : account?.codex ? Math.max(1, Math.floor(Number(accountEntry(config, account)?.max_parallel)) || 1)
      : Math.max(1, Math.floor(Number(setting(config, account, 'max_parallel', config.max_parallel)) || DEFAULT_AT_ONCE));

/** "limits.pause_at_5h_window" (or the account's own "pause_at_5h_window"): a share from 0.05 to 1, or null (off: only the safety margin). */
export function configuredPause(config = loadConfig(), account = defaultAccount(config)) {
  const v = setting(config, account, 'pause_at_5h_window', config.limits?.pause_at_5h_window);
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.min(1, Math.max(0.05, n)) : null;
}

/** With no "start_at_5h_window", no new step starts this far below the pause, so a step has room to end before it. */
export const START_MARGIN = 0.15;

/**
 * "limits.start_at_5h_window" (or the account's own "start_at_5h_window"): the share of the 5-hour window from which no
 * new step starts (a step that goes on, paused or cut off, still may, up to the pause). A share from 0.05 to 1;
 * undefined when not set (the default: the pause less START_MARGIN); null when "off" (the pause itself).
 */
export function configuredStart(config = loadConfig(), account = defaultAccount(config)) {
  const v = setting(config, account, 'start_at_5h_window', config.limits?.start_at_5h_window);
  if (v === undefined || v === '') return undefined;
  if (v === null || String(v).trim().toLowerCase() === 'off') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(1, Math.max(0.05, n)) : undefined;
}

/** The share from which no new step starts, never above the pause (limit): start as configuredStart reads it. */
export const startShare = (limit, start) =>
  start === null ? limit : Math.min(limit, start ?? Math.max(0.05, Math.round((limit - START_MARGIN) * 100) / 100));

/** The mode a pair stands for: "save", "normal", "all" or "custom" (no early pause and one at the margin alike). */
export const sessionMode = (parallel, pause) =>
  Object.keys(SESSION_MODES).find(m => SESSION_MODES[m].parallel === parallel && (SESSION_MODES[m].pause ?? SAFETY) === (pause ?? SAFETY)) ?? 'custom';

/** The boost going on ("all" until the window renews): { until, by, at, from }, or null. */
export const activeBoost = (data = readSpending(), at = Date.now()) => (data.boost && Date.parse(data.boost.until) > at ? data.boost : null);

/**
 * The session now: { parallel, pause (null: off), limit (the share the crew pauses at), start (the share from which no
 * new step starts: startShare), mode, configured (the same, from the settings), boost }. A boost is "all" until the
 * renewal, never less than the settings, and new steps start up to its pause: the window renews soon after.
 */
export function sessionNow(config = loadConfig(), data = undefined, at = Date.now(), account = defaultAccount(config)) {
  data ??= readSpending(spendingFile(account));
  const parallel = configuredParallel(config, account);
  const pause = configuredPause(config, account);
  const limit = pause ?? SAFETY;
  const configured = { parallel, pause, limit, start: startShare(limit, configuredStart(config, account)), mode: sessionMode(parallel, pause) };
  const boost = account?.api || account?.codex ? null : activeBoost(data, at);
  if (!boost) return { ...configured, configured, boost: null };
  const all = Math.max(configured.limit, SPEND_TO);
  return { parallel: Math.max(parallel, MAX_AT_ONCE), pause: all, limit: all, start: all, mode: 'all', configured, boost };
}

/**
 * The queue's limits now on an account (src/runs.mjs): the settings', the account's own week pause when it has one,
 * with its session's pause in place of the 5-hour one and the share from which no new step starts (start_at_5h_window).
 */
export function effectiveLimits(config = loadConfig(), data = undefined, at = Date.now(), account = defaultAccount(config)) {
  const week = setting(config, account, 'pause_at_plan_week', config.limits?.pause_at_plan_week);
  const session = sessionNow(config, data, at, account);
  return { ...(config.limits ?? {}), ...(week !== undefined ? { pause_at_plan_week: week } : {}), pause_at_5h_window: session.limit, start_at_5h_window: session.start };
}

/**
 * Each account's runs at once now (its boost included), and their sum: what the queue may start, account by account.
 * The Codex account's too (src/accounts.mjs), while a project uses it for its crew or final reviews.
 */
export function accountsParallel(config = loadConfig(), at = Date.now()) {
  const codex = codexAccount(config);
  const used = !!codex && Object.entries(config.projects ?? {}).some(([id, p]) => projectAccount(config, id).id === codex.id || p?.review_tool === 'codex');
  const accounts = [...listAccounts(config), ...(used ? [codex] : [])].map(a => ({ account: a, parallel: sessionNow(config, undefined, at, a).parallel }));
  return { accounts, total: accounts.reduce((sum, a) => sum + a.parallel, 0) };
}

/**
 * The window's pace over the last hour (a share of it per hour), from the samples of the same window, and the runs
 * going on meanwhile, on average: { pace, runs }, or null with too little measured. The usage when the hour began is
 * the last sample by then, else the first one after it, else the window's start (nothing used).
 */
export function windowPace(usage, samples = [], at = Date.now(), running = 0) {
  const w = usage?.five_hour;
  if (!current(w, at) || !w.resets) return null;
  const start = Date.parse(w.resets) - WINDOW;
  const from = Math.max(at - HOUR, start);
  const same = samples.filter(s => s.resets === w.resets && typeof s.used === 'number').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const before = same.filter(s => Date.parse(s.at) <= from).at(-1);
  const after = same.find(s => Date.parse(s.at) > from);
  const bases = from === start ? [{ at: start, used: 0 }]
    : [before && { at: from, used: before.used }, after && { at: Date.parse(after.at), used: after.used }, { at: start, used: 0 }];
  const base = bases.find(b => b && at - b.at >= SPAN_MIN);
  if (!base) return null;
  const counts = [...same.filter(s => Date.parse(s.at) >= base.at).map(s => s.running ?? 0), running];
  return { pace: Math.max(0, (w.used - base.used) / ((at - base.at) / HOUR)), runs: counts.reduce((a, b) => a + b, 0) / counts.length };
}

/**
 * Roughly what will be left of the window when it renews: { used, resets, minutes (to the renewal), pace (a share per
 * hour over the last hour; null, unmeasured), limit (where the crew pauses now), left (unused at the renewal at this
 * pace), all: { runs, pace, left } (spending all: the runs that could go on at once, their pace and what would be left),
 * gain, needed (minutes to reach SPEND_TO spending all), near, worth (spending all now is worth it) }, or null with the
 * window unmeasured. session: sessionNow(); running: the runs going on; capacity: the projects the crew has work for
 * (projectsWithWork); runPace: a run's pace measured before.
 */
export function forecast({ usage, samples = [], session, running = 0, capacity = 0, runPace = null, at = Date.now() }) {
  const w = usage?.five_hour;
  if (!current(w, at) || !w.resets) return null;
  const minutes = Math.max(0, (Date.parse(w.resets) - at) / MINUTE);
  const measured = windowPace(usage, samples, at, running);
  const pace = measured?.pace ?? 0;
  // a run's pace: the window's over the runs that went on meanwhile (the manager and live sessions count in it)
  const ownRunPace = measured && measured.runs >= 0.5 ? measured.pace / measured.runs : null;
  const perRun = ownRunPace ?? runPace ?? RUN_PACE;
  const until = (rate, ceiling) => (w.used >= ceiling ? w.used : Math.min(ceiling, w.used + (rate * minutes) / 60));
  const runs = Math.max(running, Math.min(Math.max(session.parallel, MAX_AT_ONCE), capacity));
  const allPace = pace + perRun * Math.max(0, runs - running);
  const end = until(pace, session.limit);
  const endAll = until(allPace, Math.max(session.limit, SPEND_TO));
  const needed = allPace > 0 ? (Math.max(0, SPEND_TO - w.used) / allPace) * 60 : Infinity;
  const near = minutes >= NEAR_MIN && minutes <= NEAR_MAX && minutes <= Math.max(NEAR_LEAD, needed);
  const left = Math.max(0, 1 - end);
  const gain = endAll - end;
  return {
    used: w.used, resets: w.resets, minutes: Math.round(minutes), pace: measured ? measured.pace : null, runPace: ownRunPace,
    limit: session.limit, left, all: { runs, pace: allPace, left: Math.max(0, 1 - endAll) }, gain,
    needed: Number.isFinite(needed) ? Math.round(needed) : null, near, worth: near && left >= SPARE_MIN && gain >= GAIN_MIN,
  };
}

/**
 * How many projects the crew could work on at once now: with a run going on, queued or waiting, and, with the
 * autopilot on, with an item it may start (approved, or triaged "now"); none held by the owner's focus, waiting for a
 * quarantined file or for the owner's free terminal (src/terminal.mjs), and no queued run on hold or waiting for the
 * owner's "Do now" (doing: the one in force, src/queue.mjs) or another run's work (src/after.mjs). A project with runs
 * marked as parallel fronts counts once for each run that may go on beside another (src/fronts.mjs frontUnits).
 */
export function projectsWithWork(config = loadConfig(), runs = listRuns(), items = null, steer = readSteer(), doing = activeDoNow(runs), account = null) {
  // with an account, only its projects count (its session spends its own window)
  const free = id => !holdReason(id, steer) && !quarantineHold(id) && !terminalHold(id) && (!account || projectAccount(config, id).id === account.id);
  const startable = r => r.status === 'running' || (['queued', 'waiting'].includes(r.status) && !r.onHold && !heldByDoNow(r, doing) && !afterWaits(r).length);
  const byProject = Map.groupBy(runs.filter(r => startable(r) && free(r.project)), r => r.project);
  const projects = new Set(byProject.keys());
  if (config.autopilot?.enabled === true) {
    for (const i of items ?? planItems()) {
      const startable = i.status === 'approved' || (i.status === 'triaged' && i.recommend === 'now');
      if (startable && i.agent && !i.archived && !CLOSED.includes(i.status) && config.projects?.[i.project] && free(i.project)) projects.add(i.project);
    }
  }
  return [...projects].reduce((sum, id) => sum + (byProject.has(id) ? frontUnits(byProject.get(id), config) : 1), 0);
}

/**
 * Whether the plan's week holds the crew now: at its pause (as checkLimits in src/runs.mjs reads it) or used up, with
 * a reset ahead. The session's spare can't be spent then, and the week's pause never changes here.
 */
export function weekHolds(config = loadConfig(), usage = undefined, at = Date.now(), account = defaultAccount(config)) {
  const w = (usage ?? readUsage(account))?.seven_day;
  return current(w, at) && !!w.resets && w.used >= Math.min(1, Number(setting(config, account, 'pause_at_plan_week', config.limits?.pause_at_plan_week)) || 1);
}

/** The offer still standing: once per window, until "not now", a boost or "all", and while something would be left. */
const offerNow = (data, session, f) =>
  f && data.offer?.window === f.resets && !session.boost && session.configured.mode !== 'all' && data.dismissed !== f.resets && f.left >= GAIN_MIN
    ? { window: f.resets, until: f.resets, left: f.left, all: f.all.left, at: data.offer.at }
    : null;

// Who changed what and when, in the list the app shows under "Latest changes" (as the autopilot's, recordChange).
function noteChange(by, changes) {
  const state = readState();
  const a = (state.autopilot ??= { woken: {}, log: [], wakes: [] });
  a.changes = [...(a.changes ?? []), { at: now(), by: clip(String(by), 120), changes }].slice(-MAX_CHANGES);
  saveState(state);
}

/** The words for a session's settings, for the manager: "mode "save": 1 run(s) at a time, pausing only at ...". */
const sessionWords = s => `mode "${s.mode}": ${s.parallel} run(s) at a time, ${s.pause == null ? `pausing only at the ${pct(SAFETY)} safety margin` : `pausing at ${pct(s.pause)}`}${s.start < s.limit ? `, no new step from ${pct(s.start)}` : ''}`;

/**
 * Every minute: keeps the latest usage measured (the pace's samples), ends a boost whose window renewed and, when
 * spending all is worth it, puts the session in "all" until the renewal by itself while the owner is away (told in
 * their summary when back: "session_spare" waits with the news held while away) or offers it to them, once per window
 * (the app's notice and the manager's news). Never after "not now" in the same window. Returns what it did, with the
 * forecast, for the tests (capacity, items, away, file, report and note stand in for the real ones there).
 */
export function checkSpending({ config = loadConfig(), account = defaultAccount(config), usage = readUsage(account), at = Date.now(), runs = listRuns(), items = null, capacity, away = !!readState().away, file = spendingFile(account), report = reportEvent, note = noteChange } = {}) {
  // with several accounts, only this account's runs and projects count, and the news names it
  if (manyAccounts(config)) runs = runs.filter(r => projectAccount(config, r.project).id === account.id);
  const named = manyAccounts(config) ? ` of the Claude account ${accountLabel(account)}` : '';
  const data = readSpending(file);
  const before = JSON.stringify(data);
  const done = { boosted: false, offered: false, ended: null };
  const running = runs.filter(r => r.status === 'running').length;
  const w = usage.five_hour;
  // the latest measure, once (Claude Code reports it on every run, with the time it was taken)
  const samples = (data.samples ?? []).filter(s => at - Date.parse(s.at) <= KEEP);
  if (current(w, at) && usage.updated && samples.at(-1)?.at !== usage.updated && at - Date.parse(usage.updated) <= KEEP) {
    samples.push({ at: usage.updated, used: w.used, resets: w.resets ?? null, running });
  }
  data.samples = samples.slice(-240);
  // a boost ends with its window: the mode before it holds again (the settings never changed)
  if (data.boost && !activeBoost(data, at)) {
    done.ended = data.boost;
    delete data.boost;
  }
  const session = sessionNow(config, data, at, account);
  // while the plan's week holds the crew, there is nothing more to spend: no offer, no boost
  const week = weekHolds(config, usage, at, account);
  const f = forecast({ usage, samples: data.samples, session, running, capacity: week ? 0 : (capacity ?? projectsWithWork(config, runs, items, undefined, undefined, manyAccounts(config) ? account : null)), runPace: data.run_pace ?? null, at });
  if (f?.runPace != null) data.run_pace = Math.round(f.runPace * 1000) / 1000;
  const window = f?.resets ?? null;
  // a window gone takes its offer and its "not now" with it
  if (data.offer && data.offer.window !== window) delete data.offer;
  if (data.dismissed && data.dismissed !== window) delete data.dismissed;
  if (f?.worth && !session.boost && session.configured.mode !== 'all' && data.dismissed !== window) {
    const owner = config.owner || 'the owner';
    const facts = `The session (the 5-hour window)${named} is at ${pct(f.used)} and renews at ${clock(window)} (in ${f.minutes} min): at this pace about ${pct(f.left)} of it would go unused (the crew pauses at ${pct(f.limit)}). Spending all (up to ${f.all.runs} run(s) at once, pausing at ${pct(SPEND_TO)}) would leave about ${pct(f.all.left)}.`;
    if (away) {
      data.boost = { until: window, by: 'away', at: iso(at), from: session.configured.mode };
      delete data.offer;
      data.warned = window;
      done.boosted = true;
      note('away', { session_boost: [null, window], ...(named ? { account: account.id } : {}) });
      report('session_spare', `${facts} ${owner} is away, so Chiefmate put the session in "Spend all" until ${clock(window)}, the safety margin included; after the renewal it goes back to ${sessionWords(session.configured)} by itself. Tell ${owner} in your summary when they are back.`, { config });
    } else if (data.warned !== window) {
      data.offer = { window, at: iso(at) };
      data.warned = window;
      done.offered = true;
      report('session_spare', `${facts} ${owner} is here: the app offers "Spend all until ${clock(window)}" (it goes back to ${sessionWords(session.configured)} by itself after the renewal) and "Not now". Recommended when the queue has work worth doing; tell ${owner} in one line if it helps.`, { config });
    }
  }
  if (JSON.stringify(data) !== before) writeJson(file, data);
  return { ...done, forecast: f };
}

/** Every minute: checkSpending for each account, each with its own usage, samples, boost and offer. */
export function checkAllSpending({ config = loadConfig(), at = Date.now(), runs = listRuns(), items = null } = {}) {
  return listAccounts(config).map(account => ({ account: account.id, ...checkSpending({ config, account, at, runs, items }) }));
}

/**
 * Changes the session (the app's Usage section, "cli.mjs autopilot --session"): any of { mode ("save", "normal",
 * "all"), parallel (1 to 4), pause (a share from 0.05 to 1, or null/"off": only the safety margin) }, saved in
 * "max_parallel" and "limits.pause_at_5h_window" and read again on every check (no restart). { boost: true } spends
 * all until the window renews, { boost: false } ends it now; { dismiss: true } is "not now" until the renewal. The
 * owner's own settings end a boost. Each change is kept with who made it ("by"). Returns sessionNow().
 */
export function changeSession(body = {}, { config = loadConfig(), account = findAccount(config, body.account), by = 'owner', save = saveConfig, file = spendingFile(account), usage = readUsage(account), at = Date.now(), note = noteChange } = {}) {
  if (account.missing) throw new Error(t('Unknown Claude account: {id}', { id: account.id }));
  // an account listed in "accounts" keeps its own session settings in its entry; with no list, the general ones
  const entry = accountEntry(config, account);
  const data = readSpending(file);
  const before = JSON.stringify(data);
  const window = current(usage.five_hour, at) ? usage.five_hour.resets ?? null : null;
  let parallel;
  let pause;
  if (body.mode !== undefined) {
    if (!Object.hasOwn(SESSION_MODES, body.mode)) throw new Error(t('The session mode is save, normal or all.'));
    ({ parallel, pause } = SESSION_MODES[body.mode]);
  }
  if (body.parallel !== undefined) {
    const n = Number(body.parallel);
    if (body.parallel === '' || !Number.isInteger(n) || n < 1 || n > MAX_AT_ONCE) throw new Error(t('Runs at a time: a whole number from 1 to {max}.', { max: MAX_AT_ONCE }));
    parallel = n;
  }
  if (body.pause !== undefined) {
    const off = body.pause === null || body.pause === false || String(body.pause).trim().toLowerCase() === 'off';
    const n = Number(body.pause);
    if (!off && (body.pause === '' || !Number.isFinite(n) || n < 0.05 || n > 1)) throw new Error(t('The session pause is a share from 0.05 to 1, such as 0.85, or off.'));
    pause = off ? null : n;
  }
  const changes = entry && manyAccounts(config) ? { account: account.id } : {};
  let dirty = false;
  if (parallel !== undefined && parallel !== configuredParallel(config, account)) {
    changes.max_parallel = [configuredParallel(config, account), parallel];
    if (entry) entry.max_parallel = parallel;
    else config.max_parallel = parallel;
    dirty = true;
  }
  // saved as given (off is null), even when it pauses where it did: "save" shows no early pause
  const savedPause = entry ? entry.pause_at_5h_window : config.limits?.pause_at_5h_window;
  if (pause !== undefined && savedPause !== pause) {
    if (pause !== configuredPause(config, account)) changes.pause_at_5h_window = [configuredPause(config, account), pause];
    if (entry) entry.pause_at_5h_window = pause;
    else config.limits = { ...config.limits, pause_at_5h_window: pause };
    dirty = true;
  }
  const ending = () => {
    if (!data.boost) return;
    changes.session_boost = [data.boost.until, null];
    delete data.boost;
    // not again by itself in this window
    if (window) data.dismissed = window;
  };
  if (body.boost === true) {
    if (!window) throw new Error(t('The session is not measured yet: there is no renewal to spend until.'));
    if (!activeBoost(data, at)) {
      data.boost = { until: window, by, at: iso(at), from: sessionMode(configuredParallel(config, account), configuredPause(config, account)) };
      changes.session_boost = [null, window];
    }
    delete data.offer;
    data.warned = window;
  } else if (body.boost === false || body.mode !== undefined || changes.max_parallel || changes.pause_at_5h_window) ending();
  if (body.dismiss === true && window) {
    data.dismissed = window;
    delete data.offer;
  }
  if (dirty) save(config);
  if (JSON.stringify(data) !== before) writeJson(file, data);
  if (Object.keys(changes).some(k => k !== 'account')) note(by, changes);
  return sessionNow(config, data, at, account);
}

// What the app's Undo of a session change puts back from the account's spending file (src/modeundo.mjs).
const UNDONE_KEYS = ['boost', 'dismissed', 'offer', 'warned'];

/**
 * The session's settings as saved (src/modeundo.mjs): runs at once and the pause as written in the account's entry
 * or the general settings ({ value }, or null when not written), and the boost, "not now" and offer of its file.
 */
export function sessionSnapshot(config = loadConfig(), account = defaultAccount(config)) {
  const entry = accountEntry(config, account);
  const written = (from, key) => (from && Object.hasOwn(from, key) ? { value: from[key] } : null);
  const data = readSpending(spendingFile(account));
  return {
    parallel: written(entry ?? config, 'max_parallel'),
    pause: written(entry ?? config.limits, 'pause_at_5h_window'),
    data: Object.fromEntries(UNDONE_KEYS.filter(k => Object.hasOwn(data, k)).map(k => [k, data[k]])),
  };
}

/** The app's Undo of a session change: "before" (sessionSnapshot) comes back exactly, recorded with who undid it. */
export function restoreSession(before, { config = loadConfig(), account = defaultAccount(config), by = 'owner', save = saveConfig, note = noteChange } = {}) {
  const entry = accountEntry(config, account);
  const was = { parallel: configuredParallel(config, account), pause: configuredPause(config, account) };
  const put = (to, key, saved) => (saved ? (to[key] = saved.value) : delete to[key]);
  put(entry ?? config, 'max_parallel', before.parallel);
  if (entry) put(entry, 'pause_at_5h_window', before.pause);
  else if (before.pause || config.limits) put((config.limits = { ...config.limits }), 'pause_at_5h_window', before.pause);
  save(config);
  const file = spendingFile(account);
  const data = readSpending(file);
  const boost = data.boost?.until ?? null;
  for (const key of UNDONE_KEYS) {
    if (Object.hasOwn(before.data, key)) data[key] = before.data[key];
    else delete data[key];
  }
  writeJson(file, data);
  const changes = entry && manyAccounts(config) ? { account: account.id } : {};
  if (was.parallel !== configuredParallel(config, account)) changes.max_parallel = [was.parallel, configuredParallel(config, account)];
  if (was.pause !== configuredPause(config, account)) changes.pause_at_5h_window = [was.pause, configuredPause(config, account)];
  if (boost !== (data.boost?.until ?? null)) changes.session_boost = [boost, data.boost?.until ?? null];
  if (Object.keys(changes).some(k => k !== 'account')) note(by, changes);
  return sessionNow(config, data, Date.now(), account);
}

/** For the app's Usage section: the session now, its modes, the estimate and the offer standing, if any. */
export function spendingStatus(config = loadConfig(), { account = defaultAccount(config), usage = readUsage(account), runs = listRuns(), items = null, data = readSpending(spendingFile(account)), at = Date.now() } = {}) {
  const many = manyAccounts(config);
  const mine = many ? runs.filter(r => projectAccount(config, r.project).id === account.id) : runs;
  const session = sessionNow(config, data, at, account);
  const running = mine.filter(r => r.status === 'running').length;
  const week = weekHolds(config, usage, at, account);
  const f = forecast({ usage, samples: data.samples, session, running, capacity: week ? 0 : projectsWithWork(config, mine, items, undefined, undefined, many ? account : null), runPace: data.run_pace ?? null, at });
  return {
    account: { id: account.id, name: account.name, default: !!account.default },
    session, modes: SESSION_MODES, safety: SAFETY, spend_to: SPEND_TO, max: MAX_AT_ONCE, week_holds: week,
    forecast: f && { used: f.used, resets: f.resets, minutes: f.minutes, pace: f.pace, left: f.left, all: f.all, near: f.near, worth: f.worth },
    offer: week ? null : (o => (o && many ? { ...o, account: account.id, accountName: account.name } : o))(offerNow(data, session, f)),
  };
}

/**
 * The accounts' panel in Usage: for each account, its usage (the 5-hour window and the week, with their renewals), its
 * session (mode, runs at once, pause, boost), the estimate of what will be left, the offer standing, its week pause
 * and its projects. With one account, a list of one.
 */
export function accountsStatus(config = loadConfig(), { runs = listRuns(), items = null, at = Date.now() } = {}) {
  return listAccounts(config).map(account => {
    const usage = readUsage(account);
    // a window past its renewal with no reading since shows as expired, not as its old share (shownUsage)
    const shown = shownUsage(usage, at);
    const status = spendingStatus(config, { account, usage, runs, items, at });
    const limits = effectiveLimits(config, undefined, at, account);
    return {
      id: account.id, name: account.name, default: !!account.default, own: !!account.configDir,
      projects: Object.keys(config.projects ?? {}).filter(id => projectAccount(config, id).id === account.id),
      usage: { five_hour: shown.five_hour ?? null, seven_day: shown.seven_day ?? null, updated: usage.updated ?? null, status: usage.status ?? null },
      week_pause: limits.pause_at_plan_week ?? null,
      credit: creditNow(account, { at }), // an API account's monthly credit; null for a plan's
      running: (manyAccounts(config) ? runs.filter(r => projectAccount(config, r.project).id === account.id) : runs).filter(r => r.status === 'running').length,
      ...status,
    };
  });
}

/** The session's line for the manager's situation and "cli.mjs autopilot": its mode, a boost and the estimate. */
export function sessionLine(config = loadConfig(), { account, usage, runs = listRuns(), items = null, data, at = Date.now() } = {}) {
  // several accounts: one line each, named (each account's session is its own; an API account has no window)
  if (!account && manyAccounts(config)) return listAccounts(config).filter(a => !a.api).map(a => sessionLine(config, { account: a, runs, items, at })).join('\n');
  account ??= defaultAccount(config);
  usage ??= readUsage(account);
  data ??= readSpending(spendingFile(account));
  const owner = config.owner || 'the owner';
  const s = sessionNow(config, data, at, account);
  const status = spendingStatus(config, { account, usage, runs, items, data, at });
  const f = status.forecast;
  const mode = s.boost
    ? `"all" until it renews at ${clock(s.boost.until)} (${s.boost.by === 'away' ? `set by Chiefmate while ${owner} was away` : `${owner}'s choice`}): ${s.parallel} run(s) at a time, pausing at ${pct(s.limit)}; then back to ${sessionWords(s.configured)}`
    : sessionWords(s);
  const all = status.week_holds ? "the plan's week is at its pause, so spending all would change nothing until it resets"
    : f?.all.runs ? `spending all (${f.all.runs} run(s) at once) would leave about ${pct(f.all.left)}` : 'spending all would change nothing now: the crew has no work queued';
  const estimate = f
    ? `Estimated: at ${pct(f.used)}${f.pace != null ? `, spending ${pct(f.pace)} an hour over the last hour,` : ''} with ${f.minutes} min to its renewal at ${clock(f.resets)}, about ${pct(f.left)} of it will be left unused; ${all}.`
    : 'Estimated: not measured yet (the next run reports it).';
  const offer = status.offer ? ` Spending all until ${clock(status.offer.until)} was offered to ${owner} in the app; they haven't answered.` : '';
  const whose = manyAccounts(config) ? ` of the Claude account ${accountLabel(account)}` : '';
  return `Session (the 5-hour window)${whose}: ${mode}. ${estimate}${offer}`;
}

let checking = false;
export function startSpending() {
  const tick = () => {
    if (checking) return;
    checking = true;
    try {
      checkAllSpending();
    } catch (error) {
      console.error('Spending:', error.message);
    } finally {
      checking = false;
    }
  };
  setInterval(tick, 60_000);
  tick();
}
