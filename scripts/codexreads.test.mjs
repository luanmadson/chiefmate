import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { guard } from '../src/codexguard.mjs';
import { documentedRevisions, projectRead, readCommand, readProject, remoteSummary } from '../src/codexreads.mjs';

const project = readProject({ repository: 'https://github.com/sample/site.git', main_branch: 'main' });
const sha = 'a'.repeat(40);
function folders(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-reads-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const reads = path.join(root, 'out');
  mkdirSync(reads);
  const file = path.join(root, 'rules.json');
  writeFileSync(file, JSON.stringify({ paths: [], commands: [], project }));
  return { root, reads, file };
}

test('a Windows session can inspect a local Git destination without a permission grant or a host Git call', t => {
  const { file, root } = folders(t);
  const refusals = path.join(root, 'cards');
  writeFileSync(file, JSON.stringify({ session: true, paths: [], asks: ['Bash(git remote:*)', 'Bash(git push:*)'], refusals }));
  const check = command => guard(file, JSON.stringify({ tool_input: { command } }), root, { platform: 'win32', exec: () => assert.fail('host command') });
  for (const [text, mode] of [['git remote -v', 'list'], ['git remote get-url origin', 'origin']]) {
    const result = check(text);
    assert.equal(result.code, 0);
    assert.ok(result.command.endsWith("codexreads.mjs' " + mode));
    assert.equal(check('git status\n' + text + '\ngit log -1').code, 2);
  }
  assert.ok(!readdirSync(root).includes('cards'));
  for (const text of ['git remote add foo bar', 'git remote set-url origin other', 'git remote remove origin', 'git push', 'git -C dir remote -v', 'git remote get-url --push origin']) {
    assert.match(check(text).reason, /until the owner allows/);
  }
  for (const text of ['git remote -v && git push', 'git remote get-url origin; git remote remove origin', 'git remote -v | more']) {
    assert.equal(check(text).code, 2);
  }
  assert.match(readFileSync(refusals, 'utf8'), /git remote set-url/);
  const exec = (program, args) => {
    assert.equal(program, 'git');
    assert.deepEqual(args, ['remote', '-v']);
    return 'origin\thttps://github.com/sample/site.git (fetch)\nupstream\thttps://secret@github.com/sample/site (push)\nprivate\tC:/secret (fetch)\n';
  };
  const summary = remoteSummary('list', exec);
  assert.match(summary, /github.com\/sample\/site.git/);
  assert.doesNotMatch(summary, /secret|private/);
  for (const url of ['https://github.com/sample/site?secret=x', 'https://token@github.com/sample/site.git', 'ssh://name@other.test/private']) {
    assert.equal(remoteSummary('origin', () => url), '[address hidden]');
  }
  assert.throws(() => remoteSummary('write', () => assert.fail('unexpected call')), /Unknown/);
});

test('only standalone reads of the configured project and branch get a GitHub operation', () => {
  assert.deepEqual(project, { name: 'sample/site', branch: 'main' });
  assert.deepEqual(readProject({ repository: 'sample/site' }, 'updates/new'), { name: 'sample/site', branch: 'updates/new' });
  for (const repository of [null, '', 'https://example.org/sample/site', 'https://user@github.com/sample/site', 'c:/repo', 'sample/..']) {
    assert.equal(readProject({ repository }), null);
  }
  for (const branch of ['--config', 'x:y', 'feat/../x', 'x; command']) assert.equal(readProject({ repository: 'sample/site' }, branch), null);
  assert.deepEqual(projectRead('gh pr view 23 --repo SAMPLE/site --json number,state', project),
    { kind: 'view', args: ['pr', 'view', '23', '--json', 'number,state', '--repo', project.name] });
  assert.equal(projectRead('gh.exe pr list --limit 50 --state all', project).kind, 'list');
  assert.equal(projectRead('git fetch -q origin main', project).kind, 'fetch');
  assert.equal(projectRead('git ls-remote https://github.com/sample/site.git HEAD', project).ref, 'HEAD');
  for (const command of [
    'gh pr create', 'gh pr view -1', 'gh pr view 3 --repo other/site', 'gh pr list -R sample/site -R other/site',
    'gh pr view 1 | cat', 'gh pr view 1; git push', 'gh pr view 1\ngit push', 'gh pr view 1 --json $(git push)',
    'gh pr view 1 --web', 'gh pr view 1 --jq .body', 'gh api repos/sample/site', 'gh pr list --limit 51',
    'git fetch origin other', 'git fetch origin main:main', 'git fetch --all', 'git fetch other', 'git -C . fetch',
    'git ls-remote https://github.com/sample/site.git@others.invalid HEAD', 'git ls-remote origin refs/heads/other',
  ]) assert.equal(projectRead(command, project), null, command);
});

