// What needs the owner, in three levels, for the whole app: urgent (act now), important (decide soon) and info
// (good to know). A notice fades when marked as seen and goes to the archive when it no longer needs the owner: its
// cause ended, its pull request was merged or closed (or its local branch merged or deleted), or, for an info
// notice, once seen or a day old. Work merged outside Chiefmate marks its run as merged, so its board item is done;
// a pull request closed or a local branch deleted without a known merge sends its item back to the owner's decision.
// Nothing is lost: the archive keeps the last ARCHIVE_MAX. In data/state.json: the seen marks ("attention_seen"), the
// notices shown last time ("attention_shown"), the archive ("attention_archive") and when a cause left for later ended
// ("attention_gone"). What depends on the owner also has its card in "Needs you" (src/decisions.mjs, src/actions.mjs). A
// notice whose matter another one's card already shows carries its id ("covered"): the app shows the matter once.
import { readFileSync } from 'node:fs';
import { isAction } from './actions.mjs';
import { formatDateTime, formatPercent, locale, t } from './i18n.mjs';
import { listAccounts, manyAccounts, sharedAccounts } from './accounts.mjs';
import { cleanupNotice } from './cleanup.mjs';
import { backupProblems } from './config.mjs';
import { identityNotices, twinNotices } from './identity.mjs';
import { projectCodes, taskRef } from './matters.mjs';
import { archivedProjects } from './standing.mjs';
import { switchNotices } from './switch.mjs';
import { RAM_BACK, RAM_LOW, availableResets, backupText, current, loginNotices, loginText } from './plan.mjs';
import { settleWaitingItems } from './planning.mjs';
import { restoreSteps } from './quarantine.mjs';
import { offMainOwnerText } from './update.mjs';
import { closingOf, findSent, inBranch, linkRun, noteAccepted, waitOf, waitsRead, withAcceptance } from './ongithub.mjs';
import { awaitsSend } from './pushes.mjs';
import { listRuns, readRun, readState, readUsage, saveRun, saveState, settleRunOutside } from './store.mjs';
import { LOGIN_MINUTES, readerAccounts, readerSettings, readerStatus, signInNeeded } from './usagepage.mjs';
import { ROOT } from './util.mjs';
import { baseBranch, localBranchState, run as exec } from './workspace.mjs';

export const LEVELS = ['urgent', 'important', 'info'];
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const FAILED_FOR = 3 * DAY; // a failed run asks for attention for 3 days...
const DONE_FOR = DAY; // ...a finished task and an installed update for a day
export const STALE_AFTER = 12 * HOUR; // a delivery with no merge or discard by then is stalled...
const STALE_FOR = 30 * DAY; // ...and stays so, with its card, for a month at most
const STALE_HOLD = DAY; // the owner left the delivery for later: its stalled alert waits for a day
const GONE_FOR = HOUR; // an action left for later stays so if its cause ends and is back within this time
const USAGE_FRESH = 12 * HOUR; // Claude Code reported the account's usage this recently: a failed page reading can wait
const ARCHIVE_MAX = 500;
const CHECK_EVERY = 5 * 60_000; // a pull request's state on GitHub is asked at most every 5 minutes
const WINDOWS = [
  ['five_hour', () => t('The 5-hour window')],
  ['seven_day', () => t("The plan's week")],
];

const ago = (iso, span) => iso && Date.now() - Date.parse(iso) <= span;

/**
 * A push of the main branch as a notice: who asks ("title") and what it carries, at a glance ("text": "main of ATLAS:
 * 3 commit(s), 12 file(s), 1 migration(s)").
 */
export const mainPushNotice = (p, config) => ({
  title: t('The manager asks to push the main branch'),
  text: t('{branch} of {project}: {count} {count:commit|commits}, {files} {files:file|files}, {migrations} {migrations:migration|migrations}', {
    branch: p.branch, project: config?.projects?.[p.project]?.name ?? p.project ?? p.repo, count: p.count ?? 0, files: p.fileCount ?? 0, migrations: p.migrationCount ?? 0,
  }),
});

/**
 * The notices now, most urgent first: { id, level, kind, title, text, view, project, run, at, seen, seenable }.
 * "view" is the app's place that deals with it; a request of a step carries what its buttons need ("I did it", or a question's options).
 */
