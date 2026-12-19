// Each project's working copy (workspaces/<project>): the crew works there, never in the folder you work in.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { t } from './i18n.mjs';
import { spawnBackground } from './background.mjs';
import { clip, ensureDir, slug, WORKSPACES } from './util.mjs';

/**
 * Runs a command and returns { code, output, stopped }. With shell, it accepts "npm ci" and the like. After maxMinutes
 * (stopped: "timeout"), or when signal aborts ("aborted"), it is stopped with every process it started.
 */
export function run(command, args, dir, { shell = false, maxMinutes = 20, signal } = {}) {
  return new Promise(resolve => {
    if (signal?.aborted) return resolve({ code: -1, output: '', stopped: 'aborted' });
    const launch = shell ? spawnBackground : spawn;
    const child = launch(command, args, { cwd: dir, shell, windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    let output = '';
    let stopped = null;
    let grace = null;
    const collect = d => (output = (output + d).slice(-20000));
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const finish = result => {
      clearTimeout(timer);
      clearTimeout(grace);
      signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };
    const stop = why => {
      if (stopped) return;
      stopped = why;
      if (why === 'timeout') output += `\n(stopped after ${maxMinutes} minutes)`;
      killTree(child);
      // A process left holding the output open must not keep the caller waiting.
      grace = setTimeout(() => finish({ code: -1, output, stopped }), 10_000);
    };
    const timer = setTimeout(() => stop('timeout'), maxMinutes * 60_000);
    const onAbort = () => stop('aborted');
    signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', error => finish({ code: -1, output: error.message, stopped }));
    child.on('close', code => finish({ code: stopped ? -1 : code, output, stopped }));
  });
}

/**
 * Ends a process and every process it started. On Windows, killing git alone leaves its helpers (git-remote-https,
 * which does the download) running, and they keep the output open, so the command never seemed to end.
 */
function killTree(child) {
  if (process.platform === 'win32' && child.pid) {
    spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill());
  } else {
    child.kill();
  }
}

/** git in dir; with signal, a command stopped by it throws its AbortError. */
async function gitRun(dir, args, { signal } = {}) {
  const r = await run('git', args, dir, { signal });
  signal?.throwIfAborted();
  if (r.code !== 0) throw new Error(t('git {command} failed: {output}', { command: args.join(' '), output: clip(r.output, 500) }));
  return r.output.trim();
}

const git = (dir, ...args) => gitRun(dir, args);

export const projectDir = id => path.join(WORKSPACES, id);

// A parallel front's own copy (src/fronts.mjs): a git worktree of the project's clone, workspaces/.fronts/<project>/<run>.
export const FRONTS = '.fronts';
const safe = name => String(name).replace(/[^\w.-]/g, '_');
export const frontDir = (project, id, root = WORKSPACES) => path.join(root, FRONTS, safe(project), safe(id));

/**
 * The copy a run works in: its parallel front's own (run.front.dir, src/fronts.mjs), else its project's working copy.
 * projectDir stays for what is the project's (its clone, its pull requests); this is the run's.
 */
export const runCopy = run => (run?.front?.dir ? frontDir(run.project, run.id) : projectDir(run.project));

/**
 * The branch a run starts from: the project's main_branch or, with "main_branch": "current", the branch
 * checked out right now in your own clone (local_clone), so the crew starts where you are working.
 */
export async function baseBranch(project) {
  if (project.main_branch && project.main_branch !== 'current') return project.main_branch;
  if (!project.local_clone) throw new Error(t('A project with "main_branch": "current" needs "local_clone".'));
  const r = await run('git', ['branch', '--show-current'], project.local_clone);
  const branch = r.output.trim();
  if (r.code !== 0 || !branch) throw new Error(t("Couldn't read the current branch of {path}.", { path: project.local_clone }));
  return branch;
}

/**
 * Makes the working copy match the base branch of its origin, and installs dependencies when they change.
 * signal (optional) stops it at once, such as for a pause for an update: it throws its AbortError, and the next call
 * starts over cleanly.
 */
export async function prepareWorkspace(id, project, base, onStep = () => {}, { signal } = {}) {
  ensureDir(WORKSPACES);
  const dir = projectDir(id);
  if (!existsSync(path.join(dir, '.git'))) {
    onStep(t('Downloading the project (first time)'));
    // Cloned beside its place and moved there once complete: a clone cut off leaves no half copy behind.
    const partial = `${dir}.partial`;
    rmSync(partial, { recursive: true, force: true, maxRetries: 5 });
    const filter = project.clone_filter ? [`--filter=${project.clone_filter}`] : [];
    // Your own clone lends the objects it has (git alternates): only what it lacks comes from the repository.
    const lend = project.local_clone && existsSync(project.local_clone) && path.resolve(project.local_clone) !== path.resolve(project.repository);
    const reference = lend ? ['--reference-if-able', project.local_clone] : [];
    const r = await run('git', ['clone', '-c', 'core.longpaths=true', ...reference, ...filter, project.repository, partial], WORKSPACES, { maxMinutes: 30, signal });
    signal?.throwIfAborted();
    if (r.code !== 0) throw new Error(t("Couldn't download the project: {output}", { output: clip(r.output, 500) }));
    if (existsSync(dir)) rmdirSync(dir); // an empty folder only: anything in it stops the copy here
    renameSync(partial, dir);
  }
  onStep(t('Updating the working copy'));
  // A git command cut off (a pause, a time limit) leaves its lock behind; no other git works in this copy meanwhile.
  rmSync(path.join(dir, '.git', 'index.lock'), { force: true });
  const step = (...args) => gitRun(dir, args, { signal });
  await step('fetch', 'origin', '--prune');
  await step('checkout', '-f', base);
  await step('reset', '--hard', `origin/${base}`);
  await step('clean', '-fd');
  await installSetup(dir, project, onStep, { signal });
  return dir;
}

/** Runs the project's "setup" (such as "npm ci") when the dependency lock file or the command itself changed. */
export async function installSetup(dir, project, onStep = () => {}, { signal } = {}) {
  if (!project.setup) return;
  const locks = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].map(f => path.join(dir, f)).filter(existsSync);
  const signature = createHash('sha1').update(project.setup + locks.map(f => readFileSync(f)).join('')).digest('hex');
  const marker = path.join(dir, 'node_modules', '.chiefmate-setup');
  if (existsSync(marker) && readFileSync(marker, 'utf8') === signature) return;
  onStep(t('Installing dependencies ({command})', { command: project.setup }));
  const r = await run(project.setup, [], dir, { shell: true, maxMinutes: 20, signal });
  signal?.throwIfAborted();
  if (r.code !== 0) throw new Error(t('"{command}" failed: {output}', { command: project.setup, output: clip(r.output, 500) }));
  if (existsSync(path.join(dir, 'node_modules'))) writeFileSync(marker, signature);
}

