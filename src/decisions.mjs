// The owner's decisions as cards, decided with one click: a pull request or a branch to merge, a proposal the manager
// triaged, and a question the manager asked (cli.mjs ask-owner), answered with an option, in the owner's own words, or
// both. Each card says what it is, what changes if approved, the risk and the manager's recommendation, with the
// project beside its number ("PR #34 of Chiefmate").
// An open pull request of the owner's that is no run's has its card too (src/openprs.mjs): Approve merges the commit the
// card showed, Discard closes it. The manager can list, edit and close its open questions (cli.mjs ask-owner list, edit,
// close); one linked to a board item, a run or a pull request closes by itself once that is settled, except one whose
// item a pull request's merge closed by itself, still unanswered: it stays open, and the manager hears. A question's card
// says what changed since it was asked; a click on one drawn before an edit is refused (its revision, "rev").
// What only the owner can do (resume a paused run, sign in, use a reset...) is a card too, with the app's own buttons for
// it (src/actions.mjs); what the manager asks them to do outside the app is a question with "I did it" (--todo).
// Cards are built from the attention notices (src/attention.mjs), so a card leaves when its notice does. "Not now"
// marks the notice as seen (the card fades to the end of the list); every decision reaches the manager as news
// ("owner_decided"; a merge is "merged" news, src/merge.mjs). A project whose work someone else reviews
// ("merge_by_owner": false) shows its pull requests as waiting for that review (thirdPartyCard): no level, no
// recommendation, no Approve, never counted as needing the owner; who reviews, how long, its state on GitHub, a reminder
// to paste there and the owner's own Close. A local delivery of a project whose repository is on GitHub has "Send and
// open the pull request" (src/localpr.mjs): the owner's click records the OK and sends it, with the title and the text
// of the manager's preview when there is one (the only way for someone else's repository, whose delivery not sent yet
// waits for the owner and counts as theirs); "ask-preview" asks the manager to write it. In a project whose
// owner lets its main branch go through a card ("main_push": "card"), a push of the main branch the manager asks for
// (cli.mjs push) becomes a card, with what goes at a glance (commits, files, migrations). So does a cleanup it asks for:
// one of the owner's repositories archived, made private or deleted, or one of their folders moved to the Recycle Bin
// (src/cleanup.mjs).
// Every click is on record (recordDecision in src/store.mjs): who, when, from where, from what to what. What has had
// no effect yet can be undone (undoDecision): the card comes back for another answer. A merge or a discard can't.
// Each card carries the approval level the manager gave its run, item or question ("approval": 1, the manager
// decides and does it; 2, the owner approves; 3, never without the owner; null, not given; always null on work someone
// else reviews, whose badge names that review instead). The app folds apart the level 1 deliveries and proposals and
// counts only the others as needing the owner (managerSettles and countedCard in src/pulse.mjs).
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { actionCard, isAction } from './actions.mjs';
import { afterState } from './after.mjs';
import { addRunLesson } from './agents.mjs';
import { attentionArchive, mainPushNotice, markSeen, pullRequestReview, unmarkSeen } from './attention.mjs';
import { ownerAnswered, requestBack } from './charge.mjs';
import { cleanupCard, cleanupFile, cleanupNews, gh, gitIn, openCleanups } from './cleanup.mjs';
import { loadConfig } from './config.mjs';
import { compareCached, runBrief } from './deliveries.mjs';
import { formatDateTime, locale, t } from './i18n.mjs';
import { localReview, localReviewStatus } from './localreview.mjs';
import { askPreview, sendByOwner, sendOffer } from './localpr.mjs';
import { closePr, discardRun, fixFor, fixState, ghLogin, ghRun, mergePr, mergeRun, prNumber, prRef, verdictOf, viewPr } from './merge.mjs';
import { notOwnerWords, ownerWordsFound, reopenRequest, requestUndoBlock } from './needs.mjs';
import { logPower, REBOOT_CONFIRM_MINUTES, REBOOT_COUNTDOWN_S, rebootRefusal, stopSystem } from './power.mjs';
import { newsPending, pendingNewsRefs, reportEvent, withdrawNews } from './news.mjs';
import { waitOf } from './ongithub.mjs';
import { notify } from './notify.mjs';
import { mergedPrs, notePr, prKey, prState, rereadPr, settlePr } from './openprs.mjs';
import { decideItem, itemUndoBlock, planItem, planItems, undoItemDecision } from './planning.mjs';
import { projectCodes } from './matters.mjs';
import { GRANT_MINUTES, logPush, mainCardProject, mainPushTargets, othersReview, projectReviewer, pushesFile, pushFacts, readPushes, repoOf, samePath, takeGrant } from './pushes.mjs';
import { listRuns, readDecisionLog, readRun, readState, recordDecision, saveDecisionLog, saveRun, UNDO_GRACE_MS } from './store.mjs';
import { localDeliveryClone, namesChiefmate, noTrace } from './workspace.mjs';
import { clip, DATA, ensureDir, now, parseLevel, readJson, writeJson } from './util.mjs';

const QUESTIONS_MAX = 200;
export const OPTIONS_MAX = 6;
const questionsFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'questions.json');
const readQuestions = () => readJson(questionsFile(), []);
/** Every question on record, open or not (a matter's thread tells what became of each, src/thread.mjs). */
export const allQuestions = () => readQuestions();
const saveQuestions = list => writeJson(questionsFile(), list.slice(-QUESTIONS_MAX));
const given = v => v != null && v !== false && String(v).trim() !== '';
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** Whether the owner merges the project's work (the default) or someone else reviews it ("merge_by_owner": false). */
export const mergedByOwner = (config, project) => config?.projects?.[project]?.merge_by_owner !== false;

// ---------- The manager's questions ----------

/**
 * A question for the owner, with the options they answer with: { question, context, options ("A|B|C" or a list),
 * recommend (one of the options), project, level (the approval level, 1 to 3), plan, run, pr (what it is about: once any
 * of them is settled, it closes by itself), todo (an action of the owner's, outside the app: no options, only "I did
 * it") }. It waits as a card until answered, discarded or closed.
 */
export function addQuestion({ question, context, options, recommend, project, level, request = null, reboot = null, close = null, plan = null, run = null, pr = null, todo = false } = {}, config = loadConfig()) {
  const text = clip(question, 300);
  if (!text) throw new Error('The question is missing.');
  if (todo && (given(options) || given(recommend))) throw new Error('With --todo there is nothing to choose: its card has "I did it" and a field to write. Leave --options and --recommend out.');
  const choices = todo ? [t('I did it')] : choicesOf(options);
  const recommended = recommend ? recommendedOf(recommend, choices) : null;
  const approval = parseLevel(level);
  const link = linkOf({ plan, run, pr });
  const id = projectOf(project, config) ?? linkProject(link, config);
  taskOfProject(link, id, config);
  // The manager's own question about a project is about one of its tasks: the owner finds it in that task's matter
  // (src/matters.mjs), through the item, its run or its pull request. Chiefmate's own questions (a request, a restart,
  // a pull request to close) say what they are about.
  if (id && !link && request == null && !reboot && !close) {
    throw new Error(`A question about a project is about one of its tasks: give --plan <task> (682 or ${projectCodes(config.projects)[id] ?? 'AP'}-682; plan add ${id} "<title>" --matter "<matter>" opens one), --run <id> or --pr <...>.`);
  }
  const questions = readQuestions();
  const q = {
    id: Math.max(0, ...questions.map(x => x.id)) + 1, question: text, context: String(context ?? '').trim().slice(0, 2000),
    options: choices, recommend: recommended, project: id, level: approval, at: now(), status: 'open', answer: null, answered_at: null, rev: 1,
    ...(link ? { link } : {}),
    ...(todo ? { todo: true } : {}),
    // A request of a project's agent in charge, taken to the owner (src/charge.mjs): the answer decides it.
    ...(request != null ? { request: Number(request) } : {}),
    // A restart of the computer the manager asked for (askReboot): its first option starts it.
    ...(reboot ? { reboot } : {}),
    // A pull request the manager asks to close with nothing to replace it (askClose): its first option closes it.
    ...(close ? { close } : {}),
  };
  saveQuestions([...questions, q]);
  return q;
}

/** The options as given ("A|B|C" or a list), with no repeated one; Yes and No when there is none. */
function choicesOf(options) {
  const list = (Array.isArray(options) ? options : String(options ?? '').split('|')).map(o => clip(o, 60)).filter(Boolean);
  const choices = list.filter((o, i) => list.findIndex(x => same(x, o)) === i);
  if (!choices.length) choices.push(t('Yes'), t('No'));
  if (choices.length < 2 || choices.length > OPTIONS_MAX) throw new Error(`Give 2 to ${OPTIONS_MAX} options, separated by "|".`);
  return choices;
}

function recommendedOf(recommend, choices) {
  const found = choices.find(o => same(o, recommend));
  if (!found) throw new Error(`The recommendation must be one of the options: ${choices.join(', ')}.`);
  return found;
}

function projectOf(project, config) {
  const id = clip(project, 60);
  if (id && !config.projects?.[id]) throw new Error(`${id} is not a project in the settings.`);
  return id || null;
}

