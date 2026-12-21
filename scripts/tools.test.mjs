import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const dir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-visit-'));
process.env.CHIEFMATE_DATA = dir;
process.env.CHIEFMATE_TEST = '1';
process.env.CHIEFMATE_CODEX = path.join(dir, 'stand-in.mjs');
after(() => removeTestFolder(dir));
const { codexEnvironment, codexEvents, codexStepArgs, runTool } = await import('../src/tools.mjs');
const { crewVisits, visitLines } = await import('../src/runs.mjs');
const { readAttempt } = await import('../src/resume.mjs');

test('review does not change background steps or grant extra permissions', () => {
  const base = { dir, guardFile: 'guard.json', windows: 'elevated' };
  for (const options of [{}, { autoReview: true }, { push: true }, { autoReview: true, push: true, readOnly: true }, { push: true, autoReview: true, guardFile: null }]) {
    const args = codexStepArgs({ ...base, ...options });
    assert.ok(args.includes('approval_policy="never"'));
    assert.ok(!args.some(a => a.startsWith('approvals_reviewer=')));
  }
  const writable = ['C:/Project/.git', 'C:/Personal docs'];
  const args = codexStepArgs({ ...base, autoReview: true, push: true, writable });
  assert.ok(args.includes('sandbox_workspace_write.writable_roots=["C:/Project/.git", "C:/Personal docs"]'));
  assert.ok(!args.includes('sandbox_mode="danger-full-access"'));
});

test('without the sandbox: no sandbox setting, Codex\'s reviewer for what it flags, the guard and the step\'s missing push address stay, read-only still wins', () => {
  const setting = (args, key) => args.find((a, i) => args[i - 1] === '-c' && a.startsWith(`${key}=`))?.slice(key.length + 1);
  const base = { dir, guardFile: 'guard.json', windows: 'elevated', fullAccess: true };
  const step = codexStepArgs(base);
  const live = codexStepArgs({ ...base, push: true, autoReview: true, writable: ['C:/Project/.git'] });
  for (const args of [step, live]) {
    assert.equal(setting(args, 'sandbox_mode'), '"danger-full-access"');
    assert.match(setting(args, 'approval_policy'), /granular/, 'a deletion Codex flags rejected outright');
    assert.equal(setting(args, 'approvals_reviewer'), '"auto_review"');
    assert.ok(!args.some(a => /^(windows\.sandbox|sandbox_workspace_write\.)/.test(a)), 'a sandbox setting with no sandbox');
    assert.ok(args.includes('--dangerously-bypass-hook-trust') && setting(args, 'hooks.PreToolUse'), "no guard: nothing holds what publishes");
  }
  assert.match(setting(step, 'shell_environment_policy.set'), /pushInsteadOf/, "a step's git got an address to push to");
  assert.match(setting(step, 'shell_environment_policy.exclude'), /GH_TOKEN/);
  assert.equal(setting(live, 'shell_environment_policy.set'), undefined);
  assert.equal(setting(codexStepArgs({ ...base, readOnly: true }), 'sandbox_mode'), '"read-only"', 'a member that does not edit left its read-only sandbox');
  assert.equal(setting(codexStepArgs({ ...base, fullAccess: false }), 'sandbox_mode'), '"workspace-write"');
  assert.equal(setting(codexStepArgs({ ...base, guardFile: null }), 'sandbox_mode'), '"workspace-write"', 'out of the sandbox with no guard holding what publishes');
});

test('what an agent without the sandbox is told of Windows: the owner’s account and Docker, never the sandbox’s limits', async () => {
  const { windowsToolAdvice } = await import('../src/tools.mjs');
  const full = windowsToolAdvice('elevated', { full: true });
  assert.match(full, /owner’s own Windows account, without Codex’s sandbox/);
  assert.match(full, /docker desktop start/);
  assert.match(full, /Never launch a browser executable directly/);
  assert.doesNotMatch(full, /dedicated account|restricted Windows token|CreateProcessAsUserW|EPERM|inside the sandbox/);
  assert.equal(windowsToolAdvice('unelevated', { full: true }), full);
  assert.equal(windowsToolAdvice(null, { full: true }), '');
  assert.match(windowsToolAdvice('elevated'), /dedicated account/);
});

test('new Windows app turns exclude Store modules while keeping native and custom modules', { skip: process.platform !== 'win32' }, () => {
  const modules = 'C:/User/Modules;C:/Program Files/WindowsApps/PowerShell/Modules;C:/Windows/Modules';
  const before = process.env.PSModulePath;
  const extra = { PSModulePath: modules };
  assert.equal(codexEnvironment(extra, { liveReview: true }).PSModulePath, 'C:/User/Modules;C:/Windows/Modules');
  assert.equal(codexEnvironment(extra).PSModulePath, modules);
  assert.equal(process.env.PSModulePath, before);
});

const web = (id, action, query = '', type = 'item.completed') => ({ type, item: { id, type: 'web_search', query, action } });
const browser = (tool, extra, type = 'item.completed') => ({
  type, item: { type: 'mcp_tool_call', server: 'playwright', tool, status: 'completed', ...extra },
});

