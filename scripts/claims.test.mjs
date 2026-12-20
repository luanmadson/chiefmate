// Two independent terminals and a real local server, with a disposable board.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { applyClaim, claimSession, idleClaim, sessionLabel } from '../src/claims.mjs';

const first = { CODEX_THREAD_ID: 'first-terminal-thread' };
const second = { CODEX_THREAD_ID: '', CODEX_SESSION_ID: '', CHIEFMATE_CONTROL_SESSION: 'second-terminal-launch' };
const identity = env => sessionLabel(claimSession(env));
const todo = id => ({ id, project: 'chiefmate', status: 'todo', priority: 'high', title: 'Maintenance ' + id });

test('a silent reservation stays exclusive, and a delayed command cannot affect a later holder', () => {
  const item = todo(1);
  const at = '2026-01-02T03:04:05.000Z';
  const take = { action: 'claim', number: 1, ...claimSession(first) };
  assert.throws(() => claimSession({}));
  assert.throws(() => applyClaim(item, { ...take, proof: identity(first) }));
  for (const patch of [{ archived: at }, { status: 'triaged' }, { project: 'other' }, { run: 'running' }]) {
    assert.throws(() => applyClaim({ ...item, ...patch }, take));
  }
  applyClaim(item, take, at);
  assert.equal(idleClaim(item.claim, Date.parse(at) + 1799999), false);
  assert.equal(idleClaim(item.claim, Date.parse(at) + 1800000), true);
  assert.throws(() => applyClaim(item, { ...take, ...claimSession(second) }));
  const progress = { ...take, action: 'progress' };
  assert.throws(() => applyClaim(item, { ...progress, worktree: '../wrong' }));
  assert.throws(() => applyClaim(item, { ...progress, stage: 'bogus' }));
  applyClaim(item, progress, at);
  assert.throws(() => applyClaim(item, { action: 'free', updated: at, number: 1 }));
  applyClaim(item, { action: 'free', updated: item.claim.updated, number: 1 });
  assert.equal(item.claimHistory[0].by, 'owner');
  assert.throws(() => applyClaim(item, take));
  applyClaim(item, { ...take, number: 2 });
  for (const action of ['progress', 'release', 'finish']) assert.throws(() => applyClaim(item, { ...take, action }));
  assert.equal(item.claim.number, 2);
  assert.equal(item.status, 'todo');
});

