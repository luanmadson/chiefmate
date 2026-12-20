// The queue: runs of different projects go on at the same time, up to the session's runs at once ("max_parallel", 3 by
// default; src/spending.mjs); within one project, one run at a time, in the order requested. This is what keeps agents
// from setting off other agents. When there is less room than projects waiting, the turn is fair: the room goes to the
// project that has gone longest without running.
// The owner orders it from the app (move, hold and release, "Do now", cancel), and so may the manager (cli.mjs queue,
// through the same functions), which never undoes the owner's changes; each change is kept with who made it
// (data/state.json, "queue"). A move keeps the order shown with the change: the fair turn arranges only the runs no one
// placed. A run marked as a parallel front (markFront, src/fronts.mjs) may start while another run of its project goes on.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterText, afterWaits } from './after.mjs';
import { loadConfig } from './config.mjs';
import { closeFront, frontLines, frontMark, frontsView, inFront, maxFronts, mayJoin, noteClosed, sweepFronts } from './fronts.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { activeRun, cancelLive, doingNow, editRun, execute, holdsCopy, limitPass, limitWaitCleared, live, liveRuns, stepAccount } from './runs.mjs';
import { held } from './power.mjs';
import { accountsParallel, configuredParallel, effectiveLimits } from './spending.mjs';
import { asNew, forgetEnd, listRuns, readRun, readState, readUsage, runEnded, saveRun, saveState, stepsOf } from './store.mjs';
import { accountLabel, findAccount, legacyAccount, listAccounts, projectAccount } from './accounts.mjs';
import { refreshCodexUsage } from './codexaccount.mjs';
import { identityHold, identityText } from './identity.mjs';
import { parkWaitingWhileAway } from './needs.mjs';
import { checkQuarantine, quarantineHold } from './quarantine.mjs';
import { holdReason, readSteer } from './steer.mjs';
import { terminalHold } from './terminal.mjs';
import { updating } from './update.mjs';
import { clip, now } from './util.mjs';
import { dropShelf, projectDir, runCopy } from './workspace.mjs';

/**
 * How many runs (of different projects) may go on at once now: the session's (src/spending.mjs), a boost included;
 * with several Claude accounts (src/accounts.mjs), the sum of each account's own.
 */
export const maxParallel = (config = loadConfig()) => accountsParallel(config).total;

// Crew and manager reviews can use different accounts. Count a running step where it actually started,
// including while a switch waits to take effect. Keep the project's reservation when no step is left.
function queueAccount(run, config) {
  if (typeof run === 'string') return projectAccount(config, run);
  const current = stepsOf(run).find(s => s.status === 'running' || s.status === 'pending');
  if (current?.status === 'running' && current.account) return findAccount(config, current.account);
  const project = projectAccount(config, run.project);
  return current && (project.codex || current === run.review) ? stepAccount(run, config, () => config, current).account : project;
}

/**
 * The runs to start now, in turn order (picked), while their accounts have room.
 * going: the runs going on or starting, or just their project ids when no steps are known.
 */
export function withinAccounts(picked, going, config = loadConfig(), at = Date.now()) {
  const room = new Map(accountsParallel(config, at).accounts.map(a => [a.account.id, a.parallel]));
  // A paused Codex review still owns its thread after the last project switches back.
  const forRun = run => {
    const account = queueAccount(run, config);
    if (account.codex && !room.has(account.id)) room.set(account.id, configuredParallel(config, account));
    return account;
  };
  for (const run of going.filter(Boolean)) {
    const id = forRun(run).id;
    room.set(id, (room.get(id) ?? 0) - 1);
  }
  return picked.filter(run => {
    const account = forRun(run);
    // an account missing from the settings has no room: its run starts anyway (within the total), and its first step
    // stops at once with the message that says what to fix (accountEnv), instead of waiting in the queue unseen
    if (account.missing) return true;
    if ((room.get(account.id) ?? 0) <= 0) return false;
    room.set(account.id, room.get(account.id) - 1);
    return true;
  });
}

// Runs being started (between the queue's choice and execute() registering them), so a tick never picks one twice.
const starting = new Set();
// Of those, whether each one works in a copy of its own (frontsFor), until it registers.
const startingIn = new Map();

/**
 * If Chiefmate was shut down in the middle of a step, that step goes back to the queue and goes on where it stopped (in
 * its session while Claude Code keeps it, else told what it did: src/resume.mjs). A run that had prepared its working
 * copy keeps it (holdsCopy in src/runs.mjs): what its step left uncommitted is still there.
 */
function recoverInterrupted() {
  for (const run of listRuns().filter(r => r.status === 'running')) {
    for (const step of stepsOf(run)) if (step.status === 'running') step.status = 'pending';
    Object.assign(run, { status: 'queued', resumeFirst: run.resumeFirst || !!run.prepared, note: t('Chiefmate was shut down in the middle of the work. The run continues where it stopped.') });
    saveRun(run);
  }
}

/**
 * Runs waiting their turn: queued, or waiting for the account's limit to reset, in the queue's order (the order they
 * run, with the turns among projects, is queueInTurn). The runs paused for an update of Chiefmate come first: their
 * working copy is as their step left it. runs: the records already read.
 */
export function queued(runs = listRuns()) {
  return runs
    .filter(r => r.status === 'queued' || r.status === 'waiting')
    .sort((a, b) => (b.resumeFirst ? 1 : 0) - (a.resumeFirst ? 1 : 0) || rankOf(a) - rankOf(b) || a.created.localeCompare(b.created));
}

// A run's place in the queue: the one a move gave it (the owner's or the manager's), else since when it waits (its creation, or
// its return after it ended: asNew in src/store.mjs), so new runs go last.
const rankOf = run => (Number.isFinite(run.rank) ? run.rank : Date.parse(run.requeued ?? run.created) || 0);

// A run on hold keeps its place but does not start until it is released (holdRun).
const ready = (run, at = Date.now()) => !run.onHold && (!run.notBefore || new Date(run.notBefore).getTime() <= at);

// ---------- The owner's (and the manager's) changes to the queue ----------

const MAX_CHANGES = 30;
const REASON_MAX = 200;
const ownerName = (config = loadConfig()) => config.owner || t('the owner');

/** What the queue keeps in data/state.json: the "Do now" in force (one at a time) and the latest changes, oldest first. */
export function queueState() {
  const q = readState().queue ?? {};
  return { doNow: q.doNow?.run ? q.doNow : null, changes: Array.isArray(q.changes) ? q.changes : [] };
}

