// The deliveries: the studies, documents, reports and results the crew delivered, one list per project and an
// overview, each opening in the file viewer (src/files.mjs). Two sources, both read from the owner's local copies only:
// the main file each finished run delivered (from its branch's changed files) and the project's study folders
// ("deliveries": { "folders": [...] }). Nothing here writes in a project's folder or its git (read-only git commands,
// no fetch, no network): the picks and what the owner read stay in data/deliveries.json.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadAgents, loadConfig, projectCrew } from './config.mjs';
import { blockedName, blockedPlaces, checkPath, kindOf, newestCopy, runFiles, viewerRoots } from './files.mjs';
import { t } from './i18n.mjs';
import { decodeText, parseCsv, readXlsx } from './sheets.mjs';
import { listRuns } from './store.mjs';
import { DATA, now, readJson, WORKSPACES, writeJson } from './util.mjs';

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
const windows = process.platform === 'win32';
const fold = s => (windows ? String(s).toLowerCase() : String(s));

const storeFile = data => path.join(data, 'deliveries.json');
const readStore = data => {
  const s = readJson(storeFile(data), null);
  return { runs: s?.runs && typeof s.runs === 'object' ? s.runs : {}, read: s?.read && typeof s.read === 'object' ? s.read : {} };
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

/** The title and summary of a file's bytes, by its kind: { title, summary } (null when there is none). */
export function fileFacts(name, kind, bytes) {
  try {
    if (kind === 'markdown') return markdownFacts(decodeText(bytes.subarray(0, MD_HEAD)));
    if (kind === 'table' && bytes.length <= TABLE_MAX) {
      const ext = path.extname(name).slice(1).toLowerCase();
      const table = ext === 'xlsx' || ext === 'xlsm' ? readXlsx(bytes, { maxRows: 50 }) : parseCsv(decodeText(bytes), { delimiter: ext === 'tsv' ? '\t' : null, maxRows: 50 });
      return { title: null, summary: tableSummary(table.rows, table.total) };
    }
  } catch {
    // an unreadable file keeps the fallbacks
  }
  return { title: null, summary: null };
}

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

function diskFacts(real, kind) {
  const s = statOf(real);
  if (!s) return { title: null, summary: null };
  const stamp = `${s.mtimeMs}:${s.size}`;
  const hit = factsCache.get(real);
  if (hit?.stamp === stamp) return hit.facts;
  let bytes = Buffer.alloc(0);
  if (kind === 'markdown') {
    const fd = openSync(real, 'r');
    try {
      const buf = Buffer.alloc(Math.min(MD_HEAD, s.size));
      bytes = buf.subarray(0, readSync(fd, buf, 0, buf.length, 0));
    } finally {
      closeSync(fd);
    }
  } else if (kind === 'table' && s.size <= TABLE_MAX) bytes = readFileSync(real);
  const facts = fileFacts(path.basename(real), kind, bytes);
  factsCache.set(real, { stamp, facts });
  return facts;
}

/** A run's picks: its candidates, with each one's title and summary read from its branch now (a done run doesn't change). */
async function pickRun(run, config, filesOf) {
  const list = await filesOf(run, config).catch(() => null);
  if (!list?.available) return { at: now(), candidates: [] };
  const candidates = runCandidates(list.files);
  for (const c of candidates.slice(0, MAX_COMPANIONS + 1)) {
    if (c.kind === 'pdf' || !list.dir) continue;
    const bytes = await git(list.dir, ['cat-file', 'blob', `${list.branch}:${c.file}`], { buffer: true }).catch(() => null);
    if (bytes) Object.assign(c, fileFacts(c.file, c.kind, bytes));
  }
  return { at: now(), candidates };
}

const ago = iso => Date.now() - (Date.parse(iso ?? '') || 0);
const later = (a, b) => (!a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b);

/**
 * Builds the deliveries' index: { at, entries } (entries newest first, without the owner's read state). New runs are
 * picked once (the latest MAX_RUNS finished in MAX_DAYS days, on a first build) and kept in data/deliveries.json; with
 * "save" false (the command line without the server), nothing is written.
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
  if (save && Object.keys(picks).length) {
    // Read again: the owner may have marked something read meanwhile.
    const latest = readStore(data);
    const all = { ...latest.runs, ...picks };
    const keep = Object.keys(all).sort((a, b) => (all[b].at ?? '').localeCompare(all[a].at ?? '')).slice(0, MAX_PICKS);
    writeJson(storeFile(data), { ...latest, runs: Object.fromEntries(keep.map(id => [id, all[id]])) });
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
    return !!list?.available && list.files.some(f => f.file === rel && f.status !== 'D');
  };
  const located = [];
  for (const e of entries.values()) {
    const copy = locate(e.project, e.path);
    if (copy?.refused) continue;
    if (copy) located.push({ e, copy });
    else if (e.runRef && e.runBranch && (await onBranch(e.runRef, e.path))) located.push({ e, copy: null });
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

  const result = [];
  for (const { e, copy } of located) {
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
    result.push({
      key: deliveryKey(e.project, e.path), project: e.project, projectName: projects[e.project]?.name ?? e.project, path: e.path, name: path.posix.basename(e.path),
      title: facts.title || readableName(e.path) || e.runTitle || e.path,
      summary: facts.summary || (e.run ? e.runSummary : null) || null,
      date, by: e.by ?? [], agents: e.agents ?? [], kind: e.kind, ref, run: e.run ?? null, runTitle: e.runTitle ?? null, source: e.source, folder: !!e.folder, companions,
    });
  }
  result.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.title.localeCompare(b.title));
  return { at: now(), entries: result };
}

// ---------- New and read ----------

/** Whether an entry is new: never opened, or changed since it was. */
export const isNew = (entry, read) => {
  const r = read[entry.key];
  return !r || (!!entry.date && !!r.date && Date.parse(entry.date) > Date.parse(r.date));
};

/** The new and total counts, overall and per project. */
export function countsOf(entries, read) {
  const projects = {};
  let fresh = 0;
  for (const e of entries) {
    const p = (projects[e.project] ??= { total: 0, new: 0 });
    p.total++;
    if (isNew(e, read)) {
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

/** The command line without the server: the index built here, nothing written. */
export async function localDeliveries({ project = null, onlyNew = false } = {}) {
  const index = await buildIndex({ save: false });
  return { at: index.at, entries: withStatus(index, readStore(DATA).read, { project, onlyNew }) };
}

