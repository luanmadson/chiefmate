// A local live conversation, isolated folders and made-up documents only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileMoveDesk, windowsBatch } from '../src/filemoves.mjs';
import { fromAfar, ownerOnly } from '../src/server.mjs';
import { batchHtml, fileMoveOffer } from '../ui/filemoves.js';

const windows = process.platform === 'win32';
const row = { from: 'Inbox/Note.txt', to: 'Bills/Note.txt' };
const stamp = '1|2|3';
const fake = async (_, moves, stamps) => stamps ? ['verified'] : moves.map(() => stamp);
function fixture(t, run = fake) {
  const dir = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'chiefmate-moves-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const documents = path.join(dir, 'Documents');
  const records = path.join(dir, 'records');
  const clone = path.join(documents, 'Local');
  const root = path.join(documents, 'Archive');
  const tmp = path.join(clone, '.tmp');
  for (const p of [tmp, path.join(root, 'Inbox'), path.join(root, 'Bills')]) mkdirSync(p, { recursive: true });
  const config = { projects: { test: { deliver: 'local', local_clone: clone } } };
  const session = { id: 'session', mode: 'app', work: {}, status: 'open', project: 'test', cwd: clone };
  const message = { n: 7, kind: 'say' };
  const notes = [];
  let time = 1;
  const desk = () => fileMoveDesk({ documents, records, run, clock: () => time });
  let server = desk();
  const write = (moves = [row], folder = 'Archive') => {
    const data = JSON.stringify({ folder, moves });
    const hash = createHash('sha256').update(data).digest('hex');
    const file = path.join(tmp, 'file-moves-' + hash + '.json');
    writeFileSync(file, data);
    message.text = 'Ready.\n[file-moves:' + hash + ']';
    return file;
  };
  const request = (body = {}) => server.request({ id: session.id, n: 7, action: 'preview', ...body }, config, session, message, text => notes.push(text));
  const apply = token => request({ action: 'apply', token });
  const file = write();
  return { config, session, message, notes, request, apply, file, records, root, write, restart: () => { server = desk(); }, expire: () => { time += 600000; } };
}

test('both actions require the local owner, including a dry run or a manager request', () => {
  for (const action of ['preview', 'apply']) {
    const body = { action, by: 'manager', dryRun: true };
    assert.equal(ownerOnly('/api/file-moves', body), true);
    assert.equal(fromAfar('/api/file-moves', body).refused, true);
  }
});

test('a list has to come from the matching live agent and project', async t => {
  const x = fixture(t);
  for (const body of [{ n: 8 }, { id: 'other' }, { action: 'grant' }]) await assert.rejects(x.request(body));
  for (const change of [{ work: null }, { work: { tree: {} } }, { mode: 'window' }, { status: 'ended' }, { cwd: x.root }]) {
    const previous = { ...x.session };
    Object.assign(x.session, change);
    await assert.rejects(x.request());
    Object.assign(x.session, previous);
  }
  x.message.kind = 'owner';
  await assert.rejects(x.request());
  x.message.kind = 'say';
  x.config.projects.test.deliver = 'github';
  await assert.rejects(x.request());
  assert.equal(existsSync(x.records), false);
});

test('paths cannot leave the folder, enter a project, hide names, include credentials or move extra files', async t => {
  const x = fixture(t);
  for (const folder of ['Local', 'local', '..', 'a/b', '.git', 'secret', 'CON', 'Nul.txt', 'D:', ' ']) {
    x.write([row], folder);
    await assert.rejects(x.request());
  }
  for (const from of ['../Note.txt', 'C:/Note.txt', '//pc/share/Note.txt', 'a\\/Note.txt', 'a./Note.txt', 'NUL/Note.txt',
    'NUL.txt', 'a/Note:ads.txt', '.env.txt', '.ssh/x.pdf', 'password.txt', 'key.pem', 'API key.txt', 'login.csv', 'chave-privada.txt', 'a/credentials.csv', 'a\tb.txt',
    'Inbox', 'program.exe', 'Folder/shortcut.lnk', 'node_modules/a.pdf', 'A\u202eB.pdf', 'a/../b.txt', 'Docume~1/file.txt']) {
    x.write([{ from, to: 'Bills/' + from.split('/').at(-1) }]);
    await assert.rejects(x.request(), from);
  }
  for (const rows of [[], [row, row], [{ ...row, to: 'Bills/Other.txt' }], [row, { from: 'bills/Note.txt', to: 'Other/Note.txt' }],
    [{ ...row, to: 'Bills/../Note.txt' }], Array(5001).fill(row)]) {
    x.write(rows);
    await assert.rejects(x.request());
  }
  x.config.projects.other = { local_clone: path.join(x.root, 'nested') };
  x.write();
  await assert.rejects(x.request());
});

