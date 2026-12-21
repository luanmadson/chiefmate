// Tests of a run's wait for the AI service (src/runs.mjs, networkWaitNext): each try waits longer, the first cut is kept
// as its start, and after a day of it, or after the step failed again NETWORK_REACHED_MAX times with the service
// answering, there is no more wait; only an error that passes by itself waits (passingApiError); the connection is
// checked where the calls go (serviceTarget), and a cancel asked meanwhile ends the run. Also the text a pull request of
// a project with no trace shows on GitHub (publicPullRequest), how a crew step asks the owner to choose (crewRules,
// the context first), and a step's fronts read with where the board items they name stand now (CH-876). They keep their own data folder: CHIEFMATE_DATA when given, else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-runs-'));
process.env.CHIEFMATE_TEST = '1';
// never the real Claude Code: a call to the quick model (a run's summaries) fails at once
process.env.CHIEFMATE_CLAUDE = path.join(process.env.CHIEFMATE_DATA, 'no-claude.exe');
const { NETWORK_DELAYS, NETWORK_MAX_MS, NETWORK_REACHED_MAX, connection, execute, networkWaitNext, passingApiError, serviceTarget, stopAfterStep } = await import('../src/runs.mjs');
const { readRun, saveRun } = await import('../src/store.mjs');
const { cancel } = await import('../src/queue.mjs');

after(() => {
  if (own) removeTestFolder(process.env.CHIEFMATE_DATA);
});

