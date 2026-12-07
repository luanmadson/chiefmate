# The archive of projects set aside

[before-after.html](before-after.html): the captures side by side, with numbered marks.

## Why

A project hibernated or retired (src/standing.mjs) stopped working and stopped alerting, but its things stayed in every screen: its tab in More, its runs in the queue's counts, its board items among the active work, its deliveries mixed with old ones behind "Show all", its old pause in the Focus line. The owner had to read past them on each screen.

## What changed

- Everything of a project set aside leaves each screen's default view for one folded section at the screen's end, "Arquivados (N)", opened by "Mostrar arquivados" (ui/archive.js). Where the screen already has an "Arquivados" of its own (Planning's board filter, In progress's notices), it is "De projetos arquivados (N)".
- Inside, the things stay whole: a delivery or a card keeps Approve and Discard, a mission its Run now, a board item its controls. Each carries its project's badge, "Hibernado" or "Desativado", which tells since when and why on a tap.
- The counts (the menu's marks, the title, the status bar, the queue, the top's "N pausados") leave them out.
- A mission suspended on its own in an active project stays in place, with a "Suspensa" badge.
- Reactivated (`project-reactivate`), the project's things are back in every screen's default view.

## How it was checked

`node scripts/phone-keyboard/run.mjs --screens archive --phones small,laptop` (the flow returns `problems`: none), and the sideways check of the wide scene, which now has a hibernated project, on the screens with the section open.
