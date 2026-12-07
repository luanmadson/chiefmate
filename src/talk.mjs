// The owner's direct conversation with an agent at work. From the agent's panel in the app, the owner writes to the
// step going on; the message reaches the agent without losing its work:
// - when the agent is waiting for the owner (needs-you --wait), the message answers that request and the waiting
//   command hands it over;
// - otherwise the agent's turn ends at a safe point (once the actions under way finish, however long they take: a
//   command waiting for the owner or for the Windows administrator is never cut) and the message is its next
//   turn, in the same Claude Code process: the browser it opened and its commands in the background go on
//   (runClaude's deliver and nextTurn). A message that comes once the step's process is ending resumes the same
//   session (--resume) in a new process instead, on the same branch and working copy.
// Every exchange is kept in the run ("talk"), goes into the step's report and reaches the manager in <situation>.
import { randomUUID } from 'node:crypto';
import { loadConfig, projectCrew } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { LEAD } from './leads.mjs';
import { reportEvent } from './news.mjs';
import { activeRun, liveOf, liveRuns } from './runs.mjs';
import { cleanReply, replyField, withReply } from './reply.mjs';
import { addSpeech } from './speech.mjs';
import { listRuns, readRun, saveRun } from './store.mjs';
import { clip, clipLines, languageName, now } from './util.mjs';

/**
 * Sends a message to the agent of a run going on: the owner's, from the agent's panel, or the manager's (by
 * "manager", cli.mjs guide), recorded as the manager's. replyTo: the earlier message of the talk the owner's answers
 * (src/reply.mjs); the manager's carries none. Returns the message, as recorded.
 */
export function talkTo(runId, text, { by = 'owner', resume = resumeRun, replyTo = null } = {}) {
  const message = String(text ?? '').trim();
  if (!message) throw new Error(t('Write your message to the agent.'));
  const reply = by === 'owner' ? cleanReply(replyTo) : null;
  const id = String(runId ?? '');
  const l = liveOf(id);
  const run = activeRun(id);
  // A task paused in the middle of its step (parked, standby, an update, the account's limit): the owner's message
  // opens a live conversation with its agent and resumes it in the same session (talkToPaused).
  if ((!l || !run) && by === 'owner') return talkToPaused(id, message, resume, reply);
  if (!l || !run || !l.agent || !l.talking) throw new Error(t('No agent is at work on this run now: a message only goes to a step going on.'));
  const who = by === 'manager' ? 'manager' : 'owner';
  const entry = { id: randomUUID().slice(0, 8), at: now(), who, step: l.step, agent: l.agent, text: clip(message, 4000), status: 'pending', ...replyField(reply) };
  (run.talk ??= []).push(entry);
  // The owner's words, or the manager's guidance, go in the agent's speech bubble too (src/speech.mjs).
  addSpeech(run, { step: l.step, agent: l.agent, by: who, text: entry.text });
  // The agent is waiting for the owner right now (its waiting command asked within the last 20 seconds): the owner's
  // message answers that request, and nothing is interrupted. The manager's never answers for the owner.
  const request = who === 'owner' && Date.now() < l.heldUntil ? [...(run.requests ?? [])].reverse().find(r => r.status === 'open' && r.wait && r.step === l.step) : null;
  if (request) {
    Object.assign(request, { status: 'done', done: now(), by: 'owner', answer: entry.text });
    Object.assign(entry, { status: 'delivered', delivered: now(), via: 'request', request: request.id });
  } else if (l.waiting && l.wake) {
    // in a live conversation, the agent waits for this message: it goes in at once
    l.wake();
  } else if (!l.process?.deliver?.()) {
    // Codex and Grok keep no process between turns: the step stops once its actions finish, and resumes with the message
    l.process?.interrupt?.({ patient: true });
  }
  saveRun(run);
  return entry;
}

/** Resumes a paused run (src/queue.mjs), loaded when needed: the queue loads this module. */
const resumeRun = id => import('./queue.mjs').then(q => q.resume(id)).catch(error => console.error('Live conversation, resuming the task:', error.message));

/**
 * The owner's message to a task paused in the middle of a step that kept its Claude session: the live conversation
 * opens (when it was not), the message waits for the step, and the run resumes (resume: src/queue.mjs's). The step
 * then starts with the message in the same session (runs.mjs, untoldTalk), answers it and waits.
 */