export function attentionItems({ config, runs = [], needs = [], usage = {}, machine, items = [], update = {}, questions = [], prs = [], pushes = [], cleanups = [], login = undefined, logins = undefined, identities = undefined, switches = undefined, twins = undefined, quarantine = [], spare = null, windowResets = [], backups = backupProblems(), managerFailing = null, sessionHeld = [] }) {
  const list = [];
  const add = item => list.push({ project: null, run: null, at: null, seenable: true, ...item });
  // Urgent, until an answer goes through: the manager's answers keep failing (src/manager.mjs), with the error in one
  // line. "project": Chiefmate's own, whose "Work now" the notice's "Call engineering" opens with the error.
  if (managerFailing) {
    add({ id: `manager-failing:${managerFailing.since}`, level: 'urgent', kind: 'manager-failing', title: t('The manager is failing'), text: managerFailing.text, view: 'manager', project: managerFailing.project ?? null, at: managerFailing.at, seenable: false });
  }
  // Urgent: a run paused until the owner resumes or cancels it: not one that waits for an answer (its call has its own
  // card) nor one held by their open session ("sessionHeld"), which goes on by itself.
  for (const r of runs) {
    if (r.status !== 'paused' || sessionHeld.includes(r.id)) continue;
    if (r.parked && (r.requests ?? []).some(q => q.id === r.parked.request && q.status === 'open')) continue;
    add({
      id: `paused:${r.id}:${r.pausedAt ?? ''}`, level: 'urgent', kind: 'paused', title: t('Run paused: resume or cancel it'),
      text: t('{title}: {note} It only goes on when you resume it.', { title: r.title, note: sentence(r.note) }), view: 'log', project: r.project, run: r.id, at: r.pausedAt ?? r.started ?? r.created,
    });
  }
  // Someone else reviews the project's work ("merge_by_owner": false): its pull requests only inform, until merged or
  // closed on GitHub ("third": no seen mark takes them away, so their state keeps being read and settles them). A local
  // delivery of it not sent yet, whose repository is on GitHub, waits for the owner instead: only their OK sends it
  // there (src/localpr.mjs). Not while its send waits for another pull request to be in GitHub's main (waitOf,
  // src/ongithub.mjs): it only informs then.
  const byOther = project => config?.projects?.[project]?.merge_by_owner === false;
  const toSend = (project, url) => awaitsSend(config, { project, pullRequest: url });
  const prNotice = (project, title, url = null, run = null) => (!byOther(project) ? { level: 'important', title }
    : toSend(project, url) && !waitOf(run) ? { level: 'important', title: t('Waiting for your OK to send'), seenable: false, third: true }
      : toSend(project, url) ? { level: 'info', title: t('Waiting for another pull request first'), lasting: true, seenable: false, third: true }
        : { level: 'info', title: t('Waiting for a third-party review'), lasting: true, seenable: false, third: true });

  // Urgent: a step or a live session waits for the owner (a session's permission asked included). A step's call the
  // owner left for later ("Not now", src/needs.mjs) stays, as important: its step went on.
  for (const n of needs) {
    const later = !!n.deferred;
    add({
      id: `needs:${n.run ?? n.session}:${n.id}`, level: later ? 'important' : 'urgent', kind: 'needs',
      title: later ? t('Left for later') : n.kind === 'permission' ? t('Asks your permission') : n.options ? t('Asks you') : t('Needs you'),
      text: t('{task}: {what}', { task: n.title, what: n.explain?.summary ?? n.what }), view: 'operations', project: n.project ?? null, run: n.run ?? null, at: n.at, seenable: false,
      request: { id: n.id, kind: n.kind ?? null, run: n.run ?? null, session: n.session ?? null, url: n.url ?? null, openError: n.openError ?? null, agent: n.agent ?? null, explain: n.explain ?? null, options: n.options ?? null, recommend: n.recommend ?? null, why: n.why ?? null, deferred: n.deferred ?? null },
    });
  }
  // Urgent: a file of a working copy the antivirus probably took (src/quarantine.mjs): its project's queue waits for it.
  for (const q of quarantine) {
    add({
      id: `quarantine:${q.project}:${q.since}`, level: 'urgent', kind: 'quarantine', title: t('Antivirus probably quarantined a file'),
      text: `${t('{path}. The queue of {project} waits for it.', { path: q.file, project: config?.projects?.[q.project]?.name ?? q.project })} ${restoreSteps(q.file)}`,
      view: 'operations', project: q.project, run: q.run ?? null, at: q.since, seenable: false,
    });
  }
  // Urgent: a push of the main branch the manager asks for (its card, src/decisions.mjs), only while its project lets it
  // go through a card.
  for (const p of pushes) {
    if (!p.main || config?.projects?.[p.project]?.main_push !== 'card') continue;
    add({ id: `push:${p.id}`, level: 'urgent', kind: 'push', ...mainPushNotice(p, config), view: 'manager', project: p.project ?? null, at: p.at, seenable: false });
  }
  // Urgent: one of the owner's repositories to archive, make private or delete, or a folder to the Recycle Bin (src/cleanup.mjs).
  for (const r of cleanups) add({ id: `cleanup:${r.id}`, level: 'urgent', kind: 'cleanup', ...cleanupNotice(r), view: 'manager', at: r.at, seenable: false });
  // Urgent: a run failed (until a newer run of the same work starts, or 3 days go by). The manager's to look at.
  for (const r of runs) {
    if (r.status !== 'failed' || !ago(r.ended ?? r.created, FAILED_FOR)) continue;
    const redone = runs.some(x => x !== r && x.created > r.created && x.project === r.project && (x.mission ? x.mission === r.mission : x.title === r.title));
    if (redone) continue;
    add({ id: `failed:${r.id}`, level: 'urgent', kind: 'failed', title: t('Run failed'), text: t('{title}: {error}', { title: r.title, error: String(r.result ?? '').slice(0, 180) || '—' }), view: 'log', project: r.project, run: r.id, at: r.ended ?? r.created, manager: true });
  }
  // The account: urgent from 90%, important from 70%.
  for (const [key, name] of WINDOWS) {
    const w = usage[key];
    if (!current(w) || w.used < 0.7) continue;
    const step = w.used >= 0.9 ? 0.9 : 0.7;
    add({
      id: `usage:${key}:${w.resets ?? ''}:${step}`, level: step === 0.9 ? 'urgent' : 'important', kind: 'usage', title: t('Account usage at {percent}', { percent: formatPercent(w.used) }),
      text: t('{window} of your account is at {percent}.', { window: name(), percent: formatPercent(w.used) }) + (w.resets ? ` ${t('It resets {when}.', { when: formatDateTime(w.resets) })}` : ''),
      view: 'usage', at: usage.updated ?? null,
    });
  }
  // Important: the session would renew with much of it unused (src/spending.mjs, the offer standing): its buttons spend
  // all until the renewal or leave it until then ("not now").
  // One offer per Claude account with several (src/accounts.mjs): each names its account, and its buttons act on it.
  for (const offer of [spare].flat().filter(Boolean)) {
    const time = new Date(offer.until).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    add({
      id: `spare:${offer.account ? `${offer.account}:` : ''}${offer.window}`, level: 'important', kind: 'spare',
      title: offer.account ? t('The session of {account} renews with usage to spare', { account: offer.accountName ?? offer.account }) : t('The session renews with usage to spare'),
      text: t('About {left} of the session would go unused when it renews at {time}. Spending all until then uses it, the safety margin included; afterwards your mode holds again by itself.', { left: formatPercent(offer.left), time }),
      view: 'usage', at: offer.at ?? null, until: offer.until, seenable: false, ...(offer.account ? { account: offer.account } : {}),
    });
  }
  // Urgent: an account's work waits for its 5-hour window while a window reset of claude.ai would give it back
  // (src/windowreset.mjs, resetNotices): its automatic mode is off, or its try this window stopped. Its button uses one.
  for (const notice of windowResets) add(notice);
  // Urgent: this computer is low on memory, from RAM_LOW until RAM_BACK (as its Windows alert, src/plan.mjs): a share that
  // moves around the limit doesn't make the card come and go.
  const freeMemory = machine?.memory?.total ? machine.memory.free / machine.memory.total : 1;
  if (freeMemory < (readState().attention_shown?.['memory:low'] ? RAM_BACK : RAM_LOW)) {
    const top = (machine.projects ?? []).filter(p => p.ram > 0).slice(0, 3).map(p => p.name);
    add({
      id: 'memory:low', level: 'urgent', kind: 'memory', title: t('Low memory on this computer'),
      text: t('Only {percent} of the memory is free.', { percent: formatPercent(freeMemory) }) + (top.length ? ` ${t('Using the most: {list}.', { list: top.join(', ') })}` : ''),
      view: 'projects',
    });
  }
  // Claude Code's sign-in on this computer (src/claude.mjs): important from 3 days before its earliest end (3 days
  // before the expiry Claude Code reports); urgent, and until it is renewed, from the day before that and once expired.
  // With several accounts (src/accounts.mjs), one notice per account, named; an account no one signed in to yet is important.
  // "login" (one warning, of the only account) stands in for the real ones in the tests.
  const signIns = logins ?? (login !== undefined ? (login ? [{ warning: login, account: null }] : []) : loginNotices(config));
  for (const { warning: w, account } of signIns) {
    const tag = account ? `${account.id}:` : '';
    const level = ['3d', 'signed_out'].includes(w.step) ? 'important' : 'urgent';
    add({ id: `login:${tag}${w.expires ?? ''}:${w.step}`, level, kind: 'login', ...loginText(w, account), view: 'usage', seenable: level === 'important', signedOut: w.step === 'signed_out', ...(account ? { account: account.id } : {}) });
  }
  // Urgent: a Claude account's folder showing another identity, the same as another account's or no one signed in any
  // more (src/identity.mjs): its crew waits until the manager confirms it or signs it in again.
  // Also an account's assisted sign-in (src/signin.mjs): urgent while it waits for the owner or when the wrong account
  // signed in; info once verified.
  for (const n of identities ?? identityNotices(config)) {
    add({ id: n.id, level: n.level ?? 'urgent', kind: 'account', title: n.title, text: n.text, view: 'usage', at: n.at, account: n.account, manager: !!n.manager || /^assist:.+:wrong:/.test(n.id) });
  }
  // Important: two accounts showing identical usage readings (src/identity.mjs, twinNotices), a second net for when the
  // identity read missed one account signed in to both folders. Only a warning, while it lasts; the manager checks.
  for (const n of twins ?? twinNotices(config)) add({ ...n, kind: 'account', view: 'usage' });
  // Info: the manager switched the account of a project, of its conversation or of the new sessions (src/switch.mjs).
  for (const n of switches ?? switchNotices(config)) add({ ...n, level: 'info', kind: 'account-switch', view: 'usage', manager: true });
  // Important: an account of the list on Claude Code's own folder, shared with the owner's terminal (src/accounts.mjs):
  // it works, but a sign-in in the terminal replaces it. Until it gets a folder of its own.
  for (const account of sharedAccounts(config)) {
    add({
      id: `account-shared:${account.id}`, level: 'important', kind: 'account', view: 'usage', account: account.id, manager: true,
      title: t('The account {account} shares its folder with your terminal', { account: account.name }),
      text: t("It uses Claude Code's own folder (~/.claude), the same as the Claude in your terminal: signing in to another account there replaces it in Chiefmate too. It keeps working until the manager moves it to a folder of its own."),
    });
  }
  // The plan's free resets: urgent when one expires within a day, important within 3 days or when it's time to use one
  // (each against the week of its own Claude account, src/accounts.mjs).
  const resets = availableResets(config);
  for (const g of resets) {
    const left = g.expires ? Date.parse(g.expires) - Date.now() : Infinity;
    if (left > 3 * DAY) continue;
    const step = left <= DAY ? '1d' : '3d';
    add({
      id: `reset:${g.expires}:${g.note ?? ''}:${step}`, level: step === '1d' ? 'urgent' : 'important', kind: 'reset', title: t('Free reset expiring'),
      text: t('A free reset of your plan expires {when}, still unused.', { when: formatDateTime(g.expires) }) + (g.note ? ` (${g.note})` : ''), view: 'usage', account: g.account, reset: g.index,
    });
  }
  const many = manyAccounts(config);
  for (const account of many ? listAccounts(config) : [null]) {
    const week = (account ? readUsage(account) : usage).seven_day;
    const own = account ? resets.filter(g => g.account === account.id) : resets;
    if (!own.length || !current(week) || week.used < 0.9) continue;
    add({
      id: `reset-suggest:${account ? `${account.id}:` : ''}${week.resets ?? ''}`, level: 'important', kind: 'reset', title: account ? t('Free reset available ({account})', { account: account.name }) : t('Free reset available'),
      text: t('The week is almost used up: a good time to use a free reset.'), view: 'usage', account: own[0].account, reset: own[0].index,
    });
  }
  // Important: the reading of the account's usage page needs you to sign in (one card, with the button that opens the
  // window), or fails otherwise (the usage shown may be stale). One id per cause: seen, it stays seen while the cause
  // lasts, and comes back once a day ("remind"); a failure while Claude Code still reports the account's usage (within
  // USAGE_FRESH) says so and, once seen, stays seen: Usage keeps its line. So does claude.ai's security check ("blocked"):
  // no passing failure, told once.
  // With several Claude accounts (src/accounts.mjs), each one's reading, on a profile of its own, named.
  for (const account of many ? readerAccounts(config) : [null]) {
    const reader = readerStatus(account ?? undefined);
    const tag = account ? `:${account.id}` : '';
    const named = account ? ` (${account.name})` : '';
    if (readerSettings(config).enabled && signInNeeded(reader, undefined, account)) {
      add({
        id: `reader:login${tag}`, level: 'important', kind: 'reader-login', title: `${t('Sign in to claude.ai')}${named}`, view: 'usage', at: reader.failing_since ?? null, remind: DAY,
        text: t('The usage reading needs you to sign in to claude.ai, in a window of its own. Open it when you can: it closes by itself after {minutes} minutes.', { minutes: LOGIN_MINUTES }),
        ...(account ? { account: account.id } : {}),
      });
    } else if (readerSettings(config).enabled && reader.error) {
      const reported = (account ? readUsage(account) : usage)?.updated;
      const fresh = !!reported && ago(reported, USAGE_FRESH);
      const text = t('Reading claude.ai: {problem}', { problem: reader.error }) + (fresh ? ` ${t('The usage shown still comes from Claude Code, reported {when}.', { when: formatDateTime(reported) })}` : '');
      add({ id: `reader:${reader.cause ?? 'other'}${tag}`, level: 'important', kind: 'reader', title: `${t('Usage reading failed')}${named}`, text, view: 'usage', at: reader.failing_since ?? reader.attempted ?? null, ...(fresh || reader.cause === 'blocked' ? {} : { remind: DAY }) });
    }
  }
  // The board's items waiting for the owner. Important: a delivery to approve (a pull request, or a branch with its card)
  // and a crew proposal the manager triaged ("decision": decided by its card). Info: an item that only waits for their
  // action, with no card; Planning shows it, and it never lights "Needs you" (src/pulse.mjs).
  // One whose pull request has a card of its own (src/openprs.mjs), or only waits with an open question linked to it
  // (its card says so), has no notice besides that card's.
  const ownCard = new Set(prs.flatMap(p => p.items ?? []));
  const asked = new Set(questions.map(q => q.link?.plan).filter(Boolean));
  const waiting = items.filter(i => !i.archived && i.status === 'waiting_owner');
  const codes = projectCodes(config?.projects); // each item by its reference, "AP-682" (src/matters.mjs)
  for (const i of waiting) {
    const delivery = runs.find(r => r.id === i.run && r.delivered && !r.pullRequest);
    const url = delivery ? null : i.pr ?? null;
    const run = runs.find(r => r.id === i.run);
    if (ownCard.has(i.id)) continue;
    const stalled = !!run && staleDelivery(run);
    const toApprove = !!url || (run?.status === 'done' && !run.merged && !run.discarded && !!(run.pullRequest || run.delivered));
    if (!toApprove && asked.has(i.id)) continue;
    add({
      id: `plan:${i.id}:${delivery?.id ?? url ?? ''}`, level: 'important', kind: url ? 'pr' : 'proposal', title: url ? t('Pull request waiting for your approval') : t('Waiting for your action'),
      text: `${taskRef(i, codes)} ${i.title}`, view: 'planning', project: i.project || null, at: i.updated ?? null, url, run: delivery?.id ?? null,
      ...(url || i.run ? prNotice(i.project, url ? t('Pull request waiting for your approval') : t('Waiting for your action'), url, delivery ?? null) : {}),
      ...(toApprove ? {} : { level: 'info', lasting: true }),
      ...(stalled && !byOther(i.project) ? { remind: STALE_HOLD } : {}),
    });
  }
  for (const i of items.filter(i => !i.archived && i.status === 'triaged')) {
    add({
      id: `decide:${i.id}`, level: 'important', kind: 'decision', title: t('Waiting for your decision'),
      text: `${taskRef(i, codes)} ${i.title}`, view: 'planning', project: i.project || null, at: i.triaged_at ?? i.updated ?? null,
    });
  }
  // Important: a pull request (or a branch delivered to the owner's clone) of the last month not on the board. One left
  // for later comes back a day after it stalled (STALE_HOLD).
  const onBoard = new Set(waiting.flatMap(i => [i.pr, i.run]).filter(Boolean));
  for (const r of runs) {
    if (r.status !== 'done' || !(r.pullRequest || r.delivered) || r.merged || r.discarded || onBoard.has(r.pullRequest) || onBoard.has(r.id) || !ago(r.ended, STALE_FOR)) continue;
    const title = r.pullRequest ? t('Pull request waiting for your approval') : t('Branch waiting for your approval');
    add({ id: `pr:${r.id}`, kind: 'pr', text: r.title, view: 'log', project: r.project, run: r.id, at: r.ended, url: r.pullRequest ?? null, ...prNotice(r.project, title, r.pullRequest ?? null, r), ...(staleDelivery(r) && !byOther(r.project) ? { remind: STALE_HOLD } : {}) });
  }
  // Important: a delivery stalled, past STALE_AFTER with no merge or discard. None for one someone else reviews: it waits
  // for that person, not for the owner, and its card already says how long it has waited (and, after a week, to remind).
  for (const { run: r } of pendingDeliveries(runs).filter(d => d.stale && !byOther(d.run.project))) {
    add({
      id: `stale:${r.id}`, level: 'important', kind: 'stale', lasting: true, title: t('Delivery stalled for over 12 hours'),
      text: t('{title}: waiting since {when}, neither merged nor discarded.', { title: r.title, when: formatDateTime(r.ended) }), view: 'log', project: r.project, run: r.id, at: r.ended, url: r.pullRequest ?? null,
    });
  }
  // Important: an open pull request of the owner's that is no run's, opened by a live session (src/openprs.mjs): its card
  // merges or closes it. Its own reading settles it, so it isn't asked about again below.
  for (const p of prs) {
    add({ id: `session-pr:${p.key}`, level: 'important', kind: 'pr', title: t('Pull request waiting for your approval'), text: p.title, view: 'manager', project: p.project ?? null, at: p.opened ?? null, url: p.url });
  }
  // Important: a question the manager asked the owner (cli.mjs ask-owner), answered with one click on its card.
  for (const q of questions) {
    add({ id: `question:${q.id}`, level: 'important', kind: 'question', title: q.todo ? t('The manager asks you to do something') : t('Question from the manager'), text: q.question, view: 'manager', project: q.project ?? null, at: q.at });
  }
  // Important: a copy of the settings refused or failing (src/config.mjs), one notice per place and cause while it
  // lasts; seen, it stays seen until that cause ends.
  for (const p of backups) {
    add({ id: `backup:${p.target}:${p.cause}`, level: 'important', kind: 'backup', ...backupText(p), view: 'operations', at: p.since });
  }
  // Important: an approved update that could not be installed.
  if (update.waiting && update.blocked) {
    add({ id: `update:${update.blocked}`, level: 'important', kind: 'update', title: t('Update blocked'), text: t('An approved update of Chiefmate was not installed. See why under the manager.'), view: 'manager' });
  }
  // Important: the installation out of the main branch, so the approved updates don't come in (src/update.mjs).
  if (update.offMain) {
    add({ id: `update:branch:${update.offMain.branch}`, level: 'important', kind: 'update', title: t('Updates stopped'), text: offMainOwnerText(update.offMain), view: 'manager' });
  }
  // Info: a task finished in the last day (without a pull request or branch to approve: that one is above), an update installed.
  for (const r of runs) {
    if (r.status !== 'done' || r.pullRequest || list.some(i => i.id === `pr:${r.id}`) || !ago(r.ended, DONE_FOR)) continue;
    add({ id: `done:${r.id}`, level: 'info', kind: 'done', title: t('Task finished'), text: r.title, view: 'log', project: r.project, run: r.id, at: r.ended });
  }
  const state = readState();
  const installed = state.last_update;
  if (installed && ago(installed.at, DONE_FOR)) {
    add({ id: `updated:${installed.at}`, level: 'info', kind: 'updated', title: t('Update installed'), text: installed.changes?.length ? installed.changes.join('; ') : t('The improvements you approved are installed.'), view: 'manager', at: installed.at });
  }

  // A project hibernated or retired (src/standing.mjs): its notices stay, for the app's archive, marked "standing" and
  // with no reminder, and count for nothing (attentionSummary); its stalled alert goes (an alert only: the delivery
  // keeps its own notice and card, Approve and Discard included, and the alert comes back with the project).
  const asleep = archivedProjects(config);
  for (let k = list.length - 1; k >= 0; k--) {
    const s = list[k].project && asleep[list[k].project];
    if (!s) continue;
    if (list[k].kind === 'stale') list.splice(k, 1);
    else {
      list[k].standing = s;
      delete list[k].remind;
    }
  }

  // The archive: what no longer needs the owner leaves the list. A seen notice fades; the marks of notices gone are forgotten.
  // A notice with "remind" (ms) counts as seen only for that long after it was marked.
  const seen = state.attention_seen ?? {};
  const isSeen = i => !!seen[i.id] && (!i.remind || Date.now() - Date.parse(seen[i.id]) < i.remind);
  const shown = state.attention_shown ?? {};
  const archive = { ...(state.attention_archive ?? {}) };
  const ids = new Set(list.map(i => i.id));
  let changed = false;
  const toArchive = (i, reason) => {
    archive[i.id] = { ...compact(i), archived: new Date().toISOString(), reason };
    changed = true;
  };
  // A stalled alert whose delivery the owner left for later waits out of the list (not archived), still checked for a merge.
  const held = list.filter(i => i.kind === 'stale' && leftForLater(runs.find(r => r.id === i.run), items, state));
  const active = [];
  for (const i of list) {
    const kept = archive[i.id];
    if (kept?.reason === 'resolved' || (kept?.reason === 'seen' && i.third)) {
      // Archived because its cause ended, and back: it needs the owner again. One someone else reviews, hidden before,
      // is followed again: only GitHub's merge or close settles it.
      delete archive[i.id];
      changed = true;
    } else if (kept) continue;
    const settled = resolution(i, runs, items);
    if (settled) {
      toArchive(i, settled);
      // A board item with a pull request that is no run's and has no card: its item settles too.
      const item = i.id.startsWith('plan:') && i.url && !noticeRun(i, runs, items) && items.find(x => i.id.startsWith(`plan:${x.id}:`));
      if (item) settleWaitingItems([item.id], settled, item.pr);
    } else if (i.level === 'info' && !i.third && (isSeen(i) || (!i.lasting && i.at && !ago(i.at, DONE_FOR)))) toArchive(i, isSeen(i) ? 'seen' : 'expired');
    else if (!held.includes(i)) active.push(i);
  }
  for (const i of list) {
    const reason = archive[i.id]?.reason;
    if (final(reason)) settleRunOutside(noticeRun(i, runs, items), reason, i.url);
  }
  // Shown last time and gone now: its cause ended (for an info notice, its day; a board item's has none).
  for (const [id, i] of Object.entries(shown)) {
    if (ids.has(id) || archive[id]) continue;
    const run = i.run && runs.find(r => r.id === i.run);
    const reason = run?.merged?.by === 'outside' && run.merged.how === 'local' ? 'branch'
      : run?.discarded?.by === 'outside' && run.discarded.how === 'local' ? 'deleted' : null;
    toArchive(i, reason ?? (i.level === 'info' && !id.startsWith('plan:') ? 'expired' : 'resolved'));
  }
  // An action left for later whose cause ended: its mark stays for GONE_FOR, so a cause that flickers doesn't ask again.
  const gone = { ...(state.attention_gone ?? {}) };
  for (const [id, i] of Object.entries(shown)) if (!ids.has(id) && seen[id] && isAction(i)) gone[id] ??= new Date().toISOString();
  for (const id of Object.keys(gone)) if (ids.has(id) || !ago(gone[id], GONE_FOR)) delete gone[id];
  // A delivery's mark outlives its notice (a month old) while it still holds the stalled alert.
  const holding = id => !ids.has(id) && list.some(i => i.kind === 'stale' && id === `pr:${i.run}`) && ago(seen[id], STALE_HOLD);
  const keptSeen = Object.fromEntries(Object.entries(seen).filter(([id]) => (ids.has(id) && !archive[id]) || holding(id) || gone[id]));
  const nowShown = Object.fromEntries(active.map(i => [i.id, compact(i)]));
  if (changed || Object.keys(keptSeen).length !== Object.keys(seen).length || !sameKeys(nowShown, shown) || !sameKeys(gone, state.attention_gone ?? {})) {
    const newest = Object.values(archive).sort((a, b) => b.archived.localeCompare(a.archived)).slice(0, ARCHIVE_MAX);
    saveState({ ...readState(), attention_seen: keptSeen, attention_shown: nowShown, attention_gone: gone, attention_archive: Object.fromEntries(newest.map(i => [i.id, i])) });
  }
  if (!process.env.CHIEFMATE_SMOKE || prStandIn()) checkLater([...pullRequestTargets([...active, ...held.filter(i => !archive[i.id])], runs, items), ...waitTargets(runs)], config);
  const rank = i => LEVELS.indexOf(i.level);
  // within a level, what needs the owner comes before what the manager handles ("manager": an account's alarm, its switch)
  const marked = active.map(i => ({ ...i, seen: !!keptSeen[i.id] && isSeen(i) && i.seenable }));
  const cover = coverings(marked, runs, items);
  return marked
    .map(i => (cover.has(i.id) ? { ...i, covered: cover.get(i.id) } : i))
    .sort((a, b) => a.seen - b.seen || rank(a) - rank(b) || !!a.manager - !!b.manager || String(b.at ?? '').localeCompare(String(a.at ?? '')));
}

