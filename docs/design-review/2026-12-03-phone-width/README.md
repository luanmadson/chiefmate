# Design review: the whole app on a phone, with nothing scrolling sideways

Long words, paths, links and file names pushed parts of the page off the screen, and several screens took many swipes to read. Every section, project tab, panel, dialog, run page and the viewer were looked at, at 360×780; the main ones also at 390×844, and a few at 412×915. Made-up data, with long names on purpose, captured with [the phone check](../../../scripts/phone-keyboard/README.md): its `look` screens. The computer's screen is the same as before.

## What changed, screen by screen

| Screen | What was wrong | What it is now |
|---|---|---|
| Crew | Every project's whole chart, one under the other: far to scroll | One line per project (who works, what needs you), opened with a tap; what needs you keeps its color and count |
| A project's tabs | The header took more than half the screen on every tab | One line with the name and the situation, opened with a tap; the overview keeps it open |
| Conversation | A table was text between bars; the focus marks were cut ("Preci…", "R…") | One card per row; the marks whole |
| Log | A title ran off the screen; each run's text took eight lines | Titles wrap; three lines of text, the run's page has the rest |
| A run opened from the Log | Its page opened below the whole list, out of sight | It takes the list's place, with "All runs" to go back |
| In progress | Every project's card before the first run | The cards fold into one line; names and states whole when open |
| Dialogs | A long answer ran off the left edge and hid "Cancel"; texts were cut | Buttons wrap, one under the other when needed; texts whole |
| A project's tasks | "Cancel run" squeezed the title to nothing; a pull request's link ran off the screen | The button goes under the title; the link wraps |
| A project's planning, and Planning | Titles cut; long descriptions filled the screen | Titles wrap; four lines, then "See more" |
| A live session in a project | The list of sessions pushed the conversation down | The list is one line while one of them is on the screen |
| The viewer | File names and document text cut at the edge; the spreadsheet's names cut | Whole names; the text wraps, wide tables move inside their own box |
| Answering a call | Agent and task took five lines: the mark and the name scrolled out of view | Two lines, "See more" opens them |
| Radar | The chart's letters at about 8 px | About 13 px |
| What scrolls sideways inside its own box (project tabs, tables) | Nothing said there was more | Its edge fades where there is more |
| Small grey texts | Hard to read | Contrast of 5:1 or more |

## Before and after, 360×780

| | Before | After |
|---|---|---|
| Crew | ![before](before-crew-360.png) | ![after](after-crew-360.png) |
| A project's tab | ![before](before-project-header-360.png) | ![after](after-project-header-360.png) |
| Conversation, in focus mode | ![before](before-conversation-360.png) | ![after](after-conversation-360.png) |
| Log | ![before](before-log-360.png) | ![after](after-log-360.png) |
| A run opened from the Log | ![before](before-run-360.png) | ![after](after-run-360.png) |
| In progress | ![before](before-in-progress-360.png) | ![after](after-in-progress-360.png) |
| A dialog with a very long answer | ![before](before-confirm-360.png) | ![after](after-confirm-360.png) |
| A project's tasks | ![before](before-tasks-360.png) | ![after](after-tasks-360.png) |
| A project's planning | ![before](before-planning-360.png) | ![after](after-planning-360.png) |
| A live session in a project | ![before](before-live-360.png) | ![after](after-live-360.png) |
| The viewer | ![before](before-viewer-360.png) | ![after](after-viewer-360.png) |
| Answering a call | ![before](before-answering-360.png) | ![after](after-answering-360.png) |
| Radar | ![before](before-radar-360.png) | ![after](after-radar-360.png) |

Looked at and left as they were: Deliveries, Missions, Usage, a project's files, the prompt builder, power and energy, what the crew said, hiring, holding and doing a run now, undoing, the connection lost, the sleep countdown, and the viewer's code and chart.

The [width test](../../../scripts/phone-width.test.mjs) now also fails when something runs off the left edge, and walks the new folded and open states.
