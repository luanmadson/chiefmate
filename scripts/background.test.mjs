// The Windows launcher must leave the app free and pass the tool's arguments, input, output and exit code unchanged.
// It also gives each check a temporary folder of its own and removes it at the end.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { backgroundCpus, spawnBackground } from '../src/background.mjs';

const available = os.availableParallelism();
const expected = process.platform === 'win32' ? backgroundCpus(available) : available;
const launcher = fileURLToPath(new URL('./check-runner.mjs', import.meta.url));

test('the external npm checks use the launcher and leave the server and status commands alone', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(scripts.check, 'node scripts/check-runner.mjs scripts/check.mjs');
  assert.equal(scripts.smoke, 'node scripts/check-runner.mjs scripts/smoke.mjs');
  assert.ok(scripts.test.startsWith('node scripts/check-runner.mjs --test scripts/unit.mjs '));
  assert.ok(scripts.test.includes('scripts/background.test.mjs'));
  assert.equal(scripts.start, 'node src/cli.mjs server');
  assert.equal(scripts.status, 'node src/cli.mjs status');
});

async function check(args) {
  const child = spawn(process.execPath, args, { windowsHide: true });
  let out = '', err = '';
  child.stdout.on('data', data => { out += data; });
  child.stderr.on('data', data => { err += data; });
  child.stdin.end('one\ntwo\n');
  const [code] = await once(child, 'close');
  return { out, err, code };
}

test('external checks share a processor set, keep it when nested and report a failing child', async () => {
  const arg = 'two words & 100%';
  const sample = [
    "const { execFileSync } = require('node:child_process');",
    "const count = require('node:os').availableParallelism();",
    "const mask = process.platform === 'win32' ? execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id ' + process.pid + ').ProcessorAffinity.ToInt64()'], { windowsHide: true, encoding: 'utf8' }).trim() : null;",
    "const nested = execFileSync(process.execPath, [process.argv[1], '-p', 'require(\"node:os\").availableParallelism()'], { encoding: 'utf8' });",
    "const input = require('node:fs').readFileSync(0, 'utf8');",
    "console.log(JSON.stringify({ mask, count, nested: +nested, arg: process.argv[2], input }));",
    "console.error('intentional failure'); process.exitCode = 7;",
  ].join('\n');
  const run = () => check([launcher, '-e', sample, launcher, arg]);
  const results = await Promise.all([run(), run()]);
  const limit = process.platform === 'win32' ? Math.min(available, backgroundCpus(os.cpus().length || available)) : available;
  const masks = results.map(({ code, out, err }) => {
    assert.equal(code, 7, err);
    assert.equal(err.trim(), 'intentional failure');
    const { mask, ...details } = JSON.parse(out);
    assert.deepEqual(details, { count: limit, nested: limit, arg, input: 'one\ntwo\n' });
    if (process.platform === 'win32') assert.notEqual(BigInt(mask), 0n);
    return mask;
  });
  assert.equal(masks[0], masks[1]);
  assert.equal(os.availableParallelism(), available);
});

test('a refused Windows processor limit fails the check before it starts', { skip: process.platform !== 'win32' }, async () => {
  const sample = [
    "require('node:os').availableParallelism = () => 16;",
    "require('node:child_process').spawnSync = () => ({ status: 1 });",
    "require('node:module').syncBuiltinESMExports();",
    "process.argv = [process.execPath, process.argv[1], '-e', 'console.log(123)'];",
    "import(require('node:url').pathToFileURL(process.argv[1]).href);",
  ].join('\n');
  const result = await check(['-e', sample, launcher]);
  assert.equal(result.code, 1, result.err);
  assert.match(result.err, /check did not start/);
  assert.equal(result.out, '');
});

test('each check gets a temporary folder of its own, passed to its children and removed when it ends', async () => {
  const sample = [
    "const fs = require('node:fs'), os = require('node:os'), path = require('node:path');",
    "const dir = os.tmpdir();",
    "fs.mkdirSync(path.join(dir, 'left', 'deep'), { recursive: true });",
    "fs.writeFileSync(path.join(dir, 'left', 'deep', 'made-up.txt'), 'left by a test');",
    "const nested = require('node:child_process').execFileSync(process.execPath, ['-p', 'require(\"node:os\").tmpdir()'], { encoding: 'utf8' }).trim();",
    "console.log(JSON.stringify({ dir, nested, temp: process.env.TEMP, tmp: process.env.TMP, tmpdir: process.env.TMPDIR }));",
  ].join('\n');
  const result = await check([launcher, '-e', sample]);
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, '');
  const { dir, ...seen } = JSON.parse(result.out);
  assert.equal(path.dirname(dir), os.tmpdir());
  assert.match(path.basename(dir), /^cm-check-/);
  assert.deepEqual(seen, { nested: dir, temp: dir, tmp: dir, tmpdir: dir });
  assert.equal(existsSync(dir), false);
});

test('background work shares half the logical processors, with one at least and eight at most', () => {
  assert.deepEqual([1, 2, 3, 4, 7, 16, 32, 64].map(backgroundCpus), [1, 1, 1, 2, 3, 8, 8, 8]);
});

test('two runners inherit the same budget before they spawn and the caller keeps its own', async () => {
  const arg = 'path with spaces "quoted" & | % ^ () $test \\';
  const sample = [
    "const { execFileSync } = require('node:child_process');",
    "const budget = execFileSync(process.execPath, ['-p', 'require(\"node:os\").availableParallelism()'], { encoding: 'utf8' });",
    "const input = require('node:fs').readFileSync(0, 'utf8');",
    "console.log(JSON.stringify([process.argv[1], input, +budget, require('node:os').availableParallelism()]));",
    "console.error('error stream'); process.exitCode = 7;",
  ].join('\n');
  async function runner() {
    const child = spawnBackground(process.execPath, ['-e', sample, arg], { windowsHide: true });
    let out = '', err = '';
    child.stdout.on('data', data => { out += data; });
    child.stderr.on('data', data => { err += data; });
    child.stdin.end('one\ntwo\n');
    const [code] = await once(child, 'close');
    assert.equal(code, 7, err);
    assert.equal(err.trim(), 'error stream');
    assert.deepEqual(JSON.parse(out), [arg, 'one\ntwo\n', expected, expected]);
  }
  await Promise.all([runner(), runner()]);
  assert.equal(os.availableParallelism(), available);
});

test('project checks keep their shell, directory, output and failures', async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'app check '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'check.cjs'), "console.log(require('os').availableParallelism()); process.exitCode = Number(process.argv[2]);");
  const { runChecks } = await import('../src/workspace.mjs');
  const commands = ['node check.cjs 0 && node check.cjs 0', 'node check.cjs 1'];
  const list = await runChecks(dir, commands);
  assert.deepEqual(list.map(c => [c.command, c.ok, c.output.trim()]), [[commands[0], true, expected + '\n' + expected], [commands[1], false, String(expected)]]);
});
