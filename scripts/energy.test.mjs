// Tests of energy saving (src/energy.mjs, src/energyfacts.mjs, src/winpower.mjs), all made up: the computer never sleeps
// nor restarts, and no alarm is registered. They keep their own data folder: CHIEFMATE_DATA when given (run twice on the
// same one, they pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-energy-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const energy = await import('../src/energy.mjs');
const { autopilotAhead, quietHoursEnd, reportAhead } = await import('../src/autopilot.mjs');
const facts = await import('../src/energyfacts.mjs');
const power = await import('../src/power.mjs');
const { queueAhead } = await import('../src/queue.mjs');
const { readNotifications, readState, recordNotification, saveRun, saveState } = await import('../src/store.mjs');
const { findProblems } = await import('../src/watch.mjs');
const { isLate } = await import('../src/schedule.mjs');
const { workedSince } = await import('../src/util.mjs');
const win = await import('../src/winpower.mjs');
const { decide, inNight, isRemoteUse, nightOf, restartRefusal, windowsProblems } = energy;

after(() => {
  energy.stopEnergy();
  if (own) removeTestFolder(temp);
});

const MIN = 60_000;
const HOUR = 60 * MIN;
// A Tuesday at 02:00, local time.
const NIGHT = new Date(2026, 2, 3, 2, 0, 0).getTime();
const clockAt = (hours, minutes = 0, day = 3) => new Date(2026, 2, day, hours, minutes, 0).getTime();
const WIN = { idleMs: 30 * MIN, sleep: true, awake: false, battery: false, hasBattery: false, wakeTimers: 1, unattendedSleep: 0, autoSignIn: true };
const settings = (more = {}) => energy.energySettings({ energy: { enabled: true, ...more } });
const work = (at, what = "Sam's mission") => [{ at, what }];
const ids = d => d.blockers.map(b => b.id);

// ---------- The decision ----------

test('energy saving: off by default, and with nothing going on and the next work far it naps', () => {
  assert.deepEqual(energy.energySettings({}), { enabled: false, hours: null, restart: true });
  assert.deepEqual(ids(decide({ win: WIN }, energy.energySettings({}), NIGHT)), ['off']);
  const d = decide({ win: WIN, work: work(NIGHT + 3 * HOUR) }, settings(), NIGHT);
  assert.deepEqual([d.action, d.blockers, d.napAt, d.wakeAt, d.restart], ['nap', [], NIGHT, NIGHT + 3 * HOUR - 5 * MIN, true]);
  assert.equal(d.next.what, "Sam's mission");
});

test('energy saving: every blocker, any one, means wait', () => {
  const table = [
    [{ running: 1 }, 'run'], [{ starting: 1 }, 'run'], [{ startable: 1 }, 'run'], [{ overdue: 1 }, 'mission'], [{ approved: 1 }, 'approved'],
    [{ turns: true }, 'turn'], [{ windows: [{ name: 'Ana', worked: NIGHT - 29 * MIN }] }, 'window'],
    [{ answering: true }, 'manager'], [{ messages: 1 }, 'manager'], [{ news: true }, 'news'],
    [{ updating: true }, 'update'], [{ updateWaiting: true }, 'update'], [{ power: 'standby' }, 'power'], [{ power: 'stopping' }, 'power'],
    [{ ownerWaits: true }, 'owner_waits'], [{ signIn: true }, 'sign_in'],
    [{ busyAt: NIGHT - 9 * MIN }, 'quiet'], [{ remoteAt: NIGHT - 14 * MIN }, 'remote'],
    [{ canceledAt: NIGHT - 59 * MIN }, 'canceled'], [{ failedAt: NIGHT - 29 * MIN }, 'failed'],
    [{ work: work(NIGHT + 30 * MIN) }, 'soon'],
    [{ win: { ...WIN, idleMs: 9 * MIN } }, 'input'], [{ win: { ...WIN, idleMs: null } }, 'input'],
    [{ win: { ...WIN, awake: true } }, 'awake'], [{ win: { ...WIN, awake: null } }, 'awake'],
    [{ win: { ...WIN, battery: true } }, 'battery'], [{ win: { ...WIN, battery: null } }, 'battery'],
    [{ win: { ...WIN, sleep: false } }, 'no_sleep'], [{ win: { ...WIN, sleep: null } }, 'no_sleep'],
    [{ win: { ...WIN, wakeTimers: 0 } }, 'wake_timers'], [{ win: { ...WIN, wakeTimers: 2 } }, 'wake_timers'], [{ win: { ...WIN, wakeTimers: null } }, 'wake_timers'],
    [{ win: { ...WIN, unattendedSleep: 120 } }, 'unattended_sleep'], [{ win: { ...WIN, unattendedSleep: null } }, 'unattended_sleep'],
    [{ win: { error: 'no answer' } }, 'unreadable'], [{ win: null }, 'unreadable'],
  ];
  for (const [fact, id] of table) {
    const d = decide({ win: WIN, power: 'on', ...fact }, settings(), NIGHT);
    assert.deepEqual([d.action, ids(d)], ['wait', [id]], JSON.stringify(fact));
    assert.ok(d.blockers[0].text.length > 10, id);
  }
  // Each time is over once it went by.
  for (const past of [{ busyAt: NIGHT - 10 * MIN }, { remoteAt: NIGHT - 15 * MIN }, { canceledAt: NIGHT - 60 * MIN }, { failedAt: NIGHT - 30 * MIN }, { windows: [{ name: 'Ana', worked: NIGHT - 30 * MIN }] }, { win: { ...WIN, idleMs: 10 * MIN } }]) {
    assert.equal(decide({ win: WIN, ...past }, settings(), NIGHT).action, 'nap', JSON.stringify(past));
  }
  assert.deepEqual(windowsProblems(WIN), []);
  for (const p of windowsProblems({ ...WIN, sleep: false, wakeTimers: 2, unattendedSleep: 1 })) assert.ok(p.text && p.fix, p.id);
});

test('energy saving: Windows is read only when nothing else blocks', () => {
  const free = decide({ work: [] }, settings(), NIGHT);
  assert.deepEqual([free.action, free.readWindows, free.blockers], ['wait', true, []]);
  assert.equal(decide({ running: 1 }, settings(), NIGHT).readWindows, false);
});

