// One additional live conversation, one private checkout of a local commit. The server
// chooses every path and identifier. A subject supplied by a person is only a display label.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { t } from './i18n.mjs';
import { WORKSPACES } from './util.mjs';

const exec = promisify(execFile);
const same = (a, b) => !!a && !!b && path.relative(a, b) === '';
const oid = value => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
const folder = (root, key) => path.join(root, '.live', key);
const badCopy = () => new Error(t('The separate folder could not be verified. Your files were left in place.'));
const fields = text => text.split('\0').filter(Boolean);

async function git(cwd, ...args) {
  const { stdout } = await exec('git', args, {
    cwd, windowsHide: true, timeout: 60_000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
  });
  return stdout.replace(/\r?\n$/, '');
}

async function rootOf(dir) {
  if (!same(realpathSync(dir), realpathSync(await git(dir, 'rev-parse', '--show-toplevel')))) throw badCopy();
  const commit = await git(dir, 'rev-parse', '--verify', 'HEAD^{commit}');
  if (!oid(commit)) throw badCopy();
  return commit;
}

function location(tree, root) {
  if (!/^[0-9a-f]{24}$/.test(tree?.key) || !oid(tree.base)) throw badCopy();
  const dir = folder(root, tree.key);
  const parent = path.dirname(dir);
  if (existsSync(parent) && !same(realpathSync(parent), path.join(realpathSync(root), '.live'))) throw badCopy();
  return dir;
}

async function checkout(clone, dir, commit) {
  if (existsSync(dir) || !oid(commit)) throw badCopy();
  mkdirSync(path.dirname(dir), { recursive: true });
  // Detached until the owner wants a commit. No branch is moved and no local edits are copied.
  try {
    await git(clone, 'worktree', 'add', '--detach', dir, commit);
  } catch {
    throw new Error(t('Git could not prepare the separate folder. The open conversation was left alone.'));
  }
}

export async function createLiveTree(clone, { dryRun = false, root = WORKSPACES } = {}) {
  let base;
  try {
    base = await rootOf(clone);
  } catch {
    throw new Error(t('Parallel work needs a Git project with a commit. Continue in the open conversation.'));
  }
  const tree = { key: randomUUID().replaceAll('-', '').slice(0, 24), base, clone };
  const dir = location(tree, root);
  if (!dryRun) await checkout(clone, dir, base);
  return { dir, tree };
}

/** An extra checkout must still be a linked worktree of this clone, with the same registered path. */
export async function verifyLiveTree(session, clone, root = WORKSPACES) {
  const tree = session.work.tree;
  const dir = location(tree, root);
  if (!same(tree.clone, clone) || !same(dir, session.cwd) || !existsSync(dir) || lstatSync(dir).isSymbolicLink()
    || !lstatSync(path.join(dir, '.git')).isFile()) throw badCopy();
  const common = async at => realpathSync(path.resolve(at, await git(at, 'rev-parse', '--git-common-dir')));
  if (!same(await common(clone), await common(dir))) throw badCopy();
  const registered = fields(await git(clone, 'worktree', 'list', '--porcelain', '-z'));
  if (!registered.some(field => field.startsWith('worktree ') && same(field.slice(9), dir))) throw badCopy();
  return rootOf(dir);
}

/** Restore only a checkout that Chiefmate itself released. A missing dirty folder is never silently replaced. */
export async function restoreLiveTree(session, clone, root = WORKSPACES) {
  const tree = session.work.tree;
  if (tree.released) {
    if (!same(tree.clone, clone) || !same(location(tree, root), session.cwd)) throw badCopy();
    await rootOf(clone);
    await checkout(clone, session.cwd, tree.released);
  }
  await verifyLiveTree(session, clone, root);
}

// Changed paths include pending work, deletions and new files. Keep paths whole, even with spaces.
async function changed(dir, base) {
  const tracked = await git(dir, 'diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', base, '--');
  const untracked = await git(dir, 'ls-files', '--others', '--exclude-standard', '-z');
  return new Set([...fields(tracked), ...fields(untracked)]);
}

async function dirty(dir) {
  return !!(await git(dir, 'status', '--porcelain=v1', '-z', '--untracked-files=normal', '--ignored', '--ignore-submodules=none'));
}

// For divergent committed histories, Git can test the merge without changing either
// checkout, index or branch. Pending edits are reported separately as shared paths.
async function committedConflict(dir, head, other, base) {
  if (base === head || base === other) return false;
  try {
    await git(dir, 'merge-tree', '--write-tree', '--name-only', head, other);
    return false;
  } catch (error) {
    if (error.code === 1 && oid(String(error.stdout).split(/\r?\n/)[0])) return true;
    throw error;
  }
}

/** Compare a checkout with the main folder and the project's other conversations. Do not merge, stage or publish. */
export async function reviewLiveTree(session, peers, clone, root = WORKSPACES) {
  const tree = session.work.tree;
  const dir = session.cwd;
  const head = await verifyLiveTree(session, clone, root);
  const files = await changed(dir, tree.base);
  const pending = await dirty(dir);
  const overlap = new Set();
  let incomplete = false;
  let conflict = false;
  const others = new Set([clone, ...peers.filter(s => s.id !== session.id && s.project === session.project && s.work && s.status !== 'ended').map(s => s.cwd)]);
  for (const other of others) {
    if (!other || same(dir, other)) continue;
    try {
      const theirHead = await rootOf(other);
      const base = await git(other, 'merge-base', head, theirHead);
      if (!oid(base)) throw badCopy();
      conflict ||= await committedConflict(dir, head, theirHead, base);
      const mine = base === tree.base ? files : await changed(dir, base);
      for (const file of await changed(other, base)) if (mine.has(file)) overlap.add(file);
    } catch {
      incomplete = true;
    }
  }
  return { head, pending, conflict, count: files.size, files: [...files].slice(0, 50), overlap: [...overlap].slice(0, 50), incomplete };
}

/** Keep any unmerged commit, in-progress operation, ignored file, modification or uncertain state.
 * Git removes only its own worktree, never with --force. The caller serializes release with resume. */
export async function releaseLiveTree(session, clone, root = WORKSPACES) {
  if (session.status !== 'ended' || !session.work?.tree || session.work.tree.released) return null;
  const head = await verifyLiveTree(session, clone, root);
  const meta = await git(session.cwd, 'rev-parse', '--absolute-git-dir');
  if (['MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-apply', 'rebase-merge', 'sequencer', 'BISECT_LOG', 'index.lock']
    .some(file => existsSync(path.join(meta, file)))) return null;
  if (head !== session.work.tree.base && await git(clone, 'merge-base', head, 'HEAD') !== head) return null;
  if (await dirty(session.cwd) || await rootOf(session.cwd) !== head) return null;
  await git(clone, 'worktree', 'remove', session.cwd);
  return head;
}
