// The owner's open pull requests that are no run's (a live session opened them), each a card in "Needs you"
// (src/decisions.mjs): read in the background with gh, every EVERY and soon after a live session's turn or end, never in
// the state's way. Only a project's on GitHub whose work the owner merges, and only the owner's own: opened by the
// account gh is signed in to, from a branch of the same repository, not a draft, and no run's (ownPr in src/merge.mjs).
// The last reading stays on disk (data/open-prs.json): a failure of gh or a restart keeps the cards as they were. Merged
// or closed anywhere, a card leaves by itself and the board items waiting with that address settle; the board items
// linked to a pull request with no run (their "pr", any project's on GitHub, someone else's repository too) and those that
// name one only in their text ("PR #263", any one's) follow it too, at each reading (followNamedPrs). The manager hears
// once of each new one and can write its card ("cli.mjs merge --pr <ref> --recommend ..."), without merging.
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { ghLogin, ghRun, onMergedOnGitHub, ownPr, prProject, prRef, viewPr } from './merge.mjs';
import { prAsk } from './messagebox.mjs';
import { reportEvent } from './news.mjs';
import { citedPrKeys, followCitedPrs, planItems, settleWaitingItems } from './planning.mjs';
import { prOutcome } from './prcheck.mjs';
import { repoOf } from './pushes.mjs';
import { prSettled } from './sessionnews.mjs';
import { listSessions, onSessionRest, sessionHistory } from './sessions.mjs';
import { listRuns, readRun } from './store.mjs';
import { clip, DATA, now, parseLevel, readJson, writeJson } from './util.mjs';

const MINUTE = 60_000;
const EVERY = 10 * MINUTE;
const FIRST = 45_000; // after Chiefmate starts
const SOON = 20_000; // after a session's turn or a merge...
const GAP = MINUTE; // ...and at least this long after the last reading
const LIST_MAX = 100;
const KEEP_SETTLED = 30 * 24 * 3600_000; // a merged or closed one leaves the file
const RUN_GRACE = 30 * MINUTE; // a run that just ended may not have its pull request on record yet
const SESSION_BEFORE = 2 * MINUTE; // the session that opened it speaks of its address around then
const SESSION_AFTER = 60 * MINUTE;
const SESSION_TRY = 2 * 3600_000;

const file = () => path.join(DATA, 'open-prs.json');
const read = () => ({ prs: {}, watched: {}, ...readJson(file(), {}) });
/** Changes the file as it is now (a reading takes a while: the owner may have clicked meanwhile). */
function change(fn) {
  const data = read();
  const result = fn(data);
  writeJson(file(), data);
  return result;
}
const keyOf = ref => `${ref.repo}#${ref.number}`;
/** A pull request's key here ("owner/name#n", lowercase), from its address or that; null when it is neither. */
export const prKey = text => {
  const ref = prRef(text);
  return ref && keyOf(ref);
};

/** A description's first plain line: no title, list mark or other markdown. */
export function plainLine(body) {
  const plain = line => line.replace(/<!--.*?(-->|$)/g, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^\s*(?:[-*+>]|\d+[.)])\s+/, '').replace(/[*_`]/g, '').trim();
  return clip(String(body ?? '').split(/\r?\n/).filter(l => !/^\s*(#|\||```|---+\s*$)/.test(l)).map(plain).find(Boolean) ?? '', 300);
}

/** The projects whose pull requests are read, by repository ("owner/name"). */
function repositories(config) {
  const found = new Map();
  for (const p of Object.values(config.projects ?? {})) {
    const repo = typeof p?.repository === 'string' ? repoOf(p.repository) : '';
    if (!/^[\w-]+\/[\w.-]+$/.test(repo) || found.has(repo)) continue;
    try {
      found.set(repo, prProject(repo, config));
    } catch {
      // delivered locally, or someone else merges it
    }
  }
  return found;
}

const pendingRun = r => r?.status === 'done' && !r.merged && !r.discarded && !!(r.pullRequest || r.delivered);

