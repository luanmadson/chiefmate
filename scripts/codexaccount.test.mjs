// Tests of the Codex account (src/accounts.mjs, src/codexaccount.mjs): what runs on it and what never does, its usage
// as Codex reports it, the manager's switch while it is on standby and once it is on, and its place in the queue. They
// keep their own data folder: CHIEFMATE_DATA when given, else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-codexaccount-'));
process.env.CHIEFMATE_TEST = '1';
const { accountEnv, codexAccount, codexEnv, findAccount, listAccounts, managerAccount, openingAccount, ownAccount, projectAccount } = await import('../src/accounts.mjs');
const { codexUsage, refreshCodexUsage } = await import('../src/codexaccount.mjs');
const { readUsage } = await import('../src/store.mjs');
const { switchAccount } = await import('../src/switch.mjs');
const { codexStep, stepAccount } = await import('../src/runs.mjs');
const { accountsParallel, configuredParallel, sessionNow } = await import('../src/spending.mjs');
const { codexStepArgs, toolEffort } = await import('../src/tools.mjs');

after(() => {
  if (own) rmSync(process.env.CHIEFMATE_DATA, { recursive: true, force: true });
});

const settings = (codex = {}, projects = {}) => ({
  owner: 'Ana',
  accounts: [
    { id: 'team', name: 'Team', config_dir: 'C:/claude-team' },
    { id: 'codex', name: 'Codex', kind: 'codex', config_dir: 'C:/codex-home', standby: true, model: 'gpt-codex', effort: 'xhigh', ...codex },
    { id: 'max', name: 'Max', config_dir: 'C:/claude-max' },
  ],
  default_account: 'max',
  manager_account: 'team',
  projects: { site: { name: 'Site' }, notes: { name: 'Notes', sensitive: true }, ...projects },
});

test('the Codex account: no Claude account, found by its id, never the manager\'s nor a session\'s', () => {
  const config = settings({}, { site: { name: 'Site', account: 'codex' } });
  assert.deepEqual(listAccounts(config).map(a => a.id), ['team', 'max'], 'the Codex account went into the Claude accounts');
  const codex = codexAccount(config);
  assert.equal(codex.id, 'codex');
  assert.equal(codex.configDir, path.resolve('C:/codex-home'));
  assert.deepEqual(codex.codex, { standby: true, model: 'gpt-codex', effort: 'xhigh' });
  assert.ok(findAccount(config, 'codex').codex && !findAccount(config, 'codex').missing);
  assert.equal(projectAccount(config, 'site').id, 'codex');
  assert.equal(managerAccount({ ...config, manager_account: 'codex' }).id, 'max', 'the manager went to the Codex account');
  assert.equal(openingAccount(config, { tool: 'claude', project: 'site' }).id, 'max', 'a Claude Code session opened on the Codex account');
  assert.equal(ownAccount(config, { project: 'site' }), false, 'a project on Codex holds its Claude sessions to it');
  assert.throws(() => accountEnv(codex), /Codex account: Claude Code never runs on it/);
  assert.deepEqual(codexEnv(codex), { CODEX_HOME: codex.configDir });
  assert.deepEqual(codexEnv(findAccount(config, 'max')), {});
  assert.equal(codexAccount({ accounts: [{ id: 'max', name: 'Max' }] }), null);
  assert.equal(codexAccount({ accounts: [{ id: 'max' }, { id: 'max', kind: 'codex' }] }), null, 'an id of a Claude account');
});

test("its usage: Codex's reading as an account's, kept only when newer", () => {
  const reading = (used, updated) => ({ plan: 'pro', updated, windows: [{ minutes: 300, used, resets: '2026-12-17T15:00:00.000Z' }, { minutes: 10080, used: 0.2, resets: '2026-12-23T15:00:00.000Z' }] });
  const usage = codexUsage(reading(0.4, '2026-12-17T12:00:00.000Z'));
  assert.deepEqual(usage, {
    updated: '2026-12-17T12:00:00.000Z', plan: 'pro', source: 'codex', status: 'allowed',
    five_hour: { used: 0.4, resets: '2026-12-17T15:00:00.000Z', status: 'allowed' }, seven_day: { used: 0.2, resets: '2026-12-23T15:00:00.000Z', status: 'allowed' },
  });
  assert.equal(codexUsage(reading(1, 'x')).status, 'rejected', 'a full window let work go on');
  assert.equal(codexUsage(reading(1, 'x')).five_hour.status, 'rejected');
  assert.equal(codexUsage({ windows: [{ minutes: 10080, used: 0.5, resets: null }] }).five_hour, null, 'the week taken for the 5-hour window');
  assert.equal(codexUsage(null), null);

  const codex = codexAccount(settings());
  assert.equal(refreshCodexUsage(codex, { read: () => reading(0.4, '2026-12-17T12:00:00.000Z') }).five_hour.used, 0.4);
  assert.equal(readUsage(codex).five_hour.used, 0.4, 'not kept where the rules read it');
  assert.equal(refreshCodexUsage(codex, { read: () => reading(0.1, '2026-12-17T11:00:00.000Z') }).five_hour.used, 0.4, 'an older reading replaced a newer one');
  assert.equal(refreshCodexUsage(codex, { read: () => null }).five_hour.used, 0.4);
  assert.equal(refreshCodexUsage(codex, { read: () => reading(0.6, '2026-12-17T13:00:00.000Z') }).five_hour.used, 0.6);
  assert.equal(readUsage(findAccount(settings(), 'max')).five_hour, undefined, "the Codex reading went to a Claude account's");
});

