// "Work now": the owner acts on a project at once, as they would opening Claude Code in a terminal, but inside the app,
// with the project's context ready and the manager told. One click on the project's page opens a live session in the
// app (src/sessions.mjs) with the project's agent in charge (its name and role, src/charge.mjs), or any active agent of its
// crew the owner chooses (workMember, with its own instructions and memory), that really acts: it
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
import { assistantView, cleanSubject } from './assistant.mjs';
import { docsDir } from './access.mjs';
import { moveImages, takeImages } from './attachments.mjs';
import { agentKey, droppedMemoryLines, lessonLines, memoryOn, readAgentLessons, readAgentMemory, readDroppedLines } from './agents.mjs';
import { inCharge, mattersText, openMatters, readRequests } from './charge.mjs';
import { faceSeed, loadAgents, loadConfig, memberId, projectCrew } from './config.mjs';
import { consultable, liveText, memberKey, ownParts } from './consult.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { verifiedSummary } from './liveoutcomes.mjs';
import { liveGitRule } from './livegit.mjs';
import { createLiveTree, releaseLiveTree, restoreLiveTree, reviewLiveTree, verifyLiveTree } from './livework.mjs';
import { LEAD, readMemory } from './leads.mjs';
import { projectCodes } from './matters.mjs';
import { applyMemory, drawerLines, memoryDrawers, memoryRule, readCraft, readDecisions, readNow, takeMemoryBlock } from './memory.mjs';
import { reportEvent } from './news.mjs';
import { planItems } from './planning.mjs';
import { githubFacts, onGithub } from './prcheck.mjs';
import { citeContext, citeMarks, citeSuffix, nowNote } from './prcites.mjs';
import { repoOf } from './pushes.mjs';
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

/**
 * The profile id of a project's "Work now" session, per tool: "project-<id>-work[-codex]" with the agent in charge,
 * "project-<id>-work[-codex]~<member id>" with another member of its crew the owner chose (member).
 */
export const workProfileId = (projectId, tool = 'claude', member = null) => `project-${projectId}-work${tool === 'codex' ? '-codex' : ''}${member ? `~${member}` : ''}`;
const WORK_ID = /^project-(.+)-work(-codex)?(?:~([^~]+))?$/;
/** The project of a "Work now" profile id, or null. */
export const workProject = profileId => WORK_ID.exec(String(profileId ?? ''))?.[1] ?? null;
/** The member a "Work now" profile id names, or null (the agent in charge). */
export const workMemberOf = profileId => WORK_ID.exec(String(profileId ?? ''))?.[3] ?? null;
const toolOf = profileId => (WORK_ID.exec(String(profileId ?? ''))?.[2] ? 'codex' : 'claude');
const toolName = tool => (tool === 'codex' ? 'Codex' : 'Claude Code');

/**
 * The agent a "Work now" session opens with: the agent in charge (no "asked"), or the member of the project's crew the
 * owner chose, by its key ("designer", "writer@site", "lead@site") or its id there. Anyone the crew may consult
 * (consultable, src/consult.mjs: the project's crew, its team lead, and the general crew for a project with a crew of its
 * own), never the manager; an unknown, another project's or an inactive one throws, in plain words.
 * { id (its id in the crew), key, member (as built), lead, inCharge (it is the agent in charge), general }.
 */
export function workMember(config, projectId, asked = null, agents = loadAgents(config)) {
  const project = config.projects?.[projectId];
  if (!project) throw new Error(t('Unknown project: {id}', { id: projectId }));
  const name = project.name ?? projectId;
  const who = inCharge(config, projectId, agents);
  const wanted = String(asked ?? '').trim().replace(/^@/, '');
  if (!wanted) {
    if (!who) throw new Error(t('{project} has no one in its crew to be in charge.', { project: projectId }));
    return { id: who.member.id, key: memberKey(config, projectId, who.member.id), member: who.member, lead: who.lead, inCharge: true, general: false };
  }
  const id = memberId(wanted, projectId);
  const found = consultable(config, projectId, agents).find(c => c.id === id || c.key === wanted);
  if (!found || found.id === 'manager') throw new Error(t('{name} is not an agent of the crew of {project}: choose one of its agents.', { name: wanted, project: name }));
  if (!found.active) throw new Error(t('{name} is inactive and takes no work: choose another agent of {project}.', { name: found.name, project: name }));
  // The member as its project's crew has it (its face, its model); one of the general crew taken for it, as it is.
  const member = projectCrew(config, projectId, agents)[found.id] ?? agents[found.id] ?? found.member;
  return { id: found.id, key: found.key, member, lead: found.id === LEAD, inCharge: who?.member.id === found.id, general: found.general };
}

/**
 * For the app: the agents the owner can call to "Work now" on a project (workMember), the agent in charge first. Each
 * { key, member (its id in the crew), name, role, specialty, seed, face, look, color (its portrait, as the crew's list
 * draws it), lead, inCharge, general (of the general crew, taken for a project with a crew of its own), tasks (the
 * project's tasks it is at work on or paused in: { run, title, state, talk (whether Work now with it opens that task's
 * conversation) }), session (the open "Work now" session's id when it is with this agent, else null) }. Reads only:
 * targets (talkTargets of src/talk.mjs) and sessions (the live sessions) come from the caller.
 */
export function callableAgents(config, projectId, { agents = loadAgents(config), targets = [], sessions = [] } = {}) {
  if (!config.projects?.[projectId]) return [];
  const team = projectCrew(config, projectId, agents);
  const charge = inCharge(config, projectId, agents);
  const open = sessions.find(s => s.work && s.project === projectId && s.mode === 'app' && ['open', 'login', 'starting'].includes(s.status));
  const list = consultable(config, projectId, agents).filter(c => c.active && c.id !== 'manager').map(c => {
    const m = team[c.id] ?? agents[c.id] ?? c.member;
    return {
      key: c.key, member: c.id, name: c.name, role: m.title ?? null, specialty: c.specialty ?? null, seed: faceSeed(m), face: m.face ?? null, look: m.look ?? null,
      color: m.color ?? null, lead: c.id === LEAD, inCharge: charge?.member.id === c.id, general: !!c.general,
      tasks: targets.filter(x => x.agent === c.id).map(x => ({ run: x.run, title: x.title, state: x.state, talk: !x.fallback })),
      session: open && open.member === c.id ? open.id : null,
    };
  });
  return [...list.filter(a => a.inCharge), ...list.filter(a => !a.inCharge)];
}

