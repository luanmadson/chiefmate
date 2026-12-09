// The manager's reminders (data/manager/reminders.json): what it promised to check or to tell the owner at a given time
// ("remind me on Friday", "check the deploy tomorrow morning", "the jury is on the 15th"). Set with
// `node src/cli.mjs remind <when> "<what>"`; at its time Chiefmate wakes the manager with a "reminder" event (src/news.mjs),
// and the reminder stays due, in the situation and in the daily check (src/dailycheck.mjs), until the manager closes it
// (remind done) or moves it (remind move). A promise with a date lives here, not in the handoff of a renewed
// conversation nor in the notes, where it was lost or never looked at again.
import path from 'node:path';
import { formatDateTime } from './i18n.mjs';
import { clip, DATA, ensureDir, now, readJson, writeJson } from './util.mjs';

const file = () => path.join(ensureDir(path.join(DATA, 'manager')), 'reminders.json');
const OPEN = ['open', 'due'];
// The time a reminder with only a day gets: the morning summary's.
export const DEFAULT_TIME = '08:00';
// The closed ones kept, the newest, for the record.
const KEEP_CLOSED = 100;

export const readReminders = () => {
  const list = readJson(file(), []);
  return Array.isArray(list) ? list : [];
};
const save = list => {
  const open = list.filter(r => OPEN.includes(r.status));
  const closed = list.filter(r => !OPEN.includes(r.status)).slice(-KEEP_CLOSED);
  writeJson(file(), [...closed, ...open].sort((a, b) => a.id - b.id));
};

const at = (y, m, d, hh, mm) => {
  const date = new Date(y, m - 1, d, hh, mm, 0, 0);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
};
const hm = text => {
  const m = /^(\d{1,2})(?::|h)(\d{2})?$/i.exec(String(text ?? '').trim());
  return m && Number(m[1]) < 24 && Number(m[2] ?? 0) < 60 ? [Number(m[1]), Number(m[2] ?? 0)] : null;
};

/**
 * When a reminder is due, from the words given (local time): "2026-12-15", "2026-12-15 09:30", "15/12", "15/12/2026 9h",
 * "tomorrow" / "amanhã" [time], "today" / "hoje" <time>, a time alone ("17:00": today, or tomorrow when it has passed),
 * or a delay: "+30m", "+2h", "+3d", "+1w". A day with no time gets DEFAULT_TIME. Null when it is none of these.
 */
export function parseWhen(text, from = new Date()) {
  const words = String(text ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length || words.length > 2) return null;
  const delay = /^\+(\d+)\s*(m|min|h|d|w)$/.exec(words.join(''));
  if (delay) {
    const unit = { m: 60_000, min: 60_000, h: 3_600_000, d: 86_400_000, w: 7 * 86_400_000 }[delay[2]];
    return new Date(from.getTime() + Number(delay[1]) * unit);
  }
  const time = words[1] ? hm(words[1]) : hm(DEFAULT_TIME);
  if (words[1] && !time) return null;
  const [hh, mm] = time;
  const day = words[0];
  if (words.length === 1 && hm(day) && /[:h]/.test(day)) {
    const [h1, m1] = hm(day);
    const today = at(from.getFullYear(), from.getMonth() + 1, from.getDate(), h1, m1);
    return today > from ? today : new Date(today.getTime() + 86_400_000);
  }
  const plus = n => {
    const d = new Date(from);
    d.setDate(d.getDate() + n);
    return at(d.getFullYear(), d.getMonth() + 1, d.getDate(), hh, mm);
  };
  if (['today', 'hoje'].includes(day)) return plus(0);
  if (['tomorrow', 'amanhã', 'amanha'].includes(day)) return plus(1);
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:t(\d{2}):(\d{2}))?$/.exec(day);
  if (m) return m[4] && words.length === 1 ? at(+m[1], +m[2], +m[3], +m[4], +m[5]) : at(+m[1], +m[2], +m[3], hh, mm);
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(day);
  if (m) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : from.getFullYear();
    const found = at(year, +m[2], +m[1], hh, mm);
    // A day and month already past this year, with no year given: next year's.
    return found && !m[3] && found < from && from - found > 86_400_000 ? at(year + 1, +m[2], +m[1], hh, mm) : found;
  }
  return null;
}

