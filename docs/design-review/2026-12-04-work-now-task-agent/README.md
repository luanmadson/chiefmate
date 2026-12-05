# Design review: Work now with the task's own agent

On a project with a task going on, **Work now** used to open a separate session with the agent in charge, in the owner's clone, knowing nothing of the task: two contexts touching the same files. It now opens a live conversation with the agent doing the task, in its own session and branch (`src/server.mjs` `/api/work-now`, `/api/run/talk-live`; README's "Work now"). This review gives that conversation its look: the project page's button, the strip at the top of the agent's panel with the conversation's state, the room it takes, the system lines, the choice among several tasks and the In progress card. The drawing is in `ui/app.js` (`liveTalkLook`, `drawAgentLive`, `liveTalkLine`), styled in `ui/style.css`.

**See it side by side:** [before-after.html](before-after.html) opens in any browser, on a phone too, with numbered marks (dashed red: a problem; green: the change).

Made-up data: the shop "Loja virtual", its owner "Ana", the task "Frete no checkout" being done by the Designer (and, for the choice, a second task "Fotos da coleção de verão"). *Before*, Work now opens the separate session "loja-agora", whose agent answers that it found no task about shipping and offers to change the text on the main branch of the clone.

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md), screen and scene `task-talk` (the task's live conversation is made up in the page by `flows.mjs`, the separate session is seeded by `seed.mjs`): a temporary Chiefmate on that data, headless Edge, the interface in Brazilian Portuguese, at 360×780 (small phone) and 1366×768 (laptop). *Before* is `main` before this change (`--app-from` an archive of it); *after* is this branch. Local folders are written as `D:/loja` before each capture, and the flow fails if a personal path is still on screen.

```
node scripts/phone-keyboard/run.mjs --screens task-talk --phones small,laptop --names small=phone,laptop=desktop --prefix after --out <folder>
node scripts/phone-keyboard/run.mjs --screens task-talk --phones small,laptop --names small=phone,laptop=desktop --prefix before --app-from <archive> --out <folder>
```

## Before and after

| Scene | Small phone | Laptop | What to check |
|---|---|---|---|
| The project page, a task going on | [before](before-project-phone.png) · [after](after-project-phone.png) | [before](before-project-desktop.png) · [after](after-project-desktop.png) | First "Conversar com Designer" with the agent's portrait and the task's title before what happens; second, plainly named, "Abrir uma sessão separada". |
| What Work now opens | [before](before-separate-phone.png) · [after](after-waiting-phone.png) | [before](before-separate-desktop.png) · [after](after-waiting-desktop.png) | Before, a new session that doesn't know the task. After, the task's agent: the panel's tag and face say "Esperando sua mensagem" in brass, one strip says what happens next, one button in words, "Deixar a tarefa seguir". |
| The agent's panel, from In progress | [before](before-panel-phone.png) · [after](after-offer-phone.png) | [before](before-panel-desktop.png) · [after](after-offer-desktop.png) | "Conversa ao vivo" with **Conversar ao vivo**: the agent stops at a safe point, answers and waits. |
| Waiting for a safe point, answering | [after](after-pending-phone.png) · [after](after-answering-phone.png) | [after](after-pending-desktop.png) · [after](after-answering-desktop.png) | The state in words, blue: nothing needed from the owner yet. |
| The next message, keyboard open | [after](after-typing-phone.png) | [after](after-typing-desktop.png) | The field and Send whole above the keyboard. |
| Let the task go on; the run canceled | [after](after-back-phone.png) · [after](after-ended-phone.png) | [after](after-back-desktop.png) · [after](after-ended-desktop.png) | One hairline system line in the conversation; "Conversa encerrada" with why. |
| The task paused, waiting for the owner | [after](after-parked-phone.png) · [after](after-project-parked-phone.png) · [after](after-resuming-phone.png) | [after](after-parked-desktop.png) · [after](after-project-parked-desktop.png) · [after](after-resuming-desktop.png) | Amber edge, "Tarefa em pausa"; the project page says the message resumes it in the same session. |
| Two tasks going on | [after](after-choose-phone.png) | [after](after-choose-desktop.png) | The dialog: each task's title first, its agent's portrait, then what happens. |
| In progress | [after](after-operations-phone.png) | [after](after-operations-desktop.png) | The run's card has a line of its own: "Conversa ao vivo · Esperando sua mensagem". |
| A Codex step; a task only queued | [after](after-tool-phone.png) · [after](after-queued-phone.png) | [after](after-tool-desktop.png) · [after](after-queued-desktop.png) | Work now as before, saying why: no live session to talk to. |

## Decisions taken

- **Summary first, state at a glance.** One strip on top of the panel: the state in a word, one line on what happens next, one button in words. Its left edge carries the level: brass only for "Esperando sua mensagem", the one state that needs the owner; blue while the agent works; amber when the task is paused. The panel's head (tag and face) follows the conversation, not the step.
- **The conversation takes the room.** While it is on, the step's live feed shrinks to a few lines and the conversation gets the rest; it gives the room back when the conversation ends.
- **Brass stays with Send.** The strip's buttons are secondary and small; on the phone they are 36 px tall with a 46 px tap area, like the other compact buttons.
- **The task before the mechanics.** On the project page and in the choice dialog, the task's title comes first ("Frete no checkout" · …), then a short line on what happens.
- **System lines are hairlines.** "Conversa ao vivo encerrada: a tarefa parou." and the like are one quiet line with the time, not a message bubble. The contradictory "ended" line (the conversation said it ended while the run was still going) is gone.
- **The toast doesn't cover Close.** "Conversa ao vivo com Designer: escreva abaixo." is short enough to stay clear of the panel's Close on the phone.
- **Texts without gender.** The Portuguese lines talk about "o agente" and the task, never "ele/ela".

## What was looked at

- **Small phone (360×780), keyboard open:** field 386 to 430 px and Send 436 to 472, of 480 visible, both whole and uncovered; the keyboard closed, the field back at 682; the toast over neither the field, Send nor Close in every state; nothing scrolling sideways.
- **Laptop:** the same flow with the mouse; field 604 to 685, Send 691 to 726.
- **`scripts/phone-keyboard.test.mjs` states** (small, Android 412×915, iPhone 390×844): "a task's live conversation", with the keyboard not recognized and zoomed 1.1: the field and Send in sight in all nine.
- **Width check** (`scripts/phone-width.test.mjs`, scene `wide`): the new screens "agent's panel, a live conversation" and "work now, several tasks", with long titles: nothing scrolls sideways.
- **Not covered:** a real Claude Code behind the conversation (the states are made up in the page); the agent's speech bubble does not yet show the conversation's state (proposed separately).
