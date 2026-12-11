// What became, on GitHub, of the local deliveries of a project whose work someone else reviews ("merge_by_owner":
// false). Read in the background with the other pull requests (src/attention.mjs, checkPullRequests); nothing here
// writes to GitHub.
// - Its pull request. A delivery not sent from its card may have gone out another way: by the manager's hand, under
//   its own branch or inside another branch's pull request. The reading finds it (findSent): a pull request of its
//   branch whose last commit is the branch's tip (the newest), else the oldest that holds that tip (GitHub's search).
//   The run is linked to it ("pullRequest", with "prLink" saying how) and follows it as if its card had sent it. The
//   manager links by hand what the reading can't find, such as commits rewritten on the way (pr-link).
// - Accepted. A reviewer who takes the work in through their own flow closes the pull request on GitHub without merging
//   it there, with a comment naming the merge that brought it in ("... (task 12, merge 1a2b3c4)"). Read from the closing
//   (acceptanceOf): a comment of the repository's side (its owner, a member or a collaborator, never the pull request's
//   author) written near the closing that names a commit after "merge", or a single one beside the base branch's name.
//   It is then "accepted", neither merged nor closed, until that commit is in its base branch on GitHub: merged from
//   then on, and its run with it. The acceptance read stays on the run ("prAccepted"), and the manager hears of it
//   (pr_accepted) to check it; it marks by hand what the reading misses or misreads (pr-accepted,
//   data/manager/accepted.json).
// - Waits. A send that must wait for another pull request (pr-wait, "waitsFor" on the run) is not the owner's while
//   that one is not in its base on GitHub: its card says what it waits for and has no Send. When it gets there, the
//   manager hears it (send_unblocked), brings the delivery up to date and writes its preview (src/localpr.mjs); from
//   that preview on, the send is the owner's.
import os from 'node:os';
import path from 'node:path';
import { t } from './i18n.mjs';
import { branchHome, ghApi, ghIn } from './localpr.mjs';
import { prNumber, prRef } from './merge.mjs';
import { reportEvent } from './news.mjs';
import { githubRepo } from './pushes.mjs';
import { readRun, saveRun } from './store.mjs';
import { clip, DATA, ensureDir, now, readJson, writeJson } from './util.mjs';

/** The manager's marks of pull requests someone else reviews: address -> { accepted, commit, at, by }. */
const marksFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'accepted.json');
export const acceptedMarks = () => readJson(marksFile(), {}) ?? {};

// The repository's side, in GitHub's words for a comment's author.
const SIDE = ['OWNER', 'MEMBER', 'COLLABORATOR'];
// A closing's comment: written from shortly before the closing to a day after it.
const BEFORE_MS = 10 * 60_000;
const AFTER_MS = 24 * 3600_000;
const SHA = '[0-9a-f]{7,40}';
const COMMIT = new RegExp(`^${SHA}$`, 'i');

/**
 * The commit a closing's comment names as the merge that took the work in: the one after "merge" ("merge 1a2b3c4",
 * "merged as 1a2b3c4", "merge commit 1a2b3c4"), else the only one in a text that names the base branch ("now in main
 * at 5e6f7a8"); null when it names none.
 */
export function mergeCommitIn(text, base = 'main') {
  const s = String(text ?? '');
  const after = new RegExp(String.raw`\bmerged?(?:\s+(?:commit|as|in|into))?\s*[:#(]?\s*(${SHA})\b`, 'i').exec(s);
  if (after) return after[1].toLowerCase();
  const found = [...s.matchAll(new RegExp(String.raw`(?<![\w/#-])(${SHA})(?![\w-])`, 'gi'))].map(m => m[1].toLowerCase());
  // A commit has letters and digits: a date or a word of a to f is none.
  const commits = [...new Set(found.filter(h => /[a-f]/.test(h) && /\d/.test(h)))];
  const branch = String(base || 'main').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return commits.length === 1 && new RegExp(String.raw`(?<![\w/-])${branch}(?![\w/-])`, 'i').test(s) ? commits[0] : null;
}

/**
 * Whether a pull request's closing says the reviewer took the work in through their own flow (see the header):
 * { by (their GitHub login), at (the closing), commit, said (the comment, clipped) }, or null. pr: gh's reading of it
 * (state, closedAt, author, baseRefName, comments), as closingOf gives it.
 */
