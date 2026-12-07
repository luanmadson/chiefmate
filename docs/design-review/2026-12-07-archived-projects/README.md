# The archive of projects set aside: its look

**[before-after.html](before-after.html)** shows each screen before and after, on a phone at 360 px and on a computer at 1366×768, with numbered marks (dashed red: the problem; green: the change).

## Why

Before, a hibernated or retired project's things sat among the active work with nothing to tell them apart: the newspaper set aside opened **Needs you** in amber, kept a tab at the top asking for the owner, counted among the paused projects, and its weekly mission kept a brass **Run now** between the active ones. Only a "(hibernado)" in a mission's name gave it away.

The archive section (ui/archive.js) moved them out of the default view. This review gives that section and what it holds a look of its own, so that the owner tells at a glance what is active and what is set aside, on every screen.

## What changed

- **The folded section**: one quiet line at the end of the screen, **Archived (N)** in the app's section label style, **Show archived ▾** on the right, a grey rule on its left and no panel of its own. It never competes with the blocks above it. In **More**'s list it reads as one more area heading.
- **Opened, everything in it is switched off**: drawn in grey (`filter: grayscale(1)`, which keeps each color's lightness), the text one step dimmer (`--text` becomes `--muted`, `--strong` becomes `--text`: every text still passes WCAG AA on the panel), portraits at 60%, brass buttons outlined, no amber card, no highlighted board row, no alert color. Its buttons still work.
- **The badge**: the app's tag (monospaced, uppercase, a thin border), **Hibernado** or **Desativado** in neutral; a tap opens since when and why, under a brass rule. **Suspensa**, on a mission suspended in an active project, is the only one in color (amber), since it sits among active work; that mission's name and facts are dimmed. On a phone the badge's tap area is 44 px tall without making the badge any larger.
- **Planning**: the section's items are grouped under each project's name and badge, so the state is said once per project instead of once per row.
- **Radar**: an idea that became a project set aside shows the badge beside the project's link.
- **Deliveries**: the line on what is left out of the list named "hibernating projects" even when none was among them; it names them only on an archived project's own filter now.
- **The project's page**: the badge sits beside the name, on the same line.

## How it was checked

- `node scripts/phone-keyboard/run.mjs --screens archive --phones small,laptop` (the `archive` scene: made-up projects, a neighborhood newspaper hibernated, a trade fair retired, a lab's report suspended on its own): `problems` empty on both. It checks each screen's default view and its section, the project page's badge and the newspaper back after `project-reactivate`.
- The befores: `--screens archive-legacy --app-from <git archive of origin/main>`, the same made-up data written the old way.
- `--screens width --phones small` on Planning, Missions, In progress, Crew and **More**'s list with their archive open (the wide scene: a hibernated project with a long one-word name and a long reason): nothing scrolls sideways at 360 px. It caught two faults of this change, both fixed: Planning's project rows kept the long name on one line, and in Crew an opened badge squeezed the header's other text (it now takes a line of its own).
- Contrast: `--muted` (#8a93a0) on the panel (#101318) is about 6:1; the badge's text is `--text` (#d7dbe1).
- `npm run check`, `npm run smoke` and `npm test` pass.

It replaces the earlier review of the same section (`2026-12-07-archive`), whose afters showed the section before this look.