/** Saves the "Do now" (undefined: unchanged) and adds a change: { by, action, run, title, project, ... }. */
function keep(change, doNow) {
  const q = queueState();
  const next = {
    doNow: doNow === undefined ? q.doNow : doNow,
    changes: change ? [...q.changes, { at: now(), ...change }].slice(-MAX_CHANGES) : q.changes,
  };
  saveState({ ...readState(), queue: next });
  return next;
}

const runRef = run => ({ run: run.id, title: run.title, project: run.project });

/** The owner's "Do now" still in force: null once its run ended (done, failed or canceled) or is gone. */
export function activeDoNow(runs = listRuns(), d = queueState().doNow) {
  if (!d) return null;
  const run = runs.find(r => r.id === d.run);
  return run && !runEnded(run) ? d : null;
}

/**
 * Whether the owner's "Do now" keeps a run waiting: the other runs of its project (scope "project") or every other run
 * ("all"). Never the run it is for, nor a run that keeps that project's working copy: it must resume first anyway.
 */
export function heldByDoNow(run, d) {
  if (!d || run.id === d.run) return false;
  if (run.project === d.project) return !holdsCopy(run);
  // a "Do now" run that can't start now (doNowBlock) holds no other project's run meanwhile
  return d.scope === 'all' && !d.blocked;
}

/**
 * Why the run of the owner's "Do now" can't start now, so it holds no other project's run meanwhile (heldByDoNow), or
 * null: { why: "copy", run, title } (another run of its project, paused in the middle of its work, keeps the working
 * copy), { why: "limit", until } (it waits for its account's usage limit), { why: "network", until } (it waits for the
 * connection to the AI service: networkWait in src/runs.mjs), { why: "sign_in", account } (it waits for its account's
 * sign-in: accountHoldOf) or { why: "session" } (the owner's free terminal is open on its project).
 * runs: the records read; holds: accountHolds; terminal: terminalHold (a stand-in in the tests).
 */
export function doNowBlock(run, { runs = listRuns(), holds = new Map(), config = loadConfig(), at = Date.now(), terminal = terminalHold } = {}) {
  if (!run || runEnded(run) || ['running', 'paused'].includes(run.status)) return null;
  const holder = holdsCopy(run) || joins(run, config) ? null : runs.find(r => r.id !== run.id && r.project === run.project && holdsCopy(r) && !inFront(r));
  if (holder) return { why: 'copy', run: holder.id, title: holder.title };
  if (run.status === 'waiting' && run.limitWait && run.notBefore && Date.parse(run.notBefore) > at) return { why: 'limit', until: run.notBefore };
  if (run.networkWait && run.notBefore && Date.parse(run.notBefore) > at) return { why: 'network', until: run.notBefore };
  const hold = accountHoldOf(run, holds, config);
  if (hold) return { why: 'sign_in', account: hold.account };
  if (terminal(run.project)) return { why: 'session' };
  return null;
}

/** The owner's "Do now" in force (activeDoNow) with what keeps its run from starting now ("blocked": doNowBlock), or null. */
export function doNowNow(runs = listRuns(), d = queueState().doNow, { holds, config = loadConfig(), at = Date.now() } = {}) {
  const active = activeDoNow(runs, d);
  if (!active) return null;
  const blocked = doNowBlock(runs.find(r => r.id === active.run), { runs, holds: holds ?? accountHolds(config), config, at });
  return blocked ? { ...active, blocked } : active;
}

/** Why a "Do now" run can't start now (doNowBlock), for the manager. */
export function doNowBlockText(b, config = loadConfig()) {
  if (!b) return '';
  if (b.why === 'copy') return `it can't start yet: "${b.title}" [${b.run}] of its project is paused and keeps the working copy; it starts once that run resumes and ends`;
  if (b.why === 'limit') return `it can't start yet: its account is at its usage limit until ${formatDateTime(b.until)}`;
  if (b.why === 'network') return `it can't start yet: it waits for the connection to the AI service, trying again at ${formatDateTime(b.until)} (cancel and resume runs its step at once)`;
  if (b.why === 'sign_in') return `it can't start yet: its account ${accountLabel(findAccount(config, b.account))} waits for a sign-in`;
  return `it can't start yet: ${ownerName(config)}'s free terminal is open on its project`;
}

/**
 * Why a run of the queue waits for a person, for the app and the manager: held by the owner or the manager, with the
 * reason given, or by the owner's "Do now" of another run (doNow). Null when nothing holds it.
 */
export function holdOf(run, d) {
  if (run.onHold) return { by: run.onHold.by === 'owner' ? 'owner' : 'manager', at: run.onHold.at ?? null, reason: run.onHold.reason ?? null, doNow: null };
  if (heldByDoNow(run, d)) return { by: d.by ?? 'owner', at: d.at ?? null, reason: null, doNow: { run: d.run, title: d.title, project: d.project, scope: d.scope } };
  return null;
}

/**
 * A run's pass past the limits while it lasts (limitPass in src/runs.mjs), for the app and the manager: { by ("owner",
 * "manager", "agent", or null: given before who gave it was kept), at, step (the step it lets run, once that began) },
 * else null.
 */
export function passMark(run) {
  const pass = limitPass(run);
  return pass ? { by: pass.by ?? null, at: pass.at ?? null, step: pass.step ?? null } : null;
}

/**
 * By account id, why its runs wait for its sign-in (identityHold in src/identity.mjs: another identity signed in to its
 * folder, the same as another account's, or no one), or nothing: read once for the whole queue.
 */
export const accountHolds = (config = loadConfig()) => new Map(listAccounts(config).map(a => [a.id, identityHold(a)]).filter(([, h]) => h));

/** Why a run waits for its account's sign-in (accountHolds), or null. */
export const accountHoldOf = (run, holds, config = loadConfig()) => holds?.get(queueAccount(run, config).id) ?? null;

/**
 * What the app shows of a run in the queue beyond its summary: its hold, who placed it, whether it is the one to do now,
 * whether it resumes first (first: it stays ahead of the others; keepsCopy: it keeps its project's working copy), its
 * pass past the limits (pastLimits: passMark), the hold of its account's sign-in (accountHold; holds: accountHolds) and
 * the paused run of its project whose working copy it waits for (waitsForCopy: its id; copyOf: its title; holders:
 * copyHolders; runs: the records read). shelved: its uncommitted work is put aside, and canceling it deletes that work.
 * The runs whose work it waits for (--after, src/after.mjs) come in its summary (waitsAfter).
 */
export const queueMarks = (run, d, holds = null, config = undefined, holders = null, runs = []) => ({
  hold: holdOf(run, d), movedBy: run.movedBy ?? null, doNow: !!d && d.run === run.id, first: !!run.resumeFirst, keepsCopy: holdsCopy(run),
  pastLimits: passMark(run), accountHold: holds ? accountHoldOf(run, holds, config) : null,
  shelved: !!run.shelf, ...copyWait(run, holders, runs),
  // its project's room for parallel fronts (src/fronts.mjs): max_fronts, and why a marked run waits for its project
  maxFronts: maxFronts(config ?? loadConfig(), run.project), ...(frontMark(run) ? { frontWait: frontWait(run, goingByProject(), config ?? loadConfig()) } : {}),
});

