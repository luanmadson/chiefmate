// What changes in a project while the owner works on it in a live session in the app: a run of the project queued,
// started, paused, finished, failed, canceled, merged, held or released, edited, moved, redone or guided (by the
// manager, the owner or Chiefmate itself), a pull request of the project merged or closed, a board item that changed
// status, a request of the agent in charge answered. Each change goes, as one short line, to the history of every open
// session of that project in the app (never the conversation with the agent in charge, which reads them through
// turnChanges in src/charge.mjs, nor a session in a window, which Chiefmate can't write to). The owner sees the line in
// the session, and the agent reads it with its next turn (projectChanges in src/sessions.mjs): no turn starts for it,
// so an idle session never wakes up and no usage goes on it. The changes within NEWS_WINDOW_MS of the first one go
// together, one line per run, PR or item, its latest state last. The runs are followed by their saves (onRunSaved):
// one place for every command (the manager's, the owner's, the queue's), compared with what each run was before.
// What waits on a pull request someone else reviews ("merge_by_owner": false) is said to wait for that review, never
// for the owner (src/pushes.mjs othersReview).
import { formatDateTime, t } from './i18n.mjs';
import { planItems } from './planning.mjs';
import { managerSettlesDelivery, managerSettlesItem } from './pulse.mjs';
import { othersReview } from './pushes.mjs';
import { onRunSaved, readRun } from './store.mjs';
import { clip, now } from './util.mjs';

export const NEWS_WINDOW_MS = 60_000;

// What a run was when last seen: only what the sessions are told of (never its steps' progress, its bubble or its rank).
export function runMark(r) {
  return {
    status: r.status, hold: r.onHold ? `${r.onHold.by ?? ''}|${r.onHold.reason ?? ''}` : '', merged: r.merged?.at ?? '', discarded: r.discarded?.at ?? '',
    failedMerge: r.mergeFailed?.at ?? '', edits: r.edits?.length ?? 0, retries: r.retries?.length ?? 0,
    guided: (r.talk ?? []).filter(m => m.who === 'manager').length, moved: r.movedAt ?? '', level: r.level ?? null, sent: r.pullRequest ?? '',
  };
}

/** Who did it, as "by ...": "manager", "owner", "outside" (on GitHub, by hand); anything else is Chiefmate itself. */
function whoDid(by, owner) {
  if (by === 'manager') return t('by the manager');
  if (by === 'owner') return t('by {owner}', { owner });
  if (by === 'outside') return t('by someone outside Chiefmate');
  return t('by Chiefmate');
}

/**
 * What changed in a run between two marks, as short phrases (none when nothing a session is told of did). config: the
 * settings, for whether its pull request waits for someone else's review rather than the owner.
 */
