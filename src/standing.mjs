// Each project's standing (active, hibernated or retired) and each mission's suspension: what the owner set aside and
// may bring back. Nothing is deleted: a project not active keeps its runs, pull requests, branches, board items and
// missions; it only leaves the default view and the schedule. In the settings (config/chiefmate.json):
// - projects.<id>.standing = { state: "active" | "hibernated" | "retired", since, reason, by }; none means active.
//   "hibernated" is paused and may come back; "retired" is closed. Either way the project is held whatever the owner's
//   focus (holdReason in src/steer.mjs: "focus off" never wakes it), its missions are suspended, and its notices, cards
//   and calls carry "standing" and count for nothing (src/attention.mjs, src/decisions.mjs, src/pulse.mjs).
// - missions.<id>.suspended = { at, by, reason, cause: "project" | "mission", from? }: the schedule skips it and its
//   "schedule" stays as it was. "cause" says whether its project's standing suspended it (its reactivation brings it
//   back) or it was suspended on its own; "from" names the old mark it was migrated from. Once back, "resumed" =
//   { at, by }: the times missed while it was off are never caught up on (src/schedule.mjs).
// The manager's commands (src/cli.mjs: project-hibernate, project-retire, project-reactivate, mission-suspend,
// mission-resume, hibernation-migrate) save what the pure changes below return; each has a dry run.
import { formatDate } from './i18n.mjs';
import { clip } from './util.mjs';

export const STANDINGS = ['active', 'hibernated', 'retired'];
/** The longest reason kept (free text: the redacted copy of the settings drops it, src/config.mjs). */
export const REASON_MAX = 300;
// The manager's old way to hibernate: the mission's days emptied and its schedule kept under one of these keys, the
// name sometimes marked "(hibernado)". A mission with no days and neither key only runs when asked: never suspended.
export const LEGACY_KEYS = ['schedule_hibernado', 'schedule_desligado'];
const LEGACY_MARK = /\s*\((?:hibernad[oa]|desligad[oa]|suspens[oa])\)\s*/gi;

const cleanReason = text => (text == null || !String(text).trim() ? null : clip(String(text).replace(/\s+/g, ' ').trim(), REASON_MAX));
const missionsOf = config => Object.entries(config?.missions ?? {}).filter(([, m]) => m && typeof m === 'object');

/** A project's standing, always whole: { state, since, reason, by } ("active" with nulls when none is set). */
export function standingOf(config, id) {
  const s = config?.projects?.[id]?.standing;
  const state = STANDINGS.includes(s?.state) ? s.state : 'active';
  return { state, since: s?.since ?? null, reason: s?.reason ?? null, by: s?.by ?? null };
}

/** "hibernated" or "retired" for a project set aside, else null (active, or no such project). */
export const archivedState = (config, id) => {
  const { state } = standingOf(config, id);
  return state === 'active' ? null : state;
};

/** The projects set aside: { <id>: "hibernated" | "retired" }. */
export const archivedProjects = config => Object.fromEntries(Object.keys(config?.projects ?? {}).map(id => [id, archivedState(config, id)]).filter(([, s]) => s));

/**
 * A mission's standing now: its project's when that is not active ("hibernated", "retired"), else "suspended" when
 * suspended on its own, else "active". Only an active one is scheduled.
 */
export function missionStanding(config, id) {
  const m = config?.missions?.[id];
  return archivedState(config, m?.project) ?? (m?.suspended ? 'suspended' : 'active');
}

/** When a mission last came back (ms; 0 when never): its own resume or its project's reactivation. */
export function backSince(config, id) {
  const m = config?.missions?.[id];
  const own = Date.parse(m?.resumed?.at ?? '') || 0;
  const s = standingOf(config, m?.project);
  const project = s.state === 'active' ? Date.parse(s.since ?? '') || 0 : 0;
  return Math.max(own, project);
}

/** The list with "standing" ("hibernated" or "retired") on each entry whose project is set aside; the others as they are. */
export const markArchived = (list, config, key = 'project') => (list ?? []).map(x => {
  const s = x && archivedState(config, x[key]);
  return s ? { ...x, standing: s } : x;
});

/**
 * A date given with --since: "2026-12-05", "05/12/2026" (day first) or a full ISO time, not ahead of "at". Returns
 * the ISO time (a bare date at midnight, local time); throws when unreadable or ahead.
 */
