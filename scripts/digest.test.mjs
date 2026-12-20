// Tests of the quick model's short calls (src/digest.mjs): where they run, outside any git repository, so the model is
// given no repository's commits; and the summaries of the live sessions and the free terminal they write, which take
// their facts only from the session (defect: a project's session summary named Chiefmate's latest commit as its own);
// and the verdict read from a pull request's text, whole (defect #179: a long one lost its recommendation).
// Everything is made up, in a data folder of its own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

process.env.CHIEFMATE_DATA = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-digest-'));
process.env.CODEX_HOME = path.join(process.env.CHIEFMATE_DATA, 'codex');
process.env.CHIEFMATE_TEST = '1';
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;
after(() => {
  removeTestFolder(temp);
});
const { briefTick } = await import('../src/deliveries.mjs');
const { readSpend } = await import('../src/consumption.mjs');
const { needsBrief } = await import('../src/runs.mjs');
const { askQuick, generateBrief, generateDeliveryBrief, generateOutcome, quickFolder, quickTool, verdictIn } = await import('../src/digest.mjs');
const { readWorkNotes, summarize } = await import('../src/worknow.mjs');
const { terminalSummary } = await import('../src/terminal.mjs');
const { ensureDir, ROOT } = await import('../src/util.mjs');

const inside = (child, parent) => {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return !rel.startsWith('..') && !path.isAbsolute(rel);
};

test("the quick model's calls run outside any git repository, never in Chiefmate's own folder", () => {
  const dir = ensureDir(quickFolder());
  assert.ok(!inside(dir, ROOT), `the quick model runs inside Chiefmate's folder: ${dir}`);
  assert.equal(quickFolder('/tmp/x'), path.join('/tmp/x', 'chiefmate-quick'));
  // git finds no repository there, so Claude Code gives the model no git status nor commits.
  assert.throws(() => execFileSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { stdio: 'pipe', windowsHide: true }), 'the quick model\'s folder is inside a git repository');
});

