// The app (http://localhost:4747) and the API it uses. It only answers this computer.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterWaits } from './after.mjs';
import { agentMemoryText, agentSettings, agentsView, changeAgent } from './agents.mjs';
import { attentionArchive, attentionItems, attentionSummary, markSeen, pullRequestReview, readAgain } from './attention.mjs';
import { audienceView, refreshNow, startAudience } from './audience.mjs';
import { channels, channelsSummary, managerBoxCommand, markChannelSeen, startMessageBoxes } from './messagebox.mjs';
import { imageFile, imageMime, MAX_IMAGE_BYTES, pruneDue, saveImage } from './attachments.mjs';
import { dropReturn, MAX_RETURN_BYTES, noteDownload, returnsTick, returnsView, sendReturns, stageReturn } from './returns.mjs';
import { autopilotStatus, changeAutopilot } from './autopilot.mjs';
import { answerRequest, chargeProfileId, inCharge, openMatters, projectRequests } from './charge.mjs';
import { openCleanups } from './cleanup.mjs';
import { callableAgents, openWork, releaseWork, releaseWorkTree, resumeWork, sayToWork, workChanges, workNotesView } from './worknow.mjs';
import { openTerminal, releaseTerminal } from './terminal.mjs';
import { setCardsReader } from './actions.mjs';
import { accountHome, codexAccount, findAccount, legacyAccount, listAccounts, sessionAccount, workTool } from './accounts.mjs';
import { checkClaude, checkLogin, claudeInfo, loginStates, logins, readFeed, readStatusIn, watchSignIns } from './claude.mjs';
import { confirmIdentity } from './identity.mjs';
import { EFFORTS, faceSeed, loadAgents, loadConfig, projectCrew, projectEfforts, projectLead, saveConfig } from './config.mjs';
import { effortHistory, effortSource, runEffortChanges, setEffort } from './effort.mjs';
import { agentTool, runTools, toolModel, toolsUsage } from './tools.mjs';
import { agentContext } from './agentcontext.mjs';
import { previewChanges, projectContext, saveChanges } from './context.mjs';
import { cleanReason, instructionCounts, instructionsView, markInstructionsRead, noteInstruction } from './instructions.mjs';
import { tick as watchInstructionsTick } from './instructionsgit.mjs';
import { projectPulse } from './pulse.mjs';
import { logSectionProblems, sectionsState } from './sections.mjs';
import { addQuestion, allQuestions, askClose, askReboot, closeLinkedQuestions, closeOwnQuestion, decide, closeTarget, closeUnreplaced, decisionCards, editQuestion, openPushes, openQuestions, projectReviewer, questionChanges, recentDecisions, recordMerge, recordPrMerge, undoDecision } from './decisions.mjs';
import { fileMoveDesk } from './filemoves.mjs';
import { listFolder, openOnComputer, rootsFor, runFiles, viewerRoots, viewFile } from './files.mjs';
import { t } from './i18n.mjs';
import { assistantView, cleanSubject } from './assistant.mjs';
import { LEAD, leadReviews, MAX_ROUNDS, memoryInfo, readInbox, reviewedBy, takeFromLead, toLead } from './leads.mjs';
import { engineeringBrief, findProblems, readWatch } from './watch.mjs';
import { closeBrowser, focusBrowser, openBrowsers } from './browsers.mjs';
import { computer, latestProcesses, processes, stoppable, stopProject } from './machine.mjs';
import { agentSender, chat, editPending, interruptManager, leadFirst, limitWait, managerContext, managerFailing, managerIncident, newConversation, reachesNow, removePending, retryWait, sendToManager } from './manager.mjs';
import { closeDefect, releaseDefect, reportDefect } from './defects.mjs';
import { activeManagerTurn, activePrTurn, managerBoxAnswer } from './managercodex.mjs';
import { managerPrStatus } from './managerprs.mjs';
import { activeReader } from './missionreader.mjs';
import { changeManagerRecord, reviewRecord } from './managerrecords.mjs';
import { briefTick, deliveriesIndex, deliveriesView, deliveryCounts, readDeliveries, runBrief, runCompare, runDelivered, validKey } from './deliveries.mjs';
import { sendOnWords } from './localpr.mjs';
import { linkByHand, markAccepted, matterSent, setWait } from './ongithub.mjs';
import { closeReplaced, discardLocal, mergePr, mergeRun, previewClose, previewMerge, previewPr, restoreLocal } from './merge.mjs';
import { awayByManager, awayInfo, backOnUse, reportEvent, setAway } from './news.mjs';
import { isModeUndo, keepUndo, modeBefore, undoMode } from './modeundo.mjs';
import { cancelEnergy, changeByManager, changeEnergy, energyInfo, energyPreview, isRemoteUse, noteRemote } from './energy.mjs';
import { gatherFacts } from './energyfacts.mjs';
import { readWindows } from './winpower.mjs';
import { askOwner, callsView, confirmByOwnerWords, deferRequest, finishRequest, openCalls, openRequests, parkRun, pollRequest, setMaxWait, settleByManager } from './needs.mjs';
import { quarantineList, releaseQuarantine } from './quarantine.mjs';
import { cancelStop, held, logPower, powerInfo, powerPreview, rebootRefusal, setStandby, stopSystem } from './power.mjs';
import { alerts, changeResets, planResets, weekPace } from './plan.mjs';
import { isOwner, OWNER_HEADER, openAppWindow, redeemCode } from './owner.mjs';
import { describePr, openPrs, settlePr } from './openprs.mjs';
import { changeClaim, changePlan, parseStatus, planItem, planItems, PRIORITIES, setMatter, STATUSES } from './planning.mjs';
import { matterKey, matterName, projectCodes, taskRef } from './matters.mjs';
import { matterThread } from './thread.mjs';
import { changeRadar, parseRadarStatus, RADAR_STATUSES, radarIdeas } from './radar.mjs';
import { deliverDevNotices, devState, openProjectApp, projectInfo, startDev, stopDev } from './projects.mjs';
import { builderPage, builderStatus, composeFromApp } from './prompts.mjs';
import { documentCommit, isSyncing, syncPrompts } from './promptsync.mjs';
import { awaitsSend, withReview } from './pushes.mjs';
import { accountHolds, cancel, cancelQueued, copyHolders, doNow, dropWait, editQueued, endDoNow, focus, frontNow, holdRun, markFront, maxParallel, moveInQueue, nudgeQueue, passMark, queueControl, queueInTurn, queueMarks, resume } from './queue.mjs';
import { accountsStatus, changeSession, spendingStatus } from './spending.mjs';
import { accountSamples, budgetCeilings, consumption, overBudget, planUsage, spendSince } from './consumption.mjs';
import { changeExpense, projectCosts } from './costs.mjs';
import { codexStatus } from './codexaccount.mjs';
import { activeReviewTurn, activeRun, createRun, describeLater, doingNow, liveRuns, liveSpeech, needsBrief, outcomeLater, pauseLive, retryRun, setRunLevel, stepSays } from './runs.mjs';
import { speechView } from './speech.mjs';
import { chiefmateProject, closeGap, mergeGap, recordGap } from './gaps.mjs';
import { describeSchedule, nextRun } from './schedule.mjs';
import { markArchived, missionStanding, standingOf } from './standing.mjs';
import { changeSteer, steerView } from './steer.mjs';
import {
  answerPermission, endSession, finishSessionRequest, interruptSession, listSessions, openAccountLogin, openConsole, openSession, planSession, profileFor, projectClone, readSession, removeQueued, replyToSession, withManager,
  noteSession, sessionHistory, sessionRequests, sessionsState, sessionView, updateWork,
} from './sessions.mjs';
import { folderUsers, startAssist, verifyAssist } from './signin.mjs';
import { latestSwitches, switchAccount } from './switch.mjs';
import { endTalk, interruptTalk, openTalk, talkState, talkTargets, talkTo, talkView } from './talk.mjs';
import { ownerMention, startConsult, waitConsult } from './consult.mjs';
import { listRuns, readConversation, readNotifications, readPending, readRun, readUsage, runDir, runEnded, shownUsage, stepsOf } from './store.mjs';
import { checkNow, updateInfo, updateMode, updateNow } from './update.mjs';
import { isReading, loginState, openLogin, readerAccount, readerSettings, readerStates, readerStatus, readUsagePage, signedIn, signInNeeded } from './usagepage.mjs';
import { clip, now, ROOT, VERSION } from './util.mjs';
import { changeWindowReset, resetFacts, resetNotices, resetView, useWindowReset, whyText } from './windowreset.mjs';
import { runCopy } from './workspace.mjs';
import { frontMark, frontsView, overlapNow } from './fronts.mjs';

const UI = path.join(ROOT, 'ui');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

// On every answer: no guessing of content types, no framing by other sites, no address sent to other sites.
// ("same-origin", not "no-referrer": with "no-referrer" the browser sends "Origin: null" and the app's commands are refused.)
const SAFE_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'content-security-policy': "frame-ancestors 'none'",
  'x-frame-options': 'DENY',
};

/** The app's own settings ("ui"): dictation in the message fields, on unless "voice_input" is false. */
const uiSettings = config => ({ assistant_view: assistantView(config), voice_input: config.ui?.voice_input !== false });

// Answers in JSON, compressed with gzip when the browser takes it and the answer is worth it (the state is ~140 KB).
function reply(res, code, data, headers = {}) {
  let body = Buffer.from(JSON.stringify(data));
  const head = { ...SAFE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', vary: 'accept-encoding', ...headers };
  if (body.length > 1024 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] ?? '')) {
    body = gzipSync(body);
    head['content-encoding'] = 'gzip';
  }
  res.writeHead(code, head);
  res.end(body);
}

// The state with a tag of its content, leaving out "now": the app sends the tag back, and an unchanged state
// answers 304 with no body. Free memory and Chiefmate's own RAM move on every reading, so the tag counts them in
// steps (128 MB and 8 MB), about what the app shows.
function replyState(req, res) {
  const state = buildState();
  const { now: _, computer: c, ...rest } = state;
  const steady = { ...rest, computer: { ...c, memory: { ...c.memory, free: Math.round(c.memory.free / 2 ** 27) }, chiefmate: { ram: Math.round(c.chiefmate.ram / 2 ** 23) } } };
  const etag = `"${createHash('sha1').update(JSON.stringify(steady)).digest('base64url')}"`;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, { ...SAFE_HEADERS, etag, 'cache-control': 'no-store', vary: 'accept-encoding' });
    return res.end();
  }
  reply(res, 200, state, { etag });
}

function serveFile(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.resolve(UI, relative);
  if (!file.startsWith(UI + path.sep)) return reply(res, 404, { error: 'not found' });
  try {
    const content = readFileSync(file);
    res.writeHead(200, { ...SAFE_HEADERS, 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(content);
  } catch {
    reply(res, 404, { error: 'not found' });
  }
}

// max: the most a body may have; a pull request's text (/api/open-pr) may need more than the usual.
function readBody(req, max = 200_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', d => {
      chunks.push(d);
      size += d.length;
      if (size > max) reject(new Error('request too large'));
    });
    req.on('end', () => {
      // Join the chunks before decoding, so a character split across two chunks survives.
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
  });
}

/**
 * A request's raw body, up to "limit" bytes: the bytes, or null when it is bigger (what is over is read and dropped,
 * so the browser gets the answer). One that says beforehand it is bigger is not read at all.
 */
export function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers?.['content-length']) > limit) return resolve(null);
    const chunks = [];
    let size = 0;
    req.on('data', d => {
      size += d.length;
      if (size <= limit) chunks.push(d);
    });
    req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * An image the owner attaches in a conversation of the app (src/attachments.mjs), sent as the raw body to
 * POST /api/attachments?conversation=manager|session/<id>, after the checks every command has (x-chiefmate, origin) and
 * the owner's: their key on this computer, the remote access's own checks from another device. Answers { id, size, mime }.
 */
async function uploadImage(req, res, url, remote) {
  if (!remote && ownerOnly(url.pathname) && !isOwner(req.headers)) {
    return reply(res, 403, { error: t("Refused: this is the owner's, and the request doesn't carry the owner's key."), owner: true }, { connection: 'close' });
  }
  if (remote && fromAfar(url.pathname, {}).refused) return reply(res, 403, { error: t('This opens on the computer where Chiefmate runs: do it there.') }, { connection: 'close' });
  const conversation = String(url.searchParams.get('conversation') ?? '');
  const session = conversation.match(/^session\/(.+)$/);
  if (session ? readSession(session[1])?.mode !== 'app' : conversation !== 'manager') {
    return reply(res, 404, { error: session ? t('Session not found.') : t('Unknown conversation.') }, { connection: 'close' });
  }
  const bytes = await readRaw(req, MAX_IMAGE_BYTES);
  if (!bytes) return reply(res, 413, { error: t('The image is too big: at most {size} MB.', { size: MAX_IMAGE_BYTES / 1024 / 1024 }) }, { connection: 'close' });
  try {
    return reply(res, 200, saveImage(conversation, bytes));
  } catch (error) {
    if (typeof error.code !== 'number') throw error;
    return reply(res, error.code, { error: error.message });
  }
}

/**
 * A file the owner returns (src/returns.mjs), as the raw body of POST /api/returns/upload?name=, with the checks of an
 * image's upload. It is only kept until the message goes (POST /api/returns). Answers { id, name, project }.
 */
async function uploadReturn(req, res, url, remote) {
  if (!remote && ownerOnly(url.pathname) && !isOwner(req.headers)) {
    return reply(res, 403, { error: t("Refused: this is the owner's, and the request doesn't carry the owner's key."), owner: true }, { connection: 'close' });
  }
  if (remote && fromAfar(url.pathname, {}).refused) return reply(res, 403, { error: t('This opens on the computer where Chiefmate runs: do it there.') }, { connection: 'close' });
  const bytes = await readRaw(req, MAX_RETURN_BYTES);
  if (!bytes) return reply(res, 413, { error: t('The file is too big: at most {size} MB.', { size: MAX_RETURN_BYTES / 1024 / 1024 }) }, { connection: 'close' });
  try {
    return reply(res, 200, stageReturn(url.searchParams.get('name'), bytes));
  } catch (error) {
    if (typeof error.code !== 'number') throw error;
    return reply(res, error.code, { error: error.message });
  }
}

/** An attached image for the app's thumbnails, refused when another site asks (as the file viewer's reads). */
function serveImage(req, res, conversation, id) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return reply(res, 403, { error: 'request refused' });
  const file = imageFile(conversation, id);
  let content;
  try {
    content = file ? readFileSync(file) : null;
  } catch {
    content = null;
  }
  // Gone after 30 days (or never there): the app shows its placeholder.
  if (!content) return reply(res, 404, { error: t('Image deleted after 30 days.') });
  res.writeHead(200, { ...SAFE_HEADERS, 'content-type': imageMime(id), 'cache-control': 'private, max-age=86400' });
  res.end(content);
}

// "parallel" with a new run: marked as a parallel front (src/fronts.mjs), by the owner (their key, or from afar) or the manager.
const markParallel = (run, body, req, remote) => body.parallel === true && Object.assign(run, markFront(run.id, true, remote || isOwner(req.headers) ? 'owner' : 'manager', body.reason));
// A run just marked as a parallel front, with the files it may have in common with the other runs of its project at
// work ("overlap": only a warning, nothing is held).
const withOverlap = async run => ({ ...summary(run), task: taskOf(run), ...(frontMark(run) ? { overlap: await overlapNow(readRun(run.id) ?? run, listRuns(), loadConfig()) } : {}) });

/** The board item of a run just queued (its own, src/planning.mjs, or the one given with --plan): { id, ref, matter }. */
function taskOf(run) {
  const item = planItems().find(i => i.run === run.id);
  return item ? { id: item.id, ref: taskRef(item, projectCodes(loadConfig().projects)), matter: item.matter ?? null } : null;
}

