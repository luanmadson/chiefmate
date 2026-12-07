# A simpler app, part 2: what to cut or merge (a proposal, not applied)

Part 1 of the owner's request for a simpler app is applied in this change (notices that age and show one at a time, state said once, one New session control, short texts with the rest on a tap; see [before-after.html](before-after.html)). Part 2 is whole tabs, menu items and panels that could go or merge; each item below stands alone.

**Status:** the owner approved 1 to 7 and 9 to 12, now applied (the README describes each new place); 8 (Audience in the menu only once set up) is not applied.

[proposal.html](proposal.html) has the full inventory of every screen, each proposal with before and after on the computer and the phone (today's captures beside static mockups with made-up data), and the merges not proposed. [before-after-part2.html](before-after-part2.html) (and [its PDF](before-after-part2.pdf)) shows each of the twelve on the app's own screens instead: the real screen today beside the same screen changed in the page for the capture, numbered as below.

Rules every proposal follows: each thing gets one home (what spans projects lives in the side menu, what belongs to one project in its tabs; a tab that only copies a section becomes a link to it), nothing is lost without saying so, and every address keeps opening the place its content moved to.

Use was read from what each feature holds; the app keeps no record of clicks or visits.

## The proposals, by gain

| # | Proposal | Goes | Moves to | Lost |
|---|---|---|---|---|
| 1 | The project's **Crew** tab folds away | The tab | The team: Crew section, opened on the project; its sessions: Live; "who reviewed each run": Tasks and history | Seeing the team without leaving the project page |
| 2 | **Team lead / In charge** tab joins **Live** | The tab | Live: the lead's conversation pinned first, its open requests above it | A tab of its own for one conversation |
| 3 | The project's **Manager** tab folds away | The tab | The Conversation, with an "About &lt;project&gt;" tag on the box | Writing to the manager with the project page on screen |
| 4 | The project's **Builder** tab folds away | The tab | The Builder section with the project chosen (`#builder/<id>`) | The project's tabs on screen while building |
| 5 | The project's **Planning** tab becomes a link | The tab's copy of the board | Planning, filtered by the project | The project's header above its list |
| 6 | **At a glance**: one summary instead of three | "Open matters" line, separate Deliveries panel, process table | The cards (with a Deliveries card) and one Details fold; processes: Projects | The processes' command lines on the project page |
| 7 | **Log** becomes In progress's second tab | A side menu item | In progress: Now / History (`#log` kept) | A menu item of its own |
| 8 | **Audience** in the menu only once a project has a site set | A menu item while it would be empty | Nothing; address and README stay | Finding the feature from the menu before setup |
| 9 | Project's **More** menu drops its four session items | "Live session: …", "Open in an external window: …" | New session menu, with "In the app / In a window" per profile | One-click start from any tab (now two) |
| 10 | **Work now** and **Work with another agent** become one control | One big button | Work now with a menu of the crew | Nothing; one more tap for another agent |
| 11 | In progress's side column: **Situation** goes, the bridge shrinks | Situation panel; the bridge's crew list | Bottom bar and Usage; each run's block and the Conversation's header; Missions; Crew | All of it on one screen at once |
| 12 | **Crew** section: one task form | "Assign a task" form; the builder's source panel | "Give a task" on each member (the project's Tasks form); Builder's header | Picking agent and project in one form on Crew |

With 1 to 5, a project goes from 10 tabs to 5 (At a glance, Live, Tasks and history, Files, Context). With 7 and 8, the side menu goes from 13 items to 11, and the phone's More list from 8 to 6.

## Not proposed

Needs you inside the Conversation; Radar inside Planning; Deliveries and Log together; Missions inside Planning; Files and Context in one tab; Projects inside Usage or In progress; the project strip without its state words; Tasks and history into Log. The reasons are in [proposal.html](proposal.html).

## Checks

`npm run check`. This proposal itself changed no app code; the cuts were applied afterwards, each with its tests.
