// Exercise the real CLI and a separate Chiefmate server. Only the model is a stand-in.
import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFileSync(file, 'utf8');
const json = file => JSON.parse(read(file));

async function fixture(t) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-records-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  for (const part of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, part), path.join(folder, part), { recursive: true });
  const data = path.join(folder, 'data');
  const home = path.join(folder, 'codex');
  const file = (...parts) => path.join(data, ...parts);
  const program = path.join(folder, 'fake.mjs');
  const env = {
    ...process.env, CHIEFMATE_SMOKE: '1', CHIEFMATE_TEST: '1', CHIEFMATE_DATA: data, CHIEFMATE_CODEX: program,
    CHIEFMATE_CLAUDE: path.join(folder, 'no-claude.exe'), CODEX_HOME: home, CHIEFMATE_MANAGER: '', CHIEFMATE_RUN: '',
    CHIEFMATE_PR_TURN: '', CHIEFMATE_STEP: '', CHIEFMATE_SESSION: '', CHIEFMATE_MANAGER_TURN: '', CHIEFMATE_BOX_TURN: '', CHIEFMATE_REVIEW_TURN: '', CHIEFMATE_REMOTE_ACCESS: '',
  };
  mkdirSync(home);
  mkdirSync(file('runs'), { recursive: true });
  mkdirSync(path.join(folder, 'config'));
  const config = { language: 'en', owner: 'Demo', quick_model: false, manager_account: 'cx',
    accounts: [{ id: 'cx', kind: 'codex', config_dir: home }], projects: { demo: { name: 'Demo', repository: 'acme/demo' }, other: { name: 'Other', lead: true } } };
  env.CHIEFMATE_GH = path.join(folder, 'test-gh.mjs');
  writeFileSync(env.CHIEFMATE_GH, [
    "const [group, op, ...args] = process.argv.slice(2);",
    "if (process.env.CHIEFMATE_PR_TURN || process.env.CHIEFMATE_MANAGER_TURN || process.env.CHIEFMATE_BOX_TURN) process.exit(5);",
    "if (group !== 'pr' || !['view', 'list'].includes(op) || !args.includes('github.com/acme/demo')) process.exit(6);",
    "if (args[0] === '404') { console.error('private diagnostic'); process.exit(1); }",
    "const row = { number: 5, state: 'OPEN', url: 'https://github.com/acme/demo/pull/5', headRefOid: 'a'.repeat(40), statusCheckRollup: [{ conclusion: 'SUCCESS' }] };",
    "console.log(JSON.stringify(op === 'list' ? [row] : row));",
  ].join('\n'));
  config.message_boxes = { demo: { name: 'Test box', projects: ['demo'], read: 'node inbox.mjs', send: 'node outbox.mjs', sound: 'off' } };
  writeFileSync(path.join(folder, 'inbox.mjs'), "console.log('[]');");
  writeFileSync(path.join(folder, 'outbox.mjs'), [
    "import fs from 'node:fs';",
    "if (process.env.CHIEFMATE_PR_TURN || process.env.CHIEFMATE_BOX_TURN || process.env.CHIEFMATE_MANAGER_TURN) process.exit(1);",
    "fs.appendFileSync('calls.txt', process.env.CHIEFMATE_MESSAGE + '\\n');",
    "if (process.env.CHIEFMATE_MESSAGE === 'Unknown') { console.error('private response'); process.exitCode = 1; }",
  ].join('\n'));
  writeFileSync(path.join(folder, 'config/chiefmate.json'), JSON.stringify(config));
  writeFileSync(file('runs', 'r1.json'), JSON.stringify({ id: 'r1', project: 'demo', title: 'Review', status: 'running',
    steps: [{ agent: 'generalist', status: 'done' }], review: { agent: 'manager', status: 'running' } }));
  // Hold a fake manager turn open for CLI subprocesses, then check that this fixture's grant expires.
  writeFileSync(program, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    "if (process.argv[2] === 'login') process.exit(0);",
    "const file = name => path.join(process.env.CHIEFMATE_DATA, name);",
    "for await (const chunk of process.stdin) {}",
    "fs.writeFileSync(file('pr-turn'), process.env.CHIEFMATE_PR_TURN ?? '', { mode: 0o600 });",
    "fs.writeFileSync(file('box-turn'), process.env.CHIEFMATE_BOX_TURN ?? '', { mode: 0o600 });",
    "fs.writeFileSync(file('turn'), process.env.CHIEFMATE_MANAGER_TURN ?? '', { mode: 0o600 });",
    "for (let i = 0; i < 1200 && !fs.existsSync(file('finish')); i++) await new Promise(r => setTimeout(r, 100));",
    "console.log(JSON.stringify({ type: 'thread.started', thread_id: 'fixture' }));",
    "console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'Ready' } }));",
    "console.log(JSON.stringify({ type: 'turn.completed', usage: {} }));",
  ].join('\n'));
  const probe = http.createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const port = String(probe.address().port);
  await new Promise(resolve => probe.close(resolve));
  assert.notEqual(port, '4747');
  env.CHIEFMATE_PORT = port;
  const cli = (args, extra = {}, success = true) => {
    const result = spawnSync(process.execPath, ['src/cli.mjs', ...args], {
      cwd: folder, env: { ...env, ...extra }, encoding: 'utf8', windowsHide: true, timeout: 20000,
    });
    assert.equal(result.status, success ? 0 : 1, args[0] + ' ' + (result.error?.message ?? result.stderr));
    return success ? result.stdout : result.stderr;
  };
  return { env, data, folder, file, cli, port };
}

