// Tests of a live session's turn whose agent left a command running in the background (a local site for the owner to
// look at): Claude Code gives its answer but its process lives on, waiting for that command. The permission it was
// refused reaches the owner as a request at once, not when the process ends; the app shows the agent waiting, not at
// work; the owner's message, or an update, stops what was left running (the whole tree), with no error, and the agent
// hears of it in its next turn (CH-807). A stand-in Claude Code starts a stand-in site and records each turn's input.
// Everything is made up, in its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass
// again), else a temporary one.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-sessions-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, no GitHub
const temp = process.env.CHIEFMATE_DATA;
const work = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-sessions-work-'));
const calls = path.join(work, 'calls.jsonl');
// Claude Code: a message with "LINGER<command>" starts a site in the background, answers with that command refused,
// and stays alive for the site (as Claude Code waits for its background commands); "DENY<command>" answers with that
// command refused, "EDIT<file>" with an edit of that file refused; any other message only answers.
const fakeClaude = path.join(work, 'fake-claude.mjs');
writeFileSync(fakeClaude, [
  "import { appendFileSync, writeFileSync } from 'node:fs';",
  "import { spawn } from 'node:child_process';",
  'const args = process.argv.slice(2);',
  "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
  "let raw = '';",
  "process.stdin.on('data', d => { raw += d; });",
  "process.stdin.on('end', () => {",
  `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ session: process.env.CHIEFMATE_SESSION, prompt: raw }) + '\\n');`,
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
  '  const linger = /LINGER<([^>]*)>/.exec(raw);',
  '  if (!linger) {',
  '    const deny = /DENY<([^>]*)>/.exec(raw);',
  '    const edit = /EDIT<([^>]*)>/.exec(raw);',
  "    const denials = deny ? [{ tool_name: 'Bash', tool_use_id: 'deny-' + process.pid, tool_input: { command: deny[1] } }]",
  "      : edit ? [{ tool_name: 'Edit', tool_use_id: 'edit-' + process.pid, tool_input: { file_path: edit[1], old_string: 'a', new_string: 'b' } }] : [];",
  "    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } });",
  "    say({ type: 'result', subtype: 'success', result: 'Done.', session_id: id, num_turns: 1, permission_denials: denials });",
  '    return;',
  '  }',
  "  const site = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
  `  writeFileSync(${JSON.stringify(path.join(work, 'site-'))} + process.env.CHIEFMATE_SESSION, String(site.pid));`,
  "  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'bg-1', name: 'Bash', input: { command: 'npm run dev', run_in_background: true } }] } });",
  "  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'bg-1', content: 'Command running in background' }] } });",
  "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'The site is up.' }] } });",
  "  say({ type: 'result', subtype: 'success', result: 'The site is up.', session_id: id, num_turns: 1, permission_denials: [{ tool_name: 'Bash', tool_use_id: 'deny-' + process.pid, tool_input: { command: linger[1] } }] });",
  '  setInterval(() => {}, 1000);',
  '});',
].join('\n'));
process.env.CHIEFMATE_CLAUDE = fakeClaude;
// Codex: it records its arguments, warns about the guard's flag as Codex does, and for "RUN<command>" (or the command
// the owner allowed) asks its guard (hooks.PreToolUse, as Codex runs it: through a shell, the call on standard input)
// before it "runs" the command.
const fakeCodex = path.join(work, 'fake-codex.mjs');
writeFileSync(fakeCodex, [
  "import { appendFileSync } from 'node:fs';",
  "import { spawnSync } from 'node:child_process';",
  'const args = process.argv.slice(2);',
  "if (args[0] === 'login') process.exit(0);",
  "let raw = '';",
  "process.stdin.on('data', d => { raw += d; });",
  "process.stdin.on('end', () => {",
  `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ session: process.env.CHIEFMATE_SESSION, prompt: raw, args, git: process.env.GIT_ASKPASS ?? null }) + '\\n');`,
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  say({ type: 'thread.started', thread_id: 'thread-' + process.env.CHIEFMATE_SESSION });",
  "  say({ type: 'item.completed', item: { id: 'w', type: 'error', message: '`--dangerously-bypass-hook-trust` is enabled. Enabled hooks may run without review for this invocation.' } });",
  // the command refused before, once the owner allowed it: run again, as the agent is told to
  "  const run = /RUN<([^>]*)>/.exec(raw) ?? /allowed this in the Chiefmate app: Run: (.*?)\\. You may do it now/.exec(raw);",
  '  if (run) {',
  "    const hooks = args.find(a => a.startsWith('hooks.PreToolUse='));",
  '    const command = hooks ? JSON.parse(/command = ("(?:[^"\\\\]|\\\\.)*")/.exec(hooks)[1]) : null;',
  "    const call = { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: run[1] }, tool_use_id: 'use-' + process.pid, cwd: process.cwd() };",
  "    const r = command ? spawnSync(command, { shell: true, input: JSON.stringify(call), encoding: 'utf8' }) : { status: 0 };",
  "    say({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: r.status === 2 ? 'Refused: ' + r.stderr.trim() : 'Ran it.' } });",
  "  } else say({ type: 'item.completed', item: { id: 'm', type: 'agent_message', text: 'Done.' } });",
  "  say({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } });",
  '});',
].join('\n'));
process.env.CHIEFMATE_CODEX = fakeCodex;
process.env.CODEX_HOME = path.join(work, 'codex-home');

