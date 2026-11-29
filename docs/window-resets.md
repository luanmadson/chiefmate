# Window resets: giving the 5-hour window back

On claude.ai, under Settings > Usage, a plan may list free resets. Two kinds matter here:

- **A model's reset** ("Redefinição do Fable · 3", "Fable reset · 3"): it resets the 5-hour limit at once. Its confirmation says so, and that the weekly limit changes only if that model was used during the week. Chiefmate calls it a **window reset**.
- **The full reset** ("Redefinição completa · Expira em 10 de dez. · Redefinir grátis", "Full reset · Expires Dec 10"): it zeroes the plan's week. Chiefmate never uses it; at most you get a notice, as with any free reset recorded in `plan_resets`.

When the crew stops for the 5-hour window (at its pause, or with the account run out), every hour until it renews is work lost. With the optional claude.ai reading on (see the README, "Reading claude.ai"), Chiefmate can use a window reset for you, on request or by itself. The code is in `src/windowreset.mjs`; the page is read and driven by the reader, `src/usagepage.mjs`.

## What is read

Each reading of an account's usage page also reads its resets list, by the labels above, in Portuguese and English: how many of a model's resets are left and until when (`window_resets` in the account's reading), and the full ones (`grants`, which update `plan_resets` as before). A date without a year ("10 de dez.") is the next such day. Each account's card in Usage and the manager's situation show what the last reading saw.

## When one is used

- **On request.** **Use one now** on the account's card (you), or `node src/cli.mjs reset-window --account <id> --yes` (the manager, or you in a terminal). Without `--yes`, the command only shows what it would find: the 5-hour window, the week, the resets left, the account's work in the queue and whether the automatic mode would use one now.
- **By itself**, with the account's automatic mode on. It is off by default, and only you turn it on: **Turn the automatic mode on** on the account's card (the owner's key), or `reset-window --account <id> --auto on` in your terminal. Then Chiefmate checks every minute and uses one when all of these hold:
  - the account's work waits for the 5-hour window (a run at the crew's pause, 85% in the normal mode, or one whose account ran out in a step; a wait for the week doesn't count), or the window is past `at_window` (98%), or the account was refused;
  - the week is below `below_week` (90%);
  - more than `min_minutes` (60) are left before the window renews;
  - the account's projects have work in the queue that can start (queued or waiting, not held by you, a "Do now", the focus or a quarantined file);
  - the last reading saw a window reset left, not expired.

  It tries once per window: a try that stopped is not repeated until the window renews. It waits during standby and an emergency lockdown.
- **With the automatic mode off**, when the same conditions hold, you get an urgent notice with **Use one window reset now** and a Windows notification that shows in away mode too. So does a try of the automatic mode that stopped, with its reason. The manager is told as well, and uses one only on your word.

## How it clicks

The server opens the account's usage page with no window, on the account's own reading profile, the same way the reading does. Then:

1. Nothing may be open over the page already.
2. It looks for the window reset's button: a control whose own words reset ("Redefinir grátis", "Reset for free") in the row of one model's reset, the nearest element around it that holds a single reset's label. A button in the full reset's row, a page where the buttons are not in rows of their own, more than one candidate, a row with something about money in it (a "Comprar mais" button, a price) or with no reset left: nothing is clicked.
3. It clicks that button with the mouse, at its middle, and only if nothing covers it.
4. It waits for the confirmation. It confirms only when the confirmation says it resets the 5-hour limit and has nothing about payment, a purchase, credits, extra usage or a change of plan, with one button that confirms. Anything else is closed without confirming: by a cancel button that names no money, else Escape.
5. It reads the page again.

The reason a try stopped, with what the page showed, is kept in the account's record, shown on its card and told to the manager. Chiefmate never clicks anything that costs money.

## After one is used

- The account's usage, as the page shows it, until Claude Code reports it again on its next call (`noteWindowReset`).
- Its runs waiting for the 5-hour window (its pause, or the account running out in the middle of a step) go back to the queue at once; a wait for the plan's week stays (`releaseWindowWaits`).
- The manager gets the `window_reset` news with how many are left, and you get a notification.

## Settings

`window_reset` in the settings, general, or in an account's own entry in `accounts`, which wins:

```json
"window_reset": { "auto": false, "at_window": 0.98, "below_week": 0.9, "min_minutes": 60 },
"accounts": [
  { "id": "work", "name": "Work seat", "window_reset": { "auto": true } },
  { "id": "home", "name": "Home plan", "config_dir": "C:\\Users\\you\\.claude-home" }
]
```

The account's card changes its own entry (or the general one, with no list). From a terminal: `reset-window --account <id> --auto on|off [--at-window 0.98] [--below-week 0.9] [--min-minutes 60]`.

## When claude.ai changes its words

The page has no fixed format. Its words are in two places:

- `src/usagepage.mjs`, `RESET_WORDS`: the labels of the full reset and of a model's, the count, the expiry and the reset button's words. The same words go into the page for the click, so a new label is added once.
- `src/windowreset.mjs`: `MONEY` (what gives a reset away as something paid), `EXPECTED` (what the confirmation must say), `CONFIRM` and `CANCEL` (its buttons).

A try that stopped on a new wording keeps what the page showed, so the next change starts from it. Keep the rule that a doubt never clicks: a new word for money is added to `MONEY`, never taken out.

## Tests

`npm test` drives the click on made-up pages only (`fakePage` and `sampleUsagePage` in `scripts/fixtures.mjs`), never on claude.ai: the right button and confirmation, a confirmation with another text, a price in it, a purchase button next to the reset, none left, no window reset listed, no confirmation after the click, and buttons with no row of their own. `npm run smoke` checks that what it would do answers without the owner's key, that the owner's use and the automatic mode need it, and that the manager's use, which goes without it, never opens claude.ai in the smoke test.
