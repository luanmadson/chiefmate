// Tests of parallel fronts (src/fronts.mjs, and their part in src/queue.mjs, src/access.mjs, src/workspace.mjs and
// src/spending.mjs): a run marked by the owner or the manager may start while another run of its project goes on, in a
// worktree of its own when the project's working copy is busy. The git tests use real repositories made in a temporary
// folder (a bare "origin" and its clone as the project's working copy); nothing touches Chiefmate's own workspaces. They
// keep their own data folder: CHIEFMATE_DATA when given, else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-fronts-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const repos = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-fronts-git-'));
const fronts = await import('../src/fronts.mjs');
const queue = await import('../src/queue.mjs');
const { denyRules, stepAccess } = await import('../src/access.mjs');
const { frontDir, projectDir, runCopy } = await import('../src/workspace.mjs');
const { readRun, saveRun } = await import('../src/store.mjs');
const { citedPaths, closeFront, frontLines, frontsView, frontUnits, maxFronts, mayJoin, noteClosed, openFront, overlapNow, overlapOf, overlapText, reopenFront, sweepFronts, touchedFiles, touchedNow } = fronts;
const { copyHolders, editQueued, frontNow, frontsFor, frontWait, markFront, pickNext, queueControl, queueManagerLines, withinAccounts } = queue;

after(() => {
  if (own) removeTestFolder(temp);
  removeTestFolder(repos);
});

const marked = (id, project, more = {}) => ({ id, project, status: 'queued', front: { by: 'manager', at: '2026-12-06T10:00:00Z' }, ...more });
const plain = (id, project, more = {}) => ({ id, project, status: 'queued', ...more });
const ids = runs => runs.map(r => r.id);

// ---------- The queue ----------

// pickNext as it was before parallel fronts: one run per project, and a paused run keeping the copy holds the others.
function pickBefore(list, busy, free, at, holders, ran) {
  const ready = run => !run.onHold && (!run.notBefore || new Date(run.notBefore).getTime() <= at);
  const taken = new Set(busy);
  const firsts = [];
  for (const run of list) {
    if (!ready(run) || taken.has(run.project)) continue;
    if (holders.get(run.project)?.size && !holders.get(run.project).has(run.id)) continue;
    taken.add(run.project);
    firsts.push({ run, order: firsts.length });
  }
  const goesFirst = r => !!r.resumeFirst;
  const placed = r => !goesFirst(r) && Number.isFinite(r.rank);
  const byTurn = (a, b) => (goesFirst(b.run) ? 1 : 0) - (goesFirst(a.run) ? 1 : 0)
    || (placed(b.run) ? 1 : 0) - (placed(a.run) ? 1 : 0) || (placed(a.run) ? a.run.rank - b.run.rank : 0)
    || (ran.get(a.run.project) ?? '').localeCompare(ran.get(b.run.project) ?? '') || a.order - b.order;
  return firsts.sort(byTurn).slice(0, Math.max(0, free)).map(x => x.run);
}

test('parallel fronts: with no run marked, the queue picks exactly as before', () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = list => list[Math.floor(random() * list.length)];
  const at = Date.parse('2026-12-06T12:00:00Z');
  const configs = [null, {}, { projects: { a: { max_fronts: 3 }, b: { max_fronts: 1 } } }];
  for (let round = 0; round < 400; round++) {
    const projects = ['a', 'b', 'c', 'd'];
    const list = Array.from({ length: 1 + Math.floor(random() * 8) }, (_, i) => plain(`r${round}-${i}`, pick(projects), {
      onHold: random() < 0.15, notBefore: random() < 0.15 ? new Date(at + (random() < 0.5 ? -1 : 1) * 60_000).toISOString() : undefined,
      resumeFirst: random() < 0.1, rank: random() < 0.2 ? Math.floor(random() * 5) : undefined,
    }));
    const busy = projects.filter(() => random() < 0.3);
    // a paused run keeping its project's copy: with no parallel front, nothing else of its project goes on
    const holders = new Map();
    for (const r of list) if (!busy.includes(r.project) && !holders.has(r.project) && random() < 0.2) holders.set(r.project, new Set([random() < 0.7 ? r.id : 'elsewhere']));
    const ran = new Map(projects.filter(() => random() < 0.5).map(p => [p, `2026-12-0${1 + Math.floor(random() * 5)}`]));
    const free = Math.floor(random() * 5);
    const expected = ids(pickBefore(list, busy, free, at, holders, ran));
    for (const config of configs) assert.deepEqual(ids(pickNext(list, busy, free, at, holders, ran, config)), expected, `round ${round}`);
  }
});

