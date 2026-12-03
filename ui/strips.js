// What a phone cuts, and says so. A box that scrolls sideways inside itself (a project's tabs, the strip of projects, a
// wide table) gets data-more="left right", and ui/style.css fades that edge; a long text in its first lines gets
// "See more" when it is cut. On a computer nothing of this shows. Tested in scripts/unit.mjs.

export const STRIPS = '#project-tabs, .pstrip-tabs, .doc-table, .viewer-table';

/** Where a box still has something out of sight: '', 'left', 'right' or 'left right'. Under 4 px is nothing. */
export function moreOf({ scrollLeft, clientWidth, scrollWidth }) {
  return [scrollLeft > 4 ? 'left' : '', scrollWidth - clientWidth - scrollLeft > 4 ? 'right' : ''].filter(Boolean).join(' ');
}

/** A long text (html) in its first lines, opened whole with a tap; key: what it is, so it stays open when drawn again. */
export const clamped = (key, html, whole, { t, esc }, kind = '') => `<span class="clamp${kind ? ` ${kind}` : ''}${whole ? ' whole' : ''}">${html}</span><button type="button" class="clamp-more" data-clamp="${esc(key)}" aria-expanded="${whole}"${whole ? '' : ' hidden'}>${esc(whole ? t('See less') : t('See more'))}</button>`;

/** Marks the boxes and shows the "See more" of the texts cut on the screen. */
export function markMore(root = document) {
  for (const box of root.querySelectorAll(STRIPS)) {
    const more = moreOf(box);
    if ((box.dataset.more ?? '') !== more) box.dataset.more = more;
  }
  for (const button of root.querySelectorAll('[data-clamp]')) {
    const text = button.previousElementSibling;
    button.hidden = !text.classList.contains('whole') && text.scrollHeight <= text.clientHeight + 1;
  }
}
