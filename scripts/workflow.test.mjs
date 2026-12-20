import assert from 'node:assert/strict';
import { test } from 'node:test';
import { accountReading, agenda, boardSignal, dependencies, needsTotal, noticeWindow, pullRequestLabel, queueOverview, resultLine, runFacts, resultOf, searchWords, windowReading } from '../ui/workflow.js';

test('search matches a reference or words across fields, without accents or case', () => {
  const item = ['EX-203', 'Revisão do catálogo', 'Edição', null];
  for (const term of ['EX-203', 'ex-203', ' edicao   revisao ', 'catalogo EX-20', '']) {
    assert.ok(searchWords(term)(item), term);
  }
  assert.equal(searchWords('catalogo EX-12')(item), false);
});

test('one count for the menu, the project list and the page includes the quiet items once', () => {
  assert.equal(needsTotal({ items: [1, 2, 3, 4, 5], count: 2, quiet: 3 }), 5);
  assert.equal(needsTotal({ count: 2, quiet: 3 }), 5);
  assert.equal(needsTotal({ count: 0, quiet: 1 }), 1);
  assert.equal(needsTotal(), 0);
});

test('the agenda starts with the earliest local time, keeps days apart and respects suspension', () => {
  const at = (day, hour) => new Date(2026, 0, day, hour).toISOString();
  const late = { next: at(1, 23) }, early = { next: at(1, 8) }, next = { next: at(2, 0) };
  const off = { next: at(1, 1), suspended: { reason: 'Maintenance' } };
  const paused = { standing: 'suspended' }, manual = { next: null };
  const input = Object.freeze([off, manual, next, late, paused, early]);
  assert.deepEqual(agenda(input), {
    scheduled: [early, late, next], days: [[early, late], [next]], manual: [manual], suspended: [off, paused],
  });
  assert.deepEqual(agenda([paused]).scheduled, []);
});

test('an expired reading and an absent window are different from measured zero', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  assert.deepEqual(windowReading({ used: 0.95, resets: new Date(now).toISOString() }, now), { past: true, used: null });
  assert.deepEqual(windowReading({ used: 1, expired: true }, now), { past: true, used: null });
  assert.deepEqual(windowReading(undefined, now), { past: false, used: null });
  assert.deepEqual(windowReading({ used: 0, resets: new Date(now + 1).toISOString() }, now), { past: false, used: 0 });
});

test('a previous reading can still describe the week after the short window renews', () => {
  const now = Date.parse('2026-01-02T12:00:00Z');
  const usage = {
    updated: '2026-01-01T22:00:00Z',
    five_hour: { used: 0.97, resets: '2026-01-02T03:00:00Z' },
    seven_day: { used: 0.92, resets: '2026-01-05T12:00:00Z' },
  };
  const a = { usage, week_holds: false, session: { pause: 0.85 } };
  const before = accountReading(a, now);
  assert.equal(before.older, true);
  assert.equal(before.renewed, true);
  assert.equal(before.status, 'high');
  assert.equal(before.five.used, null);
  assert.equal(before.week.used, 0.92);
  assert.equal(accountReading({ ...a, week_holds: true }, now).status, 'week');
  const later = accountReading({ ...a, week_holds: true }, Date.parse(usage.seven_day.resets));
  assert.equal(later.status, '');
  assert.equal(later.measured, false);
  const fresh = accountReading({ usage: { ...usage, updated: new Date(now).toISOString(), five_hour: { used: 0 } } }, now);
  assert.equal(fresh.older, false);
  assert.equal(fresh.missing, false);
  assert.equal(fresh.five.used, 0);
});