export function runChanges(before, mark, run, owner = 'the owner', config = null, item = null) {
  if (!before) return [mark.status === 'running' ? t('started') : t('new in the queue')];
  const parts = [];
  const theirs = !!run.pullRequest && config?.projects?.[run.project]?.merge_by_owner === false;
  if (before.status !== mark.status) {
    const s = mark.status;
    if (s === 'running') parts.push(before.status === 'paused' ? t('resumed') : t('started'));
    else if (s === 'paused') parts.push(t('paused'));
    else if (s === 'queued') parts.push(t('back in the queue'));
    else if (s === 'failed') parts.push(run.note || run.error ? t('failed: {why}', { why: clip(run.note || run.error, 160) }) : t('failed'));
    else if (s === 'canceled') parts.push(t('canceled'));
    else if (s === 'done' && !mark.merged) {
      const pr = run.pullRequest ? ` (${run.pullRequest})` : '';
      parts.push(!(run.pullRequest || run.delivered) ? t('finished')
        : theirs ? t('finished: its pull request waits for a third-party review ({pr})', { pr: run.pullRequest })
          : managerSettlesDelivery(config, run, item) ? t('finished: the manager handles this delivery{pr}', { pr })
            : t('finished: its delivery waits for {owner}{pr}', { owner, pr }));
    }
  }
  // A delivery sent after it ended (a local one, on the owner's OK: src/localpr.mjs): its pull request opened.
  if (mark.sent && before.sent != null && mark.sent !== before.sent && before.status === mark.status) parts.push(t('sent: pull request {url} opened', { url: mark.sent }));
  if (mark.merged && mark.merged !== before.merged) parts.push(t('merged {who}', { who: whoDid(run.merged?.by, owner) }));
  if (mark.discarded && mark.discarded !== before.discarded) {
    parts.push(run.discarded?.replacedBy ? t('its pull request closed {who}, replaced by run {run}', { who: whoDid(run.discarded.by, owner), run: run.discarded.replacedBy }) : t('its delivery discarded {who}', { who: whoDid(run.discarded?.by, owner) }));
  }
  if (mark.failedMerge && mark.failedMerge !== before.failedMerge) parts.push(t('the merge failed: {why}', { why: clip(run.mergeFailed?.why, 160) }));
  if (mark.hold !== before.hold) {
    parts.push(run.onHold
      ? (run.onHold.reason ? t('held {who}: {reason}', { who: whoDid(run.onHold.by, owner), reason: clip(run.onHold.reason, 160) }) : t('held {who}', { who: whoDid(run.onHold.by, owner) }))
      : mark.status === before.status ? t('released') : '');
  }
  if (mark.edits > before.edits) {
    const edit = run.edits.at(-1);
    parts.push(t('edited {who} ({what})', { who: whoDid(edit?.by, owner), what: (edit?.changes ?? []).map(editWords).join(', ') }));
  }
  if (mark.retries > before.retries) parts.push(t('a step redone {who}', { who: whoDid(run.retries.at(-1)?.by, owner) }));
  if (mark.guided > before.guided) parts.push(t('the manager wrote to its agent: "{text}"', { text: clip([...run.talk].reverse().find(m => m.who === 'manager')?.text, 120) }));
  if (mark.moved && mark.moved !== before.moved) parts.push(t('moved in the queue {who}', { who: whoDid(run.movedBy, owner) }));
  if (mark.level !== before.level && mark.level != null) parts.push(t('approval level now {level}', { level: mark.level }));
  return parts.filter(Boolean);
}

// ---------- Gathering and handing over ----------

const marks = new Map(); // run id -> runMark, once started
let deliver = null; // (project, [{ key, at, text, runs }]) -> void, given by src/sessions.mjs
let ownerName = () => 'the owner';
let settingsOf = () => null; // the settings, given by src/sessions.mjs: whose review a delivery waits for
const settings = () => {
  try {
    return settingsOf();
  } catch {
    return null; // unreadable settings: the owner's words, as before
  }
};
// project -> { timer, entries: Map(key -> { at, head, parts, runs }) }
const pending = new Map();

/**
 * Starts following the runs (Chiefmate's start, src/sessions.mjs startSessions): what each is now, so a later save is
 * compared with it. send(project, entries) writes the gathered lines; owner() gives the owner's name; config(), the
 * settings.
 */
export function startSessionNews(runs, send, owner = () => 'the owner', config = () => null) {
  marks.clear();
  for (const r of runs) marks.set(r.id, runMark(r));
  deliver = send;
  ownerName = owner;
  settingsOf = config;
}

/** Stops following them and drops what was gathered (the tests). */
export function stopSessionNews() {
  for (const p of pending.values()) clearTimeout(p.timer);
  pending.clear();
  marks.clear();
  deliver = null;
  settingsOf = () => null;
}

/**
 * A change of a project for its open sessions. key: what it is about ("run:<id>", "pr:<url>", "item:<id>"), so the
 * changes of the same thing within the window make one line; head: that thing, in words; parts: what happened, in order.
 */
export function projectNews(project, key, head, parts, { runs = [] } = {}) {
  if (!deliver || !project || !parts.length) return;
  let p = pending.get(project);
  if (!p) {
    p = { entries: new Map(), timer: setTimeout(() => flushSessionNews(project), NEWS_WINDOW_MS) };
    p.timer.unref?.();
    pending.set(project, p);
  }
  const entry = p.entries.get(key) ?? { head, parts: [], runs: [] };
  for (const part of parts) if (entry.parts.at(-1) !== part) entry.parts.push(part);
  entry.runs = [...new Set([...entry.runs, ...runs])];
  // A later save of the same thing keeps its first line's place but carries the latest time.
  p.entries.set(key, { ...entry, head, at: now() });
}

