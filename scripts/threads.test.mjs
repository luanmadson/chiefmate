// Tests of a matter's thread (src/matters.mjs, src/thread.mjs, src/manager.mjs, src/decisions.mjs, ui/matters.js): what
// the owner's message is about (its project, and its matter when written on the matter's page), kept with it in the
// manager's queue and written for the manager before its text, and inherited by the answer; every question of the
// manager's about a project tied to one of its tasks; the matter's history from the records, oldest first; and the
// matter's page as the app draws it. Everything is made up, in its own data folder: CHIEFMATE_DATA when given (run
// twice on the same one, they pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-threads-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const { aboutLine, aboutOf, answerAbout, projectCodes, sameAbout } = await import('../src/matters.mjs');
const { matterThread, THREAD_MAX } = await import('../src/thread.mjs');
const { chat, composeMessage, midAnswerMessage, removePending, sendToManager, agentSender } = await import('../src/manager.mjs');
const decisions = await import('../src/decisions.mjs');
const { addItem } = await import('../src/planning.mjs');
const { loadConfig } = await import('../src/config.mjs');
const ui = await import('../ui/matters.js');

after(() => {
  if (own) removeTestFolder(temp);
});

// The settings' first project (config/example.json's "my-site", or yours).
const config = loadConfig();
const project = Object.keys(config.projects)[0];
const code = projectCodes(config.projects)[project];
let count = Number(String(Date.now()).slice(-8));
const next = () => ++count;
const task = (fields = {}) => addItem({ project, title: `The cart ${next()}`, status: 'todo', ...fields }, { by: 'manager' });

test("what a message is about: a project of the settings, and its matter's name; anything else tags nothing", () => {
  const projects = { shop: { name: 'Shop' }, blog: { name: 'blog' } };
  assert.deepEqual(aboutOf({ project: 'shop', matter: '  Busca   da capa ' }, projects), { project: 'shop', matter: 'Busca da capa' });
  assert.deepEqual(aboutOf({ project: 'shop' }, projects), { project: 'shop' });
  assert.deepEqual(aboutOf({ project: 'shop', matter: '   ' }, projects), { project: 'shop' });
  for (const bad of [null, 'shop', ['shop'], {}, { project: 'nope', matter: 'X' }, { project: '__proto__' }, { matter: 'X' }]) assert.equal(aboutOf(bad, projects), null, JSON.stringify(bad));
  assert.equal(aboutOf({ project: 'shop', matter: 'x'.repeat(90) }, projects).matter.length, 60);
  // The manager's line, with the project's name when it has one of its own.
  assert.equal(aboutLine({ project: 'shop', matter: 'Busca da capa' }, projects), '[About the project Shop (shop), its matter "Busca da capa": written from that matter\'s page]');
  assert.equal(aboutLine({ project: 'blog' }, projects), '[About the project blog]');
  assert.equal(aboutLine(null, projects), '');
  // One matter in any spelling; the project alone is not the same as one of its matters.
  assert.ok(sameAbout({ project: 'shop', matter: 'Busca da capa' }, { project: 'shop', matter: 'busca da  CAPA' }));
  assert.ok(!sameAbout({ project: 'shop', matter: 'Busca' }, { project: 'shop' }));
  assert.ok(!sameAbout({ project: 'shop' }, { project: 'blog' }));
  assert.ok(sameAbout({ project: 'shop' }, { project: 'shop' }));
});

test("the manager's answer is about what all the owner's messages it answers share, else about nothing", () => {
  const capa = { project: 'shop', matter: 'Busca da capa' };
  assert.deepEqual(answerAbout([{ about: capa }, { about: { project: 'shop', matter: 'busca da capa' } }]), capa);
  assert.deepEqual(answerAbout([{ about: { project: 'shop' } }]), { project: 'shop' });
  assert.equal(answerAbout([{ about: capa }, { text: 'and this' }]), null, 'one without: the answer is general');
  assert.equal(answerAbout([{ about: capa }, { about: { project: 'shop', matter: 'Outro' } }]), null);
  assert.equal(answerAbout([]), null);
});