/** How many runs of each project go on now (or start), by project. */
function goingByProject() {
  const n = new Map();
  for (const l of liveRuns()) n.set(l.project, (n.get(l.project) ?? 0) + 1);
  for (const id of starting) {
    const project = readRun(id)?.project;
    if (project) n.set(project, (n.get(project) ?? 0) + 1);
  }
  return n;
}

/**
 * Why a parallel front of the queue waits for its project (going: goingByProject): its project allows one run at a
 * time ("off", max_fronts 1) or already has max_fronts runs going on ("full"); null when it may join them, or for a run
 * not marked.
 */
export function frontWait(run, going, config = loadConfig()) {
  if (!frontMark(run) && !inFront(run)) return null;
  const n = going.get(run.project) ?? 0;
  const max = maxFronts(config, run.project);
  if (!n) return null;
  if (max <= 1) return { why: 'off', going: n, max };
  return n >= max ? { why: 'full', going: n, max } : null;
}

/** frontWait for the manager, after a comma ('' for none). */
const frontWaitText = w => (!w ? '' : w.why === 'off'
  ? `, but its project allows one run at a time (max_fronts 1): it WAITS for the run of its project like any other`
  : `, WAITS: its project already has ${w.going} runs going on, its max_fronts`);

/** The paused run whose working copy a run waits for: { waitsForCopy (its id), copyOf (its title) }, null in both for none. */
export function copyWait(run, holders, runs = []) {
  const id = holders && waitsForCopy(run, holders) ? [...holders.get(run.project)][0] : null;
  return { waitsForCopy: id, copyOf: id ? runs.find(r => r.id === id)?.title ?? id : null };
}

/** Why a run waits for its project's working copy, for the manager (wait: copyWait), or ''. */
export const copyWaitText = wait => (wait.waitsForCopy
  ? `WAITS for the paused run "${wait.copyOf}" [${wait.waitsForCopy}], which keeps its project's working copy: it starts once that run resumes and ends, or is canceled (canceling it deletes what its agent had not committed yet; its commits stay)` : '');

/** Why a run waits for its account's sign-in, for the manager (hold: identityHold). */
export function accountHoldText(hold, config = loadConfig()) {
  const name = id => accountLabel(findAccount(config, id));
  const why = {
    changed: `another identity is signed in to its folder (${identityText(hold.now)}, pinned ${identityText(hold.before)})`,
    duplicate: `its folder shows the same identity as ${hold.other ? name(hold.other) : 'another account'}'s (${identityText(hold.now)})`,
    signed_out: 'no one is signed in to its folder',
    signing_in: 'an assisted sign-in is going on in its folder',
  }[hold.state] ?? hold.state;
  if (hold.state === 'signing_in') return `WAITS for its Claude account ${name(hold.account)}'s sign-in since ${formatDateTime(hold.since)}: ${why}; it starts once that sign-in is verified (or gives up after 45 minutes)`;
  return `WAITS for its Claude account ${name(hold.account)}'s sign-in since ${formatDateTime(hold.since)}: ${why}; it starts once you confirm it (node src/cli.mjs accounts confirm ${hold.account}) or a verified sign-in comes in`;
}

/**
 * A pass past the limits for the manager, in a few words (pass: passMark): who gave it and when, and how far it goes.
 * owner: the owner's name.
 */
export function passText(pass, owner = t('the owner')) {
  if (!pass) return '';
  const who = { owner, manager: 'you', agent: 'an agent' }[pass.by] ?? 'someone (given before Chiefmate kept who)';
  const when = pass.at ? ` (${formatDateTime(pass.at)})` : '';
  return pass.step
    ? `step ${pass.step} runs past the limits, as ${who} allowed${when}; the next step checks them again`
    : `resumed past the limits by ${who}${when}: it starts even over its account's pause, and only the step it resumes runs past them`;
}

/** The queue's controls for the app: the "Do now" in force and the latest changes, newest first. */
export function queueControl(runs = listRuns()) {
  const q = queueState();
  return { doNow: doNowNow(runs, q.doNow), changes: q.changes.slice(-10).reverse() };
}

/** A run of the queue, for changing it: refused when it is not there, or already starting. */
function inQueue(id) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(t('Run not found.'));
  if (!['queued', 'waiting'].includes(run.status) || live.has(run.id) || starting.has(run.id)) {
    throw new Error(t('This run is not waiting in the queue (it is {status}).', { status: live.has(run.id) || starting.has(run.id) ? 'running' : run.status }));
  }
  return run;
}

/**
 * Where a move puts a run (where: "top", "up", "down", "before" or "after" another run) in the queue without it
 * (order), from its place (from). The runs that resume first (resumeFirst) stay ahead of the others. A move by the
 * manager never undoes the owner's order: it may not move a run the owner placed or held, nor carry a run past one the
 * owner placed. Returns the new place.
 */
export function placeFor(run, from, order, { before = null, after = null, top = false, up = false, down = false } = {}, by = 'manager', owner = t('the owner')) {
  let at;
  if (top) at = 0;
  else if (up) at = from - 1;
  else if (down) at = from + 1;
  else if (before || after) {
    const other = String(before ?? after);
    const i = order.findIndex(r => r.id === other);
    if (i < 0) throw new Error(t('{id} is not in the queue.', { id: other }));
    at = before ? i : i + 1;
  } else throw new Error(t('Say where: --before <run> or --top.'));
  const firsts = order.filter(r => r.resumeFirst).length;
  at = run.resumeFirst ? Math.min(Math.max(at, 0), firsts) : Math.min(Math.max(at, firsts), order.length);
  if (by !== 'owner') {
    if (run.movedBy === 'owner' || run.onHold?.by === 'owner') throw new Error(t('{owner} placed or held this run: only they move it.', { owner }));
    const passed = at < from ? order.slice(at, from) : order.slice(from, at);
    const theirs = passed.find(r => r.movedBy === 'owner');
    if (theirs) throw new Error(t('{owner} placed "{title}" where it is: no run moves past it without them.', { owner, title: theirs.title }));
  }
  return at;
}

/**
 * Moves a run in the queue as it is shown, in the order the turns go (where: see placeFor). The queue keeps that order
 * with the change from then on: every run in it gets its place (rank), so the fair turn no longer rearranges them, and
 * new runs go after them, in turn among themselves (turnOrder). One run per project still goes at a time. by: "owner"
 * or "manager"; record: false leaves recording the change and nudging the queue to the caller. Returns the queue, in order.
 */
