# Design review: click safety and decision cards

The owner should be able to press any button on a decision card without wondering what it does, and a switch pressed by mistake (Away, a usage mode, Pause all) should cost one more tap, not a lost evening. Before this change a proposal recommended for "Later" showed Approve in brass, and its "Later" button (on a phone) was the short form of **Not now**, which only left the card in Needs you; Away mode and the usage modes changed at once with a toast for four seconds and no way back but finding the button again. Made-up data only, captured with [the phone check](../../../scripts/phone-keyboard/README.md) (`needs-*` scenes and the `click-safety` screen). [before-after.html](before-after.html) shows the pairs side by side with numbered marks.

## What changed

| Where | Before | After |
|---|---|---|
| Every card in Needs you | A row of buttons; what each did only in a tooltip, if at all | One row per possible outcome: the button, then one plain line of what happens. The buttons share one width and the lines start at one edge, so the card reads down like a list |
| The recommendation | The verdict line ("Recommends: Later") and, apart from it, the main button always in brass | The recommended button in brass with a small "Recommended" tag, whichever it is (Do now, Later, Discard, an option); the others quiet |
| A proposal | Approve · Later (= Not now) · Discard | **Do now** · **Later** (back to Planning as Future, nothing lost) · **Discard** (Restore in Planning brings it back) |
| Not now | Shown as "Later" on phones | Always "Not now": "Stays here, under Left for later; the manager doesn't ask again today." |
| A question | Its options, "Later" (Not now) and Discard | Its options with one line for them, **Close unanswered**, **Not now**; questions whose options already say no (a request, a rank, a restart) lose the Discard that did the same |
| A merge waiting for a fix | "Recommends: Approve with caveats" with no Approve button; where the fix stands drawn as a box like a button | "Its review said: Approve with caveats"; where the fix stands as a status line with its color, plainly not a button |
| Away mode, focus, usage modes, autopilot, hold/release | A toast; to undo, find the control again | The band "Done: Away on · Undo" (Ctrl+Z works too); Undo puts back the exact state before. On a phone, Undo sits at the band's end |
| Spend all (session, week, "until"), Resume past the limit | One tap | A confirmation that says what it does; Save usage and Normal still go at once, with Undo |
| Discard, merge, push, cancel, end session (from earlier work) | A confirmation | Unchanged |
| Phone targets | The new outcome buttons were 36 px to tap | Drawn 38 px, 44 px to tap; the 6 px between rows keeps one button's tap area off its neighbor's (Approve over Discard) |
| Talk about this, Open the agent | Stretched across the phone's width under the outcomes | As wide as their label: quieter than the choices above |
| Texts (pt-BR) | "Feito: Não estou aqui: ligado" | "Feito: Ausência ligada" (and "Ausência desligada: você voltou") |

## What was looked at, by size

- **Phone, 360×780 (small Android):** Needs you with one of each kind, pull request states, about fifteen, long texts, a few and none, as it opens and whole; a proposal's Later and its band; a delivery's Discard; Away on and its Undo; Spend all in Usage. Nothing scrolls sideways, no text cut without "…", nothing to tap under 44 px.
- **Phone, 412×915 (Android) and 390×844 (iPhone):** the same Needs you scenes and the click safety screen.
- **Keyboard open, three phones:** a call's, a thing to do's and a question's answer field, with the keyboard recognized or not, already open, and zoomed: the field and Send never covered (`keyboard-needs`); Not now pressed with the keyboard moves the focus to the next card, a question closed while answered is said (`needs-use`).
- **Every screen at 360 and 390 px** (`scripts/phone-width.test.mjs`, with captures): nothing scrolls sideways.
- **Computer, 1440×900:** the same scenes and the click safety screen.
- **Not looked at:** a real phone (only simulated ones), a screen reader in use (the recommended option's label says "(recommended)"; checked in the code), light theme (the app has none).

## Before and after

| | Before | After |
|---|---|---|
| Proposals (recommended Do now, Later, Discard), phone | ![before](before-proposals-phone.png) | ![after](after-proposals-phone.png) |
| Proposals, computer | ![before](before-proposals-desktop.png) | ![after](after-proposals-desktop.png) |
| A question, phone | ![before](before-question-phone.png) | ![after](after-question-phone.png) |
| Session pull request and crew delivery, phone | ![before](before-delivery-phone.png) | ![after](after-delivery-phone.png) |
| Calls from the crew, phone | ![before](before-calls-phone.png) | ![after](after-calls-phone.png) |
| Paused run, main-branch push, thing to do, phone | ![before](before-todo-phone.png) | ![after](after-todo-phone.png) |
| Merges waiting for a fix, phone | ![before](before-held-phone.png) | ![after](after-held-phone.png) |
| Merges waiting for a fix, computer | ![before](before-held-desktop.png) | ![after](after-held-desktop.png) |
| One of each kind, computer | ![before](before-each-desktop.png) | ![after](after-each-desktop.png) |
| Away mode turned on, phone | ![before](before-away-phone.png) | ![after](after-away-phone.png) |
| Away mode turned on, computer | ![before](before-away-desktop.png) | ![after](after-away-desktop.png) |
| Spend all in Usage, phone | ![before](before-spend-phone.png) | ![after](after-spend-phone.png) |
| Spend all in Usage, computer | ![before](before-spend-desktop.png) | ![after](after-spend-desktop.png) |
| A proposal's Later (its Undo band), phone and computer | | ![after](after-later-phone.png) ![after](after-later-desktop.png) |
| A delivery's Discard (its confirmation, unchanged), phone and computer | | ![after](after-discard-phone.png) ![after](after-discard-desktop.png) |

## Left as it is

- A permission card (a live session asks to run a command) has Allow and Open the session, with no Refuse nor Not now: it is on the planning board as its own item.
- The calls bar on the other pages keeps its compact buttons (Open, I did it, Answer there, Not now), with the effect in their tooltips: the cards in Needs you carry the lines.
- Resume after the Pause mode and "Release the others" (ends a Do now) stay one tap: both resume work the owner held.
