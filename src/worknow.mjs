// "Work now": the owner acts on a project at once, as they would opening Claude Code in a terminal, but inside the app,
// with the project's context ready and the manager told. One click on the project's page opens a live session in the
// app (src/sessions.mjs) with the project's agent in charge (its name and role, src/charge.mjs) that really acts: it
// reads, edits, runs commands and uses the project's external tools. It takes no place in the queue and doesn't count
// in max_parallel: it is the owner working. It opens at once in the owner's clone; when a run of the crew is going on
// in the same project, "work_now_mode" decides, without a question by default: "pause" (the default: the run pauses at
// a safe point and resumes when the session ends; the owner may let it go on meanwhile, releaseWork), "copy" (the
// owner works in a separate copy, a git worktree of the clone) or "ask" (the owner chooses first).
// The manager is told, never asked: when it opens, at its milestones (a commit, a
// publication asked), when it goes quiet, when the owner comes back and when it ends ("owner_working" news, and a line
// in its situation). When it ends, or after a while with no activity, a summary of what was done and what is left open
// is kept in data/projects/<id>/work-notes.jsonl, read by the next session's first message. Quiet that long, the
// session stays open but gives the project back to the crew until the owner writes again (wakeWork); quiet for a day,
// it starts again clean when the owner comes back (staleWork).
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { docsDir } from './access.mjs';
import { moveImages, takeImages } from './attachments.mjs';
import { inCharge, mattersText, openMatters, readRequests } from './charge.mjs';
import { loadConfig } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { readMemory } from './leads.mjs';
import { reportEvent } from './news.mjs';
import { listRuns, readRun } from './store.mjs';
import { clip, DATA, ensureDir, languageName, now, ROOT, WORKSPACES } from './util.mjs';
import { noTrace } from './workspace.mjs';

export const WORK_TOOLS = ['claude', 'codex'];
// Without activity for this long, an open session's summary is written (once per stretch of work), and the crew's
// runs it holds go on until the owner writes again.
export const IDLE_MINUTES = 30;
// Quiet for this long, a conversation starts again clean when the owner comes back to it: a long one costs more at
// each message and carries old context.
export const FRESH_HOURS = 24;
// A commit is told to the manager at most this often.
const MILESTONE_MINUTES = 10;

/** The profile id of a project's "Work now" session, per tool. */
export const workProfileId = (projectId, tool = 'claude') => `project-${projectId}-work${tool === 'codex' ? '-codex' : ''}`;
/** The project of a "Work now" profile id, or null. */
export const workProject = profileId => /^project-(.+)-work(?:-codex)?$/.exec(String(profileId ?? ''))?.[1] ?? null;
const toolOf = profileId => (/-work-codex$/.test(String(profileId ?? '')) ? 'codex' : 'claude');
const toolName = tool => (tool === 'codex' ? 'Codex' : 'Claude Code');

/**
 * The profile of a project's "Work now" session (never written to the settings): the agent in charge's name and role,
 * the project's blocks of the prompt builder as an automatic profile has them, and the project's external tools
 * (projects.<id>.mcp, through sessionMcp). builderBlocks: the blocks an automatic profile of the project gets.
 */
export function workProfile(config, projectId, tool = 'claude', builderBlocks = []) {
  const project = config.projects?.[projectId];
  if (!project) throw new Error(t('Unknown project: {id}', { id: projectId }));
  if (!WORK_TOOLS.includes(tool)) throw new Error(t('Choose Claude Code or Codex.'));
  const who = inCharge(config, projectId);
  if (!who) throw new Error(t('{project} has no one in its crew to be in charge.', { project: projectId }));
  const name = project.name ?? projectId;
  return {
    id: workProfileId(projectId, tool), name: t('{project}: {agent}, working with you', { project: name, agent: t(who.member.name ?? who.member.id) }),
    tool, project: projectId, library_folder: null, prompt_blocks: builderBlocks,
    model: tool === 'claude' ? who.member.model ?? config.default_model ?? null : null, cwd: null, mcp: [], auto: true,
    work: true, member: who.member.id, memberName: who.member.name ?? who.member.id, memberRole: who.member.title ?? who.member.role ?? '', lead: who.lead,
  };
}

/** The profile behind a "Work now" profile id, or null when it is not one. */
export function findWorkProfile(config, profileId, builderBlocks = []) {
  const project = workProject(profileId);
  return project && config.projects?.[project] ? workProfile(config, project, toolOf(profileId), builderBlocks) : null;
}

// ---------- The notes kept between sessions ----------

const notesFile = projectId => path.join(DATA, 'projects', String(projectId).replace(/[^\w.-]/g, '_'), 'work-notes.jsonl');

/**
 * The latest summaries of the project's "Work now" sessions, newest first: { at (when it was written: the session's
 * end), started (the session's start; older notes have none), session, tool, done, open }.
 */
export function readWorkNotes(projectId, limit = 3) {
  const file = notesFile(projectId);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap(line => {
    try {
      return [JSON.parse(line)];
    } catch {
      return [];
    }
  }).reverse().slice(0, limit);
}

/** Keeps a session's summary for the next conversation. */
export function saveWorkNote(projectId, note) {
  ensureDir(path.dirname(notesFile(projectId)));
  appendFileSync(notesFile(projectId), `${JSON.stringify({ at: now(), ...note })}\n`);
}

// ---------- The first message: the project's context, ready ----------

