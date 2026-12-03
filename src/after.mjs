// A run that depends on another ("after": the ids of the runs it waits for, from --after): it starts only once the work
// of each one is in, or is known not to come. Obeyed by the queue (src/queue.mjs) and by who counts what may start now
// (src/spending.mjs, src/windowreset.mjs, src/autopilot.mjs, src/watch.mjs).
import { t } from './i18n.mjs';
import { readRun } from './store.mjs';
import { clip } from './util.mjs';

/**
 * Where a run waited for stands: "going" (in the queue, paused or at work), "failed" (stopped: it may be resumed) or
 * "delivery" (its pull request, or the branch delivered, neither merged nor discarded yet), each with the run; else over:
 * "merged", "discarded", "canceled", "nothing" (it ended with no changes) or "gone" (no record of it). One whose pull
 * request was closed for a newer run's counts as that run. find: reads a run by its id.
 */
export function afterState(id, find = readRun, seen = new Set()) {
  const run = find(id);
  if (!run || seen.has(id)) return { state: 'gone', over: true, id };
  seen.add(id);
  const is = (state, over) => ({ state, over, id, title: run.title ?? id });
  if (run.merged) return is('merged', true);
  if (run.discarded) return run.discarded.replacedBy ? afterState(run.discarded.replacedBy, find, seen) : is('discarded', true);
  if (run.status === 'canceled') return is('canceled', true);
  if (run.status === 'failed') return is('failed', false);
  if (run.status !== 'done') return is('going', false);
  return run.pullRequest || run.delivered ? is('delivery', false) : is('nothing', true);
}

/**
 * The runs a run of the queue still waits for: [{ run, title, state }]. None once its working copy was prepared: a run
 * that started never waits again.
 */
export function afterWaits(run, find = readRun) {
  if (run?.prepared || !run?.after?.length || !['queued', 'waiting'].includes(run.status)) return [];
  return run.after.map(id => afterState(id, find)).filter(x => !x.over).map(x => ({ run: x.id, title: x.title, state: x.state }));
}

const ids = value => (Array.isArray(value) ? value : String(value ?? '').split(',')).map(x => String(x).trim()).filter(x => x && x !== 'none');

/**
 * The ids given to wait for (--after <run>[,<run>]; "none" for none), each checked: it exists, and doesn't wait for this
 * run itself (own: its id, when it has one already).
 */
export function parseAfter(value, own = null, find = readRun) {
  const list = [...new Set(ids(value))];
  const reaches = (id, seen = new Set()) => id === own || (!seen.has(id) && !!seen.add(id) && (find(id)?.after ?? []).some(x => reaches(x, seen)));
  for (const id of list) {
    if (!/^[\w.-]+$/.test(id) || !find(id)) throw new Error(t('The run to wait for was not found: {id}', { id: clip(id, 80) }));
    if (own && reaches(id)) throw new Error(t('{id} waits for this run: each would wait for the other.', { id }));
  }
  return list;
}

const WAITING = {
  going: 'it has not ended yet',
  failed: 'it FAILED: resume or retry it, cancel it, or drop this wait',
  delivery: 'its work is neither merged nor discarded yet',
};

/** Why a run waits for others, for the manager (waits: afterWaits), or ''. */
export const afterText = waits => (waits?.length ? `WAITS for the work of ${waits.map(w => `"${w.title}" [${w.run}] (${WAITING[w.state]})`).join(' and ')} to come in (--after)` : '');

// Merged in the owner's clone (merged.how "local"): the team's working copy may not have it yet.
const MERGED_LOCALLY = "its work was merged in the owner's clone and may not be in this working copy yet: check git log before counting on it";

const OUTCOME = {
  merged: 'its work was merged',
  discarded: "its work was discarded: don't count on it",
  canceled: "it was canceled: don't count on its work",
  nothing: 'it ended with no changes',
  gone: 'it is no longer on record',
};

/** What the steps of a run that waited for others are told of each one, or ''. */
export function afterNote(run, find = readRun) {
  if (!run?.after?.length) return '';
  const lines = run.after.map(id => {
    const x = afterState(id, find);
    return `- ${x.id}${x.title ? ` "${x.title}"` : ''}: ${!x.over ? 'its work is not merged now' : x.state === 'merged' && find(x.id).merged.how === 'local' ? MERGED_LOCALLY : OUTCOME[x.state]}`;
  });
  return `This run was queued to start after the work of:\n${lines.join('\n')}`;
}

/** The runs still in the queue that wait for a run, for the news of its failure, or ''. runs: the records. */
export function waitedBy(id, runs, find = readRun) {
  const waiting = runs.filter(r => afterWaits(r, find).some(w => w.run === id));
  return waiting.length ? ` In the queue, waiting for its work (--after): ${waiting.map(r => `"${r.title}" [${r.id}]`).join(', ')}; resume or retry this run, cancel it, or drop their wait (edit <run> --after none).` : '';
}
