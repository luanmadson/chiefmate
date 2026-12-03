# Design review: more room for the conversation on a phone

With a call from the crew, a phone's screen had no line of the conversation left, the keyboard could cover the field, and blocks were out of line. Made-up data: two calls, the manager and a live session at work, three messages in each queue. Captured with [the phone check](../../../scripts/phone-keyboard/README.md): its `compact`, `audit` and `accounts-operations` screens.

## What each block takes

Two calls, the first one open, nothing in the queue, the manager idle:

| | 360×780 before | 360×780 after | 412×915 before | 412×915 after |
|---|---:|---:|---:|---:|
| Project tabs | 57 px | 45 px | 57 px | 45 px |
| The call bar, open | 321 px | 240 px | 321 px | 240 px |
| The Conversation's header, its lines included | 59 px | 44 px | 59 px | 44 px |
| The field and its buttons | 221 px | 99 px | 221 px | 99 px |
| **The messages** | **0 px** | **218 px** | **111 px** | **353 px** |

With more on the screen:

| The messages | 360×780 before | 360×780 after | 412×915 before | 412×915 after |
|---|---:|---:|---:|---:|
| The manager answering, its queue and the call bar folded | 0 px | 378 px | 24 px | 513 px |
| The manager answering, its queue and the call bar open | 0 px | 91 px | 0 px | 172 px |
| Answering a call in its bar, before the keyboard | 0 px | 101 px | 15 px | 236 px |
| A live session at work, its queue folded | 0 px | 414 px | 0 px | 549 px |

Before, a phone had no way to fold the call bar, so its "before" is the same folded or open.

## The keyboard

Two causes let it cover the field: on a page zoomed even a little, the app stopped following the visible part of the screen; and the blocks above the field (tabs, call bar, notices, header) kept their size, so with a keyboard the browser doesn't report, or on a short screen, they pushed the field under the edge. Now the app follows the visible part at any zoom, and those blocks give way before the messages and the field do. [The test](../../../scripts/phone-keyboard.test.mjs) checks 20 states on three phones.

| Blocks | Keyboard closed, 360×780 | Keyboard open, 360×780 | Keyboard closed, 412×915 | Keyboard open, 412×915 |
|---|---|---|---|---|
| Open | ![](after-open-360.png) | ![](after-open-keyboard-360.png) | ![](after-open-412.png) | ![](after-open-keyboard-412.png) |
| Folded | ![](after-folded-360.png) | ![](after-folded-keyboard-360.png) | ![](after-folded-412.png) | ![](after-folded-keyboard-412.png) |

## Before and after, 360×780

| | Before | After |
|---|---|---|
| A call open | ![before](before-open-360.png) | ![after](after-open-360.png) |
| The manager answering | ![before](before-work-360.png) | ![after](after-work-360.png) |
| A live session at work | ![before](before-session-360.png) | ![after](after-session-360.png) |
| A notice with two buttons (its text had no room); the queue's titles | ![before](before-notices-360.png) | ![after](after-notices-360.png) |
| A project's page, in a tab | ![before](before-project-360.png) | ![after](after-project-360.png) |
| Planning | ![before](before-planning-360.png) | ![after](after-planning-360.png) |
| The **Undo** band | ![before](before-undo-360.png) | ![after](after-undo-360.png) |

Also corrected, in the same look: the tabs of a project's page scroll to the open one; numbers in tables keep their column's name and empty dashes go; long names in In progress take two lines; the Projects list comes before its explanation; in the crew's chart a member's state goes under the name; the agent's panel has a smaller portrait and a one-line field; Decisions' four buttons share a row; what you tap has at least 44 px.