/** The personal documentation's folder: in your own clone of the library when there is one, else Chiefmate's copy. */
function docsFolder(config, project, cloneOf) {
  if (!project.docs) return null;
  const id = project.docs.split('/')[0];
  const library = config.library?.[id];
  const own = library ? cloneOf(library) : null;
  const dir = docsDir(project, [{ id, dir: own ?? path.join(WORKSPACES, '.library', id) }]);
  return dir && existsSync(dir) ? { dir, copy: !own } : null;
}

// The documentation's index, by the names it usually has; else its first Markdown file.
const INDEX_NAMES = ['instrucoes_ia.md', 'index.md', 'indice.md', 'índice.md', 'readme.md', 'agents.md'];

/** The documentation's files: { index, files } (Markdown and text at its top level, at most 30). */
export function docsIndex(dir) {
  let names;
  try {
    names = readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile() && /\.(md|txt)$/i.test(e.name)).map(e => e.name).sort();
  } catch {
    return { index: null, files: [] };
  }
  const index = INDEX_NAMES.map(n => names.find(x => x.toLowerCase() === n)).find(Boolean) ?? names.find(x => /readme/i.test(x)) ?? names[0] ?? null;
  return { index: index ? path.join(dir, index) : null, files: names.filter(n => n !== index).slice(0, 30) };
}

/**
 * The project's context, for the session's first message: who the agent is, where it works, the rules that still
 * hold, the personal documentation (its index first), the notes, the memory, the project's open matters (openMatters
 * in src/charge.mjs: the board, the deliveries waiting, the week's runs, the live sessions) and the subjects left open
 * (the requests to the manager, the crew's questions, the summaries of the earlier sessions).
 * where: { dir, copy (a separate copy), crew (runs going on: { title, paused }), about (why the owner called the agent
 * now, as "Call engineering" does: read first), fresh (the conversation before this one, quiet for FRESH_HOURS: { since,
 * summary (whether its summary was kept), message (the owner's message comes with this one) }) }. sessions: the live
 * sessions.
 */
export function workContext(config, projectId, profile, where, { cloneOf = () => null, sessions = [] } = {}) {
  const project = config.projects[projectId];
  const owner = config.owner || 'the owner';
  const name = project.name ?? projectId;
  const parts = [];
  parts.push(`## You: ${profile.memberName}${profile.memberRole ? ` (${profile.memberRole})` : ''}, working now with ${owner}
${owner} opened this session with "Work now" on the project's page: they want to act on ${name} right away, with you, as in a terminal. You are ${profile.memberName}, ${profile.lead ? 'the team lead' : 'the agent in charge'} of ${name} in Chiefmate's crew; here you work directly with ${owner}, not as a step of a run: no queue, no review, no manager's authorization. You read, edit, run commands and use the project's tools. Talk in ${languageName(config.language || 'en')}, short and plain.`);
  if (where.about) parts.push(`## Why ${owner} called you now\n${where.about}`);
  const fresh = where.fresh;
  if (fresh) parts.push(`## A conversation started again
${owner}'s "Work now" conversation before this one had been quiet since ${formatDateTime(fresh.since)}, over ${FRESH_HOURS} hours, so it ended${fresh.summary ? ' with its summary (among the earlier sessions under "Subjects left open")' : ''} and this one starts clean, with the project as it is now. What that conversation knew may have changed since: check before you rely on it.`);
  const crew = where.crew ?? [];
  parts.push(`## Where you work
${where.copy ? `A separate copy of ${owner}'s clone (a git worktree, made detached at their clone's commit and kept between sessions: an earlier session may have left it on a branch of its own, so check git status first): ${where.dir}. A run of the crew goes on in the project meanwhile. Before you commit, create a branch named for the work (nothing that mentions Chiefmate); ${owner}'s clone sees it at once.` : `${owner}'s own clone of the project: ${where.dir}.`}${crew.length ? `\nThe crew's run${crew.length > 1 ? 's' : ''} in this project: ${crew.map(c => `"${c.title}"${c.paused ? ` (paused at ${owner}'s click; it resumes when this session ends, or after ${IDLE_MINUTES} minutes with no activity, and pauses again when ${owner} writes)` : ' (going on, in its own working copy)'}`).join('; ')}.` : ''}`);
  const rules = [
    project.main_push === 'card'
      ? `Never publish anything (a push, a pull request, a release, a message to someone) unless ${owner} asks: Chiefmate refuses it until ${owner} allows it in the app. This project has no pull requests: when ${owner} asks you to send its main branch to GitHub, run "node ${path.join(ROOT, 'src', 'cli.mjs').replaceAll('\\', '/')} push <this folder> <main branch>". It sends nothing yet: it shows ${owner} a card with what goes; once they allow it, run the same command again, once. Never a forced push, never a deleted branch.`
      : `Never push to the main branch, and never publish anything (a push, a pull request, a release, a message to someone) unless ${owner} asks: Chiefmate refuses it until ${owner} allows it in the app.`,
    ...(noTrace(project) ? ['This project carries no trace of Chiefmate: no mention of Chiefmate, its crew or its agents in commits, branches, files or messages, and no co-author line.'] : []),
    ...(project.docs ? [`The personal documentation is ${owner}'s own: it never goes into the project's repository.`] : []),
    'When an action is refused, say what you wanted to run and why, and stop.',
  ];
  parts.push(`## The rules that still hold\n${rules.map(r => `- ${r}`).join('\n')}`);
  parts.push(...projectSections(config, projectId, { member: profile.member, cloneOf, sessions }));
  parts.push(where.about
    ? `## Now\nStart with why ${owner} called you (above), reading what you need of the rest, and answer ${owner} in at most five short lines.`
    : fresh?.message ? `## Now\nRead the documentation's index (when there is one) and what you need of the above, then answer the message from ${owner} that comes right after this one.`
    : `## Now
Read the documentation's index (when there is one) and what you need of the above, then answer ${owner} in at most five short lines: where the project stands and what is open. Then wait for what ${owner} wants to do.`);
  return parts.join('\n\n');
}

