// What GitHub says now of a project's pull requests, read when a live session opens ("Work now", the free terminal, the
// conversation with the agent in charge), so its first message tells the project's real state and not only Chiefmate's
// records: the deliveries waiting (the runs' pull requests), the owner's open pull requests with no run
// (src/openprs.mjs), the board items that name one (in their "pr", or only in their text) and the ones the opening's old
// texts name (the earlier sessions' summaries, the memories, the notes: openingTexts in src/worknow.mjs, read by
// src/prcites.mjs), so the opening marks what changed since. All are asked at once and the whole reading is capped at
// GITHUB_WAIT: what GitHub didn't answer in time keeps what was on record, and the text says so (mattersText in
// src/charge.mjs). A run's pull request merged or closed outside settles the run as src/attention.mjs does
// (settleRunOutside); one with no run settles as src/openprs.mjs does (settlePr); a board item linked to one with no run
// (its "pr") or that names one only in its text follows it (followCitedPrs in src/planning.mjs). A project whose runs
// deliver on a local branch counts too when its repository is on GitHub: its branches go there as pull requests (sent
// from a card, src/localpr.mjs, or by a live session). The latest reading of each project stays in memory (githubFacts)
// for the later turns, read again in the background at most every REFRESH.
import { repoOf } from './pushes.mjs';
import { citedPrKeys, followCitedPrs, planItems } from './planning.mjs';
import { citesOf } from './prcites.mjs';
import { listRuns, readRun, settleRunOutside } from './store.mjs';
import { clip, now, ROOT } from './util.mjs';
import { run as exec } from './workspace.mjs';

export const GITHUB_WAIT = 5000; // ms: the opening never waits longer for GitHub
const PR_MAX = 12;
const REFRESH = 2 * 60_000;
const STATES = ['open', 'merged', 'closed'];

const facts = new Map(); // project -> the latest reading
const reading = new Map(); // project -> the reading under way

/** The latest reading of a project's pull requests ({ at, prs, checked, failed, why }), or null when none was made. */
export const githubFacts = projectId => facts.get(projectId) ?? null;
/** Forgets the readings (tests). */
export const forgetGithub = () => facts.clear();

/**
 * Whether a project's pull requests are on GitHub: it names a repository "owner/name" there, whether its runs deliver
 * by pull request or on a local branch (one sent later is a pull request there too). A local folder is not.
 */
export function onGithub(project) {
  return typeof project?.repository === 'string' && /^[\w-]+\/[\w.-]+$/.test(repoOf(project.repository));
}

/**
 * The pull requests a project's opening checks, at most PR_MAX, the deliveries first and the ones only named in old
 * texts last: [{ url, key, title, run, items (board items with it as their "pr" or their run's), follows (board items
 * that follow it by themselves, linked to it with no run's or naming it only in their text: citedPrKeys), cited (named
 * in the opening's old texts), record (what Chiefmate's records
 * say: "open", "merged", "closed" or null), since (the record's time) }].
 * prRef: merge.mjs's; open: the owner's open pull requests with no run (openPrs in src/openprs.mjs); recordOf(key): the
 * last state src/openprs.mjs read of one (prState); cited: the numbers the opening's old texts name (citesOf).
 */
export function prsToCheck(config, projectId, { runs = listRuns(), items = planItems(), open = [], prRef, recordOf = () => null, cited = [] } = {}) {
  const project = config.projects?.[projectId];
  const name = project?.name;
  const ours = p => p === projectId || (!!name && p === name);
  const repo = repoOf(project?.repository ?? '');
  const found = new Map();
  const add = (text, fields) => {
    const number = /^#?(\d+)$/.exec(String(text ?? '').trim())?.[1];
    const ref = prRef(number ? `${repo}#${number}` : text);
    if (!ref) return;
    const key = `${ref.repo}#${ref.number}`;
    const old = found.get(key);
    if (old) {
      old.items = [...new Set([...old.items, ...(fields.items ?? [])])];
      old.follows = [...new Set([...old.follows, ...(fields.follows ?? [])])];
      old.cited ||= !!fields.cited;
      old.run ??= fields.run ?? null;
      old.title ??= fields.title ?? null;
      return;
    }
    found.set(key, {
      url: fields.url ?? ref.url, key, title: fields.title ?? null, run: fields.run ?? null, items: fields.items ?? [], follows: fields.follows ?? [],
      cited: !!fields.cited, record: fields.record ?? recordOf(key), since: fields.since ?? null,
    });
  };
  const mine = runs.filter(r => ours(r.project));
  for (const r of mine.filter(x => x.status === 'done' && x.pullRequest && !x.merged && !x.discarded)) {
    add(r.pullRequest, { url: r.pullRequest, title: r.title, run: r.id, record: 'open', since: r.ended ?? r.updated });
  }
  for (const p of open.filter(x => x.project === projectId)) add(p.url, { title: p.title, items: p.items ?? [], record: 'open', since: p.found ?? p.opened });
  const byId = new Map(mine.map(r => [r.id, r]));
  const own = id => byId.get(id) ?? null;
  for (const i of items.filter(x => ours(x.project) && !x.archived && !['done', 'discarded'].includes(x.status))) {
    const run = i.run ? byId.get(i.run) : null;
    if (i.pr) add(i.pr, { title: i.title, items: [i.id], follows: citedPrKeys(i, config, own).length ? [i.id] : [], record: run?.merged ? 'merged' : null, since: i.updated });
    else if (run?.pullRequest && !run.merged && !run.discarded) add(run.pullRequest, { url: run.pullRequest, title: run.title, run: run.id, items: [i.id], record: 'open', since: run.ended ?? run.updated });
    else for (const key of citedPrKeys(i, config, own)) add(key, { follows: [i.id], record: null, since: i.updated });
  }
  for (const n of cited) add(`${repo}#${n}`, { cited: true });
  return [...found.values()].slice(0, PR_MAX);
}

