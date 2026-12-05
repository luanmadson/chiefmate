# Design review: Needs you, everything in one list

The owner opens Needs you to learn, at a glance, how many matters wait, which is the most urgent, what each one is and what to press. Before this change, the calls showed twice (in the bar at the top and in the list), the list mixed three looks (call rows, a "Requests" box, cards), a session's pull request read "Merge" like a crew delivery, and its "Nobody of the crew reviewed it" came last. Made-up data only, captured with [the phone check](../../../scripts/phone-keyboard/README.md) (`needs-*` scenes). [before-after.html](before-after.html) shows the pairs side by side with numbered marks.

## What changed

| Where | Before | After |
|---|---|---|
| Top of the section | The page description (three lines on a phone) | One line: "10 matters wait for you · 5 urgent", then how many of each kind; read out when it changes |
| Calls | In the bar at the top and again as rows in the list | Only in the list, as cards with all their buttons and the answer field; the bar stays on every other page |
| The list | Call rows, a "Requests" box, then cards | One card look for all, the urgent first: calls, permissions, things to do, pushes, deliveries, questions, proposals; what waits for a fix comes after, under its own heading |
| Each card's head | A level badge first ("Level 2 · needs you", "Level ?"), the kind after it | An icon and a word for the kind, the project in bold, the PR or item number, how long ago (kept up to date); the level as a quiet outline, none when there is no level |
| A session's pull request | "Merge"; who reviewed it last in a list of facts | "Session pull request" ("Pull request with no task" when no session opened it); "! Nobody of the crew reviewed it" in amber first, the checks with ✓, ○ or × (shape and color), who opened it; branch and size under Details |
| A pull request changed after it was shown | A line among the facts | An amber box under the title |
| Proposals and crew deliveries | The title only; the sentence that says what it is was under Details | The sentence under the title (two lines, three on a phone; whole under Details) |
| Keyboard use | The focus was lost when a card left | The focus goes to the next card; Tab goes on from there |
| A question closed while you wrote its answer | Gone in silence | A message says it was closed, with the reason |
| A call's notification, on Needs you | Opened the bar | Brings that call's card into view, focused |
| Phone | Answer field's hint on two lines; long call texts as a wall; a gap under Details | "Explain or answer" on one line; a call's long text shows its first lines with "See more"; tighter card bottom |
| Texts (pt-BR) | "PR #34 do Loja virtual", "Pergunta do Gerente sobre o Manual do cliente" | "PR #34 de Loja virtual", "Pergunta do Gerente sobre Manual do cliente" |
| Contrast | Level 1 badge in --faint (about 3.2:1) | --muted (over 5:1) |

## What was looked at, by size

- **Phone, 360×780 (small Android):** every scene (a few, one of each kind, pull request states and an edited question, about fifteen, long texts, none), as it opens and whole. Nothing scrolls sideways, no text cut without "…", nothing to tap under 44 px (`node --test scripts/phone-width.test.mjs`, the Needs you part).
- **Phone, 390×844 (iPhone):** the same scenes and checks.
- **Keyboard open, 360, 412 and 390 px:** a call's, a thing to do's and a question's answer field, with the keyboard recognized or not, already open, and zoomed 1.1: the field and Send never covered (`node --test scripts/phone-keyboard.test.mjs`, 127 checks).
- **In use, phone and computer:** Later pressed with the keyboard (the focus goes to the next card), a question closed while its answer was half written (a message says so), a call's notification opened on Needs you (its card shown and focused, the bar not repeating it).
- **Computer, 1440×900:** every scene, as it opens and whole.
- **Not looked at:** a real phone (only simulated ones), a screen reader in use (labels, roles and the order were checked in the code), light theme (the app has none).

## Before and after

| | Before | After |
|---|---|---|
| One of each kind, computer | ![before](before-each-desktop.png) | ![after](after-each-desktop.png) |
| One of each kind, phone (whole) | ![before](before-each-phone.png) | ![after](after-each-phone.png) |
| Pull request states, computer (whole) | ![before](before-states-desktop.png) | ![after](after-states-desktop.png) |
| Pull request states, phone (whole) | ![before](before-states-phone.png) | ![after](after-states-phone.png) |
| About fifteen, computer | ![before](before-many-desktop.png) | ![after](after-many-desktop.png) |
| About fifteen, phone | ![before](before-many-phone.png) | ![after](after-many-phone.png) |
| Long texts, phone | ![before](before-long-phone.png) | ![after](after-long-phone.png) |
| A few, phone | ![before](before-few-phone.png) | ![after](after-few-phone.png) |
| Nothing waits, phone | ![before](before-empty-phone.png) | ![after](after-empty-phone.png) |
| Answering a question, keyboard open (simulated) | | ![after](after-keyboard-phone.png) |