test("the owner's message keeps what it is about in the queue, and the manager reads it before the text", () => {
  chat.responding = true; // it answers something else: the message waits in the queue
  try {
    const sent = sendToManager('Can the cover search wait a week?', { about: { project, matter: 'Busca da capa' } });
    assert.deepEqual(sent.about, { project, matter: 'Busca da capa' });
    const line = aboutLine(sent.about, config.projects);
    assert.ok(line.includes('"Busca da capa"'), line);
    assert.ok(composeMessage('Sam', [sent]).includes(`${line}\nCan the cover search wait a week?`));
    assert.ok(midAnswerMessage('Sam', [sent]).includes(`${line}\nCan the cover search wait a week?`));
    removePending(sent.id);
    // An unknown project tags nothing, and the message still goes.
    const loose = sendToManager('And this?', { about: { project: 'no-such-project', matter: 'X' } });
    assert.equal(loose.about, undefined);
    assert.ok(!composeMessage('Sam', [loose]).includes('[About'));
    removePending(loose.id);
    // An agent's message carries none, whatever it sends.
    const agent = sendToManager('Done with the cart.', { sender: agentSender({ run: 'r-1', step: 1, agent: 'generalist' }), about: { project, matter: 'Busca da capa' } });
    assert.equal(agent.about, undefined);
    removePending(agent.id);
  } finally {
    chat.responding = false;
  }
});

test("a question about a project is about one of its tasks: by its number or reference, its run or its pull request", () => {
  const item = task({ matter: 'Busca da capa' });
  assert.throws(() => decisions.addQuestion({ question: 'Ship the cart now?', project }, config), /about one of its tasks: give --plan/);
  const q = decisions.addQuestion({ question: 'Ship the cart now?', project, plan: code ? `${code}-${item.id}` : `#${item.id}` }, config);
  assert.equal(q.link.plan, item.id);
  assert.equal(q.project, project);
  // With no project given, the task's.
  assert.equal(decisions.addQuestion({ question: 'And the cover?', plan: item.id }, config).project, project);
  // A task of another project is refused: the owner would find the question in a matter that is not its project's.
  const other = addItem({ project: 'elsewhere-x', title: `Other ${next()}`, status: 'todo' }, { by: 'manager' });
  assert.throws(() => decisions.addQuestion({ question: 'Ship it?', project, plan: other.id }, config), /is of the project elsewhere-x/);
  // A question with no project needs no task.
  assert.equal(decisions.addQuestion({ question: 'Which day suits you?' }, config).link, undefined);
  // Chiefmate's own questions say what they are about.
  assert.ok(decisions.addQuestion({ question: 'May the agent in charge publish the post?', options: 'Authorize|Wait|Refuse', project, request: 7 }, config));
});

test('an open question gets its task with "ask-owner edit --plan": the card stays as it was', () => {
  const item = task({ matter: 'Busca da capa' });
  const q = decisions.addQuestion({ question: 'Which day suits you?' }, config);
  const { question: e, changed } = decisions.editQuestion(q.id, { plan: item.id }, config);
  assert.deepEqual(changed, ['project', 'task'], 'the project it takes from its task is on record');
  assert.equal(e.link.plan, item.id);
  assert.equal(e.project, project, "the task's project");
  assert.equal(e.rev, q.rev, 'a click on the card as it was is still good');
  assert.equal(e.link.was.plan, 'todo');
  // Changing its words too: the card changes.
  assert.equal(decisions.editQuestion(q.id, { question: 'Which day, then?' }, config).question.rev, q.rev + 1);
  assert.throws(() => decisions.editQuestion(q.id, { plan: 999999 }, config), /not found/);
});