test('a missing timestamp, a measured zero and a plan without a short window stay distinct', () => {
  const now = Date.parse('2026-01-02T12:00:00Z');
  const usage = { seven_day: { used: 0 } };
  assert.equal(accountReading({ usage }, now).missing, true);
  const week = accountReading({ usage }, now, { weeklyOnly: true });
  assert.equal(week.missing, false);
  assert.equal(week.measured, true);
  assert.equal(week.updated, null);
  assert.equal(week.older, false);
  assert.equal(accountReading({ usage: { updated: 'invalid' } }, now).updated, null);
  assert.equal(accountReading({ usage: { updated: '2026-01-02T00:00:00Z' } }, now).older, false);
  assert.equal(accountReading({ usage: { updated: '2026-01-02T00:00:00Z' } }, now + 1).older, true);
  const plan = { usage: { five_hour: { used: 0.88 } }, session: { pause: 0.85 } };
  assert.equal(accountReading(plan, now).status, 'session');
  assert.equal(accountReading({ ...plan, login: { hold: {} } }, now).status, 'login');
  assert.equal(accountReading({ ...plan, standby: true }, now).status, 'standby');
  assert.equal(accountReading({ ...plan, session: { pause: null } }, now).status, '');
  assert.equal(accountReading({ ...plan, usage: { five_hour: { expired: true, used: 1 } } }, now).status, '');
});

test('a warning follows its measured window and never reuses the previous reset or a generic notice', () => {
  const resets = '2026-01-05T12:00:00Z';
  const now = Date.parse(resets) - 500;
  const notice = { kind: 'usage', id: `usage:seven_day:${resets}:0.9` };
  const a = { usage: { seven_day: { used: 0.92, resets }, five_hour: { used: 0.79 } }, week_pause: 0.98, session: { pause: 0.86 } };
  assert.deepEqual(noticeWindow(notice, a, now), { key: 'seven_day', resets, used: 0.92, pause: 0.98 });
  assert.equal(noticeWindow(notice, a, now + 500), null);
  assert.equal(noticeWindow({ ...notice, id: 'usage:seven_day:other:0.9' }, a, now), null);
  assert.equal(noticeWindow({ ...notice, id: 'usage:five_hour::0.7' }, a, now).pause, 0.86);
  assert.equal(noticeWindow({ ...notice, kind: 'reader' }, a, now), undefined);
  assert.equal(noticeWindow(notice, { ...a, credit: {} }, now), undefined);
});

test('only a current delivery or a reported wait establishes a dependency', () => {
  const card = { kind: 'merge', run: 'a', title: 'First delivery' };
  const cards = [{ kind: 'decision', run: 'a' }, card, { ...card, run: 'b', standing: 'retired' }];
  const link = { id: 'a', title: card.title, card };
  assert.deepEqual(dependencies(['settled', 'a', 'b'], cards), [link]);
  assert.deepEqual(dependencies([{ run: 'a', state: 'delivery' }, { run: 'c', state: 'failed', title: 'Fix' }], cards),
    [link, { id: 'c', state: 'failed', title: 'Fix' }]);
  assert.deepEqual(dependencies(null, cards), []);
});

test('Today counts tasks, keeps queue order and links every outstanding prerequisite once per task', () => {
  const cards = ['first', 'second', 'held', 'manager', 'external'].map(run => ({ kind: 'merge', run, title: run }));
  const queue = Object.freeze([
    { id: 'one', waitsAfter: ['first', 'second'], hold: 'paused' }, { id: 'two' },
    { id: 'three', waitsAfter: ['held', 'manager', 'external'] }, { id: 'four', hold: 'account' },
    { id: 'five', waitsAfter: [{ run: 'prior', state: 'failed' }] },
  ]);
  const read = items => queueOverview(items, cards, c => ['first', 'second'].includes(c.run), r => r.hold ?? '');
  const { counts, rows } = read(queue);
  assert.deepEqual(counts, { ready: 1, decision: 1, blocked: 3 });
  assert.deepEqual(rows.map(row => row.run), queue);
  assert.deepEqual(rows.map(row => row.kind), ['decision', 'ready', 'blocked', 'blocked', 'blocked']);
  assert.deepEqual(rows[0].waits.map(w => w.card.run), ['first', 'second']);
  assert.equal(rows[0].reason, 'paused');
  assert.equal(rows.at(-1).waits[0].state, 'failed');
  assert.deepEqual(read([]).counts, { ready: 0, decision: 0, blocked: 0 });
});