/** Sets a reminder: { id, due, text, ... }. quiet: the manager acts on it without a notice to the owner. */
export function addReminder({ when, text, project = null, plan = null, run = null, by = 'manager', quiet = false, from = new Date() }) {
  const due = when instanceof Date ? when : parseWhen(when, from);
  if (!due || Number.isNaN(due.getTime())) throw new Error(`Not a time: "${when ?? ''}". Use a day (2026-12-15, 15/12, tomorrow), a day and a time (15/12 09:30), a time (17:00) or a delay (+2h, +3d).`);
  const what = clip(String(text ?? '').replace(/\s+/g, ' ').trim(), 400);
  if (!what) throw new Error('What should the reminder say?');
  const list = readReminders();
  const reminder = {
    id: list.reduce((n, r) => Math.max(n, r.id), 0) + 1, due: due.toISOString(), text: what,
    ...(project ? { project } : {}), ...(plan ? { plan: String(plan).replace(/^#/, '') } : {}), ...(run ? { run } : {}),
    ...(quiet ? { quiet: true } : {}), by, created: now(), status: 'open',
  };
  save([...list, reminder]);
  return reminder;
}

const find = (list, id) => {
  const r = list.find(x => String(x.id) === String(id ?? '').replace(/^#/, ''));
  if (!r) throw new Error(`No reminder #${id ?? ''}.`);
  return r;
};

/** Closes a reminder: done (handled, with a note on what was done) or canceled (no longer needed). */
export function closeReminder(id, { status = 'done', note = null, by = 'manager' } = {}) {
  const list = readReminders();
  const r = find(list, id);
  if (!OPEN.includes(r.status)) throw new Error(`Reminder #${r.id} is already ${r.status}.`);
  Object.assign(r, { status, closed: now(), closedBy: by, ...(note ? { note: clip(String(note), 300) } : {}) });
  save(list);
  return r;
}

/** Moves a reminder to another time: open again, to be told then. */
export function moveReminder(id, when, { from = new Date() } = {}) {
  const due = parseWhen(when, from);
  if (!due) throw new Error(`Not a time: "${when ?? ''}".`);
  const list = readReminders();
  const r = find(list, id);
  if (!OPEN.includes(r.status)) throw new Error(`Reminder #${r.id} is ${r.status}: set a new one.`);
  Object.assign(r, { due: due.toISOString(), status: 'open', moved: (r.moved ?? 0) + 1 });
  delete r.told;
  save(list);
  return r;
}

export const openReminders = () => readReminders().filter(r => OPEN.includes(r.status)).sort((a, b) => Date.parse(a.due) - Date.parse(b.due));

const where = r => [r.project ? `project ${r.project}` : '', r.plan ? `item #${r.plan}` : '', r.run ? `run ${r.run}` : ''].filter(Boolean).join(', ');
/** A reminder in one line, for the manager. */
export const reminderLine = r => `#${r.id} ${formatDateTime(r.due)}${where(r) ? ` (${where(r)})` : ''}: ${clip(r.text, 160)}`;

/**
 * The reminders whose time came (at, ms): marked due and returned, each once, for the manager's news. A computer
 * asleep at the time tells them when it wakes.
 */
export function takeDueReminders(at = Date.now()) {
  const list = readReminders();
  const due = list.filter(r => r.status === 'open' && Date.parse(r.due) <= at);
  if (!due.length) return [];
  for (const r of due) Object.assign(r, { status: 'due', told: new Date(at).toISOString() });
  save(list);
  return due;
}

/** The event's text for a reminder whose time came. */
export const reminderNews = r => `Reminder #${r.id}, set ${formatDateTime(r.created)}${r.by && r.by !== 'manager' ? ` by the ${r.by}` : ''}${where(r) ? ` (${where(r)})` : ''}, for ${formatDateTime(r.due)}: ${r.text}\nDo what it says now, or tell the owner when it is theirs. Then close it with node src/cli.mjs remind done ${r.id} --note "<what you did>", or move it with remind move ${r.id} <when>.`;

/** The situation's line on the reminders: the due ones not closed, then the next ones. Null with none. */
export function remindersLine(at = Date.now()) {
  const open = openReminders();
  if (!open.length) return null;
  const due = open.filter(r => r.status === 'due' || Date.parse(r.due) <= at);
  const next = open.filter(r => !due.includes(r));
  const parts = [];
  if (due.length) parts.push(`due and not closed (act, then remind done <id> --note, or remind move <id> <when>): ${due.slice(0, 8).map(reminderLine).join('; ')}${due.length > 8 ? `; and ${due.length - 8} more` : ''}`);
  if (next.length) parts.push(`next: ${next.slice(0, 6).map(reminderLine).join('; ')}${next.length > 6 ? `; and ${next.length - 6} more (remind list)` : ''}`);
  return `Your reminders (node src/cli.mjs remind): ${parts.join('. ')}.`;
}