const sessions = await import('../src/sessions.mjs');

after(() => {
  removeTestFolder(work);
  if (own) removeTestFolder(temp);
});

let count = Number(String(Date.now()).slice(-8));
const folder = path.join(temp, 'sessions');
mkdirSync(folder, { recursive: true });
/** A live session's record in the app, as Chiefmate keeps it (made up). */
function session(fields = {}) {
  const s = { id: `2026-12-11-2100-project-acme-work-${++count}`, name: `Acme ${count}`, tool: 'claude', mode: 'app', status: 'open', project: 'acme', cwd: work, started: new Date().toISOString(), toolSession: randomUUID(), turns: 0, model: 'm', ...fields };
  writeFileSync(path.join(folder, `${s.id}.json`), JSON.stringify(s));
  return s;
}
const turnsOf = sid => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.session === sid) : []);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, what, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (check()) return;
  assert.fail(`timed out waiting for ${what}`);
}
const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sitePid = sid => Number(readFileSync(path.join(work, `site-${sid}`), 'utf8'));
const openAsks = sid => (sessions.readSession(sid)?.requests ?? []).filter(r => r.kind === 'permission' && r.status === 'open');
const notes = sid => sessions.sessionHistory(sid).items.filter(e => e.kind === 'note').map(e => e.text);
const state = sid => sessions.sessionsState({ owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme' } } }).open.find(x => x.id === sid);
/** A session whose turn answered with "gh pr merge" refused while its site goes on in the background. */
async function lingering() {
  const s = session();
  sessions.sayToSession(s.id, 'Start the site and merge. LINGER<git push origin x && gh pr merge 5>');
  await until(() => existsSync(path.join(work, `site-${s.id}`)) && sessions.turnOf(s.id)?.background, 'the answer of the turn');
  return s;
}

test('a turn that answered with a refusal while its site runs on: the card is there at once, and the agent waits, not at work', async () => {
  const s = await lingering();
  await until(() => openAsks(s.id).length, 'the permission request');
  const [ask] = openAsks(s.id);
  assert.equal(ask.rule, 'Bash(git push:*)');
  assert.ok(ask.rules.includes('Bash(gh pr merge:*)'), `the request does not cover the merge: ${JSON.stringify(ask.rules)}`);
  assert.ok(alive(sitePid(s.id)), 'the site was stopped without anyone asking');
  assert.ok(sessions.turnOf(s.id), 'the turn is no longer known while its process lives on');
  assert.equal(state(s.id)?.phase, 'permission', 'the app shows the agent at work while it only waits for the owner');
  assert.equal(sessions.sessionTurnsGoingOn(), false, 'a turn that answered still counts as going on (it would hold an update or a restart)');
  sessions.interruptSession(s.id);
  await until(() => !sessions.turnOf(s.id), 'the end of the turn');
});

test("the owner's message stops what was left running, with no error, and the agent hears of it in its next turn", async () => {
  const s = await lingering();
  const pid = sitePid(s.id);
  sessions.sayToSession(s.id, 'No merge: only the pull request.');
  await until(() => turnsOf(s.id).length === 2 && !sessions.turnOf(s.id), 'the next turn');
  assert.equal(alive(pid), false, 'the site the agent left running was not stopped');
  const next = turnsOf(s.id)[1].prompt;
  assert.ok(next.includes('No merge: only the pull request.'), `the message did not reach the agent: ${next}`);
  assert.ok(next.includes('what you left running in the background was still running (started in that turn: npm run dev)'), `the agent is not told what was stopped: ${next}`);
  assert.ok(!notes(s.id).some(n => /error/i.test(n)), `the stop shows as an error: ${notes(s.id).join(' | ')}`);
  assert.ok(notes(s.id).some(n => n.includes('npm run dev') && n.includes('so that your message reaches it')), `the owner is not told what was stopped: ${notes(s.id).join(' | ')}`);
  const asks = (sessions.readSession(s.id).requests ?? []).filter(r => r.kind === 'permission');
  assert.equal(asks.length, 1, 'the refusal became two requests (one at the answer, one at the end of the process)');
  assert.equal(sessions.readSession(s.id).leftRunning, null, 'the stop is told again in a later turn');
});

test('an update stops what a turn that answered left running: nothing to carry on after the restart', async () => {
  const s = await lingering();
  const pid = sitePid(s.id);
  assert.deepEqual(sessions.pauseSessionTurns('update'), [], 'a turn that answered is counted as paused, to carry on after the restart');
  assert.equal(sessions.sessionTurnsGoingOn(), true, 'the update may restart before the stopped turn ended');
  await until(() => !sessions.turnOf(s.id), 'the end of the turn');
  assert.equal(alive(pid), false, 'the site the agent left running was not stopped for the update');
  const record = sessions.readSession(s.id);
  assert.equal(record.paused ?? null, null, 'a turn that had answered is carried on after the restart');
  assert.equal(record.leftRunning?.why, 'update');
  assert.equal(record.lastTurn?.ok, true);
  assert.equal(turnsOf(s.id).length, 1, 'a turn started with no message');
});

/** Sends a message and waits for the end of the turn it starts. */
async function turn(sid, text) {
  const before = turnsOf(sid).length;
  sessions.sayToSession(sid, text);
  await until(() => turnsOf(sid).length > before && !sessions.turnOf(sid), 'the end of the turn');
}
const asks = sid => (sessions.readSession(sid).requests ?? []).filter(r => r.kind === 'permission');
const refusedNotes = sid => notes(sid).filter(n => n.includes('no permission given in the app releases it'));

test('a card asks for the part of a command not allowed yet, and says it: the merge, not the push allowed before', async () => {
  const s = session({ allowed: ['Bash(git push:*)', 'Bash(gh pr create:*)'] });
  await turn(s.id, 'Publish it. DENY<git push origin x && gh pr create --fill && gh pr merge 5>');
  const [ask] = asks(s.id);
  assert.equal(ask?.rule, 'Bash(gh pr merge:*)', `the card asks for a rule already allowed: ${ask?.rule}`);
  assert.deepEqual(ask.rules, ['Bash(git push:*)', 'Bash(gh pr create:*)', 'Bash(gh pr merge:*)'], 'a yes must let the whole command run again');
  assert.match(ask.explain.summary, /^Merge /, `the card does not say it is about the merge: ${ask.explain.summary}`);
  assert.doesNotMatch(ask.explain.summary, /Send the commits/, 'the card describes the push already allowed');
  assert.match(ask.what, /^Run: git push origin x && gh pr create/, `the request reads as done when it was not: ${ask.what}`);
  assert.equal(asks(s.id).length, 1);
});

test('what no permission in the app would release is a note, once, never a card: an edit in .claude, a command already allowed', async () => {
  const s = session({ allowed: ['Bash(git push:*)'] });
  await turn(s.id, `Note the rule. EDIT<${path.join(work, '.claude', 'skills', 'x', 'SKILL.md')}>`);
  assert.equal(asks(s.id).length, 0, 'an edit Claude Code refuses by itself became a card that Allow cannot release');
  const [said] = refusedNotes(s.id);
  assert.ok(said?.includes(`Edit ${path.join('.claude', 'skills', 'x', 'SKILL.md')}`), `the note does not say what was refused: ${said}`);
  assert.equal(refusedNotes(s.id).length, 1, 'the refusal is told twice (as it came and as the process ended)');
  await turn(s.id, 'Push it. DENY<git push origin x>');
  assert.equal(asks(s.id).length, 0, 'a push already allowed, refused anyway, became a card');
  assert.equal(refusedNotes(s.id).length, 2);
  assert.ok(refusedNotes(s.id)[1].includes('Run: git push origin x'));
  // The agent reads the note with its next turn.
  await turn(s.id, 'Go on.');
  assert.ok(turnsOf(s.id).at(-1).prompt.includes('no permission given in the app releases it'), "the agent is not told that the app can't release it");
});

test('Codex conversations run without the sandbox on every turn, older ones too, with the guard still holding a push; the agent in charge stays in it', async () => {
  const config = { sessions: { review: { tool: 'codex', cwd: work } } };
  const s = await sessions.openSession('review', { config });
  assert.equal(s.codexAutoReview, true);
  await turn(s.id, 'Check temporary files.');
  await turn(s.id, 'RUN<git push origin example>');
  const [first, second] = turnsOf(s.id);
  assert.equal(first.args[0], 'exec');
  assert.deepEqual(second.args.slice(0, 2), ['exec', 'resume']);
  for (const { args } of [first, second]) {
    assert.deepEqual(args.filter(a => a.startsWith('approval_policy=')), ['approval_policy="never"']);
    assert.ok(!args.some(a => a.startsWith('approvals_reviewer=')), 'Codex reviews commands it has no sandbox for');
    assert.ok(args.includes('sandbox_mode="danger-full-access"'), 'the conversation is still in the sandbox');
    assert.ok(!args.some(a => /^(windows\.sandbox|sandbox_workspace_write\.)/.test(a)), 'a sandbox setting with no sandbox');
    assert.ok(args.some(a => a.startsWith('hooks.PreToolUse=')), 'no guard without the sandbox');
    assert.ok(!args.includes('--approve-for-me'));
  }
  assert.equal(asks(s.id)[0]?.rule, 'Bash(git push:*)');
  assert.equal(asks(s.id)[0]?.status, 'open');
  assert.deepEqual(sessions.readSession(s.id).allowed, []);
  await sessions.endSession(s.id);

  const profile = { tool: 'codex' };
  const options = { guardFile: 'guard.json', windows: 'elevated' };
  for (const old of [{}, { toolSession: 'old', turns: 2 }, { ...s, readOnlyCopy: true }]) {
    const args = sessions.codexArgs({ ...profile, cwd: work, ...old }, [], null, options);
    assert.ok(args.includes('approval_policy="never"') && args.includes('sandbox_mode="danger-full-access"'));
    assert.ok(!args.some(a => a.startsWith('approvals_reviewer=')));
    const told = args.find(a => a.startsWith('developer_instructions=')) ?? '';
    assert.match(told, /without Codex’s sandbox/, 'the agent is not told it runs on the owner’s account');
    assert.doesNotMatch(told, /Codex may review commands|dedicated account/);
  }
  // The agent in charge, and a turn with no guard, stay in the sandbox: nothing then holds what publishes.
  for (const [kept, given] of [[{ ...s, charge: true }, options], [s, { windows: 'elevated' }]]) {
    const args = sessions.codexArgs({ ...profile, cwd: work, ...kept }, [], null, given);
    assert.ok(args.includes('approval_policy="never"') && args.includes('sandbox_mode="workspace-write"') && args.includes('windows.sandbox="elevated"'));
    assert.ok(!args.some(a => a.startsWith('approvals_reviewer=')));
  }
  assert.deepEqual(sessions.newCodexSession(profile, { copy: true }), {});
  assert.deepEqual(sessions.newCodexSession({ ...profile, charge: true }, {}), {});
  assert.deepEqual(sessions.newCodexSession({ tool: 'claude' }, {}), {});
  assert.ok(sessions.codexArgs(s).includes('approval_policy="never"'));
  assert.ok(!sessions.sessionArgs(s, config, '', {}).some(a => a.startsWith('approval')));
});

test("a live session on Codex: its guard holds a push for the owner's card, a yes lets the same command run, and Codex's warning is no failure", async () => {
  const s = session({ tool: 'codex', toolSession: null, model: 'gpt-x' });
  await turn(s.id, 'Publish it. RUN<cd site && git -C . push origin x>');
  const { args, git } = turnsOf(s.id).at(-1);
  const setting = key => args.find((a, i) => args[i - 1] === '-c' && a.startsWith(`${key}=`))?.slice(key.length + 1);
  assert.ok(args.includes('--ignore-user-config'), "Codex ran with the owner's own configuration");
  assert.equal(setting('sandbox_mode'), '"danger-full-access"', 'the conversation is still in the sandbox: no network limit, no Docker');
  assert.equal(setting('sandbox_workspace_write.network_access'), undefined);
  assert.equal(setting('shell_environment_policy.set'), undefined, "its git can't push even when the owner allows it");
  assert.match(setting('developer_instructions') ?? '', /are refused until \S+ allows them in the app, on a card/, 'the agent is not told of the card');
  assert.equal(args[args.indexOf('-m') + 1], 'gpt-x');
  if (process.platform === 'win32') assert.match(git ?? '', /codexaskpass\.mjs$/, "git without GitHub's sign-in in Codex's sandbox");
  else assert.equal(git, null);
  const [ask] = asks(s.id);
  assert.equal(ask?.rule, 'Bash(git push:*)', `the push held by the guard reached no card: ${ask?.rule}`);
  assert.match(sessions.sessionHistory(s.id).items.filter(e => e.kind === 'say').at(-1)?.text ?? '', /^Refused: Refused by Chiefmate until \S+ allows it/);
  assert.ok(!sessions.sessionHistory(s.id).items.some(e => e.failed && /hook-trust/.test(e.text ?? '')), "Codex's warning about the guard's flag shown as a failure");
  sessions.answerPermission(s.id, ask.id, true);
  await until(() => turnsOf(s.id).length === 2 && !sessions.turnOf(s.id), 'the turn after the yes');
  assert.equal(sessions.sessionHistory(s.id).items.filter(e => e.kind === 'say').at(-1)?.text, 'Ran it.', 'the guard still held the push the owner allowed');
  assert.deepEqual(turnsOf(s.id).at(-1).args.slice(0, 2), ['exec', 'resume'], 'the second turn started a new Codex conversation');
  assert.equal(openAsks(s.id).length, 0);
});

// One synthetic installation per limit test. Never read the user's Codex
// history or use their accounts, settings, work folders or manager.
async function limitedChat(t) {
  const app = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-live-usage-'));
  const root = fileURLToPath(new URL('../', import.meta.url));
  for (const name of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, name), path.join(app, name), { recursive: true });
  const project = path.join(app, 'project');
  const home = path.join(app, 'codex');
  const program = path.join(app, 'program.mjs');
  const events = path.join(app, 'calls');
  for (const dir of [project, home]) mkdirSync(dir);
  const before = { CHIEFMATE_DATA: temp, CHIEFMATE_CODEX: fakeCodex, CODEX_HOME: process.env.CODEX_HOME };
  Object.assign(process.env, { CHIEFMATE_DATA: path.join(app, 'records'), CHIEFMATE_CODEX: program, CODEX_HOME: home });
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(app, { recursive: true, force: true, maxRetries: 5 });
  });
  writeFileSync(program, `
    import { appendFileSync } from 'node:fs';
    if (process.argv[2] === 'login') process.exit(0);
    let prompt = '';
    for await (const chunk of process.stdin) prompt += chunk;
    appendFileSync(${JSON.stringify(events)}, JSON.stringify({ prompt, args: process.argv.slice(2) }) + '\\n');
    const say = e => console.log(JSON.stringify(e));
    say({ type: 'thread.started', thread_id: 'thread-live' });
    if (prompt.includes('REJECT-AFTER-WORK')) say({type:'item.completed', item:{type:'command_execution',command:'sample',exit_code:0}});
    if (prompt.includes('REJECT-')) {
      say({ type: 'turn.failed', error: { message: 'You have hit your usage limit' } });
      process.exitCode = 1;
    } else {
      say({ type: 'item.completed', item: { type: 'agent_message', text: 'Done.' } });
      say({ type: 'turn.completed' });
    }
  `);
  const load = name => import(pathToFileURL(path.join(app, 'src', name + '.mjs')).href);
  const config = { owner: 'Test', quick_model: false, manager_updates: false, accounts: [{ id: 'cx', kind: 'codex', config_dir: home }],
    projects: { demo: { name: 'Demo', account: 'cx', deliver: 'local', local_clone: project } }, missions: {},
    limits: { pause_at_5h_window: 0.8, pause_at_plan_week: 0.9 } };
  (await load('config')).saveConfig(config);
  const live = await load('sessions');
  const { openWork } = await load('worknow');
  const { keepUsage } = await load('store');
  const cx = (await load('accounts')).codexAccount(config);
  const future = new Date(Date.now() + 3600000).toISOString();
  const usage = (used, window = 'seven_day', resets = future) => keepUsage({
    updated: new Date().toISOString(), status: used >= 1 ? 'rejected' : 'allowed',
    [window]: { used, resets, status: used >= 1 ? 'rejected' : 'allowed' },
  }, cx);
  const open = () => openWork('demo', { config, tool: 'codex' });
  const calls = () => existsSync(events) ? readFileSync(events, 'utf8').trim().split('\n').map(JSON.parse) : [];
  const settle = async id => until(() => !live.turnOf(id), 'the Codex turn to finish', 30000);
  return { app, live, config, open, calls, usage, settle, future, program, home };
}