test('energy saving: the next work, from the hour on', () => {
  const at = minutes => decide({ win: WIN, work: work(NIGHT + minutes * MIN) }, settings(), NIGHT);
  assert.equal(at(60).action, 'wait', 'exactly an hour is not more than an hour');
  assert.equal(at(61).action, 'nap');
  // the earliest of them all
  const d = decide({ win: WIN, work: [{ at: NIGHT + 5 * HOUR, what: 'later' }, { at: NIGHT + 2 * HOUR, what: 'limit' }] }, settings(), NIGHT);
  assert.deepEqual([d.next.what, d.wakeAt], ['limit', NIGHT + 2 * HOUR - 5 * MIN]);
  // none known, or far: at most 12 hours
  assert.equal(decide({ win: WIN }, settings(), NIGHT).wakeAt, NIGHT + 12 * HOUR);
  assert.equal(decide({ win: WIN }, settings(), NIGHT).next, null);
  assert.equal(decide({ win: WIN, work: work(NIGHT + 40 * HOUR) }, settings(), NIGHT).wakeAt, NIGHT + 12 * HOUR);
  // the countdown's slack: the hour may shorten by a minute or two meanwhile
  assert.equal(decide({ win: WIN, work: work(NIGHT + 59 * MIN) }, { ...settings(), slack: 2 * MIN }, NIGHT).action, 'nap');
});

test('energy saving: the hours, across midnight', () => {
  const s = settings({ hours: '23:00-07:00' });
  const on = at => decide({ win: WIN }, s, at);
  assert.deepEqual(ids(on(clockAt(22, 59))), ['hours']);
  assert.equal(on(clockAt(22, 59)).napAt, clockAt(23), 'napAt is when they begin');
  assert.equal(on(clockAt(23)).action, 'nap');
  assert.equal(on(clockAt(23)).wakeAt, clockAt(7, 0, 4), 'the alarm is their end, on the next day');
  assert.equal(on(clockAt(2)).wakeAt, clockAt(7));
  assert.equal(on(clockAt(6, 4)).action, 'nap');
  assert.deepEqual(ids(on(clockAt(6, 5))), ['ending'], 'too little of them is left');
  assert.deepEqual(ids(on(clockAt(7))), ['hours']);
  // the work before their end comes first; the one after it does not
  assert.equal(decide({ win: WIN, work: work(clockAt(4)) }, s, clockAt(2)).wakeAt, clockAt(3, 55));
  assert.equal(decide({ win: WIN, work: work(clockAt(9)) }, s, clockAt(2)).wakeAt, clockAt(7));
  // within one day
  assert.equal(decide({ win: WIN }, settings({ hours: '12:00-14:00' }), clockAt(12, 30)).wakeAt, clockAt(14));
  assert.equal(quietHoursEnd({ from: 1380, to: 420 }, new Date(clockAt(7))), clockAt(7, 0, 4));
});

test('energy saving: when it would sleep, as far as known', () => {
  const later = decide({ busyAt: NIGHT - 4 * MIN, win: WIN, work: work(NIGHT + 3 * HOUR) }, settings(), NIGHT);
  assert.deepEqual([later.napAt, later.wakeAt], [NIGHT + 6 * MIN, NIGHT + 3 * HOUR - 5 * MIN]);
  assert.equal(decide({ running: 1 }, settings(), NIGHT).napAt, null, 'no one knows when a run ends');
  assert.equal(decide({ busyAt: NIGHT, work: work(NIGHT + 65 * MIN) }, settings(), NIGHT).napAt, null, 'the hour is gone by then');
  assert.equal(decide({ busyAt: clockAt(5, 58), win: WIN }, settings({ hours: '23:00-07:00' }), clockAt(6)).napAt, null, 'their end is too near by then');
});

// ---------- The restart ----------

test('energy saving: the restart, once a night and only in the night', () => {
  assert.equal(nightOf(clockAt(23)), nightOf(clockAt(7, 0, 4)), 'a night is one, across midnight');
  assert.notEqual(nightOf(clockAt(11, 59)), nightOf(clockAt(12)), 'noon to noon');
  assert.deepEqual([inNight(null, clockAt(21, 59)), inNight(null, clockAt(22)), inNight(null, clockAt(7, 59)), inNight(null, clockAt(8, 5)), inNight(null, clockAt(9))], [false, true, true, true, false]);
  const hours = settings({ hours: '12:00-14:00' }).hours;
  assert.deepEqual([inNight(hours, clockAt(13)), inNight(hours, clockAt(14)), inNight(hours, clockAt(23))], [true, true, false], 'inside the hours when set, their end too');
  const then = (more, s = {}) => {
    const d = decide({ win: WIN, work: work(NIGHT + 3 * HOUR), ...more }, settings(s), NIGHT);
    return [d.restart, !!d.restartWhy];
  };
  assert.deepEqual(then({}), [true, false]);
  assert.deepEqual(then({}, { restart: false }), [false, true]);
  assert.deepEqual(then({ win: { ...WIN, autoSignIn: false } }), [false, true]);
  assert.deepEqual(then({ restartNight: nightOf(NIGHT) }), [false, true]);
  assert.deepEqual(then({ work: work(NIGHT + 9 * HOUR) }), [false, true], 'the alarm rings outside the night');
});