/**
 * The profile of a project's "Work now" session (never written to the settings): its agent's name and role (the agent
 * in charge, or the member chosen: workMember), the project's blocks of the prompt builder as an automatic profile has
 * them, and the project's external tools (projects.<id>.mcp, through sessionMcp). builderBlocks: the blocks an automatic
 * profile of the project gets. The agent in charge chosen by name has the same profile as with no name.
 */
export function workProfile(config, projectId, tool = 'claude', builderBlocks = [], member = null) {
  const project = config.projects?.[projectId];
  if (!project) throw new Error(t('Unknown project: {id}', { id: projectId }));
  if (!WORK_TOOLS.includes(tool)) throw new Error(t('Choose Claude Code or Codex.'));
  const who = workMember(config, projectId, member);
  const name = project.name ?? projectId;
  const m = who.member;
  return {
    id: workProfileId(projectId, tool, who.inCharge ? null : who.id), name: t('{project}: {agent}, working with you', { project: name, agent: t(m.name ?? who.id) }),
    tool, project: projectId, library_folder: null, prompt_blocks: builderBlocks,
    model: tool === 'claude' ? m.model ?? config.default_model ?? null : null, cwd: null, mcp: [], auto: true,
    work: true, member: who.id, memberName: m.name ?? who.id, memberRole: m.title ?? m.role ?? '', lead: who.lead,
    chosen: !who.inCharge, specialty: m.specialty || m.role || '', key: who.key, base: who.lead ? null : m.base ?? who.id,
  };
}

/** The profile behind a "Work now" profile id, or null when it is not one. */
export function findWorkProfile(config, profileId, builderBlocks = []) {
  const project = workProject(profileId);
  return project && config.projects?.[project] ? workProfile(config, project, toolOf(profileId), builderBlocks, workMemberOf(profileId)) : null;
}

// ---------- The notes kept between sessions ----------

const notesFile = projectId => path.join(DATA, 'projects', String(projectId).replace(/[^\w.-]/g, '_'), 'work-notes.jsonl');

/**
 * The latest summaries of the project's "Work now" sessions, newest first: { at (when it was written: the session's
 * end), started (the session's start; older notes have none), session, tool, member and memberName (its agent; older
 * notes have none), done, open }.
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
export function docsFolder(config, project, cloneOf) {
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
 * What a session's opening asks of its first answer to the owner: short, about "what", and in the form the rules above
 * it ask for writing to the owner. A fixed count of lines here, the last and narrowest order of the message, had won
 * over those rules (an owner's own layout for the messages to them, say). apart: the rules are in the standing
 * instructions, not above (workStanding).
 */
export const openingAnswer = (owner, what = '', apart = false) => `answer ${owner} briefly${what ? `: ${what}` : ''}. The rules ${apart ? 'you were given' : 'above'} on how to write to ${owner}, their layout included, hold for this answer too.`;

/** Whether a "Work now" session's rules go in its standing instructions (workStanding), apart from its first message: on Claude Code. */
export const isApart = session => session?.tool !== 'codex';

/** The rules a "Work now" session holds to (in its standing instructions, workStanding, or its first message on Codex), as lines. */
function workRules(config, project) {
  const owner = config.owner || 'the owner';
  return [
    project.main_push === 'card'
      ? `Never publish anything (a push, a pull request, a release, a message to someone) unless ${owner} asks: Chiefmate refuses it until ${owner} allows it in the app. This project has no pull requests: when ${owner} asks you to send its main branch to GitHub, run "node ${path.join(ROOT, 'src', 'cli.mjs').replaceAll('\\', '/')} push <this folder> <main branch>". It sends nothing yet: it shows ${owner} a card with what goes; once they allow it, run the same command again, once. Never a forced push, never a deleted branch.`
      : `Never push to the main branch, and never publish anything (a push, a pull request, a release, a message to someone) unless ${owner} asks: Chiefmate refuses it until ${owner} allows it in the app.`,
    // CH-873: an item whose work went into a pull request of a session stayed "to do", and the next opening offered it.
    ...(project.main_push !== 'card' && onGithub(project)
      ? [`When the work of an item of the planning board goes into a pull request (one you open, or one already open that you add it to), link them at once: node ${path.join(ROOT, 'src', 'cli.mjs').replaceAll('\\', '/')} plan set <item> --pr <its address>. The item closes by itself once that pull request is merged; unlinked, it stays "to do" and the next session would take it for work not started.`]
      : []),
    ...(noTrace(project) ? ['This project carries no trace of Chiefmate: no mention of Chiefmate, its crew or its agents in commits, branches, files or messages, and no co-author line.'] : []),
    ...(project.docs ? [`The personal documentation is ${owner}'s own: it never goes into the project's repository.`] : []),
    `When an action is refused, say what it was for. Wait for ${owner} only when Chiefmate offers an approval card. A refusal by the execution environment has no such card. Do not bypass it.`,
  ];
}

/**
 * The standing instructions of a "Work now" session (added to Claude Code's own, Codex's developer instructions): who
 * the agent is and its language, the rules that still hold, its own instructions, lessons and memory (memberSections),
 * the personal documentation, the project's notes and its memory (projectRules). Claude Code keeps a conversation's
 * first instructions and, after it summarizes a long conversation, takes those of the turn going on: what is here holds
 * after a summary too, while the first message is summarized away (defect: past its summary, an agent no longer followed
 * the owner's model for PDFs, which only its first message carried, and wrote in English). The first message keeps who
 * called it and why, where it works and the project's state as it opened (workContext). session: the session's record
 * or its profile ({ project, member, memberName, memberRole }). cloneOf: where the owner's clone of a library is.
 */
