// The manager's tool gaps: what it tried to do through Chiefmate's command line and found no command for (not what a
// safety rule refused). Each case is recorded in data/manager/gaps.json; when one comes back, it becomes a proposal on
// the planning board for Chiefmate's own project, to create the tool. The manager's situation lists the open ones.
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { clip, DATA, now, readJson, writeJson } from './util.mjs';

// How many times a gap comes up before it becomes a proposal.
export const PROPOSE_AT = 2;
const gapsFile = () => path.join(DATA, 'manager', 'gaps.json');

export function readGaps() {
  const list = readJson(gapsFile(), []);
  return Array.isArray(list) ? list : [];
}

const key = what => String(what ?? '').toLowerCase().replace(/["'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
const gapId = id => Number(String(id ?? '').replace(/^#/, ''));
const findGap = (list, id) => {
  const gap = list.find(g => g.id === gapId(id));
  if (!gap) throw new Error(`Gap ${id} not found.`);
  return gap;
};

// The words that tell gaps apart: no accents, none of the short or common ones.
const COMMON = new Set(['para', 'pela', 'pelo', 'como', 'hoje', 'mais', 'sobre', 'quando', 'porque', 'isso', 'esta', 'este', 'essa', 'esse', 'agora', 'ainda', 'with', 'that', 'from', 'this', 'when', 'have', 'into', 'only', 'what', 'which', 'there', 'also', 'today']);
const wordsOf = text => new Set(String(text ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(w => w.length > 3 && !COMMON.has(w)));

/**
 * The open gaps that look like the same missing tool as this one, by the words they share (the share of the shorter
 * one's words): the closest first, as { gap, score }. The same gap recorded in other words never reaches the second
 * time that makes it a proposal: "gap merge" or "--same-as" joins them.
 */
export function similarGaps(what, list = readGaps(), { min = 0.4, except = null } = {}) {
  const mine = wordsOf(what);
  if (!mine.size) return [];
  return list
    .filter(g => g.status !== 'closed' && g.id !== except)
    .map(g => {
      const theirs = wordsOf([g.what, ...(g.also ?? [])].join(' '));
      const shared = [...mine].filter(w => theirs.has(w)).length;
      return { gap: g, score: theirs.size ? shared / Math.min(mine.size, theirs.size) : 0 };
    })
    .filter(x => x.score >= min)
    .sort((a, b) => b.score - a.score);
}

/** Chiefmate's own project in the settings: the id "chiefmate", or the project whose repository is Chiefmate's. */
export function chiefmateProject(config = loadConfig()) {
  const projects = config.projects ?? {};
  if (projects.chiefmate) return 'chiefmate';
  return Object.keys(projects).find(id => /[/:]chiefmate(\.git)?\/?$/i.test(String(projects[id]?.repository ?? ''))) ?? null;
}

/**
 * Records a gap: { what (the missing tool, in a few words), example (the command tried), by, same (an open gap's id:
 * this is one more case of it, said in other words) }. The second time the same gap comes up, a proposal goes to the
 * planning board (src/planning.mjs) for Chiefmate's project, unless one is already open. Returns the gap.
 */
export async function recordGap({ what, example = '', by = 'manager', same = null } = {}, { config = loadConfig() } = {}) {
  const k = key(what);
  const list = readGaps();
  let gap;
  if (same != null && same !== '') {
    gap = findGap(list, same);
    if (gap.status === 'closed') throw new Error(`Gap #${gap.id} is closed: record this one on its own, without --same-as.`);
    if (k && k !== gap.key) gap.also = [...new Set([...(gap.also ?? []), clip(String(what).trim(), 200)])].slice(-5);
  } else {
    if (!k) throw new Error('Say what was missing.');
    // the open gap said in these words; else the one that took them in a merge (also, or a gap merged into it)
    const open = list.filter(g => g.status !== 'closed');
    gap = open.find(g => g.key === k) ?? open.find(g => (g.also ?? []).some(w => key(w) === k)) ?? mergedInto(list, k);
  }
  if (!gap) {
    gap = { id: list.reduce((n, g) => Math.max(n, g.id), 0) + 1, key: k, what: clip(String(what).trim(), 200), count: 0, first: now(), status: 'open', examples: [], by };
    list.push(gap);
  }
  gap.count += 1;
  gap.last = now();
  if (example) gap.examples = [...new Set([...gap.examples, clip(String(example), 300)])].slice(-5);
  await proposeIfDue(gap, config);
  writeJson(gapsFile(), list);
  return gap;
}

/**
 * The open gap a closed one in these words was merged into, following merges of merges; else undefined. Each closed gap
 * merged in these words is tried, the newest first: an older one may lead to a gap closed since.
 */
function mergedInto(list, k) {
  const merged = list.filter(g => g.key === k && g.status === 'closed' && g.merged).sort((a, b) => b.id - a.id);
  for (let gap of merged) {
    for (let hops = 0; gap?.merged && gap.status === 'closed' && hops < 10; hops++) gap = list.find(g => g.id === gap.merged);
    if (gap && gap.status !== 'closed') return gap;
  }
  return undefined;
}

/**
 * Joins a gap recorded again in other words (from) into the one it repeats (into): its cases, examples and words count
 * there, and it closes as "same as #into". The joined gap becomes a proposal once it reaches PROPOSE_AT. Returns it,
 * with "orphanPlan" when both were on the planning board: from's item stays there, for the manager to discard.
 */
export async function mergeGap(from, into, { config = loadConfig() } = {}) {
  const list = readGaps();
  const [a, b] = [findGap(list, from), findGap(list, into)];
  if (a === b) throw new Error('A gap is not merged into itself.');
  if (a.status === 'closed') throw new Error(`Gap #${a.id} is already closed.`);
  if (b.status === 'closed') throw new Error(`Gap #${b.id} is closed: merge into an open one.`);
  b.count += a.count;
  b.last = [b.last, a.last].filter(Boolean).sort().at(-1) ?? now();
  b.examples = [...new Set([...b.examples, ...(a.examples ?? [])])].slice(-5);
  b.also = [...new Set([...(b.also ?? []), a.what, ...(a.also ?? [])])].filter(w => w !== b.what).slice(-5);
  const orphanPlan = a.plan && b.plan && a.plan !== b.plan ? a.plan : null;
  if (a.plan && !b.plan) Object.assign(b, { plan: a.plan, status: 'proposed' });
  Object.assign(a, { status: 'closed', closed: now(), note: `same as #${b.id}`, merged: b.id });
  await proposeIfDue(b, config);
  writeJson(gapsFile(), list);
  return orphanPlan ? { ...b, orphanPlan } : b;
}

/** The second time a gap comes up (PROPOSE_AT), its proposal on the planning board, for Chiefmate's project. */
async function proposeIfDue(gap, config) {
  if (gap.count >= PROPOSE_AT && !gap.plan) {
    const project = chiefmateProject(config);
    if (project) {
      const { proposeItem } = await import('./planning.mjs');
      const title = clip(`Manager tool: ${gap.what}`, 60);
      const summary = `The manager needed this ${gap.count} times and Chiefmate has no command for it${gap.examples.length ? ` (tried: ${gap.examples.slice(-2).join('; ')})` : ''}.${gap.also?.length ? ` Also said as: ${gap.also.slice(-2).join('; ')}.` : ''} A command for it keeps the manager from stopping at "I can't".`;
      try {
        gap.plan = proposeItem({ project, title, summary, agent: 'generalist', priority: 'medium', by: 'tool gaps' }).id;
      } catch (error) {
        // Already on the board under the same title: that item is the proposal.
        const same = /#(\d+)/.exec(error.message);
        if (!same) throw error;
        gap.plan = Number(same[1]);
      }
      gap.status = 'proposed';
    } else {
      gap.note = 'No project for Chiefmate in the settings: nothing could be proposed.';
    }
  }
}

/** Closes a gap (the tool exists now, or it was not one). Returns it. */
export function closeGap(id, note = '') {
  const list = readGaps();
  const gap = findGap(list, id);
  Object.assign(gap, { status: 'closed', closed: now(), ...(note ? { note: clip(note, 200) } : {}) });
  writeJson(gapsFile(), list);
  return gap;
}

/** For the manager's <situation>: the open gaps, or null when there are none. */
export function gapsLine() {
  const open = readGaps().filter(g => g.status !== 'closed');
  if (!open.length) return null;
  const one = g => `#${g.id} ${g.what} (${g.count}x${g.plan ? `, proposed as board item #${g.plan}` : ''})`;
  return `Tool gaps (what you needed and Chiefmate had no command for; "node src/cli.mjs gap close <n>" once solved): ${open.slice(-8).map(one).join('; ')}.`;
}