function talkToPaused(id, message, resume, reply = null) {
  const config = loadConfig();
  const saved = readRun(id);
  const paused = saved ? pausedStep(saved) : null;
  if (!paused || ['done', 'failed', 'canceled'].includes(saved.status)) throw new Error(t('No agent is at work on this run now: a message only goes to a step going on.'));
  const fallback = talkFallback(saved, paused.n, config);
  if (fallback) throw new Error(fallbackLine(fallback, saved.title, config));
  openTalk(id, { config });
  const run = readRun(id);
  const entry = { id: randomUUID().slice(0, 8), at: now(), who: 'owner', step: paused.n, agent: paused.step.agent, text: clip(message, 4000), status: 'pending', ...replyField(reply) };
  (run.talk ??= []).push(entry);
  addSpeech(run, { step: paused.n, agent: paused.step.agent, by: 'owner', text: entry.text });
  saveRun(run);
  if (['paused', 'waiting'].includes(run.status)) resume(id);
  return entry;
}

/** The messages to a step (the owner's and the manager's) not delivered yet. */
export const pendingTalk = (run, step) => (run.talk ?? []).filter(m => (m.who === 'owner' || m.who === 'manager') && m.status === 'pending' && m.step === step);

/** Records something the agent said in the conversation: its answer to the owner, or a request (needs-you). */
export function agentSays(run, { step, agent, text, kind = 'answer', request = null, replyTo = null }) {
  const entry = { id: randomUUID().slice(0, 8), at: now(), who: 'agent', kind, step, agent, text: clipLines(text, 4000) }; // its lines kept: the panel shows them
  if (request) entry.request = request;
  if (replyTo) entry.replyTo = replyTo;
  (run.talk ??= []).push(entry);
  return entry;
}

/**
 * The next turn of a step: the messages of the owner (and of the manager), and what to do with them. kept: it goes
 * in the same process, whose programs still run. interrupted: when the owner interrupted the turn before (interruptTalk).
 */
export function ownerTurn(messages, config = loadConfig(), { kept = false, live = false, interrupted = null } = {}) {
  const owner = config.owner || 'the owner';
  const fromManager = messages.some(m => m.who === 'manager');
  const fromOwner = messages.some(m => m.who !== 'manager');
  const from = fromManager && fromOwner ? `${owner} and from Chiefmate's manager` : fromManager ? "Chiefmate's manager" : owner;
  if (live) return liveOwnerTurn(messages, config, { kept, fromManager, interrupted });
  const lines = [
    ...(interrupted ? [interruptLine(interrupted, owner)] : []),
    `${messages.length > 1 ? `Messages from ${from}` : `Message from ${from}`}, sent to you directly while you were working${fromOwner ? ' (from the Chiefmate app)' : ''}.`,
    kept
      ? `${messages.length > 1 ? 'They reach' : 'It reaches'} you at a safe point: the branch, the files and this session are as you left them, and the programs you started are still running (the browser, with its pages and sign-ins, and the commands in the background).`
      : 'Your work was paused at a safe point: the branch, the files and this session are as you left them.',
    ...(fromManager ? [`The manager coordinates the crew for ${owner}: follow its guidance as you would ${owner}'s, within the rules you already have.`] : []),
    '',
  ];
  const sender = m => (m.who === 'manager' ? 'the manager' : owner);
  for (const m of messages) lines.push(messages.length > 1 || fromManager ? `[from ${sender(m)}, sent ${formatDateTime(m.at)}]\n${withReply(m.text, m.replyTo, owner)}\n` : withReply(m.text, m.replyTo, owner));
  lines.push(
    '',
    `First answer ${fromOwner ? owner : 'the manager'} in one short message, in ${languageName(config.language || 'en')}: it shows in the app, next to the message.`,
    "Then go on with your part, taking the message into account. When you finish, your last message is still the step's full report.",
  );
  return lines.join('\n');
}

/**
 * The next turn in a live conversation (talkOn): the owner's messages (and the manager's, when it guided meanwhile);
 * the agent answers fully, does what is asked within its step's rules, then ends its turn and waits.
 */
