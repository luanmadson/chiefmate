// Chiefmate's command line. The manager uses these commands to queue work; you can use them too.
import { spawnSync } from 'node:child_process';
import { mkdirSync, openSync, writeSync } from 'node:fs';
import path from 'node:path';
import { format } from 'node:util';
import { afterText } from './after.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { fullReport, outcomeMarkdown } from './digest.mjs';
import { frontLines, overlapText } from './fronts.mjs';
import { formatDateTime, formatDuration, t } from './i18n.mjs';
import { notify } from './notify.mjs';
import { forAgent, ownerHeaders } from './owner.mjs';
import { listRuns, readRun, stepsOf } from './store.mjs';
import { DATA, ROOT, clip, ensureDir } from './util.mjs';

const [command, ...rest] = process.argv.slice(2);
const option = name => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : undefined;
};
const has = name => rest.includes(name);
// The words of a command that are not options nor their values ("--title <text>").
const VALUED = ['--limit', '--origin', '--plan', '--modules', '--title', '--summary', '--level', '--note', '--recommend', '--project', '--run', '--tool', '--from', '--description', '--for', '--until', '--before', '--instruction-append', '--agent', '--step', '--example', '--reason', '--model', '--effort', '--area', '--by', '--days', '--purpose', '--after', '--hours', '--restart', '--owner-said', '--question', '--context', '--options', '--pr', '--head', '--audit', '--since', '--same-as', '--into'];
const words = () => rest.filter((x, i) => !x.startsWith('--') && !VALUED.includes(rest[i - 1]));
/** The title and summary given with --title and --summary: nothing is generated for them. */
const brief = () => ({ title: option('--title'), summary: option('--summary'), level: option('--level'), tool: option('--tool'), model: option('--model'), effort: option('--effort'), area: option('--area'), after: option('--after'), branchName: option('--branch-name') });
// open-pr's options with a value (a branch that is no run's, its repository, the text's file and the base), and a
// queued run's own branch name.
VALUED.push('--branch', '--repo', '--body-file', '--base', '--branch-name');
// pr-accepted's merge commit.
VALUED.push('--commit');
// a project memory's source, the run that replaces a delivery, a line's number
VALUED.push('--source', '--replaced-by', '--line');
/** --parallel / --no-parallel: the parallel front's mark (src/fronts.mjs), with --reason; nothing without them. */
const parallel = () => (has('--parallel') ? { parallel: true, reason: option('--reason') } : has('--no-parallel') ? { parallel: false } : {});
const frontWords = run => (run.front?.by ? `It is marked as a parallel front (by the ${run.front.by}): it may start while another run of its project goes on${run.overlap?.length ? `. ${overlapText(run.overlap)}` : ''}` : '');
const frontText = run => (frontWords(run) ? ` ${frontWords(run)}.` : '');
/** A run just queued, with the runs whose work it waits for. */
// With the board item it opened or was given (src/planning.mjs): its reference and its matter.
const taskWords = task => (!task ? '' : `, task ${task.ref}${task.matter ? ` (${task.matter})` : ` (no matter yet: plan matter "<name>" ${task.ref})`}`);
const queuedLine = run => `Queued: ${run.title} [${run.id}]${taskWords(run.task)}${run.waitsAfter?.length ? `. It ${afterText(run.waitsAfter)}` : ''}${frontWords(run) ? `. ${frontWords(run)}` : ''}`;
// CHIEFMATE_PORT runs a second, temporary Chiefmate next to yours (the smoke test does this).
const port = () => Number(process.env.CHIEFMATE_PORT) || loadConfig().port || 4747;
const work = run => formatDuration(stepsOf(run).reduce((sum, s) => sum + (s.durationMs ?? 0), 0));

