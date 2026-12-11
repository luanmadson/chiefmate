// Tests of runClaude once Claude Code gave its final answer but its process lives on for a command the agent left
// running in the background (CH-807): the refusals reach onEvent at once ("denied"), "answered" says the answer is in;
// with stopLingering, interrupt() then stops the process and all it started, and the call ends well with that answer
// and "leftRunning"; a process that ends by itself right after its answer is let end, with no "leftRunning"; without
// stopLingering, interrupt() still has nothing to interrupt. A stand-in Claude Code; everything is made up, in its own
// data folder: CHIEFMATE_DATA when given, else a temporary one.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-claude-'));
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;
const work = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-claude-work-'));
// Its answer, with "git push" refused; "LINGER" in the prompt: a site started, and the process stays alive for it;
// else it ends a moment after its answer.
const fakeClaude = path.join(work, 'fake-claude.mjs');
writeFileSync(fakeClaude, [
  "import { writeFileSync } from 'node:fs';",
  "import { spawn } from 'node:child_process';",
  "let raw = '';",
  "process.stdin.on('data', d => { raw += d; });",
  "process.stdin.on('end', () => {",
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  say({ type: 'system', subtype: 'init', session_id: 's', model: 'm' });",
  "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Ready.' }] } });",
  "  const linger = raw.includes('LINGER');",
  `  if (linger) writeFileSync(${JSON.stringify(path.join(work, 'site.pid'))}, String(spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' }).pid));`,
  "  say({ type: 'result', subtype: 'success', result: 'Ready.', session_id: 's', num_turns: 1, permission_denials: [{ tool_name: 'Bash', tool_use_id: 'd1', tool_input: { command: 'git push' } }] });",
  '  if (linger) setInterval(() => {}, 1000);',
  '  else setTimeout(() => process.exit(0), 300);',
  '});',
].join('\n'));
process.env.CHIEFMATE_CLAUDE = fakeClaude;

const { runClaude } = await import('../src/claude.mjs');

after(() => {
  rmSync(work, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** A call of the stand-in; resolves once it answered, with the call and the events it got. */
function call(prompt, options = {}) {
  const events = [];
  let answered;
  const was = new Promise(resolve => (answered = resolve));
  const proc = runClaude({ dir: work, prompt, model: 'm', spend: false, onEvent: e => { events.push(e); if (e.type === 'answered') answered(); }, ...options });
  return { proc, events, answered: was };
}

test('stopLingering: the refusal is told at once, and interrupt() stops what lives on after the answer, with no error', async () => {
  const { proc, events, answered } = call('LINGER', { stopLingering: true });
  await answered;
  const denied = events.find(e => e.type === 'denied');
  assert.deepEqual(denied?.denials?.map(d => d.tool_use_id), ['d1'], 'the refusal is not told before the process ends');
  const site = Number(readFileSync(path.join(work, 'site.pid'), 'utf8'));
  assert.equal(proc.interrupt(), true, 'interrupt() refuses to stop a process that only lives on for the background');
  const r = await proc.promise;
  assert.equal(r.ok, true, `the stop shows as a failure: ${r.error}`);
  assert.equal(r.leftRunning, true);
  assert.equal(r.interrupted, false);
  assert.equal(r.text, 'Ready.');
  assert.deepEqual(r.denials.map(d => d.tool_use_id), ['d1']);
  assert.equal(alive(site), false, 'what the agent started in the background was left running');
});

test('a process that ends by itself right after its answer is let end: no "leftRunning"', async () => {
  const { proc, answered } = call('Hello', { stopLingering: true });
  await answered;
  assert.equal(proc.interrupt(), true);
  const r = await proc.promise;
  assert.equal(r.ok, true);
  assert.equal(r.leftRunning, undefined, 'a process that ended by itself is said to have been stopped');
});

test('without stopLingering, a call that answered has nothing to interrupt', async () => {
  const { proc, answered } = call('Hello');
  await answered;
  assert.equal(proc.interrupt(), false);
  const r = await proc.promise;
  assert.equal(r.ok, true);
});