export function acceptanceOf(pr) {
  if (String(pr?.state ?? '').toUpperCase() !== 'CLOSED') return null;
  const closed = Date.parse(pr.closedAt ?? '');
  if (!Number.isFinite(closed)) return null;
  const author = String(pr.author?.login ?? '').toLowerCase();
  const base = typeof pr.baseRefName === 'string' && pr.baseRefName ? pr.baseRefName : 'main';
  const login = c => String(c?.author?.login ?? '');
  const near = (Array.isArray(pr.comments) ? pr.comments : [])
    .filter(c => c && SIDE.includes(String(c.authorAssociation ?? '').toUpperCase()) && login(c) && login(c).toLowerCase() !== author)
    .map(c => ({ c, at: Date.parse(c.createdAt ?? '') }))
    .filter(x => x.at >= closed - BEFORE_MS && x.at <= closed + AFTER_MS)
    .sort((a, b) => Math.abs(a.at - closed) - Math.abs(b.at - closed));
  for (const { c } of near) {
    const commit = mergeCommitIn(c.body, base);
    if (commit) return { by: login(c), at: new Date(closed).toISOString(), commit, said: clip(String(c.body).replace(/\s+/g, ' ').trim(), 300) };
  }
  return null;
}

const jsonIn = (text, open = '{') => {
  const found = (open === '[' ? /\[[\s\S]*\]/ : /\{[\s\S]*\}/).exec(String(text ?? ''))?.[0];
  try {
    return found ? JSON.parse(found) : null;
  } catch {
    return null;
  }
};

/**
 * gh's reading of a pull request's closing: { state, closedAt, author, baseRefName, comments (its last 12, each cut) },
 * or null. Only what the reading uses, so a long thread never cuts the answer short.
 */
export async function closingOf(url, gh = ghIn) {
  const jq = '{state, closedAt, author: {login: .author.login}, baseRefName, comments: [((.comments // [])[-12:])[] | {author: {login: .author.login}, authorAssociation, createdAt, body: ((.body // "")[0:1500])}]}';
  const r = await gh(['pr', 'view', url, '--json', 'state,closedAt,author,baseRefName,comments', '--jq', jq], os.tmpdir());
  return r.code === 0 ? jsonIn(r.output) : null;
}

/** Whether a commit is in a branch of a repository on GitHub: true, false (not there, or not in it yet), or null when GitHub can't tell. */
export async function inBranch(repo, branch, commit, api = ghApi) {
  if (!/^[\w-]+\/[\w.-]+$/.test(repo ?? '') || !/^[\w./-]+$/.test(branch ?? '') || !COMMIT.test(commit ?? '')) return null;
  const r = await api(`repos/${repo}/compare/${branch}...${commit}`);
  if (r.code !== 0) return /\b(?:404|422)\b|not found|no commit found/i.test(r.error ?? '') ? false : null;
  const status = r.data?.status;
  return status === 'behind' || status === 'identical' ? true : status ? false : null;
}

/**
 * A pull request someone else reviews, as the background reading saw it ({ state, review, reviewers }), completed:
 * accepted by the manager's mark, else, closed on GitHub, by its closing (acceptanceOf, read once: "prev", the last
 * reading's, keeps it); then "accepted" until its merge commit is in its base branch on GitHub, "merged" from then on
 * ({ ..., accepted: { by, at, commit, how ("comment" or "manager"), said, base, inBase } }). Merged on GitHub, or
 * marked "not accepted", it stays as GitHub says. ask: { closing, inBase } (gh here, stand-ins in the tests).
 */
export async function withAcceptance(url, read, prev, ask, marks = acceptedMarks()) {
  const mark = marks[url] ?? null;
  if (!read?.state || read.state === 'merged' || mark?.accepted === false) return read;
  if (!mark?.accepted && read.state !== 'closed') return read;
  const how = mark?.accepted ? 'manager' : 'comment';
  let accepted = prev?.accepted?.how === how ? prev.accepted : null;
  if (!accepted) {
    const pr = await ask.closing(url);
    const base = typeof pr?.baseRefName === 'string' && pr.baseRefName ? pr.baseRefName : null;
    const found = mark?.accepted ? null : acceptanceOf(pr);
    accepted = mark?.accepted ? { by: mark.by ?? 'manager', at: mark.at, commit: mark.commit ?? null, how, said: null, base }
      : found ? { ...found, how, base } : null;
  }
  if (!accepted) return read;
  const repo = prRef(url)?.repo;
  const into = accepted.commit && accepted.base && repo ? await ask.inBase(repo, accepted.base, accepted.commit) : false;
  return { ...read, state: into === true ? 'merged' : 'accepted', accepted: { ...accepted, inBase: into === true } };
}

