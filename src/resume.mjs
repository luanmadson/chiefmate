// What a step that comes back to its work knows of it. After a pause (an update, a restart, the account's usage running
// out in the middle of a call, a switch of account), the step goes on in the same Claude Code session while it exists,
// carried to the step's new account when the account changed; otherwise (or when it was left past the prompt cache
// with a long context: a cold resumption, coldResume) it starts a new session told that it is a resumption: what the previous attempt did, its commits and their files, what it left uncommitted, the checks it ran
// and its conversation with the owner and the manager. The owner's answers to its calls always reach it, as decisions
// already taken.
import { closeSync, cpSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountHome, knownHomes, sameFolder } from './accounts.mjs';
import { contextOf } from './claude.mjs';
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

/** A session's saved conversation under a configuration folder (home): { file, home, at (when it was last written) }, or null. */
function copyIn(home, session) {
  const file = home ? conversationFile(home, session) : null;
  if (!file) return null;
  try {
    return { file, home, at: statSync(file).mtimeMs };
  } catch {
    return null;
  }
}

/** The newest copy of a session's conversation among configuration folders (homes): { file, home, at }, or null. */
export function newestConversation(session, homes = []) {
  let best = null;
  for (const home of homes) {
    const copy = copyIn(home, session);
    if (copy && (!best || copy.at > best.at)) best = copy;
  }
  return best;
}

/**
 * Brings a session's Claude Code conversation into a configuration folder (target), where --resume looks for it: each
 * account keeps its conversations in its own folder. It comes from the folder it last ran in (from), when that copy is
 * newer than the target's or the target has none; with none in either, from the newest copy among the other folders
 * Chiefmate knows (others: ~/.claude and every account's own). Only that conversation's file and the folder of its
 * subagents' and tools' outputs beside it are copied, the newer copy winning; nothing else in those folders is read.
 * Returns { status: "there" (the target has the newest copy), "carried" or "missing", from (the folder it came from) }.
 */
export function bringConversation(session, target, { from = null, others = [] } = {}) {
  const here = copyIn(target, session);
  const last = from && !sameFolder(from, target) ? copyIn(from, session) : null;
  let source = last && (!here || last.at > here.at) ? last : null;
  if (!here && !last) source = newestConversation(session, others.filter(h => !sameFolder(h, target) && !(from && sameFolder(h, from))));
  if (!source) return { status: here ? 'there' : 'missing', from: null };
  try {
    // an older copy of the target is replaced where it is; else the conversation goes under the same project's name
    const place = here ? path.dirname(here.file) : path.join(target, 'projects', path.basename(path.dirname(source.file)));
    mkdirSync(place, { recursive: true });
    cpSync(source.file, path.join(place, `${session}.jsonl`));
    const outputs = path.join(path.dirname(source.file), session);
    if (existsSync(outputs)) cpSync(outputs, path.join(place, session), { recursive: true });
    return { status: 'carried', from: source.home };
  } catch {
    return { status: here ? 'there' : 'missing', from: null };
  }
}

/**
 * Brings a session's conversation into its account's folder before it is resumed there (bringConversation): from the
 * folder it last ran in (from: recorded when it started), else from the other folders Chiefmate knows (knownHomes).
 * Returns bringConversation's answer with "home": the account's folder, where the session goes on.
 */
export function followConversation(session, account, { from = null, config, home = os.homedir() } = {}) {
  const target = accountHome(account, home);
  return { ...bringConversation(session, target, { from, others: knownHomes(config, home) }), home: target };
}

/**
 * Brings a step's Claude Code conversation to the account it goes on with (bringConversation, from the folder of the
 * account it ran on; home: the user folder, where Claude Code's own configuration is). Returns "same" (both accounts
 * share one configuration folder), "carried", "there" (the new account has the newest copy) or "missing".
 */
export function carryConversation(session, from, to, home = os.homedir()) {
  const source = accountHome(from, home);
  const target = accountHome(to, home);
  if (sameFolder(source, target)) return 'same';
  return bringConversation(session, target, { from: source }).status;
}

/** After this long a pause outlasts the prompt cache (an hour, in the plan): going on rereads the whole context at the price of writing it to the cache. */
export const COLD_AFTER_MINUTES = 60;
/** Above this context (tokens), a step back from such a pause starts a new session told what it did: a shorter read. */
export const COLD_CONTEXT = 150_000;

/**
 * "cold_resume" in the settings, the project's over the installation's: { "after_minutes": 60, "above_tokens": 150000 },
 * each one defaulting as above; false or "off": a step always goes on in its session. Returns { after (ms), above } or null.
 */
