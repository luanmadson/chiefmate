// A live agent proposes a list, never a permission. Only a local owner's click
// can ask for the preview or spend its short-lived ticket. No agent command,
// path from the browser or access to the archive is needed to carry it out.
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { blockedName, within } from './files.mjs';
import { t } from './i18n.mjs';
import { secretsFolder } from './owner.mjs';
import { DATA, ensureDir, ROOT } from './util.mjs';

const digest = data => createHash('sha256').update(data).digest('hex');
const invalid = () => new Error(t('This file list is missing, changed or unsafe. Ask the agent for a new list of individual documents.'));
const stale = () => new Error(t('This preview is no longer valid. Review the batch again.'));
const inspect = () => new Error(t('Check the private file move record before trying again. Some files may have moved.'));
const wait = () => new Error(t('Wait for the current operation to finish, then review the batch again.'));
const STAMP = /^[0-9./-]+\|[0-9./-]+\|[0-9.-]+$/;
const LIMIT = 5000;

// Keep even a project with no repository, the app and its records out of reach.
// A batch stays inside ONE existing sibling of the local project in Documents.
function component(s) {
  return typeof s === 'string' && s && s === s.trim() && !s.startsWith('.') && !s.endsWith('.') &&
    !/[<>:"/\\|?*~\p{C}\p{Zl}\p{Zp}]/u.test(s) && !blockedName(s) &&
    !/^(con(in\$|out\$)?|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\s*\.|$)|password|senha|credential|credencial|token|private[ _-]?key|chave[ _-]?privada|(?:^|[ _.-])(?:logins?|api[ _-]?keys?|keys?|chaves?|cookies?|auth|certificados?)(?:[ _.-]|$)/i.test(s);
}

function checkedList(list, documents, excluded) {
  if (!component(list?.folder) || !Array.isArray(list.moves) || !list.moves.length || list.moves.length > LIMIT) throw invalid();
  const root = path.join(documents, list.folder);
  if (excluded.some(p => within(p, root) || within(root, p))) throw invalid();
  const names = new Set();
  function file(relative) {
    const parts = typeof relative === 'string' && relative.split('/');
    if (!parts || !parts.every(component) || parts.length > 20 || path.join(root, relative).length >= 260 ||
        !/\.(pdf|docx?|xlsx?|pptx?|od[tsp]|rtf|txt|md|csv|tsv|jpe?g|png|webp|gif|tiff?|heic|mp[34]|mov|wav)$/i.test(relative)) throw invalid();
    const key = relative.normalize().toUpperCase();
    if (names.has(key)) throw invalid();
    names.add(key);
    return relative;
  }
  const moves = list.moves.map(row => {
    const from = file(row?.from);
    const to = file(row?.to);
    if (path.posix.basename(from) !== path.posix.basename(to)) throw invalid();
    return { from, to };
  });
  return { root, moves };
}

function proposal(clone, hash) {
  try {
    const dir = path.join(clone, '.tmp');
    const file = path.join(dir, `file-moves-${hash}.json`);
    if (realpathSync.native(clone) !== clone || lstatSync(dir).isSymbolicLink() || realpathSync.native(dir) !== dir) throw invalid();
    const stat = lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 3_000_000 || realpathSync.native(file) !== file) throw invalid();
    const bytes = readFileSync(file);
    if (digest(bytes) !== hash) throw invalid();
    return JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw invalid();
  }
}

// Windows rename in Node can replace a destination. Use the no-replace
// operation on open handles instead. Only the fixed helper runs as code.
export function windowsBatch(root, moves, stamps = null) {
  if (process.platform !== 'win32' || !/^[a-z]:\\/i.test(root) || /[\r\n\t]/.test(root)) throw invalid();
  const script = '$ErrorActionPreference="Stop"; [Console]::InputEncoding=[Text.UTF8Encoding]::new($false); Add-Type -Path .\\src\\filemoves.cs; [FileBatch]::Run()';
  const input = [stamps ? 'apply' : 'preview', moves.length, ...moves.map(({ from, to }, i) =>
    [path.join(root, from), path.join(root, to), stamps?.[i] ?? ''].join('\t'))].join('\n');
  return new Promise((resolve, reject) => {
    const child = execFile(path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-Command', script], { cwd: ROOT, windowsHide: true, timeout: 90_000, maxBuffer: 20_000_000 },
      (error, out) => {
        if (error) return reject(stamps ? inspect() : invalid());
        resolve(out.trimEnd().split(/\r?\n/));
      });
    child.stdin.on('error', () => reject(stamps ? inspect() : invalid()));
    child.stdin.end(input);
  });
}

