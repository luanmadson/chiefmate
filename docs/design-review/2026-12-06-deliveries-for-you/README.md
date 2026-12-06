# Deliveries: only what is yours by default

[before-after.html](before-after.html): the captures side by side, with numbered marks.

## Why

Deliveries listed everything the crew ever wrote: step reports and task notes, Chiefmate's own internal documents, conflict fixes and other PRs already merged, older results of the same routine, and every file of a project put to rest (its missions have no days). On a real install that was 312 deliveries, most of them nothing the owner had to read or decide, so the few that mattered (a study, a legal opinion, a PR waiting for a merge) were lost among them.

## What changed

- **By default, the list shows only what is the owner's to read or decide.** A delivery is set aside (never deleted) when it is:
  - from a **resting project**: one with missions, none of them with days;
  - an **older result**: not the newest of its group (project + mission or routine + file or run);
  - a **merged PR or branch** with no file (conflict fixes, finished work); routine runs stay;
  - a **task note**: under a `tarefas/` or `tasks/` folder, unless it asks for something (`needs`) and is at most 7 days old;
  - the **review of merged work**: under `design-review/`, `antes-depois/` or `before-after/`, once merged;
  - **Chiefmate's internal document**: merged, in Chiefmate's own project.
  A PR still waiting for a decision is never set aside.
- **Show all** (beside Mark all as read) brings everything back; each set-aside row says why ("Set aside: already merged") and a line above the list counts them. The choice lasts the visit.
- **Counts and the menu badge** count only what is shown by default; set-aside rows never show as new.
- **Mark all as read** marks only the rows shown when something is hidden.
- **The project panel** follows the same rule; when everything there is set aside, it says so with "See all deliveries".
- The CLI `deliveries` line adds `(set aside: <reason>)`.

## Numbers

On the real data (312 deliveries): **104 shown by default**, 208 set aside (78 merged, 47 task notes, 37 resting project, 33 reviews of merged work, 8 older results, 5 internal documents). Show all shows the 312.

In the seeded captures: 12 rows and 11 new before; 7 rows and 6 new after; Show all, 12 rows with 5 marked. Nothing scrolls sideways at 360 px.

## Checks

- `scripts/unit.mjs`: "deliveries: only what is the owner's to read or decide by default" (17 entries, 9 shown, every reason) and the kinds test (nothing set aside there).
- `node scripts/phone-keyboard/run.mjs --screens deliveries --phones laptop,small --prefix after` captures these screens and reports `shown`, `all`, `aside` and the sideways scrolling.
