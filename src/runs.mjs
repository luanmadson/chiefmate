// How a run (a mission or a one-off task) goes: working copy, the crew in sequence, the manager's review,
// the project's checks and a pull request.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { attachedLines, citedDocs, citedLibraries, citedProjectFiles, denyRules, instructionFiles, stepAccess, stepMcp } from './access.mjs';
import { accountHome, codexAccount, codexEnv, knownHomes, managerClaudeAccount, projectAccount, sameFolder, sessionAccount } from './accounts.mjs';
import { refreshCodexUsage } from './codexaccount.mjs';
import { deniedCommands, deniedPaths, PUBLISHING } from './codexguard.mjs';
import { documentedRevisions, readProject } from './codexreads.mjs';
import { browserOutput, browserServers, closeAfterRun, dropBrowserOutput, stepBrowser, takeBrowser } from './browsers.mjs';
import { addAgentLesson, agentKey, memoryOn } from './agents.mjs';
import { applyMemory, memoryChangeWords, ownMemoryLines, readDecisions, takeMemoryBlock } from './memory.mjs';
import { compactEnv, compactWindow, contextWindow, NETWORK_ERROR, runClaude, signInBeforeStep } from './claude.mjs';
import { closingState, closingTurn, closingWatch } from './compaction.mjs';
import { loadConfig, memberId, projectCrew } from './config.mjs';
import { AREAS, parseArea, runArea, stepPurpose } from './consumption.mjs';
import { closeDefect, openDefects, releaseDefect, senderLabel } from './defects.mjs';
import { askedLevels, currentEffort, effortChangeLine, runEffortChanges, taskEffort, taskLevels, taskModel } from './effort.mjs';
import { askOwner, fileRule, finishRequest, markRead, needsSettings, settlingNow } from './needs.mjs';
import {
  fullReport, generateBrief, generateOutcome, mergeOutcomes, outcomeLabels, outcomeLine, outcomeMarkdown, outcomeTemplate, parseOutcome, shortSummary, shortTitle, verdictIn,
  TITLE_MAX,
} from './digest.mjs';
import { formatDate, formatDateTime, formatDuration, formatNumber, formatPercent, t } from './i18n.mjs';
import {
  answerLines, applyAnswers, applyPlan, applyReview, awaitsDelegation, delegatedReview, ESCALATIONS, finalReviewLines, finalStep, LEAD, leadLines, leadPlanStep,
  leadReviewStep, markReview, MAX_ROUNDS, memberLines, openInbox, readMemory, reviewedBy, saveMemory, SCRATCH_NOT_WORK, settleDelegation, takeAnswers, takeMemory,
} from './leads.mjs';
import { prAsk } from './messagebox.mjs';
import { openReader, readerSettings } from './missionreader.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { refreshProcesses, startedSince, stopLeftovers, SUPPORTED as PROCESSES_READABLE } from './machine.mjs';
import { holdForQuarantine, lostFile, quarantinedBy, writtenSuspects } from './quarantine.mjs';
import { afterNote, parseAfter, waitedBy } from './after.mjs';
import { ARTIFACTS_MB, artifactsDir, artifactsLines, artifactsRecord, keepArtifacts } from './artifacts.mjs';
import { builderSettings, projectInstructions, writtenInstructions } from './prompts.mjs';
import {
  bringConversation, coldResume, coldRule, conversationFile, conversationLines, decisionLines, markTold, newestConversation, readAttempt, readVisits, resumeSection, sessionEnd, stoppedText, unheardAnswers, untoldTalk, workLines,
} from './resume.mjs';
import { addSpeech, askedBy, speechRule } from './speech.mjs';
import { configuredParallel, effectiveLimits } from './spending.mjs';
import { costActivity, legacyStepCosts } from './costs.mjs';
import { creditHold } from './credit.mjs';
import { codexFixPart, conflictNote, fixConflicts } from './merge.mjs';
import { prepareRepair, stageRepair, verifyRepair } from './repair.mjs';
import { matterName, parseItemRef, projectCodes } from './matters.mjs';
import { planItems } from './planning.mjs';
import { checkUnclaimed } from './claims.mjs';
import { citeContext, nowNote } from './prcites.mjs';
import { asNew, forgetEnd, listRuns, readRun, readUsage, runDir, runEnded, runFile, saveRun, stepsOf } from './store.mjs';
import { agentSays, backTurn, endTalk, interruptLine, ownerTurn, pendingTalk, takeInterrupt, talkOn, talkSection } from './talk.mjs';
import { consultRule, consultSection, memberKey } from './consult.mjs';
import { chooseTool, codexEnvironment, codexHome, codexServers, codexWindowsSandbox, GROK_DENY, guardWorks, LOGIN_COMMAND, parseTool, recordQuality, runTool, signedIn, stepDue, stepRecords, TOOL_NAMES, toolAvailable, toolEffort, toolModel, windowsToolAdvice } from './tools.mjs';
import { clip, languageName, now, parseLevel, ROOT, slug, stamp } from './util.mjs';
import {
  advanceClone, baseBranch, bringBase, changedFiles, checkoutBranch, cleanReviewHistory, commitPending, commitsSince, commitSubjects, createBranch, deliverToClone, discardSince, freeBranch, freshenBranch, frontDir,
  headCommit, installSetup, keepOutOfGit, namesChiefmate, newCommits, noTrace, openPullRequest, parseBranchName, pendingChanges, prepareLibrary, prepareWorkspace, projectDir, restoreShelf, runBranch,
  gitHalfway, runChecks, runCopy, scratchAside, scratchStore, shelfRef, shelveWork, takeScratch, traces, withoutScratch,
  keptScratch, SCRATCH, scratchOwner,
} from './workspace.mjs';
import { closeFront, inFront, mayJoin, noteClosed, openFront, reopenFront } from './fronts.mjs';
import { continuedLines, continuesWork } from './leads.mjs';
import { continuedFrom, continuedSection, warmSession } from './resume.mjs';

/**
 * What the app shows as happening right now: one entry per run going on, by run id (runs of different projects go on
 * at the same time). Each entry: { run, title, summary, project, step, agent, started, pid, context, actions, doing,
 * heldUntil },
 * plus, kept off the app, the run as it is in memory (its steps save it as they go), the agent's process and the
 * cancellation asked for.
 */
export const live = new Map();
export const liveRuns = () => [...live.values()].sort((a, b) => (a.since ?? '').localeCompare(b.since ?? ''));
export const liveOf = id => live.get(id) ?? null;
/** The run going on with this id, as it is in memory; null when it is not going on. */
export const activeRun = id => live.get(id)?.memory ?? null;
/** What the app and the manager see of a run going on (without the run object, its process or the cancellation). */
export const livePublic = l => ({
  run: l.run, title: l.title, summary: l.summary ?? null, project: l.project, step: l.step, agent: l.agent, started: l.started, since: l.since, pid: l.pid,
  context: l.context, actions: l.actions, doing: doingNow(l),
});

/** Writes a line in the log of a run going on (the agent's panel). Returns false when it is not going on. */
export function noteLive(id, text) {
  const l = live.get(id);
  if (!l) return false;
  logAction(l, { type: 'action', text });
  return true;
}

/** What the agent of a run going on is doing now, in plain words (one short line). */
export const doingNow = l => (l.waiting ? t('waiting for your next message') : Date.now() < (l.heldUntil ?? 0) ? t('waiting for you') : l.doing ?? null);

/** What the bubble of a run going on needs (speechNow in src/speech.mjs). */
export const liveSpeech = l => ({ step: l.step, agent: l.agent, doing: doingNow(l), held: Date.now() < (l.heldUntil ?? 0) || !!l.waiting, lastAt: l.actions?.at(-1)?.at ?? null, since: l.started ?? null });

/** A line said by the agent of a run going on (cli.mjs say), for its speech bubble. Returns the entry. */
export function stepSays(runId, step, text) {
  const l = liveOf(String(runId ?? ''));
  const run = activeRun(String(runId ?? ''));
  if (!l || !run || !l.agent) throw new Error(t('No agent is at work on this run now: only a step going on speaks.'));
  if (step && Number(step) !== l.step) throw new Error(t('This step is no longer going on.'));
  const entry = addSpeech(run, { step: l.step, agent: l.agent, by: 'agent', text });
  if (!entry) throw new Error(t('Say something: one short line.'));
  saveRun(run);
  return entry;
}

// No crew member pushes anything to GitHub or changes it: Chiefmate itself pushes the branch and opens the pull
// request at the end of the run. Claude Code refuses the commands that start with these words.
export const ALWAYS_DISALLOWED = ['Bash(git push:*)', 'Bash(gh pr:*)', 'Bash(gh repo:*)', 'Bash(git remote:*)'];

// A review may edit files and test them. Repository metadata belongs to Chiefmate.
export const REVIEW_DENIED = ['commit', 'reset', 'rebase', 'update-ref', 'commit-tree', 'checkout', 'switch', 'merge', 'cherry-pick', 'tag', 'branch -D'].map(cmd => `Bash(git ${cmd}:*)`);

export function restrictCodexReview(access, agent, account) {
  access.denied.push(...denyRules(path.join(ROOT, 'config')), ...denyRules(account?.configDir || codexHome()));
  agent.disallowed = [...(agent.disallowed ?? []), ...REVIEW_DENIED];
}

// One local record permission per reviewer process. It cannot call the manager's conversation endpoints.
const reviewTurns = new Map();
export function activeReviewTurn(key) {
  const run = reviewTurns.get(key);
  const l = run && liveOf(run.id);
  return l && l.memory === run && !l.cancelRequest && !l.pauseRequest && l.step === run.steps.length + 1 &&
    run.status === 'running' && run.review?.status === 'running' && run.review.agent === 'manager' && run.review.tool === 'codex' ? run : null;
}

function runReviewTurn(run, options) {
  const key = randomUUID();
  const env = { ...options.env, CHIEFMATE_REVIEW_TURN: key };
  const proc = runTool('codex', { ...options, env, review: true });
  reviewTurns.set(key, run);
  return { ...proc, promise: proc.promise.finally(() => reviewTurns.delete(key)) };
}

/** Chiefmate's command line, for a step: to ask for the owner (src/needs.mjs) and to propose items (src/planning.mjs). */
function cliCommand() {
  const cli = path.join(ROOT, 'src', 'cli.mjs').replaceAll('\\', '/');
  return 'node ' + (/\s/.test(cli) ? '"' + cli + '"' : cli);
}

// self: the step's own member (its key), left out of the crew it may consult; null: no consultation (the final review).
// runId: the run whose kept files folder the steps are told of (src/artifacts.mjs).
function crewRules(config, project, projectId, reportLang = config.language || 'en', self = null, runId = null, managedGit = false) {
  const consult = self ? consultRule(config, projectId, cliCommand(), self) : '';
  const owner = languageName(config.language || 'en');
  const content = languageName(project.language || config.language || 'en');
  return `## Chiefmate rules (for the whole crew)
- You are part of the Chiefmate crew, working on one step of a run. Work alone, step by step. Avoid subagents: start one only when it is truly necessary, and never several at once.
- The current folder is a working copy of the project, already on the run's branch. ${managedGit ? 'Leave corrections in the working copy for Chiefmate to commit. Never change Git metadata.' : `Commit your work with clear messages that follow the project's convention (see \`git log\`); if there is none, write them in ${content}.`} Never push, switch branches or open pull requests: Chiefmate does that at the end.
- If the project's playbook says to create a branch, push or open a pull request, skip that part.
- \`.tmp/\` (your scratch folder: it starts empty in each run and stays this run's own until the run ends, kept aside while another run uses the copy; Chiefmate's checks don't see it) and \`.playwright-mcp/\` are already kept out of git by the working copy's local exclude: don't add them to \`.git/info/exclude\` or \`.gitignore\`, and never commit them.${runId ? ` When the run ends, Chiefmate keeps a copy of the files left in \`.tmp/\` in the run's own folder, \`${artifactsDir(runId)}\` (a folder named \`final\` first, then the newest, up to ${ARTIFACTS_MB} MB; never \`node_modules\`, \`.env\` or other secret files), shown on the run's page: save the run's final files (a video, a PDF, a presentation) in \`.tmp/<topic>/final/\` and cite them in your report by that kept path (you don't open that folder: it is in Chiefmate's \`data/\`).` : ''} The pages the browser saves go to a folder of the run outside the working copy, emptied when your step ends: never copy them into the project.${noTrace(project) ? `
- Others work on this project too and must not learn of Chiefmate or of AI agents from it: never write "Chiefmate", "Claude" or that an AI or agent did the work in commit messages, file or folder names (temporary ones too, such as no chiefmate_*.py), code, comments or documentation. Commit messages read as the owner's own, in the project's convention. Delete the temporary files and scripts you create before you finish, or keep them outside the project's folder.` : ''}
- The project's documentation outranks your own preferences. Read what you need before changing anything.
- Run one test suite at a time. Never split it into simultaneous commands. Keep the runner's own parallelism modest and run every required check.
- Write project content in the language the project already uses.
- If you get stuck, undo whatever is half-done and explain it in your report.
- When you see something wrong in the same place as your part, or of the same kind, fix it too if it is small, safe and needs no new decision, and list it in your report. Work worth doing beyond that (large, risky or in another area): don't do it, propose it for ${config.owner || 'the owner'}'s planning board, during the step or at its end, with \`${cliCommand()} plan propose ${projectId} "<short title, at most ${TITLE_MAX} characters: what will be done>" --summary "<1-2 sentences: what and why>" --agent <member who should do it> --priority high|medium|low\`. Propose only what has a clear gain, one item per idea, and check \`${cliCommand()} plan list --project ${projectId} --all\` first so you don't repeat an item. The manager triages the proposals and ${config.owner || 'the owner'} decides. Don't propose fixes within your own task or the next run of a mission already approved: those you just do.
- Never read, list or copy Chiefmate's \`data/\` folder (including \`data/browser-profile\`, the browser profile Chiefmate uses for the owner), other projects' working copies or other projects' personal documentation. You only get the folders this step needs.
- When you need ${config.owner || 'the owner'} to act (sign in somewhere, confirm something, do what only a person can do), don't stop and don't work around it: run \`${cliCommand()} needs-you "<what to do, in ${owner}>" [--url <address>] [--wait] [--check "<command that succeeds once it is done>"]\` with the Bash tool's timeout at 600000 ms. Chiefmate shows the request to the owner and opens the address in their browser. With --wait the command returns once the owner clicks "I did it" (or the check succeeds); if it says it is still waiting, run the command it prints. If it gives up waiting, finish what you can and say in your report what is left for the owner. Never type passwords or codes yourself.
${fileRule(config, projectId).split('\n').map(line => `- ${line}`).join('\n')}
- When you notice an error or failure of Chiefmate or of the communication between agents (a notice that never came, outdated information on the board or in your opening context, a Chiefmate command or tool that failed, a missing instruction), report it on your own at once, without waiting for ${config.owner || 'the owner'} to ask: \`${cliCommand()} defect report "<what happened>. Expected: <what should have happened>."\`. One report per defect, then go on with your work, and mention it in your report. It reaches the manager marked as your step's, never as ${config.owner || 'the owner'}'s message, and writes nothing in the project's folder.
- ${config.owner || 'The owner'} may write to you directly from the app while you work: the message arrives as your next turn, with your work kept as it was. Answer it in one short message, then go on. To ask ${config.owner || 'the owner'} to choose ("Resend or SES?"), run \`${cliCommand()} needs-you "<the context, then the question, in ${owner}>" --options "<option>|<option>" --recommend <option> --why "<one short sentence: why you recommend it>"\` (2 to 6 short options, in ${owner}). ${config.owner || 'The owner'} looks after many projects and may not remember this one, so the text starts with its context in two or three plain sentences: what it is about and where it came from (the task, or their own request), and why the choice matters; then the question, and what each option changes in practice, one line each, as someone who never saw the work would understand it. They get one button per option and a field to write, and the command waits and prints the answer: the option, their own words, or both. Keep needs-you without options for what they must do outside the app. For an open question, use needs-you with --wait: they can answer from the app, and the answer comes back as the command's output.
- A level 1 choice within your task (low risk and inside what was already approved: a name, an order, which of two equivalent ways) is not ${config.owner || 'the owner'}'s to make: ask it first of the manager with \`${cliCommand()} chat say "<the question, with your recommendation>"\` (in a project with a team lead, it reaches the lead first), not with needs-you, and go on with the rest meanwhile; the answer comes as a message. If none has come by the time you need it (a team lead answers at its next step), follow your recommendation and say so in your report. needs-you stays for what only ${config.owner || 'the owner'} can do or decide (sign-ins, money, accounts, personal data, publishing, deleting, a change of direction), and for a choice the lead or the manager sends back to ${config.owner || 'the owner'}.
${speechRule(cliCommand(), owner, config.owner || 'the owner')}${consult ? `
${consult}` : ''}
- Your last message is the step's report, in ${languageName(reportLang)}: short markdown with what you did (and the files), the sources you used, what you left out and why, and what the reviewer should check. ${config.owner || 'The owner'} must understand it in seconds, so it starts with this final summary, in plain words and with these headings exactly, the full report under the last one ("Needs you?" says whether ${config.owner || 'the owner'} must do something besides reviewing the work, and what):
${fenced(outcomeTemplate(reportLang), 'markdown')}`;
}

const BUILDER_TASK = 'Do what the project instructions below (written in the prompt builder) ask.';

/** What a run is about, for its title and summary: the instruction, the prompt builder's prompt or the mission's steps. */
function workOf(run, config = loadConfig()) {
  if (run.kind === 'mission') {
    return [config.missions?.[run.mission]?.description, ...(run.steps ?? []).map(s => `${s.agent}: ${s.part}`)].filter(Boolean).join('\n');
  }
  return run.instruction === BUILDER_TASK && run.builderPrompt ? run.builderPrompt : run.instruction || run.title;
}

/** A mission's own approval level ("level" in its settings: 1, 2 or 3), or null; any other value is an error. */
export const missionLevel = mission => parseLevel(mission?.level);

/**
 * Queues a run. title and summary: given by whoever queues it (the manager's --title and --summary); what is missing
 * comes from the instruction's first sentence at once and from the quick model a moment later (describeLater). branchName:
 * the short name of its branch in a project with no trace (parseBranchName), instead of one from the title. matter: the
 * matter of its board item (src/matters.mjs), the one it opens when it has none (src/planning.mjs).
 */
export function createRun({
  kind, missionId, projectId, agent, instruction, review = false, origin = 'app', notBefore = null, modules = [], plan = null, prompt = null,
  title: givenTitle = null, summary: givenSummary = null, level = null, request = null, tool: givenTool = null, model: givenModel = null, effort: givenEffort = null, area: givenArea = null, due = null,
  fixOf = null, fixHead = null, ownerApproved = null, after: givenAfter = null, branchName: givenBranchName = null, matter: givenMatter = null,
}, config = loadConfig()) {
  // The branch's own short name (--branch-name), in a project with no trace: checked, and it names the branch instead of the title.
  const branchName = parseBranchName(givenBranchName);
  // The tool chosen for the run's crew steps (--tool); none: each member's own (src/tools.mjs).
  const tool = parseTool(givenTool);
  // The model and effort chosen for them (--model, --effort); none: each member's own (src/effort.mjs, taskLevels).
  const model = taskModel(givenModel);
  const effort = taskEffort(givenEffort);
  // What the run is for (--area; src/consumption.mjs): given, else its mission's own (a wrong one in the settings is left out).
  const area = parseArea(givenArea) ?? (kind === 'mission' && AREAS.includes(config.missions?.[missionId]?.area) ? config.missions[missionId].area : null);
  // The runs whose work it waits for before it starts (--after; src/after.mjs).
  const after = parseAfter(givenAfter);
  let title, steps, finalReview, project;
  if (kind === 'mission') {
    const mission = config.missions?.[missionId];
    if (!mission) throw new Error(t('Unknown mission: {id}', { id: missionId }));
    // With no level given (the schedule, the app, the mission command without --level), the run gets the mission's own.
    if (level == null || level === '') level = missionLevel(mission);
    project = mission.project;
    title = mission.name;
    const agents = projectCrew(config, project);
    for (const s of [...mission.steps, ...(mission.review ? [mission.review] : [])]) {
      const id = memberId(s.agent, project);
      if (!agents[id] || id === LEAD) throw new Error(t('{agent} is not in the crew of {project}.', { agent: s.agent, project }));
    }
    // A mission's step may name its own tool, model and effort ("tool", "model", "effort" in the step); --tool, --model
    // and --effort cover the steps without one.
    steps = mission.steps.map(s => ({ agent: memberId(s.agent, project), part: s.part, status: 'pending', ...(parseTool(s.tool) ? { toolAsked: parseTool(s.tool) } : {}), ...askedLevels(s) }));
    finalReview = mission.review ? { agent: mission.review.agent, part: mission.review.part, status: 'pending' } : null;
  } else if (kind === 'ask') {
    // A request for a project's team lead: it plans the tasks, the crew does them, the lead and then the manager review.
    if (!config.projects?.[projectId]) throw new Error(t('Unknown project: {id}', { id: projectId }));
    const lead = projectCrew(config, projectId)[LEAD];
    if (!lead) throw new Error(t('{project} has no team lead: add "lead" to its settings, or queue a task or a mission.', { project: projectId }));
    if (!instruction?.trim()) throw new Error(t('Write what the agent should do.'));
    project = projectId;
    steps = [leadPlanStep(instruction)];
    finalReview = { agent: 'manager', part: 'Review the work done for this request and write the pull request text.', status: 'pending' };
  } else {
    if (!config.projects?.[projectId]) throw new Error(t('Unknown project: {id}', { id: projectId }));
    const agents = projectCrew(config, projectId);
    // An agent's key ("<member>@<project>", src/agents.mjs) names the member of that project.
    agent = memberId(agent, projectId);
    if (agent === LEAD) throw new Error(t('The team lead takes requests, not tasks: use "ask".'));
    if (!agents[agent]) throw new Error(t('{agent} is not in the crew of {project}.', { agent, project: projectId }));
    // A task sent from the app's prompt builder carries its prompt: the instruction may then be left out.
    if (!instruction?.trim() && prompt?.trim()) instruction = BUILDER_TASK;
    if (!instruction?.trim()) throw new Error(t('Write what the agent should do.'));
    project = projectId;
    steps = [{ agent, part: instruction.trim(), status: 'pending' }];
    finalReview = review ? { agent: 'manager', part: 'Review the work of this task and write the pull request text.', status: 'pending' } : null;
  }
  if (!config.projects?.[project]) throw new Error(t('Unknown project: {id}', { id: project }));
  // In a project with a team lead, the lead reviews the crew's work first in every run, and keeps the memory.
  if (kind !== 'ask' && projectCrew(config, project)[LEAD]) steps.push(leadReviewStep());
  // The title says what will be done, short; the summary, what it is and why. "auto" ones are replaced by the quick model's.
  const mission = kind === 'mission' ? config.missions[missionId] : null;
  const given = { title: clip(givenTitle, TITLE_MAX + 20), summary: clip(givenSummary, 400) };
  const briefBy = {
    title: given.title ? 'given' : mission ? 'mission' : 'auto',
    summary: given.summary ? 'given' : mission?.description ? 'mission' : 'auto',
  };
  const work = instruction === BUILDER_TASK && prompt?.trim() ? prompt : instruction;
  title = given.title || title || shortTitle(work) || t('Untitled');
  const summary = given.summary || (mission ? clip(mission.description, 400) : '') || shortSummary(work);
  if (plan != null && plan !== '') {
    const { n } = parseItemRef(plan);
    checkUnclaimed(planItems().find(item => item.id === n));
  }
  const base = `${stamp()}-${slug(missionId ?? agent ?? LEAD)}`;
  let id = base;
  for (let n = 2; existsSync(runFile(id)); n++) id = `${base}-${n}`;
  const run = saveRun({
    id, kind, mission: missionId ?? null, project, title, summary, briefBy, instruction: instruction ?? null, origin,
    status: 'queued', created: now(), notBefore, branch: runBranch(config.projects[project], id, title, branchName), steps, review: finalReview,
    modules: (Array.isArray(modules) ? modules : String(modules ?? '').split(',')).map(m => String(m).trim()).filter(Boolean),
    ...(tool ? { tool } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(area ? { area } : {}),
    ...(after.length ? { after } : {}),
    // The planning board's item this run was queued for ("682", "#682" or "AP-682"): the item follows the run (src/planning.mjs).
    ...(plan != null && plan !== '' ? { plan: parseItemRef(plan).n } : {}),
    // The matter of its board item: the item it opens gets it, or the one linked when it has none (src/planning.mjs).
    ...(matterName(givenMatter) ? { matter: matterName(givenMatter) } : {}),
    // The prompt written in the app's prompt builder: the steps get it instead of the one put together from the document.
    ...(prompt?.trim() ? { builderPrompt: prompt.trim() } : {}),
    // The approval level the manager gave it, or its mission's (1, 2 or 3; src/decisions.mjs shows it on the owner's card).
    level: parseLevel(level),
    // The request of the project's agent in charge that the manager (or the owner) authorized (src/charge.mjs).
    ...(request != null ? { ownerRequest: Number(request) } : {}),
    // A mission missed while Chiefmate was off or on standby: when it was due (src/schedule.mjs). The app marks it late.
    ...(due ? { due } : {}),
    // The fix of another run's conflict (src/merge.mjs, queueFix), and the owner's Approve of that run's work, when given.
    ...(fixOf ? { fixOf, ...(fixHead ? { fixHead } : {}) } : {}),
    ...(ownerApproved ? { ownerApproved } : {}),
  });
  describeLater(run.id, run);
  return run;
}

// ---------- Titles and summaries from the quick model ----------

const describing = new Map(); // run id: the call going on
const describeTried = new Set(); // asked once per start of Chiefmate: a failure is not retried in a loop
const described = new Map(); // run id: the fields applied (title, summary, level), for a copy of the run read before they were

/** A legacy run with a saved summary has no provenance flags. Keep its text. */
export const needsBrief = run => (run.briefBy
  ? run.briefBy.title === 'auto' || run.briefBy.summary === 'auto'
  : !run.summary);

/**
 * Generates, in the background, the title and summary a run is missing (new runs, and old ones when the app lists
 * them). Returns the call going on, or null.
 */
export function describeLater(id, known = null) {
  if (describing.has(id)) return describing.get(id);
  if (describeTried.has(id)) return null;
  const run = known ?? activeRun(id) ?? readRun(id);
  if (!run || !needsBrief(run)) return null;
  describeTried.add(id);
  const config = loadConfig();
  const job = generateBrief({ what: workOf(run, config), project: config.projects?.[run.project]?.name ?? run.project, config, run })
    .then(brief => brief && applyBrief(id, brief))
    .catch(error => console.error('Title and summary:', error.message))
    .finally(() => describing.delete(id));
  describing.set(id, job);
  return job;
}

function applyBrief(id, brief) {
  const run = activeRun(id) ?? readRun(id);
  if (!run || !needsBrief(run)) return;
  const by = { title: run.briefBy?.title ?? (run.kind === 'mission' ? 'mission' : 'auto'), summary: run.briefBy?.summary ?? 'auto' };
  const fields = { briefBy: { ...by } };
  if (by.title === 'auto') Object.assign(fields, { title: brief.title, briefBy: { ...fields.briefBy, title: 'model' } });
  if (by.summary === 'auto') Object.assign(fields, { summary: brief.summary, briefBy: { ...fields.briefBy, summary: 'model' } });
  Object.assign(run, fields);
  described.set(id, { ...described.get(id), ...fields });
  saveRun(run);
  const l = live.get(id);
  if (l) Object.assign(l, { title: run.title, summary: run.summary });
}

/** The manager's approval level for a run (1, 2, 3, or null to clear it), kept also for a copy already in memory. */
export const setRunLevel = (id, value) => setRunFields(id, { level: parseLevel(value) });

/** Fields set on a run from outside its work (its level, the owner's Approve it carries), kept also for a copy in memory. */
export function setRunFields(id, fields) {
  const run = activeRun(String(id ?? '')) ?? readRun(String(id ?? ''));
  if (!run) throw new Error(t('Run not found.'));
  Object.assign(run, fields);
  described.set(run.id, { ...described.get(run.id), ...fields });
  saveRun(run);
  return run;
}

/** A member of the project's crew who may take a step: not the manager, and the team lead only for its own steps. */
function stepAgent(run, step, agent, config) {
  const id = memberId(agent, run.project);
  const crew = projectCrew(config, run.project);
  if (!crew[id] || id === 'manager') throw new Error(t('{agent} is not in the crew of {project}.', { agent: id, project: run.project }));
  if ((id === LEAD) !== (step.agent === LEAD)) throw new Error(t("The team lead's steps stay the team lead's: choose another member of the crew."));
  return id;
}

/**
 * Changes a run before it starts (queued, or waiting for the account's limit): { append (more instructions, added to
 * every step's part), title, summary, agent (of its crew steps still to do, not the team lead's), tool (claude, codex
 * or grok; "" for each member's own), model and effort (of its crew steps; "" for each member's own), level, after (the
 * runs whose work it waits for, "none" for none: src/after.mjs) }.
 * Returns the run.
 */
export function editRun(id, { append, title, summary, agent, tool, model, effort, area, level, after } = {}, { by = 'manager', config = loadConfig() } = {}) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(t('Run not found.'));
  if (live.has(run.id) || !['queued', 'waiting'].includes(run.status)) throw new Error(t('Only a run still in the queue can be changed (this one is {status}). To redo a step of a run that ended, use retry.', { status: run.status }));
  const changes = [];
  if (append != null && String(append).trim()) {
    (run.additions ??= []).push({ at: now(), by, text: String(append) });
    changes.push('instruction');
  }
  const brief = { ...(run.briefBy ?? {}) };
  if (title != null && String(title).trim()) {
    run.title = clip(String(title).trim(), 80);
    brief.title = 'given';
    changes.push('title');
  }
  if (summary != null && String(summary).trim()) {
    run.summary = clip(String(summary).trim(), 400);
    brief.summary = 'given';
    changes.push('summary');
  }
  if (agent != null) {
    const todo = run.steps.filter(s => s.status === 'pending' && s.agent !== LEAD);
    if (!todo.length) throw new Error(t('This run has no crew step to change the agent of: its team lead plans the tasks.'));
    // Steps of different members are never all given to one: one of them changes with retry --step.
    const members = [...new Set(todo.map(s => s.agent))];
    if (members.length > 1) throw new Error(t('Its steps are for different members ({agents}): change one with retry <run> --step <n> --agent <member>.', { agents: members.join(', ') }));
    for (const s of todo) {
      const was = s.agent;
      s.agent = stepAgent(run, s, agent, config);
      if (s.agent !== was) takeOver(s);
    }
    changes.push('agent');
  }
  if (tool != null) {
    const chosen = parseTool(tool);
    if (chosen) run.tool = chosen;
    else delete run.tool;
    for (const s of run.steps) {
      delete s.toolAsked; // the run's choice covers every step now
      if (s.paused && chosen && s.tool !== chosen) takeOver(s);
    }
    changes.push('tool');
  }
  // The model and effort of its crew steps ("" for each member's own): the run's choice covers every step now.
  for (const [field, value, parse] of [['model', model, taskModel], ['effort', effort, taskEffort]]) {
    if (value == null) continue;
    const chosen = parse(value);
    if (chosen) run[field] = chosen;
    else delete run[field];
    for (const s of run.steps) delete s[`${field}Asked`];
    changes.push(field);
  }
  // What the run is for ("": none), for the consumption ledger (src/consumption.mjs).
  if (area != null) {
    const chosen = parseArea(area);
    if (chosen) run.area = chosen;
    else delete run.area;
    changes.push('area');
  }
  if (level != null) {
    run.level = parseLevel(level);
    changes.push('level');
  }
  if (after != null) {
    if (run.prepared) throw new Error(t('This run already started: it waits for no other run.'));
    Object.assign(run, { after: parseAfter(after, run.id), afterBy: by });
    changes.push('after');
  }
  if (!changes.length) throw new Error(t('Nothing to change: give --instruction-append, --title, --summary, --agent, --tool, --model, --effort, --area, --level or --after.'));
  run.briefBy = brief;
  (run.edits ??= []).push({ at: now(), by, changes });
  // A title or summary still being generated keeps what was given here.
  described.set(run.id, { ...described.get(run.id), title: run.title, summary: run.summary, briefBy: run.briefBy, level: run.level });
  saveRun(run);
  return run;
}

