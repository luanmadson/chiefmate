// Tests of Chiefmate's guard for the steps on Codex (src/codexguard.mjs) and of what a step on Codex gets on Codex's
// command line (src/tools.mjs codexStepArgs, codexServers, codexEnvironment): what the guard refuses and lets run, that
// it never fails open and is tried before the step, the network, the read-only sandbox of an agent that doesn't edit,
// MCP servers with their secrets off the command line and the records, and git without an address to push to. They keep
// their own data folder (CHIEFMATE_DATA when given, else a temporary one removed at the end).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-codexguard-'));
process.env.CHIEFMATE_TEST = '1';
const { askedRule, deniedCommands, deniedPaths, guard, GUARD_PROBE, guardVerdict, PUBLISHING } = await import('../src/codexguard.mjs');
const { codexEnvironment, codexServers, codexStepArgs, codexWindowsSandbox, GROK_DENY, guardWorks, toml } = await import('../src/tools.mjs');
const { denyRules } = await import('../src/access.mjs');
const { codexReadOnly, codexTools, shownArgs, shownServer } = await import('../src/runs.mjs');
const { ASK_FIRST } = await import('../src/sessions.mjs');

after(() => {
  if (own) rmSync(process.env.CHIEFMATE_DATA, { recursive: true, force: true });
});

const HOME = 'C:/Users/ana';
const CHIEFMATE = 'C:/Users/ana/Documents/GitHub/chiefmate';
const COPY = `${CHIEFMATE}/workspaces/site`;
const rules = { paths: deniedPaths([...denyRules(`${CHIEFMATE}/data`), ...denyRules(`${CHIEFMATE}/workspaces/blog`), ...denyRules(`${CHIEFMATE}/secret.txt`, false)]), commands: [] };
const call = (command, cwd = COPY) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd });
const verdict = (command, cwd) => guardVerdict(call(command, cwd), rules, HOME);

test('Windows refuses the direct headless launches seen in a task and a session, with no permission to release them', () => {
  const live = { session: true, paths: [], asks: ASK_FIRST, allowed: ASK_FIRST };
  for (const command of ['gh auth token', 'gh.exe auth status --show-token', 'cat $env:CHIEFMATE_GIT_SIGNIN', 'ls $env:GH_CONFIG_DIR']) {
    assert.match(guardVerdict(call(command), live, HOME, 'win32'), /sign-in is private/);
  }
  assert.equal(guardVerdict(call('gh auth status'), live, HOME, 'win32'), null);
  for (const command of [
    'chrome-headless-shell.exe --dump-dom data:text/html,Test',
    '& "C:\\Program Files\\Chromium\\chrome.exe" --headless --screenshot',
    '$headless=(Get-ChildItem "$env:LOCALAPPDATA/ms-playwright/chromium_headless_shell-1255" -Recurse -Filter *.exe).FullName\n& $headless --disable-gpu --dump-dom data:text/html,Test',
    '$headless="chrome-headless-shell.exe"; $flags=@("--single-process"); & $headless @flags',
    'Start-Process -FilePath $browser -ArgumentList "--headless=new"',
  ]) {
    for (const policy of [rules, live]) assert.match(guardVerdict(call(command), policy, HOME, 'win32'), /direct browser launch/, command);
    assert.equal(guardVerdict(call(command), rules, HOME, 'linux'), null);
  }
  for (const command of ['rg chrome-headless-shell.exe docs', 'Get-Process chrome-headless-shell', 'chrome.exe --version',
    'python preview.py', 'node tests/render.cjs', 'Get-ChildItem C:/ms-playwright/chromium_headless_shell-1255']) {
    assert.equal(guardVerdict(call(command), rules, HOME, 'win32'), null, command);
  }
});

