// The deliveries: the studies, documents, reports and results the crew delivered, one list per project and an
// overview, each opening in the file viewer (src/files.mjs). Two sources, both read from the owner's local copies only:
// the main file each finished run delivered (from its branch's changed files) and the project's study folders
// ("deliveries": { "folders": [...] }). Runs delivered as a pull request or a local branch with no such file, and the
// scheduled missions' results, are entries too (type pr, branch, routine). Each entry carries a brief: 2 to 4 short
// lines in the owner's language (what it is, its conclusion or result, whether it needs the owner), made once per
// version of its content and kept; a quick model's better one comes later in the background (briefTick). Each one also
// carries its before and after files (compareOf), as does its run's page, and whether it is set aside from the list the
// owner sees by default (setAside: settled or internal work, a hibernating project's). Nothing here
// writes in a project's folder or its git (read-only git commands, no fetch, no network): the picks, the briefs and
// what the owner read stay in data/deliveries.json.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadAgents, loadConfig, projectCrew } from './config.mjs';
import { generateDeliveryBrief, quickModel } from './digest.mjs';
import { blockedName, blockedPlaces, checkPath, compareKind, kindOf, newestCopy, runFiles, viewerRoots } from './files.mjs';
import { chiefmateProject } from './gaps.mjs';
import { t } from './i18n.mjs';
import { decodeText, parseCsv, readXlsx } from './sheets.mjs';
import { listRuns, readRun } from './store.mjs';
import { archivedProjects, LEGACY_KEYS } from './standing.mjs';
import { clip, DATA, now, readJson, WORKSPACES, writeJson } from './util.mjs';

export const KINDS = ['markdown', 'table', 'pdf'];
export const MAX_RUNS = 200; // the finished runs a first build looks at
export const MAX_DAYS = 90; // ... within these days
const MAX_PICKS = 1000; // the runs whose picks are kept
const MAX_COMPANIONS = 8;
const FOLDER_DEPTH = 4; // the subfolders a study folder is read down to
const FOLDER_FILES = 300; // the files of a project's study folders
const SUMMARY_MAX = 140;
const MD_HEAD = 64 * 1024; // the part of a markdown read for its title and summary
const TABLE_MAX = 5 * 1024 ** 2; // the largest table summarized
const CACHE_MS = 30_000;
const MD_FULL = 512 * 1024; // the part of a markdown read for its conclusion and its version
const PDF_HASHED = 1024 ** 2; // the part of a PDF its version is taken from (with its size)
const LINE_MAX = 180; // a brief's line
const BRIEF_FORMAT = 1; // a change in how briefs are made makes them again
export const BRIEF_PER_TICK = 2; // the quick model's briefs a minute (briefTick)
export const BRIEF_PER_DAY = 60; // ... and a day
const BRIEF_KEEP = 300; // the briefs kept of entries no longer in the list
const windows = process.platform === 'win32';
const fold = s => (windows ? String(s).toLowerCase() : String(s));
const sha = s => createHash('sha1').update(s).digest('hex').slice(0, 16);

const storeFile = data => path.join(data, 'deliveries.json');
const obj = x => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
/** data/deliveries.json: { runs (the picks), read, briefs, kindsSince, briefDay }, whatever else it has kept as it is. */
const readStore = data => {
  const s = obj(readJson(storeFile(data), null));
  return { ...s, runs: obj(s.runs), read: obj(s.read), briefs: obj(s.briefs) };
};
/** Changes the store as it is on disk now (the owner or a build may have written meanwhile). */
const patchStore = (data, change) => {
  const s = readStore(data);
  change(s);
  writeJson(storeFile(data), s);
  return s;
};

/** An entry's stable key, from its project and path. */
export const deliveryKey = (project, rel) => createHash('sha1').update(`${project}\0${rel}`).digest('hex').slice(0, 16);
export const validKey = key => typeof key === 'string' && /^[0-9a-f]{16}$/.test(key);

// ---------- Which changed files are deliveries ----------

const META_AT_ROOT = /^(readme|changelog|changes|license|licence|copying|contributing|code_of_conduct|security|notice|authors)(\.[^/]*)?$/i;
const META_ANYWHERE = /^(agents|claude|gemini|copilot-instructions)\.md$/i;
// Code, tests and dependencies: their documents are the code's, not deliveries.
const CODE_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', 'out', 'target', 'coverage', 'src', 'lib', 'test', 'tests', '__tests__', 'spec', 'fixtures',
  'scripts', 'bin', 'packages', 'venv', '__pycache__', 'site-packages', 'bower_components']);

/** A repository's own files: the README, changelog and license at its root, and the agents' instruction files. */
export const metaFile = rel => {
  const parts = rel.split('/');
  return (parts.length === 1 && META_AT_ROOT.test(parts[0])) || META_ANYWHERE.test(parts.at(-1));
};

/** Inside a code, test or dependency folder, or a hidden one. */
export const codePath = rel => rel.split('/').slice(0, -1).some(p => p.startsWith('.') || CODE_DIRS.has(p.toLowerCase()));

/** The files of a run that may be deliveries: added or changed markdown, tables and PDFs, out of code and meta files. */
export function runCandidates(files) {
  return (files ?? []).filter(f => ['A', 'M'].includes(f.status) && KINDS.includes(f.kind ?? kindOf(path.posix.basename(f.file)))
    && !metaFile(f.file) && !codePath(f.file) && !f.file.split('/').some(blockedName))
    .map(f => ({ file: f.file, status: f.status, kind: f.kind ?? kindOf(path.posix.basename(f.file)) }));
}

/**
 * A run's deliveries among its candidates: an added file counts; a changed one only when it is already a delivery
 * ("known", an earlier run's) or inside a study folder ("inFolder"). The main one first (an added markdown before an
 * added table, a PDF, then the changed ones; a study folder's, a shallower one), its companions after.
 */
export function pickDeliveries(candidates, { known = () => false, inFolder = () => false } = {}) {
  const accepted = candidates.filter(c => c.status === 'A' || known(c.file) || inFolder(c.file));
  const rank = c => (c.status === 'A' ? 0 : 3) + KINDS.indexOf(c.kind);
  accepted.sort((a, b) => rank(a) - rank(b) || Number(inFolder(b.file)) - Number(inFolder(a.file))
    || a.file.split('/').length - b.file.split('/').length || a.file.localeCompare(b.file));
  return accepted.length ? { main: accepted[0], companions: accepted.slice(1) } : null;
}

// ---------- Before and after ----------

export const MAX_COMPARE = 6; // the before and after files of an entry
const README = /^(readme|index)\.(md|markdown)$/i;
const CAPTURE = /\.(png|jpe?g|gif|webp|avif)$/i;
const BEFORE_SHOT = /^(before|antes)(?![a-z])/i;
const AFTER_SHOT = /^(after|depois)(?![a-z])/i;

/**
 * The before and after files among a list of files ({ file, status }, relative, "/" between folders): a file named so
 * (before-after.html, antes-depois.pdf..., src/files.mjs compareKind), and a README (or index.md) whose folder has
 * captures named before* and after* (antes*, depois*), as a design review's. Not in code, test or hidden folders, not
 * deleted; a name with ":" or a protected part never counts. Pages first, then PDFs, then the READMEs; at most
 * MAX_COMPARE: [{ file, kind: 'html' | 'pdf' | 'md' }].
 */