/**
 * A step waiting to go on (paused, or held by the account's limit) given to another member or tool: the session it
 * paused in is not theirs, so it goes on in a new one, told what the step did (src/resume.mjs).
 */
function takeOver(step) {
  if (!step.paused && !step.session) return;
  delete step.paused;
  delete step.session;
  if (step.attempt) step.attempt.retry = true;
}

/**
 * Redoes one step of a run that stopped (failed, canceled or paused), or of one still waiting: step (from 1; by default
 * the first one not done), with another agent or tool if given. The step and the ones after it that did not finish
 * run again, and so do the reviews after it (the team lead's and the final one), even when done: the work they judged
 * changes. The other steps done stay done. Returns the run, queued again.
 */
export function retryRun(id, { step, agent, tool, model, effort } = {}, { by = 'manager', config = loadConfig() } = {}) {
  const run = readRun(String(id ?? ''));
  if (!run) throw new Error(t('Run not found.'));
  if (live.has(run.id)) throw new Error(t('This run is going on: guide its agent instead, or cancel it first.'));
  if (!['failed', 'canceled', 'paused', 'queued', 'waiting'].includes(run.status)) {
    throw new Error(t('Only a run that failed, was canceled or paused (or still waits) can redo a step (this one is {status}): queue a new task instead.', { status: run.status }));
  }
  const steps = run.steps;
  const left = steps.findIndex(s => s.status !== 'done');
  const asked = step != null && step !== '';
  // Every step done: the run stopped at its review, checks or delivery, which resume does again.
  if (!asked && left < 0) throw new Error(t('Every step of this run is done: resume it to redo what stopped after them, or choose a step with --step.'));
  const n = asked ? Number(step) : left + 1;
  const target = steps[n - 1];
  if (!Number.isInteger(n) || !target) throw new Error(t('Step {n} does not exist: this run has {count} {count:step|steps}.', { n: step ?? '-', count: steps.length }));
  if (agent != null && String(agent).trim()) target.agent = stepAgent(run, target, agent, config);
  if (tool != null) {
    const chosen = parseTool(tool);
    if (chosen) target.toolAsked = chosen;
    else delete target.toolAsked;
  }
  // The model and effort of that step ("" for the run's choice, or the member's own).
  for (const [field, value, parse] of [['model', model, taskModel], ['effort', effort, taskEffort]]) {
    if (value == null) continue;
    const chosen = parse(value);
    if (chosen) target[`${field}Asked`] = chosen;
    else delete target[`${field}Asked`];
  }
  const reviewsAfter = steps.slice(n).filter(s => s.agent === LEAD && s.role === 'review');
  for (const s of new Set([target, ...steps.slice(n).filter(s => s.status !== 'done'), ...reviewsAfter, ...(run.review ? [run.review] : [])])) {
    s.costActivity ??= legacyStepCosts(s);
    // Redone in a new session told what its earlier attempt did (src/resume.mjs); a review done judges the work afresh.
    if (s.attempt && (s === target || s.status !== 'done')) s.attempt.retry = true;
    else s.attempt = null;
    delete s.session;
    s.status = 'pending';
    delete s.paused;
    delete s.recorded; // redone: a new attempt for its agent's record
    // A final review the team lead's had replaced (delegated review, src/leads.mjs) is decided again.
    delete s.delegated;
  }
  (run.retries ??= []).push({ at: now(), by, step: n, agent: target.agent, ...(target.toolAsked ? { tool: target.toolAsked } : {}), ...(target.modelAsked ? { model: target.modelAsked } : {}), ...(target.effortAsked ? { effort: target.effortAsked } : {}) });
  Object.assign(forgetEnd(asNew(run)), { status: 'queued', notBefore: null, note: t('Step {n} runs again ({agent}).', { n, agent: target.agent }), ended: null });
  saveRun(run);
  return run;
}

/** Cancels a run going on: its agent stops now, and the run ends as canceled. Returns false when it is not going on. */
export function cancelLive(id, reason) {
  const l = live.get(id);
  if (!l) return false;
  l.cancelRequest = reason;
  l.process?.cancel(reason);
  l.wake?.(); // a step waiting in a live conversation stops waiting
  return true;
}

/**
 * Asks a run going on to pause for an update of Chiefmate: its agent is interrupted at a safe point (once the actions
 * under way finish) and the step is kept to resume the same Claude Code session after the update; the run goes back
 * to the front of the queue. A run preparing its working copy stops at once (a download, say) and prepares it again
 * when it resumes; one running its checks or opening its pull request pauses only at its next step, or ends first.
 * Returns false when it is not going on, or was already asked.
 */
export function pauseLive(id, why = 'update', { holdWhile = null } = {}) {
  const l = live.get(id);
  if (!l || l.cancelRequest || l.pauseRequest) return false;
  l.pauseRequest = why;
  // "owner": paused for the owner's "Work now" session (src/worknow.mjs), held while holdWhile() says so; "park": parked
  // while it waits for the owner (src/needs.mjs), held while the request is open.
  l.holdWhile = holdWhile;
  l.process?.interrupt?.();
  l.wake?.(); // a step waiting in a live conversation (src/talk.mjs) stops waiting: its session is kept
  l.preparing?.abort();
  const text = why === 'owner' ? t('Pausing at a safe point: you are working on this project now')
    : why === 'park' ? t("Parking at a safe point while it waits for you: its project's turn goes to the next run in the queue")
    : why === 'standby' ? t('Pausing at a safe point: Chiefmate is going on standby')
    : why === 'focus' ? t('Pausing at a safe point: you paused this project, or put another in focus')
    : why === 'stop' ? t('Pausing at a safe point: Chiefmate is shutting down')
    : why === 'reboot' ? t('Pausing at a safe point: the computer is restarting')
      : t('Pausing at a safe point for an update of Chiefmate');
  logAction(l, { type: 'action', text });
  return true;
}

/**
 * Asks every run going on to pause (see pauseLive). why: "update" (the default), "standby", "stop" or "reboot" (the power modes,
 * src/power.mjs); "focus" pauses one run alone (src/steer.mjs). Returns the ids it asked.
 */
export const pauseAll = (why = 'update') => [...live.keys()].filter(id => pauseLive(id, why));

/** The bubble's line of a step that paused (src/speech.mjs), in the first person. */
export function pausedLine(why) {
  if (why === 'owner') return t("I paused at a safe point while you work on this project; I'll go on when your session ends.");
  if (why === 'park') return t("I'm parked while I wait for you, so the next run of this project can go; I'll go on first once you answer.");
  if (why === 'quarantine') return t("I paused: a file I wrote was probably quarantined by the antivirus. I'll go on once it can be read again.");
  if (why === 'standby') return t("I paused at a safe point: Chiefmate is on standby. I'll go on when it's back.");
  if (why === 'focus') return t('I paused at a safe point: this project is out of your focus for now.');
  if (why === 'stop') return t("I paused at a safe point: Chiefmate is shutting down. I'll go on at the next start.");
  if (why === 'reboot') return t("I paused at a safe point: the computer is restarting. I'll go on once Chiefmate is back.");
  return t("I paused at a safe point for an update of Chiefmate; I'll go on right after it.");
}

/** The bubble's line of a step that ended, or that waits for the plan's limit: { text, state }. */
export function endLine(step, waitUntil = null) {
  if (waitUntil) return { state: 'waiting', text: t("Stopped: the plan's usage limit was reached. I'll go on after {time}.", { time: formatDateTime(waitUntil) }) };
  if (step.status === 'done') {
    const change = String(step.outcome?.change ?? '').trim();
    return { state: 'done', text: change ? t('My part is done: {change}', { change }) : t('My part is done.') };
  }
  return { state: 'stuck', text: t('Stopped: {error}', { error: step.error || t('the step failed') }) };
}

/** The note of a run paused for an update or a power mode, until it resumes. */
function pausedNote(why) {
  if (why === 'owner') return t('Paused at a safe point while you work on this project. It resumes by itself when your session ends.');
  if (why === 'park') return t("Parked while it waits for you: its project's turn went to the next run in the queue. It resumes first once you answer.");
  if (why === 'quarantine') return t('Paused: a file of its working copy was probably quarantined by the antivirus. It resumes by itself once the file can be read again.');
  if (why === 'standby') return t('Paused at a safe point for standby. It resumes by itself when Chiefmate is turned back on.');
  if (why === 'focus') return t('Paused at a safe point by your focus. It resumes by itself when its project is free again.');
  if (why === 'stop') return t('Paused at a safe point because Chiefmate was shut down. It resumes by itself at the next start.');
  if (why === 'reboot') return t('Paused at a safe point because the computer is restarting. It resumes by itself, first in the queue, once Chiefmate is back.');
  if (why === 'account') return accountNote();
  return t('Paused for an update of Chiefmate. It resumes by itself as soon as the update is over.');
}

/** A run waiting for its Claude account's sign-in (src/identity.mjs), in the owner's words. */
const accountNote = () => t("Waits for its Claude account: its folder shows another account, the same as another one's, or no one signed in. It goes on by itself once the manager confirms it or signs it in again.");

/**
 * Whether a run keeps its project's working copy while it is not going on: paused (or back in the queue) in the middle
 * of its work, or with its uncommitted work put aside (run.shelf). No other run of the project prepares the copy then.
 * A run parked while it waits for the owner (src/needs.mjs) leaves the copy to the project's next run once its work is
 * committed on its branch (run.parked.committed); it resumes after any run that keeps the copy. One stopped in the
 * middle of a Git operation (run.halfway) keeps the copy as it is, the operation and its conflicts with it.
 */
export const holdsCopy = run => !!run?.prepared && ['queued', 'waiting', 'paused'].includes(run.status) && !!(run.shelf || run.halfway || (run.resumeFirst && !run.parked?.committed));

/** The Git operation a stopped step left in the copy, in the logbook's words ({ operation, files }, see gitHalfway). */
export const halfwayLine = half => t('A Git {operation} is under way in the working copy ({count} {count:file|files} in conflict): nothing was committed and the copy stays as it is until the run resumes.', {
  operation: half.operation ?? t('operation'), count: half.files.length,
});

/**
 * What a step starting (or resuming) on a copy in the middle of a Git operation is told, the conflicts as they are now.
 * lead: a team lead, which may not change files, sends the run back to the crew to finish it.
 */
export function halfwayNote(half, { lead = false } = {}) {
  if (!half) return '';
  const op = half.operation ? `a git ${half.operation}` : 'a git operation';
  const files = half.files.length
    ? `Files still in conflict now: ${half.files.slice(0, 30).join(', ')}${half.files.length > 30 ? ` and ${half.files.length - 30} more` : ''}.`
    : 'No file is in conflict now, but the operation is not concluded.';
  const finish = half.operation === 'merge' ? 'git commit' : half.operation ? `git ${half.operation} --continue` : 'git commit';
  const abort = half.operation ? ` or abort it (git ${half.operation} --abort)` : '';
  const opening = `The working copy is in the middle of ${op}, left unfinished when work on this run last stopped: Chiefmate neither committed nor aborted it. ${files}`;
  if (lead) return `${opening} You may not change files, so do not finish or abort it yourself: the crew must finish it (resolve each conflict, git add the files, then ${finish}). Send the run back to the crew with that fix; until it is done, the run cannot be delivered.`;
  return `${opening} Before anything else, finish it (resolve each conflict, git add the files, then ${finish})${abort}. Never commit a file that still has conflict markers.`;
}

/**
 * The end of a team lead's step: what it changed in the copy is dropped (discard, see discardSince), unless the step
 * started in the middle of a Git operation the crew left (startedHalfway): the copy then stays as the crew left it, the
 * operation kept on the run (keep, see keepHalfway). Whether files were dropped.
 */
export async function endLeadStep({ run, dir, before, startedHalfway, log = () => {}, discard = discardSince, keep = keepHalfway }) {
  if (startedHalfway) {
    log(t('The team lead reviewed a working copy in the middle of a Git {operation}: the copy stays as the crew left it, for the crew to finish.', { operation: startedHalfway.operation ?? t('operation') }));
    await keep(run, dir, null);
    return false;
  }
  const dropped = await discard(dir, before);
  if (dropped) log(t('The team lead changed files, which it may not do: the changes were dropped'));
  return dropped;
}

/**
 * Why a run whose steps are over cannot be delivered: its copy still in the middle of a Git operation (half, see
 * gitHalfway), which the branch would go out without, while the checks read the files as they are. '' when it can.
 */
export function halfwayDelivery(half) {
  if (!half) return '';
  const operation = half.operation ?? t('operation');
  return half.files.length
    ? t('Not delivered: the working copy is still in the middle of a Git {operation}, with {count} {count:file|files} in conflict ({files}). The branch would go out without it. Retry the last step so it finishes the operation.', {
      operation, count: half.files.length, files: clip(half.files.join(', '), 300),
    })
    : t('Not delivered: the working copy is still in the middle of a Git {operation} that was not concluded (no file in conflict). The branch would go out without it. Retry the last step so it finishes the operation.', { operation });
}

/**
 * Notes on the run (run.halfway) a Git operation left halfway in the copy as work stops (see gitHalfway), on the paused
 * step too, or forgets one that is over. Whether there is one.
 */
export async function keepHalfway(run, dir, pausedStep = null, log = () => {}) {
  const half = await gitHalfway(dir).catch(() => null);
  if (!half) {
    delete run.halfway;
    return false;
  }
  run.halfway = { ...half, at: now() };
  if (pausedStep?.paused) pausedStep.paused.halfway = true;
  log(halfwayLine(half));
  return true;
}

/** What a resumed step is told of the programs it had left running in the background, stopped at the pause. */
export function stoppedProgramsNote(list) {
  if (!list?.length) return '';
  const names = list.slice(0, 5).map(p => p.command || p.name).join('; ');
  return `During the pause Chiefmate stopped the programs this step had left running in the background (${names}${list.length > 5 ? `; and ${list.length - 5} more` : ''}), so they would not keep running on the owner's computer meanwhile. Start them again if you still need them.`;
}

/** The other run of the same project that keeps the working copy (see holdsCopy), or null. A parallel front keeps only its own. */
export const copyHolder = (run, runs = listRuns()) => runs.find(r => r.id !== run.id && r.project === run.project && holdsCopy(r) && !inFront(r)) ?? null;

/** What the step is told when its branch was brought up to date as the run resumed or as the step starts (step.freshBase), or ''. */
export function branchNote(fresh, base) {
  if (!fresh) return '';
  // Brought up to date at the start of a step (bringBase), or left alone because it would conflict.
  if (fresh.files) {
    const list = fresh.files.slice(0, 10).join(', ');
    return `${base} moved on by ${fresh.behind} commit(s) that conflict with this run's branch (${list}${fresh.files.length > 10 ? `, and ${fresh.files.length - 10} more` : ''}), so Chiefmate left the branch as it was, without them. Unless your part says so, don't merge ${base} for that: know that those files may change there.`;
  }
  if (fresh.merged) {
    return `Before this step, ${base} had moved on by ${fresh.behind} commit(s) and merged with no conflict, so Chiefmate merged it into the run's branch: that merge commit and the files it brought are not this run's work. See them with git log ${fresh.from.slice(0, 7)}..${fresh.to.slice(0, 7)}.`;
  }
  if (fresh.step) return `Before this step, ${base} had moved on by ${fresh.behind} commit(s). The run's branch had no commits of its own, so Chiefmate moved it to the current ${base}.`;
  if (fresh.kept) {
    return `While this run was paused, ${base} moved on by ${fresh.behind} commit(s). Your uncommitted work did not apply on top of it, so the run's branch stays where it was, with your work back in place. Check what changed (git log HEAD..origin/${base}) before you go on.`;
  }
  return `While this run was paused, ${base} moved on by ${fresh.behind} commit(s). The run's branch had no commits of its own, so Chiefmate moved it to the current ${base} before resuming${fresh.restored ? ' and put your uncommitted work back on top of it' : ''}: the files now include the work merged meanwhile. Check what changed (git log ${fresh.from.slice(0, 7)}..HEAD) before you go on.`;
}

/**
 * The next turn of a step resumed after an update of Chiefmate (or another pause), with the owner's messages sent
 * meanwhile. about: what the pause itself left to say (the owner's answer to a parked request, the file restored).
 * notes: the lines on what the step holds now (the owner's answers it had not heard, its work in the working copy).
 * why "limit": the account's usage ran out in the middle of a call; "cut": the step stopped with no pause at all.
 */
export function updatedTurn(messages, config = loadConfig(), why = 'update', gitRecovery = '', about = '', notes = [], { halfway = false, live = false } = {}) {
  const owner = config.owner || 'The owner';
  // Stopped in the middle of a Git operation: nothing was committed, and the copy was kept as it was (halfwayNote).
  const kept = 'Your work was in the middle of a git operation, so Chiefmate committed nothing and kept the working copy as you left it.';
  const lines = [
    why === 'park' ? `Chiefmate parked your run while it waited for ${owner}, so another run of this project could use its turn. ${halfway ? kept : 'Your uncommitted work was committed on your branch before that.'} This session now resumes. ${about}`.trim()
      : why === 'quarantine' ? `A file you wrote vanished or could not be read right after you wrote it, most likely quarantined by the antivirus${about ? ` (${about})` : ''}. Your work was paused until it could be read again, and this session now resumes. Check that the file is intact (write it again if it is not) before you go on.`
      : why === 'update' ? 'Chiefmate was updated while you were working: your work was paused at a safe point so the new version could be installed, and this session now resumes.'
      : why === 'owner' ? `${owner} paused your work at a safe point to work on this project themselves, and this session now resumes. They may have changed the project meanwhile: check what changed on the main branch before you go on.`
      : why === 'focus' ? 'Your project was paused by its owner (or another project was put in focus) while you were working: your work was paused at a safe point, and this session now resumes.'
      : why === 'reboot' ? 'The computer was restarted while you were working: your work was paused at a safe point first, and this session now resumes. Programs started from this step (a development server, a watcher) did not survive the restart: start them again if you need them.'
      : why === 'limit' ? `The usage limit of the Claude account ran out in the middle of your work, cutting the call that was going on. Chiefmate waited until the account could be used again, and this session now resumes. ${halfway ? kept : 'Whatever you had left uncommitted then, Chiefmate committed on your branch (see your work below), so another run of this project could use the working copy meanwhile.'}`
      : why === 'cut' ? `${about ? `Your previous attempt at this step stopped before it finished: ${about.replace(/[.\s]+$/, '')}. The run was resumed, and this session now goes on with it.` : 'Your work stopped in the middle, with no pause at a safe point (a crash, a power cut, or Chiefmate ended), and this session now resumes.'} Programs started from this step (a development server, a watcher) did not survive: start them again if you need them.`
      : `Chiefmate was ${why === 'standby' ? 'put on standby' : 'shut down'} by its owner while you were working: your work was paused at a safe point, and this session now resumes.`,
    gitRecovery || (why === 'park' || why === 'limit'
      ? 'Meanwhile another run of this project may have used the working copy: your branch and its commits are as you left them. Check with git status and git log before you go on.'
      : why === 'cut'
        ? 'A command or an edit going on then was cut in the middle: check the files and the commands you ran last (git status, git log) before you go on.'
        : 'Continue from where you left off. The branch, the files and this session are as you left them. A command that was still running when you were paused may have been cut off: check its result before you go on.'),
    ...notes,
    "When you finish, your last message is still the step's full report.",
  ];
  return messages.length ? `${lines.join('\n')}\n\n${ownerTurn(messages, config, { live })}` : live ? `${lines.join('\n')}\n\n${stillTalking(config)}` : lines.join('\n');
}

/** A step resumed in the middle of a live conversation with no new message (src/talk.mjs): it says it is back and waits. */
export const stillTalking = (config = loadConfig()) => `${config.owner || 'The owner'} still has a live conversation open with you, from the Chiefmate app. Don't go back to your part yet: say in one short line, in ${languageName(config.language || 'en')}, that you are back, then end your turn and wait for their next message. Chiefmate tells you when the conversation ends.`;