/**
 * The notices whose matter another one already shows, each with that one's id: the app shows the matter once, and the
 * other's card tells this one too (src/decisions.mjs).
 * - a stalled delivery: its own delivery's card;
 * - an account's sign-in ending, or its folder's alarm: the assisted sign-in that waits for the owner, else (no one
 *   signed in any more) its sign-in's card;
 * - a free reset: the first to expire of its account, and a window reset of that account while it isn't left for later.
 */
function coverings(list, runs, items) {
  const cover = new Map();
  const by = (i, other) => other && other.id !== i.id && cover.set(i.id, other.id);
  const waiting = list.filter(i => /^assist:.+:waiting:/.test(i.id));
  const resets = list.filter(i => i.kind === 'reset').sort((a, b) => a.id.startsWith('reset-suggest:') - b.id.startsWith('reset-suggest:') || a.id.localeCompare(b.id));
  for (const i of list) {
    if (i.kind === 'stale') by(i, list.find(x => /^(pr|plan):/.test(x.id) && noticeRun(x, runs, items)?.id === i.run));
    else if (i.kind === 'login') by(i, waiting.find(x => (i.account ?? x.account) === x.account));
    else if (i.id.startsWith('identity:')) {
      by(i, waiting.find(x => x.account === i.account) ?? (i.id.startsWith(`identity:${i.account}:signed_out:`) ? list.find(x => x.kind === 'login' && x.signedOut && x.account === i.account) : null));
    } else if (i.kind === 'reset') {
      const own = x => x.account === i.account;
      by(i, list.find(x => x.kind === 'window-reset' && own(x) && !x.seen) ?? resets.find(own));
    }
  }
  return cover;
}