test("a session's summary takes its facts (commits, pull requests) only from the session", async () => {
  const config = { owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme' } } };
  const asked = [];
  const ask = async prompt => {
    asked.push(prompt);
    return 'Done: the agenda page.\nOpen: none';
  };
  const items = [{ kind: 'owner', text: 'Fix the agenda.' }, { kind: 'say', text: 'Fixed, commit 98e5da5.' }];
  const summary = await summarize(config, { id: 's-acme', project: 'acme', tool: 'claude' }, items, ask);
  assert.deepEqual(summary, { done: 'the agenda page.', open: '' });
  await terminalSummary(config, { id: 't-acme', project: 'acme' }, { items, commits: [], files: [] }, ask);
  assert.equal(asked.length, 2);
  for (const prompt of asked) {
    assert.ok(prompt.includes("Take every fact (commits, pull requests, branches, files) only from the session below: name none it doesn't name."), prompt);
    assert.ok(prompt.indexOf('Take every fact') < prompt.indexOf('Fixed, commit 98e5da5.'), 'the rule does not come before the session');
  }
});

test("a pull request's verdict is read whole, with its lines, and ends at Chiefmate's own footer", () => {
  const checked = Array.from({ length: 20 }, (_, i) => `- **Point ${i + 1}:** the server takes only the listed kinds, and a made-up name is refused.`);
  const text = [
    '### What was done', '- The links.', '', "## Manager's verdict", '', '**What I checked**', ...checked, '', '**Risks**', '- Low.', '',
    '**Recommendation:** approve.', '', 'Corrections: none', 'Retouches: none', '', '---', '', '### Done by Chiefmate', '', '| Step | Status |', '|---|---|',
    '| Daniel | Done |', '', 'Run `r-1`.',
  ].join('\n');
  const verdict = verdictIn(text);
  assert.equal(verdict.by, 'manager');
  assert.ok(text.indexOf('**Recommendation:**') > 1200, 'the test verdict is not longer than the old cut');
  assert.ok(verdict.text.includes('**Recommendation:** approve.\n\nCorrections: none\nRetouches: none'), verdict.text);
  assert.ok(verdict.text.startsWith('**What I checked**\n- **Point 1:**'), 'its lines are kept');
  assert.ok(!/Done by Chiefmate|Daniel|r-1|---/.test(verdict.text), `the footer is not part of the verdict: ${verdict.text}`);
  // In Portuguese, and with a heading of a lower level in it.
  const pt = verdictIn(['## Parecer do gerente', '### Riscos', '- Nenhum.', '', '**Recomendação:** aprovar.', '', '---', '', '### Feito pelo Chiefmate', '| Daniel |'].join('\n'));
  assert.equal(pt.text, '### Riscos\n- Nenhum.\n\n**Recomendação:** aprovar.');
});

const configOf = () => ({
  owner: 'Demo', language: 'en', default_account: 'team', manager_account: 'cx',
  accounts: [
    { id: 'team', config_dir: path.join(temp, 'team') },
    { id: 'cx', kind: 'codex', config_dir: path.join(temp, 'codex'), model: 'gpt-example', effort: 'high' },
  ],
  projects: { first: { name: 'First', account: 'cx' }, second: { name: 'Second', account: 'team' } },
});

test('short calls follow the source tool, with project and installation overrides and a global off switch', () => {
  const config = configOf();
  const first = { project: 'first' };
  const other = { project: 'second' };
  assert.equal(quickTool(config, first), 'codex');
  assert.equal(quickTool(config, other), 'claude');
  assert.equal(quickTool(config, { run: { ...other, tool: 'codex' } }), 'codex');
  assert.equal(quickTool(config, { run: { ...first, kind: 'mission', steps: [{ toolAsked: 'claude' }] } }), 'claude');
  assert.equal(quickTool(config, { run: { ...other, tool: 'codex', steps: [{ tool: 'claude', status: 'done' }] } }), 'claude');
  assert.equal(quickTool(config, { ...other, tool: 'codex' }), 'codex');
  config.quick_tool = 'codex';
  assert.equal(quickTool(config, other), 'codex');
  config.projects.first.quick_tool = 'claude';
  assert.equal(quickTool(config, first), 'claude');
  assert.equal(quickTool(config, { ...first, run: other }), null);
  assert.equal(quickTool({ ...config, quick_tool: 'unknown' }, other), null);
  for (const quick_model of [false, '']) assert.equal(quickTool({ ...config, quick_model }, other), null);
  assert.equal(needsBrief({ title: 'Old', summary: 'Already saved.' }), false);
  assert.equal(needsBrief({ title: 'Old', instruction: 'Describe this' }), true);
  assert.equal(needsBrief({ briefBy: { title: 'given', summary: 'model' } }), false);
});

// Both programs are local stand-ins. Neither test path can open a real account.
function programs(t) {
  const dir = mkdtempSync(path.join(temp, 'tools-'));
  const file = name => path.join(dir, name);
  const set = (key, value) => {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
  };
  set('CHIEFMATE_CODEX', file('fake.mjs'));
  set('CHIEFMATE_CLAUDE', file('claude.mjs'));
  set('CHIEFMATE_REVIEW_TURN', 'private-grant');
  set('MISSION_READER_HEADERS', 'private-grant');
  set('TRACE_FILE', file('calls.jsonl'));
  writeFileSync(file('fake.mjs'), [
    "import fs from 'node:fs'; import { randomUUID } from 'node:crypto';",
    "const args = process.argv.slice(2), trace = process.env.TRACE_FILE;",
    "if (args[0] === 'login') process.exit(fs.existsSync(trace + '.offline') ? 1 : 0);",
    "let prompt = ''; for await (const chunk of process.stdin) prompt += chunk;",
    "const sent = v => console.log(JSON.stringify(v));",
    "const call = { args, prompt, cwd: process.cwd(), home: process.env.CODEX_HOME, grant: !!(process.env.CHIEFMATE_REVIEW_TURN || process.env.MISSION_READER_HEADERS) };",
    "fs.appendFileSync(trace, JSON.stringify(call) + '\\n');",
    "if (fs.existsSync(trace + '.busy')) process.exit(3);",
    "fs.writeFileSync(trace + '.busy', '');",
    "await new Promise(r => setTimeout(r, 20));",
    "fs.unlinkSync(trace + '.busy');",
    "sent({ type: 'thread.started', thread_id: randomUUID() });",
    "if (prompt.includes('FAIL_CALL')) { sent({type:'turn.failed',error:{message:'failed'}}); process.exit(1); }",
    "if (prompt.includes('ACTION')) sent({type:'item.started', item:{ type:'web_search',query:'test' }});",
    "const needs = { yes: false, what: '' };",
    "const outcome = {done: ['Recorded.'], change: 'Visible.', needs};",
    "const text = prompt.includes('BAD_REPLY') ? 'Cannot summarize' : prompt.includes('PARTIAL') ? JSON.stringify({what:'Partial',result:'Missing decision'})",
    "  : prompt.includes('a title and a summary') ? JSON.stringify({title:'First title',summary:'First summary.'})",
    "  : prompt.includes('finished a run') ? JSON.stringify({owner:outcome,pr:{...outcome,title:'Title in English'}})",
    "  : prompt.includes('a brief of it') ? JSON.stringify({what:'Report.',result:'Approved.',needs})",
    "  : prompt.includes('Decided:') ? 'Done: Terminal work.\\nDecided: Keep.\\nOpen: none' : 'Done: Session work.\\nOpen: Review.';",
    "sent({type:'item.completed',item:{type:'agent_message',text}});",
    "sent({type:'turn.completed',usage:{input_tokens:100,output_tokens:15}});",
  ].join('\n'));
  writeFileSync(file('claude.mjs'), [
    "import fs from 'node:fs'; const args=process.argv.slice(2);",
    "for await (const chunk of process.stdin) {}",
    "fs.appendFileSync(process.env.TRACE_FILE, JSON.stringify({claude:true, args, home:process.env.CLAUDE_CONFIG_DIR})+'\\n');",
    "console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:'Done: Claude text.\\nOpen: none',num_turns:1}));",
  ].join('\n'));
  return {
    calls: () => existsSync(file('calls.jsonl')) ? readFileSync(file('calls.jsonl'), 'utf8').trim().split('\n').map(s => JSON.parse(s)) : [],
    offline: () => writeFileSync(file('calls.jsonl.offline'), ''),
  };
}

test('five kinds of Codex summaries have separate threads and folders, no tools and one attributed call each', async t => {
  const config = configOf();
  const fake = programs(t);
  const run = { id: 'run-1', project: 'first', title: 'FIRST_REPORT', status: 'done', steps: [{ tool: 'codex', status: 'done', report: 'FIRST_RESULT' }] };
  const session = { id: 's1', project: 'second', tool: 'codex' };
  const items = [{ kind: 'say', text: 'SECOND_NOTE' }];
  const [brief, outcome, delivery, work, terminal] = await Promise.all([
    generateBrief({ what: 'FIRST_TITLE', project: 'First', config, run }),
    generateOutcome({ run, steps: run.steps, config: { ...config, language: 'pt-BR' }, prLang: 'en' }),
    generateDeliveryBrief({ title: 'FIRST_FILE', text: 'FIRST_TEXT', about: 'File', config, project: 'first' }),
    summarize(config, session, items, askQuick),
    terminalSummary({ ...config, quick_tool: 'codex' }, { ...session, tool: 'claude' }, { items, commits: [], files: [] }, askQuick),
  ]);
  assert.deepEqual(brief, { title: 'First title', summary: 'First summary.' });
  assert.equal(outcome.owner.change, 'Visible.');
  assert.equal(outcome.pr.title, 'Title in English');
  assert.equal(delivery.result, 'Approved.');
  assert.deepEqual(work, { done: 'Session work.', open: 'Review.' });
  assert.deepEqual(terminal, { done: 'Terminal work.', decided: 'Keep.', open: '' });
  assert.equal(readWorkNotes('second')[0].done, work.done);
  const calls = fake.calls();
  assert.equal(calls.length, 5);
  assert.equal(new Set(calls.map(c => c.cwd)).size, 5);
  for (const [i, c] of calls.entries()) {
    assert.equal(c.home, config.accounts[1].config_dir);
    assert.equal(c.grant, false);
    assert.ok(!inside(c.cwd, ROOT) && !existsSync(c.cwd));
    assert.ok(!c.args.includes('resume') && !c.args.some(a => a.startsWith('mcp_servers.')));
    for (const flag of ['--ephemeral', '--no-subagents', '--ignore-user-config', 'sandbox_mode="read-only"', 'web_search="disabled"',
      'features.shell_tool=false', 'features.apps=false', 'features.browser_use=false', 'features.plugins=false', 'gpt-example', 'model_reasoning_effort="high"']) {
      assert.ok(c.args.includes(flag), flag);
    }
    assert.match(c.args.join(' '), /hooks.PreToolUse=.*codexguard/);
    assert.doesNotMatch(c.args.join(' '), /FIRST_|SECOND_/);
    assert.equal(c.prompt.includes('FIRST_'), i < 3);
    assert.equal(c.prompt.includes('SECOND_'), i >= 3);
  }
  const callsMade = readSpend().filter(c => c.purpose === 'short');
  assert.equal(callsMade.length, 5);
  assert.ok(callsMade.every(c => c.tool === 'codex' && c.account === 'cx' && c.model === 'gpt-example' && !c.resumed));
  assert.deepEqual(callsMade.map(c => [c.trigger, c.project, c.run]), [
    ['brief', 'first', 'run-1'], ['outcome', 'first', 'run-1'], ['delivery', 'first', null],
    ['session', 'second', null], ['terminal', 'second', null],
  ]);
});

test('missing, disabled, malformed or signed-out Codex never calls Claude. An explicit Claude call still works', async t => {
  const config = configOf();
  const fake = programs(t);
  const source = { project: 'first', tool: 'codex' };
  for (const patch of [
    { quick_model: false }, { tools: { codex: { enabled: false } } }, { tools: { codex: { available_until: '2000-01-01' } } },
    { accounts: [] }, { accounts: [{ ...config.accounts[1], standby: true }] },
  ]) assert.equal(await askQuick('Test', { ...config, ...patch }, source), null);
  assert.equal(fake.calls().length, 0);
  for (const text of ['ACTION', 'FAIL_CALL', 'BAD_REPLY', 'PARTIAL']) {
    assert.equal(await generateDeliveryBrief({ title: text, text, about: 'File', config, ...source }), null);
  }
  const session = { id: 'partial-note', ...source };
  const items = [{ kind: 'say', text: 'BAD_REPLY: local text.' }];
  const fallback = { done: items[0].text, open: '' };
  assert.deepEqual(await summarize(config, session, items, askQuick), fallback);
  assert.equal(fake.calls().length, 5);
  fake.offline();
  assert.deepEqual(await summarize(config, session, items, askQuick), fallback);
  assert.equal(fake.calls().length, 5);
  assert.deepEqual(await summarize(config, { ...session, tool: 'claude' }, items, askQuick), { done: 'Claude text.', open: '' });
  const last = fake.calls().at(-1);
  assert.equal(last.claude, true);
  assert.equal(last.home, config.accounts[0].config_dir);
  assert.equal(last.args.at(-2), '--tools');
  assert.equal(last.args.at(-1), '');
  assert.equal(fake.calls().filter(c => c.claude).length, 1);
});

test('a delivery keeps the newer brief saved while reading the file or waiting for the model', async () => {
  const data = mkdtempSync(path.join(temp, 'brief-'));
  const file = path.join(data, 'deliveries.json');
  const config = configOf();
  const old = { source: 'basic', weak: true, lines: ['Initial text'], version: 'v1' };
  const entry = { key: 'item', project: 'first', type: 'file', brief: old };
  const index = { entries: [entry] };
  const save = brief => writeFileSync(file, JSON.stringify({ briefs: { item: brief } }));
  const kept = () => JSON.parse(readFileSync(file, 'utf8')).briefs.item;
  for (const phase of ['read', 'model', 'same version']) {
    const updated = { source: 'model', weak: false, lines: ['Newer result'], version: phase === 'same version' ? 'v1' : 'v2' };
    save(old);
    let asked = 0;
    const read = async () => {
      if (phase === 'read') save(updated);
      return { about: 'table', text: 'Original contents.' };
    };
    const ask = async () => {
      asked++;
      save(updated);
      return { what: 'Stale', result: 'Old.' };
    };
    await briefTick({ config, index, data, read, ask });
    assert.equal(asked, phase === 'read' ? 0 : 1);
    assert.deepEqual(kept(), updated);
    assert.ok(!entry.brief.lines.includes('Stale'));
  }
});

test('a saved delivery retains its source and another project cannot use its report', async t => {
  const config = configOf();
  const fake = programs(t);
  const { saveRun } = await import('../src/store.mjs');
  saveRun({ id: 'source', project: 'second', title: 'File', status: 'done',
    steps: [{ tool: 'codex', status: 'done', report: 'Only for this project' }] });
  const entries = ['first', 'second'].map(project => ({ key: project, project, type: 'branch', run: 'source', title: 'Document',
    brief: { lines: ['Basic'], source: 'basic', weak: true, version: 'v1' } }));
  const tick = () => briefTick({ config, index: { entries }, data: temp });
  assert.equal(await tick(), 1);
  assert.equal(entries[0].brief.source, 'basic');
  assert.equal(entries[1].brief.source, 'model');
  assert.equal(fake.calls().length, 1);
  assert.match(fake.calls()[0].prompt, /Only for this project/);
  config.quick_tool = 'claude';
  assert.equal(await tick(), 0);
  assert.equal(fake.calls().length, 1);
});

test('a plan pause keeps the local summary without starting a provider', async t => {
  const fake = programs(t);
  const config = configOf();
  const { keepUsage } = await import('../src/store.mjs');
  const { codexAccount } = await import('../src/accounts.mjs');
  const account = codexAccount(config);
  config.limits = { pause_at_plan_week: 0.8 };
  keepUsage({ updated: new Date().toISOString(), status: 'allowed', seven_day: {
    used: 0.9, status: 'allowed', resets: new Date(Date.now() + 3_600_000).toISOString(),
  } }, account);
  assert.equal(await askQuick('Test', config, { project: 'first' }), null);
  assert.equal(fake.calls().length, 0);
});