test('a dedicated Windows sandbox only with a setup marker in the chosen home, on start and resume', async () => {
  const home = mkdtempSync(path.join(process.env.CHIEFMATE_DATA, 'sandbox-'));
  const marker = path.join(home, '.sandbox', 'setup_marker.json');
  assert.equal(codexWindowsSandbox(home, 'win32'), 'unelevated');
  mkdirSync(path.dirname(marker));
  for (const text of ['{', '{}', '{"version":5,"online_username":"abc"}']) {
    writeFileSync(marker, text);
    assert.equal(codexWindowsSandbox(home, 'win32'), 'unelevated');
  }
  writeFileSync(marker, JSON.stringify({ version: 5, online_username: 'one', offline_username: 'two' }));
  assert.equal(codexWindowsSandbox(home, 'win32'), 'elevated');
  assert.equal(codexWindowsSandbox(home, 'linux'), null);
  const { codexArgs } = await import('../src/sessions.mjs');
  const { toolLines } = await import('../src/runs.mjs');
  for (const windows of ['unelevated', 'elevated']) {
    const options = { windows, guardFile: 'C:/g.json' };
    const resumed = { resume: true, id: 'thread' };
    const args = codexStepArgs({ ...options, dir: COPY, session: resumed });
    const live = codexArgs({ cwd: COPY, turns: 1, toolSession: 'thread' }, [], 'Rules', { ...options, writable: [COPY + '/.git'] });
    for (const a of [args, live]) {
      assert.ok(a.includes('windows.sandbox="' + windows + '"'));
      assert.ok(a.includes('sandbox_mode="workspace-write"') && a.includes('--ignore-user-config') && a.some(x => x.startsWith('hooks.PreToolUse=')));
    }
    assert.ok(args.some(x => x.includes('pushInsteadOf')) && !args.some(x => x.includes('writable_roots')));
    assert.ok(live.some(x => x.includes('writable_roots')) && !live.some(x => x.includes('pushInsteadOf')));
    for (const advice of [live.join(' '), toolLines('codex', windows).join(' ')]) {
      assert.match(advice, /Never launch a browser executable directly/);
      assert.match(advice, windows === 'elevated' ? /dedicated account/ : /restricted Windows token/);
    }
  }
});

test('the deny rules of a step, as the paths its guard keeps it from reading', () => {
  assert.deepEqual(rules.paths, [`${CHIEFMATE}/data`, `${CHIEFMATE}/workspaces/blog`, `${CHIEFMATE}/secret.txt`]);
  assert.deepEqual(deniedPaths(['Edit(//c/x/**)', 'Bash(git push:*)']), [], 'a rule that is not a read taken as a path');
});

test('what publishes is refused, written in any way a command line writes it', () => {
  for (const command of [
    'git push origin main', 'git -C . push', 'git -c remote.origin.pushurl=https://x push', 'git --no-pager push', 'git "push"', 'git.exe push --force',
    '& "C:\\Program Files\\Git\\cmd\\git.exe" push', 'git remote add x y', 'git remote -v',
    'git send-pack x', 'git-send-pack x', 'gh pr create --fill', 'gh.exe pr merge 3', 'GH pr list', 'gh repo create x', 'gh api repos/x', 'gh gist create a',
    'gh release create v1', 'gh workflow run x', 'gh secret set X', 'curl https://api.github.com/repos/x', 'curl https://uploads.github.com/x',
    'tailscale serve 80', 'tailscale funnel 443', 'npm test && git push', 'echo hi; gh pr view',
  ]) assert.match(verdict(command) ?? '', /publishes/, `let through: ${command}`);
  // each word of Grok's list is the guard's too
  assert.equal(PUBLISHING.length, GROK_DENY.length);
});

test('a search for those words, or another command, runs: only the command itself is refused', () => {
  for (const command of [
    'git log --oneline -1', 'git status', 'git diff', 'npm test', 'grep -r "high priority" docs', 'node scripts/pushd.js', 'git branch -r', 'echo digit push',
    'git grep push', 'git ls-remote origin', 'git log --grep=push', 'git log --grep remote', 'rg push docs', 'git config remote.origin.url', 'gh issue list',
    'ls ghost/pr', 'cat README.md', 'node C:/Users/ana/Documents/GitHub/chiefmate/src/cli.mjs needs-you "Sign in"',
  ]) assert.equal(verdict(command), null, `refused: ${command}`);
});

