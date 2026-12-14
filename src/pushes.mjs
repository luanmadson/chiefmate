// The pushes Chiefmate's flows still keep: the main branch of a project whose owner lets it go through a card
// ("main_push": "card", a project without pull requests), asked through "cli.mjs push <folder> <main branch>" and sent
// once the owner allows it (src/decisions.mjs), with what it carries at a glance. Any other branch goes at once.
// The requests and the grants are one file (pushesFile); each grant given and each one used is also written down for
// good (pushLogFile). The cleanup cards (src/cleanup.mjs) keep their requests the same way.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { clip, DATA, ensureDir } from './util.mjs';

export const GRANT_MINUTES = 30;
export const MAIN_BRANCHES = new Set(['main', 'master']);

/** The owner's push requests and grants (src/decisions.mjs). */
export const pushesFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'pushes.json');
/** The record of every push the owner allowed and of every push that went on such a grant, one line each. */
export const pushLogFile = grants => path.join(path.dirname(grants), 'push-log.jsonl');

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  return r.status === 0 ? String(r.stdout).trim() : '';
};

/** "owner/name" (lowercase) for a GitHub address or "owner/name", the address itself otherwise. */
export const repoOf = url => (/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(url ?? '')?.[1] ?? String(url ?? '').trim()).toLowerCase();

/** The project's repository as "owner/name" when it is on GitHub, else null (a local folder, none). */
export function githubRepo(project) {
  const repo = typeof project?.repository === 'string' ? repoOf(project.repository) : '';
  return /^[\w-]+\/[\w.-]+$/.test(repo) ? repo : null;
}

/**
 * Whether a run's delivery still waits for the owner's OK to go to GitHub: a branch delivered locally ("deliver":
 * "local") in a project whose repository is on GitHub, with no pull request yet. The owner's Send on its card pushes it
 * and opens the pull request (src/localpr.mjs); until then nobody else sees it, even where someone else reviews and
 * merges the project's work ("merge_by_owner": false).
 */
export const awaitsSend = (config, run) => !!run && !run.pullRequest && config?.projects?.[run.project]?.deliver === 'local'
  && !!githubRepo(config.projects[run.project]);

/** Who reviews a project's work, by its settings ("reviewer": a name, or { name }), or null. */
export function projectReviewer(config, project) {
  const r = config?.projects?.[project]?.reviewer;
  const name = typeof r === 'string' ? r : typeof r === 'object' && r ? r.name : null;
  return clip(name, 60) || null;
}

/**
 * Whether a board item waiting on a delivery ("waiting_owner") waits for someone else's review rather than for the
 * owner: its project's work is reviewed and merged by someone else ("merge_by_owner": false) and its pull request is
 * open on GitHub (the item's own, as a live session links it, or its run's). Then { reviewer }: who reviews, by the
 * settings (projectReviewer), or null. null when it waits for the owner: a project of theirs, a delivery not sent yet
 * (only their OK sends it, awaitsSend), an item with no pull request (their action). The reading of the app's notice
 * of it (src/attention.mjs), for every other place that says whom it waits for. run: the item's run, when it has one.
 */
export function othersReview(config, item, run = null) {
  if (item?.status !== 'waiting_owner' || config?.projects?.[item.project]?.merge_by_owner !== false) return null;
  const unsent = !!run?.delivered && !run.pullRequest;
  return !unsent && (item.pr || run?.pullRequest) ? { reviewer: projectReviewer(config, item.project) } : null;
}

/** A board item as the app gets it: with "waitsReview" (othersReview) when it waits for someone else's review. runs: where its run is found. */
export function withReview(item, config, runs = []) {
  if (item?.status !== 'waiting_owner') return item;
  const review = othersReview(config, item, item.run ? runs.find(r => r.id === item.run) ?? null : null);
  return review ? { ...item, waitsReview: review } : item;
}

// Files that change a database's structure, by the usual conventions: a "migrations" (or "migration", "migrate")
// folder, Alembic's "alembic/versions", or Flyway's "V<n>__<name>.sql".
const MIGRATION = /(^|\/)(migrations?|migrate|alembic\/versions)\/|(^|\/)V\d+(_\d+)*__[^/]*\.sql$/i;
const LISTED = 20;

/**
 * What the push would send: { repo, main (the main branch: main, master or the remote's default), commits (up to 20,
 * "hash subject"), count, files (up to 20) and fileCount, migrations (up to 20) and migrationCount, tip (the commit the
 * source is at) }. The commits are those of the source not yet on the remote; the files, what they change against the
 * remote's branch (for a branch not there yet, what they touch).
 */
