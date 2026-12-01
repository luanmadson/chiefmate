// Each project's pulse: what is open and going on in it at a glance (a live session and whose turn it is, the crew at
// work, the queue, what waits for the owner, its hold), for the project tabs and the projects' cards. A pure reading
// of the app's state (buildState in src/server.mjs), so the app, the tests and the phone check make it the same way.
//
// state.pulse = {
//   projects: [{                       // every project of the settings, the latest activity first
//     id, name,
//     state,                           // one word, by precedence: needs_owner > owner_live > agent_working > queued > paused > idle
//     live: [{ id, name, tool, agent, charge, mode, phase, turn, since }],
//                                      // the live sessions open; turn: 'agent' (a turn going on), 'owner' (the owner's
//                                      // turn: turn done, a permission or a sign-in asked), 'opening', or null (a session
//                                      // in its own window, whose turn Chiefmate can't see); agent: the member's name
//                                      // (in charge, Work now), else null; since: its latest activity
//     crew: [{ run, title, agent, step, steps }],   // the runs going on (agent null while a step is being prepared)
//     queued,                          // how many runs of it wait in the queue
//     needs: { count, kinds: { <kind>: n }, urgent, doNow, items: [{ kind, id, title, at, urgent, item }] },
//                                      // item: the planning board item the need is about, or null
//     hold,                            // 'paused' (by the owner), 'focus' (out of the focus), 'all' (everything paused) or null
//     lastActivity,                    // ISO time of the latest of its sessions, runs and needs, or null
//   }],
//   other: needs,                      // what waits for the owner with no project of the settings
//   total,                             // every need: the projects' and other's counts added up
//   board,                             // the needs about a board item (Planning's "N wait for you in Needs you")
// }
//
// needs' kinds and how the counts relate to the app's counters: "merge", "decision", "question", "push" and "cleanup"
// are the decision cards the Decisions counter counts (not "not now", not level 1 or an approved fix the manager
// settles, not on hold); "call" the crew's calls the call bar shows (callsOf in ui/calls.js: not left for later);
// "board" a board item waiting for the owner with no card (Planning's "Waiting for your action"); "permission" a live
// session's open request (a permission, or a sign-in to Codex). So total = Decisions counter + calls + board +
// permission. urgent: a call, a session's request or an urgent card (a push, a cleanup); doNow: a board item the
// manager recommends doing now.

const TOOLS = { claude: 'Claude Code', codex: 'Codex', grok: 'Grok' };
const STATES = ['needs_owner', 'owner_live', 'agent_working', 'queued', 'paused', 'idle'];
const CARD_KINDS = ['merge', 'decision', 'question', 'push', 'cleanup'];

const latest = times => times.filter(Boolean).reduce((a, b) => (!a || b > a ? b : a), null);

/** Whose turn it is in a live session, from its phase (sessionsState in src/sessions.mjs). */
export function sessionTurn(s) {
  if (s.status === 'starting') return 'opening';
  if (s.mode !== 'app') return s.status === 'login' ? 'owner' : s.alive ? null : 'opening';
  return ['working', 'paused'].includes(s.phase) ? 'agent' : 'owner';
}

/** A decision card the Decisions counter counts (navSections in ui/app.js). */
export const countedCard = c => !c.seen && !(c.approval === 1 || !!c.approvedBefore) && !c.hold;

