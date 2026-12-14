// The crew's memory, in five drawers (docs/crew.md, "Its memory, in five drawers"): what a crew member reads at the start
// of its work and updates at its end, each kind of line in its own place, every drawer whole (nothing is cut):
// 1. the owner's decisions (data/owner-decisions.md): what the owner decided, with the date and their words, for every
//    agent; each line holds in every project ("[all]") or in one ("[<project>]");
// 2. the project's technical notes (data/projects/<id>/memory.md, the project's memory): for everyone working on it;
// 3. the agent's craft (data/agents/<id>/craft.md): what it learned of its work, true in every project;
// 4. its pitfalls in the project (data/agents/<key>/memory/<project>.md, its whole memory there until 2026-12-12);
// 5. its fronts of work in the project (<project>.now.md): where each stands and its next step; one not updated for
//    STALE_FRONT_DAYS or more is marked so where it is read (frontsShown), as its next step may be done or decided by then.
// The agent never gives a drawer back whole: it says only what changed, one entry per line (applyMemory), and Chiefmate
// puts each in its drawer with the date. What it drops or closes, and a front's text it rewrites, goes to the drawer's
// archive (<file>.archive.md): no line is ever deleted. A block in the old form (the whole memory, from a step or a live
// session that started before the drawers) only adds the lines no drawer has yet, to its pitfalls (mergeWhole): it never
// takes one out.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  agentCraftFile, agentLessonsFile, agentMemoryFile, agentNowFile, droppedArchiveFile, droppedFile, droppedMemoryLines, lessonLines,
  previousMemoryFile, readAgentLessons, readAgentMemory, readDroppedLines,
} from './agents.mjs';
import { t } from './i18n.mjs';
import { memoryFile, readMemory, takeBlock } from './leads.mjs';
import { DATA, ensureDir } from './util.mjs';

/** The owner's decisions, for the whole crew. */
export const decisionsFile = () => path.join(DATA, 'owner-decisions.md');
/** Where what leaves a drawer goes: beside it, never read by an agent, never deleted. */
export const archiveOf = file => file.replace(/\.md$/, '.archive.md');

/** The drawers, in the order an agent reads them. */
export const DRAWERS = ['decisions', 'notes', 'craft', 'pitfalls', 'now'];

const readText = file => {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
};
const writeText = (file, text) => {
  ensureDir(path.dirname(file));
  writeFileSync(file, text.trim() ? `${text.trim()}\n` : '');
};
const day = at => at.toISOString().slice(0, 10);

// A line's own words, to compare two lines: no dash, date or scope in front, lowercase, the spaces folded.
const bodyOf = line => String(line ?? '').trim().replace(/^[-*•]\s*/, '').replace(/^\d{4}-\d{2}-\d{2}\s+/, '').replace(/^\[[^\]]*\]\s*/, '');
const norm = line => bodyOf(line).toLowerCase().replace(/\s+/g, ' ').trim();
// A drawer's lines: no headings, no blank lines, no note of the old ceiling.
const ownLines = text => String(text ?? '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#') && !/^\(cut at \d+ characters/.test(l));
/** Whether a text already holds a line: the same words, or a longer line that contains them. */
const holds = (text, line) => {
  const n = norm(line);
  return !!n && ownLines(text).some(l => norm(l).includes(n));
};

// ---------- 1. The owner's decisions ----------

const SCOPE = /^[-*•]\s*(?:\d{4}-\d{2}-\d{2}\s+)?\[([^\]]+)\]/;
/** Where a decision holds, as written: "all", a project's id, or several, comma-separated (a line with no scope holds everywhere). */
export const scopeOf = line => (SCOPE.exec(String(line ?? '').trim())?.[1] ?? 'all').trim();
/** The projects a decision holds in, one each: ["all"], or the ids of its scope ("[shop, site]" gives both). */
export const scopesOf = line => {
  const ids = scopeOf(line).split(',').map(s => s.trim()).filter(Boolean);
  return ids.length ? ids : ['all'];
};
/** Whether a decision holds in a project: one for every project does, and one that names it among its projects. */
export const holdsIn = (line, projectId) => scopesOf(line).some(s => s === 'all' || s === projectId);