// The owner's terminal sends the owner's key (src/owner.mjs); an agent's command, never. timeout: how long a Chiefmate
// that is stuck may take to answer (ms), else no limit.
async function api(route, body, { timeout = 0, managerTurn = null, boxTurn = null, prTurn = null, reviewTurn = null } = {}) {
  const auth = reviewTurn ? { 'x-chiefmate-review-turn': reviewTurn } : prTurn ? { 'x-chiefmate-pr-turn': prTurn } : boxTurn ? { 'x-chiefmate-box-turn': boxTurn }
    : managerTurn ? { 'x-chiefmate-manager-turn': managerTurn } : body ? ownerHeaders() : {};
  const local = managerTurn || boxTurn || reviewTurn || route === '/api/manager/pr-status' || route === '/api/planning/claim';
  const r = await fetch(
    `http://${local ? '127.0.0.1' : 'localhost'}:${port()}${route}`,
    {
      ...(body ? { method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1', ...auth }, body: JSON.stringify(body) } : {}),
      ...(local ? { redirect: 'error' } : {}),
      ...(timeout ? { signal: AbortSignal.timeout(timeout) } : {}),
    },
  );
  const data = await r.json();
  if (!r.ok) throw new Error(data.owner ? `${data.error}\nIt goes only from the app, or from a command the owner runs in a terminal on this computer.` : data.error ?? `HTTP ${r.status}`);
  return data;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
/** Whether a Chiefmate answers on this port. */
const answers = () => api('/api/health').then(() => true, () => false);

/**
 * "server --log": Chiefmate writes what it prints to data/server.log, opening the file itself. A log redirected by
 * cmd (">>") stays locked while Chiefmate runs, and a Chiefmate restarted by the self-update could not write to it.
 * If the file is locked anyway, it waits up to ten seconds and then carries on without a log.
 */
async function logToFile() {
  const file = path.join(ensureDir(DATA), 'server.log');
  for (let i = 0; i < 20; i++) {
    let fd;
    try {
      fd = openSync(file, 'a');
    } catch {
      await sleep(500);
      continue;
    }
    const write = (...args) => {
      try {
        writeSync(fd, `${format(...args)}\n`);
      } catch {
        // the log is a convenience: it never stops Chiefmate
      }
    };
    console.log = console.info = console.warn = console.error = write;
    process.on('uncaughtException', error => {
      write('Uncaught:', error);
      process.exit(1);
    });
    return;
  }
}

const HELP = `Chiefmate: a command center for AI agents

  node src/cli.mjs server [--log]               starts the app, the queue, the schedule and the updates (http://localhost:${port()});
                                                --log writes what it prints to data/server.log
  node src/cli.mjs status                       what is running, the queue, the account's usage and the crew
  node src/cli.mjs mission <id> [--plan <n>] [--level 1|2|3] [--tool claude|codex|grok]
                                                queues a mission (the ids are in config/chiefmate.json); --level:
                                                instead of the mission's own ("level" in its settings); --tool: the
                                                tool of its crew's steps that name none ("tool" in a mission's step)
  node src/cli.mjs task <project> <agent> "<what to do>" [--review] [--modules A,B] [--plan <n>] [--matter "<name>"]
                            [--level 1|2|3] [--tool claude|codex|grok]
                                                queues a one-off task; --review has the manager review it at the end;
                                                --modules adds optional blocks of the prompt builder; --plan links it
                                                to item n of the planning board (682, #682 or AP-682), which then follows
                                                the run; without --plan, the run gets a board item of its own, which
                                                follows it the same way; --matter: that item's matter (the subject as
                                                the owner would name it; see plan matters); --level is
                                                the approval level of its result (1: the manager decides, 2: the owner
                                                approves, 3: only the owner), shown on the owner's decision card;
                                                --tool runs it on that tool instead of the member's own (Claude Code
                                                when the tool is not available or signed in). The manager's review
                                                uses the project's review_tool (claude by default, or codex).
  node src/cli.mjs ask <project> "<request>" [--plan <n>] [--matter "<name>"] [--level 1|2|3] [--tool claude|codex|grok]
                                                (mission, task and ask also take --after <run>[,<run>]: it starts
                                                only once their work is merged or discarded; --model <alias or id> and
                                                --effort <level>: the model and effort of the run's crew steps,
                                                and --area product|app|accounts|security|continuity|conflicts|routine:
                                                what the run is for, for costs --by area; --parallel [--reason
                                                "<why>"]: marked as a parallel front, it may start while another
                                                run of its project goes on (see edit); --branch-name <name>: in a
                                                project with no trace, its branch's short technical name after the
                                                prefix (a-z, 0-9 and hyphens, at most 40) instead of one from the title;
                                                docs/effort.md; never the final review's, the leads' or a sensitive
                                                project's)
                                                queues a request for the project's team lead ("lead" in its settings):
                                                the lead plans it into at most 3 tasks for the project's crew, reviews
                                                their work first, and the manager does the final review; --tool: the
                                                tool of the tasks the lead plans
  node src/cli.mjs tools [--json] [--from <YYYY-MM-DD>]
                                                how Codex and Grok did on the crew's steps (data/manager/tools-quality.jsonl):
                                                by tool and kind of task, how many, % approved with no correction, mean time;
                                                and every crew step by model and effort, with its mean tokens
  node src/cli.mjs level <run id> <1|2|3|none>  sets (or clears) the approval level of a run
  node src/cli.mjs effort [<agent>] [low|medium|high|xhigh|max|default] [--project <id>] [--chat]
                                                each agent's effort (docs/effort.md), or changes one: for the
                                                installation, or that project only with --project; --chat: the
                                                manager's conversation; default: back to the level before it.
                                                Counts from the next step and is recorded (effort history)
  node src/cli.mjs effort history [--project <id>]
                                                the recorded effort changes: who, when, from and to
  node src/cli.mjs agents [--project <id>] [--json]
                                                the agents (docs/crew.md): projects, specialty, status and record
                                                (tasks, approved with no correction, failures, mean time)
  node src/cli.mjs agents show <key> | memory <key> --project <id> | history [<key>]
                                                one agent: its record, latest tasks, memory and changes; a member of a
                                                project's own crew is "<member>@<project>"
  node src/cli.mjs agents add <id> --base <agent> --projects <id>[,<id>] [--name ".."] [--specialty ".."]
                                  [--instructions ".."] [--model ..] [--effort ..] [--tool ..]
                                                hires an agent (the owner's)
  node src/cli.mjs agents set <key> [--name ..] [--specialty ..] [--instructions ..] [--projects ..] [--base ..]
                                  [--model ..] [--effort ..] [--tool ..] [--max-minutes N] [--reason ".."]
                                                adjusts one ("" or default clears a field); --reason goes with a
                                                change of its instructions to their history
  node src/cli.mjs agents deactivate|activate <key>
                                                no new work for it, or back to work (the owner's)
  node src/cli.mjs plan [list] [--project <id>] [--status <s>] [--priority <p>] [--all]
                                                the planning board: open items by priority (--all: done and archived too),
                                                each by its reference: its project's code and its number (AP-682); every
                                                plan command takes an item as 682, #682 or AP-682
  node src/cli.mjs plan add <project> "<title>" [--priority high|medium|low] [--status <s>] [--description "<text>"]
                            [--matter "<name>"]
                                                adds an item; statuses: proposed, triaged, approved, future, todo, queued,
                                                in_progress, waiting_owner, done, discarded (from a step of a run it is a
                                                proposal, like plan propose)
  node src/cli.mjs plan set <n> [--title ...] [--description ...] [--matter ...] [--project ...] [--priority ...] [--status ...] [--agent ...]
                            [--tool claude|codex|grok|""] [--model ..] [--effort ..] [--area ..] [--after <run>[,<run>]|none] [--run <id>] [--pr <url>] [--level 1|2|3|none] [--archive | --restore]
                                                changes item n (--run "" or --pr "" removes the link; --pr: the pull
                                                request that carries its work, the item done by itself once it is
                                                merged after the link, one merged before being a reference; --matter ""
                                                takes it out of its matter; --after: the runs whose work its task
                                                waits for, as task --after, whoever approves it)
  node src/cli.mjs plan card-update <n> --note "what changed" --reason "effect on the decision"
                                                records the latest update on a pending proposal or delivery, without deciding
  node src/cli.mjs plan matter "<name>" <n> [<n> ...]
                                                puts these items in a matter of their project: the subject as the owner
                                                would name it in a conversation ("Busca da capa"), a few per project; a
                                                name its project has already, in any case or accents, joins that one;
                                                "" takes them out of theirs
  node src/cli.mjs plan matters [--project <id>]
                                                each project's matters, with their open items and all of them, and how
                                                many open items have no matter yet
  node src/cli.mjs plan matters rename <project> "<matter>" "<new name>"
                                                renames a matter of the project, or joins it to another of its matters
  node src/cli.mjs plan identity                public ID of this external session
  node src/cli.mjs plan show <n> [--json]       an item including its reservation history
  node src/cli.mjs plan claim <n>               reserve an open Chiefmate to-do before working on it
  node src/cli.mjs plan progress <n> --claim <number> [--worktree <folder>] [--stage <stage>] [--note "..."] [--pr <url>]
                                                check ownership and record activity. Stages: investigating, implementing,
                                                testing, reviewing, installing, recording, waiting
  node src/cli.mjs plan release <n> --claim <number> [--note "..."]
                                                give the item back without closing it
  node src/cli.mjs plan finish <n> --claim <number> [--note "..."] [--pr <url>]
                                                close the reserved item and keep its history
  node src/cli.mjs plan done <n>                marks an unreserved item as done
  node src/cli.mjs plan propose <project> "<short title>" --summary "<1-2 sentences>" [--agent <member>] [--priority ...]
                            [--matter "<name>"]
                                                for the crew: proposes an item (status "proposed", the author recorded);
                                                the manager hears of it and triages it, the owner decides; without
                                                --matter, it takes the one of the item of the run that proposes it
  node src/cli.mjs plan triage <n> --recommend now|later|discard --level 1|2|3 [--agent <member>] [--priority ...]
                            [--note "..."] [--risk "..."] [--order <position>] [--tool claude|codex|grok] [--model ..] [--effort ..]
                            [--matter "<name>"] [--after <run>[,<run>]]
                                                for the manager: the item then waits for the owner's decision (--risk:
                                                one line on what to watch, shown on the owner's card; --level: its
                                                approval level, also shown there; --tool: the tool suggested for its
                                                task, which runs on it once approved; --after: the runs whose work it
                                                builds on, not merged yet: its task, once approved, starts only after
                                                that work is merged or discarded, and the card says so)
  node src/cli.mjs plan approve|later|discard <n> [--reason "..."] [--duplicate-of <m>] [--tool claude|codex|grok] [--model ..] [--effort ..]
                                                the decision: "approve" makes it a task for its agent (one approved task
                                                per project at a time, the others wait in order), "later" leaves it for
                                                the future, "discard" sets it aside with a reason (plan restore <n> brings
                                                it back)
  node src/cli.mjs plan approve <n> --autopilot for the manager, with the autopilot on: puts a delegated level 1 item triaged "now" on
                                                the queue of a project whose queue is empty, within the autopilot's limits
  node src/cli.mjs plan order <n> <n> ...       puts these items first in the owner's order, in this order
  node src/cli.mjs radar [list] [--status <s>] [--all]
                                                the project radar: ideas for new projects, highest potential first
                                                (statuses: new, studying, chosen, discarded, project; --all: discarded too)
  node src/cli.mjs radar show <n>               an idea with its fundamentals and sources
  node src/cli.mjs radar add "<title>" --summary "<one sentence>" --potential 1-5 --effort 1-5 --risk 1-5
                     --source "<name> <https://...>" [--source ...] [--problem ...] [--audience ...] [--market ...]
                     [--competitor "<name> <https://...>" ...] [--trend ...] [--revenue ...] [--advantage ...]
                     [--risks ...] [--series "2024:40,2025:55"]   or: radar add --file <idea.json>
                                                adds an idea (refused without a source, or when its title is there)
  node src/cli.mjs radar set <n> [the same options] [--status <s>] [--project <id>] [--file <idea.json>]
                                                updates an idea (a step of a run can't set chosen, discarded or project)
  node src/cli.mjs radar choose|later|discard|restore <n> [--reason "..."]
                                                the owner's decisions: "choose" puts a proposal on the planning board
                                                for the manager to turn it into a project; "later" leaves it in study
  node src/cli.mjs chat [n]                     the conversation with the manager: the last n messages (10), what it is
                                                doing now and the messages waiting in the queue
  node src/cli.mjs consult <member> "<question>" [--from <session id>]
                                                for a live session's agent (CHIEFMATE_SESSION or --from) or a step of a
                                                run (CHIEFMATE_RUN and CHIEFMATE_STEP): asks a member of the project's
                                                crew (name or key; the general crew too), who answers in one short
                                                turn that only reads, with its own model, effort, instructions and
                                                memory; it waits and prints the answer. One at a time, at most 10 an
                                                hour; the same member remembers what it told this caller
  node src/cli.mjs chat say "<message>"         writes to the manager; while it answers, yours reaches it at its next
                                                safe point, in the same answer. From a live session or a step, it goes
                                                as that agent's message (CHIEFMATE_SESSION, --from <session id>, or the
                                                step's run), never as the owner's, and waits in the queue for the end of
                                                the answer. From a member of a project's crew with a team lead, it goes
                                                to the lead first
  node src/cli.mjs defect report "<text>"       an agent reports a defect of Chiefmate or of the communication between
                                                agents (also chat say --defect): recorded in data/defects.json, repeats
                                                joined, and the manager hears of it with its news (from a project's
                                                crew with a team lead, after the lead passes it on)
  node src/cli.mjs defect list [--all]          the open defects (--all: the closed too)
  node src/cli.mjs defect close <id> [--note "..."]
                                                the manager (or the owner) closes a defect once its fix is in
  node src/cli.mjs inbox [<project>] [--all]    what a project's crew wrote to the manager, with its team lead first:
                                                the open ones (--all: answered and passed on too)
  node src/cli.mjs inbox <project> take <n>     for the manager (or the owner): takes an open one itself, when it
                                                can't wait for the lead's next step
  node src/cli.mjs chat edit <id> "<message>"   changes a message still in the queue (chat remove <id> takes it out)
  node src/cli.mjs chat interrupt               ends the current answer (the conversation goes on); the queue goes next
  node src/cli.mjs chat reply <session> "<answer>"
                                                the manager's answer to a live session in the app that wrote to it
                                                (chat say) in the last 6 hours, while it is open: it lands there
  node src/cli.mjs session [<profile>] [--window] [--dry-run]
                                                opens a live session (the profiles are in "sessions" in the settings):
                                                a conversation in the app with Claude Code or Codex (--window: in a
                                                window of its own), started with the prompt builder's blocks; with no
                                                profile, lists the profiles and the sessions open; --dry-run shows the
                                                folder, the command and the first message only
  node src/cli.mjs session log <id> [n]         a session's history: the last n entries (40), messages and actions
  node src/cli.mjs session say <id> "<message>" [--owner-asked]
                                                writes to a session in the app (queued while the agent works); the
                                                manager does it only when the owner asks, with --owner-asked
  node src/cli.mjs session end <id>             ends a live session (its turn stops, or its window closes)
  node src/cli.mjs terminal [<project>] [--dry-run]
                                                your free Claude Code in a window of its own, on a project (your clone)
                                                or, with none, on Chiefmate itself (its installation folder), even with
                                                Chiefmate stopped or stuck (the desktop shortcut runs it): outside the
                                                queue, the reviews and the cards, you approve each action; the crew's
                                                runs of the project wait while it is open, and the manager gets its
                                                summary when it closes. Yours only
  node src/cli.mjs dev <project> [--dry-run]    starts the project's development environment ("dev_start" in its settings)
                                                in a window of its own, in your clone; --dry-run shows what would run
  node src/cli.mjs dev stop <project>           stops it, with everything it started
  node src/cli.mjs cancel <id>                  cancels a run (a paused one's uncommitted work, put aside, is deleted)
  node src/cli.mjs resume <id> [--ignore-limits]
                                                resumes a paused, failed or canceled run
  node src/cli.mjs queue [list]                 the queue in the order it runs, numbered, with the runs on hold
  node src/cli.mjs queue move <run> --before <run> | --top
                                                moves a run in the queue (one per project still runs at a time)
  node src/cli.mjs queue hold <run> [--reason "<why>"]
                                                holds a run in the queue without canceling it (the app shows the owner
                                                why); queue release <run> lets it go again, in the same place
  node src/cli.mjs edit <run> [--instruction-append "<text>"] [--title "..."] [--summary "..."] [--agent <member>]
                            [--tool claude|codex|grok|""] [--model ..|""] [--effort ..|""] [--area ..|""] [--level 1|2|3|none]
                            [--after <run>[,<run>]|none] [--parallel [--reason "<why>"] | --no-parallel]
                                                changes a run still in the queue: more instructions for its steps, its
                                                title, summary, agent (of its crew steps), tool, model, effort, area, approval level
                                                or the runs whose work it waits for (none: it waits no more);
                                                --parallel marks it (also a paused one) as a parallel front, which may
                                                start while another run of its project goes on, in a copy of its own
                                                when the project's is busy; --no-parallel takes the mark off
  node src/cli.mjs guide <run> "<message>"      the manager's guidance to the agent at work on a run: it reaches the
                                                agent at a safe point, once the command under way ends (never cut),
                                                recorded as the manager's (the app shows it)
  node src/cli.mjs retry <run> [--step n] [--agent <member>] [--tool claude|codex|grok|""] [--model ..] [--effort ..]
                                                redoes one step of a run that failed, was canceled or paused (by
                                                default the first one not done), with another agent, tool, model or effort if given;
                                                the reviews after it run again; --parallel / --no-parallel as in edit
  node src/cli.mjs gap "<what was missing>" [--example "<command>"] [--same-as <n>]
                                                records a tool the manager needed and Chiefmate lacks; the second time,
                                                it becomes a proposal on the planning board. --same-as <n>: one more case
                                                of open gap n (in other words, or with none). gap list; gap close <n>;
                                                gap merge <n> --into <m>: the same gap recorded twice joins the first
  node src/cli.mjs project-memory <project> | add <project> "<fact>" [--source ".."] | remove <project> <n>
                                                the technical notes of a project (its memory): its lasting facts, one
                                                dated line each; every step and live session of it reads them
  node src/cli.mjs decisions [--project <id>] | decision add "<decision>" [--project <id>[,<id>...]] [--source ".."] | decision remove <n>
                                                the owner's decisions, with the date and their words: for every project,
                                                or one with --project; every crew member reads those that hold for it
  node src/cli.mjs check                         the daily check now: what has been left standing and asks for your
                                                action (it comes with the day's first summary by itself)
  node src/cli.mjs discard-delivery <run> --reason "<why>" [--replaced-by <run> | --owner-said "<their words>"]
                                                sets aside a local delivery (a branch never sent to GitHub) that no longer
                                                needs the owner: one a newer run replaces (the same board item, its fix,
                                                a newer instruction naming it, a branch carrying its commits, or a later
                                                round of its mission, merged, that changed every file it did), one the
                                                owner said to discard (their words, or their answer on a question about
                                                the run), or one of a project hibernated or retired. Nothing is
                                                deleted: restore-delivery <run> brings its card back
  node src/cli.mjs remind <when> "<what>" [--project <id>] [--plan <n>] [--run <id>] [--quiet]
                                                the manager's reminder: at its time ("2026-12-15", "15/12 09:30",
                                                "tomorrow", "17:00", "+2h", "+3d"; a day alone is at 08:00) a
                                                "reminder" event wakes the manager; it stays due in the situation until
                                                closed. --quiet: acted on without a notice to the owner. remind list
                                                [--all]; remind done <n> [--note ".."]; remind cancel <n> [--note ".."];
                                                remind move <n> <when>
  node src/cli.mjs message-box send [<box>] "<text>" [--project <id>] [--pr <n>]
                                                for the manager: writes to someone outside through a message box (the
                                                "send" of "message_boxes" in the settings) and keeps it in the
                                                conversation the app shows (the flower in the title bar), sent or not;
                                                says how many went in the last 24 hours. message-box log [<box>] [<n>]:
                                                the last n messages of both directions; message-box check [<box>]:
                                                reads the boxes now; message-box sound [<file.wav>]: plays the sound
  node src/cli.mjs ask-owner "<question>" [--context "<explanation>"] [--options "Yes|No|Wait"] [--recommend <option>] [--project <id>]
                            [--level 1|2|3] [--plan <task>] [--run <id>] [--pr <account>/<repository>#<n>]
                                                the manager's question for the owner: a card in the app with one button
                                                per option and a field to write; the answer (the option, what the owner
                                                wrote, or both) comes back as "owner_decided" news. --plan (682 or
                                                AP-682), --run, --pr: what it is about, found in that task's matter;
                                                once that is settled, it closes by itself. A question about a project
                                                needs one of them
  node src/cli.mjs ask-owner "<what to do>" --todo [--context "..."] [--project <id>] [--plan <n>] [--run <id>] [--pr <...>]
                                                something only the owner can do, outside the app: a card with "I did it"
                                                and a field to write; linked, it closes by itself as a question does
  node src/cli.mjs ask-owner list               the questions still open, with what changed since each was asked
  node src/cli.mjs ask-owner edit <id> [--question "..."] [--context "..."] [--options "A|B"] [--recommend <option>|none]
                            [--level 1|2|3] [--project <id>|none] [--plan <task>]
                                                for the manager: changes an open question; a click on the card as it was
                                                is refused, and the card shows what changed. --plan gives it its task
                                                (the card stays as it was)
  node src/cli.mjs ask-owner close <id> --reason "<why>"
                                                for the manager: closes an open question that no longer needs the owner,
                                                on record in the recent decisions
  node src/cli.mjs request [list] [--project <id>] [--all]
                                                the requests the agents in charge of the projects sent from their talk
                                                with the owner (--all: answered ones too)
  node src/cli.mjs request show <id>            one request: what the owner asked, the plan, size, risk, urgency, answers
  node src/cli.mjs request <id> approve|hold|ask-owner|forward|in-progress|reject [--note "<why>"]
                     [--project <id>] [--run <id>] [--recommend approve|hold|reject] [--title "..."] [--summary "..."]
                                                approve queues work (use --project to choose where); hold leaves it waiting;
                                                ask-owner opens a card in Needs you; forward links to a project or run;
                                                in-progress links to an active run; reject refuses it. --note is required
                                                except to approve. The answer goes back to the conversation.
  node src/cli.mjs merge <id> [--yes [--owner-said "<words>"]] [--save-pending]
                                                merges a finished run's work, only with the owner's authorization: shows
                                                the pull request (or the branch delivered locally), the checks and the
                                                review's verdict; with --yes, Chiefmate merges it (a pull request on
                                                GitHub; a local branch into your clone's base branch, nothing pushed).
                                                --save-pending: a local merge into a clone with changes not committed
                                                first saves its changed tracked files (never the untracked ones) in one
                                                commit with a neutral message, only when nothing conflicts. The manager
                                                merges a run of level 1 on its standing authorization; any other only
                                                with --owner-said, the owner's words for it, found in their messages of
                                                the last day
  node src/cli.mjs merge --pr <account>/<repository>#<n> [--yes --head <commit> [--owner-said "<words>"]]
                                                the same for a pull request that is no run's (one a live session opened;
                                                its address works too): shows it and the --head to use; with --yes, and
                                                only as it was shown, Chiefmate merges it. Only the owner's own, in a
                                                project's repository. It has its own card in Needs you too
  node src/cli.mjs merge --pr <account>/<repository>#<n> [--summary "..."] [--recommend "..."] [--level 1|2|3]
                                                for the manager: what its card says, in plain words; merges nothing
  node src/cli.mjs calls                        for the manager: the owner's open calls (needs-you) of the runs, oldest
                                                first, with the parked runs
  node src/cli.mjs calls done <run> <request> --owner-said "<the owner's words>"
                                                for the manager: marks a call done on what the owner told it (their
                                                words, as written, from their messages of the last day), recorded in the
                                                request, the step's log and the run's conversation
  node src/cli.mjs calls done <run> <request> --resolved "<what you did or decided>" --as data|action|choice [--level 1]
                                                for the manager: settles a call itself when it asks for data the manager
                                                has, an action the manager did, or a level 1 choice within the run (a
                                                level 2 or 3 call stays with the owner); recorded as settled by the
                                                manager, and the call leaves the owner's call bar
  node src/cli.mjs calls park <run> [<request>]  parks a run that waits for the owner: its step pauses at a safe point
                                                with its work committed, its project's next run takes the turn, and it
                                                resumes first once the owner answers
  node src/cli.mjs quarantine [release <project>]
                                                the projects waiting for a file the antivirus probably quarantined (the
                                                queue waits and checks again every few minutes); release lifts a hold
                                                without the file
  node src/cli.mjs push <folder> <branch>       for the manager: sends a branch to the folder's "origin" at once (never
                                                forced). The main branch only in a project with "main_push": "card":
                                                a card for the owner first, then sent once they allow it (within 30
                                                minutes); the main branch of any other project only through a merge
  node src/cli.mjs open-pr <run>                for the manager: a local delivery of a project whose repository is on
                                                GitHub sent as a pull request (a plain push of its branch, then "gh pr
                                                create" with its title and text, no trace of Chiefmate), only with the
                                                owner's OK recorded by their click on its card ("Send and open the pull
                                                request") and only while its branch and text are what they agreed to:
                                                to try again after that click's push or gh failed. Never merges
  node src/cli.mjs open-pr <run> | --branch <name> --repo <account>/<name> --owner-said "<the owner's words>"
                            [--title "<title>"] [--body-file <file.md>] [--base <branch>] [--dry-run]
                                                for the manager, on the owner's words (quoted as written, from their
                                                messages of the last day), after a --dry-run of the same branch, title
                                                and text: opens the pull request of a run's local delivery (a plain
                                                push first) or of a branch already on GitHub that is no run's (never
                                                pushed; --title and --body-file required), with your own neutral title
                                                and text (--body-file: plain text, at most 65536 characters; required
                                                for someone else's repository, merge_by_owner false). Never the base,
                                                main or default branch; no trace of Chiefmate in the branch's name, its
                                                commits, the title or the text; an open pull request for the branch is
                                                taken. The owner's OK is recorded with their words. --dry-run checks
                                                everything and prints what would go (no words needed): show it to the
                                                owner first. Never merges
  node src/cli.mjs follow-up                    pending manager deliveries, proposals to triage and linked reminders
  node src/cli.mjs pr-status <project> [number]  read the current GitHub state, revision and checks of a pull request,
                                                or up to 20 open ones. Local owner or active Codex manager only
  node src/cli.mjs pr-link <run> <pr> | <run> --clear
                                                for the manager, in a project someone else reviews: the delivery of the
                                                run went out in that pull request, sent by hand (its own branch,
                                                another one, or inside another pull request); the run follows it from
                                                now on, as if its card had sent it. Chiefmate finds most by itself (a
                                                pull request of its branch at its tip, or one that holds its tip); this
                                                is for the rest, such as commits rewritten on the way. <pr>: its
                                                address, <account>/<name>#<n> or #<n>. --clear undoes a link
  node src/cli.mjs pr-accepted <pr> [--commit <sha> | --not | --clear]
                                                for the manager: the reviewer took that pull request in through their
                                                own flow and closed it on GitHub without merging it there; --commit,
                                                the merge commit that brought it in, when known. It shows as accepted,
                                                still outside GitHub's main, until that commit is in its base branch on
                                                GitHub, then as merged. Chiefmate reads it from the closing's comment;
                                                this is for what that reading misses or misreads (--not: it was not
                                                accepted; --clear: the reading decides again). <pr>: its address,
                                                <account>/<name>#<n>, or a run that follows it
  node src/cli.mjs pr-wait <run> <pr> | <run> --clear
                                                for the manager: the send of the run waits for that pull request to be
                                                in its base branch on GitHub (merged there, or accepted with its merge
                                                commit there): until then the owner has no Send for it. When it gets
                                                there you hear it (send_unblocked): bring the delivery up to date, then
                                                write its preview (open-pr --dry-run), which hands the send to the
                                                owner. --clear ends the wait
  node src/cli.mjs repo-create <name> --private --from <folder> [--description "<text>"]
                                                for the manager: creates a private repository in the owner's GitHub
                                                account for a local folder at once, adds it to the folder as "origin"
                                                and sends the folder's branch. Never public, never a name that already
                                                exists
  node src/cli.mjs repo-archive|repo-private|repo-delete <account>/<name>
                                                for the manager: archives one of the owner's repositories on GitHub,
                                                makes it private or deletes it (GitHub keeps it 90 days to restore).
                                                Without the owner's grant, a card for them that shows what changes; with
                                                it (once, within 30 minutes), done. Never public, never Chiefmate's own
  node src/cli.mjs folder-trash "<folder>"      for the manager: moves one of the owner's folders, outside Chiefmate and
                                                its working copies, to the Windows Recycle Bin; the card shows its path,
                                                size and what in it is not committed. Same grant, once
  node src/cli.mjs close-pr <id> --replaced-by <id> [--yes]
                                                a run's pull request replaced by a newer run's (same board item, or the
                                                newer instruction names the old run): shows both; with --yes, closes it
                                                on GitHub with a comment naming the new one (the branch stays)
  node src/cli.mjs close-pr <id> | --pr <account>/<name>#<n> --reason "<comment>" [--owner-said "<words>"] [--ask|--yes]
                                                a pull request with nothing to replace it: a run's, or one that is no
                                                run's opened by the account signed in to gh. Shows it; with --yes, closes
                                                it on GitHub with the reason as its comment (the branch stays) and a
                                                run's card leaves Needs you; the manager only on the owner's words
                                                (--owner-said, from their messages of the last day). --ask: a card for
                                                the owner instead (only for one that is no run's and has no card)
  node src/cli.mjs update-check                 looks for an approved update of Chiefmate now (after a merge), instead of
                                                within 10 minutes; it then installs as "auto_update_mode" says
  node src/cli.mjs update-now [--yes] [--interrupt-manager]
                                                installs the approved update now: shows what pauses; with --yes, pauses
                                                the runs going on at a safe point, waits for the manager's answer (or
                                                interrupts it), installs, restarts and resumes the paused work
  node src/cli.mjs power [status]               the power mode: on, standby or stopping
  node src/cli.mjs power standby|on|stop|shutdown|cancel [--yes]
                                                standby: nothing new starts (the queue, the missions, the autopilot), the
                                                runs going on pause at a safe point, the live sessions go on; on: back
                                                from standby. stop: pauses everything at a safe point, closes the crew's
                                                browsers and processes and ends Chiefmate (the watchdog leaves it off;
                                                the next start resumes the work). shutdown: the same, then Windows shuts
                                                down after a 60-second countdown. cancel: stops a stop, shutdown or
                                                restart going on. Without --yes, only shows what would happen
  node src/cli.mjs energy [status] | on | off | cancel [--hours 23:00-07:00|off] [--restart on|off] [--yes]
                                                energy saving: the computer sleeps when nothing is going on and the next
                                                work is over an hour away, and wakes 5 minutes before it. Without --yes,
                                                only shows what it would do now and what keeps it awake. Yours; the
                                                manager turns it off or cancels, and changes anything else only on your
                                                words (--owner-said "..."); a step or a live session only reads it.
                                                Turned on, away mode comes on too; your "off" brings you back
  node src/cli.mjs away [status] | on | off [--owner-said "<words>"]
                                                away mode (the app's "Away mode"): on, the news that only informs waits
                                                for a summary when you are back, and no step waits for you; off: back,
                                                with that summary. Yours to turn on (or energy saving's); the manager
                                                turns it on only when you ask it in a message, with your words
                                                (--owner-said "..."), and off when you tell it you are back; a step or
                                                a live session only reads it
  node src/cli.mjs reboot --reason "<why>" [--yes]
                                                restarts the computer (the manager's, or your terminal's): shows what
                                                stops; with --yes, pauses everything at a safe point as for an update,
                                                tells you and restarts Windows after a 2-minute countdown. Back after the
                                                restart, the paused runs resume first and the live sessions carry on.
                                                Refused while a live session's turn goes on; outside away mode, the
                                                manager's waits for your yes on a card
  node src/cli.mjs reboot history               the restarts asked for: who, why and how each went
  node src/cli.mjs focus [status]               the owner's focus: which projects may start new work
  node src/cli.mjs focus <project...> | off | pause-all [--for 2h | --until 08:00] [--pause-running]
                                                focus: only these projects start new work (the others' runs and
                                                missions wait; a mission missed meanwhile runs once after); off: no
                                                restriction; pause-all: nothing new starts. The owner's live sessions
                                                are never held. --for/--until: back to the state before by itself.
                                                --pause-running: the runs going on of the projects held pause at a safe
                                                point (else they finish). For the manager, only at the owner's request
  node src/cli.mjs project-pause <project> [--for 2h | --until 08:00] [--pause-running]
  node src/cli.mjs project-resume <project>     pauses one project (no new run starts there), or frees it
  node src/cli.mjs project-hibernate <project> [--reason "<why>"] [--since <date>] [--dry-run]
  node src/cli.mjs project-retire <project> [--reason "<why>"] [--since <date>] [--dry-run]
  node src/cli.mjs project-reactivate <project> [--dry-run]
                                                archives a project, hibernated (paused, may come back) or retired
                                                (closed), or brings it back. Archived, it is held whatever the focus,
                                                its missions are suspended (their schedules kept) and its notices,
                                                cards and calls count for nothing; its runs, pull requests, branches
                                                and board items stay as they are, nothing deleted. Back, its missions
                                                go on at their own times (no catching up) and an old focus pause with
                                                no end goes too. --since dates an archiving done before (2026-12-05 or
                                                05/12/2026); --dry-run shows what would change. The same again changes
                                                nothing. For the manager, only at the owner's request
  node src/cli.mjs mission-suspend <mission> [--reason "<why>"] [--dry-run]
  node src/cli.mjs mission-resume <mission> [--dry-run]
                                                suspends one mission (the schedule skips it, kept as it is), or brings
                                                it back at its own times, with no catching up on the times missed
  node src/cli.mjs hibernation-migrate [--since <date>] [--dry-run]
                                                the old way to hibernate (a mission with no days and its schedule kept
                                                in schedule_hibernado or schedule_desligado) becomes a suspension: the
                                                schedule back, the key and the "(hibernado)" mark in the name gone. A
                                                mission with no days and no such key (run only when asked) is left as
                                                it is. Run it twice: the second changes nothing
  node src/cli.mjs history [n]                  the latest runs
  node src/cli.mjs deliveries [--project <id>] [--new]
                                                the studies, documents, pull requests, branches and routines' results
                                                the crew delivered, newest first: project, type, title, date, who made
                                                it, whether the owner has read it, its brief, links and before and
                                                after files (read only)
  node src/cli.mjs costs --by purpose|area|project|agent [--days n] [--purpose crew,review,...] [--json]
                                                who and what took the plan over the last days (7 by default): each
                                                group's share of the weighted tokens and its points of each account's
                                                windows, never money; the crew may run it too
  node src/cli.mjs costs [--project <id>] [--weeks n]
                                                weekly project costs as JSON (8 weeks by default)
  node src/cli.mjs costs add --project <id> --name "<name>" --amount <value> --currency <code>
                            --frequency once|weekly|monthly|yearly --due YYYY-MM-DD
  node src/cli.mjs costs remove <expense-id>     removes an entered expense
  node src/cli.mjs report <id>                  the report of each step of a run
  node src/cli.mjs context <id> [step]          what each step received: prompt, model, tools, folders, MCP servers
  node src/cli.mjs project-context <project> [member] [--short] [--json]
                                                everything the project's crew (or one member) gets now, in order and by
                                                source, with sizes in tokens; its live sessions' first messages; and what
                                                changed since each member's last run. --short leaves the texts out
  node src/cli.mjs project-rules [<project>]    the owner's standing rules: with a project, its standing_rules setting,
                                                personal docs and prompt builder rule blocks whole, as written; without
                                                one, the line each active project has in the manager's situation. A step
                                                or a live session reads only its own project's
  node src/cli.mjs instructions [--project <id>] [--agent <key>] [--global] [--limit n] [--json]
                                                the changes to the agents' instructions, newest first: when, who, how,
                                                why and a one-line summary (--global adds the whole installation's to a
                                                project's); hand edits are looked for first
  node src/cli.mjs instructions show <id>       one change with only the lines that changed
  node src/cli.mjs instructions note <id> --reason "<why>" [--run <id>] [--pr <n>] [--plan <n>]
                                                [--audit "<library>/<document>#<proposal>"] (links it to a proposal of an audit document)
                                                says why a change was made, or where it came from, after it
  node src/cli.mjs audience [--json]            every project with an audience setting: visits in 7 and 14 days, the trend
                                                against the 7 before, the share of all projects' visits, the newsletter,
                                                the last fetch and its status (--json: the aggregates, as in
                                                data/audience/summary.json); read only, from the local history
  node src/cli.mjs audience show <project> [--days n] [--json]
                                                the daily series (28 days, or n) and the top sections, entry pages and sources
  node src/cli.mjs audience refresh [<project>] fetches the numbers now (a project once a minute at most)
  node src/cli.mjs audience export [--json|--csv] [--days n] [--project <id>]
                                                the per-day rows (project, date, visits, pages) of every project
  node src/cli.mjs needs-you "<what to do>" [--url <address>] [--wait] [--check "<command>"] [--id <request>]
                                                for a step of a run: asks the owner to act and, with --wait, waits
                                                until they click "I did it" (or the check command succeeds), at most
                                                needs_you.max_wait_minutes (30 by default), not at all in away mode or
                                                once the owner clicks "Not now". The owner reads the text whole, its
                                                lines kept, up to 4000 characters; --url: a web address, or a file of
                                                this computer (file:///C:/... or its path), shown as the app's link to it
  node src/cli.mjs needs-you "<context, then the question>" --options "A|B" [--recommend A] [--why "<one sentence>"]
                                                for a step of a run: asks the owner to choose, the text starting with
                                                what it is about, where it came from and why it matters, then what each
                                                option changes in practice; one button per option
                                                (the recommended one marked) and a field to write, and waits for the
                                                answer: the option, what the owner wrote, or both
  node src/cli.mjs say "<one short line>"       for a step of a run: what the agent is doing and why, in the first
                                                person, shown in its speech bubble in the app
  node src/cli.mjs prompts-sync                 brings the prompt builder's document up to date: the library's copy
                                                (git), or a copy from Google Docs through your browser
  node src/cli.mjs limits [--window-5h 0.85] [--start-5h 0.7|off] [--plan-week 0.9]
                                                when runs pause, as a share of the account's 5-hour window and plan week;
                                                --start-5h: no new step from this share (default: the pause less 15 points)
  node src/cli.mjs ram                          the projects running on this computer and the memory each one uses
  node src/cli.mjs stop-project <id> [--yes]    lists, then (with --yes) stops a project's processes on this computer
  node src/cli.mjs reset-grant [list]           the plan's free resets you recorded
  node src/cli.mjs reset-grant add <expires> ["<note>"] [--account <id>]
                                                records a free reset (expires: YYYY-MM-DD) of a Claude account (the
                                                default one when not given)
  node src/cli.mjs reset-grant used <n>         marks free reset number n as used (remove <n> deletes it)
  node src/cli.mjs claude-login [--account <id>]
                                                opens a browser window to sign in to claude.ai, for the optional usage
                                                reading (of one Claude account: each has a browser profile of its own)
  node src/cli.mjs reset-window --account <id> [--yes]
                                                a window reset of claude.ai (a model's free reset gives the 5-hour
                                                window back): what it would do (the window, the week, the resets left,
                                                the work queued); --yes uses one. The owner's switch: --auto on|off
                                                [--at-window 0.98] [--below-week 0.9] [--min-minutes 60]
  node src/cli.mjs accounts                    the Claude accounts: each one's folder (its own, or shared with the
                                                terminal), who is signed in and its state, usage, session and projects
  node src/cli.mjs accounts confirm <id>       confirms who is signed in to an account's folder now (the manager's,
                                                or the owner's): that identity is pinned and its crew's runs go on
  node src/cli.mjs account-login <id> [--dry-run]
                                                signs in to a Claude account: Claude Code's own sign-in, in your
                                                browser, on the account's configuration folder (CLAUDE_CONFIG_DIR)
  node src/cli.mjs account-login <id> --assist [--email <address>] [--expect-plan <plan>] [--move] [--dir <folder>]
                           [--in-profile]       the manager's assisted sign-in: a window on this computer with Claude
                                                Code's sign-in, its page in a private browser window (--in-profile: the
                                                account's claude.ai reading profile); the owner only authorizes and
                                                Chiefmate checks who signed in. In its own folder only when nothing runs
                                                there; --dir signs in to a fresh folder and points the account at it once
                                                verified; --move does that for an account on Claude Code's own folder
                                                (<home>/.claude-<id> by default), its data kept. --verify checks it again
  node src/cli.mjs account-use <account> --project <id> | --manager | --sessions [--project <id>] --why "<reason>"
                                                the manager's switch of the account a project, its own conversation or
                                                the new live sessions run on: recorded, and the owner gets a notice. Never
                                                mid-turn: a step going on, the answer going on and open sessions keep theirs
  node src/cli.mjs autopilot [on|off] [--mode save|normal|all] [--week-pace 1.2|all] [--window-5h 0.85]
                           [--quiet 23:00-07:00|off] [--report 08:00|off] [--session save|normal|all]
                                                the autopilot: in delegated projects only, the manager queues the next level 1
                                                item triaged "now" on the queue, within these limits (mode: the week's
                                                pace, ending it at 90%, 100% or with no pace; --week-pace: any share,
                                                above 1 too); --session: the session's mode (1 run at a time with no
                                                early pause, the settings' defaults, or 4 at a time pausing at 97%);
                                                with no option, its settings, whether it may act now, what it did in
                                                the last day, both spending modes and what the session will leave unused
  node src/cli.mjs usage-reader on|off|now      turns the reading of claude.ai's usage page on or off, or reads it now
  node src/cli.mjs watch [--dry-run] [--json]   the watchdog's check, run every 10 minutes by the Windows task "Watchdog":
                                                whether Chiefmate answers, a stuck queue, run or update, the live sessions,
                                                memory and orphan processes; a server gone it starts again.
                                                --dry-run only shows what it sees
  node src/cli.mjs notify "<title>" "<text>"    tests a Windows notification`;

/** The API when Chiefmate is running, else the same work done here. */
async function apiOr(route, body, local) {
  try {
    return await api(route, body);
  } catch (error) {
    // A protected turn cannot write to the installation. Never replay a possibly completed write.
    if (body && (process.env.CHIEFMATE_MANAGER_TURN || process.env.CHIEFMATE_REVIEW_TURN)) throw error;
    if (error.cause?.code !== 'ECONNREFUSED' && !/fetch failed/.test(error.message)) throw error;
    return local();
  }
}

// Review permissions are independent of a manager conversation, even when both are on Codex.
async function codexReviewRecord(body) {
  const reviewTurn = process.env.CHIEFMATE_REVIEW_TURN;
  if (!reviewTurn || !process.env.CHIEFMATE_RUN || !process.env.CHIEFMATE_STEP || process.env.CHIEFMATE_MANAGER ||
      process.env.CHIEFMATE_MANAGER_TURN || process.env.CHIEFMATE_SESSION || process.env.CHIEFMATE_CONSULT) {
    throw new Error('Only an active Codex review may use this command.');
  }
  return (await api('/api/review/record', body, { reviewTurn, timeout: 20_000 })).result;
}

// Codex manager commands use the local server.
async function managerRecord(body) {
  const managerTurn = process.env.CHIEFMATE_MANAGER_TURN;
  if (!managerTurn || !process.env.CHIEFMATE_MANAGER || process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) {
    throw new Error('Only a manager conversation may request these records through the server.');
  }
  return (await api('/api/manager/record', body, { managerTurn })).result;
}

async function writeRecord(body, review = null) {
  if (process.env.CHIEFMATE_REVIEW_TURN) throw new Error('Use only the project memory and instruction commands for this review.');
  if (process.env.CHIEFMATE_MANAGER_TURN) return managerRecord(body);
  const { changeManagerRecord } = await import('./managerrecords.mjs');
  return changeManagerRecord(body, { by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner', review });
}

/**
 * "needs-you", run by a step (Chiefmate gives it CHIEFMATE_RUN and CHIEFMATE_STEP). Without --wait it only records
 * the request. With --wait it waits in rounds of at most 9 minutes (the Bash tool stops a command at 10): exit code 0
 * when it is done, 3 when the round ended and it is still waiting, 2 when the wait runs out or the run ends.
 */
async function needsYou() {
  const run = process.env.CHIEFMATE_RUN;
  if (!run) throw new Error('needs-you is for a step of a Chiefmate run (CHIEFMATE_RUN is not set).');
  const check = option('--check');
  let id = option('--id');
  if (!id) {
    const what = rest.find((x, i) => !x.startsWith('--') && !['--url', '--check', '--id', '--options', '--recommend', '--why'].includes(rest[i - 1]));
    const request = await api('/api/needs-you', {
      run, step: process.env.CHIEFMATE_STEP, what, url: option('--url'), wait: has('--wait'), check,
      options: option('--options'), recommend: option('--recommend'), why: option('--why'),
    });
    id = request.id;
    const opened = { browser_cdp: "in a new tab of the owner's browser", playwright: 'in a browser window for the owner', browser: 'in a browser window for the owner' }[request.opened];
    console.log(`${request.options ? 'Question' : 'Request'} ${id} sent to the owner${opened ? `; the address opened ${opened}` : ''}.${request.openError ? ` The address did not open: ${request.openError}` : ''}`);
    // Cut past the limit (src/needs.mjs): the agent knows what the owner doesn't see.
    if (request.clipped) console.log(`Your text had more than ${request.clipped} characters: the owner sees only its first ${request.clipped}. Keep a request short and put the details in a file or in your report.`);
    // A question always waits for its answer.
    if (!request.wait) return;
  }
  const { spawnSync } = await import('node:child_process');
  const roundEnds = Date.now() + 9 * 60_000;
  let lastCheck = 0;
  for (;;) {
    const s = await api('/api/needs-you/poll', { run, id });
    if (s.status === 'done') {
      // The option chosen and/or what the owner wrote (an explanation, or an answer of their own instead of an option).
      if (s.answer && s.note) console.log(`The owner answered you from the app:\n${s.answer}\n\nAnd wrote:\n${s.note}\n\nTake the answer into account and go on.`);
      else if (s.note) console.log(`The owner answered you from the app${s.question ? ' in their own words (none of the options)' : ''}:\n${s.note}\n\nTake the answer into account and go on.`);
      else if (s.answer) console.log(`The owner answered you from the app:\n${s.answer}\n\nTake the answer into account and go on.`);
      else if (s.resolved) console.log(`Done: the manager settled your request itself, without the owner: ${s.resolved.what}. Take it into account and go on.`);
      else if (s.ownerSaid) console.log(`Done: the owner told the manager in their conversation: "${s.ownerSaid}". Take it into account and go on.`);
      else console.log(s.by === 'check' ? 'Done: the check succeeded.' : 'Done: the owner says they did it. Go on.');
      return;
    }
    if (s.parked) {
      // Parked (src/needs.mjs): the session stops at this safe point and resumes with the owner's answer.
      console.log("Chiefmate parked this run until the owner answers, so the project's next run can use its turn. Stop here and don't write your report now: this session resumes with the owner's answer.");
      return;
    }
    if (s.status === 'closed') {
      console.log('The request closed because the run ended.');
      process.exitCode = 2;
      return;
    }
    // The wait ended without an answer (src/needs.mjs): the step goes on with what it can, the request stays open.
    const goOn = "Your request stays open until the run ends. Go on with what you can without it, don't decide for the owner what you asked them, and say in your report what is left for the owner.";
    if (s.later || s.away || s.timedOut) {
      if (s.later) console.log(`The owner can't see to it now ("Not now" in the app): stop waiting. ${goOn}`);
      else if (s.away) console.log(`The owner is away (away mode): Chiefmate doesn't wait for them. ${goOn}`);
      else console.log(`No answer within ${s.maxWaitMinutes} min. ${goOn}`);
      process.exitCode = 2;
      return;
    }
    if (check && Date.now() - lastCheck >= 15_000) {
      lastCheck = Date.now();
      if (spawnSync(check, { shell: true, stdio: 'ignore', windowsHide: true, timeout: 60_000 }).status === 0) {
        await api('/api/needs-you/done', { run, id, by: 'check' });
        continue;
      }
    }
    if (Date.now() >= roundEnds) {
      const self = process.argv[1].replaceAll('\\', '/');
      console.log(`Still waiting for the owner (${s.waitedMinutes} of at most ${s.maxWaitMinutes} min). To keep waiting, run: node ${/\s/.test(self) ? `"${self}"` : self} needs-you --wait --id ${id}${check ? ` --check ${JSON.stringify(check)}` : ''}`);
      process.exitCode = 3;
      return;
    }
    await new Promise(r => setTimeout(r, 5000));
  }
}

/**
 * Who runs the command, when an agent does: a live session (--from <session id>, or CHIEFMATE_SESSION, which
 * Chiefmate gives its sessions) or a step of a run (CHIEFMATE_RUN and CHIEFMATE_STEP). Null for the owner's terminal.
 */
function agentFrom() {
  const session = option('--from') || process.env.CHIEFMATE_SESSION;
  if (session) return { session };
  if (process.env.CHIEFMATE_RUN) return { run: process.env.CHIEFMATE_RUN, step: process.env.CHIEFMATE_STEP };
  return null;
}

/**
 * Records a defect of Chiefmate (src/defects.mjs): through the running Chiefmate, or on disk when it is off. From a
 * member of a project's crew with a team lead, the lead sees it first (src/leads.mjs).
 */
async function reportDefectCommand(text, from = agentFrom()) {
  if (!String(text ?? '').trim()) throw new Error('Which defect? node src/cli.mjs defect report "<what happened. Expected: what should have happened>"');
  const r = await apiOr('/api/defect', { text, from: from ?? {} }, async () => {
    const { agentSender, leadFirst } = await import('./manager.mjs');
    const sender = agentSender(from ?? {});
    const lead = leadFirst(from ?? {});
    const done = (await import('./defects.mjs')).reportDefect(text, sender, { holdFor: lead?.project ?? null });
    if (!lead || !done.held) return done;
    (await import('./leads.mjs')).toLead(lead.project, { kind: 'defect', text: done.defect.text, sender, run: lead.run, step: lead.step, agent: lead.agent, defect: done.defect.id });
    return { ...done, lead: lead.name, project: lead.project };
  });
  console.log(r.repeated
    ? `Defect #${r.defect.id} was already open: your report was joined to it (${r.defect.count} reports).`
    : r.lead ? `Defect #${r.defect.id} recorded; your team lead (${r.lead}) sees it first and passes it on to the manager if it is the manager's.`
      : `Defect #${r.defect.id} recorded; the manager hears of it with its next news.`);
}

/** "defect": the defects of Chiefmate the agents report on their own; the manager (or the owner) closes them. */
async function defectCommand() {
  const [action = 'list', id] = words();
  const { readDefects, senderLabel } = await import('./defects.mjs');
  if (action === 'report') return reportDefectCommand(words().slice(1).join(' '));
  if (action === 'list') {
    const all = readDefects().filter(d => has('--all') || d.status === 'open');
    if (!all.length) console.log(has('--all') ? 'No defects.' : 'No open defect.');
    for (const d of all) console.log(`#${String(d.id).padEnd(3)} ${d.status.padEnd(6)} ${d.count}x, last ${formatDateTime(d.last)} by ${senderLabel(d.reporters?.at(-1))}\n     ${d.text.replace(/\s+/g, ' ')}${d.note ? `\n     Closed: ${d.note}` : ''}`);
    return;
  }
  if (action === 'close') {
    if ((process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER) throw new Error('Only the manager (or the owner) closes a defect.');
    const by = process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner';
    const r = await apiOr('/api/defect/close', { id, note: option('--note'), by }, async () => ({ defect: (await import('./defects.mjs')).closeDefect(id, option('--note'), by) }));
    console.log(`Defect #${r.defect.id} closed.`);
    return;
  }
  throw new Error('Use: defect report "<text>" | list [--all] | close <id> [--note "<what fixed it>"]');
}

/**
 * "inbox": what the crew of a project with a team lead wrote to the manager, kept for the lead first (src/leads.mjs):
 * the list (open ones, or --all), and the manager (or the owner) taking one itself when it can't wait for the lead.
 */
async function inboxCommand() {
  const [project, action, id] = words();
  const config = loadConfig();
  const { readInbox } = await import('./leads.mjs');
  const { senderLabel } = await import('./defects.mjs');
  if (action === 'take') {
    if ((process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER) throw new Error('Only the manager (or the owner) takes a message from a team lead.');
    if (!id) throw new Error('Which message? node src/cli.mjs inbox <project> take <n>');
    const by = process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner';
    const r = await apiOr('/api/inbox', { project, id, by }, async () => {
      const item = (await import('./leads.mjs')).takeFromLead(project, id, by);
      if (item.kind === 'defect' && item.defect != null) (await import('./defects.mjs')).releaseDefect(item.defect, { news: false });
      return { item };
    });
    console.log(`Message #${r.item.id} taken from the team lead of ${project}: it is yours now${r.item.kind === 'defect' ? ` (defect #${r.item.defect}, back in the open defects)` : ''}.\n${r.item.text}`);
    return;
  }
  if (action) throw new Error('Use: inbox [<project>] [--all] | inbox <project> take <n>');
  const ids = project ? [project] : Object.keys(config.projects ?? {}).filter(p => config.projects[p].lead);
  if (project && !config.projects?.[project]) throw new Error(`Unknown project: ${project}`);
  let shown = 0;
  for (const p of ids) {
    const items = readInbox(p).filter(x => has('--all') || x.status === 'open');
    for (const x of items) {
      shown++;
      const done = x.status === 'answered' ? `\n     Answered: ${x.answer}` : x.status === 'forwarded' ? `\n     Passed on to the manager: ${x.forward}` : x.status === 'taken' ? `\n     Taken by the ${x.by}.` : '';
      console.log(`${p} #${String(x.id).padEnd(3)} ${x.status.padEnd(9)} ${x.kind}, ${formatDateTime(x.at)}, ${senderLabel(x.sender)}\n     ${x.text.replace(/\s+/g, ' ')}${done}`);
    }
  }
  if (!shown) console.log(has('--all') ? 'Nothing written to the team leads.' : 'Nothing open with the team leads.');
}

/**
 * "consult": an agent (a live session's, or a step's) asks a member of its project's crew, who answers in one short turn
 * that only reads (src/consult.mjs). Through the running Chiefmate, asking again until the answer comes; with Chiefmate
 * off, here (a session only: a step runs only while Chiefmate does). Exit code 3 when it is still answering.
 */
async function consultCommand() {
  // A consulted member has no shell; were one to come through anyway, it consults no one.
  if (process.env.CHIEFMATE_CONSULT) throw new Error('A consulted member never consults anyone: answer with what you know.');
  const [member, ...words_] = words();
  const question = words_.join(' ');
  const from = agentFrom();
  if (!from) throw new Error('consult is for a live session\'s agent (CHIEFMATE_SESSION or --from <session id>) or a step of a run. In the app, call a member by writing @<name> in the session.');
  if (!member || !question.trim()) throw new Error('Use: node src/cli.mjs consult <member> "<question>"');
  let entry = await apiOr('/api/consult', { from, member, question }, async () => (await import('./consult.mjs')).consultNow({ from, member, question }).then(consult => ({ consult })))
    .then(r => r.consult);
  // Asked again until it ends (each wait is short), for at most the turn's time and a minute.
  const { CONSULT_MINUTES } = await import('./consult.mjs');
  const until = Date.now() + (CONSULT_MINUTES + 1) * 60_000;
  while (entry.status === 'running' && Date.now() < until) entry = (await api('/api/consult', { from, action: 'wait', id: entry.consult })).consult;
  if (entry.status === 'running') {
    console.log(`${entry.name} is still answering. Run the same command again to get the answer: it is not asked twice.`);
    process.exitCode = 3;
    return;
  }
  if (entry.status !== 'done') throw new Error(`${entry.name} could not answer: ${entry.error ?? 'no answer came'}`);
  console.log(`${entry.name} [${entry.agent}] answers:\n\n${entry.answer}\n\n(When you pass it on, say it is ${entry.name}'s view.)`);
}

/** "chat": the conversation with the manager, through the running Chiefmate. */
async function chatCommand() {
  const [action, ...args] = rest;
  const time = iso => (iso ? formatDateTime(iso) : '');
  if (['say', 'edit', 'remove', 'interrupt'].includes(action) && process.env.CHIEFMATE_MANAGER) {
    throw new Error("The manager can't write to its own conversation.");
  }
  switch (action) {
    case 'say': {
      const message = words().slice(1).join(' ');
      const from = agentFrom();
      // A defect of Chiefmate goes to its own record (--defect, or "[Defect]" written by an agent): see "defect".
      if (has('--defect') || (from && /^\s*\[(defect|defeito)\]/i.test(message))) return reportDefectCommand(message, from);
      const m = await api('/api/manager', { message, ...(from ? { from } : {}) });
      // A member of a project's crew with a team lead writes to its lead first (src/leads.mjs).
      if (m.lead) console.log(`Sent to your team lead (${m.lead}) first, as message #${m.id}: it answers you or passes it on to the manager when it is the manager's to decide.`);
      else if (m.waitingForUsage) console.log(`Queued (${m.position} waiting, id ${m.id}). The manager will answer automatically when usage is available.`);
      else if (m.midAnswer) console.log(`Sent (id ${m.id}): it reaches the manager at its next safe point, in the answer going on. Until then you can still edit or remove it.`);
      else console.log(m.queued ? `Queued (${m.position} waiting, id ${m.id}): it goes when the manager finishes its answer.` : 'Sent. The manager is answering: node src/cli.mjs chat');
      if (from) console.log("Marked as an agent's message, not the owner's.");
      // A live session in the app: the manager answers it there (chat reply), with no one relaying it.
      if (from?.session && !m.lead) console.log("In the app, the manager's answer comes back into this session by itself: when you need it to go on, end your turn.");
      return;
    }
    case 'reply': {
      // The manager's answer to a live session that wrote to it (src/sessions.mjs, replyToSession): no request of the
      // owner's needed, only to that session, while it is open and for a few hours after its message.
      if (!process.env.CHIEFMATE_MANAGER) throw new Error('Only the manager answers a session with chat reply. To write to a session yourself, do it in the app or with: node src/cli.mjs session say <id> "<message>"');
      const [id, ...text] = words().slice(1);
      if (!id || !text.join(' ').trim()) throw new Error('Use: node src/cli.mjs chat reply <session id> "<your answer>"');
      const m = await api('/api/session/reply', { id, text: text.join(' '), by: 'manager' });
      if (m.usageWait) console.log(`Queued in session ${id}. Waiting for Codex usage. Next attempt by ${time(m.usageWait.until)}.`);
      else console.log(m.midTurn ? `Your answer reaches session ${id} at its next safe point, in the turn going on.` : m.queued ? `Queued in session ${id} (${m.position} waiting): it goes when the agent finishes its turn.` : `Sent to session ${id}: the agent reads it now. Follow it with: node src/cli.mjs session log ${id}`);
      return;
    }
    case 'edit':
      await api('/api/manager/edit', { id: args[0], message: args.slice(1).join(' ') });
      console.log(`Message ${args[0]} changed.`);
      return;
    case 'remove':
      await api('/api/manager/remove', { id: args[0] });
      console.log(`Message ${args[0]} taken out of the queue.`);
      return;
    case 'interrupt':
      console.log((await api('/api/manager/interrupt', {})).interrupted ? 'Interrupted. The messages in the queue go next.' : 'The manager was not answering.');
      return;
    default: {
      if (action && !/^\d+$/.test(action)) throw new Error('Use: chat [n] | say "<message>" | reply <session> "<answer>" | edit <id> "<message>" | remove <id> | interrupt');
      const g = (await api('/api/state')).manager;
      const who = { you: 'You', manager: 'Manager', system: 'Chiefmate' };
      const { senderLabel } = await import('./defects.mjs');
      for (const m of g.messages.slice(-(Number(action) || 10))) {
        if (m.who === 'agent') {
          console.log(`[${time(m.at)}] Agent, not you (${senderLabel(m.sender)}):\n${m.text}\n`);
          continue;
        }
        const extra = [
          m.news ? `notice: ${m.news.join(', ')}` : '', m.queued ? `delivered ${time(m.delivered)}` : '', m.midAnswer ? 'received in the middle of the answer' : '',
          m.partial ? 'partial: written midway, not the end of the answer' : '', m.interrupted ? 'interrupted' : '', m.who === 'manager' && m.cut ? 'cut off by the usage limit' : '',
          m.images?.length ? `${m.images.length} image(s) attached in the app` : '',
        ].filter(Boolean).join(', ');
        console.log(`[${time(m.at)}] ${who[m.who] ?? m.who}${extra ? ` (${extra})` : ''}:\n${m.text}\n`);
      }
      if (g.responding) {
        console.log(`Now: ${g.context?.renewing ? 'renewing the conversation' : 'answering'} since ${time(g.since)}${g.pausing ? ', stopping at its next safe point for your message' : ''}.${g.lastAction ? ` Last action, ${time(g.lastAction.at)}: ${g.lastAction.text}` : ''}`);
      } else if (g.cut?.before) {
        console.log(`Now: the manager is waiting for usage before starting. The queue goes automatically when available. Next reset: ${time(g.cut.until)}.`);
      } else if (g.cut) {
        console.log(`Now: the plan's usage ran out at ${time(g.cut.at)}, in the middle of an answer. The conversation goes on by itself once it renews, at ${time(g.cut.until)}, with what that answer was about and the queue.`);
      } else console.log('Now: waiting for you.');
      for (const m of g.pending) {
        console.log(m.from === 'chiefmate' ? `In the queue [${m.id}], Chiefmate's news for the manager since ${time(m.at)}: ${m.text}`
          : m.from === 'agent' ? `In the queue [${m.id}], from ${senderLabel(m.sender)}, sent ${time(m.at)}: ${m.text}`
            : `In the queue [${m.id}], sent ${time(m.at)}${m.edited ? ', edited' : ''}: ${m.text}`);
      }
    }
  }
}

/** "request": the requests of the projects' agents in charge (src/charge.mjs), listed, shown and answered by the manager. */
async function requestCommand() {
  const { readRequests } = await import('./charge.mjs');
  const [first = 'list', second] = words();
  const destination = r => r.run ? `run ${r.run}` : r.targetProject ? `project ${r.targetProject}` : '';
  const line = r => `#${String(r.id).padEnd(3)} ${r.status.padEnd(11)} ${r.project}: ${r.plan.replace(/\s+/g, ' ').slice(0, 100)}  (${r.size}, risk ${r.risk}${r.urgency ? ', now' : ''}${r.level ? `, level ${r.level}` : ''}${destination(r) ? `, ${destination(r)}` : ''})`;
  if (first === 'list') {
    const all = readRequests().filter(r => (!option('--project') || r.project === option('--project')) && (has('--all') || ['pending', 'waiting', 'owner'].includes(r.status)));
    if (!all.length) console.log(has('--all') ? 'No requests.' : 'No request waiting for an answer.');
    for (const r of all) console.log(line(r));
    return;
  }
  const id = first === 'show' ? second : first;
  const r = readRequests().find(x => x.id === Number(String(id ?? '').replace(/^#/, '')));
  if (!r) throw new Error(`Request ${id} not found. node src/cli.mjs request list`);
  if (first === 'show' || !second) {
    console.log(line(r));
    console.log(`  Asked (by the owner, ${formatDateTime(r.at)}): ${r.asked}
  Plan (${r.memberName ?? r.member ?? 'the agent in charge'}): ${r.plan}`);
    for (const h of r.history ?? []) console.log(`  ${formatDateTime(h.at)} ${h.by}: ${h.action}${h.note ? ` (${h.note})` : ''}`);
    if (!second && first !== 'show') console.log(`Answer with node src/cli.mjs request ${r.id} approve|hold|ask-owner|forward|in-progress|reject --note "<why>" --level 1|2|3.`);
    return;
  }
  // Only the manager (or the owner) answers: a step of a run never does.
  if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) throw new Error('A step of a run cannot answer the requests of the agents in charge.');
  for (const flag of ['--project', '--run']) {
    if (has(flag) && (!option(flag) || option(flag).startsWith('--'))) throw new Error(`${flag} needs an ID.`);
  }
  const result = await api('/api/request', { id: r.id, action: second, note: option('--note'), recommend: option('--recommend'), project: option('--project'), run: option('--run'), ...brief() });
  const a = result.request;
  const target = result.run ? `. Queued in ${result.run.project}: ${result.run.title} [${result.run.id}]` : destination(a) ? ` → ${destination(a)}` : '';
  console.log(`Request #${a.id}: ${a.status}${target}${result.question ? `. Question #${result.question.id} waits for the owner in "${t('Needs you')}"; the answer decides the request by itself.` : ''}`);
  console.log('The answer went back to the conversation with the agent in charge.');
}

/**
 * "plan": the planning board, read and changed in data/plan.json (with or without Chiefmate running). Proposals,
 * triage and decisions go through the running Chiefmate when there is one, so the manager hears of new proposals and
 * an approved item's task is queued at once.
 */
async function planCommand() {
  const planning = await import('./planning.mjs');
  const { claimSession, idleClaim, sessionLabel } = await import('./claims.mjs');
  // The options that take a value.
  const keys = ['title', 'description', 'project', 'priority', 'status', 'agent', 'tool', 'model', 'effort', 'area', 'run', 'pr', 'level', 'matter', 'summary', 'recommend', 'note', 'risk', 'order', 'reason', 'by', 'duplicate-of', 'claim', 'stage', 'worktree'];
  const [asked = 'list', ...args] = rest.filter((x, i) => !x.startsWith('--') && !keys.includes(rest[i - 1]?.slice(2)));
  // A step's new item is always a proposal, whatever the status given: it goes through the manager's triage.
  const action = asked === 'add' && process.env.CHIEFMATE_RUN ? 'propose' : asked;
  const fields = () => Object.fromEntries(['title', 'description', 'matter', 'project', 'priority', 'status', 'agent', 'tool', 'model', 'effort', 'area', 'after', 'run', 'pr', 'level'].filter(k => option(`--${k}`) !== undefined).map(k => [k, option(`--${k}`)]));
  // Each item by its reference ("AP-682", src/matters.mjs), its project and its matter.
  const { parseItemRef, projectCodes, projectMatters, taskRef } = await import('./matters.mjs');
  const planConfig = loadConfig();
  const codes = projectCodes(planConfig.projects);
  // One waiting on a pull request someone else reviews says so: it waits for that review, not for the owner.
  const { othersReview } = await import('./pushes.mjs');
  const theirs = i => {
    const r = i.status === 'waiting_owner' ? othersReview(planConfig, i, i.run ? readRun(i.run) : null) : null;
    return r ? `  [waits for ${r.reviewer ? `${r.reviewer}'s` : "someone else's"} review, not for the owner]` : '';
  };
  const reservation = c => !c ? '' : '  [' + [
    `reserved #${c.number} by ${c.session}`, c.stage, c.worktree,
    `since ${formatDateTime(c.started)}`, `updated ${formatDateTime(c.updated)}`, idleClaim(c) ? 'no update for 30+ min' : '',
  ].filter(Boolean).join(', ') + ']';
  const line = i => `${taskRef(i, codes).padEnd(7)} ${i.priority.padEnd(6)} ${i.status.padEnd(13)} ${i.project}${i.matter ? ` › ${i.matter}` : ''}: ${i.title}${i.agent ? `  (${i.agent}${i.tool ? `, on ${i.tool}` : ''}${i.model || i.effort ? `, ${[i.model, i.effort].filter(Boolean).join(' ')}` : ''})` : ''}${i.recommend ? `  [recommended: ${i.recommend}]` : ''}${i.level ? `  [level ${i.level}]` : ''}${i.run ? `  [run ${i.run}${i.run_status ? `, ${i.run_status}` : ''}]` : ''}${i.pr ? `  ${i.pr}` : ''}${theirs(i)}${reservation(i.claim)}${i.archived ? '  (archived)' : ''}`;
  const notes = i => [
    i.description,
    i.proposed_by ? `Proposed by ${i.proposed_by}${i.proposed_run ? ` (run ${i.proposed_run})` : ''}.` : '',
    i.recommend_note ? `Manager: ${i.recommend_note}` : '',
    i.after?.length && !i.run ? `Its task will wait for the work of: ${i.after.join(', ')} (--after).` : '',
    i.status === 'discarded' && i.discard_reason ? `Discarded: ${i.discard_reason}` : '',
  ].filter(Boolean).join('\n');
  const show = (verb, i) => console.log(`${verb} ${line(i)}${notes(i) ? `\n      ${notes(i).replace(/\n/g, '\n      ')}` : ''}`);
  // An item as written: "682", "#682" or "AP-682" (the board refuses a code that is not its project's).
  const which = () => {
    if (!args[0]) throw new Error(`Which item? node src/cli.mjs plan ${action} <n>`);
    if (Number.isNaN(parseItemRef(args[0]).n)) throw new Error(`"${args[0]}" is not an item: write its number, such as 682, #682 or ${Object.values(codes)[0] ?? 'AP'}-682.`);
    return args[0];
  };
  // Through the running Chiefmate, else here; on record as decided from the command line.
  const change = async body => (await apiOr('/api/planning', { ...body, via: 'cli' }, async () => ({ item: await planning.changePlan({ ...body, via: 'cli' }) }))).item;
  // The manager triages and the owner decides: a step of a run only proposes.
  const decided = ['proposed', 'triaged', 'approved', 'discarded'];
  if (process.env.CHIEFMATE_RUN && (['triage', 'approve', 'later', 'discard', 'restore', 'order', 'card-update'].includes(action)
    || (action === 'set' && option('--status') && decided.includes(planning.parseStatus(option('--status')))))) {
    throw new Error('A step of a run only proposes items: node src/cli.mjs plan propose <project> "<title>" --summary "..." --agent <member>.');
  }
  // Who decides, on every change: without the owner's key, the server takes a decision only from the manager.
  const by = process.env.CHIEFMATE_MANAGER ? 'manager' : option('--by');
  switch (action) {
    case 'identity':
    case 'show':
    case 'claim':
    case 'progress':
    case 'finish':
    case 'release': {
      const env = process.env;
      if (forAgent() || env.CHIEFMATE_STEP || env.CHIEFMATE_CONSULT || env.CHIEFMATE_MANAGER_TURN ||
          env.CHIEFMATE_BOX_TURN || env.CHIEFMATE_PR_TURN || env.CHIEFMATE_REVIEW_TURN) {
        throw new Error('Maintenance reservations require a local external terminal.');
      }
      if (action === 'identity') return console.log(sessionLabel(claimSession()));
      const id = which();
      if (args.length !== 1) throw new Error('Give one board item.');
      // Never fall back to disk, even on a lost reply. Confirm with the running server.
      const request = async data => (await api('/api/planning/claim', { id, ...data }, { timeout: 15_000 })).item;
      if (action === 'show') {
        const item = await request({ action });
        if (has('--json')) return console.log(JSON.stringify(item, null, 2));
        show('Item', item);
        for (const c of [...(item.claimHistory ?? []), ...(item.claim ? [item.claim] : [])]) {
          console.log(`  #${c.number} ${c.session} since ${formatDateTime(c.started)}`);
          for (const step of c.steps) console.log('    ' + [formatDateTime(step.at), step.stage, step.worktree, step.note].filter(Boolean).join(' · '));
          if (c.ended) console.log('    ' + [formatDateTime(c.ended), c.action, c.target, c.note, c.result].filter(Boolean).join(' · '));
        }
        return;
      }
      const session = claimSession();
      const fields = { action, ...session };
      if (action === 'claim') {
        const item = await request({ action: 'show' });
        fields.number = (item.claimHistory?.length ?? 0) + 1;
      } else {
        if (!/^[1-9]\d*$/.test(option('--claim'))) throw new Error('Give the confirmed reservation number with --claim <n>.');
        fields.number = Number(option('--claim'));
        fields.note = option('--note');
        if (action !== 'release') fields.pr = option('--pr');
        if (action === 'progress') Object.assign(fields, { worktree: option('--worktree'), stage: option('--stage') });
      }
      const item = await request(fields);
      if (action === 'claim' || action === 'progress') {
        if (item.claim?.session !== sessionLabel(session) || item.claim.number !== fields.number) throw new Error('Reservation unconfirmed.');
        console.log(`Reservation confirmed (--claim ${item.claim.number}). ${line(item)}`);
      } else console.log((action === 'finish' ? 'Done ' : 'Released ') + line(item));
      return;
    }
    case 'propose': {
      const [project, ...title] = args;
      // From a live session: the session's agent proposes it (its member's id, "lead" for a team lead), not the owner.
      const session = !process.env.CHIEFMATE_MANAGER && !process.env.CHIEFMATE_RUN && process.env.CHIEFMATE_SESSION
        ? (await import('./sessions.mjs')).readSession(process.env.CHIEFMATE_SESSION) : null;
      const item = await change({
        action: 'propose', project, title: title.join(' '), summary: option('--summary') ?? option('--description'), agent: option('--agent'),
        priority: option('--priority'), matter: option('--matter'), run: process.env.CHIEFMATE_RUN, step: process.env.CHIEFMATE_STEP, by: session ? session.member || 'session' : by,
      });
      show('Proposed', item);
      console.log('The manager triages it; the owner decides.');
      return;
    }
    case 'triage':
      show('Triaged', await change({ action: 'triage', id: which(), by, priority: option('--priority'), agent: option('--agent'), recommend: option('--recommend'), note: option('--note'), risk: option('--risk'), order: option('--order'), level: option('--level'), tool: option('--tool'), model: option('--model'), effort: option('--effort'), matter: option('--matter'), after: option('--after') }));
      return;
    case 'approve':
    case 'later':
      show(action === 'approve' ? 'Approved' : 'Later', await change({ action, id: which(), by, ...(action === 'approve' && has('--autopilot') ? { autopilot: true } : {}), ...(action === 'approve' ? { tool: option('--tool'), model: option('--model'), effort: option('--effort') } : {}) }));
      return;
    case 'discard': {
      const duplicate = option('--duplicate-of');
      const reason = [duplicate ? `Duplicate of #${duplicate.replace(/^#/, '')}` : '', option('--reason') ?? ''].filter(Boolean).join(': ');
      show('Discarded', await change({ action: 'discard', id: which(), reason, by }));
      return;
    }
    case 'restore':
      show('Restored', await change({ action: 'restore', id: which(), by }));
      return;
    case 'order': {
      const ids = args;
      if (!ids.length) throw new Error('Which items, in which order? node src/cli.mjs plan order <n> <n> ...');
      for (const i of await change({ action: 'reorder', ids, by })) show('Order', i);
      return;
    }
    case 'list': {
      const status = option('--status') && planning.parseStatus(option('--status'));
      const priority = option('--priority') && planning.parsePriority(option('--priority'));
      const project = option('--project');
      const items = planning.planItems().filter(i =>
        (has('--all') || status || (!i.archived && !planning.CLOSED.includes(i.status))) && (!i.archived || has('--all'))
        && (!status || i.status === status) && (!priority || i.priority === priority) && (!project || i.project === project));
      for (const i of items) console.log(line(i));
      if (!items.length) console.log('No items on the planning board for this filter. Add one: node src/cli.mjs plan add <project> "<title>"');
      return;
    }
    case 'add': {
      const [project, ...title] = args;
      show('Added', await change({ action: 'add', ...fields(), project, title: title.join(' '), by }));
      return;
    }
    case 'card-update': {
      const item = await change({ action, id: which(), by, note: option('--note'), reason: option('--reason') });
      console.log(`Recorded the update for ${taskRef(item, codes)} at ${item.card_update.at}.`);
      return;
    }
    case 'set': {
      if (!args[0]) throw new Error('Which item? node src/cli.mjs plan set <n> --status <s>');
      let item = await change({ action: 'set', id: args[0], ...fields(), by });
      if (has('--archive') || has('--restore')) item = await writeRecord({ action: has('--archive') ? 'archive-item' : 'unarchive-item', id: args[0] });
      show('Changed', item);
      return;
    }
    case 'done':
      if (!args[0]) throw new Error('Which item? node src/cli.mjs plan done <n>');
      show('Done', await change({ action: 'set', id: args[0], status: 'done', by }));
      return;
    case 'matter': {
      // plan matter "<name>" <n> [<n> ...]: these items in that matter ("" takes them out of theirs).
      const [name, ...ids] = args;
      if (name === undefined || !ids.length) throw new Error('Use: node src/cli.mjs plan matter "<name>" <n> [<n> ...]  ("" takes them out of their matter)');
      for (const i of await change({ action: 'matter', matter: name, ids, by })) show('Matter', i);
      return;
    }
    case 'matters': {
      if (args[0] === 'rename') {
        const [, project, from, to] = args;
        const items = await change({ action: 'rename-matter', project, from, to, by });
        console.log(`${items.length} item(s) of ${items[0].project} now in "${items[0].matter}".`);
        return;
      }
      // Each project's matters, the most open items first, and how many of its open items have none.
      const project = option('--project');
      const items = planning.planItems();
      const config = loadConfig();
      const ids = project ? [project] : [...new Set([...Object.keys(config.projects ?? {}), ...items.map(i => i.project)])];
      let shown = 0;
      for (const id of ids) {
        const own = items.filter(i => i.project === id && !i.archived);
        const matters = projectMatters(own, id);
        const loose = own.filter(i => !i.matter && !planning.CLOSED.includes(i.status)).length;
        if (!matters.length && !loose) continue;
        shown += 1;
        console.log(`${config.projects?.[id]?.name ?? id} (${id}, its tasks ${codes[id] ?? '#'}-<n>): ${matters.length} matter(s)${loose ? `, ${loose} open item(s) with no matter` : ''}`);
        for (const m of matters) console.log(`  ${m.name.padEnd(32)} ${m.open} open, ${m.total} in all`);
      }
      if (!shown) console.log(project ? `No items of ${project} on the board.` : 'No items on the board.');
      return;
    }
    default:
      throw missing(`plan ${action}`, 'Use: plan [list] | identity | show|claim|progress|release|finish <n> | add <project> "<title>" | set <n> [--status ...] | done <n> | propose <project> "<title>" | triage <n> | approve|later|discard|restore <n> | order <n> <n> ... | matter "<name>" <n> ... | matters [--project <id>] | matters rename <project> "<matter>" "<new name>"');
  }
}

/** "radar": the project radar (src/radar.mjs), fed by the manager and a weekly mission; the owner decides. */
async function radarCommand() {
  const radar = await import('./radar.mjs');
  const keys = ['title', 'summary', 'problem', 'audience', 'market', 'trend', 'revenue', 'advantage', 'risks', 'potential', 'effort', 'risk', 'source', 'competitor', 'series', 'status', 'reason', 'project', 'file', 'by'];
  const [action = 'list', ...args] = rest.filter((x, i) => !x.startsWith('--') && !keys.includes(rest[i - 1]?.slice(2)));
  const all = name => rest.flatMap((x, i) => (x === name && rest[i + 1] !== undefined ? [rest[i + 1]] : []));
  const fields = async () => {
    const file = option('--file');
    const given = file ? JSON.parse((await import('node:fs')).readFileSync(path.resolve(file), 'utf8')) : {};
    for (const k of ['title', 'summary', 'problem', 'audience', 'market', 'trend', 'revenue', 'advantage', 'risks', 'potential', 'effort', 'risk', 'series', 'status', 'project']) {
      if (option(`--${k}`) !== undefined) given[k] = option(`--${k}`);
    }
    if (all('--source').length) given.sources = all('--source');
    if (all('--competitor').length) given.competitors = all('--competitor');
    return given;
  };
  const which = () => {
    if (!args[0]) throw new Error(`Which idea? node src/cli.mjs radar ${action} <n>`);
    return Number(args[0].replace(/^#/, ''));
  };
  const line = i => `#${String(i.id).padEnd(3)} ${i.status.padEnd(9)} potential ${i.scores.potential} effort ${i.scores.effort} risk ${i.scores.risk}  ${i.title}: ${i.summary}${i.plan ? `  [planning #${i.plan}]` : ''}${i.project ? `  [project ${i.project}]` : ''}`;
  const show = (verb, i) => console.log(`${verb} ${line(i)}`);
  // Through the running Chiefmate, else here.
  const change = async body => (await apiOr('/api/radar', body, async () => ({ idea: radar.changeRadar(body) }))).idea;
  // The crew researches and adds; the owner decides (the manager on the owner's word).
  if (process.env.CHIEFMATE_RUN && (['choose', 'later', 'discard', 'restore'].includes(action)
    || (action === 'set' && option('--status') && ['chosen', 'discarded', 'project'].includes(radar.parseRadarStatus(option('--status')))))) {
    throw new Error('A step of a run only adds and updates radar ideas: the owner decides (radar add, radar set <n>).');
  }
  const by = process.env.CHIEFMATE_MANAGER ? 'manager' : process.env.CHIEFMATE_RUN ? 'crew' : option('--by');
  switch (action) {
    case 'list': {
      const status = option('--status') && radar.parseRadarStatus(option('--status'));
      const ideas = radar.radarIdeas().filter(i => (status ? i.status === status : has('--all') || i.status !== 'discarded'));
      for (const i of ideas) console.log(line(i));
      if (!ideas.length) console.log('No ideas on the radar for this filter. Add one: node src/cli.mjs radar add "<title>" --summary ... --source ...');
      return;
    }
    case 'show': {
      const i = radar.radarIdea(which());
      const f = i.fundamentals;
      const links = list => list.map(l => `${l.name}${l.url ? ` ${l.url}` : ''}`).join('; ');
      console.log([
        line(i),
        i.problem && `Problem: ${i.problem}`, i.audience && `Audience: ${i.audience}`, f.market && `Market: ${f.market}`,
        f.competitors.length && `Competitors: ${links(f.competitors)}`, f.trend && `Trend: ${f.trend}`,
        i.series.length && `Series: ${i.series.map(p => `${p.label}:${p.value}`).join(', ')}`, f.revenue && `Revenue: ${f.revenue}`,
        f.advantage && `Advantage: ${f.advantage}`, f.risks && `Risks: ${f.risks}`, `Sources: ${links(i.sources)}`,
        `Added ${formatDateTime(i.created)} by ${i.by}${i.discard_reason ? `. Discarded: ${i.discard_reason}` : ''}`,
      ].filter(Boolean).join('\n      '));
      return;
    }
    case 'add': {
      const given = await fields();
      if (args.length) given.title = args.join(' ');
      show('Added', await change({ action: 'add', ...given, by }));
      return;
    }
    case 'set':
      show('Changed', await change({ action: 'set', id: which(), ...(await fields()), ...(option('--reason') !== undefined ? { reason: option('--reason') } : {}), ...(by ? { by } : {}) }));
      return;
    case 'choose':
    case 'later':
    case 'discard':
    case 'restore': {
      const idea = await change({ action, id: which(), reason: option('--reason'), by: by ?? 'owner' });
      show({ choose: 'Chosen', later: 'In study', discard: 'Discarded', restore: 'Restored' }[action], idea);
      if (action === 'choose') console.log(`On the planning board as #${idea.plan}, for the manager to turn into a project.`);
      return;
    }
    default:
      throw missing(`radar ${action}`, 'Use: radar [list] | show <n> | add "<title>" --summary ... | set <n> ... | choose|later|discard|restore <n>');
  }
}

/** "session": opens, lists or ends the live sessions. */
async function sessionCommand() {
  const sessions = await import('./sessions.mjs');
  const [first, second] = rest.filter(x => !x.startsWith('--'));
  if (first === 'end') {
    if (!second) throw new Error('Which session? node src/cli.mjs session end <id>');
    const s = await apiOr('/api/session/end', { id: second }, () => sessions.endSession(second));
    console.log(`Session ${s.id} ended.`);
    return;
  }
  if (first === 'log') {
    // A session's history (data/sessions/<id>.jsonl): what the owner wrote, what the agent said and did. A session in a
    // window on Claude Code: the conversation Claude Code saved itself (src/terminal.mjs, readConversation).
    if (!second) throw new Error('Which session? node src/cli.mjs session log <id> [n]');
    const record = sessions.readSession(second);
    if (!record) throw new Error(`Session not found: ${second}`);
    const count = Number(rest.filter(x => !x.startsWith('--'))[2]) || 40;
    const { conversationOf, readConversation } = await import('./terminal.mjs');
    const saved = record.mode === 'app' ? null : conversationOf(record);
    const items = saved ? readConversation(saved, record.cwd).items.slice(-count) : sessions.sessionHistory(second, null, count).items;
    console.log(`${record.name} [${record.id}] (${record.tool}, ${record.mode === 'app' ? 'in the app' : 'in a window'}), ${record.status}, in ${record.cwd}`);
    if (saved) console.log(`Its conversation, as Claude Code saved it: ${saved}`);
    else if (record.mode !== 'app') console.log('A session in a window: its conversation stays in the tool itself, and none of it is saved where Chiefmate can read it.');
    const who = { owner: 'Owner', say: 'Agent', action: '  >', note: '  *', permission: '  !' };
    // A message written through the session by someone else (the manager's chat reply, session say): who, never "Owner".
    const label = e => (e.kind === 'owner' && e.by && e.by !== 'owner' ? (e.by === 'manager' ? 'Manager (reply)' : `${e.by[0].toUpperCase()}${e.by.slice(1)}`) : who[e.kind] ?? e.kind);
    for (const e of items) console.log(`${formatDateTime(e.at)} ${label(e)}${e.first ? ' (first message)' : ''}${e.failed ? ' (failed)' : ''}${e.kind === 'permission' ? ` [${e.status}]` : ''}: ${e.first ? `${e.text.length} characters, in data/sessions/${record.id}.md` : e.text}`);
    if (!items.length) console.log('No history yet.');
    const summary = record.terminal?.summary;
    if (summary) console.log(`\nSummary for the manager:\nDone: ${summary.done}${summary.decided ? `\nDecided: ${summary.decided}` : ''}${summary.open ? `\nLeft open: ${summary.open}` : ''}`);
    return;
  }
  if (first === 'say') {
    // The manager writes to the owner's sessions only when the owner asks it to, and the message says so.
    const manager = !!process.env.CHIEFMATE_MANAGER;
    if (manager && !has('--owner-asked')) throw new Error("The manager writes to the owner's live sessions only when the owner asks: add --owner-asked only then.");
    const text = rest.filter(x => !x.startsWith('--')).slice(2).join(' ');
    if (!second || !text.trim()) throw new Error('Use: node src/cli.mjs session say <id> "<message>"');
    const m = await api('/api/session/say', { id: second, text, by: manager ? 'manager' : 'owner' });
    // A "Work now" conversation quiet for a day started again clean with the message, in a new session.
    if (m.session) console.log(`That conversation had been quiet for over a day: it ended with its summary, and the message opened a new one [${m.session.id}]. Follow it with: node src/cli.mjs session log ${m.session.id}`);
    else if (m.usageWait) console.log(`Queued. Waiting for Codex usage. Next attempt by ${time(m.usageWait.until)}.`);
    else console.log(m.midTurn ? `Queued (${m.position} waiting): it reaches the agent at its next safe point, in the turn going on.` : m.queued ? `Queued (${m.position} waiting): it goes when the agent finishes its turn.` : `Sent. Follow it with: node src/cli.mjs session log ${second}`);
    return;
  }
  if (!first) {
    // Through the running Chiefmate, which knows the processes (alive, memory); else from the records alone.
    const { profiles, open } = (await apiOr('/api/state', null, () => ({ sessions: sessions.sessionsState(loadConfig()) }))).sessions;
    for (const p of profiles) console.log(`Profile ${p.id}: ${p.name} (${p.tool}, ${p.project ? `project ${p.project}` : p.folder ? `library folder ${p.folder}` : 'its own folder'})${p.blocks.length ? `, blocks: ${p.blocks.join(', ')}` : ''}`);
    if (!profiles.length) console.log('No session profiles. Add them under "sessions" in config/chiefmate.json (see the README).');
    for (const x of open) console.log(`Open: ${x.name} [${x.id}] (${x.tool}, ${x.mode === 'app' ? 'in the app' : 'in a window'}), ${x.phase ?? x.status}${x.ram ? `, ${machineBytes(x.ram)}` : ''}, since ${formatDateTime(x.started)}`);
    return;
  }
  if (has('--dry-run')) {
    const config = loadConfig();
    const { profile, folder, prompt } = sessions.planSession(config, first);
    let command;
    try {
      const tool = sessions.toolCommand(profile.tool);
      command = [tool.command, ...tool.prefix].join(' ');
    } catch (error) {
      command = `(not found: ${error.message})`;
    }
    const window = has('--window');
    const args = window ? sessions.sessionArgs({ ...profile, cwd: folder.dir }, config, prompt.blocksGiven ? '<first message>' : null, undefined, { system: '(its instructions)' })
      : profile.tool === 'codex' ? sessions.codexArgs({ ...profile, ...sessions.newCodexSession(profile, folder), cwd: folder.dir }, [], '(its instructions)', { guardFile: '(its guard)', writable: sessions.codexWritable(config, { ...profile, cwd: folder.dir }), ...sessions.codexTurnLevels(config, profile) })
      : ['-p', '--output-format', 'stream-json', '--session-id', '<new>', '--setting-sources', 'project,local', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers: sessions.sessionMcp(config, profile).servers }), '--settings', "(Chiefmate's own)", '--allowedTools', '(reading, editing, terminal)', ...sessions.sessionMcp(config, profile).tools, '--append-system-prompt-file', '(its instructions)', '--disallowedTools', ...sessions.ASK_FIRST, ...sessions.LIVE_REFUSED];
    console.log(window ? 'In a window of its own.' : 'In the app: each message is one turn of the tool, resuming the same session; the message goes through standard input.');
    console.log(`Folder: ${folder.dir}${folder.copy ? " (Chiefmate's read-only copy of the library)" : ''}`);
    const mcp = sessions.sessionMcp(config, profile);
    if (profile.tool === 'claude') console.log(`External tools (MCP): ${mcp.names.join(', ') || '(none)'}${mcp.unknown.length ? ` (released but missing from "mcp_servers": ${mcp.unknown.join(', ')})` : ''}`);
    console.log(`Command: ${command} ${args.map(a => (/[\s"{}]/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    if (prompt.missing.length) console.log(`Not found in the prompt builder: ${prompt.missing.join(', ')}`);
    if (prompt.unresolved?.length) console.log(`Variables left unfilled (no value in the prompt builder): ${prompt.unresolved.map(v => `{${v}}`).join(', ')}`);
    const text = profile.charge ? prompt.text : sessions.withManager(prompt.text, config, '<session id>');
    console.log(prompt.blocksGiven ? `\nFirst message (${text.length} characters):\n\n${text}` : `\nNo first message: the profile has no "instructions" nor "prompt_blocks". The manager's line goes with your first message:\n\n${sessions.managerPointer(config, '<session id>')}`);
    if (!profile.charge) console.log(`\nIts instructions, added to the tool's own on every turn:\n\n${sessions.managerSystem(config, { id: '<session id>', project: profile.project, work: profile.work, member: profile.member })}`);
    return;
  }
  const window = has('--window');
  // In the app, the turns run inside Chiefmate: it must be running.
  const s = window ? await apiOr('/api/session', { profile: first, origin: 'cli', window }, () => sessions.openSession(first, { origin: 'cli', window }))
    : await api('/api/session', { profile: first, origin: 'cli' });
  if (s.status === 'login') console.log(`Codex is not signed in: run "codex login" in a terminal. The session ${s.id} opens by itself once you are signed in (with Chiefmate running).`);
  else if (s.existing) console.log(`This profile already has a session open in the app: ${s.id}. Write to it with: node src/cli.mjs session say ${s.id} "<message>"`);
  else if (s.mode === 'app') console.log(`Session ${s.id} opened in the app, in ${s.cwd}. Follow it in the app, or with: node src/cli.mjs session log ${s.id}`);
  else console.log(`Session ${s.id} opened (${s.window === 'terminal' ? 'Windows Terminal' : 'PowerShell'}), in ${s.cwd}. First message: data/sessions/${s.id}.md`);
  if (s.missing?.length) console.log(`Not found in the prompt builder: ${s.missing.join(', ')}`);
}

/**
 * "terminal": the owner's free Claude Code in a window of its own (src/terminal.mjs), on a project or on Chiefmate
 * itself. Through the running Chiefmate, which pauses the crew's runs going on in the project; when it is stopped or
 * doesn't answer within seconds (stuck: the desktop shortcut is the way in then), opened from here. Never inside a step,
 * the manager's answer or a live session.
 */
async function terminalCommand() {
  if (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_MANAGER || process.env.CHIEFMATE_SESSION) {
    throw new Error("The free terminal is the owner's only: the project page's button, the desktop shortcut or a command they run in their own terminal.");
  }
  const { openTerminal } = await import('./terminal.mjs');
  const [project = null] = words();
  const shortcut = option('--from') === 'shortcut';
  const dryRun = has('--dry-run');
  let r;
  try {
    try {
      r = await api('/api/terminal', { project, dryRun, origin: shortcut ? 'shortcut' : 'cli' }, { timeout: 8000 });
    } catch (error) {
      const down = error.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(error.message);
      const stuck = error.name === 'TimeoutError';
      if (!down && !stuck) throw error;
      // A Chiefmate slow to answer may still open it: a moment later, the one it opened is given, never a second window.
      if (stuck) await sleep(3000);
      r = await openTerminal(project, { by: shortcut ? 'shortcut' : 'terminal', dryRun });
    }
  } catch (error) {
    // The shortcut runs with no window: the owner hears of a failure through Windows.
    if (shortcut) notify(t('Chiefmate terminal'), t('The free terminal did not open: {error}', { error: error.message }), 'chiefmate:operations', { urgent: true });
    throw error;
  }
  if (r.dryRun) {
    console.log(`Folder: ${r.cwd}${r.crew.length ? `\nThe crew's runs it would pause: ${r.crew.map(c => `${c.title} [${c.run}]`).join(', ')}` : ''}`);
    console.log(`Claude Code's options: ${r.args.map(a => (/[\s"{}]/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    console.log(`\nFirst message (${r.prompt.length} characters):\n\n${r.prompt}`);
    return;
  }
  if (r.existing) console.log(`Your free terminal is already open: ${r.name} [${r.id}], since ${formatDateTime(r.started ?? r.created)}. Look for its window.`);
  else console.log(`Free terminal opened (${r.window === 'terminal' ? 'Windows Terminal' : 'PowerShell'}): ${r.name} [${r.id}], in ${r.cwd}. First message: data/sessions/${r.id}.md\nThe first time in a folder, Claude Code asks whether you trust it: choose "Yes, I trust this folder".`);
  if (r.terminal?.held?.length) console.log(`The crew's runs paused while it is open: ${r.terminal.held.join(', ')}.`);
}

/** The power mode, in one line. */
function powerLine(p) {
  if (p.mode === 'standby') return `Standby since ${formatDateTime(p.since)}: nothing new starts. Back on with: node src/cli.mjs power on --yes`;
  if (p.mode !== 'stopping') return 'On.';
  const what = p.target === 'reboot' ? `Restarting the computer (${p.by === 'energy' ? 'by energy saving' : `asked by ${p.by === 'manager' ? 'the manager' : 'the owner'}`}: ${p.reason})`
    : p.target === 'shutdown' ? 'Shutting the computer down' : 'Stopping Chiefmate';
  const waiting = (p.waitingFor ?? []).map(w => `${w.title ?? w.run}${w.doing ? ` (${w.doing})` : ''}`);
  const stage = p.stage === 'pausing' ? `pausing the work going on at a safe point${waiting.length ? `; waiting for: ${waiting.join('; ')}` : ''}`
    : p.stage === 'manager' ? "ending the manager's answer"
      : p.stage === 'countdown' ? `the computer ${p.target === 'reboot' ? 'restarts' : 'shuts down'} at ${formatDateTime(p.countdownUntil)}`
        : 'closing';
  return `${what}: ${stage}.${p.stage !== 'closing' ? ' To cancel: node src/cli.mjs power cancel' : ''}`;
}

/** "effort": each agent's effort, its changes and their history (src/effort.mjs). A step only reads it. */
async function effortCommand() {
  const { effortChangeLine, effortHistory, effortSource, parseEffort, setEffort } = await import('./effort.mjs');
  const { loadAgents, projectCrew } = await import('./config.mjs');
  const project = option('--project') ?? null;
  const [who, level] = words();
  const config = loadConfig();
  if (who === 'history') {
    const list = effortHistory(project ? { project } : {}).slice(-30);
    console.log(list.length ? list.map(effortChangeLine).join('\n') : 'No effort change recorded.');
    return;
  }
  if (project && !config.projects?.[project]) throw new Error(`Unknown project: ${project}`);
  if (level !== undefined) {
    if (!parseEffort(level)) throw new Error('Use: node src/cli.mjs effort <agent> low|medium|high|xhigh|max|default [--project <id>] [--chat]');
    if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) throw new Error("A step doesn't change the crew's effort: propose it for the planning board.");
    const by = process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner';
    const e = setEffort({ member: who, level, project, chat: has('--chat'), by, config });
    console.log(e.changed ? `${effortChangeLine(e)}. Counts from the next step.` : `No change: ${who} is already at ${e.to ?? 'default'}.`);
    return;
  }
  const { explicitAgent } = await import('./config.mjs');
  const roles = loadAgents(config);
  // Without --project: the agents' files and the agents of the settings (agents.<id>), each with its own level.
  const team = project ? projectCrew(config, project, roles, { inactive: true })
    : { ...roles, ...Object.fromEntries(Object.keys(config.agents ?? {}).map(id => [id, explicitAgent(config, id, roles)]).filter(([, a]) => a)) };
  const members = Object.values(team).filter(a => !who || a.id === who);
  if (!members.length) throw new Error(`Unknown agent: ${who}`);
  const from = { project: `this project (projects.${project}.effort)`, member: "this project's crew setting", installation: 'this installation (crew)', agent: 'the agent file', none: "Claude Code's default for the model" };
  for (const a of members) {
    const chat = a.id === 'manager' ? `; conversation ${a.chat_effort ?? a.effort ?? 'default'}` : '';
    console.log(`${a.id.padEnd(12)} ${String(a.name ?? '').padEnd(16)} ${String(a.model ?? config.default_model ?? '').padEnd(18)} effort ${String(a.effort ?? 'default').padEnd(7)} from ${from[effortSource(config, project, a)]}${chat}`);
  }
}

/**
 * "agents": the agents as entities (src/agents.mjs, docs/crew.md). Anyone reads them; the manager adjusts one; hiring
 * and deactivating are the owner's; a step only reads.
 */
async function agentsCommand() {
  const agents = await import('./agents.mjs');
  const own = new Set([...VALUED, '--base', '--name', '--specialty', '--instructions', '--model', '--effort', '--max-minutes', '--projects', '--remove']);
  const [first, key] = rest.filter((x, i) => !x.startsWith('--') && !own.has(rest[i - 1]));
  const action = first ?? 'list';
  const config = loadConfig();
  const project = option('--project') ?? null;
  const percent = s => (s.count ? `${Math.round((s.clean / s.count) * 100)}%` : '-');
  const minutes = ms => (ms ? `${Math.round(ms / 60000)} min` : '-');
  const recordLine = s => (s.count
    ? `${s.count} task(s), ${s.clean} approved with no correction, ${s.corrected} corrected by the review${s.unclear ? ` (${s.unclear} of them unclear: an older review that doesn't tell an error from a retouch)` : ''}, ${s.failed} failed, mean ${minutes(s.meanMs)}, last ${formatDateTime(s.last)}`
    : 'no task recorded yet');
  const view = () => agents.agentsView({ config });
  const find = list => {
    const a = list.find(x => x.key === key) ?? list.find(x => x.key === agents.findAgent(config, key, project)?.key);
    if (!a) throw new Error(`Unknown agent: ${key ?? ''}. See node src/cli.mjs agents.`);
    return a;
  };
  const describe = a => [
    `${a.key.padEnd(20)} ${a.name} · ${a.kind === 'role' ? 'base agent' : `based on ${a.base}`} · ${a.status} · ${a.projects.join(', ') || 'no project'} · ${a.tool === 'claude' ? '' : `${a.tool} `}${a.model ?? 'default model'}, effort ${a.effort ?? 'default'}`,
    ...(a.specialty ? [`  ${a.specialty}`] : []),
    `  record: ${recordLine(a.record.all)}${a.record.defects ? `; ${a.record.defects} defect(s) of Chiefmate reported` : ''}`,
  ];
  if (action === 'list' || action === 'show') {
    const v = view();
    if (action === 'list') {
      const list = v.list.filter(a => !project || a.projects.includes(project));
      if (has('--json')) return console.log(JSON.stringify(list, null, 2));
      console.log(list.flatMap(describe).join('\n') || 'No agent.');
      return;
    }
    const a = find(v.list);
    if (has('--json')) return console.log(JSON.stringify(a, null, 2));
    console.log(describe(a).join('\n'));
    console.log(`  kind: ${a.kind} (settings in ${a.source})${a.hired_at ? `, hired ${a.hired_at}` : ''}${a.maxMinutes ? `, ${a.maxMinutes} min per step` : ''}`);
    for (const [p, s] of Object.entries(a.record.byProject)) console.log(`  in ${p}: ${recordLine(s)}`);
    for (const x of a.record.byLevels ?? []) console.log(`  on ${x.model ?? 'default'} · ${x.effort ?? 'default'}: ${x.count} task(s), ${percent(x)} approved with no correction, mean ${minutes(x.meanMs)}, mean ${x.meanTokens ? `${Math.round(x.meanTokens / 1000)}k` : '-'} tokens`);
    for (const x of a.record.latest) console.log(`  - ${formatDateTime(x.at)} ${x.project}: ${x.task} (${x.status}${x.corrected ? `, corrected${x.note ? `: ${x.note}` : ''}` : ''}) [${x.run}]`);
    for (const [p, m] of Object.entries(a.memory)) console.log(`  memory in ${p}: ${m ? `${m.lines} line(s) of pitfalls, ${m.fronts} front(s) of work, updated ${formatDateTime(m.updated)}` : 'none yet'}`);
    for (const e of agents.agentHistory({ agent: a.key }).slice(-5)) console.log(`  ${formatDateTime(e.at)} ${e.by}: ${e.action} ${Object.entries(e.changes ?? {}).map(([f, c]) => `${f} ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`).join(', ')}`);
    return;
  }
  if (action === 'memory') {
    const a = agents.findAgent(config, key);
    if (!a || !project) throw new Error('Use: node src/cli.mjs agents memory <key> --project <id>');
    const m = agents.agentMemoryText(config, a.key, project);
    const drawers = [['Its craft, in every project', m.craft], [`Its pitfalls in ${project}`, m.text], [`Its fronts of work in ${project}`, m.now]].filter(([, text]) => text);
    console.log(drawers.map(([title, text]) => `## ${title}\n${text}`).join('\n\n') || `${a.name} has no memory in ${project} yet.`);
    return;
  }
  // The lessons Chiefmate keeps for an agent in a project (src/agents.mjs): anyone reads them; only the manager or the
  // owner adds or removes one. A step learns from the review and the owner by itself; a live session's agent keeps its
  // own memory.
  if (action === 'lessons' || action === 'lesson') {
    const positional = rest.filter((x, i) => !x.startsWith('--') && !own.has(rest[i - 1]));
    const runId = option('--run');
    if (runId && (!/^[\w.-]+$/.test(runId) || runId.includes('..'))) throw new Error('Invalid run id.');
    const fromRun = runId ? readRun(runId) : null;
    if (runId && !fromRun) throw new Error(`Unknown run: ${runId}`);
    const where = project ?? fromRun?.project ?? null;
    if (action === 'lesson' && (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER) {
      throw new Error('Only the manager or the owner records a lesson: a step learns from its review by itself, and a live session keeps its own memory.');
    }
    if (action === 'lesson' && runId) {
      // Every crew member of the run, in its project: the owner's words on the whole work.
      const text = positional.slice(1).join(' ').trim();
      if (!text) throw new Error('Use: node src/cli.mjs agents lesson --run <id> "<the lesson>"');
      const keys = await writeRecord({ action: 'run-lesson', run: runId, text });
      console.log(keys.length ? `Lesson recorded in ${fromRun.project} for ${keys.join(', ')}.` : 'Nothing recorded: the run has no crew member, the lesson is already there, or the crew\'s memory is off.');
      return;
    }
    const a = agents.findAgent(config, key, where);
    if (!a || !where || !config.projects?.[where]) throw new Error('Use: node src/cli.mjs agents lessons <key> --project <id> [--remove <n>] | agents lesson <key> --project <id> "<the lesson>" | agents lesson --run <id> "<the lesson>"');
    if (action === 'lessons') {
      if (option('--remove')) {
        if ((process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER) throw new Error('Only the manager or the owner removes a lesson.');
        const gone = await writeRecord({ action: 'remove-lesson', project: where, key: a.key, id: option('--remove') });
        if (!gone) throw new Error(`${a.name} has no lesson #${option('--remove')} in ${where}.`);
        console.log(`Removed: ${gone}`);
        return;
      }
      const lines = agents.readAgentLessons(a.key, where).split('\n').filter(Boolean);
      console.log(lines.map((l, i) => `${String(i + 1).padStart(2)}. ${l.replace(/^- /, '')}`).join('\n') || `${a.name} has no lesson in ${where} yet.`);
      return;
    }
    const text = positional.slice(2).join(' ').trim();
    if (!text) throw new Error('Use: node src/cli.mjs agents lesson <key> --project <id> "<the lesson>"');
    const done = await writeRecord({ action: 'add-lesson', project: where, key: a.key, text });
    console.log(done.added ? `Lesson recorded for ${a.name} in ${where} (${done.chars} characters).` : 'That lesson is already there.');
    return;
  }
  if (action === 'history') {
    const list = agents.agentHistory(key ? { agent: agents.findAgent(config, key, project)?.key ?? key } : {}).slice(-30);
    console.log(list.map(e => `${formatDateTime(e.at)} ${e.by}: ${e.agent} ${e.action} ${Object.entries(e.changes ?? {}).map(([f, c]) => `${f} ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`).join(', ')}`).join('\n') || 'No change recorded.');
    return;
  }
  if (!['add', 'set', 'deactivate', 'activate'].includes(action)) throw missing(`agents ${action}`, 'Use: agents [list] | show <key> | memory <key> --project <id> | lessons <key> --project <id> [--remove <n>] | lesson <key> --project <id> "<lesson>" | lesson --run <id> "<lesson>" | history [<key>] | add <id> | set <key> | deactivate|activate <key>');
  if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) throw new Error('A step only reads the agents: propose a change for the planning board.');
  if (!key) throw new Error(`Use: node src/cli.mjs agents ${action} <key>`);
  // Only the owner's terminal is the owner: a live session adjusts at most, as the manager does.
  const by = process.env.CHIEFMATE_MANAGER ? 'manager' : process.env.CHIEFMATE_SESSION ? 'session' : 'owner';
  const fields = Object.fromEntries([
    ['name', '--name'], ['base', '--base'], ['specialty', '--specialty'], ['instructions', '--instructions'], ['model', '--model'], ['effort', '--effort'],
    ['tool', '--tool'], ['max_minutes', '--max-minutes'], ['projects', '--projects'],
  ].map(([f, flag]) => [f, option(flag)]).filter(([, v]) => v !== undefined));
  // When hiring, --project lists its projects too; elsewhere it names the project of a member of a project's own crew.
  if (action === 'add' && project && fields.projects === undefined) fields.projects = project;
  const body = { action, key, project: action === 'add' ? null : project, fields, by, reason: option('--reason'), origin: 'cli' };
  const r = await apiOr('/api/agents', body, () => agents.changeAgent(body, { config }));
  const changed = Object.entries(r.changes ?? {});
  console.log(changed.length
    ? `${action === 'add' ? 'Hired' : 'Changed'} ${r.agent}: ${changed.map(([f, c]) => `${f} ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`).join('; ')}.${'effort' in r.changes ? ' The effort counts from the next step.' : ''}`
    : `No change: ${r.agent} already is so.`);
}

/**
 * "instructions": the history of the changes to the agents' instructions (src/instructions.mjs), newest first; "show
 * <id>" its changed lines; "note <id>" says why, or where it came from, after it was recorded. Listing looks for the
 * changes made outside the app first. A step sees only its own project's entries and notes none; the manager's own
 * final review of a run (src/leads.mjs, managerReview) also sees the whole crew's (--global), looks for its hand edits
 * first and says why it made them (src/instructions.mjs, reviewMayNote), as the manager, linked to its run.
 */
async function instructionsCommand() {
  if (process.env.CHIEFMATE_REVIEW_TURN) {
    if (!rest.length) {
      const changes = await codexReviewRecord({ action: 'instructions' });
      return console.log(changes.map(e => e.id + '  ' + e.summary).join('\n') || 'No changes for this review.');
    }
    if (rest.length !== 4 || rest[0] !== 'note' || rest[2] !== '--reason') throw new Error('Use: instructions [note <id> --reason "<why>"]');
    const id = await codexReviewRecord({ action: 'note-instruction', id: rest[1], reason: rest[3] });
    return console.log('Recorded the reason for ' + id + '.');
  }
  const ins = await import('./instructions.mjs');
  const { tick } = await import('./instructionsgit.mjs');
  const [action, id] = words();
  const step = process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER;
  const review = step ? (await import('./leads.mjs')).managerReview(readRun) : null;
  if (action === 'note') {
    if ((step && !review) || (process.env.CHIEFMATE_SESSION && !process.env.CHIEFMATE_MANAGER)) throw new Error('Only the owner or the manager says why an instruction changed: tell the manager.');
    if (!id) throw new Error('Use: node src/cli.mjs instructions note <id> --reason "<why>" [--run <id>] [--pr <n>] [--plan <n>] [--audit "<library>/<document>#<proposal>"]');
    if (review) {
      await tick({ watch: { managerNow: true } });
      if (!ins.reviewMayNote(ins.readEntries().find(e => e.id === id), review)) throw new Error(`Your review says why only for a change made since it started, of ${review.project} or of the whole crew: "instructions" lists them. Say any other in your verdict.`);
    }
    const body = { id, reason: option('--reason'), run: option('--run') ?? review?.id, pr: option('--pr'), plan: option('--plan'), audit: option('--audit'), by: process.env.CHIEFMATE_MANAGER || review ? 'manager' : 'owner' };
    const e = await apiOr('/api/instructions/note', body, () => ins.noteInstruction(id, body));
    console.log(ins.entryText(e, { date: formatDateTime }));
    return;
  }
  if (action && action !== 'show') throw new Error('Use: node src/cli.mjs instructions [--project <id>] [--agent <key>] [--global] [--limit n] | show <id> | note <id> --reason "<why>"');
  if (action === 'show' && !id) throw new Error('Use: node src/cli.mjs instructions show <id>');
  let project = option('--project') ?? null;
  if (step) project = readRun(process.env.CHIEFMATE_RUN)?.project ?? '-';
  if (!step || review) await tick({ watch: { managerNow: !!process.env.CHIEFMATE_MANAGER || !!review } });
  if (project && !step && !Object.hasOwn(loadConfig().projects ?? {}, project)) throw new Error('Project not found.');
  const view = ins.instructionsView(action === 'show' ? { id } : { project, agent: option('--agent') ?? null, global: (!step || !!review) && has('--global'), limit: option('--limit') ?? 20 });
  const shown = action === 'show' && step ? view.entries.filter(e => e.scope?.project === project || (review && !e.scope?.project)) : view.entries;
  if (has('--json')) return console.log(JSON.stringify({ ...view, entries: shown }, null, 2));
  if (action === 'show' && !shown.length) throw new Error(`Not an entry of the instructions' history: ${id}`);
  if (!shown.length) return console.log('No change to the instructions recorded yet.');
  if (action !== 'show') console.log(`${view.total} ${view.total === 1 ? 'change' : 'changes'}${view.new ? `, ${view.new} new for the owner` : ''}${view.total > shown.length ? `; the latest ${shown.length}` : ''}.`);
  console.log(shown.map(e => ins.entryText(e, { full: action === 'show', date: formatDateTime })).join('\n'));
}

/**
 * "audience": each project's audience numbers from the local history (src/audience.mjs), read only: no project is
 * fetched but by "refresh". With no word, every project with an audience setting (7 and 14 days, trend, share, newsletter,
 * last fetch and status); "show <project>", its daily series and top sections, entries and sources; "refresh
 * [<project>]", fetches now (through the server when it runs); "export", the per-day rows of every project as text, CSV or
 * JSON. --json prints the aggregates the portfolio routine reads (the same shape as data/audience/summary.json).
 */
async function audienceCommand() {
  const au = await import('./audience.mjs');
  const [action, name] = words();
  const config = loadConfig();
  const configured = Object.keys(config.projects ?? {}).filter(id => au.audienceSetting(config.projects[id]).error !== 'not_set');
  const days = option('--days') === undefined ? null : Number(option('--days'));
  if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= 3650)) throw new Error('--days takes a whole number of days, from 1 to 3650.');
  if (action && !['show', 'refresh', 'export'].includes(action)) throw new Error('Use: node src/cli.mjs audience | show <project> [--days n] | refresh [<project>] | export [--json|--csv] [--days n] [--project <id>]');
  const known = id => {
    if (!Object.hasOwn(config.projects ?? {}, id)) throw new Error(t('Project not found.'));
    if (!configured.includes(id)) throw new Error(t('This project has no audience setting.'));
    return id;
  };
  const pad = (rows, right = []) => {
    const width = rows[0].map((_, i) => Math.max(...rows.map(r => String(r[i]).length)));
    return rows.map(r => r.map((c, i) => (right.includes(i) ? String(c).padStart(width[i]) : String(c).padEnd(width[i]))).join('  ').trimEnd()).join('\n');
  };
  const n = v => (v == null ? '-' : v);
  const trendText = ({ change, direction }) => (change == null ? (direction ?? 'n/a') : `${direction} ${change >= 0 ? '+' : ''}${Math.round(change * 100)}%`);
  const when = at => (at ? `${String(at).slice(0, 16).replace('T', ' ')}Z` : 'never'); // UTC, the same as the files
  const statusText = s => (s.status.ok ? 'ok' : `failed: ${s.status.error ? au.audienceMessage(s.status.error) : 'not fetched yet'}`);

  if (action === 'refresh') {
    const targets = name ? [known(name)] : configured;
    if (!targets.length) return console.log('No project has an audience setting.');
    for (const id of targets) {
      try {
        // through the server when it runs (one fetch, one history), else here
        const view = await apiOr('/api/audience/refresh', { project: id }, async () => {
          const done = await au.refreshNow(id, { config });
          if (done.code) throw new Error(done.error);
          return au.audienceView({ config, project: id }).projects[0];
        });
        console.log(`${id}: ${view.status.ok ? 'refreshed' : `failed: ${view.status.message ?? 'the fetch failed'}`}`);
        if (!view.status.ok) process.exitCode = 1;
      } catch (error) {
        console.log(`${id}: ${error.message}`);
        process.exitCode = 1;
      }
    }
    return;
  }

  if (action === 'export') {
    const rows = au.exportRows({ config, project: option('--project') ? known(option('--project')) : null, days });
    if (has('--json')) return console.log(JSON.stringify({ format: 1, days, rows }, null, 2));
    if (has('--csv')) return console.log(['project,date,visits,pages', ...rows.map(r => `${r.project},${r.date},${r.visits ?? ''},${r.pages ?? ''}`)].join('\n'));
    return console.log(rows.length ? pad([['project', 'date', 'visits', 'pages'], ...rows.map(r => [r.project, r.date, n(r.visits), n(r.pages)])], [2, 3]) : 'No audience history yet.');
  }

  const summary = au.audienceSummary({ config });
  if (action === 'show') {
    if (!name) throw new Error('Use: node src/cli.mjs audience show <project> [--days n] [--json]');
    const id = known(name);
    const mine = summary.projects.find(p => p.id === id);
    const view = au.projectAudience(id, config.projects[id]);
    const top = rows => (rows ?? []).slice(0, 10);
    const b = view.breakdowns;
    if (has('--json')) {
      return console.log(JSON.stringify({
        project: mine,
        series: view.series.slice(-(days ?? 28)),
        breakdowns: b && { sections: mine.sections, entries: top(b.entries), sources: top(b.sources?.list), countries: top(b.countries?.list), exits: top(b.exits?.list) },
      }, null, 2));
    }
    const share = summary.comparison.projects.find(p => p.id === id);
    console.log(`${mine.name} [${id}]`);
    console.log(`Last fetch: ${when(mine.status.at)}, ${statusText(mine)}${mine.status.ok ? '' : `; last good one ${when(mine.status.okAt)}`}`);
    if (!mine.asOf) return console.log('No audience history yet.');
    console.log(`Data up to ${mine.asOf}${mine.coverage.since ? `, since ${mine.coverage.since}` : ''}, ${mine.coverage.days} days${mine.coverage.missing ? `, ${mine.coverage.missing} missing` : ''}; the last day may be partial.`);
    console.log(`7 days: ${n(mine.visits.last7)} visits, ${n(mine.pages.last7)} pages; the 7 before: ${n(mine.visits.previous7)} visits; trend ${trendText(mine.trend)}${share?.share != null ? `; ${Math.round(share.share * 100)}% of the visits of all projects (visits rank ${share.visitsRank}${share.trendRank ? `, trend rank ${share.trendRank}` : ''})` : ''}`);
    console.log(`14 days: ${n(mine.visits.last14)} visits; 28 days: ${n(mine.visits.last28)} visits; weeks: ${mine.weeks.map(w => n(w.visits)).join(' > ')}`);
    if (mine.newsletter) console.log(`Newsletter: ${n(mine.newsletter.confirmed)} confirmed, ${n(mine.newsletter.waiting)} waiting, ${n(mine.newsletter.new7)} new in 7 days`);
    const series = view.series.slice(-(days ?? 28));
    console.log(`\nDaily series (the last ${series.length} days):\n${pad([['date', 'visits', 'pages'], ...series.map(d => [d.date, n(d.visits), n(d.pages)])], [1, 2])}`);
    if (mine.sections.length) console.log(`\nSections (pages in 7 days, against the 7 before):\n${pad(mine.sections.map(s => [s.id, n(s.pages7), n(s.previous7), trendText(s)]), [1, 2])}`);
    const entries = top(b?.entries);
    if (entries.length) console.log(`\nEntry pages (7 days):\n${pad(entries.map(e => [e.path, n(e.entries), `entries, ${n(e.pages)} pages`]), [1])}`);
    const sources = top(b?.sources?.list);
    if (sources.length) console.log(`\nSources (visits):\n${pad(sources.map(s => [s.source, n(s.visits)]), [1])}`);
    return;
  }

  if (has('--json')) return console.log(JSON.stringify(summary, null, 2));
  if (!summary.projects.length) return console.log('No project has an audience setting (see "Audience" in the README).');
  const share = id => summary.comparison.projects.find(p => p.id === id)?.share;
  console.log(pad([
    ['project', '7 days', '14 days', 'trend', 'share', 'newsletter', 'last fetch', 'status'],
    ...summary.projects.map(p => [
      p.id, n(p.visits.last7), n(p.visits.last14), trendText(p.trend), share(p.id) == null ? '-' : `${Math.round(share(p.id) * 100)}%`,
      p.newsletter ? `${n(p.newsletter.confirmed)} +${n(p.newsletter.waiting)} waiting (+${n(p.newsletter.new7)} in 7 days)` : '-', when(p.status.at), statusText(p),
    ]),
  ], [1, 2]));
}

/**
 * "focus", "project-pause" and "project-resume": the owner's focus (src/steer.mjs), for the manager at the owner's
 * request and for a terminal. Refused inside a step.
 */
async function steerCommand(which) {
  if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) throw new Error("A step doesn't change the owner's focus: ask the owner with needs-you.");
  const args = words();
  const body = { by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'cli', running: has('--pause-running') ? 'pause' : 'finish' };
  if (which === 'focus') {
    const first = args[0] ?? 'status';
    if (first === 'status') return console.log((await api('/api/state')).steer?.line ?? 'No restriction');
    if (first === 'off') body.action = 'free';
    else if (first === 'pause-all') body.action = 'pause-all';
    else Object.assign(body, { action: 'focus', projects: args });
  } else {
    if (args.length !== 1) throw new Error(`Use: node src/cli.mjs ${which} <project> [--for 2h | --until 08:00]${which === 'project-pause' ? ' [--pause-running]' : ''}`);
    Object.assign(body, { action: 'project', project: args[0], to: which === 'project-pause' ? 'paused' : 'active' });
  }
  const { parseFor } = await import('./steer.mjs');
  if (option('--for') !== undefined) {
    const ms = parseFor(option('--for'));
    if (!ms) throw new Error('--for takes a length such as 2h, 90m or 1h30m.');
    body.until = new Date(Date.now() + ms).toISOString();
  } else if (option('--until') !== undefined) body.until = option('--until');
  const r = await api('/api/steer', body);
  console.log(r.steer.line);
  if (r.paused.length) console.log(`Pausing at a safe point: ${r.paused.join(', ')} (they resume when their project is free).`);
  if (r.steer.back) console.log(`Then back to: ${r.steer.back}.`);
}

/**
 * "project-hibernate", "project-retire", "project-reactivate", "mission-suspend", "mission-resume" and
 * "hibernation-migrate": what the owner set aside (src/standing.mjs), changed in the settings at once; the same command
 * again changes nothing. --dry-run only shows what would change. Refused inside a step.
 */
async function standingCommand(which) {
  if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) throw new Error("A step doesn't archive or bring back projects and missions: propose it for the planning board.");
  const s = await import('./standing.mjs');
  const by = process.env.CHIEFMATE_MANAGER ? 'manager' : process.env.CHIEFMATE_SESSION ? 'session' : 'owner';
  const dryRun = has('--dry-run');
  const args = words();
  const at = new Date();
  const since = option('--since') !== undefined ? s.parseSince(option('--since'), at) : null;
  const config = loadConfig();
  const days = schedule => `${(schedule?.days ?? []).join(', ') || 'no day'} at ${schedule?.time ?? '09:00'}`;
  const use = `Use: node src/cli.mjs ${which}${which === 'hibernation-migrate' ? '' : which.startsWith('mission-') ? ' <mission>' : ' <project>'}${['project-hibernate', 'project-retire', 'mission-suspend'].includes(which) ? ' [--reason "<why>"]' : ''}${['project-hibernate', 'project-retire', 'hibernation-migrate'].includes(which) ? ' [--since <date>]' : ''} [--dry-run]`;
  if (args.length !== (which === 'hibernation-migrate' ? 0 : 1)) throw new Error(use);
  const [id] = args;
  let r;
  let lines;
  if (which === 'hibernation-migrate') {
    r = s.migrateHibernation(config, { by, at, since });
    lines = [
      ...r.missions.map(m => `${m.id}: ${dryRun ? 'would get' : 'got'} its schedule back (${days(m.schedule)}) and ${dryRun ? 'be' : 'is'} suspended${m.cause === 'project' ? ' with its project' : ' on its own'}${m.renamed ? `; name now "${m.name}"` : ''}.`),
      ...r.skipped.map(m => `${m.id}: left as it is (${m.why}).`),
    ];
    if (!lines.length) lines.push('No old mark to migrate: nothing to change.');
    else if (r.missions.some(m => m.cause === 'mission')) lines.push('One suspended on its own whose project is set aside comes back with that project once it is hibernated or retired (project-hibernate <project>, project-retire <project>).');
  } else if (which.startsWith('mission-')) {
    r = which === 'mission-suspend' ? s.suspendMission(config, id, { reason: option('--reason'), by, at }) : s.resumeMission(config, id, { by, at });
    const held = r.standing === 'hibernated' || r.standing === 'retired' ? ` Its project is ${r.standing}: it stays off until node src/cli.mjs project-reactivate ${config.missions[id].project}.` : '';
    lines = [r.changed
      ? `${id}: ${dryRun ? 'would be' : 'now'} ${which === 'mission-suspend' ? 'suspended, its schedule kept' : `back on its schedule (${days(config.missions[id].schedule)}), with no catching up on the times missed`}.${held}`
      : `${id}: nothing to change (${which === 'mission-suspend' ? 'already suspended' : 'not suspended'}).${held}`];
  } else {
    const to = { 'project-hibernate': 'hibernated', 'project-retire': 'retired', 'project-reactivate': 'active' }[which];
    r = s.changeStanding(config, id, to, { reason: option('--reason'), since, by, at });
    lines = s.standingLines(id, r, dryRun);
  }
  if (r.changed && !dryRun) saveConfig(r.config);
  for (const line of lines) console.log(dryRun && r.changed ? `[dry run] ${line}` : line);
  if (which !== 'project-reactivate') return;
  // Back: the old pause with no end of the focus goes too (the manager's old way to hibernate), else it would still hold it.
  const { changeSteer, readSteer } = await import('./steer.mjs');
  const steer = readSteer();
  if (!steer.paused.includes(id)) return;
  if (steer.until) return console.log(`It is also paused in the focus, with a timed change pending until ${formatDateTime(steer.until)}: free it with node src/cli.mjs project-resume ${id} (that drops the pending return).`);
  if (dryRun) return console.log(`[dry run] Would also take it out of the focus's pause.`);
  const body = { action: 'project', project: id, to: 'active', by: by === 'manager' ? 'manager' : 'cli' };
  await apiOr('/api/steer', body, () => changeSteer(body, { by: body.by })); // Chiefmate not running: the state is changed here
  console.log("Also taken out of the focus's pause.");
}

/** "power": the power modes (src/power.mjs). Only the owner's: refused inside a step and the manager's answer. */
async function powerCommand() {
  const action = rest.find(x => !x.startsWith('--')) ?? 'status';
  if (action === 'status') return console.log(powerLine((await api('/api/state')).power ?? { mode: 'on' }));
  if (!['standby', 'on', 'stop', 'shutdown', 'cancel'].includes(action)) throw new Error('Use: node src/cli.mjs power [status|standby|on|stop|shutdown|cancel] [--yes]');
  if (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_MANAGER) throw new Error("The power modes are the owner's only: ask them with needs-you.");
  if (action === 'cancel') return console.log(powerLine(await api('/api/power', { action })));
  if (!has('--yes')) {
    const p = await api('/api/power', { action: 'preview' });
    const said = {
      standby: 'Standby: nothing new starts (the queue, the missions, the autopilot); the runs going on pause at a safe point; the live sessions go on.',
      on: 'Back on: the queue goes on, the paused runs first, and each mission missed meanwhile runs once.',
      stop: "Stop Chiefmate: everything pauses at a safe point, the crew's browsers and processes close and Chiefmate ends. The watchdog leaves it off; the next start resumes the work.",
      shutdown: 'Shut the computer down: as stop, then Windows shuts down after a 60-second countdown (cancel with: node src/cli.mjs power cancel).',
    };
    console.log(said[action]);
    if (p.runs.length) console.log(['Runs that pause at a safe point:', ...p.runs.map(r => `  ${r.title} [${r.run}] (${r.project})`)].join('\n'));
    if (['stop', 'shutdown'].includes(action)) {
      if (p.sessions.length) console.log(['Live sessions open (their turns pause; a window ends with the computer):', ...p.sessions.map(x => `  ${x.name} [${x.id}]`)].join('\n'));
      if (p.unsaved.length) console.log(['Changes not committed:', ...p.unsaved.map(u => `  ${u.folder}: ${u.files} file(s)`)].join('\n'));
    }
    console.log('Nothing was done. Add --yes to go ahead.');
    return;
  }
  console.log(powerLine(await api('/api/power', { action })));
}

/**
 * "reboot": restarts the computer at a safe point (src/power.mjs), for the manager (and the owner's terminal), always
 * with --reason. Without --yes, only what would stop. With it, outside away mode the manager's waits for the owner's
 * confirmation on a card. Refused inside a step or a live session.
 */
async function rebootCommand() {
  if (words()[0] === 'history') {
    const { powerLog } = await import('./power.mjs');
    const list = powerLog().slice(-20);
    console.log(list.length ? list.map(e => `${formatDateTime(e.at)}  ${e.action} ${e.outcome}  by ${e.by === 'energy' ? 'energy saving' : e.by}${e.reason ? `: ${e.reason}` : ''}${e.why ? ` (${e.why})` : ''}`).join('\n') : 'No restart recorded.');
    return;
  }
  if (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) throw new Error('A step or a live session never restarts the computer: ask the manager, or the owner with needs-you.');
  const reason = String(option('--reason') ?? '').trim();
  if (!reason) throw new Error('Use: node src/cli.mjs reboot --reason "<why the computer should restart>" [--yes]  (or: reboot history)');
  const by = process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner';
  if (!has('--yes')) {
    const p = await api('/api/power', { action: 'preview' });
    console.log(`Restart the computer (${reason}): the runs and the live sessions' turns pause at a safe point, the crew's browsers and processes close, Chiefmate ends and Windows restarts after a 2-minute countdown (cancel with: node src/cli.mjs power cancel, or in the app). Once the owner is signed in again, Chiefmate starts by itself: the paused runs resume first, the live sessions carry on in the same conversation and their windows open again.`);
    console.log(p.runs.length ? ['Runs that pause at a safe point:', ...p.runs.map(r => `  ${r.title} [${r.run}] (${r.project})`)].join('\n') : 'No run is going on.');
    if (p.sessions.length) console.log(['Live sessions open:', ...p.sessions.map(x => `  ${x.name} [${x.id}] (${x.mode === 'app' ? (x.phase === 'working' ? 'in the app, a turn going on' : 'in the app') : 'in a window, opens again'})`)].join('\n'));
    if (p.unsaved.length) console.log(['Changes not committed (they stay on disk):', ...p.unsaved.map(u => `  ${u.folder}: ${u.files} file(s)`)].join('\n'));
    const turns = p.sessions.filter(x => x.mode === 'app' && x.phase === 'working');
    if (turns.length) console.log(`Refused now: a live session's turn is going on (${turns.map(x => x.name).join(', ')}). Try again once it ends.`);
    else if (by === 'manager' && !p.away) console.log("The owner is not in away mode: with --yes, the owner gets a card to confirm, and the restart starts only with their yes (valid for 30 minutes).");
    console.log('Nothing was done. Add --yes to go ahead.');
    return;
  }
  const r = await api('/api/power', { action: 'reboot', by, reason });
  if (r.asked) console.log(`Waiting for the owner's confirmation: question #${r.asked} in the app's "${t('Needs you')}". The restart starts only with their yes; you hear of it in the news.`);
  else console.log(powerLine(r));
}

/** Energy saving (src/energy.mjs), in a few lines. i: energyInfo. */
function energyText(i) {
  const at = iso => formatDateTime(iso);
  const n = i.now;
  return [
    `Energy saving: ${i.enabled ? 'on' : 'off'}${i.hours ? `, only ${i.hours}` : ''}. Nightly restart: ${i.restart.on ? (i.restart.possible === false ? `not possible (${i.restart.why})` : 'on') : 'off'}.`,
    ...i.problems.map(p => `Windows does not allow it: ${p.text} How to fix it: ${p.fix}`),
    i.countdownUntil ? `The computer sleeps at ${at(i.countdownUntil)}. To cancel: node src/cli.mjs energy cancel` : n.action === 'nap' ? 'Now: the computer would sleep.' : 'Now: it waits.',
    ...n.blockers.map(b => `  - ${b.text}`),
    n.next ? `Next work: ${n.next.what}, ${at(n.next.at)}.` : 'Next work: none known.',
    n.napAt ? `It would sleep at ${at(n.napAt)} and wake at ${at(n.wakeAt)}${n.willRestart ? ', and then restart (if no one used it)' : `, with no restart${n.restartWhy ? ` (${n.restartWhy})` : ''}`}.` : 'When it would sleep is not known yet.',
    i.last ? `Last sleep: ${at(i.last.sleptAt)} to ${at(i.last.wokeAt)}${i.last.restarted ? ', then restarted' : ''}.` : '',
  ].filter(Boolean).join('\n');
}

/**
 * "energy": energy saving (src/energy.mjs), the owner's to turn on. The manager turns it off or cancels freely, and
 * changes anything else only on the owner's words (--owner-said). Without --yes, only what it would do now. Refused
 * inside a step or a live session.
 */
async function energyCommand() {
  const action = words()[0] ?? 'status';
  const usage = 'Use: node src/cli.mjs energy [status] | on | off | cancel [--hours 23:00-07:00|off] [--restart on|off] [--owner-said "<words>"] [--yes]';
  if (!['status', 'on', 'off', 'cancel'].includes(action)) throw new Error(usage);
  const changes = {
    ...(action === 'on' ? { enabled: true } : action === 'off' ? { enabled: false } : {}),
    ...(option('--hours') !== undefined ? { hours: option('--hours') } : {}),
    ...(option('--restart') !== undefined ? { restart: { on: true, off: false }[option('--restart')] ?? option('--restart') } : {}),
  };
  const asks = action === 'cancel' || Object.keys(changes).length > 0;
  const step = process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION;
  if (asks && step && !process.env.CHIEFMATE_MANAGER) throw new Error("Energy saving is the owner's: a step or a live session never changes it.");
  if (!asks || !has('--yes')) {
    console.log(energyText(await api('/api/energy', { action: 'preview', ...changes })));
    if (asks) console.log('Nothing was changed. Add --yes to go ahead.');
    return;
  }
  const by = process.env.CHIEFMATE_MANAGER ? 'manager' : 'cli';
  console.log(energyText(await api('/api/energy', action === 'cancel' ? { action, by } : { action: 'set', by, ...changes, ...(option('--owner-said') !== undefined ? { ownerSaid: option('--owner-said') } : {}) })));
}

/** Away mode (src/news.mjs) in one line. a: awayInfo, or null. */
function awayText(a) {
  if (!a) return 'Away mode: off (the owner is here).';
  const how = a.by === 'energy' ? ', turned on with energy saving (it ends when the owner uses the app again or turns energy saving off)'
    : a.by === 'manager' ? " by the manager, on the owner's words (it ends when the owner clicks the app's button or tells the manager they are back)" : '';
  return `Away mode: on since ${formatDateTime(a.since)}${how}. Held for the summary when the owner is back: ${a.held === 1 ? '1 event' : `${a.held} events`}.`;
}

/**
 * "away": the owner's away mode (src/news.mjs). The owner's terminal turns it on or off; the manager turns it off when
 * the owner tells it they are back, and on only when the owner asks it in a message, with their words (--owner-said):
 * in away mode the manager's restart of the computer skips the owner's card. Refused inside a step or a live session.
 */
async function awayCommand() {
  const action = words()[0] ?? 'status';
  const usage = 'Use: node src/cli.mjs away [status] | on | off [--owner-said "<the owner\'s words>"]';
  if (!['status', 'on', 'off'].includes(action)) throw new Error(usage);
  if (action === 'status') return console.log(awayText((await api('/api/state')).away ?? null));
  const manager = !!process.env.CHIEFMATE_MANAGER;
  if (manager && action === 'on' && !option('--owner-said')) throw new Error(`Turn it on only when the owner asks you in a message, with their own words: node src/cli.mjs away on --owner-said "<their words>".`);
  if (!manager && (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION)) throw new Error("Away mode is the owner's: a step or a live session never changes it.");
  const r = await api('/api/away', { on: action === 'on', ...(manager ? { by: 'manager', ...(action === 'on' ? { ownerSaid: option('--owner-said') } : {}) } : {}) });
  console.log(awayText(r.away ?? null));
}

/** What an update going on is doing, in one line. */
function updateLine(u) {
  const job = u.installing;
  if (!job) {
    if (u.blocked === 'changes') return "It can't be installed: Chiefmate's files were changed by hand in this installation.";
    if (u.blocked === 'merge') return "It can't be installed: this installation's branch has commits of its own.";
    if (u.blocked === 'checks') return 'It failed its checks, so Chiefmate stayed on the current version.';
    if (u.browserWait) return `Automatic update waiting for your browser interaction to finish, until ${formatDateTime(u.browserWait.until)} at the latest.`;
    return u.mode === 'wait' ? 'It installs once the crew, the manager and the live sessions are free ("auto_update_mode": "wait").' : 'It installs on the next check.';
  }
  const paused = [
    job.paused?.length ? ` ${job.paused.length} run(s) paused for it resume after the restart.` : '',
    job.sessions?.length ? ` ${job.sessions.length} live session(s) paused for it carry on after the restart.` : '',
  ].join('');
  if (job.stage === 'pausing') {
    const waiting = (job.waitingFor ?? []).map(w => `${w.title ?? w.run}${w.doing ? ` (${w.doing})` : ''}`);
    return `Installing: pausing the runs and the live sessions' turns going on at a safe point${waiting.length ? `; waiting for: ${waiting.join('; ')}` : ''}.${paused}`;
  }
  if (job.stage === 'manager') return `Installing: waiting for the manager's answer to end${job.interruptManager ? ' (it is being interrupted)' : ''}.${paused}`;
  return `Installing the new version: Chiefmate checks it and restarts by itself.${paused}`;
}

/** A line typed with nothing shown (a token, a PIN, a password). */
async function askHidden(question) {
  const { createInterface } = await import('node:readline');
  return new Promise(resolve => {
    const prompt = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    prompt.question(question, answer => {
      prompt.close();
      process.stdout.write('\n');
      resolve(answer.trim());
    });
    // The question is on screen; what is typed after it is not echoed.
    prompt._writeToOutput = () => {};
  });
}

// ---------- The manager's tools on the queue, the runs and its own gaps ----------

/** An error for a command or action Chiefmate lacks: when the manager runs it, it is recorded as a tool gap (src/gaps.mjs). */
function missing(what, usage) {
  const error = new Error(usage);
  error.gap = what;
  return error;
}

/** The commands that steer the queue and the crew: the manager's (or the owner's), never a step's. */
function notInStep(name) {
  if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) throw new Error(`A step of a run cannot use "${name}": only the manager steers the queue and the crew.`);
}

/** A pass past the limits (src/queue.mjs, passMark) in a few words: who allowed it and when. */
function passLine(pass) {
  if (!pass) return '';
  const who = { owner: 'the owner', manager: 'the manager', agent: 'an agent' }[pass.by] ?? 'someone, before Chiefmate kept who';
  return `PAST THE LIMITS, allowed by ${who}${pass.at ? ` at ${formatDateTime(pass.at)}` : ''}, for ${pass.step ? `step ${pass.step}` : 'the step it resumes'} only`;
}

/** A run of the queue in one line, with its position. */
function queueLine(r, i) {
  const agents = [...new Set((r.steps ?? []).filter(s => s.status === 'pending' && !s.review).map(s => s.agent))];
  const signIn = r.accountHold ? `WAITS FOR ITS ACCOUNT ${r.accountHold.account} (${r.accountHold.state.replace('_', ' ')}${r.accountHold.state === 'signing_in' ? '' : `: accounts confirm ${r.accountHold.account}`})` : '';
  const copy = r.waitsForCopy ? `WAITS for the paused run "${r.copyOf}" [${r.waitsForCopy}]` : '';
  const after = afterText(r.waitsAfter);
  const facts = [r.project, agents.join(', '), r.status === 'waiting' ? 'waiting for the limit' : '', r.onHold ? 'ON HOLD' : '', copy, after, signIn, passLine(r.pastLimits), r.notBefore && Date.parse(r.notBefore) > Date.now() ? `not before ${formatDateTime(r.notBefore)}` : ''];
  return `${String(i + 1).padStart(2)}. ${r.title} [${r.id}] (${facts.filter(Boolean).join('; ')})`;
}

async function queueCommand() {
  const [action = 'list', id] = words();
  const by = process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner';
  const print = queue => {
    if (!queue.length) return console.log('The queue is empty.');
    queue.forEach((r, i) => console.log(queueLine(r, i)));
  };
  if (action === 'list') return print((await api('/api/state')).queue);
  notInStep(`queue ${action}`);
  if (!id) throw new Error(`Which run? node src/cli.mjs queue ${action} <run>`);
  switch (action) {
    case 'move': {
      if (!option('--before') && !has('--top')) throw new Error('Where to? node src/cli.mjs queue move <run> --before <run> | --top');
      print((await api('/api/queue', { action: 'move', id, before: option('--before'), top: has('--top'), by })).queue);
      return;
    }
    case 'hold':
    case 'release': {
      const reason = action === 'hold' ? option('--reason')?.trim() : undefined;
      if (action === 'hold' && has('--reason') && !reason) throw new Error('Why? node src/cli.mjs queue hold <run> --reason "<why>"');
      const r = await api('/api/queue', { action, id, by, ...(reason ? { reason } : {}) });
      console.log(action === 'hold' ? `On hold: ${r.title} [${r.id}]${reason ? ` (why: ${reason})` : ''}. It keeps its place and starts only after "queue release ${r.id}".` : `Released: ${r.title} [${r.id}]. It starts in its turn.`);
      return;
    }
    default:
      throw missing(`queue ${action}`, 'Use: queue [list] | move <run> --before <run> | move <run> --top | hold <run> [--reason "<why>"] | release <run>');
  }
}

async function editCommand() {
  notInStep('edit');
  const [id] = words();
  if (!id) throw new Error('Which run? node src/cli.mjs edit <run> --instruction-append "<text>" | --title ... | --summary ... | --agent ... | --tool ... | --model ... | --effort ... | --level ... | --after <run>|none | --parallel [--reason "<why>"] | --no-parallel');
  const changes = { append: option('--instruction-append'), title: option('--title'), summary: option('--summary'), agent: option('--agent'), tool: option('--tool'), model: option('--model'), effort: option('--effort'), area: option('--area'), level: option('--level'), after: option('--after'), ...parallel() };
  const r = await api('/api/run/edit', { id, changes, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
  console.log(`Changed: ${r.title} [${r.id}] (${r.steps.map(s => s.agent).join(', ')}${r.tools?.length ? `; on ${r.tools.join(', ')}` : ''}).${r.waitsAfter?.length ? ` It ${afterText(r.waitsAfter)}.` : ''}${frontText(r)}`);
}

async function guideCommand() {
  notInStep('guide');
  const [id, message] = words();
  if (!id || !message) throw new Error('Use: node src/cli.mjs guide <run> "<message>"');
  const m = await api('/api/run/talk', { run: id, text: message, by: 'manager' });
  console.log(`Sent to ${m.agent} (step ${m.step}) as the manager's guidance: it reaches the agent at a safe point, once the command under way ends (a long one, or a wait for the owner, is never cut for it), and its answer shows in the run.`);
}

async function retryCommand() {
  notInStep('retry');
  const [id] = words();
  if (!id) throw new Error('Use: node src/cli.mjs retry <run> [--step n] [--agent <member>] [--tool claude|codex|grok] [--model <model>] [--effort <level>] [--parallel [--reason "<why>"] | --no-parallel]');
  const r = await api('/api/retry', { id, step: option('--step'), agent: option('--agent'), tool: option('--tool'), model: option('--model'), effort: option('--effort'), ...parallel(), by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
  console.log(`Queued again: ${r.title} [${r.id}]. ${r.note ?? ''}`.trim() + frontText(r));
}

async function gapCommand() {
  const gaps = await import('./gaps.mjs');
  // No words: the list, unless "--same-as <n>" says it is one more case of gap n.
  const [first = has('--same-as') ? '' : 'list', ...more] = words();
  if (first === 'list') {
    const list = gaps.readGaps().filter(g => has('--all') || g.status !== 'closed');
    if (!list.length) console.log(has('--all') ? 'No gaps recorded.' : 'No open gap.');
    for (const g of list) console.log(`#${String(g.id).padEnd(3)} ${g.status.padEnd(8)} ${g.what} (${g.count}x, last ${formatDateTime(g.last)}${g.plan ? `, board item #${g.plan}` : ''})`);
    return;
  }
  if (first === 'close') {
    const body = { action: 'close', id: more[0], note: option('--note'), by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' };
    const g = (await apiOr('/api/gap', body, async () => ({ gap: gaps.closeGap(more[0], option('--note')) }))).gap;
    console.log(`Closed: #${g.id} ${g.what}`);
    return;
  }
  // "gap merge <n> --into <m>": the same gap recorded again in other words joins the one it repeats.
  if (first === 'merge') {
    const into = option('--into');
    if (!more[0] || !into) throw new Error('Use: node src/cli.mjs gap merge <n> --into <m> (gap list shows them)');
    const body = { action: 'merge', id: more[0], into, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' };
    const g = (await apiOr('/api/gap', body, async () => ({ gap: await gaps.mergeGap(more[0], into) }))).gap;
    console.log(`Merged #${String(more[0]).replace(/^#/, '')} into #${g.id} ${g.what} (${g.count}x)${g.plan ? `, on the planning board as #${g.plan}` : ''}.`);
    if (g.orphanPlan) console.log(`Board item #${g.orphanPlan}, the proposal of the gap merged, stays on the board: if it repeats #${g.plan}, discard it (node src/cli.mjs plan discard ${g.orphanPlan} --duplicate-of ${g.plan}).`);
    return;
  }
  // "gap <what was missing>": one more case; "--same-as <n>": one more case of open gap n, said in other words.
  const what = [first, ...more].join(' ');
  const same = option('--same-as');
  if (has('--same-as') && !same) throw new Error('Which gap? --same-as <n> (gap list shows them)');
  const g = await recordGapNow(what, option('--example'), same);
  console.log(`Recorded: #${g.id} ${g.what} (${g.count}x)${g.plan ? `. Proposed on the planning board as #${g.plan}.` : g.count < gaps.PROPOSE_AT ? '. If it comes up again, it becomes a proposal.' : ''}`);
  // A new gap that looks like an open one: most likely the same tool, said in other words.
  if (g.count === 1 && !same) {
    const like = gaps.similarGaps(g.what, gaps.readGaps(), { except: g.id }).slice(0, 3);
    if (like.length) console.log(`It looks like ${like.map(x => `#${x.gap.id} (${clip(x.gap.what, 90)})`).join(', ')}. If it is the same tool: node src/cli.mjs gap merge ${g.id} --into ${like[0].gap.id}`);
  }
}

/** Records a tool gap through the running Chiefmate, else here. same: an open gap this one repeats. */
async function recordGapNow(what, example, same = null) {
  const body = { action: 'record', what, example, same, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' };
  return (await apiOr('/api/gap', body, async () => ({ gap: await (await import('./gaps.mjs')).recordGap(body) }))).gap;
}

/** A command refused to a step of a run. */
function crewRefused(message) {
  throw new Error(message);
}

/**
 * "remind": the manager's reminders (src/reminders.mjs). The manager and the owner's terminal set and close them; a
 * step of a run or a live session only reads them.
 */
async function remindCommand() {
  const r = await import('./reminders.mjs');
  const args = words();
  const first = args[0];
  const writes = !!first && first !== 'list';
  if (writes && (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER) {
    crewRefused("Only the manager sets reminders: say it in your report, or write to the manager (chat say).");
  }
  if (!first || first === 'list') {
    const list = has('--all') ? r.readReminders() : r.openReminders();
    console.log(list.map(x => `${r.reminderLine(x)} [${x.status}${x.note ? `: ${x.note}` : ''}]`).join('\n') || 'No reminder open. Set one: node src/cli.mjs remind <when> "<what>"');
    return;
  }
  if (['done', 'cancel'].includes(first)) {
    const x = await writeRecord({ action: first === 'done' ? 'finish-reminder' : 'cancel-reminder', id: args[1], note: option('--note') });
    console.log(`Reminder #${x.id} ${x.status}.`);
    return;
  }
  if (first === 'move') {
    const x = await writeRecord({ action: 'move-reminder', id: args[1], when: args.slice(2).join(' ') });
    console.log(`Reminder #${x.id} moved: ${r.reminderLine(x)}`);
    return;
  }
  // "<when> <what>", where the time may take two words ("15/12 09:30", "tomorrow 14:00").
  const two = args.length > 2 && r.parseWhen(args.slice(0, 2).join(' '));
  const when = two ? args.slice(0, 2).join(' ') : args[0];
  const text = args.slice(two ? 2 : 1).join(' ');
  if (!text) throw new Error('Use: node src/cli.mjs remind <when> "<what>" [--project <id>] [--plan <n>] [--run <id>] [--quiet]');
  const project = option('--project');
  if (project && !loadConfig().projects?.[project]) throw new Error(`Unknown project: ${project}`);
  const x = await writeRecord({ action: 'remind', when, text, project, plan: option('--plan'), run: option('--run'), quiet: has('--quiet') });
  console.log(`Reminder #${x.id} set: ${r.reminderLine(x)}`);
}

const machineBytes = n => `${Math.round((n ?? 0) / 1024 ** 2)} MB`;

/**
 * The help of one command: the entries of HELP that start with it, each with its continuation lines. Empty when HELP
 * has none.
 */
function commandHelp(name, help = HELP) {
  const out = [];
  let keep = false;
  for (const line of help.split('\n')) {
    const entry = /^  node src\/cli\.mjs (\S+)/.exec(line);
    if (entry) keep = entry[1] === name;
    else if (!/^ {4,}\S/.test(line)) keep = false; // a blank line or a paragraph ends an entry
    if (keep) out.push(line);
  }
  return out.join('\n');
}

async function main() {
  // "<command> --help": that command's help only, never the command itself (plan --help used to list the board).
  if (command && !['help', '--help', '-h'].includes(command) && (has('--help') || has('-h'))) {
    console.log(commandHelp(command) || HELP);
    return;
  }
  switch (command) {
    case 'server': {
      // After a self-update, the new Chiefmate waits for the old one to leave (up to half a minute).
      if (process.env.CHIEFMATE_RESTART_DELAY) await sleep(Number(process.env.CHIEFMATE_RESTART_DELAY));
      if (has('--log')) await logToFile();
      for (let i = 0; process.env.CHIEFMATE_RESTART_DELAY && i < 28 && (await answers()); i++) await sleep(1000);
      if (await answers()) {
        console.log(`Chiefmate is already running at http://localhost:${port()}`);
        return;
      }
      const { startServer } = await import('./server.mjs');
      const { port: p, close, movingFiles } = startServer();
      if (!process.env.CHIEFMATE_SMOKE) (await import('./config.mjs')).backupConfig();
      // The smoke test only needs the app and the API: no queue, no schedule, no updates.
      if (!process.env.CHIEFMATE_SMOKE) {
        const { startQueue } = await import('./queue.mjs');
        const { startSchedule } = await import('./schedule.mjs');
        const { browserLogin, startUpdates } = await import('./update.mjs');
        const { doingNow, live, pauseAll } = await import('./runs.mjs');
        const { nudgeQueue, resume } = await import('./queue.mjs');
        const { pauseSessionTurns, reopenWindows, resumeSessions, sessionTurnsGoingOn, startSessions } = await import('./sessions.mjs');
        const { chat, deliverPending, interruptManager, managerBusy } = await import('./manager.mjs');
        const { startWatch } = await import('./plan.mjs');
        const { startAutopilot } = await import('./autopilot.mjs');
        const { startSpending } = await import('./spending.mjs');
        const { startWindowResets } = await import('./windowreset.mjs');
        const { startMergeChecks } = await import('./merge.mjs');
        const { startOpenPrs } = await import('./openprs.mjs');
        const { closeLinkedQuestions, linkedPrs } = await import('./decisions.mjs');
        const { powerOffCommand, startPower } = await import('./power.mjs');
        const { updating } = await import('./update.mjs');
        // In "pause" mode (and on "update now") the update pauses the runs and the live sessions' turns going on and
        // waits for the manager's answer; in "wait" mode, it waits for all of them to end. The sessions' windows stay open.
        // The power modes (src/power.mjs) pause the same way.
        const pausing = {
          crewBusy: () => live.size > 0,
          crewWaiting: () => [...live.values()].map(l => ({ run: l.run, title: l.title, project: l.project, doing: doingNow(l) })),
          sessionsBusy: () => sessionTurnsGoingOn() || movingFiles(),
          pauseSessions: why => pauseSessionTurns(why),
          managerAnswering: () => chat.responding,
          interruptManager,
          resume: () => {
            nudgeQueue();
            deliverPending();
            resumeSessions();
          },
        };
        startPower({
          ...pausing,
          pauseRuns: why => pauseAll(why),
          updating,
          closeBrowsers: async () => (await import('./browsers.mjs')).closeAllBrowsers(),
          stopCrew: async () => {
            if (process.platform !== 'win32') return;
            const { crewUnder, processList, stopPids } = await import('./watch.mjs');
            await stopPids(crewUnder(process.pid, await processList()).map(p => p.pid));
          },
          powerOff: target => powerOffCommand({ target }),
          // After a restart (or the computer going down without a stop): the live sessions' windows open again.
          reopenWindows: boot => reopenWindows(boot),
          // Up with Windows: the app's window, as the shortcut opens it (with a pairing code), once the server answers.
          openApp: async () => {
            try {
              for (let i = 0; i < 20 && !(await answers()); i++) await sleep(500);
              const { openAppWindow } = await import('./owner.mjs');
              openAppWindow({ port: p });
            } catch (error) {
              console.error('Power:', error.message);
            }
          },
          // A connection slow to close must not keep Chiefmate alive.
          finish: async () => {
            await Promise.race([close(), sleep(10_000)]);
            process.exit(0);
          },
        });
        startQueue();
        startSchedule();
        startWatch();
        startAutopilot();
        startSpending();
        startWindowResets();
        startMergeChecks();
        startOpenPrs({ watch: linkedPrs });
        // The questions whose item, run or pull request was settled close even with the app closed.
        // So do the owner's live conversations with a task's agent quiet for 30 minutes, or whose task stopped (src/talk.mjs).
        const { talkSweep } = await import('./talk.mjs');
        setInterval(() => {
          try {
            closeLinkedQuestions();
          } catch (error) {
            console.error('Questions:', error.message);
          }
          talkSweep();
        }, 60_000).unref();
        startSessions();
        startUpdates({
          ...pausing,
          browserBusy: () => [...live.values()].some(l => browserLogin(l)),
          isBusy: () => live.size > 0 || managerBusy() || sessionTurnsGoingOn() || movingFiles(),
          pauseRuns: () => pauseAll('update'),
          beforeRestart: close,
        });
        // A change of the owner's focus (src/steer.mjs), its automatic return included: the projects now free start
        // their queue and their approved board items.
        (await import('./steer.mjs')).onSteerChange(() => {
          nudgeQueue();
          import('./planning.mjs').then(m => m.startApproved()).catch(error => console.error('Focus:', error));
        });
        deliverPending(); // messages left in the queue when Chiefmate stopped
        (await import('./news.mjs')).startNews(); // and the news for the manager, such as "update installed"
        // A task approved within its undo window when Chiefmate stopped (src/planning.mjs) starts in its turn: now, or
        // once that window is over.
        const { startApproved } = await import('./planning.mjs');
        const startLeft = () => startApproved().catch(error => console.error('Planning:', error.message));
        startLeft();
        setTimeout(startLeft, (await import('./store.mjs')).UNDO_GRACE_MS + 250).unref?.();
        // Energy saving (src/energy.mjs), off unless the owner turned it on: last, so it sees the work of this start.
        const { startEnergy } = await import('./energy.mjs');
        const { gatherFacts } = await import('./energyfacts.mjs');
        const { stopSystem } = await import('./power.mjs');
        const { clearAlarm, readWindows, setAlarm, suspend, watchInput } = await import('./winpower.mjs');
        startEnergy({ facts: gatherFacts, readWindows, watchInput, setAlarm, clearAlarm, suspend, resume: pausing.resume, restart: reason => stopSystem('reboot', { by: 'energy', reason }) });
      }
      console.log(`Chiefmate running at http://localhost:${p} (${new Date().toISOString()})`);
      return;
    }
    case 'status': {
      const s = await api('/api/state');
      const account = s.usage.account;
      const going = s.running ?? (s.current ? [s.current] : []);
      if (s.power && s.power.mode !== 'on') console.log(`Power: ${powerLine(s.power)}`);
      if (s.steer) console.log(`Focus: ${s.steer.line}`);
      if (!going.length) console.log('Running: nothing');
      for (const r of going) console.log(`Running: ${r.title} [${r.id}] (${r.project}), step ${r.step ?? '-'}: ${r.agent ?? 'preparing'}`);
      for (const x of s.sessions?.open ?? []) console.log(`Session: ${x.name} [${x.id}] (${x.tool}${x.project ? `, ${x.project}` : ''}), ${x.alive ? 'open' : x.status} since ${formatDateTime(x.started)}`);
      console.log(`Queue: ${s.queue.map(r => `${r.title} [${r.id}]`).join('; ') || 'empty'}`);
      for (const line of frontLines(s.fronts)) console.log(line);
      // each account by name, with when it was measured: a window renewed with no reading since says so (windowText)
      const { windowText } = await import('./manager.mjs');
      const measured = u => `measured ${u?.updated ? formatDateTime(u.updated) : 'never'}`;
      for (const a of s.accounts?.length ? s.accounts : [{ name: 'Claude', usage: account }]) {
        console.log(`Account ${a.name}${a.default ? ' (default)' : ''}: ${a.credit ? 'API account' : `${windowText(a.usage?.five_hour, '5-hour window')}, ${windowText(a.usage?.seven_day, 'plan week')}; ${measured(a.usage)}`}`);
      }
      if (s.codex) {
        const u = s.codex.usage;
        // a plan with only a week (ChatGPT Pro) has no 5-hour window to show
        console.log(`Account ${s.codex.name} (Codex): ${u.five_hour || !u.seven_day ? `${windowText(u.five_hour, '5-hour window')}, ` : ''}${windowText(u.seven_day, 'plan week')}; ${measured(u)}`);
      }
      console.log(`Claude Code: ${s.ai.claude.found ? s.ai.claude.version : 'not found'}`);
      console.log(`Chiefmate ${s.version}${s.update.waiting ? `, update waiting (${s.update.waiting} change(s))` : ''}`);
      for (const m of s.missions) console.log(`Mission ${m.id} (${m.project}): ${m.schedule}${m.standing && m.standing !== 'active' ? ` (${m.standing})` : ''}${m.next ? `, next ${formatDateTime(m.next)}` : ''}`);
      for (const a of s.crew) console.log(`Crew ${a.id}: ${a.status}${a.run ? ` (${a.run})` : ''}, ${a.tool && a.tool !== 'claude' ? `${a.tool}${a.model ? ` ${a.model}` : ''}` : a.model}${a.toolReason === 'expired' ? ` (${a.toolAsked} expired ${a.toolUntil})` : ''}`);
      return;
    }
    case 'tools': {
      // Read here: the records are a file of their own, with or without Chiefmate running.
      const { hasLevels, levelSummary, qualitySummary, readQuality, rereadRecords, TOOL_NAMES } = await import('./tools.mjs');
      const { crewNamesOf } = await import('./agents.mjs');
      const { levelsLabel } = await import('./effort.mjs');
      // --from <YYYY-MM-DD>: only the steps that ended since that day, to compare a trial's week.
      const from = option('--from');
      // The records from before the review told an error from a retouch, read again (docs/crew.md, "Its record").
      const records = rereadRecords(readQuality(), listRuns(), crewNamesOf(loadConfig())).filter(r => !from || String(r.ended ?? r.at ?? '') >= from);
      const summary = qualitySummary(records);
      const levels = levelSummary(records);
      if (has('--json')) return console.log(JSON.stringify({ tools: summary, levels }, null, 2));
      const percent = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '-');
      const minutes = ms => (ms ? `${Math.round(ms / 60000)} min` : '-');
      const row = (name, x) => `${name}: ${x.count} step(s), ${percent(x.clean, x.count)} approved with no correction, ${x.corrected} corrected by the review, ${x.failed} failed, mean ${minutes(x.meanMs)}`;
      for (const x of summary) {
        console.log(row(TOOL_NAMES[x.tool], x));
        for (const k of x.kinds) console.log(`  ${row(k.kind, k)}`);
      }
      if (!summary.some(x => x.count)) console.log('No step has run on Codex or Grok yet: Claude Code does the work by default (--tool on task, ask, mission and plan).');
      // Every crew step by the model and effort it ran with (--model and --effort, or the member's own).
      const older = records.filter(r => !hasLevels(r)).length;
      console.log(`\nBy model and effort (crew steps on every tool${from ? `, since ${from}` : ''}):`);
      for (const x of levels) {
        console.log(`  ${row(levelsLabel(x.model, x.effort), x)}, mean ${x.meanTokens ? `${Math.round(x.meanTokens / 1000)}k` : '-'} tokens${x.task ? `; ${x.task} chosen for the task` : ''}`);
      }
      if (!levels.length) console.log('  No step recorded with its model and effort yet.');
      if (older) console.log(`  (${older} older step(s) recorded before the model and effort were, left out)`);
      return;
    }
    case 'mission': {
      const run = await api('/api/mission', { mission: words()[0], origin: option('--origin') ?? 'manager', plan: option('--plan'), ...brief(), ...parallel() });
      console.log(queuedLine(run));
      return;
    }
    case 'task': {
      const [project, agent, instruction] = words();
      const modules = (option('--modules') ?? '').split(',').map(m => m.trim()).filter(Boolean);
      const run = await api('/api/task', { project, agent, instruction, review: has('--review'), modules, origin: option('--origin') ?? 'manager', plan: option('--plan'), matter: option('--matter'), ...brief(), ...parallel() });
      console.log(queuedLine(run));
      return;
    }
    case 'ask': {
      const [project, request] = words();
      const run = await api('/api/ask', { project, request, origin: option('--origin') ?? 'manager', plan: option('--plan'), matter: option('--matter'), ...brief(), ...parallel() });
      console.log(`${queuedLine(run)}. The team lead plans it into at most 3 tasks for the crew.`);
      return;
    }
    case 'level': {
      // The manager's approval level for a run: what its decision card says (src/decisions.mjs).
      const [id, value] = rest.filter(x => !x.startsWith('--'));
      if (!id || value === undefined) throw new Error('Use: node src/cli.mjs level <run id> <1|2|3|none>');
      const r = await apiOr('/api/level', { run: id, level: value }, async () => {
        const { setRunLevel } = await import('./runs.mjs');
        const run = setRunLevel(id, value);
        const { awaitsSend } = await import('./pushes.mjs');
        const config = loadConfig();
        const byOther = config.projects?.[run.project]?.merge_by_owner === false;
        return { run: run.id, title: run.title, level: run.level, byOther, toSend: byOther && awaitsSend(config, run) };
      });
      if (r.byOther && r.toSend) console.log(`Reviewed by someone else (merge_by_owner false), not sent yet: ${r.title} [${r.run}]. Its card asks the owner's OK to send it to them${r.level ? `; level ${r.level} is kept on the run only` : ''}.`);
      else if (r.byOther) console.log(`Reviewed by someone else (merge_by_owner false): ${r.title} [${r.run}]. Its card shows no level and asks the owner nothing${r.level ? `; level ${r.level} is kept on the run only` : ''}.`);
      else console.log(r.level ? `Level ${r.level}: ${r.title} [${r.run}]` : `No level: ${r.title} [${r.run}]`);
      return;
    }
    case 'chat':
      await chatCommand();
      return;
    case 'consult':
      await consultCommand();
      return;
    case 'defect':
      await defectCommand();
      return;
    case 'inbox':
      await inboxCommand();
      return;
    case 'ask-owner': {
      // The manager's (or the owner's) question; a step of a run asks with needs-you instead.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) throw new Error('A step of a run asks the owner with needs-you.');
      const choices = q => (q.todo ? '[to do: "I did it"]' : `[${q.options.join(' | ')}]${q.recommend ? ` (recommended: ${q.recommend})` : ''}`);
      const told = { context: option('--context'), options: option('--options'), recommend: option('--recommend'), project: option('--project'), level: option('--level') };
      if (rest[0] === 'list') {
        const { questions } = await api('/api/ask-owner', { action: 'list' });
        if (!questions.length) console.log('No question waits for the owner.');
        for (const q of questions) {
          const link = q.link ? [q.link.plan ? `item #${q.link.plan}` : '', q.link.run ? `run ${q.link.run}` : '', q.link.pr ?? ''].filter(Boolean).join(', ') : '';
          console.log(`#${q.id}  ${q.at.slice(0, 16).replace('T', ' ')}  ${q.project ?? '-'}  level ${q.level ?? '?'}: ${q.question} ${choices(q)}${link ? `; about ${link}` : ''}`);
          for (const line of q.changed) console.log(`    since it was asked: ${line}`);
        }
        return;
      }
      if (rest[0] === 'show') {
        const id = words()[1];
        if (!id) throw new Error('Which question? node src/cli.mjs ask-owner show <id> (ask-owner list shows the open ones)');
        const { findQuestion } = await import('./decisions.mjs');
        const q = findQuestion(id);
        if (!q) throw new Error(`Question ${id} not found (ask-owner list shows the open ones).`);
        console.log(`#${q.id}  ${String(q.at ?? '').slice(0, 16).replace('T', ' ')}  ${q.project ?? '-'}  level ${q.level ?? '?'}  ${q.status}: ${q.question} ${choices(q)}`);
        if (q.context) console.log(`Context: ${q.context}`);
        const link = q.link ? [q.link.plan ? `item #${q.link.plan}` : '', q.link.run ? `run ${q.link.run}` : '', q.link.pr ?? ''].filter(Boolean).join(', ') : '';
        if (link) console.log(`About: ${link}`);
        const when = at => String(at ?? '').slice(0, 16).replace('T', ' ');
        if (q.answered_at) console.log(`The owner's answer (${when(q.answered_at)}): ${q.answer ?? '(none of the options)'}${q.note ? `; wrote: ${q.note}` : ''}`);
        if (q.closed) console.log(`Closed (${when(q.closed.at)}, by ${q.closed.by ?? '?'}): ${q.closed.reason ?? ''}`);
        return;
      }
      if (['edit', 'close'].includes(rest[0])) {
        // Its own questions: never another agent's to change. The owner answers or discards them on their cards.
        if (process.env.CHIEFMATE_SESSION && !process.env.CHIEFMATE_MANAGER) throw new Error("Only the manager edits or closes its questions: tell it with \"chat say\".");
        const id = words()[1];
        if (!id) throw new Error(`Which question? node src/cli.mjs ask-owner ${rest[0]} <id> (ask-owner list shows them)`);
        if (rest[0] === 'close') {
          const done = await api('/api/ask-owner', { action: 'close', id, reason: option('--reason'), by: 'manager' });
          console.log(`Question #${done.question.id} closed, on record: ${done.question.closed.reason}`);
          if (done.request) console.log(`Request #${done.request.id} waits for your answer again (node src/cli.mjs request ${done.request.id} hold|ask-owner|forward|in-progress|reject): only the owner's answer approves it.`);
          return;
        }
        const { question: q, changed } = await api('/api/ask-owner', { action: 'edit', id, question: option('--question'), ...told, plan: option('--plan'), by: 'manager' });
        console.log(`Question #${q.id} changed (${changed.join(', ')}): ${q.question} ${choices(q)}`);
        return;
      }
      const question = words()[0];
      if (!question) throw new Error('Which question? node src/cli.mjs ask-owner "<question>" --context "<explanation>" --options "Yes|No|Wait"');
      // A single word is a subcommand mistyped, not a question ("ask-owner show 35" made a card called "show"): refused.
      if (!/\s/.test(question.trim()) && !question.includes('?')) {
        throw new Error(`"${clip(question, 40)}" is not a question. Use: ask-owner "<question>" --context "<explanation>" --options "Yes|No|Wait" | list | show <id> | edit <id> | close <id>`);
      }
      const q = (await api('/api/ask-owner', { question, ...told, plan: option('--plan'), run: option('--run'), pr: option('--pr'), todo: has('--todo') })).question;
      console.log(`Question #${q.id} is waiting for the owner in the app: ${q.question} ${choices(q)}`);
      console.log('The answer comes back to you as "owner_decided" news. Do not ask it again in the conversation: one line pointing to the card.');
      return;
    }
    case 'plan':
      await planCommand();
      return;
    case 'request':
      await requestCommand();
      return;
    case 'radar':
      await radarCommand();
      return;
    case 'cancel':
      console.log((await api('/api/cancel', { id: rest[0] })).status);
      return;
    case 'queue':
      await queueCommand();
      return;
    case 'edit':
      await editCommand();
      return;
    case 'guide':
      await guideCommand();
      return;
    case 'retry':
      await retryCommand();
      return;
    case 'gap':
    case 'gaps':
      await gapCommand();
      return;
    case 'remind':
    case 'reminders':
      await remindCommand();
      return;
    case 'message-box': {
      // The message boxes (src/messagebox.mjs): "send" writes through one (the manager's), "log" prints its
      // conversation, "check" reads them now, "sound" plays the sound.
      const [action, ...rest] = words();
      const boxes = await import('./messagebox.mjs');
      const boxTurn = process.env.CHIEFMATE_BOX_TURN;
      const protectedTurn = !!(boxTurn || process.env.CHIEFMATE_MANAGER_TURN);
      const request = async fields => {
        if (!boxTurn || !process.env.CHIEFMATE_MANAGER || process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) {
          throw new Error('Only an active manager conversation with a message box may use this command.');
        }
        try {
          return (await api('/api/manager/box', { action, ...fields }, { boxTurn })).result;
        } catch (error) {
          if (action === 'send' && (error.cause || error instanceof SyntaxError || error instanceof TypeError)) {
            throw new Error('Delivery unconfirmed. Check message-box log and verify delivery before any retry.');
          }
          throw error;
        }
      };
      if (action === 'sound') {
        const { playSound } = await import('./sound.mjs');
        console.log(playSound(rest[0] ?? 'uh-oh', { root: ROOT }) ? 'Playing.' : 'No sound here (not Windows, away, or "off").');
        return;
      }
      if (action === 'send') {
        // Only the manager writes to someone outside (and the owner, at their terminal): never a step nor a live session.
        if (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) throw new Error('Only the manager writes through a message box: tell the manager what to say (node src/cli.mjs chat say "<message>").');
        const [box, text] = rest.length > 1 ? rest : [null, rest[0]];
        if (!text) throw new Error('Use: node src/cli.mjs message-box send [<box>] "<text>" [--project <id>] [--pr <n>]');
        const message = { box, text, project: option('--project') ?? null, pr: option('--pr') ?? null };
        const r = protectedTurn ? await request(message) : await boxes.sendMessage({ ...message, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
        console.log(boxes.sentText(r));
        if (!r.ok) process.exitCode = 1;
        return;
      }
      if (action === 'log') {
        const [first, second] = rest;
        const countOnly = /^\d+$/.test(first ?? '');
        const n = Number(countOnly ? first : second) || 20;
        const query = { box: countOnly ? null : first, count: n };
        const { messages, name } = protectedTurn ? await request(query) : boxes.boxLog(query);
        if (!messages.length) return console.log(`Nothing in ${name}'s conversation yet.`);
        for (const m of messages) {
          const head = [formatDateTime(m.at), m.dir === 'out' ? `${m.by === 'owner' ? 'the owner' : 'the manager'} → ${name}${m.uncertain ? ' (delivery unconfirmed)' : m.ok ? '' : ' (NOT sent)'}` : `${m.from} → you`, m.project, m.pr ? `#${m.pr}` : ''].filter(Boolean).join(' · ');
          console.log(`[${head}]\n${m.text}\n`);
        }
        return;
      }
      if (action !== 'check') throw new Error('Use: node src/cli.mjs message-box send [<box>] "<text>" [--project <id>] [--pr <n>] | log [<box>] [<n>] | check [<box>] | sound [<file.wav>]');
      const only = rest[0] ?? null;
      const count = protectedTurn ? await request({ box: only }) : (await boxes.checkBoxes({ force: true, only })).length;
      console.log(count ? `${count} new message(s), told to the manager.` : 'No new message.');
      return;
    }
    case 'project-memory': {
      // The memory of a project with no team lead, kept by the manager (src/leads.mjs, addMemoryLine); a lead keeps its
      // project's own. Anyone reads it; the manager and the owner write it.
      const [first, second, ...more] = words();
      const action = ['add', 'remove', 'show'].includes(first) ? first : 'show';
      const project = action === 'show' && first !== 'show' ? first : second;
      if (process.env.CHIEFMATE_REVIEW_TURN) {
        if (action === 'show') {
          const memory = await codexReviewRecord({ action: 'show-memory', project });
          return console.log(memory.split('\n').filter(l => l.trim()).map((l, i) => (i + 1) + '. ' + l).join('\n') || 'No project memory.');
        }
        if (action === 'remove') {
          const gone = await codexReviewRecord({ action: 'remove-memory', project, id: more[0] ?? option('--line') });
          if (!gone) throw new Error('No such memory line.');
          return console.log('Removed: ' + gone);
        }
        const saved = await codexReviewRecord({ action: 'add-memory', project, text: more.join(' ') });
        return console.log(saved.added ? 'Recorded in the project memory.' : 'Already recorded.');
      }
      const leads = await import('./leads.mjs');
      const config = loadConfig();
      if (!project || !config.projects?.[project]) throw new Error('Use: node src/cli.mjs project-memory <project> | project-memory add <project> "<decision or fact>" [--source "<where from>"] | project-memory remove <project> <n>');
      if (action === 'show') {
        const lines = leads.readMemory(project).split('\n').filter(l => l.trim());
        console.log(lines.map((l, i) => `${String(i + 1).padStart(3)}. ${l}`).join('\n') || `${project} has no memory yet.`);
        return;
      }
      // The manager's own final review of a run of the project writes it too, as the manager (leads.reviewKeepsMemory).
      const review = !process.env.CHIEFMATE_MANAGER && leads.reviewKeepsMemory(project, readRun);
      if ((process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER && !review) crewRefused('Only the manager or the owner writes the project memory: say it in your report.');
      const reviewer = review ? process.env.CHIEFMATE_RUN : null;
      if (action === 'remove') {
        const gone = await writeRecord({ action: 'remove-memory', project, id: more[0] ?? option('--line') }, reviewer);
        if (!gone) throw new Error(`No line ${more[0] ?? ''} in the memory of ${project}: project-memory ${project} lists them.`);
        console.log(`Removed: ${gone}`);
        return;
      }
      const r = await writeRecord({ action: 'add-memory', project, text: more.join(' '), source: option('--source') }, reviewer);
      console.log(r.added ? `Recorded in the memory of ${project} (${r.chars} characters); every step of it reads it.` : 'That is already in the memory.');
      return;
    }
    case 'decisions':
    case 'decision': {
      // The owner's decisions (src/memory.mjs, the first drawer of the crew's memory): anyone reads them; the manager and
      // the owner write them here, the crew from its memory block.
      const memory = await import('./memory.mjs');
      const config = loadConfig();
      const [first, ...more] = words();
      const action = ['add', 'remove'].includes(first) ? first : 'list';
      // --project names one project or several, comma-separated: a decision that holds in some projects only.
      const projects = (option('--project') ?? '').split(',').map(s => s.trim()).filter(Boolean);
      const unknown = projects.filter(p => !config.projects?.[p]);
      if (unknown.length) throw new Error(`Unknown project: ${unknown.join(', ')}`);
      if (action === 'list') {
        const lines = memory.readDecisions(null).split('\n').filter(l => l.trim());
        const shown = lines.map((l, i) => [i + 1, l]).filter(([, l]) => !projects.length || projects.some(p => memory.holdsIn(l, p)));
        console.log(shown.map(([n, l]) => `${String(n).padStart(3)}. ${l}`).join('\n') || 'No decision recorded yet.');
        return;
      }
      if ((process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER) crewRefused('Only the manager or the owner writes the decisions here: a crew member records one in its memory block ("decision:").');
      if (action === 'remove') {
        const gone = await writeRecord({ action: 'remove-decision', id: more[0] });
        if (!gone) throw new Error(`No decision ${more[0] ?? ''}: decisions lists them.`);
        console.log(`To the archive: ${gone}`);
        return;
      }
      if (!more.join(' ').trim()) throw new Error('Use: node src/cli.mjs decision add "<the decision, with the owner\'s words>" [--project <id>[,<id>...]] [--source "<where from>"]');
      const source = option('--source');
      const r = await writeRecord({ action: 'add-decision', projects, text: more.join(' '), source });
      console.log(r.added ? `Recorded for ${projects.join(', ') || 'every project'}: every crew member there reads it.` : 'That decision is already recorded.');
      return;
    }
    case 'check': {
      // The daily check (src/dailycheck.mjs), now: what it would bring with the morning summary.
      const { dailyCheck } = await import('./dailycheck.mjs');
      console.log((await dailyCheck(loadConfig())) || 'Nothing left standing: the daily check has no point now.');
      return;
    }
    case 'resume':
      console.log((await api('/api/resume', { id: rest[0], ignoreLimits: has('--ignore-limits'), ...(process.env.CHIEFMATE_MANAGER ? { by: 'manager' } : {}) })).status);
      return;
    case 'costs': {
      const manager = !!process.env.CHIEFMATE_MANAGER;
      // The consumption by purpose, area, project or agent (src/consumption.mjs): shares and plan points, never money,
      // so the crew may read it too.
      if (has('--by')) {
        const by = option('--by');
        const days = option('--days') ?? 7;
        const { accountSamples, consumption, consumptionTable, spendSince } = await import('./consumption.mjs');
        const { listAccounts } = await import('./accounts.mjs');
        const config = loadConfig();
        const reach = Date.now() - (Number(days) + 7) * 86_400_000; // a week more: the windows that began before the period
        const purposes = option('--purpose')?.split(',').map(p => p.trim()).filter(Boolean) ?? null;
        const result = consumption({ by, days, purposes, entries: Number.isFinite(reach) ? spendSince(reach, { runs: listRuns() }) : [], samples: Number.isFinite(reach) ? accountSamples(config, reach) : {} });
        if (has('--json')) return console.log(JSON.stringify(result, null, 2));
        console.log(consumptionTable(result, Object.fromEntries(listAccounts(config).map(a => [a.id, a.name]))));
        return;
      }
      if (forAgent() && !manager) throw new Error("Project costs are available to the owner and the manager.");
      const { changeExpense, projectCosts } = await import('./costs.mjs');
      const { projects } = loadConfig();
      const project = option('--project');
      const weeks = option('--weeks');
      if ((has('--project') && (!project || project.startsWith('--'))) || (has('--weeks') && weeks == null)) {
        throw new Error('Provide an ID after --project and a number after --weeks.');
      }
      let result;
      if (rest[0] === 'add' || rest[0] === 'remove') {
        const fields = { id: rest[1], project, name: option('--name'), amount: option('--amount'),
          currency: option('--currency'), frequency: option('--frequency'), due: option('--due') };
        result = process.env.CHIEFMATE_MANAGER_TURN
          ? await writeRecord({ action: rest[0] + '-expense', ...fields })
          : changeExpense({ action: rest[0], ...fields }, { projects, by: manager ? 'manager' : 'owner' });
      } else if (process.env.CHIEFMATE_MANAGER_TURN) {
        result = await managerRecord({ action: 'read-costs', project, weeks });
      } else {
        const { listSessions } = await import('./sessions.mjs');
        result = projectCosts({ projects, project, weeks, sessions: listSessions() });
      }
      console.log(JSON.stringify(result, null, 2));
      break;
    }
    case 'deliveries': {
      const project = option('--project');
      if (project && !Object.hasOwn(loadConfig().projects ?? {}, project)) throw new Error('Project not found.');
      const query = new URLSearchParams({ ...(project ? { project } : {}), ...(has('--new') ? { new: '1' } : {}) });
      const view = await apiOr(`/api/deliveries${query.size ? `?${query}` : ''}`, undefined, async () => {
        const { localDeliveries } = await import('./deliveries.mjs');
        return localDeliveries({ project, onlyNew: has('--new') });
      });
      if (!view.entries.length) console.log(has('--new') ? 'No new delivery.' : 'No delivery yet.');
      for (const e of view.entries) {
        console.log(`${e.status === 'new' ? 'NEW ' : '    '}${e.project}  ${e.type ?? 'file'}  ${e.title}  ${e.date ? formatDateTime(e.date) : '-'}  ${e.by.length ? e.by.join(', ') : '-'}  [${e.path ?? e.run}]${e.aside ? `  (set aside: ${e.aside})` : ''}`);
        // its brief first, then where it leads
        for (const line of e.brief?.lines ?? []) console.log(`      ${line}`);
        const links = [e.links?.pr, e.links?.branch ? `branch ${e.links.branch}${e.links.branchAt ? ` in ${e.links.branchAt}` : ''}` : '', e.links?.run ? `run ${e.links.run}${e.state ? ` (${e.state})` : ''}` : ''].filter(Boolean);
        if (links.length) console.log(`      -> ${links.join('  ')}`);
        for (const c of e.compare ?? []) console.log(`      before/after (${c.kind}): ${c.ref?.path ?? c.path}`);
      }
      return;
    }
    case 'history':
      for (const r of listRuns().slice(0, Number(rest[0]) || 10)) {
        console.log(`${formatDateTime(r.created)}  ${r.status.padEnd(9)} ${work(r).padStart(10)}  ${r.title} [${r.id}]${r.pullRequest ? `  ${r.pullRequest}` : ''}`);
      }
      return;
    case 'report': {
      const run = readRun(rest[0]);
      if (!run) throw new Error('Run not found.');
      console.log(`# ${run.title} (${run.status})\n${run.summary ? `${run.summary}\n` : ''}${run.result ?? ''}${run.pullRequest ? `\nPull request: ${run.pullRequest}` : ''}\n`);
      // Its approval: the level, or who reviews it when someone else reviews and merges the project's work.
      const config = loadConfig();
      const byOther = config.projects?.[run.project]?.merge_by_owner === false;
      const { awaitsSend } = await import('./pushes.mjs');
      const other = awaitsSend(config, run) ? "not sent yet: someone else reviews this project's work (merge_by_owner false), and it reaches them only once the owner allows the send on its card"
        : 'reviewed by someone else (merge_by_owner false): no level, nothing for the owner to approve';
      console.log(`Approval: ${byOther ? other : run.level ? `level ${run.level}` : 'no level given'}\n`);
      if (run.outcome) console.log(`${outcomeMarkdown(run.outcome, run.outcome.lang)}\n`);
      const { effortChangeLine, runEffortChanges } = await import('./effort.mjs');
      const changes = runEffortChanges(run).map(e => `- ${effortChangeLine(e)}`);
      if (changes.length) console.log(`Effort changed during the run:\n${changes.join('\n')}\n`);
      const { runArea, stepUsageLine } = await import('./consumption.mjs');
      if (runArea(run)) console.log(`Area: ${runArea(run)}\n`);
      for (const step of stepsOf(run)) {
        // what the step consumed (tokens, cache, context, compactions, subagents, resumptions), for the crew too
        const usage = stepUsageLine(step);
        console.log(`## ${step.agent} (${step.status}, ${formatDuration(step.durationMs)}, ${step.model ?? ''}${step.started && 'effort' in step ? `, effort ${step.effort ?? 'default'}` : ''})\n${usage ? `${usage}\n\n` : ''}${fullReport(step) || step.error || '(no report)'}\n`);
      }
      return;
    }
    case 'context': {
      const { readdirSync, readFileSync } = await import('node:fs');
      const { runDir } = await import('./store.mjs');
      if (!rest[0] || !readRun(rest[0])) throw new Error('Run not found. Use: context <id> [step]');
      const dir = runDir(rest[0]);
      const prefix = rest[1] ? `${String(Number(rest[1])).padStart(2, '0')}-` : '';
      const files = readdirSync(dir).filter(f => f.endsWith('.context.md') && f.startsWith(prefix)).sort();
      if (!files.length) throw new Error('No context recorded for this run or step (runs from before this version have none).');
      for (const f of files) console.log(`${readFileSync(`${dir}/${f}`, 'utf8')}\n`);
      return;
    }
    case 'project-context': {
      // Put together here, from the settings, the same way the runs do (src/context.mjs): nothing runs or opens.
      const { contextText, projectContext } = await import('./context.mjs');
      const [project, member] = rest.filter(x => !x.startsWith('--'));
      if (!project) throw new Error('Which project? node src/cli.mjs project-context <project> [member]');
      const context = projectContext(loadConfig(), project, { member: member ?? null });
      console.log(has('--json') ? JSON.stringify(context, null, 2) : contextText(context, { full: !has('--short') }));
      return;
    }
    case 'project-rules': {
      // Read here from the settings and the prompt builder (src/rules.mjs): nothing runs or changes. A step or a live
      // session reads only its own project's, as with "instructions": another project's may be a sensitive one's.
      const { allRules, projectRules, rulesText, sourceText } = await import('./rules.mjs');
      const config = loadConfig();
      let [project] = rest.filter(x => !x.startsWith('--'));
      const agent = process.env.CHIEFMATE_MANAGER ? null : process.env.CHIEFMATE_RUN ? 'step' : process.env.CHIEFMATE_SESSION ? 'session' : null;
      if (agent) {
        const own = agent === 'step' ? readRun(process.env.CHIEFMATE_RUN)?.project : (await import('./sessions.mjs')).readSession(process.env.CHIEFMATE_SESSION)?.project;
        if (!own) throw new Error(`A ${agent === 'step' ? 'step' : 'live session'} reads only its own project's standing rules, and this one has no project.`);
        if (project && project !== own) throw new Error(`A ${agent === 'step' ? 'step' : 'live session'} reads only its own project's standing rules: node src/cli.mjs project-rules ${own}`);
        project = own;
      }
      if (project) {
        const r = projectRules(config, project);
        if (!r) throw new Error(`Unknown project: ${project}. node src/cli.mjs project-rules [<project>]`);
        const { docsIndex } = await import('./worknow.mjs');
        const { WORKSPACES } = await import('./util.mjs');
        const dir = r.docs ? path.join(WORKSPACES, '.library', ...r.docs.split('/').filter(Boolean)) : null;
        const index = dir ? docsIndex(dir).index : null; // null when the copy has no such folder
        console.log(rulesText(r, { docsIndex: index }));
        return;
      }
      const rules = allRules(config);
      for (const r of rules) console.log(`${r.id}: ${r.digest} (from ${sourceText(r)})`);
      const none = Object.keys(config.projects ?? {}).filter(id => !rules.some(r => r.id === id));
      if (!rules.length) console.log('No active project has standing rules.');
      if (none.length) console.log(`Without standing rules on the line (none set, or set aside): ${none.join(', ')}.`);
      return;
    }
    case 'needs-you':
      await needsYou();
      return;
    case 'say': {
      // A line for the agent's speech bubble (src/speech.mjs): only a step of a run speaks.
      if (!process.env.CHIEFMATE_RUN) throw new Error('say is for a step of a Chiefmate run (CHIEFMATE_RUN is not set).');
      const said = await api('/api/say', { run: process.env.CHIEFMATE_RUN, step: process.env.CHIEFMATE_STEP, text: words().join(' ') });
      console.log(`Shown in your speech bubble: "${said.text}"`);
      return;
    }
    case 'session':
      await sessionCommand();
      return;
    case 'terminal':
      await terminalCommand();
      return;
    case 'session-run': {
      // Inside the session's window (see src/sessions.mjs).
      const { runSession } = await import('./sessions.mjs');
      await runSession(rest[0]);
      return;
    }
    case 'dev': {
      const projects = await import('./projects.mjs');
      const [first, second] = rest.filter(x => !x.startsWith('--'));
      const stop = first === 'stop';
      const id = stop ? second : first;
      if (!id) throw new Error('Which project? node src/cli.mjs dev <project> | dev stop <project>');
      const body = { project: id, action: stop ? 'stop' : 'start', dryRun: has('--dry-run') };
      const local = () => (stop ? projects.stopDev(id, body) : projects.startDev(id, body));
      const r = await apiOr('/api/project/dev', body, local);
      if (r.dryRun && !stop) console.log(`Would run, in a window of its own:\n  ${r.command}\nin ${r.cwd}`);
      else if (r.dryRun) console.log(r.pids.length ? `Would stop the window process(es) ${r.pids.join(', ')} and everything under them.` : 'Nothing running.');
      else if (stop) console.log(r.stopped ? 'Development environment stopped.' : 'Nothing running.');
      else console.log(`Development environment starting (${r.window === 'terminal' ? 'Windows Terminal' : 'PowerShell'}): ${r.command}, in ${r.cwd}`);
      return;
    }
    case 'dev-run': {
      // Inside the development environment's window, or in the background with "--background" (see src/projects.mjs).
      const { runDev } = await import('./projects.mjs');
      await runDev(rest[0], rest[1], { background: rest.includes('--background') });
      return;
    }
    case 'prompts-sync': {
      const { syncPrompts } = await import('./promptsync.mjs');
      const status = await apiOr('/api/prompts-sync', {}, () => syncPrompts());
      if (!status.ok) throw new Error(status.error);
      if (status.source === 'library') {
        const c = status.commit;
        console.log(`Prompt builder: the library's copy updated (${status.bytes} bytes).${c ? ` Last change ${formatDateTime(c.date)}${c.approximate ? ' or earlier' : ''}: ${c.subject} (${c.hash.slice(0, 7)}).` : ''}`);
      } else if (status.source === 'google') console.log(`Prompt builder copied from Google Docs at ${formatDateTime(status.synced_at)} (${status.bytes} bytes).`);
      else console.log(`Prompt builder: the file on this computer read again (${status.bytes} bytes).`);
      return;
    }
    case 'limits': {
      const map = { '--window-5h': 'pause_at_5h_window', '--start-5h': 'start_at_5h_window', '--plan-week': 'pause_at_plan_week' };
      // "off": the start share is the pause itself
      const value = o => (o === '--start-5h' && String(option(o)).trim().toLowerCase() === 'off' ? null : Number(option(o)));
      const changes = Object.fromEntries(Object.entries(map).filter(([o]) => option(o) !== undefined).map(([o, key]) => [key, value(o)]));
      if (Object.keys(changes).length) {
        try {
          await api('/api/limits', changes);
        } catch {
          const config = loadConfig();
          config.limits = { ...config.limits, ...changes };
          saveConfig(config);
        }
      }
      console.log(JSON.stringify(loadConfig().limits, null, 2));
      return;
    }
    case 'ram': {
      const machine = await import('./machine.mjs');
      const c = await apiOr('/api/computer', null, async () => (await machine.processes(0), machine.computer()));
      const { formatBytes } = machine;
      const state = { agent: 'crew at work', running: 'running on this computer', session: 'live session', queued: 'in the queue', stopped: 'stopped' };
      console.log(`Free memory: ${Math.round((c.memory.free / c.memory.total) * 100)}% (${formatBytes(c.memory.free)} of ${formatBytes(c.memory.total)})`);
      console.log(`Chiefmate itself: ${formatBytes(c.chiefmate.ram)}`);
      if (!c.supported) console.log("The projects' processes are read on Windows only.");
      if (c.error) console.log(`Couldn't read the processes: ${c.error}`);
      for (const p of c.projects) {
        console.log(`${p.id.padEnd(16)} ${state[p.state].padEnd(25)} ${formatBytes(p.ram).padStart(8)}  ${p.processes.length} process(es)`);
        for (const x of p.processes) console.log(`    ${String(x.pid).padStart(6)} ${formatBytes(x.ram).padStart(8)}  ${x.name}${x.crew ? ' (crew)' : ''}${x.session ? ' (session)' : ''}${x.guarded ? ' (kept)' : ''}  ${x.command}`);
      }
      return;
    }
    case 'merge': {
      // Never from a step of a run: only the owner authorizes a merge, from the app or through the manager.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('The crew never merges: only the owner authorizes a merge.');
      if (has('--pr')) {
        if (process.env.CHIEFMATE_SESSION && !process.env.CHIEFMATE_MANAGER) throw new Error('A live session never merges its pull request: the owner does, or the manager on their yes.');
        const pr = option('--pr');
        if (!pr || pr.startsWith('--')) throw new Error('Which pull request? node src/cli.mjs merge --pr <account>/<repository>#<n> [--yes --head <commit>]');
        // What its card says, in the manager's words: nothing is merged.
        if (['--recommend', '--summary', '--level'].some(has)) {
          if (has('--yes')) throw new Error('Write what its card says (--recommend, --summary, --level) or merge it (--yes), not both at once.');
          const p = await api('/api/merge', { pr, describe: true, summary: option('--summary'), recommend: option('--recommend'), level: option('--level'), by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
          console.log(`Its card in Needs you now says it: ${p.url}\n${[p.note.summary, p.note.recommend ? `Recommendation: ${p.note.recommend}` : '', `Level ${p.note.level ?? '?'}`].filter(Boolean).join('\n')}\nNothing was merged.`);
          return;
        }
        if (!has('--yes')) {
          const m = await api('/api/merge', { pr, preview: true });
          console.log(`${m.title}, project ${m.project}\nPull request: ${m.url}\nBranch ${m.branch} into ${m.base}: ${m.files} file(s), +${m.additions} -${m.deletions}`);
          const { total, failed, pending } = m.checks;
          console.log(!total ? 'It has no checks on GitHub.' : failed || pending ? `Checks on GitHub: ${failed} failed, ${pending} still going, of ${total}.` : 'The checks on GitHub passed.');
          console.log('Nobody of the crew reviewed it: it is no run of Chiefmate.');
          console.log(`Nothing was merged. Only with the owner's explicit yes for this pull request: node src/cli.mjs merge --pr ${m.url} --yes --head ${m.head.slice(0, 12)} --owner-said "<their words for it, as written>"`);
          return;
        }
        const m = await api('/api/merge', { pr, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner', head: option('--head') ?? '', ownerSaid: option('--owner-said') ?? null });
        console.log(`Merged: ${m.url} (${m.branch} into ${m.base}). Its branch stays on GitHub.`);
        if (m.copies?.done?.length) console.log(`Updated after the merge: ${m.copies.done.join(', ')}.`);
        if (m.copiesNote) console.log(`Not updated: ${m.copiesNote}`);
        return;
      }
      const id = rest[0];
      if (!id || id.startsWith('--')) throw new Error('Which run? node src/cli.mjs merge <id> [--yes], or merge --pr <account>/<repository>#<n> [--yes --head <commit>]');
      if (!has('--yes')) {
        const m = await api('/api/merge', { run: id, preview: true });
        console.log(`${m.title} [${m.run}], project ${m.project}`);
        console.log(m.kind === 'pr' ? `Pull request: ${m.url}` : `Branch ${m.branch} into ${m.base}, in ${m.dir} (nothing is sent to GitHub)`);
        console.log(m.failedChecks ? `${m.failedChecks} check(s) failed.` : 'The checks passed.');
        console.log(m.verdict ? `${m.verdictBy === 'lead' ? "The team lead's verdict (delegated review)" : "Review's verdict"}${m.byOther ? ', an opinion for whoever reviews it' : ''}:\n${m.verdict}` : 'No review verdict was found.');
        if (m.byOther) console.log(m.toSend ? "Someone else reviews and merges this project's work (merge_by_owner false), and this delivery has not gone to GitHub yet: it reaches them only once the owner allows the send on its card (Send pushes the branch and opens the pull request). It is neither the owner's nor yours to merge."
          : "Someone else reviews and merges this project's work (merge_by_owner false): it is neither the owner's nor yours to merge. It settles by itself once merged or closed on GitHub.");
        console.log(Number(m.level) === 1 ? "Nothing was merged. Level 1: add --yes on the standing authorization the owner gave you for level 1 work."
          : `Nothing was merged. ${m.level ? `Level ${m.level}` : 'No level'}: add --yes only with the owner's explicit yes for this run, quoting their words with --owner-said "<their words, as written>".`);
        return;
      }
      const m = await api('/api/merge', { run: id, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner', savePending: has('--save-pending'), ownerSaid: option('--owner-said') ?? null });
      if (m.discarded || m.merged.by === 'outside') {
        console.log(m.discarded ? `Local branch deleted: ${m.branch}.` : `Branch already merged: ${m.branch}.`);
        return;
      }
      console.log(m.kind === 'pr' ? `Merged: ${m.url}.` : `Merged: ${m.branch} into ${m.base}, in ${m.dir}. Nothing was sent to GitHub.`);
      if (m.savedNote) console.log(m.savedNote);
      if (m.copies?.done?.length) console.log(`Updated after the merge: ${m.copies.done.join(', ')}.`);
      if (m.copiesNote) console.log(`Not updated: ${m.copiesNote}`);
      return;
    }
    case 'calls': {
      // The owner's open calls, for the manager (src/needs.mjs). Never from a step: a step asks with needs-you.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('A step of a run never answers or parks the calls to the owner: ask with needs-you.');
      const [action = 'list', run, request] = rest.filter((x, i) => !x.startsWith('--') && !['--owner-said', '--resolved', '--as', '--level'].includes(rest[i - 1]));
      if (action === 'list') {
        const { calls } = await api('/api/calls', { action: 'list' });
        if (!calls.length) console.log('No open call to the owner.');
        const mark = c => (c.parked ? ' [parked]' : c.deferred ? ' [left for later by the owner; the step goes on]' : c.waiting ? '' : ' [the step goes on]');
        for (const c of calls) console.log(`${c.run} ${c.id}  ${c.at.slice(0, 16).replace('T', ' ')}  ${c.project}: ${c.title}${mark(c)}\n    ${c.options ? `${clip(c.what, 500)} (options: ${c.options.join(' | ')})` : clip(c.what, 500)}`);
        return;
      }
      if (!run) throw new Error('Which run? node src/cli.mjs calls done|park <run> [<request>]');
      if (action === 'done') {
        if (!process.env.CHIEFMATE_MANAGER) throw new Error('Only the manager, in its conversation, marks a call done on the owner\'s word. You can click "I did it" in the app.');
        const usage = 'node src/cli.mjs calls done <run> <request> --owner-said "<the owner\'s words, as written to you>" | --resolved "<what you did or decided>" --as data|action|choice [--level 1]';
        if (!request || !option('--owner-said') === !option('--resolved')) throw new Error(usage);
        if (option('--resolved')) {
          // Settled by the manager itself: data it has, an action it did, a level 1 choice within the run (src/needs.mjs).
          const settled = await api('/api/calls', { action: 'done', run, id: request, resolved: option('--resolved'), as: option('--as'), level: option('--level'), by: 'manager' });
          console.log(`Call ${settled.id} of run ${settled.run} settled by you (${settled.resolved.as}): "${settled.resolved.what}". It left the owner's call bar; tell the owner in one line.`);
          return;
        }
        const done = await api('/api/calls', { action: 'done', run, id: request, ownerSaid: option('--owner-said'), by: 'manager' });
        console.log(`Call ${done.id} of run ${done.run} marked done on the owner's word: "${done.ownerSaid}".`);
        return;
      }
      if (action === 'park') {
        const parked = await api('/api/calls', { action: 'park', run, id: request ?? null, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
        console.log(parked.already ? `Run ${parked.run} is already parked.` : `Run ${parked.run} parks at a safe point, waiting for the owner (call ${parked.request}); its project's next run takes the turn, and it resumes first once the owner answers.`);
        return;
      }
      throw new Error('node src/cli.mjs calls [done <run> <request> --owner-said "..." | done <run> <request> --resolved "..." --as data|action|choice [--level 1] | park <run> [<request>]]');
    }
    case 'quarantine': {
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER && rest[0] === 'release') throw new Error('A step of a run never lifts a hold: the owner restores the file.');
      if (rest[0] === 'release') {
        if (!rest[1]) throw new Error('Which project? node src/cli.mjs quarantine release <project>');
        const r = await api('/api/quarantine', { action: 'release', project: rest[1], by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
        console.log(`The queue of ${r.project} goes on without waiting for ${r.file}.`);
        return;
      }
      const { holds } = await api('/api/quarantine', {});
      if (!holds.length) console.log('No project waits for a quarantined file.');
      for (const h of holds) console.log(`${h.project}: ${h.file} (${h.state}) since ${h.since.slice(0, 16).replace('T', ' ')}${h.run ? `, run ${h.run}` : ''}`);
      return;
    }
    case 'discard-delivery':
    case 'restore-delivery': {
      // The manager's discard of a local delivery nobody needs any more (src/merge.mjs, discardLocal): never the crew's.
      if ((process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION) && !process.env.CHIEFMATE_MANAGER) crewRefused('Only the manager or the owner sets a delivery aside.');
      const [run] = words();
      const restore = command === 'restore-delivery';
      if (!run || (!restore && !option('--reason'))) throw new Error('Use: node src/cli.mjs discard-delivery <run> --reason "<why>" [--replaced-by <run> | --owner-said "<the owner\'s words>"] | restore-delivery <run>');
      const r = await api('/api/delivery', { action: restore ? 'restore' : 'discard', run, reason: option('--reason') ?? null, replacedBy: option('--replaced-by') ?? null, ownerSaid: option('--owner-said') ?? null, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
      console.log(restore
        ? `${r.run} "${r.title}" (project ${r.project}) waits for the owner again: branch ${r.branch}${r.item ? `, item #${r.item}` : ''}.`
        : `${r.run} "${r.title}" (project ${r.project}) set aside: ${r.ground}. Its branch ${r.branch} stays; restore-delivery ${r.run} brings its card back.`);
      return;
    }
    case 'close-pr': {
      // Never from a step of a run: the crew doesn't close pull requests.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('The crew never closes pull requests.');
      const id = rest[0];
      const newer = option('--replaced-by');
      if (!newer) {
        // With nothing to replace it (src/decisions.mjs, closeUnreplaced): on the owner's say, checked by the server.
        const usage = 'node src/cli.mjs close-pr <run> | --pr <account>/<name>#<n> --reason "<the comment, as the owner would write it>" [--owner-said "<the owner\'s words, as written to you>"] [--ask | --yes]';
        const [run] = words();
        const manager = !!process.env.CHIEFMATE_MANAGER;
        if (!run === !option('--pr') || !option('--reason') || (has('--ask') && has('--yes'))) throw new Error(usage);
        if (has('--yes') && manager && !option('--owner-said')) throw new Error(`Only on the owner's own words (--owner-said), or ask them with --ask. ${usage}`);
        const c = await api('/api/close-pr', {
          run: run ?? null, pr: option('--pr') ?? null, reason: option('--reason'), ownerSaid: option('--owner-said') ?? null,
          preview: !has('--yes') && !has('--ask'), ask: has('--ask'), by: manager ? 'manager' : 'owner',
        });
        if (has('--ask')) {
          console.log(`Asked the owner on a card (question ${c.question.id}): "${c.question.question}". Its first option closes it; nothing is closed yet.`);
          return;
        }
        if (!has('--yes')) {
          console.log(`${c.title || c.url}${c.run ? ` [run ${c.run}]` : ''}, project ${c.project}: ${c.url}${c.already ? ' (already closed on GitHub: only settled here)' : ''}`);
          console.log(`Comment it gets on GitHub: ${c.comment}`);
          console.log(`Nothing was closed. Add --yes${manager ? ' with --owner-said "<their words>"' : ''} to close it; its branch ${c.branch || '-'} stays.`);
          return;
        }
        console.log(`Closed: ${c.url}${c.already ? ' (it was already closed on GitHub)' : ''}. Its branch stays; it can be reopened on GitHub.${c.run ? ` Run ${c.run} is marked discarded: its card left Needs you.` : ''}${manager ? ' Tell the owner in one line.' : ''}`);
        return;
      }
      if (!id || id.startsWith('--')) throw new Error('Which runs? node src/cli.mjs close-pr <run> --replaced-by <newer run> [--yes]');
      const c = await api('/api/close-pr', { run: id, replacedBy: newer, preview: !has('--yes'), by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
      if (!has('--yes')) {
        console.log(`${c.title} [${c.run}], project ${c.project}: ${c.url}`);
        console.log(`Replaced by ${c.newTitle} [${c.replacedBy}]: ${c.newUrl} (${c.why}).`);
        console.log('Nothing was closed. Add --yes to close it on GitHub with a comment naming the new one.');
        return;
      }
      console.log(`Closed: ${c.url}, replaced by ${c.newUrl}. Its branch stays; it can be reopened on GitHub.`);
      return;
    }
    case 'push': {
      // A branch goes at once; the main branch only in a project with "main_push": "card", once the owner allows it on
      // its card (src/decisions.mjs, pushBranch). Never from a step of a run.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('The crew never pushes: Chiefmate does that at the end of a run.');
      const [dir, branch] = words();
      if (!dir || !branch) throw new Error('Which folder and branch? node src/cli.mjs push <folder> <branch>');
      const { pushBranch } = await import('./decisions.mjs');
      const r = pushBranch({ dir, branch });
      if (r.pushed) {
        console.log(`Pushed ${r.pushed.branch} to ${r.pushed.repo}${r.main ? ' (the main branch, allowed once by the owner)' : ''}.`);
      } else {
        console.log(`${r.again ? 'Still waiting' : 'Waiting'} for the owner's card in the app: the main branch ${branch} of ${r.waiting?.repo ?? dir}. Nothing was sent.`);
        console.log('When the owner allows it ("push_allowed" news), run the same command again, once, within 30 minutes.');
      }
      return;
    }
    case 'open-pr': {
      // A local delivery sent as a pull request, only with the owner's OK: from its card, or in their own words to the
      // manager (src/localpr.mjs). Never from a step of a run, and never with an OK of the manager's own.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('The crew never pushes nor opens pull requests: Chiefmate does that at the end of a run.');
      const [id] = words();
      // On the owner's words, or its dry run: checked by Chiefmate's server, which reads their messages (src/localpr.mjs,
      // sendOnWords).
      if (['--owner-said', '--branch', '--repo', '--title', '--body-file', '--base'].some(o => option(o) !== undefined) || has('--dry-run')) {
        const usage = 'node src/cli.mjs open-pr <run> | --branch <name> --repo <account>/<name> --owner-said "<the owner\'s words, as written to you>" [--title "..."] [--body-file <file.md>] [--base <branch>] [--dry-run]';
        const dryRun = has('--dry-run');
        if (!dryRun && !process.env.CHIEFMATE_MANAGER) throw new Error('Only the manager, in its conversation, opens a pull request on the owner\'s words: click "Send and open the pull request" on the delivery\'s card, or look first with --dry-run.');
        if (!id === !option('--branch') || (!dryRun && !option('--owner-said'))) throw new Error(usage);
        const { previewText, readBodyFile } = await import('./localpr.mjs');
        const file = option('--body-file');
        const r = await api('/api/open-pr', {
          run: id ?? null, branch: option('--branch') ?? null, repo: option('--repo') ?? null, title: option('--title') ?? null, base: option('--base') ?? null,
          body: file ? readBodyFile(path.resolve(file)) : null, ownerSaid: option('--owner-said') ?? null, dryRun, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner',
        });
        if (r.dryRun) {
          console.log(previewText(r));
          return;
        }
        if (r.done !== 'pr_opened') throw new Error(`Not sent: ${r.why} Once the cause is fixed, run the same command again. Never force a push.`);
        console.log(`${r.reused ? 'The pull request already open for the branch was taken' : 'Opened'}: ${r.url}. The owner's OK is on record with their words. Tell the owner in one line, with its address. Never merge it.`);
        return;
      }
      if (!id) throw new Error('Which run? node src/cli.mjs open-pr <run>');
      const { sendWithOk } = await import('./localpr.mjs');
      const r = await sendWithOk(id, { config: loadConfig() });
      if (r.done !== 'pr_opened') throw new Error(`Not sent: ${r.why} The owner's OK stays recorded: try again once the cause is fixed. Never force a push.`);
      console.log(`${r.reused ? 'Sent; the pull request already open for the branch was taken' : 'Sent and opened'}: ${r.url}. Tell the owner in one line, with its address.`);
      return;
    }
    case 'follow-up': {
      if (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION || process.env.CHIEFMATE_CONSULT || process.env.CHIEFMATE_STEP) {
        throw new Error('Only the owner and manager can list follow-up work.');
      }
      const { managerFollowUp } = await import('./manager.mjs');
      const { planItems } = await import('./planning.mjs');
      const { openReminders } = await import('./reminders.mjs');
      console.log(managerFollowUp(loadConfig(), listRuns(), planItems(), openReminders(), { limit: Infinity }) || 'No manager follow-up pending.');
      return;
    }
    case 'pr-status': {
      const [project, number] = rest;
      if (!project || project.startsWith('-') || rest.length > 2 || (number !== undefined && !/^[1-9]\d{0,9}$/.test(number))) {
        throw new Error('Use: node src/cli.mjs pr-status <project> [number]');
      }
      const prTurn = process.env.CHIEFMATE_PR_TURN;
      const agent = forAgent() || process.env.CHIEFMATE_MANAGER_TURN || process.env.CHIEFMATE_BOX_TURN || prTurn;
      if (process.env.CHIEFMATE_RUN || process.env.CHIEFMATE_SESSION || process.env.CHIEFMATE_STEP || process.env.CHIEFMATE_CONSULT ||
          (agent && !(process.env.CHIEFMATE_MANAGER && prTurn))) {
        throw new Error('Only the local owner or an active Codex manager can read pull request status here.');
      }
      console.log(JSON.stringify(await api('/api/manager/pr-status', { project, number }, { prTurn, timeout: 20_000 }), null, 2));
      return;
    }
    case 'pr-link':
    case 'pr-accepted':
    case 'pr-wait': {
      // The follow-up of the deliveries someone else reviews (src/ongithub.mjs), the manager's; never from a step of a run.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('The crew never follows pull requests on GitHub: the manager does.');
      const by = process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner';
      const [first, second] = words();
      const clear = has('--clear');
      if (command === 'pr-accepted') {
        if (!first || second) throw new Error('Which pull request? node src/cli.mjs pr-accepted <pr | run> [--commit <sha> | --not | --clear]');
        const asPr = /github\.com|#|^[\w-]+\/[\w.-]+$/.test(first);
        const r = await api('/api/pr-accepted', { ...(asPr ? { pr: first } : { run: first }), commit: option('--commit') ?? null, not: has('--not'), clear, by });
        const what = !r.mark ? 'no mark: the reading of its closing decides again' : r.mark.accepted
          ? `accepted by the reviewer's own flow${r.mark.commit ? `, merge ${r.mark.commit}: merged once that commit is in its base branch on GitHub` : ': no merge commit given, so it stays accepted, still outside GitHub\'s main, until you give one'}`
          : 'not accepted: as GitHub says';
        console.log(`${r.url} (${r.state} on GitHub): ${what}.${r.reopened?.length ? ` Run(s) ${r.reopened.join(', ')}, settled from it before, open again to settle as marked.` : ''} It is read again at the next reading.`);
        return;
      }
      if (!first || (clear ? !!second : !second)) throw new Error(`node src/cli.mjs ${command} <run> <pr> | <run> --clear`);
      const r = await api(`/api/${command}`, { run: first, pr: second ?? null, clear, by });
      if (r.done === 'linked') console.log(`Run ${r.run} now follows ${r.url} (#${r.number}, ${r.state} on GitHub: "${r.title}"): its card shows that pull request's state, and its Send is gone.`);
      else if (r.done === 'unlinked') console.log(`Run ${r.run} no longer follows ${r.url ?? 'a pull request'}: its card offers its Send again, and the reading won't link it by itself.`);
      else if (r.done === 'waiting') console.log(`The send of run ${r.run} waits for ${r.url} (#${r.number}, ${r.state} on GitHub) to be in its base branch: the owner has no Send for it until then. You hear when it gets there.`);
      else console.log(`The send of run ${r.run} no longer waits for ${r.url}: it is the owner's again, under "To send", where it goes with your preview.`);
      return;
    }
    case 'repo-create': {
      // A private repository for a local folder, created at once (src/decisions.mjs, repoCreate).
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('The crew never creates repositories: ask the owner with needs-you.');
      const [name] = words();
      if (!name || !option('--from')) throw new Error('Which name and folder? node src/cli.mjs repo-create <name> --private --from <folder> [--description "<text>"]');
      const visibility = has('--public') || has('--internal') ? 'public' : has('--private') ? 'private' : '';
      const { repoCreate } = await import('./decisions.mjs');
      const r = repoCreate({ name, from: option('--from'), description: option('--description') ?? '', visibility });
      console.log(`Created the private repository ${r.created.repo} (${r.created.url}); ${r.created.dir} has it as "origin" and its branch ${r.created.branch} was sent.`);
      console.log(`Its main branch goes only through a merge from now on. For a project of Chiefmate in this folder, its "repository" setting can now be "${r.created.repo}".`);
      return;
    }
    case 'repo-archive':
    case 'repo-private':
    case 'repo-delete':
    case 'folder-trash': {
      // One of the owner's repositories archived, made private or deleted, or one of their folders moved to the Recycle
      // Bin: only once the owner allows it on its card (src/cleanup.mjs).
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) {
        crewRefused('The crew never archives, hides or deletes repositories, nor moves folders to the Recycle Bin: ask the owner with needs-you.');
      }
      const action = { 'repo-archive': 'archive', 'repo-private': 'private', 'repo-delete': 'delete', 'folder-trash': 'trash' }[command];
      const [target] = words();
      if (!target) throw new Error(action === 'trash' ? 'Which folder? node src/cli.mjs folder-trash "<the folder\'s full path>"' : `Which repository? node src/cli.mjs ${command} <account>/<name>`);
      const { cleanup, cleanupCommand, cleanupWhat } = await import('./cleanup.mjs');
      const r = cleanup({ action, target });
      if (r.done) {
        const name = action === 'trash' ? r.done.dir : r.done.repo;
        console.log({
          archive: `Archived ${name}: it is read-only on GitHub now. The owner can unarchive it any time in its settings on GitHub.`,
          private: `${name} is private now: only the owner and the collaborators they invite see it.`,
          delete: `Deleted ${name} from GitHub. The owner can restore it for 90 days (on GitHub: Settings, Repositories, Deleted repositories).`,
          trash: `Moved ${name} to the Recycle Bin: the owner can restore it from there until the Recycle Bin is emptied.`,
        }[action]);
      } else {
        console.log(r.changed
          ? `It changed since the owner's card, so nothing was done: that grant is spent, and a new card shows it as it is now (${cleanupWhat(r.request)}).`
          : `${r.again ? 'Still waiting' : 'Waiting'} for the owner's card in the app: ${cleanupWhat(r.request)}. Nothing was done.`);
        console.log(`When the owner allows it ("cleanup_allowed" news), run the same command again, once, within 30 minutes: ${cleanupCommand(r.request)}`);
      }
      return;
    }
    case 'power': {
      await powerCommand();
      return;
    }
    case 'reboot': {
      await rebootCommand();
      return;
    }
    case 'energy': {
      await energyCommand();
      return;
    }
    case 'away': {
      await awayCommand();
      return;
    }
    case 'focus':
    case 'project-pause':
    case 'project-resume':
      await steerCommand(command);
      return;
    case 'project-hibernate':
    case 'project-retire':
    case 'project-reactivate':
    case 'mission-suspend':
    case 'mission-resume':
    case 'hibernation-migrate':
      await standingCommand(command);
      return;
    case 'effort':
      await effortCommand();
      return;
    case 'agents':
      await agentsCommand();
      return;
    case 'instructions':
      await instructionsCommand();
      return;
    case 'audience':
      await audienceCommand();
      return;
    case 'update-check': {
      const u = await api('/api/update-check', {});
      if (!u.waiting) console.log(`Chiefmate ${(await api('/api/health')).version} is up to date.`);
      else console.log(`An approved update is waiting (${u.waiting} change(s)). ${updateLine(u)}`);
      return;
    }
    case 'update-now': {
      if (has('--interrupt-manager') && process.env.CHIEFMATE_MANAGER) throw new Error("The manager can't interrupt its own answer: run update-now without --interrupt-manager.");
      const s = await api('/api/state');
      if (s.update.installing) {
        if (has('--interrupt-manager')) await api('/api/update-now', { interruptManager: true });
        console.log(updateLine({ ...s.update, installing: { ...s.update.installing, interruptManager: s.update.installing.interruptManager || has('--interrupt-manager') } }));
        return;
      }
      const going = s.running ?? [];
      if (!has('--yes')) {
        console.log(s.update.waiting ? `An approved update is waiting (${s.update.waiting} change(s); run update-check first for the latest).` : 'No approved update was seen yet: update-now looks for one first.');
        if (!going.length) console.log('No run is going on.');
        else console.log(['These runs would pause at a safe point and resume after the restart:', ...going.map(r => `  ${r.title} [${r.id}], step ${r.step ?? '-'}: ${r.agent ?? 'preparing'}`)].join('\n'));
        if (s.manager.responding) console.log(`The manager is answering: the update waits for the answer to end${has('--interrupt-manager') ? ' (with --interrupt-manager, it is interrupted)' : ' (add --interrupt-manager to interrupt it)'}.`);
        if (s.update.browserWait) console.log('Updating now can close the browser while you sign in.');
        console.log('Nothing was done. Add --yes to update now.');
        return;
      }
      const u = await api('/api/update-now', { interruptManager: has('--interrupt-manager') });
      console.log(updateLine(u));
      return;
    }
    case 'stop-project': {
      const id = rest[0];
      if (!id) throw new Error('Which project? node src/cli.mjs stop-project <id> [--yes]');
      const machine = await import('./machine.mjs');
      const { processes } = await apiOr('/api/stop-project', { project: id, preview: true }, async () => ({ processes: await machine.stoppable(id) }));
      if (!processes.length) {
        console.log(`Nothing of ${id} to stop on this computer.`);
        return;
      }
      console.log(`${has('--yes') ? 'Stopping' : 'These would stop'}:`);
      for (const x of processes) console.log(`  ${String(x.pid).padStart(6)} ${machine.formatBytes(x.ram).padStart(8)}  ${x.name}  ${x.command}`);
      if (!has('--yes')) {
        console.log('Nothing was stopped. Add --yes to stop them.');
        return;
      }
      const pids = processes.map(x => x.pid);
      const { stopped } = await apiOr('/api/stop-project', { project: id, pids }, async () => ({ stopped: await machine.stopProject(id, pids) }));
      console.log(`Stopped ${stopped.length} process(es).`);
      return;
    }
    case 'reset-grant': {
      const { changeResets, planResets } = await import('./plan.mjs');
      const [action = 'list', ...given] = rest;
      // --account <id>: the Claude account the reset is of (src/accounts.mjs; the default one when not given)
      const args = given.filter((a, i) => a !== '--account' && given[i - 1] !== '--account');
      let list;
      if (action === 'list') list = planResets();
      else if (action === 'add') list = changeResets({ action, expires: args[0], note: args.slice(1).join(' '), account: option('--account') });
      else if (action === 'used' || action === 'remove') list = changeResets({ action, index: args[0] });
      else throw new Error('Use: reset-grant [list] | add <expires> ["<note>"] | used <n> | remove <n>');
      for (const g of list) {
        const status = g.used ? 'used' : g.available ? 'available' : 'expired';
        console.log(`${String(g.index).padStart(2)}. ${status.padEnd(9)} ${g.expires ? `expires ${formatDateTime(g.expires)}` : 'expiry unknown'}  account ${g.account}${g.note ? `  ${g.note}` : ''}${g.source === 'claude.ai' ? '  (read on claude.ai)' : ''}`);
      }
      if (!list.length) console.log('No free resets recorded.');
      return;
    }
    case 'accounts': {
      // "accounts confirm <id>": the manager's (or the owner's) confirmation of who is signed in to an account's folder
      // now (src/identity.mjs), through the running Chiefmate: it pins that identity and its crew's runs go on.
      if (words()[0] === 'confirm') {
        if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused("A step never confirms an account's sign-in: only the manager or the owner does.");
        if (process.env.CHIEFMATE_SESSION && !process.env.CHIEFMATE_MANAGER) throw new Error("A live session never confirms an account's sign-in: ask the manager or the owner.");
        const id = words()[1];
        if (!id) throw new Error('Which account? node src/cli.mjs accounts confirm <id> (the ids: node src/cli.mjs accounts)');
        const { confirmed } = await api('/api/accounts', { confirm: id, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
        const { identityText } = await import('./identity.mjs');
        console.log(`Confirmed: the Claude account ${confirmed.account} is ${identityText(confirmed.pinned)}${confirmed.event ? ` (it ended the "${confirmed.event.replace('_', ' ')}" event)` : ''}. Its crew's runs go on.`);
        return;
      }
      const { accountLabel, listAccounts, projectAccount } = await import('./accounts.mjs');
      const { readUsage, shownUsage } = await import('./store.mjs');
      const { sessionNow } = await import('./spending.mjs');
      // a window renewed with no reading since says so, never its old share (shownUsage, windowText)
      const { windowText } = await import('./manager.mjs');
      const measured = u => `measured ${u.updated ? formatDateTime(u.updated) : 'never'}`;
      const { identityText, identityView } = await import('./identity.mjs');
      const config = loadConfig();
      const pct = v => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '-');
      const states = { ok: 'fine', changed: 'CHANGED: another identity than the one pinned', duplicate: 'DUPLICATE: the same identity as another account', signed_out: 'SIGNED OUT', signing_in: 'SIGNING IN (assisted)', unknown: 'not read yet' };
      const { assistLine } = await import('./signin.mjs');
      const { creditText } = await import('./credit.mjs');
      const { latestSwitches, switchText } = await import('./switch.mjs');
      for (const a of listAccounts(config)) {
        const u = shownUsage(readUsage(a));
        const s = sessionNow(config, undefined, Date.now(), a);
        const v = identityView(a);
        const projects = Object.keys(config.projects ?? {}).filter(id => projectAccount(config, id).id === a.id);
        console.log(`${accountLabel(a)}${a.default ? ' [default]' : ''}: ${a.configDir ? `its own folder, ${a.configDir}` : "Claude Code's own folder (~/.claude), SHARED with your terminal: a sign-in there replaces it"}${a.legacy ? ' (its records predate accounts)' : ''}`);
        console.log(`  signed in: ${v.identity ? identityText(v.identity) : v.state === 'signed_out' ? 'no one' : '-'}; ${states[v.state] ?? v.state}${v.since ? ` since ${formatDateTime(v.since)}` : ''}${v.pinned && v.state !== 'ok' ? `; pinned: ${identityText(v.pinned)}` : ''}`);
        if (v.hold) console.log(v.hold.state === 'signing_in' ? "  HELD: its crew's runs wait until the assisted sign-in going on is verified" : `  HELD: its crew's runs wait until the manager confirms it (node src/cli.mjs accounts confirm ${a.id}) or a verified sign-in comes in`);
        if (v.assist) console.log(`  ${assistLine(v.assist)}`);
        if (v.confirmed) console.log(`  last confirmed ${formatDateTime(v.confirmed.at)} by ${v.confirmed.by}: ${identityText(v.confirmed.now)}`);
        if (a.api) console.log(`  API account (only its projects' steps): ${creditText(a)}; ${s.parallel} run(s) at a time`);
        else console.log(`  ${windowText(u.five_hour, '5-hour window')}; ${windowText(u.seven_day, 'plan week')}; ${measured(u)}`);
        if (!a.api) console.log(`  session: mode ${s.mode}, ${s.parallel} run(s) at a time, pausing at ${pct(s.limit)}${s.boost ? `, spending all until ${formatDateTime(s.boost.until)}` : ''}`);
        console.log(`  projects: ${projects.join(', ') || 'none'}`);
      }
      const { codexAccount } = await import('./accounts.mjs');
      const codex = codexAccount(config);
      if (codex) {
        const { refreshCodexUsage } = await import('./codexaccount.mjs');
        const { codexSignIn } = await import('./tools.mjs');
        // read even where Chiefmate's data can't be written (the manager's restricted environment): "unsaved" says so
        const u = shownUsage(refreshCodexUsage(codex));
        const s = sessionNow(config, undefined, Date.now(), codex);
        const projects = Object.keys(config.projects ?? {}).filter(id => projectAccount(config, id).id === codex.id);
        console.log(`${accountLabel(codex)}: the Codex account (the crew's and team leads' steps of its projects, and the crew's chosen for Codex in others), ${codex.configDir ? `its own folder, ${codex.configDir}` : "Codex's own folder (~/.codex)"}${codex.codex.standby ? `; ON STANDBY until ${config.owner || 'the owner'} turns it on (a project goes there only for a test: account-use ${codex.id} --project <id> --test)` : ''}`);
        const signed = { yes: 'yes', no: 'NO: sign it in with "codex login"', unknown: "can't be checked from here (Codex could not be asked: a restricted environment?)" }[await codexSignIn()];
        console.log(`  signed in: ${signed}${u.plan ? `; plan ${u.plan}` : ''}`);
        // a plan with only a week (ChatGPT Pro) has no 5-hour window to show
        const five = u.five_hour || !u.seven_day ? `${windowText(u.five_hour, '5-hour window')}; ` : '';
        const unsaved = u.unsaved ? ` (read now, not kept: this environment can't write Chiefmate's data, ${u.unsaved}; the one kept is from ${u.kept ? formatDateTime(u.kept) : 'never'}, and Chiefmate keeps the new one when it reads again)` : '';
        console.log(`  ${five}${windowText(u.seven_day, 'plan week')}; ${measured(u)}${unsaved}`);
        console.log(`  ${s.parallel} run(s) at a time, pausing at ${pct(s.limit)}; model ${codex.codex.model ?? "Codex's default"}, effort ${codex.codex.effort ?? "the member's"}`);
        console.log(`  projects: ${projects.join(', ') || 'none'}`);
      }
      const switches = latestSwitches();
      if (switches.length) console.log(`Latest switches (account-use):\n${switches.map(s => `  ${switchText(s, config.owner || 'the owner')}`).join('\n')}`);
      return;
    }
    case 'account-use': {
      // The manager's switch of an account (src/switch.mjs), through the running Chiefmate: never a step's nor a live session's.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('A step never switches an account: only the manager does.');
      if (process.env.CHIEFMATE_SESSION && !process.env.CHIEFMATE_MANAGER) throw new Error('A live session never switches an account: ask the manager.');
      const to = rest[0];
      if (!to || to.startsWith('--')) throw new Error('Use: account-use <account> --project <id> | --manager | --sessions [--project <id>] --why "<reason>" [--test] (the ids: node src/cli.mjs accounts)');
      const { switched } = await api('/api/accounts', { use: to, project: option('--project') ?? null, manager: has('--manager'), sessions: has('--sessions'), why: option('--why') ?? '', test: has('--test'), by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
      const { switchText } = await import('./switch.mjs');
      const config = loadConfig();
      console.log(`Switched: ${switchText(switched, config.owner || 'the owner')}.`);
      console.log({
        after_answer: 'Your answer going on keeps its account; the next one runs on the new account, your conversation carried.',
        next_step: "The project's step going on ends on its account; its next step runs on the new one, its conversation carried.",
      }[switched.applies] ?? (switched.what === 'sessions' ? 'The live sessions already open keep their account; new ones open on the new account.' : 'From now on.'));
      console.log(`${config.owner || 'The owner'} gets a short notice.`);
      return;
    }
    case 'signin-browser': {
      // Claude Code's BROWSER in the assisted sign-in's window (scripts/signin-browser.cmd): the page in a private window
      // of the owner's default browser only (src/signin.mjs signInBrowser).
      const { openSignInPage, signInBrowser } = await import('./signin.mjs');
      const { browserPath, openOnProfile, readerAccount } = await import('./usagepage.mjs');
      const config = loadConfig();
      const place = process.env.CHIEFMATE_SIGNIN_PLACE === 'profile' ? 'profile' : 'private';
      const account = readerAccount(config, process.env.CHIEFMATE_SIGNIN_ACCOUNT ?? null);
      const browser = signInBrowser({ fallback: () => browserPath(config) });
      const where = openSignInPage(rest[0], { place, browser, profile: account.missing ? null : url => openOnProfile(url, config, account) });
      console.log(where === 'profile' ? "Sign-in page opened on the account's claude.ai reading profile." : 'Sign-in page opened in a private browser window.');
      return;
    }
    case 'account-login': {
      // Claude Code's own sign-in, in this terminal: it opens the browser, on the account's configuration folder.
      const { accountEnv, findAccount } = await import('./accounts.mjs');
      const { loginProcess } = await import('./claude.mjs');
      const config = loadConfig();
      const account = findAccount(config, rest[0]);
      if (!rest[0] || account.missing) throw new Error('Use: account-login <account id> (the ids: node src/cli.mjs accounts)');
      accountEnv(account);
      // The manager's assisted sign-in (src/signin.mjs), through the running Chiefmate on this computer: a window opens
      // with Claude Code's sign-in, its page in a private browser window, and Chiefmate checks who signed in.
      if (has('--assist') || has('--verify')) {
        if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('A step never signs an account in: only the manager does.');
        if (process.env.CHIEFMATE_SESSION && !process.env.CHIEFMATE_MANAGER) throw new Error('A live session never signs an account in: ask the manager.');
        const { assistLine } = await import('./signin.mjs');
        if (has('--verify')) {
          const { verified } = await api('/api/accounts', { verify: account.id });
          console.log(`The assisted sign-in of ${account.id}: ${verified.status}${verified.reasons?.length ? ` (${verified.reasons.join('; ')})` : ''}.`);
          return;
        }
        const body = { assist: account.id, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner', email: option('--email') ?? null, expectPlan: option('--expect-plan') ?? null, move: has('--move'), dir: option('--dir') ?? null, place: has('--in-profile') ? 'profile' : 'private' };
        const { assist, accounts } = await api('/api/accounts', body);
        const view = accounts.find(a => a.id === account.id)?.assist;
        console.log(`A sign-in window opened on this computer for ${account.id}, ${assist.fresh ? `in the fresh folder ${assist.dir} (the account is pointed at it once verified)` : `in its own folder ${assist.dir} (its crew waits meanwhile)`}; the page opens in ${body.place === 'profile' ? "the account's claude.ai reading profile" : 'a private browser window'}.`);
        console.log(`${config.owner || 'The owner'} got an urgent notice to sign in${assist.expect.email || assist.expect.plan ? ` with ${[assist.expect.email, assist.expect.plan && `plan ${assist.expect.plan}`].filter(Boolean).join(', ')}` : ''} and authorize. Chiefmate checks who signed in once the window's sign-in ends, and you get the news (account_signin). Now: ${assistLine(view)}`);
        return;
      }
      if (has('--assist-window')) {
        // Inside the window the server opened: Claude Code's sign-in on the folder, its page through BROWSER.
        const { signInEnv } = await import('./signin.mjs');
        const dir = option('--dir');
        if (!dir) throw new Error('--assist-window needs --dir <folder>.');
        const { file, args, env } = loginProcess(account, { email: option('--email') ?? null, env: signInEnv(dir, { place: option('--place') ?? 'private', account: account.id }) });
        console.log(`Signing in to the Claude account "${account.name}" (folder ${dir}).\nIn the browser window that opens, sign in with that account and click Authorize. Chiefmate checks the account afterwards.\n`);
        const r = spawnSync(file, args, { stdio: 'inherit', env });
        const out = await api('/api/accounts', { verify: account.id, exited: r.status ?? 1 }).then(x => x.verified).catch(error => ({ status: 'error', reasons: [error.message] }));
        const said = { verified: '\nDone: the right account signed in, and Chiefmate checked it.', wrong: `\nThe wrong account signed in (${(out.reasons ?? []).join('; ')}). Nothing was switched; the manager was told.`, failed: '\nNo one signed in. Nothing changed.' };
        console.log(said[out.status] ?? `\nChiefmate could not check the sign-in now (${(out.reasons ?? []).join('; ') || out.status}); the manager checks it.`);
        if (process.stdin.isTTY) {
          console.log('Press Enter to close this window.');
          await new Promise(resolve => process.stdin.once('data', resolve));
        }
        return;
      }
      const { file, args, env } = loginProcess(account);
      if (has('--dry-run')) {
        console.log(JSON.stringify({ account: account.id, configDir: account.configDir, command: [file, ...args] }, null, 2));
        return;
      }
      if (account.configDir) mkdirSync(account.configDir, { recursive: true });
      console.log(`Signing in to the Claude account "${account.name}"${account.configDir ? ` (configuration ${account.configDir})` : ''}. Follow Claude Code in your browser.\n`);
      const r = spawnSync(file, args, { stdio: 'inherit', env });
      // the server reads the sign-in again, so the app shows it at once
      await api('/api/accounts', { check: account.id }).catch(() => {});
      console.log(r.status === 0 ? '\nDone: the account is signed in.' : `\nClaude Code's sign-in ended with code ${r.status ?? '?'}.`);
      if (has('--window')) {
        console.log('Press Enter to close this window.');
        await new Promise(resolve => process.stdin.once('data', resolve));
      }
      return;
    }
    case 'claude-login': {
      const { LOGIN_MINUTES, openLogin, profileOf, readerAccount } = await import('./usagepage.mjs');
      // --account <id>: the profile of that Claude account (each account is read on a profile of its own)
      const account = readerAccount(undefined, option('--account') ?? null);
      if (account.missing) throw new Error(`Unknown Claude account: ${account.id} (the ids: node src/cli.mjs accounts)`);
      openLogin(undefined, {}, account);
      console.log(`A browser window opened with Chiefmate's own profile for the account ${account.id} (${profileOf(account)}).
Sign in to claude.ai there with that account, then close the window. With Chiefmate running, it closes by itself after ${LOGIN_MINUTES} minutes.
The reading is off until you turn it on: node src/cli.mjs usage-reader on`);
      return;
    }
    case 'reset-window': {
      // An account's window reset of claude.ai (src/windowreset.mjs), through the running Chiefmate: what it would do;
      // --yes uses one (the manager's or the owner's); the automatic mode and its values are the owner's. Never a
      // step's nor a live session's.
      if (process.env.CHIEFMATE_RUN && !process.env.CHIEFMATE_MANAGER) crewRefused('A step never uses a window reset: ask the owner with needs-you.');
      if (process.env.CHIEFMATE_SESSION && !process.env.CHIEFMATE_MANAGER) throw new Error('A live session never uses a window reset: ask the manager or the owner.');
      const account = option('--account');
      if (!account) throw new Error('Which account? node src/cli.mjs reset-window --account <id> [--yes] (the ids: node src/cli.mjs accounts)');
      const pct = v => (typeof v === 'number' ? `${Math.round(v * 100)}%` : '-');
      const mode = s => `${s.auto ? 'on' : 'off'} (it uses one when the account's work waits for the 5-hour window or the window passes ${pct(s.atWindow)}, with the week below ${pct(s.belowWeek)} and more than ${s.minMinutes} min before the window renews)`;
      const auto = option('--auto');
      const values = Object.fromEntries([['at_window', '--at-window'], ['below_week', '--below-week'], ['min_minutes', '--min-minutes']].map(([k, o]) => [k, option(o)]).filter(([, v]) => v !== undefined));
      if (auto !== undefined || Object.keys(values).length) {
        if (process.env.CHIEFMATE_MANAGER) throw new Error("The automatic mode is the owner's switch, on the account's card in Usage.");
        if (auto !== undefined && !['on', 'off'].includes(auto)) throw new Error('Use: --auto on|off');
        const { settings } = await api('/api/window-reset', { account, ...values, ...(auto !== undefined ? { auto: auto === 'on' } : {}) });
        console.log(`Automatic mode of the account ${account}: ${mode(settings)}.`);
        return;
      }
      if (!has('--yes')) {
        const f = await api('/api/window-reset', { account, preview: true });
        const seen = f.resets.seen === null ? 'none seen on claude.ai yet'
          : `${f.resets.count} left${f.resets.models.length ? ` (${f.resets.models.join(', ')})` : ''}${f.resets.expires ? `, valid until ${formatDateTime(f.resets.expires)}` : ''}, read ${formatDateTime(f.resets.read_at)}`;
        console.log(`Account ${f.account.id} (${f.account.name}):`);
        console.log(`  5-hour window ${pct(f.window.used)}${f.window.resets ? ` (renews ${formatDateTime(f.window.resets)}, in ${f.window.minutes} min)` : ''}; plan week ${pct(f.week.used)}${f.week.resets ? ` (renews ${formatDateTime(f.week.resets)})` : ''}`);
        console.log(`  Window resets: ${seen}`);
        console.log(`  The full reset (it zeroes the week): ${f.full ? `${f.full.count} on the page` : 'not read'}; never used here.`);
        console.log(`  Work in the queue: ${f.work.length ? f.work.map(r => `[${r.id}] ${r.title} (${r.project}, ${r.status})`).join('; ') : 'none'}`);
        console.log(`  Automatic mode: ${mode(f.settings)}`);
        if (f.last) console.log(`  Last try: ${formatDateTime(f.last.at)} by ${f.last.by}: ${f.last.used ? `used, ${f.last.left ?? '?'} left` : `not used (${f.last.reason})`}`);
        console.log(f.worth ? '  Now: worth it.' : `  Now: not worth it: ${f.whyText}.`);
        console.log(!f.reader.enabled ? 'Nothing was clicked: the claude.ai reading is off (node src/cli.mjs usage-reader on).'
          : !f.reader.signedIn ? `Nothing was clicked: the account's reading profile is not signed in (node src/cli.mjs claude-login --account ${f.account.id}).`
          : 'Nothing was clicked. Add --yes to use one window reset now.');
        return;
      }
      const { attempt: a } = await api('/api/window-reset', { account, use: true, by: process.env.CHIEFMATE_MANAGER ? 'manager' : 'owner' });
      if (a.used) console.log(`Window reset used on claude.ai${a.model ? ` (${a.model})` : ''}: ${a.left ?? '?'} left. The 5-hour window shows ${pct(a.five_hour)} now.${a.released.length ? ` Back in the queue: ${a.released.join(', ')}.` : ''}`);
      else console.log(`Not used: ${a.reasonText}${a.detail ? `\nWhat the page showed: ${a.detail}` : ''}${a.closed === false ? '\nThe confirmation could not be closed.' : ''}`);
      return;
    }
    case 'autopilot': {
      const autopilot = await import('./autopilot.mjs');
      const config = loadConfig();
      const changes = {};
      if (rest[0] === 'on' || rest[0] === 'off') changes.enabled = rest[0] === 'on';
      for (const [o, key] of [['--mode', 'mode'], ['--week-pace', 'week_pace'], ['--window-5h', 'stop_at_5h_window'], ['--quiet', 'quiet_hours'], ['--report', 'daily_report']]) if (option(o) !== undefined) changes[key] = option(o);
      // validated, saved and kept with who changed it, as in the app (read again on every check: no restart needed)
      const by = process.env.CHIEFMATE_MANAGER ? 'manager' : process.env.CHIEFMATE_RUN ? `step:${process.env.CHIEFMATE_RUN}` : 'cli';
      autopilot.changeAutopilot(changes, { config, by });
      // the session's mode (src/spending.mjs), beside the week's
      const spending = await import('./spending.mjs');
      if (option('--session') !== undefined) spending.changeSession({ mode: option('--session') }, { config, by });
      console.log(JSON.stringify(config.autopilot ?? {}, null, 2));
      console.log(autopilot.autopilotLine(config));
      console.log(spending.sessionLine(config));
      console.log(autopilot.weekLine(config));
      return;
    }
    case 'usage-reader': {
      const reader = await import('./usagepage.mjs');
      const action = rest[0];
      if (action === 'on' || action === 'off') {
        const config = loadConfig();
        config.usage_reader = { ...config.usage_reader, enabled: action === 'on' };
        saveConfig(config);
      } else if (action === 'now') {
        const start = Date.now() - 1000;
        const account = reader.readerAccount(undefined, option('--account') ?? null);
        await apiOr('/api/usage-reader', { read: true, ...(option('--account') ? { account: account.id } : {}) }, () => reader.readUsagePage(undefined, { account }));
        // Through the server, the reading goes on there: its result is written when it ends (wait up to two minutes).
        for (let i = 0; i < 120 && !(Date.parse(reader.readerStatus(account).attempted ?? '') >= start); i++) await new Promise(r => setTimeout(r, 1000));
      }
      const { enabled, everyHours } = reader.readerSettings();
      console.log(`Reading of claude.ai: ${enabled ? `on, every ${everyHours} h` : 'off'}`);
      for (const account of reader.readerAccounts()) {
        console.log(`Account ${account.id}${reader.signedIn(account) ? '' : ` (not signed in: node src/cli.mjs claude-login --account ${account.id})`}:`);
        console.log(JSON.stringify(reader.readerStatus(account), null, 2));
      }
      return;
    }
    case 'watch': {
      const { watchOnce } = await import('./watch.mjs');
      const r = await watchOnce({ dryRun: has('--dry-run') });
      if (has('--json')) {
        console.log(JSON.stringify({ health: r.health, down: r.down ?? null, problems: r.problems, orphans: r.orphans, told: r.told }, null, 2));
        return;
      }
      console.log(r.health ? 'Chiefmate answers.' : "Chiefmate doesn't answer.");
      for (const p of r.problems) console.log(`[${p.level}] ${p.text}`);
      if (!r.problems.length) console.log('No problem found.');
      if (r.told.length) console.log('The owner and the manager were told.');
      return;
    }
    case 'notify':
      notify(rest[0] ?? 'Chiefmate', rest[1] ?? 'Test notification.');
      return;
    case 'help':
    case '--help':
    case '-h':
      console.log(HELP);
      return;
    default:
      // A command Chiefmate lacks, run by the manager: a tool gap.
      if (command && process.env.CHIEFMATE_MANAGER) throw missing(`command "${command}"`, `Chiefmate has no command "${command}". See node src/cli.mjs help.`);
      console.log(HELP);
  }
}

main().catch(async error => {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
  if (!error.gap || !process.env.CHIEFMATE_MANAGER) return;
  try {
    const gap = await recordGapNow(error.gap, ['node src/cli.mjs', command, ...rest].filter(Boolean).join(' '));
    console.error(`Recorded as tool gap #${gap.id} (${gap.count}x)${gap.plan ? `, proposed on the planning board as #${gap.plan}` : ''}. Work around it within the rules, or say what you need.`);
  } catch (e) {
    console.error(`The tool gap could not be recorded: ${e.message}`);
  }
});
