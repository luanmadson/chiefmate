// The instructions' history: one record of every change to what the agents are told, wherever it was made (the app's
// Context tab, "agents set", a hand edit of the settings, the agents' base texts in agents/, the prompt builder's
// document), with when, who, how, why, and only the lines that changed. Kept in data/instructions/history.jsonl, on
// this computer only (the texts are the owner's notes, sensitive projects' included): no copy of the settings or of
// data/ carries it. The changes made through Chiefmate are recorded as they are saved (recordConfigChange); the rest is
// found by a cheap watch (watchInstructions) that compares the texts with the last ones it saw (snapshot.json).
import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILE, loadAgents, loadConfig, memberSpecs } from './config.mjs';
import { t } from './i18n.mjs';
import { builderSettings, libraryFile } from './prompts.mjs';
import { clip, DATA, ensureDir, now, readJson, ROOT, writeJson } from './util.mjs';

const DIR = path.join(DATA, 'instructions');
export const HISTORY_FILE = path.join(DIR, 'history.jsonl');
const SNAPSHOT_FILE = path.join(DIR, 'snapshot.json');
const SEEN_FILE = path.join(DIR, 'seen.json');
const AGENTS_DIR = path.join(ROOT, 'agents');
// A new kind of source in a later version starts a new baseline instead of reporting every text as new.
const SNAPSHOT_VERSION = 1;

// What one entry may hold: the changed regions with CONTEXT lines around them, each line and the whole capped.
const CONTEXT = 2;
const MAX_LINE = 1000;
const MAX_HUNK_CHARS = 12_000;
const MAX_HUNKS = 40;
// The file is trimmed to the newest KEEP entries once it passes MAX_BYTES.
const MAX_BYTES = 4 * 1024 * 1024;
const KEEP = 1500;
const MAX_REASON = 500;

// ---------- Lines that changed ----------

/**
 * The edit from one list of lines to another, in order: [[" ", line] | ["-", line] | ["+", line], ...]. The common
 * start and end are kept aside, the rest goes through a longest common subsequence; when that part is too big
 * (rows x columns past "max"), it is all removed then all added, and "exact" is false.
 */
export function lineOps(a, b, max = 4_000_000) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ops = a.slice(0, start).map(l => [' ', l]);
  const x = a.slice(start, endA);
  const y = b.slice(start, endB);
  const m = x.length;
  const n = y.length;
  let exact = true;
  if (m * n > max) {
    exact = false;
    ops.push(...x.map(l => ['-', l]), ...y.map(l => ['+', l]));
  } else {
    const table = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) table[i][j] = x[i] === y[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (x[i] === y[j]) {
        ops.push([' ', x[i++]]);
        j++;
      } else if (table[i + 1][j] >= table[i][j + 1]) ops.push(['-', x[i++]]);
      else ops.push(['+', y[j++]]);
    }
    ops.push(...x.slice(i).map(l => ['-', l]), ...y.slice(j).map(l => ['+', l]));
  }
  ops.push(...a.slice(endA).map(l => [' ', l]));
  return { ops, exact };
}

export const lf = s => String(s ?? '').replace(/\r\n?/g, '\n');
// A text's lines; an empty text has none.
const linesOf = s => (s === '' ? [] : s.split('\n'));
export const hashOf = text => createHash('sha256').update(text).digest('hex').slice(0, 16);

/**
 * The changed regions of a text, each with CONTEXT lines around it: [{ before, after, lines }], "before" and "after"
 * the first line's number in each text (from 1), "lines" the edit's lines ([" " | "-" | "+", text]). Each line is cut
 * at MAX_LINE characters; past MAX_HUNKS regions or MAX_HUNK_CHARS characters, the rest is left out ("truncated").
 */
