# Design review: replying to one message

The owner often answers something said a few messages back, with newer ones already in between. Until now the only way to say which message an answer was about was to retype it. Each of the three conversations now has a **Reply** on every message, the way chat apps do it:

- the manager's conversation;
- a live session;
- a step's direct talk in the agent's panel.

Replying shows a band above the box with who wrote the message and how it starts, plus an **×**. The reply goes out with a quote of what it answers, and that quote reaches the reader too: the manager, the live session's agent or the step's agent. Tapping the quote scrolls back to the original message and lights it for a moment.

**See it side by side:** [before-after.html](before-after.html) opens in any browser, phones included (one column there, the computer's screens panning sideways). It sets each conversation as it was beside the same one now. Numbered marks link to the list at its top.

Made-up data throughout: the shop "Loja virtual", its designer at work on "Frete no checkout", a live session researching packaging suppliers, and a morning summary addressed to a made-up "Ana". The test app runs with no Claude Code installed, so the turns that would fail to start are left out of the captures.

## What it looks like

| | Computer | Phone |
|---|---|---|
| **Reply** on a message | Shown, with **Copy**, on the message under the mouse or holding the focus, hidden otherwise (Tab reaches both all the same) | Always shown, small; its tap area is 44 px high without reaching the next message. A long press (half a second) on a message also replies: the message fills in brass while the finger holds, and a short vibration confirms |
| The band above the box | A brass rule, **Replying to <who>** in brass, the start of the message on two lines in the muted color, **×** at its right. **Esc** cancels | The same; with the keyboard open it takes one line of text, so the box and **Send** still fit above the keyboard |
| The reply sent | The quote sits above the message's text, narrower and quieter than the text: brass rule, who, two lines muted | The same, full width |
| Back to the original | A tap on the quote scrolls to the message and lights it: a brass rule on its left and a wash that fades over 2.4 s (with reduced motion, a still light for as long) | The light holds through the phone's smooth scroll before fading |

The look stays inside the app's own: straight corners, the brass accent on the dark theme, no shadows, no rounded bubbles. The quote is smaller and dimmer than the message, so the message stays the main thing.

## Captures

Computer at 1440×900. Phone at 360×780 (the smallest the app is checked at) and an iPhone at 390×844, each with the keyboard drawn in by the check, gray at the foot.

### The manager's conversation

| Computer | Phone |
|---|---|
| ![Reply on the message under the mouse](after-manager-button-desktop.png) | ![A long press filling the message in brass](after-manager-press-phone.png) |
| ![The band above the box](after-manager-bar-desktop.png) | ![The band above the box, keyboard open](after-manager-bar-phone.png) |
| ![The reply sent with its quote](after-manager-sent-desktop.png) | ![The reply sent with its quote, keyboard open](after-manager-sent-phone.png) |
| ![The original lit after a tap on the quote](after-manager-jump-desktop.png) | ![The original lit on the phone](after-manager-jump-phone.png) |

### A live session

| Computer | Phone |
|---|---|
| ![The band above the box](after-live-bar-desktop.png) | ![The band, keyboard open](after-live-bar-phone.png) |
| ![The reply sent with its quote](after-live-sent-desktop.png) | ![The reply sent, keyboard open](after-live-sent-phone.png) |
| ![The original lit](after-live-jump-desktop.png) | ![The original lit on the phone](after-live-jump-phone.png) |

### A step's direct talk (the agent's panel)

| Computer | Phone |
|---|---|
| ![The band above the box](after-agent-bar-desktop.png) | ![The band, keyboard open](after-agent-bar-phone.png) |
| ![The reply sent with its quote](after-agent-sent-desktop.png) | ![The reply sent, keyboard open](after-agent-sent-phone.png) |
| ![The original lit](after-agent-jump-desktop.png) | ![The original lit on the phone](after-agent-jump-phone.png) |

The iPhone with the band and the keyboard open: [after-manager-bar-iphone.png](after-manager-bar-iphone.png). The conversations before replies existed: `before-<manager|live|agent>-<desktop|phone>.png`.

## The phone's keyboard

The band adds about 45 px above the box. The keyboard check measures the band, the box and **Send** whole and uncovered in nine more states: the manager's conversation (plain, zoomed to 110%, with every block open and the keyboard not reported by the phone, the keyboard already up), a live session (plain, at work with its queue and the call bar open), the agent's panel (plain, the keyboard not reported) and a task's live conversation zoomed. The width check gained three screens, one per conversation with a reply open. Its long-text data now has a reply quoting a word with no break, a link and a path, so nothing scrolls sideways at 360 px.

## Fixed along the way

- After a reply to a message far up, the manager's conversation and a live session stayed where they were, and the reply sent was out of sight below. Sending now brings the conversation to its end, as the agent's panel already did.
- In the agent's panel, a message's text wrapped in a narrow column beside **Reply** and **Copy** on a phone. The two buttons now sit at the right of the message's first line, and the text starts under them at full width.
- In a live session on the computer, the column under the session's head could leave the box below the window's edge. Reply now brings the band, the box and **Send** into view; on a phone the keyboard already does.
- **Copy** sat at the right of every message of a live session and a step's talk, always shown. With a mouse it now shows with **Reply**, on the message under the mouse or holding the focus, so a long conversation reads quieter.
- A hidden **To the end** button could show on a touch screen, where buttons are laid out as flex. A button the app hides now stays hidden.

## Where to look in the code

`ui/style.css`: `.msg-reply`, `.msg-quote`, `.quote-bar`, `.quote-target` (keyframes `quote-lit` and `quote-lit-out`), `[data-msg-id].pressing`, and in the phone block `html.typing .quote-bar`. `ui/reply.js`: `longPress` sets `pressing`. Checks: `scripts/phone-keyboard/flows.mjs` (`reply`, and the `a reply open` states), `scripts/phone-keyboard/width.mjs` (the three `replying to a message` screens), `scripts/phone-keyboard/seed-wide.mjs`.
