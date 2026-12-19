// The agent in charge of a project: the one the owner talks to directly, from the project's page ("Talk to the agent
// in charge"). It is the project's team lead when it has one, else the main member of the project's crew. The
// conversation is a live session in the app (src/sessions.mjs) with a profile of its own, "project-<id>-charge": it
// carries the project's memory and context, and only this project's. The agent in charge talks, answers and plans,
// but changes nothing: it reads only (no shell, no editing). When there is something to do, it ends its message with a
// ~~~manager-request block; Chiefmate records the request (data/manager/owner-requests.json), shows it on the
// project's page and tells the manager ("owner_request" news). The manager answers with "cli.mjs request <id>
// approve|hold|ask-owner|forward|in-progress|reject" (answerRequest). Each answer goes back to the conversation, and
// each turn's input tells the agent what changed since the turn before (turnChanges).
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { cloneRules, stepAccess } from './access.mjs';
import { loadAgents, loadConfig, projectCrew } from './config.mjs';
import { checkBeforeStating } from './ghrules.mjs';
import { fileRule } from './needs.mjs';
import { formatDate, formatDateTime, t } from './i18n.mjs';
import { LEAD, readMemory, taskTakers } from './leads.mjs';
import { projectCodes } from './matters.mjs';
import { reportEvent } from './news.mjs';
import { deliveryPlace, pendingDeliveries } from './attention.mjs';
import { planItems } from './planning.mjs';
import { powerInfo } from './power.mjs';
import { githubFacts, onGithub } from './prcheck.mjs';
import { citeContext, nowNote } from './prcites.mjs';
import { managerSettlesDelivery, managerSettlesItem } from './pulse.mjs';
import { awaitsSend, othersReview, repoOf } from './pushes.mjs';
import { requestAnswered } from './sessionnews.mjs';
import { holdReason, readSteer } from './steer.mjs';
import { listRuns, readRun } from './store.mjs';
import { clip, DATA, ensureDir, languageName, now, parseLevel, readJson, WORKSPACES, writeJson } from './util.mjs';
import { parseBranchName } from './workspace.mjs';

/** The profile id of a project's conversation with its agent in charge. */
export const chargeProfileId = projectId => `project-${projectId}-charge`;
/** The project of a charge profile id, or null. */
export const chargeProject = profileId => /^project-(.+)-charge$/.exec(String(profileId ?? ''))?.[1] ?? null;

/**
 * Who is in charge of a project: { member, lead } (the team lead when the project has one; else the first member of its
 * own crew, or the generalist of the general crew), or null when its crew has nobody to take work.
 */
export function inCharge(config, projectId, agents = loadAgents(config)) {
  if (!config.projects?.[projectId]) return null;
  const team = projectCrew(config, projectId, agents);
  if (team[LEAD]) return { member: team[LEAD], lead: true };
  const takers = taskTakers(team);
  const member = (config.projects[projectId].crew ? null : takers.generalist) ?? Object.values(takers)[0];
  return member ? { member, lead: false } : null;
}

/** The profile of a project's conversation with its agent in charge (never written to the settings). */
export function chargeProfile(config, projectId) {
  const who = inCharge(config, projectId);
  if (!who) throw new Error(t('{project} has no one in its crew to be in charge.', { project: projectId }));
  const name = config.projects[projectId].name ?? projectId;
  return {
    id: chargeProfileId(projectId), name: t('{project}: {agent}, in charge', { project: name, agent: t(who.member.name ?? who.member.id) }),
    tool: 'claude', project: projectId, library_folder: null, prompt_blocks: [], model: who.member.model ?? config.default_model ?? null,
    cwd: null, mcp: [], auto: true, charge: true, member: who.member.id,
  };
}

// ---------- The requests to the manager ----------

const REQUESTS_MAX = 300;
export const SIZES = ['S', 'M', 'L'];
export const RISKS = ['low', 'medium', 'high'];
const ACTIONS = { approve: 'approved', hold: 'waiting', 'ask-owner': 'owner', forward: 'forwarded', 'in-progress': 'in-progress', reject: 'rejected' };
export const REQUEST_STATUSES = ['pending', ...Object.values(ACTIONS)];
const FINAL = ['approved', 'forwarded', 'in-progress', 'rejected'];
const ANSWERS = Object.keys(ACTIONS).join('|');

const requestsFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'owner-requests.json');
export const readRequests = () => readJson(requestsFile(), []);
const saveRequests = list => writeJson(requestsFile(), list.slice(-REQUESTS_MAX));
const word = x => String(x ?? '').trim().toLowerCase();

/** A size in S, M or L (P/G, as in Portuguese, and the words too). */
function sizeOf(value) {
  const w = word(value);
  if (['s', 'p', 'small', 'pequeno', 'pequena'].includes(w)) return 'S';
  if (['l', 'g', 'large', 'big', 'grande'].includes(w)) return 'L';
  return 'M';
}

function riskOf(value) {
  const w = word(value);
  if (['low', 'baixo', 'baixa'].includes(w)) return 'low';
  if (['high', 'alto', 'alta'].includes(w)) return 'high';
  return 'medium';
}