const result = (run, card) => resultOf({ id: 'a', status: 'done', ...run },
  card ? [{ kind: 'merge', run: 'a', ...card }] : [], c => c.approval === 1, text => text);

test('a finished run is neutral unless the state records its result', () => {
  for (const line of ['All four readers failed', 'Nothing new', 'Merged successfully']) {
    const run = { status: 'done', outcome: { done: ['', line] } };
    assert.deepEqual(result(run), ['Run ended', 'neutral']);
    assert.equal(resultLine(run), line);
  }
  assert.equal(resultLine({ status: 'done', outcome: { done: 'Short report' } }), 'Short report');
  assert.equal(resultLine({ status: 'done', outcome: { change: 'Updated' } }), 'Updated');
  assert.equal(resultLine({ status: 'done' }), '');
  assert.equal(result({ status: 'failed' }), null);
  assert.deepEqual(result({ pullRequest: 'example' }), ['Pull request recorded', 'info']);
  assert.deepEqual(result({ merged: true }), ['Merged', 'ok']);
  assert.deepEqual(result({ discarded: {} }), ['Discarded', 'neutral']);
});

test('the delivery indicates who still has to act', () => {
  assert.deepEqual(result({}, { approval: 1 }), ['With the manager', 'info']);
  assert.deepEqual(result({}, { approval: 2 }), ['Waiting for your decision', 'warn']);
  assert.deepEqual(result({}, { hold: {} }), ['On hold', 'warn']);
  assert.deepEqual(result({}, { thirdParty: true }), ['Waiting for a third-party review', 'info']);
  assert.deepEqual(result({}, { thirdParty: true, followUp: { state: 'unsent' } }), ['To send', 'warn']);
});

test('the result list distinguishes review, delivery and a decision on this exact run', () => {
  const run = { id: 'x', status: 'done', steps: [{ status: 'done' }], title: 'Approved successfully' };
  const facts = (r, cards = [], log = []) => runFacts(r, cards, log, c => c.approval === 1);
  assert.equal(facts(run).reviewed, false);
  assert.equal(facts(run).delivered, false);
  assert.equal(facts(run).merged, false);
  assert.equal(facts({ ...run, steps: [{ review: true, status: 'done' }] }).reviewed, true);
  assert.equal(facts({ ...run, steps: [{ status: 'failed' }] }).attention, true);
  assert.equal(facts(run, [{ kind: 'merge', run: 'x', approval: 1 }]).needs, false);
  assert.equal(facts(run, [{ kind: 'merge', run: 'x', approval: 2 }]).needs, true);
  const pr = 'https://github.com/example/a/pull/12';
  const log = [{ kind: 'merge', ref: pr, to: 'merged' }];
  assert.equal(facts({ ...run, pullRequest: pr }, [], log).merged, true);
  assert.equal(facts({ ...run, pullRequest: pr.replace('/a/', '/b/') }, [], log).merged, false);
  assert.equal(facts(run, [], [{ kind: 'merge', ref: 'x', to: 'merged' }]).merged, true);
  assert.equal(pullRequestLabel(pr), 'example/a #12');
  assert.equal(pullRequestLabel('PR #12'), null);
});

test('board flags are projections and keep manual or incomplete items untouched', () => {
  const item = Object.freeze({ id: 1, status: 'in_progress', run: 'r', run_status: 'done' });
  assert.equal(boardSignal(item, [], []), 'ended');
  assert.equal(boardSignal(item, [{ id: 'r' }], []), 'running');
  assert.equal(boardSignal(item, [], [{ id: 'r', waitsAfter: [{ run: 'a' }] }]), 'blocked');
  assert.equal(boardSignal({ status: 'queued' }, [], []), 'unlinked');
  assert.equal(boardSignal({ ...item, run_status: null }, [], []), 'unknown');
  assert.equal(boardSignal({ ...item, archived: true }, [], []), '');
  assert.equal(boardSignal({ ...item, status: 'waiting_owner' }, [], []), '');
});
