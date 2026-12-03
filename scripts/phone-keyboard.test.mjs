// The on-screen keyboard never covers the field nor Send in the manager's conversation, a live session and an agent's
// panel: walked on simulated phones with the phone check (scripts/phone-keyboard/), the keyboard cutting the visible area,
// in each state of the blocks, zoomed and with the keyboard not recognized. Headless Edge or Chrome needed (skipped
// without one); about 9 minutes.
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
  const args = [path.join(HERE, 'phone-keyboard', 'run.mjs'), '--screens', 'keyboard-states', '--phones', Object.keys(PHONES).join(','), '--prefix', 'test', '--out', OUT, ...from];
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
    const result = results.find(r => r.model === model);
    await t.test(phone, async t => {
      assert.ok(result && !result.error, result?.error ?? 'the phone was not walked');
      for (const [name, state] of Object.entries(result.states)) {
        await t.test(name, () => {
          assert.equal(state.error, undefined);
          assert.equal(state.value, 'Pode adiantar a revisão?', 'the text typed is not in the field');
          for (const [when, seen] of Object.entries({ 'while typing': state.typing, 'opened again': state.again })) {
            assert.ok(seen.keyboard, `${when}: the keyboard did not open`);
            for (const what of ['field', 'send']) {
              assert.ok(seen[what].whole, `${when}: the ${what} is out of sight (${seen[what].top} to ${seen[what].bottom}, ${seen.visible} visible)`);
              assert.deepEqual(seen[what].over, [], `${when}: the ${what} is covered`);
            }
          }
          assert.deepEqual(state.moved, [], 'the keyboard closed, not all is back in its place');
        });
      }
      await t.test('a pinch with no keyboard moves nothing', () => {
        assert.deepEqual(Object.keys(result.pinch).filter(k => !result.pinch[k]), []);
      });
    });
  }
  rmSync(OUT, { recursive: true, force: true });
});
