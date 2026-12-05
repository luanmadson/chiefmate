# Design review: talking live with an agent

Talking live with an agent was cramped: a step's conversation sat in a fixed 480 px panel at the right, its live feed taking most of it and the talk a small box under it; a live session sat inside the project's page, under its header and tabs, its conversation 62% of the window's height. On a phone, an agent's long question showed in a small box at the foot of the screen, cut, while the live feed (a long command) and the live conversation's explanation took the room and could not be folded; and a link the agent gave to a comparison page came out as `http://127.0.0.1:4747/...`, which doesn't open on the phone.

Three layouts were proposed, each beside the app as it was; the owner chose **C, the conversation room**, and it is applied to both conversations, a step's and a live session's.

**See it side by side:** [before-after.html](before-after.html) opens in any browser, on a phone too (one column there, the computer's screens panning sideways). Its first part is the app itself with C applied; then the three directions as proposed, each live (CSS only, no script: the agent works, your message waits for a safe point, it answers and waits for you; **Interrupt** works on each screen), on the computer and on the phone.

Made-up data: the shop "Loja virtual", its designer Marina at work on "Frete no checkout", a Work now session with the developer Rui, and the recipe blog's generalist asking which of three layouts to follow.

## The three directions

| | A · Central desk | B · Adjustable side panel | C · Conversation room (chosen) |
|---|---|---|---|
| Computer | A wide sheet (up to 1060 px) in the middle, the app dimmed behind; one column, the step's feed folded into a "Now" line | The side panel at 720 px, its edge dragged (420 px to 80%); the feed on top with a dragged divider | The whole content area: the conversation in the middle at a reading width, a fixed column at its right with the task, what the agent does now and the whole live feed |
| Phone | Full screen; the feed folded into the "Now" line | Full screen; the feed in a band on top, its divider dragged | Full screen; the feed folded under its title (**Show**), the conversation scrolling as one page |
| Gains | Nothing competes with the conversation | The page stays usable beside the conversation | The conversation and what the agent does, each with the whole height |
| Loses | The feed is folded; the page can't be read without closing | At 1366 px the page is cut, still one column | The page under it is covered until you close |

Captures of each: `directions-<a|b|c>-step-desktop.png`, `directions-<a|b|c>-live-desktop.png`, `directions-<a|b|c>-phone-step.png`, `directions-phone-live.png` (the live session is the same on the phone in the three).

## C as applied

- **A step's conversation** (`#agent-panel`, moved into the content area in `ui/index.html`): from 1000 px, a room over the content area (the sections' column stays at the left): its head in two lines, the conversation in the middle (860 px at most) with the field and Send at its foot, the live feed in a 380 px column at the right. From 601 to 999 px, the same room in one column. **Close** and Esc as before.
- **A live session** (the project's Live tab, and the agent in charge's tab): from 1000 px, the same room over the project's page, the conversation in the middle (900 px at most) and at its right the project's other sessions (or who is in charge and its requests). **Back to the project** (new) or Esc, when nothing is written in the field, goes back to the page.
- **An agent's question reads whole.** The step's talk has no box of its own: on a phone the panel scrolls as one page under its head, the field and Send fixed at the bottom; on the computer the conversation's column does. Opened on an open question, the conversation starts at its first line; the question is edged and tinted in brass, its options under it.
- **What explains folds.** The live feed folds under its title (**Show** / **Hide**, remembered): folded at first on a phone or a narrow window, open on a wide screen. The live conversation's line of what happens next folds under **See more**. With a step's room open, a call in the bar above keeps one line (**See more** opens it).
- **Links that open from the phone.** A link to a file or a preview written with this computer's address (`127.0.0.1`, `localhost`, `/api/files/...`) becomes its path, which opens from wherever the app was opened (`appPath` in `ui/afar.js`, tested in `scripts/unit.mjs`); the agent's request in the panel, the call bar and the cards of Needs you now show links.
- **Kept:** Interrupt (both conversations, the phone's beside End), Copy (lighter, with a 44 px tap area on the phone), To the end (above the field when the panel scrolls as a page; not over an open question), dictation, Enter to send, the keyboard rules of the phone.

## Before and after (the app itself)

Captured with [the phone check](../../../scripts/phone-keyboard/README.md): *before* is `main` before this run (`--app-from` an archive of it), *after* this branch. The agent's question is the screen `agent-question` (scene `long-question`, added for this review).

```
node scripts/phone-keyboard/run.mjs --screens agent-question --phones laptop,small,android,iphone --prefix after --out <folder>
node scripts/phone-keyboard/run.mjs --screens task-talk,work-with --phones laptop,small,android,iphone --prefix after --out <folder>
```

| Scene | Phone | Laptop (1366 × 768) | What to check |
|---|---|---|---|
| An agent's long question, opened from the call bar | 360 × 780: [before](app-before-question-small.png) · [after](app-after-question-small.png); iPhone: [before](app-before-question-iphone.png) · [after](app-after-question-iphone.png) | [before](app-before-question-laptop.png) · [after](app-after-question-laptop.png) | Before: only "Qual sigo?" in sight, in a small box at the foot, the feed taking the room; the link reads 127.0.0.1. After: the question from its first line to its options, the link `/api/files/raw?...`. Measured: the question 502 px tall, the room for it 534 px on the small phone (before: 176 px). |
| A step's conversation, the agent waiting for you | [before](app-before-step-small.png) · [after](app-after-step-small.png) | [before](app-before-step-laptop.png) · [after](app-after-step-laptop.png) | The room: the conversation in the middle, the live feed at the right; on the phone the feed folded under **Mostrar**. |
| A live session (Work now) | [before](app-before-live-small.png) · [after](app-after-live-small.png) | [before](app-before-live-laptop.png) · [after](app-after-live-laptop.png) | The session's room over the project's page, **Voltar ao projeto**, the other sessions at the right; the phone as before. |

## The conversations' features (from the generalist's survey, task 1 of this request)

| Feature | Session before | Session after | Step before | Step after |
|---|---|---|---|---|
| Interrupt the answer | yes | yes | **no** | **yes** (new) |
| Attach an image / drag it | yes | yes | no | no (reason 1) |
| Paste a screenshot | yes | yes | no | no (reason 1) |
| To the end | no | **yes** (new) | no | **yes** (new; the live feed too) |
| Copy a message | no | **yes** (new) | no | **yes** (new) |
| What the agent does now | yes ("Last action") | yes | yes ("Now: …") | yes |
| End | yes (End / End and summarize) | yes | yes (Close) | yes |
| Let the task go on | yes | yes | yes | yes |
| The queue (remove a message) | yes, remove only | yes | "waiting for a safe point", no removing | the same (reason 2) |
| Dictation (microphone, Ctrl+M) | yes | yes | yes | yes |
| @mention of a crew member | yes | yes | no | no (reason 3) |
| Permission requests | yes | yes | not applicable (reason 4) | — |
| The agent's requests (calls) with buttons | yes | yes | yes | yes, whole and in brass |
| The state at a glance | yes | yes | yes | yes, with "Stopping now" |
| Send with the keyboard (Enter / Shift+Enter) | yes | yes | yes | yes |
| Esc closes | — | **yes** (the room, new) | yes | yes |
| Resume the conversation | yes (Resume) | yes | yes (the message resumes the paused task) | yes |

1. Images in a step's conversation would give the agent's process access to a new folder of Chiefmate's data: a change of access with a task and tests of its own (proposed on the board).
2. A message sent to a step is already stopping the agent to read it; taking it back would leave the turn with no next one.
3. In a step's conversation the task's own agent speaks, and it can already consult another member; Work now opens with any agent.
4. A step runs with fixed permissions.

## Checks

- `scripts/phone-keyboard/run.mjs`, screens `task-talk`, `work-with` and `agent-question` on the laptop, a small Android (360 × 780), an Android (412 × 915) and an iPhone (390 × 844): nothing sideways, nothing cut, the field and Send never covered, no leaks.
- `scripts/phone-keyboard.test.mjs` (the keyboard at 360 × 780, zoomed, unrecognized, every block open) and `scripts/phone-width.test.mjs` (no horizontal scroll at 1366, 390 and 360 px, 44 px tap areas).
- `npm run check`, `npm run smoke`, `npm test` (448, one new: a link written with this computer's address).