// ---------- A paused run's work, kept while it waits ----------

/** The ref that keeps a paused run's stash, so it survives even if the stash list is cleared. */
export const shelfRef = id => `refs/chiefmate/shelf/${id}`;

/**
 * Puts a paused run's uncommitted work (new files included) aside: a stash named after the run, also kept under
 * shelfRef. The working copy is left clean. Returns the stash commit, or null when there was nothing to keep.
 */
export async function shelveWork(dir, id) {
  if (!(await git(dir, 'status', '--porcelain'))) return null;
  await git(dir, 'stash', 'push', '--include-untracked', '-m', `chiefmate: paused run ${id}`);
  const commit = await git(dir, 'rev-parse', 'stash@{0}');
  await git(dir, 'update-ref', shelfRef(id), commit);
  return commit;
}

/**
 * Puts a paused run's work back (see shelveWork) on the working copy, which must be clean, then drops its stash and
 * ref. When it doesn't apply cleanly, the copy is cleaned again, the stash kept, and it throws. A copy with changes
 * already (the work put back just before a crash, say) is left as it is: it throws without applying or cleaning.
 */
export async function restoreShelf(dir, id, commit) {
  if (await git(dir, 'status', '--porcelain')) throw new Error(t('The working copy has changes not committed yet: the work put aside was not put back over them.'));
  const r = await run('git', ['stash', 'apply', commit], dir);
  if (r.code !== 0) {
    await git(dir, 'reset', '--hard', '-q');
    await git(dir, 'clean', '-fdq');
    throw new Error(t('git stash apply failed: {output}', { output: clip(r.output, 500) }));
  }
  await dropShelf(dir, id, commit);
}

/**
 * Deletes the stash and the ref of a paused run's work (see shelveWork): put back, or its run canceled. The other
 * stashes stay. A copy that is gone has nothing to delete (never git in a folder with no repository of its own).
 */
export async function dropShelf(dir, id, commit) {
  if (!existsSync(path.join(dir, '.git'))) return;
  // The stash list may have moved on: its entry is found by its commit.
  const list = (await git(dir, 'stash', 'list', '--format=%H')).split('\n');
  const at = list.indexOf(commit);
  if (at >= 0) await git(dir, 'stash', 'drop', '-q', `stash@{${at}}`);
  await run('git', ['update-ref', '-d', shelfRef(id)], dir);
}

/**
 * A resumed run whose branch has no commits of its own starts again from its base as it is on origin now, so it
 * doesn't go on from an old copy of the project. Only on a clean working copy. Returns { from, to, behind } when the
 * branch was moved, else null.
 */
export async function freshenBranch(dir, base, { signal } = {}) {
  await gitRun(dir, ['fetch', 'origin', '--prune'], { signal });
  const from = await headCommit(dir);
  const to = await git(dir, 'rev-parse', `origin/${base}`);
  if (from === to || (await git(dir, 'rev-list', '--count', `origin/${base}..HEAD`)) !== '0') return null;
  if (await git(dir, 'status', '--porcelain')) return null;
  const behind = Number(await git(dir, 'rev-list', '--count', `HEAD..origin/${base}`));
  await git(dir, 'reset', '--hard', '-q', to);
  return { from, to, behind };
}

/**
 * Brings a run's branch up to date with its base branch on origin before a step: one with no commits of its own starts
 * again from it (freshenBranch); else the base is merged in, only when that has no conflict. Nothing on a copy with
 * changes, in the middle of a Git operation or on another branch. Returns { from, to, behind } ("merged": true when it
 * was merged), with "files" when they conflict and nothing changed, else null.
 */
export async function bringBase(dir, base, { branch, signal } = {}) {
  if (await gitHalfway(dir) || (await git(dir, 'status', '--porcelain'))) return null;
  const on = await git(dir, 'branch', '--show-current');
  if (!on || (branch && on !== branch)) return null;
  const fresh = await freshenBranch(dir, base, { signal });
  if (fresh) return fresh;
  const from = await headCommit(dir);
  const to = await git(dir, 'rev-parse', `origin/${base}`);
  const behind = Number(await git(dir, 'rev-list', '--count', `HEAD..${to}`));
  if (!behind) return null;
  const result = await mergesCleanly(dir, from, to);
  if (!result) return null;
  if (!result.clean) return { from, to, behind, files: result.files };
  const r = await run('git', ['merge', '--no-ff', '-q', '-m', `Merge ${base} into ${on}`, to], dir);
  if (r.code !== 0) {
    // a hook that refused it, say: the branch goes back to where it was
    await run('git', ['merge', '--abort'], dir);
    await git(dir, 'reset', '--hard', '-q', from);
    throw new Error(`git merge: ${clip(r.output, 300)}`);
  }
  return { from, to, behind, merged: true };
}

/**
 * A reference library: a git repository the crew and the manager read, such as your personal documentation.
 * It is cloned into workspaces/.library/<id> and reset to GitHub before use, so anything changed there is discarded.
 */
export function prepareLibrary(id, source, onStep = () => {}) {
  // Runs of different projects (and the manager) share the libraries: one update at a time per library, and whoever
  // asks while it goes on gets that same update instead of a second git command in the same folder.
  if (!libraryJobs.has(id)) libraryJobs.set(id, updateLibrary(id, source, onStep).finally(() => libraryJobs.delete(id)));
  return libraryJobs.get(id);
}

const libraryJobs = new Map();

