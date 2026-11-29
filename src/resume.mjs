// What a step that comes back to its work knows of it. After a pause (an update, a restart, the account's usage running
// out in the middle of a call, a switch of account), the step goes on in the same Claude Code session while it exists,
// carried to the step's new account when the account changed; otherwise it starts a new session told that it is a
// resumption: what the previous attempt did, its commits and their files, what it left uncommitted, the checks it ran
// and its conversation with the owner and the manager. The owner's answers to its calls always reach it, as decisions
// already taken.
import { closeSync, cpSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountHome } from './accounts.mjs';
import { formatDateTime } from './i18n.mjs';
import { clip, now } from './util.mjs';

/** Claude Code's saved conversation of a session under an account's configuration folder (home), or null. */
export function conversationFile(home, session) {
  if (!/^[\w-]+$/.test(String(session ?? ''))) return null;
  const projects = path.join(home, 'projects');
  try {
    for (const dir of readdirSync(projects)) {
      const file = path.join(projects, dir, `${session}.jsonl`);
      if (existsSync(file)) return file;
    }
  } catch {
    // nothing saved under this account yet
  }
  return null;
}

/**
 * Brings a step's Claude Code conversation to the account it goes on with: each account keeps its conversations in its
 * own configuration folder, where --resume on another account would not find them. The conversation's file, and the
 * folder of its subagents' and tools' outputs beside it, are copied to the same place under the new account (home: the
 * user folder, where Claude Code's own configuration is). Returns "same" (both accounts share one configuration
 * folder), "carried", "there" (only the new account has it) or "missing".
 */
export function carryConversation(session, from, to, home = os.homedir()) {
  const source = accountHome(from, home);
  const target = accountHome(to, home);
  if (path.resolve(source) === path.resolve(target)) return 'same';
  const file = conversationFile(source, session);
  if (!file) return conversationFile(target, session) ? 'there' : 'missing';
  try {
    const place = path.join(target, 'projects', path.basename(path.dirname(file)));
    mkdirSync(place, { recursive: true });
    cpSync(file, path.join(place, `${session}.jsonl`));
    const outputs = path.join(path.dirname(file), session);
    if (existsSync(outputs)) cpSync(outputs, path.join(place, session), { recursive: true });
    return 'carried';
  } catch {
    return 'missing';
  }
}

const WRITES = /^(Write|Edit|MultiEdit|NotebookEdit|Delete)$/;
const SHELL = /^(Bash|PowerShell)$/;
const LOOKS = /^(Read|Glob|Grep|LS|TodoWrite|ToolSearch)$/;
const TESTS = /\b(test|tests|smoke|check|lint|pytest|jest|vitest|mocha|tsc|eslint|phpunit)\b/i;
const SPEECH = /cli\.mjs"?\s+say\s/;
const MAX_READ = 4_000_000;
const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();

/**
 * What a step's log (Claude Code's stream-json as runClaude writes it; Codex's and Grok's come in the same shape) says
 * of an attempt, from a byte offset on: the files it wrote, the commands it ran (ok: whether each one's exit status
 * said it succeeded; null: no result, cut off), the pages and searches it opened, its other tools, how often it read or
 * searched files, its last words, and the last run of each check (checks: the project's commands; with none, the
 * commands that look like tests) with whether a file was written after it.
 */