/**
 * What a session's first message tells of the project, after who the agent is and the rules ("Work now" and the free
 * terminal of src/terminal.mjs alike): the personal documentation (its index first), the notes (with the member's own,
 * member), the memory, the open matters (openMatters in src/charge.mjs: the board, the deliveries waiting, the week's
 * runs, the live sessions) and the subjects left open (the requests to the manager, the crew's questions, the earlier
 * sessions' summaries). Returns the sections.
 */
export function projectSections(config, projectId, { member = null, cloneOf = () => null, sessions = [], live = true, at = now() } = {}) {
  const project = config.projects[projectId];
  const owner = config.owner || 'the owner';
  const parts = [];
  const docs = docsFolder(config, project, cloneOf);
  if (docs) {
    const { index, files } = docsIndex(docs.dir);
    parts.push(`## The personal documentation of the project
Folder: ${docs.dir}${docs.copy ? " (Chiefmate's read-only copy of the library: anything changed there is lost)" : ''}.${index ? `\nStart with its index: ${index}. It takes precedence over the repository's own instructions where they differ.` : ''}${files.length ? `\nIts other files: ${files.join(', ')}.` : ''}`);
  }
  const notes = [project.about, project.site ? `Site: ${project.site}` : '', project.repository ? `Repository: ${project.repository}` : '', project.notes ? clip(project.notes, 4000) : '', member && project.agent_notes?.[member] ? clip(project.agent_notes[member], 2000) : ''].filter(Boolean);
  if (notes.length) parts.push(`## The project's notes\n${notes.join('\n\n')}`);
  const memory = readMemory(projectId);
  if (memory) parts.push(`## The project's memory (kept by its team lead)\n${clip(memory, 6000)}`);
  // The board, the runs going on, the pull requests on GitHub (read as the session opens, src/prcheck.mjs), the
  // deliveries waiting, the week's runs and the live sessions: the same summary as the agent in charge's.
  const all = listRuns();
  const later = live
    ? `This is the state at ${formatDateTime(at)}. What changes later (a merge, a run that starts, ends, is canceled or edited, the manager's answers) reaches you as Chiefmate's notices at the start of a turn: they replace what you read here.`
    : `This is the state at ${formatDateTime(at)}, and this window gets no updates: before treating something here as pending, check it (the main branch's git log, gh pr view <address>).`;
  parts.push(mattersText(openMatters(config, projectId, { runs: all, sessions }), owner, { when: 'as this session opens', at, later }));
  const runs = all.filter(r => r.project === projectId);
  const open = [];
  for (const r of readRequests().filter(x => x.project === projectId && ['pending', 'waiting', 'owner'].includes(x.status)).slice(-6)) {
    open.push(`- Request #${r.id} to the manager (${r.status === 'pending' ? 'with the manager' : r.status === 'owner' ? `with ${owner}` : 'on hold'}): ${clip(r.plan, 200)}`);
  }
  for (const r of runs.filter(x => !['done', 'failed', 'canceled'].includes(x.status))) {
    for (const q of (r.requests ?? []).filter(x => x.status === 'open')) open.push(`- The crew asks ${owner} (run "${r.title}"): ${clip(q.what, 200)}`);
  }
  const earlier = readWorkNotes(projectId, 3);
  if (open.length || earlier.length) {
    parts.push(`## Subjects left open\n${[...open, ...earlier.map(n => `- ${noteLabel(n, at)}: ${clip(n.done, 400)}${n.decided ? ` Decided: ${clip(n.decided, 300)}` : ''}${n.open ? ` Left open: ${clip(n.open, 400)}` : ''}`)].join('\n')}`);
  }
  return parts;
}

// An earlier session that ended this close to the opening is said to be another one, in so many words.
const JUST_ENDED_MINUTES = 15;

/** When an earlier session started: its note's "started", else the time in its id ("2026-12-04-1712-..."), or null. */
export function noteStarted(n) {
  if (n.started) return n.started;
  const m = /^(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)(?!\d)/.exec(String(n.session ?? ''));
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).toISOString() : null;
}

/**
 * An earlier session's summary, labeled by when it started and when it ended (the note is written as it ends), so it
 * never reads as the session opening now at "at"; one that ended minutes before says so plainly.
 */
export function noteLabel(n, at = now()) {
  const kind = n.kind === 'terminal' ? 'free terminal' : '"Work now"';
  const started = noteStarted(n);
  const gap = Math.round((Date.parse(at) - Date.parse(n.at)) / 60_000);
  const close = gap >= 0 && gap < JUST_ENDED_MINUTES
    ? ` (an EARLIER session, not this one: it ended ${gap < 1 ? 'less than a minute' : `${gap} minute${gap === 1 ? '' : 's'}`} before this one opened)`
    : '';
  return `From the earlier ${kind} session ${started ? `started ${formatDateTime(started)}, ended ${formatDateTime(n.at)}` : `that ended ${formatDateTime(n.at)}`}${close}`;
}

