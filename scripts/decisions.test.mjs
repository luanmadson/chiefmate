// Tests of a pull request closed on the owner's words (src/decisions.mjs, closeUnreplaced): the pull requests their
// messages name (prRefsIn), in their repository when they give one, in a list, or in their other messages of the answer.
// A stand-in gh: nothing reaches GitHub. Its own data folder, removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-decisions-'));
process.env.CHIEFMATE_DATA ??= path.join(temp, 'data');
const { closeUnreplaced, prRefsIn } = await import('../src/decisions.mjs');

after(() => rmSync(temp, { recursive: true, force: true }));

test('the pull requests a message names: by number, in a list, and in their repository when given', () => {
  const refs = text => prRefsIn(text).map(r => `${r.repo ?? ''}#${r.number}`);
  assert.deepEqual(refs('Pode fechar o PR 61, não vou seguir esse desenho.'), ['#61']);
  assert.deepEqual(refs('Feche os PRs 61 e 62.'), ['#61', '#62']);
  assert.deepEqual(refs('Feche os PRs 61, 62 e 63.'), ['#61', '#62', '#63']);
  assert.deepEqual(refs('Close #61 and #62, please.'), ['#61', '#62']);
  assert.deepEqual(refs('pull request #8 & 9'), ['#8', '#9']);
  // a comma alone ends the list: "62 linhas" is no pull request; nor is "ou", a choice still to make
  assert.deepEqual(refs('O PR 61, 62 linhas mudaram.'), ['#61']);
  assert.deepEqual(refs('O PR 61 ou o 62, tanto faz.'), ['#61']);
  // an address or owner/name#n gives the repository (lowercase), and its list's numbers are in it
  assert.deepEqual(refs('Pode fechar https://github.com/Acme/Shop/pull/7'), ['acme/shop#7']);
  assert.deepEqual(refs('acme/shop#7 e 8'), ['acme/shop#7', 'acme/shop#8']);
  assert.deepEqual(refs('veja /pull/9'), ['#9']);
  assert.deepEqual(refs('Sim, pode fechar.'), []);
});

test("the manager closes on the owner's words only the pull request they name: its repository, a list, their other messages", async () => {
  const config = { projects: { p: { repository: 'https://github.com/o/r' } } };
  const prs = {};
  for (const n of [61, 62, 63, 64]) prs[`https://github.com/o/r/pull/${n}`] = { state: 'OPEN', title: `Draft ${n}`, author: { login: 'me' }, headRefName: `try-${n}` };
  const gh = async (...args) => {
    if (args[0] === 'api') return { code: 0, output: 'me\n' };
    const pr = prs[args[2]];
    if (!pr) return { code: 1, output: 'no pull requests found' };
    if (args[1] === 'close') pr.state = 'CLOSED';
    return { code: 0, output: args[1] === 'view' ? JSON.stringify(pr) : '' };
  };
  const at = new Date().toISOString();
  const close = (number, ownerSaid, ...texts) => closeUnreplaced({ pr: `o/r#${number}`, reason: 'Not needed.', ownerSaid },
    { by: 'manager', answering: true, gh, config, conversation: texts.map(text => ({ who: 'you', text, at })) });
  const state = number => prs[`https://github.com/o/r/pull/${number}`].state;
  // An address of another repository with the same number is not this one.
  await assert.rejects(close(61, 'pode fechar', 'Pode fechar o https://github.com/x/y/pull/61'), /name x\/y#61, not o\/r#61/);
  assert.equal(state(61), 'OPEN');
  // A list names each of its pull requests.
  assert.equal((await close(62, 'pode fechar', 'Pode fechar os PRs 61 e 62.')).number, 62);
  assert.equal(state(62), 'CLOSED');
  // Words from a message that names none: the pull requests their other messages of the answer name count.
  await assert.rejects(close(63, 'pode fechar', 'Feche o PR 64.', 'Sim, pode fechar.'), /name #64, not o\/r#63/);
  assert.equal(state(63), 'OPEN');
  assert.equal((await close(64, 'pode fechar', 'Feche o PR 64.', 'Sim, pode fechar.')).number, 64);
  // None named anywhere: the manager's choice, as before.
  assert.equal((await close(63, 'pode fechar', 'Sim, pode fechar esse rascunho.')).number, 63);
});
