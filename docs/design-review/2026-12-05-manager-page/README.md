# The manager's page in the project strip, and larger portraits

The owner wanted to reach the manager from the same strip where projects are chosen, and found the crew's portraits too small to read a state or its movement. The strip now starts with **Gerente** (Manager), set apart from the projects, with the manager's portrait moving in its state; it opens the manager's own page, shaped as a project's. The portraits seen every day are larger, the whole bust from 44 px up.

Open [before-after.html](before-after.html) for the pairs with numbered marks (dashed red: a problem; green: the change). Made-up data: three made-up projects, two calls waiting for the owner (`scripts/phone-keyboard/seed.mjs`, the `action` scene); the manager answering, the generalist at work on a run in Manual do cliente and the designer waiting are made up in the page by the flow. The live session's pair comes from the `work-with` flow (a Work now session with the writer, made-up names). Phone 390×844, desktop 1440×900, the interface in Brazilian Portuguese.

Captures: `node scripts/phone-keyboard/run.mjs --screens manager-page --phones desktop,iphone --names iphone=phone --prefix after` (`operations-live` is In progress at the Running now card, under the call bar; it gives `at-work-phone`) and `--screens work-with --phones iphone` (`work-with-live` gives `live-session-phone`); the before with `--app-from` a `git archive` of main before this change (`--prefix before`; there, `#manager-page` opens the Conversation).

| Where | Before | After |
|---|---|---|
| Project strip | Projects only | **Gerente** first, apart from the projects: the portrait (30 px) in the manager's state, the name and the state in a word (**Respondendo**, **Equipe trabalhando**, **No ar**, a problem in amber or red); lit as the page on screen |
| Manager's page | — | `#manager-page`: the head (72 px portrait, what the manager does, state, model) and tabs with their own addresses: **Conversa** (default), **Decidiu sozinho** (`/decided`), **Precisa de você** (`/needs`, with its count), **Fila** (`/queue`, with its count), **Contas e uso** (`/usage`) |
| Conversa tab | — | The conversation of the Conversation section, borrowed as a project's Manager tab does; on the computer it fills the room under the tabs with its field in view, on a phone it opens down at the field; typing on a phone hides the head and tabs |
| Call bar | 30 px, a close crop | 48 px (44 px on a phone), the whole portrait |
| Conversation | 20 px beside the manager's messages | 36 px |
| A live session's conversation, the agent's panel conversation | 20 px | 36 px |
| A consulted member's card in a live session | 30 px (drawn 40, held at 30 by its rule) | 40 px |
| Focus cards' line of who is working (In progress) | 20 px | 36 px, beside the live dot and the name |
| The manager at the top of the org chart (Crew) | 22 px | 36 px |
| The band of notices under the title bar | 20 px | 28 px |
| Needs you cards | 24 px | 36 px |
| Crew lists, a run's steps, a project's runs, In progress roster | 30 px (team lead 34 px) | 44 px (team lead 48 px), the whole portrait |
| Agent at work in In progress | 56 px (40 px on a phone) | 72 px (56 px on a phone) |
| Agent's panel, agent in charge | 64 px (48 px on a phone), 72 px | 88 px (64 px on a phone; 40 px in the compact header from 1000 px wide), 88 px |
| Title bar | 22 px | 28 px |

What the page reuses, without new sections: the conversation, the record of decisions (`by` other than the owner), the Needs you cards and the Usage meters (moved into the page while its tab is open and given back when it closes, so their own code and listeners keep working), and the queue (drawn again from the same HTML). The Conversation section and the project pages behave as before.

Checks: `npm run check`, `npm run smoke`, `npm test`; nothing scrolls sideways at 360 and 390 px (`node --test scripts/phone-width.test.mjs`, the manager's page and its five tabs added to `SCREENS`); the flow above reports no sideways scroll on any of its screens, on the phone and the computer. The strip item is 42 px high on the computer and 36 px with 46 px to tap on a phone; its words use the app's `--strong` and state colors on the strip's ground.