test('energy saving: the restart is refused when anyone used the computer or work goes on', () => {
  const nap = { wokeAt: NIGHT, wakeAt: NIGHT };
  const at = NIGHT + MIN;
  const refused = (more = {}, n = nap, s = settings()) => restartRefusal(n, { win: { ...WIN, idleMs: HOUR }, ...more }, s, at);
  assert.equal(refused(), null);
  for (const fact of [{ running: 1 }, { starting: 1 }, { turns: true }, { answering: true }, { updating: true }, { power: 'stopping' }, { ownerWaits: true }, { signIn: true }, { remoteAt: at - MIN }, { windows: [{ name: 'Ana', worked: at - MIN }] }]) {
    assert.match(String(refused(fact)), /work is going on/, JSON.stringify(fact));
  }
  // what waits for the hold to go does not stop it: it starts after the restart
  for (const fact of [{ startable: 2 }, { overdue: 1 }, { work: work(at + 4 * MIN) }, { busyAt: at }]) assert.equal(refused(fact), null, JSON.stringify(fact));
  assert.match(refused({ win: { ...WIN, idleMs: 3 * MIN } }), /used/, 'the key that woke it counts as use');
  assert.match(refused({ win: { error: 'x' } }), /read/);
  assert.match(refused({ win: { ...WIN, idleMs: HOUR, awake: true } }), /awake/);
  assert.match(refused({}, { wokeAt: NIGHT, wakeAt: NIGHT + 2 * HOUR }), /not its alarm/);
  assert.match(refused({}, { wokeAt: NIGHT + 20 * MIN, wakeAt: NIGHT }), /not its alarm/);
  assert.ok(refused({ restartNight: nightOf(NIGHT) }));
  assert.ok(refused({}, nap, settings({ restart: false })));
  assert.ok(refused({}, nap, energy.energySettings({})));
});

// ---------- What it looks at ----------

test('energy saving: the missions and the focus', () => {
  const at = clockAt(2);
  const daily = { name: 'Morning check', project: 'site', schedule: { days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], time: '06:00' } };
  const schedule = { check: new Date(clockAt(6, 0, 2)).toISOString() };
  const ahead = (more = {}) => facts.missionsAhead({ missions: { check: daily }, schedule, at, ...more });
  assert.deepEqual(ahead(), { overdue: 0, work: [{ at: clockAt(6), what: 'Morning check' }] });
  assert.deepEqual(ahead({ schedule: { check: new Date(clockAt(6, 0, 1)).toISOString() } }), { overdue: 1, work: [] }, 'its time came and it did not start yet');
  assert.deepEqual(ahead({ free: () => Infinity }).work, [], 'held by the focus, with no end');
  assert.deepEqual(ahead({ free: () => clockAt(8) }).work, [{ at: clockAt(8), what: 'Morning check' }], 'the focus ends after its time');
  assert.deepEqual(ahead({ schedule: { check: new Date(clockAt(6, 0, 1)).toISOString() }, free: () => clockAt(4) }), { overdue: 0, work: [{ at: clockAt(4), what: 'Morning check' }] }, 'missed while held: it runs when the focus ends');
  assert.deepEqual(ahead({ blocked: () => true }).work, [], 'waits for a person');
  assert.deepEqual(facts.missionsAhead({ missions: { asked: { name: 'Asked', project: 'site' } }, at }).work, [], 'a mission with no schedule');
  const suspended = { ...daily, suspended: { at: new Date(clockAt(1)).toISOString(), by: 'owner', reason: null, cause: 'mission' } };
  assert.deepEqual(ahead({ missions: { check: suspended } }), { overdue: 0, work: [] }, 'a mission suspended keeps its schedule but is no work ahead');
  assert.deepEqual(ahead({ missions: { check: suspended }, schedule: { check: new Date(clockAt(6, 0, 1)).toISOString() } }), { overdue: 0, work: [] }, 'nor overdue');
  const until = new Date(clockAt(5)).toISOString();
  const focus = { mode: 'focus', only: ['site'], paused: [], until, previous: { mode: 'free', only: [], paused: ['shop'] } };
  assert.deepEqual(['site', 'blog', 'shop'].map(p => facts.freeAt(p, focus)), [0, clockAt(5), Infinity]);
  assert.equal(facts.freeAt('blog', { ...focus, until: null, previous: null }), Infinity);
});

test('energy saving: the queue ahead, without what waits for a person', () => {
  const config = { projects: { site: { name: 'Site' }, shop: { name: 'Shop' } } };
  const at = Date.now();
  const later = new Date(at + 2 * HOUR).toISOString();
  const run = (id, more = {}) => ({ id, kind: 'task', project: 'site', title: id, status: 'queued', created: new Date(at - HOUR).toISOString(), steps: [], ...more });
  const ahead = (...runs) => {
    const q = queueAhead(config, runs);
    return [q.startable, q.later.map(r => r.id)];
  };
  assert.deepEqual(ahead(), [0, []]);
  assert.deepEqual(ahead(run('ready')), [1, ['ready']]);
  assert.deepEqual(ahead(run('limit', { status: 'waiting', notBefore: later, limitWait: { window: 'five_hour' } })), [0, ['limit']], 'the renewal of a limit');
  assert.deepEqual(ahead(run('timed', { notBefore: later })), [0, ['timed']], 'a run with a time of its own');
  assert.deepEqual(ahead(run('held', { onHold: { by: 'owner', at: later } })), [0, []], 'on hold');
  assert.deepEqual(ahead(run('parked', { status: 'paused', parked: { request: 'q' } })), [0, []], 'parked');
  const { steer: _, queue: __, ...before } = readState();
  saveState({ ...before, steer: { mode: 'free', only: [], paused: ['site'], until: null, previous: null, changes: [] } });
  assert.deepEqual(ahead(run('focus'), run('other', { project: 'shop' })), [1, ['focus', 'other']], 'its project held by the focus: the caller asks when it is free');
  saveState(before);
});

test('energy saving: a run that waits for another run is not the next work', async () => {
  const { approvedBusy } = await import('../src/planning.mjs');
  // "dep" waits for the owner to merge its work; "next" waits for "dep" (--after)
  const dep = { id: 'energy-dep', project: 'site', title: 'Dep', status: 'done', pullRequest: 'u', steps: [] };
  const next = { id: 'energy-next', project: 'site', title: 'Next', status: 'queued', after: [dep.id], created: new Date(NIGHT).toISOString(), steps: [] };
  saveRun(dep);
  const config = { projects: { site: { name: 'Site' } }, autopilot: { enabled: true, projects: ['site'], week_pace: 'all', quiet_hours: '' } };
  const q = queueAhead(config, [next]);
  assert.deepEqual([q.startable, q.later], [0, []]);
  const item = { id: 8, project: 'site', status: 'triaged', recommend: 'now', agent: 'writer', title: 'Another item', level: 1, triaged_at: 'a', updated: 'a' };
  const at = new Date(NIGHT);
  assert.deepEqual(autopilotAhead({ config, at, runs: [next], items: [item] }), [{ project: 'site', at: NIGHT }], 'a queue with only waiting runs is empty');
  const { autopilot: before } = readState();
  saveState({ ...readState(), autopilot: { woken: { site: '8|' }, log: [], wakes: [] } });
  assert.deepEqual(autopilotAhead({ config, at, runs: [next], items: [item] }), [], 'the same wake key as checkAutopilot');
  saveState({ ...readState(), autopilot: before });
  const approved = { project: 'site', approved_at: at.toISOString(), status: 'queued', run: next.id };
  // its approved item doesn't hold the project's next one, as in startNext
  assert.deepEqual([...approvedBusy([approved], id => (id === next.id ? next : dep))], []);
  assert.deepEqual([...approvedBusy([approved], () => ({ ...next, after: [] }))], ['site']);
});

