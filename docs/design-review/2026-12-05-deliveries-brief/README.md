# Deliveries: the brief first, then the links

The owner does not want to read everything to know what the crew delivered. Each delivery now shows first its brief (2 to 4 short lines, stored once on the server: what it is, the result or conclusion, whether it needs the owner), and only after it the buttons, in words, to go deeper. The before and after of a change is one tap away wherever the delivery shows: its row, its run's page and its card in Needs you.

Open [before-after.html](before-after.html) for the pairs with numbered marks (dashed red: a problem; green: the change). Made-up data: three made-up projects, a pull request with a before and after, a branch delivered in the clone, a routine's result and three studies (`scripts/phone-keyboard/seed.mjs`, the `deliveries` scene). Phone 360×780, desktop 1366×768, the interface in Brazilian Portuguese.

Captures: `node scripts/phone-keyboard/run.mjs --screens deliveries --phones small,laptop --names small=phone,laptop=desktop --prefix after`; the before with `--app-from` a `git archive` of main before the deliveries' brief (`--prefix before`).

| Where | Before | After |
|---|---|---|
| Deliveries list | One line per file, its first paragraph cut with "…"; only files; "3 nova(s)" | A line on top (kind, **Nova**, **Aguarda o merge** or **Merge feito**, project, who, date); the title in two lines at most; the brief, the line that asks something of the owner in the alert color and "Não precisa de você." in gray; then **Abrir arquivo**, **Ver PR ↗**, **Ver branch e como juntar**, **Antes e depois ↗**, **Relatório completo** |
| Filter by kind | — | Files, pull requests, local branches, routines, with counts, when the list has more than one kind; on a phone, one list to pick from ("Tipo"), so the list doesn't start below two more rows of chips; **Marcar todas como lidas** marks only what the filter shows |
| Studies | Their first paragraph | Their conclusion or recommendation too ("Conclusão: Fechar com a Caixa Verde…") |
| Project's panel | Two file rows, one line each | The newest three, same rows as the list (pull request waiting for you first) |
| Run's page | The request repeated the title; the final summary in full, the buttons after it | **Em resumo** with the brief at the top, then **Abrir pull request**, **Antes e depois ↗**, **Fazer merge** (a local branch says which branch and how it merges); the final summary folded under **Resumo final** |
| Card in Needs you | The title, who reviewed it, the verdict; the pull request only under Details | The brief under the title, then **Ver PR ↗**, **Antes e depois ↗**, **Relatório completo**, before the outcome buttons |

Also fixed while auditing the section:

- Plurals in words, not in brackets: "1 nova de 7 entregas", "6 novas…", "1 entrega nova", "+1 arquivo junto", "+2 arquivos juntos" (and the side nav's hint).
- A run whose summary is its own title no longer repeats it, on its page and in the Log's list.
- The section's description says what is listed now (pull requests, branches, routines) and that each one starts with a short summary.
- A local branch has one button to its run's page, not two to the same page; any button of a row marks it read.
- Run page buttons wrap instead of squeezing their words on a phone.

Checks: nothing scrolls sideways at 360 and 390 px (`node --test scripts/phone-width.test.mjs`, 167 of 167, the wide scene included); the deliveries scene on the phone and the computer scrolls nothing sideways on any of its screens. Every button is 44 px tall on a touch screen; the brief's alert line is the app's `--warn` (7.3:1 or more on the panel and the new rows' brass tint), its quiet line the app's `--muted` (5.3:1 or more).
