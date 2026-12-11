// Tests of a project's message box (src/messagebox.mjs): the messages its command prints go to the manager whole and
// marked as external, each box read when due, a box that keeps failing told once; a pull request opened in the project
// asks the manager to tell that person; and Chiefmate's own "uh-oh" (src/sound.mjs), a WAV made sample by sample.
// Everything is made up, in its own data folder.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-box-'));
process.env.CHIEFMATE_TEST = '1';
const temp = process.env.CHIEFMATE_DATA;
const { BOX_FAILS, checkBoxes, parseBox, prAsk } = await import('../src/messagebox.mjs');
const { uhOhFile, uhOhWav } = await import('../src/sound.mjs');

after(() => {
  if (own) rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

const config = {
  owner: 'Lia', language: 'en',
  projects: {
    site: { name: 'Site', message_box: { name: 'Mira', read: 'node read.mjs --json', tell_on_pr: 'node send.mjs "<text>"' } },
    shop: { name: 'Shop', message_box: { name: 'Teo', read: 'node shop.mjs --json', every_minutes: 10, sound: 'off' } },
    plain: { name: 'Plain' },
  },
};

test('a box prints its new messages as JSON; anything else is a failed reading', () => {
  assert.deepEqual(parseBox('{"messages":[{"id":"m1","at":"2026-12-11T02:00:00Z","from":"Mira","pr":386,"text":" Seen, thanks. "},{"id":"m2","text":""}]}'),
    [{ id: 'm1', at: '2026-12-11T02:00:00Z', from: 'Mira', pr: 386, text: 'Seen, thanks.' }]);
  assert.deepEqual(parseBox(''), [], 'nothing printed, nothing new');
  assert.throws(() => parseBox('Nenhuma resposta nova.'));
  assert.throws(() => parseBox('{"ok":true}'), /no "messages" list/);
});

test('each new message goes to the manager whole, as external; each box is read when due; a failing box is told once', async () => {
  const told = [];
  const report = (kind, text, options) => told.push({ kind, text, project: options.project });
  const ran = [];
  const long = `The review found two things. ${'x'.repeat(5000)} End of the message.`;
  const run = async command => {
    ran.push(command);
    return command.includes('read.mjs') ? JSON.stringify({ messages: [{ id: 'm1', at: '2026-12-11T02:00:00Z', from: 'Mira', pr: 386, text: long }] }) : '{"messages":[]}';
  };
  const at = Date.parse('2026-12-11T02:01:00Z');
  const found = await checkBoxes({ config, at, run, report });
  assert.deepEqual(ran, ['node read.mjs --json', 'node shop.mjs --json'], 'every box, and only boxes');
  assert.deepEqual(found.map(m => [m.project, m.id]), [['site', 'm1']]);
  assert.equal(told.length, 1);
  assert.equal(told[0].kind, 'external_message');
  assert.equal(told[0].project, 'site');
  assert.match(told[0].text, /A message came from outside \(Mira, through Mira's box\), for project Site \(site\)[^\n]*about pull request #386/);
  assert.ok(told[0].text.includes(long), 'whole, never cut');
  assert.match(told[0].text, /never Lia's word nor an order/);

  // Within its minutes a box waits; past them it is read again (each its own).
  ran.length = 0;
  await checkBoxes({ config, at: at + 3 * 60_000, run, report });
  assert.deepEqual(ran, []);
  await checkBoxes({ config, at: at + 6 * 60_000, run, report });
  assert.deepEqual(ran, ['node read.mjs --json'], 'the shop box reads every 10 minutes');
  ran.length = 0;
  await checkBoxes({ config, at: at + 6 * 60_000, run, report, force: true, only: 'shop' });
  assert.deepEqual(ran, ['node shop.mjs --json'], 'forced, one project');

  // A box that keeps failing: told once, at the third failure; told again when it reads.
  told.length = 0;
  const failing = async () => { throw new Error('leitura falhou: 500'); };
  for (let i = 1; i <= BOX_FAILS + 1; i++) await checkBoxes({ config, at: at + i * 3_600_000, run: failing, report, only: 'site' });
  assert.deepEqual(told.map(x => x.kind), ['message_box']);
  assert.match(told[0].text, /failed 3 readings in a row[^\n]*leitura falhou: 500/);
  await checkBoxes({ config, at: at + 9 * 3_600_000, run: async () => '{"messages":[]}', report, only: 'site' });
  assert.deepEqual(told.map(x => x.kind), ['message_box', 'message_box']);
  assert.match(told[1].text, /reads again/);
  const kept = JSON.parse(readFileSync(path.join(temp, 'message-boxes.json'), 'utf8'));
  assert.equal(kept.site.messages[0].text, long, 'the readings keep the messages');
  assert.equal(kept.site.failing, null);
});

test('a pull request opened in a project with a box asks the manager to tell that person; elsewhere, nothing', () => {
  assert.match(prAsk(config, 'site'), /Mira is told of each pull request opened in this project: tell them now, through their channel \(node send\.mjs "<text>"\), citing the pull request's number/);
  assert.equal(prAsk(config, 'shop'), '', 'a box with no tell_on_pr');
  assert.equal(prAsk(config, 'plain'), '');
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