export function hunksOf(before, after) {
  const { ops } = lineOps(linesOf(lf(before)), linesOf(lf(after)));
  const at = [];
  let a = 1;
  let b = 1;
  for (const [op] of ops) {
    at.push([a, b]);
    if (op !== '+') a++;
    if (op !== '-') b++;
  }
  const ranges = [];
  ops.forEach(([op], i) => {
    if (op === ' ') return;
    const from = Math.max(0, i - CONTEXT);
    const to = Math.min(ops.length - 1, i + CONTEXT);
    const last = ranges.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else ranges.push([from, to]);
  });
  const hunks = [];
  let size = 0;
  let truncated = false;
  for (const [from, to] of ranges) {
    if (hunks.length >= MAX_HUNKS) {
      truncated = true;
      break;
    }
    const lines = [];
    for (const [op, line] of ops.slice(from, to + 1)) {
      const text = line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 1)}…` : line;
      if (size + text.length > MAX_HUNK_CHARS) {
        truncated = true;
        break;
      }
      size += text.length;
      lines.push([op, text]);
    }
    if (lines.length) hunks.push({ before: at[from][0], after: at[from][1], lines });
    if (truncated) break;
  }
  return {
    hunks, truncated,
    added: ops.filter(([op]) => op === '+').length, removed: ops.filter(([op]) => op === '-').length,
  };
}

// ---------- The texts that make the agents' instructions ----------

const textOf = v => lf(Array.isArray(v) ? v.join('\n') : v ?? '').trim();
/** A mission's description and its steps' parts, one line per step: inserting a step changes one line. */
const missionText = m => [
  textOf(m?.description), '',
  ...(Array.isArray(m?.steps) ? m.steps : []).map(s => `- ${s?.agent ?? '?'}: ${textOf(s?.part)}`),
  ...(m?.review && typeof m.review === 'object' ? [`- review (${m.review.agent ?? 'manager'}): ${textOf(m.review.part)}`] : []),
].join('\n').trim();

/**
 * Every instruction text of the settings, by where it is: Map(source -> { text, kind, scope }). Only the texts with
 * something written; one emptied leaves the map. Sources: projects.<id>.notes, projects.<id>.agent_notes.<member>,
 * projects.<id>.crew.<member>.extra_instructions, projects.<id>.lead.extra_instructions, projects.<id>.playbook,
 * projects.<id>.prompt_block|prompt_modules|prompt_exclude, crew.<member>.extra_instructions,
 * crew.<member>.live_instructions (its live sessions only), agents.<id>.instructions and missions.<id> (its description
 * and steps).
 */
export function instructionTexts(config) {
  const out = new Map();
  const put = (source, kind, scope, value) => {
    const text = typeof value === 'string' || Array.isArray(value) ? textOf(value) : '';
    if (text) out.set(source, { text, kind, scope });
  };
  for (const [id, p] of Object.entries(config?.projects ?? {})) {
    if (!p || typeof p !== 'object') continue;
    put(`projects.${id}.notes`, 'notes', { project: id }, p.notes);
    for (const [m, v] of Object.entries(p.agent_notes ?? {})) put(`projects.${id}.agent_notes.${m}`, 'agent-notes', { project: id, agent: m }, v);
    for (const [m, spec] of memberSpecs(p.crew)) put(`projects.${id}.crew.${m}.extra_instructions`, 'extra', { project: id, agent: m }, spec?.extra_instructions);
    if (p.lead && typeof p.lead === 'object') put(`projects.${id}.lead.extra_instructions`, 'lead', { project: id, agent: 'lead' }, p.lead.extra_instructions);
    put(`projects.${id}.playbook`, 'playbook', { project: id }, p.playbook);
    for (const key of ['prompt_block', 'prompt_modules', 'prompt_exclude']) put(`projects.${id}.${key}`, 'blocks', { project: id }, p[key]);
  }
  for (const [m, c] of Object.entries(config?.crew ?? {})) {
    put(`crew.${m}.extra_instructions`, 'extra', { agent: m }, c?.extra_instructions);
    put(`crew.${m}.live_instructions`, 'live', { agent: m }, c?.live_instructions);
  }
  for (const [k, a] of Object.entries(config?.agents ?? {})) put(`agents.${k}.instructions`, 'agent', { agent: k }, a?.instructions);
  for (const [k, m] of Object.entries(config?.missions ?? {})) {
    const text = missionText(m);
    if (text) out.set(`missions.${k}`, { text, kind: 'mission', scope: { mission: k, ...(m?.project ? { project: m.project } : {}) } });
  }
  return out;
}

/** The agents' base texts (agents/<x>.md) and the prompt builder's document: Map(source -> { text, kind, scope, file }). */
export function fileTexts({ agentsDir = AGENTS_DIR, builderFile = null } = {}) {
  const out = new Map();
  let names = [];
  try {
    names = readdirSync(agentsDir).filter(f => f.endsWith('.md')).sort();
  } catch {
    names = [];
  }
  for (const name of names) {
    try {
      out.set(`agents/${name}`, { text: lf(readFileSync(path.join(agentsDir, name), 'utf8')), kind: 'base', scope: { agent: name.replace(/\.md$/, '') }, file: path.join(agentsDir, name) });
    } catch {
      // a file being written is read on the next look
    }
  }
  if (builderFile) {
    try {
      out.set('prompt_builder', { text: lf(readFileSync(builderFile, 'utf8')), kind: 'builder', scope: {}, file: builderFile });
    } catch {
      // no document on this computer (yet)
    }
  }
  return out;
}

/** What a source (as instructionTexts names it) is: { kind, scope }, or null for a setting that is no instruction text. */
export function sourceInfo(source) {
  let m;
  if ((m = /^projects.([^.]+).notes$/.exec(source))) return { kind: 'notes', scope: { project: m[1] } };
  if ((m = /^projects.([^.]+).agent_notes.([^.]+)$/.exec(source))) return { kind: 'agent-notes', scope: { project: m[1], agent: m[2] } };
  if ((m = /^projects.([^.]+).crew.([^.]+).extra_instructions$/.exec(source))) return { kind: 'extra', scope: { project: m[1], agent: m[2] } };
  if ((m = /^projects.([^.]+).lead.extra_instructions$/.exec(source))) return { kind: 'lead', scope: { project: m[1], agent: 'lead' } };
  if ((m = /^projects.([^.]+).playbook$/.exec(source))) return { kind: 'playbook', scope: { project: m[1] } };
  if ((m = /^projects.([^.]+).(?:prompt_block|prompt_modules|prompt_exclude)$/.exec(source))) return { kind: 'blocks', scope: { project: m[1] } };
  if ((m = /^crew.([^.]+).extra_instructions$/.exec(source))) return { kind: 'extra', scope: { agent: m[1] } };
  if ((m = /^crew.([^.]+).live_instructions$/.exec(source))) return { kind: 'live', scope: { agent: m[1] } };
  if ((m = /^agents.([^.]+).instructions$/.exec(source))) return { kind: 'agent', scope: { agent: m[1] } };
  return null;
}

// ---------- Labels and one-line summaries ----------

function agentName(config, key, project) {
  if (!key) return '';
  if (key === 'lead') return t('Team lead');
  const spec = project ? memberSpecs(config?.projects?.[project]?.crew).find(([id]) => id === key)?.[1] : null;
  if (spec?.name) return spec.name;
  if (config?.agents?.[key]?.name) return config.agents[key].name;
  try {
    return loadAgents(config)[key]?.name ?? key;
  } catch {
    return key;
  }
}

/** What a source is, in words: "Notes of Shop", "Instructions of Ana in Shop", "Base text of Writer". */
export function labelOf(kind, scope = {}, config = {}) {
  const project = scope.project ? config?.projects?.[scope.project]?.name ?? scope.project : '';
  const agent = agentName(config, scope.agent, scope.project);
  switch (kind) {
    case 'notes': return t('Notes of {project}', { project });
    case 'agent-notes': return t("{project}'s notes for {agent}", { project, agent });
    case 'extra': return project ? t('Instructions of {agent} in {project}', { agent, project }) : t('Instructions of {agent} in every project', { agent });
    case 'live': return t('Instructions of {agent} in live sessions', { agent });
    case 'lead': return t("Team lead's instructions in {project}", { project });
    case 'agent': return t('Own instructions of {agent}', { agent });
    case 'mission': return t('Steps of the mission {mission}', { mission: config?.missions?.[scope.mission]?.name ?? scope.mission });
    case 'playbook': return t("{project}'s playbook", { project });
    case 'blocks': return t("Prompt builder's blocks of {project}", { project });
    case 'base': return t('Base text of {agent}', { agent });
    case 'builder': return t("Prompt builder's document");
    default: return kind;
  }
}

/** One line on what changed: "Notes of Shop: 3 lines added, 1 line removed". */
export function summaryOf(label, { added, removed, was, is }) {
  const what = label;
  if (!is) return t('{what}: text cleared ({removed} {removed:line|lines})', { what, removed });
  if (!was) return t('{what}: new text ({added} {added:line|lines})', { what, added });
  if (added && removed) return t('{what}: {added} {added:line added|lines added}, {removed} {removed:line removed|lines removed}', { what, added, removed });
  if (added) return t('{what}: {added} {added:line added|lines added}', { what, added });
  if (removed) return t('{what}: {removed} {removed:line removed|lines removed}', { what, removed });
  return t('{what}: text changed', { what });
}

// ---------- The record ----------

const fail = (message, code = 400) => Object.assign(new Error(message), { code });

/** A reason as given: null when none; one line, at most MAX_REASON characters. Anything but text is refused. */
export function cleanReason(value) {
  if (value == null || value === '') return null;
  if (typeof value !== 'string') throw fail(t('The reason is a text.'));
  return clip(value, MAX_REASON) || null;
}

/** A reference to where a change came from: { run, pr, plan }, each checked; null when none. */
export function cleanRef(ref = {}) {
  const out = {};
  if (ref.run != null && ref.run !== '') {
    if (typeof ref.run !== 'string' || !/^[\w.-]{1,80}$/.test(ref.run)) throw fail(t('Not a run id: {id}', { id: clip(String(ref.run), 80) }));
    out.run = ref.run;
  }
  for (const key of ['pr', 'plan']) {
    if (ref[key] == null || ref[key] === '') continue;
    const n = Number(String(ref[key]).replace(/^#/, ''));
    if (!Number.isInteger(n) || n < 1 || n > 10_000_000) throw fail(t('Not a number: {value}', { value: clip(String(ref[key]), 40) }));
    out[key] = n;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The link to an audit's proposal, "<library>/<path of the document>#<proposal>": { library, path, proposal }, the document
 * as libraryFile reads it (a library of the settings, no "..") and the proposal a number or short label. null when none.
 */
export function cleanAudit(value, config) {
  if (value == null || value === '') return null;
  const hint = t('Use <library>/<path of the audit document>#<proposal>, such as notes/audits/week-1.md#3.');
  const raw = typeof value === 'string' ? value.trim() : '';
  const cut = raw.lastIndexOf('#');
  if (cut < 1 || raw.length > 400 || /[\u0000-\u001f]/.test(raw)) throw fail(`${t('Not a link to an audit proposal.')} ${hint}`);
  const proposal = raw.slice(cut + 1).trim();
  if (!/^[\w.-]{1,40}$/.test(proposal)) throw fail(`${t('Not a proposal of the audit: {value}', { value: clip(proposal, 40) })}. ${hint}`);
  const place = libraryFile(config, raw.slice(0, cut));
  if (!place) throw fail(`${t('Not a document of a library.')} ${hint}`);
  if (!place.known) throw fail(t('Unknown library: {id}', { id: clip(place.id, 40) }));
  return { library: place.id, path: place.path, proposal };
}

/** An audit link for the screen: with the viewer's address ({ path }) when the document is on this computer. */
function auditView(audit, config, workspaces) {
  if (!audit) return audit;
  try {
    const place = libraryFile(config, `${audit.library}/${audit.path}`, workspaces);
    return place && existsSync(place.file) ? { ...audit, open: { path: place.file } } : audit;
  } catch {
    return audit;
  }
}

export function readEntries(file = HISTORY_FILE) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const list = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e && typeof e === 'object' && e.id) list.push(e);
    } catch {
      // a broken line is skipped
    }
  }
  return list;
}

export function rewrite(file, entries) {
  ensureDir(path.dirname(file));
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, entries.map(e => `${JSON.stringify(e)}\n`).join(''));
  try {
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

function append(entries, file) {
  if (!entries.length) return;
  ensureDir(path.dirname(file));
  appendFileSync(file, entries.map(e => `${JSON.stringify(e)}\n`).join(''));
  try {
    if (statSync(file).size > MAX_BYTES) rewrite(file, readEntries(file).slice(-KEEP));
  } catch {
    // trimmed on the next one
  }
}

/** One entry from a source's text before and after (either may be ""): null when nothing changed. */
export function makeEntry(source, info, before, after, { by, via, reason = null, ref = null, inferred = false, config, at = now() }) {
  const was = lf(before);
  const is = lf(after);
  if (was === is) return null;
  const diff = hunksOf(was, is);
  const label = labelOf(info.kind, info.scope, config);
  return {
    id: randomBytes(4).toString('hex'), at, scope: info.scope, source, kind: info.kind, label, by, via,
    ...(inferred ? { inferred: true } : {}), ...(reason ? { reason } : {}), ...(ref ? { ref } : {}),
    summary: summaryOf(label, { added: diff.added, removed: diff.removed, was: !!was, is: !!is }),
    added: diff.added, removed: diff.removed, hash: hashOf(is), hunks: diff.hunks, ...(diff.truncated ? { truncated: true } : {}),
  };
}

/** The snapshot of what the watch saw last, or null when there is none or it is damaged. */
export function readSnapshot(file = SNAPSHOT_FILE) {
  const s = readJson(file, null);
  return s && typeof s === 'object' && s.version === SNAPSHOT_VERSION && s.texts && typeof s.texts === 'object' ? s : null;
}

const asSnapshot = map => Object.fromEntries([...map].map(([source, x]) => [source, { hash: hashOf(x.text), text: x.text, kind: x.kind, scope: x.scope }]));

/**
 * Records the instruction changes between two versions of the settings (what instructionTexts finds), one entry per
 * text that changed. by: owner | manager | agent:<key>; via: app | cli; reason and ref ({ run, pr, plan }): optional.
 * file: the history (null records nothing: a test's settings saved nowhere). The watch's snapshot takes the new texts,
 * so the watch doesn't report them again. Returns the entries.
 */
export function recordConfigChange(before, after, { by = 'owner', via = 'app', reason = null, ref = null, file = HISTORY_FILE, snapshot: snapshotFile = file === HISTORY_FILE ? SNAPSHOT_FILE : null } = {}) {
  if (!file) return [];
  const why = cleanReason(reason);
  const from = cleanRef(ref ?? {});
  const was = instructionTexts(before);
  const is = instructionTexts(after);
  const at = now();
  const entries = [];
  for (const source of new Set([...was.keys(), ...is.keys()])) {
    const e = makeEntry(source, is.get(source) ?? was.get(source), was.get(source)?.text ?? '', is.get(source)?.text ?? '', { by, via, reason: why, ref: from, config: after, at });
    if (e) entries.push(e);
  }
  append(entries, file);
  if (entries.length && snapshotFile) {
    const snapshot = readSnapshot(snapshotFile);
    if (snapshot) {
      for (const e of entries) {
        if (is.has(e.source)) snapshot.texts[e.source] = asSnapshot(new Map([[e.source, is.get(e.source)]]))[e.source];
        else delete snapshot.texts[e.source];
      }
      writeJson(snapshotFile, snapshot);
    }
  }
  return entries;
}

// ---------- The watch: hand edits, the base texts, the prompt builder ----------

// The manager's turns lately ({ from, to }), told by src/manager.mjs: an edit in the same window was likely its own.
const turns = [];
export function noteManagerTurn(from, to = now()) {
  if (!from) return;
  turns.push({ from, to });
  const day = Date.now() - 86_400_000;
  while (turns.length > 50 || (turns.length && Date.parse(turns[0].to) < day)) turns.shift();
}
const managerWithin = (from, to) => turns.some(x => !from || (x.to >= from && x.from <= to));

// What explains a change the watch found (for a base text or the builder's library copy: git's author and pull request).
// Each function gets (entry, { before, after, file }) and returns fields to set on it ({ by, via, reason, ref }), or null.
const explainers = [];
export function explainWith(fn) {
  if (!explainers.includes(fn)) explainers.push(fn);
}

function stampOf(file) {
  try {
    const s = statSync(file);
    return [s.mtimeMs, s.size];
  } catch {
    return null;
  }
}

/**
 * Compares the instruction texts with the snapshot of the last look (data/instructions/snapshot.json) and records
 * each change no entry explains as made outside the app: by "manager" when one of its turns ran since the last look
 * (or now: managerNow), else "outside"; always "inferred". The first look (or a damaged snapshot) only takes the
 * baseline. A look with nothing changed (the files' times and sizes) reads no text. Returns { baseline, entries }.
 */
export function watchInstructions({ configFile = CONFIG_FILE, config = null, agentsDir = AGENTS_DIR, builderFile, managerNow = false, file = HISTORY_FILE, snapshot: snapshotFile = SNAPSHOT_FILE, at = now() } = {}) {
  const settings = config ?? (configFile === CONFIG_FILE ? loadConfig() : readJson(configFile, {}));
  const builder = builderFile === undefined ? builderSettings(settings).file : builderFile;
  let agentFiles = [];
  try {
    agentFiles = readdirSync(agentsDir).filter(f => f.endsWith('.md')).sort();
  } catch {
    agentFiles = [];
  }
  const stamps = {
    config: stampOf(configFile),
    agents: Object.fromEntries(agentFiles.map(f => [f, stampOf(path.join(agentsDir, f))])),
    builder: builder ? [builder, stampOf(builder)] : null,
  };
  const snapshot = readSnapshot(snapshotFile);
  if (snapshot && JSON.stringify(snapshot.stamps) === JSON.stringify(stamps) && !config) return { baseline: false, entries: [] };
  const current = new Map([...instructionTexts(settings), ...fileTexts({ agentsDir, builderFile: builder })]);
  const texts = asSnapshot(current);
  if (!snapshot) {
    writeJson(snapshotFile, { version: SNAPSHOT_VERSION, at, checked: at, stamps, texts });
    return { baseline: true, entries: [] };
  }
  const hashNow = source => (current.has(source) ? texts[source].hash : hashOf(''));
  const changed = [...new Set([...Object.keys(snapshot.texts), ...current.keys()])].filter(s => (snapshot.texts[s]?.hash ?? hashOf('')) !== hashNow(s));
  // The history is read only when a text changed (the settings are saved for many other reasons).
  const last = changed.length ? new Map(readEntries(file).map(e => [e.source, e])) : new Map();
  const manager = managerNow || managerWithin(snapshot.checked, at);
  const entries = [];
  for (const source of changed) {
    const was = snapshot.texts[source];
    const is = current.get(source);
    // Saved through Chiefmate since: already recorded.
    if (last.get(source)?.hash === hashNow(source)) continue;
    const info = is ?? { kind: was.kind, scope: was.scope ?? {} };
    const via = source.startsWith('agents/') ? 'git' : source === 'prompt_builder' ? 'builder' : 'file';
    const e = makeEntry(source, info, was?.text ?? '', is?.text ?? '', { by: manager ? 'manager' : 'outside', via, inferred: true, config: settings, at });
    if (!e) continue;
    for (const explain of explainers) {
      try {
        Object.assign(e, explain(e, { before: was?.text ?? '', after: is?.text ?? '', file: is?.file ?? null }) ?? {});
      } catch {
        // an explanation that fails leaves the entry as found
      }
    }
    entries.push(e);
  }
  append(entries, file);
  writeJson(snapshotFile, { version: SNAPSHOT_VERSION, at: snapshot.at ?? at, checked: at, ...(snapshot.backfill ? { backfill: snapshot.backfill } : {}), stamps, texts });
  return { baseline: false, entries };
}

/** The watch for the server's start and its periodic look: never throws; the same failure is logged once. */
let lastFailure = null;
export function watchTick(options = {}) {
  try {
    const result = watchInstructions(options);
    lastFailure = null;
    return result;
  } catch (error) {
    if (error.message !== lastFailure) console.error(`Instructions' history: ${error.message}`);
    lastFailure = error.message;
    return { baseline: false, entries: [], error: error.message };
  }
}

