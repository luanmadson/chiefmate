# Agents: who they are, their memory, their record and their rank

Each crew member is an agent of its own: a name, a base agent (its role), the projects it works in, a specialty, a rank and a status, plus a memory in each of its projects and a record of everything it did. This is the first of three phases (see "What comes next" at the end).

## Three kinds of agent

| Kind | Where it comes from | Its key | Works in |
|---|---|---|---|
| Your own agent | `agents.<id>` in the settings | its id, such as `ana` | the projects it lists |
| A base agent | `agents/<id>.md` (generalist, writer, curator, designer, promoter), adjusted by `crew.<id>` | its id, such as `writer` | every project without a crew of its own |
| A project's member | `projects.<project>.crew.<member>` | `<member>@<project>`, such as `generalist@site` | that project only |

Without `agents` in the settings, nothing changes: the base agents and the projects' crews are the agents, with the same ids as before. The manager is global and every project's team lead (`projects.<id>.lead`) stays its project's: neither is among the agents. The leads' own base, `agents/lead.md` (adjusted by `crew.lead`), isn't either: no agent or member can be based on it.

An agent of your own joins the crew of each project it lists, whether that project has a crew of its own or uses the general crew. One with the id of a member of a project's own crew takes that member's place there. Its id can't be a base agent's, `manager` or `lead`.

```json
"agents": {
  "ana": {
    "name": "Ana", "base": "designer", "projects": ["site"],
    "specialty": "Accessible front end", "instructions": "Check the contrast of every color you add.",
    "model": "claude-opus-5-5", "effort": "high", "tool": "claude", "max_minutes": 60,
    "rank": "junior", "status": "active", "hired_at": "2026-11-27"
  }
}
```