test('a full Codex week holds Work now before the first turn and resumes the queue exactly once', async t => {
  const { live, config, open, calls, usage, settle, future } = await limitedChat(t);
  usage(1);
  const s = await open();
  await settle(s.id);
  assert.equal(calls().length, 0, 'a known limit must not start a model call');
  assert.equal(live.readSession(s.id).usageWait.until, future);
  assert.equal(live.sessionsState(config).open.find(x => x.id === s.id).phase, 'usage');
  assert.equal(live.sessionTurnsGoingOn(), false);
  const one = live.sayToSession(s.id, 'FIRST-REQUEST');
  const two = live.sayToSession(s.id, 'REMOVE-THIS');
  assert.ok(one.queued && one.usageWait);
  live.removeQueued(s.id, two.id);
  live.sayToSession(s.id, 'NEXT-REQUEST');
  live.resumeSessions();
  assert.equal(live.sessionHistory(s.id).items.filter(e => e.kind === 'owner').length, 0);
  assert.equal(calls().length, 0);
  usage(0.95); // Over the crew's preventive threshold, still available for the owner.
  live.resumeSessions();
  assert.equal(live.deliverSession(s.id), false);
  await settle(s.id);
  assert.equal(calls().length, 1);
  assert.match(calls()[0].prompt, /FIRST-REQUEST[\s\S]*NEXT-REQUEST/);
  assert.doesNotMatch(calls()[0].prompt, /REMOVE-THIS/);
  assert.equal(live.readSession(s.id).tool, 'codex');
  assert.ok(!live.readSession(s.id).usageWait);
  assert.equal(live.sessionHistory(s.id).items.filter(e => e.id === one.id).length, 1);
});