export function compareOf(files) {
  const live = (files ?? []).filter(f => f?.file && f.status !== 'D' && !String(f.file).includes(':') && !String(f.file).includes('\0'))
    .map(f => String(f.file).replace(/\\/g, '/'))
    .filter(f => !codePath(f) && !f.split('/').some(p => !p || p === '..' || blockedName(p)));
  const shots = new Map(); // folder -> { before, after }
  for (const f of live) {
    const name = path.posix.basename(f);
    if (!CAPTURE.test(name)) continue;
    const s = shots.get(path.posix.dirname(f)) ?? shots.set(path.posix.dirname(f), { before: false, after: false }).get(path.posix.dirname(f));
    if (BEFORE_SHOT.test(name)) s.before = true;
    if (AFTER_SHOT.test(name)) s.after = true;
  }
  const found = new Map();
  for (const f of live) {
    const name = path.posix.basename(f);
    const kind = compareKind(name) ?? (README.test(name) && shots.get(path.posix.dirname(f))?.before && shots.get(path.posix.dirname(f))?.after ? 'md' : null);
    if (kind && !found.has(f)) found.set(f, kind);
  }
  const rank = { html: 0, pdf: 1, md: 2 };
  return [...found].map(([file, kind]) => ({ file, kind }))
    .sort((a, b) => rank[a.kind] - rank[b.kind] || b.file.localeCompare(a.file))
    .slice(0, MAX_COMPARE);
}

/** The before and after files next to a file on the disk (its folder's), relative to "base". */
function compareNear(real, base) {
  const dir = path.dirname(real);
  const rel = path.relative(base, dir).split(path.sep).join('/');
  return compareOf(dirents(dir).filter(e => e.isFile()).map(e => ({ file: rel ? `${rel}/${e.name}` : e.name, status: 'A' })));
}

// ---------- Study folders ----------

/** The valid study folders of a project's settings: relative paths, `*` within one segment, no `..`. */
export function studyFolders(project) {
  return [project?.deliveries?.folders ?? []].flat()
    .filter(x => typeof x === 'string')
    .map(x => x.trim().replace(/\\/g, '/').replace(/^\.\/+/, '').replace(/^\/+|\/+$/g, ''))
    .filter(x => x && !/^[a-z]:/i.test(x) && !x.includes('**') && !x.includes('\0') && x.split('/').every(p => p && p !== '.' && p !== '..'));
}

const escape = s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const segmentRe = seg => new RegExp(`^${seg.split('*').map(escape).join('[^/]*')}$`, windows ? 'i' : '');

/** Whether a relative path is inside one of these study folders. */
export function folderTest(folders) {
  const res = folders.map(f => new RegExp(`^${f.split('/').map(seg => seg.split('*').map(escape).join('[^/]*')).join('/')}/`, windows ? 'i' : ''));
  return rel => res.some(re => re.test(rel));
}

const statOf = p => {
  try {
    return statSync(p);
  } catch {
    return null;
  }
};
const dirents = dir => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** The folders a study folder's pattern matches in a copy (at most 50). */
export function expandFolder(dir, folder) {
  let current = [dir];
  for (const seg of folder.split('/')) {
    const next = [];
    for (const d of current) {
      if (seg.includes('*')) {
        const re = segmentRe(seg);
        for (const e of dirents(d)) if (e.isDirectory() && !blockedName(e.name) && re.test(e.name)) next.push(path.join(d, e.name));
      } else if (!blockedName(seg) && statOf(path.join(d, seg))?.isDirectory()) next.push(path.join(d, seg));
    }
    current = next.slice(0, 50);
  }
  return current;
}

/** The delivery files inside a folder, down to FOLDER_DEPTH subfolders: relative paths to "base", at most "max". */
export function folderFiles(folder, base, max = FOLDER_FILES) {
  const found = [];
  const walk = (dir, depth) => {
    for (const e of dirents(dir).sort((a, b) => a.name.localeCompare(b.name))) {
      if (found.length >= max) return;
      if (blockedName(e.name) || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < FOLDER_DEPTH && !CODE_DIRS.has(e.name.toLowerCase())) walk(full, depth + 1);
      } else if (e.isFile() && KINDS.includes(kindOf(e.name))) found.push(path.relative(base, full).split(path.sep).join('/'));
    }
  };
  walk(folder, 0);
  return found;
}

// ---------- Title and summary ----------

/** Clipped to one line of about 140 characters, at a word. */
export function oneLine(text, max = SUMMARY_MAX) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[\s,;:.–-]+$/, '')}…`;
}

/** Markdown's inline marks taken out: images, links (their text kept), code, emphasis, tags. */
const plain = s => String(s)
  .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
  .replace(/<(https?:[^>]+)>/g, '$1')
  .replace(/<[^>]+>/g, '')
  .replace(/`([^`]*)`/g, '$1')
  .replace(/(\*\*|__)(.+?)\1/g, '$2')
  .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?!\w)/g, '$1$2')
  .replace(/(^|[^\w])_(?!\s)(.+?)_(?!\w)/g, '$1$2')
  .replace(/~~(.+?)~~/g, '$1')
  .replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1')
  .replace(/\s+/g, ' ')
  .trim();

const LIST_ITEM = /^(?:[-*+]|\d+[.)])\s+/;

/**
 * A markdown's title (its first heading, # or underlined) and summary (its first paragraph, a list's items when there
 * is no paragraph), past front matter, code blocks, comments, tables, rules and lone images.
 */