async function updateLibrary(id, source, onStep) {
  const dir = path.join(WORKSPACES, '.library', id);
  const name = source.name ?? id;
  if (!existsSync(path.join(dir, '.git'))) {
    onStep(t('Downloading the library {name} (first time)', { name }));
    ensureDir(path.dirname(dir));
    const r = await run('git', ['clone', '--depth', '1', '-c', 'core.longpaths=true', source.repository, dir], path.dirname(dir), { maxMinutes: 15 });
    if (r.code !== 0) throw new Error(t("Couldn't download the library {name}: {output}", { name, output: clip(r.output, 500) }));
    return dir;
  }
  onStep(t('Updating the library {name}', { name }));
  await git(dir, 'fetch', '--depth', '1', 'origin', source.main_branch ?? 'main');
  await git(dir, 'reset', '--hard', 'FETCH_HEAD');
  await git(dir, 'clean', '-fd');
  return dir;
}

/**
 * A file's last commit in a library's copy: { hash, date, subject, approximate }, or null when git has none. The copy
 * is shallow: when the commit found is where its history is cut, the history is deepened (at most 3 times 50 commits);
 * "approximate" when it still is, as the file may have changed before that.
 */
export async function libraryFileCommit(dir, file, branch = 'main') {
  await libraryJobs.get(path.basename(dir))?.catch(() => {});
  const shallow = () => {
    try {
      return readFileSync(path.join(dir, '.git', 'shallow'), 'utf8').split(/\s+/).filter(Boolean);
    } catch {
      return [];
    }
  };
  const rel = path.relative(dir, file).split(path.sep).join('/');
  for (let tries = 0; ; tries++) {
    const line = await git(dir, 'log', '-1', '--format=%H%x09%cI%x09%s', '--', rel);
    if (!line) return null;
    const [hash, date, ...subject] = line.split('\t');
    const commit = { hash, date, subject: subject.join('\t'), approximate: shallow().includes(hash) };
    if (!commit.approximate || tries >= 3) return commit;
    // FETCH_HEAD is left alone: its date is when the copy was last updated (src/prompts.mjs).
    const r = await run('git', ['fetch', '--deepen=50', '--no-write-fetch-head', 'origin', branch], dir, { maxMinutes: 5 });
    if (r.code !== 0) return commit;
  }
}

export const createBranch = (dir, branch) => git(dir, 'checkout', '-B', branch);

/** The Git operation under way in a git folder (rebase, merge, cherry-pick or revert), or undefined. */
const operationIn = gitDir => [
  ['rebase', ['rebase-merge', 'rebase-apply']],
  ['merge', ['MERGE_HEAD']],
  ['cherry-pick', ['CHERRY_PICK_HEAD']],
  ['revert', ['REVERT_HEAD']],
].find(([, markers]) => markers.some(marker => existsSync(path.join(gitDir, marker))))?.[0];

/**
 * A Git operation left halfway in a working copy: { operation (null for conflicts with none, a stash pop say), files
 * still in conflict }, or null when there is none.
 */
export async function gitHalfway(dir) {
  const operation = operationIn(await git(dir, 'rev-parse', '--absolute-git-dir')) ?? null;
  // The index's unmerged entries ("<mode> <object> <stage>\t<path>"): git's warnings, mixed in the output, never match.
  const unmerged = await git(dir, 'ls-files', '--unmerged');
  const files = [...new Set(unmerged.split(/\r?\n/).map(line => line.match(/^\d{6} [0-9a-f]+ [123]\t(.+)$/)?.[1]).filter(Boolean))];
  return operation || files.length ? { operation, files } : null;
}

/** Whether the commit "head" merges cleanly into "base" (git merge-tree, which touches no files): { clean, files }, or null. */
export async function mergesCleanly(dir, base, head) {
  // Names as they are: git would write one with accents as octal codes between quotes.
  const r = await run('git', ['-c', 'core.quotePath=false', 'merge-tree', '--write-tree', '--name-only', '--no-messages', base, head], dir, { maxMinutes: 5 });
  // The merged tree first, then the files in conflict; anything else (a commit git can't find exits with 1 too) is no answer.
  const lines = r.output.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^(warning|hint|remote):/i.test(l));
  if (![0, 1].includes(r.code) || !/^[0-9a-f]{40,64}$/.test(lines[0] ?? '')) return null;
  return r.code === 0 ? { clean: true, files: [] } : { clean: false, files: [...new Set(lines.slice(1))] };
}

/**
 * The conflicts of a branch with a base branch as both are now, read from a working copy without touching its files:
 * the base from its origin, the branch from there too or from a clone (a local delivery). { clean, files }, with
 * inside: true when the copy's own branch already has it; null when there is no answer (no network, no such branch).
 */
export async function conflictsNow(dir, { base, branch, clone = null }) {
  const fetch = (...args) => run('git', ['fetch', '-q', '--no-tags', ...args], dir, { maxMinutes: 2 });
  if ((await fetch('origin', `+refs/heads/${base}:refs/remotes/origin/${base}`)).code !== 0) return null;
  if ((await fetch(clone ?? 'origin', `refs/heads/${branch}`)).code !== 0) return null;
  const head = await git(dir, 'rev-parse', '--verify', 'FETCH_HEAD');
  if ((await run('git', ['merge-base', '--is-ancestor', head, 'HEAD'], dir)).code === 0) return { clean: true, files: [], inside: true };
  return mergesCleanly(dir, `refs/remotes/origin/${base}`, head);
}

