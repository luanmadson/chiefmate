// Tests of an item of the board that builds on another run's work (src/planning.mjs, the item's "after"; CH-747): the
// manager notes the run at triage, the owner's card says it, and a wrong or late note is refused. Its start, with a
// project of the settings, is in the smoke test ("A run that only waits for another's work"). Its own data folder:
// CHIEFMATE_DATA when given, else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-planning-'));
process.env.CHIEFMATE_TEST = '1';
const planning = await import('../src/planning.mjs');
const { decisionCards } = await import('../src/decisions.mjs');
const { saveRun } = await import('../src/store.mjs');

after(() => {
  if (own) rmSync(process.env.CHIEFMATE_DATA, { recursive: true, force: true, maxRetries: 5 });
});

const config = { owner: 'Ana', language: 'en', projects: {} };
const delivered = (id, more = {}) => saveRun({ id, kind: 'task', project: 'shop', title: `Study ${id}`, status: 'done', created: '2026-12-05T10:00:00.000Z', delivered: 'C:/clone', branch: `wip/${id}`, ...more });
const cardOf = item => decisionCards({ config, attention: [{ id: `decide:${item.id}`, kind: 'decision', level: 'important' }], items: planning.planItems(), questions: [], pushes: [], cleanups: [], runs: [] })[0];

test('a proposal from a final review reaches the conversation once, a proposal from the conversation does not loop back', () => {
  const events = [];
  const report = (kind, text) => events.push({ kind, text });
  planning.proposeItem({ project: 'shop', title: 'Review finding', by: 'manager', run: 'review-a' }, report);
  planning.proposeItem({ project: 'shop', title: 'Conversation idea', by: 'manager' }, report);
  planning.proposeItem({ project: 'shop', title: 'Crew idea', by: 'designer', run: 'review-b' }, report);
  assert.equal(events.length, 2);
  assert.ok(events.every(e => e.kind === 'plan_proposed'));
  assert.match(events[0].text, /Review finding.*manager in run review-a/);
  assert.match(events[1].text, /Crew idea/);
});

test('planning names manager work separately and respects the level of each linked delivery', () => {
  delivered('plan-private', { level: 2 });
  delivered('plan-manager', { level: 1 });
  delivered('plan-elsewhere', { project: 'farm', level: 1 });
  planning.addItem({ project: 'shop', title: 'Unrelated delivery', level: 1, run: 'plan-elsewhere' });
  planning.addItem({ project: 'shop', title: 'Owner delivery', level: 1, run: 'plan-private' });
  planning.addItem({ project: 'shop', title: 'Manager delivery', level: 2, run: 'plan-manager' });
  planning.addItem({ project: 'shop', title: 'Manager choice', level: 1, status: 'triaged' });
  planning.addItem({ project: 'shop', title: 'Owner choice', level: 2, status: 'triaged' });
  const parts = planning.planningLine('Sam', config).split('. ');
  const manager = parts.find(p => p.startsWith('with the manager under existing approval rules'));
  assert.match(manager, /Manager delivery/);
  assert.match(manager, /Manager choice/);
  assert.doesNotMatch(manager, /Owner delivery|Owner choice/);
  const owner = parts.filter(p => p.includes('waiting for Sam')).join(' ');
  assert.match(owner, /Owner delivery/);
  assert.match(owner, /Unrelated delivery/);
  assert.doesNotMatch(manager, /Unrelated delivery/);
  assert.match(owner, /Owner choice/);
  assert.doesNotMatch(owner, /Manager delivery|Manager choice/);
});

test("an item that builds on a delivery not merged yet carries it from the triage, and the owner's card says it", () => {
  delivered('plan-prices');
  const item = planning.proposeItem({ project: 'shop', title: 'Apply the approved prices', agent: 'generalist', by: 'manager' });
  planning.triageItem(item.id, { recommend: 'now', after: 'plan-prices' });
  assert.deepEqual(planning.planItem(item.id).after, ['plan-prices']);
  assert.match(cardOf(item).change, /It builds on the work of "Study plan-prices", not merged yet: it starts only once that work is merged or discarded\./);
  // Once that work is merged, the card no longer says it waits.
  delivered('plan-prices', { merged: { at: '2026-12-06T10:00:00.000Z', how: 'local' } });
  assert.doesNotMatch(cardOf(item).change, /builds on/);
  // "none" takes it out.
  planning.updateItem(item.id, { after: 'none' });
  assert.equal(planning.planItem(item.id).after, undefined);
});

test('a run that is not there, or an item whose task exists already, is refused: the wait goes on the run then', () => {
  const item = planning.proposeItem({ project: 'shop', title: 'Check the folder', agent: 'generalist', by: 'manager' });
  assert.throws(() => planning.updateItem(item.id, { after: 'no-such-run' }), /The run to wait for was not found: no-such-run/);
  delivered('plan-folder');
  delivered('plan-own-task', { status: 'queued', delivered: null });
  planning.updateItem(item.id, { run: 'plan-own-task' });
  assert.throws(() => planning.updateItem(item.id, { after: 'plan-folder' }), /has its task already: change what it waits for there \(edit plan-own-task --after/);
});