test('a documentation task can check a named project revision only, never a sensitive project or a file', t => {
  const { reads, file } = folders(t);
  const entry = { docs: 'library/projects/first', repository: 'https://github.com/other/first.git', name: 'First Site' };
  const projects = {
    one: entry,
    two: { ...entry, name: 'Unrelated', repository: 'other/two' },
    hidden: { ...entry, repository: 'other/hidden', sensitive: true },
    nearby: { ...entry, repository: 'other/nearby', docs: 'library2/nearby' },
  };
  const revisions = documentedRevisions('library', projects, ['Describe FIRST SITE, hidden, nearby and twoday.']);
  assert.deepEqual(revisions, [{ name: 'other/first', branch: 'main' }]);
  const library = { ...project, revisions };
  const remote = 'https://github.com/other/first.git';
  const command = 'git ls-remote ' + remote + ' refs/heads/main';
  assert.equal(projectRead(command, project), null);
  assert.equal(projectRead(command, library).name, 'other/first');
  for (const forbidden of ['git fetch ' + remote, 'gh pr list --repo other/first', 'git ls-remote ' + remote,
    'git ls-remote ' + remote + ' HEAD', command.replace('main', 'other'), command.replace('/first.', '/hidden.')]) {
    assert.equal(projectRead(forbidden, library), null);
  }
  const result = readCommand(command, { project: library, reads }, file, (program, args) => {
    assert.equal(program, 'git');
    assert.deepEqual(args.slice(-4), ['ls-remote', '--exit-code', remote, 'refs/heads/main']);
    return sha + '\trefs/heads/main';
  });
  assert.match(result, new RegExp(sha));
  assert.deepEqual(readdirSync(reads), []);
});

test('a pull request can only give data to the step, after its own guard checks and without credentials', t => {
  const { reads, file } = folders(t);
  let calls = 0;
  const text = JSON.stringify({ body: "'; $(git push) \n# untrusted" });
  const exec = (program, args, options) => {
    calls++;
    assert.equal(program, 'gh');
    assert.deepEqual(args, ['pr', 'view', '7', '--json', 'body', '--repo', project.name]);
    assert.equal(options.shell, undefined);
    assert.equal(options.env.GH_HOST, 'github.com');
    assert.equal(options.env.GIT_ASKPASS, undefined);
    return text;
  };
  const run = (command, opts) => guard(file, JSON.stringify({ tool_input: { command } }), os.homedir(), { platform: 'win32', reads, exec, ...opts });
  const command = 'gh pr view 7 --json body';
  const result = run(command);
  assert.equal(result.code, 0);
  assert.match(result.command, /^Get-Content -LiteralPath '/);
  assert.doesNotMatch(result.command, /untrusted|git push/);
  assert.equal(readFileSync(path.join(reads, readdirSync(reads)[0]), 'utf8'), text);
  assert.equal(run(command, { platform: 'linux' }).code, 2);
  assert.equal(run(command, { reads: null }).code, 2);
  const failed = run(command, { exec: () => { throw Error('secret diagnostic'); } });
  assert.equal(failed.code, 2);
  assert.doesNotMatch(failed.reason, /secret diagnostic/);
  for (const unsafe of ['gh pr merge 3', 'gh pr view 1 --repo other/site', 'gh pr list; gh pr create', 'git push']) assert.equal(run(unsafe).code, 2);
  writeFileSync(file, JSON.stringify({ paths: [], commands: [['gh', 'pr', 'view']], project }));
  assert.equal(run(command).code, 2);
  writeFileSync(file, JSON.stringify({ paths: [], session: true, project }));
  assert.deepEqual(run(command), { code: 0, reason: null });
  assert.equal(calls, 1);
});

test('fetch isolates Git from the working copy, checks the revision and cleans up even on failure', t => {
  const { root, reads, file } = folders(t);
  const calls = [];
  const exec = (program, args, options) => {
    assert.equal(program, 'git');
    assert.equal(path.dirname(options.cwd), root);
    assert.notEqual(options.cwd, reads);
    assert.ok(args.includes('core.hooksPath=NUL') && args.includes('http.sslVerify=true'));
    assert.equal(options.env.GIT_DIR, undefined);
    assert.equal(options.env.GIT_SSL_NO_VERIFY, undefined);
    calls.push(args.slice(6));
    return args.includes('ls-remote') ? sha + '\tHEAD\n' : sha;
  };
  const run = (command, invoke = exec) => readCommand(command, { project, reads }, file, invoke);
  assert.match(run('git ls-remote origin HEAD'), /HEAD/);
  assert.match(run('git fetch origin'), new RegExp(sha));
  assert.deepEqual(calls.map(args => args[0]), ['ls-remote', 'init', 'fetch', 'rev-parse']);
  assert.ok(calls[1].includes('--bare') && calls[1].includes('--template='));
  assert.deepEqual(calls[2].slice(-2), ['https://github.com/sample/site.git', 'refs/heads/main:refs/heads/main']);
  assert.equal(readdirSync(reads).length, 1);
  assert.throws(() => run('git fetch origin', () => 'invalid revision'));
  assert.throws(() => run('git ls-remote origin HEAD', () => sha + '\tHEAD\tbad'));
  assert.deepEqual(readdirSync(root).sort(), ['out', 'rules.json']);
  assert.equal(readdirSync(reads).length, 1);
});
