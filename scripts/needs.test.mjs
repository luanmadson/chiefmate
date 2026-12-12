// Tests of a step's requests to the owner (src/needs.mjs): the address one may carry; and how an agent gives the owner a
// file of this computer (fileRule).
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-needs-'));
process.env.CHIEFMATE_TEST = '1';
const { fileRule, requestAddress } = await import('../src/needs.mjs');

test("a request's address: a web one as it is, a file of this computer as the app's link to it", () => {
  const config = { port: 4747 };
  assert.equal(requestAddress('https://example.com/a?b=1', config), 'https://example.com/a?b=1');
  assert.equal(requestAddress('', config), null);
  const file = path.resolve('/projects/site/compare page.html');
  const link = `http://127.0.0.1:4747/api/files/raw?${new URLSearchParams({ path: file.replace(/\\/g, '/') })}`;
  assert.equal(requestAddress(file, config), link);
  assert.equal(requestAddress(new URL(`file:///${file.replace(/\\/g, '/').replace(/^\//, '')}`).href, config), link);
  assert.throws(() => requestAddress('ftp://example.com/x', config), /http:\/\/ or https:\/\/, or be a file/);
  assert.throws(() => requestAddress('compare.html', config), /http:\/\/ or https:\/\/, or be a file/);
});

test("how an agent gives the owner a file: the app's link, and the project's files that come back by attachment", () => {
  const config = { owner: 'Lia', port: 4800, projects: { book: { name: 'Book', returns: { files: ['Book/Main draft.docx', '', 7], branch: 'drafts' } }, site: { name: 'Site' } } };
  const rule = fileRule(config, 'book');
  const [link, back] = rule.split('\n');
  assert.ok(link.startsWith("To give Lia a file of this computer") && link.includes('http://127.0.0.1:4800/api/files/raw?path=<its full path, with forward slashes and each space as %20>'));
  assert.ok(link.includes("Never tell Lia that Chiefmate can't send a file, nor ask them to fetch it on GitHub."));
  // The example given is a link the app reads back as the file's path.
  const example = link.match(/as in (\S+?)\. /)[1];
  assert.equal(new URL(example).searchParams.get('path'), 'C:/Users/me/Documents/Book/Main draft.docx');
  assert.ok(back.includes('`Book/Main draft.docx`') && back.includes('to the branch drafts on GitHub') && !back.includes('`7`'), back);
  // A project with no returns, and a session of no project: the link alone.
  assert.equal(fileRule(config, 'site'), link);
  assert.equal(fileRule(config, null).split('\n').length, 1);
  assert.ok(fileRule({ projects: {} }).includes('http://127.0.0.1:4747/api/files/raw?path=') && fileRule({ projects: {} }).includes('the owner'));
});
