// Merging a run's work, only with the owner's authorization: the owner's click in the app, or the manager after the
// owner's explicit "yes" in the conversation for that run ("cli.mjs merge <run> --yes"). Chiefmate merges it itself, so
// "gh pr" and "git push" stay denied to the crew and the manager: a pull request through "gh pr merge"; a branch
// delivered locally, into the branch it started from in the owner's clone, with nothing sent to GitHub. Discarding the
// work (the owner's click on a decision card, src/decisions.mjs) closes the pull request, or leaves the branch unmerged.
// After a merge, the copies the owner reads are brought up to date (refreshCopies): the project's reference library,
// and the owner's clone only by a fast forward, never touching their changes.
// A pull request replaced by a newer run's is closed with "cli.mjs close-pr <run> --replaced-by <run>" (closeReplaced).
// A pull request that is no run's (one a live session opened) is merged by its address, "cli.mjs merge --pr <address>"
// (mergePr), with the same authorization: only the owner's own, of a project's repository, and only as it was shown. Its
// card in "Needs you" (src/openprs.mjs) merges it the same way, on the owner's click, or closes it (closePr).
// A local merge into a clone with changes not committed is refused, unless the merge asks to save them first
// ("savePending", "cli.mjs merge <run> --yes --save-pending"): only the tracked files changed, in one commit with a
// neutral message, and only when neither they nor the branch conflict (savePendingFirst). Nothing leaves the computer.
// The files Chiefmate writes itself in the clone (the redacted copy of the settings, ownFiles) are never the owner's
// changes: put aside while it merges and written back after, they neither hold the merge nor go in a commit.
// A merge that fails is kept on the run ("mergeFailed"), so its card shows it and never tries again by itself, and the
// pull requests still waiting are checked again after every merge into their base branch (checkDeliveries): the fix of
// a conflict is queued once, by Chiefmate (queueFix).
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig, projectCrew } from './config.mjs';
import { verdictIn } from './digest.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { LEAD } from './leads.mjs';
import { notOwnerWords, ownerWordsFound, wordsIn } from './needs.mjs';
import { reportEvent } from './news.mjs';
import { nudgeQueue } from './queue.mjs';
import { awaitsSend, repoOf } from './pushes.mjs';
import { conflictLevels } from './effort.mjs';
import { canRepairAgain, sourceHead } from './repair.mjs';
import { createRun, setRunFields } from './runs.mjs';
import { listRuns, readRun, runDir, saveRun, settleRunOutside } from './store.mjs';
import { projectClone } from './sessions.mjs';
import { archivedState } from './standing.mjs';
import { checkNow } from './update.mjs';
import { clip, now, ROOT, WORKSPACES } from './util.mjs';
import { baseBranch, conflictsNow, fastForward, gitHalfway, localBranchState, localDeliveryClone, mergesCleanly, prepareLibrary, projectDir, projectLibraries, run as exec } from './workspace.mjs';

/** What a finished run would merge: its pull request, or its branch in the owner's clone. Throws when there is nothing. */
async function target(run, config) {
  if (!run) throw new Error(t('Run not found.'));
  if (run.merged) throw new Error(t('This run was already merged.'));
  if (run.status !== 'done') throw new Error(t('Only a finished run can be merged.'));
  if (run.pullRequest) return { kind: 'pr', url: run.pullRequest };
  if (!run.delivered) throw new Error(t('This run has nothing to merge: no pull request and no branch delivered.'));
  const project = config.projects?.[run.project];
  // Without a clone of the owner's, the branch stays in the crew's working copy, which is reset before every run.
  const dir = localDeliveryClone(run, config);
  if (!dir) {
    throw new Error(t('The branch {branch} is not in a clone of yours (local_clone): merge it by hand.', { branch: run.branch }));
  }
  return { kind: 'local', dir, branch: run.branch, base: run.base ?? await baseBranch(project) };
}

/**
 * The final review's verdict, from the pull request text Chiefmate wrote (in either language): the manager's, or the
 * team lead's in a delegated review. verdictOf gives who wrote it too ({ text, by }).
 */
export function verdictOf(run) {
  const file = path.join(runDir(run.id), 'pull-request.md');
  return existsSync(file) ? verdictIn(readFileSync(file, 'utf8')) : null;
}
export const verdict = run => verdictOf(run)?.text ?? null;

/** What a merge of the run would do, without doing it. */
export async function previewMerge(id, config = loadConfig()) {
  const run = readRun(String(id ?? ''));
  const where = await target(run, config);
  return {
    run: run.id, title: run.title, project: run.project, ...where,
    failedChecks: (run.checks ?? []).filter(c => !c.ok).length, verdict: verdict(run), verdictBy: verdictOf(run)?.by ?? null,
    // Someone else reviews and merges the project's work ("merge_by_owner": false): no level, nobody here to merge it;
    // a local branch not sent yet reaches them only with the owner's Send (awaitsSend, src/pushes.mjs).
    byOther: config.projects?.[run.project]?.merge_by_owner === false,
    toSend: config.projects?.[run.project]?.merge_by_owner === false && awaitsSend(config, run),
    level: run.level ?? null,
  };
}

const git = (dir, ...args) => exec('git', args, dir);

/** The delivery may have settled since the app last drew its Approve button. */
async function resolveLocal(run, config) {
  if (run?.status !== 'done' || run.pullRequest || !run.delivered) return null;
  if (!run.merged && !run.discarded) {
    const state = await localBranchState(run, config);
    if (!state) return null;
    run = settleRunOutside(run, state);
  }
  const outcome = run?.merged ?? run?.discarded;
  if (outcome?.by !== 'outside' || outcome.how !== 'local') return null;
  return { run: run.id, kind: 'local', branch: run.branch, merged: run.merged, discarded: run.discarded };
}

// The message of the commit that saves the clone's changes before a merge: neutral, as the owner would write it.
export const SAVE_MESSAGE = 'Save local changes before merge';

/**
 * Saves the clone's changes to tracked files in one commit before a merge (never the untracked files), after making
 * sure nothing conflicts: no merge or rebase under way, no file left unmerged, and the changes merge cleanly with the
 * branch (checked on a snapshot, "git stash create", which touches neither the files nor the branches). Returns
 * { commit, files }, or throws with nothing changed.
 */
export async function savePendingFirst({ dir, branch }) {
  const status = await git(dir, 'status', '--porcelain', '--untracked-files=no');
  if (status.code !== 0) throw new Error(t("Couldn't read the state of {path}: {output}", { path: dir, output: clip(status.output, 300) }));
  // git's output comes with its warnings (line endings, say): only the lines that are what was asked count.
  const lines = status.output.split(/\r?\n/).filter(l => /^[ MADRCTU]{2} /.test(l));
  const object = output => output.match(/^[0-9a-f]{40,64}$/m)?.[0] ?? '';
  const gitDir = (await git(dir, 'rev-parse', '--absolute-git-dir')).output.trim();
  const busy = ['MERGE_HEAD', 'rebase-merge', 'rebase-apply', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'].some(marker => existsSync(path.join(gitDir, marker)));
  if (busy || lines.some(l => /^(?:U.|.U|AA|DD)\s/.test(l))) {
    throw Object.assign(new Error(t('{path} has a merge or another operation under way, or files in conflict: nothing was saved or merged.', { path: dir })), { conflict: true, pending: true });
  }
  const files = lines.map(l => l.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, ''));
  const snapshot = object((await git(dir, 'stash', 'create')).output);
  if (!snapshot) return { commit: null, files: [] };
  const check = await git(dir, 'merge-tree', '--write-tree', '--name-only', snapshot, `refs/heads/${branch}`);
  if (check.code !== 0) {
    const said = check.output.split(/\r?\n/).filter(l => l.trim() && !/^warning:/.test(l) && !/^[0-9a-f]{40,64}$/.test(l));
    const detail = clip(said.join(' ').trim() || check.output, 400);
    throw Object.assign(new Error(t('Your changes in {path} conflict with the branch {branch}: nothing was saved or merged. {output}', { path: dir, branch, output: detail })), { conflict: true, pending: true, detail });
  }
  const saved = await git(dir, 'commit', '-a', '-q', '-m', SAVE_MESSAGE);
  if (saved.code !== 0) throw new Error(t("Couldn't save the changes of {path}: {output}", { path: dir, output: clip(saved.output, 300) }));
  return { commit: object((await git(dir, 'rev-parse', 'HEAD')).output), files };
}