function liveOwnerTurn(messages, config, { kept, fromManager, interrupted = null }) {
  const owner = config.owner || 'the owner';
  const lines = [
    ...(interrupted ? [interruptLine(interrupted, owner)] : []),
    `${messages.length > 1 ? 'Messages' : 'A message'} from ${owner} in a live conversation with you, opened from the Chiefmate app ("Work now" on the project, or your panel): they are talking with you directly, here in your own session, about this task.`,
    kept
      ? 'Your work on your part is paused at a safe point: the branch, the files and this session are as you left them, and the programs you started are still running.'
      : 'Your work on your part was paused at a safe point: the branch, the files and this session are as you left them.',
    ...(fromManager ? [`Some come from Chiefmate's manager, who coordinates the crew for ${owner}: follow its guidance as you would ${owner}'s.`] : []),
    '',
  ];
  const sender = m => (m.who === 'manager' ? 'the manager' : owner);
  for (const m of messages) lines.push(messages.length > 1 || fromManager ? `[from ${sender(m)}, sent ${formatDateTime(m.at)}]\n${withReply(m.text, m.replyTo, owner)}\n` : withReply(m.text, m.replyTo, owner));
  lines.push(
    '',
    `Answer ${owner} fully, in ${languageName(config.language || 'en')}, plainly: your words show in the app as you write them. When they ask you to do something, do it now, in this working copy and on this branch, with your step's rules (commit on the branch, never push), and say what you did.`,
    `Then end your turn and wait: don't go back to your part yet. ${owner} reads your answer and may write again; Chiefmate tells you when the conversation ends, and you go on with your part then, taking it into account.`,
  );
  return lines.join('\n');
}

/** The lines of a step's direct conversation, in the owner's language, for the step's report. */
export function talkLines(run, step, agentName = id => id, config = loadConfig()) {
  const owner = config.owner || t('the owner');
  return (run.talk ?? []).filter(m => m.step === step).map(m => {
    if (m.kind === 'talk-open') return t('{owner} opened a live conversation with {agent}, which waited between messages', { owner, agent: agentName(m.agent) });
    if (m.kind === 'talk-end') return t('The live conversation ended ({why})', { why: endWords(m.why, owner) });
    if (m.kind === 'talk-interrupt') return t('{owner} interrupted {agent}', { owner, agent: agentName(m.agent) });
    if (m.who === 'owner') return t('{owner} guided: "{text}"', { owner, text: clip(m.text, 600) }) + (m.status === 'undelivered' ? ` (${t('not delivered')})` : '');
    if (m.who === 'manager') return t('The manager guided: "{text}"', { text: clip(m.text, 600) }) + (m.status === 'undelivered' ? ` (${t('not delivered')})` : '');
    if (m.kind === 'request') return t('{agent} asked for help: "{text}"', { agent: agentName(m.agent), text: clip(m.text, 400) });
    return t('{agent} answered: "{text}"', { agent: agentName(m.agent), text: clip(m.text, 600) });
  });
}

/** Why a live conversation ended, in the owner's words. */
export const endWords = (why, owner = t('the owner')) => (why === 'idle' ? t('{minutes} minutes with no message', { minutes: TALK_IDLE_MINUTES })
  : why === 'closed' ? t('{owner} closed it', { owner }) : why === 'ended' ? t('the task stopped') : t('{owner} let the task go on', { owner }));

/** The section added to a step's report when the owner talked to the agent during it. Empty when they didn't. */
export function talkSection(run, step, agentName, config = loadConfig()) {
  const talk = (run.talk ?? []).filter(m => m.step === step);
  if (!talk.some(m => m.who === 'owner' || m.who === 'manager' || m.kind === 'talk-interrupt')) return '';
  const lines = talkLines(run, step, agentName, config);
  const heading = talk.some(m => m.who === 'owner' || m.kind === 'talk-interrupt')
    ? t('Direct talk with {owner} during this step', { owner: config.owner || t('the owner') })
    : t('Guidance from the manager during this step');
  return `\n\n---\n**${heading}**\n${lines.map(l => `- ${l}`).join('\n')}`;
}