/** The owner's decisions that hold in a project (those for every project and those naming it), oldest first; all of them with no project. */
export function readDecisions(projectId = null) {
  return readText(decisionsFile()).split('\n').filter(l => l.trim())
    .filter(l => !projectId || holdsIn(l, projectId)).join('\n');
}

/**
 * Records a decision of the owner's: "- <date> [<project, several comma-separated, or all>] <what> (<who recorded it>)";
 * `project` is an id, several (a list, or comma-separated) or "all". { added, chars }.
 */
export function addDecision(text, { project = 'all', by = null, at = new Date() } = {}) {
  const what = String(text ?? '').replace(/\s+/g, ' ').trim();
  const before = readText(decisionsFile());
  if (!what || holds(before, what)) return { added: false, chars: before.length };
  const ids = [project ?? 'all'].flat().flatMap(p => String(p).split(',')).map(s => s.trim()).filter(Boolean);
  const scope = !ids.length || ids.includes('all') ? 'all' : [...new Set(ids)].join(', ');
  const line = `- ${day(at)} [${scope}] ${what}${by ? ` (${String(by).replace(/\s+/g, ' ').trim()})` : ''}`;
  const body = before ? `${before}\n${line}` : line;
  writeText(decisionsFile(), body);
  return { added: true, chars: body.length };
}

/** Takes out a decision by its number as decisions lists them (1 the oldest, all projects), to the archive: the line, or null. */
export function removeDecision(n, { at = new Date(), by = 'owner' } = {}) {
  const lines = readText(decisionsFile()).split('\n').filter(l => l.trim());
  const i = Number(n) - 1;
  if (!Number.isInteger(i) || i < 0 || i >= lines.length) return null;
  const [gone] = lines.splice(i, 1);
  writeText(decisionsFile(), lines.join('\n'));
  toArchive(decisionsFile(), [gone], { at, by });
  return gone;
}

// ---------- 3. Its craft, 4. its pitfalls ----------

/** Its craft: what it learned of its work, in every project. */
export const readCraft = key => (key ? readText(agentCraftFile(key)) : '');

/** Adds a dated line to a drawer's file, unless the drawer already holds it: whether it was added. */
function addLine(file, text, { at, source = null }) {
  const what = String(text ?? '').replace(/\s+/g, ' ').trim();
  const before = readText(file);
  if (!what || holds(before, what)) return false;
  writeText(file, `${before ? `${before}\n` : ''}- ${day(at)} ${what}${source ? ` (${source})` : ''}`);
  return true;
}

// ---------- 5. Its fronts of work ----------

/** Its fronts of work in a project, as written: "### <front> (updated <date>)" and a few lines each. */
export const readNow = (key, projectId) => (key ? readText(agentNowFile(key, projectId)) : '');

/** Days without an update past which a front is marked where it is read: its next step may be done, or decided, by then. */
export const STALE_FRONT_DAYS = 2;

/**
 * The fronts as a crew member reads them: each one not updated for STALE_FRONT_DAYS days or more gets "[not updated for
 * N days]" on its heading and, when any does, one sentence after them says to check it before following it (CH-876: a
 * front waiting for the owner's approval, read two days after the owner gave it, was taken to the owner again). The
 * drawer itself is never changed.
 */
export function frontsShown(text, { owner = 'the owner', at = new Date() } = {}) {
  const today = Date.parse(day(at));
  let stale = 0;
  const lines = String(text ?? '').split('\n').map(line => {
    const m = /^###\s.*\(updated (\d{4}-\d{2}-\d{2})\)\s*$/i.exec(line);
    const days = m ? Math.round((today - Date.parse(m[1])) / 86_400_000) : 0;
    if (days < STALE_FRONT_DAYS) return line;
    stale++;
    return `${line} [not updated for ${days} days]`;
  });
  if (!stale) return text;
  return `${lines.join('\n')}\n\n(A front not updated for ${STALE_FRONT_DAYS} days or more may no longer hold: its next step may be done already, or what it waits for decided. Before following it, or telling ${owner} it is pending, check it (the main branch's git log, the board, ${owner}'s decisions), then rewrite it or close it in your memory block.)`;
}