/**
 * The files of a clone that Chiefmate writes itself, by their path in it: the redacted copy of the settings when
 * "backup_dir" is inside the clone (backupConfig in src/config.mjs), rewritten at every save of the settings.
 */
export function ownFiles(dir, config = {}) {
  if (typeof config?.backup_dir !== 'string' || !config.backup_dir.trim()) return [];
  const inside = path.relative(path.resolve(dir), path.resolve(config.backup_dir, 'chiefmate.json'));
  return !inside || inside.startsWith('..') || path.isAbsolute(inside) ? [] : [inside.split(path.sep).join('/')];
}

/**
 * Puts aside those of "files" (ownFiles) changed in the clone: their content kept, the file as committed in HEAD.
 * Returns what writes them back as they were.
 */
async function asideOwnFiles(dir, files) {
  const kept = [];
  for (const file of files) {
    const status = await git(dir, 'status', '--porcelain', '--untracked-files=no', '--', file);
    const full = path.join(dir, file);
    if (status.code !== 0 || !status.output.split(/\r?\n/).some(l => /^[ MT]{2} /.test(l) && /[MT]/.test(l.slice(0, 2))) || !existsSync(full)) continue;
    const content = readFileSync(full);
    if ((await git(dir, 'checkout', 'HEAD', '--', file)).code === 0) kept.push({ full, content });
  }
  return () => {
    for (const { full, content } of kept) writeFileSync(full, content);
  };
}

/**
 * Merges the run's branch into the base branch checked out in the owner's clone, refusing anything unclear. With
 * savePending, the clone's changes to tracked files are saved in a commit first (savePendingFirst). Chiefmate's own
 * files there (ownFiles) are put aside for the merge and written back after it, whatever its end. Returns { saved }.
 */
export async function mergeLocal({ dir, branch, base }, { savePending = false, config = {} } = {}) {
  const current = (await git(dir, 'branch', '--show-current')).output.trim();
  if (current !== base) throw new Error(t('Check out {base} in {path} first: it has {current} checked out now.', { base, path: dir, current: current || '-' }));
  const putBack = await asideOwnFiles(dir, ownFiles(dir, config));
  try {
    return await mergeAt({ dir, branch, base }, { savePending });
  } finally {
    putBack();
  }
}

/** mergeLocal's merge, with Chiefmate's own files aside. */
async function mergeAt({ dir, branch, base }, { savePending }) {
  const status = await git(dir, 'status', '--porcelain', '--untracked-files=no');
  let saved = null;
  if (status.code !== 0 || status.output.trim()) {
    if (!savePending || status.code !== 0) throw Object.assign(new Error(t('{path} has changes not committed: commit them or put them aside first.', { path: dir })), { pending: true });
    saved = await savePendingFirst({ dir, branch });
  }
  const r = await git(dir, 'merge', '--no-ff', '--no-edit', `refs/heads/${branch}`);
  if (r.code !== 0) {
    // The files left unmerged, by name: git's own output mixes them with the ones it merged.
    const files = (await gitHalfway(dir).catch(() => null))?.files ?? [];
    await git(dir, 'merge', '--abort');
    const output = clip(files.length ? files.join(', ') : r.output, 400);
    const kept = saved?.commit ? ` ${t('Your changes stay saved in the commit {commit}.', { commit: saved.commit.slice(0, 7) })}` : '';
    throw Object.assign(new Error(t("The branch {branch} doesn't merge cleanly into {base}: nothing was changed. {output}", { branch, base, output }) + kept), { conflict: true, detail: files.length ? `Files in conflict: ${output}.` : output });
  }
  return { saved };
}

// gh's words for a pull request that conflicts with its base branch.
const CONFLICT = /not mergeable|cannot be cleanly created|merge conflict|conflicting/i;

/** The branch a run's work goes into: the one it started from, else the project's main branch. */
const baseOf = (run, config, where = null) => where?.base ?? run.base
  ?? (config.projects?.[run.project]?.main_branch && config.projects[run.project].main_branch !== 'current' ? config.projects[run.project].main_branch : 'main');

/** What the news says of a conflict's fix: queued now, already there, or not queued (the manager then queues it). */
function fixNews(fixed, conflict) {
  if (fixed?.held) return ' No further repair was queued. The previous repair lacks verified history or a favorable review. Keep the work for inspection and do not queue a replacement.';
  if (fixed?.obsolete) {
    const { run, url } = fixed.obsolete;
    return ` It needs no fix: it was the fix of run ${run}'s conflict, and that run's work was merged since${url ? ` (${url})` : ''}, so it has nothing left to bring. Chiefmate queued nothing: ask the owner to close it (close-pr, on their word).`;
  }
  const f = fixed?.fix;
  if (f) {
    const approved = f.ownerApproved ? ", marked as approved by the owner (merge it yourself after your review)" : '';
    const dropped = fixed.dropped ? ` A value of the "conflict_fix" setting was left out (${fixed.dropped.join(' ')}): correct it.` : '';
    return fixed.queued ? ` Chiefmate queued its fix at once: run ${f.id} "${f.title}" (level ${f.level ?? '?'})${approved}; don't queue another.${dropped}`
      : ` Its fix is already there (${f.status}): run ${f.id} "${f.title}"${approved}; don't queue another.`;
  }
  return conflict ? ` Chiefmate could not queue its fix${fixed?.error ? ` (${fixed.error})` : ''}: queue it yourself.` : '';
}

/**
 * Tells the manager at once that the owner's merge failed (merge_failed), with the fix of a conflict Chiefmate queued
 * (fixed), so it tells the owner in one line. The news carries gh's or git's own output when there is one (the error's
 * message is in the owner's language).
 */
function reportFailure(run, where, error, config, fixed = null) {
  const base = baseOf(run, config, where);
  const what = where?.kind === 'pr' ? `pull request ${where.url} (branch ${run.branch ?? '?'})`
    : `branch ${run.branch ?? '?'} into ${base} in ${where?.dir ?? run.delivered ?? '?'} (a local delivery, nothing on GitHub)`;
  const why = error.conflict ? `a conflict with ${base}. ${error.detail ?? ''}` : clip(error.detail ?? error.message, 500);
  const item = `${run.plan ? ` Board item #${run.plan}.` : ''} Level ${run.level ?? '?'}.`;
  return reportEvent('merge_failed', `The owner's Approve of run ${run.id} "${run.title}" (project ${run.project}) failed: ${what}. Cause: ${error.conflict ? '' : 'not a conflict: '}${why.trim()}${item}${fixNews(fixed, error.conflict)}`, { config, urgent: true, project: run.project });
}

/**
 * Keeps a merge that failed on the run ("mergeFailed": when, by whom, how, into which branch, whether it was a
 * conflict, and why), so its card shows it and a new click doesn't try again, and queues the fix of a conflict. The
 * owner's Approve goes with that fix (queueFix's "approved"). Returns queueFix's { fix, queued }, or { fix: null }.
 */
async function recordFailure(run, where, error, by, config) {
  const proof = error.conflict ? await verifiedFix(run, config).catch(() => null) : null;
  const fresh = readRun(run.id) ?? run;
  if (fresh.merged || fresh.discarded) return { fix: null };
  if (proof) fresh.verifiedFix = proof;
  else delete fresh.verifiedFix;
  const failed = {
    at: now(), by: by === 'manager' ? 'manager' : 'owner', how: where?.kind ?? null, base: baseOf(run, config, where),
    conflict: !!error.conflict, why: clip(String(error.detail ?? error.message).replace(/\s*[.]\s*$/, ''), 300),
  };
  fresh.mergeFailed = failed;
  saveRun(fresh);
  if (!failed.conflict) return { fix: null };
  try {
    // Never carry an approval to a replacement whose sources moved after review.
    const repository = fresh.pullRequest ? config.projects[fresh.project].repository : localDeliveryClone(fresh, config);
    const heads = fresh.fixOf && repository ? await remoteHeads(repository, ROOT).catch(() => new Map()) : undefined;
    return queueFix(fresh, { base: failed.base, approved: failed.by === 'owner' ? { at: failed.at } : null, config, heads });
  } catch (e) {
    console.error(`Merge: the fix of ${run.id}:`, e.message);
    return { fix: null, error: e.message };
  }
}

