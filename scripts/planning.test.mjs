// Tests of an item of the board that builds on another run's work (src/planning.mjs, the item's "after"; CH-747): the
// manager notes the run at triage, the owner's card says it, and a wrong or late note is refused. Its start, with a
// project of the settings, is in the smoke test ("A run that only waits for another's work"). Its own data folder:
// CHIEFMATE_DATA when given, else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-planning-'));
process.env.CHIEFMATE_TEST = '1';
const planning = await import('../src/planning.mjs');
const { decisionCards } = await import('../src/decisions.mjs');
const { saveRun } = await import('../src/store.mjs');

after(() => {
  if (own) removeTestFolder(process.env.CHIEFMATE_DATA);
});

const config = { owner: 'Ana', language: 'en', projects: {} };
const delivered = (id, more = {}) => saveRun({ id, kind: 'task', project: 'shop', title: `Study ${id}`, status: 'done', created: '2026-12-05T10:00:00.000Z', delivered: 'C:/clone', branch: `wip/${id}`, ...more });
const cardOf = item => decisionCards({ config, attention: [{ id: `decide:${item.id}`, kind: 'decision', level: 'important' }], items: planning.planItems(), questions: [], pushes: [], cleanups: [], runs: [] })[0];

test('one delegation covers eligible projects with optional exceptions and never activates itself', async () => {
  const { candidates, changeAutopilot, autopilotStatus, autopilotApprove } = await import('../src/autopilot.mjs');
  const cfg = { projects: { shop: {}, extra: {}, chiefmate: {}, family: { sensitive: true } }, autopilot: { enabled: false } };
  const stamp = '2026-12-19T12:00:00.000Z';
  const sample = { id: 1, status: 'triaged', agent: 'writer', level: 1, recommend: 'now', triaged_at: stamp, updated: stamp };
  const eligible = (project, patch = {}) => candidates(project, [{ ...sample, project, ...patch }], cfg).length === 1;
  const set = body => changeAutopilot(body, { config: cfg, dryRun: true });
  set({ enabled: true });
  assert.equal(eligible('shop'), false, 'an old switch is not owner delegation');
  set({ enabled: false, all_eligible: true, excluded_projects: ['extra'] });
  assert.equal(eligible('shop'), false);
  assert.equal(cfg.autopilot.enabled, false);
  set({ enabled: true });
  cfg.projects.later = {};
  assert.ok(eligible('shop') && eligible('later'));
  for (const id of ['unknown', 'chiefmate', 'family', 'extra']) assert.equal(eligible(id), false);
  assert.deepEqual(autopilotStatus(cfg, {}, new Date(), []).projects, ['shop', 'later']);
  cfg.projects.later.sensitive = true;
  assert.equal(eligible('later'), false);
  cfg.projects.later = { standing: { state: 'hibernated' } };
  assert.equal(eligible('later'), false);
  for (const patch of [{ level: undefined }, { level: 2 }, { level: 3 }, { triage_changed: true }, { updated: 'changed' }]) {
    assert.equal(eligible('shop', patch), false);
  }
  for (const bad of [{ all_eligible: true }, { excluded_projects: [] }, { all_eligible: 'true', projects: [] },
    { all_eligible: true, excluded_projects: ['missing'] }, { all_eligible: true, excluded_projects: [], projects: [] }]) {
    assert.throws(() => set(bad));
  }
  const proposal = planning.proposeItem({ project: 'extra', title: 'Exception ' + Date.now(), agent: 'writer', by: 'manager' });
  planning.triageItem(proposal.id, { recommend: 'now', level: 1 });
  await assert.rejects(autopilotApprove(proposal.id, { config: cfg, usage: {} }), /fresh level 1 review/);
  assert.equal(planning.planItem(proposal.id).status, 'triaged');
  set({ all_eligible: true, excluded_projects: [] });
  assert.ok(eligible('extra'));
  set({ projects: ['shop'] });
  assert.equal(eligible('extra'), false);
  assert.equal(cfg.autopilot.all_eligible, undefined);
  set({ all_eligible: true, excluded_projects: ['shop'] });
  assert.equal(eligible('shop'), false);
  assert.equal(cfg.autopilot.projects, undefined);
  set({ enabled: false });
  assert.equal(eligible('extra'), false);
});

