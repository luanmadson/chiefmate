// Tests of the crew's memory in five drawers (src/memory.mjs): the owner's decisions (for every project, one or several), the
// project's technical notes, the agent's craft, its pitfalls and its fronts of work; an agent says only what changed, each
// line goes to its drawer with the date, what it drops, closes or rewrites goes to the archive, a fact that changed takes
// the older line out and a state that will change stays in a front, a front not updated for two days is marked where it
// is read (CH-876), and a memory given back whole (the old form) only adds what no drawer has. Everything is made up, in its own data folder: CHIEFMATE_DATA when given, else
// a temporary one.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-memory-'));
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;

const memory = await import('../src/memory.mjs');
const { agentCraftFile, agentMemoryFile, agentNowFile, previousMemoryFile } = await import('../src/agents.mjs');
const { memoryFile, readMemory, saveMemory } = await import('../src/leads.mjs');
const { addDecision, applyMemory, archiveOf, decisionsFile, frontsShown, memoryChangeWords, memoryDrawers, ownMemoryLines, parseMemory, readCraft, readDecisions, readNow, removeDecision, takeMemoryBlock } = memory;

const config = { owner: 'Mira', projects: { site: { name: 'Site' }, shop: { name: 'Shop' } } };
const at = new Date('2026-12-12T10:00:00Z');
const read = file => (existsSync(file) ? readFileSync(file, 'utf8') : '');

test('memory: each entry goes to its drawer, with the date, and the shared ones say who wrote it', () => {
  const body = [
    'decision: Mira: "the banner stays blue"',
    'decision for all: Mira: "explain before asking me to decide"',
    'note: The build needs Node 22.',
    'craft: Long scripts: run them in the background and read their output.',
    'pitfall: Before renaming a page, always fix its links: on 2026-12-10, three broke.',
    'now Header: the new header is drafted.',
    '  Next: Mira looks at it.',
  ].join('\n');
  const r = applyMemory(config, { key: 'designer', projectId: 'site', body, by: 'Lia', at });
  assert.deepEqual([r.whole, r.added, r.fronts, r.dropped, r.missed], [false, 5, 1, 0, []]);
  assert.match(read(decisionsFile()), /^- 2026-12-12 \[site\] Mira: "the banner stays blue" \(Lia\)$/m);
  assert.match(read(decisionsFile()), /^- 2026-12-12 \[all\] Mira: "explain before asking me to decide" \(Lia\)$/m);
  assert.match(readMemory('site'), /^- 2026-12-12 The build needs Node 22\. \(Lia\)$/m);
  assert.match(readCraft('designer'), /^- 2026-12-12 Long scripts: .* \(Site\)$/m);
  assert.match(read(agentMemoryFile('designer', 'site')), /^- 2026-12-12 Before renaming a page/m);
  assert.equal(readNow('designer', 'site'), '### Header (updated 2026-12-12)\nthe new header is drafted.\nNext: Mira looks at it.');
  assert.equal(r.chars, readCraft('designer').length + read(agentMemoryFile('designer', 'site')).trim().length + readNow('designer', 'site').length);
  assert.equal(memoryChangeWords(r), '5 lines added, 1 front of work updated');
});

test('memory: the craft is one per agent, whatever the project; a line already there is not added again', () => {
  assert.equal(agentCraftFile('designer@shop'), agentCraftFile('designer'));
  const r = applyMemory(config, { key: 'designer@shop', projectId: 'shop', body: 'craft: long scripts: run them in the background and read their output.', by: 'Lia', at });
  assert.equal(r.added, 0, 'the same words, in other case');
  assert.equal(readCraft('designer').split('\n').length, 1);
});

test('memory: the decisions a project reads are those for every project and its own', () => {
  addDecision('Mira: "the shop sells only books"', { project: 'shop', by: 'manager', at });
  assert.match(readDecisions('shop'), /explain before asking/);
  assert.match(readDecisions('shop'), /only books/);
  assert.doesNotMatch(readDecisions('shop'), /banner stays blue/);
  assert.doesNotMatch(readDecisions('site'), /only books/);
  assert.equal(readDecisions(null).split('\n').length, 3, 'all of them, with no project');
});

test('memory: a decision for several projects holds in each of them and in no other', () => {
  addDecision('Mira: "prices in reais"', { project: ['shop', 'site'], by: 'manager', at });
  addDecision('Mira: "no ads"', { project: 'site, blog', by: 'manager', at });
  addDecision('Mira: "explain in plain words"', { project: ['shop', 'all'], by: 'manager', at });
  const lines = readDecisions(null).split('\n');
  const prices = lines.find(l => l.includes('prices in reais'));
  assert.equal(prices, '- 2026-12-12 [shop, site] Mira: "prices in reais" (manager)');
  assert.deepEqual(memory.scopesOf(prices), ['shop', 'site']);
  assert.match(lines.find(l => l.includes('plain words')), /\[all\]/, '"all" among the projects is every project');
  assert.match(readDecisions('shop'), /prices in reais/);
  assert.match(readDecisions('site'), /prices in reais/);
  assert.match(readDecisions('blog'), /no ads/);
  assert.doesNotMatch(readDecisions('blog'), /prices in reais/);
  assert.doesNotMatch(readDecisions('other'), /prices in reais|no ads/);
  assert.equal(memory.holdsIn('- 2026-12-01 [shop,site] x', 'site'), true, 'with or without the space');
  assert.equal(memory.holdsIn('- a line with no scope', 'other'), true, 'with no scope, everywhere');
  assert.equal(memory.holdsIn('- [shopping] x', 'shop'), false, 'a whole id, never a part of one');
});