/**
 * After a merge, the copies the owner reads: each reference library that copies the project's repository is updated
 * (it only follows its origin), and, for a pull request, the owner's clone moves forward to the merged base branch when
 * it is a fast forward with nothing of theirs in the way. Chiefmate's own installation updates itself (src/update.mjs).
 * Returns { done: [what was updated], skipped: [why something was not] }; it never throws.
 */
export async function refreshCopies(run, where, config = loadConfig(), { library = prepareLibrary, workspaces = WORKSPACES } = {}) {
  const result = { done: [], skipped: [] };
  const project = config.projects?.[run.project];
  if (!project) return result;
  for (const id of projectLibraries(config, run.project)) {
    const name = config.library[id].name ?? id;
    if (!existsSync(path.join(workspaces, '.library', id, '.git'))) continue;
    try {
      await library(id, config.library[id]);
      result.done.push(t('the library {name}', { name }));
    } catch (error) {
      result.skipped.push(t('the library {name} was not updated: {error}', { name, error: clip(error.message, 200) }));
    }
  }
  const clone = where.kind === 'pr' ? projectClone(project) : null;
  // A local delivery was merged in the clone itself; the installation and the crew's copy are not the owner's to read.
  if (clone && ![ROOT, projectDir(run.project)].some(d => path.resolve(d).toLowerCase() === clone.toLowerCase())) {
    const base = run.base ?? (project.main_branch && project.main_branch !== 'current' ? project.main_branch : null);
    const fetched = base ? await exec('git', ['fetch', '-q', 'origin', base], clone, { maxMinutes: 2 }) : { code: 1, output: 'no base branch' };
    const why = fetched.code !== 0 ? t("couldn't fetch {base}: {output}", { base: base ?? '-', output: clip(fetched.output, 200) }) : await fastForward(clone, 'FETCH_HEAD', base);
    if (why) result.skipped.push(t('Your clone ({path}) was not updated: {why}. Update it yourself when you can.', { path: clone, why }));
    else result.done.push(t('your clone'));
  }
  return result;
}

/**
 * Merges a finished run's work. "by" says whose authorization it was: "owner" (the app) or "manager" (after the
 * owner's explicit yes). A merged pull request of Chiefmate itself is installed at once (checkNow). When the owner's
 * merge fails, the manager hears of it at once and the error says so.
 */
/**
 * Why the manager may not merge this, or null when it may: Chiefmate's own check, never the manager's word (the merge
 * without the owner's key comes as "manager"). A run of level 1 goes on the standing authorization the owner gives the
 * manager for level 1 work (agents/manager.md, "Approval levels"), and a conflict's fix carries the owner's Approve that
 * failed on it (queueFix's "ownerApproved"). Anything else (a run of level 2 or 3 or with no level, a pull request no
 * run made) needs the owner's own words for it, quoted with --owner-said and found whole in their messages of the last
 * day (ownerWordsFound, src/needs.mjs). conversation: the owner's messages, theirs of the last day by default.
 */
export function managerMergeBlock({ run = null, ownerSaid = null } = {}, { conversation } = {}) {
  if (run && (Number(run.level) === 1 || run.ownerApproved)) return null;
  const what = !run ? 'a pull request no run made' : run.level ? `a run of level ${run.level}` : 'a run with no level';
  const said = String(ownerSaid ?? '').trim();
  if (!said) return `The owner's yes is needed to merge ${what}: quote their words for it with --owner-said "<their words, as written>". Nothing was merged.`;
  if (!ownerWordsFound(said, conversation)) return `${notOwnerWords()} Nothing was merged.`;
  return null;
}

export async function mergeRun(id, { by = 'owner', savePending = false, ownerSaid = null } = {}, config = loadConfig()) {
  const run = readRun(String(id ?? ''));
  const settled = await resolveLocal(run, config);
  if (settled) return settled;
  const block = by === 'manager' ? managerMergeBlock({ run, ownerSaid }) : null;
  if (block) throw refusal('owner', block);
  const where = await target(run, config);
  let saved = null;
  try {
    if (where.kind === 'pr') {
      const dir = existsSync(projectDir(run.project)) ? projectDir(run.project) : ROOT;
      const r = await exec('gh', ['pr', 'merge', where.url, '--merge'], dir);
      if (r.code !== 0) {
        throw Object.assign(new Error(t("GitHub didn't merge the pull request: {output}", { output: clip(r.output, 500) })), { conflict: CONFLICT.test(r.output), detail: clip(r.output, 500) });
      }
    } else {
      ({ saved } = await mergeLocal(where, { savePending, config }));
    }
  } catch (error) {
    if (where.kind === 'local') {
      const settled = await resolveLocal(run, config);
      if (settled) return settled;
    }
    // The owner's own changes in the clone (savePendingFirst) are theirs to settle, never a conflict of the branch to fix.
    if (error.pending) error.conflict = false;
    const fixed = await recordFailure(run, where, error, by, config);
    if (fixed.queued) nudgeQueue();
    const fix = fixed.held ? ` ${t('No further repair was queued. Check the previous review and the history of all source branches.')}`
      : fixed.fix ? ` ${t('Chiefmate queued the fix of the conflict: "{title}". Its card shows how it goes.', { title: fixed.fix.title })}`
      : fixed.obsolete ? ` ${t('It needs no fix: the work it replaced was merged already, so it can be closed.')}` : '';
    // The manager knows when its own merge fails: only the owner's is news to it.
    if (by !== 'manager' && reportFailure(run, where, error, config, fixed)) {
      error.message += fix || ` ${error.conflict ? t('The manager was told and queues the fix.') : t('The manager was told and will say what to do.')}`;
    } else error.message += fix;
    throw error;
  }
  run.merged = { at: now(), by: by === 'manager' ? 'manager' : 'owner', how: where.kind, ...(saved?.commit ? { saved } : {}) };
  saveRun(run);
  if (where.kind === 'pr') {
    mergedOnGitHub(run.project);
  }
  const copies = await refreshCopies(run, where, config);
  // The manager knows what it merged itself: only a merge from the app is news to it.
  if (run.merged.by === 'owner') {
    const what = where.kind === 'pr' ? `pull request ${where.url}` : `branch ${where.branch} into ${where.base} in ${where.dir} (nothing sent to GitHub)`;
    reportEvent('merged', `The owner merged run ${run.id} "${run.title}" (project ${run.project}) from the app: ${what}.${saved?.commit ? ` ${savedLine(saved, where.dir)}` : ''}${copies.skipped.length ? ` Not updated after it: ${copies.skipped.join(' ')}` : ''}`, { project: run.project });
  }
  return { run: run.id, ...where, merged: run.merged, saved, savedNote: saved?.commit ? savedLine(saved, where.dir) : '', copies, copiesNote: copies.skipped.join(' ') };
}

/** The line of the merge's answer and report about the changes saved before it. */
export const savedLine = (saved, dir) => t('Before the merge, your changes to {count} tracked {count:file|files} in {path} were saved in the commit {commit} ("{message}"): {files}. Files not tracked were left as they were; nothing was sent anywhere.', {
  count: saved.files.length, path: dir, commit: saved.commit.slice(0, 7), message: SAVE_MESSAGE, files: clip(saved.files.join(', '), 300),
});

/**
 * Discards a finished run's work on the owner's click: its pull request is closed on GitHub (it can be reopened there,
 * and its branch stays); a local branch is left in the owner's clone, unmerged. Then "run.discarded".
 */
export async function discardRun(id, config = loadConfig()) {
  const run = readRun(String(id ?? ''));
  const where = await target(run, config).catch(error => {
    // A local branch outside the owner's clone can still be discarded: nothing is touched.
    if (run && !run.merged && run.status === 'done' && run.delivered) return { kind: 'local', branch: run.branch };
    throw error;
  });
  if (where.kind === 'pr') {
    const dir = existsSync(projectDir(run.project)) ? projectDir(run.project) : ROOT;
    const r = await exec('gh', ['pr', 'close', where.url], dir);
    if (r.code !== 0 && !/already closed/i.test(r.output)) throw new Error(t("GitHub didn't close the pull request: {output}", { output: clip(r.output, 500) }));
  }
  run.discarded = { at: now(), by: 'owner', how: where.kind };
  saveRun(run);
  return { run: run.id, ...where, discarded: run.discarded };
}