/** A pause's note as a sentence of its own. */
const sentence = note => {
  const text = String(note ?? '').trim();
  return !text ? '' : /[.!?…]$/.test(text) ? text : `${text}.`;
};
const compact = ({ id, level, kind, title, text, view, project, run, url, at }) => ({ id, level, kind, title, text, view, project, run, url: url ?? null, at });
const sameKeys = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => k in b);

/** The archive, the most recently archived first: { id, level, kind, title, text, ..., archived, reason }. */
export function attentionArchive() {
  return Object.values(readState().attention_archive ?? {}).sort((a, b) => String(b.archived).localeCompare(String(a.archived)));
}

// ---------- The deliveries waiting for the owner ----------

/** Whether a run's delivery is stalled: still waiting, past STALE_AFTER. */
const staleDelivery = r => pendingDeliveries([r]).some(d => d.stale);

/**
 * The finished runs whose delivery (a pull request or a local branch) was neither merged nor discarded, of the last
 * month, oldest first: { run, waited (ms), stale (past STALE_AFTER) }. "project" keeps one project's only.
 */
export function pendingDeliveries(runs, { project = null } = {}) {
  return runs
    .filter(r => r.status === 'done' && (r.pullRequest || r.delivered) && !r.merged && !r.discarded && (!project || r.project === project) && ago(r.ended, STALE_FOR))
    .map(r => {
      const waited = Date.now() - Date.parse(r.ended);
      return { run: r, waited, stale: waited > STALE_AFTER };
    })
    .sort((a, b) => b.waited - a.waited);
}