export function moveInQueue(id, where = {}, by = 'manager', { record = true } = {}) {
  const run = inQueue(id);
  const all = queueInTurn();
  const from = all.findIndex(r => r.id === run.id);
  const order = all.filter(r => r.id !== run.id);
  const at = placeFor(run, from, order, where, by, ownerName());
  // where it is already: nothing to change once that place is kept (shown there by the fair turn alone, it may lose it)
  if (at === from && (placed(run) || goesFirst(run))) return all;
  order.splice(at, 0, run);
  order.forEach((r, i) => {
    if (r === run) Object.assign(r, { movedBy: by, movedAt: now() });
    else if (r.rank === i) return;
    r.rank = i;
    saveRun(r);
  });
  const to = where.top ? 'top' : where.up ? 'up' : where.down ? 'down' : 'place';
  if (record) {
    keep({ by, action: 'move', ...runRef(run), to, place: at + 1 });
    nudgeQueue();
  }
  return queueInTurn();
}

/**
 * Holds a run of the queue without canceling it (hold true), with the reason given, or lets it go again (false). The
 * manager never releases (nor holds again) a run the owner held. A run that keeps its project's working copy is never
 * held: its whole project would stop behind it; nor the run of the "Do now" in force: the runs it holds would wait for
 * nothing. Returns the run.
 */
export function holdRun(id, hold = true, by = 'manager', reason = null) {
  const run = inQueue(id);
  if (by !== 'owner' && run.onHold?.by === 'owner') throw new Error(t('{owner} held this run: only they release it.', { owner: ownerName() }));
  if (hold && holdsCopy(run) && !inFront(run)) throw new Error(t("This run resumes first: it keeps its project's working copy, so holding it would stop the whole project. Cancel it instead, or pause the project in Focus."));
  if (hold && activeDoNow()?.run === run.id) throw new Error(t('This is the run to do now: end its "Do now" first (Release the others), then hold it.'));
  if (!hold && !run.onHold) return run;
  const why = clip(reason, REASON_MAX) || null;
  if (hold) run.onHold = { at: now(), by, reason: why };
  else delete run.onHold;
  saveRun(run);
  keep({ by, action: hold ? 'hold' : 'release', ...runRef(run), ...(hold && why ? { reason: why } : {}) });
  if (!hold) nudgeQueue();
  return run;
}

/**
 * Marks a run as a parallel front (on: it may start while another run of its project goes on, src/fronts.mjs), or
 * takes the mark off (false), with who did it ("owner" or "manager") and the reason given. Only a run that waits (in the
 * queue, or paused), never one going on or ended. The manager never changes the owner's mark. A run already working in
 * a copy of its own keeps it, and its mark, until it ends. Returns the run.
 */
export function markFront(id, on = true, by = 'manager', reason = null) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(t('Run not found.'));
  if (!['queued', 'waiting', 'paused'].includes(run.status) || live.has(run.id) || starting.has(run.id)) {
    throw new Error(t('Only a run that waits (in the queue or paused) is marked as a parallel front, or has that mark taken off (this one is {status}).', { status: live.has(run.id) || starting.has(run.id) ? 'running' : run.status }));
  }
  const mark = frontMark(run);
  if (by !== 'owner' && mark?.by === 'owner') throw new Error(t('{owner} marked this run as a parallel front: only they change it.', { owner: ownerName() }));
  const why = clip(reason, REASON_MAX) || null;
  if (on) {
    run.front = { ...(run.front ?? {}), by, at: now() };
    if (why) run.front.reason = why;
    else delete run.front.reason;
  } else {
    if (!mark) return run;
    if (inFront(run)) throw new Error(t('This run already works in a copy of its own: it stays a parallel front until it ends.'));
    delete run.front;
  }
  saveRun(run);
  keep({ by, action: on ? 'front' : 'no-front', ...runRef(run), ...(on && why ? { reason: why } : {}) });
  nudgeQueue();
  return run;
}

/**
 * The owner's "Do now in parallel": the run is marked as a parallel front (markFront) and goes to the top of the queue,
 * released if held and no longer waiting for other runs' work, like "Do now"; but no other run waits for it: it starts
 * beside the run of its project going on, as soon as max_parallel, its account and max_fronts allow. Returns the run.
 */
export function frontNow(id, by = 'owner', reason = null) {
  if (by !== 'owner') throw new Error(t('"Do now in parallel" is only for {owner}.', { owner: ownerName() }));
  const run = inQueue(id);
  if (maxFronts(loadConfig(), run.project) <= 1) throw new Error(t('Its project allows one run at a time (max_fronts 1): use "Do now" instead.'));
  markFront(run.id, true, by, reason);
  moveInQueue(run.id, { top: true }, by);
  const fresh = readRun(run.id);
  delete fresh.onHold;
  if (fresh.after) Object.assign(fresh, { after: null, afterBy: by });
  saveRun(Object.assign(fresh, { movedBy: by, movedAt: now() }));
  nudgeQueue();
  return fresh;
}

/**
 * The owner's "Do now": the run goes to the top of the queue and, until it ends, the other runs wait: those of its
 * project (scope "project") or every other one ("all"). It takes the place of an earlier "Do now", and the queue lets
 * the others go by itself once the run ends (settleDoNow). Returns the queue's controls.
 */
export function doNow(id, scope = 'project', by = 'owner') {
  if (by !== 'owner') throw new Error(t('"Do now" is only for {owner}.', { owner: ownerName() }));
  if (!['project', 'all'].includes(scope)) throw new Error(t('Choose which runs wait: those of its project, or all the others.'));
  const run = inQueue(id);
  moveInQueue(run.id, { top: true }, by, { record: false });
  // the run to do now is the owner's: released if held, and marked as placed by them even when it was first already
  const fresh = readRun(run.id);
  delete fresh.onHold;
  // nor does it wait for another run's work: the owner asked for it now
  if (fresh.after) Object.assign(fresh, { after: null, afterBy: by });
  saveRun(Object.assign(fresh, { movedBy: by, movedAt: now() }));
  const d = { ...runRef(run), scope, at: now(), by };
  keep({ by, action: 'do-now', ...runRef(run), scope }, d);
  nudgeQueue();
  return queueControl();
}

/** Ends the owner's "Do now" before its run ends: the other runs go on at once. Returns the queue's controls. */
export function endDoNow(by = 'owner') {
  const d = queueState().doNow;
  if (!d) return queueControl();
  if (by !== 'owner') throw new Error(t('{owner} chose "Do now": only they end it.', { owner: ownerName() }));
  keep({ by, action: 'do-now-end', run: d.run, title: d.title, project: d.project }, null);
  nudgeQueue();
  return queueControl();
}