export function markdownFacts(text) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/);
  let i = 0;
  if (/^---\s*$/.test(lines[0] ?? '')) {
    const end = lines.findIndex((l, n) => n > 0 && /^(---|\.\.\.)\s*$/.test(l));
    if (end > 0) i = end + 1;
  }
  let title = null;
  let summary = null;
  let list = null;
  let para = [];
  let fence = null;
  let comment = false;
  const endPara = () => {
    if (!para.length) return;
    if (LIST_ITEM.test(para[0])) list ??= plain(para.map(l => l.replace(LIST_ITEM, '')).join('; '));
    else summary ??= plain(para.join(' ')) || null;
    para = [];
  };
  for (let n = 0; i < lines.length && n < 2000 && !(title && summary); i++, n++) {
    const line = lines[i].trim();
    if (fence) {
      if (line.startsWith(fence)) fence = null;
      continue;
    }
    if (comment) {
      if (line.includes('-->')) comment = false;
      continue;
    }
    const f = line.match(/^(`{3,}|~{3,})/);
    if (f) {
      endPara();
      fence = f[1];
      continue;
    }
    if (line.startsWith('<!--')) {
      endPara();
      if (!line.includes('-->')) comment = true;
      continue;
    }
    const h = line.match(/^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/);
    if (h) {
      endPara();
      if (!title && plain(h[1])) title = plain(h[1]);
      continue;
    }
    if (para.length === 1 && !LIST_ITEM.test(para[0]) && /^(=+|-+)$/.test(line)) {
      if (!title) title = plain(para[0]) || null;
      para = [];
      continue;
    }
    if (!line || line.startsWith('|') || /^([-*_])(\s*\1){2,}$/.test(line) || /^!\[[^\]]*\]\([^)]*\)$/.test(line) || /^<\/?[a-z][^>]*>$/i.test(line)) {
      endPara();
      continue;
    }
    para.push(line.replace(/^>\s?/, ''));
  }
  endPara();
  const text_ = summary ?? list;
  return { title: title ? oneLine(title, 120) : null, summary: text_ ? oneLine(text_) : null };
}

/** A file's name, readable: no extension, dashes and underscores as spaces (a date's kept), the first letter upper. */
export function readableName(file) {
  const base = path.posix.basename(String(file)).replace(/\.[^.]+$/, '');
  const words = base.replace(/(?<!\d)[-_]+|[-_]+(?!\d)/g, ' ').replace(/\s+/g, ' ').trim() || base;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A table's summary: its rows (past the header) and columns, with the first columns' names. */
export function tableSummary(rows, total = rows.length) {
  const header = (rows[0] ?? []).map(c => String(c ?? '').trim());
  const columns = Math.max(0, ...rows.slice(0, 50).map(r => r.length));
  if (!columns) return null;
  const names = header.filter(Boolean);
  const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? ', …' : '');
  return oneLine(t('{rows} {rows:row|rows} and {columns} {columns:column|columns}: {names}', { rows: Math.max(0, total - 1), columns, names: shown || '-' }));
}

/**
 * The title, summary and conclusion of a file's bytes, by its kind, and their version (a hash of the bytes):
 * { title, summary, conclusion, hash } (null when there is none).
 */
export function fileFacts(name, kind, bytes) {
  const hash = sha(bytes);
  try {
    if (kind === 'markdown') return { ...markdownFacts(decodeText(bytes.subarray(0, MD_HEAD))), conclusion: conclusionOf(decodeText(bytes.subarray(0, MD_FULL))), hash };
    if (kind === 'table' && bytes.length <= TABLE_MAX) {
      const ext = path.extname(name).slice(1).toLowerCase();
      const table = ext === 'xlsx' || ext === 'xlsm' ? readXlsx(bytes, { maxRows: 50 }) : parseCsv(decodeText(bytes), { delimiter: ext === 'tsv' ? '\t' : null, maxRows: 50 });
      return { title: null, summary: tableSummary(table.rows, table.total), conclusion: null, hash };
    }
  } catch {
    // an unreadable file keeps the fallbacks
  }
  return { title: null, summary: null, conclusion: null, hash };
}

// ---------- The brief ----------

// The sections whose first paragraph is a study's conclusion (rank 0) or its summary (rank 1), in English and Portuguese.
const CONCLUSION_HEAD = /^(?:conclus(?:ão|ões|ao|oes|ion|ions)|recomenda(?:ção|ções|cao|coes)|recommendations?|veredito|verdict|parecer|considera(?:ções|coes) finais|bottom line|final thoughts|decis(?:ão|ao)|decision)(?![\p{L}\d])/iu;
const SUMMARY_HEAD = /^(?:tl;?\s?dr|resumo|s[ií]ntese|summary|executive summary|em resumo|in short|overview)(?![\p{L}\d])/iu;
const headName = s => plain(s).replace(/^[^\p{L}\d]+/u, '').replace(/^\d+(?:\.\d+)*[.)]?\s*/, '');
const rankOf = name => (CONCLUSION_HEAD.test(headName(name)) ? 0 : SUMMARY_HEAD.test(headName(name)) ? 1 : null);
/** A text's first sentence (two when the first is short), on one line. */
const sentences = (text, max = LINE_MAX - 20) => {
  const flat = plain(text);
  const all = flat.match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? [flat];
  const first = all[0].trim();
  return oneLine(first.length < 80 && all[1] ? `${first} ${all[1].trim()}` : first, max);
};

/**
 * A study's or report's conclusion: the first paragraph (or first list items) of its Conclusion, Recommendation,
 * Verdict... section, else of its TL;DR, Summary, Synthesis... one, or a line that starts with such a label
 * ("**Conclusão:** ..."). The document's title (its first heading, # alone) never counts. null when it has none.
 */
export function conclusionOf(text) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/);
  let fence = null;
  let first = true;
  let best = null; // { rank, text }
  let section = null; // { level, rank, para }
  const take = (rank, raw) => {
    const s = raw && sentences(raw);
    if (s && (!best || rank < best.rank)) best = { rank, text: s };
  };
  const close = () => {
    if (section?.para.length) {
      // a paragraph, then the list it introduces ("We recommend:" and its items)
      const items = section.para.filter(l => LIST_ITEM.test(l)).map(l => plain(l.replace(LIST_ITEM, '')).replace(/[.;]$/, ''));
      take(section.rank, [section.para.filter(l => !LIST_ITEM.test(l)).join(' '), items.join('; ')].filter(Boolean).join(' '));
    }
    section = null;
  };
  for (let i = 0; i < lines.length && i < 20_000 && best?.rank !== 0; i++) {
    const line = lines[i].trim();
    if (fence) {
      if (line.startsWith(fence)) fence = null;
      continue;
    }
    const f = line.match(/^(`{3,}|~{3,})/);
    if (f) {
      if (section?.para.length) close();
      fence = f[1];
      continue;
    }
    const h = line.match(/^(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/);
    if (h) {
      const level = h[1].length;
      // a deeper heading right under the section's own is still in it
      if (section && (level <= section.level || section.para.length)) close();
      const title = first && level === 1;
      first = false;
      const rank = title ? null : rankOf(h[2]);
      if (rank != null && !section) section = { level, rank, para: [] };
      continue;
    }
    if (!section) {
      const label = plain(line.replace(/^>\s?/, '').replace(LIST_ITEM, '')).match(/^([^:–—]{2,40}?)\s*[:–—]\s*(.{12,})$/);
      if (label && rankOf(label[1]) != null) take(rankOf(label[1]), label[2]);
      continue;
    }
    if (!line || line.startsWith('|') || line.startsWith('<') || /^!\[/.test(line) || /^([-*_])(\s*\1){2,}$/.test(line)) {
      if (section.para.length && !/:$/.test(section.para.at(-1))) close(); // "We recommend:" goes on into its list
      continue;
    }
    section.para.push(line.replace(/^>\s?/, ''));
    if (section.para.filter(l => LIST_ITEM.test(l)).length >= 3) close(); // a list's first three items
  }
  close();
  return best?.text ?? null;
}

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Whether a line says no more than another (the same words, or one inside the other of about the same length). */
const repeats = (a, b) => {
  const [short, long] = [norm(a), norm(b)].sort((x, y) => x.length - y.length);
  return !!short && (short === long || (short.length >= long.length * 0.7 && long.includes(short)));
};

/**
 * A delivery's brief: { lines (1 to 4 short lines, the owner's language), needs (what the owner must do, or null),
 * source ('model', 'file', 'report' or 'basic'), weak (no result line: the quick model may make a better one) }.
 * From, in order: the quick model's ("model": { what, result, needs }); the file's own summary and conclusion; the
 * run's final summary ("outcome", the final review's or the quick model's); the run's summary; a line that always reads.
 */
export function composeBrief({ type = 'file', title = '', summary = null, conclusion = null, outcome = null, runSummary = null, model = null, lang = 'en' } = {}) {
  const lines = [];
  const push = text => {
    const s = text ? oneLine(text, LINE_MAX) : '';
    if (!s || repeats(s, title) || lines.some(l => repeats(l, s))) return false;
    lines.push(s);
    return true;
  };
  const done = outcome?.done?.length ? outcome.done.slice(0, 2).join('; ') : null;
  let source = 'basic';
  if (model) {
    push(model.what);
    source = 'model';
  } else {
    if (summary && push(summary)) source = 'file';
    // a file says what it is itself; what its run did, only when it does not
    if (done && (type !== 'file' || !lines.length) && push(done) && source === 'basic') source = 'report';
    if (!lines.length) push(runSummary);
  }
  const result = model ? model.result : conclusion ? t('Conclusion: {text}', { text: conclusion }, lang) : outcome?.change || null;
  const hasResult = !!result && push(result);
  if (hasResult && !model) source = conclusion ? 'file' : 'report';
  const needs = (model ? model.needs : outcome?.needs) || null;
  if (model || outcome) {
    const none = ['pr', 'branch'].includes(type) ? t('Nothing to do besides reviewing it.', {}, lang) : t("Doesn't need you.", {}, lang);
    push(needs ? t('Needs you: {what}', { what: needs }, lang) : none);
  }
  while (lines.length > 4) lines.splice(1, 1); // the second line about what it is goes first
  if (!lines.length) lines.push(t('No summary yet: open it to see the details.', {}, lang));
  return { lines, needs, source, weak: !hasResult || lines.length < 2 };
}

/** A brief's version: what it is made from (the file's content, the run and its final summary, the language). */
export const briefVersion = ({ type, hash = null, run = null, outcome = null, lang = 'en' }) => sha(JSON.stringify([BRIEF_FORMAT, type, hash, run?.id ?? null, run?.outcome ?? outcome ?? null, lang]));

// ---------- Read-only git ----------

/** A read-only git command: no optional locks, so not even git's index is rewritten. */
function git(dir, args, { buffer = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile('git', ['--no-optional-locks', '-c', 'core.quotepath=false', ...args], {
      cwd: dir, encoding: buffer ? 'buffer' : 'utf8', maxBuffer: 64 * 1024 ** 2, windowsHide: true, timeout: 20_000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
  });
}

const dateCache = new Map(); // dir -> { head, dates: Map(rel -> ISO date | null) }

/** The last commit date of each path in a copy (its checked-out branch), or null for one never committed. */
export async function commitDates(dir, rels) {
  const head = (await git(dir, ['rev-parse', '--verify', '--quiet', 'HEAD']).catch(() => '')).trim();
  if (!head) return new Map();
  let memo = dateCache.get(dir);
  if (memo?.head !== head) dateCache.set(dir, (memo = { head, dates: new Map() }));
  const missing = [...new Set(rels)].filter(r => !memo.dates.has(r));
  for (let i = 0; i < missing.length; i += 80) {
    const chunk = missing.slice(i, i + 80);
    const out = await git(dir, ['log', '--format=@@%cI', '--name-only', '--no-renames', 'HEAD', '--', ...chunk.map(r => `:(literal)${r}`)]).catch(() => '');
    let date = null;
    for (const line of out.split(/\r?\n/)) {
      if (line.startsWith('@@')) date = line.slice(2).trim();
      else if (line && date && chunk.includes(line) && !memo.dates.has(line)) memo.dates.set(line, new Date(date).toISOString());
    }
    for (const r of chunk) if (!memo.dates.has(r)) memo.dates.set(r, null);
  }
  return new Map(rels.map(r => [r, memo.dates.get(r) ?? null]));
}

// ---------- The index ----------

/**
 * The copies of a project a delivery is read from: your clone, a reference library that is the project's own
 * repository, then the crew's working copy (projectPlaces' order, without the libraries the project only reads).
 */
export function deliveryPlaces(config, project, roots, { workspaces = WORKSPACES } = {}) {
  const own = roots.filter(r => r.project === project).map(r => ({ dir: r.real, kind: r.kind, label: r.label, project }));
  const repo = config?.projects?.[project]?.repository;
  const libraries = Object.entries(config?.library ?? {}).filter(([, l]) => repo && l?.repository === repo)
    .map(([id, l]) => ({ dir: path.join(workspaces, '.library', id), kind: 'library', label: l.name ?? id, project }))
    .filter(p => statOf(p.dir)?.isDirectory());
  const rank = { clone: 0, library: 1, workspace: 2 };
  return [...own, ...libraries].sort((a, b) => (rank[a.kind] ?? 3) - (rank[b.kind] ?? 3));
}

/** Who made a run's work: its crew's members by name (not the manager, nor the team lead's plan and reviews). */
function makers(run, nameOf) { // names for the text, ids for their portraits
  const steps = (run.steps ?? []).filter(s => s.agent && s.agent !== 'manager' && !['pending', 'skipped'].includes(s.status));
  const crew = steps.filter(s => !['plan', 'review'].includes(s.role));
  return { by: [...new Set((crew.length ? crew : steps).map(s => nameOf(run.project, s.agent)))], agents: [...new Set((crew.length ? crew : steps).map(s => s.agent))] };
}

const factsCache = new Map(); // real path -> { stamp, facts }

/** The first "size" bytes of a file. */
function head(real, size) {
  const fd = openSync(real, 'r');
  try {
    const buf = Buffer.alloc(size);
    return buf.subarray(0, readSync(fd, buf, 0, buf.length, 0));
  } finally {
    closeSync(fd);
  }
}

/** A file's facts on disk (fileFacts), read again only when its date or size changed; a PDF's version is its first MB and size. */
function diskFacts(real, kind) {
  const s = statOf(real);
  if (!s) return { title: null, summary: null, conclusion: null, hash: null };
  const stamp = `${s.mtimeMs}:${s.size}`;
  const hit = factsCache.get(real);
  if (hit?.stamp === stamp) return hit.facts;
  let facts = { title: null, summary: null, conclusion: null, hash: null };
  try {
    if (kind === 'markdown') facts = fileFacts(path.basename(real), kind, head(real, Math.min(MD_FULL, s.size)));
    else if (kind === 'table' && s.size <= TABLE_MAX) facts = fileFacts(path.basename(real), kind, readFileSync(real));
    else facts.hash = sha(`${s.size}\0${sha(head(real, Math.min(PDF_HASHED, s.size)))}`);
  } catch {
    // unreadable now: no facts, tried again once it changes
  }
  factsCache.set(real, { stamp, facts });
  return facts;
}

/**
 * A run's picks: its candidates, with each one's title, summary, conclusion and version read from its branch now (a
 * done run doesn't change), and its before and after files (compareOf).
 */
async function pickRun(run, config, filesOf) {
  const list = await filesOf(run, config).catch(() => null);
  if (!list?.available) return { at: now(), candidates: [], compare: [] };
  const candidates = runCandidates(list.files);
  const compare = compareOf(list.files);
  for (const c of candidates.slice(0, MAX_COMPANIONS + 1)) {
    if (c.kind === 'pdf' || !list.dir) continue;
    const bytes = await git(list.dir, ['cat-file', 'blob', `${list.branch}:${c.file}`], { buffer: true }).catch(() => null);
    if (bytes) Object.assign(c, fileFacts(c.file, c.kind, bytes));
  }
  return { at: now(), candidates, compare };
}

const ago = iso => Date.now() - (Date.parse(iso ?? '') || 0);
const later = (a, b) => (!a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b);

/** A run's delivery type when it delivered no file: a mission's result, a pull request or a local branch (null: none). */
export const runType = run => (run.kind === 'mission' ? 'routine' : run.pullRequest ? 'pr' : run.delivered ? 'branch' : null);

/**
 * Where an entry leads: { file (the viewer's ref of its main file), pr (the pull request's address), run (its run's
 * id), page (the run's page in the app), branch and branchAt (a branch delivered locally, and the folder it is in) };
 * each null when it has none.
 */
export const linksOf = (ref, run) => ({
  file: ref ?? null, pr: run?.pullRequest ?? null, run: run?.id ?? null, page: run ? `#log/${encodeURIComponent(run.id)}` : null,
  branch: run && !run.pullRequest && run.delivered ? run.branch ?? null : null, branchAt: run && !run.pullRequest ? run.delivered ?? null : null,
});

/** Whether a run's pull request or branch was merged ('merged'), still waits for the owner ('waiting'), or neither (null). */
export const runState = run => (!run || !(run.pullRequest || run.delivered) ? null : run.merged ? 'merged' : 'waiting');

/**
 * The before and after files ("rels", compareOf's) as the app opens them: [{ name, kind, path, ref }], "ref" the
 * viewer's reference, { path } of the newest copy on the disk, else { run, file } while the run's branch has it.
 */
async function compareItems(rels, run, { config, roots, blocked, places, filesOf }) {
  const items = [];
  for (const c of rels ?? []) {
    if (items.length >= MAX_COMPARE) break;
    let copy = null;
    try {
      copy = newestCopy(c.file, places, roots, blocked);
    } catch {
      continue; // protected or outside: never offered
    }
    const item = { name: path.posix.basename(c.file), kind: c.kind, path: c.file };
    if (copy) items.push({ ...item, ref: { path: copy.real } });
    else if (run) {
      const list = await filesOf(run, config).catch(() => null);
      if (list?.available && list.files.some(f => f.file === c.file && f.status !== 'D')) items.push({ ...item, ref: { run: run.id, file: c.file } });
    }
  }
  return items;
}

/**
 * Builds the deliveries' index: { at, entries } (entries newest first, without the owner's read state). New runs are
 * picked once (the latest MAX_RUNS finished in MAX_DAYS days, on a first build) and kept in data/deliveries.json, as is
 * each entry's brief (made again only when its version changes); with "save" false (the command line without the
 * server), nothing is written.
 */
export async function buildIndex({
  config = loadConfig(), runs = listRuns(), data = DATA, workspaces = WORKSPACES, filesOf = runFiles, nameOf = null, save = true,
} = {}) {
  const store = readStore(data);
  const projects = config.projects ?? {};
  const roots = viewerRoots(config, { workspaces });
  const blocked = blockedPlaces();
  let names = nameOf;
  if (!names) {
    const agents = loadAgents(config);
    const crews = new Map();
    names = (project, id) => {
      if (!crews.has(project)) crews.set(project, projectCrew(config, project, agents));
      return t(crews.get(project)[id]?.name ?? agents[id]?.name ?? id);
    };
  }
  // The runs to pick: done, not discarded, of a known project; never picked before.
  const done = runs.filter(r => r.status === 'done' && !r.discarded && projects[r.project]);
  const fresh = done.filter(r => !store.runs[r.id] && ago(r.ended ?? r.created) <= MAX_DAYS * 864e5).slice(0, MAX_RUNS);
  const picks = {};
  for (let i = 0; i < fresh.length; i += 4) {
    await Promise.all(fresh.slice(i, i + 4).map(async r => {
      picks[r.id] = await pickRun(r, config, filesOf);
    }));
  }
  // Picks kept from before the before and after files were: their list is read once, and kept.
  const older = done.filter(r => store.runs[r.id] && !Array.isArray(store.runs[r.id].compare) && ago(r.ended ?? r.created) <= MAX_DAYS * 864e5).slice(0, MAX_RUNS);
  for (let i = 0; i < older.length; i += 4) {
    await Promise.all(older.slice(i, i + 4).map(async r => {
      const list = await filesOf(r, config).catch(() => null);
      picks[r.id] = { ...store.runs[r.id], compare: list?.available ? compareOf(list.files) : [] };
    }));
  }
  const picked = id => picks[id] ?? store.runs[id];

  const entries = new Map(); // project \0 rel -> entry
  const companionOf = new Set();
  const tests = Object.fromEntries(Object.keys(projects).map(id => [id, folderTest(studyFolders(projects[id]))]));
  const known = new Set();
  // Oldest first: a later run's change moves an entry's date forward and keeps its own facts.
  for (const run of [...done].reverse()) {
    const pick = picked(run.id);
    if (!pick?.candidates?.length) continue;
    const id = run.project;
    const chosen = pickDeliveries(pick.candidates.map(c => ({ ...c })), { known: f => known.has(fold(`${id}\0${f}`)), inFolder: tests[id] });
    if (!chosen) continue;
    for (const c of [chosen.main, ...chosen.companions]) known.add(fold(`${id}\0${c.file}`));
    const k = `${id}\0${chosen.main.file}`;
    const entry = entries.get(k) ?? { project: id, path: chosen.main.file, kind: chosen.main.kind, source: 'run' };
    Object.assign(entry, {
      run: run.id, runTitle: run.title ?? null, runSummary: run.summary ?? null, runEnded: run.ended ?? run.updated ?? null, runBranch: !!run.branch,
      ...makers(run, names), facts: { title: chosen.main.title ?? null, summary: chosen.main.summary ?? null },
      companions: chosen.companions.length ? chosen.companions.slice(0, MAX_COMPANIONS).map(c => ({ path: c.file, kind: c.kind })) : entry.companions ?? [],
      runRef: run,
    });
    entries.set(k, entry);
    for (const c of chosen.companions) companionOf.add(fold(`${id}\0${c.file}`));
  }
  // The study folders: in the first copy where each one is found.
  for (const [id, p] of Object.entries(projects)) {
    const folders = studyFolders(p);
    if (!folders.length) continue;
    const places = deliveryPlaces(config, id, roots, { workspaces });
    let count = 0;
    for (const folder of folders) {
      const place = places.find(pl => expandFolder(pl.dir, folder).length);
      if (!place) continue;
      for (const dir of expandFolder(place.dir, folder)) {
        for (const rel of folderFiles(dir, place.dir, FOLDER_FILES - count)) {
          count++;
          const k = `${id}\0${rel}`;
          if (entries.has(k)) entries.get(k).folder = true;
          else if (!companionOf.has(fold(k))) entries.set(k, { project: id, path: rel, kind: kindOf(rel), source: 'folder', folder: true, by: [], companions: [] });
        }
        if (count >= FOLDER_FILES) break;
      }
    }
  }

  // Where each one is: a copy on disk (newest), else the run's branch while it has it.
  const placesOf = new Map();
  const placesFor = id => placesOf.get(id) ?? placesOf.set(id, deliveryPlaces(config, id, roots, { workspaces })).get(id);
  const locate = (id, rel) => {
    try {
      return newestCopy(rel, placesFor(id), roots, blocked);
    } catch {
      return { refused: true };
    }
  };
  const onBranch = async (run, rel) => {
    const list = await filesOf(run, config).catch(() => null);
    return !!list?.available && list.files.some(f => f.file === rel && f.status !== 'D') ? list : null;
  };
  const compareOpts = id => ({ config, roots, blocked, places: placesFor(id), filesOf });
  const located = [];
  for (const e of entries.values()) {
    const copy = locate(e.project, e.path);
    if (copy?.refused) continue;
    if (copy) located.push({ e, copy });
    else if (e.runRef && e.runBranch) {
      const list = await onBranch(e.runRef, e.path);
      if (list) located.push({ e, copy: null, list });
    }
  }
  // Commit dates, one git call per copy (and per 80 paths).
  const byDir = new Map();
  for (const { copy } of located) {
    if (!copy) continue;
    const rel = path.relative(copy.from.dir, copy.real).split(path.sep).join('/');
    copy.rel = rel;
    if (!byDir.has(copy.from.dir)) byDir.set(copy.from.dir, []);
    byDir.get(copy.from.dir).push(rel);
  }
  const dates = new Map();
  for (const [dir, rels] of byDir) for (const [rel, date] of await commitDates(dir, rels)) dates.set(`${dir}\0${rel}`, date);

  // The briefs: the one kept while its version holds, else made now (no model here: briefTick's comes later).
  const lang = config.language || 'en';
  const made = {};
  const briefOf = async (key, version, inputs, more = null) => {
    const kept = store.briefs[key];
    if (kept?.version === version && Array.isArray(kept.lines) && kept.lines.length) return kept;
    made[key] = { ...composeBrief({ ...inputs, ...(more ? await more().catch(() => ({})) : {}), lang }), version, at: now() };
    return made[key];
  };

  const result = [];
  for (const { e, copy, list } of located) {
    let date = e.runEnded ?? null;
    let facts = e.facts ?? { title: null, summary: null };
    let ref = { run: e.run, file: e.path };
    if (copy) {
      ref = { path: copy.real };
      facts = diskFacts(copy.real, e.kind);
      date = later(dates.get(`${copy.from.dir}\0${copy.rel}`) ?? statOf(copy.real)?.mtime.toISOString() ?? null, date);
    }
    const companions = [];
    for (const c of e.companions ?? []) {
      const cc = locate(e.project, c.path);
      if (cc?.refused) continue;
      if (cc) companions.push({ path: c.path, name: path.posix.basename(c.path), kind: c.kind, ref: { path: cc.real } });
      else if (e.runRef && (await onBranch(e.runRef, c.path))) companions.push({ path: c.path, name: path.posix.basename(c.path), kind: c.kind, ref: { run: e.run, file: c.path } });
    }
    const key = deliveryKey(e.project, e.path);
    const title = facts.title || readableName(e.path) || e.runTitle || e.path;
    const run = e.runRef ?? null;
    // Only on the run's branch, picked before conclusions were kept: its content is read once, for the brief.
    const fromBranch = !copy && facts.conclusion === undefined && e.kind === 'markdown' && list?.dir
      ? async () => {
        const bytes = await git(list.dir, ['cat-file', 'blob', `${list.branch}:${e.path}`], { buffer: true });
        return { conclusion: fileFacts(e.path, e.kind, bytes).conclusion };
      }
      : null;
    // Its run's before and after files; a study folder's file, the ones in its own folder.
    const rels = [...(run ? picked(run.id)?.compare ?? [] : []), ...(copy && e.folder ? compareNear(copy.real, copy.from.dir) : [])]
      .filter((c, i, all) => all.findIndex(x => x.file === c.file) === i);
    const compare = await compareItems(rels, run, compareOpts(e.project));
    const brief = await briefOf(key, briefVersion({ type: 'file', hash: facts.hash ?? (copy ? null : `${e.run}:${e.path}`), run, lang }),
      { type: 'file', title, summary: facts.summary, conclusion: facts.conclusion ?? null, outcome: run?.outcome ?? null, runSummary: e.runSummary }, fromBranch);
    result.push({
      key, project: e.project, projectName: projects[e.project]?.name ?? e.project, path: e.path, name: path.posix.basename(e.path),
      title, summary: facts.summary || (e.run ? e.runSummary : null) || null,
      date, by: e.by ?? [], agents: e.agents ?? [], kind: e.kind, ref, run: e.run ?? null, runTitle: e.runTitle ?? null, source: e.source, folder: !!e.folder, companions,
      type: 'file', routine: run?.kind === 'mission', mission: run?.mission ?? null, brief, links: linksOf(ref, run), state: runState(run), compare,
    });
  }

  // The runs that delivered no such file: a pull request, a local branch, a mission's result (the latest of each mission
  // that changed nothing). A run some file entry stands for is that entry, with its pull request or branch among its links.
  const covered = new Set(result.map(e => e.run).filter(Boolean));
  const routines = new Set();
  const recent = done.filter(r => ago(r.ended ?? r.created) <= MAX_DAYS * 864e5).slice(0, MAX_RUNS);
  for (const run of recent) {
    const type = runType(run);
    if (!type || covered.has(run.id)) continue;
    const shipped = !!(run.pullRequest || run.delivered);
    if (!shipped) {
      const mission = `${run.project}\0${run.mission ?? run.title}`;
      if (routines.has(mission)) continue;
      routines.add(mission);
    }
    const key = deliveryKey(run.project, shipped ? `run:${run.id}` : `routine:${run.mission ?? run.title}`);
    const title = run.title || run.id;
    const brief = await briefOf(key, briefVersion({ type, run, lang }), { type, title, outcome: run.outcome ?? null, runSummary: run.summary ?? null });
    result.push({
      key, project: run.project, projectName: projects[run.project]?.name ?? run.project, path: null, name: null,
      title, summary: run.summary ? oneLine(run.summary) : null,
      date: run.ended ?? run.updated ?? null, ...makers(run, names), kind: null, ref: null, run: run.id, runTitle: run.title ?? null, source: 'run', folder: false, companions: [],
      type, routine: run.kind === 'mission', mission: run.mission ?? null, brief, links: linksOf(null, run), state: runState(run),
      compare: await compareItems(picked(run.id)?.compare, run, compareOpts(run.project)),
    });
  }
  result.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title));
  const marked = setAside(result, { config });

  // What changed, written once: the new picks, the new briefs and, the first time runs with no file are listed, those
  // that ended before it marked read (they were seen in Needs you; the list does not light up with all of them at once).
  const first = !store.kindsSince;
  if (save && (Object.keys(picks).length || Object.keys(made).length || first)) {
    const keys = new Set(result.map(e => e.key));
    patchStore(data, latest => {
      const all = { ...latest.runs, ...picks };
      const keep = Object.keys(all).sort((a, b) => (all[b].at ?? '').localeCompare(all[a].at ?? '')).slice(0, MAX_PICKS);
      latest.runs = Object.fromEntries(keep.map(id => [id, all[id]]));
      // A brief the quick model made meanwhile for the same version stays.
      for (const [k, b] of Object.entries(made)) if (latest.briefs[k]?.version !== b.version) latest.briefs[k] = b;
      const gone = Object.keys(latest.briefs).filter(k => !keys.has(k)).sort((a, b) => String(latest.briefs[b].at ?? '').localeCompare(String(latest.briefs[a].at ?? '')));
      for (const k of gone.slice(BRIEF_KEEP)) delete latest.briefs[k];
      if (!latest.kindsSince) {
        latest.kindsSince = now();
        for (const e of result) if (e.type !== 'file' && !latest.read[e.key]) latest.read[e.key] = { at: latest.kindsSince, date: e.date ?? null };
      }
    });
  }
  return { at: now(), entries: marked };
}

