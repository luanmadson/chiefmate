// "Work now" with an agent the owner chooses: the list, the agent card's button and the question before ending another
// agent's session (ui/workwith.js), and the app's own flow around /api/work-now (ui/app.js workNow, workWith), run with a
// stand-in for Chiefmate. Made-up agents.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { callableAgent, callableOf, cardActionHtml, pickArrowHtml, pickHint, pickListHtml, pickWho, switchTexts, taskOf } from '../ui/workwith.js';

const readUi = file => readFileSync(new URL(`../ui/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const app = readUi('app.js');
const html = readUi('index.html');
const pt = JSON.parse(readUi('locales/pt-BR.json'));
const t = (key, values = {}) => (pt[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => values[name]);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const chip = a => `<i data-face="${a.member}"></i>`;

// The shop's crew as the state lists it (src/worknow.mjs callableAgents): the agent in charge first.
const crew = () => [
  { key: 'generalist', member: 'generalist', name: 'Rui (Developer)', role: 'General agent', specialty: 'Takes any task of a project: fixes, adjustments, research and tidying up, always with a test.', inCharge: true, lead: false, tasks: [], session: null },
  { key: 'designer', member: 'designer', name: 'Marina (Designer)', role: 'Design and experience', specialty: 'Pages and navigation', inCharge: false, tasks: [{ run: 'r-1', title: 'Checkout shipping', state: 'working', talk: true }], session: null },
  { key: 'writer@shop', member: 'writer', name: 'Davi (Writer)', role: 'Stories and research', specialty: null, inCharge: false, tasks: [], session: 'shop-work' },
  { key: 'curator', member: 'curator', name: 'Lia (Curator)', role: 'Archive and data', specialty: 'Catalog', inCharge: false, tasks: [{ run: 'r-2', title: 'On Codex', state: 'working', talk: false }], session: null },
];

test('the list marks the agent in charge, the one at work on a task and the one whose session is open', () => {
  const list = crew();
  const out = pickListHtml(list, { t, esc, chip, noClone: ' disabled title="no clone"' });
  const rows = out.split('</button>').filter(x => x.includes('data-pick-agent'));
  assert.equal(rows.length, 4);
  assert.match(rows[0], /data-pick-agent="generalist"[^>]*data-mark="charge"/);
  assert.match(rows[0], /Padrão/);
  assert.match(rows[0], /Responsável por este projeto · Tarefas gerais/);
  assert.match(rows[1], /data-mark="task"/);
  assert.match(rows[1], /Trabalhando em &quot;Checkout shipping&quot;: abre a conversa dessa tarefa/);
  assert.match(rows[2], /data-pick-agent="writer@shop"[^>]*data-mark="open"/);
  assert.match(rows[2], /Sua sessão com Davi está aberta: volta para ela/);
  // a task on Codex has no conversation to open: a plain row, which needs the clone
  assert.doesNotMatch(rows[3], /data-mark/);
  // no clone of the owner's: only the rows that would open a new session are off
  assert.match(rows[0], / disabled title="no clone"/);
  assert.match(rows[3], / disabled title="no clone"/);
  assert.doesNotMatch(rows[1], /disabled/);
  assert.doesNotMatch(rows[2], /disabled/);
  // each portrait comes from the app
  assert.match(out, /data-face="designer"/);
});

test('who an agent is: a short specialty, else its title; what choosing it does', () => {
  const [charge, designer, writer, curator] = crew();
  assert.equal(pickWho(charge, { t }), 'Responsável por este projeto · Tarefas gerais');
  assert.equal(pickWho(designer, { t }), 'Pages and navigation');
  assert.equal(pickWho(writer, { t }), 'Pauta e matérias');
  assert.equal(pickWho({ ...charge, lead: true }, { t }).split(' · ')[0], 'Chefe da equipe, responsável por este projeto');
  assert.equal(taskOf(curator), null);
  assert.equal(pickHint({ ...designer, tasks: [...designer.tasks, { run: 'r-3', title: 'Photos', talk: true }] }, { t }), 'Trabalhando em "Checkout shipping" e mais 1: você escolhe a tarefa e conversa nela');
  assert.equal(pickHint(curator, { t }), 'Trabalha com você no seu clone, com a própria memória e as próprias instruções aqui');
});

test("the project page's Work now has its arrow only when there is someone besides the agent in charge", () => {
  assert.equal(pickArrowHtml(crew().slice(0, 1), { t, esc }), '');
  const button = pickArrowHtml(crew(), { t, esc });
  assert.match(button, /data-work-pick/);
  // the names are the others', by first name, in its label
  assert.match(button, /aria-label="Trabalhar agora com outro agente: Marina, Davi, Lia"/);
  const many = [...crew(), { key: 'x', member: 'x', name: 'Caio', inCharge: false }];
  assert.match(pickArrowHtml(many, { t, esc }), /: Marina, Davi, Lia e mais 1"/);
});

test("the agent card's button: Talk with on a task, back to its session, else Work now with it", () => {
  const [charge, designer, writer, curator] = crew();
  assert.match(cardActionHtml(designer, 'shop', { t, esc }), /data-work-member="designer" data-work-project="shop"[^>]*>Conversar com Marina</);
  assert.match(cardActionHtml(writer, 'shop', { t, esc }), /data-work-member="writer@shop"[^>]*>Voltar à sessão com Davi</);
  assert.match(cardActionHtml(curator, 'shop', { t, esc }), />Trabalhar agora com Lia</);
  // no clone of the owner's: off, with the reason; a task's conversation is not
  assert.match(cardActionHtml(charge, 'shop', { t, esc, noClone: ' disabled title="no clone"' }), / disabled title="no clone">Trabalhar agora com Rui</);
  assert.doesNotMatch(cardActionHtml(designer, 'shop', { t, esc, noClone: ' disabled' }), /disabled/);
  // never the manager, nor an agent the state does not list as callable there (inactive, of another project)
  assert.equal(cardActionHtml({ ...charge, member: 'manager' }, 'shop', { t, esc }), '');
  assert.equal(cardActionHtml(null, 'shop', { t, esc }), '');
  const state = { charge: { shop: { work: { agents: crew() } } } };
  assert.equal(callableAgent(callableOf(state, 'shop'), 'writer@shop').member, 'writer');
  assert.equal(callableAgent(callableOf(state, 'shop'), 'curator').key, 'curator');
  assert.equal(callableAgent(callableOf(state, 'blog'), 'curator'), null);
});

test('the question before ending another agent\'s session says what ends, what is kept and the way back', () => {
  const said = switchTexts({ id: 'shop-work', member: 'writer', memberName: 'Davi (Writer)', to: 'curator', toName: 'Lia (Curator)' }, { t });
  assert.equal(said.title, 'Sua sessão com Davi está aberta');
  assert.match(said.text, /A de Davi termina e o resumo fica guardado; Lia começa a partir dele\./);
  assert.match(said.text, /sem commit continua na pasta/);
  assert.equal(said.back, 'Voltar para Davi');
  assert.equal(said.yes, 'Encerrar a de Davi e abrir com Lia');
  // its dialog: Cancel, the way back with no confirmation, and the switch
  assert.match(html, /<dialog id="switch-dialog" class="confirm">[^]*value="" class="button secondary"[^]*value="back"[^]*id="switch-back"[^]*value="switch" class="button" id="switch-yes"/);
  assert.match(html, /<dialog id="pick-dialog"[^]*id="pick-dialog-list"/);
});

// The app's workNow and workWith (ui/app.js), with a stand-in for Chiefmate and the dialogs answered as asked.
function workUi({ answers = [], switchAnswer = '', sessions = [] } = {}) {
  const calls = [];
  const toasts = [];
  const location = { hash: '#project/shop' };
  const dialog = () => ({
    listeners: {},
    returnValue: '',
    addEventListener(type, callback) { this.listeners[type] = callback; },
    showModal() { setTimeout(() => { this.returnValue = switchAnswer; this.listeners.close?.(); }, 0); },
  });
  const nodes = { 'switch-dialog': dialog(), 'switch-title': {}, 'switch-text': {}, 'switch-back': {}, 'switch-yes': {} };
  const state = { charge: { shop: { work: { agents: crew() } } }, projects: [{ id: 'shop', clone: true }] };
  const slice = app.slice(app.indexOf('/**\n * "Work now": opens'), app.indexOf('/** "Work now" with several tasks going on'));
  const context = {
    $: selector => nodes[selector.slice(1)], state, location, t, esc, setTimeout, clearTimeout, Promise, Error,
    assistant: () => state.ui?.assistant_view === true,
    toast: text => toasts.push(text), refresh: async () => {}, api: async (route, body) => {
      calls.push([route, { ...body }]);
      const next = answers.shift();
      if (next instanceof Error) throw next;
      return next ?? {};
    },
    allSessions: () => sessions, sessionHash: x => `#project/shop/live/${x.id}`, projectHash: (id, tab) => `#project/${id}/${tab}`,
    chooseTask: async () => '', workChoice: async () => '', openAgentPanel: () => {}, agentName: id => id,
    callableOf, callableAgent, switchTexts, pickListHtml, face: () => '', noCloneAttr: () => '', projectPage: { data: null },
  };
  runInNewContext(`${slice}\nthis.workNow = workNow; this.workWith = workWith;`, context);
  return { context, calls, toasts, location, button: { disabled: false } };
}