export function coldRule(config = {}, project = {}) {
  const set = project?.cold_resume ?? config?.cold_resume;
  if (set === false || set === null || String(set).trim().toLowerCase() === 'off') return null;
  const n = (v, d) => (Number(v) > 0 ? Number(v) : d);
  return { after: n(set?.after_minutes, COLD_AFTER_MINUTES) * 60_000, above: n(set?.above_tokens, COLD_CONTEXT) };
}

const TAIL = 2_000_000;

/**
 * What a step's log (Claude Code's stream-json, as runClaude writes it) says of its session's end: { context (the tokens
 * of its last turn, a subagent's left out; 0 when none), at (when the log was last written, ms; null with no log) }.
 */
export function sessionEnd(file) {
  if (!file || !existsSync(file)) return { context: 0, at: null };
  const fd = openSync(file, 'r');
  let text = '';
  let at = null;
  try {
    const stat = fstatSync(fd);
    at = stat.mtimeMs;
    const start = Math.max(0, stat.size - TAIL);
    const buffer = Buffer.alloc(stat.size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    text = buffer.toString('utf8');
  } finally {
    closeSync(fd);
  }
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"assistant"')) continue;
    let event;
    try {
      event = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (event.type !== 'assistant' || event.parent_tool_use_id) continue;
    const used = contextOf(event.message?.usage);
    if (used) return { context: used, at };
  }
  return { context: 0, at };
}

/**
 * Whether a step back from a pause starts a new session told what it did (a cold resumption) rather than going on in
 * its session: its session last worked longer ago than the rule's "after" (since: ms) and its context is above the
 * rule's "above". No rule (off), or nothing known of either, and it goes on in its session.
 */
export function coldResume({ rule, context = 0, since = null, at = Date.now() }) {
  return !!rule && Number.isFinite(since) && at - since >= rule.after && context > rule.above;
}

/**
 * Whether a correction (a fix the team lead asked, or its next review round: src/leads.mjs, continuesWork) goes on in
 * the session of its member's earlier step rather than a new one: that session ended less than the cold rule's "after"
 * ago (since: ms) and its context is at most its "above" (coldRule's numbers). Past either, rereading it costs more than
 * a new session's opening. No rule (off): it always goes on; nothing known of when it ended: a new session.
 */
export function warmSession({ rule, context = 0, since = null, at = Date.now() }) {
  if (!Number.isFinite(since)) return false;
  return !rule || (at - since < rule.after && context <= rule.above);
}

/**
 * The step whose session the correction at index goes on in: the last step before it in the run with the same member
 * and role that ran, when that one is done, ran on Claude Code with the same model (the prompt cache is per model),
 * kept its session, and no step of the run was redone since it ended (retry). Returns its index, or -1.
 */
export function continuedFrom(run, index, { model = null } = {}) {
  const step = run.steps?.[index];
  if (!step) return -1;
  for (let i = index - 1; i >= 0; i--) {
    const s = run.steps[i];
    if (s.agent !== step.agent || (s.role ?? null) !== (step.role ?? null) || !s.started) continue;
    // the same model: as set, or as Claude Code reported running it (modelId: an alias set, the fix naming the model)
    if (s.status !== 'done' || s.tool !== 'claude' || !s.session || (model && s.model !== model && s.modelId !== model)) return -1;
    const ended = Date.parse(s.ended ?? '');
    return (run.retries ?? []).some(r => !(Date.parse(r.at) < ended)) ? -1 : i;
  }
  return -1;
}

/**
 * The turn of a correction going on in its member's earlier session (continuedFrom), which already holds the opening
 * context: what is asked now (asked: lines), the commits since that session ended ([{ sha, subject, files }], null when
 * unknown) and what is left uncommitted, the reports of the steps since (lines) and the rules it keeps. from: the
 * earlier step's number; memory: the member returns its own memory; lead: a team lead's review.
 */
export function continuedSection({ from, asked = [], commits = null, pending = [], reports = [], memory = false, lead = false }) {
  const lines = [
    `Chiefmate continues your session of step ${from} of this run: you already have its instructions and what you read then, so this turn says only what is new.`,
    '',
    ...asked,
    '',
    '## What changed since your session ended',
  ];
  if (!commits) lines.push('Chiefmate could not tell the commits since then: see `git log`.');
  else if (commits.length) {
    lines.push(`Commits since then, oldest first${commits.length > 20 ? ` (the last 20 of ${commits.length})` : ''}; \`git show --stat <sha>\` for the details:`);
    for (const c of commits.slice(-20)) lines.push(`- ${c.sha} ${clip(c.subject, 120)}${c.files.length ? `: ${fileList(c.files, 15)}` : ''}`);
  } else lines.push('No commits since then.');
  if (pending.length) lines.push(`Changed and not committed yet (git status): ${fileList(pending, 30)}.`);
  if (reports.length) lines.push('', '## Reports of the steps since then', ...reports);
  lines.push(
    '',
    '## Rules you keep',
    "Your instructions and Chiefmate's rules from the start of this session still hold.",
    lead
      ? "- Don't change any file: what is wrong goes back to the crew. Your last message is again your review, in the same language and format as before, ending with the blocks your instructions gave, in order: ~~~chiefmate-review, ~~~crew-answers when you answer your crew, and ~~~project-memory, whole and updated."
      : `- Commit your work; never push, switch branches or open pull requests. Your last message is again the step's report, in the same language and with the same final summary headings as before, the full report under the last one${memory ? ', ending with your ~~~agent-memory block: only what changed in your memory (none when nothing did)' : ''}.`,
  );
  return lines;
}

const WRITES = /^(Write|Edit|MultiEdit|NotebookEdit|Delete)$/;
const SHELL = /^(Bash|PowerShell)$/;
const LOOKS = /^(Read|Glob|Grep|LS|TodoWrite|ToolSearch)$/;
const TESTS = /\b(test|tests|smoke|check|lint|pytest|jest|vitest|mocha|tsc|eslint|phpunit)\b/i;
const SPEECH = /cli\.mjs"?\s+say\s/;
const MAX_READ = 4_000_000;
const oneLine = text => String(text ?? '').replace(/\s+/g, ' ').trim();

/** A step's log from a byte offset on, at most its last MAX_READ bytes, from the start of a line. */
function logText(file, offset = 0) {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const from = Math.min(Math.max(0, Number(offset) || 0), size);
    const start = Math.max(from, size - MAX_READ);
    const buffer = Buffer.alloc(size - start);
    readSync(fd, buffer, 0, buffer.length, start);
    const text = buffer.toString('utf8');
    return start > from ? text.slice(text.indexOf('\n') + 1) : text; // started in the middle of a line
  } finally {
    closeSync(fd);
  }
}

