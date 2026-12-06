// The on-screen keyboard never covers the field nor Send (nor a live session's "@" list) in the manager's conversation, a live session, an agent's
// panel, the answers of Needs you and the reason of a change to the instructions: walked on simulated phones with the phone check (scripts/phone-keyboard/), the keyboard cutting the visible area,
// in each state of the blocks, zoomed and with the keyboard not recognized. The conversations keep the reader's place
// as messages arrive (the "follow" screen). Headless Edge or Chrome needed (skipped without one); about 12 minutes.
//   node --test scripts/phone-keyboard.test.mjs
//   CHIEFMATE_APP_FROM=<folder> node --test ...   the same over another version's interface (git archive <commit>)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BROWSERS } from './phone-keyboard/cdp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', '.tmp', 'phone-keyboard', 'test');
const PHONES = { small: 'Android 360x780', android: 'Android 412x915', iphone: 'iPhone 390x844' };

function walk() {
  const from = process.env.CHIEFMATE_APP_FROM ? ['--app-from', process.env.CHIEFMATE_APP_FROM] : [];
  const args = [path.join(HERE, 'phone-keyboard', 'run.mjs'), '--screens', 'keyboard-states,keyboard-needs,needs-use,keyboard-instructions,follow', '--phones', Object.keys(PHONES).join(','), '--prefix', 'test', '--out', OUT, ...from];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let said = '';
    child.stderr.on('data', c => (said += c));
    child.on('close', code => (code === 0 ? resolve(JSON.parse(readFileSync(path.join(OUT, 'test-results.json'), 'utf8'))) : reject(new Error(`The phone check ended with ${code}: ${said}`))));
  });
}

test('the phone keyboard', { skip: BROWSERS.some(existsSync) ? false : 'no Edge or Chrome here', timeout: 1_200_000 }, async t => {
  rmSync(OUT, { recursive: true, force: true });
  const results = await walk();
  for (const [model, phone] of Object.entries(PHONES)) {
    const found = results.filter(r => r.model === model);
    await t.test(phone, async t => {
      for (const r of found) assert.ok(!r.error, r.error);
      assert.equal(found.length, 5, 'the phone was not walked');
      const result = { states: Object.assign({}, ...found.map(r => r.states ?? {})), pinch: found.find(r => r.pinch)?.pinch ?? { walked: false } };
      for (const [name, state] of Object.entries(result.states)) {
        await t.test(name, () => {
          assert.equal(state.error, undefined);
          assert.equal(state.value, state.expected ?? 'Pode adiantar a revisão?', 'the text typed is not in the field');
          for (const [when, seen] of Object.entries({ 'while typing': state.typing, 'opened again': state.again })) {
            assert.ok(seen.keyboard, `${when}: the keyboard did not open`);
            for (const what of ['field', 'send', ...(seen.list ? ['list'] : []), ...(seen.quote ? ['quote'] : [])]) { // a live session's "@" list and a reply's band too
              assert.ok(seen[what].whole, `${when}: the ${what} is out of sight (${seen[what].top} to ${seen[what].bottom}, ${seen.visible} visible)`);
              assert.deepEqual(seen[what].over, [], `${when}: the ${what} is covered`);
            }
          }
          assert.deepEqual(state.moved, [], 'the keyboard closed, not all is back in its place');
        });
      }
      // Needs you in use: the focus kept when a card leaves, a question closed meanwhile said, a call's notification shown.
      await t.test('Needs you keeps your place', () => {
        const use = found.find(r => r.screen === 'needs-use');
        assert.equal(use.leftShown, false, 'Later did not take the card out of the list');
        assert.equal(use.after.tag, 'ARTICLE', 'the focus did not go to the next card');
        assert.notEqual(use.after.card, use.left);
        assert.equal(use.tabbed.card, use.after.card, 'Tab did not go on inside the next card');
        assert.match(use.toast, /closed|encerrada/, 'the question closed meanwhile was not said');
        assert.deepEqual([use.opened.card, use.inView, use.bar], [use.call, true, false], "the call's card was not shown, or the bar repeats it");
      });
      // The manager's conversation and a step's talk (ui/follow.js): followed at the end; scrolled up, the message read
      // stays in its place as others arrive and as the block below grows, "New messages" offered, going back to the end.
      await t.test('the conversations keep your place', () => {
        const f = found.find(r => r.screen === 'follow');
        const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, `${what}: moved from ${b} to ${a}`);
        assert.ok(f.managerAtEnd.end <= 2, "the manager's conversation did not follow its end");
        assert.equal(f.managerArrived.first, f.managerUp.first, "a new message moved the one read in the manager's conversation");
        near(f.managerArrived.top, f.managerUp.top, 'the message read, as others arrived');
        assert.equal(f.managerBelow.first, f.managerArrived.first, 'the block below growing moved the message read');
        near(f.managerBelow.y, f.managerArrived.y, 'the message read on the screen, as the block below grew');
        assert.equal(f.managerArrived.button, 'Mensagens novas');
        assert.deepEqual([f.managerBack.end <= 2, f.managerBack.button], [true, null], 'New messages did not go to the end');
        assert.ok(f.talkAtEnd.end <= 2, "the step's talk did not follow its end");
        assert.equal(f.talkArrived.first, f.talkUp.first, "a new message moved the one read in the step's talk");
        near(f.talkArrived.top, f.talkUp.top, "the step's message read, as others arrived");
        assert.equal(f.talkArrived.button, 'Mensagens novas');
      });
      await t.test('a pinch with no keyboard moves nothing', () => {
        assert.deepEqual(Object.keys(result.pinch).filter(k => !result.pinch[k]), []);
      });
    });
  }
  rmSync(OUT, { recursive: true, force: true });
});
