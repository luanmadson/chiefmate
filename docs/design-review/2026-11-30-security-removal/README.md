# Design review: the app after the security system's removal (30/11/2026)

The owner removed Chiefmate's security system: the guard, the emergency lockdown, the emergency watch and its analysts, calling the owner on Telegram or by e-mail, the rescuer with its SOS, and the "Allow once" cards that existed only because the guard refused. This page shows what changed where the owner looks every day.

- **The top bar, on every page**: the SOS button is gone. The power chip takes its place with no gap; on a phone it is now 44 px high, as the other touch targets (it was 28 px, and the SOS 32 px).
- **The power dialog**: only standby, stopping Chiefmate and shutting the computer down, then Close. The red Emergency section (the lockdown button and its line) is gone.
- **Elsewhere, nothing to capture**: the red lockdown band and its screens (the review-and-release dialog, the phone's screen through the remote access), the SOS dialog and the rescuer's report, the Crew page's Emergency watch team and its "Calling you outside the app" panel with the Telegram setup, the "On-call outside the app (Telegram)" row of the Calls panel, the security notices and their alarm tones in the conversation, and the branch-push and new-repository cards in Decisions.

What stays as it was: the main-branch push card of a project set to `main_push: "card"` (Allow push, Refuse), the cleanup cards, the merge cards with Approve, the watchdog's notices, the owner key's pairing, the remote access and the free terminal. The "alarm" kind in the conversation stays for the memory alert, the account identity and the manager's `[alarm]` mark.

The data is made up (the projects Loja virtual, Blog de receitas and Manual do cliente; the live sessions of the earlier reviews). The interface is in Brazilian Portuguese, as the owner uses it. "Claude Code não encontrado" on the computer is the test scene's: it has no Claude Code.

## Before and after

| Screen | Computer | Android | iPhone | What to check |
| --- | --- | --- | --- | --- |
| Top bar, before | [before-top-desktop.png](before-top-desktop.png) | [before-top-android.png](before-top-android.png) | [before-top-iphone.png](before-top-iphone.png) | "Socorro" between the projects and the power chip; on a phone it squeezes the focus line ("Nenhum projet…") and both are under 44 px. |
| Top bar, after | [after-top-desktop.png](after-top-desktop.png) | [after-top-android.png](after-top-android.png) | [after-top-iphone.png](after-top-iphone.png) | No SOS and no gap: projects, power, away, presence, clock. On a phone the focus line reads whole and "Ligado" is 44 px high. |
| Power dialog, before | [before-power-desktop.png](before-power-desktop.png) | [before-power-android.png](before-power-android.png) | [before-power-iphone.png](before-power-iphone.png) | The red "Emergência" section under the modes, with "Ativar o modo emergência…". |
| Power dialog, after | [after-power-desktop.png](after-power-desktop.png) | [after-power-android.png](after-power-android.png) | [after-power-iphone.png](after-power-iphone.png) | The three modes and Close, aligned to the right, with no empty line or space left below the modes. |

On the computer:

| Before | After |
| --- | --- |
| ![Before: the top bar with Socorro](before-top-desktop.png) | ![After: the top bar without it](after-top-desktop.png) |
| ![Before: the power dialog with Emergência](before-power-desktop.png) | ![After: the power dialog with the three modes](after-power-desktop.png) |

On a phone (Android):

| Before | After |
| --- | --- |
| ![Before: the phone's top bar with Socorro](before-top-android.png) | ![After: the phone's top bar](after-top-android.png) |
| ![Before: the phone's power dialog](before-power-android.png) | ![After: the phone's power dialog](after-power-android.png) |

## Measured

The phone check (`scripts/phone-keyboard`, screen `top-power`) lists what a finger can tap under 44 px on the top bar and in the power dialog:

- **Before**, on Android and iPhone: the SOS (71×32), the power chip (93×28) and the lockdown button (198×37).
- **After**: nothing.

## Not covered

- The lockdown's band and screens, the SOS dialog and the Telegram setup need the removed server parts to be drawn: their removal is checked in code (no reference left in `ui/`) rather than in captures.
- A real phone, whose title bar may differ by a few pixels from the simulated one.
