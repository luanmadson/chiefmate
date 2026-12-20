import assert from 'node:assert/strict';
import { test } from 'node:test';
import { panelReading, PanelReader } from '../ui/notices.js';

const state = { ai: {}, projects: [], now: '2026-01-02T03:04:05Z' };
const result = id => Response.json({ ...state, id }, { headers: { etag: id } });
const same = () => new Response(null, { status: 304 });

test('panel age measures confirmation, independent of how long a task takes', () => {
  assert.equal(panelReading(0, null, false, 400).mode, 'loading');
  assert.equal(panelReading(0, null, false, 10000).mode, 'delayed');
  assert.equal(panelReading(0, 5000, false, 14999).mode, 'live');
  assert.deepEqual(panelReading(0, 5000, false, 15000), { mode: 'delayed', seconds: 10 });
  assert.equal(panelReading(0, 5000, true, 5400).mode, 'offline');
  assert.equal(panelReading(0, 5000, false, 1000).seconds, 0);
});

test('an unchanged response confirms the last display, even after reconnection', async () => {
  const reader = new PanelReader();
  await assert.rejects(reader.read(same, null));
  const one = await reader.read(() => result('one'), null);
  reader.confirmed = 1;
  await assert.rejects(reader.read(() => Response.json({}), one));
  assert.equal(reader.confirmed, 1);
  assert.equal(reader.offline, true);
  assert.equal(await reader.read((url, opts) => {
    assert.equal(url, '/api/state');
    assert.equal(opts.headers['if-none-match'], 'one');
    return same();
  }, one), one);
  assert.ok(reader.confirmed > 1);
  assert.equal(reader.offline, false);
});

test('a late result, failure or old conditional response cannot rewind the display', async () => {
  const reader = new PanelReader();
  const first = await reader.read(() => result('first'), null);
  let finish, fail;
  const late = reader.read(() => new Promise(resolve => { finish = resolve; }), first);
  const lost = reader.read(() => new Promise((resolve, reject) => { fail = reject; }), first);
  const current = await reader.read(() => result('current'), first);
  finish(result('older'));
  fail(new Error('old'));
  assert.equal(await late, null);
  assert.equal(await lost, null);
  assert.equal(reader.tag, 'current');
  assert.equal(reader.offline, false);
  const next = reader.read(() => result('next'), current);
  const conditional = reader.read(() => new Promise(resolve => { finish = resolve; }), current);
  await next;
  finish(same());
  assert.equal(await conditional, null);
  assert.equal(reader.tag, 'next');
});
