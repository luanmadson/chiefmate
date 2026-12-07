// A local delivery turned into a pull request ("deliver": "local" in a project whose repository is on GitHub), only with
// the owner's OK for that delivery. The owner's click on its card ("Send and open the pull request", src/decisions.mjs)
// records the OK (recordDecision: who, when, from where), bound to the run, the branch's tip commit and the exact title
// and text; Chiefmate then pushes exactly that commit to the branch on the project's repository (a plain push: never
// forced, never the base or main branch) and opens the pull request with "gh pr create" (an open one for the branch is
// taken instead of a second). The manager's "cli.mjs open-pr <run>" only uses an OK already recorded and still matching
// (after a push or gh that failed), never one of its own; it is used up once the pull request exists. Nothing here
// merges: the pull request is then followed like any other (src/attention.mjs), and someone else's review
// ("merge_by_owner": false) stays theirs. The text is the delivery's summary and its final review's report, without the
// "Done by Chiefmate" footer of src/runs.mjs; with no trace on (noTrace, src/workspace.mjs), the branch's name, its
// commits, the title and the text are checked for traces of Chiefmate first, and nothing goes while one is left.
// In the smoke test and the tests, GitHub's command line is a stand-in (CHIEFMATE_GH, a .mjs run with this Node.js).
import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { outcomeMarkdown } from './digest.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { finalStep } from './leads.mjs';
import { reportEvent } from './news.mjs';
import { repoOf } from './pushes.mjs';
import { readDecisionLog, readRun, recordDecision, runDir, saveRun } from './store.mjs';
import { clip, now } from './util.mjs';
import { baseBranch, namesChiefmate, noTrace, projectDir, run as exec, traces } from './workspace.mjs';

/** GitHub's command line in a folder; in the smoke test and the tests, its stand-in. { code, output }. */
export function ghIn(args, dir) {
  const stand = process.env.CHIEFMATE_SMOKE && process.env.CHIEFMATE_GH;
  return stand ? exec(process.execPath, [stand, ...args], dir, { maxMinutes: 1 }) : exec('gh', args, dir, { maxMinutes: 3 });
}

/** The project's repository as "owner/name" when it is on GitHub, else null (a local folder, none). */
export function githubRepo(project) {
  const repo = typeof project?.repository === 'string' ? repoOf(project.repository) : '';
  return /^[\w-]+\/[\w.-]+$/.test(repo) ? repo : null;
}

const mainOf = project => (project?.main_branch && project.main_branch !== 'current' ? project.main_branch : null);
const protectedBranch = (branch, base, project) => [base, mainOf(project), 'main', 'master'].filter(Boolean).includes(branch);
const digestOf = (title, body) => createHash('sha256').update(`${title}\0${body}`).digest('hex');
const pullUrl = text => /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.exec(String(text ?? ''))?.[0] ?? null;

/**
 * The pull request's title and text, in the project's language: the delivery's title (its final summary's, else the
 * run's) and its summary followed by the final review's report, as the text of a delivery by pull request has them,
 * without its "Done by Chiefmate" footer (the steps, the crew's names and the run's id).
 */
export function sendText(run, config) {
  const lang = config?.projects?.[run.project]?.language || config?.language || 'en';
  const title = String(run.prOutcome?.title || run.title || '').trim();
  const summary = run.prOutcome ? outcomeMarkdown(run.prOutcome, run.prOutcome.lang ?? lang) : '';
  const report = String((finalStep(run) ?? run.review)?.report ?? '').trim();
  const body = [summary, summary && report ? `### ${t('Full report', {}, lang)}` : '', report].filter(Boolean).join('\n\n') || String(run.summary || title);
  return { title, body };
}

/**
 * What a delivery's card offers to send, at a glance: { repo, branch, base, title, failed (the last try that failed:
 * { at, by, why }), granted (when the owner's OK still waiting was given) }, or null when it can't become a pull
 * request (src/decisions.mjs). Reads no git: the click checks the rest (prepare).
 */
export function sendOffer(run, config) {
  const project = config?.projects?.[run?.project];
  if (!project || project.deliver !== 'local' || !run.branch) return null;
  const repo = githubRepo(project);
  if (!repo || run.status !== 'done' || !run.delivered || run.merged || run.discarded || run.pullRequest) return null;
  const base = run.base ?? mainOf(project);
  if (protectedBranch(run.branch, base, project)) return null;
  const ok = run.prGrant && !run.prGrant.used ? run.prGrant : null;
  return { repo, branch: run.branch, base: base ?? '?', title: sendText(run, config).title, failed: run.prSendFailed ?? null, granted: ok?.at ?? null };
}

const git = (dir, ...args) => exec('git', args, dir, { maxMinutes: 1 });