const summary = run => ({
  id: run.id, title: run.title, summary: run.summary ?? null, outcome: run.outcome ?? null, kind: run.kind, mission: run.mission, project: run.project, origin: run.origin, status: run.status,
  created: run.created, started: run.started, ended: run.ended, notBefore: run.notBefore, due: run.due ?? null, note: run.note, result: run.result,
  pullRequest: run.pullRequest, needsYou: (run.requests ?? []).filter(r => r.status === 'open').length, onHold: !!run.onHold,
  // Marked as a parallel front, and its own copy (src/fronts.mjs): { by, at, reason, dir, kept, removed }.
  front: run.front ?? null,
  // The run's speech bubble lines (src/speech.mjs), while it has not ended: a paused or waiting run shows its last ones.
  speech: runEnded(run) ? null : speechView(run),
  steps: stepsOf(run).map(s => ({
    agent: s.agent, status: s.status, review: s === run.review, role: s.role ?? null, task: s.task ?? null, tool: s.tool ?? null,
    // A team lead's final review (delegated review) and its round, or a fix it sent back to the crew (src/leads.mjs).
    ...(s.final ? { final: true, round: s.round ?? 1 } : {}), ...(s.fix ? { fix: s.fix } : {}), ...(s.delegated ? { delegated: true } : {}),
  })),
  // The runs whose work it waits for before it starts (--after, src/after.mjs).
  waitsAfter: afterWaits(run),
  // Codex or Grok, when the run's crew steps ran (or were chosen to run) on them: the cards, the queue and the log show it.
  tools: runTools(run),
  // A request to a project's team lead, and what the lead decided: its plan, its opinion and, in a delegated review,
  // each round's decision and why the manager reviewed it after all (src/leads.mjs).
  request: run.kind === 'ask' ? run.instruction : null,
  lead: run.lead ? {
    plan: run.lead.plan ?? null, opinion: run.lead.opinion ? clip(run.lead.opinion, 700) : null,
    reviews: (run.lead.reviews ?? []).map(r => ({ round: r.round, decision: r.decision, note: r.note, fixes: (r.fixes ?? []).map(x => ({ agent: x.agent, part: clip(x.part, 200) })) })),
    escalated: run.lead.escalated ? { why: run.lead.escalated.why, note: clip(run.lead.escalated.note, 200) } : null,
  } : null,
  // Who reviewed it: the manager, or the team lead in a delegated review (src/leads.mjs).
  reviewedBy: reviewedBy(run),
});

/**
 * The crews by project: a project with "crew" in its settings has its own members (with their presence counted on
 * that project's runs only); the others use the general crew. The manager is global and is not repeated here.
 */
function teams(config, agents, general, runs, going, queue, conversation) {
  return Object.entries(config.projects ?? {}).map(([id, p]) => {
    const mine = r => r.project === id;
    // The project's team lead, shown above its crew: its presence counts on this project's runs only.
    const leader = projectLead(config, id, agents);
    // With it, whether it does the final review of level 1 runs and what its crew wrote to it (the latest, open first).
    const inbox = leader ? readInbox(id) : [];
    const lead = leader
      ? {
        ...crew({ [LEAD]: leader }, config, runs.filter(mine), going.filter(mine), queue.filter(mine), [])[0], base: leader.base, extra: !!p.lead?.extra_instructions, memory: memoryInfo(id),
        delegated: leadReviews(config, id),
        inbox: [...inbox.filter(x => x.status === 'open'), ...inbox.filter(x => x.status !== 'open').slice(-5).reverse()].slice(0, 12)
          .map(x => ({ id: x.id, kind: x.kind, text: clip(x.text, 300), at: x.at, status: x.status, agent: x.agent, run: x.run, answer: x.answer ? clip(x.answer, 300) : null, forward: x.forward ? clip(x.forward, 200) : null })),
        open: inbox.filter(x => x.status === 'open').length,
      }
      : null;
    // The project's own effort (projects.<id>.effort) over the general crew's.
    const own = projectEfforts(config, id);
    const effortOf = a => (EFFORTS.includes(own[a.id]) ? { ...a, effort: own[a.id], effortFrom: 'project' } : a);
    if (lead) lead.effortFrom = effortSource(config, id, leader);
    // Its members who take work (an inactive one takes none); "key" names the agent behind each (src/agents.mjs).
    const team = Object.fromEntries(Object.entries(projectCrew(config, id, agents)).filter(([key]) => key !== 'manager' && key !== LEAD));
    const facts = (m, key, extra) => ({ ...m, key, base: team[m.id].base, extra, mcp: team[m.id].mcp ?? [], effortFrom: effortSource(config, id, team[m.id]) });
    // The agents of the settings keep their id in every project: their presence counts on every run.
    const explicit = Object.fromEntries(Object.entries(team).filter(([, m]) => m.explicit));
    const theirs = crew(explicit, config, runs, going, queue, []).map(m => facts(m, m.id, !!config.agents?.[m.id]?.instructions));
    if (!p.crew) return { project: id, name: p.name ?? id, own: false, lead, members: [...general.filter(a => a.id !== 'manager' && team[a.id] && !team[a.id].explicit).map(effortOf).map(a => ({ ...a, key: a.id })), ...theirs] };
    const others = Object.fromEntries(Object.entries(team).filter(([, m]) => !m.explicit));
    const members = crew(others, config, runs.filter(mine), going.filter(mine), queue.filter(mine), []).map(m => facts(m, `${m.id}@${id}`, !!p.crew?.[m.id]?.extra_instructions));
    return { project: id, name: p.name ?? id, own: true, lead, members: [...members, ...theirs] };
  });
}

/** The file of a step's context report: data/runs/<id>/<NN>-<agent>.context.md. */
function contextFile(id, n) {
  if (!/^[\w.-]+$/.test(id) || id.includes('..') || !readRun(id)) return null;
  const prefix = `${String(Number(n)).padStart(2, '0')}-`;
  const dir = runDir(id);
  const name = readdirSync(dir).find(f => f.startsWith(prefix) && f.endsWith('.context.md'));
  return name ? path.join(dir, name) : null;
}

/**
 * What an agent at work is doing, live, for its panel in the app: the actions and the text of a step, read from the
 * step's log (data/runs/<id>/<NN>-<agent>.jsonl) from the byte offset "from" on, with the run's direct conversation
 * and its open requests. step: the step to read (by default, the one at work or the last one that started).
 */
function runFeed(id, params) {
  if (!/^[\w.-]+$/.test(id) || id.includes('..')) return null;
  const run = activeRun(id) ?? readRun(id);
  if (!run) return null;
  const l = liveRuns().find(x => x.run === id) ?? null;
  const steps = stepsOf(run);
  const started = steps.reduce((n, s, i) => (s.status !== 'pending' ? i + 1 : n), 1);
  const current = l?.step ?? started;
  const n = Math.max(1, Math.min(steps.length, Number(params.get('step')) || current));
  const step = steps[n - 1];
  const file = step ? path.join(runDir(id), `${String(n).padStart(2, '0')}-${step.agent}.jsonl`) : null;
  const from = params.has('from') ? Number(params.get('from')) : null;
  const { items, next } = file ? readFeed(file, runCopy(run), from) : { items: [], next: 0 };
  return {
    run: id, title: run.title, summary: run.summary ?? null, doing: l ? doingNow(l) : null, project: run.project, status: run.status, live: !!l, talking: !!l?.talking && l.step === n,
    step: n, current, total: steps.length, agent: step?.agent ?? null, stepStatus: step?.status ?? null, stepStarted: step?.started ?? null,
    review: step === run.review, items, next, talk: (run.talk ?? []).slice(-80), requests: (run.requests ?? []).filter(r => r.status === 'open'),
    // the live conversation with the task's agent (src/talk.mjs), and why the run is not going on (waiting for its turn)
    liveTalk: talkView(run, l), note: l ? null : run.note ?? null,
  };
}

/** A run's record by its id from the address, or null for an id that is not one. */
const runById = id => (/^[\w.-]+$/.test(id) && !id.includes('..') ? activeRun(id) ?? readRun(id) : null);

/**
 * The file viewer, read only (src/files.mjs): GET /api/files/run/<id> (what a run created or changed), roots (a
 * project's folders), list (a folder), info, raw, text and table (a file, by "path", or by "run" and "file"). Refused
 * when another site asks, even one on another port of this computer (Sec-Fetch-Site).
 */
async function filesRoute(req, res, url) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return reply(res, 403, { error: 'request refused' });
  const config = loadConfig();
  const params = Object.fromEntries(url.searchParams);
  const route = url.pathname.slice('/api/files/'.length);
  try {
    const runPath = route.match(/^run\/([^/]+)$/);
    if (runPath) {
      const run = runById(decodeURIComponent(runPath[1]));
      if (!run) return reply(res, 404, { error: t('Run not found.') });
      const { dir: _, ...files } = await runFiles(run, config);
      return reply(res, 200, files);
    }
    if (route === 'roots') return reply(res, 200, { roots: rootsFor(config, params.project ?? '') });
    if (route === 'list') return reply(res, 200, listFolder(params.path, viewerRoots(config)));
    if (['info', 'text', 'table'].includes(route)) return reply(res, 200, await viewFile(route, params, { config, readRun: runById }));
    if (route === 'raw') {
      const { body, headers, place, original } = await viewFile('raw', params, { config, readRun: runById, dest: req.headers['sec-fetch-dest'] ?? '' });
      // A file the owner may return later: the version they got is remembered (src/returns.mjs).
      noteDownload(place, original ?? body, { config }).catch(error => console.error(`Returns: ${error.message}`));
      res.writeHead(200, { ...headers, 'content-length': body.length });
      return res.end(body);
    }
    return reply(res, 404, { error: 'not found' });
  } catch (error) {
    return reply(res, typeof error.code === 'number' ? error.code : 400, { error: error.message, ...(error.reason ? { reason: error.reason } : {}) });
  }
}

/**
 * The deliveries (src/deliveries.mjs), read only: GET /api/deliveries[?project=<id>][&new=1], the studies, documents
 * and results the crew delivered, newest first, each opening in the file viewer. Refused when another site asks, as
 * the file viewer.
 */
async function deliveriesRoute(req, res, url) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return reply(res, 403, { error: 'request refused' });
  const config = loadConfig();
  const project = url.searchParams.get('project') || null;
  if (project && !Object.hasOwn(config.projects ?? {}, project)) return reply(res, 404, { error: t('Project not found.') });
  return reply(res, 200, await deliveriesView({ project, onlyNew: url.searchParams.get('new') === '1', config }));
}

/**
 * A matter's thread, read only: GET /api/matter?project=<id>&matter=<name> (any spelling of it), for its page in the
 * app. Its tasks' runs are read whole (their merge and discard are not in the state's list). In a project someone else
 * reviews, also its pull requests on GitHub ("sent", src/ongithub.mjs matterSent: every run of its tasks, a replaced
 * one too) and who reviews them by the settings ("reviewer", or null).
 */
function matterRoute(res, url) {
  const config = loadConfig();
  const project = String(url.searchParams.get('project') ?? '');
  if (!Object.hasOwn(config.projects ?? {}, project)) return reply(res, 404, { error: t('Project not found.') });
  const matter = matterName(url.searchParams.get('matter'));
  if (!matter) return reply(res, 400, { error: t('Which matter?') });
  const items = planItems();
  const key = matterKey(matter);
  const own = items.filter(i => i.project === project && i.matter && matterKey(i.matter) === key);
  const runs = own.filter(i => i.run).map(i => readRun(i.run)).filter(Boolean);
  const thread = matterThread({ project, matter }, { items, runs, conversation: readConversation(), pending: readPending(), questions: allQuestions() });
  if (config.projects[project]?.merge_by_owner !== false) return reply(res, 200, thread);
  const ids = new Set(own.map(i => i.id));
  const tried = listRuns().filter(r => r.project === project && r.plan != null && ids.has(Number(r.plan)));
  return reply(res, 200, { ...thread, sent: matterSent({ project, runs: tried, items: own }, config, pullRequestReview), reviewer: projectReviewer(config, project) });
}

/**
 * The instructions' history (src/instructions.mjs), read only: GET /api/instructions[?project=<id>][&agent=<key>]
 * [&global=1][&limit=n][&id=<entry>], newest first, with how many are new for the owner. Free text of this computer
 * (the projects' notes): refused when another site asks, as the deliveries and the file viewer; the project, the agent
 * and the entry are checked first.
 */
function instructionsRoute(req, res, url) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return reply(res, 403, { error: 'request refused' });
  const q = url.searchParams;
  const project = q.get('project') || null;
  if (project && !Object.hasOwn(loadConfig().projects ?? {}, project)) return reply(res, 404, { error: t('Project not found.') });
  const agent = q.get('agent') || null;
  if (agent && !/^[a-z][\w.@-]{0,63}$/i.test(agent)) return reply(res, 400, { error: t('Unknown agent: {id}', { id: agent.slice(0, 64) }) });
  const id = q.get('id') || null;
  const notEntry = value => t("Not an entry of the instructions' history: {id}", { id: value.slice(0, 40) });
  if (id && !/^[a-f0-9]{8}$/.test(id)) return reply(res, 400, { error: notEntry(id) });
  const view = instructionsView({ project, agent, global: q.get('global') === '1', limit: q.get('limit'), id });
  if (id && !view.entries.length) return reply(res, 404, { error: notEntry(id) });
  return reply(res, 200, view);
}

/**
 * Each agent's rules in force (src/agentcontext.mjs), read only: GET /api/agent-context[?agent=<key>], the list, or one
 * agent's layers. Free text of this computer (the notes, the memories): refused when another site asks.
 */
function agentContextRoute(req, res, url) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return reply(res, 403, { error: 'request refused' });
  const agent = url.searchParams.get('agent') || null;
  if (agent && !/^[a-z][\w.@-]{0,80}$/i.test(agent)) return reply(res, 400, { error: t('Unknown agent: {id}', { id: agent.slice(0, 64) }) });
  const view = agentContext({ agent });
  return view ? reply(res, 200, view) : reply(res, 404, { error: t('Unknown agent: {id}', { id: agent }) });
}

/**
 * Each project's audience (src/audience.mjs), read only: GET /api/audience[?project=<id>], the summary, the daily series,
 * the latest breakdowns and the last fetch, never the address nor the key. Refused when another site asks.
 */
function audienceRoute(req, res, url) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') return reply(res, 403, { error: 'request refused' });
  const config = loadConfig();
  const project = url.searchParams.get('project') || null;
  if (project && !Object.hasOwn(config.projects ?? {}, project)) return reply(res, 404, { error: t('Project not found.') });
  return reply(res, 200, audienceView({ config, project }));
}

/**
 * The owner's "read" on deliveries (POST /api/deliveries/read): { keys: [...] } (at most 500), or { project, all: true }
 * (every one of a project; with no project, every one). The keys and the project are checked first.
 */
export function deliveriesReadBody(body, projects) {
  if (body?.all === true) {
    const project = body.project == null || body.project === '' ? null : String(body.project);
    if (project && !Object.hasOwn(projects ?? {}, project)) return { error: t('Project not found.') };
    return { all: true, project };
  }
  const keys = body?.keys;
  if (!Array.isArray(keys) || !keys.length || keys.length > 500 || !keys.every(validKey)) return { error: t('Give the deliveries to mark: "keys", or "all" with a project.') };
  return { keys: [...new Set(keys)] };
}

/**
 * A project's page: its facts, your clone and its branch, its development environment, its recent runs (the ones
 * neither waiting nor going on, newest first) and its open matters (src/charge.mjs). The rest of the page (crew, runs
 * going on, planning, memory, sessions) comes from the state.
 */
async function projectPage(id) {
  const config = loadConfig();
  const info = await projectInfo(id, config, computer(config));
  const going = new Set(liveRuns().map(l => l.run));
  const runs = listRuns(); // read once: the page asks again every few seconds
  const history = runs.filter(r => r.project === id && !['queued', 'waiting'].includes(r.status) && !going.has(r.id)).slice(0, 15).map(summary);
  return { ...info, history, open: openMatters(config, id, { runs, sessions: listSessions() }) };
}

/** The title and summary given with a new run ("title", "summary"): nothing is generated for what is given. */
const brief = body => ({
  title: typeof body.title === 'string' && body.title.trim() ? body.title : null,
  // The branch's own short name in a project with no trace (--branch-name), checked by createRun.
  branchName: typeof body.branchName === 'string' && body.branchName.trim() ? body.branchName : null,
  summary: typeof body.summary === 'string' && body.summary.trim() ? body.summary : null,
  // The manager's approval level (1 to 3) for the owner's decision card.
  level: body.level ?? null,
  // The tool of the run's crew steps (--tool): claude, codex or grok; none: each member's own.
  tool: typeof body.tool === 'string' && body.tool.trim() ? body.tool : null,
  // The model and effort of the run's crew steps (--model, --effort); none: each member's own (src/effort.mjs).
  model: typeof body.model === 'string' && body.model.trim() ? body.model : null,
  effort: typeof body.effort === 'string' && body.effort.trim() ? body.effort : null,
  // The runs whose work it waits for (--after; src/after.mjs).
  after: body.after ?? null,
  // What the run is for (--area; src/consumption.mjs); none: its mission's, else its board item's.
  area: typeof body.area === 'string' && body.area.trim() ? body.area : !body.mission && body.plan != null && body.plan !== '' ? planItemArea(body.plan) : null,
  // The matter of its board item (--matter; src/matters.mjs): the item it opens gets it, or the one linked when it has none.
  matter: typeof body.matter === 'string' && body.matter.trim() ? body.matter : null,
});

