// Before the page is drawn: the color base chosen on this device (ui/bases.js, the same key and list), else Graphite;
// and the text size chosen on it (app.js, the same key).
// A plain script in the head, so the page never shows another base first.
(() => {
  const BASES = ['grafite', 'ardosia', 'petroleo', 'carvao', 'papel', 'lousa'];
  let saved = null;
  try {
    saved = localStorage.getItem('chiefmate.base');
  } catch {}
  document.documentElement.dataset.base = BASES.includes(saved) ? saved : 'grafite';
  // The text size chosen on this device (System, Appearance): 80% to 140%, the stylesheet's --z.
  let zoom = NaN;
  try {
    zoom = Number(localStorage.getItem('chiefmate.zoom'));
  } catch {}
  if (zoom >= 0.8 && zoom <= 1.4 && zoom !== 1) document.documentElement.style.setProperty('--z', String(zoom));
})();
