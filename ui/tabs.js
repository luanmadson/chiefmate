// The project tabs at the top and More's list (drawProjectStrip in ui/app.js): which projects have a tab, in what order,
// and their HTML. Who is in focus is the server's reading (focusGroup in src/pulse.mjs, each project's "group"); here
// only the order and the look. Tested in scripts/unit.mjs.

// Each state's mark, in line art on a 12 px grid; never the color alone: the tab also says it in words.
export const TAB_MARKS = {
  needs: '<rect x="1.5" y="1.5" width="9" height="9" fill="currentColor"/><path d="M6 3.4v3.6M6 8.2v.6" stroke="var(--on-accent)" stroke-width="1.5"/>',
  yours: '<path d="M1.8 3.2 4.8 6l-3 2.8M6.4 9.2h4" fill="none" stroke="currentColor" stroke-width="1.4"/>',
  working: '<circle cx="6" cy="6" r="3.6" fill="currentColor"/>',
  queued: '<path d="M1.5 3.2h9M1.5 6h9M1.5 8.8h5.5" fill="none" stroke="currentColor" stroke-width="1.3"/>',
  paused: '<path d="M4 2.2v7.6M8 2.2v7.6" fill="none" stroke="currentColor" stroke-width="1.7"/>',
  cooled: '<path d="M1.8 3.2 4.8 6l-3 2.8M6.4 9.2h4" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  idle: '<rect x="3" y="3" width="6" height="6" fill="none" stroke="currentColor" stroke-width="1.2"/>',
};
/** In an urgent count: a triangle, so it is not told from a brass one by the color alone. */
const URGENT_MARK = '<svg viewBox="0 0 12 12" width="10" height="10"><path d="M6 1 11.4 10.8H.6Z" fill="currentColor"/><path d="M6 4.4v3.1M6 8.5v1" stroke="var(--urgent)" stroke-width="1.3"/></svg>';

/** How long the tabs keep their places after the owner's last move over them. */
export const REACH_MS = 4000;

/**
 * The pulse's projects (the latest activity first) as the strip shows them: "focus", the urgent first; "queued";
 * "current", the project on screen when it has no tab otherwise; "more", the rest, with no tab.
 */
export function tabGroups(projects, current = null) {
  const of = group => projects.filter(p => p.group === group);
  const focus = of('focus');
  return {
    focus: [...focus.filter(p => p.needs.urgent), ...focus.filter(p => !p.needs.urgent)],
    queued: of('queued'),
    current: of('rest').filter(p => p.id === current),
    more: of('rest').filter(p => p.id !== current),
  };
}

/**
 * The same groups while the owner reaches for one, so nothing moves under the pointer. "places": what was drawn, each
 * group's ids. With "tabs" held, each tab keeps its place and the new ones come last; with "list" held (More is open),
 * so do its rows, even of a project that has a tab meanwhile. What each one says is always of now.
 */
export function heldGroups(projects, groups, places, { tabs = false, list = false } = {}) {
  if (!places || !(tabs || list)) return groups;
  const by = new Map(projects.map(p => [p.id, p]));
  const same = ids => ids.map(id => by.get(id)).filter(Boolean);
  const out = { ...groups };
  if (tabs) {
    const there = new Set([...places.focus, ...places.queued, ...places.current]);
    const fresh = [...groups.focus, ...groups.queued, ...groups.current].filter(p => !there.has(p.id));
    Object.assign(out, { focus: same(places.focus), queued: same(places.queued), current: [...same(places.current), ...fresh] });
    const shown = new Set([...out.focus, ...out.queued, ...out.current]);
    out.more = groups.more.filter(p => !shown.has(p));
  }
  if (list) out.more = [...same(places.more), ...out.more.filter(p => !places.more.includes(p.id))];
  return out;
}

/** What waits with no hurry, in words: the discreet needs (counted in Needs you) and the board's items waiting for you. */
export const discreet = (p, t) => [
  p.needs.quiet ? [t('In Needs you, no hurry: {count}', { count: p.needs.quiet }), p.needs.quiet] : null,
  p.board ? [t('On the board, waiting for you: {count}', { count: p.board }), p.board] : null,
].filter(Boolean);

const markSvg = mark => `<svg class="ptab-mark" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">${TAB_MARKS[mark]}</svg>`;

/** A tab. look: [its mark, its short word, the whole sentence]; what needs you is a solid count, what has no hurry an outlined one. */
export function tabHtml(p, [mark, word, sentence], { current = false, esc }) {
  const { count, quiet, urgent } = p.needs;
  const solid = count ? `<span class="ptab-count"${urgent ? ' data-urgent' : ''} aria-hidden="true">${urgent ? URGENT_MARK : ''}${count}</span>` : '';
  return `<a class="ptab" href="#project/${encodeURIComponent(p.id)}" data-tab-project="${esc(p.id)}" data-state="${p.state}" data-group="${p.group}" data-mark="${mark}"${urgent ? ' data-urgent' : ''}${current ? ' aria-current="page"' : ''} aria-label="${esc(sentence)}" title="${esc(sentence)}">
      ${markSvg(mark)}
      <span class="ptab-text" aria-hidden="true"><span class="ptab-name">${esc(p.name)}</span><span class="ptab-state">${esc(word)}</span></span>${solid}${quiet ? `<span class="ptab-quiet" aria-hidden="true">${quiet}</span>` : ''}
    </a>`;
}