test('energy saving: a window at work is known by its conversation file', () => {
  const file = path.join(temp, 'conversation.jsonl');
  writeFileSync(file, '{}');
  const written = new Date(NIGHT);
  utimesSync(file, written, written);
  const session = { tool: 'claude', created: new Date(NIGHT - 5 * HOUR).toISOString() };
  assert.equal(facts.windowWorked(session, { conversation: () => file }), NIGHT);
  assert.equal(facts.windowWorked(session, { conversation: () => null }), NIGHT - 5 * HOUR, 'no file: since it opened');
  assert.equal(facts.windowWorked({ ...session, tool: 'codex' }, { codex: () => [file] }), NIGHT);
  assert.equal(facts.windowWorked({ ...session, tool: 'codex' }, { codex: () => [] }), NIGHT - 5 * HOUR);
});

test('energy saving: what counts as using the app from another device', () => {
  for (const [method, where] of [['POST', '/api/manager'], ['POST', '/api/state'], ['GET', '/'], ['GET', '/api/computer'], ['GET', '/api/deliveries'], ['GET', '/api/run/r1']]) assert.equal(isRemoteUse(method, where), true, `${method} ${where}`);
  for (const where of ['/api/state', '/api/health', '/api/session/s1', '/api/run/r1/feed', '/app.js', '/icon.png']) assert.equal(isRemoteUse('GET', where), false, where);
});

test("energy saving: the autopilot's next moves", () => {
  const at = new Date(clockAt(2));
  const item = { id: 7, project: 'site', status: 'triaged', recommend: 'now', agent: 'writer', title: 'An item', level: 1, triaged_at: 'a', updated: 'a' };
  const config = { projects: { site: { name: 'Site' } }, autopilot: { enabled: true, projects: ['site'], week_pace: 'all', quiet_hours: '23:00-07:00' } };
  const ahead = (more = {}) => autopilotAhead({ config, at, runs: [], items: [item], ...more });
  assert.deepEqual(ahead(), [{ project: 'site', at: clockAt(7) }], 'the end of its quiet hours');
  assert.deepEqual(ahead({ config: { ...config, autopilot: { ...config.autopilot, quiet_hours: '' } } }), [{ project: 'site', at: at.getTime() }], 'it would wake the manager now');
  assert.deepEqual(ahead({ free: () => clockAt(9) }), [{ project: 'site', at: clockAt(9) }], 'the focus ends later');
  assert.deepEqual(ahead({ free: () => Infinity }), []);
  assert.deepEqual(ahead({ items: [{ ...item, recommend: 'later' }] }), []);
  assert.deepEqual(ahead({ runs: [{ id: 'r', project: 'site', status: 'queued' }] }), [], 'its queue is not empty');
  assert.deepEqual(ahead({ config: { ...config, autopilot: { enabled: false } } }), []);
  const { away: _, ...before } = readState();
  saveState({ ...before, autopilot: { woken: { site: '7|' }, log: [], wakes: [] } });
  assert.deepEqual(ahead(), [], 'the manager was woken for it already');
  // The daily report: only with something to tell.
  assert.equal(reportAhead({ config, at }), null);
  saveState({ ...before, autopilot: { log: [{ at: new Date(clockAt(1)).toISOString() }], wakes: [], report_since: new Date(clockAt(0)).toISOString() } });
  assert.equal(reportAhead({ config, at }), clockAt(8));
  saveState({ ...readState(), away: { since: at.toISOString() } });
  assert.equal(reportAhead({ config, at }), null, 'in away mode it waits for the owner');
  saveState({ ...before, autopilot: undefined });
});

// ---------- Windows ----------

const reading = ({ caps = '0 1 0', exec = '0 0', line = '1 128', signin = '1', wake = ['0x00000001', '0x00000001'], unattended = ['0x00000000', '0x00000000'] } = {}) => [
  '4242 1800000', `caps ${caps}`, `exec ${exec}`, `power ${line}`, `signin ${signin}`,
  'rtcwake:',
  'GUID do esquema de energia: 381b4222-f694-41f0-9685-ff5bb260df2e  (Equilibrado)',
  '    Possível Índice de Configuração: 002', '    Configuração mínima possível: 0x00000000',
  `    Índice de Configuração de Energia CA Atual: ${wake[0]}`, `    Índice de Configuração de Energia CC Atual: ${wake[1]}`, '',
  'unattended:', '    Configuração máxima possível: 0xffffffff', '    Unidades: Segundos',
  `    Índice de Configuração de Energia CA Atual: ${unattended[0]}`, `    Índice de Configuração de Energia CC Atual: ${unattended[1]}`, '',
].join('\r\n');