/** The last ~~~manager-request block of a message, taken out: { text (without it), request (or null), error }. */
export function takeRequest(message) {
  const text = String(message ?? '');
  const re = /^(~{3,}|`{3,})[ \t]*manager-request[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm;
  const found = [...text.matchAll(re)];
  if (!found.length) return { text, request: null, error: null };
  const rest = text.replace(re, '').replace(/\n{3,}/g, '\n\n').trim();
  let data;
  try {
    data = JSON.parse(found.at(-1)[2]);
  } catch (error) {
    return { text: rest, request: null, error: `the request is not valid JSON (${error.message})` };
  }
  const asked = clip(data?.asked, 1000);
  const plan = clip(data?.plan, 2000);
  if (!asked || !plan) return { text: rest, request: null, error: 'the request needs "asked" and "plan"' };
  return { text: rest, request: { asked, plan, size: sizeOf(data.size), risk: riskOf(data.risk), urgency: word(data.urgency) === 'now' ? 'now' : null }, error: null };
}

const sizeWords = { S: 'small', M: 'medium', L: 'large' };
/** The size and the risk in the owner's language. */
export const sizeText = () => ({ S: t('Size S'), M: t('Size M'), L: t('Size L') });
export const riskText = () => ({ low: t('Low risk'), medium: t('Medium risk'), high: t('High risk') });

/**
 * Records a request of the agent in charge and tells the manager. The same plan still pending for the project is not
 * recorded twice. Returns the request.
 */
export function addRequest({ project, session = null, asked, plan, size, risk, urgency = null } = {}, config = loadConfig()) {
  if (!config.projects?.[project]) throw new Error(t('Unknown project: {id}', { id: project }));
  const who = inCharge(config, project);
  const list = readRequests();
  const same = list.find(r => r.project === project && r.status === 'pending' && word(r.plan) === word(plan));
  if (same) return same;
  const r = {
    id: Math.max(0, ...list.map(x => x.id)) + 1, project, session, member: who?.member.id ?? null, memberName: who?.member.name ?? null,
    asked: clip(asked, 1000), plan: clip(plan, 2000), size: sizeOf(size), risk: riskOf(risk), urgency: urgency === 'now' ? 'now' : null,
    status: 'pending', at: now(), note: '', answered_at: null, by: null, run: null, question: null, history: [],
  };
  saveRequests([...list, r]);
  const owner = config.owner || 'the owner';
  reportEvent('owner_request', `${r.memberName ?? 'The agent in charge'}, in charge of ${config.projects[project].name ?? project}, sends you request #${r.id} from its conversation with ${owner}. ${owner} asked: "${clip(r.asked, 300)}". It intends to: ${clip(r.plan, 500)}. Size ${sizeWords[r.size]}, risk ${r.risk}${r.urgency ? `; ${owner} said it can be done now` : ''}. Answer it with node src/cli.mjs request ${r.id} ${ANSWERS} --note "<why, one line>" --level 1|2|3.`, { config });
  return r;
}

/** A project's requests, newest first, with the current state of linked work. */
export function projectRequests(projectId, limit = 12) {
  return readRequests().filter(r => r.project === projectId).reverse().slice(0, limit).map(r => {
    const run = r.run ? readRun(r.run) : null;
    const managerNote = r.by === 'manager' ? r.note : r.history?.findLast(h => h.by === 'manager')?.note;
    return { ...r, history: undefined, managerNote, runTitle: run?.title ?? null, runStatus: run?.status ?? null, merged: !!run?.merged };
  });
}

/** What the manager reads of an answer, or the owner's question card says. */
const describe = r => `request #${r.id} of ${r.project} ("${clip(r.plan, 120)}")`;

/**
 * The manager's answer, or the owner's from an "ask-owner" card. Only approve queues work, and the caller nudges
 * the queue. Forward and in-progress record the destination without queueing work.
 * The level (1 to 3) is the approval level its decision card shows; kept on the request, so the owner's "Authorize" passes it on.
 * The answer goes back to the conversation with the agent in charge. Returns { request, run, question }.
 */
export async function answerRequest(id, action, { note = '', by = 'manager', recommend = null, title = null, summary = null, level = null, project = null, run: runId = null, branchName = null, matter = null } = {}, config = loadConfig()) {
  if (!Object.hasOwn(ACTIONS, action)) throw new Error(t('Answer with approve, hold, ask-owner, forward, in-progress or reject.'));
  const status = ACTIONS[action];
  branchName = parseBranchName(branchName); // checked before anything changes
  // Resolve imports before reading the requests so concurrent answers cannot use the same snapshot.
  const [{ noteSession }, runs, decisions] = await Promise.all([
    import('./sessions.mjs'),
    action === 'approve' ? import('./runs.mjs') : null,
    action === 'ask-owner' ? import('./decisions.mjs') : null,
  ]);
  const list = readRequests();
  const r = list.find(x => x.id === Number(String(id).replace(/^#/, '')));
  if (!r) throw new Error(t('Request {id} not found.', { id }));
  if (FINAL.includes(r.status)) throw new Error(t('Request {id} was already answered: {status}.', { id: r.id, status: r.status }));
  // Taken to the owner: their card decides it, not another answer of the manager's.
  if (r.status === 'owner' && by !== 'owner') throw new Error(t('Request {id} waits for the owner in Needs you.', { id: r.id }));
  // The owner was asked and the manager closed the question without an answer: an approval is still the owner's.
  if (r.askedOwner && action === 'approve' && by !== 'owner') throw new Error(t('{owner} was asked about request {id}: only their answer approves it. Ask again with ask-owner, or hold or reject it.', { owner: config.owner || 'the owner', id: r.id }));
  const why = clip(note, 600);
  const approval = level == null || level === '' ? r.level ?? null : parseLevel(level);
  if (!why && by === 'manager' && action !== 'approve') throw new Error(t('Say why, with --note "<one line>".'));
  if (action === 'forward' && !!project === !!runId) throw new Error(t('Forward to one destination with --project <id> or --run <id>.'));
  if (action === 'in-progress' && !runId) throw new Error(t('Link the existing run with --run <id>.'));
  if (project && !['approve', 'forward'].includes(action)) throw new Error(t('Use --project with approve or forward.'));
  if (runId && !['forward', 'in-progress'].includes(action)) throw new Error(t('Use --run with forward or in-progress.'));
  if (project && !Object.hasOwn(config.projects ?? {}, project)) throw new Error(t('Unknown project: {id}', { id: project }));
  const linkedRun = typeof runId === 'string' && /^[\w-]+$/.test(runId) ? readRun(runId) : null;
  if (runId && !linkedRun) throw new Error(t('Run {id} not found.', { id: runId }));
  if (action === 'in-progress' && !['queued', 'running', 'waiting', 'paused'].includes(linkedRun.status)) {
    throw new Error(t('Run {id} is no longer in progress.', { id: runId }));
  }
  const owner = config.owner || 'the owner';
  let run = null;
  let question = null;
  if (action === 'approve') {
    const projectId = project || r.project;
    const who = inCharge(config, projectId);
    if (!who) throw new Error(t('{project} has no one in its crew to be in charge.', { project: projectId }));
    const instruction = [
      r.plan,
      `What ${owner} asked the agent in charge of the project (request #${r.id}): ${r.asked}`,
      ...(why ? [`The manager's note: ${why}`] : []),
    ].join('\n\n');
    // matter: its board item's (src/matters.mjs), the item the run opens (src/planning.mjs).
    const work = { projectId, instruction, origin: 'owner-request', request: r.id, title, summary, level: approval, branchName, matter };
    run = runs.createRun(who.lead ? { ...work, kind: 'ask' } : { ...work, kind: 'task', agent: who.member.id, review: true }, config);
    r.run = run.id;
  } else if (action === 'ask-owner') {
    const choice = { approve: t('Authorize'), hold: t('Wait'), reject: t('Refuse') }[word(recommend)] ?? null;
    question = decisions.addQuestion({
      question: clip(t('Authorize: {plan}?', { plan: clip(r.plan, 200) }), 300),
      context: [
        t('{owner} asked the agent in charge: {asked}', { owner, asked: clip(r.asked, 500) }),
        `${sizeText()[r.size]}, ${riskText()[r.risk].toLowerCase()}.`,
        ...(why ? [t("The manager's note: {note}", { note: why })] : []),
      ].join('\n'),
      options: [t('Authorize'), t('Wait'), t('Refuse')], recommend: choice, project: r.project, level: approval, request: r.id,
    }, config);
    r.question = question.id;
  } else if (linkedRun) {
    r.run = linkedRun.id;
  } else if (action === 'forward') {
    r.targetProject = project;
  }
  Object.assign(r, { status, note: why, answered_at: now(), by, level: approval });
  r.history = [...(r.history ?? []), { at: now(), action, by, note: why }];
  saveRequests(list);
  // The project's other open sessions hear of it too (src/sessionnews.mjs).
  requestAnswered(r.project, r.id, answerLine(r, owner));
  if (r.session) {
    const target = run ?? linkedRun;
    noteSession(r.session, answerLine(r, owner), {
      kind: 'request', request: r.id, status, by,
      ...(target ? { run: target.id, runTitle: target.title } : {}),
      ...(r.targetProject ? { targetProject: r.targetProject } : {}),
    });
  }
  return { request: r, run, question };
}

/** The answer, in one line, for the conversation with the agent in charge. */
function answerLine(r, owner) {
  const who = r.by === 'owner' ? owner : t('The manager');
  const note = r.note ? ` ${t('Note: {note}', { note: r.note })}` : '';
  return {
    approved: t('{who} authorized request #{id}: the work is in the queue for the crew.', { who, id: r.id }),
    waiting: t('{who} put request #{id} on hold.', { who, id: r.id }),
    owner: t('The manager took request #{id} to you: answer it in Needs you.', { id: r.id }),
    forwarded: t('{who} forwarded request #{id}.', { who, id: r.id }),
    'in-progress': t('{who} linked request #{id} to work already in progress.', { who, id: r.id }),
    rejected: t('{who} refused request #{id}.', { who, id: r.id }),
  }[r.status] + note;
}

/** The owner answered the card of an "ask-owner" (or closed it without answering): the request follows. */
export async function ownerAnswered(q) {
  if (!q?.request) return null;
  const index = q.answer == null ? -1 : q.options.indexOf(q.answer);
  const action = ['approve', 'hold', 'reject'][index] ?? 'hold';
  // What the owner wrote goes with it; written without an option, the request waits on hold with those words.
  const note = q.note || (q.answer == null ? t('closed the question without answering') : '');
  return answerRequest(q.request, action, { by: 'owner', note });
}

/**
 * The manager closed the owner's question about a request (ask-owner close): the request waits for the manager's answer
 * again, but not for its approval (answerRequest). Returns the request, or null when it no longer waited for the owner.
 */
export async function requestBack(id, reason) {
  const { noteSession } = await import('./sessions.mjs');
  const list = readRequests();
  const r = list.find(x => x.id === Number(id));
  if (r?.status !== 'owner') return null;
  Object.assign(r, { status: 'pending', question: null, askedOwner: true, note: clip(reason, 600), answered_at: null, by: 'manager' });
  r.history = [...(r.history ?? []), { at: now(), action: 'question-closed', by: 'manager', note: r.note }];
  saveRequests(list);
  if (r.session) {
    noteSession(r.session, t('The manager closed its question to you about request #{id}: {reason} It answers the request another way.', { id: r.id, reason: r.note }), { kind: 'request', request: r.id, status: 'pending', by: 'manager' });
  }
  return r;
}

/** The manager's line: the requests waiting for its answer, and the ones on hold. */
export function requestsLine(config = loadConfig()) {
  const open = readRequests().filter(r => ['pending', 'waiting'].includes(r.status));
  if (!open.length) return '';
  const line = r => `#${r.id} (${r.project}, ${r.status === 'pending' ? 'waiting for you' : `on hold: ${clip(r.note, 80)}`}, ${sizeWords[r.size]}, risk ${r.risk}${r.urgency ? ', the owner said "now"' : ''}): ${clip(r.plan, 140)}`;
  return `Requests from the agents in charge of the projects, sent from their conversations with ${config.owner || 'the owner'} (answer with node src/cli.mjs request <id> ${ANSWERS} --note "..." --level 1|2|3; node src/cli.mjs request show <id> for the whole request): ${open.slice(0, 8).map(line).join('; ')}.`;
}

// ---------- The project's open matters ----------
// What the agent in charge (and the project's page) knows of the work still open, beyond the clone's main branch:
// the board's open items, the latest runs' final summaries, pending deliveries and the live
// sessions. Only this project's, each list with a ceiling, so a long history never floods the conversation.

const RECENT_FOR = 7 * 24 * 3600_000;
const MAX = { plan: 12, recent: 10, deliveries: 10, sessions: 8, going: 10, prs: 12 };
const OPEN_SESSION = ['login', 'starting', 'open'];
// A run still in Chiefmate's hands: in the queue, going on, paused or waiting for the plan's usage.
const GOING = ['queued', 'running', 'waiting', 'paused'];
const STALE_BOARD = 'the board may be stale: check the main branch before treating it as pending';
// An open item's next step, by its status.
export const NEXT_STEP = {
  proposed: "waits for the manager's triage", triaged: "waits for the owner's decision", approved: 'approved: waits its turn for the crew',
  future: 'kept for later', todo: 'to do, not started', queued: 'its run is in the queue', in_progress: 'its run is going on',
  waiting_owner: 'waits for the owner: approve its delivery or act',
};
/**
 * An open item's status and next step, in words: one waiting on a pull request someone else reviews ("waitsReview",
 * src/pushes.mjs othersReview) waits for that review, not for the owner.
 */
const stateOf = i => (i.waitsReview ? 'waiting for review' : i.withManager ? 'waiting for the manager' : i.status.replace('_', ' '));
const nextOf = i => (i.waitsReview
  ? `waits for ${i.waitsReview.reviewer ? `${i.waitsReview.reviewer}'s` : "someone else's"} review of its pull request (merge_by_owner false), not for the owner: nothing for the owner to approve, and it closes by itself once merged`
  : i.withManager ? 'the manager settles this, no owner approval needed' : NEXT_STEP[i.status] ?? i.status);

/** Whether a record's "project" is projectId: its id, or its name. */
function ofProject(config, projectId) {
  const name = config.projects?.[projectId]?.name;
  return p => p === projectId || (!!name && p === name);
}
/** The board's open items of the project "ours" matches, in the board's order, with no ceiling. */
const openItems = (items, ours) => items.filter(i => ours(i.project) && !i.archived && !['done', 'discarded'].includes(i.status));

/**
 * Why a board item's status disagrees with what Chiefmate and GitHub know (in a few words), or null: "in progress" or
 * "queued" with no run of the crew linked to it, or with a run that already ended; a linked run or a pull request
 * already merged; a pull request it names only in its text closed without merging. byId: the runs by id; merged(item):
 * whether GitHub showed its pull request merged; closed(item): the address of one it names that GitHub showed closed.
 */
function staleReason(i, byId, merged, closed = () => null) {
  const run = i.run ? byId.get(i.run) : null;
  if (run?.merged) return `its run [${run.id}] was already merged`;
  if (merged(i)) return 'its pull request is already merged on GitHub';
  if (closed(i)) return `the pull request it names, ${closed(i)}, was closed on GitHub without merging`;
  if (!['in_progress', 'queued'].includes(i.status)) return null;
  if (!run) return i.run ? `its run [${i.run}] is not in Chiefmate's records` : 'no run of the crew is linked to it';
  if (GOING.includes(run.status)) return null;
  if (run.status === 'done') return `its run [${run.id}] already ended${run.discarded ? ', its delivery discarded' : run.pullRequest || run.delivered ? ', its delivery still pending' : ''}`;
  return `its run [${run.id}] ${run.status === 'failed' ? 'already failed' : 'was canceled'}`;
}

/**
 * Where a run still going stands, in a few words: its step, and what holds it. A waiting run's note was written when it
 * stopped (its account's usage at that moment) and stays while the queue holds it: it is said as such, with the time it
 * waits for.
 */
export function goingState(r, at = Date.now()) {
  const steps = [...(r.steps ?? []), ...(r.review ? [r.review] : [])];
  const index = steps.findIndex(s => s.status === 'running' || s.status === 'pending');
  const step = index >= 0 && r.status !== 'queued' ? `step ${index + 1} of ${steps.length} (${[steps[index].agent, steps[index].role].filter(Boolean).join(', ') || '?'})` : '';
  const until = r.status === 'waiting' && r.notBefore && Date.parse(r.notBefore)
    ? Date.parse(r.notBefore) > at ? `waits until ${formatDateTime(r.notBefore)}${r.limitWait ? " (its account's usage limit)" : ''}`
      : `waited until ${formatDateTime(r.notBefore)}; it starts once its account's usage and the queue allow`
    : '';
  const hold = r.onHold ? `held by ${r.onHold.by ?? 'the manager'}${r.onHold.reason ? `: ${r.onHold.reason}` : ''}`
    : r.waitsAfter?.length ? `waits for run ${r.waitsAfter.join(', ')}` : r.waitsForCopy ? 'waits for the working copy' : until;
  const note = r.note ? (r.status === 'waiting' ? `When it stopped: ${clip(r.note, 160)}` : clip(r.note, 160)) : '';
  return { step, hold, note };
}

/**
 * What keeps every run of the project from starting now, whatever each run's own line says, or null: Chiefmate on
 * standby or stopping (src/power.mjs), the owner's focus (src/steer.mjs: everything paused, this project paused, or out
 * of the focus) or the project set aside (defect: an opening said two runs waited for a 5-hour window at 97%, written
 * when they stopped, when it was at 20% and the owner had paused the crew).
 */
export function crewHold(projectId, owner = 'the owner', { steer = readSteer(), power = powerInfo() } = {}) {
  if (power?.mode === 'stopping') return `Chiefmate is stopping now (${power.target ?? 'stop'}): no run starts.`;
  if (power?.mode === 'standby') return `Chiefmate is on standby since ${formatDateTime(power.since)}, at ${owner}'s choice: no run of any project starts or resumes until ${owner} turns it back on.`;
  const why = holdReason(projectId, steer);
  if (!why) return null;
  const when = `${steer.since ? ` since ${formatDateTime(steer.since)}` : ''}${steer.until ? `, until ${formatDateTime(steer.until)}` : ''}`;
  return {
    all: `${owner}'s focus pauses every project${when}: no run of this project starts until it ends.`,
    focus: `${owner}'s focus is on other projects${when}: no run of this project starts until it ends.`,
    paused: `${owner} paused this project: no run of it starts until they resume it.`,
    hibernated: 'This project is hibernated: no run of it starts.',
    retired: 'This project is retired: no run of it starts.',
  }[why] ?? `No run of this project starts now (${why}).`;
}

/**
 * A project's open matters, only of "projectId": { plan (the board's order, each with "stale" when its status
 * disagrees with the runs or GitHub), going (the runs queued, running, paused or waiting), recent (newest first),
 * deliveries (oldest first), sessions, github (the latest reading of its pull requests on GitHub, src/prcheck.mjs, or
 * null), hold (what keeps all its runs from starting now, crewHold, or null) }. The sessions are given by the caller
 * (src/sessions.mjs imports this module).
 */
export function openMatters(config, projectId, { runs = listRuns(), items = planItems(), sessions = [], github = githubFacts(projectId), hold = crewHold(projectId, config.owner || 'the owner') } = {}) {
  const ours = ofProject(config, projectId);
  const outcome = r => (r.outcome ? [r.outcome.done?.join('; '), r.outcome.change, r.outcome.needs ? `needs the owner: ${r.outcome.needs}` : ''].filter(Boolean).join(' ') : '');
  const byId = new Map(runs.filter(r => ours(r.project)).map(r => [r.id, r]));
  const mergedOn = github?.prs?.filter(p => p.state === 'merged') ?? [];
  const merged = i => mergedOn.some(p => p.items?.includes(i.id) || (i.run && p.run === i.run));
  // A pull request named only in the item's text, closed without merging: on GitHub now, or noted on the item before.
  const closed = i => github?.prs?.find(p => p.state === 'closed' && p.follows?.includes(i.id))?.url
    ?? Object.values(i.pr_outcomes ?? {}).find(o => o.state === 'closed')?.url ?? null;
  const open = openItems(items, ours);
  const plan = open.slice(0, MAX.plan)
    .map(i => {
      const run = byId.get(i.run);
      const review = othersReview(config, i, run);
      const withManager = managerSettlesItem(config, i, run);
      return { id: i.id, title: i.title, status: i.status, priority: i.priority, note: clip(i.recommend_note || i.description, 200), run: i.run ?? null, stale: staleReason(i, byId, merged, closed), withManager, ...(review ? { waitsReview: review } : {}) };
    });
  const order = ['running', 'paused', 'waiting', 'queued'];
  const goingAll = [...byId.values()].filter(r => GOING.includes(r.status));
  const going = goingAll.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || String(a.created).localeCompare(String(b.created)))
    .slice(0, MAX.going).map(r => ({ run: r.id, title: r.title, status: r.status, ...goingState(r) }));
  const waiting = pendingDeliveries(runs.filter(r => ours(r.project)));
  const deliveries = waiting.slice(0, MAX.deliveries).map(({ run: r, waited, stale }) => ({
    run: r.id, title: r.title, summary: clip(r.summary || r.outcome?.change || r.result, 300), pullRequest: r.pullRequest ?? null, branch: r.branch ?? null,
    place: deliveryPlace(r), ended: r.ended, waited, stale,
    withManager: managerSettlesDelivery(config, r, items.find(i => ours(i.project) && i.run === r.id)),
    // Someone else reviews and merges it ("merge_by_owner": false): once sent, it waits for that person, not for the
    // owner; a local branch not sent yet waits for the owner's OK to send it (awaitsSend, src/pushes.mjs).
    byOther: config.projects?.[r.project]?.merge_by_owner === false && !awaitsSend(config, r),
    toSend: config.projects?.[r.project]?.merge_by_owner === false && awaitsSend(config, r),
  }));
  const ended = runs.filter(r => ours(r.project) && ['done', 'failed', 'canceled'].includes(r.status) && r.ended && Date.now() - Date.parse(r.ended) <= RECENT_FOR);
  const recent = ended
    .sort((a, b) => b.ended.localeCompare(a.ended)).slice(0, MAX.recent)
    .map(r => ({ run: r.id, title: r.title, status: r.status, merged: !!r.merged, discarded: !!r.discarded, ended: r.ended, outcome: clip(outcome(r) || r.result, 400) }));
  const open_ = sessions.filter(s => ours(s.project) && !s.charge && OPEN_SESSION.includes(s.status));
  const live = open_.slice(0, MAX.sessions)
    .map(s => ({ id: s.id, name: s.name, tool: s.tool, mode: s.mode === 'app' ? 'app' : 'window', started: s.started ?? s.created }));
  // What the lists leave out past MAX, counted, so the reader knows there is more (never a silent cut).
  const more = { plan: open.length - plan.length, going: goingAll.length - going.length, deliveries: waiting.length - deliveries.length, recent: ended.length - recent.length, sessions: open_.length - live.length };
  return { plan, going, recent, deliveries, sessions: live, github: github ?? null, hold: hold ?? null, more };
}

/** A list's lines, with a last line saying how many more it leaves out (n), if any. */
const withMore = (lines, n, what) => (n > 0 ? [...lines, `- ... and ${n} more ${what}, not listed here.`] : lines);

/** A run still going, in one line. */
const goingLine = r => `- ${r.title} [run ${r.run}]: ${r.status}${r.step ? `, ${r.step}` : ''}${r.hold ? `, ${r.hold}` : ''}.${r.note ? ` ${r.note}` : ''}`;

// Keep the assignment separate from the text so a resumed session also learns when it changes.
const deliveryParty = d => d.byOther ? 'reviewer' : d.toSend ? 'send' : d.withManager ? 'manager' : 'owner';

function deliveryLine(d, owner) {
  const who = d.byOther ? "for someone else's review (nothing for the owner to approve)"
    : d.toSend ? `not sent yet: someone else reviews this project's work, and it reaches them only once ${owner} allows the send on its card (Send pushes the branch and opens the pull request)`
      : d.withManager ? 'the manager settles this, no owner approval needed' : `waiting for ${owner}'s approval`;
  return `${d.title} [run ${d.run}]: ${d.place}, waiting for ${Math.floor(d.waited / 3600_000)} h, ${who}${d.stale && !d.byOther && !d.toSend ? ', stalled' : ''}.${d.summary ? ` ${d.summary}` : ''}`;
}

/** A board item, in one line: its next step, or why the board may be stale. */
const planLine = i => `- #${i.id} ${i.title} (${stateOf(i)}, ${i.priority} priority): ${i.stale ? `WARNING, ${i.stale}: ${STALE_BOARD}` : `next, ${nextOf(i)}`}.${i.note ? ` ${i.note}` : ''}`;

/** The pull requests GitHub was asked about (src/prcheck.mjs), with a plain line when it couldn't answer: [title, lines], or null. */
function githubSection(github, owner) {
  if (!github) return null;
  const at = formatDateTime(github.at);
  const of = p => [
    p.title ? `"${clip(p.title, 100)}"` : '', p.run ? `[run ${p.run}]` : '', p.items?.length ? `(board ${p.items.map(n => `#${n}`).join(', ')})` : '',
    p.follows?.length ? `(named by board ${p.follows.map(n => `#${n}`).join(', ')})` : '', p.cited && !p.run && !p.items?.length && !p.follows?.length ? '(named in the summaries, notes or memory below)' : '',
  ].filter(Boolean).join(' ');
  // Only a pull request Chiefmate keeps something of (a run, a record, a board item) is settled by the reading.
  const kept = p => !!(p.run || p.record || p.items?.length || p.follows?.length);
  const state = p => (p.state
    ? `${p.state === 'closed' ? 'closed without merging' : p.state} on GitHub${p.at ? ` on ${formatDate(p.at)}` : ''}${['merged', 'closed'].includes(p.state) && p.record !== p.state && kept(p) ? ` (Chiefmate's record said ${p.record ?? 'nothing'}; now settled)` : ''}`
    : `${p.record ?? 'unknown'} by Chiefmate's record${p.since ? ` of ${formatDateTime(p.since)}` : ''}, not checked now`);
  const lines = withMore(github.prs.slice(0, MAX.prs).map(p => `- ${p.url} ${of(p)}: ${state(p)}.`.replace(/ {2,}/g, ' ')), github.prs.length - MAX.prs, 'pull requests');
  if (github.failed) lines.unshift(`Could not check GitHub now${github.why ? ` (${clip(github.why, 160)})` : ''}: ${github.checked ? 'the ones marked "not checked now" come' : 'these come'} from Chiefmate's records, at the time each says. Before telling ${owner} one is pending, check it (gh pr view <address>).`);
  return [`### Pull requests of this project, checked on GitHub at ${at}`, lines];
}

/**
 * The open matters, in text for the instructions of the agent in charge and the first message of "Work now" and the
 * free terminal (src/worknow.mjs), whole: each list past its MAX says how many more it leaves out. when: what the heading says of their date; at: when
 * the state was read (the heading carries it); later: how later changes reach the reader (a sentence), or null.
 */
export function mattersText(m, owner = 'the owner', { when = 'now', at = now(), later = null } = {}) {
  const none = 'None.';
  const sections = [
    ['### Planning board: open items', withMore(m.plan.map(planLine), m.more?.plan, 'open items (the planning board has them all)')],
    ['### Runs of this project in the queue or going on (running, paused, waiting or queued)', [
      ...(m.hold ? [`Now: ${m.hold}${m.going?.length ? " This prevails over what each run's line below says of why it waits." : ''}`] : []),
      ...withMore((m.going ?? []).map(goingLine), m.more?.going, 'runs going on or queued'),
    ]],
    githubSection(m.github, owner),
    ['### Deliveries still pending (not merged, not discarded)', withMore(m.deliveries.map(d => `- ${deliveryLine(d, owner)}`), m.more?.deliveries, 'deliveries waiting')],
    ['### Runs of the last 7 days, newest first, with their final summary', withMore(m.recent.map(r => `- ${formatDateTime(r.ended)}, ${r.title} [run ${r.run}]: ${r.merged ? 'merged' : r.discarded ? 'discarded' : r.status}.${r.outcome ? ` ${r.outcome}` : ''}`), m.more?.recent, 'runs of the last 7 days')],
    [`### Live sessions open on this project (${owner} working with an agent)`, withMore(m.sessions.map(s => `- ${s.name} (${s.tool === 'codex' ? 'Codex' : 'Claude Code'}, ${s.mode === 'app' ? 'in the app' : 'in a window'}), open since ${formatDateTime(s.started)}.`), m.more?.sessions, 'live sessions')],
  ].filter(Boolean);
  const text = `## The project's open matters, ${when} (read at ${formatDateTime(at)})

Work already done or under way may not be on the main branch of the current folder yet: a pending delivery lives on its own branch or pull request. Follow the assignment below even if an earlier report asks for approval. An open pull request alone does not mean ${owner} needs to act. The board can lag behind the work: an item marked WARNING may already be done. When ${owner} asks to carry on with a subject, look for it here first, and say where it stands.${later ? ` ${later}` : ''}

${sections.map(([title, lines]) => `${title}\n${lines.length ? lines.join('\n') : none}`).join('\n\n')}`;
  return text;
}

// ---------- The conversation's turns ----------

// The agent in charge reads; it never changes anything, runs commands or starts other agents. No shell, not even for
// gh's reads: with Bash open to a few rules, Claude Code also runs its own read-only commands (grep -r, ls) by itself,
// past the read rules that keep other folders away. It checks a public repository's pull requests with WebFetch.
export const CHARGE_TOOLS = ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite'];
// ListAgents and SendMessage never reach the manager: refused as in every live session (LIVE_REFUSED in src/sessions.mjs).
const CHARGE_REFUSED = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Bash', 'Agent', 'Task', 'ListAgents', 'SendMessage'];

/** The folder of the conversation: your clone of the project, else the crew's working copy (only read here). */
export function chargeFolder(projectId, clone) {
  if (clone) return clone;
  const copy = path.join(WORKSPACES, projectId);
  if (existsSync(copy)) return copy;
  throw new Error(t('{project} has no copy on this computer yet: set "local_clone", or let the crew run it once.', { project: projectId }));
}

/**
 * What one turn of the conversation gets: { system, requests, model, tools, disallowed, addDirs }. The system prompt only
 * counts on the conversation's first turn (a resumed one keeps it): later news comes in the turn's input (turnChanges). cloneOf(project)
 * finds the other projects' own clones, kept out of reach like their working copies; "sessions" are the live sessions' records.
 */
export function chargeTurn(config, session, { cloneOf = () => null, sessions = [] } = {}) {
  const projectId = session.project;
  const project = config.projects?.[projectId];
  if (!project) throw new Error(t('Unknown project: {id}', { id: projectId }));
  const who = inCharge(config, projectId);
  if (!who) throw new Error(t('{project} has no one in its crew to be in charge.', { project: projectId }));
  const libraries = [...new Set([...(project.library ?? []), ...(project.docs ? [project.docs.split('/')[0]] : [])])]
    .map(id => ({ id, dir: path.join(WORKSPACES, '.library', id) })).filter(l => existsSync(l.dir));
  const access = stepAccess({ config, projectId, project, libraries });
  // The other projects' clones, around the conversation's folder and the documentation it reads (a project with no
  // clone of yours talks in its working copy, inside Chiefmate's own clone).
  const deny = cloneRules(config, projectId, [session.cwd, ...access.addDirs], cloneOf);
  return {
    system: chargeSystem(config, projectId, who, { sessions }),
    requests: chargeRequests(projectId, config.owner || 'the owner'),
    model: who.member.model ?? session.model ?? config.default_model,
    tools: CHARGE_TOOLS,
    disallowed: [...CHARGE_REFUSED, ...access.denied, ...deny],
    addDirs: access.addDirs,
  };
}

/** The instructions of the agent in charge: its own (not the manager's work), its role here, the project, the memory and the open matters. */
export function chargeSystem(config, projectId, who = inCharge(config, projectId), { sessions = [] } = {}) {
  const owner = config.owner || 'the owner';
  const project = config.projects[projectId];
  const name = project.name ?? projectId;
  const member = who.member;
  // A lead based on the manager doesn't bring the manager's own work (the conversation, the queue, the reviews).
  const parts = (member.instructionParts ?? []).filter(p => p.key !== 'lead-role' && !(member.lead && member.base === 'manager' && ['agent', 'installation'].includes(p.key)));
  const role = `## Your role here: the agent in charge of ${name}, talking with ${owner}

${owner} talks to you directly from the project's page in the Chiefmate app. You are ${member.name ?? member.id}, ${who.lead ? 'the team lead' : 'the main member of the crew'} of the project ${name}, and the one in charge of it in this conversation. The instructions above describe your usual work in the crew; here you talk, answer questions and plan with ${owner}, in ${languageName(config.language || 'en')}, and you carry out nothing yourself. Ignore what they say about editing, committing, queueing work or Chiefmate's command line.
- You only read: this project's files (the current folder), its documentation and the web. You have no shell and cannot edit, commit, push or publish anything; never ask for it, and don't try another way.
- You see only this project. Other projects' files are out of reach: don't look for them.
- When there is something to do (a change, a fix, research, a text), don't do it: agree on it with ${owner}, then send a request to the manager (Chiefmate), who authorizes it, forwards it to where it belongs, links it to work already going on, asks to wait, or takes it to ${owner} as a decision. Say in one line that you are sending it and what happens next. Send it by ending your message with this block (one request per message):
~~~manager-request
{"asked": "what ${owner} asked, in their words", "plan": "what you intend to do: who in the crew, where (files, pages) and how", "size": "S | M | L", "risk": "low | medium | high", "urgency": "now or empty"}
~~~
  Size: S for minutes and a few lines, M for about an hour and a few files, L for hours or many files. Risk: what could break, or reach people, if it goes wrong. "urgency": "now" only when ${owner} said it can be done right away.
- You reach the manager only with these requests: this holds for the whole conversation. Claude Code's ListAgents/SendMessage do not reach the manager (they see only this conversation's own agents, and are refused here); it never appears in Claude Code's session list either. When you notice an error or failure of Chiefmate itself (a request not understood, outdated information here, a notice that never came), tell ${owner} in one line, without waiting to be asked.
- An authorized request becomes work for the crew. Check who handles its delivery in the current project state. Never merge or publish anything yourself.
- The project's state below is as this conversation started. Each later message of ${owner} starts with what changed since your previous turn, when something did (your requests and the manager's answers, deliveries, runs, the board, the memory, Chiefmate's notices): it is the latest state, and replaces what you read before. Don't send the same request twice; when ${owner} asks how one is going, answer from the latest state.
- Be short and plain: the essentials first, no jargon.`;
  const facts = [
    `## The project: ${name}`,
    [project.about, project.site ? `Site: ${project.site}` : '', project.repository ? `Repository: ${project.repository}` : ''].filter(Boolean).join('\n'),
    ...(project.notes ? ['### Notes for the crew', clip(project.notes, 6000)] : []),
  ].filter(Boolean).join('\n\n');
  const memory = readMemory(projectId);
  // What the memory names (pull requests, board items, runs' branches), with where it stands now (src/prcites.mjs).
  const on = onGithub(project);
  const marks = memory ? nowNote(memory, citeContext(on ? repoOf(project.repository) : '', {
    github: githubFacts(projectId), onGithub: on, items: planItems().filter(i => i.project === projectId), runs: listRuns().filter(r => r.project === projectId),
    code: projectCodes(config.projects)[projectId],
  }), 'the memory') : '';
  const memoryText = memory
    ? `## The project's memory (kept by the team lead; read here, never changed)\n\n${memory}${marks}`
    : "## The project's memory\n\nNone yet.";
  const matters = mattersText(openMatters(config, projectId, { sessions }), owner, { when: 'as this conversation started' });
  return [parts.map(p => p.text).join('').trim(), role, checkBeforeStating(owner, { shell: false }), `## Files for ${owner}\n\n${fileRule(config, projectId)}`, facts, memoryText, matters].filter(Boolean).join('\n\n');
}

/** One request with its latest state: the answer, the notes, and the linked run or project. */
function requestLine(r, owner) {
  const target = r.run ? `; run "${r.runTitle ?? r.run}" [open run](#log/${encodeURIComponent(r.run)})${r.runStatus ? ` (${r.merged ? 'merged' : r.runStatus})` : ''}`
    : r.targetProject ? `; project ${r.targetProject} [open project](#project/${encodeURIComponent(r.targetProject)})` : '';
  const managerNote = r.managerNote ? `; the manager: ${r.managerNote}` : '';
  const ownerNote = r.by === 'owner' && r.note ? `; ${owner}: ${r.note}` : '';
  return `- #${r.id}, ${formatDateTime(r.at)}: ${r.status}${managerNote}${ownerNote}${target}. ${clip(r.plan, 200)}`;
}

/** The request state goes in the turn's input so it also reaches a resumed conversation. */
function chargeRequests(projectId, owner) {
  const lines = projectRequests(projectId, 10).map(r => requestLine(r, owner));
  return `## Your requests to the manager, newest first\n\n${lines.join('\n') || 'None yet.'}`;
}

// ---------- What changed since the previous turn ----------
// Claude Code keeps a conversation's first instructions when it resumes it (--resume ignores a new
// --append-system-prompt-file), and Codex resumes its thread with the message alone: only the turn's own text is read
// fresh. So each turn of a project's session (the agent in charge, "Work now") starts with what changed since the turn
// before: the requests and their answers, the deliveries, the runs, the board, the memory and Chiefmate's notices.
// "seen" is the state the previous turn read, kept in the session's record.

const requestState = r => [r.status, r.managerNote ?? '', r.by === 'owner' ? r.note ?? '' : '', r.run ?? '', r.runStatus ?? '', r.merged ? 'merged' : '', r.targetProject ?? ''].join('|');
const fingerprint = text => createHash('sha1').update(text ?? '').digest('hex').slice(0, 16);

/**
 * What changed for projectId since "seen": { text (empty when nothing did), seen (the state now, for the next turn) }.
 * notices: Chiefmate's notes in the session's history since the previous turn (one of the project's changes,
 * src/sessionnews.mjs, names its "runs": their own lines here are left out). resumed: the conversation goes on
 * (without "seen", it then gets the whole current state once: a session opened before Chiefmate kept it).
 */
export function turnChanges(config, projectId, seen, { notices = [], resumed = true, runs = listRuns(), items = planItems(), sessions = [] } = {}) {
  const owner = config.owner || 'the owner';
  const m = openMatters(config, projectId, { runs, items, sessions });
  const requests = projectRequests(projectId, 30);
  const memory = readMemory(projectId);
  const next = {
    requests: Object.fromEntries(requests.map(r => [r.id, requestState(r)])),
    deliveries: m.deliveries.map(d => d.run), recent: m.recent.map(r => r.run),
    deliveryParties: Object.fromEntries(m.deliveries.map(d => [d.run, deliveryParty(d)])),
    managerItems: m.plan.filter(i => i.withManager).map(i => i.id),
    // Every open item, not only the list's first ones: an item that only moves past its ceiling is neither closed nor new.
    plan: Object.fromEntries(openItems(items, ofProject(config, projectId)).map(i => [i.id, i.status])), memory: fingerprint(memory),
    going: Object.fromEntries(m.going.map(r => [r.run, goingLine(r)])), stale: m.plan.filter(i => i.stale).map(i => i.id),
  };
  if (!resumed) return { text: '', seen: next };
  if (!seen) {
    const memoryNow = `## The project's memory now\n\n${memory ? clip(memory, 3000) : 'None yet.'}`;
    const text = `## The current state (Chiefmate now tells you what changes at each message)\n\n${chargeRequests(projectId, owner)}\n\n${mattersText(m, owner, { when: 'now' })}\n\n${memoryNow}`;
    return { text, seen: next };
  }
  const lines = [];
  // The runs a notice of the project's changes already tells of (src/sessionnews.mjs): their lines here would repeat it.
  const told = new Set(notices.flatMap(n => n.runs ?? []));
  // Your own new request, still with the manager, you already know of.
  for (const r of requests.filter(x => next.requests[x.id] !== seen.requests?.[x.id] && (x.id in (seen.requests ?? {}) || x.status !== 'pending')).reverse()) {
    lines.push(requestLine(r, owner).replace(/^- /, '- Request '));
  }
  for (const d of m.deliveries) {
    const fresh = !seen.deliveries?.includes(d.run);
    const previous = seen.deliveryParties?.[d.run] ?? 'owner';
    if (fresh ? !told.has(d.run) : previous !== deliveryParty(d)) {
      lines.push(`- ${fresh ? 'New delivery' : 'Delivery update'}: ${deliveryLine(d, owner)}`);
    }
  }
  for (const id of (seen.deliveries ?? []).filter(x => !next.deliveries.includes(x) && !told.has(x))) {
    const r = runs.find(x => x.id === id);
    lines.push(`- Delivery no longer pending: ${r?.title ?? id} [run ${id}]${r ? `, ${r.merged ? 'merged' : r.discarded ? 'discarded' : r.status}` : ''}.`);
  }
  for (const r of m.recent.filter(x => !seen.recent?.includes(x.run) && !next.deliveries.includes(x.run) && !told.has(x.run)).reverse()) {
    lines.push(`- Run ended: ${r.title} [run ${r.run}], ${r.merged ? 'merged' : r.discarded ? 'discarded' : r.status}.${r.outcome ? ` ${r.outcome}` : ''}`);
  }
  // The runs going on: a new one, a step or a hold that moved (one that ended is told above, among the runs ended).
  for (const r of m.going.filter(x => seen.going?.[x.run] !== next.going[x.run] && !told.has(x.run))) {
    lines.push(`${seen.going?.[r.run] ? '- Run now: ' : '- Run in the queue or going on: '}${goingLine(r).slice(2)}`);
  }
  for (const i of m.plan.filter(x => seen.plan?.[x.id] !== x.status || (x.stale && !seen.stale?.includes(x.id))
    || x.withManager !== !!seen.managerItems?.includes(x.id))) {
    const what = seen.plan?.[i.id] === i.status ? stateOf(i) : seen.plan?.[i.id] ? `now ${stateOf(i)}` : `new, ${stateOf(i)}`;
    lines.push(`- Board #${i.id} ${i.title}: ${what}; ${i.stale ? `WARNING, ${i.stale}: ${STALE_BOARD}` : `next, ${nextOf(i)}`}.`);
  }
  for (const id of Object.keys(seen.plan ?? {}).filter(x => !(x in next.plan))) {
    const i = items.find(x => String(x.id) === String(id));
    lines.push(`- Board #${id}${i ? ` ${i.title}` : ''}: off the open items${i ? ` (${i.archived ? 'archived' : i.status})` : ''}.`);
  }
  for (const n of notices) lines.push(`- Chiefmate's notice, ${formatDateTime(n.at)}: ${clip(n.text, n.news ? 1500 : 400)}`);
  if (next.memory !== seen.memory) lines.push(memory ? `- The project's memory changed; now:\n${memory}` : "- The project's memory is now empty.");
  if (!lines.length) return { text: '', seen: next };
  const text = `## What changed since your previous turn (the latest state: it replaces what you read before)\n\n${lines.join('\n')}`;
  return { text, seen: next };
}
