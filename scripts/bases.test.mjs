// The color bases (ui/bases.js, ui/bases-first.js and their blocks in ui/style.css): the same list everywhere, every
// color in every base, the contrast each base promises, and the Appearance panel.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { applyBase, BASE_KEY, baseOf, BASES, basesHtml, baseWords } from '../ui/bases.js';

const readUi = file => readFileSync(new URL(`../ui/${file}`, import.meta.url), 'utf8');
const css = readUi('style.css');
const pt = JSON.parse(readUi('locales/pt-BR.json'));
const t = key => {
  assert.ok(key in pt, `no Portuguese for "${key}"`);
  return pt[key];
};
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// The custom properties of one block of the stylesheet, by its selector.
const block = selector => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `no block ${selector} in ui/style.css`);
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
};
const ROOT = block(':root');
// Each base: Graphite is the stylesheet's own :root; the others change its colors.
const colors = id => (id === 'grafite' ? ROOT : { ...ROOT, ...block(`:root[data-base="${id}"]`) });
const COLORS = ['bg', 'nav', 'panel', 'raised', 'hover', 'line', 'line-strong', 'text', 'strong', 'muted', 'faint', 'accent', 'on-accent', 'ok', 'error', 'warn', 'info', 'urgent', 'important', 'needs', 'report', 'face-tile'];

const lum = hex => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

test('the six bases are the same in the module, the first script and the stylesheet', () => {
  const ids = BASES.map(b => b.id);
  assert.deepEqual(ids, ['grafite', 'ardosia', 'petroleo', 'carvao', 'papel', 'lousa']);
  const first = readUi('bases-first.js');
  assert.match(first, new RegExp(`const BASES = \\[${ids.map(id => `'${id}'`).join(', ')}\\];`));
  assert.ok(first.includes(`localStorage.getItem('${BASE_KEY}')`), 'the first script reads another key');
  for (const id of ids.slice(1)) block(`:root[data-base="${id}"]`);
  // The first script runs before the stylesheet, in the head
  const head = readUi('index.html').split('</head>')[0];
  assert.ok(head.indexOf('src="/bases-first.js"') > 0 && head.indexOf('src="/bases-first.js"') < head.indexOf('href="/style.css"'));
});

test('every base has every color, as #rrggbb, and its preview shows its own', () => {
  for (const b of BASES) {
    const c = colors(b.id);
    for (const name of COLORS) assert.match(c[name] ?? '', /^#[0-9a-f]{6}$/, `${b.id} has no --${name}`);
    for (const [k, v] of Object.entries({ bg: c.bg, nav: c.nav, panel: c.panel, line: c['line-strong'], you: c.important, accent: c.accent, ok: c.ok })) {
      assert.equal(b.sw[k], v, `${b.id}'s preview: ${k} is not the stylesheet's`);
    }
    const light = b.id !== 'grafite' && /color-scheme:\s*light/.test(css.slice(css.indexOf(`:root[data-base="${b.id}"] {`)).split('}')[0]);
    assert.equal(b.dark, !light, `${b.id}: dark or light, as its color-scheme says`);
  }
});

test('on each base, text reads at 8.5:1 or more, and muted text and the states at 4.5:1 or more', () => {
  for (const b of BASES) {
    const c = colors(b.id);
    for (const ground of ['bg', 'panel']) {
      assert.ok(ratio(c.text, c[ground]) >= 8.5, `${b.id}: text on ${ground}`);
      for (const fg of ['muted', 'ok', 'urgent', 'important', 'accent', 'report', 'info']) assert.ok(ratio(c[fg], c[ground]) >= 4.5, `${b.id}: ${fg} on ${ground} (${ratio(c[fg], c[ground]).toFixed(2)})`);
    }
    assert.ok(ratio(c['on-accent'], c.accent) >= 4.5, `${b.id}: the main button's text`);
  }
  // Board's frame is dark: its own tones read on it, including the usage links
  const frame = { ...colors('lousa'), ...block(':root[data-base="lousa"] :is(.app-header, .nav, .tabbar, .statusbar)') };
  for (const fg of ['text', 'muted', 'faint', 'accent', 'urgent', 'important']) assert.ok(ratio(frame[fg], colors('lousa').nav) >= 4.5, `Board's frame: ${fg}`);
  for (const { id } of BASES) {
    const bar = id === 'lousa' ? frame : colors(id);
    if (id === 'papel') Object.assign(bar, block(':root[data-base="papel"] .statusbar'));
    for (const fg of ['text', 'strong', 'muted', 'warn', 'error']) {
      for (const bg of ['nav', 'hover']) assert.ok(ratio(bar[fg], bar[bg]) >= 4.5, `${id}: status bar ${fg} on ${bg}`);
    }
  }
});

test('no fixed white tint is left: a light base would lose it', () => {
  assert.doesNotMatch(css, /rgba\(255, 255, 255/);
  assert.doesNotMatch(css, /color: var\(--bg\)/, 'a text in the background color is an inverted block');
});

test('the base in use: the one chosen on this device, else Graphite', () => {
  assert.equal(baseOf('carvao'), 'carvao');
  assert.equal(baseOf('papel'), 'papel');
  assert.equal(baseOf(null), 'grafite');
  assert.equal(baseOf('nanquim'), 'grafite', 'a base that no longer exists falls back');
});

test('the Appearance panel: the dark bases, then the light ones, the one in use pressed, in Portuguese', () => {
  const html = basesHtml('petroleo', { t, esc });
  const choices = [...html.matchAll(/data-base-choice="(\w+)" aria-pressed="(true|false)"/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(choices.map(c => c[0]), ['grafite', 'ardosia', 'petroleo', 'carvao', 'papel', 'lousa']);
  assert.deepEqual(choices.filter(c => c[1] === 'true').map(c => c[0]), ['petroleo']);
  assert.ok(html.indexOf('Escuras') < html.indexOf('Claras'));
  for (const [name, line] of Object.values(baseWords(t))) assert.ok(html.includes(esc(name)) && html.includes(esc(line)));
  assert.match(html, /<h2 id="bases-title"/);
  assert.match(readUi('index.html'), /<section id="bases" class="panel form" aria-labelledby="bases-title"><\/section>/);
});

test('putting a base on the page sets its attribute and the browser bar to its frame', () => {
  const meta = { value: '#000000', setAttribute(name, v) { if (name === 'content') this.value = v; } };
  const doc = { documentElement: { dataset: {} }, querySelector: s => (s === 'meta[name="theme-color"]' ? meta : null) };
  applyBase(doc, 'lousa');
  assert.equal(doc.documentElement.dataset.base, 'lousa');
  assert.equal(meta.value, '#1d2731');
});