test("energy saving: Windows' readings, in another language", () => {
  assert.deepEqual(win.parseReading(reading()), { idleMs: 1800000, sleep: true, awake: false, battery: false, hasBattery: false, wakeTimers: 1, unattendedSleep: 0, autoSignIn: true });
  const of = options => win.parseReading(reading(options));
  assert.equal(of({ caps: '0 0 1' }).sleep, true, 'modern standby');
  assert.equal(of({ caps: '0 0 0' }).sleep, false);
  assert.equal(of({ caps: '5 0 0' }).sleep, null, 'a failed call is no answer');
  assert.deepEqual([of({ exec: '0 1' }).awake, of({ exec: '0 2' }).awake, of({ exec: '5 0' }).awake], [true, true, null]);
  assert.deepEqual([of({ line: '0 2' }).battery, of({ line: '1 2' }).battery, of({ line: '255 2' }).battery, of({ line: '255 128' }).battery], [true, false, null, false]);
  assert.equal(of({ wake: ['0x00000002', '0x00000001'] }).wakeTimers, 2);
  assert.equal(of({ wake: ['0x00000001', '0x00000000'] }).wakeTimers, 1, 'no battery: only the plugged in value');
  assert.equal(of({ wake: ['0x00000001', '0x00000000'], line: '1 2' }).wakeTimers, 0, 'a laptop: the worse of the two');
  assert.equal(of({ unattended: ['0x00000000', '0x00000078'], line: '1 2' }).unattendedSleep, 120);
  assert.equal(of({ signin: '' }).autoSignIn, false);
  const nothing = win.parseReading('');
  assert.deepEqual([nothing.idleMs, nothing.sleep, nothing.awake, nothing.battery, nothing.wakeTimers, nothing.unattendedSleep, nothing.autoSignIn], [null, null, null, null, null, null, false]);
  assert.ok(windowsProblems(nothing).length >= 3, 'what was not read never allows a nap');
  assert.equal(win.powercfgValues('0x00000001'), null);
});

test('energy saving: the alarm counts only as Windows kept it, and the sleep never hibernates', () => {
  const kept = at => `wake True\r\nenabled True\r\nnext ${at}\r\n`;
  assert.deepEqual(win.checkAlarm(kept(NIGHT), NIGHT), { ok: true, at: NIGHT, why: null });
  assert.equal(win.checkAlarm(kept(NIGHT + MIN), NIGHT).ok, true);
  for (const text of [kept(NIGHT + 10 * MIN), 'wake True\r\nenabled True\r\n', kept(NIGHT).replace('wake True', 'wake False'), kept(NIGHT).replace('enabled True', 'enabled False'), '', null]) assert.equal(win.checkAlarm(text, NIGHT).ok, false, text);
  const script = win.alarmScript(NIGHT, { root: "C:\\Ana's folder" });
  assert.match(script, /-WakeToRun -AllowStartIfOnBatteries .*-MultipleInstances IgnoreNew/);
  assert.match(script, /'Wake from energy saving'/);
  assert.ok(script.includes("'C:\\Ana''s folder'") && script.includes('start-hidden.vbs'), 'a quote in the folder');
  assert.ok(!script.includes('Wake for missions'));
  assert.match(win.SUSPEND_SCRIPT, /SetSuspendState\('Suspend', \$false, \$false\)/);
  assert.ok(!/rundll32|Hibernate/i.test(win.SUSPEND_SCRIPT));
});

// ---------- The nap, with a made-up Windows and clock ----------

/** A made-up computer: its clock, what it was asked, and what it answers. */
function computer({ config = { energy: { enabled: true } }, ...answers } = {}) {
  const pc = { at: NIGHT, calls: [], held: [], config, facts: { power: 'on', work: work(NIGHT + 3 * HOUR) }, win: { ...WIN } };
  const call = (name, ...rest) => {
    pc.calls.push([name, ...rest].join(':'));
    pc.held.push([name, power.held()]);
  };
  pc.hooks = {
    timer: false, config: () => pc.config, save: c => (pc.config = c), clock: () => pc.at, restartCheck: { log: [] },
    sleep: async ms => {
      pc.at += ms;
      pc.onTime?.(pc.at);
      await new Promise(setImmediate);
    },
    facts: async () => ({ ...pc.facts }),
    readWindows: async () => (call('read'), { ...pc.win }),
    watchInput: async ms => (call('input'), answers.input?.(ms, pc) ?? { used: false }),
    setAlarm: async at => (call('alarm', at), answers.alarm ? answers.alarm(at) : { ok: true, at }),
    clearAlarm: async () => call('clear'),
    suspend: async () => {
      call('suspend');
      if (answers.suspend) return answers.suspend(pc);
      pc.at = answers.wakes?.(pc) ?? pc.facts.work[0].at - 5 * MIN;
      return { ok: true };
    },
    resume: () => call('resume'),
    restart: answers.restart,
    ...answers.hooks,
  };
  saveState({ ...readState(), energy: undefined, power: undefined, power_log: [] });
  energy.startEnergy(pc.hooks);
  pc.at += 11 * MIN; // the quiet since the start
  pc.names = () => pc.calls.map(c => c.split(':')[0]);
  return pc;
}
const kept = () => readState().energy ?? {};
// The levels of the notifications from here on (only the latest 100 are kept: the last one here marks the place).
function notified() {
  recordNotification('a mark of the tests', String(Math.random()));
  const mark = readNotifications().at(-1).text;
  return () => {
    const list = readNotifications();
    return list.slice(list.findIndex(n => n.text === mark) + 1).map(n => n.level ?? null);
  };
}
/** Checks every 30 seconds for some minutes (the clock jumping more than that is a sleep). Returns the last decision. */
async function goOn(pc, minutes) {
  let d = null;
  for (let i = 0; i < minutes * 2 && d?.action !== 'nap'; i++) {
    pc.at += 30_000;
    pc.win.idleMs += 30_000;
    d = await energy.checkEnergy();
  }
  return d;
}
const free = pc => assert.ok(!power.held() && pc.calls.at(-1) === 'resume', `the hold was not released, or the work not resumed: ${pc.calls}`);

test('energy saving: a whole nap, with its verified alarm, told after it', async () => {
  const pc = computer();
  const told = notified();
  const d = await energy.checkEnergy();
  assert.equal(d.action, 'nap');
  assert.deepEqual(pc.names(), ['read', 'input', 'read', 'alarm', 'input', 'suspend', 'clear', 'resume']);
  assert.ok(pc.calls.includes(`alarm:${NIGHT + 3 * HOUR - 5 * MIN}`));
  assert.deepEqual(pc.held.filter(([n]) => n !== 'read').map(([n, h]) => `${n}:${h}`), ['input:true', 'alarm:true', 'input:true', 'suspend:true', 'clear:false', 'resume:false'], 'nothing new starts from the countdown to the wake');
  free(pc);
  const { last, sleeping, alarm } = kept();
  assert.ok(last.by === 'alarm' && !last.restarted && Date.parse(last.wokeAt) - Date.parse(last.sleptAt) > 2 * HOUR && !sleeping && !alarm, JSON.stringify(kept()));
  assert.ok(pc.at >= Date.parse(last.wokeAt) + energy.AWAKE_S * 1000, 'a minute for the network');
  assert.deepEqual(told(), ['urgent']);
  assert.ok(energy.energyInfo().last.wokeAt && !energy.energyInfo().holding && !energy.energyInfo().countdownUntil);
  assert.deepEqual(ids(await energy.checkEnergy()), ['quiet', 'soon'], 'the work is near now');
});