/** The board items waiting for the owner with this pull request's address (or "#n", in its project), and no delivery of a run of their own. */
function itemsOf(key, config, items, runs) {
  return items.filter(i => {
    if (i.archived || i.status !== 'waiting_owner' || !i.pr) return false;
    const number = /^#?(\d+)$/.exec(String(i.pr).trim())?.[1];
    const own = number ? `${repoOf(config.projects?.[i.project]?.repository ?? '')}#${Number(number)}` : prKey(i.pr);
    return own === key && !(i.run && pendingRun(runs.find(r => r.id === i.run)));
  });
}

/** The pull requests with a card now, from the last reading, oldest first: each its record, its key, its board items and its approval level. */
export function openPrs({ config = loadConfig(), runs = listRuns(), items = planItems() } = {}) {
  const ofRuns = new Set(runs.map(r => r.pullRequest && prKey(r.pullRequest)).filter(Boolean));
  const repos = repositories(config);
  return Object.entries(read().prs)
    .filter(([key, p]) => p.status === 'open' && repos.has(p.repo) && !ofRuns.has(key))
    .map(([key, p]) => {
      const board = itemsOf(key, config, items, runs).map(i => i.id);
      return { ...p, key, project: repos.get(p.repo), item: board[0] ?? null, items: board, level: p.note?.level ?? items.find(i => i.id === board[0])?.level ?? null };
    })
    .sort((a, b) => String(a.opened ?? '').localeCompare(String(b.opened ?? '')));
}

/** A pull request's state by the last reading: open, merged, closed, or null when it was never read. */
export function prState(text) {
  const key = prKey(text);
  const data = read();
  const state = data.prs[key]?.status ?? data.watched[key]?.state ?? null;
  return state === 'draft' ? 'open' : state;
}

/** The ones of a project merged since a time: [{ at, title }]. */
export const mergedPrs = (project, since) => Object.values(read().prs)
  .filter(p => p.status === 'merged' && p.project === project && String(p.settled ?? '') > since).map(p => ({ at: p.settled, title: p.title }));

/** A pull request merged or closed: its card leaves, and the board items waiting with it settle. Returns whether it changed. */
export function settlePr(text, outcome, config = loadConfig()) {
  const key = prKey(text);
  let settled = null;
  const changed = change(data => {
    const p = data.prs[key];
    if (!p || p.status === outcome || p.status === 'merged') return false;
    Object.assign(p, { status: outcome, settled: now() });
    settled = { ...p };
    return true;
  });
  // The project's open sessions hear of it (src/sessionnews.mjs).
  if (settled) prSettled(settled.project, settled, outcome);
  settleWaitingItems(itemsOf(key, config, planItems(), listRuns()).map(i => i.id), outcome);
  return changed;
}

/** What a pull request's reading (ownPr) says, on its record. */
function facts(p, old = {}) {
  const same = old.head === p.head;
  return {
    ...old, repo: p.repo, number: p.number, url: p.url, project: p.project, title: p.title, what: plainLine(p.body),
    branch: p.branch, base: p.base, head: p.head, files: p.files, additions: p.additions, deletions: p.deletions, checks: p.checks,
    // GitHub works it out after a push ("UNKNOWN"): until then, what was known of the same commit.
    conflict: p.mergeable === 'CONFLICTING' ? old.conflict ?? { at: now() } : p.mergeable === 'MERGEABLE' ? null : (same && old.conflict) || null,
    opened: p.created ?? old.opened ?? now(), found: old.found ?? now(), status: 'open',
    // What the owner's click met, of this same commit (notePr).
    failed: same ? old.failed ?? null : null, moved: same ? old.moved ?? null : null,
  };
}

/** Puts a reading that began at "since" on record; a merge or a close settled meanwhile wins. Returns the record, or null. */
function putOpen(p, since) {
  return change(data => {
    const key = keyOf(p);
    const old = data.prs[key];
    if (old?.status === 'merged' || (old?.settled && Date.parse(old.settled) + MINUTE > since)) return null;
    data.prs[key] = facts(p, old);
    delete data.prs[key].settled;
    return data.prs[key];
  });
}

/** Reads one again (after a click that found it changed). The record, or null when it is no longer open here. */
export async function rereadPr(text, config = loadConfig(), { gh = ghRun } = {}) {
  const since = Date.now();
  try {
    return putOpen(await ownPr(text, config, { gh }), since);
  } catch (error) {
    if (['merged', 'closed'].includes(error.why)) settlePr(text, error.why, config);
    else if (['draft', 'foreign'].includes(error.why)) hide(prKey(text));
    return null;
  }
}