/** A pull request's number, from its address. */
export const prNumber = url => /\/pull\/(\d+)/.exec(String(url ?? ''))?.[1] ?? null;

/** What in a run's instruction names the old run (its id, branch, pull request, or "PR #<n>"), or null. */
function namedIn(text, old) {
  const number = prNumber(old.pullRequest);
  return [old.id, old.branch, old.pullRequest].filter(Boolean).find(s => text.includes(s))
    ?? (number && new RegExp(`(PR|pull request) #${number}\\b`, 'i').test(text) ? `#${number}` : null);
}

/**
 * Why the newer run replaces the old one, or throws: both finished, of the same project, the old one's pull request
 * neither merged nor closed, the newer one's still alive, and the newer run either works on the same board item, is the
 * fix of the old one, or its instruction names the old run (its id, branch or pull request), as the fix of a conflict does.
 */
function replacement(old, newer) {
  if (!old || !newer) throw new Error(t('Run not found.'));
  if (old.id === newer.id) throw new Error(t('A run does not replace itself.'));
  if (!old.pullRequest) throw new Error(t('The run {run} has no pull request to close.', { run: old.id }));
  if (old.merged) throw new Error(t('This run was already merged.'));
  if (old.discarded) throw new Error(t('The pull request of {run} was already closed.', { run: old.id }));
  if (newer.project !== old.project) throw new Error(t('{new} is of another project: it does not replace {old}.', { new: newer.id, old: old.id }));
  if (newer.status !== 'done' || !newer.pullRequest || newer.discarded) {
    throw new Error(t('{new} has no pull request still open or merged: nothing replaces {old} yet.', { new: newer.id, old: old.id }));
  }
  if (old.plan && old.plan === newer.plan) return `the same board item, #${old.plan}`;
  const named = newer.fixOf === old.id ? old.id : namedIn(String(newer.instruction ?? ''), old);
  if (named) return `its instruction names ${named}`;
  throw new Error(t('Nothing says {new} replaces {old}: neither the same board item nor its instruction naming the old run.', { new: newer.id, old: old.id }));
}

/** What closing a replaced run's pull request would do, without doing it. */
export function previewClose(id, replacedBy) {
  const old = readRun(String(id ?? ''));
  const newer = readRun(String(replacedBy ?? ''));
  const why = replacement(old, newer);
  return { run: old.id, title: old.title, project: old.project, url: old.pullRequest, replacedBy: newer.id, newUrl: newer.pullRequest, newTitle: newer.title, why };
}

/**
 * Closes a run's pull request on GitHub, with a comment naming the one that replaces it, only when a newer run's pull
 * request does (see replacement). "by" is who asked: "manager" or "owner". The branch stays and the pull request can be
 * reopened there; the run is marked discarded, with who asked and what replaced it, so its card settles.
 */
export async function closeReplaced(id, replacedBy, { by = 'owner' } = {}, config = loadConfig()) {
  const p = previewClose(id, replacedBy);
  const who = by === 'manager' ? 'manager' : 'owner';
  const comment = `Replaced by ${p.newUrl} (Chiefmate run ${p.replacedBy}): ${p.why}. Closed by Chiefmate at the ${who}'s request; the branch stays and this pull request can be reopened.`;
  const dir = existsSync(projectDir(p.project)) ? projectDir(p.project) : ROOT;
  const r = await exec('gh', ['pr', 'close', p.url, '--comment', comment], dir);
  if (r.code !== 0 && !/already closed/i.test(r.output)) throw new Error(t("GitHub didn't close the pull request: {output}", { output: clip(r.output, 500) }));
  const run = readRun(p.run);
  run.discarded = { at: now(), by: who, how: 'pr', replacedBy: p.replacedBy };
  saveRun(run);
  // The manager knows what it closed itself: only the owner's is news to it.
  if (who === 'owner') reportEvent('owner_decided', `The owner closed pull request ${p.url} of run ${p.run} "${p.title}" (project ${p.project}): replaced by ${p.newUrl} (run ${p.replacedBy}).`, { config, project: p.project });
  return { ...p, discarded: run.discarded };
}

// ---------- The manager's discard of a local delivery nobody needs (level 1) ----------

/**
 * Why a newer run replaces an old local delivery by what the records say, null when they say nothing, or throws when the
 * newer run can't replace anything: of the same project, done with its work delivered (a branch, a pull request, or
 * merged) and not discarded, and on the same board item, the fix of the old one, or with an instruction that names it
 * (as replacement, for pull requests).
 */
function recordedReplacement(old, newer) {
  if (!newer) throw new Error(t('Run not found.'));
  if (old.id === newer.id) throw new Error(t('A run does not replace itself.'));
  if (newer.project !== old.project) throw new Error(t('{new} is of another project: it does not replace {old}.', { new: newer.id, old: old.id }));
  if (newer.status !== 'done' || newer.discarded || !(newer.merged || newer.delivered || newer.pullRequest)) {
    throw new Error(`${newer.id} has no work delivered and still alive: nothing replaces ${old.id} yet.`);
  }
  if (old.plan && String(old.plan) === String(newer.plan)) return `replaced by ${newer.id}, on the same board item #${old.plan}`;
  const named = newer.fixOf === old.id ? old.id : namedIn(String(newer.instruction ?? ''), old);
  if (named) return `replaced by ${newer.id}, whose instruction names ${named}`;
  return null;
}

/** Why a newer run replaces an old local delivery by what the records say (recordedReplacement), or throws. */
export function localReplacement(old, newer) {
  const ground = recordedReplacement(old, newer);
  if (!ground) throw new Error(t('Nothing says {new} replaces {old}: neither the same board item nor its instruction naming the old run.', { new: newer.id, old: old.id }));
  return ground;
}

/** The files a local delivery changed from the commit it started from (its branch, else its last commit), or null. */
async function deliveryFiles(run, dir) {
  const branch = run.branch && (await git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${run.branch}`)).code === 0 ? `refs/heads/${run.branch}` : null;
  const tip = branch ?? run.deliveredCommit;
  if (!run.baseCommit || !tip) return null;
  const r = await git(dir, 'diff', '--name-only', run.baseCommit, tip);
  if (r.code !== 0) return null;
  return r.output.split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^(?:warning|hint):/i.test(l));
}

/**
 * Why a newer run replaces an old local delivery by what git shows in the owner's clone: { ground }, or { miss } with
 * what failed. Either the old branch's commits are all in the newer run's branch (carried there, as when two deliveries
 * were joined), or the newer run is a later round of the same mission, already merged, that changed every file the old
 * round did: a routine that redoes its work each time, such as a daily reading that rereads from the start. A round
 * that made something of its own (an article a day) changed a file the next round didn't, and stays the owner's.
 */
async function replacedInGit(old, newer, config) {
  const dir = localDeliveryClone(old, config) ?? old.delivered;
  if (!dir || !old.branch || !existsSync(path.join(dir, '.git'))) return { miss: `its branch is not in a clone on this computer` };
  const has = async branch => !!branch && (await git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`)).code === 0;
  if (!(await has(old.branch))) return { miss: `its branch ${old.branch} is not in ${dir}` };
  if (newer.branch && newer.branch !== old.branch && await has(newer.branch)
    && (await git(dir, 'merge-base', '--is-ancestor', `refs/heads/${old.branch}`, `refs/heads/${newer.branch}`)).code === 0) {
    return { ground: `replaced by ${newer.id}: its commits are all in ${newer.branch}` };
  }
  if (!old.mission || newer.mission !== old.mission) return { miss: 'its commits are not in the newer branch, and the two are not rounds of one mission' };
  if (!(newer.id > old.id)) return { miss: `${newer.id} is not a later round of the mission ${old.mission}` };
  if (!newer.merged) return { miss: `${newer.id}, the later round of the mission ${old.mission}, is not merged yet` };
  const [mine, theirs] = await Promise.all([deliveryFiles(old, dir), deliveryFiles(newer, dir)]);
  if (!mine?.length || !theirs) return { miss: `git could not tell which files the two rounds changed` };
  const missing = mine.filter(f => !theirs.includes(f));
  if (missing.length) return { miss: `the later round of the mission ${old.mission} did not change ${clip(missing.join(', '), 200)}, which this one did: it may hold something of its own` };
  return { ground: `replaced by ${newer.id}, a later round of the mission ${old.mission}, merged, that changed every file this one did (${clip(mine.join(', '), 200)})` };
}

