# Design review: directions for the crew's portraits

A study, with nothing of the app changed: ways to draw the crew, for the owner to choose one, in three rounds. The portraits of [2026-12-02](../2026-12-02-portraits/README.md) are drawn realistically, which vector drawing does worst, and an agent with no `look` gets everything drawn from its id, its gender included.

Made-up agents with invented names and looks. Looked at in headless Edge. No image generator, no download, no dependency.

**Result: the owner chose the precision machine, of the third round, to go into the app, with room to refine its lines and colors later. The app itself is not changed by this study.**

## Third round: the original, alive

The owner preferred the app's original line bust to the two first rounds, without being satisfied with it, and asked for something more expressive, seen in detail and in motion. So the three variations start from that bust and keep a real face (eyes, lids, brows, mouth) on a bot's body. They were shown on an interactive page: every state at the press of a button, the passage from one to the next, all sizes, close-ups, and the app's own screens with the portraits alive in them.

All states of four agents at 88 px, and of two others at 34, 30 and 20 px: [round3-states.png](round3-states.png). The movement, in frames: [round3-frames.png](round3-frames.png).

| Variation | What it is | What it conveys | Weak point |
|---|---|---|---|
| Living line | The original in line, with eyes that look, lids, brows and a mouth that changes shape | The known identity, now attentive; the white eyes say where the agent looks even at 20 px | The least bot and the closest to the original |
| Shell and light (recommended at the time) | Enamel in the agent's color, a glass face, lit eyes | A machine to rely on, with presence; color and silhouette tell the agents apart from afar | The eye has no dark pupil: the gaze is read by where the light is |
| **Precision machine (chosen)** | Steel plates, lens eyes, a jaw and a neck that move | Engineering; the richest up close | The steel brings the agents closer to each other, and the details ask for 46 px or more |

After the choice, the machine's rough lines were refined: thinner outlines, lenses that do not touch, an iris with ticks, the neck behind the collar, a lighter mouth, light on the steel, and steel with a little of the agent's color, so that the agents are less alike. The sheets show it refined.

How each state looks and moves:

| State | Face | Movement |
|---|---|---|
| idle, still | Open eyes, a light smile | Idle breathes and blinks; still does not move |
| queued | Half-lowered lids | Glances from side to side, dashed frame, a clock hand |
| working | Lowered brows, eyes down | Reads line by line, the head keeps the beat, bars in the corner |
| reviewing | One eye narrow, the other wide | The head inspects, a light crosses the face |
| thinking | Head tilted, eyes up, small mouth to a side | The eyes wander |
| planning | Raised brows, talking | The head turns from option to option |
| waiting | Wide eyes on you, open mouth | A raised hand waves, orange frame |
| done | Smiling eyes, a grin | Hops and nods, green frame |
| failed | Worried brows, the head down | Shakes; one eye flickers, red frame |
| offline | Shut eyes, no color | None |

The accessory takes part (the cap tips, the loupe comes down to review, the pen comes out to write, the bell rings, the boom swings to the mouth). Each kind of agent has a silhouette of its own. Gender shows only by light signs of the declared features (chin, neck, shoulders, brows, lid corner), and an agent with none declared is neutral.

Cost: only transform and opacity move in the loops; the mouth's shape changes once, at the passage. `prefers-reduced-motion` stops everything, and the pose, the frame and the sign still tell the state.

For whoever applies one: the app redraws a portrait as a new element, so the passage between states needs the element kept and its state changed (`setState` in `rig.mjs`); the call bar draws the caller as `queued` and should use `waiting`; the bot's shape must go inside `look`, the part the app sends.

## Second round, refused: bots, from the original drawing

A small screen of lights took the face's place: crew bot, automaton and lens. All of them, at 88, 34 and 20 px, and their states: [directions-2.png](directions-2.png). Expression went with the face, and the agents got nearly the same mask.

## First round, refused

Hard light, banknote engraving, shoulder board and signal flags: [directions.png](directions.png). The crew's cards at the time: [before-cards-desktop.png](before-cards-desktop.png).

## The drawings

`study/`: `rig.mjs` (the bust, the faces, the accessories, the signs, `setState`) and `rig-css.mjs` (poses and movement). `line.mjs`, `shell.mjs` and `machine.mjs` each export `face(agent, state, size, label)`, the same as `ui/faces.js`. They are study files: no page of the app loads them. The code of the refused directions is in the branch's history.
