// Tests of the quick model's short calls (src/digest.mjs): where they run, outside any git repository, so the model is
// given no repository's commits; and the summaries of the live sessions and the free terminal they write, which take
// their facts only from the session (defect: a project's session summary named Chiefmate's latest commit as its own);
// and the verdict read from a pull request's text, whole (defect #179: a long one lost its recommendation).
// Everything is made up, in a data folder of its own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-digest-'));
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;
after(() => {
  if (own) rmSync(temp, { recursive: true, force: true });
});
const { quickFolder, verdictIn } = await import('../src/digest.mjs');
const { summarize } = await import('../src/worknow.mjs');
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
