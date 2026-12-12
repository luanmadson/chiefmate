// Tests of the agent in charge's conversation (src/charge.mjs): what it may read when its folder is a working copy
// inside Chiefmate's own clone (a project with no clone of the owner's), Chiefmate being one of the projects.
// Everything is made up, in a data folder of its own.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-charge-'));
process.env.CHIEFMATE_SMOKE = '1';
const temp = process.env.CHIEFMATE_DATA;
after(() => {
  if (own) rmSync(temp, { recursive: true, force: true });
});
const { rulePath } = await import('../src/access.mjs');
const { chargeTurn } = await import('../src/charge.mjs');
const { WORKSPACES } = await import('../src/util.mjs');

const blocks = (rules, p) => {
  const target = rulePath(p).toLowerCase();
  return rules.some(r => {
    const m = /^Read\((.+)\)$/.exec(r);
    if (!m) return false;
    const rule = m[1].toLowerCase();
    return rule.endsWith('/**') ? target === rule.slice(0, -3) || target.startsWith(rule.slice(0, -2)) : target === rule;
  });
};

test("the agent in charge reads its working copy inside Chiefmate's own clone, and nothing else of it", () => {
  const config = { owner: 'Lia', language: 'en', projects: { acme: { name: 'Acme' }, chiefmate: { name: 'Chiefmate' } } };
  const chiefmate = path.dirname(WORKSPACES);
  const cwd = path.join(WORKSPACES, 'acme');
  const turn = chargeTurn(config, { id: 's-acme-charge', tool: 'claude', project: 'acme', cwd, charge: true }, { cloneOf: p => (p === config.projects.chiefmate ? chiefmate : null) });
  assert.ok(!blocks(turn.disallowed, path.join(cwd, 'README.md')), 'its own folder is refused');
  assert.ok(blocks(turn.disallowed, path.join(chiefmate, 'src', 'charge.mjs')), "Chiefmate's code is not refused");
  assert.ok(blocks(turn.disallowed, path.join(WORKSPACES, 'chiefmate', 'README.md')), "another project's copy is not refused");
});