/** For the manager's <situation>: the direct talk in the runs given (going on and latest), newest last. */
export function talkSituation(runs, owner = 'the owner') {
  const lines = [];
  for (const run of runs) {
    const talk = run.talk ?? [];
    if (!talk.some(m => m.who === 'owner' || m.who === 'manager') && !run.liveTalk) continue;
    const said = talk.slice(-6).map(m => {
      if (m.kind === 'talk-open') return `${owner} opened a live conversation with ${m.agent} (step ${m.step})`;
      if (m.kind === 'talk-end') return `the live conversation ended (${m.why === 'idle' ? `quiet for ${TALK_IDLE_MINUTES} minutes` : m.why === 'closed' ? `${owner} closed it` : m.why === 'ended' ? 'the task stopped' : `${owner} let the task go on`})`;
      if (m.kind === 'talk-interrupt') return `${owner} interrupted ${m.agent} (step ${m.step}): it waits for their next message`;
      if (m.who === 'owner') return `${owner} guided step ${m.step} (${m.agent}): "${clip(m.text, 200)}"`;
      if (m.who === 'manager') return `You (the manager) guided step ${m.step} (${m.agent}): "${clip(m.text, 200)}"${m.status === 'pending' ? ' (waiting for a safe point)' : ''}`;
      return `${m.agent} ${m.kind === 'request' ? 'asked for help' : 'answered'}: "${clip(m.text, 160)}"`;
    });
    const open = run.liveTalk ? ` (NOW: ${owner} is in a live conversation with ${run.liveTalk.agent} since ${formatDateTime(run.liveTalk.since)}; between messages the step waits for them, its clock stopped, and the task goes on when it ends)` : '';
    lines.push(`- [${run.id}] ${run.title}${open}: ${said.join('; ')}`);
  }
  return lines.length
    ? [`Direct talk between ${owner} and the crew (from the agent's panel in the app, and your own "guide"; take it into account, above all in final reviews):`, ...lines.slice(-6)].join('\n')
    : `Direct talk between ${owner} and the crew: none in these runs.`;
}

// ---------- The live conversation: the owner talks with the task's own agent, which waits between messages ----------
//
// "Work now" on a project with a task of the crew going on (src/worknow.mjs), or "Talk live" in the agent's panel,
// opens a live conversation with the agent of the step at work, in the same Claude Code session: it knows everything
// the task read and did. While it is open (run.liveTalk), each message goes in at a safe point as above; the agent
// answers it fully, may do what the owner asks (in the run's working copy and branch, with its step's rules), then
// ends its turn and waits (runs.mjs liveTurn: its process alive, its clock stopped). It ends, and the task goes on in
// the same session with the whole conversation in its context, when the owner lets the task go on, closes the
// conversation, or stays quiet for IDLE_MINUTES (talkSweep). A step paused or parked resumes with the owner's first
// message (resumeFor). Codex and Grok steps, and a team lead's (planning or review, read-only), have no live
// conversation: "Work now" opens a separate session there, as before.

/** Quiet this long, a live conversation ends and the task goes on: the same as a "Work now" session's IDLE_MINUTES (src/worknow.mjs). */
export const TALK_IDLE_MINUTES = 30;

/** Whether a live conversation is open with this step of the run. */
export const talkOn = (run, step) => !!run?.liveTalk && run.liveTalk.step === step;

/** A run's step in its order (1-based): the steps, then the final review. */
const stepAt = (run, n) => [...(run.steps ?? []), ...(run.review ? [run.review] : [])][n - 1] ?? null;

/**
 * Why a step can't hold a live conversation, or null when it can: "tool" (it runs on Codex or Grok: no session kept
 * alive between turns), "lead" (a team lead's planning or review, or the manager's final review: it only reads).
 */
export function talkFallback(run, n, config = loadConfig()) {
  const step = stepAt(run, n);
  if (!step) return 'gone';
  if (step.tool && step.tool !== 'claude') return 'tool';
  if (step === run.review || step.role === 'plan' || [LEAD, 'manager'].includes(step.agent)) return 'lead';
  try {
    if (projectCrew(config, run.project, undefined, { inactive: true })[step.agent]?.lead) return 'lead';
  } catch {
    // the crew can't be read now: the step's own marks decide
  }
  return null;
}

/** The step a run not going on would resume, with the Claude session it kept (step.paused.session), or null. */
function pausedStep(run) {
  if (!['paused', 'waiting', 'queued'].includes(run.status)) return null;
  const all = [...(run.steps ?? []), ...(run.review ? [run.review] : [])];
  const i = all.findIndex(s => s.paused?.session);
  if (i < 0) return null;
  // a run queued again only after its pause (an update, standby, the owner's focus) has its step to resume first
  if (run.status === 'queued' && !run.resumeFirst) return null;
  return { n: i + 1, step: all[i] };
}

/**
 * The tasks of a project whose agent the owner may talk with live, the one at work first: { run, title, step, agent,
 * state ("working", "paused", "parked", "waiting": for the account's limit), on (a conversation open), fallback
 * ("tool", "lead"), note (why it is not going on) }. queued: the project's runs queued and not started, for a line.
 */