// ---------- What is for the owner ----------

/** How long a task's note that asks the owner something stays in the list shown by default, in days. */
export const NOTE_DAYS = 7;
const NOTES_DIR = /^(tarefas|tasks)$/i;
const REVIEW_DIR = /^(design-review|antes-depois|before-after)$/i;
const scheduled = mission => (Array.isArray(mission?.schedule?.days) ? mission.schedule.days : []).some(d => /^(sun|mon|tue|wed|thu|fri|sat)/i.test(String(d)));

/**
 * The hibernating projects: those hibernated or retired (src/standing.mjs) and, until the manager migrates the old
 * marks (hibernation-migrate), those whose missions all had their days emptied with the schedule kept under an old
 * key. A mission with no days and no such key only runs when asked: its project is not resting for it.
 */
export function restingProjects(config = {}) {
  const by = new Map();
  for (const m of Object.values(config.missions ?? {})) {
    if (!m?.project) continue;
    by.set(m.project, (by.get(m.project) ?? false) || scheduled(m) || !LEGACY_KEYS.some(k => m[k]));
  }
  return new Set([...Object.keys(archivedProjects(config)), ...[...by].filter(([, any]) => !any).map(([id]) => id)]);
}

/** Why an entry is left out of the list shown by default ("aside"); the app's "Show all" brings them back. */
export const ASIDE = ['resting', 'older', 'merged', 'notes', 'reviewed', 'app'];

