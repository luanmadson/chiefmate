// The notices' band at the top of Usage (ui/app.js alertsHtml): which notices hold a place there, so it shows what
// is current and nothing days old, one notice at a time; and what the bars say, each fact once. Pure:
// scripts/unit.mjs tests it. The notices come
// from src/attention.mjs, which already drops a notice whose cause ended and archives an info notice once seen or a day
// old; a notice that leaves the band still shows in its section's list and in the menu's marks.

const HOUR = 3600_000;
export const INFO_LIFE = 24 * HOUR; // an info notice leaves the band after a day...
export const BAND_AGE = 48 * HOUR; // ...any other after two days, unless it is urgent and its cause still holds

// What happened once, not a state that lasts: a run failed, a task finished, an update installed, an account switched.
const EVENTS = new Set(['failed', 'done', 'updated', 'account-switch']);

/** How long ago a notice began (ms), or 0 when it says no time: a state with no start shows while it lasts. */
export function noticeAge(i, now = Date.now()) {
  const at = Date.parse(i?.at ?? '');
  return Number.isFinite(at) ? Math.max(0, now - at) : 0;
}

/**
 * Whether a notice holds a place in the band: a call or a live session's request until answered, an urgent state
 * while it lasts, an info notice for a day, any other for two days.
 */
export function inBand(i, now = Date.now()) {
  if (i.kind === 'needs') return true;
  if (i.level === 'urgent' && !EVENTS.has(i.kind)) return true;
  return noticeAge(i, now) <= (i.level === 'info' ? INFO_LIFE : BAND_AGE);
}

/**
 * The band's notices from a list already in order: { shown, more }. Closed, only the first not seen, and how many
 * others wait unseen; open ("open"), every one.
 */
export function bandLine(list, open = false) {
  const fresh = list.filter(i => !i.seen);
  return { shown: open ? list : fresh.slice(0, 1), more: Math.max(0, fresh.length - 1) };
}

// ---------- Each fact of the state said once ----------
// The work going on is said by the focus line at the top (#focus); the account's usage by the status bar at the bottom.

/**
 * What the status bar says of the work: { kind: 'waiting' } (the queue waits for the account's limit), { kind:
 * 'queue', count }, or null: never the runs going on nor "idle", which the focus line at the top says.
 */
export function barWork(running, queue = []) {
  if (running) return null;
  if (queue.some(r => r.status === 'waiting')) return { kind: 'waiting' };
  return queue.length ? { kind: 'queue', count: queue.length } : null;
}

/**
 * Whether the manager's presence names the work going on: in focus mode and on a phone, where the focus line is hidden
 * or cut to the project's name, but not beside that line on a computer's title bar.
 */
export const presenceNamesWork = ({ focus = false, phone = false } = {}) => focus || phone;

// A quiet agent can be doing long work. Only the panel's response, including
// an unchanged reading, confirms that its data is still current.
export function panelReading(start, confirmed, offline, now) {
  const seconds = Math.max(0, Math.floor((now - (confirmed ?? start)) / 1000));
  const mode = offline ? 'offline' : seconds >= 10 ? 'delayed' : confirmed == null ? 'loading' : 'live';
  return { mode, seconds };
}

// The regular poll and an action's immediate poll can overlap. An older
// response must never rewind a decision, a project, or the connection warning.
export class PanelReader {
  constructor() {
    this.issued = this.settled = 0;
    this.tag = null;
    this.confirmed = null;
    this.offline = false;
    this.start = Date.now();
  }

  async read(fetcher, current) {
    const n = ++this.issued;
    const tag = current && this.tag;
    try {
      const r = await fetcher('/api/state', { cache: 'no-store', headers: tag ? { 'if-none-match': tag } : {}, signal: AbortSignal.timeout?.(30_000) });
      const same = r.status === 304 && !!tag;
      if (!r.ok && !same) throw new Error('State request failed');
      const next = same ? current : await r.json();
      if (!next?.ai || !Array.isArray(next.projects) || !Number.isFinite(Date.parse(next.now))) throw new Error('Incomplete state');
      if (n < this.settled || (same && this.tag !== tag)) return null;
      this.settled = n;
      this.tag = same ? tag : r.headers.get('etag');
      this.confirmed = Date.now();
      this.offline = false;
      return next;
    } catch (error) {
      if (n < this.settled) return null;
      this.settled = n;
      this.offline = true;
      throw error;
    }
  }
}