/** A matter given with a run queued for a board item (--plan with --matter): the item takes it. */
function matterForItem(body) {
  if (body.plan != null && body.plan !== '' && typeof body.matter === 'string' && body.matter.trim()) setMatter([body.plan], body.matter);
}

/** The area of a board item (src/planning.mjs), for its run; none when the item has none or is not found. */
function planItemArea(id) {
  try {
    return planItem(id).area ?? null;
  } catch {
    return null;
  }
}

/** A run's task, short, for "waiting for <who>: <task>". */
const shortTask = r => clip(r.title, 70);

/**
 * Each crew member's presence: what they are doing now, their last work and their work this week.
 * going: the runs going on now (runs of different projects go on at once, so one agent may be at work on two).
 */
function crew(agents, config, runs, going, queue, conversation) {
  const since = Date.now() - 7 * 86400_000;
  const pendingFor = id => r => stepsOf(r).some(s => s.status === 'pending' && s.agent === id);
  const titles = list => list.map(r => r.title).join(' · ');
  // What a step waiting its turn waits for: the agent at work on its run, or the run ahead of it in the queue
  // (the one of the same project, else the oldest going on when there is no room for one more).
  const inRun = r => ({ agent: stepsOf(r).find(s => s.status === 'running')?.agent ?? null, project: r.project, task: shortTask(r) });
  const ahead = r => {
    const before = going.find(g => g.project === r.project) ?? (going.length >= maxParallel(config) ? going[0] : null);
    return before ? { agent: null, project: before.project, task: shortTask(before) } : null;
  };
  return Object.values(agents).map(agent => {
    let status = 'idle';
    let run = null;
    let waitingFor = null;
    const working = going.filter(r => stepsOf(r).some(s => s.status === 'running' && s.agent === agent.id));
    const waitingIn = going.filter(pendingFor(agent.id));
    if (claudeInfo.found === false) status = 'offline';
    else if (working.length) {
      // A team lead plans a request or reviews the crew's work first (its steps have a "role").
      const role = r => stepsOf(r).find(s => s.status === 'running' && s.agent === agent.id)?.role;
      const reviewing = working.every(r => (r.review?.status === 'running' && r.review.agent === agent.id) || role(r) === 'review');
      const planning = working.every(r => role(r) === 'plan');
      [status, run] = [planning ? 'planning' : reviewing ? 'reviewing' : 'working', titles(working)];
    } else if (agent.id === 'manager' && chat.responding) status = 'thinking';
    else if (waitingIn.length) [status, run, waitingFor] = ['queued', titles(waitingIn), inRun(waitingIn[0])];
    else {
      const next = queue.find(pendingFor(agent.id));
      if (next) [status, run, waitingFor] = [next.status === 'waiting' ? 'waiting' : 'queued', next.title, next.status === 'waiting' ? null : ahead(next)];
    }
    let last = null;
    const week = { steps: 0, minutes: 0, answers: 0 };
    for (const r of runs) {
      for (const s of stepsOf(r)) {
        if (s.agent !== agent.id || !s.ended) continue;
        if (!last || s.ended > last.at) last = { at: s.ended, status: s.status, title: r.title, run: r.id };
        if (new Date(s.ended).getTime() >= since) Object.assign(week, { steps: week.steps + 1, minutes: week.minutes + Math.round((s.durationMs ?? 0) / 60000) });
      }
    }
    if (agent.id === 'manager') {
      for (const m of conversation.filter(x => x.who === 'manager')) {
        if (!last || m.at > last.at) last = { at: m.at, status: m.error ? 'failed' : 'done', chat: true };
        if (new Date(m.at).getTime() >= since) week.answers++;
      }
    }
    // The tool its steps run on (src/tools.mjs): the one asked, unless it is not available (then Claude Code).
    const choice = agentTool(config, agent);
    return {
      id: agent.id, name: agent.name, title: agent.title, role: agent.role,
      model: choice.tool === 'claude' ? agent.model ?? config.default_model : toolModel(choice.tool, agent.model),
      tool: choice.tool, toolAsked: choice.asked, toolUntil: choice.until, toolReason: choice.reason,
      effort: agent.effort ?? null, effortFrom: effortSource(config, agent.project ?? null, agent), maxMinutes: agent.max_minutes ?? null,
      ...(agent.id === 'manager' ? { chatEffort: agent.chat_effort ?? agent.effort ?? null } : {}),
      color: agent.color ?? null, face: agent.face ?? null, look: agent.look ?? null, seed: faceSeed(agent), status, run, last, week, waitingFor,
      // Whether it was deactivated (src/agents.mjs): an inactive agent takes no new work.
      inactive: agent.status === 'inactive',
      // The runs this member is at work on now: a click on it opens its panel.
      runs: working.map(r => r.id),
    };
  });
}

// When this Chiefmate started. The app loads itself again when it changes, after an update or a restart.
const STARTED = now();

/**
 * Per project: { agent, name, lead, profile, session (its conversation: the open one, else the latest), requests,
 * work: { session (the "Work now" session open, else null), member and memberName (its agent), notes (the latest
 * summaries), agents (whom the owner can call to "Work now": callableAgents, src/worknow.mjs) } }. talk: the projects'
 * tasks to talk with (talkTargets), by project.
 */
function chargeState(config, agents, talk = {}) {
  const all = listSessions();
  const sessions = all.filter(s => s.charge && s.mode === 'app');
  return Object.fromEntries(Object.keys(config.projects ?? {}).map(id => {
    const who = inCharge(config, id, agents);
    const own = sessions.filter(s => s.project === id);
    const session = own.find(s => s.status !== 'ended') ?? own[0] ?? null;
    const work = all.find(s => s.work && s.project === id && s.mode === 'app' && s.status !== 'ended') ?? null;
    return [id, who ? {
      agent: who.member.id, name: who.member.name ?? who.member.id, base: who.member.base ?? who.member.id, lead: who.lead, profile: chargeProfileId(id),
      session: session?.id ?? null, requests: projectRequests(id, 8),
      work: {
        session: work?.id ?? null, member: work?.member ?? null, memberName: work && assistantView(config) ? 'Chiefmate' : work?.memberName ?? null,
        notes: workNotesView(id).map(n => assistantView(config) ? { ...n, memberName: 'Chiefmate' } : n),
        agents: callableAgents(config, id, { agents, targets: talk[id]?.targets ?? [], sessions: all }),
      },
    } : null];
  }));
}

/**
 * What "Call engineering" gives Chiefmate's team lead (engineeringBrief in src/watch.mjs): the watchdog's checks on
 * this state, the manager's failures and the end of the server's log.
 */
function engineeringNow() {
  const config = loadConfig();
  const state = buildState();
  const watch = readWatch();
  const problems = findProblems({ health: true, state, memory: { free: os.freemem(), total: os.totalmem() }, seen: watch.seen ?? {}, lastCheck: watch.last?.at ?? null });
  return engineeringBrief({ owner: config.owner || 'the owner', state, problems, manager: managerIncident() });
}

function buildState() {
  const config = loadConfig();
  const sections = sectionsState(config);
  logSectionProblems(sections.read.problems);
  const sectionOf = id => { const s = sections.read.of.get(id); return s ? { section: s } : {}; };
  // Each project's code, before its tasks' numbers ("AP-682"; src/matters.mjs).
  const codes = projectCodes(config.projects);
  const agents = loadAgents(config);
  let general;
  const runs = listRuns();
  // The runs going on, as they are in memory, oldest first.
  const going = liveRuns().map(l => ({ l, run: activeRun(l.run) ?? runs.find(r => r.id === l.run) })).filter(x => x.run);
  const goingIds = new Set(going.map(x => x.run.id));
  const running = going.map(({ l, run }) => ({
    ...summary(run), step: l.step, agent: l.agent, stepStarted: l.started, context: l.context, actions: l.actions.slice(-80), talking: !!l.talking,
    doing: doingNow(l),
    // a live conversation of the owner with its agent (src/talk.mjs): its state at a glance
    liveTalk: run.liveTalk ? { agent: run.liveTalk.agent, step: run.liveTalk.step, state: talkState(run, l) } : null,
    // its pass past the limits while it lasts: who gave it, when, and the step it lets run (src/queue.mjs)
    pastLimits: passMark(run),
    // The agent's speech bubble and the run's latest lines (src/speech.mjs).
    speech: speechView(run, liveSpeech(l)),
  }));
  // in the order the turns go: a fair turn among projects (src/queue.mjs)
  const queue = queueInTurn(runs);
  const control = queueControl(runs);
  const doNowInForce = control.doNow;
  // the runs waiting for their account's sign-in (src/identity.mjs), by account
  const holds = accountHolds(config);
  // by project, the paused runs that keep its working copy: the runs that wait for them say so (src/queue.mjs)
  const holders = copyHolders(runs);
  const conversation = readConversation();
  // The runs the app lists without a title and summary of their own (older ones) get them, one at a time.
  for (const r of [...queue, ...runs.slice(0, 30)]) if (needsBrief(r)) describeLater(r.id, r);
  const usage = readUsage();
  const machine = computer(config, queue);
  // a call of a project hibernated or retired carries "standing": kept and answerable, but no need of the owner's (src/pulse.mjs)
  const needs = markArchived([...openRequests(runs), ...sessionRequests()], config).sort((a, b) => b.at.localeCompare(a.at));
  const items = planItems();
  // The owner's open pull requests that are no run's, from their last reading (src/openprs.mjs).
  const prs = openPrs({ config, runs, items });
  // A question whose item, run or pull request was settled closes by itself.
  closeLinkedQuestions({ config, items, runs });
  const questions = openQuestions();
  const pushes = openPushes();
  const cleanups = openCleanups();
  const spending = spendingStatus(config, { usage, runs, items });
  // Each Claude account (src/accounts.mjs): its usage, session, estimate, offer, projects and sign-in, for the app's panel.
  const logins = loginStates(config);
  // with each one's window resets of claude.ai (src/windowreset.mjs): what was read, its automatic mode, the last try
  const accounts = accountsStatus(config, { runs, items }).map(a => ({ ...a, login: logins.find(l => l.id === a.id) ?? null, windowReset: resetView(config, findAccount(config, a.id), { runs }) }));
  // The manager's answers failing (src/manager.mjs): its notice opens "Work now" on Chiefmate's own project.
  const failing = managerFailing();
  const attention = attentionItems({ config, runs, needs, usage, machine, items, update: updateInfo, questions, prs, pushes, cleanups, quarantine: quarantineList(), spare: accounts.length > 1 ? accounts.map(a => a.offer).filter(Boolean) : spending.offer, windowResets: resetNotices(config, { runs }), managerFailing: failing && { ...failing, project: chiefmateProject(config) }, sessionHeld: heldBySessions() });
  const lastOf = id => runs.find(r => r.mission === id && !['queued', 'waiting'].includes(r.status));
  const taskTalk = Object.fromEntries(Object.keys(config.projects ?? {}).map(id => [id, talkTargets(id, { config, runs })]).filter(([, v]) => v.targets.length || v.queued.length));
  const state = {
    now: now(),
    version: VERSION,
    started: STARTED,
    owner: config.owner,
    language: config.language || 'en',
    ui: uiSettings(config),
    // The files that may be returned by attaching them to a conversation (src/returns.mjs).
    returns: returnsView(config),
    ai: { claude: { ...claudeInfo }, account: { status: usage.status ?? null, updated: usage.updated ?? null } },
    update: { ...updateInfo, mode: updateMode(config) },
    // clone: whether the owner's own clone is on this computer ("Work now" opens there: the Crew view's buttons need it).
    // standing: { state: "active" | "hibernated" | "retired", since, reason, by } (src/standing.mjs): not "active", the
    // project is archived: held, its notices, cards and calls marked with "standing" and counted for nothing.
    // workTool: what its "Work now" opens with, Claude Code or Codex (src/accounts.mjs).
    projects: Object.entries(config.projects ?? {}).map(([id, p]) => ({ id, name: p.name, code: codes[id], color: /^#[0-9a-f]{6}$/i.test(String(p.color ?? '')) ? String(p.color).toLowerCase() : null, site: p.site, devUrl: devState(id, p, machine)?.url ?? null, clone: !!projectClone(p), standing: standingOf(config, id), workTool: workTool(config, id), ...sectionOf(id) })),
    // The sections the owner listed projects in (src/sections.mjs); absent with no setting.
    ...(sections.state ? { sections: sections.state } : {}),
    // Each project's agent in charge (src/charge.mjs): who it is, its conversation and its requests to the manager.
    charge: chargeState(config, agents, taskTalk),
    // By project, the tasks whose agent the owner may talk with live ("Work now" then opens that conversation, src/talk.mjs),
    // and those only queued: projects with neither are left out.
    taskTalk,
    // standing: "active", "suspended" (on its own), or its project's "hibernated" / "retired" (src/standing.mjs); only
    // an active one has a next time. suspended: { at, by, reason, cause } while it is suspended, else null.
    missions: Object.entries(config.missions ?? {}).map(([id, m]) => ({
      id, name: m.name, description: m.description, project: m.project,
      crew: [...(m.steps ?? []).map(s => s.agent), ...(m.review ? [m.review.agent] : [])],
      standing: missionStanding(config, id), suspended: m.suspended ?? null,
      schedule: describeSchedule(m.schedule), next: missionStanding(config, id) === 'active' ? nextRun(m.schedule)?.toISOString() ?? null : null,
      last: lastOf(id) ? summary(lastOf(id)) : null,
      // A run of it missed while Chiefmate was off or on standby, queued or going on now: the app marks it late.
      late: (r => (r ? { run: r.id, due: r.due, status: r.status } : null))(runs.find(r => r.mission === id && r.due && ['queued', 'waiting', 'running'].includes(r.status))),
    })),
    crew: (general = crew(agents, config, runs, going.map(x => x.run), queue, conversation)),
    effortHistory: effortHistory().slice(-12).reverse(),
    teams: teams(config, agents, general, runs, going.map(x => x.run), queue, conversation),
    // The agents as entities (src/agents.mjs): each one's facts, record and memory. A
    // failure here leaves the Crew section with its plain rows (null), never the whole app without its state.
    agents: (() => {
      try {
        return agentsView({ config, runs, agents });
      } catch (error) {
        console.error('Agents:', error.message);
        return null;
      }
    })(),
    // The most rounds of fixes a team lead's final review sends back (src/leads.mjs), for the app's words.
    leadRounds: MAX_ROUNDS,
    needs,
    // The calls' settings (src/needs.mjs): the longest a step waits for the owner, the waits offered, the on-call.
    calls: callsView(config),
    prompts: { ...builderStatus(config), syncing: isSyncing(), cdp: !!config.browser_cdp },
    focus: focus(config, { runs }),
    // The owner's focus (src/steer.mjs): the mode, its line, the latest changes and each project's control and hold.
    steer: steerView(config),
    // Every run going on (one per project, up to "max_parallel"); "current" is the oldest, for older readers of the API.
    running,
    current: running[0] ?? null,
    parallel: { max: maxParallel(config) },
    // In the order it runs, each run with what holds it and why, who placed it and whether it resumes first; and the
    // owner's "Do now" in force with the latest changes to the queue (src/queue.mjs).
    queue: queue.map(r => ({ ...summary(r), ...queueMarks(r, doNowInForce, holds, config, holders, runs) })),
    queueControl: control,
    // The parallel fronts: who marked each and why, max_fronts, files in common, own copies kept (src/fronts.mjs).
    fronts: frontsView(runs, config, { ended: runEnded }),
    history: runs.filter(r => !['queued', 'waiting'].includes(r.status) && !goingIds.has(r.id)).slice(0, 30).map(summary),
    // Codex's and Grok's plans, and the steps each tool ran (src/tools.mjs).
    usage: { limits: config.limits ?? {}, account: shownUsage(usage), tools: toolsUsage(runs) },
    accounts,
    // the Codex account with its plan's usage, for the status bar (src/codexaccount.mjs); null without one
    codex: codexStatus(codexAccount(config)),
    // the manager's latest switches of an account (src/switch.mjs), newest first, for each account's card
    accountSwitches: accounts.length > 1 ? latestSwitches(undefined, 10) : [],
    computer: machine,
    // The crew's browsers open (src/browsers.mjs): project, task, since when and whether the task still goes on.
    browsers: openBrowsers(config, latestProcesses()),
    sessions: sessionsState(config, machine),
    plan: {
      resets: planResets(config),
      pace: weekPace(usage),
      reader: { ...readerSettings(config), signedIn: signedIn(), reading: isReading(), status: readerStatus(), signIn: signInNeeded(), login: loginState() },
      // with several Claude accounts, each one's reading, on a browser profile of its own (src/usagepage.mjs)
      readers: readerStates(config),
    },
    // The autopilot (src/autopilot.mjs): its settings, whether it may act now and what it did today.
    autopilot: autopilotStatus(config, usage, new Date(), runs),
    // The session's spending (src/spending.mjs): its mode now, a boost, the estimate of what will be left and the offer.
    spending,
    alerts: alerts(config, usage, machine),
    // What needs the owner, in three levels (src/attention.mjs): the band at the top, the sections, the title and the icon.
    attention: { items: attention, ...attentionSummary(attention), archived: attentionArchive().length },
    // The owner's decisions as cards (src/decisions.mjs): pull requests and branches to merge, proposals, the manager's questions.
    decisions: decisionCards({ config, attention, items, questions, prs, pushes, cleanups, runs }),
    // The owner's decisions of the last day, each with whether it can still be undone (src/decisions.mjs).
    decisionLog: recentDecisions(),
    // The owner's planning board (data/plan.json): every item, archived ones included, in the board's order; one waiting
    // on a pull request someone else reviews with "waitsReview" (src/pushes.mjs withReview): it waits for them, not you.
    planning: { items: items.map(i => withReview(i, config, runs)), priorities: PRIORITIES, statuses: STATUSES },
    // The project radar (data/radar.json): ideas for new projects, highest potential first.
    radar: { ideas: radarIdeas(), statuses: RADAR_STATUSES },
    manager: {
      // quiet: the manager doing its own part (src/manager.mjs, quietItems); what it writes then is not shown.
      messages: conversation.slice(-80), responding: chat.responding, interrupting: chat.interrupting, since: chat.since, partial: chat.quiet ? '' : chat.partial, quiet: !!chat.quiet,
      actions: chat.actions.slice(-12), lastAction: chat.actions.at(-1) ?? null, pending: readPending(), context: managerContext(),
      // Usage wait before a turn (before: true) or after a cut, with the expected reset.
      cut: limitWait(),
      // Whether what the owner sends now reaches the answer going on at its next safe point, and whether it is stopping
      // at one for what they sent (src/manager.mjs).
      midAnswer: reachesNow(), pausing: chat.pausing,
      // While its answers keep failing, the alert ({ since, at, count, error, where, before, text }; the watchdog reads it
      // too), and when the queue goes again after an answer that broke before Claude Code got anything.
      failing, retry: retryWait(),
    },
    // The away mode (src/news.mjs): { since, held } while the owner is away, else null.
    away: awayInfo(),
    // The power mode (src/power.mjs): on, standby or stopping, shown at the top of the app.
    power: powerInfo(),
    // Energy saving (src/energy.mjs): its settings, what it would do now and why, from its last check.
    energy: energyInfo({ config }),
    notifications: readNotifications().slice(-8).reverse(),
    // The message boxes (src/messagebox.mjs): each one's name, its messages not seen yet and the last one's time, for
    // the flower in the title bar; the conversations themselves come from /api/channels.
    channels: channelsSummary(config),
    // The deliveries' counts (src/deliveries.mjs), from the index built apart (null until it first is): never built here.
    deliveries: deliveryCounts(),
    // The instructions' history (src/instructions.mjs): { total, new }, new being what the owner hasn't opened yet.
    instructions: instructionCounts(),
  };
  // Each project's pulse, read from the state above (src/pulse.mjs): the project tabs and Operations' cards.
  state.pulse = projectPulse(state);
  return state;
}

/** The paused runs held by the owner's open sessions (Work now, a terminal): they go on by themselves. */
const heldBySessions = () => listSessions().filter(s => s.status !== 'ended').flatMap(s => [...(s.work?.held ?? []), ...(s.terminal?.held ?? [])]);

function validLimits(body) {
  const limits = {};
  for (const key of ['pause_at_5h_window', 'pause_at_plan_week']) if (body[key] !== undefined) limits[key] = Math.min(1, Math.max(0.05, Number(body[key]) || 0.9));
  // the session's pause may be off: only the safety margin (src/spending.mjs)
  if (body.pause_at_5h_window === null || String(body.pause_at_5h_window).trim().toLowerCase() === 'off') limits.pause_at_5h_window = null;
  // no new step from this share (src/spending.mjs, configuredStart); off: the pause itself
  const start = body.start_at_5h_window;
  if (start === null || String(start).trim().toLowerCase() === 'off') limits.start_at_5h_window = null;
  else if (Number(start) > 0) limits.start_at_5h_window = Math.min(1, Math.max(0.05, Number(start)));
  return limits;
}

/**
 * The optional remote access through Tailscale Serve ("remote_access": { "enabled", "host", "logins", "port" }), or
 * null when it is off. "host" is this computer's name in the tailnet (<pc>.<tailnet>.ts.net) and "logins" the
 * Tailscale logins allowed in. Incomplete settings turn it off, with a message.
 */
export function remoteSettings(settings, mainPort) {
  if (!settings?.enabled) return null;
  const host = String(settings.host ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/:].*$/, '');
  const logins = [settings.logins ?? []].flat().map(x => String(x ?? '').trim().toLowerCase()).filter(Boolean);
  const port = Number(settings.port) || 4748;
  const problem = !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/.test(host) ? 'remote_access.host must be the computer\'s name in the tailnet, such as pc.tailnet.ts.net'
    : !logins.length ? 'remote_access.logins must list the Tailscale logins allowed in'
      : port === mainPort ? 'remote_access.port must differ from the app\'s own port' : '';
  if (problem) {
    console.error(`Remote access is off: ${problem}.`);
    return null;
  }
  return { host, logins, port };
}

/**
 * Why a request to the remote listener is refused, or '' when it may go on. Tailscale Serve sets
 * Tailscale-User-Login and removes one sent by the device; Funnel (the public internet) and tagged devices send none.
 * Host and Origin must be the tailnet name, so no other website can drive the app through the browser. The device
 * must be another one of the tailnet (tailnetSource); that the headers are Serve's is checked apart (fromServe).
 */
export function remoteRefusal(req, remote) {
  const hostname = String(req.headers.host ?? '').toLowerCase().replace(/:443$/, '');
  if (hostname !== remote.host) return 'address not allowed';
  const origin = req.headers.origin;
  if (origin !== undefined && origin.toLowerCase() !== `https://${remote.host}`) return 'request refused';
  if (req.method !== 'GET' && origin === undefined) return 'request refused';
  const login = String(req.headers['tailscale-user-login'] ?? '').trim().toLowerCase();
  if (!login || !remote.logins.includes(login)) return 'not allowed in';
  return tailnetSource(req.headers['x-forwarded-for'], ownAddresses());
}

// A Tailscale address: 100.64.0.0/10 or fd7a:115c:a1e0::/48.
const TAILNET_ADDRESS = /^(100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}|fd7a:115c:a1e0:[0-9a-f:]*)$/i;

/** This computer's own addresses, its node in the tailnet among them. */
export function ownAddresses() {
  return Object.values(os.networkInterfaces()).flat().map(a => String(a?.address ?? '').toLowerCase());
}

/**
 * Why the device behind a request is refused, or '' when it may go on. Tailscale Serve puts the device's tailnet
 * address in X-Forwarded-For, replacing one the device sent. A request from this computer's own node (its programs
 * calling the tailnet name) carries the owner's login too, so it is refused: only another device comes in this way.
 */
export function tailnetSource(forwarded, own) {
  const address = String(forwarded ?? '').trim().toLowerCase();
  if (!TAILNET_ADDRESS.test(address)) return 'not through the tailnet';
  return own.includes(address) ? 'from this computer' : '';
}

/**
 * The process that opened a TCP connection from 127.0.0.1:<from> to 127.0.0.1:<to>, read from `netstat -ano -p TCP`:
 * its PID, or 0. The connection's state is skipped, as Windows may translate it.
 */
export function connectionOwner(netstat, from, to) {
  for (const line of String(netstat).split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols[0] === 'TCP' && cols[1] === `127.0.0.1:${from}` && cols[2] === `127.0.0.1:${to}`) return Number(cols.at(-1)) || 0;
  }
  return 0;
}