test('parallel fronts: max_fronts is 2 by default, 1 turns it off, and a project never goes past it', () => {
  assert.equal(maxFronts({}, 'a'), 2);
  assert.equal(maxFronts({ projects: { a: { max_fronts: 3 } } }, 'a'), 3);
  assert.equal(maxFronts({ projects: { a: { max_fronts: 1 } } }, 'a'), 1);
  for (const wrong of [0, -1, 1.5, 'x', null]) assert.equal(maxFronts({ projects: { a: { max_fronts: wrong } } }, 'a'), 2, String(wrong));
  const queued = [marked('m1', 'a'), plain('u1', 'a'), marked('m2', 'a'), marked('m3', 'a'), plain('b1', 'b')];
  // one run of "a" going on: one marked run may join it (two at once), never the unmarked one
  assert.deepEqual(ids(pickNext(queued, ['a'], 9, Date.now(), new Map(), new Map(), {})), ['m1', 'b1']);
  assert.deepEqual(ids(pickNext(queued, ['a', 'a'], 9, Date.now(), new Map(), new Map(), {})), ['b1'], 'two going on: the project is full');
  assert.deepEqual(ids(pickNext(queued, ['a'], 9, Date.now(), new Map(), new Map(), { projects: { a: { max_fronts: 3 } } })), ['m1', 'm2', 'b1']);
  assert.deepEqual(ids(pickNext(queued, ['a'], 9, Date.now(), new Map(), new Map(), { projects: { a: { max_fronts: 1 } } })), ['b1'], 'max_fronts 1: no front at all');
  // nothing going on: the first run of the project starts, and a marked one beside it
  const picked = ids(pickNext(queued, [], 9, Date.now(), new Map(), new Map(), {}));
  assert.deepEqual(picked, ['m1', 'm2', 'b1'], 'the first run, a marked one beside it, never the unmarked one in between');
  assert.equal(picked.filter(id => id.startsWith('m') || id === 'u1').length, 2, 'never more than max_fronts');
  // unmarked first: it takes the project, and only a marked run joins it
  assert.deepEqual(ids(pickNext([plain('u1', 'a'), plain('u2', 'a'), marked('m1', 'a')], [], 9, Date.now(), new Map(), new Map(), {})), ['u1', 'm1']);
  assert.equal(mayJoin(marked('m', 'a'), { projects: { a: { max_fronts: 1 } } }), false);
  assert.equal(mayJoin(plain('u', 'a'), {}), false);
  assert.equal(mayJoin(plain('f', 'a', { front: { dir: 'x' } }), {}), true, 'a run already in its own copy keeps it');
});