export function talkTargets(projectId, { config = loadConfig(), runs = listRuns(), going = liveRuns() } = {}) {
  const targets = [];
  for (const l of going.filter(x => x.project === projectId && x.step && x.agent)) {
    const run = activeRun(l.run);
    if (!run) continue;
    targets.push({ run: run.id, title: run.title, step: l.step, agent: l.agent, state: 'working', on: talkOn(run, l.step), fallback: talkFallback(run, l.step, config), tool: stepAt(run, l.step)?.tool ?? 'claude' });
  }
  const queued = [];
  for (const run of runs.filter(r => r.project === projectId && !going.some(l => l.run === r.id))) {
    const paused = pausedStep(run);
    if (paused) {
      const why = paused.step.paused.why;
      targets.push({
        run: run.id, title: run.title, step: paused.n, agent: paused.step.agent, state: why === 'park' ? 'parked' : run.status === 'waiting' || why === 'limit' ? 'waiting' : 'paused',
        on: talkOn(run, paused.n), fallback: talkFallback(run, paused.n, config), tool: paused.step.tool ?? 'claude', note: run.note ?? null,
      });
    } else if (run.status === 'queued' || run.status === 'waiting') queued.push({ run: run.id, title: run.title });
  }
  return { targets, queued };
}

/**
 * For the agent's panel: the live conversation a run offers now, { step, agent, fallback, paused, on, state, since,
 * from }, or null when there is no step at work nor one paused to resume. l: the run going on, else null.
 */
export function talkView(run, l, config = loadConfig()) {
  if (!run || ['done', 'failed', 'canceled'].includes(run.status)) return null;
  const n = l?.step && l.agent ? l.step : pausedStep(run)?.n;
  if (!n) return run.liveTalk ? { ...run.liveTalk, on: true, state: 'starting', fallback: null, paused: true } : null;
  return { step: n, agent: stepAt(run, n)?.agent ?? null, fallback: talkFallback(run, n, config), paused: !l?.step, on: talkOn(run, n), state: talkState(run, l), since: run.liveTalk?.since ?? null };
}

/** What a live conversation shows in the app: "starting" (the task resumes for it), "pending" (a message waits for a safe point), "stopping" (the owner interrupted it), "answering", "waiting" (for the owner), "working" (no message yet). */
export function talkState(run, l) {
  if (!run?.liveTalk) return null;
  const n = run.liveTalk.step;
  if (!l || l.step !== n) return 'starting';
  if (pendingTalk(run, n).some(m => m.who === 'owner')) return 'pending';
  if (l.waiting) return 'waiting';
  if (l.halting) return 'stopping';
  return l.talkTurn ? 'answering' : 'working';
}

/** A line of the conversation said by Chiefmate (its start, its end), kept with the talk: { who: "system", kind, why }. */
function mark(run, kind, why = null) {
  const entry = { id: randomUUID().slice(0, 8), at: now(), who: 'system', kind, step: run.liveTalk?.step ?? null, agent: run.liveTalk?.agent ?? null, ...(why ? { why } : {}) };
  (run.talk ??= []).push(entry);
  return entry;
}

/** A run's record to change: the one in memory while it goes on, else the one saved. */
const recordOf = id => activeRun(id) ?? readRun(id);

/**
 * Opens a live conversation with the agent of a task (the step at work, or the one a paused run resumes): from "Work
 * now" or the agent's panel. Nothing stops yet: the owner's first message goes in at the next safe point (or resumes
 * the paused task). The manager is told. Returns the conversation ({ run, step, agent, title, since, state }).
 */
