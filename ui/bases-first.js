// Before the page is drawn: the color base chosen on this device (ui/bases.js, the same key and list), else Graphite.
// A plain script in the head, so the page never shows another base first.
(() => {
  const BASES = ['grafite', 'ardosia', 'petroleo', 'carvao', 'papel', 'lousa'];
  let saved = null;
  try {
    saved = localStorage.getItem('chiefmate.base');
  } catch {}
  document.documentElement.dataset.base = BASES.includes(saved) ? saved : 'grafite';
})();