/** Claude Code's added instructions in a "Work now" session (with those of every session in the app). */
export function workSystem(config, session) {
  const owner = config.owner || 'the owner';
  const name = config.projects?.[session.project]?.name ?? session.project;
  return `You are ${session.memberName ?? 'the agent in charge'}${session.memberRole ? ` (${session.memberRole})` : ''}, of the crew of ${name}, working live with ${owner} on it ("Work now"). The project's context came with your first message.`;
}

// ---------- The manager, told ----------

/** Tells the manager (never waits for it): "owner_working" news. later: with the next news, not a turn of its own. */
export function tellManager(text, config = loadConfig(), { later = false } = {}) {
  reportEvent('owner_working', text, { config, later });
}

const sessionAbout = (config, s) => `${config.owner || 'The owner'} is working now on ${config.projects?.[s.project]?.name ?? s.project} with ${s.memberName ?? 'its agent in charge'} (${toolName(s.tool)}, "Work now" session ${s.id}, ${s.work?.copy ? 'in a separate copy of their clone' : 'in their own clone'})`;

/** The news when a session opens: what it is, where, and what the manager may do with the queue. */
export function openedNews(config, session, crew = []) {
  const owner = config.owner || 'the owner';
  const runs = crew.length ? ` The crew's run${crew.length > 1 ? 's' : ''} in this project: ${crew.map(c => `"${c.title}" [${c.run}] ${c.paused ? `paused at ${owner}'s click, resumed when the session ends or goes quiet` : 'goes on in its own working copy'}`).join('; ')}.` : '';
  return `${sessionAbout(config, session)}.${runs} Nothing waits for your answer. Use it to manage the queue while ${owner} works (until the session ends, or goes quiet for ${IDLE_MINUTES} minutes: you are told): queue no new work on this project unless ${owner} asks for it, and when a queued run of it would conflict with what ${owner} is doing, cancel it (node src/cli.mjs cancel <id>) and queue it again once the session ends or goes quiet; keep the parallel load lighter, so ${owner} has room in the account's usage.`;
}

/**
 * A milestone of the session going on (a commit, a publication asked), at most every MILESTONE_MINUTES for commits.
 * It goes with the manager's next news (the session going quiet or ending, at the latest): it asks nothing of the
 * manager, so it doesn't spend a turn of its own, and the owner's usage.
 */
export function milestone(config, session, what, { kind = 'commit' } = {}) {
  const last = session.work?.told?.[kind];
  if (kind === 'commit' && last && Date.now() - Date.parse(last) < MILESTONE_MINUTES * 60_000) return false;
  session.work = { ...session.work, told: { ...session.work?.told, [kind]: now() } };
  tellManager(`${sessionAbout(config, session)}: ${clip(what, 300)}.`, config, { later: true });
  return true;
}