/**
 * The owner's word for setting a delivery aside, as the manager quotes it, or throws: found whole in the owner's
 * messages of the last day (ownerWordsFound, src/needs.mjs), or in their answer on a question about this run (ask-owner
 * --run): the option they chose, or the words they wrote on it. conversation and questions: for the tests.
 */
async function ownerWordFor(run, said, { conversation, questions } = {}) {
  questions ??= (await import('./decisions.mjs')).allQuestions();
  const card = [...questions].reverse().find(q => q.link?.run === run.id && q.status === 'answered' && [q.answer, q.note].some(a => a && wordsIn(a, said)));
  if (card) return `the owner answered "${said}" on question #${card.id}`;
  if (ownerWordsFound(said, conversation)) return `the owner said "${said}"`;
  throw new Error(`${notOwnerWords()} Their answer on a question about ${run.id} (ask-owner --run ${run.id}) counts too. Nothing was discarded.`);
}

/**
 * Sets aside a local delivery (a branch in the owner's clone, never sent to GitHub) that no longer needs the owner: one
 * a newer run replaces (by the records, localReplacement, or by git, replacedInGit), one the owner said to discard (their
 * words quoted with ownerSaid, ownerWordFor), or one of a project hibernated or retired; the owner's own command needs
 * none of these. Within level 1: nothing is deleted, the branch stays where it is, and restoreLocal brings its card
 * back. Anything else (a pull request, work nothing replaces) stays the owner's. { run, title, project, branch, ground,
 * discarded }. conversation and questions: the owner's messages and the questions on record, for the tests.
 */
export async function discardLocal(id, { reason, replacedBy = null, ownerSaid = null, by = 'manager' } = {}, config = loadConfig(), { conversation, questions } = {}) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(`Unknown run: ${id ?? ''}`);
  if (run.merged) throw new Error(t('This run was already merged.'));
  if (run.discarded) throw new Error(`${run.id} was already discarded (${run.discarded.by ?? '?'}, ${formatDateTime(run.discarded.at)}).`);
  if (run.pullRequest) throw new Error(`${run.id} delivered a pull request: close it with close-pr ${run.id} --replaced-by <run>, or ask the owner (close-pr ${run.id} --ask --reason "..").`);
  if (run.status !== 'done' || !(run.delivered || run.branch)) throw new Error(`${run.id} has no delivery waiting (${run.status}).`);
  const why = clip(String(reason ?? '').replace(/\s+/g, ' ').trim(), 200);
  if (!why) throw new Error('Say why, in a sentence the owner reads: --reason "<why>".');
  const said = clip(String(ownerSaid ?? '').replace(/\s+/g, ' ').trim(), 500);
  let ground;
  if (replacedBy) {
    const newer = readRun(String(replacedBy));
    ground = recordedReplacement(run, newer);
    if (!ground) {
      const shown = await replacedInGit(run, newer, config);
      if (!shown.ground) throw new Error(`Nothing says ${newer.id} replaces ${run.id}: not the same board item, no instruction naming it, and ${shown.miss}. Quote the owner's word for it instead (--owner-said), or ask them (ask-owner --run ${run.id}).`);
      ground = shown.ground;
    }
  } else if (said) ground = await ownerWordFor(run, said, { conversation, questions });
  else {
    const state = archivedState(config, run.project);
    if (state) ground = `its project is ${state}`;
    else if (by === 'owner') ground = "the owner's own command";
    else throw new Error(`Nothing lets you discard ${run.id} on your own: name the run that replaces it (--replaced-by <run>: the same board item, its fix, a newer instruction naming it, a branch that carries its commits, or a later round of its mission that redid it), quote the owner's word for it (--owner-said "<their words in the conversation, or their answer on a question about this run>"), or its project must be hibernated or retired. Otherwise ask the owner: ask-owner with --run ${run.id}, then discard it on their answer with --owner-said.`);
  }
  run.discarded = { at: now(), by, how: 'local', reason: why, ground, ...(replacedBy ? { replacedBy: String(replacedBy) } : {}), ...(said && !replacedBy ? { ownerSaid: said } : {}) };
  saveRun(run);
  return { run: run.id, title: run.title, project: run.project, branch: run.branch, ground, discarded: run.discarded };
}

/**
 * Brings back a local delivery set aside (discardLocal, or the owner's discard of a local branch): its card waits for
 * the owner again, and the board item that follows it waits with it. { run, title, project, branch, item }.
 */
export async function restoreLocal(id) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(`Unknown run: ${id ?? ''}`);
  if (!run.discarded) throw new Error(`${run.id} is not discarded.`);
  if (run.discarded.how !== 'local') throw new Error(`${run.id}'s pull request was closed on GitHub: reopen it there.`);
  if (run.discarded.by === 'outside') throw new Error(`${run.id}'s branch was deleted outside Chiefmate: nothing to bring back.`);
  delete run.discarded;
  saveRun(run);
  const { planItems, updateItem } = await import('./planning.mjs');
  const item = planItems().find(i => i.run === run.id && !i.archived && i.status !== 'waiting_owner' && i.status !== 'done');
  if (item) updateItem(item.id, { status: 'waiting_owner' });
  return { run: run.id, title: run.title, project: run.project, branch: run.branch, item: item?.id ?? null };
}

// ---------- A pull request that is no run's: one a live session opened ----------