/**
 * The entries with "aside": null for what is the owner's to read or decide, else why it is set aside: "resting" (a
 * hibernating project's), "older" (a mission's result a newer one of the same mission and kind, file or not, replaced), "merged" (a pull
 * request or a local branch with no file, already merged), "notes" (a task's note in a tarefas or tasks folder that is
 * no study folder, unless it asks the owner something and is under NOTE_DAYS days old), "reviewed" (a before and
 * after or a design review of work already merged) and "app" (Chiefmate's own documents, once merged). Waiting for the
 * owner's merge keeps an entry in, except in a hibernating project.
 */
export function setAside(entries, { config = {}, at = Date.now() } = {}) {
  const resting = restingProjects(config);
  const app = chiefmateProject(config);
  // a mission's files and its results with no file apart: a newer "nothing changed" keeps its document in
  const group = e => `${e.project}\0${e.mission}\0${e.type === 'file' ? 'file' : 'run'}`;
  const newest = new Map();
  for (const e of entries) {
    if (!e.mission) continue;
    const k = group(e);
    if (!newest.has(k) || String(e.date ?? '') > String(newest.get(k).date ?? '')) newest.set(k, e);
  }
  const reason = e => {
    if (resting.has(e.project)) return 'resting';
    if (e.state === 'waiting') return null;
    if (e.mission && newest.get(group(e)) !== e) return 'older';
    if (e.type !== 'file') return e.state === 'merged' && !e.routine ? 'merged' : null;
    const dirs = String(e.path ?? '').split('/').slice(0, -1);
    const asks = !!e.brief?.needs && at - (Date.parse(e.date ?? '') || 0) <= NOTE_DAYS * 864e5;
    if (!e.folder && dirs.some(d => NOTES_DIR.test(d)) && !asks) return 'notes';
    if (e.state === 'merged' && dirs.some(d => REVIEW_DIR.test(d))) return 'reviewed';
    if (e.state === 'merged' && app && e.project === app) return 'app';
    return null;
  };
  return entries.map(e => ({ ...e, aside: reason(e) }));
}