test('Codex records completed searches, keeping starts out of the log and omitting interrupted calls, results and in-page patterns', () => {
  assert.deepEqual(codexEvents(web('a', { type: 'other' }, '', 'item.started')), [{ kind: 'action', tool: 'WebSearch', input: {}, unlogged: true }],
    'a start still tells the callers that allow no tool that one was used');
  assert.deepEqual(codexEvents(web('a', { type: 'search', query: 'paper size' }, 'paper size')),
    [{ kind: 'action', tool: 'WebSearch', input: { query: 'paper size' } }]);
  assert.equal(codexEvents(web('b', undefined, 'legacy search'))[0].input.query, 'legacy search');
  assert.deepEqual(codexEvents(web('c', { type: 'find_in_page', pattern: 'needle' }, 'needle')), []);
  assert.deepEqual(codexEvents(web('d', { type: 'other' })), []);
  assert.deepEqual(codexEvents(web('d', { type: 'search', queries: ['alpha', 'alpha', 'beta', null] })).map(a => a.input.query), ['alpha', 'beta']);
  const failed = web('d', { type: 'search', query: 'not sent' });
  failed.item.status = 'failed';
  assert.deepEqual(codexEvents(failed), []);
  assert.deepEqual(codexEvents(web('e', { type: 'open_page', url: 'file:///private' })), []);
  assert.deepEqual(codexEvents(web('f', { type: 'search', query: '   ' })), []);
});

test('browser calls never copy scripts, arguments, page contents or failed destinations into the review', () => {
  for (const status of ['failed', 'cancelled']) {
    assert.deepEqual(codexEvents(browser('browser_navigate', { status, arguments: { url: 'https://example.org/failed' } })), []);
  }
  assert.deepEqual(codexEvents(browser('browser_navigate', { arguments: { url: 'about:blank' } })), []);
  assert.deepEqual(codexEvents(browser('browser_run_code_unsafe', {
    arguments: { code: 'await page.goto("https://private.example")' },
    result: { content: [{ type: 'text', text: 'private https://example.org/' }] },
  })), []);
});

test('a Codex step carries distinct searches, opened pages and browser limitations through the log to review', async () => {
  const events = [
    { type: 'thread.started', thread_id: 'test' },
    web('a', { type: 'other' }, '', 'item.started'),
    web('b', { type: 'other' }, '', 'item.started'),
    web('a', { type: 'search', query: 'paper size' }, 'paper size'),
    web('c', { type: 'search', query: 'paper size' }),
    web('d', { type: 'open_page', url: 'https://person:private@example.org/paper?key=private#private' }),
    web('e', { type: 'search', query: 'see https://example.org/manual?key=private#private' }),
    browser('browser_navigate', { arguments: { url: 'https://user:private@example.net/account/private?token=private', note: 'private' } }),
    browser('browser_run_code_unsafe', { arguments: { code: 'private' } }, 'item.started'),
    { type: 'turn.completed' },
  ];
  writeFileSync(process.env.CHIEFMATE_CODEX, 'for await (const chunk of process.stdin) {}\n' +
    'for (const event of ' + JSON.stringify(events) + ') console.log(JSON.stringify(event));');
  const log = path.join(dir, '01-writer.jsonl');
  const told = [];
  const result = await runTool('codex', { dir, log, prompt: 'test', spend: false, onEvent: e => e.type === 'action' && told.push(e.tool) }).promise;
  assert.ok(result.ok, result.error);
  const recorded = readFileSync(log, 'utf8');
  assert.doesNotMatch(recorded, /private/);
  assert.equal((recorded.match(/"name":"WebSearch"/g) ?? []).length, 3);
  assert.equal(told.filter(tool => tool === 'WebSearch').length, 5, 'the two starts are told, not logged');
  const run = { steps: [{ agent: 'writer', status: 'done' }] };
  const lines = visitLines(crewVisits(run, dir)).join('\n');
  assert.equal((lines.match(/searched: paper size/g) ?? []).length, 1);
  assert.match(lines, /opened: https:\/\/example.org\/paper\n/);
  assert.match(lines, /opened: https:\/\/example.net/);
  assert.match(lines, /browser script/i);
  assert.doesNotMatch(lines, /No web search|private|account|token=/);
  assert.deepEqual(readAttempt(log).visits.slice(0, 4), ['paper size', 'paper size', 'https://example.org/paper', 'see https://example.org/manual']);
});

test('a browser script alone does not prove which pages were opened', () => {
  const record = { type: 'tool_use', name: 'mcp__playwright__browser_run_code_unsafe', input: {} };
  writeFileSync(path.join(dir, '01-writer.jsonl'), JSON.stringify({ type: 'assistant', message: { content: [record, record] } }));
  const lines = visitLines(crewVisits({ steps: [{ agent: 'writer', status: 'done' }] }, dir)).join('\n');
  assert.equal((lines.match(/browser script/gi) ?? []).length, 1);
  assert.doesNotMatch(lines, /No web search|opened: /);
});

test("Codex's sign-in: yes or no as codex login status answers, unknown when it can't be asked from here", async () => {
  const { codexSignIn, signedIn } = await import('../src/tools.mjs');
  const program = process.env.CHIEFMATE_CODEX;
  try {
    writeFileSync(program, "process.exit(process.argv.includes('login') && process.argv.includes('status') ? 0 : 3);\n");
    assert.equal(await codexSignIn(), 'yes');
    assert.equal(await signedIn('codex'), true);
    writeFileSync(program, 'console.log("Not logged in"); process.exit(1);\n');
    assert.equal(await codexSignIn(), 'no');
    // a program that can't be started (a restricted environment's EPERM, or none there): never "not signed in"
    process.env.CHIEFMATE_CODEX = path.join(dir, 'missing', 'codex.exe');
    assert.equal(await codexSignIn(), 'unknown');
    assert.equal(await signedIn('codex'), false, 'a sign-in that could not be checked counted as one');
  } finally {
    process.env.CHIEFMATE_CODEX = program;
  }
});
