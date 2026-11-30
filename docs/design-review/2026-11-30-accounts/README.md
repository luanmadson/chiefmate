# Design review: the Claude accounts at a glance (30/11/2026)

The accounts work of this run gave each Claude account a folder of its own, checks who is signed in to each folder, lets the manager switch accounts and sign them in with the owner's authorization, and gives a run's pass past the limits to one step only. This review draws what that work exposes, without changing what it does:

- **Usage, Your Claude accounts**: each card says at a glance its state, its folder (its own, or the one shared with the terminal, to be moved), who is signed in and who should be, until when, and whether its crew waits; one large action when one is needed (the assisted sign-in); the manager's latest switches, folded.
- **The notices** of the accounts: short Portuguese, the action in one button, and what needs the owner before what the manager handles.
- **Operations**: the mark of a run going past the limits, with who allowed it, when and which step, in the queue and on the run going on; and why a run waits for its account.

The data is made up (the owner "Ana", the projects Loja virtual, Blog de receitas and Manual do cliente, addresses at `example.com`, `example.net`, `example.org` and `consultoria.example`, organizations "Example …"). No real e-mail or organization appears.

## The scene

Four made-up accounts:

| Account | Folder | What is going on |
| --- | --- | --- |
| Team (default) | Claude Code's own, shared with the terminal | The terminal signed in to the Max account there: its folder shows Max's identity, not the Team's it was pinned to. Its crew waits. |
| Max | its own | All good, but its sign-in ends within the warning (in 5 days). |
| Estudos | its own | An assisted sign-in waits for the owner; its crew waits for it to be checked. |
| Consultoria | its own | No one is signed in any more; its crew waits. |

Projects: Loja virtual on Team, Blog de receitas on Max, Manual do cliente on Consultoria. The manager switched the blog and the new sessions from Team to Max (with reasons). A run of the blog goes on past the limits (allowed by the owner), another waits in the queue with the manager's pass, and the runs of Loja virtual and Manual do cliente wait for their accounts.

## Before and after

