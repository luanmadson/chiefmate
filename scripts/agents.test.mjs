// Tests of what an agent keeps between its tasks in a project (src/agents.mjs): a memory saved with the version before
// it, the lines a big drop lost kept apart and shown again until they come back or a week passes, and the lessons
// Chiefmate keeps beside it (from the final review, the owner's words, the manager's command), which the agent can't
// change. Everything is made up, in its own data folder: CHIEFMATE_DATA when given, else a temporary one.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-agents-'));
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;

const agents = await import('../src/agents.mjs');
const {
  addAgentLesson, addRunLesson, agentLessonsFile, agentMemoryLines, bigDrop, droppedFile, droppedLines, previousMemoryFile,
  readAgentLessons, readAgentMemory, readDroppedLines, removeAgentLesson, saveAgentMemory,
} = agents;

test('agents: a memory is kept whole, past the old ceiling of 8000 characters, and the old ceiling\'s note goes', () => {
  const long = Array.from({ length: 600 }, (_, i) => `- lesson ${i}: ${'y'.repeat(30)}`).join('\n');
  assert.ok(long.length > 20000);
  const saved = saveAgentMemory('whole', 'site', `${long}\n(cut at 8000 characters: condense it)`);
  assert.deepEqual(saved, { chars: long.length, dropped: 0 });
  assert.equal(readAgentMemory('whole', 'site'), long);
});