/** Hands a project's gathered changes to its sessions now (the window ended, or a turn of one of them starts). */
export function flushSessionNews(project) {
  const p = pending.get(project);
  if (!p) return;
  clearTimeout(p.timer);
  pending.delete(project);
  const entries = [...p.entries.entries()].map(([key, e]) => ({ key, at: e.at, runs: e.runs, text: `${e.head}: ${e.parts.join('; ')}.` }));
  try {
    deliver?.(project, entries);
  } catch (error) {
    console.error('Session news:', error.message); // the news never gets in the way of what happened
  }
}

/** The text of one note: one line, or the lines under a heading with the time of the first. */
export function newsText(entries) {
  if (entries.length === 1) return entries[0].text;
  return `${t('Changes in this project since {time}:', { time: formatDateTime(entries.reduce((a, e) => (e.at < a ? e.at : a), entries[0].at)) })}\n${entries.map(e => `- ${e.text}`).join('\n')}`;
}

/** After a run is saved: what changed, for its project's sessions. */
export function runSaved(run) {
  if (!deliver || !run?.id) return;
  const before = marks.get(run.id);
  const mark = runMark(run);
  marks.set(run.id, mark);
  if (!run.project) return;
  // Only a newly finished delivery without its own level needs the board's fallback level.
  const item = run.level == null && mark.status === 'done' && before?.status !== 'done' && (run.pullRequest || run.delivered)
    ? planItems().find(i => i.project === run.project && i.run === run.id) : null;
  const parts = runChanges(before, mark, run, ownerName(), settings(), item);
  if (parts.length) projectNews(run.project, `run:${run.id}`, t('Run "{title}" [{id}]', { title: clip(run.title, 100), id: run.id }), parts, { runs: [run.id] });
}

onRunSaved(runSaved);

// What an edit of a queued run changed (src/runs.mjs editQueued), in words.
const editWords = field => ({
  instruction: t('instruction'), title: t('title'), summary: t('summary'), agent: t('agent'), tool: t('tool'), model: t('model'),
  effort: t('effort'), area: t('area'), level: t('level'), after: t('the run it waits for'),
}[field] ?? field);

// A board item's status, in words. theirs: it waits on a pull request someone else reviews, not for the owner.
const statusWords = (status, owner, theirs = false) => ({
  proposed: t('proposed'), triaged: t("triaged, waiting for {owner}'s decision", { owner }), approved: t('approved'), future: t('for the future'),
  todo: t('to do'), queued: t('queued'), in_progress: t('in progress'), done: t('done'), discarded: t('discarded'),
  waiting_owner: theirs ? t('waiting for a third-party review') : t('waiting for {owner}', { owner }),
}[status] ?? String(status ?? '').replace('_', ' '));

/** A board item changed by a command (src/planning.mjs changePlan): its new status or its archiving, with who did it. */
export function itemChanged(before, after, by) {
  if (!deliver || !after?.project) return;
  const owner = ownerName();
  const parts = [];
  if (!!after.archived !== !!before?.archived) parts.push(after.archived ? t('archived {who}', { who: whoDid(by, owner) }) : t('restored {who}', { who: whoDid(by, owner) }));
  if (after.status !== before?.status) {
    const config = settings();
    const run = after.status === 'waiting_owner' && after.run ? readRun(after.run) : null;
    const status = managerSettlesItem(config, after, run) ? t('waiting for the manager')
      : statusWords(after.status, owner, !!othersReview(config, after, run));
    parts.push(t('now {status}, {who}', { status, who: whoDid(by, owner) }));
  }
  if (parts.length) projectNews(after.project, `item:${after.id}`, t('Board item #{id} "{title}"', { id: after.id, title: clip(after.title, 100) }), parts);
}

/** A pull request of a project that is no run's (src/openprs.mjs settlePr), merged or closed. */
export function prSettled(project, pr, outcome) {
  if (!deliver || !project || !pr?.url) return;
  const title = pr.title ? ` "${clip(pr.title, 100)}"` : '';
  projectNews(project, `pr:${pr.url}`, t('Pull request {url}{title}', { url: pr.url, title }), [outcome === 'merged' ? t('merged') : t('closed without merging')]);
}

/** The answer to a request of the project's agent in charge (src/charge.mjs answerRequest): its line, as that conversation got it. */
export function requestAnswered(project, id, line) {
  if (!deliver || !project || id == null || !line) return;
  projectNews(project, `request:${id}`, t('In the conversation with the agent in charge'), [clip(line, 300)]);
}
