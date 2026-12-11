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
// The manager may also send on the owner's own words ("open-pr ... --owner-said", sendOnWords, through the server):
// a run's delivery, or a branch already on GitHub that is no run's ("--branch --repo", never pushed from here), with a title and a text the
// manager wrote; "--dry-run" checks everything and only shows what would go.
// The send preview: the manager's dry run of a run's delivery (no one else's) stays on the run ("prPreview") as what its
// card shows the owner, for an hour (PREVIEW_MS), for one send, and only while the branch's tip is the one it showed.
// The owner's click sends exactly that title and text for that commit; in a project whose work someone else reviews
// ("merge_by_owner": false) nothing goes without it, so the review's report never reaches the reviewer. With no
// preview ready, the card asks the manager for one (askPreview, "prAsked").
// In the smoke test and the tests, GitHub's command line is a stand-in (CHIEFMATE_GH, a .mjs run with this Node.js).
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { outcomeMarkdown } from './digest.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { finalStep } from './leads.mjs';
import { notOwnerWords, ownerWordsFound } from './needs.mjs';
import { prAsk } from './messagebox.mjs';
import { reportEvent } from './news.mjs';
import { githubRepo, repoOf } from './pushes.mjs';
import { readDecisionLog, readRun, readState, recordDecision, runDir, saveRun, saveState } from './store.mjs';
import { clip, now } from './util.mjs';
import { baseBranch, namesChiefmate, noTrace, projectDir, run as exec, traces } from './workspace.mjs';

/** GitHub's command line in a folder; in the smoke test and the tests, its stand-in. { code, output }. */
export function ghIn(args, dir) {
  const stand = process.env.CHIEFMATE_SMOKE && process.env.CHIEFMATE_GH;
  return stand ? exec(process.execPath, [stand, ...args], dir, { maxMinutes: 1 }) : exec('gh', args, dir, { maxMinutes: 3 });
}

/**
 * A read of GitHub's API ("gh api <route>", GET only), its whole answer parsed: { code, data, error }. ghIn keeps only
 * the end of a long output, too little for a comparison of two branches.
 */
export function ghApi(route, dir = os.tmpdir()) {
  const stand = process.env.CHIEFMATE_SMOKE && process.env.CHIEFMATE_GH;
  const args = ['api', '--method', 'GET', route];
  return new Promise(resolve => {
    execFile(stand ? process.execPath : 'gh', stand ? [stand, ...args] : args, { cwd: dir, windowsHide: true, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180_000 }, (error, stdout, stderr) => {
      if (error) return resolve({ code: typeof error.code === 'number' ? error.code : -1, data: null, error: clip(`${stderr || stdout || error.message}`.trim(), 400) });
      try {
        resolve({ code: 0, data: JSON.parse(stdout), error: null });
      } catch {
        resolve({ code: -1, data: null, error: clip(`unreadable answer: ${stdout}`, 400) });
      }
    });
  });
}

const mainOf = project => (project?.main_branch && project.main_branch !== 'current' ? project.main_branch : null);
const protectedBranch = (branch, base, project) => [base, mainOf(project), 'main', 'master'].filter(Boolean).includes(branch);
const digestOf = (title, body) => createHash('sha256').update(`${title}\0${body}`).digest('hex');

/** How long the manager's preview of a send stays good on its card: one hour, for one send. */
export const PREVIEW_MS = 3600_000;

/**
 * The preview a delivery's card shows (the manager's dry run of its send, "prPreview" on the run): { title, body, tip,
 * base, repo, branch, at, until, by, state }, state "ready", "used" (it went with an OK: one send only), "changed" (the
 * branch's tip moved after it, as the owner's click found; "now", the new tip) or "expired" (past "until"); null with none.
 */
export function previewOf(run, at = Date.now()) {
  const p = run?.prPreview;
  if (!p?.title || typeof p.body !== 'string' || !p.tip) return null;
  const state = p.used ? 'used' : p.changed ? 'changed' : !(at < Date.parse(p.until)) ? 'expired' : 'ready';
  return {
    title: p.title, body: p.body, tip: p.tip, base: p.base, repo: p.repo, branch: p.branch, at: p.at, until: p.until, by: p.by ?? 'manager', state,
    ...(p.changed ? { now: p.changed.tip } : {}),
  };
}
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
 * { at, by, why }), granted (when the owner's OK still waiting was given), preview (previewOf), asked (when the owner
 * asked the manager for it), needsPreview (someone else's repository: nothing goes without the manager's preview) },
 * or null when it can't become a pull request (src/decisions.mjs). Reads no git: the click checks the rest (prepare).
 */
