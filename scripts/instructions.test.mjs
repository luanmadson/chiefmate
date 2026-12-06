// Tests of the instructions' history (src/instructions.mjs): the changes saved through Chiefmate recorded with their
// reason and only the lines that changed, the watch finding a hand edit of the settings, a base text or the prompt
// builder's document (a baseline the first time, again for a damaged snapshot, never the same change twice), the read
// mark, and the notes said afterwards. Made-up settings and texts in files of their own; the rest goes to its own data
// folder: CHIEFMATE_DATA when given (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-instructions-'));
process.env.CHIEFMATE_TEST = '1';
const temp = process.env.CHIEFMATE_DATA;
const ins = await import('../src/instructions.mjs');
const { changeAgent } = await import('../src/agents.mjs');
const { lineDiff, saveChanges } = await import('../src/context.mjs');

// Each run its own folder of files, so a second run on the same data starts clean.
const box = mkdtempSync(path.join(temp, 'instructions-test-'));
after(() => {
  rmSync(box, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});
let count = 0;
const files = () => {
  const dir = path.join(box, `case-${++count}`);
  mkdirSync(path.join(dir, 'agents'), { recursive: true });
  return {
    dir, history: path.join(dir, 'history.jsonl'), snapshot: path.join(dir, 'snapshot.json'), seen: path.join(dir, 'seen.json'),
    config: path.join(dir, 'settings.json'), agents: path.join(dir, 'agents'), builder: path.join(dir, 'builder.md'),
  };
};
const lines = n => Array.from({ length: n }, (_, i) => `Line ${i + 1} of the notes.`);
const settings = notes => ({ owner: 'Ana', projects: { shop: { name: 'Shop', notes } }, crew: { writer: { extra_instructions: 'Short sentences.' } } });
const read = file => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
// A file's time moves on even when two writes fall in the same millisecond.
let tick = Date.now() / 1000;
const write = (file, text) => {
  writeFileSync(file, text);
  tick += 5;
  utimesSync(file, tick, tick);
};

test('the changed region only, with two lines of context around it, and its line numbers in each text', () => {
  const before = lines(12).join('\n');
  const after = lines(12).map((l, i) => (i === 5 ? 'Line 6, rewritten.' : l)).join('\n');
  const d = ins.hunksOf(before, after);
  assert.equal(d.added, 1);
  assert.equal(d.removed, 1);
  assert.equal(d.hunks.length, 1);
  assert.deepEqual(d.hunks[0], {
    before: 4, after: 4,
    lines: [[' ', 'Line 4 of the notes.'], [' ', 'Line 5 of the notes.'], ['-', 'Line 6 of the notes.'], ['+', 'Line 6, rewritten.'], [' ', 'Line 7 of the notes.'], [' ', 'Line 8 of the notes.']],
  });
  // Two changes far apart: two regions; Windows line ends are no change.
  const two = ins.hunksOf(before, lines(12).map((l, i) => (i === 0 || i === 11 ? `${l}!` : l)).join('\r\n'));
  assert.deepEqual(two.hunks.map(h => [h.before, h.lines.length]), [[1, 4], [10, 4]]);
  // A new text, and one cleared.
  assert.deepEqual(ins.hunksOf('', 'a\nb'), { hunks: [{ before: 1, after: 1, lines: [['+', 'a'], ['+', 'b']] }], truncated: false, added: 2, removed: 0 });
  assert.equal(ins.hunksOf('a\nb', '').removed, 2);
  // The Context tab's comparison keeps its lines as before.
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nc\nd'), { removed: ['b'], added: ['d'] });
});

test('an entry keeps its size: long lines are cut and a huge change is marked as left out', () => {
  const d = ins.hunksOf('', Array.from({ length: 400 }, (_, i) => `${i} ${'x'.repeat(80)}`).join('\n'));
  assert.equal(d.added, 400);
  assert.ok(d.truncated);
  assert.ok(d.hunks.flatMap(h => h.lines).reduce((n, [, l]) => n + l.length, 0) <= 12_000);
  assert.ok(ins.hunksOf('', 'y'.repeat(5000)).hunks[0].lines[0][1].length <= 1000);
});

test('a change saved through Chiefmate is recorded with who, how, why and a one-line summary', () => {
  const f = files();
  const before = settings(lines(10).join('\n'));
  const next = settings([...lines(10).slice(0, 4), 'A new line.', 'Another one.', ...lines(10).slice(5)].join('\n'));
  const [e, ...more] = ins.recordConfigChange(before, next, { by: 'owner', via: 'app', reason: '  Clearer   notes for the shop ', ref: { pr: '#12' }, file: f.history, snapshot: null });
  assert.equal(more.length, 0);
  assert.equal(e.source, 'projects.shop.notes');
  assert.deepEqual(e.scope, { project: 'shop' });
  assert.equal(e.kind, 'notes');
  assert.deepEqual([e.by, e.via, e.reason, e.ref, e.inferred], ['owner', 'app', 'Clearer notes for the shop', { pr: 12 }, undefined]);
  assert.deepEqual([e.added, e.removed], [2, 1]);
  assert.equal(e.label, ins.labelOf('notes', { project: 'shop' }, next));
  assert.ok(e.label.includes('Shop'));
  assert.equal(e.summary, ins.summaryOf(e.label, { added: 2, removed: 1, was: true, is: true }));
  assert.ok(!e.summary.includes('\n') && e.summary.startsWith(e.label));
  assert.match(e.id, /^[a-f0-9]{8}$/);
  // Only the region: lines 3 to 7 of the 10, never the whole text.
  assert.equal(e.hunks.length, 1);
  assert.equal(e.hunks[0].before, 3);
  assert.equal(e.hunks[0].lines.length, 7);
  assert.deepEqual(read(f.history).map(x => x.id), [e.id]);
  // Nothing changed in the instructions: nothing recorded; no file: nothing written.
  assert.equal(ins.recordConfigChange(next, structuredClone(next), { file: f.history, snapshot: null }).length, 0);
  assert.equal(ins.recordConfigChange(before, next, { file: null }).length, 0);
  assert.throws(() => ins.recordConfigChange(before, next, { file: f.history, snapshot: null, reason: undefined, ref: ins.cleanRef({ run: '../x' }) }), /run/);
  assert.throws(() => ins.cleanReason({ text: 'x' }));
  assert.equal(ins.cleanReason('z'.repeat(900)).length, 500);
});

test('the sources: notes, crews, team leads, the agents, missions, the base texts and the prompt builder', () => {
  const config = {
    projects: {
      shop: { name: 'Shop', notes: 'N', agent_notes: { writer: 'W' }, crew: [{ id: 'editor', agent: 'writer', extra_instructions: 'E' }, 'designer'], lead: { extra_instructions: 'L' }, playbook: 'docs/playbook.md', prompt_modules: ['Board', 'Site'] },
      blog: { crew: { critic: { extra_instructions: 'C' } } },
    },
    crew: { manager: { extra_instructions: 'M' } },
    agents: { leo: { name: 'Leo', base: 'writer', instructions: 'Own words.' } },
    missions: { weekly: { name: 'Weekly', project: 'shop', description: 'Every week.', steps: [{ agent: 'writer', part: 'Write.' }, { agent: 'curator', part: 'Check.' }], review: { part: 'Review.' } } },
  };
  const texts = ins.instructionTexts(config);
  assert.deepEqual([...texts.keys()].sort(), [
    'agents.leo.instructions', 'crew.manager.extra_instructions', 'missions.weekly', 'projects.blog.crew.critic.extra_instructions',
    'projects.shop.agent_notes.writer', 'projects.shop.crew.editor.extra_instructions', 'projects.shop.lead.extra_instructions',
    'projects.shop.notes', 'projects.shop.playbook', 'projects.shop.prompt_modules',
  ]);
  assert.equal(texts.get('missions.weekly').text, 'Every week.\n\n- writer: Write.\n- curator: Check.\n- review (manager): Review.');
  assert.deepEqual(texts.get('missions.weekly').scope, { mission: 'weekly', project: 'shop' });
  assert.equal(texts.get('projects.shop.prompt_modules').text, 'Board\nSite');
  const f = files();
  writeFileSync(path.join(f.agents, 'writer.md'), '---\nname: Writer\n---\r\nWrite well.\r\n');
  writeFileSync(f.builder, '# Blocks');
  const found = ins.fileTexts({ agentsDir: f.agents, builderFile: f.builder });
  assert.deepEqual([...found.keys()], ['agents/writer.md', 'prompt_builder']);
  assert.equal(found.get('agents/writer.md').text, '---\nname: Writer\n---\nWrite well.\n');
  assert.equal(found.get('agents/writer.md').kind, 'base');
});

test('the watch: a baseline the first time, then each hand edit with only its lines, never twice', () => {
  const f = files();
  const watch = (extra = {}) => ins.watchInstructions({ configFile: f.config, agentsDir: f.agents, builderFile: f.builder, file: f.history, snapshot: f.snapshot, ...extra });
  write(f.config, JSON.stringify(settings(lines(8).join('\n'))));
  write(path.join(f.agents, 'writer.md'), 'Write well.\nBe brief.\n');
  write(f.builder, '# Blocks\nOne.\n');
  // First install: the baseline only, nothing reported.
  assert.deepEqual(watch(), { baseline: true, entries: [] });
  assert.ok(!existsSync(f.history));
  // Nothing changed: nothing read, nothing recorded.
  assert.deepEqual(watch(), { baseline: false, entries: [] });
  // A hand edit of the project's notes: an entry made outside the app, inferred, with the changed line only.
  write(f.config, JSON.stringify(settings(lines(8).map((l, i) => (i === 3 ? 'Line 4, edited by hand.' : l)).join('\n'))));
  const [e, ...more] = watch().entries;
  assert.equal(more.length, 0);
  assert.deepEqual([e.source, e.by, e.via, e.inferred, e.added, e.removed], ['projects.shop.notes', 'outside', 'file', true, 1, 1]);
  assert.deepEqual(e.hunks.map(h => [h.before, h.lines.map(([op]) => op).join('')]), [[2, '  -+  ']]);
  assert.equal(e.summary, ins.summaryOf(ins.labelOf('notes', { project: 'shop' }, settings('')), { added: 1, removed: 1, was: true, is: true }));
  // Looked at again (and again with the files touched but the same texts): no second entry.
  assert.deepEqual(watch().entries, []);
  write(f.config, readFileSync(f.config, 'utf8'));
  assert.deepEqual(watch().entries, []);
  assert.equal(read(f.history).length, 1);
  // A base text and the prompt builder's document: through git and the builder, for the next task to explain.
  write(path.join(f.agents, 'writer.md'), 'Write well.\nBe very brief.\n');
  write(f.builder, '# Blocks\nOne.\nTwo.\n');
  const files2 = watch().entries;
  assert.deepEqual(files2.map(x => [x.source, x.via, x.kind, x.scope.agent ?? null]).sort(), [['agents/writer.md', 'git', 'base', 'writer'], ['prompt_builder', 'builder', 'builder', null]]);
  // While one of the manager's turns ran: the manager's, inferred.
  ins.noteManagerTurn(new Date(Date.now() - 1000).toISOString());
  write(f.config, JSON.stringify({ ...settings(lines(8).join('\n')), crew: {} }));
  const byManager = watch().entries;
  assert.deepEqual(byManager.map(x => [x.source, x.by]).sort(), [['crew.writer.extra_instructions', 'manager'], ['projects.shop.notes', 'manager']]);
  assert.ok(byManager.find(x => x.source === 'crew.writer.extra_instructions').summary.length > 0);
  // A damaged snapshot: a new baseline, nothing reported.
  writeFileSync(f.snapshot, '{ broken');
  write(f.config, JSON.stringify(settings('Something else entirely.')));
  assert.deepEqual(watch(), { baseline: true, entries: [] });
  assert.deepEqual(watch().entries, []);
  // The periodic look never throws, whatever it meets.
  assert.doesNotThrow(() => ins.watchTick({ configFile: path.join(f.dir, 'missing.json'), agentsDir: path.join(f.dir, 'none'), builderFile: null, file: f.history, snapshot: path.join(f.dir, 'nowhere', '\0bad') }));
});

test('a change saved through Chiefmate is not reported again by the watch', () => {
  const f = files();
  const watch = () => ins.watchInstructions({ configFile: f.config, agentsDir: f.agents, builderFile: null, file: f.history, snapshot: f.snapshot });
  const before = settings('First.');
  write(f.config, JSON.stringify(before));
  assert.ok(watch().baseline);
  const next = settings('First.\nSecond.');
  write(f.config, JSON.stringify(next));
  const saved = ins.recordConfigChange(before, next, { by: 'manager', via: 'cli', reason: 'From the audit', file: f.history, snapshot: f.snapshot });
  assert.equal(saved.length, 1);
  assert.deepEqual(watch().entries, []);
  assert.equal(read(f.history).length, 1);
});

test('the Context tab and "agents set" record the instructions they change, with the reason', () => {
  const f = files();
  const config = { owner: 'Ana', language: 'en', projects: { shop: { name: 'Shop', crew: ['writer'] } } };
  saveChanges('shop', { notes: 'Sell kindly.', mainPush: true }, { by: 'cli', reason: 'New tone', config, save: () => {}, instructions: f.history });
  const [notes, ...rest] = read(f.history);
  assert.equal(rest.length, 0, 'the main branch card is no instruction');
  assert.deepEqual([notes.source, notes.by, notes.via, notes.reason], ['projects.shop.notes', 'owner', 'cli', 'New tone']);
  const team = { owner: 'Ana', language: 'en', projects: { shop: { name: 'Shop' } } };
  const agentsFile = path.join(f.dir, 'agents-history.jsonl');
  changeAgent({ action: 'set', key: 'writer', fields: { instructions: 'Cite every source.', specialty: 'Long reads' }, by: 'manager', reason: 'Audit proposal 3' }, { config: team, save: () => {}, file: agentsFile, instructions: f.history });
  const agent = read(f.history).at(-1);
  assert.deepEqual([agent.source, agent.by, agent.via, agent.reason, agent.scope.agent], ['crew.writer.extra_instructions', 'manager', 'cli', 'Audit proposal 3', 'writer']);
  assert.equal(read(agentsFile).at(-1).reason, 'Audit proposal 3');
  // A change of something else records nothing here.
  changeAgent({ action: 'set', key: 'writer', fields: { specialty: 'Short reads' }, by: 'manager' }, { config: team, save: () => {}, file: agentsFile, instructions: f.history });
  assert.equal(read(f.history).length, 2);
  // Settings saved elsewhere than the installation's file (a test's) never reach the installation's history by default.
  saveChanges('shop', { notes: 'Elsewhere.' }, { config, save: () => {} });
  changeAgent({ action: 'set', key: 'writer', fields: { instructions: 'Elsewhere.' }, by: 'manager' }, { config: team, save: () => {}, file: agentsFile });
  assert.ok(!existsSync(ins.HISTORY_FILE));
});

test('reading the history: filters, what is new for the owner, the read mark and the notes said afterwards', () => {
  const f = files();
  const make = (before, after, by) => ins.recordConfigChange(before, after, { by, via: 'cli', file: f.history, snapshot: null });
  const [mine] = make(settings('A'), settings('B'), 'owner');
  const [managers] = make(settings('B'), { ...settings('B'), crew: { writer: { extra_instructions: 'Other.' } } }, 'manager');
  const view = ins.instructionsView({ file: f.history, seen: f.seen });
  assert.deepEqual(view.entries.map(e => [e.id, e.new]), [[managers.id, true], [mine.id, false]]);
  assert.deepEqual([view.total, view.new, view.seenAt], [2, 1, null]);
  assert.deepEqual(ins.instructionsView({ project: 'shop', file: f.history, seen: f.seen }).entries.map(e => e.id), [mine.id]);
  assert.deepEqual(ins.instructionsView({ project: 'shop', global: true, file: f.history, seen: f.seen }).entries.map(e => e.id), [managers.id, mine.id]);
  assert.deepEqual(ins.instructionsView({ agent: 'writer', file: f.history, seen: f.seen }).entries.map(e => e.id), [managers.id]);
  assert.deepEqual(ins.instructionsView({ id: mine.id, file: f.history, seen: f.seen }).entries.map(e => e.id), [mine.id]);
  // Opened by the owner: nothing new until the next change.
  ins.markInstructionsRead({ file: f.history, seen: f.seen });
  assert.equal(ins.instructionsView({ file: f.history, seen: f.seen }).new, 0);
  assert.throws(() => ins.markInstructionsRead({ until: 'yesterday', file: f.history, seen: f.seen }), /date/i);
  // The manager explains a hand edit: why and where it came from.
  const noted = ins.noteInstruction(managers.id, { reason: 'Asked by the owner', run: '2026-01-02-0304-writer', pr: '#7', plan: 41, by: 'manager' }, { file: f.history });
  assert.deepEqual([noted.reason, noted.ref, noted.noted.by], ['Asked by the owner', { run: '2026-01-02-0304-writer', pr: 7, plan: 41 }, 'manager']);
  assert.equal(read(f.history).find(e => e.id === managers.id).reason, 'Asked by the owner');
  assert.equal(read(f.history).length, 2);
  assert.throws(() => ins.noteInstruction(managers.id, {}, { file: f.history }), /reason/);
  assert.throws(() => ins.noteInstruction('deadbeef', { reason: 'x' }, { file: f.history }), e => e.code === 404);
  assert.throws(() => ins.noteInstruction('../etc', { reason: 'x' }, { file: f.history }), e => e.code === 400);
  assert.throws(() => ins.noteInstruction(mine.id, { pr: 'many' }, { file: f.history }), /number/i);
  // As text for the command line: its line, and the changed lines with "show".
  const shown = ins.entryText(read(f.history).find(e => e.id === managers.id), { full: true });
  assert.match(shown, /why: Asked by the owner/);
  assert.match(shown, /from: run 2026-01-02-0304-writer, PR #7, board item #41/);
  assert.match(shown, /@@ -1 \+1 @@\n- Short sentences\.\n\+ Other\./);
});