test('a Codex final review fixes and checks a local delivery, with a separate project-only record permission', async t => {
  const { env, folder, file, cli, port } = await fixture(t);
  const repo = path.join(folder, 'repo');
  mkdirSync(repo);
  const git = (dir, ...args) => {
    const result = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  Object.assign(env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'commit', '--allow-empty', '-qm', 'Start');
  const settings = path.join(folder, 'config', 'chiefmate.json');
  const config = json(settings);
  delete config.message_boxes;
  config.projects.demo = { name: 'Demo', repository: repo, main_branch: 'main', deliver: 'local', account: 'cx',
    review_tool: 'codex', checks: ['node check.mjs'] };
  Object.assign(config.accounts[0], { model: 'gpt-test', effort: 'high' });
  writeFileSync(settings, JSON.stringify(config));
  writeFileSync(env.CHIEFMATE_CODEX, [
    "import fs from 'node:fs';",
    "import path from 'node:path';",
    "if (process.argv[2] === 'login') process.exit(0);",
    "let prompt = ''; for await (const chunk of process.stdin) prompt += chunk;",
    "const review = process.env.CHIEFMATE_STEP === '2';",
    "const key = process.env.CHIEFMATE_REVIEW_TURN;",
    "if (!!key !== review || process.env.CHIEFMATE_MANAGER_TURN || process.env.CHIEFMATE_MANAGER) process.exit(4);",
    "const file = n => path.join(process.env.CHIEFMATE_DATA, n);",
    "const say = obj => console.log(JSON.stringify(obj));",
    "say({type:'thread.started',thread_id:'fixture'});",
    "if (review) {",
    "  if (!prompt.includes('Required footer') || !prompt.includes('Draft ready') || !process.argv.includes('--no-subagents')) process.exit(5);",
    "  fs.writeFileSync(file('review-turn'), key, { mode: 0o600 });",
    "  for(let n=0;n<1200 && !fs.existsSync(file('finish'));n++) await new Promise(r=>setTimeout(r,100));",
    "}",
    "fs.writeFileSync('check.mjs', review ? 'process.exit(0)' : 'process.exit(1)');",
    "const text = review ? \"## Manager's verdict\\nRecommendation: approve.\\nCorrections: missing footer\\nRetouches: none\" : 'Draft ready';",
    "say({type:'item.completed',item:{type:'agent_message',text}});say({type:'turn.completed',usage:{}});",
  ].join('\n'));
  const program = [
    "import { startServer } from './src/server.mjs';",
    "import { createRun, execute } from './src/runs.mjs';",
    "import { writeFileSync } from 'node:fs';",
    "startServer();",
    "const task = createRun({kind:'task',projectId:'demo',agent:'generalist',review:true,instruction:'Required footer',title:'Footer',summary:'Update footer'});",
    "await execute(task); writeFileSync('result.json', JSON.stringify(task));",
  ].join('\n');
  const child = spawn(process.execPath, ['--input-type=module', '-e', program], { cwd: folder, env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  const exited = once(child, 'close');
  let errors = '';
  child.stderr.on('data', chunk => { errors += chunk; });
  const result = path.join(folder, 'result.json');
  const wait = async name => {
    for (let n = 0; n < 450 && child.exitCode === null; n++) {
      if (existsSync(name) && read(name)) return;
      if (existsSync(result)) break;
      await delay(100);
    }
    assert.fail('Fixture did not finish: ' + (existsSync(result) ? json(result).result : errors.slice(-240)));
  };
  try {
    await wait(file('review-turn'));
    const key = read(file('review-turn'));
    const turn = { CHIEFMATE_REVIEW_TURN: key, CHIEFMATE_STEP: '2', CHIEFMATE_RUN: 'fixture' };
    const post = (body, headers = {}, route = '/api/review/record') => fetch('http://127.0.0.1:' + port + route, {
      method: 'POST', headers: { 'x-chiefmate': '1', 'content-type': 'application/json', 'x-chiefmate-review-turn': key, ...headers }, body: JSON.stringify(body),
    });
    const show = { action: 'show-memory', project: 'demo' };
    assert.equal((await post(show, { 'x-chiefmate-review-turn': '' })).status, 403);
    assert.equal((await post(show, { origin: 'https://example.org' })).status, 403);
    assert.equal((await post(show, { 'x-chiefmate-manager-turn': key }, '/api/manager/record')).status, 403);
    for (const body of [{ ...show, project: 'other' }, { ...show, by: 'owner' }, { action: 'add-expense' },
      { action: 'add-memory', project: 'demo', text: 'False attribution', source: 'owner' }, { action: 'note-instruction', id: '12345678', reason: 'Not mine' }]) {
      assert.equal((await post(body)).status, 400);
    }
    cli(['project-memory', 'add', 'demo', 'Temporary note'], turn);
    assert.match(cli(['project-memory', 'demo'], turn), /Temporary note/);
    cli(['project-memory', 'remove', 'demo', '1'], turn);
    cli(['project-memory', 'add', 'demo', 'Check the footer'], turn);
    cli(['project-memory', 'add', 'other', 'Denied'], turn, false);
    mkdirSync(file('instructions'), { recursive: true });
    const entry = { id: 'a0cdef01', at: new Date().toISOString(), summary: 'New note', scope: { project: 'demo' }, by: 'manager' };
    const changes = [entry, { ...entry, id: 'a0cdef02', scope: { project: 'other' } },
      { ...entry, id: 'a0cdef03', at: '2020-01-01T00:00:00Z' }, { ...entry, id: 'a0cdef04', by: 'owner' },
      { ...entry, id: 'a0cdef05', ref: { run: 'another-run' } }];
    writeFileSync(file('instructions', 'history.jsonl'), changes.map(e => JSON.stringify(e)).join('\n') + '\n');
    assert.equal(cli(['instructions'], turn).trim(), 'a0cdef01  New note');
    for (const e of changes.slice(1)) assert.equal((await post({ action: 'note-instruction', id: e.id, reason: 'No' })).status, 400);
    cli(['instructions', 'note', entry.id, '--reason', 'Footer fixed'], turn);
    cli(['instructions', 'note', entry.id, '--reason', 'Second time'], turn, false);
    writeFileSync(file('finish'), 'yes');
    await wait(result);
    const run = json(result);
    assert.equal(run.status, 'done', run.result);
    const noted = JSON.parse(read(file('instructions', 'history.jsonl')).split('\n')[0]);
    assert.equal(noted.reason, 'Footer fixed');
    assert.equal(noted.ref.run, run.id);
    assert.equal((await post(show)).status, 403);
    assert.deepEqual([run.review.tool, run.review.account, run.review.model, run.review.effort], ['codex', 'cx', 'gpt-test', 'high']);
    assert.equal(run.commits, 2);
    assert.equal(run.checks[0].ok, true);
    assert.equal(git(run.delivered, 'show', 'HEAD:check.mjs'), 'process.exit(0)');
    assert.ok(read(file('projects', 'demo', 'memory.md')).includes('run ' + run.id));
    const report = read(file('runs', run.id, '02-manager.context.md'));
    assert.ok(!report.includes(key) && !JSON.stringify(run).includes(key));
    assert.match(report, /Chiefmate will commit your corrections/);
    assert.doesNotMatch(report, /Commit your work|git reset --soft/);
    const guard = json(file('runs', run.id, '02-manager.guard.json'));
    assert.ok(guard.commands.some(r => r.join(' ') === 'git commit'));
    assert.ok(guard.paths.some(p => p.endsWith('/config')));
    assert.equal(run.merged, undefined);
    assert.equal(run.pullRequest, undefined);
  } finally {
    child.kill();
    await exited;
  }
});

test('only a live Codex manager can submit the supported record changes to the local server', async t => {
  const { env, folder, file, cli, port } = await fixture(t);
  const server = spawn(process.execPath, ['src/cli.mjs', 'server'], { cwd: folder, env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let errors = '';
  server.stderr.on('data', line => { errors += line; });
  const exited = once(server, 'close');
  try {
    const wait = async check => {
      for (let i = 0; i < 180; i++) {
        if (await check()) return;
        await delay(100);
      }
      assert.fail('Fixture timed out. ' + errors.slice(-350));
    };
    const base = 'http://127.0.0.1:' + port;
    // CLI subprocesses can outlast the server's idle socket timeout.
    const state = async () => (await fetch(base + '/api/state', { headers: { connection: 'close' } })).json();
    await wait(async () => (await state().catch(() => null))?.owner === 'Demo');
    const post = (route, body, headers = {}) => fetch(base + route, {
      method: 'POST', headers: { connection: 'close', 'x-chiefmate': '1', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    const route = '/api/manager/record';
    const auth = value => ({ 'x-chiefmate-manager-turn': value });
    const denied = { action: 'remind', when: '+1h', text: 'Must not appear' };
    assert.equal((await post(route, { ...denied, by: 'manager' })).status, 403);
    assert.equal((await post(route, denied, auth('invalid'))).status, 403);
    const { ownerHeaders } = await import(pathToFileURL(path.join(folder, 'src/owner.mjs')));
    const owner = ownerHeaders({}, file('security'));
    assert.equal((await post(route, denied, owner)).status, 403);
    assert.equal((await post('/api/manager', { message: 'Local test' }, owner)).status, 202);
    await wait(() => existsSync(file('turn')) && read(file('turn')).length > 0);
    const turn = read(file('turn'));
    const boxTurn = read(file('box-turn'));
    assert.ok(boxTurn && boxTurn !== turn);
    const prTurn = read(file('pr-turn'));
    assert.ok(prTurn && prTurn !== turn && prTurn !== boxTurn);
    const manager = { CHIEFMATE_MANAGER: '1', CHIEFMATE_MANAGER_TURN: turn, CHIEFMATE_BOX_TURN: boxTurn, CHIEFMATE_PR_TURN: prTurn };
    const run = (...args) => cli(args, manager);
    assert.equal((await post(route, denied, { ...auth(turn), origin: 'https://example.org' })).status, 403);
    assert.equal((await post(route, denied, { ...auth(turn), 'x-chiefmate': '0' })).status, 403);
    for (const body of [
      { action: 'write', path: 'config/chiefmate.json' }, { ...denied, by: 'owner' },
      { action: 'add-memory', project: 'other', text: 'A lead owns this' },
      { action: 'add-memory', project: '__proto__', text: 'Wrong project' },
      { action: 'add-decision', projects: ['demo', 'missing'], text: 'Unknown scope' },
      { action: 'run-lesson', run: '../config', text: 'Wrong run' }, { action: 'remove-lesson', key: 'ghost', project: 'demo', id: '1' },
    ]) assert.equal((await post(route, body, auth(turn))).status, 400, body.action);

    const boxRoute = '/api/manager/box';
    const send = { action: 'send', box: 'demo', text: 'Blocked' };
    const boxAuth = { 'x-chiefmate-box-turn': boxTurn };
    const prRoute = '/api/manager/pr-status';
    const prAuth = { 'x-chiefmate-pr-turn': prTurn };
    const query = { project: 'demo', number: '5' };
    for (const headers of [{}, auth(turn), boxAuth, { 'x-chiefmate-pr-turn': turn }, { ...prAuth, origin: 'https://example.org' }, { ...prAuth, 'x-chiefmate': '0' }]) {
      assert.equal((await post(prRoute, query, headers)).status, 403);
    }
    assert.equal((await post(route, denied, auth(prTurn))).status, 403);
    assert.equal((await post(boxRoute, send, { 'x-chiefmate-box-turn': prTurn })).status, 403);
    assert.equal((await post(prRoute, { ...query, action: 'merge' }, prAuth)).status, 400);
    assert.equal(JSON.parse(run('pr-status', 'demo', '5')).pulls[0].checks.passed, 1);
    assert.equal(JSON.parse(run('pr-status', 'demo')).pulls[0].number, 5);
    assert.equal(JSON.parse(cli(['pr-status', 'demo', '5'])).pulls[0].state, 'OPEN');
    for (const role of [{ CHIEFMATE_SESSION: 's' }, { CHIEFMATE_RUN: 'r1' }, { CHIEFMATE_PR_TURN: '' }]) {
      cli(['pr-status', 'demo', '5'], { ...manager, ...role }, false);
    }
    const unknown = cli(['pr-status', 'demo', '404'], manager, false);
    assert.match(unknown, /unconfirmed/);
    assert.doesNotMatch(unknown, /private diagnostic/);
    cli(['pr-status', 'demo', '5', '--yes'], manager, false);
    for (const headers of [{}, owner, auth(turn), { 'x-chiefmate-box-turn': turn }, { ...boxAuth, origin: 'https://example.org' }]) {
      assert.equal((await post(boxRoute, send, headers)).status, 403);
    }
    assert.equal((await post(boxRoute, { ...send, command: 'arbitrary' }, boxAuth)).status, 400);
    assert.equal((await post(boxRoute, { ...send, box: 'unknown' }, boxAuth)).status, 400);
    assert.equal((await post(route, send, auth(turn))).status, 400);
    assert.equal((await post(route, denied, auth(boxTurn))).status, 403);
    assert.ok(!existsSync(path.join(folder, 'calls.txt')));
    assert.match(run('message-box', 'send', 'demo', 'Example', '--pr', '53'), /Sent to Test box/);
    assert.match(run('message-box', 'send', 'demo', 'Example', '--pr', '53'), /already sent/);
    for (let i = 0; i < 2; i++) {
      const failed = cli(['message-box', 'send', 'demo', 'Unknown'], manager, false);
      assert.doesNotMatch(failed, /private response/);
    }
    assert.match(run('message-box', 'check', 'demo'), /No new message/);
    const history = run('message-box', 'log', 'demo', '2');
    assert.match(history, /Example[\s\S]+delivery unconfirmed[\s\S]+Unknown/);
    assert.doesNotMatch(history + read(file('message-boxes.json')), /private response|outbox\.mjs/);
    assert.equal(read(path.join(folder, 'calls.txt')), 'Example\nUnknown\n');
    const add = ['costs', 'add', '--project', 'demo', '--name', 'Sample', '--amount', '12.34', '--currency', 'BRL', '--frequency', 'monthly', '--due', '2026-12-19'];
    const expense = JSON.parse(run(...add));
    assert.equal(expense.by, 'manager');
    assert.equal(expense.minor, 1234);
    const listed = () => JSON.parse(run('costs', '--project', 'demo')).projects[0].expenses;
    assert.equal(listed()[0].id, expense.id);
    const remove = { action: 'remove-expense', id: expense.id };
    assert.equal((await post('/api/costs/expense', { action: 'remove', id: expense.id, by: 'manager' }, auth(turn))).status, 403);
    assert.equal((await post(route, remove, boxAuth)).status, 403);
    assert.equal((await post(route, { ...remove, id: '../bad' }, auth(turn))).status, 400);
    assert.equal((await post(route, { ...remove, by: 'owner' }, auth(turn))).status, 400);
    for (const role of [{ CHIEFMATE_RUN: 'r1' }, { CHIEFMATE_SESSION: 's' }]) {
      cli(add, role, false);
      cli(['costs', 'remove', expense.id], role, false);
      cli(['message-box', 'send', 'demo', 'Blocked'], role, false);
    }
    assert.equal(listed().length, 1);
    run('costs', 'remove', expense.id);
    assert.deepEqual(listed(), []);

    assert.match(run('remind', '+1h', 'Check this', '--project', 'demo', '--quiet', '--plan', '42'), /#1 set/);
    assert.match(run('remind', 'move', '1', '+2h'), /#1 moved/);
    run('remind', 'done', '1', '--note', 'Seen');
    run('remind', '+3h', 'Another');
    run('remind', 'cancel', '2');
    const reminders = json(file('manager/reminders.json'));
    assert.deepEqual(reminders.map(x => [x.status, x.by, x.closedBy]), [['done', 'manager', 'manager'], ['canceled', 'manager', 'manager']]);
    assert.equal(reminders[0].note, 'Seen');
    assert.ok(reminders[0].quiet && reminders[0].moved === 1 && reminders[0].plan === '42');
    assert.match(run('project-memory', 'add', 'demo', 'A lasting fact', '--source', 'review'), /Recorded/);
    assert.match(run('project-memory', 'add', 'demo', 'A lasting fact'), /already/);
    run('project-memory', 'remove', 'demo', '--line', '1');
    assert.match(read(file('projects/demo/memory.archive.md')), /manager.*A lasting fact.*review/);
    run('decision', 'add', 'A rule', '--project', 'demo,other', '--source', 'meeting');
    assert.match(read(file('owner-decisions.md')), /\[demo, other\] A rule \(manager, meeting\)/);
    run('decision', 'remove', '1');
    assert.match(read(file('owner-decisions.archive.md')), /manager.*A rule/);
    run('agents', 'lesson', 'generalist', 'First lesson', '--project', 'demo');
    assert.match(run('agents', 'lessons', 'generalist', '--project', 'demo', '--remove', '1'), /First lesson/);
    run('agents', 'lesson', '--run', 'r1', 'From the run');
    assert.match(read(file('agents/generalist/memory/demo.lessons.md')), /manager, from the owner: From the run/);
    run('plan', 'add', 'demo', 'Record', '--status', 'todo');
    run('plan', 'set', '1', '--archive');
    assert.ok(json(file('plan.json')).items[0].archived);
    run('plan', 'set', '1', '--restore');
    assert.equal(json(file('plan.json')).items[0].archived, null);
    run('gap', 'A test feature');
    run('gap', 'close', '1');
    assert.equal(json(file('manager/gaps.json'))[0].status, 'closed');
    writeFileSync(file('finish'), 'yes');
    await wait(async () => !(await state()).manager.responding);
    assert.equal((await post(route, denied, auth(turn))).status, 403);
    assert.equal((await post(boxRoute, send, boxAuth)).status, 403);
    assert.equal((await post(prRoute, query, prAuth)).status, 403);
    assert.match(cli(['pr-status', 'demo', '5'], manager, false), /request refused/);
    assert.equal((await post(route, remove, auth(turn))).status, 403);
    assert.match(cli(['message-box', 'send', 'demo', 'Expired'], manager, false), /request refused/);
    assert.equal(read(path.join(folder, 'calls.txt')), 'Example\nUnknown\n');
    assert.match(cli(['remind', '+1h', 'Expired'], manager, false), /request refused/);
    assert.equal(json(file('manager/reminders.json')).length, 2);
  } finally {
    writeFileSync(file('finish'), 'yes');
    server.kill();
    await exited;
  }
});

test('the offline owner and final review keep their local roles. A failed server write is not replayed locally', async t => {
  const { cli, file, port } = await fixture(t);
  cli(['remind', '+1h', 'Owner']);
  cli(['remind', '+1h', 'Manager'], { CHIEFMATE_MANAGER: '1' });
  assert.deepEqual(json(file('manager/reminders.json')).map(r => r.by), ['owner', 'manager']);
  const review = { CHIEFMATE_RUN: 'r1', CHIEFMATE_STEP: '2' };
  cli(['project-memory', 'add', 'demo', 'Verified'], review);
  assert.match(read(file('projects/demo/memory.md')), /Verified \(run r1\)/);
  for (const role of [{ CHIEFMATE_RUN: 'r1', CHIEFMATE_STEP: '1' }, { CHIEFMATE_SESSION: 's' }]) {
    for (const args of [['remind', '+1h', 'No'], ['project-memory', 'add', 'demo', 'No'], ['decision', 'add', 'No'],
      ['agents', 'lesson', 'generalist', 'No', '--project', 'demo']]) cli(args, role, false);
  }
  const missing = { CHIEFMATE_MANAGER: '1', CHIEFMATE_MANAGER_TURN: 'inactive', CHIEFMATE_PORT: port };
  cli(['remind', '+1h', 'Offline'], missing, false);
  cli(['gap', 'Unreachable'], missing, false);
  assert.equal(json(file('manager/reminders.json')).length, 2);
  assert.ok(!existsSync(file('manager/gaps.json')));
});

test('a server that received a write but lost its reply never triggers a second write or a local fallback', async t => {
  const { folder, env, file } = await fixture(t);
  const calls = [];
  const server = http.createServer(async (req, res) => {
    for await (const chunk of req) {} // lose the reply only after receiving the entire request
    calls.push({ path: req.url, grant: !!req.headers['x-chiefmate-manager-turn'], box: !!req.headers['x-chiefmate-box-turn'], owner: !!req.headers['x-chiefmate-owner'] });
    res.destroy();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const manager = { ...env, CHIEFMATE_MANAGER: '1', CHIEFMATE_MANAGER_TURN: 'fixture', CHIEFMATE_PORT: String(server.address().port) };
    for (const args of [['remind', '+1h', 'No retry'], ['gap', 'No retry']]) {
      await assert.rejects(promisify(execFile)(process.execPath, ['src/cli.mjs', ...args],
        { cwd: folder, env: manager, windowsHide: true, timeout: 15000 }), /fetch failed/);
    }
    await assert.rejects(promisify(execFile)(process.execPath, ['src/cli.mjs', 'message-box', 'send', 'demo', 'No retry'],
      { cwd: folder, env: { ...manager, CHIEFMATE_BOX_TURN: 'box' }, windowsHide: true, timeout: 15000 }), /Delivery unconfirmed/);
    assert.ok(!existsSync(path.join(folder, 'calls.txt')));
    assert.deepEqual(calls, [
      { path: '/api/manager/record', grant: true, box: false, owner: false },
      { path: '/api/gap', grant: false, box: false, owner: false },
      { path: '/api/manager/box', grant: false, box: true, owner: false },
    ]);
    assert.ok(!existsSync(file('manager/reminders.json')) && !existsSync(file('manager/gaps.json')));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
