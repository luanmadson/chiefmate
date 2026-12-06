# Project areas: one block apart, wherever projects are listed

The owner wants the projects of one area to show together in the app, so that at a glance, on the computer and on the phone, the personal or leisure projects are one block apart from the work ones. The setting `project_sections` already said which projects go together (each project's `section` in the state, `src/sections.mjs`), but no screen used it: the area's projects stayed scattered among the others in the tabs, More, the Focus panel, the Projects page, Crew and the project lists.

Now each place that lists projects side by side shows the projects with no area first, as before, then each area under its name, in the order the setting lists them. Only how the lists are drawn changes: each project keeps its own page, crew, memory and runs, and none gains a team lead. With no `project_sections` setting, every screen is exactly as it was.

- **The project tabs.** The tabs still show only what is active. When an active project belongs to an area, its tab goes after the others, behind a line and the area's name in capitals (**CASA E LAZER**). When one of the area's projects needs the owner, the area's block comes first (a block with something urgent first of all), so a grouped project that needs the owner is never further away than before, and never hidden in More.
- **More's list.** The projects with no area first, then the area's name over its rows, kept in sight while the list scrolls.
- **The Focus panel.** The area's cards under a heading: its name, how many projects, a line to the end. **Foco em…** lists the area's projects under its name. On a phone the folded line says it too: "1 trabalhando · 1 pausado · 4 em Casa e lazer".
- **The Projects page.** A heading row with the area's name and count, then its projects, each part still the largest in memory first.
- **Crew.** The area's org charts under its name, after the others; on a phone, its crews' lines under its name.
- **Planning and the task form.** The project lists (Planning's filter, the new item's project, an item being edited, the task's project) put the area's projects in a group of its name.

Open [before-after.html](before-after.html) for the pairs with numbered marks (dashed red: a problem; green: the change).

Made-up data: twelve made-up projects, four of them in the made-up area "Casa e lazer" (Horta do quintal, Aulas de piano, Blog de receitas, Convite da festa), with a live session on the owner's turn in one of them and, for the "needs you" captures, a question of the manager about it (`scripts/phone-keyboard/seed.mjs`, `projects` scene; variant `section-needs`). Computer 1366×768 (`laptop`), phones 360×780 (`small`) and 390×844 (`iphone`), the interface in Brazilian Portuguese.

Captures: `node scripts/phone-keyboard/run.mjs --screens sections --phones laptop,small,iphone --prefix after`; the before with `--app-from` a `git archive` of the branch before this change (`--prefix before`).

| Where | Before | After |
|---|---|---|
| Project tabs | The area's active project among the work tabs | The work tabs first; then a line, the area's name and its tabs; the area's block first when one of its projects needs the owner |
| More | By latest activity, all mixed | The projects with no area first, then the area's name over its rows |
| Focus panel | Twelve cards in the settings' order | The area's cards under a heading with its name and count; **Foco em…** lists them under its name; the phone's folded line says "4 em Casa e lazer" |
| Projects page | One list, the largest in memory first | A heading row for the area; each part still the largest first |
| Crew | The org charts in the settings' order | The area's charts under its name, after the others |
| Planning, task form | One flat list of projects | The area's projects in a group of its name |

Places looked at and left as they are, on purpose:

- **Deliveries' project chips**: ordered by what is new for the owner, then by name; grouping would move the new ones down.
- **Usage by project**: the largest consumer first, which is what that list is for. A subtotal per area there is proposed on the board instead.
- **Needs you and the board's table**: ordered by urgency and priority; the board's project filter is grouped instead.

Checks: nothing scrolls sideways at 360 and 390 px (`node --test scripts/phone-width.test.mjs`, the wide scene's area with a long unbroken name included); the area's name in the strip is cut with an ellipsis (its whole name in the tooltip and to a screen reader), never pushing the page wider. The area's name is drawn in the text's color (`--text`, 12.7:1 or more on the app's grounds), its count and the name in **Foco em…** in `--muted` (5.7:1 or more); no new tap target was added, so the 44 px rule is unchanged.
