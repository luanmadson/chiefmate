// The manager's daily check: what has been left standing and asks for its action, put together by code from the
// records, with no AI, and sent with the morning summary (src/news.mjs, checkSummary). The manager had no routine of its
// own: deliveries a newer run had replaced, proposals waiting weeks for a decision, defects nobody looked at and
// promises past their date piled up until the owner found them. Each line says what to do, with the command.
// `node src/cli.mjs check` shows it at any time.
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { formatDate } from './i18n.mjs';
import { clip, DATA } from './util.mjs';

const DAY = 86_400_000;
/** How long something stands still before the check names it. */
export const STILL_DAYS = 7;
/** The manager's notes past this size are condensed (data/manager/notes.md): they go whole with each renewal. */
export const NOTES_MAX = 25_000;
/**
 * An agent's text in a project past this size is named to the owner: its own instructions (its role's file, the
 * installation's notes for it), the project's notes and memory, its notes there, its memory and its lessons there. They go whole to
 * each of its steps and live sessions, with no ceiling: only the owner shortens them, or asks the agent to condense its
 * memory.
 */
export const AGENT_TEXT_MAX = 30_000;
const LIST = 6;

const old = (iso, at, days = STILL_DAYS) => !!iso && at - Date.parse(iso) > days * DAY;
const ago = (iso, at) => `${Math.max(1, Math.round((at - Date.parse(iso)) / DAY))} d`;
const more = (list, n = LIST) => (list.length > n ? `; and ${list.length - n} more` : '');
const waiting = r => r.status === 'done' && !r.merged && !r.discarded && (r.pullRequest || r.delivered);
const alive = r => r.status === 'done' && !r.discarded && (r.merged || r.delivered || r.pullRequest);

/**
 * A delivery that a newer run of the same board item replaced, waiting for the owner for nothing: [{ old, newer }].
 * The newest of them takes the place; each older one is named once.
 */
export function replacedDeliveries(runs) {
  const found = [];
  for (const r of runs.filter(waiting)) {
    if (r.plan == null) continue;
    const newer = runs.filter(n => n.id > r.id && n.project === r.project && String(n.plan) === String(r.plan) && alive(n)).sort((a, b) => (a.id < b.id ? 1 : -1))[0];
    if (newer) found.push({ old: r, newer });
  }
  return found;
}

/**
 * The check's lines ([] with nothing to do). All the records come in, so it is the same with the same data:
 * runs, items (the board), defects, questions (the owner's open cards), reminders, archived ({ <project>: state }),
 * notesChars (the size of the manager's notes), at (ms).
 */
