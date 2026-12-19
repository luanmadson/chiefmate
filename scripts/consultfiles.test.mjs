// Synthetic files only. A consultation may list directories and read text.
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { consultFile } from '../src/consultfiles.mjs';

test('file tools expose only granted text and omit private entries from directory listings', t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'consult-files-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const project = path.join(root, 'demo');
  const other = path.join(root, 'other');
  const denied = path.join(project, 'blocked');
  for (const d of [project, other, denied]) mkdirSync(d);
  const write = (dir, name, text = 'private') => writeFileSync(path.join(dir, name), text);
  write(project, '.env');
  write(project, 'credentials.json');
  write(project, 'example.txt', 'a'.repeat(23999) + 'éclair');
  write(project, 'raw.bin', 'x\0y');
  write(denied, 'private.txt');
  write(other, 'secret.txt');
  write(other, 'cited.txt', 'Public excerpt');
  const link = path.join(project, 'alias');
  symlinkSync(other, link, process.platform === 'win32' ? 'junction' : 'dir');
  linkSync(path.join(other, 'secret.txt'), path.join(project, 'other.txt'));
  const scope = { roots: { project: { path: project }, citation1: { path: path.join(other, 'cited.txt'), single: true } }, denied: [denied] };
  const read = (name, offset) => consultFile(scope, 'read_text', { path: name, offset });
  assert.deepEqual(consultFile(scope, 'list_files', { path: 'project' }).items, ['example.txt', 'raw.bin']);
  const start = read('project/example.txt');
  assert.equal(start.next, 23999);
  assert.deepEqual(read('project/example.txt', start.next), { text: 'éclair', next: null });
  assert.equal(read('citation1').text, 'Public excerpt');
  for (const name of ['project/.env', 'project/credentials.json', 'project/raw.bin', 'project/blocked/private.txt',
    'project/other.txt', 'project/alias/secret.txt', 'project/../other/secret.txt', 'project/..\\secret.txt',
    'project/example.txt:stream', 'citation1/secret.txt', 'other/secret.txt', '__proto__', 'constructor', path.join(other, 'secret.txt')]) {
    assert.throws(() => read(name), undefined, name);
  }
  assert.throws(() => read('project/example.txt', -1));
  assert.throws(() => consultFile(scope, 'write_file', { path: 'project/example.txt' }));
  assert.throws(() => consultFile(scope, 'list_files', { path: 'project/alias' }));
});
