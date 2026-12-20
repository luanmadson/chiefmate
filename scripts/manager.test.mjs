// No real manager, events, history or GitHub requests.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const folder = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-follow-up-'));
process.env.CHIEFMATE_DATA = folder;
process.env.CHIEFMATE_TEST = '1';
after(() => removeTestFolder(folder));
const { managerFollowUp, newsMessage, situationChanges } = await import('../src/manager.mjs');
const config = { projects: {
  shop: { name: 'Shop', code: 'SH' }, retired: { standing: { state: 'retired' } }, external: { merge_by_owner: false },
} };
const now = new Date().toISOString();
const run = (id, fields = {}) => ({ id, project: 'shop', status: 'done', title: id, ended: now, level: 1, delivered: 'local', ...fields });
const proposal = (id, fields = {}) => ({ id, project: 'shop', title: 'Idea ' + id, status: 'proposed', ...fields });

test('follow-up keeps missions without a board item and separates the delivery level from the original proposal', () => {
  const runs = [
    run('unrelated', { level: null }),
    run('mission', { pullRequest: 'https://github.com/acme/shop/pull/33', checks: [{ ok: false }] }),
    run('local'), run('higher', { level: 2 }), run('linked', { level: null }),
    run('closed', { discarded: {} }), run('merged', { merged: {} }), run('no-work', { delivered: null }),
    run('other', { project: 'external' }), run('old', { project: 'retired' }), run('unfinished', { status: 'running' }),
  ];
  const items = [proposal(1, { status: 'waiting_owner', run: 'higher', level: 1 }),
    proposal(2, { status: 'waiting_owner', run: 'linked', level: 1 }), proposal(3, { proposed_by: 'manager' }),
    proposal(7, { project: 'external', status: 'waiting_owner', run: 'unrelated', level: 1 }),
    proposal(4, { archived: now }), proposal(5, { project: 'retired' }), proposal(6, { status: 'triaged' })];
  const text = managerFollowUp(config, runs, items, []);
  assert.match(text, /^Manager follow-up: 4 pending, no new authorization/);
  assert.match(text, /PR #33 \[run mission\].*failed checks/);
  assert.match(text, /local delivery \[run local\].*verify review status/);
  assert.match(text, /SH-2 local delivery \[run linked\]/);
  assert.match(text, /triage SH-3/);
  assert.doesNotMatch(text, /run (higher|closed|merged|no-work|other|old|unfinished)|Idea [456]/);
  assert.equal(managerFollowUp(config, [], [], []), '');
});

test('due, missing and future reminders stay distinct and the bounded list says where to see the rest', () => {
  const items = [proposal(1), proposal(2), proposal(3), proposal(4)];
  const reminders = [
    { id: 10, status: 'open', plan: 'SH-1', text: 'Check next week', due: new Date(Date.now() + 86400000).toISOString() },
    { id: 11, status: 'due', plan: '2', text: 'Check now', due: now },
    { id: 12, status: 'open', run: 'same', project: 'external', due: now },
    { id: 13, status: 'done', plan: '3', due: now }, { id: 14, status: 'open', plan: 'ZZ-4', due: now },
    { id: 15, status: 'open', run: 'review', text: 'Read again', due: now },
  ];
  const rows = [run('same'), run('review')];
  const text = managerFollowUp(config, rows, items, reminders);
  assert.match(text, /run review.*reminder #15 due.*Read again/);
  assert.match(text, /SH-2 Idea 2, reminder #11 due/);
  assert.match(text, /SH-1 Idea 1, reminder #10 set for/);
  assert.equal(text.match(/no linked reminder/g)?.length, 3);
  assert.match(managerFollowUp(config, rows, items, reminders, { limit: 2 }), /4 more \(node src\/cli.mjs follow-up\)/);
});

test('manager follow-up survives an unchanged situation at return, without a new wake-up or authorization', () => {
  const text = managerFollowUp(config, [run('alpha')], [], []);
  const base = { text, session: 'test', at: now, whole: now };
  assert.doesNotMatch(situationChanges(text, base, { session: 'test' }), /alpha/);
  assert.match(situationChanges(text, base, { session: 'test', followUp: true }), /alpha/);
  for (const kind of ['back', 'summary', 'pr_ready', 'run_finished', 'plan_proposed', 'reminder']) {
    const message = newsMessage('Sam', [{ kind, text: 'An event.', at: now }], false, null, [480]);
    assert.match(message, /Manager follow-up/);
    assert.match(message, /quiet reminder linked with --run or --plan/);
    assert.match(message, /Never infer approval/);
  }
});