export function workStanding(config, session, { cloneOf = () => null, agents = loadAgents(config) } = {}) {
  const owner = config.owner || 'the owner';
  const project = config.projects?.[session.project];
  const name = project?.name ?? session.project;
  const identity = assistantView(config) ? `You are Chiefmate, working live with ${owner} on ${name} ("Work now").` : `You are ${session.memberName ?? 'the agent in charge'}${session.memberRole ? ` (${session.memberRole})` : ''}, of the crew of ${name}, working live with ${owner} on it ("Work now").`;
  if (!isApart(session)) return `${identity} The project's context came with your first message.`;
  const head = `${identity} Talk to ${owner} in ${languageName(config.language || 'en')}, short and plain. What follows holds for the whole session, after a summary of the conversation too; the project's state as the session opened came with your first message.`;
  if (!project) return head;
  let who = null;
  try {
    who = workMember(config, session.project, session.member ?? null, agents);
  } catch {
    // a member gone from the crew: its rules and the project's, without its own
  }
  const member = who?.id ?? session.member ?? null;
  const profile = { member, memberName: assistantView(config) ? 'Chiefmate' : session.memberName ?? who?.member.name ?? member };
  return [
    head,
    `## The rules that still hold\n${workRules(config, project).map(r => `- ${r}`).join('\n')}`,
    ...(who ? memberSections(config, session.project, profile, agents, { marks: false }) : []),
    ...projectRules(config, session.project, { member, base: who && !who.lead ? who.member.base ?? who.id : null, cloneOf, drawers: !!who && !!workMemoryKey(config, { project: session.project, member: who.id }) }),
  ].join('\n\n');
}

/**
 * The project's context, for the session's first message: who the agent is, why the owner called it, where it works,
 * where what its standing instructions name stands now, the project's open matters (openMatters in src/charge.mjs: the
 * board, the deliveries waiting, the week's runs, the live sessions) and the subjects left open (the requests to the
 * manager, the crew's questions, the summaries of the earlier sessions). Its rules, instructions, notes and memories are
 * in its standing instructions (workStanding).
 * where: { dir, copy (a separate copy), crew (runs going on: { title, paused }), about (why the owner called the agent
 * now, as "Call engineering" does: read first), fresh (the conversation before this one, quiet for FRESH_HOURS: { since,
 * summary (whether its summary was kept), message (the owner's message comes with this one) }) }. sessions: the live
 * sessions.
 */
export function workContext(config, projectId, profile, where, { cloneOf = () => null, sessions = [] } = {}) {
  const project = config.projects[projectId];
  // Codex takes its standing instructions on the command line (codexInstructions in src/sessions.mjs), past whose limit
  // on Windows (32,767 characters) an agent's instructions and memories go: there they stay in the first message.
  const apart = isApart(profile);
  const owner = config.owner || 'the owner';
  const name = project.name ?? projectId;
  const parts = [];
  // Who the agent is, truthfully: the agent in charge, or the member the owner chose (and who is in charge then).
  const charge = profile.chosen ? inCharge(config, projectId) : null;
  const field = clip(String(profile.specialty ?? '').replace(/\s+/g, ' ').trim(), 200);
  const specialty = field && field !== profile.memberRole ? ` Your specialty: ${field}${/[.!?]$/.test(field) ? '' : '.'}` : '';
  const who = assistantView(config)
    ? `${owner} opened a work conversation on ${name}. You are Chiefmate. Use the project's instructions and memory.${specialty}`
    : profile.chosen
      ? `${owner} opened this session with "Work now" on the project's page and chose you for it: they want to act on ${name} right away, with you, as in a terminal. You are ${profile.memberName}, ${profile.lead ? 'the team lead' : 'a member'} of ${name}'s crew in Chiefmate${charge && charge.member.id !== profile.member ? ` (the agent in charge of the project is ${charge.member.name ?? charge.member.id}: ${owner} chose you instead)` : ''}.${specialty}`
      : `${owner} opened this session with "Work now" on the project's page: they want to act on ${name} right away, with you, as in a terminal. You are ${profile.memberName}, ${profile.lead ? 'the team lead' : 'the agent in charge'} of ${name} in Chiefmate's crew.`;
  parts.push(`## You: ${assistantView(config) ? 'Chiefmate' : profile.memberName}${profile.memberRole ? ` (${profile.memberRole})` : ''}, working now with ${owner}
${who} Here you work directly with ${owner}, not as a step of a run: no queue, no review, no manager's authorization. You read, edit, run commands and use the project's tools. ${apart ? `Your instructions, the rules that hold here, the project's documentation and notes and the memories are in your standing instructions, for the whole session.` : `Talk in ${languageName(config.language || 'en')}, short and plain.`}`);
  if (where.about) parts.push(`## Why ${owner} called you now\n${where.about}`);
  const switched = where.switched;
  if (switched) parts.push(`## Another agent's session ended for this one
${owner} was working on ${name} with ${switched.name} in "Work now" and chose you now: there is one such session per project at a time (they share ${owner}'s clone), so ${switched.name}'s ended${switched.summary ? ', with its summary (the newest under "Subjects left open")' : ''}. Whatever ${switched.name} left uncommitted in the folder is still there: check git status first.`);
  const fresh = where.fresh;
  if (fresh) parts.push(`## A conversation started again
${owner}'s "Work now" conversation before this one had been quiet since ${formatDateTime(fresh.since)}, over ${FRESH_HOURS} hours, so it ended${fresh.summary ? ' with its summary (among the earlier sessions under "Subjects left open")' : ''} and this one starts clean, with the project as it is now. What that conversation knew may have changed since: check before you rely on it.`);
  const crew = where.crew ?? [];
  parts.push(`## Where you work
${where.tree ? `A separate Git worktree at ${where.dir}. It starts from a local commit. Pending and ignored files in the original folder stay there.` : where.copy ? `A separate copy of ${owner}'s clone (a git worktree, made detached at their clone's commit and kept between sessions: an earlier session may have left it on a branch of its own, so check git status first): ${where.dir}. A run of the crew goes on in the project meanwhile. Before you commit, create a branch named for the work (nothing that mentions Chiefmate); ${owner}'s clone sees it at once.` : `${owner}'s own clone of the project: ${where.dir}.`}${crew.length ? `\nThe crew's run${crew.length > 1 ? 's' : ''} in this project: ${crew.map(c => `"${c.title}"${c.paused ? ` (paused at ${owner}'s click; it resumes when this session ends, or after ${IDLE_MINUTES} minutes with no activity, and pauses again when ${owner} writes)` : ' (going on, in its own working copy)'}`).join('; ')}.` : ''}`);
  if (where.tree) parts.push(`## Separate working copy
This conversation owns only ${where.dir}, a Git worktree at ${where.tree.base}. Work inside it, not in the owner's original folder or any sibling worktree. Uncommitted changes in those folders are absent. Use a distinct branch before committing. Do not remove a worktree, reset another branch, merge or publish without the owner's approval. Check changes against the current base and report conflicts and test results before integration. The project memory is shared. Keep unfinished work and its summary specific to this subject. Use the separate browser and an unused port for local previews.`);
  if (!apart) {
    parts.push(`## The rules that still hold\n${workRules(config, project).map(r => `- ${r}`).join('\n')}`);
    parts.push(...memberSections(config, projectId, profile));
  }
  parts.push(...projectSections(config, projectId, { member: profile.member, base: profile.base ?? null, cloneOf, sessions, apart, drawers: !!profile.member && !!workMemoryKey(config, { project: projectId, member: profile.member }) }));
  const gitCheck = liveGitRule(project, profile.tool);
  if (gitCheck) parts.push(gitCheck);
  if (where.tree) parts.push('For this conversation, follow the separate checkout rule above even if older project notes name another folder. Never switch to a branch already in use elsewhere. If the common base is behind, report it and plan updates in your own worktree.');
  parts.push(where.about
    ? `## Now\nStart with why ${owner} called you (above), reading what you need of the rest, and ${openingAnswer(owner, '', apart)}`
    : fresh?.message ? `## Now\nRead the documentation's index (${apart ? 'your standing instructions say where, ' : ''}when there is one) and what you need of the above, then answer the message from ${owner} that comes right after this one.`
    : `## Now
Read the documentation's index (${apart ? 'your standing instructions say where, ' : ''}when there is one) and what you need of the above, then ${openingAnswer(owner, 'where the project stands and what is open', apart)} Then wait for what ${owner} wants to do.`);
  return parts.join('\n\n');
}