test('a full five-hour window holds an existing thread, removal or closing cancels its wait', async t => {
  const { live, open, calls, usage, settle } = await limitedChat(t);
  usage(1, 'five_hour', new Date(Date.now() - 60000).toISOString());
  const s = await open();
  await settle(s.id);
  assert.equal(calls().length, 1);
  usage(1, 'five_hour');
  const one = live.sayToSession(s.id, 'Never deliver');
  assert.equal(one.usageWait.window, 'five_hour');
  live.removeQueued(s.id, one.id);
  assert.ok(!live.readSession(s.id).usageWait);
  live.sayToSession(s.id, 'Continue once');
  usage(0.93, 'five_hour');
  live.resumeSessions();
  await settle(s.id);
  assert.equal(calls().length, 2);
  assert.ok(calls()[1].args.includes('resume') && calls()[1].args.includes('thread-live'));
  assert.doesNotMatch(calls()[1].prompt, /Never deliver/);
  usage(1);
  live.sayToSession(s.id, 'Closing now');
  await live.endSession(s.id, { fresh: true });
  usage(0);
  live.resumeSessions();
  assert.equal(calls().length, 2);
  assert.ok(!live.readSession(s.id).usageWait);
});

test('a refusal before activity waits for fresh usage and never records or retries a message twice', async t => {
  const { live, open, usage, settle, calls } = await limitedChat(t);
  usage(0.3);
  const s = await open();
  await settle(s.id);
  const item = live.sayToSession(s.id, 'REJECT-FIRST');
  await settle(s.id);
  const waiting = live.readSession(s.id);
  assert.ok(waiting.usageWait.rejected);
  assert.equal(waiting.queue[0].id, item.id);
  assert.equal(waiting.working, null);
  assert.equal(waiting.turns, 1);
  assert.equal(live.deliverSession(s.id), false, 'the reading before the refusal is stale');
  assert.equal(calls().length, 2);
  await sleep(5);
  usage(0.05);
  live.resumeSessions();
  await settle(s.id);
  assert.equal(calls().length, 3);
  assert.ok(calls()[2].args.includes('thread-live'));
  assert.equal(live.sessionHistory(s.id).items.filter(e => e.id === item.id).length, 1);
  assert.equal(live.deliverSession(s.id), false, 'a second refusal must not loop');
  assert.equal(live.readSession(s.id).lastTurn.ok, false);
});