/**
 * Keeps on a run the acceptance read of its pull request ("prAccepted"; null takes it away: marked not accepted, or
 * open again). The manager hears of one newly read from a closing, to check it.
 */
export function noteAccepted(id, accepted, config) {
  const run = readRun(String(id ?? ''));
  if (!run?.pullRequest) return null;
  const was = run.prAccepted ?? null;
  if (!accepted ? !was : was && was.commit === (accepted.commit ?? null) && was.how === accepted.how && was.by === accepted.by) return run;
  if (accepted) run.prAccepted = { by: accepted.by, at: accepted.at, commit: accepted.commit ?? null, how: accepted.how, said: accepted.said ?? null };
  else delete run.prAccepted;
  saveRun(run);
  if (accepted?.how === 'comment') {
    const name = config?.projects?.[run.project]?.name ?? run.project;
    reportEvent('pr_accepted', `Read from the closing of ${run.pullRequest} (run ${run.id} "${clip(run.title, 120)}", project ${name}): @${accepted.by} took it in through their own flow, merge ${accepted.commit}: "${accepted.said}". Until that commit is in GitHub's main, its card says it was accepted and is still outside it; then it is merged. If that reading is wrong: node src/cli.mjs pr-accepted ${run.pullRequest} --not, or --commit <sha> for another merge.`, { config, project: run.project });
  }
  return run;
}

/**
 * Where a delivery not sent from its card went out on GitHub, if it did: { url, number, how: "branch" | "commit",
 * title }, or null. A pull request of its branch whose last commit is the branch's tip (the newest), else the oldest that
 * holds that tip. Reads only; the tip from the owner's clone or the working copy (branchHome).
 */
export async function findSent(run, config, { gh = ghIn, home = branchHome } = {}) {
  const repo = githubRepo(config?.projects?.[run?.project]);
  if (!repo || !run?.branch) return null;
  const at = await home(run);
  if (!at?.tip) return null;
  const list = async args => {
    const r = await gh(['pr', 'list', '--repo', repo, '--state', 'all', '--limit', '30', ...args], os.tmpdir());
    const data = r.code === 0 ? jsonIn(r.output, '[') : null;
    return Array.isArray(data) ? data.filter(p => p && Number.isInteger(p.number) && typeof p.url === 'string' && prRef(p.url)?.repo === repo) : [];
  };
  const own = (await list(['--head', run.branch, '--json', 'url,number,headRefOid,title'])).filter(p => p.headRefOid === at.tip);
  const mine = own.sort((a, b) => b.number - a.number)[0];
  const title = p => (typeof p.title === 'string' && p.title.trim() ? { title: clip(p.title, 256) } : {});
  if (mine) return { url: mine.url, number: mine.number, how: 'branch', ...title(mine) };
  const first = (await list(['--search', at.tip, '--json', 'url,number,title'])).sort((a, b) => a.number - b.number)[0];
  return first ? { url: first.url, number: first.number, how: 'commit', ...title(first) } : null;
}

/** Links a run to the pull request its delivery went out in, found by the reading (findSent). Returns the run, or null. */
export function linkRun(id, found, by = 'chiefmate') {
  const run = readRun(String(id ?? ''));
  if (!run || run.pullRequest || run.prLink || run.merged || run.discarded) return null;
  run.pullRequest = found.url;
  run.prLink = { at: now(), by, how: found.how, number: found.number, ...(found.title ? { title: found.title } : {}) };
  return saveRun(run);
}

// ---------- The manager's commands (src/server.mjs): pr-link, pr-accepted, pr-wait ----------

/** A run of a project someone else reviews that delivers locally, with its repository on GitHub. Throws otherwise. */
function theirsRun(id, config) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(t('Run not found.'));
  const project = config?.projects?.[run.project];
  const repo = githubRepo(project);
  if (project?.merge_by_owner !== false || project.deliver !== 'local' || !repo) {
    throw new Error(`Run ${run.id} is not a local delivery of a project someone else reviews ("merge_by_owner": false, "deliver": "local", its repository on GitHub): nothing to follow here.`);
  }
  return { run, project, repo };
}

