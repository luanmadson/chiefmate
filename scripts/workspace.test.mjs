// Tests of the working copies (src/workspace.mjs): the local delivery into the owner's clone, a partial one included
// (cloned with --filter=blob:none, as the Atlas Público's), and the check for traces of Chiefmate in a clone whose
// copy of the main branch is behind GitHub. Real git, in a temporary folder of its own.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { after, test } from 'node:test';

process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-workspace-data-'));
process.env.CHIEFMATE_TEST = '1';
const { cleanReviewHistory, deliverToClone, traces } = await import('../src/workspace.mjs');

const root = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-workspace-'));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const lines = tag => Array.from({ length: 3000 }, (_, i) => `${tag} line ${i}`).join('\n');

test('Codex review cleanup keeps a private branch tree and backup, and never rewrites shared or dirty work', async () => {
  const dir = path.join(root, 'local-review');
  git(root, 'init', '-q', '-b', 'main', dir);
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'commit', '--allow-empty', '-qm', 'Start');
  const baseCommit = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'update-ref', 'refs/remotes/origin/main', baseCommit);
  git(dir, 'checkout', '-qb', 'wip/headline');
  const run = { baseCommit, branch: 'wip/headline', base: 'main', title: 'Fix headline' };
  writeFileSync(path.join(dir, 'file'), 'Text\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'Chiefmate: draft');
  const tip = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'branch', 'shared');
  assert.equal(await cleanReviewHistory(dir, run), false);
  git(dir, 'branch', '-d', 'shared');
  assert.equal(await cleanReviewHistory(dir, { ...run, branch: 'main' }), false);
  assert.equal(await cleanReviewHistory(dir, run), true);
  assert.equal(git(dir, 'rev-parse', 'HEAD^{tree}'), git(dir, 'rev-parse', tip + '^{tree}'));
  assert.equal(git(dir, 'rev-parse', 'refs/chiefmate/before-review/' + tip), tip);
  assert.equal(git(dir, 'log', '-1', '--format=%s'), 'Fix headline');
  assert.equal(await cleanReviewHistory(dir, run), false);
  git(dir, 'commit', '--allow-empty', '-qm', 'Chiefmate: follow-up');
  writeFileSync(path.join(dir, 'file'), 'Still working');
  assert.equal(await cleanReviewHistory(dir, run), false);
});

test('a local delivery reaches a partial clone that never fetched the blobs it builds on', async () => {
  const origin = path.join(root, 'origin.git');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  git(origin, 'config', 'uploadpack.allowfilter', 'true');
  const seed = path.join(root, 'seed');
  git(root, 'clone', '-q', origin, seed);
  writeFileSync(path.join(seed, 'a.txt'), lines('first'));
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'first');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  // The owner's clone, partial, checked out on the first version.
  const clone = path.join(root, 'clone');
  git(root, 'clone', '-q', '--filter=blob:none', pathToFileURL(origin).href, clone);
  // A newer version on GitHub, whose blob the clone never fetches.
  writeFileSync(path.join(seed, 'a.txt'), lines('second'));
  git(seed, 'commit', '-qam', 'second');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  git(clone, 'fetch', '-q', 'origin');
  // The run's working copy changes that newer version a little: a thin pack would send a delta against its blob.
  const work = path.join(root, 'work');
  git(root, 'clone', '-q', origin, work);
  git(work, 'checkout', '-q', '-b', 'cm/run');
  writeFileSync(path.join(work, 'a.txt'), lines('second').replace('second line 5\n', 'SECOND line 5\n'));
  git(work, 'commit', '-qam', 'change');
  await deliverToClone(work, 'cm/run', clone);
  assert.match(git(clone, 'show', 'cm/run:a.txt'), /SECOND line 5/);
});

test("traces: someone else's commits merged on GitHub since the clone last fetched are not the delivery's (CH-800)", async () => {
  const origin = path.join(root, 'stale-origin.git');
  git(root, 'init', '-q', '--bare', '-b', 'main', origin);
  const seed = path.join(root, 'stale-seed');
  git(root, 'clone', '-q', origin, seed);
  writeFileSync(path.join(seed, 'a.txt'), 'first\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'first');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  // The owner's clone, fetched once, then left behind.
  const clone = path.join(root, 'stale-clone');
  git(root, 'clone', '-q', origin, clone);
  // On GitHub meanwhile, the other team's work, credited to Claude as their own tool does.
  writeFileSync(path.join(seed, 'b.txt'), 'theirs\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'Their fix\n\nCo-Authored-By: Claude <noreply@anthropic.com>');
  git(seed, 'push', '-q', 'origin', 'HEAD:main');
  // The delivery, made on top of the newer main (as a run's branch rebased there), reaches the clone.
  git(seed, 'checkout', '-q', '-b', 'ana/header');
  writeFileSync(path.join(seed, 'c.txt'), 'mine\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-qm', 'Fix the header');
  git(clone, 'fetch', '-q', seed, 'ana/header:ana/header');
  assert.notEqual(git(clone, 'rev-parse', 'origin/main'), git(origin, 'rev-parse', 'main'), 'the clone is not behind GitHub');
  assert.deepEqual(await traces(clone, 'main', 'ana/header'), [], "someone else's commit, already on GitHub's main, counted as the delivery's");
  assert.equal(git(clone, 'rev-parse', 'origin/main'), git(origin, 'rev-parse', 'main'), 'the base was not fetched before the check');
  // The delivery's own commit naming Chiefmate is still found.
  git(seed, 'commit', '-q', '--allow-empty', '-m', 'Polish\n\nGenerated with Claude Code');
  git(clone, 'fetch', '-q', seed, '+ana/header:ana/header');
  assert.equal((await traces(clone, 'main', 'ana/header')).length, 1, "the delivery's own trace was missed");
});
