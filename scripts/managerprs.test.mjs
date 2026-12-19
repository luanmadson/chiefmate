import assert from 'node:assert/strict';
import { test } from 'node:test';
import { managerPrStatus } from '../src/managerprs.mjs';

const config = { projects: {
  demo: { repository: 'https://github.com/Acme/Demo.git' },
  local: { repository: 'C:\\Projects\\Demo' },
  wrong: { repository: 'https://another.example/github.com/acme/demo.git' },
} };
const query = { project: 'demo', number: '12' };
const row = (number = 12) => ({
  number, state: 'OPEN', headRefOid: 'a'.repeat(40), url: 'https://github.com/Acme/Demo/pull/' + number,
  isDraft: false, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED',
  title: 'private title', body: 'private body', statusCheckRollup: [],
});

test('project PR status: the repository comes from settings and the result contains only fixed metadata', async () => {
  const read = async args => {
    assert.deepEqual(args.slice(0, -1), ['pr', 'view', '12', '--repo', 'github.com/acme/demo', '--json']);
    assert.doesNotMatch(args.at(-1), /body|title|comment|file|author/i);
    return { ...row(), statusCheckRollup: [
      { conclusion: 'SUCCESS', status: 'COMPLETED', name: 'private check' }, { state: 'ERROR' },
      { status: 'IN_PROGRESS' }, { conclusion: 'SKIPPED' }, { status: 'private data' },
    ] };
  };
  const result = await managerPrStatus(query, config, read);
  assert.equal(result.repository, 'acme/demo');
  assert.ok(Number.isFinite(Date.parse(result.checked)));
  assert.equal(result.truncated, false);
  assert.deepEqual(result.pulls[0], {
    number: 12, head: 'a'.repeat(40), state: 'OPEN', review: 'APPROVED', draft: false, mergeable: 'MERGEABLE', mergeState: 'CLEAN',
    checks: { total: 5, passed: 1, failed: 1, pending: 1, skipped: 1, unknown: 1 },
  });
  assert.doesNotMatch(JSON.stringify(result), /private/);
  for (const state of ['CLOSED', 'MERGED']) {
    const r = await managerPrStatus(query, config, async () => ({ ...row(), state, statusCheckRollup: null, reviewDecision: '' }));
    assert.equal(r.pulls[0].state, state);
    assert.equal(r.pulls[0].checks, null);
    assert.equal(r.pulls[0].review, null);
  }
});

test('open listing is bounded and an empty listing is different from an unavailable reading', async () => {
  const list = { project: 'demo' };
  const result = await managerPrStatus(list, config, async args => {
    assert.deepEqual(args.slice(0, -1), ['pr', 'list', '--state', 'open', '--limit', '21', '--repo', 'github.com/acme/demo', '--json']);
    return Array.from({ length: 21 }, (_, n) => row(n + 1));
  });
  assert.equal(result.truncated, true);
  assert.equal(result.pulls.length, 20);
  assert.deepEqual((await managerPrStatus(list, config, async () => [])).pulls, []);
  for (const value of [null, row(), [{ ...row(), state: 'CLOSED' }]]) {
    await assert.rejects(managerPrStatus(list, config, async () => value), /unconfirmed/);
  }
});

test('invalid input never reaches the reader and a mismatched or failed reading has no fallback', async () => {
  let calls = 0;
  for (const body of [null, [], {}, { project: '__proto__' }, { project: 'local' }, { project: 'wrong' },
    { ...query, repo: 'acme/demo' }, { ...query, command: 'run' }, { ...query, fields: ['title'] },
    ...[null, '0', 12, '12\n', '-1', '12 --web', {}, ['12']].map(number => ({ ...query, number }))]) {
    await assert.rejects(managerPrStatus(body, config, async () => { calls++; }));
  }
  assert.equal(calls, 0);
  for (const result of [row(13), { ...row(), url: 'https://github.com/other/demo/pull/12' }, { ...row(), headRefOid: '' }, null, 'private']) {
    await assert.rejects(managerPrStatus(query, config, async () => result), /unconfirmed/);
  }
  await assert.rejects(managerPrStatus(query, config, async () => { throw new Error('private error'); }),
    e => !e.message.includes('private') && /unconfirmed/.test(e.message));
});
