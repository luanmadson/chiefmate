// The Undo of the owner's switches in the app ("Done: Away mode on · Undo"): away mode, the focus, the session's and
// the week's usage modes, the autopilot and a queued run's hold. A change made from the app keeps the state before it
// for KEEP_MS, in memory (a restart forgets it); the undo puts that exact state back through its module, unless
// something changed it again since: then it is refused and nothing is touched. The decisions on cards have their own
// undo, on record (undoDecision in src/decisions.mjs).
import { randomBytes } from 'node:crypto';
import { findAccount } from './accounts.mjs';
import { restoreAutopilot } from './autopilot.mjs';
import { loadConfig } from './config.mjs';
import { t } from './i18n.mjs';
import { restoreAway } from './news.mjs';
import { holdRun } from './queue.mjs';
import { restoreSession, sessionSnapshot } from './spending.mjs';
import { restoreSteer, steerSnapshot } from './steer.mjs';
import { readRun, readState } from './store.mjs';

export const KEEP_MS = 5 * 60_000;
const kept = new Map();

// Each kind: read(key) the state now; write(before, key, by) puts it back; mark(state) what must not have changed since.
const KINDS = {
  away: { read: () => readState().away ?? null, write: before => restoreAway(before), mark: s => s && s.since },
  steer: { read: () => steerSnapshot(), write: (before, key, by) => restoreSteer(before, { by }) },
  autopilot: { read: () => loadConfig().autopilot ?? null, write: (before, key, by) => restoreAutopilot(before, { by }) },
  // key: the account's id; the offer and its warning move by themselves every minute, so they are not compared
  session: {
    read: key => (config => sessionSnapshot(config, findAccount(config, key)))(loadConfig()),
    write: (before, key, by) => (config => restoreSession(before, { config, account: findAccount(config, key), by }))(loadConfig()),
    mark: s => [s.parallel, s.pause, s.data.boost ?? null, s.data.dismissed ?? null],
  },
  // key: the run's id; it must still be in the queue
  hold: {
    read: key => (run => (['queued', 'waiting'].includes(run?.status) ? { onHold: run.onHold ?? null } : { gone: true }))(readRun(key)),
    write: (before, key) => holdRun(key, !!before.onHold, 'owner', before.onHold?.reason ?? null),
  },
};

const same = (kind, a, b) => {
  const mark = KINDS[kind].mark ?? (s => s);
  return JSON.stringify(mark(a)) === JSON.stringify(mark(b));
};

function prune(at = Date.now()) {
  for (const [id, entry] of kept) if (at - entry.at > KEEP_MS) kept.delete(id);
}

/** The state of a kind now (key: the account or the run), to keep before a change. */
export function modeBefore(kind, key = null) {
  if (!KINDS[kind]) throw new Error(`Unknown kind: ${kind}`);
  return KINDS[kind].read(key);
}

/** After a change: keeps "before" for its Undo and returns the Undo's id, or null when nothing changed. */
export function keepUndo(kind, before, key = null, at = Date.now()) {
  const after = modeBefore(kind, key);
  if (same(kind, before, after) && JSON.stringify(before) === JSON.stringify(after)) return null;
  prune(at);
  const id = `mode-${randomBytes(6).toString('hex')}`;
  kept.set(id, { kind, key, before, after, at });
  return id;
}

export const isModeUndo = id => String(id ?? '').startsWith('mode-');

/** The app's Undo: the state before the change comes back. Returns { undone, kind: "mode", mode }. */
export function undoMode(id, { by = 'owner', at = Date.now() } = {}) {
  prune(at);
  const entry = kept.get(String(id ?? ''));
  if (!entry) throw new Error(t('This change can no longer be undone: change it back by hand.'));
  if (!same(entry.kind, modeBefore(entry.kind, entry.key), entry.after)) {
    kept.delete(id);
    throw new Error(t('It changed again since: change it back by hand.'));
  }
  KINDS[entry.kind].write(entry.before, entry.key, by);
  kept.delete(id);
  return { undone: id, kind: 'mode', mode: entry.kind };
}