/** A project in More's list: its name, its state in words, what waits with no hurry (the number outlined) and its latest activity ("when"). */
export function moreRow(p, [mark, word, sentence], { when = '', t, esc }) {
  const label = when ? `${sentence}; ${t('last activity {when}', { when })}` : sentence;
  const quiet = discreet(p, t).map(([text, count]) => {
    const at = text.lastIndexOf(String(count)); // the number is the text's last one
    return `<span class="pmore-quiet">${esc(text.slice(0, at))}<span class="ptab-quiet">${count}</span>${esc(text.slice(at + String(count).length))}</span>`;
  }).join('');
  return `<li><a class="pmore-row" href="#project/${encodeURIComponent(p.id)}" data-tab-project="${esc(p.id)}" data-state="${p.state}" data-mark="${mark}" aria-label="${esc(label)}" title="${esc(label)}">
      ${markSvg(mark)}
      <span class="pmore-text" aria-hidden="true"><span class="pmore-name">${esc(p.name)}</span><span class="pmore-state"><span class="pmore-word">${esc(word)}</span>${quiet}</span></span>${when ? `<span class="pmore-when" aria-hidden="true">${esc(when)}</span>` : ''}
    </a></li>`;
}

/** Nothing in focus: a calm line where the tabs would be (its second part gives way on a phone). */
export const noneHtml = (t, esc) => `<span class="pstrip-none">${esc(t('Nothing active now'))}<span class="pstrip-none-more">${esc(t('A project shows up here when you or the crew work on it.'))}</span></span>`;

/**
 * A project list ordered by section (a project's "section" from the owner's setting project_sections: { id, name, index, at }).
 * The projects with none keep their order and come first, as today; then each section in the setting's order, its
 * projects in the list's order, or in the setting's with { within: 'setting' }. No section anywhere: the list as it is.
 */
export function bySection(projects, { within = 'list' } = {}) {
  if (!projects.some(p => p.section)) return projects;
  const sectioned = projects.filter(p => p.section);
  const rank = new Map(projects.map((p, i) => [p, i]));
  sectioned.sort((a, b) => a.section.index - b.section.index || (within === 'setting' ? a.section.at - b.section.at : 0) || rank.get(a) - rank.get(b));
  return [...projects.filter(p => !p.section), ...sectioned];
}

/** The same list in blocks: [{ section: null | { id, name, index }, projects }], the ungrouped block first (when it has any). */
export function sectionBlocks(projects, options) {
  const blocks = [];
  for (const p of bySection(projects, options)) {
    const id = p.section?.id ?? null;
    const last = blocks.at(-1);
    if (last && (last.section?.id ?? null) === id) last.projects.push(p);
    else blocks.push({ section: p.section ? { id: p.section.id, name: p.section.name, index: p.section.index } : null, projects: [p] });
  }
  return blocks;
}

const SEP = '<span class="pstrip-sep" aria-hidden="true"></span>';

/**
 * The strip's tabs (the groups of tabGroups/heldGroups but More's), "tab" drawing one. No tab of a section: as always,
 * the focus (or "Nothing active now"), then the queued ones and the one on screen after a gap. Else in blocks, one per
 * section, its name before its tabs, each block's focus, queued and current apart as above; the projects with none
 * first, then the sections in the setting's order, but a block with something urgent comes first and one with what
 * needs the owner next, so a project that needs the owner is never further than without the sections. "held": the
 * blocks' order drawn last, kept while the owner reaches for a tab (a new block comes last); "placed": the ids drawn last
 * (with "held"), so a tab new since then comes after the blocks. Returns { html, order }.
 */
export function stripTabs({ focus, queued, current }, tab, { t, esc, held = null, placed = null }) {
  const tabs = list => list.map(tab).join('');
  const shown = [...focus, ...queued, ...current];
  if (!shown.some(p => p.section)) {
    const then = [queued, current].filter(list => list.length).map(list => `${SEP}${tabs(list)}`).join('');
    return { html: (focus.length ? tabs(focus) : noneHtml(t, esc)) + then, order: [] };
  }
  const key = p => p.section?.id ?? '';
  const keys = [...new Set(bySection(shown).map(key))];
  const rank = k => {
    const ps = shown.filter(p => key(p) === k);
    return ps.some(p => p.needs.urgent) ? 0 : ps.some(p => p.needs.count) ? 1 : 2;
  };
  const natural = keys.map((k, i) => [k, rank(k), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([k]) => k);
  const order = held ? [...held.filter(k => keys.includes(k)), ...natural.filter(k => !held.includes(k))] : natural;
  // held: a tab that is new since the last drawing goes after all the blocks (its section's name again), so none moves
  const isNew = p => !!placed && !placed.has(p.id);
  const lastKey = order.at(-1);
  const apart = p => isNew(p) && key(p) !== lastKey;
  const block = (k, i, keep) => {
    const parts = [focus, queued, current].map(list => list.filter(p => key(p) === k && keep(p))).filter(list => list.length).map(tabs).join(SEP);
    if (!parts) return '';
    if (!k) return (i ? '<span class="pstrip-section" aria-hidden="true"></span>' : focus.length ? '' : SEP) + parts;
    const { name } = shown.find(p => key(p) === k).section;
    return `<span class="pstrip-section" title="${esc(name)}">${esc(name)}</span>${parts}`;
  };
  const html = order.map((k, i) => block(k, i, p => !apart(p))).join('') + order.map(k => block(k, 1, apart)).join('');
  return { html: (focus.length ? '' : noneHtml(t, esc)) + html, order };
}

/** More's rows ("row" drawing one): as always with no section; else the projects with none first, then each section under its name. */
export function moreRows(more, row, { esc }) {
  if (!more.some(p => p.section)) return more.map(row).join('');
  return sectionBlocks(more).map(({ section, projects }) => (section ? `<li class="pmore-section">${esc(section.name)}</li>` : '') + projects.map(row).join('')).join('');
}
