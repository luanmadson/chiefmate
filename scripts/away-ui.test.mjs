import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const readUi = file => readFileSync(new URL(`../ui/${file}`, import.meta.url), 'utf8');
const app = readUi('app.js');
const html = readUi('index.html');
const pt = JSON.parse(readUi('locales/pt-BR.json'));

// Run the app's own handlers against just the title bar controls, with a stand-in for the server.
function awayUi({ enabled = true, mode = 'normal', week_pace = 1 } = {}) {
  const nodes = Object.fromEntries(['away', 'away-since', 'away-notice', 'away-pace-label', 'away-pace', 'away-custom-pace'].map(id => [id, {}]));
  const listeners = {};
  for (const id of ['away', 'away-pace']) {
    nodes[id].addEventListener = (type, callback) => (listeners[type] = callback);
  }
  nodes.away.setAttribute = (key, value) => (nodes.away[key] = value);
  const state = { away: null, autopilot: { enabled, mode, week_pace } };
  const calls = [];
  const toasts = [];
  const bands = []; // the Done band with its Undo (doneUndo in ui/app.js)
  const confirms = [];
  let answer = true;
  const location = { hash: '#operations' };
  let fail = false;
  const used = {}; // the page's own listeners of a press or a key (back by using the app)
  const document = { addEventListener: (type, callback) => (used[type] = callback) };
  const draw = runInNewContext(`
    ${app.slice(app.indexOf('// ---------- Away mode'), app.indexOf('// ---------- Power modes'))}
    ${app.slice(app.indexOf('const AUTOPILOT_MODES'), app.indexOf('/** Who changed the autopilot'))}
    drawAway;
  `, {
    $: selector => nodes[selector.slice(1)], state, online: true, location, document,
    clockTime: () => '21:26', percent: value => `${Math.round(value * 100)}%`,
    t: (key, values = {}) => (pt[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => values[name]),
    toast: message => toasts.push(message),
    doneUndo: (r, what, fallback = what) => (r?.undo ? bands.push(what) : toasts.push(fallback)),
    confirmDialog: async (...asked) => (confirms.push(asked), answer),
    refresh: () => draw(),
    api: async (route, body) => {
      calls.push([route, { ...body }]);
      if (route === '/api/away' && body.use) {
        // as backOnUse in src/news.mjs: only the away mode energy saving or the manager turned on ends
        const back = !!state.away?.by;
        if (back) state.away = null;
        return { back, ...(back ? { undo: `mode-${calls.length}` } : {}) };
      }
      if (route === '/api/away') state.away = body.on ? { since: '2026-11-26T21:26:00-03:00', held: 0 } : null;
      else if (fail) throw Error('Could not save');
      else state.autopilot.mode = body.mode;
      return { undo: `mode-${calls.length}` };
    },
  });
  draw();
  return {
    nodes, state, calls, toasts, bands, confirms, location, draw, used,
    refuse: () => (answer = false),
    toggle: listeners.click,
    choose: value => {
      nodes['away-pace'].value = value;
      return listeners.change({ target: nodes['away-pace'] });
    },
    failNextSave: () => (fail = true),
  };
}

test('away mode uses the general absence wording in Brazilian Portuguese', async () => {
  assert.match(html, /id="away"[^>]*><svg[^]*?<\/svg><span class="away-label" data-t="Away mode">/);
  assert.equal(pt['Away mode'], 'Não estou aqui');
  // only energy saving's own nap ("Next nap", "Last nap") is called that
  assert.doesNotMatch(Object.entries(pt).filter(([key]) => !/\bnap\b/.test(key)).map(([, text]) => text).join('\n'), /soneca/i);
  const { nodes, toggle, bands, calls, location } = awayUi();
  assert.equal(nodes['away-notice'].hidden, true);
  assert.equal(nodes.away['aria-label'], 'Não estou aqui');
  assert.match(nodes.away.title, /^Vai se ausentar\?/);
  await toggle();
  assert.equal(nodes.away['aria-pressed'], 'true');
  assert.equal(nodes.away['aria-label'], 'Não estou aqui · Desde 21:26');
  assert.equal(nodes['away-since'].textContent, 'Desde 21:26');
  assert.match(nodes.away.title, /^Ausente desde 21:26\..*resumo/);
  // one click, then the Done band with its Undo
  assert.equal(bands.at(-1), 'Ausência ligada');
  assert.equal(nodes['away-notice'].hidden, false);
  await toggle();
  assert.equal(nodes.away['aria-pressed'], 'false');
  assert.equal(nodes['away-notice'].hidden, true);
  assert.equal(location.hash, '#manager');
  assert.equal(bands.at(-1), 'Ausência desligada: você voltou');
  assert.deepEqual(calls, [['/api/away', { on: true }], ['/api/away', { on: false }]]);
});

test('away mode turned on with energy saving says so, and ends when the app is used again', async () => {
  const { nodes, state, calls, bands, location, draw, used } = awayUi();
  state.away = { since: '2026-11-26T21:26:00-03:00', held: 2, by: 'energy' };
  draw();
  assert.equal(nodes.away['aria-pressed'], 'true');
  assert.match(nodes.away.title, /^Ausente desde 21:26, ligado com a economia de energia..*\(2 até agora\)\. Usar o app de novo, ou desligar a economia, marca a sua volta/);
  // the first press on this page after a while: back, with the Done band and its Undo; the conversation is not forced open
  await used.pointerdown();
  assert.deepEqual(calls, [['/api/away', { on: false, use: true }]]);
  assert.equal(state.away, null);
  assert.equal(bands.at(-1), 'Ausência desligada: você voltou');
  assert.equal(location.hash, '#operations');
  assert.equal(nodes.away['aria-pressed'], 'false');
  // the presses and keys right after are the same sitting: nothing more is asked
  state.away = { since: '2026-11-26T21:40:00-03:00', held: 0, by: 'manager' };
  draw();
  assert.match(nodes.away.title, /ligado pelo gerente a seu pedido/);
  await used.keydown();
  assert.equal(calls.length, 1);
});

test('a press on the away button itself is left to its own click', async () => {
  const { state, calls, used, draw } = awayUi();
  state.away = { since: '2026-11-26T21:26:00-03:00', held: 0, by: 'energy' };
  draw();
  await used.pointerdown({ target: { closest: selector => (selector === '#away' ? {} : null) } });
  assert.deepEqual(calls, []);
});

test("the away button's own away mode is not ended by using the app", async () => {
  const { state, calls, used, draw } = awayUi();
  state.away = { since: '2026-11-26T21:26:00-03:00', held: 0 };
  draw();
  await used.pointerdown();
  await used.keydown();
  assert.deepEqual(calls, []);
});

test('the away notice shows the configured pace and saves a change in place', async () => {
  assert.match(html, /<label id="away-pace-label" for="away-pace"><\/label>\s*<select id="away-pace">/);
  const { nodes, state, toggle, choose, calls, toasts, bands, confirms, location, draw, failNextSave, refuse } = awayUi({ enabled: false, mode: 'custom', week_pace: 1.2 });
  const select = nodes['away-pace'];
  await toggle();
  assert.equal(nodes['away-pace-label'].textContent, 'Ritmo do piloto (desligado)');
  assert.equal(select.value, 'custom');
  assert.equal(nodes['away-custom-pace'].textContent, 'Meta de 120%');
  for (const [mode, label, localized] of [['save', 'Save usage', 'Economizar'], ['all', 'Spend all', 'Gastar tudo'], ['normal', 'Normal', 'Normal']]) {
    assert.ok(html.includes(`<option value="${mode}" data-t="${label}">`));
    await choose(mode);
    assert.deepEqual(calls.at(-1), ['/api/autopilot', { mode }]);
    assert.equal(select.value, mode);
    assert.equal(bands.at(-1), `Modo de gasto da semana: ${localized}`);
  }
  // only Spend all asks first
  assert.deepEqual(confirms.map(c => c[0]), ['Gastar tudo nesta semana']);
  assert.equal(nodes['away-custom-pace'].hidden, true);
  assert.equal(state.autopilot.enabled, false);
  assert.equal(location.hash, '#operations');
  state.autopilot.enabled = true;
  state.autopilot.mode = 'save';
  draw();
  assert.equal(nodes['away-pace-label'].textContent, 'Ritmo do piloto');
  assert.equal(select.value, 'save');
  // Spend all refused: nothing saved, the list shows the pace in force
  refuse();
  const saved = calls.length;
  await choose('all');
  assert.equal(calls.length, saved);
  assert.equal(select.value, 'save');
  failNextSave();
  await choose('normal');
  assert.equal(select.value, 'save');
  assert.equal(toasts.at(-1), 'Could not save');
});