export function sendOffer(run, config) {
  const project = config?.projects?.[run?.project];
  if (!project || project.deliver !== 'local' || !run.branch) return null;
  const repo = githubRepo(project);
  if (!repo || run.status !== 'done' || !run.delivered || run.merged || run.discarded || run.pullRequest) return null;
  const base = run.base ?? mainOf(project);
  if (protectedBranch(run.branch, base, project)) return null;
  const ok = run.prGrant && !run.prGrant.used ? run.prGrant : null;
  return {
    repo, branch: run.branch, base: base ?? '?', title: sendText(run, config).title, failed: run.prSendFailed ?? null, granted: ok?.at ?? null,
    preview: previewOf(run), asked: run.prAsked?.at ?? null, needsPreview: project.merge_by_owner === false,
  };
}

const git = (dir, ...args) => exec('git', args, dir, { maxMinutes: 1 });

/** Where the run's branch is now: the owner's clone it was delivered to, else the working copy. { dir, tip } or null. */
export async function branchHome(run) {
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
 * given: the manager's own title, text or base (sendOnWords), in place of the delivery's.
 */
export async function prepare(run, config, given = {}) {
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
  const base = given.base ?? run.base ?? await baseBranch(project);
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
  const own = sendText(run, config);
  const title = given.title ?? own.title;
  const body = given.body ?? own.body;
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
  return openOrTake(p, gh, path.join(runDir(id), 'pull-request-sent.md'));
}

/** Opens the pull request of a branch already on the repository (its text kept in "file"), or takes the one open. */
async function openOrTake(p, gh, file) {
  const open = await openFor(p, gh);
  if (open) return { url: open, reused: true };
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
async function attempt(run, p, { by, gh, config, words = false }) {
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
    const who = by === 'owner' ? "on the owner's click in the app" : words ? "by your open-pr, on the owner's words in your conversation" : "by your open-pr, with the owner's OK recorded";
    const next = third ? "Someone else reviews and merges it (merge_by_owner false): nothing for the owner to approve, don't ask them to."
      : "It now waits for the owner's approval like any pull request.";
    // the owner's own click, or the manager's command: nothing new for the owner, so it is the manager's quiet news,
    // unless someone outside is told of each new pull request (a message box's tell_on_pr): that goes at once
    const ask = reused ? '' : prAsk(config, run.project);
    reportEvent('pr_ready', `The local delivery of ${about(run)} was sent ${who}: branch ${p.branch} pushed to ${p.repo} (never forced) and pull request ${url} ${reused ? 'already open, taken' : 'opened'} into ${p.base}. ${next}${ask}`, { config, routine: !ask, project: run.project });
    return { done: 'pr_opened', url, reused };
  } catch (error) {
    const fresh = readRun(run.id);
    fresh.prSendFailed = { at: now(), by, why: clip(error.message, 300) };
    // The owner's words were for that one send: no OK is left waiting (the card offers the owner's click again).
    if (words) delete fresh.prGrant;
    saveRun(fresh);
    if (by === 'owner') {
      reportEvent('owner_decided', `The owner gave the OK to send the local delivery of ${about(run)} as a pull request on ${p.repo}, but it failed: ${clip(error.message, 400)} The OK stays recorded for commit ${p.tip.slice(0, 7)} and that title and text: once the cause is fixed (network, gh sign-in), run node src/cli.mjs open-pr ${run.id}. Never force a push.`, { urgent: true, config, project: run.project });
    }
    return { done: 'send_failed', why: error.message };
  }
}

/**
 * The owner's click on the card: checks everything (prepare; a refusal records nothing), records the owner's OK bound
 * to the run, the branch's tip and the title and text, then sends. With the manager's preview (previewOf), what goes is
 * its title, text and base, for the commit it showed, while it is good: "shown" is the preview the card showed (its
 * "at", or "none"), and a click on another is refused. Someone else's repository takes nothing else. Returns
 * { done: 'pr_opened', url, reused } or { done: 'send_failed', why } (the OK stays for the manager's open-pr). Only
 * src/decisions.mjs calls it, from the owner's own decision route.
 */
export async function sendByOwner(id, { via = 'app', gh = ghIn, config, shown = null } = {}) {
  const run = readRun(String(id ?? ''));
  const pv = previewOf(run);
  const p = await prepare(run, config, pv ? { title: pv.title, body: pv.body, base: pv.base } : {});
  if (!pv && config.projects?.[run.project]?.merge_by_owner === false) {
    throw new Error(t("Someone else reviews this project's work: its pull request goes only with the title and the text the manager writes for the reviewer. Ask the manager for them on its card. Nothing was sent."));
  }
  // What the card showed: its preview ("at"), or "none"; one made since is not what the owner saw.
  if (shown != null && shown !== (pv?.at ?? 'none')) throw new Error(t('The preview changed since the card showed it: look at it again. Nothing was sent.'));
  if (pv) {
    if (pv.state === 'used') throw new Error(t("This preview already went with a send: ask the manager for a new one. Nothing was sent."));
    if (pv.state === 'expired') throw new Error(t("The manager's preview was good until {time}: ask for a new one. Nothing was sent.", { time: formatDateTime(pv.until) }));
    if (pv.state === 'changed' || p.tip !== pv.tip || p.repo !== pv.repo || p.branch !== pv.branch) {
      const fresh = readRun(run.id);
      fresh.prPreview = { ...fresh.prPreview, changed: fresh.prPreview?.changed ?? { tip: p.tip, at: now() } };
      saveRun(fresh);
      throw new Error(t("The branch {branch} changed after the manager's preview ({then} then, {now} now): ask for a new one. Nothing was sent.", { branch: p.branch, then: pv.tip.slice(0, 7), now: p.tip.slice(0, 7) }));
    }
  }
  const name = config.projects?.[run.project]?.name ?? run.project;
  const entry = recordDecision({
    kind: 'send', ref: run.id, label: t('Branch {branch} of {project}', { branch: p.branch, project: name }), title: p.title,
    from: 'pending', to: 'allowed', by: 'owner', via, answer: `${p.repo}: ${p.branch} -> ${p.base} (${p.tip.slice(0, 7)})${pv ? `, the manager's preview of ${pv.at}` : ''}`,
  });
  const fresh = readRun(run.id);
  // With a preview, the OK keeps its title and text: the manager's open-pr after a failure sends exactly those.
  fresh.prGrant = {
    at: entry.at, by: 'owner', via, decision: entry.id, repo: p.repo, branch: p.branch, base: p.base, tip: p.tip, digest: p.digest, used: null,
    ...(pv ? { title: p.title, body: p.body, preview: pv.at } : {}),
  };
  if (pv) fresh.prPreview = { ...fresh.prPreview, used: entry.at };
  delete fresh.prSendFailed;
  delete fresh.prAsked;
  saveRun(fresh);
  return attempt(fresh, p, { by: 'owner', gh, config });
}

/**
 * The owner's ask on a delivery's card with no preview ready: the manager is to write the send's title and text and
 * run its dry run, which the card then shows. Kept on the run ("prAsked") for the card to say when; src/decisions.mjs
 * tells the manager. Returns the run.
 */
export function askPreview(id, config) {
  const run = readRun(String(id ?? ''));
  if (!run || !sendOffer(run, config)) throw new Error(t('This delivery has nothing to send.'));
  if (previewOf(run)?.state === 'ready') throw new Error(t("The manager's preview is ready: look at it on the card."));
  run.prAsked = { at: now(), by: 'owner' };
  return saveRun(run);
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
  // An OK given on the manager's preview sends that title and text again, whatever the delivery's own say now.
  const p = await prepare(run, config, ok.title != null ? { title: ok.title, body: ok.body, base: ok.base } : {});
  if (p.tip !== ok.tip) {
    throw new Error(`The branch ${p.branch} changed since the owner's OK of ${formatDateTime(ok.at)} (${ok.tip.slice(0, 7)} then, ${p.tip.slice(0, 7)} now): nothing was sent. The owner gives a new OK on the card.`);
  }
  if (p.digest !== ok.digest || p.repo !== ok.repo || p.base !== ok.base || p.branch !== ok.branch) {
    throw new Error(`The title, the text or the target changed since the owner's OK of ${formatDateTime(ok.at)}: nothing was sent. The owner gives a new OK on the card.`);
  }
  return attempt(run, p, { by: 'manager', gh, config });
}

// ---------- On the owner's words in the manager's conversation (open-pr --owner-said) ----------

/** GitHub's limits for a pull request's title and text, in characters. */
export const TITLE_MAX = 256;
export const BODY_MAX = 65_536;
const WORDS_MAX = 500;
const RUN_ID = /^[\w.-]{1,80}$/;
const BRANCH_NAME = /^(?![-/.])(?!.*(\.\.|\/\/|@\{|\.lock$|[/.]$))[\w./-]{1,200}$/;
const REPO_NAME = /^[\w-]{1,39}\/(?!\.\.?$)[\w.-]{1,100}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const chars = text => [...text].length;

// The dry runs the manager showed the owner, by repository and branch ({ tip, base, digest, at }), kept in the state
// ("prShown", data/state.json) so a restart keeps them: a send on the owner's words goes only after one, with the same
// tip, base, title and text (what they saw). A failed send keeps it, so the manager tries again without a new dry run.
const SHOWN_MAX = 50;
const shownKey = p => `${String(p.repo).toLowerCase()}#${p.branch}`;
const shownOf = p => readState().prShown?.[shownKey(p)] ?? null;
function remember(p) {
  const state = readState();
  const others = Object.entries(state.prShown ?? {}).filter(([key]) => key !== shownKey(p)).slice(-(SHOWN_MAX - 1));
  saveState({ ...state, prShown: Object.fromEntries([...others, [shownKey(p), { tip: p.tip, base: p.base, digest: p.digest, at: now() }]]) });
}

/** A title or a text the manager gives: plain text within GitHub's limits (a text's byte order mark dropped). */
export function givenText(value, what, max, { line = false } = {}) {
  if (value == null) return null;
  if (typeof value !== 'string') throw new Error(`The ${what} must be text: nothing was sent.`);
  const text = line ? value.trim() : value.replace(/^﻿/, '');
  if (!text.trim()) throw new Error(`The ${what} is empty: nothing was sent.`);
  if (chars(text) > max) throw new Error(`The ${what} has ${chars(text)} characters, past GitHub's limit of ${max}: nothing was sent.`);
  if (CONTROL.test(text) || (line && /[\r\n]/.test(text))) throw new Error(`The ${what} must be plain text${line ? ' on one line' : ''}: nothing was sent.`);
  // a title goes to gh as an argument: never one gh could read as an option
  if (line && text.startsWith('-')) throw new Error(`The ${what} can't start with "-": nothing was sent.`);
  return text;
}

/** The request's fields, checked: a run, or a branch and a repository; and the title, text and base given. */
function askOf(input) {
  const named = (value, what, pattern) => {
    if (value == null || value === '') return null;
    if (typeof value !== 'string' || !pattern.test(value)) throw new Error(`Not a valid ${what}: nothing was sent.`);
    return value;
  };
  const ask = {
    run: named(input.run, 'run', RUN_ID), branch: named(input.branch, 'branch name', BRANCH_NAME), repo: named(input.repo, 'repository ("owner/name")', REPO_NAME),
    base: named(input.base, 'base branch', BRANCH_NAME), title: givenText(input.title, 'title', TITLE_MAX, { line: true }), body: givenText(input.body, 'text', BODY_MAX),
  };
  if (ask.run ? ask.branch || ask.repo : !(ask.branch && ask.repo)) {
    throw new Error("Give a run (open-pr <run>), or --branch and --repo for a branch already on GitHub that is no run's: nothing was sent.");
  }
  return ask;
}

/** The repository's default branch on GitHub; throws when it can't be read. */
async function defaultBranchOf(repo, dir, api) {
  const r = await api(`repos/${repo}`, dir);
  const name = r.data?.default_branch;
  if (r.code !== 0 || typeof name !== 'string' || !name) throw new Error(`Couldn't read the repository ${repo} on GitHub (${r.error ?? 'no default branch'}): nothing was sent.`);
  return name;
}

/** The commit a branch points to on GitHub, or null when the branch is not there. */
async function tipOn(repo, branch, dir, api) {
  const r = await api(`repos/${repo}/git/ref/heads/${branch}`, dir);
  if (r.code !== 0) {
    if (/\b404\b|not found/i.test(r.error ?? '')) return null;
    throw new Error(`Couldn't read the branch ${branch} of ${repo} on GitHub (${r.error}): nothing was sent.`);
  }
  const sha = r.data?.object?.sha;
  return r.data?.ref === `refs/heads/${branch}` && /^[0-9a-f]{40,64}$/.test(sha ?? '') ? sha : null;
}

/**
 * What in a branch on GitHub names Chiefmate: { how, found }. In a clone of a project of that repository where the
 * branch is at that same commit, the run's own check (traces: commits, files, added lines); else GitHub's comparison
 * of base...branch (commit messages and authors, file names, added lines). Throws when neither can tell.
 */
async function branchTraces(p, config, api) {
  for (const [id, project] of Object.entries(config?.projects ?? {})) {
    if (githubRepo(project) !== p.repo) continue;
    for (const dir of [...new Set([project.local_clone, projectDir(id)].filter(Boolean).map(d => path.resolve(d)))]) {
      if (!existsSync(path.join(dir, '.git'))) continue;
      const origin = await git(dir, 'config', '--get', 'remote.origin.url');
      if (origin.code !== 0 || repoOf(origin.output.trim()) !== p.repo) continue;
      const tip = await git(dir, 'rev-parse', '--verify', '--quiet', `refs/heads/${p.branch}^{commit}`);
      if (tip.code !== 0 || tip.output.trim() !== p.tip) continue;
      try {
        return { how: 'clone', found: await traces(dir, p.base, p.branch) };
      } catch {
        // GitHub's comparison, below
      }
    }
  }
  const r = await api(`repos/${p.repo}/compare/${p.base}...${p.branch}`, p.dir);
  const d = r.data;
  if (r.code !== 0 || !Array.isArray(d?.commits)) throw new Error(`Couldn't check the commits of ${p.branch} for traces of Chiefmate (${r.error ?? 'no comparison'}): nothing was sent.`);
  if (!Number.isInteger(d.total_commits) || d.commits.length < d.total_commits || (d.files?.length ?? 0) >= 300) {
    throw new Error(`The branch ${p.branch} has too many commits or files for GitHub's comparison to check them all for traces of Chiefmate: nothing was sent.`);
  }
  if (!d.ahead_by) throw new Error(`The branch ${p.branch} has no commit that ${p.base} lacks: there is nothing to open a pull request for.`);
  const found = [];
  for (const c of d.commits) {
    const m = c?.commit ?? {};
    const who = `${m.author?.name ?? ''} <${m.author?.email ?? ''}> ${m.committer?.name ?? ''} <${m.committer?.email ?? ''}>`;
    if (namesChiefmate(`${who}\n${m.message ?? ''}`) || /claude|anthropic/i.test(who)) found.push(t('commit {commit}', { commit: String(c.sha ?? '').slice(0, 7) }));
  }
  for (const f of d.files ?? []) {
    if (/chiefmate/i.test(f?.filename ?? '')) found.push(t('file {file}', { file: f.filename }));
    else if (String(f?.patch ?? '').split('\n').some(l => l.startsWith('+') && /chiefmate/i.test(l))) found.push(t('text in {file}', { file: f.filename }));
  }
  return { how: 'github', found };
}

/** A run's delivery on the owner's words: prepare with the manager's title, text and base, and GitHub's default branch. */
async function onRun(ask, config, api) {
  const run = readRun(ask.run);
  if (!run) throw new Error(t('Run not found.'));
  const project = config?.projects?.[run.project];
  if (project?.merge_by_owner === false && ask.body == null) {
    throw new Error(`${project.name ?? run.project} is someone else's repository (merge_by_owner false): its pull request needs the neutral text you wrote for it, with --body-file. The review's report never goes there from here. Nothing was sent.`);
  }
  const p = await prepare(run, config, ask);
  const fallback = await defaultBranchOf(p.repo, p.dir, api);
  if (p.branch === fallback) throw new Error(t('The branch {branch} is the base or the main branch: it is never sent from here.', { branch: p.branch }));
  if (!(await tipOn(p.repo, p.base, p.dir, api))) throw new Error(`The base ${p.base} is not a branch of ${p.repo} on GitHub: nothing was sent.`);
  return { ...p, run, checked: noTrace(project) ? 'clone' : 'off' };
}

/** A branch already on GitHub that is no run's: never pushed from here; its title and text are the manager's. */
async function onBranch(ask, config, api) {
  const { repo, branch, title, body } = ask;
  if (!title || body == null) throw new Error("A branch that is no run's needs your own --title and --body-file: nothing was sent.");
  if (namesChiefmate(branch)) throw new Error(t('Not sent: the name of the branch {branch} names Chiefmate.', { branch }));
  const named = [...(namesChiefmate(title) ? [t('the title')] : []), ...(namesChiefmate(body) ? [t('the text')] : [])];
  if (named.length) throw new Error(t('Not sent: the delivery still names Chiefmate ({list}).', { list: named.join('; ') }));
  const projects = Object.entries(config?.projects ?? {}).filter(([, project]) => githubRepo(project) === repo);
  if (!projects.length) throw new Error(`${repo} is the repository of no project in the settings: a pull request opens from here only in a project's repository. Nothing was sent.`);
  const dir = projects.flatMap(([id, project]) => [project.local_clone, projectDir(id)]).filter(Boolean).find(d => existsSync(d)) ?? os.tmpdir();
  const fallback = await defaultBranchOf(repo, dir, api);
  const base = ask.base ?? fallback;
  if ([base, fallback, 'main', 'master', ...projects.map(([, project]) => mainOf(project))].filter(Boolean).includes(branch)) {
    throw new Error(t('The branch {branch} is the base or the main branch: it is never sent from here.', { branch }));
  }
  const tip = await tipOn(repo, branch, dir, api);
  if (!tip) throw new Error(`The branch ${branch} is not on ${repo} on GitHub: this mode never pushes. Push it first (node src/cli.mjs push <folder> <branch>), or give its run.`);
  if (!(await tipOn(repo, base, dir, api))) throw new Error(`The base ${base} is not a branch of ${repo} on GitHub: nothing was sent.`);
  const p = { repo, base, branch, dir, tip, title, body, digest: digestOf(title, body) };
  const { how, found } = await branchTraces(p, config, api);
  if (found.length) throw new Error(t('Not sent: the delivery still names Chiefmate ({list}).', { list: clip(found.join('; '), 300) }));
  return { ...p, checked: how };
}

/**
 * The manager's open-pr on the owner's words (src/server.mjs, /api/open-pr): with words of their messages of the last
 * day (ownerWordsFound), after its dry run of the same tip, title and text (remember): what they saw. Only in a
 * project's repository. input: { run } (a finished local delivery, pushed with a
 * plain push) or { branch, repo } (already on GitHub, never pushed); title, body, base: the manager's own; ownerSaid;
 * dryRun (every check, nothing sent nor recorded, no words needed). The base, main and default branches are never
 * sent; with no trace on (always for a branch that is no run's), the branch's name, its commits, the title and the
 * text are checked for traces of Chiefmate; the OK is recorded as the owner's, given through the manager, with their
 * words. An open pull request for the branch is taken, never a second; nothing here ever merges. Answers as
 * sendByOwner, or { dryRun: true, run, repo, base, branch, tip, pushes, checked, existing, title, body }.
 */
export async function sendOnWords(input = {}, { config, conversation, gh = ghIn, api = ghApi } = {}) {
  const ask = askOf(input ?? {});
  const dryRun = input?.dryRun === true;
  let said = null;
  if (!dryRun) {
    said = typeof input.ownerSaid === 'string' ? input.ownerSaid.trim() : '';
    if (!said) throw new Error("Give the owner's own words with --owner-said, or look first with --dry-run: nothing was sent.");
    if (chars(said) > WORDS_MAX || CONTROL.test(said)) throw new Error(`Quote only the owner's words that say to open it (plain text, at most ${WORDS_MAX} characters): nothing was sent.`);
    if (!ownerWordsFound(said, conversation)) throw new Error(notOwnerWords());
  }
  const p = ask.run ? await onRun(ask, config, api) : await onBranch(ask, config, api);
  const existing = await openFor(p, gh);
  if (dryRun) {
    remember(p);
    // A run's delivery, looked at by the manager: what its dry run showed becomes the card's preview, good for an hour (a
    // new one replaces it). Anyone else's dry run only shows.
    let preview = null;
    if (p.run && input?.by === 'manager') {
      const fresh = readRun(p.run.id);
      const at = now();
      fresh.prPreview = {
        title: p.title, body: p.body, tip: p.tip, base: p.base, repo: p.repo, branch: p.branch, digest: p.digest, at,
        until: new Date(Date.parse(at) + PREVIEW_MS).toISOString(), by: 'manager',
      };
      delete fresh.prAsked;
      saveRun(fresh);
      preview = { at, until: fresh.prPreview.until };
    }
    return { dryRun: true, run: p.run?.id ?? null, repo: p.repo, base: p.base, branch: p.branch, tip: p.tip, pushes: !!p.run, checked: p.checked, existing, title: p.title, body: p.body, preview };
  }
  const seen = shownOf(p);
  if (!seen) throw new Error('Run it with --dry-run first and show the owner what goes. Nothing was sent.');
  if (seen.tip !== p.tip || seen.base !== p.base || seen.digest !== p.digest) throw new Error('The branch, its base, the title or the text changed since your dry run: run it again and show the owner what goes now. Nothing was sent.');
  const label = t('Branch {branch} of {project}', { branch: p.branch, project: p.run ? config.projects?.[p.run.project]?.name ?? p.run.project : p.repo });
  const record = () => recordDecision({
    kind: 'send', ref: p.run ? p.run.id : `${p.repo}:${p.branch}`, label, title: p.title, from: 'pending', to: 'allowed', by: 'owner', via: 'manager', answer: said,
  });
  if (p.run) {
    const entry = record();
    const fresh = readRun(p.run.id);
    fresh.prGrant = { at: entry.at, by: 'owner', via: 'manager', decision: entry.id, ownerSaid: said, repo: p.repo, branch: p.branch, base: p.base, tip: p.tip, digest: p.digest, used: null };
    delete fresh.prSendFailed;
    saveRun(fresh);
    return attempt(fresh, p, { by: 'manager', gh, config, words: true });
  }
  // A branch that is no run's: the OK goes on record once its pull request is open (a failed send leaves nothing).
  const temp = mkdtempSync(path.join(os.tmpdir(), 'pr-text-'));
  let opened;
  try {
    opened = await openOrTake(p, gh, path.join(temp, 'body.md'));
  } catch (error) {
    return { done: 'send_failed', why: error.message };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  record();
  return { done: 'pr_opened', ...opened };
}

/** What a dry run of sendOnWords would send, for the manager to show the owner: the title and the text exactly. */
export function previewText(r) {
  const checked = { clone: 'checked in the local clone', github: "checked through GitHub's comparison", off: 'not checked (this project has no trace off)' }[r.checked] ?? 'not checked';
  return [
    'Dry run: nothing was pushed, sent nor recorded.',
    `Repository: ${r.repo}`,
    `Base: ${r.base}`,
    `Branch: ${r.branch}`,
    `Tip commit: ${r.tip} (${r.pushes ? 'in the local clone: a plain push sends it' : 'on GitHub: never pushed from here'})`,
    ...(r.run ? [`Run: ${r.run}`] : []),
    `Traces of Chiefmate in the commits: ${checked}; none found.`,
    r.existing ? `Already open for the branch: ${r.existing} (it would be taken, never a second one).` : 'No pull request open for the branch: one would be opened.',
    ...(r.preview ? [`On the owner's card until ${formatDateTime(r.preview.until)}: their Confirm there sends exactly this title and text, for this commit, once. A new dry run replaces it.`] : []),
    `Title: ${r.title}`,
    'Text:',
    '-----',
    r.body,
    '-----',
  ].join('\n');
}

/** The text of open-pr's --body-file: UTF-8 text only, within GitHub's limit. */
export function readBodyFile(file) {
  let raw;
  try {
    raw = statSync(file).isFile() ? readFileSync(file) : null;
  } catch {
    raw = null;
  }
  if (!raw) throw new Error(`Can't read the text file ${file}: nothing was sent.`);
  if (raw.length > BODY_MAX * 4) throw new Error(`The text file ${file} is past GitHub's limit of ${BODY_MAX} characters: nothing was sent.`);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    throw new Error(`The file ${file} is not UTF-8 text: nothing was sent.`);
  }
  return givenText(text, 'text', BODY_MAX);
}
