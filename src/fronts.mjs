// Parallel fronts: a second run of one project at the same time, only when the owner or the manager marks it
// (run.front, markFront in src/queue.mjs). By default a project runs one run at a time, which is what keeps the account's
// use in check with a queue that is never empty; a mark lets one run start while another of its project goes on, up to
// the project's "max_fronts" (2 by default; 1 turns it off), and always within max_parallel and its account's room.
// A marked run works in the project's working copy when that copy is free; when it is not (a run going on there, or a
// paused run keeping it), it gets a copy of its own: a git worktree of the project's clone in
// workspaces/.fronts/<project>/<run>, on its own branch. Once the run ends with everything committed, that worktree is
// removed (its branch stays: the pull request comes from it); with anything uncommitted, it stays, and says so.
import { existsSync, readdirSync, rmdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { t } from './i18n.mjs';
import { ensureDir, now, WORKSPACES } from './util.mjs';
import { FRONTS, frontDir, gitHalfway, installSetup, pendingChanges, run as exec } from './workspace.mjs';

/** The mark of a parallel front ({ by: "owner" | "manager", at, reason? }), or null. */
export const frontMark = run => (run?.front?.by ? run.front : null);

/** Whether a run works in a copy of its own (run.front.dir): it keeps it until it ends, marked or not. */
export const inFront = run => !!run?.front?.dir;

/** How many runs of a project may go on at once when one of them is marked: "max_fronts" (a whole number, 1 or more), else 2. */
export function maxFronts(config, project) {
  const n = Number(config?.projects?.[project]?.max_fronts);
  return Number.isInteger(n) && n >= 1 ? n : 2;
}

/**
 * Whether a run may start while another run of its project goes on: marked, or already working in its own copy, in a
 * project that allows more than one run at once.
 */
export const mayJoin = (run, config) => (!!frontMark(run) || inFront(run)) && maxFronts(config, run.project) > 1;

/**
 * How many runs a project's work could keep going at once (runs: its runs going on or that may start): one, or with
 * marked ones, one more for each, up to max_fronts. For the forecast of the account's use (src/spending.mjs).
 */
export function frontUnits(runs, config) {
  const marked = runs.filter(r => frontMark(r) || inFront(r)).length;
  return marked ? Math.max(1, Math.min(runs.length, maxFronts(config, runs[0]?.project), 1 + marked)) : 1;
}

async function git(dir, args, { signal, maxMinutes = 5 } = {}) {
  const r = await exec('git', args, dir, { signal, maxMinutes });
  signal?.throwIfAborted();
  if (r.code !== 0) throw new Error(t('git {command} failed: {output}', { command: args.join(' '), output: r.output.trim().slice(0, 500) }));
  return r.output.trim();
}

const empty = dir => {
  try {
    return !readdirSync(dir).length;
  } catch {
    return true;
  }
};

/** Whether a folder is a worktree's own: its .git is a file pointing to the clone, never a clone of its own. */
const isWorktree = dir => {
  try {
    return statSync(path.join(dir, '.git')).isFile();
  } catch {
    return false;
  }
};

/**
 * Opens a marked run's own copy: a worktree of the project's clone at frontDir, on the run's branch made afresh from
 * its base as it is on origin now, its dependencies installed (the project's "setup"). The project's working copy
 * itself is never touched: the worktree is added from it, and only origin's refs are fetched there. Returns its folder.
 */
export async function openFront({ projectId, project, id, base, branch, onStep = () => {}, signal, root = WORKSPACES }) {
  const main = path.join(root, projectId);
  if (!existsSync(path.join(main, '.git'))) throw new Error(t("The project's working copy isn't there yet: a parallel front starts from it."));
  const dir = frontDir(projectId, id, root);
  onStep(t('Preparing a copy of its own (parallel front)'));
  await git(main, ['worktree', 'prune']);
  await git(main, ['fetch', 'origin', '--prune'], { signal, maxMinutes: 20 });
  if (existsSync(dir)) {
    if (!empty(dir)) throw new Error(t('The folder {path} already has files: the parallel front was not opened over them.', { path: dir }));
    rmdirSync(dir);
  }
  ensureDir(path.dirname(dir));
  // --no-track: like a branch made in the working copy, it follows nothing until its push (src/workspace.mjs openPullRequest)
  await git(main, ['worktree', 'add', '--no-track', '-B', branch, dir, `origin/${base}`], { signal });
  await installSetup(dir, project, onStep, { signal });
  return dir;
}

/**
 * A run resuming in its own copy that is gone (removed after it ended, or deleted by hand): made again from its branch,
 * which has its commits. Returns whether it was made again.
 */
export async function reopenFront({ projectId, project, id, branch, onStep = () => {}, root = WORKSPACES }) {
  const dir = frontDir(projectId, id, root);
  if (isWorktree(dir)) return false;
  const main = path.join(root, projectId);
  if (!existsSync(path.join(main, '.git'))) throw new Error(t("The project's working copy isn't there yet: a parallel front starts from it."));
  onStep(t('Making its own copy again from its branch (parallel front)'));
  await git(main, ['worktree', 'prune']);
  if (existsSync(dir)) {
    if (!empty(dir)) throw new Error(t('The folder {path} already has files: the parallel front was not opened over them.', { path: dir }));
    rmdirSync(dir);
  }
  ensureDir(path.dirname(dir));
  await git(main, ['worktree', 'add', dir, branch]);
  await installSetup(dir, project, onStep);
  return true;
}

/**
 * Removes the own copy of a run that ended, only with nothing in it left uncommitted (changes, new files, or a Git
 * operation halfway: files ignored by git, such as installed packages and the scratch folder, don't count). Its branch
 * stays. Only a worktree in workspaces/.fronts is ever removed, by git itself (which never removes a clone's own copy
 * nor one with changes); never the project's working copy, a "Work now" copy or the owner's clone.
 * Returns { removed: true }, { gone: true } (already gone) or { removed: false, files, why }.
 */
export async function closeFront(run, { root = WORKSPACES, beforeRemove = () => {} } = {}) {
  const dir = frontDir(run.project, run.id, root);
  if (!existsSync(dir)) return { gone: true };
  if (!isWorktree(dir)) return { removed: false, files: [], why: t('it is not a worktree of the project') };
  let files;
  let half;
  try {
    files = await pendingChanges(dir);
    half = await gitHalfway(dir);
  } catch (error) {
    return { removed: false, files: [], why: error.message };
  }
  if (files.length || half) return { removed: false, files, why: half ? t('a Git {operation} is halfway', { operation: half.operation ?? t('operation') }) : t('changes not committed') };
  beforeRemove(dir);
  const main = path.join(root, run.project);
  try {
    // without --force, git refuses a worktree with changes or new files, should any have come in meanwhile
    await git(main, ['worktree', 'remove', dir]);
    await git(main, ['worktree', 'prune']);
  } catch (error) {
    return { removed: false, files: [], why: error.message };
  }
  if (empty(path.dirname(dir))) {
    try {
      rmdirSync(path.dirname(dir));
    } catch {
      // another front of the project came in meanwhile
    }
  }
  return { removed: true };
}

/** What closeFront did, recorded in the run (run.front): removed (when), or kept with why and how many files. */
export function noteClosed(run, result, root = WORKSPACES) {
  if (!run.front || result.gone) return null;
  if (result.removed) {
    delete run.front.kept;
    run.front.removed = now();
    return null;
  }
  run.front.kept = { at: now(), files: result.files?.length ?? 0, why: result.why ?? null };
  return t('Its own copy (parallel front) was kept in {path}: {why} ({count} {count:file|files}). Commit or discard them there; it is removed once nothing is left uncommitted.', {
    path: frontDir(run.project, run.id, root), why: result.why ?? t('changes not committed'), count: run.front.kept.files,
  });
}

/**
 * The fronts in workspaces/.fronts: [{ project, id, dir }]. Each one belongs to the run named by its folder.
 */
export function listFronts(root = WORKSPACES) {
  const base = path.join(root, FRONTS);
  const found = [];
  const folders = dir => {
    try {
      return readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
    } catch {
      return [];
    }
  };
  for (const project of folders(base)) for (const id of folders(path.join(base, project))) found.push({ project, id, dir: path.join(base, project, id) });
  return found;
}

/**
 * At the server's start: the fronts of runs that ended and were left behind (Chiefmate stopped before removing them)
 * are removed, with the same rule (closeFront: only with nothing uncommitted). A front whose run is unknown or has not
 * ended stays. runOf: reads a run; save: keeps what was done in it. Never throws. Returns { removed, kept }.
 */
export async function sweepFronts({ runOf, save = () => {}, ended, root = WORKSPACES, log = () => {} }) {
  const result = { removed: [], kept: [] };
  for (const f of listFronts(root)) {
    try {
      const run = runOf(f.id);
      if (!run || run.project !== f.project || !ended(run)) continue;
      const closed = await closeFront(run, { root });
      const line = noteClosed(run, closed, root);
      if (run.front) save(run);
      if (closed.removed) result.removed.push(f.id);
      else if (!closed.gone) {
        result.kept.push(f.id);
        if (line) log(line);
      }
    } catch (error) {
      log(error.message);
    }
  }
  return result;
}
