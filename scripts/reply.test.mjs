// Tests of replying to one earlier message of a conversation (src/reply.mjs, ui/reply.js): the "replyTo" the app sends
// is checked and capped; it is kept with the owner's message in the three conversations (the manager's queue and
// conversation, a step's talk, a live session's queue and history), never with the manager's or an agent's; and the
// reader gets it written plainly before the message. A stand-in Claude Code plays the live session's agent.
// Everything is made up, in its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass
// again), else a temporary one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-reply-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, no GitHub
const temp = process.env.CHIEFMATE_DATA;
// The session's folder and a stand-in Claude Code that writes down each turn's input, then ends the turn.
const work = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-reply-work-'));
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
  "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Got it.' }] } });",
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

const reply = await import('../src/reply.mjs');
const ui = await import('../ui/reply.js');
const { agentSender, chat, composeMessage, midAnswerMessage, removePending, sendToManager } = await import('../src/manager.mjs');
const { addMessage, readConversation, saveRun } = await import('../src/store.mjs');
const { live, liveTurn } = await import('../src/runs.mjs');
const talk = await import('../src/talk.mjs');
const sessions = await import('../src/sessions.mjs');
const { formatDateTime } = await import('../src/i18n.mjs');

after(() => {
  for (const id of [...live.keys()]) live.delete(id);
  rmSync(work, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

const at = '2026-12-05T13:40:00.000Z';
const quote = (fields = {}) => ({ id: 'a1b2c3d4', who: 'Manager', excerpt: 'Shall I merge the cart fix now, or wait for the tests?', at, from: 'recipient', ...fields });
const long = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
const tr = (text, values = {}) => text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

test('replyTo is checked and capped: an id, one line for who, a whole-word excerpt, a real date', () => {
  assert.equal(reply.cleanReply(null), null);
  assert.equal(reply.cleanReply(undefined), null);
  assert.equal(reply.cleanReply(''), null);
  for (const bad of [{}, { id: '' }, { id: 'has space' }, { id: 'x'.repeat(65) }, { id: '<b>' }, ['a1'], 'a1b2', 42]) {
    assert.throws(() => reply.cleanReply(bad), /not valid/, JSON.stringify(bad));
  }
  const clean = reply.cleanReply({ id: 'h12', who: ` Bea\n  the   writer ${'x'.repeat(80)}`, excerpt: long, at: 'not a date', from: 'boss', extra: 'dropped' });
  assert.equal(clean.id, 'h12');
  assert.ok(!clean.who.includes('\n') && clean.who.length <= 60 && clean.who.startsWith('Bea the writer'), clean.who);
  assert.ok(clean.excerpt.length <= reply.REPLY_EXCERPT, String(clean.excerpt.length));
  assert.ok(clean.excerpt.endsWith('…') && /word\d+…$/.test(clean.excerpt), clean.excerpt);
  assert.equal(clean.at, undefined);
  assert.equal(clean.from, 'other');
  assert.equal(clean.extra, undefined);
  // An old message's id (its time) is one too; the date is kept as ISO.
  const old = reply.cleanReply({ id: `at:${at}`, excerpt: 'Hi', at, from: 'owner' });
  assert.deepEqual(old, { id: `at:${at}`, who: '', excerpt: 'Hi', at, from: 'owner' });
  // The app's own rule is the same, so what it shows is what goes.
  assert.equal(ui.excerpt(long), reply.excerpt(long));
  assert.equal(ui.excerpt('  two\n\nlines  '), 'two lines');
});

test("the reader's line says whose message it answers, when, and its excerpt", () => {
  const when = formatDateTime(at);
  assert.equal(reply.replyLine(quote(), 'Sam'), `[Replying to your message of ${when}: "Shall I merge the cart fix now, or wait for the tests?"]`);
  assert.equal(reply.replyLine(quote({ from: 'owner', who: 'You' }), 'Sam'), `[Replying to Sam's own earlier message of ${when}: "Shall I merge the cart fix now, or wait for the tests?"]`);
  assert.equal(reply.replyLine(quote({ from: 'other', who: 'Bea', at: undefined }), 'Sam'), '[Replying to Bea\'s message: "Shall I merge the cart fix now, or wait for the tests?"]');
  assert.match(reply.replyLine(quote({ excerpt: '' })), /"\(no text: an image or a file\)"/);
  assert.equal(reply.replyLine(null), '');
  assert.equal(reply.withReply('Wait for the tests.', null, 'Sam'), 'Wait for the tests.');
  assert.equal(reply.withReply('Wait for the tests.', 'a1b2c3d4', 'Sam'), 'Wait for the tests.'); // an agent's own mark: a plain id
  assert.ok(reply.withReply('Wait for the tests.', quote(), 'Sam').endsWith(']\nWait for the tests.'));
});

test("the manager's conversation: the owner's reply is kept in the queue and reaches the manager before the text", () => {
  chat.responding = true; // it answers something else: the message waits in the queue
  try {
    const sent = sendToManager('Wait for the tests.', { replyTo: quote() });
    assert.deepEqual(sent.replyTo, quote());
    const told = composeMessage('Sam', [sent]);
    const line = `[Replying to your message of ${formatDateTime(at)}: "Shall I merge the cart fix now, or wait for the tests?"]`;
    assert.ok(told.includes(`${line}\nWait for the tests.`), told);
    // Sent in the middle of an answer: the same line.
    assert.ok(midAnswerMessage('Sam', [sent]).includes(`${line}\nWait for the tests.`));
    // A queued message alone, after being edited, keeps it.
    assert.ok(composeMessage('Sam', [{ ...sent, queued: true, edited: at }]).includes(line));
    removePending(sent.id);
    // An agent's message carries none, whatever it sends.
    const agent = sendToManager('Done with the cart.', { sender: agentSender({ run: 'r-1', step: 1, agent: 'generalist' }), replyTo: quote() });
    assert.equal(agent.replyTo, undefined);
    assert.ok(!composeMessage('Sam', [agent]).includes('Replying to'));
    removePending(agent.id);
    // A broken one is refused, with the text kept by the app (nothing is queued).
    assert.throws(() => sendToManager('Hello', { replyTo: { id: 'no spaces allowed' } }), /not valid/);
  } finally {
    chat.responding = false;
  }
  // Every message of the conversation has an id a reply can point to; one given (the queue's) is kept.
  addMessage('system', 'A line of Chiefmate.');
  addMessage('you', 'Hi', { id: 'q1w2e3r4', replyTo: quote() });
  const [first, second] = readConversation().slice(-2);
  assert.match(first.id, /^[0-9a-f]{8}$/);
  assert.equal(second.id, 'q1w2e3r4');
  assert.deepEqual(second.replyTo, quote());
});

test("a step's talk: the owner's reply is kept with the message and reaches the agent's next turn; the manager's never", async () => {
  const config = { owner: 'Mira', language: 'en', projects: { garden: { name: 'Garden' } } };
  const run = { id: `reply-talk-${Date.now()}`, title: 'Plant the beds', project: 'garden', status: 'running', created: at, steps: [{ agent: 'writer', status: 'running', tool: 'claude' }], talk: [], requests: [] };
  saveRun(run);
  const l = { run: run.id, memory: run, project: 'garden', title: run.title, agent: 'writer', step: 1, talking: true, heldUntil: 0, actions: [], since: at };
  l.process = { halt: () => true, interrupt: () => true, deliver: () => true, cancel: () => {} };
  live.set(run.id, l);
  try {
    const entry = talk.talkTo(run.id, 'Use the north bed', { replyTo: quote({ who: 'writer', excerpt: 'Which bed first?' }) });
    assert.equal(entry.replyTo.excerpt, 'Which bed first?');
    const guided = talk.talkTo(run.id, 'Water first', { by: 'manager', replyTo: quote() });
    assert.equal(guided.replyTo, undefined, "the manager's guidance carried a reply");
    const turn = liveTurn(run, 1, l, {}, { config, save: () => {} });
    assert.equal(typeof turn, 'string');
    assert.ok(turn.includes(`[Replying to your message of ${formatDateTime(at)}: "Which bed first?"]\nUse the north bed`), turn);
    assert.equal(turn.split('Replying to').length, 2, 'the line went with more than the one message');
    // The plain turn (no live conversation) says it the same way.
    assert.ok(talk.ownerTurn([entry], config).startsWith('Message from Mira'));
    assert.ok(talk.ownerTurn([entry], config).includes('[Replying to your message'));
  } finally {
    live.delete(run.id);
  }
});

/** Until a live session's turn ends and its queue is empty. */
async function idle(id) {
  for (let i = 0; i < 150 && (sessions.turnOf(id) || (sessions.readSession(id)?.queue ?? []).length); i++) await new Promise(r => setTimeout(r, 100));
}

test("a live session: the owner's reply goes into the queue, the history and the agent's turn", async () => {
  const folder = path.join(temp, 'sessions');
  mkdirSync(folder, { recursive: true });
  const s = { id: `2026-12-05-1500-reply-${Date.now()}`, name: 'Shop', tool: 'claude', mode: 'app', status: 'open', cwd: work, started: at, toolSession: randomUUID(), turns: 0, model: 'm', firstMessage: true };
  writeFileSync(path.join(folder, `${s.id}.json`), JSON.stringify(s));
  const sent = sessions.sayToSession(s.id, 'Yes, the blue one', { replyTo: quote({ id: 'h7', who: 'Claude Code', excerpt: 'Blue or green button?' }) });
  assert.equal(sent.replyTo.id, 'h7');
  await idle(s.id);
  const owner = sessions.sessionHistory(s.id).items.find(e => e.kind === 'owner');
  assert.equal(owner.id, sent.id, 'the history lost the id the queue gave it');
  assert.equal(owner.replyTo.excerpt, 'Blue or green button?');
  const turns = existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(x => JSON.parse(x)).filter(c => c.session === s.id) : [];
  assert.ok(turns[0]?.prompt.includes('[Replying to your message of') && turns[0].prompt.includes('"Blue or green button?"]\nYes, the blue one'), turns[0]?.prompt);
  // The manager writing at the owner's request carries none.
  assert.equal(sessions.sayToSession(s.id, 'From the manager', { by: 'manager', replyTo: quote() }).replyTo, undefined);
  await idle(s.id);
});

test("the app's parts: the marks of a message, its Reply button, the quote and the band above the box", () => {
  const h = { t: tr, esc };
  const mark = { id: 'h3', who: 'Bea "B"', at, from: 'recipient' };
  const attrs = ui.msgAttrs(mark, h);
  assert.equal(attrs, ` data-msg-id="h3" data-msg-who="Bea &quot;B&quot;" data-msg-at="${at}" data-msg-from="recipient"`);
  assert.equal(ui.msgAttrs({ id: null }, h), '');
  assert.match(ui.replyButtonHtml(mark, h), /data-msg-reply aria-label="Reply to the message from Bea &quot;B&quot;"[^>]*>Reply</);
  assert.match(ui.replyButtonHtml({ from: 'owner' }, h), /aria-label="Reply to your message"/);
  // What a message makes, read back from its marks as the browser gives them (dataset).
  const made = ui.replyOf({ msgId: 'h3', msgWho: 'Bea', msgAt: at, msgFrom: 'recipient' }, `  ${long}  `);
  assert.deepEqual(Object.keys(made).sort(), ['at', 'excerpt', 'from', 'id', 'who']);
  assert.ok(made.excerpt.length <= ui.REPLY_EXCERPT);
  assert.equal(ui.replyOf({}, 'text'), null);
  assert.deepEqual(ui.replyPayload(made), { replyTo: { id: 'h3', who: 'Bea', excerpt: made.excerpt, at, from: 'recipient' } });
  assert.deepEqual(ui.replyPayload(null), {});
  // The quote over a reply: escaped, a button that leads to the message; none for older messages or an agent's plain id.
  const html = ui.quoteHtml({ ...quote(), who: '<i>Bea</i>', excerpt: '<b>hi</b>' }, h);
  assert.match(html, /^<button type="button" class="msg-quote" data-quote-jump="a1b2c3d4"/);
  assert.ok(!html.includes('<b>') && !html.includes('<i>') && html.includes('&lt;b&gt;hi&lt;/b&gt;'));
  assert.equal(ui.quoteHtml(undefined, h), '');
  assert.equal(ui.quoteHtml('a1b2c3d4', h), '');
  assert.match(ui.quoteHtml(quote({ from: 'owner' }), h), /msg-quote-who">You</);
  assert.match(ui.quoteHtml(quote({ excerpt: '' }), h), /\(an image or a file\)/);
  // The band: who, the excerpt and X; nothing with no reply.
  const bar = ui.replyBarHtml(quote({ who: 'Bea' }), h);
  assert.match(bar, /quote-bar-who">Replying to Bea</);
  assert.match(bar, /data-quote-cancel aria-label="Cancel the reply"/);
  assert.match(ui.replyBarHtml(quote({ from: 'owner' }), h), /Replying to your own message/);
  assert.equal(ui.replyBarHtml(null, h), '');
});