/**
 * The member's own part of a "Work now" session's standing instructions (workStanding): its instructions as a step of its gets them (its role's
 * file, the installation's and the project's notes for it, its own as an agent of the settings: ownParts, src/consult.mjs,
 * never a team lead's role nor the manager's work), the installation's instructions for its live sessions only
 * ("live_instructions": liveText, src/consult.mjs; its steps never get them), its lessons and its memory's five drawers in the project
 * (src/memory.mjs: the owner's decisions, the project's notes, its craft, its pitfalls and its fronts of work), with how
 * to update them from the session (keepWorkMemory). A team lead's memory is the project's, already among the sections.
 * The instructions go whole, as its steps get them: a cut had dropped, unseen, the rules at their end. Past
 * AGENT_TEXT_MAX the daily check tells the owner (src/dailycheck.mjs), who decides whether to condense them.
 * marks: false leaves out where what the memory names stands now (the first message says it, workContext).
 */
export function memberSections(config, projectId, profile, agents = loadAgents(config), { marks = true } = {}) {
  let who;
  try {
    who = workMember(config, projectId, profile.member, agents);
  } catch {
    return [];
  }
  const owner = config.owner || 'the owner';
  const name = config.projects[projectId].name ?? projectId;
  const parts = [];
  const own = ownParts(who.member).map(p => p.text).join('').trim();
  if (own) {
    parts.push(`## Your instructions as a member of the crew
The instructions your steps in Chiefmate's runs get, with this installation's and this project's notes for you. They hold here too, except what is only for a step of a run (the step's report and its headings, the run's branch, never pushing, a team lead's review): here there is no run, and the rules above and ${owner}'s word come first.

${own}`);
  }
  const live = liveText(who.member);
  if (live) {
    parts.push(`## Your instructions for live sessions
This installation's instructions for you when you work live with ${owner}, as now. Your steps in Chiefmate's runs don't get them.

${live}`);
  }
  const key = workMemoryKey(config, { project: projectId, member: who.id });
  if (key) {
    const drawers = memoryDrawers(config, { key, projectId, name: profile.memberName });
    const lessons = lessonLines(readAgentLessons(key, projectId)).join('\n').trim();
    if (lessons) parts.push(lessons);
    const named = drawers.map(d => d.text).join('\n');
    // A line it dropped and brought back, in any drawer, is no longer shown as dropped.
    const dropped = droppedMemoryLines(readDroppedLines(key, projectId, { memory: named })).join('\n');
    parts.push(`## Your memory, in five drawers (${profile.memberName}'s; kept whole, nothing is cut)
The same memory your steps in the crew's runs read and update, for ${name}. Read it all before you start.
${drawerLines(drawers).join('\n')}${marks ? nowLine(named, openingCites(config, projectId)) : ''}${dropped}

${memoryRule(config, name, { live: true }).join('\n')}`);
  }
  return parts;
}

/** The key a "Work now" session's member keeps its memory under (as a step's, src/runs.mjs), or null: none for a team lead, or with "agent_memory" off. */
export const workMemoryKey = (config, session) => (session?.member && session.member !== LEAD && session.member !== 'manager' && memoryOn(config) ? agentKey(config, session.project, session.member) : null);

/** A "Work now" agent's words without its memory block (keepWorkMemory), as the app shows them while it writes. */
export const withoutMemory = text => takeMemoryBlock(text).report;

/**
 * What the agent of a "Work now" session says, with its memory block taken out (memberSections): what changed goes at
 * once to its drawers (applyMemory, src/memory.mjs). { text (what the owner reads), saved (what changed: { added,
 * dropped, fronts, closed, missed, whole, chars }), error }.
 */
export function keepWorkMemory(config, session, text) {
  const key = session?.work ? workMemoryKey(config, session) : null;
  if (!key) return { text, saved: null };
  const taken = takeMemoryBlock(text);
  if (!taken.memory) return { text, saved: null };
  try {
    return { text: taken.report, saved: applyMemory(config, { key, projectId: session.project, body: taken.memory, by: session.memberName ?? session.member }) };
  } catch (error) {
    return { text: taken.report, saved: null, error: error.message };
  }
}