test('parallel fronts: a marked run still obeys max_parallel, its account and everything that holds a run', () => {
  const queued = [marked('m1', 'a'), marked('m2', 'a'), plain('b1', 'b')];
  assert.deepEqual(ids(pickNext(queued, ['a'], 1, Date.now(), new Map(), new Map(), {})).length, 1, 'room for one: one starts');
  assert.deepEqual(ids(pickNext(queued, ['a'], 0, Date.now(), new Map(), new Map(), {})), [], 'no room: none');
  // on hold, or not before a time: it waits like any run
  assert.deepEqual(ids(pickNext([marked('h', 'a', { onHold: true }), marked('t', 'a', { notBefore: '2999-01-01T00:00:00Z' })], ['a'], 9, Date.now(), new Map(), new Map(), {})), []);
  // the account's room: a run going on in "a" uses its account's only place
  const dir = id => path.join(temp, `claude-${id}`);
  const config = {
    max_parallel: 3, limits: {},
    accounts: [{ id: 'team', name: 'Team', config_dir: dir('team'), max_parallel: 1 }, { id: 'max', name: 'Max', config_dir: dir('max'), max_parallel: 2 }],
    projects: { a: { account: 'team' }, c: { account: 'max' } },
  };
  assert.deepEqual(ids(withinAccounts([marked('m1', 'a')], ['a'], config)), [], "the account's room is taken by the run going on");
  assert.deepEqual(ids(withinAccounts([marked('m1', 'c')], ['c'], config)), ['m1'], 'an account with room: the front starts');
  assert.deepEqual(ids(withinAccounts([marked('m1', 'c'), marked('m2', 'c')], ['c'], config)), ['m1'], 'two places: the run going on and one front');
  // the forecast of the account's use counts a front as one more run of its project, up to max_fronts
  assert.equal(frontUnits([plain('u1', 'a'), plain('u2', 'a')], {}), 1);
  assert.equal(frontUnits([plain('u1', 'a'), marked('m1', 'a')], {}), 2);
  assert.equal(frontUnits([marked('m1', 'a'), marked('m2', 'a'), marked('m3', 'a')], {}), 2);
  assert.equal(frontUnits([plain('u1', 'a'), marked('m1', 'a')], { projects: { a: { max_fronts: 1 } } }), 1);
});

test('parallel fronts: a copy of its own only when the working copy is busy or kept by a paused run', () => {
  const none = new Map();
  assert.deepEqual([...frontsFor([marked('m', 'a')], [], [], none)], [], 'the working copy is free: the front works there');
  assert.deepEqual([...frontsFor([marked('m', 'a')], [], [{ project: 'a', front: false }], none)], ['m'], 'a run going on in the working copy');
  assert.deepEqual([...frontsFor([marked('m', 'a')], [], [{ project: 'a', front: true }], none)], [], 'only a front going on: the working copy is free');
  assert.deepEqual([...frontsFor([marked('m', 'a')], [], [], new Map([['a', new Set(['p'])]]))], ['m'], 'a paused run keeps the working copy');
  assert.deepEqual([...frontsFor([plain('u', 'a'), marked('m', 'a')], [], [], none)], ['m'], 'the unmarked run of the batch takes the working copy');
  assert.deepEqual([...frontsFor([marked('m1', 'a'), marked('m2', 'a')], [], [], none)], ['m2'], 'two fronts: the first takes the working copy');
  assert.deepEqual([...frontsFor([plain('f', 'a', { front: { dir: 'x' } })], [], [], none)], ['f'], 'a run already in its own copy stays there');
  // a paused front never keeps the project's working copy
  const paused = { id: 'p', project: 'a', status: 'paused', prepared: true, resumeFirst: true, front: { by: 'owner', dir: 'x' } };
  assert.equal(copyHolders([paused]).size, 0);
  assert.equal(copyHolders([{ ...paused, front: undefined }]).get('a')?.has('p'), true);
});

test('parallel fronts: marked and unmarked, with who did it, in the queue changes', () => {
  saveRun({ id: 'front-mark', project: 'site', title: 'Mark me', status: 'queued', steps: [], created: new Date().toISOString() });
  const run = markFront('front-mark', true, 'manager', 'touches only the docs');
  assert.deepEqual([run.front.by, run.front.reason], ['manager', 'touches only the docs']);
  assert.equal(readRun('front-mark').front.by, 'manager');
  let last = queueControl().changes[0];
  assert.deepEqual([last.by, last.action, last.reason], ['manager', 'front', 'touches only the docs']);
  // the owner's mark: the manager can't take it off
  markFront('front-mark', true, 'owner');
  assert.equal(readRun('front-mark').front.by, 'owner');
  assert.throws(() => markFront('front-mark', false, 'manager'), /only they change it/);
  editQueued('front-mark', { parallel: false }, { by: 'owner' });
  assert.equal(readRun('front-mark').front, undefined);
  last = queueControl().changes[0];
  assert.deepEqual([last.by, last.action], ['owner', 'no-front']);
  // through edit, with other changes too
  editQueued('front-mark', { parallel: true, reason: 'a separate page', title: 'Marked' }, { by: 'manager' });
  assert.deepEqual([readRun('front-mark').front.by, readRun('front-mark').front.reason, readRun('front-mark').title], ['manager', 'a separate page', 'Marked']);
  // a paused run may be marked; a run going on or ended, never
  saveRun({ id: 'front-paused', project: 'site', title: 'Paused', status: 'paused', steps: [] });
  assert.equal(markFront('front-paused', true, 'manager').front.by, 'manager');
  saveRun({ id: 'front-done', project: 'site', title: 'Done', status: 'done', steps: [] });
  assert.throws(() => markFront('front-done', true, 'manager'), /Only a run that waits/);
  // a run already in its own copy stays a front until it ends
  saveRun({ id: 'front-in', project: 'site', title: 'In', status: 'paused', steps: [], front: { by: 'manager', at: 'x', dir: 'somewhere' } });
  assert.throws(() => markFront('front-in', false, 'manager'), /copy of its own/);
});

