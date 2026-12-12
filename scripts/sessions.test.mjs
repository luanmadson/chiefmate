// Tests of a live session's turn whose agent left a command running in the background (a local site for the owner to
// look at): Claude Code gives its answer but its process lives on, waiting for that command. The permission it was
// refused reaches the owner as a request at once, not when the process ends; the app shows the agent waiting, not at
// work; the owner's message, or an update, stops what was left running (the whole tree), with no error, and the agent
// hears of it in its next turn (CH-807). A stand-in Claude Code starts a stand-in site and records each turn's input.
// Everything is made up, in its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass
// again), else a temporary one.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-sessions-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, no GitHub
const temp = process.env.CHIEFMATE_DATA;
const work = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-sessions-work-'));
const calls = path.join(work, 'calls.jsonl');
// Claude Code: a message with "LINGER<command>" starts a site in the background, answers with that command refused,
// and stays alive for the site (as Claude Code waits for its background commands); "DENY<command>" answers with that
// command refused, "EDIT<file>" with an edit of that file refused; any other message only answers.
const fakeClaude = path.join(work, 'fake-claude.mjs');
writeFileSync(fakeClaude, [
  "import { appendFileSync, writeFileSync } from 'node:fs';",
  "import { spawn } from 'node:child_process';",
  'const args = process.argv.slice(2);',
  "const id = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : args[args.indexOf('--session-id') + 1];",
  "let raw = '';",
  "process.stdin.on('data', d => { raw += d; });",
  "process.stdin.on('end', () => {",
  `  appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ session: process.env.CHIEFMATE_SESSION, prompt: raw }) + '\\n');`,
  "  const say = e => process.stdout.write(JSON.stringify(e) + '\\n');",
  "  say({ type: 'system', subtype: 'init', session_id: id, model: 'm' });",
  '  const linger = /LINGER<([^>]*)>/.exec(raw);',
  '  if (!linger) {',
  '    const deny = /DENY<([^>]*)>/.exec(raw);',
  '    const edit = /EDIT<([^>]*)>/.exec(raw);',
  "    const denials = deny ? [{ tool_name: 'Bash', tool_use_id: 'deny-' + process.pid, tool_input: { command: deny[1] } }]",
  "      : edit ? [{ tool_name: 'Edit', tool_use_id: 'edit-' + process.pid, tool_input: { file_path: edit[1], old_string: 'a', new_string: 'b' } }] : [];",
  "    say({ type: 'assistant', message: { content: [{ type: 'text', text: 'Done.' }] } });",
  "    say({ type: 'result', subtype: 'success', result: 'Done.', session_id: id, num_turns: 1, permission_denials: denials });",
  '    return;',
  '  }',
  "  const site = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
  `  writeFileSync(${JSON.stringify(path.join(work, 'site-'))} + process.env.CHIEFMATE_SESSION, String(site.pid));`,
  "  say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'bg-1', name: 'Bash', input: { command: 'npm run dev', run_in_background: true } }] } });",
  "  say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'bg-1', content: 'Command running in background' }] } });",
  "  say({ type: 'assistant', message: { content: [{ type: 'text', text: 'The site is up.' }] } });",
  "  say({ type: 'result', subtype: 'success', result: 'The site is up.', session_id: id, num_turns: 1, permission_denials: [{ tool_name: 'Bash', tool_use_id: 'deny-' + process.pid, tool_input: { command: linger[1] } }] });",
  '  setInterval(() => {}, 1000);',
  '});',
].join('\n'));
process.env.CHIEFMATE_CLAUDE = fakeClaude;

const sessions = await import('../src/sessions.mjs');

