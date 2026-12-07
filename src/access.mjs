// What each step may see: the project's working copy, the project's own personal documentation, the libraries the
// project lists and the documents of a library its task cites (citedDocs). Everything else Chiefmate keeps (other projects, other personal documentation, its data/) is denied
// to the file tools by permission rules. The manager reviews with everything in sight, except Chiefmate's data/.
import { existsSync, readdirSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listAccounts } from './accounts.mjs';
import { DATA, WORKSPACES } from './util.mjs';

/**
 * A path as Claude Code's permission rules write absolute paths: "//c/Users/..." on Windows, "//home/..." elsewhere.
 * Read rules cover every tool that reads files (Read, Glob, Grep); Edit rules, every tool that changes them.
 */
export function rulePath(p) {
  const posix = path.resolve(p).replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, drive) => `/${drive.toLowerCase()}`);
  return `/${posix}`;
}

/** The rules that keep a folder (or a file) out of reach: neither read nor changed. */
export const denyRules = (p, folder = true) => {
  const target = folder ? `${rulePath(p)}/**` : rulePath(p);
  return [`Read(${target})`, `Edit(${target})`];
};

const list = dir => {
  try {
    return readdirSync(dir).map(name => {
      const full = path.join(dir, name);
      let folder = false;
      try {
        folder = statSync(full).isDirectory();
      } catch {
        // gone in the meantime
      }
      return { name, full, folder };
    });
  } catch {
    return [];
  }
};

// Folders of a library that belong to someone else's work: personal documentation of other projects, the book.
const PRIVATE_FOLDER = /^(Documentacoes|Aves ultimo 7$)/i;

// The same path, or one inside it (Windows' paths ignore case).
const norm = p => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
const within = (p, dir) => norm(p) === norm(dir) || norm(p).startsWith(norm(dir).replace(/[\\/]$/, '') + path.sep);
const isFile = p => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * Denies a folder (or a file) whole, except the paths kept inside it: the way down to each stays open and everything
 * beside it is denied, level by level (a project's documentation in "<library>/PROJECTS/<id>" leaves the other projects'
 * folders beside it denied).
 */
function denyBut(entry, keep, denied) {
  if (keep.some(k => norm(k) === norm(entry.full))) return;
  if (!entry.folder || !keep.some(k => within(k, entry.full))) {
    denied.push(...denyRules(entry.full, entry.folder));
    return;
  }
  for (const child of list(entry.full)) denyBut(child, keep, denied);
}

