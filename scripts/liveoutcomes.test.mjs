import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completedCall, gitResult, verifiedSummary } from '../src/liveoutcomes.mjs';

const save = 'git -C "folder name" commit -m "Receipt"';
const push = 'node src/cli.mjs push folder main';
const confirm = '[main a1b2c3d] Receipt\n 3 files changed';
const pending = "Waiting for the owner's card in the app: the main branch main of example/demo. Nothing was sent.";
const entry = e => ({ ...e, kind: 'action' });

test('Git needs a completed command and evidence in its output', () => {
  assert.equal(gitResult(save, confirm, true).outcome, 'saved');
  assert.equal(gitResult(save, confirm, false).outcome, 'save-failed');
  assert.equal(gitResult(save, '', true).outcome, 'save-unknown');
  assert.equal(gitResult('git push', '', true).outcome, 'send-unknown');
  assert.equal(gitResult('git push --dry-run', 'abc1234..a1b2c3d main -> main', true).outcome, 'send-unknown');
  assert.equal(gitResult(push, pending, true).outcome, 'pending');
  assert.equal(gitResult(push, 'Pushed main to example/demo.', true).outcome, 'sent');
  assert.equal(gitResult('echo git commit', confirm, true), null);
});

test('a summary cannot turn a pending card into a completed send', () => {
  const records = [entry(gitResult(save, confirm, true)), entry(gitResult(push, pending, true))];
  const out = verifiedSummary({ done: 'Reviewed the titles. Already sent to GitHub.', open: 'No commit was found. Review the dates.' }, records);
  assert.match(out.done, /a1b2c3d/);
  assert.match(out.done, /Reviewed the titles/);
  assert.doesNotMatch(out.done, /GitHub/);
  assert.match(out.open, /Waiting for your approval/);
  assert.match(out.open, /Review the dates/);
  assert.doesNotMatch(out.open, /No commit/);
  const sent = verifiedSummary({ done: '', open: '' }, [...records, entry(gitResult(push, 'Pushed main to example/demo.', true))]);
  assert.match(sent.done, /Sent to/);
  assert.equal(sent.open, '');
});

test('a failed block does not attribute failure to its first command or leak output', () => {
  const command = completedCall({ exit_code: 1 }, 'npm test -- private-argument');
  assert.match(command.text, /npm test/);
  assert.doesNotMatch(command.text, /private-argument/);
  const fail = completedCall({ exit_code: 2, aggregated_output: 'private data here' }, 'node sample; git status');
  assert.match(fail.text, /exact step was not reported/);
  assert.doesNotMatch(fail.text, /private|node|git status/);
  const refusal = completedCall({ status: 'failed', aggregated_output: 'blocked by policy: private' }, 'sample-command private');
  assert.match(refusal.text, /local policy/);
  assert.doesNotMatch(refusal.text, /private|secret/);
});

test('only the same call succeeding in the same turn counts as a recovered failure', () => {
  const retries = new Set();
  const mcp = { type: 'mcp_tool_call', server: 'sample', tool: 'fetch', arguments: { key: 'private' } };
  const fail = completedCall({ ...mcp, status: 'failed', error: { message: 'not found: private' } }, '', retries);
  assert.equal(fail.failed, true);
  assert.doesNotMatch(fail.text, /private/);
  const ok = { ...mcp, status: 'completed' };
  assert.equal(completedCall({ ...ok, arguments: { key: 'other' } }, '', retries), null);
  assert.equal(completedCall(ok, '', retries).outcome, 'recovered');
  assert.equal(completedCall(ok, '', retries), null);
  assert.equal(completedCall({ exit_code: 1 }, 'git status', retries).failed, true);
  assert.equal(completedCall({ exit_code: 0 }, 'git log', retries), null);
  assert.equal(completedCall({ exit_code: 0 }, 'git status', retries).outcome, 'recovered');
});
