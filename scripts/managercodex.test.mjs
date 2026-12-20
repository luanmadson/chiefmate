// Isolated installations and stand-ins. No real accounts, workspace, model requests or manager conversation.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const fake = `
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
const args = process.argv.slice(2);
const codex = args[0] === 'exec';
const home = codex ? process.env.CODEX_HOME : process.env.CLAUDE_CONFIG_DIR;
if (args[0] === 'login') process.exit(process.env.SIGNED_OUT ? 1 : 0);
let prompt = '';
for await (const part of process.stdin) prompt += part;
const say = value => console.log(JSON.stringify(value));
const resume = args.includes(codex ? 'resume' : '--resume');
const session = codex ? (resume ? args.at(-2) : randomUUID()) : args[args.indexOf(resume ? '--resume' : '--session-id') + 1];
const summary = prompt.includes('Write the handoff for your next conversation');
const text = prompt.includes('stale-card-test') ? 'Use Chamar engenharia.' : (codex ? 'Codex' : 'Claude') + (summary ? ' summary' : ' reply');
const record = { args, codex, session, summary, prompt, resume, home, cwd: process.cwd(), manager: process.env.CHIEFMATE_MANAGER, pr: !!process.env.CHIEFMATE_PR_TURN, writes: !!process.env.CHIEFMATE_MANAGER_TURN, box: !!process.env.CHIEFMATE_BOX_TURN };
fs.appendFileSync(process.env.CALLS, JSON.stringify(record) + '\\n');
if (!codex) {
  const dir = path.join(home, 'projects', 'demo');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, session + '.jsonl'), '{}');
  say({ type: 'system', subtype: 'init', session_id: session, model: 'm' });
  say({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  say({ type: 'result', subtype: 'success', result: text, session_id: session, num_turns: 1 });
} else {
  if (resume && prompt.includes('missing-thread')) {
    say({ type: 'turn.failed', error: { message: 'thread not found' } });
    process.exit(1);
  }
  say({ type: 'thread.started', thread_id: session });
  if (prompt.includes('test-limit') && !prompt.includes('Your previous answer was cut off')) {
    say({ type: 'turn.failed', error: { message: 'You have hit your usage limit' } });
    process.exit(1);
  }
  if (summary && process.env.BAD_SUMMARY) process.exit(1);
  if (prompt.includes('write-notes')) fs.writeFileSync('notes.md', 'A lasting note.');
  if (prompt.includes('wait-here')) {
    say({ type: 'item.started', item: { type: 'command_execution', id: 'cmd', command: 'git status' } });
    await new Promise(resolve => setTimeout(resolve, 600));
    fs.writeFileSync(path.join(home, 'finished'), 'yes');
    say({ type: 'item.completed', item: { type: 'command_execution', id: 'cmd', exit_code: 0 } });
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  const dir = path.join(home, 'sessions', '2026', '12', '18');
  fs.mkdirSync(dir, { recursive: true });
  const usage = { last_token_usage: { total_tokens: prompt.includes('full-context') ? 800 : 80 }, model_context_window: 1000 };
  fs.appendFileSync(path.join(dir, 'rollout-1200-' + session + '.jsonl'), JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: usage } }) + '\\n');
  say({ type: 'item.completed', item: { type: 'agent_message', text } });
  say({ type: 'turn.completed', usage: { input_tokens: 50000, output_tokens: 5 } });
}
`;

async function fixture(t) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-manager-codex-'));
  const data = path.join(folder, 'records');
  const calls = path.join(folder, 'calls.jsonl');
  const home = path.join(folder, 'codex');
  const program = path.join(folder, 'fake.mjs');
  const env = { CHIEFMATE_DATA: data, CHIEFMATE_TEST: '1', CHIEFMATE_SMOKE: '1', CHIEFMATE_CODEX: program,
    CHIEFMATE_CLAUDE: program, CALLS: calls, CODEX_HOME: home, SIGNED_OUT: '', BAD_SUMMARY: '' };
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  t.after(() => {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  Object.assign(process.env, env);
  for (const name of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, name), path.join(folder, name), { recursive: true });
  mkdirSync(home);
  writeFileSync(program, fake);
  const load = name => import(pathToFileURL(path.join(folder, 'src', name + '.mjs')).href);
  const settings = await load('config');
  const config = { language: 'en', owner: 'Ana', quick_model: false, default_account: 'team', manager_account: 'cx',
    message_boxes: { local: { read: 'node unused-reader.mjs', send: 'node unused-sender.mjs' } },
    accounts: [{ id: 'team', config_dir: path.join(folder, 'team') }, { id: 'cx', kind: 'codex', config_dir: home, model: 'gpt-x', effort: 'high' }] };
  settings.saveConfig(config);
  const manager = await load('manager');
  const store = await load('store');
  const records = () => existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse) : [];
  const wait = async check => {
    for (let i = 0; i < 400; i++) {
      if (check()) return;
      await delay(50);
    }
    assert.fail('Timed out waiting for a simulated turn.');
  };
  const settled = async () => {
    await wait(() => !manager.chat.responding);
    await delay(50);
    await wait(() => !manager.chat.responding);
  };
  const start = (text, more = {}) => {
    store.savePending([{ text, at: new Date().toISOString(), id: 'm' + records().length, ...more }]);
    assert.equal(manager.deliverPending({ gather: () => 'Local situation' }), true);
  };
  const answer = async (...args) => { start(...args); await settled(); };
  const change = id => settings.saveConfig({ ...config, manager_account: id });
  return { load, folder, home, data, manager, store, records, wait, settled, start, answer, change, config };
}

// Expire selected 20-second probe timers before the child can report its exit.
// All other timers, the next pair of guard processes and the manager queue run normally.
function expireProbes(t, indices, onTimeout = () => {}) {
  const schedule = globalThis.setTimeout;
  const checks = [];
  const reports = [];
  t.mock.method(globalThis, 'setTimeout', (callback, ms, ...args) => {
    if (ms !== 20_000) return schedule(callback, ms, ...args);
    checks.push(ms);
    if (!indices.includes(checks.length)) return schedule(callback, ms, ...args);
    queueMicrotask(() => { onTimeout(); callback(); });
    return undefined;
  });
  const error = console.error;
  t.mock.method(console, 'error', (...args) => {
    if (args[0] === 'Manager guard:') reports.push(args.at(-1));
    else if (args[0] !== 'Manager:') error(...args);
  });
  return { checks, reports };
}

test('one late guard probe repeats both checks before the only Codex turn, without exposing the message', async t => {
  const { answer, store, records, manager } = await fixture(t);
  const { checks, reports } = expireProbes(t, [1]);
  await answer('private-question');
  assert.equal(checks.length, 4);
  assert.deepEqual(reports.map(r => [r.attempt, r.probe, r.read]), [[1, 'timeout', 'ok'], [2, 'ok', 'ok']]);
  assert.ok(reports.every(r => r.ms >= 0));
  assert.doesNotMatch(JSON.stringify(reports), /private-question|guard\.json|command|stderr/);
  assert.equal(records().length, 1);
  assert.equal(records()[0].prompt.split('private-question').length, 2);
  assert.deepEqual(store.readPending(), []);
  assert.equal(manager.retryWait(), null);
  assert.equal(manager.managerFailing(), null);
});

test('two incomplete pairs never combine into a pass, and a later answer delivers each message only once', async t => {
  const { answer, manager, store, records, settled } = await fixture(t);
  const { checks, reports } = expireProbes(t, [1, 4]);
  await answer('first-request');
  assert.equal(checks.length, 4);
  assert.deepEqual(reports.map(r => [r.probe, r.read]), [['timeout', 'ok'], ['ok', 'timeout']]);
  assert.equal(records().length, 0);
  assert.ok(manager.retryWait());
  assert.equal(manager.deliverPending(), false);
  assert.equal(store.readPending()[0].text, 'first-request');
  assert.ok(store.readPending()[0].returned);
  assert.ok(!store.readConversation().some(m => m.text === 'first-request'));
  store.savePending([...store.readPending(), { id: 'next', at: new Date().toISOString(), text: 'second-request' }]);
  assert.equal(manager.deliverPending({ owner: true, gather: () => 'Situation' }), true);
  await settled();
  assert.equal(records().length, 1);
  assert.match(records()[0].prompt, /waited in the queue since[\s\S]+first-request[\s\S]+second-request/);
  assert.deepEqual(store.readConversation().filter(m => m.who === 'you').map(m => m.text), ['first-request', 'second-request']);
  assert.deepEqual(store.readPending(), []);
  assert.equal(manager.retryWait(), null);
});

test('an interruption during a timed-out guard check prevents another check or a model launch', async t => {
  const { answer, manager, store, records } = await fixture(t);
  const { checks } = expireProbes(t, [2], () => manager.interruptManager());
  await answer('waiting');
  assert.equal(checks.length, 2);
  assert.equal(records().length, 0);
  assert.deepEqual(store.readPending().map(m => m.text), ['waiting']);
});

test('a wrong verdict beside a timeout blocks the manager without retrying or copying notes', async t => {
  const { load, config, data, records } = await fixture(t);
  const { prepareCodexManager } = await load('managercodex');
  const { managerAccount } = await load('accounts');
  const { checks, reports } = expireProbes(t, [1]);
  await assert.rejects(prepareCodexManager(config, managerAccount(config), ['Bash(git status:*)']), /manager did not start/i);
  assert.deepEqual(reports.map(r => [r.probe, r.read]), [['timeout', 'unexpected']]);
  assert.equal(checks.length, 2);
  assert.equal(existsSync(path.join(data, 'manager', 'codex-work', 'notes.md')), false);
  assert.equal(records().length, 0);
});

test('a new message during the first guard timeout joins the original prompt exactly once', async t => {
  const { manager, answer, store, records } = await fixture(t);
  expireProbes(t, [2], () => manager.sendToManager('additional-message'));
  await answer('initial-message');
  assert.equal(records().length, 1);
  assert.deepEqual(records()[0].prompt.match(/(?:initial|additional)-message/g), ['initial-message', 'additional-message']);
  assert.deepEqual(store.readPending(), []);
  assert.deepEqual(store.readConversation().filter(m => m.who === 'you').map(m => m.text), ['initial-message', 'additional-message']);
});

test('a recovery reply knows the engineering alert will close, even if the model still mentions its button', async t => {
  const { answer, manager, records, store } = await fixture(t);
  const fail = () => manager.noteFailure('Stand-in failure', { tell() {} });
  fail();
  fail();
  assert.ok(manager.managerFailing());
  await answer('stale-card-test');
  assert.match(records()[0].prompt, /Do not direct Ana to that alert or button/);
  assert.equal(manager.managerFailing(), null);
  assert.equal(store.readConversation().at(-1).who, 'system');
  assert.match(store.readConversation().at(-1).text, /failure notice and its engineering button have closed/);
  await answer('Regular request');
  assert.doesNotMatch(records().at(-1).prompt, /Do not direct Ana to that alert/);
  assert.equal(store.readConversation().at(-1).text, 'Codex reply');
});

test('the manager resumes the correct Codex thread, sends images, keeps notes and renews at its own context limit', async t => {
  const { load, store, home, folder, data, answer, records } = await fixture(t);
  const { saveImage } = await load('attachments');
  const image = saveImage('manager', Buffer.from('89504e470d0a1a0a0000', 'hex'));
  await answer('write-notes', { images: [image.id] });
  const [first] = records();
  assert.ok(first?.codex && !first.resume);
  assert.equal(first.manager, '1');
  assert.equal(first.home, home);
  assert.notEqual(first.cwd, folder);
  assert.ok(first.args.includes('-i') && first.args.includes('--no-subagents') && first.args.includes('--ignore-user-config'));
  assert.match(first.args.join(' '), /hooks.PreToolUse=.*codexguard/);
  assert.match(first.args.join(' '), /pushInsteadOf/);
  assert.ok(first.args.includes('gpt-x') && first.args.includes('model_reasoning_effort="high"'));
  assert.ok(first.prompt.includes('Image attached to this message, given to you') && first.prompt.includes('Your role'));
  assert.equal(store.readState().manager.context.used, 80);
  assert.equal(readFileSync(path.join(data, 'manager', 'notes.md'), 'utf8'), 'A lasting note.');
  const { guardVerdict } = await load('codexguard');
  const rules = JSON.parse(readFileSync(path.join(data, 'manager', 'codex.guard.json'), 'utf8'));
  for (const command of ['git commit -m x', 'git push', 'gh pr merge 1', 'cat ' + path.join(data, 'security', 'owner-key'), 'cat ' + path.join(data, 'secrets', 'x')]) {
    assert.ok(guardVerdict({ tool_input: { command } }, rules), command);
  }
  await answer('full-context');
  const [, second, renewal] = records();
  assert.ok(second.resume && second.session === first.session && second.prompt.includes('changes-since'));
  assert.ok(!second.args.includes('--no-subagents'), 'the CLI accepts the flag on a new thread only');
  const summaryRules = JSON.parse(readFileSync(path.join(data, 'manager', 'codex-summary.guard.json'), 'utf8'));
  assert.match(guardVerdict({ tool_input: { command: 'node src/cli.mjs status' } }, summaryRules), /summary/);
  assert.ok(renewal?.summary && renewal.resume && renewal.session === first.session);
  assert.ok(renewal.args.includes('sandbox_mode="read-only"'));
  assert.deepEqual([first.writes, second.writes, renewal.writes], [true, true, false]);
  assert.deepEqual([first.pr, second.pr, renewal.pr], [true, true, false]);
  assert.deepEqual([first.box, second.box, renewal.box], [true, true, false]);
  assert.equal(store.readState().manager.handoff, true);
  await answer('Continue');
  const next = records().at(-1);
  assert.ok(!next.resume && next.prompt.includes('Codex summary') && next.prompt.includes('A lasting note.'));
  assert.equal(store.readState().manager.session, next.session);
});

test('switches in both directions carry a summary, never a foreign thread or Claude files', async t => {
  const { answer, change, home, records, store } = await fixture(t);
  change('team');
  await answer('First question');
  change('cx');
  await answer('Next question');
  change('team');
  await answer('Last question');
  const calls = records();
  assert.deepEqual(calls.map(r => [r.codex, r.resume, r.summary]),
    [[false, false, false], [false, true, true], [true, false, false], [true, true, true], [false, false, false]]);
  assert.equal(calls[1].session, calls[0].session);
  assert.equal(calls[3].session, calls[2].session);
  assert.match(calls[2].prompt, /Claude summary/);
  assert.match(calls[4].prompt, /Codex summary/);
  assert.equal(existsSync(path.join(home, 'projects')), false);
  assert.equal(store.readState().manager.tool, 'claude');
  assert.equal(store.readConversation().filter(m => m.who === 'you').length, 3);
});

test('a failed summary or a missing thread starts with a local recap. A signed-out start keeps the queue', async t => {
  const { answer, change, records, store } = await fixture(t);
  await answer('Previous request');
  await answer('missing-thread');
  assert.match(records().at(-1).prompt, /Local recap[\s\S]*Previous request/);
  process.env.BAD_SUMMARY = '1';
  change('team');
  await answer('Continue');
  assert.match(records().at(-1).prompt, /Local recap/);
  const count = records().length;
  process.env.SIGNED_OUT = '1';
  change('cx');
  await answer('Keep this');
  assert.equal(records().length, count);
  assert.equal(store.readPending()[0]?.text, 'Keep this');
  assert.equal(store.readConversation().filter(m => m.text === 'Keep this').length, 0);
});

test('a message during a command waits for its end, and an explicit interruption is kept for the next answer', async t => {
  const { start, answer, manager, store, wait, settled, records, home } = await fixture(t);
  start('wait-here');
  await wait(() => manager.chat.actions.length);
  const sent = manager.sendToManager('Further instruction');
  assert.equal(sent.midAnswer, true);
  await settled();
  assert.equal(readFileSync(path.join(home, 'finished'), 'utf8'), 'yes');
  assert.equal(records()[1].session, records()[0].session);
  assert.match(records()[1].prompt, /Further instruction/);
  assert.equal(store.readConversation().filter(m => m.text === 'Further instruction').length, 1);
  start('wait-here');
  await wait(() => manager.chat.actions.length);
  assert.ok(manager.interruptManager());
  await settled();
  assert.ok(store.readState().manager.interrupted);
  await answer('Next');
  assert.match(records().at(-1).prompt, /interrupted your previous answer/);
});

test('an explicit Codex usage limit preserves the original message until renewal without replaying a write', async t => {
  const { answer, manager, store, records, settled } = await fixture(t);
  await answer('test-limit');
  const state = store.readState();
  assert.equal(state.manager.cut.tool, 'codex');
  assert.equal(state.manager.cut.account, 'cx');
  assert.equal(state.manager.cut.items[0].text, 'test-limit');
  assert.equal(records().length, 1);
  state.manager.cut.until = new Date(Date.now() - 60000).toISOString();
  store.saveState(state);
  assert.equal(manager.deliverPending({ gather: () => 'Still here' }), true);
  await settled();
  assert.equal(records().length, 2);
  assert.equal(records()[1].session, records()[0].session);
  assert.equal(store.readState().manager.cut, undefined);
  assert.equal(store.readConversation().filter(m => m.text === 'test-limit').length, 1);
});

test('Claude can cover an exhausted Codex plan. An available Codex plan is never picked implicitly', async t => {
  const { manager, config, store, answer, change, records } = await fixture(t);
  const full = { seven_day: { used: 1, resets: new Date(Date.now() + 3600000).toISOString() } };
  assert.equal(manager.answerAccount(config, { usageOf: a => a.codex ? full : {} }).account.id, 'team');
  assert.equal(manager.answerAccount({ ...config, manager_account: 'team' }, { usageOf: a => a.codex ? {} : full }).account.id, 'team');
  await answer('Old forgotten request');
  manager.newConversation();
  await answer('Recent request');
  change('team');
  process.env.BAD_SUMMARY = '1';
  await answer('After reset');
  assert.doesNotMatch(records().at(-1).prompt, /Old forgotten request/);
  assert.match(records().at(-1).prompt, /Recent request/);
  assert.equal(store.readState().manager.tool, 'claude');
});

// A limit already known when a question arrives is different from a turn
// interrupted by a limit. No tool has seen these messages yet.
async function exhausted(t, { mixed = false } = {}) {
  const f = await fixture(t);
  const { config, store, load } = f;
  if (!mixed) {
    config.accounts = config.accounts.filter(a => a.kind === 'codex');
    delete config.default_account;
    (await load('config')).saveConfig(config);
  }
  const cx = (await load('accounts')).managerAccount(config);
  const until = new Date(Date.now() + 3600000).toISOString();
  const full = { status: 'rejected', updated: new Date().toISOString(), seven_day: { used: 1, resets: until, status: 'rejected' } };
  store.keepUsage(full, cx);
  const renew = () => store.keepUsage({ status: 'allowed', updated: new Date().toISOString(), seven_day: { used: 0.01, resets: until } }, cx);
  return { ...f, cx, until, full, renew };
}

test('a Codex-only manager queues before the first turn, keeps edits and delivers once after renewal', async t => {
  const { load, config, store, manager, records, until, renew, settled } = await exhausted(t);
  const { accountFor } = await load('switch');
  const { managerAccount } = await load('accounts');
  const choice = accountFor(managerAccount(config), { config });
  assert.equal(choice.spare, false, 'the implicit Claude account is not a spare');
  assert.equal(choice.account.id, 'cx');
  const first = manager.sendToManager('Before the edit');
  assert.ok(first.queued && first.position === 1 && first.waitingForUsage);
  const second = manager.sendToManager('Remove this');
  assert.equal(second.position, 2);
  assert.equal(manager.managerBusy(), false);
  assert.equal(manager.limitWait().before, true);
  assert.equal(manager.limitWait().until, until);
  assert.equal(manager.limitWait().window, 'seven_day');
  assert.equal(manager.chat.responding, false);
  assert.equal(manager.retryWait(), null);
  assert.equal(store.readState().manager?.cut, undefined);
  manager.editPending(first.id, 'Edited request');
  manager.removePending(second.id);
  const last = manager.sendToManager('Second request');
  assert.deepEqual(store.readPending().map(m => m.id), [first.id, last.id]);
  assert.equal(manager.deliverPending(), false);
  assert.equal(store.readConversation().length, 0);
  assert.equal(records().length, 0);
  renew();
  assert.equal(manager.deliverPending({ gather: () => 'After renewal' }), true);
  assert.equal(manager.deliverPending(), false);
  await settled();
  assert.equal(manager.deliverPending(), false);
  assert.equal(records().length, 1);
  assert.ok(records()[0].codex);
  assert.match(records()[0].prompt, /Edited request[\s\S]*Second request/);
  assert.doesNotMatch(records()[0].prompt, /Before the edit|Remove this|Your previous answer was cut off/);
  assert.deepEqual(store.readConversation().filter(m => m.who === 'you').map(m => m.text), ['Edited request', 'Second request']);
  assert.equal(manager.limitWait(), null);
  assert.deepEqual(store.readPending(), []);
});

test('the manager never hands a limited Codex question to an unavailable or ineligible spare', async t => {
  const { manager, config, load, store, folder, full, records, settled } = await exhausted(t, { mixed: true });
  const { logins, claudeInfo } = await load('claude');
  const { findAccount } = await load('accounts');
  const program = process.env.CHIEFMATE_CLAUDE;
  process.env.CHIEFMATE_CLAUDE = path.join(folder, 'missing.exe');
  assert.equal(manager.answerAccount(config).spare, false);
  process.env.CHIEFMATE_CLAUDE = program;
  claudeInfo.found = false;
  assert.equal(manager.answerAccount(config).spare, false);
  claudeInfo.found = true;
  logins.team = { signedOut: true, checked: new Date().toISOString() };
  assert.equal(manager.answerAccount(config).spare, false);
  logins.team = { checked: new Date().toISOString(), error: 'sign-in unknown' };
  assert.equal(manager.answerAccount(config).spare, false);
  logins.team = { checked: new Date().toISOString(), expires: new Date(Date.now() - 1000).toISOString() };
  assert.equal(manager.answerAccount(config).spare, false);
  logins.team = { checked: new Date().toISOString(), signedOut: false };
  const apiOnly = { ...config, accounts: [{ id: 'credit', kind: 'api' }, config.accounts[1]] };
  assert.equal(manager.answerAccount(apiOnly).spare, false);
  const team = findAccount(config, 'team');
  store.keepUsage(full, team);
  assert.ok(manager.sendToManager('A question with no spare').queued);
  assert.equal(manager.deliverPending(), false);
  assert.equal(records().length, 0);
  store.keepUsage({}, team);
  assert.equal(manager.deliverPending({ gather: () => 'Mixed accounts' }), true);
  await settled();
  assert.equal(records().length, 1);
  assert.equal(records()[0].codex, false);
  assert.equal(records()[0].home, team.configDir);
  assert.equal(store.readPending().length, 0);
  assert.equal(store.readConversation().filter(m => m.who === 'you').length, 1);
});

test('pending messages survive a restart at the usage limit and can be withdrawn', async t => {
  const { manager, store, until, records, renew } = await exhausted(t);
  const pending = { id: 'saved', queued: true, text: 'Kept on disk', at: new Date().toISOString() };
  store.savePending([pending]);
  assert.equal(manager.deliverPending(), false);
  assert.equal(manager.limitWait().until, until);
  assert.deepEqual(store.readPending(), [pending]);
  manager.removePending(pending.id);
  assert.equal(manager.limitWait(), null);
  renew();
  assert.equal(manager.deliverPending(), false);
  assert.equal(records().length, 0);
});

test('a fresh usage reading wakes the queue on its own and keeps the Codex thread', async t => {
  const { manager, config, store, load, cx, full, renew, answer, records, settled } = await exhausted(t);
  (await load('config')).saveConfig({ ...config, projects: {}, missions: {} });
  renew();
  await answer('First question');
  const thread = records()[0].session;
  store.keepUsage({ ...full, five_hour: full.seven_day, seven_day: null }, cx);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const queued = manager.sendToManager('Next question');
    assert.equal(queued.waitingForUsage, true);
    assert.equal(manager.limitWait().window, 'five_hour');
    t.mock.timers.tick(60000);
    assert.equal(manager.chat.responding, false);
    assert.equal(records().length, 1);
    renew();
    t.mock.timers.tick(60000);
    assert.equal(manager.chat.responding, true);
    assert.equal(manager.deliverPending(), false);
  } finally {
    t.mock.timers.reset();
  }
  await settled();
  assert.equal(records().length, 2);
  assert.equal(records()[1].session, thread);
  assert.equal(records()[1].resume, true);
  assert.match(records()[1].prompt, /Next question/);
  assert.equal(store.readPending().length, 0);
});