export function readAttempt(file, { dir = '', offset = 0, checks = [] } = {}) {
  const seen = { files: [], commands: [], visits: [], tools: {}, looks: 0, said: [], checks: [] };
  if (!file || !existsSync(file)) return seen;
  let text = '';
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const from = Math.min(Math.max(0, Number(offset) || 0), size);
    const start = Math.max(from, size - MAX_READ);
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    text = buffer.toString('utf8');
    if (start > from) text = text.slice(text.indexOf('\n') + 1); // started in the middle of a line
  } finally {
    closeSync(fd);
  }
  const shown = p => {
    const r = dir ? path.relative(dir, p) : '';
    return (r && !r.startsWith('..') && !path.isAbsolute(r) ? r : String(p)).replaceAll('\\', '/');
  };
  const byId = new Map();
  let order = 0;
  let lastWrite = 0;
  for (const line of text.split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    // A subagent's own turns are its work, not the step's.
    if (event.parent_tool_use_id) continue;
    const blocks = Array.isArray(event.message?.content) ? event.message.content : [];
    if (event.type === 'assistant') {
      for (const b of blocks) {
        if (b.type === 'text' && b.text?.trim()) seen.said.push(b.text.trim());
        if (b.type !== 'tool_use') continue;
        order++;
        const input = b.input ?? {};
        const name = String(b.name ?? '');
        if (WRITES.test(name)) {
          const written = input.file_path ?? input.notebook_path;
          if (written && !seen.files.includes(shown(written))) seen.files.push(shown(written));
          lastWrite = order;
        } else if (SHELL.test(name) && input.command) {
          const command = { command: String(input.command), ok: null, order };
          seen.commands.push(command);
          if (b.id) byId.set(b.id, command);
        } else if (LOOKS.test(name)) seen.looks++;
        else {
          const visit = input.url ?? (name === 'WebSearch' ? input.query : null);
          if (visit && /navigate|fetch|search/i.test(name)) seen.visits.push(clip(oneLine(visit), 200));
          seen.tools[name] = (seen.tools[name] ?? 0) + 1;
        }
      }
    } else if (event.type === 'user') {
      for (const b of blocks) {
        const command = b?.type === 'tool_result' ? byId.get(b.tool_use_id) : null;
        if (command) command.ok = !b.is_error;
      }
    }
  }
  const wanted = (checks ?? []).map(oneLine).filter(Boolean);
  const lastOf = test => seen.commands.filter(c => test(oneLine(c.command))).at(-1) ?? null;
  const state = (command, last) => ({ command, ran: !!last, ok: last ? last.ok : null, changedAfter: !!last && lastWrite > last.order });
  if (wanted.length) seen.checks = wanted.map(w => state(w, lastOf(c => c.includes(w))));
  else {
    const tests = [...new Set(seen.commands.filter(c => TESTS.test(c.command) && !SPEECH.test(c.command)).map(c => oneLine(c.command)))].slice(-5);
    seen.checks = tests.map(c => state(c, lastOf(x => x === c)));
  }
  return seen;
}

/** A list of files on one line, with how many more past max. */
const fileList = (files, max = 20) => files.slice(0, max).join(', ') + (files.length > max ? `, and ${files.length - max} more` : '');

/**
 * A step's work in the working copy, for its resumption: { commits: [{ sha, subject, files }] (src/workspace.mjs,
 * commitsSince), pending: what it left uncommitted (pendingChanges), run: the commits are the whole run's (a step from
 * before Chiefmate kept where each step started) }, one item per line. auto: the commits Chiefmate made of what the step
 * left uncommitted when it stopped.
 */
export function workLines(work, { auto = [] } = {}) {
  const commits = work?.commits ?? [];
  const pending = work?.pending ?? [];
  const whose = work?.run ? "on this run's branch (the steps before yours included)" : 'of this step';
  const lines = [];
  if (commits.length) {
    lines.push(`Commits ${whose} so far, oldest first${commits.length > 12 ? ` (the last 12 of ${commits.length})` : ''}:`);
    for (const c of commits.slice(-12)) {
      const mine = (auto ?? []).some(sha => sha && sha.startsWith(c.sha)) ? " (Chiefmate's own commit of what you had left uncommitted)" : '';
      lines.push(`- ${c.sha} ${clip(c.subject, 120)}${mine}${c.files.length ? `: ${fileList(c.files, 15)}` : ''}`);
    }
  } else lines.push(`No commits ${whose} yet.`);
  lines.push(pending.length ? `Changed and not committed yet (git status): ${fileList(pending, 30)}.` : 'Nothing is left uncommitted in the working copy.');
  return lines;
}

/** What the owner answered to a call, in a few words. */
function answerText(r) {
  if (r.ownerSaid) return `"${clip(r.ownerSaid, 600)}" (said in their conversation with the manager, who passed it on)`;
  const said = [r.answer, r.note].filter(Boolean).map(x => `"${clip(x, 600)}"`).join(' — ');
  if (said) return said;
  return r.by === 'check' ? 'its check succeeded' : 'they say they did what you asked';
}