Usage, Your Claude accounts, on the computer. Before: one gray line per card ("Outra conta logada (…): a equipe espera o gerente · pasta dividida com o seu terminal"), the state mixed into it, nothing about Estudos waiting for the owner, the switches nowhere, and a small **Renovar o login** on the Team that started the old sign-in: in the folder shared with the terminal, with whatever account the usual browser had (how the Team got replaced in the first place). After: the state beside the name in its color, what it means right under it (brass when it is the owner's to do), the facts in two columns, one large button, and **Últimas trocas** folded.

| Before | After |
| --- | --- |
| ![Before: Usage on the computer](before-accounts-desktop.png) | ![After: Usage on the computer](after-accounts-desktop.png) |

The latest switches unfolded (computer and iPhone):

| Computer | iPhone |
| --- | --- |
| ![After: the switches unfolded on the computer](after-accounts-switches-desktop.png) | ![After: the switches unfolded on the iPhone](after-accounts-switches-iphone.png) |

Usage on an Android phone (the remote access: the sign-in opens only on the computer, so the card says so in place of the button):

| Before | After |
| --- | --- |
| ![Before: Team on Android](before-accounts-android.png) | ![After: Team on Android](after-accounts-android.png) |
| ![Before: Consultoria on Android](before-accounts-4-android.png) | ![After: Consultoria on Android](after-accounts-4-android.png) |

| Max, sign-in ending (after) | Estudos, waiting for the owner (after) | Team on the iPhone (after) |
| --- | --- | --- |
| ![After: Max on Android](after-accounts-2-android.png) | ![After: Estudos on Android](after-accounts-3-android.png) | ![After: Team on the iPhone](after-accounts-iphone.png) |

The notices, all unfolded. Before: the identity alarms first, then the assisted sign-in that waits for the owner, long texts in the third person, the Team's sign-in told to be renewed with `claude auth login` in a terminal (which would sign in whatever account the browser has, on the folder shared with the terminal), and **Entrar** buttons that started that old sign-in. After: the sign-in that waits for the owner first, the manager's alarms after it marked **O gerente cuida disso**, texts that start with what the owner does (or "Nada a fazer agora"), and the action in one button.

| Before | After |
| --- | --- |
| ![Before: the notices on the computer](before-notices-desktop.png) | ![After: the notices on the computer](after-notices-desktop.png) |
| ![Before: the notices on Android](before-notices-android.png) | ![After: the notices on Android](after-notices-android.png) |

| iPhone (after) |
| --- |
| ![After: the notices on the iPhone](after-notices-iphone.png) |

Operations: the run going past the limits. Before: the tag **Acima do limite** alone; who allowed it and when only in a tooltip, which a phone never shows. After: a line under it, in the tag's color.

| Before | After |
| --- | --- |
| ![Before: the run going on, Android](before-operations-live-android.png) | ![After: the run going on, Android](after-operations-live-android.png) |

| Computer (after) |
| --- |
| ![After: Operations on the computer](after-operations-desktop.png) |

The queue: the pass of a waiting run, and why the runs wait for their accounts.

| Before | After |
| --- | --- |
| ![Before: the queue on the computer](before-operations-queue-desktop.png) | ![After: the queue on the computer](after-operations-queue-desktop.png) |
| ![Before: the queue on Android](before-operations-queue-android.png) | ![After: the queue on Android](after-operations-queue-android.png) |

| iPhone (after) |
| --- |
| ![After: the queue on the iPhone](after-operations-queue-iphone.png) |

## What to check

| Screen | Computer | Android | iPhone | What to check |
| --- | --- | --- | --- | --- |
| Usage, Team | [after](after-accounts-desktop.png) | [after](after-accounts-android.png) | [after](after-accounts-iphone.png) | **Outra conta entrou** in red beside the name, a red line on the card's left; **Pasta** in yellow: "A mesma do seu terminal: o gerente vai passá-la para uma pasta própria"; **Conta** and **Esperada** side by side; **Equipe: espera o gerente**; on the computer, the brass button **Passar para uma pasta própria e entrar**; on a phone, "Para entrar, abra o app no computador onde o Chiefmate roda." |
| Usage, Max | [after](after-accounts-desktop.png) | [after](after-accounts-2-android.png) | | **Login vence em breve** in yellow; brass note "Vence até …, talvez antes. Renove antes disso: só você pode."; **Renovar o login** on the computer. |
| Usage, Estudos | [after](after-accounts-desktop.png) | [after](after-accounts-3-android.png) | | **Esperando o seu login** in brass; brass note "Entre com a\*\*\*@example.org · pro na janela privada…"; **Equipe: espera o login ser conferido**; no button (a second sign-in would replace the one waiting). |
| Usage, Consultoria | | [after](after-accounts-4-android.png) | | **Sem ninguém logado** in red; **Conta: Ninguém**; **Equipe: espera o login**; **Últimas trocas (1)** folded. |
| Latest switches | [after](after-accounts-switches-desktop.png) | | [after](after-accounts-switches-iphone.png) | **Últimas trocas (n)**, newest first: date, what moved ("O projeto Blog de receitas passa de Team para Max (a partir da próxima etapa)") and **Motivo do gerente: …**; on a touch screen its line is 44 px tall. |
| Notices | [after](after-notices-desktop.png) | [after](after-notices-android.png) | [after](after-notices-iphone.png) | **Entre em Estudos na janela que abriu** first; the three account alarms say **O gerente cuida disso**; the Team's notices offer **Passar para pasta própria**, Max's **Renovar o login**, Consultoria's **Entrar**; the switches say **O gerente trocou uma conta**; on a phone **Ver a conta**. |
| Run past the limits | [after](after-operations-desktop.png) | [after](after-operations-live-android.png) | | Under **Acima do limite**, "▲ Liberado por você · 30/11 … · só a etapa 1 passa do limite", in the tag's color. |
| Queue | [after](after-operations-queue-desktop.png) | [after](after-operations-queue-android.png) | [after](after-operations-queue-iphone.png) | **Esperando a conta** with "A pasta de Team mostra outra conta: espera o gerente" (start: **quando o gerente confirmar a conta**) and "Ninguém está logado em Consultoria: espera o login" (start: **quando alguém entrar na conta**); the blog's run with **Acima do limite** and "▲ Liberado pelo gerente · … · só a etapa que ela retoma passa do limite". |

Contrast: every new text is in colors the app already uses on its dark panels (`--text`, `--muted`, `--warn`, `--error`, `--urgent`, `--important`, the brass `--accent`), each 4.5:1 or more on `--raised`. Corners stay square and the lines thin; brass is the one accent (the action, what the owner must do, and a sign-in waiting for them).

## How it was captured

With the phone check of `scripts/phone-keyboard/` (its README), and its accounts scene: a temporary Chiefmate in `.tmp/`, the made-up data above, a stand-in Claude Code that only answers `auth status --json` from a `who.json` in each made-up folder (so the server reads, pins and judges each folder's identity itself), and headless Edge at 1440×900 (computer), 412×915 (Android) and 390×844 (iPhone). On the computer Usage opens at the app's own address, as on that computer, so its sign-in buttons show; Operations and the phones go through the remote access's stand-in, which also shows the made-up run of the blog at work, with its pass as the server gives it.

```
git archive <commit before this review> src agents ui package.json | tar -x -C .tmp/before-app
node scripts/phone-keyboard/run.mjs --phones desktop,android,iphone --screens accounts-usage,accounts-operations --prefix before --out <dir> --app-from .tmp/before-app
node scripts/phone-keyboard/run.mjs --phones desktop,android,iphone --screens accounts-usage,accounts-operations --prefix after --out <dir>
```

No real browser window, sign-in or Claude Code ran; everything the runs started ended with them.

## Left as it is

- The account notice "Entre na conta do Claude Consultoria (consultoria)" (an account no one ever signed in to) also shows for an account whose sign-in went away, beside the alarm "Ninguém está logado em Consultoria": the same fact told twice, from two checks (`loginWarnings` and the identity's).
- The Team's sign-in warning is the Max account's sign-in that is in its folder now; it goes away with the move.
- Touch targets: only **Socorro** (32 px) and **Ligado** (28 px) in the phone's title bar stay under 44 px, as before this review.
