// Tests of matters and task references (src/matters.mjs, src/planning.mjs): a matter's name and spelling, each
// project's code, an item written as 682, #682 or AP-682, the matter commands, and the board item a run queued without
// one gets, which follows it (its title and summary, its status, closed when canceled or discarded). Its own data
// folder: CHIEFMATE_DATA when given (run twice on the same one, they pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-matters-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const { matterKey, matterName, parseItemRef, projectCodes, projectMatters, sameMatter, taskRef } = await import('../src/matters.mjs');
const { addItem, planItem, planItems, planningLine, proposeItem, renameMatter, setMatter, updateItem } = await import('../src/planning.mjs');
const { readRun, saveRun } = await import('../src/store.mjs');
const { loadConfig } = await import('../src/config.mjs');

after(() => {
  if (own) removeTestFolder(temp);
});

// The settings' first project (config/example.json's "my-site", or yours): its code goes before its tasks' numbers.
const project = Object.keys(loadConfig().projects)[0];
const code = projectCodes(loadConfig().projects)[project];
// Every name is new on each run, so the same data folder can be used again.
let count = Number(String(Date.now()).slice(-8));
const next = () => ++count;

test("a matter's name: spaces collapsed and at most 60 characters; one key for its spellings", () => {
  assert.equal(matterName('  Busca   da capa '), 'Busca da capa');
  assert.equal(matterName(null), '');
  assert.equal(matterName('x'.repeat(80)).length, 60);
  assert.equal(matterKey('Busca da Capa'), matterKey('busca  da capa'));
  assert.equal(matterKey('Concursos públicos'), matterKey('concursos publicos'), 'accents do not count');
  const items = [{ project: 'a', matter: 'Busca da capa' }, { project: 'b', matter: 'Outra' }];
  assert.equal(sameMatter(items, 'a', 'busca DA capa'), 'Busca da capa', "the project's spelling wins");
  assert.equal(sameMatter(items, 'b', 'busca da capa'), 'busca da capa', "another project's matter is not this one's");
  assert.equal(sameMatter(items, 'a', '  '), '');
});

test("a project's matters: the most open items first, archived items and items with none left out", () => {
  const items = [
    { project: 'a', matter: 'Busca', status: 'done', updated: '2026-12-01' },
    { project: 'a', matter: 'Concursos', status: 'todo', updated: '2026-12-02' },
    { project: 'a', matter: 'concursos', status: 'queued', updated: '2026-12-05' },
    { project: 'a', matter: 'Busca', status: 'in_progress', updated: '2026-12-03' },
    { project: 'a', matter: 'Velho', status: 'todo', archived: '2026-12-04' },
    { project: 'a', status: 'todo' },
    { project: 'b', matter: 'Outra', status: 'todo' },
  ];
  assert.deepEqual(projectMatters(items, 'a'), [
    { name: 'Concursos', open: 2, total: 2, last: '2026-12-05' },
    { name: 'Busca', open: 1, total: 2, last: '2026-12-03' },
  ]);
});