/** Whether an action of the agent is a commit (as describeAction writes a command: its text has the command). */
export const isCommit = text => /\bgit(\s+-C\s+("[^"]*"|\S+))?\s+commit\b/.test(String(text ?? ''));

// ---------- The summary, for the next conversation ----------

/** The session's history in a few lines, for the summary: the owner's messages, what the agent said and its commands. */
export function historyDigest(items, size = 12_000) {
  const lines = [];
  for (const e of items) {
    if (e.kind === 'owner' && !e.first) lines.push(`Owner: ${clip(e.text, 600)}`);
    else if (e.kind === 'say') lines.push(`Agent: ${clip(e.text, 800)}`);
    else if (e.kind === 'action' && !/^(Read|Leu|Looked|Procurou|Searched)/.test(e.text ?? '')) lines.push(`Action: ${clip(e.text, 160)}`);
  }
  const text = lines.join('\n');
  return text.length > size ? text.slice(-size) : text;
}

/** The summary's two parts from the quick model's answer ("Done: ..." and "Open: ...", also "Feito:" and "Em aberto:"), or null. */
export function parseSummary(answer) {
  const text = String(answer ?? '').replace(/\*\*/g, '').trim();
  if (!text) return null;
  const done = /(?:done|feito)\s*:\s*([\s\S]*?)(?:\n\s*(?:open|em aberto)\s*:|$)/i.exec(text)?.[1]?.trim();
  const open = /(?:^|\n)\s*(?:open|em aberto)\s*:\s*([\s\S]*)$/i.exec(text)?.[1]?.trim();
  if (!done && !open) return { done: clip(text, 1200), open: '' };
  return { done: clip(done ?? '', 1200), open: /^(none|nothing|nada|nenhum|nenhuma)\.?$/i.test(open ?? '') ? '' : clip(open ?? '', 1200) };
}

/**
 * Writes the session's summary: what was done and what is left open, from its history, through the quick model
 * (digest.mjs); without it, the agent's last words. Kept in the project's work notes; returns it.
 * ask: the call to the quick model (askQuick), given by the caller.
 */
export async function summarize(config, session, items, ask) {
  const digest = historyDigest(items);
  if (!digest.trim()) return null;
  const prompt = `Below is a live working session between ${config.owner || 'the owner'} and an AI agent on the project ${config.projects?.[session.project]?.name ?? session.project}. Write a summary for whoever works on it next, in exactly this shape and nothing else, the labels "Done:" and "Open:" as they are and the rest in ${languageName(config.language || 'en')}:
Done: <what was done, one to three sentences, with files or commits that matter>
Open: <what was left open or still to decide, one to three sentences, or "none">

${digest}`;
  const answer = ask ? await ask(prompt, config).catch(() => null) : null;
  const lastSaid = [...items].reverse().find(e => e.kind === 'say')?.text ?? '';
  const summary = parseSummary(answer) ?? { done: clip(lastSaid, 600), open: '' };
  saveWorkNote(session.project, { session: session.id, tool: session.tool, started: session.started ?? session.created ?? null, ...summary });
  return summary;
}

// ---------- The manager's line ----------

/** For the manager's situation: the "Work now" sessions open, those gone quiet apart (their project's queue goes on). */
export function workLine(sessions, config = loadConfig()) {
  const open = sessions.filter(s => s.work && s.mode === 'app' && s.status === 'open');
  if (!open.length) return '';
  const owner = config.owner || 'the owner';
  const what = s => `${config.projects?.[s.project]?.name ?? s.project} with ${s.memberName ?? 'its agent'} since ${formatDateTime(s.started ?? s.created)}${s.work?.copy ? ', in a separate copy' : ''}`;
  const working = open.filter(s => !s.work.quiet);
  const quiet = open.filter(s => s.work.quiet);
  return [
    working.length ? `${owner} working now (sessions opened with "Work now"; told to you, not asked: queue no new work on the same project unless ${owner} asks for it, hold back a queued run of it that would conflict, and keep the parallel load lighter meanwhile): ${working.map(s => `${what(s)}${s.work?.held?.length ? `, the crew's run ${s.work.held.join(', ')} paused` : ''}`).join('; ')}.` : '',
    quiet.length ? `"Work now" sessions open but quiet (no activity for ${IDLE_MINUTES} minutes or more: their project's crew and queue go on as usual until ${owner} writes again, and you are told then): ${quiet.map(s => `${what(s)}, quiet since ${formatDateTime(s.work.quiet)}`).join('; ')}.` : '',
  ].filter(Boolean).join('\n');
}

/** The latest notes in the app's shape, for a project: { at, done, open }. */
export const workNotesView = projectId => readWorkNotes(projectId, 3).map(n => ({ at: n.at, done: n.done, open: n.open ?? '' }));

// ---------- Opening and ending ----------

/** Where a project's separate copy goes: one per project, kept and used again. */
export const copyFolder = projectId => path.join(WORKSPACES, '.work', String(projectId).replace(/[^\w.-]/g, '_'));

/**
 * The separate copy of the owner's clone: a git worktree, detached at the clone's commit, made once and used again.
 * Nothing is committed or pushed; the clone's .git only records the worktree. Returns its folder.
 */
async function separateCopy(clone, projectId, { dryRun = false } = {}) {
  const dir = copyFolder(projectId);
  if (existsSync(path.join(dir, '.git'))) return dir;
  if (existsSync(dir) && readdirSync(dir).length) throw new Error(t('The folder of the separate copy is in use: {path}', { path: dir }));
  if (dryRun) return dir;
  ensureDir(path.dirname(dir));
  const { run } = await import('./workspace.mjs');
  const r = await run('git', ['-C', clone, 'worktree', 'add', '--detach', dir, 'HEAD'], clone, { maxMinutes: 5 });
  if (r.code !== 0) throw new Error(t('The separate copy could not be made: {error}', { error: clip(r.output, 400) }));
  return dir;
}

/** The crew's runs going on in a project: { run, title, agent }. */
async function crewOn(projectId) {
  const { liveRuns } = await import('./runs.mjs');
  return liveRuns().filter(l => l.project === projectId).map(l => ({ run: l.run, title: l.title, agent: l.agent }));
}

/** "work_now_mode": what "Work now" does when a run of the crew is going on in the project: "pause" (the default), "copy" or "ask". */
export const workMode = (config = loadConfig()) => (['copy', 'ask'].includes(config.work_now_mode) ? config.work_now_mode : 'pause');

/**
 * Whether a session holds the crew going on in its project again when the owner comes back to it after going quiet
 * (wakeWork), as when it opened: in their own clone, unless "work_now_mode" is "copy" or the owner let the crew go on.
 */
export const holdsCrew = (work, config = loadConfig()) => !!work && !work.copy && !work.released && workMode(config) !== 'copy';

/**
 * Since when a session in the app is quiet: its "quiet" mark, kept until the owner writes (a system notice's turn doesn't
 * change it), else its last turn, or when it opened or was resumed.
 */
const quietSince = s => s.work?.quiet ?? [s.lastTurn?.at, s.resumed, s.started, s.created].filter(Boolean).sort().pop() ?? null;

/**
 * Whether a "Work now" session open in the app has been quiet for FRESH_HOURS, with no turn going on and nothing
 * waiting to go: when the owner comes back to it, it starts again clean (openWork, sayToWork).
 */
export function staleWork(session, at = Date.now()) {
  if (!session?.work || session.mode !== 'app' || session.status !== 'open' || session.working || session.paused || session.midTurn || (session.queue ?? []).length) return false;
  const last = quietSince(session);
  return !!last && at - Date.parse(last) >= FRESH_HOURS * 3_600_000;
}

// The projects' "Work now" openings, one at a time each: a second click, or a message sent meanwhile, finds the session
// the first one opened. And, by project, the conversation being ended for a new one to take its place (openNow).
const opening = new Map();
const restarting = new Map();

/**
 * "Work now", the owner's click on a project's page: opens (or brings back) the project's session at once. When a run
 * of the crew is going on in the project, "choice" or else "work_now_mode" decides: "pause" (the run pauses at a safe
 * point and resumes when the session ends) or "copy" (a separate copy); with "ask" and no choice, nothing opens:
 * { conflict: [runs] } asks the owner to choose. Never opened by an agent: only the app's button calls it, or the
 * owner's message to a conversation quiet for FRESH_HOURS (sayToWork). Returns the session (with "existing" when it was
 * open). about: why the owner calls the agent now ("Call engineering", with the manager's error): the first thing in its
 * context, or its next message when the session was open. A session open but quiet for FRESH_HOURS is not brought
 * back: it ends with its summary and the new one opens from it ("fresh": the old one's id), with "message" (the owner's,
 * from sayToWork) in its first turn.
 */
export function openWork(projectId, options = {}) {
  const next = (opening.get(projectId) ?? Promise.resolve()).then(() => openNow(projectId, options)).finally(() => restarting.delete(projectId));
  opening.set(projectId, next.catch(() => {}));
  return next;
}

async function openNow(projectId, { tool = 'claude', choice = null, dryRun = false, about = null, message = null, separate = false, run = null, config = loadConfig() }) {
  const sessions = await import('./sessions.mjs');
  const project = config.projects?.[projectId];
  if (!project) throw new Error(t('Unknown project: {id}', { id: projectId }));
  // A task of the crew going on (or paused in the middle of its step) in this project: the owner talks live with its own
  // agent, in the task's session (src/talk.mjs), instead of a separate one that knows nothing of it. "separate" (the
  // owner's choice), "Call engineering" (about) and a conversation started again (message) open the session as before.
  const notes = [];
  if (!separate && !about && !message && tool === 'claude') {
    const routed = await taskConversation(projectId, { run, dryRun, config });
    if (routed.talk || routed.choose) return routed;
    notes.push(...routed.notes);
  }
  const opened = await openSeparate(sessions, projectId, { tool, choice, dryRun, about, message, config });
  if (notes.length && !dryRun && !opened.existing && opened.id) for (const line of notes) sessions.noteSession(opened.id, line);
  return notes.length ? { ...opened, notes } : opened;
}

/**
 * Where "Work now" goes with a task of the crew in the project (talkTargets, src/talk.mjs): { talk } (the conversation
 * opened with its agent: the one at work first; "run", the one the owner chose), { choose } (several tasks: the owner
 * picks one, or the separate session), or { notes } (none to talk with: the lines that say why, for the separate
 * session: a task only queued, one on Codex or Grok, a team lead's step).
 */
export async function taskConversation(projectId, { run = null, dryRun = false, config = loadConfig(), targets = null } = {}) {
  const talk = await import('./talk.mjs');
  const found = targets ?? talk.talkTargets(projectId, { config });
  const ready = found.targets.filter(x => !x.fallback);
  const target = run ? ready.find(x => x.run === run) : ready.length === 1 ? ready[0] : null;
  if (run && !target) throw new Error(t('That task has no agent to talk with now: it ended, or it is not going on.'));
  if (!target && ready.length > 1) return { choose: ready };
  if (target) return { talk: dryRun ? target : { ...target, ...talk.openTalk(target.run, { from: 'work-now', config }) } };
  const notes = found.targets.map(x => talk.fallbackLine(x.fallback, x.title, config));
  if (found.queued.length) {
    notes.push(t('A task of this project is in the queue, not started yet: this session is separate from it ({titles}).', { titles: found.queued.slice(0, 3).map(q => `"${q.title}"`).join(', ') + (found.queued.length > 3 ? ` ${t('and {count} more', { count: found.queued.length - 3 })}` : '') }));
  }
  return { notes };
}

/** "Work now"'s separate session with the agent in charge, as it always opened (see openWork). */
async function openSeparate(sessions, projectId, { tool, choice, dryRun, about, message, config }) {
  const project = config.projects[projectId];
  const profileId = workProfileId(projectId, tool);
  const open = sessions.listSessions().find(s => s.work && s.project === projectId && s.mode === 'app' && ['open', 'login', 'starting'].includes(s.status));
  const stale = staleWork(open);
  if (open && !stale) {
    if (about && !dryRun) sessions.sayToSession(open.id, `## Why ${config.owner || 'the owner'} called you now\n${about}`);
    // The owner's message to a conversation this one took the place of meanwhile (sayToWork).
    if (message && !dryRun) {
      moveImages(`session/${message.from}`, `session/${open.id}`, message.images);
      sessions.sayToSession(open.id, message.text, { images: message.images });
    }
    return { ...open, existing: true };
  }
  const clone = sessions.projectClone(project);
  if (!clone) throw new Error(t('No clone of yours on this computer: set "local_clone" in its settings.'));
  const crew = await crewOn(projectId);
  if (!['pause', 'copy'].includes(choice)) choice = crew.length && workMode(config) !== 'ask' ? workMode(config) : null;
  if (crew.length && !choice) return { conflict: crew };
  const copy = crew.length > 0 && choice === 'copy';
  const dir = copy ? await separateCopy(clone, projectId, { dryRun }) : clone;
  const where = { dir, copy, crew: crew.map(c => ({ ...c, paused: choice === 'pause' })), ...(about ? { about } : {}) };
  // The conversation quiet for a day ends first, so its summary is in the new one's context; what would keep the new one
  // from opening (its account out of usage, say) is told before that.
  if (stale) {
    where.fresh = { since: quietSince(open), ...(message ? { message: true } : {}) };
    if (!dryRun) {
      sessions.accountToOpen(config, sessions.planWork(config, profileId, where).profile);
      // Until the new one is open, a message to the old conversation waits for it (sayToWork).
      restarting.set(projectId, open.id);
      await sessions.endSession(open.id, { fresh: true });
      where.fresh.summary = readWorkNotes(projectId, 3).some(n => n.session === open.id);
    }
  }
  if (dryRun) {
    const { profile, prompt } = sessions.planWork(config, profileId, where);
    return { dryRun: true, profile: profile.id, tool, cwd: dir, copy, crew: where.crew, prompt: prompt.text, ...(stale ? { fresh: open.id } : {}) };
  }
  // The crew's runs pause only once the session answered (pauseCrew, from its first turn that went through): a session
  // that can't answer (its account out of usage, say) never stops the crew.
  const session = await sessions.openSession(profileId, { config, work: { ...where, pause: choice === 'pause' && crew.length > 0 }, ...(message ? { message } : {}) });
  tellManager(openedNews(config, sessions.readSession(session.id) ?? session, where.crew), config);
  return { ...(sessions.readSession(session.id) ?? session), ...(stale ? { fresh: open.id } : {}) };
}

/**
 * The owner's message to a session from the app or their command line (/api/session/say). A "Work now" conversation
 * quiet for FRESH_HOURS starts again clean with it (openWork): the old one ends with its summary, and a new one opens
 * with the project's context as it is now, that summary and the message in its first turn; the answer then carries the
 * new session ("session"). Any other message, and the manager's, goes as always (sayToSession).
 */
export async function sayToWork(id, text, { by = 'owner', images = null, config = loadConfig() } = {}) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (by !== 'owner' || !(staleWork(session) || restarting.get(session?.project) === id)) return sessions.sayToSession(id, text, { by, images });
  const message = clip(String(text ?? '').trim(), 20_000);
  const attached = takeImages(`session/${id}`, images);
  if (!message && !attached.length) throw new Error(t('Write a message.'));
  const item = { id: randomUUID().slice(0, 8), text: message, at: now(), ...(attached.length ? { images: attached } : {}) };
  // No question in the middle of a message: the old conversation's way ("copy" stays "copy"), else the crew pauses.
  const choice = session.work.copy || workMode(config) === 'copy' ? 'copy' : 'pause';
  const opened = await openWork(session.project, { tool: session.tool, choice, message: { ...item, from: id }, config });
  return { ...item, queued: false, position: 0, session: opened };
}

