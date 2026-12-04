# Design review: project tabs, what is active now

The tabs at the top held every project, and a project the owner had finished stayed there with "Precisa de você" because one board item waited for them. After this change the top shows what is active now; the queued projects come next, quiet; the others are in **Mais (N)**. The rule is in `src/pulse.mjs` (`focusGroup`, `FOCUS_LIMITS`); this review is its look.

**See it side by side:** [before-after.html](before-after.html) opens in any browser, on a phone too.

Made-up data: ten projects. Site da empresa: a live session, the agent's turn. App do celular: a live session, the owner's turn. Loja virtual: the designer at work. Notas de campo: one task in the queue. Central de ajuda: a proposal waits for the owner. Portal do cliente: only a board item. Agenda da equipe: a live session idle for two days. Convite da festa: finished six days ago. Blog de receitas: paused. Laboratório de dados: idle. The owner is "Ana".

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md), scene `projects`: a temporary Chiefmate on that data, headless Edge, the interface in Brazilian Portuguese, at 1366×768 (laptop), 390×844 (iPhone) and 360×780 (small phone). *Before* is main (`--app-from` an archive of it); *after* is this branch.

```
node scripts/phone-keyboard/run.mjs --screens project-tabs --phones laptop,iphone,small --names laptop=desktop,iphone=phone,small=phone360 --prefix after --out <folder>
node scripts/phone-keyboard/run.mjs --screens project-tabs --phones laptop,iphone,small --names laptop=desktop,iphone=phone,small=phone360 --prefix before --app-from <archive of main> --out <folder>
```

## Before and after

| Scene | Laptop | iPhone | Small phone | What to check |
|---|---|---|---|---|
| Several active, some finished | [before](before-titlebar-desktop.png) · [after](after-titlebar-desktop.png) | [before](before-titlebar-phone.png) · [its end](before-tabs-end-phone.png) · [after](after-titlebar-phone.png) | [before](before-titlebar-phone360.png) · [its end](before-tabs-end-phone360.png) · [after](after-titlebar-phone360.png) | Ten tabs before, two lit and a finished one among them. After: three active on a lighter ground, the queued one apart and quiet, **Mais (6)**. |
| **Mais** open | [after](after-more-open-desktop.png) | [after](after-more-open-phone.png) | [after](after-more-open-phone360.png) | Each project with its state, what waits with no hurry (the number outlined, in words) and its latest activity. On a phone, **Todos os projetos** is the last row and stays in sight. |
| Only a board item (Portal do cliente) | [before](before-project-board-desktop.png) · [after](after-project-board-desktop.png) | [before](before-project-board-phone.png) · [after](after-project-board-phone.png) | [before](before-project-board-phone360.png) · [after](after-project-board-phone360.png) | Before: "Precisa de você 1". After: no light; its tab is there only because it is on screen. |
| Session idle for two days (Agenda da equipe) | [before](before-project-idle-desktop.png) · [after](after-project-idle-desktop.png) | [before](before-project-idle-phone.png) · [after](after-project-idle-phone.png) | [before](before-project-idle-phone360.png) · [after](after-project-idle-phone360.png) | Before: "Sua vez" among the active. After: "Sessão parada", whole in view. |
| An urgent call | [before](before-urgent-desktop.png) · [after](after-urgent-desktop.png) | [before](before-urgent-phone.png) · [after](after-urgent-phone.png) | [before](before-urgent-phone360.png) · [after](after-urgent-phone360.png) | After: always first, with the word **Urgente** and a triangle in its count, not only red. |
| Nothing active | [before](before-calm-desktop.png) · [after](after-calm-desktop.png) · [Mais open](after-calm-more-desktop.png) | [before](before-calm-phone.png) · [after](after-calm-phone.png) · [Mais open](after-calm-more-phone.png) | [before](before-calm-phone360.png) · [after](after-calm-phone360.png) · [Mais open](after-calm-more-phone360.png) | After: **Nada ativo agora** and one short sentence (on a phone, only the first part). |

## Decisions taken

- **Never by color alone.** Needs you: solid brass count. Urgent: red, the word and a triangle. No hurry: gray, outlined, and in words inside **Mais**.
- **The phone strip gives its room to the tabs.** "Todos" left it: the bar below already has **Projetos**, and it is the last row of **Mais**. At 360 px almost two tabs fit beside **Mais**, as beside "Todos" before; with both buttons, little more than one did.
- **Nothing moves while the owner reaches.** The pointer, a finger or the keyboard on the strip keeps the tabs' places, and for 4 seconds after; with **Mais** open, its rows keep theirs. What each says is always of now. New activity comes last and takes its place afterwards.
- **The project on screen** is brought into view when it changes, and not pulled back if the owner slid the strip away from it. Each tab has a minimum width, so most changes of its word do not push the others.

## What was looked at

- **Laptop, iPhone, small phone:** the flow's checks (More's list opened, kept by a reading of the app, closed by Esc and a tap outside, opened by Enter; the tabs and rows held still while reached for, the keyboard's focus kept on its row; the project on screen whole in view; every target of the strip at 44 px on a phone) reported no problem.
- **By eye, the strip:** in all 38 captures. **The whole screen, after:** laptop: several active, More open, the urgent call, nothing active, the board item's page. iPhone: the urgent call, nothing active with More open. Small phone: More open, the urgent call, nothing active with More open, the idle session's and the board item's pages.
- **Not shown:** the keyboard open; `scripts/phone-keyboard.test.mjs` covers it.
