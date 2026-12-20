// Tests of the runs' records as listed (src/store.mjs, listRuns): read again only when a file changed, each call with
// copies of its own. They keep their own data folder: CHIEFMATE_DATA when given, else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-store-'));
process.env.CHIEFMATE_TEST = '1';
const { listRuns, readRun, saveRun } = await import('../src/store.mjs');
const { RUNS } = await import('../src/util.mjs');

after(() => {
  if (own) removeTestFolder(process.env.CHIEFMATE_DATA);
});

const file = id => path.join(RUNS, `${id}.json`);
const write = (id, fields = {}) => writeFileSync(file(id), JSON.stringify({ id, kind: 'task', project: 'p', title: id, status: 'queued', created: '2026-12-07T10:00:00.000Z', steps: [], ...fields }));
const titleOf = id => listRuns().find(r => r.id === id)?.title;
const anHourAgo = () => new Date(Date.now() - 3600_000);

test('each listing gives runs of its own: what a caller changes in one reaches no other', () => {
  write('copies');
  const first = listRuns().find(r => r.id === 'copies');
  first.title = 'changed in memory';
  first.steps.push({ agent: 'x' });
  const second = listRuns().find(r => r.id === 'copies');
  assert.deepEqual([second.title, second.steps.length], ['copies', 0]);
});

test('a file rewritten in place, at once and with the same size, is read again', () => {
  write('racy', { title: 'aaaa' });
  assert.equal(titleOf('racy'), 'aaaa');
  write('racy', { title: 'bbbb' });
  assert.equal(titleOf('racy'), 'bbbb', 'a change within the same tick of the clock was missed');
});

test('a file long unchanged is kept; changed later, it is read again', () => {
  write('settled', { title: 'old' });
  utimesSync(file('settled'), anHourAgo(), anHourAgo());
  assert.equal(titleOf('settled'), 'old');
  assert.equal(titleOf('settled'), 'old');
  write('settled', { title: 'new one' });
  assert.equal(titleOf('settled'), 'new one');
});

test('a settled file whose date, size and identity did not change is not read again', () => {
  write('cached', { title: 'one1' });
  const when = anHourAgo();
  utimesSync(file('cached'), when, when);
  assert.equal(titleOf('cached'), 'one1');
  // rewritten in place with the same size and its old date put back: only a reading of the file would see it
  write('cached', { title: 'two2' });
  utimesSync(file('cached'), when, when);
  assert.equal(titleOf('cached'), 'one1', 'the file was read again: the list reads every run each time');
  assert.equal(readRun('cached').title, 'two2', 'readRun reads the file itself');
});

test('runs saved, added and removed show at once; a broken file is left out', () => {
  write('gone');
  write('kept');
  assert.ok(listRuns().some(r => r.id === 'gone'));
  unlinkSync(file('gone'));
  assert.ok(!listRuns().some(r => r.id === 'gone'), 'a removed run is still listed');
  saveRun({ ...readRun('kept'), title: 'saved' });
  assert.equal(titleOf('kept'), 'saved');
  writeFileSync(file('broken'), '{ not json');
  assert.ok(!listRuns().some(r => r.id === 'broken'));
  writeFileSync(file('broken'), JSON.stringify({ id: 'broken', title: 'fixed', created: '2026-12-07T09:00:00.000Z' }));
  assert.equal(titleOf('broken'), 'fixed');
});

test('the list keeps its order (newest first) and closes the requests of runs that ended, as before', () => {
  write('older', { created: '2026-12-01T10:00:00.000Z' });
  write('newer', { created: '2026-12-08T10:00:00.000Z', status: 'done', requests: [{ id: 1, status: 'open' }] });
  const ids = listRuns().map(r => r.id);
  assert.ok(ids.indexOf('newer') < ids.indexOf('older'));
  assert.equal(listRuns().find(r => r.id === 'newer').requests[0].status, 'closed');
});