test('a limit after a completed command cannot cause an automatic replay', async t => {
  const { live, open, usage, settle, calls } = await limitedChat(t);
  const s = await open();
  await settle(s.id);
  live.sayToSession(s.id, 'REJECT-AFTER-WORK');
  await settle(s.id);
  assert.equal(live.readSession(s.id).lastTurn.ok, false);
  assert.ok(!live.readSession(s.id).usageWait);
  assert.match(live.sessionHistory(s.id).items.at(-1).text, /not sent again/);
  usage(0.01);
  live.resumeSessions();
  assert.equal(live.deliverSession(s.id), false);
  assert.equal(calls().length, 2);
  live.sayToSession(s.id, 'Check the result');
  await settle(s.id);
  assert.match(calls()[2].prompt, /Check what already took effect/);
  assert.doesNotMatch(calls()[2].prompt, /REJECT-AFTER-WORK/);
});

test('newer Codex readings override the saved usage and the later reset wins', async t => {
  const { live, open, usage, settle, calls, home } = await limitedChat(t);
  usage(1);
  const dir = path.join(home, 'sessions', '2026', '12', '19');
  mkdirSync(dir, { recursive: true });
  const stamp = Date.now() + 1000;
  const reading = (at, percent) => {
    const window = (minutes, seconds) => ({ window_minutes: minutes, used_percent: percent, resets_at: Math.floor(at / 1000) + seconds });
    const event = { timestamp: new Date(at).toISOString(), payload: { rate_limits: { primary: window(300, 400), secondary: window(10080, 5000) } } };
    writeFileSync(path.join(dir, 'rollout-' + at + '.jsonl'), JSON.stringify(event) + '\n');
  };
  reading(stamp, 100);
  const s = await open();
  assert.equal(live.readSession(s.id).usageWait.window, 'seven_day');
  assert.equal(live.deliverSession(s.id), false);
  reading(stamp + 1000, 50);
  live.resumeSessions();
  await settle(s.id);
  assert.equal(calls().length, 1);
  assert.equal(live.readSession(s.id).lastTurn.ok, true);
});

