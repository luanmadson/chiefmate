// A matter's thread, for its page in the app: what was said about the matter and what happened to its tasks, oldest
// first, read as one conversation. The messages are the owner's written on the matter's page and the manager's answers
// to them (each carries what it is about, src/manager.mjs); the events come from the records: each task opened,
// approved, discarded or done (src/planning.mjs), its run started, ended, merged or its work discarded (src/runs.mjs),
// and the questions about its tasks, asked, answered, set aside or closed (src/decisions.mjs).

import { matterKey } from './matters.mjs';

/** At most this many events: the latest. */
export const THREAD_MAX = 300;

/** Whether a message is about a project's matter (key: its matterKey). */
export const aboutMatter = (m, project, key) => m?.about?.project === project && !!m.about.matter && matterKey(m.about.matter) === key;

const excerpt = (text, max = 300) => {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/**
 * The thread of a project's matter: { project, name (its spelling on the board, else as asked), events }, the events
 * oldest first (the latest 300). Each event: { at, kind, ... }:
 * - message { who (you, manager), text, id, model, images, replyTo, queued (still waiting in the manager's queue) };
 * - opened { item, by }, approved { item, by }, discarded { item, reason, by }, done { item };
 * - started { item, run, agent }, ended { item, run, status (done, failed, canceled) }, merged { item, run, by },
 *   dropped (its work discarded) { item, run, by };
 * - asked { item, question }, answered { item, question, answer, note }, dismissed { item, question },
 *   closed { item, question, reason, by }.
 * item: { id, title }; run: { id, title }; question: { id, text, todo }. Nothing is guessed: an event without its date
 * on record is left out.
 */
export function matterThread({ project, matter }, { items = [], runs = [], conversation = [], pending = [], questions = [] } = {}) {
  const key = matterKey(matter);
  const own = items.filter(i => i.project === project && i.matter && matterKey(i.matter) === key);
  // Its name as the board spells it: the open items' first, as the project's page shows it.
  const name = (own.find(i => !i.archived) ?? own[0])?.matter ?? String(matter ?? '').trim();
  const events = [];
  const add = (at, kind, fields = {}) => {
    if (at && !Number.isNaN(Date.parse(at))) events.push({ at, kind, ...fields });
  };
  const brief = i => ({ id: i.id, title: i.title });
  const byId = new Map(runs.map(r => [r.id, r]));
  const ofRun = new Map(); // a run's id → its item
  const ofPr = new Map(); // a pull request's address → its item
  for (const i of own) {
    const item = brief(i);
    add(i.created, 'opened', { item, by: i.proposed_by ?? null });
    if (i.approved_at) add(i.approved_at, 'approved', { item, by: i.decided_by ?? null });
    if (i.status === 'discarded') add(i.discarded_at, 'discarded', { item, reason: i.discard_reason ?? '', by: i.decided_by ?? null });
    const run = i.run ? byId.get(i.run) : null;
    if (i.pr) ofPr.set(i.pr, i);
    if (!run) {
      // Done without a run on record (by hand, or a pull request that is no run's): when it last changed.
      if (i.status === 'done') add(i.updated, 'done', { item });
      continue;
    }
    ofRun.set(run.id, i);
    if (run.pullRequest) ofPr.set(run.pullRequest, i);
    const r = { id: run.id, title: run.title ?? i.title };
    add(run.started, 'started', { item, run: r, agent: run.steps?.[0]?.agent ?? null });
    if (['done', 'failed', 'canceled'].includes(run.status)) add(run.ended, 'ended', { item, run: r, status: run.status });
    if (run.merged) add(run.merged.at, 'merged', { item, run: r, by: run.merged.by ?? null });
    if (run.discarded) add(run.discarded.at, 'dropped', { item, run: r, by: run.discarded.by ?? null });
    // Done with nothing to merge (its run ended with no delivery): the run's end says it.
  }
  // The questions about its tasks: by the task, its run or its pull request.
  for (const q of questions) {
    const i = (q.link?.plan != null && own.find(x => x.id === q.link.plan)) || (q.link?.run && ofRun.get(q.link.run)) || (q.link?.pr && ofPr.get(q.link.pr));
    if (!i) continue;
    const item = brief(i);
    const question = { id: q.id, text: q.question, ...(q.todo ? { todo: true } : {}) };
    add(q.at, 'asked', { item, question });
    if (q.status === 'answered') add(q.answered_at, 'answered', { item, question, answer: q.answer ?? null, note: q.note ?? '' });
    if (q.status === 'dismissed') add(q.answered_at, 'dismissed', { item, question });
    if (q.status === 'closed') add(q.closed?.at, 'closed', { item, question, reason: q.closed?.reason ?? '', by: q.closed?.by ?? null });
  }
  // What was said: the conversation's messages about it, and the owner's still waiting in the manager's queue.
  const said = m => ({
    who: m.who === 'manager' ? 'manager' : 'you', text: m.text, id: m.id ?? null,
    ...(m.model ? { model: m.model } : {}), ...(m.images?.length ? { images: m.images } : {}), ...(m.replyTo ? { replyTo: m.replyTo } : {}),
    ...(m.partial || m.interrupted || m.cut ? { partial: true } : {}), ...(m.error ? { error: true } : {}),
  });
  for (const m of conversation) if (['you', 'manager'].includes(m.who) && aboutMatter(m, project, key)) add(m.at, 'message', said(m));
  // A message the manager is taking may be in both for a moment: the conversation's is shown.
  const shown = new Set(conversation.map(m => m.id).filter(Boolean));
  for (const m of pending) if (m.from !== 'agent' && m.from !== 'chiefmate' && !(m.id && shown.has(m.id)) && aboutMatter(m, project, key)) add(m.at, 'message', { ...said({ ...m, who: 'you' }), queued: true });
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return { project, name, events: events.slice(-THREAD_MAX).map(e => (e.kind === 'message' ? e : { ...e, ...(e.reason ? { reason: excerpt(e.reason) } : {}) })) };
}
