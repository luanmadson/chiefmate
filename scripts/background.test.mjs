// The Windows launcher must leave the app free and pass the tool's arguments, input, output and exit code unchanged.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { backgroundCpus, spawnBackground } from '../src/background.mjs';

const available = os.availableParallelism();
const expected = process.platform === 'win32' ? backgroundCpus(available) : available;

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