// ---------- Reading it, the owner's read mark, and the notes added later ----------

const matches = (e, { project, agent, global }) =>
  (!project || e.scope?.project === project || (global && !e.scope?.project)) && (!agent || e.scope?.agent === agent);

// The owner's read mark: { at, ids }, everything recorded until "at" read, and the entries opened one by one since.
const readMark = (file = SEEN_FILE) => {
  const s = readJson(file, null);
  return { at: typeof s?.at === 'string' ? s.at : null, ids: new Set(Array.isArray(s?.ids) ? s.ids.filter(x => typeof x === 'string') : []) };
};
// New for the owner: recorded after the owner last marked them all read, not opened since, and not the owner's own.
const isNew = (e, seen) => e.by !== 'owner' && (!seen.at || e.at > seen.at) && !seen.ids.has(e.id);
// The entries opened one by one that are kept: the newest, at most.
const MAX_READ_IDS = 500;

/**
 * The history, newest first: { entries, total, new, seenAt }. project: its entries (global: with the ones of the whole
 * installation, such as the general crew's and the base texts); agent: one agent's; limit: at most (1 to 200, 50 by
 * default); id: that entry only. Each entry says whether it is new for the owner ("new").
 */
export function instructionsView({ project = null, agent = null, global = false, limit = 50, id = null, file = HISTORY_FILE, seen: seenFile = SEEN_FILE, config = null, workspaces = undefined } = {}) {
  const seen = readMark(seenFile);
  const all = readEntries(file).reverse();
  const list = id ? all.filter(e => e.id === id) : all.filter(e => matches(e, { project, agent, global }));
  const n = Math.min(200, Math.max(1, Number(limit) || 50));
  return {
    entries: list.slice(0, n).map(e => ({ ...e, ...(e.audit ? { audit: auditView(e.audit, config ?? (config = loadConfig()), workspaces) } : {}), new: isNew(e, seen) })),
    total: list.length, new: list.filter(e => isNew(e, seen)).length, seenAt: seen.at,
  };
}