/**
 * After a turn of a "Work now" session that still has the crew's runs to pause (its "pauseAfter", set when it opened
 * with "pause", or when the owner came back to it, wakeWork): the turn went through (ok), so they pause now at a safe
 * point; it ended on the plan's usage limit, so they are let go and the owner reads why in the session; another failure
 * keeps them for the next turn. Returns "paused", "let_go" or "kept". Runs after the turn's record is saved; pause and
 * update stand in for the tests.
 */
export async function pauseCrew(id, r, { sessions = null, pause = null } = {}) {
  sessions ??= await import('./sessions.mjs');
  const session = sessions.readSession(id);
  const runs = session?.work?.pauseAfter ?? [];
  if (!runs.length) return null;
  const titles = session.work.titles ?? {};
  if (!r?.ok && !r?.limit) return 'kept';
  sessions.updateWork(id, { pauseAfter: [] });
  if (!r.ok) {
    sessions.noteSession(id, t("This session couldn't answer ({why}), so the crew's task was not paused and goes on: {titles}.", { why: clip(r.error || r.limit?.text || t('usage limit'), 200), titles: runs.map(run => `"${titles[run] ?? run}"`).join(', ') }), { error: true });
    return 'let_go';
  }
  pause ??= (await import('./runs.mjs')).pauseLive;
  // Held while the session is open and the owner hasn't let it go on (releaseWork); otherwise, at its safe point,
  // the run goes back to the queue (src/runs.mjs).
  const holdWhile = run => () => {
    const s = sessions.readSession(id);
    return s?.status !== 'ended' && (s?.work?.held ?? []).includes(run);
  };
  const paused = session.status === 'ended' ? [] : runs.filter(run => pause(run, 'owner', { holdWhile: holdWhile(run) }));
  sessions.updateWork(id, { held: [...new Set([...(session.work.held ?? []), ...paused])], titles });
  return 'paused';
}

