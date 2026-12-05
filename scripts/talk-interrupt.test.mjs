// Tests of Interrupt in the conversation with a step's agent (src/talk.mjs, interruptTalk): the turn stops now, not at
// the next safe point; the step survives in the same process and session, the live conversation stays open and the
// agent waits for the owner, its clock stopped; the next message tells it it was interrupted; the route is the owner's
// only. A stand-in Claude Code plays the agent. Everything is made up, in its own data folder: CHIEFMATE_DATA when given
// (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-interrupt-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, no GitHub
const temp = process.env.CHIEFMATE_DATA;
const scratch = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-interrupt-fake-'));

const { live, liveTurn } = await import('../src/runs.mjs');
const talk = await import('../src/talk.mjs');
const { runClaude } = await import('../src/claude.mjs');
const { saveRun } = await import('../src/store.mjs');
const { ownerOnly } = await import('../src/server.mjs');

const config = { owner: 'Mira', language: 'en', projects: { garden: { name: 'Garden' } } };
const at = new Date().toISOString();
const newRun = id => ({ id, title: 'Plant the beds', project: 'garden', status: 'running', created: at, steps: [{ agent: 'writer', status: 'running', tool: 'claude' }], talk: [], requests: [] });
const stepOf = run => ({ run: run.id, memory: run, project: 'garden', title: run.title, agent: 'writer', step: 1, talking: true, heldUntil: 0, actions: [], since: at });
const within = (promise, ms = 8000) => Promise.race([promise, new Promise(resolve => setTimeout(() => resolve('timed out'), ms).unref())]);