after(() => {
  if (own) rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

// A key and a project of their own in each test, so a run twice on the same folder passes again.
const fresh = name => [`${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, 'site'];

const LESSONS = ['- Simulate a signed-in reader by answering get-session', '- Numbers change in the morning: read them from the page', '- git fetch is refused in the copy', '- Counting rules: home sums the dates to confirm', '- poppler reads PDF pages as images'];

test('agents: a memory that drops most of its lines keeps them apart, shown again until they come back', () => {
  const [key, project] = fresh('designer');
  assert.equal(saveAgentMemory(key, project, LESSONS.join('\n')).dropped, 0, 'a first memory drops nothing');
  assert.equal(existsSync(previousMemoryFile(key, project)), false, 'nothing before it to keep');

  // The task at hand rewrote the memory around itself: the five lessons are gone.
  const saved = saveAgentMemory(key, project, ['# Atlas', '- Header geometry: the nav gap is 18px at 1280', '- Hide the cookie banner before every capture'].join('\n'));
  assert.equal(saved.dropped, 5);
  assert.equal(readFileSync(previousMemoryFile(key, project), 'utf8').trim(), LESSONS.join('\n'), 'the version before is kept');
  const dropped = readDroppedLines(key, project);
  assert.deepEqual(dropped.map(d => d.line), LESSONS);
  const prompt = agentMemoryLines({ memory: readAgentMemory(key, project), name: 'Marcos', projectName: 'Site', dropped }).join('\n');
  assert.match(prompt, /Lines you dropped from this memory lately[\s\S]*git fetch is refused/);
  assert.match(prompt, /never start it over/);

  // It brings two back, in other places and with a word changed at the end: those leave the list.
  saveAgentMemory(key, project, ['- Header geometry: the nav gap is 18px at 1280', '- git fetch is refused in the copy (say so)', '- Simulate a signed-in reader by answering get-session'].join('\n'));
  assert.deepEqual(readDroppedLines(key, project).map(d => d.line), [LESSONS[1], LESSONS[3], LESSONS[4]]);

  // A week later they are no longer shown, and at the next save they move to the archive, never deleted.
  const later = Date.now() + 8 * 24 * 60 * 60 * 1000;
  assert.deepEqual(readDroppedLines(key, project, { at: later }), []);
  saveAgentMemory(key, project, readAgentMemory(key, project), { at: new Date(later) });
  assert.equal(existsSync(droppedFile(key, project)), false);
  const archived = readFileSync(agents.droppedArchiveFile(key, project), 'utf8').trim().split('\n').map(l => l.split('\t')[1]);
  assert.deepEqual(archived, [LESSONS[1], LESSONS[3], LESSONS[4]], 'the ones never brought back, kept');
});

test('agents: condensing a memory or changing a line is no big drop', () => {
  const before = ['- one', '- two', '- three', '- four', '- five', '- six'].join('\n');
  assert.equal(bigDrop(before, droppedLines(before, ['- one', '- two', '- three', '- four', '- five and six'].join('\n'))), false, 'two of six lines');
  assert.equal(bigDrop('- one\n- two', droppedLines('- one\n- two', '- three')), false, 'fewer than three lines');
  assert.deepEqual(droppedLines('# Heading\n\n- kept\n(cut at 4000 characters: condense it)', '- kept'), [], 'headings and the ceiling note are no lines');
});

test('agents: the lessons stay out of the memory, once each, the oldest going first past the ceiling', () => {
  const [key, project] = fresh('writer');
  assert.equal(addAgentLesson(key, project, 'Two claims without a source', { source: 'review of "Article"', at: new Date('2026-12-09T12:00:00Z') }).added, true);
  assert.equal(addAgentLesson(key, project, '  Two claims   without a source ', { source: 'review of "Other"' }).added, false, 'the same words, not again');
  assert.equal(readAgentLessons(key, project), '- 2026-12-09 review of "Article": Two claims without a source');

  // The agent's own memory, however it is rewritten, never touches them.
  saveAgentMemory(key, project, '- my own line');
  assert.match(readAgentLessons(key, project), /Two claims/);
  const prompt = agentMemoryLines({ memory: '- my own line', name: 'Paulo', projectName: 'Site', lessons: readAgentLessons(key, project) }).join('\n');
  assert.ok(prompt.indexOf('Lessons confirmed') < prompt.indexOf('Your memory in this project'), 'the lessons come first');
  assert.match(prompt, /can't change them/);
  assert.doesNotMatch(agentMemoryLines({ memory: '', name: 'Paulo', projectName: 'Site' }).join('\n'), /Lessons confirmed/, 'none, no heading');

  for (let i = 0; i < 40; i++) addAgentLesson(key, project, `Lesson number ${i} ${'x'.repeat(80)}`);
  const kept = readAgentLessons(key, project);
  assert.ok(kept.length > 2500, 'no ceiling');
  assert.match(kept, /Two claims/, 'none goes by itself');
  assert.match(kept, /Lesson number 39/);

  const lines = kept.split('\n');
  assert.equal(removeAgentLesson(key, project, 1), lines[0]);
  assert.equal(removeAgentLesson(key, project, 999), null);
  assert.equal(readAgentLessons(key, project).split('\n').length, lines.length - 1);
});

test("agents: the owner's words on a run go to each of its crew members, never to the manager or the lead", () => {
  const project = `shop-${Date.now()}`;
  const config = { projects: { [project]: { name: 'Shop' } } };
  const run = { project, steps: [{ agent: 'designer' }, { agent: 'writer' }, { agent: 'designer' }, { agent: 'manager' }, { agent: 'lead' }] };
  assert.deepEqual(addRunLesson(config, run, 'Planos never leaves the bar').sort(), ['designer', 'writer']);
  assert.match(readFileSync(agentLessonsFile('designer', project), 'utf8'), /owner: Planos never leaves the bar/);
  assert.equal(existsSync(agentLessonsFile('manager', project)), false);
  assert.deepEqual(addRunLesson({ ...config, agent_memory: false }, run, 'Another'), [], 'with the memory off, nothing');
});

test("agents: an agent's own extra_instructions reach its prompt, after its own instructions", async () => {
  const { explicitAgent } = await import('../src/config.mjs');
  const a = explicitAgent({ agents: { lawyer: { base: 'curator', name: 'Lia', instructions: 'Cite the law.', extra_instructions: 'Never sign for the owner.' } } }, 'lawyer');
  assert.ok(a.instructions.includes('Cite the law.') && a.instructions.includes('Never sign for the owner.'), a.instructions.slice(-300));
  assert.ok(a.instructions.indexOf('Cite the law.') < a.instructions.indexOf('Never sign for the owner.'));
  assert.equal(a.extra_instructions, undefined);
});
