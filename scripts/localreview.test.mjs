// A real local Git history and an isolated data folder. No sign-in, network or model calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { cardOutcomes } from '../ui/outcomes.js';
import { removeTestFolder } from './fixtures.mjs';

const root = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-local-review-'));
process.env.CHIEFMATE_DATA = root;
process.env.CHIEFMATE_SMOKE = '1';
const { decide, decisionCards } = await import('../src/decisions.mjs');
const { readDecisionLog, readRun, saveRun } = await import('../src/store.mjs');
after(() => removeTestFolder(root));

function fixture() {
  const dir = mkdtempSync(path.join(root, 'clone-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Local test');
  git('config', 'user.email', 'test@example.org');
  git('config', 'commit.gpgsign', 'false');
  function commit(text, name = 'report.md') {
    writeFileSync(path.join(dir, name), text);
    git('add', '-f', '--', name);
    git('commit', '-qm', 'Update');
    return git('rev-parse', 'HEAD');
  }
  const baseCommit = commit('Original');
  git('switch', '-qc', 'topic/local');
  const deliveredCommit = commit('New text');
  const id = path.basename(dir);
  const config = { accounts: [{ id: 'team' }, { id: 'other', kind: 'codex' }], projects: { shop: {
    name: 'Shop', deliver: 'local', local_clone: dir, main_branch: 'main', account: 'team',
  } } };
  const run = saveRun({ id, project: 'shop', title: 'Report', kind: 'mission', mission: 'daily', level: 1, status: 'done',
    ended: new Date().toISOString(), base: 'main', branch: 'topic/local', baseCommit, deliveredCommit, delivered: dir,
    talk: [{ who: 'owner', status: 'delivered', step: 1, text: 'Include this last condition' },
      { who: 'owner', status: 'queued', step: 1, text: 'Not delivered' }],
    instruction: 'Check the report', additions: [{ text: 'Extra guidance' }], review: null,
    steps: [{ agent: 'writer', status: 'done', report: 'Follow the last instruction.\n' + 'x'.repeat(5000) + 'Final detail' }], checks: [],
  });
  const card = () => decisionCards({ config, attention: [{ id: 'pr:' + id, run: id, kind: 'pr' }], questions: [], pushes: [], cleanups: [], runs: [readRun(id)] })[0];
  const click = (action, { head, rev } = {}, review) => decide({ card: 'pr:' + id, action, head, rev }, [card()].filter(Boolean), { config, review });
  const preview = () => click('check-review');
  const start = (shown, review) => click('request-review', shown, review);
  async function wait(state) {
    for (let i = 0; i < 100 && card()?.localReview === 'running'; i++) await sleep(25);
    assert.equal(card()?.localReview, state);
  }
  return { id, run, commit, git, config, card, preview, start, wait };
}

const response = JSON.stringify({ verdict: 'changes', reason: 'The totals disagree.' });
const buttons = card => cardOutcomes(card, s => s).map(row => row.action);

test('the owner asks only for a review, once, and reads the exact opinion without a new turn', async () => {
  const { id, run, git, card, preview, start, wait } = fixture();
  const before = readRun(id);
  assert.ok(buttons(card()).includes('check-review'));
  const shown = await preview();
  assert.equal(shown.head, run.deliveredCommit);
  assert.equal(shown.account, 'team');
  assert.equal(shown.changed, false);
  assert.equal(shown.reason, undefined);
  let calls = 0;
  const gate = Promise.withResolvers();
  const review = async ({ prompt, tool, verify }) => {
    calls++;
    assert.equal(tool, 'claude');
    assert.match(prompt, /Extra guidance/);
    assert.match(prompt, /Include this last condition/);
    assert.doesNotMatch(prompt, /Not delivered/);
    assert.match(prompt, /Final detail/);
    assert.match(prompt, /\+New text/);
    await verify();
    await gate.promise;
    return response;
  };
  const results = await Promise.allSettled([start(shown, review), start(shown, review)]);
  assert.equal(results.filter(r => r.value?.done === 'review_started').length, 1);
  assert.equal(card().localReview, 'running');
  assert.doesNotMatch(card().risk, /No risk noted/);
  assert.ok(!buttons(card()).includes('check-review'));
  gate.resolve();
  await wait('recorded');
  for (const result of [await preview(), await start(shown, review)]) {
    assert.equal(result.done, 'review_saved');
    assert.equal(result.head, shown.head);
    assert.equal(result.reason, 'The totals disagree.');
    assert.equal(result.verdict, 'changes');
  }
  assert.equal(calls, 1);
  assert.deepEqual(readRun(id), before);
  assert.equal(card().approval, 1);
  assert.equal(card().approve, true);
  assert.equal(card().advice, null);
  assert.doesNotMatch(card().risk, /No risk noted/);
  assert.equal(git('rev-parse', 'main'), run.baseCommit);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(readDecisionLog().filter(e => e.ref === 'pr:' + id && e.to === 'review_started').length, 1);
});

test('edits before, during and after a review never carry an opinion to another version', async () => {
  const { preview, start, wait, commit, config, run, git } = fixture();
  const old = await preview();
  await assert.rejects(start({ head: old.head }));
  config.projects.shop.review_tool = 'codex';
  assert.equal((await preview()).account, 'other');
  await assert.rejects(start(old));
  config.projects.shop.review_tool = undefined;
  commit('Change before');
  await assert.rejects(start(old));
  const next = await preview();
  assert.ok(next.changed);
  await start(next, async () => { commit('Change during'); return response; });
  await wait('changed');
  assert.equal((await preview()).reason, undefined);
  const latest = await preview();
  await start(latest, async () => response);
  await wait('recorded');
  commit('Change after');
  const moved = await preview();
  assert.equal(moved.changed, true);
  assert.equal(moved.reason, undefined);
  assert.notEqual(moved.head, latest.head);
  git('switch', '-q', 'main');
  git('branch', '-D', run.branch);
  await assert.rejects(preview());
});

test('an incomplete answer or interrupted server permits a deliberate retry only', async () => {
  const { id, card, start, preview, wait } = fixture();
  const shown = await preview();
  await start(shown, async () => '{"verdict":"ready"}');
  await wait('failed');
  await assert.rejects(start(shown));
  const file = path.join(root, 'runs', id, 'local-reviews.json');
  const history = JSON.parse(readFileSync(file, 'utf8'));
  history[0].state = 'running';
  writeFileSync(file, JSON.stringify(history));
  assert.equal(card().localReview, 'failed');
  await start(await preview(), async () => response);
  await wait('recorded');
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).length, 2);
  writeFileSync(file, '[{}]');
  assert.equal(card().localReview, 'unavailable');
  assert.equal(card().approve, true);
  await assert.rejects(preview());
});

