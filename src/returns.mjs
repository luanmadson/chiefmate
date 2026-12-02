// The files the owner gets from a project, edits elsewhere and returns by attaching them to a conversation of the app
// ("returns" of a project: { "files": ["Book/Main.docx"], "branch": "main" }). The returned file goes by itself to the
// project's GitHub branch, as a commit made in the owner's clone without touching its index or its files, pushed with
// no force; the clone then moves forward when git allows it. It never overwrites a newer version: when the file changed
// after the owner got it (known when they downloaded it from the app or returned it before), or has changes on this
// computer not sent yet, the returned one goes beside it under another name. A push that fails is tried again.
// Kept in data/returns.json and, until sent, data/returns/<id>.<ext>.
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { notify } from './notify.mjs';
import { projectClone } from './sessions.mjs';
import { addMessage } from './store.mjs';
import { DATA, ensureDir, now, readJson, stamp, writeJson } from './util.mjs';

export const MAX_RETURN_BYTES = 50 * 1024 * 1024;
export const MAX_RETURNS = 4;
const STAGED_HOURS = 24; // a file attached and never sent
const KEPT = 50; // the finished returns kept in the record
const TRIES = 3;
const ID = /^[0-9a-f]{20}\.[a-z0-9]{1,8}$/;

const refused = (message, code) => Object.assign(new Error(message), { code });
const fold = s => String(s).normalize('NFC').toLowerCase();
const extOf = name => path.extname(name).slice(1).toLowerCase();

/** git in dir, its output apart from its warnings; throws what git said. */
function git(dir, args, { env = {}, input = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile('git', ['--literal-pathspecs', '-C', dir, ...args], {
      encoding: 'utf8', windowsHide: true, maxBuffer: 10 * 1024 ** 2, timeout: 5 * 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    }, (error, stdout, stderr) => (error ? reject(Object.assign(new Error(String(stderr || error.message).trim().slice(-400)), { code: error.code })) : resolve(stdout)));
    if (input !== null) child.stdin.end(input);
    else child.stdin.end();
  });
}
const gitLine = async (...args) => (await git(...args)).trim();

// ---------- Which files may come back ----------

