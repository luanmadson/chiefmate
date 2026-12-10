// Tests of the fixes of conflicts Chiefmate queues (src/merge.mjs, queueFix). Made-up runs only: nothing is queued.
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
