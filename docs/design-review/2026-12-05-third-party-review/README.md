# Design review: work someone else reviews

In a project whose work someone else reviews and merges (`"merge_by_owner": false`), the pull requests showed in **Needs you** as matters of the owner's: counted in the menu and the tab, with a level badge (or none, on an old run), and a **Recommends: Approve** pointing at a button the card did not have. The server side now gives these cards no level, no recommendation and no Approve, never counts them, and reads their state and reviewers on GitHub (`thirdPartyCard` in `src/decisions.mjs`; README's "Work someone else reviews"). This review gives them their own follow-up place in the app: the fold **Waiting for someone else's review**, with short entries instead of full decision cards (`followCardHtml` in `ui/app.js`, `.follow-*` in `ui/style.css`).

**See it side by side:** [before-after.html](before-after.html) opens in any browser, on a phone too, with numbered marks (dashed red: a problem; green: the change).

Made-up data: the shop "Loja virtual" (one crew delivery, the owner's) and two projects whose work someone else reviews: "Portal do clube" (its reviewer named in its settings, Bia Souza) and "Guia aberto" (none named; GitHub says @carla-m, or nobody). Six of their pull requests: #18 an old run with no level and the old verdict ("Recommendation: aprovar"), #52 with changes requested, #53 waiting with nobody named, #54 approved, #19 merged and #50 closed on GitHub.

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md), scene `needs-third` (`seed-needs.mjs`; what GitHub says of those pull requests is a made-up file, read through `CHIEFMATE_PR_STATES`, so GitHub is never asked): a temporary Chiefmate on that data, headless Edge, the interface in Brazilian Portuguese, at 360×780 (small phone) and 1366×768 (laptop). *Before* is `main` before this run (`--app-from` an archive of it); *after* is this branch.

```
node scripts/phone-keyboard/run.mjs --screens needs-third --phones small,laptop --names small=phone,laptop=desktop --prefix after --out <folder>
node scripts/phone-keyboard/run.mjs --screens needs-third --phones small,laptop --names small=phone,laptop=desktop --prefix before --app-from <archive> --out <folder>
```

## Before and after

| Scene | Small phone | Laptop | What to check |
|---|---|---|---|
| Needs you as it opens | [before](before-needs-third-phone.png) · [after](after-needs-third-phone.png) | [before](before-needs-third-desktop.png) · [after](after-needs-third-desktop.png) | **1 assunto espera por você** and **1** in the menu and the tab (before: 7, six of them someone else's). The fold's title: **Aguardando revisão de outra pessoa (4) · 1 com mudanças pedidas · 1 esperando há mais de uma semana**. |
| Needs you, whole | [before](before-needs-third-whole-phone.png) · [after](after-needs-third-whole-phone.png) | [before](before-needs-third-whole-desktop.png) | Before: six full cards with **Nível 2** or no level, **Recomenda: Aprovar** on the old #18, and only **Ocultar**. After: no level, no kind word, no Approve, no recommendation to approve. |
| The fold, open | [after](after-needs-third-third-phone.png) | [after](after-needs-third-third-desktop.png) | Said once at the top: nothing here waits for you. Each entry: project · PR number, its state on GitHub with its mark (○ waiting, ! changes requested in amber, ✓ approved), **Quem revisa** and **esperando há …**; after a week, **vale cobrar** and **Cobrar no GitHub** recommended. #19 and #50, merged and closed on GitHub, are gone by themselves. |
| An entry's opinion, unfolded | [after](after-needs-third-opinion-phone.png) | [after](after-needs-third-opinion-desktop.png) | The summary says the verdict for the reviewer (**Parecer para quem revisa: Pronto para juntar**); inside, the review's signs, the whole verdict, what was done, and the links to the pull request and the run. |

**With the delivery's brief.** The deliveries' brief ([its review](../2026-12-05-deliveries-brief/)) reached the app meanwhile: an entry shows it too, then what opens the delivery (pull request, before and after, full report), without the line "Nothing to do besides reviewing it.", which is for the owner's own reviews. The captures above predate it; these show it: [small phone](brief-needs-third-phone.png) · [laptop](brief-needs-third-desktop.png).

## Decisions taken

- **An entry, not a card.** Nothing is asked of the owner, so the entry has none of a decision card's signals: no attention color (a grey edge), no kind icon or word, no level badge, no portrait. The fold's title already says what they are. What is left is what the owner follows: where (project and number), how it stands on GitHub, who has it and for how long.
- **The state first, with its own mark.** One line per entry, its shape and not only its color: ○ waiting for the review, **!** changes requested (amber, the only one that stands out), ✓ approved, × closed, · not read yet. Who reviews comes from the project's settings, else GitHub; with nobody, it says **ninguém indicado no GitHub**, which is itself worth knowing.
- **What may call for a reminder rises.** Entries with changes requested or a week waiting come first, the rest by age; the fold's title counts them, so the owner sees it without opening. After a week, **Cobrar no GitHub** is the recommended button (brass, with its tag): a reminder, never an approval.
- **The opinion folded, its verdict outside.** The verdict written for the reviewer sits in the summary of its fold; its text, signs and links inside, read only when wanted.
- **The owner's outcomes in words, short.** **Cobrar no GitHub** (opens the pull request, a reminder copied to paste there) and **Fechar** (confirmed first; "Whoever reviews it sees it closed" is in the confirmation), each with a one-line consequence short enough for two lines on a phone. **Conversar sobre isto** stays, for asking the crew about requested changes.
- **Merged or closed settles by itself.** Nothing for the owner to clear: the reading of GitHub archives it and its run follows.

## Other card kinds, looked at again

The scenes `needs-each`, `needs-states` and `needs-many` (with the fold now among them) were captured and read card by card: level badge, recommendation, buttons and section agree on every kind (calls, permission, paused run, things to do, push, session and crew pull requests, question, proposal, held merges). One contradiction left was fixed: a pull request with **failed checks** and no recommendation showed **Aprovar** in brass as the main button. Failed checks now leave every button plain (`checksFailed`, now on crew deliveries too, so Approve's confirmation also states the failure).

## What was looked at

- **Phones (360×780, 412×915, 390×844):** `needs-third` (the laptop too), `needs-each`, `needs-states`, `needs-many`: nothing scrolls sideways, no text cut, no tap under 44 px.
- **Keyboard and zoom:** `scripts/phone-keyboard.test.mjs` (`keyboard-needs` and `needs-use` walk the `needs-each` scene, the fold included).
- **Every scene of Needs you:** `scripts/phone-width.test.mjs` now walks `needs-third` with its fold open.