/**
 * "Let it go on", the owner's click on the session's notice: the crew's runs it paused go on now, in the crew's own
 * working copy, while the owner keeps working in their clone. A run already paused goes back to the queue; one still
 * pausing goes back by itself at its safe point (holdWhile in pauseCrew). The session holds the crew no more, even when
 * the owner comes back to it after it went quiet (holdsCrew). Returns the runs given back.
 */
export async function releaseWork(id) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (!session?.work) throw new Error(t('Session not found.'));
  const held = session.work.held ?? [];
  // the runs not paused yet (the session hasn't answered) are let go too
  if (held.length || session.work.pauseAfter?.length) sessions.updateWork(id, { held: [], pauseAfter: [], released: now() });
  if (!held.length) return [];
  const { resume } = await import('./queue.mjs');
  for (const run of held) if (readRun(run)?.status === 'paused') resume(run);
  const config = loadConfig();
  const titles = held.map(run => session.work.titles?.[run] ?? run);
  sessions.noteSession(id, t('The crew\'s task goes on now in its own working copy: {titles}.', { titles: titles.map(x => `"${x}"`).join(', ') }));
  tellManager(`${sessionAbout(config, session)}: ${config.owner || 'the owner'} let the crew's run ${held.join(', ')} go on while they work.`, config);
  return held;
}

