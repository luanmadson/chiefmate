// Tests of the agent in charge's conversation (src/charge.mjs): what it may read when its folder is a working copy
// inside Chiefmate's own clone (a project with no clone of the owner's), Chiefmate being one of the projects.
// Everything is made up, in a data folder of its own.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-charge-'));
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;
after(() => {
  if (own) removeTestFolder(temp);
});
const { rulePath } = await import('../src/access.mjs');
const { chargeSystem, chargeTurn, crewHold, goingState, mattersText, openMatters, turnChanges } = await import('../src/charge.mjs');
const { WORKSPACES } = await import('../src/util.mjs');

const blocks = (rules, p) => {
  const target = rulePath(p).toLowerCase();
  return rules.some(r => {
    const m = /^Read\((.+)\)$/.exec(r);
    if (!m) return false;
    const rule = m[1].toLowerCase();
    return rule.endsWith('/**') ? target === rule.slice(0, -3) || target.startsWith(rule.slice(0, -2)) : target === rule;
  });
};

test("the agent in charge reads its working copy inside Chiefmate's own clone, and nothing else of it", () => {
  const config = { owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme' }, chiefmate: { name: 'Chiefmate' } } };
  const chiefmate = path.dirname(WORKSPACES);
  const cwd = path.join(WORKSPACES, 'acme');
  const turn = chargeTurn(config, { id: 's-acme-charge', tool: 'claude', project: 'acme', cwd, charge: true }, { cloneOf: p => (p === config.projects.chiefmate ? chiefmate : null) });
  assert.ok(!blocks(turn.disallowed, path.join(cwd, 'README.md')), 'its own folder is refused');
  assert.ok(blocks(turn.disallowed, path.join(chiefmate, 'src', 'charge.mjs')), "Chiefmate's code is not refused");
  assert.ok(blocks(turn.disallowed, path.join(WORKSPACES, 'chiefmate', 'README.md')), "another project's copy is not refused");
});

// ---------- The open matters: what holds the runs now ----------

const steer = (mode, extra = {}) => ({ mode, only: [], paused: [], since: '2026-12-05T20:55:00Z', until: null, archived: {}, ...extra });

test('what holds every run of a project now: standby, a stop, the focus, the project paused or set aside', () => {
  const on = { mode: 'on' };
  assert.equal(crewHold('acme', 'Lia', { steer: steer('free'), power: on }), null);
  assert.match(crewHold('acme', 'Lia', { steer: steer('paused-all'), power: on }), /^Lia's focus pauses every project since .+: no run of this project starts until it ends\.$/);
  assert.match(crewHold('acme', 'Lia', { steer: steer('paused-all', { until: '2026-12-05T21:10:00Z' }), power: on }), /since .+, until .+: no run/);
  assert.match(crewHold('acme', 'Lia', { steer: steer('focus', { only: ['other'] }), power: on }), /^Lia's focus is on other projects/);
  assert.equal(crewHold('acme', 'Lia', { steer: steer('focus', { only: ['acme'] }), power: on }), null);
  assert.match(crewHold('acme', 'Lia', { steer: steer('free', { paused: ['acme'] }), power: on }), /^Lia paused this project/);
  assert.match(crewHold('acme', 'Lia', { steer: steer('free', { archived: { acme: 'hibernated' } }), power: on }), /hibernated/);
  // Chiefmate's own state comes first, whatever the focus.
  assert.match(crewHold('acme', 'Lia', { steer: steer('free'), power: { mode: 'standby', since: '2026-12-05T20:55:00Z' } }), /^Chiefmate is on standby since .+, at Lia's choice: no run of any project starts or resumes until Lia turns it back on\.$/);
  assert.match(crewHold('acme', 'Lia', { steer: steer('free'), power: { mode: 'stopping', target: 'reboot' } }), /stopping now \(reboot\)/);
});

test("a waiting run's note is said as written when it stopped, with the time it waits for", () => {
  const at = Date.parse('2026-12-05T22:38:00Z');
  const run = { id: 'r1', title: 'T', status: 'waiting', steps: [{ agent: 'generalist', status: 'pending' }], note: 'the 5-hour window of your account is at 97%', limitWait: { window: 'five_hour' } };
  const later = goingState({ ...run, notBefore: '2026-12-05T23:00:00Z' }, at);
  assert.match(later.hold, /^waits until .+ \(its account's usage limit\)$/);
  assert.equal(later.note, 'When it stopped: the 5-hour window of your account is at 97%');
  const past = goingState({ ...run, notBefore: '2026-12-05T21:00:00Z' }, at);
  assert.match(past.hold, /^waited until .+; it starts once its account's usage and the queue allow$/);
  // Any other run's note, and what holds it, as before.
  assert.deepEqual(goingState({ ...run, status: 'paused', note: 'paused at the owner\'s click', onHold: { by: 'the manager', reason: 'a conflict' } }, at), { step: 'step 1 of 1 (generalist)', hold: 'held by the manager: a conflict', note: "paused at the owner's click" });
});

test("the opening's runs: what holds them now comes first, and prevails over their own lines (defect: a 5-hour window at 97% said when the crew was paused)", () => {
  const config = { owner: 'Lia', projects: { acme: { name: 'Acme' } } };
  const runs = [{ id: '2026-12-05-1611-generalist', project: 'acme', title: 'Agenda', status: 'waiting', created: '2026-12-05T19:11:00Z', notBefore: '2026-12-05T21:00:00Z', limitWait: { window: 'five_hour' }, note: 'the 5-hour window of your account is at 97%', steps: [{ agent: 'generalist', status: 'pending' }] }];
  const hold = crewHold('acme', 'Lia', { steer: steer('paused-all'), power: { mode: 'on' } });
  const m = openMatters(config, 'acme', { runs, items: [], github: null, hold });
  assert.equal(m.hold, hold);
  const text = mattersText(m, 'Lia');
  const section = text.slice(text.indexOf('### Runs of this project'), text.indexOf('### Deliveries'));
  const lines = section.trim().split(/\r?\n/);
  assert.equal(lines[1], `Now: ${hold} This prevails over what each run's line below says of why it waits.`);
  assert.match(lines[2], /^- Agenda \[run 2026-12-05-1611-generalist\]: waiting, step 1 of 1 \(generalist\), waited until .+\. When it stopped: the 5-hour window of your account is at 97%$/);
  // Nothing held: no such line; held with no run: the line alone, in place of "None."
  assert.ok(!mattersText(openMatters(config, 'acme', { runs, items: [], github: null, hold: null }), 'Lia').includes('Now: '));
  const alone = mattersText(openMatters(config, 'acme', { runs: [], items: [], github: null, hold }), 'Lia');
  assert.ok(alone.includes(`### Runs of this project in the queue or going on (running, paused, waiting or queued)\nNow: ${hold}\n\n`), 'the hold is not said alone when no run is going on');
});

const shop = { owner: 'Lia', language: 'en', projects: { shop: { name: 'Shop', repository: 'acme/shop' } } };
const delivery = (id, level, extra = {}) => ({
  id, level, project: 'shop', status: 'done', title: id, ended: new Date().toISOString(), pullRequest: 'https://github.com/acme/shop/pull/' + id, ...extra,
});
const item = (id, status, level, run) => ({ id, project: 'shop', title: 'Task ' + id, priority: 'high', status, level, run });
const opening = (runs, items, config = shop) => mattersText(openMatters(config, 'shop', { runs, items, github: null, hold: null }), 'Lia');

test('session opening: a mission, a linked delivery and a proposal belong to the manager, with no request to the owner', () => {
  const text = opening([delivery('1', 1), delivery('2', 1)], [item(20, 'waiting_owner', 1, '2'), item(21, 'triaged', 1)]);
  for (const line of ['#20 Task 20', '#21 Task 21', '1 [run 1]', '2 [run 2]']) {
    assert.match(text.split('\n').find(x => x.startsWith('- ' + line)) ?? '', /the manager settles this/);
  }
  assert.doesNotMatch(text, /Deliveries waiting for Lia|waiting owner|waits for the owner|waiting for Lia's approval/);
});

test('delivery level overrides the proposal in both lists and a missing level falls back to the linked item', () => {
  const runs = [delivery('1', 2), delivery('2', 1), delivery('3', null), delivery('4', 3), delivery('5', null),
    delivery('6', 2, { ownerApproved: { at: new Date().toISOString() } })];
  const items = runs.map((r, i) => item(i + 1, 'waiting_owner', i === 1 ? 2 : i === 4 ? null : 1, r.id));
  const text = opening(runs, items);
  for (const n of [1, 4, 5]) {
    assert.ok(text.includes('#' + n + ' Task ' + n + ' (waiting owner, high priority): next, waits for the owner'));
    assert.match(text.split('\n').find(x => x.startsWith('- ' + n + ' [run')), /waiting for Lia's approval/);
  }
  for (const n of [2, 3, 6]) {
    assert.ok(text.includes('#' + n + ' Task ' + n + ' (waiting for the manager'));
    assert.match(text.split('\n').find(x => x.startsWith('- ' + n + ' [run')), /the manager settles this/);
  }
});

test('a manual action, a pull request without a run and an owner decision stay with the owner', () => {
  const text = opening([], [item(1, 'waiting_owner', 1), { ...item(2, 'waiting_owner', 1), pr: 'https://github.com/acme/shop/pull/2' }, item(3, 'triaged', 2)]);
  assert.doesNotMatch(text, /the manager settles this/);
  assert.equal(text.match(/waits for the owner/g)?.length, 3);
});

test('third-party review and the owner send stay separate even for a level 1 delivery', () => {
  const sent = delivery('1', 1);
  const local = delivery('2', 1, { pullRequest: null, delivered: temp, branch: 'feature' });
  const cfg = { projects: { shop: { ...shop.projects.shop, deliver: 'local', merge_by_owner: false } } };
  const text = opening([sent, local], [item(1, 'waiting_owner', 1, '1'), item(2, 'waiting_owner', 1, '2')], cfg);
  assert.match(text, /someone else's review/);
  assert.match(text, /Lia allows the send/);
  assert.doesNotMatch(text, /the manager settles this/);
});

test('later turns report new deliveries, changed responsibility and old sessions once, without changing the board', () => {
  const turn = (seen, level, notices = []) => turnChanges(shop, 'shop', seen, {
    resumed: !!seen, runs: level ? [delivery('1', level)] : [], items: level ? [item(1, 'waiting_owner', 1, '1'), item(2, 'triaged', level)] : [], notices,
  });
  const empty = turn(null, null).seen;
  const first = turn(empty, 1);
  assert.match(first.text, /New delivery: .*the manager settles this/);
  assert.match(first.text, /Board #2 .*the manager settles this/);
  assert.equal(first.seen.plan[1], 'waiting_owner');
  assert.equal(turn(first.seen, 1).text, '');
  const next = turn(first.seen, 2);
  assert.match(next.text, /Delivery update: .*waiting for Lia's approval/);
  assert.match(next.text, /Board #1 .*waits for the owner/);
  assert.match(next.text, /Board #2 .*waits for the owner's decision/);
  assert.equal(turn(next.seen, 2).text, '');
  const old = { ...first.seen, managerItems: undefined, deliveryParties: undefined };
  const corrected = turn(old, 1);
  assert.match(corrected.text, /Delivery update: .*the manager settles this/);
  assert.match(corrected.text, /Board #1 .*the manager settles this/);
  assert.equal(turn(corrected.seen, 1).text, '');
  assert.doesNotMatch(turn(empty, 1, [{ runs: ['1'], at: new Date().toISOString(), text: 'Already told.' }]).text, /New delivery/);
  assert.doesNotMatch(turn(first.seen, null).text, /waiting for Lia/);
});

test("the agent in charge is told how to give the owner a file, and which files come back by attachment", () => {
  const config = { owner: 'Lia', port: 4747, projects: { book: { name: 'Book', returns: { files: ['Book/Main draft.docx'], branch: 'main' } } } };
  const text = chargeSystem(config, 'book', { member: { id: 'writer', name: 'Ana', instructionParts: [] }, lead: false });
  assert.ok(text.includes('## Files for Lia') && text.includes('http://127.0.0.1:4747/api/files/raw?path=') && text.includes('`Book/Main draft.docx`'), 'the rule on files is missing');
});