/** Returns a working copy to its run branch, recovering any Git operation left by an interrupted step. */
export async function checkoutBranch(dir, branch, onRecovery = () => {}) {
  if (!existsSync(path.join(dir, '.git'))) throw new Error(t('No Git working copy found at "{path}".', { path: dir }));
  const gitDir = await git(dir, 'rev-parse', '--absolute-git-dir');
  const operation = operationIn(gitDir);
  if (operation) {
    try {
      const sequenceHead = path.join(gitDir, 'sequencer', 'head');
      // A sequence's --abort would roll back its completed commits too. Clear the conflict at the current HEAD, then
      // drop the picks left in the sequence (--quit), which a reset keeps when the conflict was not the last one.
      const keepCommits = ['cherry-pick', 'revert'].includes(operation) && existsSync(sequenceHead)
        && readFileSync(sequenceHead, 'utf8').trim() !== await headCommit(dir);
      if (keepCommits) {
        await git(dir, 'reset', '--merge', 'HEAD');
        await git(dir, operation, '--quit');
      } else await git(dir, operation, '--abort');
    } catch (error) {
      throw new Error(t('Could not abort the Git {operation}. In "{path}", run "git status", finish or abort the operation, then resume the run. {error}', {
        operation, path: dir, error: error.message,
      }), { cause: error });
    }
    onRecovery(operation);
  }
  return git(dir, 'checkout', branch);
}

// ---------- What never goes to git from a copy Chiefmate works in ----------

/**
 * Kept out of git by the local exclude (.git/info/exclude: never committed, no trace in the project) of every copy
 * Chiefmate works in: the crew's scratch folder and the files Playwright's MCP server writes there (the pages the crew
 * opened, personal data included).
 */
export const LOCAL_EXCLUDES = ['.tmp/', '.playwright-mcp/'];

// Playwright's folder, at any depth: never in an automatic commit, even when the local exclude lacks it.
const NEVER_COMMITTED = '**/.playwright-mcp/**';

/**
 * An exclude file's text with each of lines added at the end when it is missing (as it is or without its slash), and
 * every repeated pattern dropped but its last copy: git's last matching pattern wins, so what is ignored stays the same.
 */
export function excludeText(text, lines = LOCAL_EXCLUDES) {
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  const rows = String(text).split(/\r?\n/);
  if (rows.at(-1) === '') rows.pop();
  // git ignores a pattern's trailing spaces, unless escaped.
  const key = row => row.replace(/(?<!\\) +$/, '');
  const isPattern = row => !!key(row) && !key(row).startsWith('#');
  const last = new Map(rows.map((row, i) => [key(row), i]));
  const kept = rows.filter((row, i) => !isPattern(row) || last.get(key(row)) === i);
  const present = new Set(kept.filter(isPattern).map(key));
  const added = lines.filter(line => !present.has(line) && !present.has(line.replace(/\/$/, '')));
  if (kept.length === rows.length && !added.length) return text;
  return [...kept, ...added].map(row => row + eol).join('');
}

/** Puts LOCAL_EXCLUDES in the local exclude of the clone that holds dir (see excludeText). Whether the file changed. */
export async function keepOutOfGit(dir, lines = LOCAL_EXCLUDES) {
  // A linked worktree (a "Work now" session) shares its clone's exclude: git says where it is.
  const file = path.resolve(dir, await git(dir, 'rev-parse', '--git-path', 'info/exclude'));
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const next = excludeText(text, lines);
  if (next === text) return false;
  ensureDir(path.dirname(file));
  writeFileSync(file, next);
  return true;
}

// ---------- The crew's scratch folder (.tmp/): each run's own ----------

/**
 * The scratch folder is ignored by git (LOCAL_EXCLUDES), so neither the copy's cleaning nor a pause's stash takes it:
 * Chiefmate itself keeps it one run's own. A marker in the copy's git dir (no tool scans it) names the run whose scratch
 * is there; another run's is kept aside in scratchStore(project)/<run>/tmp, outside the copy, and goes back when that
 * run takes the copy again. All of it is best effort: it never throws, and a move that fails (a file still open, say)
 * only logs one line.
 */
export const SCRATCH = '.tmp';
export const SCRATCH_DAYS = 7;
const SCRATCH_MARKER = 'chiefmate-scratch';
export const scratchStore = (project, root = WORKSPACES) => path.join(root, '.scratch', String(project).replace(/[^\w.-]/g, '_'));
const keptDir = (store, id) => path.join(store, String(id).replace(/[^\w.-]/g, '_'));
/** A run's scratch kept aside in the store (takeScratch, scratchAside). */
export const keptScratch = (store, id) => path.join(keptDir(store, id), 'tmp');
const REAL_FS = { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync };

/** The copy's own git dir: .git, or where a worktree's .git file points ("gitdir: <path>"). */
function ownGitDir(dir, fs) {
  try {
    const where = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(path.join(dir, '.git'), 'utf8'))?.[1]?.trim();
    if (where) return path.resolve(dir, where);
  } catch {
    // a folder: the copy's own clone
  }
  return path.join(dir, '.git');
}

/** The run whose scratch is in the copy's .tmp/, or null (none recorded: a copy from before the marker). */
export function scratchOwner(dir, fs = REAL_FS) {
  try {
    return fs.readFileSync(path.join(ownGitDir(dir, fs), SCRATCH_MARKER), 'utf8').trim() || null;
  } catch {
    return null;
  }
}

const failed = (log, what, error) => log(t("Couldn't move the scratch folder .tmp/ ({what}): {error}. The run goes on.", { what, error: error?.message ?? error }));

/**
 * Moves the folder from into to (to's parent created): one rename on the same volume, else entry by entry, leaving in
 * place what can't be moved (or already exists in to). Whether everything moved.
 */
function moveScratch(from, to, fs, log, what) {
  try {
    if (!fs.existsSync(from)) return true;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (!fs.existsSync(to)) {
      try {
        fs.renameSync(from, to);
        return true;
      } catch {
        // one entry held open stops the whole rename: the others still move
      }
    }
    fs.mkdirSync(to, { recursive: true });
    let all = true;
    let first = null;
    for (const name of fs.readdirSync(from)) {
      try {
        if (fs.existsSync(path.join(to, name))) throw new Error(t('{name} is already there', { name }));
        fs.renameSync(path.join(from, name), path.join(to, name));
      } catch (error) {
        all = false;
        first ??= error;
      }
    }
    if (all) fs.rmSync(from, { recursive: true, force: true });
    else failed(log, what, first);
    return all;
  } catch (error) {
    failed(log, what, error);
    return false;
  }
}