/**
 * A "Work now" session ended (by the owner; "fresh": quiet for FRESH_HOURS, as the owner came back to it, see openWork)
 * or went quiet for IDLE_MINUTES: its summary is written and kept, the crew's runs it paused go back to the queue (one
 * still pausing goes back by itself at its safe point, holdWhile in pauseCrew) and the manager is told. Gone quiet, it
 * stays open, marked "quiet", until the owner writes again (wakeWork). Returns the summary.
 */
export async function closeWork(id, { ended = true, fresh = false } = {}) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (!session?.work) return null;
  const config = loadConfig();
  const owner = config.owner || 'the owner';
  // Only what came after the last summary; marked at once, so the idle check doesn't write it twice.
  const since = session.work.summarized ?? null;
  const items = sessions.sessionHistory(id, null, 600).items.filter(e => !since || (e.at ?? '') > since);
  const held = session.work.held ?? [];
  sessions.updateWork(id, { summarized: now(), held: [], pauseAfter: [], quiet: ended ? null : quietSince(session) ?? now() });
  // Only the runs still paused: one canceled or failed meanwhile stays as it is.
  const { resume } = await import('./queue.mjs');
  const resumed = held.filter(run => readRun(run)?.status === 'paused' && resume(run) === 'queued');
  if (!ended && held.length) {
    sessions.noteSession(id, t("No activity for {minutes} minutes: the crew's task goes on now in its own working copy: {titles}. When you write again, the crew's task going on in this project pauses again at a safe point, once the agent answers.", { minutes: IDLE_MINUTES, titles: held.map(run => `"${session.work.titles?.[run] ?? run}"`).join(', ') }));
  }
  const { askQuick } = await import('./digest.mjs');
  const summary = await summarize(config, session, items, askQuick);
  if (summary) sessions.noteSession(id, t('Summary kept for the next conversation. Done: {done}{open}', { done: summary.done, open: summary.open ? ` ${t('Left open: {open}', { open: summary.open })}` : '' }));
  // The owner wrote again while the summary was written: the manager already heard that they are back (wakeWork).
  const back = !ended && !sessions.readSession(id)?.work?.quiet;
  const about = sessionAbout(config, session);
  const nothing = since ? 'Nothing new since its last summary.' : 'Nothing was done.';
  const what = fresh ? `quiet for over ${FRESH_HOURS} hours, the conversation ended as ${owner} came back to it, and a new one starts clean from its summary`
    : ended ? 'the session ended' : back ? `the summary of what was done before ${owner} came back` : `no activity for ${IDLE_MINUTES} minutes; the session stays open`;
  const crew = ended ? (resumed.length ? ` The crew's run ${resumed.join(', ')} went back to the queue.` : '')
    : back ? '' : ` Meanwhile the crew and the queue go on in this project as usual${resumed.length ? ` (the crew's run ${resumed.join(', ')} went back to the queue)` : ''}${holdsCrew(session.work, config) ? `; when ${owner} writes again, the crew's run going on there pauses again at a safe point once the agent answers, and you are told` : ''}.`;
  tellManager(`${about}: ${what}. ${summary ? `Done: ${clip(summary.done, 500)}${summary.open ? ` Left open: ${clip(summary.open, 400)}` : ''}` : nothing}${crew}`, config);
  return summary;
}

/**
 * The owner back in a "Work now" session gone quiet (their message: sayToSession takes its "quiet" mark off): the
 * crew's runs going on in the project pause again at a safe point once the agent answers, as when it opened (pauseCrew,
 * holdsCrew), and the manager is told. quiet: since when it was quiet. Returns the runs to pause.
 */
export async function wakeWork(id, quiet = null) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (!session?.work || session.status === 'ended') return [];
  const config = loadConfig();
  const owner = config.owner || 'the owner';
  const holds = holdsCrew(session.work, config);
  const going = holds ? await crewOn(session.project) : [];
  if (going.length) {
    sessions.updateWork(id, { pauseAfter: going.map(c => c.run), titles: { ...session.work.titles, ...Object.fromEntries(going.map(c => [c.run, c.title])) } });
    sessions.noteSession(id, t("You are back: once the agent answers, the crew's task pauses again at a safe point while you work: {titles}.", { titles: going.map(c => `"${c.title}"`).join(', ') }));
  }
  const crew = !holds ? 'The crew goes on in this project, as while it was quiet.'
    : going.length ? `The crew's run ${going.map(c => c.run).join(', ')} in this project pauses again at a safe point once the agent answers, until the session ends or goes quiet again.`
      : 'No run of the crew is going on in this project now.';
  tellManager(`${sessionAbout(config, session)}: ${owner} is back, writing again after a quiet stretch${quiet ? ` (since ${formatDateTime(quiet)})` : ''}. ${crew} Manage the queue again as while ${owner} works: queue no new work on this project unless ${owner} asks for it, and hold back a queued run of it that would conflict.`, config);
  return going.map(c => c.run);
}