/** The project's notes, with the member's own (member, else its base's), as one text. */
const notesText = (project, member, base) => [project.about, project.site ? `Site: ${project.site}` : '', project.repository ? `Repository: ${project.repository}` : '', project.notes || '', memberNotes(project, member, base)].filter(Boolean).join('\n\n');

/**
 * What holds for the work on a project, from its settings and records: the personal documentation (its folder and
 * index), the project's notes (with the member's own), the owner's decisions that hold there and its technical notes
 * (the project's memory, src/memory.mjs). drawers: a crew member's own sections carry those two with its own drawers
 * (memberSections), so they are left out here. cites: what their names are marked against (openingCites), or none: a
 * "Work now" session's standing instructions carry them unmarked, and its first message says where what they name
 * stands now (projectSections with "apart").
 */
export function projectRules(config, projectId, { member = null, base = null, cloneOf = () => null, cites = null, drawers = false } = {}) {
  const project = config.projects[projectId];
  const parts = [];
  const docs = docsFolder(config, project, cloneOf);
  if (docs) {
    const { index, files } = docsIndex(docs.dir);
    parts.push(`## The personal documentation of the project
Folder: ${docs.dir}${docs.copy ? " (Chiefmate's read-only copy of the library: anything changed there is lost)" : ''}.${index ? `\nStart with its index: ${index}. It takes precedence over the repository's own instructions where they differ.` : ''}${files.length ? `\nIts other files: ${files.join(', ')}.` : ''}`);
  }
  const mark = text => (cites ? nowLine(text, cites) : '');
  const notes = notesText(project, member, base);
  if (notes) parts.push(`## The project's notes\n${notes}${mark(notes)}`);
  if (drawers) return parts;
  const owner = config.owner || 'the owner';
  const decisions = readDecisions(projectId);
  if (decisions) parts.push(`## ${owner}'s decisions (recorded with the date and ${owner}'s own words; the newest holds)\n${decisions}${mark(decisions)}`);
  const memory = readMemory(projectId);
  if (memory) parts.push(`## The technical notes of ${project.name ?? projectId} (the project's memory)\n${memory}${mark(memory)}`);
  return parts;
}

/**
 * What a session's first message tells of the project, after who the agent is and the rules ("Work now" and the free
 * terminal of src/terminal.mjs alike): the personal documentation (its index first), the notes (with the member's own,
 * member), the memory (projectRules), the open matters (openMatters in src/charge.mjs: the board, the deliveries
 * waiting, the week's runs, the live sessions) and the subjects left open (the requests to the manager, the crew's
 * questions, the earlier sessions' summaries). What those old texts name (pull requests, board items, runs' branches) is
 * marked with where it stands now (src/prcites.mjs), with the GitHub reading the opening made (src/prcheck.mjs).
 * apart: the documentation, the notes and the memories are in the session's standing instructions (workStanding):
 * only where what they name stands now is said here. Returns the sections.
 */
export function projectSections(config, projectId, { member = null, base = null, cloneOf = () => null, sessions = [], live = true, at = now(), apart = false, drawers = false } = {}) {
  const owner = config.owner || 'the owner';
  // What the old texts below name (pull requests, board items, runs' branches) is marked with where it stands now: the
  // pull requests as GitHub answered as the session opened (src/prcheck.mjs), the board and the runs as they are.
  const all = listRuns();
  const cites = openingCites(config, projectId, { runs: all });
  const parts = apart ? [] : projectRules(config, projectId, { member, base, cloneOf, cites, drawers });
  if (apart) {
    const key = member ? workMemoryKey(config, { project: projectId, member }) : null;
    const named = [notesText(config.projects[projectId], member, base), readDecisions(projectId), readMemory(projectId), ...ownDrawers(key, projectId)].filter(Boolean).join('\n');
    const { marks } = citeMarks(named, cites);
    if (marks.length) parts.push(`## Where what your standing instructions name stands now\nThe project's notes and the memories in your standing instructions name pull requests, board items or runs. Where each stands as this session opens: ${marks.join('; ')}. This replaces what they say of it.`);
  }
  // The board, the runs going on, the pull requests on GitHub (read as the session opens, src/prcheck.mjs), the
  // deliveries waiting, the week's runs and the live sessions: the same summary as the agent in charge's.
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
    const lines = [...open, ...earlier.map(n => `- ${noteLabel(n, at)}: ${clip(n.done, 400)}${n.decided ? ` Decided: ${clip(n.decided, 300)}` : ''}${n.open ? ` Left open: ${clip(n.open, 400)}` : ''}`)];
    const unchecked = [...new Set(lines.flatMap(l => citeMarks(l, cites).unchecked))];
    const intro = earlier.length
      ? `What the earlier sessions' summaries say of pull requests, branches, board items and the main branch is what was known when each ended: it may have changed since. The marks in brackets ("[Now: ...]") say where each stands now${cites.onGithub ? ' (pull requests as GitHub answered as this session opened)' : ''}, and the sections above (the board, the pull requests checked on GitHub) prevail over the summaries. Before telling ${owner} that something is pending, waiting for review or not merged, check it (gh pr view <number>, git fetch and git log origin/main).${unchecked.length ? ` Not checked now: ${unchecked.map(n => `PR #${n}`).join(', ')} (GitHub didn't answer in time, or past the reading's ceiling): don't state where ${unchecked.length > 1 ? 'they stand' : 'it stands'} before checking.` : ''}\n`
      : '';
    parts.push(`## Subjects left open\n${intro}${lines.map(l => `${l}${citeSuffix(l, cites)}`).join('\n')}`);
  }
  return parts;
}

/**
 * The opening's old texts, where pull requests may be named (src/prcheck.mjs reads them on GitHub as the session opens):
 * the earlier sessions' summaries, the requests to the manager, the project's notes, its memory and, with "member", that
 * member's own memory.
 */
