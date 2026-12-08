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
  // A folder that is not a worktree (no .git: a "worktree add" that broke halfway, or one cut off by hand) is never
  // Chiefmate's to remove: "stray" says so, and the owner deletes it once nothing in it is wanted.
  if (!isWorktree(dir)) return { removed: false, files: [], stray: true, why: t('it is not a worktree of the project') };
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
  run.front.kept = { at: now(), files: result.files?.length ?? 0, why: result.why ?? null, ...(result.stray ? { stray: true } : {}) };
  if (result.stray) return t('The own copy of the parallel front in {path} is not a worktree of the project: Chiefmate does not remove it. Delete the folder once nothing in it is wanted.', { path: frontDir(run.project, run.id, root) });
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

// ---------- The warning of files in common: a parallel front and the other runs of its project ----------
// Only a warning: nothing is held or refused for it. A merge that conflicts later goes through the conflict fix that
// already exists (src/merge.mjs).

/** The runs of a project whose branch may already touch files: going on, paused, or waiting halfway through their work. */
const atWork = run => ['running', 'paused'].includes(run.status) || (run.status === 'waiting' && !!run.started);

/** A run's base branch: the one it started from, else its project's main branch. */
const baseOf = (run, config) => run.base || config?.projects?.[run.project]?.main_branch || 'main';

// The files each branch touches (git diff --name-only origin/<base>...<branch>), by project, base and branch, kept a
// minute: read in the background for the app's state and the manager's situation, at once for a mark.
const TOUCHED_TTL = 60_000;
const MAX_TOUCHED = 2000;
const touchedCache = new Map();

async function readTouched(dir, base, branch) {
  if (!branch || !existsSync(path.join(dir, '.git'))) return [];
  const r = await exec('git', ['diff', '--name-only', `origin/${base}...${branch}`], dir, { maxMinutes: 1 });
  // no such branch yet (a run that has not started), or no base: nothing touched
  if (r.code !== 0) return [];
  return r.output.split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, MAX_TOUCHED);
}

const touchedKey = (run, config, root) => [path.join(root, run.project), baseOf(run, config), run.branch ?? ''].join('\n');

/**
 * The files a run's branch touches, as last read (null when not read yet); a reading older than a minute is renewed
 * in the background. Never waits, never throws.
 */
export function touchedNow(run, config, root = WORKSPACES) {
  const key = touchedKey(run, config, root);
  const kept = touchedCache.get(key);
  if (!kept || (!kept.pending && Date.now() - kept.at > TOUCHED_TTL)) {
    const entry = { at: kept?.at ?? 0, files: kept?.files ?? null, pending: true };
    touchedCache.set(key, entry);
    readTouched(path.join(root, run.project), baseOf(run, config), run.branch)
      .then(files => touchedCache.set(key, { at: Date.now(), files, pending: false }))
      .catch(() => touchedCache.set(key, { at: Date.now(), files: entry.files ?? [], pending: false }));
  }
  return kept?.files ?? null;
}

/** The files a run's branch touches, read now (and kept for touchedNow). */
export async function touchedFiles(run, config, root = WORKSPACES) {
  const files = await readTouched(path.join(root, run.project), baseOf(run, config), run.branch).catch(() => []);
  touchedCache.set(touchedKey(run, config, root), { at: Date.now(), files, pending: false });
  return files;
}

// A word that names a file or a folder of the project: "src/queue.mjs", "src/queue.mjs:344", "ui/", "README.md".
const FILE_EXT = /\.(?:m?[jt]sx?|cjs|json|md|css|s[ac]ss|html?|py|rb|go|rs|java|kt|php|sh|ps1|ya?ml|toml|txt|svg|vue|svelte|sql)$/i;

/**
 * The paths a run's text names (its title, summary and instruction): words with a "/" or a file's extension, without
 * addresses, options or absolute paths. At most 100.
 */