const frontName = heading => heading.replace(/^#+\s*/, '').replace(/\s*\(updated [^)]*\)\s*$/i, '').trim();
const frontKey = name => String(name ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** The fronts of a "now" drawer: [{ name, text }] (text: the heading and its lines). */
function fronts(text) {
  const list = [];
  for (const line of String(text ?? '').split('\n')) {
    if (/^###\s/.test(line)) list.push({ name: frontName(line), lines: [line] });
    else if (list.length) list.at(-1).lines.push(line);
    else if (line.trim()) list.push({ name: '', lines: [line] });
  }
  return list.map(f => ({ name: f.name, text: f.lines.join('\n').trim() }));
}

// ---------- What an agent reads ----------

/**
 * The drawers a crew member reads in a project, in order: [{ key, source, heading, text }]. key: the agent's key (its
 * craft, pitfalls and fronts); name: its name; owner: the owner's name.
 */
export function memoryDrawers(config, { key, projectId, name, at = new Date() }) {
  const owner = config.owner || 'the owner';
  const projectName = config.projects?.[projectId]?.name ?? projectId;
  const own = String(key ?? '').split('@')[0];
  return [
    { key: 'decisions', source: 'data/owner-decisions.md', heading: `${owner}'s decisions (recorded with the date and ${owner}'s own words; for the whole crew)`, text: readDecisions(projectId) },
    { key: 'notes', source: `data/projects/${projectId}/memory.md`, heading: `The technical notes of ${projectName} (for everyone working on it)`, text: readMemory(projectId) },
    { key: 'craft', source: `data/agents/${own}/craft.md`, heading: `Your craft (${name}'s own, in every project)`, text: readCraft(key) },
    { key: 'pitfalls', source: `data/agents/${key}/memory/${projectId}.md`, heading: `Your pitfalls in ${projectName} (${name}'s own)`, text: readAgentMemory(key, projectId) },
    { key: 'now', source: `data/agents/${key}/memory/${projectId}.now.md`, heading: `In progress: your fronts of work in ${projectName} (${name}'s own)`, text: frontsShown(readNow(key, projectId), { owner, at }) },
  ];
}

/**
 * How a crew member updates its drawers, in its steps and in its live sessions alike. live: a "Work now" session, which
 * sends the block when something lasting comes up, not only at its end.
 */
export function memoryRule(config, projectName, { live = false } = {}) {
  const owner = config.owner || 'the owner';
  const when = live
    ? `When something lasting comes up here (a decision of ${owner}'s, a pitfall, a front of work that moves) and when the work comes to an end, end that message`
    : 'At the very end of your last message, after your report, end it';
  return [
    `${when} with what changed in your memory, one entry per line, in a block fenced exactly like this:`,
    '~~~agent-memory',
    `decision: <what ${owner} decided for ${projectName}, with ${owner}'s own words in quotes>`,
    `decision for all: <a decision of ${owner}'s that holds in every project>`,
    `note: <a technical fact of ${projectName} that anyone working on it needs>`,
    'craft: <a lesson of your craft that holds in any project>',
    'pitfall: Before <X>, always <Y>: on <date>, <what went wrong>.',
    'now <front>: <where this front of work stands, in a few lines; the last one "Next: <the next step>">',
    'done: <a front of work that came to an end>',
    'drop: <the first words of a line, in any drawer, that no longer holds>',
    '~~~',
    `Only the entries that change, never a drawer whole: Chiefmate puts each line in its drawer with the date and takes the block out of ${live ? `what ${owner} reads` : 'your report'}; what you drop, close or rewrite goes to an archive, never deleted. When what you learn makes a line of any drawer untrue (a decision replaced, a fact that changed, something now done), drop that line in the same block and write what holds now: a line left there is read as true. Decisions, notes, craft and pitfalls hold what stays true; a state that will change (off until someone approves, waiting for an answer, a pull request open) goes only in a front of work. A front is rewritten whole at its next update, so a lasting fact goes in a note, not only in a front. Nothing is cut, so keep each line short and plain. Leave out the history of tasks (git and the board keep it), what is read fresh each time (a pull request's status, today's numbers), what your instructions already say, and secrets, passwords or personal data. With nothing to change, send no block.`,
  ];
}

/** The drawers as a prompt shows them: a heading each, and its text or "(empty)". */
export const drawerLines = drawers => drawers.flatMap(d => ['', `### ${d.heading}`, d.text || '(empty)']);

/**
 * A crew member's own part of a step's prompt (src/runs.mjs, promptParts): its lessons, its craft, pitfalls and fronts
 * (the decisions and the project's notes come before, each in its part), where what they name stands now (mark: a
 * function of their text, nowNote in src/prcites.mjs, giving '' when there is nothing to say), the lines it dropped
 * lately from its old whole memory, and how to update them.
 */
export function ownMemoryLines(config, { key, projectId, name, mark = () => '' }) {
  const drawers = memoryDrawers(config, { key, projectId, name }).filter(d => ['craft', 'pitfalls', 'now'].includes(d.key));
  const projectName = config.projects?.[projectId]?.name ?? projectId;
  const now = String(mark(drawers.map(d => d.text).join('\n')) ?? '').trim();
  return [
    ...lessonLines(readAgentLessons(key, projectId)),
    '',
    `## Your memory (${name}'s own; kept whole, nothing is cut)`,
    'Your decisions and notes above, and these three drawers below, are what you know from earlier work. Read them all before you start.',
    ...drawerLines(drawers),
    ...(now ? ['', now] : []),
    ...droppedMemoryLines(readDroppedLines(key, projectId, { memory: memoryDrawers(config, { key, projectId, name }).map(d => d.text).join('\n') })),
    '',
    ...memoryRule(config, projectName),
  ];
}

// ---------- What an agent says ----------

const TAG = /^(?:[-*•]\s*)?(decision for all|decision|note|craft|pitfall|now(?:\s+[^:]+)?|done|drop)\s*:\s*(.*)$/i;

/**
 * The entries of a memory block: { whole, entries: [{ kind, text, front, lines }] }. whole: the block is a memory in the
 * old form (its first line is not an entry), to merge (mergeWhole). A line that is not an entry goes on the one before:
 * a front's next line, or more words of the same entry.
 */
export function parseMemory(body) {
  const lines = String(body ?? '').split('\n');
  const first = lines.find(l => l.trim());
  if (!first || !TAG.test(first.trim())) return { whole: true, entries: [] };
  const entries = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const m = TAG.exec(line);
    if (m) {
      const tag = m[1].toLowerCase().replace(/\s+/g, ' ');
      if (tag.startsWith('now')) entries.push({ kind: 'now', front: m[1].slice(3).trim() || 'General', lines: m[2].trim() ? [m[2].trim()] : [] });
      else entries.push({ kind: tag === 'decision for all' ? 'decision-all' : tag, text: m[2].trim() });
      continue;
    }
    const last = entries.at(-1);
    if (!last) continue;
    if (last.kind === 'now') last.lines.push(line);
    else last.text = `${last.text} ${line}`.trim();
  }
  return { whole: false, entries };
}

/** The memory block a crew member's message ends with, taken out of it: { memory (or null), report }. */
export function takeMemoryBlock(text) {
  const { body, report } = takeBlock(text, 'agent-memory');
  return { memory: body, report };
}

/** Moves lines to a drawer's archive, with when and who. */
function toArchive(file, lines, { at, by }) {
  if (!lines.length) return;
  ensureDir(path.dirname(file));
  appendFileSync(archiveOf(file), `${lines.map(l => `- ${day(at)} out (${by}): ${bodyOf(l)}`).join('\n')}\n`);
}

/**
 * Takes out the line a "drop:" names, in the drawers the agent may change: its pitfalls, its craft, the project's notes
 * and the decisions that hold there. Only when one line alone starts with those words (or, failing that, holds them):
 * the drawer it left, or null.
 */
function dropLine(words, { key, projectId, at, by }) {
  const files = [
    ['pitfalls', agentMemoryFile(key, projectId)], ['craft', agentCraftFile(key)], ['notes', memoryFile(projectId)], ['decisions', decisionsFile()],
  ];
  const wanted = norm(words);
  if (wanted.length < 8) return null;
  const find = test => files.flatMap(([drawer, file]) => readText(file).split('\n').map((l, i) => ({ drawer, file, i, l }))
    .filter(x => x.l.trim() && !x.l.trim().startsWith('#') && (drawer !== 'decisions' || holdsIn(x.l, projectId)) && test(norm(x.l))));
  let found = find(n => n.startsWith(wanted));
  if (!found.length) found = find(n => n.includes(wanted));
  if (found.length !== 1) return null;
  const [{ drawer, file, i, l }] = found;
  const lines = readText(file).split('\n');
  lines.splice(i, 1);
  writeText(file, lines.join('\n'));
  toArchive(file, [l], { at, by });
  return drawer;
}

// A front's lines, with no heading: what it says, whatever the day it was updated.
const frontBody = text => text.split('\n').filter(l => !/^###\s/.test(l)).join('\n').trim();

/**
 * Writes or replaces a front of work; done: closes it, to the archive. A front rewritten with other words leaves its
 * previous text in the archive, so nothing it said is lost. Whether anything changed.
 */
function setFront(file, entry, { at, by, done = false }) {
  const list = fronts(readText(file));
  const k = frontKey(entry.front);
  const i = list.findIndex(f => frontKey(f.name) === k);
  const toArchiveAs = (front, what) => appendFileSync(archiveOf(file), `${front.text.replace(/^(###[^\n]*)/, `$1 · ${what} ${day(at)} (${by})`)}\n\n`);
  if (done) {
    if (i < 0) return false;
    const [gone] = list.splice(i, 1);
    toArchiveAs(gone, 'closed');
  } else {
    if (!entry.lines.length) return false;
    const text = [`### ${entry.front} (updated ${day(at)})`, ...entry.lines].join('\n');
    if (i >= 0) {
      if (frontBody(list[i].text) !== frontBody(text)) toArchiveAs(list[i], 'rewritten');
      list[i] = { name: entry.front, text };
    } else list.push({ name: entry.front, text });
  }
  writeText(file, list.map(f => f.text).join('\n\n'));
  return true;
}

/**
 * A memory in the old form (the whole memory, from a step or a live session that started before the drawers): each line
 * no drawer, archive or lesson has yet goes to its pitfalls; a line of its pitfalls that it rewrote (the same first
 * words) is replaced, the older wording kept in the archive. Nothing is ever taken out. { added, changed }.
 */
export function mergeWhole(body, { key, projectId, at = new Date(), by = 'agent' }) {
  const file = agentMemoryFile(key, projectId);
  const known = [
    decisionsFile(), memoryFile(projectId), agentCraftFile(key), agentNowFile(key, projectId), file, agentLessonsFile(key, projectId),
    droppedFile(key, projectId), droppedArchiveFile(key, projectId),
  ].flatMap(f => [readText(f), readText(archiveOf(f))]).join('\n');
  const before = readText(file);
  const lines = before ? before.split('\n') : [];
  // The same line reworded: it goes on from the older one, or both start with the same 40 characters.
  const reworded = (older, newer) => {
    const [a, b] = [norm(older), norm(newer)];
    return !!a && (b.startsWith(a) || (a.length >= 40 && b.slice(0, 40) === a.slice(0, 40)));
  };
  let added = 0;
  let changed = 0;
  for (const line of ownLines(body)) {
    if (holds(known, line)) continue;
    const i = lines.findIndex(l => l.trim() && !l.trim().startsWith('#') && reworded(l, line));
    const kept = line.startsWith('-') ? line : `- ${line}`;
    if (i >= 0) {
      toArchive(file, [lines[i]], { at, by });
      lines[i] = kept;
      changed++;
    } else {
      lines.push(kept);
      added++;
    }
  }
  if (added || changed) {
    if (before) writeText(previousMemoryFile(key, projectId), before);
    writeText(file, lines.join('\n'));
  }
  return { added, changed };
}

/**
 * Applies what a crew member said of its memory (the body of its ~~~agent-memory block) to its drawers in a project:
 * { added, dropped, fronts, closed, missed (the "drop:" and "done:" that matched nothing), whole (the old form), chars
 * (its own drawers' size now) }. by: its name, as the shared drawers record who wrote each line.
 */
export function applyMemory(config, { key, projectId, body, by = 'agent', at = new Date() }) {
  const parsed = parseMemory(body);
  const result = { added: 0, dropped: 0, fronts: 0, closed: 0, missed: [], whole: parsed.whole, chars: 0 };
  if (parsed.whole) {
    const merged = mergeWhole(body, { key, projectId, at, by });
    result.added = merged.added + merged.changed;
  } else {
    const nowFile = agentNowFile(key, projectId);
    // What goes out first, so a line dropped and written again in the same block is not taken for a duplicate.
    for (const e of parsed.entries.filter(x => x.kind === 'drop')) {
      if (dropLine(e.text, { key, projectId, at, by })) result.dropped++;
      else result.missed.push(`drop: ${e.text}`);
    }
    for (const e of parsed.entries.filter(x => x.kind === 'done')) {
      if (setFront(nowFile, { front: e.text, lines: [] }, { at, by, done: true })) result.closed++;
      else result.missed.push(`done: ${e.text}`);
    }
    const projectName = config.projects?.[projectId]?.name ?? projectId;
    for (const e of parsed.entries) {
      if (e.kind === 'now' && setFront(nowFile, e, { at, by })) result.fronts++;
      const added = e.kind === 'decision' ? addDecision(e.text, { project: projectId, by, at }).added
        : e.kind === 'decision-all' ? addDecision(e.text, { project: 'all', by, at }).added
          : e.kind === 'note' ? addLine(memoryFile(projectId), e.text, { at, source: by })
            : e.kind === 'craft' ? addLine(agentCraftFile(key), e.text, { at, source: projectName })
              : e.kind === 'pitfall' ? addLine(agentMemoryFile(key, projectId), e.text, { at }) : false;
      if (added) result.added++;
    }
  }
  result.chars = [readCraft(key), readAgentMemory(key, projectId), readNow(key, projectId)].join('').length;
  return result;
}

/** What changed, in a few words for the run's log and the session's notes (empty when nothing did). */
export function memoryChangeWords(r) {
  if (!r) return '';
  const parts = [];
  if (r.added) parts.push(t('{count} {count:line|lines} added', { count: r.added }));
  if (r.fronts) parts.push(t('{count} {count:front|fronts} of work updated', { count: r.fronts }));
  if (r.closed) parts.push(t('{count} {count:front|fronts} closed', { count: r.closed }));
  if (r.dropped) parts.push(t('{count} {count:line|lines} to the archive', { count: r.dropped }));
  if (r.missed?.length) parts.push(t('{count} not found: {list}', { count: r.missed.length, list: r.missed.join('; ') }));
  return parts.join(', ');
}

/** The size and date of each of an agent's own drawers in a project, for the app and the command line. */
export function drawerInfo(key, projectId) {
  const now = readNow(key, projectId);
  return {
    craft: ownLines(readCraft(key)).length,
    pitfalls: ownLines(readAgentMemory(key, projectId)).length,
    fronts: fronts(now).filter(f => f.name).length,
  };
}