/** A pull request named by its address or as "owner/name#n": { repo (lowercase), number, url }, or null. */
export function prRef(text) {
  const m = /^(?:https:\/\/github\.com\/)?([\w-]+\/[\w.-]+)(?:#|\/pull\/)(\d+)(?:[/?#].*)?$/i.exec(String(text ?? '').trim());
  return m && { repo: m[1].toLowerCase(), number: Number(m[2]), url: `https://github.com/${m[1]}/pull/${m[2]}` };
}

/** The project whose pull requests the owner merges in this repository. Throws when there is none. */
export function prProject(repo, config) {
  const found = Object.entries(config.projects ?? {}).filter(([, p]) => typeof p?.repository === 'string' && repoOf(p.repository) === repo);
  if (!found.length) throw new Error(`No project of Chiefmate has the repository ${repo}: only a project's pull request is merged from here.`);
  if (found.some(([, p]) => p.merge_by_owner === false)) throw new Error(`Someone else reviews and merges the work of ${repo} ("merge_by_owner": false).`);
  const id = found.find(([, p]) => p.deliver !== 'local')?.[0];
  if (!id) throw new Error(`The project ${found[0][0]} delivers locally: nothing of it is merged on GitHub from here.`);
  return id;
}

export const ghRun = (...args) => exec('gh', args, ROOT, { maxMinutes: 3 });

// Only what is used of the checks and the start of the description, so a long one never cuts the answer short.
const PR_FIELDS = 'title,body,state,isDraft,author,baseRefName,headRefName,headRefOid,isCrossRepository,mergeable,statusCheckRollup,changedFiles,additions,deletions,createdAt';
const PR_CUT = '.body = ((.body // "")[0:1500]) | .statusCheckRollup = [(.statusCheckRollup // [])[] | {status, conclusion, state}]';

/** A pull request as GitHub has it now. Throws ("why": unseen) when gh doesn't show it. */
export async function viewPr(url, gh = ghRun) {
  const r = await gh('pr', 'view', url, '--json', PR_FIELDS, '--jq', PR_CUT);
  // stdout and stderr come together: gh may add an upgrade notice after the answer.
  if (r.code === 0) {
    try {
      return JSON.parse(r.output.slice(r.output.indexOf('{'), r.output.lastIndexOf('}') + 1));
    } catch {
      // not an answer: told below
    }
  }
  throw refusal('unseen', `GitHub did not show ${url}: ${clip(r.output, 300)}`);
}

/** Why a pull request is not merged or shown, in one word for the code ("why") besides the words for the manager. */
const refusal = (why, text, more = {}) => Object.assign(new Error(text), { why, ...more });

/** How a pull request's checks on GitHub stand: { total, failed, pending }. */
function prChecks(rollup) {
  const words = (rollup ?? []).map(c => String(c.conclusion || c.state || c.status || '').toUpperCase());
  const ok = words.filter(w => ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(w)).length;
  const pending = words.filter(w => ['', 'PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'].includes(w)).length;
  return { total: words.length, failed: words.length - ok - pending, pending };
}

/** The account gh is signed in to. Throws ("why": unseen) when gh doesn't say. */
export async function ghLogin(gh = ghRun) {
  const me = await gh('api', 'user', '--jq', '.login');
  const login = me.code === 0 ? me.output.trim().split(/\s+/)[0] : '';
  if (!login) throw refusal('unseen', `GitHub's command line (gh) did not say which account is signed in: ${clip(me.output, 200)}`);
  return login;
}

/**
 * A pull request that is no run's and is the owner's own: opened by the account gh is signed in to, open and ready, from
 * a branch of the same repository (a public repository takes anyone's). A run's goes through its run, with its review.
 * It throws for any other, "why" in one word: run, merged, closed, draft, foreign or unseen. "login": the account, when
 * it was already asked.
 */
export async function ownPr(text, config = loadConfig(), { gh = ghRun, login = null } = {}) {
  const ref = prRef(text);
  if (!ref) throw new Error('Which pull request? Its address, or <account>/<repository>#<number>.');
  const project = prProject(ref.repo, config);
  const run = listRuns().find(r => {
    const of = prRef(r.pullRequest);
    return of?.repo === ref.repo && of.number === ref.number;
  });
  if (run) throw refusal('run', `This pull request is of run ${run.id}: use "merge ${run.id}", which shows its checks and its review.`);
  const pr = await viewPr(ref.url, gh);
  if (pr.state === 'MERGED') throw refusal('merged', `${ref.url} was already merged.`);
  if (pr.state !== 'OPEN') throw refusal('closed', `${ref.url} is closed.`);
  if (pr.isDraft) throw refusal('draft', `${ref.url} is still a draft: whoever opened it marks it ready first.`);
  login ??= await ghLogin(gh);
  const author = String(pr.author?.login ?? '');
  if (pr.isCrossRepository || author.toLowerCase() !== login.toLowerCase()) {
    throw refusal('foreign', `${ref.url} is not the owner's own (opened by ${author || '?'}${pr.isCrossRepository ? ', from another repository' : ''}): the owner merges it on GitHub.`);
  }
  return {
    kind: 'pr', url: ref.url, repo: ref.repo, number: ref.number, project, title: pr.title, branch: pr.headRefName, base: pr.baseRefName, head: String(pr.headRefOid ?? ''),
    files: pr.changedFiles ?? 0, additions: pr.additions ?? 0, deletions: pr.deletions ?? 0, checks: prChecks(pr.statusCheckRollup),
    mergeable: String(pr.mergeable ?? ''), body: String(pr.body ?? ''), created: pr.createdAt ?? null,
  };
}

/** What a merge of such a pull request (ownPr) would do, without doing it; one in conflict throws too ("why": conflict). */
export async function previewPr(text, config = loadConfig(), { gh = ghRun } = {}) {
  const { mergeable, ...p } = await ownPr(text, config, { gh });
  if (mergeable === 'CONFLICTING') {
    throw refusal('conflict', `${p.url} conflicts with ${p.base}: ask the session that opened it to bring ${p.base} in (or queue a task for it), then look at it again.`);
  }
  return p;
}

/** Closes such a pull request on GitHub without merging it, on the owner's click: its branch stays and it can be reopened there. */
export async function closePr(text, config = loadConfig(), { gh = ghRun } = {}) {
  const p = await ownPr(text, config, { gh });
  const r = await gh('pr', 'close', p.url);
  // What counts is GitHub's state, as in a merge.
  const state = await viewPr(p.url, gh).then(pr => pr.state, () => null);
  if (state !== 'CLOSED' && (r.code !== 0 || state)) throw new Error(t("GitHub didn't close the pull request: {output}", { output: clip(r.output, 500) }));
  return p;
}

// Called after each merge on GitHub (src/openprs.mjs reads the pull requests again: the base branch moved).
const mergeListeners = [];
export const onMergedOnGitHub = listener => mergeListeners.push(listener);

/** After a merge on GitHub: Chiefmate's own update, and the pull requests still waiting on the base branch that moved. */
function mergedOnGitHub(project) {
  checkNow().catch(error => console.error('Update check:', error.message));
  checkSoon(project);
  for (const listener of mergeListeners) listener(project);
}

/**
 * Merges a pull request that is no run's (previewPr), with the owner's authorization ("by", as in mergeRun). "head" is
 * the commit it was at when it was shown: with anything sent to it since, nothing is merged, so a yes is only for what
 * was seen.
 */
export async function mergePr(text, { by = 'owner', head = '', ownerSaid = null } = {}, config = loadConfig(), { gh = ghRun, settle = mergedOnGitHub } = {}) {
  const block = by === 'manager' ? managerMergeBlock({ ownerSaid }) : null;
  if (block) throw refusal('owner', block);
  const p = await previewPr(text, config, { gh });
  const shown = String(head ?? '').trim().toLowerCase();
  if (!/^[0-9a-f]{7,64}$/.test(shown)) throw new Error('Look at it first (the same command without --yes): it gives the --head of what was shown, which the merge needs.');
  if (!p.head.startsWith(shown)) throw refusal('moved', `${p.url} changed since it was shown (it is at ${p.head.slice(0, 12)} now): nothing was merged. Look at it again and tell the owner.`, { head: p.head });
  // GitHub itself refuses when the branch moves in between (--match-head-commit).
  const r = await gh('pr', 'merge', p.url, '--merge', '--match-head-commit', p.head);
  // What counts is GitHub's state: gh may only queue the merge, or lose the answer of one that went through.
  const state = await viewPr(p.url, gh).then(pr => pr.state, () => null);
  if (state !== 'MERGED' && (r.code !== 0 || state)) {
    throw r.code !== 0 ? refusal('refused', t("GitHub didn't merge the pull request: {output}", { output: clip(r.output, 500) }), { detail: clip(r.output, 300) })
      : refusal('waiting', `GitHub took the request but has not merged ${p.url} yet (it may wait for required checks). Look at it again in a while.`);
  }
  const who = by === 'manager' ? 'manager' : 'owner';
  settle(p.project);
  const copies = await refreshCopies({ project: p.project, base: p.base }, p, config);
  // The manager knows what it merged itself.
  if (who === 'owner') reportEvent('merged', `The owner merged pull request ${p.url} "${p.title}" (project ${p.project}, no run of Chiefmate's).${copies.skipped.length ? ` Not updated after it: ${copies.skipped.join(' ')}` : ''}`, { config, project: p.project });
  return { ...p, merged: { at: now(), by: who, how: 'pr' }, copies, copiesNote: copies.skipped.join(' ') };
}

// ---------- A delivery that no longer merges: the fix of its conflict ----------

const newestFirst = (a, b) => String(b.created ?? '').localeCompare(String(a.created ?? ''));
const linked = (old, r) => !!old.id && !!old.project && r.id !== old.id && r.project === old.project && r.fixOf === old.id;

// A separate delivery can carry the old work. Text and board numbers are
// never evidence. Only compare distinct branches for the same destination.
function candidate(old, r) {
  if (!old.branch || !r.branch || old.branch === r.branch || r.id === old.id || r.project !== old.project ||
      r.fixOf || r.discarded || r.status !== 'done' || !(Date.parse(r.created) >= Date.parse(old.ended ?? old.created)) ||
      (old.base && r.base && r.base !== old.base)) return false;
  if (old.pullRequest) {
    const from = prRef(old.pullRequest);
    const to = prRef(r.pullRequest);
    return !!from && from.repo === to?.repo && from.number !== to.number;
  }
  return !!old.delivered && !r.pullRequest && r.delivered === old.delivered;
}

/** Shared by the queue and the decision card. Git is checked in the
 * background, never while drawing the app. Explicit links take precedence. */
export function fixFor(old, runs = listRuns()) {
  const direct = runs.filter(r => linked(old, r) && r.status !== 'canceled').sort(newestFirst)[0];
  if (direct) return direct;
  const proof = old.verifiedFix;
  if (!proof?.from || !proof.head || proof.head === proof.from || old.branch !== proof.source ||
      (sourceHead(old) && sourceHead(old) !== proof.from)) return null;
  return runs.find(r => r.id === proof.run && candidate(old, r) && r.branch === proof.branch &&
    (!sourceHead(r) || sourceHead(r) === proof.head)) ?? null;
}

/** Check the actual tips in the merge-check copy or the owner's local
 * delivery clone. A missing branch, object or repository proves nothing.
 * Never add fixOf to manual work: that could carry an owner's approval. */
async function verifiedFix(old, config, { dir, heads } = {}) {
  const runs = listRuns();
  if (runs.some(r => linked(old, r) && r.status !== 'canceled')) return null;
  const candidates = runs.filter(r => candidate(old, r)).sort(newestFirst);
  if (!candidates.length) return null;
  if (old.pullRequest) {
    const repository = config.projects?.[old.project]?.repository;
    if (!repository) return null;
    heads ??= await remoteHeads(repository, ROOT);
    dir ??= await checkCopy(old.project, repository, WORKSPACES);
  } else {
    dir = localDeliveryClone(old, config);
    if (!dir) return null;
    const refs = await git(dir, 'for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads/' + old.branch,
      ...candidates.map(r => 'refs/heads/' + r.branch));
    if (refs.code !== 0) return null;
    heads = branchHeads(refs.output);
  }
  const from = heads.get(old.branch);
  if (!from || (old.deliveredCommit && !old.pullRequest && from !== old.deliveredCommit)) return null;
  for (const r of candidates) {
    const head = heads.get(r.branch);
    if (!head || from === head || (sourceHead(r) && sourceHead(r) !== head)) continue;
    const contains = () => git(dir, '--no-replace-objects', 'merge-base', '--is-ancestor', from, head);
    let result = await contains();
    if (old.pullRequest && result.code !== 0 && result.code !== 1) {
      // A branch published since this bare copy was created can be missing.
      const fetched = await exec('git', ['fetch', '-q', '--no-tags', 'origin',
        'refs/heads/' + old.branch, 'refs/heads/' + r.branch], dir, { maxMinutes: 2 });
      if (fetched.code === 0) result = await contains();
    }
    if (result.code === 0) return { run: r.id, source: old.branch, from, branch: r.branch, head };
  }
  return null;
}

/**
 * Where a fix stands, for the old run's card: queued, running, ready (its work waits), merged, stopped (it failed or was
 * discarded: the manager's to settle), or "manager" (none yet).
 */
export function fixState(fix) {
  if (!fix) return 'manager';
  if (['queued', 'waiting'].includes(fix.status)) return 'queued';
  if (fix.status === 'done') return fix.merged ? 'merged' : fix.discarded ? 'stopped' : 'ready';
  return fix.status === 'failed' ? 'stopped' : 'running';
}

/** Where a fix brings the old branch from: the owner's clone for a local delivery, or null (its origin). */
const fixClone = (old, config) => old.pullRequest ? null : localDeliveryClone(old, config) ?? old.delivered ?? null;

/**
 * The conflicts of the run a fix was queued for, as they are now ({ base, branch, found }, found as in conflictsNow), for
 * the step about to solve them: the base branch moves between the queue and the step. Null when it fixes none.
 */
export async function fixConflicts(run, dir, { base, config = loadConfig(), old = run.fixOf ? readRun(run.fixOf) : null }) {
  if (!run.fixOf || !old?.branch) return null;
  const target = old.base ?? base;
  return { base: target, branch: old.branch, found: await conflictsNow(dir, { base: target, branch: old.branch, clone: fixClone(old, config) }).catch(() => null) };
}

/** What that step is told of them: only the files' names, when they were read, and that no list shows a conflict of meaning. */
export function conflictNote(conflicts, at = now()) {
  if (!conflicts || conflicts.found?.inside) return '';
  const { base, branch, found } = conflicts;
  const list = 'git diff --name-only --diff-filter=U, after the merge';
  if (!found) return `Chiefmate could not work out the files in conflict between ${branch} and ${base} now: Git lists them (${list}).`;
  if (found.clean) return `Checked at ${formatDateTime(at)}: ${branch} merges into ${base} with no file in conflict now. Merge it anyway, then look for conflicts of meaning and run the checks.`;
  const files = found.files.slice(0, 30);
  return `Files in conflict between ${branch} and ${base}, checked at ${formatDateTime(at)} against ${base} as it was then (this list prevails over any other):\n${files.map(f => `- ${f}`).join('\n')}${found.files.length > files.length ? `\n- and ${found.files.length - files.length} more` : ''}\nIf ${base} moved since, the list may be old: Git has the current one (${list}).`;
}

/**
 * The standard instruction of a conflict's fix: bring the old branch in, solve it reading both sides, run the checks. It
 * names no files: the step gets them as they are when it starts (conflictNote).
 */
function fixInstruction(old, { base, clone, managed = false }) {
  const where = old.pullRequest ? `its pull request ${old.pullRequest} (branch ${old.branch})` : `its branch ${old.branch}, delivered to ${clone}`;
  return [
    `Fix the conflict of run ${old.id} "${old.title}": ${where} no longer merges cleanly into ${base}.`,
    managed ? "Chiefmate handles the merge and the commit. Edit only the files, leave Git metadata alone and report any unresolved conflict."
      : `Bring that branch into this run's own: ${old.pullRequest ? `git fetch origin ${old.branch}` : `git fetch "${clone}" ${old.branch}`}, then git merge FETCH_HEAD (never a rebase or a squash: its commits stay as they are).`,
    `Solve each conflict reading both sides: keep what the branch meant to do and what ${base} brought since, and drop neither without saying why in your report.`,
    `Look also for conflicts of meaning, which Git doesn't show: files that merge by themselves but no longer fit what ${base} brought, such as a new route without the owner's key that every route now needs, or a call to something renamed or moved.`,
    "Then run the project's checks and tests, and fix what fails.",
    old.pullRequest ? `This run's work replaces the old one: once it is merged, the old pull request shows as merged by itself, since its commits are in ${base}.`
      : "This run's work replaces the old one: once its branch is merged, the old branch settles by itself.",
  ].join(' ');
}

// Routing can change between queueing and execution, including on resume.
export function codexFixPart(run, config) {
  const old = readRun(run.fixOf);
  return old && fixInstruction(old, { base: run.base, clone: fixClone(old, config), managed: true });
}

/**
 * Queues the fix of a run's conflict with its base branch, unless it has one (fixFor): a task with the manager's review,
 * at the run's level and for its board item, with the model and effort of the settings' "conflict_fix" (conflictLevels).
 * "approved" ({ at }: the owner's Approve that failed on the conflict) goes with it ("ownerApproved"), so the manager
 * merges it after its review; Chiefmate's own fix already there and not ended gets it too, never a manual delivery that Git found to carry the work.
 * Returns { fix, queued }, with "dropped" when a value of "conflict_fix" was left out, or { fix: null, queued: false,
 * obsolete: { run, url } } for a fix whose own old run was merged since.
 */
export function queueFix(old, { base, approved = null, config = loadConfig(), runs = listRuns(), heads } = {}) {
  // The fix of a fix whose own old run was merged since (its conflict solved another way, the owner's merge outside
  // Chiefmate): what it replaced is in, so it has nothing left to bring and gets no fix of its own, only the word that it
  // can be closed ("obsolete", in fixNews and in the app's error).
  const replaced = old.fixOf ? runs.find(r => r.id === old.fixOf) ?? readRun(old.fixOf) : null;
  if (replaced?.merged && replaced.project === old.project) return { fix: null, queued: false, obsolete: { run: replaced.id, url: replaced.pullRequest ?? null } };
  const existing = fixFor(old, runs);
  // Keep an already queued run visible, but never give it a new approval on an unverified repair.
  if (!canRepairAgain(old, heads)) return { fix: existing, queued: false, held: true };
  const mark = approved ? { run: old.id, at: approved.at } : null;
  if (existing) {
    const open = existing.fixOf === old.id && !existing.merged && !existing.discarded && !['failed', 'canceled'].includes(existing.status);
    return { fix: mark && open && !existing.ownerApproved ? setRunFields(existing.id, { ownerApproved: mark }) : existing, queued: false };
  }
  const crew = projectCrew(config, old.project);
  const agent = crew.generalist ? 'generalist' : Object.keys(crew).find(a => a !== 'manager' && a !== LEAD);
  const number = prNumber(old.pullRequest);
  const what = number ? `PR #${number}` : t('branch {branch}', { branch: old.branch ?? '-' });
  const { model, effort, dropped } = conflictLevels(config);
  if (dropped.length) console.error(`Merge: conflict_fix: ${dropped.join(' ')}`);
  const fix = createRun({
    kind: 'task', projectId: old.project, agent, review: true, origin: 'conflict', plan: old.plan ?? null, level: old.level ?? null,
    instruction: fixInstruction(old, { base: base ?? baseOf(old, config), clone: fixClone(old, config) }),
    title: t('{project}: {what} ({title}) without conflict', { project: config.projects?.[old.project]?.name ?? old.project, what, title: clip(old.title, 28) }),
    summary: t('Brings {what} up to date with {base} and solves its conflict, so it can be merged; this work replaces it.', { what, base: base ?? baseOf(old, config) }),
    fixOf: old.id, fixHead: sourceHead(old), ownerApproved: mark, model, effort,
  }, config);
  return { fix, queued: true, ...(dropped.length ? { dropped } : {}) };
}

// The checks: a bare copy of each project's repository of their own (commits and trees; the files a merge needs come
// when it needs them), never the crew's working copy, which a run may be using.
const CHECK_EVERY = 5 * 60_000;
const WAITING_FOR = 30 * 24 * 3600_000; // as long as a delivery can wait (src/attention.mjs)
let checking = null;
let checkAgain = false;

async function checkCopy(id, repository, workspaces) {
  const dir = path.join(workspaces, '.merge-check', id);
  if (existsSync(path.join(dir, 'HEAD'))) return dir;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.dirname(dir), { recursive: true });
  const r = await exec('git', ['clone', '--bare', '--no-tags', '--filter=blob:none', '-c', 'core.longpaths=true', repository, dir], path.dirname(dir), { maxMinutes: 10 });
  if (r.code !== 0) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`git clone: ${clip(r.output, 300)}`);
  }
  return dir;
}