/** Whether a row of `tasklist /FO CSV /NH` is Tailscale's own service process: tailscaled.exe in session 0. */
export function isTailscaleService(row) {
  const [image, , , session] = (String(row).trim().match(/"[^"]*"/g) ?? []).map(x => x.slice(1, -1));
  return image?.toLowerCase() === 'tailscaled.exe' && session === '0';
}

const output = (command, args) => new Promise(resolve =>
  execFile(command, args, { windowsHide: true, timeout: 10_000 }, (error, stdout) => resolve(error ? '' : String(stdout))));

/**
 * Whether the connection to the remote listener was opened by Tailscale Serve itself, and not by another program of
 * this computer sending Serve's headers. Serve runs inside Tailscale's Windows service (session 0, where a user's
 * programs can't run); a stand-in's PID replaces it in the smoke test. Elsewhere than Windows, nothing is taken.
 * A raw TCP forward that Serve's own settings point here (tailscale serve --tcp) is opened by the service too, with
 * whatever headers its sender writes: changing Tailscale's settings is beyond this check.
 */
export async function fromServe(socket, remote) {
  if (process.platform !== 'win32' || socket.remoteAddress !== '127.0.0.1') return false;
  const pid = connectionOwner(await output('netstat', ['-ano', '-p', 'TCP']), socket.remotePort, socket.localPort);
  if (!pid) return false;
  if (remote.servePid) return pid === remote.servePid;
  return isTailscaleService(await output('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']));
}

/**
 * A command from another device (the remote access), where nobody would see a window open on the computer where
 * Chiefmate runs: { body } as it goes on, or { refused: true }. A session (the prompt builder's too) opens in the app
 * instead of a window, and the development environment runs in the background with no window. Opening the folder or
 * VS Code, a file of your user folder and bringing a browser to the front work only on the computer, so they are
 * refused, and the app doesn't offer them there (ui/afar.js; a file's path is shown to copy). Their "dryRun" still
 * answers.
 */
export function fromAfar(route, body) {
  switch (route) {
    case '/api/session':
    case '/api/prompt-builder/session':
      return { body: { ...body, window: false } };
    case '/api/project/dev':
      return { body: body.action === 'start' ? { ...body, background: true } : body };
    case '/api/project/open':
    case '/api/file-moves':
    case '/api/planning/claim':
    case '/api/files/open':
    // The owner's free terminal: a window on the computer, where the owner approves each of its actions.
    case '/api/terminal':
      return { body, refused: true };
    case '/api/browser':
      return { body, refused: body.action === 'focus' };
    case '/api/accounts':
      // a sign-in window, the app's or the manager's assisted one, opens only on this computer
      return { body, refused: !!body.login || !!body.assist };
    default:
      return { body };
  }
}


// What a command without the owner's key may do on this computer: what the command line lets an agent (a step, a live
// session, the manager, the watchdog) do, and never as the owner. Anything else is the owner's: the
// app and the owner's terminal send the key (src/owner.mjs). A route missing here needs the key.
const PLAN_DECISIONS = ['card-update', 'triage', 'approve', 'later', 'discard', 'restore', 'reorder'];
const DECIDED = ['proposed', 'triaged', 'approved', 'discarded'];
// The radar: the crew adds and updates ideas; deciding on one is the owner's (the manager's on the owner's word).
const RADAR_DECISIONS = ['choose', 'later', 'discard', 'restore'];
const RADAR_DECIDED = ['chosen', 'discarded', 'project'];
const statusOf = (text, parse = parseStatus) => {
  try {
    return parse(text);
  } catch {
    return null;
  }
};
const KEYLESS = {
  '/api/needs-you': true,
  '/api/needs-you/poll': true,
  '/api/needs-you/done': b => b.by === 'check' && !b.session && b.answer == null && b.note == null,
  // The open calls and the quarantine holds may be read; a call marked done, a run parked or a hold lifted, only by the
  // manager (src/needs.mjs, src/quarantine.mjs).
  '/api/calls': b => (b.action ?? 'list') === 'list' || b.by === 'manager',
  '/api/quarantine': b => b.action !== 'release' || b.by === 'manager',
  '/api/defect': true,
  '/api/defect/close': b => b.by === 'manager',
  '/api/inbox': b => b.by === 'manager',
  '/api/manager': b => !!b.from && typeof b.from === 'object', // an agent's message, marked as the agent's
  // An agent consults a member of its project's crew (src/consult.mjs): its own question, and waiting for its answer.
  '/api/consult': b => !!b.from && typeof b.from === 'object',
  '/api/request': true,
  // A question may be asked and the open ones read; edited or closed, only by the manager (src/decisions.mjs).
  '/api/ask-owner': b => !b.action || b.action === 'list' || b.by === 'manager',
  '/api/task': true,
  '/api/ask': true,
  '/api/mission': true,
  '/api/level': true,
  '/api/cancel': true,
  '/api/resume': true,
  '/api/planning': b => b.by === 'manager' || !(PLAN_DECISIONS.includes(b.action) || (b.status && DECIDED.includes(statusOf(b.status)))),
  '/api/radar': b => b.by === 'manager'
    || (b.by === 'crew' && !RADAR_DECISIONS.includes(b.action) && !(b.status && RADAR_DECIDED.includes(statusOf(b.status, parseRadarStatus)))),
  '/api/session': true,
  '/api/session/end': true,
  '/api/session/say': b => b.by === 'manager',
  // The manager's answer to a live session that wrote to it (cli.mjs chat reply): only to that session, for a while.
  '/api/session/reply': b => b.by === 'manager',
  // A step's line for its speech bubble, always kept as the agent's (stepSays), never as the owner's.
  '/api/say': b => typeof b.run === 'string' && !!b.run,
  '/api/steer': b => b.by === 'manager',
  // The manager's tools (cli.mjs queue, edit, retry, guide and gap): its changes to the queue and to a queued run, a
  // step redone, its guidance to an agent at work (kept as the manager's) and its tool gaps.
  '/api/queue': b => b.by === 'manager',
  '/api/run/edit': b => b.by === 'manager',
  '/api/retry': b => b.by === 'manager',
  '/api/run/talk': b => b.by === 'manager',
  '/api/gap': b => b.by === 'manager',
  // What a restart of the computer would stop, and the manager's restart (src/power.mjs); never the owner's own.
  '/api/power': b => b.action === 'preview' || (b.action === 'reboot' && b.by === 'manager'),
  // Energy saving (src/energy.mjs): what it would do now, and the manager's cancel and changes (turning it on only on
  // the owner's words, changeByManager).
  '/api/energy': b => (b.action ?? 'preview') === 'preview' || (b.by === 'manager' && ['set', 'cancel'].includes(b.action)),
  // Away mode (src/news.mjs): the manager's switch (on only on the owner's words, checked in awayByManager).
  '/api/away': b => b.by === 'manager',
  // Why a change to the instructions was made, said after it (src/instructions.mjs): the manager's, from its command line.
  '/api/instructions/note': b => b.by === 'manager',
  // The agents (src/agents.mjs): the manager adjusts them; hiring and the status are the owner's.
  '/api/agents': b => b.by === 'manager' && b.action === 'set' && !Object.hasOwn(Object(b.fields ?? {}), 'status'),
  '/api/merge': b => !!b.preview || b.by === 'manager',
  '/api/close-pr': b => !!b.preview || b.by === 'manager',
  // A local delivery set aside by the manager, within level 1 (src/merge.mjs, discardLocal), or brought back.
  '/api/delivery': b => b.by === 'manager',
  // A pull request opened on the owner's words in the manager's conversation (src/localpr.mjs), or its dry run.
  '/api/open-pr': b => b.by === 'manager' || b.dryRun === true,
  // The manager's follow-up of the deliveries someone else reviews (src/ongithub.mjs): the pull request a delivery went
  // out in, a pull request taken in by the reviewer's own flow, a send that waits for another one.
  '/api/pr-link': b => b.by === 'manager',
  '/api/pr-accepted': b => b.by === 'manager',
  '/api/pr-wait': b => b.by === 'manager',
  '/api/limits': true,
  '/api/stop-project': true,
  '/api/project/dev': true,
  '/api/prompts-sync': true,
  // A project's audience read again now (src/audience.mjs): one GET to its own endpoint, at most once a minute, which
  // changes nothing but the local history; the crew's command line asks it too.
  '/api/audience/refresh': true,
  '/api/update-check': true,
  '/api/update-now': b => !b.interruptManager,
  '/api/usage-reader': b => b.read === true && b.enabled === undefined && !b.login,
  // An account's window reset of claude.ai (src/windowreset.mjs): what it would do, and the manager's use of one; the
  // automatic mode and its values are the owner's.
  '/api/window-reset': b => !!b.preview || (b.use === true && b.by === 'manager' && ['auto', 'at_window', 'below_week', 'min_minutes'].every(k => b[k] === undefined)),
  // Reading an account's sign-in again (after "cli.mjs account-login" in a window), which only reads, and the check of
  // an assisted sign-in that ended (src/signin.mjs: it pins only what its strict check allows); and the manager's
  // confirmation of who is signed in to an account's folder (src/identity.mjs), its switch of an account (src/switch.mjs)
  // and its assisted sign-in.
  '/api/accounts': b => !b.login && (!!b.check || !!b.verify || (b.by === 'manager' && (!!b.confirm || !!b.use || !!b.assist))),
  '/api/watchdog': true,
  // Opening the app's window, and the trade of its pairing code for the key.
  '/api/owner/window': true,
  '/api/owner/pair': true,
};