test('energy saving: someone waking it before the alarm', async () => {
  const pc = computer({ wakes: c => c.at + HOUR, restart: () => assert.fail('it restarted with someone there') });
  await energy.checkEnergy();
  assert.equal(kept().last.by, 'other');
  free(pc);
});

test('energy saving: without a verified alarm it never sleeps', async () => {
  for (const alarm of [() => ({ ok: false, why: 'the task has no next run time' }), () => { throw new Error('no'); }, () => null]) {
    const pc = computer({ alarm });
    await energy.checkEnergy();
    assert.ok(pc.names().includes('alarm') && !pc.names().includes('suspend') && pc.names().includes('clear'), pc.calls.join(' '));
    free(pc);
    assert.ok(kept().failedAt);
    assert.ok(ids(await energy.checkEnergy()).includes('failed'), 'not tried again for a while');
    assert.ok(!pc.names().includes('suspend'));
  }
});

test('energy saving: the countdown ends with the keyboard, new work, a cancel or the option off', async () => {
  const stopped = async (options, during) => {
    const pc = computer(options);
    if (during) pc.onTime = () => during(pc);
    await energy.checkEnergy();
    assert.ok(!pc.names().includes('suspend') && !pc.names().includes('alarm'), pc.calls.join(' '));
    free(pc);
    pc.onTime = null;
    return pc;
  };
  let touched = true;
  const used = await stopped({ input: () => ({ used: touched }) });
  assert.ok(!kept().canceledAt && !kept().failedAt);
  touched = false;
  used.win.idleMs = 0;
  assert.equal((await goOn(used, 12)).action, 'nap', 'ten quiet minutes later it naps');
  await stopped({}, pc => (pc.facts.startable = 1));
  await stopped({}, pc => (pc.facts.messages = 1));
  await stopped({}, pc => (pc.facts.turns = true));
  await stopped({}, pc => (pc.facts.power = 'stopping'));
  await stopped({}, pc => energy.noteRemote(pc.at));
  await stopped({}, pc => (pc.config = { energy: { enabled: false } }));
  await stopped({ input: () => { throw new Error('no answer'); } });
  assert.ok(kept().failedAt, 'when Windows does not say, it does not sleep');
  let asked = false;
  const canceled = await stopped({}, () => {
    if (asked) return;
    asked = true;
    assert.ok(energy.energyInfo().countdownUntil && energy.energyInfo().holding);
    energy.cancelEnergy('owner');
  });
  assert.ok(kept().canceledAt);
  canceled.facts.work = work(canceled.at + 5 * HOUR);
  assert.deepEqual(ids(await goOn(canceled, 55)), ['canceled']);
  assert.equal((await goOn(canceled, 6)).action, 'nap', 'an hour later it naps again');
  assert.throws(() => energy.cancelEnergy('owner'));
});

test('energy saving: a key at the last moment, or Windows changed meanwhile, stops it too', async () => {
  let looks = 0;
  const pc = computer({ input: () => ({ used: ++looks === 2 }) });
  await energy.checkEnergy();
  assert.ok(pc.names().includes('alarm') && pc.names().includes('clear') && !pc.names().includes('suspend'));
  free(pc);
  const other = computer();
  other.onTime = () => (other.win.awake = true);
  await energy.checkEnergy();
  assert.ok(!other.names().includes('alarm'));
  free(other);
  const reads = () => other.names().filter(n => n === 'read').length;
  for (let i = 0; i < 22; i++) {
    other.at += 30_000;
    await energy.checkEnergy();
  }
  const before = reads();
  other.at += 30_000;
  assert.deepEqual(ids(await energy.checkEnergy()), ['awake']);
  assert.equal(reads(), before, 'Windows is not read on every check while it says wait');
  for (let i = 0; i < 12; i++) {
    other.at += 30_000;
    await energy.checkEnergy();
  }
  assert.ok(reads() > before && reads() <= before + 2, `read ${reads() - before} times in 6 minutes`);
});

test('energy saving: a sleep that fails releases the hold, says so and waits', async () => {
  for (const suspend of [() => ({ ok: false, why: 'Windows refused to sleep' }), () => ({ ok: true }), () => { throw new Error('no'); }, () => new Promise(() => {})]) {
    const pc = computer({ suspend });
    const told = notified();
    await energy.checkEnergy();
    free(pc);
    assert.ok(kept().failedAt && !kept().sleeping && !kept().alarm && !kept().last, JSON.stringify(kept()));
    assert.deepEqual(told(), ['urgent', null], 'the owner was not told');
    assert.ok(pc.at - NIGHT < 20 * MIN);
  }
});

