# Design review: directions for the crew's portraits

A study, with nothing of the app changed: four ways to draw the crew, for the owner to choose one. The portraits of [2026-12-02](../2026-12-02-portraits/README.md) are drawn realistically, which vector drawing does worst, and an agent with no `look` gets everything drawn from its id, its gender included. These directions use languages in which drawing by code is strong, and say the state with the frame and a mark in the corner, always the same ones.

Made-up data: an owner, three projects and nine agents with invented names and looks. Captured on a temporary Chiefmate with its own data folder, in headless Edge, as a computer (1366×768) and a phone (390×844), the interface in Brazilian Portuguese. No image generator, no download, no dependency.

## The directions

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

`study/`: each direction exports `face(agent, state, size, label)`, the same as `ui/faces.js`, over what they share in `common.mjs`. They are study files: no page of the app loads them.
