// The Codex account's usage (src/accounts.mjs, codexAccount): the 5-hour window and the week of its plan, as Codex
// itself reports them in the sessions it writes in its folder (codexPlan in src/tools.mjs: the crew's steps and the
// owner's own). Kept as the Claude accounts' usage is (data/accounts/<id>/usage.json, src/store.mjs), so the same rules
// read it: the pauses before each step (src/runs.mjs), the queue's waits, the autopilot and the manager's lines.
import { codexHome, codexPlan } from './tools.mjs';
import { keepUsage, readUsage, shownUsage } from './store.mjs';

const FIVE_HOURS = 300;
const WEEK = 7 * 24 * 60;

/** A window of Codex's reading as a Claude account's: { used, resets, status } ("rejected" once all of it is used). */
const asWindow = w => (w ? { used: w.used, resets: w.resets, status: w.used >= 1 ? 'rejected' : 'allowed' } : null);

/**
 * Codex's reading (codexPlan: { plan, updated, windows: [{ minutes, used, resets }] }) as an account's usage: { updated,
 * status, five_hour, seven_day, plan, source: "codex" }, or null with no reading. The windows go by their length, else
 * by their order (the first the 5-hour one).
 */
export function codexUsage(reading) {
  if (!reading?.windows?.length) return null;
  const windows = reading.windows;
  const five = windows.find(w => w.minutes === FIVE_HOURS) ?? (windows[0]?.minutes === WEEK ? null : windows[0]);
  const week = windows.find(w => w.minutes === WEEK) ?? windows.find(w => w !== five) ?? null;
  const usage = { updated: reading.updated, five_hour: asWindow(five), seven_day: asWindow(week), plan: reading.plan ?? null, source: 'codex' };
  return { ...usage, status: [usage.five_hour, usage.seven_day].some(w => w?.status === 'rejected') ? 'rejected' : 'allowed' };
}

/**
 * The Codex account's usage now: Codex's latest reading in its folder, kept when it is newer than the one kept; else
 * the one kept. Where it can't be kept (a restricted environment, as the manager's on Codex), the reading still answers,
 * with "unsaved" (why) and the time of the one kept ("kept"). read and keep: codexPlan and keepUsage (the tests give their own).
 */
export function refreshCodexUsage(account, { read = codexPlan, keep = keepUsage } = {}) {
  if (!account?.codex) return readUsage(account);
  const kept = readUsage(account);
  const now = codexUsage(read(account.configDir ?? codexHome()));
  if (!now || (kept.updated && Date.parse(kept.updated) >= Date.parse(now.updated ?? ''))) return kept;
  try {
    keep(now, account);
  } catch (error) {
    return { ...now, unsaved: error.code ?? error.message, kept: kept.updated ?? null };
  }
  return now;
}

/**
 * The Codex account for the app's status bar: { id, name, standby, usage: { five_hour, seven_day, updated } } (a window
 * past its renewal with no reading since shows as expired: shownUsage), or null with no Codex account.
 */
export function codexStatus(account, { read = codexPlan, at = Date.now() } = {}) {
  if (!account?.codex) return null;
  const usage = shownUsage(refreshCodexUsage(account, { read }), at);
  return { id: account.id, name: account.name, standby: !!account.codex.standby, usage: { five_hour: usage.five_hour ?? null, seven_day: usage.seven_day ?? null, updated: usage.updated ?? null } };
}