test('energy saving: three naps in a row cut short or failed make it wait, and someone back does not', async () => {
  // asleep for "minutes", then something wakes it; idle: whether no one is at the computer
  const tries = async ({ minutes, idle, suspend }) => {
    const pc = computer({ suspend, wakes: c => {
      c.win.idleMs = idle ? 5 * HOUR : 1000;
      return c.at + minutes * MIN;
    } });
    pc.facts.work = work(NIGHT + 40 * HOUR);
    for (let i = 0; i < 3; i++) {
      Object.assign(pc.win, { idleMs: 5 * HOUR });
      pc.at += i ? 31 * MIN : 0;
      await goOn(pc, 45);
    }
    return pc;
  };
  const cut = await tries({ minutes: 2, idle: true });
  assert.equal(cut.names().filter(n => n === 'suspend').length, 3);
  assert.equal(kept().cut, 0);
  const until = Date.parse(kept().cutUntil);
  assert.ok(until > cut.at + 11 * HOUR && until <= cut.at + 12 * HOUR, kept().cutUntil);
  cut.win.idleMs = 5 * HOUR;
  assert.ok(ids(await goOn(cut, 30)).includes('cut'), 'it tried a fourth time');
  assert.ok(kept().told.nap && !kept().told.failed);
  cut.at = until;
  assert.equal((await goOn(cut, 15)).action, 'nap', 'and goes on afterwards');
  await tries({ suspend: () => ({ ok: false, why: 'no' }) });
  assert.ok(kept().cutUntil && kept().told.failed);
  for (const fine of [{ minutes: 2, idle: false }, { minutes: 45, idle: true }]) {
    await tries(fine);
    assert.ok(!kept().cutUntil && kept().cut === 0, JSON.stringify(fine));
  }
  energy.changeEnergy({ enabled: false }, { by: 'app' });
  saveState({ ...readState(), energy: { ...readState().energy, cut: 2, cutUntil: new Date(NIGHT + 60 * HOUR).toISOString() } });
  energy.changeEnergy({ enabled: true }, { by: 'app' });
  assert.deepEqual([kept().cut, kept().cutUntil], [0, null], 'turned on again, it starts afresh');
});

test('energy saving: the hold is released whatever breaks, and the check never throws', async () => {
  computer({ hooks: { facts: async () => { throw new Error('no facts'); } } });
  assert.equal(await energy.checkEnergy(), null);
  assert.ok(!power.held());
  let looks = 0;
  const pc = computer();
  const { facts: gather } = pc.hooks;
  pc.hooks.facts = async at => (++looks > 1 ? Promise.reject(new Error('broke in the countdown')) : gather(at));
  assert.equal(await energy.checkEnergy(), null);
  free(pc);
  const clear = computer({ hooks: { clearAlarm: async () => { throw new Error('no'); } } });
  await energy.checkEnergy();
  free(clear);
  assert.ok(kept().alarm, 'an alarm not removed is remembered');
});

test('energy saving: off removes the alarm, and every change is kept with who made it', async () => {
  const pc = computer();
  saveState({ ...readState(), energy: { alarm: new Date(NIGHT).toISOString() } });
  energy.changeEnergy({ enabled: false }, { by: 'app' });
  assert.equal(pc.config.energy.enabled, false);
  await energy.checkEnergy();
  assert.deepEqual(pc.names(), ['clear']);
  assert.ok(!kept().alarm);
  energy.changeEnergy({ enabled: true, hours: '23:00-07:00', restart: false }, { by: 'cli' });
  energy.changeEnergy({ enabled: true }, { by: 'nobody' }); // nothing changed, nothing kept
  energy.changeEnergy({ hours: 'off' }, { by: 'app' });
  assert.deepEqual(kept().changes.map(c => [c.by, Object.keys(c.changes).join()]), [['app', 'enabled'], ['cli', 'enabled,restart,hours'], ['app', 'hours']]);
  assert.deepEqual(pc.config.energy, { enabled: true, hours: '', restart: false });
  for (const wrong of [{ hours: 'at night' }, { hours: '25:00-07:00' }, { enabled: 'yes' }, { restart: 'maybe' }]) assert.throws(() => energy.changeEnergy(wrong), undefined, JSON.stringify(wrong));
});

test("energy saving: the manager turns it off freely, and on only with the owner's words", () => {
  const pc = computer({ config: { energy: { enabled: false } } });
  const conversation = [{ who: 'you', text: 'Please turn energy saving on tonight, from 23:00', at: new Date().toISOString() }, { who: 'manager', text: 'I will turn energy saving on', at: new Date().toISOString() }];
  const change = body => energy.changeByManager(body, { conversation });
  for (const body of [{ enabled: true }, { enabled: true, ownerSaid: 'something never said' }, { enabled: true, ownerSaid: 'I will turn energy saving on' }, { restart: true }, { hours: '23:00-07:00' }, { enabled: false, restart: false }]) {
    assert.throws(() => change(body), undefined, JSON.stringify(body));
  }
  assert.equal(pc.config.energy.enabled, false);
  change({ enabled: true, ownerSaid: 'turn energy saving on tonight' });
  assert.equal(pc.config.energy.enabled, true);
  change({ enabled: false });
  assert.equal(pc.config.energy.enabled, false);
  assert.deepEqual(kept().changes.map(c => c.by), ['manager', 'manager']);
});

test('energy saving: the preview reads everything afresh and changes nothing; the state never reads', async () => {
  const pc = computer({ config: { energy: { enabled: false } } });
  const preview = changes => energy.energyPreview({ facts: pc.hooks.facts, readWindows: pc.hooks.readWindows, changes });
  pc.facts.running = 1;
  pc.win = { ...WIN, wakeTimers: 2, autoSignIn: false };
  const p = await preview({});
  assert.deepEqual(p.now.blockers.map(b => b.id), ['off', 'run', 'wake_timers'], 'every reason at once');
  assert.deepEqual([p.enabled, p.problems.map(x => x.id), p.restart.possible, !!p.restart.why], [false, ['wake_timers'], false, true]);
  pc.facts.running = 0;
  pc.win = { ...WIN };
  const on = await preview({ enabled: true, hours: '01:00-06:00' });
  assert.deepEqual([on.now.action, on.hours, on.now.next.what, on.now.willRestart], ['nap', '01:00-06:00', "Sam's mission", true]);
  assert.equal(pc.config.energy.enabled, false, 'a preview changed the settings');
  await assert.rejects(preview({ hours: 'wrong' }));
  const reads = pc.calls.length;
  const state = energy.energyInfo();
  assert.equal(pc.calls.length, reads);
  assert.deepEqual(Object.keys(state).slice(0, 7), ['enabled', 'hours', 'restart', 'problems', 'now', 'countdownUntil', 'holding']);
  assert.deepEqual(state.now.blockers.map(b => b.id), ['off']);
  assert.equal(energy.energyLine(), null, 'no line for the manager while it is off');
  pc.config = { energy: { enabled: true } };
  assert.match(energy.energyLine(), /Energy saving .*on/);
});

// ---------- After a nap, nothing looks like a crash ----------