// ---------- New and read ----------

/** Whether an entry is new: never opened, or changed since it was. */
export const isNew = (entry, read) => {
  const r = read[entry.key];
  return !r || (!!entry.date && !!r.date && Date.parse(entry.date) > Date.parse(r.date));
};

/** The total and new counts, overall and per project; "new" counts only what is not set aside (setAside). */
export function countsOf(entries, read) {
  const projects = {};
  let fresh = 0;
  for (const e of entries) {
    const p = (projects[e.project] ??= { total: 0, new: 0 });
    p.total++;
    if (!e.aside && isNew(e, read)) {
      p.new++;
      fresh++;
    }
  }
  return { total: entries.length, new: fresh, projects };
}

/**
 * Marks entries read (their date as seen now): by "keys", or every one of a project ("project" with "all"), or every
 * one ("all"). Only entries of the index count; returns how many were marked.
 */
export function markRead(entries, { keys = null, project = null, all = false } = {}, { data = DATA } = {}) {
  const wanted = all ? entries.filter(e => !project || e.project === project) : entries.filter(e => (keys ?? []).includes(e.key));
  if (!wanted.length) return { marked: 0, read: readStore(data).read };
  const store = readStore(data);
  for (const e of wanted) store.read[e.key] = { at: now(), date: e.date ?? null };
  writeJson(storeFile(data), store);
  return { marked: wanted.length, read: store.read };
}