export function pushFacts({ dir, remote, src, branch }) {
  const url = /[:/]/.test(remote) ? remote : git(dir, 'remote', 'get-url', '--push', remote);
  const head = git(dir, 'symbolic-ref', '--short', `refs/remotes/${remote}/HEAD`).replace(`${remote}/`, '');
  const base = /[:/]/.test(remote) ? '' : git(dir, 'rev-parse', '--verify', '--quiet', `refs/remotes/${remote}/${branch}`);
  // Against the branch it goes to, when it is known: what moves there on GitHub, even when a commit is already in some
  // other branch of the remote. Else, what no branch of the remote has.
  const not = base ? [base] : [`--remotes=${remote}`];
  const commits = git(dir, 'log', '--format=%h %s', '-n', String(LISTED), src, '--not', ...not).split('\n').filter(Boolean);
  const count = Number(git(dir, 'rev-list', '--count', src, '--not', ...not)) || commits.length;
  const names = !count ? '' : base
    ? git(dir, '-c', 'core.quotePath=false', 'diff', '--name-only', `${base}...${src}`)
    : git(dir, '-c', 'core.quotePath=false', 'log', '--format=', '--name-only', src, '--not', `--remotes=${remote}`);
  const files = [...new Set(names.split('\n').map(f => f.trim()).filter(Boolean))];
  const migrations = files.filter(f => MIGRATION.test(f));
  return {
    repo: repoOf(url), main: MAIN_BRANCHES.has(branch.toLowerCase()) || (!!head && head === branch), commits, count,
    files: files.slice(0, LISTED), fileCount: files.length, migrations: migrations.slice(0, LISTED), migrationCount: migrations.length,
    tip: git(dir, 'rev-parse', '--verify', '--quiet', `${src}^{commit}`),
  };
}

/**
 * Where the main branch may go through the owner's card: the folders (local_clone, and repository when it is a folder)
 * and the GitHub repository of each project with "main_push": "card", as [{ project, dir } | { project, repo }].
 */
export function mainPushTargets(config) {
  const all = Object.entries(config?.projects ?? {}).filter(([, p]) => p?.main_push === 'card').flatMap(([project, p]) => {
    const repository = String(p.repository ?? '').trim();
    const folder = path.isAbsolute(repository);
    return [
      ...(p.local_clone ? [{ project, dir: path.resolve(String(p.local_clone)) }] : []),
      ...(repository && folder ? [{ project, dir: path.resolve(repository) }] : []),
      ...(repository && !folder ? [{ project, repo: repoOf(repository) }] : []),
    ];
  });
  // Once each: a project's clone is often its repository too.
  return all.filter((x, i) => all.findIndex(y => (x.dir ? y.dir && samePath(y.dir, x.dir) : y.repo === x.repo)) === i);
}

/** The project of "targets" (mainPushTargets) that a push from this folder to this repository belongs to: its id, or null. */
export function mainCardProject(targets, dir, repo) {
  if (!targets?.length || !dir) return null;
  // The folder itself, the top of its working tree and, for a worktree, the clone it belongs to.
  const [top, common] = git(dir, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir').split('\n');
  const folders = [dir, top, common && path.dirname(common)].filter(Boolean);
  const hit = targets.find(x => (x.dir && folders.some(f => samePath(f, x.dir))) || (x.repo && repo && x.repo === repo));
  return hit ? hit.project ?? '' : null;
}

/** The push requests and grants (a list), or [] when the file is missing or unreadable. */
export function readPushes(file) {
  try {
    const list = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Whether two folders are the same (on Windows, whatever the case). */
export const samePath = (a, b) => {
  const norm = p => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  return !!a && !!b && norm(a) === norm(b);
};

/**
 * The grant that lets this push of the main branch go now: allowed, not expired nor used, given to the manager for the
 * same repository, branch, folder and source, with the commits its card showed (the source still at the same commit).
 */
export function grantFor(list, target, facts) {
  if (!target?.branch || !facts?.repo || !facts.main) return null;
  return list.find(g => g.status === 'allowed' && Date.parse(g.expires) > Date.now() && g.main && !g.session
    && g.repo === facts.repo && g.branch === target.branch && g.src === target.src && samePath(g.dir, target.dir)
    && !!g.tip && g.tip === facts.tip) ?? null;
}

/** Takes the grant for this push, if there is one, and uses it up at once, written down (logPush). Returns it, or null. */
export function takeGrant(file, target, facts) {
  if (!file) return null;
  const list = readPushes(file);
  const grant = grantFor(list, target, facts);
  if (!grant) return null;
  Object.assign(grant, { status: 'used', used: new Date().toISOString() });
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, JSON.stringify(list, null, 2));
  renameSync(temporary, file);
  logPush(file, 'used', grant);
  return grant;
}

/**
 * Writes down for good, next to the grants file, a push the owner allowed ("allowed") or one that went on that grant
 * ("used"): who asked, where to, what it carried and when. Never throws: the record never gets in the way of a push.
 */
export function logPush(grants, event, p) {
  try {
    const entry = {
      at: new Date().toISOString(), event, id: p.id, by: p.session ? `session ${p.session}` : 'manager', project: p.project ?? null,
      repo: p.repo, branch: p.branch, main: !!p.main, dir: p.dir, remote: p.remote, src: p.src, tip: p.tip || null,
      commits: p.count ?? 0, files: p.fileCount ?? null, migrations: p.migrationCount ?? null, expires: p.expires ?? null,
    };
    appendFileSync(pushLogFile(grants), `${JSON.stringify(entry)}\n`);
  } catch {
    // a record that could not be written is not a reason to stop
  }
}