export function openTalk(runId, { from = 'panel', config = loadConfig(), tell = true } = {}) {
  const id = String(runId ?? '');
  const run = recordOf(id);
  if (!run) throw new Error(t('Run not found.'));
  const l = liveOf(id);
  const n = l?.step && activeRun(id) ? l.step : pausedStep(run)?.n;
  if (!n || ['done', 'failed', 'canceled'].includes(run.status)) throw new Error(t('No agent is at work on this task now, nor paused in the middle of it: there is no one to talk with.'));
  const fallback = talkFallback(run, n, config);
  if (fallback) throw new Error(fallbackLine(fallback, run.title, config));
  const agent = stepAt(run, n).agent;
  if (!talkOn(run, n)) {
    run.liveTalk = { step: n, agent, since: now(), from };
    mark(run, 'talk-open');
    saveRun(run);
    if (tell) tellManager(`${config.owner || 'The owner'} opened a live conversation with ${agent}, the agent of step ${n} of the run "${run.title}" [${run.id}] (${run.project}), in that step's own session (${from === 'work-now' ? '"Work now" on the project' : "the agent's panel"}). Between messages the agent waits, its clock stopped; the task goes on when the conversation ends (the owner lets it go on, closes it, or is quiet for ${TALK_IDLE_MINUTES} minutes): you are told then. Nothing waits for your answer.`, config);
  }
  return { run: run.id, title: run.title, project: run.project, step: n, agent, since: run.liveTalk.since, state: talkState(run, l) };
}

/** Why there is no live conversation with a task's agent, in the owner's words (see talkFallback). */
export function fallbackLine(why, title, config = loadConfig()) {
  if (why === 'tool') return t('The task "{title}" runs on Codex or Grok, which keep no live session to talk in: this opens a separate session.', { title });
  if (why === 'lead') return t('The task "{title}" is at its team lead\'s step (planning or review), which only reads: this opens a separate session.', { title });
  return t('No agent is at work on this task now, nor paused in the middle of it: there is no one to talk with.');
}

/**
 * Ends a live conversation: why "owner" (the owner let the task go on), "closed" (they closed it), "idle" (quiet for
 * TALK_IDLE_MINUTES), "ended" (the run or its step ended meanwhile). The agent waiting goes back to its part at once,
 * in the same session, told the owner is done (backTurn); one answering goes back once its answer ends. The manager is
 * told. Returns whether a conversation was open.
 */
export function endTalk(runId, why = 'owner', { config = loadConfig() } = {}) {
  const id = String(runId ?? '');
  const run = recordOf(id);
  if (!run?.liveTalk) return false;
  const { step, agent } = run.liveTalk;
  mark(run, 'talk-end', why);
  delete run.liveTalk;
  saveRun(run);
  const l = liveOf(id);
  if (l) {
    l.talkEnded = why;
    l.wake?.();
  }
  const how = why === 'idle' ? `it was quiet for ${TALK_IDLE_MINUTES} minutes` : why === 'closed' ? `${config.owner || 'the owner'} closed it` : why === 'ended' ? 'the run or its step ended meanwhile' : `${config.owner || 'the owner'} let the task go on`;
  tellManager(`The live conversation of ${config.owner || 'the owner'} with ${agent} (step ${step} of the run "${run.title}" [${run.id}]) ended: ${how}.${why === 'ended' ? '' : ' The task goes on in the same session, with the conversation in its context.'}`, config, { later: true });
  return true;
}

/**
 * The owner's Interrupt, from the agent's panel (owner only: never the manager, never an agent): the turn of the step's
 * agent ends now, the actions under way cut, with nothing lost. The step stays in the same session and process, the
 * live conversation opens (when it was not) and the agent waits for the owner's next message, its clock stopped, as
 * after an answer. That message (or the turn sending it back to its part) tells it it was interrupted and to check what
 * was left half done (takeInterrupt). Recorded in the run's talk ("talk-interrupt"); the manager is told. Returns
 * { interrupted, state }: false when the agent already waits for the owner. Throws when no agent of the run is at work.
 */
export function interruptTalk(runId, { config = loadConfig() } = {}) {
  const id = String(runId ?? '');
  const l = liveOf(id);
  const run = activeRun(id);
  if (!l || !run || !l.agent || !l.talking || !l.process) throw new Error(t('The agent is not working now: there is nothing to interrupt.'));
  const fallback = talkFallback(run, l.step, config);
  if (fallback) throw new Error(fallback === 'tool' ? t('This step runs on Codex or Grok, which can only stop at a safe point: write to it instead.') : t("This is a team lead's step, which only reads: it can't be interrupted here."));
  if (l.waiting) return { interrupted: false, state: 'waiting' };
  // Now, the actions under way cut (halt); a process with no input left stops instead, its session kept (interrupt).
  if (!l.process.halt?.() && !l.process.interrupt?.({ cutWaits: true })) throw new Error(t('The agent is not working now: there is nothing to interrupt.'));
  if (!talkOn(run, l.step)) openTalk(id, { config, tell: false });
  Object.assign(l, { talkTurn: true, halting: true });
  Object.assign(mark(run, 'talk-interrupt'), { told: false });
  saveRun(run);
  tellManager(`${config.owner || 'The owner'} interrupted ${l.agent}, the agent of step ${l.step} of the run "${run.title}" [${run.id}] (${run.project}), from its panel: its turn stopped now and it waits for their next message in a live conversation, its clock stopped. Nothing waits for your answer.`, config, { later: true });
  return { interrupted: true, state: 'stopping' };
}