/** A pull request of the repository, named by its address, "owner/name#n", "#n" or "n": { repo, number, url }. Throws otherwise. */
function prOf(text, repo) {
  const s = String(text ?? '').trim();
  const bare = /^#?(\d+)$/.exec(s);
  const ref = bare ? { repo, number: Number(bare[1]), url: `https://github.com/${repo}/pull/${bare[1]}` } : prRef(s);
  if (!ref) throw new Error(`Which pull request? Its address, ${repo}#<n> or #<n>.`);
  if (ref.repo !== repo) throw new Error(`${s} is not of the project's repository, ${repo}.`);
  return ref;
}

/** What GitHub says of a pull request: { url (as GitHub writes it), number, state, title }. Throws when it can't be read. */
async function viewOf(url, gh) {
  const r = await gh(['pr', 'view', url, '--json', 'url,number,state,title'], os.tmpdir());
  const data = r.code === 0 ? jsonIn(r.output) : null;
  if (!data?.url || !Number.isInteger(data.number)) throw new Error(`Couldn't read ${url} on GitHub (${clip(r.output, 200) || 'no answer'}): nothing was changed.`);
  return { url: data.url, number: data.number, state: String(data.state ?? '').toLowerCase(), title: String(data.title ?? '') };
}

/**
 * pr-link: the delivery of a run went out in that pull request, sent by hand under its own branch, another one or
 * inside another pull request; the run follows it from now on. Only a finished local delivery not merged, discarded
 * or sent. clear: undoes a link the reading or the manager made (never a send of its card's); the reading then leaves
 * the run unlinked.
 */
export async function linkByHand({ run: id, pr, clear = false, by = 'manager' } = {}, config, { gh = ghIn } = {}) {
  const { run, repo } = theirsRun(id, config);
  if (clear) {
    if (!run.prLink?.at || run.prLink.none) throw new Error(`Run ${run.id} has no link to undo${run.pullRequest ? `: its card sent ${run.pullRequest}` : ''}. Nothing was changed.`);
    if (run.merged || run.discarded) throw new Error(`Run ${run.id} is already ${run.merged ? 'merged' : 'discarded'}: its link stays. Nothing was changed.`);
    const was = { url: run.pullRequest, ...run.prLink };
    delete run.pullRequest;
    run.prLink = { none: true, at: now(), by, was };
    saveRun(run);
    return { run: run.id, done: 'unlinked', url: was.url ?? null };
  }
  if (run.status !== 'done' || !run.delivered || run.merged || run.discarded) throw new Error(`Run ${run.id} is not a delivery waiting to go out (finished, delivered, neither merged nor discarded). Nothing was changed.`);
  if (run.pullRequest) throw new Error(`Run ${run.id} already follows ${run.pullRequest}${run.prLink?.at ? ` (linked ${run.prLink.how === 'hand' ? 'by hand' : 'by the reading'}; --clear undoes it)` : ''}. Nothing was changed.`);
  const seen = await viewOf(prOf(pr, repo).url, gh);
  run.pullRequest = seen.url;
  run.prLink = { at: now(), by, how: 'hand', number: seen.number, ...(seen.title ? { title: clip(seen.title, 256) } : {}) };
  delete run.waitsFor;
  saveRun(run);
  return { run: run.id, done: 'linked', url: seen.url, number: seen.number, state: seen.state, title: seen.title };
}

/** The project someone else reviews whose repository this is, or null. */
const theirsProject = (repo, config) => Object.entries(config?.projects ?? {}).find(([, p]) => p?.merge_by_owner === false && githubRepo(p) === repo)?.[0] ?? null;

/**
 * pr-accepted: the manager's mark of a pull request someone else reviews, for what the reading of its closing misses
 * or misreads. Accepted (commit: the merge that took it in, when known; with none, it stays "accepted, still outside
 * GitHub's main" until one is given), not accepted ("not": as GitHub says), or none ("clear": the reading decides
 * again). The pull request: its address or "owner/name#n", or a run that follows one. The caller reads it again from
 * scratch (src/attention.mjs, readAgain). Returns { url, number, state, mark }.
 */