// A path as a task writes it: letters (accented too), digits and . _ - ~ @ + between slashes, maybe after a drive letter;
// and whatever is quoted, for a path with spaces.
const PATH_TOKEN = /(?:[A-Za-z]:[\\/]|[\\/])?[\p{L}\p{N}_.~@+-]+(?:[\\/][\p{L}\p{N}_.~@+-]+)+/gu;
const QUOTED = /`([^`\n]{3,300})`|"([^"\n]{3,300})"|“([^”\n]{3,300})”/g;
const CITED_MAX = 20;

function candidates(texts) {
  const found = new Set();
  for (const text of texts) {
    const s = String(text ?? '').slice(0, 200_000);
    for (const m of s.matchAll(PATH_TOKEN)) found.add(m[0]);
    for (const m of s.matchAll(QUOTED)) found.add((m[1] ?? m[2] ?? m[3]).trim());
  }
  return [...found].map(c => c.replace(/[.,;:!?)\]]+$/, '')).filter(c => /[\\/]/.test(c));
}

/**
 * Where a cited path lies in a library: { id, rel, named }, or null. Read as "<library>/<path>" (the library's id or
 * name first), as a path in a library's copy or in the owner's own clone of it (local_clone), or as a path from a
 * library's root that is there (unless the working copy, copy, has it too: then it is the project's own file).
 */
function libraryPlace(raw, { config, workspaces, copy }) {
  const libs = Object.entries(config.library ?? {}).filter(([, l]) => l?.repository);
  const root = path.join(workspaces, '.library');
  if (/^([A-Za-z]:|[\\/])/.test(raw)) {
    for (const [id, l] of libs) {
      for (const base of [path.join(root, id), l.local_clone].filter(Boolean)) {
        if (within(raw, base) && norm(raw) !== norm(base)) return { id, rel: path.relative(base, raw).replaceAll('\\', '/'), named: true };
      }
    }
    return null;
  }
  const parts = raw.split(/[\\/]/).filter(p => p && p !== '.');
  if (!parts.length || parts.includes('..')) return null;
  const first = parts[0].toLowerCase();
  const named = libs.find(([id, l]) => id.toLowerCase() === first || String(l.name ?? '').toLowerCase() === first);
  if (named && parts.length > 1) return { id: named[0], rel: parts.slice(1).join('/'), named: true };
  if (copy && existsSync(path.join(copy, ...parts))) return null;
  const at = libs.find(([id]) => isFile(path.join(root, id, ...parts)));
  return at ? { id: at[0], rel: parts.join('/'), named: false } : null;
}

/** The libraries a run's texts cite by name or by a path in their copy: their copies are brought up to date for the run. */
export function citedLibraries(texts, { config, workspaces = WORKSPACES } = {}) {
  return [...new Set(candidates(texts).map(raw => libraryPlace(raw, { config, workspaces, copy: null })?.id).filter(Boolean))];
}

/**
 * The documents of a library that a task's texts cite (defect: a step told to start from a study it could not read).
 * Each { name: "<library>/<path>", file (in the library's copy), status }: "ok", the step reads it (stepAccess keeps it
 * open); "private", it stays closed: the owner's private folders and other projects' (their documentation, or a folder
 * named after one of them), unless it is the project's own documentation; "missing", cited by the library's name but
 * not in its copy. The manager reads them all. At most CITED_MAX.
 */
export function citedDocs(texts, { config, projectId, project = {}, manager = false, copy = null, workspaces = WORKSPACES }) {
  const own = project.docs ? path.join(workspaces, '.library', ...project.docs.split('/')) : null;
  const others = Object.entries(config.projects ?? {}).filter(([id]) => id !== projectId);
  // Another project's documentation folder inside a library (a whole library as its documentation is not a folder of its own).
  const otherDocs = others.map(([, p]) => p?.docs?.split('/').filter(Boolean)).filter(d => d?.length > 1).map(d => path.join(workspaces, '.library', ...d));
  const otherIds = new Set(others.map(([id]) => id.toLowerCase()));
  const seen = new Map();
  for (const raw of candidates(texts)) {
    const place = libraryPlace(raw, { config, workspaces, copy });
    if (!place) continue;
    const parts = place.rel.split('/').filter(Boolean);
    if (!parts.length || parts.includes('..') || parts.includes('.git')) continue;
    const file = path.join(workspaces, '.library', place.id, ...parts);
    if (seen.has(norm(file))) continue;
    let status = 'ok';
    if (!isFile(file)) {
      if (!place.named || !/\.\w{1,8}$/.test(file)) continue;
      status = 'missing';
    } else if (!manager && !(own && within(file, own))) {
      const folders = parts.slice(0, -1);
      if (PRIVATE_FOLDER.test(folders[0] ?? '') || otherDocs.some(d => within(file, d)) || folders.some(f => otherIds.has(f.toLowerCase()))) status = 'private';
    }
    seen.set(norm(file), { name: `${place.id}/${parts.join('/')}`, file, status });
    if (seen.size >= CITED_MAX) break;
  }
  return [...seen.values()];
}

/** The personal documentation folder of a project ("<library>/<folder>"), once its library is ready. */
export function docsDir(project, libraries) {
  if (!project.docs) return null;
  const [id, ...rest] = project.docs.split('/');
  const library = libraries.find(l => l.id === id);
  return library ? path.join(library.dir, ...rest) : null;
}

/**
 * The folders a step gets (--add-dir) and the permission rules that deny the rest.
 * config, projectId, project, libraries ({ id, dir } of every library prepared for the run), manager (the review step),
 * copy (the step's working copy: a parallel front's own, in workspaces/.fronts, src/fronts.mjs), cited (citedDocs: the
 * documents its task cites; those "ok" are opened, their folder added and what is beside them denied);
 * workspaces and data default to Chiefmate's own folders (the smoke test points them elsewhere).
 * Returns { addDirs, denied, docs, whole (the libraries read whole), cited }.
 */
export function stepAccess({ config, projectId, project, libraries, manager = false, copy = null, cited = [], workspaces = WORKSPACES, data = DATA }) {
  const own = docsDir(project, libraries);
  const listed = new Set(project.library ?? []);
  const denied = [...denyRules(path.join(data, 'browser-profile'))];
  const open = cited.filter(c => c.status === 'ok').map(c => c.file);
  // A cited document outside the folders a step already has: its own folder is added (beside it, all denied below).
  const citedDirs = dirs => open.filter(f => !dirs.some(d => within(f, d))).map(f => path.dirname(f));
  if (manager) {
    // The manager sees every library, and every project's working copy, but never Chiefmate's data/.
    const whole = libraries.map(l => l.dir);
    const dirs = [...whole, ...(own ? [own] : [])];
    return { addDirs: [...new Set([...dirs, ...citedDirs(dirs)])], denied: [...denyRules(data)], docs: own, whole, cited };
  }
  denied.push(...denyRules(data));
  const whole = libraries.filter(l => listed.has(l.id)).map(l => l.dir);
  const addDirs = [...(own ? [own] : []), ...whole];
  addDirs.push(...citedDirs(addDirs));

  // Other projects' working copies, cloned or not yet.
  const others = new Set([...Object.keys(config.projects ?? {}), ...list(workspaces).filter(e => e.folder).map(e => e.name)]);
  // A step in a parallel front's own copy: that copy only, never another run's (its project's working copy included).
  const fronts = path.join(workspaces, '.fronts');
  const front = copy && path.resolve(copy).toLowerCase().startsWith(path.resolve(fronts).toLowerCase() + path.sep) ? path.resolve(copy) : null;
  for (const name of others) if (name !== projectId && name !== '.library' && !(front && name === '.fronts')) denied.push(...denyRules(path.join(workspaces, name)));
  // every other step: no parallel front at all, even one opened after it started
  if (!front) denied.push(...denyRules(fronts));
  else {
    denied.push(...denyRules(path.join(workspaces, projectId)));
    for (const entry of list(fronts).filter(e => e.folder)) {
      const holds = front.toLowerCase().startsWith(path.resolve(entry.full).toLowerCase() + path.sep);
      if (!holds) denied.push(...denyRules(entry.full));
      else for (const run of list(entry.full).filter(e => e.folder && path.resolve(e.full).toLowerCase() !== front.toLowerCase())) denied.push(...denyRules(run.full));
    }
  }

  // Libraries: the ones not listed are denied whole, and in the listed ones the private folders, except the project's
  // own documentation folder and the documents its task cites (open), with nothing beside them on the way down.
  const keep = [...(own ? [own] : []), ...open];
  const libraryRoot = path.join(workspaces, '.library');
  for (const entry of list(libraryRoot).filter(e => e.folder)) {
    if (!listed.has(entry.name)) {
      denyBut(entry, keep, denied);
      continue;
    }
    for (const child of list(entry.full)) if (child.name !== '.git' && PRIVATE_FOLDER.test(child.name)) denyBut(child, keep, denied);
  }
  return { addDirs: [...new Set(addDirs)], denied: [...new Set(denied)], docs: own, whole, cited };
}

/**
 * The external tools (MCP servers) of a step: only those in Chiefmate's settings ("mcp_servers"), released by the
 * project ("projects.<id>.mcp") or the agent ("mcp" in its file, in "crew" or in the project's crew).
 * Returns { servers, names, tools, unknown }.
 */
export function stepMcp(config, project, agent) {
  const wanted = [...new Set([...(project.mcp ?? []), ...(agent.mcp ?? [])])];
  const all = config.mcp_servers ?? {};
  const names = wanted.filter(n => all[n]);
  return {
    servers: Object.fromEntries(names.map(n => [n, all[n]])),
    names,
    tools: names.map(n => `mcp__${n}`),
    unknown: wanted.filter(n => !all[n]),
  };
}

/**
 * The user's own Claude Code folders: ~/.claude and each Claude account's own configuration folder (src/accounts.mjs,
 * where Claude Code looks for the user's CLAUDE.md under CLAUDE_CONFIG_DIR). Their CLAUDE.md and rules never reach the crew.
 */
export const userClaudeExcludes = () =>
  [path.join(os.homedir(), '.claude'), ...listAccounts().map(a => a.configDir).filter(Boolean)].map(dir => `${dir.replaceAll('\\', '/')}/**`);

// The repository's own instruction files, as Claude Code finds them.
const INSTRUCTION_FILES = ['CLAUDE.md', 'CLAUDE.local.md', 'AGENTS.md', '.claude/CLAUDE.md', '.claude/settings.json', '.claude/settings.local.json', '.mcp.json'];
const INSTRUCTION_DIRS = ['.claude/agents', '.claude/skills', '.claude/commands', '.claude/rules', '.claude/hooks'];
const SKIP = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'vendor', '.venv', 'venv', '__pycache__']);

/** The instruction files present in the working copy: at the root, in .claude/, and CLAUDE.md or AGENTS.md in subfolders. */
export function instructionFiles(dir) {
  const found = INSTRUCTION_FILES.filter(f => existsSync(path.join(dir, f)));
  for (const d of INSTRUCTION_DIRS) for (const e of list(path.join(dir, d))) found.push(`${d}/${e.name}${e.folder ? '/' : ''}`);
  const walk = (folder, depth) => {
    if (depth > 3) return;
    for (const e of list(folder)) {
      if (!e.folder || SKIP.has(e.name) || e.name.startsWith('.')) continue;
      for (const f of ['CLAUDE.md', 'AGENTS.md']) if (existsSync(path.join(e.full, f))) found.push(path.relative(dir, path.join(e.full, f)).replaceAll('\\', '/'));
      walk(e.full, depth + 1);
    }
  };
  walk(dir, 1);
  return found;
}
