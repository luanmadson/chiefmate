import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { removeTestFolder } from './fixtures.mjs';

const root = mkdtempSync(path.join(os.tmpdir(), 'mission-reader-'));
after(() => removeTestFolder(root));
process.env.CHIEFMATE_DATA = root;
process.env.CHIEFMATE_TEST = '1';
process.env.CODEX_HOME = root;
process.env.FIXTURE_URL = 'https://example.invalid/demo/private-marker/latest.json';
const { activeReader, openReader, readerSettings } = await import('../src/missionreader.mjs');
const { codexStepArgs } = await import('../src/tools.mjs');

function fixture(options = {}, extra = {}) {
  const step = { agent: 'generalist', toolAsked: 'codex' };
  const run = { project: 'example', mission: 'example', kind: 'mission', started: new Date(), steps: [step] };
  const source = { tool: 'codex', agent: step.agent, codex_reader: { max_calls: 2, required: ['scan'], ...options } };
  const config = { missions: { example: { project: run.project, steps: [source] } } };
  const spec = readerSettings(config, run, step, 0);
  const grant = openReader({
    run, step, config, spec, index: 0, account: { id: 'one', codex: {}, configDir: root },
    model: 'test', effort: 'high', valid: () => true, hasRoom: () => true,
    launch() { throw new Error('Unexpected model call'); }, ...extra,
  });
  const key = JSON.parse(grant.env.MISSION_READER_HEADERS)['x-chiefmate-reader-turn'];
  return { step, run, config, spec, grant, key, call: activeReader(key).call };
}

test('only a matching explicit mission step can request the reader', () => {
  const { grant, run, config, step, spec } = fixture();
  grant.close();
  assert.equal(readerSettings(config, { ...run, kind: 'task' }, step, 0), null);
  assert.equal(readerSettings(config, run, { ...step }, 0), null);
  assert.equal(readerSettings(config, run, step, 0), spec);
  step.toolAsked = 'claude';
  assert.throws(() => readerSettings(config, run, step, 0));
  assert.throws(() => fixture({ max_calls: -1 }));
  assert.throws(() => fixture({ feed_env: 'PATH' }));
  assert.throws(() => fixture({}, { account: { codex: { standby: true } } }));
  assert.throws(() => fixture({ pdf: { prefix: '../', directories: [root] } }));
});

test('a reading has no shell, a bounded budget and an opaque conversation scoped to the account', async t => {
  const id = randomUUID(), calls = [];
  const launch = (tool, options) => {
    assert.equal(tool, 'codex');
    assert.equal(options.readOnly, true);
    assert.equal(options.model, 'test');
    assert.equal(options.effort, 'high');
    assert.equal(options.env.FIXTURE_URL, undefined);
    assert.ok(codexStepArgs(options).includes('features.shell_tool=false'));
    calls.push(options);
    return { promise: Promise.resolve({ ok: true, session: id, text: '{"a":1}' }) };
  };
  const a = fixture({ feed_env: 'FIXTURE_URL' }, { launch });
  t.after(a.grant.close);
  const read = { op: 'read', prompt: 'Example' };
  const r = await a.call({ ...read, thread: 'new' });
  assert.notEqual(r.thread, id);
  assert.deepEqual(r.value, { a: 1 });
  assert.equal(calls[0].ephemeral, false);
  const b = fixture({}, { launch, account: { id: 'two', codex: {} } });
  t.after(b.grant.close);
  await assert.rejects(b.call({ ...read, thread: r.thread }));
  await assert.rejects(a.call({ ...read, thread: id }));
  await a.call({ ...read, thread: r.thread });
  assert.equal(calls[1].session.id, id);
  await assert.rejects(a.call(read));
  assert.equal(calls.length, 2);
  a.grant.close();
  assert.equal(activeReader(a.key), null);
  await assert.rejects(a.call(read));
});

