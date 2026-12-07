# A simpler app: one New session control, and short explanations with the rest on a tap

[before-after.html](before-after.html) shows each change side by side, on the computer (1366×768) and on a phone (360×780), with made-up data.

## Why

The owner asked for a simpler Chiefmate: fewer buttons that repeat each other and shorter texts on every screen, on the computer and on the phone, without removing any function or information. This is the visual part of that request; an earlier step of the same change (commit `cc810b2`) already made the notices band show one notice at a time and let older notices leave it, and said the work going on and the usage once each.

Two things weighed most:

- **A row of buttons that look the same.** A project with two live session profiles of the same tool showed two buttons both called "New session: Claude Code", plus one for Codex: nothing told them apart.
- **Long explanations at the top of sections and panels.** One or two long lines (some over 400 characters) before the content itself, read once and skipped ever after.

## What changed

- **One New session control** (the project's **Live** tab): with one profile, one button that opens it; with several, one **New session** button that opens a menu naming each profile (its own name, its tool, model and blocks of the prompt builder; an automatic profile by its tool, "automatic, in your clone"). The menu is the app's own (`details.menu`): a tap, a click, Enter or Space opens it, the arrows move between its items, Escape closes it and gives the focus back to the button. On a phone it takes the full width. Without a clone of the owner's, the button shows disabled with the reason as its tip, as the buttons did. `ui/choose.js`.
- **Help on tap, one pattern for every screen** (`ui/help.js`): a long explanation becomes one plain line with a small **?** after it; a tap (or Enter) opens the rest, in the same words, and closes it. It is a `<details>`, so it needs no script, a screen reader hears a button that expands, and it stays open when its place is drawn again.
  - The headers of Needs you, Planning, Radar, Missions, Crew, Projects, Deliveries, Instructions, Prompt builder and Audience, and the project's Manager tab.
  - The panels: the Live tab with no session, In progress's live sessions, the decisions' history, the ranks, the calls' settings, the Claude accounts, the limits, the spending pace, the autopilot's limits, the browsers, the processes on the computer, the project's sessions, the Context tab (its top, its form and the push of the main branch), the claude.ai reader and the free resets.
  - On a phone, the sections' headers stay hidden as before, but In progress and Planning keep their one line (now shorter).
- **Nothing removed.** Every sentence that left the first line is in the part that opens on a tap. The Portuguese texts follow the same split.

## Checks

- `npm run check`, `npm run smoke`, `npm test`; unit tests for `helpHtml`, `choiceHtml`, `profileItems` and `menuKey` (`scripts/unit.mjs`); the smoke test fetches both files and checks the phone's rules.
- `node scripts/phone-keyboard/run.mjs --screens width --phones small` (every screen at 360 px, as it opens and with every block open), on this branch and on the main branch: no screen scrolls sideways on either; the same two screens not reached on both (the Deliveries list and a delivery's files, of the scene's own). Two new screens: **project, live, the New session menu** and **planning, its help open**; the wide scene gives the shop two profiles of its own.
- `--screens project-tabs,live-session,keyboard-states --phones small` (the keyboard open, the pinch zoom): the same measurements on both branches.
- Not done: a real phone; the menu read by a real screen reader.

## Part 2: what to cut or merge

[proposal.html](proposal.html) and [proposal.md](proposal.md): an inventory of every screen, tab and menu item, and twelve numbered proposals to cut or merge whole functions, each saying what goes, where it moves and what is lost, with before and after on the computer and the phone (today's captures, `today-*.png`, beside static mockups). The owner approved 1 to 7 and 9 to 12, now applied; 8 waits. The look of the applied cuts: [2026-12-07-simpler-app-part2](../2026-12-07-simpler-app-part2/README.md).

[before-after-part2.html](before-after-part2.html) (also [before-after-part2.pdf](before-after-part2.pdf), A4 landscape, its first page a clickable index) shows the twelve proposals on the app's own screens: for each, the screen today beside the same screen changed in the page for the capture, on the computer (1366×768) and the phone (360×780), with the page as a whole first. Marks are numbered by proposal: red dashed for what goes, green for where it lands. Made-up data (a clothing shop project), the screens in Portuguese; a tall phone capture prints as two halves side by side. Captures: `p2-before-*.png`, `p2-after-*.png`. They were taken from a temporary copy of the app with the phone checks' tools (`scripts/phone-keyboard`: the seeded data, the stand-in for the remote access, headless Edge), changing the page in the browser before each "after"; the app's code is unchanged.