/** One back to a draft, or no longer the owner's own: no card while it is so. */
const hide = key => change(data => {
  if (data.prs[key]?.status === 'open') data.prs[key].status = 'draft';
});

/** Notes on one's record: what the owner's click met ({ failed: { at, why } } or { moved: { at } }), the manager's words ({ note }). */
export const notePr = (text, fields) => change(data => {
  const p = data.prs[prKey(text)];
  return p ? Object.assign(p, fields) : null;
});

// The end of an opinion may qualify the verdict. Reject an oversized field
// before writing either field rather than saving a different recommendation.
function cardText(value, field) {
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (text.length > 4000) throw new Error(`The ${field} exceeds 4000 characters. Shorten it and try again. Nothing was saved.`);
  return text;
}

/** The manager writes what a card says: "summary" (what it is), "recommend" (its recommendation) and "level" (1 to 3). Never merges. */
export function describePr(text, { summary, recommend, level } = {}, config = loadConfig()) {
  const key = prKey(text);
  if (!key) throw new Error('Which pull request? Its address, or <account>/<repository>#<number>.');
  const p = openPrs({ config }).find(x => x.key === key);
  if (!p) throw new Error(`${key} has no card now: only an open pull request of the owner's that is no run's has one (it may take a few minutes to appear).`);
  const given = v => v != null && v !== false && String(v).trim() !== '';
  if (![summary, recommend, level].some(given)) throw new Error('What should the card say? --summary <text>, --recommend <text> and/or --level <1-3>.');
  const note = {
    ...p.note,
    ...(given(summary) ? { summary: cardText(summary, 'summary') } : {}),
    ...(given(recommend) ? { recommend: cardText(recommend, 'recommendation') } : {}),
    ...(given(level) ? { level: parseLevel(level) } : {}), at: now(),
    // Editing the level or summary does not renew an older verdict.
    head: p.note?.recommend && !given(recommend) ? p.note.head : p.head,
  };
  notePr(key, { note });
  return { ...p, note };
}

/** The live session that spoke first of a pull request's address right after it was opened, or null when it can't be told. */
export function sessionThatOpened(p, sessions = listSessions(), history = id => sessionHistory(id, null, 5000).items) {
  const at = Date.parse(p.opened);
  const address = new RegExp(`${p.repo.replaceAll('.', '\\.')}/pull/${p.number}(?!\\d)`, 'i');
  let first = null;
  for (const s of sessions.filter(x => x.project === p.project && Date.parse(x.started) <= at && !(Date.parse(x.ended) < at - SESSION_BEFORE))) {
    const said = history(s.id).find(i => i.kind === 'say' && Date.parse(i.at) >= at - SESSION_BEFORE && Date.parse(i.at) <= at + SESSION_AFTER && address.test(String(i.text ?? '')));
    if (said && (!first || said.at < first.at)) first = { at: said.at, id: s.id, name: s.name };
  }
  return first && { id: first.id, name: first.name };
}

/** A new one: who opened it, when it can be told, and the manager's news, once. */
function tellNew(p, config) {
  if (!p.session && Date.now() - Date.parse(p.opened) < SESSION_TRY) {
    const session = sessionThatOpened(p);
    if (session) notePr(p.url, { session });
  }
  if (p.told) return;
  notePr(p.url, { told: now() });
  reportEvent('pr_ready', `An open pull request of the owner's that is no run's, of project ${p.project}: ${p.url} "${p.title}". It already has its card in "Needs you", with Approve and Discard: don't ask for a yes in the conversation. Write what its card says in plain words, without merging: node src/cli.mjs merge --pr ${keyOf(p)} --summary "<what it is>" --recommend "<your recommendation and why>" --level <1-3>. Nobody of the crew reviewed it.${prAsk(config, p.project)}`, { routine: !prAsk(config, p.project), config, project: p.project });
}

/**
 * Reads the open pull requests of every project's repository and brings the record up to date. "watch": addresses whose
 * state is also asked (the ones a question of the manager's follows). A repository gh can't read keeps what was known.
 * Returns the problems met.
 */