export function parseSince(text, at = new Date()) {
  const s = String(text ?? '').trim();
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const d = br ? new Date(Number(br[3]), Number(br[2]) - 1, Number(br[1])) : day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(s);
  if (!s || Number.isNaN(d.getTime())) throw new Error(`--since takes a date such as 2026-12-05 or 05/12/2026, not "${s}".`);
  if (d.getTime() > at.getTime()) throw new Error('--since must be a date in the past.');
  return d.toISOString();
}

/**
 * A project's standing changed to "to" (active, hibernated or retired), with what it does to its missions. Pure: returns
 * { config (a changed copy), changed, before, after, missions: { suspended, resumed, already, own } } (mission ids).
 * Setting a project aside suspends its missions not suspended yet (cause "project"); bringing it back resumes those
 * its standing suspended, a mission suspended on its own staying so ("own"). The same change again changes nothing.
 * since: when it was really set aside (the migration of the old marks), for the standing and the missions it suspends.
 */
export function changeStanding(config, id, to, { reason = null, since = null, by = 'owner', at = new Date() } = {}) {
  if (!config?.projects?.[id]) throw new Error(`Unknown project: ${id}.`);
  if (!STANDINGS.includes(to)) throw new Error(`A project is ${STANDINGS.join(', ')}.`);
  const next = structuredClone(config);
  const stamp = at.toISOString();
  const before = standingOf(config, id);
  const why = cleanReason(reason);
  const project = next.projects[id];
  const done = { suspended: [], resumed: [], already: [], own: [] };
  const missions = missionsOf(next).filter(([, m]) => m.project === id);
  if (to === 'active') {
    if (before.state !== 'active') project.standing = { state: 'active', since: stamp, reason: why, by };
    for (const [mid, m] of missions) {
      if (m.suspended?.cause === 'project') {
        delete m.suspended;
        m.resumed = { at: stamp, by };
        done.resumed.push(mid);
      } else if (m.suspended) done.own.push(mid);
    }
  } else {
    const same = before.state === to;
    if (!same || why || since) {
      project.standing = { state: to, since: since ?? (same ? before.since : null) ?? stamp, reason: why ?? (same ? before.reason : null), by };
    }
    for (const [mid, m] of missions) {
      // one the old marks left suspended (migrated) was suspended for its project's sake: it comes back with the project
      if (m.suspended && m.suspended.cause !== 'project' && m.suspended.from) m.suspended.cause = 'project';
      if (m.suspended?.cause === 'project') done.already.push(mid);
      else if (m.suspended) done.own.push(mid);
      else {
        m.suspended = { at: since ?? stamp, by, reason: null, cause: 'project' };
        done.suspended.push(mid);
      }
    }
  }
  const changed = JSON.stringify(next) !== JSON.stringify(config);
  return { config: changed ? next : config, changed, before, after: standingOf(next, id), missions: done };
}

const knownMission = (config, id) => {
  const m = config?.missions?.[id];
  if (!m || typeof m !== 'object') throw new Error(`Unknown mission: ${id}.`);
  return m;
};

/**
 * A mission suspended on its own (cause "mission"), its schedule kept. Pure: { config, changed, standing }. A reason
 * given replaces the one kept; one suspended by its project's standing becomes suspended on its own (it stays off
 * when the project comes back).
 */
export function suspendMission(config, id, { reason = null, by = 'owner', at = new Date() } = {}) {
  const old = knownMission(config, id).suspended;
  const why = cleanReason(reason);
  const next = structuredClone(config);
  const m = next.missions[id];
  if (!old) m.suspended = { at: at.toISOString(), by, reason: why, cause: 'mission' };
  else m.suspended = { ...old, cause: 'mission', ...(why ? { reason: why, by } : {}) };
  const changed = JSON.stringify(next) !== JSON.stringify(config);
  return { config: changed ? next : config, changed, standing: missionStanding(next, id) };
}

/**
 * A mission back on its schedule, exactly as it was. Pure: { config, changed, standing } ("hibernated" or "retired"
 * when its project still holds it).
 */
export function resumeMission(config, id, { by = 'owner', at = new Date() } = {}) {
  if (!knownMission(config, id).suspended) return { config, changed: false, standing: missionStanding(config, id) };
  const next = structuredClone(config);
  delete next.missions[id].suspended;
  next.missions[id].resumed = { at: at.toISOString(), by };
  return { config: next, changed: true, standing: missionStanding(next, id) };
}

