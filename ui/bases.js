// The color bases of ui/style.css: the colors of their little preview, their names and a line on each, and the panel
// that chooses one (Usage, Appearance). The choice is kept on this device; ui/bases-first.js puts it on the page before
// anything is drawn, with the same key and the same list. Pure but for applyBase: scripts/bases.test.mjs tests it.

export const BASE_KEY = 'chiefmate.base';

// The preview of each base: its background, its frame (the menu), a panel and its line, and three state colors on it
// (waits for you, the accent, done), the stylesheet's own.
export const BASES = [
  { id: 'grafite', dark: true, sw: { bg: '#121417', nav: '#0f1114', panel: '#181b20', line: '#353b45', you: '#eaab3e', accent: '#74a9ff', ok: '#5fc28d' } },
  { id: 'ardosia', dark: true, sw: { bg: '#1d2126', nav: '#171a1e', panel: '#252a30', line: '#444c56', you: '#f0b44c', accent: '#86b4ff', ok: '#6fcf9a' } },
  { id: 'petroleo', dark: true, sw: { bg: '#0b191c', nav: '#081316', panel: '#0f2226', line: '#284349', you: '#eeb24a', accent: '#7cc0ff', ok: '#6fd3a0' } },
  { id: 'carvao', dark: true, sw: { bg: '#1b120b', nav: '#170f09', panel: '#221812', line: '#433831', you: '#ebae40', accent: '#8ab4f8', ok: '#63c48e' } },
  { id: 'papel', dark: false, sw: { bg: '#f2efe8', nav: '#e9e5dc', panel: '#fffdf9', line: '#cac4b8', you: '#8f5a00', accent: '#1d5fc8', ok: '#21794a' } },
  { id: 'lousa', dark: false, sw: { bg: '#edf0f4', nav: '#1d2731', panel: '#ffffff', line: '#c6ced8', you: '#8f5a00', accent: '#1f62d0', ok: '#1d7444' } },
];

/** Each base's name and its line, in the page's language. */
export const baseWords = t => ({
  grafite: [t('Graphite'), t('Blue-gray, medium contrast')],
  ardosia: [t('Slate'), t('A lighter dark, the softest')],
  petroleo: [t('Petrol'), t('Petrol blue and brass')],
  carvao: [t('Charcoal'), t('Warm black, cream text')],
  papel: [t('Paper'), t('Light and warm')],
  lousa: [t('Board'), t('Dark menu, light area')],
});

const known = id => BASES.some(b => b.id === id);

/** The base in use: the one chosen on this device, else Graphite. */
export const baseOf = saved => (known(saved) ? saved : 'grafite');

/** The Appearance panel: the dark bases, then the light ones, each a button with its preview; the one in use pressed. */
export function basesHtml(current, { t, esc }) {
  const words = baseWords(t);
  const option = b => {
    const s = b.sw;
    const [name, line] = words[b.id];
    return `<button type="button" class="base-option" data-base-choice="${b.id}" aria-pressed="${b.id === current}">
      <span class="base-preview" style="background:${s.bg};border-color:${s.line}" aria-hidden="true"><span style="background:${s.nav}"></span><span class="base-card" style="background:${s.panel};border-color:${s.line}"><i style="background:${s.you}"></i><i style="background:${s.accent}"></i><i style="background:${s.ok}"></i></span></span>
      <span class="base-name"><strong>${esc(name)}</strong><small>${esc(line)}</small></span>
    </button>`;
  };
  const group = (label, list) => `<div class="base-group"><div class="base-group-label">${esc(label)}</div><div class="base-options">${list.map(option).join('')}</div></div>`;
  return `<h2 id="bases-title" class="label">${esc(t('Appearance'))}</h2>
    ${group(t('Dark bases'), BASES.filter(b => b.dark))}
    ${group(t('Light bases'), BASES.filter(b => !b.dark))}
    <p class="hint">${esc(t('Each device keeps its own choice. On every base, text keeps a contrast of 8.5:1 or more with its background, and muted text and the colors of the states 4.5:1 or more.'))}</p>`;
}

/** Puts a base on the page: the attribute the stylesheet reads, and the color of the browser's own bar (its frame). */
export function applyBase(doc, id) {
  doc.documentElement.dataset.base = id;
  const bar = doc.querySelector('meta[name="theme-color"]');
  const frame = BASES.find(b => b.id === id)?.sw.nav;
  if (bar && frame) bar.setAttribute('content', frame);
}
