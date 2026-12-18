// Tests of the fixes of conflicts Chiefmate queues (src/merge.mjs, queueFix; made-up runs only: nothing is queued), the
// manager's merge and the local merge into a clone of its own (a temporary git repository).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-merge-'));
process.env.CHIEFMATE_DATA ??= path.join(temp, 'data');
const { queueFix } = await import('../src/merge.mjs');

after(() => rmSync(temp, { recursive: true, force: true }));

test('a fix of a fix whose old run was merged since gets no fix of its own: it has nothing left to bring', () => {
  const config = { projects: { p: {} } };
  const original = { id: 'r1', project: 'p', status: 'done', branch: 'chiefmate/r1', pullRequest: 'https://github.com/o/r/pull/41', ended: '2026-12-07T20:00:00.000Z', merged: { at: '2026-12-08T04:03:36.000Z', by: 'outside', how: 'pr' } };
  const fix = { id: 'r2', project: 'p', status: 'done', branch: 'chiefmate/r2', pullRequest: 'https://github.com/o/r/pull/42', fixOf: 'r1', ended: '2026-12-08T03:51:00.000Z' };
  assert.deepEqual(queueFix(fix, { base: 'main', config, runs: [original, fix] }), { fix: null, queued: false, obsolete: { run: 'r1', url: 'https://github.com/o/r/pull/41' } });
  // the same with an Approve of the owner's that failed on the conflict: still nothing to queue or carry it
  assert.equal(queueFix(fix, { base: 'main', approved: { at: '2026-12-08T04:10:00.000Z' }, config, runs: [original, fix] }).obsolete?.run, 'r1');
  // while the old run waits, the fix of the fix goes on as before (here, the one already queued)
  const waiting = { ...original, merged: undefined };
  const next = { id: 'r3', project: 'p', status: 'queued', created: '2026-12-08T04:04:00.000Z', fixOf: 'r2' };
  const found = queueFix(fix, { base: 'main', config, runs: [waiting, fix, next] });
  assert.deepEqual([found.fix?.id, found.queued, found.obsolete], ['r3', false, undefined]);
  // a run that fixes nothing is never taken for one
  const plain = { id: 'r4', project: 'p', status: 'done', branch: 'chiefmate/r4', pullRequest: 'https://github.com/o/r/pull/44', ended: '2026-12-08T03:00:00.000Z' };
  const own = { id: 'r5', project: 'p', status: 'queued', created: '2026-12-08T04:05:00.000Z', fixOf: 'r4' };
  assert.equal(queueFix(plain, { base: 'main', config, runs: [original, plain, own] }).fix?.id, 'r5');
});

test("the manager's merge: a run of level 1 or a fix carrying the owner's Approve goes; anything else only on the owner's words of the last day", async () => {
  const { managerMergeBlock, mergePr } = await import('../src/merge.mjs');
  const at = new Date().toISOString();
  const conversation = [{ who: 'you', text: 'Pode juntar o PR 34 do Riffdex.', at }, { who: 'manager', text: 'junta o 35', at }];
  assert.equal(managerMergeBlock({ run: { level: 1 } }, { conversation }), null, 'level 1: the standing authorization');
  assert.equal(managerMergeBlock({ run: { level: 2, ownerApproved: { at } } }, { conversation }), null, "a conflict's fix carries the owner's Approve");
  for (const run of [{ level: 2 }, { level: 3 }, {}, null]) assert.match(managerMergeBlock({ run }, { conversation }), /--owner-said/, JSON.stringify(run));
  assert.equal(managerMergeBlock({ run: { level: 2 }, ownerSaid: 'pode juntar o PR 34' }, { conversation }), null, 'their words, case and the final dot aside');
  assert.equal(managerMergeBlock({ ownerSaid: 'pode juntar o PR 34' }, { conversation }), null, 'a pull request no run made, on their words');
  const others = managerMergeBlock({ run: { level: 3 }, ownerSaid: 'junta o 35' }, { conversation });
  assert.ok(others && !others.includes('--owner-said'), "the manager's own words never count");
  const old = [{ who: 'you', text: 'pode juntar o PR 34', at: new Date(Date.now() - 25 * 3_600_000).toISOString() }];
  assert.ok(managerMergeBlock({ run: { level: 2 }, ownerSaid: 'pode juntar o PR 34' }, { conversation: old }), 'words older than a day');
  // refused before GitHub is asked anything
  let asked = 0;
  const gh = async () => { asked++; return { code: 0, output: '' }; };
  await assert.rejects(mergePr('o/r#1', { by: 'manager', head: 'abcdef1' }, { projects: {} }, { gh }), e => e.why === 'owner');
  assert.equal(asked, 0);
});

test("a local merge puts Chiefmate's own copy of the settings aside: it neither holds the merge nor goes in a commit", async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
  const { mergeLocal, ownFiles, SAVE_MESSAGE } = await import('../src/merge.mjs');
  const repo = path.join(temp, 'own-files');
  const copy = path.join(repo, 'docs', 'settings');
  mkdirSync(copy, { recursive: true });
  const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('config', 'commit.gpgsign', 'false');
  writeFileSync(path.join(repo, 'a.txt'), 'a\n');
  writeFileSync(path.join(copy, 'chiefmate.json'), '{ "old": true }\n');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  const config = { backup_dir: copy };
  assert.deepEqual(ownFiles(repo, config), ['docs/settings/chiefmate.json']);
  assert.deepEqual(ownFiles(repo, { backup_dir: path.join(temp, 'elsewhere') }), [], 'a copy outside the clone');
  assert.deepEqual(ownFiles(repo, {}), []);
  const branch = name => {
    git('checkout', '-q', '-b', name);
    writeFileSync(path.join(repo, `${name}.txt`), `${name}\n`);
    git('add', `${name}.txt`);
    git('commit', '-q', '-m', name);
    git('checkout', '-q', 'main');
  };
  const fresh = '{ "new": true }\n';
  // Only the settings' copy changed (Chiefmate rewrote it): the merge goes, with no commit of it, and the copy is back.
  branch('one');
  writeFileSync(path.join(copy, 'chiefmate.json'), fresh);
  assert.deepEqual(await mergeLocal({ dir: repo, branch: 'one', base: 'main' }, { config }), { saved: null });
  assert.equal(readFileSync(path.join(copy, 'chiefmate.json'), 'utf8'), fresh, 'the copy was not written back');
  assert.ok(!git('log', '--format=%s').includes(SAVE_MESSAGE), 'the copy was saved in a commit');
  assert.ok(git('log', '-1', '--format=%s').startsWith('Merge'), 'no merge');
  // The owner's own change still holds the merge without --save-pending, and the copy is back all the same.
  branch('two');
  writeFileSync(path.join(repo, 'a.txt'), 'the owner\n');
  await assert.rejects(mergeLocal({ dir: repo, branch: 'two', base: 'main' }, { config }), e => e.pending);
  assert.equal(readFileSync(path.join(copy, 'chiefmate.json'), 'utf8'), fresh, 'a refused merge lost the copy');
  // With --save-pending, the owner's change goes in the commit, never the copy.
  const { saved } = await mergeLocal({ dir: repo, branch: 'two', base: 'main' }, { savePending: true, config });
  assert.deepEqual(saved.files, ['a.txt']);
  assert.equal(git('show', '--format=', '--name-only', saved.commit), 'a.txt', 'the copy went in the saved commit');
  assert.equal(readFileSync(path.join(copy, 'chiefmate.json'), 'utf8'), fresh);
  assert.equal(git('status', '--porcelain', '--untracked-files=no'), 'M docs/settings/chiefmate.json');
});