export async function markAccepted({ pr, run: id, commit = null, not = false, clear = false, by = 'manager' } = {}, config, { gh = ghIn } = {}) {
  let url;
  if (id) {
    const { run } = theirsRun(id, config);
    if (!run.pullRequest) throw new Error(`Run ${run.id} follows no pull request yet: give the pull request, or link it first (pr-link). Nothing was changed.`);
    url = run.pullRequest;
  } else {
    const ref = prRef(pr);
    if (!ref) throw new Error('Which pull request? Its address, or <account>/<name>#<n>.');
    if (!theirsProject(ref.repo, config)) throw new Error(`${ref.repo} is not the repository of a project someone else reviews ("merge_by_owner": false). Nothing was changed.`);
    url = ref.url;
  }
  if ([not, clear, commit != null].filter(Boolean).length > 1) throw new Error('One of --commit, --not or --clear. Nothing was changed.');
  if (commit != null && !COMMIT.test(String(commit))) throw new Error('A commit is 7 to 40 hexadecimal characters. Nothing was changed.');
  const seen = await viewOf(url, gh);
  const marks = acceptedMarks();
  if (clear) delete marks[seen.url];
  else marks[seen.url] = { accepted: !not, commit: not || commit == null ? null : String(commit).toLowerCase(), at: now(), by };
  writeJson(marksFile(), marks);
  return { url: seen.url, number: seen.number, state: seen.state, mark: marks[seen.url] ?? null };
}

/**
 * Whether a delivery's send waits for another pull request now: { pr, number, over (when that one got into its base),
 * closed (when it was closed without going in) }, or null. Over, it waits for the manager's next preview (made after
 * it), which hands the send to the owner.
 */
export function waitOf(run) {
  const w = run?.waitsFor;
  if (!w?.pr) return null;
  if (w.over && run.prPreview?.at && run.prPreview.at > w.over) return null;
  return { pr: w.pr, number: Number(prNumber(w.pr)) || null, over: w.over ?? null, closed: w.closed ?? null };
}

/**
 * pr-wait: the run's send waits for that pull request to be in its base on GitHub (merged there, or accepted with its
 * merge commit there). Only a delivery not sent yet. clear: the wait ends now.
 */
export async function setWait({ run: id, pr, clear = false, by = 'manager' } = {}, config, { gh = ghIn } = {}) {
  const { run, repo } = theirsRun(id, config);
  if (clear) {
    if (!run.waitsFor) throw new Error(`The send of run ${run.id} waits for no pull request. Nothing was changed.`);
    run.waited = { ...run.waitsFor, cleared: now(), by };
    delete run.waitsFor;
    saveRun(run);
    return { run: run.id, done: 'wait_cleared', url: run.waited.pr };
  }
  if (run.status !== 'done' || !run.delivered || run.merged || run.discarded || run.pullRequest) throw new Error(`Run ${run.id} has no send waiting to go out (a finished local delivery, neither merged, discarded nor sent). Nothing was changed.`);
  const seen = await viewOf(prOf(pr, repo).url, gh);
  run.waitsFor = { pr: seen.url, at: now(), by };
  saveRun(run);
  return { run: run.id, done: 'waiting', url: seen.url, number: seen.number, state: seen.state, title: seen.title };
}

/**
 * A pull request deliveries wait for, as just read ("merged": in its base on GitHub, an acceptance included; "closed":
 * closed without going in): each wait on it ends, or is told closed, once, and the manager hears it (send_unblocked).
 */
export function waitsRead(url, state, ids, config) {
  if (!['merged', 'closed'].includes(state)) return;
  for (const id of ids ?? []) {
    const run = readRun(String(id));
    const w = run?.waitsFor;
    const key = state === 'merged' ? 'over' : 'closed';
    if (!w || w.pr !== url || w[key]) continue;
    w[key] = now();
    saveRun(run);
    const name = config?.projects?.[run.project]?.name ?? run.project;
    const about = `run ${run.id} "${clip(run.title, 120)}" (project ${name}, branch ${run.branch})`;
    reportEvent('send_unblocked', state === 'merged'
      ? `${url}, which the send of ${about} waited for, is in its base on GitHub. Bring the delivery up to date with it, then write its preview: node src/cli.mjs open-pr ${run.id} --title "<title>" --body-file <file.md> --dry-run. From that preview on, the send is the owner's.`
      : `${url}, which the send of ${about} waits for, was closed on GitHub without going in. Decide what the send waits for now: node src/cli.mjs pr-wait ${run.id} --clear, or pr-accepted ${url} --commit <sha> if the reviewer took it in.`, { config, project: run.project });
  }
}

