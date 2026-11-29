# The phone check with the keyboard open

A tool for the design reviews and for anyone changing how the app behaves on a phone: it walks the app's screens on a simulated Android phone and iPhone with the on-screen keyboard open, measures what the owner would see (the field being typed in and Send above the keyboard, covered or not, the field replaced or not while typing) and saves captures with the keyboard drawn as a gray block. Used first for [the phone keyboard review](../../docs/design-review/2026-11-29-phone-keyboard/).

```
node scripts/phone-keyboard/run.mjs                          # the five main screens, Android and iPhone
node scripts/phone-keyboard/run.mjs --screens call-long --phones android,iphone,desktop --prefix after
node scripts/phone-keyboard/summary.mjs after                # one line per measurement
node scripts/phone-keyboard/summary.mjs after <folder>       # the same, for a run with --out <folder>
```

Options: `--phones` (`android`, `iphone`, `desktop`), `--screens` (below), `--prefix` (the captures' names, `<prefix>-<screen>-<phone>.png`, and `<prefix>-results.json`), `--out` (where they go; by default `.tmp/phone-keyboard/out`), `--app-from <folder>` (the app's files from another folder, such as an older version taken with `git archive <commit> src agents ui package.json`, for the captures before a change), `--keep` (keeps the temporary app and data to look at them).

## What it does

- **A temporary Chiefmate**: the app's files copied to `.tmp/phone-keyboard/app`, its own settings (made-up owner and projects, the interface in Brazilian Portuguese, as in the earlier design reviews), made-up data in `.tmp/phone-keyboard/data` (`seed.mjs`: two calls from the crew, a run's live feed, a live session, a conversation with the manager), a spare port, `CHIEFMATE_SMOKE` set (no Windows notification, no window opened) and no Claude Code (`CHIEFMATE_CLAUDE` points to nothing). It never touches the installation's data or settings.
- **The remote access's stand-in** (`proxy.mjs`): the phone opens `http://phone.test:<port>`, which the browser maps to this computer, so the app sees itself on another device, as through Tailscale Serve, in a secure context (its service worker and notifications work). The made-up runs' feed comes back as a step at work, and a message to their agent is kept by the stand-in.
- **Headless Edge** (or Chrome), driven over the DevTools protocol with Node's own WebSocket (`cdp.mjs`), touch on, 412×915 (Android), 390×844 (iPhone) or 1440×900 (computer). The browser, the server and the stand-in end with the run, even after an error, and the temporary folders are removed (not `out/`).
- **The keyboard** (`keyboard.js`, run in the page before the app's scripts): Android honors `interactive-widget=resizes-content`, so with a field focused the viewport gets 330 px shorter (`innerHeight` and `visualViewport` together, `resize` fires) and Chrome brings the field into view. The iPhone ignores it: the page keeps its height and a stand-in for `window.visualViewport` gets 340 px shorter and pans (`offsetTop`) to show the field, firing `resize` and `scroll`. Safari opens the keyboard only for a focus given while a tap is handled, never from a script later, and a field taken out of the page takes the keyboard with it.
- **The screens** (`flows.mjs`): `call-answer` (Answer here on a request to act, three lines typed, then a reading of Chiefmate; on Android, a word being composed across it), `call-question`, `agent-panel` (Open, then typing; Enter on a touch screen), `manager`, `live-session`, `project-charge`, `call-send`, `agent-send` (the toast seen, off the panel's field and Send; also on the computer), `agent-done` (**I did it** in the panel: the Undo band off its field, Send and Close; also on the computer), `call-long` (a call of 900 characters with paragraphs; also on the computer), `notification` (the app's notification through its service worker, its Answer button tapped while the app is open on another page) and `notification-link` (the app opened at the notification's address).
- **What it measures** on each screen: the visible area, the field and Send (in it, covered by something, text out of sight in the field), what a finger can tap there under 44 px (a link inside a sentence left out), and, once the keyboard closes (the field left), whether the page is back as it was before the tap: the app on the whole screen, the title and bottom bars, the screen's scroll and the field's place (`closed.moved` lists what is not, `closed.was` where it was; a `<screen>-closed` capture too).

## What only a real phone shows

The real keyboards' heights, how far Safari pans and when, its own scrolling, autocorrect and composing on a real keyboard, the notification's buttons as Android draws them (an iPhone shows notifications only in the Home Screen app), and a phone picking up a new service worker after an update.
