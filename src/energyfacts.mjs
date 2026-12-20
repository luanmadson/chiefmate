// What energy saving (src/energy.mjs) looks at before the computer sleeps: the work going on and the next work, from
// what Chiefmate already keeps (nothing slow, nothing changed).
import { statSync } from 'node:fs';
import { projectAccount } from './accounts.mjs';
import { autopilotAhead, reportAhead } from './autopilot.mjs';
import { loadConfig } from './config.mjs';
import { t } from './i18n.mjs';
import { chat, limitWait, retryWait } from './manager.mjs';
import { openRequests } from './needs.mjs';
import { newsWaiting } from './news.mjs';
import { approvedBusy, planItems } from './planning.mjs';
import { powerInfo } from './power.mjs';
import { quarantineHold } from './quarantine.mjs';
import { accountHolds, queueAhead } from './queue.mjs';
import { live } from './runs.mjs';
import { lastRun, nextRun } from './schedule.mjs';
import { listSessions, sessionTurnsGoingOn } from './sessions.mjs';
import { holdReason, readSteer } from './steer.mjs';
import { listRuns, readPending, readState } from './store.mjs';
import { conversationOf, terminalHold } from './terminal.mjs';
import { codexHome, codexSessions } from './tools.mjs';
import { updateInfo, updating } from './update.mjs';

const time = value => Date.parse(value ?? '') || 0;
const changed = file => {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

/**
 * When the owner's focus lets a project work: 0 (now), the end of a timed focus, or Infinity (no time known). steer: readSteer.
 */
export function freeAt(project, steer) {
  if (!holdReason(project, steer)) return 0;
  if (!steer.until) return Infinity;
  const after = { mode: 'free', only: [], paused: [], ...steer.previous };
  return holdReason(project, { mode: after.mode, only: after.only ?? [], paused: after.paused ?? [], archived: steer.archived }) ? Infinity : time(steer.until) || Infinity;
}

/**
 * When a session in a window (a free terminal too) last worked (ms): its agent's conversation file was written. Claude
 * Code's is its own; Codex's (and any other's without a file known) is the newest one of that tool, or its start.
 */
export function windowWorked(session, { conversation = conversationOf, codex = () => codexSessions(codexHome(), 1) } = {}) {
  const opened = Math.max(time(session.opened), time(session.started), time(session.created));
  const file = session.tool === 'codex' ? codex()[0] : conversation(session);
  return Math.max(opened, file ? changed(file) : 0);
}

/** The scheduled missions: { overdue (its time came and nothing holds it), work }. blocked(project): waits for a person. */
export function missionsAhead({ missions = {}, schedule = {}, free = () => 0, blocked = () => false, at = Date.now() }) {
  const ahead = { overdue: 0, work: [] };
  for (const [id, mission] of Object.entries(missions)) {
    // suspended, on its own or with its project (src/standing.mjs): it keeps its schedule but never runs
    if (mission?.suspended) continue;
    const next = nextRun(mission.schedule, new Date(at));
    const open = free(mission.project);
    if (!next || open === Infinity || blocked(mission.project)) continue;
    const name = mission.name ?? id;
    const last = lastRun(mission.schedule, new Date(at));
    const missed = last && schedule[id] && new Date(schedule[id]) < last;
    if (missed && open <= at) ahead.overdue++;
    else ahead.work.push({ at: missed ? open : Math.max(next.getTime(), open), what: name });
  }
  return ahead;
}

/** The facts for decide (src/energy.mjs), at "at". */
export function gatherFacts(at = Date.now()) {
  const config = loadConfig();
  const runs = listRuns();
  const state = readState();
  const steer = readSteer(at);
  const free = project => freeAt(project, steer);
  const holds = accountHolds(config);
  // a project waiting for a file, a free terminal or a sign-in waits for a person: its work is not next
  const blocked = project => !!project && (!!quarantineHold(project) || terminalHold(project) || !!holds.get(projectAccount(config, project).id));
  const queue = queueAhead(config, runs);
  const missions = missionsAhead({ missions: config.missions, schedule: state.schedule, free, blocked, at });
  const work = [...missions.work];
  const sessions = listSessions();
  for (const s of sessions) {
    if (s.mode === 'app' && s.status === 'open' && s.usageWait?.until) work.push({ at: Math.max(at, time(s.usageWait.until)), what: s.name });
  }
  for (const r of queue.later) {
    const when = Math.max(time(r.notBefore), free(r.project));
    // one ready but not startable (its turn, its account's room) waits for a run going on, which blocks by itself
    if (Number.isFinite(when) && when > at) work.push({ at: when, what: r.title });
  }
  // The approved items of the board, one at a time per project (startApproved in src/planning.mjs).
  const items = planItems();
  const open = items.filter(i => !i.archived);
  const busy = approvedBusy(open);
  let approved = 0;
  for (const i of open) {
    if (i.status !== 'approved' || busy.has(i.project) || !config.projects?.[i.project] || blocked(i.project)) continue;
    const when = free(i.project);
    if (when <= at) approved++; // an undo window (starts_at) is seconds away
    else if (Number.isFinite(when)) work.push({ at: when, what: i.title });
  }
  for (const a of autopilotAhead({ config, at: new Date(at), runs, items, free })) if (!blocked(a.project)) work.push({ at: a.at, what: t('the autopilot, for {project}', { project: config.projects?.[a.project]?.name ?? a.project }) });
  const report = reportAhead({ config, at: new Date(at) });
  if (report != null) work.push({ at: report, what: t('the autopilot\'s daily report') });
  // The manager: a message cut off by the plan's limit, or an answer that broke, goes at its time.
  const cut = limitWait(state);
  const retry = retryWait();
  for (const until of [cut?.until, retry]) if (until) work.push({ at: Math.max(at, time(until)), what: t('messages to the manager') });
  const news = newsWaiting(config, at);
  // what waits for the manager's summary goes at its time (with the owner away, it waits for their return); the rest
  // is on its way now
  if (news.summary.at != null && !state.away) work.push({ at: news.summary.at, what: t('news for the manager') });
  return {
    power: powerInfo().mode,
    updating: updating(),
    updateWaiting: updateInfo.waiting > 0 && !updateInfo.blocked && config.auto_update !== false,
    running: live.size, starting: queue.starting, startable: queue.startable,
    overdue: missions.overdue, approved,
    turns: sessionTurnsGoingOn(),
    windows: sessions.filter(s => s.mode === 'window' && ['starting', 'open', 'login'].includes(s.status)).map(s => ({ name: s.name, worked: windowWorked(s) })),
    answering: chat.responding,
    messages: cut || retry ? 0 : readPending().length,
    news: news.count > 0 && news.due <= at + 60_000,
    ownerWaits: openRequests(runs).some(r => r.waiting),
    signIn: [...holds.values()].some(h => h.state === 'signing_in'),
    work,
  };
}
