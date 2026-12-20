// The tests' own folders: removed at the end even while Windows still holds them for a moment.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const refused = code => Object.assign(new Error(code), { code });

test('a test folder still held by a closing process is removed once it lets go', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-fixtures-'));
  const inside = path.join(dir, 'held', 'deep');
  mkdirSync(inside, { recursive: true });
  writeFileSync(path.join(inside, 'made-up.txt'), 'left by a test');
  // A process working inside the folder keeps Windows from removing it until it ends.
  const holder = spawn(process.execPath, ['-e', "console.log('ready'); setTimeout(() => {}, 1500)"], { cwd: inside, windowsHide: true });
  const closed = once(holder, 'close');
  await once(holder.stdout, 'data');
  removeTestFolder(dir);
  assert.equal(existsSync(dir), false);
  await closed;
});

test('only a held file is tried again, a few times, and a folder already gone is no error', () => {
  const calls = [];
  const flaky = codes => (folder, options) => {
    calls.push([folder, options]);
    const code = codes.shift();
    if (code) throw refused(code);
  };
  removeTestFolder('made-up', { wait: 1, remove: flaky(['EPERM', 'EBUSY', 'ENOTEMPTY']) });
  assert.equal(calls.length, 4);
  assert.deepEqual(calls[0], ['made-up', { recursive: true, force: true }]);
  calls.length = 0;
  assert.throws(() => removeTestFolder('made-up', { wait: 1, remove: flaky(['EACCES']) }), { code: 'EACCES' });
  assert.equal(calls.length, 1);
  calls.length = 0;
  assert.throws(() => removeTestFolder('made-up', { tries: 3, wait: 1, remove: flaky(['EPERM', 'EPERM', 'EPERM', 'EPERM']) }), { code: 'EPERM' });
  assert.equal(calls.length, 3);
  const missing = path.join(os.tmpdir(), 'chiefmate-fixtures-missing-' + process.pid);
  removeTestFolder(missing);
  assert.equal(existsSync(missing), false);
});
