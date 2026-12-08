// A run's final files: what its steps left in the crew's scratch folder (.tmp/), copied to the run's own folder
// (data/runs/<id>/artifacts) before anything can clean the copy: the run's end, the next run taking the copy, a parallel
// front's copy removed, old scratch kept aside dropped. Never a protected name (blockedName: installed packages, git's
// folder, environment files, keys, secrets) nor a link, and at most ARTIFACTS_MB per run: files in a folder named
// "final" go first, then the newest. Nothing here goes to git: the run's folder is outside every project's copy.
import { copyFileSync, lstatSync, mkdirSync, readdirSync, utimesSync } from 'node:fs';
import path from 'node:path';
import { blockedName } from './files.mjs';
import { t } from './i18n.mjs';
import { RUNS } from './util.mjs';

export const ARTIFACTS = 'artifacts';
export const ARTIFACTS_MB = 300; // the most a run keeps
const MAX_FOUND = 20_000; // the files looked at in a scratch folder
const LISTED = 200; // the files a run's record lists
const LISTED_SKIPPED = 50;

/** Where a run's final files are kept. */
export const artifactsDir = id => path.join(RUNS, String(id).replace(/[^\w.-]/g, '_'), ARTIFACTS);

// A file in a folder named "final", at any depth: what a step said is its delivery.
const isFinal = file => file.split('/').slice(0, -1).some(part => part.toLowerCase() === 'final');
const seconds = ms => Math.round(ms / 1000);

/** The files under dir: [{ file (relative, with /), full, size, mtime }], protected names and links left out. */
function walk(dir) {
  const found = [];
  const visit = (folder, rel) => {
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= MAX_FOUND) return;
      if (blockedName(entry.name)) continue;
      const full = path.join(folder, entry.name);
      const file = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) visit(full, file);
      else if (entry.isFile()) {
        try {
          const s = lstatSync(full);
          found.push({ file, full, size: s.size, mtime: s.mtimeMs });
        } catch {
          // gone meanwhile
        }
      }
    }
  };
  visit(dir, '');
  return found;
}

/**
 * Copies the files of the scratch folders in "sources" (the first one wins a name both have) into "to", over what an
 * earlier copy kept there (a file with the same size and time is not copied again). What is already there counts
 * toward "limit" (bytes); a file that would pass it is skipped, a smaller one after it may still fit. Returns
 * { dir, files: [{ file, size }] (all kept, "final" first), bytes, copied, skipped: [{ file, size }], failed: [{ file, error }] }.
 */
export function keepArtifacts({ sources, to, limit = ARTIFACTS_MB * 1024 ** 2 }) {
  const have = new Map(walk(to).map(f => [f.file, f]));
  const found = new Map();
  for (const from of sources) for (const f of walk(from)) if (!found.has(f.file)) found.set(f.file, f);
  const order = [...found.values()].sort((a, b) => Number(isFinal(b.file)) - Number(isFinal(a.file)) || b.mtime - a.mtime);
  let bytes = [...have.values()].reduce((sum, f) => sum + f.size, 0);
  const skipped = [];
  const failed = [];
  let copied = 0;
  for (const f of order) {
    const old = have.get(f.file);
    if (old && old.size === f.size && seconds(old.mtime) === seconds(f.mtime)) continue;
    const grows = f.size - (old?.size ?? 0);
    if (bytes + grows > limit) {
      skipped.push({ file: f.file, size: f.size });
      continue;
    }
    const target = path.join(to, ...f.file.split('/'));
    try {
      mkdirSync(path.dirname(target), { recursive: true });
      copyFileSync(f.full, target);
      utimesSync(target, new Date(f.mtime), new Date(f.mtime));
      bytes += grows;
      have.set(f.file, { file: f.file, size: f.size, mtime: f.mtime });
      copied++;
    } catch (error) {
      failed.push({ file: f.file, error: error.message });
    }
  }
  const files = [...have.values()]
    .sort((a, b) => Number(isFinal(b.file)) - Number(isFinal(a.file)) || a.file.localeCompare(b.file))
    .map(({ file, size }) => ({ file, size }));
  return { dir: to, files, bytes, copied, skipped, failed, limit };
}

/** What a run's record keeps of a copy (keepArtifacts): its folder, how many files and bytes, the first ones listed. */
export function artifactsRecord(kept, at = new Date().toISOString()) {
  return {
    dir: kept.dir, count: kept.files.length, bytes: kept.bytes, files: kept.files.slice(0, LISTED), more: kept.files.length > LISTED,
    skipped: kept.skipped.slice(0, LISTED_SKIPPED), skippedCount: kept.skipped.length, limitMb: Math.round(kept.limit / 1024 ** 2), at,
  };
}

const megabytes = bytes => (bytes / 1024 ** 2).toFixed(1);

/** The run log's lines on a copy (keepArtifacts): where the files are, and what was left out. */
export function artifactsLines(kept) {
  const lines = [];
  if (kept.files.length) {
    lines.push(t('The final files left in .tmp/ were kept in {path}: {count} {count:file|files}, {size} MB.', { path: kept.dir, count: kept.files.length, size: megabytes(kept.bytes) }));
  }
  if (kept.skipped.length) {
    const list = kept.skipped.slice(0, 5).map(f => `${f.file} (${megabytes(f.size)} MB)`).join('; ');
    lines.push(t('{count} {count:file|files} of .tmp/ not kept: over the limit of {limit} MB per run ({list}).', { count: kept.skipped.length, limit: Math.round(kept.limit / 1024 ** 2), list }));
  }
  if (kept.failed.length) {
    lines.push(t("{count} {count:file|files} of .tmp/ couldn't be kept ({list}).", { count: kept.failed.length, list: kept.failed.slice(0, 3).map(f => `${f.file}: ${f.error}`).join('; ') }));
  }
  return lines;
}
