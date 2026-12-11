// Tests of the manager's address in a live session's standing instructions: a long session that forgot it (only its
// first message carried it) tried Claude Code's own ListAgents/SendMessage, which see only that session, and concluded
// the manager did not exist. Now every turn of a session in the app (the first and the later ones, Claude Code and
// Codex), every session in a window (the free terminal included) and the agent in charge's conversation carry how to
// reach the manager in the instructions added to the tool's own, and refuse ListAgents and SendMessage. Stand-ins for
// Claude Code and Codex write down what each turn got. Everything is made up, in its own data folder: CHIEFMATE_DATA
// when given (run twice on the same one, they pass again), else a temporary one.
// The same instructions carry the rule to check where a pull request or a branch stands before stating it, and every
// kind of live session reads pull requests on GitHub without asking the owner, while GitHub's writes still ask (the
// last tests here).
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
  // A message with "DENY<command>" gets that command refused, as Claude Code reports a refusal.
  "  const denied = /DENY<([^>]*)>/.exec(raw)?.[1];",
  "  const permission_denials = denied ? [{ tool_name: 'Bash', tool_use_id: 'u-' + Date.now(), tool_input: { command: denied } }] : [];",
  "  setTimeout(() => say({ type: 'result', subtype: 'success', result: 'done', session_id: id, num_turns: 1, permission_denials }), 100);",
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

// ---------- GitHub: reads without asking, writes as before ----------

const { bashDecision, ruleCovers } = await import('../src/ghrules.mjs');
/** What Claude Code is given in a turn's arguments: the rules and the permission mode ("default" when none). */
function rulesOf(args) {
  const settings = args.includes('--settings') ? JSON.parse(args[args.indexOf('--settings') + 1]) : {};
  const mode = args.includes('--permission-mode') ? args[args.indexOf('--permission-mode') + 1] : 'default';
  return { allow: [...listOf(args, '--allowedTools'), ...(settings.permissions?.allow ?? [])], ask: settings.permissions?.ask ?? [], deny: listOf(args, '--disallowedTools'), mode };
}
const READS = ['gh pr view 263', 'gh pr list', 'gh api repos/o/r/pulls/1', 'gh pr checks 263', 'gh pr diff 263', 'gh pr status', 'gh pr view 263 --json state,mergedAt,closedAt',
  "gh api 'repos/o/r/pulls?state=open' --jq '.[].number'"];
const WRITES = ['gh pr merge 263', 'gh pr comment 263 --body "Looks good"', 'git push', 'git push origin main', 'gh repo create acme-site --public', 'gh pr close 261', 'gh pr review 262 --approve',
  'gh pr create --fill', 'gh pr -R o/r merge 1', 'cd x && gh pr merge 1', 'git remote set-url origin x', 'gh repo delete o/r --yes'];
const API_WRITES = ['gh api -X POST repos/o/r/issues/1/comments -f body=x', 'gh api repos/o/r/pulls/1/merge -X PUT', 'gh api --method=PATCH repos/o/r/pulls/1 -F state=closed',
  'gh api graphql -f query=x', 'gh api repos/o/r/issues --input body.json', 'gh api repos/o/r/pulls/1 "-XPOST"',
  // gh takes short options grouped.
  'gh api -iX PUT repos/o/r/pulls/1/merge', 'gh api repos/o/r/issues/1/comments -if body=x', 'gh api -iFbody=x repos/o/r/issues/1/comments'];
// The rules of the sessions in the app before reading became free: gh api was never among them.
const BEFORE = ['Bash(git push:*)', 'Bash(gh pr:*)', 'Bash(gh repo:*)', 'Bash(git remote:*)'];
const RULE = '## Where work stands: check before you state it';

