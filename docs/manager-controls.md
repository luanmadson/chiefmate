# The manager's controls

The manager's routine, for its reference and the owner's: what reminds it, what it checks each morning, what it may set aside on its own, and the memory it keeps of the projects with no team lead. The manager's instructions (`agents/manager.md`, "Your daily controls") carry the short rule. This page has the details.

## Reminders

`src/reminders.mjs`, kept in `data/manager/reminders.json`.

A promise with a date or a time used to live in the manager's notes or in the handoff of a renewed conversation. There it was lost, or never looked at again on the day. Now it becomes a reminder as soon as it is made:

```
node src/cli.mjs remind <when> "<what>" [--project <id>] [--plan <n>] [--run <id>] [--quiet]
node src/cli.mjs remind list [--all]
node src/cli.mjs remind done <n> [--note "<what was done>"]
node src/cli.mjs remind cancel <n> [--note "<why>"]
node src/cli.mjs remind move <n> <when>
```

- **When.** The time is local:
  - a day: `2026-12-15`, `15/12`, `15/12/2026`, `tomorrow` (or `amanhã`); a day alone is at 08:00, the morning summary's time;
  - a day and a time: `15/12 09:30`, `tomorrow 14:00`, `today 17:00`;
  - a time alone: `17:00`, today, or tomorrow when it has passed;
  - a delay: `+30m`, `+2h`, `+3d`, `+1w`.
  
  A day and month already past this year, with no year given, are next year's.
- **At its time.** Chiefmate checks every minute and wakes the manager with a `reminder` event. That event is always told, whatever `manager_updates` says. With `--quiet`, the manager acts without a notice to the owner. A computer asleep at the time tells the reminder when it wakes.
- **Until it is closed.** A reminder already told stays "due" in the manager's situation until it is closed or moved. After a day, the daily check names it too.
- **Delivery follow-up.** `node src/cli.mjs follow-up` lists the manager's pending deliveries and proposals awaiting triage. It includes proposals from final reviews. The manager sees up to eight entries, with due reminders first and untracked work next, including when the owner returns. Link a quiet reminder to a blocked delivery with `--run` or to a proposal with `--plan`, giving the reason and the next check. Check for an existing reminder first. The list grants no new approval.
- **Renewals.** The handoff lists the dated promises not set yet under "Set as reminders:". The handoff turn can't run commands, so the next conversation sets them first.
- **Who.** Only the manager and the owner's terminal set and close reminders. A step of a run or a live session only reads them.

## The daily check

`src/dailycheck.mjs`.

Chiefmate builds it from the records, with no AI, and sends it with the day's first summary. `"manager_daily_check": false` in the settings turns it off. `node src/cli.mjs check` shows it at any time.

Each line is something left standing, with what to do and its command:

- **Reminders.** Reminders told over a day ago and not closed.
- **Replaced deliveries.** Deliveries waiting for the owner that a newer run of the same board item replaced (`discard-delivery` or `close-pr --replaced-by`).
- **Projects set aside.** Deliveries of a project hibernated or retired.
- **Old deliveries.** Deliveries waiting for the owner for over 7 days.
- **Triaged items.** Items triaged over 7 days ago and still waiting for a decision. Those of level 1 are the manager's to move to later or discard.
- **Proposals.** Proposals not triaged for over 2 days.
- **Items to do.** Items to do (todo or approved) with nothing moving for over 14 days.
- **Defects.** Open defects with nothing new for over 7 days.
- **Questions.** Questions to the owner open for over 7 days.
- **Notes.** The manager's notes (`data/manager/notes.md`) past 25,000 characters. They go whole into each renewed conversation.
- **Agents' texts.** An agent whose text in a project passes 30,000 characters: its role's file, the installation's notes for it, the project's notes and technical notes, the owner's decisions that hold there, its notes there, its craft, its pitfalls, its fronts of work and its lessons there. They go whole to each of its steps and live sessions, with no cut, and the memory and lessons are kept whole too; the check gives the largest parts, and only the owner shortens them (a memory: they may ask its agent to condense it).

The manager first does its part, quietly, then gives the check one line in the summary: what it did, and what waits for the owner.

## What the manager sets aside on its own (level 1)

- **A local delivery nobody needs.** A local delivery is a branch in the owner's clone, never sent to GitHub. The manager may set one aside in three cases:
  - a newer run replaced it, done with its work delivered: the newer run is on the same board item, is its fix, or has an instruction that names it; or, as git shows in the owner's clone, its branch carries all the old branch's commits (two deliveries joined), or it is a later round of the same mission, already merged, that changed every file the old round did (a routine that redoes its work each time, such as a daily reading of the e-mails). A round that made something of its own, such as an article a day, changed a file the next round didn't, and stays the owner's;
  - the owner said to discard it: their words, quoted as they wrote them in their messages of the last day, or their answer on a question about it (`ask-owner --run <run>`), the option they chose or what they wrote there (`--owner-said`);
  - its project is hibernated or retired.

  ```
  node src/cli.mjs discard-delivery <run> --reason "<why>" [--replaced-by <run> | --owner-said "<their words>"]
  node src/cli.mjs restore-delivery <run>
  ```

  From the owner's own terminal, with their key, it needs none of these.

  Nothing is deleted: the branch stays, and `restore-delivery` brings its card back, with the board item that follows it. A pull request replaced by a newer one is closed with `close-pr <run> --replaced-by <run>`, which already existed. Anything else stays the owner's decision.
- **A triaged item of level 1.** One that no longer makes sense, or that has waited over 7 days, may go to later or be discarded with a reason (`plan later <n>`, `plan discard <n> --reason ".."`). The manager says so in the next summary, and the owner brings it back with Restore.

## The project's memory with no team lead

`data/projects/<id>/memory.md`.

In a project with a team lead, the lead keeps the project's memory and its crew reads it. In the others, the manager now keeps it: the lasting decisions and facts of the project, one dated line each. Every step of the project and its final review read it.

```
node src/cli.mjs project-memory <project>
node src/cli.mjs project-memory add <project> "<decision or fact>" [--source "<where from>"]
node src/cli.mjs project-memory remove <project> <n>
```

- **No ceiling.** Kept whole, and every step of the project reads it whole. Past 30,000 characters, counted with each agent's texts in the project (see "Agents' texts"), the daily check names it to the owner, who decides whether it is condensed. Until 2026-12-10 it had a ceiling of 20,000 characters, past which a new line was refused.
- **No repeats.** A line already there is not added again.
- **Who.** Only the manager and the owner write it: the manager in its conversation and in its own final review of a run of the project (the step after the crew's, told from the run, never from the step's word), which is told to record what the run taught and to take out a line the run shows no longer holds (archived with "manager, run <id>"). Any other step of the crew is refused and says it in its report.

## The agents' lessons

`docs/crew.md`, "Its memory, in five drawers".

Besides each agent's own memory, Chiefmate keeps the lessons the agent can't change:

- what the final review corrected in its work;
- the owner's words when they discard its delivery with a reason;
- what the manager records from the conversation (`agents lesson`).