export async function readOpenPrs(config = loadConfig(), { gh = ghRun, watch = [], runs = listRuns() } = {}) {
  const repos = repositories(config);
  const problems = [];
  const trouble = error => void (problems.includes(error.message) || problems.push(error.message));
  if (repos.size) {
    try {
      const login = await ghLogin(gh);
      for (const repo of repos.keys()) await readRepository(repo, { config, gh, login, runs }).catch(trouble);
    } catch (error) {
      trouble(error);
    }
  }
  await followNamedPrs(config, { gh, runs }).catch(trouble);
  for (const key of new Set(watch.map(prKey).filter(Boolean))) {
    const data = read();
    if (data.prs[key]?.status === 'open' || ['merged', 'closed'].includes(data.prs[key]?.status ?? data.watched[key]?.state)) continue;
    const ref = prRef(key);
    const state = await viewPr(ref.url, gh).then(pr => String(pr.state ?? '').toLowerCase(), trouble);
    if (['open', 'merged', 'closed'].includes(state)) change(d => void (d.watched[key] = { state, at: now() }));
  }
  change(data => {
    const old = p => p.settled && Date.now() - Date.parse(p.settled) > KEEP_SETTLED;
    data.prs = Object.fromEntries(Object.entries(data.prs).filter(([, p]) => !old(p)));
    data.watched = Object.fromEntries(Object.entries(data.watched).filter(([, w]) => Date.now() - Date.parse(w.at) < KEEP_SETTLED));
    data.read = { at: now(), failing: problems.length ? data.read?.failing ?? now() : null, why: problems.length ? clip(problems[0], 200) : null };
  });
  return problems;
}

const NAMED_MAX = 10; // pull requests named only in board items' text, asked per reading
const namedAsked = new Map(); // key -> when it was last asked: the ones asked longest ago go first
const namedMissing = new Set(); // keys GitHub says don't exist: not asked again (nor told) until Chiefmate restarts
const MISSING = /could not resolve to a pullrequest|no pull requests? found|not found/i;

/**
 * The board items that follow pull requests by themselves, linked to one with no run or naming them only in their text
 * (citedPrKeys in src/planning.mjs), follow them: the states of
 * the ones not settled yet on the item are asked (at most NAMED_MAX per reading; one this file already knows merged or
 * closed is not asked), then followCitedPrs settles the items. Only reads GitHub.
 */
export async function followNamedPrs(config = loadConfig(), { gh = ghRun, runs = listRuns(), items = planItems() } = {}) {
  const runOf = id => runs.find(r => r.id === id) ?? null;
  const keys = [...new Set(items.flatMap(i => citedPrKeys(i, config, runOf).filter(k => !i.pr_outcomes?.[k] && !namedMissing.has(k))))];
  if (!keys.length) return;
  const known = read().prs;
  const answers = new Map();
  const problems = [];
  // An item's own pull request is weighed against when it was linked (followCitedPrs): asked on GitHub, whose time is
  // the merge's, never this file's (when Chiefmate heard of it, maybe after a link made once it was merged).
  const own = new Set(items.filter(i => i.pr).flatMap(i => citedPrKeys(i, config, runOf)));
  const ask = keys.filter(k => own.has(k) || !['merged', 'closed'].includes(known[k]?.status));
  for (const k of keys.filter(x => !ask.includes(x))) answers.set(k, { url: known[k].url, state: known[k].status, at: known[k].settled ?? null });
  for (const key of ask.sort((a, b) => (namedAsked.get(a) ?? 0) - (namedAsked.get(b) ?? 0)).slice(0, NAMED_MAX)) {
    namedAsked.set(key, Date.now());
    const { url } = prRef(key);
    try {
      answers.set(key, { url, ...await prOutcome(url, gh) });
    } catch (error) {
      // A number the text named that is no pull request (a misread, a typo): set aside, not a problem at each reading.
      if (MISSING.test(error.message)) namedMissing.add(key);
      else problems.push(error);
    }
  }
  if (answers.size) followCitedPrs(answers, config, { runOf: id => runOf(id) ?? readRun(id) });
  if (problems.length) throw problems[0];
}