function history(file) {
  try {
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n').map(s => JSON.parse(s));
    if (lines.length % 2) throw inspect();
    for (let i = lines.length - 1; i > 0; i -= 2) {
      if (lines[i].result === 'verified') return lines[i - 1];
      if (!['changed', 'restored'].includes(lines[i].result)) throw inspect();
    }
    return null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw inspect();
  }
}

const reverseStamp = stamp => {
  const [a, b, file] = stamp.split('|');
  return [b, a, file].join('|');
};

/** One outstanding preview per conversation. A restart forgets previews,
 * never a move. A journal with an incomplete attempt blocks another try. */
export function fileMoveDesk({ documents = path.join(os.homedir(), 'Documents'), records = path.join(secretsFolder(), 'file-moves'),
  run = windowsBatch, clock = Date.now } = {}) {
  const previews = new Map();
  let busy = false;
  const record = (file, data) => appendFileSync(file, JSON.stringify({ at: clock(), ...data }) + '\n', { mode: 0o600, flush: true });

  async function request(body, config, session, message, notify) {
    if (busy) throw wait();
    const { id, action, n } = body;
    const project = config.projects?.[session?.project];
    const clone = project?.local_clone;
    const hash = message?.kind === 'say' && message.text?.match(/(?:^|\n)\[file-moves:([a-f0-9]{64})\]\s*$/)?.[1];
    if (!session || !hash || message.n !== n || !Number.isSafeInteger(n) || n < 0 || typeof id !== 'string' || session.id !== id ||
        session.mode !== 'app' || !session.work || session.work.tree || project?.deliver !== 'local' || !clone ||
        session.cwd !== clone || path.dirname(clone) !== documents || !['preview', 'apply'].includes(action)) throw invalid();

    const key = digest(JSON.stringify([id, session.project, hash]));
    const journal = path.join(records, key + '.jsonl');
    const past = history(journal);
    if (past?.undo) {
      if (action === 'apply') throw stale();
      return { done: true };
    }
    const undo = !!past;
    if (!undo && session.status !== 'open') throw stale();
    const list = undo ? { folder: past.folder, moves: past.moves.map(({ from, to }) => ({ from: to, to: from })) } : proposal(clone, hash);
    const excluded = [ROOT, DATA, records, ...Object.values(config.projects).map(p => p.local_clone).filter(Boolean)];
    const { root, moves } = checkedList(list, documents, excluded);
    const expected = undo ? past.stamps.map(reverseStamp) : null;
    for (const [k, v] of previews) if (v.until <= clock()) previews.delete(k);
    const pending = previews.get(id);
    previews.delete(id);
    busy = true;
    try {
      if (action === 'preview') {
        const stamps = await run(root, moves);
        if (stamps.length !== moves.length) throw invalid();
        const rows = moves.map((row, i) => ({ ...row, conflict: stamps[i] === 'occupied' ? 'occupied'
          : !STAMP.test(stamps[i]) ? 'unavailable' : expected && expected[i] !== stamps[i] ? 'changed' : null }));
        const conflicts = rows.filter(row => row.conflict).length;
        const token = conflicts ? null : randomBytes(24).toString('hex');
        if (token) previews.set(id, { key, token, undo, n, root, scope: digest(JSON.stringify(moves)), stamps, until: clock() + 10 * 60_000 });
        return { token, root, rows, conflicts, undo };
      }
      if (!pending || pending.key !== key || pending.token !== body.token || pending.undo !== undo ||
          pending.n !== n || pending.root !== root || pending.scope !== digest(JSON.stringify(moves))) throw stale();
      // The private record has the entire inverse before the first rename.
      // No paths or tokens in the public state, the logs or the agent's note.
      ensureDir(records);
      const { stamps } = pending;
      record(journal, { id, project: session.project, folder: list.folder, undo, moves, stamps });
      const [result] = await run(root, moves, stamps);
      record(journal, { result });
      if (result !== 'verified') {
        if (result === 'changed') throw new Error(t('A file or folder changed or is busy. Nothing moved. Ask for a new list.'));
        if (result === 'restored') throw new Error(t('The move failed. All files moved by this attempt were put back.'));
        throw inspect();
      }
      const text = undo ? t('Batch undone. Chiefmate restored and checked {count} {count:file|files}.', { count: moves.length })
        : t('Batch complete. Chiefmate moved and checked {count} {count:file|files}. Reopen the preview to undo.', { count: moves.length });
      try {
        notify(text);
      } catch {
        // The local record and the owner's result are authoritative even if
        // the conversation can no longer accept a note.
      }
      return { text };
    } finally {
      busy = false;
    }
  }
  return { request, busy: () => busy };
}