/** The questions still open, oldest first. */
export const openQuestions = () => readQuestions().filter(q => q.status === 'open');
/** One question on record, open or not (cli.mjs ask-owner show), or null. */
export const findQuestion = id => readQuestions().find(q => q.id === Number(String(id ?? '').replace(/^#/, ''))) ?? null;

/**
 * Closes a question: answered with one of its options, what the owner wrote ("note": an explanation with the option,
 * or an answer of their own instead), or both; or discarded (no answer, no note).
 */
function closeQuestion(id, answer, note = null) {
  const questions = readQuestions();
  const q = questions.find(x => x.id === Number(id));
  if (!q) throw new Error(`Question ${id} not found.`);
  if (q.status !== 'open') throw new Error(q.status === 'closed' ? closedWords(q) : `Question ${id} was already ${q.status}.`);
  const picked = given(answer) ? answer : null;
  const choice = picked == null ? null : q.options.find(o => same(o, picked));
  if (picked != null && !choice) throw new Error(`Answer with one of: ${q.options.join(', ')}.`);
  const written = clip(String(note ?? '').trim(), 2000);
  Object.assign(q, { status: choice || written ? 'answered' : 'dismissed', answer: choice, answered_at: now() }, written ? { note: written } : {});
  saveQuestions(questions);
  return q;
}

/** A question answered or discarded comes back open (its answer undone, undoDecision). */
function reopenQuestion(id, was) {
  const questions = readQuestions();
  const q = questions.find(x => x.id === Number(id));
  if (!q || q.status !== was) throw new Error(t('This decision can no longer be undone.'));
  Object.assign(q, { status: 'open', answer: null, answered_at: null });
  delete q.note;
  saveQuestions(questions);
  return q;
}

/** The "owner_decided" news of a question closed from its card: the option, what the owner wrote, or the discard. */
export function questionNews(q) {
  const asked = `your question #${q.id} "${q.question}"`;
  if (q.todo && q.status === 'answered') {
    return `The owner ${q.answer ? 'says they did' : 'wrote about'} what you asked of them, #${q.id} "${q.question}"${q.note ? `, and wrote: ${q.note}` : ''}. Check it where you can and go on from there.`;
  }
  if (q.status !== 'answered') return `The owner discarded ${asked} from the app without answering it.`;
  const mine = q.recommend ? ` (You had recommended "${q.recommend}".)` : '';
  if (!q.answer) return `The owner answered ${asked} from the app in their own words, choosing none of the options: "${q.note}".${mine}`;
  return `The owner answered ${asked} from the app: "${q.answer}".${q.note ? ` And wrote: "${q.note}".` : ''}${mine}`;
}

// ---------- What a question is about ----------

/**
 * A question's link: { plan, run, pr, was (how each stood) }, or null. Refused when one doesn't exist or is already
 * settled.
 */
function linkOf({ plan, run, pr }) {
  const link = {};
  // 682, #682 or AP-682 (src/matters.mjs): a code not its project's is refused.
  if (given(plan)) link.plan = planItem(plan).id;
  if (given(run)) {
    link.run = String(run).trim();
    if (!/^[\w-]+$/.test(link.run) || !readRun(link.run)) throw new Error(`Run ${run} not found.`);
  }
  if (given(pr)) {
    link.pr = prRef(pr)?.url;
    if (!link.pr) throw new Error('Which pull request? Its address, or <account>/<repository>#<number>.');
  }
  if (!Object.keys(link).length) return null;
  const stands = linkStands(link);
  const settled = stands.find(x => x.settled);
  if (settled) throw new Error(`${settled.name} is already ${settled.state}: there is nothing left to ask about it.`);
  return { ...link, was: Object.fromEntries(stands.map(x => [x.of, x.state])) };
}

/**
 * A question's task is of the question's project: one of another project's is refused, or the owner would find the
 * question in a matter that is not its project's.
 */
function taskOfProject(link, project, config) {
  const item = link?.plan != null && project ? planItems().find(i => i.id === link.plan) : null;
  if (!item || item.project === project || item.project === config.projects?.[project]?.name) return;
  throw new Error(`Item #${item.id} is of the project ${item.project}, not of ${project}: give one of ${project}'s tasks, or --project ${item.project}.`);
}

/** The project of a question's link, when it was given none. */
function linkProject(link, config) {
  if (!link) return null;
  const repo = link.pr && prRef(link.pr).repo;
  const id = (link.plan && planItems().find(i => i.id === link.plan)?.project) || (link.run && readRun(link.run)?.project)
    || (repo && Object.entries(config.projects ?? {}).find(([, p]) => typeof p?.repository === 'string' && repoOf(p.repository) === repo)?.[0]);
  return id && config.projects?.[id] ? id : null;
}

/**
 * How what a question is about stands now: [{ of (plan, run, pr), name (for the manager), state, settled (why it closes
 * the question, for the owner) }]. Nothing for what can't be told: never a guess.
 */
function linkStands(link, { items = planItems(), runs = null } = {}) {
  const found = [];
  const item = link.plan && items.find(i => i.id === link.plan);
  if (item) {
    const state = item.archived ? 'archived' : item.status;
    const values = { number: item.id };
    found.push({
      of: 'plan', name: `Item #${item.id}`, state,
      settled: { done: t('Item #{number} of the board is done.', values), discarded: t('Item #{number} of the board was discarded.', values), archived: t('Item #{number} of the board was archived.', values) }[state] ?? null,
    });
  }
  const run = link.run && (runs?.find(r => r.id === link.run) ?? readRun(link.run));
  if (run) {
    const state = runState(run);
    const values = { title: clip(run.title ?? run.id, 80) };
    found.push({
      of: 'run', name: `Run ${run.id}`, state,
      settled: { merged: t('Its task "{title}" was merged.', values), discarded: t('Its task "{title}" was discarded.', values), canceled: t('Its task "{title}" was canceled.', values) }[state] ?? null,
    });
  }
  if (link.pr) {
    const key = prKey(link.pr);
    const of = (runs ?? listRuns()).find(r => r.pullRequest && prKey(r.pullRequest) === key);
    const state = { merged: 'merged', discarded: 'closed' }[of && runState(of)] ?? prState(key) ?? 'open';
    const values = { number: prRef(link.pr).number };
    found.push({
      of: 'pr', name: `Pull request ${key}`, state,
      settled: { merged: t('PR #{number} was merged.', values), closed: t('PR #{number} was closed.', values) }[state] ?? null,
    });
  }
  return found;
}

const runState = r => (r.merged ? 'merged' : r.discarded ? 'discarded' : r.status);

/** The addresses the open questions follow (src/openprs.mjs reads their state). */
export const linkedPrs = () => openQuestions().map(q => q.link?.pr).filter(Boolean);

/**
 * The questions whose item, run or pull request is settled now close, each on record and told to the manager. One whose
 * item a pull request's merge closed by itself ("done_by_pr", followCitedPrs in src/planning.mjs), with nothing else it is
 * about settled, stays open: the owner's answer may still be needed (CH-878: an item closed on a part of its work, and the
 * owner's question about it with it, unanswered); the manager hears of it once ("held" on its link). Returns the ones closed.
 */
export function closeLinkedQuestions({ config = loadConfig(), items = null, runs = null } = {}) {
  const linked = openQuestions().filter(q => q.link);
  if (!linked.length) return [];
  items ??= planItems();
  const closed = [];
  const held = [];
  for (const q of linked) {
    const item = q.link.plan != null ? items.find(i => i.id === q.link.plan) : null;
    const byPr = Boolean(item && !item.archived && item.status === 'done' && item.done_by_pr);
    const settled = linkStands(q.link, { items, runs }).find(x => x.settled && !(byPr && x.of === 'plan'));
    if (!settled) {
      if (byPr && !q.link.held) held.push({ q, item });
      continue;
    }
    const done = markClosed(q.id, { by: 'chiefmate', reason: settled.settled });
    recordClose(done, { by: 'chiefmate', via: 'auto' }, config);
    reportEvent('question_closed', `Your question #${q.id} "${clip(q.question, 120)}" to the owner closed by itself: ${settled.name} is ${settled.state}. Nothing to do.`, { routine: true, config });
    closed.push(done);
  }
  if (held.length) {
    const questions = readQuestions();
    for (const { q } of held) {
      const x = questions.find(y => y.id === q.id);
      if (x?.link) x.link.held = now();
    }
    saveQuestions(questions);
    for (const { q, item } of held) {
      reportEvent('merged', `Board item #${item.id} "${clip(item.title, 100)}" (project ${item.project}) closed by itself on the merge of ${item.pr}, and your question #${q.id} "${clip(q.question, 120)}" to the owner about it is still unanswered: it stays open. If it no longer applies, close it (ask-owner close ${q.id} --reason "<why>"); if the item is not done, open it again (plan set ${item.id} --status <its status>).`, { routine: true, config, project: item.project });
    }
  }
  return closed;
}

/** What changed since a question was asked, for its card: at most 4 plain lines, none when nothing did. */
export function questionChanges(q, { config = loadConfig(), items = planItems(), runs = listRuns() } = {}) {
  // The manager's edits, each kind once: from what it first was to what it is.
  const edits = new Map();
  for (const c of q.changes ?? []) edits.set(c.what, { from: edits.has(c.what) ? edits.get(c.what).from : c.from, to: c.to });
  const nothing = t('none');
  const said = [
    ['recommend', e => t('The recommendation went from "{from}" to "{to}".', { from: e.from ?? nothing, to: e.to ?? nothing })],
    ['options', e => t('The options went from {from} to {to}.', { from: (e.from ?? []).join(' / '), to: (e.to ?? []).join(' / ') })],
    ['question', () => t('The manager rewrote the question.')],
    ['context', () => t("The manager rewrote the question's details.")],
  ].filter(([what]) => edits.has(what) && JSON.stringify(edits.get(what).from) !== JSON.stringify(edits.get(what).to))
    .map(([what, words]) => words(edits.get(what))).slice(0, 2);
  const linked = (q.link ? linkStands(q.link, { items, runs }) : []).map(x => {
    const was = q.link.was?.[x.of];
    if (!was || was === x.state) return '';
    if (x.of === 'plan') {
      // Waiting on a pull request someone else reviews (src/pushes.mjs othersReview): theirs, not the owner's.
      const item = items.find(i => i.id === Number(q.link.plan));
      const theirs = !!item && !!othersReview(config, { ...item, status: 'waiting_owner' }, item.run ? runs.find(r => r.id === item.run) ?? null : null);
      const word = s => (s === 'waiting_owner' && theirs ? t('waiting for a third-party review') : stateWord(s));
      return t('Item #{number} of the board: {from} → {to}.', { number: q.link.plan, from: word(was), to: word(x.state) });
    }
    return x.of === 'run' ? t('Its task: {from} → {to}.', { from: stateWord(was), to: stateWord(x.state) }) : '';
  }).filter(Boolean).slice(0, 3 - said.length);
  // The project's deliveries merged since, the runs' and the pull requests that are no run's.
  const merged = !q.project ? [] : [
    ...runs.filter(r => r.project === q.project && r.merged && String(r.merged.at ?? '') > q.at).map(r => ({ at: r.merged.at, title: r.title ?? r.id })),
    ...mergedPrs(q.project, q.at),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const list = merged.slice(0, 3).map(m => `"${clip(m.title, 60)}"`).join(', ');
  const deliveries = merged.length
    ? [t('Merged in {project} since: {list}.', { project: projectName(config, q.project), list: merged.length > 3 ? `${list} ${t('and {count} more', { count: merged.length - 3 })}` : list })]
    : [];
  return [...said, ...linked, ...deliveries];
}

/** A board item's or a run's state, in words. */
const stateWord = state => ({
  proposed: t('proposed'), triaged: t('waiting for you'), approved: t('approved'), future: t('later'), todo: t('to do'), queued: t('queued'),
  in_progress: t('in progress'), waiting_owner: t('waiting for you'), waiting: t('waiting'), running: t('in progress'), paused: t('paused'),
  done: t('done'), failed: t('failed'), canceled: t('canceled'), merged: t('merged'), discarded: t('discarded'), archived: t('archived'),
})[state] ?? state;

// ---------- The manager's own hand on its open questions ----------

function openOne(id) {
  const q = readQuestions().find(x => x.id === Number(String(id ?? '').replace(/^#/, '')));
  if (!q) throw new Error(`Question ${id ?? '?'} not found.`);
  if (q.status !== 'open') throw new Error(`Question ${q.id} is no longer open (${q.status}).`);
  return q;
}
const closedWords = q => t('This question was closed: {reason}', { reason: q.closed?.reason ?? '' });

/** A question closed without the owner's answer: by the manager, or by itself (its link settled). */
function markClosed(id, { by, reason }) {
  const questions = readQuestions();
  const q = questions.find(x => x.id === id);
  Object.assign(q, { status: 'closed', closed: { at: now(), by, reason: clip(reason, 300) } });
  saveQuestions(questions);
  return q;
}
const recordClose = (q, { by, via }, config) => recordDecision({ kind: 'question', ref: `question:${q.id}`, label: questionLabel(q, config), title: q.question, from: 'pending', to: 'closed', answer: q.closed.reason, by, via });

/**
 * The manager closes an open question, with its reason ("cli.mjs ask-owner close"), on record as its own. What an option
 * would start follows: a request of an agent in charge is the manager's to answer again, with the request command (never
 * to approve: the owner was asked); a restart is refused on record.
 */
export async function closeOwnQuestion(id, { reason } = {}, config = loadConfig()) {
  const open = openOne(id);
  if (!given(reason)) throw new Error('Say why, with --reason "<text>": the owner sees it among the recent decisions.');
  const q = markClosed(open.id, { by: 'manager', reason });
  if (q.reboot) logPower({ action: 'reboot', outcome: 'refused', by: q.reboot.by, reason: q.reboot.reason, why: `the manager closed its question: ${q.closed.reason}` });
  recordClose(q, { by: 'manager', via: 'cli' }, config);
  const request = q.request ? await requestBack(q.request, q.closed.reason) : null;
  return { question: q, request };
}

/**
 * The manager edits an open question ("cli.mjs ask-owner edit"): only the fields given. Its revision goes up, so a click
 * on the card as it was before is refused. One whose option starts something keeps its words and options.
 */
export function editQuestion(id, fields = {}, config = loadConfig()) {
  const q = openOne(id);
  if (q.todo && (given(fields.options) || given(fields.recommend))) throw new Error(`Question ${q.id} asks the owner to do something (--todo): it has no options. Change its words, context, level or project, or close it.`);
  const starts = q.reboot ? 'restarts the computer' : q.request ? `answers request #${q.request}` : q.close ? `closes ${q.close.pr}` : null;
  // A close's context shows the comment GitHub gets (askClose): it stays too, or the owner would approve another one.
  if (starts && (given(fields.question) || given(fields.options) || (q.close && given(fields.context)))) {
    throw new Error(`An option of question ${q.id} ${starts}, so its words and options${q.close ? ' (and the comment in its context)' : ''} stay as they are: the owner must answer exactly what would happen. Close it (ask-owner close ${q.id} --reason "...") and ask again instead.`);
  }
  const next = { ...q };
  if (given(fields.question)) next.question = clip(fields.question, 300);
  if (given(fields.context)) next.context = String(fields.context).trim().slice(0, 2000);
  if (given(fields.options)) next.options = choicesOf(fields.options);
  if (given(fields.recommend)) {
    next.recommend = next.options.find(o => same(o, fields.recommend)) ?? (same(fields.recommend, 'none') ? null : recommendedOf(fields.recommend, next.options));
  } else if (q.recommend) {
    next.recommend = next.options.find(o => same(o, q.recommend)) ?? null;
    if (!next.recommend) throw new Error(`Your recommendation "${q.recommend}" is no longer among the options: give the new one with --recommend <option>, or --recommend none.`);
  }
  if (given(fields.level)) next.level = parseLevel(fields.level);
  if (given(fields.project)) next.project = same(fields.project, 'none') ? null : projectOf(fields.project, config);
  // Its task (--plan): the owner finds the question in that task's matter (src/matters.mjs), and it closes by itself
  // once the task is settled. A question with no project takes the task's.
  let taken = false;
  if (given(fields.plan)) {
    const { plan, was } = linkOf({ plan: fields.plan });
    next.link = { ...(q.link ?? {}), plan, was: { ...(q.link?.was ?? {}), plan: was.plan } };
    if (!given(fields.project) && !next.project) [next.project, taken] = [linkProject(next.link, config), true];
  }
  taskOfProject(next.link, next.project, config);
  const changed = ['question', 'context', 'options', 'recommend', 'level', 'project'].filter(k => JSON.stringify(next[k] ?? null) !== JSON.stringify(q[k] ?? null));
  if ((next.link?.plan ?? null) !== (q.link?.plan ?? null)) changed.push('task');
  if (!changed.length) throw new Error(`Nothing to change in question ${q.id}: give --question, --context, --options, --recommend <option>|none, --level, --project or --plan.`);
  const at = now();
  const short = v => (typeof v === 'string' ? clip(v, 120) : v ?? null);
  const was = k => (k === 'task' ? q.link?.plan : q[k]);
  const is = k => (k === 'task' ? next.link?.plan : next[k]);
  // Only what the owner answers changes the card: a click on it as it was is still good after its task was given (and
  // the project it took from the task).
  next.rev = changed.some(k => k !== 'task' && !(k === 'project' && taken)) ? (q.rev ?? 1) + 1 : q.rev ?? 1;
  next.changes = [...(q.changes ?? []), ...changed.map(k => ({ at, what: k, from: short(was(k)), to: short(is(k)) }))].slice(-40);
  saveQuestions(readQuestions().map(x => (x.id === q.id ? next : x)));
  return { question: next, changed };
}

// ---------- A restart of the computer the manager asks for ----------

/**
 * The manager's restart outside away mode: a question card, answered by the owner. Its first option starts the restart
 * (within REBOOT_CONFIRM_MINUTES); the other, or a discard, refuses it. One open at a time: asking again gives it, or
 * replaces it once its confirmation is no longer valid. runs: [{ title, project }]; sessions: [{ name }].
 */
export function askReboot({ by = 'manager', reason, runs = [], sessions = [] }, config = loadConfig()) {
  const open = openQuestions().find(q => q.reboot);
  if (open && !staleReboot(open)) return open;
  if (open) {
    closeQuestion(open.id, null);
    logPower({ action: 'reboot', outcome: 'expired', by: open.reboot.by, reason: open.reboot.reason, question: open.id });
  }
  const yes = t('Restart now');
  const context = [
    t('Why: {reason}', { reason }),
    runs.length ? t('Runs that pause at a safe point and resume first after the restart: {list}', { list: runs.map(r => `${r.title} (${r.project})`).join('; ') }) : t('No run is going on.'),
    sessions.length ? t('Live sessions open (they carry on after the restart, a window opens again): {list}', { list: sessions.map(s => s.name).join('; ') }) : '',
    t('Windows restarts after a {seconds}-second countdown, which you can cancel in the app. This confirmation is valid for {minutes} minutes.', { seconds: REBOOT_COUNTDOWN_S, minutes: REBOOT_CONFIRM_MINUTES }),
  ].filter(Boolean).join('\n');
  // "Don't restart", not "Not now": the card's own "Not now" only leaves it for later.
  return addQuestion({ question: t('The manager asks to restart the computer. Restart now?'), context, options: [yes, t("Don't restart")], recommend: yes, level: 3, reboot: { by, reason, yes } }, config);
}

/** Whether the owner's answer to a restart's question is its first option (askReboot). */
const rebootYes = (q, answer) => !!q?.reboot && same(answer, q.reboot.yes);
/** Whether a restart's question is older than its confirmation may be (REBOOT_CONFIRM_MINUTES). */
const staleReboot = (q, at = Date.now()) => at - Date.parse(q.at) > REBOOT_CONFIRM_MINUTES * 60_000;

// ---------- A pull request closed with nothing to replace it ----------
// "cli.mjs close-pr <run> | --pr <address> --reason": the owner said to close it (in the manager's conversation, or on a
// question card of its own), and no newer run replaces it (that is closeReplaced, src/merge.mjs). GitHub closes it with
// the reason as its comment; the branch stays and it can be reopened there. A run's leaves "Needs you" at once.

/** A project of Chiefmate whose repository is this one ("owner/name", lowercase), or null. */
const repoProject = (repo, config) => Object.entries(config.projects ?? {}).find(([, p]) => typeof p?.repository === 'string' && repoOf(p.repository) === repo)?.[0] ?? null;

/**
 * What closing would do, without doing it: a run's pull request (by the run, or by its address), or one that is no run's
 * opened by the account gh is signed in to (from a fork too: closing is not merging). Never one merged; one already
 * closed on GitHub only settles ("already"). In a project with no trace, or a repository of no project, the comment must
 * not name Chiefmate.
 */
export async function closeTarget({ run, pr, reason } = {}, config = loadConfig(), { gh = ghRun } = {}) {
  const comment = clip(String(reason ?? '').trim(), 1000);
  if (!comment) throw new Error(t('Say why with --reason: it is the comment the pull request gets on GitHub, as the owner would write it.'));
  let found = given(run) ? readRun(String(run).trim()) : null;
  if (given(run) && !found) throw new Error(t('Run not found.'));
  if (found && !found.pullRequest) throw new Error(t('The run {run} has no pull request to close.', { run: found.id }));
  const ref = prRef(found ? found.pullRequest : pr);
  if (!ref) throw new Error(t('Which pull request? Its address, or <account>/<repository>#<number>.'));
  found ??= listRuns().find(r => {
    const of = prRef(r.pullRequest);
    return of?.repo === ref.repo && of.number === ref.number;
  }) ?? null;
  const project = found?.project ?? repoProject(ref.repo, config);
  if (found?.merged) throw new Error(t('This run was already merged.'));
  if (found && ['queued', 'running', 'waiting', 'paused'].includes(found.status)) throw new Error(t('The run {run} is not over yet: its pull request closes once it is.', { run: found.id }));
  if (found?.discarded) throw new Error(t('The pull request of {run} was already closed.', { run: found.id }));
  if ((!project || noTrace(config.projects?.[project])) && namesChiefmate(comment)) throw new Error(t('This project carries no trace of Chiefmate: the comment must not name it.'));
  const view = await viewPr(ref.url, gh);
  if (view.state === 'MERGED') throw new Error(t('{url} was already merged.', { url: ref.url }));
  if (!found) {
    const login = await ghLogin(gh);
    const author = String(view.author?.login ?? '');
    if (author.toLowerCase() !== login.toLowerCase()) {
      throw new Error(t('{url} was opened by {author}, not by the account signed in to gh: only its author closes it, on GitHub.', { url: ref.url, author: author || '?' }));
    }
  }
  return {
    kind: found ? 'run' : 'pr', run: found?.id ?? null, url: ref.url, repo: ref.repo, number: ref.number, project, projectName: project ? projectName(config, project) : ref.repo,
    title: found?.title ?? String(view.title ?? ''), branch: found?.branch ?? String(view.headRefName ?? ''), comment, already: view.state === 'CLOSED',
  };
}

/**
 * Closes it (closeTarget) on the owner's say: "owner" (their key, or their click on the question card: fromCard), or
 * "manager" with their own words (ownerSaid, found in their messages of the last day by ownerWordsFound). A run is
 * marked discarded, so its card leaves "Needs you"; one that is no run's settles its card (settlePr). On record with the
 * owner's decisions (a card's answer by decide); it can't be undone here (GitHub reopens it).
 */
export async function closeUnreplaced({ run, pr, reason, ownerSaid } = {}, { by = 'owner', via = 'cli', fromCard = false, conversation, gh = ghRun, config = loadConfig() } = {}) {
  const who = by === 'manager' ? 'manager' : 'owner';
  let said = null;
  if (who === 'manager') {
    said = clip(String(ownerSaid ?? '').trim(), 500);
    if (!said) throw new Error(t("Give the owner's own words with --owner-said."));
    if (!ownerWordsFound(said, conversation)) throw new Error(notOwnerWords());
  }
  const p = await closeTarget({ run, pr, reason }, config, { gh });
  if (!p.already) {
    const r = await gh('pr', 'close', p.url, '--comment', p.comment);
    // What counts is GitHub's state, as in closePr.
    const state = await viewPr(p.url, gh).then(x => x.state, () => null);
    if (state !== 'CLOSED' && (r.code !== 0 || state)) throw new Error(t("GitHub didn't close the pull request: {output}", { output: clip(r.output, 500) }));
  }
  const discarded = { at: now(), by: who, how: 'pr', reason: p.comment, ...(said ? { ownerSaid: said } : {}) };
  if (p.run) {
    const saved = readRun(p.run);
    saved.discarded = discarded;
    saveRun(saved);
  }
  settlePr(p.url, 'closed', config);
  // A card's answer is on record and told by decide; the manager knows what it closed itself.
  if (!fromCard) {
    const label = t('PR #{number} of {project}', { number: p.number, project: p.projectName });
    recordDecision({ kind: 'merge', ref: p.run ?? p.url, label, title: p.title || p.url, from: 'pending', to: 'discarded', answer: said ?? p.comment, by: who, via });
  }
  if (who === 'owner' && !fromCard) reportEvent('owner_decided', `The owner closed pull request ${p.url}${p.run ? ` of run ${p.run}` : ''} "${p.title}" (${p.project ? `project ${p.project}` : p.projectName}) with nothing to replace it: ${p.comment}`, { config, project: p.project ?? null });
  return { ...p, discarded };
}

/**
 * The manager asks the owner on a card of its own (a question whose first option closes it), for a pull request that is
 * no run's and has no card yet: a run's is discarded on its own delivery card, and a card already open is that matter's.
 */
export async function askClose({ run, pr, reason } = {}, config = loadConfig(), { gh = ghRun } = {}) {
  const p = await closeTarget({ run, pr, reason }, config, { gh });
  if (p.kind === 'run') throw new Error(t('{url} is of run {run}: the owner discards it on its delivery card in Needs you, or tells you so in the conversation (--owner-said).', { url: p.url, run: p.run }));
  if (p.already) throw new Error(t('{url} is already closed on GitHub: nothing to ask.', { url: p.url }));
  if (prState(p.url) === 'open') throw new Error(t('{url} already has its card in Needs you, with Discard.', { url: p.url }));
  const open = openQuestions().find(q => q.close?.pr === p.url);
  if (open) return open;
  const yes = t('Close the pull request');
  const context = [
    t('Comment it gets on GitHub: {comment}', { comment: p.comment }),
    t('The branch {branch} stays, and the pull request can be reopened on GitHub.', { branch: p.branch || '-' }),
  ].join('\n');
  return addQuestion({
    question: t('Close {label} ("{title}") without merging it?', { label: t('PR #{number} of {project}', { number: p.number, project: p.projectName }), title: clip(p.title, 120) }),
    context, options: [yes, t('Keep it open')], recommend: yes, project: p.project, level: 2, pr: p.url, close: { pr: p.url, reason: p.comment, yes },
  }, config);
}

/** Whether the owner's answer to such a question is its first option (askClose). */
const closeYes = (q, answer) => !!q?.close && same(answer, q.close.yes);

// ---------- The manager's pushes ----------
// A branch other than the main one goes at once ("cli.mjs push <folder> <branch>", or git push itself). The main
// branch, only in a project with "main_push": "card" (a project without pull requests), and only through "cli.mjs
// push": a request here and a card with what it carries; once the owner allows it (that repository, branch, folder and
// commits, once, within GRANT_MINUTES), the same command sends it. The main branch of any other project never goes
// this way: only through a merge.

const PUSHES_MAX = 100;
const PUSH_OPEN_FOR = 24 * 3600_000; // a request not answered in a day leaves the cards
export { pushesFile };
const cliPush = p => `node src/cli.mjs push "${p.dir.replaceAll('\\', '/')}" ${p.branch}`;
/** A push in words, for the manager's news. */
const pushWhat = p => `push of the main branch ${p.branch} of ${p.project ?? p.repo} to ${p.repo}`;

/** Whether a request still has its card: only while its project lets the main branch go through one. */
const mainCardOn = (config, p) => config?.projects?.[p.project]?.main_push === 'card';

/** The requests still waiting for the owner, oldest first (only the main branch's, the manager's own). */
export const openPushes = (list = readPushes(pushesFile())) => list.filter(p => p.status === 'open' && p.main && !p.session && Date.now() - Date.parse(p.at) < PUSH_OPEN_FOR);

/**
 * A push request of the main branch for the owner: { dir, remote, src, branch, repo, commits, count, files, fileCount,
 * migrations, migrationCount, tip, command, project }. Null when the same one waits (then brought up to date).
 */
export function addPushRequest({ dir, remote, src, branch, repo, commits = [], count = 0, files = [], fileCount = 0, migrations = [], migrationCount = 0, tip = '', command = '', project = null }) {
  const list = readPushes(pushesFile());
  const same = p => p.repo === repo && p.branch === branch && p.src === src && samePath(p.dir, dir);
  // The commit the source is at goes with what the card shows: the grant serves only that one (src/pushes.mjs, grantFor).
  const what = { commits: commits.slice(0, 20), count, files: files.slice(0, 20), fileCount, migrations: migrations.slice(0, 20), migrationCount, tip, command: clip(command, 500) };
  const open = openPushes(list).find(same);
  if (open) {
    // Asked again: what it would send now.
    Object.assign(open, what);
    writeJson(pushesFile(), list);
    return null;
  }
  const request = { id: randomUUID().slice(0, 8), status: 'open', repo, branch, dir, remote, src, ...what, main: true, project, at: now() };
  writeJson(pushesFile(), [...list, request].slice(-PUSHES_MAX));
  const notice = mainPushNotice(request, loadConfig());
  notify(notice.title, notice.text, 'chiefmate:decisions', { urgent: true });
  return request;
}

/**
 * "cli.mjs push <folder> <branch>" (to its "origin"): a branch other than the main one is pushed at
 * once ({ pushed }); the main branch of a project with "main_push": "card" opens the owner's card ({ waiting, again })
 * and, once allowed, is pushed once with the commits the card showed ({ pushed, main: true }); the main branch of any
 * other project is refused. Never a forced push.
 */
export function pushBranch({ dir, branch, remote = 'origin', config = loadConfig() }) {
  const folder = path.resolve(String(dir ?? ''));
  branch = String(branch ?? '').trim();
  if (!/^\w[\w./-]*$/.test(branch) || branch.includes('..') || branch.startsWith('refs/')) throw new Error(`"${branch}" is not a branch name.`);
  if (!gitIn(folder, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).ok) throw new Error(`${folder} has no branch ${branch}.`);
  const target = { dir: folder, remote, src: branch, branch };
  const facts = pushFacts(target);
  const send = () => {
    const sent = gitIn(folder, 'push', remote, `refs/heads/${branch}:refs/heads/${branch}`);
    if (!sent.ok) throw new Error(`The push failed: ${sent.err || sent.out}`);
  };
  if (!facts.main) {
    send();
    return { pushed: { ...target, repo: facts.repo, count: facts.count } };
  }
  const project = mainCardProject(mainPushTargets(config), folder, facts.repo);
  if (project == null) throw new Error(`${branch} is the main branch of ${facts.repo || folder}: it goes to GitHub only through a merge (merge --yes). Nothing was sent.`);
  const grant = takeGrant(pushesFile(), target, facts);
  if (grant) {
    try {
      send();
    } catch (error) {
      throw new Error(`${error.message}. The owner's grant was used: run the same command again to ask once more.`);
    }
    return { pushed: { ...target, repo: facts.repo, count: facts.count, project: project || null }, main: true };
  }
  const request = addPushRequest({ ...target, ...facts, command: cliPush(target), project: project || null });
  return { waiting: request ?? openPushes().find(p => p.repo === facts.repo && p.branch === branch && samePath(p.dir, folder)) ?? null, again: !request };
}

/** The owner's answer to a request kept in "file": allowed (once, for GRANT_MINUTES) or refused. Returns the request. */
function answerRequest(file, open, id, allow) {
  const list = readPushes(file);
  const p = list.find(x => x.id === String(id ?? ''));
  if (!p || !open([p]).length) throw new Error(t('This decision is no longer pending.'));
  Object.assign(p, allow
    ? { status: 'allowed', decided: now(), expires: new Date(Date.now() + GRANT_MINUTES * 60_000).toISOString() }
    : { status: 'refused', decided: now() });
  writeJson(file, list);
  return p;
}

/** A push or cleanup request answered comes back open, its grant taken back. Refused once used or past its day. */
function reopenRequestIn(file, open, id, was) {
  const list = readPushes(file);
  const p = list.find(x => x.id === String(id ?? ''));
  if (!p || p.status !== was || !open([{ ...p, status: 'open' }]).length) throw new Error(t('This decision can no longer be undone.'));
  p.status = 'open';
  delete p.decided;
  delete p.expires;
  writeJson(file, list);
  return p;
}

/** The owner's answer to a push request: allowed (once, for GRANT_MINUTES) or refused. Returns the request. */
export const answerPush = (id, allow) => answerRequest(pushesFile(), openPushes, id, allow);

/** The manager's line: its push requests of the main branch waiting for the owner, and the ones allowed and not used yet. */
export function pushesLine() {
  const list = readPushes(pushesFile()).filter(p => p.main && !p.session);
  const open = openPushes(list);
  const allowed = list.filter(p => p.status === 'allowed' && Date.parse(p.expires) > Date.now());
  const parts = [
    open.length ? `waiting for the owner's card: ${open.map(p => `the main branch ${p.branch} to ${p.repo}`).join('; ')}` : '',
    allowed.length ? `allowed by the owner, once each: ${allowed.map(p => `the main branch ${p.branch} to ${p.repo} from ${p.dir}, until ${formatDateTime(p.expires)} (${cliPush(p)})`).join('; ')}` : '',
  ].filter(Boolean);
  return parts.length ? `Your pushes: ${parts.join('. ')}.` : '';
}

// ---------- The manager's new repositories ----------
// "cli.mjs repo-create <name> --private --from <folder>" creates the repository at once, always private, in the
// account gh is signed in to, adds it to the folder as "origin" and sends the folder's branch as its first main branch.
// From then on it is like any other repository: its main branch only through Chiefmate's merge.

const REPO_NAME = /^[A-Za-z0-9_.-]{1,100}$/;

/**
 * What creating the repository "name" from "dir" would do, checked now: { owner, name, repo, dir, branch, commits,
 * count }, or { problem } when it can't: a bad name, not the top folder of a git repository, no branch or commit, a
 * remote "origin" already there, gh not signed in, or a repository of that name already in the account.
 */
export function repoFacts({ name, dir }) {
  name = String(name ?? '').trim();
  if (!REPO_NAME.test(name) || /^\.+$/.test(name) || /\.git$/i.test(name)) return { problem: `"${name}" is not a valid repository name: letters, digits, ".", "-" and "_" only.` };
  if (!dir) return { problem: 'Which folder? --from <folder>' };
  const folder = path.resolve(String(dir));
  const top = gitIn(folder, 'rev-parse', '--show-toplevel');
  if (!top.ok || !samePath(top.out, folder)) return { problem: `${folder} is not the top folder of a git repository.` };
  const branch = gitIn(folder, 'symbolic-ref', '--short', 'HEAD').out;
  if (!branch) return { problem: `${folder} has no branch checked out.` };
  if (!gitIn(folder, 'rev-parse', '--verify', '-q', 'HEAD').ok) return { problem: `${folder} has no commit yet: commit its files first.` };
  if (gitIn(folder, 'remote').out.split('\n').includes('origin')) {
    return { problem: `${folder} already has a remote "origin" (${gitIn(folder, 'remote', 'get-url', 'origin').out}): it has a repository already.` };
  }
  const login = gh('api', 'user', '--jq', '.login');
  if (!login.ok || !login.out) return { problem: `GitHub's command line (gh) is not signed in, or GitHub did not answer: ${login.err}` };
  const repo = `${login.out}/${name}`;
  const seen = gh('repo', 'view', repo, '--json', 'name');
  if (seen.ok) return { problem: `${repo} already exists on GitHub: choose another name.` };
  if (!/could not resolve|not found/i.test(seen.err)) return { problem: `Could not check whether ${repo} exists: ${seen.err}` };
  const commits = gitIn(folder, 'log', '--format=%h %s', '-n', '20', branch).out.split('\n').filter(Boolean);
  const count = Number(gitIn(folder, 'rev-list', '--count', branch).out) || commits.length;
  return { owner: login.out, name, repo, dir: folder, branch, commits, count };
}

/** The owner's answer to a cleanup request (src/cleanup.mjs): allowed (once, for GRANT_MINUTES) or refused. Returns the request. */
export const answerCleanup = (id, allow) => answerRequest(cleanupFile(), openCleanups, id, allow);

/**
 * "cli.mjs repo-create": the repository created at once, always private, the folder's "origin" and its branch sent
 * ({ created }). Throws what refuses it (public, a bad name, one that exists) or what failed.
 */
export function repoCreate({ name, from, description = '', visibility = '' }) {
  if (visibility !== 'private') {
    throw new Error(visibility
      ? 'Chiefmate never creates a public or internal repository: only a private one (--private).'
      : 'Say --private: Chiefmate creates only private repositories.');
  }
  const facts = repoFacts({ name, dir: from });
  if (facts.problem) throw new Error(facts.problem);
  const fail = (what, r, next) => {
    throw new Error(`${what}: ${r.err || r.out}. ${next}`);
  };
  const byHand = "Tell the owner what is left, for them to finish by hand; don't try it another way.";
  const text = clip(description, 300);
  const made = gh('repo', 'create', facts.repo, '--private', ...(text ? ['--description', text] : []));
  if (!made.ok) fail(`GitHub did not create ${facts.repo}`, made, 'Check the name and try again.');
  const url = `https://github.com/${facts.repo}.git`;
  const remote = gitIn(facts.dir, 'remote', 'add', 'origin', url);
  if (!remote.ok) fail(`${facts.repo} was created (private), but the folder's remote "origin" could not be added`, remote, byHand);
  const sent = gitIn(facts.dir, 'push', '-u', 'origin', `refs/heads/${facts.branch}:refs/heads/${facts.branch}`);
  if (!sent.ok) fail(`${facts.repo} was created (private) and is the folder's "origin", but its branch ${facts.branch} could not be sent`, sent, byHand);
  // The remote's default branch, known here too: later pushes to it are pushes of the main branch.
  gitIn(facts.dir, 'remote', 'set-head', 'origin', facts.branch);
  return { created: { ...facts, description: text, url: made.out.split('\n').find(l => /^https?:\/\//.test(l)) || `https://github.com/${facts.repo}`, at: now() } };
}

// ---------- The cards ----------

const projectName = (config, id) => config.projects?.[id]?.name ?? id ?? '';
// The name of a project's team lead ("lead" in its settings; projectLead in src/config.mjs gives the same default).
const projectLeadName = (config, id) => (typeof config.projects?.[id]?.lead === 'object' && config.projects[id].lead?.name) || 'Team lead';
const firstLine = text => String(text ?? '').split('\n').map(l => l.trim()).find(Boolean) ?? '';
const plainVerdict = text => String(text ?? '').replace(/[*_`>#]/g, '').replace(/\s+/g, ' ').trim();
const verdicts = new Map(); // run id -> the final review's verdict, read once (the file doesn't change after the run)

// The label of a recommendation, at the start of a line: after a list's mark, or after an item's code of the owner's
// lettering ("G.", "B2.", "4)"), as the manager's verdicts number their parts like its other answers. "Decision" and
// "Verdict" count only with their colon ("Decision: approve"), never as a word of a sentence.
const CODE = String.raw`(?:[a-z]{1,2}\d{0,2}[.)]\s+|\d{1,2}[.)]\s+)?`;
const LABEL = String.raw`(?:(?:my\s+|minha\s+|i\s+)?(?:recommend(?:ation)?|recomenda[çc][ãa]o|recomendo)\b\s*[:.—–-]?|(?:decision|decis[ãa]o|verdict|veredito)\s*[:.—–-])`;
const OPINION = String.raw`(?:opinion(?:\s+for\s+the\s+reviewer)?|parecer(?:\s+para\s+quem\s+revisa)?)\b\s*[:.—–-]?`;
const labelOf = forReviewer => new RegExp(`^${CODE}(?:${LABEL}${forReviewer ? `|${OPINION}` : ''})\\s*`, 'i');
// A recommendation in the middle of a line ("What I fixed: nothing. Recommendation: approve."): the rest of that line.
const INLINE = /\b(?:recommendation|recomenda[çc][ãa]o)\s*[:—–]\s*(.+)$/i;
// A verdict's last or first line that is the verdict itself, with no label: its words alone, then a stop ("Approve with
// caveats.", "Aprovar, com uma ressalva: ..."); and the lines the review writes for the record after it ("Corrections:",
// "Retouches:", src/tools.mjs), which are not.
const VERDICT_WORD = new RegExp(String.raw`^(?:pode\s+|can\s+)?(?:do not approve|don't approve|n[ãa]o aprovar|approved?|aprovar|aprovad[oa]|aprovo|reject(?:ed)?|recusar|(?:not\s+)?ready(?:\s+to\s+merge)?|(?:n[ãa]o\s+est[áa]\s+)?pront[oa](?:\s+para\s+juntar)?)`
  + String.raw`(?:,?\s+(?:with|com)\s+(?:\S+\s+){0,2}(?:caveats?|ressalvas?|conditions|condi[çc][õo]es))?\s*(?:[.,;:!(—–-]|$)`, 'i');
const RECORD_LINE = /^(?:corrections|retouches)\s*:/i;
// What says to approve it, to approve it with caveats, or not to (in a verdict's first sentence, but caveats anywhere).
const NOT_APPROVE = /^(?:reject|recus|discard|descart)|\b(?:do not|don't|not|n[ãa]o)\s+(?:approv|aprov|merge|junt)/;
const NOT_READY = /^(?:reject|recus)|\b(?:do not|don't|not)\s+(?:approv|ready|merge)|\bn[ãa]o\s+(?:aprov|est[áa]\s+pront|junt)/;
const CAVEATS = /\bcaveat|ressalva|\bwith conditions|\bcom condi/;
const NO_CAVEATS = /\b(?:no|without)\s+caveats?\b|\bsem\s+ressalvas?\b|\bsem\s+condi[çc][õo]es\b/g;

/**
 * The recommendation in the final review's verdict (the manager's, or the team lead's in a delegated review), which
 * also says what it fixed or checked and the risks: { short, text, act }. "short" is the verdict alone ("Approve with
 * caveats"), "text" the recommendation's own words. It is read only on the line of its label ("Recommendation:" or
 * "Decision:", in English or Portuguese, the last one when there are more), else on a last or first line that is the
 * verdict itself ("Approve."); with neither, there is none (all empty): never a guess from a word elsewhere in the
 * verdict, such as "refused" in what the manager checked. Its words say it at their start ("Do not approve, ...").
 * "forReviewer": the verdict of work someone else reviews, an opinion for that person ("Opinion:" label too): its
 * "short" says how ready it is, and it never points at a button of the owner's (act null).
 */
export function verdictRecommendation(review, { forReviewer = false } = {}) {
  const lines = String(review ?? '').split('\n').map(l => plainVerdict(l).replace(/^[-+•]\s*/, '')).filter(Boolean);
  const label = labelOf(forReviewer);
  const at = lines.findLastIndex(l => label.test(l));
  let text = at >= 0 ? lines[at].replace(label, '') || lines[at + 1] || '' : '';
  if (!text) text = lines.map(l => INLINE.exec(l)?.[1]).filter(Boolean).at(-1) ?? '';
  const said = lines.filter(l => !RECORD_LINE.test(l));
  if (!text) text = [said.at(-1), said[0]].find(l => VERDICT_WORD.test(l ?? '')) ?? '';
  text = text.trim().replace(/^./, c => c.toUpperCase());
  if (!text) return { short: '', text: '', act: null };
  const v = text.toLowerCase();
  const first = v.split(/[.;:!?](?:\s|$)/)[0];
  const caveats = CAVEATS.test(v.replace(NO_CAVEATS, ''));
  let short = '';
  if (forReviewer) {
    if (NOT_READY.test(first)) short = t('Not ready');
    else if (caveats) short = t('Ready, with caveats');
    else if (/\bapprov|\baprov|\bready\b|\bpront[oa]\b|\bmerge\b|\bjuntar\b/.test(first)) short = t('Ready to merge');
    return { short: short || clip(text.split(/[.:;,(]/)[0], 60), text: clip(text, 240), act: null };
  }
  // "act": the card's button it points to (ui/outcomes.js): not approving one is discarding it.
  let act = null;
  if (NOT_APPROVE.test(first)) [short, act] = [t('Do not approve'), 'discard'];
  else if (/\bapprov|\baprov/.test(first)) [short, act] = caveats ? [t('Approve with caveats'), 'approve'] : [t('Approve'), 'approve'];
  return { short: short || clip(text.split(/[.:;,(]/)[0], 60), text: clip(text, 240), act };
}

/** The final review's verdict and who wrote it ({ text, by: 'manager' or 'lead' }), or null. */
function runVerdict(run) {
  if (!verdicts.has(run.id)) verdicts.set(run.id, verdictOf(run));
  return verdicts.get(run.id);
}

/** The run behind a merge notice: "pr:<run>", or the board item's run ("plan:<n>:..."). */
function noticeRun(notice, items) {
  if (notice.run) return readRun(notice.run);
  const item = items.find(i => notice.id.startsWith(`plan:${i.id}:`));
  return item?.run ? readRun(item.run) : null;
}

/** A time on a card: the hour today ("22:47"), else the date and hour. */
function cardTime(iso) {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? new Intl.DateTimeFormat(locale(), { timeStyle: 'short' }).format(d) : formatDateTime(iso);
}

/**
 * Why a merge card has no Approve now (src/merge.mjs): a merge that failed ("mergeFailed", until the work is merged or a
 * check finds it merges cleanly again), or a conflict found before any click ("conflict"). { kind: failed | conflict,
 * text, files, retry (a failure that was not a conflict: tried again only with "retry", once its cause is fixed),
 * progress (the fix's: queued, running, ready, merged, or "manager" when there is none), fix }, or null.
 */
function mergeHold(run, runs) {
  const failed = run.mergeFailed;
  const cleanSince = at => run.mergeCheck?.clean && String(run.mergeCheck.at) > String(at);
  const kind = failed && !(failed.conflict && cleanSince(failed.at)) ? 'failed' : run.conflict ? 'conflict' : null;
  if (!kind) return null;
  let text;
  if (kind === 'conflict') {
    text = t('In conflict with {base} since {time}: it no longer merges cleanly, so approving it would fail.', { base: run.conflict.base ?? 'main', time: cardTime(run.conflict.at) });
  } else {
    const pr = failed.how !== 'local';
    const values = { base: failed.base ?? 'main', why: clip(failed.why, 160) };
    const problem = failed.conflict
      ? pr ? t('GitHub refused it: a conflict with {base}', values) : t('the merge into {base} failed: a conflict', values)
      : pr ? t('GitHub refused it: {why}', values) : t('the merge failed: {why}', values);
    text = failed.by === 'manager' ? t('The manager tried to merge it at {time}; {problem}.', { time: cardTime(failed.at), problem })
      : t('You approved at {time}; {problem}.', { time: cardTime(failed.at), problem });
  }
  const conflict = kind === 'conflict' || failed.conflict;
  const fix = conflict ? fixFor(run, runs()) : null;
  return {
    kind, text, files: run.conflict?.files ?? [], retry: kind === 'failed' && !failed.conflict,
    progress: conflict ? fixState(fix) : 'manager', fix: fix ? { run: fix.id, title: fix.title, url: fix.pullRequest ?? null } : null,
  };
}

/** "PR #34 of Chiefmate", "Branch x of Riffdex": a run's delivery, as its card and the record name it. */
function deliveryLabel(run, config) {
  const name = projectName(config, run.project);
  const number = prNumber(run.pullRequest);
  return run.pullRequest
    ? number ? t('PR #{number} of {project}', { number, project: name }) : t('Pull request of {project}', { project: name })
    : t('Branch {branch} of {project}', { branch: run.branch ?? '-', project: name });
}

/** A merge on record with the owner's decisions, from a card, the run's page or the manager's: it can't be undone. */
export function recordMerge(id, { by = 'owner', via = 'app', ownerSaid = null } = {}, config = loadConfig()) {
  const run = readRun(String(id ?? ''));
  if (!run?.merged || run.merged.by === 'outside') return null;
  return recordDecision({ kind: 'merge', ref: run.id, label: deliveryLabel(run, config), title: run.title ?? run.id, from: 'pending', to: 'merged', by, via, answer: ownerSaid });
}

/** The merge of a pull request that is no run's (mergePr in src/merge.mjs), on record with the owner's decisions. */
export const recordPrMerge = (m, { by = 'owner', via = 'cli', ownerSaid = null } = {}, config = loadConfig()) => recordDecision({
  kind: 'merge', ref: m.url, label: t('PR #{number} of {project}', { number: m.number, project: projectName(config, m.project) }), title: m.title ?? m.url, from: 'pending', to: 'merged', by, via, answer: ownerSaid,
});

/** The checks of a pull request on GitHub, in words (prChecks in src/merge.mjs). */
function checksWords({ total, failed, pending } = {}) {
  if (!total) return t('No check runs on GitHub for it.');
  if (failed) return t('{failed} of the {total} {total:check|checks} on GitHub failed.', { failed, total });
  return pending ? t('{pending} of the {total} {total:check|checks} on GitHub still going on.', { pending, total }) : t('{total:The check on GitHub passed|The {total} checks on GitHub passed}.', { total });
}

const checksState = ({ total, failed, pending } = {}) => (failed ? 'bad' : !total ? 'none' : pending ? 'wait' : 'good');

/** The card of an open pull request that is no run's (src/openprs.mjs): merged or closed by the owner's click, as this card shows it. */
function sessionPrCard(notice, p, config) {
  const refused = p.failed ? t('GitHub refused it: {why}', { why: clip(p.failed.why, 160) }) : '';
  const hold = p.conflict
    ? { kind: 'conflict', text: t('In conflict with {base} since {time}: the session that opened it has to bring {base} in before you can approve it.', { base: p.base, time: cardTime(p.conflict.at) }), files: [], retry: false, progress: 'session', fix: null }
    : p.failed ? { kind: 'failed', text: t('You approved at {time}; {problem}.', { time: cardTime(p.failed.at), problem: refused }), files: [], retry: true, progress: 'manager', fix: null }
      : null;
  const note = p.note ?? {};
  const old = note.at && note.head !== p.head ? t('The manager wrote this before its latest commits.') : '';
  const advice = note.recommend ? verdictRecommendation(`Recommendation: ${note.recommend}`) : null;
  return {
    id: notice.id, kind: 'merge', sessionPr: true, level: notice.level, seen: !!notice.seen, at: notice.at, project: p.project,
    label: t('PR #{number} of {project}', { number: p.number, project: projectName(config, p.project) }),
    title: p.title, what: note.summary || p.what || p.title,
    reviewAt: old ? note.at : null,
    moved: p.moved ? t('It changed at {time}, after it was shown to you: nothing was merged. Look at it again.', { time: cardTime(p.moved.at) }) : '',
    // At a glance, under the title: who reviewed it, the checks and who opened it; under Details, from where to where and how much.
    signs: [
      { state: 'warn', text: t('Nobody of the crew reviewed it.') },
      { state: checksState(p.checks), text: checksWords(p.checks) },
      { state: 'none', text: p.session ? t('Opened by the live session {name}.', { name: p.session.name ?? p.session.id }) : t('Opened outside the tasks of the crew.') },
    ],
    facts: [t('Branch {branch} into {base}: {files} {files:file|files}, +{additions} −{deletions}.', { branch: p.branch, base: p.base, files: p.files, additions: p.additions, deletions: p.deletions })],
    checksFailed: !!p.checks?.failed, bySession: !!p.session,
    change: t('Chiefmate merges the pull request on GitHub.'),
    risk: p.checks?.failed ? t('{count} {count:check|checks} failed: look at {count:it|them} before approving.', { count: p.checks.failed }) : '',
    recommend: note.recommend ? [note.recommend, old].filter(Boolean).join(' ') : '', recommendShort: advice?.short ?? '', advice: !hold || advice?.act !== 'approve' ? advice?.act ?? null : null,
    detail: note.summary && p.what && p.what !== note.summary ? p.what : '',
    url: p.url, pr: p.key, head: p.head, run: null, item: p.item ?? null, items: p.items ?? [], approve: !hold, thirdParty: false, approval: p.level ?? null, hold,
  };
}

/** A sending to GitHub that failed (src/localpr.mjs), as a sign on its card, or null. */
const sendFailedSign = send => (send?.failed ? { state: 'bad', send: true, text: t('Sending to GitHub failed at {time}: {why}', { time: cardTime(send.failed.at), why: clip(send.failed.why, 200) }) } : null);

function mergeCard(notice, run, item, config, runs = listRuns) {
  const project = run.project;
  const label = deliveryLabel(run, config);
  const byOwner = mergedByOwner(config, project);
  // A branch left in the crew's working copy (no local_clone) is merged by hand, not from here (src/merge.mjs).
  const inClone = !!run.pullRequest || !!localDeliveryClone(run, config);
  const failed = (run.checks ?? []).filter(c => !c.ok).length;
  const found = runVerdict(run);
  const review = found?.text ?? null;
  // A level 1 run its team lead reviewed (delegated review, src/leads.mjs): the verdict is the lead's.
  const byLead = found?.by === 'lead' || !!run.review?.delegated;
  const needs = run.outcome?.needs && !/^(no|não|nao|none|nenhum)\b/i.test(run.outcome.needs) ? run.outcome.needs : '';
  if (!byOwner) return thirdPartyCard(notice, run, item, config, { label, failed, review, byLead, needs });
  const separate = !found && !run.review ? localReviewStatus(run, config) : null;
  const risk = [
    failed ? t('{count} {count:check|checks} failed: look at {count:it|them} before approving.', { count: failed }) : (run.checks ?? []).length ? t('The checks passed.') : '',
    review || separate?.message ? '' : byLead ? t('No verdict from the team lead was found.') : t('No final review by the manager.'),
    byLead ? t('Reviewed by the team lead {lead} (delegated review, level 1), not by the manager.', { lead: t(projectLeadName(config, project)) }) : '',
    needs,
  ].filter(Boolean).join(' ');
  const how = run.pullRequest ? t('Chiefmate merges the pull request on GitHub.') : t('Chiefmate merges the branch into the branch checked out in your clone; nothing is sent to GitHub.');
  const advice = review ? verdictRecommendation(review) : null;
  const hold = mergeHold(run, runs);
  const approve = inClone && !hold;
  // A local delivery that can become a pull request on GitHub (src/localpr.mjs): Send, beside Approve.
  const send = sendOffer(run, config);
  return {
    id: notice.id, kind: 'merge', level: notice.level, seen: !!notice.seen, at: notice.at, project, label,
    title: run.title, what: clip(run.summary || run.title, 300),
    change: inClone ? [how, run.outcome?.change].filter(Boolean).join(' ') : t("The branch is in the crew's working copy, not in a clone of yours (local_clone): merge it by hand."),
    risk: risk || (separate?.message ? '' : t('No risk noted.')),
    // With no Approve to press (on hold, or a branch merged by hand), an approving verdict points at no button: the card
    // tells it as what the review said (ui/app.js); a "do not approve" still points at Discard.
    recommend: advice?.text ?? '', recommendShort: advice?.short ?? '', advice: approve || advice?.act !== 'approve' ? advice?.act ?? null : null,
    detail: [
      hold?.files.length ? listed(t('Files in conflict'), hold.files.slice(0, 10), hold.files.length, true) : '',
      review ? `${byLead ? t("Team lead's verdict") : t("Manager's verdict")}:\n${review}` : '', run.outcome?.done?.length ? `${t('What was done')}:\n- ${run.outcome.done.join('\n- ')}` : '',
    ].filter(Boolean).join('\n\n'),
    reviewedBy: byLead ? 'lead' : review ? 'manager' : null,
    localReview: separate?.state ?? null,
    signs: [
      separate?.message ? { state: separate.state === 'running' ? 'wait' : separate.state === 'recorded' ? 'none' : 'warn', text: separate.message }
        : { state: review ? 'good' : 'warn', text: review ? byLead ? t('Reviewed by the team lead') : t('Reviewed by the manager') : byLead ? t('No verdict from the team lead was found.') : t('No final review by the manager.') },
      failed ? { state: 'bad', text: t('{count} {count:check|checks} failed', { count: failed }) } : (run.checks ?? []).length ? { state: 'good', text: t('The checks passed.') } : null,
      sendFailedSign(send),
    ].filter(Boolean),
    send,
    // The delivery's brief, to show first (src/deliveries.mjs): { lines (2 to 4 short lines), needs, source }.
    brief: runBrief(run, config),
    // Its before and after files (src/deliveries.mjs compareOf): [{ name, kind (html, pdf, md), path, ref }], the
    // first one the main link; a page or a PDF opens in its own tab (/api/files/raw), a README in the viewer.
    compare: compareCached(run),
    url: run.pullRequest ?? null, run: run.id, item: item?.id ?? null, approve, thirdParty: false, checksFailed: !!failed,
    approval: run.level ?? item?.level ?? null, hold,
    // The fix of a conflict whose work the owner approved already: the manager merges it after its review.
    approvedBefore: run.ownerApproved ? { at: run.ownerApproved.at, run: run.ownerApproved.run, text: t('You already approved the content; the manager merges it after the review.') } : null,
  };
}

/** How long a pull request someone else reviews waits before its card suggests reminding the reviewer. */
export const REMIND_AFTER = 7 * 24 * 3600_000;

// Who reviews a project's work, by its settings (src/pushes.mjs, where whom a board item waits for reads it too).
export { projectReviewer };

/**
 * The state of a pull request someone else reviews, for its card, from the background reading (src/attention.mjs):
 * merged, closed or accepted by the reviewer's own flow (src/ongithub.mjs), else what its review says (changes
 * requested, approved), else open; null before the first reading.
 */
export const followState = read => (!read?.state ? null : read.state !== 'open' ? read.state : read.review ?? 'open');

/**
 * The card of a delivery someone else reviews and merges ("merge_by_owner": false): it asks the owner nothing and is
 * never counted (countedCard in src/pulse.mjs). No level (approval null: the badge says who reviews instead), no
 * recommendation and no Approve; the final review's verdict is an opinion for whoever reviews it ("opinion"). What it
 * gives its own follow-up place, "followUp": { reviewer (its name, or null: someone else), reviewerFrom ('settings',
 * 'github' or null), since (when it was delivered), state (followState, null when not read yet; "unsent": a local
 * delivery the owner has not sent yet, whose card's main button sends it, src/localpr.mjs; "waiting": one whose send
 * waits for another pull request, with no Send; "accepted": taken in by the reviewer's own flow, not yet in GitHub's
 * main), say (the line of the last two, with who accepted it or what it waits for), accepted ({ by, at, commit, how }),
 * waitsFor (src/ongithub.mjs, waitOf), link (how its pull request was found when its card didn't send it: { how, by,
 * at }), checked (that reading's time), overdue (waiting over REMIND_AFTER and still open), remind (a reminder for the
 * reviewer, in the project's language, ready to paste on GitHub) }. The owner may close it (Close, with its
 * confirmation), never the manager.
 */
function thirdPartyCard(notice, run, item, config, { label, failed, review, byLead, needs }) {
  const project = run.project;
  const read = run.pullRequest ? pullRequestReview(run.pullRequest) : null;
  const named = projectReviewer(config, project);
  // Taken in by the reviewer's own flow: as the reading saw it, else, not read yet or GitHub out of reach, as kept on
  // the run since (src/ongithub.mjs).
  const accepted = read?.accepted ?? (!read?.state && run.prAccepted ? run.prAccepted : null);
  // Who reviews: the settings' name, else whom GitHub names, else who wrote the closing that accepted it.
  const reviewer = named ?? (read?.reviewers?.length ? read.reviewers.map(x => `@${x}`).join(', ') : accepted?.how === 'comment' && accepted.by ? `@${accepted.by}` : null);
  // A local delivery not sent yet (src/localpr.mjs): nothing reaches the reviewer before the owner's own Send. None
  // while it waits for another pull request to be in GitHub's main (src/ongithub.mjs, waitOf): no Send then.
  const offer = sendOffer(run, config);
  const waits = offer ? waitOf(run) : null;
  const send = waits ? null : offer;
  const state = waits ? 'waiting' : send ? 'unsent' : followState(read) ?? (accepted ? 'accepted' : null);
  const since = run.ended ?? notice.at ?? null;
  const overdue = !!since && (!state || ['open', 'changes_requested'].includes(state)) && Date.now() - Date.parse(since) > REMIND_AFTER;
  const lang = config.projects?.[project]?.language || config.language || undefined;
  const remind = run.pullRequest && state !== 'accepted' ? (reviewer
    ? t('Hi {name}, could you take a look at this pull request when you have a moment? Thank you!', { name: named ?? reviewer }, lang)
    : t('Hi, could you take a look at this pull request when you have a moment? Thank you!', {}, lang)) : '';
  const opinion = review ? verdictRecommendation(review, { forReviewer: true }) : null;
  // The delivery's brief (src/deliveries.mjs), less its line for when the owner is the one who reviews.
  const brief = runBrief(run, config);
  const ownReview = t('Nothing to do besides reviewing it.', {}, config.language || 'en');
  // Who took it in: the reviewer named in the settings, else the one who wrote its closing, else the reviewer.
  const taker = named ?? (accepted?.how === 'comment' && accepted.by ? `@${accepted.by}` : reviewer) ?? t('the reviewer');
  const pr = waits ? (waits.number ? `PR #${waits.number}` : waits.pr) : '';
  const words = {
    open: t('Waiting for the review on GitHub'), changes_requested: t('Changes requested on GitHub'), approved: t('Approved on GitHub, waiting for the merge'),
    merged: t('Merged on GitHub'), closed: t('Closed on GitHub'), unsent: t('Not sent yet: it waits for your OK'),
    accepted: t("Accepted by {who}, still outside GitHub's main", { who: taker }),
    waiting: waits?.over ? t("{pr} is in GitHub's main: the manager brings this delivery up to date and writes its text", { pr })
      : waits?.closed ? t('{pr} was closed without going in: the manager decides what this delivery waits for', { pr })
        : t("Waiting for {pr} to be in GitHub's main", { pr }),
  };
  return {
    id: notice.id, kind: 'merge', level: notice.level, seen: false, at: notice.at, project, label,
    title: run.title, what: clip(run.summary || run.title, 300),
    change: '',
    risk: [failed ? t('{count} {count:check|checks} failed', { count: failed }) : '', review ? '' : byLead ? t('No verdict from the team lead was found.') : t('No final review by the manager.'), needs].filter(Boolean).join(' ') || t('No risk noted.'),
    recommend: '', recommendShort: '', advice: null,
    opinion: opinion ? { short: opinion.short, text: opinion.text, by: byLead ? 'lead' : 'manager' } : null,
    detail: [
      review ? `${byLead ? t('Opinion for the reviewer, by the team lead') : t('Opinion for the reviewer, by the manager')}:\n${review}` : '',
      run.outcome?.done?.length ? `${t('What was done')}:\n- ${run.outcome.done.join('\n- ')}` : '',
    ].filter(Boolean).join('\n\n'),
    reviewedBy: byLead ? 'lead' : review ? 'manager' : null,
    signs: [
      { state: review ? 'good' : 'warn', text: review ? byLead ? t('Reviewed by the team lead') : t('Reviewed by the manager') : byLead ? t('No verdict from the team lead was found.') : t('No final review by the manager.') },
      failed ? { state: 'bad', text: t('{count} {count:check|checks} failed', { count: failed }) } : (run.checks ?? []).length ? { state: 'good', text: t('The checks passed.') } : null,
      state ? { state: { approved: 'good', changes_requested: 'bad', closed: 'bad', merged: 'good', accepted: 'good' }[state] ?? 'wait', text: words[state] } : null,
      sendFailedSign(send),
    ].filter(Boolean),
    send,
    brief: { ...brief, lines: brief.lines.filter(line => line !== ownReview) }, compare: compareCached(run),
    followUp: {
      reviewer, reviewerFrom: named ? 'settings' : reviewer ? 'github' : null, since, state, checked: read?.checked ?? null, overdue, remind,
      say: ['accepted', 'waiting'].includes(state) ? words[state] : null,
      accepted: accepted ? { by: accepted.by ?? null, at: accepted.at ?? null, commit: accepted.commit ?? null, how: accepted.how ?? null } : null,
      waitsFor: waits, link: run.prLink?.at && !run.prLink.none ? { how: run.prLink.how, by: run.prLink.by, at: run.prLink.at } : null,
    },
    url: run.pullRequest ?? null, run: run.id, item: item?.id ?? null, approve: false, thirdParty: true, approval: null, hold: null, approvedBefore: null,
  };
}

function decisionCard(notice, item, config) {
  const recommend = { now: t('Do now'), later: t('Later'), discard: t('Discard') }[item.recommend] ?? '';
  // The work its task waits for (the item's --after), not merged yet: its task starts only after it (CH-747).
  const waits = (item.after ?? []).map(id => afterState(id)).filter(x => !x.over).map(x => `"${x.title}"`);
  return {
    id: notice.id, kind: 'decision', level: notice.level, seen: !!notice.seen, at: notice.at, project: item.project,
    label: t('Item #{number} of {project}', { number: item.id, project: projectName(config, item.project) }),
    title: item.title, what: clip(firstLine(item.description) || item.title, 300),
    change: [t("It becomes a task for {agent}, with the manager's review: one per project at a time, in your order.", { agent: item.agent ?? '-' }),
      waits.length ? t('It builds on the work of {runs}, not merged yet: it starts only once that work is merged or discarded.', { runs: waits.join(', ') }) : ''].filter(Boolean).join(' '),
    risk: item.recommend_risk || t('No risk noted.'),
    // "advice": the button the recommendation points to (ui/outcomes.js): Do now, Later (back to Planning) or Discard.
    recommend: [recommend, item.recommend_note].filter(Boolean).join(': '), recommendShort: recommend, advice: recommend ? item.recommend : null,
    detail: item.description && item.description !== firstLine(item.description) ? item.description : '',
    agent: item.agent ?? null, item: item.id, approve: true, approval: item.level ?? null,
  };
}

/** How a question is named on its card and on record. */
const questionLabel = (q, config) => (q.project ? t('Question from the manager about {project}', { project: projectName(config, q.project) }) : t('Question from the manager'));

function questionCard(notice, q, config, known) {
  return {
    // What the manager asks the owner to do is an action (src/actions.mjs): "I did it", a field to write, never folded.
    id: notice.id, kind: q.todo ? 'action' : 'question', ...(q.todo ? { action: 'todo', acts: ['done'], later: true } : {}), level: notice.level, seen: !!notice.seen, at: q.at, project: q.project,
    label: questionLabel(q, config),
    // Its revision goes with the click (an edited one is refused); when it was asked and what changed since.
    editedAt: q.changes?.at(-1)?.at ?? null,
    rev: q.rev ?? 1, created: q.at, changed: questionChanges(q, { config, ...known }),
    item: q.link?.plan ?? null, url: q.link?.pr ?? null, run: q.link?.run ?? null,
    title: q.question, what: q.context, change: '', risk: '',
    recommend: q.recommend ?? '', recommendShort: q.recommend ?? '', detail: '',
    question: q.id, options: q.options, approve: false, approval: q.todo ? null : q.level ?? null,
    // A restart's question: its yes takes a strong confirmation in the app, as shutting down does.
    restartYes: q.reboot?.yes ?? null,
    // A request of an agent in charge (Authorize, Wait, Refuse): each option's effect is known.
    request: q.request ?? null,
  };
}

// A list for a card's details: up to its first items, and how many more.
const listed = (title, items, total, code = false) => (items?.length
  ? `${title}:\n- ${items.map(x => (code ? `\`${x}\`` : x)).join('\n- ')}${total > items.length ? `\n- ${t('and {count} more', { count: total - items.length })}` : ''}`
  : '');

// A push of the main branch: its title says at a glance what goes (commits, files, migrations).
function pushCard(notice, p, config) {
  const who = t('the manager');
  return {
    id: notice.id, kind: 'push', level: notice.level, seen: false, at: p.at, project: p.project ?? null,
    label: t('Main branch of {project}, asked by {who}', { project: projectName(config, p.project) || p.repo, who }),
    title: t('Send the main branch ({branch}) to GitHub: {count} {count:commit|commits}, {files} {files:file|files}, {migrations} {migrations:migration|migrations}', { branch: p.branch, count: p.count ?? 0, files: p.fileCount ?? 0, migrations: p.migrationCount ?? 0 }),
    what: t('From {folder} straight into the main branch {branch} of {repo}, with no pull request.', { folder: p.dir, branch: p.branch, repo: p.repo }),
    change: t('Only this push is allowed: the main branch of this repository, from this folder, with exactly the commits listed, once, within {minutes} minutes; {who} then sends it. A new commit needs a new card. Never a forced push, never a deleted branch.', { minutes: GRANT_MINUTES, who }),
    risk: [
      t('Whoever uses the main branch gets these commits at once, and undoing them takes a new commit.'),
      p.migrationCount ? t('It carries {count} {count:migration|migrations}: the database changes wherever this is applied.', { count: p.migrationCount }) : '',
    ].filter(Boolean).join(' '),
    recommend: '', recommendShort: '',
    detail: [listed(t('Commits'), p.commits, p.count), listed(t('Migrations'), p.migrations, p.migrationCount, true), listed(t('Files'), p.files, p.fileCount, true), `${t('Command')}: \`${p.command}\``].filter(Boolean).join('\n\n'),
    push: p.id, approve: true, main: true, approval: 3,
  };
}

/**
 * The cards, in the notices' order (not seen first, then by level and time): { id (the notice's), kind (merge,
 * decision, question, action, push, cleanup), level, approval, seen, label, title, what, change, risk, recommend, detail,
 * approve, standing (only on a card of a project hibernated or retired: "hibernated" or "retired"), ... }.
 */
export function decisionCards({ config = loadConfig(), attention = [], items = [], questions = openQuestions(), pushes = openPushes(), cleanups = openCleanups(), runs = null, prs = [] } = {}) {
  const cards = [];
  // Every run, read only when a card needs to find the fix of its conflict.
  let all = runs;
  const allRuns = () => (all ??= listRuns());
  const known = { projectName: id => projectName(config, id), items };
  const also = n => attention.filter(x => x.covered === n.id && x.kind !== 'stale');
  for (const n of attention) {
    // Its matter is on another card (src/attention.mjs).
    if (n.covered) continue;
    const from = cards.length;
    try {
      if (n.kind === 'cleanup') {
        const r = cleanups.find(x => n.id === `cleanup:${x.id}`);
        if (r) cards.push(cleanupCard(n, r));
      } else if (n.kind === 'push') {
        const p = pushes.find(x => n.id === `push:${x.id}`);
        if (p && mainCardOn(config, p)) cards.push(pushCard(n, p, config));
      } else if (n.kind === 'question') {
        const q = questions.find(x => n.id === `question:${x.id}`);
        if (q) cards.push(questionCard(n, q, config, { items, runs: allRuns() }));
      } else if (n.id.startsWith('session-pr:')) {
        const p = prs.find(x => n.id === `session-pr:${x.key}`);
        if (p) cards.push(sessionPrCard(n, p, config));
      } else if (n.kind === 'decision') {
        const item = items.find(i => n.id === `decide:${i.id}`);
        if (item) cards.push(decisionCard(n, item, config));
      } else if (n.id.startsWith('pr:') || n.id.startsWith('plan:')) {
        const run = noticeRun(n, items);
        const item = items.find(i => n.id.startsWith(`plan:${i.id}:`)) ?? items.find(i => run && i.run === run.id) ?? null;
        if (run?.status === 'done' && !run.merged && !run.discarded && (run.pullRequest || run.delivered)) cards.push(mergeCard(n, run, item, config, allRuns));
        else if (!run && isAction(n)) cards.push(actionCard(n, known));
      } else if (isAction(n)) {
        cards.push(actionCard(n, { ...known, runs: n.run ? allRuns() : [], also: also(n) }));
      }
    } catch (error) {
      console.error(`Decisions: card ${n.id}:`, error.message);
    }
    // Never carry a task's update over to another review, project or run.
    const card = cards[from];
    if (card?.item && (card.kind === 'decision' || (card.kind === 'merge' && !card.thirdParty && !card.sessionPr))) {
      const item = items.find(i => i.id === card.item);
      const update = item?.card_update;
      if (update && update.project === card.project && item.project === card.project && !item.archived
        && update.status === item.status && update.triaged_at === item.triaged_at
        && update.run === item.run && update.pr === item.pr
        && (card.kind === 'decision' ? item.status === 'triaged' : item.status === 'waiting_owner'
          && card.run === item.run && (!item.pr || item.pr === card.url))) {
        card.update = { at: update.at, note: update.note, reason: update.reason };
      }
    }
    // a project hibernated or retired (src/standing.mjs): its card stays, with its buttons, for the app's archive, and
    // counts for nothing (countedCard in src/pulse.mjs)
    if (n.standing) for (const c of cards.slice(from)) c.standing = n.standing;
  }
  return cards;
}

// ---------- The owner's click ----------

/** Tells the manager; "ref" lets an undo take the news back while it waits. Returns the ref when told, else null. */
const tellNews = (text, ref = null, urgent = false, routine = false, project = null) => (reportEvent('owner_decided', text, { ref, urgent, routine, project }) && ref) || null;

/**
 * The owner decides a card from the app: { card (its id), action: approve | later ("Not now": it stays, left for
 * later) | postpone (a board proposal's Later: back to Planning as later) | discard | retry | answer, option (the
 * answer to a question), note (what the owner wrote to a question: with the option, or instead of one), reason, rev (a
 * question's revision), head (a pull request's commit) and preview (when the send's preview was made), as the card
 * showed them }; a delivery's card also takes send and ask-preview (src/localpr.mjs). The card is checked against
 * "cards", what is pending now. "ask": what stands in for gh and for the settling of a merge in the tests.
 */
export async function decide({ card, action, option, note, reason, rev, head, preview, via = 'app' } = {}, cards = [], ask = {}) {
  const id = String(card ?? '');
  const c = cards.find(x => x.id === id);
  if (!c) {
    const asked = /^question:(\d+)$/.exec(id);
    const q = asked && readQuestions().find(x => x.id === Number(asked[1]));
    if (q?.status === 'closed') throw new Error(closedWords(q));
    if (action === 'approve') {
      const archived = attentionArchive().find(i => i.id === id && i.run && !i.url && (i.reason === 'branch' || i.reason === 'deleted'));
      const run = archived && readRun(archived.run);
      if (run?.merged?.by === 'outside' && run.merged.how === 'local') return { card: id, done: 'already_merged' };
      if (run?.discarded?.by === 'outside' && run.discarded.how === 'local') return { card: id, done: 'branch_deleted' };
    }
    throw new Error(t('This decision is no longer pending.'));
  }
  const about = `${c.label} "${c.title}"`;
  const ref = randomUUID().slice(0, 8);
  // Told with the card's project: the owner at work on it live hears of it at once (src/news.mjs, liveWork).
  const tell = (text, newsRef = null, urgent = false, routine = false) => tellNews(text, newsRef, urgent, routine, c.project);
  // On record: who, when, from where, from what to what, and what undoing it needs (none: it can't be undone). The
  // record's id goes back to the app only when it can be undone, for its Undo band ("logged").
  const log = (fields, news = null) => {
    const entry = recordDecision({ kind: c.question != null ? 'question' : c.kind, ref: c.id, label: c.label, title: c.title, from: 'pending', by: 'owner', via, news, ...fields });
    return entry.final ? null : entry.id;
  };
  if (action === 'later') {
    if (c.kind === 'action' && !c.later) throw new Error(t('This decision does not take that action.'));
    // Work someone else reviews doesn't wait for the owner: nothing to leave for later.
    if (c.thirdParty) throw new Error(t('This decision does not take that action.'));
    markSeen([c.id]);
    // Told with the rest of the routine news when the matter is Chiefmate's own card, not the manager's question.
    const own = c.kind === 'action' && c.question == null;
    const news = tell(`The owner chose "not now" for ${about} from the app: it stays pending; don't ask again today.`, ref, false, own);
    return { card: c.id, done: 'later', logged: log({ kind: 'seen', to: 'later', undo: { seen: c.id } }, news) };
  }
  if (c.sessionPr && ['approve', 'retry', 'discard'].includes(action)) return decideSessionPr(c, { action, head, reason, via, about, log }, ask);
  if (c.kind === 'merge') {
    if (action === 'check-review' || action === 'request-review') {
      if (!c.localReview || c.sessionPr || c.thirdParty || !c.run) throw new Error(t('This decision does not take that action.'));
      const result = await localReview(c.run, { start: action === 'request-review', head, rev, via }, ask);
      if (result.done === 'review_started') log({ kind: 'review', to: result.done, answer: result.head });
      return { card: c.id, ...result };
    }
    if (action === 'send') {
      // The owner's OK to send a local delivery as a pull request (src/localpr.mjs): recorded, then sent. Only from here,
      // the owner's own route: the manager's open-pr only uses an OK already recorded.
      if (!c.send) throw new Error(t('This decision does not take that action.'));
      return { card: c.id, ...(await sendByOwner(c.run, { via, config: ask.config ?? loadConfig(), shown: typeof preview === 'string' ? preview : null, ...(ask.sendGh ? { gh: ask.sendGh } : {}) })) };
    }
    if (action === 'ask-preview') {
      // No preview ready to confirm: the manager writes the send's title and text and runs its dry run, which the card
      // then shows for an hour.
      if (!c.send) throw new Error(t('This decision does not take that action.'));
      askPreview(c.run, ask.config ?? loadConfig());
      const theirs = c.thirdParty
        ? " Someone else reviews this project's work (merge_by_owner false): a neutral text for the reviewer, in the repository's language, saying what changes and how it was tested; never the review's report, internal risks or crew names, and no trace of Chiefmate."
        : '';
      tell(`The owner asks for the preview of the send of ${about} (run ${c.run}: branch ${c.send.branch} into ${c.send.base} of ${c.send.repo}): write its title and text.${theirs} Then run node src/cli.mjs open-pr ${c.run} --title "<title>" --body-file <file.md> --dry-run: its card shows them to the owner for an hour, and their Confirm there sends exactly that, once.`, ref);
      log({ kind: 'send', to: 'preview_asked' });
      return { card: c.id, done: 'preview_asked' };
    }
    if (action === 'approve' || (action === 'retry' && c.hold?.retry)) {
      if (!c.approve && !c.hold) throw new Error(t('Someone else reviews and merges the work of this project.'));
      // An Approve that failed is never tried again by a new click: the card shows how its fix goes. Only "retry" tries
      // again a failure that was not a conflict, once its cause is fixed.
      if (c.hold?.kind === 'failed' && action !== 'retry') return { card: c.id, done: 'waiting_fix', progress: c.hold.progress };
      const merge = await mergeRun(c.run, { by: 'owner' });
      const done = merge.discarded ? 'branch_deleted' : merge.merged.by === 'outside' ? 'already_merged' : 'merged';
      if (done === 'merged') recordMerge(c.run, { via });
      return { card: c.id, done, merge };
    }
    if (action === 'discard') {
      // Work someone else reviews is closed only by the owner's own click, confirmed in the app: /api/decide takes the
      // owner's key, so the manager never closes it from here.
      const result = await discardRun(c.run);
      if (c.item) await decideItem(c.item, 'discard', { reason: clip(reason, 200) || 'Discarded by the owner', by: 'owner', via, undoable: false }).catch(() => null);
      // The owner's own words on why: a lesson for the crew members of the run, read at their next steps in the project.
      const why = String(reason ?? '').trim();
      if (why) {
        try {
          const run = readRun(c.run);
          addRunLesson(ask.config ?? loadConfig(), run, `${run?.title ? `"${clip(run.title, 60)}" discarded by the owner: ` : 'Discarded by the owner: '}${why}`, { source: 'owner' });
        } catch (error) {
          console.error('Lesson:', error.message);
        }
      }
      const closed = result.kind === 'pr' ? `pull request ${result.url} closed on GitHub` : `branch ${result.branch} left unmerged`;
      tell(c.thirdParty ? `The owner closed ${about} (run ${c.run}) from the app, though someone else reviews this project's work: ${closed}.`
        : `The owner discarded ${about} (run ${c.run}) from the app: ${closed}.`);
      log({ to: 'discarded' });
      return { card: c.id, done: 'discarded' };
    }
  } else if (c.kind === 'decision' && ['approve', 'postpone', 'discard'].includes(action)) {
    // The item's own record (decideItem) is the decision's: it carries this news, to take back with an undo. An
    // approval from the app starts its task after the undo window. "postpone" (the card's Later) is the board's own
    // "later", as the command line's plan later: the item goes back to Planning as later (future), nothing lost.
    const decision = action === 'postpone' ? 'later' : action;
    const item = await decideItem(c.item, decision, { reason, by: 'owner', via, news: ref, grace: action === 'approve' && via !== 'cli' ? UNDO_GRACE_MS : 0 });
    const said = {
      approve: 'approved', postpone: 'chose "later" for', discard: 'discarded',
    }[action];
    const then = { approve: ': its task starts in its turn', postpone: ': it went back to the board as later (future), not a task now; triage it again when its time comes', discard: '' }[action];
    tell(`The owner ${said} ${about} (planning item #${c.item}) from the app${then}.`, ref);
    return { card: c.id, done: { approve: 'approved', postpone: 'postponed', discard: 'discarded' }[action], logged: item.logged };
  } else if (c.kind === 'push' && ['approve', 'discard'].includes(action)) {
    const p = answerPush(c.push, action === 'approve');
    const what = pushWhat(p);
    if (p.status === 'allowed') logPush(pushesFile(), 'allowed', p);
    let news = null;
    if (p.status === 'allowed') {
      reportEvent('push_allowed', `The owner allowed, from the app, your ${what} (from ${p.dir}), once, until ${formatDateTime(p.expires)}. Run it now: ${cliPush(p)}.`, { urgent: true });
    } else {
      news = tell(`The owner refused, from the app, your ${what} (from ${p.dir}). Don't try it again.`, ref);
    }
    return { card: c.id, done: p.status, logged: log({ to: p.status, undo: { push: p.id } }, news) };
  } else if (c.kind === 'cleanup' && ['approve', 'discard'].includes(action)) {
    // An archive, a repository made private or deleted, a folder to the Recycle Bin: the manager makes it once, when told.
    const r = answerCleanup(c.cleanup, action === 'approve');
    let news = null;
    if (r.status === 'allowed') reportEvent('cleanup_allowed', cleanupNews(r), { urgent: true });
    else news = tell(cleanupNews(r), ref);
    return { card: c.id, done: r.status, logged: log({ to: r.status, undo: { cleanup: r.id } }, news) };
  } else if (c.question != null && ['answer', 'discard'].includes(action)) {
    if (action === 'answer' && !String(option ?? '').trim() && !String(note ?? '').trim()) throw new Error(t('Choose an option or write your answer.'));
    const asked = readQuestions().find(x => x.id === c.question);
    // A card drawn before an edit of the manager's: what it said is no longer what is asked.
    if (asked && Number(rev ?? 1) !== (asked.rev ?? 1)) throw new Error(t('The question changed since this card was shown: nothing was answered. Look at it again.'));
    // A restart confirmed: still fresh, and nothing forbids it now (else the card stays open, with the reason).
    if (action === 'answer' && rebootYes(asked, option)) {
      if (staleReboot(asked)) {
        closeQuestion(asked.id, null);
        logPower({ action: 'reboot', outcome: 'expired', by: asked.reboot.by, reason: asked.reboot.reason, question: asked.id });
        tell(`The owner confirmed your restart of the computer (question #${asked.id}) over ${REBOOT_CONFIRM_MINUTES} minutes after you asked: it was not done. Ask again if it is still needed.`);
        throw new Error(t('This restart was asked over {minutes} minutes ago: it was not done. The manager may ask again if it is still needed.', { minutes: REBOOT_CONFIRM_MINUTES }));
      }
      const refusal = rebootRefusal({ reason: asked.reboot.reason });
      if (refusal) throw new Error(refusal);
    }
    // A pull request the manager asked to close (askClose): closed first, so a refusal of GitHub's leaves the card open.
    if (action === 'answer' && closeYes(asked, option)) {
      const closed = await closeUnreplaced({ pr: asked.close.pr, reason: asked.close.reason }, { by: 'owner', via, fromCard: true, gh: ask.gh, config: ask.config });
      const q = closeQuestion(c.question, option, note);
      const how = closed.already ? `${closed.url} was already closed on GitHub: nothing was posted, it is settled here` : `Chiefmate closed ${closed.url} on GitHub with your comment`;
      const news = tell(`${questionNews(q)} ${how}; its branch ${closed.branch || '-'} stays.`, ref);
      log({ to: q.status, answer: [q.answer, q.note].filter(Boolean).join(' — ') || null }, news);
      return { card: c.id, done: 'answered', answer: q.answer, note: q.note ?? null, run: null, closed: closed.url };
    }
    const q = action === 'answer' ? closeQuestion(c.question, option ?? null, note) : closeQuestion(c.question, null);
    if (q.reboot) {
      if (rebootYes(q, q.answer)) {
        try {
          stopSystem('reboot', { by: q.reboot.by, reason: q.reboot.reason, confirmedBy: 'owner' });
        } catch (error) {
          logPower({ action: 'reboot', outcome: 'failed', by: q.reboot.by, reason: q.reboot.reason, why: error.message });
          tell(`The owner confirmed your restart of the computer (question #${q.id}), but it could not start: ${error.message}`);
          throw error;
        }
        // What the owner wrote with the yes reaches the manager too.
        if (q.note) tell(questionNews(q));
        // On record; a restart started can't be undone (its countdown is cancelled in the app's power dialog).
        log({ to: q.status, answer: [q.answer, q.note].filter(Boolean).join(' — ') || null });
        return { card: c.id, done: 'answered', answer: q.answer, note: q.note ?? null, run: null, reboot: true };
      }
      logPower({ action: 'reboot', outcome: 'refused', by: q.reboot.by, reason: q.reboot.reason, why: 'the owner did not confirm it' });
    }
    // A request of an agent in charge follows the answer by itself: authorized, on hold or refused.
    const followed = q.request ? await ownerAnswered(q).then(x => x.request, error => ({ error: error.message })) : null;
    const request = !followed ? '' : followed.error
      ? ` Request #${q.request} could not follow it (${followed.error}).`
      : ` Chiefmate applied it to request #${q.request}: ${followed.status}${followed.run ? `, run ${followed.run} queued` : ''}; don't answer that request again.`;
    const news = tell(questionNews(q) + request, ref);
    // A request of an agent in charge already followed the answer (a run queued, perhaps): that can't be undone.
    const logged = log({ to: q.status, answer: [q.answer, q.note].filter(Boolean).join(' — ') || null, undo: followed ? null : { question: q.id } }, news);
    return { card: c.id, done: q.status === 'answered' ? 'answered' : 'discarded', answer: q.answer, note: q.note ?? null, run: followed?.run ?? null, logged };
  }
  throw new Error(t('This decision does not take that action.'));
}

/** The owner's click on the card of a pull request that is no run's: "head" is the commit its card showed. */
async function decideSessionPr(c, { action, head, reason, via, about, log }, { gh, settle, config = loadConfig() } = {}) {
  const ask = gh ? { gh } : {};
  const gone = outcome => {
    settlePr(c.pr, outcome, config);
    return { card: c.id, done: outcome === 'merged' ? 'already_merged' : 'already_closed' };
  };
  // Nothing was done: GitHub didn't answer, or it can't be merged or closed from here now.
  const plain = error => ({
    unseen: new Error(t("GitHub didn't answer: nothing was done. Try again in a moment.")),
    draft: new Error(t('It is a draft again on GitHub: nothing was done.')),
    foreign: new Error(t('It is no longer an open pull request of yours: nothing was done.')),
    waiting: new Error(t('GitHub took the request but has not merged it yet (it may wait for required checks).')),
  })[error.why] ?? error;
  if (action === 'discard') {
    let p;
    try {
      p = await closePr(c.url, config, ask);
    } catch (error) {
      if (['merged', 'closed'].includes(error.why)) return gone(error.why);
      throw plain(error);
    }
    for (const item of c.items ?? []) await decideItem(item, 'discard', { reason: clip(reason, 200) || 'Discarded by the owner', by: 'owner', via, undoable: false }).catch(() => null);
    settlePr(c.pr, 'closed', config);
    tellNews(`The owner discarded ${about} from the app: pull request ${p.url} closed on GitHub, its branch ${p.branch} stays.`, null, false, false, c.project);
    log({ to: 'discarded' });
    return { card: c.id, done: 'discarded' };
  }
  if (c.hold?.kind === 'conflict' || (c.hold && action !== 'retry')) return { card: c.id, done: 'waiting_fix', progress: c.hold.progress };
  const moved = async () => {
    await rereadPr(c.url, config, ask);
    notePr(c.pr, { moved: { at: now() } });
    return { card: c.id, done: 'changed' };
  };
  const shown = String(head ?? '').trim();
  if (!shown || shown !== c.head) return moved();
  try {
    const merge = await mergePr(c.url, { by: 'owner', head: shown }, config, { ...ask, ...(settle ? { settle } : {}) });
    settlePr(c.pr, 'merged', config);
    recordPrMerge(merge, { by: 'owner', via }, config);
    return { card: c.id, done: 'merged', merge };
  } catch (error) {
    if (['merged', 'closed'].includes(error.why)) return gone(error.why);
    if (error.why === 'moved') return moved();
    if (error.why === 'conflict') {
      await rereadPr(c.url, config, ask);
      return { card: c.id, done: 'waiting_fix', progress: 'session' };
    }
    if (!['refused', 'waiting'].includes(error.why)) throw plain(error);
    const why = error.why === 'waiting' ? plain(error).message : error.detail || error.message;
    notePr(c.pr, { failed: { at: now(), why: clip(why, 300) } });
    reportEvent('merge_failed', `The owner approved ${about} (${c.url}, no run of Chiefmate's) from the app, and GitHub did not merge it: ${error.message} Its card shows it, with "Try again". See what it needs.`, { urgent: true, project: c.project });
    throw plain(error);
  }
}

// ---------- Undoing a decision ----------

const HISTORY_HOURS = 24; // the decisions the app lists

/**
 * Whether a decision on record can still be undone: null when it can, else why not ("final": a merge, a discard or
 * anything else that can't; "undone"; "read": the manager or the agent already has it; "started", "used", "expired",
 * "ended", "changed", "gone").
 */
export function undoBlock(entry, { pending = null, state = null } = {}) {
  if (entry.final) return 'final';
  if (entry.undone) return 'undone';
  // No news on record (the manager's updates off): nobody read it. "pending" and "state", read once for many entries
  // (recentDecisions): the news still waiting (pendingNewsRefs) and data/state.json.
  const unread = entry.news ? (pending ? pending.has(entry.news) : newsPending(entry.news)) : true;
  switch (entry.kind) {
    case 'seen':
      return (state ?? readState()).attention_seen?.[entry.ref] ? null : 'changed';
    case 'plan':
      return itemUndoBlock(entry);
    case 'request':
      return requestUndoBlock(entry);
    case 'question': {
      const q = readQuestions().find(x => x.id === Number(entry.undo.question));
      if (!q || q.status !== entry.to) return 'changed';
      return unread ? null : 'read';
    }
    case 'push':
    case 'cleanup': {
      const [file, open, id] = {
        push: [pushesFile(), openPushes, entry.undo.push], cleanup: [cleanupFile(), openCleanups, entry.undo.cleanup],
      }[entry.kind];
      const p = readPushes(file).find(x => x.id === id);
      if (!p) return 'gone';
      // A cleanup's grant is spent once its command ran, whatever came of it.
      if (p.status === 'used' || (entry.kind === 'cleanup' && ['done', 'failed', 'changed'].includes(p.status))) return 'used';
      if (p.status !== entry.to) return 'changed';
      if (!open([{ ...p, status: 'open' }]).length) return 'expired';
      // A permission is taken back any time before it is used; a refusal, until the manager reads it.
      return p.status === 'allowed' || unread ? null : 'read';
    }
    default:
      return 'final';
  }
}

/** The owner's decisions of the last day, newest first, each with whether it can still be undone ("canUndo"). */
export function recentDecisions(max = 20) {
  const since = Date.now() - HISTORY_HOURS * 3600_000;
  const entries = readDecisionLog().filter(e => Date.parse(e.at) >= since).reverse().slice(0, max);
  // data/state.json and the news waiting, read once for all the entries rather than once for each
  let known = {};
  try {
    if (entries.length) {
      const state = readState();
      known = { state, pending: pendingNewsRefs(state) };
    }
  } catch {
    known = {};
  }
  return entries.map(e => {
    let block;
    try {
      block = undoBlock(e, known);
    } catch {
      block = 'gone';
    }
    const { undo, news, ...shown } = e;
    return { ...shown, block, canUndo: !block };
  });
}

/**
 * Undoes a decision while it has had no effect: the card (the request, the item) is back as it was, for another answer.
 * Its news is taken back if the manager hasn't read it yet, else the manager is told. On record too, from and to swapped.
 */
export function undoDecision(id, { by = 'owner', via = 'app' } = {}) {
  const list = readDecisionLog();
  const entry = list.find(e => e.id === String(id ?? ''));
  if (!entry) throw new Error(t('This decision is not on record.'));
  const why = undoBlock(entry);
  if (why) {
    throw new Error({
      final: t("This decision can't be undone."), undone: t('This decision was already undone.'),
      read: t('The agent already read your answer: it can no longer be changed.'), started: t("Its task has already started: it can't be undone."),
      used: t('The permission was already used.'), expired: t('This request expired.'), ended: t('The run has ended.'),
    }[why] ?? t('This decision can no longer be undone.'));
  }
  if (entry.kind === 'seen') unmarkSeen([entry.ref]);
  else if (entry.kind === 'plan') undoItemDecision(entry);
  else if (entry.kind === 'request') reopenRequest(entry);
  else if (entry.kind === 'question') reopenQuestion(entry.undo.question, entry.to);
  else if (entry.kind === 'cleanup') reopenRequestIn(cleanupFile(), openCleanups, entry.undo.cleanup, entry.to);
  const allowed = ['push', 'cleanup'].includes(entry.kind) && entry.to === 'allowed';
  // A push: its grant is taken back on record.
  const push = entry.kind === 'push' ? reopenRequestIn(pushesFile(), openPushes, entry.undo.push, entry.to) : null;
  if (push && allowed) logPush(pushesFile(), 'taken back', push);
  // Its news, not read yet, goes back; already read (or a permission given), the manager hears of the change.
  const withdrawn = withdrawNews(entry.news);
  if (!withdrawn && (allowed || entry.news)) {
    tellNews(allowed
      ? `The owner took back, from the app, the permission they gave for ${entry.label} "${entry.title}": don't do it; it waits for their decision again.`
      : `The owner undid, from the app, their decision on ${entry.label} "${entry.title}" (${entry.from} → ${entry.to}): it is back to ${entry.from}, waiting for their new decision. Ignore the earlier news about it.`, null, allowed);
  }
  entry.undone = { at: now(), by, via };
  saveDecisionLog(list);
  recordDecision({ kind: entry.kind, ref: entry.ref, label: entry.label, title: entry.title, from: entry.to, to: entry.from, by, via, undoes: entry.id });
  return { undone: entry.id, kind: entry.kind, to: entry.from };
}

/** The manager's line: the questions it asked that still wait for the owner. */
export function questionsLine() {
  const open = openQuestions();
  return open.length
    ? `Your questions waiting for the owner's answer in the app (ask-owner): ${open.slice(0, 6).map(q => `#${q.id} "${clip(q.question, 100)}" (${q.todo ? 'to do' : q.options.join(' | ')}; level ${q.level ?? '?'})`).join('; ')}${open.length > 6 ? `; and ${open.length - 6} more ("ask-owner list" shows them all)` : ''}.`
    : '';
}
