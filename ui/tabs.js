// A project's situation in the menu and on Projects: its mark (never the color alone: the word goes with it), what
// waits with no hurry, and the projects in blocks by the owner's sections. Who is in focus is the server's reading
// (focusGroup in src/pulse.mjs). Tested in scripts/unit.mjs.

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

/** What waits with no hurry, in words: the discreet needs (counted in Needs you) and the board's items waiting for you. */
export const discreet = (p, t) => [
  p.needs.quiet ? [t('In Needs you, no hurry: {count}', { count: p.needs.quiet }), p.needs.quiet] : null,
  p.board ? [t('On the board, waiting for you: {count}', { count: p.board }), p.board] : null,
].filter(Boolean);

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

