// Temporary local origin, copy and fake clock. The crew stays busy in
// these tests, so no case can install an update or restart the test process.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const minute = 60000;
const start = Date.parse('2026-01-01T14:00:00Z');
const ago = minutes => new Date(start - minutes * minute).toISOString();

async function setup(t) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-login-update-'));
  const repo = path.join(folder, 'origin');
  const app = path.join(folder, 'app');
  const env = { CHIEFMATE_TEST: '1', CHIEFMATE_SMOKE: '1', CHIEFMATE_DATA: path.join(folder, 'data') };
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  t.after(() => {
    t.mock.timers.reset();
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  mkdirSync(repo);
  const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  const commit = () => git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', 'commit', '--allow-empty', '-qm', 'Update');
  commit();
  git('clone', '-q', repo, app);
  commit();
  for (const f of ['src', 'ui/locales', 'package.json']) cpSync(path.join(root, f), path.join(app, f), { recursive: true });
  mkdirSync(path.join(app, 'config'));
  const settings = mode => writeFileSync(path.join(app, 'config', 'chiefmate.json'), JSON.stringify({ auto_update_mode: mode }));
  settings('pause');
  const load = name => import(pathToFileURL(path.join(app, 'src', name + '.mjs')).href);
  const update = await load('update');
  const { stepBrowser } = await load('browsers');
  const browser = stepBrowser();
  const live = { step: 1, started: ago(60), browser, memory: { requests: [], talk: [] } };
  browser.observe({ type: 'action', tool: 'mcp__playwright__browser_navigate' });
  live.memory.talk.push({ step: 1, who: 'owner', at: ago(1) });
  let pauses = 0;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: start });
  update.startUpdates({
    isBusy: () => true, crewBusy: () => true, managerAnswering: () => false,
    browserBusy: () => update.browserLogin(live), pauseRuns: () => { pauses++; return []; }, resume: () => {},
  });
  return { update, live, browser, commit, settings, pauses: () => pauses };
}

test('an automatic check leaves the crew and manager running until the shared browser is free', async t => {
  const { update, browser, pauses } = await setup(t);
  const first = await update.checkNow();
  assert.equal(pauses(), 0);
  assert.equal(first.installing, null);
  assert.equal(update.updating(), false);
  assert.equal(Date.parse(first.browserWait.until), start + 15 * minute);
  await browser.close();
  t.mock.timers.tick(15000);
  // Wait for the timer's asynchronous Git check, without initiating it ourselves.
  for (let n = 0; n < 300 && !pauses(); n++) await delay(50);
  assert.equal(pauses(), 1);
  assert.equal(update.updateInfo.installing.by, 'auto');
  assert.equal(update.updateInfo.browserWait, null);
});

test('repeated checks and another approved version cannot extend the 15 minute deadline', async t => {
  const { update, live, pauses, commit } = await setup(t);
  const first = await update.checkNow();
  assert.equal(pauses(), 0);
  commit();
  t.mock.timers.tick(14 * minute);
  live.memory.talk.push({ step: 1, who: 'owner', at: new Date().toISOString() });
  const next = await update.checkNow();
  assert.equal(next.waiting, 2);
  assert.equal(next.browserWait.until, first.browserWait.until);
  assert.equal(pauses(), 0);
  t.mock.timers.tick(minute);
  await update.checkNow();
  assert.equal(pauses(), 1);
  assert.equal(update.updateInfo.browserWait, null);
});

test('wait mode stays idle and an explicit update now still works', async t => {
  const { update, pauses, settings } = await setup(t);
  settings('wait');
  assert.equal((await update.checkNow()).browserWait, null);
  assert.equal(pauses(), 0);
  settings('pause');
  assert.ok((await update.checkNow()).browserWait);
  const now = await update.updateNow();
  assert.equal(now.installing.by, 'owner');
  assert.equal(now.browserWait, null);
  assert.equal(pauses(), 1);
});

test('only the current browser step with an open wait or recent owner interaction is protected', async t => {
  const { update, live, browser } = await setup(t);
  live.memory.talk = [];
  await browser.close();
  const active = () => update.browserLogin(live);
  const use = tool => browser.observe({ type: 'action', tool: 'mcp__playwright__browser_' + tool });
  const request = { status: 'done', by: 'owner', done: ago(4.5), at: ago(55), step: 1, waitEnded: { why: 'timeout' } };
  live.memory.requests.push(request);
  assert.equal(active(), false);
  use('run_code_unsafe');
  assert.equal(active(), true);
  live.step = 2;
  assert.equal(active(), false);
  live.step = 1;
  request.by = 'manager';
  assert.equal(active(), false);
  request.by = 'check';
  assert.equal(active(), false);
  request.by = 'owner';
  request.done = ago(16);
  assert.equal(active(), false);
  live.memory.requests = [{ step: 1, status: 'open', at: ago(2), wait: true }];
  assert.equal(active(), true);
  live.memory.requests[0].deferred = true;
  assert.equal(active(), false);
  live.memory.requests = [];
  live.memory.talk = [{ step: 1, who: 'owner', at: ago(2) }];
  assert.equal(active(), true);
  live.memory.talk[0].who = 'agent';
  assert.equal(active(), false);
  live.memory.talk[0].who = 'owner';
  use('close');
  assert.equal(active(), false);
  use('navigate');
  assert.equal(active(), true);
  await browser.close();
  assert.equal(active(), false);
});
