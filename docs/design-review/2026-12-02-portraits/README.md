# Design review: crew portraits

Who is who in the crew, at a glance. Before this change, every agent had a thin line drawing: the same face with a different hat or pair of glasses for each role, so a project's designer and another project's designer looked alike, and many places named an agent without a face. After it, each agent has an illustrated portrait of its own (skin, hair, age, nose, glasses, beard, clothes, backdrop) and the portrait shows wherever an agent is named.

Made-up data: an owner, two projects (an online shop and a recipe blog), the shop's team lead Iris and its crew Max, Teo and Nina, a run waiting for the owner's answer, one in the queue with something said, and a live session with the team lead. Only Ana's look is in these settings; the base crew's looks come with the app (`agents/*.md`) and Iris, Max, Teo and Nina get theirs from their ids.

**How it was captured.** A temporary Chiefmate on that data, with a stand-in for Claude Code that only answers its version, and headless Edge as a computer (1366×768) and as a phone (390×844), the interface in English. The app has one theme, dark. *Before* is main before this change; *after*, this branch. No horizontal overflow at either size.

## Before and after

| Screen | Computer | Phone | What to check |
|---|---|---|---|
| Crew cards | [before](before-crew-cards-desktop.png) · [after](after-crew-cards-desktop.png) | [before](before-crew-cards-phone.png) · [after](after-crew-cards-phone.png) | The portrait in full detail, 88 px on the computer (72 before) and 64 px on the phone. The writer's card has its speech bubble. Nothing of the card spills over its edge. |
| Org chart | [before](before-org-chart-desktop.png) · [after](after-org-chart-desktop.png) | [before](before-org-chart-phone.png) · [after](after-org-chart-phone.png) | At 30 to 34 px the portrait is cropped closer to the face. The shop's crew and the general crew have different faces. |
| Call bar | [before](before-call-bar-desktop.png) · [after](after-call-bar-desktop.png) | [before](before-call-bar-phone.png) · [after](after-call-bar-phone.png) | Max's portrait, calling. On the computer, the crew that is free is listed below with its portraits. |
| Call bar, two calls | [after](after-call-bar-two-desktop.png) | [after](after-call-bar-two-phone.png) | A second made-up run calls too: the first call in full and, under it, the other caller's portrait and name. "See all" unfolds both, with no console error. |
| A speech bubble | [before](before-speech-bubble-desktop.png) · [after](after-speech-bubble-desktop.png) | [before](before-speech-bubble-phone.png) · [after](after-speech-bubble-phone.png) | The writer's card: the portrait and, beside it, what the writer said. |
| What the crew said | [before](before-speech-desktop.png) · [after](after-speech-desktop.png) | [before](before-speech-phone.png) · [after](after-speech-phone.png) | The history a click on the bubble opens: who said each line, with the portrait. |
| The agent's page | [before](before-agent-page-desktop.png) · [after](after-agent-page-desktop.png) | [before](before-agent-page-phone.png) · [after](after-agent-page-phone.png) | The portrait in the head (64 px) and, new, beside each of the agent's messages. |
| In charge of a project | [before](before-in-charge-desktop.png) · [after](after-in-charge-desktop.png) | [before](before-in-charge-phone.png) · [after](after-in-charge-phone.png) | New: the team lead's portrait in the session's title, its messages and, on the computer, the tab's side column. |

## Decisions taken

- **A member of a project never takes its base's look**: its face comes from its own id and project, so two projects' designers do not look alike. The "look" setting ([crew.md](../../crew.md)) changes any part of it.
- **Two crops**: under 44 px, the face only; from there up, the bust.
- **The state is in the face** (eyes, brows, mouth, the busy dots; grayscale when offline) and always in words beside it: never in the face alone.
- **No image generator**: the drawing is made by the app, with nothing to download, no account and no cost.