after(() => {
  for (const id of [...live.keys()]) live.delete(id);
  rmSync(scratch, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

test('Interrupt stops the turn and the step waits for the owner, then tells the agent once', async () => {
  const run = newRun('interrupt-wait');
  saveRun(run);
  const l = stepOf(run);
  live.set(run.id, l);
  let halted = 0;
  let canceled = 0;
  l.process = { halt: () => ++halted > 0, interrupt: () => false, deliver: () => false, cancel: () => canceled++ };
  const r = talk.interruptTalk(run.id, { config });
  assert.deepEqual(r, { interrupted: true, state: 'stopping' });
  assert.equal(halted, 1);
  assert.equal(canceled, 0);
  // the step is not stopped: no cancel, no pause, the live conversation open, the interrupt recorded in its talk
  assert.ok(!l.cancelRequest && !l.pauseRequest);
  assert.equal(run.status, 'running');
  assert.equal(run.steps[0].status, 'running');
  assert.ok(talk.talkOn(run, 1));
  assert.equal(talk.talkState(run, l), 'stopping');
  assert.ok(run.talk.some(m => m.kind === 'talk-interrupt' && m.told === false));
  // the turn's end (its result, not an error of the agent): it waits for the owner, clock stopped
  const waiting = liveTurn(run, 1, l, { error: false }, { config, save: () => {} });
  assert.equal(typeof waiting?.then, 'function');
  assert.ok(l.waiting && !l.halting);
  assert.equal(talk.talkState(run, l), 'waiting');
  assert.ok(run.speech.at(-1).text.includes('interrupted'));
  // interrupting again while it waits: nothing to stop
  assert.deepEqual(talk.interruptTalk(run.id, { config }), { interrupted: false, state: 'waiting' });
  // the owner's next message goes at once, with the note
  talk.talkTo(run.id, 'Leave the roses alone');
  const next = await within(waiting);
  assert.equal(typeof next, 'string');
  assert.ok(next.includes('Leave the roses alone'));
  assert.ok(next.includes('Mira interrupted your previous turn'));
  assert.ok(next.includes('Check it before you carry on'));
  assert.ok(run.talk.filter(m => m.kind === 'talk-interrupt').every(m => m.told === true));
  // said once: the turn after does not repeat it
  talk.talkTo(run.id, 'And water them');
  const later = liveTurn(run, 1, l, {}, { config, save: () => {} });
  assert.ok(later.includes('And water them') && !later.includes('interrupted your previous turn'));
  // the step's report and the manager's view record it
  assert.ok(talk.talkSection(run, 1, id => id, config).includes('Mira interrupted writer'));
  assert.ok(talk.talkSituation([run], 'Mira').includes('Mira interrupted writer'));
  live.delete(run.id);
});

test('Ended by quiet after an Interrupt, the agent goes back to its part told it was interrupted', async () => {
  const run = newRun('interrupt-idle');
  saveRun(run);
  const l = stepOf(run);
  live.set(run.id, l);
  l.process = { halt: () => true, interrupt: () => false, deliver: () => false, cancel: () => {} };
  talk.interruptTalk(run.id, { config });
  const waiting = liveTurn(run, 1, l, {}, { config, save: () => {} });
  talk.endTalk(run.id, 'idle', { config });
  const back = await within(waiting);
  assert.ok(back.includes('interrupted your previous turn') && back.includes('Go back to your part now'));
  live.delete(run.id);
});

test('Interrupt is refused with no turn to stop, on Codex or Grok, and is the owner\'s only', () => {
  assert.throws(() => talk.interruptTalk('nobody-here', { config }), /nothing to interrupt/);
  const run = newRun('interrupt-codex');
  run.steps[0].tool = 'codex';
  saveRun(run);
  const l = stepOf(run);
  live.set(run.id, l);
  let halted = 0;
  l.process = { halt: () => ++halted > 0, interrupt: () => false, deliver: () => false, cancel: () => {} };
  assert.throws(() => talk.interruptTalk(run.id, { config }), /Codex or Grok/);
  assert.equal(halted, 0);
  // a process with no turn going on (between turns): refused, nothing recorded
  run.steps[0].tool = 'claude';
  l.process = { halt: () => false, interrupt: () => false };
  assert.throws(() => talk.interruptTalk(run.id, { config }), /nothing to interrupt/);
  assert.ok(!run.talk.some(m => m.kind === 'talk-interrupt'));
  live.delete(run.id);
  // the owner's key only: not keyless for the manager, and no command line for it
  assert.equal(ownerOnly('/api/run/talk-live', { action: 'interrupt', run: run.id, by: 'manager' }), true);
  assert.ok(!readFileSync(new URL('../src/cli.mjs', import.meta.url), 'utf8').includes('talk-live'));
});

test('halt() ends the turn now, with an action under way, and keeps the same process for the next turn', async () => {
  const fake = path.join(scratch, 'fake-claude.mjs');
  const pids = path.join(scratch, 'pids.txt');
  writeFileSync(fake, `import { appendFileSync } from 'node:fs';
const say = e => process.stdout.write(JSON.stringify(e) + '\\n');
appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');
let raw = '';
let turn = 0;
let work = null;
let told = false;
const onLine = line => {
  const e = JSON.parse(line);
  if (e.type === 'control_request' && e.request.subtype === 'interrupt') {
    clearTimeout(work);
    say({ type: 'result', subtype: 'error_during_execution', is_error: true, session_id: 'garden', num_turns: 1 });
    return;
  }
  const text = e.message.content.map(b => b.text).join('');
  turn++;
  if (turn === 1) {
    say({ type: 'system', subtype: 'init', session_id: 'garden', model: 'm' });
    // a long command under way, its result never comes before the interrupt
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build' } }] } });
    work = setTimeout(() => say({ type: 'result', subtype: 'success', result: 'too late', session_id: 'garden', num_turns: 1 }), 60000);
  } else {
    if (text.includes('interrupted your previous turn')) told = true;
    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Checked.' }] } });
    say({ type: 'result', subtype: 'success', result: told ? 'told' : 'not told', session_id: 'garden', num_turns: 1 });
  }
};
process.stdin.on('data', d => {
  raw += d;
  for (let i = raw.indexOf('\\n'); i >= 0; i = raw.indexOf('\\n')) {
    const line = raw.slice(0, i);
    raw = raw.slice(i + 1);
    if (line.trim()) onLine(line);
  }
});
process.stdin.on('end', () => process.exit(0));
`);
  const was = process.env.CHIEFMATE_CLAUDE;
  process.env.CHIEFMATE_CLAUDE = fake;
  try {
    const run = newRun('interrupt-real');
    saveRun(run);
    const l = stepOf(run);
    live.set(run.id, l);
    let actionAt = null;
    let check = null;
    const proc = runClaude({
      dir: scratch, prompt: 'Work', model: 'm', session: { id: 'garden' }, log: path.join(scratch, 'fake.jsonl'), spend: false,
      isHeld: () => !!l.waiting,
      nextTurn: ended => liveTurn(run, 1, l, ended, { config, save: () => {} }),
      onEvent: e => {
        if (e.type === 'action' && !actionAt) {
          actionAt = Date.now();
          setTimeout(() => {
            talk.interruptTalk(run.id, { config });
            // once it waits, the owner writes
            check = setInterval(() => {
              if (!l.waiting) return;
              clearInterval(check);
              talk.talkTo(run.id, 'Keep going, but skip the build');
              talk.endTalk(run.id, 'owner', { config });
            }, 50);
          }, 100);
        }
      },
    });
    l.process = { cancel: proc.cancel, interrupt: proc.interrupt, deliver: proc.deliver, halt: proc.halt };
    const result = await within(proc.promise, 20000);
    clearInterval(check);
    if (result === 'timed out') proc.cancel();
    live.delete(run.id);
    assert.notEqual(result, 'timed out');
    assert.equal(readFileSync(pids, 'utf8').trim().split('\n').length, 1, 'another process was started');
    assert.ok(Date.now() - actionAt < 15000, 'it waited for the action under way');
    assert.equal(result.text, 'told');
    assert.ok(result.ok && !result.canceled);
  } finally {
    if (was === undefined) delete process.env.CHIEFMATE_CLAUDE;
    else process.env.CHIEFMATE_CLAUDE = was;
  }
});