test('failed, malformed or interrupted readings do not count as success', async t => {
  const read = { op: 'read', prompt: 'Example' };
  const results = [{ ok: false }, { ok: true, text: 'no JSON' }];
  const a = fixture({}, { launch: () => ({ promise: Promise.resolve(results.shift()) }) });
  t.after(a.grant.close);
  await assert.rejects(a.call(read));
  await assert.rejects(a.call(read));
  assert.equal(a.step.readerDone, undefined);
  const b = fixture({}, { hasRoom: () => false });
  t.after(b.grant.close);
  await assert.rejects(b.call(read));
  assert.equal(b.step.readerCalls, undefined);
  let start;
  const started = new Promise(resolve => { start = resolve; });
  const c = fixture({}, { launch() {
    let cancel;
    const promise = new Promise(resolve => { cancel = () => resolve({ ok: true, text: '{}' }); });
    start();
    return { promise, cancel };
  } });
  const result = c.call(read);
  await started;
  await assert.rejects(c.call(read));
  c.grant.close();
  await assert.rejects(result);
});

test('feed stays on the configured origin and accepts only indexed and listed files', async t => {
  const paths = [];
  const a = fixture({ feed_env: 'FIXTURE_URL' }, { request(url, options) {
    assert.equal(options.redirect, 'error');
    assert.equal(url.origin, 'https://example.invalid');
    assert.ok(url.pathname.startsWith('/demo/private-marker/'));
    paths.push(url.pathname);
    if (url.pathname.endsWith('/latest.json')) return Response.json({ files: ['demo/docs/demo.txt', 'gone.txt', 'secret.txt'] });
    if (url.pathname.endsWith('/index.json')) return Response.json({ days: ['2026-01-01'] });
    if (url.pathname.endsWith('/gone.txt')) return new Response('', { status: 404 });
    if (url.pathname.endsWith('/secret.txt')) return new Response('private-marker');
    if (url.pathname.endsWith('.json')) return new Response('', { status: 403 });
    return new Response('Test');
  } });
  t.after(a.grant.close);
  const feed = file => a.call({ op: 'feed', file });
  const finish = () => a.call({ op: 'complete', name: 'scan' });
  await assert.rejects(finish());
  for (const file of ['https://example.invalid', 'a/../latest.json', '%2e%2e/latest.json', 'docs%2Fdemo.txt', 'docs/demo.txt', '2026-01-01.json']) await assert.rejects(feed(file));
  assert.equal(paths.length, 0);
  await feed('latest.json');
  await feed('index.json');
  assert.equal((await feed('docs/demo.txt')).text, 'Test');
  assert.equal((await feed('gone.txt')).status, 404);
  await assert.rejects(feed('secret.txt'));
  await assert.rejects(feed('2026-01-01.json'));
  assert.equal(paths.length, 6);
  await finish();
  assert.deepEqual(a.step.readerDone, ['scan']);
});

test('a dated PDF can complete missing copies and cannot replace a different file', async t => {
  const dirs = ['one', 'two'].map(d => path.join(root, d));
  for (const dir of dirs) mkdirSync(dir);
  const a = fixture({ pdf: { prefix: 'Sample-', directories: dirs } });
  t.after(a.grant.close);
  const done = { op: 'complete', name: 'scan' };
  await assert.rejects(a.call(done));
  await assert.rejects(a.call({ op: 'pdf', data: 'abcd' }));
  const bytes = Buffer.from('%PDF-1.7\nTest\n%%EOF\n');
  const body = { op: 'pdf', data: bytes.toString('base64') };
  await assert.rejects(a.call({ ...body, path: root }));
  const name = 'Sample-' + a.grant.env.MISSION_READER_DAY + '.pdf';
  writeFileSync(path.join(dirs[0], name), bytes);
  assert.deepEqual(await a.call(body), { name, copies: 2 });
  await a.call(body);
  await assert.rejects(a.call({ op: 'pdf', data: Buffer.from('%PDF-1.7\nX\n%%EOF').toString('base64') }));
  for (const dir of dirs) assert.deepEqual(readFileSync(path.join(dir, name)), bytes);
  await a.call(done);
  assert.deepEqual(a.step.readerDone, ['scan']);
});
