// Sections: the owner's way to list some projects together (setting project_sections, read in src/sections.mjs; each
// project's "section" is { id, name, index, at }). Only how the app's lists are drawn: each project keeps its own page,
// crew and memory. With no section anywhere each function gives the list as it was without them. The strip's own
// drawing is in ui/tabs.js (stripTabs, moreRows). Tested in scripts/unit.mjs.

/**
 * Items in blocks by their project's section ("sectionOf": an item → its section or nothing): [{ section, items }].
 * The items with none first, in their order; then each section in the setting's order, its items in the order the
 * setting lists its projects ("within: 'list'": in the list's order, as a list sorted by size). No section: one block.
 */
export function groupBySection(items, sectionOf, { within = 'setting' } = {}) {
  const of = new Map(items.map(item => [item, sectionOf(item) ?? null]));
  if (!items.some(item => of.get(item))) return [{ section: null, items }];
  const rank = new Map(items.map((item, i) => [item, i]));
  const grouped = items.filter(item => of.get(item)).sort((a, b) => {
    const [x, y] = [of.get(a), of.get(b)];
    return x.index - y.index || (within === 'setting' ? x.at - y.at : 0) || rank.get(a) - rank.get(b);
  });
  const free = items.filter(item => !of.get(item));
  const blocks = free.length ? [{ section: null, items: free }] : [];
  for (const item of grouped) {
    const section = of.get(item);
    const last = blocks.at(-1);
    if (last?.section?.id === section.id) last.items.push(item);
    else blocks.push({ section, items: [item] });
  }
  return blocks;
}

/** A section's heading over its projects: its name, as the owner wrote it (never translated), and how many they are. */
export const areaHead = (section, count, { t, esc, tag = 'h3' }) =>
  `<${tag} class="area-head" data-section="${esc(section.id)}"><span class="area-name">${esc(section.name)}</span><span class="area-count">${esc(t('{count} {count:project|projects}', { count }))}</span></${tag}>`;

/** A select's projects ("options": [[project id, its <option>]]): those with no section as they are, each section's in an <optgroup> of its name. */
export const optionGroups = (options, sectionOf, { esc }) => groupBySection(options, ([id]) => sectionOf(id))
  .map(({ section, items }) => (section ? `<optgroup label="${esc(section.name)}">${items.map(([, html]) => html).join('')}</optgroup>` : items.map(([, html]) => html).join('')))
  .join('');
