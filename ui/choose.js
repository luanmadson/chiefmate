// One control with a choice, in place of a row of buttons that do the same thing in different ways (a new live session,
// one button per profile): a single button when there is one way, else that button opens a menu naming each one apart.
// The menu is the app's own (details.menu in ui/style.css): a tap or a click opens it, Enter or Space on the button too,
// the arrows move between its items and Escape closes it (menuKey). Pure: ui/app.js draws it, scripts/unit.mjs tests it.

/**
 * The control. label: the button's words; items: [{ attrs, name, detail, title, ways }], attrs being the item's own
 * attributes (data-*), already escaped; ways: [{ attrs, name }], the item's ways to be chosen (in the app, in a
 * window), each a button of its own on the item's row, which then always shows in the menu. one: the button's words
 * when there is one item only (else label). key: the menu stays open when its place is drawn again (draw's
 * data-keep-open in ui/app.js). cls: classes of the place's own. off: why none can be chosen now (the button shows,
 * disabled, with it as its tip).
 */
export function choiceHtml({ label, one = label, items, key = '', cls = '', off = '' }, { esc }) {
  if (!items.length) return '';
  const extra = cls ? ` ${esc(cls)}` : '';
  if (off) return `<button type="button" class="button secondary${extra}" disabled title="${esc(off)}">${esc(items.length === 1 ? one : label)}</button>`;
  const ways = items.some(x => x.ways?.length);
  if (items.length === 1 && !ways) {
    const [x] = items;
    return `<button type="button" class="button secondary${extra}" ${x.attrs} title="${esc(x.title ?? x.name)}">${esc(one)}</button>`;
  }
  const head = x => `<span class="menu-choice-name">${esc(x.name)}</span>${x.detail ? `<span class="menu-choice-detail">${esc(x.detail)}</span>` : ''}`;
  const rows = items.map(x => (x.ways?.length
    ? `<div class="menu-choice menu-ways"${x.title ? ` title="${esc(x.title)}"` : ''}>${head(x)}<span class="menu-ways-row">${x.ways.map(w => `<button type="button" class="menu-item menu-way" ${w.attrs}>${esc(w.name)}</button>`).join('')}</span></div>`
    : `<button type="button" class="menu-item menu-choice" ${x.attrs}${x.title ? ` title="${esc(x.title)}"` : ''}>${head(x)}</button>`));
  return `<details class="menu choose${extra}"${key ? ` data-keep-open="${esc(key)}"` : ''}><summary class="button secondary">${esc(label)}</summary><div class="menu-list">${rows.join('')}</div></details>`;
}

/**
 * The live session profiles of a project, each named apart: a profile of the settings by its own name (without a
 * trailing "(tool)", said in its detail), an automatic one by its tool; then its tool, model and blocks.
 * toolName, shortModel: ui/app.js's.
 */
export function profileItems(profiles, { t, esc, toolName, shortModel }) {
  return profiles.map(p => {
    const tool = toolName(p.tool);
    const own = String(p.name ?? p.id).replace(new RegExp(`\\s*\\(${tool}\\)$`), '');
    const blocks = p.blocks?.length ?? 0;
    return {
      attrs: `data-session-open="${esc(p.id)}"`,
      name: p.auto || !own ? tool : own,
      detail: [p.auto ? '' : tool, p.model ? shortModel(p.model) : '', p.auto ? t('automatic, in your clone') : blocks ? t('{count} {count:block|blocks} of the prompt builder', { count: blocks }) : ''].filter(Boolean).join(' · '),
      title: [p.name, ...(p.blocks ?? [])].filter(Boolean).join(' · '),
    };
  });
}

/** Keys in an open menu: Escape closes it and gives the focus back to its button; the arrows go from item to item. */
export function menuKey(event) {
  const menu = event.target?.closest?.('details.menu[open]');
  if (!menu) return;
  if (event.key === 'Escape') {
    menu.open = false;
    menu.querySelector('summary')?.focus();
    event.preventDefault();
    event.stopPropagation(); // the focus mode and the panels' own Escape stay as they are
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const items = [...menu.querySelectorAll('.menu-item:not(:disabled)')];
  if (!items.length) return;
  const at = items.indexOf(event.target.closest('.menu-item'));
  const step = event.key === 'ArrowDown' ? 1 : -1;
  items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length].focus();
  event.preventDefault();
}