let counted = null;
/** The counts for the app's state, read again only when the files changed: { total, new }. */
export function instructionCounts(file = HISTORY_FILE) {
  const key = JSON.stringify([stampOf(file), stampOf(SEEN_FILE)]);
  if (counted?.key !== key) {
    const seen = readMark();
    const all = readEntries(file);
    counted = { key, value: { total: all.length, new: all.filter(e => isNew(e, seen)).length } };
  }
  return counted.value;
}

/** Every change, oldest first, each saying whether it is new for the owner ("new"): for the Context section (src/agentcontext.mjs). */
export function changesSeen({ file = HISTORY_FILE, seen: seenFile = SEEN_FILE } = {}) {
  const seen = readMark(seenFile);
  return readEntries(file).map(e => ({ ...e, new: isNew(e, seen) }));
}

/**
 * The owner read them: with "ids" (entries' ids, at most 200), those entries, opened one by one; else what was recorded
 * until "until" (the newest entry by default), every one. Returns { seenAt }.
 */
export function markInstructionsRead({ until = null, ids = null, file = HISTORY_FILE, seen: seenFile = SEEN_FILE } = {}) {
  if (until != null && (typeof until !== 'string' || Number.isNaN(Date.parse(until)))) throw fail(t('Not a date: {value}', { value: clip(String(until), 40) }));
  if (ids != null && (!Array.isArray(ids) || ids.length > 200 || ids.some(id => typeof id !== 'string' || !/^[a-f0-9]{8}$/.test(id)))) {
    throw fail(t("Not an entry of the instructions' history: {id}", { id: clip(String(Array.isArray(ids) ? ids.find(id => typeof id !== 'string' || !/^[a-f0-9]{8}$/.test(id)) : ids), 40) }));
  }
  const was = readMark(seenFile);
  if (ids) {
    // only the ones still new by date are worth keeping; the newest first when there are too many
    const at = new Map(readEntries(file).map(e => [e.id, e.at]));
    const keep = [...new Set([...was.ids, ...ids])].filter(id => at.has(id) && (!was.at || at.get(id) > was.at))
      .sort((a, b) => String(at.get(b)).localeCompare(String(at.get(a)))).slice(0, MAX_READ_IDS);
    writeJson(seenFile, { at: was.at, ids: keep });
    return { seenAt: was.at };
  }
  const at = until ?? readEntries(file).at(-1)?.at ?? now();
  if (!was.at || at > was.at) {
    const ids = readEntries(file).filter(e => was.ids.has(e.id) && e.at > at).map(e => e.id);
    writeJson(seenFile, { at, ...(ids.length ? { ids } : {}) });
  }
  return { seenAt: !was.at || at > was.at ? at : was.at };
}

