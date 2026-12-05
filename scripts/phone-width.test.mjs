// Nothing scrolls sideways on a phone: the whole app walked at 360 and 390 px on data made of long paths, links, branches,
// words, tables and code (the phone check's "width" flow, scripts/phone-keyboard/width.mjs), with what is folded closed
// and open. Headless Edge or Chrome needed (skipped without one); about 5 minutes.
//   node --test scripts/phone-width.test.mjs
//   CHIEFMATE_APP_FROM=<folder> node --test ...   the same over another version's interface (git archive <commit>)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { BROWSERS } from './phone-keyboard/cdp.mjs';
import { ALLOWED, SCREENS } from './phone-keyboard/width.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', '.tmp', 'phone-keyboard', 'width-test');
const PHONES = { small: 'Android 360 px wide', iphone: 'iPhone 390 px wide' };

function walk(screens = 'width', prefix = 'width') {
  const from = process.env.CHIEFMATE_APP_FROM ? ['--app-from', process.env.CHIEFMATE_APP_FROM] : [];
  const args = [path.join(HERE, 'phone-keyboard', 'run.mjs'), '--screens', screens, '--phones', Object.keys(PHONES).join(','), '--prefix', prefix, '--out', OUT, ...from];
  const { PHONE_SCREENS, PHONE_SHOTS, ...env } = process.env; // the test always walks every screen
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let said = '';
    child.stderr.on('data', c => (said += c));
    child.on('close', code => (code === 0 ? resolve(JSON.parse(readFileSync(path.join(OUT, `${prefix}-results.json`), 'utf8'))) : reject(new Error(`The phone check ended with ${code}: ${said}`))));
  });
}

test('the blocks that may scroll sideways are few, each with its reason', () => {
  assert.ok(ALLOWED.length <= 5, 'a new block that scrolls sideways: can it wrap or stack instead?');
  for (const [selector, why] of ALLOWED) assert.ok(selector && why, selector);
});

test('nothing scrolls sideways on a phone', { skip: BROWSERS.some(existsSync) ? false : 'no Edge or Chrome here', timeout: 1_200_000 }, async t => {
  rmSync(OUT, { recursive: true, force: true });
  const results = await walk();
  for (const [model, phone] of Object.entries(PHONES)) {
    const result = results.find(r => r.model === model);
    await t.test(phone, async t => {
      assert.ok(result && !result.error, result?.error ?? 'the phone was not walked');
      for (const { name } of SCREENS) {
        await t.test(name, () => {
          const screen = result.screens[name];
          assert.ok(screen, 'the screen was not walked');
          assert.equal(screen.error, undefined);
          assert.ok(screen.reached, 'the screen was not reached: renamed, moved or empty?');
          assert.deepEqual(screen.faults.map(f => `${f.block} ${f.what}${f.by ? `, by ${f.by}` : ''} (${f.state})`), []);
        });
      }
      await t.test('every section, dialog and project tab of the app was walked', () => {
        assert.deepEqual(result.missed, { views: [], dialogs: [], tabs: [] }, 'add it to SCREENS (scripts/phone-keyboard/width.mjs)');
      });
    });
  }
  rmSync(OUT, { recursive: true, force: true });
});

// Needs you in each of its scenes (scripts/phone-keyboard/seed-needs.mjs): a few matters, one of each kind, the states of
// a pull request and a question, about fifteen, long texts, work someone else reviews (its fold open) and none. Nothing
// sideways, no text cut without "…", nothing to tap under 44 px.
const NEEDS = ['few', 'each', 'states', 'many', 'long', 'third', 'empty'].map(name => `needs-${name}`);
test('Needs you, in each of its scenes, fits a phone', { skip: BROWSERS.some(existsSync) ? false : 'no Edge or Chrome here', timeout: 1_200_000 }, async t => {
  rmSync(OUT, { recursive: true, force: true });
  const results = await walk(NEEDS.join(','), 'needs');
  for (const [model, phone] of Object.entries(PHONES)) {
    for (const scene of NEEDS) {
      await t.test(`${phone}, ${scene}`, () => {
        const r = results.find(x => x.model === model && x.screen === scene);
        assert.ok(r && !r.error, r?.error ?? 'not walked');
        assert.deepEqual({ sideways: r.sideways, cut: r.cut, small: r.small }, { sideways: [], cut: [], small: [] });
      });
    }
  }
  rmSync(OUT, { recursive: true, force: true });
});
