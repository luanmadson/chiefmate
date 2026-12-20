// The npm checks can also start in an external terminal. Limit this launcher before Node chooses its test workers.
// Each check also gets a temporary folder of its own, removed once Node has ended. Nothing else is searched or removed.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { backgroundCpus, setBackgroundCpus } from '../src/background.mjs';

const args = process.argv.slice(2);
if (!args.length) throw new Error('Missing check command.');
if (process.platform === 'win32') {
  // A project check launched by Chiefmate may already have this budget. Never halve it a second time.
  const limit = backgroundCpus(os.cpus().length || os.availableParallelism());
  if (os.availableParallelism() > limit && (!setBackgroundCpus(limit) || os.availableParallelism() > limit)) {
    console.error('Could not limit Windows processor use. The check did not start.');
    process.exit(1);
  }
}

// The tests and the tools they start (Git, a browser, a server) take their temporary files from these variables.
const temp = mkdtempSync(path.join(os.tmpdir(), 'cm-check-'));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:TEMP|TMP|TMPDIR)$/i.test(key)));
Object.assign(env, { TEMP: temp, TMP: temp, TMPDIR: temp });

let removed = false;
async function removeTemp() {
  if (removed) return;
  removed = true;
  try {
    // Windows can hold a file for a moment after a process ends (an antivirus scan, a closing handle). Unlike rmSync,
    // the promise version of rm tries again then.
    await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (error) {
    console.error(`The check left temporary files in ${temp} (${error.code ?? error.message}). Remove that folder once nothing uses it.`);
  }
}

const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true, env });
// Ctrl+C reaches the check too: wait for it to end, then remove its folder.
process.on('SIGINT', () => {});
child.on('error', error => {
  console.error(error.message);
  process.exitCode = 1;
  removeTemp();
});
child.on('close', code => {
  process.exitCode = code ?? 1;
  removeTemp();
});