/**
 * Says why a change was made, or where it came from, after it was recorded (a hand edit the manager explains):
 * reason, { run, pr, plan } and audit ("<library>/<document>#<proposal>"), at least one. by: owner | manager. Returns the entry.
 */
export function noteInstruction(id, { reason, run, pr, plan, audit, by = 'owner' } = {}, { file = HISTORY_FILE, config = null } = {}) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}$/.test(id)) throw fail(t('Not an entry of the instructions\' history: {id}', { id: clip(String(id ?? ''), 40) }));
  const why = cleanReason(reason);
  const ref = cleanRef({ run, pr, plan });
  const linked = cleanAudit(audit, audit == null || audit === '' ? {} : config ?? loadConfig());
  if (!why && !ref && !linked) throw fail(t('Say why (--reason) or where it came from (--run, --pr, --plan, --audit).'));
  const entries = readEntries(file);
  const entry = entries.find(e => e.id === id);
  if (!entry) throw fail(t('Not an entry of the instructions\' history: {id}', { id }), 404);
  if (why) entry.reason = why;
  if (ref) entry.ref = { ...(entry.ref ?? {}), ...ref };
  if (linked) entry.audit = linked;
  entry.noted = { at: now(), by: by === 'manager' ? 'manager' : 'owner' };
  rewrite(file, entries);
  return entry;
}

