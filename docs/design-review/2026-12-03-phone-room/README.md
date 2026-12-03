# Design review: more room for the conversation on a phone

With a call from the crew and the manager answering, a phone's screen had no line of the conversation left. Made-up data: two calls, the manager and a live session at work, three messages in each queue. Captured with [the phone check](../../../scripts/phone-keyboard/README.md), its `compact` screen, at 390×844.

| What takes the room (390×844) | Before | After |
|-------------------------------|-------:|------:|
| The call bar | 321 px | 45 px (one line; a tap opens it) |
| The field to write, the manager answering | 273 px | 115 px |
| The field to write, the manager idle | 221 px | 115 px |
| A live session's field, the agent at work | 250 px | 144 px |
| The conversation's messages, the manager answering | 0 px | 387 px |
| A live session's messages, scrolled to its field | 0 px | 408 px |

- **The call bar** keeps its red mark with how many calls there are, who calls and what it needs. A tap opens it whole, its arrow minimizes it, and the phone remembers the choice. A tap on a call's notification always opens it.
- **The field** takes one line and grows with the text. Its buttons sit side by side, each 44 px high or more; the image and the microphone come first, so they stay in place as **Interrupt** comes and goes. The suggestions show only before the first message.
- **A live session's queue** is one line, "3 in the queue", as the manager's.

| | Before | After |
|---|---|---|
| The manager answering | ![before](before-manager-phone.png) | ![after](after-manager-phone.png) |
| A live session at work | ![before](before-session-phone.png) | ![after](after-session-phone.png) |
| A call opened | | ![after](after-call-open-phone.png) |