test('no token on conflict, no authority from replacing a plan, guessing, replay, another session, expiry or restart', async t => {
  const x = fixture(t);
  await assert.rejects(x.apply(undefined));
  const a = await x.request();
  assert.deepEqual(a.rows, [{ ...row, conflict: null }]);
  await assert.rejects(x.apply('other'));
  await assert.rejects(x.apply(a.token));
  const b = await x.request();
  x.session.id = 'other';
  await assert.rejects(x.apply(b.token));
  x.session.id = 'session';
  x.expire();
  await assert.rejects(x.apply(b.token));
  const c = await x.request();
  x.restart();
  await assert.rejects(x.apply(c.token));
  const d = await x.request();
  writeFileSync(x.file, '{}');
  await assert.rejects(x.apply(d.token));
  assert.equal(existsSync(x.records), false);
  const conflict = fixture(t, async () => ['occupied']);
  assert.equal((await conflict.request()).token, null);
  await assert.rejects(conflict.apply(null));
});

test('concurrent clicks spend one ticket and a missing result needs manual inspection', async t => {
  const x = fixture(t, async (_, moves, stamps) => {
    if (stamps) throw new Error('interrupted');
    return [stamp];
  });
  const preview = await x.request();
  const tries = await Promise.allSettled([x.apply(preview.token), x.apply(preview.token)]);
  assert.equal(tries.every(r => r.status === 'rejected'), true);
  assert.equal(readdirSync(x.records).length, 1);
  x.restart();
  await assert.rejects(x.request());
  assert.deepEqual(x.notes, []);
});

test('card hides the reference, escapes file names, puts conflicts first and offers no way to apply them', () => {
  const helpers = { md: s => s, esc: s => String(s).replaceAll('<', '&lt;'), t: x => x };
  const entry = { n: 4, text: 'Proposed\n[file-moves:' + 'a'.repeat(64) + ']' };
  assert.match(fileMoveOffer(entry, { ...helpers, here: true }), /data-file-batch="4"/);
  assert.doesNotMatch(fileMoveOffer(entry, { ...helpers, here: false }), /button|file-moves:/);
  const html = batchHtml({ conflicts: 1, rows: [row, { from: '<x>', to: 'y', conflict: 'occupied' }] }, helpers);
  assert.doesNotMatch(html, /data-apply|<x>/);
  assert.ok(html.indexOf('&lt;x>') < html.indexOf(row.from));
});

