// A sound on the owner's computer, played by Chiefmate itself (not the browser): it sounds with the app closed or out
// of sight. Its own "uh-oh", two sung syllables, the second higher, made here sample by sample (no file to download,
// nobody's recording): a WAV written once in data/sounds/. The owner may give a WAV of their own instead. Windows only
// (System.Media.SoundPlayer through PowerShell); never in the tests, never while the owner is away.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readState } from './store.mjs';
import { DATA, ensureDir } from './util.mjs';

const RATE = 22050;

// The vowels' resonances (formants), in Hz: "uh" then "oh".
const VOWELS = { uh: [[640, 90], [1190, 110], [2390, 160]], oh: [[450, 80], [850, 100], [2400, 160]] };

/** One sung syllable: its pitch going from "from" to "to" Hz, its vowel, its length in seconds. Samples in [-1, 1]. */
function syllable({ from, to, vowel, seconds }) {
  const n = Math.round(seconds * RATE);
  const out = new Float64Array(n);
  const formants = VOWELS[vowel];
  // How loud each harmonic sounds through the vowel: the resonances, over a gentle roll-off.
  const weight = f => formants.reduce((sum, [center, width], i) => sum + (i ? 0.5 : 1) / (1 + ((f - center) / width) ** 2), 0.04) / Math.sqrt(1 + f / 400);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const at = i / n;
    // The pitch: a glide, with a slight vibrato.
    const f0 = (from + (to - from) * at) * (1 + 0.012 * Math.sin(2 * Math.PI * 5.5 * (i / RATE)));
    phase += (2 * Math.PI * f0) / RATE;
    let s = 0;
    for (let k = 1; k * f0 < 4000; k++) s += weight(k * f0) * Math.sin(k * phase);
    // The envelope: a quick start, a short fall at the end.
    const attack = Math.min(1, i / (0.012 * RATE));
    const release = Math.min(1, (n - i) / (0.07 * RATE));
    out[i] = s * attack * release;
  }
  return out;
}

/** The "uh-oh", as a WAV file's bytes: 16-bit mono at 22050 Hz, about half a second. */
export function uhOhWav() {
  const parts = [
    syllable({ from: 262, to: 250, vowel: 'uh', seconds: 0.15 }),
    new Float64Array(Math.round(0.05 * RATE)),
    syllable({ from: 392, to: 340, vowel: 'oh', seconds: 0.28 }),
  ];
  const samples = Float64Array.from(parts.flatMap(p => [...p]));
  const peak = samples.reduce((m, s) => Math.max(m, Math.abs(s)), 0) || 1;
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((s, i) => data.writeInt16LE(Math.round((s / peak) * 0.7 * 32767), i * 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write('WAVE', 8);
  head.write('fmt ', 12);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // mono
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

/** The "uh-oh" file, written the first time it is asked for. */
export function uhOhFile(data = DATA) {
  const file = path.join(data, 'sounds', 'uh-oh.wav');
  if (!existsSync(file)) {
    ensureDir(path.dirname(file));
    writeFileSync(file, uhOhWav());
  }
  return file;
}

/**
 * Plays a sound on this computer: "uh-oh" (the default), "off" (nothing), or the path of a WAV file of the owner's
 * (relative to Chiefmate's folder or whole). Returns whether it started.
 */
export function playSound(sound = 'uh-oh', { root = process.cwd() } = {}) {
  if (sound === 'off' || sound === false) return false;
  if (process.env.CHIEFMATE_TEST || process.env.CHIEFMATE_SMOKE || process.platform !== 'win32') return false;
  if (readState().away) return false;
  const file = typeof sound === 'string' && /\.wav$/i.test(sound) ? path.resolve(root, sound) : uhOhFile();
  if (!existsSync(file)) return false;
  const ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', '(New-Object System.Media.SoundPlayer $env:CHIEFMATE_SOUND).PlaySync()'], {
    env: { ...process.env, CHIEFMATE_SOUND: file },
    windowsHide: true,
    stdio: 'ignore',
  });
  ps.on('error', () => {});
  return true;
}