/**
 * Lets a run start without waiting for the runs it depends on (--after, src/after.mjs). The manager never drops a wait
 * the owner gave. Returns the run.
 */
export function dropWait(id, by = 'manager') {
  const run = inQueue(id);
  if (!run.after?.length) return run;
  checkWaitBy(run, by);
  Object.assign(run, { after: null, afterBy: by });
  saveRun(run);
  keep({ by, action: 'no-wait', ...runRef(run) });
  nudgeQueue();
  return run;
}

/** What a run waits for, once the owner chose it (given or dropped), is theirs to change. */
function checkWaitBy(run, by) {
  if (by !== 'owner' && run.afterBy === 'owner') throw new Error(t('{owner} chose what this run waits for: only they change it.', { owner: ownerName() }));
}

/** Cancels a run of the queue from the queue's own controls, recorded with who did it. */
export function cancelQueued(id, by = 'manager') {
  const run = inQueue(id);
  const d = activeDoNow();
  if (by !== 'owner' && (run.onHold?.by === 'owner' || run.movedBy === 'owner' || d?.run === run.id)) {
    throw new Error(t('{owner} placed or held this run: only they cancel it.', { owner: ownerName() }));
  }
  const status = cancel(run.id);
  keep({ by, action: 'cancel', ...runRef(run) });
  return status;
}

/** Ends a "Do now" whose run ended, once, so the others go on. Returns the "Do now" still in force, or null. */
function settleDoNow(runs) {
  const d = queueState().doNow;
  if (!d || activeDoNow(runs, d)) return d;
  keep({ by: 'auto', action: 'do-now-ended', run: d.run, title: d.title, project: d.project, status: runs.find(r => r.id === d.run)?.status ?? null }, null);
  return null;
}

/** A change, for the manager, in a few words. */
function changeText(c, owner) {
  const who = c.by === 'owner' ? owner : c.by === 'auto' ? 'Chiefmate' : 'you';
  const what = {
    move: `moved "${c.title}" ${c.to === 'top' ? 'to the top' : c.to === 'up' ? 'up one place' : c.to === 'down' ? 'down one place' : `to place ${c.place}`}`,
    hold: `held "${c.title}"${c.reason ? ` (why: ${c.reason})` : ''}`,
    release: `released "${c.title}"`,
    'do-now': `put "${c.title}" on "Do now" (${c.scope === 'all' ? 'every other run waits' : `the other runs of ${c.project} wait`} until it ends)`,
    'do-now-end': `ended the "Do now" of "${c.title}"`,
    'do-now-ended': `ended the "Do now" of "${c.title}", as its run ended${c.status ? ` (${c.status})` : ''}`,
    cancel: `canceled "${c.title}" in the queue`,
    'no-wait': `let "${c.title}" start without waiting for other runs' work`,
    front: `marked "${c.title}" as a parallel front${c.reason ? ` (why: ${c.reason})` : ''}`,
    'no-front': `took the parallel front mark off "${c.title}"`,
  }[c.action] ?? `${c.action} "${c.title}"`;
  return `${formatDateTime(c.at)}, ${who} ${what}`;
}

/**
 * The manager's lines about the queue: its order, with what holds each run and why, the owner's "Do now", and the
 * latest changes, the owner's being theirs to keep.
 */