/**
 * Whether the owner left a delivery for later within the last day: "Not now" on its card or "Mark as seen" on its
 * notice (an info one goes to the archive). "state" is data/state.json's.
 */
function leftForLater(r, items, { attention_seen: seen = {}, attention_archive: archive = {} }) {
  const own = id => id === `pr:${r.id}` || items.some(i => id.startsWith(`plan:${i.id}:`) && (i.run === r.id || (r.pullRequest && i.pr === r.pullRequest)));
  return Object.entries(seen).some(([id, at]) => own(id) && ago(at, STALE_HOLD))
    || Object.values(archive).some(a => a.reason === 'seen' && own(a.id) && ago(a.archived, STALE_HOLD));
}

/** Where a delivery waits, in a few words for the manager and the agent in charge. */
export const deliveryPlace = r => (r.pullRequest ? `pull request ${r.pullRequest}` : `branch ${r.branch ?? '?'} in ${r.delivered}`);

/**
 * For the manager's situation: the stalled deliveries the owner has to settle, or '' when none; "config" leaves out the
 * ones someone else reviews (they wait for that person, not for the owner) and those of a project hibernated or
 * retired, "items" (the board's) tells the ones the owner left for later.
 */
export function staleLine(runs, owner = 'the owner', config = null, items = []) {
  const asleep = archivedProjects(config);
  const stale = pendingDeliveries(runs).filter(d => d.stale && config?.projects?.[d.run.project]?.merge_by_owner !== false && !asleep[d.run.project]);
  if (!stale.length) return '';
  const hours = ms => `${Math.floor(ms / HOUR)} h`;
  const state = readState();
  const later = r => (leftForLater(r, items, state) ? `, left for later by ${owner} in the last day: no alert now, don't remind` : '');
  const who = r => (r.level ? `level ${r.level}` : 'no level given');
  return `Stalled deliveries (over ${STALE_AFTER / HOUR} hours with no merge and no discard; each is also an alert in the app; settle the level 1 ones when a standing authorization of ${owner}'s covers them, else remind ${owner} when it fits that its card in "${t('Needs you')}" waits for Approve or Discard): ${stale.slice(0, 10).map(({ run: r, waited }) => `[${r.id}] ${r.title} (project ${r.project}, ${who(r)}, ${deliveryPlace(r)}, waiting for ${hours(waited)}${later(r)})`).join('; ')}${stale.length > 10 ? `; and ${stale.length - 10} more` : ''}.`;
}

