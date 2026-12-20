// The owner's planning board: items by project, with a priority and a status, kept in data/plan.json.
// An item linked to a run follows it: queued, in progress, then done (or waiting for the owner, with a pull request
// to approve), or back to "to do" when the run fails or is canceled. Work discarded (its pull request closed without a
// merge) sends the item back to the owner's decision. An item linked to a pull request with no run (its "pr", as a live
// session links the item whose work it put there) is done once that pull request is merged after the link
// (followCitedPrs).
// Proposals: the crew proposes items (proposed), the manager triages them (triaged: waiting for the owner's decision,
// with a recommendation), and the owner decides: "do" (approved: it becomes a task for its agent, one per project at a
// time, in the owner's order), "later" (future) or "discard" (discarded, with a reason; it can come back).
// Matters (src/matters.mjs): each item may have one, the subject as the owner would name it; a run queued without an
// item gets one of its own (syncRun below), so every task the crew does is a numbered task of the board.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, memberId, projectCrew } from './config.mjs';
import { applyClaim, checkUnclaimed } from './claims.mjs';
import { archivedProjects, archivedState } from './standing.mjs';
import { afterWaits, parseAfter } from './after.mjs';
import { parseArea } from './consumption.mjs';
import { taskEffort, taskModel } from './effort.mjs';
import { t } from './i18n.mjs';
import { matterKey, matterName, parseItemRef, projectCodes, sameMatter, taskRef } from './matters.mjs';
import { reportEvent } from './news.mjs';
import { citesOf } from './prcites.mjs';
import { managerSettlesItem } from './pulse.mjs';
import { githubRepo, othersReview } from './pushes.mjs';
import { itemChanged, prSettled } from './sessionnews.mjs';
import { onRunSaved, readRun, recordDecision, saveRun, stepsOf, UNDO_GRACE_MS } from './store.mjs';
import { parseTool } from './tools.mjs';
import { clip, DATA, now, parseLevel, readJson, writeJson } from './util.mjs';

const BOARD_FILE = path.join(DATA, 'plan.json');
// The manager's board from before this one: a Markdown table, imported once when data/plan.json does not exist yet.
const LEGACY_FILE = path.join(DATA, 'manager', 'plan.md');

export const PRIORITIES = ['high', 'medium', 'low'];
export const STATUSES = ['proposed', 'triaged', 'approved', 'future', 'todo', 'queued', 'in_progress', 'waiting_owner', 'done', 'discarded'];
// The board's order within a priority: what needs the owner first, what is done or discarded last.
const STATUS_ORDER = ['waiting_owner', 'triaged', 'in_progress', 'queued', 'approved', 'todo', 'proposed', 'future', 'done', 'discarded'];
// Closed items: out of the open list (done, or discarded by the manager or the owner).
export const CLOSED = ['done', 'discarded'];
export const RECOMMENDATIONS = ['now', 'later', 'discard'];

const plain = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9#]+/g, ' ').trim();

const PRIORITY_WORDS = {
  high: ['high', 'h', '1', 'alta', 'a'],
  medium: ['medium', 'med', 'm', '2', 'media'],
  low: ['low', 'l', '3', 'baixa', 'b'],
};
const STATUS_WORDS = {
  proposed: ['proposed', 'proposal', 'proposto', 'proposta'],
  triaged: ['triaged', 'decision', 'triado', 'decisao', 'aguardando voce'],
  approved: ['approved', 'aprovado'],
  discarded: ['discarded', 'discard', 'descartado'],
  future: ['future', 'later', 'someday', 'futuro', 'depois'],
  todo: ['todo', 'to do', 'open', 'a fazer', 'fazer'],
  queued: ['queued', 'queue', 'na fila', 'fila'],
  in_progress: ['in progress', 'progress', 'doing', 'running', 'em andamento', 'andamento'],
  waiting_owner: ['waiting owner', 'waiting', 'owner', 'aguardando o dono', 'aguardando', 'dono'],
  done: ['done', 'finished', 'completed', 'concluido', 'feito'],
};

function exact(words, text) {
  const s = plain(text);
  for (const [key, list] of Object.entries(words)) if (s === plain(key) || list.includes(s)) return key;
  return null;
}

/** "alta", "High", "1": the priority's key, or an error listing the valid ones. */
export function parsePriority(text) {
  const p = exact(PRIORITY_WORDS, text);
  if (!p) throw new Error(`Unknown priority "${text}". Use: ${PRIORITIES.join(', ')}.`);
  return p;
}

/** "em andamento", "in_progress", "done": the status's key, or an error listing the valid ones. */
export function parseStatus(text) {
  const s = exact(STATUS_WORDS, text);
  if (!s) throw new Error(`Unknown status "${text}". Use: ${STATUSES.join(', ')}.`);
  return s;
}

const RECOMMEND_WORDS = {
  now: ['now', 'do', 'do now', 'fazer', 'fazer agora', 'agora'],
  later: ['later', 'depois'],
  discard: ['discard', 'drop', 'descartar'],
};

/** "fazer agora", "now", "depois", "descartar": the manager's recommendation, or an error listing the valid ones. */
export function parseRecommendation(text) {
  const r = exact(RECOMMEND_WORDS, text);
  if (!r) throw new Error(`Unknown recommendation "${text}". Use: ${RECOMMENDATIONS.join(', ')}.`);
  return r;
}

/** A free-form status from the old Markdown board ("Aguarda Luan ver a tela", "Depende do item 1"), by its words. */
function guessStatus(text, owner) {
  const s = plain(text);
  const known = exact(STATUS_WORDS, s);
  if (known) return { status: known, exact: true };
  const has = (...words) => words.some(w => s.includes(w));
  let status = 'todo';
  if (has('conclu', 'feito', 'done', 'finish')) status = 'done';
  else if (has('andamento', 'progress')) status = 'in_progress';
  else if (has('fila', 'queue')) status = 'queued';
  else if (has('aguard', 'decis', 'aprova', 'precisa', 'dono', 'owner', 'waiting') || (owner && s.includes(plain(owner)))) status = 'waiting_owner';
  else if (has('futur', 'depende', 'depends', 'later', 'bloque', 'blocked')) status = 'future';
  return { status, exact: false };
}

/** The project's id in the settings when the text names one (by id or name, or the start of one), else the text. */
function matchProject(text, projects) {
  const s = plain(text).replace(/ /g, '');
  if (!s) return '';
  const entries = Object.entries(projects ?? {}).map(([id, p]) => [id, [plain(id).replace(/ /g, ''), plain(p.name).replace(/ /g, '')]]);
  const same = entries.find(([, names]) => names.includes(s));
  if (same) return same[0];
  const starts = entries.filter(([, names]) => names.some(n => n && n.startsWith(s)));
  return starts.length === 1 ? starts[0][0] : String(text).trim();
}

