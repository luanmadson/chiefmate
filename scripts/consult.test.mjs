// Tests of consulting a member of the crew (src/consult.mjs): what the consulted turn may read (the step's working copy
// inside Chiefmate's own clone, the library documents its texts cite), what it reads in the question (the documents
// cited, another project's file as text) and when its conversation is resumed (only while the member's instructions are
// the ones it began with). Everything is made up, in folders of its own.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.CHIEFMATE_DATA = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-consult-data-'));
process.env.CHIEFMATE_TEST = '1';
const data = process.env.CHIEFMATE_DATA;
after(() => rmSync(data, { recursive: true, force: true, maxRetries: 5 }));
const { rulePath } = await import('../src/access.mjs');
const { cancelConsults, consultMark, consultNow, consultOptions, consultRoute, consultSystem, holdReason, ownerMention, questionText, resolveMember, startConsult } = await import('../src/consult.mjs');
const { WORKSPACES } = await import('../src/util.mjs');

const root = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-consult-'));
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }));

const write = (file, text = 'x') => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};
/** Whether a rule of the list denies reading a path (a folder's "/**" or the file itself). */
const blocks = (rules, p) => {
  const target = rulePath(p).toLowerCase();
  return rules.some(r => {
    const m = /^Read\((.+)\)$/.exec(r);
    if (!m) return false;
    const rule = m[1].toLowerCase();
    return rule.endsWith('/**') ? target === rule.slice(0, -3) || target.startsWith(rule.slice(0, -2)) : target === rule;
  });
};

const configOf = (extra = 'Check the numbers.') => ({
  owner: 'Lia', language: 'en', default_model: 'claude-opus-5-5',
  crew: { generalist: { extra_instructions: extra } },
  projects: { acme: { name: 'Acme', notes: 'Prices in BRL.' }, chiefmate: { name: 'Chiefmate' }, shop: { name: 'Shop' } },
});

test("a step's consultation reads its working copy, even inside the clone of a project of Chiefmate", () => {
  const config = configOf();
  const target = resolveMember(config, 'acme', 'generalist').member;
  // As on the owner's computer: the project "chiefmate" has Chiefmate's own folder as its clone, and the crew's copies
  // live in its workspaces/ (defect: the consulted member was refused its caller's folder and the project's documents).
  const chiefmate = path.dirname(WORKSPACES);
  const shop = path.join(root, 'shop-clone');
  write(path.join(shop, 'README.md'));
  const cloneOf = p => (p === config.projects.chiefmate ? chiefmate : p === config.projects.shop ? shop : null);
  const cwd = path.join(WORKSPACES, 'acme');
  const o = consultOptions(config, 'acme', target, { kind: 'step', cwd }, { cloneOf });
  assert.equal(o.dir, cwd);
  assert.ok(!blocks(o.disallowed, cwd) && !blocks(o.disallowed, path.join(cwd, 'docs', 'juridico', 'opinion.md')), "the caller's own folder is refused");
  assert.ok(blocks(o.disallowed, path.join(chiefmate, 'src', 'consult.mjs')), "Chiefmate's own code is not refused");
  assert.ok(blocks(o.disallowed, path.join(chiefmate, 'package.json')), "Chiefmate's own files are not refused");
  assert.ok(blocks(o.disallowed, path.join(shop, 'README.md')), "another project's clone is not refused");
  assert.ok(blocks(o.disallowed, path.join(data, 'runs', 'r.json')), "Chiefmate's records are not refused");
});

