// Tests of a live session and the manager kept in sync both ways (case 3): the changes of a project's runs, pull
// requests and board (by the manager, the owner or Chiefmate) reach the project's open sessions in the app by themselves,
// gathered within a minute into one note that wakes no one and that the agent reads with its next turn
// (src/sessionnews.mjs, projectChanges in src/sessions.mjs); the manager's answer to a session that wrote to it lands in
// that session (chat reply, replyToSession), and nowhere else; a session of another project, an ended one and the
// conversation with the agent in charge get nothing. A stand-in Claude Code records what the session's agent reads.
// Everything is made up, in its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass
// again), else a temporary one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-sync-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, no GitHub
const temp = process.env.CHIEFMATE_DATA;
// The session's folder and a stand-in Claude Code that writes down each turn's input, then ends the turn.
const work = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-sync-work-'));
const calls = path.join(work, 'calls.jsonl');
const fake = path.join(work, 'fake-claude.mjs');
writeFileSync(fake, [
  "import { appendFileSync } from 'node:fs';",
  'const args = process.argv.slice(2);',
  "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
  "const streamed = args.includes('--input-format');",
  "let raw = '';",
  'let done = false;',
  'const go = prompt => {',
  '  if (done) return;',
  '  done = true;',
  `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ session: process.env.CHIEFMATE_SESSION, prompt }) + '\\n');`,
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
  "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Read it.' }] } });",
  "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'done', session_id: id, num_turns: 1 }), 100);",
  '};',
  "process.stdin.on('data', d => {",
  '  raw += d;',
  "  if (streamed && raw.includes('\\n')) {",
  "    try { const c = JSON.parse(raw.slice(0, raw.indexOf('\\n'))).message.content; go(typeof c === 'string' ? c : c.map(b => b.text ?? '').join('')); } catch { go(raw); }",
  '  }',
  '});',
  "process.stdin.on('end', () => go(raw));",
].join('\n'));
process.env.CHIEFMATE_CLAUDE = fake;

const sessions = await import('../src/sessions.mjs');
const news = await import('../src/sessionnews.mjs');
const { readRun, saveRun } = await import('../src/store.mjs');
const { agentSender, chat, composeMessage, removePending, sendToManager } = await import('../src/manager.mjs');
const { cancelQueued, editQueued, holdRun } = await import('../src/queue.mjs');
const { turnChanges } = await import('../src/charge.mjs');
const { ownerOnly } = await import('../src/server.mjs');
const { t } = await import('../src/i18n.mjs');

