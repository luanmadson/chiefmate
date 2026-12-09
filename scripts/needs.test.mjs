// Tests of a step's requests to the owner (src/needs.mjs): the address one may carry.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-needs-'));
process.env.CHIEFMATE_TEST = '1';
const { requestAddress } = await import('../src/needs.mjs');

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
