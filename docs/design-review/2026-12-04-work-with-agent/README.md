# Design review: Work now with the agent you choose

**Work now** could only open with a project's agent in charge. The server now opens it with any active agent of the project's crew (`member` on `/api/work-now`, `src/worknow.mjs`; README's "Work now"). This review makes that reachable and clear in the app: a **with whom** choice on the project's page, the agent's own button on its card in Crew, the question before ending another agent's session, and every Work now session saying whose it is. The drawing is in `ui/workwith.js` (pure, tested with the app's own `workNow` and `workWith` in `scripts/workwith-ui.test.mjs`), wired in `ui/app.js`.

**See it side by side:** [before-after.html](before-after.html) opens in any browser, on a phone too, with numbered marks (dashed red: a problem; green: the change).

Made-up data: the shop "Loja virtual" and its crew with made-up names: Rui (in charge), Marina (design, at work on the task "Frete no checkout"), Davi (writer, whose Work now session is open), Lia (curator), Caio, and the shop's own Teresa and Otto.

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md), screen `work-with` (scene `task-talk`; who is at work and whose session is open made up in the page): a temporary Chiefmate on that data, headless Edge, the interface in Brazilian Portuguese, at 360×780 (small phone) and 1366×768 (laptop). *Before* is `main` before this run (`--app-from` an archive of it); *after* is this branch.

```
node scripts/phone-keyboard/run.mjs --screens work-with --phones small,laptop --names small=phone,laptop=desktop --prefix after --out <folder>
node scripts/phone-keyboard/run.mjs --screens work-with --phones small,laptop --names small=phone,laptop=desktop --prefix before --app-from <archive> --out <folder>
```

## Before and after

| Scene | Small phone | Laptop | What to check |
|---|---|---|---|
| The project's page, a session open | [before](before-work-with-open-phone.png) · [after](after-work-with-open-phone.png) | [before](before-work-with-open-desktop.png) · [after](after-work-with-open-desktop.png) | **Voltar à sua sessão com Davi**, with his portrait (before: the agent in charge's name). **Trabalhar com outro agente** beside it, with the first names of whom you can call. **Conversar com o responsável** still names the agent in charge. |
| The project's page, nothing open | [after](after-work-with-project-phone.png) | [after](after-work-with-project-desktop.png) | **Trabalhar agora** stays the one brass button, with the agent in charge; the choice is a plain tile beside it. |
| Whom you can call | [after](after-work-with-pick-phone.png) | [after](after-work-with-pick-desktop.png) | One row per agent: portrait, name, specialty in a few words (the title when the specialty is a whole sentence); the agent in charge marked **PADRÃO**. The list scrolls inside the dialog. |
| At work on a task, a session open | [after](after-work-with-pick-marks-phone.png) | [after](after-work-with-pick-marks-desktop.png) | **TRABALHANDO** with the task's name ("abre a conversa dessa tarefa"); **SESSÃO ABERTA** ("volta para ela"); both edged in brass. |
| Another agent while one's session is open | [after](after-work-with-switch-phone.png) | [after](after-work-with-switch-desktop.png) | What ends, that the summary is kept and that uncommitted work stays in the folder. **Voltar para Davi** (ends nothing, no confirmation), **Encerrar a de Davi e abrir com Lia**, **Cancelar**. |
| The Live tab | [before](before-work-with-live-phone.png) · [after](after-work-with-live-phone.png) | [before](before-work-with-live-desktop.png) · [after](after-work-with-live-desktop.png) | The session's card says **Trabalhar agora com Davi** with his portrait; its messages carry his name (before: the agent in charge's). |
| The agent's card in Crew | [before](before-work-with-card-phone.png) · [after](after-work-with-card-phone.png) | [before](before-work-with-card-desktop.png) · [after](after-work-with-card-desktop.png) | **Trabalhar agora com Lia** first among the card's actions; for Marina, at work, **Conversar com Marina**; in projects with no clone of yours, off with the reason. |

## Decisions taken

- **One primary, one choice.** **Trabalhar agora** keeps opening with the agent in charge, in brass: the owner's usual click does not change. Choosing someone else is a second, plain tile that says what it does ("Trabalhar com outro agente") and whom it offers. It shows only when the project has someone besides the agent in charge.
- **A list, not a menu.** A dialog with a row per agent, like the task chooser beside it (`#task-dialog`): portrait, name and specialty are what tell the agents apart at a glance; a menu of names would not. Rows are compact (one line of who it is) so a phone shows five at once; what choosing does is written only where it differs (a task's conversation, back to the session open).
- **The switch asks, the way back does not.** One Work now session per project (they share the clone): choosing another agent while one is open asks in plain words, with **Voltar para <nome>** as a plain button that ends nothing. Ending writes the summary first, so that request may take longer than a usual one: the app waits up to two minutes and says so if it does not answer (no control stays frozen).
- **Crew's button is the agent's own.** On each active agent's card of a project: **Trabalhar agora com <nome>**, **Conversar com <nome>** when it is at work on a task there, **Voltar à sessão com <nome>** when its session is open. Never on the manager nor a deactivated agent; off, with the same reason as the project's page, where the owner's clone is not on this computer (the state now says so per project). The team lead, who has no card, gets it under its facts.
- **Whose session, everywhere.** The page's button, the Live tab's card, the session's portrait and title, the In progress table and the agent's messages all name the session's own agent; older sessions keep showing the agent in charge.

## What was looked at

- **Small phone (360×780):** the page, the list, the marks, the question and the card: nothing scrolls sideways, no text cut; the question's three buttons wrap whole. The same on Android (412×915) and iPhone (390×844).
- **Keyboard and zoom:** the `task-talk` screen on the three phones (the reply typed with the keyboard open: field and Send whole, uncovered) and the keyboard states at 360 px with zoom 1.02 and 1.1 (the Manager tab, a live session, an agent's panel, a task's conversation): all in sight, nothing moved after the keyboard closed.
- **Every screen:** `scripts/phone-width.test.mjs` with the list (`work now, choose the agent`) and the question (`dialog switch-dialog`) among its screens.