/** Where the run's branch is now: the owner's clone it was delivered to, else the working copy. */
async function branchHome(run) {
  for (const dir of [...new Set([run.delivered, projectDir(run.project)].filter(Boolean).map(d => path.resolve(d)))]) {
    if (!existsSync(path.join(dir, '.git'))) continue;
    const tip = await git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${run.branch}^{commit}`);
    if (tip.code === 0 && /^[0-9a-f]{40,64}$/.test(tip.output.trim())) return { dir, tip: tip.output.trim() };
  }
  return null;
}

/**
 * Everything checked before anything goes: the project delivers locally and its repository is on GitHub; the run is a
 * finished delivery, neither merged, discarded nor with a pull request; its branch is neither the base nor the main
 * branch, and is still in the owner's clone or the working copy, whose origin is the project's repository; with no
 * trace on, nothing in the branch's name, its commits, the title or the text names Chiefmate. Returns what goes:
 * { repo, base, branch, dir, tip, title, body, digest }; throws, with nothing sent, when anything is off.
 */
export async function prepare(run, config) {
  if (!run) throw new Error(t('Run not found.'));
  const project = config?.projects?.[run.project];
  if (!project) throw new Error(t('The project {project} is not in the settings: nothing was sent.', { project: run.project }));
  if (project.deliver !== 'local') throw new Error(t('{project} delivers as pull requests: they open by themselves, not from here.', { project: project.name ?? run.project }));
  const repo = githubRepo(project);
  if (!repo) throw new Error(t('{project} has no repository on GitHub ("owner/name" or a github.com address): there is nowhere to open a pull request.', { project: project.name ?? run.project }));
  if (run.pullRequest) throw new Error(t('This delivery already has its pull request: {url}', { url: run.pullRequest }));
  if (run.merged) throw new Error(t('This run was already merged.'));
  if (run.discarded) throw new Error(t('This delivery was discarded: nothing was sent.'));
  if (run.status !== 'done' || !run.delivered || !run.branch) throw new Error(t('Only a finished delivery can be sent: nothing was sent.'));
  const base = run.base ?? await baseBranch(project);
  const branch = run.branch;
  if (protectedBranch(branch, base, project)) throw new Error(t('The branch {branch} is the base or the main branch: it is never sent from here.', { branch }));
  const strict = noTrace(project);
  if (strict && namesChiefmate(branch)) throw new Error(t('Not sent: the name of the branch {branch} names Chiefmate.', { branch }));
  const home = await branchHome(run);
  if (!home) throw new Error(t('The branch {branch} is no longer in your clone nor in the working copy: nothing was sent.', { branch }));
  const origin = await git(home.dir, 'config', '--get', 'remote.origin.url');
  if (origin.code !== 0 || repoOf(origin.output.trim()) !== repo) {
    throw new Error(t('The origin of {path} is not the repository {repo}: nothing was sent.', { path: home.dir, repo }));
  }
  const { title, body } = sendText(run, config);
  if (!title) throw new Error(t('The delivery has no title: nothing was sent.'));
  if (strict) {
    const left = [...(namesChiefmate(title) ? [t('the title')] : []), ...(namesChiefmate(body) ? [t('the text')] : [])];
    try {
      left.push(...await traces(home.dir, base, branch));
    } catch (error) {
      throw new Error(t("Couldn't check the branch for traces of Chiefmate: {error}. Nothing was sent.", { error: clip(error.message, 300) }));
    }
    if (left.length) throw new Error(t('Not sent: the delivery still names Chiefmate ({list}).', { list: clip(left.join('; '), 300) }));
  }
  return { repo, base, branch, dir: home.dir, tip: home.tip, title, body, digest: digestOf(title, body) };
}

/** An open pull request of the branch on the repository, or null. */
async function openFor(p, gh) {
  const r = await gh(['pr', 'list', '--repo', p.repo, '--head', p.branch, '--state', 'open', '--json', 'url', '--jq', '.[0].url // ""'], p.dir);
  return r.code === 0 ? pullUrl(r.output) : null;
}

/**
 * Pushes exactly the commit agreed to the branch on the repository (a plain push: a branch that moved on there is
 * refused, never forced), then opens the pull request, or takes the one open for the branch. { url, reused }.
 */
async function pushAndOpen(id, p, gh) {
  const pushed = await exec('git', ['push', 'origin', `${p.tip}:refs/heads/${p.branch}`], p.dir, { maxMinutes: 3 });
  if (pushed.code !== 0) throw new Error(t('The push of {branch} to {repo} was refused (never forced; no pull request was opened): {output}', { branch: p.branch, repo: p.repo, output: clip(pushed.output.trim(), 400) }));
  const open = await openFor(p, gh);
  if (open) return { url: open, reused: true };
  const file = path.join(runDir(id), 'pull-request-sent.md');
  writeFileSync(file, p.body);
  const r = await gh(['pr', 'create', '--repo', p.repo, '--base', p.base, '--head', p.branch, '--title', p.title, '--body-file', file], p.dir);
  const url = r.code === 0 ? pullUrl(r.output) : null;
  if (url) return { url, reused: false };
  // Opened meanwhile (another click, a try that timed out after GitHub took it): taken, never a second one.
  const again = await openFor(p, gh);
  if (again) return { url: again, reused: true };
  throw new Error(t("Couldn't open the pull request: {output}", { output: clip(r.output, 500) }));
}

const about = run => `run ${run.id} "${run.title}" (project ${run.project})`;

/** Sends with an OK on record: the run's pull request saved and the OK used up, or the failure kept on the run. */
async function attempt(run, p, { by, gh, config }) {
  const third = config?.projects?.[run.project]?.merge_by_owner === false;
  try {
    const { url, reused } = await pushAndOpen(run.id, p, gh);
    const fresh = readRun(run.id);
    fresh.pullRequest = url;
    fresh.prGrant = { ...fresh.prGrant, used: now() };
    delete fresh.prSendFailed;
    fresh.result = reused
      ? t('Sent to {repo}: the branch {branch} went with the pull request already open for it, {url}.', { repo: p.repo, branch: p.branch, url })
      : t('Sent to {repo}: pull request {url} opened from {branch} into {base}.', { repo: p.repo, branch: p.branch, base: p.base, url });
    saveRun(fresh);
    const who = by === 'owner' ? "on the owner's click in the app" : "by your open-pr, with the owner's OK recorded";
    const next = third ? "Someone else reviews and merges it (merge_by_owner false): nothing for the owner to approve, don't ask them to."
      : "It now waits for the owner's approval like any pull request.";
    // the owner's own click, or the manager's command: nothing new for the owner, so it is the manager's quiet news
    reportEvent('pr_ready', `The local delivery of ${about(run)} was sent ${who}: branch ${p.branch} pushed to ${p.repo} (never forced) and pull request ${url} ${reused ? 'already open, taken' : 'opened'} into ${p.base}. ${next}`, { config, routine: true });
    return { done: 'pr_opened', url, reused };
  } catch (error) {
    const fresh = readRun(run.id);
    fresh.prSendFailed = { at: now(), by, why: clip(error.message, 300) };
    saveRun(fresh);
    if (by === 'owner') {
      reportEvent('owner_decided', `The owner gave the OK to send the local delivery of ${about(run)} as a pull request on ${p.repo}, but it failed: ${clip(error.message, 400)} The OK stays recorded for commit ${p.tip.slice(0, 7)} and that title and text: once the cause is fixed (network, gh sign-in), run node src/cli.mjs open-pr ${run.id}. Never force a push.`, { urgent: true, config });
    }
    return { done: 'send_failed', why: error.message };
  }
}

/**
 * The owner's click on the card: checks everything (prepare; a refusal records nothing), records the owner's OK bound
 * to the run, the branch's tip and the title and text, then sends. { done: 'pr_opened', url, reused } or
 * { done: 'send_failed', why } (the OK stays for the manager's open-pr). Only src/decisions.mjs calls it, from the
 * owner's own decision route.
 */
export async function sendByOwner(id, { via = 'app', gh = ghIn, config } = {}) {
  const run = readRun(String(id ?? ''));
  const p = await prepare(run, config);
  const name = config.projects?.[run.project]?.name ?? run.project;
  const entry = recordDecision({
    kind: 'send', ref: run.id, label: t('Branch {branch} of {project}', { branch: p.branch, project: name }), title: p.title,
    from: 'pending', to: 'allowed', by: 'owner', via, answer: `${p.repo}: ${p.branch} -> ${p.base} (${p.tip.slice(0, 7)})`,
  });
  const fresh = readRun(run.id);
  fresh.prGrant = { at: entry.at, by: 'owner', via, decision: entry.id, repo: p.repo, branch: p.branch, base: p.base, tip: p.tip, digest: p.digest, used: null };
  delete fresh.prSendFailed;
  saveRun(fresh);
  return attempt(fresh, p, { by: 'owner', gh, config });
}

/**
 * The manager's open-pr: only with the owner's OK on record for this run, given on its card and not used yet, and
 * only while the branch's tip, the title and the text are still what the owner agreed to. Throws, with nothing sent,
 * otherwise. Same answers as sendByOwner.
 */
export async function sendWithOk(id, { gh = ghIn, config } = {}) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(t('Run not found.'));
  const ok = run.prGrant;
  const logged = ok && readDecisionLog().some(e => e.id === ok.decision && e.kind === 'send' && e.ref === run.id && e.by === 'owner' && e.to === 'allowed');
  if (!ok || ok.by !== 'owner' || ok.used || !logged) {
    throw new Error(`No OK of the owner's is waiting for run ${run.id}: nothing was sent. Only the owner's own click on its card in Needs you ("${t('Send and open the pull request')}") records it; point the owner there.`);
  }
  const p = await prepare(run, config);
  if (p.tip !== ok.tip) {
    throw new Error(`The branch ${p.branch} changed since the owner's OK of ${formatDateTime(ok.at)} (${ok.tip.slice(0, 7)} then, ${p.tip.slice(0, 7)} now): nothing was sent. The owner gives a new OK on the card.`);
  }
  if (p.digest !== ok.digest || p.repo !== ok.repo || p.base !== ok.base || p.branch !== ok.branch) {
    throw new Error(`The title, the text or the target changed since the owner's OK of ${formatDateTime(ok.at)}: nothing was sent. The owner gives a new OK on the card.`);
  }
  return attempt(run, p, { by: 'manager', gh, config });
}
