// Tests of the conflict fixes Chiefmate queues (src/merge.mjs, made-up runs and local repositories only), the
// manager's merge and the local merge into a clone of its own (a temporary git repository).
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-merge-'));
process.env.CHIEFMATE_DATA = path.join(temp, 'data');
process.env.CHIEFMATE_TEST = process.env.CHIEFMATE_SMOKE = '1';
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

test('a reference alone is never a fix, even a merged run on the same board item', async () => {
  const { fixFor } = await import('../src/merge.mjs');
  const old = { id: 'original', project: 'sample', branch: 'work/source', pullRequest: 'https://github.com/o/r/pull/83', plan: 41, ended: '2026-01-01' };
  const other = { id: 'other', project: old.project, status: 'done', created: '2026-01-02', merged: {}, plan: old.plan };
  for (const instruction of [old.id, old.branch, old.pullRequest, 'PR #83', 'Resolve the conflict of pull request #83']) {
    assert.equal(fixFor(old, [{ ...other, instruction }]), null);
  }
  assert.equal(fixFor(old, [{ ...other, project: 'another', fixOf: old.id }]), null);
  const marked = { id: 'marked', project: old.project, status: 'queued', fixOf: old.id, created: '2026-01-01' };
  assert.equal(fixFor(old, [marked, { ...other, instruction: old.id }]), marked);
});