test("each project's code: its own in the settings, else its name's initials or first letters, never two alike", () => {
  // The projects of an installation, in the settings' order.
  const projects = Object.fromEntries([
    ['riffdex', 'Riffdex'], ['chiefmate', 'Chiefmate'], ['acervo', 'Acervo'], ['atlaspublico', 'Atlas Público'], ['atlas', 'ATLAS'],
    ['argos', 'ARGOS'], ['livro', 'Livros'], ['pessoal', 'Gabinete'], ['guitarra', 'Trastes'], ['riffroom', 'Riffroom'],
    ['passatempos', 'Letra Boa'], ['carreira', 'Carreira'], ['editais', 'Varal de Editais'], ['cartorios', 'Cartórios'],
  ].map(([id, name]) => [id, { name }]));
  assert.deepEqual(projectCodes(projects), {
    riffdex: 'RI', chiefmate: 'CH', acervo: 'AC', atlaspublico: 'AP', atlas: 'AT', argos: 'AR', livro: 'LI', pessoal: 'GA',
    guitarra: 'TR', riffroom: 'RF', passatempos: 'LB', carreira: 'CA', editais: 'VE', cartorios: 'CR',
  });
  // A code in the settings wins, and is taken first: the projects made from names step aside.
  const set = projectCodes({ ...projects, chiefmate: { name: 'Chiefmate', code: 'cm' }, cartorios: { name: 'Cartórios', code: 'CA' } });
  assert.equal(set.chiefmate, 'CM');
  assert.equal(set.cartorios, 'CA');
  assert.equal(set.carreira, 'CR', 'CA was set for another project');
  // Not a code: one letter, more than 4, a digit first, or one another project's settings already gave.
  const odd = projectCodes({ a: { name: 'Alfa', code: 'A' }, b: { name: 'Beta', code: 'TOOLONG' }, c: { name: 'Gama', code: '1G' }, d: { name: 'Delta', code: 'AL' }, e: { name: 'Eco', code: 'al' } });
  assert.deepEqual(odd, { a: 'AF', b: 'BE', c: 'GA', d: 'AL', e: 'EC' });
  assert.equal(new Set(Object.values(projectCodes(Object.fromEntries(Array.from({ length: 30 }, (_, n) => [`p${n}`, { name: 'Same' }]))))).size, 30, 'thirty projects of one name: thirty codes');
});

test('a task as written: 682, #682 or AP-682; its reference, the code and the number', () => {
  assert.deepEqual(parseItemRef('682'), { n: 682, code: null });
  assert.deepEqual(parseItemRef(' #682 '), { n: 682, code: null });
  assert.deepEqual(parseItemRef('ap-682'), { n: 682, code: 'AP' });
  assert.deepEqual(parseItemRef(682), { n: 682, code: null });
  for (const wrong of ['', 'AP682', 'A-682', 'AP-', '682a', 'AP-68 2']) assert.ok(Number.isNaN(parseItemRef(wrong).n), wrong);
  assert.equal(taskRef({ id: 682, project: 'x' }, { x: 'AP' }), 'AP-682');
  assert.equal(taskRef({ id: 682, project: 'y' }, { x: 'AP' }), '#682', 'no code: the number alone');
});

test("an item's matter: given, kept in the project's spelling, put on several at once, renamed, and taken out", () => {
  const n = next();
  const a = addItem({ project, title: `Capa ${n}`, matter: `Busca ${n}` });
  const b = addItem({ project, title: `Filtro ${n}`, matter: `  busca ${n} ` });
  assert.equal(a.matter, `Busca ${n}`);
  assert.equal(b.matter, `Busca ${n}`, 'one matter, one spelling');
  const c = addItem({ project, title: `Edital ${n}` });
  assert.equal(c.matter, undefined);
  const moved = setMatter([`#${c.id}`, `${code}-${a.id}`], `Concursos ${n}`);
  assert.deepEqual(moved.map(i => i.matter), [`Concursos ${n}`, `Concursos ${n}`]);
  // Joined: "Busca" into "Concursos", in that one's spelling.
  const renamed = renameMatter(project, `BUSCA ${n}`, `concursos ${n}`);
  assert.deepEqual(renamed.map(i => i.id), [b.id]);
  assert.equal(planItem(b.id).matter, `Concursos ${n}`);
  assert.equal(updateItem(b.id, { matter: '' }).matter, undefined, '"" takes it out');
  assert.throws(() => renameMatter(project, `Nada ${n}`, 'Outra'), /has no matter/);
  assert.throws(() => setMatter([], 'Outra'), /Which items/);
});

test("an item by its reference: the code must be its project's, so a wrong number doesn't change another's item", () => {
  const item = addItem({ project, title: `Referência ${next()}` });
  assert.equal(planItem(`${code}-${item.id}`).id, item.id);
  assert.equal(planItem(`${code.toLowerCase()}-${item.id}`).id, item.id);
  const other = code === 'ZZ' ? 'ZY' : 'ZZ';
  assert.throws(() => planItem(`${other}-${item.id}`), new RegExp(`is ${code}-${item.id}`));
  assert.throws(() => planItem('#99999999'), /not found/);
});

