// A visual comparison uses copies beside the panel and the viewer's existing
// read checks. Never open an arbitrary address supplied by an adjustment file.
const snapshot = /^snap-(?:([a-z0-9_-]+)-)?(antes|hoje|proposta)\.html?$/i;
export function comparisons(entries) {
  const groups = new Map();
  for (const e of entries) {
    const m = !e.dir && snapshot.exec(e.name);
    if (!m || e.size > 3 * 1024 * 1024) continue;
    const name = m[1] || '';
    if (!groups.has(name)) groups.set(name, { name });
    groups.get(name)[m[2].toLowerCase() === 'proposta' ? 'after' : 'before'] = e.name;
  }
  return [...groups.values()].filter(g => g.after).slice(0, 12);
}

export function localSheet(path) {
  return /^(?:estilo\/)?[a-z0-9_-]{1,80}\.css(?:\?v=[\w-]{1,40})?$/i.test(path) ? path.split('?')[0] : '';
}

const tags = new Set(('main header footer nav article section aside div figure figcaption ul ol li p span b i strong em small h1 h2 h3 h4 h5 h6 time address blockquote pre code sub sup mark abbr label table caption tr th td thead tbody tfoot dl dt dd hr br img a button details summary svg g path circle rect line polyline polygon ellipse text tspan').split(' '));
const attrs = /^(?:id|class|lang|dir|style|alt|role|hidden|open|width|height|viewBox|fill|stroke|stroke-width|points|cx|cy|r|rx|ry|x|y|x1|x2|y1|y2|d|transform|colspan|rowspan|data-[a-z0-9_-]+|aria-[a-z0-9_-]+)$/i;
const safe = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
// Drop ordinary external references before parsing styles in the frame.
// CSP remains the boundary for CSS escapes and other forms of resource loads.
export const staticCss = text => text.replace(/@import\b[^;{}]*;?/gi, '')
  .replace(/url\(\s*(?!data:)(?:"[^"]*"|'[^']*'|[^)]*)\)/gi, 'none');

const attributes = el => [...el.attributes].filter(a => attrs.test(a.name)
  || (a.name === 'src' && el.localName === 'img' && /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=\s]+$/i.test(a.value)))
  .map(a => ' ' + a.name + '="' + safe(a.name === 'style' ? staticCss(a.value) : a.value) + '"').join('');

// Parse in a detached template. Serialize just the static display elements;
// no document, script, navigation, embedded frame or event handler survives.
export function layoutCopy(text) {
  const root = document.createElement('template');
  root.innerHTML = text;
  const read = tag => {
    const head = new RegExp('<' + tag + '\\b([^>]{0,4096})>', 'i').exec(text);
    const tmp = document.createElement('template');
    tmp.innerHTML = '<div ' + (head?.[1] ?? '') + '></div>';
    return tmp.content.firstElementChild;
  };
  const html = read('html');
  let left = 24000;
  function render(n, depth) {
    if (--left < 0 || depth > 80) return '';
    if (n.nodeType === 3) return safe(n.textContent);
    const tag = n.localName;
    if (!tags.has(tag)) return '';
    const start = '<' + tag + attributes(n) + '>';
    return ['img', 'br', 'hr'].includes(tag) ? start : start + [...n.childNodes].map(e => render(e, depth + 1)).join('') + '</' + tag + '>';
  }
  const content = [...root.content.childNodes].map(n => render(n, 0)).join('');
  const sheets = [...root.content.querySelectorAll('link[rel="stylesheet"],style')].slice(0, 24)
    .map(el => el.localName === 'style' ? { css: el.textContent } : { file: localSheet(el.getAttribute('href') || '') });
  return { html, body: attributes(read('body')), content, sheets };
}

// The opaque, scriptless frame also denies requests from stylesheets.
export function previewDocument(layout, css, fields, indexes) {
  const root = layout.html.cloneNode(false);
  const unavailable = [];
  for (const [i, f] of fields.entries()) {
    const selected = f.choices[indexes[i]];
    if (!selected) continue;
    if (!/^[a-z][\w-]{0,63}$/i.test(f.key) || !/^[\w-]{1,80}$/.test(selected.value ?? '') ||
      !css.includes('[data-' + f.key + '=')) {
      unavailable.push(f.name);
      continue;
    }
    root.setAttribute('data-' + f.key, selected.value);
  }
  const policy = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  const source = '<!doctype html><html' + attributes(root) + '><head><meta http-equiv="Content-Security-Policy" content="' + policy
    + '"><style>' + staticCss(css).replaceAll('<', '\\3c ') + '\n*{animation:none!important;transition:none!important}a,button{pointer-events:none!important}</style></head>'
    + '<body' + layout.body + '>' + layout.content + '</body></html>';
  return { source, unavailable };
}

export async function compareAdjustments(box, fields, { t, folder, read }) {
  if (!folder || !read) return;
  const groups = comparisons((await folder()).entries);
  if (!groups.length || !box.isConnected) return;
  const panel = document.createElement('section');
  panel.className = 'adjust-preview';
  const button = (name, key) => '<button type="button" class="button small secondary" data-mode="' + key + '">' + safe(name) + '</button>';
  panel.innerHTML = '<div class="preview-switch">' + button(t('Compare'), 'show') +
    (groups.length > 1 ? '<select aria-label="' + safe(t('Page')) + '">' + groups.map(g => '<option>' + safe(g.name || t('Page')) + '</option>').join('') + '</select>' : '') +
    button(t('Current'), 'before') + button(t('With adjustments'), 'after') + '</div><p class="hint" role="status"></p>';
  const picker = panel.querySelector('select');
  const [show, before, after] = panel.querySelectorAll('button');
  const status = panel.querySelector('[role=status]');
  let frame;
  let mode = '', revision = 0;
  const pick = () => groups[picker?.selectedIndex ?? 0];
  const cache = new Map();
  async function load(name) {
    if (cache.has(name)) return cache.get(name);
    const page = await read(name);
    const layout = layoutCopy(page.text);
    if (!layout.content.trim()) throw new Error('Empty layout');
    let missing = page.truncated;
    const styles = [];
    let budget = 4000000;
    for (const sheet of layout.sheets) {
      if (!box.isConnected || budget <= 0) { missing = true; break; }
      try {
        const data = sheet.file ? await read(sheet.file) : sheet;
        const value = data.text ?? data.css;
        if (!value || data.truncated || value.length > budget) { missing = true; continue; }
        budget -= value.length;
        styles.push(value);
      } catch { missing = true; }
    }
    const record = { layout, css: styles.join('\n'), missing };
    if (cache.size >= 2) cache.delete(cache.keys().next().value);
    cache.set(name, record);
    return record;
  }
  async function render(next) {
    const ticket = ++revision;
    mode = next;
    before.hidden = !mode || !pick().before;
    after.hidden = !mode;
    if (picker) picker.hidden = !mode;
    show.textContent = mode ? t('Close preview') : t('Compare');
    show.setAttribute('aria-expanded', String(!!mode));
    before.setAttribute('aria-pressed', String(mode === 'before'));
    after.setAttribute('aria-pressed', String(mode === 'after'));
    if (!mode) { frame?.remove(); frame = null; status.textContent = ''; return; }
    status.textContent = t('Loading…');
    if (frame) frame.style.visibility = 'hidden';
    try {
      const { layout, css, missing } = await load(pick()[mode]);
      if (!box.isConnected || ticket !== revision) return;
      const indexes = [...box.querySelectorAll('.choice-field select')].map(s => s.selectedIndex - 1);
      const result = previewDocument(layout, css, mode === 'after' ? fields : [], indexes);
      const nextFrame = document.createElement('iframe');
      nextFrame.setAttribute('sandbox', '');
      nextFrame.referrerPolicy = 'no-referrer';
      nextFrame.title = t('Visual comparison');
      nextFrame.srcdoc = result.source;
      if (frame) frame.replaceWith(nextFrame);
      else panel.append(nextFrame);
      frame = nextFrame;
      status.textContent = [t('Static preview. Effects that require scripts may differ.'),
        missing && t('Some content could not be loaded.'),
        result.unavailable.length && t('Not shown: {options}', { options: result.unavailable.join(', ') })].filter(Boolean).join(' ');
    } catch {
      if (ticket === revision) {
        frame?.remove();
        frame = null;
        status.textContent = t('Preview unavailable. You can still copy your choices.');
      }
    }
  }
  show.addEventListener('click', () => render(mode ? '' : 'after'));
  before.addEventListener('click', () => render('before'));
  after.addEventListener('click', () => render('after'));
  picker?.addEventListener('change', () => render('after'));
  box.addEventListener('change', e => { if (mode && e.target.closest('.choice-field')) render('after'); });
  box.querySelector('[data-reset-choices]').addEventListener('click', () => { if (mode) render('after'); });
  box.querySelector('.choice-list').before(panel);
  render('');
}