export function citedPaths(run) {
  const text = [run?.title, run?.summary, run?.instruction].filter(v => typeof v === 'string').join('\n').slice(0, 40_000);
  const found = new Set();
  for (const raw of text.split(/[\s`'"“”‘’()[\]{}<>|,;*]+/)) {
    const word = raw.replace(/\\/g, '/').replace(/^\.\//, '').replace(/(?::\d+(?:-\d+)?|~\d+)$/, '').replace(/[.:!?]+$/, '');
    if (!word || word.length > 200 || /^[-#@$~]/.test(word) || /:\/\/|^[a-z]:\//i.test(word) || word.startsWith('/')) continue;
    if (word.includes('..')) continue;
    if (!(word.includes('/') ? /^[\w.@-]+(?:\/[\w.@-]+)*\/?$/.test(word) : FILE_EXT.test(word) && /^[\w.@-]+$/.test(word))) continue;
    found.add(word);
    if (found.size >= 100) break;
  }
  return [...found];
}

/** Whether a path the text names is a file touched: the same, the same file by a shorter path, or a folder it is in. */
const names = (cited, file) => file === cited || file.endsWith(`/${cited}`) || (cited.endsWith('/') && (file.startsWith(cited) || file.includes(`/${cited}`)));

/**
 * The files a parallel front (run) may have in common with the other runs of its project at work (going on, paused
 * or halfway): what its branch already touches, and the paths its text names, against what their branches touch.
 * touched: run → its files (touchedNow or a read already made), null for unknown. Returns [{ id, title, status,
 * files }], each with at most 20 files and their count; [] with nothing in common.
 */
export function overlapOf(run, runs, touched) {
  const mine = new Set(touched(run) ?? []);
  const cited = citedPaths(run);
  const found = [];
  for (const other of runs) {
    if (other.id === run.id || other.project !== run.project || !atWork(other)) continue;
    const common = (touched(other) ?? []).filter(f => mine.has(f) || cited.some(c => names(c, f)));
    if (common.length) found.push({ id: other.id, title: other.title, status: other.status, files: common.slice(0, 20), count: common.length });
  }
  return found;
}

/** The overlap of a run just marked, read now (overlapOf with the branches read at once). */
export async function overlapNow(run, runs, config, root = WORKSPACES) {
  const others = runs.filter(r => r.id !== run.id && r.project === run.project && atWork(r));
  if (!others.length) return [];
  const read = new Map();
  for (const r of [run, ...others]) read.set(r.id, await touchedFiles(r, config, root));
  return overlapOf(run, runs, r => read.get(r.id) ?? null);
}

/** The overlap in one line for the manager and the command line ("" with none). */
export function overlapText(overlap) {
  if (!overlap?.length) return '';
  return `FILES IN COMMON (a warning, nothing is held): ${overlap.map(o => `with "${o.title}" [${o.id}] (${o.status}): ${o.files.join(', ')}${o.count > o.files.length ? ` and ${o.count - o.files.length} more` : ''}`).join('; ')}. If both are merged, the second may conflict: Chiefmate's conflict fix takes it then`;
}

/**
 * The parallel fronts for the app, the manager and the command line: every run marked or in a copy of its own that has
 * not ended (who marked it and why, its project's max_fronts, its own copy, the files it may have in common with the
 * others), and the own copies kept after their run ended for something left uncommitted. ended: runEnded.
 */
export function frontsView(runs, config, { ended, touched = r => touchedNow(r, config), root = WORKSPACES } = {}) {
  const live = runs.filter(r => !ended(r) && (frontMark(r) || inFront(r)));
  const kept = runs.filter(r => ended(r) && r.front?.kept && !r.front.removed && existsSync(frontDir(r.project, r.id, root)));
  return {
    runs: live.map(r => ({
      id: r.id, title: r.title, project: r.project, status: r.status, by: r.front.by ?? null, reason: r.front.reason ?? null, at: r.front.at ?? null,
      own: inFront(r), max: maxFronts(config, r.project), overlap: overlapOf(r, runs, touched),
    })),
    kept: kept.map(r => ({ id: r.id, title: r.title, project: r.project, dir: frontDir(r.project, r.id, root), why: r.front.kept.why ?? null, files: r.front.kept.files ?? 0, at: r.front.kept.at, stray: !!r.front.kept.stray })),
  };
}

/**
 * The parallel fronts in lines, for the manager's situation and the command line's status (view: frontsView). who: the
 * words for who marked it ({ owner, manager }). Nothing with no front: the lines are as before.
 */
export function frontLines(view, { owner = 'the owner', manager = 'the manager' } = {}) {
  const lines = [];
  if (view?.runs?.length) {
    const one = f => `"${f.title}" [${f.id}] (project ${f.project}, ${f.status}${f.by ? `, marked by ${f.by === 'owner' ? owner : manager}` : ''}${f.reason ? `, why: ${f.reason}` : ''}; up to ${f.max} ${f.max === 1 ? 'run' : 'runs'} of its project at once (max_fronts)${f.max === 1 ? ', so it waits for its project like any run' : ''}${f.own ? '; in a copy of its own' : ''}${f.overlap.length ? `; ${overlapText(f.overlap)}` : ''})`;
    lines.push(`Parallel fronts (each marked by hand, never by default): ${view.runs.map(one).join('; ')}.`);
  }
  if (view?.kept?.length) {
    const [stray, held] = [view.kept.filter(k => k.stray), view.kept.filter(k => !k.stray)];
    const one = k => `"${k.title}" [${k.id}] in ${k.dir}${k.stray ? '' : ` (${k.why ?? 'changes not committed'})`}`;
    if (held.length) lines.push(`Parallel fronts' own copies kept after their run ended, with work not committed: ${held.map(one).join('; ')}. Chiefmate removes each one at its next start once nothing is left uncommitted.`);
    if (stray.length) lines.push(`Parallel fronts' folders that are not worktrees of their project (Chiefmate never removes them; the owner deletes each one once nothing in it is wanted): ${stray.map(one).join('; ')}.`);
  }
  return lines;
}