// ---------- A matter's deliveries on GitHub (its page, src/server.mjs) ----------

/**
 * A matter's pull requests in a project someone else reviews: those of its tasks' runs (sent from a card, found by the
 * reading or linked by hand) and those of its tasks that are no run's, one per address, the newest first:
 * { url, number, title, item, run, state, review, reviewers, accepted, replacedBy, at }. state: "open" (review:
 * "approved", "changes_requested" or null), "accepted" (taken in by the reviewer's own flow, still outside GitHub's
 * main; accepted: { by, at, commit, how }), "merged" (in its base branch on GitHub), "closed" (without going in) or
 * "replaced" (closed for a newer run's pull request; replacedBy: { url, number }). Only the project's own repository's.
 * review: what the background reading last saw of an address (src/attention.mjs pullRequestReview); GitHub is never
 * asked here. [] for a project whose work the owner merges.
 */
export function matterSent({ project, runs = [], items = [] }, config, review = () => null) {
  const repo = githubRepo(config?.projects?.[project]);
  if (config?.projects?.[project]?.merge_by_owner !== false || !repo) return [];
  const ours = url => typeof url === 'string' && prRef(url)?.repo === repo;
  const when = r => r.merged?.at ?? r.discarded?.at ?? r.prAccepted?.at ?? r.prLink?.at ?? r.ended ?? r.created ?? '';
  const rows = new Map();
  for (const r of [...runs].filter(r => r?.project === project && ours(r.pullRequest)).sort((a, b) => String(when(b)).localeCompare(String(when(a))))) {
    if (rows.has(r.pullRequest)) continue;
    const read = review(r.pullRequest);
    const newer = r.discarded?.replacedBy ? readRun(String(r.discarded.replacedBy)) : null;
    const state = r.merged ? 'merged' : r.discarded ? (r.discarded.replacedBy ? 'replaced' : 'closed')
      : ['merged', 'closed', 'accepted'].includes(read?.state) ? read.state : !read?.state && r.prAccepted ? 'accepted' : 'open';
    const accepted = read?.accepted ?? r.prAccepted ?? null;
    rows.set(r.pullRequest, {
      url: r.pullRequest, number: Number(prNumber(r.pullRequest)) || null,
      title: clip(r.prLink?.title || r.prPreview?.title || r.prOutcome?.title || r.title || '', 256),
      item: r.plan != null && Number.isInteger(Number(r.plan)) ? Number(r.plan) : null, run: r.id, state,
      review: state === 'open' ? read?.review ?? null : null, reviewers: read?.reviewers ?? [],
      accepted: accepted && ['accepted', 'merged'].includes(state) ? { by: accepted.by ?? null, at: accepted.at ?? null, commit: accepted.commit ?? null, how: accepted.how ?? null } : null,
      replacedBy: newer?.pullRequest ? { url: newer.pullRequest, number: Number(prNumber(newer.pullRequest)) || null } : null,
      at: when(r) || null,
    });
  }
  // A task's pull request that is no run's: as the reading saw it, else as the task stands.
  for (const i of items.filter(i => i?.project === project && ours(i.pr) && !rows.has(i.pr))) {
    const read = review(i.pr);
    const state = ['merged', 'closed', 'accepted'].includes(read?.state) ? read.state : i.status === 'done' ? 'merged' : i.status === 'discarded' ? 'closed' : 'open';
    rows.set(i.pr, {
      url: i.pr, number: Number(prNumber(i.pr)) || null, title: clip(i.title ?? '', 256), item: i.id ?? null, run: null, state,
      review: state === 'open' ? read?.review ?? null : null, reviewers: read?.reviewers ?? [],
      accepted: read?.accepted && state === 'accepted' ? { by: read.accepted.by ?? null, at: read.accepted.at ?? null, commit: read.accepted.commit ?? null, how: read.accepted.how ?? null } : null,
      replacedBy: null, at: i.updated ?? i.created ?? null,
    });
  }
  return [...rows.values()].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')));
}
