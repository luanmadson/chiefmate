// Each project's pulse: what is open and going on in it at a glance (a live session and whose turn it is, the crew at
// work, the queue, what waits for the owner, its hold), for the project tabs and the projects' cards. A pure reading
// of the app's state (buildState in src/server.mjs), so the app, the tests and the phone check make it the same way.
//
// What is in focus (FOCUS_LIMITS, focusGroup): the top shows what is active now, not what the owner already finished.
// In the first group: something that lights "Needs you", the crew at work, or a live session that has not cooled. Then
// the projects whose runs wait in the queue. The rest has no tab (the app lists it under "More").
// - A need lights when it is urgent (a call, a session's request, an urgent card) or a merge, question, action, push or
//   cleanup card up to FOCUS_LIMITS.card old. The others are discreet, a count only: a proposal of Planning ("decision"), an
//   older card, a card that only informs. Work someone else reviews is no need at all (countedCard), but for a delivery of
//   it not sent yet, which waits for the owner's Send (toSend). A need with no date never grows old.
// - A live session cools on the owner's turn after FOCUS_LIMITS.turn with no activity; in its own window, whose activity
//   Chiefmate can't see, FOCUS_LIMITS.window after it started. Cooled, it stays open: only the tab leaves the top, and
//   comes back by itself with its next turn.
//
// state.pulse = {
//   projects: [{                       // every project of the settings, the latest activity first
//     id, name,
//     state,                           // one word, by precedence: needs_owner > owner_live > agent_working > queued > paused > cooled > idle
//     group,                           // 'focus', 'queued' or 'rest' (see above); always 'rest' when archived (standing)
//     live: [{ id, name, tool, agent, charge, mode, phase, turn, since, cooled }],
//                                      // the live sessions open; turn: 'agent' (a turn going on), 'owner' (the owner's
//                                      // turn: turn done, a permission or a sign-in asked), 'opening', or null (a session
//                                      // in its own window, whose turn Chiefmate can't see); agent: the member's name
//                                      // (in charge, Work now), else null; since: its latest activity; cooled: see above
//     crew: [{ run, title, agent, step, steps }],   // the runs going on (agent null while a step is being prepared)
//     queued,                          // how many runs of it wait in the queue
//     queuedHeld,                      // how many of those someone holds (on hold, or for a "Do now")
//     needs: { count, quiet, kinds: { <kind>: n }, urgent, doNow, items: [{ kind, id, title, at, urgent, level, lights, item, run }] },
//                                      // count: those that light "Needs you"; quiet: the discreet ones; items and kinds: both;
//                                      // item: the planning board item the need is about, or null
//     board,                           // its board items waiting for the owner with no card: no need, Planning shows them
//     hold,                            // 'hibernated' or 'retired' (its standing, src/standing.mjs), 'paused' (by the owner),
//                                      // 'focus' (out of the focus), 'all' (everything paused) or null
//     standing,                        // 'hibernated' or 'retired' when the project is archived, else null: its needs
//                                      // (cards and calls marked "standing") are left out of every count above
//     lastActivity,                    // ISO time of the latest of its sessions, runs and needs that light, or null
//   }],
//   other: needs,                      // what waits for the owner with no project of the settings
//   total,                             // every need: the projects' and other's counts (count + quiet) added up
//   board,                             // the needs about a board item (Planning's "N wait for you in Needs you")
//   boardWaiting,                      // the board items waiting for the owner with no card (Planning's "N wait for your action here")
// }
//
// needs' kinds and how the counts relate to the app's counters: "merge", "decision", "question", "action" (what only the
// owner can do, src/actions.mjs), "push" and "cleanup" are the decision cards the Decisions counter counts (not "not now", not one the manager settles (managerSettles:
// a level 1 delivery or proposal, or an approved fix), not on hold); "call" the crew's calls the call bar shows (callsOf in ui/calls.js: not left for later);
// "permission" a live session's open request (a permission, or a sign-in to Codex). So total = Decisions counter +
// calls + permission, and it is the mark of Needs you in the menu: the tabs' counts, lit and discreet, plus other's. A
// board item waiting for the owner with no card is in none of them. urgent: a call, a session's request or an urgent
// card (a push, a cleanup, an urgent action); doNow: a board item the manager recommends doing now.

const TOOLS = { claude: 'Claude Code', codex: 'Codex', grok: 'Grok' };
const STATES = ['needs_owner', 'owner_live', 'agent_working', 'queued', 'paused', 'cooled', 'idle'];
const CARD_KINDS = ['merge', 'decision', 'question', 'action', 'push', 'cleanup'];
const HOUR = 3600_000;

/** How long something keeps a project in focus: a session on the owner's turn, one in its own window, a card that is not urgent. */
export const FOCUS_LIMITS = { turn: 12 * HOUR, window: 24 * HOUR, card: 3 * 24 * HOUR };

