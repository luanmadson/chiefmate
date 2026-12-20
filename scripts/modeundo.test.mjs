// Tests of the Undo of the owner's switches (src/modeundo.mjs): away mode, the focus, a queued run's hold, the
// autopilot and the session's usage modes each come back exactly as they were; a state changed again since is refused
// and left untouched. The settings are made-up objects saved nowhere (never the installation's file); the rest goes to
// its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-modeundo-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const { keepUndo, modeBefore, undoMode, isModeUndo } = await import('../src/modeundo.mjs');
const { setAway } = await import('../src/news.mjs');
const { changeSteer, steerSnapshot } = await import('../src/steer.mjs');
const { holdRun } = await import('../src/queue.mjs');
const { changeAutopilot, restoreAutopilot } = await import('../src/autopilot.mjs');
const { changeSession, restoreSession, sessionSnapshot } = await import('../src/spending.mjs');
const { findAccount } = await import('../src/accounts.mjs');
const { readRun, readState, saveRun, saveState } = await import('../src/store.mjs');
const appJs = readFileSync(new URL('../ui/app.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');

after(() => {
  if (own) removeTestFolder(temp);
});

let count = Number(String(Date.now()).slice(-8));
const id = name => `${name}${++count}`;
const config = { owner: 'Ana', projects: { shop: { name: 'Shop' }, blog: { name: 'Blog' } } };
const noSave = () => {};

test('away mode: Undo of "away" leaves the owner here, Undo of "I\'m back" brings back the same away', () => {
  const { away, ...rest } = readState();
  saveState(rest);
  const before = modeBefore('away');
  setAway(true, config);
  const undo = keepUndo('away', before);
  assert.ok(isModeUndo(undo));
  assert.equal(undoMode(undo).mode, 'away');
  assert.equal(readState().away, undefined);
  // "I'm back" undone: away again since the very same time
  setAway(true, config);
  const since = readState().away.since;
  const was = modeBefore('away');
  setAway(false, config);
  undoMode(keepUndo('away', was));
  assert.equal(readState().away.since, since);
  setAway(false, config);
});

test('focus: each change comes back exactly, a timed one with its return', () => {
  saveState({ ...readState(), steer: undefined });
  changeSteer({ action: 'project', project: 'blog', to: 'paused', until: new Date(Date.now() + 3600_000).toISOString() }, { config });
  const before = steerSnapshot();
  assert.equal(before.until !== null, true);
  for (const body of [{ action: 'pause-all' }, { action: 'free' }, { action: 'focus', projects: ['shop'] }, { action: 'project', project: 'blog', to: 'active' }]) {
    changeSteer(body, { config });
    undoMode(keepUndo('steer', before));
    assert.deepEqual(steerSnapshot(), before, JSON.stringify(body));
  }
});

test('an Undo is refused when the state changed again since, and changes nothing', () => {
  saveState({ ...readState(), steer: undefined });
  const before = steerSnapshot();
  changeSteer({ action: 'pause-all' }, { config });
  const undo = keepUndo('steer', before);
  changeSteer({ action: 'focus', projects: ['shop'] }, { config });
  const now = steerSnapshot();
  assert.throws(() => undoMode(undo), /changed again/);
  assert.deepEqual(steerSnapshot(), now);
  // nothing changed: no Undo; an unknown one is refused
  assert.equal(keepUndo('steer', steerSnapshot()), null);
  assert.throws(() => undoMode('mode-none'), /no longer be undone/);
});

test('a queued run: the Undo of a release holds it again with its reason, the Undo of a hold releases it', () => {
  const run = id('run-');
  saveRun({ id: run, project: 'shop', title: 'Made-up task', status: 'queued', createdAt: new Date().toISOString() });
  holdRun(run, true, 'owner', 'after the meeting');
  const held = modeBefore('hold', run);
  holdRun(run, false, 'owner');
  undoMode(keepUndo('hold', held, run));
  assert.equal(readRun(run).onHold.reason, 'after the meeting');
  const before = modeBefore('hold', run);
  holdRun(run, false, 'owner');
  const undo = keepUndo('hold', before, run);
  holdRun(run, true, 'owner', 'again');
  assert.throws(() => undoMode(undo), /changed again/);
  // a run that left the queue can't be held again
  holdRun(run, false, 'owner');
  const free = modeBefore('hold', run);
  holdRun(run, true, 'owner', 'x');
  const last = keepUndo('hold', free, run);
  saveRun({ ...readRun(run), status: 'running' });
  assert.throws(() => undoMode(last), /changed again/);
});

test('autopilot: on/off and the week\'s modes come back exactly, a missing setting stays missing', () => {
  for (const start of [{ enabled: false, week_pace: 0.9, quiet_hours: '23:00-07:00' }, undefined]) {
    const c = { ...config, ...(start ? { autopilot: { ...start } } : {}) };
    const before = c.autopilot ? structuredClone(c.autopilot) : null;
    for (const body of [{ enabled: true }, { mode: 'all' }, { mode: 'save' }, { mode: 'normal' }]) {
      changeAutopilot(body, { config: c, save: noSave });
      restoreAutopilot(before, { config: c, save: noSave });
      assert.deepEqual(c.autopilot ?? null, before, JSON.stringify(body));
    }
  }
});

test('session: the usage modes, "Spend all until" and its end come back exactly', () => {
  const resets = new Date(Date.now() + 2 * 3600_000).toISOString();
  const usage = { five_hour: { used: 0.4, resets } };
  for (const start of [{ max_parallel: 2, limits: { pause_at_5h_window: 0.8 } }, {}]) {
    const c = { ...config, ...structuredClone(start) };
    const account = findAccount(c, null);
    const before = sessionSnapshot(c, account);
    for (const body of [{ mode: 'all' }, { mode: 'save' }, { mode: 'normal' }, { parallel: 4 }, { pause: 'off' }, { boost: true }]) {
      changeSession(body, { config: c, account, save: noSave, usage, note: noSave });
      restoreSession(before, { config: c, account, save: noSave, note: noSave });
      assert.deepEqual(sessionSnapshot(c, account), before, JSON.stringify(body));
    }
    // a boost ended by mistake comes back as it was
    changeSession({ boost: true }, { config: c, account, save: noSave, usage, note: noSave });
    const boosted = sessionSnapshot(c, account);
    changeSession({ boost: false }, { config: c, account, save: noSave, usage, note: noSave });
    restoreSession(boosted, { config: c, account, save: noSave, note: noSave });
    assert.deepEqual(sessionSnapshot(c, account), boosted);
    restoreSession(before, { config: c, account, save: noSave, note: noSave });
  }
});

test('the app: every switch shows its Undo, "Spend all" and "Resume past the limit" ask first', () => {
  const band = appJs.match(/doneUndo\(/g)?.length ?? 0;
  assert.ok(band >= 7, `doneUndo calls: ${band}`);
  assert.match(appJs, /mode === 'all' && !\(await confirmSpendAll\('week'/);
  assert.match(appJs, /sessionMode === 'all' && !\(await confirmSpendAll\('session'/);
  assert.match(appJs, /if \(on && !\(await confirmDialog\(target\.textContent\.trim\(\)/);
  assert.match(appJs, /hasAttribute\('data-ignore'\) && !\(await confirmDialog\(t\('Resume past the limit'\)/);
  assert.match(appJs, /mode: t\('Undone: back to how it was before\.'\)/);
  // Interrupt stays one click (the owner's choice: it stops at once)
  assert.doesNotMatch(appJs, /confirmDialog\([^)]*Interrupt/);
});
