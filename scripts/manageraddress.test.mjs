// Tests of the manager's address in a live session's standing instructions: a long session that forgot it (only its
// first message carried it) tried Claude Code's own ListAgents/SendMessage, which see only that session, and concluded
// the manager did not exist. Now every turn of a session in the app (the first and the later ones, Claude Code and
// Codex), every session in a window (the free terminal included) and the agent in charge's conversation carry how to
// reach the manager in the instructions added to the tool's own, and refuse ListAgents and SendMessage. Stand-ins for
// Claude Code and Codex write down what each turn got. Everything is made up, in its own data folder: CHIEFMATE_DATA
// when given (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-address-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, no GitHub
const temp = process.env.CHIEFMATE_DATA;
const work = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-address-work-'));
const calls = path.join(work, 'calls.jsonl');
// Claude Code: its arguments and the instructions file it was given, read as the turn starts.
const fakeClaude = path.join(work, 'fake-claude.mjs');
writeFileSync(fakeClaude, [
  "import { appendFileSync, readFileSync } from 'node:fs';",
  'const args = process.argv.slice(2);',
  "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
  "const file = args.includes('--append-system-prompt-file') ? args[args.indexOf('--append-system-prompt-file') + 1] : null;",
  "const system = file ? readFileSync(file, 'utf8') : null;",
  "let raw = '';",
  'let done = false;',
  'const go = () => {',
  '  if (done) return;',
  '  done = true;',
  `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ tool: 'claude', session: process.env.CHIEFMATE_SESSION, args, system, prompt: raw }) + '\\n');`,
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
  "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Read it.' }] } });",
  "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'done', session_id: id, num_turns: 1 }), 100);",
  '};',
  "process.stdin.on('data', d => { raw += d; if (args.includes('--input-format') && raw.includes('\\n')) go(); });",
  "process.stdin.on('end', go);",
].join('\n'));
// Codex: its arguments, then a turn that only answers.
const fakeCodex = path.join(work, 'fake-codex.mjs');
writeFileSync(fakeCodex, [
  "import { appendFileSync } from 'node:fs';",
  'const args = process.argv.slice(2);',
  "let raw = '';",
  "process.stdin.on('data', d => { raw += d; });",
  "process.stdin.on('end', () => {",
  `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ tool: 'codex', session: process.env.CHIEFMATE_SESSION, args, prompt: raw }) + '\\n');`,
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  say({ type: 'thread.started', thread_id: 'thread-acme' });",
  "  say({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'Read it.' } });",
  "  say({ type: 'turn.completed', usage: {} });",
  '});',
].join('\n'));
process.env.CHIEFMATE_CLAUDE = fakeClaude;
process.env.CHIEFMATE_CODEX = fakeCodex;

const sessions = await import('../src/sessions.mjs');
const { chargeTurn } = await import('../src/charge.mjs');
const { claudeArgs } = await import('../src/claude.mjs');

