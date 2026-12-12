// Tests of consulting a member of the crew (src/consult.mjs): what the consulted turn may read (the step's working copy
// inside Chiefmate's own clone, the library documents its texts cite), what it reads in the question (the documents
// cited, another project's file as text) and when its conversation is resumed (only while the member's instructions are
// the ones it began with). Everything is made up, in folders of its own.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-consult-data-'));
process.env.CHIEFMATE_TEST = '1';
const data = process.env.CHIEFMATE_DATA;
const { rulePath } = await import('../src/access.mjs');
const { consultMark, consultOptions, consultSystem, questionText, resolveMember } = await import('../src/consult.mjs');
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