/**
 * The next turn of a step whose agent just ended one in a process kept alive (runClaude's nextTurn): the owner's (and
 * the manager's) messages not delivered yet, marked delivered. null when there are none, or when the step stops
 * (canceled, paused, the turn failed or hit the plan's limit): the process then ends, and the step's loop handles them
 * as before. ended: { error, limit } of the turn that ended. save: a stand-in for tests.
 */
export function liveTurn(run, step, l, ended = {}, { config = loadConfig(), save = saveRun } = {}) {
  if (l.cancelRequest || l.pauseRequest || ended.error || ended.limit) return null;
  // The warning before the forced compaction, the "/compact" and the turn after it (src/compaction.mjs).
  const closing = closingTurn(l, ended, { pending: pendingTalk(run, step).length > 0, log: text => logAction(l, { type: 'action', text }) });
  if (closing) return closing;
  const messages = pendingTalk(run, step);
  if (!messages.length) {
    // A live conversation (src/talk.mjs): after its answer the agent waits for the owner's next message; once the
    // conversation ended, it goes back to its part, told so.
    if (!l.talkTurn) return null;
    if (talkOn(run, step)) return waitForOwner(run, step, l, { config, save });
    l.talkTurn = false;
    const why = l.talkEnded ?? 'owner';
    l.talkEnded = null;
    logAction(l, { type: 'action', text: t('The live conversation ended: the agent goes back to its part, in the same session') });
    addSpeech(run, { step, agent: l.agent, by: 'auto', state: 'working', text: t('Back to my part, taking our conversation into account.') });
    const interrupted = takeInterrupt(run, step);
    save(run);
    return backTurn(why, config, interrupted);
  }
  for (const m of messages) Object.assign(m, { status: 'delivered', delivered: now(), via: 'live' });
  l.reply = messages.at(-1).id;
  l.talkTurn = talkOn(run, step);
  l.halting = false;
  const interrupted = takeInterrupt(run, step);
  logAction(l, { type: 'action', text: l.talkTurn ? t('Your message was delivered: the agent answers, then waits for your next message') : t('Your message was delivered: the agent goes on with its browser and its background commands still running') });
  save(run);
  return ownerTurn(messages, config, { kept: true, live: l.talkTurn, interrupted });
}

/**
 * In a live conversation, the agent's answer given: the step waits for the owner (l.waiting, which stops its clock and
 * shows as "waiting for your message") until a message comes, the conversation ends or the step stops (l.wake, called
 * by talkTo, endTalk, pauseLive and cancelLive). Gives the next turn, or null (the step stops).
 */
function waitForOwner(run, step, l, options) {
  if (!l.waiting) {
    l.waitingSince = now();
    // stopped by the owner's Interrupt (src/talk.mjs, interruptTalk), not by its own answer
    const halted = !!l.halting;
    logAction(l, { type: 'action', text: halted ? t('You interrupted the agent: it waits for your next message, in the same session') : t('The agent answered and waits for your next message') });
    addSpeech(run, { step, agent: l.agent, by: 'auto', state: 'waiting', text: halted ? t('You interrupted me; waiting for your next message.') : t('I answered; waiting for your next message.') });
  }
  l.halting = false;
  l.waiting = true;
  return new Promise(resolve => {
    l.wake = () => {
      l.wake = null;
      const next = liveTurn(run, step, l, {}, options);
      // still waiting (nothing for it yet): the same wait goes on, said once
      if (typeof next?.then !== 'function') Object.assign(l, { waiting: false, waitingSince: null });
      resolve(next);
    };
  });
}

/** The step's log line for a file the antivirus probably took. */
const quarantineLine = lost => t('Probable antivirus quarantine: {path} {state} right after it was written. The project waits for it.', {
  path: lost.file, state: lost.state === 'missing' ? t('vanished') : t('became unreadable'),
});
/** The step's log line for a file gone or unreadable that Microsoft Defender has no record of: no hold. */
const clearedLine = file => t('Not an antivirus quarantine: Microsoft Defender has no record of {path}', { path: file });

/**
 * What a resumed step hears of its pause: the owner's answer to the request it was parked on, the file restored, or why
 * the attempt it goes on with stopped (failed or canceled, then resumed).
 */
export function pauseAbout(run, paused) {
  if (paused?.why === 'quarantine') return paused.file ? `the file was ${paused.file}` : '';
  if (paused?.why === 'cut') return paused.stopped ? stoppedText(paused.stopped) : '';
  if (paused?.why !== 'park') return '';
  const request = run.requests?.find(r => r.id === paused.request);
  if (!request) return '';
  const what = `"${clip(request.what, 200)}"`;
  if (request.status === 'open') return `The owner has not answered your request ${what} yet: the run was resumed without it. Go on with what you can and say in your report what is left for the owner.`;
  if (request.resolved) return `The manager settled your request ${what} itself, without the owner: ${request.resolved.what}. Take it into account and go on.`;
  if (request.ownerSaid) return `The owner answered your request ${what} in their conversation with the manager, who passed it on: "${request.ownerSaid}". Take it into account and go on.`;
  if (request.answer || request.note) return `The owner answered your request ${what}: ${[request.answer, request.note].filter(Boolean).join(' — ')}. Take it into account and go on.`;
  if (request.by === 'check') return `The check of your request ${what} succeeded. Go on.`;
  return `The owner says they did what you asked: ${what}. Go on.`;
}

const usageLimits = { five_hour: 'pause_at_5h_window', seven_day: 'pause_at_plan_week' };

/** The usage window at or over its limit with a reset ahead (the 5-hour one first), or undefined. */
export function blockingWindow(limits, usage, at = Date.now()) {
  return Object.keys(usageLimits).find(window => {
    const ceiling = limits[usageLimits[window]];
    const w = usage[window];
    return w && ceiling && w.used >= ceiling && w.resets && new Date(w.resets).getTime() > at;
  });
}

function limitNote(window, percent, lang) {
  const name = window === 'five_hour' ? t('the 5-hour window', {}, lang) : t("the plan's week", {}, lang);
  return t('{window} of your account is at {percent}', { window: name, percent }, lang);
}

/**
 * Why a step waits for a limit (limitNote); a new step held by the 5-hour window's start share (held, below the pause)
 * also says that share and the pause, so a wait at 72% makes sense.
 */
export function limitWaitNote(window, used, held, pause) {
  const note = limitNote(window, formatPercent(used));
  return window === 'five_hour' && held && pause && held < pause
    ? `${note}: ${t('no new step starts from {start}; the crew pauses at {pause}', { start: formatPercent(held), pause: formatPercent(pause) })}`
    : note;
}

/**
 * The pass past the limits a run was resumed with ("Resume past the limit" in the app, the manager's "resume
 * --ignore-limits"): { by: "owner" | "manager" | null (a run saved with the old flag, "ignoreLimits"), at, step (the
 * step it let run, from that step's start) }, else null. It lets the run start and the step it resumes run over the
 * limits, once: the next step and any later start check them again. A pass not used yet stays on the record, so a
 * restart keeps it; one used before a restart is over.
 */
export function limitPass(run) {
  if (run?.limitPass) return run.limitPass;
  return run?.ignoreLimits ? { by: null, at: null, step: null } : null;
}

/** The step a pass lets run begins: from now on the pass is in use, and it ends with the step (endPass). */
function usePass(run, index) {
  const pass = limitPass(run);
  if (!pass || pass.step) return;
  run.limitPass = { ...pass, step: index + 1 };
  delete run.ignoreLimits;
}

/** After the step a pass let run: the pass is over. One not used yet (the step never began) stays. */
function endPass(run) {
  if (!limitPass(run)?.step) return;
  delete run.limitPass;
  delete run.ignoreLimits;
  saveRun(run);
}

/**
 * The account a run's next step goes on, and the settings it was read from: its project's in the latest settings, so a
 * switch (account-use) or a move (account-login --move) made while the run goes on counts from the next step; the
 * settings the run started with when the file can't be read now. A step going on keeps the account and folder it
 * started with (step.account, step.configDir) until it ends. A project on the Codex account (src/accounts.mjs): its
 * crew and lead default to Codex. Claude reviews and mission steps explicitly set to Claude Code use the same Claude
 * account. In a project on a Claude account, a crew step on Codex (its task's tool or its member's, stepOnCodex) goes
 * on the Codex account too, so the limits of the plan it uses hold it. With no step given, the next one to run.
 */
export function stepAccount(run, config, load = loadConfig, step = undefined) {
  let latest = config;
  try {
    latest = load();
  } catch {
    // the settings the run started with
  }
  const account = projectAccount(latest, run.project);
  const next = step === undefined ? stepsOf(run).find(s => s.status === 'pending' || s.status === 'running') : step;
  if (next && next === run.review && next.agent === 'manager') {
    const tool = reviewTool(run, latest);
    if (tool === 'codex') return { account: codexAccount(latest) ?? { id: 'codex', missing: true }, config: latest };
  }
  if (account.codex) return { account: codexStep(next, run) ? account : managerClaudeAccount(latest), config: latest };
  const codex = codexStep(next, run) && next.agent !== LEAD && stepOnCodex(run, next, latest) ? codexAccount(latest) : null;
  return { account: codex ?? account, config: latest };
}

// The task's --tool never picks a reviewer. A paused review must resume on the tool that owns the thread.
function reviewTool(run, config) {
  const step = run.review;
  if ((step.paused || step.status === 'running' || goesOn(step)) && step.tool) return step.tool;
  return stepTool(config, { id: step.agent }, true, { project: config.projects?.[run.project] }).tool;
}

/**
 * A mission step can require Claude Code for local tools that need its signed-in environment. Keep that exception
 * specific to the step, never inferred from a member's default or from the text of a task. A paused thread keeps
 * the tool it actually used, including one started before the exception was honored.
 */
export function codexStep(step, run) {
  if (!step || step.agent === 'manager' || step === run?.review) return false;
  if (step.agent === LEAD) return true;
  if ((step.status === 'running' || step.paused) && step.tool) return step.tool !== 'claude';
  return run?.kind !== 'mission' || step.toolAsked !== 'claude';
}

/**
 * Whether a crew step goes on Codex: the tool it runs on, while it goes on or stays paused; else the one chosen for its
 * task (askedTool), else its member's own in the settings; never while Codex is off in the settings.
 */
export function stepOnCodex(run, step, config) {
  if (config?.tools?.codex?.enabled === false) return false;
  const tool = (step.status === 'running' || step.paused) && step.tool ? step.tool : askedTool(run, step) ?? config?.agents?.[step.agent]?.tool ?? null;
  return tool === 'codex';
}

/** The Claude account a step of a project goes on with Claude Code: its project's, the manager's for a project on the Codex account. */
const claudeAccount = (config, projectId) => {
  const own = projectAccount(config, projectId);
  return own.codex ? managerClaudeAccount(config) : own;
};

/**
 * Whether a step goes on with work it already began (paused, or cut off after it ran) rather than starting afresh: such
 * a step may run up to the pause; a new one only up to the start share (start_at_5h_window, src/spending.mjs).
 */
export const goesOn = step => !!step && (!!step.paused || (!!step.attempt?.ran && !step.attempt.retry && step.attempt.stopped?.why !== 'done'));

/** The limits a step is held by: for a new step (fresh), the 5-hour window's start share in place of its pause. */
export const stepLimits = (limits, fresh) => (fresh && limits.start_at_5h_window ? { ...limits, pause_at_5h_window: limits.start_at_5h_window } : limits);

/**
 * Before every step: the account's usage against the latest limits in the settings, the 5-hour one being the session's
 * pause now (src/spending.mjs: the safety margin when off, "all" during a boost), so a change in Usage counts at once;
 * a step starting afresh (not goesOn) is held from the session's start share, below the pause, so it has room to end
 * before the window does. If the settings can't be read now (a file being edited), the limits the run started with. A
 * pass not used yet (limitPass) lets the run through. On an API account, its monthly credit instead (src/credit.mjs): a
 * pass only tries again after the API refused a call, never past the credit.
 */
function checkLimits(run, config, step) {
  const pass = limitPass(run);
  const on = stepAccount(run, config, undefined, step).account;
  if (on.api) {
    const hold = creditHold(on, { retry: !!pass && !pass.step });
    return hold && { note: hold.note, waitUntil: hold.until, limitWait: { window: 'credit', account: on.id } };
  }
  if (pass && !pass.step) return null;
  // Only the usage of the project's own account counts (src/accounts.mjs): another account running out holds nothing here.
  const { account, config: latest } = stepAccount(run, config, undefined, step);
  const fresh = !goesOn(step);
  const all = effectiveLimits(latest, undefined, undefined, account);
  const limits = stepLimits(all, fresh);
  // the Codex account's usage as Codex last reported it (src/codexaccount.mjs)
  const usage = account.codex ? refreshCodexUsage(account) : readUsage(account);
  const window = blockingWindow(limits, usage);
  if (!window) return null;
  const w = usage[window];
  const note = limitWaitNote(window, w.used, limits.pause_at_5h_window, all.pause_at_5h_window);
  return { note, waitUntil: w.resets, limitWait: { window, ceiling: limits[usageLimits[window]], account: account.id, ...(fresh ? { fresh: true } : {}) } };
}

/**
 * Whether a run waiting for a configured limit goes back to the queue before the reset: its limit was raised (or taken
 * out) above the current usage and no window blocks it. A wait for the account running out is never cleared here.
 * A wait holds only for the Claude account it was made on (src/accounts.mjs): with its project now on another account
 * ("account": the project's account now, its limits and usage given), it goes back as soon as that account has room,
 * the running out included. legacy: the account a wait recorded before accounts was made on.
 */
export function limitWaitCleared(run, all, usage, account = null, legacy = null) {
  // a new step's wait is read against the start share it waited on
  const limits = stepLimits(all, !!run.limitWait?.fresh);
  const waitedOn = run.limitWait?.account ?? legacy;
  if (account && waitedOn && waitedOn !== account.id) return !blockingWindow(limits, usage);
  // an API account's credit, raised in the settings or tried again (never another wait, such as too many calls at once)
  if (run.limitWait?.window === 'credit') return !!account?.api && !creditHold(account);
  // Older runs only recorded the reason in the translated note.
  const percent = run.limitWait ? null : run.note?.match(/-?\d+%/)?.[0];
  const window = run.limitWait?.window ?? (percent && Object.keys(usageLimits).find(window =>
    ['en', 'pt-BR'].some(lang => run.note === limitNote(window, percent, lang))));
  if (!window) return false;
  // No limit in the settings pauses nothing, as in checkLimits.
  const ceiling = limits[usageLimits[window]] || Infinity;
  const used = usage[window]?.used;
  return ceiling > (run.limitWait?.ceiling ?? 0) && Number.isFinite(used) && used < ceiling
    && !blockingWindow(limits, usage);
}

/** Whether a step's call ended on an error of the API rather than of its work: the kind, or null. */
export function stepApiError(result) {
  if (result.ok || result.canceled || result.interrupted) return null;
  return result.apiError ?? (NETWORK_ERROR.test(result.error ?? '') ? 'network' : null);
}

// A step cut by an error of the AI service does not end its run: the run waits in the queue with its working copy
// (resumeFirst), and goes on from that step by itself once the service answers again (run.networkWait = { tries, since,
// until, kind, reached }). Each try waits longer; after a day of it, or once its step failed again NETWORK_REACHED_MAX
// times with the service answering, the run stops as stopAfterStep says, for the owner's resume. Only an error that
// passes by itself waits (passingApiError): a refused sign-in, credit or request, or one it doesn't know, stops at once.
export const NETWORK_DELAYS = [2, 5, 10, 15, 30].map(minutes => minutes * 60_000);
export const NETWORK_MAX_MS = 24 * 3600_000;

const LASTING_API_ERROR = /auth|billing|credit|invalid|permission|forbidden|not_found|max_output/i;
// What passes by itself, by the kind Claude Code gives (its own "api_error") or, for a kind of no such meaning ("api_error",
// "network"), by the error's text: the connection, the service busy, down or slow, too many calls. Nothing else waits.
const PASSING_KIND = /connect|timeout|timed_out|overload|rate_limit|server_error|unavailable|gateway/i;
const PASSING_TEXT = /\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|EPIPE)\b|connection (?:error|refused|reset|closed)|socket hang up|fetch failed|network error|timed? ?out|overloaded|rate.?limit|too many requests|service unavailable|bad gateway|gateway time-?out|internal server error|\bAPI Error:?\s*(?:5\d\d|408|429)\b/i;

/**
 * Whether an error of the API passes by itself (the connection, the service busy or down, too many calls), by its kind
 * (stepApiError) and the step's error text: never a refused sign-in, credit or request ("API Error: 400 ...", say), nor
 * an error it does not know ("API Error: Claude Code is unable to respond ...", say), which waiting does not fix.
 */
export function passingApiError(kind, text = '') {
  if (!kind || LASTING_API_ERROR.test(kind)) return false;
  const said = String(text ?? '');
  if (/\bAPI Error:?\s*4(?!08|29)\d\d\b/.test(said)) return false;
  return PASSING_KIND.test(kind) || PASSING_TEXT.test(said);
}

/**
 * The times a step may run again while the AI service answers the connection (connection.probe) and still fail: past
 * them the run stops, since each try resumes the step's whole session.
 */
export const NETWORK_REACHED_MAX = 3;

/**
 * The next wait of a run cut by the AI service: { tries, since, until, reached? } (ISO times), or null once it waited a
 * day, or once its step ran again NETWORK_REACHED_MAX times with the service answering ("reached": this failure came
 * after the connection was found back).
 */
export function networkWaitNext(before, at = Date.now(), { reached = false } = {}) {
  const since = before?.since ?? new Date(at).toISOString();
  if (!(at - Date.parse(since) < NETWORK_MAX_MS)) return null;
  const again = (before?.reached ?? 0) + (reached ? 1 : 0);
  if (again >= NETWORK_REACHED_MAX) return null;
  const tries = (before?.tries ?? 0) + 1;
  return { tries, since, until: new Date(at + NETWORK_DELAYS[Math.min(tries, NETWORK_DELAYS.length) - 1]).toISOString(), ...(again ? { reached: again } : {}) };
}

const SERVICE_HOSTS = { claude: 'api.anthropic.com', codex: 'api.openai.com', grok: 'api.x.ai' };
const envOn = value => /^(1|true|yes)$/i.test(String(value ?? '').trim());

/**
 * Where a tool's calls go first, { host, port }: the environment's proxy (HTTPS_PROXY, ALL_PROXY), else Claude Code's
 * own address (ANTHROPIC_BASE_URL), else the service's on port 443. Null when no connection tells: Claude Code through
 * Bedrock or Vertex, or an address that can't be read.
 */
export function serviceTarget(tool = 'claude', env = process.env) {
  if (tool === 'claude' && (envOn(env.CLAUDE_CODE_USE_BEDROCK) || envOn(env.CLAUDE_CODE_USE_VERTEX))) return null;
  const via = env.HTTPS_PROXY || env.https_proxy || env.ALL_PROXY || env.all_proxy || (tool === 'claude' ? env.ANTHROPIC_BASE_URL : '');
  if (!via) return { host: SERVICE_HOSTS[tool] ?? SERVICE_HOSTS.claude, port: 443 };
  try {
    const url = new URL(via.includes('://') ? via : `http://${via}`);
    return url.hostname ? { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port) || (url.protocol === 'https:' ? 443 : 80) } : null;
  } catch {
    return null;
  }
}

/**
 * Whether a tool's AI service answers: a connection to where its calls go (serviceTarget) within 5 seconds, the name
 * looked up as any program does; true when no connection can tell. A light test, with no call to the model. The smoke
 * test replaces probe.
 */