/**
 * What runs on Claude Code's folders now (folderUsers in src/signin.mjs): the crew's steps going on (each keeps the folder
 * it started in), the live sessions open (theirs, or their account's for one from before) and the manager's answer.
 */
function foldersInUse(config) {
  const steps = liveRuns().flatMap(l => stepsOf(activeRun(l.run) ?? {}).filter(s => s.status === 'running' && s.configDir).map(s => ({ run: l.run, title: l.title, configDir: s.configDir })));
  const sessions = listSessions().filter(s => ['open', 'starting'].includes(s.status) && (s.tool ?? 'claude') === 'claude')
    .map(s => ({ id: s.id, name: s.name, configDir: s.configDir ?? accountHome(sessionAccount(config, s), os.homedir()) }));
  return { steps, sessions, manager: { responding: chat.responding, configDir: chat.configDir ?? null } };
}

/**
 * The assisted sign-in's window on this computer (src/signin.mjs). In the smoke test, its command runs hidden instead,
 * with the stand-in Claude Code: no window opens.
 */
function openSignInWindow(title, args) {
  if (!process.env.CHIEFMATE_SMOKE) return openConsole(title, ROOT, args);
  spawn(process.execPath, [path.join(ROOT, 'src', 'cli.mjs'), ...args], { cwd: ROOT, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
  return 'hidden';
}

/** Whether a command (route and body) needs the owner's key on this computer. */
export function ownerOnly(route, body = {}) {
  const rule = KEYLESS[route];
  return !(rule === true || (typeof rule === 'function' && rule(body ?? {})));
}

export function startServer() {
  const moves = fileMoveDesk();
  const config = loadConfig();
  const port = Number(process.env.CHIEFMATE_PORT) || config.port || 4747;
  const allowed = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  checkClaude();
  // The manager's situation says what waits in "Needs you" as the app counts it (src/actions.mjs).
  setCardsReader(buildState);
  // The images attached in the conversations go 30 days after they came: now, then once a day (src/attachments.mjs).
  pruneDue();
  returnsTick();
  setInterval(() => {
    checkClaude();
    pruneDue();
    returnsTick(); // a returned file not saved yet is tried again
  }, 10 * 60_000);
  // Claude Code's sign-in, and who is signed in to each account's folder (src/identity.mjs): at the start, every 10
  // minutes, and at once when an account's sign-in file changes (watchSignIns; not in the smoke test's server).
  checkLogin({ force: true });
  if (process.env.CHIEFMATE_SMOKE) setInterval(checkLogin, 60 * 60_000).unref();
  else watchSignIns();
  // The deliveries' index, built in the background soon after the start and every 10 minutes, so the state's counts
  // are there before the owner opens the list (which builds it again when it is older than 30 seconds).
  const deliveriesBuild = () => deliveriesIndex({ maxAge: 60_000 }).catch(error => console.error(`Deliveries: ${error.message}`));
  setTimeout(deliveriesBuild, 20_000).unref();
  setInterval(deliveriesBuild, 10 * 60_000).unref();
  // Each project's audience (src/audience.mjs): soon after the start, then every 3 hours, never while Chiefmate stops
  // or is on standby.
  startAudience({ config: loadConfig, paused: held });
  // The projects' message boxes (src/messagebox.mjs): each read every few minutes, with no AI, never while Chiefmate
  // stops or is on standby; a message goes at once to the manager and the owner.
  startMessageBoxes({ paused: held });
  // Better briefs for the deliveries with no result line, from the quick model: a few a minute, a cap a day, never while
  // Chiefmate stops, naps or is on standby (src/deliveries.mjs briefTick).
  if (!process.env.CHIEFMATE_SMOKE) setInterval(() => (held() ? null : briefTick()), 60_000).unref();
  // The instructions' history (src/instructions.mjs): a look at the start and every minute for the changes made outside
  // the app (a hand edit of the settings, the agents' base texts, the prompt builder's document). Cheap when nothing
  // changed (the files' times and sizes); never throws. An edit while one of the manager's turns ran is marked as its.
  const instructionsWatch = () => watchInstructionsTick({ watch: { managerNow: chat.responding } }).catch(() => {});
  setTimeout(instructionsWatch, 5_000).unref();
  setInterval(instructionsWatch, 60_000).unref();
  const devNotices = setInterval(() => {
    try {
      deliverDevNotices();
    } catch (error) {
      console.error(`Development environment notices: ${error.message}`);
    }
  }, 2000).unref();
  // Whether each connection to the remote listener came from Tailscale Serve (fromServe), checked once.
  const servePeers = new WeakMap();
  const servePeer = (socket, remote) => {
    if (!servePeers.has(socket)) servePeers.set(socket, fromServe(socket, remote).catch(() => false));
    return servePeers.get(socket);
  };
  const handle = async (req, res, remote = null) => {
    try {
      // Guards against another website open in the browser trying to send commands here.
      if (remote) {
        // The headers first, then who opened the connection: once per connection, as Serve keeps them open.
        const refused = remoteRefusal(req, remote) || (!(await servePeer(req.socket, remote)) && 'not through Tailscale Serve');
        if (refused) {
          // A connection refused stays refused (servePeer), so it is closed: a lookup that failed once must not keep
          // refusing the connection Serve reuses for the app's reads.
          return reply(res, 403, { error: refused }, refused === 'not through Tailscale Serve' ? { connection: 'close' } : {});
        }
      } else if (!allowed.has(req.headers.host)) {
        return reply(res, 403, { error: 'address not allowed' });
      }
      const url = new URL(req.url, `http://${req.headers.host}`);
      // The owner using the app from another device keeps energy saving from putting the computer to sleep.
      if (remote && isRemoteUse(req.method, url.pathname)) noteRemote();
      if (req.method === 'GET') {
        if (url.pathname === '/api/health') return reply(res, 200, { ok: true, version: VERSION });
        if (url.pathname === '/api/state') return replyState(req, res);
        // The notices that no longer need the owner, most recent first (the app's "Archived").
        if (url.pathname === '/api/attention/archived') return reply(res, 200, { items: attentionArchive() });
        // The message boxes' conversations, both directions (the app's #channel; src/messagebox.mjs).
        if (url.pathname === '/api/channels') return reply(res, 200, { boxes: channels() });
        // An agent's memory in one of its projects, for its card in the Crew section (src/agents.mjs).
        if (url.pathname === '/api/agents/memory') return reply(res, 200, agentMemoryText(loadConfig(), url.searchParams.get('key'), url.searchParams.get('project')));
        // An agent's own settings, for the app's "Adjust".
        if (url.pathname === '/api/agents/settings') return reply(res, 200, agentSettings(loadConfig(), url.searchParams.get('key')));
        if (url.pathname === '/api/computer') {
          await processes(5000);
          return reply(res, 200, computer());
        }
        const context = url.pathname.match(/^\/api\/run\/([^/]+)\/context\/(\d+)$/);
        if (context) {
          const file = contextFile(decodeURIComponent(context[1]), context[2]);
          return file ? reply(res, 200, { text: readFileSync(file, 'utf8') }) : reply(res, 404, { error: t('No context recorded for this step.') });
        }
        const feed = url.pathname.match(/^\/api\/run\/([^/]+)\/feed$/);
        if (feed) {
          const data = runFeed(decodeURIComponent(feed[1]), url.searchParams);
          return data ? reply(res, 200, data) : reply(res, 404, { error: t('Run not found.') });
        }
        if (url.pathname.startsWith('/api/files/')) return await filesRoute(req, res, url);
        if (url.pathname === '/api/deliveries') return await deliveriesRoute(req, res, url);
        if (url.pathname === '/api/instructions') return instructionsRoute(req, res, url);
        if (url.pathname === '/api/audience') return audienceRoute(req, res, url);
        if (url.pathname === '/api/agent-context') return agentContextRoute(req, res, url);
        // An image attached in a conversation (src/attachments.mjs): /api/attachments/manager/<id>, or session/<id>/<id>.
        const image = url.pathname.match(/^\/api\/attachments\/(manager|session\/[\w.-]+)\/([^/]+)$/);
        if (image) return serveImage(req, res, image[1], decodeURIComponent(image[2]));
        // The app's prompt builder: the document and the project's last choice ("?project=<id>").
        if (url.pathname === '/api/prompt-builder') {
          const config = loadConfig();
          const page = builderPage(config, url.searchParams.get('project') ?? '');
          // With a library, the document's last commit there (read once per commit of the library's copy).
          if (page.status.source === 'library') page.status.commit = await documentCommit(config);
          return reply(res, 200, { ...page, syncing: isSyncing(), cdp: !!config.browser_cdp });
        }
        // The project's Context tab: everything its crew gets, in order and by source (src/context.mjs).
        const projectContextPath = url.pathname.match(/^\/api\/project\/([^/]+)\/context$/);
        if (projectContextPath) return reply(res, 200, projectContext(loadConfig(), decodeURIComponent(projectContextPath[1]), { member: url.searchParams.get('member') || null }));
        const page = url.pathname.match(/^\/api\/project\/([^/]+)$/);
        if (page) return reply(res, 200, await projectPage(decodeURIComponent(page[1])));
        // A matter's page: what was said about the matter and what happened to its tasks (src/thread.mjs).
        if (url.pathname === '/api/matter') return matterRoute(res, url);
        // A live session's conversation in the app: the session, its queue, its open requests and its history from "?from=".
        const sessionPath = url.pathname.match(/^\/api\/session\/([\w.-]+)$/);
        if (sessionPath) return reply(res, 200, sessionView(sessionPath[1], url.searchParams.has('from') ? Number(url.searchParams.get('from')) : null));
        if (url.pathname.startsWith('/api/run/')) {
          const run = readRun(decodeURIComponent(url.pathname.slice('/api/run/'.length)));
          if (!run) return reply(res, 404, { error: t('Run not found.') });
          // Opened in the app: what an older run is missing (title, summary, final summary) is generated now.
          describeLater(run.id, run);
          outcomeLater(run.id);
          // The effort changes made while it went on (src/effort.mjs), for its report; its before and after files; and,
          // once it delivered something, its delivery's brief (src/deliveries.mjs), shown first on its page.
          const compare = await runCompare(run).catch(() => []);
          const brief = run.status === 'done' && runDelivered(run) ? runBrief(run) : null;
          return reply(res, 200, { ...run, efforts: runEffortChanges(run), compare, brief });
        }
        if (!url.pathname.startsWith('/api/')) return serveFile(res, url.pathname);
        return reply(res, 404, { error: 'not found' });
      }
      if (req.method !== 'POST') return reply(res, 405, { error: 'method not allowed' });
      const origin = req.headers.origin;
      if (req.headers['x-chiefmate'] !== '1' || (!remote && origin && !allowed.has(origin.replace(/^https?:\/\//, '')))) {
        return reply(res, 403, { error: 'request refused' });
      }
      // An image is a raw body of up to 10 MB, past readBody's cap for JSON: read on its own, with the same checks.
      if (url.pathname === '/api/attachments') return await uploadImage(req, res, url, remote);
      if (url.pathname === '/api/returns/upload') return await uploadReturn(req, res, url, remote);
      if (url.pathname === '/api/mission/reader') {
        const reader = activeReader(req.headers['x-chiefmate-reader-turn']);
        if (remote || !reader) return reply(res, 403, { error: 'request refused' });
        try {
          const raw = await readRaw(req, 12_100_000);
          if (!raw) return reply(res, 413, { error: 'request too large' });
          const result = await reader.call(JSON.parse(raw.toString('utf8')));
          return reply(res, 200, result);
        } catch {
          // A feed URL, a local path or part of the input can be in an exception.
          return reply(res, 400, { error: 'Mission operation unavailable. Check its status before retrying.' });
        }
      }
      let body = await readBody(req, url.pathname === '/api/open-pr' ? 800_000 : 200_000);
      // The status lookup also accepts the local owner's key. A manager uses a dedicated read grant.
      if (url.pathname === '/api/manager/pr-status') {
        const grant = req.headers['x-chiefmate-pr-turn'];
        if (remote || (grant === undefined ? !isOwner(req.headers) : !activePrTurn(grant))) return reply(res, 403, { error: 'request refused' });
        return reply(res, 200, await managerPrStatus(body, loadConfig()));
      }
      if (url.pathname === '/api/review/record') {
        const review = activeReviewTurn(req.headers['x-chiefmate-review-turn']);
        if (remote || !review) return reply(res, 403, { error: 'request refused' });
        return reply(res, 200, { result: reviewRecord(body, review) });
      }
      // The other grants below are exclusive to an active Codex manager conversation.
      if (url.pathname === '/api/manager/box') {
        const answer = managerBoxAnswer(req.headers['x-chiefmate-box-turn']);
        if (remote || !answer) return reply(res, 403, { error: 'request refused' });
        return reply(res, 200, { result: await managerBoxCommand(body, answer) });
      }
      if (url.pathname === '/api/manager/record') {
        if (remote || !activeManagerTurn(req.headers['x-chiefmate-manager-turn'])) return reply(res, 403, { error: 'request refused' });
        // Session enumeration can initialize a directory, even when the CLI only reads costs.
        if (body?.action === 'read-costs') return reply(res, 200, { result: projectCosts({
          projects: loadConfig().projects, project: body.project, weeks: body.weeks, sessions: listSessions(),
        }) });
        return reply(res, 200, { result: changeManagerRecord(body) });
      }
      // On this computer, what is the owner's needs the owner's key; the remote access keeps its own checks.
      if (!remote && ownerOnly(url.pathname, body) && !isOwner(req.headers)) {
        return reply(res, 403, { error: t("Refused: this is the owner's, and the request doesn't carry the owner's key."), owner: true });
      }
      if (remote) {
        const afar = fromAfar(url.pathname, body);
        if (afar.refused && !body.dryRun) return reply(res, 403, { error: t('This opens on the computer where Chiefmate runs: do it there.') });
        body = afar.body;
      }
      switch (url.pathname) {
        case '/api/mission': {
          if (body.plan) planItem(body.plan); // the board's item to link must exist
          const run = createRun({ kind: 'mission', missionId: body.mission, origin: body.origin ?? 'app', plan: body.plan ?? null, ...brief(body) });
          matterForItem(body); // once the run is queued, its board item takes the matter given
          markParallel(run, body, req, remote);
          nudgeQueue();
          return reply(res, 200, await withOverlap(run));
        }
        case '/api/task': {
          if (body.plan) planItem(body.plan);
          const run = createRun({
            kind: 'task', projectId: body.project, agent: body.agent, instruction: body.instruction, review: !!body.review, origin: body.origin ?? 'app',
            modules: body.modules ?? [], plan: body.plan ?? null, ...brief(body),
            // From the app's prompt builder: the steps get this prompt instead of the one put together from the document.
            prompt: typeof body.prompt === 'string' ? body.prompt : null,
          });
          matterForItem(body); // once the run is queued, its board item takes the matter given
          markParallel(run, body, req, remote);
          nudgeQueue();
          return reply(res, 200, await withOverlap(run));
        }
        case '/api/ask': {
          // A request for a project's team lead, who plans it into tasks for the project's crew.
          if (body.plan) planItem(body.plan);
          const run = createRun({ kind: 'ask', projectId: body.project, instruction: body.request, origin: body.origin ?? 'app', plan: body.plan ?? null, ...brief(body) });
          matterForItem(body); // once the run is queued, its board item takes the matter given
          markParallel(run, body, req, remote);
          nudgeQueue();
          return reply(res, 200, await withOverlap(run));
        }
        case '/api/needs-you':
          return reply(res, 200, await askOwner(body));
        case '/api/needs-you/poll':
          return reply(res, 200, pollRequest(body.run, body.id));
        case '/api/needs-you/done':
          if (body.session) return reply(res, 200, finishSessionRequest(String(body.session), String(body.id ?? '')));
          return reply(res, 200, finishRequest(body.run, body.id, body.by === 'check' ? 'check' : 'owner', body.answer ?? null, body.note ?? null, { via: remote ? 'remote' : 'app' }));
        case '/api/needs-you/later':
          // "Not now" on a call (the owner's): it stays open, out of the call bar, and its step stops waiting.
          return reply(res, 200, deferRequest(body.run, String(body.id ?? ''), { via: remote ? 'remote' : 'app' }));
        case '/api/needs-you/settings':
          // The longest a step waits for the owner (the owner's, from the Crew section's Calls panel).
          return reply(res, 200, setMaxWait(body.max_wait_minutes));
        case '/api/calls': {
          // The manager's handling of the open calls (cli.mjs calls): list them, mark one done on the owner's words
          // (src/needs.mjs), settle one itself, or park a run that waits for the owner.
          const action = String(body.action ?? 'list');
          if (action === 'list') return reply(res, 200, { calls: openCalls() });
          if (action === 'done') {
            if (body.by !== 'manager') return reply(res, 403, { error: t("Only the manager marks a call done on the owner's word.") });
            // Settled by the manager itself (data, an action it did, a level 1 choice), not on the owner's word.
            if (body.resolved != null) return reply(res, 200, settleByManager(body.run, String(body.id ?? ''), { what: body.resolved, as: body.as, level: body.level ?? null }));
            return reply(res, 200, confirmByOwnerWords(body.run, String(body.id ?? ''), body.ownerSaid));
          }
          if (action === 'park') {
            const parked = parkRun(body.run, { by: body.by === 'owner' ? 'owner' : 'manager', request: body.id ? String(body.id) : null });
            nudgeQueue();
            return reply(res, 200, parked);
          }
          return reply(res, 400, { error: t('Unknown action: {action}', { action }) });
        }
        case '/api/quarantine':
          // The projects waiting for a file the antivirus probably took (src/quarantine.mjs); "release" lifts a hold.
          if (body.action === 'release') {
            const released = releaseQuarantine(String(body.project ?? ''), body.by === 'manager' ? 'manager' : 'owner');
            nudgeQueue();
            return reply(res, 200, released);
          }
          return reply(res, 200, { holds: quarantineList() });
        case '/api/decide': {
          // The owner's click on a decision card: approve (a merge goes through src/merge.mjs), later, discard or answer.
          const decided = await decide({ card: body.card, action: body.action, option: body.option, note: body.note, reason: body.reason, rev: body.rev, head: body.head, preview: body.preview, via: remote ? 'remote' : 'app' }, buildState().decisions);
          // A request of an agent in charge, authorized on its card, has its run queued: the queue looks at once.
          if (decided.run) nudgeQueue();
          return reply(res, 200, decided);
        }
        case '/api/request': {
          // The manager's answer to a request of a project's agent in charge (cli.mjs request <id> <answer>).
          const answered = await answerRequest(body.id, String(body.action ?? ''), { note: body.note, recommend: body.recommend, project: body.project, run: body.run, ...brief(body) });
          if (answered.run) nudgeQueue();
          return reply(res, 200, answered);
        }
        case '/api/ask-owner': {
          // The manager's question for the owner, shown as a card with one button per option and a field to write (or, with
          // "todo", what it asks the owner to do, with "I did it"); its
          // open ones listed, edited or closed (cli.mjs ask-owner list, edit, close).
          const { question, context, options, recommend, project, level } = body;
          switch (body.action ?? 'ask') {
            case 'ask':
              return reply(res, 200, { question: addQuestion({ question, context, options, recommend, project, level, plan: body.plan, run: body.run, pr: body.pr, todo: body.todo === true }) });
            case 'list': {
              const [items, runs] = [planItems(), listRuns()];
              return reply(res, 200, { questions: openQuestions().map(q => ({ ...q, changed: questionChanges(q, { items, runs }) })) });
            }
            case 'edit':
              return reply(res, 200, editQuestion(body.id, { question, context, options, recommend, project, level, plan: body.plan }));
            case 'close':
              return reply(res, 200, await closeOwnQuestion(body.id, { reason: body.reason }));
            default:
              return reply(res, 400, { error: t('Unknown action: {action}', { action: String(body.action) }) });
          }
        }
        case '/api/channels/seen':
          // The owner opened a box's conversation: its new messages are no longer new (the flower stops).
          return reply(res, 200, markChannelSeen(String(body.box ?? '')));
        case '/api/attention/seen':
          // Marks notices as seen: they fade (an info notice goes to the archive).
          return reply(res, 200, { seen: markSeen(Array.isArray(body.ids) ? body.ids : [body.id]) });
        case '/api/run/talk':
          // "by": "manager" for the manager's guidance (cli.mjs guide); the owner's from the agent's panel otherwise.
          return reply(res, 200, talkTo(body.run, body.text, { by: body.by === 'manager' ? 'manager' : 'owner', replyTo: body.by === 'manager' ? null : body.replyTo }));
        case '/api/run/talk-live':
          // The owner's live conversation with a task's agent (src/talk.mjs): "open" (from "Work now" or the agent's
          // panel), "end" ("why": "owner", let the task go on; "closed", the panel closed), or "interrupt" (the agent's turn
          // stops now and it waits for the owner's next message). The owner's only: not in KEYLESS, and no command for it.
          if (body.action === 'interrupt') return reply(res, 200, interruptTalk(String(body.run ?? '')));
          if (body.action === 'end') return reply(res, 200, { ended: endTalk(String(body.run ?? ''), body.why === 'closed' ? 'closed' : 'owner') });
          return reply(res, 200, openTalk(String(body.run ?? ''), { from: body.from === 'work-now' ? 'work-now' : 'panel' }));
        case '/api/say':
          // A line of the agent at work for its speech bubble (cli.mjs say, from its step; src/speech.mjs).
          return reply(res, 200, stepSays(body.run, body.step, body.text));
        case '/api/run/edit':
          // A run still in the queue: more instructions, its title, summary, agent, tool, model, effort, level or the runs it waits for (src/runs.mjs, editRun).
          return reply(res, 200, await withOverlap(editQueued(body.id, body.changes ?? {}, { by: body.by === 'owner' ? 'owner' : 'manager' })));
        case '/api/run/front': {
          // The owner's parallel front from the app (src/fronts.mjs): "now" marks a run of the queue and puts it first
          // ("Do now in parallel"), "off" takes the mark off, "preview" only reads the files it may have in common with
          // the other runs of its project. The owner's only (not in KEYLESS): a mark opens more use of the account.
          const id = String(body.id ?? '');
          if (!/^[\w.-]{1,120}$/.test(id)) return reply(res, 400, { error: t('Which run?') });
          if (!['preview', 'now', 'off'].includes(body.action)) return reply(res, 400, { error: t('Say "preview", "now" or "off".') });
          if (body.reason != null && typeof body.reason !== 'string') return reply(res, 400, { error: t('The reason is a text.') });
          if (body.action === 'preview') {
            const run = readRun(id);
            if (!run) return reply(res, 404, { error: t('Run not found.') });
            return reply(res, 200, { overlap: await overlapNow(run, listRuns(), loadConfig()) });
          }
          return reply(res, 200, await withOverlap(body.action === 'now' ? frontNow(id, 'owner', clip(body.reason, 300) || null) : markFront(id, false, 'owner')));
        }
        case '/api/retry': {
          // Redoes a step of a run that stopped, with another agent, tool, model or effort if given (src/runs.mjs, retryRun).
          let run = retryRun(body.id, { step: body.step, agent: body.agent, tool: body.tool, model: body.model, effort: body.effort }, { by: body.by === 'owner' ? 'owner' : 'manager' });
          if (body.parallel != null) run = markFront(run.id, body.parallel === true, body.by === 'owner' ? 'owner' : 'manager', body.reason);
          nudgeQueue();
          return reply(res, 200, await withOverlap(run));
        }
        case '/api/gap':
          // The manager's tool gaps (src/gaps.mjs): "record" one more case (of an open one with "same"), "merge" one
          // recorded again in other words into the one it repeats ("into"), or "close" one.
          if (body.action === 'close') return reply(res, 200, { gap: closeGap(body.id, body.note) });
          if (body.action === 'merge') return reply(res, 200, { gap: await mergeGap(body.id, body.into) });
          return reply(res, 200, { gap: await recordGap({ what: body.what, example: body.example, by: body.by ?? 'manager', same: body.same ?? null }) });
        case '/api/session': {
          // With "dryRun": the folder and the first message it would open with, and nothing opens.
          if (body.dryRun) {
            const config = loadConfig();
            const { profile, folder, prompt } = planSession(config, String(body.profile ?? ''));
            const text = profile.charge ? prompt.text : withManager(prompt.text, config, '<session id>');
            return reply(res, 200, { dryRun: true, profile: profile.id, tool: profile.tool, cwd: folder.dir, blocks: prompt.blocks, missing: prompt.missing, prompt: prompt.blocksGiven ? text : null });
          }
          // "window": in a window of its own (Windows Terminal), instead of the conversation in the app.
          return reply(res, 200, await openSession(String(body.profile ?? ''), { origin: body.origin ?? 'app', window: !!body.window }));
        }
        case '/api/work-now': {
          // "Work now", the owner's click on a project's page (src/worknow.mjs): the session, at once; { conflict } only
          // with "work_now_mode": "ask" while a run of the crew goes on ("choice": "pause" or "copy" then). "dryRun" opens nothing.
          const tool = body.tool === 'codex' ? 'codex' : 'claude';
          const choice = ['pause', 'copy'].includes(body.choice) ? body.choice : null;
          // "Call engineering" (from the app and from the notice of the manager failing alike): the whole picture comes with it.
          const about = body.incident ? engineeringNow() : null;
          // With a task of the crew going on in the project, the live conversation with its agent ({ talk }, or { choose }
          // among several); "separate": the session with the agent in charge, as before; "run": the task chosen. "member": the
          // agent the owner chose (its key), else the agent in charge; with another member's session open, { switch } asks
          // first, and "switch": true ends that one (its summary kept) and opens this one.
          return reply(res, 200, await openWork(String(body.project ?? ''), { tool, choice, requestKey: body.requestKey ?? null, subject: cleanSubject(body.subject), dryRun: !!body.dryRun, about, separate: !!body.separate, run: body.run ? String(body.run) : null, member: body.member ? String(body.member) : null, replace: body.switch === true }));
        }
        case '/api/session/subject': {
          const session = readSession(String(body.id ?? ''));
          if (!assistantView(loadConfig()) || !session?.work || session.mode !== 'app' || typeof body.subject !== 'string') throw new Error(t('Session not found.'));
          const subject = cleanSubject(body.subject);
          updateWork(session.id, { subject });
          return reply(res, 200, { subject });
        }
        case '/api/work-now/release':
          // "Let it go on": the crew's runs paused by a "Work now" session go on now, in their own working copy.
          return reply(res, 200, { released: await releaseWork(String(body.id ?? '')) });
        case '/api/terminal':
          // "Open in terminal" (src/terminal.mjs): the owner's free Claude Code in a window of its own, on a project or, with
          // no "project", on Chiefmate itself. Only with the owner's key, never from another device; "dryRun" opens nothing.
          return reply(res, 200, await openTerminal(body.project ? String(body.project) : null, { by: body.origin === 'cli' ? 'terminal' : body.origin === 'shortcut' ? 'shortcut' : 'app', dryRun: !!body.dryRun }));
        case '/api/terminal/release':
          // "Let the crew go on": the crew's runs a free terminal holds go on now, while its window stays open.
          return reply(res, 200, { released: await releaseTerminal(String(body.id ?? '')) });
        case '/api/session/say': {
          // The owner's "@Name ..." calls a member of the project's crew (src/consult.mjs): it goes to that member, with no
          // turn of the session's agent, which gets the answer with the owner's next message. An unknown name: a message.
          if (body.by !== 'manager') {
            const called = await ownerMention(String(body.id ?? ''), body.text, { images: body.images });
            if (called) return reply(res, 200, called);
          }
          // The owner's images go with it ("images": ids uploaded to /api/attachments); never the manager's. A "Work now"
          // conversation quiet for a day starts again clean with the owner's message (src/worknow.mjs).
          return reply(res, 200, await sayToWork(String(body.id ?? ''), body.text, { by: body.by === 'manager' ? 'manager' : 'owner', images: body.by === 'manager' ? null : body.images, replyTo: body.by === 'manager' ? null : body.replyTo }));
        }
        case '/api/session/reply':
          // The manager's answer to a live session that wrote to it (src/sessions.mjs, replyToSession): never the owner's
          // message, and only to a session in the app, open, that wrote to the manager in the last hours.
          if (body.by !== 'manager') return reply(res, 400, { error: t('Only the manager answers a session this way: write to it in the app.') });
          return reply(res, 200, replyToSession(String(body.id ?? ''), body.text));
        case '/api/consult': {
          // An agent's consultation (cli.mjs consult): "member" and "question" start it and answer at once with its entry;
          // "wait" with its "id" waits a little for its end (the command asks again until it ends). Only its caller collects it.
          const from = { session: body.from.session ? String(body.from.session) : undefined, run: body.from.run ? String(body.from.run) : undefined, step: body.from.step };
          if (body.action === 'wait') return reply(res, 200, { consult: await waitConsult(from, String(body.id ?? '')) });
          const { entry, attached } = await startConsult({ from, member: body.member, question: body.question, by: 'agent' });
          return reply(res, 200, { consult: entry, attached });
        }
        case '/api/returns':
          // The files the owner returns (src/returns.mjs): sent with the message ("ids"), or one taken out before ("remove").
          try {
            return reply(res, 200, body.remove ? { removed: dropReturn(String(body.remove)) } : { results: await sendReturns(body.ids) });
          } catch (error) {
            if (typeof error.code !== 'number') throw error;
            return reply(res, error.code, { error: error.message });
          }
        case '/api/session/interrupt':
          return reply(res, 200, { interrupted: interruptSession(String(body.id ?? '')) });
        case '/api/session/resume':
          return reply(res, 200, await resumeWork(String(body.id ?? '')));
        case '/api/session/changes':
          return reply(res, 200, await workChanges(String(body.id ?? '')));
        case '/api/session/release-tree':
          return reply(res, 200, { released: await releaseWorkTree(String(body.id ?? '')) });
        case '/api/session/queue/remove':
          return reply(res, 200, { queue: removeQueued(String(body.id ?? ''), String(body.item ?? '')) });
        case '/api/file-moves': {
          // Never available from afar, including a forged dryRun. This is
          // outside the read-only viewer and has no entry in KEYLESS.
          if (remote || !isOwner(req.headers)) return reply(res, 403, { error: 'request refused' });
          if (updateInfo.installing || held()) throw new Error(t('Wait for the current operation to finish, then review the batch again.'));
          const session = readSession(body.id);
          const message = session && Number.isSafeInteger(body.n) && sessionHistory(session.id, body.n).items[0];
          return reply(res, 200, await moves.request(body, loadConfig(), session, message,
            text => noteSession(session.id, text, { by: 'system' })));
        }
        case '/api/session/permission':
          return reply(res, 200, answerPermission(String(body.id ?? ''), String(body.request ?? ''), body.allow === true));
        case '/api/files/open':
          // A file of your user folder, opened on this computer (src/files.mjs); "dryRun" only finds it, as the phone does.
          try {
            return reply(res, 200, openOnComputer(body.path, { dryRun: !!body.dryRun }));
          } catch (error) {
            if (typeof error.code !== 'number') throw error;
            return reply(res, error.code, { error: error.message, ...(error.reason ? { reason: error.reason } : {}), ...(error.tried ? { tried: error.tried } : {}) });
          }
        case '/api/deliveries/read': {
          // The owner opened deliveries, or marked them read (src/deliveries.mjs): the owner's, with the key.
          const asked = deliveriesReadBody(body, loadConfig().projects);
          if (asked.error) return reply(res, 400, { error: asked.error });
          return reply(res, 200, await readDeliveries(asked));
        }
        case '/api/project/open':
          // "app": "folder" (the file manager) or "vscode", in your own clone of the project.
          return reply(res, 200, openProjectApp(String(body.project ?? ''), String(body.app ?? ''), { dryRun: !!body.dryRun }));
        case '/api/project/dev': {
          // The project's development environment ("dev_start"): "action": "start" or "stop"; "background" runs it
          // with no window (from another device), its output kept in a log.
          const options = { dryRun: !!body.dryRun, background: !!body.background };
          if (body.action === 'start') return reply(res, 200, await startDev(String(body.project ?? ''), options));
          if (body.action === 'stop') return reply(res, 200, await stopDev(String(body.project ?? ''), options));
          return reply(res, 400, { error: t('Say "start" or "stop".') });
        }
        case '/api/project/context/preview':
          // What the changes to the project's context would do ("changes": modules, exclude, notes, agentNotes, extra); nothing is saved.
          return reply(res, 200, previewChanges(String(body.project ?? ''), body.changes ?? {}));
        case '/api/project/context/save':
          // Saves them in the settings and records them in data/projects/<id>/context-history.jsonl and in the
          // instructions' history (src/instructions.mjs), with the owner's reason when given.
          return reply(res, 200, saveChanges(String(body.project ?? ''), body.changes ?? {}, { by: body.origin === 'cli' ? 'cli' : 'app', reason: cleanReason(body.reason) }));
        case '/api/instructions/note': {
          // Why a change to the instructions was made, or where it came from, said after it was recorded: the owner's,
          // or the manager's from the command line (KEYLESS).
          const by = remote || isOwner(req.headers) ? 'owner' : 'manager';
          try {
            return reply(res, 200, noteInstruction(String(body.id ?? ''), { reason: body.reason, run: body.run, pr: body.pr, plan: body.plan, audit: body.audit, by }));
          } catch (error) {
            return reply(res, typeof error.code === 'number' ? error.code : 400, { error: error.message });
          }
        }
        case '/api/instructions/read':
          // The owner read the instructions' history: the entries opened ("ids"), or every one recorded until "until".
          try {
            return reply(res, 200, markInstructionsRead({ until: body.until ?? null, ids: body.ids ?? null }));
          } catch (error) {
            return reply(res, typeof error.code === 'number' ? error.code : 400, { error: error.message });
          }
        case '/api/session/end':
          return reply(res, 200, await endSession(String(body.id ?? '')));
        case '/api/prompt-builder/compose':
          // A choice of blocks ("chosen", and "off": automatic blocks turned off) put together; remembered for "project".
          return reply(res, 200, composeFromApp(loadConfig(), { project: String(body.project ?? ''), chosen: body.chosen, off: body.off, remember: body.remember !== false }));
        case '/api/prompt-builder/session': {
          // A live session in the project's folder with the prompt written in the prompt builder as its first message.
          // With "dryRun": what it would open, and nothing opens.
          const config = loadConfig();
          const tool = String(body.tool ?? '');
          const profile = profileFor(config, String(body.project ?? ''), tool);
          if (!String(body.prompt ?? '').trim()) return reply(res, 400, { error: t('The prompt is empty.') });
          if (body.dryRun) {
            const { folder, prompt } = planSession(config, profile, { prompt: String(body.prompt) });
            return reply(res, 200, { dryRun: true, profile, tool, cwd: folder.dir, prompt: withManager(prompt.text, config, '<session id>') });
          }
          return reply(res, 200, await openSession(profile, { origin: 'app', prompt: String(body.prompt), window: !!body.window }));
        }
        case '/api/audience/refresh': {
          const done = await refreshNow(typeof body.project === 'string' ? body.project : null, { config: loadConfig() });
          if (done.code) return reply(res, done.code === 'unknown' ? 404 : done.code === 'wait' ? 429 : 400, { error: done.error, code: done.code, ...(done.retryAfter ? { retryAfter: done.retryAfter } : {}) });
          return reply(res, 200, audienceView({ config: loadConfig(), project: body.project }).projects[0]);
        }
        case '/api/prompts-sync':
          return reply(res, 200, await syncPrompts());
        case '/api/cancel':
          return reply(res, 200, { status: cancel(body.id) });
        case '/api/queue': {
          // Changes to the queue (src/queue.mjs): move a run, hold it (with the reason) or release it, "Do now" and its
          // end, cancel. The owner's, from the app with the owner's key; the manager's (cli.mjs queue, "by": "manager",
          // without the key: ownerOnly) never undo the owner's changes.
          const by = body.by === 'manager' ? 'manager' : 'owner';
          const id = String(body.id ?? '');
          switch (body.action) {
            case 'move': {
              const where = { before: body.before ?? null, after: body.after ?? null, top: !!body.top, up: !!body.up, down: !!body.down };
              return reply(res, 200, { queue: moveInQueue(id, where, by).map(summary) });
            }
            case 'hold':
            case 'release': {
              // the owner's has an Undo (src/modeundo.mjs)
              const before = by === 'owner' ? modeBefore('hold', id) : null;
              const run = summary(holdRun(id, body.action === 'hold', by, body.reason ?? null));
              return reply(res, 200, { ...run, ...(before ? { undo: keepUndo('hold', before, id) } : {}) });
            }
            case 'do-now':
              return reply(res, 200, doNow(id, String(body.scope ?? ''), by));
            case 'do-now-end':
              return reply(res, 200, endDoNow(by));
            case 'no-wait':
              return reply(res, 200, summary(dropWait(id, by)));
            case 'cancel':
              return reply(res, 200, { status: cancelQueued(id, by) });
            default:
              return reply(res, 400, { error: t('Say "move", "hold", "release", "do-now", "do-now-end", "no-wait" or "cancel".') });
          }
        }
        case '/api/effort': {
          // An agent's effort, for the installation or one project (src/effort.mjs); it counts from the next step.
          const change = setEffort({ member: body.member, level: body.level, project: body.project || null, chat: !!body.chat, by: 'owner' });
          return reply(res, 200, change);
        }
        case '/api/agents': {
          // The agents (src/agents.mjs): hiring, adjusting, deactivating and activating one.
          const config = loadConfig();
          const by = body.by === 'manager' ? 'manager' : 'owner';
          return reply(res, 200, changeAgent({ action: body.action, key: body.key, project: body.project || null, fields: body.fields ?? {}, by, reason: cleanReason(body.reason), via: body.origin === 'cli' ? 'cli' : 'app' }));
        }
        case '/api/level': {
          // The manager's approval level for a run (cli.mjs level), shown on the owner's decision card.
          const run = setRunLevel(body.run, body.level);
          // Work someone else reviews shows no level on its card (src/decisions.mjs): the answer says so.
          const config = loadConfig();
          const byOther = config.projects?.[run.project]?.merge_by_owner === false;
          return reply(res, 200, { run: run.id, title: run.title, level: run.level, byOther, toSend: byOther && awaitsSend(config, run) });
        }
        case '/api/resume': {
          // Who gives a pass past the limits (src/queue.mjs): the owner (the app, the owner's terminal, the remote
          // access), the manager (cli.mjs resume --ignore-limits) or another agent's command line.
          const by = remote || isOwner(req.headers) ? 'owner' : body.by === 'manager' ? 'manager' : 'agent';
          return reply(res, 200, { status: resume(body.id, !!body.ignoreLimits, by) });
        }
        case '/api/open-pr': {
          // The manager's open-pr on the owner's words (src/localpr.mjs, sendOnWords): checked here, where the conversation
          // is and where it is known that the manager is answering. A dry run sends nothing and records no OK: it keeps what
          // it showed, and for a run's delivery that is the preview its card shows the owner, whose own Confirm (with the
          // owner's key, /api/decide) sends exactly it. Never from afar nor from another site.
          const site = req.headers['sec-fetch-site'];
          if (remote || (site && site !== 'same-origin' && site !== 'none')) return reply(res, 403, { error: 'request refused' });
          if (body.dryRun !== true && body.by !== 'manager') return reply(res, 403, { error: "Only the manager opens a pull request on the owner's word: the owner clicks \"Send and open the pull request\" on the delivery's card." });
          return reply(res, 200, await sendOnWords(body, { config: loadConfig() }));
        }
        case '/api/pr-link':
        case '/api/pr-accepted':
        case '/api/pr-wait': {
          // The follow-up of the deliveries someone else reviews (src/ongithub.mjs): the manager's (cli.mjs pr-link,
          // pr-accepted, pr-wait) or the owner's, never from afar. A mark of acceptance has its pull request read again
          // from scratch, a run settled from it opened again (src/attention.mjs, readAgain).
          if (remote) return reply(res, 403, { error: t('This opens on the computer where Chiefmate runs: do it there.') });
          const by = body.by === 'manager' ? 'manager' : 'owner';
          const config = loadConfig();
          if (url.pathname === '/api/pr-link') return reply(res, 200, await linkByHand({ run: body.run, pr: body.pr, clear: body.clear === true, by }, config));
          if (url.pathname === '/api/pr-wait') return reply(res, 200, await setWait({ run: body.run, pr: body.pr, clear: body.clear === true, by }, config));
          const marked = await markAccepted({ pr: body.pr, run: body.run, commit: body.commit ?? null, not: body.not === true, clear: body.clear === true, by }, config);
          return reply(res, 200, { ...marked, reopened: readAgain(marked.url) });
        }
        case '/api/merge': {
          // Merges a finished run's work, or a pull request that is no run's ("pr"), with the owner's authorization
          // (src/merge.mjs): "preview" only shows it. "describe": what the card of such a pull request says
          // (src/openprs.mjs), in the manager's words; it merges nothing. The manager's merge (no owner's key) checks the
          // owner's words for it but for a run of level 1 (managerMergeBlock); they go on record with the merge.
          if (body.describe && !body.preview) return reply(res, 200, describePr(body.pr, { summary: body.summary, recommend: body.recommend, level: body.level }));
          if (body.preview) return reply(res, 200, body.pr ? await previewPr(body.pr) : await previewMerge(body.run));
          const by = body.by === 'manager' ? 'manager' : 'owner';
          const ownerSaid = by === 'manager' && typeof body.ownerSaid === 'string' ? body.ownerSaid : null;
          if (body.pr) {
            const done = await mergePr(body.pr, { by, head: body.head, ownerSaid });
            settlePr(done.url, 'merged');
            recordPrMerge(done, { by, via: remote ? 'remote' : 'cli', ownerSaid });
            return reply(res, 200, done);
          }
          const merged = await mergeRun(body.run, { by, savePending: body.savePending === true, ownerSaid });
          // On record with the owner's decisions (src/decisions.mjs): the run's page or the manager's merge command.
          recordMerge(body.run, { by, via: remote ? 'remote' : by === 'manager' ? 'cli' : 'app', ownerSaid });
          return reply(res, 200, merged);
        }
        case '/api/close-pr': {
          // Closes a run's pull request replaced by a newer run's (src/merge.mjs): "preview" only shows it.
          if (body.replacedBy) {
            if (body.preview) return reply(res, 200, previewClose(body.run, body.replacedBy));
            return reply(res, 200, await closeReplaced(body.run, body.replacedBy, { by: body.by === 'manager' ? 'manager' : 'owner' }));
          }
          // With nothing to replace it (src/decisions.mjs): on the owner's key, on the owner's words while the manager
          // answers them, or on a question card of its own ("ask"). Never from afar nor from another site.
          const site = req.headers['sec-fetch-site'];
          if (remote || (site && site !== 'same-origin' && site !== 'none')) return reply(res, 403, { error: 'request refused' });
          const close = { run: body.run ?? null, pr: body.pr ?? null, reason: body.reason, ownerSaid: body.ownerSaid ?? null };
          if (body.preview) return reply(res, 200, await closeTarget(close, loadConfig()));
          if (body.ask) return reply(res, 200, { question: await askClose(close, loadConfig()) });
          const by = isOwner(req.headers) ? 'owner' : 'manager';
          return reply(res, 200, await closeUnreplaced(close, { by, via: 'cli', config: loadConfig() }));
        }
        case '/api/delivery': {
          // A local delivery a newer run replaces, one the owner said to discard, or of a project set aside: the manager
          // sets it aside, with its reason, and the owner (or the manager, on their word) brings it back. Nothing is deleted.
          const by = isOwner(req.headers) ? 'owner' : 'manager';
          if (body.action === 'restore') return reply(res, 200, await restoreLocal(body.run));
          if (body.action !== 'discard') return reply(res, 400, { error: 'Use action "discard" or "restore".' });
          return reply(res, 200, await discardLocal(body.run, { reason: body.reason, replacedBy: body.replacedBy ?? null, ownerSaid: body.ownerSaid ?? null, by }, loadConfig()));
        }
        case '/api/manager': {
          // Accepted at any time: while the manager answers, the owner's message reaches it at its next safe point and
          // an agent's waits in the queue for the end of the answer. "from": an agent's
          // (a live session or a step, from the command line), marked as the agent's, never as the owner's. A member
          // of a project's crew with a team lead writes to its lead first (src/leads.mjs), who answers or passes it on.
          const sender = body.from ? agentSender(body.from) : null;
          const lead = sender ? leadFirst(body.from) : null;
          if (lead) {
            const item = toLead(lead.project, { kind: 'message', text: body.message, sender, run: lead.run, step: lead.step, agent: lead.agent });
            return reply(res, 202, { ok: true, id: item.id, lead: lead.name, project: lead.project });
          }
          // The owner's images ("images": ids uploaded to /api/attachments) go with the message; an agent's take none.
          // "about": what the owner's message is about (src/matters.mjs), the project and matter of the page it was written on.
          return reply(res, 202, { ok: true, ...sendToManager(body.message, { sender, images: sender ? null : body.images, replyTo: sender ? null : body.replyTo, about: sender ? null : body.about }) });
        }
        case '/api/defect': {
          // A defect of Chiefmate an agent reports on its own (src/defects.mjs): recorded, and news for the manager;
          // from a member of a project's crew with a team lead, the lead sees it first (src/leads.mjs).
          const sender = agentSender(body.from ?? {});
          const lead = leadFirst(body.from ?? {});
          const r = reportDefect(body.text, sender, { holdFor: lead?.project ?? null });
          if (lead && r.held) toLead(lead.project, { kind: 'defect', text: r.defect.text, sender, run: lead.run, step: lead.step, agent: lead.agent, defect: r.defect.id });
          return reply(res, 200, { ...r, ...(lead && r.held ? { lead: lead.name, project: lead.project } : {}) });
        }
        case '/api/defect/close':
          return reply(res, 200, { defect: closeDefect(body.id, body.note, body.by === 'manager' ? 'manager' : 'owner') });
        case '/api/inbox': {
          // The manager (or the owner) takes an item of a team lead's inbox itself (src/leads.mjs), when it can't wait
          // for the lead's next step: it leaves the lead, and a defect becomes the manager's own.
          if (!loadConfig().projects?.[body.project]) return reply(res, 404, { error: t('Unknown project: {id}', { id: String(body.project ?? '') }) });
          const item = takeFromLead(body.project, body.id, body.by === 'manager' ? 'manager' : 'owner');
          if (item.kind === 'defect' && item.defect != null) releaseDefect(item.defect, { news: false });
          return reply(res, 200, { item });
        }
        case '/api/manager/edit':
        case '/api/manager/remove': {
          const id = String(body.id ?? '');
          const pending = url.pathname.endsWith('/edit') ? editPending(id, body.message) : removePending(id);
          return pending ? reply(res, 200, { pending }) : reply(res, 404, { error: t('This message is no longer in the queue: it was delivered or removed.') });
        }
        case '/api/owner/window':
          // The app's window, opened here with a pairing code (scripts/open.vbs, or the app without the key).
          if (remote) return reply(res, 403, { error: t('This opens on the computer where Chiefmate runs: do it there.') });
          return reply(res, 200, openAppWindow({ port, section: String(body.section ?? '') }));
        case '/api/owner/pair': {
          // The app trades its window's pairing code for the key, once.
          const key = remote ? null : redeemCode(body.code);
          if (!key) {
            return reply(res, 403, { error: t('This pairing code is not valid: open Chiefmate again from its shortcut.') });
          }
          return reply(res, 200, { key, header: OWNER_HEADER });
        }
        case '/api/watchdog':
          // The watchdog (src/watch.mjs), a process apart from Chiefmate, tells the manager what it found and did.
          return reply(res, 200, { event: reportEvent('watchdog', clip(String(body.text ?? ''), 3000)) });
        case '/api/update-now':
          // Installs the approved update now, pausing the work going on (src/update.mjs); "interruptManager" interrupts
          // the manager's answer instead of waiting for it.
          return reply(res, 200, await updateNow({ interruptManager: !!body.interruptManager }));
        case '/api/update-check':
          return reply(res, 200, await checkNow());
        case '/api/away':
          // The owner stepped out or is back: the manager is told at once (src/news.mjs). "use": the owner used the app
          // again, which ends only the away mode energy saving turned on (backOnUse). by "manager": its switch (cli.mjs away),
          // even with the key: off freely, on only on the owner's words (awayByManager), since in away mode its restart
          // of the computer skips the owner's card.
          {
            if (body.by === 'manager') {
              return reply(res, 200, { away: awayByManager(!!body.on, loadConfig(), { ownerSaid: body.ownerSaid }) });
            }
            const before = modeBefore('away');
            if (body.use === true) {
              const { away, back } = backOnUse();
              return reply(res, 200, { away, back, ...(back ? { undo: keepUndo('away', before) } : {}) });
            }
            const away = setAway(!!body.on);
            return reply(res, 200, { away, undo: keepUndo('away', before) });
          }
        case '/api/power': {
          // The power modes (src/power.mjs). From another device, only standby: a Chiefmate stopped there could not be
          // started again from it.
          const action = String(body.action ?? '');
          if (remote && ['stop', 'shutdown', 'reboot'].includes(action)) return reply(res, 403, { error: t('Shutting down is done on the computer itself: from another device, Chiefmate could not be started again.') });
          const runs = liveRuns().map(l => ({ run: l.run, title: l.title, project: l.project }));
          const sessions = () => sessionsState().open.map(x => ({ id: x.id, name: x.name, cwd: x.cwd, mode: x.mode, tool: x.tool, phase: x.phase ?? null }));
          if (action === 'preview') return reply(res, 200, { ...(await powerPreview({ runs, sessions: sessions() })), away: !!awayInfo() });
          if (action === 'reboot') {
            // A restart of the computer, the manager's or the owner's, always with a reason. Refused while a live
            // session's turn goes on; the manager's, outside away mode, waits for
            // the owner's confirmation on a question card (askReboot in src/decisions.mjs).
            const by = body.by === 'manager' ? 'manager' : 'owner';
            const reason = clip(String(body.reason ?? '').trim(), 300);
            const refusal = rebootRefusal({ reason });
            if (refusal) {
              logPower({ action: 'reboot', outcome: 'refused', by, reason, why: refusal });
              return reply(res, 409, { error: refusal });
            }
            if (by === 'manager' && !awayInfo()) {
              const q = askReboot({ by, reason, runs, sessions: sessions() });
              logPower({ action: 'reboot', outcome: 'asked', by, reason, question: q.id });
              return reply(res, 200, { ...powerInfo(), asked: q.id });
            }
            return reply(res, 200, stopSystem('reboot', { by, reason }));
          }
          if (action === 'standby') return reply(res, 200, setStandby(true));
          if (action === 'on') return reply(res, 200, setStandby(false));
          if (action === 'cancel') return reply(res, 200, cancelStop());
          if (['stop', 'shutdown'].includes(action)) return reply(res, 200, stopSystem(action));
          return reply(res, 400, { error: t('Unknown power mode.') });
        }
        case '/api/energy': {
          // Energy saving (src/energy.mjs): preview (what it would do now, with the settings to try), set and cancel. A
          // request with the owner's key is the owner's; without it, the manager's (KEYLESS).
          const action = String(body.action ?? 'preview');
          const { enabled, hours, restart } = body;
          if (action === 'preview') {
            return reply(res, 200, await energyPreview({ facts: gatherFacts, readWindows: process.env.CHIEFMATE_SMOKE ? async () => ({ error: 'not read in the test' }) : readWindows, changes: { enabled, hours, restart } }));
          }
          const manager = body.by === 'manager';
          if (action === 'cancel') return reply(res, 200, cancelEnergy(manager ? 'manager' : 'owner'));
          if (action !== 'set') return reply(res, 400, { error: t('Unknown action: {action}', { action }) });
          if (manager) changeByManager(body);
          else changeEnergy({ enabled, hours, restart }, { by: remote ? `remote:${String(req.headers['tailscale-user-login'] ?? '').trim().toLowerCase()}` : body.by === 'cli' ? 'cli' : 'app' });
          return reply(res, 200, energyInfo());
        }
        case '/api/manager/interrupt':
          return reply(res, 200, { interrupted: interruptManager() });
        case '/api/new-conversation':
          newConversation();
          return reply(res, 200, { ok: true });
        case '/api/limits': {
          const config = loadConfig();
          const { weekly_usd, per_run_usd, ...kept } = config.limits ?? {}; // dollar limits from older versions
          config.limits = { ...kept, ...validLimits(body) };
          saveConfig(config);
          return reply(res, 200, config.limits);
        }
        case '/api/voice-input': {
          // Dictation's switch, from its first-use notice in the app.
          const config = loadConfig();
          config.ui = { ...config.ui, voice_input: !!body.enabled };
          saveConfig(config);
          return reply(res, 200, { ui: uiSettings(config) });
        }
        case '/api/steer': {
          // The owner's focus (src/steer.mjs), from the app's Focus panel or the command line ("focus", by the manager).
          const by = remote ? `remote:${String(req.headers['tailscale-user-login'] ?? '').trim().toLowerCase()}` : ['manager', 'cli'].includes(body.by) ? body.by : 'owner';
          const live = liveRuns().map(l => ({ run: l.run, project: l.project }));
          // with "preview", only the runs going on the change would hold, for the owner's choice: finish or pause
          if (body.preview) return reply(res, 200, changeSteer(body, { by, live, dryRun: true }));
          const before = ['manager', 'cli'].includes(by) ? null : modeBefore('steer');
          const { paused } = changeSteer(body, { by, live, pause: id => pauseLive(id, 'focus') });
          return reply(res, 200, { steer: steerView(), paused, ...(before ? { undo: keepUndo('steer', before) } : {}) });
        }
        case '/api/spending': {
          // The session's mode, runs at once and pause, "Spend all until" the renewal and "Not now" (src/spending.mjs),
          // of one Claude account ("account"; the default one when not given).
          const before = modeBefore('session', body.account ?? null);
          changeSession(body, { by: remote ? `remote:${String(req.headers['tailscale-user-login'] ?? '').trim().toLowerCase()}` : 'app' });
          const config = loadConfig();
          return reply(res, 200, { ...spendingStatus(config, { account: findAccount(config, body.account) }), undo: keepUndo('session', before, body.account ?? null) });
        }
        case '/api/accounts': {
          // The Claude accounts (src/accounts.mjs): the sign-in window of one ("login"), its sign-in read again ("check"),
          // and the manager's (or the owner's) confirmation of who is signed in to its folder ("confirm", src/identity.mjs).
          // And the manager's switch of an account ("use", src/switch.mjs), its assisted sign-in ("assist") and the check
          // of one that ended ("verify", src/signin.mjs).
          const config = loadConfig();
          const by = body.by === 'manager' && !isOwner(req.headers) && !remote ? 'manager' : 'owner';
          if (body.use) {
            const switched = switchAccount(body.use, { project: body.project || null, manager: !!body.manager, sessions: !!body.sessions }, {
              why: body.why, by, config, signIns: logins, answering: chat.responding, running: !!body.project && !body.sessions && liveRuns().some(l => l.project === body.project), test: body.test === true,
            });
            nudgeQueue();
            return reply(res, 200, { switched, accounts: loginStates(loadConfig()) });
          }
          if (body.assist) {
            const assist = startAssist(body.assist, { email: body.email ?? null, expectPlan: body.expectPlan ?? null, move: !!body.move, dir: body.dir ?? null, place: body.place ?? 'private', by }, {
              config, users: dir => folderUsers(dir, foldersInUse(config)), open: openSignInWindow,
            });
            return reply(res, 200, { assist, accounts: loginStates(config) });
          }
          if (body.verify) {
            const verified = await verifyAssist(body.verify, { exited: body.exited ?? null }, { config, read: readStatusIn });
            if (verified.status === 'verified') checkLogin({ only: verified.account, config: loadConfig() });
            nudgeQueue();
            return reply(res, 200, { verified, accounts: loginStates(loadConfig()) });
          }
          if (body.confirm) {
            const confirmed = confirmIdentity(body.confirm, { by: body.by === 'manager' && !isOwner(req.headers) && !remote ? 'manager' : 'owner', config });
            nudgeQueue();
            return reply(res, 200, { confirmed, accounts: loginStates(config) });
          }
          if (body.check) checkLogin({ only: findAccount(config, body.check).id, config });
          const opened = body.login ? openAccountLogin(config, body.login, { dryRun: !!body.dryRun }) : null;
          if (opened?.opened) for (const delay of [60_000, 180_000, 420_000, 900_000]) setTimeout(() => checkLogin({ only: opened.account }), delay).unref();
          return reply(res, 200, { accounts: loginStates(config), ...(opened ? { opened } : {}) });
        }
        case '/api/costs': {
          const { projects } = loadConfig();
          return reply(res, 200, projectCosts({ projects, weeks: body.weeks, project: body.project, sessions: listSessions() }));
        }
        case '/api/consumption': {
          // The consumption by purpose, area, project or agent (src/consumption.mjs), for the app's Usage section:
          // { by, days, total, rows, answers, accounts, names (account id: name), over (the areas and projects past usage_budget) }.
          const config = loadConfig();
          const days = body.days ?? 7;
          const reach = Date.now() - (Number(days) + 7) * 86_400_000;
          if (!Number.isFinite(reach)) throw new Error(t('Choose between 1 and 90 days.'));
          const entries = spendSince(reach, { runs: listRuns() });
          const samples = accountSamples(config, reach);
          const result = consumption({ by: body.by ?? 'purpose', days, entries, samples });
          const of = by => (result.by === by ? result : consumption({ by, days, entries, samples }));
          const over = [...overBudget(of('area'), config.usage_budget ?? {}), ...overBudget(of('project'), config.usage_budget ?? {})];
          return reply(res, 200, { ...result, names: Object.fromEntries(listAccounts(config).map(a => [a.id, a.name])), over });
        }
        case '/api/plan-usage': {
          // What each project took of each account's plan in a period (src/consumption.mjs planUsage), for the chart
          // atop Usage → Project costs: the period's windows reach back up to 92 days, plus a week for their readings.
          const config = loadConfig();
          const reach = Date.now() - 100 * 86_400_000;
          const list = listAccounts(config);
          const entries = spendSince(reach, { runs: listRuns() });
          const samples = accountSamples(config, reach);
          const result = planUsage({
            period: body.period ?? 'week', from: body.from, to: body.to, entries,
            samples, accounts: list.map(a => a.id), legacy: legacyAccount(config)?.id ?? null,
          });
          // The projects' ceilings (usage_budget "project:<id>") and the projects over theirs in the last 7 days, to mark the bars.
          const ceilings = budgetCeilings(config.usage_budget).projects;
          const over = Object.keys(ceilings).length
            ? overBudget(consumption({ by: 'project', days: 7, entries, samples }), config.usage_budget)
            : [];
          return reply(res, 200, { ...result, names: Object.fromEntries(list.map(a => [a.id, a.name])), ceilings, over });
        }
        case '/api/costs/expense':
          return reply(res, 200, changeExpense(body, { projects: loadConfig().projects, by: 'owner' }));
        case '/api/autopilot':
          // Save the autopilot's settings and record who changed them (src/autopilot.mjs).
          {
            const before = modeBefore('autopilot');
            changeAutopilot(body, { by: remote ? `remote:${String(req.headers['tailscale-user-login'] ?? '').trim().toLowerCase()}` : 'app' });
            return reply(res, 200, { ...autopilotStatus(), undo: keepUndo('autopilot', before) });
          }
        case '/api/stop-project': {
          // With "preview", only lists what would stop. Otherwise stops the processes you confirmed, never Chiefmate or the crew.
          if (body.preview) return reply(res, 200, { processes: await stoppable(String(body.project ?? '')) });
          if (!Array.isArray(body.pids) || !body.pids.length) return reply(res, 400, { error: t('Confirm which processes to stop.') });
          return reply(res, 200, { stopped: await stopProject(String(body.project ?? ''), body.pids) });
        }
        case '/api/browser': {
          // One of the crew's browsers: closed, or brought to the front on this computer.
          const pid = Number(body.pid);
          if (body.action === 'focus') return reply(res, 200, { browser: await focusBrowser(pid) });
          if (body.action === 'close') return reply(res, 200, { browser: await closeBrowser(pid) });
          return reply(res, 400, { error: 'unknown action' });
        }
        case '/api/planning/claim': {
          // The local app handles explicit overrides. No agent, remote request
          // (including dry runs) or ordinary planning action can take a claim.
          const override = ['free', 'transfer'].includes(body.action);
          if (remote || !isOwner(req.headers) || (override && (!origin || req.headers['sec-fetch-site'] !== 'same-origin'))) {
            return reply(res, 403, { error: 'request refused' });
          }
          return reply(res, 200, { item: body.action === 'show' ? planItem(body.id) : changeClaim(body) });
        }
        case '/api/planning':
          return reply(res, 200, { item: await changePlan({ ...body, via: remote ? 'remote' : body.via === 'cli' ? 'cli' : 'app' }) });
        case '/api/undo':
          // The owner takes a decision back while it has had no effect (src/decisions.mjs): the card comes back. A switch
          // (away, focus, usage modes, autopilot, a hold) goes back to the state before it (src/modeundo.mjs).
          if (isModeUndo(body.id)) return reply(res, 200, undoMode(body.id, { by: 'owner' }));
          return reply(res, 200, undoDecision(body.id, { by: 'owner', via: remote ? 'remote' : 'app' }));
        case '/api/radar':
          return reply(res, 200, { idea: changeRadar(body) });
        case '/api/reset-grants':
          return reply(res, 200, { resets: changeResets(body) });
        case '/api/usage-reader': {
          if (body.enabled !== undefined) {
            const config = loadConfig();
            config.usage_reader = { ...config.usage_reader, enabled: !!body.enabled };
            saveConfig(config);
          }
          // The sign-in window, from the app's card (it closes by itself after a few minutes), of one account's profile.
          const account = readerAccount(undefined, body.account ?? null);
          if (account.missing) return reply(res, 400, { error: t('Unknown Claude account: {id}', { id: account.id }) });
          if (body.login) openLogin(undefined, {}, account);
          if (body.read) {
            if (!signedIn(account)) return reply(res, 400, { error: t('Not signed in yet. Run: node src/cli.mjs claude-login') });
            readUsagePage(undefined, { account }).catch(() => {});
          }
          return reply(res, 200, { ...readerSettings(), reading: isReading() });
        }
        case '/api/window-reset': {
          // An account's window reset of claude.ai (src/windowreset.mjs): what it would find ("preview"), one used now
          // ("use": the owner's button, the manager's "reset-window --yes"; it waits for the page), or the owner's
          // automatic mode and its values.
          const config = loadConfig();
          const account = readerAccount(config, body.account ?? null);
          if (account.missing) return reply(res, 400, { error: t('Unknown Claude account: {id}', { id: account.id }) });
          if (body.preview) {
            const f = resetFacts(config, account, { runs: listRuns() });
            return reply(res, 200, { ...f, whyText: f.worth ? null : whyText(f, 'en'), reader: { enabled: readerSettings(config).enabled, signedIn: signedIn(account) } });
          }
          if (body.use === true) return reply(res, 200, { attempt: await useWindowReset(account.id, { config, by: body.by === 'manager' ? 'manager' : 'owner' }) });
          const by = remote ? `remote:${String(req.headers['tailscale-user-login'] ?? '').trim().toLowerCase()}` : 'owner';
          return reply(res, 200, { settings: changeWindowReset({ ...body, account: account.id }, { config, by }) });
        }
        default:
          return reply(res, 404, { error: 'not found' });
      }
    } catch (error) {
      reply(res, 400, { error: error.message });
    }
  };
  const server = http.createServer((req, res) => handle(req, res));
  server.listen(port, '127.0.0.1');
  // The remote access: a second listener, also on this computer only, for Tailscale Serve alone. The smoke test's
  // temporary Chiefmate never opens the installation's: it takes its own from CHIEFMATE_REMOTE_ACCESS.
  const smokeRemote = process.env.CHIEFMATE_SMOKE ? JSON.parse(process.env.CHIEFMATE_REMOTE_ACCESS || 'null') : null;
  const remote = remoteSettings(process.env.CHIEFMATE_SMOKE ? smokeRemote : config.remote_access, port);
  // The smoke test's process stands in for Tailscale Serve there.
  if (remote && smokeRemote) remote.servePid = Number(smokeRemote.serve_pid) || 0;
  let remoteServer = null;
  if (remote) {
    remoteServer = http.createServer((req, res) => handle(req, res, remote));
    // Serve's connections stay open between the app's reads, so each is checked once (fromServe).
    remoteServer.keepAliveTimeout = 65_000;
    remoteServer.on('error', error => console.error(`Remote access is off: ${error.message}`));
    remoteServer.listen(remote.port, '127.0.0.1', () => console.log(`Remote access through Tailscale Serve at https://${remote.host} (127.0.0.1:${remote.port})`));
  }
  // Both listeners (such as before a restart for an update), so the next Chiefmate can open them.
  const close = () => {
    clearInterval(devNotices);
    remoteServer?.close();
    remoteServer?.closeAllConnections();
    return new Promise(resolve => server.close(() => resolve()));
  };
  return { server, port, remote, close, movingFiles: moves.busy };
}