/** Whether a time is past its limit. No time, or one that can't be read, never is. */
const past = (iso, limit, now) => now - Date.parse(iso ?? '') > limit;

/** Whether a live session (with its turn, as in the pulse) has cooled: open, but quiet for too long to be in focus. */
export function cooledSession({ turn, mode, since }, now = Date.now()) {
  if (turn === 'owner') return past(since, FOCUS_LIMITS.turn, now);
  // its own window: its turn and activity are not seen (one that never opened counts too)
  return mode !== 'app' && past(since, FOCUS_LIMITS.window, now);
}

/** Whether a need lights "Needs you" and holds its project in focus, or is only a discreet count. */
export const lightsNeed = ({ kind, urgent, level, at }, now = Date.now()) =>
  !!urgent || (kind !== 'decision' && level !== 'info' && !past(at, FOCUS_LIMITS.card, now));

/** Where a project (of the pulse) goes at the top: 'focus' (active), 'queued' (its runs wait to start) or 'rest' (no tab). */
export function focusGroup(p) {
  if (p.needs.count || p.crew.length || p.live.some(s => !s.cooled)) return 'focus';
  return p.queued > p.queuedHeld && !p.hold ? 'queued' : 'rest';
}

const latest = times => times.filter(Boolean).reduce((a, b) => (!a || b > a ? b : a), null);

/** Whose turn it is in a live session, from its phase (sessionsState in src/sessions.mjs). */
export function sessionTurn(s) {
  if (s.status === 'starting') return 'opening';
  if (s.mode !== 'app') return s.status === 'login' ? 'owner' : s.alive ? null : 'opening';
  return ['working', 'paused', 'usage'].includes(s.phase) ? 'agent' : 'owner';
}

/**
 * A card the manager settles (folded apart, never counted): a delivery or proposal of level 1, or the fix of a conflict
 * whose work the owner approved already. A question asked to the owner, a pull request that is no run's (only the
 * owner merges it) or work someone else reviews (nobody here settles it) never is, whatever its level. The app has the
 * same rule (managerSettles in ui/app.js).
 */
export const managerSettles = c => !c.thirdParty && ((c.approval === 1 && c.kind !== 'question' && !c.sessionPr) || !!c.approvedBefore);

/** The same decision before a session has a card. As in mergeCard, the delivery's level takes precedence over
 * the proposal's. A board item alone never authorizes a merge, even when it links to a session's pull request. */
export function managerSettlesDelivery(config, run, item = null) {
  return !!run && run.status === 'done' && !run.merged && !run.discarded && !!(run.pullRequest || run.delivered)
    && managerSettles({
      kind: 'merge', approval: run.level ?? item?.level, approvedBefore: run.ownerApproved,
      thirdParty: config?.projects?.[run.project]?.merge_by_owner === false,
    });
}

export function managerSettlesItem(config, item, run) {
  if (item.status === 'triaged') return managerSettles({ kind: 'decision', approval: item.level });
  return item.status === 'waiting_owner' && managerSettlesDelivery(config, run, item);
}

/**
 * A delivery of someone else's project not sent yet (src/decisions.mjs thirdPartyCard, its follow-up "unsent"): only
 * the owner's OK sends it to GitHub, after the manager's preview (src/localpr.mjs), so it waits for the owner.
 */
export const toSend = c => c.kind === 'merge' && !!c.thirdParty && c.followUp?.state === 'unsent';

/**
 * A decision card the Decisions counter counts (navSections in ui/app.js): not left for later, not the manager's, not on
 * hold, not work someone else reviews (it waits for that person: its own follow-up place, never Needs you) unless it
 * waits to be sent (toSend), and not of a project hibernated or retired ("standing", src/standing.mjs: kept, with its
 * buttons, in the app's archive).
 */
export const countedCard = c => !c.seen && !managerSettles(c) && !c.hold && (!c.thirdParty || toSend(c)) && !c.standing;