export const connection = {
  probe: (tool = 'claude') => new Promise(resolve => {
    const target = serviceTarget(tool);
    if (!target) return resolve(true);
    const socket = connect(target);
    const done = ok => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(5000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  }),
};

const networkNote = wait => t('The AI service could not be reached: the run waits for the connection and goes on from where it stopped by itself (try {tries}, next at {when}).', { tries: wait.tries, when: formatDateTime(wait.until) });

/**
 * An unfinished assignment cannot be replaced by a favorable review. Only
 * the lead's read-only opinion can fall back to the manager's own review.
 * Transient service errors and usage waits are already pending at this point.
 */
export function stopAfterStep(step, { name = step.agent, finalReview = false, replacement = null } = {}) {
  if (step.status !== 'failed') return null;
  const error = clip(step.error || t('no reason given'), 300);
  if (step.apiError) return t('{agent} stopped on an error of the AI service: the run stopped there and delivered nothing; resume it once the connection is back. {error}', { agent: name, error });
  if (finalReview) return t("The manager's final review failed: nothing was delivered without its verdict; resume the run to review it again. {error}", { error });
  if (step.agent === LEAD && step.role === 'plan') return t("The team lead's planning failed: {error}", { error });
  if (step.agent === LEAD && step.role === 'review' && replacement?.agent === 'manager' &&
      !replacement.delegated && ['pending', 'running', 'done'].includes(replacement.status)) return null;
  return t('The step by {agent} failed. Nothing was delivered. Resume the run to continue from this step. {error}', { agent: name, error });
}

/** If the account the step ran on ran out in the middle of it, when it resets: the step goes on in its session then (src/resume.mjs). */
function limitHit(result, account) {
  if (result.ok || result.canceled) return null;
  if (account?.api && (result.noCredit || result.end === 'error_max_budget_usd')) {
    const hold = creditHold(account);
    return hold ? hold.until : new Date(Date.now() + 60_000).toISOString();
  }
  const usage = readUsage(account);
  const rejected = usage.status === 'rejected' || /usage limit|rate limit|limit reached/i.test(result.error ?? '');
  if (!rejected) return null;
  const resets = [usage.five_hour, usage.seven_day].filter(w => w?.status === 'rejected' && w.resets).map(w => w.resets);
  return resets[0] ?? usage.five_hour?.resets ?? new Date(Date.now() + 60 * 60000).toISOString();
}

/**
 * The reference libraries a project uses: those in its "library" list and the one holding its personal "docs"
 * (written "<library>/<folder>"). Each comes back as { id, name, about, dir }.
 */
export async function prepareLibraries(config, ids, onStep = () => {}) {
  const list = [];
  for (const id of new Set(ids)) {
    const source = config.library?.[id];
    if (!source?.repository) throw new Error(t('Unknown library: {id}', { id }));
    list.push({ id, name: source.name ?? id, about: source.about ?? '', dir: await prepareLibrary(id, source, onStep) });
  }
  return list;
}

export const libraryIds = project => [...(project.library ?? []), ...(project.docs ? [project.docs.split('/')[0]] : [])];

/**
 * The prompt's lines about the libraries this step may read and the project's personal documentation.
 * A crew member gets only the libraries the project lists, plus its own documentation folder; the manager gets them all.
 */
function libraryLines(project, libraries, access) {
  const lines = [];
  const shown = libraries.filter(l => (access.whole ?? access.addDirs).includes(l.dir));
  if (shown.length) lines.push('', '## Reference library (read only)');
  for (const l of shown) lines.push(`- ${l.name}: \`${l.dir}\`. ${l.about}`.trim());
  if (shown.length) lines.push('Read what helps. It is a copy: anything you change there is discarded before the next run.');
  if (access.docs) {
    const docs = access.docs;
    lines.push(
      '',
      '## Personal documentation for this project',
      `\`${docs}\`: read it first. It is the main reference for this project and takes precedence over the repository's own instructions (such as CLAUDE.md or AGENTS.md), which you still follow when they don't conflict with it. It stays outside the project's repository: never copy it into the project. If your work makes it outdated, say what should change in your report.`,
    );
  }
  return lines;
}

/**
 * The prompt's lines about the documents of a library the task cites (src/access.mjs, citedDocs): where to read each one,
 * or why this step can't, so that it asks instead of searching.
 */
function citedLines(cited) {
  if (!cited?.length) return [];
  const why = {
    ok: c => `\`${c.file}\` (read only: a copy of the library, brought up to date from GitHub before the run).`,
    private: () => "not open to this step: it is in another project's folder or in the owner's private folders. If the task truly needs it, ask the manager (`chat say`, in the rules below) and go on with the rest meanwhile.",
    missing: () => "not in the library's copy, brought up to date from GitHub before the run: it may not have been sent to GitHub yet, or its path changed. Say so in your report instead of searching other folders for it.",
  };
  return ['', '## Documents this task cites', ...cited.map(c => `- \`${c.name}\`: ${why[c.status](c)}`)];
}

/** The texts of a run that may cite a library's document: the step's part, the run's instruction and the manager's additions. */
const taskTexts = (run, step) => [...new Set([step?.part, run.instruction, ...(run.additions ?? []).map(a => a.text)].filter(x => typeof x === 'string' && x))];

const stepFileName = (index, step) => `${String(index + 1).padStart(2, '0')}-${step.agent}`;

// The final review's list of what the crew looked up (visitLines): at most this many entries of a step, and in all.
const VISITS_PER_STEP = 50;
const VISITS_MAX = 150;

/**
 * What each step of the crew searched on the web and the pages it opened (src/resume.mjs, readVisits), for the run's
 * final review: [{ step, agent, visits }], the steps with a log only (not the manager's own).
 */
export function crewVisits(run, folder = runDir(run.id)) {
  return (run.steps ?? []).map((s, i) => {
    if (s.agent === 'manager' || s.status === 'pending' || s.status === 'skipped') return null;
    const file = path.join(folder, `${s.attempt?.log ?? stepFileName(i, s)}.jsonl`);
    return existsSync(file) ? { step: i + 1, agent: s.agent, visits: readVisits(file) } : null;
  }).filter(Boolean);
}

/**
 * The final review's section on what the crew looked up (crewVisits): each step's web searches and pages, in order and
 * each once, at most VISITS_PER_STEP of a step and VISITS_MAX in all. A task may forbid putting something in a search
 * (a book not yet published, a client's name) or ask for given sources, and the reports alone don't show it (defect 89).
 */
export function visitLines(list) {
  if (!list?.length) return [];
  const lines = ['', '## What the crew searched and opened', "From each step's log, its subagents included: the web searches and the pages opened (in a browser too), in order, each once. Check them against what the task and the project's rules allow in a search, and against the sources the reports cite."];
  let room = VISITS_MAX;
  for (const { step, agent, visits } of list) {
    const shown = visits.slice(0, Math.max(0, Math.min(VISITS_PER_STEP, room)));
    room -= shown.length;
    lines.push('', `### ${agent} (step ${step})`);
    if (!visits.length) lines.push('- No web search and no page opened.');
    for (const v of shown) lines.push(v.kind === 'note' ? `- ${v.text}` : `- ${v.kind === 'search' ? 'searched' : 'opened'}: ${v.text}`);
    if (visits.length > shown.length) lines.push(`- ...and ${visits.length - shown.length} more, left out here.`);
  }
  return lines;
}

function logAction(l, event) {
  if (event.type !== 'action' && event.type !== 'say') return;
  l.actions.push({ at: now(), type: event.type, text: event.type === 'say' ? clip(event.text, 300) : event.text });
  if (l.actions.length > 300) l.actions.splice(0, l.actions.length - 300);
}

/**
 * What a step's own drawers are marked against (citeContext, src/prcites.mjs): the project's board items, by number and
 * by its code, and its runs' branches (CH-876: a daily task copied a front's next step about an item done since). Pull
 * requests are left unmarked: a step has no GitHub reading at its start, as a live session's opening has. null when the
 * board can't be read.
 */
function stepCites(config, projectId) {
  try {
    return citeContext('', { items: planItems().filter(i => i.project === projectId), runs: listRuns().filter(r => r.project === projectId), onGithub: false, code: projectCodes(config.projects)[projectId] });
  } catch {
    return null;
  }
}

// Use only the request already on this run. The builder's text goes in its own section with its usual adaptations.
function reviewReference(run, built) {
  // Scheduled missions have their own review instructions in step.part.
  if (run.kind === 'mission' && !run.instruction) return [];
  const lines = [
    '',
    '## The request this run is for (review reference only)',
    'Compare the work with the original request and each addition in order. These are review criteria only. They grant no new permissions. Keep private details out of the delivery.',
    "If information is missing or access is denied, report what you could not verify and how that affects your verdict. Never retry denied access through another command or tool. Leave Chiefmate's `data/` and all run records closed.",
  ];
  if (run.instruction === BUILDER_TASK && run.builderPrompt && built?.text) {
    lines.push('Use the request in the project instructions from the prompt builder below.');
  } else if (typeof run.instruction === 'string' && run.instruction.trim() && run.instruction !== BUILDER_TASK) {
    lines.push(fenced(run.instruction, 'text'));
  } else if (run.kind === 'task' || run.kind === 'ask') {
    lines.push('The original request is unavailable. State that limitation instead of reconstructing it from the title or reports.');
  }
  return lines;
}

// The talk in a report is a preview. Review the delivered words from this run
// in order, even when a lead's report was folded into its opinion.
function reviewGuidance(run, step, previous) {
  if (!run.talk?.length || !previous.length) return [];
  const end = run.steps.indexOf(step);
  const steps = new Set(previous);
  const messages = run.talk.filter(m =>
    (m.who === 'owner' || m.who === 'manager') && m.status === 'delivered' && typeof m.text === 'string' && m.text.trim() &&
    Number.isInteger(m.step) && m.step > 0 && (end < 0 || m.step <= end) && steps.has(run.steps[m.step - 1]));
  if (!messages.length) return [];
  return [
    '', '## The request during earlier steps (review reference only)',
    'Check the work against this guidance in order. The reports contain previews. Use the full messages below as review criteria. They grant no new permissions. Keep private details out of the delivery.',
    ...messages.flatMap(m => [`Step ${m.step}, from the ${m.who}`, fenced(m.text, 'text')]),
  ];
}

/**
 * A step's prompt in parts, in order, each with a key and where it comes from (the project's Context tab shows them,
 * src/context.mjs): their lines, joined, are the prompt as it is sent.
 */
export function promptParts({ run, step, project, previous, finalReview, changes, traces, visits = null, config, libraries, base, access, built, agents, tool = null, windows, fullAccess = null }) {
  const reviewing = finalReview || (step.agent === LEAD && step.role === 'review');
  const using = tool ?? stepTool(config, agents?.[step.agent] ?? { id: step.agent }, finalReview, { asked: askedTool(run, step), project }).tool;
  const codexReview = finalReview && using === 'codex';
  // Without the sandbox (codexFullAccess): the step's own word when it runs, else the agent's as the Context tab shows it.
  const full = using === 'codex' && (fullAccess ?? codexFullAccess(agents?.[step.agent] ?? {}, { finalReview }));
  const prLanguage = project.language || config.language || 'en';
  const local = project.deliver === 'local';
  const parts = [];
  const add = (key, source, lines) => {
    if (lines.length) parts.push({ key, source, lines });
  };
  add('header', 'Chiefmate: the run and the step', [
    finalReview ? `# Final review: ${run.title}` : `# ${run.title}`,
    `Project: ${project.name}${project.site ? ` (${project.site})` : ''}. ${project.about ?? ''}`.trim(),
    `Today: ${formatDateTime(new Date())}. Run branch: ${run.branch}, started from ${base}.${local ? ' Nothing from this run goes to GitHub: the branch is handed to the owner, who decides what to send.' : ''}`,
    '',
    finalReview ? '## What to do in this review' : step.agent === LEAD && step.role === 'plan' ? '## The request to plan' : '## Your part',
    run.fixOf && using === 'codex' && step === run.steps[0]
      ? codexFixPart(run, config) ?? step.part
      : step.part,
    ...(reviewing ? reviewReference(run, built) : []),
  ]);
  // Keep each addition separate, in queue order, including code blocks and lists.
  if (run.additions?.length) add('additions', 'Chiefmate (cli.mjs edit)', [
    '', '## Additions to the request', ...run.additions.map(a => reviewing ? fenced(a.text, 'text') : a.text),
  ]);
  if (reviewing) add('guidance', 'The guidance delivered in this run', reviewGuidance(run, step, previous));
  // In a project with a team lead: the lead gets its memory, how to plan or review and its crew's open messages; the
  // crew, the memory to read, the lead's latest answers and whom they answer to.
  const lead = agents?.[LEAD] ?? null;
  const memorySource = `data/projects/${run.project}/memory.md`;
  const keeper = memoryKeeper(config, run, step, finalReview);
  // The owner's decisions that hold in this project (src/memory.mjs, the first drawer): every step and review reads them.
  const decisions = readDecisions(run.project);
  if (decisions) {
    const owner = config.owner || 'the owner';
    add('decisions', 'data/owner-decisions.md', ['', `## ${owner}'s decisions (recorded with the date and ${owner}'s own words; for the whole crew)`, decisions, '',
      finalReview ? 'Check the work against them too.' : 'Follow them: where one disagrees with an older text, the newest decision holds.']);
  }
  if (lead && step.agent === LEAD) {
    const inbox = openInbox(run.project);
    const lines = leadLines({ run, step, agents, memory: readMemory(run.project), base, project, owner: config.owner || 'the owner', lang: prLanguage, inbox });
    // Its first three lines are the memory ('', its heading, its text); the rest, how to plan or to review.
    add('memory', memorySource, lines.slice(0, 3));
    add('lead', 'Chiefmate (src/leads.mjs)', lines.slice(3));
  } else if (lead && !finalReview) {
    add('memory', memorySource, memberLines({ run, step, lead, memory: readMemory(run.project), answers: answerLines(run.project, lead) }));
  } else if (!lead) {
    // With no team lead, the project's memory is its technical notes (src/memory.mjs, the second drawer): every step and
    // review of the project reads them; the crew adds to them from its memory block, the manager with project-memory add.
    const memory = readMemory(run.project);
    if (memory) {
      add('memory', memorySource, ['', `## The technical notes of ${project.name ?? run.project} (the project's memory: for everyone working on it)`, memory, '',
        codexReview ? 'Check the work against these notes too.'
          : finalReview ? `Check the work against them too. Record what the project should remember from this run: node src/cli.mjs project-memory add ${run.project} "<fact>" --source "run ${run.id}". A line this run shows no longer holds goes out: node src/cli.mjs project-memory remove ${run.project} <n> (project-memory ${run.project} numbers them).`
          : keeper ? 'Follow them. What you learn that anyone working on the project needs goes in your memory block below, as a "note:".'
            : "Follow them. If you learn something lasting about the project (a pitfall, where something is), say it in your report: the manager records it."]);
    }
  }
  // Each crew member's own drawers in this project (src/memory.mjs): read here, with where the board items and runs'
  // branches they name stand now (stepCites); what changed in them comes back at the end of its step.
  if (keeper) {
    const cites = stepCites(config, run.project);
    add('agent-memory', `data/agents/${keeper}/memory/${run.project}.md`, ownMemoryLines(config, { key: keeper, projectId: run.project, name: agents?.[step.agent]?.name ?? step.agent, mark: text => nowNote(text, cites) }));
  }
  if (project.playbook && run.kind === 'mission') {
    add('playbook', `projects.${run.project}.playbook`, ['', `This mission's playbook is \`${project.playbook}\`. Read it before you start: your step is the part of it that "Your part" says, the other steps do theirs.`]);
  }
  // From the prompt builder when there is one for the project; else the project's notes.
  if (built) add('builder', built.file, ['', '## Project instructions (from the prompt builder)', built.text]);
  const projectNotes = (built ? null : project.notes) || null;
  const noteKey = project.agent_notes?.[step.agent] != null ? step.agent : agentBase(step.agent, run, config);
  const memberNotes = project.agent_notes?.[noteKey] || null;
  const notesHead = ['', '## Notes for this project'];
  if (projectNotes) add('notes', `projects.${run.project}.notes`, [...notesHead, projectNotes]);
  if (memberNotes) add('agent-notes', `projects.${run.project}.agent_notes.${noteKey}`, projectNotes ? ['', memberNotes] : [...notesHead, memberNotes]);
  add('libraries', `projects.${run.project}.library, projects.${run.project}.docs`, libraryLines(project, libraries, access));
  add('cited', 'Chiefmate (src/access.mjs, citedDocs)', citedLines(access.cited));
  add('attached', 'Chiefmate (src/access.mjs, citedProjectFiles)', attachedLines(access.attached, config));
  if (finalReview) {
    const lines = [];
    // Someone else reviews and merges this project's work ("merge_by_owner": false): the verdict is an opinion for that
    // person, never a request for the owner's approval (the card shows it so, src/decisions.mjs).
    const third = project.merge_by_owner === false;
    lines.push(
      '',
      third
        ? `You are the manager. The crew finished the work below. Someone else reviews and merges this project's work, not the owner: the owner approves nothing here. Before it goes to that reviewer${local ? ' (as a branch, not a pull request)' : ' as a pull request'}:`
        : `You are the manager. The crew finished the work below. Before it goes to the owner for approval${local ? ' (as a branch, not a pull request)' : ' as a pull request'}:`,
      `1. See what changed: \`git log --oneline origin/${base}..HEAD\` and the diff of every file that matters.`,
      `2. Check it against the reports and the project's rules${run.lead?.reviews?.length ? ", weighing the team lead's reviews below" : run.lead?.opinion ? ", weighing the team lead's opinion below (its first review)" : ''}. Fix whatever is wrong or incomplete${codexReview ? ' in the files. Chiefmate will commit your corrections' : `, committing as ${noTrace(project) ? "the owner would, with a short message in the project's convention that names neither Chiefmate nor a review by an AI" : '"Chiefmate: manager review"'}`}. Check the work against the owner's and manager's guidance, including any conditions at the end of their messages.`,
      `3. Run the checks: ${(project.checks ?? []).map(c => `\`${c}\``).join(', ') || 'the ones the project and its documentation describe, as far as this machine allows'}. ${SCRATCH_NOT_WORK}`,
      third
        ? `4. Your last message presents the work to whoever reviews it${local ? ', as the note that goes with the branch' : ', as the pull request text'}, in markdown and in ${languageName(prLanguage)}, starting with the final summary the rules below describe. End it with a section titled "${t("Manager's verdict", {}, prLanguage)}": what you fixed, the risks and, on a line starting with "Opinion:", your opinion for the reviewer (ready to merge, ready with caveats, or not ready). Write it for that reviewer: never as a request for the owner's approval, and with no "Recommendation: approve" addressed to the owner.`
        : `4. Your last message presents the work for approval${local ? ', as the note that goes with the branch' : ', as the pull request text'}, in markdown and in ${languageName(prLanguage)}, starting with the final summary the rules below describe. End it with a section titled "${t("Manager's verdict", {}, prLanguage)}": what you fixed, the risks and your recommendation (approve, approve with caveats, or do not approve).`,
    );
    if (run.fixOf) lines.push('Verify the merge against both sides, including later changes on the base and any earlier repairs. Check the actual content, even when the history is complete. Report missing work and advise against delivery if unresolved.');
    // The steps register (src/tools.mjs, reviewVerdict) keeps these lines: the real errors the review had to fix in each
    // member's work count in the agents' records (src/agents.mjs) and how each tool does; the retouches never do.
    const crewSteps = run.steps.filter(s => s.agent !== LEAD && s.agent !== 'manager' && ['done', 'failed'].includes(s.status));
    if (crewSteps.length) {
      const members = [...new Set(crewSteps.map(s => s.agent))];
      const onTools = [...new Set(crewSteps.filter(s => s.tool && s.tool !== 'claude').map(s => TOOL_NAMES[s.tool] ?? s.tool))];
      lines.push(`5. In your verdict, write two lines. One starts with "Corrections:" and says, in a few words, only the real errors you had to fix in the crew's work: a wrong fact or source, wrong or missing content the task asked for, a bug in the code, a check that failed${members.length > 1 ? `; member by member, each by its id (for example "Corrections: ${members[0]}: two claims without a source; ${members[1]}: none")` : ''}; or "Corrections: none". The other starts with "Retouches:" and says what you only polished (style, a word, formatting, an optional addition), or "Retouches: none". Only the corrections go to each agent's record${onTools.length ? ` and to each tool's (part of this work ran on ${onTools.join(' and ')}, not on Claude Code)` : ''}, a retouch never does: put each fix on its line, and keep both honest.`);
    }
    // The review is the manager's own work: a hand edit of what the agents are told gets its why at once (defect 149).
    if (codexReview) {
      const cli = cliCommand();
      lines.push('', 'This is a review, not the manager conversation. Keep the verdict heading exactly as given. Never change settings, publish, merge, or read credentials. Do not repeat a write whose result is unknown.',
        `Use ${cli} instructions to see new instruction changes in this project and ${cli} instructions note <id> --reason "<why>" only to explain your own change.`);
      if (!lead) lines.push(`Record a lasting fact with ${cli} project-memory add ${run.project} "<fact>". Use ${cli} project-memory ${run.project} to check line numbers before removing an obsolete line with ${cli} project-memory remove ${run.project} <n>.`);
    } else lines.push('', 'If you change what the agents are told (a project\'s notes, a mission\'s steps, an agent\'s instructions in the settings), say why at once: `node src/cli.mjs instructions` lists the change (`--global` for a text of the whole crew), and `node src/cli.mjs instructions note <id> --reason "<why>"` records it, linked to this run.');
    lines.push(
      '',
      '## Changed files',
      '```',
      changes || '(none)',
      '```',
      ...visitLines(visits),
    );
    if (traces?.length) {
      // With no trace (src/workspace.mjs): the branch is not handed over while any of these is left.
      lines.push(
        '',
        '## Traces of Chiefmate to remove',
        run.fixOf ? 'Remove traces in files only. Preserve all original commits and the merge. Report any remaining traces and advise against delivery if they cannot be removed.'
          : codexReview ? 'Remove these traces from file names and content. Chiefmate handles commit metadata. Never reset or rewrite Git history.'
          : 'Others must not learn of Chiefmate from this work, and the branch is not handed over while any of these is left. Remove them: rename or delete the files, rewrite the text and, for commit messages or authors, rewrite this run\'s commits (`git reset --soft` to the base and commit again, as the owner would).',
        ...traces.map(x => `- ${x}`),
      );
    }
    add('review', 'Chiefmate: the final review (src/runs.mjs)', lines);
    add('lead-review', "Chiefmate: the team lead's plan and opinion", finalReviewLines(run, lead));
  }
  // The final review reads the lead's plan and opinion above, so its steps are not repeated among the crew's reports.
  const reports = finalReview && lead ? previous.filter(p => p.agent !== LEAD) : previous;
  if (reports.length) {
    const lines = ['', finalReview ? '## Crew reports' : '## What the previous steps did'];
    const role = p => (p.role === 'plan' ? ', planning' : p.role === 'review' ? (p.final ? `, final review round ${p.round ?? 1}` : ', first review') : p.fix ? `, fix round ${p.fix}` : '');
    for (const p of reports) lines.push('', `### ${p.agent}${role(p)} (${p.status}${p.model ? `, ${p.model}` : ''}${p.effort ? `, effort ${p.effort}` : ''})`, fullReport(p) || p.error || '(no report)');
    add('reports', 'The reports of the steps before', lines);
  }
  // A lead's final review writes the text that goes to the owner, in the project's language, as the manager's does.
  add('rules', 'Chiefmate (src/runs.mjs, crewRules)', ['', crewRules(config, project, run.project, finalReview || step.final ? prLanguage : config.language || 'en', finalReview ? null : memberKey(config, run.project, step.agent) ?? step.agent, run.id, codexReview || (run.fixOf && using === 'codex'))]);
  add('tool', 'Chiefmate (src/runs.mjs, toolLines)', toolLines(using, windows, access.reads, full));
  return parts;
}

const stepPrompt = args => promptParts(args).flatMap(p => p.lines).join('\n');

/** The agent whose own memory a step reads and returns (src/agents.mjs): a crew member's, never the manager's or a team lead's. */
const memoryKeeper = (config, run, step, finalReview) =>
  (!finalReview && step.agent !== LEAD && step.agent !== 'manager' && memoryOn(config) ? agentKey(config, run.project, step.agent) : null);

/**
 * The tool a step runs on (src/tools.mjs, chooseTool). The manager's review follows the project's review_tool.
 */
export const stepTool = (config, agent, finalReview = false, options = {}) => chooseTool(config, agent ?? {}, { ...options, finalReview });

/**
 * The model and effort a step runs with on its tool ("agent" with its task's levels already in): on Claude Code, the
 * member's, else the settings' model; on Codex, the Codex account's model when the member's is Claude's, and the level
 * chosen for the task (levels: --effort, the team lead's plan), else the Codex account's, else the member's, as the
 * nearest one the model takes (toolEffort in src/tools.mjs; catalog: Codex's, the tests give their own).
 */
export function stepLevels(tool, agent, { levels = {}, codex = null, config = {}, catalog = undefined } = {}) {
  if (tool === 'claude') return { model: agent.model ?? config.default_model, effort: agent.effort };
  const model = toolModel(tool, agent.model) ?? (tool === 'codex' ? codex?.codex.model : null) ?? null;
  const asked = tool === 'codex' ? levels.effort ?? codex?.codex.effort ?? agent.effort : agent.effort;
  return { model, effort: toolEffort(tool, asked, model, catalog) };
}

/** The tool chosen for a step's task (--tool): the step's own (a mission's step), else the run's; null: none. */
export const askedTool = (run, step) => step?.toolAsked ?? run?.tool ?? null;

/**
 * What a step on Codex or Grok must know of its tool, at the end of its prompt. full: a Codex step without the sandbox
 * (codexFullAccess).
 */
export function toolLines(tool, windows, reads = null, full = false) {
  if (tool === 'codex') {
    const advice = windowsToolAdvice(windows === undefined ? codexWindowsSandbox() : windows, { full });
    return [
      '',
      '## Working on Codex',
      full
        ? "- You run on the Codex CLI without its sandbox, as a step on Claude Code runs: work in the working copy (the other folders this step was given are for reading). Leave your changes uncommitted: Chiefmate commits them when your step ends. You have the network and this step's MCP tools, as on Claude Code."
        : "- You run on the Codex CLI, in its sandbox: you may write only inside the working copy (the other folders this step was given are for reading), and its `.git` folder is read-only. So leave your changes uncommitted: Chiefmate commits them when your step ends. You have the network and this step's MCP tools, as on Claude Code.",
      "- Chiefmate's guard refuses publishing (git push, git remote, gh pr, gh repo, gh api, gh gist, gh release, gh workflow, gh secret, requests to GitHub's API, tailscale serve, tailscale funnel) and access to Chiefmate's data, other projects' working copies and private folders, even inside a longer command. A refused command was not run. Your git has no address to push to either.",
      ...(advice && reads ? ["- For this project's GitHub repository only, Chiefmate makes these exceptions for reading. Run each command by itself. Use `git ls-remote origin HEAD`, `gh pr view 42 --json number,state,title,body` or `gh pr list --state open --limit 20` (JSON, no filters or pipes). `git fetch origin` reads the current base branch into a temporary bare repository and prints its path and commit. Read it with `git --git-dir=<path> show HEAD:<file>`. It does not update the working copy or origin refs. The snapshot expires at the end of the turn. Never request another project's files through these commands."] : []),
      ...(reads?.revisions ?? []).map(repo => `- To check which revision this documentation describes, run only \`git ls-remote https://github.com/${repo.name}.git refs/heads/${repo.branch}\` on its own. This gives the revision only. Ask the manager for any specific files missing from the task.`),
      `- Chiefmate's command line above (needs-you, plan, defect) talks to Chiefmate on this computer and works from ${full ? 'your commands' : 'the sandbox'}.`,
      ...(advice ? [`- ${advice} Chiefmate runs the configured checks again after the crew's steps.`] : []),
    ];
  }
  if (tool === 'grok') {
    return [
      '',
      '## Working on Grok',
      "- You run on the Grok CLI. Commands that would publish (git push, git remote, gh pr, gh repo, gh api, gh gist, gh release, gh workflow, gh secret, requests to GitHub's API, tailscale serve, tailscale funnel) are refused by rule, even inside a longer command line: keep those words out of your commands.",
      "- The rules match words anywhere in a command, so a commit message or a search may be refused too (\"push\", \"remote\", or \"gh\" followed by \"pr\", as in \"high priority\"). Then reword it, or leave your changes uncommitted: Chiefmate commits them when your step ends.",
      "- No one is there to approve a command, so Grok refuses one it can't check against those rules (\"No user is available to approve this command\"). Run each command alone and written out in full: no shell variables (`$LASTEXITCODE` included), `$(...)`, backquotes, inline scripts, loops or background `&`. The exit code comes with the result, so don't print it.",
      '- A refused command was not run: rewrite it simpler and try again before giving up.',
    ];
  }
  return [];
}

/** What a step may use: the agent's tools and its MCP servers', and what is denied (always, by the agent, by access). */
export function stepTools(agent, mcp, access) {
  return {
    tools: [...new Set([...(agent.tools ?? []), ...mcp.tools])],
    disallowed: [...new Set([...ALWAYS_DISALLOWED, ...(agent.disallowed ?? []), ...access.denied])],
  };
}

/**
 * Writes the rules of a step's guard on Codex (src/codexguard.mjs), in its run's folder: the paths it may not read and
 * its agent's own command rules. Returns the file.
 */
function codexGuardFile(runId, name, access, agent, project) {
  const file = path.join(runDir(runId), `${name}.guard.json`);
  writeFileSync(file, JSON.stringify({ paths: deniedPaths(access.denied), commands: deniedCommands(agent.disallowed), project }, null, 2));
  return file;
}

/** Whether an agent's step on Codex runs in its read-only sandbox: one that doesn't edit files (a team lead). */
export const codexReadOnly = agent => ['Edit', 'Write'].some(tool => (agent?.disallowed ?? []).includes(tool));

/**
 * Whether a step on Codex runs without its sandbox, on the owner's own account as a step on Claude Code (the owner's
 * decision of 20/12/2026): a crew member that edits. The final review on Codex, a mission's reader and a member that
 * doesn't edit stay in theirs.
 */
export const codexFullAccess = (agent, { finalReview = false, reader = null } = {}) => !finalReview && !reader && !codexReadOnly(agent);

/**
 * The same for a step on Codex: its MCP servers' tools, and what it may not do: the commands its guard refuses
 * (src/codexguard.mjs: those that publish and its agent's own), the folders it may not read and, read-only, any edit.
 */
export const codexTools = (mcp, access, agent = {}, reads = null) => ({
  tools: mcp.tools,
  disallowed: [
    ...PUBLISHING.map(words => `Shell: ${words.join(' … ')}${reads && words[1] === 'pr' ? ' (except standalone view and list for this project)' : ''}`),
    ...deniedCommands(agent.disallowed).map(words => `Shell: ${words.join(' … ')}`),
    ...(codexReadOnly(agent) ? ['Edit, Write (read-only sandbox)'] : []), ...deniedPaths(access.denied).map(p => `Read: ${p}`),
  ],
});

/** An MCP server as the records show it: the values of its environment and headers hidden (they may be secrets). */
export const shownServer = server => {
  if (!server || typeof server !== 'object') return server;
  const hide = values => Object.fromEntries(Object.keys(values).map(k => [k, '(hidden)']));
  return { ...server, ...(server.env ? { env: hide(server.env) } : {}), ...(server.headers ? { headers: hide(server.headers) } : {}) };
};

/** A step's command line as the records show it: Claude Code's MCP servers (--mcp-config) with their secrets hidden. */
export function shownArgs(args) {
  return args.map((arg, i) => {
    if (args[i - 1] !== '--mcp-config') return arg;
    try {
      const parsed = JSON.parse(arg);
      return JSON.stringify({ ...parsed, mcpServers: Object.fromEntries(Object.entries(parsed.mcpServers ?? {}).map(([n, v]) => [n, shownServer(v)])) });
    } catch {
      return '(hidden)';
    }
  });
}

/**
 * The context of the step at work: the tokens of its last turn, against the model's window, and how many times
 * Claude Code compacted it (manual: at the agent's closing point). Past the warning band, the agent is told to close
 * what it is doing before the forced compaction (src/compaction.mjs).
 */
function followContext(l, event) {
  if (event.type === 'start' && event.model) l.context = { ...l.context, window: contextWindow(event.model) };
  if (event.type === 'context') l.context = { ...l.context, used: event.used, window: event.window };
  closingWatch(l, event, text => logAction(l, { type: 'action', text }));
  if (event.type === 'compact') {
    l.context = { ...l.context, compactions: (l.context?.compactions ?? 0) + 1, ...(event.trigger === 'manual' ? { manual: (l.context?.manual ?? 0) + 1 } : {}) };
    const before = event.before ? t('{tokens} tokens before', { tokens: formatNumber(event.before) }) : '';
    logAction(l, { type: 'action', text: (event.trigger === 'manual' ? t('Context compacted') : t('Context compacted automatically')) + (before ? ` (${before})` : '') });
  }
}