/**
 * Deletes the kept scratch of runs ended for good (runOf(id) says "done": nothing resumes or retries it) and any kept
 * longer than SCRATCH_DAYS (a run unknown included); skip: the taking run's own. keep(id, folder), first: a known run's
 * final files copied out of it (src/artifacts.mjs); when it returns false, the folder stays for the next try. Never throws.
 */
export function pruneScratch({ store, skip = null, runOf = () => null, keep = () => true, log = () => {}, fs = REAL_FS, at = Date.now() }) {
  let names;
  try {
    names = fs.existsSync(store) ? fs.readdirSync(store) : [];
  } catch {
    return;
  }
  for (const name of names) {
    if (name === skip) continue;
    const place = path.join(store, name);
    try {
      const run = name.startsWith('unknown-') ? null : runOf(name);
      const old = at - fs.statSync(place).mtimeMs > SCRATCH_DAYS * 86_400_000;
      if (run?.status !== 'done' && !old) continue;
      if (run && fs.existsSync(path.join(place, 'tmp')) && keep(name, path.join(place, 'tmp')) === false) continue;
      fs.rmSync(place, { recursive: true, force: true, maxRetries: 2 });
    } catch (error) {
      log(t("Couldn't delete the old scratch folder kept aside ({name}): {error}. The run goes on.", { name, error: error.message }));
    }
  }
}

/**
 * A run (id) takes the copy in dir: a .tmp/ of another run (or of no known run) is kept aside in the store, then this
 * run's own kept scratch, if any, comes back, and the marker names it. A copy whose marker names this run already keeps
 * its .tmp/ as it is; so does an unmarked copy when adopt says the run resumes a copy it kept (the marker's first
 * install). Old kept scratch is pruned (pruneScratch, with keep). Returns { kept, restored }; never throws.
 */
export function takeScratch({ dir, store, id, adopt = false, runOf = () => null, keep, log = () => {}, fs = REAL_FS, at = Date.now() }) {
  const result = { kept: null, restored: false };
  try {
    const here = path.join(dir, SCRATCH);
    const owner = scratchOwner(dir, fs) ?? (adopt ? id : null);
    if (owner !== id && fs.existsSync(here)) {
      const name = owner ?? `unknown-${new Date(at).toISOString().replace(/\D/g, '').slice(0, 14)}`;
      const to = path.join(keptDir(store, name), 'tmp');
      if (moveScratch(here, to, fs, log, owner ? t('keeping aside the one of run {id}', { id: owner }) : t('keeping aside the one left in the copy'))) result.kept = owner ?? 'unknown';
      try {
        fs.utimesSync(keptDir(store, name), new Date(at), new Date(at));
      } catch {
        // its age then counts from when it was first kept
      }
    }
    fs.writeFileSync(path.join(ownGitDir(dir, fs), SCRATCH_MARKER), `${id}\n`);
    pruneScratch({ store, skip: path.basename(keptDir(store, id)), runOf, keep, log, fs, at });
    result.restored = bringBack(dir, store, id, fs, log, t('bringing back the one of this run'));
  } catch (error) {
    failed(log, t('taking it for this run'), error);
  }
  return result;
}

/** The run's kept scratch back in dir's .tmp/ (entry by entry when one is there), its place in the store dropped. Whether it came back whole. */
function bringBack(dir, store, id, fs, log, what) {
  const mine = path.join(keptDir(store, id), 'tmp');
  try {
    if (!fs.existsSync(mine) || !moveScratch(mine, path.join(dir, SCRATCH), fs, log, what)) return false;
  } catch (error) {
    failed(log, what, error);
    return false;
  }
  try {
    fs.rmSync(keptDir(store, id), { recursive: true, force: true });
  } catch {
    // an empty folder left in the store: pruned with the run
  }
  return true;
}

/** The run's .tmp/ kept aside in the store, as when another run takes the copy (before its copy is removed, say). Whether it all moved. */
export function scratchAside({ dir, store, id, log = () => {}, fs = REAL_FS }) {
  try {
    return moveScratch(path.join(dir, SCRATCH), path.join(keptDir(store, id), 'tmp'), fs, log, t('keeping aside the one of run {id}', { id }));
  } catch (error) {
    failed(log, t('keeping aside the one of run {id}', { id }), error);
    return false;
  }
}

/**
 * Runs work (Chiefmate's checks) with the run's .tmp/ kept aside, so no check sees the crew's scratch; a .tmp/ the
 * checks created is dropped, then the run's own comes back. Returns what work returns; only work's own errors throw.
 */
export async function withoutScratch({ dir, store, id, log = () => {}, fs = REAL_FS }, work) {
  const here = path.join(dir, SCRATCH);
  // "all": the whole .tmp/ went aside, so one there after the checks is theirs; "some": part of it stayed in place
  let moved = null;
  try {
    if (fs.existsSync(here)) moved = moveScratch(here, path.join(keptDir(store, id), 'tmp'), fs, log, t('keeping it aside for the checks')) ? 'all' : 'some';
  } catch {
    moved = null;
  }
  try {
    return await work();
  } finally {
    if (moved) {
      try {
        if (moved === 'all' && fs.existsSync(here)) fs.rmSync(here, { recursive: true, force: true, maxRetries: 2 });
      } catch (error) {
        log(t("Couldn't drop the .tmp/ folder the checks created: {error}. The run goes on.", { error: error.message }));
      }
      bringBack(dir, store, id, fs, log, t('bringing it back after the checks'));
    }
  }
}

/**
 * If the agent left changes without committing, Chiefmate commits them on its behalf, never Playwright's folder (not
 * even what the agent staged there). Whether it committed. Never in the middle of a Git operation or with files in
 * conflict (gitHalfway): its commit would conclude the merge, conflict markers and all. concludeMerge (a step that
 * finished): a merge with every conflict resolved is concluded, a merge commit with both parents.
 */
export async function commitPending(dir, message, { concludeMerge = false } = {}) {
  const half = await gitHalfway(dir);
  const concluding = concludeMerge && half?.operation === 'merge' && !half.files.length;
  if (half && !concluding) return false;
  if (!concluding && !(await git(dir, 'status', '--porcelain'))) return false;
  await git(dir, 'add', '-A', '--', '.', `:(exclude,glob)${NEVER_COMMITTED}`);
  await git(dir, 'reset', '-q', '--', `:(glob)${NEVER_COMMITTED}`);
  if (!concluding && (await run('git', ['diff', '--cached', '--quiet'], dir)).code === 0) return false;
  await git(dir, 'commit', '-m', message);
  return true;
}