/** A run queued now, as createRun saves it: a task for the general crew's developer, unless told otherwise. */
function queued(more = {}) {
  const n = next();
  return saveRun({ id: `matters-${n}`, kind: 'task', project, title: `Task ${n}`, summary: `What task ${n} does.`, instruction: `Do task ${n}.`, origin: 'manager', status: 'queued', created: new Date().toISOString(), steps: [{ agent: 'dev', part: `Do task ${n}.`, status: 'pending' }], ...more });
}
const itemOf = run => planItems().find(i => i.run === run.id);
const save = (run, fields) => saveRun(Object.assign(readRun(run.id), fields));

test('a run queued without a board item gets one of its own, with its matter, that follows it', () => {
  const n = next();
  addItem({ project, title: `Antes ${n}`, matter: `Telas ${n}` });
  const run = queued({ matter: `telas ${n}`, level: 2, origin: 'app' });
  const item = itemOf(run);
  assert.ok(item, 'opened with the run');
  assert.equal(item.matter, `Telas ${n}`, "in the project's spelling");
  assert.deepEqual([item.title, item.description, item.status, item.agent, item.proposed_by, item.level, item.with_run, item.mirror],
    [run.title, run.summary, 'queued', 'dev', 'owner', 2, true, true]);
  // The quick model's title and summary arrive: the item takes them.
  save(run, { title: `Better title ${n}`, summary: `Better summary ${n}.` });
  assert.deepEqual([itemOf(run).title, itemOf(run).description], [`Better title ${n}`, `Better summary ${n}.`]);
  save(run, { status: 'running', started: new Date().toISOString() });
  assert.equal(itemOf(run).status, 'in_progress');
  // Saved from the app's form with only its matter changed (the form sends the title and description too): it still
  // takes the run's.
  updateItem(itemOf(run).id, { title: itemOf(run).title, description: itemOf(run).description, matter: `Outro ${n}` });
  save(run, { title: `Still the run's ${n}` });
  assert.deepEqual([itemOf(run).title, itemOf(run).matter], [`Still the run's ${n}`, `Outro ${n}`]);
  // Its title written by hand stays.
  updateItem(itemOf(run).id, { title: `Own title ${n}` });
  save(run, { title: `Another title ${n}` });
  assert.equal(itemOf(run).title, `Own title ${n}`);
  save(run, { status: 'done', ended: new Date().toISOString(), pullRequest: `https://github.com/you/site/pull/${n}` });
  assert.deepEqual([itemOf(run).status, itemOf(run).pr], ['waiting_owner', `https://github.com/you/site/pull/${n}`]);
  // Its work discarded: it was never the owner's to decide again, so it closes instead of coming back as a decision.
  save(run, { discarded: new Date().toISOString() });
  assert.equal(itemOf(run).status, 'discarded');
  assert.match(itemOf(run).discard_reason, /discarded/i);
  assert.equal(planItems().filter(i => i.run === run.id).length, 1, 'one item, saved many times');
});

test("a run canceled closes its own item; redone, the item opens again; failed, it waits to be done", () => {
  const run = queued();
  save(run, { status: 'canceled', ended: new Date().toISOString() });
  assert.equal(itemOf(run).status, 'discarded');
  assert.match(itemOf(run).discard_reason, /canceled/i);
  save(run, { status: 'queued', ended: null });
  assert.deepEqual([itemOf(run).status, itemOf(run).discarded_at, itemOf(run).discard_reason], ['queued', null, null]);
  save(run, { status: 'failed', ended: new Date().toISOString() });
  assert.equal(itemOf(run).status, 'todo');
});

