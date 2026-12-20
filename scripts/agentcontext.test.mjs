// Tests of the Context section (src/agentcontext.mjs, ui/agentcontext.js): each agent's rules in force in the order they
// reach it, each layer with where it comes from and its latest change, new or not; the size counted in every answer (the
// manager's notes and the instructions for live sessions only left out); each agent's count of new changes as the history below it counts them; and the section's
// address, groups and words in the app. Made-up settings and changes; the agents' base texts are the repository's; the
// rest in its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-agentcontext-'));
process.env.CHIEFMATE_TEST = '1';
const temp = process.env.CHIEFMATE_DATA;
const { agentContext } = await import('../src/agentcontext.mjs');
const { agentMemoryFile } = await import('../src/agents.mjs');
const { byWords, categoryWord, CATEGORIES, groupsOf, historyFilter, rulesAddress, rulesHash, sizeWords } = await import('../ui/agentcontext.js');

// Projects of their own in each run, so a second run on the same data starts clean.
const stamp = Date.now().toString(36);
const shop = `shop${stamp}`;
const site = `site${stamp}`;
const notesFile = path.join(temp, 'manager', 'notes.md');
const notesBefore = existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : null;
const memory = agentMemoryFile('writer', shop);
after(() => {
  if (notesBefore == null) rmSync(notesFile, { force: true });
  else writeFileSync(notesFile, notesBefore);
  rmSync(memory, { force: true });
  if (own) removeTestFolder(temp);
});

const settings = () => ({
  owner: 'Ana',
  crew: { writer: { extra_instructions: 'Short sentences.' } },
  projects: {
    [shop]: { name: 'Shop', agent_notes: { writer: 'The shop sells tea.' } },
    [site]: { name: 'Site', crew: { writer: { extra_instructions: 'Plain words.' } }, lead: { extra_instructions: 'Check the links.' } },
  },
});

let n = 0;
const change = (source, scope, at, { by = 'manager', fresh = true } = {}) => ({ id: (++n).toString(16).padStart(8, '0'), at, scope, source, by, new: fresh });
const changes = () => [
  change('crew.writer.extra_instructions', { agent: 'writer' }, '2026-01-01T10:00:00.000Z', { fresh: false }),
  change('crew.writer.extra_instructions', { agent: 'writer' }, '2026-01-02T10:00:00.000Z', { by: 'agent:designer' }),
  change(`projects.${shop}.agent_notes.writer`, { project: shop, agent: 'writer' }, '2026-01-03T10:00:00.000Z', { by: 'owner', fresh: false }),
  change(`projects.${site}.crew.writer.extra_instructions`, { project: site, agent: 'writer' }, '2026-01-04T10:00:00.000Z'),
  change(`projects.${site}.lead.extra_instructions`, { project: site, agent: 'lead' }, '2026-01-05T10:00:00.000Z'),
  change('agents/manager.md', { agent: 'manager' }, '2026-01-06T10:00:00.000Z', { fresh: false }),
];

test('every agent is listed, the manager first, then the crew, the projects\' own members and the team leads, each with its new changes as its history counts them', () => {
  const config = settings();
  const { agents } = agentContext({ config, changes: changes() });
  assert.equal(agents[0].key, 'manager');
  assert.equal(agents[0].kind, 'manager');
  const by = key => agents.find(a => a.key === key);
  assert.equal(by('writer').kind, 'role');
  assert.deepEqual(by('writer').projects, [shop], 'a project with a crew of its own is not the general crew\'s');
  assert.equal(by(`writer@${site}`).kind, 'member');
  assert.equal(by(`lead@${site}`).kind, 'lead');
  // the history below an agent shows its id's changes (and its project's, for a member or a team lead): the count is the same
  assert.equal(by('writer').new, 2);
  assert.equal(by(`writer@${site}`).new, 1);
  assert.equal(by(`lead@${site}`).new, 1);
  assert.equal(by('manager').new, 0, 'a change already read is not new');
  for (const a of agents) assert.ok(a.tokens > 0, `${a.key} has a size`);
  assert.equal(agentContext({ agent: 'nobody', config, changes: [] }), null);
});

