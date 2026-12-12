// Tests of the agent in charge's conversation (src/charge.mjs): what it may read when its folder is a working copy
// inside Chiefmate's own clone (a project with no clone of the owner's), Chiefmate being one of the projects.
// Everything is made up, in a data folder of its own.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-charge-'));
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;
after(() => {
  if (own) rmSync(temp, { recursive: true, force: true });
});
const { rulePath } = await import('../src/access.mjs');
const { chargeSystem, chargeTurn, crewHold, goingState, mattersText, openMatters } = await import('../src/charge.mjs');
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

test("the agent in charge is told how to give the owner a file, and which files come back by attachment", () => {
  const config = { owner: 'Lia', port: 4747, projects: { book: { name: 'Book', returns: { files: ['Book/Main draft.docx'], branch: 'main' } } } };
  const text = chargeSystem(config, 'book', { member: { id: 'writer', name: 'Ana', instructionParts: [] }, lead: false });
  assert.ok(text.includes('## Files for Lia') && text.includes('http://127.0.0.1:4747/api/files/raw?path=') && text.includes('`Book/Main draft.docx`'), 'the rule on files is missing');
});
