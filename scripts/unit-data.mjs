// Imported first by unit.mjs: the tests write to a temporary data folder, never to the installation's data/.
// CHIEFMATE_DATA when given is kept (run twice on the same one); else a temporary folder, removed at exit.
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.CHIEFMATE_DATA) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-unit-data-'));
  process.env.CHIEFMATE_DATA = dir;
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
}