test('an agent\'s rules come in the order they reach it, each with where it comes from, its size and its latest change', () => {
  mkdirSync(path.dirname(memory), { recursive: true });
  writeFileSync(memory, 'Tea comes from Assam.\n');
  const view = agentContext({ agent: 'writer', config: settings(), changes: changes() });
  assert.equal(view.agent.key, 'writer');
  assert.equal(view.agent.tool, 'claude');
  const [base, extra] = view.layers;
  assert.deepEqual([base.key, base.category, base.source], ['agent', 'base', 'agents/writer.md']);
  assert.deepEqual([extra.key, extra.category, extra.source], ['installation', 'settings', 'crew.writer.extra_instructions']);
  assert.match(extra.text, /^## Notes for this installation\n\nShort sentences\.$/, 'the text as it is sent, without the blank lines before it');
  // the newest change of its source, new for the owner, by the agent who made it
  assert.deepEqual([extra.last.at, extra.last.by, extra.last.new], ['2026-01-02T10:00:00.000Z', 'agent:designer', true]);
  assert.equal(base.last, null, 'no change recorded: no date');
  assert.equal(view.agent.tokens, base.tokens + extra.tokens);
  // what each project adds: its notes for the agent, and what the agent keeps of it
  assert.deepEqual(view.projects.map(p => p.id), [shop]);
  const [notes, kept] = view.projects[0].layers;
  assert.deepEqual([notes.key, notes.category, notes.text, notes.last.by, notes.last.new], ['agent-notes', 'project', 'The shop sells tea.', 'owner', false]);
  assert.deepEqual([kept.key, kept.category, kept.text, kept.last.by], ['agent-memory', 'memory', 'Tea comes from Assam.', 'agent']);
  assert.equal(kept.source, `data/agents/writer/memory/${shop}.md`);
});

test('a project\'s member adds its project\'s notes after its base, and a team lead its role and its notes', () => {
  const member = agentContext({ agent: `writer@${site}`, config: settings(), changes: changes() });
  assert.deepEqual(member.layers.map(l => [l.key, l.category]), [['agent', 'base'], ['installation', 'settings'], ['project-member', 'project']]);
  assert.match(member.layers[2].text, /Plain words\./);
  assert.equal(member.layers[2].last.new, true);
  const lead = agentContext({ agent: `lead@${site}`, config: settings(), changes: changes() });
  const keys = lead.layers.map(l => l.key);
  assert.ok(keys.includes('lead-role') && keys.at(-1) === 'lead-notes', keys.join(', '));
  assert.equal(lead.layers.at(-1).category, 'project');
  assert.deepEqual(lead.projects, [], 'a team lead\'s project is already in its rules');
});

test('the manager\'s notes are shown with its rules but left out of its size: they are not in every answer', () => {
  mkdirSync(path.dirname(notesFile), { recursive: true });
  writeFileSync(notesFile, `${'A note kept for later. '.repeat(400)}\n`);
  const view = agentContext({ agent: 'manager', config: settings(), changes: changes() });
  const notes = view.layers.find(l => l.key === 'notes');
  assert.ok(notes, 'the notes are shown');
  assert.deepEqual([notes.category, notes.source, notes.last.by], ['memory', 'data/manager/notes.md', 'manager']);
  assert.ok(view.layers.some(l => l.key === 'focus'), "the owner's focus, in every answer");
  const every = view.layers.filter(l => l.key !== 'notes').reduce((sum, l) => sum + l.tokens, 0);
  assert.equal(view.agent.tokens, every);
  assert.ok(notes.tokens > 1000);
  const { agents } = agentContext({ config: settings(), changes: changes() });
  assert.equal(agents[0].tokens, every, 'the list gives the same size');
});

test('instructions for live sessions only are shown with the agent\'s rules, on its project\'s members too, but left out of its size (CH-771)', () => {
  const config = settings();
  config.crew.writer.live_instructions = 'Fetch first when working live. '.repeat(40);
  const view = agentContext({ agent: 'writer', config, changes: changes() });
  const live = view.layers.find(l => l.key === 'live');
  assert.ok(live, 'not shown');
  assert.deepEqual([live.category, live.source], ['settings', 'crew.writer.live_instructions']);
  assert.match(live.label, /live sessions/);
  assert.equal(view.agent.tokens, view.layers.filter(l => l.key !== 'live').reduce((sum, l) => sum + l.tokens, 0), 'counted in its size');
  const member = agentContext({ config, changes: changes() }).agents.find(a => a.key === `writer@${site}`);
  assert.ok(member, 'the project\'s member is listed');
  assert.ok(agentContext({ agent: member.key, config, changes: changes() }).layers.some(l => l.key === 'live' && l.source === 'crew.writer.live_instructions'), 'the project\'s member does not show its base\'s');
});

test('the section\'s address opens an agent by its key, and gives the history\'s filter of it', () => {
  assert.equal(rulesAddress('#rules'), null);
  assert.equal(rulesAddress(`#rules/${encodeURIComponent('writer@site')}`), 'writer@site');
  assert.equal(rulesAddress('#crew'), undefined, "another section's address");
  assert.equal(rulesAddress('#rulesx'), undefined);
  assert.equal(rulesHash('writer@site'), '#rules/writer%40site');
  assert.equal(rulesHash(null), '#rules');
  assert.deepEqual(historyFilter('writer@site'), { agent: 'writer', project: 'site' });
  assert.deepEqual(historyFilter('manager'), { agent: 'manager', project: null });
  assert.deepEqual(historyFilter(null), { agent: null, project: null });
});

test('the list\'s groups keep their order and leave out the empty ones; the words say who changed a layer and how big it is', () => {
  const groups = groupsOf([{ kind: 'lead', key: 'lead@a' }, { kind: 'role', key: 'writer' }, { kind: 'manager', key: 'manager' }]);
  assert.deepEqual(groups.map(g => g.group), ['manager', 'crew', 'leads']);
  const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
  assert.equal(byWords({ by: 'owner' }, { t }), 'by you');
  assert.equal(byWords({ by: 'manager' }, { t }), 'by the manager');
  assert.equal(byWords({ by: 'agent' }, { t }), 'by the agent itself');
  assert.equal(byWords({ by: 'agent:writer' }, { t, agentName: id => `Davi (${id})` }), 'by Davi (writer)');
  assert.equal(byWords({ by: 'outside' }, { t }), 'outside the app');
  assert.equal(byWords(null, { t }), '');
  assert.equal(sizeWords(1500, { t, locale: 'en-US' }), '≈1.5K tokens');
  assert.equal(sizeWords(-3, { t, locale: 'en-US' }), '≈0 tokens');
  assert.deepEqual(CATEGORIES.map(c => categoryWord(c, t)), ["Chiefmate's base", 'Your settings', 'Project', 'Memory']);
});

test('the app has the section: its place in the menu, its view and its colors', () => {
  const read = file => readFileSync(new URL(`../ui/${file}`, import.meta.url), 'utf8');
  const html = read('index.html');
  assert.match(html, /<a href="#rules" data-view="rules"[^>]*>/);
  assert.match(html, /<section class="view" id="view-rules">[\s\S]*?<div id="rules-view"><\/div>/);
  assert.match(read('app.js'), /const VIEWS = \[[^\]]*'rules'/);
  const css = read('style.css');
  for (const c of CATEGORIES) assert.match(css, new RegExp(`\\.rules-cat\\[data-category="${c}"\\] \\{ color: var\\(--cat-${c}\\); \\}`));
});