test('a consultation reads the library documents its question or its caller\'s task cites', () => {
  // a library of its own name, so that a run in the installation's folder never meets a real one
  const lib = `lib-test-${process.pid}`;
  const config = { ...configOf(), library: { [lib]: { name: 'Lib', repository: 'https://example.org/lib.git' } } };
  const target = resolveMember(config, 'acme', 'generalist').member;
  const doc = path.join(WORKSPACES, '.library', lib, 'JURIDICO', 'pareceres', 'opinion-1.md');
  write(doc, 'The opinion.');
  after(() => rmSync(path.join(WORKSPACES, '.library', lib), { recursive: true, force: true }));
  const o = consultOptions(config, 'acme', target, { kind: 'step', cwd: path.join(WORKSPACES, 'acme') }, { texts: ['Follow JURIDICO/pareceres/opinion-1.md, section 2.'], cloneOf: () => null });
  assert.deepEqual(o.cited.map(c => [c.name, c.status]), [[`${lib}/JURIDICO/pareceres/opinion-1.md`, 'ok']]);
  assert.ok(o.addDirs.includes(path.dirname(doc)), 'its folder is not given');
  assert.ok(!blocks(o.disallowed, doc), 'the cited document is refused');
  // with no text citing it, the library stays closed
  const none = consultOptions(config, 'acme', target, { kind: 'step', cwd: path.join(WORKSPACES, 'acme') }, { cloneOf: () => null });
  assert.ok(blocks(none.disallowed, doc));

  // the question tells where to read it, and carries another project's file as text
  const text = questionText(config, { label: 'Ana' }, 'Is it allowed?', 'agent', {
    cited: o.cited,
    attached: [{ project: 'shop', name: 'shop/privacy.md', status: 'attached', ref: 'origin/main', commit: 'abc1234', text: 'Shop privacy.', cut: false }],
  });
  assert.match(text, /^\[Ana asks you, [^\]]+\]\n\nIs it allowed\?\n\n## Documents cited here\n- `lib-test-\d+\/JURIDICO\/pareceres\/opinion-1\.md`: read it at `[^`]+opinion-1\.md` \(a copy of the library\)\./);
  assert.match(text, /## Files of other projects this task cites[\s\S]*### `shop\/privacy\.md` \(Shop, origin\/main at abc1234\)\n~~~\nShop privacy\.\n~~~$/);
  assert.equal(questionText(config, { label: 'Ana' }, 'Plain?', 'agent').split('\n').length, 3);
});

test("a conversation is resumed only while the member's instructions are the ones it began with", () => {
  const caller = { kind: 'session', cwd: path.join(root, 'session') };
  const before = configOf('Check the numbers.');
  const target = resolveMember(before, 'acme', 'generalist').member;
  const mark = consultMark(before, 'acme', target, caller);
  const resumed = (config, conversation) => consultOptions(config, 'acme', resolveMember(config, 'acme', 'generalist').member, caller, { conversation, account: { id: 'max' }, cloneOf: () => null }).session;
  const conversation = { toolSession: 'conv-1', turns: 2, account: 'max', mark };
  assert.deepEqual(resumed(before, conversation), { id: 'conv-1', resume: true });
  // its memory changes with the work: the conversation goes on
  write(path.join(data, 'agents', 'generalist', 'memory', 'acme.md'), 'A lesson learned today.');
  assert.ok(consultSystem(before, 'acme', target, caller).includes('A lesson learned today.'));
  assert.equal(consultMark(before, 'acme', target, caller), mark);
  assert.deepEqual(resumed(before, conversation), { id: 'conv-1', resume: true });
  // new instructions, or the project's notes: a new conversation, which gets them
  const after_ = configOf('Check the numbers, and the law.');
  assert.notEqual(consultMark(after_, 'acme', resolveMember(after_, 'acme', 'generalist').member, caller), mark);
  const fresh = resumed(after_, conversation);
  assert.ok(!fresh.resume && fresh.id !== 'conv-1');
  const notes = configOf();
  notes.projects.acme.notes = 'Prices in USD.';
  assert.equal(resumed(notes, conversation).resume, false);
  // one kept before the mark existed: its instructions are unknown, so a new one
  assert.equal(resumed(before, { toolSession: 'conv-1', turns: 2, account: 'max' }).resume, false);
});

const codexConfig = () => ({
  ...configOf(), ui: { assistant_view: true },
  accounts: [
    { id: 'team', config_dir: path.join(root, 'team') },
    { id: 'cx', kind: 'codex', config_dir: path.join(root, 'codex'), model: 'gpt-example', effort: 'high' },
  ],
  agents: { advice: { base: 'generalist', role_label: 'Legal review', name: 'Old name', projects: ['acme'], instructions: 'Check the terms.' } },
});

test('consultations follow the current tool unless a project explicitly pins one', () => {
  const config = codexConfig();
  const route = tool => consultRoute(config, 'acme', { tool, account: tool === 'claude' ? 'team' : null });
  assert.equal(route('codex').account.id, 'cx');
  assert.equal(route('claude').account.id, 'team');
  config.projects.acme.consult_tool = 'claude';
  assert.equal(route('codex').account.id, 'team');
  config.projects.acme.consult_tool = 'codex';
  assert.equal(route('claude').account.id, 'cx');
  config.projects.acme.consult_tool = 'other';
  assert.throws(() => route('codex'), /Claude or Codex/);
});

test('a missing, disabled, standby or exhausted Codex account never selects Claude', () => {
  const config = codexConfig();
  const route = consultRoute(config, 'acme', { tool: 'codex' });
  const caller = { ...route, kind: 'session', limitsConfig: config };
  const free = { pausing: () => false, usageOf: () => ({}), out: () => null };
  assert.equal(holdReason(caller, free), null);
  assert.match(holdReason({ ...caller, account: null }, free), /active Codex/);
  assert.match(holdReason({ ...caller, account: { codex: { standby: true } } }, free), /active Codex/);
  assert.match(holdReason({ ...caller, blocking: () => true }, { ...free, limits: () => ({}) }), /pause set in Usage/);
  assert.match(holdReason(caller, { ...free, out: () => ({ why: 'limit', until: new Date().toISOString() }) }), /usage limit/);
  config.tools = { codex: { enabled: false } };
  assert.match(holdReason(caller, free), /active Codex/);
  config.accounts.pop();
  assert.equal(consultRoute(config, 'acme', { tool: 'codex' }).account, null);
});

test('Codex consultations keep the caller, instructions, memory and account isolated across turns', async t => {
  const config = codexConfig();
  const home = config.accounts[1].config_dir;
  const cwd = path.join(root, 'project');
  const fake = path.join(root, 'fake.mjs');
  const marker = path.join(root, 'claude-called');
  const trace = path.join(root, 'calls.jsonl');
  const set = (k, v) => {
    const before = process.env[k];
    process.env[k] = v;
    t.after(() => { if (before === undefined) delete process.env[k]; else process.env[k] = before; });
  };
  set('CHIEFMATE_CODEX', fake);
  set('CHIEFMATE_CLAUDE', path.join(root, 'forbidden.mjs'));
  set('CODEX_HOME', home);
  set('CHIEFMATE_REVIEW_TURN', 'private-test-grant');
  write(path.join(root, 'forbidden.mjs'), "import fs from 'node:fs';fs.writeFileSync(" + JSON.stringify(marker) + ",'unexpected');process.exit(1)");
  write(path.join(home, 'placeholder'));
  write(path.join(cwd, 'rule.txt'));
  write(fake, [
    "import fs from 'node:fs'; import { randomUUID } from 'node:crypto';",
    "const a = process.argv.slice(2), home = process.env.CODEX_HOME;",
    "if (a[0] === 'login') process.exit(fs.existsSync(home + '/offline') ? 1 : 0);",
    "let prompt = ''; for await (const chunk of process.stdin) prompt += chunk;",
    "if (process.env.CHIEFMATE_REVIEW_TURN) process.exit(2);",
    "const resume = a.includes('resume'), id = resume ? a.at(-2) : randomUUID();",
    "const event = e => console.log(JSON.stringify(e));",
    "fs.appendFileSync(" + JSON.stringify(trace) + ", JSON.stringify({ a, home, id, resume, prompt, consult: process.env.CHIEFMATE_CONSULT, cwd: process.cwd() }) + '\\n');",
    "if (resume && prompt.includes('MISSING')) {event({type:'turn.failed',error:{message:'thread not found'}});process.exit(1)}",
    "if (prompt.includes('BAD')) {event({type:'turn.failed',error:{message:'synthetic private failure'}});process.exit(1)}",
    "event({ type:'thread.started', thread_id:id });",
    "event({ type:'item.completed', item:{ type:'agent_message', text:'Test answer' } });",
    "event({ type:'turn.completed', usage:{input_tokens:23,output_tokens:7} });",
  ].join('\n'));
  const session = 'consult-demo';
  const from = { session };
  const pathFor = id => path.join(data, 'sessions', id + '.json');
  const open = id => write(pathFor(id), JSON.stringify({ id, project: 'acme', cwd, mode: 'app', member: 'generalist', memberName: 'Old name', tool: 'codex', status: 'open' }));
  open(session);
  open('different');
  const ask = (question, origin = from) => consultNow({ from: origin, member: 'advice', question, config });
  const calls = () => readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const kept = () => JSON.parse(readFileSync(pathFor(session), 'utf8'));
  const target = resolveMember(config, 'acme', 'Legal review').member;
  write(path.join(data, 'agents', target.key, 'memory', 'acme.md'), 'A private project lesson.');
  assert.equal(await ownerMention(session, '@Old name test', { config }), null);
  const direct = await ownerMention(session, '@Legal review check the terms', { config });
  const repeat = await startConsult({ from, member: 'advice', question: 'check the terms', config });
  assert.equal(repeat.attached, true);
  const answer = await repeat.promise;
  assert.equal(answer.consult, direct.consult.consult);
  assert.deepEqual([answer.by, answer.status, answer.tool, answer.account, answer.answer], ['owner', 'done', 'codex', 'cx', 'Test answer']);
  assert.equal(kept().consultNews[0].answer, 'Test answer');
  const [first] = calls();
  assert.equal(first.home, home);
  assert.notEqual(first.cwd, cwd);
  assert.equal(first.consult, '1');
  assert.match(first.prompt, /Check the terms\./);
  assert.match(first.prompt, /A private project lesson\./);
  assert.doesNotMatch(first.prompt, /Old name/);
  assert.match(first.prompt, /You speak to the owner as Chiefmate/);
  assert.ok(first.a.includes('--no-subagents'));
  assert.ok(first.a.includes('features.shell_tool=false'));
  assert.ok(first.a.includes('sandbox_mode="read-only"'));
  assert.ok(first.a.includes('web_search="live"'));
  assert.ok(first.a.includes('gpt-example'));
  assert.ok(first.a.includes('model_reasoning_effort="high"'));
  assert.equal(first.a.filter(a => a.startsWith('mcp_servers.')).length, 1);
  assert.match(first.a.find(a => a.startsWith('mcp_servers.')), /consultfiles\.mjs/);
  assert.equal((await ask('Follow up')).status, 'done');
  assert.equal(calls()[1].id, first.id);
  assert.ok(calls()[1].resume);
  assert.equal(kept().consults[target.key].turns, 2);
  assert.equal((await ask('Other conversation', { session: 'different' })).status, 'done');
  assert.notEqual(calls()[2].id, first.id);
  config.projects.acme.notes = 'New terms.';
  assert.equal((await ask('New instructions')).status, 'done');
  assert.equal(calls()[3].resume, false);
  assert.match(calls()[3].prompt, /New terms\./);
  assert.equal((await ask('MISSING')).status, 'done');
  assert.deepEqual(calls().slice(-2).map(c => c.resume), [true, false]);
  const failed = await ask('BAD');
  assert.equal(failed.status, 'failed');
  assert.doesNotMatch(failed.error, /private failure/);
  assert.equal(calls().length, 7);
  write(path.join(home, 'offline'));
  assert.match((await ask('Signed out')).error, /sign-in and settings/);
  assert.equal(calls().length, 7);
  const job = await startConsult({ from, member: 'advice', question: 'Stop', config });
  assert.equal(cancelConsults(from), true);
  assert.equal((await job.promise).status, 'failed');
  assert.ok(!existsSync(marker));
  assert.equal(kept().consulting, null);
  assert.deepEqual(readdirSync(path.join(data, 'consults')).filter(f => f.endsWith('.json')), []);
  const { readSpend } = await import('../src/consumption.mjs');
  const ledger = readSpend({ dir: path.join(data, 'manager', 'consumption') }).filter(c => c.purpose === 'consult');
  assert.equal(ledger.length, 7);
  assert.ok(ledger.every(c => c.tool === 'codex' && c.account === 'cx' && c.agent === target.key));
});