// ---------- The server's cache ----------

const cache = { at: 0, index: null, building: null, read: null, counts: null };

/** The index, from the cache when it is younger than "maxAge" (a build going on is shared). */
export async function deliveriesIndex({ maxAge = CACHE_MS } = {}) {
  if (cache.index && Date.now() - cache.at < maxAge) return cache.index;
  cache.building ??= buildIndex()
    .then(index => {
      Object.assign(cache, { at: Date.now(), index, read: readStore(DATA).read });
      cache.counts = { at: index.at, ...countsOf(index.entries, cache.read) };
      return index;
    })
    .finally(() => {
      cache.building = null;
    });
  return cache.building;
}

/** The entries with their status, for the app (newest first), optionally of one project or only the new ones. */
export function withStatus(index, read, { project = null, onlyNew = false } = {}) {
  const all = index.entries.map(e => ({ ...e, status: isNew(e, read) ? 'new' : 'read' }));
  return all.filter(e => (!project || e.project === project) && (!onlyNew || e.status === 'new'));
}

/** GET /api/deliveries: { at, entries, counts, projects }. */
export async function deliveriesView({ project = null, onlyNew = false, config = loadConfig() } = {}) {
  const index = await deliveriesIndex();
  const read = cache.read ?? readStore(DATA).read;
  const counts = countsOf(index.entries, read);
  const projects = Object.entries(config.projects ?? {}).map(([id, p]) => ({ id, name: p.name ?? id, total: counts.projects[id]?.total ?? 0, new: counts.projects[id]?.new ?? 0, folders: studyFolders(p) }));
  return { at: index.at, project, counts: { total: counts.total, new: counts.new }, projects, entries: withStatus(index, read, { project, onlyNew }) };
}

/** POST /api/deliveries/read: marks entries read in the cached index, and updates the counts the state carries. */
export async function readDeliveries(body) {
  const index = await deliveriesIndex();
  const done = markRead(index.entries, body);
  cache.read = done.read;
  cache.counts = { at: index.at, ...countsOf(index.entries, cache.read) };
  return { marked: done.marked, counts: { total: cache.counts.total, new: cache.counts.new }, projects: cache.counts.projects };
}

/** The state's counts, from the cache only (never built here): { at, total, new, projects: { <id>: { total, new } } } or null. */
export const deliveryCounts = () => cache.counts;

// ---------- The quick model's briefs, in the background ----------

/** A long text's start and end (a study's conclusion is often last), cut to about "max" characters. */
export const excerpt = (text, max = 4000) => {
  const s = String(text ?? '').trim();
  return s.length <= max ? s : `${s.slice(0, Math.floor(max * 0.6))}\n[…]\n${s.slice(-Math.floor(max * 0.4))}`;
};

