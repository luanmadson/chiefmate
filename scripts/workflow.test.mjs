import assert from 'node:assert/strict';
import { test } from 'node:test';
import { agenda, dependencies, needsTotal, queueOverview, resultLine, resultOf, searchWords, windowReading } from '../ui/workflow.js';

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