// ---------- The git side ----------

const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// A bare origin with a main branch, and its clone as the project's working copy in <root>/proj.
function project() {
  const base = mkdtempSync(path.join(repos, 'p-'));
  const origin = path.join(base, 'origin.git');
  const seed = path.join(base, 'seed');
  const root = path.join(base, 'workspaces');
  mkdirSync(seed);
  mkdirSync(root);
  git(base, 'init', '-q', '--bare', '-b', 'main', origin);
  git(seed, 'init', '-q', '-b', 'main');
  writeFileSync(path.join(seed, 'README.md'), 'hello\n');
  writeFileSync(path.join(seed, '.gitignore'), 'node_modules/\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'first');
  git(seed, 'remote', 'add', 'origin', origin);
  git(seed, 'push', '-q', 'origin', 'main');
  git(root, 'clone', '-q', origin, 'proj');
  return { root, main: path.join(root, 'proj') };
}

// a file's text, whatever line endings the computer's git checks out (core.autocrlf)
const text = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const open = (root, id) => openFront({ projectId: 'proj', project: {}, id, base: 'main', branch: `chiefmate/${id}`, root });
const commitIn = (dir, file, text) => {
  writeFileSync(path.join(dir, file), text);
  git(dir, 'add', file);
  git(dir, 'commit', '-q', '-m', `add ${file}`);
};

test('parallel fronts: its own copy is a worktree on its own branch, and the working copy is left as it was', async () => {
  const { root, main } = project();
  writeFileSync(path.join(main, 'busy.txt'), 'a run at work in the working copy\n');
  const dir = await open(root, 'run-1');
  assert.equal(dir, frontDir('proj', 'run-1', root));
  assert.equal(dir, path.join(root, '.fronts', 'proj', 'run-1'));
  assert.equal(git(dir, 'branch', '--show-current'), 'chiefmate/run-1');
  assert.equal(text(path.join(dir, 'README.md')), 'hello\n');
  assert.equal(git(main, 'branch', '--show-current'), 'main', "the working copy's branch");
  assert.equal(git(main, 'status', '--porcelain'), '?? busy.txt', "the working copy's uncommitted work");
  // a folder with files already there is never opened over
  mkdirSync(frontDir('proj', 'run-2', root), { recursive: true });
  writeFileSync(path.join(frontDir('proj', 'run-2', root), 'mine.txt'), 'x');
  await assert.rejects(open(root, 'run-2'), /already has files/);
  assert.equal(readFileSync(path.join(frontDir('proj', 'run-2', root), 'mine.txt'), 'utf8'), 'x');
  // the run's folder everywhere a step works
  assert.equal(runCopy({ id: 'run-1', project: 'proj', front: { by: 'owner', dir } }), frontDir('proj', 'run-1'));
  assert.equal(runCopy({ id: 'run-1', project: 'proj', front: { by: 'owner' } }), projectDir('proj'), 'marked but in the working copy');
  assert.equal(runCopy({ id: 'run-1', project: 'proj' }), projectDir('proj'));
});

test('parallel fronts: when the run ends, a committed copy goes (its branch stays) and one with uncommitted work stays', async () => {
  const { root, main } = project();
  const done = { id: 'done-1', project: 'proj', status: 'done', branch: 'chiefmate/done-1', front: { by: 'manager', at: 'x' } };
  const dir = await open(root, done.id);
  done.front.dir = dir;
  commitIn(dir, 'work.txt', 'done\n');
  mkdirSync(path.join(dir, 'node_modules'));
  writeFileSync(path.join(dir, 'node_modules', 'x.js'), 'ignored');
  assert.deepEqual(await closeFront(done, { root }), { removed: true });
  assert.equal(existsSync(dir), false);
  assert.equal(git(main, 'rev-parse', '--verify', '-q', 'chiefmate/done-1').length, 40, 'its branch stays');
  assert.equal(noteClosed(done, { removed: true }, root), null);
  assert.ok(done.front.removed);
  assert.deepEqual(await closeFront(done, { root }), { gone: true });

  const kept = { id: 'kept-1', project: 'proj', status: 'failed', branch: 'chiefmate/kept-1', front: { by: 'manager', at: 'x' } };
  const keptDir = await open(root, kept.id);
  kept.front.dir = keptDir;
  writeFileSync(path.join(keptDir, 'README.md'), 'changed\n');
  writeFileSync(path.join(keptDir, 'new.txt'), 'new\n');
  const result = await closeFront(kept, { root });
  assert.equal(result.removed, false);
  assert.deepEqual(result.files.sort(), ['README.md', 'new.txt']);
  assert.equal(readFileSync(path.join(keptDir, 'new.txt'), 'utf8'), 'new\n', 'the uncommitted work is all there');
  assert.match(noteClosed(kept, result, root), /was kept in/);
  assert.equal(kept.front.kept.files, 2);
  // a folder in .fronts that is not a worktree is never removed
  const stray = frontDir('proj', 'stray', root);
  mkdirSync(stray, { recursive: true });
  writeFileSync(path.join(stray, 'note.txt'), 'x');
  const strayRun = { id: 'stray', project: 'proj', status: 'done', front: { by: 'manager', at: 'x' } };
  const strayResult = await closeFront(strayRun, { root });
  assert.deepEqual([strayResult.removed, strayResult.stray], [false, true]);
  assert.ok(existsSync(path.join(stray, 'note.txt')));
  // and it says so: Chiefmate does not remove it, the owner deletes it (not "removed at its next start")
  assert.match(noteClosed(strayRun, strayResult, root), /is not a worktree of the project: Chiefmate does not remove it/);
  assert.equal(strayRun.front.kept.stray, true);
});

test('parallel fronts: the sweep at the start removes only the committed copies of runs that ended', async () => {
  const { root } = project();
  const runs = {
    ended: { id: 'ended', project: 'proj', status: 'done', front: { by: 'manager', at: 'x' } },
    dirty: { id: 'dirty', project: 'proj', status: 'canceled', front: { by: 'manager', at: 'x' } },
    going: { id: 'going', project: 'proj', status: 'queued', front: { by: 'manager', at: 'x' } },
  };
  for (const r of Object.values(runs)) r.front.dir = await open(root, r.id);
  await open(root, 'unknown');
  writeFileSync(path.join(runs.dirty.front.dir, 'left.txt'), 'x');
  const saved = [];
  const lines = [];
  const result = await sweepFronts({ runOf: id => runs[id] ?? null, save: r => saved.push(r.id), ended: r => ['done', 'failed', 'canceled'].includes(r.status), root, log: l => lines.push(l) });
  assert.deepEqual(result, { removed: ['ended'], kept: ['dirty'] });
  assert.equal(existsSync(runs.ended.front.dir), false);
  for (const id of ['dirty', 'going', 'unknown']) assert.ok(existsSync(frontDir('proj', id, root)), id);
  assert.ok(existsSync(path.join(runs.dirty.front.dir, 'left.txt')));
  assert.deepEqual(saved.sort(), ['dirty', 'ended']);
  assert.equal(lines.length, 1);
});

test('parallel fronts: after a restart, the run resumes in its own copy, made again from its branch when it is gone', async () => {
  const { root, main } = project();
  const id = 'resume-1';
  const dir = await open(root, id);
  commitIn(dir, 'step1.txt', 'first step\n');
  // Chiefmate stopped in the middle of a step: the run goes back to the queue (recoverInterrupted) still in its own copy
  const run = { id, project: 'proj', status: 'queued', prepared: true, resumeFirst: true, branch: `chiefmate/${id}`, front: { by: 'owner', at: 'x', dir } };
  assert.equal(copyHolders([run]).size, 0, 'it never keeps the working copy');
  assert.deepEqual(ids(pickNext([run], ['proj'], 3, Date.now(), new Map(), new Map(), {})), [id], 'it joins the run going on in the working copy');
  assert.deepEqual([...frontsFor([run], [], [], new Map())], [id], 'in its own copy, even with the working copy free');
  assert.equal(await reopenFront({ projectId: 'proj', project: {}, id, branch: run.branch, root }), false, 'still there: nothing to do');
  // its folder was deleted: made again from its branch, with what was committed
  rmSync(dir, { recursive: true, force: true });
  assert.equal(await reopenFront({ projectId: 'proj', project: {}, id, branch: run.branch, root }), true);
  assert.equal(text(path.join(dir, 'step1.txt')), 'first step\n');
  assert.equal(git(dir, 'branch', '--show-current'), run.branch);
  assert.equal(git(main, 'branch', '--show-current'), 'main');
});

test("parallel fronts: a step in its own copy sees only that copy, and other steps see no front", () => {
  const ws = mkdtempSync(path.join(repos, 'ws-'));
  const data = path.join(ws, 'data');
  for (const dir of ['proj', 'other', '.fronts/proj/r1', '.fronts/proj/r2', '.fronts/other/r9']) mkdirSync(path.join(ws, dir), { recursive: true });
  const config = { projects: { proj: {}, other: {} } };
  const has = (denied, dir) => denyRules(path.join(ws, ...dir.split('/'))).every(rule => denied.includes(rule));
  const front = stepAccess({ config, projectId: 'proj', project: {}, libraries: [], copy: path.join(ws, '.fronts', 'proj', 'r1'), workspaces: ws, data }).denied;
  assert.ok(has(front, '.fronts/proj/r2'), "another run's front of the same project");
  assert.ok(has(front, '.fronts/other'), "another project's fronts");
  assert.ok(has(front, 'proj'), "the project's working copy");
  assert.ok(has(front, 'other'), "another project's working copy");
  assert.ok(!has(front, '.fronts/proj/r1'), 'its own copy');
  assert.ok(!has(front, '.fronts'));
  const step = stepAccess({ config, projectId: 'proj', project: {}, libraries: [], copy: path.join(ws, 'proj'), workspaces: ws, data }).denied;
  assert.ok(has(step, '.fronts'), 'a step in the working copy sees no front');
  assert.ok(!has(step, 'proj'));
  const before = stepAccess({ config, projectId: 'proj', project: {}, libraries: [], workspaces: ws, data }).denied;
  assert.ok(has(before, '.fronts') && !has(before, 'proj'), 'without a copy given, as before, with the fronts denied');
});

// ---------- What the owner and the manager see: the owner's "Do now in parallel", the waits, the lines, the files in common ----------

test('parallel fronts: "Do now in parallel" is the owner\'s, marks the run and puts it first without holding the others', () => {
  const at = Date.now();
  saveRun({ id: 'front-now-a', project: 'shop', title: 'First', status: 'queued', steps: [], created: new Date(at - 60_000).toISOString() });
  saveRun({ id: 'front-now-b', project: 'shop', title: 'Urgent', status: 'queued', steps: [], created: new Date(at).toISOString(), onHold: { by: 'manager', at: 'x' }, after: ['front-now-a'] });
  assert.throws(() => frontNow('front-now-b', 'manager'), /only for/);
  const run = frontNow('front-now-b', 'owner', 'blocks the release');
  assert.deepEqual([run.front.by, run.front.reason, run.movedBy, !!run.onHold, run.after], ['owner', 'blocks the release', 'owner', false, null]);
  // first in the queue, and nothing else of its project is held for it (no "Do now")
  assert.equal(queue.queueInTurn().find(r => r.project === 'shop').id, 'front-now-b');
  assert.equal(queueControl().doNow, null);
  assert.deepEqual(queueControl().changes.slice(0, 2).map(c => c.action).sort(), ['front', 'move']);
  assert.throws(() => markFront('front-now-b', false, 'manager'), /only they change it/);
  assert.equal(markFront('front-now-b', false, 'owner').front, undefined);
});

test('parallel fronts: a marked run says why it still waits for its project', () => {
  const run = marked('w1', 'shop');
  assert.equal(frontWait(run, new Map(), {}), null);
  assert.equal(frontWait(run, new Map([['shop', 1]]), {}), null);
  assert.deepEqual(frontWait(run, new Map([['shop', 2]]), {}), { why: 'full', going: 2, max: 2 });
  assert.deepEqual(frontWait(run, new Map([['shop', 1]]), { projects: { shop: { max_fronts: 1 } } }), { why: 'off', going: 1, max: 1 });
  assert.equal(frontWait(plain('w2', 'shop'), new Map([['shop', 5]]), {}), null);
});

test('parallel fronts: the paths a run\'s text names', () => {
  const paths = citedPaths({ title: 'Fix the queue', instruction: 'Change `src/queue.mjs:344` and ui/app.js, then README.md (~150) and the docs/ folder. Not --parallel/--no-parallel, https://example.com/a.js, C:/Users/x/a.js, /etc/hosts or ../up.js. E.g. done.' });
  assert.deepEqual(paths.sort(), ['README.md', 'docs/', 'src/queue.mjs', 'ui/app.js']);
});

test('parallel fronts: with no run marked, the manager\'s lines are as before', () => {
  const runs = [plain('m1', 'shop', { title: 'One', created: '2026-12-06T10:00:00Z' }), plain('m2', 'shop', { title: 'Two', created: '2026-12-06T10:01:00Z' })];
  const lines = queueManagerLines({}, runs, Date.now(), new Map());
  assert.match(lines[0], /^Queue, in the order the turns go \(one run per project at a time\): 1\. One/);
  // (the queue's latest changes may name earlier marks: those are history, not a front now)
  assert.ok(!lines.filter(l => !l.startsWith('Changes to the queue')).join('\n').includes('arallel front'));
  assert.deepEqual(frontLines(frontsView(runs, {}, { ended: r => r.status === 'done', touched: () => [] })), []);
});

test('parallel fronts: the manager sees who marked each front, why, its max_fronts and the copies kept', () => {
  const runs = [
    plain('l1', 'shop', { title: 'Going', status: 'running', started: 'x' }),
    marked('l2', 'shop', { title: 'Urgent fix', front: { by: 'owner', at: 'x', reason: 'blocks the release' }, created: '2026-12-06T10:00:00Z' }),
  ];
  const lines = queueManagerLines({ projects: { shop: { max_fronts: 3 } } }, runs, Date.now(), new Map()).join('\n');
  assert.match(lines, /PARALLEL FRONT marked by .+ \(why: blocks the release\)/);
  assert.match(lines, /a run marked as a parallel front may start beside another run of its project/);
  assert.match(lines, /Parallel fronts \(each marked by hand, never by default\): "Urgent fix" \[l2\] \(project shop, queued, marked by .+, why: blocks the release; up to 3 runs of its project at once \(max_fronts\)/);
  // its files in common with the run going on, and an own copy kept for work not committed
  const view = frontsView(runs, { projects: { shop: { max_fronts: 1 } } }, { ended: () => false, touched: r => (r.id === 'l1' ? ['src/a.js', 'src/b.js'] : ['src/a.js']) });
  assert.deepEqual(view.runs[0].overlap, [{ id: 'l1', title: 'Going', status: 'running', files: ['src/a.js'], count: 1 }]);
  const text = frontLines(view, { owner: 'Sam' }).join('\n');
  assert.match(text, /marked by Sam/);
  assert.match(text, /up to 1 run of its project at once \(max_fronts\), so it waits for its project like any run/);
  assert.match(text, /FILES IN COMMON \(a warning, nothing is held\): with "Going" \[l1\] \(running\): src\/a\.js/);
  assert.deepEqual(frontLines({ runs: [], kept: [{ id: 'k', title: 'Kept', dir: 'D', why: 'changes not committed' }] }), [
    'Parallel fronts\' own copies kept after their run ended, with work not committed: "Kept" [k] in D (changes not committed). Chiefmate removes each one at its next start once nothing is left uncommitted.',
  ]);
  // a folder that is not a worktree is the owner's to delete: never promised a removal at the next start
  assert.deepEqual(frontLines({ runs: [], kept: [{ id: 's', title: 'Stray', dir: 'S', why: 'it is not a worktree of the project', stray: true }] }), [
    'Parallel fronts\' folders that are not worktrees of their project (Chiefmate never removes them; the owner deletes each one once nothing in it is wanted): "Stray" [s] in S.',
  ]);
});

test('parallel fronts: the files a front has in common with the runs of its project at work, read from their branches', async () => {
  const { root, main } = project();
  const branch = (name, files) => {
    git(main, 'checkout', '-q', '-b', name, 'origin/main');
    for (const [file, text] of files) {
      mkdirSync(path.dirname(path.join(main, file)), { recursive: true });
      commitIn(main, file, text);
    }
    git(main, 'checkout', '-q', 'main');
  };
  branch('chiefmate/going', [['src/a.js', 'a\n'], ['docs/guide.md', 'g\n'], ['README.md', 'changed\n']]);
  branch('chiefmate/front', [['src/a.js', 'other a\n'], ['src/c.js', 'c\n']]);
  const config = { projects: { proj: { main_branch: 'main' } } };
  const going = { id: 'o-going', project: 'proj', title: 'Going', status: 'running', started: 'x', branch: 'chiefmate/going', base: 'main' };
  const front = { id: 'o-front', project: 'proj', title: 'Front', status: 'queued', branch: 'chiefmate/front', instruction: 'Also fix docs/guide.md.', front: { by: 'manager', at: 'x' } };
  const fresh = { id: 'o-new', project: 'proj', title: 'New', status: 'queued', branch: 'chiefmate/none-yet', instruction: 'Touch the docs/ only.', front: { by: 'owner', at: 'x' } };
  assert.deepEqual((await touchedFiles(going, config, root)).sort(), ['README.md', 'docs/guide.md', 'src/a.js']);
  // its branch's commits and the paths its text names, against the branch of the run going on
  const overlap = await overlapNow(front, [going, front], config, root);
  assert.deepEqual(overlap.map(o => [o.id, o.files.sort()]), [['o-going', ['docs/guide.md', 'src/a.js']]]);
  assert.match(overlapText(overlap), /FILES IN COMMON/);
  // a run not started yet: only its text (a folder named); and nothing with no other run at work
  assert.deepEqual((await overlapNow(fresh, [going, fresh], config, root))[0].files, ['docs/guide.md']);
  assert.deepEqual(await overlapNow(front, [{ ...going, status: 'done' }, front], config, root), []);
  // what the app's state reads: kept from the last reading, never waiting for git
  assert.deepEqual(touchedNow(going, config, root).sort(), ['README.md', 'docs/guide.md', 'src/a.js']);
  const unknown = { ...front, id: 'o-unread', branch: 'chiefmate/unread' };
  assert.equal(touchedNow(unknown, config, root), null);
  assert.deepEqual(overlapOf(unknown, [going, unknown], r => touchedNow(r, config, root)).map(o => o.id), ['o-going']);
  // The first lookup started a background git diff. Windows keeps its working directory locked until it exits.
  for (let i = 0; i < 200 && touchedNow(unknown, config, root) === null; i++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.deepEqual(touchedNow(unknown, config, root), []);
});
