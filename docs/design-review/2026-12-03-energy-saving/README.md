# Design review: energy saving

The new option **Economia de energia** gets its place in the app: a moon in the title bar, right after **Não estou aqui**, which opens a small panel, and a notice over every section while the computer is about to sleep. Before, the option existed only on the command line. **Não estou aqui** did not change.

Made-up data: the projects of the phone check, the owner "Ana", a mission "Leitura da manhã" at 06:00. The energy state is made up in the page, so nothing of Windows is read nor touched, and no computer sleeps.

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md): `node scripts/phone-keyboard/run.mjs --screens energy --phones laptop,iphone,small --names laptop=desktop,iphone=phone,small=phone360 --prefix after`. The computer is 1366×768, the phone 390×844, the narrow phone 360×800; the 412×915 phone was measured too. The app has one theme, dark.

## Each state

| State | Computer | Phone | What to check |
|---|---|---|---|
| Off | [title bar](bar-off-desktop.png) · [panel](off-desktop.png) | [title bar](bar-off-phone.png) · [panel](off-phone.png) | The moon is gray, beside the clock of **Não estou aqui**. The panel says "Desligada: o PC fica acordado." |
| On and waiting | [panel](waiting-desktop.png) | [panel](waiting-phone.png) | The moon is brass. The first reason is in the line; the others are folded in "Mais 2 motivos". |
| Next nap | [title bar](bar-next-nap-desktop.png) · [panel](next-nap-desktop.png) | [title bar](bar-next-nap-phone.png) · [360 px](bar-next-nap-phone360.png) · [panel](next-nap-phone.png) · [its end](next-nap-end-phone.png) · [panel, 360 px](next-nap-phone360.png) | On the computer, "dorme após 23:00"; on the phone, "23:00" under the moon. The panel gives the next nap, the next wake and what it is for, and the hours. |
| Countdown | [notice](notice-operations-desktop.png) · [panel](countdown-desktop.png) | [notice](notice-operations-phone.png) · [over the conversation](notice-conversation-phone.png) · [360 px](notice-operations-phone360.png) · [panel](countdown-phone.png) | A red notice with the seconds and a large **Cancelar**, on every section; the same in the panel. |
| Problem | [panel](problem-desktop.png) | [panel](problem-phone.png) · [its end](problem-end-phone.png) | In red, the problem and "Como resolver". Here Windows does not sign in by itself either: **Reiniciar uma vez por noite** is off limits, with the reason. |

## Decisions taken

- **Beside away mode, and apart from it.** Its own icon (a moon), its own color when on, its own panel. Turning it on calls nothing of away mode.
- **"Dorme após", not "dorme às".** The time is the earliest one: any use of the computer pushes it later.
- **The switch saves at once; the hours wait for Salvar horário.** A reading never resets hours being edited. If a save fails, the switch goes back to what is really set, and the reason shows in the panel.
- **The notice floats under the title bar.** This way it also shows in focus mode and above the phone's keyboard, where the title bar steps aside. A dialog already open covers it; on the computer, touching the keyboard or the mouse also cancels.
- **Narrow phones (400 px or less).** The power button keeps its icon and green square, without the word "Ligado", so the mark of the focus fits whole. Any other power state keeps its words.

## Measured on phones

At 360, 390 and 412 px, in the five states: nothing is wider than the screen, the title bar stays in one line (48 px), and the three title bar buttons are at least 44×44 px. The switch and the checkboxes are smaller, but their whole row (44 px or more) responds to a tap.
