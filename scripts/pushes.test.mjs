// Tests of the facts of a push to the main branch (src/pushes.mjs, pushFacts), shown on the owner's card. Real git, in a
// temporary folder of its own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-pushes-data-'));
process.env.CHIEFMATE_TEST = '1';
const { pushFacts } = await import('../src/pushes.mjs');

const root = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-pushes-'));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

test('a commit already on another branch of GitHub still counts for the main branch it goes to', () => {
  const origin = path.join(root, 'origin.git');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  const clone = path.join(root, 'clone');
  git(root, 'clone', '-q', origin, clone);
  git(clone, 'checkout', '-q', '-b', 'main');
  writeFileSync(path.join(clone, 'a.txt'), 'a\n');
  git(clone, 'add', '.');
  git(clone, 'commit', '-qm', 'first');
  git(clone, 'push', '-q', '-u', 'origin', 'main');
  writeFileSync(path.join(clone, 'b.txt'), 'b\n');
  git(clone, 'add', '.');
  git(clone, 'commit', '-qm', 'second');
  // The same commit sent before to another branch of the remote.
  git(clone, 'push', '-q', 'origin', 'HEAD:refs/heads/topic');
  const facts = pushFacts({ dir: clone, remote: 'origin', src: 'main', branch: 'main' });
  assert.equal(facts.count, 1);
  assert.deepEqual(facts.files, ['b.txt']);
  assert.match(facts.commits[0], /second/);
  assert.equal(facts.main, true);
});