/** The app's state → every project's pulse (see above). */
export function projectPulse(state) {
  const projects = state.projects ?? [];
  const known = new Set(projects.map(p => p.id));
  const items = (state.planning?.items ?? []).filter(i => !i.archived);
  const recommend = new Map(items.map(i => [i.id, i.recommend]));
  const carded = new Set((state.decisions ?? []).map(c => c.item).filter(x => x != null));
  // What waits for the owner, each with its project (null: none of the settings).
  const all = [
    ...(state.decisions ?? []).filter(countedCard).map(c => ({
      project: c.project, kind: CARD_KINDS.includes(c.kind) ? c.kind : 'decision', id: c.id, title: c.title, at: c.at ?? null, item: c.item ?? null,
      urgent: c.level === 'urgent', doNow: c.kind === 'decision' && recommend.get(c.item) === 'now',
    })),
    ...(state.needs ?? []).filter(n => (n.run ? !n.deferred : !!n.session)).map(n => ({
      project: n.project, kind: n.run ? 'call' : 'permission', id: `${n.run ?? n.session}:${n.id}`, title: n.title, at: n.at ?? null, item: null, urgent: true, doNow: false,
    })),
    ...items.filter(i => i.status === 'waiting_owner' && !carded.has(i.id)).map(i => ({
      project: i.project, kind: 'board', id: `plan:${i.id}`, title: i.title, at: i.updated ?? null, item: i.id, urgent: false, doNow: false,
    })),
  ].map(n => ({ ...n, project: known.has(n.project) ? n.project : null }));
  const needsOf = id => {
    const list = all.filter(n => n.project === id);
    const kinds = {};
    for (const n of list) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
    return {
      count: list.length, kinds, urgent: list.some(n => n.urgent), doNow: list.some(n => n.doNow),
      items: list.map(({ kind, id: key, title, at, urgent, item }) => ({ kind, id: key, title, at, urgent, item })),
    };
  };
  const holds = new Map((state.steer?.projects ?? []).map(p => [p.id, p.hold ?? null]));
  const open = state.sessions?.open ?? [];
  const recent = state.sessions?.recent ?? [];
  const list = projects.map(({ id, name }) => {
    const live = open.filter(s => s.project === id).map(s => ({
      id: s.id, name: s.name, tool: TOOLS[s.tool] ?? s.tool ?? null,
      agent: s.memberName ?? (s.charge ? state.charge?.[id]?.name ?? null : null), charge: !!s.charge, mode: s.mode, phase: s.phase ?? null, turn: sessionTurn(s),
      since: latest([s.started, s.lastTurn?.at, s.turn?.since]),
    }));
    const crew = (state.running ?? []).filter(r => r.project === id)
      .map(r => ({ run: r.id, title: r.title, agent: r.agent ?? null, step: r.step ?? null, steps: r.steps?.length ?? null }));
    const queued = (state.queue ?? []).filter(r => r.project === id).length;
    const needs = needsOf(id);
    const hold = holds.get(id) ?? null;
    const lastActivity = latest([
      ...live.map(s => s.since),
      ...recent.filter(s => s.project === id).map(s => s.ended ?? s.lastTurn?.at ?? s.started),
      ...(state.running ?? []).filter(r => r.project === id).map(r => latest([r.started, r.stepStarted])),
      ...(state.queue ?? []).filter(r => r.project === id).map(r => r.created),
      ...(state.history ?? []).filter(r => r.project === id).map(r => r.ended ?? r.started ?? r.created),
      ...needs.items.map(n => n.at),
    ]);
    const state_ = needs.count ? 'needs_owner'
      : live.some(s => s.turn === 'owner' || s.turn === null) ? 'owner_live'
        : live.length || crew.length ? 'agent_working'
          : queued ? 'queued'
            : hold ? 'paused'
              : 'idle';
    return { id, name: name ?? id, state: state_, live, crew, queued, needs, hold, lastActivity };
  });
  // the latest activity first; none at the end, in the settings' order
  const order = new Map(list.map((p, i) => [p.id, i]));
  list.sort((a, b) => (b.lastActivity ?? '').localeCompare(a.lastActivity ?? '') || order.get(a.id) - order.get(b.id));
  const other = needsOf(null);
  const board = all.filter(n => n.item != null).length;
  return { projects: list, other, total: list.reduce((n, p) => n + p.needs.count, other.count), board };
}

export { STATES as PULSE_STATES };