test("the agent's own command rules: a team lead's git commit is refused", () => {
  const own = { ...rules, commands: deniedCommands(['Edit', 'Write', 'Bash(git commit:*)', 'Bash(npm publish)', 'Read(//c/x/**)']) };
  assert.deepEqual(own.commands, [['git', 'commit'], ['npm', 'publish']]);
  assert.match(guardVerdict(call('git commit -m "x"'), own, HOME) ?? '', /agent's own rules/);
  assert.match(guardVerdict(call('npm publish --access public'), own, HOME) ?? '', /agent's own rules/);
  assert.equal(guardVerdict(call('git log --grep=commit'), own, HOME), null);
  assert.equal(codexReadOnly({ disallowed: ['Edit', 'Write'] }), true, "a lead's step could edit on Codex");
  assert.equal(codexReadOnly({ disallowed: ['Bash(x:*)'] }), false);
  assert.equal(codexReadOnly({}), false);
});

test("a folder the step may not read is refused, by its whole path, from home, or relative to the step's folder", () => {
  for (const command of [
    `Get-Content ${CHIEFMATE}/data/config.json`, 'type C:\\Users\\ana\\Documents\\GitHub\\chiefmate\\data\\plan.json', 'cat /c/Users/ana/Documents/GitHub/chiefmate/data/x',
    'ls ~/Documents/GitHub/chiefmate/data', 'Get-ChildItem $env:USERPROFILE\\Documents\\GitHub\\chiefmate\\data', 'dir %USERPROFILE%\\Documents\\GitHub\\chiefmate\\data',
    'cat ../../data/config.json', 'ls ../blog', 'Get-Content "..\\blog\\notes.md"', `node -e "x" --file=${CHIEFMATE}/secret.txt`, `cat "${CHIEFMATE.toUpperCase()}/DATA/X"`,
  ]) assert.match(verdict(command) ?? '', /may not read/, `let through: ${command}`);
  for (const command of ['cat data/fixture.json', `ls ${CHIEFMATE}/database`, 'ls ../blogs', `cat ${CHIEFMATE}/src/cli.mjs`, 'ls ..', 'cat ./docs/a.md']) {
    assert.equal(verdict(command), null, `refused: ${command}`);
  }
});

test('the guard never fails open: no rules, a call it cannot read, one with no command or an error of its own refuse', async () => {
  assert.match(guardVerdict(call('git status'), null, HOME), /no rules/);
  assert.match(guardVerdict(call('git status'), {}, HOME), /no rules/);
  assert.match(guardVerdict({ tool_name: 'Bash', tool_input: {} }, rules, HOME) ?? '', /no command/, 'a call with no command let through');
  assert.match(guardVerdict({ tool_name: 'Bash' }, rules, HOME) ?? '', /no command/);
  assert.match(guardVerdict(call('  '), rules, HOME) ?? '', /no command/);
  assert.match(guardVerdict({ tool_input: { command: ['git', 'push'] } }, rules, HOME), /publishes/, 'a command as a list let through');
  const dir = mkdtempSync(path.join(process.env.CHIEFMATE_DATA, 'guard-'));
  const file = path.join(dir, 'rules.json');
  writeFileSync(file, JSON.stringify(rules));
  assert.deepEqual(guard(file, JSON.stringify(call('git status')), HOME), { code: 0, reason: null });
  assert.equal(guard(file, 'not json', HOME).code, 2);
  assert.equal(guard(path.join(dir, 'missing.json'), JSON.stringify(call('git status')), HOME).code, 2);
  // As Codex runs it: the call on standard input, the rules file as its argument; exit code 2 with the reason on standard error.
  const script = fileURLToPath(new URL('../src/codexguard.mjs', import.meta.url));
  const run = (input, rulesFile = file) => spawnSync(process.execPath, [script, rulesFile], { input, encoding: 'utf8' });
  const refused = run(JSON.stringify(call('git push')));
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /publishes/);
  assert.equal(run(JSON.stringify(call('git status'))).status, 0);
  assert.equal(run(JSON.stringify(call('git status')), path.join(dir, 'missing.json')).status, 2, 'ran with no rules');
  // Before each step, as Codex will run it (through a shell, with "node" from the path).
  assert.equal(await guardWorks(file), true, "the guard didn't answer as Codex will run it");
  assert.equal(await guardWorks(file, { ...process.env, PATH: '', Path: '' }), false, 'a guard that cannot start taken as working');
  assert.equal(await guardWorks(path.join(dir, 'missing.json')), false, 'a guard with no rules taken as working');
});

test("a step on Codex: the network, its MCP servers, the guard before each command, a git that can't push, read-only for a lead", async () => {
  const servers = await codexServers({
    playwright: { command: 'npx', args: ['@playwright/mcp', '--config', 'C:/a b/c.json'], env: { DB_URL: 'postgres://u:p-000@h/db', API_KEY: 'k-123', PATH: 'C:/bin' } },
    'web site': { type: 'http', url: 'https://x/mcp', headers: { 'X-Id': 'h-456' }, headersHelper: 'helper' },
    broken: { type: 'http', url: 'https://z/mcp', headersHelper: 'fails' },
    other: { command: 'node', args: ['b.js'], env: { API_KEY: 'k-999' } },
    same: { command: 'node', args: ['c.js'], env: { API_KEY: 'k-123' } },
    codexy: { command: 'node', args: ['d.js'], env: { OPENAI_API_KEY: 'o-1' } },
    old: { type: 'sse', url: 'https://y' },
  }, { helper: async command => (command === 'helper' ? { headers: { Authorization: 'Bearer s-789' } } : { error: 'its headersHelper failed (code 1)' }) });
  assert.deepEqual(servers.problems, [
    'broken: its headersHelper failed (code 1)', "other: its API_KEY differs from another server's, and Codex gives a name one value",
    "codexy: its environment sets OPENAI_API_KEY, one of Codex's own settings", "old: Codex can't start this kind of server",
  ]);
  const args = codexStepArgs({ dir: COPY, model: 'gpt-x', session: {}, servers, guardFile: 'C:/data/runs/r/01-writer.guard.json' });
  const settings = args.filter((a, i) => args[i - 1] === '-c');
  const setting = key => settings.find(s => s.startsWith(`${key}=`))?.slice(key.length + 1);
  assert.equal(setting('sandbox_mode'), '"workspace-write"', 'the sandbox changed');
  assert.equal(setting('sandbox_workspace_write.network_access'), 'true');
  assert.equal(setting('sandbox_workspace_write.writable_roots'), undefined, "a folder for reading made writable");
  assert.ok(args.includes('--dangerously-bypass-hook-trust'), "the guard needs a trust Codex won't ask anyone for");
  assert.match(setting('hooks.PreToolUse'), /^\[\{matcher = "Bash", hooks = \[\{type = "command", command = "node \\".+codexguard\.mjs\\" \\"C:\/data\/runs\/r\/01-writer\.guard\.json\\"", timeout = 30\}\]\}\]$/);
  assert.match(setting('shell_environment_policy.set'), /GIT_CONFIG_COUNT = "5".*GIT_CONFIG_KEY_0 = "url\.no-push:\/\/\.pushInsteadOf", GIT_CONFIG_VALUE_0 = "https:\/\/"/);
  // the servers: their secrets in Codex's environment, never on its command line, and kept from the step's commands
  assert.equal(setting('mcp_servers.playwright'), '{command = "npx", args = ["@playwright/mcp", "--config", "C:/a b/c.json"], env = {PATH = "C:/bin"}, env_vars = ["DB_URL", "API_KEY"], default_tools_approval_mode = "approve", startup_timeout_sec = 60}');
  assert.equal(setting('mcp_servers.same'), '{command = "node", args = ["c.js"], env_vars = ["API_KEY"], default_tools_approval_mode = "approve", startup_timeout_sec = 60}', 'the same value under the same name refused');
  assert.equal(setting('mcp_servers."web site"'), '{url = "https://x/mcp", env_http_headers = {X-Id = "CHIEFMATE_MCP_1", Authorization = "CHIEFMATE_MCP_2"}, default_tools_approval_mode = "approve", startup_timeout_sec = 60}');
  for (const left of ['broken', 'other', 'codexy', 'old']) assert.equal(setting(`mcp_servers.${left}`), undefined, `${left} given to Codex`);
  assert.deepEqual(servers.env, { DB_URL: 'postgres://u:p-000@h/db', API_KEY: 'k-123', CHIEFMATE_MCP_1: 'h-456', CHIEFMATE_MCP_2: 'Bearer s-789' });
  assert.equal(setting('shell_environment_policy.exclude'), '["CHIEFMATE_MCP_*", "DB_URL", "API_KEY"]');
  assert.ok(!args.some(a => /k-123|k-999|h-456|s-789|p-000|o-1/.test(a)), 'a secret on the command line');
  // A team lead (no edit): read-only, the network as Windows' sandbox leaves it.
  const lead = codexStepArgs({ dir: COPY, session: {}, guardFile: 'C:/g.json', readOnly: true });
  assert.ok(lead.includes('sandbox_mode="read-only"') && !lead.some(a => /network_access/.test(a)) && lead.some(a => a.startsWith('hooks.PreToolUse=')));
  // Without a guard (a step never starts so, src/runs.mjs): no hook, and still no address to push to.
  const bare = codexStepArgs({ dir: COPY, session: {} });
  assert.ok(!bare.some(a => /hooks\./.test(a)) && !bare.includes('--dangerously-bypass-hook-trust') && bare.some(a => /pushInsteadOf/.test(a)));
  // Going on in the same session: the same rules.
  const resumed = codexStepArgs({ dir: COPY, session: { resume: true, id: 't1' }, guardFile: 'C:/g.json', servers });
  assert.deepEqual(resumed.slice(0, 2), ['exec', 'resume']);
  assert.ok(resumed.some(a => a.startsWith('hooks.PreToolUse=')) && resumed.some(a => a.startsWith('mcp_servers.playwright=')));
  assert.equal(toml({ a: 'x"y\\z', b: [1, true], c: null }), '{a = "x\\"y\\\\z", b = [1, true]}');
});

test("a live session on Codex: what waits for the owner's card is read as the card reads it, and each refusal is written down", async () => {
  const dir = mkdtempSync(path.join(process.env.CHIEFMATE_DATA, 'live-'));
  const refusals = path.join(dir, 's1.refused.jsonl');
  const live = { session: true, owner: 'Ana', paths: deniedPaths(denyRules(`${CHIEFMATE}/data/secrets`)), asks: ASK_FIRST, allowed: [], refusals };
  const check = (command, rules = live) => guardVerdict(call(command), rules, HOME);
  for (const command of ['git push origin main', 'git -C . push', 'git -c x=y push', 'npm test && git push', 'gh pr create --fill', 'gh pr -R o/r merge 1', 'gh pr -R o/r view 1', 'gh repo delete x', 'git remote add x y']) {
    assert.match(check(command) ?? '', /until Ana allows it: .*a card in the app/, `let through: ${command}`);
  }
  // what a Claude Code session runs without asking runs here too: commits, GitHub's reads, any other command
  for (const command of ['git commit -m x', 'git status', 'gh pr view 1', 'gh pr list', 'gh api repos/x', 'gh issue list', 'curl https://api.github.com/x', 'git log --grep=push']) {
    assert.equal(check(command), null, `refused: ${command}`);
  }
  assert.match(check(`cat ${CHIEFMATE}/data/secrets/key`) ?? '', /no live session reads/);
  // a yes: that rule's commands run, written in any of those ways; the others still wait
  const pushed = { ...live, allowed: ['Bash(git push:*)'] };
  assert.equal(check('git -C . push', pushed), null);
  assert.match(check('git push && gh pr create --fill', pushed) ?? '', /"gh pr create --fill"/, 'the part still waiting not named');
  // the card names the rule the guard read: a yes to it lets the command run (no card that a yes cannot release)
  assert.equal(askedRule(ASK_FIRST, 'git -C . push'), 'Bash(git push:*)');
  assert.equal(askedRule(ASK_FIRST, 'gh pr -R o/r merge 1'), 'Bash(gh pr -*)');
  assert.equal(check('gh pr -R o/r merge 1', { ...live, allowed: ['Bash(gh pr -*)'] }), null);
  assert.equal(askedRule(ASK_FIRST, 'git status'), null);
  // as Codex runs it: each refusal written down with its call's id, the probe and what runs never
  const file = path.join(dir, 's1.json');
  writeFileSync(file, JSON.stringify(live));
  assert.equal(guard(file, JSON.stringify({ ...call('git push origin x'), tool_use_id: 'u1' }), HOME).code, 2);
  assert.equal(guard(file, JSON.stringify(call(GUARD_PROBE)), HOME).code, 2);
  assert.equal(guard(file, JSON.stringify(call('git status')), HOME).code, 0);
  const written = readFileSync(refusals, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.deepEqual(written.map(r => [r.id, r.command]), [['u1', 'git push origin x']]);
  // tried before each turn with its probe: a session where the owner allowed the push has a guard that answers
  writeFileSync(file, JSON.stringify({ ...live, allowed: ASK_FIRST }));
  assert.equal(await guardWorks(file), true, 'a guard with everything allowed taken as not working');
  assert.equal(readFileSync(refusals, 'utf8').trim().split('\n').length, 1, 'the probe written down as a refusal');
  // a step's guard: the rules for an option before the action left out (the actions' own rules read it)
  assert.deepEqual(deniedCommands(['Bash(gh pr merge:*)', 'Bash(gh pr -*)']), [['gh', 'pr', 'merge']]);
  assert.match(guardVerdict(call('gh pr -R o/r merge 1'), { ...rules, commands: deniedCommands(['Bash(gh pr merge:*)']) }, HOME) ?? '', /publishes|own rules/);
});

test("a live session's turn on Codex: its folders to write, its git with its addresses, the owner's images and the instructions", () => {
  const live = codexStepArgs({ dir: COPY, session: {}, guardFile: 'C:/g.json', writable: [`${COPY}/.git`, 'C:/lib/docs'], push: true, images: ['C:/a.png', 'C:/b.png'], instructions: 'Be "brief".' });
  const settings = live.filter((a, i) => live[i - 1] === '-c');
  const setting = key => settings.find(s => s.startsWith(`${key}=`))?.slice(key.length + 1);
  assert.deepEqual(live.slice(0, 6), ['exec', '-i', 'C:/a.png', '-i', 'C:/b.png', '--json'], 'the images not ended before the rest');
  assert.equal(setting('sandbox_workspace_write.writable_roots'), `["${COPY}/.git", "C:/lib/docs"]`);
  assert.equal(setting('shell_environment_policy.set'), undefined, 'a session whose push the owner allows has no address to push to');
  assert.equal(setting('developer_instructions'), '"Be \\"brief\\"."');
  assert.ok(live.includes('--ignore-user-config') && setting('hooks.PreToolUse') && setting('sandbox_workspace_write.network_access') === 'true');
  // read-only (a step's lead): no folder made writable
  assert.equal(codexStepArgs({ dir: COPY, session: {}, readOnly: true, writable: ['C:/x'] }).some(a => /writable_roots/.test(a)), false);
});

test("the records of a step: an MCP server's environment and headers hidden, on Claude Code's command line too", () => {
  assert.deepEqual(shownServer({ command: 'npx', args: ['a'], env: { API_KEY: 'k' } }), { command: 'npx', args: ['a'], env: { API_KEY: '(hidden)' } });
  assert.deepEqual(shownServer({ type: 'http', url: 'u', headers: { A: 'b' }, headersHelper: 'h' }), { type: 'http', url: 'u', headers: { A: '(hidden)' }, headersHelper: 'h' });
  const shown = shownArgs(['-p', '--mcp-config', JSON.stringify({ mcpServers: { x: { url: 'u', headers: { Authorization: 'Bearer s' } } } }), '--model', 'm']);
  assert.ok(!shown.join(' ').includes('Bearer s') && shown.includes('--model'));
  assert.deepEqual(shownArgs(['--mcp-config', 'not json']), ['--mcp-config', '(hidden)']);
});

test("Codex's environment: Chiefmate's Node.js first and no Store app folder on its path", () => {
  const key = Object.keys(process.env).find(k => k.toLowerCase() === 'path') ?? 'PATH';
  const before = process.env[key];
  process.env[key] = ['C:\\Users\\ana\\AppData\\Local\\Microsoft\\WindowsApps', 'C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.1.0_x64__8wekyb3d8bbwe', 'C:\\Tools', path.dirname(process.execPath)].join(path.delimiter);
  try {
    const env = codexEnvironment({});
    const parts = env[Object.keys(env).find(k => k.toLowerCase() === 'path')].split(path.delimiter);
    assert.equal(parts[0], path.dirname(process.execPath));
    assert.equal(parts.filter(p => p === path.dirname(process.execPath)).length, 1, "Node.js's folder twice");
    if (process.platform === 'win32') assert.deepEqual(parts.slice(1), ['C:\\Tools']);
  } finally {
    process.env[key] = before;
  }
});

test('the context report of a step on Codex: its MCP tools, and the commands, edits and folders it may not use', () => {
  const { tools, disallowed } = codexTools({ tools: ['mcp__playwright'] }, { denied: denyRules(`${CHIEFMATE}/data`) }, { disallowed: ['Edit', 'Write', 'Bash(git commit:*)'] });
  assert.deepEqual(tools, ['mcp__playwright']);
  for (const x of ['Shell: git … push', 'Shell: git … commit', 'Edit, Write (read-only sandbox)', `Read: ${CHIEFMATE}/data`]) assert.ok(disallowed.includes(x), x);
});