// ---------- The pull requests and branches already merged ----------
// Asked in the background (gh and git), at most every CHECK_EVERY, and kept in memory.

// url -> { state: 'open' | 'merged' | 'closed' | null, checked }; a pull request someone else reviews also has its
// review ('approved', 'changes_requested' or null) and its reviewers (the review requests, else who reviewed it), and
// may be "accepted" by the reviewer's own flow, with its "accepted" (src/ongithub.mjs, withAcceptance).
const prStates = new Map();
// run id -> when the reading last looked on GitHub for where its delivery went out (src/ongithub.mjs, findSent).
const linkLooked = new Map();
// A delivery not sent from its card is looked for on GitHub at most this often: GitHub's search allows few calls.
const LINK_EVERY = 30 * 60_000;
const branchStates = new Map(); // run id -> { state: 'branch' | 'deleted' | null, checked }
let checking = null;
let lastCheck = 0;

const final = state => ['merged', 'closed', 'branch', 'deleted'].includes(state);

// The notices about a delivery: a pull request or branch, a board item waiting for the owner, a stalled delivery.
const isDelivery = i => /^(pr|plan|stale):/.test(i.id);

/** The run behind a pull request, stalled delivery or board notice. */
function noticeRun(i, runs, items) {
  if (i.id.startsWith('pr:') || i.id.startsWith('stale:')) return runs.find(r => r.id === i.run) ?? null;
  if (!i.id.startsWith('plan:')) return null;
  const item = items.find(x => i.id.startsWith(`plan:${x.id}:`));
  return item?.run ? (runs.find(r => r.id === item.run) ?? null) : null;
}

