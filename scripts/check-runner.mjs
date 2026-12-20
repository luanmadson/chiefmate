// The npm checks can also start in an external terminal. Limit this launcher before Node chooses its test workers.
import { spawn } from 'node:child_process';
import os from 'node:os';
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

const child = spawn(process.execPath, args, { stdio: 'inherit', windowsHide: true });
child.on('error', error => console.error(error.message));
child.on('close', code => { process.exitCode = code ?? 1; });
