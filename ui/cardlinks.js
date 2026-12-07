// A card's attachments in Needs you (src/cardlinks.mjs "links"): one link each, in words. An address or a pull request
// opens in its own tab (http(s) only, checked again here); a file opens in the app's viewer (data-file, data-run-file:
// the viewer checks it again), a before and after page or PDF in its own tab, as the deliveries do; a run's report and
// a board item inside the app. A file the viewer may not open is plain text with the reason, never a link. Pure: ui/app.js
// draws it; scripts/unit.mjs tests it.

const WEB = /^https?:\/\//i;

/** Why a file is not a link, without the path the row already shows ("File not found: docs/x.md." -> "File not found"). */
function offWhy({ text = '', why = '' }) {
  const shown = [text, String(text).replace(/\\/g, '/').replace(/^\.\//, '')].find(p => p && String(why).includes(p));
  return shown ? String(why).replace(shown, '').replace(/[\s:.,]+$/, '').trim() || why : why;
}

/** The attachments' row, or '' with none. "cls": the class of each link (the app's small secondary buttons). */
export function linksHtml(links, { t, esc, cls = 'button secondary small' }) {
  const html = (Array.isArray(links) ? links : []).map(l => {
    if (!l || typeof l !== 'object') return '';
    const label = esc(l.label || '');
    const kind = ` data-link-kind="${esc(l.kind)}"`;
    if (['url', 'pr', 'diff'].includes(l.kind) && WEB.test(l.href ?? '')) {
      return `<a class="${cls}"${kind} href="${esc(l.href)}" target="_blank" rel="noopener noreferrer" title="${esc(l.href)}">${label}<span class="out" aria-hidden="true">↗</span></a>`;
    }
    if (l.kind === 'file') {
      const ref = typeof l.path === 'string' && l.path ? { path: l.path } : typeof l.run === 'string' && typeof l.file === 'string' && l.run && l.file ? { run: l.run, file: l.file } : null;
      if (!ref) return '';
      const where = esc(ref.path ?? ref.file);
      if (l.page === 'html' || l.page === 'pdf') return `<a class="${cls}"${kind} href="${esc(`/api/files/raw?${new URLSearchParams(ref)}`)}" target="_blank" rel="noopener" title="${where}">${label}<span class="out" aria-hidden="true">↗</span></a>`;
      return ref.path
        ? `<a class="${cls} file-link"${kind} role="button" tabindex="0" data-file="${esc(ref.path)}" title="${where}">${label}</a>`
        : `<a class="${cls} file-link"${kind} role="button" tabindex="0" data-run-file="${esc(ref.file)}" data-files-run="${esc(ref.run)}" title="${where}">${label}</a>`;
    }
    if (l.kind === 'report' && l.run) return `<a class="${cls}"${kind} href="#log/${encodeURIComponent(l.run)}">${label}</a>`;
    if (l.kind === 'item' && l.item != null) return `<a class="${cls}"${kind} href="#planning">${label}</a>`;
    if (l.kind === 'text') return `<span class="card-link-off"${kind}>${label}: <code>${esc(l.text)}</code> <span class="secondary">(${esc(offWhy(l))})</span></span>`;
    return '';
  }).filter(Boolean);
  return html.length ? `<div class="brief-links card-links" role="group" aria-label="${esc(t('Attachments'))}">${html.join('')}</div>` : '';
}