/** The app's state → every project's pulse (see above), at a given time. */
export function projectPulse(state, now = Date.now()) {
  const projects = state.projects ?? [];
  const known = new Set(projects.map(p => p.id));
  const items = (state.planning?.items ?? []).filter(i => !i.archived);
  const recommend = new Map(items.map(i => [i.id, i.recommend]));
  const carded = new Set((state.decisions ?? []).map(c => c.item).filter(x => x != null));
  // What waits for the owner, each with its project (null: none of the settings).
  const all = [
    ...(state.decisions ?? []).filter(countedCard).map(c => ({
      project: c.project, kind: CARD_KINDS.includes(c.kind) ? c.kind : 'decision', id: c.id, title: c.title, at: c.at ?? null, item: c.item ?? null, run: c.run ?? null,
      urgent: c.level === 'urgent', level: ['urgent', 'info'].includes(c.level) ? c.level : 'important', doNow: c.kind === 'decision' && recommend.get(c.item) === 'now',
    })),
    ...(state.needs ?? []).filter(n => (n.run ? !n.deferred : !!n.session) && !n.standing).map(n => ({
      project: n.project, kind: n.run ? 'call' : 'permission', id: `${n.run ?? n.session}:${n.id}`, title: n.title, at: n.at ?? null, item: null, run: n.run ?? null, urgent: true, level: 'urgent', doNow: false,
    })),
  ].map(n => ({ ...n, project: known.has(n.project) ? n.project : null, lights: lightsNeed(n, now) }));
  // Waiting for the owner on the board with no card: Planning's, no need. One waiting for someone else's review
  // ("waitsReview", src/pushes.mjs withReview) waits for that person, not for the owner.
  // A project hibernated or retired (src/standing.mjs): what waits there for the owner counts for nothing.
  const asleep = new Set(projects.filter(p => p.standing?.state && p.standing.state !== 'active').map(p => p.id));
  const boardWaiting = items.filter(i => i.status === 'waiting_owner' && !i.waitsReview && !carded.has(i.id) && !asleep.has(i.project));
  const needsOf = id => {
    const list = all.filter(n => n.project === id);
    const kinds = {};
    for (const n of list) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
    const count = list.filter(n => n.lights).length;
    return {
      count, quiet: list.length - count, kinds, urgent: list.some(n => n.urgent), doNow: list.some(n => n.doNow),
      items: list.map(({ kind, id: key, title, at, urgent, level, lights, item, run }) => ({ kind, id: key, title, at, urgent, level, lights, item, run })),
    };
  };
  const holds = new Map((state.steer?.projects ?? []).map(p => [p.id, p.hold ?? null]));
  const open = state.sessions?.open ?? [];
  const recent = state.sessions?.recent ?? [];
  const list = projects.map(({ id, name, section, standing: kept }) => {
    const live = open.filter(s => s.project === id).map(s => ({
      id: s.id, name: s.name, tool: TOOLS[s.tool] ?? s.tool ?? null,
      agent: s.memberName ?? (s.charge ? state.charge?.[id]?.name ?? null : null), charge: !!s.charge, mode: s.mode, phase: s.phase ?? null, turn: sessionTurn(s),
      since: latest([s.started, s.lastTurn?.at, s.turn?.since]),
    })).map(s => ({ ...s, cooled: cooledSession(s, now) }));
    const crew = (state.running ?? []).filter(r => r.project === id)
      .map(r => ({ run: r.id, title: r.title, agent: r.agent ?? null, step: r.step ?? null, steps: r.steps?.length ?? null }));
    const waiting = (state.queue ?? []).filter(r => r.project === id);
    const queued = waiting.length;
    const queuedHeld = waiting.filter(r => r.hold).length;
    const needs = needsOf(id);
    const hold = holds.get(id) ?? null;
    const lastActivity = latest([
      ...live.map(s => s.since),
      ...recent.filter(s => s.project === id).map(s => s.ended ?? s.lastTurn?.at ?? s.started),
      ...(state.running ?? []).filter(r => r.project === id).map(r => latest([r.started, r.stepStarted])),
      ...waiting.map(r => r.created),
      ...(state.history ?? []).filter(r => r.project === id).map(r => r.ended ?? r.started ?? r.created),
      ...needs.items.filter(n => n.lights).map(n => n.at),
    ]);
    const board = boardWaiting.filter(i => i.project === id).length;
    const warm = live.filter(s => !s.cooled);
    const standing = kept?.state && kept.state !== 'active' ? kept.state : null;
    // archived: never at the top (the app lists it apart)
    const group = standing ? 'rest' : focusGroup({ needs, crew, live, queued, queuedHeld, hold });
    const state_ = needs.count ? 'needs_owner'
      : warm.some(s => s.turn === 'owner' || s.turn === null) ? 'owner_live'
        : warm.length || crew.length ? 'agent_working'
          : group === 'queued' ? 'queued'
            : hold || queued ? 'paused'
              : live.length ? 'cooled'
                : 'idle';
    return { id, name: name ?? id, ...(section ? { section } : {}), state: state_, group, live, crew, queued, queuedHeld, needs, board, hold, standing, lastActivity };
  });
  // the latest activity first; none at the end, in the settings' order
  const order = new Map(list.map((p, i) => [p.id, i]));
  list.sort((a, b) => (b.lastActivity ?? '').localeCompare(a.lastActivity ?? '') || order.get(a.id) - order.get(b.id));
  const other = needsOf(null);
  const board = all.filter(n => n.item != null).length;
  const total = list.reduce((n, p) => n + p.needs.count + p.needs.quiet, other.count + other.quiet);
  return { projects: list, other, total, board, boardWaiting: boardWaiting.length };
}

export { STATES as PULSE_STATES };