async function conflictRepo(name) {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const dir = path.join(temp, name);
  mkdirSync(dir);
  const git = (...args) => execFileSync('git', args, { cwd: dir, windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
  const commit = (file, text) => {
    writeFileSync(path.join(dir, file), text + '\n');
    git('add', file);
    git('commit', '-qm', text);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.org');
  git('config', 'commit.gpgsign', 'false');
  const baseCommit = commit('sample.txt', 'start');
  git('checkout', '-qb', 'source');
  const head = commit('sample.txt', 'change');
  git('checkout', '-q', 'main');
  const base = commit('sample.txt', 'main');
  git('checkout', '-qb', 'unrelated');
  commit('different.txt', 'another assignment');
  git('checkout', '-q', 'main');
  const now = Date.now();
  const old = { id: name + '-old', project: name, title: 'Initial task', branch: 'source', base: 'main', status: 'done',
    pullRequest: 'https://github.com/o/r/pull/83', level: 2, plan: 41, baseCommit, created: new Date(now - 5000).toISOString(), ended: new Date(now - 4000).toISOString() };
  const other = { ...old, id: name + '-other', instruction: 'Compare with ' + old.id, branch: 'unrelated',
    pullRequest: 'https://github.com/o/r/pull/84', created: new Date(now - 3000).toISOString(), ended: new Date(now - 2000).toISOString(), merged: { by: 'owner' } };
  const config = { projects: { [name]: { repository: dir, main_branch: 'main', local_clone: dir } }, quick_model: false };
  const { saveRun, listRuns, readRun } = await import('../src/store.mjs');
  const { checkDeliveries } = await import('../src/merge.mjs');
  const { decisionCards } = await import('../src/decisions.mjs');
  const check = () => checkDeliveries({ config, project: name, workspaces: path.join(temp, 'copies') });
  const card = () => decisionCards({ config, attention: [{ id: 'pr:' + old.id, kind: 'pr', level: 'important', run: old.id }],
    items: [], questions: [], pushes: [], cleanups: [], runs: listRuns() })[0];
  const fixes = () => listRuns().filter(r => r.fixOf === old.id);
  const repair = () => {
    git('checkout', '-qb', 'repair', 'main');
    assert.throws(() => git('merge', '--no-edit', 'source'));
    const tip = commit('sample.txt', 'combined');
    git('checkout', '-q', 'main');
    return { ...other, id: name + '-repair', branch: 'repair', merged: null, instruction: 'Resolve the difference',
      pullRequest: 'https://github.com/o/r/pull/90', mergeCheck: { head: tip, base, clean: true } };
  };
  return { dir, git, old, other, config, saveRun, readRun, check, card, fixes, repair, head, base };
}

test('a real conflict queues exactly one repair despite a misleading merged task and a queued mention', async () => {
  const { old, other, saveRun, check, card, fixes } = await conflictRepo('new-conflict');
  saveRun(old);
  saveRun(other);
  saveRun({ ...other, id: 'pending-mention', merged: null, status: 'queued', pullRequest: null });
  const [seen] = await check();
  assert.equal(seen.queued, true);
  assert.equal(fixes().length, 1);
  const [fix] = fixes();
  assert.deepEqual([fix.plan, fix.level, fix.origin, fix.review.agent], [41, 2, 'conflict', 'manager']);
  assert.equal(fix.ownerApproved, undefined);
  assert.equal(card().hold.fix.run, fix.id);
  assert.equal(card().hold.progress, 'queued');
  assert.equal(card().approve, false);
  assert.deepEqual(await check(), []);
  assert.equal(fixes().length, 1);
  saveRun({ ...fix, status: 'canceled' });
  assert.deepEqual(await check(), []);
  assert.equal(fixes().length, 1, 'a canceled task stays canceled on an unchanged check');
});

test('a conflict missed by an older check is repaired once even when both heads are unchanged', async () => {
  const { old, other, saveRun, check, fixes, base, head } = await conflictRepo('old-conflict');
  saveRun({ ...old, conflict: { at: old.ended, base: 'main' }, mergeCheck: { base, head, clean: false, at: old.ended } });
  saveRun(other);
  await check();
  assert.equal(fixes().length, 1);
  await check();
  assert.equal(fixes().length, 1);
});

test('Git confirms a separate repair without a text citation and invalidates it when the repair branch is rewritten', async () => {
  const { git, old, other, saveRun, check, card, fixes, repair, config, readRun } = await conflictRepo('carried');
  const real = repair();
  saveRun(old);
  saveRun({ ...other, instruction: 'Something else' });
  saveRun(real);
  const [seen] = await check();
  assert.equal(seen.fix, real.id);
  assert.equal(seen.queued, false);
  assert.equal(fixes().length, 0);
  assert.equal(card().hold.fix.run, real.id);
  assert.equal(card().hold.progress, 'ready');
  const existing = queueFix(readRun(old.id), { approved: { at: old.ended }, config });
  assert.equal(existing.fix.id, real.id);
  assert.equal(existing.fix.ownerApproved, undefined);
  assert.equal(readRun(real.id).ownerApproved, undefined);
  git('branch', '-f', 'repair', 'unrelated');
  await check();
  assert.equal(fixes().length, 1);
  assert.equal(card().hold.fix.run, fixes()[0].id);
});

test('local failed approvals only follow the generated repair and never a task that names the old one', async () => {
  const { mergeRun } = await import('../src/merge.mjs');
  const { old, other, saveRun, config, dir, fixes, readRun, head } = await conflictRepo('local-failure');
  saveRun({ ...old, pullRequest: null, delivered: dir, deliveredCommit: head });
  saveRun({ ...other, pullRequest: null, delivered: dir });
  await assert.rejects(mergeRun(old.id, { by: 'owner' }, config), error => error.conflict === true);
  assert.equal(fixes().length, 1);
  assert.equal(fixes()[0].ownerApproved.run, old.id);
  assert.equal(readRun(other.id).ownerApproved, undefined);
});

test('a local manual repair contains the old commits but cannot inherit a failed approval', async () => {
  const { mergeRun, fixFor } = await import('../src/merge.mjs');
  const { old, saveRun, readRun, repair, config, dir, fixes, head } = await conflictRepo('local-carried');
  const newer = repair();
  const manual = { ...newer, pullRequest: null, delivered: dir, deliveredCommit: newer.mergeCheck.head };
  saveRun({ ...old, pullRequest: null, delivered: dir, deliveredCommit: head });
  saveRun(manual);
  await assert.rejects(mergeRun(old.id, { by: 'owner' }, config), error => error.conflict === true);
  const failed = readRun(old.id);
  assert.equal(fixes().length, 0);
  assert.equal(fixFor(failed)?.id, manual.id);
  assert.equal(readRun(manual.id).ownerApproved, undefined);
  assert.equal(fixFor(failed, [{ ...manual, status: 'canceled' }]), null);
  assert.equal(fixFor(failed, [{ ...manual, discarded: { by: 'owner' } }]), null);
  assert.equal(fixFor(failed, [{ ...manual, fixOf: 'another' }]), null);
  assert.equal(fixFor(failed, [{ ...manual, deliveredCommit: head }]), null);
});