/** A project's files that may be returned: its valid "files" only, relative and inside the clone. */
const safePath = rel => {
  const parts = String(rel).replace(/\\/g, '/').split('/');
  return parts.length > 0 && parts.every(p => p && p !== '.' && p !== '..' && !/[:*?"<>|]/.test(p) && !fold(p).startsWith('.git')) && !path.isAbsolute(String(rel)) ? parts.join('/') : null;
};

/** The files that may be returned, of every project: [{ project, name, rel, branch, key }]. */
export function returnTargets(config) {
  const out = [];
  for (const [project, p] of Object.entries(config?.projects ?? {})) {
    const files = p?.returns?.files;
    if (!Array.isArray(files)) continue;
    for (const file of files) {
      const rel = safePath(file);
      if (rel) out.push({ project, rel, name: path.posix.basename(rel), branch: typeof p.returns.branch === 'string' && p.returns.branch ? p.returns.branch : 'main', key: `${project}/${rel}` });
    }
  }
  return out;
}

/** A name as the browsers and Word copy it ("Main (1).docx", "Main - Copy.docx", "Main - Cópia (2).docx"), back to the file's own. */
export function plainName(name) {
  const ext = path.extname(name);
  let stem = path.basename(name, ext).trim();
  for (let before = ''; before !== stem;) {
    before = stem;
    stem = stem.replace(/\s*\(\d+\)$/, '').replace(/\s*-\s*(copy|c[oó]pia)$/iu, '').trim();
  }
  return stem + ext;
}

/** The file a name returns, or null; throws when two projects' files share the name. */
export function targetFor(name, config) {
  const wanted = fold(plainName(name));
  const found = returnTargets(config).filter(x => fold(x.name) === wanted);
  if (found.length > 1) throw refused(t('Two projects have a file named {name}: rename one of them.', { name }), 409);
  return found[0] ?? null;
}

const SIGNS = { docx: 'word/document.xml', xlsx: 'xl/workbook.xml', pptx: 'ppt/presentation.xml' };

/** Whether the bytes are really a file of that type (the Office types and PDF; anything else goes as it is). */
export function contentFits(ext, bytes) {
  if (!bytes?.length) return false;
  if (SIGNS[ext]) return bytes.subarray(0, 4).equals(Buffer.from('PK\x03\x04', 'latin1')) && bytes.includes(SIGNS[ext]);
  if (ext === 'pdf') return bytes.subarray(0, 5).toString('latin1') === '%PDF-';
  return true;
}

// ---------- The record ----------

const recordFile = data => path.join(data, 'returns.json');
const stagedDir = data => path.join(data, 'returns');
const read = data => {
  const r = readJson(recordFile(data), null);
  return { items: Array.isArray(r?.items) ? r.items : [], known: r?.known && typeof r.known === 'object' ? r.known : {} };
};
const save = (record, data) => {
  const done = record.items.filter(i => i.status !== 'waiting' && i.status !== 'staged');
  const dropped = new Set(done.slice(0, Math.max(0, done.length - KEPT)));
  writeJson(recordFile(data), { ...record, items: record.items.filter(i => !dropped.has(i)) });
};
const change = (id, data, fields) => {
  const record = read(data);
  const item = record.items.find(i => i.id === id);
  if (!item) return null;
  Object.assign(item, fields);
  save(record, data);
  return item;
};
const stagedFile = (item, data) => path.join(stagedDir(data), item.id);

/** Remembers the version the owner has: the blob they downloaded, or the one they returned. */
const remember = (key, blob, data) => {
  const record = read(data);
  record.known[key] = { blob, at: now() };
  save(record, data);
};

// ---------- What the owner gets ----------

/**
 * A file the owner downloads from the app's viewer: when it is one that may be returned, its version is remembered, so
 * that a newer one is never overwritten by the returned file. "place": its path on this computer, or in the project.
 */
export async function noteDownload(place, bytes, { config = loadConfig(), data = DATA } = {}) {
  const at = fold(String(place ?? '').replace(/\\/g, '/'));
  const target = returnTargets(config).find(x => at === fold(x.rel) || at.endsWith(`/${fold(x.rel)}`));
  const clone = target && projectClone(config.projects[target.project]);
  if (!clone) return false;
  remember(target.key, await gitLine(clone, ['hash-object', '--stdin', `--path=${target.rel}`], { input: bytes }), data);
  return true;
}

// ---------- The file that comes back ----------

/** Keeps an attached file until its message is sent: { id, name, project }. Refuses one that is no file to return. */
export function stageReturn(name, bytes, { config = loadConfig(), data = DATA } = {}) {
  const file = path.basename(String(name ?? ''));
  const target = targetFor(file, config);
  if (!target) throw refused(t('Only these files can be returned: {files}.', { files: returnTargets(config).map(x => x.name).join(', ') || '-' }), 415);
  if (bytes.length > MAX_RETURN_BYTES) throw refused(t('The file is too big: at most {size} MB.', { size: MAX_RETURN_BYTES / 1024 / 1024 }), 413);
  const ext = extOf(file);
  if (extOf(target.name) !== ext || !contentFits(ext, bytes)) throw refused(t("This file doesn't open as {ext}: send it again.", { ext: extOf(target.name) }), 415);
  const id = `${randomBytes(10).toString('hex')}.${ext}`;
  writeFileSync(path.join(ensureDir(stagedDir(data)), id), bytes);
  const record = read(data);
  record.items.push({ id, project: target.project, rel: target.rel, name: target.name, branch: target.branch, size: bytes.length, at: now(), status: 'staged' });
  save(record, data);
  return { id, name: target.name, project: target.project };
}

/** Takes out an attached file before it is sent. Returns whether it was there. */
export function dropReturn(id, { data = DATA } = {}) {
  const item = read(data).items.find(i => i.id === id && i.status === 'staged');
  if (!item) return false;
  rmSync(stagedFile(item, data), { force: true });
  const record = read(data);
  record.items = record.items.filter(i => i.id !== id);
  save(record, data);
  return true;
}

/** What a file's return came to, in one line of the owner's language. */
export function returnText(item) {
  const name = item.name;
  if (item.status === 'saved') {
    return [t('{name} came back and is saved on GitHub (commit {commit}).', { name, commit: item.commit.slice(0, 7) }),
      ...(item.replaced ? [t('The version from {when} stays in the history.', { when: formatDateTime(item.replaced) })] : []),
      ...(item.clone ? [t('The folder on this computer still has the old one: {why}.', { why: item.clone })] : [])].join(' ');
  }
  if (item.status === 'same') return t('{name} came back with no changes: nothing to save.', { name });
  if (item.status === 'aside') {
    return [item.why === 'local' ? t('{name} has changes on this computer that were not sent yet, so yours was saved beside it as "{saved}", and nothing was lost.', { name, saved: path.posix.basename(item.saved) })
      : t('{name} changed after you got it, so yours was saved beside it as "{saved}", and nothing was lost.', { name, saved: path.posix.basename(item.saved) }),
    ...(item.clone ? [t('The folder on this computer still lacks it: {why}.', { why: item.clone })] : [])].join(' ');
  }
  if (item.error) return t('{name} is kept and not yet saved ({error}). Chiefmate tries again by itself.', { name, error: item.error });
  return t('{name} is being saved.', { name });
}

/** The branch's tip and the file's blob, mode and last change there. */
async function currentVersion(clone, item) {
  await git(clone, ['fetch', '--quiet', 'origin', `+refs/heads/${item.branch}:refs/remotes/origin/${item.branch}`]);
  const base = await gitLine(clone, ['rev-parse', '--verify', `refs/remotes/origin/${item.branch}^{commit}`]);
  const entry = (await git(clone, ['ls-tree', '-z', base, '--', item.rel])).split('\0')[0];
  const [, mode, blob] = entry.match(/^(\d+) blob ([0-9a-f]+)\t/) ?? [];
  const when = blob ? await gitLine(clone, ['log', '-1', '--format=%cI', base, '--', item.rel]) : null;
  return { base, mode: mode ?? '100644', blob: blob ?? null, when };
}

/** Whether the file has changes on this computer that GitHub doesn't have: not committed, or committed and not sent. */
async function changedHere(clone, item, base) {
  const status = await git(clone, ['status', '--porcelain', '--untracked-files=normal', '-z', '--', item.rel]);
  if (status.split('\0').some(s => s)) return true;
  const here = await gitLine(clone, ['rev-parse', '--verify', '--quiet', `refs/heads/${item.branch}`]).catch(() => '');
  return here ? !!(await git(clone, ['log', '--format=%h', `${base}..${here}`, '--', item.rel])).trim() : false;
}

/** The clone's branch forward to the commit. Returns null when done, or why it was not. */
async function moveClone(clone, item, commit) {
  const current = (await git(clone, ['branch', '--show-current'])).trim();
  if (current !== item.branch) return t('your clone has {current} checked out, not {base}', { current: current || '-', base: item.branch });
  const file = path.join(clone, ...item.rel.split('/'));
  if (existsSync(file)) {
    try {
      closeSync(openSync(file, 'r+'));
    } catch {
      return t('the file is open in another program');
    }
  }
  try {
    await git(clone, ['merge', '--ff-only', '-q', commit]);
    return null;
  } catch {
    return t('it has changes of its own that GitHub does not have yet');
  }
}

/** A name in the folder of "rel" that nothing uses at base. */
async function asideName(clone, base, rel, at) {
  const ext = path.posix.extname(rel);
  const stem = rel.slice(0, rel.length - ext.length);
  const mark = `${stem} (${t('returned')} ${stamp(new Date(at))})`;
  for (let n = 1; ; n++) {
    const name = `${mark}${n > 1 ? ` ${n}` : ''}${ext}`;
    const used = await gitLine(clone, ['ls-tree', base, '--', name]);
    if (!used && !existsSync(path.join(clone, ...name.split('/')))) return name;
  }
}

/** Saves a returned file on its branch: { status: 'saved' | 'aside' | 'same', ... }. Throws when it could not. */
async function saveReturn(item, { config, data }) {
  const clone = projectClone(config.projects?.[item.project]);
  if (!clone) throw new Error(t('the project has no clone on this computer'));
  const file = stagedFile(item, data);
  const bytes = readFileSync(file);
  const blob = await gitLine(clone, ['hash-object', '-w', '--stdin', `--path=${item.rel}`], { input: bytes });
  for (let tries = 1; ; tries++) {
    const now_ = await currentVersion(clone, item);
    if (now_.blob === blob) {
      remember(`${item.project}/${item.rel}`, blob, data);
      return { status: 'same' };
    }
    const known = read(data).known[`${item.project}/${item.rel}`];
    const local = await changedHere(clone, item, now_.base);
    const aside = !!now_.blob && (local || (!!known && known.blob !== now_.blob));
    const target = aside ? await asideName(clone, now_.base, item.rel, item.at) : item.rel;
    const index = path.join(ensureDir(stagedDir(data)), `${item.id}.index`);
    let commit;
    try {
      const env = { GIT_INDEX_FILE: index };
      await git(clone, ['read-tree', now_.base], { env });
      await git(clone, ['update-index', '--add', '--cacheinfo', `${now_.mode},${blob},${target}`], { env });
      const tree = await gitLine(clone, ['write-tree'], { env });
      commit = await gitLine(clone, ['commit-tree', tree, '-p', now_.base, '-m', t('Update {file}', { file: path.posix.basename(target) })]);
    } finally {
      rmSync(index, { force: true });
      rmSync(`${index}.lock`, { force: true });
    }
    try {
      await git(clone, ['push', '--quiet', 'origin', `${commit}:refs/heads/${item.branch}`]);
    } catch (error) {
      // Someone sent something meanwhile: over again on top of it. Anything else is told.
      const tip = await gitLine(clone, ['ls-remote', 'origin', `refs/heads/${item.branch}`]).catch(() => '');
      if (tries < TRIES && tip && !tip.startsWith(now_.base)) continue;
      throw error;
    }
    const stuck = await moveClone(clone, item, commit);
    if (!aside) remember(`${item.project}/${item.rel}`, blob, data);
    return {
      status: aside ? 'aside' : 'saved', commit, saved: target, ...(aside ? { why: local ? 'local' : 'newer' } : now_.blob ? { replaced: now_.when } : {}),
      ...(stuck ? { clone: stuck } : {}),
    };
  }
}

// One at a time, in the order they came: an older file never goes after a newer one of the same.
let going = Promise.resolve();

/** Saves every file waiting, oldest first. "first": the ids sent now, told in the conversation even when not saved. */
function saveWaiting({ first = [], config = loadConfig(), data = DATA, tell = tellResult } = {}) {
  going = going.then(async () => {
    const stuck = new Set();
    for (const { id } of read(data).items.filter(i => i.status === 'waiting')) {
      const item = read(data).items.find(i => i.id === id && i.status === 'waiting');
      if (!item || stuck.has(`${item.project}/${item.rel}`)) continue;
      try {
        const done = change(id, data, { ...await saveReturn(item, { config, data }), error: null, ended: now() });
        rmSync(stagedFile(item, data), { force: true });
        tell(done);
      } catch (error) {
        stuck.add(`${item.project}/${item.rel}`);
        const before = item.error;
        const failed = change(id, data, { error: error.message.split('\n').at(-1).slice(0, 200), tries: (item.tries ?? 0) + 1 });
        // Told once: a try that fails again says nothing new.
        if (!before || first.includes(id)) tell(failed, { urgent: true });
      }
    }
  }).catch(error => console.error(`Returns: ${error.message}`));
  return going;
}

function tellResult(item, { urgent = false } = {}) {
  const text = returnText(item);
  addMessage('system', text, { returned: { project: item.project, file: item.rel, status: item.status } });
  if (urgent) notify(t('Returned file not saved yet'), text);
}

/**
 * Sends the attached files (ids): each is saved on its project's branch in turn. Waits up to "wait" ms for the results:
 * [{ id, name, project, status, text }]; those still going (or that failed) are "waiting" and told when they end.
 */
export async function sendReturns(ids, { config = loadConfig(), data = DATA, tell, wait = 45_000 } = {}) {
  if (!Array.isArray(ids) || !ids.length) throw refused(t('Nothing to return.'), 400);
  if (ids.length > MAX_RETURNS) throw refused(t('At most {count} files at a time.', { count: MAX_RETURNS }), 400);
  const wanted = [...new Set(ids.map(String))];
  const items = wanted.map(id => (ID.test(id) ? read(data).items.find(i => i.id === id && i.status === 'staged') : null));
  if (items.some(i => !i)) throw refused(t('A returned file is no longer here: attach it again.'), 404);
  for (const id of wanted) change(id, data, { status: 'waiting', at: now() });
  const job = saveWaiting({ first: wanted, config, data, ...(tell ? { tell } : {}) });
  let timer;
  await Promise.race([job, new Promise(resolve => { timer = setTimeout(resolve, wait); timer.unref?.(); })]);
  clearTimeout(timer);
  const after = read(data).items;
  return wanted.map(id => after.find(i => i.id === id)).filter(Boolean).map(i => ({ id: i.id, name: i.name, project: i.project, status: i.status, text: returnText(i) }));
}

/** Tries again what is waiting, and drops the files attached and never sent (the server's periodic tick). */
export function returnsTick({ config = loadConfig(), data = DATA, at = Date.now(), tell } = {}) {
  const record = read(data);
  const old = record.items.filter(i => i.status === 'staged' && at - Date.parse(i.at) > STAGED_HOURS * 3600_000);
  if (old.length) {
    for (const i of old) rmSync(stagedFile(i, data), { force: true });
    record.items = record.items.filter(i => !old.includes(i));
    save(record, data);
  }
  // Files no record names (a crash between the two): gone after a day.
  if (existsSync(stagedDir(data))) {
    const named = new Set(record.items.map(i => i.id));
    for (const name of readdirSync(stagedDir(data))) {
      const file = path.join(stagedDir(data), name);
      if (!named.has(name) && at - (statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? at) > STAGED_HOURS * 3600_000) rmSync(file, { force: true });
    }
  }
  return record.items.some(i => i.status === 'waiting') ? saveWaiting({ config, data, ...(tell ? { tell } : {}) }) : Promise.resolve();
}

/** The files that may be returned, for the app's attach button: [{ name, project }]. */
export const returnsView = config => returnTargets(config).map(({ name, project }) => ({ name, project }));