export function checkLines({ runs = [], items = [], defects = [], questions = [], reminders = [], archived = {}, notesChars = 0, agentTexts = [], at = Date.now() } = {}) {
  const lines = [];
  // Promises past their time and not closed.
  const late = reminders.filter(r => r.status === 'due' && old(r.told ?? r.due, at, 1));
  if (late.length) lines.push(`- Reminders told and not closed for over a day: ${late.slice(0, LIST).map(r => `#${r.id} (${formatDate(r.due)}): ${clip(r.text, 90)}`).join('; ')}${more(late)}. Do it now, or remind move <n> <when>, or remind cancel <n> --note "<why>".`);

  // Deliveries waiting for the owner that nobody needs any more.
  const replaced = replacedDeliveries(runs);
  if (replaced.length) {
    lines.push(`- Deliveries a newer run of the same item replaced, still waiting for the owner: ${replaced.slice(0, LIST).map(({ old: o, newer: n }) => `${o.id} "${clip(o.title, 60)}" by ${n.id}: ${o.pullRequest ? `close-pr ${o.id} --replaced-by ${n.id}` : `discard-delivery ${o.id} --replaced-by ${n.id} --reason "<why>"`}`).join('; ')}${more(replaced)}.`);
  }
  const named = new Set(replaced.map(x => x.old.id));
  const setAside = runs.filter(r => waiting(r) && archived[r.project] && !named.has(r.id));
  if (setAside.length) {
    lines.push(`- Deliveries of projects set aside: ${setAside.slice(0, LIST).map(r => `${r.id} "${clip(r.title, 60)}" (${r.project}, ${archived[r.project]}): ${r.pullRequest ? `ask the owner (close-pr ${r.id} --ask --reason "..")` : `discard-delivery ${r.id} --reason "<why>"`}`).join('; ')}${more(setAside)}.`);
  }
  const stale = runs.filter(r => waiting(r) && !named.has(r.id) && !archived[r.project] && old(r.ended ?? r.updated, at));
  if (stale.length) lines.push(`- Deliveries waiting for the owner for over ${STILL_DAYS} days: ${stale.slice(0, LIST).map(r => `${r.id} "${clip(r.title, 60)}" (${r.project}, ${ago(r.ended ?? r.updated, at)})`).join('; ')}${more(stale)}. Say in the summary which still matter, or ask whether to close them.`);

  // The board: proposals waiting for a decision, items standing still.
  const open = items.filter(i => !i.archived);
  const triaged = open.filter(i => i.status === 'triaged' && old(i.triaged_at ?? i.updated, at));
  if (triaged.length) {
    const own = triaged.filter(i => Number(i.level) === 1);
    lines.push(`- Items triaged over ${STILL_DAYS} days ago and still waiting for a decision: ${triaged.slice(0, LIST).map(i => `#${i.id} ${i.project} "${clip(i.title, 50)}" (level ${i.level ?? '?'}, recommended ${i.recommend ?? '?'})`).join('; ')}${more(triaged)}.${own.length ? ` The ${own.length} of level 1 are yours: plan later <n> or plan discard <n> --reason "..", said in the summary.` : ''} Of the rest, name at most 3 in the summary.`);
  }
  const proposed = open.filter(i => i.status === 'proposed' && old(i.created, at, 2));
  if (proposed.length) lines.push(`- Proposals not triaged for over 2 days: ${proposed.slice(0, LIST).map(i => `#${i.id} ${i.project} "${clip(i.title, 50)}"`).join('; ')}${more(proposed)}. Triage them (plan triage) or discard them.`);
  const still = open.filter(i => ['todo', 'approved'].includes(i.status) && old(i.updated, at, STILL_DAYS * 2));
  if (still.length) lines.push(`- Items to do with nothing moving for over ${STILL_DAYS * 2} days: ${still.slice(0, LIST).map(i => `#${i.id} ${i.project} "${clip(i.title, 50)}" (${i.status})`).join('; ')}${more(still)}. Queue them, move them to later (plan later <n>), or discard them with a reason.`);

  // Defects and cards standing still.
  const quiet = defects.filter(d => d.status === 'open' && old(d.last ?? d.first, at)).sort((a, b) => Date.parse(a.last ?? a.first) - Date.parse(b.last ?? b.first));
  if (quiet.length) lines.push(`- Open defects with nothing new for over ${STILL_DAYS} days: ${quiet.length} (the oldest: ${quiet.slice(0, LIST).map(d => `#${d.id} ${clip(d.text, 70)}`).join('; ')}). Close the ones fixed or no longer true (defect close <n> --note ".."), and put on the board the ones that still need a fix.`);
  const cards = questions.filter(q => q.status === 'open' && old(q.at, at));
  if (cards.length) lines.push(`- Questions to the owner open for over ${STILL_DAYS} days: ${cards.slice(0, LIST).map(q => `#${q.id} ${clip(q.question, 70)}`).join('; ')}${more(cards)}. Close the ones that settled by themselves; name the others in the summary.`);

  const big = agentTexts.filter(a => a.chars > AGENT_TEXT_MAX);
  if (big.length) {
    lines.push(`- Agents' texts past ${AGENT_TEXT_MAX} characters, which go whole to each of their steps and live sessions: ${big.slice(0, LIST).map(a => `${a.name} (${a.agent}) in ${a.projects.join(', ')}: ${a.chars} (the largest parts: ${a.parts.map(([where, n]) => `${where} ${n}`).join(', ')})`).join('; ')}${more(big)}. Only the owner shortens them (an agent's memory: they may ask the agent to condense it): tell them in the summary, with these numbers; don't condense them yourself.`);
  }
  if (notesChars > NOTES_MAX) lines.push(`- Your notes (data/manager/notes.md) have ${notesChars} characters, past ${NOTES_MAX}: condense them, and move what is done to an archive file beside them.`);
  return lines;
}

/**
 * Each agent's text in the projects not set aside, as its steps and live sessions get it (src/runs.mjs,
 * src/worknow.mjs): [{ agent, name, chars, projects, parts }], one per agent, at its largest; projects, the ones where
 * it is that size; parts, its three largest [where, characters]. The manager's own instructions are Chiefmate's.
 */
export async function agentTexts(config) {
  const [{ loadAgents, projectCrew }, { ownParts }, { memberNoteKey }, { archivedProjects }, { agentKey, readAgentLessons, readAgentMemory }, { readMemory }, { readCraft, readDecisions, readNow }] = await Promise.all([
    import('./config.mjs'), import('./consult.mjs'), import('./worknow.mjs'), import('./standing.mjs'), import('./agents.mjs'), import('./leads.mjs'), import('./memory.mjs'),
  ]);
  const agents = loadAgents(config);
  const archived = archivedProjects(config);
  const by = new Map();
  for (const [id, project] of Object.entries(config?.projects ?? {})) {
    if (archived[id]) continue;
    const projectMemory = readMemory(id).length;
    const decisions = readDecisions(id).length;
    for (const [key, member] of Object.entries(projectCrew(config, id, agents))) {
      if (key === 'manager' || member.base === 'manager') continue;
      const note = memberNoteKey(project, key, member.base ?? key);
      const parts = [
        ...ownParts(member).map(p => [p.source ?? p.key, (p.text ?? '').length]),
        [`projects.${id}.notes`, (project.notes ?? '').length],
        [`projects.${id}.agent_notes.${note}`, (project.agent_notes?.[note] ?? '').length],
        [`the project's technical notes (data/projects/${id}/memory.md)`, projectMemory],
        [`the owner's decisions that hold in ${id} (data/owner-decisions.md)`, decisions],
        ...(() => {
          const kept = agentKey(config, id, key);
          return kept ? [[`its pitfalls in ${id}`, readAgentMemory(kept, id).length], [`its fronts of work in ${id}`, readNow(kept, id).length], ['its craft', readCraft(kept).length], [`its lessons in ${id}`, readAgentLessons(kept, id).length]] : [];
        })(),
      ].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
      const chars = parts.reduce((sum, [, n]) => sum + n, 0);
      const was = by.get(key);
      if (!was || chars > was.chars) by.set(key, { agent: key, name: member.name ?? key, chars, projects: [id], parts: parts.slice(0, 3) });
      else if (chars === was.chars) was.projects.push(id);
    }
  }
  return [...by.values()].sort((a, b) => b.chars - a.chars);
}

/** The check as one text for the manager, or '' with nothing to do. */
export const checkText = lines => (lines.length
  ? `Daily check (put together by Chiefmate from the records, no AI): ${lines.length} point(s) waiting for your action. Do what is yours now, quietly, and say it in a line in the summary; what is the owner's goes on a card or in the summary.\n${lines.join('\n')}`
  : '');

/** The check of now, from the records on disk. */
export async function dailyCheck(config, at = Date.now()) {
  const [{ listRuns }, { planItems }, { readDefects }, { openQuestions }, { readReminders }, { archivedProjects }] = await Promise.all([
    import('./store.mjs'), import('./planning.mjs'), import('./defects.mjs'), import('./decisions.mjs'), import('./reminders.mjs'), import('./standing.mjs'),
  ]);
  const notes = path.join(DATA, 'manager', 'notes.md');
  const lines = checkLines({
    runs: listRuns(), items: planItems(), defects: readDefects(), questions: openQuestions(), reminders: readReminders(),
    archived: archivedProjects(config), notesChars: existsSync(notes) ? statSync(notes).size : 0, agentTexts: await agentTexts(config), at,
  });
  return checkText(lines).replaceAll('the owner', config?.owner || 'the owner');
}