after(() => {
  news.stopSessionNews();
  rmSync(work, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

let count = Number(String(Date.now()).slice(-8));
const id = name => `${name}-${++count}`;
const minutesAgo = m => new Date(Date.now() - m * 60_000).toISOString();
const folder = path.join(temp, 'sessions');
mkdirSync(folder, { recursive: true });
/** A live session's record, as Chiefmate keeps it (made up). */
function session(project, fields = {}) {
  const s = { id: id('2026-12-04-1750-project-shop-work'), name: `Shop ${count}`, tool: 'claude', mode: 'app', status: 'open', project, cwd: work, started: minutesAgo(30), toolSession: randomUUID(), turns: 0, model: 'm', ...fields };
  writeFileSync(path.join(folder, `${s.id}.json`), JSON.stringify(s));
  return s;
}
const notes = sid => sessions.sessionHistory(sid).items.filter(e => e.news);
const queued = (project, title, fields = {}) => saveRun({ id: id('r'), kind: 'task', project, title, status: 'queued', created: minutesAgo(60), steps: [{ agent: 'generalist', status: 'pending' }], ...fields });
const turnsOf = sid => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.session === sid) : []);
async function idle(sid) {
  for (let i = 0; i < 150 && (sessions.turnOf(sid) || (sessions.readSession(sid)?.queue ?? []).length); i++) await new Promise(r => setTimeout(r, 100));
}

test('case 3: the manager merges, cancels, holds and edits; the session hears of it by itself, and the answer lands there', async () => {
  const shop = id('shop');
  const farm = id('farm');
  const merged = saveRun({ id: id('r'), kind: 'task', project: shop, title: 'Cart total', status: 'done', created: minutesAgo(120), ended: minutesAgo(50), pullRequest: `https://github.com/acme/${shop}/pull/21`, steps: [] });
  const doomed = queued(shop, 'Old search');
  const edited = queued(shop, 'Coupon field');
  const elsewhere = queued(farm, 'Barn door');
  // Opened before the changes: the one at work, one of another project, one that ended, the agent in charge's, one idle.
  const mine = session(shop);
  const other = session(farm);
  const ended = session(shop, { status: 'ended', ended: minutesAgo(5) });
  const charge = session(shop, { charge: true });
  const quiet = session(shop);
  sessions.startProjectNews();

  // The session's agent asks the manager (chat say --from <session>), while it answers something else.
  chat.responding = true;
  const sent = sendToManager('Is PR 21 still pending? The board says so.', { sender: agentSender({ session: mine.id }) });
  chat.responding = false;
  assert.ok(sessions.readSession(mine.id).wroteManager?.at, 'the session that wrote to the manager was not marked');
  assert.ok(sessions.waitsForManager(sessions.readSession(mine.id)), "the manager's situation does not show the session waiting for its answer");
  const told = composeMessage('Sam', [sent]);
  assert.match(told, new RegExp(`chat reply ${mine.id} "<your answer>"`), told);
  assert.match(told, /never by Sam copying it/);
  removePending(sent.id);

  // The manager acts on the project: a merge, a cancel, a hold then a release, an edit; and on another project.
  const fresh = readRun(merged.id);
  fresh.merged = { at: new Date().toISOString(), by: 'manager', how: 'pr' };
  saveRun(fresh);
  assert.equal(cancelQueued(doomed.id, 'manager'), 'canceled');
  holdRun(edited.id, true, 'manager', 'waits for the cart fix');
  holdRun(edited.id, false, 'manager');
  editQueued(edited.id, { append: 'Also the empty state.' }, { by: 'manager' });
  holdRun(elsewhere.id, true, 'manager', 'not now');
  // Gathered for a minute: nothing written yet, and no turn started.
  assert.equal(notes(mine.id).length, 0, 'the changes were written one by one instead of gathered');

  // The manager's answer: it lands in the session, and its turn reads the changes gathered so far first.
  const answer = sessions.replyToSession(mine.id, 'Yes, it was merged a minute ago; I canceled the old search.');
  assert.equal(answer.by, 'reply');
  assert.equal(sessions.waitsForManager(sessions.readSession(mine.id)), null, 'an answered session still shows as waiting');
  await idle(mine.id);
  const [turn] = turnsOf(mine.id);
  assert.ok(turn, 'the answer started no turn of the session');
  assert.match(turn.prompt, /\[The answer of Chiefmate's manager to your message to it, sent .+; not a message from /);
  assert.match(turn.prompt, /Yes, it was merged a minute ago/);
  assert.match(turn.prompt, /## Chiefmate's notices since your previous turn/);
  for (const r of [merged, doomed, edited]) assert.ok(turn.prompt.includes(`[${r.id}]`), `the turn did not read the change of ${r.id}:\n${turn.prompt}`);
  assert.ok(!turn.prompt.includes(elsewhere.id), "another project's change reached the session");
  assert.ok(turn.prompt.indexOf("## Chiefmate's notices") < turn.prompt.indexOf('## This turn'), 'the notices came after the answer');

  // One note for the whole burst, in each open session of the project in the app.
  const [note] = notes(mine.id);
  assert.equal(notes(mine.id).length, 1, 'the burst was not gathered into one note');
  assert.ok(note.text.includes(t('merged {who}', { who: t('by the manager') })), note.text);
  assert.ok(note.text.includes(t('canceled')), note.text);
  assert.ok(note.text.includes(t('held {who}: {reason}', { who: t('by the manager'), reason: 'waits for the cart fix' })) && note.text.includes(t('released')), note.text);
  assert.ok(note.text.includes(t('edited {who} ({what})', { who: t('by the manager'), what: 'instruction' })), note.text);
  assert.equal(note.text.split('\n').filter(l => l.startsWith('- ')).length, 3, `one line per run:\n${note.text}`);
  assert.deepEqual([...note.runs].sort(), [merged.id, doomed.id, edited.id].sort());
  const history = sessions.sessionHistory(mine.id).items;
  assert.ok(history.some(e => e.kind === 'owner' && e.by === 'reply' && e.text.startsWith('Yes, it was merged')), 'the answer is not in the session as the manager\'s');

  // The idle session of the project got the note too, and no turn for it.
  assert.equal(notes(quiet.id).length, 1);
  assert.equal(turnsOf(quiet.id).length, 0, 'a notice woke an idle session');
  assert.equal(sessions.turnOf(quiet.id), null);
  // Nothing for another project's session, an ended one or the agent in charge's.
  for (const s of [other, ended, charge]) assert.equal(notes(s.id).length, 0, `${s.id} got the project's notes`);
  news.flushSessionNews(farm);
  assert.equal(notes(other.id).length, 1, "the other project's own session did not hear of its change");
  assert.ok(notes(other.id)[0].text.includes(elsewhere.id));

  // The next turn reads nothing again.
  sessions.sayToSession(mine.id, 'Thanks, go on.');
  await idle(mine.id);
  const second = turnsOf(mine.id)[1];
  assert.ok(second && !second.prompt.includes("Chiefmate's notices"), 'the same notices were read twice');
});

test("case 3: the manager answers only a session that wrote to it lately and is still open; the rest stays at the owner's request", () => {
  const shop = id('shop');
  const never = session(shop);
  assert.throws(() => sessions.replyToSession(never.id, 'Hello'), e => e.message.includes(String(sessions.REPLY_HOURS)) && e.message.includes('--owner-asked'));
  const old = session(shop, { wroteManager: { at: minutesAgo(sessions.REPLY_HOURS * 60 + 5) } });
  assert.throws(() => sessions.replyToSession(old.id, 'Hello'));
  assert.equal(sessions.waitsForManager(sessions.readSession(old.id)), null, 'a question older than the reply window still shows as waiting');
  const closed = session(shop, { status: 'ended', wroteManager: { at: minutesAgo(10) } });
  assert.throws(() => sessions.replyToSession(closed.id, 'Hello'));
  const window = session(shop, { mode: 'window', wroteManager: { at: minutesAgo(10) } });
  assert.throws(() => sessions.replyToSession(window.id, 'Hello'));
  assert.equal(sessions.readSession(closed.id).status, 'ended', 'an answer resumed an ended session');
  for (const s of [never, old, closed, window]) assert.equal(sessions.sessionHistory(s.id).items.filter(e => e.by === 'reply').length, 0);
  // Keyless only as the manager's: the owner writes in the session itself.
  assert.equal(ownerOnly('/api/session/reply', { by: 'manager', id: never.id, text: 'x' }), false);
  assert.equal(ownerOnly('/api/session/reply', { id: never.id, text: 'x' }), true);
});

test("the agent in charge's and Work now's changes are not told twice: a run a notice tells of leaves its own line out", () => {
  const shop = id('shop');
  const config = { owner: 'Sam', language: 'en', projects: { [shop]: { name: 'Shop' } } };
  const r = queued(shop, 'Old search');
  const { seen } = turnChanges(config, shop, null, { resumed: false, runs: [r], items: [] });
  const gone = { ...r, status: 'canceled', ended: new Date().toISOString() };
  const plain = turnChanges(config, shop, seen, { runs: [gone], items: [] }).text;
  assert.match(plain, new RegExp(`Run ended: Old search \\[run ${r.id}\\], canceled`));
  const notice = { at: new Date().toISOString(), text: `Run "Old search" [${r.id}]: canceled.`, news: true, notice: true, runs: [r.id] };
  const told = turnChanges(config, shop, seen, { notices: [notice], runs: [gone], items: [] }).text;
  assert.ok(!told.includes('Run ended: Old search'), told);
  assert.ok(told.includes(`Chiefmate's notice`) && told.includes(`[${r.id}]: canceled.`), told);
});

test('project notices distinguish manager work, direct owner actions and deliveries whose level changed', () => {
  const owner = 'Sam';
  const base = { id: id('run'), project: 'shop', title: 'Report', status: 'running' };
  const done = { ...base, status: 'done', delivered: work, level: 1, ended: new Date().toISOString() };
  const finish = (r, item) => news.runChanges(news.runMark({ ...base, level: r.level }), news.runMark(r), r, owner, null, item);
  const manager = [t('finished: the manager handles this delivery{pr}', { pr: '' })];
  assert.deepEqual(finish(done), manager);
  assert.deepEqual(finish({ ...done, level: null }, { level: 1 }), manager);
  assert.deepEqual(finish({ ...done, level: 2, ownerApproved: { at: done.ended } }), manager);
  assert.deepEqual(finish({ ...done, level: 2 }, { level: 1 }), [t('finished: its delivery waits for {owner}{pr}', { owner, pr: '' })]);

  const got = [];
  news.stopSessionNews();
  saveRun(done);
  news.startSessionNews([], (_, entries) => got.push(...entries), () => owner);
  try {
    const item = { project: 'shop', title: 'Report', level: 1 };
    news.itemChanged(null, { ...item, id: 1, status: 'triaged' }, 'manager');
    news.itemChanged(null, { ...item, id: 2, status: 'waiting_owner', run: done.id }, 'manager');
    news.itemChanged(null, { ...item, id: 3, status: 'waiting_owner' }, 'manager');
    news.flushSessionNews('shop');
    assert.equal(got.length, 3);
    for (const n of [0, 1]) assert.ok(got[n].text.includes(t('waiting for the manager')), got[n].text);
    assert.ok(got[2].text.includes(t('waiting for {owner}', { owner })), got[2].text);
  } finally {
    news.stopSessionNews();
  }
});

test('what a run, a board item and a pull request say, and a burst gathered into one note', () => {
  const owner = 'Sam';
  const base = { id: 'r1', title: 'Cart', status: 'queued' };
  const mark = r => news.runMark(r);
  assert.deepEqual(news.runChanges(null, mark(base), base, owner), [t('new in the queue')]);
  const running = { ...base, status: 'running', steps: [{ status: 'running' }] };
  assert.deepEqual(news.runChanges(mark(base), mark(running), running, owner), [t('started')]);
  // A step that moves on, its bubble or its rank tells nothing.
  const step2 = { ...running, steps: [{ status: 'done' }, { status: 'running' }], rank: 3, speech: [{ text: 'hi' }] };
  assert.deepEqual(news.runChanges(mark(running), mark(step2), step2, owner), []);
  const done = { ...running, status: 'done', pullRequest: 'https://github.com/acme/shop/pull/3' };
  assert.deepEqual(news.runChanges(mark(running), mark(done), done, owner), [t('finished: its delivery waits for {owner}{pr}', { owner, pr: ' (https://github.com/acme/shop/pull/3)' })]);
  // A local delivery sent after it ended (src/localpr.mjs): its pull request opened, told once.
  const local = { ...running, status: 'done', delivered: 'C:/clone' };
  const sent = { ...local, pullRequest: 'https://github.com/acme/shop/pull/9' };
  assert.deepEqual(news.runChanges(mark(local), mark(sent), sent, owner), [t('sent: pull request {url} opened', { url: 'https://github.com/acme/shop/pull/9' })]);
  assert.deepEqual(news.runChanges(mark(sent), mark(sent), sent, owner), []);
  const byOwner = { ...done, merged: { at: '2026-12-04T19:00:00Z', by: 'owner' } };
  assert.deepEqual(news.runChanges(mark(done), mark(byOwner), byOwner, owner), [t('merged {who}', { who: t('by {owner}', { owner }) })]);
  const failedMerge = { ...done, mergeFailed: { at: '2026-12-04T19:01:00Z', why: 'conflict in cart.js' } };
  assert.deepEqual(news.runChanges(mark(done), mark(failedMerge), failedMerge, owner), [t('the merge failed: {why}', { why: 'conflict in cart.js' })]);
  const redone = { ...base, retries: [{ by: 'manager' }], talk: [{ who: 'manager', text: 'Use the old API.' }], level: 2, movedAt: '2026-12-04T19:02:00Z', movedBy: 'owner' };
  assert.deepEqual(news.runChanges(mark(base), mark(redone), redone, owner), [
    t('a step redone {who}', { who: t('by the manager') }), t('the manager wrote to its agent: "{text}"', { text: 'Use the old API.' }),
    t('moved in the queue {who}', { who: t('by {owner}', { owner }) }), t('approval level now {level}', { level: 2 }),
  ]);

  // The board and pull requests, through the same gathering: one note, one line each, the latest state last.
  const got = [];
  news.startSessionNews([], (project, entries) => got.push({ project, text: news.newsText(entries) }), () => owner);
  news.itemChanged({ id: 7, project: 'shop', title: 'Coupon', status: 'in_progress' }, { id: 7, project: 'shop', title: 'Coupon', status: 'done' }, 'manager');
  news.itemChanged({ id: 8, project: 'shop', title: 'Same', status: 'todo' }, { id: 8, project: 'shop', title: 'Same', status: 'todo' }, 'manager');
  news.prSettled('shop', { url: 'https://github.com/acme/shop/pull/9', title: 'Footer' }, 'merged');
  news.prSettled('farm', { url: 'https://github.com/acme/farm/pull/2' }, 'closed');
  news.flushSessionNews('shop');
  assert.equal(got.length, 1);
  assert.equal(got[0].project, 'shop');
  assert.ok(got[0].text.includes(t('Board item #{id} "{title}"', { id: 7, title: 'Coupon' })) && got[0].text.includes(t('now {status}, {who}', { status: t('done'), who: t('by the manager') })), got[0].text);
  assert.ok(!got[0].text.includes('#8'), 'an item that did not change was told');
  assert.ok(got[0].text.includes('https://github.com/acme/shop/pull/9') && got[0].text.includes(t('merged')), got[0].text);
  news.flushSessionNews('farm');
  assert.equal(got[1].text, `${t('Pull request {url}{title}', { url: 'https://github.com/acme/farm/pull/2', title: '' })}: ${t('closed without merging')}.`);
  news.stopSessionNews();
  news.prSettled('shop', { url: 'https://github.com/acme/shop/pull/10' }, 'merged');
  news.flushSessionNews('shop');
  assert.equal(got.length, 2, 'news went out before Chiefmate started following them');
});