async function readRepository(repo, { config, gh, login, runs }) {
  const since = Date.now();
  const r = await gh('pr', 'list', '--repo', repo, '--state', 'open', '--limit', String(LIST_MAX), '--json', 'number,headRefName,isDraft,isCrossRepository,author', '--jq', '[.[] | {number, headRefName, isDraft, isCrossRepository, author: .author.login}]');
  let list = null;
  try {
    if (r.code === 0) list = JSON.parse(r.output.slice(r.output.indexOf('['), r.output.lastIndexOf(']') + 1));
  } catch {
    // not an answer: told below
  }
  if (!Array.isArray(list)) throw new Error(`GitHub did not list the pull requests of ${repo}: ${clip(r.output, 200)}`);
  const atWork = x => !['done', 'failed', 'canceled'].includes(x.status) || Date.now() - Date.parse(x.ended) < RUN_GRACE;
  const branches = new Set(runs.filter(x => x.branch && !x.pullRequest && atWork(x) && repoOf(config.projects?.[x.project]?.repository ?? '') === repo).map(x => x.branch));
  const mine = list.filter(p => !p.isDraft && !p.isCrossRepository && String(p.author ?? '').toLowerCase() === login.toLowerCase() && !branches.has(p.headRefName));
  const problems = [];
  for (const { number } of mine) {
    try {
      const known = putOpen(await ownPr(`${repo}#${number}`, config, { gh, login }), since);
      if (known) tellNew(known, config);
    } catch (error) {
      // A run's has its own card; one GitHub didn't show now keeps what was known.
      if (error.why === 'unseen' || !error.why) problems.push(error);
    }
  }
  // Known ones no longer among them: merged or closed (asked, never guessed), or a draft again.
  const listed = new Set(mine.map(p => `${repo}#${p.number}`));
  for (const [key, p] of Object.entries(read().prs)) {
    if (p.repo !== repo || !['open', 'draft'].includes(p.status) || listed.has(key)) continue;
    try {
      const { state, isDraft } = await viewPr(p.url, gh);
      if (state === 'MERGED' || state === 'CLOSED') settlePr(key, state.toLowerCase(), config);
      else if (isDraft) hide(key);
    } catch (error) {
      problems.push(error);
    }
  }
  if (problems.length) throw problems[0];
}

// ---------- In the background ----------

let started = null; // { watch }: the addresses the questions follow
let timer = null;
let due = 0;
let reading = false;
let ended = 0;

function schedule(ms) {
  const at = Date.now() + ms;
  if (timer && due <= at) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => {
    timer = null;
    readNow();
  }, ms);
  timer.unref?.();
}

async function readNow() {
  if (reading) return;
  reading = true;
  try {
    const problems = await readOpenPrs(undefined, { watch: started.watch() });
    if (problems.length) console.error('Open pull requests:', problems[0]);
  } catch (error) {
    console.error('Open pull requests:', error.message);
  } finally {
    reading = false;
    ended = Date.now();
    schedule(EVERY);
  }
}

/** Reads soon, several requests together, at least GAP after the last reading. Nothing before startOpenPrs. */
export function openPrsSoon() {
  if (started) schedule(Math.max(SOON, ended + GAP - Date.now()));
}

/** With Chiefmate's server: every EVERY, and soon after a live session's turn or end and after a merge on GitHub. */
export function startOpenPrs({ watch = () => [] } = {}) {
  if (started) return;
  started = { watch };
  onSessionRest(session => {
    if (session.project && !session.charge) openPrsSoon();
  });
  onMergedOnGitHub(() => openPrsSoon());
  schedule(FIRST);
}

/** The manager's line: the owner's open pull requests with a card and no run. */
export function openPrsLine(list = openPrs()) {
  const { read: last } = read();
  const failing = last?.failing ? ` GitHub could not be read since ${last.failing} (${last.why}): this is what was known.` : '';
  if (!list.length) return '';
  const one = p => `${p.key} "${clip(p.title, 80)}" (project ${p.project}${p.item ? `, item #${p.item}` : ''}${p.conflict ? `, in conflict with ${p.base}: its session brings it in` : ''}${p.failed ? `, the merge failed: ${clip(p.failed.why, 100)}` : ''}, ${p.note?.recommend ? `level ${p.note.level ?? '?'}` : 'its card has no recommendation of yours: merge --pr ... --recommend'})`;
  return `Open pull requests of the owner's with no run, each with its card in "Needs you" (the owner merges or closes it there): ${list.slice(0, 8).map(one).join('; ')}${list.length > 8 ? `; and ${list.length - 8} more` : ''}.${failing}`;
}