test('no item of its own: a mission, the fix of a conflict, a run queued for an item, one already started', () => {
  const before = planItems().length;
  queued({ kind: 'mission', mission: 'weekly' });
  queued({ fixOf: 'matters-other' });
  queued({ status: 'running', started: new Date().toISOString() });
  const linked = addItem({ project, title: `Linked ${next()}` });
  const run = queued({ plan: linked.id, matter: 'Da execução' });
  assert.equal(planItems().length, before + 1, 'only the item added by hand');
  assert.equal(itemOf(run).id, linked.id);
  assert.equal(itemOf(run).matter, 'Da execução', 'the matter it was queued with goes to an item with none');
  // A request for the team lead gets one, with no agent: the lead plans who does what.
  const asked = queued({ kind: 'ask', steps: [{ agent: 'lead', part: 'Plan it.', status: 'pending' }] });
  assert.deepEqual([itemOf(asked).with_run, itemOf(asked).agent], [true, null]);
});

test("a proposal made during a run takes the matter of that run's item, unless given its own", () => {
  const n = next();
  const run = queued({ matter: `Origem ${n}` });
  const proposed = proposeItem({ project, title: `Ideia ${n}`, summary: 'Uma ideia.', by: 'dev', run: run.id });
  assert.equal(proposed.matter, `Origem ${n}`);
  const given = proposeItem({ project, title: `Outra ideia ${n}`, summary: 'Outra.', by: 'dev', run: run.id, matter: `Própria ${n}` });
  assert.equal(given.matter, `Própria ${n}`);
});

test("the manager's situation: each item by its reference and matter, and the open ones still with no matter", () => {
  const n = next();
  const item = addItem({ project, title: `Sem assunto ${n}`, priority: 'high' });
  const line = planningLine('Ana', loadConfig());
  assert.match(line, new RegExp(`${code}-${item.id} ${project}: Sem assunto ${n}`));
  assert.match(line, /open item\(s\) with no matter yet, such as/);
  setMatter([item.id], `Visual ${n}`);
  assert.match(planningLine('Ana', loadConfig()), new RegExp(`${code}-${item.id} ${project} › Visual ${n}: Sem assunto ${n}`));
});

// ---------- The project page's Matters panel (ui/matters.js) ----------

const ui = await import('../ui/matters.js');
const { refOf } = await import('../ui/needs.js');
// The app's t, enough for these words: {name} and {count:one|many}.
const tr = (text, v = {}) => text.replace(/\{(\w+)(?::([^|}]*)\|([^}]*))?\}/g, (_, k, one, many) => (one !== undefined ? (v[k] === 1 ? one : many) : String(v[k] ?? '')));
const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const item = (id, status, matter, more = {}) => ({ id, project: 'p', status, matter, updated: `2026-12-0${id % 9 + 1}T10:00:00Z`, title: `Task ${id}`, ...more });

test("a task's group: its card in Sua vez first, whatever its status; else by its status", () => {
  const yours = new Set([1, 2]);
  assert.equal(ui.groupOf(item(1, 'triaged'), yours), 'you');
  assert.equal(ui.groupOf(item(2, 'done'), yours), 'closed', 'a closed task is closed, even with a card left');
  // A proposal triaged with no card of the owner's is the manager's (level 1): among the ideas.
  assert.deepEqual(['in_progress', 'queued', 'triaged', 'waiting_owner', 'approved', 'todo', 'proposed', 'future', 'discarded'].map(s => ui.groupOf(item(9, s), yours)),
    ['running', 'queued', 'ideas', 'waiting', 'approved', 'todo', 'ideas', 'ideas', 'closed']);
  assert.deepEqual(ui.GROUPS.map(([k]) => k).filter(ui.showsStatus), ['you', 'ideas', 'closed'], 'the groups of several statuses');
});

test("a project's matters: one per name in any spelling, the most pressing first, the calm marked, the loose last", () => {
  const items = [
    item(1, 'todo', 'Capa'), item(2, 'in_progress', 'capa'), item(3, 'proposed', 'Ideias soltas'), item(4, 'done', 'Velho'),
    item(5, 'triaged', 'Busca'), item(6, 'todo'), item(9, 'triaged', 'Ideias soltas'), item(7, 'todo', 'Arquivado', { archived: '2026-12-01' }), item(8, 'todo', 'Outro', { project: 'q' }),
  ];
  const list = ui.matterList(items, 'p', new Set([5]));
  assert.deepEqual(list.map(m => [m.name, m.state, m.calm]), [
    ['Busca', 'you', false], ['Capa', 'running', false], ['Ideias soltas', 'ideas', true], ['Velho', 'closed', true], [null, 'todo', false],
  ]);
  assert.deepEqual(Object.fromEntries(Object.entries(list[1].groups).map(([k, v]) => [k, v.map(i => i.id)])), { todo: [1], running: [2] });
  assert.equal(list[1].last, items[1].updated, 'its latest update');
});