test('work turns keep separate test paths, report leftover drafts once and preserve the final notes', async () => {
  const { testFolders } = await import('../src/livework.mjs');
  const a = session({ tool: 'codex', toolSession: null, work: {} });
  const b = session({ work: {} });
  const { drafts, final } = testFolders(a.id);
  const directory = path.join(work, drafts);
  const notesFile = path.join(work, final, 'notes.md');
  mkdirSync(directory, { recursive: true });
  mkdirSync(path.dirname(notesFile), { recursive: true });
  writeFileSync(notesFile, 'Ready');
  writeFileSync(path.join(directory, 'first.log'), 'temporary');
  await Promise.all([turn(a.id, 'Check one'), turn(b.id, 'Check two')]);
  assert.ok(turnsOf(a.id)[0].prompt.includes(drafts));
  assert.ok(turnsOf(b.id)[0].prompt.includes(testFolders(b.id).drafts));
  assert.ok(!turnsOf(b.id)[0].prompt.includes(drafts));
  assert.equal(notes(a.id).filter(n => n.includes(drafts)).length, 1);
  assert.ok(!notes(b.id).some(n => n.includes(drafts)));
  await turn(a.id, 'Continue');
  assert.equal(notes(a.id).filter(n => n.includes(drafts)).length, 1);
  rmSync(path.join(directory, 'first.log'));
  await turn(a.id, 'Check again');
  assert.equal(sessions.readSession(a.id).testFiles, undefined);
  assert.equal(readFileSync(notesFile, 'utf8'), 'Ready');
});