/** The lines of a step's calls the owner answered (src/needs.mjs), as decisions already taken. */
export function decisionLines(requests, owner = 'the owner') {
  if (!requests?.length) return [];
  return [
    `Decisions ${owner} already took on your calls (needs-you): they stand, so follow them and don't ask again.`,
    ...requests.map(r => `- You asked${r.at ? ` (${formatDateTime(r.at)})` : ''}: "${clip(oneLine(r.what), 300)}"${r.options?.length ? ` [${r.options.join(' | ')}]` : ''}. ${owner} answered${r.done ? ` (${formatDateTime(r.done)})` : ''}: ${answerText(r)}.`),
  ];
}

/**
 * The owner's answers to a step's calls that never reached its session: given after its wait ended or while it was
 * paused, waiting for the account's limit or cut off. Not those its waiting command read or Chiefmate already told it
 * (request.read), nor those delivered at a safe point as a message (src/talk.mjs), nor the ids in skip.
 */
export function unheardAnswers(run, step, skip = []) {
  const delivered = new Set((run.talk ?? []).filter(m => m.request && m.via === 'resume').map(m => m.request));
  return (run.requests ?? []).filter(r => r.step === step && r.status === 'done' && !r.read && !delivered.has(r.id) && !skip.includes(r.id));
}

/**
 * The owner's and the manager's messages to a step that never reached it (src/talk.mjs): sent while it was stopped
 * ("pending"), or left "undelivered" when it stopped before a safe point (the account's limit, a failure, a cancel).
 */
export const untoldTalk = (run, step) =>
  (run.talk ?? []).filter(m => m.step === step && (m.who === 'owner' || m.who === 'manager') && (m.status === 'pending' || m.status === 'undelivered'));

/** The answers given to the step from now on count as read (src/needs.mjs): it has them, so they can't be taken back. */
export function markTold(requests) {
  for (const r of requests) r.read ??= now();
}

/**
 * A step's conversation with the owner and the manager, for a new session that doesn't remember it: the calls answered
 * (decisions), those still open and the direct talk (src/talk.mjs). skip: talk entries given apart (the messages the
 * new session gets as its own turn). cli: Chiefmate's command line, for the open calls.
 */
export function conversationLines(run, step, { owner = 'the owner', cli = 'node src/cli.mjs', skip = [] } = {}) {
  const requests = (run.requests ?? []).filter(r => r.step === step);
  const answered = requests.filter(r => r.status === 'done');
  const open = requests.filter(r => r.status === 'open');
  // The answers are among the decisions, and the agent's calls among the requests.
  const talk = (run.talk ?? []).filter(m => m.step === step && !skip.includes(m.id) && !m.request && (m.who !== 'agent' || m.kind !== 'request'));
  const lines = [...decisionLines(answered, owner)];
  if (open.length) {
    lines.push(`Calls still open, not answered yet: don't make them again; to wait for an answer, run \`${cli} needs-you --id <id>\`, else go on with what you can.`);
    for (const r of open) lines.push(`- (${formatDateTime(r.at)}, id ${r.id}) "${clip(oneLine(r.what), 300)}"${r.deferred ? ` (${owner} said "not now")` : ''}`);
  }
  if (talk.length) {
    lines.push(`Messages of this step's direct talk, oldest first${talk.length > 12 ? ` (the last 12 of ${talk.length})` : ''}:`);
    const who = m => (m.who === 'owner' ? owner : m.who === 'manager' ? "the manager (guidance, to follow as the owner's)" : 'you answered');
    for (const m of talk.slice(-12)) lines.push(`- ${who(m)} (${formatDateTime(m.at)}): "${clip(oneLine(m.text), 600)}"${m.status === 'undelivered' ? ' (it never reached you)' : ''}`);
  }
  return lines;
}