/** The rows of the Markdown table (#, Project, Item, Priority, Status), as items. */
export function importMarkdown(text, config = {}) {
  const rows = String(text ?? '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.startsWith('|'))
    .map(l => l.replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
  if (!rows.length) return [];
  const header = rows[0].map(plain);
  const find = (...names) => header.findIndex(h => names.includes(h));
  const isHeader = find('#', 'projeto', 'project', 'item', 'prioridade', 'priority', 'situacao', 'status') >= 0;
  const col = isHeader
    ? { n: find('#', 'n', 'id'), project: find('projeto', 'project'), title: find('item', 'title', 'titulo'), priority: find('prioridade', 'priority'), status: find('situacao', 'status') }
    : { n: 0, project: 1, title: 2, priority: 3, status: 4 };
  const at = (row, i) => (i >= 0 ? row[i] ?? '' : '');
  const stamp = now();
  const items = [];
  for (const row of rows.slice(isHeader ? 1 : 0)) {
    if (row.every(c => /^:?-*:?$/.test(c))) continue; // the line under the header
    const title = clip(at(row, col.title), 200);
    if (!title) continue;
    const { status, exact: known } = guessStatus(at(row, col.status), config.owner);
    let priority = 'medium';
    try {
      priority = parsePriority(at(row, col.priority));
    } catch {
      // an unknown priority stays medium
    }
    const n = Number(at(row, col.n).replace(/\D/g, ''));
    const statusText = at(row, col.status);
    items.push({
      id: Number.isInteger(n) && n > 0 && !items.some(i => i.id === n) ? n : null,
      project: matchProject(at(row, col.project), config.projects),
      title,
      description: !known && statusText ? `Imported status: ${statusText}` : '',
      priority, status, created: stamp, updated: stamp, run: null, pr: null, run_status: null, archived: null,
    });
  }
  let next = Math.max(0, ...items.map(i => i.id ?? 0)) + 1;
  for (const item of items) if (!item.id) item.id = next++;
  return items;
}

/** The board: { next, items }. The first time, it starts from data/manager/plan.md when there is one. */
export function readBoard() {
  if (existsSync(BOARD_FILE)) {
    const board = readJson(BOARD_FILE, null);
    if (board && Array.isArray(board.items)) return board;
    // A transient read failure must not replace the board and its reservations.
    throw new Error(t('Cannot read the planning board. No changes were saved.'));
  }
  let items = [];
  let imported = null;
  if (existsSync(LEGACY_FILE)) {
    try {
      items = importMarkdown(readFileSync(LEGACY_FILE, 'utf8'), loadConfig());
      imported = now();
    } catch (error) {
      console.error('Planning: could not import data/manager/plan.md:', error.message);
    }
  }
  const board = { next: Math.max(0, ...items.map(i => i.id)) + 1, items, ...(imported ? { imported_from: 'data/manager/plan.md', imported_at: imported } : {}) };
  writeJson(BOARD_FILE, board);
  return board;
}

const saveBoard = board => writeJson(BOARD_FILE, board);

const rankOf = i => i.rank ?? Number.MAX_SAFE_INTEGER;
const byBoardOrder = (a, b) =>
  PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || rankOf(a) - rankOf(b) || a.id - b.id;
// The owner's order for decisions and approved items: the rank (set by the manager's triage or by dragging), then the board's.
export const byRank = (a, b) => rankOf(a) - rankOf(b) || byBoardOrder(a, b);

/** Every item, in the board's order: priority, then what needs the owner, then the number. */
export const planItems = () => [...readBoard().items].sort(byBoardOrder);

function findIn(board, id) {
  const ref = parseItemRef(id);
  const item = board.items.find(i => i.id === ref.n);
  if (!item) throw new Error(`Item ${id} not found on the planning board.`);
  // "AP-682": the code is its project's, so a number written wrong doesn't change another project's item.
  const code = ref.code && projectCodes(loadConfig().projects)[item.project];
  if (code && code !== ref.code) throw new Error(`${String(id).trim()} is not on the board: #${item.id} is ${code}-${item.id}, of ${item.project}.`);
  return item;
}

export const planItem = id => findIn(readBoard(), id);

// Only the dedicated local owner endpoint calls this. No await or callbacks
// between reading the current holder and saving the item with its history.
export function changeClaim(body) {
  const board = readBoard();
  const item = findIn(board, body.id);
  const before = { ...item };
  if (applyClaim(item, body)) {
    if (['progress', 'finish'].includes(body.action) && body.pr !== undefined) {
      if (typeof body.pr !== 'string' || !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/[1-9]\d*$/.test(body.pr)) {
        throw new Error(t('Give the GitHub pull request address.'));
      }
      applyFields(item, { pr: body.pr });
      if (body.action === 'finish') item.claimHistory.at(-1).result = item.pr;
    }
    saveBoard(board);
    if (body.action === 'finish') itemChanged(before, item, 'owner');
  }
  return item;
}

// ---------- Following the linked run ----------

/** The item's status for the run's: done with a pull request (or a branch delivered locally) waits for the owner, until merged. */
function statusForRun(run) {
  switch (run.status) {
    case 'queued':
    case 'waiting':
    case 'paused':
      return 'queued';
    case 'running':
      return 'in_progress';
    case 'done':
      return (run.pullRequest || run.delivered) && !run.merged ? 'waiting_owner' : 'done';
    case 'failed':
    case 'canceled':
      return 'todo';
    default:
      return null;
  }
}

/** Applies the run's status to the item when it changed since the last time; true when the item changed. */
function follow(item, run) {
  let changed = false;
  // Opened with its run (itemForRun): its title and summary are the run's, until someone writes the item's own.
  if (item.mirror) {
    const title = clip(run.title, 200);
    const text = String(run.summary ?? '').trim().slice(0, 4000);
    if (title && item.title !== title) [item.title, changed] = [title, true];
    if (text && item.description !== text) [item.description, changed] = [text, true];
  }
  if (run.pullRequest && item.pr !== run.pullRequest) [item.pr, changed] = [run.pullRequest, true];
  // Merged through Chiefmate (src/merge.mjs) or outside it (src/attention.mjs): nothing waits for the owner any more.
  if (run.merged && item.status === 'waiting_owner') [item.status, changed] = ['done', true];
  if (item.run_status !== run.status) {
    item.run_status = run.status;
    const status = statusForRun(run);
    if (status) item.status = status;
    // Opened with its run, nothing else would do it: its run canceled, it closes; redone, it opens again.
    if (item.with_run && run.status === 'canceled') Object.assign(item, { status: 'discarded', discarded_at: now(), discard_reason: t('Its run was canceled.') });
    else if (item.with_run && item.discarded_at && item.status !== 'discarded') Object.assign(item, { discarded_at: null, discard_reason: null });
    changed = true;
  }
  // Its work discarded (from the app, a closed pull request, or a deleted local branch without a known merge):
  // nothing waits for the owner's approval; the item is theirs to decide again (to do, without an agent to do it).
  // A "now" becomes "later": the autopilot does not redo work the owner turned down. One opened with its run was
  // never the owner's to decide: it closes with the work.
  if (run.discarded && item.status === 'waiting_owner') {
    Object.assign(item, item.with_run ? { status: 'discarded', discarded_at: now(), discard_reason: t("Its run's work was discarded.") } : turnedDown(item));
    changed = true;
  }
  if (changed) item.updated = now();
  return changed;
}

/**
 * The items waiting for the owner with a pull request that is no run's (src/openprs.mjs), once it was merged (done) or
 * closed (the owner's decision again, as with a run's work discarded). With "pr", only the ones still with that address.
 * Returns the items changed.
 */
export function settleWaitingItems(ids, outcome, pr = null) {
  const board = readBoard();
  const items = board.items.filter(i => ids.includes(i.id) && !i.archived && i.status === 'waiting_owner' && (!pr || i.pr === pr));
  for (const item of items) {
    Object.assign(item, outcome === 'merged' ? { status: 'done' } : turnedDown(item), { updated: now() });
    if (item.status === 'triaged') placeAt(board, item, Number.MAX_SAFE_INTEGER);
  }
  if (items.length) saveBoard(board);
  return items;
}

/**
 * An item's own "pr" as a key "owner/name#n" (lowercase, as src/openprs.mjs keys them): "#12" or "12" is of its
 * project's repository ("repo", '' when it is not on GitHub); an address or "owner/name#12", of its own. Null otherwise.
 */
function ownPrKey(pr, repo) {
  const text = String(pr ?? '').trim();
  const number = /^#?(\d+)$/.exec(text)?.[1];
  if (number) return repo ? `${repo}#${Number(number)}` : null;
  const m = /^(?:https:\/\/github\.com\/)?([\w-]+\/[\w.-]+)(?:#|\/pull\/)(\d+)(?:[/?#].*)?$/i.exec(text);
  return m ? `${m[1].toLowerCase()}#${Number(m[2])}` : null;
}

/**
 * The pull requests an open board item follows by itself, as keys "owner/name#n": its own "pr" when no run of its has
 * one (linked by hand, or by a live session that put the item's work in it: src/worknow.mjs), else the ones it names
 * only in its title or description ("PR #263", its address: src/prcites.mjs), of its project's repository. None when its
 * run has a pull request (the item follows that run), nor named ones when its project is not on GitHub. A project whose
 * runs deliver on a local branch counts when its repository is on GitHub: its branches go there as pull requests.
 */
export function citedPrKeys(item, config = loadConfig(), runOf = readRun) {
  if (!item || item.archived || CLOSED.includes(item.status)) return [];
  if (item.run && runOf(item.run)?.pullRequest) return [];
  const repo = githubRepo(config.projects?.[item.project]) ?? '';
  if (item.pr) {
    const own = ownPrKey(item.pr, repo);
    return own ? [own] : [];
  }
  if (!repo) return [];
  return citesOf(`${item.title ?? ''}\n${item.description ?? ''}`, repo).prs.map(n => `${repo}#${n}`);
}

const CARRIED = ['in_progress', 'queued', 'waiting_owner']; // an item whose work a pull request it names may carry
// Whether time a (a merge) came after time b (a link), both known: never a guess.
const later = (a, b) => Boolean(a && b) && Date.parse(a) > Date.parse(b);

/**
 * The board items that follow pull requests by themselves (citedPrKeys) follow them, as a run's item follows its run.
 * One linked to its own ("pr", no run) is done once that one is merged after the link ("pr_linked"), whatever its open
 * status: the link says the pull request carries its work (CH-873: an item done in a live session's pull request stayed
 * "to do", and the next session's opening offered it as work not started). One merged before the link, or linked before
 * the link's time was kept, is a reference: the item keeps its status and the manager hears of it (CH-878: an item still
 * under way, linked to a part of its work merged two minutes earlier, closed, and the owner's question about it with it).
 * One that only names them in its text: an item under way (CARRIED) is done once every one it names is merged or closed
 * and one was merged after the item was written (not a follow-up of work merged before); any other keeps its status (the
 * pull request may be one it waits for). One closed without merging, and one with a run of its own (it follows its run:
 * syncRun), keep their status. One done here is marked ("done_by_pr", when): a question to the owner about it, still
 * unanswered, stays open (closeLinkedQuestions in src/decisions.mjs). Each outcome is noted on the item ("pr_outcomes":
 * { key: { url, state, at, seen } }, shown on the board) and told once: to the manager, and to the project's open
 * sessions. answers: GitHub's states now, by key (Map of { url, state, at }, "at" when it was merged or closed).
 * Returns the items changed.
 */
export function followCitedPrs(answers, config = loadConfig(), { runOf = readRun } = {}) {
  const board = readBoard();
  const told = [];
  for (const item of board.items) {
    const keys = citedPrKeys(item, config, runOf);
    const linked = item.pr ? keys[0] ?? null : null; // its own
    const known = { ...item.pr_outcomes };
    const fresh = keys.filter(k => ['merged', 'closed'].includes(answers.get(k)?.state) && known[k]?.state !== answers.get(k).state);
    if (!fresh.length) continue;
    for (const k of fresh) known[k] = { url: answers.get(k).url, state: answers.get(k).state, at: answers.get(k).at ?? null, seen: now() };
    const before = { ...item };
    // Its own carries its work when merged after it was linked; merged before, it is a reference.
    const carries = k => k === linked && known[k]?.state === 'merged' && later(known[k].at, item.pr_linked);
    const merged = keys.filter(k => known[k]?.state === 'merged' && (carries(k) || !(known[k].at && item.created && known[k].at < item.created))).map(k => known[k]);
    item.pr_outcomes = known;
    const done = !item.claim && !item.run && (linked ? carries(linked) : keys.every(k => known[k]) && merged.length && CARRIED.includes(item.status));
    if (done) Object.assign(item, { status: 'done', pr: linked ? known[linked].url : merged[0].url, done_by_pr: now() });
    item.updated = now();
    told.push({ before, item, fresh: fresh.map(k => known[k]), merged: merged.filter(o => fresh.some(f => f.url === o.url)) });
  }
  if (!told.length) return [];
  saveBoard(board);
  for (const { before, item, fresh, merged } of told) {
    const on = o => (o.at ? ` on ${o.at.slice(0, 10)}` : '');
    const closed = fresh.filter(o => o.state === 'closed');
    for (const o of fresh) prSettled(item.project, { url: o.url }, o.state);
    if (item.status === 'done') {
      itemChanged(before, item, 'outside');
      reportEvent('merged', `Board item #${item.id} "${clip(item.title, 100)}" (project ${item.project}) is done: ${before.pr ? 'its pull request' : 'the pull request it names'}, ${item.pr}, was merged on GitHub${on(fresh.find(o => o.url === item.pr) ?? {})}.`, { routine: true, config, project: item.project });
    } else if (item.claim) {
      reportEvent('merged', `Board item #${item.id} is reserved by ${item.claim.session}. The session will report the final result. ${fresh.map(o => o.url + ' ' + o.state).join(', ')}.`, { routine: true, config, project: item.project });
      continue;
    } else if (merged.length) {
      // Not under way (proposed, to do, approved...): the pull request may be a dependency, not its work. With a run of
      // its own, the item follows that run. Its own, merged before the link: a reference, not all of its work.
      const why = item.run ? ` (it follows its run, ${item.run})` : '';
      const when = o => (!before.pr_linked ? 'with no time of the link on record' : o.at ? 'before the link' : 'at a time GitHub did not give');
      const named = before.pr && !item.run
        ? `is linked to ${merged.map(o => `${o.url}, merged on GitHub${on(o)}, ${when(o)}`).join('; ')}: a reference, not its work`
        : `names ${merged.map(o => `${o.url}, merged on GitHub${on(o)}`).join('; ')}`;
      reportEvent('merged', `Board item #${item.id} "${clip(item.title, 100)}" (project ${item.project}, ${item.status.replace('_', ' ')}) ${named}. Its status stays as it was${why}: see whether it is done.`, { routine: true, config, project: item.project });
    }
    if (closed.length) {
      reportEvent('merged', `Board item #${item.id} "${clip(item.title, 100)}" (project ${item.project}, ${item.status.replace('_', ' ')}) names ${closed.map(o => `${o.url}, closed on GitHub without merging${on(o)}`).join('; ')}. Its status stays as it was: see whether it still applies (update it, discard it or link it to the pull request that carries the work).`, { routine: true, config, project: item.project });
    }
  }
  return told.map(x => x.item);
}

/** An item whose work was turned down: the owner's to decide again (to do, without an agent to do it). */
const turnedDown = item => ({ status: item.agent ? 'triaged' : 'todo', rank: null, recommend: item.recommend === 'now' ? 'later' : item.recommend });

/**
 * Whether a run gets a board item of its own: a task or a request for the team lead, queued and not started yet, linked
 * to no item. Not a mission (a routine) nor the fix of another run's conflict (that run's item is the fix's).
 */
const wantsItem = run => ['task', 'ask'].includes(run.kind) && run.plan == null && !run.fixOf && run.status === 'queued' && !run.started;

// Who queued a run, for its item's "proposed_by": the owner from the app or the remote access, else the manager.
const QUEUED_BY = { app: 'owner', remote: 'owner', 'owner-request': 'owner' };

/**
 * The item of a run queued without one: its title and summary (kept as the run's, mirror), its project, the matter it was
 * queued with (run.matter) and its status from the run's. with_run: it was opened with its run, which is all of its work.
 */
function itemForRun(board, run) {
  const stamp = now();
  const item = {
    id: board.next, project: run.project, title: clip(run.title, 200) || clip(run.instruction, 200) || run.id, description: String(run.summary ?? '').trim().slice(0, 4000),
    priority: 'medium', status: statusForRun(run) ?? 'queued', created: stamp, updated: stamp, run: run.id, pr: null, run_status: run.status, archived: null,
    agent: run.kind === 'task' ? stepsOf(run)[0]?.agent ?? null : null, proposed_by: QUEUED_BY[run.origin] ?? 'manager', with_run: true, mirror: true,
    ...(run.level ? { level: run.level } : {}),
    ...(run.area ? { area: run.area } : {}),
  };
  const matter = sameMatter(board.items, run.project, run.matter);
  if (matter) item.matter = matter;
  board.items.push(item);
  board.next = Math.max(board.next, item.id) + 1;
  return item;
}

/** Called on every save of a run: links the item it was queued for, moves the items linked to it, and opens its own. */
function syncRun(run) {
  if (!existsSync(BOARD_FILE) && !wantsItem(run)) return;
  const board = existsSync(BOARD_FILE) ? readJson(BOARD_FILE, null) : readBoard();
  if (!board?.items) return;
  let changed = false;
  let freed = false;
  // A run takes its item back from another one, unless its work was set aside or the item follows a newer run (ids
  // start with their date and time) and its own work was not merged: discarding a delivery a newer run of the same item
  // replaced moves nothing.
  const claims = item => run.plan != null && item.id === Number(run.plan) && item.run !== run.id && !run.discarded && !(item.run && String(item.run) > String(run.id) && !run.merged);
  for (const item of board.items) {
    if (item.claim) continue;
    if (claims(item)) {
      Object.assign(item, { run: run.id, run_status: null });
      // The matter it was queued with goes to an item that has none.
      const matter = !item.matter && sameMatter(board.items, item.project, run.matter);
      if (matter) item.matter = matter;
      changed = true;
    }
    if (item.run === run.id && !item.archived && follow(item, run)) {
      changed = true;
      // Back to the owner's decision: last in their order.
      if (item.status === 'triaged' && item.rank == null) placeAt(board, item, Number.MAX_SAFE_INTEGER);
      // An approved item's run ended: the project's next approved item may start.
      if (item.approved_at && !ACTIVE.includes(item.status)) freed = true;
    }
  }
  if (wantsItem(run) && !board.items.some(i => i.run === run.id)) {
    itemForRun(board, run);
    changed = true;
  }
  if (changed) saveBoard(board);
  if (freed) startApproved().catch(error => console.error('Planning:', error.message));
}
onRunSaved(syncRun);

// ---------- Changes (the app, the command line) ----------

const RUN_ID = /^[\w.-]{1,80}$/;
// An approved item with one of these has its run queued or going on: at most one per project (startApproved), not
// counting a run that only waits for another's work (--after, src/after.mjs).
const ACTIVE = ['queued', 'in_progress'];

/** The crew members of a project that take tasks (not the manager, not the team lead). */
function taskMembers(project, config = loadConfig()) {
  return config.projects?.[project] ? Object.keys(projectCrew(config, project)).filter(id => id !== 'manager' && id !== 'lead') : null;
}

/** The member who will do the item: one of the project's crew (any name for a project not in the settings). */
function checkAgent(project, agent) {
  // An agent's key ("<member>@<project>", src/agents.mjs) names the member of that project.
  const id = memberId(clip(agent, 60), project);
  if (!id) return null;
  const members = taskMembers(project);
  // --agent is who will do the item: the team lead plans and reviews, and a proposal made from its session is its own.
  if (members && id === 'lead') throw new Error(`The team lead plans and reviews, it takes no item itself: --agent names who will do it (${members.join(', ')}), and a proposal from the lead's session is credited to it.`);
  if (members && !members.includes(id)) throw new Error(`${id} is not in the crew of ${project}. Use: ${members.join(', ')}.`);
  return id;
}

/**
 * Checks and applies the fields given: project, title, description, matter, priority, status, agent, tool, model,
 * effort, after, run, pr. by: who gives them, on record as who decided when they approve the item (null: not known). items:
 * the board's items, where a matter's spelling is looked for.
 */
function applyFields(item, fields, by = null, items = []) {
  const has = key => fields[key] !== undefined && fields[key] !== null;
  if (has('project')) {
    const project = clip(fields.project, 60);
    if (!project) throw new Error('The project is missing.');
    item.project = matchProject(project, loadConfig().projects);
  }
  // Written by hand, the title or description stays: the run's no longer replaces it. The app's form sends both at
  // every save, so only a change counts.
  const written = [item.title, item.description ?? ''];
  if (has('title')) {
    item.title = clip(fields.title, 200);
    if (!item.title) throw new Error('The title is missing.');
  }
  if (has('description')) item.description = String(fields.description).trim().slice(0, 4000);
  if (item.mirror && (item.title !== written[0] || (item.description ?? '') !== written[1])) delete item.mirror;
  // The matter ("" takes it out), in the spelling its project's matter already has; a project changed keeps it.
  const matter = has('matter') ? fields.matter : has('project') ? item.matter : undefined;
  if (matter !== undefined) {
    const name = sameMatter(items.filter(i => i !== item), item.project, matter);
    if (name) item.matter = name;
    else delete item.matter;
  }
  if (has('priority')) item.priority = parsePriority(fields.priority);
  if (has('agent')) item.agent = checkAgent(item.project, fields.agent);
  // The tool suggested for its task (claude, codex or grok; "" clears it): the task runs on it (src/tools.mjs).
  if (has('tool')) item.tool = parseTool(fields.tool);
  // The model and effort chosen for its task ("" clears them: the member's own; src/effort.mjs).
  for (const [field, parse] of [['model', taskModel], ['effort', taskEffort]]) {
    if (!has(field)) continue;
    const value = parse(fields[field]);
    if (value) item[field] = value;
    else delete item[field];
  }
  // What its task is for ("" clears it; src/consumption.mjs): its run gets it unless given another.
  if (has('area')) {
    const area = parseArea(fields.area);
    if (area) item.area = area;
    else delete item.area;
  }
  if (has('level')) item.level = parseLevel(fields.level);
  // The runs whose work its task waits for (--after, src/after.mjs; "none" clears it): a delivery it builds on, not
  // merged yet. Its task gets them, whoever approves it, and starts only once that work is merged or discarded: it
  // never starts from a main branch that lacks it (CH-747).
  if (has('after')) {
    if (item.run) throw new Error(`Item #${item.id} has its task already: change what it waits for there (edit ${item.run} --after <run>|none).`);
    const after = parseAfter(fields.after);
    if (after.length) item.after = after;
    else delete item.after;
  }
  if (has('status')) {
    const status = parseStatus(fields.status);
    // Approved by hand: it waits its turn like one approved with "do" (an agent is needed for its task).
    if (status === 'approved' && item.status !== 'approved') {
      if (!item.agent) throw new Error(`Item #${item.id} has no agent to do it: set one first (--agent).`);
      Object.assign(item, { approved_at: now(), decided_by: by });
    }
    if (status === 'discarded' && item.status !== 'discarded') item.discarded_at = now();
    if (status !== 'discarded') item.discarded_at = null;
    // A new status given by hand is a new decision: what a pull request's merge closed by itself no longer stands.
    if (status !== item.status) delete item.done_by_pr;
    item.status = status;
  }
  // Its own pull request, with when it was linked ("pr_linked"): one merged after the link carries its work, one merged
  // before is a reference (followCitedPrs). Only a new address counts: the app's edit form sends the same one at every save.
  if (has('pr')) {
    const text = String(fields.pr).trim();
    const pr = !text ? null : /^\d+$/.test(text) ? `#${text}` : text.slice(0, 300);
    if (pr !== item.pr) {
      item.pr = pr;
      if (pr) item.pr_linked = now();
      else delete item.pr_linked;
    }
  }
  if (has('run')) {
    const id = String(fields.run).trim();
    if (!id) Object.assign(item, { run: null, run_status: null });
    else if (id !== item.run) {
      delete item.done_by_pr;
      // Only a new link counts: the same run again, as the app's edit form sends it, changes nothing.
      if (!RUN_ID.test(id)) throw new Error(`Invalid run id "${id}".`);
      const run = readRun(id);
      if (!run) throw new Error(`Run ${id} not found.`);
      Object.assign(item, { run: id, run_status: null });
      // The status given now wins; otherwise the item takes the run's.
      if (has('status')) item.run_status = run.status;
      else follow(item, run);
      if (run.pullRequest) item.pr = run.pullRequest;
    }
  }
}

export function addItem(fields, { by = null } = {}) {
  const board = readBoard();
  const stamp = now();
  const item = { id: board.next, project: '', title: '', description: '', priority: 'medium', status: 'todo', created: stamp, updated: stamp, run: null, pr: null, run_status: null, archived: null };
  applyFields(item, fields, by, board.items); // without a status given, an item linked to a run takes the run's
  if (!item.project) throw new Error('The project is missing.');
  if (!item.title) throw new Error('The title is missing.');
  board.items.push(item);
  board.next = Math.max(board.next, item.id) + 1;
  saveBoard(board);
  if (item.status === 'approved') startApproved().catch(error => console.error('Planning:', error.message));
  return item;
}

export function updateItem(id, fields, { by = null } = {}) {
  const board = readBoard();
  const item = findIn(board, id);
  checkUnclaimed(item);
  applyFields(item, fields, by, board.items);
  item.updated = now();
  // Even edits in the same millisecond invalidate an earlier automatic decision.
  if (item.status === 'triaged' || (item.status === 'approved' && item.decided_by === 'autopilot')) item.triage_changed = true;
  saveBoard(board);
  if (item.status === 'approved') startApproved().catch(error => console.error('Planning:', error.message));
  return item;
}

/** Archived items leave the board (they stay in the file, and can come back). */
export function archiveItem(id, archived = true) {
  const board = readBoard();
  const item = findIn(board, id);
  checkUnclaimed(item);
  item.archived = archived ? now() : null;
  item.updated = now();
  saveBoard(board);
  return item;
}

// ---------- Matters (src/matters.mjs) ----------

/** Puts items in a matter, each in its own project's spelling of it; "" takes them out of theirs. Returns the items. */
export function setMatter(ids, name) {
  const board = readBoard();
  const list = (Array.isArray(ids) ? ids : [ids]).filter(id => String(id ?? '').trim());
  if (!list.length) throw new Error('Which items? node src/cli.mjs plan matter "<name>" <n> [<n> ...]');
  const items = [...new Set(list.map(id => findIn(board, id)))];
  for (const item of items) {
    checkUnclaimed(item);
    applyFields(item, { matter: name ?? '' }, null, board.items);
    item.updated = now();
  }
  saveBoard(board);
  return items;
}

/**
 * Renames a project's matter, or joins it to another of its matters (the name of one that is there already): every item
 * of it gets the new name. Returns the items.
 */
export function renameMatter(project, from, to) {
  const board = readBoard();
  const target = matchProject(clip(project, 60), loadConfig().projects);
  const key = matterKey(from);
  if (!key || !matterName(to)) throw new Error('Use: node src/cli.mjs plan matters rename <project> "<matter>" "<new name>"');
  const items = board.items.filter(i => i.project === target && i.matter && matterKey(i.matter) === key);
  if (!items.length) throw new Error(`${target} has no matter "${matterName(from)}": node src/cli.mjs plan matters --project ${target}`);
  const name = sameMatter(board.items.filter(i => !items.includes(i)), target, to);
  items.forEach(checkUnclaimed);
  for (const item of items) Object.assign(item, { matter: name, updated: now() });
  saveBoard(board);
  return items;
}

// ---------- Proposals: the crew proposes, the manager triages, the owner decides ----------

const isOpen = i => !i.archived && !CLOSED.includes(i.status);

/**
 * Who proposes: the step of a run that runs the command (its agent, from the run's record), or else the name given
 * ("manager", "owner"). { run, step } come from the step's CHIEFMATE_RUN and CHIEFMATE_STEP.
 */
export function proposer({ run, step, by } = {}) {
  if (run) {
    const record = RUN_ID.test(String(run)) ? readRun(String(run)) : null;
    const agent = record && stepsOf(record)[Number(step) - 1]?.agent;
    if (agent) return { by: agent, run: record.id };
  }
  return { by: clip(by, 60) || 'owner', run: null };
}

/**
 * A proposal for the board: { project, title, summary, agent (the member suggested), priority, matter, by, run }.
 * Refused when an open item of the project has the same title. Without a matter, it takes the one of the item of the run
 * that proposes it, in the same project. The manager hears of it (grouped with the others within a minute), unless it
 * proposed it in the conversation itself. A final review runs separately and needs to notify the conversation.
 */
export function proposeItem({ project, title, summary, agent, priority, matter, by, run } = {}, report = reportEvent) {
  const board = readBoard();
  const name = plain(title);
  const target = matchProject(clip(project, 60), loadConfig().projects);
  const same = board.items.find(i => isOpen(i) && i.project === target && plain(i.title) === name);
  if (name && same) throw new Error(`Already on the board as #${same.id} (${same.status}): add to that item instead of proposing it again.`);
  const stamp = now();
  const item = {
    id: board.next, project: '', title: '', description: '', priority: 'medium', status: 'proposed', created: stamp, updated: stamp,
    run: null, pr: null, run_status: null, archived: null, agent: null, proposed_by: clip(by, 60) || 'owner', proposed_run: run ?? null,
  };
  const from = run ? board.items.find(i => i.run === run && i.project === target && i.matter) : null;
  applyFields(item, { project, title, description: summary ?? '', priority: priority || undefined, agent: agent || undefined, matter: matterName(matter) || from?.matter || undefined }, null, board.items);
  if (!item.project) throw new Error('The project is missing.');
  if (!item.title) throw new Error('The title is missing.');
  board.items.push(item);
  board.next = Math.max(board.next, item.id) + 1;
  saveBoard(board);
  if (item.proposed_by !== 'manager' || item.proposed_run) {
    report('plan_proposed', `New proposal on the planning board: #${item.id} ${item.project}: "${item.title}" (proposed by ${item.proposed_by}${item.proposed_run ? ` in run ${item.proposed_run}` : ''}${item.agent ? `, suggested agent ${item.agent}` : ''}, ${item.priority} priority)${item.description ? `. ${clip(item.description, 200)}` : ''}`, { routine: item.priority === 'low', project: item.project });
  }
  return item;
}

/** Puts the item at a position (from 1) of the owner's order: the items waiting for a decision or approved. */
function placeAt(board, item, position) {
  const list = board.items.filter(i => i !== item && isOpen(i) && ['triaged', 'approved'].includes(i.status)).sort(byRank);
  list.splice(Math.max(0, Math.min(list.length, Math.floor(Number(position) || 1) - 1)), 0, item);
  list.forEach((i, n) => (i.rank = n + 1));
}

const TRIAGE_FROM = ['proposed', 'triaged', 'future', 'todo'];

/**
 * The manager's triage: { priority, agent, recommend (now | later | discard), note (one line on why), risk (one line on
 * what to watch, for the owner's decision card), order (a position in the owner's list), level (the approval level: 1,
 * 2 or 3), tool, model and effort (suggested for its task), after (the runs whose work its task waits for) }. The item
 * then waits for the owner's decision.
 */
export function triageItem(id, { priority, agent, recommend, note, risk, order, level, tool, model, effort, matter, after } = {}) {
  const board = readBoard();
  const item = findIn(board, id);
  checkUnclaimed(item);
  if (item.archived || !TRIAGE_FROM.includes(item.status)) throw new Error(`Item #${item.id} is ${item.archived ? 'archived' : item.status}: only proposed, future or to-do items are triaged.`);
  if (recommend == null || recommend === '') throw new Error(`Recommend something: --recommend ${RECOMMENDATIONS.join('|')}.`);
  applyFields(item, { priority: priority || undefined, agent: agent || undefined, level: level ?? undefined, tool: tool ?? undefined, model: model ?? undefined, effort: effort ?? undefined, matter: matter ?? undefined, after: after ?? undefined }, null, board.items);
  if (!item.agent) throw new Error(`Say which agent would do item #${item.id}: --agent <member>.`);
  const stamp = now();
  delete item.triage_changed;
  Object.assign(item, { recommend: parseRecommendation(recommend), recommend_note: clip(note, 200) || item.recommend_note || '', recommend_risk: clip(risk, 200) || item.recommend_risk || '', triaged_at: stamp, status: 'triaged', updated: stamp });
  placeAt(board, item, order != null && order !== '' ? order : item.rank ?? Number.MAX_SAFE_INTEGER);
  saveBoard(board);
  return item;
}

/**
 * A decision on an item: "approve" (it becomes a task for its agent, in the owner's order, one per project at a time),
 * "later" (future) or "discard" (with a reason; "restore" brings it back). by: who decided, the owner, the manager
 * (which discards proposals that make no sense or repeat another) or the autopilot (src/autopilot.mjs).
 */
export async function decideItem(id, decision, { reason, by = 'owner', tool, model, effort, via = 'app', news = null, undoable = true, grace = 0, autopilotConfig } = {}) {
  const board = readBoard();
  const item = findIn(board, id);
  checkUnclaimed(item);
  if (item.archived) throw new Error(`Item #${item.id} is archived: restore it first.`);
  const stamp = now();
  const before = Object.fromEntries(UNDONE_FIELDS.map(k => [k, item[k] ?? null]));
  if (decision === 'approve') {
    if (by === 'autopilot' && !automaticItem(item, autopilotConfig ?? loadConfig())) throw new Error(t('This task needs the owner or a fresh level 1 review.'));
    if (!TRIAGE_FROM.includes(item.status)) throw new Error(`Item #${item.id} is ${item.status}: there is nothing to approve.`);
    if (!item.agent) throw new Error(`Item #${item.id} has no agent to do it: the manager's triage sets one (plan triage ${item.id} --agent <member>).`);
    if (!loadConfig().projects?.[item.project]) throw new Error(`${item.project} is not a project in the settings: its task can't be queued.`);
    checkAgent(item.project, item.agent);
    if (tool !== undefined && tool !== null) item.tool = parseTool(tool);
    if (model != null || effort != null) applyFields(item, { model, effort });
    Object.assign(item, { status: 'approved', approved_at: stamp, decided_by: by });
    // The owner's click in the app: its task starts after the undo window ("grace", UNDO_GRACE_MS in src/store.mjs).
    if (grace > 0) item.starts_at = new Date(Date.now() + grace).toISOString();
    placeAt(board, item, item.rank ?? Number.MAX_SAFE_INTEGER);
  } else if (decision === 'later') {
    if (CLOSED.includes(item.status) || ACTIVE.includes(item.status) || item.status === 'waiting_owner') throw new Error(`Item #${item.id} is ${item.status}: it can't wait for later.`);
    Object.assign(item, { status: 'future', decided_by: by, rank: null, approved_at: null });
  } else if (decision === 'discard') {
    if (item.status === 'discarded') throw new Error(`Item #${item.id} is already discarded.`);
    if (ACTIVE.includes(item.status)) throw new Error(`Item #${item.id} has a run ${item.status === 'queued' ? 'waiting' : 'going on'}: cancel the run first.`);
    Object.assign(item, { status: 'discarded', discarded_at: stamp, discard_reason: clip(reason, 200) || '', decided_by: by, rank: null });
  } else throw new Error(`Unknown decision "${decision}". Use: approve, later, discard.`);
  item.updated = stamp;
  saveBoard(board);
  // On record, with what undoing it needs (undoItemDecision), while its task has not started.
  const logged = recordDecision({
    kind: 'plan', ref: item.id, label: `#${item.id} ${item.project}`, title: item.title, from: before.status, to: item.status,
    answer: decision === 'discard' ? item.discard_reason : null, by, via, undo: undoable ? { item: item.id, before } : null, news,
  });
  if (decision === 'approve' && grace > 0) setTimeout(() => startApproved().catch(error => console.error('Planning:', error.message)), grace + 250).unref?.();
  else if (decision === 'approve') await startApproved(by === 'autopilot' && autopilotConfig ? { id: item.id, config: autopilotConfig } : null);
  return { ...planItem(item.id), logged: logged.final ? null : logged.id };
}

// What a decision changes on an item, put back when it is undone.
const UNDONE_FIELDS = ['status', 'rank', 'approved_at', 'discarded_at', 'discard_reason', 'decided_by', 'tool', 'model', 'effort', 'starts_at'];

/**
 * Whether a decision on an item can still be undone: null when it can, else why not. An approval can while its task
 * has not started (the item approved and waiting its turn, or its run still queued, never begun).
 */
export function itemUndoBlock(entry) {
  const item = readBoard().items.find(i => i.id === Number(entry.undo?.item));
  if (!item) return 'gone';
  if (item.claim) return 'changed';
  if (entry.to === 'approved') {
    if (item.status === 'approved' && !item.run) return null;
    const run = item.run && readRun(item.run);
    return item.status === 'queued' && run?.status === 'queued' && !run.started ? null : 'started';
  }
  return item.status === entry.to ? null : 'changed';
}

/** Undoes a decision on an item: its task, if queued and never begun, is canceled, and the item goes back as it was. */
export function undoItemDecision(entry) {
  const why = itemUndoBlock(entry);
  if (why) throw new Error(why === 'started' ? "Its task has already started: it can't be undone." : 'The item changed since: this decision can no longer be undone.');
  const item = findIn(readBoard(), entry.undo.item);
  const run = item.run && readRun(item.run);
  if (run) {
    // Unlinked first, so the canceled run does not pull the item back to "to do".
    Object.assign(run, { status: 'canceled', ended: now(), note: 'canceled before it started: the owner undid the approval', plan: null });
    saveRun(run);
  }
  const fresh = readBoard();
  const back = findIn(fresh, entry.undo.item);
  Object.assign(back, entry.undo.before, { run: run ? null : back.run, run_status: run ? null : back.run_status, updated: now() });
  if (back.status === 'triaged' || back.status === 'approved') placeAt(fresh, back, back.rank ?? Number.MAX_SAFE_INTEGER);
  saveBoard(fresh);
  return back;
}

/** A discarded item comes back: to the owner's decision when it was triaged, else to the proposals. */
export function restoreDiscarded(id) {
  const board = readBoard();
  const item = findIn(board, id);
  if (item.status !== 'discarded') throw new Error(`Item #${item.id} is not discarded.`);
  Object.assign(item, { status: item.triaged_at ? 'triaged' : 'proposed', discarded_at: null, archived: null, updated: now() });
  if (item.status === 'triaged') placeAt(board, item, Number.MAX_SAFE_INTEGER);
  saveBoard(board);
  return item;
}

/** The owner's order, dragged in the app: the ids given go first, in that order; the others keep theirs after them. */
export function reorderItems(ids) {
  const board = readBoard();
  const wanted = (Array.isArray(ids) ? ids : []).map(id => findIn(board, id));
  if (!wanted.length) throw new Error('Which items, in which order?');
  const rest = board.items.filter(i => !wanted.includes(i) && i.rank != null && isOpen(i)).sort(byRank);
  [...wanted, ...rest].forEach((i, n) => (i.rank = n + 1));
  saveBoard(board);
  return wanted;
}

// Who approved an item (its decided_by), in its task's first line, and what that line alone doesn't say.
const APPROVERS = {
  owner: { line: 'approved by the owner' },
  manager: { line: 'approved by the manager', note: "The approval on record is the manager's, not the owner's: don't write anywhere that the owner approved this." },
  autopilot: { line: 'approved by the autopilot', note: "The autopilot approved it, not the owner: the manager put it on the queue by itself, within the limits the owner set. Don't write anywhere that the owner approved this." },
};
const UNKNOWN_APPROVER = { line: 'approved, not on record by whom', note: "Who approved it is not on record: don't write anywhere that the owner approved this." };

/** The instruction of an approved item's task, which says who approved it. */
export function taskInstruction(item) {
  const approver = Object.hasOwn(APPROVERS, item.decided_by ?? '') ? APPROVERS[item.decided_by] : UNKNOWN_APPROVER;
  return [
    `Item #${item.id}, ${approver.line}: ${item.title}`,
    item.description,
    item.recommend_note ? `The manager's note: ${item.recommend_note}` : '',
    `This is an item of the project's planning board.${approver.note ? ` ${approver.note}` : ''}`,
    'Deliver this item in full. If you see something wrong in the same place, or of the same kind, fix it too when it is small, safe and needs no new decision, and list it in your report. Propose anything large, risky or in another area, instead of doing it.',
  ].filter(Boolean).join('\n\n');
}

// Neither form of delegation includes sensitive projects or Chiefmate itself.
export function delegableProject(config, project) {
  return typeof project === 'string' && !!project && project.toLowerCase() !== 'chiefmate' &&
    Object.hasOwn(config.projects ?? {}, project) && !!config.projects[project] && !config.projects[project].sensitive;
}

// Delegating all eligible projects is a separate, explicit owner choice. An
// absent scope, conflicting settings or invalid exclusions never widen access.
export function projectDelegated(config, project) {
  const policy = config.autopilot;
  if (!policy || !delegableProject(config, project)) return false;
  if (policy.all_eligible === true) {
    return policy.projects === undefined && Array.isArray(policy.excluded_projects) &&
      policy.excluded_projects.every(id => typeof id === 'string' && id.trim()) &&
      !policy.excluded_projects.includes(project);
  }
  return !policy.all_eligible && policy.excluded_projects === undefined &&
    Array.isArray(policy.projects) && policy.projects.includes(project);
}

export function automaticItem(item, config, approved = false) {
  const policy = config.autopilot;
  const stamp = approved ? item.approved_at : item.triaged_at;
  return policy?.enabled === true && projectDelegated(config, item.project) && !archivedState(config, item.project) &&
    !item.archived && !item.run && !item.pr && !!item.agent && item.level === 1 &&
    item.status === (approved ? 'approved' : 'triaged') && item.recommend === 'now' &&
    !!stamp && item.updated === stamp && !item.triage_changed && (!approved || item.decided_by === 'autopilot');
}

let startChain = Promise.resolve();
/**
 * Starts the approved items' tasks: in each project with no approved item queued or going on, the first approved one
 * in the owner's order becomes a task for its agent (with the manager's review), linked to the item. The rest wait.
 * An item whose run only waits for another's work (--after) doesn't hold the project's turn.
 */
export function startApproved(scope = null) {
  // One at a time: two calls close together would otherwise start the same item twice.
  const next = startChain.then(() => startNext(scope));
  startChain = next.catch(() => {});
  return next;
}

/**
 * The projects with an approved item queued or going on: one whose run only waits for another's work (--after) doesn't
 * count. find: reads a run by its id.
 */
export const approvedBusy = (items, find = readRun) => new Set(items.filter(i => i.approved_at && ACTIVE.includes(i.status) && !(i.run && afterWaits(find(i.run), find).length)).map(i => i.project));

async function startNext(scope) {
  const config = loadConfig();
  const open = readBoard().items.filter(i => !i.archived);
  const busy = approvedBusy(open);
  const next = new Map();
  // a project held by the owner's focus (src/steer.mjs) keeps its approved items until it is free
  const { holdReason, readSteer } = await import('./steer.mjs');
  const steer = readSteer();
  // An item still in its undo window (starts_at, decideItem) waits: its own timer starts it.
  for (const item of open.filter(i => i.status === 'approved' && !(Date.parse(i.starts_at ?? '') > Date.now())).sort(byRank)) {
    if (!busy.has(item.project) && !next.has(item.project) && !holdReason(item.project, steer)) next.set(item.project, item);
  }
  if (!next.size) return [];
  const { createRun } = await import('./runs.mjs'); // here, not at the top: runs.mjs is heavy and the board is read alone too
  const started = [];
  for (const item of next.values()) {
    if (planItem(item.id).claim) continue;
    try {
      if (item.decided_by === 'autopilot') {
        // The dynamic imports above can yield. Recheck the actual item and the
        // owner's delegation just before creating work, including delayed starts.
        const board = readBoard();
        const current = findIn(board, item.id);
        if (current.status !== 'approved' || current.decided_by !== 'autopilot' || current.run) continue;
        if (!automaticItem(current, scope?.id === current.id ? scope.config : loadConfig(), true)) {
          Object.assign(current, { status: 'triaged', updated: now(), approved_at: null, decided_by: null });
          saveBoard(board);
          continue;
        }
        if (current.approved_at !== item.approved_at || current.project !== item.project) continue;
      }
      if (!config.projects?.[item.project]) throw new Error(`${item.project} is not a project in the settings`);
      started.push(createRun({ kind: 'task', projectId: item.project, agent: item.agent, instruction: taskInstruction(item), title: item.title, review: true, origin: 'plan', plan: item.id, level: item.level ?? null, tool: item.tool ?? null, model: item.model ?? null, effort: item.effort ?? null, area: item.area ?? null, after: item.after ?? null }));
    } catch (error) {
      // Back to "to do", with the reason, so it doesn't hold the project's turn.
      console.error(`Planning: item #${item.id} could not start:`, error.message);
      updateItem(item.id, { status: 'todo', description: `${item.description ? `${item.description}\n\n` : ''}Could not start its task: ${error.message}` });
    }
  }
  return started;
}

// The actions whose change of an item its project's open sessions hear of (src/sessionnews.mjs).
const TOLD = ['set', 'archive', 'restore', 'approve', 'later', 'discard'];

/** The app's commands: { action: add | set | archive | restore | propose | triage | approve | later | discard | reorder, id, ...fields }. */
export async function changePlan(body = {}) {
  const by = body.by === 'manager' ? 'manager' : 'owner';
  const read = () => {
    try {
      return { ...planItem(body.id) };
    } catch {
      return null;
    }
  };
  const before = TOLD.includes(body.action) ? read() : null;
  const result = await planChange(body, by);
  if (before) itemChanged(before, read(), by);
  return result;
}

async function planChange(body, by) {
  const fields = Object.fromEntries(['project', 'title', 'description', 'matter', 'priority', 'status', 'agent', 'tool', 'model', 'effort', 'area', 'after', 'run', 'pr', 'level'].filter(k => body[k] !== undefined).map(k => [k, body[k]]));
  switch (body.action) {
    case 'add':
      return addItem(fields, { by });
    case 'set':
      return updateItem(body.id, fields, { by });
    case 'archive':
      return archiveItem(body.id, true);
    case 'restore':
      return planItem(body.id).status === 'discarded' ? restoreDiscarded(body.id) : archiveItem(body.id, false);
    case 'propose': {
      const who = proposer({ run: body.run, step: body.step, by: body.by });
      return proposeItem({ project: body.project, title: body.title, summary: body.summary ?? body.description, agent: body.agent, priority: body.priority, matter: body.matter, by: who.by, run: who.run });
    }
    case 'card-update': {
      // A factual update is separate from the proposal, verdict, triage
      // timestamp and decision. Tie it to this specific delivery or proposal.
      const board = readBoard();
      const item = findIn(board, body.id);
      const { status, project, run, pr, triaged_at } = item;
      if (item.archived || !(status === 'triaged' || (status === 'waiting_owner' && run))) {
        throw new Error('Only a pending proposal or delivery can receive a card update.');
      }
      const text = value => typeof value === 'string' ? value.trim() : '';
      const note = text(body.note);
      const reason = text(body.reason);
      if (!note || !reason || note.length > 600 || reason.length > 600) {
        throw new Error('Give both what changed and why it matters, up to 600 characters each.');
      }
      item.card_update = { at: now(), project, status, run, pr, triaged_at, note, reason };
      saveBoard(board);
      return item;
    }
    case 'triage':
      return triageItem(body.id, { priority: body.priority, agent: body.agent, recommend: body.recommend, note: body.note, risk: body.risk, order: body.order, level: body.level, tool: body.tool, model: body.model, effort: body.effort, matter: body.matter, after: body.after });
    case 'matter':
      return setMatter(body.ids ?? [body.id], body.matter);
    case 'rename-matter':
      return renameMatter(body.project, body.from, body.to);
    case 'approve':
      // The manager's approval for the owner, within the autopilot's limits only.
      if (body.autopilot) return (await import('./autopilot.mjs')).autopilotApprove(body.id);
    // falls through
    case 'later':
    case 'discard':
      return decideItem(body.id, body.action, {
        reason: body.reason, by, tool: body.tool, model: body.model, effort: body.effort, via: body.via,
        // The owner's "Do" in the app starts the task after the undo window; the manager's and the command line's at once.
        grace: body.action === 'approve' && body.by !== 'manager' && ['app', 'remote'].includes(body.via) ? UNDO_GRACE_MS : 0,
      });
    case 'reorder':
      return reorderItems(body.ids);
    default:
      throw new Error('Unknown planning action.');
  }
}

// ---------- For the manager ----------

// An item in the situation: its reference ("AP-682"), its project, its matter and its title.
const shortOf = codes => i => `${taskRef(i, codes)} ${i.project}${i.matter ? ` › ${i.matter}` : ''}: ${clip(i.title, 90)}${i.claim ? ` (reserved by ${i.claim.session}, ${i.claim.stage})` : ''}`;
const PROPOSAL_STAGES = ['proposed', 'triaged', 'approved'];

/**
 * A short summary for the manager's situation: the proposals waiting for its triage, the decisions waiting for the
 * owner, the approved items waiting their turn, the open high-priority items and the pull requests waiting for the owner.
 * The items of a project hibernated or retired (src/standing.mjs; "config", the settings) are only counted, apart.
 */
export function planningLine(owner = 'the owner', config = null) {
  const asleep = config ? archivedProjects(config) : {};
  const settings = config ?? loadConfig();
  const codes = projectCodes(settings.projects);
  const short = shortOf(codes);
  const every = planItems().filter(isOpen);
  const open = every.filter(i => !asleep[i.project]);
  const apart = every.length - open.length;
  const archived = apart ? ` ${apart} open item(s) of archived projects left out (they wait there, as they were).` : '';
  if (!open.length) return `Planning board: no open items (node src/cli.mjs plan add ... to add one).${archived}`;
  const high = open.filter(i => i.priority === 'high' && i.status !== 'waiting_owner' && !PROPOSAL_STAGES.includes(i.status));
  // One waiting on a pull request someone else reviews waits for that review, not for the owner (src/pushes.mjs).
  // A stale link to another project cannot assign this item's decision to its delivery's manager.
  const linked = new Map();
  for (const i of open) {
    if (i.status !== 'waiting_owner' || !i.run) continue;
    const run = readRun(i.run);
    if (run?.project === i.project) linked.set(i.id, run);
  }
  const theirs = i => !!othersReview(settings, i, linked.get(i.id));
  const managed = i => managerSettlesItem(settings, i, linked.get(i.id));
  const waiting = open.filter(i => i.status === 'waiting_owner' && !theirs(i) && !managed(i));
  const reviewing = open.filter(theirs);
  const proposed = open.filter(i => i.status === 'proposed');
  const deciding = open.filter(i => i.status === 'triaged' && !managed(i)).sort(byRank);
  const assigned = open.filter(managed).sort(byRank);
  const approved = open.filter(i => i.status === 'approved').sort(byRank);
  const more = (items, max) => (items.length > max ? `; and ${items.length - max} more` : '');
  const list = (items, max) => `${items.slice(0, max).map(short).join('; ')}${more(items, max)}`;
  const label = s => s.replace('_', ' ');
  const parts = [`Planning board (node src/cli.mjs plan): ${open.length} open item(s)`];
  parts.push(proposed.length
    ? `proposals waiting for your triage (plan triage, or plan discard): ${proposed.slice(0, 10).map(i => `${short(i)} (by ${i.proposed_by ?? '?'}${i.agent ? `, for ${i.agent}` : ''}, ${i.priority}${i.description ? `: ${clip(i.description, 120)}` : ''})`).join('; ')}${more(proposed, 10)}`
    : 'no proposal waiting for your triage');
  if (assigned.length) parts.push(`with the manager under existing approval rules: ${list(assigned, 8)}`);
  if (deciding.length) parts.push(`triaged, waiting for ${owner}'s decision, in order: ${deciding.slice(0, 8).map(i => `${short(i)} (recommended: ${i.recommend}, for ${i.agent}, level ${i.level ?? '?'})`).join('; ')}${more(deciding, 8)}`);
  if (approved.length) parts.push(`approved by ${owner}, waiting their turn (one task per project at a time): ${list(approved, 8)}`);
  parts.push(high.length ? `high priority: ${high.slice(0, 8).map(i => `${short(i)} (${label(i.status)})`).join('; ')}${more(high, 8)}` : 'no high-priority item open');
  parts.push(waiting.length ? `waiting for ${owner}: ${list(waiting, 8)}` : `nothing waiting for ${owner}`);
  if (reviewing.length) parts.push(`waiting for someone else's review of their pull request (projects whose work someone else reviews and merges, merge_by_owner false: nothing for ${owner}, and each closes by itself once merged): ${list(reviewing, 8)}`);
  // Every task in a matter: the open ones with none, the crew's proposals apart (they get theirs at your triage).
  const loose = open.filter(i => !i.matter && i.status !== 'proposed');
  if (loose.length) parts.push(`${loose.length} open item(s) with no matter yet, such as ${loose.slice(0, 5).map(i => `${taskRef(i, codes)} ${clip(i.title, 60)}`).join('; ')}: give each one the matter ${owner} would name it by (plan matters --project <id> lists the names in use; plan matter "<name>" <n> <n> ...)`);
  return `${parts.join('. ')}.${archived}`;
}
