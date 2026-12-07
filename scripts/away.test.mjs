// Tests of away mode with energy saving (src/news.mjs, src/energy.mjs): turning energy saving on turns away mode on, the
// owner turning it off or using the app again brings them back, and the manager's switch: on only on the owner's words,
// off freely. The settings
// are made-up objects saved nowhere; the rest goes to its own data folder: CHIEFMATE_DATA when given (run twice on the
// same one, they pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, beforeEach, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-away-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const { awayByManager, awayInfo, awayLine, backOnUse, BACK_ON_USE_AFTER_MS, setAway } = await import('../src/news.mjs');
const { changeEnergy, changeByManager, energyLine } = await import('../src/energy.mjs');
const { keepUndo, modeBefore, undoMode } = await import('../src/modeundo.mjs');
const { ownerOnly } = await import('../src/server.mjs');
const { readState, saveState } = await import('../src/store.mjs');

after(() => {
  if (own) rmSync(temp, { recursive: true, force: true });
});

const noSave = () => {};
let config;
const energy = (enabled, by = 'app') => changeEnergy({ enabled }, { config, save: noSave, by });
/** The away mode's start moved back, as if it had been on for a while. */
const agedBy = ms => {
  const state = readState();
  saveState({ ...state, away: { ...state.away, since: new Date(Date.parse(state.away.since) - ms).toISOString() } });
};
const later = () => Date.now() + BACK_ON_USE_AFTER_MS + 1000;

beforeEach(() => {
  config = { owner: 'Ana', energy: { enabled: false } };
  const { away, ...rest } = readState();
  saveState(rest);
});

test('turning energy saving on turns away mode on, and the manager sees its line', () => {
  energy(true);
  const away = awayInfo();
  assert.equal(away.by, 'energy');
  assert.equal(away.held, 0);
  const line = awayLine('Ana');
  assert.match(line, /^Away mode: Ana has been away since .* It came on with energy saving: it ends when Ana uses the app again or turns energy saving off\./);
  assert.match(line, /\(0 events so far\)/);
  assert.match(line, /node src\/cli\.mjs away off/);
  assert.match(energyLine(config), /Turning it on turned on away mode too/);
  // the same again changes nothing
  const since = away.since;
  energy(true);
  assert.equal(awayInfo().since, since);
});

test("turning energy saving off brings the owner back; the manager's off leaves them away", () => {
  energy(true);
  energy(false);
  assert.equal(awayInfo(), null);
  assert.equal(readState().away, undefined);
  // the manager turns it off freely, but the owner is still out
  energy(true);
  changeByManager({ enabled: false }, { config, save: noSave });
  assert.equal(config.energy.enabled, false);
  assert.equal(awayInfo()?.by, 'energy');
  // and the owner using the app again ends it
  agedBy(BACK_ON_USE_AFTER_MS + 1000);
  assert.equal(backOnUse(config).back, true);
  assert.equal(awayInfo(), null);
});

test("the button's own away mode: energy saving on keeps it as it is, and the owner turning it off brings them back", () => {
  setAway(true, config);
  const since = awayInfo().since;
  energy(true);
  assert.deepEqual(awayInfo(), { since, held: 0 });
  // using the app never ends the button's own away mode
  assert.equal(backOnUse(config, later()).back, false);
  assert.ok(awayInfo());
  energy(false, 'cli');
  assert.equal(awayInfo(), null);
});

test('using the app again brings the owner back, not in the first minute, and the Undo makes them away again', () => {
  energy(true);
  // the same sitting as the click that turned it on
  assert.deepEqual(backOnUse(config), { away: awayInfo(), back: false });
  assert.equal(awayInfo().by, 'energy');
  const since = awayInfo().since;
  const before = modeBefore('away');
  const r = backOnUse(config, later());
  assert.deepEqual(r, { away: null, back: true });
  assert.equal(config.energy.enabled, true); // energy saving stays on
  // a touch by mistake: Undo, away again since the same time, still energy saving's
  undoMode(keepUndo('away', before));
  assert.deepEqual(awayInfo(), { since, held: 0, by: 'energy' });
  // with nothing away, nothing happens
  setAway(false, config);
  assert.deepEqual(backOnUse(config, later()), { away: null, back: false });
});

test("the manager's switch: on only on the owner's words while it answers them, off freely", () => {
  // in away mode the manager's restart of the computer skips the owner's card: on needs the owner's own words
  const at = new Date().toISOString();
  const conversation = [{ who: 'you', text: 'Vou dormir, liga o modo ausente', at }, { who: 'manager', text: 'Ligo o modo ausente?', at }];
  const old = [{ who: 'you', text: 'liga o modo ausente', at: new Date(Date.now() - 25 * 3_600_000).toISOString() }];
  assert.throws(() => awayByManager(true, config, { ownerSaid: 'liga o modo ausente', conversation }), /Only the manager, while it answers the owner/);
  assert.throws(() => awayByManager(true, config, { conversation, answering: true }), /Give the owner's own words with --owner-said/);
  assert.throws(() => awayByManager(true, config, { ownerSaid: 'Ligo o modo ausente', conversation: conversation.slice(1), answering: true }), /not in the owner's messages/);
  assert.throws(() => awayByManager(true, config, { ownerSaid: 'liga o modo ausente', conversation: old, answering: true }), /not in the owner's messages/);
  assert.equal(awayInfo(), null);
  const away = awayByManager(true, config, { ownerSaid: '"vou dormir, liga o modo ausente."', conversation, answering: true });
  assert.equal(away.by, 'manager');
  assert.equal(readState().away.said, '"vou dormir, liga o modo ausente."');
  assert.match(awayLine('Ana'), /You turned it on, on Ana's words: it ends when Ana clicks the app's button or tells you they are back\./);
  // it waits for the owner like the button's: using the app doesn't end it
  agedBy(10 * BACK_ON_USE_AFTER_MS);
  assert.equal(backOnUse(config, later()).back, false);
  assert.equal(awayInfo().by, 'manager');
  // the key is not what guards it (its words are), for on and off
  assert.equal(ownerOnly('/api/away', { on: true, by: 'manager' }), false);
  assert.equal(ownerOnly('/api/away', { on: true, by: 'manager', ownerSaid: 'vou dormir' }), false);
  // off goes without the owner's key, whoever turned it on
  assert.equal(ownerOnly('/api/away', { on: false, by: 'manager' }), false);
  assert.equal(awayByManager(false, config), null);
  energy(true);
  assert.equal(awayByManager(false, config), null);
  assert.equal(config.energy.enabled, true); // energy saving stays on
  // the app's "use" and the owner's own switch need the key
  assert.equal(ownerOnly('/api/away', { on: false, use: true }), true);
  assert.equal(ownerOnly('/api/away', { on: true }), true);
});
