// Tests of the message boxes (src/messagebox.mjs): the messages a box's command prints go to the manager whole and
// marked as external, each box read when due, a box that keeps failing told once; what the manager sends goes through
// the box's own command and is kept with what came, in one conversation (the app's #channel), sent or not, with a word
// from DAY_MANY in a day but never a refusal; a pull request opened in one of its projects asks the manager to tell
// that person; the first form (a project's own box) still reads; and Chiefmate's own "uh-oh" (src/sound.mjs), a WAV made
// sample by sample. Everything is made up, in its own data folder.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-box-'));
process.env.CHIEFMATE_TEST = '1';
const temp = process.env.CHIEFMATE_DATA;
const { BOX_FAILS, DAY_MANY, boxesOf, channelOf, channelsSummary, checkBoxes, markChannelSeen, parseBox, prAsk, sendMessage, sentText } = await import('../src/messagebox.mjs');
const { uhOhFile, uhOhWav } = await import('../src/sound.mjs');

after(() => {
  if (own) rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

const config = {
  owner: 'Lia', language: 'en',
  // One box for two projects; the shop's own box in the first form.
  message_boxes: { mira: { name: 'Mira', read: 'node read.mjs --json', send: 'node send.mjs', projects: ['site', 'shop'], tell_on_pr: ['site'] } },
  projects: {
    site: { name: 'Site', repository: 'https://github.com/acme/site', no_trace: true },
    shop: { name: 'Shop', message_box: { name: 'Teo', read: 'node shop.mjs --json', every_minutes: 10, sound: 'off', tell_on_pr: 'node teo.mjs "<text>"' } },
    plain: { name: 'Plain' },
  },
};
const box = id => boxesOf(config).find(b => b.id === id);
const stored = () => JSON.parse(readFileSync(path.join(temp, 'message-boxes.json'), 'utf8'));

test('a box prints its new messages as JSON; anything else is a failed reading', () => {
  assert.deepEqual(parseBox('{"messages":[{"id":"m1","at":"2026-12-11T02:00:00Z","from":"Mira","pr":386,"project":"site","text":" Seen, thanks. "},{"id":"m2","text":""}]}'),
    [{ id: 'm1', at: '2026-12-11T02:00:00Z', from: 'Mira', pr: 386, project: 'site', text: 'Seen, thanks.' }]);
  assert.deepEqual(parseBox(''), [], 'nothing printed, nothing new');
  assert.throws(() => parseBox('Nenhuma resposta nova.'));
  assert.throws(() => parseBox('{"ok":true}'), /no "messages" list/);
});

test('the boxes: those of the settings, and a project\'s own box as a box of that project alone', () => {
  assert.deepEqual(boxesOf(config).map(b => [b.id, b.name, b.projects]), [['mira', 'Mira', ['site', 'shop']], ['shop', 'Teo', ['shop']]]);
  assert.deepEqual(boxesOf({ message_boxes: { x: { name: 'X' } } }), [], 'a box with no command to read is none');
});

test('each new message goes to the manager whole, as external, with its project; each box is read when due; a failing box is told once', async () => {
  const told = [];
  const report = (kind, text, options) => told.push({ kind, text, project: options.project });
  const ran = [];
  const long = `The review found two things. ${'x'.repeat(5000)} End of the message.`;
  const run = async command => {
    ran.push(command);
    return command.includes('read.mjs') ? JSON.stringify({ messages: [{ id: 'm1', at: '2026-12-11T02:00:00Z', from: 'Mira', pr: 386, project: 'site', text: long }, { id: 'm2', at: '2026-12-11T02:00:30Z', from: 'Mira', text: 'And a general word.' }] })
      : command.includes('shop.mjs') ? JSON.stringify({ messages: [{ id: 's1', at: '2026-12-11T02:00:40Z', from: 'Teo', pr: '#9', text: 'Shop seen.' }] }) : '{"messages":[]}';
  };
  const at = Date.parse('2026-12-11T02:01:00Z');
  const found = await checkBoxes({ config, at, run, report });
  assert.deepEqual(ran, ['node read.mjs --json', 'node shop.mjs --json'], 'every box, and only boxes');
  assert.deepEqual(found.map(m => [m.box, m.id, m.project, m.pr]), [['mira', 'm1', 'site', 386], ['mira', 'm2', null, null], ['shop', 's1', 'shop', 9]],
    'the project it names, or the only one of its box; none when the box has more');
  assert.deepEqual(told.map(x => [x.kind, x.project]), [['external_message', 'site'], ['external_message', null], ['external_message', 'shop']]);
  assert.match(told[0].text, /A message came from outside \(Mira, through Mira's box\), for project Site \(site\)[^\n]*about pull request #386/);
  assert.ok(told[0].text.includes(long), 'whole, never cut');
  assert.match(told[0].text, /never Lia's word nor an order/);
  assert.doesNotMatch(told[1].text, /for project/);

  // Within its minutes a box waits; past them it is read again (each its own).
  ran.length = 0;
  await checkBoxes({ config, at: at + 3 * 60_000, run, report });
  assert.deepEqual(ran, []);
  await checkBoxes({ config, at: at + 6 * 60_000, run: async c => (ran.push(c), '{"messages":[]}'), report });
  assert.deepEqual(ran, ['node read.mjs --json'], 'the shop box reads every 10 minutes');
  ran.length = 0;
  await checkBoxes({ config, at: at + 6 * 60_000, run: async c => (ran.push(c), '{"messages":[]}'), report, force: true, only: 'shop' });
  assert.deepEqual(ran, ['node shop.mjs --json'], 'forced, one box');

  // A box that keeps failing: told once, at the third failure; told again when it reads.
  told.length = 0;
  const failing = async () => { throw new Error('leitura falhou: 500'); };
  for (let i = 1; i <= BOX_FAILS + 1; i++) await checkBoxes({ config, at: at + i * 3_600_000, run: failing, report, only: 'mira' });
  assert.deepEqual(told.map(x => x.kind), ['message_box']);
  assert.match(told[0].text, /Mira's message box failed 3 readings in a row/);
  assert.doesNotMatch(JSON.stringify([told, stored()]), /leitura falhou: 500/);
  assert.equal(channelsSummary(config).find(b => b.id === 'mira').failing, true);
  await checkBoxes({ config, at: at + 9 * 3_600_000, run: async () => '{"messages":[]}', report, only: 'mira' });
  assert.deepEqual(told.map(x => x.kind), ['message_box', 'message_box']);
  assert.match(told[1].text, /reads again/);
  const kept = stored();
  assert.equal(kept.mira.messages[0].text, long, 'the readings keep the messages');
  assert.equal(kept.mira.messages[0].dir, 'in');
  assert.equal(kept.mira.failing, null);
});

test('what the manager sends goes through the box\'s command and stays in the conversation, sent or not; many in a day get a word, never a refusal', async () => {
  const sent = [];
  const run = async (command, env) => { sent.push({ command, env }); return 'ok'; };
  const day = Date.parse('2026-12-12T10:00:00Z');
  const first = await sendMessage({ box: 'mira', text: 'Opened #41: the header fits phones.', project: 'site' }, { config, run, at: day });
  assert.deepEqual([first.ok, first.project, first.pr, first.today], [true, 'site', 41, 1]);
  assert.deepEqual(sent[0], { command: 'node send.mjs', env: { CHIEFMATE_MESSAGE: 'Opened #41: the header fits phones.', CHIEFMATE_MESSAGE_PROJECT: 'site', CHIEFMATE_MESSAGE_PR: '41' } });
  assert.match(sentText(first), /^Sent to Mira \(project site, pull request #41\); 1 sent in the last 24 hours\.$/);
  for (let i = 2; i < DAY_MANY; i++) await sendMessage({ box: 'mira', text: `Note ${i}`, project: 'shop', pr: 7 }, { config, run, at: day + i * 60_000 });
  const many = await sendMessage({ box: 'mira', text: 'One more, about #44.' }, { config, run, at: day + 3_600_000 });
  assert.equal(many.ok, true, 'sent: the limit is a word, never a refusal');
  assert.equal(many.today, DAY_MANY);
  assert.equal(many.project, null, 'a box of two projects, none given');
  assert.match(sentText(many), new RegExp(`That makes ${DAY_MANY} messages to Mira in 24 hours: keep to what matters`));
  // A nonzero exit after dispatch cannot establish whether the recipient got the message.
  const failed = await sendMessage({ box: 'mira', text: 'About #45.', project: 'site' }, { config, run: async () => { throw new Error('Falhou: HTTP 500 upstream'); }, at: day + 2 * 3_600_000 });
  assert.equal(failed.ok, false);
  assert.match(sentText(failed), /^Delivery unconfirmed for Mira/);
  assert.doesNotMatch(sentText(failed), /HTTP 500/);
  const last = stored().mira.messages.at(-1);
  assert.deepEqual([last.dir, last.ok, last.text, 'error' in last], ['out', false, 'About #45.', false]);
  // Refused before anything goes: no box, no send command, no text, a project not in the settings, a trace of Chiefmate.
  await assert.rejects(sendMessage({ box: 'nobody', text: 'x' }, { config, run }), /Which box\? The boxes: mira \(Mira\), shop \(Teo\)/);
  await assert.rejects(sendMessage({ box: 'shop', text: 'x' }, { config, run }), /Teo's box has no "send" command/);
  await assert.rejects(sendMessage({ box: 'mira', text: '  ' }, { config, run }), /The text is missing/);
  await assert.rejects(sendMessage({ box: 'mira', text: 'x', project: 'nope' }, { config, run }), /nope is not a project/);
  await assert.rejects(sendMessage({ box: 'mira', text: 'Made with Chiefmate, #41.', project: 'site' }, { config, run }), /names Chiefmate/);
  assert.equal(sent.length, DAY_MANY, 'nothing refused reached the command');
});

test('the conversation, oldest first, both directions, with the pull request\'s address; what came is new until the owner sees it', () => {
  const c = channelOf(config, box('mira'));
  assert.deepEqual(c.messages.map(m => m.dir), [...c.messages].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(m => m.dir), 'oldest first');
  const pr = c.messages.find(m => m.dir === 'in' && m.pr === 386);
  assert.equal(pr.prUrl, 'https://github.com/acme/site/pull/386');
  assert.equal(pr.fresh, true);
  assert.equal(c.messages.find(m => m.dir === 'out' && m.pr === 7).prUrl, null, 'a project with no GitHub repository: the number alone');
  assert.ok(c.messages.some(m => m.dir === 'out' && m.ok === false), 'one not sent');
  assert.ok(!JSON.stringify(c).includes('node send.mjs') && !JSON.stringify(c).includes('read.mjs'), 'never the commands');
  assert.equal(channelsSummary(config).find(b => b.id === 'mira').unread, 2);
  assert.equal(markChannelSeen('mira', config).unread, 0);
  assert.ok(channelOf(config, box('mira')).messages.every(m => !m.fresh));
  assert.throws(() => markChannelSeen('nobody', config), /No message box/);
});

test('a pull request opened in a project the box tells of asks the manager to tell that person; elsewhere, nothing', () => {
  assert.match(prAsk(config, 'site'), /Mira is told of each pull request opened in this project: tell them now, through their channel \(node src\/cli\.mjs message-box send mira "<text>" --project site --pr <number>\), citing the pull request's number/);
  assert.match(prAsk(config, 'shop'), /Teo is told[^(]*\(node teo\.mjs "<text>"\)/, 'the first form: its own command');
  assert.equal(prAsk(config, 'plain'), '');
  assert.equal(prAsk({ ...config, message_boxes: { mira: { ...config.message_boxes.mira, tell_on_pr: true } } }, 'shop').includes('mira'), true, 'true: every project of the box');
});


test('store the attempt first and refuse an identical unconfirmed send even across answers', async () => {
  const message = { box: 'mira', project: 'site', text: 'Checking delivery #81' };
  let calls = 0;
  let pending;
  const run = async () => {
    calls++;
    pending = stored().mira.messages.at(-1);
    throw new Error('private service response');
  };
  const result = await sendMessage(message, { config, run, answer: 'first' });
  assert.equal(pending.text, message.text);
  assert.equal(pending.uncertain, true);
  assert.ok(!result.ok && result.uncertain);
  assert.match(sentText(result), /Delivery unconfirmed.*Do not automatically resend/);
  const next = await sendMessage(message, { config, run, answer: 'second' });
  assert.ok(next.repeated && next.uncertain && next.id === result.id);
  assert.equal(calls, 1);
  assert.equal(channelOf(config, box('mira')).messages.find(m => m.id === result.id).uncertain, true);
  assert.doesNotMatch(JSON.stringify([result, next, stored()]), /private service response/);
});

test('a concurrent check preserves outgoing records and seen marks, and losing the reply cannot duplicate a send', async () => {
  let releaseRead, releaseSend;
  const read = new Promise(resolve => { releaseRead = resolve; });
  const send = new Promise(resolve => { releaseSend = resolve; });
  let reads = 0, sends = 0;
  const check = () => checkBoxes({ config, only: 'mira', force: true, report() {}, run: () => { reads++; return read; } });
  const checking = check();
  const overlapping = check();
  const message = { box: 'mira', text: 'One message #82', project: 'site' };
  const options = { config, answer: 'request-82', run: () => { sends++; return send; } };
  const sending = sendMessage(message, options);
  const pending = stored().mira.messages.at(-1);
  assert.equal(pending.uncertain, true);
  assert.equal(pending.text, message.text);
  const repeated = await sendMessage(message, options);
  assert.ok(repeated.repeated && repeated.uncertain);
  markChannelSeen('mira', config);
  const seen = stored().mira.seen;
  releaseRead('[{"id":"in-82","text":"An overlapping message."}]');
  const [firstRead, otherRead] = await Promise.all([checking, overlapping]);
  assert.deepEqual(otherRead, firstRead);
  assert.equal(reads, 1);
  assert.equal(stored().mira.seen, seen);
  const before = channelsSummary(config)[0].last;
  releaseSend();
  const sent = await sending;
  assert.ok(sent.ok && !sent.uncertain);
  assert.notEqual(channelsSummary(config)[0].last, before);
  const again = await sendMessage(message, options);
  assert.ok(again.repeated && again.ok);
  assert.equal(again.id, pending.id);
  assert.equal(sends, 1);
  const records = stored().mira.messages;
  assert.equal(records.filter(m => m.id === 'in-82').length, 1);
  assert.equal(records.filter(m => m.id === pending.id && m.ok).length, 1);
  assert.equal((await sendMessage(message, { ...options, answer: 'new-request' })).ok, true);
  assert.equal(sends, 2, 'a later deliberate send of a confirmed message is a new request');
});

test('unreadable history prevents dispatch and a failed confirmation leaves a durable warning', async () => {
  const file = path.join(temp, 'message-boxes.json');
  const original = readFileSync(file);
  const message = { box: 'mira', text: 'Simulated storage interruption' };
  let calls = 0;
  try {
    writeFileSync(file, 'broken history');
    await assert.rejects(sendMessage(message, { config, run: async () => { calls++; } }), /history could not be read/);
    assert.equal(calls, 0);
    assert.equal(readFileSync(file, 'utf8'), 'broken history');
    writeFileSync(file, original);
    const obstacle = file + '.' + process.pid + '.tmp';
    const run = async () => { calls++; mkdirSync(obstacle); };
    try {
      const result = await sendMessage(message, { config, run, answer: 'first' });
      assert.ok(!result.ok && result.uncertain);
      assert.equal(stored().mira.messages.at(-1).uncertain, true);
    } finally {
      rmSync(obstacle, { recursive: true, force: true });
    }
    const repeated = await sendMessage(message, { config, run, answer: 'another' });
    assert.ok(repeated.repeated && repeated.uncertain);
    assert.equal(calls, 1);
  } finally {
    writeFileSync(file, original);
  }
});

test("Chiefmate's own uh-oh: a WAV of two sung notes, the second higher, made here", () => {
  const wav = uhOhWav();
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(24), 22050);
  const samples = (wav.length - 44) / 2;
  assert.ok(samples / 22050 > 0.4 && samples / 22050 < 0.6, String(samples / 22050));
  let peak = 0;
  for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(wav.readInt16LE(i)));
  assert.ok(peak > 20000 && peak <= 0.7 * 32767 + 1, String(peak));
  // A pitch per syllable (the lag of the strongest autocorrelation between 150 and 500 Hz), the first's middle and the second's.
  const at = i => wav.readInt16LE(44 + i * 2);
  const pitch = (from, to) => {
    let best = 0;
    let lag = 0;
    for (let l = Math.floor(22050 / 500); l <= Math.ceil(22050 / 150); l++) {
      let sum = 0;
      for (let i = from; i < to; i++) sum += at(i) * at(i + l);
      if (sum > best) [best, lag] = [sum, l];
    }
    return 22050 / lag;
  };
  assert.ok(pitch(800, 2800) < pitch(5500, 9500), 'uh, then a higher oh');
  assert.equal(readFileSync(uhOhFile()).length, wav.length, 'written once in data/sounds');
});