test('memory: a front is replaced by its name, its older text and a closed one to the archive, and what matches nothing is said', () => {
  applyMemory(config, { key: 'designer', projectId: 'site', body: 'now header: approved by Mira.\nNext: build it.\nnow Footer: links checked.', by: 'Lia', at });
  const now = readNow('designer', 'site');
  assert.equal(now.match(/^### /gm).length, 2, 'one header, one footer');
  assert.match(now, /^### header \(updated 2026-12-12\)\napproved by Mira\.\nNext: build it\.$/m);
  const archived = () => read(archiveOf(agentNowFile('designer', 'site')));
  assert.match(archived(), /^### Header \(updated 2026-12-12\) · rewritten 2026-12-12 \(Lia\)\nthe new header is drafted\.\nNext: Mira looks at it\.$/m, 'what the front said before is kept');
  const before = archived();
  applyMemory(config, { key: 'designer', projectId: 'site', body: 'now Footer: links checked.', by: 'Lia', at: new Date('2026-12-13T10:00:00Z') });
  assert.equal(archived(), before, 'the same words on another day: nothing to keep');
  assert.match(readNow('designer', 'site'), /^### Footer \(updated 2026-12-13\)$/m);
  const r = applyMemory(config, { key: 'designer', projectId: 'site', body: 'done: Header\ndone: Sidebar', by: 'Lia', at });
  assert.deepEqual([r.closed, r.missed], [1, ['done: Sidebar']]);
  assert.doesNotMatch(readNow('designer', 'site'), /header/i);
  assert.match(read(archiveOf(agentNowFile('designer', 'site'))), /### header \(updated 2026-12-12\) · closed 2026-12-12 \(Lia\)\napproved by Mira/);
});

test('memory: a dropped line goes to its drawer\'s archive, in any drawer, only when it alone matches', () => {
  applyMemory(config, { key: 'designer', projectId: 'site', body: 'pitfall: Before a release, always run the checks.\npitfall: Before a release, always tag it.', by: 'Lia', at });
  let r = applyMemory(config, { key: 'designer', projectId: 'site', body: 'drop: Before a release, always', by: 'Lia', at });
  assert.deepEqual([r.dropped, r.missed], [0, ['drop: Before a release, always']], 'two lines start so: none goes');
  r = applyMemory(config, { key: 'designer', projectId: 'site', body: 'drop: before a release, always tag', by: 'Lia', at });
  assert.equal(r.dropped, 1);
  assert.doesNotMatch(read(agentMemoryFile('designer', 'site')), /tag it/);
  assert.match(read(archiveOf(agentMemoryFile('designer', 'site'))), /^- 2026-12-12 out \(Lia\): Before a release, always tag it\.$/m);
  r = applyMemory(config, { key: 'designer', projectId: 'site', body: 'drop: Mira: "the banner stays blue"\ndecision: Mira: "the banner is green now"', by: 'Lia', at });
  assert.deepEqual([r.dropped, r.added], [1, 1], 'a decision replaced: the old one out, the new one in');
  assert.doesNotMatch(read(decisionsFile()), /stays blue/);
  assert.match(read(archiveOf(decisionsFile())), /stays blue/);
  r = applyMemory(config, { key: 'designer', projectId: 'shop', body: 'drop: Mira: "the banner is green now"', by: 'Lia', at });
  assert.equal(r.dropped, 0, "another project's decision is out of reach");
  assert.equal(applyMemory(config, { key: 'designer', projectId: 'site', body: 'drop: the', by: 'Lia', at }).missed.length, 1, 'too few words to tell');
});

test('memory: a whole memory (the old form) only adds what no drawer has, and replaces a reworded line of its pitfalls', () => {
  saveMemory('site', `${readMemory('site')}\n- 2026-12-11 The site deploys from main.`);
  writeFileSync(agentMemoryFile('designer', 'site'), '# Site\n- Header geometry: the gap is 18px\n- Hide the cookie banner before a capture\n');
  const body = ['# Site', '- Header geometry: the gap is 18px at 1280 wide', '- Hide the cookie banner before a capture', '- The site deploys from main.', '- Mira likes short pages'].join('\n');
  assert.equal(parseMemory(body).whole, true);
  const r = applyMemory(config, { key: 'designer', projectId: 'site', body, by: 'Lia', at });
  assert.deepEqual([r.whole, r.added, r.dropped], [true, 2, 0]);
  const pitfalls = read(agentMemoryFile('designer', 'site'));
  assert.match(pitfalls, /^- Header geometry: the gap is 18px at 1280 wide$/m, 'the reworded line replaces the older');
  assert.doesNotMatch(pitfalls, /^- Header geometry: the gap is 18px$/m);
  assert.match(read(archiveOf(agentMemoryFile('designer', 'site'))), /out \(Lia\): Header geometry: the gap is 18px$/m, 'the older wording kept');
  assert.match(pitfalls, /^- Mira likes short pages$/m);
  assert.doesNotMatch(pitfalls, /deploys from main/, 'already in the project\'s notes');
  assert.match(read(previousMemoryFile('designer', 'site')), /the gap is 18px\n/, 'the pitfalls before are kept');
});

test('memory: the block is taken out of the report, and a step reads its drawers and how to update them', () => {
  assert.deepEqual(takeMemoryBlock('Done.\n\n~~~agent-memory\nnote: x\n~~~\n'), { memory: 'note: x', report: 'Done.' });
  const drawers = memoryDrawers(config, { key: 'designer', projectId: 'site', name: 'Lia' });
  assert.deepEqual(drawers.map(d => d.key), ['decisions', 'notes', 'craft', 'pitfalls', 'now']);
  assert.equal(drawers[1].source, 'data/projects/site/memory.md');
  const lines = ownMemoryLines(config, { key: 'designer', projectId: 'site', name: 'Lia' }).join('\n');
  assert.match(lines, /### Your craft \(Lia's own, in every project\)\n- 2026-12-12 Long scripts/);
  assert.match(lines, /### Your pitfalls in Site \(Lia's own\)/);
  assert.match(lines, /### In progress: your fronts of work in Site \(Lia's own\)\n### Footer/);
  assert.match(lines, /~~~agent-memory\ndecision: <what Mira decided for Site/);
  assert.match(lines, /never a drawer whole/);
  assert.match(lines, /makes a line of any drawer untrue \(a decision replaced, a fact that changed, something now done\), drop that line/, 'not only a decision');
  assert.match(lines, /a state that will change \(off until someone approves[^)]*\) goes only in a front of work/);
  assert.match(lines, /a lasting fact goes in a note, not only in a front/);
  assert.doesNotMatch(lines, /banner is green/, 'the decisions come in their own part, before');
});

test('memory: a decision is taken out by its number, to the archive', () => {
  const all = readDecisions(null).split('\n');
  const gone = removeDecision(all.length);
  assert.equal(gone, all.at(-1));
  assert.equal(readDecisions(null).split('\n').length, all.length - 1);
  assert.equal(removeDecision(99), null);
  assert.ok(read(archiveOf(decisionsFile())).includes(gone.replace(/^- \d{4}-\d{2}-\d{2} \[[^\]]+\] /, '')));
  assert.ok(existsSync(memoryFile('site')));
});

after(() => {
  if (own) removeTestFolder(temp);
});

test('memory: a front not updated for two days is marked where it is read, the drawer unchanged; a step\'s marks follow the drawers (CH-876)', () => {
  applyMemory(config, { key: 'scout', projectId: 'site', body: "now Showcase: waits for Mira's approval.\nNext: show it to Mira.", by: 'Lia', at: new Date('2026-12-10T10:00:00Z') });
  applyMemory(config, { key: 'scout', projectId: 'site', body: 'now Search: the box is drafted.', by: 'Lia', at: new Date('2026-12-13T10:00:00Z') });
  const written = readNow('scout', 'site');
  const shown = memoryDrawers(config, { key: 'scout', projectId: 'site', name: 'Lia', at: new Date('2026-12-14T09:00:00Z') }).find(d => d.key === 'now').text;
  assert.match(shown, /^### Showcase \(updated 2026-12-10\) \[not updated for 4 days\]$/m);
  assert.match(shown, /^### Search \(updated 2026-12-13\)$/m, 'a front updated yesterday is marked');
  assert.equal(shown.match(/A front not updated for 2 days or more may no longer hold/g)?.length, 1);
  assert.match(shown, /Before following it, or telling Mira it is pending, check it \(the main branch's git log, the board, Mira's decisions\), then rewrite it or close it/);
  assert.equal(readNow('scout', 'site'), written, 'the drawer itself changed');
  assert.equal(frontsShown(written, { at: new Date('2026-12-11T09:00:00Z') }), written, 'no front past the days: the text as written');
  const lines = ownMemoryLines(config, { key: 'scout', projectId: 'site', name: 'Lia', mark: text => (text.includes('Showcase') ? '\n\n(Where what this names stands now: item #9 done.)' : '') }).join('\n');
  assert.match(lines, /### In progress: your fronts of work in Site \(Lia's own\)\n### Showcase[\s\S]*\n\n\(Where what this names stands now: item #9 done\.\)\n/);
  assert.doesNotMatch(ownMemoryLines(config, { key: 'scout', projectId: 'site', name: 'Lia' }).join('\n'), /Where what this names stands now/, 'no marks given, none shown');
});