const ABOUT = { file: 'a document', table: 'a table', pr: 'the work of a pull request', branch: 'the work of a branch delivered locally', routine: "a scheduled mission's result" };

/** What a run reported, for the quick model: its title and summary, its result, its final review's report first. */
export function runText(run) {
  const steps = [...(run.review ? [run.review] : []), ...[...(run.steps ?? [])].reverse()].filter(s => s.report);
  return excerpt([`Run: ${run.title ?? run.id}`, run.summary ?? '', run.result ? `Result: ${run.result}` : '', ...steps.map(s => `## ${s.agent}${s.role ? ` (${s.role})` : ''}\n${clip(s.report, 1500)}`)].filter(Boolean).join('\n\n'));
}

/** The text a brief is made from: the file's (its start and end), else its run's reports; null when there is none. */
async function briefText(e, config) {
  const run = e.run ? readRun(e.run) : null;
  if (run && run.project !== e.project) return null;
  if (e.type === 'file' && e.kind !== 'pdf') {
    let bytes = null;
    if (e.ref?.path) bytes = head(e.ref.path, e.kind === 'markdown' ? MD_FULL : 64 * 1024);
    else if (e.ref?.run) {
      if (!run || e.ref.run !== run.id) return null;
      const list = await runFiles(run, config).catch(() => null);
      if (list?.dir) bytes = await git(list.dir, ['cat-file', 'blob', `${list.branch}:${e.ref.file}`], { buffer: true }).catch(() => null);
    }
    if (bytes?.length) return { about: ABOUT[e.kind === 'table' ? 'table' : 'file'], text: excerpt(decodeText(bytes)), run };
  }
  return run ? { about: ABOUT[e.type] ?? ABOUT.file, text: runText(run), run } : null;
}

let ticking = false;

/**
 * Makes better briefs with the quick model for the entries whose brief has no result line (an old run with no final
 * summary, a study with no conclusion section): at most "perTick" a call (one a minute, from the server) and "perDay"
 * a day, newest first, one try per entry and version, from the cached index only (never builds it, never in a
 * request). Returns the calls made; never throws.
 */
export async function briefTick({
  data = DATA, config = null, index = cache.index, ask = generateDeliveryBrief, read = briefText, perTick = BRIEF_PER_TICK, perDay = BRIEF_PER_DAY, at = new Date(),
} = {}) {
  if (ticking || !index?.entries?.length) return 0;
  ticking = true;
  let calls = 0;
  try {
    const conf = config ?? loadConfig();
    if (!quickModel(conf)) return 0;
    const day = `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`;
    const store = readStore(data);
    let used = store.briefDay?.day === day ? Number(store.briefDay.count) || 0 : 0;
    const due = index.entries.filter(e => e.brief?.weak && e.brief.source !== 'model' && store.briefs[e.key]?.tried !== e.brief.version && store.briefs[e.key]?.source !== 'model');
    for (const e of due) {
      if (calls >= perTick || used >= perDay) break;
      const version = e.brief.version;
      const input = await read(e, conf).catch(() => null);
      // Mark the version before the call. A rebuild or another answer during the file read takes precedence.
      let marked = false;
      patchStore(data, s => {
        const current = s.briefs[e.key];
        if (e.brief.version !== version || current?.version !== store.briefs[e.key]?.version ||
            current?.source === 'model' || current?.tried === version) return;
        marked = true;
        if (input?.text) used++;
        s.briefs[e.key] = { ...(current?.version === version ? current : e.brief), tried: version };
        s.briefDay = { day, count: used };
      });
      if (!marked || !input?.text) continue;
      calls++;
      const got = await ask({ title: e.title, about: input.about, text: input.text, config: conf, project: e.project, run: input.run }).catch(() => null);
      if (!got) continue;
      const brief = { ...composeBrief({ type: e.type, title: e.title, model: got, lang: conf.language || 'en' }), version, at: now(), tried: version };
      patchStore(data, s => {
        // Keep any newer version or result saved while the model was answering.
        if (s.briefs[e.key]?.version !== version || s.briefs[e.key].source === 'model' || e.brief.version !== version) return;
        s.briefs[e.key] = brief;
        e.brief = brief;
      });
    }
  } catch (error) {
    console.error(`Deliveries' briefs: ${error.message}`);
  } finally {
    ticking = false;
  }
  return calls;
}

/**
 * A run's brief for its card in Needs you (src/decisions.mjs): its delivery's in the list when there is one, else made
 * now from its final summary (no model, nothing written). { lines, needs, source }.
 */
export function runBrief(run, config = null) {
  const hit = cache.index?.entries.find(e => e.run === run.id && e.brief);
  const b = hit?.brief ?? composeBrief({ type: runType(run) ?? 'branch', title: run.title ?? '', outcome: run.outcome ?? null, runSummary: run.summary ?? null, lang: (config ?? loadConfig()).language || 'en' });
  return { lines: b.lines, needs: b.needs ?? null, source: b.source };
}

/** Whether a run delivered something the list shows: a pull request, a local branch, a mission's result or a file. */
export const runDelivered = run => !!runType(run) || !!cache.index?.entries.some(e => e.run === run.id);

const compareMemo = new Map(); // run id -> { at, items }

/**
 * A run's before and after files, for its page (GET /api/run/<id>): [{ name, kind, path, ref }] (compareItems). From
 * its delivery in the list, else its kept pick, else its branch's files now; the same answer for 15 seconds.
 */
export async function runCompare(run, { config = loadConfig(), data = DATA, workspaces = WORKSPACES, filesOf = runFiles } = {}) {
  const hit = cache.index?.entries.find(e => e.run === run.id && Array.isArray(e.compare));
  if (hit) return hit.compare;
  const memo = compareMemo.get(run.id);
  if (memo && Date.now() - memo.at < 15_000) return memo.items;
  let rels = run.status === 'done' ? readStore(data).runs[run.id]?.compare : null;
  if (!Array.isArray(rels)) {
    const list = await filesOf(run, config).catch(() => null);
    rels = list?.available ? compareOf(list.files) : [];
  }
  const roots = viewerRoots(config, { workspaces });
  const items = await compareItems(rels, run, { config, roots, blocked: blockedPlaces(), places: deliveryPlaces(config, run.project, roots, { workspaces }), filesOf });
  compareMemo.delete(run.id);
  compareMemo.set(run.id, { at: Date.now(), items });
  if (compareMemo.size > 200) compareMemo.delete(compareMemo.keys().next().value);
  return items;
}

const comparing = new Set(); // the runs whose files are being read for compareCached

/**
 * A run's before and after files known now, with no reading (its card in Needs you): the list's, or its page's last.
 * When neither knows the run (one just ended, before the list is built again), its files are read once in the
 * background, for the next time; never throws.
 */
export function compareCached(run, { read = runCompare } = {}) {
  const hit = cache.index?.entries.find(e => e.run === run.id && Array.isArray(e.compare))?.compare ?? compareMemo.get(run.id)?.items;
  if (hit) return hit;
  if (!comparing.has(run.id)) {
    comparing.add(run.id);
    Promise.resolve().then(() => read(run)).catch(() => null).finally(() => comparing.delete(run.id));
  }
  return [];
}

/** The command line without the server: the index built here, nothing written. */
export async function localDeliveries({ project = null, onlyNew = false } = {}) {
  const index = await buildIndex({ save: false });
  return { at: index.at, entries: withStatus(index, readStore(DATA).read, { project, onlyNew }) };
}