test('a live Codex turn reports Git write denials even if a following command succeeds', () => {
  const result = (command, output, code = 0) => sessions.codexItem({
    type: 'item.completed', item: { type: 'command_execution', command, aggregated_output: output, exit_code: code },
  }, work);
  for (const line of [
    "fatal: Unable to create 'C:/a private folder/.git/index.lock': Permission denied",
    "error: cannot open '.git/FETCH_HEAD': Permission denied",
    "error: cannot lock ref 'refs/remotes/origin/test': Unable to create 'C:/a private folder/.git/refs/remotes/origin/test.lock': Permission denied",
    'error: insufficient permission for adding an object to repository database C:/a private folder/.git/objects',
  ]) {
    const event = result('git fetch origin\ngit log -1', 'output\r\n' + line + '\r\nok');
    assert.ok(event?.failed);
    assert.match(event.text, /Git could not write/);
    assert.doesNotMatch(event.text, /private folder/);
    assert.equal(result('Get-Content log.txt', line), null);
  }
  assert.equal(result('git add file', 'Permission denied'), null);
  assert.equal(result('git add file', "fatal: Unable to create '.git/index.lock': File exists"), null);
  assert.equal(result('git add file', "fatal: Unable to create 'C:/tmp/index.lock': Permission denied"), null);
  assert.match(result('git status', 'Unknown error', 1).text, /Unknown error/);
});

test("a Codex session's git on Windows, GitHub's sign-in as git asks for it, the folders it writes and its model and level", () => {
  assert.deepEqual(sessions.codexGitEnvironment('C:/d/s1.signin', {}, 'linux'), {});
  const env = sessions.codexGitEnvironment('C:/d/s1.signin', { GIT_CONFIG_COUNT: '1' }, 'win32');
  assert.deepEqual(Object.entries(env).filter(([k]) => k !== 'GIT_ASKPASS'), [
    ['GIT_CONFIG_COUNT', '3'], ['GIT_CONFIG_KEY_1', 'http.sslBackend'], ['GIT_CONFIG_VALUE_1', 'openssl'], ['GIT_CONFIG_KEY_2', 'credential.helper'],
    ['GIT_CONFIG_VALUE_2', ''], ['GIT_TERMINAL_PROMPT', '0'], ['CHIEFMATE_GIT_SIGNIN', 'C:/d/s1.signin'],
  ], "a setting given before was overwritten, or one is missing");
  assert.match(env.GIT_ASKPASS, /\/src\/codexaskpass\.mjs$/);
  // as git runs it: the question its only argument; GitHub only
  const signin = path.join(work, 'x.signin');
  writeFileSync(signin, 'tok-1\n');
  const ask = question => spawnSync(process.execPath, [env.GIT_ASKPASS, question], { env: { ...process.env, CHIEFMATE_GIT_SIGNIN: signin }, encoding: 'utf8' });
  assert.equal(ask("Username for 'https://github.com': ").stdout, 'x-access-token\n');
  assert.equal(ask("Password for 'https://x-access-token@github.com': ").stdout, 'tok-1\n');
  const elsewhere = ask("Password for 'https://x@example.com': ");
  assert.deepEqual([elsewhere.status, elsewhere.stdout], [1, ''], 'the sign-in given to another site');
  rmSync(signin);
  assert.equal(ask("Password for 'https://x-access-token@github.com': ").status, 1, 'no sign-in, and git not told');
  // its folders: the repository's .git and the project's documentation in the owner's own clone of the library
  const repo = path.join(work, 'repo');
  const lib = path.join(work, 'lib');
  mkdirSync(path.join(lib, 'docs'), { recursive: true });
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  const config = { owner: 'Lia', library: { lib: { local_clone: lib } }, projects: { acme: { name: 'Acme', docs: 'lib/docs', local_clone: repo } } };
  const slash = p => p.replaceAll('\\', '/');
  assert.deepEqual(sessions.codexWritable(config, { project: 'acme', cwd: repo }).map(p => p.toLowerCase()), [slash(path.join(repo, '.git')), slash(path.join(lib, 'docs'))].map(p => p.toLowerCase()));
  assert.deepEqual(sessions.codexWritable({ owner: 'Lia', projects: {} }, { cwd: work }), [], 'a folder with no repository nor project');
  // its model and level: the session's model, else the Codex account's; the account's level
  const codex = { accounts: [{ id: 'codex', name: 'Codex', kind: 'codex', model: 'gpt-a', effort: 'high' }] };
  assert.deepEqual(sessions.codexTurnLevels(codex, {}), { model: 'gpt-a', effort: 'high' });
  assert.deepEqual(sessions.codexTurnLevels(codex, { model: 'gpt-x' }), { model: 'gpt-x', effort: 'high' });
  assert.deepEqual(sessions.codexTurnLevels({ accounts: [] }, {}), { model: null, effort: null });
});