export function openingTexts(config, projectId, { member = null } = {}) {
  const project = config.projects?.[projectId] ?? {};
  const notes = readWorkNotes(projectId, 3).flatMap(n => [n.done, n.decided, n.open]);
  const requests = readRequests().filter(x => x.project === projectId && ['pending', 'waiting', 'owner'].includes(x.status)).slice(-6).map(r => r.plan);
  const key = member ? workMemoryKey(config, { project: projectId, member }) : null;
  return [...notes, ...requests, project.notes, ...Object.values(project.agent_notes ?? {}), readDecisions(projectId), readMemory(projectId), ...ownDrawers(key, projectId)]
    .filter(x => typeof x === 'string' && x.trim());
}

/** A member's own drawers in a project (src/memory.mjs: its craft, pitfalls and fronts of work), as texts; none without a key. */
const ownDrawers = (key, projectId) => (key ? [readCraft(key), readAgentMemory(key, projectId), readNow(key, projectId)] : []);

/** What the marks of the opening's old texts are read against (citeContext in src/prcites.mjs). */
function openingCites(config, projectId, { runs = listRuns() } = {}) {
  const project = config.projects?.[projectId];
  const name = project?.name;
  const ours = p => p === projectId || (!!name && p === name);
  let items = [];
  try {
    items = planItems().filter(i => ours(i.project));
  } catch {
    // no board: no item marked
  }
  const on = onGithub(project);
  return citeContext(on ? repoOf(project.repository) : '', { github: githubFacts(projectId), items, runs: runs.filter(r => ours(r.project)), onGithub: on, code: projectCodes(config.projects)[projectId] });
}

/** A line after an old text (a memory, the notes) with where what it names stands now, or '' (nowNote, src/prcites.mjs). */
const nowLine = (text, cites) => nowNote(text, cites);

// The project's notes for a member, whole as its steps get them (src/runs.mjs): its own id's, else its base agent's.
export const memberNoteKey = (project, member, base) => (member && project.agent_notes?.[member] != null ? member : base);
const memberNotes = (project, member, base) => project.agent_notes?.[memberNoteKey(project, member, base)] || '';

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
  return `From the earlier ${kind} session${n.memberName ? ` with ${n.memberName}` : ''} ${started ? `started ${formatDateTime(started)}, ended ${formatDateTime(n.at)}` : `that ended ${formatDateTime(n.at)}`}${close}`;
}

/** Claude Code's added instructions in a "Work now" session (with those of every session in the app). */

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
    else if (e.kind === 'action' && e.outcome) lines.push(`Result (${e.outcome}): ${clip(e.text, 160)}`);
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
Take every fact (commits, pull requests, branches, files) only from the session below: name none it doesn't name.
A command starting is not proof it succeeded. Distinguish local commits, confirmed sends and sends waiting for approval. Report a recovered retry separately from an unresolved failure.

${digest}`;
  const answer = ask ? await ask(prompt, config, { project: session.project, tool: session.tool, trigger: 'session' }).catch(() => null) : null;
  const lastSaid = [...items].reverse().find(e => e.kind === 'say')?.text ?? '';
  const summary = verifiedSummary(parseSummary(answer) ?? { done: clip(lastSaid, 600), open: '' }, items);
  saveWorkNote(session.project, { session: session.id, tool: session.tool, started: session.started ?? session.created ?? null, ...(session.member ? { member: session.member, memberName: session.memberName ?? session.member } : {}), ...summary });
  return summary;
}

// ---------- The manager's line ----------

/** For the manager's situation: the "Work now" sessions open, those gone quiet apart (their project's queue goes on). */
export function workLine(sessions, config = loadConfig()) {
  const open = sessions.filter(s => s.work && s.mode === 'app' && s.status === 'open');
  if (!open.length) return '';
  const owner = config.owner || 'the owner';
  const what = s => `${config.projects?.[s.project]?.name ?? s.project}${s.work?.subject ? `, subject ${JSON.stringify(s.work.subject)} [${s.id}]` : ''} with ${s.memberName ?? 'its agent'} since ${formatDateTime(s.started ?? s.created)}${s.work?.copy ? ', in a separate copy' : ''}`;
  const working = open.filter(s => !s.work.quiet);
  const quiet = open.filter(s => s.work.quiet);
  return [
    working.length ? `${owner} working now (sessions opened with "Work now"; told to you, not asked: queue no new work on the same project unless ${owner} asks for it, hold back a queued run of it that would conflict, and keep the parallel load lighter meanwhile): ${working.map(s => `${what(s)}${s.work?.held?.length ? `, the crew's run ${s.work.held.join(', ')} paused` : ''}`).join('; ')}.` : '',
    quiet.length ? `"Work now" sessions open but quiet (no activity for ${IDLE_MINUTES} minutes or more: their project's crew and queue go on as usual until ${owner} writes again, and you are told then): ${quiet.map(s => `${what(s)}, quiet since ${formatDateTime(s.work.quiet)}`).join('; ')}.` : '',
  ].filter(Boolean).join('\n');
}

/** The latest notes in the app's shape, for a project: { at, done, open }. */
export const workNotesView = projectId => readWorkNotes(projectId, 3).map(n => ({ at: n.at, done: n.done, open: n.open ?? '', member: n.member ?? null, memberName: n.memberName ?? null }));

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

function serialized(project, fn) {
  const next = (opening.get(project) ?? Promise.resolve()).then(fn);
  const done = next.catch(() => {});
  opening.set(project, done);
  done.then(() => { if (opening.get(project) === done) opening.delete(project); });
  return next;
}

const active = session => session && ['open', 'login', 'starting'].includes(session.status);
const sameDir = (a, b) => !!a && !!b && path.relative(a, b) === '';

/** On a second click, retry only the request that opened this particular conversation. */
function previousOpening(list, key) {
  if (!key) return null;
  const same = list.find(s => s.work?.requestKey === key);
  if (same && !active(same)) throw new Error(t('This conversation already ended. Start a new one.'));
  return same;
}