test('energy saving: a jump of the clock is no crash, no time worked and no stuck queue', () => {
  // A computer asleep keeps when it started: its beat is old when it wakes, and no start of Chiefmate follows.
  const boot = NIGHT - 48 * HOUR;
  assert.equal(power.cutOff({ power: null, last: new Date(NIGHT).toISOString(), boot }), false);
  // A step's clock: a gap of hours counts a minute at most.
  assert.deepEqual([workedSince(NIGHT, NIGHT + 5000), workedSince(NIGHT, NIGHT + 3 * HOUR), workedSince(NIGHT, NIGHT - 1)], [5000, MIN, 0]);
  // A mission due while asleep is late, as after being off.
  assert.ok(isLate(new Date(NIGHT), NIGHT + HOUR) && !isLate(new Date(NIGHT), NIGHT + 3 * MIN));
  // The watchdog: a problem seen just before the sleep is not "lasting" when it wakes; nor is the queue held around a nap.
  const woke = NIGHT + 3 * HOUR;
  const run = { id: 'r1', title: 'A task', project: 'site', status: 'queued' };
  const state = more => ({ running: [], queue: [run], parallel: { max: 2 }, power: { mode: 'on' }, energy: { holding: false, last: { wokeAt: new Date(woke).toISOString() }, ...more } });
  const seen = { queue_stuck: new Date(NIGHT - MIN).toISOString() };
  const level = (s, at = woke + MIN) => findProblems({ health: {}, state: s, memory: { free: 8e9, total: 16e9 }, seen, at }).find(p => p.id === 'queue_stuck')?.level;
  assert.equal(level(state()), 'pending');
  assert.equal(level(state(), woke + 20 * MIN), 'stuck');
  assert.equal(level(state({ holding: true })), undefined);
  assert.equal(level(state({ last: null })), 'stuck');
});

test('energy saving: a restart Windows did not make, or that waited for the password, turns itself off once', () => {
  const back = (outcome, at) => ({ action: 'reboot', outcome, by: 'energy', at: new Date(at).toISOString() });
  const check = (log, minutes) => energy.checkRestart({ log, boot: NIGHT - minutes * MIN, at: NIGHT });
  let pc = computer();
  assert.equal(check([], 60), null);
  assert.equal(check([{ ...back('back', NIGHT), by: 'owner' }], 60), null, "the owner's own restart is not looked at");
  assert.equal(check([back('back', NIGHT)], 2), null);
  assert.equal(pc.config.energy.restart, undefined);
  assert.ok(check([back('back', NIGHT + 1)], 16));
  assert.equal(pc.config.energy.restart, false);
  assert.equal(kept().changes.at(-1).by, 'chiefmate');
  pc.config = { energy: { enabled: true } };
  assert.equal(check([back('back', NIGHT + 1)], 16), null, 'told once');
  pc = computer();
  assert.ok(check([back('not-restarted', NIGHT)], 2));
  assert.deepEqual([pc.config.energy.restart, pc.config.energy.enabled], [false, true], 'the naps go on');
});

// The last one: a stop that went to the end stays in this process, as Chiefmate would have ended.
test('energy saving: the restart after its alarm, canceled when someone uses the computer', async () => {
  const calls = [];
  const stops = more => ({ pollMs: 5, countdownMs: 60, anyPlatform: true, pauseRuns: () => [], crewBusy: () => false, sessionsBusy: () => false, crewWaiting: () => [], managerAnswering: () => false, resume: () => {}, updating: () => false, powerOff: async target => calls.push(target), finish: async () => calls.push('finish'), ...more });
  const nap = async ({ idleMs = 4 * HOUR, config, input, ...more } = {}) => {
    const pc = computer({ config, input: (...a) => input?.(...a), restart: reason => power.stopSystem('reboot', { by: 'energy', reason }) });
    const { power: _, ...rest } = readState();
    saveState(rest);
    power.startPower(stops(more));
    const { sleep, suspend } = pc.hooks;
    // the restart's own pace is the real clock's
    pc.hooks.sleep = async ms => (power.stopping() ? new Promise(r => setTimeout(r, 5)) : sleep(ms));
    pc.hooks.suspend = async () => {
      const r = await suspend();
      pc.win.idleMs = idleMs;
      return r;
    };
    energy.startEnergy(pc.hooks);
    pc.at += 11 * MIN;
    await energy.checkEnergy();
    return pc;
  };
  let pc = await nap({ idleMs: MIN });
  assert.ok(!kept().last.restarted && !power.stopping(), 'it restarted with the keyboard used since it woke');
  free(pc);
  pc = await nap({ config: { energy: { enabled: true, restart: false } } });
  assert.ok(!kept().last.restarted);
  pc = await nap({ sessionsBusy: () => true });
  assert.ok(!kept().last.restarted && !kept().restartNight, 'a restart refused by a live session counted');
  free(pc);
  // the keyboard, in the restart's warning
  pc = await nap({ input: () => (power.stopping() ? { used: true } : undefined) });
  assert.ok(!kept().last.restarted && kept().restartNight && !power.stopping() && !calls.length, JSON.stringify([kept(), calls]));
  assert.deepEqual(power.powerLog().map(e => [e.by, e.outcome]), [['energy', 'started'], ['energy', 'canceled']]);
  free(pc);
  // and the one that goes to the end
  pc = await nap();
  for (let i = 0; i < 200 && !calls.includes('finish'); i++) await new Promise(r => setTimeout(r, 10));
  assert.deepEqual(calls, ['reboot', 'finish']);
  assert.ok(kept().last.restarted && kept().restartNight === nightOf(Date.parse(kept().last.wokeAt)));
  assert.deepEqual(power.powerLog().map(e => [e.by, e.outcome]), [['energy', 'started'], ['energy', 'restarting']]);
  assert.equal(readState().power.by, 'energy');
  assert.ok(!pc.names().includes('resume'), 'work resumed in the middle of the restart');
  // back after it: a restart of its own, with no card and not the owner's
  power.startPower({ ...stops(), boot: Date.parse(readState().power.since) + 30_000, reopenWindows: () => [] });
  assert.deepEqual([power.powerLog().at(-1).by, power.powerLog().at(-1).outcome], ['energy', 'back']);
  const { power: _, power_log: __, energy: ___, ...rest } = readState();
  saveState(rest);
});