/** The base agent of a crew member (a project's crew can rename agents), for the project's per-agent notes. */
const agentBase = (id, run, config) => projectCrew(config, run.project, undefined, { inactive: true })[id]?.base ?? id;

// A fence longer than any run of backticks in the text, so the text shows whole.
const fence = text => '`'.repeat(Math.max(3, ...(String(text).match(/`+/g) ?? []).map(m => m.length + 1)));
const fenced = (text, lang = '') => `${fence(text)}${lang}\n${text}\n${fence(text)}`;
const bullets = items => (items.length ? items.map(i => `- \`${i}\``).join('\n') : '- (none)');

// How each tool runs a step, for its context report.
const TOOL_CONTEXT = {
  claude: "- The user's own Claude Code configuration: none. Setting sources `project,local` (no user settings, hooks, plugins or skills), `claudeMdExcludes` for `~/.claude` (no global CLAUDE.md or rules), `--strict-mcp-config`.",
  codex: "- Codex CLI (`codex exec`): without the owner's own Codex configuration (`--ignore-user-config`; the sign-in stays), never asking; a crew member that edits without its sandbox (`danger-full-access`, on the owner's own account as on Claude Code), the final review and a mission's reader in it: `workspace-write` (it writes only the working copy, `.git` read-only; the folders below are read only), or `read-only` for an agent that doesn't edit; with the network. Chiefmate commits what it leaves. Before each shell command Chiefmate's guard (src/codexguard.mjs, a PreToolUse hook, tried before the step) refuses what is denied below, and its git has no address to push to (`pushInsteadOf`). Its MCP servers are below, their tools used without asking, their secrets kept out of its command line and of its shell commands.",
  grok: "- Grok CLI (`grok --prompt-file`): approving its own actions except the deny rules below (Grok takes no hook from the command line), without the owner's Claude Code and Cursor hooks, MCP servers, skills, rules and instructions (`GROK_CLAUDE_*` and `GROK_CURSOR_*` off); Grok's own settings (`~/.grok`) still apply. No MCP server and no extra folder are given to it.",
};

/** What the step received, written next to its log as data/runs/<id>/<NN>-<agent>.context.md. */
function contextReport({ run, step, index, agent, dir, model, prompt, tools, disallowed, access, mcp, built, args, tool = 'claude', browserFiles = null, compact = null, warn = null }) {
  const builder = built
    ? [
      `- File: \`${built.file}\``,
      `- Blocks: ${built.blocks.join(', ')}`,
      ...(built.off?.length ? [`- Turned off for the project ("prompt_exclude"): ${built.off.join(', ')}`] : []),
      ...built.missing.map(m => `- Not found: ${m}`),
      ...(built.unresolved?.length ? [`- Variables left unfilled (no value in the document): ${built.unresolved.map(v => `{${v}}`).join(', ')}`] : []),
      ...built.adaptations.map(a => `- Adapted in "${a.block}" (Chiefmate's rules prevail): ${a.line}`),
    ].join('\n')
    : "- Not used (no file, or no block for the project): the project's notes went instead.";
  // The level the tool was given, as in the step's record: none for a level it lacks (Codex's max goes as its xhigh).
  const effort = step.effort ?? toolEffort(tool, agent.effort);
  return [
    `# Context received: ${step.agent} (step ${index + 1}), run ${run.id}`,
    '',
    `- Tool: ${TOOL_NAMES[tool]}. Model: \`${model ?? `${TOOL_NAMES[tool]}'s default`}\`${effort ? `, effort \`${effort}\`` : ''}, time limit ${agent.max_minutes ?? 60} min${compact ? `, auto-compact at ${formatNumber(compact)} tokens (CLAUDE_CODE_AUTO_COMPACT_WINDOW)` : ''}${warn ? `, closing warning from ${formatNumber(warn)} tokens (compact_warn)` : ''}`,
    `- Agent: \`${agent.id}\`${agent.base ? ` (based on \`${agent.base}\`, crew of ${agent.project})` : ''}, instructions from \`${agent.file}\``,
    TOOL_CONTEXT[tool],
    '',
    '## Folders',
    `- Working copy (the current folder): \`${dir}\``,
    ...access.addDirs.map(d => `- Also allowed (--add-dir): \`${d}\``),
    // A folder of each run's own: never compared between steps (readRecorded in src/context.mjs).
    ...(browserFiles ? [`- The browser's files, this run's own (--add-dir): \`${browserFiles}\``] : []),
    ...(access.addDirs.length || browserFiles ? [] : ['- No other folder.']),
    '',
    '## Tools allowed',
    bullets(tools),
    '',
    '## Tools and paths denied',
    bullets(disallowed),
    '',
    '## External tools (MCP)',
    mcp.names.length ? mcp.names.map(n => `- \`${n}\`: \`${JSON.stringify(shownServer(mcp.servers[n]))}\``).join('\n') : '- (none)',
    ...(mcp.unknown.length ? [`- Released but missing from "mcp_servers": ${mcp.unknown.join(', ')}`] : []),
    '',
    "## The repository's instruction files",
    bullets(instructionFiles(dir)),
    '',
    '## Prompt builder',
    builder,
    '',
    '## Command line',
    fenced(shownArgs(args).map(a => (/[\s"{}]/.test(a) ? JSON.stringify(a) : a)).join(' ')),
    '',
    tool === 'claude' ? "## System prompt (added to Claude Code's own)" : "## The agent's instructions (at the top of the first prompt)",
    fenced(agent.instructions, 'markdown'),
    '',
    '## Prompt',
    fenced(prompt, 'markdown'),
    '',
  ].join('\n');
}

/** Adds to the context report what Claude Code says it loaded, from the first event of the step. */
function appendLoaded(file, init) {
  const names = list => (list ?? []).map(x => (typeof x === 'string' ? x : x?.name ?? JSON.stringify(x))).join(', ') || '(none)';
  const servers = (init.mcp_servers ?? []).map(s => `${s.name} (${s.status})`).join(', ') || '(none)';
  try {
    appendFileSync(file, [
      '## What Claude Code loaded (as it reported when the step started)',
      `- Tools: ${names(init.tools)}`,
      `- MCP servers: ${servers}`,
      `- Skills: ${names(init.skills)}`,
      `- Plugins: ${names(init.plugins)}`,
      `- Extra folders: ${names(init.additional_directories)}`,
      '',
    ].join('\n'));
  } catch {
    // the report is a convenience: the step goes on
  }
}

/**
 * Before a step on Codex or Grok: when the tool is not signed in, the owner is asked (needs-you, with the command to
 * run) and the step waits, its clock stopped, until they click "I did it" or the sign-in is found, within the longest
 * wait. Returns whether the tool is signed in.
 */
async function signInFirst(l, run, index, tool) {
  if (await signedIn(tool)) return true;
  const request = await askOwner({
    run: run.id, step: index + 1, wait: true,
    what: t('Sign in to {tool} so this step can run on it: in a terminal, run "{command}" (it opens your browser), then click "I did it". The step goes on by itself once you are signed in.', { tool: TOOL_NAMES[tool], command: LOGIN_COMMAND[tool] }),
  });
  logAction(l, { type: 'action', text: t('Waiting for you to sign in to {tool}', { tool: TOOL_NAMES[tool] }) });
  const until = Date.now() + needsSettings().maxWaitMinutes * 60_000;
  while (Date.now() < until && !l.cancelRequest && !l.pauseRequest) {
    l.heldUntil = Date.now() + 20_000;
    await new Promise(resolve => setTimeout(resolve, 10_000));
    // The owner's "I did it" counts once its undo window is over (src/needs.mjs); from then on, it can't be undone.
    const asked = run.requests?.find(r => r.id === request.id);
    const done = asked?.status === 'done' && !settlingNow(asked);
    if (await signedIn(tool)) {
      if (asked?.status === 'done') markRead(run, asked);
      else finishRequest(run.id, request.id, 'check');
      l.heldUntil = 0;
      return true;
    }
    if (done) {
      markRead(run, asked);
      break;
    }
  }
  l.heldUntil = 0;
  return false;
}

/**
 * A step's work in the working copy, for its resumption (workLines in src/resume.mjs): its commits since it first
 * started (step.attempt.head; a step from before that record, the run's since its start) and what is uncommitted.
 */
async function stepWork(dir, step, run, base, { whole = false } = {}) {
  const from = (whole ? null : step.attempt?.head) ?? run.baseCommit;
  const commits = from ? await commitsSince(dir, from, base).catch(() => []) : [];
  return { commits, pending: await pendingChanges(dir).catch(() => []), run: whole || !step.attempt?.head };
}

/**
 * The earlier session a correction goes on in (src/leads.mjs, continuesWork): its member's last step of this run
 * (continuedFrom), still warm (warmSession, on the cold rule's numbers) and brought into the folder of the account this
 * step runs on (home). Returns { index, session } or null: the step starts a new session.
 */
function warmFrom(run, index, { model, home, config, project }) {
  const i = continuedFrom(run, index, { model });
  if (i < 0) return null;
  const s = run.steps[i];
  const ended = sessionEnd(path.join(runDir(run.id), `${s.attempt?.log ?? stepFileName(i, s)}.jsonl`));
  const rule = coldRule(config, config.projects?.[run.project] ?? project);
  if (!warmSession({ rule, context: ended.context, since: ended.at ?? Date.parse(s.ended ?? '') })) return null;
  const ranOn = sessionAccount(config, { account: s.account });
  const from = s.configDir ?? (ranOn ? accountHome(ranOn, os.homedir()) : null);
  if (bringConversation(s.session, home, { from, others: knownHomes(config, os.homedir()) }).status === 'missing') return null;
  return { index: i, session: s.session };
}

/**
 * The turn of a correction going on in its member's earlier session (warmFrom): what is asked now, the commits and the
 * reports since that session ended, and the rules it keeps (src/resume.mjs, continuedSection). notes: the step's
 * notes of the moment (its branch brought up to date, a conflict...).
 */
async function continuedTurn({ run, step, index, warm, dir, base, agents, memory, notes = [] }) {
  const since = run.steps.slice(warm.index + 1, index);
  // where the step after it started: that session's end, Chiefmate's commit of what it left included
  const after = since.find(s => s.attempt?.head)?.attempt.head ?? null;
  const commits = after ? await commitsSince(dir, after, base).catch(() => null) : null;
  const role = p => (p.role === 'review' ? (p.final ? `, final review round ${p.round ?? 1}` : ', first review') : p.fix ? `, fix round ${p.fix}` : '');
  const finished = since.filter(p => p.status === 'done' || p.status === 'failed');
  const reports = finished.flatMap(p => ['', `### ${p.agent}${role(p)} (${p.status})`, fullReport(p) || p.error || '(no report)']);
  const lead = step.agent === LEAD;
  const asked = continuedLines({ run, step, lead: agents?.[LEAD], inbox: lead ? openInbox(run.project) : [] });
  if (lead) reports.push(...reviewGuidance(run, step, finished));
  const section = continuedSection({ from: warm.index + 1, asked, commits, pending: await pendingChanges(dir).catch(() => []), reports, memory, lead });
  return [section.join('\n'), ...notes].filter(Boolean).join('\n\n');
}

/** Notes the commit Chiefmate just made of what a step left uncommitted, so its resumption knows it for one. */
async function noteAuto(step, dir) {
  const sha = await headCommit(dir).catch(() => null);
  if (step?.attempt && sha) step.attempt.autos = [...(step.attempt.autos ?? []), sha].slice(-5);
}

/**
 * Brings the run's branch up to date with its base branch before a step (bringBase), as the step is then told
 * (step.freshBase). It never stops the run: what can't be done is logged.
 */
async function refreshBase(run, step, dir, project, base, log, signal) {
  try {
    const fresh = await bringBase(dir, base, { branch: run.branch, signal });
    if (!fresh) return;
    if (fresh.files) log(t("{base} moved on, but it conflicts with the run's branch ({files}): the branch stays as it was.", { base, files: clip(fresh.files.join(', '), 200) }));
    else {
      run.baseCommit = fresh.to;
      log(t("The run's branch was brought up to date with {base} ({count} new {count:commit|commits}).", { base, count: fresh.behind }));
      await installSetup(dir, project, log).catch(error => log(error.message));
    }
    step.freshBase = { ...fresh, step: true };
    saveRun(run);
  } catch (error) {
    if (error.name !== 'AbortError') log(t("Couldn't bring the run's branch up to date: {error}", { error: error.message }));
  }
}

// Only a delivery status crosses the turn boundary. A completed tool call alone
// cannot tell us whether the site applied a change.
export function browserResumeLine(result) {
  if (!result) return '';
  const status = result === 'returned' ? 'The browser tool returned a result.' : 'A browser action has an uncertain result.';
  return status + ' Check browser_tabs and the saved state on the site before continuing. Never repeat a submission on a blank tab or an uncertain result. If you cannot verify it, report the uncertainty and stop that action.';
}

async function runStep({ l, run, step, index, dir, project, config, agents, libraries, base, browser, finalReview = false }) {
  if (!agents[step.agent]) throw new Error(t('Unknown agent: {id}', { id: step.agent }));
  // The model and effort chosen for the task (--model, --effort, the team lead's plan), else the member's own. Its effort
  // is read again at each step: a change made from the app or the command line counts from the next step.
  const levels = taskLevels(run, step, { project, finalReview });
  const agent = {
    ...agents[step.agent], ...(levels.model ? { model: levels.model } : {}),
    effort: levels.effort ?? currentEffort(run.project, step.agent, agents[step.agent].effort ?? null) ?? undefined,
  };
  const previous = run.steps.filter(s => s !== step && s.status !== 'pending' && s.status !== 'skipped');
  const changes = finalReview ? await changedFiles(dir, base).catch(() => '') : '';
  const found = finalReview && noTrace(project) ? await traces(dir, base).catch(() => []) : [];
  const visits = finalReview ? crewVisits(run) : null;
  // The account and folder this step goes on: its project's in the latest settings (a switch or a move counts now).
  const { account: given, config: latest } = stepAccount(run, config, undefined, step);
  // Use the same routing as the sign-in and usage checks. A mission step reserved for Claude already has its
  // Claude account here, even when the rest of the project runs on Codex.
  const onCodexAccount = given.codex && projectAccount(latest, run.project).codex;
  const choice = finalReview ? { tool: reviewTool(run, latest) }
    : onCodexAccount ? { tool: 'codex', asked: 'codex', until: null, reason: null, task: false } : stepTool(config, agent, false, { asked: askedTool(run, step), project });
  // What the step's earlier attempts left (src/resume.mjs): where it started, its log, the commits Chiefmate made for it
  // and why it stopped. Its Claude Code conversation is on the account it ran on (before accounts, Claude Code's own),
  // in the folder recorded when it started (ranIn; a step from before that record, its account's folder now).
  const prior = step.attempt ?? null;
  const ranOn = step.tool === 'claude' ? sessionAccount(latest, { account: step.account }) : null;
  const ranIn = ranOn ? step.configDir ?? accountHome(ranOn, os.homedir()) : null;
  // Stopped with no pause at all (a crash, a power cut): it goes on in its last session while Claude Code keeps it,
  // there or in another folder Chiefmate knows (its account was moved to a folder of its own meanwhile).
  const kept = id => !!conversationFile(ranIn, id) || !!newestConversation(id, knownHomes(latest, os.homedir()));
  const cutIn = !step.paused && !prior?.retry && ranIn && step.session && kept(step.session) ? step.session : null;
  // A tool chosen for the task but not signed in here: the step runs on Claude Code (the member's own tool asks for the sign-in).
  // A step paused for an update (or cut off in its kept session) resumes on the tool it ran on.
  const resumedOn = step.paused || cutIn ? step.tool ?? null : null;
  const reader = readerSettings(latest, run, step, index);
  const unsigned = !reader && !resumedOn && choice.task && choice.tool !== 'claude' && !(await signedIn(choice.tool));
  const tool = resumedOn ?? (unsigned ? 'claude' : choice.tool);
  const codexReview = finalReview && tool === 'codex';
  if (run.fixOf) {
    if (index === 0) await prepareRepair(run, dir, config, tool === 'codex');
    else await verifyRepair(run, dir, config);
  }
  if (reader && (tool !== 'codex' || !given.codex || given.codex.standby || !toolAvailable(latest, 'codex'))) {
    throw new Error(t('The mission reader requires an active Codex account. Check the settings and resume.'));
  }
  if (reader && !step.paused) {
    delete step.readerDone;
    delete step.readerFeed;
    delete step.readerPdf;
    delete step.readerCalls;
  }
  if (codexReview && (step !== run.review || step.agent !== 'manager' || !given.codex || given.codex.standby || !toolAvailable(latest, 'codex'))) {
    throw new Error(t('Codex is unavailable for the final review. Check the project settings and the Codex account, then resume.'));
  }
  // A step that goes on with Claude Code (it began there before its project went to the Codex account, or Codex isn't
  // signed in for its task) stays on a Claude account: its project's, else the manager's.
  const account = tool === 'claude' && given.codex ? claudeAccount(latest, run.project) : given;
  const codexOwn = tool === 'codex' ? codexAccount(latest) : null;
  const { model, effort } = stepLevels(tool, agent, { levels, codex: codexOwn, config });
  // Codex reviews get the project's own access, never the manager conversation's wider view.
  const manager = step.agent === 'manager' && !codexReview;
  const cited = citedDocs(taskTexts(run, step), { config, projectId: run.project, project, manager, copy: dir });
  // The files of other projects it cites: their text, as on their main branch, in the prompt (never their folders).
  const { projectClone } = await import('./sessions.mjs');
  const attached = citedProjectFiles(taskTexts(run, step), { config, projectId: run.project, cloneOf: projectClone });
  const access = { ...stepAccess({ config, projectId: run.project, project, libraries, manager, copy: dir, cited }), attached };
  if (codexReview) restrictCodexReview(access, agent, codexOwn);
  const mcp = stepMcp(config, project, agent);
  // Playwright's browser on the project's own profile, its window named after the project and the run, and its files
  // in the run's folder outside the working copy: emptied when a step starts afresh, kept while a paused one waits and
  // for one cut off that goes on in its session (src/browsers.mjs). That folder goes to the step's arguments only, so
  // the context's folders stay comparable.
  const browserFiles = browserOutput(run.id);
  if (!step.paused && !cutIn) dropBrowserOutput(run.id, { olderThan: 2 * 86_400_000 });
  const mcpServers = browserServers(config, mcp.servers, { project: run.project, owner: `run:${run.id}`, task: run.title || run.id, output: browserFiles,
    step: tool === 'codex' ? browser : null });
  let built = null;
  try {
    built = run.builderPrompt ? writtenInstructions(run.builderPrompt) : projectInstructions(config, project, run.modules ?? []);
  } catch (error) {
    logAction(l, { type: 'action', text: t("Couldn't read the prompt builder: {error}", { error: error.message }) });
  }
  for (const a of built?.adaptations ?? []) logAction(l, { type: 'action', text: t('Prompt builder: a line of "{block}" was adapted to the crew\'s rules', { block: a.block }) });
  const op = step.gitRecovery;
  const gitRecovery = op ? `Chiefmate found an unfinished git ${op} in the working copy and aborted it before checking out the run branch: the commits are as they were, but what that ${op} had not committed yet is gone. Check the working copy (git status, git log) and redo the ${op} if it is still needed.` : '';
  // Its run was canceled while paused, then resumed: the work put aside went with the cancellation (src/queue.mjs).
  const droppedNote = step.shelfDropped ? 'This run was canceled while paused and then resumed: the work you had not committed then was deleted with the cancellation; your commits are as you left them. Check git status and git log, and redo what is missing.' : '';
  const freshNote = branchNote(step.freshBase, base);
  // A Git operation left halfway when work last stopped (run.halfway, or a step before this one): told with the
  // conflicts as they are now (a team lead, to send it back to the crew); and so are the programs a pause stopped.
  const half = await gitHalfway(dir).catch(() => null);
  const managed = run.fixOf && tool === 'codex' && !finalReview && index === 0;
  const halfNote = managed && half
    ? `Chiefmate started the merge. Resolve these files in the working copy: ${run.repair.conflicts.join(', ') || '(no file conflicts)'}. Read both sides and check the result. Do not fetch, stage, commit, abort or restart the merge. Chiefmate handles Git.`
    : halfwayNote(half, { lead: !!agent.lead });
  const programsNote = stoppedProgramsNote(step.paused?.stoppedPrograms);
  // The fix of a conflict: the files in conflict as they are now, read against the base branch of the moment.
  const clashNote = half || managed || finalReview || agent.lead ? '' : conflictNote(await fixConflicts(run, dir, { base, config }));
  const windows = tool === 'codex' ? codexWindowsSandbox(codexOwn?.configDir || undefined) : null;
  const reads = windows && !codexReadOnly(agent) ? readProject(project, base) : null;
  if (reads) {
    reads.revisions = documentedRevisions(run.project, config.projects, taskTexts(run, step));
    access.reads = reads;
  }
  const fullAccess = tool === 'codex' && codexFullAccess(agent, { finalReview, reader });
  const prompt = [stepPrompt({ run, step, project, previous, finalReview, changes, traces: found, visits, config, libraries, base, access, built, agents, tool, windows, fullAccess }), gitRecovery, droppedNote, halfNote, programsNote, afterNote(run), freshNote, clashNote].filter(Boolean).join('\n\n');
  const { tools, disallowed } = tool === 'claude' ? stepTools(agent, mcp, access) : tool === 'codex' ? codexTools(mcp, access, agent, reads) : { tools: [], disallowed: tool === 'grok' ? GROK_DENY : [] };
  const name = stepFileName(index, step);
  const contextFile = path.join(runDir(run.id), `${name}.context.md`);
  // On Codex, its MCP servers (a server's headersHelper runs now, outside the sandbox); one it can't have, told.
  const servers = tool === 'codex' ? await codexServers(mcpServers) : null;
  for (const problem of servers?.problems ?? []) logAction(l, { type: 'action', text: t('An MCP server could not go to Codex: {problem}', { problem }) });

  // The crew's scratch folder and Playwright's files stay out of git, the exclude's repeated lines dropped.
  await keepOutOfGit(dir).catch(error => logAction(l, { type: 'action', text: t("Couldn't update the working copy's local exclude: {error}", { error: error.message }) }));
  // A team lead reads and judges: whatever it changes in the working copy (through the shell) is dropped after its step.
  const before = agent.lead ? await headCommit(dir) : null;
  // Asked to pause for an update while the step was being prepared: it starts after the update, as it would now.
  if (l.pauseRequest) return { paused: true };
  // A step paused (for an update, the account's limit...) resumes its own session, with its clock and its counts; so
  // does one cut off, in the session Claude Code kept (stopped: why, when it failed or was canceled, then resumed).
  const paused = step.paused ?? (cutIn ? { session: cutIn, why: 'cut', stopped: prior?.stopped ?? null } : null);
  // The Claude account it runs on (src/accounts.mjs): its project's, now, in that account's folder now (home). A
  // session on another account (the owner moved the project, or it ran before accounts) or in the folder its account
  // had before a move has its conversation brought there, the newer copy winning; when the conversation had to move and
  // that fails, the step goes on in a new session told what it did.
  const home = account.missing ? null : accountHome(account, os.homedir());
  const brought = paused && tool === 'claude' && home ? bringConversation(paused.session, home, { from: ranIn, others: knownHomes(latest, os.homedir()) }) : null;
  const moved = !!brought && !!ranIn && !sameFolder(ranIn, home);
  const notCarried = moved && brought.status === 'missing';
  // A step that ran before and goes on in a new session is told what it did: one from before that record ran before
  // when its log holds something; one whose record was dropped (a review redone) starts afresh.
  const logFile = path.join(runDir(run.id), `${prior?.log ?? name}.jsonl`);
  const ranBefore = !!prior?.ran || (!('attempt' in step) && existsSync(logFile) && statSync(logFile).size > 0);
  // Back from a pause longer than the prompt cache lasts with a long context: going on would reread it all at the
  // price of writing it, so it starts a new session told what it did, the run's commits included (src/resume.mjs).
  const ended = paused && !notCarried && tool === 'claude' ? sessionEnd(logFile) : null;
  const cold = !!ended && ranBefore && coldResume({ rule: coldRule(latest, latest.projects?.[run.project] ?? project), context: ended.context, since: ended.at ?? Date.parse(paused.at ?? '') });
  const resumable = !!paused && !notCarried && !cold;
  // A fix the team lead asked, or its next review round, goes on in the session of its member's last step of this run
  // while that one is warm: it keeps what it read and is told only what is new (warmFrom). Not a step redone (retry).
  const warm = !paused && !ranBefore && !prior?.retry && tool === 'claude' && home && continuesWork(step)
    ? warmFrom(run, index, { model, home, config: latest, project }) : null;
  const head = prior ? prior.head : ranBefore ? null : await headCommit(dir).catch(() => null);
  step.attempt = { ...prior, at: prior?.at ?? (ranBefore ? step.started : null) ?? now(), head, log: prior?.log ?? name, autos: prior?.autos ?? [] };
  step.costActivity ??= legacyStepCosts(step);
  delete step.paused;
  // Told once: a later resume finds, and tells, an operation of its own.
  delete step.gitRecovery;
  delete step.freshBase;
  delete step.shelfDropped;
  // A step keeps the folder it starts in until it ends (configDir): its conversation is read there.
  Object.assign(step, { status: 'running', started: paused ? step.started ?? now() : now(), error: null, model, tool, effort: tool === 'claude' ? toolEffort(tool, agent.effort) : effort, levels: levels.model || levels.effort ? 'task' : 'member', promptBlocks: built?.blocks ?? null, adaptations: built?.adaptations ?? null, ...(tool === 'claude' ? { account: account.id, configDir: home } : account.codex ? { account: account.id } : {}) });
  // A sign-in or guard failure below must not inherit an earlier service
  // error and get requeued as though the network were still down.
  delete step.apiError;
  // a pass past the limits lets this step run, and only this one
  usePass(run, index);
  Object.assign(l, {
    step: index + 1, agent: step.agent, browser, started: now(), context: { used: 0, window: contextWindow(model), compactions: 0 }, actions: [], heldUntil: 0, talking: false, reply: null, session: null, talkTurn: false, talkEnded: null, halting: false, waiting: false, waitingSince: null, wake: null,
    doing: finalReview ? t('reviewing the work') : step.role === 'plan' ? t('planning the request') : t('getting started'),
  });
  if (brought?.status === 'carried') {
    const from = ranOn && ranOn.id !== account.id && sameFolder(brought.from, ranIn) ? ranOn.name : brought.from;
    logAction(l, { type: 'action', text: ranOn && ranOn.id !== account.id
      ? t("The step goes on with the Claude account {account}: its conversation was brought from {from}", { account: account.name, from })
      : t("The step's conversation was brought into the folder of the Claude account {account}, from {from}", { account: account.name, from }) });
  }
  if (notCarried) logAction(l, { type: 'action', text: t("The step's conversation could not be brought to the Claude account {account}: it goes on in a new session, told what it did", { account: account.name }) });
  // The bubble opens with who asked for the task (src/speech.mjs).
  const asked = paused ? null : askedBy(run, step);
  if (asked) addSpeech(run, { step: index + 1, agent: step.agent, ...asked });
  saveRun(run);
  if (levels.model || levels.effort) {
    logAction(l, { type: 'action', text: t('Model and effort chosen for this task: {levels}', { levels: [levels.model, levels.effort].filter(Boolean).join(', ') }) });
  }
  if (['expired', 'off', 'unknown'].includes(choice.reason)) {
    logAction(l, { type: 'action', text: t('{tool} is not available to the crew now: this step runs on Claude Code', { tool: TOOL_NAMES[choice.asked] ?? choice.asked }) });
  }
  if (unsigned) {
    logAction(l, { type: 'action', text: t('{tool} is not signed in on this computer: this step runs on Claude Code', { tool: TOOL_NAMES[choice.tool] }) });
  }
  if (tool !== 'claude' && !(await signInFirst(l, run, index, tool))) {
    // Parked (or paused) while it waited for the sign-in: the step starts again when the run resumes.
    if (l.pauseRequest && !l.cancelRequest) {
      step.status = 'pending';
      saveRun(run);
      return { paused: true };
    }
    Object.assign(step, { status: 'failed', ended: now(), error: l.cancelRequest ?? t('{tool} is not signed in on this computer.', { tool: TOOL_NAMES[tool] }) });
    saveRun(run);
    return {};
  }
  // On Codex, the rules its guard reads before each shell command (src/codexguard.mjs), written afresh at each start,
  // and the guard tried as Codex will run it: Codex lets a command through when its guard doesn't run, and its sandbox
  // on Windows leaves the network open, so a step whose guard doesn't answer as it should never starts.
  const guardFile = tool === 'codex' ? codexGuardFile(run.id, name, access, agent, reads) : null;
  if (guardFile && !(await guardWorks(guardFile, codexEnvironment(codexEnv(codexOwn))))) {
    Object.assign(step, { status: 'failed', ended: now(), error: t("Chiefmate's guard for Codex didn't answer as it should, so this step didn't start: it never runs on Codex without it. Resume the run to try again.") });
    saveRun(run);
    return {};
  }

  // The files the step writes, and the other actions after them (a shell command in full, not the logbook's clipped
  // line): one gone or unreadable at the end is probably the antivirus's.
  const writes = [];
  const commands = [];
  let seq = 0;
  // What its background commands started (a development server, a watcher), read a few seconds after each one under
  // the agent's process: a pause stops what is still running (stopPrograms), so nothing runs on meanwhile.
  const programs = new Map();
  const readings = [];
  const notePrograms = at => {
    // The agent's id, even once it ended: what it started still names it as its parent.
    const root = l.pid;
    if (!root) return;
    readings.push(new Promise(resolve => setTimeout(resolve, 5000).unref()).then(async () => {
      for (const p of startedSince(root, at - 2000, (await refreshProcesses()).list)) programs.set(`${p.pid}@${p.started}`, p);
    }).catch(() => {}));
  };
  const stopPrograms = async () => {
    await Promise.allSettled(readings);
    const stopped = await stopLeftovers([...programs.values()]).catch(() => []);
    programs.clear();
    if (!stopped.length) return null;
    logAction(l, { type: 'action', text: t('Stopped {count} {count:program|programs} the step had left running in the background, so {count:it does|they do} not run on during the pause: {list}', {
      count: stopped.length, list: clip(stopped.map(p => p.name).join(', '), 200),
    }) });
    return stopped.map(p => ({ name: p.name, command: clip(p.command, 120) }));
  };
  // Every step keeps its Claude Code session, so a message from the owner can resume it (src/talk.mjs).
  let session = resumable ? { id: paused.session, resume: true } : { id: randomUUID() };
  // The warning before the forced compaction, once past its band (src/compaction.mjs): Claude Code steps only.
  l.closing = closingState({ tool, agent, project, config });
  const common = {
    dir,
    account,
    system: agent.instructions,
    model,
    effort,
    tools,
    disallowed,
    addDirs: existsSync(browserFiles) ? [...access.addDirs, browserFiles] : access.addDirs,
    mcpServers,
    // On Codex: its MCP servers as Codex takes them (their secrets out of its command line), its guard and its sandbox,
    // or none for a crew member that edits (codexFullAccess).
    codexServers: servers,
    guardFile,
    windows,
    reads,
    readOnly: tool === 'codex' && codexReadOnly(agent),
    fullAccess,
    // For "needs-you": which run and step is asking, and where Chiefmate answers.
    // Claude Code compacts the step's context at its auto-compact window (src/claude.mjs, compactWindow).
    env: { ...(tool === 'codex' ? codexEnv(codexOwn) : {}), CHIEFMATE_RUN: run.id, CHIEFMATE_STEP: String(index + 1), CHIEFMATE_PORT: String(Number(process.env.CHIEFMATE_PORT) || config.port || 4747), ...(tool === 'claude' ? compactEnv(compactWindow({ agent, project, config })) : {}) },
    // With no trace, commits never credit Claude, whatever the installation's setting.
    attribution: config.attribution !== false && !noTrace(project),
    maxMinutes: agent.max_minutes ?? 60,
    // how the consumption ledger files its calls (src/consumption.mjs)
    spend: { purpose: stepPurpose(step, finalReview), project: run.project, area: runArea(run), run: run.id, step: index + 1, agent: step.agent },
    // waiting for the owner (needs-you --wait, or their next message in a live conversation): the clock stops
    isHeld: () => Date.now() < l.heldUntil || !!l.waiting,
    log: path.join(runDir(run.id), `${name}.jsonl`),
    onEvent: event => {
      browser.observe(event);
      takeBrowser(event, { project: run.project, owner: `run:${run.id}` });
      if (event.type === 'action') {
        seq++;
        if (event.file) writes.push({ file: path.resolve(dir, event.file), seq });
        else commands.push({ text: event.command ?? event.text, seq });
        if (event.background && PROCESSES_READABLE) notePrograms(Date.now());
      }
      followContext(l, event);
      logAction(l, event);
      if (event.doing) l.doing = event.doing;
      if (event.type === 'start' && event.session) l.session = event.session;
      // the model Claude Code runs it on, an alias resolved: a fix naming it continues this session (continuedFrom)
      if (event.type === 'start' && event.model && tool === 'claude') step.modelId = event.model;
      if (event.type === 'start' && event.init && !session.resume) appendLoaded(contextFile, event.init);
      // The first thing the agent says after the owner's message is its answer, shown next to the message; in a live
      // conversation (src/talk.mjs), all it says until it goes back to its part, as it comes.
      if (event.type === 'say' && !event.limit && (l.reply || l.talkTurn)) {
        agentSays(run, { step: index + 1, agent: step.agent, text: event.text, replyTo: l.reply });
        l.reply = null;
        saveRun(run);
      }
    },
  };
  function readerTurn(options, spec) {
    const access = openReader({
      run, step, index, config: latest, account, model, effort, spec,
      valid: () => liveOf(run.id) === l && !l.cancelRequest && !l.pauseRequest && step.status === 'running' && run.steps[index] === step,
      hasRoom: () => !checkLimits(run, latest, step),
    });
    try {
      const child = runTool('codex', {
        ...options, env: { ...options.env, ...access.env }, hideEnv: spec.feed_env,
      });
      return { ...child, promise: child.promise.finally(access.close) };
    } catch (error) {
      access.close();
      throw error;
    }
  }
  let turn = prompt;
  let spentMs = paused?.spentMs ?? 0;
  const total = paused?.total ?? { tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, turns: 0, durationMs: 0, subagents: 0 };
  let resuming = resumable;
  let continuing = false; // the first turn of a correction going on in an earlier session (warm): its context report is written
  const owner = config.owner || 'the owner';
  // The owner's messages sent while the step was stopped, or left undelivered when it stopped, go with its first turn.
  const told = ranBefore ? untoldTalk(run, index + 1) : [];
  for (const m of told) Object.assign(m, { status: 'delivered', delivered: now(), via: 'resume' });
  if (told.length) l.reply = told.at(-1).id;
  // A live conversation open with this step (src/talk.mjs; a paused task resumes for the owner's message): its first
  // turn is a turn of the conversation, so the agent answers, then waits.
  const talking = ranBefore && talkOn(run, index + 1);
  l.talkTurn = talking;
  // The first turn of a new session for a step that ran before: its prompt, then what it did, its work and its
  // conversation with the owner and the manager (src/resume.mjs), whose answers to its calls it now has.
  const freshTurn = async lostWhy => {
    if (!ranBefore) return prompt;
    const work = await stepWork(dir, step, run, base, { whole: lostWhy === 'cold' });
    const seen = readAttempt(logFile, { dir, checks: project.checks });
    const conversation = conversationLines(run, index + 1, { owner, cli: cliCommand(), skip: told.map(m => m.id) });
    markTold((run.requests ?? []).filter(r => r.step === index + 1 && r.status === 'done'));
    const section = resumeSection({ started: step.attempt.at, stopped: prior?.stopped, lost: lostWhy, work, seen, conversation, owner, auto: step.attempt.autos });
    const interrupted = takeInterrupt(run, index + 1);
    return [prompt, section.join('\n').trim(), interrupted ? interruptLine(interrupted, owner) : '', told.length ? ownerTurn(told, config, { live: talking }) : talking ? stillTalking(config) : ''].filter(Boolean).join('\n\n');
  };
  if (resumable) {
    // The owner's answers to its calls it never heard (given after its wait ended, or while it was stopped) go along,
    // as decisions taken, with its work in the working copy as it is now.
    const skip = [paused.request, ...told.map(m => m.request)].filter(Boolean);
    const unheard = unheardAnswers(run, index + 1, skip).filter(r => !settlingNow(r));
    markTold([...unheard, ...(run.requests ?? []).filter(r => skip.includes(r.id) && r.status === 'done')]);
    const interrupted = takeInterrupt(run, index + 1);
    const notes = [...(programsNote ? [programsNote] : []), ...(interrupted ? [interruptLine(interrupted, owner)] : []), ...decisionLines(unheard, owner), 'Your work in the working copy now:', ...workLines(await stepWork(dir, step, run, base), { auto: step.attempt.autos })];
    turn = updatedTurn(told, config, paused.why ?? 'update', [gitRecovery, droppedNote, halfNote, freshNote, clashNote].filter(Boolean).join(' '), pauseAbout(run, paused), notes, { halfway: !!paused.halfway, live: talking });
    addSpeech(run, { step: index + 1, agent: step.agent, by: 'auto', state: 'working', text: t("I'm back from the pause and going on where I stopped.") });
    logAction(l, { type: 'action', text: (paused.why ?? 'update') === 'update' ? t('Chiefmate was updated: the agent goes on in the same session') : t('Back from the pause: the agent goes on in the same session') });
  } else if (ranBefore) {
    turn = await freshTurn(notCarried ? 'carry' : cold ? 'cold' : prior?.retry ? 'retry' : null);
    if (cold) logAction(l, { type: 'action', text: t('Back after a long pause with a long context ({tokens} tokens): a new session, told what the step did, costs less than rereading it all', { tokens: formatNumber(ended.context) }) });
    addSpeech(run, { step: index + 1, agent: step.agent, by: 'auto', state: 'working', text: t("I'm back, in a new session, with a summary of what I had done; going on where I stopped.") });
    logAction(l, { type: 'action', text: t('The step goes on in a new session, told what it did before') });
  } else if (warm) {
    const notes = [gitRecovery, droppedNote, halfNote, afterNote(run), freshNote, clashNote];
    turn = await continuedTurn({ run, step, index, warm, dir, base, agents, memory: !!memoryKeeper(config, run, step, finalReview), notes });
    session = { id: warm.session, resume: true };
    resuming = continuing = true;
    step.resumed = { step: warm.index + 1, session: warm.session };
    logAction(l, { type: 'action', text: t('Continued the session of step {n}: the agent already has its context and gets only what is new', { n: warm.index + 1 }) });
  }
  let r;
  let pausedNow = false;
  let previousBrowser = paused?.browserResult;
  l.talking = true;
  for (;;) {
    if (previousBrowser) turn = browserResumeLine(previousBrowser) + '\n\n' + turn;
    const costStarted = now();
    // This attempt runs now: a later one knows it ran (src/resume.mjs) and, cut off, goes on in its session (cutIn).
    delete step.attempt.stopped;
    delete step.attempt.retry;
    Object.assign(step.attempt, { ran: true, log: name });
    if (tool === 'claude') step.session = session.id;
    saveRun(run);
    // Claude Code's process stays alive between turns: a message reaches the agent with its browser and its commands in
    // the background still running (liveTurn).
    const proc = tool === 'claude' ? runClaude({ ...common, prompt: turn, session, spentMs, nextTurn: ended => liveTurn(run, index + 1, l, ended, { config }) })
      : reader ? readerTurn({ ...common, prompt: turn, session, spentMs }, reader)
      : codexReview ? runReviewTurn(run, { ...common, prompt: turn, session, spentMs })
        : runTool(tool, { ...common, prompt: turn, session, spentMs });
    if (!session.resume || continuing) {
      continuing = false;
      try {
        writeFileSync(contextFile, contextReport({ run, step, index, agent, dir, model, prompt: turn, tools, disallowed, access, mcp, built, args: proc.args, tool, browserFiles: common.addDirs.includes(browserFiles) ? browserFiles : null, compact: Number(common.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW) || null, warn: l.closing?.warn ?? null }));
      } catch (error) {
        logAction(l, { type: 'action', text: t("Couldn't write the context report: {error}", { error: error.message }) });
      }
    }
    l.process = { cancel: proc.cancel, interrupt: proc.interrupt, deliver: proc.deliver, halt: proc.halt };
    l.pid = proc.pid; // the agent's process: its memory counts for the project, and it is never stopped from the Projects section
    // Canceled while the step was being prepared (or between two turns): stop the agent that just started.
    if (l.cancelRequest) proc.cancel(l.cancelRequest);
    r = await proc.promise;
    previousBrowser = r.browserResult ?? previousBrowser;
    l.process = null;
    l.pid = null;
    // what the step took of the Codex account's plan, as Codex reported it in its session (src/codexaccount.mjs)
    if (codexOwn) refreshCodexUsage(codexOwn);
    const activity = costActivity(r, tool, costStarted, now(), r.durationMs || (r.spentMs ?? spentMs) - spentMs);
    if (activity.durationMs || activity.tokens) {
      step.costActivity.push(activity);
      try {
        saveRun(run);
      } catch (error) {
        console.error('Recording step costs:', error.message);
      }
    }
    spentMs = r.spentMs ?? spentMs;
    for (const k of Object.keys(total.tokens)) total.tokens[k] += r.tokens?.[k] ?? 0;
    total.turns += r.turns ?? 0;
    total.durationMs += r.durationMs ?? 0;
    total.subagents += r.subagents ?? 0;
    // The session paused for an update is gone (or never started): the step goes on in a new one, told what it did.
    if (resuming && !r.ok && !r.canceled && !r.interrupted && !r.turns && !r.text && !l.cancelRequest && !limitHit(r, account)) {
      resuming = false;
      session = { id: randomUUID() };
      turn = await freshTurn('resume');
      // A correction that could not go on in the earlier session (warm) starts with its whole prompt.
      const lost = step.resumed;
      delete step.resumed;
      logAction(l, { type: 'action', text: lost
        ? t('The session of step {n} could not be continued: the step starts in a new session', { n: lost.step })
        : t("The step's session could not be resumed: it goes on in a new session, told what it did") });
      continue;
    }
    resuming = false;
    // Paused for an update of Chiefmate: the session is kept, and the step resumes it after the update (the owner's
    // messages not delivered yet go along then).
    // So is one in the middle of a live conversation (src/talk.mjs): its last answer is not the step's report.
    if (l.pauseRequest && !l.cancelRequest && !r.canceled && (r.interrupted || pendingTalk(run, index + 1).length || l.talkTurn)) {
      pausedNow = true;
      l.talking = false;
      break;
    }
    // Messages the owner sent meanwhile: resume the same session with them as the next turn. Checked and closed with
    // no wait in between, so a message sent at the very end is never left behind.
    const messages = pendingTalk(run, index + 1);
    if (!messages.length) {
      // The process ended in the middle of a live conversation (it stopped while the agent waited): the step waits for
      // the owner here, then resumes the same session with their message, or goes back to its part.
      if (l.talkTurn && !l.cancelRequest && !r.canceled && !limitHit(r, account) && (r.ok || r.interrupted)) {
        const next = await liveTurn(run, index + 1, l, {}, { config });
        if (next) {
          session = { id: r.session ?? l.session ?? session.id, resume: true };
          turn = next;
          continue;
        }
        if (l.pauseRequest && !l.cancelRequest) {
          pausedNow = true;
          l.talking = false;
          break;
        }
        r = { ...r, ok: false, canceled: true, error: l.cancelRequest ?? r.error };
      }
      l.talking = false;
      break;
    }
    if (l.cancelRequest || r.canceled || limitHit(r, account) || (!r.ok && !r.interrupted)) {
      l.talking = false;
      for (const m of messages) Object.assign(m, { status: 'undelivered' });
      saveRun(run);
      break;
    }
    for (const m of messages) Object.assign(m, { status: 'delivered', delivered: now(), via: 'resume' });
    l.reply = messages.at(-1).id;
    l.talkTurn = talkOn(run, index + 1);
    l.halting = false;
    session = { id: r.session ?? l.session ?? session.id, resume: true };
    turn = ownerTurn(messages, config, { live: l.talkTurn, interrupted: takeInterrupt(run, index + 1) });
    logAction(l, { type: 'action', text: t('Your message was delivered: the agent goes on in the same session') });
    saveRun(run);
  }
  l.reply = null;
  // Why this attempt stopped, for a new session after it (src/resume.mjs); none when it is cut off with no pause.
  const stopped = (why, error = null) => (step.attempt.stopped = { why, at: now(), ...(error ? { error: clip(error, 300) } : {}) });
  if (pausedNow) {
    const stoppedPrograms = await stopPrograms();
    Object.assign(step, { status: 'pending', paused: {
      session: r.session ?? l.session ?? session.id, spentMs, total, at: now(), why: l.pauseRequest, ...(l.pauseRequest === 'park' ? { request: run.parked?.request ?? null } : {}),
      ...(previousBrowser ? { browserResult: previousBrowser } : {}),
      ...(stoppedPrograms ? { stoppedPrograms } : {}),
    } });
    stopped(l.pauseRequest);
    addSpeech(run, { step: index + 1, agent: step.agent, by: 'auto', state: 'waiting', text: pausedLine(l.pauseRequest) });
    logAction(l, { type: 'action', text: l.pauseRequest === 'update' ? t('Paused for the update: the step resumes in the same session afterwards') : t('Paused: the step resumes in the same session afterwards') });
    saveRun(run);
    return { paused: true };
  }
  Object.assign(r, total);

  const waitUntil = limitHit(r, account);
  // A file the step wrote is gone or can't be read: probably quarantined by the antivirus. Nothing is committed (its
  // absence would be), the project's queue waits, and the step resumes in the same session once the file is back.
  const quarantined = async lost => {
    logAction(l, { type: 'action', text: quarantineLine(lost) });
    holdForQuarantine({ project: run.project, file: lost.file, state: lost.state, run: run.id, step: index + 1, agent: step.agent, title: run.title });
    const stoppedPrograms = await stopPrograms();
    Object.assign(step, { status: 'pending', ended: null, paused: {
      session: r.session ?? l.session ?? session.id, spentMs, total, at: now(), why: 'quarantine', file: lost.file, ...(stoppedPrograms ? { stoppedPrograms } : {}),
    } });
    stopped('quarantine');
    addSpeech(run, { step: index + 1, agent: step.agent, by: 'auto', state: 'waiting', text: pausedLine('quarantine') });
    l.pauseRequest = 'quarantine';
    saveRun(run);
    return { paused: true };
  };
  const cleared = file => logAction(l, { type: 'action', text: clearedLine(file) });
  const lost = !waitUntil && !l.cancelRequest && !r.canceled ? await lostFile(writtenSuspects(writes, commands, dir), { cleared }).catch(() => null) : null;
  if (lost) return quarantined(lost);
  // What a crew member said of its memory at the end of its last message (src/memory.mjs): put in its drawers once its
  // step is done, and never left in its report.
  let said = r.text || '';
  const keeper = memoryKeeper(config, run, step, finalReview);
  if (keeper) {
    const taken = takeMemoryBlock(said);
    said = taken.report;
    if (taken.memory && r.ok && !waitUntil) {
      try {
        step.agentMemory = applyMemory(config, { key: keeper, projectId: run.project, body: taken.memory, by: agent.name ?? step.agent });
        const changes = memoryChangeWords(step.agentMemory);
        logAction(l, { type: 'action', text: changes ? t('{agent} updated its memory: {changes}', { agent: t(agent.name ?? step.agent), changes }) : t('{agent} sent its memory: nothing new in it', { agent: t(agent.name ?? step.agent) }) });
      } catch (error) {
        logAction(l, { type: 'action', text: t("Couldn't save the agent's memory: {error}", { error: error.message }) });
      }
    }
  }
  // The final summary at the top of the report is kept apart (step.outcome): the app shows it first, the rest folded.
  const reportLang = finalReview || step.final ? project.language || config.language || 'en' : config.language || 'en';
  const { outcome, rest } = parseOutcome(said, [reportLang, config.language]);
  if (reader && r.ok && !waitUntil && reader.required.some(name => !step.readerDone?.includes(name))) {
    r.ok = false;
    r.error = t('The mission did not confirm all required reader operations. Check the results and resume.');
  }
  if (codexReview && r.ok && !waitUntil && verdictIn(rest)?.by !== 'manager') {
    r.ok = false;
    r.error = t('Codex finished without a manager verdict. Resume to repeat the review.');
  }
  Object.assign(step, {
    status: waitUntil ? 'pending' : r.ok ? 'done' : 'failed', ended: waitUntil ? null : now(), tokens: r.tokens, turns: r.turns,
    durationMs: r.durationMs, report: rest + talkSection(run, index + 1, id => t(agents[id]?.name ?? id), config) + consultSection(run, index + 1), error: r.error ?? null, subagents: r.subagents, actions: l.actions.length,
    context: r.context ? { ...r.context, compactions: l.context?.compactions ?? r.context.compactions, ...(l.context?.manual ? { manual: l.context.manual } : {}) } : null,
    outcome: outcome ? { ...outcome, lang: reportLang } : null,
  });
  // Ended by an error of the API (no connection, the service failing), not by the agent: the run stops after it (stopAfterStep).
  const apiError = !waitUntil && !r.ok && !r.canceled && !r.interrupted && !l.cancelRequest ? stepApiError(r) : null;
  if (apiError) step.apiError = apiError;
  else delete step.apiError;
  // The step is over: a live conversation still open with it ends, said in the app and to the manager (src/talk.mjs).
  if (!waitUntil && talkOn(run, index + 1)) endTalk(run.id, 'ended', { config });
  // Cut by the account's usage limit: the session is kept, and the step resumes it once the account has room again.
  if (waitUntil) {
    const stoppedPrograms = await stopPrograms();
    step.paused = { session: r.session ?? l.session ?? session.id, spentMs, total, at: now(), why: 'limit', ...(stoppedPrograms ? { stoppedPrograms } : {}) };
    stopped('limit', r.error);
  } else stopped(step.status === 'done' ? 'done' : l.cancelRequest || r.canceled ? 'canceled' : 'failed', step.error);
  addSpeech(run, { step: index + 1, agent: step.agent, by: 'auto', ...endLine(step, waitUntil) });
  if (r.context?.used) {
    logAction(l, { type: 'action', text: t('Context at the end of the step: {used} of {window} tokens ({percent}), {count} {count:compaction|compactions}', {
      used: formatNumber(r.context.used), window: formatNumber(r.context.window), percent: formatPercent(r.context.used / r.context.window), count: step.context.compactions,
    }) });
  }
  if (before) {
    // A copy the crew left in the middle of a Git operation is not the lead's work: it stays as it is.
    await endLeadStep({ run, dir, before, startedHalfway: half, log: text => logAction(l, { type: 'action', text }) })
      .catch(e => (step.error = `${step.error ?? ''} Discard: ${e.message}`.trim(), false));
  } else {
    // A commit refused over a file the antivirus probably took: the step waits for it, as above. A step that finished
    // concludes a merge whose conflicts it resolved but forgot to commit; one cut or paused never does.
    let blocked = null;
    const message = noTrace(project) ? ((codexReview || managed) && namesChiefmate(run.title) ? 'Update project files' : run.title)
      : codexReview ? 'Chiefmate: manager review' : `Chiefmate: ${t(agent.name)} (${run.title})`;
    if (managed && half && step.status === 'done') {
      try {
        await stageRepair(run, dir);
      } catch (error) {
        Object.assign(step, { status: 'failed', error: error.message });
      }
    }
    const committed = await commitPending(dir, message, { concludeMerge: step.status === 'done' }).catch(async e => {
      blocked = await quarantinedBy(e, dir, { cleared }).catch(() => null);
      if (!blocked) step.error = `${step.error ?? ''} Commit: ${e.message}`.trim();
      if ((reader || codexReview || run.fixOf) && !blocked && !waitUntil) step.status = 'failed';
    });
    if (committed) await noteAuto(step, dir);
    if (blocked && !waitUntil) return quarantined(blocked);
    // In the middle of a merge, a rebase or a cherry-pick, or with files in conflict: nothing was committed (the commit
    // would conclude it, conflict markers and all), and the run keeps the copy as it is until it resumes (holdsCopy).
    const unfinished = await keepHalfway(run, dir, waitUntil ? step : null, text => logAction(l, { type: 'action', text }));
    if ((reader || codexReview || run.fixOf) && step.status === 'done' && (unfinished || (await pendingChanges(dir)).length)) {
      step.status = 'failed';
      step.error = run.fixOf ? t('Conflict repair stopped. Check the unresolved files in the working copy before resuming. Nothing was delivered.')
        : reader ? t('The mission left uncommitted changes. Check the working copy and resume.') : t('The review left changes outside the commit. Check the working copy and resume.');
    }
  }
  if (run.fixOf && (finalReview || step.final) && step.status === 'done') step.repairHead = await headCommit(dir);
  // The pages the browser saved go with the step; one cut by the account's limit keeps them for its session.
  if (!waitUntil) dropBrowserOutput(run.id);
  saveRun(run);
  return { waitUntil };
}

/** The pull request's text, in the project's language (lang). */
function pullRequestBody(run, checks, agents, lang) {
  const labels = { pending: t('Pending', {}, lang), running: t('Running', {}, lang), done: t('Done', {}, lang), failed: t('Failed', {}, lang), skipped: t('Skipped', {}, lang) };
  const name = id => t(agents[id]?.name ?? id, {}, lang);
  // The final review's report; in a delegated review, the team lead's approving one (src/leads.mjs).
  const main = (finalStep(run) ?? run.review)?.report || run.steps.map(s => `## ${name(s.agent)}\n\n${fullReport(s) || s.error || t('(no report)', {}, lang)}`).join('\n\n');
  // The same final summary the app shows opens the text; the review's report follows (without its own copy of it).
  const summary = run.prOutcome ? outcomeMarkdown(run.prOutcome, run.prOutcome.lang ?? lang) : '';
  const table = stepsOf(run).map(s => `| ${name(s.agent)} | ${labels[s.status] ?? s.status} | ${formatDuration(s.durationMs)} | ${s.turns ?? ''} | ${'effort' in s ? s.effort ?? t('default', {}, lang) : ''} |`);
  const efforts = runEffortChanges(run).map(e => `- ${effortChangeLine(e)}`);
  const checkList = checks.map(c => `- ${c.ok ? '✅' : '❌'} \`${c.command}\``);
  return [
    ...(summary ? [summary, '', `### ${t('Full report', {}, lang)}`, ''] : []),
    main, '', '---', '',
    `### ${t('Done by Chiefmate', {}, lang)}`, '',
    `| ${t('Step', {}, lang)} | ${t('Status', {}, lang)} | ${t('Time', {}, lang)} | ${t('Turns', {}, lang)} | ${t('Effort', {}, lang)} |`, '|---|---|---|---|---|', ...table, '',
    ...(efforts.length ? [`**${t('Effort changed during the run:', {}, lang)}**`, ...efforts, ''] : []),
    `**${t('Checks after the review:', {}, lang)}**`, ...(checkList.length ? checkList : [`- ${t('(none)', {}, lang)}`]), '',
    t('Run `{id}`.', { id: run.id }, lang),
  ].join('\n');
}

/** The crew's own names (the part before a role in parentheses, "Vicente (Gerente-geral)") and the owner's title. */
export const traceNames = (agents, config) => [...Object.values(agents ?? {}).map(a => String(a?.name ?? '').replace(/\s*\(.*$/, '')), config?.owner ?? '']
  .map(n => n.trim()).filter(n => n.length >= 3);

/**
 * The title and text a pull request of a project with no trace shows on GitHub, in the project's language (lang): what
 * was done and what changes (its final summary) and the checks run. Never the crew's reports, the review's verdict,
 * the steps, what the owner is asked nor the run's id; a line that still names Chiefmate, credits Claude or names one
 * of names (traceNames) is left out. The whole text (pullRequestBody) stays in the run's folder, for the app.
 */
export function publicPullRequest(run, checks, names, lang) {
  const list = [...new Set(names ?? [])].map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const named = list.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.join('|')})(?![\\p{L}\\p{N}])`, 'iu') : null;
  const clean = text => !!String(text ?? '').trim() && !namesChiefmate(text) && !named?.test(String(text));
  const outcome = run.prOutcome;
  const done = (outcome?.done ?? []).filter(clean).map(d => `- ${d}`);
  const change = clean(outcome?.change) ? outcome.change : '';
  const checkList = (checks ?? []).filter(c => clean(c.command)).map(c => `- ${c.ok ? '✅' : '❌'} \`${c.command}\``);
  const title = [outcome?.title, run.title].find(clean) ?? run.branch;
  const body = [
    ...(done.length ? [`### ${outcomeLabels(lang).done}`, ...done, ''] : []),
    ...(change ? [`### ${t('What changes', {}, lang)}`, change, ''] : []),
    ...(checkList.length ? [`### ${t('Checks', {}, lang)}`, ...checkList] : []),
  ].join('\n').trim();
  return { title, body: body || title };
}

/**
 * The lead's answers to its crew's messages and defects (src/leads.mjs, applyAnswers): a defect it answered is closed
 * with its answer (it was not one of Chiefmate's, or it is settled), unless it left the lead meanwhile (reported from
 * outside the crew too, src/defects.mjs); what it passes on reaches the manager, a defect as the manager's own
 * ("defect" news), a message as "lead_forward" news, never as a message of the owner's.
 */
function settleAnswers(run, answers, leadName, log) {
  const { answered, forwarded } = applyAnswers(run.project, answers, { run: run.id });
  const held = new Set(openDefects().filter(d => d.held?.project === run.project).map(d => d.id));
  for (const x of answered) {
    if (x.kind !== 'defect' || !held.has(x.defect)) continue;
    try {
      closeDefect(x.defect, `${leadName}: ${x.answer}`, 'lead');
    } catch {
      // closed meanwhile
    }
  }
  for (const x of forwarded) {
    if (x.kind === 'defect' && x.defect != null) releaseDefect(x.defect, { note: x.forward, lead: leadName });
    else reportEvent('lead_forward', `The team lead ${leadName} of project ${run.project} passes on a message its crew wrote to you, for you to decide: "${clip(x.forward, 400)}". The message (#${x.id}, ${formatDateTime(x.at)}, by ${senderLabel(x.sender)}): ${clip(x.text, 1200)}`);
  }
  if (answered.length || forwarded.length) {
    log(t('{lead} answered {answered} {answered:message|messages} from the crew and passed {forwarded} on to the manager', { lead: t(leadName), answered: answered.length, forwarded: forwarded.length }));
  }
}

/** Why the manager reviews a run its team lead reviewed first (ESCALATIONS in src/leads.mjs), in the owner's words. */
export function escalationText(why, lang) {
  return {
    lead: t('the team lead asked for it', {}, lang), checks: t("the project's checks failed", {}, lang), rounds: t('{count} rounds of fixes were not enough', { count: MAX_ROUNDS }, lang),
    level: t('the run is no longer level 1', {}, lang), failed: t("the team lead's review failed", {}, lang), unclear: t("the team lead's review gave no clear decision", {}, lang),
  }[why] ?? why;
}

/**
 * After a step of the team lead: the project memory it returned is saved (and taken out of its report); its plan
 * puts the crew's tasks in the run; its first review becomes the opinion the manager reads in the final review, and its
 * final review (delegated review, src/leads.mjs) approves the run, sends it back to the crew or escalates it to the
 * manager. Everything it decided stays in the run (run.lead) and in the logbook. canceled: the run is being canceled,
 * so a final review cut short decides nothing.
 */
function afterLead(run, step, agents, log, canceled = false) {
  const name = t(agents[LEAD]?.name ?? LEAD);
  if (step.status === 'done') {
    const { memory, report } = takeMemory(step.report);
    if (memory) {
      try {
        saveMemory(run.project, memory);
        step.report = report;
        step.memory = true;
        log(t('{lead} updated the project memory', { lead: name }));
      } catch (error) {
        log(t("Couldn't save the project memory: {error}", { error: error.message }));
      }
    }
    // What its crew wrote to the manager (src/leads.mjs, the inbox): answered here, or passed on to the manager.
    const taken = takeAnswers(step.report);
    step.report = taken.report;
    if (taken.answers.length && !canceled) settleAnswers(run, taken.answers, agents[LEAD]?.name ?? LEAD, log);
  }
  if (step.role === 'plan') {
    const plan = applyPlan(run, step, agents);
    log(plan.tasks.length
      ? t('{lead} planned {count} {count:task|tasks}: {list}', { lead: name, count: plan.tasks.length, list: plan.tasks.map(x => t(agents[x.agent]?.name ?? x.agent)).join(', ') })
      : t('{lead} planned no task: {note}', { lead: name, note: plan.note || plan.error || t('no reason given') }));
    if (plan.dropped.length) log(t('{lead} left out of the plan: {list}', { lead: name, list: plan.dropped.join('; ') }));
  } else if (step.role === 'review' && step.final) {
    if (canceled) return saveRun(run);
    const { decision, why, fixes } = applyReview(run, step, agents);
    const round = step.round ?? 1;
    if (decision === 'approve') log(t("{lead} approved the work in its final review (round {round}): the project's checks run before it comes to you", { lead: name, round }));
    else if (!why) log(t('{lead} sent the work back to the crew (round {round}): {list}', { lead: name, round, list: fixes.map(x => t(agents[x.agent]?.name ?? x.agent)).join(', ') }));
    else log(t('{lead} handed the final review to the manager: {why}', { lead: name, why: escalationText(why) }));
  } else if (step.role === 'review' && step.status === 'done') {
    run.lead = { ...run.lead, opinion: step.report, opinionAt: now() };
    log(t('{lead} wrote its opinion for the final review', { lead: name }));
  }
  saveRun(run);
}

/**
 * A run's final summary, once it ends: run.outcome in the owner's language (the app, the notifications, the manager)
 * and run.prOutcome for the pull request (the final review's own, else the quick model's, in the project's language).
 * Without the quick model, the steps' own summaries are put together.
 */
async function settleOutcome(run, config, prLang) {
  const ownerLang = config.language || 'en';
  const steps = stepsOf(run).filter(s => !['pending', 'skipped'].includes(s.status) && s.agent !== LEAD);
  // The final review's summary; in a delegated review, the team lead's approving one.
  const review = (finalStep(run) ?? run.review)?.outcome ?? null;
  let owner = review?.lang === ownerLang ? review : null;
  let pr = null;
  if (!owner) {
    const made = await generateOutcome({ run, steps, config, prLang }).catch(() => null);
    if (made) [owner, pr] = [{ ...made.owner, lang: ownerLang }, made.pr ? { ...made.pr, lang: prLang } : null];
  }
  const merged = owner ? null : mergeOutcomes(steps.filter(s => s.outcome?.lang === ownerLang));
  run.outcome = owner ?? (merged ? { ...merged, lang: ownerLang } : null);
  run.prOutcome = review ?? pr ?? run.outcome;
}

const outcomeTried = new Set(); // one try per end of a run: its id and when it ended

/**
 * The final summary of a run that ended without one (an older run, or one that failed or was canceled), generated in
 * the background when the app opens it. Returns the call going on, or null.
 */
export function outcomeLater(id) {
  const run = readRun(id);
  if (!run || run.outcome || live.has(id) || !runEnded(run)) return null;
  const end = `${id} ${run.ended}`;
  if (outcomeTried.has(end)) return null;
  outcomeTried.add(end);
  const config = loadConfig();
  return settleOutcome(run, config, config.projects?.[run.project]?.language || config.language || 'en')
    .then(() => {
      const fresh = readRun(id);
      // Resumed meanwhile: the summary is of an attempt already over.
      if (fresh && runEnded(fresh) && fresh.ended === run.ended && run.outcome && !fresh.outcome) saveRun(Object.assign(fresh, { outcome: run.outcome, prOutcome: run.prOutcome }));
    })
    .catch(error => console.error('Final summary:', error.message));
}

/** A run for the manager's news: its short title, its summary and, once it ended, its final summary. */
export function aboutRun(run) {
  const o = runEnded(run) ? run.outcome : null;
  const outcome = o ? ` [final summary: done: ${o.done.join('; ') || '-'}; what changes: ${o.change || '-'}; needs the owner: ${o.needs || 'no'}]` : '';
  return `Run ${run.id} "${run.title}" (project ${run.project}${run.summary ? `; ${run.summary}` : ''})${outcome}`;
}

// The fix of a conflict whose work the owner already approved (src/merge.mjs, queueFix): the manager merges it.
const approvedLine = run => (run.ownerApproved
  ? ` The owner already approved this work: their Approve of run ${run.ownerApproved.run} failed on a conflict at ${formatDateTime(run.ownerApproved.at)}, and this run is its fix. Unless its final review (yours, or its team lead's in a delegated review) advised against it, merge it yourself now with node src/cli.mjs merge ${run.id} --yes, then tell the owner in one line.`
  : '');

/**
 * Whether a run's end asks nothing of the manager now, so its news waits for the digest (src/news.mjs): no failed
 * check, nothing the final summary asks of the owner, not a fix the owner already approved, and either no changes or
 * a level 1 review delegated to its team lead.
 */
export function routineEnd(run, { changes = true, failed = 0 } = {}) {
  const needs = String(run.outcome?.needs ?? '').trim();
  if (run.ownerApproved || failed || (needs && !/^(n[aã]o|no|none|nothing|nada)\b/i.test(needs))) return false;
  return !changes || !!reviewedBy(run)?.delegated;
}

/**
 * For the manager's news of a run delivered: who reviewed it. In a delegated review (src/leads.mjs), the team lead's
 * verdict is all the manager gets, to decide the merge; after an escalation, why the manager reviewed it. body: the
 * text that goes to the owner.
 */
export function reviewNews(run, body, leadName = 'the team lead') {
  const by = reviewedBy(run);
  if (by?.delegated) {
    const verdict = verdictIn(body);
    return ` Reviewed by the team lead ${leadName} in a delegated review (level 1, ${by.rounds} review round(s)${returnsLine(run)}); you did not review it. ${verdict ? `Its verdict: ${clip(verdict.text, 900)}` : 'It wrote no verdict section.'} Decide on its merge from this verdict, as after your own reviews.`;
  }
  if (by?.why) return ` You reviewed it after its team lead's final review because ${ESCALATIONS[by.why] ?? by.why}.`;
  return '';
}

const returnsLine = run => {
  const fixes = (run.steps ?? []).filter(s => s.fix && s.status === 'done').length;
  return fixes ? `, ${fixes} fix(es) by the crew` : '';
};

/**
 * The final files a run left in its scratch folder (.tmp/ of its copy, when the copy's marker names it, and what was
 * kept aside of it), copied to its own folder (src/artifacts.mjs) before anything cleans the copy: its record lists
 * them (run.artifacts), its log says where they are and what was left out. Whether anything is kept. Never throws.
 */
export function keepFinalFiles(run, log = () => {}, { copy = runCopy(run), store = scratchStore(run.project), to = artifactsDir(run.id) } = {}) {
  try {
    const sources = [scratchOwner(copy) === run.id ? path.join(copy, SCRATCH) : null, keptScratch(store, run.id)].filter(Boolean);
    const kept = keepArtifacts({ sources, to });
    for (const line of artifactsLines(kept)) log(line);
    if (!kept.files.length && !kept.skipped.length) return false;
    run.artifacts = artifactsRecord(kept);
    return true;
  } catch (error) {
    log(t("Couldn't keep the final files left in .tmp/: {error}", { error: error.message }));
    return false;
  }
}

/**
 * Before the kept scratch of another run is dropped (pruneScratch): its final files copied to its own folder, its record
 * updated when it has ended. False when that failed, so the scratch stays for the next try.
 */
function keepBeforeDrop(log) {
  return (id, folder) => {
    try {
      const other = readRun(id);
      if (!other) return true;
      const kept = keepArtifacts({ sources: [folder], to: artifactsDir(id) });
      if (kept.failed.length) return false;
      if (kept.files.length || kept.skipped.length) {
        log(t('Before its scratch folder was dropped, the final files of run {id} were kept in {path}.', { id, path: kept.dir }));
        if (runEnded(other)) saveRun(Object.assign(other, { artifacts: artifactsRecord(kept) }));
      }
      return true;
    } catch (error) {
      log(t("Couldn't keep the final files of run {id}: {error}", { id, error: error.message }));
      return false;
    }
  };
}

// The manager's news on a run's kept files (keepFinalFiles).
const keptNews = run => (run.artifacts?.count ? ` Final files left in .tmp/ kept in ${run.artifacts.dir} (${run.artifacts.count}${run.artifacts.skippedCount ? `; ${run.artifacts.skippedCount} over the ${run.artifacts.limitMb} MB limit not kept` : ''}).` : '');

/** Runs (or resumes) a run until the end, a pause for a limit, or a cancellation. */
export async function execute(run, { front = false } = {}) {
  const config = loadConfig();
  // A member deactivated after the run was queued still does its steps: it only takes no new work.
  const agents = projectCrew(config, run.project, undefined, { inactive: true });
  const project = config.projects?.[run.project];
  const prLang = project?.language || config.language || 'en';
  if (live.has(run.id)) throw new Error(`Run ${run.id} is already going on.`);
  // A run paused in the middle of its work keeps the working copy: this one waits in the queue (the queue's own check
  // in pickNext, repeated here). So does a parked run that left the copy to the project's next run (see holdsCopy).
  const released = !!run.parked?.committed && !run.shelf;
  // Resuming a copy it kept (as holdsCopy): an unmarked .tmp/ there is its own (a copy from before the scratch marker).
  const adoptScratch = !!run.prepared && !released && !!(run.shelf || run.resumeFirst);
  const holder = run.prepared && !released && !inFront(run) ? null : copyHolder(run);
  // A parallel front (src/fronts.mjs) works in a copy of its own when the project's is taken (the queue's frontsFor,
  // checked again here): never in the copy of a run going on or kept by a paused one.
  const busy = [...live.values()].some(x => x.run !== run.id && x.project === run.project && !x.front);
  const own = inFront(run) || front || ((busy || !!holder) && !(run.prepared && !released) && mayJoin(run, config));
  if (holder && !own) {
    run.note = t('Waits for the paused run {id}, which keeps the working copy.', { id: holder.id });
    saveRun(run);
    return;
  }
  Object.assign(run, described.get(run.id) ?? {});
  const l = {
    run: run.id, title: run.title, summary: run.summary ?? null, doing: t('preparing the working copy'), project: run.project, step: null, agent: null, started: now(), since: now(), pid: null, context: null, actions: [],
    heldUntil: 0, memory: run, process: null, cancelRequest: null, preparing: null, front: own,
  };
  live.set(run.id, l);
  // Back from a wait for the AI service (networkWaitNext): it goes on only once the service answers, else it waits longer
  // without touching its copy. It is in `live` meanwhile, so the queue never starts it twice. After a day of it, the step
  // runs once more and the run stops as stopAfterStep says. A cancel or a pause asked meanwhile (cancel() and pauseLive()
  // find the run in `live`) is never turned into another wait: the run goes on below, where the try's first lines take it.
  let networkBefore = run.networkWait ?? null;
  let probed = false; // the service answered the connection: a step that fails again counts as "reached"
  if (networkBefore && networkWaitNext(networkBefore)) {
    l.doing = t('checking the connection to the AI service');
    const tool = stepsOf(run).find(s => s.status === 'pending')?.tool ?? 'claude';
    probed = await connection.probe(tool).catch(() => false);
    if (!probed && !l.cancelRequest && !l.pauseRequest) {
      const next = networkWaitNext(networkBefore);
      live.delete(run.id);
      Object.assign(run, { status: 'queued', notBefore: next.until, networkWait: { ...networkBefore, ...next }, note: networkNote(next) });
      saveRun(run);
      return;
    }
    l.doing = t('preparing the working copy');
  }
  const log = text => logAction(l, { type: 'action', text });
  const firstTime = !run.started;
  Object.assign(forgetEnd(run), { status: 'running', started: run.started ?? now(), notBefore: null, note: null });
  delete run.resumeFirst;
  delete run.limitWait;
  delete run.networkWait;
  // Parked until the owner answered (src/needs.mjs): its step knows the request (step.paused.request).
  delete run.parked;
  // A pass past the limits used before a restart is over: this start checks the limits (limitPass).
  if (limitPass(run)?.step) delete run.limitPass;
  saveRun(run);

  let keptFiles = false; // keepFinalFiles ran once the steps were over
  // Paused for an update of Chiefmate: back to the front of the queue, to resume as soon as the update is over. Always
  // "return await": the run stays in `live` (busy for the update, the power modes and the queue) until its work is put
  // aside and its record saved; a plain "return" would let the finally below drop it from `live` first.
  const pauseForUpdate = async () => {
    // In the middle of a Git operation (see keepHalfway): no commit, nothing put aside (a stash would drop the operation),
    // and the run keeps the copy as it is, parked or not.
    const halfway = run.prepared && await keepHalfway(run, runCopy(run), stepsOf(run).find(s => s.paused), log);
    // A parallel front's own copy is no other run's: what its step left uncommitted stays there as it is.
    const ownCopy = inFront(run);
    // Parked for the owner's answer (src/needs.mjs): the project's next run takes the working copy, so what the step left
    // uncommitted goes on its branch now; only then does the run leave the copy (run.parked.committed, see holdsCopy).
    if (l.pauseRequest === 'park' && run.parked && run.prepared && !halfway && !ownCopy) {
      try {
        if (await commitPending(projectDir(run.project), noTrace(project) ? run.title : `Chiefmate: work in progress (${run.title})`)) {
          await noteAuto(stepsOf(run).find(s => s.paused), projectDir(run.project));
        }
        run.parked.committed = true;
      } catch (error) {
        log(t("Couldn't commit the work before parking: {error}", { error: error.message }));
      }
    }
    // What the agent had not committed yet is put aside (a stash named after the run), so nothing done in the copy
    // meanwhile can lose it; it goes back when the run resumes. Not for a file the antivirus probably took: the copy
    // stays as the step left it while the project waits, so the file restored finds the step's work around it.
    if (run.prepared && !run.shelf && !halfway && l.pauseRequest !== 'quarantine' && !ownCopy) {
      try {
        const commit = await shelveWork(projectDir(run.project), run.id);
        if (commit) {
          run.shelf = { commit, at: now() };
          log(t('The work not committed yet was put aside until the run resumes.'));
        }
      } catch (error) {
        log(t("Couldn't put aside the work not committed yet: {error}", { error: error.message }));
      }
    }
    // Paused for the owner's session (or parked for an answer): held (not in the queue) while it is open (or the request
    // unanswered); it goes back to the queue when it ends.
    const held = ['owner', 'park'].includes(l.pauseRequest) && l.holdWhile?.() !== false;
    Object.assign(run, { status: held ? 'paused' : 'queued', resumeFirst: true, note: pausedNote(l.pauseRequest) });
    saveRun(run);
  };

  const wait = (waitUntil, note, limitWait) => {
    Object.assign(run, { status: waitUntil ? 'waiting' : 'paused', notBefore: waitUntil ?? null, note });
    if (!waitUntil) run.pausedAt = now(); // its card in Needs you (src/attention.mjs) is of this pause
    if (limitWait) run.limitWait = limitWait;
    saveRun(run);
    notify(
      t('Chiefmate paused the run'),
      waitUntil
        ? t('{note}. I will resume on my own at {when}.', { note, when: formatDateTime(waitUntil) })
        : t('{note}. Open the app to decide.', { note }),
    );
    reportEvent('run_paused', `${aboutRun(run)} paused: ${note}. ${waitUntil ? `It resumes on its own at ${formatDateTime(waitUntil)}.` : 'It waits for the owner to decide (resume or cancel).'}`, { routine: !!waitUntil, project: run.project });
  };

  try {
    // Canceled while it checked the connection (above): it ends here, as at the loop's next turn, its copy untouched.
    if (l.cancelRequest) {
      Object.assign(run, { status: 'canceled', ended: now(), note: l.cancelRequest });
      saveRun(run);
      return;
    }
    if (!project) throw new Error(t('Unknown project: {id}', { id: run.project }));
    // Who is signed in to its account's folder, read again first when its sign-in file changed (src/identity.mjs):
    // another identity, the same as another account's or no one, and the run waits in the queue, its working copy
    // untouched, until the manager confirms it.
    if (await signInBeforeStep(stepAccount(run, config).account)) {
      Object.assign(run, { status: 'queued', note: accountNote(), ...(run.prepared ? { resumeFirst: true } : {}) });
      saveRun(run);
      return;
    }
    // Over the limits already: wait before touching the working copy.
    const early = checkLimits(run, config, [...(run.steps ?? []), ...(run.review ? [run.review] : [])].find(s => s.status === 'pending' || s.status === 'running'));
    if (early) return wait(early.waitUntil, early.note, early.limitWait);
    if (firstTime) {
      // The title and summary from the quick model take a few seconds: the notice waits for them, briefly.
      const pending = describing.get(run.id);
      if (pending) await Promise.race([pending, new Promise(resolve => setTimeout(resolve, 20_000))]);
      notify(t('Chiefmate started'), run.summary ? clip(`${run.title}. ${run.summary}`, 250) : run.title);
    }
    if (l.pauseRequest) return await pauseForUpdate();
    let dir;
    let current = false; // the branch is on the base branch as it is now
    if (!run.prepared) {
      // A pause for an update stops the preparation at once (see pauseLive): it starts over when the run resumes.
      l.preparing = new AbortController();
      run.base = await baseBranch(project);
      l.preparing.signal.throwIfAborted();
      // A neutral name is not unique by itself: neither a branch of yours with that name nor another run's, whose work
      // may still be only in the working copy, is ever overwritten. The clone's branches are every worktree's too.
      const clone = noTrace(project) && project.deliver === 'local' && project.local_clone && existsSync(project.local_clone) ? [project.local_clone] : [];
      if (own) {
        // A parallel front: a copy of its own, made on its branch from the base as it is now (src/fronts.mjs).
        if (noTrace(project)) run.branch = await freeBranch(run.branch, projectDir(run.project), ...clone);
        dir = await openFront({ projectId: run.project, project, id: run.id, base: run.base, branch: run.branch, onStep: log, signal: l.preparing.signal });
        run.front = { ...run.front, dir };
        log(t('This run works in a copy of its own (parallel front): {path}', { path: dir }));
      } else {
        dir = await prepareWorkspace(run.project, project, run.base, log, { signal: l.preparing.signal });
        if (noTrace(project)) run.branch = await freeBranch(run.branch, dir, ...clone);
      }
      l.preparing = null;
      // Where the run starts: what it created or changed is read against it (the app's "Files", src/files.mjs).
      run.baseCommit = await headCommit(dir);
      if (!own) await createBranch(dir, run.branch);
      run.prepared = true;
      current = true;
      saveRun(run);
    } else {
      // Resuming: every finished step already left its work in commits on the run's branch. A parallel front resumes in
      // its own copy, made again from its branch when it is gone; one that had worked in the project's copy, now taken,
      // goes on in a copy of its own (its work is in its commits: a run that keeps the copy never moves).
      if (own) {
        if (await reopenFront({ projectId: run.project, project, id: run.id, branch: run.branch, onStep: log })) {
          log(t('Its own copy (parallel front) was made again from its branch.'));
        }
        if (!inFront(run)) {
          run.front = { ...run.front, dir: frontDir(run.project, run.id) };
          saveRun(run);
        }
      }
      dir = runCopy(run);
      const steps = stepsOf(run);
      const index = steps.findIndex(step => step.status === 'pending' || step.status === 'running');
      const step = steps[index];
      // Stopped in the middle of a Git operation (keepHalfway): the copy stays as it is, the operation neither aborted
      // nor concluded, and the step is told (halfwayNote). The branch is not brought up to date meanwhile.
      const half = run.halfway ? await gitHalfway(dir).catch(() => null) : null;
      if (run.halfway && !half) delete run.halfway;
      if (half) log(t('The Git {operation} left halfway when the run stopped is kept as it is: the step finishes it.', { operation: half.operation ?? t('operation') }));
      else try {
        // Parked with its work committed: another run of the project may have used the copy meanwhile, and what it left
        // uncommitted there is not this run's work.
        if (released) await discardSince(dir, await headCommit(dir));
        await checkoutBranch(dir, run.branch, operation => {
          const text = t('The unfinished Git {operation} was aborted before resuming: the commits are kept.', { operation });
          log(text);
          const logIndex = index < 0 ? steps.length - 1 : index;
          if (steps[logIndex]) {
            const file = path.join(runDir(run.id), `${stepFileName(logIndex, steps[logIndex])}.jsonl`);
            appendFileSync(file, `\n${JSON.stringify({ type: 'chiefmate_action', text })}\n`);
          }
          if (step) {
            step.gitRecovery = operation;
            saveRun(run);
          }
        });
      } catch (error) {
        if (step) Object.assign(step, { status: 'failed', ended: now(), error: error.message });
        throw error;
      }
      // A branch with no commits of its own starts again from its base as it is now; the work put aside at the pause
      // goes back on top of it or, when it doesn't fit there, on the branch where it was.
      let fresh = null;
      if (!half) try {
        fresh = await freshenBranch(dir, run.base ?? project.main_branch);
      } catch (error) {
        log(t("Couldn't bring the run's branch up to date: {error}", { error: error.message }));
      }
      if (run.shelf) {
        try {
          try {
            await restoreShelf(dir, run.id, run.shelf.commit);
          } catch (error) {
            if (!fresh) throw error;
            await discardSince(dir, fresh.from);
            fresh = { ...fresh, kept: true };
            await restoreShelf(dir, run.id, run.shelf.commit);
          }
        } catch (error) {
          const text = t('The work put aside at the pause could not be put back. It is kept in the stash "chiefmate: paused run {id}" ({ref}) of {path}. {error}', {
            id: run.id, ref: shelfRef(run.id), path: dir, error: error.message,
          });
          if (step) Object.assign(step, { status: 'failed', ended: now(), error: text });
          throw new Error(text, { cause: error });
        }
        delete run.shelf;
        if (fresh) fresh.restored = true;
        log(t('The work not committed yet was put back.'));
      }
      if (fresh) {
        if (!fresh.kept) {
          run.baseCommit = fresh.to;
          log(t('The branch had no commits of its own: it now starts from the current {base}.', { base: run.base ?? project.main_branch }));
          await installSetup(dir, project, log);
        } else log(t("The work not committed yet didn't apply on the current {base}: the branch stays where it was.", { base: run.base ?? project.main_branch }));
        if (step) step.freshBase = fresh;
      }
      saveRun(run);
    }
    // The crew's scratch folder (.tmp/) is this run's own: another run's goes aside, this run's own comes back.
    const scratch = { dir, store: scratchStore(run.project), id: run.id, log };
    const took = takeScratch({ ...scratch, runOf: readRun, adopt: adoptScratch, keep: keepBeforeDrop(log) });
    if (took.kept) log(took.kept === 'unknown' ? t('The scratch folder .tmp/ left in the working copy was kept aside: this run starts with an empty one.') : t('The scratch folder .tmp/ of run {id} was kept aside: this run starts with an empty one.', { id: took.kept }));
    if (took.restored) log(t("This run's scratch folder .tmp/ was put back."));
    // Chiefmate's checks never see the crew's scratch.
    const checksRun = () => withoutScratch(scratch, () => runChecks(dir, project.checks));
    const base = run.base ?? project.main_branch;
    const libraries = await prepareLibraries(config, libraryIds(project), log);
    // The prompt builder's document in a library ("prompt_builder.library_file"): its copy up to date, so the steps'
    // instructions are put together from the latest version (the copy itself is not given to the steps).
    const builderLibrary = builderSettings(config).library;
    if (builderLibrary?.known && !libraries.some(x => x.id === builderLibrary.id)) {
      await prepareLibrary(builderLibrary.id, config.library[builderLibrary.id], log).catch(error => log(error.message));
    }
    // The libraries the task cites (src/access.mjs, citedDocs): their copies up to date too, for the steps to read.
    const cites = [...new Set(run.steps.flatMap(s => taskTexts(run, s)))];
    for (const id of citedLibraries(cites, { config })) {
      if (!libraries.some(x => x.id === id) && id !== builderLibrary?.id) await prepareLibrary(id, config.library[id], log).catch(error => log(error.message));
    }

    // The steps in order, the final review last. The order is read again after every step: a team lead's plan adds
    // the crew's tasks right after its planning step, and its final review the fixes it sends back to the crew.
    let checked = null; // the checks that let a delegated review skip the manager's: nothing changed after them
    for (;;) {
      const order = [...run.steps.map(step => ({ step, finalReview: false })), ...(run.review ? [{ step: run.review, finalReview: true }] : [])];
      if (l.cancelRequest) break;
      // Check before choosing more work AND before leaving for delivery.
      // A restart or targeted retry may have kept an earlier failed step,
      // even alongside an old approval or with no pending steps at all.
      for (const { step, finalReview } of order) {
        if (step.status !== 'failed') continue;
        const stop = stopAfterStep(step, {
          name: t(agents[step.agent]?.name ?? step.agent), finalReview,
          replacement: step === run.steps.at(-1) ? run.review : null,
        });
        if (stop) throw new Error(stop);
      }
      const index = order.findIndex(x => x.step.status === 'pending' || x.step.status === 'running');
      if (index < 0) break;
      if (l.pauseRequest) return await pauseForUpdate();
      const { step, finalReview } = order[index];
      // The team lead approved the run in its final review (delegated review, src/leads.mjs): the manager's review is
      // skipped once the project's checks pass and the run is still level 1; else the manager reviews it after all.
      if (finalReview && awaitsDelegation(run)) {
        const delegated = delegatedReview(run, config);
        if (delegated) {
          log(t("Running the project's checks"));
          l.doing = t("running the project's checks");
        }
        let checks = delegated ? await checksRun() : [];
        // A failed check runs once more before the manager is called in (defects 113 and 122): a flaky one then passes,
        // its first failure kept on the check ("first") and in the run's log; one failing again escalates the review
        // with its last lines (settleDelegation).
        const failedFirst = checks.filter(c => !c.ok).map(c => c.command);
        // Not on a cancel or an update's pause (the loop's next turn takes it, the delegation left as it was), nor for a
        // check that left files changed in the copy (a formatter that fixes and fails, say): its pass the second time
        // would deliver the branch without those changes.
        if (failedFirst.length && (l.cancelRequest || l.pauseRequest)) continue;
        const changed = failedFirst.length ? await pendingChanges(dir).catch(() => []) : [];
        if (changed.length) log(t('A check failed ({commands}) and left files changed in the working copy ({files}): it does not run again, and the manager reviews the work', { commands: failedFirst.join(', '), files: clip(changed.join(', '), 200) }));
        else if (failedFirst.length) {
          log(t('A check failed ({commands}): it runs once more before the manager is called in', { commands: failedFirst.join(', ') }));
          const again = await withoutScratch(scratch, () => runChecks(dir, failedFirst));
          checks = checks.map(c => {
            const second = !c.ok && again.find(a => a.command === c.command);
            return second ? { ...second, retried: true, first: c.output } : c;
          });
          for (const c of checks.filter(c => c.retried && c.ok)) log(t('{command} passed the second time. Its first failure: {output}', { command: c.command, output: clip(c.first, 600) }));
        }
        const skipped = settleDelegation(run, { delegated, checks });
        saveRun(run);
        if (run.lead?.escalated?.output) log(t('The failed checks, last lines: {output}', { output: run.lead.escalated.output }));
        if (skipped) {
          checked = checks;
          log(t('Reviewed by {lead}: the manager gets only its verdict, to decide the merge', { lead: t(agents[LEAD]?.name ?? LEAD) }));
          continue;
        }
        log(t('The manager reviews the work after all: {why}', { why: escalationText(run.lead.escalated.why) }));
      }
      // A Claude crew can reach a Codex review while all Codex slots are occupied. Yield the slot and keep this
      // run's copy, just as for a pause. The queue will check the pending review's own account on its next tick.
      if (finalReview && step.agent === 'manager') {
        const selected = stepAccount(run, config, undefined, step);
        if (selected.account.codex) {
          const { account, config: currentConfig } = selected;
          const others = liveRuns().filter(x => x !== l && x.memory &&
            stepAccount(x.memory, currentConfig, () => currentConfig).account.id === account.id);
          if (others.length >= configuredParallel(currentConfig, account)) {
            Object.assign(run, { status: 'queued', resumeFirst: true, note: t('The final review is waiting for a free Codex slot.') });
            saveRun(run);
            return;
          }
        }
      }
      // Before each step, its account's sign-in (as at the start), the account read from the latest settings: the run
      // goes back to the queue at a safe point.
      if (await signInBeforeStep(stepAccount(run, config, undefined, step).account)) {
        l.pauseRequest = 'account';
        return await pauseForUpdate();
      }
      const limit = checkLimits(run, config, step);
      if (limit) return wait(limit.waitUntil, limit.note, limit.limitWait);
      // A lead's review starting afresh: the final one in a level 1 run (delegated review), else a first review.
      if (step.agent === LEAD && step.role === 'review' && !step.paused) markReview(run, step, config);
      // A step starting afresh works on the base branch as it is now (one that goes on keeps the files it knows).
      if (!current && !goesOn(step)) {
        l.doing = t("bringing the run's branch up to date");
        // a pause asked for meanwhile stops its download at once (pauseLive)
        l.preparing = new AbortController();
        await refreshBase(run, step, dir, project, base, log, l.preparing.signal);
        l.preparing = null;
        if (l.cancelRequest) break;
        if (l.pauseRequest) return await pauseForUpdate();
      }
      current = false;
      // What the final review commits tells whether it had to correct the crew's work (the tools' quality, src/tools.mjs).
      const reviewFrom = finalReview ? await headCommit(dir).catch(() => null) : null;
      const browser = stepBrowser();
      const { waitUntil, paused } = await runStep({ l, run, step, index, dir, project, config, agents, libraries, base, finalReview, browser }).finally(browser.close);
      // the step a pass past the limits let run is over, whatever its end: the next one checks the limits
      endPass(run);
      if (reviewFrom && step.status === 'done') step.commits = await commitSubjects(dir, reviewFrom).catch(() => []);
      if (paused && !l.cancelRequest) return await pauseForUpdate();
      // the account it ran out on (src/accounts.mjs): only that account's reset, or the project moved to another account, ends the wait
      if (waitUntil) {
        const on = stepAccount(run, config, undefined, step).account;
        return wait(waitUntil, t('Your account reached its limit in the middle of a step'), { account: step.account ?? on.id, ...(step.account === on.id && creditHold(on) ? { window: 'credit' } : {}) });
      }
      // Cut by an error of the AI service: the run waits for the connection with its copy, and goes on from this step by
      // itself (networkWaitNext); the work the step left is committed on the branch already. A step that failed again
      // after the connection was found back counts towards NETWORK_REACHED_MAX.
      const network = passingApiError(step.apiError, step.error) && !l.cancelRequest ? networkWaitNext(networkBefore, Date.now(), { reached: probed && !!networkBefore }) : null;
      if (network) {
        const kind = step.apiError;
        Object.assign(step, { status: 'pending', ended: null, error: null });
        delete step.apiError;
        Object.assign(run, { status: 'queued', notBefore: network.until, resumeFirst: true, networkWait: { ...network, kind }, note: networkNote(network) });
        saveRun(run);
        log(networkNote(network));
        if (network.tries === 1) notify(t('Chiefmate paused the run'), t('{note}. I will resume on my own at {when}.', { note: t('{title}: no connection to the AI service', { title: run.title }), when: formatDateTime(network.until) }));
        reportEvent('run_paused', `${aboutRun(run)} paused: its step ${index + 1} could not reach the AI service (${kind}). It waits for the connection and goes on from that step by itself, trying again at ${formatDateTime(network.until)}; after a day without it, or once the step failed again ${NETWORK_REACHED_MAX} times with the service answering, it fails for the owner to resume.`, { routine: true, project: run.project });
        return;
      }
      // a step that reached the service: a later cut starts a wait of its own, its day counted afresh
      if (!step.apiError) networkBefore = null;
      if (step.agent === LEAD) afterLead(run, step, agents, log, !!l.cancelRequest);
    }
    // The steps are over: the files they left in .tmp/ are kept in the run's own folder first.
    if (keepFinalFiles(run, log)) saveRun(run);
    keptFiles = true;

    if (l.cancelRequest) {
      Object.assign(run, { status: 'canceled', ended: now(), note: l.cancelRequest });
      saveRun(run);
      return;
    }

    // Still in the middle of a Git operation (a conflict fix that was never committed): the checks would read the files
    // as they are, but the branch would go out without it. The run fails, keeping the copy's operation for a retry.
    const left = await gitHalfway(dir).catch(() => null);
    const undelivered = halfwayDelivery(left);
    if (undelivered) {
      run.halfway = { ...left, at: now() };
      throw new Error(undelivered);
    }

    // Only Chiefmate handles metadata for a sandboxed review. The ordinary trace check still guards delivery.
    if (noTrace(project) && run.review?.tool === 'codex' && run.review.status === 'done' && !run.review.delegated) {
      const remaining = await traces(dir, base);
      if (remaining.length && await cleanReviewHistory(dir, run)) run.review.cleanedHistory = true;
      const left = remaining.length ? await traces(dir, base) : [];
      if (left.length) throw new Error(t('The Codex review could not clear all traces from this delivery. Check the branch and retry the review.'));
    }
    if (checked) run.checks = checked;
    else {
      log(t("Running the project's checks"));
      l.doing = t("running the project's checks");
      run.checks = await checksRun();
    }
    const commits = await newCommits(dir, base);
    run.commits = commits.length;
    l.doing = t('writing the final summary');
    if (!commits.length) {
      const plan = run.lead?.plan;
      const result = plan && !plan.tasks.length
        ? t('The team lead planned no task: {note}', { note: plan.note || plan.error || t('no reason given') })
        : t('Finished with no changes to review.');
      run.result = result;
      await settleOutcome(run, config, prLang);
      Object.assign(run, { status: 'done', ended: now() });
      saveRun(run);
      notify(t('Chiefmate finished'), t('{title}: no changes to review.', { title: run.title }));
      reportEvent('run_finished', `${aboutRun(run)} finished with no changes to review: ${result}${keptNews(run)}`, { routine: routineEnd(run, { changes: false }), project: run.project });
      return;
    }
    const failed = run.checks.filter(c => !c.ok).length;
    await settleOutcome(run, config, prLang);
    saveRun(run);
    const body = pullRequestBody(run, run.checks, agents, prLang);
    const bodyFile = path.join(runDir(run.id), 'pull-request.md');

    if (project.deliver === 'local') {
      // Local delivery: the branch goes to your own clone (or stays in the working copy). Nothing goes to GitHub.
      writeFileSync(bodyFile, body);
      // a parallel front's branch is in the project's clone too, where it stays once its own copy is removed
      const home = inFront(run) ? projectDir(run.project) : dir;
      if (noTrace(project)) {
        const left = await traces(dir, base);
        if (left.length) throw new Error(t('Not handed over: the work still names Chiefmate ({list}). It stays on the branch {branch} of the working copy ({path}) until the next run of the project.', { list: clip(left.join('; '), 300), branch: run.branch, path: home }));
      }
      let where = t('the branch {branch} of the working copy ({path})', { branch: run.branch, path: home });
      let onto = null; // "deliver_branch": "current" and the move forward went through
      if (run.fixOf) await verifyRepair(run, dir, config, { delivery: true });
      if (project.local_clone) {
        log(t('Handing the branch to your clone of {name}', { name: project.name }));
        run.deliveredCommit = await headCommit(dir);
        await deliverToClone(dir, run.branch, project.local_clone);
        where = t('the branch {branch} of your clone ({path})', { branch: run.branch, path: project.local_clone });
        if (project.deliver_branch === 'current') {
          const why = await advanceClone(project.local_clone, run.branch, base);
          if (why) log(t("Your clone's branch was not moved forward ({why}): the work stays on {branch}", { why, branch: run.branch }));
          else {
            onto = base;
            where = t('your branch {branch}, moved forward in your clone ({path})', { branch: base, path: project.local_clone });
          }
        }
      }
      const result = failed
        ? t('Ready on {where}, but {count} {count:check|checks} failed. Nothing was sent to GitHub.', { where, count: failed })
        : t('Ready on {where}. Nothing was sent to GitHub.', { where });
      Object.assign(run, {
        status: 'done', ended: now(), result, delivered: project.local_clone ?? home,
        // Already on your branch: nothing is left to merge.
        ...(onto ? { merged: { at: now(), by: 'owner', how: 'local' } } : {}),
      });
      saveRun(run);
      notify(t('Ready for your review'), t('{title}: {result}', { title: run.title, result: [outcomeLine(run.outcome), result].filter(Boolean).join(' ') }), 'chiefmate:log');
      reportEvent('run_finished', `${aboutRun(run)} finished and was delivered locally, waiting for the owner's review: ${result}${reviewNews(run, body, agents[LEAD]?.name)}${approvedLine(run)}${keptNews(run)}`, { routine: routineEnd(run, { failed }), project: run.project });
      return;
    }

    log(t('Pushing the branch and opening the pull request'));
    l.doing = t('opening the pull request');
    // A project with no trace shows on GitHub only what the work does (publicPullRequest); the whole text, with the
    // verdict its card reads, stays in the run's folder.
    const shown = noTrace(project) ? publicPullRequest(run, run.checks, traceNames(agents, config), prLang) : null;
    if (shown) writeFileSync(bodyFile, body);
    if (run.fixOf) await verifyRepair(run, dir, config, { delivery: true });
    run.pullRequest = await openPullRequest(dir, {
      base, branch: run.branch, title: `${shown?.title ?? (run.prOutcome?.title || run.title)} (${formatDate(run.created)})`,
      ...(shown ? { body: shown.body, bodyFile: path.join(runDir(run.id), 'pull-request.public.md') } : { body, bodyFile }),
    });
    const result = failed ? t('Pull request opened, but {count} {count:check|checks} failed.', { count: failed }) : t('Pull request opened and verified.');
    Object.assign(run, { status: 'done', ended: now(), result });
    saveRun(run);
    // Someone else reviews and merges this project's work: nothing waits for the owner's approval.
    const third = project.merge_by_owner === false;
    notify(third ? t('Sent for review by someone else') : t('Ready for your review'), t('{title}: {result}', { title: run.title, result: [outcomeLine(run.outcome), result].filter(Boolean).join(' ') }), run.pullRequest);
    reportEvent('pr_ready', `${aboutRun(run)} finished: pull request ${run.pullRequest} ${third ? 'waits for the review of whoever reviews and merges this project\'s work (merge_by_owner false): nothing for the owner to approve, don\'t ask them to' : 'waits for the owner\'s approval'}. ${result}${reviewNews(run, body, agents[LEAD]?.name)}${approvedLine(run)}${keptNews(run)}${prAsk(null, run.project)}`, { routine: routineEnd(run, { failed }) && !prAsk(null, run.project), project: run.project });
  } catch (error) {
    if (error?.name === 'AbortError' && l.pauseRequest && !l.cancelRequest) {
      log(t('Preparation stopped for the update: it starts over when the run resumes'));
      return await pauseForUpdate();
    }
    // A git step that met a file the antivirus probably took: the run waits in the queue instead of failing.
    const lost = !l.cancelRequest && project ? await quarantinedBy(error, runCopy(run), { cleared: file => log(clearedLine(file)) }).catch(() => null) : null;
    if (lost) {
      log(quarantineLine(lost));
      for (const step of stepsOf(run)) if (step.status === 'failed' && step.error === error.message) Object.assign(step, { status: 'pending', ended: null, error: null });
      holdForQuarantine({ project: run.project, file: lost.file, state: lost.state, run: run.id, title: run.title });
      Object.assign(run, { status: 'queued', resumeFirst: true, note: pausedNote('quarantine') });
      saveRun(run);
      return;
    }
    // A failed run normally releases the shared copy. Keep an unfinished
    // repair for an explicit resume so the next run cannot reset its files.
    if (run.fixOf && run.prepared && !l.cancelRequest && await keepHalfway(run, runCopy(run), null, log)) {
      return wait(null, error.message);
    }
    // its final files kept first, so the manager's news says where they are
    if (run.prepared && !keptFiles) keepFinalFiles(run, log);
    keptFiles = true;
    Object.assign(run, { status: 'failed', ended: now(), result: error.message });
    saveRun(run);
    notify(t('Chiefmate hit an error'), t('{title}: {error}', { title: run.title, error: clip(error.message, 180) }), 'chiefmate:log', { urgent: true });
    reportEvent('run_failed', `${aboutRun(run)} failed: ${clip(error.message, 400)}${waitedBy(run.id, listRuns())}${keptNews(run)}`, { project: run.project });
  } finally {
    live.delete(run.id);
    closeAfterRun();
    // A step cut off by an error leaves its browser's files: they go when the run is over.
    if (['done', 'failed', 'canceled'].includes(run.status)) dropBrowserOutput(run.id);
    // A pass past the limits lasts that resumption only: a run that ended with one (no step left to run, or a step
    // that failed) leaves it behind, and a resume gives its own.
    if (['done', 'failed', 'canceled'].includes(run.status) && limitPass(run)) {
      delete run.limitPass;
      delete run.ignoreLimits;
      saveRun(run);
    }
    // Each crew step due (stepDue: in a failed run only the one that failed), once (a step redone by retry again, as a
    // new attempt): how it did, for its agent's record (src/agents.mjs) and the manager's choice of tools (cli.mjs tools).
    if (['done', 'failed'].includes(run.status)) {
      try {
        const fresh = s => !s.recorded;
        const names = Object.fromEntries(Object.entries(agents).map(([id, a]) => [id, a.name ?? id]));
        const records = stepRecords(run, run.review?.commits ?? [], { who: id => agentKey(config, run.project, id), names, only: fresh });
        if (records.length) {
          recordQuality(records);
          // What the review had to correct in each member's work becomes a lesson it reads at its next steps there.
          if (memoryOn(config)) {
            for (const r of records) {
              if (r.who && r.corrected && r.note && !r.unclear) addAgentLesson(r.who, run.project, r.note, { source: `review of "${clip(run.title, 60)}"` });
            }
          }
          for (const s of run.steps) if (fresh(s) && stepDue(run, s)) s.recorded = true;
          if (records.some(r => r.tool !== 'claude')) run.qualityRecorded = true;
          saveRun(run);
        }
      } catch (error) {
        console.error('Steps record:', error.message);
      }
    }
    // A run that failed or was canceled gets its final summary too, in the background.
    if (['failed', 'canceled'].includes(run.status)) outcomeLater(run.id);
    // An ended run that never got past its steps (a failure): its final files kept too, before a front's copy goes.
    if (runEnded(run) && run.prepared && !keptFiles && keepFinalFiles(run, log)) saveRun(run);
    // A parallel front that ended: its own copy goes, when nothing in it is left uncommitted (its branch stays).
    if (runEnded(run) && inFront(run)) await settleFront(run, log);
  }
}

/**
 * Removes the own copy of a parallel front that ended (closeFront in src/fronts.mjs), its scratch folder kept aside
 * first; a copy with work not committed stays, and the run's log and record say so. Never throws.
 */
export async function settleFront(run, log = () => {}) {
  try {
    const closed = await closeFront(run, {
      beforeRemove: dir => scratchAside({ dir, store: scratchStore(run.project), id: run.id, log }),
    });
    const line = noteClosed(run, closed);
    if (closed.removed) log(t('Its own copy (parallel front) was removed: its branch {branch} stays.', { branch: run.branch }));
    if (line) {
      log(line);
      const steps = stepsOf(run);
      const last = steps.findLastIndex(s => s.status !== 'pending');
      if (last >= 0) appendFileSync(path.join(runDir(run.id), `${stepFileName(last, steps[last])}.jsonl`), `\n${JSON.stringify({ type: 'chiefmate_action', text: line })}\n`);
    }
    if (!closed.gone) saveRun(run);
  } catch (error) {
    console.error('Parallel fronts:', error.message);
  }
}