/** Why a pull request or board notice no longer needs the owner, from what was checked. */
function resolution(i, runs, items) {
  if (!isDelivery(i)) return null;
  const state = i.url ? prStates.get(i.url)?.state : null;
  if (final(state)) return state;
  const r = noticeRun(i, runs, items);
  return r?.branch ? branchStates.get(r.id)?.state ?? null : null;
}

/** What to check for the notices shown: the pull requests' addresses and the runs whose branch may be merged. */
export function pullRequestTargets(list, runs, items) {
  return list
    .filter(isDelivery)
    .map(i => ({ url: i.url ?? null, run: noticeRun(i, runs, items), ...(i.third ? { third: true } : {}) }))
    .filter(x => x.url || x.run?.branch);
}

/**
 * What the last background reading saw of a pull request someone else reviews: { state ('open', 'merged', 'closed',
 * 'accepted' or null), review ('approved', 'changes_requested' or null), reviewers (GitHub logins), accepted (by the
 * reviewer's own flow, src/ongithub.mjs: { by, at, commit, how, said, base, inBase }, or null), checked (ISO) }, or null
 * when it was never read. Never asks GitHub: the cards read it while building the state.
 */
export function pullRequestReview(url) {
  const entry = url ? prStates.get(url) : null;
  if (!entry) return null;
  return { state: entry.state ?? null, review: entry.review ?? null, reviewers: entry.reviewers ?? [], accepted: entry.accepted ?? null, checked: new Date(entry.checked).toISOString() };
}

/**
 * The pull requests the sends wait for (src/ongithub.mjs, waitsFor), read with the rest: { url, third, waits (the
 * runs) }, one per address, while the wait is on.
 */
export function waitTargets(runs) {
  const by = new Map();
  for (const r of runs) {
    if (!r.waitsFor?.pr || r.waitsFor.over || r.waitsFor.closed || r.status !== 'done' || r.merged || r.discarded || r.pullRequest) continue;
    by.set(r.waitsFor.pr, [...(by.get(r.waitsFor.pr) ?? []), r.id]);
  }
  return [...by].map(([url, waits]) => ({ url, run: null, third: true, waits }));
}

/**
 * A pull request read again from scratch, its acceptance changed by the manager's mark (src/ongithub.mjs, markAccepted):
 * its last reading forgotten, and a run settled from it outside Chiefmate (merged or discarded "by outside" through it)
 * open again, its notices out of the archive, so the next reading settles it as the mark says. Returns the runs reopened.
 */
export function readAgain(url, runs = listRuns()) {
  prStates.delete(url);
  lastCheck = 0;
  const reopened = [];
  const state = readState();
  const archive = { ...(state.attention_archive ?? {}) };
  let changed = false;
  for (const listed of runs.filter(r => r.pullRequest === url)) {
    const run = readRun(listed.id);
    const settled = ['merged', 'discarded'].filter(k => run?.[k]?.by === 'outside' && run[k].how === 'pr');
    if (!settled.length) continue;
    for (const k of settled) delete run[k];
    saveRun(run);
    reopened.push(run.id);
    for (const id of Object.keys(archive)) {
      if (id === `pr:${run.id}` || id === `stale:${run.id}` || (id.startsWith('plan:') && (id.endsWith(`:${run.id}`) || id.endsWith(`:${url}`)))) {
        delete archive[id];
        changed = true;
      }
    }
  }
  if (changed) saveState({ ...readState(), attention_archive: archive });
  return reopened;
}

// The phone tests' scenes (scripts/phone-keyboard): GitHub as a made-up file tells it (CHIEFMATE_PR_STATES, url -> gh's
// reading), never asked; only with CHIEFMATE_SMOKE.
const prStandIn = () => (process.env.CHIEFMATE_SMOKE && process.env.CHIEFMATE_PR_STATES) || null;

function checkLater(targets, config) {
  if (!targets.length || checking || Date.now() - lastCheck < CHECK_EVERY) return;
  checking = checkPullRequests(targets, config)
    .catch(error => console.error('Pull requests:', error.message))
    .finally(() => (checking = null));
}

/**
 * A pull request's state on GitHub ("open", "merged", "closed"), or null when gh can't tell. With "review" (one someone
 * else reviews), { state, review, reviewers } in one call.
 */
async function ghState(url, { review = false } = {}) {
  const stand = prStandIn();
  if (stand) {
    let data = null;
    try {
      data = JSON.parse(readFileSync(stand, 'utf8'))[url] ?? null;
    } catch {
      data = null;
    }
    const state = String(data?.state ?? '').toLowerCase();
    return review ? (data ? reviewOf(data) : { state: null }) : ['open', 'merged', 'closed'].includes(state) ? state : null;
  }
  if (review) {
    const r = await exec('gh', ['pr', 'view', url, '--json', 'state,reviewDecision,reviewRequests,latestReviews'], ROOT, { maxMinutes: 1 });
    // stdout and stderr come together: gh may add an upgrade notice after the JSON.
    const json = r.code === 0 ? /\{[\s\S]*\}/.exec(r.output)?.[0] : null;
    let data = null;
    try {
      data = json ? JSON.parse(json) : null;
    } catch {
      data = null;
    }
    return data ? reviewOf(data) : { state: null };
  }
  const r = await exec('gh', ['pr', 'view', url, '--json', 'state', '-q', '.state'], ROOT, { maxMinutes: 1 });
  // stdout and stderr come together: gh may add an upgrade notice after the state.
  const state = r.code === 0 ? (r.output.trim().split(/\s+/)[0] ?? '').toLowerCase() : '';
  return ['open', 'merged', 'closed'].includes(state) ? state : null;
}