/**
 * The web search or the page a tool call opened (WebSearch, WebFetch, a browser's navigation; Codex's and Grok's come
 * under the same names): { kind: 'search' | 'page', text }, or null for any other call.
 */
function visitOf(name, input = {}) {
  const visit = input?.url ?? (name === 'WebSearch' ? input?.query : null);
  if (!visit || !/navigate|fetch|search/i.test(String(name))) return null;
  return { kind: input?.url ? 'page' : 'search', text: clip(oneLine(visit), 200) };
}

/**
 * What a step searched on the web and the pages it opened, from its log, its subagents' turns included, in order and
 * each once, with a coverage note for opaque browser scripts. For the final review (src/runs.mjs, visitLines), a task may
 * forbid putting something in a search, or ask for given sources, and the reports don't show what was looked up.
 */
export function readVisits(file) {
  if (!file || !existsSync(file)) return [];
  const out = [];
  const seen = new Set();
  for (const line of logText(file).split('\n')) {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    if (event.type !== 'assistant' || !Array.isArray(event.message?.content)) continue;
    for (const b of event.message.content) {
      if (b?.type !== 'tool_use') continue;
      // A script can navigate without reporting any URL. Never infer visits from
      // its code or output: these may contain private pages or session data.
      const visit = /__browser_run_code(?:_unsafe)?$/.test(b.name)
        ? { kind: 'note', text: 'A browser script was requested. Its page addresses are unavailable here.' }
        : visitOf(String(b.name ?? ''), b.input ?? {});
      const key = visit ? `${visit.kind} ${visit.text}` : null;
      if (!visit || seen.has(key)) continue;
      seen.add(key);
      out.push(visit);
    }
  }
  return out;
}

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
  const text = logText(file, offset);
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
          const visit = visitOf(name, input);
          if (visit) seen.visits.push(visit.text);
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
    ...requests.map(r => {
      const when = r.done ? ` (${formatDateTime(r.done)})` : '';
      // Settled by the manager itself (src/needs.mjs, settleByManager): it stands as well.
      const answered = r.resolved ? `The manager settled it itself, without ${owner}${when}: "${clip(r.resolved.what, 600)}"` : `${owner} answered${when}: ${answerText(r)}`;
      return `- You asked${r.at ? ` (${formatDateTime(r.at)})` : ''}: "${clip(oneLine(r.what), 300)}"${r.options?.length ? ` [${r.options.join(' | ')}]` : ''}. ${answered}.`;
    }),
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
  const talk = (run.talk ?? []).filter(m => m.step === step && !skip.includes(m.id) && !m.request && m.who !== 'system' && (m.who !== 'agent' || m.kind !== 'request'));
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
    cold: 'its last session was left for over an hour with a long context: rereading it all would cost more than this summary',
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
