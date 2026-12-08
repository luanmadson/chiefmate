// Tests of a run's wait for the AI service (src/runs.mjs, networkWaitNext): each try waits longer, the first cut is kept
// as its start, and after a day of it there is no more wait; only an error that passes by itself waits (passingApiError). They keep their own data folder: CHIEFMATE_DATA when given,
// else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-runs-'));
process.env.CHIEFMATE_TEST = '1';
const { NETWORK_DELAYS, NETWORK_MAX_MS, networkWaitNext, passingApiError } = await import('../src/runs.mjs');

after(() => {
  if (own) rmSync(process.env.CHIEFMATE_DATA, { recursive: true, force: true, maxRetries: 5 });
});

const at = Date.parse('2026-12-08T03:00:00Z');
const MIN = 60_000;

test('network wait: the first cut waits 2 minutes and counts from then', () => {
  assert.deepEqual(networkWaitNext(null, at), { tries: 1, since: '2026-12-08T03:00:00.000Z', until: '2026-12-08T03:02:00.000Z' });
  assert.deepEqual(networkWaitNext(undefined, at), networkWaitNext(null, at));
});

test('network wait: each try waits longer, up to 30 minutes, from the same start', () => {
  const since = new Date(at - 10 * MIN).toISOString();
  const waits = [1, 2, 3, 4, 5, 9].map(tries => {
    const next = networkWaitNext({ tries: tries - 1, since }, at);
    assert.equal(next.since, since, 'the start of the wait is kept');
    assert.equal(next.tries, tries);
    return (Date.parse(next.until) - at) / MIN;
  });
  assert.deepEqual(waits, [2, 5, 10, 15, 30, 30]);
  assert.deepEqual(NETWORK_DELAYS.map(d => d / MIN), [2, 5, 10, 15, 30]);
});

test('network wait: after a day of it, no more wait (the run stops for the owner)', () => {
  const day = since => networkWaitNext({ tries: 40, since: new Date(at - since).toISOString() }, at);
  assert.equal(day(NETWORK_MAX_MS), null);
  assert.equal(day(NETWORK_MAX_MS + MIN), null);
  assert.equal(day(NETWORK_MAX_MS - MIN)?.tries, 41);
  assert.equal(networkWaitNext({ tries: 1, since: 'not a date' }, at), null, 'a start that cannot be read waits no more');
});

test('network wait: only an error that passes by itself waits; a refused sign-in, credit or request stops the run', () => {
  for (const kind of ['connection_failed', 'network', 'api_error', 'server_error', 'overloaded', 'rate_limit']) assert.equal(passingApiError(kind, 'API Error: Connection error.'), true, kind);
  for (const kind of ['authentication_failed', 'billing_error', 'invalid_request', 'max_output_tokens', '']) assert.equal(passingApiError(kind), false, kind || 'no kind');
  assert.equal(passingApiError('api_error', 'Ended with an error. API Error: 400 {"type":"error","error":{"type":"invalid_request_error"}}'), false, 'a request the API refused');
  assert.equal(passingApiError('api_error', 'API Error: 429 Too Many Requests'), true, 'too many calls passes');
  assert.equal(passingApiError('api_error', 'API Error: 529 Overloaded'), true);
  assert.equal(passingApiError(null, 'API Error: Connection error.'), false, 'no API error');
});