test('choosing another agent with a session open: going back ends nothing and shows that session', async () => {
  const ui = workUi({ answers: [{ switch: { id: 'shop-work', member: 'writer', memberName: 'Davi (Writer)', to: 'curator', toName: 'Lia (Curator)' } }], switchAnswer: 'back', sessions: [{ id: 'shop-work', project: 'shop' }] });
  await ui.context.workWith('shop', 'curator', ui.button);
  assert.deepEqual(ui.calls.map(([, b]) => b), [{ project: 'shop', tool: 'claude', member: 'curator' }]);
  assert.equal(ui.location.hash, '#project/shop/live/shop-work');
  assert.equal(ui.button.disabled, false);
});

test('choosing another agent with a session open: the switch ends it and opens the new one', async () => {
  const ui = workUi({
    answers: [{ switch: { id: 'shop-work', member: 'writer', memberName: 'Davi (Writer)', to: 'curator', toName: 'Lia (Curator)' } }, { id: 'shop-work-2', project: 'shop', status: 'open', member: 'curator', memberName: 'Lia (Curator)', replaced: 'shop-work' }],
    switchAnswer: 'switch',
  });
  await ui.context.workWith('shop', 'curator', ui.button);
  assert.deepEqual(ui.calls.map(([, b]) => b), [{ project: 'shop', tool: 'claude', member: 'curator' }, { project: 'shop', tool: 'claude', member: 'curator', switch: true }]);
  assert.equal(ui.location.hash, '#project/shop/live/shop-work-2');
  assert.match(ui.toasts[0], /^Encerrando a sessão de Davi/);
  assert.match(ui.toasts.at(-1), /^A outra sessão terminou com o resumo; Lia lê o projeto/);
});