/**
 * The owner's Interrupt not told to the agent yet, now marked told: when it was (the latest), or null. For the turn
 * that follows it (interruptLine).
 */
export function takeInterrupt(run, step) {
  const marks = (run?.talk ?? []).filter(m => m.kind === 'talk-interrupt' && m.step === step && m.told === false);
  for (const m of marks) m.told = true;
  return marks.at(-1)?.at ?? null;
}

/** What the agent is told of the owner's Interrupt (at: when), in its next turn. */
export const interruptLine = (at, owner = 'the owner') => `${owner} interrupted your previous turn at ${formatDateTime(at)}, from the Chiefmate app: it stopped at once, and what you were doing then (a command, an edit, a tool call) may be cut or half done. Check it before you carry on.`;

/** The turn that sends the agent back to its part once the conversation ends (why, as endTalk; interrupted: when the owner interrupted it, not told yet). */
export function backTurn(why = 'owner', config = loadConfig(), interrupted = null) {
  const owner = config.owner || 'the owner';
  const how = why === 'idle' ? `${owner} has been quiet for ${TALK_IDLE_MINUTES} minutes, so the live conversation ended` : why === 'closed' ? `${owner} closed the live conversation` : `${owner} ended the live conversation and lets the task go on`;
  return [
    ...(interrupted ? [interruptLine(interrupted, owner)] : []),
    `${how}.`,
    `Go back to your part now, from where you left it, taking into account everything said and done in the conversation: what ${owner} asked, decided or changed, and what you did for them. Don't wait for more messages: ${owner} may still write, and their messages reach you at a safe point as before.`,
    "When you finish, your last message is still the step's full report; mention there what the conversation changed.",
  ].join('\n');
}

/** The owner's last word in a live conversation, or when it opened. */
const lastOwner = run => [run.liveTalk?.since, ...(run.talk ?? []).filter(m => m.who === 'owner' && m.step === run.liveTalk?.step).map(m => m.at)].filter(Boolean).sort().pop() ?? null;

/**
 * Every minute (server.mjs): a conversation quiet for TALK_IDLE_MINUTES (since the owner's last message, the agent's
 * answer, or when it began to wait) ends, and so does one whose run or step is no longer going on or paused. Never
 * throws. Returns the runs whose conversation ended.
 */
export function talkSweep({ at = Date.now(), runs = null, config = null } = {}) {
  const ended = [];
  try {
    config ??= loadConfig();
    const going = new Map(liveRuns().map(l => [l.run, l]));
    const all = runs ?? listRuns();
    const ids = new Set([...going.keys(), ...all.filter(r => r.liveTalk).map(r => r.id)]);
    for (const id of ids) {
      const run = recordOf(id);
      if (!run?.liveTalk) continue;
      const l = going.get(id);
      const step = stepAt(run, run.liveTalk.step);
      const over = ['done', 'failed', 'canceled'].includes(run.status) || !step || ['done', 'failed', 'skipped'].includes(step.status) || (!l && !pausedStep(run) && run.status !== 'queued');
      const quiet = [lastOwner(run), l?.waitingSince, ...(run.talk ?? []).filter(m => m.who === 'agent' && m.step === run.liveTalk.step).map(m => m.at)].filter(Boolean).sort().pop();
      const idle = !l?.talkTurn || l?.waiting ? quiet && at - Date.parse(quiet) >= TALK_IDLE_MINUTES * 60_000 : false;
      if (over || idle) {
        endTalk(id, over ? 'ended' : 'idle', { config });
        ended.push(id);
      }
    }
  } catch (error) {
    console.error('Live conversations:', error.message);
  }
  return ended;
}

/** Tells the manager (never waits for it), as "Work now" does: "owner_working" news. */
function tellManager(text, config, { later = false } = {}) {
  try {
    reportEvent('owner_working', text, { config, later });
  } catch (error) {
    console.error('Live conversation news:', error.message);
  }
}