test('an inactive, reviewed, third-party, unrelated or settled delivery cannot trigger a review', async () => {
  const { preview, run, config, card } = fixture();
  for (const fields of [{ review: { status: 'done' } }, { deliveredCommit: 'bad' }, { status: 'queued' },
    { merged: {} }, { discarded: {} }, { pullRequest: 'https://github.com/test/shop/pull/1' }, { delivered: root }]) {
    saveRun({ ...run, ...fields });
    assert.ok(!card()?.localReview);
    await assert.rejects(preview());
  }
  saveRun(run);
  config.projects.shop.merge_by_owner = false;
  await assert.rejects(preview());
  config.projects.shop.merge_by_owner = true;
  config.projects.shop.account = 'missing';
  await assert.rejects(preview());
});

test('protected files, binary changes and excessive input stop before consulting', async () => {
  for (const [name, text] of [['.env', 'fake'], ['image.bin', '\0bytes'], ['big.md', 'x'.repeat(190000)]]) {
    const { commit, preview, start } = fixture();
    commit(text, name);
    let called = false;
    await assert.rejects(start(await preview(), () => { called = true; }));
    assert.equal(called, false);
  }
});

test('the real review path gives the stand-in no tools, working copy or conversation', async () => {
  const { preview, start, wait } = fixture();
  const stand = path.join(root, 'reviewer.mjs');
  writeFileSync(stand, `import { readFileSync } from 'node:fs';
const args = process.argv.slice(2);
if (args.includes('--version')) console.log('2.1.0 (Claude Code)');
else if (args.includes('auth')) console.log(JSON.stringify({ loggedIn: true, email: 'ana@example.org' }));
else {
  const input = readFileSync(0, 'utf8');
  const ok = input.includes('New text') && args.includes('--tools') && args[args.indexOf('--tools')+1] === '' &&
    args.includes('--strict-mcp-config') && !args.includes('--resume') && !args.includes('--add-dir') && args.includes('--no-session-persistence');
  console.log(JSON.stringify({type:'result',is_error: !ok,subtype:'success',result:JSON.stringify({verdict:'uncertain',reason:'Check the total again.'})}));
}`);
  process.env.CHIEFMATE_CLAUDE = stand;
  try {
    await start(await preview());
    await wait('recorded');
    assert.equal((await preview()).reason, 'Check the total again.');
  } finally {
    delete process.env.CHIEFMATE_CLAUDE;
  }
});
