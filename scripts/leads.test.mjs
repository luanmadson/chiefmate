// Tests of the delegated review's checks (src/leads.mjs, settleDelegation and finalReviewLines): a check that fails
// after the team lead approved escalates the review with its last lines, so the manager can tell a flaky failure from
// a real one (defects 113 and 122); and the project's memory, kept whole, a line taken out going to its archive. They
// keep their own data folder: CHIEFMATE_DATA when given, else a temporary one.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-leads-'));
process.env.CHIEFMATE_TEST = '1';
const { finalReviewLines, settleDelegation } = await import('../src/leads.mjs');

after(() => {
  if (own) removeTestFolder(process.env.CHIEFMATE_DATA);
});

const approved = () => ({ id: 'r1', kind: 'task', lead: { verdict: 'approve', reviews: [] }, review: { agent: 'manager', status: 'pending', delegated: true }, steps: [] });

test('a check that failed twice escalates the review with its last lines, for the manager and the run', () => {
  const run = approved();
  const checks = [
    { command: 'npm run smoke', ok: false, retried: true, first: 'FAIL: the server did not answer\n    at smoke.mjs:120\n', output: 'FAIL: the server did not answer\n    at smoke.mjs:120' },
    { command: 'npm run check', ok: true, output: 'OK: 154 scripts' },
  ];
  assert.equal(settleDelegation(run, { delegated: true, checks }), false);
  assert.deepEqual([run.lead.escalated.why, run.lead.escalated.note], ['checks', 'npm run smoke']);
  assert.equal(run.lead.escalated.output, '$ npm run smoke (failed twice)\nFAIL: the server did not answer\n    at smoke.mjs:120', 'the same failure twice: its lines once');
  const lines = finalReviewLines(run, { name: 'Rafael' }).join('\n');
  assert.match(lines, /the project's checks failed after the team lead approved it \(npm run smoke\)/);
  assert.match(lines, /The last lines of the failed checks[^\n]*\n```\n\$ npm run smoke \(failed twice\)\nFAIL: the server did not answer/);
});

test('a check that failed twice for different reasons shows the lines of both runs', () => {
  const run = approved();
  settleDelegation(run, { delegated: true, checks: [{ command: 'npm run smoke', ok: false, retried: true, first: 'Error: listen EADDRINUSE :::5173', output: 'FAIL: the server did not answer' }] });
  assert.equal(run.lead.escalated.output, '$ npm run smoke (failed twice)\nfirst run:\nError: listen EADDRINUSE :::5173\nsecond run:\nFAIL: the server did not answer');
  const quiet = approved();
  settleDelegation(quiet, { delegated: true, checks: [{ command: 'npm test', ok: false, retried: true, first: 'FAIL first' }] });
  assert.equal(quiet.lead.escalated.output, '$ npm test (failed twice)\nfirst run:\nFAIL first\nsecond run:\n(no output)');
  const long = approved();
  settleDelegation(long, { delegated: true, checks: [{ command: 'npm test', ok: false, retried: true, first: `${'a'.repeat(3000)}END1`, output: `${'b'.repeat(3000)}END2` }] });
  const text = long.lead.escalated.output;
  assert.ok(text.length <= 1600, `both runs fit the room (${text.length})`);
  assert.match(text, /first run:\n…a+END1\nsecond run:\n…b+END2$/, 'each run keeps its last lines');
});

test('a check that passed the second time lets the review be skipped; a long output is clipped', () => {
  const run = approved();
  assert.equal(settleDelegation(run, { delegated: true, checks: [{ command: 'npm test', ok: true, retried: true, first: 'flaky' }] }), true);
  assert.equal(run.review.status, 'skipped');
  const long = approved();
  settleDelegation(long, { delegated: true, checks: [{ command: 'npm test', ok: false, output: 'x'.repeat(5000) }] });
  assert.ok(long.lead.escalated.output.length <= 1600 && long.lead.escalated.output.startsWith('$ npm test\n…xxx'), 'a long output keeps its last lines, clipped');
  const silent = approved();
  settleDelegation(silent, { delegated: true, checks: [{ command: 'npm test', ok: false }] });
  assert.equal(silent.lead.escalated.output, '$ npm test');
});

test('a run no longer level 1 escalates with no checks output', () => {
  const run = approved();
  assert.equal(settleDelegation(run, { delegated: false, checks: [] }), false);
  assert.deepEqual([run.lead.escalated.why, run.lead.escalated.output], ['level', undefined]);
  assert.doesNotMatch(finalReviewLines(run, null).join('\n'), /last lines of the failed checks/);
});

test("the manager's own final review of a run adds to the project's memory; no other step of the crew does", async () => {
  const { reviewKeepsMemory } = await import('../src/leads.mjs');
  const run = { id: 'r9', project: 'shop', steps: [{ agent: 'generalist', status: 'done' }], review: { agent: 'manager', status: 'running' } };
  const read = id => (id === 'r9' ? run : null);
  const env = { CHIEFMATE_RUN: 'r9', CHIEFMATE_STEP: '2' };
  assert.equal(reviewKeepsMemory('shop', read, env), true, 'the review, after the one step of the crew');
  assert.equal(reviewKeepsMemory('shop', read, { ...env, CHIEFMATE_STEP: '1' }), false, "the crew's step");
  assert.equal(reviewKeepsMemory('other', read, env), false, 'another project');
  assert.equal(reviewKeepsMemory('shop', read, { ...env, CHIEFMATE_SESSION: 's1' }), false, 'a live session');
  assert.equal(reviewKeepsMemory('shop', read, { CHIEFMATE_STEP: '2' }), false, 'no run');
  assert.equal(reviewKeepsMemory('shop', read, { ...env, CHIEFMATE_RUN: 'nope' }), false, 'an unknown run');
  for (const review of [{ agent: 'cecilia', status: 'running' }, { agent: 'manager', status: 'done' }, null]) {
    assert.equal(reviewKeepsMemory('shop', () => ({ ...run, review }), env), false, JSON.stringify(review));
  }
});

test("the manager's own final review is told from the run, never from the step's word: it alone writes as the manager (defects 149, 177, 182)", async () => {
  const { managerReview, removeMemoryLine, addMemoryLine, readMemory, reviewKeepsMemory } = await import('../src/leads.mjs');
  const run = { id: 'r7', project: 'shop', steps: [{ agent: 'generalist', status: 'done' }, { agent: 'curator', status: 'done' }], review: { agent: 'manager', status: 'running' } };
  const read = id => (id === 'r7' ? run : null);
  const env = { CHIEFMATE_RUN: 'r7', CHIEFMATE_STEP: '3' };
  assert.equal(managerReview(read, env), run, 'the step after the two of the crew');
  for (const [other, why] of [[{ ...env, CHIEFMATE_STEP: '2' }, "the crew's last step"], [{ ...env, CHIEFMATE_SESSION: 's1' }, 'a live session'], [{ CHIEFMATE_STEP: '3' }, 'no run'], [{ ...env, CHIEFMATE_RUN: 'nope' }, 'an unknown run']]) {
    assert.equal(managerReview(read, other), null, why);
  }
  for (const review of [{ agent: 'curator', status: 'running' }, { agent: 'manager', status: 'done' }, { agent: 'manager', status: 'skipped' }]) {
    assert.equal(managerReview(() => ({ ...run, review }), env), null, JSON.stringify(review));
  }
  assert.equal(reviewKeepsMemory('shop', read, env), true);
  assert.equal(reviewKeepsMemory('other', read, env), false, "another project's memory");
  // What the review takes out goes to the archive, with its run.
  addMemoryLine('shop', 'The old rule.', { at: new Date('2026-12-01T12:00:00Z') });
  addMemoryLine('shop', 'The new rule.', { source: 'run r7', at: new Date('2026-12-14T12:00:00Z') });
  assert.equal(removeMemoryLine('shop', 1, { by: 'manager, run r7', at: new Date('2026-12-14T12:00:00Z') }), '- 2026-12-01 The old rule.');
  assert.equal(readMemory('shop'), '- 2026-12-14 The new rule. (run r7)');
  const { readFileSync } = await import('node:fs');
  const { memoryFile } = await import('../src/leads.mjs');
  assert.match(readFileSync(memoryFile('shop').replace(/\.md$/, '.archive.md'), 'utf8'), /- 2026-12-14 out \(manager, run r7\): The old rule\.\n$/);
});

test("a fact for the project's memory is kept whole, however long (nothing of the memory is cut)", async () => {
  const { addMemoryLine, readMemory } = await import('../src/leads.mjs');
  const fact = `Riffdex in maintenance: fixes only, new features only on the owner's word. ${'This replaces the earlier rule. '.repeat(20)}End of the fact.`;
  assert.ok(fact.length > 600);
  assert.equal(addMemoryLine('whole', fact, { source: 'owner, 11/12', at: new Date('2026-12-11T12:00:00Z') }).added, true);
  assert.equal(readMemory('whole'), `- 2026-12-11 ${fact.trim()} (owner, 11/12)`);
});

test("a line taken out of the project's memory goes to its archive, with when and who (nothing of the memory is deleted)", async () => {
  const { memoryFile, readMemory, removeMemoryLine, saveMemory } = await import('../src/leads.mjs');
  const { readFileSync } = await import('node:fs');
  saveMemory('kept', '# Facts\n- 2026-12-12 The alerts stay off until the owner approves the texts. (Lia)\n- The site deploys from main.');
  assert.match(removeMemoryLine('kept', 2, { by: 'manager', at: new Date('2026-12-13T12:00:00Z') }), /alerts stay off/);
  assert.equal(readMemory('kept'), '# Facts\n- The site deploys from main.');
  assert.equal(removeMemoryLine('kept', 2, { at: new Date('2026-12-13T12:00:00Z') }), '- The site deploys from main.');
  const archive = readFileSync(memoryFile('kept').replace(/\.md$/, '.archive.md'), 'utf8');
  assert.equal(archive, '- 2026-12-13 out (manager): The alerts stay off until the owner approves the texts. (Lia)\n- 2026-12-13 out (owner): The site deploys from main.\n');
  assert.equal(removeMemoryLine('kept', 9), null);
});