- `base` gives the tools and the instructions (`agents/<base>.md`, with the installation's notes for that base, `crew.<base>.extra_instructions`); `instructions` comes after them, under "Your own instructions" (an `extra_instructions` written there too comes last, under "Notes for this installation"), and the prompt says who the agent is (name, specialty, rank).
- `model`, `effort`, `tool` and `max_minutes` override the base's. The effort follows [docs/effort.md](effort.md): `effort <id> <level>` writes `agents.<id>.effort`, and `projects.<id>.effort` still sets it for one project.
- `status`: `active`, or `inactive` for an agent that takes no new work (tasks, missions, the team lead's plans and the board stop offering it). A run already queued for it still runs. The base agents and the projects' members take `status` too, in `crew.<id>` and in the project's crew. A base agent's status and rank are its own, in the general crew: a project's member or team lead based on it keeps its own.
- Tasks, missions, `ask` (the lead plans for the agents of the project's crew) and `plan triage --agent` take the agent's id, or its key: `generalist@site` names the member `generalist` of the project `site`.

## Its portrait

Each agent has a portrait of its own, drawn by the app (`ui/faces.js`) from its `look`: a steel bot with lens eyes, lids, brows and a mouth, in the agent's color. The look is in an agent's file (`agents/<id>.md`, as JSON on one line), or in the settings, in `crew.<id>`, `projects.<id>.crew.<member>`, `agents.<id>` and `projects.<id>.lead`. It never enters a prompt, and a member or lead never takes its base's.

```json
"look": { "features": "soft", "head": "oval", "kit": "monocle", "color": "#c76fe0" }
```

- `features`: `strong` or `soft`. Only what is declared is drawn: `soft` frames the head with a swept shell, with lashes at the eyes and a drop of light under each ear, and narrower shoulders; `strong` has broader shoulders and a heavier neck and brows. Left out, the portrait is neutral, between the two. The app never guesses it.
- `head`: `square`, `broad`, `long`, `oval`, `round` or `even`.
- `kit`, what it wears, and which takes part in its states (the loupe comes down to review, the pen comes out to write, the goggles come down to work, the bell rings when it calls you): `none`, `cap`, `comms`, `loupe`, `butler`, `pen`, `hardhat`, `beret`, `phones`, `goggles`, `visor`, `monocle`, `scarf`, `headphones`, `tie`, `scholar` or `bowler`.
- `color`: `#rrggbb`, the agent's own, also the top line of its card in Crew. Left out, the agent's `color` (which a project's member or lead takes from its base), or one from its id.

The lists are `KINDS` in `ui/looks.js`, and `lookOf` checks each field: a value not in them is left out. What is left out comes from the agent's id, always the same, so a new agent already has a portrait of its own; an id never gets a kit with a moustache or a beard plate, so it hints at no gender. Give each agent its own kit and color: with many agents, those are what tell them apart from afar.

The state is not part of the look: it follows what the agent is doing, by its face and pose, the sign in the corner and the frame (orange when it waits for you, green when done, red when failed, gray and still when offline), and is always said in words beside it. Each state moves its own way (`ui/style.css`, "Portraits"); a list drawn again keeps the movement where it was and shows the passage when the state changed (`keepFaces`), and reduced motion stops it all. Below 44 px the portrait is a closer crop with fewer details (`SMALL` in `ui/faces.js`); the places seen every day (the call bar, the conversations, the cards, the crew's lists, a run's steps, the org chart) use 36 px or more (28 px in the band of notices), so the expression and the movement read at a glance.

## Its memory, in five drawers

Outside the repository, each kind of line in its own place (`src/memory.mjs`). Every crew step and live session reads the drawers that hold where it works, each whole, before it starts:

1. **The owner's decisions** (`data/owner-decisions.md`): what the owner decided, with the date, their own words and who wrote it down, one line each, `- <date> [<project, several comma-separated, or all>] <decision> (<who>)`. Every crew member reads those for every project and those naming its project; the manager's final review checks the work against them. The manager records them (`decision add`, `decisions`, `decision remove <n>`), and the crew from its memory block.
2. **The project's technical notes** (its memory, `data/projects/<id>/memory.md`): the lasting facts anyone working on it needs. The crew adds to them from its memory block, the manager with `project-memory add`; in a project with a team lead, the lead keeps them and may condense them.
3. **Its craft** (`data/agents/<id>/craft.md`): what the agent learned of its work, true in every project, one per agent whatever the project's crew.
4. **Its pitfalls in the project** (`data/agents/<key>/memory/<project>.md`, its whole memory there until 2026-12-12): "before X, always Y, because on that date Z broke". They never reach another project.
5. **Its fronts of work in the project** (`<project>.now.md`): a few lines on where each stands, the last one its next step, `### <front> (updated <date>)` each.

- **Only what changed.** At the end of its last message (in a live session, also when something lasting comes up), the agent ends with a `~~~agent-memory` block of one entry per line: `decision:` (the project's), `decision for all:`, `note:`, `craft:`, `pitfall:`, `now <front>:` (its next lines go with it), `done: <front>` and `drop: <first words of a line>`. Chiefmate takes the block out of the report, puts each line in its drawer with the date (a line already there is not added again) and logs what changed. A decision that replaces another: the agent drops the older one in the same block.
- **Nothing is deleted.** What a `drop:` or a `done:` takes out goes to the drawer's archive beside it (`<file>.archive.md`), with when and who. A `drop:` takes out a line only when one line alone matches its words, in the agent's pitfalls and craft, the project's notes or the decisions that hold there; what matches nothing, or more than one line, is said in the log and stays.
- **No ceiling.** Every drawer is kept and read whole: nothing is cut. Past 30,000 characters in a project, counted with its instructions and notes there, the daily check names it to you (`AGENT_TEXT_MAX`, see the manager's controls), and you decide whether it condenses them. Until 2026-12-10 the memory had a ceiling of 8,000 characters, past which the end was cut with no copy.
- **The old form.** Until 2026-12-12 the agent returned its whole memory in the block. A block still in that form (a step or a live session that started before the drawers) only adds to its pitfalls the lines no drawer, archive or lesson has yet, and a line of its pitfalls it reworded (the same first words) is replaced, the older wording to the archive: it never takes a line out. The lines a big drop of that form had kept apart (`<project>.dropped.md`) are still shown to the agent for 7 days, then stay in `<project>.dropped-old.md`, which no agent reads.
- **Lessons it can't change.** Beside the memory, Chiefmate keeps the agent's lessons in the project (`<project>.lessons.md`, kept whole: none goes by itself): what the final review corrected in its work (the `Corrections:` line below, member by member, or the errors a team lead sent back), the owner's words when they discard its delivery with a reason, and what the manager records from the owner's words in the conversation (`agents lesson <key> --project <id> "<lesson>"`, or `--run <id>` for every member of a run). Steps, "Work now" sessions and consultations read them before the memory; only the manager or the owner adds or removes one (`agents lessons <key> --project <id> [--remove <n>]`).
- The manager and a team lead keep no drawers of their own; they read the decisions and the project's notes. `"agent_memory": false` in the settings turns it off for the whole crew.

## Its record

Every crew step that runs is recorded once when its run ends: each step of a run done and, in a failed run, only the step that failed (the steps done wait for its end after a retry or resume, so a failure after them, such as another member's step or the delivery, is not counted against them). It goes to the same register that tells how Codex and Grok do (`data/manager/tools-quality.jsonl`, now for every tool), with the agent behind it. A step redone by `retry` is recorded again, as a new attempt. The runs that ended before this record existed are read from their own files, so the record starts with the history already there.

- **Tasks**: steps that ran. **Approved with no correction**: the step done, no check failed, the run done and the final review fixed nothing in it. **Corrected by the review**: only a real error the review had to fix counts: a wrong fact or source, wrong or missing content the task asked for, a bug in the code, a check that failed. A retouch never does: style, a word, formatting, an optional addition. The review writes two lines, member by member: `Corrections: writer: two claims without a source; curator: none` for the errors and `Retouches: curator: reworded a heading` (or `Retouches: none`) for the rest; the record reads the first. A line that names no member is about the whole work and counts for every step; "none", even followed by a comment (`none (reworded a heading)`), never counts. In a delegated review (a level 1 run whose final review is its team lead's, see "The delegated review" in the README), the lead gives each fix it sends back a kind, `error` or `retouch`, and only the errors count, for every step of the run. **Failed**: the step failed. **Mean time** of a step and **last activity**.
- **The older reviews** (from before the `Retouches:` line and the kind of each fix): their "Corrections:" line, or the lead's fixes, are read again by their words (`fixKindOf` in `src/tools.mjs`): "none" with or without a comment, or only words of a retouch (reworded, typo, formatting, optional...), no longer count; words of an error (wrong, broken, failed, source...) still do. A review with no line counts as corrected when it made commits, as before; a commit subject only of a retouch no longer does. What the words can't tell (`two images without alt text`, `Chiefmate: manager review`) stays counted as a correction and is marked unclear: `node src/cli.mjs agents` says how many of each agent's corrections are such.
- **Defects found**: the defects of Chiefmate the agent reported from a step (`defect report`).
- **By model and effort**: the same tasks split by the model and effort each step ran with (its own, or the ones chosen for the task, see "A model and an effort for one task" in [effort.md](effort.md)): tasks, % approved with no correction, mean time and mean tokens. Steps recorded before the model and effort were are left out of it.

## Its rank

| Rank | What it means | Up, over its latest 20 tasks | Down, over its latest 20 tasks (from 5 tasks on) |
|---|---|---|---|
| Junior | Small, well-bounded tasks, always with a final review (the manager's, or its team lead's in a delegated review) | 5 tasks or more, 70% or more with no correction, no failure | — |
| Mid-level | The usual tasks of its role (the rank by default) | 10 tasks or more, 80% or more, at most 1 failure | under 50%, or 3 failures or more |
| Senior | Larger tasks and work in several parts | 20 tasks or more, 85% or more, at most 1 failure | under 60%, or 3 failures or more |
| Team lead | Leads a project's team | — | under 70%, or 3 failures or more |

A higher rank means more autonomy and responsibility: larger tasks, reviewing colleagues, leading a team, a higher effort. In this phase the rank is shown and weighed, and changes only this way:

1. Chiefmate checks the criteria (`RANK_RULES` in `src/agents.mjs`) and shows what the record suggests, to the manager (its situation) and to you (the Crew section). A suggestion changes nothing.
2. The manager proposes: `node src/cli.mjs agents propose <key> --rank <rank> --why "<one sentence>"`. The proposal becomes a card in Needs you, with the agent's recent record.
3. You decide on the card (or on the agent's card in the Crew section): **Approve** changes the rank in the settings at once; **Keep as is**, a discard or an answer in your own words keep it. The manager hears of it.

Hiring, deactivating and changing a rank directly are yours: the app, or the command line in your own terminal. The manager may adjust an agent (name, specialty, instructions, model, effort, tool, time limit, projects) with `agents set`.

## Consulting a member in real time

An agent at work can ask another member of its project's crew for a view it lacks, and get the answer at once: a live session's agent with `consult --from <session id> <member> "<question>"`, a run's step with `consult <member> "<question>"`. In the app, you call one by starting a message to a session with `@` and its name. The member answers as itself (its model, effort, instructions and memory in the project, the project's notes and memory) in one short turn that only reads, and remembers what it already told that session or run. A team lead answers as itself too, without its lead's role. Who can be consulted: the project's crew with its team lead, never the manager, and the general crew when the project has a crew of its own; never another project's member, the caller itself or an inactive member. The consultation goes to the caller's record (the session's conversation, or the run and its step's report) and to the ledger as `consult`. The limits and the details are in the README's "Live sessions".

## Where to see and change it

- **The app**, Crew section: the summary first (agents active, the manager's proposals waiting for you, what the records suggest, how the ranks work), then the org chart of each project (who answers to whom first, as in the README's "The crew writes to its lead first"; then the manager, the team lead and the agents ranked team lead, then the agents), each agent's row with its rank, specialty and record; its card unfolds with the tool, model and effort, the whole record, its latest tasks, its memory in that project (read when opened) and **Give a task** (the project's task form in its **Tasks** tab, that agent chosen; a base agent in several projects asks which first), **Adjust**, **Deactivate** or **Reactivate**. **Hire an agent** opens the same form for a new one. Each project's org chart there also shows what the crew wrote to its team lead (a project's **Crew now** card opens it, `#crew/<id>`), and the project's **Tasks** tab says who reviewed each of its latest runs.
- **The command line**: `agents` (all of them, or `--project <id>`), `agents show <key>`, `agents memory <key> --project <id>`, `agents history [<key>]`, `agents add <id> --base <agent> --projects <id>[,<id>]`, `agents set <key> ...`, `agents deactivate|activate <key>` and `agents propose`. Every change goes to `data/agents/history.jsonl` (who, when, from and to).
- **The manager** sees the agents by project in its situation, with their names, ranks and records, the inactive ones, its proposals waiting for you and what the records suggest.

## What comes next

- **Phase 2: requests between agents.** An agent asks another for help or a review through Chiefmate, never directly: the request goes to the project's team lead (or to the manager where there is none), as the crew's messages and defects already do, who accepts it, sends it to the right agent and follows it, all on the record. (A quick question with no work in it already goes directly: see "Consulting a member in real time".) The rank sets what each one may ask and review (seniors review juniors' work; team leads plan and supervise). An agent ranked team lead may become a project's `lead`.
- **Phase 3: HR.** The manager proposes hiring an agent (its base, specialty, projects and why) and dismissing one whose record stays under its rank's floor, on cards like the rank's; you decide. A dismissal deactivates; its memory and record stay.