test('the Matters panel: busy matters as cards, the calm folded together, the loose tasks last by their reference', () => {
  const items = [item(1, 'todo', 'Capa <b>'), item(2, 'in_progress', 'Capa <b>'), item(3, 'proposed', 'Ideias'), item(4, 'todo')];
  const rows = [];
  const h = { t: tr, esc: escape, ref: i => `AP-${i.id}`, href: i => `#task/${i.id}`, row: (i, group) => (rows.push([i.id, group]), `<i>${i.id}</i>`), when: () => 'ontem', project: 'p', settled: 3 };
  assert.equal(ui.mattersHtml([], h), '', 'no task, no panel');
  const html = ui.mattersHtml(ui.matterList(items, 'p'), h);
  assert.match(html, /<h2>Matters<\/h2><span class="n">2<\/span>/, 'the matters named');
  assert.ok(html.includes('Capa &lt;b&gt;') && !html.includes('Capa <b>'), 'its name escaped');
  // A card each, that opens its page: its name, its state's mark, its parts as marks and its last activity.
  assert.match(html, /<a class="mcard" data-row data-state="running" href="#matter\/p\/Capa%20%3Cb%3E"><span class="top"><b>Capa &lt;b&gt;<\/b><span class="st run">/);
  assert.match(html, /<span class="mi run">.*1 running<\/span><span class="mi queue">.*1 to do<\/span><\/span><span class="foot">Last activity ontem<\/span>/);
  // A task with no matter: its row, by its reference, opening its page.
  assert.match(html, /<a class="row matter-task" data-row href="#task\/4"><span class="main"><span class="t"><span class="tid">AP-4<\/span>Task 4<\/span><span class="d"><i>4<\/i><\/span><\/span><span class="w">ontem<\/span><\/a>/);
  // The calm matter after the busy one, folded (a busy one is open on the list); the loose one last.
  const at = text => html.indexOf(text);
  assert.ok(at('Capa &lt;b&gt;') < at('Only ideas or quiet (1)') && at('Only ideas or quiet (1)') < at('No matter yet'));
  assert.match(html, /<details class="fold matters-calm" data-keep-open="matters-calm:p">/, 'folded while a matter is busy');
  assert.match(html, /The manager gives each task its matter/);
  // Each task's line is given its group, so it shows its status only in a group of several: on the cards, only the
  // loose tasks' rows.
  assert.deepEqual(rows, [[4, 'todo']]);
  assert.match(html, /Level 1 proposals are the manager&#39;s to decide \(3 in this project\)/, 'why the ideas can be many');
  // Only calm matters: their fold open.
  assert.match(ui.mattersHtml(ui.matterList([item(3, 'proposed', 'Ideias')], 'p'), h), /data-keep-open="matters-calm:p" open>/);
});

test("a matter's closed tasks fold apart, the latest 20 listed", () => {
  const items = Array.from({ length: 23 }, (_, n) => item(n + 1, n ? 'done' : 'todo', 'Muitas'));
  const h = { t: tr, esc: escape, ref: i => `#${i.id}`, row: () => '', when: () => 'hoje', project: 'p' };
  const [m] = ui.matterList(items, 'p');
  const html = ui.matterGroupsHtml(m, h);
  assert.match(html, /<details class="fold matter-group matter-closed" data-group="closed"[^>]*><summary>.*Completed and discarded, <span class="num">22<\/span><\/summary>/);
  assert.equal((html.match(/class="row matter-task"/g) ?? []).length, 21, 'the open one and 20 closed');
  assert.match(html, /And 2 more in Planning\./);
  assert.match(ui.mattersHtml([m], h), /<span class="mi queue">.*1 to do<\/span><\/span><span class="foot">Last activity hoje/, 'the parts count the open ones');
});

test("a matter's pull requests on GitHub: the open ones with what they wait for, the closed and replaced folded", () => {
  const h = { t: tr, esc: escape, ref: id => (id === 7 ? 'AP-7' : ''), reviewer: null, project: 'p', key: 'capa' };
  assert.equal(ui.matterSentHtml([], h), '', 'none, no section');
  const pr = (n, state, more = {}) => ({ url: `https://github.com/acme/site/pull/${n}`, number: n, title: `Capa ${n} <b>`, item: 7, run: `r${n}`, state, review: null, reviewers: [], accepted: null, replacedBy: null, at: null, ...more });
  const list = [
    pr(12, 'open'), pr(11, 'open', { review: 'changes_requested' }), pr(10, 'open', { reviewers: ['bia'], item: 8 }), pr(9, 'accepted', { accepted: { by: 'rui', how: 'comment' } }),
    pr(8, 'merged'), pr(7, 'closed'), pr(6, 'replaced', { replacedBy: { url: 'https://github.com/acme/site/pull/12', number: 12 } }), pr(5, 'replaced'),
  ];
  const html = ui.matterSentHtml(list, h);
  assert.match(html, /^<div class="sh">.*<h2>On GitHub<\/h2><span class="n">3<\/span><\/div>/, 'counts the open ones');
  assert.ok(html.includes('Capa 12 &lt;b&gt;') && !html.includes('<b>'), 'its title escaped');
  assert.match(html, /<a class="prn" href="https:\/\/github\.com\/acme\/site\/pull\/12" target="_blank" rel="noopener" aria-label="Open the pull request #12">#12<\/a> Capa 12 &lt;b&gt;/);
  // What each open one waits for: whoever reviews it (no one named: "the reviewer"; GitHub's, by login), or its review.
  assert.match(html, /<span class="tid">AP-7<\/span>Waiting for the reviewer</);
  assert.match(html, /<span class="tid">AP-7<\/span>Changes requested on GitHub</);
  assert.match(html, /<span class="d">Waiting for @bia</, 'a task with no reference: only the line');
  // The rest folded under the open ones, each with how it ended.
  const fold = html.indexOf('<details');
  assert.ok(fold > html.indexOf('#10<') && fold < html.indexOf('#9<'));
  assert.match(html, /<details class="fold matter-group matter-closed" data-group="sent" data-keep-open="matter-sent:p:capa"><summary>.*Closed and replaced, <span class="num">5<\/span><\/summary>/);
  assert.match(html, /Accepted by @rui, still outside GitHub&#39;s main</);
  assert.match(html, /In GitHub&#39;s main</);
  assert.match(html, /Closed without going in</);
  assert.match(html, /Replaced by #12</);
  assert.match(html, /Replaced by a newer pull request</);
  assert.deepEqual([...html.matchAll(/data-state="(\w+)"/g)].map(m => m[1]), ['open', 'open', 'open', 'accepted', 'merged', 'closed', 'replaced', 'replaced']);
  // The settings' name, when there is one, for every one of them.
  const named = ui.matterSentHtml(list, { ...h, reviewer: 'Rui' });
  assert.match(named, /Waiting for Rui</);
  assert.match(named, /Accepted by Rui, still/);
  assert.ok(!named.includes('Waiting for @bia'));
  // Only closed ones: no open list, its count 0.
  const closed = ui.matterSentHtml([pr(8, 'merged')], h);
  assert.match(closed, /<h2>On GitHub<\/h2><span class="n">0<\/span><\/div><details/);
});

test("Sua vez's card by its item's reference, with its project's code", () => {
  assert.equal(refOf({ kind: 'decision', item: 7, project: 'site' }, { site: 'MS' }), 'MS-7');
  assert.equal(refOf({ kind: 'decision', item: 7, project: 'other' }, { site: 'MS' }), '#7');
  assert.equal(refOf({ kind: 'merge', url: 'https://github.com/a/b/pull/34', item: 7, project: 'site' }, { site: 'MS' }), 'PR #34');
});
