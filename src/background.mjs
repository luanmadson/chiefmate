// Keep Windows responsive during parallel test runs. Give the crew and the project's checks the same subset of the
// processors Windows already allows. Their children inherit it, so even two simultaneous test runners share the limit.
// Node uses the affinity mask in os.availableParallelism() when it chooses the default number of test workers.
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const backgroundCpus = count => Math.max(1, Math.min(8, Math.floor(count / 2)));

// A separate launcher sets its own affinity before starting the tool. Setting it after spawn would miss the children
// an npm shim starts immediately. The server never waits synchronously or changes its own affinity. Its usual taskkill
// /T still reaches the whole tree. Only the existing shell commands (project setup and checks) go through a shell.
export function spawnBackground(file, args, options) {
  const count = os.availableParallelism();
  if (process.platform !== 'win32' || count < 2) return spawn(file, args, options);
  const { shell, ...direct } = options;
  return spawn(process.execPath, [fileURLToPath(import.meta.url), String(backgroundCpus(count)), shell ? 'shell' : 'direct', file, ...args], direct);
}

// For a launcher process only. Its children inherit the same processors, even across separate checkouts.
export function setBackgroundCpus(count) {
  if (process.platform !== 'win32' || !Number.isInteger(count) || count < 1 || count > 8) return false;
  // Only numbers go into PowerShell, never the command or its arguments. Pick existing bits, including in a sparse
  // affinity mask, and leave the rest available to the app and the owner.
  const set = `
    $ErrorActionPreference = 'Stop'
    $p = [System.Diagnostics.Process]::GetProcessById(${process.pid})
    $allowed = $p.ProcessorAffinity.ToInt64()
    $mask = 0L
    $left = ${count}
    for ($i = 0; $i -lt [IntPtr]::Size * 8 -and $left -gt 0; $i++) {
      $bit = 1L -shl $i
      if ($allowed -band $bit) { $mask = $mask -bor $bit; $left-- }
    }
    $p.ProcessorAffinity = [IntPtr]$mask
  `;
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const result = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-Command', set], { stdio: 'ignore', windowsHide: true, timeout: 8000 });
  return result.status === 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [count, mode, file, ...args] = process.argv.slice(2);
  if (process.platform !== 'win32' || !/^[1-8]$/.test(count) || !file) process.exit(1);
  if (!setBackgroundCpus(Number(count))) console.error('Chiefmate could not limit processor use for this command.');
  const child = spawn(file, args, { shell: mode === 'shell', windowsHide: true, stdio: 'inherit' });
  child.on('error', error => console.error(error.message));
  child.on('close', code => { process.exitCode = code ?? 1; });
}
