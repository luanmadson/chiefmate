// Who and why behind a change to a base text (agents/*.md) or to the prompt builder's document when it comes from a
// library's copy, told by git: the commit's author and subject, the pull request that brought it in and, when that
// pull request was a run's, the run, the board item and who approved the merge. Also the history from before the
// instructions' history existed, brought in once: the Context tab's and the agents' own logs, and the last commits that
// touched those texts. Registers itself as an explanation of the watch (src/instructions.mjs): the server and the
// command line load it. git runs only when a text changed (or once, for the old history), with no shell, a time limit
// and the output capped.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, loadConfig } from './config.mjs';
import {
  explainWith, hashOf, lf, makeEntry, readEntries, readSnapshot, rewrite, sourceInfo, watchTick, HISTORY_FILE,
} from './instructions.mjs';
import { builderSettings } from './prompts.mjs';
import { planItem } from './planning.mjs';
import { listRuns } from './store.mjs';
import { clip, DATA, now, readJson, ROOT, writeJson } from './util.mjs';

const GIT_SECONDS = 10;
const MAX_OUTPUT = 8 * 1024 * 1024;
// The old history: how far back git goes, and how many entries come in at most (the newest).
export const BACKFILL_DAYS = 60;
export const BACKFILL_MAX = 80;
const BACKFILL_VERSION = 1;
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbb2dd8b';

/** git with arguments, no shell, stopped after GIT_SECONDS: its output, or null when it failed. */
function git(dir, args) {
  try {
    const r = spawnSync('git', args, {
      cwd: dir, encoding: 'utf8', timeout: GIT_SECONDS * 1000, maxBuffer: MAX_OUTPUT, windowsHide: true, shell: false,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    });
    return r.status === 0 && !r.error ? r.stdout : null;
  } catch {
    return null;
  }
}

// ---------- The pull request and the run behind a commit ----------