/**
 * The old marks become suspensions: a mission with no days and its schedule kept under schedule_hibernado or
 * schedule_desligado gets that schedule back, loses the key and the "(hibernado)" mark in its name, and is suspended
 * (cause "project" when its project is set aside, else "mission"; "from" names the key). A mission with no days and no
 * such key only runs when asked: untouched. One with days again keeps everything ("skipped"). Pure and idempotent:
 * { config, changed, missions: [{ id, from, schedule, name, renamed, cause }], skipped: [{ id, why }] }.
 */
export function migrateHibernation(config, { by = 'owner', at = new Date(), since = null } = {}) {
  const next = structuredClone(config);
  const missions = [];
  const skipped = [];
  for (const [id, m] of missionsOf(next)) {
    const from = LEGACY_KEYS.find(k => m[k] && typeof m[k] === 'object');
    if (!from) continue;
    if ((m.schedule?.days ?? []).length) {
      skipped.push({ id, why: `it has days again; ${from} kept as it is` });
      continue;
    }
    m.schedule = { ...(m.schedule ?? {}), ...m[from] };
    for (const k of LEGACY_KEYS) delete m[k];
    const name = typeof m.name === 'string' ? m.name.replace(LEGACY_MARK, ' ').replace(/\s{2,}/g, ' ').trim() : m.name;
    const renamed = name !== m.name;
    if (renamed) m.name = name;
    const cause = archivedState(next, m.project) ? 'project' : 'mission';
    m.suspended ??= { at: since ?? at.toISOString(), by, reason: null, cause, from };
    missions.push({ id, from, schedule: m.schedule, name: m.name, renamed, cause: m.suspended.cause });
  }
  const changed = JSON.stringify(next) !== JSON.stringify(config);
  return { config: changed ? next : config, changed, missions, skipped };
}

const when = iso => (iso ? formatDate(iso) : '?');
const STATE_WORDS = { hibernated: 'hibernated', retired: 'retired', suspended: 'suspended', active: 'active' };

/**
 * The manager's one line: the projects set aside (state and since when) and the missions suspended in active projects,
 * never their items; '' when none.
 */
export function archivedLine(config) {
  const projects = Object.entries(archivedProjects(config));
  const own = missionsOf(config).filter(([, m]) => m.suspended && !archivedState(config, m.project)).map(([id]) => id);
  if (!projects.length && !own.length) return '';
  const list = projects.map(([id, s]) => `${id} ${STATE_WORDS[s]} since ${when(standingOf(config, id).since)}`).join(', ');
  return `Archived (held whatever the focus, no alerts nor counts; their runs, deliveries and board items are kept but left out of the lines here): ${list || 'no project'}${own.length ? `; missions suspended in active projects: ${own.join(', ')}` : ''}. Back with node src/cli.mjs project-reactivate <id> or mission-resume <id>, only at the owner's request.`;
}

/** What a change of standing did or would do, in lines for the terminal. */
export function standingLines(id, r, dryRun = false) {
  const would = dryRun ? 'Would ' : '';
  const verb = (word, past) => (dryRun ? `${would}${word}` : past);
  if (!r.changed) return [`${id}: nothing to change (${r.after.state}${r.after.since ? ` since ${when(r.after.since)}` : ''}).`];
  const lines = [`${id}: ${r.before.state} -> ${r.after.state}${r.after.state !== 'active' ? ` since ${when(r.after.since)}` : ''}${r.after.reason ? ` (${r.after.reason})` : ''}.`];
  if (r.missions.suspended.length) lines.push(`${verb('suspend', 'Suspended')} its missions: ${r.missions.suspended.join(', ')} (their schedules kept).`);
  if (r.missions.resumed.length) lines.push(`${verb('resume', 'Resumed')} its missions on their own schedules: ${r.missions.resumed.join(', ')} (no catching up on the times missed).`);
  if (r.missions.already.length) lines.push(`Already suspended with the project: ${r.missions.already.join(', ')}.`);
  if (r.missions.own.length) lines.push(`Suspended on their own, left so: ${r.missions.own.join(', ')} (node src/cli.mjs mission-resume <id>).`);
  if (r.after.state !== 'active') lines.push('Its queued runs and board items stay as they are, held and out of the default view; nothing is deleted.');
  return lines;
}
