// Tests of the Codex account (src/accounts.mjs, src/codexaccount.mjs): what runs on it and what never does, its usage
// as Codex reports it, the manager's switch while it is on standby and once it is on, its place in the queue, and the
// model and level its steps get. They keep their own data folder (CHIEFMATE_DATA when given, else a temporary one
// removed at the end) and their own Codex folder, with a catalog of their own (CODEX_HOME).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-codexaccount-'));
process.env.CHIEFMATE_TEST = '1';
// Codex's catalog, as Codex writes it in its folder: one model that takes max and ultra, one that stops at max.
const CATALOG = [
  { slug: 'gpt-a', visibility: 'list', supported_reasoning_levels: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'].map(effort => ({ effort })) },
  { slug: 'gpt-b', visibility: 'list', supported_reasoning_levels: ['low', 'medium', 'high', 'xhigh', 'max'].map(effort => ({ effort })) },
];
process.env.CODEX_HOME = path.join(process.env.CHIEFMATE_DATA, 'codex-home');
mkdirSync(process.env.CODEX_HOME, { recursive: true });
writeFileSync(path.join(process.env.CODEX_HOME, 'models_cache.json'), JSON.stringify({ models: CATALOG }));
const { accountEnv, codexAccount, codexEnv, findAccount, listAccounts, managerAccount, openingAccount, ownAccount, projectAccount, workTool } = await import('../src/accounts.mjs');
const { codexStatus, codexUsage, refreshCodexUsage } = await import('../src/codexaccount.mjs');
const { readUsage } = await import('../src/store.mjs');
const { switchAccount } = await import('../src/switch.mjs');
const { codexStep, stepAccount, stepLevels, stepOnCodex } = await import('../src/runs.mjs');
const { accountHoldOf, withinAccounts } = await import('../src/queue.mjs');
const { accountsParallel, configuredParallel, sessionNow } = await import('../src/spending.mjs');
const { codexLevels, codexStepArgs, toolEffort } = await import('../src/tools.mjs');

after(() => {
  if (own) removeTestFolder(process.env.CHIEFMATE_DATA);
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

test('only a project review setting selects Codex, even with a Claude crew, and a paused reviewer keeps its tool', async () => {
  const { stepTool } = await import('../src/runs.mjs');
  const { runTools } = await import('../src/tools.mjs');
  const project = { name: 'Site', account: 'team', review_tool: 'codex' };
  const config = settings({ standby: false }, { site: project });
  const normal = settings({ standby: false });
  const run = { project: 'site', steps: [{ agent: 'writer', tool: 'claude', status: 'done' }], review: { agent: 'manager', status: 'pending' } };
  const route = c => stepAccount(run, c, () => c).account.id;
  assert.equal(route(config), 'codex');
  assert.equal(route(normal), 'max');
  assert.equal(stepTool(config, { id: 'manager' }, true, { asked: 'claude', project }).tool, 'codex');
  assert.equal(stepTool(config, { id: 'writer' }, true, { project }).tool, 'claude');
  assert.equal(accountHoldOf(run, new Map([['team', 'held']]), config), null);
  assert.deepEqual(withinAccounts([run], ['site'], config), [run]);
  assert.deepEqual(withinAccounts([run], [{ ...run, review: { ...run.review, status: 'running', account: 'codex' } }], config), []);
  Object.assign(run.review, { tool: 'codex', paused: { session: 'private' } });
  assert.equal(route(normal), 'codex');
  assert.deepEqual(withinAccounts([run], [], normal), [run]);
  assert.deepEqual(runTools(run), ['codex']);
  run.review.tool = 'claude';
  assert.equal(route(config), 'team');
  run.review = { agent: 'writer', status: 'pending' };
  assert.equal(route(config), 'team');
});

test('the Codex account: no Claude account, found by its id, never the manager\'s on standby nor a Claude session\'s', () => {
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

test('"Work now" on Codex for a project on the Codex account, whatever account its Claude Code sessions keep', () => {
  const config = { ...settings({}, { site: { name: 'Site', account: 'codex', sessions_account: 'team' }, notes: { name: 'Notes', account: 'max' } }), sessions_account: 'team' };
  assert.equal(workTool(config, 'site'), 'codex', "a project on Codex opened Work now on Claude Code");
  assert.equal(workTool(config, 'notes'), 'claude');
  assert.equal(workTool(config, 'missing'), 'claude');
  assert.equal(workTool({ ...config, default_account: 'codex' }, 'other'), 'claude', 'a project with no account of its own taken as on Codex');
  assert.equal(workTool({ ...config, accounts: config.accounts.filter(a => a.id !== 'codex') }, 'site'), 'claude', 'Codex with no Codex account');
  // its Claude Code sessions (Work now with Claude Code, under More) keep their own account
  assert.equal(openingAccount(config, { tool: 'claude', project: 'site' }).id, 'team');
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

test("Codex's usage read where Chiefmate's data can't be written (the manager's restricted environment) still answers, not kept", () => {
  const codex = codexAccount(settings({ id: 'cw' }));
  const week = (used, updated) => ({ plan: 'pro', updated, windows: [{ minutes: 10080, used, resets: '2026-12-25T14:18:00.000Z' }] });
  refreshCodexUsage(codex, { read: () => week(0.2, '2026-12-17T12:00:00.000Z') });
  const denied = () => {
    throw Object.assign(new Error('EPERM: operation not permitted, open usage.json.1.tmp'), { code: 'EPERM' });
  };
  const shown = refreshCodexUsage(codex, { read: () => week(0.3, '2026-12-17T13:00:00.000Z'), keep: denied });
  assert.equal(shown.seven_day.used, 0.3, 'the new reading was not shown');
  assert.equal(shown.unsaved, 'EPERM', 'not said it was not kept');
  assert.equal(shown.kept, '2026-12-17T12:00:00.000Z', 'not said which reading is kept');
  assert.equal(readUsage(codex).seven_day.used, 0.2, 'the kept reading changed');
  const later = refreshCodexUsage(codex, { read: () => week(0.3, '2026-12-17T13:00:00.000Z') });
  assert.equal(later.unsaved, undefined, 'a reading kept once it could be written still said it was not');
  assert.equal(readUsage(codex).seven_day.used, 0.3);
});

test("the status bar's Codex: its plan's windows as Codex last reported them, a renewed one expired, its standby", () => {
  const codex = codexAccount(settings({ id: 'cx', standby: false }));
  const pro = { plan: 'pro', updated: '2026-12-18T16:00:00.000Z', windows: [{ minutes: 10080, used: 0.01, resets: '2026-12-25T14:18:00.000Z' }] };
  assert.deepEqual(codexStatus(codex, { read: () => pro, at: Date.parse('2026-12-18T17:00:00.000Z') }), {
    id: 'cx', name: 'Codex', standby: false,
    usage: { five_hour: null, seven_day: { used: 0.01, resets: '2026-12-25T14:18:00.000Z', status: 'allowed' }, updated: '2026-12-18T16:00:00.000Z' },
  });
  // past its renewal with no reading since: expired, not its old share
  const later = codexStatus(codex, { read: () => null, at: Date.parse('2026-12-26T00:00:00.000Z') });
  assert.equal(later.usage.seven_day.used, null);
  assert.equal(later.usage.seven_day.expired, true);
  const waiting = codexStatus(codexAccount(settings({ id: 'cy' })), { read: () => null });
  assert.equal(waiting.standby, true);
  assert.equal(waiting.usage.seven_day, null, 'a week with no reading');
  assert.equal(codexStatus(null), null);
  assert.equal(codexStatus(findAccount(settings(), 'max')), null, 'a Claude account shown as Codex');
});

test('the switch: on standby only for a test, once on as any account; a project and the manager once active', () => {
  const store = () => {
    let list = [];
    return { read: () => list, write: next => (list = next) };
  };
  const options = (config, extra = {}) => ({ why: 'try it', config, save: () => {}, store: store(), identities: { read: () => ({}) }, ...extra });
  const standby = settings();
  assert.throws(() => switchAccount('codex', { project: 'site' }, options(standby)), /on standby until Ana turns it on: .*--test/);
  const test = switchAccount('codex', { project: 'site' }, options(standby, { test: true }));
  assert.deepEqual([test.to, test.from, test.test], ['codex', 'max', true]);
  assert.throws(() => switchAccount('codex', { manager: true }, options(standby, { test: true })), /standby/);
  assert.throws(() => switchAccount('codex', { sessions: true }, options(standby, { test: true })), /Claude Code live sessions/);
  assert.equal(switchAccount('codex', { project: 'notes' }, options(standby, { test: true })).to, 'codex', 'a sensitive project refused');
  const on = settings({ standby: false });
  let saved = null;
  const manager = switchAccount('codex', { manager: true }, options(on, { answering: true, save: next => (saved = next) }));
  assert.equal(managerAccount(saved).id, 'codex');
  assert.equal(manager.applies, 'after_answer');
  assert.equal(switchAccount('team', { manager: true }, options(saved)).from, 'codex');
  assert.throws(() => switchAccount('codex', { manager: true }, options({ ...on, tools: { codex: { enabled: false } } })), /disabled/);
  const moved = switchAccount('codex', { project: 'site' }, options(on, { save: next => (saved = next) }));
  assert.equal(moved.test, undefined, 'a move once on marked as a test');
  assert.equal(saved.projects.site.account, 'codex');
  const back = switchAccount('max', { project: 'site' }, options(saved));
  assert.deepEqual([back.from, back.to], ['codex', 'max'], 'the project did not come back from the Codex account');
});

test("a project on the Codex account: its crew's and team lead's steps there, the manager's on the manager's account", () => {
  const config = settings({ standby: false }, { site: { name: 'Site', account: 'codex' }, notes: { name: 'Notes', sensitive: true, account: 'codex' } });
  const load = () => config;
  const run = project => ({ project, steps: [{ agent: 'generalist', status: 'done' }, { agent: 'writer', status: 'pending' }], review: { agent: 'manager', status: 'pending' } });
  assert.equal(stepAccount(run('site'), config, load, { agent: 'generalist' }).account.id, 'codex');
  assert.equal(stepAccount(run('site'), config, load, { agent: 'manager' }).account.id, 'team', "the final review went to the Codex account");
  const switched = { ...config, manager_account: 'codex' };
  assert.equal(stepAccount(run('site'), switched, () => switched, { agent: 'manager' }).account.id, 'max');
  assert.equal(managerAccount(switched).id, 'codex');
  assert.equal(stepAccount(run('site'), config, load, { agent: 'lead' }).account.id, 'codex', "the team lead kept off the Codex account");
  assert.equal(stepAccount(run('site'), config, load).account.id, 'codex', 'the next step to run (the writer) is not the one read');
  assert.equal(stepAccount(run('notes'), config, load, { agent: 'generalist' }).account.id, 'codex', 'a sensitive project kept off Codex');
  assert.equal(stepAccount({ project: 'site', steps: [{ agent: 'writer', status: 'done' }], review: { agent: 'manager', status: 'pending' } }, config, load).account.id, 'team');
  assert.equal(codexStep(null), false);
  const other = settings({ standby: false });
  assert.equal(stepAccount(run('site'), other, () => other, { agent: 'manager' }).account.id, 'max', "a project on a Claude account changed accounts");
});

test('a mission can reserve a crew step for Claude Code inside a Codex project', () => {
  const config = settings({ standby: false }, { site: { account: 'codex', sensitive: true } });
  const first = { agent: 'generalist', status: 'pending', toolAsked: 'claude' };
  const second = { agent: 'generalist', status: 'pending' };
  const run = { kind: 'mission', project: 'site', tool: 'codex', steps: [first, second] };
  const account = (step, latest = config) => stepAccount(run, config, () => latest, step).account.id;
  assert.equal(account(), 'team');
  assert.equal(account(first, { ...config, manager_account: 'codex' }), 'max');
  assert.equal(account(first, { ...config, projects: { site: { account: 'max' } } }), 'max');
  assert.equal(account({ ...first, tool: 'codex', paused: {} }), 'codex', 'a paused thread must keep its tool');
  assert.equal(account({ ...first, tool: 'codex', status: 'running' }), 'codex');
  assert.equal(account({ ...first, tool: 'codex', attempt: { retry: true } }), 'team', 'a retry starts fresh');
  first.status = 'done';
  assert.equal(account(), 'codex');
  assert.equal(account({ agent: 'lead', status: 'pending' }), 'codex');
  assert.equal(account({ agent: 'manager', status: 'pending' }), 'team');
  assert.equal(account(second, { ...config, crew: { generalist: { tool: 'claude' } } }), 'codex');
});

test('a Claude mission in a Codex project waits for Claude sign-in and takes a Claude slot', () => {
  const config = { ...settings({ standby: false }, { site: { account: 'codex' }, other: { account: 'codex' } }), max_parallel: 1, manager_account: 'codex' };
  const step = { agent: 'generalist', status: 'pending', toolAsked: 'claude' };
  const mission = { kind: 'mission', project: 'site', steps: [step] };
  const other = { project: 'other', steps: [{ agent: 'generalist', status: 'pending' }] };
  const local = { project: 'notes' };
  const hold = { account: 'max', state: 'signed_out' };
  const holds = new Map([['max', hold]]);
  assert.equal(accountHoldOf(mission, holds, config), hold);
  assert.equal(accountHoldOf(other, holds, config), null);
  assert.deepEqual(withinAccounts([mission, other], ['notes'], config), [other]);
  assert.deepEqual(withinAccounts([mission, other], ['other'], config), [mission]);
  assert.deepEqual(withinAccounts([mission, local, other], [], config), [mission, other]);
  const busy = { ...mission, steps: [{ ...step, status: 'running', tool: 'claude', account: 'max' }] };
  assert.deepEqual(withinAccounts([local, other], [busy], config), [other]);
});

test("a task chosen for Codex in a project on a Claude account: its crew's steps on the Codex plan, the rest where they were", () => {
  const config = settings({ standby: false });
  const load = () => config;
  const run = (extra = {}) => ({ project: 'site', steps: [{ agent: 'generalist', status: 'pending' }], review: { agent: 'manager', status: 'pending' }, ...extra });
  assert.equal(stepAccount(run({ tool: 'codex' }), config, load).account.id, 'codex', "a step on Codex held by the Claude account's limits");
  assert.equal(stepAccount(run(), config, load, { agent: 'writer', toolAsked: 'codex', status: 'pending' }).account.id, 'codex', "a mission's step on Codex");
  assert.equal(stepAccount(run({ tool: 'codex' }), config, load, { agent: 'manager', status: 'pending' }).account.id, 'max', 'the final review went to the Codex account');
  assert.equal(stepAccount(run({ tool: 'codex' }), config, load, { agent: 'lead', status: 'pending' }).account.id, 'max', "the team lead of a project on a Claude account went to the Codex account");
  assert.equal(stepAccount(run({ tool: 'codex' }), config, load, { agent: 'generalist', status: 'running', tool: 'claude' }).account.id, 'max', 'a step back on Claude Code went to the Codex account');
  assert.equal(stepAccount(run(), config, load).account.id, 'max', 'a step on Claude Code went to the Codex account');
  const member = { ...config, agents: { generalist: { tool: 'codex' } } };
  assert.equal(stepAccount(run(), member, () => member).account.id, 'codex', "a member on Codex held by the Claude account's limits");
  const off = { ...config, tools: { codex: { enabled: false } } };
  assert.equal(stepOnCodex(run({ tool: 'codex' }), run().steps[0], off), false, 'Codex off in the settings and still chosen');
  const none = { ...config, accounts: config.accounts.filter(a => a.kind !== 'codex') };
  assert.equal(stepAccount(run({ tool: 'codex' }), none, () => none).account.id, 'max', 'no Codex account and still moved');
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

test("Codex's levels: as its catalog lists them for the model, the nearest one for a level it lacks", () => {
  // the model's own; with no model, those every model listed takes; with no catalog or an unknown model, Codex's old ones
  assert.deepEqual(codexLevels('gpt-a', CATALOG), ['low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
  assert.deepEqual(codexLevels(null, CATALOG), ['low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(codexLevels('gpt-z', CATALOG), ['minimal', 'low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(codexLevels('gpt-a', null), ['minimal', 'low', 'medium', 'high', 'xhigh']);
  assert.deepEqual(['max', 'ultra', 'none', 'minimal', 'high'].map(e => toolEffort('codex', e, 'gpt-a', CATALOG)), ['max', 'ultra', 'low', 'low', 'high']);
  assert.deepEqual(['max', 'ultra'].map(e => toolEffort('codex', e, null, CATALOG)), ['max', null], "a level some model lacks given to Codex's default");
  assert.deepEqual(['max', 'none', 'ultra'].map(e => toolEffort('codex', e, null, null)), ['xhigh', 'minimal', null]);
  assert.equal(toolEffort('codex', undefined, 'gpt-a', CATALOG), null);
  // the step's command line, with the catalog in the Codex folder
  assert.ok(codexStepArgs({ dir: 'C:\\w', model: 'gpt-a', effort: 'max', session: { id: 'x' } }).includes('model_reasoning_effort="max"'));
  assert.ok(codexStepArgs({ dir: 'C:\\w', model: 'gpt-z', effort: 'max', session: { id: 'x' } }).includes('model_reasoning_effort="xhigh"'), "a level an unknown model may lack");
});

test("a step's model and level: on Codex, the task's level, then the Codex account's, then the member's", () => {
  const codex = codexAccount(settings({ model: 'gpt-a', effort: 'high' }));
  const member = { model: 'claude-opus-5-5', effort: 'xhigh' };
  assert.deepEqual(stepLevels('codex', member, { codex, catalog: CATALOG }), { model: 'gpt-a', effort: 'high' }, "the member's level over the Codex account's");
  assert.deepEqual(stepLevels('codex', { ...member, effort: 'max' }, { levels: { effort: 'max' }, codex, catalog: CATALOG }), { model: 'gpt-a', effort: 'max' }, "the task's level lost to the account's");
  assert.deepEqual(stepLevels('codex', { model: 'gpt-b', effort: 'xhigh' }, { codex, catalog: CATALOG }), { model: 'gpt-b', effort: 'high' }, "a Codex model of the member's own lost");
  assert.deepEqual(stepLevels('codex', member, { codex: codexAccount(settings({ model: undefined, effort: undefined })), catalog: CATALOG }), { model: null, effort: 'xhigh' }, "the member's level with no account's");
  assert.deepEqual(stepLevels('codex', member, { catalog: CATALOG }), { model: null, effort: 'xhigh' }, 'a task on Codex with no Codex account');
  assert.deepEqual(stepLevels('claude', member, { codex, config: { default_model: 'opus' } }), { model: 'claude-opus-5-5', effort: 'xhigh' });
  assert.deepEqual(stepLevels('claude', {}, { config: { default_model: 'opus' } }), { model: 'opus', effort: undefined });
});