/** The branches of a repository and their commits, read on its origin without fetching anything. */
async function remoteHeads(repository, cwd) {
  const r = await exec('git', ['ls-remote', '--heads', repository], cwd, { maxMinutes: 2 });
  if (r.code !== 0) throw new Error(`git ls-remote: ${clip(r.output, 300)}`);
  return branchHeads(r.output);
}

function branchHeads(output) {
  return new Map(output.split(/\r?\n/).map(l => /^([0-9a-f]{40}|[0-9a-f]{64})\s+refs\/heads\/(.+)$/.exec(l.trim())).filter(Boolean).map(m => [m[2], m[1]]));
}

/**
 * Recheck waiting pull requests when their branch, base or verified repair moved,
 * or a known conflict has no repair on record. A conflict is marked ("run.conflict", with its files) and gets its fix
 * (queueFix, once, told to the manager as "conflict" news); one that merges again loses the mark. Only "project"'s
 * when given. Never throws: returns what it found, [{ run, clean, files, fix, queued }].
 */
export async function checkDeliveries({ config = loadConfig(), project = null, workspaces = WORKSPACES } = {}) {
  const found = [];
  const all = listRuns();
  const waiting = all.filter(r => r.status === 'done' && r.pullRequest && r.branch && !r.merged && !r.discarded
    && (!project || r.project === project) && config.projects?.[r.project]?.repository && config.projects[r.project].merge_by_owner !== false
    && Date.now() - Date.parse(r.ended ?? r.created ?? 0) < WAITING_FOR);
  for (const [id, runs] of Map.groupBy(waiting, r => r.project)) {
    try {
      const repository = config.projects[id].repository;
      const heads = await remoteHeads(repository, existsSync(workspaces) ? workspaces : ROOT);
      let dir = null;
      for (const r of runs) {
        const base = baseOf(r, config);
        const tips = { base: heads.get(base), head: heads.get(r.branch) };
        if (!tips.base || !tips.head) continue;
        if (r.mergeCheck?.base === tips.base && r.mergeCheck?.head === tips.head) {
          const failedSince = r.mergeFailed?.conflict && String(r.mergeFailed.at) >= String(r.mergeCheck.at);
          if (!r.conflict && !failedSince) continue;
          // Recover a conflict skipped by the old text match, or a manual
          // repair whose branch moved. Respect a deliberate cancellation.
          if (all.some(x => linked(r, x)) || !canRepairAgain(r, heads)) continue;
          if (r.verifiedFix && heads.get(r.verifiedFix.branch) === r.verifiedFix.head && fixFor(r, all)) continue;
          if (r.fixOf && all.some(x => x.id === r.fixOf && x.project === r.project && x.merged)) continue;
        }
        dir ??= await checkCopy(id, repository, workspaces);
        const fetched = await exec('git', ['fetch', '-q', '--no-tags', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`, `+refs/heads/${r.branch}:refs/remotes/origin/${r.branch}`], dir, { maxMinutes: 5 });
        if (fetched.code !== 0) throw new Error(`git fetch: ${clip(fetched.output, 300)}`);
        const result = await mergesCleanly(dir, tips.base, tips.head);
        const proof = result && !result.clean ? await verifiedFix(r, config, { dir, heads }).catch(() => null) : null;
        const fresh = result && readRun(r.id);
        if (!fresh || fresh.merged || fresh.discarded) continue;
        // Already told: a conflict found before, or an Approve that failed on one (merge_failed), not found clean since.
        const failed = fresh.mergeFailed?.conflict && !(fresh.mergeCheck?.clean && String(fresh.mergeCheck.at) > String(fresh.mergeFailed.at));
        const known = !!fresh.conflict || !!failed;
        fresh.mergeCheck = { at: now(), base: tips.base, head: tips.head, clean: result.clean };
        if (proof) fresh.verifiedFix = proof;
        else delete fresh.verifiedFix;
        if (result.clean) delete fresh.conflict;
        else fresh.conflict = { at: fresh.conflict?.at ?? now(), base, files: result.files.slice(0, 50) };
        saveRun(fresh);
        let fixed = {};
        if (!result.clean) {
          try {
            fixed = queueFix(fresh, { base, config, heads });
          } catch (error) {
            console.error(`Merge check: the fix of ${fresh.id}:`, error.message);
            fixed = { fix: null, error: error.message };
          }
        }
        if (fixed.queued) nudgeQueue();
        if (!result.clean && (!known || fixed.queued)) {
          const files = result.files.length ? ` (files in conflict: ${clip(result.files.join(', '), 300)})` : '';
          reportEvent('conflict', `Pull request ${fresh.pullRequest} of run ${fresh.id} "${fresh.title}" (project ${id}, level ${fresh.level ?? '?'}) no longer merges cleanly into ${base}${files}, after ${base} moved. Its card in "${t('Needs you')}" shows it in conflict, with no Approve.${fixNews(fixed, true)}`, { config, project: fresh.project });
        }
        found.push({ run: fresh.id, clean: result.clean, files: result.files, fix: fixed.fix?.id ?? null, queued: !!fixed.queued });
      }
    } catch (error) {
      console.error(`Merge check (${id}):`, error.message);
    }
  }
  return found;
}

/** checkDeliveries in the background, one at a time (once more after the one going on, when asked meanwhile). */
export function checkSoon(project = null) {
  if (process.env.CHIEFMATE_SMOKE) return null;
  if (checking) {
    checkAgain = true;
    return checking;
  }
  checking = checkDeliveries({ project })
    .catch(error => console.error('Merge check:', error.message))
    .finally(() => {
      checking = null;
      if (checkAgain) {
        checkAgain = false;
        checkSoon();
      }
    });
  return checking;
}

/** The server's checks: soon after it starts, then every CHECK_EVERY (a merge seen on GitHub shows there). */
export function startMergeChecks() {
  if (process.env.CHIEFMATE_SMOKE) return;
  setTimeout(() => checkSoon(), 60_000).unref?.();
  setInterval(() => checkSoon(), CHECK_EVERY).unref?.();
}