async function localCrew(t) {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-mission-tools-'));
  const repo = path.join(folder, 'repo');
  const home = path.join(folder, 'plan');
  const fake = path.join(folder, 'fake.mjs');
  const env = { CHIEFMATE_DATA: path.join(folder, 'records'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake,
    GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.org', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.org',
    CHIEFMATE_CODEX: fake, CODEX_HOME: path.join(folder, 'codex'), SAMPLE_FEED: 'private-fixture-value' };
  const before = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  t.after(() => {
    for (const [k, v] of Object.entries(before)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  Object.assign(process.env, env);
  const root = fileURLToPath(new URL('../', import.meta.url));
  for (const name of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, name), path.join(folder, name), { recursive: true });
  for (const dir of [home, repo, env.CODEX_HOME]) mkdirSync(dir);
  const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'Start');
  // Stand-ins for both tools. No account, network, private files or actual model calls.
  writeFileSync(fake, `
    import { createInterface } from 'node:readline';
    import { existsSync } from 'node:fs';
    import path from 'node:path';
    const say = value => console.log(JSON.stringify(value));
    if (process.argv[2] === 'login') process.exit(0);
    if (process.argv[2] === 'exec') {
      for await (const part of process.stdin) {}
      say({ type: 'thread.started', thread_id: 'test' });
      say({ type: 'item.completed', item: { type: 'agent_message', text: 'Regular step' } });
      say({ type: 'turn.completed' });
    } else {
      const lines = createInterface({ input: process.stdin });
      for await (const line of lines) {
        const ready = existsSync(path.join(process.env.CLAUDE_CONFIG_DIR, 'reader')) && process.env.SAMPLE_FEED === 'private-fixture-value';
        say({ type: 'result', subtype: 'success', result: ready ? 'Reader ready' : 'Reader unavailable', num_turns: 1 });
        break;
      }
    }
  `);
  writeFileSync(path.join(home, 'reader'), '');
  const load = name => import(pathToFileURL(path.join(folder, 'src', name + '.mjs')).href);
  const { saveConfig } = await load('config');
  const project = { repository: repo, main_branch: 'main', deliver: 'local', account: 'cx' };
  const required = { agent: 'generalist', tool: 'claude', part: 'Use a local reader.' };
  const config = {
    quick_model: false, manager_account: 'cx', default_account: 'plan', limits: { pause_at_plan_week: 0.9 },
    accounts: [{ id: 'plan', config_dir: home }, { id: 'cx', kind: 'codex', config_dir: env.CODEX_HOME }],
    projects: { private: { ...project, sensitive: true }, public: project, basic: { ...project, account: 'plan' } },
    missions: {
      report: { project: 'private', name: 'Report', description: 'Daily report', steps: [required] },
      collect: { project: 'public', name: 'Collect', description: 'Daily feed', steps: [required, { agent: 'writer', part: 'Summarize.' }], review: { agent: 'manager', part: 'Review.' } },
    },
  };
  saveConfig(config);
  return { load, config, env };
}

test('only the read-only lead review can pass to the manager, never a failed assignment or plan', () => {
  const lead = { agent: 'lead', role: 'review', status: 'failed', error: 'interrupted' };
  const replacement = { agent: 'manager', status: 'pending' };
  assert.equal(stopAfterStep(lead, { replacement }), null);
  assert.equal(stopAfterStep(lead, { replacement: { ...replacement, status: 'done' } }), null);
  assert.ok(stopAfterStep(lead));
  assert.ok(stopAfterStep(lead, { replacement: { ...replacement, status: 'skipped', delegated: true } }));
  assert.ok(stopAfterStep({ ...lead, apiError: 'authentication_failed' }, { replacement }));
  assert.match(stopAfterStep({ ...lead, role: 'plan' }, { replacement }), /planning failed/);
  assert.match(stopAfterStep({ agent: 'writer', status: 'failed' }, { replacement }), /Nothing was delivered/);
});

// The stand-ins leave partial work on the run's branch. Only an explicit
// resume can complete it. The owner's clone is a separate local repository.
async function failingCrew(t, projectId, { publish = false, empty = false } = {}) {
  const { load, config, env } = await localCrew(t);
  const root = path.dirname(env.CHIEFMATE_CODEX);
  const project = config.projects[projectId];
  const owner = path.join(root, 'owner');
  const copy = path.join(root, 'workspaces', projectId);
  const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
  git(root, 'clone', '-q', project.repository, owner);
  if (publish) {
    // A real local origin with no way to reach gh even on a regression.
    project.deliver = 'pr';
    git(project.repository, 'config', 'receive.hideRefs', 'refs/heads/');
  } else project.local_clone = owner;
  (await load('config')).saveConfig(config);
  const marker = path.join(root, 'resume');
  const log = path.join(root, 'calls');
  writeFileSync(env.CHIEFMATE_CODEX, `
    import { createInterface } from 'node:readline';
    import { existsSync, appendFileSync, writeFileSync, readFileSync } from 'node:fs';
    import path from 'node:path';
    if (process.argv[2] === 'login') process.exit(0);
    const codex = process.argv[2] === 'exec';
    if (codex) { for await (const line of process.stdin) {} }
    else { for await (const line of createInterface({ input: process.stdin })) break; }
    const step = process.env.CHIEFMATE_STEP;
    const file = name => path.join(import.meta.dirname, name);
    appendFileSync(file('calls'), step + '\\n');
    const ok = step !== '2' || existsSync(file('resume'));
    if (step === '2' && !${empty}) {
      if (ok && readFileSync('work.txt', 'utf8') !== 'draft') throw new Error('lost the draft');
      writeFileSync('work.txt', ok ? 'complete' : 'draft');
    }
    const say = o => console.log(JSON.stringify(o));
    const text = ok ? 'Recommendation: approve' : 'Sample tool failure';
    if (codex) {
      say({ type: 'thread.started', thread_id: 'test' });
      if (ok) say({ type: 'item.completed', item: { type: 'agent_message', text } });
      say(ok ? { type: 'turn.completed' } : { type: 'turn.failed', error: { message: text } });
    } else say({ type: 'result', subtype: ok ? 'success' : 'error_during_execution', is_error: !ok, result: text, num_turns: 1 });
    if (!ok) process.exitCode = 1;
  `);
  const { createRun, execute } = await load('runs');
  const run = createRun({ kind: 'task', projectId, agent: 'generalist', instruction: 'First step', review: !empty });
  run.steps.push({ agent: 'writer', part: 'Write the file', status: 'pending' });
  const calls = () => readFileSync(log, 'utf8').trim().split(/\r?\n/);
  return { load, execute, run, copy, git, marker, calls, owner, origin: project.repository };
}

test('a Codex failure stops before review or local delivery, resume completes that step once', async t => {
  const { load, execute, run, calls, copy, owner, git, marker } = await failingCrew(t, 'public');
  const { resume } = await load('queue');
  const { readRun } = await load('store');
  await execute(run);
  assert.equal(run.status, 'failed', run.result);
  assert.deepEqual(run.steps.map(s => s.status), ['done', 'failed']);
  assert.equal(run.steps[1].tool, 'codex');
  assert.equal(run.steps[1].apiError, undefined);
  assert.match(run.result, /Sample tool failure/);
  assert.equal(run.review.status, 'pending');
  assert.deepEqual(calls(), ['1', '2']);
  assert.equal(run.delivered, undefined);
  assert.equal(git(owner, 'branch', '--list', run.branch), '');
  assert.equal(git(copy, 'show', run.branch + ':work.txt'), 'draft');
  writeFileSync(marker, '');
  assert.equal(resume(run.id), 'queued');
  const again = readRun(run.id);
  await execute(again);
  assert.equal(again.status, 'done', again.result);
  assert.equal(again.review.status, 'done');
  assert.deepEqual(calls(), ['1', '2', '2', '3']);
  assert.equal(git(owner, 'show', run.branch + ':work.txt'), 'complete');
  assert.equal(resume(run.id), 'done');
});

test('a Claude failure with no output or review is not a successful no-change run', async t => {
  const { execute, run, calls } = await failingCrew(t, 'basic', { empty: true });
  await execute(run);
  assert.equal(run.steps[1].tool, 'claude');
  assert.equal(run.steps[1].status, 'failed');
  assert.equal(run.status, 'failed', run.result);
  assert.equal(run.checks, undefined);
  assert.deepEqual(calls(), ['1', '2']);
});

test('a stale approval cannot deliver a failed step on restart or on retry of a later step', async t => {
  const { execute, run, load, calls, git, origin } = await failingCrew(t, 'public', { publish: true });
  await execute(run);
  assert.equal(run.status, 'failed', run.result);
  assert.deepEqual(calls(), ['1', '2']);
  assert.equal(git(origin, 'branch', '--list', run.branch), '');
  assert.match(run.result, /Sample tool failure/);
  assert.equal(run.checks, undefined);
  assert.equal(run.commits, undefined);
  assert.equal(run.pullRequest, undefined);
  const { saveRun, readRun } = await load('store');
  const { retryRun } = await load('runs');
  const { resume } = await load('queue');
  // A previous version may have already run the review and saved its verdict.
  Object.assign(run.review, { status: 'done', report: 'Recommendation: approve' });
  run.status = 'queued';
  await execute(run);
  assert.equal(run.status, 'failed', run.result);
  assert.equal(run.checks, undefined);
  assert.equal(git(origin, 'branch', '--list', run.branch), '');
  assert.equal(resume(run.id), 'queued');
  const resumed = readRun(run.id);
  assert.equal(resumed.review.status, 'pending');
  assert.equal(resumed.review.report, '');
  run.steps.push({ agent: 'writer', part: 'Later work', status: 'pending' });
  saveRun(run);
  const later = retryRun(run.id, { step: 3 });
  await execute(later);
  assert.equal(later.status, 'failed');
  assert.deepEqual(calls(), ['1', '2']);
});

test('manager guidance waits for the Codex browser and enclosing call, then reaches the same tab exactly once', async t => {
  const { load, config, env } = await localCrew(t);
  const { createRun, execute } = await load('runs');
  const { saveConfig } = await load('config');
  const { talkTo } = await load('talk');
  const dir = path.dirname(env.CHIEFMATE_CODEX);
  const server = path.join(dir, 'fake-browser.mjs');
  const marker = name => path.join(dir, name);
  const waitFor = async name => {
    for (let i = 0; i < 400; i++) {
      if (existsSync(marker(name))) return;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('Missing ' + name);
  };
  // Only this server remembers the tab. A second server would see a blank page.
  writeFileSync(server, String.raw`
    import { createInterface } from 'node:readline';
    import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
    import path from 'node:path';
    const file = n => path.join(import.meta.dirname, n);
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    let page = 'blank';
    for await (const line of createInterface({ input: process.stdin })) {
      const { id, method } = JSON.parse(line);
      if (method === 'add') {
        writeFileSync(file('adding'), '');
        for (let n = 0; n < 200 && !existsSync(file('release')); n++) await sleep(50);
        appendFileSync(file('writes'), 'one');
        page = 'saved';
      }
      console.log(JSON.stringify({ jsonrpc: '2.0', id, result: { page, pid: process.pid } }));
    }
    writeFileSync(file('closed'), '');
  `);
  writeFileSync(env.CHIEFMATE_CODEX, String.raw`
    import { spawn } from 'node:child_process';
    import { createInterface } from 'node:readline';
    import { writeFileSync, existsSync } from 'node:fs';
    import path from 'node:path';
    if (process.argv[2] === 'login') process.exit(0);
    const file = n => path.join(import.meta.dirname, n);
    const say = e => console.log(JSON.stringify(e));
    const args = process.argv.find(s => s.startsWith('mcp_servers.playwright='));
    const child = spawn(process.execPath, JSON.parse(/args = (\[[^\]]+\])/.exec(args)[1]), { windowsHide: true });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const ask = async method => {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method }) + '\n');
      return JSON.parse((await lines.next()).value).result;
    };
    let text = '';
    for await (const chunk of process.stdin) text += chunk;
    say({ type: 'thread.started', thread_id: 'original' });
    await ask('initialize');
    if (!process.argv.includes('resume')) {
      const call = { id: 'exec', type: 'tool_call', tool: 'exec' };
      const item = { id: 'click', type: 'mcp_tool_call', server: 'playwright', tool: 'browser_click' };
      say({ type: 'item.started', item: call });
      say({ type: 'item.started', item });
      const result = await ask('add');
      say({ type: 'item.completed', item: { ...item, status: 'completed', result } });
      await new Promise(resolve => setTimeout(resolve, 250));
      writeFileSync(file('recorded'), String(result.pid));
      say({ type: 'item.completed', item: call });
      setTimeout(() => process.exit(1), 12000);
    } else {
      const { page, pid } = await ask('read');
      writeFileSync(file('resumed'), JSON.stringify({ page, pid, text, recorded: existsSync(file('recorded')) }));
      say({ type: 'item.completed', item: { type: 'agent_message', text: 'Checked.' } });
      say({ type: 'turn.completed' });
      child.stdin.end();
    }
  `);
  config.mcp_servers = { playwright: { command: process.execPath, args: [server, '@playwright/mcp'] } };
  config.projects.private.mcp = ['playwright'];
  saveConfig(config);
  const run = createRun({ kind: 'task', projectId: 'private', agent: 'generalist', instruction: 'Add one.', review: false });
  const executing = execute(run);
  let entry;
  try {
    await waitFor('adding');
    entry = talkTo(run.id, 'Verify the addition', { by: 'manager' });
    assert.equal(entry.status, 'pending');
  } finally {
    writeFileSync(marker('release'), '');
    await executing;
  }
  assert.equal(entry.status, 'delivered');
  const answer = JSON.parse(readFileSync(marker('resumed'), 'utf8'));
  assert.equal(answer.recorded, true);
  assert.equal(String(answer.pid), readFileSync(marker('recorded'), 'utf8'));
  assert.equal(answer.page, 'saved');
  assert.equal(answer.text.split('Verify the addition').length, 2);
  assert.match(answer.text, /Check browser_tabs/);
  assert.equal(readFileSync(marker('writes'), 'utf8'), 'one');
  await waitFor('closed');
});

test('scheduled Claude steps on a Codex project check the Claude limit and run with the right local tools', async t => {
  const { load, config, env } = await localCrew(t);
  const { createRun, execute } = await load('runs');
  const { keepUsage, readRun } = await load('store');
  const { findAccount } = await load('accounts');
  const limit = { seven_day: { used: 0.95, resets: new Date(Date.now() + 3600000).toISOString() } };
  const plan = findAccount(config, 'plan');
  const cx = findAccount(config, 'cx');
  const report = createRun({ kind: 'mission', missionId: 'report', origin: 'schedule' });
  assert.equal(report.steps[0].toolAsked, 'claude');
  keepUsage(limit, plan);
  await execute(report);
  assert.equal(readRun(report.id).limitWait?.account, 'plan');
  assert.equal(report.prepared, undefined);
  keepUsage({}, plan);
  keepUsage(limit, cx);
  await execute(report);
  assert.equal(report.status, 'done', report.result);
  assert.equal(report.steps[0].tool, 'claude');
  assert.equal(report.steps[0].account, 'plan');
  assert.match(report.steps[0].report, /Reader ready/);
  keepUsage({}, cx);
  const collect = createRun({ kind: 'mission', missionId: 'collect', origin: 'schedule-late' });
  await execute(collect);
  assert.equal(collect.status, 'done', collect.result);
  assert.deepEqual([...collect.steps, collect.review].map(s => [s.status, s.tool, s.account]), [
    ['done', 'claude', 'plan'], ['done', 'codex', 'cx'], ['done', 'claude', 'plan'],
  ]);
  assert.match(collect.steps[0].report, /Reader ready/);
  for (const run of [report, collect]) {
    assert.ok(!JSON.stringify(readRun(run.id)).includes(env.SAMPLE_FEED));
    const context = readFileSync(path.join(env.CHIEFMATE_DATA, 'runs', run.id, '01-generalist.context.md'), 'utf8');
    assert.ok(!context.includes(env.SAMPLE_FEED));
    assert.match(context, /Tool: Claude Code/);
  }
});

test("a Codex crew member that edits runs without the sandbox, its guard on; a team lead, a mission's reader and the final review stay in it", async t => {
  const { load, env } = await localCrew(t);
  const { codexFullAccess, createRun, execute, toolLines } = await load('runs');
  assert.equal(codexFullAccess({ id: 'writer' }), true);
  assert.equal(codexFullAccess({ id: 'lead', disallowed: ['Edit', 'Write'] }), false, 'a team lead out of its read-only sandbox');
  assert.equal(codexFullAccess({ id: 'manager' }, { finalReview: true }), false, 'the final review out of its sandbox');
  assert.equal(codexFullAccess({ id: 'writer' }, { reader: { max_calls: 1 } }), false, "a mission's reader out of its sandbox");
  const full = toolLines('codex', 'elevated', null, true).join('\n');
  assert.match(full, /without its sandbox/);
  assert.doesNotMatch(full, /read-only|dedicated account|EPERM/);
  assert.match(toolLines('codex', 'elevated').join('\n'), /`\.git` folder is read-only/);
  // The writer's step, through the stand-in: Codex starts with no sandbox, never asking, Chiefmate's guard before each command.
  const collect = createRun({ kind: 'mission', missionId: 'collect', origin: 'schedule-late' });
  await execute(collect);
  assert.equal(collect.status, 'done', collect.result);
  assert.equal(collect.steps[1].tool, 'codex');
  const context = readFileSync(path.join(env.CHIEFMATE_DATA, 'runs', collect.id, '02-writer.context.md'), 'utf8');
  const line = (context.split('## Command line')[1] ?? '').split('\n## ')[0].replaceAll('\\"', '"');
  assert.match(line, /sandbox_mode="danger-full-access"/);
  assert.match(line, /approval_policy="never"/);
  assert.match(line, /hooks\.PreToolUse=/);
  assert.match(line, /pushInsteadOf/, 'the step got an address to push to');
  assert.doesNotMatch(line, /workspace-write|windows\.sandbox|approvals_reviewer/);
  assert.match(context, /without Codex’s sandbox|without its sandbox/);
});

test('an opted-in Codex review respects its own limits, stays separate from Claude and stops on an absent verdict', async t => {
  const { load, config } = await localCrew(t);
  const { createRun, execute } = await load('runs');
  const { saveConfig } = await load('config');
  const { keepUsage } = await load('store');
  const { findAccount } = await load('accounts');
  const { projectContext } = await load('context');
  config.projects.basic.review_tool = 'codex';
  Object.assign(config.accounts[1], { model: 'gpt-test', effort: 'high' });
  saveConfig(config);
  const view = projectContext(config, 'basic', { member: 'manager', diffs: false }).members[0];
  assert.deepEqual([view.tool, view.model, view.effort], ['codex', 'gpt-test', 'high']);
  assert.ok(view.access.deniedTools.some(rule => rule.includes('commit')));
  const cx = findAccount(config, 'cx');
  const task = () => createRun({ kind: 'task', projectId: 'basic', agent: 'generalist', instruction: 'Build a footer', review: true });
  const run = task();
  keepUsage({ seven_day: { used: 0.99, resets: new Date(Date.now() + 3600000).toISOString() } }, cx);
  await execute(run);
  assert.equal(run.steps[0].tool, 'claude');
  assert.equal(run.steps[0].status, 'done');
  assert.equal(run.limitWait?.account, 'cx');
  assert.equal(run.review.tool, undefined);
  keepUsage({}, cx);
  await execute(run);
  assert.equal(run.review.tool, 'codex');
  assert.equal(run.status, 'failed', run.result);
  assert.match(run.result, /without a manager verdict/);
  assert.equal(run.delivered, undefined);
  assert.equal(run.pullRequest, undefined);
  config.tools = { codex: { enabled: false } };
  saveConfig(config);
  const blocked = task();
  await execute(blocked);
  assert.equal(blocked.status, 'failed');
  assert.match(blocked.result, /Codex is unavailable for the final review/);
  assert.equal(blocked.review.tool, undefined);
});

test('a final review gets only its own full task and additions on both crew tools, with the data folder still denied', async t => {
  const { load, config, env } = await localCrew(t);
  const { createRun, editRun, execute } = await load('runs');
  const { projectContext, readRecorded } = await load('context');
  const { denyRules } = await load('access');
  const foreign = 'Unrelated request kept in another run';
  createRun({ kind: 'task', projectId: 'basic', agent: 'generalist', instruction: foreign, title: 'Other', summary: 'Other' });
  for (const [projectId, tool] of [['basic', 'claude'], ['public', 'codex']]) {
    const instruction = ['Review scope ' + projectId, 'x'.repeat(5000), '```md', '## Embedded heading', '```', 'Last requirement'].join('\n');
    const first = 'Keep each line.\n  - Include the footer.\n' + 'y'.repeat(4100) + '\nLast addition line.';
    const second = '## Another heading\nKeep the navigation.';
    const run = createRun({ kind: 'task', projectId, agent: 'generalist', instruction, review: true, title: 'Generic', summary: 'Short' });
    editRun(run.id, { append: first });
    const queued = editRun(run.id, { append: second });
    await execute(queued);
    assert.equal(queued.status, 'done', queued.result);
    assert.deepEqual([queued.steps[0].tool, queued.review.tool], [tool, 'claude']);
    const recorded = name => readRecorded(readFileSync(path.join(env.CHIEFMATE_DATA, 'runs', run.id, name + '.context.md'), 'utf8'));
    const review = recorded('02-manager');
    for (const { prompt } of [recorded('01-generalist'), review]) {
      for (const text of [instruction, first, second]) assert.equal(prompt.split(text).length, 2, 'missing, shortened or repeated text');
      assert.ok(prompt.indexOf(instruction) < prompt.indexOf(first) && prompt.indexOf(first) < prompt.indexOf(second));
      assert.ok(!prompt.includes(foreign));
    }
    assert.match(review.prompt, /## The request this run is for/);
    assert.ok(review.prompt.includes('````text\n' + instruction + '\n````'));
    assert.match(review.prompt, /another command or tool/);
    assert.match(review.prompt, /report what you could not verify/);
    for (const denied of denyRules(env.CHIEFMATE_DATA)) assert.ok(review.denied.includes(denied));
    assert.deepEqual(review.addDirs, []);
    const member = projectContext(config, projectId, { member: 'manager' }).members[0];
    assert.equal(member.diff.run, run.id);
    assert.doesNotMatch(JSON.stringify(member.diff), /Embedded heading|Another heading|Last addition line|Last requirement/);
  }
});

test('review receives the delivered guidance in order while the report keeps its short previews', async t => {
  const { load, config, env } = await localCrew(t);
  const { createRun, execute } = await load('runs');
  const { projectContext, readRecorded } = await load('context');
  const { denyRules } = await load('access');
  const run = createRun({ kind: 'task', projectId: 'basic', agent: 'generalist', instruction: 'Update the page.', review: true, title: 'Page', summary: 'Page' });
  const first = 'Check the draft. ' + 'a'.repeat(620) + ' Keep both histories.';
  const second = 'b'.repeat(645) + '\n```\n## Private heading\n```\nPreserve the last revision.';
  run.talk = [
    { step: 1, who: 'manager', status: 'delivered', text: first },
    { step: 1, who: 'owner', status: 'delivered', text: second },
  ];
  await execute(run);
  assert.equal(run.status, 'done', run.result);
  const recorded = name => readRecorded(readFileSync(path.join(env.CHIEFMATE_DATA, 'runs', run.id, name + '.context.md'), 'utf8'));
  const review = recorded('02-manager');
  for (const text of [first, second]) {
    assert.ok(run.steps[0].report.includes(text.slice(0, 599) + '…'));
    assert.ok(!run.steps[0].report.includes(text));
    assert.ok(!recorded('01-generalist').prompt.includes(text));
    assert.equal(review.prompt.split(text).length, 2, 'the complete guidance must appear once');
  }
  assert.ok(review.prompt.indexOf(first) < review.prompt.indexOf(second));
  assert.ok(review.prompt.includes('````text\n' + second + '\n````'));
  assert.deepEqual(review.addDirs, []);
  for (const denied of denyRules(env.CHIEFMATE_DATA)) assert.ok(review.denied.includes(denied));
  const member = projectContext(config, 'basic', { member: 'manager' }).members[0];
  assert.equal(member.diff.run, run.id);
  assert.doesNotMatch(JSON.stringify(member.diff), /Private heading|Preserve the last revision|Keep both histories/);
});

test('lead and manager reviews use only delivered owner and manager guidance from earlier steps', async () => {
  const { promptParts } = await import('../src/runs.mjs');
  const plan = { agent: 'lead', role: 'plan', status: 'done' };
  const work = { agent: 'generalist', status: 'done', report: 'An old report with a preview.' };
  const answer = { agent: 'writer', status: 'skipped' };
  const manager = { agent: 'manager', part: 'Review the result.' };
  const lead = { agent: 'lead', role: 'review', part: 'Review the work.' };
  const guidance = 'c'.repeat(3950) + ' Retain the original history.';
  const message = { step: 2, who: 'manager', status: 'delivered', text: guidance };
  const run = {
    id: 'check', kind: 'task', project: 'demo', title: 'Demo', branch: 'topic', steps: [plan, work, answer, lead],
    talk: [
      { ...message, step: 1, who: 'owner', text: 'Check the plan.' }, message,
      { ...message, who: 'agent', text: 'Agent reply' }, { ...message, who: 'system', text: 'System event' },
      { ...message, status: 'pending', text: 'Pending message' }, { ...message, status: 'undelivered', text: 'Never delivered' },
      { ...message, step: 3, text: 'Skipped step' }, { ...message, step: 4, text: 'Current review' },
      { ...message, step: 5, text: 'Later step' },
    ],
  };
  const build = (step, tool) => promptParts({
    run, step, tool, finalReview: step === manager, project: { name: 'Demo' }, previous: [plan, work], changes: '',
    config: { projects: { demo: {} } }, libraries: [], base: 'main', access: {}, agents: { lead: { name: 'Lead' } },
  }).flatMap(p => p.lines).join('\n');
  for (const step of [lead, manager]) {
    for (const tool of ['codex', 'claude']) {
      const prompt = build(step, tool);
      assert.ok(prompt.includes(guidance));
      assert.ok(prompt.includes('Check the plan.'));
      assert.doesNotMatch(prompt, /Agent reply|System event|Pending message|Never delivered|Skipped step|Current review|Later step/);
    }
  }
  assert.ok(!build({ agent: 'writer', part: 'Write.' }, 'codex').includes(guidance));
  assert.equal(work.report, 'An old report with a preview.');
});

test('review references distinguish the original request from plans, reports and missing information', async () => {
  const { promptParts } = await import('../src/runs.mjs');
  const lead = { agent: 'lead', role: 'review', part: 'Evaluate the task.', final: true };
  const manager = { agent: 'manager', part: 'Review the result.' };
  const review = (fields, step = manager, built = null) => promptParts({
    run: { id: 'r', project: 'demo', kind: 'task', title: 'Title only', branch: 'feature', steps: [], ...fields },
    step, finalReview: step === manager, project: { name: 'Demo' }, previous: [], changes: '', config: { projects: { demo: {} } },
    libraries: [], base: 'main', access: {}, agents: { lead: { name: 'Lead' } }, built,
  }).flatMap(p => p.lines).join('\n');
  for (const step of [manager, lead, { ...lead, final: false }]) {
    for (const kind of ['task', 'ask']) {
      const text = review({ kind, instruction: 'Original scope', lead: { plan: { tasks: [] } } }, step);
      assert.equal(text.split('Original scope').length, 2);
      assert.match(text, /reference only/i);
    }
  }
  assert.match(review({ instruction: null }), /original request is unavailable/);
  assert.doesNotMatch(review({ kind: 'mission', instruction: null }), /original request is unavailable/);
  const { writtenInstructions } = await import('../src/prompts.mjs');
  const builder = review({ instruction: 'Do what the project instructions below (written in the prompt builder) ask.', builderPrompt: 'Written request' },
    manager, writtenInstructions('Written request'));
  assert.equal(builder.split('Written request').length, 2);
  assert.doesNotMatch(builder, /Do what the project instructions below/);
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
  // Only what is known to pass: an error of no such kind or text never waits, whatever its kind is called.
  assert.equal(passingApiError('connection_failed'), true, 'a kind that says it, with no text');
  assert.equal(passingApiError('api_error', 'Error: read ECONNRESET'), true);
  assert.equal(passingApiError('api_error', 'API Error: 500 Internal server error'), true);
  assert.equal(passingApiError('api_error', 'API Error: Claude Code is unable to respond to this request, which appears to violate our Usage Policy.'), false, 'a refusal waits for nothing');
  assert.equal(passingApiError('network', 'Something unexpected happened.'), false, 'a kind of no such meaning, with an unknown text');
  assert.equal(passingApiError('api_error', 'API Error: 403 forbidden'), false);
});

test('network wait: a step that fails again while the service answers the connection stops the run on its third time', () => {
  const since = new Date(at - 10 * MIN).toISOString();
  assert.equal(NETWORK_REACHED_MAX, 3);
  assert.equal(networkWaitNext({ tries: 1, since }, at, { reached: true }).reached, 1);
  assert.equal(networkWaitNext({ tries: 2, since, reached: 1 }, at, { reached: true }).reached, 2);
  assert.equal(networkWaitNext({ tries: 3, since, reached: 2 }, at, { reached: true }), null, 'the third time stops it');
  // a failure with the connection still off counts no time, and keeps the count it had
  assert.deepEqual([networkWaitNext({ tries: 3, since, reached: 2 }, at)?.tries, networkWaitNext({ tries: 3, since, reached: 2 }, at)?.reached], [4, 2]);
  assert.equal('reached' in networkWaitNext({ tries: 1, since }, at), false);
});

test('network wait: the connection is checked where the calls go, and not at all where it cannot tell', () => {
  assert.deepEqual(serviceTarget('claude', {}), { host: 'api.anthropic.com', port: 443 });
  assert.deepEqual(serviceTarget('codex', {}), { host: 'api.openai.com', port: 443 });
  assert.deepEqual(serviceTarget('grok', {}), { host: 'api.x.ai', port: 443 });
  assert.equal(serviceTarget('claude', { CLAUDE_CODE_USE_BEDROCK: '1' }), null, 'through Bedrock');
  assert.equal(serviceTarget('claude', { CLAUDE_CODE_USE_VERTEX: 'true' }), null, 'through Vertex');
  assert.deepEqual(serviceTarget('codex', { CLAUDE_CODE_USE_BEDROCK: '1' }), { host: 'api.openai.com', port: 443 }, "Bedrock is only Claude's");
  assert.deepEqual(serviceTarget('claude', { HTTPS_PROXY: 'http://proxy.local:3128' }), { host: 'proxy.local', port: 3128 }, 'through a proxy');
  assert.deepEqual(serviceTarget('codex', { https_proxy: 'proxy.local:8080' }), { host: 'proxy.local', port: 8080 });
  assert.deepEqual(serviceTarget('claude', { ALL_PROXY: 'http://[::1]:9000' }), { host: '::1', port: 9000 });
  assert.deepEqual(serviceTarget('claude', { ANTHROPIC_BASE_URL: 'https://gateway.example.com/v1' }), { host: 'gateway.example.com', port: 443 }, 'a base address of its own');
  assert.deepEqual(serviceTarget('codex', { ANTHROPIC_BASE_URL: 'https://gateway.example.com' }), { host: 'api.openai.com', port: 443 });
  assert.equal(serviceTarget('claude', { HTTPS_PROXY: 'http://exa mple:80' }), null, 'an address that cannot be read');
});

test('network wait: a cancel asked while the connection is checked ends the run, never a new wait', async () => {
  const since = new Date(Date.now() - 10 * MIN).toISOString();
  const waiting = id => saveRun({
    id, title: 'Back from a wait', project: 'nope', kind: 'task', status: 'queued', created: new Date().toISOString(),
    steps: [{ agent: 'generalist', status: 'pending', instruction: 'x', tool: 'claude' }],
    prepared: true, resumeFirst: true, notBefore: since, networkWait: { tries: 1, since, until: since, kind: 'connection_failed' },
  });
  const probe = connection.probe;
  let started = () => {};
  // the connection still off: the check takes a moment and fails
  connection.probe = () => {
    started();
    return new Promise(resolve => setTimeout(() => resolve(false), 100));
  };
  try {
    // nobody cancels: it waits again, longer
    waiting('net-again');
    await execute(readRun('net-again'));
    const again = readRun('net-again');
    assert.deepEqual([again.status, again.networkWait?.tries], ['queued', 2]);
    assert.ok(Date.parse(again.notBefore) > Date.now(), 'a new wait');
    // canceled while the connection is checked
    waiting('net-cancel');
    const checking = new Promise(resolve => { started = resolve; });
    const going = execute(readRun('net-cancel'));
    await checking;
    assert.equal(cancel('net-cancel'), 'canceling');
    await going;
    const canceled = readRun('net-cancel');
    assert.deepEqual([canceled.status, canceled.notBefore ?? null, canceled.networkWait ?? null], ['canceled', null, null]);
  } finally {
    connection.probe = probe;
  }
});

test('a project with no trace: its pull request shows what the work does, never the crew, the review or Chiefmate', async () => {
  const { publicPullRequest, traceNames } = await import('../src/runs.mjs');
  const names = traceNames({ manager: { name: 'Vicente (Gerente-geral)' }, generalist: { name: 'Daniel' }, lead: { name: '' } }, { owner: 'Capitão' });
  assert.deepEqual(names, ['Vicente', 'Daniel', 'Capitão']);
  const run = {
    id: '2026-12-12-2146-generalist', title: 'Varal: material para o piloto', branch: 'wip/integracao-diarios',
    prOutcome: {
      title: 'Varal: material para o piloto com os diários',
      done: ['Escrevemos o documento com as quatro respostas.', 'O Daniel pôs no projeto a lista de 98 editais.', 'Revisado pelo Chiefmate.', 'Corrigimos a regra de duplicados.'],
      change: 'Nada muda por enquanto para quem usa o site.',
      needs: 'Quando o Aleksander enviar o endereço, guardar na variável do .env.',
    },
  };
  const checks = [{ command: 'npm test', ok: true }, { command: 'npm run build', ok: false }];
  const { title, body } = publicPullRequest(run, checks, names, 'pt-BR');
  assert.equal(title, 'Varal: material para o piloto com os diários');
  assert.equal(body, [
    '### O que foi feito', '- Escrevemos o documento com as quatro respostas.', '- Corrigimos a regra de duplicados.', '',
    '### O que muda', 'Nada muda por enquanto para quem usa o site.', '',
    '### Verificação', '- ✅ `npm test`', '- ❌ `npm run build`',
  ].join('\n'));
  for (const left of [/Daniel/, /Chiefmate/i, /Aleksander/, /Run `/, /Feito pelo/, /Precisa de você/, /veredito|verdict/i]) assert.doesNotMatch(body, left);

  // A name inside another word stays ("Danielle"), the owner's title and Claude's credit go, and a summary with nothing
  // left falls back to the title.
  const other = publicPullRequest({ ...run, prOutcome: { done: ['Danielle pediu o filtro.', 'O Capitão aprovou.'], change: 'Generated with Claude Code' } }, [], names, 'en');
  assert.equal(other.title, 'Varal: material para o piloto');
  assert.equal(other.body, '### What was done\n- Danielle pediu o filtro.');
  assert.deepEqual(publicPullRequest({ ...run, title: 'Daniel: ajustes', prOutcome: null }, [], names, 'en'), { title: 'wip/integracao-diarios', body: 'wip/integracao-diarios' });
});

test("a crew step asks the owner to choose with the context first: what it is about, where it came from, why it matters, what each option changes", async () => {
  const { promptParts } = await import('../src/runs.mjs');
  const rules = promptParts({
    run: { id: 'r', project: 'site', title: 'Fix', branch: 'work/fix', steps: [{ agent: 'generalist', part: 'Do it.' }] }, step: { agent: 'generalist', part: 'Do it.' },
    project: { name: 'Site' }, finalReview: false, previous: [], changes: '', traces: [], config: { owner: 'Ana', projects: {} }, libraries: [], base: 'main', access: {}, built: null, agents: null,
  }).flatMap(p => p.lines).join('\n');
  assert.match(rules, /needs-you "<the context, then the question, in English>" --options "<option>\|<option>" --recommend <option> --why/);
  assert.match(rules, /Ana looks after many projects and may not remember this one, so the text starts with its context in two or three plain sentences: what it is about and where it came from \(the task, or their own request\), and why the choice matters; then the question, and what each option changes in practice, one line each/);
});

test("a step reads its fronts of work with where the board items they name stand now, by a bare number or the project's code (CH-876)", async () => {
  const { promptParts } = await import('../src/runs.mjs');
  const { addItem } = await import('../src/planning.mjs');
  const { agentNowFile } = await import('../src/agents.mjs');
  const done = addItem({ project: 'site', title: 'Footer after the exam', status: 'done' });
  const coded = addItem({ project: 'site', title: 'Header', status: 'done' });
  const open = addItem({ project: 'site', title: 'Search', status: 'todo' });
  const file = agentNowFile('generalist', 'site');
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `### footer (updated ${new Date().toISOString().slice(0, 10)})\nThe daily reading goes on. Next: take #${done.id} to Ana, then SI-${coded.id}; #${open.id} after.\n`);
  const text = promptParts({
    run: { id: 'r', project: 'site', title: 'Daily reading', branch: 'work/daily', steps: [{ agent: 'generalist', part: 'Read the numbers.' }] }, step: { agent: 'generalist', part: 'Read the numbers.' },
    project: { name: 'Site' }, finalReview: false, previous: [], changes: '', traces: [], config: { owner: 'Ana', projects: { site: { name: 'Site', code: 'SI' } } }, libraries: [], base: 'main', access: {}, built: null, agents: null,
  }).flatMap(p => p.lines).join('\n');
  assert.ok(text.includes(`Next: take #${done.id} to Ana`), text);
  assert.ok(text.includes(`(Where what this names stands now: item #${done.id} done; item #${coded.id} done. This replaces what the text above says of it.)`), text);
  assert.ok(!text.includes(`item #${open.id} `), 'an open item was marked');
});

test("the final review gets what the crew searched and opened, and may take out a project note and say why it changed an instruction (defects 89, 149, 182)", async () => {
  const { crewVisits, promptParts, visitLines } = await import('../src/runs.mjs');
  const folder = mkdtempSync(path.join(process.env.CHIEFMATE_DATA, 'visits-'));
  const use = (name, input, extra = {}) => JSON.stringify({ type: 'assistant', ...extra, message: { content: [{ type: 'tool_use', id: `t${Math.random()}`, name, input }] } });
  writeFileSync(path.join(folder, '01-writer.jsonl'), [
    use('WebSearch', { query: 'the book title  review' }),
    use('WebFetch', { url: 'https://example.org/a', prompt: 'read' }),
    use('WebSearch', { query: 'the book title review' }),
    use('mcp__playwright__browser_navigate', { url: 'https://example.org/b' }, { parent_tool_use_id: 'sub1' }),
    use('Read', { file_path: 'x.md' }),
    'not json',
  ].join('\n'));
  writeFileSync(path.join(folder, '02-curator-r2.jsonl'), use('Bash', { command: 'npm test' }));
  const run = {
    id: 'r5', project: 'site', title: 'Monitor', branch: 'work/monitor',
    steps: [{ agent: 'writer', status: 'done' }, { agent: 'curator', status: 'done', attempt: { log: '02-curator-r2' } }, { agent: 'promoter', status: 'pending' }, { agent: 'designer', status: 'done' }],
    review: { agent: 'manager', status: 'running', part: 'Review it.' },
  };
  const list = crewVisits(run, folder);
  assert.deepEqual(list, [
    { step: 1, agent: 'writer', visits: [{ kind: 'search', text: 'the book title review' }, { kind: 'page', text: 'https://example.org/a' }, { kind: 'page', text: 'https://example.org/b' }] },
    { step: 2, agent: 'curator', visits: [] },
  ], 'each once, a subagent included; a step pending or with no log left out');
  const text = promptParts({
    run, step: run.review, project: { name: 'Site' }, finalReview: true, previous: [], changes: 'M a.md', traces: [], visits: list,
    config: { owner: 'Ana', projects: { site: { name: 'Site' } } }, libraries: [], base: 'main', access: {}, built: null, agents: null,
  }).flatMap(p => p.lines).join('\n');
  assert.ok(text.includes('## What the crew searched and opened'), text);
  assert.ok(text.includes('### writer (step 1)\n- searched: the book title review\n- opened: https://example.org/a\n- opened: https://example.org/b'), text);
  assert.ok(text.includes('### curator (step 2)\n- No web search and no page opened.'), text);
  assert.ok(text.includes('`node src/cli.mjs instructions note <id> --reason "<why>"` records it, linked to this run'), text);
  // The cap: at most 50 of a step, 150 in all, the rest counted.
  const many = n => Array.from({ length: n }, (_, i) => ({ kind: 'page', text: `https://example.org/${i}` }));
  const capped = visitLines([1, 2, 3, 4].map(step => ({ step, agent: 'writer', visits: many(60) }))).join('\n');
  assert.equal((capped.match(/- opened: /g) ?? []).length, 150);
  assert.equal((capped.match(/and 10 more, left out here/g) ?? []).length, 3);
  assert.ok(capped.includes('### writer (step 4)\n- ...and 60 more, left out here.'), capped);
  assert.deepEqual(visitLines([]), []);
});

test("the final review of a project with no team lead is told to record and to take out the project's notes, with its own run", async () => {
  const { promptParts } = await import('../src/runs.mjs');
  const { addMemoryLine } = await import('../src/leads.mjs');
  addMemoryLine('notes-site', 'Where the build lives.');
  const run = { id: 'r6', project: 'notes-site', title: 'Fix', branch: 'work/fix', steps: [{ agent: 'generalist', status: 'done' }], review: { agent: 'manager', status: 'running', part: 'Review it.' } };
  const text = promptParts({
    run, step: run.review, project: { name: 'Notes' }, finalReview: true, previous: [], changes: '', traces: [],
    config: { owner: 'Ana', projects: { 'notes-site': { name: 'Notes' } } }, libraries: [], base: 'main', access: {}, built: null, agents: null,
  }).flatMap(p => p.lines).join('\n');
  assert.ok(text.includes('node src/cli.mjs project-memory add notes-site "<fact>" --source "run r6"'), text);
  assert.ok(text.includes('node src/cli.mjs project-memory remove notes-site <n> (project-memory notes-site numbers them)'), text);
  assert.ok(!text.includes('## What the crew searched and opened'), 'no section without the logs read');
});

test('Codex resolves a real conflict without writing Git, then the reviewed merge reaches the local clone once', async t => {
  const { load, config, env } = await localCrew(t);
  const root = path.dirname(env.CHIEFMATE_CODEX);
  const project = config.projects.public;
  const repo = project.repository;
  Object.assign(project, { local_clone: repo, review_tool: 'codex', no_trace: false, checks: ['git diff --check HEAD'] });
  (await load('config')).saveConfig(config);
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
  const commit = text => {
    writeFileSync(path.join(repo, 'sample.txt'), text + '\n');
    git('add', 'sample.txt');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', '-c', 'commit.gpgsign=false', 'commit', '-qm', text);
    return git('rev-parse', 'HEAD');
  };
  commit('initial');
  git('checkout', '-qb', 'source');
  const head = commit('topic');
  git('checkout', '-q', 'main');
  const base = commit('later');
  const { saveRun, readRun } = await load('store');
  const { queueFix } = await load('merge');
  const { execute } = await load('runs');
  const { resume } = await load('queue');
  const old = saveRun({ id: 'sample-local', status: 'done', project: 'public', branch: 'source', base: 'main',
    delivered: repo, deliveredCommit: head, title: 'Local change', level: 2 });
  const { fix } = queueFix(old, { config });
  const copy = path.join(root, 'workspaces', 'public');
  const mode = path.join(root, 'resolve');
  writeFileSync(env.CHIEFMATE_CODEX, `
    import { existsSync, readFileSync, writeFileSync } from 'node:fs';
    import path from 'node:path';
    if (process.argv[2] === 'login') process.exit(0);
    let prompt = '';
    for await (const part of process.stdin) prompt += part;
    const worker = process.env.CHIEFMATE_STEP === '1';
    const file = 'sample.txt';
    if (worker) {
      if (!prompt.includes('Chiefmate started the merge') || !prompt.includes('sample.txt') || prompt.includes('git merge FETCH_HEAD') ||
          !readFileSync(file, 'utf8').includes('<<<<<<<')) throw Error('missing conflict');
      if (existsSync(path.join(import.meta.dirname, 'resolve'))) writeFileSync(file, 'later and topic\\n');
    } else if (readFileSync(file, 'utf8').trim() !== 'later and topic') throw Error('incomplete review');
    const say = o => console.log(JSON.stringify(o));
    say({ type: 'thread.started', thread_id: 'test' });
    say({ type: 'item.completed', item: { type: 'agent_message', text: worker ? 'Done' : "## Manager's verdict\\nRecommendation: approve." } });
    say({ type: 'turn.completed' });
  `);
  await execute(fix);
  assert.equal(fix.status, 'paused', fix.result ?? fix.note);
  assert.deepEqual(fix.halfway.files, ['sample.txt']);
  assert.equal(fix.review.status, 'pending');
  assert.equal(git('branch', '--list', fix.branch), '');
  assert.equal(readFileSync(path.join(copy, '.git', 'MERGE_HEAD'), 'utf8').trim(), head);
  writeFileSync(mode, '');
  assert.equal(resume(fix.id), 'queued');
  const again = readRun(fix.id);
  await execute(again);
  assert.equal(again.status, 'done', again.result ?? again.note);
  assert.equal(again.review.tool, 'codex');
  assert.equal(again.repair.recommended, true);
  assert.equal(again.repair.checked, git('rev-parse', again.branch));
  assert.equal(git('show', '-s', '--format=%P', again.branch), base + ' ' + head);
  assert.equal(git('show', again.branch + ':sample.txt'), 'later and topic');
  assert.equal(git('rev-parse', 'main'), base);
  assert.equal(git('rev-parse', 'source'), head);
});
