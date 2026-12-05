# Design review: counts in words

The app said its counts with a hedge: "1 pausado(s)" in the title bar, on every screen; "1 item(ns) do quadro esperam você" in Planning (a hedged noun and a plural verb for one item); "0 processo(s)" under each project; "5 agente(s) ativo(s) em 10 projeto(s)" and "1 sessão(ões) ao vivo" in Crew. About ninety texts did it, in the app and in what the server writes (cards, notices, a run's notes). Each one now says its word in the singular or the plural, so it reads at a glance and is shorter.

**How.** A text says a count's word with `{count:one|other}`: the first form when `count` is 1, the second otherwise, and either may hold `{count}` itself (`fill` in `ui/i18n.js`, the same rule in `src/i18n.mjs`). The English source uses it too ("1 file", "2 files"), and a translation may choose where the English needs none (`"{count} paused"`: `"{count} {count:pausado|pausados}"`). `npm run check` fails on a broken choice and warns on a new "(s)". Rule 2 of the [playbook](../../playbook.md) says so.

**See it side by side:** [before-after.html](before-after.html) opens in any browser, on a phone too, with numbered marks (dashed red: a problem; green: the change).

Made-up data: the phone check's projects scene (the shop "Loja virtual", "Blog de receitas" paused by the owner, the proposal "Busca nas perguntas frequentes").

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md): screen `audit` on a phone at 390×844, and screen `project-tabs` on a laptop at 1366×768, the interface in Brazilian Portuguese. *Before* is `main` before this run (`--app-from` an archive of it on the laptop; the phone's before was taken before the change); *after* is this branch. The phone's captures are cut to the screen's top.

```
node scripts/phone-keyboard/run.mjs --screens audit --phones iphone --names iphone=phone --prefix after --out <folder>
node scripts/phone-keyboard/run.mjs --screens project-tabs --phones laptop --names laptop=desktop --prefix before --app-from <archive> --out <folder>
```

## Before and after

| Scene | Phone | Laptop | What to check |
|---|---|---|---|
| Title bar | [before](before-the-title-bar-and-projects-phone.png) · [after](after-the-title-bar-and-projects-phone.png) | [before](before-planning-desktop.png) · [after](after-planning-desktop.png) | **1 pausado** (before: "1 pausado(s)"); two paused projects read "2 pausados". |
| Planning | [before](before-planning-phone.png) · [after](after-planning-phone.png) | [before](before-planning-desktop.png) · [after](after-planning-desktop.png) | **1 item do quadro espera você em Precisa de você** and **1 item espera sua ação aqui, no quadro** (before: "1 item(ns) … esperam"). On the phone the first line fits on one line. |
| Projects | [before](before-the-title-bar-and-projects-phone.png) · [after](after-the-title-bar-and-projects-phone.png) | [before](before-projects-desktop.png) · [after](after-projects-desktop.png) | **0 processos** under each project (before: "0 processo(s)"). |
| Crew | [before](before-crew-phone.png) · [after](after-crew-phone.png) | — | **5 agentes ativos em 10 projetos** and **1 sessão ao vivo** on a project's line. |

Not in the captures, same rule: the cards of a pull request ("3 arquivos", "1 verificação falhou", "A verificação no GitHub passou"), the main branch's push card, the cleanup's questions, the queue's notices, the window resets, Deliveries, the charts, the agents' records and the Log.