test("a matter's thread: its messages and what happened to its tasks, oldest first, from the records", () => {
  const at = minutes => new Date(Date.UTC(2026, 11, 8, 12, minutes)).toISOString();
  const items = [
    { id: 1, project: 'shop', matter: 'Busca da capa', title: 'Cover search', status: 'done', created: at(0), approved_at: at(2), decided_by: 'owner', run: 'r1', pr: 'https://github.com/o/r/pull/1', updated: at(30) },
    { id: 2, project: 'shop', matter: 'busca da capa', title: 'Cover cache', status: 'discarded', created: at(1), proposed_by: 'designer', discarded_at: at(40), discard_reason: 'Not needed.', decided_by: 'owner', updated: at(40) },
    { id: 3, project: 'shop', matter: 'Outro', title: 'Elsewhere', status: 'todo', created: at(3), updated: at(3) },
    { id: 4, project: 'blog', matter: 'Busca da capa', title: 'Another project', status: 'todo', created: at(3), updated: at(3) },
  ];
  const runs = [{ id: 'r1', title: 'Cover search', status: 'done', started: at(5), ended: at(20), merged: { at: at(25), by: 'manager' }, pullRequest: items[0].pr, steps: [{ agent: 'designer' }] }];
  const about = { project: 'shop', matter: 'Busca da capa' };
  const conversation = [
    { id: 'm1', who: 'you', text: 'Start the cover search.', at: at(4), about },
    { id: 'm2', who: 'manager', text: 'On it.', at: at(6), about, model: 'claude-opus-5-5' },
    { id: 'm3', who: 'you', text: 'Something else.', at: at(7) },
    { id: 'm4', who: 'system', text: 'A line of Chiefmate.', at: at(8), about },
  ];
  const pending = [{ id: 'p1', text: 'And the cache?', at: at(50), about }, { id: 'p2', text: 'News', at: at(50), from: 'chiefmate', about }];
  const questions = [
    { id: 7, question: 'Ship it?', at: at(21), status: 'answered', answer: 'Yes', note: 'Today', answered_at: at(24), link: { run: 'r1' } },
    { id: 8, question: 'Keep the cache?', at: at(35), status: 'closed', closed: { at: at(41), by: 'chiefmate', reason: 'Item #2 of the board was discarded.' }, link: { plan: 2 } },
    { id: 9, question: 'Other?', at: at(36), status: 'open', link: { plan: 3 } },
  ];
  const thread = matterThread({ project: 'shop', matter: 'BUSCA da Capa' }, { items, runs, conversation, pending, questions });
  assert.equal(thread.name, 'Busca da capa', "the board's spelling");
  assert.deepEqual(thread.events.map(e => [e.kind, e.at.slice(11, 16)]), [
    ['opened', '12:00'], ['opened', '12:01'], ['approved', '12:02'], ['message', '12:04'], ['started', '12:05'], ['message', '12:06'],
    ['ended', '12:20'], ['asked', '12:21'], ['answered', '12:24'], ['merged', '12:25'], ['asked', '12:35'], ['discarded', '12:40'], ['closed', '12:41'], ['message', '12:50'],
  ]);
  const of = kind => thread.events.filter(e => e.kind === kind);
  assert.deepEqual(of('opened').map(e => e.by), [null, 'designer']);
  assert.deepEqual(of('approved')[0], { at: at(2), kind: 'approved', item: { id: 1, title: 'Cover search' }, by: 'owner' });
  assert.deepEqual(of('started')[0].agent, 'designer');
  assert.deepEqual([of('ended')[0].status, of('merged')[0].by], ['done', 'manager']);
  assert.deepEqual(of('answered')[0], { at: at(24), kind: 'answered', item: { id: 1, title: 'Cover search' }, question: { id: 7, text: 'Ship it?' }, answer: 'Yes', note: 'Today' });
  assert.equal(of('discarded')[0].reason, 'Not needed.');
  assert.deepEqual(of('message').map(e => [e.who, e.text, !!e.queued]), [['you', 'Start the cover search.', false], ['manager', 'On it.', false], ['you', 'And the cache?', true]]);
  assert.equal(of('message')[1].model, 'claude-opus-5-5');
  // An unknown matter: nothing, with its name as asked.
  assert.deepEqual(matterThread({ project: 'shop', matter: 'Nada' }, { items, runs, conversation, questions }), { project: 'shop', name: 'Nada', events: [] });
  // At most the latest THREAD_MAX.
  const many = Array.from({ length: THREAD_MAX + 5 }, (_, n) => ({ id: `x${n}`, who: 'you', text: `${n}`, at: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(), about }));
  const cut = matterThread(about, { conversation: many }).events;
  assert.equal(cut.length, THREAD_MAX);
  assert.equal(cut[0].text, '5');
  // A message the manager is taking, in the queue and in the conversation at once, shows once (the conversation's);
  // a date with an offset is in its place in time (13:06 UTC, after 12:05).
  const taking = { id: 'a', text: 'One', at: '2026-12-08T12:05:00.000Z', about };
  const once = matterThread(about, { conversation: [{ ...taking, who: 'you' }], pending: [taking, { id: 'b', text: 'Later', at: '2026-12-08T10:06:00-03:00', about }] }).events;
  assert.deepEqual(once.map(e => [e.text, !!e.queued]), [['One', false], ['Later', true]]);
});

