# Design review: project tabs, Needs you and In progress

Moving around the app with several projects at once. Before this change, a project was reached through a small **Projetos…** list in the title bar (hidden on a phone), nothing showed at a glance which project had an agent at work, the owner's turn in a live session or something waiting for the owner, and what waited for the owner was spread over three sections: Decisões, Operação (session permissions, notices) and Planejamento (its own **Decidir** block). After it, a row of project tabs sits under the title bar on every screen, each with its state; **Precisa de você** gathers everything that waits for the owner; **Em andamento** shows what runs; Planejamento shows the board and only links to Precisa de você.

Made-up data: seven projects, one in each state. Site da empresa: a live session, the agent's turn. App do celular: a live session, the owner's turn. Loja virtual: the designer at work on a run. Central de ajuda: a proposal triaged by the manager (#1, Busca nas perguntas frequentes) waits for the owner. Notas de campo: one task in the queue. Blog de receitas: paused by the owner. Laboratório de dados: idle. The owner is "Ana".

**How it was captured.** With [the phone check](../../../scripts/phone-keyboard/README.md), its `project-tabs` scene: a temporary Chiefmate on that data, headless Edge as a computer (1366×768) and as an iPhone (390×844, touch), the interface in Brazilian Portuguese. The app has one theme, dark. *Before* is main before this change; *after*, this branch. The check also listed every target under 44 px on the phone: after, only the **Detalhes** fold of a project's page (a full-width row, 21 px high), as before.

## Audit (before)

**What confuses**
- No way to tell, without opening each project, where an agent is working, where it is the owner's turn in a live session, or where something waits. The **Projetos…** list in the title bar gives names only, and on a phone it is hidden.
- Operação said "Parado / Ninguém trabalhando" for a project with a live session open, and "Parado" for Central de ajuda, which had something waiting for the owner. (The first was fixed in step 1 of this run.)
- On a phone, Planejamento squeezed each board item into a column one word wide (the drag handle, the face and three buttons took the row).
- The phone hides each section's description, so nothing says what Decisões, Operação or Planejamento is for.

**What repeats**
- A proposal waiting for the owner appeared twice: as a card in Decisões and in Planejamento's **Decidir** block, with buttons that did the same thing.
- Session permissions and the board's "waiting for you" notices showed in Operação and Planejamento, apart from the Decisões cards.
- The title bar's FOCO line repeats the queue that Operação shows (left as is: see the proposal below).

**What is missing**
- A permanent, per-project state, ordered by use.
- A usage line where the work runs (it was only in the status bar and Consumo).
- From a project's card in Operação, a way to what waits for that project.

## Before and after

| Screen | Computer | Phone | What to check |
|---|---|---|---|
| Title bar and project tabs | [before](before-titlebar-desktop.png) · [after](after-titlebar-desktop.png) | [before](before-titlebar-phone.png) · [after](after-titlebar-phone.png) · [middle of the row](after-tabs-middle-phone.png) · [end of the row](after-tabs-end-phone.png) | Before: the **Projetos…** list (open in the computer capture), names only. After: one tab per project under the title bar: a mark, the name and its state in words (**Vez do agente**, **Sua vez**, **Equipe: Designer**, **Precisa de você** with its count, **Na fila: 1**, **Pausado por você**, **Ocioso**), open projects first by last activity, a thin divider, the rest, and **Todos os projetos** (**Todos** on the phone) at the end. **Central de ajuda** stands out: brass background, a brass line on top and the count. On the phone the row scrolls sideways, each tab 48 px high with 8 px between. |
| Precisa de você (was Decisões) | [before](before-decisions-desktop.png) · [after](after-decisions-desktop.png) | [before](before-decisions-phone.png) · [after](after-decisions-phone.png) | The new name and one sentence on what it is for, on the phone too. The proposal's card; the bottom bar says **Para você 1**, the same count as the tab. |
| Em andamento (was Operação) | [before](before-operations-desktop.png) · [after](after-operations-desktop.png) | [before](before-operations-phone.png) · [after](after-operations-phone.png) | Its sentence, then **Uso: ainda não lido. Ver Consumo** (with usage read: the 5-hour window and the week). Site da empresa and App do celular show their live session and whose turn it is instead of "Ninguém trabalhando"; Central de ajuda shows **Precisa de você: 1**, a link. |
| Planejamento | [before](before-planning-desktop.png) · [after](after-planning-desktop.png) | [before](before-planning-phone.png) · [after](after-planning-phone.png) | Before: the **Decidir** block with the proposal, on the phone one word per line. After: one line, "1 item(ns) do quadro esperam você em Precisa de você", and **Abrir Precisa de você**; the board below. On the phone each item reads across: the number, then the title, its summary and details on the full width, then the project, priority and state, then the buttons. |
| A project's page | [before](before-project-desktop.png) · [after](after-project-desktop.png) | [before](before-project-phone.png) · [after](after-project-phone.png) | The project's tab marked (a lighter background and a white line under it). **Equipe agora** shows the live session instead of "Ninguém trabalhando nele". |
| Projetos | [before](before-projects-desktop.png) · [after](after-projects-desktop.png) | [before](before-projects-phone.png) · [after](after-projects-phone.png) | **Todos os projetos** marked at the end of the row. |
| Conversa | [before](before-conversation-desktop.png) · [after](after-conversation-desktop.png) | [before](before-conversation-phone.png) · [after](after-conversation-phone.png) | The row stays above the conversation; it hides while the keyboard is open, so the field keeps its room. |

## Decisions taken

- **Addresses kept.** `#decisions` and `#operations` still open the two sections; `#needs-you` and `#in-progress` open them too.
- **Tab order** is the one asked for: open projects (live, crew, waiting, queued) by last activity, then the rest. On a phone that can put a waiting project off screen at first, as here (Central de ajuda is the fourth tab); the bottom bar's **Para você** count still shows it at once.
- **Never color alone.** Each state has its own mark (a dot, the terminal sign, a square with a bar, lines, two bars, an empty square) and its word on the tab; each tab has an `aria-label` and a `title` with the whole sentence ("Central de ajuda: Precisa de você: 1"; "Site da empresa: Sessão ao vivo: Claude Code, vez do agente"). A tab where an agent works breathes softly; a waiting one holds a steady highlight; neither moves under reduced motion or calm mode.
- **Calls stay in the call bar** at the top of the page; Precisa de você says how many there are and where.
- **The proposals' order** (drag to reorder) stays in Planejamento, folded under **Ordem das propostas**; deciding moved to Precisa de você.
- **Phone title bar:** **Ligado**, **Não estou aqui** and the focus chip are 44 px high without borders, so the bar stays light; only the focus chip itself is tapped, not the empty space around it.
- **Phone bottom bar:** the long names do not fit, so it shows **Para você** and **Andamento** (screen readers still hear the whole name).

## Proposed, not built

- The title bar's FOCO line now repeats what the tabs and Em andamento show; whether to drop it or keep it only on the computer is a change of direction, so it went to the board as a proposal.