/** The commit the working copy is on. */
export const headCommit = dir => git(dir, 'rev-parse', 'HEAD');

/**
 * Takes the working copy back to a commit, dropping what a step that may not change files (a team lead) left behind:
 * its commits, its changes and its new files (ignored ones, such as installed packages, stay). Whether anything was dropped.
 */
export async function discardSince(dir, commit) {
  const changed = (await headCommit(dir)) !== commit || !!(await git(dir, 'status', '--porcelain'));
  if (!changed) return false;
  await git(dir, 'reset', '--hard', '-q', commit);
  await git(dir, 'clean', '-fdq');
  return true;
}

export async function newCommits(dir, base) {
  const list = await git(dir, 'log', '--oneline', `origin/${base}..HEAD`);
  return list ? list.split('\n') : [];
}

/** The subjects of the commits made since a commit, oldest first. */
export async function commitSubjects(dir, from) {
  const list = await git(dir, 'log', '--reverse', '--format=%s', `${from}..HEAD`);
  return list ? list.split('\n') : [];
}

/**
 * The commits made since a commit, oldest first, with the files each one changed: [{ sha, subject, files }]. base: the
 * run's base branch, whose commits on origin are left out (a branch moved to its base as it resumed).
 */
export async function commitsSince(dir, from, base = null) {
  const range = ['-c', 'core.quotepath=false', 'log', '--reverse', '--format=%x1e%h%x09%s', '--name-only', `${from}..HEAD`];
  const list = await git(dir, ...range, ...(base ? ['--not', `origin/${base}`] : [])).catch(error => (base ? git(dir, ...range) : Promise.reject(error)));
  return list.split('\x1e').filter(c => c.trim()).map(c => {
    const [head, ...files] = c.trim().split('\n');
    const [sha, ...subject] = head.split('\t');
    return { sha, subject: subject.join('\t'), files: files.map(f => f.trim()).filter(Boolean) };
  });
}

/** The files changed and not committed yet in a working copy (git status), new ones included. */
export async function pendingChanges(dir) {
  const status = await git(dir, '-c', 'core.quotepath=false', 'status', '--porcelain', '--untracked-files=all');
  // Each line: its two status letters, a space and the path ("old -> new" for a rename); the output comes trimmed, so
  // the first line may have lost its leading space.
  return status ? status.split('\n').filter(Boolean).map(line => line.replace(/^[ MTADRCU?!]{1,2} /, '').split(' -> ').at(-1).replace(/^"(.*)"$/, '$1')) : [];
}

export const changedFiles = (dir, base) => git(dir, 'diff', '--stat', `origin/${base}...HEAD`);

// The last lines of a check's output, with their line breaks: where a failure says what failed.
export function outputTail(text, lines = 12, size = 1500) {
  const kept = String(text ?? '').replace(/\r\n?/g, '\n').trimEnd().split('\n').slice(-lines).join('\n');
  return kept.length > size ? `…${kept.slice(-(size - 1))}` : kept;
}

export async function runChecks(dir, commands = []) {
  const results = [];
  for (const command of commands) {
    const r = await run(command, [], dir, { shell: true, maxMinutes: 15 });
    results.push({ command, ok: r.code === 0, output: outputTail(r.output) });
  }
  return results;
}

/** Local delivery: copies the run's branch into your own clone of the project. Nothing goes to GitHub. */
export const deliverToClone = (dir, branch, clone) => git(dir, 'push', '--no-thin', clone, `refs/heads/${branch}:refs/heads/${branch}`);

/** The owner's clone in which this run was delivered. */
export function localDeliveryClone(run, config) {
  const clone = config?.projects?.[run.project]?.local_clone;
  return !run.pullRequest && clone && run.delivered && path.resolve(clone) === path.resolve(run.delivered) ? clone : null;
}

/** The local delivery's state, using the base it started from even when another branch is checked out. */
export async function localBranchState(delivery, config) {
  const clone = localDeliveryClone(delivery, config);
  if (!clone || !delivery.branch || !existsSync(path.join(clone, '.git'))) return null;
  const git = (...args) => run('git', args, clone, { maxMinutes: 1 });
  const ref = `refs/heads/${delivery.branch}`;
  const refs = await git('for-each-ref', '--format=%(refname)', ref);
  if (refs.code !== 0) return null;
  const exists = refs.output.split(/\r?\n/).includes(ref);
  const tip = exists ? ref : delivery.deliveredCommit;
  if (tip) {
    const base = delivery.base ?? await baseBranch(config.projects[delivery.project]).catch(() => null);
    if (base && base !== delivery.branch && (await git('merge-base', '--is-ancestor', tip, `refs/heads/${base}`)).code === 0) return 'branch';
  }
  return exists ? null : 'deleted';
}

// ---------- No trace of Chiefmate ("no_trace", on by default with local delivery) ----------

/** Whether the project's work must not show Chiefmate to others: its branch names, commits and files. */
export const noTrace = project => !!(project?.no_trace ?? project?.deliver === 'local');

// Words that only link others, in Portuguese and English: a branch's name keeps the ones that say what the work is.
const LINKING = new Set(('a o as os ao aos à às um uma uns umas de da do das dos em no na nos nas num numa e ou para pra pro por pelo pela ' +
  'pelos pelas com como sem so só que se mais muito the an of for and or to in on at by with from into onto via is are be its').split(' ').map(w => slug(w)));
/** The length a branch's name from a title keeps to, in whole words. */
export const BRANCH_WORDS_MAX = 30;
const BRANCH_NAME_MAX = 40;

/**
 * A short technical name from a title: no accents, no linking words, whole words up to BRANCH_WORDS_MAX characters
 * ("Loja virtual: uma pagina so para buscar" -> "loja-virtual-pagina-buscar"), never cut inside a word: a first word
 * already longer is kept alone, up to BRANCH_NAME_MAX. A word naming Chiefmate never goes in (no trace).
 */