test("a matter's page address: its project and its name, any character", () => {
  const hash = ui.matterHash('shop', 'Busca / capa #2 & 50%');
  assert.equal(hash, '#matter/shop/Busca%20%2F%20capa%20%232%20%26%2050%25');
  assert.deepEqual(ui.matterOfHash(hash), { project: 'shop', matter: 'Busca / capa #2 & 50%' });
  for (const bad of ['#matter/shop', '#matter/shop/', '#matter//x', '#project/shop', '#matter/shop/%', '#matter/shop/%20%20']) assert.equal(ui.matterOfHash(bad), null, bad);
  assert.equal(ui.matterKey('Busca da Capa'), ui.matterKey(' busca  da capa'));
});

test("the thread on the page: by day, the tasks opened together on one line, each event in words with its task's reference", () => {
  const tr = (text, values = {}) => text.replace(/\{(\w+):([^|{}]*)\|([^{}]*)\}/g, (m, k, one, other) => (k in values ? (values[k] === 1 ? one : other) : m))
    .replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const now = Date.UTC(2026, 11, 8, 15, 0);
  const at = (day, minutes) => new Date(Date.UTC(2026, 11, day, 12, minutes)).toISOString();
  const h = {
    t: tr, esc, locale: 'en-US', now, ref: i => `SH-${i.id}`, agent: id => ({ designer: 'Bia' })[id] ?? id, manager: 'Manager',
    time: iso => iso.slice(11, 16), body: e => `<p>${esc(e.text)}</p>`,
  };
  const item = (id, title) => ({ id, title });
  const events = [
    { at: at(7, 0), kind: 'opened', item: item(1, 'Cover <search>'), by: 'manager' },
    { at: at(7, 10), kind: 'opened', item: item(2, 'Cover cache'), by: 'manager' },
    { at: at(7, 50), kind: 'opened', item: item(3, 'Later one'), by: 'manager' },
    { at: at(8, 1), kind: 'opened', item: item(4, 'Idea'), by: 'designer' },
    { at: at(8, 2), kind: 'started', item: item(1, 'Cover <search>'), run: { id: 'r1' }, agent: 'designer' },
    { at: at(8, 3), kind: 'message', who: 'you', text: 'Go <on>', id: 'm1' },
    { at: at(8, 4), kind: 'answered', item: item(1, 'x'), question: { id: 7, text: 'Ship it?' }, answer: 'Yes "now"', note: 'Today' },
    { at: at(8, 5), kind: 'closed', item: item(2, 'x'), question: { id: 8, text: 'Keep?' }, reason: 'It was discarded.', by: 'chiefmate' },
  ];
  const lines = ui.threadLines(events);
  assert.deepEqual(lines.map(l => [l.kind, l.items?.map(i => i.id)]), [['opened', [1, 2]], ['opened', [3]], ['opened', [4]], ['started', [1]], ['message', undefined], ['answered', [1]], ['closed', [2]]]);
  const html = ui.threadHtml(events, h);
  const days = [...html.matchAll(/<p class="day">([^<]*)<\/p>/g)].map(m => m[1]);
  assert.deepEqual(days, ['Yesterday', 'Today']);
  assert.ok(html.includes('<b>The manager</b> opened 2 tasks'), html);
  assert.ok(html.includes('<li><span class="tid">SH-1</span> Cover &lt;search&gt;</li>'), 'escaped, by its reference');
  assert.ok(html.includes('<b>The manager</b> opened <span class="tid">SH-3</span> Later one'), 'more than 30 minutes later: its own line');
  assert.ok(html.includes('<b>Bia</b> proposed <span class="tid">SH-4</span> Idea'), "an agent's task is its proposal");
  assert.ok(html.includes('<b>Bia</b> started <span class="tid">SH-1</span>'));
  assert.ok(html.includes('<div class="ev me thread-msg"><div><div class="by"><b>You</b><span class="tm">12:03</span></div><div class="msg-body"><p>Go &lt;on&gt;</p></div></div></div>'));
  // Each event a quiet line with its icon, in its color: an answer of yours amber.
  assert.match(html, /<div class="ev sys thread-event" data-kind="answered"><span class="si youc">/);
  // With the task pages, each task's reference opens its page.
  assert.ok(ui.threadHtml(events, { ...h, href: i => `#task/${i.id}` }).includes('<a class="tid" href="#task/3">SH-3</a> Later one'));
  assert.ok(html.includes('<b>You</b> answered &quot;Yes &quot;now&quot;&quot;'), html);
  assert.ok(html.includes('<span class="thread-note">Today</span>'));
  assert.ok(html.includes('The question closed by itself') && html.includes('It was discarded.'));
  assert.ok(ui.threadHtml([], h).includes('thread-empty'));
});