export function queueManagerLines(config = loadConfig(), runs = listRuns(), at = Date.now(), holds = accountHolds(config)) {
  const owner = ownerName(config);
  const d = doNowNow(runs, undefined, { holds, config });
  const holders = copyHolders(runs);
  const going = goingByProject();
  const entry = (r, i) => {
    const h = holdOf(r, d);
    const hold = !h ? '' : h.doNow ? `, waits for ${owner}'s "Do now"` : `, ON HOLD by ${h.by === 'owner' ? owner : 'you'}${h.reason ? ` (why: ${h.reason})` : ''} until released`;
    const placed = r.movedBy === 'owner' ? `, placed here by ${owner}` : '';
    const pass = passMark(r) ? `, ${passText(passMark(r), owner)}` : '';
    const signIn = accountHoldOf(r, holds, config) ? `, ${accountHoldText(accountHoldOf(r, holds, config), config)}` : '';
    const copy = copyWaitText(copyWait(r, holders, runs));
    const after = afterText(afterWaits(r));
    const front = frontMark(r) ? `, PARALLEL FRONT marked by ${frontMark(r).by === 'owner' ? owner : 'you'}${frontMark(r).reason ? ` (why: ${frontMark(r).reason})` : ''}${frontWaitText(frontWait(r, going, config))}` : '';
    return `${i + 1}. ${r.title} [${r.id}] (project ${r.project}${front}${hold}${copy ? `, ${copy}` : ''}${after ? `, ${after}` : ''}${signIn}${placed}${pass}${r.notBefore ? `, not before ${formatDateTime(r.notBefore)}` : ''})`;
  };
  // in the order the turns go (turnOrder): the runs placed by a move as given, the others in turn among projects
  const queue = queueInTurn(runs);
  // with a parallel front in the queue, the line says it may start beside another run of its project
  const rule = queue.some(frontMark) ? "one run per project at a time; a run marked as a parallel front may start beside another run of its project, up to the project's max_fronts" : 'one run per project at a time';
  const lines = [queue.length ? `Queue, in the order the turns go (${rule}): ${queue.map(entry).join('; ')}.` : 'Queue: empty.'];
  // the parallel fronts (who marked them and why, max_fronts, files in common) and the own copies kept (src/fronts.mjs)
  lines.push(...frontLines(frontsView(runs, config, { ended: runEnded }), { owner, manager: 'you' }));
  if (d) lines.push(`${owner}'s "Do now": "${d.title}" [${d.run}] goes first, and until it ends ${d.scope === 'all' ? 'no other run starts' : `no other run of ${d.project} starts`}; then the others go on by themselves.${d.blocked ? ` Now ${doNowBlockText(d.blocked, config)}, so the other projects' runs go on meanwhile.` : ''}`);
  const recent = queueState().changes.filter(c => at - Date.parse(c.at) < 24 * 3600_000).slice(-8);
  if (recent.some(c => c.by === 'owner')) {
    lines.push(`Changes to the queue in the last 24 hours: ${recent.map(c => changeText(c, owner)).join('; ')}. ${owner}'s changes (order, holds, "Do now", cancellations) are theirs: never undo them (move, release, hold again, cancel or queue again against them) unless ${owner} asks.`);
  }
  return lines;
}

/** Changes a run still in the queue (src/runs.mjs, editRun), never one starting now. */
export function editQueued(id, changes, options) {
  // --parallel / --no-parallel: the parallel front's mark, also on a paused run (markFront)
  if (changes?.parallel != null) {
    const marked = markFront(id, changes.parallel === true || changes.parallel === 'true', options?.by ?? 'manager', changes.reason ?? null);
    const { parallel, reason, ...rest } = changes;
    if (!Object.values(rest).some(v => v != null)) return marked;
    changes = rest;
  }
  const run = inQueue(id);
  if (changes?.after != null) {
    checkWaitBy(run, options?.by ?? 'manager');
    if (activeDoNow()?.run === run.id) throw new Error(t('This is the run to do now: it waits for no other run.'));
  }
  return editRun(id, changes, options);
}

/** A run marked to go before the others: paused for an update or a shutdown (resumeFirst). A new mark joins here. */
export const goesFirst = run => !!run.resumeFirst;

/** By project, when it last ran: its latest run's end, or start while it hasn't ended. A project never run has none. */
export function lastRan(runs = listRuns()) {
  const ran = new Map();
  for (const r of runs) {
    const at = r.started ? r.ended ?? r.started : null;
    if (at && at > (ran.get(r.project) ?? '')) ran.set(r.project, at);
  }
  return ran;
}

// A run placed by a move (the owner's or the manager's: moveInQueue gives every run then in the queue its rank): it keeps
// the order given, which the fair turn never rearranges.
const placed = run => !goesFirst(run) && Number.isFinite(run.rank);

// The turn among projects: the runs marked to go first, then the runs placed by a move in the order given, then the
// project that has gone longest without running (one never run first), then the queue's order.
const byTurn = ran => (a, b) => (goesFirst(b.run) ? 1 : 0) - (goesFirst(a.run) ? 1 : 0)
  || (placed(b.run) ? 1 : 0) - (placed(a.run) ? 1 : 0) || (placed(a.run) ? a.run.rank - b.run.rank : 0)
  || (ran.get(a.run.project) ?? '').localeCompare(ran.get(b.run.project) ?? '') || a.order - b.order;

/**
 * Which runs of the queue start now: the first ready run of each project that has nothing going on, while there is
 * room under the limit; with less room than such projects, the turn decides (byTurn), so a long queue of one project
 * doesn't hold up the others. queue: in the queue's order; busy: the projects with a run going on (or starting); free:
 * the room left; holders: by project, the runs paused in the middle of their work, which keep its working copy
 * (copyHolders); ran: lastRan.
 */
export function pickNext(queue, busy, free, at = Date.now(), holders = new Map(), ran = new Map(), config = null) {
  const going = new Map();
  for (const project of busy) going.set(project, (going.get(project) ?? 0) + 1);
  const firsts = [];
  for (const run of queue) {
    // One run per project at a time: the others wait in order. A run not ready yet (waiting for a limit or a start
    // time) doesn't hold up the ones behind it, as before. Only a parallel front may join a project with runs going on.
    const n = going.get(run.project) ?? 0;
    if (!ready(run, at) || (n && !joinsNow(run, n, config))) continue;
    // A run paused in the middle of its work keeps the project's working copy: only such a run may start there, so no
    // other one prepares the copy (checkout, reset, clean) under it. A parallel front works in a copy of its own.
    if (waitsForCopy(run, holders, config)) continue;
    going.set(run.project, n + 1);
    firsts.push({ run, order: firsts.length });
  }
  return firsts.sort(byTurn(ran)).slice(0, Math.max(0, free)).map(x => x.run);
}

/**
 * The queue in the order its turns go, for the app and the manager: the runs marked to go first, then those placed by a
 * move in the order given, then the others round by round, one run per project, the projects in turn (byTurn); within a
 * project, the queue's order.
 */
export function turnOrder(queue, ran = new Map()) {
  const byProject = new Map();
  for (const run of queue.filter(r => !placed(r))) byProject.set(run.project, [...(byProject.get(run.project) ?? []), run]);
  const projects = [...byProject.values()].map((runs, order) => ({ run: runs[0], runs, order })).sort(byTurn(ran));
  const rounds = Math.max(0, ...projects.map(p => p.runs.length));
  const turns = Array.from({ length: rounds }, (_, i) => projects.map(p => p.runs[i]).filter(Boolean)).flat();
  return [...turns.filter(goesFirst), ...queue.filter(placed), ...turns.filter(r => !goesFirst(r))];
}

/** The queue now, in the order its turns go (turnOrder). runs: the records already read, if any. */
export const queueInTurn = (runs = listRuns()) => turnOrder(queued(runs), lastRan(runs));

/**
 * By project, the ids of the runs that keep its working copy while they are not going on (holdsCopy in src/runs.mjs).
 * A parallel front's run keeps its own copy, never the project's.
 */
export function copyHolders(runs = listRuns()) {
  const holders = new Map();
  for (const run of runs.filter(r => holdsCopy(r) && !inFront(r))) holders.set(run.project, (holders.get(run.project) ?? new Set()).add(run.id));
  return holders;
}

/** Whether a run may work beside the project's other runs: a parallel front where max_fronts allows it (mayJoin). */
const joins = (run, config) => (frontMark(run) || inFront(run) ? mayJoin(run, config ?? loadConfig()) : false);

/**
 * Whether a run of the queue may start while n runs of its project go on (or start): a parallel front, or the run that
 * keeps the project's working copy (the others going on are then parallel fronts, in their own copies), while they
 * are fewer than the project's max_fronts. Any other run waits for its project to be free.
 */
function joinsNow(run, n, config) {
  const resumesCopy = holdsCopy(run) && !inFront(run);
  if (!frontMark(run) && !inFront(run) && !resumesCopy) return false;
  const limit = maxFronts(config ?? loadConfig(), run.project);
  return n < limit && (resumesCopy ? limit > 1 : joins(run, config));
}

/** Whether a run waits for another run of its project that keeps the working copy (holders: copyHolders). */
const waitsForCopy = (run, holders, config = null) => !!holders.get(run.project)?.size && !holders.get(run.project).has(run.id) && !joins(run, config);

/**
 * Of the runs about to start (batch), those that work in a copy of their own: the parallel fronts whose project's
 * working copy is taken (a run going on there, a paused run keeping it, or a run of the batch that needs it), and those
 * that already have one. Every other run takes the project's working copy, as always. Returns their ids.
 */
export function frontsFor(batch, runs = listRuns(), going = liveRuns(), holders = copyHolders(runs)) {
  const taken = new Set([...going.filter(l => !l.front).map(l => l.project), ...holders.keys()]);
  for (const [id, own] of startingIn) if (!own) taken.add(readRun(id)?.project);
  const needsCopy = r => (!frontMark(r) && !inFront(r)) || (holdsCopy(r) && !inFront(r));
  for (const r of batch.filter(needsCopy)) taken.add(r.project);
  const own = new Set();
  for (const r of batch.filter(r => !needsCopy(r))) {
    if (inFront(r) || taken.has(r.project)) own.add(r.id);
    else taken.add(r.project);
  }
  return own;
}

/** The runs going on or starting, with their steps for the account check. */
function busyRuns() {
  const runs = liveRuns().map(l => activeRun(l.run) ?? readRun(l.run) ?? { project: l.project });
  for (const id of starting) runs.push(readRun(id));
  return runs.filter(Boolean);
}

/**
 * The project in focus: the oldest run going on now (with the others in "others") or, when nothing runs, the next
 * run in the queue (the first one ready to start, else the one that waits the least). Null when there is neither.
 */
export function focus(config = loadConfig(), { runs: known = null } = {}) {
  const about = run => ({
    project: run.project, projectName: config.projects?.[run.project]?.name ?? run.project,
    run: run.id, title: run.title, summary: run.summary ?? null, kind: run.kind, mission: run.mission ?? null,
  });
  const running = liveRuns()
    .map(l => {
      const run = activeRun(l.run) ?? readRun(l.run);
      return run ? { state: 'running', ...about(run), agent: l.agent, step: l.step, doing: doingNow(l), since: run.started ?? l.started } : null;
    })
    .filter(Boolean);
  if (running.length) return { ...running[0], others: running.slice(1) };
  // a run of a project the owner's focus holds (src/steer.mjs) is never next: it waits for the focus to end; nor one
  // that waits for a paused run of its project (copyHolders), nor one held in the queue or by the owner's "Do now", nor
  // one that waits for another run's work (src/after.mjs), nor one of a project waiting for a quarantined file, for the owner's free terminal (src/terminal.mjs) or for its
  // account's sign-in (src/identity.mjs)
  const steer = readSteer();
  const runs = known ?? listRuns();
  const holders = copyHolders(runs);
  const holds = accountHolds(config);
  const d = doNowNow(runs, undefined, { holds, config });
  const queue = queued(runs).filter(r => !r.onHold && !heldByDoNow(r, d) && !holdReason(r.project, steer) && !waitsForCopy(r, holders, config) && !afterWaits(r).length && !quarantineHold(r.project) && !terminalHold(r.project) && !accountHoldOf(r, holds, config));
  const next = pickNext(queue, [], 1, Date.now(), holders, lastRan(runs), config)[0] ?? [...queue].sort((a, b) => a.notBefore.localeCompare(b.notBefore))[0];
  if (!next) return null;
  const agent = stepsOf(next).find(s => s.status === 'pending')?.agent ?? null;
  return { state: 'next', ...about(next), agent, status: next.status, notBefore: next.notBefore ?? null, others: [] };
}

// Only the process that started the queue (the server) runs it: never a command line, nor the smoke test's server.
let queueStarted = false;

function tick() {
  if (!queueStarted) return;
  // While an update of Chiefmate is being installed, on standby or while Chiefmate stops, nothing starts: the queue
  // goes on after it.
  if (updating() || held()) return;
  // In away mode, a run left waiting for the owner too long is parked: its project's next run takes the turn.
  parkWaitingWhileAway();
  // A project waiting for a file the antivirus probably took goes on once the file can be read (checked every few minutes).
  checkQuarantine();
  const config = loadConfig();
  const runs = listRuns();
  // The owner's "Do now" ends with its run: the others go on by themselves.
  const settled = settleDoNow(runs);
  const queue = queued(runs).filter(r => !live.has(r.id) && !starting.has(r.id));
  const waiting = queue.filter(run => run.status === 'waiting' && !ready(run));
  if (waiting.length) {
    // the session's pause (src/spending.mjs) in place of the 5-hour limit: a boost or a new mode counts at once; each
    // run against its own project's account (src/accounts.mjs)
    // a wait recorded before accounts was made on the account of that time (legacyAccount)
    const legacy = legacyAccount(config).id;
    for (const run of waiting) {
      // A review can wait on a different account from the crew's.
      const account = stepAccount(run, config, () => config).account;
      const usage = account.codex ? refreshCodexUsage(account) : readUsage(account);
      if (!limitWaitCleared(run, effectiveLimits(config, undefined, undefined, account), usage, account, legacy)) continue;
      Object.assign(run, { status: 'queued', notBefore: null, note: null });
      delete run.limitWait;
      saveRun(run);
    }
  }
  const batch = startable(runs, queue, settled, config);
  // the parallel fronts that work in a copy of their own: it is made from the project's clone, so that must be there
  const own = frontsFor(batch, runs);
  for (const next of batch) {
    if (own.has(next.id) && !inFront(next) && !existsSync(path.join(projectDir(next.project), '.git'))) continue;
    starting.add(next.id);
    startingIn.set(next.id, own.has(next.id));
    // Each run goes on by itself; the queue looks again as soon as one ends.
    Promise.resolve()
      .then(() => {
        starting.delete(next.id);
        startingIn.delete(next.id);
        return execute(next, { front: own.has(next.id) });
      })
      .catch(error => console.error('Queue:', error))
      .finally(() => {
        starting.delete(next.id);
        startingIn.delete(next.id);
        setImmediate(nudgeQueue);
      });
  }
}

/** The runs to start now, in turn order. runs: every record; queue: the ones waiting; settled: the "Do now" in force. */
function startable(runs, queue, settled, config) {
  const free = maxParallel(config) - live.size - starting.size;
  if (free <= 0) return [];
  const going = busyRuns();
  // The owner's focus (src/steer.mjs): a paused project, or one out of the focus, starts nothing; its runs wait in order.
  // Nor a project waiting for a quarantined file (src/quarantine.mjs): its runs wait instead of failing; nor a run the
  // owner's "Do now" holds (a held run is never ready: see pickNext); nor a project with the owner's free terminal open
  // (src/terminal.mjs), until it closes or the owner lets the crew go on; nor a run whose account's folder shows another
  // identity, the same as another account's or no one signed in (src/identity.mjs), until the manager confirms it; nor a
  // run that waits for another's work to come in (src/after.mjs): the ones behind it go on.
  const steer = readSteer();
  const holds = accountHolds(config);
  // a "Do now" run that can't start now holds no other project's run (doNowBlock)
  const doing = settled ? doNowNow(runs, settled, { holds, config }) : null;
  // every candidate in turn, then each account's room (withinAccounts) and the total
  const picked = pickNext(queue.filter(r => !holdReason(r.project, steer) && !quarantineHold(r.project) && !heldByDoNow(r, doing) && !terminalHold(r.project) && !accountHoldOf(r, holds, config) && !afterWaits(r).length), going.map(r => r.project), Infinity, Date.now(), copyHolders(runs), lastRan(runs), config);
  return withinAccounts(picked, going, config).slice(0, free);
}

/**
 * What the queue has for energy saving (src/energyfacts.mjs), changing nothing: starting (how many runs are being
 * started), startable (how many it would start now) and later: the runs that wait only for a time or a turn, with their
 * project (the ones on hold, held by a "Do now", behind a paused run's working copy, waiting for another run's work, or
 * whose project waits for a file, a terminal or a sign-in wait for something else instead, and are left out).
 */
export function queueAhead(config = loadConfig(), runs = listRuns()) {
  const queue = queued(runs).filter(r => !live.has(r.id) && !starting.has(r.id));
  const holds = accountHolds(config);
  const d = doNowNow(runs, undefined, { holds, config });
  const holders = copyHolders(runs);
  return {
    starting: starting.size,
    startable: startable(runs, queue, d ? queueState().doNow : null, config).length,
    later: queue.filter(r => !r.onHold && !heldByDoNow(r, d) && !waitsForCopy(r, holders, config) && !afterWaits(r).length && !quarantineHold(r.project) && !terminalHold(r.project) && !accountHoldOf(r, holds, config)),
  };
}

/**
 * After a window reset of an account (src/windowreset.mjs): its runs waiting for the 5-hour window (its pause, or the
 * account running out in the middle of a step) go back to the queue at once; a wait for the plan's week stays. Returns
 * the runs released. "save" stands in for the records in the tests.
 */
export function releaseWindowWaits(accountId, config = loadConfig(), runs = listRuns(), save = saveRun) {
  const released = [];
  for (const run of runs.filter(r => r.status === 'waiting')) {
    const on = run.limitWait?.account ?? projectAccount(config, run.project).id;
    if (on !== accountId || run.limitWait?.window === 'seven_day') continue;
    Object.assign(run, { status: 'queued', notBefore: null, note: null });
    delete run.limitWait;
    save(run);
    released.push(run.id);
  }
  if (released.length) setImmediate(nudgeQueue);
  return released;
}

export const nudgeQueue = () => {
  try {
    tick();
  } catch (error) {
    console.error('Queue:', error);
  }
};

/** Runs the queue in this process (the server's start). timer: false (tests) only lets nudgeQueue run it. */
export function startQueue({ timer = true } = {}) {
  queueStarted = true;
  if (!timer) return;
  recoverInterrupted();
  // parallel fronts left behind by runs that ended (Chiefmate stopped before removing them): removed when all committed
  sweepFronts({ runOf: readRun, save: saveRun, ended: runEnded, log: line => console.log(`Parallel fronts: ${line}`) }).catch(error => console.error('Parallel fronts:', error.message));
  setInterval(nudgeQueue, 5000);
  nudgeQueue();
}

export function cancel(id) {
  const run = readRun(id);
  if (!run) throw new Error(t('Run not found.'));
  if (cancelLive(id, t('canceled by you'))) return 'canceling';
  if (['queued', 'waiting', 'paused'].includes(run.status)) {
    // a hold ends with the run: resumed later, it waits for its turn again; so does a pass past the limits, and a wait
    // for the AI service (resumed, its step runs at once: the owner's way to force it)
    delete run.onHold;
    delete run.limitPass;
    delete run.ignoreLimits;
    delete run.networkWait;
    Object.assign(run, { status: 'canceled', ended: now(), note: t('canceled before it finished') });
    const shelf = run.shelf;
    if (shelf) {
      // its work put aside goes with it; a step resumed later is told (runStep in src/runs.mjs)
      delete run.shelf;
      const step = stepsOf(run).find(s => s.paused) ?? stepsOf(run).find(s => s.status === 'pending');
      if (step) step.shelfDropped = true;
    }
    saveRun(run);
    if (shelf) dropCanceledShelf(id, runCopy(run), shelf);
    if (inFront(run)) closeCanceledFront(id);
    return 'canceled';
  }
  return run.status;
}

/** Removes the own copy of a parallel front just canceled, when nothing in it is left uncommitted (closeFront). */
async function closeCanceledFront(id) {
  try {
    const closed = await closeFront(readRun(id));
    const fresh = readRun(id);
    if (fresh?.status !== 'canceled' || !fresh.front) return;
    const line = noteClosed(fresh, closed);
    saveRun(fresh);
    if (line) console.log(`Parallel fronts: ${line}`);
  } catch (error) {
    console.error('Parallel fronts:', error.message);
  }
}

/** Deletes the work put aside of a run just canceled (dropShelf); when git refuses, the run still canceled keeps it. */
async function dropCanceledShelf(id, dir, shelf) {
  try {
    await dropShelf(dir, id, shelf.commit);
  } catch (error) {
    console.error('Queue: the work put aside of a canceled run was not deleted:', error.message);
    const run = readRun(id);
    if (run?.status !== 'canceled') return;
    run.shelf = shelf;
    for (const step of stepsOf(run)) delete step.shelfDropped;
    saveRun(run);
  }
}

/**
 * Resumes a paused, failed or canceled run (one that ended waits its turn as new: asNew). With ignoreLimits, it goes past the limits this one time: it starts over
 * them and the step it resumes runs, then the next step checks them again (limitPass in src/runs.mjs). by: who gave
 * that pass, "owner", "manager" or "agent" (another agent's command line), kept with when. A pass not used yet stays.
 */
export function resume(id, ignoreLimits = false, by = 'owner') {
  const run = readRun(id);
  if (!run) throw new Error(t('Run not found.'));
  if (live.has(id) || !['paused', 'waiting', 'failed', 'canceled'].includes(run.status)) return run.status;
  // Older runs could have reviewed work after a failed step. An approval
  // of that draft cannot cover what the step will finish on resume.
  let failed = false;
  for (const step of stepsOf(run)) {
    if (failed && (step === run.review || step.role === 'review') && (step.status === 'done' || step.delegated || step.paused)) {
      Object.assign(step, { status: 'pending', attempt: null, report: '', ended: null });
      delete step.paused;
      delete step.session;
      delete step.delegated;
      if (run.lead) delete run.lead.verdict;
    }
    if (step.status === 'failed') failed = true;
    // Steps skipped after failed planning come back too.
    if (['failed', 'running', 'skipped'].includes(step.status)) step.status = 'pending';
  }
  Object.assign(forgetEnd(asNew(run)), { status: 'queued', notBefore: null, note: null, ended: null });
  if (ignoreLimits) {
    run.limitPass = { by: ['owner', 'manager'].includes(by) ? by : 'agent', at: now(), step: null };
    delete run.ignoreLimits;
  }
  saveRun(run);
  nudgeQueue();
  return 'queued';
}
