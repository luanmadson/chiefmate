// Energy saving in the app (ui/energy.js): its drawing in each state and its controls, with a stand-in for the server.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { energyChip, energyControls, energyMode, energyNextHtml, energyNoticeHtml, energyNowHtml, hoursOf, reasonsOf, restartLook, turnedOnText, whenText } from '../ui/energy.js';

const readUi = file => readFileSync(new URL(`../ui/${file}`, import.meta.url), 'utf8');
const html = readUi('index.html');
const app = readUi('app.js');
const pt = JSON.parse(readUi('locales/pt-BR.json'));
const t = (key, values = {}) => {
  assert.ok(key in pt, `no Portuguese for "${key}"`);
  return pt[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const two = n => String(n).padStart(2, '0');
const clockTime = iso => `${two(new Date(iso).getHours())}:${two(new Date(iso).getMinutes())}`;
const NOW = new Date(2026, 2, 10, 22, 30).getTime(); // a fixed evening, in this computer's time zone
const at = (day, hour, minute = 0) => new Date(2026, 2, day, hour, minute).toISOString();
const ui = { t, esc, clockTime, shortDate: iso => `(${clockTime(iso)})`, now: NOW };

const state = (changes = {}) => ({
  enabled: true, hours: '', restart: { on: true, possible: true, why: null }, problems: [],
  now: { action: 'wait', blockers: [{ id: 'run', text: 'A equipe está trabalhando.' }], next: null, napAt: null, wakeAt: null, willRestart: false, restartWhy: null },
  countdownUntil: null, holding: false, last: null, changes: [], ...changes,
});
const off = () => state({ enabled: false, now: { action: 'wait', blockers: [{ id: 'off', text: 'A economia de energia está desligada.' }], next: null, napAt: null, wakeAt: null } });
const planned = () => state({
  now: { action: 'wait', blockers: [{ id: 'quiet', text: 'O último trabalho terminou há menos de 10 minutos.' }], next: { at: at(11, 6), what: 'a missão Leitura da manhã' }, napAt: at(10, 23, 10), wakeAt: at(11, 5, 55), willRestart: true, restartWhy: null },
});
const PROBLEM = { id: 'wake_timers', text: 'O Windows não deixa alarmes acordarem o computador.', fix: 'Abra as Opções de Energia.' };

// ---------- The drawing ----------

test('energy saving: no state, an older server and odd states never throw and show no button', () => {
  for (const e of [undefined, null, 'x', {}, { enabled: true }, { enabled: true, now: null, problems: null }, { holding: true }]) {
    for (const draw of [energyNowHtml, energyNextHtml, energyNoticeHtml, energyChip]) draw(e, ui);
    reasonsOf(e);
    restartLook(e, ui);
    turnedOnText(e, ui);
  }
  assert.equal(energyMode(undefined), 'none');
  assert.match(energyNowHtml(null, ui), /Sem conexão/);
  assert.equal(energyNextHtml(null, ui), '');
  assert.equal(whenText(null, ui), '—');
  assert.equal(whenText('not a date', ui), '—');
});

test('energy saving: off, then on and waiting, the first reason shown and the others folded', () => {
  assert.match(energyNowHtml(off(), ui), /Desligada: o PC fica acordado/);
  assert.equal(energyChip(off(), ui).long, '');
  assert.equal(energyChip(off(), ui).name, 'Economia de energia: desligada');
  // a computer that does not allow it is told before turning it on
  assert.match(energyNowHtml({ ...off(), problems: [PROBLEM] }, ui), /Mesmo se você ligar[^]*Como resolver: Abra as Opções/);

  const one = energyNowHtml(state(), ui);
  assert.match(one, /Ligada, esperando: A equipe está trabalhando\./);
  assert.doesNotMatch(one, /<details/);
  const blockers = [{ id: 'run', text: 'A equipe está trabalhando.' }, { id: 'input', text: 'Alguém usou o teclado.' }, { id: 'battery', text: 'Na <bateria>.' }];
  const several = energyNowHtml(state({ now: { ...state().now, blockers } }), ui);
  assert.match(several, /esperando: A equipe[^]*<details class="energy-more" data-keep-open="energy-reasons"><summary>Mais 2 motivos<\/summary><ul><li>Alguém usou o teclado\.<\/li><li>Na &lt;bateria&gt;\.<\/li>/);
  assert.match(energyNowHtml(state({ now: { ...state().now, blockers: blockers.slice(0, 2) } }), ui), /<summary>Mais 1 motivo</);
  assert.equal(energyChip(state(), ui).long, 'ligada, esperando');
  const next = energyNextHtml(state(), ui);
  assert.match(next, /Próxima soneca<\/dt><dd>Ainda sem horário/);
  assert.match(next, /Próximo despertar<\/dt><dd>Ainda sem horário/);
});

test('energy saving: the next nap and wake, with what it wakes for, and the last nap', () => {
  const e = planned();
  const next = energyNextHtml(e, ui);
  assert.match(next, /Próxima soneca<\/dt><dd>A partir de hoje às 23:10/);
  assert.match(next, /Próximo despertar<\/dt><dd>amanhã às 05:55<span>para: a missão Leitura da manhã \(06:00\) · depois reinicia o Windows/);
  const chip = energyChip(e, ui);
  assert.deepEqual([chip.long, chip.short], ['dorme após 23:10', '23:10']);
  assert.match(chip.name, /^Economia de energia: ligada, dorme após 23:10\. O último trabalho/);

  const ended = energyNextHtml({ ...e, hours: '23:00-5:00', now: { ...e.now, wakeAt: at(11, 5), willRestart: false, restartWhy: 'O computador já reiniciou nesta noite.' } }, ui);
  assert.match(ended, /amanhã às 05:00<span>fim do horário que você escolheu · sem reinício: O computador já reiniciou/);
  assert.match(energyNextHtml({ ...e, now: { ...e.now, next: null, wakeAt: at(11, 11, 10) } }, ui), /nunca dorme mais de 12 horas/);
  // the work that keeps it awake is told too
  assert.match(energyNextHtml(state({ now: { ...state().now, next: { at: at(10, 23), what: 'uma <b>execução</b>' } } }), ui), /próximo trabalho: uma &lt;b&gt;execução&lt;\/b&gt;, hoje às 23:00/);

  const last = energyNextHtml({ ...off(), last: { sleptAt: at(10, 1), wokeAt: at(10, 5, 55), by: 'alarm', restarted: true } }, ui);
  assert.match(last, /Última soneca<\/dt><dd>hoje às 01:00 até 05:55<span>acordou pelo despertador · depois reiniciou o Windows/);
  assert.doesNotMatch(last, /Próxima soneca/);
  assert.match(energyNextHtml({ ...off(), last: { sleptAt: at(10, 1), wokeAt: at(10, 2), by: 'other' } }, ui), /acordado por alguém/);
});

test('energy saving: the countdown counts on every section and can be canceled; then the sleep and the wake', () => {
  const e = state({ countdownUntil: new Date(NOW + 45_000).toISOString(), holding: true });
  for (const place of [energyNowHtml(e, ui), energyNoticeHtml(e, ui)]) {
    assert.match(place, /O PC dorme em <span class="num" data-until="[^"]+" aria-hidden="true"><\/span> segundos/);
    assert.match(place, /<button type="button" class="button energy-cancel" data-energy-cancel>Cancelar<\/button>/);
  }
  const chip = energyChip(e, ui);
  assert.equal(chip.kind, 'urgent');
  assert.match(chip.long, /^dorme em <span/);
  for (const other of [null, off(), state(), planned(), state({ problems: [PROBLEM] }), state({ holding: true })]) assert.equal(energyNoticeHtml(other, ui), '');
  const held = { ...planned(), holding: true };
  assert.equal(energyChip(held, ui).long, 'acorda às 05:55');
  assert.match(energyNowHtml(held, ui), /indo dormir agora/);
  assert.match(energyNextHtml(e, ui), /Próxima soneca<\/dt><dd>Agora/);
  assert.match(energyNowHtml({ ...held, last: { wokeAt: new Date(NOW - 20_000).toISOString() } }, ui), /acabou de acordar/);
  // still held after its alarm's time (the nightly restart's countdown): not said to wake at a time gone by
  const after = { ...held, now: { ...held.now, wakeAt: new Date(NOW - 5 * 60_000).toISOString() }, last: { wokeAt: new Date(NOW - 4 * 60_000).toISOString() } };
  assert.equal(energyChip(after, ui).long, 'acabou de acordar');
});

test('energy saving: no text of the app is in the translation twice', () => {
  const keys = readFileSync(new URL('../ui/locales/pt-BR.json', import.meta.url), 'utf8').split('\n').map(line => line.trim().split('": "')[0]).filter(key => key.length > 1);
  assert.deepEqual(keys.filter((key, i) => keys.indexOf(key) !== i), []);
});

test('energy saving: a problem in red with how to fix it, said once', () => {
  const e = state({ problems: [PROBLEM, { id: 'x', text: 'Outro <i>problema</i>', fix: '' }], now: { ...state().now, blockers: [{ id: 'wake_timers', text: PROBLEM.text }] } });
  const now = energyNowHtml(e, ui);
  assert.match(now, /state-error">Ligada, mas o PC não dorme:[^]*<strong>O Windows não deixa[^]*Como resolver: Abra as Opções de Energia\.[^]*Outro &lt;i&gt;problema/);
  assert.equal(now.split(PROBLEM.text).length, 2);
  assert.deepEqual(reasonsOf(e), []);
  assert.deepEqual([energyChip(e, ui).kind, energyChip(e, ui).long, energyChip(e, ui).short], ['error', 'problema', '!']);
  assert.doesNotMatch(energyNextHtml(e, ui), /Próxima soneca/);
});

test('energy saving: the nightly restart is off limits when Windows does not sign in by itself', () => {
  const impossible = restartLook(state({ restart: { on: false, possible: false, why: 'O reinício da noite está desligado.' } }), ui);
  assert.deepEqual([impossible.checked, impossible.disabled], [false, true]);
  assert.match(impossible.why, /não entra sozinho/);
  assert.deepEqual(restartLook(state(), ui), { checked: true, disabled: false, why: '' });
  // not read yet: the owner may choose
  assert.deepEqual(restartLook(state({ restart: { on: false, possible: null } }), ui), { checked: false, disabled: false, why: '' });
});

test('energy saving: what is said once it is turned on, and the hours in the fields', () => {
  assert.match(turnedOnText(planned(), ui), /^Ligada\. O PC pode dormir a partir de hoje às 23:10/);
  assert.match(turnedOnText(state({ now: { action: 'nap', blockers: [], napAt: at(10, 22, 30) } }), ui), /cerca de um minuto/);
  assert.match(turnedOnText(state({ problems: [PROBLEM] }), ui), /ainda não dorme: O Windows não deixa/);
  assert.match(turnedOnText(state(), ui), /quando não houver nada a fazer/);
  assert.deepEqual(hoursOf('9:00 - 7:30'), { allDay: false, from: '09:00', to: '07:30' });
  for (const none of ['', null, undefined]) assert.equal(hoursOf(none).allDay, true);
});

// ---------- The controls ----------

const IDS = [...new Set([...readUi('energy.js').matchAll(/'#(energy[\w-]*)'/g)].map(m => m[1]))];

function panel({ energy = off(), here = true, answerMs } = {}) {
  const nodes = {};
  for (const id of IDS) {
    nodes[id] = { value: '', textContent: '', dataset: {}, listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; }, setAttribute(key, value) { this[key] = value; }, showModal() { this.open = true; }, focus() {} };
  }
  const server = { energy, away: null, online: true, fail: null, hang: false, calls: [], toasts: [] };
  const signatures = {};
  const controls = energyControls({
    $: selector => nodes[selector.slice(1)], t, esc, clockTime, shortDate: ui.shortDate, tick() {}, skew: () => 0,
    state: () => ({ energy: server.energy, away: server.away }), online: () => server.online, here: () => here,
    toast: text => server.toasts.push(text), answerMs,
    refresh: async () => controls.draw(),
    draw(selector, signature, content) {
      if (signatures[selector] === signature) return false;
      signatures[selector] = signature;
      nodes[selector.slice(1)].innerHTML = content;
      return true;
    },
    async api(route, body) {
      server.calls.push(body);
      assert.equal(route, '/api/energy');
      if (server.hang) return new Promise(() => {});
      if (server.fail === 'network') throw new TypeError('Failed to fetch');
      if (server.fail) throw new Error(server.fail);
      if (body.action === 'set') {
        const { action, restart, ...rest } = body;
        server.energy = { ...server.energy, ...rest, ...(restart === undefined ? {} : { restart: { ...server.energy.restart, on: restart } }) };
        // as src/energy.mjs: turned on, away mode comes on with it; turned off by the owner, they are back
        if (rest.enabled === true) server.away ??= { since: at(10, 22, 30), held: 0, by: 'energy' };
        if (rest.enabled === false) server.away = null;
      }
      return server.energy;
    },
  });
  controls.draw();
  return { nodes, server, controls, act: (id, type, event = {}) => nodes[id].listeners[type]({ target: nodes[id], ...event }) };
}

test('energy saving: the page has every part the controls use, right after the away button', () => {
  for (const id of IDS) assert.ok(html.includes(`id="${id}"`), `#${id} is not in the page`);
  assert.match(html, /<\/button>\s*<button type="button" id="energy" class="energy" aria-haspopup="dialog" aria-pressed="false" hidden>/);
  assert.ok(html.indexOf('id="away"') < html.indexOf('id="energy"') && html.indexOf('id="energy"') < html.indexOf('id="presence"'));
  assert.match(html, /<dialog id="energy-dialog"[^>]*aria-labelledby="energy-title">/);
  // drawn on every reading and when offline
  assert.equal(app.split('energyUi.draw();').length, 3);
});

test('energy saving: away mode keeps its button, and the server (not the panel) turns it on with energy saving', () => {
  assert.match(html, /<button type="button" id="away" class="away" aria-pressed="false" hidden><svg[^]*?<span class="away-label" data-t="Away mode">Away mode<\/span><span id="away-since" aria-hidden="true" hidden><\/span><\/button>/);
  assert.doesNotMatch(readUi('energy.js'), /\/api\/away|#away/);
  // the panel itself says that away mode comes with it
  assert.match(html, /data-t="Turning it on turns on away mode too: [^"]*"/);
  const { server, act, nodes } = panel();
  return act('energy-on', 'click').then(() => assert.deepEqual(server.calls.map(c => c.action), ['set', 'preview']));
});

test('energy saving: the button is on or off at a glance, and hidden with no state', () => {
  const { nodes, server, controls } = panel();
  assert.deepEqual([nodes.energy.hidden, nodes.energy['aria-pressed'], nodes['energy-notice'].hidden], [false, 'false', true]);
  server.energy = planned();
  controls.draw();
  assert.equal(nodes.energy['aria-pressed'], 'true');
  assert.match(nodes['energy-when'].innerHTML, /energy-long">dorme após 23:10<[^]*energy-short">23:10</);
  server.energy = state({ countdownUntil: new Date(Date.now() + 40_000).toISOString(), holding: true });
  controls.draw();
  assert.equal(nodes['energy-notice'].hidden, false);
  server.energy = undefined; // an older server
  controls.draw();
  assert.deepEqual([nodes.energy.hidden, nodes['energy-notice'].hidden], [true, true]);
  server.energy = planned();
  server.online = false;
  controls.draw();
  assert.equal(nodes.energy.hidden, true);
});

test('energy saving: the button saves at once, and a failed save shows what is really set', async () => {
  const { nodes, server, act } = panel({ energy: off() });
  await act('energy', 'click');
  assert.equal(nodes['energy-dialog'].open, true);
  server.energy = { ...planned(), enabled: false };
  assert.equal(nodes['energy-on'].textContent, 'Ligar a economia de energia');
  assert.equal(nodes['energy-on-what'].textContent, 'Está desligada. Ao ligar, o PC dorme quando não há nada a fazer, e o “Não estou aqui” liga junto.');
  await act('energy-on', 'click');
  assert.deepEqual(server.calls.find(c => c.action === 'set'), { action: 'set', enabled: true });
  assert.equal(nodes['energy-on'].textContent, 'Desligar a economia de energia');
  assert.equal(nodes['energy-on-what'].textContent, 'Está ligada, com o “Não estou aqui”. Ao desligar, o PC fica acordado e você volta.');
  assert.match(nodes['energy-said'].textContent, /^Ligada\./);
  // back by using the app: energy saving stays on, and the line no longer promises a return
  server.away = null;
  await act('energy', 'click');
  assert.equal(nodes['energy-on-what'].textContent, 'Está ligada. Ao desligar, o PC fica acordado.');
  server.fail = 'Could not save';
  await act('energy-on', 'click');
  assert.equal(nodes['energy-on'].textContent, 'Desligar a economia de energia');
  assert.equal(nodes['energy-said'].textContent, 'Could not save');
  assert.match(nodes['energy-said'].className, /state-error/);
  nodes['energy-restart'].checked = false;
  await act('energy-restart', 'change');
  assert.equal(nodes['energy-restart'].checked, true);
});

test('energy saving: a request with no answer is said, and the button works again', async () => {
  const { nodes, server, act } = panel({ energy: state(), answerMs: 20 });
  await act('energy', 'click');
  server.hang = true;
  const lost = act('energy-on', 'click');
  assert.deepEqual([nodes['energy-said'].textContent, nodes['energy-said'].className], ['Salvando…', 'energy-said energy-wait']);
  await lost;
  assert.match(nodes['energy-said'].textContent, /^O Chiefmate não respondeu/);
  assert.match(nodes['energy-said'].className, /state-error/);
  assert.equal(nodes['energy-on'].textContent, 'Desligar a economia de energia'); // what is really set
  server.hang = false;
  server.fail = 'network';
  await act('energy-on', 'click');
  assert.match(nodes['energy-said'].textContent, /^O Chiefmate não respondeu/);
  server.fail = null;
  await act('energy-on', 'click');
  assert.deepEqual(server.calls.at(-1), { action: 'set', enabled: false });
  assert.equal(server.energy.enabled, false);
  assert.match(nodes['energy-said'].textContent, /^Desligada/);
});

test('energy saving: the on/off button is written and above everything that changes while the panel is open', () => {
  const dialog = html.slice(html.indexOf('id="energy-dialog"'), html.indexOf('id="voice-notice"'));
  const where = id => dialog.indexOf(`id="${id}"`);
  assert.match(dialog, /<button type="button"[^>]*id="energy-on"/);
  for (const id of ['energy-said', 'energy-now', 'energy-afar', 'energy-next']) assert.ok(where('energy-on') < where(id), id);
  assert.match(readUi('style.css'), /.confirm.energy-dialog {[^}]*margin-block: 16px auto;/);
});

test('energy saving: a reading never resets the hours being edited, and they are saved only when asked', async () => {
  const { nodes, server, controls, act } = panel({ energy: state() });
  await act('energy', 'click');
  assert.deepEqual([nodes['energy-all-day'].checked, nodes['energy-hours-fields'].hidden, nodes['energy-hours-save'].hidden], [true, true, true]);
  nodes['energy-all-day'].checked = false;
  act('energy-all-day', 'change');
  assert.deepEqual([nodes['energy-from'].value, nodes['energy-to'].value, nodes['energy-hours-save'].hidden], ['23:00', '07:00', false]);
  nodes['energy-from'].value = '22:15';
  act('energy-from', 'input');
  server.energy = { ...server.energy, hours: '01:00-05:00' };
  controls.draw();
  assert.deepEqual([nodes['energy-from'].value, nodes['energy-to'].value], ['22:15', '07:00']);
  assert.equal(server.calls.some(c => c.action === 'set'), false);
  // the same time twice is refused here
  nodes['energy-to'].value = '22:15';
  act('energy-to', 'input');
  await act('energy-hours-save', 'click');
  assert.equal(nodes['energy-said'].textContent, 'Preencha dois horários diferentes.');
  nodes['energy-to'].value = '06:30';
  act('energy-to', 'input');
  // Enter saves them, and does not close the panel
  let prevented = false;
  await act('energy-to', 'keydown', { key: 'Enter', preventDefault: () => (prevented = true) });
  assert.equal(prevented, true);
  assert.deepEqual(server.calls.at(-1), { action: 'set', hours: '22:15-06:30' });
  assert.equal(nodes['energy-hours-save'].hidden, true);
  // a failed save keeps what was typed
  server.fail = 'Could not save';
  nodes['energy-all-day'].checked = true;
  act('energy-all-day', 'change');
  await act('energy-hours-save', 'click');
  assert.deepEqual([nodes['energy-all-day'].checked, nodes['energy-hours-save'].hidden], [true, false]);
  server.fail = null;
  await act('energy-hours-save', 'click');
  assert.deepEqual(server.calls.at(-1), { action: 'set', hours: '' });
});

test('energy saving: Cancel works from the notice and the panel; from another device the warning shows', async () => {
  const { nodes, server, act } = panel({ energy: state({ countdownUntil: new Date(Date.now() + 40_000).toISOString(), holding: true }), here: false });
  const cancel = { target: { closest: selector => selector === '[data-energy-cancel]' } };
  await act('energy-notice', 'click', cancel);
  assert.deepEqual(server.calls, [{ action: 'cancel' }]);
  assert.match(server.toasts.at(-1), /^Cancelado/);
  await act('energy', 'click');
  assert.equal(nodes['energy-afar'].hidden, false);
  server.fail = 'Nothing to cancel';
  await act('energy-now', 'click', cancel);
  assert.equal(nodes['energy-said'].textContent, 'Nothing to cancel');
  server.fail = null;
  server.energy = off();
  assert.equal(nodes['energy-on'].disabled, false);
  await act('energy-on', 'click');
  assert.deepEqual(server.calls.filter(c => c.action === 'set'), [{ action: 'set', enabled: true }]);
});