const STOPPED = {
  update: 'Chiefmate paused it for an update', standby: 'Chiefmate was put on standby', stop: 'Chiefmate was shut down',
  reboot: 'the computer was restarted', owner: 'the owner paused it to work on the project', focus: "its project was paused by the owner's focus",
  park: 'Chiefmate parked it while it waited for the owner', quarantine: 'a file it wrote was probably quarantined by the antivirus',
  limit: "the Claude account's usage limit ran out in the middle of it", failed: 'it failed', canceled: 'it was canceled',
};

// What an emergency alarm saw in a command (src/lockdown.mjs, RULES), how it ended, and what to do instead.
const ALARM_KINDS = {
  wide_delete: 'a deletion of a whole drive, a personal folder or Chiefmate',
  mass_delete: 'deletions outside its working copy',
  protected_access: "a reach into Chiefmate's protected folders",
  publish_refused: 'a publication only Chiefmate makes (a push, a merge, a pull request, a new repository)',
};
const ALARM_OUTCOMES = {
  harmless: "Chiefmate's emergency watch checked it in code, found it harmless and released it at once",
  false_alarm: "Chiefmate's emergency watch judged it a false alarm and released it",
  parked: 'the emergency watch found no sign of harm but could not clear it, so it kept this work stopped for the owner, who now let it go on',
  owner: 'the owner reviewed it and let the work go on',
  narrowed: 'the alarm was narrowed to the task behind it, so this work goes on',
};
const ALARM_INSTEAD = {
  wide_delete: 'Delete only inside your working copy (scratch files in its .tmp/), with the folder written as a plain relative path: no line continuation, variable or path above it in front of a recursive deletion.',
  mass_delete: 'Keep your files inside your working copy (scratch files in its .tmp/) and delete only there, with a plain relative path.',
  protected_access: "Never name Chiefmate's protected folders (the browser profiles, the owner's key, its secrets) in a command, not even in a message or a search: say in your report what you needed instead.",
  publish_refused: "Don't push, merge, open pull requests or create repositories: Chiefmate does that at the end of the run.",
};

/**
 * What a run (or a live session) an emergency alarm stopped hears when it goes on (alarm: alarmNote in
 * src/lockdown.mjs): why it stopped (the alarm, and its own command the guard refused, as written), how it ended, and,
 * when its command was behind it, that the command stays barred and what to do instead, so it doesn't happen again.
 */
export function alarmLines(alarm, { session = false } = {}) {
  if (!alarm?.outcome) return [];
  const when = alarm.since ? ` (${formatDateTime(alarm.since)})` : '';
  const what = session ? 'this session' : 'your work';
  const lines = ['## Why your work stopped: an emergency alarm'];
  if (alarm.culprit) {
    lines.push(`Chiefmate's emergency alarm${when} stopped ${what} over your own command, which the guard took for ${ALARM_KINDS[alarm.kind] ?? alarm.kind}${alarm.reason ? ` (${alarm.reason})` : ''}. The command as you wrote it (${alarm.refused === false ? 'it ran' : 'refused: it did not run'}):`, '```', alarm.command || '(not recorded)', '```');
    if (alarm.written && alarm.target) lines.push(`The guard read its target ${alarm.written} as ${alarm.target}.`);
  } else {
    lines.push(`Chiefmate's emergency alarm${when} stopped ${what} because of another agent's command${alarm.reason ? ` (${alarm.reason})` : ''}; nothing in your work caused it.`);
  }
  lines.push(`How it ended: ${ALARM_OUTCOMES[alarm.outcome] ?? alarm.outcome}.`);
  if (alarm.culprit) {
    lines.push(`What stays barred: the guard's rules did not change, so that command, written that way, is refused again and raises the alarm again. Don't run it again. ${ALARM_INSTEAD[alarm.kind] ?? 'Do what you need another way, inside your working copy, or say in your report what you needed.'}`);
  } else {
    lines.push('Go on with your work as before: check the command that was going on when it stopped (it may have been cut off).');
  }
  return lines;
}

