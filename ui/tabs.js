// Which projects have a tab at the top, and in what order (drawProjectStrip in ui/app.js). Who is in focus is the
// server's reading (focusGroup in src/pulse.mjs, each project's "group"); here only the order. Tested in scripts/unit.mjs.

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