test('the switch: on standby only for a test, once on as any account; only a project, never a sensitive one', () => {
  const store = () => {
    let list = [];
    return { read: () => list, write: next => (list = next) };
  };
  const options = (config, extra = {}) => ({ why: 'try it', config, save: () => {}, store: store(), identities: { read: () => ({}) }, ...extra });
  const standby = settings();
  assert.throws(() => switchAccount('codex', { project: 'site' }, options(standby)), /on standby until Ana turns it on: .*--test/);
  const test = switchAccount('codex', { project: 'site' }, options(standby, { test: true }));
  assert.deepEqual([test.to, test.from, test.test], ['codex', 'max', true]);
  assert.throws(() => switchAccount('codex', { manager: true }, options(standby, { test: true })), /only a project's crew steps/);
  assert.throws(() => switchAccount('codex', { sessions: true }, options(standby, { test: true })), /only a project's crew steps/);
  assert.throws(() => switchAccount('codex', { project: 'notes' }, options(standby, { test: true })), /marked sensitive/);
  const on = settings({ standby: false });
  let saved = null;
  const moved = switchAccount('codex', { project: 'site' }, options(on, { save: next => (saved = next) }));
  assert.equal(moved.test, undefined, 'a move once on marked as a test');
  assert.equal(saved.projects.site.account, 'codex');
  const back = switchAccount('max', { project: 'site' }, options(saved));
  assert.deepEqual([back.from, back.to], ['codex', 'max'], 'the project did not come back from the Codex account');
});

test("a project on the Codex account: its crew's steps there, the manager's and the lead's on the manager's account", () => {
  const config = settings({ standby: false }, { site: { name: 'Site', account: 'codex' }, notes: { name: 'Notes', sensitive: true, account: 'codex' } });
  const load = () => config;
  const run = project => ({ project, steps: [{ agent: 'generalist', status: 'done' }, { agent: 'writer', status: 'pending' }], review: { agent: 'manager', status: 'pending' } });
  assert.equal(stepAccount(run('site'), config, load, { agent: 'generalist' }).account.id, 'codex');
  assert.equal(stepAccount(run('site'), config, load, { agent: 'manager' }).account.id, 'team', "the final review went to the Codex account");
  assert.equal(stepAccount(run('site'), config, load, { agent: 'lead' }).account.id, 'team', "the team lead went to the Codex account");
  assert.equal(stepAccount(run('site'), config, load).account.id, 'codex', 'the next step to run (the writer) is not the one read');
  assert.equal(stepAccount(run('notes'), config, load, { agent: 'generalist' }).account.id, 'team', 'a sensitive project ran on Codex');
  assert.equal(stepAccount({ project: 'site', steps: [{ agent: 'writer', status: 'done' }], review: { agent: 'manager', status: 'pending' } }, config, load).account.id, 'team');
  assert.equal(codexStep(null, {}), false);
  const other = settings({ standby: false });
  assert.equal(stepAccount(run('site'), other, () => other, { agent: 'manager' }).account.id, 'max', "a project on a Claude account changed accounts");
});

test('its place in the queue: its own runs at once, only while a project is on it, and no boost', () => {
  const none = settings({ standby: false });
  assert.deepEqual(accountsParallel(none).accounts.map(a => a.account.id), ['team', 'max'], 'an empty Codex account took room');
  const used = settings({ standby: false }, { site: { name: 'Site', account: 'codex' } });
  const codex = codexAccount(used);
  assert.deepEqual(accountsParallel(used).accounts.map(a => [a.account.id, a.parallel]), [['team', 3], ['max', 3], ['codex', 1]]);
  assert.equal(configuredParallel(settings({ max_parallel: 2 }), codexAccount(settings({ max_parallel: 2 }))), 2);
  assert.equal(sessionNow(used, { boost: { until: '2999-01-01T00:00:00.000Z' } }, Date.now(), codex).boost, null, 'a boost of claude.ai on the Codex account');
});

test("Codex's levels: its highest for max, the member's otherwise", () => {
  assert.equal(toolEffort('codex', 'max'), 'xhigh');
  assert.equal(toolEffort('codex', 'xhigh'), 'xhigh');
  assert.equal(toolEffort('codex', 'none'), 'minimal');
  assert.equal(toolEffort('codex', 'ultra'), null);
  assert.ok(codexStepArgs({ dir: 'C:\\w', effort: 'max', session: { id: 'x' } }).includes('model_reasoning_effort="xhigh"'));
});