/**
 * A pull request's state as gh says it: { state ("open", "merged", "closed"), at (when it was merged or closed, or
 * null) }; throws with gh's words when it can't tell. Only reads.
 */
export async function prOutcome(url, gh) {
  const r = await gh('pr', 'view', url, '--json', 'state,mergedAt,closedAt', '--jq', '.state + " " + (.mergedAt // .closedAt // "")');
  // stdout and stderr come together: gh may add an upgrade notice after the state.
  const [first, second] = r.code === 0 ? String(r.output).trim().split(/\s+/) : [];
  const state = String(first ?? '').toLowerCase();
  if (STATES.includes(state)) return { state, at: state !== 'open' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(second ?? '') ? second : null };
  throw new Error(clip(String(r.output ?? '').trim() || 'gh gave no answer', 160));
}

/**
 * Reads now on GitHub a project's pull requests (prsToCheck), all at once, at most "wait" ms, and settles the runs,
 * records and board items GitHub shows merged or closed. Never throws and never waits longer: a project not on GitHub
 * gives null; else { at, member, prs: [{ ...prsToCheck's, state (GitHub's now, or null when not read), at (when it was
 * merged or closed) }], checked, failed, why }. member: the session's agent, whose memory is among the old texts read
 * for the pull requests they name (openingTexts in src/worknow.mjs).
 * gh: stands in for GitHub's command line in the tests ((...args) => { code, output }).
 */
export async function checkProjectPrs(config, projectId, { gh = null, wait = GITHUB_WAIT, runs = null, items = null, member = null } = {}) {
  try {
    if (!onGithub(config.projects?.[projectId])) return null;
    const [{ prRef }, openprs, worknow] = await Promise.all([import('./merge.mjs'), import('./openprs.mjs'), import('./worknow.mjs')]);
    const allRuns = runs ?? listRuns();
    const board = items ?? planItems();
    const quiet = (fn, fallback) => {
      try {
        return fn();
      } catch {
        return fallback;
      }
    };
    const open = quiet(() => openprs.openPrs({ config, runs: allRuns, items: board }), []);
    const repo = repoOf(config.projects[projectId].repository);
    const cited = quiet(() => citesOf(worknow.openingTexts(config, projectId, { member }).join('\n'), repo).prs, []);
    const list = prsToCheck(config, projectId, { runs: allRuns, items: board, open, prRef, recordOf: openprs.prState, cited });
    const at = now();
    if (!list.length) return keep(projectId, { at, member, prs: [], checked: 0, failed: 0, why: null });
    const stop = new AbortController();
    const ask = gh ?? ((...args) => exec('gh', args, ROOT, { maxMinutes: wait / 60_000 + 0.5, signal: stop.signal }));
    const answers = new Array(list.length).fill(null);
    let timer = null;
    const late = new Promise(resolve => {
      timer = setTimeout(resolve, wait);
      timer.unref?.();
    });
    const asked = list.map((p, n) => prOutcome(p.url, ask).then(answer => (answers[n] = answer), error => (answers[n] = { why: error.message })));
    await Promise.race([Promise.all(asked), late]);
    clearTimeout(timer);
    stop.abort(); // the ones GitHub didn't answer in time stop here
    const prs = list.map((p, n) => ({ ...p, state: answers[n]?.state ?? null, at: answers[n]?.at ?? null }));
    for (const p of prs.filter(x => ['merged', 'closed'].includes(x.state) && x.record !== x.state && (x.run || x.record || x.items.length))) {
      try {
        if (p.run) settleRunOutside(allRuns.find(r => r.id === p.run), p.state, p.url);
        else openprs.settlePr(p.url, p.state, config);
      } catch {
        // the record stays as it was: the text still says what GitHub showed
      }
    }
    // The board items that name one only in their text follow it (read on disk: the board given may be a copy).
    const settled = prs.filter(p => p.follows.length && ['merged', 'closed'].includes(p.state));
    if (settled.length) quiet(() => followCitedPrs(new Map(settled.map(p => [p.key, { url: p.url, state: p.state, at: p.at }])), config, { runOf: id => allRuns.find(r => r.id === id) ?? readRun(id) }), null);
    const failed = prs.filter(p => !p.state).length;
    const why = failed ? answers.find(a => a?.why)?.why ?? `no answer within ${Math.round(wait / 1000)} s` : null;
    return keep(projectId, { at, member, prs, checked: prs.length - failed, failed, why });
  } catch (error) {
    return keep(projectId, { at: now(), member, prs: [], checked: 0, failed: 1, why: clip(error.message, 160) });
  }
}

function keep(projectId, reading) {
  facts.set(projectId, reading);
  return reading;
}

/**
 * The reading a session's opening waits for (checkProjectPrs, capped at GITHUB_WAIT), or the latest one kept: in the
 * smoke test, GitHub is never asked.
 */
export async function openingFacts(config, projectId, { member = null } = {}) {
  if (!projectId || process.env.CHIEFMATE_SMOKE) return githubFacts(projectId);
  return checkProjectPrs(config, projectId, { member });
}

/** Reads a project's pull requests again in the background, at most every REFRESH: the next turn sees what changed. */
export function refreshGithub(config, projectId, { member = null } = {}) {
  if (!projectId || process.env.CHIEFMATE_SMOKE || reading.has(projectId) || !onGithub(config.projects?.[projectId])) return;
  const last = facts.get(projectId);
  if (last && Date.now() - Date.parse(last.at) < REFRESH) return;
  reading.set(projectId, checkProjectPrs(config, projectId, { member }).finally(() => reading.delete(projectId)));
}