export function branchSlug(text) {
  const all = String(text ?? '').split(/\s+/).map(w => slug(w)).flatMap(w => w.split('-')).filter(w => w && !TRACE.test(w));
  const words = all.filter(w => !LINKING.has(w));
  const list = words.length ? words : all;
  let name = '';
  for (const word of list) {
    const next = name ? `${name}-${word}` : word;
    if (next.length > BRANCH_WORDS_MAX) break;
    name = next;
  }
  return name || (list[0] ?? '').slice(0, BRANCH_NAME_MAX);
}

/**
 * A run's own short name for its branch (--branch-name, "branchName"), checked: letters a-z, digits and single
 * hyphens, at most BRANCH_NAME_MAX characters, never naming Chiefmate. Empty: null (the title gives the name).
 */
export function parseBranchName(value) {
  const name = String(value ?? '').trim();
  if (!name) return null;
  if (name.length > BRANCH_NAME_MAX || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    throw new Error(t('The branch name "{name}" is not valid: use lowercase letters a-z, digits and single hyphens, at most {max} characters (such as checkout-pix-coupons).', { name: clip(name, 60), max: BRANCH_NAME_MAX }));
  }
  if (namesChiefmate(name)) throw new Error(t('The branch name "{name}" names Chiefmate: the project\'s branches never do.', { name }));
  return name;
}

/**
 * The run's branch: chiefmate/<id>, or, with no trace, a neutral name after the "deliver_branch" prefix ("wip/" by
 * default; "current" delivers onto your clone's branch, through a branch with that default name): the run's own short
 * name when given ("name"), else one from the title (branchSlug).
 */
export function runBranch(project, id, title, name = null) {
  if (!noTrace(project)) return `chiefmate/${id}`;
  const given = project.deliver_branch && project.deliver_branch !== 'current' ? String(project.deliver_branch) : 'wip/';
  const prefix = /[/_-]$/.test(given) ? given : `${given}/`;
  return `${prefix}${name || branchSlug(title) || id.slice(0, 15)}`;
}