test('Windows moves only the listed files, checks and restores them after restart without the proposal', { skip: !windows }, async t => {
  const x = fixture(t, windowsBatch);
  const rows = [row, { from: 'Inbox/Café & $5.txt', to: 'Bills/Café & $5.txt' }];
  const file = x.write(rows);
  for (const r of rows) writeFileSync(path.join(x.root, r.from), r.from);
  const born = statSync(path.join(x.root, row.from), { bigint: true }).birthtimeNs;
  // Exercise the Windows filename cache when the destination was occupied.
  writeFileSync(path.join(x.root, row.to), 'old');
  rmSync(path.join(x.root, row.to));
  const extra = path.join(x.root, 'Inbox', 'extra.txt');
  writeFileSync(extra, 'untouched');
  const preview = await x.request();
  assert.equal(preview.conflicts, 0);
  const result = await x.request({ action: 'apply', token: preview.token, moves: [], root: 'ignored', undo: true });
  assert.ok(result.text);
  assert.equal(statSync(path.join(x.root, row.to), { bigint: true }).birthtimeNs, born);
  for (const r of rows) {
    assert.equal(existsSync(path.join(x.root, r.from)), false);
    assert.equal(readFileSync(path.join(x.root, r.to), 'utf8'), r.from);
  }
  rmSync(file);
  x.restart();
  await assert.rejects(x.apply(preview.token));
  const undo = await x.request();
  assert.equal(undo.undo, true);
  assert.equal(undo.conflicts, 0);
  await x.apply(undo.token);
  for (const r of rows) assert.equal(readFileSync(path.join(x.root, r.from), 'utf8'), r.from);
  assert.equal(readFileSync(extra, 'utf8'), 'untouched');
  assert.deepEqual(await x.request(), { done: true });
  assert.equal(x.notes.length, 2);
  assert.doesNotMatch(x.notes.join(' '), /Inbox|Bills|Café/);
});

test('Windows blocks the whole batch on a late collision, change, hard link or junction', { skip: !windows }, async t => {
  const x = fixture(t, windowsBatch);
  const other = { from: 'Inbox/Other.txt', to: 'Bills/Other.txt' };
  x.write([row, other]);
  for (const r of [row, other]) writeFileSync(path.join(x.root, r.from), r.from);
  const source = path.join(x.root, other.from);
  const goal = path.join(x.root, other.to);
  const first = await x.request();
  writeFileSync(goal, 'keep');
  await assert.rejects(x.apply(first.token));
  assert.equal(readFileSync(goal, 'utf8'), 'keep');
  assert.equal((await x.request()).rows[1].conflict, 'occupied');
  rmSync(goal);
  const second = await x.request();
  writeFileSync(source, 'new content');
  await assert.rejects(x.apply(second.token));
  assert.ok(existsSync(path.join(x.root, row.from)));
  linkSync(source, path.join(x.root, 'link.txt'));
  assert.equal((await x.request()).rows[1].conflict, 'unavailable');
  symlinkSync(path.join(x.root, 'Bills'), path.join(x.root, 'Redirect'), 'junction');
  x.write([{ ...row, to: 'Redirect/Note.txt' }]);
  assert.equal((await x.request()).token, null);
  assert.ok(existsSync(path.join(x.root, row.from)));
});

test('Windows reverses earlier moves when a later destination becomes occupied', { skip: !windows }, async t => {
  const x = fixture(t);
  // Force the race below the desk, which refuses duplicate destinations.
  // Both are free when checked, then the first move takes the second's slot.
  const rows = [row, { from: 'Note.txt', to: row.to }];
  for (const r of rows) writeFileSync(path.join(x.root, r.from), r.from);
  const preview = await windowsBatch(x.root, rows);
  assert.deepEqual(await windowsBatch(x.root, rows, preview), ['restored']);
  for (const r of rows) assert.equal(readFileSync(path.join(x.root, r.from), 'utf8'), r.from);
  assert.equal(existsSync(path.join(x.root, row.to)), false);
});

test('Windows refuses to undo over a new source or with a changed file', { skip: !windows }, async t => {
  const x = fixture(t, windowsBatch);
  const source = path.join(x.root, row.from);
  const target = path.join(x.root, row.to);
  writeFileSync(source, 'first');
  await x.apply((await x.request()).token);
  writeFileSync(source, 'keep');
  const blocked = await x.request();
  assert.equal(blocked.token, null);
  assert.equal(blocked.rows[0].conflict, 'occupied');
  assert.equal(readFileSync(source, 'utf8'), 'keep');
  rmSync(source);
  writeFileSync(target, 'a new revision');
  const stale = await x.request();
  assert.equal(stale.token, null);
  assert.equal(stale.rows[0].conflict, 'changed');
  assert.equal(readFileSync(target, 'utf8'), 'a new revision');
});