/** The copy belongs to the conversation even after a day of inactivity. */
export async function resumeWork(id, config = loadConfig()) {
  const sessions = await import('./sessions.mjs');
  const saved = sessions.readSession(id);
  if (!saved?.work) return sessions.resumeSession(id);
  return serialized(saved.project, async () => {
    const session = sessions.readSession(id);
    if (session.status !== 'ended' || !session.toolSession) return sessions.resumeSession(id);
    if (session.work.continuedBy) throw new Error(t('This conversation was renewed. Open its newer conversation.'));
    if (sessions.turnOf(id)) throw new Error(t('The previous turn is still stopping. Try again in a moment.'));
    if (sessions.listSessions().some(s => s.id !== id && active(s) && !s.charge && sameDir(session.cwd, s.cwd))) {
      throw new Error(t('Another conversation is using that folder. End it before resuming this one.'));
    }
    if (session.work.tree) {
      await restoreLiveTree(session, sessions.projectClone(config.projects?.[session.project]));
      sessions.updateWork(id, { tree: { ...session.work.tree, released: null } });
    }
    return sessions.resumeSession(id);
  });
}

/** Closing never removes another conversation's working copy. Resume waits for this check. */
export async function releaseWorkTree(id, config = loadConfig()) {
  const sessions = await import('./sessions.mjs');
  const saved = sessions.readSession(id);
  if (!saved?.work?.tree) return false;
  return serialized(saved.project, async () => {
    const session = sessions.readSession(id);
    if (!session?.work?.tree || session.status !== 'ended' || session.work.continuedBy || sessions.turnOf(id)) return false;
    if (session.work.tree.released) return true;
    if (sessions.listSessions().some(s => s.id !== id && active(s) && sameDir(session.cwd, s.cwd))) return false;
    const head = await releaseLiveTree(session, sessions.projectClone(config.projects?.[session.project]));
    if (head) sessions.updateWork(id, { tree: { ...session.work.tree, released: head } });
    return !!head;
  });
}

export async function workChanges(id, config = loadConfig()) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (!session?.work?.tree || session.work.tree.released || session.work.continuedBy) throw new Error(t('Session not found.'));
  return reviewLiveTree(session, sessions.listSessions(), sessions.projectClone(config.projects?.[session.project]));
}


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
 * requestKey: an explicit New conversation in assistant view. An additional one uses its own Git worktree.
 * member: the agent the owner chose, else the agent in charge. For the original Work now action with another member's open,
 * { switch: { id, member, memberName, to, toName } } asks the owner first; "replace" (their yes) ends that one with its
 * summary and opens the new one. A member at work on a task of the project goes to that task's live conversation
 * (taskConversation), as the agent of a task does with no member.
 */
export function openWork(projectId, options = {}) {
  return serialized(projectId, () => openNow(projectId, options).finally(() => restarting.delete(projectId)));
}

async function openNow(projectId, { tool = 'claude', subject = '', requestKey = null, choice = null, dryRun = false, about = null, message = null, separate = false, run = null, member = null, replace = false, config = loadConfig() }) {
  const sessions = await import('./sessions.mjs');
  const project = config.projects?.[projectId];
  if (!project) throw new Error(t('Unknown project: {id}', { id: projectId }));
  // The member chosen, checked before anything: one not in the crew, or inactive, is refused in plain words.
  const chosen = member ? workMember(config, projectId, member) : null;
  // A task of the crew going on (or paused in the middle of its step) in this project: the owner talks live with its own
  // agent, in the task's session (src/talk.mjs), instead of a separate one that knows nothing of it. "separate" (the
  // owner's choice), "Call engineering" (about) and a conversation started again (message) open the session as before.
  const notes = [];
  if (requestKey != null && (!assistantView(config) || typeof requestKey !== 'string' || !/^[a-z0-9-]{16,64}$/i.test(requestKey) || about || replace || run)) {
    throw new Error(t('Invalid conversation request. Refresh the page and try again.'));
  }
  if (!requestKey && !separate && !about && !message && tool === 'claude') {
    const routed = await taskConversation(projectId, { run, dryRun, config, member: chosen?.id ?? null });
    if (routed.talk || routed.choose) return routed;
    notes.push(...routed.notes);
  }
  const opened = await openSeparate(sessions, projectId, { tool, subject, requestKey, choice, dryRun, about, message, config, chosen, replace });
  if (notes.length && !dryRun && !opened.existing && opened.id) for (const line of notes) sessions.noteSession(opened.id, line);
  return notes.length ? { ...opened, notes } : opened;
}

/**
 * Where "Work now" goes with a task of the crew in the project (talkTargets, src/talk.mjs): { talk } (the conversation
 * opened with its agent: the one at work first; "run", the one the owner chose), { choose } (several tasks: the owner
 * picks one, or the separate session), or { notes } (none to talk with: the lines that say why, for the separate
 * session: a task only queued, one on Codex or Grok, a team lead's step). member: the agent the owner chose (its id in
 * the crew): only its own tasks count.
 */