/** The name itself, or with -2, -3... when one of these repositories already has a branch of that name. */
export async function freeBranch(name, ...dirs) {
  const taken = async candidate => {
    for (const dir of dirs) {
      if ((await run('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${candidate}`], dir)).code === 0) return true;
    }
    return false;
  };
  for (let n = 1; n < 100; n++) {
    const candidate = n === 1 ? name : `${name}-${n}`;
    if (!(await taken(candidate))) return candidate;
  }
  return `${name}-${Date.now()}`;
}

/**
 * "deliver_branch": "current": moves your clone's branch forward to the run's branch, never switching branches. Only
 * when the clone still has the run's base checked out, with no changes to tracked files, and the move is a fast
 * forward; the run's branch is then removed. Returns null when done, or why it was not.
 */
export async function advanceClone(clone, branch, base) {
  const why = await fastForward(clone, branch, base);
  if (!why) await run('git', ['branch', '-d', branch], clone);
  return why;
}

/**
 * Moves your clone's base branch forward to "ref", never switching branches nor touching your changes: only when the
 * clone has the base checked out, no changes to tracked files, and the move is a fast forward (git itself refuses to
 * overwrite an untracked file). Returns null when done, or why it was not.
 */
export async function fastForward(clone, ref, base) {
  const current = (await run('git', ['branch', '--show-current'], clone, { maxMinutes: 1 })).output.trim();
  if (current !== base) return t('your clone has {current} checked out, not {base}', { current: current || '-', base });
  const status = await run('git', ['status', '--porcelain', '--untracked-files=no'], clone, { maxMinutes: 1 });
  if (status.code !== 0 || status.output.trim()) return t('your clone has changes not committed');
  const r = await run('git', ['merge', '--ff-only', '-q', ref], clone, { maxMinutes: 2 });
  if (r.code !== 0) return t('{base} moved on in your clone: not a fast forward', { base });
  return null;
}

/** Whether two repository addresses are the same: case, a final ".git" and slashes aside (local folders too). */
export function sameRepository(a, b) {
  const norm = s => String(s ?? '').trim().replace(/\\/g, '/').replace(/\/+$/, '').replace(/\.git$/i, '').toLowerCase();
  return !!norm(a) && norm(a) === norm(b);
}

/** The reference libraries that are a copy of the project's own repository (their ids). */
export const projectLibraries = (config, id) => Object.entries(config?.library ?? {})
  .filter(([, source]) => sameRepository(source?.repository, config?.projects?.[id]?.repository)).map(([lib]) => lib);

/**
 * How far a copy is behind its origin's branch, asking the origin itself (git ls-remote; nothing is downloaded):
 * { branch, behind } with behind 0 (up to date), a count, or -1 (behind, the commits not in the copy), or null when it
 * can't be told. "branch": the one given, else the one checked out.
 */
export async function behindOrigin(dir, branch = null) {
  const name = branch || (await run('git', ['branch', '--show-current'], dir, { maxMinutes: 0.5 })).output.trim();
  if (!name) return null;
  const remote = await run('git', ['ls-remote', 'origin', `refs/heads/${name}`], dir, { maxMinutes: 0.5 });
  const sha = remote.code === 0 ? remote.output.trim().split(/\s/)[0] : '';
  if (!/^[0-9a-f]{40}$/.test(sha)) return null;
  if ((await run('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], dir, { maxMinutes: 0.5 })).code === 0) return { branch: name, behind: 0 };
  const count = await run('git', ['rev-list', '--count', `HEAD..${sha}`], dir, { maxMinutes: 0.5 });
  return { branch: name, behind: count.code === 0 ? Number(count.output.trim()) || -1 : -1 };
}

const TRACE = /chiefmate/i;
const TRACE_COMMIT = /chiefmate|co-authored-by:.*(claude|anthropic)|generated with.*claude/i;

/** Whether a text (a branch name, a pull request's title or text) names Chiefmate or credits Claude. */
export const namesChiefmate = text => TRACE_COMMIT.test(String(text ?? ''));

// A sandboxed reviewer cannot edit Git. For a private, linear run only, replace marked commit metadata with
// one commit of the identical tree. Keep the old tip and compare it atomically. Never touch a shared history.
export async function cleanReviewHistory(dir, { branch, base, baseCommit, title }) {
  if (!branch || branch === base || !/^[a-f0-9]{40,64}$/.test(baseCommit ?? '') ||
      await git(dir, 'branch', '--show-current') !== branch || await gitHalfway(dir) ||
      await git(dir, 'status', '--porcelain')) return false;
  const tip = await headCommit(dir);
  if (tip === baseCommit || await git(dir, 'rev-parse', `refs/remotes/origin/${base}`) !== baseCommit ||
      (await run('git', ['merge-base', '--is-ancestor', baseCommit, tip], dir)).code !== 0 ||
      await git(dir, 'rev-list', '--merges', `${baseCommit}..${tip}`)) return false;
  const first = await git(dir, 'rev-list', '--reverse', `${baseCommit}..${tip}`);
  const ref = 'refs/heads/' + branch;
  if (await git(dir, 'for-each-ref', '--format=%(refname)', '--contains', first.split('\n')[0]) !== ref) return false;
  const log = await git(dir, 'log', '--format=%an <%ae> %cn <%ce>%n%B%x00', `${baseCommit}..${tip}`);
  if (!log.split('\0').some(s => namesChiefmate(s) || /claude|anthropic/i.test(s.trim().split('\n')[0]))) return false;
  const tree = await git(dir, 'rev-parse', `${tip}^{tree}`);
  const message = title && !namesChiefmate(title) ? title : 'Update project files';
  const clean = await git(dir, 'commit-tree', tree, '-p', baseCommit, '-m', message);
  if (!/^[a-f0-9]{40,64}$/.test(clean) || await git(dir, 'branch', '--show-current') !== branch) return false;
  await git(dir, 'update-ref', 'refs/chiefmate/before-review/' + tip, tip);
  await git(dir, 'update-ref', ref, clean, tip);
  return true;
}

/**
 * What in the run's work names Chiefmate: commit messages and authors, file names and added lines. Only the run's own
 * work counts: commits already on a branch of origin (such as the main branch's, merged in during the run) and the
 * lines they brought are someone else's. "branch": a branch to read instead of the one checked out (a delivery in the
 * owner's clone, src/localpr.mjs). The base is fetched from origin first: in a clone not fetched for a while, the
 * commits merged there since (someone else's, brought in when the run's branch went onto the newer base) would count as
 * the run's own (CH-800); with origin out of reach, it goes on with what the clone has.
 */
export async function traces(dir, base, branch = null) {
  await run('git', ['fetch', '--quiet', '--no-tags', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`], dir, { maxMinutes: 1 }).catch(() => null);
  const head = branch ? `refs/heads/${branch}` : 'HEAD';
  branch ??= await git(dir, 'branch', '--show-current');
  // The run's branch itself may already be on origin (a pull request that failed after the push).
  const own = [head, '--not', ...(branch ? [`--exclude=origin/${branch}`] : []), '--remotes', `origin/${base}`];
  const found = [];
  const log = await git(dir, 'log', '--format=%h %an <%ae> %cn <%ce>%n%B%x00', ...own);
  for (const entry of log.split('\0').map(e => e.trim()).filter(Boolean)) {
    if (TRACE_COMMIT.test(entry) || /claude|anthropic/i.test(entry.split('\n')[0])) found.push(t('commit {commit}', { commit: entry.split(' ')[0] }));
  }
  const ownCommits = new Set((await git(dir, 'rev-list', ...own)).split('\n').filter(Boolean));
  const ownFiles = new Set((await git(dir, 'log', '--name-only', '--format=', ...own)).split('\n').filter(Boolean));
  const files = (await git(dir, 'diff', '--name-only', `origin/${base}...${head}`)).split('\n').filter(f => TRACE.test(f) && ownFiles.has(f));
  found.push(...files.map(file => t('file {file}', { file })));
  // Added lines naming Chiefmate, by file and line number in the branch's tip.
  let file = null;
  let number = 0;
  const lines = new Map();
  for (const line of (await git(dir, 'diff', '-U0', '--no-color', `origin/${base}...${head}`)).split('\n')) {
    const hunk = line.match(/^@@ -\S+ \+(\d+)/);
    if (hunk) number = Number(hunk[1]);
    else if (line.startsWith('+++ ')) file = line === '+++ /dev/null' ? null : line.replace(/^\+\+\+ (b\/)?/, '');
    else if (line.startsWith('+') && file) {
      if (TRACE.test(line)) lines.set(file, [...(lines.get(file) ?? []), number]);
      number++;
    }
  }
  // Only those the run's own commits wrote (git blame), not those merged in from elsewhere.
  for (const [f, numbers] of lines) {
    const blame = await git(dir, 'blame', '-s', '-l', ...numbers.flatMap(n => ['-L', `${n},${n}`]), head, '--', f).catch(() => '');
    const authors = blame.split('\n').map(l => l.split(' ')[0].replace(/^\^/, '')).filter(Boolean);
    if (!blame || authors.some(c => ownCommits.has(c))) found.push(t('text in {file}', { file: f }));
  }
  return found;
}

/** Pushes the branch and opens the pull request. Returns its address. */
export async function openPullRequest(dir, { base, branch, title, body, bodyFile }) {
  await git(dir, 'push', '--force-with-lease', '-u', 'origin', branch);
  writeFileSync(bodyFile, body);
  const r = await run('gh', ['pr', 'create', '--base', base, '--head', branch, '--title', title, '--body-file', bodyFile], dir);
  const url = r.output.match(/https:\/\/github\.com\/\S+\/pull\/\d+/)?.[0];
  if (url) return url;
  // A pull request for this branch may already exist (a resumed run, for example).
  const existing = await run('gh', ['pr', 'view', branch, '--json', 'url', '-q', '.url'], dir);
  if (existing.code === 0 && existing.output.trim().startsWith('https://')) return existing.output.trim();
  throw new Error(t("Couldn't open the pull request: {output}", { output: clip(r.output, 500) }));
}
