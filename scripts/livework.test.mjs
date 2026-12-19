// Isolated repositories, tool stand-ins, and a temporary Chiefmate. Nothing reaches a plan or a remote.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';

const root = mkdtempSync(path.join(os.tmpdir(), 'cm-live-'));
const app = path.join(root, 'app');
const clone = path.join(root, 'local project');
const owner = 'Robin';
const site = { name: 'Shop', local_clone: clone };
const config = { owner, ui: { assistant_view: true }, language: 'en', projects: { shop: site }, crew: { generalist: { name: 'Old name' } } };
const bin = path.join(root, 'stand-in.mjs');
Object.assign(process.env, {
  CHIEFMATE_DATA: path.join(root, 'data'), CHIEFMATE_SMOKE: '1', CHIEFMATE_CODEX: bin, CHIEFMATE_CLAUDE: bin,
});
for (const dir of ['src', 'agents', 'ui', 'package.json']) cpSync(path.resolve(import.meta.dirname, '..', dir), path.join(app, dir), { recursive: true });
mkdirSync(path.join(app, 'config'));
writeFileSync(path.join(app, 'config', 'chiefmate.json'), JSON.stringify(config));
writeFileSync(bin, `
const args = process.argv.slice(2);
if (args[0] === 'login' || args.includes('--version')) process.exit(0);
const say = e => console.log(JSON.stringify(e));
const id = 'thread-' + process.env.CHIEFMATE_SESSION;
process.stdin.resume();
if (args.includes('exec')) {
  say({ type: 'thread.started', thread_id: id });
  say({ type: 'item.completed', item: { type: 'agent_message', id: 'ok', text: 'Ready.' } });
  say({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1, cached_input_tokens: 0 } });
} else {
  const session_id = args[args.indexOf('--session-id') + 1] || id;
  say({ type: 'system', subtype: 'init', session_id, model: 'test' });
  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Ready.' }] } });
  say({ type: 'result', subtype: 'success', result: 'Ready.', session_id, num_turns: 1 });
}
setTimeout(() => process.exit(0), 100);
`);
const load = name => import(pathToFileURL(path.join(app, 'src', name + '.mjs')).href);
const work = await load('worknow');
const sessions = await load('sessions');
const trees = await load('livework');
const { prepareBrowser } = await load('browsers');
const { ownerOnly } = await load('server');
const git = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', windowsHide: true }).trim();
const init = (dir, commit = true) => {
  mkdirSync(dir);
  git(dir, 'init', '-q', '-b', 'main');
  if (!commit) return;
  writeFileSync(path.join(dir, 'shared file.txt'), 'base');
  writeFileSync(path.join(dir, '.gitignore'), 'local.secret\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'Initial');
};
init(clone);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function settled(id) {
  for (let n = 0; n < 240; n++) {
    const s = sessions.readSession(id);
    if (!sessions.turnOf(id) && s.lastTurn) {
      assert.equal(s.lastTurn.ok, true, 'the simulated tool should finish its turn');
      return s;
    }
    await sleep(100);
  }
  throw new Error('Timed out waiting for a stand-in');
}
after(async () => {
  await sleep(400);
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

test('uncommitted edits and ignored files stay private, invalid projects and paths fail closed', async () => {
  const other = path.join(root, 'empty');
  init(other, false);
  await assert.rejects(trees.createLiveTree(other), /Git project/);
  await assert.rejects(trees.createLiveTree(root), /Git project/);
  const { dir, tree } = await trees.createLiveTree(clone);
  const session = { cwd: dir, work: { tree }, status: 'ended' };
  assert.ok(dir.startsWith(app));
  await assert.rejects(trees.releaseLiveTree({ ...session, cwd: clone }, clone));
  await assert.rejects(trees.releaseLiveTree({ ...session, work: { tree: { ...tree, key: '..' } } }, clone));
  await assert.rejects(trees.releaseLiveTree(session, other));
  writeFileSync(path.join(dir, 'local.secret'), 'keep');
  assert.equal(await trees.releaseLiveTree(session, clone), null);
  assert.equal(readFileSync(path.join(dir, 'local.secret'), 'utf8'), 'keep');
  assert.ok(existsSync(path.join(clone, 'shared file.txt')));
});

test('a commit not in the main copy is retained and missing work is never reset', async () => {
  const { dir, tree } = await trees.createLiveTree(clone);
  const s = { cwd: dir, work: { tree }, status: 'ended' };
  writeFileSync(path.join(dir, 'shared file.txt'), 'only here');
  git(dir, 'commit', '-qam', 'Private edit');
  assert.equal(await trees.releaseLiveTree(s, clone), null);
  assert.equal(readFileSync(path.join(dir, 'shared file.txt'), 'utf8'), 'only here');
  await assert.rejects(trees.restoreLiveTree({ ...s, cwd: path.join(root, 'missing') }, clone));
  assert.equal(git(clone, 'status', '--porcelain'), '');
});

test('divergent edits to the same line are detected without merging either checkout', async () => {
  const dir = path.join(root, 'compare');
  init(dir);
  const extra = await trees.createLiveTree(dir);
  const session = { id: 'edit', project: 'comparison', cwd: extra.dir, work: { tree: extra.tree } };
  for (const [at, contents] of [[dir, 'one'], [extra.dir, 'two']]) {
    writeFileSync(path.join(at, 'shared file.txt'), contents);
    git(at, 'commit', '-qam', 'Change the same line');
  }
  const result = await trees.reviewLiveTree(session, [], dir);
  assert.equal(result.conflict, true);
  assert.deepEqual(result.overlap, ['shared file.txt']);
  assert.equal(readFileSync(path.join(dir, 'shared file.txt'), 'utf8'), 'one');
  assert.equal(readFileSync(path.join(extra.dir, 'shared file.txt'), 'utf8'), 'two');
  assert.equal(git(dir, 'status', '--porcelain'), '');
  assert.equal(git(extra.dir, 'status', '--porcelain'), '');
});

test('same-tool conversations, retries and a different tool are independent, with one shared project memory', async () => {
  const opts = (subject, tool = 'codex') => ({ tool, config, separate: true, requestKey: randomUUID(), subject });
  const a = opts('First');
  const b = opts('Second');
  const c = opts('Third', 'claude');
  assert.equal(ownerOnly('/api/session/changes'), true);
  assert.equal(ownerOnly('/api/session/release-tree'), true);
  await assert.rejects(work.openWork('shop', { ...a, requestKey: '../bad' }), /Invalid/);
  const main = await work.openWork('shop', a);
  await settled(main.id);
  assert.equal(main.cwd, clone);
  sessions.updateWork(main.id, { held: ['crew-task'] });
  sessions.patchSession(main.id, s => { s.allowed = ['permission-only-in-first']; });
  writeFileSync(path.join(clone, 'shared file.txt'), 'first');
  const dry = await work.openWork('shop', { ...b, dryRun: true });
  assert.equal(dry.copy, true);
  assert.ok(!existsSync(dry.cwd));
  const [second, retry, third] = await Promise.all([b, b, c].map(o => work.openWork('shop', o)));
  assert.equal(retry.id, second.id);
  assert.equal(retry.existing, true);
  const [one, two, three] = await Promise.all([main, second, third].map(x => settled(x.id)));
  assert.equal(new Set([one.id, two.id, three.id]).size, 3);
  assert.equal(new Set([one.cwd, two.cwd, three.cwd]).size, 3);
  assert.equal(new Set([one.toolSession, two.toolSession, three.toolSession]).size, 3);
  assert.deepEqual([one.tool, two.tool, three.tool], ['codex', 'codex', 'claude']);
  assert.deepEqual(two.allowed, []);
  assert.deepEqual(one.work.held, ['crew-task']);
  assert.deepEqual(two.work.held, []);
  assert.ok(two.work.copy && two.work.tree);
  assert.equal(work.workMemoryKey(config, one), work.workMemoryKey(config, two));
  assert.equal(readFileSync(path.join(two.cwd, 'shared file.txt'), 'utf8'), 'base');
  writeFileSync(path.join(two.cwd, 'shared file.txt'), 'second');
  writeFileSync(path.join(two.cwd, 'untracked.txt'), 'new');
  const check = await work.workChanges(two.id);
  assert.deepEqual(check.overlap, ['shared file.txt']);
  assert.equal(check.count, 2);
  assert.equal(check.pending, true);
  assert.equal(check.conflict, false);
  assert.equal(check.incomplete, false);
  assert.equal(readFileSync(path.join(clone, 'shared file.txt'), 'utf8'), 'first');
  assert.equal(readFileSync(path.join(three.cwd, 'shared file.txt'), 'utf8'), 'base');
  assert.equal(await work.releaseWorkTree(three.id), false);
  const browser = s => JSON.parse(readFileSync(prepareBrowser(config, { project: 'shop', tree: s.work.tree?.key, owner: 'session:' + s.id }))).browser.userDataDir;
  assert.equal(new Set([one, two, three].map(browser)).size, 3);
  await sessions.endSession(two.id);
  assert.ok(existsSync(two.cwd));
  await work.resumeWork(two.id);
  assert.equal(readFileSync(path.join(two.cwd, 'untracked.txt'), 'utf8'), 'new');
  assert.equal(sessions.readSession(two.id).toolSession, two.toolSession);
  await sessions.endSession(three.id);
  assert.equal(existsSync(three.cwd), false);
  await work.resumeWork(three.id);
  assert.equal(readFileSync(path.join(three.cwd, 'shared file.txt'), 'utf8'), 'base');
  assert.equal(sessions.readSession(three.id).toolSession, three.toolSession);
  const old = new Date(Date.now() - 26 * 3600_000).toISOString();
  sessions.updateWork(two.id, { quiet: old, summarized: new Date().toISOString() });
  const renewed = await work.sayToWork(two.id, 'only for the second conversation', { config });
  assert.equal(renewed.session.cwd, two.cwd);
  assert.equal(renewed.session.work.subject, 'Second');
  const fresh = await settled(renewed.session.id);
  assert.equal(fresh.work.tree.key, two.work.tree.key);
  assert.equal(sessions.readSession(one.id).status, 'open');
  assert.equal(sessions.readSession(three.id).status, 'open');
  await assert.rejects(work.resumeWork(two.id), /renewed/);
  const messages = id => sessions.sessionHistory(id).items.some(m => m.text === 'only for the second conversation');
  assert.equal(messages(one.id), false);
  assert.equal(messages(three.id), false);
  assert.equal(messages(fresh.id), true);
});
