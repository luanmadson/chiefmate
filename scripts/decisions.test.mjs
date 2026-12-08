// Tests of a pull request closed on the owner's words (src/decisions.mjs, closeUnreplaced): the words must be in their
// messages of the last day, and which pull request they mean is the manager's reading of them.
// A stand-in gh: nothing reaches GitHub. Its own data folder, removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-decisions-'));
process.env.CHIEFMATE_DATA ??= path.join(temp, 'data');
const { closeUnreplaced } = await import('../src/decisions.mjs');

after(() => rmSync(temp, { recursive: true, force: true }));

test("the manager closes on the owner's words of the last day: never without them, nor on words they never wrote", async () => {
  const config = { projects: { p: { repository: 'https://github.com/o/r' } } };
  const prs = {};
  for (const n of [61, 62]) prs[`https://github.com/o/r/pull/${n}`] = { state: 'OPEN', title: `Draft ${n}`, author: { login: 'me' }, headRefName: `try-${n}` };
  prs['https://github.com/x/y/pull/7'] = { state: 'OPEN', title: 'Upstream fix', author: { login: 'me' }, headRefName: 'fix-7' };
  const gh = async (...args) => {
    if (args[0] === 'api') return { code: 0, output: 'me\n' };
    const pr = prs[args[2]];
    if (!pr) return { code: 1, output: 'no pull requests found' };
    if (args[1] === 'close') pr.state = 'CLOSED';
    return { code: 0, output: args[1] === 'view' ? JSON.stringify(pr) : '' };
  };
  const now = new Date().toISOString();
  const dayAndMore = new Date(Date.now() - 25 * 3_600_000).toISOString();
  const close = (pr, ownerSaid, text, at = now) => closeUnreplaced({ pr, reason: 'Not needed.', ownerSaid },
    { by: 'manager', gh, config, conversation: [{ who: 'you', text, at }] });
  const state = url => prs[url].state;
  await assert.rejects(close('o/r#61', '', 'Pode fechar o PR 61.'), /--owner-said/);
  await assert.rejects(close('o/r#61', 'pode fechar', 'Ainda não sei.'), /not in the owner's messages/);
  await assert.rejects(close('o/r#61', 'pode fechar', 'Pode fechar o PR 61.', dayAndMore), /not in the owner's messages/);
  assert.equal(state('https://github.com/o/r/pull/61'), 'OPEN');
  // Their words found: the pull request is the manager's reading of them, in a repository of no project too.
  assert.equal((await close('o/r#62', 'pode fechar os dois', 'Pode fechar os dois rascunhos.')).number, 62);
  assert.equal(state('https://github.com/o/r/pull/62'), 'CLOSED');
  assert.equal((await close('x/y#7', 'feche o 7', 'Feche o 7 do x/y, já resolveram lá.')).number, 7);
  assert.equal(state('https://github.com/x/y/pull/7'), 'CLOSED');
});
