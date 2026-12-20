// Tests of a project's standing and a mission's suspension (src/standing.mjs): hibernating, retiring and reactivating a
// project, suspending and resuming a mission, the migration of the manager's old marks, the schedule that skips what is
// off and never catches up once back (src/schedule.mjs), the focus that never wakes a project set aside
// (src/steer.mjs), and the alerts and counts that leave it out while its cards stay actionable (src/attention.mjs,
// src/decisions.mjs, src/pulse.mjs). Made-up projects only. Its own data folder: CHIEFMATE_DATA when given (run twice
// on the same one, they pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-standing-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager, no reading of GitHub
const temp = process.env.CHIEFMATE_DATA;
const standing = await import('../src/standing.mjs');
const { archivedLine, archivedProjects, changeStanding, markArchived, migrateHibernation, missionStanding, parseSince, resumeMission, standingLines, standingOf, suspendMission, REASON_MAX } = standing;
const { holdReason, steerView } = await import('../src/steer.mjs');
const { scheduleStep } = await import('../src/schedule.mjs');
const { attentionItems, attentionSummary, staleLine } = await import('../src/attention.mjs');
const decisions = await import('../src/decisions.mjs');
const { countedCard, projectPulse } = await import('../src/pulse.mjs');
const { redactConfig } = await import('../src/config.mjs');
const { restingProjects } = await import('../src/deliveries.mjs');
const { readState, saveRun, saveState } = await import('../src/store.mjs');
const { archiveConfig, archiveLegacy } = await import('./phone-keyboard/seed.mjs');

after(() => {
  if (own) removeTestFolder(temp);
});

// Every name is new on each run, so the same data folder can be used again.
let count = Number(String(Date.now()).slice(-8));
const next = () => ++count;
const hoursAgo = h => new Date(Date.now() - h * 3600_000).toISOString();
const EVERY_DAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Two made-up projects, each with a mission; the shop's also has one run only when asked. */
const base = () => ({
  owner: 'Ana',
  projects: {
    shop: { name: 'Shop', repository: 'ana/shop' },
    blog: { name: 'Blog', repository: 'ana/blog' },
  },
  missions: {
    'shop-report': { name: 'Weekly report', project: 'shop', schedule: { days: ['mon', 'thu'], time: '07:30' } },
    'shop-faq': { name: 'FAQ review', project: 'shop', schedule: { days: [], time: '09:00' } },
    'blog-post': { name: 'Post of the week', project: 'blog', schedule: { days: ['fri'], time: '18:00' } },
  },
});
const steerOf = (config, more = {}) => ({ mode: 'free', only: [], paused: [], archived: archivedProjects(config), ...more });