test('Git and gh share one temporary sign-in per dedicated sandbox turn, with no token in the environment', () => {
  const token = 'a-made-up-token';
  const a = sessions.turnSignin('one', 'elevated', token);
  const b = sessions.turnSignin('two', 'elevated', '');
  try {
    const env = sessions.codexGitEnvironment(a.file, {}, 'win32');
    assert.equal(path.dirname(a.file), env.GH_CONFIG_DIR);
    assert.equal(env.CHIEFMATE_GIT_SIGNIN, path.join(env.GH_CONFIG_DIR, 'hosts.yml'));
    assert.equal(JSON.stringify(env).includes(token), false);
    assert.equal(JSON.parse(readFileSync(a.file, 'utf8'))['github.com'].oauth_token, token);
    assert.equal(readFileSync(path.join(env.GH_CONFIG_DIR, 'config.yml'), 'utf8').trim(), 'version: 1');
    assert.notEqual(path.dirname(b.file), env.GH_CONFIG_DIR);
    assert.equal(existsSync(b.file), false);
    const ask = host => spawnSync(process.execPath, [env.GIT_ASKPASS, "Password for 'https://x@" + host + "': "], { env: { ...process.env, ...env }, encoding: 'utf8' });
    assert.equal(ask('github.com').stdout.trim(), token);
    assert.equal(ask('github.com.example.com').status, 1);
    a.close();
    assert.equal(existsSync(env.GH_CONFIG_DIR), false);
    assert.equal(ask('github.com').status, 1);
  } finally {
    a.close();
    b.close();
  }
});

// ---------- The opening and the standing instructions ----------

test("an opening that asks nothing ends saying so (defect: the agent answered with a question in the owner's words, then took it as the owner's)", () => {
  const config = { owner: 'Lia', language: 'en', projects: { site: { name: 'Site', about: 'A site.', local_clone: work } } };
  const { prompt } = sessions.planSession(config, 'project-site-claude');
  assert.ok(prompt.blocksGiven);
  assert.ok(prompt.text.endsWith(sessions.waitLine(config)), prompt.text);
  assert.match(sessions.waitLine(config), /answer only that you are ready, in one short line, and wait for theirs\. Never write a message in Lia's place, nor guess what they will ask\.$/);
  // A prompt written in the app, or a profile of the settings, keeps its own end.
  assert.equal(sessions.planSession(config, 'project-site-claude', { prompt: 'Review the page.' }).prompt.text, 'Review the page.');
  const told = { ...config, sessions: { review: { project: 'site', tool: 'claude', instructions: 'Review the home page.' } } };
  assert.ok(!sessions.planSession(told, 'review').prompt.text.includes('## Now'));
});

test("a live session's standing instructions say how to give the owner a file of this computer", () => {
  const config = { owner: 'Lia', port: 4747, projects: { book: { name: 'Book', returns: { files: ['Main.docx'] } } } };
  const text = sessions.managerSystem(config, { id: 's-book', project: 'book' });
  assert.ok(text.includes('## Files for Lia\n\nTo give Lia a file of this computer') && text.includes('`Main.docx`'), text);
  assert.ok(!sessions.managerSystem(config, { id: 's-none', project: null }).includes('gives back'));
});

test("a session's browser: Claude Code's agent ends its turn for a sign-in, Codex's waits in the same turn reading only the tabs", () => {
  const config = { owner: 'Lia', projects: { site: { name: 'Site' } } };
  const mcp = { servers: { browser: { command: 'npx', args: ['@playwright/mcp@latest'] } } };
  const claude = sessions.appInstructions(config, { id: 's-claude', project: 'site', tool: 'claude' }, mcp);
  assert.match(claude, /stays open when your turn ends/);
  assert.match(claude, /say so and end your turn/);
  assert.ok(!claude.includes('Start-Sleep'), claude);
  // Codex ends the browser with its turn, and the owner's messages reach it only then (src/browserhost.mjs).
  const codex = sessions.appInstructions(config, { id: 's-codex', project: 'site', tool: 'codex' }, mcp, { standing: false });
  assert.match(codex, /closes when your turn ends: Codex ends it with the turn/);
  assert.match(codex, /don't end your turn/);
  assert.ok(codex.includes(`up to ${sessions.SIGNIN_WAIT_MINUTES} minutes`), codex);
  assert.match(codex, /browser_tabs, which shows only each tab's address and title/);
  assert.match(codex, /so you never read what Lia types/);
  assert.match(codex, /close the browser \(browser_close\) before you end your turn, so the sign-in is saved/);
  assert.ok(!codex.includes('stays open when your turn ends'), codex);
  // With no browser, neither says anything of it.
  assert.ok(!sessions.appInstructions(config, { id: 's-none', project: 'site', tool: 'codex' }, { servers: {} }, { standing: false }).includes("project's browser"));
});