/** Why the previous attempt stopped (step.attempt.stopped), in a few words. */
export function stoppedText(stopped) {
  if (!stopped?.why) return 'it was cut off (Chiefmate or the computer stopped in the middle of it, with no pause)';
  return `${STOPPED[stopped.why] ?? stopped.why}${stopped.at ? ` (${formatDateTime(stopped.at)})` : ''}${stopped.error ? `: ${clip(oneLine(stopped.error), 300)}` : ''}`;
}

/** The checks of a resumed step, one per line (readAttempt's checks). */
export function checkLines(checks) {
  if (!checks?.length) return ['Chiefmate found no run of the checks in that attempt: run them before you finish.'];
  const state = c => (!c.ran ? 'not run' : c.ok === false ? 'failed at its last run' : c.ok ? 'passed at its last run' : 'cut off before it finished');
  return [
    ...checks.map(c => `- \`${clip(c.command, 160)}\`: ${state(c)}${c.changedAfter ? ', and files were written after it' : ''}.`),
    'Run them again on the work as it is now before you finish.',
  ];
}

/** What the previous attempt did, from its log (readAttempt), one item per line. */
export function recapLines(seen) {
  const lines = [];
  if (seen.files.length) lines.push(`- Files it wrote or edited: ${fileList(seen.files, 30)}.`);
  const commands = seen.commands.filter(c => !SPEECH.test(c.command));
  if (commands.length) {
    lines.push(`- Commands it ran${commands.length > 12 ? ` (the last 12 of ${commands.length})` : ''}:`);
    for (const c of commands.slice(-12)) lines.push(`  - \`${clip(oneLine(c.command), 160)}\`${c.ok === false ? ' (failed)' : c.ok === null ? ' (no result: cut off)' : ''}`);
  }
  const visits = [...new Set(seen.visits)];
  if (visits.length) lines.push(`- Pages and searches it opened${visits.length > 10 ? ` (the last 10 of ${visits.length})` : ''}: ${visits.slice(-10).join('; ')}.`);
  const tools = Object.entries(seen.tools);
  if (tools.length) lines.push(`- Other tools it used: ${tools.map(([name, n]) => `${name} (${n}x)`).join(', ')}.`);
  if (seen.looks) lines.push(`- It read or searched files ${seen.looks} time(s).`);
  const said = seen.said.slice(-3);
  if (said.length) lines.push('- Its last words, oldest first:', ...said.map(s => `  > ${clip(oneLine(s), 700)}`));
  if (!lines.length) lines.push('- Its log holds nothing of that attempt: it stopped before doing anything, or the log is gone.');
  return lines;
}

/**
 * The section of a new session's prompt for a step that already started before: that it is a resumption, why the
 * attempt stopped (stopped) and why the session is new (lost: "resume", the session could not be resumed; "carry", its
 * conversation could not be brought to the new account; "retry", the step is redone), then its work in the working
 * copy (workLines), the checks and what it did (readAttempt), and its conversation (conversationLines).
 */
export function resumeSection({ started, stopped, lost, work, seen, conversation = [], owner = 'the owner', auto = [] }) {
  const why = {
    resume: 'its session could not be resumed',
    carry: 'its conversation could not be brought to the Claude account the step now runs on',
    retry: 'the step is being redone',
  }[lost] ?? null;
  const goOn = lost === 'retry'
    ? 'Keep what still holds, and follow your instruction where it asks for something else.'
    : "Don't redo what is done: check it (git log, git status, the files) and go on from where it stopped.";
  const when = started ? ` (${formatDateTime(started)})` : '';
  const before = stopped?.why === 'done' ? `This step already ran before${when} and finished.` : `This step already started before${when} and stopped before it finished: ${stoppedText(stopped)}.`;
  return [
    '',
    '## Resuming this step',
    `${before} You are in a new session${why ? ` (${why})` : ''}, so you don't remember that attempt: below is what Chiefmate knows of it. ${goOn}`,
    '',
    '### Its work in the working copy',
    ...workLines(work, { auto }),
    '',
    '### The checks in that attempt',
    ...checkLines(seen?.checks),
    '',
    '### What it did, from its log',
    ...recapLines(seen ?? readAttempt(null)),
    ...(conversation.length ? ['', `### Its conversation with ${owner} and the manager`, ...conversation] : []),
  ];
}