const PULL = /^Merge pull request #(\d+) from \S+?\/(\S+)/;
const SQUASH = /\(#(\d+)\)\s*$/;
const prNumberOf = url => /\/pull\/(\d+)/.exec(String(url ?? ''))?.[1] ?? null;

// The pull request a commit's subject names: a merge of one, or a squash.
function pullOfSubject(subject) {
  const merge = PULL.exec(subject);
  if (merge) return { number: Number(merge[1]), branch: merge[2] };
  const squash = SQUASH.exec(subject);
  return squash ? { number: Number(squash[1]), branch: null } : null;
}

/** The pull request a commit came in by: { number, branch } or null. The commit is a merge of one, or a squash, or inside one merged later. */
function pullOf(dir, commit) {
  const own = pullOfSubject(commit.subject);
  if (own) return own;
  // The first merge of a pull request after it that brought the commit in: its second parent holds it and its first doesn't.
  const out = git(dir, ['log', '--merges', '--ancestry-path', '--reverse', '--format=%H %P%x09%s', `${commit.hash}..HEAD`]);
  if (!out) return null;
  for (const line of out.split('\n').slice(0, 15)) {
    const [heads, ...subject] = line.split('\t');
    const m = PULL.exec(subject.join('\t'));
    const [, first, second] = heads?.split(' ') ?? [];
    if (!m || !second) continue;
    if (git(dir, ['merge-base', '--is-ancestor', commit.hash, second]) !== null && git(dir, ['merge-base', '--is-ancestor', commit.hash, first]) === null) return { number: Number(m[1]), branch: m[2] };
  }
  return null;
}

/** The run a pull request belonged to: by its branch, else by its number when only one run has it. */
let runsSeen = { at: 0, list: [] };
/** The runs, read again only when the last reading is older than a few seconds (one change of the watch may touch many files). */
function recentRuns() {
  if (Date.now() - runsSeen.at > 5000) runsSeen = { at: Date.now(), list: listRuns() };
  return runsSeen.list;
}

function runOf(pr, runs = recentRuns()) {
  if (!pr) return null;
  if (pr.branch) {
    const byBranch = runs.find(r => r.branch === pr.branch);
    if (byBranch) return byBranch;
  }
  const same = runs.filter(r => prNumberOf(r.pullRequest) === String(pr.number));
  return same.length === 1 ? same[0] : null;
}

// Who approved the item the run did (the board's decided_by): said as it is on record, never assumed to be the owner.
function approvedBy(run) {
  try {
    const by = run?.plan != null ? planItem(run.plan)?.decided_by : null;
    return by ? { approvedBy: by } : {};
  } catch {
    return {};
  }
}

const memberOf = run => run?.steps?.map(s => s?.agent).find(a => a && a !== 'lead' && a !== 'manager') ?? null;

/** What the run adds to a change: its member, its title, the board item and who approved the merge (never assumed). */
function fromRun(run, pr) {
  const member = memberOf(run);
  return {
    ...(member ? { by: `agent:${member}`, inferred: undefined } : {}),
    ref: { run: run.id, pr: pr.number, ...(run.plan != null ? { plan: run.plan } : {}) },
    ...(run.title ? { reason: clip(run.title, 200) } : {}),
  };
}

// ---------- The watch's explanation ----------

/** One commit: { hash, author, date, subject } from git's line. */
function commitOf(line) {
  const [hash, author, date, ...subject] = line.trim().split('\t');
  return hash ? { hash, author, date, subject: subject.join('\t') } : null;
}
const FORMAT = '%H%x09%an%x09%cI%x09%s';

/**
 * What git says of a change the watch found in a file ("file": where it is now): fields to put on its entry, or null
 * (not in a git folder, no commit yet, or the change is not committed: the file differs from its last commit).
 */
export function explainChange(entry, { file } = {}) {
  if (!file || !['git', 'builder'].includes(entry.via)) return null;
  const dir = path.dirname(file);
  const name = path.basename(file);
  if (!existsSync(dir) || git(dir, ['status', '--porcelain', '--', name])?.trim() !== '') return null;
  const commit = commitOf(git(dir, ['log', '-1', `--format=${FORMAT}`, '--', name]) ?? '');
  if (!commit) return null;
  const pr = pullOf(dir, commit);
  const run = runOf(pr);
  const mergedBy = run?.merged?.by ?? null;
  return {
    ...(run && pr ? fromRun(run, pr) : pr ? { ref: { pr: pr.number } } : {}),
    git: {
      commit: commit.hash.slice(0, 7), author: commit.author, subject: clip(commit.subject, 200), date: commit.date,
      ...(pr ? { pr: pr.number } : {}), ...(mergedBy ? { mergedBy } : {}),
      ...approvedBy(run),
    },
  };
}
explainWith(explainChange);

// ---------- The history from before ----------

/** The old entries of the Context tab (data/projects/<id>/context-history.jsonl): [{ at, source, before, after, by, via, reason }]. */
function contextHistory(projectsDir) {
  const out = [];
  let ids = [];
  try {
    ids = readdirSync(projectsDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  } catch {
    return out;
  }
  for (const id of ids) {
    let text = '';
    try {
      text = readFileSync(path.join(projectsDir, id, 'context-history.jsonl'), 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      let e;
      try {
        e = line.trim() ? JSON.parse(line) : null;
      } catch {
        e = null;
      }
      if (typeof e?.at !== 'string') continue;
      for (const c of Array.isArray(e.changes) ? e.changes : []) {
        const info = typeof c?.field === 'string' ? sourceInfo(c.field) : null;
        if (!info) continue;
        // The lists were written joined by commas; the texts of the history have one item a line.
        const list = info.kind === 'blocks' ? s => String(s ?? '').split(', ').join('\n') : s => String(s ?? '');
        out.push({
          key: `context:${id}:${e.at}:${c.field}`, at: e.at, source: c.field, info, before: list(c.before), after: list(c.after),
          by: 'owner', via: e.by === 'cli' ? 'cli' : 'app', reason: typeof e.reason === 'string' ? e.reason : null,
        });
      }
    }
  }
  return out;
}

/** The old entries of "agents set" (data/agents/history.jsonl) that changed an agent's instructions. */
function agentsHistory(file, config) {
  const out = [];
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return out;
  }
  for (const line of text.split('\n')) {
    let e;
    try {
      e = line.trim() ? JSON.parse(line) : null;
    } catch {
      e = null;
    }
    const change = e?.changes?.instructions;
    if (typeof e?.at !== 'string' || typeof e.agent !== 'string' || !change || typeof change !== 'object') continue;
    const [member, project] = e.agent.split('@');
    const source = project ? `projects.${project}.crew.${member}.extra_instructions`
      : config?.agents?.[e.agent] ? `agents.${e.agent}.instructions` : `crew.${e.agent}.extra_instructions`;
    const info = sourceInfo(source);
    if (!info) continue;
    out.push({
      key: `agents:${e.at}:${e.agent}`, at: e.at, source, info, before: String(change.from ?? ''), after: String(change.to ?? ''),
      by: e.by === 'manager' ? 'manager' : 'owner', via: 'cli', reason: typeof e.reason === 'string' ? e.reason : null,
    });
  }
  return out;
}

/** git with arguments, without blocking the server: its output (a Buffer) or null when it failed. input: given to its stdin. */
function gitAsync(dir, args, { input = null } = {}) {
  return new Promise(resolve => {
    let child;
    try {
      child = spawn('git', args, { cwd: dir, windowsHide: true, shell: false, timeout: GIT_SECONDS * 1000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    } catch {
      return resolve(null);
    }
    const chunks = [];
    let size = 0;
    let over = false;
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_OUTPUT) {
        over = true;
        child.kill();
      } else chunks.push(chunk);
    });
    child.stderr.resume();
    child.on('error', () => resolve(null));
    child.on('close', code => resolve(code === 0 && !over ? Buffer.concat(chunks) : null));
    child.stdin.on('error', () => {});
    child.stdin.end(input ?? undefined);
  });
}

/** fn over each item, at most "n" at a time; the results in order. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }));
  return out;
}

/** The texts of files at commits ("<commit>:<path>" each): Map(spec -> text; "" when the file is not there), in one git. */
async function blobs(dir, specs) {
  const out = new Map();
  if (!specs.length) return out;
  const buf = await gitAsync(dir, ['cat-file', '--batch'], { input: `${specs.join('\n')}\n` });
  if (!buf) return out;
  let at = 0;
  for (const spec of specs) {
    const end = buf.indexOf(10, at);
    if (end < 0) break;
    const size = /^\S+ \S+ (\d+)$/.exec(buf.toString('utf8', at, end))?.[1];
    if (size === undefined) {
      out.set(spec, '');
      at = end + 1;
    } else {
      out.set(spec, buf.toString('utf8', end + 1, end + 1 + Number(size)));
      at = end + 1 + Number(size) + 1;
    }
  }
  return out;
}

/**
 * The commits of the last "days" days (the newest "limit" changes at most) that changed the .md files of a folder, or one
 * file (names: [its name]): [{ at, source, before, after, ... }]. Along the main line only: a merge is a pull request's
 * whole change, a commit on it a direct one. A few git calls in all, not one per commit.
 */
async function gitHistory(dir, { names = null, source, kind, days = BACKFILL_DAYS, limit = BACKFILL_MAX } = {}) {
  if (!dir || !existsSync(dir)) return [];
  const log = await gitAsync(dir, ['log', '--first-parent', '--diff-merges=first-parent', `--since=${days}.days.ago`, '--relative', '--name-only', `--format=%x01${FORMAT}%x09%P`, '--', names ? names[0] : '.']);
  if (!log) return [];
  const changes = [];
  for (const block of log.toString('utf8').split('\u0001').slice(1)) {
    const [head, ...lines] = block.split('\n');
    const parts = head.split('\t');
    const commit = commitOf(parts.slice(0, -1).join('\t'));
    const parents = (parts.at(-1) ?? '').split(' ').filter(Boolean);
    if (!commit) continue;
    for (const rel of lines.map(l => l.trim()).filter(f => (names ? f === names[0] : f.endsWith('.md') && !f.includes('/')))) changes.push({ commit, parents, rel });
    if (changes.length >= limit) break;
  }
  const kept = changes.slice(0, limit);
  const prefix = (await gitAsync(dir, ['rev-parse', '--show-prefix']))?.toString('utf8').trim() ?? '';
  const spec = (rev, rel) => `${rev}:${prefix}${rel}`;
  const texts = await blobs(dir, kept.flatMap(c => [...(c.parents[0] ? [spec(c.parents[0], c.rel)] : []), spec(c.commit.hash, c.rel)]));
  // A merge's own author and subject are the merger's: the change was made by the last commit of the branch that touched the file.
  const made = await pool(kept, 4, async c => (c.parents.length > 1
    ? commitOf((await gitAsync(dir, ['log', '-1', '--no-merges', `--format=${FORMAT}`, `${c.parents[0]}..${c.parents[1]}`, '--', c.rel]))?.toString('utf8') ?? '')
    : null));
  const runs = recentRuns();
  return kept.map(({ commit, parents, rel }, i) => {
    const before = lf(parents[0] ? texts.get(spec(parents[0], rel)) ?? '' : '');
    const after = lf(texts.get(spec(commit.hash, rel)) ?? '');
    const pr = pullOfSubject(commit.subject);
    const run = runOf(pr, runs);
    const mergedBy = run?.merged?.by ?? null;
    const src = names ? source : `agents/${rel}`;
    const shown = made[i] ?? commit;
    return {
      key: `git:${commit.hash}:${src}`, at: new Date(commit.date).toISOString(), source: src, before, after,
      info: names ? { kind, scope: {} } : { kind: 'base', scope: { agent: rel.replace(/\.md$/, '') } },
      by: 'outside', via: kind === 'builder' ? 'builder' : 'git', inferred: true,
      ...(run && pr ? fromRun(run, pr) : pr ? { ref: { pr: pr.number } } : {}),
      git: { commit: shown.hash.slice(0, 7), author: shown.author, subject: clip(shown.subject, 200), date: commit.date, ...(pr ? { pr: pr.number } : {}), ...(mergedBy ? { mergedBy } : {}), ...approvedBy(run) },
    };
  });
}

const idOf = key => hashOf(key).slice(0, 8);

let backfilling = null;
/**
 * Brings in, once, the history from before the instructions' history existed: the Context tab's log and the agents' log
 * (every entry that changed an instruction text) and the last BACKFILL_DAYS days' commits of agents/*.md and of the
 * prompt builder's document (when it comes from a library's copy), at most BACKFILL_MAX entries, the newest. Only what
 * is older than what the history already holds, with hunks and summary like the new ones. Marked in the snapshot; run
 * again it adds nothing (each imported entry has an id made from where it came from, and one whose text is already
 * recorded is skipped). Reads git without blocking; the files are read and written in one go at the end, so the watch's
 * entries meanwhile are kept. Returns { done, imported }; done: false while there is no snapshot yet (the watch's baseline).
 */
export function backfillInstructions(options = {}) {
  backfilling ??= doBackfill(options).finally(() => (backfilling = null));
  return backfilling;
}

async function doBackfill({
  config = null, configFile = CONFIG_FILE, agentsDir = path.join(ROOT, 'agents'), builderFile, projectsDir = path.join(DATA, 'projects'),
  agentsLog = path.join(DATA, 'agents', 'history.jsonl'), file = HISTORY_FILE, snapshot: snapshotFile = path.join(path.dirname(HISTORY_FILE), 'snapshot.json'),
  days = BACKFILL_DAYS, limit = BACKFILL_MAX, force = false,
} = {}) {
  const first = readSnapshot(snapshotFile);
  if (!first) return { done: false, imported: 0 };
  if (first.backfill?.version === BACKFILL_VERSION && !force) return { done: true, imported: 0 };
  const settings = config ?? (configFile === CONFIG_FILE ? loadConfig() : readJson(configFile, {}));
  const settingsBuilder = builderSettings(settings);
  const builder = builderFile === undefined ? settingsBuilder.file : builderFile;
  const fromLibrary = builder && settingsBuilder.library && builder === settingsBuilder.library.file;
  const gathered = [
    ...await gitHistory(agentsDir, { days, limit }),
    ...(fromLibrary ? await gitHistory(path.dirname(builder), { names: [path.basename(builder)], source: 'prompt_builder', kind: 'builder', days, limit }) : []),
  ];
  // From here on nothing waits: the history and the snapshot are read, changed and written in one go.
  const snapshot = readSnapshot(snapshotFile);
  if (!snapshot) return { done: false, imported: 0 };
  const existing = readEntries(file);
  // What the history recorded itself covers the time since its first look: older than that, and not recorded, is imported.
  const cutoff = [snapshot.at, existing.find(e => !e.imported)?.at].filter(Boolean).sort()[0] ?? now();
  const known = new Set(existing.map(e => e.id));
  const seen = new Set(existing.map(e => `${e.source}\u0000${e.hash}`));
  const found = [...contextHistory(projectsDir), ...agentsHistory(agentsLog, settings), ...gathered].filter(x => x.at < cutoff);
  const made = [];
  for (const x of found.sort((a, b) => b.at.localeCompare(a.at))) {
    if (made.length >= limit) break;
    const entry = makeEntry(x.source, x.info, x.before, x.after, { by: x.by, via: x.via, reason: x.reason ? clip(x.reason, 500) : null, ref: x.ref ?? null, inferred: !!x.inferred, config: settings, at: x.at });
    if (!entry) continue;
    const id = idOf(x.key);
    if (known.has(id) || seen.has(`${entry.source}\u0000${entry.hash}`)) continue;
    known.add(id);
    // Marked as imported; git adds its commit.
    Object.assign(entry, { id, imported: true, ...(x.git ? { git: x.git } : {}) });
    made.push(entry);
  }
  if (made.length) rewrite(file, [...existing, ...made].map((e, i) => ({ e, i })).sort((a, b) => a.e.at.localeCompare(b.e.at) || a.i - b.i).map(x => x.e));
  writeJson(snapshotFile, { ...snapshot, backfill: { version: BACKFILL_VERSION, at: now(), imported: (snapshot.backfill?.imported ?? 0) + made.length } });
  return { done: true, imported: made.length };
}

/** The look of the server's start and its minute, and of the command line: the watch, then once the old history. Never throws. */
export async function tick({ watch = {}, backfill = {} } = {}) {
  const result = watchTick(watch);
  try {
    await backfillInstructions(backfill);
  } catch (error) {
    console.error(`Instructions' history, old entries: ${error.message}`);
  }
  return result;
}
