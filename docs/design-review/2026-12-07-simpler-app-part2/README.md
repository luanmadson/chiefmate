# A simpler app, part 2: the look of the applied cuts

The owner approved cuts 1 to 7 and 9 to 12 of [the part 2 proposal](../2026-12-06-simpler-app/proposal.md); they are applied on this branch. Cut 8 (Audience in the menu only once a site is set) is left for later. This record is the look check of the result: every changed screen walked in headless Edge at 1366×768 and at 360×780, what was fixed, and what was seen and left as it is.

The captures below are "after" screens of the real app, with made-up data (a clothing shop project; its clone shown as `D:\loja`). The screens are in Portuguese, as the app is. Green marks carry the number of the cut.

| Cut | Where it lands now | Capture |
|---|---|---|
| 1–5 | A project has five tabs: At a glance, Live, Tasks and history, Files, Context | [after-page-desktop.png](after-page-desktop.png), [after-page-phone.png](after-page-phone.png) |
| 1 | The team: the Crew section, opened on the project | — |
| 2 | The lead's conversation pinned first in Live, its open requests above it | [after-charge-desktop.png](after-charge-desktop.png) |
| 3 | More → "Talk to the manager about it" opens the Conversation with an "About: &lt;project&gt;" tag on the box | [after-manager-tab-desktop.png](after-manager-tab-desktop.png) |
| 4, 12 | The Builder section with the project chosen; the builder's source panel lives only there | [after-builder-tab-desktop.png](after-builder-tab-desktop.png) |
| 5 | Planning, filtered by the project | [after-planning-tab-desktop.png](after-planning-tab-desktop.png) |
| 6 | At a glance: five cards (with Deliveries) and one Details fold | [after-page-desktop.png](after-page-desktop.png), [after-glance-phone.png](after-glance-phone.png) |
| 7 | In progress: Now / History; the side menu has no Log item | [after-log-desktop.png](after-log-desktop.png) |
| 9 | New session menu, each profile "In the app" or "In a window" (the window only on the computer Chiefmate runs on) | [after-newsession-desktop.png](after-newsession-desktop.png) |
| 10 | Work now with an arrow that lists the crew (only with more than one agent), opened as a centered dialog | [after-actions-open-desktop.png](after-actions-open-desktop.png) |
| 11 | In progress's right column: one block with the manager, the tool and the version | [after-side-desktop.png](after-side-desktop.png) |
| 12 | Crew: "Give a task" on each member, instead of the Assign a task form | [after-crew-give-desktop.png](after-crew-give-desktop.png) |

## Fixed in this check

Commits `f775c5f` and `d99a1cd`, all in `ui/style.css`:

1. At a glance's five cards fit in one row at 1366 px (they wrapped one card to a second row).
2. A long word in a notice wraps instead of running under its buttons.
3. A long title in In progress's History tab stays in its column.
4. A project's history table, with its new "Reviewed by" column, fits the page on a phone.
5. On a phone, the note under a project's More menu reads whole; the two-line clamp applies only to the project's description.
6. In Work now's list, the "Default" mark sits at the right of the agent's row, not against the name.

## Seen and left as it is

- At a glance's Deliveries card counts new deliveries; its Details line counts those waiting for the owner. Both are right, but the two numbers can differ.
- On a phone, the manager's context stays inside In progress's block (on the computer it moved to the Conversation's header).
- At 360 px the project's tab strip still scrolls sideways inside itself: "Context" starts off screen. Five tabs fit only with a smaller font.
- From before: the Builder's block names are cut without "…", and some role descriptions on Crew are in English.

## Checks

- `node scripts/phone-keyboard/run.mjs --screens width --phones small` (every screen at 360 px, as it opens and with every block open): no screen scrolls sideways, the same as the main branch.
- `npm run check`, `npm run smoke` and `npm test` pass.
- A Portuguese before-and-after presentation of the eleven cuts went to the owner outside the repository.