export async function taskConversation(projectId, { run = null, dryRun = false, config = loadConfig(), targets = null, member = null } = {}) {
  const talk = await import('./talk.mjs');
  const all = targets ?? talk.talkTargets(projectId, { config });
  const found = member && !run ? { ...all, targets: all.targets.filter(x => x.agent === member) } : all;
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

/** "Work now"'s separate session with the agent in charge, or the member chosen (see openWork). */
async function openSeparate(sessions, projectId, { tool, subject, requestKey, choice, dryRun, about, message, config, chosen = null, replace = false }) {
  const project = config.projects[projectId];
  const who = chosen ?? workMember(config, projectId);
  const profileId = workProfileId(projectId, tool, who.inCharge ? null : who.id);
  const records = sessions.listSessions();
  const projectRecords = records.filter(s => s.project === projectId);
  const repeated = previousOpening(projectRecords, requestKey);
  if (repeated) return { ...repeated, existing: true };
  const live = projectRecords.filter(s => active(s) && s.work && s.mode === 'app');
  // A message renewing a stale conversation must never go to its more recently opened sibling.
  const open = message ? live.find(s => s.id === message.from || s.work.previous === message.from)
    : requestKey ? null : live.find(s => !chosen || s.member === who.id) ?? live[0];
  if (message && !open) throw new Error(t('This conversation already ended. Start a new one.'));
  const stale = staleWork(open);
  // Another member's session open: the owner says first whether it ends for this one (a message, from sayToWork, goes to
  // the one open, as always).
  const other = !!open && !stale && !!chosen && !message && open.member !== who.id;
  const toName = who.member.name ?? who.id;
  if (other && !replace) return { switch: { id: open.id, member: open.member ?? null, memberName: open.memberName ?? open.member ?? null, to: who.id, toName } };
  if (open && !stale && !other) {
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
  const continuing = (stale || other) && open?.work?.tree;
  const parallel = !!requestKey && (live.length > 0 || records.some(s => active(s) && !s.charge && sameDir(clone, s.cwd)));
  // A project can reserve a fresh checkout for Codex even for its first work conversation. Keep existing
  // conversations in their original folder, including when a quiet one renews with pending edits.
  const isolatedStart = parallel || (!open && tool === 'codex' && project.codex_worktree === true);
  if (isolatedStart || continuing) choice = 'copy';
  if (!['pause', 'copy'].includes(choice)) choice = crew.length && workMode(config) !== 'ask' ? workMode(config) : null;
  if (crew.length && !choice) return { conflict: crew };
  const copy = !!(isolatedStart || continuing || (crew.length && choice === 'copy'));
  let isolated = null;
  if (continuing) {
    await verifyLiveTree(open, clone);
    isolated = { dir: open.cwd, tree: continuing };
  } else if (isolatedStart) {
    // Check the tool and account before creating anything. The client supplies no path or Git reference.
    if (!dryRun) sessions.accountToOpen(config, workProfile(config, projectId, tool, [], who.id));
    isolated = await createLiveTree(clone, { dryRun });
  }
  const dir = isolated?.dir ?? (copy ? await separateCopy(clone, projectId, { dryRun }) : clone);
  const title = assistantView(config) ? cleanSubject(subject || (stale && open.work.subject)) : '';
  const displaySubject = title || (parallel ? t('Conversation {number}', { number: projectRecords.filter(s => s.work).length + 1 }) : '');
  const key = requestKey || (stale && open.work.requestKey);
  const where = { dir, copy, ...(isolated ? { tree: isolated.tree } : {}), ...(key ? { requestKey: key } : {}),
    ...(stale ? { previous: open.id } : {}), ...(displaySubject ? { subject: displaySubject } : {}),
    crew: crew.map(c => ({ ...c, paused: choice === 'pause' })), ...(about ? { about } : {}) };
  // The conversation quiet for a day, or the other member's the owner chose to end, ends first, so its summary is in the
  // new one's context; what would keep the new one from opening (its account out of usage, say) is told before that.
  if (other) {
    where.switched = { id: open.id, name: open.memberName ?? open.member ?? 'the agent before you' };
    if (!dryRun) {
      sessions.accountToOpen(config, sessions.planWork(config, profileId, where).profile);
      await sessions.endSession(open.id, { switched: toName });
      where.switched.summary = readWorkNotes(projectId, 3).some(n => n.session === open.id);
    }
  } else if (stale) {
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
    return { dryRun: true, profile: profile.id, tool, cwd: dir, copy, crew: where.crew, prompt: prompt.text, member: profile.member, memberName: profile.memberName, ...(stale ? { fresh: open.id } : {}), ...(other ? { replaced: open.id } : {}) };
  }
  // The crew's runs pause only once the session answered (pauseCrew, from its first turn that went through): a session
  // that can't answer (its account out of usage, say) never stops the crew.
  let session;
  try {
    session = await sessions.openSession(profileId, { config, work: { ...where, pause: choice === 'pause' && crew.length > 0 }, ...(message ? { message } : {}) });
  } catch (error) {
    if (isolatedStart && !sessions.listSessions().some(s => sameDir(dir, s.cwd))) {
      await releaseLiveTree({ status: 'ended', cwd: dir, work: where }, clone).catch(() => null);
    }
    throw error;
  }
  if (continuing) sessions.updateWork(open.id, { continuedBy: session.id });
  tellManager(openedNews(config, sessions.readSession(session.id) ?? session, where.crew), config);
  return { ...(sessions.readSession(session.id) ?? session), ...(stale && !other ? { fresh: open.id } : {}), ...(other ? { replaced: open.id } : {}) };
}

/**
 * The owner's message to a session from the app or their command line (/api/session/say). A "Work now" conversation
 * quiet for FRESH_HOURS starts again clean with it (openWork): the old one ends with its summary, and a new one opens
 * with the project's context as it is now, that summary and the message in its first turn; the answer then carries the
 * new session ("session"). Any other message, and the manager's, goes as always (sayToSession).
 */
export async function sayToWork(id, text, { by = 'owner', images = null, replyTo = null, config = loadConfig() } = {}) {
  const sessions = await import('./sessions.mjs');
  const session = sessions.readSession(id);
  if (by !== 'owner' || !(staleWork(session) || restarting.get(session?.project) === id)) {
    if (session?.work && session.status === 'ended' && (String(text ?? '').trim() || images?.length)) await resumeWork(id, config);
    return sessions.sayToSession(id, text, { by, images, replyTo });
  }
  const message = clip(String(text ?? '').trim(), 20_000);
  const attached = takeImages(`session/${id}`, images);
  if (!message && !attached.length) throw new Error(t('Write a message.'));
  const item = { id: randomUUID().slice(0, 8), text: message, at: now(), ...(attached.length ? { images: attached } : {}) };
  // No question in the middle of a message: the old conversation's way ("copy" stays "copy"), else the crew pauses.
  const choice = session.work.copy || workMode(config) === 'copy' ? 'copy' : 'pause';
  // The same agent as before, while it is still in the crew; else the agent in charge.
  let member = null;
  try {
    member = session.member ? workMember(config, session.project, session.member).id : null;
  } catch {
    member = null;
  }
  const opened = await openWork(session.project, { tool: session.tool, choice, message: { ...item, from: id }, member, config });
  return { ...item, queued: !!opened.usageWait, position: opened.usageWait ? opened.queue.length : 0,
    ...(opened.usageWait ? { usageWait: opened.usageWait } : {}), session: opened };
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