/**
 * Whether the manager's final review of a run (src/leads.mjs, managerReview) may say why this change was made: one
 * recorded since the review started, of the run's project or of no project (a text of the whole crew). It explains its
 * own hand edits, never an older change nor another project's.
 */
export function reviewMayNote(entry, run) {
  const since = Date.parse(run?.review?.started ?? '');
  if (!entry || !Number.isFinite(since) || !(Date.parse(entry.at) >= since)) return false;
  return !entry.scope?.project || entry.scope.project === run.project;
}

// ---------- On the command line ----------

const BY = { owner: 'the owner', manager: 'the manager', outside: 'outside the app' };
const whoText = e => `${BY[e.by] ?? (String(e.by).startsWith('agent:') ? String(e.by).slice(6) : e.by)}${e.inferred ? ' (inferred)' : ''}, ${e.via}`;
const refText = ref => [ref?.run ? `run ${ref.run}` : '', ref?.pr ? `PR #${ref.pr}` : '', ref?.plan ? `board item #${ref.plan}` : ''].filter(Boolean).join(', ');

// What git says of a change to a base text or the builder's document: "abc1234 by Ana, PR #7 (merged by the owner): subject".
const gitText = g => `${g.commit ?? ''}${g.author ? ` by ${g.author}` : ''}${g.pr ? `, PR #${g.pr}` : ''}${g.mergedBy ? ` (merged by ${BY[g.mergedBy] ?? g.mergedBy})` : ''}${g.subject ? `: ${g.subject}` : ''}`;

/** One entry as text: its line, and with "full" its changed lines ("@@ -before +after @@" before each region). */
export function entryText(e, { full = false, date = x => x } = {}) {
  const out = [`${e.new ? 'NEW ' : ''}${e.id}  ${date(e.at)}  ${e.summary}`, `    by ${whoText(e)} · ${e.source}`];
  if (e.reason) out.push(`    why: ${e.reason}`);
  if (e.ref) out.push(`    from: ${refText(e.ref)}`);
  if (e.audit) out.push(`    audit: ${e.audit.library}/${e.audit.path}#${e.audit.proposal}`);
  if (e.git) out.push(`    git: ${gitText(e.git)}`);
  if (!full) return out.join('\n');
  for (const h of e.hunks ?? []) {
    out.push(`@@ -${h.before} +${h.after} @@`);
    for (const [op, line] of h.lines) out.push(`${op} ${line}`);
  }
  if (e.truncated) out.push('(more changes left out: the entry keeps only the first ones)');
  return out.join('\n');
}