after(() => {
  rmSync(work, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

let count = Number(String(Date.now()).slice(-8));
const folder = path.join(temp, 'sessions');
mkdirSync(folder, { recursive: true });
/** A live session's record in the app, as Chiefmate keeps it (made up). */
function session(fields = {}) {
  const s = { id: `2026-12-04-2049-project-acme-work-${++count}`, name: `Acme ${count}`, tool: 'claude', mode: 'app', status: 'open', project: 'acme', cwd: work, started: new Date().toISOString(), toolSession: randomUUID(), turns: 0, model: 'm', ...fields };
  writeFileSync(path.join(folder, `${s.id}.json`), JSON.stringify(s));
  return s;
}
const turnsOf = sid => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.session === sid) : []);
async function idle(sid) {
  for (let i = 0; i < 150 && (sessions.turnOf(sid) || (sessions.readSession(sid)?.queue ?? []).length); i++) await new Promise(r => setTimeout(r, 100));
}
/** The values given to an option that takes a list (--disallowedTools): up to the next option. */
const listOf = (args, option) => {
  const from = args.indexOf(option) + 1;
  if (!from) return [];
  const end = args.findIndex((a, i) => i >= from && a.startsWith('--'));
  return args.slice(from, end < 0 ? undefined : end);
};
const plainly = "Claude Code's ListAgents/SendMessage do not reach the manager: use chat say";

test("every turn of a session in the app carries the manager's address in its instructions and refuses ListAgents and SendMessage", async () => {
  const s = session();
  sessions.sayToSession(s.id, 'Hello');
  await idle(s.id);
  sessions.sayToSession(s.id, 'And one more thing, sixty turns later');
  await idle(s.id);
  const [first, later] = turnsOf(s.id);
  assert.ok(later, 'the second turn did not run');
  assert.ok(later.args.includes('--resume') && !later.args.includes('--session-id'), 'the later turn did not resume the conversation');
  for (const turn of [first, later]) {
    assert.ok(turn.system, 'a turn went without instructions added');
    assert.ok(turn.system.includes(`chat say --from ${s.id} "<message>"`), `a turn's instructions lack the manager's address: ${turn.system}`);
    assert.ok(turn.system.includes(plainly), "a turn's instructions don't say plainly that ListAgents/SendMessage don't reach the manager");
    assert.ok(turn.system.includes(`defect report --from ${s.id}`), "a turn's instructions lack the rule to report Chiefmate's defects");
    const refused = listOf(turn.args, '--disallowedTools');
    assert.ok(refused.includes('ListAgents') && refused.includes('SendMessage'), `a turn may use ListAgents or SendMessage: ${refused}`);
  }
  // The first turn (no first message: it goes with the owner's) says the manager's line once, pointing to the rest.
  assert.equal(first.prompt.split('chat say --from').length - 1, 1, `the manager's line is not said once in the first turn: ${first.prompt}`);
  assert.ok(!first.prompt.includes('defect report'), 'the first turn repeats the whole address its instructions carry');
  assert.ok(!later.prompt.includes('chat say --from'), 'a later turn repeats the address in its message');
});

test("the owner's permission in the app never releases ListAgents or SendMessage", () => {
  const { disallowed } = sessions.sessionAccess({ id: 's-acme', tool: 'claude', allowed: ['Bash(git push:*)', 'ListAgents', 'SendMessage'] });
  assert.ok(disallowed.includes('ListAgents') && disallowed.includes('SendMessage'));
  assert.ok(!disallowed.includes('Bash(git push:*)'), 'a push the owner allowed is still refused');
});

test("the agent in charge's conversation: its instructions say how it reaches the manager, and ListAgents and SendMessage are refused", () => {
  const config = { owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme', about: 'A made-up shop.' } } };
  const record = { id: 's-acme-charge', tool: 'claude', project: 'acme', cwd: work, charge: true, turns: 3 };
  const charge = chargeTurn(config, record);
  assert.ok(charge.system.includes('You reach the manager only with these requests: this holds for the whole conversation.'));
  assert.ok(charge.system.includes("Claude Code's ListAgents/SendMessage do not reach the manager"), 'the agent in charge is not told that ListAgents/SendMessage miss the manager');
  const access = sessions.sessionAccess(record, charge);
  assert.ok(access.disallowed.includes('ListAgents') && access.disallowed.includes('SendMessage'));
  // As runClaude gives them, on every turn of the conversation, the later ones too.
  const args = claudeArgs({ model: 'm', tools: charge.tools, disallowed: access.disallowed, systemFile: 'charge.instructions.md', session: { id: randomUUID(), resume: true } });
  assert.equal(args[args.indexOf('--append-system-prompt-file') + 1], 'charge.instructions.md');
  assert.ok(listOf(args, '--disallowedTools').includes('ListAgents') && listOf(args, '--disallowedTools').includes('SendMessage'));
});

test('a session in a window, the free terminal included: the instructions file and ListAgents and SendMessage refused', () => {
  const config = { owner: 'Lia', projects: {} };
  for (const record of [{ tool: 'claude', cwd: work, terminal: {} }, { tool: 'claude', cwd: work }]) {
    const args = sessions.sessionArgs(record, config, 'Hello', {}, { system: 'window.system.md' });
    assert.equal(args[args.indexOf('--append-system-prompt-file') + 1], 'window.system.md');
    const refused = listOf(args, '--disallowedTools');
    assert.ok(refused.includes('ListAgents') && refused.includes('SendMessage'), `a window may use ListAgents or SendMessage: ${refused}`);
    assert.equal(args.at(-1), 'Hello', 'the first message was read as one more option');
  }
  // What a window's instructions say: the whole address, for its own session.
  const text = sessions.managerSystem(config, { id: 's-window', project: null });
  assert.ok(text.includes('chat say --from s-window "<message>"') && text.includes(plainly));
});

test("Codex: its developer instructions carry the manager's address on every turn, the later ones too", async () => {
  const s = session({ tool: 'codex', toolSession: null });
  sessions.sayToSession(s.id, 'Hello');
  await idle(s.id);
  sessions.sayToSession(s.id, 'And then');
  await idle(s.id);
  const [first, later] = turnsOf(s.id);
  assert.ok(later?.args.includes('resume'), 'the second Codex turn did not resume its thread');
  for (const turn of [first, later]) {
    const option = turn.args.find(a => a.startsWith('developer_instructions='));
    assert.ok(option && turn.args[turn.args.indexOf(option) - 1] === '-c', `a Codex turn went without developer instructions: ${turn.args}`);
    // TOML's basic string, as Codex reads it: the same text as JSON gives.
    const text = JSON.parse(option.slice('developer_instructions='.length));
    assert.ok(text.includes(`chat say --from ${s.id} "<message>"`) && text.includes(plainly), `a Codex turn's instructions lack the manager's address: ${text}`);
  }
  // A Codex window gets the same text.
  const args = sessions.sessionArgs({ tool: 'codex', cwd: work }, { owner: 'Lia' }, 'Hello', {}, { system: 'the address' });
  assert.deepEqual(args, ['-c', 'developer_instructions="the address"', '-C', work, 'Hello']);
});
