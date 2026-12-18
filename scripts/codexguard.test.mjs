// Tests of Chiefmate's guard for the steps on Codex (src/codexguard.mjs) and of what a step on Codex gets on Codex's
// command line (src/tools.mjs codexStepArgs, codexEnvironment): what the guard refuses and lets run, that it never
// fails open, and the network, folders, MCP servers and git without an address to push to. They keep their own data
// folder (CHIEFMATE_DATA when given, else a temporary one removed at the end).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-codexguard-'));
process.env.CHIEFMATE_TEST = '1';
const { deniedPaths, guard, guardVerdict, PUBLISHING } = await import('../src/codexguard.mjs');
const { codexEnvironment, codexServer, codexStepArgs, GROK_DENY, toml } = await import('../src/tools.mjs');
const { denyRules } = await import('../src/access.mjs');
const { codexTools } = await import('../src/runs.mjs');

after(() => {
  if (own) rmSync(process.env.CHIEFMATE_DATA, { recursive: true, force: true });
});

const HOME = 'C:/Users/ana';
const CHIEFMATE = 'C:/Users/ana/Documents/GitHub/chiefmate';
const COPY = `${CHIEFMATE}/workspaces/site`;
const rules = { paths: deniedPaths([...denyRules(`${CHIEFMATE}/data`), ...denyRules(`${CHIEFMATE}/workspaces/blog`), ...denyRules(`${CHIEFMATE}/secret.txt`, false)]) };
const call = (command, cwd = COPY) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd });
const verdict = (command, cwd) => guardVerdict(call(command, cwd), rules, HOME);

test('the deny rules of a step, as the paths its guard keeps it from reading', () => {
  assert.deepEqual(rules.paths, [`${CHIEFMATE}/data`, `${CHIEFMATE}/workspaces/blog`, `${CHIEFMATE}/secret.txt`]);
  assert.deepEqual(deniedPaths(['Edit(//c/x/**)', 'Bash(git push:*)']), [], 'a rule that is not a read taken as a path');
});

test('what publishes is refused, written in any way a command line writes it', () => {
  for (const command of [
    'git push origin main', 'git -C . push', 'git.exe push --force', '& "C:\\Program Files\\Git\\cmd\\git.exe" push', 'git remote add x y', 'git remote -v',
    'git send-pack x', 'git-send-pack x', 'gh pr create --fill', 'gh.exe pr merge 3', 'GH pr list', 'gh repo create x', 'gh api repos/x', 'gh gist create a',
    'gh release create v1', 'gh workflow run x', 'gh secret set X', 'curl https://api.github.com/repos/x', 'curl https://uploads.github.com/x',
    'tailscale serve 80', 'tailscale funnel 443', 'npm test && git push', 'echo hi; gh pr view',
  ]) assert.match(verdict(command) ?? '', /publishes/, `let through: ${command}`);
  // each word of Grok's list is the guard's too
  assert.equal(PUBLISHING.length, GROK_DENY.length);
});

test('a word that only contains those words runs', () => {
  for (const command of [
    'git log --oneline -1', 'git status', 'git diff', 'npm test', 'grep -r "high priority" docs', 'node scripts/pushd.js', 'git branch -r', 'echo digit push',
    'git log --grep=remotes', 'ls ghost/pr', 'cat README.md', 'node C:/Users/ana/Documents/GitHub/chiefmate/src/cli.mjs needs-you "Sign in"',
  ]) assert.equal(verdict(command), null, `refused: ${command}`);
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

test('the guard never fails open: no rules, a call it cannot read or an error of its own refuse', () => {
  assert.match(guardVerdict(call('git status'), null, HOME), /no rules/);
  assert.match(guardVerdict(call('git status'), {}, HOME), /no rules/);
  assert.equal(guardVerdict({ tool_name: 'mcp__x__y', tool_input: { url: 'x' } }, rules, HOME), null, "a call that isn't a shell command refused");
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
});

test("a step on Codex: the network, its folders and MCP servers, the guard before each command and a git that can't push", () => {
  const args = codexStepArgs({
    dir: COPY, model: 'gpt-x', session: {}, writable: ['C:\\Docs\\site', 'D:/library'], guardFile: 'C:/data/runs/r/01-writer.guard.json',
    mcpServers: { playwright: { command: 'npx', args: ['@playwright/mcp', '--config', 'C:/a b/c.json'] }, 'web site': { type: 'http', url: 'https://x/mcp', headers: { Auth: 'k' } }, old: { type: 'sse', url: 'https://y' } },
  });
  const settings = args.filter((a, i) => args[i - 1] === '-c');
  const setting = key => settings.find(s => s.startsWith(`${key}=`))?.slice(key.length + 1);
  assert.equal(setting('sandbox_mode'), '"workspace-write"', 'the sandbox changed');
  assert.equal(setting('sandbox_workspace_write.network_access'), 'true');
  assert.equal(setting('sandbox_workspace_write.writable_roots'), '["C:/Docs/site", "D:/library"]');
  assert.ok(args.includes('--dangerously-bypass-hook-trust'), "the guard needs a trust Codex won't ask anyone for");
  assert.match(setting('hooks.PreToolUse'), /^\[\{matcher = "Bash", hooks = \[\{type = "command", command = "node \\".+codexguard\.mjs\\" \\"C:\/data\/runs\/r\/01-writer\.guard\.json\\"", timeout = 30\}\]\}\]$/);
  assert.match(setting('shell_environment_policy.set'), /GIT_CONFIG_COUNT = "5".*GIT_CONFIG_KEY_0 = "url\.no-push:\/\/\.pushInsteadOf", GIT_CONFIG_VALUE_0 = "https:\/\/"/);
  assert.equal(setting('mcp_servers.playwright'), '{command = "npx", args = ["@playwright/mcp", "--config", "C:/a b/c.json"], default_tools_approval_mode = "approve", startup_timeout_sec = 60}');
  assert.equal(setting('mcp_servers."web site"'), '{url = "https://x/mcp", http_headers = {Auth = "k"}, default_tools_approval_mode = "approve", startup_timeout_sec = 60}');
  assert.equal(setting('mcp_servers.old'), undefined, 'a server Codex cannot start given to it');
  assert.equal(codexServer(null), null);
  // Without a guard (none was written): no network, and no hook.
  const bare = codexStepArgs({ dir: COPY, session: {} });
  assert.ok(!bare.some(a => /network_access|hooks\.|pushInsteadOf/.test(a)) && !bare.includes('--dangerously-bypass-hook-trust'), 'the network without the guard');
  // Going on in the same session: the same rules.
  const resumed = codexStepArgs({ dir: COPY, session: { resume: true, id: 't1' }, guardFile: 'C:/g.json', writable: ['C:/d'] });
  assert.deepEqual(resumed.slice(0, 2), ['exec', 'resume']);
  assert.ok(resumed.some(a => a.startsWith('hooks.PreToolUse=')) && resumed.some(a => a.startsWith('sandbox_workspace_write.writable_roots=')));
  assert.equal(toml({ a: 'x"y\\z', b: [1, true], c: null }), '{a = "x\\"y\\\\z", b = [1, true]}');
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

test('the context report of a step on Codex: its MCP tools, and the words and folders its guard refuses', () => {
  const { tools, disallowed } = codexTools({ tools: ['mcp__playwright'] }, { denied: denyRules(`${CHIEFMATE}/data`) });
  assert.deepEqual(tools, ['mcp__playwright']);
  assert.ok(disallowed.includes('Shell: git … push') && disallowed.includes(`Read: ${CHIEFMATE}/data`));
});