/**
 * gh's reading of a pull request (state, reviewDecision, reviewRequests, latestReviews) → { state, review, reviewers }.
 * With no review required on the repository, reviewDecision is empty: the latest reviews tell it then.
 */
export function reviewOf(data = {}) {
  const state = String(data.state ?? '').toLowerCase();
  const latest = (Array.isArray(data.latestReviews) ? data.latestReviews : []).filter(r => r && typeof r === 'object');
  const decision = String(data.reviewDecision ?? '').toUpperCase();
  const review = decision === 'CHANGES_REQUESTED' || (!decision && latest.some(r => r.state === 'CHANGES_REQUESTED')) ? 'changes_requested'
    : decision === 'APPROVED' || (!decision && latest.some(r => r.state === 'APPROVED')) ? 'approved' : null;
  const name = x => String(x?.login ?? x?.name ?? x?.slug ?? '').trim();
  const asked = (Array.isArray(data.reviewRequests) ? data.reviewRequests : []).map(name);
  const reviewed = latest.map(r => name(r.author));
  const reviewers = [...new Set((asked.some(Boolean) ? asked : reviewed).filter(Boolean))].slice(0, 5);
  return { state: ['open', 'merged', 'closed'].includes(state) ? state : null, review, reviewers };
}

/** A pull request's branch can also be merged in the owner's clone. */
async function branchState(run, config) {
  if (!run.pullRequest) return localBranchState(run, config);
  const project = config?.projects?.[run.project];
  if (!project?.local_clone || !run.branch) return null;
  const git = (...args) => exec('git', args, project.local_clone, { maxMinutes: 1 });
  const base = await baseBranch(project).catch(() => null);
  if (!base) return null;
  for (const ref of [run.branch, `origin/${run.branch}`]) {
    if ((await git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`)).code !== 0) continue;
    for (const into of [base, `origin/${base}`]) if ((await git('merge-base', '--is-ancestor', ref, into)).code === 0) return 'branch';
    return null;
  }
  return null;
}

const READ_GITHUB = { pr: ghState, branch: branchState, closing: closingOf, inBase: inBranch, find: findSent };
// What stand-ins leave out reads nothing.
const READ_NOTHING = { pr: async () => null, branch: async () => null, closing: async () => null, inBase: async () => null, find: async () => null };

/**
 * Checks the pull requests and branches of the notices ("targets": { url, run }), one at a time, skipping what is
 * final or was checked in the last CHECK_EVERY. One someone else reviews ("third") is read with its review and
 * reviewers, and with its acceptance by the reviewer's own flow (src/ongithub.mjs: kept on its run); the waits on it
 * ("waits": the runs) end once it is in its base. A delivery of theirs not sent from its card ("third" with no
 * address) is looked for on GitHub, at most every LINK_EVERY, and linked when found. "ask" stands in for gh and git
 * in the tests (its pr gives a state, or { state, review, reviewers }; closing, inBase and find as in
 * src/ongithub.mjs); what it leaves out reads nothing.
 */
export async function checkPullRequests(targets, config, given = READ_GITHUB) {
  const ask = given === READ_GITHUB ? READ_GITHUB : { ...READ_NOTHING, ...given };
  lastCheck = Date.now();
  const fresh = entry => entry && (final(entry.state) || Date.now() - entry.checked < CHECK_EVERY);
  for (const { url, run, third, waits } of targets) {
    if (url && !fresh(prStates.get(url))) {
      const got = await ask.pr(url, { review: !!third });
      let entry = got && typeof got === 'object' ? got : { state: got ?? null };
      if (third) entry = await withAcceptance(url, entry, prStates.get(url), ask);
      prStates.set(url, { ...entry, checked: Date.now() });
      // GitHub out of reach (no state): what the run keeps stays.
      if (third && entry.state && run?.id && run.pullRequest === url) noteAccepted(run.id, entry.accepted ?? null, config);
    }
    if (url && waits?.length) waitsRead(url, prStates.get(url)?.state, waits, config);
    if (third && !url && run?.branch && !run.pullRequest && !run.prLink && Date.now() - (linkLooked.get(run.id) ?? 0) >= LINK_EVERY) {
      linkLooked.set(run.id, Date.now());
      const found = await ask.find(run, config);
      if (found) linkRun(run.id, found);
      if (found) continue;
    }
    if (final(url ? prStates.get(url)?.state : null) || !run?.branch) continue;
    if (!fresh(branchStates.get(run.id))) branchStates.set(run.id, { state: await ask.branch(run, config), checked: Date.now() });
  }
}

/**
 * The summary the app draws first: how many of each level are not seen yet, and the highest of them. A notice of a
 * project set aside ("standing") never counts.
 */
export function attentionSummary(items) {
  const counts = Object.fromEntries(LEVELS.map(l => [l, items.filter(i => i.level === l && !i.seen && !i.covered && !i.standing).length]));
  return { counts, top: LEVELS.find(l => counts[l]) ?? null };
}

/** Marks notices as seen ("ids"), or every notice that can be ("all" with the current list). */
export function markSeen(ids) {
  const state = readState();
  const seen = (state.attention_seen ??= {});
  for (const id of ids ?? []) if (typeof id === 'string' && id) seen[id] = new Date().toISOString();
  saveState(state);
  return Object.keys(seen).length;
}

/** Takes the seen mark off notices ("Not now" undone): they come back to the top. */
export function unmarkSeen(ids) {
  const state = readState();
  for (const id of ids ?? []) {
    delete state.attention_seen?.[id];
    // An info notice archived because it was seen comes back too.
    if (state.attention_archive?.[id]?.reason === 'seen') delete state.attention_archive[id];
  }
  saveState(state);
}