test('hibernating a project suspends its missions, keeps their schedules and is idempotent', () => {
  const config = base();
  const at = new Date('2026-12-05T10:00:00Z');
  const r = changeStanding(config, 'shop', 'hibernated', { reason: '  Paused   until the new year. ', by: 'manager', at });
  assert.equal(r.changed, true);
  assert.equal(config.projects.shop.standing, undefined, 'pure: the config given is untouched');
  assert.deepEqual(r.after, { state: 'hibernated', since: at.toISOString(), reason: 'Paused until the new year.', by: 'manager' });
  assert.deepEqual(r.missions, { suspended: ['shop-report', 'shop-faq'], resumed: [], already: [], own: [] });
  const report = r.config.missions['shop-report'];
  assert.deepEqual(report.schedule, { days: ['mon', 'thu'], time: '07:30' }, 'the schedule stays as it was');
  assert.equal(report.suspended.cause, 'project');
  assert.equal(missionStanding(r.config, 'shop-report'), 'hibernated');
  assert.equal(missionStanding(r.config, 'blog-post'), 'active', 'another project is untouched');
  // Again: nothing changes, the same object comes back.
  const again = changeStanding(r.config, 'shop', 'hibernated', { by: 'manager', at: new Date('2026-12-06T10:00:00Z') });
  assert.equal(again.changed, false);
  assert.equal(again.config, r.config);
  assert.deepEqual(again.missions.already, ['shop-report', 'shop-faq']);
  assert.match(standingLines('shop', again).join(' '), /nothing to change \(hibernated since/);
  // A date in the past (--since) dates the standing and the missions it suspends.
  const dated = changeStanding(config, 'shop', 'hibernated', { since: '2026-12-01T03:00:00.000Z', at });
  assert.equal(dated.after.since, '2026-12-01T03:00:00.000Z');
  assert.equal(dated.config.missions['shop-report'].suspended.at, '2026-12-01T03:00:00.000Z');
  assert.throws(() => changeStanding(config, 'nope', 'hibernated'), /Unknown project/);
  assert.throws(() => changeStanding(config, 'shop', 'sleeping'), /A project is/);
});

test('retiring, then reactivating: the missions come back on their original times, one suspended on its own stays off', () => {
  let config = suspendMission(base(), 'shop-faq', { reason: 'Not needed now.', at: new Date('2026-12-01T10:00:00Z') }).config;
  const retired = changeStanding(config, 'shop', 'retired', { at: new Date('2026-12-02T10:00:00Z') });
  assert.deepEqual([retired.after.state, retired.missions.suspended, retired.missions.own], ['retired', ['shop-report'], ['shop-faq']]);
  assert.equal(missionStanding(retired.config, 'shop-faq'), 'retired', 'the project\'s standing comes first');
  const back = changeStanding(retired.config, 'shop', 'active', { by: 'owner', at: new Date('2026-12-07T10:00:00Z') });
  assert.equal(back.changed, true);
  assert.deepEqual([back.after.state, back.after.since], ['active', '2026-12-07T10:00:00.000Z']);
  assert.deepEqual([back.missions.resumed, back.missions.own], [['shop-report'], ['shop-faq']]);
  const report = back.config.missions['shop-report'];
  assert.deepEqual(report.schedule, base().missions['shop-report'].schedule, 'back on its original time, no calculation');
  assert.equal(report.suspended, undefined);
  assert.deepEqual(report.resumed, { at: '2026-12-07T10:00:00.000Z', by: 'owner' });
  assert.deepEqual([missionStanding(back.config, 'shop-report'), missionStanding(back.config, 'shop-faq')], ['active', 'suspended']);
  assert.equal(changeStanding(back.config, 'shop', 'active').changed, false, 'reactivating again changes nothing');
  config = back.config;
  // A mission suspended on its own, then resumed: back exactly as it was.
  const off = suspendMission(config, 'blog-post', { reason: 'x'.repeat(REASON_MAX + 50) });
  assert.equal(off.config.missions['blog-post'].suspended.reason.length <= REASON_MAX, true, 'the reason is capped');
  assert.equal(suspendMission(off.config, 'blog-post').changed, false, 'suspending again changes nothing');
  const on = resumeMission(off.config, 'blog-post');
  assert.deepEqual([on.changed, on.standing, on.config.missions['blog-post'].schedule], [true, 'active', { days: ['fri'], time: '18:00' }]);
  assert.equal(resumeMission(on.config, 'blog-post').changed, false, 'resuming again changes nothing');
  assert.throws(() => suspendMission(config, 'nope'), /Unknown mission/);
});

test('the focus never wakes a project hibernated or retired', () => {
  const config = changeStanding(changeStanding(base(), 'shop', 'hibernated').config, 'blog', 'retired').config;
  const extra = { ...config, projects: { ...config.projects, docs: { name: 'Docs' } } };
  for (const more of [{}, { mode: 'paused-all' }, { mode: 'focus', only: ['shop', 'blog'] }, { paused: ['shop'] }]) {
    const s = steerOf(extra, more);
    assert.equal(holdReason('shop', s), 'hibernated', JSON.stringify(more));
    assert.equal(holdReason('blog', s), 'retired', JSON.stringify(more));
  }
  // An active project still follows the focus.
  assert.equal(holdReason('docs', steerOf(extra)), null);
  assert.equal(holdReason('docs', steerOf(extra, { mode: 'paused-all' })), 'all');
  assert.equal(holdReason('docs', steerOf(extra, { paused: ['docs'] })), 'paused');
  // Reactivated: free again.
  const back = changeStanding(config, 'shop', 'active').config;
  assert.equal(holdReason('shop', steerOf(back)), null);
});

test("the Focus panel leaves out a set-aside project's old pause; reactivated, it shows again", () => {
  const config = changeStanding(base(), 'shop', 'hibernated').config;
  const before = readState().steer;
  saveState({ ...readState(), steer: { mode: 'free', only: [], paused: ['shop', 'blog'], since: hoursAgo(2), by: 'owner', until: null, previous: null, changes: [] } });
  try {
    const view = steerView(config);
    assert.deepEqual(view.paused, ['blog']);
    assert.match(view.line, /Blog/);
    assert.doesNotMatch(view.line, /Shop/);
    assert.deepEqual(steerView(changeStanding(config, 'shop', 'active').config).paused, ['shop', 'blog']);
  } finally {
    saveState({ ...readState(), steer: before });
  }
});

test('the schedule skips a mission off, never catches up once it is back, and waits for the focus', () => {
  const at = new Date(2026, 11, 7, 12, 0); // noon; the mission runs every day at 09:00
  const today = new Date(2026, 11, 7, 9, 0).toISOString();
  const yesterday = new Date(2026, 11, 6, 9, 0).toISOString();
  const make = (more = {}) => {
    const c = base();
    c.missions.daily = { name: 'Daily', project: 'shop', schedule: { days: EVERY_DAY, time: '09:00' }, ...more };
    return c;
  };
  const step = (config, recorded, more = {}) => scheduleStep('daily', config.missions.daily, recorded, { config, steer: steerOf(config), at, ...more });
  // Active: its time came, it starts.
  assert.deepEqual(step(make(), yesterday), { record: today, start: new Date(today) });
  // First sight: counts from here.
  assert.deepEqual(step(make(), undefined), { record: today, start: null });
  // Suspended, or its project hibernated: the time passes over, nothing starts.
  const suspended = suspendMission(make(), 'daily').config;
  assert.deepEqual(step(suspended, yesterday), { record: today, start: null });
  const hibernated = changeStanding(make(), 'shop', 'hibernated').config;
  assert.deepEqual(step(hibernated, yesterday), { record: today, start: null });
  // Back after its time (resumed at 10:00): no late run for 09:00; it waits for tomorrow.
  const resumed = resumeMission(suspended, 'daily', { at: new Date(2026, 11, 7, 10, 0) }).config;
  assert.deepEqual(step(resumed, yesterday), { record: today, start: null });
  const reactivated = changeStanding(hibernated, 'shop', 'active', { at: new Date(2026, 11, 7, 10, 0) }).config;
  assert.deepEqual(step(reactivated, yesterday), { record: today, start: null });
  // Back before its time (resumed at 08:00): it runs at 09:00 as usual.
  const early = resumeMission(suspended, 'daily', { at: new Date(2026, 11, 7, 8, 0) }).config;
  assert.deepEqual(step(early, yesterday), { record: today, start: new Date(today) });
  // Held by the owner's focus, or on standby: it waits (nothing recorded) and runs once after.
  const config = make();
  assert.deepEqual(step(config, yesterday, { steer: steerOf(config, { paused: ['shop'] }) }), { record: null, start: null });
  assert.deepEqual(step(config, yesterday, { standby: true }), { record: null, start: null });
  // Already recorded: nothing.
  assert.deepEqual(step(config, today), { record: null, start: null });
});

test('the migration of the old marks: idempotent, and a mission run only when asked is untouched', () => {
  const legacy = {
    owner: 'Ana',
    projects: { shop: { name: 'Shop' }, blog: { name: 'Blog' } },
    missions: {
      'shop-report': { name: 'Weekly report (hibernado)', project: 'shop', schedule: { days: [], time: '07:30' }, schedule_hibernado: { days: ['mon'], time: '07:30' } },
      'shop-faq': { name: 'FAQ review', project: 'shop', schedule: { days: [], time: '09:00' } },
      'blog-post': { name: 'Post of the week', project: 'blog', schedule: { days: [], time: '18:00' }, schedule_desligado: { days: ['fri'], time: '18:00' } },
      'blog-news': { name: 'News', project: 'blog', schedule: { days: ['tue'], time: '08:00' }, schedule_hibernado: { days: ['wed'], time: '08:00' } },
    },
  };
  const at = new Date('2026-12-07T10:00:00Z');
  const r = migrateHibernation(legacy, { by: 'manager', at });
  assert.equal(r.changed, true);
  assert.equal(legacy.missions['shop-report'].schedule_hibernado.days[0], 'mon', 'pure: the config given is untouched');
  const report = r.config.missions['shop-report'];
  assert.deepEqual([report.name, report.schedule, report.schedule_hibernado], ['Weekly report', { days: ['mon'], time: '07:30' }, undefined]);
  assert.deepEqual(report.suspended, { at: at.toISOString(), by: 'manager', reason: null, cause: 'mission', from: 'schedule_hibernado' });
  const post = r.config.missions['blog-post'];
  assert.deepEqual([post.name, post.schedule, post.schedule_desligado, post.suspended.from], ['Post of the week', { days: ['fri'], time: '18:00' }, undefined, 'schedule_desligado']);
  assert.deepEqual(r.config.missions['shop-faq'], legacy.missions['shop-faq'], 'no days and no key: run only when asked, never suspended');
  assert.deepEqual(r.config.missions['blog-news'], legacy.missions['blog-news'], 'days again: kept as it is');
  assert.deepEqual(r.skipped.map(s => s.id), ['blog-news']);
  assert.deepEqual(r.missions.map(m => [m.id, m.from, m.renamed, m.cause]), [['shop-report', 'schedule_hibernado', true, 'mission'], ['blog-post', 'schedule_desligado', false, 'mission']]);
  // Twice: the same.
  const again = migrateHibernation(r.config, { by: 'manager', at: new Date('2026-12-08T10:00:00Z') });
  assert.equal(again.changed, false);
  assert.equal(again.config, r.config);
  // Hibernating the project after the migration adopts its migrated mission: it comes back with the project.
  const hib = changeStanding(r.config, 'shop', 'hibernated', { at });
  assert.deepEqual([hib.missions.already, hib.missions.suspended, hib.config.missions['shop-report'].suspended.cause], [['shop-report'], ['shop-faq'], 'project']);
  const back = changeStanding(hib.config, 'shop', 'active', { at });
  assert.deepEqual(back.missions.resumed, ['shop-report', 'shop-faq'], 'both come back with the project');
  assert.deepEqual(back.config.missions['shop-faq'].schedule, { days: [], time: '09:00' }, 'still run only when asked');
  // In the other order (the project hibernated first), the same result.
  const first = migrateHibernation(changeStanding(legacy, 'shop', 'hibernated', { at }).config, { at });
  assert.equal(first.config.missions['shop-report'].suspended.cause, 'project');
});

test('the archive scene of the phone check: built from the old settings with the migration applied', () => {
  const legacy = archiveLegacy();
  assert.ok(legacy.missions['jornal-pauta'].schedule_hibernado, 'the old way, as it was');
  const c = archiveConfig();
  assert.deepEqual(archivedProjects(c), { jornal: 'hibernated', feira: 'retired' });
  const pauta = c.missions['jornal-pauta'];
  assert.deepEqual([pauta.name, pauta.schedule, pauta.suspended.cause, pauta.suspended.from], ['Pauta da semana', { days: ['mon'], time: '07:30' }, 'project', 'schedule_hibernado']);
  assert.deepEqual([missionStanding(c, 'lab-relatorio'), c.missions['lab-relatorio'].suspended.cause], ['suspended', 'mission']);
  assert.deepEqual(c.missions['docs-faq'], legacy.missions['docs-faq'], 'run only when asked: untouched');
  assert.equal(missionStanding(c, 'site-noticias'), 'active');
  assert.equal(migrateHibernation(c).changed, false, 'migrating again changes nothing');
  // Deliveries: only the projects set aside rest; the help center, with a mission run only when asked, does not.
  assert.deepEqual([...restingProjects(c)].sort(), ['feira', 'jornal']);
  // The manager's line: the projects set aside and the mission suspended in an active project, never their items.
  const line = archivedLine(c);
  assert.match(line, /jornal hibernated since .+, feira retired since/);
  assert.match(line, /missions suspended in active projects: lab-relatorio/);
  assert.equal(archivedLine(base()), '');
});

test('a project set aside: no stalled alert, no reminder, no count; its card keeps Approve and carries its standing', () => {
  const n = next();
  const run = { id: `standing-${n}`, project: 'shop', title: `Fix ${n}`, status: 'done', created: hoursAgo(30), ended: hoursAgo(30), pullRequest: `https://example.com/ana/shop/pull/${n}`, checks: [{ ok: true }], steps: [], level: 2 };
  saveRun(run);
  const runs = [run];
  const notices = config => attentionItems({ config, runs, items: [], questions: [], backups: [], logins: [], identities: [], switches: [], twins: [] }).filter(i => i.run === run.id);
  const active = base();
  const hibernated = changeStanding(active, 'shop', 'hibernated').config;
  // Active: the delivery's notice reminds, and its stalled alert is there.
  const before = notices(active);
  assert.ok(before.some(i => i.kind === 'stale'), 'active: the stalled alert');
  assert.ok(before.find(i => i.id === `pr:${run.id}`).remind, 'active: it reminds');
  assert.ok(Object.values(attentionSummary(before).counts).some(Boolean));
  assert.match(staleLine(runs, 'Ana', active), new RegExp(run.id));
  // Hibernated: the alert goes, the notice stays marked, with no reminder, and counts for nothing.
  const after_ = notices(hibernated);
  assert.equal(after_.some(i => i.kind === 'stale'), false);
  const pr = after_.find(i => i.id === `pr:${run.id}`);
  assert.deepEqual([pr.standing, pr.remind], ['hibernated', undefined]);
  assert.deepEqual(attentionSummary(after_), { counts: Object.fromEntries(Object.keys(attentionSummary(before).counts).map(l => [l, 0])), top: null });
  assert.equal(staleLine(runs, 'Ana', hibernated), '');
  // Its card: still Approve and Discard, marked, never counted.
  const card = decisions.decisionCards({ config: hibernated, attention: after_, items: [], questions: [], prs: [], pushes: [], cleanups: [], runs }).find(c => c.run === run.id);
  assert.ok(card, 'the card stays, for the archive view');
  assert.equal(card.standing, 'hibernated');
  assert.equal(card.approve, true, 'still actionable');
  assert.equal(countedCard(card), false);
  const activeCard = decisions.decisionCards({ config: active, attention: before, items: [], questions: [], prs: [], pushes: [], cleanups: [], runs }).find(c => c.run === run.id);
  assert.deepEqual([activeCard.standing, countedCard(activeCard)], [undefined, true]);
  // The pulse: the project rests, nothing of it counts (cards, calls nor board items).
  const call = { run: run.id, id: 'q1', project: 'shop', title: 'A question', at: hoursAgo(1) };
  const projects = [{ id: 'shop', name: 'Shop', standing: standingOf(hibernated, 'shop') }];
  const pulse = projectPulse({
    projects, decisions: [card], needs: markArchived([call], hibernated),
    planning: { items: [{ id: 1, project: 'shop', status: 'waiting_owner', title: 'Board item' }] },
    steer: { projects: [{ id: 'shop', hold: 'hibernated' }] },
  });
  const p = pulse.projects[0];
  assert.deepEqual([pulse.total, p.needs.count, p.needs.quiet, p.standing, p.group, p.hold], [0, 0, 0, 'hibernated', 'rest', 'hibernated']);
  const awake = projectPulse({ projects: [{ id: 'shop', name: 'Shop', standing: standingOf(active, 'shop') }], decisions: [activeCard], needs: [call] });
  assert.deepEqual([awake.projects[0].standing, awake.total > 0], [null, true]);
});

test('the reason is free text: the redacted copy of the settings drops it', () => {
  const config = changeStanding(base(), 'shop', 'hibernated', { reason: 'A private reason.' }).config;
  const redacted = JSON.stringify(redactConfig(config));
  assert.doesNotMatch(redacted, /A private reason/);
  assert.match(redacted, /hibernated/, 'the state itself stays');
});

test('--since reads a past date, day first or ISO, and refuses one ahead', () => {
  const at = new Date(2026, 11, 7, 12, 0);
  assert.equal(parseSince('2026-12-05', at), new Date(2026, 11, 5).toISOString());
  assert.equal(parseSince('05/12/2026', at), new Date(2026, 11, 5).toISOString());
  assert.equal(parseSince('2026-12-05T08:00:00.000Z', at), '2026-12-05T08:00:00.000Z');
  assert.throws(() => parseSince('2026-12-25', at), /in the past/);
  assert.throws(() => parseSince('yesterday', at), /takes a date/);
  assert.throws(() => parseSince('', at), /takes a date/);
});