test('every kind of live session reads pull requests on GitHub without asking; writes on GitHub still ask, or stay refused', async () => {
  const config = { owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme', about: 'A made-up shop.' } } };
  // In the app, a session and a "Work now" one: Claude Code refuses what isn't allowed (dontAsk), and a refusal becomes the owner's permission request.
  const kinds = {};
  for (const [kind, fields] of [['app', {}], ['work now', { work: { pauseAfter: [] }, member: 'dev', memberName: 'Dev' }]]) {
    const s = session(fields);
    sessions.sayToSession(s.id, 'Is PR 263 still waiting for review?');
    await idle(s.id);
    const [turn] = turnsOf(s.id);
    assert.ok(turn, `the ${kind} turn did not run`);
    kinds[kind] = { rules: rulesOf(turn.args), system: turn.system, asks: 'refused' };
  }
  assert.equal(kinds.app.rules.mode, 'dontAsk');
  // A window and the free terminal: the owner approves the rest in Claude Code's own prompts.
  for (const [kind, record] of [['window', { tool: 'claude', cwd: work }], ['terminal', { tool: 'claude', cwd: work, terminal: {} }]]) {
    kinds[kind] = { rules: rulesOf(sessions.sessionArgs(record, config, 'Hello', {}, { system: 'window.system.md' })), system: sessions.managerSystem(config, { id: 's-window', project: 'acme' }), asks: 'asks' };
  }
  assert.equal(kinds.terminal.rules.mode, 'default');
  for (const [kind, { rules, system, asks }] of Object.entries(kinds)) {
    for (const c of READS) assert.equal(bashDecision(c, rules), 'runs', `${kind}: "${c}" does not run by itself`);
    for (const c of WRITES) assert.equal(bashDecision(c, rules), asks, `${kind}: "${c}" no longer asks the owner`);
    assert.ok(system.includes(RULE) && system.includes('gh pr view <n>') && system.includes('git log origin/main') && system.includes('Summaries of earlier sessions'), `${kind}: the rule to check before stating is missing: ${system}`);
  }
  // gh api with an option that writes: asked in the windows (allowed only for reading there); in the app, as before
  // this change (Bash is open there and no rule ever covered gh api: see the report of run 1722).
  for (const c of API_WRITES) {
    for (const kind of ['window', 'terminal']) assert.equal(bashDecision(c, kinds[kind].rules), 'asks', `${kind}: "${c}" runs without asking`);
    for (const kind of ['app', 'work now']) assert.equal(bashDecision(c, kinds[kind].rules), bashDecision(c, { ...kinds[kind].rules, deny: [...BEFORE, 'ListAgents'] }), `${kind}: "${c}" changed`);
  }
  // The agent in charge has no shell at all, as before: it checks with WebFetch, and its instructions say so.
  const record = { id: 's-acme-charge-gh', tool: 'claude', project: 'acme', cwd: work, charge: true, turns: 0 };
  const charge = chargeTurn(config, record);
  const rules = rulesOf(claudeArgs({ model: 'm', tools: charge.tools, disallowed: sessions.sessionAccess(record, charge).disallowed, systemFile: 'c.md', session: { id: randomUUID() } }));
  for (const c of [...READS, ...WRITES, ...API_WRITES]) assert.equal(bashDecision(c, rules), 'refused', `the agent in charge may run "${c}"`);
  assert.ok(rules.deny.includes('Bash') && charge.tools.includes('WebFetch'));
  assert.ok(charge.system.includes(RULE) && charge.system.includes('https://api.github.com/repos/<owner>/<repo>/pulls/<n>') && !charge.system.includes('gh pr view <n>'), `the agent in charge's rule to check is wrong: ${charge.system}`);
});

test('a refused write on GitHub becomes a request for its own action, and allowing it frees only that action', async () => {
  const s = session();
  sessions.sayToSession(s.id, 'Merge it DENY<cd x && gh pr merge 12>');
  await idle(s.id);
  const ask = sessions.readSession(s.id).requests.find(r => r.kind === 'permission' && r.status === 'open');
  assert.equal(ask?.rule, 'Bash(gh pr merge:*)');
  assert.ok(ask.explain.summary.startsWith('Merge pull request #12 into the code of') && ask.explain.risk === 'high', JSON.stringify(ask.explain));
  sessions.answerPermission(s.id, ask.id, true);
  await idle(s.id);
  const { deny } = rulesOf(turnsOf(s.id).at(-1).args);
  assert.ok(!deny.includes('Bash(gh pr merge:*)') && deny.includes('Bash(gh pr comment:*)') && deny.includes('Bash(git push:*)'), `allowing the merge freed too much or too little: ${deny}`);
  // An option before the action is asked too, and explained with its repository.
  const other = session();
  sessions.sayToSession(other.id, 'DENY<gh pr -R o/r merge 7>');
  await idle(other.id);
  const flagged = sessions.readSession(other.id).requests.find(r => r.kind === 'permission');
  assert.equal(flagged?.rule, 'Bash(gh pr -*)');
  assert.equal(flagged.explain.summary, 'Merge pull request #7 into the code of o/r');
  // A command with two actions asked first: one yes frees both, so the same command runs again whole.
  const both = session();
  sessions.sayToSession(both.id, 'DENY<git fetch -q origin && git push -u origin topic && gh pr create --fill>');
  await idle(both.id);
  const twice = sessions.readSession(both.id).requests.find(r => r.kind === 'permission' && r.status === 'open');
  assert.deepEqual(twice?.rules, ['Bash(git push:*)', 'Bash(gh pr create:*)'], JSON.stringify(twice));
  sessions.answerPermission(both.id, twice.id, true);
  await idle(both.id);
  assert.ok(twice.rules.every(r => sessions.readSession(both.id).allowed.includes(r)), `${sessions.readSession(both.id).allowed}`);
  // A permission given before the rules went by action ("Bash(gh pr:*)") still covers every action of gh pr.
  const { disallowed } = sessions.sessionAccess({ id: 's-old', tool: 'claude', allowed: ['Bash(gh pr:*)'] });
  assert.ok(!disallowed.some(r => r.startsWith('Bash(gh pr ')) && disallowed.includes('Bash(gh repo create:*)') && disallowed.includes('Bash(git push:*)'), `${disallowed}`);
});

test("Claude Code's rules as Chiefmate reads them: words, quotes and patterns", () => {
  assert.ok(ruleCovers('Bash(gh pr merge:*)', 'gh pr merge') && ruleCovers('Bash(gh pr merge:*)', 'gh pr merge 1') && !ruleCovers('Bash(gh pr merge:*)', 'gh pr mergeall'));
  assert.ok(ruleCovers('Bash(gh api* -X*)', 'gh api x "-X" POST') && ruleCovers('Bash(gh api* -X*)', 'gh api -XPOST x') && !ruleCovers('Bash(gh api* -X*)', 'gh api repos/o/my-Xy'));
  assert.ok(ruleCovers('Bash', 'anything') && !ruleCovers('Read', 'gh pr view 1'));
});

test("a send in a live session: the app's card is the owner's yes, asked once for the whole send; a permission already given asks in the conversation", () => {
  const config = { owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme', about: 'A made-up shop.' } } };
  const fresh = sessions.appInstructions(config, { id: 's-acme', project: 'acme', tool: 'claude' }, { servers: {} });
  assert.match(fresh, /on a card that shows the command: that card is Lia's yes/);
  assert.match(fresh, /don't ask for it in the conversation first/);
  assert.match(fresh, /every part of one send in a single command/);
  assert.match(fresh, /without asking Lia to tell you/);
  assert.ok(!fresh.includes('already allowed'), 'with nothing allowed yet, nothing is said of it');
  const given = sessions.appInstructions(config, { id: 's-acme', project: 'acme', tool: 'claude', allowed: ['Bash(git push:*)', 'Bash(gh pr edit:*)'] }, { servers: {} });
  assert.match(given, /In this session Lia already allowed "git push", "gh pr edit": those run with no card, so before one of them sends something Lia has not seen in this conversation, show it and wait for their yes here\./);
});
