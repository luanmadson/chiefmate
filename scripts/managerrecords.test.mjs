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
    CHIEFMATE_STEP: '', CHIEFMATE_SESSION: '', CHIEFMATE_MANAGER_TURN: '', CHIEFMATE_REMOTE_ACCESS: '',
  };
  mkdirSync(home);
  mkdirSync(file('runs'), { recursive: true });
  mkdirSync(path.join(folder, 'config'));
  const config = { language: 'en', owner: 'Demo', quick_model: false, manager_account: 'cx',
    accounts: [{ id: 'cx', kind: 'codex', config_dir: home }], projects: { demo: { name: 'Demo' }, other: { name: 'Other', lead: true } } };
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
    const manager = { CHIEFMATE_MANAGER: '1', CHIEFMATE_MANAGER_TURN: turn };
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
    calls.push({ path: req.url, grant: !!req.headers['x-chiefmate-manager-turn'], owner: !!req.headers['x-chiefmate-owner'] });
    res.destroy();
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const manager = { ...env, CHIEFMATE_MANAGER: '1', CHIEFMATE_MANAGER_TURN: 'fixture', CHIEFMATE_PORT: String(server.address().port) };
    for (const args of [['remind', '+1h', 'No retry'], ['gap', 'No retry']]) {
      await assert.rejects(promisify(execFile)(process.execPath, ['src/cli.mjs', ...args],
        { cwd: folder, env: manager, windowsHide: true, timeout: 15000 }), /fetch failed/);
    }
    assert.deepEqual(calls, [
      { path: '/api/manager/record', grant: true, owner: false },
      { path: '/api/gap', grant: false, owner: false },
    ]);
    assert.ok(!existsSync(file('manager/reminders.json')) && !existsSync(file('manager/gaps.json')));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