after(() => {
  rmSync(work, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

let count = Number(String(Date.now()).slice(-8));
const folder = path.join(temp, 'sessions');
mkdirSync(folder, { recursive: true });
/** A live session's record in the app, as Chiefmate keeps it (made up). */
function session(fields = {}) {
  const s = { id: `2026-12-11-2100-project-acme-work-${++count}`, name: `Acme ${count}`, tool: 'claude', mode: 'app', status: 'open', project: 'acme', cwd: work, started: new Date().toISOString(), toolSession: randomUUID(), turns: 0, model: 'm', ...fields };
  writeFileSync(path.join(folder, `${s.id}.json`), JSON.stringify(s));
  return s;
}
const turnsOf = sid => (existsSync(calls) ? readFileSync(calls, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.session === sid) : []);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(check, what, ms = 15_000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (check()) return;
  assert.fail(`timed out waiting for ${what}`);
}
const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sitePid = sid => Number(readFileSync(path.join(work, `site-${sid}`), 'utf8'));
const openAsks = sid => (sessions.readSession(sid)?.requests ?? []).filter(r => r.kind === 'permission' && r.status === 'open');
const notes = sid => sessions.sessionHistory(sid).items.filter(e => e.kind === 'note').map(e => e.text);
const state = sid => sessions.sessionsState({ owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme' } } }).open.find(x => x.id === sid);
/** A session whose turn answered with "gh pr merge" refused while its site goes on in the background. */
async function lingering() {
  const s = session();
  sessions.sayToSession(s.id, 'Start the site and merge. LINGER<git push origin x && gh pr merge 5>');
  await until(() => existsSync(path.join(work, `site-${s.id}`)) && sessions.turnOf(s.id)?.background, 'the answer of the turn');
  return s;
}

test('a turn that answered with a refusal while its site runs on: the card is there at once, and the agent waits, not at work', async () => {
  const s = await lingering();
  await until(() => openAsks(s.id).length, 'the permission request');
  const [ask] = openAsks(s.id);
  assert.equal(ask.rule, 'Bash(git push:*)');
  assert.ok(ask.rules.includes('Bash(gh pr merge:*)'), `the request does not cover the merge: ${JSON.stringify(ask.rules)}`);
  assert.ok(alive(sitePid(s.id)), 'the site was stopped without anyone asking');
  assert.ok(sessions.turnOf(s.id), 'the turn is no longer known while its process lives on');
  assert.equal(state(s.id)?.phase, 'permission', 'the app shows the agent at work while it only waits for the owner');
  assert.equal(sessions.sessionTurnsGoingOn(), false, 'a turn that answered still counts as going on (it would hold an update or a restart)');
  sessions.interruptSession(s.id);
  await until(() => !sessions.turnOf(s.id), 'the end of the turn');
});

test("the owner's message stops what was left running, with no error, and the agent hears of it in its next turn", async () => {
  const s = await lingering();
  const pid = sitePid(s.id);
  sessions.sayToSession(s.id, 'No merge: only the pull request.');
  await until(() => turnsOf(s.id).length === 2 && !sessions.turnOf(s.id), 'the next turn');
  assert.equal(alive(pid), false, 'the site the agent left running was not stopped');
  const next = turnsOf(s.id)[1].prompt;
  assert.ok(next.includes('No merge: only the pull request.'), `the message did not reach the agent: ${next}`);
  assert.ok(next.includes('what you left running in the background was still running (started in that turn: npm run dev)'), `the agent is not told what was stopped: ${next}`);
  assert.ok(!notes(s.id).some(n => /error/i.test(n)), `the stop shows as an error: ${notes(s.id).join(' | ')}`);
  assert.ok(notes(s.id).some(n => n.includes('npm run dev') && n.includes('so that your message reaches it')), `the owner is not told what was stopped: ${notes(s.id).join(' | ')}`);
  const asks = (sessions.readSession(s.id).requests ?? []).filter(r => r.kind === 'permission');
  assert.equal(asks.length, 1, 'the refusal became two requests (one at the answer, one at the end of the process)');
  assert.equal(sessions.readSession(s.id).leftRunning, null, 'the stop is told again in a later turn');
});

test('an update stops what a turn that answered left running: nothing to carry on after the restart', async () => {
  const s = await lingering();
  const pid = sitePid(s.id);
  assert.deepEqual(sessions.pauseSessionTurns('update'), [], 'a turn that answered is counted as paused, to carry on after the restart');
  assert.equal(sessions.sessionTurnsGoingOn(), true, 'the update may restart before the stopped turn ended');
  await until(() => !sessions.turnOf(s.id), 'the end of the turn');
  assert.equal(alive(pid), false, 'the site the agent left running was not stopped for the update');
  const record = sessions.readSession(s.id);
  assert.equal(record.paused ?? null, null, 'a turn that had answered is carried on after the restart');
  assert.equal(record.leftRunning?.why, 'update');
  assert.equal(record.lastTurn?.ok, true);
  assert.equal(turnsOf(s.id).length, 1, 'a turn started with no message');
});

/** Sends a message and waits for the end of the turn it starts. */
async function turn(sid, text) {
  const before = turnsOf(sid).length;
  sessions.sayToSession(sid, text);
  await until(() => turnsOf(sid).length > before && !sessions.turnOf(sid), 'the end of the turn');
}
const asks = sid => (sessions.readSession(sid).requests ?? []).filter(r => r.kind === 'permission');
const refusedNotes = sid => notes(sid).filter(n => n.includes('no permission given in the app releases it'));

test('a card asks for the part of a command not allowed yet, and says it: the merge, not the push allowed before', async () => {
  const s = session({ allowed: ['Bash(git push:*)', 'Bash(gh pr create:*)'] });
  await turn(s.id, 'Publish it. DENY<git push origin x && gh pr create --fill && gh pr merge 5>');
  const [ask] = asks(s.id);
  assert.equal(ask?.rule, 'Bash(gh pr merge:*)', `the card asks for a rule already allowed: ${ask?.rule}`);
  assert.deepEqual(ask.rules, ['Bash(git push:*)', 'Bash(gh pr create:*)', 'Bash(gh pr merge:*)'], 'a yes must let the whole command run again');
  assert.match(ask.explain.summary, /^Merge /, `the card does not say it is about the merge: ${ask.explain.summary}`);
  assert.doesNotMatch(ask.explain.summary, /Send the commits/, 'the card describes the push already allowed');
  assert.match(ask.what, /^Run: git push origin x && gh pr create/, `the request reads as done when it was not: ${ask.what}`);
  assert.equal(asks(s.id).length, 1);
});

test('what no permission in the app would release is a note, once, never a card: an edit in .claude, a command already allowed', async () => {
  const s = session({ allowed: ['Bash(git push:*)'] });
  await turn(s.id, `Note the rule. EDIT<${path.join(work, '.claude', 'skills', 'x', 'SKILL.md')}>`);
  assert.equal(asks(s.id).length, 0, 'an edit Claude Code refuses by itself became a card that Allow cannot release');
  const [said] = refusedNotes(s.id);
  assert.ok(said?.includes(`Edit ${path.join('.claude', 'skills', 'x', 'SKILL.md')}`), `the note does not say what was refused: ${said}`);
  assert.equal(refusedNotes(s.id).length, 1, 'the refusal is told twice (as it came and as the process ended)');
  await turn(s.id, 'Push it. DENY<git push origin x>');
  assert.equal(asks(s.id).length, 0, 'a push already allowed, refused anyway, became a card');
  assert.equal(refusedNotes(s.id).length, 2);
  assert.ok(refusedNotes(s.id)[1].includes('Run: git push origin x'));
  // The agent reads the note with its next turn.
  await turn(s.id, 'Go on.');
  assert.ok(turnsOf(s.id).at(-1).prompt.includes('no permission given in the app releases it'), "the agent is not told that the app can't release it");
});

// ---------- The opening and the standing instructions ----------

test("an opening that asks nothing ends saying so (defect: the agent answered with a question in the owner's words, then took it as the owner's)", () => {
  const config = { owner: 'Lia', language: 'en', projects: { site: { name: 'Site', about: 'A site.', local_clone: work } } };
  const { prompt } = sessions.planSession(config, 'project-site-claude');
  assert.ok(prompt.blocksGiven);
  assert.ok(prompt.text.endsWith(sessions.waitLine(config)), prompt.text);
  assert.match(sessions.waitLine(config), /answer only that you are ready, in one short line, and wait for theirs\. Never write a message in Lia's place, nor guess what they will ask\.$/);
  // A prompt written in the app, or a profile of the settings, keeps its own end.
  assert.equal(sessions.planSession(config, 'project-site-claude', { prompt: 'Review the page.' }).prompt.text, 'Review the page.');
  const told = { ...config, sessions: { review: { project: 'site', tool: 'claude', instructions: 'Review the home page.' } } };
  assert.ok(!sessions.planSession(told, 'review').prompt.text.includes('## Now'));
});

test("a live session's standing instructions say how to give the owner a file of this computer", () => {
  const config = { owner: 'Lia', port: 4747, projects: { book: { name: 'Book', returns: { files: ['Main.docx'] } } } };
  const text = sessions.managerSystem(config, { id: 's-book', project: 'book' });
  assert.ok(text.includes('## Files for Lia\n\nTo give Lia a file of this computer') && text.includes('`Main.docx`'), text);
  assert.ok(!sessions.managerSystem(config, { id: 's-none', project: null }).includes('gives back'));
});
