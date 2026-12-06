# The changes to the instructions: see what changed, at a glance

The owner wants to see, quickly, what changes in what the agents are told, the way a desktop git client shows a change. Every change to the agents' instructions was already recorded (the instructions' history: who, when, how, why, and only the lines that changed), but the app showed none of it: the project's Context tab listed only the changes saved there, as setting names (`projects.loja.lead.extra_instructions`) with the whole text removed and added again.

Now Deliveries has a second tab, **Instructions**, with the count of new changes, and the same list sits in each project's Context tab and one tap away from each agent's card.

- **The list, a glance first.** Each change in one line: what changed and where ("Notas do projeto Loja virtual: 3 linhas acrescentadas, 1 linha removida"), who made it (the agent's portrait at the list's 44 px, or a plate: VOCÊ, GIT, FORA), the project and date, **NOVA** with a brass edge until it is opened (as in Deliveries), the reason, and where it came from as links: the run, its pull request, the board item, the audit proposal. Filters by project and by agent, each with its count; **Marcar todas como lidas**.
- **A change open.** On a computer, the list on the left and the change on the right, **Lado a lado** (before | after) or **Linhas marcadas** (removed in red with "−", added in green with "+"), only the regions that changed with two lines of context, both texts' line numbers, the unchanged lines between regions counted ("11 linhas sem mudança"), and the summary line on top. Under 1000 px, the list and then the change on its own, with **← Voltar à lista**. On a phone, always marked lines, long lines wrapped, nothing scrolling sideways.
- **Saying why afterwards.** A change with no reason says so and has **Dizer o motivo**: one line, saved with the change (**Mudar o motivo** for one already said).
- **The project's Context tab** shows the same list, its changes only, with **Ver em Entregas**; the changes to the main branch's setting, which are not instructions, stay under **Outras mudanças feitas aqui**.
- **From an agent's card** (a project's Crew), **Mudanças nas instruções** opens the tab filtered by that agent.

Open [before-after.html](before-after.html) for the pairs with numbered marks (dashed red: a problem; green: the change), and [interactive.html](interactive.html) to click between the list, side by side and marked lines on each screen.

Made-up data: six changes to the instructions in made-up projects (Loja virtual, Manual do cliente), by the owner, the manager (with a run, a pull request and an audit proposal), a commit by a made-up author and a hand edit outside the app (`scripts/phone-keyboard/seed-instructions.mjs`, in the `deliveries` scene). Computer 1366×768 (`laptop`), phones 360×780 (`small`) and 390×844 (`iphone`), the interface in Brazilian Portuguese.

Captures: `node scripts/phone-keyboard/run.mjs --screens instructions --phones laptop,small,iphone --prefix after`; the before with `--app-from` a `git archive` of the branch before this change (`--prefix before`).

| Where | Before | After |
|---|---|---|
| Deliveries | Delivered work only; nothing said when an agent's instructions changed | Two tabs, **Trabalho entregue** and **Instruções**, each with its count of new ones; `#instructions` opens the second |
| The list | — | One line per change: what and where, who (portrait or plate), when, why, origin links; **NOVA** with a brass edge; filters by project and agent with counts |
| A change open (computer) | — | List left, change right; **Lado a lado** or **Linhas marcadas**, the choice kept; only the changed regions, line numbers, unchanged lines counted |
| A change open (phone) | — | Its own screen, **← Voltar à lista**, marked lines, one number per line, long lines wrapped |
| A change with no reason | — | "Ninguém disse o motivo ainda." and **Dizer o motivo**, saved with the change |
| Project's Context tab | "Histórico de alterações": setting names and the whole text removed and added again | The project's changes to the instructions, the same list; the main branch's setting under **Outras mudanças feitas aqui** |
| Agent's card (project's Crew) | — | **Mudanças nas instruções**, the tab filtered by that agent |

Also done in the theme:

- A change is read when it is opened, one by one, as a delivery is: the server keeps the entries opened besides the "everything until" mark (`POST /api/instructions/read` with `{ ids }`; `data/instructions/seen.json`), so the tab's count goes down as the owner reads.
- The origins are links: the run's page, its pull request on GitHub, the planning board, and the audit document in the file viewer when it is on this computer.
- A change from a commit shows the commit, its author and subject, the pull request, who merged it and who approved the board item, as recorded.
- Plurals in words ("1 mudança nova", "4 novas de 6 mudanças", "1 linha removida"), never "(s)".
- The phone check walks the new screens (the list, a change open, the reason being written, a change open in the Context tab) at 360 and 390 px, and the keyboard over the reason's field.

Checks: nothing scrolls sideways at 360 and 390 px (`node --test scripts/phone-width.test.mjs`, the wide scene's long lines and names included); the keyboard never covers the reason's field nor its Save button (`keyboard-instructions`); on a touch screen every button is 44 px tall. The added and removed tints are the app's `--ok` and `--error` at 12% over the panel: the text on them 11.2:1 or more, their line numbers and signs 5.1:1 or more; the muted meta lines 5.1:1 or more, on a new row's brass tint too.