test('automatic selection requires delegation, current triage, level 1 and a non-sensitive project', async () => {
  const { candidates, changeAutopilot, autopilotApprove } = await import('../src/autopilot.mjs');
  const cfg = { projects: { shop: {}, other: {}, chiefmate: {}, private: { sensitive: true } }, autopilot: { enabled: false } };
  const item = { id: 1, status: 'triaged', project: 'shop', recommend: 'now', agent: 'writer', level: 1, triaged_at: '2026-01-01T00:00:00Z', updated: '2026-01-01T00:00:00Z' };
  const list = (diff = {}) => candidates(diff.project ?? 'shop', [{ ...item, ...diff }], cfg);
  assert.deepEqual(list(), []);
  const save = body => changeAutopilot(body, { config: cfg, dryRun: true });
  for (const projects of ['shop', ['unknown'], ['private'], ['chiefmate'], [null], ['shop', 'private']]) assert.throws(() => save({ projects }));
  save({ projects: ['shop', 'shop'] });
  assert.equal(cfg.autopilot.enabled, false);
  assert.deepEqual(cfg.autopilot.projects, ['shop']);
  save({ enabled: true });
  assert.deepEqual(list(), [item]);
  for (const diff of [{ level: 2 }, { level: 3 }, { level: null }, { level: '1' }, { archived: true }, { agent: null },
    { project: 'other' }, { run: 'linked' }, { pr: '#5' }, { status: 'approved' }, { updated: 'changed' }, { recommend: 'later' }]) {
    assert.deepEqual(list(diff), []);
  }
  cfg.autopilot.projects.push('chiefmate', 'private');
  for (const project of ['chiefmate', 'private']) assert.deepEqual(list({ project }), []);
  const proposal = planning.proposeItem({ project: 'shop', title: 'Check a delegated task ' + Date.now(), agent: 'writer', by: 'manager' });
  for (const level of [undefined, 2, 3]) {
    planning.triageItem(proposal.id, { recommend: 'now', level });
    await assert.rejects(autopilotApprove(proposal.id, { config: cfg, usage: {} }), /fresh level 1 review/);
    assert.equal(planning.planItem(proposal.id).status, 'triaged');
  }
  planning.triageItem(proposal.id, { recommend: 'now', level: 1 });
  planning.updateItem(proposal.id, { description: 'Different task' });
  await assert.rejects(autopilotApprove(proposal.id, { config: cfg, usage: {} }), /fresh level 1 review/);
  assert.equal(planning.planItem(proposal.id).status, 'triaged');
  planning.triageItem(proposal.id, { recommend: 'now', level: 1 });
  assert.ok(planning.automaticItem(planning.planItem(proposal.id), cfg));
  save({ projects: [] });
  await assert.rejects(autopilotApprove(proposal.id, { config: cfg, usage: {} }), /fresh level 1 review/);
  assert.equal(planning.planItem(proposal.id).run, null);
  const approved = { ...item, status: 'approved', decided_by: 'autopilot', approved_at: item.updated };
  assert.equal(planning.automaticItem(approved, cfg, true), false);
  save({ projects: ['shop'] });
  assert.ok(planning.automaticItem(approved, cfg, true));
  assert.equal(planning.automaticItem({ ...approved, level: 2 }, cfg, true), false);
  assert.equal(planning.automaticItem({ ...approved, updated: 'changed' }, cfg, true), false);
});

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

test('a dated update belongs to this proposal only and never changes its recommendation or decision', async () => {
  const item = planning.addItem({ project: 'shop', status: 'triaged', title: 'Review a scheduled job' });
  const change = data => planning.changePlan({ action: 'card-update', id: item.id, note: 'The timer fired.', reason: 'Delivery is unconfirmed.', ...data });
  const before = cardOf(item);
  const saved = await change({ status: 'approved', by: 'manager' });
  assert.equal(saved.status, 'triaged');
  assert.equal(saved.updated, item.updated);
  const { update, ...current } = cardOf(item);
  assert.deepEqual(current, before);
  assert.ok(Number.isFinite(Date.parse(update.at)));
  assert.equal(update.note, 'The timer fired.');
  assert.equal(update.reason, 'Delivery is unconfirmed.');
  await assert.rejects(change({ reason: '  ' }));
  await assert.rejects(change({ note: 'x'.repeat(601) }));
  assert.deepEqual(cardOf(item).update, update);
  await change({ note: 'A later event' });
  assert.equal(cardOf(item).update.note, 'A later event');
  planning.updateItem(item.id, { status: 'todo' });
  await assert.rejects(change({}));
  assert.equal(cardOf(item).update, undefined);
  planning.archiveItem(item.id);
});

test('a delivery update stays with its exact project and run, never with a replacement', async () => {
  delivered('plan-receipt');
  delivered('plan-retry');
  const item = planning.addItem({ project: 'shop', title: 'Receipt', run: 'plan-receipt' });
  assert.equal(item.status, 'waiting_owner');
  const saved = await planning.changePlan({ action: 'card-update', id: item.id, note: 'Timer ran', reason: 'Check receipt' });
  const show = row => decisionCards({ config, attention: [{ id: `plan:${row.id}:${row.run}`, kind: 'proposal' }],
    items: [row], questions: [], pushes: [], cleanups: [], runs: [] })[0];
  assert.equal(show(saved).update.reason, 'Check receipt');
  assert.equal(show({ ...saved, run: 'plan-retry' }).update, undefined);
  assert.equal(show({ ...saved, project: 'other' }).update, undefined);
  assert.equal(show({ ...saved, pr: 'https://example.org/another/pull/2' }).update, undefined);
  planning.archiveItem(item.id);
});
