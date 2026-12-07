// Help on tap: a long explanation said in one plain line, the rest one tap away behind a small "?" after it. One pattern
// for every screen: a <details>, so a tap, a click, Enter or Space opens it with no script of its own, and a screen
// reader hears a button that expands. Pure: ui/app.js draws it, ui/index.html writes the same markup by hand
// (data-t on the line and the rest), ui/style.css gives it its look, scripts/unit.mjs tests it.

/**
 * A hint with its help. line: one plain line, always shown; more: the rest of the explanation, shown on a tap. Both are
 * text, escaped here; lineHtml and moreHtml take HTML the caller already escaped (a code, a link in the rest: never a
 * link in the line, which is itself the button). key: the help stays open when its place is drawn again (draw's
 * data-keep-open in ui/app.js). cls: classes of the place's own (a margin). Without the rest, the plain hint line.
 */
export function helpHtml({ line = '', lineHtml = null, more = '', moreHtml = null, key = '', cls = '' }, { esc }) {
  const head = lineHtml ?? esc(line);
  const body = moreHtml ?? (more ? esc(more) : '');
  const extra = cls ? ` ${esc(cls)}` : '';
  if (!body) return `<p class="hint${extra}">${head}</p>`;
  return `<details class="help${extra}"${key ? ` data-keep-open="help:${esc(key)}"` : ''}><summary><span class="help-line">${head}</span><span class="help-mark" aria-hidden="true">?</span></summary><div class="help-more">${body}</div></details>`;
}