test('simultaneous claims, restart, explicit handoff and completion through the local server', async t => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-claims-'));
  const data = path.join(cwd, 'data');
  const board = path.join(data, 'plan.json');
  const items = () => JSON.parse(readFileSync(board, 'utf8')).items;
  for (const part of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, part), path.join(cwd, part), { recursive: true });
  mkdirSync(path.join(cwd, 'config'));
  mkdirSync(data);
  writeFileSync(path.join(cwd, 'config/chiefmate.json'), JSON.stringify({
    language: 'en', projects: { chiefmate: { name: 'Chiefmate', repository: 'acme/app' } },
  }));
  writeFileSync(board, JSON.stringify({ next: 3, items: [todo(1), todo(2)] }));
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = String(probe.address().port);
  await new Promise(resolve => probe.close(resolve));
  assert.notEqual(port, '4747');
  const base = 'http://127.0.0.1:' + port;
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('CHIEFMATE_'))),
    CHIEFMATE_TEST: '1', CHIEFMATE_SMOKE: '1', CHIEFMATE_DATA: data, CHIEFMATE_PORT: port,
    CHIEFMATE_CLAUDE: path.join(cwd, 'no-claude.exe'), CHIEFMATE_CODEX: path.join(cwd, 'no-codex.exe'),
  };
  const cli = async (who, ...args) => (await promisify(execFile)(process.execPath, ['src/cli.mjs', 'plan', ...args], {
    env: { ...env, ...who }, cwd, windowsHide: true, timeout: 20000,
  })).stdout.trim();
  let child;
  const start = async () => {
    child = spawn(process.execPath, ['src/cli.mjs', 'server'], { cwd, env, windowsHide: true, stdio: 'ignore' });
    for (let i = 0; i < 200 && child.exitCode === null; i++) {
      if (await fetch(base + '/api/health').then(r => r.ok, () => false)) return;
      await delay(100);
    }
    assert.fail('Test server did not start');
  };
  const stop = async () => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const closed = once(child, 'close');
    child.kill();
    await closed;
  };
  t.after(async () => {
    await stop();
    rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  });
  await start();
  const results = await Promise.allSettled([cli(first, 'claim', '1'), cli(second, 'claim', '1')]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, JSON.stringify(results));
  const [a, b] = results[0].status === 'fulfilled' ? [first, second] : [second, first];
  assert.match(results.find(r => r.reason).reason.stderr, new RegExp(identity(a)));
  assert.equal(await cli(a, 'identity'), identity(a));
  assert.match(await cli(a, 'claim', '1'), /--claim 1/);
  assert.match(await cli(b, 'claim', '2'), /--claim 1/);
  assert.equal(items()[1].claim.session, identity(b));
  assert.equal(items()[0].claimHistory, undefined);
  const url = 'https://github.com/acme/app/pull/8';
  await cli(a, 'progress', '1', '--claim', '1', '--pr', url);
  const before = items()[0].claim;
  await stop();
  await assert.rejects(cli(a, 'release', '1', '--claim', '1'));
  assert.deepEqual(items()[0].claim, before);
  const merged = [
    "import { followCitedPrs } from './src/planning.mjs';",
    "import { fromAfar } from './src/server.mjs';",
    "import assert from 'node:assert/strict';",
    "assert.equal(fromAfar('/api/planning/claim', {action:'claim'}).refused, true);",
    "const answer = {state:'merged', at:new Date().toISOString(), url:process.argv[1]};",
    "followCitedPrs(new Map([['acme/app#8',answer]]));",
  ].join('\n');
  await promisify(execFile)(process.execPath, ['--input-type=module', '-e', merged, url], { env, cwd, windowsHide: true, timeout: 20000 });
  assert.equal(items()[0].pr_outcomes['acme/app#8'].state, 'merged');
  assert.equal(items()[0].status, 'todo');
  await start();
  assert.deepEqual(JSON.parse(await cli(a, 'show', '1', '--json')).claim, before);
  const post = (body, headers = {}, route = '/api/planning/claim') => fetch(base + route, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1', ...headers }, body: JSON.stringify(body),
  });
  const key = { 'x-chiefmate-owner': readFileSync(path.join(data, 'security/owner-key'), 'utf8').trim() };
  const app = { ...key, origin: base, 'sec-fetch-site': 'same-origin' };
  const transfer = { id: 1, action: 'transfer', number: 1, updated: before.updated, target: identity(b) };
  assert.equal((await post(transfer)).status, 403);
  assert.equal((await post(transfer, key)).status, 403);
  await assert.rejects(cli({ ...a, CHIEFMATE_MANAGER: '1' }, 'claim', '1'), /local external terminal/);
  await assert.rejects(cli(b, 'finish', '1', '--claim', '1'));
  await assert.rejects(cli(b, 'done', '1'), /reserved/);
  await assert.rejects(cli(b, 'set', '1', '--title', 'Changed'), /reserved/);
  for (const action of ['archive', 'approve', 'discard', 'triage']) {
    assert.match((await (await post({ action, id: 1 }, key, '/api/planning')).json()).error, /reserved/);
  }
  const duplicate = await post({ plan: 1, project: 'chiefmate', agent: 'generalist', instruction: 'Duplicate' }, key, '/api/task');
  assert.match((await duplicate.json()).error, /reserved/);
  await cli(a, 'progress', '1', '--claim', '1', '--stage', 'testing', '--worktree', 'test-folder', '--note', 'Testing');
  assert.equal((await post(transfer, app)).status, 400);
  assert.equal((await post({ ...transfer, updated: items()[0].claim.updated }, app)).status, 200);
  assert.equal(items()[0].claim.session, identity(b));
  assert.equal(items()[0].claimHistory[0].worktree, 'test-folder');
  assert.equal(items()[0].claimHistory[0].steps.at(-1).note, 'Testing');
  await assert.rejects(cli(a, 'release', '1', '--claim', '1'));
  await assert.rejects(cli(a, 'progress', '1', '--claim', '2'));
  await cli(b, 'release', '2', '--claim', '1', '--note', 'Deferred');
  assert.equal(items()[1].status, 'todo');
  assert.equal(items()[1].claim, undefined);
  await assert.rejects(cli(b, 'finish', '1', '--claim', '2', '--pr', 'invalid'));
  assert.equal(items()[0].claim.number, 2);
  await cli(b, 'finish', '1', '--claim', '2', '--pr', url, '--note', 'Installed');
  const closed = items()[0];
  assert.equal(closed.status, 'done');
  assert.equal(closed.claim, undefined);
  assert.equal(closed.claimHistory[1].result, url);
  assert.match(await cli(b, 'show', '1'), /Installed/);
  for (const who of [first, second]) {
    assert.ok(!JSON.stringify(items()).includes(claimSession(who).proof));
  }
});