test('cancel leaves everything as it was; an agent whose session is open is shown with no request', async () => {
  const ui = workUi({ answers: [{ switch: { id: 'shop-work', member: 'writer', memberName: 'Davi', to: 'curator', toName: 'Lia' } }], switchAnswer: '' });
  await ui.context.workWith('shop', 'curator', ui.button);
  assert.equal(ui.calls.length, 1);
  assert.equal(ui.location.hash, '#project/shop');
  const back = workUi({ sessions: [{ id: 'shop-work', project: 'shop' }] });
  await back.context.workWith('shop', 'writer@shop', back.button);
  assert.equal(back.calls.length, 0);
  assert.equal(back.location.hash, '#project/shop/live/shop-work');
});

test('a new session says whose it is; a failure never leaves the button frozen', async () => {
  const ui = workUi({ answers: [{ id: 's-3', project: 'shop', status: 'open', member: 'curator', memberName: 'Lia (Curator)' }] });
  await ui.context.workWith('shop', 'curator', ui.button);
  assert.equal(ui.toasts.at(-1), 'Sessão aberta com Lia: lê o projeto e responde em instantes.');
  const failing = workUi({ answers: [new Error('Unknown agent')] });
  await failing.context.workWith('shop', 'curator', failing.button);
  assert.equal(failing.toasts.at(-1), 'Unknown agent');
  assert.equal(failing.button.disabled, false);
});

test('the single assistant opens work with the chosen tool and subject, without naming a person', async () => {
  const ui = workUi({ answers: [{ id: 'work', project: 'shop', status: 'open', memberName: 'Former name' }] });
  ui.context.state.ui = { assistant_view: true };
  await ui.context.workNow('shop', 'codex', ui.button, { separate: true, subject: 'Check inventory' });
  assert.deepEqual(ui.calls[0], ['/api/work-now', { project: 'shop', tool: 'codex', separate: true, subject: 'Check inventory' }]);
  assert.equal(ui.toasts.at(-1), 'O Chiefmate está abrindo o projeto.');
  assert.equal(ui.location.hash, '#project/shop/live/work');
  assert.equal(ui.button.disabled, false);
});

test('every new text has its Brazilian Portuguese', () => {
  const keys = [...readUi('workwith.js').matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)].map(m => m[1].replace(/\\'/g, "'"));
  const missing = keys.filter(k => !(k in pt));
  assert.deepEqual(missing, []);
});
