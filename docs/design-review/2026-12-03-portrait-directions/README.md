# Design review: directions for the crew's portraits

A study, with nothing of the app changed: ways to draw the crew, for the owner to choose one, in two rounds. The portraits of [2026-12-02](../2026-12-02-portraits/README.md) are drawn realistically, which vector drawing does worst, and an agent with no `look` gets everything drawn from its id, its gender included. Both rounds use languages in which drawing by code is strong.

Made-up data: an owner, three projects and nine agents with invented names and looks. Captured on a temporary Chiefmate with its own data folder, in headless Edge, as a computer (1366×768) and a phone (390×844), the interface in Brazilian Portuguese. No image generator, no download, no dependency.

**Result: no direction was chosen, and the app keeps its portraits.** Neither round pleased. Of the second one, the original line bust was preferred, without being satisfactory either. A next round should be more expressive and show details, expressions and animation, not only still images.

## Second round, refused: bots, from the original drawing

The owner found the first round strange, and asked to start from the app's original line bust, more bot and tech, not human. Here a small screen of lights takes the face's place and shows the state itself; the frame takes the state's color, with no mark in the corner.

All of them, at 88, 34 and 20 px, and their states at 72, 30 and 20 px: [directions-2.png](directions-2.png).

| Direction | What it is | Weak point | Gender | Screens |
|---|---|---|---|---|
| Crew bot (recommended) | The original line bust, in the agent's color and with an accessory of the function, redrawn with cut corners and a lit visor. | The least different from the original. | A bot: only a broader or narrower jaw and shoulders, from the declared features; neutral when none is declared. | [cards](crew-bot-cards-desktop.png) · [org chart](crew-bot-org-phone.png) · [call bar](crew-bot-call-phone.png) |
| Automaton | The same bot in solid steel plates, lit from one side, with a wide visor. | Dark: at 20 px the body fades and the visor and accessory remain. | The same slight sign. | [cards](automaton-cards-desktop.png) · [org chart](automaton-org-phone.png) · [call bar](automaton-call-phone.png) |
| Lens | A machine's eye: a ring for the function, its emblem in the middle. | Two agents of one function differ only by color; the emblem gives way to the state's sign. Round, in an app of square corners. | No figure. | [cards](lens-cards-desktop.png) · [org chart](lens-org-phone.png) · [call bar](lens-call-phone.png) |

## First round, refused

Here the state is told by the frame and a mark in the corner, always the same ones.

All of them, at 88, 34 and 20 px, and their states at 72, 30 and 20 px: [directions.png](directions.png). The screens today: [crew cards](before-cards-desktop.png), [org chart](before-org-phone.png), [call bar](before-call-phone.png).

| Direction | From the real world | What it conveys | Weak point | Gender | Screens |
|---|---|---|---|---|---|
| Hard light | 1950s film posters, magazine covers | A frontal bust in flat cuts, half in shadow: experienced people at work. Reads best at 20 to 34 px, and the eyes follow the state. | Small details go at 20 px. | Reads at once: hair, brow, jaw, neck, beard. | [cards](hard-light-cards-desktop.png) · [org chart](hard-light-org-phone.png) · [call bar](hard-light-call-phone.png) |
| Banknote engraving | Banknotes, stamps, medals | A profile in lines of varying thickness over a guilloche: the authority of an institution. | The lines need 70 px; under it, a flat profile. Little expression. | Reads, a little slower when small. | [cards](engraving-cards-desktop.png) · [org chart](engraving-org-phone.png) · [call bar](engraving-call-phone.png) |
| Shoulder board | A ship officer's epaulette | Two letters of the name, the function's device and the rank's stripes: the hierarchy in sight. | Cold; names that share two letters need another one. | No figure. | [cards](shoulder-board-cards-desktop.png) · [org chart](shoulder-board-org-phone.png) · [call bar](shoulder-board-call-phone.png) |
| Signal flags | The International Code of Signals | The name as ships spell it: a tie to the app's own name. | Nobody knows the alphabet by heart; the colors compete with the alerts'. | No figure. | [cards](flags-cards-desktop.png) · [org chart](flags-org-phone.png) · [call bar](flags-call-phone.png) |

## Ideas that go with any of them

Tagged in green in the captures:

- **A, the function's color**: a band on the edge of the card, the org chart's row, the speech bubble and the call.
- **B, the rank's stripes**: brass strokes beside the rank (mid-level 2, senior 3, team lead 4).
- **C, a larger portrait for who talks to you**: 46 px in the call bar (30 today), 30 px in the conversation (20 today).

## The drawings

`study/`: each direction exports `face(agent, state, size, label)`, the same as `ui/faces.js`, over what they share in `common.mjs`. The second round is `crewbot.mjs`, `automaton.mjs` and `lens.mjs`, over `tech.mjs` (heads, eyes, signs of the states); the lens takes its emblems from `shoulder-board.mjs`. They are study files: no page of the app loads them.
