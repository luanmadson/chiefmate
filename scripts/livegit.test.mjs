// Real local Git histories and a stand-in for the origin address. Never
// contact a service, change a sandbox or use the owner's checkout.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { liveGitCheck, liveGitResult, liveGitRule } from '../src/livegit.mjs';

const project = { repository: os.tmpdir(), local_clone: os.tmpdir(), main_branch: 'main', deliver: 'local' };
const rule = liveGitRule(project, 'codex', 'win32');
const command = rule.split('\n')[2];
const state = report => liveGitResult(command, JSON.stringify(report));

function fixture(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'live-git-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const source = path.join(root, 'source');
  const copy = path.join(root, 'working copy');
  const git = (cwd, ...args) => execFileSync('git', ['--no-optional-locks', '--no-lazy-fetch', '--no-replace-objects',
    '-c', 'commit.gpgsign=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.org', ...args],
    { cwd, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
  const commit = (dir, file) => {
    writeFileSync(path.join(dir, file), file);
    git(dir, 'add', file);
    git(dir, 'commit', '-qm', 'change');
    return git(dir, 'rev-parse', 'HEAD');
  };
  mkdirSync(source);
  git(source, 'init', '-q', '-b', 'main');
  const start = commit(source, 'base');
  git(root, 'clone', '-q', '--no-hardlinks', source, copy);
  const calls = [];
  const run = (args, dir = copy) => {
    calls.push(args);
    if (args[0] === 'remote') return 'https://github.com/sample/fixture.git';
    return git(dir, ...args);
  };
  return { root, source, copy, git, commit, calls, run, start };
}

test('only Windows Codex work in a local source gets the opening rule', () => {
  assert.match(rule, /standalone command/);
  assert.match(command, /^node '[^\n]+livegit\.mjs' main$/);
  assert.equal(liveGitRule(project, 'claude', 'win32'), '');
  assert.equal(liveGitRule(project, 'codex', 'linux'), '');
  for (const fields of [{ repository: 'https://github.com/sample/project' }, { main_branch: 'current' },
    { main_branch: 'main; exit' }, { deliver: 'pr' }, { local_clone: null }]) {
    assert.equal(liveGitRule({ ...project, ...fields }, 'codex', 'win32'), '');
  }
  assert.equal(liveGitResult('git status', '{}'), null);
  assert.equal(liveGitResult(command, 'invalid'), 'unknown');
});

test('an up-to-date tracking ref needs no fetch even with private commits and edits', t => {
  const { copy, git, commit, calls, run } = fixture(t);
  const tip = commit(copy, 'local');
  writeFileSync(path.join(copy, 'base'), 'my draft');
  const report = liveGitCheck('main', run);
  assert.deepEqual(report.base, { state: 'ahead', ahead: 1, behind: 0, tracking: 'current' });
  assert.equal(report.pending, true);
  assert.equal(state(report), 'current');
  assert.equal(calls.some(a => a[0] === 'fetch'), false);
  assert.equal(git(copy, 'rev-parse', 'HEAD'), tip);
  assert.equal(readFileSync(path.join(copy, 'base'), 'utf8'), 'my draft');
  assert.ok(!JSON.stringify(report).includes('my draft'));
});

test('only the tracking ref moves on a new remote commit, never the index, local branch or draft', t => {
  const { source, copy, git, commit, start, calls, run } = fixture(t);
  const newer = commit(source, 'remote');
  git(source, 'branch', 'unrelated');
  git(source, 'tag', 'unrelated');
  writeFileSync(path.join(copy, 'draft'), 'kept');
  git(copy, 'add', 'draft');
  writeFileSync(path.join(copy, 'draft'), 'pending');
  const index = readFileSync(path.join(copy, '.git', 'index'));
  const fetchHead = path.join(copy, '.git', 'FETCH_HEAD');
  writeFileSync(fetchHead, 'saved');
  const report = liveGitCheck('main', run);
  assert.equal(report.pending, true);
  assert.deepEqual(report.base, { state: 'behind', ahead: 0, behind: 1, tracking: 'current' });
  assert.equal(state(report), 'behind');
  assert.equal(git(copy, 'rev-parse', 'origin/main'), newer);
  assert.equal(git(copy, 'rev-parse', 'HEAD'), start);
  assert.equal(git(copy, 'tag'), '');
  assert.equal(git(copy, 'branch', '-r', '--list', 'origin/unrelated'), '');
  assert.deepEqual(readFileSync(path.join(copy, '.git', 'index')), index);
  assert.equal(readFileSync(fetchHead, 'utf8'), 'saved');
  assert.equal(readFileSync(path.join(copy, 'draft'), 'utf8'), 'pending');
  assert.equal(calls.filter(a => a[0] === 'fetch').length, 1);
  assert.ok(!existsSync(path.join(copy, 'remote')));
});

test('denied fetch in the checkout or a separate worktree never reports stale origin/main as current', t => {
  const { source, copy, root, git, commit, start, run } = fixture(t);
  const tree = path.join(root, 'other copy');
  git(copy, 'worktree', 'add', '-q', '--detach', tree, start);
  const tip = commit(source, 'missing');
  for (const dir of [copy, tree]) {
    const report = liveGitCheck('main', args => {
      if (args[0] === 'fetch') throw Error('Permission denied at private path');
      return run(args, dir);
    });
    assert.equal(report.base.state, 'remote-commit-unavailable');
    assert.equal(report.base.tracking, 'stale');
    assert.equal(state(report), 'behind');
    assert.equal(git(dir, 'rev-parse', 'origin/main'), start);
    assert.ok(!JSON.stringify(report).includes('private'));
    assert.equal(git(dir, 'rev-parse', 'HEAD'), start);
  }
  git(copy, 'fetch', '--no-write-fetch-head', 'origin', tip);
  const known = liveGitCheck('main', args => args[0] === 'fetch' ? null : run(args, tree));
  assert.equal(known.checkoutVsOrigin.state, 'detached');
  assert.equal(known.checkoutVsBase.behind, 1);
  assert.equal(known.base.tracking, 'stale');
});

test('the current branch and the local base are compared separately', t => {
  const { source, copy, git, commit, run } = fixture(t);
  git(copy, 'checkout', '-qb', 'topic');
  const tip = commit(copy, 'local');
  git(source, 'checkout', '-qb', 'topic');
  commit(source, 'other');
  git(source, 'checkout', '-q', 'main');
  const report = liveGitCheck('main', run);
  assert.equal(report.base.state, 'same');
  assert.deepEqual(report.checkoutVsBase, { state: 'ahead', ahead: 1, behind: 0 });
  assert.deepEqual(report.checkoutVsOrigin, { state: 'diverged', ahead: 1, behind: 1, tracking: 'current' });
  assert.equal(git(copy, 'rev-parse', 'HEAD'), tip);
  assert.equal(git(copy, 'branch', '--show-current'), 'topic');
  assert.equal(state(report), 'behind');
});

test('unknown results, private URLs and untrusted branch names do not leak or trigger a refresh', () => {
  for (const base of ['main; x', '--help', 'a..b', 'x:y', 'branch.lock', 'current']) {
    let invoked = false;
    assert.equal(liveGitCheck(base, () => { invoked = true; }).state, 'unverified');
    assert.equal(invoked, false);
  }
  for (const url of ['https://private@github.com/user/repo', 'https://host.example/user/repo',
    'https://github.com/account/repo?secret=x', 'file:///private', 'https://github.com/user/repo']) {
    const seen = [];
    const result = liveGitCheck('main', args => {
      seen.push(args[0]);
      if (args[0] === 'remote') return url;
      if (args[0] === 'rev-parse') return 'a'.repeat(40);
      if (args[0] === 'ls-remote') throw Error('sensitive');
      return '';
    });
    assert.equal(state(result), 'unknown');
    assert.equal(seen.includes('fetch'), false);
    assert.equal(seen.includes('ls-remote'), url === 'https://github.com/user/repo');
    assert.doesNotMatch(JSON.stringify(result), /secret|sensitive|private|github/);
  }
});

test('the Work now opening and resumed Codex instructions include the safe command, and the feed reports its result', { skip: process.platform !== 'win32' }, async t => {
  const { root, copy } = fixture(t);
  const app = path.join(root, 'test app');
  mkdirSync(app);
  for (const name of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.resolve(import.meta.dirname, '..', name), path.join(app, name), { recursive: true });
  const env = { CHIEFMATE_DATA: path.join(root, 'records'), CHIEFMATE_SMOKE: '1', CODEX_HOME: path.join(root, 'codex') };
  const before = { ...process.env };
  Object.assign(process.env, env);
  t.after(() => {
    for (const key of Object.keys(env)) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });
  const load = name => import(pathToFileURL(path.join(app, 'src', name + '.mjs')).href);
  const settings = { owner: 'Test', quick_model: false, projects: { demo: { ...project, name: 'Demo', repository: copy, local_clone: copy } } };
  (await load('config')).saveConfig(settings);
  const sessions = await load('sessions');
  const work = await load('worknow');
  const hint = (await load('livegit')).liveGitRule(settings.projects.demo, 'codex');
  const check = hint.split('\n')[2];
  const session = { id: 'live-test', tool: 'codex', project: 'demo', work: {}, cwd: copy };
  const preview = await work.openWork('demo', { config: settings, tool: 'codex', dryRun: true });
  assert.ok(preview.prompt.includes(check));
  assert.ok(sessions.appInstructions(settings, session, { servers: {} }, { standing: false }).includes(check));
  assert.ok(!sessions.appInstructions(settings, { ...session, work: null }, { servers: {} }).includes(check));
  assert.ok(!(await work.openWork('demo', { config: settings, tool: 'claude', dryRun: true })).prompt.includes(check));
  const { guardVerdict } = await load('codexguard');
  assert.ok(!guardVerdict({ tool_input: { command: check } }, sessions.codexGuardRules(settings, session)));
  const event = (report, exit = 0) => sessions.codexItem({ type: 'item.completed', item: {
    type: 'command_execution', command: check, aggregated_output: JSON.stringify(report), exit_code: exit,
  } }, copy);
  const up = { state: 'ahead', tracking: 'current', ahead: 3, behind: 0 };
  const saved = { base: up, checkoutVsBase: up, checkoutVsOrigin: up, pending: true };
  assert.equal(event(saved).failed, false);
  const wrapped = '"C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe" -Command ' + "'" + check.replaceAll("'", `'"'"'`) + "'";
  const inShell = sessions.codexItem({ type: 'item.completed', item: {
    type: 'command_execution', command: wrapped, aggregated_output: JSON.stringify(saved), exit_code: 0,
  } }, copy);
  assert.equal(inShell?.text, event(saved).text);
  assert.equal(liveGitResult(check + ' && git status', JSON.stringify(saved)), null);
  assert.match(event({ ...saved, base: { ...up, tracking: 'stale' } }).text, /tracking reference/);
  assert.match(event({ ...saved, checkoutVsBase: { behind: 3 } }).text, /missing changes/);
  assert.match(event(saved, 1).text, /could not be verified/);
});
