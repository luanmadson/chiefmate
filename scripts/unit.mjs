// Unit tests with no dependency (node:test): the file viewer's checks of paths, its choice among a project's copies and
// its readers of tables; a copy behind its origin and the fast forward of a clone; the approval levels; the app's dictation;
// the band of what a live session asks; the warning before Claude Code's sign-in expires; each agent's effort; the agents as entities
// (their crews, memory, record and ranks); the redacted backup of the settings, and its copies that fail, told once per
// cause; the percentages on claude.ai's usage page (what is left against what is used); the usage resets' countdowns;
// the session's spending modes, the queue's fair turn and the session's spare; the manager's answer cut off by the plan's
// usage limit; the team leads' delegated review and the crew writing to its lead first; what a step that comes back to
// its work knows of it (its work, its log, its conversation, carried to another account); a "Work now" session gone
// quiet, or quiet for a day; a crew member consulted in real time.
// Usage: npm test. Everything is made up, in a temporary folder removed at the end.
import './unit-data.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import {
  browserOutput, browserState, dropBrowserOutput, findBrowsers, initials, isPlaywright, launchArgs, OUTPUTS, PALETTE, projectColor, shouldClose, themeManifest, windowName,
} from '../src/browsers.mjs';
import { askYield, browserSessionOf, hostEnds, KEEP_MS, profileOpen, program, relay } from '../src/browserhost.mjs';
import { closingState, closingTurn, closingWatch, compactCommand, compactWarn, NEARLY_DONE } from '../src/compaction.mjs';
import { liveTurn, stepApiError, stopAfterStep } from '../src/runs.mjs';
import { apiErrorKind, COMPACT_WINDOW, compactEnv, compactTokens, compactWindow, describeDoing, environment, isWaitAction, limitWarning, LOGIN_RENEW, loginDue, loginLine, loginRead, loginWarning, parseLoginStatus, readFeed } from '../src/claude.mjs';
import { fill as serverFill, formatDateTime, locale, t as serverT } from '../src/i18n.mjs';
import { agentMessage, answerText, composeMessage, LOUD_MARKS, midAnswerMessage, newsMessage, quietEvents, quietItems, renewShare, RENEW_TOKENS, situationChanges, WHOLE_SITUATION_MS, cutDue, cutNotice, failurePlace, limitCut, limitWait, managerFailing, managerIncident, noteAnswered, noteFailure, outOfUsage } from '../src/manager.mjs';
import { accountHold, crewLeft, engineeringBrief, findProblems, listener, queueHold, wentDown } from '../src/watch.mjs';
import { backupAlerts, backupLine, backupText, loginText } from '../src/plan.mjs';
import { backupCause, backupConfig, backupProblems, explicitAgent, faceSeed, loadAgents, memberId, projectCrew, redactConfig } from '../src/config.mjs';
import { changeExpense, costActivity, listExpenses, nextExpenseDate, projectCosts } from '../src/costs.mjs';
import {
  agentHistory, agentKey, agentMemoryFile, agentMemoryLines, agentPerformance, agentRecords, agentSettings, agentsView, changeAgent, findAgent, rankAdvice,
  rankProposal, roster, settleRank, takeAgentMemory, teamLines, trimMemory,
} from '../src/agents.mjs';
import { askedLevels, conflictLevels, effortChangeLine, effortHistory, effortSource, levelsLabel, parseEffort, runEffortChanges, setEffort, taskEffort, taskLevels, taskModel } from '../src/effort.mjs';
import { checkPath, compareKind, embedImages, kindOf, listFolder, newestCopy, opening, openOnComputer, projectPlaces, rawHeaders, rootsFor, runFiles, viewerRoots, viewFile } from '../src/files.mjs';
import { group, startedAt } from '../src/machine.mjs';
import {
  briefTick, briefVersion, buildIndex, codePath, compareCached, compareOf, composeBrief, conclusionOf, countsOf, deliveryKey, excerpt, expandFolder, fileFacts, folderFiles, folderTest, markdownFacts, markRead,
  MAX_COMPARE, metaFile, oneLine, pickDeliveries, readableName, runBrief, runCandidates, runCompare, runText, runType, studyFolders, tableSummary, withStatus,
  ASIDE, restingProjects, setAside,
} from '../src/deliveries.mjs';
import { parseCsv, readXlsx, zipEntries } from '../src/sheets.mjs';
import { copyHolders, copyWait, copyWaitText, heldByDoNow, holdOf, lastRan, passMark, passText, pickNext, placeFor, releaseWindowWaits, turnOrder } from '../src/queue.mjs';
import {
  changeSession, checkSpending, configuredStart, effectiveLimits, forecast, projectsWithWork, readSpending, SAFETY, sessionMode, sessionNow, SPEND_TO, spendingStatus,
} from '../src/spending.mjs';
import { eventClass, foldOlder, HELD_WHILE_AWAY, lastSlot, minutesOf, NEWS_CLASSES, NEWS_EVENTS, newsClass, newsDue, nextSlot, notesText, restartNews, summaryDue, summaryEvent, summaryTimes, waitingLine } from '../src/news.mjs';
import { conflictNote, fixConflicts, fixFor, fixState, queueFix } from '../src/merge.mjs';
import { askedTool, copyHolder, endLine, goesOn, holdsCopy, limitPass, limitWaitCleared, limitWaitNote, pauseAbout, pausedLine, routineEnd, stepAccount, stepLimits, stepTool, toolLines, updatedTurn } from '../src/runs.mjs';
import {
  bringConversation, carryConversation, checkLines, coldResume, coldRule, conversationFile, conversationLines, followConversation, markTold, newestConversation, readAttempt, recapLines, resumeSection,
  sessionEnd, unheardAnswers, untoldTalk, workLines, continuedFrom, continuedSection, warmSession,
} from '../src/resume.mjs';
import { addSpeech, askedBy, SPEECH_KEEP, SPEECH_MAX, SPEECH_SHOWN, speechLine, speechNow, speechRule, speechView } from '../src/speech.mjs';
import {
  agentTool, availableTools, chooseTool, codexEnvironment, codexEvents, codexPlan, codexStepArgs, correctionLine, fixKindOf, GROK_DENY, grokEvents, grokPlan, grokStepArgs,
  hasLevels, levelSummary, namedCorrections, parseTool, qualityRecords, qualitySummary, rereadRecords, retouchLine, runTools, stepRecords, stepsByTool, stepTokens,
  sumRecords, toolAvailable, toolEffort, toolModel,
} from '../src/tools.mjs';
import { pageDate, parseUsagePage } from '../src/usagepage.mjs';
import { changeWindowReset, checkDialog, checkWindowResets, readRecord, resetFacts, resetFlow, useWindowReset, windowResetSettings } from '../src/windowreset.mjs';
import { clipLines, parseLevel, readJson, ROOT } from '../src/util.mjs';
import {
  behindOrigin, bringBase, checkoutBranch, commitPending, commitsSince, conflictsNow, excludeText, fastForward, freshenBranch, keepOutOfGit, LOCAL_EXCLUDES, mergesCleanly, pendingChanges, projectLibraries,
  dropShelf, pruneScratch, restoreShelf, sameRepository, SCRATCH_DAYS, scratchOwner, shelfRef, shelveWork, takeScratch, withoutScratch,
} from '../src/workspace.mjs';
import {
  answerLines, applyAnswers, applyPlan, applyReview, awaitsDelegation, delegatedReview, finalReviewLines, finalStep, inboxLines, leadLines, leadReviews, leadReviewStep,
  leadPlanStep, leadSituation, markReview, MAX_ROUNDS, memberLines, openInbox, readInbox, reviewedBy, settleDelegation, takeAnswers, takeFromLead, takeReview, toLead, SCALE_RULE, taskTakers,
} from '../src/leads.mjs';
import { continuedLines, continuesWork } from '../src/leads.mjs';
import { verdictIn } from '../src/digest.mjs';
import { syntaxProblem } from './check.mjs';
import { fakePage, removeFolders, SAMPLE_CSV, sampleUsagePage, sampleXlsx, sweepSmokeFolders, zip } from './fixtures.mjs';
import { countdown, resetLabel, spare, SPARE_MIN_FREE, SPARE_WITHIN_MS, timeLeft } from '../ui/countdown.js';
import { compose, Dictation, nextState, recognizer, transcript } from '../ui/voice.js';
import './away-ui.test.mjs';
import './energy-ui.test.mjs';
import { AFAR_VERSION, appPath, offered, ONLY_ON_PC } from '../ui/afar.js';
import { IMAGE_SIDE, imageUrl, pastedImages, resizeTo } from '../ui/images.js';
import { asksHtml, asksLayout, GROUP_FROM, keepFolds, newFolds, toggleFold } from '../ui/asks.js';
import { helpHtml } from '../ui/help.js';
import { choiceHtml, menuKey, profileItems } from '../ui/choose.js';
import { consultCardHtml, crewMatches, isLong, mentionLabel, mentionListHtml, mentionQuery, mentionTarget } from '../ui/consults.js';
import {
  announce, blinkTitle, callKey, callLink, callLine, callOfLink, callsLayout, callsOf, callStack, chime, keepChoice, keepsAnswer, NOTIFY_KEY, notifyCalls, notifyOn, notifyState, SOUND_KEY, soundOn, waitLine,
} from '../ui/calls.js';
import { EVENT_TONES, eventTone, MARKS, RANK, strongest, takeMark, toneBadge, toneIcon, toneOf } from '../ui/tones.js';
import { chartData, chartOffer, chartSvg, formatValue, niceTicks, parseDate, parseNumber, pointLabel, tableViewHtml } from '../ui/charts.js';
import { docImage, mdTable } from '../ui/docs.js';
import { crewLine, FOLD_DEFAULTS, isFolded, projectLine, projectsLine, readFolds, sessionsLine } from '../ui/folds.js';
import { clamped, markMore, moreOf } from '../ui/strips.js';
import { bySection, heldGroups, moreRow, moreRows, noneHtml, sectionBlocks, stripTabs, tabGroups, tabHtml } from '../ui/tabs.js';
import { areaHead, groupBySection, optionGroups } from '../ui/sections.js';
import { frontLine, frontMenuItems, frontNowText, frontsKey, frontTag, frontWaitWords, isFront, joinsProject, keptHtml, overlapWords, runCountText } from '../ui/fronts.js';
import { face, faceStates, keepFaces } from '../ui/faces.js';
import { KINDS, lookOf } from '../ui/looks.js';
import { briefHtml, briefLines, compareLinks, Deliveries, deliveriesOf, deliveriesProject, deliveryLinks, forOwner, listCounts, ofType, projectChips, relatedOf, typeChips } from '../ui/deliveries.js';
import { changeCounts, changesLine, changesOf, filterChoices, gapBetween, hunkRange, inFilter, instructionsAddress, instructionsHash, markedRows, NO_PROJECT, originLinks, splitRows, viaWord, whoOf } from '../ui/instructions.js';
import {
  addDays, Audience, audienceAddress, audienceHash, countryName, dateIn, dayChartSvg, exitPages, hasGap, openDay, pageLink, share, rangeChoices, rangeDays, searchConsoleUrl, shownProject, trendBetween, trendShort, trendWords, weekWindows,
} from '../ui/audience.js';
import { bestScore, clearedFilters, NO_TRACK, RADAR_DEFAULTS, radarView, readRadarFilters, sortIdeas, trackChoices, trackOf } from '../ui/radar.js';
import { devLog, startDev } from '../src/projects.mjs';
import { connectionOwner, deliveriesReadBody, fromAfar, fromServe, isTailscaleService, ownAddresses, ownerOnly, readRaw, remoteRefusal, tailnetSource } from '../src/server.mjs';
import { denyRules } from '../src/access.mjs';
import { senderLabel } from '../src/defects.mjs';
import { LIVE_REFUSED, codexArgs, managerAddress, midTurnText, planSession, sessionAccess, sessionArgs, sessionsState, sessionTurnText, waitingOf, windowSessionOf } from '../src/sessions.mjs';
import { consultable, consultNewsText, consultOptions, consultRule, consultSection, consultSystem, holdReason, mentionOf, resolveMember } from '../src/consult.mjs';
import {
  attachmentAccess, conversationDir, deleteImages, imageFile, imageKind, imageLines, MAX_IMAGE_BYTES, MAX_IMAGES, pruneAttachments, saveImage, takeImages, validImageId, withImages,
} from '../src/attachments.mjs';
import { contentFits, dropReturn, gitReason, noteDownload, plainName, returnsTick, returnTargets, returnText, sendReturns, stageReturn, targetFor } from '../src/returns.mjs';
import { cleanupCard, folderProblem, folderSize, formatSize } from '../src/cleanup.mjs';
import {
  closedNews, findTerminalProfile, openedNews, parseTerminalSummary, readConversation, terminalContext, terminalHold, terminalLine, terminalSummary,
} from '../src/terminal.mjs';
import { DATA } from '../src/util.mjs';
import { fill } from '../ui/i18n.js';
import {
  forAgent, isOwner, openAppWindow, OWNER_HEADER, ownerHeaders, ownerKey, ownerKeyFile, pairingCode, protectedFolders, redeemCode, secretsFolder,
} from '../src/owner.mjs';
import { FRESH_HOURS, holdsCrew, staleWork, workLine } from '../src/worknow.mjs';

// these tests run in a temporary data folder (unit-data.mjs) and, as a second safety, what they report never reaches the manager nor the owner
process.env.CHIEFMATE_TEST = '1';
const windows = process.platform === 'win32';
const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-unit-'));
after(() => rmSync(temp, { recursive: true, force: true }));

test("the smoke test's temporary folders: old ones swept, a busy one left without stopping the others", () => {
  const dir = mkdtempSync(path.join(temp, 'sweep-'));
  const now = Date.now();
  const old = new Date(now - 25 * 3_600_000);
  const make = (name, aged) => {
    mkdirSync(path.join(dir, name, 'runs'), { recursive: true });
    writeFileSync(path.join(dir, name, 'runs', 'sample.json'), '{}');
    if (aged) utimesSync(path.join(dir, name), old, old);
  };
  for (const name of ['chiefmate-smoke-data-aB3dE6', 'chiefmate-smoke-files-aB3dE6', 'chiefmate-smoke-data-mine', 'chiefmate-smoke-datax-aB3dE6', 'another']) make(name, true);
  make('chiefmate-smoke-data-going1', false);
  writeFileSync(path.join(dir, 'chiefmate-smoke-data-aFile1'), 'a file');
  utimesSync(path.join(dir, 'chiefmate-smoke-data-aFile1'), old, old);
  assert.deepEqual(sweepSmokeFolders(dir, now), []);
  assert.deepEqual(readdirSync(dir).sort(), ['another', 'chiefmate-smoke-data-aFile1', 'chiefmate-smoke-data-going1', 'chiefmate-smoke-data-mine', 'chiefmate-smoke-datax-aB3dE6']);
  assert.deepEqual(sweepSmokeFolders(path.join(dir, 'missing'), now), []);
  const tried = [];
  assert.deepEqual(removeFolders(['busy', 'free'], folder => { tried.push(folder); if (folder === 'busy') throw new Error('EBUSY'); }), ['busy']);
  assert.deepEqual(tried, ['busy', 'free']);
});

test('a count says its word in the singular or the plural, never with "(s)"', () => {
  const files = n => fill('{count} {count:file|files} in {where}', { count: n, where: 'docs' });
  assert.deepEqual([0, 1, 2, '1', 12].map(files), ['0 files in docs', '1 file in docs', '2 files in docs', '1 file in docs', '12 files in docs']);
  // A number already formatted (pt-BR "1.000") is read as text, not as 1: plural.
  assert.equal(files('1.000'), '1.000 files in docs');
  assert.equal(serverT('{count} {count:process|processes}', { count: '1.000' }, 'pt-BR'), '1.000 processos');
  assert.equal(serverT('{count} agent {count:turn|turns}', { count: 1 }, 'pt-BR'), '1 turno');
  // A choice may hold its value, each name picks on its own, and a name with no value stays as it is.
  assert.equal(fill('{count:This process|These {count} processes} will end', { count: 3 }), 'These 3 processes will end');
  assert.equal(fill('{count:This process|These {count} processes} will end', { count: 1 }), 'This process will end');
  assert.equal(fill('{out} {out:line|lines} out, {in} {in:goes|go} in', { out: 1, in: 4 }), '1 line out, 4 go in');
  assert.equal(fill('{count} {count:file|files}, {title}', {}), '{count} {count:file|files}, {title}');
  assert.equal(fill('{title}', { title: '{count:a|b}' }), '{count:a|b}', 'a value is never read as a choice');
  // The server keeps the same rule (some of its copies run with no ui/ folder).
  for (const [text, values] of [['{count} {count:file|files}', { count: 1 }], ['{count:This|These {count}} {title}', { count: 4, title: 'x' }], ['{a:b|c}', {}]]) assert.equal(serverFill(text, values), fill(text, values));
  // The Brazilian Portuguese dictionary, on the server's side.
  assert.equal(serverT('{count} paused', { count: 1 }, 'pt-BR'), '1 pausado');
  assert.equal(serverT('{count} paused', { count: 2 }, 'pt-BR'), '2 pausados');
  assert.equal(serverT('{count} {count:item|items} of the board {count:waits|wait} for you in Needs you.', { count: 1 }, 'pt-BR'), '1 item do quadro espera você em Precisa de você.');
  assert.equal(serverT('{count} {count:item|items} of the board {count:waits|wait} for you in Needs you.', { count: 3 }, 'en'), '3 items of the board wait for you in Needs you.');
});

test('project costs split a run at Monday and estimate account usage before filtering projects', () => {
  const monday = new Date(2026, 10, 23).getTime();
  const hour = 3_600_000;
  const iso = offset => new Date(monday + offset * hour).toISOString();
  const projects = { alpha: {}, beta: {} };
  const runs = [
    { project: 'alpha', steps: [{ tool: 'claude', started: iso(-1), ended: iso(1), durationMs: 2 * hour, tokens: { cacheRead: 100 } }] },
    { project: 'beta', steps: [{ started: iso(1), costActivity: [
      costActivity({ durationMs: hour, tokens: { input: 100 } }, 'claude', iso(1), iso(2)),
      costActivity({ durationMs: hour, tokens: { input: 900 } }, 'codex', iso(2), iso(3)),
    ] }] },
    { project: 'alpha', created: iso(1), steps: [{}] },
  ];
  const sessions = [
    { project: 'alpha', mode: 'app', started: iso(1), costActivity: [costActivity({ durationMs: hour, tokens: { output: 100 } }, 'claude', iso(1), iso(2))] },
    { project: 'alpha', mode: 'window', started: iso(-2), ended: iso(2), status: 'ended' },
  ];
  const samples = { five_hour: [{ used: 0.6, resets: iso(4) }], seven_day: [{ used: 0.9, resets: iso(8) }] };
  const options = { projects, project: 'alpha', at: monday + 3 * hour, weeks: 2, runs, sessions, expenses: [], samples };
  const [alpha] = projectCosts(options).projects;
  assert.deepEqual(alpha.currentUsage, { five_hour: { agents: 20, live: 20 }, seven_day: { agents: 30, live: 30 } });
  const [current, previous] = alpha.weeks;
  assert.deepEqual([current.from, current.runs, current.agentHours, current.sessions, current.liveHours, current.windowHours], ['2026-11-23', 1, 1, 2, 1, 2]);
  assert.deepEqual([previous.from, previous.runs, previous.agentHours, previous.sessions, previous.windowHours], ['2026-11-16', 1, 1, 1, 2]);
  assert.deepEqual(current.usage.five_hour, { agents: 10, live: 20 });
  assert.deepEqual(previous.usage.five_hour, { agents: 10 });
  const beta = projectCosts({ ...options, project: 'beta', at: monday + 9 * hour }).projects[0];
  assert.equal(beta.weeks[0].agentHours, 2);
  assert.deepEqual(beta.currentUsage, {});
  assert.throws(() => projectCosts({ ...options, weeks: 0 }));
  assert.throws(() => projectCosts({ ...options, project: 'missing' }));
});

test('project costs keep recurring expenses by currency and reject invalid entries', () => {
  const dir = path.join(temp, 'expense-fixture');
  const projects = { alpha: {} };
  const options = { dir, projects, by: 'manager' };
  assert.deepEqual(listExpenses(dir), []);
  const body = { action: 'add', project: 'alpha', name: 'Hosting', amount: '12.34', currency: 'usd', frequency: 'monthly', due: '2026-01-31' };
  const monthly = changeExpense(body, options);
  const once = changeExpense({ ...body, currency: 'EUR', frequency: 'once', due: '2026-02-27' }, options);
  assert.equal(monthly.by, 'manager');
  assert.equal(nextExpenseDate(monthly, '2026-02-23'), '2026-02-28');
  assert.equal(nextExpenseDate(monthly, '2026-03-01'), '2026-03-31');
  assert.equal(nextExpenseDate({ frequency: 'yearly', due: '2024-02-29' }, '2026-02-25'), '2026-02-28');
  assert.equal(nextExpenseDate({ frequency: 'weekly', due: '2026-02-20' }, '2026-02-24'), '2026-02-27');
  assert.equal(nextExpenseDate(once, '2026-02-28'), null);
  assert.throws(() => changeExpense({ ...body, due: '2026-02-30' }, options));
  assert.throws(() => changeExpense({ ...body, amount: '-1' }, options));
  assert.throws(() => changeExpense({ action: 'remove', id: '../other' }, options));
  const report = projectCosts({ projects, weeks: 1, at: +new Date(2026, 1, 26), runs: [], samples: {}, expenses: listExpenses(dir) });
  assert.deepEqual(report.projects[0].weeks[0].expenses, { USD: 1234, EUR: 1234 });
  changeExpense({ action: 'remove', id: once.id }, options);
  assert.deepEqual(listExpenses(dir), [monthly]);
  assert.equal(ownerOnly('/api/costs'), true);
  assert.equal(ownerOnly('/api/costs/expense', { action: 'add', by: 'manager' }), true);
  // the manager's switch and assisted sign-in go without the key; anyone else's need it; the check of one only reads
  for (const body of [{ use: 'max', by: 'manager' }, { assist: 'team', by: 'manager' }, { verify: 'team' }]) assert.equal(ownerOnly('/api/accounts', body), false, JSON.stringify(body));
  for (const body of [{ use: 'max' }, { assist: 'team', by: 'owner' }, { assist: 'team', login: 'team', by: 'manager' }]) assert.equal(ownerOnly('/api/accounts', body), true, JSON.stringify(body));
});

// A project's working copy, its clone, a library, a folder outside every root and Chiefmate's own data folder.
const workspaces = path.join(temp, 'workspaces');
const work = path.join(workspaces, 'demo');
const clone = path.join(temp, 'clone');
const outside = path.join(temp, 'outside');
const data = path.join(clone, 'data');
const write = (file, text = 'x') => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};
for (const f of ['notes.txt', 'img/a.png', 'img/b.jpg', '.git/config', '.env', '.env.local', 'prod.env', 'keys/server.pem', 'id_rsa', 'id_ed25519.pub',
  'secrets/plan.txt', 'Segredos/x.txt', 'my-secret.json', 'node_modules/pkg/index.js']) write(path.join(work, f));
write(path.join(clone, 'readme.md'), '# Demo');
write(path.join(data, 'state.json'), '{}');
write(path.join(workspaces, '.library', 'docs', 'guide.md'), '# Guide');
write(path.join(outside, 'private.txt'), 'private');
// Links: a junction (no admin rights needed on Windows) or a symbolic link to a folder outside, one to Chiefmate's data
// and one to a folder inside the root.
const linkDir = (target, link) => symlinkSync(target, link, windows ? 'junction' : 'dir');
linkDir(outside, path.join(work, 'escape'));
linkDir(data, path.join(work, 'to-data'));
linkDir(path.join(work, 'img'), path.join(work, 'pictures'));
let fileLink = false;
try {
  symlinkSync(path.join(outside, 'private.txt'), path.join(work, 'link.txt'), 'file');
  fileLink = true;
} catch {
  // file links need extra rights on Windows: that case is skipped there
}

const config = { projects: { demo: { name: 'Demo', repository: 'https://example.com/demo.git', local_clone: clone } } };
const roots = viewerRoots(config, { workspaces });
const blocked = [data];
const check = p => checkPath(p, roots, { blocked });
const refused = (p, status = 403) => assert.throws(() => check(p), e => e.code === status, `${p} was not refused with ${status}`);

test("the roots are the working copy, the clone, the libraries and the runs' kept files", () => {
  assert.deepEqual(roots.map(r => r.kind), ['workspace', 'clone', 'library', 'kept']);
  assert.ok(!rootsFor(config, 'demo').some(r => r.kind === 'kept'), "a project's Files tab lists the runs' records");
});

test('a file inside a root is allowed, with its real path', () => {
  assert.equal(check(path.join(work, 'notes.txt')).root.kind, 'workspace');
  assert.equal(check(path.join(workspaces, '.library', 'docs', 'guide.md')).root.kind, 'library');
  assert.equal(check(path.join(clone, 'readme.md')).root.kind, 'clone');
});

test('".." and paths outside the roots are refused', () => {
  refused(path.join(work, '..', '..', 'outside', 'private.txt'));
  refused(`${work}${path.sep}..${path.sep}..${path.sep}outside${path.sep}private.txt`);
  refused(path.join(outside, 'private.txt'));
  refused(path.parse(temp).root);
  refused('notes.txt');
  refused('img/../notes.txt');
  refused('');
  refused('\\\\server\\share\\file.txt');
  refused('//server/share/file.txt');
  refused(`${path.join(work, 'notes.txt')}\0.png`);
});

test('links and junctions that lead outside, or to Chiefmate\'s data, are refused', () => {
  refused(path.join(work, 'escape', 'private.txt'));
  refused(path.join(work, 'to-data', 'state.json'));
  if (fileLink) refused(path.join(work, 'link.txt'));
  assert.ok(check(path.join(work, 'pictures', 'a.png')).real.endsWith(path.join('img', 'a.png')), 'a junction inside the root was refused');
});

test('protected names and places are refused, even inside a root', () => {
  for (const f of ['.git/config', '.env', '.env.local', 'prod.env', 'keys/server.pem', 'id_rsa', 'id_ed25519.pub', 'secrets/plan.txt', 'Segredos/x.txt', 'my-secret.json', 'node_modules/pkg/index.js']) {
    refused(path.join(work, f));
  }
  refused(path.join(data, 'state.json'));
  refused(path.join(work, 'nothing-here.txt'), 404);
});

test('on Windows: other letter cases, trailing dots and streams', { skip: !windows }, () => {
  assert.ok(check(path.join(work, 'NOTES.TXT')));
  assert.ok(check(work.toUpperCase() + '\\notes.txt'));
  refused(path.join(work, '.GIT', 'config'));
  refused(path.join(work, '.ENV'));
  refused(path.join(work, '.env.'));
  refused(path.join(work, '.env '));
  refused(path.join(clone, 'DATA', 'state.json'));
  refused(path.join(work, 'notes.txt:secret'));
  refused(path.join(work, 'notes.txt::$DATA'));
});

test("a folder's list leaves out what is protected or leads outside", () => {
  const names = listFolder(work, roots, { blocked }).entries.map(e => e.name);
  assert.deepEqual(names, ['img', 'keys', 'pictures', 'notes.txt']);
  assert.deepEqual(listFolder(path.join(work, 'keys'), roots, { blocked }).entries, []);
  const top = listFolder(clone, roots, { blocked });
  assert.deepEqual(top.entries.map(e => e.name), ['readme.md']);
  assert.equal(top.parent, null);
  assert.equal(listFolder(path.join(work, 'img'), roots, { blocked }).parent.toLowerCase(), check(work).real.toLowerCase());
});

// A new project delivered locally: its own folder (no remote) is its repository and your clone, and its crew's working
// copy lies inside Chiefmate's own clone, a root of another project.
test("a local delivery's Files tab opens your folder first, and the working copy is its own root", () => {
  const host = path.join(temp, 'host');
  const hostWs = path.join(host, 'workspaces');
  const folder = path.join(temp, 'Lessons');
  write(path.join(host, 'README.md'), '# Host');
  write(path.join(hostWs, 'lessons', 'draft.md'), '# Draft');
  write(path.join(folder, 'tasks.md'), '# Tasks');
  const local = {
    projects: {
      host: { name: 'Host', repository: 'https://example.com/host.git', local_clone: host },
      lessons: { name: 'Lessons', repository: folder, local_clone: folder, deliver: 'local', main_branch: 'main' },
    },
  };
  const roots = viewerRoots(local, { workspaces: hostWs });
  const own = checkPath(path.join(hostWs, 'lessons', 'draft.md'), roots, { blocked: [] }).root;
  assert.deepEqual([own.kind, own.project], ['workspace', 'lessons']);
  assert.equal(listFolder(path.join(hostWs, 'lessons'), roots, { blocked: [] }).parent, null);
  assert.equal(checkPath(path.join(host, 'README.md'), roots, { blocked: [] }).root.project, 'host');
  // A root nested in a protected folder of another root never opens it.
  const pkg = path.join(host, 'node_modules', 'pkg');
  write(path.join(pkg, 'index.js'));
  const nested = viewerRoots({ ...local, viewer: { extra_roots: [pkg] } }, { workspaces: hostWs });
  assert.equal(nested.at(-1).kind, 'extra');
  assert.throws(() => checkPath(path.join(pkg, 'index.js'), nested, { blocked: [] }), e => e.code === 403);
  const first = rootsFor(local, 'lessons', { workspaces: hostWs })[0];
  assert.deepEqual([first.kind, first.path.toLowerCase()], ['clone', realpathSync.native(folder).toLowerCase()]);
  // Delivered as a pull request, the crew's working copy stays first.
  const pr = { projects: { ...local.projects, lessons: { ...local.projects.lessons, deliver: 'pull_request' } } };
  assert.equal(rootsFor(pr, 'lessons', { workspaces: hostWs })[0].kind, 'workspace');
});

// A made-up user folder: a document in Documents, a script, a protected name, Chiefmate's data inside it and a junction
// to the folder outside it.
const home = path.join(temp, 'home');
const homeData = path.join(home, 'chiefmate', 'data');
const report = path.join(home, 'Documents', 'atlas-anexos', 'guia-visual', 'comparacao.html');
for (const f of [report, path.join(home, 'Documents', 'run.bat'), path.join(home, '.ssh', 'config'), path.join(homeData, 'state.json')]) write(f);
linkDir(outside, path.join(home, 'Documents', 'escape'));
const atHome = (p, more = {}) => openOnComputer(p, { home, blocked: [homeData], dryRun: true, ...more });
const refusedAtHome = (p, status = 403) => assert.throws(() => atHome(p), e => e.code === status, `${p} was not refused with ${status}`);

test('opening on the computer: absolute or from the user folder, with / or \\', () => {
  for (const p of [report, report.replaceAll('\\', '/'), 'Documents\\atlas-anexos\\guia-visual\\comparacao.html', 'Documents/atlas-anexos/guia-visual/comparacao.html',
    '~\\Documents\\atlas-anexos\\guia-visual\\comparacao.html', '~/Documents/atlas-anexos/guia-visual/comparacao.html', '%USERPROFILE%\\Documents\\atlas-anexos\\guia-visual\\comparacao.html',
    `\`${report}\``, `${report}:12`]) {
    assert.equal(atHome(p).path, realpathSync.native(report), `${p} did not lead to the file`);
  }
  assert.equal(atHome(report).how, 'app');
  assert.equal(atHome('Documents').how, 'folder');
  // A script is never run: only shown in its folder.
  assert.equal(atHome('Documents/run.bat').how, 'reveal');
  // Without "dryRun", started once with the file, and nothing really opens in the test.
  const started = [];
  openOnComputer(report, { home, blocked: [homeData], start: how => started.push(how) });
  assert.equal(started.length, 1);
  assert.ok(started[0].args.join(' ').includes(path.basename(report)));
});

test('opening on the computer: how each platform opens or shows a file', () => {
  assert.deepEqual(opening('C:\\Users\\a\\x,y.html', false, 'win32', { browser: () => null }), { how: 'app', command: 'explorer.exe', args: ['"C:\\Users\\a\\x,y.html"'], verbatim: true });
  assert.deepEqual(opening('C:\\Users\\a\\run.ps1', false, 'win32').args, ['/select,"C:\\Users\\a\\run.ps1"']);
  assert.deepEqual(opening('/home/a/run.sh', false, 'darwin'), { how: 'reveal', command: 'open', args: ['-R', '/home/a/run.sh'] });
  assert.deepEqual(opening('/home/a/run.sh', false, 'linux').args, ['/home/a']);
  for (const name of ['a.exe', 'a.cmd', 'a.vbs', 'a.lnk', 'a.js', 'a.xlsm', 'a.docm', 'a.hta', 'noextension']) assert.equal(opening(name, false, 'win32').how, 'reveal', name);
});

test('opening on the computer: a missing file says the path tried', () => {
  const tried = path.join(home, 'Documents', 'atlas-anexos', 'nada.html');
  assert.throws(() => atHome('Documents\\atlas-anexos\\nada.html'), e => e.code === 404 && e.tried === tried && e.message.includes(tried));
});

test("opening on the computer: never outside the user folder nor Chiefmate's protected places", () => {
  refusedAtHome(path.join(outside, 'private.txt'));
  refusedAtHome('..\\outside\\private.txt');
  refusedAtHome('../outside/private.txt');
  refusedAtHome('Documents/escape/private.txt');
  refusedAtHome(path.parse(temp).root);
  refusedAtHome('\\\\server\\share\\file.txt');
  refusedAtHome('//server/share/file.txt');
  refusedAtHome('');
  refusedAtHome(`${report}\0.png`);
  refusedAtHome(path.join(homeData, 'state.json'));
  refusedAtHome('chiefmate/data');
  refusedAtHome('.ssh/config');
  if (windows) {
    refusedAtHome(`${report}:secret`);
    refusedAtHome('CHIEFMATE\\DATA\\state.json');
  }
  assert.equal(atHome(path.join(outside, 'private.txt'), { home: outside }).how, 'app', 'the made-up user folder itself was refused');
});

// The app's side: the paths in a text and the click that can't open in the viewer (ui/app.js, run on its own).
const appJs = readFileSync(new URL('../ui/app.js', import.meta.url), 'utf8');
const between = (from, to) => appJs.slice(appJs.indexOf(from), appJs.indexOf(to));
const linkOf = html => [...html.matchAll(/data-file="([^"]*)"/g)].map(m => m[1].replaceAll('&#39;', "'"));

test('app: a path in a text becomes a link, from the user folder too, with / or \\', () => {
  const inline = runInNewContext(`${between('// ---------- Text and formats', '/** Simple markdown')} inline;`, { appPath });
  assert.deepEqual(linkOf(inline('Abra Documents\\atlas-anexos\\guia-visual\\comparacao.html.')), ['Documents\\atlas-anexos\\guia-visual\\comparacao.html']);
  assert.deepEqual(linkOf(inline('Veja ~/Documents/atlas-anexos/guia-visual/comparação.html, por favor')), ['~/Documents/atlas-anexos/guia-visual/comparação.html']);
  assert.deepEqual(linkOf(inline('Em C:/Users/luan/Documents/a.md e C:\\Users\\luan\\b.pdf.')), ['C:/Users/luan/Documents/a.md', 'C:\\Users\\luan\\b.pdf']);
  assert.deepEqual(linkOf(inline('`C:\\Users\\luan\\Área de Trabalho\\relatório.html`')), ['C:\\Users\\luan\\Área de Trabalho\\relatório.html']);
  assert.deepEqual(linkOf(inline('Sem caminho aqui: 1/2 e https://example.com/a.html')), []);
  assert.match(inline('Veja http://127.0.0.1:4747/api/files/raw?project=blog&path=a.html.'), /href="\/api\/files\/raw\?project=blog&amp;path=a\.html"/);
});

test('app: a document in the viewer gets tables, headings by level and its images; the conversation stays as it was', () => {
  const { md } = runInNewContext(`${between('// ---------- Text and formats', 'const clockTime')} ({ md });`, {
    mdTable, docImage, appPath, t: (text, v = {}) => text.replace(/\{(\w+)\}/g, (m, k) => v[k]), baseName: p => p.split(/[\\/]/).pop(),
    fileUrl: (what, ref) => `/api/files/${what}?${new URLSearchParams(ref)}`,
  });
  const text = '# Title\n\n## Part\n\n| A | B |\n|---|--:|\n| x | 1 |\n\n![Chart](img/c.png) and ![Web](https://example.com/w.png)';
  const chat = md(text);
  assert.match(chat, /<h4>Title<\/h4><h4>Part<\/h4><pre>\| A \| B \|/);
  assert.doesNotMatch(chat, /<img|<table/);
  // On a phone, the table's rows as cards right after it: each value after its column's name.
  assert.match(chat, /<\/pre><div class="md-cards"><div class="md-card"><div><span class="md-th">A<\/span> x<\/div><div><span class="md-th">B<\/span> 1<\/div><\/div><\/div>/);
  assert.doesNotMatch(md('| not a table |' + String.fromCharCode(10) + '| at all |'), /md-cards/);
  const doc = md(text, { doc: { run: 'r1', file: 'docs/study.md' } });
  assert.match(doc, /<h2>Title<\/h2><h3>Part<\/h3><div class="doc-table"><table><thead><tr><th>A<\/th><th class="align-right">B<\/th>/);
  assert.match(doc, /<img class="doc-image" loading="lazy" src="\/api\/files\/raw\?run=r1&amp;file=docs%2Fimg%2Fc.png" alt="Chart">/);
  assert.match(doc, /<a class="doc-remote" href="https:\/\/example.com\/w.png"[^>]*>Image on the web, not loaded: Web<\/a>/);
  assert.doesNotMatch(doc, /<img[^>]+https?:/, 'an image on the web is never loaded');
  // Any other scheme is plain text, in a paragraph and in a table cell alike; an http(s) one in a cell is still a link.
  const bad = md('![x](JaVaScRiPt:void0) ![](data:text/html,hi)\n\n| A | B |\n|---|---|\n| ![y](vbscript:go) | ![z](file:///C:/a.png) |\n| ![w](https://example.com/w.png) | ![](< javascript:void0>) |', { doc: { path: 'C:\\a\\b.md' } });
  assert.doesNotMatch(bad, /href="(?!https:\/\/example\.com\/w\.png")/i);
  assert.doesNotMatch(bad, /src="(?:javascript|data|vbscript|file):/i);
  for (const s of ['[x]', '[data:text/html,hi]', '[y]', '[z]', '[&lt; javascript:void0&gt;]']) assert.ok(bad.includes(`<span class="hint">${s}</span>`), s);
  assert.match(bad, /<td><a class="doc-remote" href="https:\/\/example.com\/w.png"[^>]*>Image on the web, not loaded: w<\/a><\/td>/);
});

function openUi({ here = true, answer }) {
  const nodes = Object.fromEntries(['path-dialog', 'path-dialog-title', 'path-dialog-text', 'path-dialog-path'].map(id => [id, { open: false, showModal() { this.open = true; } }]));
  const sent = [];
  const toasts = [];
  const open = runInNewContext(`${between('async function openOnComputer', "$('#path-dialog-copy')")} openOnComputer;`, {
    // The table of ui/afar.js itself, seen from the computer or from the phone.
    $: selector => nodes[selector.slice(1)], offered: action => offered(action, here ? 'localhost' : 'pc.tailnet.ts.net'), toast: text => toasts.push(text), baseName: p => p.split(/[\\/]/).pop(),
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (m, k) => values[k]),
    api: async (route, body) => {
      sent.push({ route, body });
      const r = answer(body);
      if (r.status) throw Object.assign(new Error(r.error), r);
      return r;
    },
  });
  return { open, nodes, sent, toasts };
}

test('app: on the computer the file opens there; on the phone, its path to copy and where it opens', async () => {
  const pc = openUi({ answer: () => ({ path: report, how: 'app' }) });
  await pc.open('Documents\\atlas-anexos\\guia-visual\\comparacao.html');
  assert.deepEqual(JSON.parse(JSON.stringify(pc.sent)), [{ route: '/api/files/open', body: { path: 'Documents\\atlas-anexos\\guia-visual\\comparacao.html', dryRun: false } }]);
  assert.equal(pc.toasts[0], 'Opened on the computer: comparacao.html');
  assert.equal(pc.nodes['path-dialog'].open, false);
  const phone = openUi({ here: false, answer: () => ({ path: report, how: 'app', dryRun: true }) });
  await phone.open('Documents/atlas-anexos/guia-visual/comparacao.html');
  assert.equal(phone.sent[0].body.dryRun, true, 'the phone asked to open the file on the computer');
  assert.ok(phone.nodes['path-dialog'].open, 'the phone was left without the path');
  assert.equal(phone.nodes['path-dialog-path'].textContent, report);
  assert.match(phone.nodes['path-dialog-text'].textContent, /opens on the computer/);
  // The copy button is in the page, in the same dialog.
  assert.match(readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8'), /id="path-dialog"[\s\S]*id="path-dialog-path"[\s\S]*id="path-dialog-copy"/);
});

test('app: a file found nowhere shows the path tried', async () => {
  const tried = path.join(home, 'Documents', 'nada.html');
  const ui = openUi({ answer: () => ({ status: 404, error: `File not found: ${tried}.`, data: { tried } }) });
  await ui.open('Documents\\nada.html', Object.assign(new Error('File not found: Documents/nada.html. Looked in: your clone (C:\\x).'), { status: 404 }));
  assert.equal(ui.nodes['path-dialog-title'].textContent, 'File not found');
  assert.equal(ui.nodes['path-dialog-path'].textContent, tried);
  assert.match(ui.nodes['path-dialog-text'].textContent, /Looked in: your clone[\s\S]*File not found: .*nada\.html/);
});

// The manager's Interrupt, in the conversation and on the update's line, with a stand-in for the server.
function interruptUi() {
  const listeners = {};
  const nodes = { interrupt: { disabled: false }, bridge: {} };
  for (const [id, node] of Object.entries(nodes)) node.addEventListener = (type, callback) => (listeners[id] = callback);
  const sent = [];
  const asked = [];
  const toasts = [];
  runInNewContext(between('// Interrupt acts at once, as in the live sessions', '// The queue: edit a message in place'), {
    $: selector => nodes[selector.slice(1)], state: { manager: { responding: true, pending: [] } }, going: () => [],
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (m, k) => values[k]),
    confirmDialog: async title => (asked.push(title), true),
    api: async (route, body) => (sent.push([route, body]), { interrupted: true }),
    toast: text => toasts.push(text), refresh: () => {},
  });
  return { listeners, nodes, sent: () => JSON.parse(JSON.stringify(sent)), asked, toasts };
}

test("app: Interrupt stops the manager's answer at once, with no confirmation; Update now still asks", async () => {
  const ui = interruptUi();
  await ui.listeners.interrupt();
  assert.deepEqual(ui.sent(), [['/api/manager/interrupt', {}]]);
  assert.deepEqual(ui.asked, [], 'the interruption asked for a confirmation');
  assert.ok(ui.nodes.interrupt.disabled, 'the button stayed clickable while the answer stops');
  const click = updateNow => ({ target: { closest: () => ({ dataset: { updateNow } }) } });
  await ui.listeners.bridge(click('interrupt'));
  assert.deepEqual(ui.asked, [], "the update's interruption asked for a confirmation");
  assert.deepEqual(ui.sent().at(-1), ['/api/update-now', { interruptManager: true }]);
  assert.equal(ui.toasts.at(-1), "Interrupting the manager's answer…");
  await ui.listeners.bridge(click('now'));
  assert.deepEqual(ui.asked, ['Update now'], 'Update now went without its confirmation');
  assert.deepEqual(ui.sent().at(-1), ['/api/update-now', { interruptManager: false }]);
  // The queue says Interrupt sends it at once only while that is true: not while an update or a stop holds it.
  const sendsNow = s => runInNewContext(`${between('/** Whether Interrupt delivers', '// The messages waiting for the manager')} interruptSendsNow();`, { state: s });
  assert.equal(sendsNow({ manager: { responding: true }, update: {}, power: { mode: 'on' } }), true);
  assert.equal(sendsNow({ manager: { responding: true }, update: { installing: { stage: 'manager' } } }), false);
  assert.equal(sendsNow({ manager: { responding: true }, update: {}, power: { mode: 'stopping', stage: 'pausing' } }), false);
  assert.equal(sendsNow({ manager: { responding: false }, update: {} }), false);
});

test('kinds and headers: nothing runs in the app', () => {
  assert.deepEqual(['a.PNG', 'b.pdf', 'c.md', 'd.xlsx', 'e.csv', 'f.json', 'LICENSE', 'g.exe'].map(kindOf), ['image', 'pdf', 'markdown', 'table', 'table', 'text', 'text', 'other']);
  assert.equal(rawHeaders('a.png')['content-type'], 'image/png');
  assert.match(rawHeaders('a.png')['content-security-policy'], /sandbox/);
  assert.equal(rawHeaders('a.png')['cache-control'], 'no-store');
  assert.equal(rawHeaders('a.png')['x-content-type-options'], 'nosniff');
  assert.equal(rawHeaders('logo.svg', { dest: 'image' })['content-type'], 'image/svg+xml');
  assert.match(rawHeaders('logo.svg', { dest: 'document' })['content-disposition'], /^attachment/);
  assert.match(rawHeaders('page.html')['content-disposition'], /^attachment/);
  assert.equal(rawHeaders('page.html')['content-type'], 'application/octet-stream');
  assert.equal(rawHeaders('notes.md')['content-type'], 'text/plain; charset=utf-8');
  assert.equal(rawHeaders('doc.pdf', { head: Buffer.from('%PDF-1.7') })['content-type'], 'application/pdf');
  assert.match(rawHeaders('fake.pdf', { head: Buffer.from('<html>') })['content-disposition'], /^attachment/);
});

test('XLSX: sheets, shared and inline strings, numbers, dates and booleans', () => {
  const book = readXlsx(sampleXlsx());
  assert.deepEqual(book.sheets, ['Sales', 'Notes & more']);
  assert.deepEqual(book.rows, [
    ['Product', 'Unit price', 'Date', '', 'Paid'],
    ['Tea & biscuits\r', '12.5', '2026-03-01', '', 'TRUE'],
    [],
    ['formula <text>'],
  ]);
  assert.equal(book.truncated, false);
  assert.equal(book.total, 4);
  const notes = readXlsx(sampleXlsx(), { sheet: 1 });
  assert.equal(notes.sheet, 1);
  assert.deepEqual(notes.rows, [['Only note']]);
});

test('XLSX: the preview stops at its row limit, with a warning', () => {
  const book = readXlsx(sampleXlsx({ extraRows: 50 }), { maxRows: 10 });
  assert.equal(book.rows.length, 10);
  assert.equal(book.truncated, true);
  assert.ok(book.total >= 54);
});

test('XLSX: a damaged file, a zip without a workbook and a part too large are refused', () => {
  assert.throws(() => readXlsx(Buffer.from('not a zip at all')), /not a valid XLSX/);
  assert.throws(() => readXlsx(zip({ 'readme.txt': 'hello' })), /not a valid XLSX/);
  const bomb = zip({ 'xl/workbook.xml': Buffer.alloc(2 * 1024 ** 2, 32) });
  assert.equal(zipEntries(bomb).get('xl/workbook.xml').usize, 2 * 1024 ** 2);
  assert.throws(() => readXlsx(bomb, { maxPart: 1024 ** 2 }), /too large/);
});

test('CSV: the delimiter, quotes, line breaks inside quotes and the row limit', () => {
  const table = parseCsv(SAMPLE_CSV);
  assert.deepEqual(table.rows, [['name', 'city', 'note'], ['Ana', 'Porto Alegre', 'said "hi"\nand left'], ['Beto', 'Recife', '']]);
  assert.deepEqual(parseCsv('a,b\n1,2').rows, [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2', { delimiter: '\t' }).rows, [['a', 'b'], ['1', '2']]);
  const long = parseCsv(Array.from({ length: 30 }, (_, i) => `${i},x`).join('\n'), { maxRows: 5 });
  assert.equal(long.rows.length, 5);
  assert.equal(long.total, 30);
  assert.equal(long.truncated, true);
});

test("a run's files: what its branch created or changed, never a protected one", async () => {
  const repo = path.join(temp, 'repo');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, windowsHide: true, encoding: 'utf8' }).trim();
  write(path.join(repo, 'old.txt'), 'old');
  write(path.join(repo, 'gone.md'), 'gone');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const baseCommit = git('rev-parse', 'HEAD');
  git('checkout', '-qb', 'run-branch');
  write(path.join(repo, 'designs', 'one.png'), 'png');
  write(path.join(repo, 'old.txt'), 'new text');
  write(path.join(repo, '.env.production'), 'TOKEN=x');
  rmSync(path.join(repo, 'gone.md'));
  git('add', '-A');
  git('commit', '-qm', 'work');
  git('checkout', '-q', 'main');
  const runConfig = { projects: { demo: { name: 'Demo', local_clone: repo, main_branch: 'main' } } };
  const run = { id: 'unit-run', project: 'demo', branch: 'run-branch', baseCommit };
  const list = await runFiles(run, runConfig);
  assert.deepEqual(list.files.map(f => `${f.status} ${f.file} ${f.kind}`), ['A designs/one.png image', 'D gone.md markdown', 'M old.txt text']);
  assert.equal(list.files[0].size, 3);
  // Read from the branch, even with another branch checked out; only the files the run lists.
  const readRun = id => (id === run.id ? run : null);
  const text = await viewFile('text', { run: run.id, file: 'old.txt' }, { config: runConfig, readRun });
  assert.equal(text.text, 'new text');
  const found = await viewFile('info', { run: run.id, path: 'designs/one.png' }, { config: runConfig, readRun });
  assert.deepEqual(found.ref, { run: run.id, file: 'designs/one.png' });
  for (const file of ['.env.production', 'gone.md', '../old.txt', 'C:/x.txt']) {
    await assert.rejects(viewFile('raw', { run: run.id, file }, { config: runConfig, readRun }), e => e.code === 403 || e.code === 404, `${file} was read`);
  }
});

// ---------- Before and after (src/files.mjs, src/deliveries.mjs, ui/deliveries.js) ----------

const SANDBOX = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox; frame-ancestors 'none'";

test('a before and after page opens in its own tab, sandboxed with no script; any other HTML still downloads', () => {
  assert.deepEqual(['before-after.html', 'docs/x/Antes-e-Depois.HTM', 'before_and_after.pdf', 'antes-depois.md', 'review-before-after-v2.html', 'beforeafter.html',
    'page.html', 'after.html', 'before-afterwards.html', 'notes.md', 'before-after.png'].map(compareKind), ['html', 'html', 'pdf', 'md', 'html', 'html', null, null, null, null, null]);
  for (const dest of ['document', '']) {
    const page = rawHeaders('before-after.html', { dest });
    assert.equal(page['content-type'], 'text/html; charset=utf-8');
    assert.match(page['content-disposition'], /^inline; /);
    const csp = page['content-security-policy'];
    assert.equal(csp, `${SANDBOX}; base-uri 'none'; form-action 'none'`);
    // no script and no origin of its own: a bare sandbox, nothing allowed
    assert.doesNotMatch(csp, /allow-|script-src|unsafe-eval/);
    assert.equal(page['x-content-type-options'], 'nosniff');
    assert.equal(page['cache-control'], 'no-store');
    assert.equal(page['x-frame-options'], 'DENY');
    assert.equal(page['cross-origin-resource-policy'], 'same-origin');
  }
  // Framed, fetched or loaded as anything but a page: a download, as any other HTML.
  for (const dest of ['iframe', 'frame', 'embed', 'object', 'script', 'style', 'image', 'empty', 'worker']) {
    const h = rawHeaders('before-after.html', { dest });
    assert.deepEqual([h['content-type'], h['content-disposition'].split(';')[0]], ['application/octet-stream', 'attachment'], dest);
  }
  for (const name of ['page.html', 'index.htm', 'after.html', 'before-after.xml', 'before-after.svg']) {
    const h = rawHeaders(name, { dest: 'document' });
    assert.deepEqual([h['content-type'], h['content-disposition'].split(';')[0]], ['application/octet-stream', 'attachment'], name);
  }
  // Every other type's rule as it was.
  assert.equal(rawHeaders('a.png')['content-security-policy'], SANDBOX);
  assert.equal(rawHeaders('notes.md')['content-security-policy'], SANDBOX);
  assert.equal(rawHeaders('before-after.pdf', { head: Buffer.from('%PDF-1.7') })['content-security-policy'], "frame-ancestors 'self'");
  assert.equal(rawHeaders('before-after.md', { dest: 'document' })['content-type'], 'text/plain; charset=utf-8');
});

test("a before and after page's images go inside it; an address from the file is never fetched nor turned into another link", async () => {
  const asked = [];
  const load = rel => {
    asked.push(rel);
    return rel === 'missing.png' ? null : Buffer.from(`img:${rel}`);
  };
  const html = '<img src="before-a.png" alt="x"><img alt=\'y\' src=\'shots/after%20b.png?v=1\'><img src=before-a.png><img src="https://example.com/x.png">'
    + '<img src="//example.com/y.png"><img src="/api/files/raw?path=x.png"><img src="javascript:alert(1)"><img src="data:image/png;base64,AAAA"><img src="C:/secret.png">'
    + '<img src="../up.png"><img src="missing.png"><img src="page.html"><source src="c.webp"><a href="before-a.png">link</a><iframe src="before-a.png"></iframe>';
  const out = await embedImages(html, load);
  assert.deepEqual(asked, ['before-a.png', 'shots/after b.png', '../up.png', 'missing.png', 'c.webp']);
  const data = rel => `data:image/${rel.endsWith('.webp') ? 'webp' : 'png'};base64,${Buffer.from(`img:${rel}`).toString('base64')}`;
  assert.equal(out.split(`src="${data('before-a.png')}"`).length, 3);
  assert.ok(out.includes(`src="${data('shots/after b.png')}"`) && out.includes(`src="${data('c.webp')}"`));
  // Left as they were: other schemes, absolute addresses, what is not an image, a missing one, links and frames.
  for (const kept of ['src="https://example.com/x.png"', 'src="//example.com/y.png"', 'src="/api/files/raw?path=x.png"', 'src="javascript:alert(1)"', 'src="data:image/png;base64,AAAA"',
    'src="C:/secret.png"', 'src="missing.png"', 'src="page.html"', '<a href="before-a.png">', '<iframe src="before-a.png">']) assert.ok(out.includes(kept), kept);
  // Every address put in is an image's data: address; past the byte budget, nothing is.
  assert.deepEqual([...out.matchAll(/src="(data:[^;]+);base64,/g)].map(m => m[1]).filter(x => !x.startsWith('data:image/')), []);
  assert.equal(await embedImages(html, load, { budget: 5 }), html);
  assert.equal(await embedImages('<img src="a.png">', () => {
    throw new Error('unreadable');
  }), '<img src="a.png">');
});

test("a before and after page from a run's branch or the disk: its captures from the same place, never a protected or outside file", async () => {
  const repo = path.join(temp, 'compare-repo');
  const git = (...args) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, windowsHide: true, encoding: 'utf8' }).trim();
  const page = '<h1>Made-up review</h1><img src="before-home.png"><img src="after-home.png"><img src="../../outside.png"><img src=".env.png"><img src="old-shot.png"><a href="javascript:alert(1)">x</a>';
  write(path.join(repo, 'README.md'), '# Demo');
  write(path.join(repo, 'docs', 'review', 'old-shot.png'), 'old-shot');
  write(path.join(repo, 'docs', 'disk', 'before-after.html'), page);
  write(path.join(repo, 'docs', 'disk', 'before-home.png'), 'disk-before');
  write(path.join(repo, 'docs', 'disk', 'after-home.png'), 'disk-after');
  write(path.join(repo, 'docs', 'disk', '.env.png'), 'protected');
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const baseCommit = git('rev-parse', 'HEAD');
  git('checkout', '-qb', 'run-compare');
  write(path.join(repo, 'docs', 'review', 'before-after.html'), page);
  write(path.join(repo, 'docs', 'review', 'before-home.png'), 'branch-before');
  write(path.join(repo, 'docs', 'review', 'after-home.png'), 'branch-after');
  write(path.join(repo, 'docs', 'review', 'README.md'), '# Review\n\n![Before](before-home.png)');
  write(path.join(repo, 'docs', 'review', 'page.html'), page);
  git('add', '-A');
  git('commit', '-qm', 'review');
  git('checkout', '-q', 'main');
  write(path.join(temp, 'outside.png'), 'outside');
  const config = { projects: { demo6: { name: 'Demo six', local_clone: repo, main_branch: 'main' } } };
  const run = { id: 'unit-compare', project: 'demo6', branch: 'run-compare', baseCommit };
  const readRun = id => (id === run.id ? run : null);
  const b64 = s => Buffer.from(s).toString('base64');
  const list = await runFiles(run, config);
  assert.deepEqual(compareOf(list.files), [{ file: 'docs/review/before-after.html', kind: 'html' }, { file: 'docs/review/README.md', kind: 'md' }]);
  // From the branch: the run's own captures; one the run didn't change, from the project's copy.
  const ref = { run: run.id, file: 'docs/review/before-after.html' };
  assert.equal((await viewFile('info', ref, { config, readRun })).page, true);
  const shown = await viewFile('raw', ref, { config, readRun, dest: 'document' });
  assert.match(shown.headers['content-disposition'], /^inline/);
  const body = shown.body.toString('utf8');
  for (const s of ['branch-before', 'branch-after', 'old-shot']) assert.ok(body.includes(`data:image/png;base64,${b64(s)}`), s);
  assert.ok(body.includes('src="../../outside.png"') && body.includes('src=".env.png"') && body.includes('href="javascript:alert(1)"'));
  assert.equal(shown.original.toString('utf8'), page);
  // Framed, or any other HTML: a download, its bytes as they are.
  for (const [r, dest] of [[ref, 'iframe'], [{ run: run.id, file: 'docs/review/page.html' }, 'document']]) {
    const got = await viewFile('raw', r, { config, readRun, dest });
    assert.match(got.headers['content-disposition'], /^attachment/);
    assert.equal(got.body.toString('utf8'), page);
  }
  // From the disk: the captures next to it, never a protected one nor one outside the viewer's folders.
  const disk = await viewFile('raw', { path: path.join(repo, 'docs', 'disk', 'before-after.html') }, { config, readRun, dest: 'document' });
  const text = disk.body.toString('utf8');
  assert.ok(text.includes(b64('disk-before')) && text.includes(b64('disk-after')));
  assert.ok(!text.includes(b64('protected')) && !text.includes(b64('outside')) && text.includes('src=".env.png"') && text.includes('src="../../outside.png"'));
});

// ---------- Deliveries (src/deliveries.mjs) ----------

test("deliveries: a run's candidates, added before changed, meta and code files left out", () => {
  const files = [
    { file: 'README.md', status: 'M' }, { file: 'CHANGELOG.md', status: 'A' }, { file: 'docs/AGENTS.md', status: 'A' }, { file: 'CLAUDE.md', status: 'M' },
    { file: 'src/notes.md', status: 'A' }, { file: 'node_modules/x/readme.md', status: 'A' }, { file: '.github/report.md', status: 'A' }, { file: 'app.js', status: 'A' },
    { file: 'docs/playbook.md', status: 'M' }, { file: 'gone.md', status: 'D' }, { file: 'reports/gains.csv', status: 'A' }, { file: 'reports/gains.md', status: 'A' },
    { file: 'reports/scan.pdf', status: 'A' }, { file: 'docs/README.md', status: 'A' }, { file: 'secrets/plan.md', status: 'A' },
  ].map(f => ({ ...f, kind: kindOf(path.posix.basename(f.file)) }));
  const candidates = runCandidates(files);
  assert.deepEqual(candidates.map(c => `${c.status} ${c.file}`), ['M docs/playbook.md', 'A reports/gains.csv', 'A reports/gains.md', 'A reports/scan.pdf', 'A docs/README.md']);
  // The added markdown leads, the run's other deliveries come with it; the playbook, only changed, is no delivery.
  const picked = pickDeliveries(candidates);
  assert.equal(picked.main.file, 'docs/README.md');
  assert.deepEqual(pickDeliveries(candidates.filter(c => c.file !== 'docs/README.md')).main.file, 'reports/gains.md');
  assert.deepEqual(picked.companions.map(c => c.file), ['reports/gains.md', 'reports/gains.csv', 'reports/scan.pdf']);
  const changed = candidates.filter(c => c.status === 'M');
  assert.equal(pickDeliveries(changed), null);
  assert.equal(pickDeliveries(changed, { known: f => f === 'docs/playbook.md' }).main.file, 'docs/playbook.md');
  assert.equal(pickDeliveries(changed, { inFolder: folderTest(['docs']) }).main.file, 'docs/playbook.md');
  assert.ok(metaFile('LICENSE') && metaFile('readme.txt') && metaFile('sub/CLAUDE.md') && !metaFile('sub/README.md'));
  assert.ok(codePath('tests/x.md') && codePath('.tmp/a.md') && !codePath('docs/x.md') && !codePath('x.md'));
});

test('deliveries: study folders, with * within one segment and nothing outside the copy', () => {
  assert.deepEqual(studyFolders({ deliveries: { folders: ['tasks', 'Docs*/research/', './notes', '../up', 'a/../b', 'C:/x', '**/x', '', 7, 'a\\b'] } }), ['tasks', 'Docs*/research', 'notes', 'a/b']);
  assert.deepEqual(studyFolders({}), []);
  const inside = folderTest(['tasks', 'Docs*/research']);
  assert.ok(inside('tasks/a.md') && inside('tasks/deep/b.csv') && inside('DocsTeam/research/c.md') && inside('Docs/research/c.md'));
  assert.ok(!inside('tasks.md') && !inside('other/tasks/a.md') && !inside('DocsTeam/x/research/c.md') && !inside('DocsTeam/research'));
  const base = path.join(temp, 'deliveries-globs');
  for (const f of ['DocsTeam/research/a.md', 'DocsTeam/research/sub/b.csv', 'DocsTeam/research/sub/c.js', 'DocsTeam/research/.hidden/d.md', 'DocsTeam/research/node_modules/e.md',
    'DocsTeam/research/1/2/3/4/5/deep.md', 'DocsTeam/research/secret/f.md', 'DocsOld/research/g.pdf', 'DocsOld/other/h.md', 'Notes/research/i.md']) write(path.join(base, f));
  const found = expandFolder(base, 'Docs*/research').map(d => path.relative(base, d).split(path.sep).join('/')).sort();
  assert.deepEqual(found, ['DocsOld/research', 'DocsTeam/research']);
  assert.deepEqual(folderFiles(path.join(base, 'DocsTeam', 'research'), base), ['DocsTeam/research/a.md', 'DocsTeam/research/sub/b.csv']);
  assert.equal(folderFiles(path.join(base, 'DocsTeam', 'research'), base, 1).length, 1);
});

test("deliveries: a markdown's title and one-line summary, a table's rows and columns, a readable name", () => {
  const facts = markdownFacts('---\ntitle: x\n---\n<!-- note\nmore -->\n# Gains **and** savings #\n\n![chart](a.png)\n\n| a | b |\n|---|---|\n\nA made-up record of [gains](x.md) and `savings`\nover the year.\n\nSecond paragraph.');
  assert.deepEqual(facts, { title: 'Gains and savings', summary: 'A made-up record of gains and savings over the year.' });
  assert.deepEqual(markdownFacts('Study of tea\n============\n\n- first item\n- second'), { title: 'Study of tea', summary: 'first item; second' });
  assert.deepEqual(markdownFacts('```\n# not a title\n```\nPlain text only.'), { title: null, summary: 'Plain text only.' });
  const long = markdownFacts(`# T\n\n${'word '.repeat(60)}`).summary;
  assert.ok(long.length <= 140 && long.endsWith('…'), long);
  assert.equal(oneLine('short'), 'short');
  assert.equal(readableName('reports/gains-and_savings.md'), 'Gains and savings');
  assert.equal(readableName('report-2026-03-01.csv'), 'Report 2026-03-01');
  assert.equal(tableSummary([['Date', 'Item', 'Value'], ['01/03/2026', 'Tea', '12,50'], ['02/03/2026', 'Bus', '-4,40']], 3), '2 rows and 3 columns: Date, Item, Value');
  assert.match(tableSummary([['a', 'b', 'c', 'd', 'e']], 1), /: a, b, c, d, …$/);
  assert.equal(fileFacts('x.csv', 'table', Buffer.from('Name;Value\nTea;1\n')).summary, '1 row and 2 columns: Name, Value');
});

test('deliveries: the index from runs and study folders, new -> read -> changed -> new, nothing written in the project', async () => {
  const repo = path.join(temp, 'deliveries-clone');
  const dataDir = path.join(temp, 'deliveries-data');
  const git = (args, env = {}) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd: repo, windowsHide: true, encoding: 'utf8', env: { ...process.env, ...env } }).trim();
  write(path.join(repo, 'README.md'), '# Demo');
  write(path.join(repo, 'docs', 'playbook.md'), '# Playbook');
  write(path.join(repo, 'tasks', 'old-study.md'), '# Old study\n\nWritten before any run.');
  write(path.join(repo, 'tasks', 'data.csv'), 'a,b\n1,2\n');
  write(path.join(repo, 'DocsTeam', 'research', 'inner', 'deep.md'), 'No heading here.');
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-qm', 'base']);
  write(path.join(repo, 'reports', 'gains.md'), '# Gains and savings\n\nA made-up record of what was saved.');
  write(path.join(repo, 'reports', 'gains.csv'), 'Date;Value\n01/03/2026;12,50\n');
  write(path.join(repo, 'README.md'), '# Demo, changed');
  git(['add', '-A']);
  git(['commit', '-qm', 'run a']);
  git(['branch', 'run-a']);
  git(['checkout', '-qb', 'run-d']);
  write(path.join(repo, 'notes', 'only-branch.md'), '# Only on the branch\n\nNot merged yet.');
  git(['add', '-A']);
  git(['commit', '-qm', 'run d']);
  git(['checkout', '-q', 'main']);
  const hour = 3600e3;
  const at = h => new Date(Date.now() - h * hour).toISOString();
  const steps = (...agents) => agents.map(([agent, role]) => ({ agent, status: 'done', ...(role ? { role } : {}) }));
  const runs = [
    { id: 'r-c', project: 'demo9', status: 'done', discarded: { at: at(1) }, branch: 'run-c', created: at(2), ended: at(1), steps: steps(['generalist']) },
    { id: 'r-d', project: 'demo9', status: 'done', branch: 'run-d', title: 'Branch run', created: at(3), ended: at(2), steps: steps(['generalist']) },
    { id: 'r-b', project: 'demo9', status: 'done', branch: 'run-b', created: at(4), ended: at(3), steps: steps(['lead', 'plan'], ['designer'], ['manager']) },
    { id: 'r-x', project: 'demo9', status: 'failed', branch: 'run-x', created: at(4), ended: at(4), steps: [] },
    { id: 'r-a', project: 'demo9', status: 'done', branch: 'run-a', title: 'Gains', summary: 'The run summary.', created: at(6), ended: at(5), steps: steps(['lead', 'plan'], ['generalist'], ['designer'], ['lead', 'review']) },
  ];
  const changes = {
    'r-a': [['A', 'reports/gains.md'], ['A', 'reports/gains.csv'], ['M', 'README.md'], ['A', 'src/notes.md']],
    'r-b': [['M', 'docs/playbook.md'], ['M', 'tasks/data.csv']],
    'r-c': [['A', 'discarded.md']],
    'r-d': [['A', 'notes/only-branch.md']],
  };
  const asked = [];
  const filesOf = async run => {
    asked.push(run.id);
    return { available: true, dir: repo, branch: run.branch, files: (changes[run.id] ?? []).map(([status, file]) => ({ status, file, kind: kindOf(path.posix.basename(file)) })) };
  };
  const config = { projects: { demo9: { name: 'Demo nine', local_clone: repo, main_branch: 'main', deliveries: { folders: ['tasks', 'Docs*/research'] } } } };
  const nameOf = (project, id) => ({ generalist: 'Max', designer: 'Ana', lead: 'Sam' })[id] ?? id;
  const options = { config, runs, data: dataDir, workspaces: path.join(temp, 'deliveries-workspaces'), filesOf, nameOf };
  // What is under the project's folder (its .git too): nothing of it may change while the index is built or read.
  const snapshot = () => {
    const list = [];
    const walk = dir => {
      for (const d of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, d.name);
        if (d.isDirectory()) walk(full);
        else list.push(`${path.relative(repo, full)} ${statSync(full).size} ${statSync(full).mtimeMs}`);
      }
    };
    walk(repo);
    return list.sort();
  };
  const before = snapshot();
  const index = await buildIndex(options);
  const byPath = Object.fromEntries(index.entries.map(e => [e.path, e]));
  assert.deepEqual(Object.keys(byPath).sort(), ['DocsTeam/research/inner/deep.md', 'notes/only-branch.md', 'reports/gains.md', 'tasks/data.csv', 'tasks/old-study.md']);
  const gains = byPath['reports/gains.md'];
  assert.equal(gains.title, 'Gains and savings');
  assert.equal(gains.summary, 'A made-up record of what was saved.');
  assert.deepEqual(gains.by, ['Max', 'Ana']);
  assert.equal(gains.run, 'r-a');
  assert.equal(gains.kind, 'markdown');
  assert.equal(gains.ref.path, realpathSync(path.join(repo, 'reports', 'gains.md')));
  assert.deepEqual(gains.companions.map(c => [c.path, c.kind, c.ref.path]), [['reports/gains.csv', 'table', realpathSync(path.join(repo, 'reports', 'gains.csv'))]]);
  assert.equal(gains.key, deliveryKey('demo9', 'reports/gains.md'));
  assert.ok(Date.parse(gains.date) >= Date.parse(runs[4].ended));
  // A study folder's file changed by a run keeps the run's facts; one no run delivered has no one.
  assert.deepEqual([byPath['tasks/data.csv'].run, byPath['tasks/data.csv'].by, byPath['tasks/data.csv'].summary], ['r-b', ['Ana'], '1 row and 2 columns: a, b']);
  assert.deepEqual([byPath['tasks/old-study.md'].run, byPath['tasks/old-study.md'].by, byPath['tasks/old-study.md'].source], [null, [], 'folder']);
  assert.deepEqual([byPath['DocsTeam/research/inner/deep.md'].title, byPath['DocsTeam/research/inner/deep.md'].summary], ['Deep', 'No heading here.']);
  // Only on the run's branch: opened from it.
  assert.deepEqual(byPath['notes/only-branch.md'].ref, { run: 'r-d', file: 'notes/only-branch.md' });
  assert.equal(byPath['notes/only-branch.md'].title, 'Only on the branch');
  assert.equal(byPath['notes/only-branch.md'].date, runs[1].ended);
  // Each done run picked once, kept in Chiefmate's data; never a discarded or failed one.
  const store = JSON.parse(readFileSync(path.join(dataDir, 'deliveries.json'), 'utf8'));
  assert.deepEqual(Object.keys(store.runs).sort(), ['r-a', 'r-b', 'r-d']);
  const picks = asked.length;
  await buildIndex(options);
  assert.deepEqual(asked.slice(picks), ['r-d'], 'a done run was picked again'); // only its branch looked at, for the file it alone has
  // New until opened, read after, new again once it changes.
  const status = (idx, key) => withStatus(idx, readJson(path.join(dataDir, 'deliveries.json'), {}).read ?? {}).find(e => e.key === key).status;
  assert.equal(status(index, gains.key), 'new');
  assert.equal(countsOf(index.entries, {}).new, 5);
  assert.equal(markRead(index.entries, { keys: [gains.key, 'ffffffffffffffff'] }, { data: dataDir }).marked, 1);
  assert.equal(status(index, gains.key), 'read');
  assert.deepEqual(countsOf(index.entries, readJson(path.join(dataDir, 'deliveries.json'), {}).read), { total: 5, new: 4, projects: { demo9: { total: 5, new: 4 } } });
  assert.deepEqual(snapshot(), before, 'the index or the read state wrote in the project');
  write(path.join(repo, 'reports', 'gains.md'), '# Gains and savings\n\nUpdated.');
  git(['commit', '-qam', 'later'], { GIT_COMMITTER_DATE: `${Math.floor((Date.now() + hour) / 1000)} +0000` });
  const changed = snapshot();
  const again = await buildIndex(options);
  assert.equal(status(again, gains.key), 'new');
  assert.equal(again.entries.find(e => e.key === gains.key).summary, 'Updated.');
  assert.equal(markRead(again.entries, { project: 'demo9', all: true }, { data: dataDir }).marked, 5);
  assert.equal(countsOf(again.entries, readJson(path.join(dataDir, 'deliveries.json'), {}).read).new, 0);
  assert.deepEqual(snapshot(), changed, 'the index or the read state wrote in the project');
  // Without saving (the command line with the server off), nothing is written in Chiefmate's data either.
  const quiet = path.join(temp, 'deliveries-quiet');
  await buildIndex({ ...options, data: quiet, save: false });
  assert.equal(existsSync(quiet), false);
});

test("deliveries: a study's conclusion, from its section or a labeled line, never its title", () => {
  const study = '# Tea study\n\nA made-up study of tea prices.\n\n## Method\n\nWe read price lists.\n\n## 4. Conclusão\n\nGreen tea costs 20% less. Switch now.\n\nMore text.\n';
  assert.equal(conclusionOf(study), 'Green tea costs 20% less. Switch now.');
  assert.equal(conclusionOf('# T\n\n**Recomendação:** buy plan B, the cheaper one.\n'), 'buy plan B, the cheaper one.');
  assert.equal(conclusionOf('# T\n\n## Recommendation\n\nWe recommend:\n\n- plan B\n- keep A for a month\n- review in May\n- extra\n'), 'We recommend: plan B; keep A for a month; review in May');
  // a conclusion beats a summary; a deeper heading right under it is still in it
  assert.equal(conclusionOf('# T\n## TL;DR\nShort one.\n## Conclusion\n### Main\nThe real one.\n'), 'The real one.');
  assert.equal(conclusionOf('## Summary\n\nOnly a summary here.\n'), 'Only a summary here.');
  // the document's own title is no section; code blocks are skipped
  assert.equal(conclusionOf('# Resumo\n\nNo conclusion here.\n'), null);
  assert.equal(conclusionOf('# T\n\n```\n## Conclusion\nnot this\n```\n'), null);
  assert.equal(excerpt('abc', 10), 'abc');
  const long = excerpt(`${'a'.repeat(50)}${'z'.repeat(50)}`, 20);
  assert.ok(long.startsWith('aaaaaaaaaaaa') && long.endsWith('zzzzzzzz') && long.includes('[…]'), long);
});

test('deliveries: a brief of 2 to 4 short lines, from the file, the final summary, else a line that reads', () => {
  const file = composeBrief({ title: 'Tea study', summary: 'A made-up study of tea prices.', conclusion: 'Green tea costs 20% less.', outcome: { done: ['Wrote the tea study'], change: 'You can pick a cheaper tea.', needs: 'choose a brand' } });
  assert.deepEqual(file.lines, ['A made-up study of tea prices.', 'Conclusion: Green tea costs 20% less.', 'Needs you: choose a brand']);
  assert.deepEqual([file.needs, file.source, file.weak], ['choose a brand', 'file', false]);
  const pr = composeBrief({ type: 'pr', title: 'Faster search', outcome: { done: ['Indexed the notes'], change: 'Search answers at once.', needs: null } });
  assert.deepEqual(pr.lines, ['Indexed the notes', 'Search answers at once.', 'Nothing to do besides reviewing it.']);
  assert.equal(pr.weak, false);
  // a summary that only repeats the title says nothing
  const bare = composeBrief({ title: 'Tea study', summary: 'Tea study' });
  assert.deepEqual([bare.lines, bare.weak, bare.source], [['No summary yet: open it to see the details.'], true, 'basic']);
  assert.ok(composeBrief({ type: 'branch', title: 'X', runSummary: 'Moved the buttons.' }).weak);
  const model = composeBrief({ type: 'routine', title: 'News', model: { what: 'The weekly news check.', result: 'Two new grants open in May.', needs: null } });
  assert.deepEqual([model.lines, model.source, model.weak], [['The weekly news check.', 'Two new grants open in May.', "Doesn't need you."], 'model', false]);
  const wordy = composeBrief({ title: 'T', summary: 's '.repeat(300), conclusion: 'c', outcome: { done: ['d1', 'd2'], change: 'ch', needs: null } });
  assert.ok(wordy.lines.length <= 4 && wordy.lines.every(l => l.length <= 180), JSON.stringify(wordy.lines));
  // in the owner's language
  assert.equal(composeBrief({ title: 'T', conclusion: 'c', summary: 's', lang: 'pt-BR' }).lines[1], 'Conclusão: c');
  assert.equal(runType({ kind: 'mission' }), 'routine');
  assert.equal(runType({ pullRequest: 'https://github.com/example/demo/pull/1' }), 'pr');
  assert.equal(runType({ delivered: '/x' }), 'branch');
  assert.equal(runType({}), null);
  assert.notEqual(briefVersion({ type: 'file', hash: 'a' }), briefVersion({ type: 'file', hash: 'b' }));
  assert.notEqual(briefVersion({ type: 'pr', run: { id: 'r', outcome: null } }), briefVersion({ type: 'pr', run: { id: 'r', outcome: { done: [], change: 'c' } } }));
  const text = runText({ id: 'r', title: 'Run', summary: 'Sum', steps: [{ agent: 'generalist', report: 'first' }, { agent: 'designer', report: 'second' }], review: { agent: 'manager', report: 'verdict' } });
  assert.ok(text.indexOf('verdict') < text.indexOf('second') && text.indexOf('second') < text.indexOf('first'), text);
});

test('deliveries: pull requests, local branches and routines in the list, one entry per run, briefs kept until the content changes', async () => {
  const repo = path.join(temp, 'deliveries-kinds');
  const dataDir = path.join(temp, 'deliveries-kinds-data');
  const git = args => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, windowsHide: true, encoding: 'utf8' }).trim();
  write(path.join(repo, 'README.md'), '# Demo');
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-qm', 'base']);
  write(path.join(repo, 'studies', 'tea.md'), '# Tea study\n\nA made-up study of tea prices.\n\n## Conclusion\n\nGreen tea costs 20% less.\n');
  git(['add', '-A']);
  git(['commit', '-qm', 'study']);
  const hour = 3600e3;
  const at = h => new Date(Date.now() - h * hour).toISOString();
  const steps = [{ agent: 'generalist', status: 'done' }];
  const outcome = (change, needs = null) => ({ done: ['Did the work'], change, needs, lang: 'en' });
  const pr = n => `https://github.com/example/demo/pull/${n}`;
  const runs = [
    { id: 'r-news2', project: 'demo8', kind: 'mission', mission: 'news', origin: 'schedule', status: 'done', title: 'News check', created: at(1), ended: at(1), steps, outcome: outcome('Two grants open in May.') },
    { id: 'r-news1', project: 'demo8', kind: 'mission', mission: 'news', origin: 'schedule', status: 'done', title: 'News check', created: at(2), ended: at(2), steps },
    { id: 'r-local', project: 'demo8', kind: 'task', status: 'done', branch: 'run-local', delivered: '/made/up/clone', title: 'Local buttons', summary: 'Moved the buttons.', created: at(3), ended: at(3), steps },
    { id: 'r-code', project: 'demo8', kind: 'task', status: 'done', branch: 'run-code', pullRequest: pr(8), title: 'Faster search', created: at(4), ended: at(4), steps, outcome: outcome('Search answers at once.') },
    { id: 'r-gone', project: 'demo8', kind: 'task', status: 'done', branch: 'run-gone', pullRequest: pr(9), discarded: { at: at(4) }, title: 'Discarded', created: at(5), ended: at(5), steps },
    { id: 'r-quiet', project: 'demo8', kind: 'task', status: 'done', branch: 'run-quiet', title: 'Nothing to deliver', created: at(5), ended: at(5), steps },
    { id: 'r-study', project: 'demo8', kind: 'task', status: 'done', branch: 'run-study', pullRequest: pr(7), merged: { at: at(5) }, title: 'Tea study', created: at(6), ended: at(6), steps, outcome: outcome('You can pick a cheaper tea.') },
  ];
  const changes = { 'r-study': [['A', 'studies/tea.md']], 'r-code': [['A', 'src/search.js']] };
  const filesOf = async run => ({ available: true, dir: repo, branch: 'main', files: (changes[run.id] ?? []).map(([status, file]) => ({ status, file, kind: kindOf(path.posix.basename(file)) })) });
  const config = { quick_model: 'haiku', projects: { demo8: { name: 'Demo eight', local_clone: repo, main_branch: 'main' } } };
  const options = { config, runs, data: dataDir, workspaces: path.join(temp, 'deliveries-kinds-workspaces'), filesOf, nameOf: () => 'Max' };
  const index = await buildIndex(options);
  const byRun = Object.fromEntries(index.entries.map(e => [e.run, e]));
  // The study's run is one entry, its file's (key unchanged), with its pull request among the links; no discarded or
  // empty run; one entry per mission, its latest run.
  assert.deepEqual(index.entries.map(e => [e.type, e.run]).sort(), [['branch', 'r-local'], ['file', 'r-study'], ['pr', 'r-code'], ['routine', 'r-news2']]);
  const study = byRun['r-study'];
  assert.equal(study.key, deliveryKey('demo8', 'studies/tea.md'));
  assert.deepEqual(study.brief.lines, ['A made-up study of tea prices.', 'Conclusion: Green tea costs 20% less.', "Doesn't need you."]);
  assert.deepEqual(study.links, { file: study.ref, pr: pr(7), run: 'r-study', page: '#log/r-study', branch: null, branchAt: null });
  assert.equal(study.state, 'merged');
  const code = byRun['r-code'];
  assert.deepEqual([code.key, code.title, code.kind, code.ref, code.path, code.state, code.by], [deliveryKey('demo8', 'run:r-code'), 'Faster search', null, null, null, 'waiting', ['Max']]);
  assert.deepEqual(code.brief.lines, ['Did the work', 'Search answers at once.', 'Nothing to do besides reviewing it.']);
  assert.equal(code.links.pr, pr(8));
  const local = byRun['r-local'];
  assert.deepEqual([local.links.branch, local.links.branchAt, local.links.pr, local.brief.lines, local.brief.weak], ['run-local', '/made/up/clone', null, ['Moved the buttons.'], true]);
  const news = byRun['r-news2'];
  assert.deepEqual([news.key, news.routine, news.mission, news.brief.lines[1]], [deliveryKey('demo8', 'routine:news'), true, 'news', 'Two grants open in May.']);
  // The first time, the runs with no file that already ended count as read; the file stays new.
  const read = () => readJson(path.join(dataDir, 'deliveries.json'), {}).read ?? {};
  assert.deepEqual(withStatus(index, read()).filter(e => e.status === 'new').map(e => e.run), ['r-study']);

  // Kept: a second build makes no brief (a kept one changed by hand stays as it is) ...
  const file = path.join(dataDir, 'deliveries.json');
  const store = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(store.kindsSince && store.briefs[study.key].version === study.brief.version);
  store.briefs[study.key].lines = ['Kept line'];
  writeFileSync(file, JSON.stringify(store));
  assert.deepEqual((await buildIndex(options)).entries.find(e => e.key === study.key).brief.lines, ['Kept line']);
  // ... until the file's content changes.
  write(path.join(repo, 'studies', 'tea.md'), '# Tea study\n\nA made-up study of tea prices.\n\n## Conclusion\n\nBlack tea is the cheapest now.\n');
  const changed = (await buildIndex(options)).entries.find(e => e.key === study.key).brief;
  assert.equal(changed.lines[1], 'Conclusion: Black tea is the cheapest now.');
  assert.notEqual(changed.version, study.brief.version);
  // A later run of the mission is new again.
  const later = await buildIndex({ ...options, runs: [{ ...runs[0], id: 'r-news3', created: at(0.5), ended: at(0.5) }, ...runs] });
  assert.equal(withStatus(later, read()).find(e => e.key === news.key).status, 'new');

  // The quick model's brief for the one with no result line, kept by the next builds.
  const asked = [];
  const ask = async ({ title, about, text }) => {
    asked.push({ title, about, text });
    return { what: 'The buttons moved to the top.', result: 'Fewer taps to save.', needs: null };
  };
  const built = await buildIndex(options);
  assert.equal(await briefTick({ data: dataDir, config, index: built, ask, read: async e => ({ about: e.type, text: `report of ${e.run}` }) }), 1);
  assert.deepEqual(asked.map(a => [a.title, a.text]), [['Local buttons', 'report of r-local']]);
  const again = (await buildIndex(options)).entries.find(e => e.run === 'r-local').brief;
  assert.deepEqual([again.lines, again.source, again.weak], [['The buttons moved to the top.', 'Fewer taps to save.', 'Nothing to do besides reviewing it.'], 'model', false]);
  assert.equal(await briefTick({ data: dataDir, config, index: await buildIndex(options), ask, read: async () => ({ about: 'x', text: 'y' }) }), 0);
  // Its card in Needs you takes the same brief; a run not in the list gets one from its final summary.
  assert.deepEqual(runBrief({ id: 'zz', title: 'Other', outcome: outcome('It works.') }, { language: 'en' }).lines, ['Did the work', 'It works.', 'Nothing to do besides reviewing it.']);
  // A study, a pull request and a branch waiting, a mission's latest result: all the owner's, none set aside.
  assert.deepEqual(index.entries.map(e => e.aside), [null, null, null, null]);
});

test('deliveries: only what is the owner\'s to read or decide by default, the rest set aside with its reason', () => {
  const day = 864e5;
  const at = Date.parse('2026-06-10T12:00:00Z');
  const ago = d => new Date(at - d * day).toISOString();
  const config = {
    projects: { app: { repository: 'https://github.com/example/chiefmate' }, shop: {}, old: {}, home: {}, gone: { standing: { state: 'retired', since: ago(3) } } },
    // "old" still has the manager's old marks (days emptied, the schedule kept apart); "home" only a mission run when asked
    missions: {
      daily: { project: 'shop', schedule: { days: ['mon', 'thu'], time: '09:00' } },
      sleepy: { project: 'old', schedule: { days: [], time: '09:00' }, schedule_hibernado: { days: ['mon'], time: '09:00' } },
      idle: { project: 'old', schedule: { days: [] }, schedule_desligado: { days: ['fri'], time: '10:00' } },
      asked: { project: 'home', schedule: { days: [] } },
    },
  };
  const entries = [
    { key: 'study', project: 'shop', type: 'file', path: 'docs/pricing.md', state: 'merged', date: ago(20) },
    { key: 'pr-open', project: 'shop', type: 'pr', state: 'waiting', date: ago(30) },
    { key: 'pr-done', project: 'shop', type: 'pr', state: 'merged', date: ago(1) },
    { key: 'branch-done', project: 'home', type: 'branch', state: 'merged', date: ago(1) },
    { key: 'daily-new', project: 'shop', type: 'routine', routine: true, mission: 'daily', state: 'merged', date: ago(1) },
    { key: 'daily-old', project: 'shop', type: 'routine', routine: true, mission: 'daily', state: 'merged', date: ago(2) },
    { key: 'daily-doc', project: 'shop', type: 'file', routine: true, mission: 'daily', path: 'report.md', state: 'merged', date: ago(3) },
    { key: 'note', project: 'home', type: 'file', path: 'tarefas/2026-06-01-bank.md', state: 'merged', date: ago(2) },
    { key: 'note-asks', project: 'home', type: 'file', path: 'tarefas/2026-06-08-bank.md', state: 'merged', date: ago(2), brief: { needs: 'Pick a bank.' } },
    { key: 'note-asked-long-ago', project: 'home', type: 'file', path: 'Tasks/old.md', state: 'merged', date: ago(8), brief: { needs: 'Pick a bank.' } },
    { key: 'note-waiting', project: 'home', type: 'file', path: 'tarefas/x.md', state: 'waiting', date: ago(9) },
    { key: 'study-folder', project: 'home', type: 'file', path: 'tasks/plan.md', folder: true, state: null, date: ago(30) },
    { key: 'review-done', project: 'shop', type: 'file', path: 'docs/design-review/2026-06-01-top/README.md', state: 'merged', date: ago(5) },
    { key: 'review-open', project: 'shop', type: 'file', path: 'docs/antes-depois/top/comparacao.pdf', state: 'waiting', date: ago(5) },
    { key: 'app-doc', project: 'app', type: 'file', path: 'docs/effort.md', state: 'merged', date: ago(1) },
    { key: 'app-open', project: 'app', type: 'file', path: 'docs/design-review/x/README.md', state: 'waiting', date: ago(1) },
    { key: 'resting', project: 'old', type: 'file', path: 'docs/study.md', state: 'waiting', date: ago(1) },
  ];
  assert.deepEqual([...restingProjects(config)].sort(), ['gone', 'old']);
  const marked = setAside(entries, { config, at });
  assert.deepEqual(Object.fromEntries(marked.map(e => [e.key, e.aside])), {
    study: null, 'pr-open': null, 'pr-done': 'merged', 'branch-done': 'merged', 'daily-new': null, 'daily-old': 'older', 'daily-doc': null,
    note: 'notes', 'note-asks': null, 'note-asked-long-ago': 'notes', 'note-waiting': null, 'study-folder': null,
    'review-done': 'reviewed', 'review-open': null, 'app-doc': 'app', 'app-open': null, resting: 'resting',
  });
  assert.ok(marked.every(e => ASIDE.includes(e.aside) || e.aside === null));
  assert.equal(entries[0].aside, undefined, 'the entries given were changed');
  // "new" counts only what is shown by default; the total keeps every one.
  const counts = countsOf(marked, {});
  assert.deepEqual([counts.total, counts.new, counts.projects.old], [17, 9, { total: 1, new: 0 }]);
  // The app: the list by default, and every one with "Show all".
  assert.equal(forOwner(marked).length, 9);
  assert.equal(forOwner(marked, true).length, 17);
  // With all of them shown, the ones set aside never count (nor show) as new.
  assert.deepEqual(listCounts(forOwner(marked.map(e => ({ ...e, status: 'new' })), true)), { total: 17, new: 9 });
});

test("deliveries: the quick model's briefs in the background, a few a minute, a cap a day, one try per version, never throwing", async () => {
  const dataDir = path.join(temp, 'deliveries-tick-data');
  const entry = i => ({ key: deliveryKey('demo7', `run:r${i}`), run: `r${i}`, type: 'pr', title: `Run ${i}`, brief: { lines: [`Run ${i}`], needs: null, source: 'basic', weak: true, version: `v${i}` } });
  const index = { entries: [1, 2, 3, 4, 5].map(entry) };
  const config = { quick_model: 'haiku', language: 'en' };
  let calls = 0;
  const ask = async ({ title }) => {
    calls++;
    if (title === 'Run 2') return null; // the model failed: tried, never again for this version
    if (title === 'Run 4') throw new Error('broken');
    return { what: `${title} did things.`, result: 'It works.', needs: null };
  };
  const read = async () => ({ about: 'x', text: 'the reports' });
  const day = new Date(2026, 2, 1, 10);
  const tick = (more = {}) => briefTick({ data: dataDir, config, index, ask, read, perTick: 2, perDay: 3, at: day, ...more });
  assert.equal(await tick(), 2);
  assert.equal(await tick(), 1); // the day's cap
  assert.equal(await tick(), 0);
  assert.equal(calls, 3);
  const store = () => JSON.parse(readFileSync(path.join(dataDir, 'deliveries.json'), 'utf8'));
  assert.deepEqual(store().briefDay, { day: '2026-3-1', count: 3 });
  assert.deepEqual(index.entries.map(e => e.brief.source), ['model', 'basic', 'model', 'basic', 'basic']);
  assert.deepEqual(index.entries[0].brief.lines, ['Run 1 did things.', 'It works.', 'Nothing to do besides reviewing it.']);
  // The next day: the two left, the one that failed not again; then nothing.
  const next = new Date(2026, 2, 2, 10);
  assert.equal(await tick({ at: next }), 2);
  assert.equal(await tick({ at: next }), 0);
  assert.equal(calls, 5);
  assert.deepEqual(Object.values(store().briefs).map(b => b.tried).sort(), ['v1', 'v2', 'v3', 'v4', 'v5']);
  // A new version of one is tried again; with the quick model off or no index, nothing.
  index.entries[1].brief = { ...index.entries[1].brief, version: 'v2b' };
  assert.equal(await tick({ at: next, config: { quick_model: false } }), 0);
  assert.equal(await tick({ at: next, index: null }), 0);
  assert.equal(await tick({ at: next }), 1);
  // Nothing to read (a PDF with no run): tried, no call, not counted.
  const pdf = { entries: [{ key: deliveryKey('demo7', 'a.pdf'), type: 'file', kind: 'pdf', title: 'A', brief: { lines: ['A'], weak: true, source: 'basic', version: 'p1' } }] };
  const third = new Date(2026, 2, 3, 10);
  assert.equal(await tick({ at: third, index: pdf, read: async () => null }), 0);
  assert.equal(store().briefs[pdf.entries[0].key].tried, 'p1');
  assert.deepEqual(store().briefDay, { day: '2026-3-3', count: 0 });
});

test("deliveries: the before and after files of a run, a study folder and an old pick, for the list, the run's page and its card", async () => {
  assert.deepEqual(compareOf([
    { file: 'docs/design-review/2026-01-02-tabs/before-after.html', status: 'A' }, { file: 'docs/design-review/2026-01-02-tabs/README.md', status: 'A' },
    { file: 'docs/design-review/2026-01-02-tabs/before-tabs.png', status: 'A' }, { file: 'docs/design-review/2026-01-02-tabs/after-tabs.png', status: 'A' },
    { file: 'docs/notes/README.md', status: 'A' }, { file: 'docs/notes/after-only.png', status: 'A' }, { file: 'reports/antes-depois.pdf', status: 'M' },
    { file: 'scripts/fixtures/before-after.html', status: 'A' }, { file: '.tmp/before-after.html', status: 'A' }, { file: 'gone/before-after.html', status: 'D' },
    { file: 'secret/before-after.html', status: 'A' }, { file: 'docs/x:y/before-after.html', status: 'A' }, { file: 'docs/../before-after.html', status: 'A' },
  ]), [{ file: 'docs/design-review/2026-01-02-tabs/before-after.html', kind: 'html' }, { file: 'reports/antes-depois.pdf', kind: 'pdf' }, { file: 'docs/design-review/2026-01-02-tabs/README.md', kind: 'md' }]);
  assert.equal(compareOf(Array.from({ length: 20 }, (_, i) => ({ file: `r${i}/before-after.html`, status: 'A' }))).length, MAX_COMPARE);

  const repo = path.join(temp, 'deliveries-compare');
  const dataDir = path.join(temp, 'deliveries-compare-data');
  const git = args => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, windowsHide: true, encoding: 'utf8' }).trim();
  write(path.join(repo, 'README.md'), '# Demo');
  write(path.join(repo, 'docs', 'review', 'README.md'), '# Made-up review\n\nThe tabs moved to the top.');
  write(path.join(repo, 'docs', 'review', 'before-after.html'), '<h1>x</h1>');
  write(path.join(repo, 'docs', 'review', 'before-tabs.png'), 'b');
  write(path.join(repo, 'docs', 'review', 'after-tabs.png'), 'a');
  write(path.join(repo, 'studies', 'tea.md'), '# Tea study\n\nA made-up study.');
  write(path.join(repo, 'studies', 'tea-antes-depois.pdf'), '%PDF-1.7');
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-qm', 'base']);
  const at = h => new Date(Date.now() - h * 3600e3).toISOString();
  const steps = [{ agent: 'designer', status: 'done' }];
  const runs = [
    { id: 'r-review', project: 'demo5', kind: 'task', status: 'done', branch: 'run-review', pullRequest: 'https://github.com/example/demo/pull/3', title: 'Tabs on top', created: at(1), ended: at(1), steps },
    { id: 'r-old', project: 'demo5', kind: 'task', status: 'done', branch: 'run-old', delivered: '/made/up/clone', title: 'Older review', created: at(2), ended: at(2), steps },
  ];
  const review = [['A', 'docs/review/README.md'], ['A', 'docs/review/before-after.html'], ['A', 'docs/review/before-tabs.png'], ['A', 'docs/review/after-tabs.png']];
  const changes = { 'r-review': review, 'r-old': [['A', 'src/app.js'], ['A', 'docs/review/before-after.html']] };
  const read = [];
  const filesOf = async run => {
    read.push(run.id);
    return { available: true, dir: repo, branch: 'main', files: (changes[run.id] ?? []).map(([status, file]) => ({ status, file, kind: kindOf(path.posix.basename(file)) })) };
  };
  // An old pick, kept before the before and after files were.
  write(path.join(dataDir, 'deliveries.json'), JSON.stringify({ runs: { 'r-old': { at: at(2), candidates: [] } } }));
  const config = { projects: { demo5: { name: 'Demo five', local_clone: repo, main_branch: 'main', deliveries: { folders: ['studies'] } } } };
  const options = { config, runs, data: dataDir, workspaces: path.join(temp, 'deliveries-compare-workspaces'), filesOf, nameOf: () => 'Max' };
  const index = await buildIndex(options);
  const byKey = Object.fromEntries(index.entries.map(e => [e.path ?? e.run, e]));
  const shown = e => e.compare.map(c => [c.kind, c.path, c.ref.path ? path.relative(repo, c.ref.path).split(path.sep).join('/') : c.ref]);
  assert.deepEqual(shown(byKey['docs/review/README.md']), [['html', 'docs/review/before-after.html', 'docs/review/before-after.html'], ['md', 'docs/review/README.md', 'docs/review/README.md']]);
  assert.deepEqual(shown(byKey['r-old']), [['html', 'docs/review/before-after.html', 'docs/review/before-after.html']]);
  assert.deepEqual(shown(byKey['studies/tea.md']), [['pdf', 'studies/tea-antes-depois.pdf', 'studies/tea-antes-depois.pdf']]);
  // The old pick got its list once, kept; the next build reads no run again.
  const store = JSON.parse(readFileSync(path.join(dataDir, 'deliveries.json'), 'utf8'));
  assert.deepEqual(store.runs['r-old'].compare, [{ file: 'docs/review/before-after.html', kind: 'html' }]);
  read.length = 0;
  await buildIndex(options);
  assert.deepEqual(read.filter(id => id === 'r-old'), []);
  // The run's page: from its kept pick (or its branch now); its card in Needs you, what is known with no reading (a
  // run nothing knows yet is read once in the background, for the next time).
  const later = [];
  assert.deepEqual(compareCached(runs[0], { read: async r => later.push(r.id) }), []);
  assert.deepEqual(compareCached(runs[0], { read: async r => later.push(r.id) }), []);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(later, ['r-review']);
  assert.deepEqual(compareCached({ id: 'r-broken' }, { read: async () => { throw new Error('unreadable'); } }), []);
  const items = await runCompare(runs[0], { config, data: dataDir, workspaces: options.workspaces, filesOf });
  assert.deepEqual(items.map(c => [c.name, c.kind]), [['before-after.html', 'html'], ['README.md', 'md']]);
  assert.deepEqual(compareCached(runs[0]), items);
  const going = { id: 'r-going', project: 'demo5', status: 'running', branch: 'run-going' };
  changes['r-going'] = review.slice(1);
  assert.deepEqual((await runCompare(going, { config, data: dataDir, workspaces: options.workspaces, filesOf })).map(c => c.kind), ['html']);
});

test('deliveries: the read route is the owner\'s, its keys and project checked', () => {
  assert.equal(ownerOnly('/api/deliveries/read', { keys: ['0123456789abcdef'] }), true);
  const projects = { demo9: {} };
  assert.deepEqual(deliveriesReadBody({ keys: ['0123456789abcdef', '0123456789abcdef'] }, projects), { keys: ['0123456789abcdef'] });
  assert.deepEqual(deliveriesReadBody({ all: true, project: 'demo9' }, projects), { all: true, project: 'demo9' });
  assert.deepEqual(deliveriesReadBody({ all: true }, projects), { all: true, project: null });
  for (const body of [{ all: true, project: 'other' }, { keys: [] }, { keys: ['../x'] }, { keys: 'abc' }, {}, { keys: Array(501).fill('0123456789abcdef') }]) {
    assert.ok(deliveriesReadBody(body, projects).error, JSON.stringify(body).slice(0, 60));
  }
});

// A project's Deliveries card on its At a glance (cut 6 of the simpler app): how many wait for the owner, the newest
// one's title, the set-aside ones only counted, the way to the project's deliveries.
test("a project's Deliveries card: what waits for the owner, the newest first, the rest counted aside", () => {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
  const t = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
  const card = new Deliveries({ t, esc });
  assert.match(card.cardHtml('demo9'), /Loading…/, 'not read yet');
  card.data = { entries: [
    { key: 'a', project: 'demo9', date: '2026-05-01T10:00:00Z', status: 'new', title: 'New <page>' },
    { key: 'b', project: 'demo9', date: '2026-04-01T10:00:00Z', status: 'read', title: 'Older' },
    { key: 'c', project: 'demo9', date: '2026-03-01T10:00:00Z', status: 'new', aside: true, title: 'Merged' },
  ] };
  const html = card.cardHtml('demo9');
  assert.match(html, /^<a class="summary-card" href="#deliveries\/demo9">/);
  assert.match(html, /1 new of 2 deliveries/);
  assert.match(html, /<span class="hint">New &lt;page><\/span>/, 'the newest title, escaped');
  card.data.entries = card.data.entries.filter(e => e.aside);
  assert.match(card.cardHtml('demo9'), /Nothing waiting for you<\/span><span class="hint">1 set aside/);
  assert.match(card.cardHtml('other'), /No deliveries yet<\/span><\/a>$/);
});

// The app's side (ui/deliveries.js): the list shown, newest first, with the ones opened here marked read.
test('deliveries in the app: filtered by project, newest first, opened ones read, chips and companions', () => {
  const entries = [
    { key: 'a', project: 'demo9', date: '2026-03-01T10:00:00Z', status: 'new', ref: { path: 'C:/x/a.md' }, name: 'a.md', kind: 'markdown', companions: [{ ref: { path: 'C:/x/a.csv' }, name: 'a.csv', kind: 'table' }] },
    { key: 'b', project: 'other', date: '2026-04-01T10:00:00Z', status: 'read' },
    { key: 'c', project: 'demo9', date: null, status: 'new' },
    { key: 'd', project: 'demo9', date: '2026-05-01T10:00:00Z', status: 'new' },
  ];
  assert.deepEqual(deliveriesOf(entries).map(e => e.key), ['d', 'b', 'a', 'c']);
  const mine = deliveriesOf(entries, { project: 'demo9', read: new Set(['d']) });
  assert.deepEqual(mine.map(e => [e.key, e.status]), [['d', 'read'], ['a', 'new'], ['c', 'new']]);
  assert.deepEqual(listCounts(mine), { total: 3, new: 2 });
  assert.equal(entries[3].status, 'new', 'the entries themselves are left as they were');
  const chips = projectChips([{ id: 'other', name: 'Other' }, { id: 'demo9', name: 'Demo' }, { id: 'empty', name: 'Empty' }], entries);
  assert.deepEqual(chips.map(c => [c.id, c.new, c.total]), [['demo9', 3, 3], ['other', 0, 1]]);
  assert.deepEqual(relatedOf(entries[0]).map(r => r.name), ['a.md', 'a.csv']);
  // The before and after: the app's own addresses only, a README in the viewer, nothing from a file made a link.
  const compare = [
    { name: 'before-after.html', kind: 'html', path: 'docs/a/before-after.html', ref: { path: 'C:/x/docs/a/before-after.html' } },
    { name: 'before-after.pdf', kind: 'pdf', path: 'docs/b/before-after.pdf', ref: { run: 'r1', file: 'docs/b/before-after.pdf' } },
    { name: 'README.md', kind: 'md', path: 'docs/a/README.md', ref: { path: 'C:/x/docs/a/README.md' } },
    { name: 'before-after.html', kind: 'html', path: 'docs/c/before-after.html', ref: { path: 'javascript:alert(1)' } },
    { name: 'x.html', kind: 'html', ref: 'javascript:alert(1)' }, { name: 'y.html', kind: 'html', ref: { url: 'https://example.com' } }, { name: 'z.exe', kind: 'exe', ref: { path: 'C:/z.exe' } },
  ];
  const links = compareLinks(compare);
  assert.deepEqual(links.map(l => [l.label, l.href === null]), [['Before and after · a', false], ['Before and after (PDF)', false], ['Before and after (text)', true], ['Before and after · c', false]]);
  for (const l of links.filter(x => x.href)) {
    const url = new URL(l.href, 'http://127.0.0.1:4747/');
    assert.deepEqual([url.origin, url.pathname], ['http://127.0.0.1:4747', '/api/files/raw'], l.href);
  }
  assert.equal(links[1].href, '/api/files/raw?run=r1&file=docs%2Fb%2Fbefore-after.pdf');
  assert.deepEqual(compareLinks(null), []);
  // The viewer's files of a delivery: its before and after after its own, none twice.
  const withCompare = { ...entries[0], compare: [...compare.slice(0, 3), { name: 'a.md', kind: 'md', ref: { path: 'C:/X/A.md' } }] };
  assert.deepEqual(relatedOf(withCompare).map(r => [r.name, r.kind]), [['a.md', 'markdown'], ['a.csv', 'table'], ['before-after.html', 'html'], ['before-after.pdf', 'pdf'], ['README.md', 'markdown']]);
  assert.equal(deliveriesProject('#deliveries/demo%209'), 'demo 9');
  assert.equal(deliveriesProject('#deliveries'), null);
});

test('deliveries in the app: the brief first, its owner line marked, then the buttons in words, and the filter by kind', () => {
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const pr = {
    key: 'p', status: 'new', type: 'pr', ref: null, links: { pr: 'https://example.com/demo/pull/7', page: '#log/r7', branch: null },
    brief: { lines: ['A new checkout page.', 'Shipping shows before paying.', 'Needs you: pick the delivery time <b>'], needs: 'pick the delivery time <b>' },
    compare: [{ name: 'before-after.html', kind: 'html', ref: { run: 'r7', file: 'docs/x/before-after.html' } }],
  };
  // the line that asks the owner is marked, the one that says nothing is needed is quiet, and every text is escaped
  assert.deepEqual(briefLines(pr).map(l => l.tone), ['', '', 'needs']);
  assert.deepEqual(briefLines({ brief: { lines: ['A study.', "Doesn't need you."], needs: null } }).map(l => l.tone), ['', 'quiet']);
  assert.deepEqual(briefLines({ summary: 'Old entry, no brief.' }).map(l => l.text), ['Old entry, no brief.']);
  assert.deepEqual(briefLines({}), []);
  const html = briefHtml(pr, { t: s => s, esc });
  assert.match(html, /<p class="needs">Needs you: pick the delivery time &lt;b&gt;<\/p>/);
  assert.ok(html.indexOf('A new checkout page.') < html.indexOf('Needs you'), 'the lines in their order');
  // the buttons: the pull request, the before and after (the app's own address), the run's report; never another scheme
  assert.deepEqual(deliveryLinks(pr).map(l => [l.what, l.label]), [['pr', 'See the PR'], ['compare', 'Before and after'], ['report', 'Full report']]);
  assert.match(deliveryLinks(pr)[1].href, /^\/api\/files\/raw\?/);
  assert.deepEqual(deliveryLinks({ ...pr, links: { ...pr.links, pr: 'javascript:alert(1)' } }).map(l => l.what), ['compare', 'report']);
  const file = { key: 'f', status: 'read', type: 'file', ref: { path: 'C:/x/a.md' }, path: 'docs/a.md', routine: true, links: { pr: null, page: '#log/r8', branch: null } };
  const branch = { key: 'b', status: 'new', type: 'branch', ref: null, links: { pr: null, page: '#log/r9', branch: 'chiefmate/demo-9' } };
  assert.deepEqual(deliveryLinks(file).map(l => l.what), ['file', 'report']);
  assert.deepEqual(deliveryLinks(branch).map(l => [l.what, l.href]), [['branch', '#log/r9']], 'its button leads to the run page already');
  // the filter by kind: a file a routine delivered counts under both; only when the list has two kinds or more
  assert.deepEqual(typeChips([pr, file, branch]).map(c => [c.type, c.total, c.new]), [['file', 1, 0], ['pr', 1, 1], ['branch', 1, 1], ['routine', 1, 0]]);
  assert.deepEqual(typeChips([pr, { ...pr, key: 'q' }]), []);
  assert.ok(ofType(file, 'routine') && ofType(file, 'file') && !ofType(file, 'pr') && ofType(file, ''));
});

test("instructions in the app: the tab's address, the filter by project and agent, what is new and its count in words", () => {
  assert.deepEqual(instructionsAddress('#instructions'), { id: null, project: null, agent: null });
  assert.deepEqual(instructionsAddress('#instructions/0a1b2c3d?project=shop&agent=writer'), { id: '0a1b2c3d', project: 'shop', agent: 'writer' });
  assert.deepEqual(instructionsAddress('#instructions/../x?agent=writer'), { id: null, project: null, agent: 'writer' });
  assert.equal(instructionsAddress('#instructionsx'), null);
  assert.equal(instructionsAddress('#deliveries'), null);
  assert.equal(instructionsHash({ id: '0a1b2c3d', project: 'shop', agent: 'writer' }), '#instructions/0a1b2c3d?project=shop&agent=writer');
  assert.equal(instructionsHash({ id: 'nope', agent: 'a b' }), '#instructions?agent=a+b');
  assert.deepEqual(instructionsAddress(instructionsHash({ project: 'café', agent: 'w@shop' })), { id: null, project: 'café', agent: 'w@shop' });
  const e = (id, scope, extra = {}) => ({ id, scope, new: true, at: `2026-01-0${id.at(-1)}T10:00:00Z`, ...extra });
  const list = [e('aaaaaaa1', { project: 'shop', agent: 'writer' }), e('aaaaaaa2', { agent: 'writer' }), e('aaaaaaa3', { project: 'blog' }, { new: false }), e('aaaaaaa4', { project: 'shop' })];
  assert.deepEqual(changesOf(list, { project: 'shop' }).map(x => x.id), ['aaaaaaa1', 'aaaaaaa4']);
  assert.deepEqual(changesOf(list, { project: NO_PROJECT }).map(x => x.id), ['aaaaaaa2']);
  assert.deepEqual(changesOf(list, { agent: 'writer' }).map(x => x.id), ['aaaaaaa1', 'aaaaaaa2']);
  assert.ok(inFilter(list[0], {}) && !inFilter(list[2], { agent: 'writer' }));
  // opened here since the list was read: no longer new, the list itself untouched
  const read = changesOf(list, { read: new Set(['aaaaaaa1']) });
  assert.deepEqual(changeCounts(read), { total: 4, new: 2 });
  assert.equal(list[0].new, true);
  // the filter's choices: projects counted on the agent picked, agents on the project picked; "every project" last
  const names = { project: x => ({ shop: 'Shop', blog: 'Blog' })[x] ?? x, agent: x => x };
  const all = filterChoices(list, {}, names);
  assert.deepEqual(all.projects.map(p => [p.id, p.total, p.new]), [['blog', 1, 0], ['shop', 2, 2], [NO_PROJECT, 1, 1]]);
  assert.deepEqual(all.agents.map(a => [a.id, a.total]), [['writer', 2]]);
  assert.deepEqual(filterChoices(list, { agent: 'writer' }, names).projects.map(p => p.id), ['shop', NO_PROJECT]);
  assert.deepEqual(filterChoices(list, { project: 'blog', agent: 'designer' }, names).agents.map(a => [a.id, a.total]), [['designer', 0]]);
  // counts in words: one and many apart, never "(s)"
  const t = (s, v = {}) => serverFill(s, v);
  assert.equal(changesLine({ total: 0, new: 0 }, t), '');
  assert.equal(changesLine({ total: 1, new: 1 }, t), '1 new change');
  assert.equal(changesLine({ total: 7, new: 1 }, t), '1 new of 7 changes');
  assert.equal(changesLine({ total: 1, new: 0 }, t), '1 change, already read');
  assert.equal(changesLine({ total: 7, new: 0 }, t), '7 changes, all read');
});

test('instructions in the app: who made a change, how, and where it came from as links', () => {
  assert.deepEqual(whoOf({ by: 'owner' }), { kind: 'owner', agent: null, likely: false });
  assert.deepEqual(whoOf({ by: 'manager', inferred: true }), { kind: 'manager', agent: 'manager', likely: true });
  assert.deepEqual(whoOf({ by: 'agent:writer' }), { kind: 'agent', agent: 'writer', likely: false });
  assert.deepEqual(whoOf({ by: 'outside', inferred: true }), { kind: 'outside', agent: null, likely: false });
  assert.deepEqual(whoOf({ by: 'agent:' }).kind, 'outside');
  assert.equal(viaWord('file'), 'by hand in the settings');
  assert.equal(viaWord('nope'), '');
  const run = id => (id === '2026-01-02-0304-writer' ? { title: 'Shorter notes', pr: 'https://github.com/example/shop/pull/7' } : null);
  const links = originLinks({ ref: { run: '2026-01-02-0304-writer', pr: 7, plan: 41 }, audit: { library: 'notes', path: 'audits/week-1.md', proposal: '3', open: { path: 'C:/x/audits/week-1.md' } } }, { run });
  assert.deepEqual(links.map(l => [l.what, l.label, l.href]), [
    ['run', 'Run: Shorter notes', '#log/2026-01-02-0304-writer'], ['pr', 'PR #7', 'https://github.com/example/shop/pull/7'],
    ['plan', 'Board item #41', '#planning'], ['audit', 'Audit proposal 3 (week-1.md)', null],
  ]);
  assert.deepEqual(links[3].open, { path: 'C:/x/audits/week-1.md' });
  // a pull request with no run known has no address; one from git counts too; only http(s) goes out
  assert.deepEqual(originLinks({ git: { pr: 9 } }).map(l => [l.label, l.href]), [['PR #9', null]]);
  assert.equal(originLinks({ ref: { run: 'r1', pr: 2 } }, { run: () => ({ pr: 'javascript:alert(1)' }) })[1].href, null);
  assert.deepEqual(originLinks({ ref: { run: 'r1' } }).map(l => l.label), ['Run r1']);
  assert.deepEqual(originLinks({ audit: { library: 'notes', path: 'a.md', proposal: '2' } })[0].open, null);
  assert.deepEqual(originLinks({}), []);
});

test('instructions in the app: a changed region as marked lines and side by side, its lines and the gap to the next', () => {
  const hunk = { before: 3, after: 3, lines: [[' ', 'a'], ['-', 'b'], ['+', 'B'], ['-', 'c'], ['+', 'C'], ['+', 'D'], [' ', 'e']] };
  assert.deepEqual(markedRows(hunk).map(r => [r.op, r.a, r.b]), [[' ', 3, 3], ['-', 4, null], ['+', null, 4], ['-', 5, null], ['+', null, 5], ['+', null, 6], [' ', 6, 7]]);
  // side by side: removed on the left, added on the right, paired from the top even when they come in turns
  const rows = splitRows(hunk).map(r => [r.left?.text ?? null, r.right?.text ?? null]);
  assert.deepEqual(rows, [['a', 'a'], ['b', 'B'], ['c', 'C'], [null, 'D'], ['e', 'e']]);
  assert.deepEqual(splitRows({ before: 1, after: 1, lines: [['-', 'x'], ['-', 'y']] }).map(r => [r.left.a, r.right]), [[1, null], [2, null]]);
  assert.deepEqual(hunkRange(hunk), { from: 3, to: 7, after: true });
  assert.deepEqual(hunkRange({ before: 8, after: 8, lines: [['-', 'x'], ['-', 'y']] }), { from: 8, to: 9, after: false });
  // the unchanged lines between two regions, counted in the text before
  assert.equal(gapBetween(hunk, { before: 20, after: 21, lines: [['-', 'z']] }), 13);
  assert.equal(gapBetween(null, hunk), 0);
  assert.equal(gapBetween(hunk, { before: 7, after: 8, lines: [] }), 0);
});

// ---------- A table's chart (ui/charts.js): Brazilian formats, the chart offered, points and totals ----------

test('charts: numbers in Brazilian and English formats, with currency, sign and percent', () => {
  const n = s => parseNumber(s)?.value ?? null;
  assert.deepEqual(parseNumber('R$ 1.234,56'), { value: 1234.56, currency: 'BRL', percent: false });
  assert.equal(n('-50,00'), -50);
  assert.equal(n('R$ -1.000,00'), -1000);
  assert.equal(n('-R$ 30,00'), -30);
  assert.equal(n('(30,00)'), -30);
  assert.deepEqual(parseNumber('12%'), { value: 12, currency: null, percent: true });
  assert.equal(n('12,5%'), 12.5);
  assert.equal(n('1.500'), 1500);
  assert.equal(n('1.234.567'), 1234567);
  assert.equal(n('12.5'), 12.5);
  assert.equal(n('0.125'), 0.125);
  assert.equal(n('1,234.56'), 1234.56);
  assert.equal(n('US$ 10.00'), 10);
  for (const s of ['', 'abc', '01/02/2026', '2026-01-05', '03/2026', '12,', 'R$', '1.2.3,4,5']) assert.equal(parseNumber(s), null, s);
});

test('charts: dates as dd/mm/yyyy, yyyy-mm-dd and mm/yyyy, impossible ones refused', () => {
  assert.deepEqual(parseDate('05/03/2026'), { year: 2026, month: 3, day: 5, key: '2026-03-05' });
  assert.equal(parseDate('2026-03-05').key, '2026-03-05');
  assert.equal(parseDate('2026-03-05T10:00:00Z').key, '2026-03-05');
  assert.equal(parseDate('5-3-2026').key, '2026-03-05');
  assert.deepEqual(parseDate('03/2026'), { year: 2026, month: 3, day: null, key: '2026-03' });
  assert.equal(parseDate('2026-11').key, '2026-11');
  for (const s of ['31/02/2026', '13/2026', '2026-13-01', '12,50', 'March', '']) assert.equal(parseDate(s), null, s);
});

test('charts: offered only with a number and a date or category; summed by month, by category, the rest in "other"', () => {
  const head = ['Data', 'Descrição', 'Tipo', 'ID', 'Valor'];
  const rows = [head,
    ['05/01/2026', 'Plano de celular', 'Economia', '1', 'R$ 40,00'],
    ['20/01/2026', 'Trabalho extra', 'Ganho', '2', 'R$ 1.200,00'],
    ['03/04/2026', 'Seguro do carro', 'Economia', '3', 'R$ 85,50'],
    ['10/04/2026', 'Taxa bancária', 'Gasto', '4', '-R$ 12,30'],
    ['', '', '', '', ''],
    ['sem data', 'Ajuste', 'Gasto', '5', 'R$ 5,00'],
  ];
  const offer = chartOffer(rows);
  assert.deepEqual(offer.values.map(v => v.name), ['Valor'], 'an ID column is not a value');
  assert.deepEqual(offer.groups.map(g => g.name), ['Data', 'Tipo', 'Descrição'], 'dates first, then the category that repeats');
  const byMonth = chartData(rows, { value: offer.values[0], group: offer.groups[0] });
  assert.equal(byMonth.unit, 'month');
  assert.deepEqual(byMonth.points.map(p => [p.key, Math.round(p.value * 100) / 100]), [['2026-01', 1240], ['2026-02', 0], ['2026-03', 0], ['2026-04', 73.2]]);
  assert.deepEqual({ ...byMonth.totals, value: Math.round(byMonth.totals.value * 100) / 100 },
    { value: 1313.2, currency: 'BRL', percent: false, rows: 4, skipped: 1, from: '2026-01-05', to: '2026-04-10' });
  const byKind = chartData(rows, { value: offer.values[0], group: offer.groups[1] });
  assert.equal(byKind.kind, 'category');
  assert.deepEqual(byKind.points.map(p => p.key), ['Ganho', 'Economia', 'Gasto']);
  // A few days close together: by day.
  const days = chartData([['Dia', 'Valor'], ['01/03/2026', '10'], ['02/03/2026', '5'], ['02/03/2026', '1']], { value: { index: 1 }, group: { index: 0, type: 'date' } });
  assert.equal(days.unit, 'day');
  assert.deepEqual(days.points.map(p => [p.key, p.value]), [['2026-03-01', 10], ['2026-03-02', 6]]);
  // Percentages are averaged, not summed.
  assert.equal(chartData([['Mês', 'Taxa'], ['01/2026', '10%'], ['01/2026', '20%']], { value: { index: 1 }, group: { index: 0, type: 'date' } }).totals.value, 15);
  // More than 12 categories: 11 and the rest summed.
  const many = [['Item', 'Valor'], ...Array.from({ length: 15 }, (_, i) => [`Item ${i}`, String(i + 1)]), ['Item 0', '1']];
  const top = chartData(many, { value: { index: 1 }, group: { index: 0, type: 'category' } });
  assert.equal(top.points.length, 12);
  assert.deepEqual(top.points.at(-1), { key: null, value: 4 + 3 + 2 + 2, rows: 5, other: 4 });
  // Nothing to draw: no number, or nothing to group by.
  assert.equal(chartOffer([['Nome', 'Cidade'], ['Ana', 'Recife'], ['Sam', 'Natal']]), null);
  assert.equal(chartOffer([['Valor'], ['10'], ['20']]), null);
  assert.equal(chartOffer([['Data', 'Valor']]), null);
});

test('charts: the axis, the labels and the SVG drawn with the app\'s classes, nothing from the network', () => {
  assert.deepEqual(niceTicks(0, 1337), [0, 500, 1000, 1500]);
  assert.ok(niceTicks(-120, 300).includes(0));
  assert.equal(formatValue(1234.5, { currency: 'BRL' }).replace(/\s/g, ' '), 'R$ 1.234,50');
  assert.equal(formatValue(12.5, { percent: true }), '12,5%');
  assert.equal(pointLabel('2026-03', 'month'), 'mar 2026');
  assert.equal(pointLabel('2026-03-05', 'day'), '05/03');
  const data = { kind: 'time', unit: 'month', points: [{ key: '2026-01', value: 100 }, { key: '2026-02', value: -20 }], totals: { currency: 'BRL', percent: false } };
  const svg = chartSvg(data, { width: 360, label: p => pointLabel(p.key, 'month'), title: 'Valor <por mês>' });
  assert.match(svg, /^<svg class="chart" viewBox="0 0 360 260"/);
  assert.equal((svg.match(/class="chart-bar/g) ?? []).length, 2);
  assert.match(svg, /chart-bar negative/);
  assert.match(svg, /aria-label="Valor &lt;por mês&gt;"/);
  assert.doesNotMatch(svg, /https?:|<image|<script/);
  const bars = chartSvg({ ...data, kind: 'category', unit: null, points: [{ key: '<b>x</b>', value: 3 }] }, { width: 360 });
  assert.match(bars, /&lt;b&gt;x&lt;\/b&gt;/, 'a category\'s name is escaped');
  // The viewer's switch: offered only with a chart, the totals line first.
  const ui = { t: (s, v = {}) => s.replace(/\{(\w+)\}/g, (m, k) => v[k] ?? m), esc: s => String(s), locale: 'pt-BR', table: () => '<table/>', sheets: () => '' };
  assert.equal(tableViewHtml({ rows: [['Nome'], ['Ana']] }, { mode: 'chart' }, ui), '<table/>');
  const html = tableViewHtml({ rows: [['Data', 'Valor'], ['01/2026', 'R$ 10,00'], ['02/2026', 'R$ 5,00']] }, { mode: 'chart', width: 600 }, ui);
  assert.ok(html.indexOf('chart-totals') < html.indexOf('<svg'));
  assert.match(html, /Total of Valor: R\$\s15,00/);
  assert.match(html, /data-viewer-mode="table"/);
  assert.match(tableViewHtml({ rows: [['Data', 'Valor'], ['01/2026', '1']] }, { mode: 'table' }, ui), /<table\/>$/);
});

// ---------- A document in the viewer (ui/docs.js): its tables and its images, nothing loaded from the web ----------

test('documents: a Markdown table with its alignment, and where its images are', () => {
  assert.deepEqual(mdTable(['| Mês | Valor |', '|:---|---:|', '| jan | R$ 10,00 |', '| fev \\| mar |']), {
    head: ['Mês', 'Valor'], align: ['left', 'right'], rows: [['jan', 'R$ 10,00'], ['fev | mar', '']],
  });
  assert.equal(mdTable(['| a | b |', '| c | d |']), null, 'no separator line: shown as written');
  assert.deepEqual(docImage('img/chart.png', { path: 'C:\\work\\demo\\study\\notes.md' }), { ref: { path: 'C:\\work\\demo\\study\\img\\chart.png' } });
  assert.deepEqual(docImage('../shared/a%20b.png', { path: '/home/demo/study/notes.md' }), { ref: { path: '/home/demo/shared/a b.png' } });
  assert.deepEqual(docImage('img/chart.png', { run: 'r1', file: 'docs/study/notes.md' }), { ref: { run: 'r1', file: 'docs/study/img/chart.png' } });
  assert.deepEqual(docImage('/assets/logo.png', { run: 'r1', file: 'docs/notes.md' }), { ref: { run: 'r1', file: 'assets/logo.png' } });
  assert.equal(docImage('../../../x.png', { run: 'r1', file: 'docs/notes.md' }), null, 'never above the copy');
  for (const src of ['https://example.com/a.png', 'http://example.com/a.png', ' HTTPS://example.com/a.png']) assert.ok(docImage(src, { path: 'C:\\a\\b.md' }).remote, src);
  assert.deepEqual(docImage('//cdn.example.com/a.png', { path: 'C:\\a\\b.md' }), { remote: 'https://cdn.example.com/a.png' });
  assert.deepEqual(docImage('C:/work/img/a.png', { run: 'r1', file: 'docs/notes.md' }), { ref: { path: 'C:/work/img/a.png' } }, 'a drive path stays local');
});

test('documents: an image address with a scheme other than http(s) never becomes a link', () => {
  const docs = [{ path: 'C:\\a\\b.md' }, { run: 'r1', file: 'docs/b.md' }];
  const bad = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', '   javascript:alert(1)', '<javascript:alert(1)>', '< JavaScript:alert(1)>',
    'data:text/html,<script>alert(1)</script>', 'data:image/png;base64,AAAA', 'vbscript:msgbox(1)', 'file:///C:/a.png', 'https:evil'];
  for (const doc of docs) for (const src of bad) assert.equal(docImage(src, doc), null, src);
});

// ---------- Dictation (ui/voice.js), with a made-up recognizer and field ----------

const said = (text, isFinal) => Object.assign([{ transcript: text }], { isFinal });
class FakeRecognition {
  static last = null;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {}
  stop() {
    this.onend();
  }
  abort() {
    this.onerror({ error: 'aborted' });
    this.onend();
  }
}
function fakeField(value, start = value.length, end = start) {
  const field = {
    value, selectionStart: start, selectionEnd: end, inputs: 0,
    setSelectionRange(a, b) { Object.assign(this, { selectionStart: a, selectionEnd: b }); },
    dispatchEvent() { this.inputs++; },
  };
  field.ownerDocument = { activeElement: field };
  return field;
}

test('dictation: the recognizer only in a secure context', () => {
  class R {}
  assert.equal(recognizer({ isSecureContext: true, webkitSpeechRecognition: R }), R);
  assert.equal(recognizer({ isSecureContext: true, SpeechRecognition: R }), R);
  assert.equal(recognizer({ isSecureContext: false, SpeechRecognition: R }), null);
  assert.equal(recognizer({ isSecureContext: true }), null); // Firefox
});

test('dictation: the words go where the caret is, spaced from the text around', () => {
  assert.deepEqual(compose({ value: '', start: 0, end: 0 }, ' hello  world '), { value: 'hello world', caret: 11 });
  assert.deepEqual(compose({ value: 'Hi there', start: 2, end: 2 }, 'you'), { value: 'Hi you there', caret: 6 });
  assert.deepEqual(compose({ value: 'Hi ', start: 3, end: 3 }, 'you'), { value: 'Hi you', caret: 6 });
  assert.deepEqual(compose({ value: 'Hi.', start: 2, end: 2 }, 'you'), { value: 'Hi you.', caret: 6 });
  assert.deepEqual(compose({ value: 'Hi', start: 2, end: 2 }, ', you'), { value: 'Hi, you', caret: 7 });
  assert.deepEqual(compose({ value: 'Hi old friend', start: 3, end: 6 }, 'new'), { value: 'Hi new friend', caret: 6 }); // the selection replaced
  assert.deepEqual(compose({ value: 'Hi old', start: 3, end: 6 }, '  '), { value: 'Hi old', caret: 6 }); // nothing heard: unchanged
  assert.deepEqual(transcript([said('one', true), said(' two', true), said('thr', false)]), { final: 'one two', interim: 'thr' });
  assert.deepEqual(transcript([said('one', true), said('two', false)], 1), { final: '', interim: 'two' });
});

test('dictation: its states', () => {
  assert.equal(nextState('idle', 'toggle'), 'starting');
  assert.equal(nextState('starting', 'start'), 'listening');
  assert.equal(nextState('listening', 'toggle'), 'stopping');
  assert.equal(nextState('starting', 'toggle'), 'stopping');
  assert.equal(nextState('stopping', 'start'), 'stopping');
  assert.equal(nextState('stopping', 'end'), 'idle');
  assert.equal(nextState('listening', 'end'), 'idle'); // the browser stopped by itself
});

test('dictation: words shown as heard, the final ones kept, the typed text untouched', () => {
  const field = fakeField('Note: buy', 5); // the caret after "Note:"
  const states = [];
  const d = new Dictation({ Recognition: FakeRecognition, field, lang: 'pt-BR', onState: s => states.push(s) });
  d.start();
  const rec = FakeRecognition.last;
  assert.equal(rec.lang, 'pt-BR');
  assert.equal(rec.interimResults, true);
  rec.onstart();
  assert.ok(d.listening);
  rec.onresult({ results: [said('milk', false)] });
  assert.equal(field.value, 'Note: milk buy');
  rec.onresult({ results: [said('milk and', true), said('bre', false)] });
  assert.equal(field.value, 'Note: milk and bre buy');
  d.stop(); // the words not yet final go
  assert.equal(field.value, 'Note: milk and buy');
  assert.equal(field.selectionStart, 'Note: milk and'.length);
  assert.deepEqual(states, ['starting', 'listening', 'stopping', 'idle']);
  assert.ok(field.inputs > 0);
});

test('dictation: after a send, nothing comes back; aborted, nothing more is written', () => {
  const field = fakeField('');
  const d = new Dictation({ Recognition: FakeRecognition, field, lang: 'en-US' });
  d.start();
  const rec = FakeRecognition.last;
  rec.onstart();
  rec.onresult({ results: [said('first message', true)] });
  assert.equal(field.value, 'first message');
  Object.assign(field, { value: '', selectionStart: 0, selectionEnd: 0 }); // sent by Enter
  rec.onresult({ results: [said('first message', true), said('second', true)] });
  assert.equal(field.value, ''); // the results before the send are left out
  rec.onresult({ results: [said('first message', true), said('second', true), said('next', false)] });
  assert.equal(field.value, 'next');
  d.abort();
  assert.equal(field.value, 'next');
  assert.equal(d.state, 'idle');
});

test('dictation: a silence stops it', async () => {
  const field = fakeField('');
  const d = new Dictation({ Recognition: FakeRecognition, field, lang: 'en-US', silenceMs: 20 });
  d.start();
  FakeRecognition.last.onstart();
  FakeRecognition.last.onresult({ results: [said('hello', true)] });
  await new Promise(resolve => setTimeout(resolve, 60));
  assert.equal(d.state, 'idle');
  assert.equal(field.value, 'hello');
});

test('approval levels: 1, 2 or 3, cleared with none, anything else refused', () => {
  assert.deepEqual([1, '2', ' 3 ', 'level 2', 'nível 3'].map(parseLevel), [1, 2, 3, 2, 3]);
  assert.deepEqual(['', 'none', '?', null, undefined].map(parseLevel), [null, null, null, null, null]);
  for (const bad of ['0', '4', 'high', '1.5']) assert.throws(() => parseLevel(bad), /Unknown level/);
});

// A project's copies made up with git: its origin, your clone (left behind), a library that copies the same repository
// and another clone that moves the origin forward.
const gitIn = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
const copies = path.join(temp, 'copies');
const origin = path.join(copies, 'origin.git');
const seed = path.join(copies, 'seed');
const behindClone = path.join(copies, 'clone');
const copiesWs = path.join(copies, 'workspaces');
const library = path.join(copiesWs, '.library', 'demo-lib');
mkdirSync(copies, { recursive: true });
gitIn(copies, 'init', '-q', '--bare', '-b', 'main', origin);
gitIn(copies, 'clone', '-q', origin, seed);
gitIn(seed, 'checkout', '-q', '-b', 'main');
write(path.join(seed, 'doc.md'), '# Doc');
gitIn(seed, 'add', '-A');
gitIn(seed, 'commit', '-qm', 'first');
gitIn(seed, 'push', '-q', 'origin', 'main');
gitIn(copies, 'clone', '-q', origin, behindClone);
gitIn(copies, 'clone', '-q', origin, library);
// The origin moves on: your clone doesn't have "merged.md" yet.
write(path.join(seed, 'merged.md'), '# Merged');
gitIn(seed, 'add', '-A');
gitIn(seed, 'commit', '-qm', 'merged');
gitIn(seed, 'push', '-q', 'origin', 'main');
const copiesConfig = {
  projects: { demo2: { name: 'Demo 2', repository: `${origin}${path.sep}`, local_clone: behindClone, main_branch: 'main' } },
  library: { 'demo-lib': { name: 'Demo library', repository: origin.toUpperCase(), main_branch: 'main' }, other: { repository: 'https://example.com/other.git' } },
};

test("a project's reference library is the one that copies its repository", () => {
  assert.ok(sameRepository('https://example.com/Demo.git', 'https://example.com/demo/') && !sameRepository('', ''));
  assert.deepEqual(projectLibraries(copiesConfig, 'demo2'), windows ? ['demo-lib'] : []);
});

test('a relative path opens from the newest copy of the project, and says which', () => {
  const config = { ...copiesConfig, library: { 'demo-lib': { name: 'Demo library', repository: origin } } };
  const roots = viewerRoots(config, { workspaces: copiesWs });
  const places = projectPlaces(config, 'demo2', roots, { workspaces: copiesWs });
  assert.deepEqual(places.map(p => p.kind), ['clone', 'library']);
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(path.join(behindClone, 'doc.md'), old, old);
  let found = newestCopy('doc.md', places, roots, []);
  assert.equal(found.from.kind, 'library');
  assert.equal(found.copies, 2);
  utimesSync(path.join(behindClone, 'doc.md'), new Date(), new Date());
  found = newestCopy('doc.md', places, roots, []);
  assert.equal(found.from.kind, 'clone');
  assert.equal(newestCopy('missing.md', places, roots, []), null);
});

test('a file in no copy: where it was looked for, and the copy behind its origin', async () => {
  assert.deepEqual(await behindOrigin(behindClone, 'main'), { branch: 'main', behind: -1 });
  gitIn(behindClone, 'fetch', '-q', 'origin');
  assert.deepEqual(await behindOrigin(behindClone), { branch: 'main', behind: 1 });
  const config = { projects: { demo2: copiesConfig.projects.demo2 } };
  await assert.rejects(viewFile('info', { path: 'merged.md', project: 'demo2' }, { config, readRun: () => null }),
    e => e.code === 404 && e.message.includes(behindClone) && e.message.includes('origin/main'), 'the refusal does not say where nor that the clone is behind');
});

test("your clone moves forward only by a fast forward, with nothing of yours in the way", async () => {
  gitIn(behindClone, 'fetch', '-q', 'origin', 'main');
  write(path.join(behindClone, 'doc.md'), '# Changed by you');
  assert.match(await fastForward(behindClone, 'FETCH_HEAD', 'main'), /\S/);
  assert.ok(!existsSync(path.join(behindClone, 'merged.md')));
  gitIn(behindClone, 'checkout', '-q', '--', 'doc.md');
  assert.match(await fastForward(behindClone, 'FETCH_HEAD', 'other'), /\S/);
  assert.equal(await fastForward(behindClone, 'FETCH_HEAD', 'main'), null);
  assert.ok(existsSync(path.join(behindClone, 'merged.md')));
  assert.deepEqual(await behindOrigin(behindClone, 'main'), { branch: 'main', behind: 0 });
});

function conflictingRun() {
  const dir = mkdtempSync(path.join(temp, 'git-recovery-'));
  const git = (...args) => gitIn(dir, ...args);
  const file = path.join(dir, 'doc.md');
  const commit = (name, contents) => {
    write(name, contents);
    git('add', '--', name);
    git('commit', '-qm', contents.trim());
  };
  git('init', '-q', '-b', 'main');
  commit(file, 'Base\n');
  git('branch', 'run');
  git('branch', 'side');
  commit(file, 'Main\n');
  commit(path.join(dir, 'extra.md'), 'Extra\n');
  // A commit a sequence can still have to pick after its conflict.
  git('checkout', '-q', 'side');
  commit(path.join(dir, 'side.md'), 'Side\n');
  git('checkout', '-q', 'run');
  commit(file, 'Run\n');
  return { dir, git };
}

for (const { operation, args, marker, sequence } of [
  { operation: 'merge', args: ['main'], marker: 'MERGE_HEAD' },
  { operation: 'cherry-pick', args: ['main~'], marker: 'CHERRY_PICK_HEAD' },
  { operation: 'revert', args: ['--no-edit', 'main~'], marker: 'REVERT_HEAD' },
  { operation: 'rebase', args: ['--merge', 'main'], marker: 'rebase-merge' },
  { operation: 'rebase', args: ['--apply', 'main'], marker: 'rebase-apply' },
  { operation: 'cherry-pick', args: ['main', 'main~'], marker: 'CHERRY_PICK_HEAD', sequence: true },
  { operation: 'revert', args: ['--no-edit', 'main', 'main~'], marker: 'REVERT_HEAD', sequence: true },
  { operation: 'cherry-pick', args: ['main', 'main~', 'side'], marker: 'CHERRY_PICK_HEAD', sequence: true },
  { operation: 'revert', args: ['--no-edit', 'main', 'main~', 'side'], marker: 'REVERT_HEAD', sequence: true },
]) {
  test(`resuming aborts git ${operation} ${args.join(' ')} and keeps the run's commits`, async () => {
    const { dir, git } = conflictingRun();
    if (operation === 'revert' && sequence) git('cherry-pick', 'main');
    const before = git('rev-parse', 'run');
    assert.throws(() => git(operation, ...args));
    const state = path.join(dir, '.git', marker);
    assert.ok(existsSync(state));
    const interrupted = git('rev-parse', 'run');
    assert.equal(sequence ? git('rev-parse', 'run~') : interrupted, before);
    const recovered = [];
    await checkoutBranch(dir, 'run', name => recovered.push(name));
    assert.deepEqual(recovered, [operation]);
    assert.equal(git('branch', '--show-current'), 'run');
    assert.equal(git('rev-parse', 'HEAD'), interrupted);
    assert.equal(git('status', '--porcelain'), '');
    assert.equal(existsSync(state), false);
    assert.equal(existsSync(path.join(dir, '.git', 'sequencer')), false);
  });
}

test('a failed Git abort leaves the branch and conflict in place and tells the owner how to resume', async () => {
  const { dir, git } = conflictingRun();
  const before = git('rev-parse', 'run');
  assert.throws(() => git('merge', 'main'));
  write(path.join(dir, '.git', 'index.lock'));
  await assert.rejects(checkoutBranch(dir, 'run', () => assert.fail('The abort failed')), error => {
    assert.ok(error.message.includes(dir));
    assert.match(error.message, /git status/);
    assert.match(error.message, /git merge --abort/);
    return true;
  });
  assert.equal(git('rev-parse', 'run'), before);
  assert.ok(existsSync(path.join(dir, '.git', 'MERGE_HEAD')));
});

test('the step feed shows a recovery action written after an interrupted log line', () => {
  const log = path.join(temp, 'git-recovery.jsonl');
  write(log, '{"type":\n{"type":"chiefmate_action","text":"The unfinished Git merge was aborted before resuming: the commits are kept."}\n');
  assert.deepEqual(readFeed(log, temp).items, [{ type: 'action', text: 'The unfinished Git merge was aborted before resuming: the commits are kept.' }]);
});

test("a resumed step's work: its commits since it started, with their files, and the files it left uncommitted", async () => {
  const dir = mkdtempSync(path.join(temp, 'resume-work-'));
  const [remote, seedDir, copy] = ['origin.git', 'seed', 'copy'].map(n => path.join(dir, n));
  gitIn(dir, 'init', '-q', '--bare', '-b', 'main', remote);
  gitIn(dir, 'clone', '-q', remote, seedDir);
  const commit = (at, files, subject) => {
    for (const [name, text] of Object.entries(files)) write(path.join(at, name), text);
    gitIn(at, 'add', '-A');
    gitIn(at, 'commit', '-qm', subject);
    return gitIn(at, 'rev-parse', 'HEAD');
  };
  const oldMain = commit(seedDir, { 'app.md': 'App\n' }, 'Start');
  gitIn(seedDir, 'push', '-q', 'origin', 'main');
  gitIn(dir, 'clone', '-q', remote, copy);
  gitIn(copy, 'checkout', '-q', '-b', 'run');
  const head = gitIn(copy, 'rev-parse', 'HEAD');
  commit(copy, { 'a.md': 'A\n' }, 'Add a');
  const auto = commit(copy, { 'b.md': 'B\n', 'sub/c.md': 'C\n' }, 'Chiefmate: work in progress (x)');
  write(path.join(copy, 'a.md'), 'A changed\n');
  write(path.join(copy, 'd.md'), 'D\n');
  write(path.join(copy, 'my notes.md'), 'N\n');
  const work = { commits: await commitsSince(copy, head, 'main'), pending: await pendingChanges(copy) };
  assert.deepEqual(work.commits.map(c => [c.subject, c.files]), [['Add a', ['a.md']], ['Chiefmate: work in progress (x)', ['b.md', 'sub/c.md']]]);
  assert.ok(auto.startsWith(work.commits[1].sha));
  assert.deepEqual([...work.pending].sort(), ['a.md', 'd.md', 'my notes.md']);
  const lines = workLines(work, { auto: [auto] });
  assert.match(lines[0], /^Commits of this step so far, oldest first:$/);
  assert.ok(!lines[1].includes("Chiefmate's own commit") && lines[2].includes("(Chiefmate's own commit of what you had left uncommitted): b.md, sub/c.md"), lines.join('\n'));
  assert.match(lines.at(-1), /^Changed and not committed yet \(git status\): .*my notes\.md/);
  assert.deepEqual(workLines({ commits: [], pending: [], run: true }), ["No commits on this run's branch (the steps before yours included) yet.", 'Nothing is left uncommitted in the working copy.']);
  // A branch with no commits of its own moved to its base as it is now: the base's new commits are not the step's.
  commit(seedDir, { 'pr.md': 'PR\n' }, 'Merged meanwhile');
  gitIn(seedDir, 'push', '-q', 'origin', 'main');
  gitIn(copy, 'fetch', '-q', 'origin');
  gitIn(copy, 'checkout', '-q', '-f', '-B', 'fresh', 'origin/main');
  assert.deepEqual(await commitsSince(copy, oldMain, 'main'), []);
  assert.equal((await commitsSince(copy, oldMain)).length, 1);
});

test("a step's earlier attempt read from its log: files, commands and their results, the checks' last runs, its last words", () => {
  const dir = path.join(temp, 'resume-log-work');
  const use = (id, name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (id, error = false) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, is_error: error, content: 'x' }] } });
  const events = [
    { type: 'system', subtype: 'init', session_id: 's1' },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Reading the code.' }, { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: path.join(dir, 'src', 'a.mjs') } }] } },
    use('e1', 'Edit', { file_path: path.join(dir, 'src', 'a.mjs') }),
    use('b1', 'Bash', { command: 'npm test' }), result('b1', true),
    use('b2', 'Bash', { command: 'npm run check' }), result('b2'),
    { ...use('x1', 'Write', { file_path: path.join(dir, 'helper.md') }), parent_tool_use_id: 'task-1' },
    use('w1', 'Write', { file_path: path.join(dir, 'docs', 'new.md') }),
    use('p1', 'mcp__playwright__browser_navigate', { url: 'https://example.com/page' }),
    use('b3', 'Bash', { command: 'node C:/chiefmate/src/cli.mjs say "running the test again"' }), result('b3'),
    use('b4', 'Bash', { command: 'npm run smoke' }),
    { type: 'assistant', message: { content: [{ type: 'text', text: 'Fixing the failing test now.' }] } },
  ];
  const log = path.join(temp, 'resume-attempt.jsonl');
  write(log, `not json\n${events.map(e => JSON.stringify(e)).join('\n')}\n`);
  const seen = readAttempt(log, { dir, checks: ['npm test', 'npm run check', 'npm run smoke', 'npm run lint'] });
  assert.deepEqual(seen.files, ['src/a.mjs', 'docs/new.md']);
  assert.deepEqual(seen.checks.map(c => [c.command, c.ran, c.ok, c.changedAfter]), [
    ['npm test', true, false, true], ['npm run check', true, true, true], ['npm run smoke', true, null, false], ['npm run lint', false, null, false],
  ]);
  assert.deepEqual([seen.visits, seen.tools, seen.looks, seen.said], [['https://example.com/page'], { mcp__playwright__browser_navigate: 1 }, 1, ['Reading the code.', 'Fixing the failing test now.']]);
  const checks = checkLines(seen.checks).join('\n');
  assert.match(checks, /`npm test`: failed at its last run, and files were written after it\./);
  assert.match(checks, /`npm run smoke`: cut off before it finished\./);
  assert.match(checks, /`npm run lint`: not run\./);
  const recap = recapLines(seen).join('\n');
  assert.match(recap, /Files it wrote or edited: src\/a\.mjs, docs\/new\.md\./);
  assert.match(recap, /`npm test` \(failed\)/);
  assert.match(recap, /`npm run smoke` \(no result: cut off\)/);
  assert.ok(!recap.includes('running the test again'), 'its speech bubble came as a command');
  assert.match(recap, /> Fixing the failing test now\./);
  // With no checks in the project, the commands that look like tests.
  assert.deepEqual(readAttempt(log, { dir }).checks.map(c => c.command), ['npm test', 'npm run check', 'npm run smoke']);
  assert.deepEqual(readAttempt(path.join(temp, 'no-such-log.jsonl')).files, []);
});

test("a step's conversation for its resumption: the owner's answers as decisions taken, the calls still open, the direct talk", () => {
  const at = '2026-11-28T10:00:00.000Z';
  const run = {
    requests: [
      { id: 'q1', step: 1, at, what: 'Can I send the order now?', options: ['Yes', 'No'], status: 'done', done: at, by: 'owner', answer: 'Yes', note: 'Go ahead today' },
      { id: 'q2', step: 1, at, what: 'Sign in to the store', status: 'done', done: at, by: 'owner', read: at },
      { id: 'q3', step: 1, at, what: 'Confirm the price', status: 'done', done: at, by: 'manager', ownerSaid: 'You can order now' },
      { id: 'q4', step: 1, at, what: 'Which color?', status: 'open', deferred: at },
      { id: 'q5', step: 2, at, what: 'A call of another step', status: 'done', done: at, answer: 'No' },
    ],
    talk: [
      { id: 't1', step: 1, at, who: 'owner', text: 'Use the blue logo', status: 'delivered' },
      { id: 't2', step: 1, at, who: 'manager', text: 'Keep the report short', status: 'undelivered' },
      { id: 't3', step: 1, at, who: 'agent', kind: 'request', request: 'q1', text: 'Can I send the order now?' },
      { id: 't4', step: 1, at, who: 'owner', request: 'q3', via: 'resume', status: 'delivered', text: 'About your request "Confirm the price": ...' },
      { id: 't5', step: 1, at, who: 'agent', kind: 'answer', text: 'Done, the blue logo is in.' },
    ],
  };
  // Not read by its waiting command, nor delivered as a message: the answer the step never heard.
  assert.deepEqual(unheardAnswers(run, 1).map(r => r.id), ['q1']);
  assert.deepEqual(unheardAnswers(run, 1, ['q1']), []);
  const lines = conversationLines(run, 1, { cli: 'node cli.mjs', skip: ['t1'] }).join('\n');
  assert.match(lines, /Decisions the owner already took on your calls \(needs-you\): they stand, so follow them and don't ask again\./);
  assert.match(lines, /"Can I send the order now\?" \[Yes \| No\]\. the owner answered \([^)]+\): "Yes" — "Go ahead today"\./);
  assert.match(lines, /"Sign in to the store"\. the owner answered \([^)]+\): they say they did what you asked\./);
  assert.match(lines, /"You can order now" \(said in their conversation with the manager, who passed it on\)/);
  assert.match(lines, /Calls still open, not answered yet: .*`node cli\.mjs needs-you --id <id>`/);
  assert.match(lines, /id q4\) "Which color\?" \(the owner said "not now"\)/);
  assert.match(lines, /the manager \(guidance, to follow as the owner's\) \([^)]+\): "Keep the report short" \(it never reached you\)/);
  assert.match(lines, /you answered \([^)]+\): "Done, the blue logo is in\."/);
  for (const text of ['Use the blue logo', 'About your request', 'A call of another step']) assert.ok(!lines.includes(text), `"${text}" came where it should not`);
  markTold(unheardAnswers(run, 1));
  assert.ok(run.requests[0].read);
  assert.equal(run.requests[1].read, at, 'an answer already read was marked again');
  assert.deepEqual(unheardAnswers(run, 1), []);
  // The messages that never reached the step: sent while it was stopped, or left undelivered when it stopped.
  run.talk.push({ id: 't6', step: 1, at, who: 'owner', text: 'Sent while it waited', status: 'pending' }, { id: 't7', step: 2, at, who: 'owner', text: 'Another step', status: 'pending' });
  assert.deepEqual(untoldTalk(run, 1).map(m => m.id), ['t2', 't6']);
});

test("a paused step's conversation goes with it to another Claude account, or says it is not there", () => {
  const home = mkdtempSync(path.join(temp, 'resume-home-'));
  const [a, b] = ['a', 'b'].map(id => ({ id, configDir: path.join(home, id) }));
  const place = path.join(a.configDir, 'projects', 'C--work-demo');
  write(path.join(place, 'sess-1.jsonl'), '{"type":"user"}\n');
  write(path.join(place, 'sess-1', 'tool-results', 'out.txt'), 'output');
  assert.equal(conversationFile(a.configDir, 'sess-1'), path.join(place, 'sess-1.jsonl'));
  assert.equal(carryConversation('sess-1', a, b, home), 'carried');
  assert.equal(readFileSync(path.join(b.configDir, 'projects', 'C--work-demo', 'sess-1.jsonl'), 'utf8'), '{"type":"user"}\n');
  assert.ok(existsSync(path.join(b.configDir, 'projects', 'C--work-demo', 'sess-1', 'tool-results', 'out.txt')), 'the outputs beside the conversation stayed behind');
  assert.equal(carryConversation('sess-2', a, b, home), 'missing');
  write(path.join(b.configDir, 'projects', 'other', 'sess-3.jsonl'), '{}');
  assert.equal(carryConversation('sess-3', a, b, home), 'there');
  assert.equal(carryConversation('sess-1', a, { id: 'a2', configDir: a.configDir }, home), 'same');
  // A session from before accounts: on Claude Code's own configuration (~/.claude of the user folder given).
  write(path.join(home, '.claude', 'projects', 'p', 'old.jsonl'), '{}');
  assert.equal(carryConversation('old', { id: 'main', configDir: null }, b, home), 'carried');
  assert.ok(conversationFile(b.configDir, 'old'));
  assert.equal(conversationFile(b.configDir, '../old'), null);
});

test("a conversation follows its account's folder: from where it last ran, else the newest copy Chiefmate knows, and nothing else moves", async () => {
  const { knownHomes } = await import('../src/accounts.mjs');
  const home = mkdtempSync(path.join(temp, 'follow-home-'));
  const [own, before, other] = ['claude-team', '.claude', 'claude-max'].map(name => path.join(home, name));
  const save = (dir, session, text, at) => {
    const file = path.join(dir, 'projects', 'C--work', `${session}.jsonl`);
    write(file, text);
    utimesSync(file, at / 1000, at / 1000);
    return file;
  };
  const read = (dir, session) => readFileSync(path.join(dir, 'projects', 'C--work', `${session}.jsonl`), 'utf8');
  // the account moved from Claude Code's own folder to its own: the conversation, its outputs and nothing else come along
  save(before, 's1', 'old folder\n', Date.now() - 60_000);
  write(path.join(before, 'projects', 'C--work', 's1', 'subagents', 'a.jsonl'), 'sub');
  write(path.join(before, 'projects', 'C--work', 'unrelated.jsonl'), 'not this one');
  write(path.join(before, 'settings.json'), '{}');
  assert.deepEqual(bringConversation('s1', own, { from: before }), { status: 'carried', from: before });
  assert.equal(read(own, 's1'), 'old folder\n');
  assert.ok(existsSync(path.join(own, 'projects', 'C--work', 's1', 'subagents', 'a.jsonl')));
  assert.ok(!existsSync(path.join(own, 'projects', 'C--work', 'unrelated.jsonl')) && !existsSync(path.join(own, 'settings.json')), 'more than that conversation was copied');
  // the newer copy wins: the target's newer copy stays; an older one is replaced where it is
  save(own, 's1', 'went on here\n', Date.now());
  assert.equal(bringConversation('s1', own, { from: before }).status, 'there');
  assert.equal(read(own, 's1'), 'went on here\n');
  save(before, 's1', 'went on there\n', Date.now() + 60_000);
  assert.equal(bringConversation('s1', own, { from: before }).status, 'carried');
  assert.equal(read(own, 's1'), 'went on there\n');
  // with no copy where it last ran nor in the target: the newest among the other folders
  save(before, 's2', 'older\n', Date.now() - 120_000);
  save(other, 's2', 'newer\n', Date.now() - 1_000);
  assert.deepEqual(bringConversation('s2', own, { others: [before, other, own] }), { status: 'carried', from: other });
  assert.equal(read(own, 's2'), 'newer\n');
  assert.equal(newestConversation('s2', [before, other]).home, other);
  assert.deepEqual(bringConversation('nowhere', own, { from: before, others: [other] }), { status: 'missing', from: null });
  // the folders Chiefmate knows: Claude Code's own and each account's, once each; followConversation brings it to the account's
  const config = { accounts: [{ id: 'team', config_dir: own, legacy: true }, { id: 'max', config_dir: other }, { id: 'again', config_dir: other.toUpperCase() }] };
  assert.deepEqual(knownHomes(config, home).map(h => path.basename(h)), windows ? ['.claude', 'claude-team', 'claude-max'] : ['.claude', 'claude-team', 'claude-max', 'CLAUDE-MAX']);
  save(before, 's3', 'before the move\n', Date.now());
  const followed = followConversation('s3', { id: 'team', configDir: own }, { config, home });
  assert.deepEqual([followed.status, followed.from, followed.home], ['carried', before, own]);
});

test('the first message of a new session for a step that ran before, and the turn of one resumed in its session', () => {
  const seen = readAttempt(null);
  const section = resumeSection({
    started: '2026-11-28T10:00:00.000Z', stopped: { why: 'limit', at: '2026-11-28T11:00:00.000Z' }, lost: 'carry', seen,
    work: { commits: [{ sha: 'abc1234', subject: 'Chiefmate: work in progress (x)', files: ['a.md'] }], pending: ['b.md'] }, conversation: ['Decisions the owner already took...'], auto: ['abc1234def'],
  }).join('\n');
  assert.match(section, /^## Resuming this step$/m);
  assert.match(section, /stopped before it finished: the Claude account's usage limit ran out in the middle of it/);
  assert.match(section, /You are in a new session \(its conversation could not be brought to the Claude account the step now runs on\)/);
  assert.match(section, /Don't redo what is done/);
  assert.match(section, /- abc1234 Chiefmate: work in progress \(x\) \(Chiefmate's own commit of what you had left uncommitted\): a\.md/);
  assert.match(section, /Changed and not committed yet \(git status\): b\.md\./);
  assert.match(section, /Chiefmate found no run of the checks in that attempt/);
  assert.match(section, /### Its conversation with the owner and the manager\nDecisions the owner/);
  const redone = resumeSection({ stopped: { why: 'done' }, lost: 'retry', work: {}, seen }).join('\n');
  assert.match(redone, /This step already ran before and finished\. You are in a new session \(the step is being redone\)/);
  assert.match(redone, /Keep what still holds/);
  assert.match(redone, /Its log holds nothing of that attempt/);
  assert.ok(!redone.includes('### Its conversation'));
  assert.match(resumeSection({ work: {}, seen }).join('\n'), /stopped before it finished: it was cut off/);
  const turn = updatedTurn([], { owner: 'The owner' }, 'limit', '', '', ['Your work in the working copy now:', '- abc1234 Add a: a.md']);
  assert.match(turn, /The usage limit of the Claude account ran out in the middle of your work/);
  assert.match(turn, /Your work in the working copy now:\n- abc1234 Add a: a\.md\nWhen you finish/);
  assert.match(updatedTurn([], { owner: 'The owner' }, 'cut'), /with no pause at a safe point/);
  // Failed or canceled, then resumed: it goes on in its session, told why that attempt stopped.
  const failed = pauseAbout({}, { why: 'cut', stopped: { why: 'failed', at: '2026-11-28T11:00:00.000Z', error: 'Timed out after 60 minutes.' } });
  assert.match(failed, /^it failed \([^)]+\): Timed out after 60 minutes\.$/);
  const resumed = updatedTurn([], { owner: 'The owner' }, 'cut', '', failed);
  assert.match(resumed, /Your previous attempt at this step stopped before it finished: it failed \([^)]+\): Timed out after 60 minutes\. The run was resumed/);
  assert.ok(!resumed.includes('a power cut'), resumed);
  assert.equal(pauseAbout({}, { why: 'cut' }), '');
});

test('a run waiting for a usage limit goes back to the queue once the limit is raised above the usage or taken out', () => {
  const resets = new Date(Date.now() + 3_600_000).toISOString();
  const usage = { five_hour: { used: 0.11, resets }, seven_day: { used: 0.2, resets } };
  const run = { status: 'waiting', notBefore: resets, limitWait: { window: 'five_hour', ceiling: 0.05 } };
  const cleared = (window, week = 0.9) => limitWaitCleared(run, { pause_at_5h_window: window, pause_at_plan_week: week }, usage);
  assert.equal(cleared(0.05), false);
  assert.equal(cleared(0.11), false);
  assert.equal(cleared(0.7, 0.1), false);
  assert.equal(cleared(0.7), true);
  assert.equal(cleared(undefined), true);
  assert.equal(limitWaitCleared({ status: 'waiting', note: 'Your account reached its limit in the middle of a step' }, {}, usage), false);
});

test('no new step starts from the start share, below the pause; a step that goes on runs up to the pause; by account, off and in a boost', async () => {
  const at = Date.now();
  const resets = new Date(at + 3_600_000).toISOString();
  const config = {
    limits: { pause_at_5h_window: 0.85 },
    accounts: [
      { id: 'team', name: 'Team', config_dir: path.join(os.tmpdir(), 'cm-start-team'), start_at_5h_window: 0.6 },
      { id: 'max', name: 'Max', config_dir: path.join(os.tmpdir(), 'cm-start-max'), default: true },
    ],
  };
  const { listAccounts } = await import('../src/accounts.mjs');
  const [team, max] = listAccounts(config);
  // the default: the pause less 15 points; an account's own share; never above the pause; "off" is the pause itself
  assert.deepEqual([sessionNow(config, {}, at, max).start, sessionNow(config, {}, at, max).limit], [0.7, 0.85]);
  assert.equal(sessionNow(config, {}, at, team).start, 0.6);
  assert.equal(sessionNow({ ...config, limits: { pause_at_5h_window: 0.85, start_at_5h_window: 0.95 } }, {}, at, max).start, 0.85);
  assert.equal(configuredStart({ limits: { start_at_5h_window: 'off' } }), null);
  assert.equal(sessionNow({ ...config, limits: { pause_at_5h_window: 0.85, start_at_5h_window: 'off' } }, {}, at, max).start, 0.85);
  // a boost spends all until the renewal: new steps too
  assert.equal(sessionNow(config, { boost: { until: resets } }, at, max).start, SPEND_TO);
  // the limits a step is held by
  const limits = effectiveLimits(config, {}, at, max);
  assert.equal(limits.start_at_5h_window, 0.7);
  assert.deepEqual([stepLimits(limits, true).pause_at_5h_window, stepLimits(limits, false).pause_at_5h_window], [0.7, 0.85]);
  // which steps go on: paused, or cut off after they ran; not a redo, a review redone after it ended, nor a new one
  assert.deepEqual([{ paused: { why: 'limit' } }, { attempt: { ran: true } }, { attempt: { ran: true, retry: true } }, { attempt: { ran: true, stopped: { why: 'done' } } }, { status: 'pending' }, undefined].map(goesOn), [true, true, false, false, false, false]);
  // a new step's wait at the start share is read against that share: at 75% it holds (no loop back to the queue), and it ends once the share is raised
  const usage = { five_hour: { used: 0.75, resets }, seven_day: { used: 0.2, resets } };
  const wait = { status: 'waiting', notBefore: resets, limitWait: { window: 'five_hour', ceiling: 0.7, account: 'max', fresh: true } };
  assert.equal(limitWaitCleared(wait, limits, usage, max), false);
  assert.equal(limitWaitCleared(wait, { ...limits, start_at_5h_window: 0.8 }, usage, max), true);
  // its note says the start share and the pause (item 386); a step held at the pause itself, or by the week, only its share
  assert.match(limitWaitNote('five_hour', 0.72, 0.7, 0.85), /72%: .*70%.*85%/);
  assert.doesNotMatch(limitWaitNote('five_hour', 0.86, 0.85, 0.85), /:/);
  assert.doesNotMatch(limitWaitNote('seven_day', 0.92, 0.7, 0.85), /:/);
  // the watch reads an account at its start share as held on purpose, not as a queue stuck
  const { accountHold } = await import('../src/watch.mjs');
  assert.equal(accountHold({ session: { parallel: 3, limit: 0.85, start: 0.7 }, usage }), 'five_hour');
  assert.equal(accountHold({ session: { parallel: 3, limit: 0.85, start: 0.7 }, usage: { five_hour: { used: 0.5, resets } } }), null);
});

test("a step's auto-compact window: 300k by default, the agent's over the project's over the installation's, off leaves Claude Code's own", () => {
  assert.equal(COMPACT_WINDOW, 300_000);
  assert.equal(compactWindow({ agent: {}, project: {}, config: {} }), 300_000);
  assert.equal(compactWindow({ agent: {}, project: {}, config: { compact_window: 400000 } }), 400_000);
  assert.equal(compactWindow({ agent: {}, project: { compact_window: '200k' }, config: { compact_window: 400000 } }), 200_000);
  assert.equal(compactWindow({ agent: { compact_window: 250000 }, project: { compact_window: '200k' }, config: {} }), 250_000);
  assert.equal(compactWindow({ agent: { compact_window: 'off' }, project: { compact_window: 200000 } }), null);
  // read as Claude Code reads it: 100k at least, 1M at most; a typo is not a setting
  assert.deepEqual(['50000', '1.5M', '1M', 'abc', '', false, null].map(compactTokens), [100_000, 1_000_000, 1_000_000, undefined, undefined, null, null]);
  assert.equal(compactWindow({ agent: { compact_window: 'abc' }, project: { compact_window: 150000 } }), 150_000);
  // the variable reaches the step's Claude Code; none for "off"; one the owner's shell has is never inherited
  assert.deepEqual([compactEnv(300_000), compactEnv(null)], [{ CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300000' }, {}]);
  const before = process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
  process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '900000';
  try {
    assert.equal(environment().CLAUDE_CODE_AUTO_COMPACT_WINDOW, undefined);
    assert.equal(environment(compactEnv(300_000)).CLAUDE_CODE_AUTO_COMPACT_WINDOW, '300000');
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
    else process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = before;
  }
});

test("the closing warning's band: 80k under the auto-compact window by default, the agent's over the project's over the installation's, off for none", () => {
  assert.equal(compactWarn({ agent: {}, project: {}, config: {} }), 220_000);
  assert.equal(compactWarn({ config: { compact_window: '200k' } }), 120_000);
  assert.equal(compactWarn({ config: { compact_window: 100000 } }), 50_000, 'never under half the window');
  assert.equal(compactWarn({ project: { compact_warn: '250k' }, config: { compact_warn: 200000 } }), 250_000);
  assert.equal(compactWarn({ agent: { compact_warn: 'off' }, project: { compact_warn: '250k' } }), null);
  assert.equal(compactWarn({ config: { compact_warn: '300k' } }), null, 'at the window, the forced compaction comes first');
  // with the window "off" (Claude Code's own), only a band set on purpose
  assert.equal(compactWarn({ config: { compact_window: 'off' } }), null);
  assert.equal(compactWarn({ config: { compact_window: 'off', compact_warn: '500k' } }), 500_000);
  // Claude Code steps only: a Codex or Grok step has no process kept between turns
  assert.equal(closingState({ tool: 'codex', config: {} }), null);
  assert.equal(closingState({ tool: 'grok', config: {} }), null);
  assert.deepEqual(closingState({ tool: 'claude', config: {} }), { warn: 220_000, window: 300_000, phase: 'armed', asked: false, said: '', nearly: false, compacted: false });
  assert.equal(closingState({ tool: 'claude', config: { compact_warn: 'off' } }), null);
});

test('the closing warning goes once at a safe point, then "/compact" with the agent\'s summary, then the agent goes on', () => {
  let asked = 0;
  const logged = [];
  const log = text => logged.push(text);
  const l = { closing: closingState({ config: {} }), context: { window: 1_000_000 }, process: { deliver: () => ++asked > 0 } };
  // a turn's context, then the result of the action it asked for
  const reading = used => {
    l.context.used = used;
    closingWatch(l, { type: 'context', used }, log);
    closingWatch(l, { type: 'done', id: 'a1' }, log);
  };
  reading(150_000);
  assert.equal(asked, 0, 'under the band');
  l.context.used = 230_000;
  closingWatch(l, { type: 'context', used: 230_000 }, log);
  assert.equal(l.closing.phase, 'due');
  assert.equal(asked, 0, 'not while the model answers: it may be about to ask for an action, which the end of the turn would drop');
  closingWatch(l, { type: 'done', id: 'a1' }, log);
  assert.equal(asked, 1, "the agent's turn is ended right after an action's result");
  assert.match(logged[0], /230,000|230\.000/);
  reading(235_000);
  assert.equal(asked, 1, 'asked once');
  // the agent ended its turn itself (its report) before the safe point: no warning on top of it, asked again later
  assert.equal(closingTurn(l, { stopped: false }), null);
  reading(240_000);
  assert.equal(asked, 2);
  // the owner's message waits first: no warning with it
  assert.equal(closingTurn(l, { stopped: true }, { pending: true }), null);
  reading(245_000);
  assert.equal(asked, 3);
  const warning = closingTurn(l, { stopped: true }, { log });
  assert.match(warning, /context is at 245,000 tokens, and Claude Code compacts it on its own at 300,000 tokens/);
  assert.match(warning, /commit what you changed on the branch, if anything/);
  assert.match(warning, /End your turn right after those lines: no more actions, and not the step's report yet/);
  assert.equal(l.closing.phase, 'told');
  closingWatch(l, { type: 'say', text: 'Done: the parser.' }, log);
  closingWatch(l, { type: 'say', text: 'Left: the tests of the parser.' }, log);
  const command = closingTurn(l, {}, { log });
  assert.equal(command, "/compact Keep what this step needs to finish its part. The agent's own summary of what is done and what is left: Done: the parser. Left: the tests of the parser.");
  assert.equal(l.closing.phase, 'compact');
  closingWatch(l, { type: 'compact', trigger: 'manual', before: 246_000 }, log);
  const goOn = closingTurn(l, {}, { log });
  assert.match(goOn, /^Chiefmate compacted this session's context, with your summary as its focus\. Go on with what is left of your part\./);
  assert.match(goOn, /write that report now/);
  assert.equal(l.closing.phase, 'done');
  assert.equal(closingTurn(l, { stopped: true }), null, 'nothing more after it');
  assert.equal(logged.length, 3);
  // one warning per step: still over the band without a compaction, nothing; back under it and over again, once more
  reading(260_000);
  assert.equal(asked, 3);
  reading(40_000);
  assert.equal(l.closing.phase, 'armed');
  reading(225_000);
  assert.equal(asked, 4);
});

test('the closing warning: never in a live conversation, and a compaction of Claude Code\'s own meanwhile spares the second one', () => {
  let asked = 0;
  const l = { closing: closingState({ config: {} }), context: {}, process: { deliver: () => ++asked > 0 }, talkTurn: true };
  closingWatch(l, { type: 'context', used: 230_000 });
  closingWatch(l, { type: 'done', id: 'a1' });
  assert.equal([l.closing.phase, asked].join(), 'due,0', 'not asked while the owner talks with the agent');
  assert.equal(closingTurn(l, { stopped: true }), null);
  l.talkTurn = false;
  closingWatch(l, { type: 'context', used: 231_000 });
  closingWatch(l, { type: 'done', id: 'a2' });
  assert.equal(asked, 1);
  // Claude Code compacted on its own before the warning went in: nothing left to warn about
  closingWatch(l, { type: 'compact', trigger: 'auto' });
  assert.equal(l.closing.phase, 'done');
  assert.equal(closingTurn(l, { stopped: true }), null);
  // told, then compacted on its own while the agent closed: no "/compact" on top, it goes on at once
  Object.assign(l.closing, { phase: 'told', compacted: false });
  closingWatch(l, { type: 'compact', trigger: 'auto' });
  assert.match(closingTurn(l, {}), /^Chiefmate compacted/);
  // the owner's messages waiting after the compaction: they are the next turn (they tell it to go on)
  Object.assign(l.closing, { phase: 'compact', compacted: true });
  assert.equal(closingTurn(l, {}, { pending: true }), null);
  assert.equal(l.closing.phase, 'done');
  // no summary: the plain command
  assert.equal(compactCommand(''), '/compact');
  // nearly done: a compaction would cost more than the few turns it saves, so none; the agent finishes in this context
  Object.assign(l.closing, { phase: 'told', compacted: false });
  closingWatch(l, { type: 'say', text: 'Committed.\n**Nearly done**: only the report is left.' });
  // it went on working in that turn anyway: its last words are not its lines, the mark still counts
  closingWatch(l, { type: 'say', text: 'REPORT: all good.' });
  const finish = closingTurn(l, {});
  assert.match(finish, /^No compaction, then: this session keeps its context\. Go on with what is left of your part\./);
  assert.equal(l.closing.phase, 'done');
  closingWatch(l, { type: 'context', used: 240_000 });
  assert.equal(l.closing.phase, 'done', 'no second warning while it finishes over the band');
  assert.equal(NEARLY_DONE.test('Done: the parser. Nearly done with the tests.'), false, 'only at the start of its lines');
  // a step with no band (or a Codex/Grok one) has no closing
  assert.equal(closingTurn({ closing: null }, { stopped: true }), null);
  closingWatch({ closing: null }, { type: 'context', used: 900_000 });
});

test("a step's next turn in its live process: the closing warning goes before the owner's messages are checked, and only on a turn Chiefmate ended", () => {
  const run = { id: 'closing-run', steps: [{ agent: 'generalist' }], talk: [] };
  const l = { closing: { ...closingState({ config: {} }), phase: 'due', asked: true }, context: { used: 228_000 }, actions: [] };
  assert.equal(liveTurn(run, 1, l, { stopped: false }, { config: {}, save: () => {} }), null, "the agent's own end of turn (its report) gets no warning");
  l.closing.asked = true;
  assert.match(liveTurn(run, 1, l, { stopped: true }, { config: {}, save: () => {} }), /^A note from Chiefmate \(not from the owner\): this session's context is at 228,000 tokens/);
  assert.match(liveTurn(run, 1, l, {}, { config: {}, save: () => {} }), /^\/compact/);
  assert.equal(liveTurn(run, 1, l, { error: true }, { config: {}, save: () => {} }), null, 'a turn that failed ends the process as before');
  assert.ok(l.actions.length >= 1, 'the logbook says it');
});

test("a step back from a pause past the prompt cache with a long context starts a new session told what it did, the run's commits included", () => {
  // the rule: an hour and 150k tokens by default; the project's over the installation's; off
  assert.deepEqual(coldRule({}, {}), { after: 3_600_000, above: 150_000 });
  assert.deepEqual(coldRule({ cold_resume: { above_tokens: 200000 } }, {}), { after: 3_600_000, above: 200_000 });
  assert.deepEqual(coldRule({ cold_resume: { above_tokens: 200000 } }, { cold_resume: { after_minutes: 30 } }), { after: 1_800_000, above: 150_000 });
  assert.equal(coldRule({ cold_resume: false }, {}), null);
  assert.equal(coldRule({}, { cold_resume: 'off' }), null);
  // the session's end, from the step's log: its last turn's context, a subagent's left out
  const file = path.join(temp, 'cold-step.jsonl');
  const usage = (read, written) => ({ input_tokens: 5, cache_read_input_tokens: read, cache_creation_input_tokens: written });
  const events = [
    { type: 'assistant', message: { usage: usage(90_000, 5_000) } },
    { type: 'assistant', message: { usage: usage(170_000, 2_000) } },
    { type: 'assistant', parent_tool_use_id: 'sub', message: { usage: usage(20_000, 0) } },
    { type: 'user', message: { content: [] } },
  ];
  writeFileSync(file, `${events.map(e => JSON.stringify(e)).join('\n')}\nnot json\n`);
  const twoHoursAgo = (Date.now() - 2 * 3_600_000) / 1000;
  utimesSync(file, twoHoursAgo, twoHoursAgo);
  const end = sessionEnd(file);
  assert.equal(end.context, 172_005);
  assert.deepEqual(sessionEnd(path.join(temp, 'no-such-step.jsonl')), { context: 0, at: null });
  const rule = coldRule({}, {});
  assert.equal(coldResume({ rule, context: end.context, since: end.at }), true);
  assert.equal(coldResume({ rule, context: end.context, since: Date.now() - 30 * 60_000 }), false, 'within the cache: the same session');
  assert.equal(coldResume({ rule, context: 80_000, since: end.at }), false, 'a short context: the same session');
  assert.equal(coldResume({ rule: null, context: end.context, since: end.at }), false, 'off');
  assert.equal(coldResume({ rule, context: end.context, since: null }), false, 'nothing known: the same session');
  // its first turn says why the session is new and lists the run's commits
  const work = { commits: [{ sha: 'abc1234', subject: 'First part', files: ['a.js'] }], pending: [], run: true };
  const section = resumeSection({ stopped: { why: 'limit' }, lost: 'cold', work, seen: readAttempt(file) }).join('\n');
  assert.match(section, /left for over an hour with a long context/);
  assert.match(section, /on this run's branch \(the steps before yours included\)/);
  assert.match(section, /abc1234 First part: a\.js/);
});

test("a fix the team lead sends back, and its next review round, go on in the member's earlier session while it is warm", () => {
  // which steps are corrections: a fix, and the lead's final review past round 1
  assert.equal(continuesWork({ agent: 'generalist', fix: 1 }), true);
  assert.equal(continuesWork({ agent: 'lead', role: 'review', final: true, round: 2 }), true);
  assert.equal(continuesWork({ agent: 'lead', role: 'review', final: true }), false, "the lead's first round reviews afresh");
  assert.equal(continuesWork({ agent: 'lead', role: 'review', round: 2 }), false, 'a review that is no longer the final one gets its whole prompt');
  assert.equal(continuesWork({ agent: 'generalist', task: 1 }), false, 'a planned task is no correction');
  // warm: ended within the cold rule's time and with a context at most its threshold; off: always
  const rule = coldRule({}, {});
  const at = Date.now();
  assert.equal(warmSession({ rule, context: 80_000, since: at - 10 * 60_000, at }), true);
  assert.equal(warmSession({ rule, context: 80_000, since: at - 2 * 3_600_000, at }), false, 'past the prompt cache: a new session');
  assert.equal(warmSession({ rule, context: 170_000, since: at - 10 * 60_000, at }), false, 'a long context: a new session');
  assert.equal(warmSession({ rule: null, context: 170_000, since: at - 2 * 3_600_000, at }), true, 'cold_resume off: it always goes on');
  assert.equal(warmSession({ rule, context: 0, since: null, at }), false, 'nothing known of its end: a new session');
  // the earlier step: the same member and role, done on Claude Code with a session and the same model, no retry since
  const ended = '2026-12-05T10:00:00.000Z';
  const done = (agent, extra = {}) => ({ agent, status: 'done', tool: 'claude', session: `s-${agent}`, model: 'opus', started: ended, ended, ...extra });
  const run = (steps, extra = {}) => ({ steps, ...extra });
  const fixRun = run([done('generalist'), done('lead', { role: 'review', final: true, session: 's-review' }), { agent: 'generalist', status: 'pending', fix: 1 }, { agent: 'lead', role: 'review', status: 'pending', round: 2 }]);
  assert.equal(continuedFrom(fixRun, 2, { model: 'opus' }), 0, "the fix goes on in the member's task");
  assert.equal(continuedFrom(fixRun, 3, { model: 'opus' }), 1, "the second review goes on in the lead's first review, never its plan");
  assert.equal(continuedFrom(fixRun, 2, { model: 'sonnet' }), -1, 'another model: the prompt cache is not shared, a new session');
  // the task ran on an alias, the fix names the model Claude Code reported for it: the same model
  const named = run([done('generalist', { modelId: 'claude-opus-5-5' }), done('lead', { role: 'review', final: true }), { agent: 'generalist', status: 'pending', fix: 1 }]);
  assert.equal(continuedFrom(named, 2, { model: 'claude-opus-5-5' }), 0, 'the alias and the id Claude Code ran it on are one model');
  assert.equal(continuedFrom(named, 2, { model: 'claude-sonnet-5-5' }), -1);
  const other = run([done('designer'), done('lead', { role: 'review' }), { agent: 'generalist', status: 'pending', fix: 1 }]);
  assert.equal(continuedFrom(other, 2, { model: 'opus' }), -1, "another member's session is never continued");
  const codex = run([done('generalist', { tool: 'codex' }), { agent: 'generalist', status: 'pending', fix: 1 }]);
  assert.equal(continuedFrom(codex, 1, { model: 'opus' }), -1, 'another tool: a new session');
  const failed = run([done('generalist', { status: 'failed' }), { agent: 'generalist', status: 'pending', fix: 1 }]);
  assert.equal(continuedFrom(failed, 1, { model: 'opus' }), -1, 'its last step failed: a new session');
  const skipped = run([done('generalist'), { agent: 'generalist', status: 'skipped' }, { agent: 'generalist', status: 'pending', fix: 1 }]);
  assert.equal(continuedFrom(skipped, 2, { model: 'opus' }), 0, 'a step of the member that never ran is passed over');
  const redone = run(fixRun.steps, { retries: [{ at: '2026-12-05T10:30:00.000Z', step: 2 }] });
  assert.equal(continuedFrom(redone, 2, { model: 'opus' }), -1, 'a step redone since (retry): a new session');
  assert.equal(continuedFrom(run(fixRun.steps, { retries: [{ at: '2026-12-05T09:00:00.000Z', step: 1 }] }), 2, { model: 'opus' }), 0, 'a retry before that session ended changes nothing');
  // the turn: what is asked, the commits and reports since, the rules it keeps; never the opening context again
  const lead = { name: 'Rui' };
  const asked = continuedLines({ run: { steps: [{ fix: 1 }] }, step: { agent: 'generalist', fix: 1, part: 'Fix the title.' }, lead });
  const turn = continuedSection({ from: 1, asked, commits: [{ sha: 'abc1234', subject: 'Add the page', files: ['page.md'] }], pending: ['draft.md'], reports: ['', '### lead, final review round 1 (done)', 'Wrong title.'], memory: true }).join('\n');
  for (const part of ['continues your session of step 1', 'fix round 1 of at most', 'Rui', 'Fix the title.', 'abc1234 Add the page: page.md', 'not committed yet (git status): draft.md', '### lead, final review round 1', 'Wrong title.', 'never push', '~~~agent-memory']) {
    assert.ok(turn.includes(part), `the continued fix's turn lacks ${part}`);
  }
  assert.doesNotMatch(turn, /## Your part|## Project memory/);
  assert.match(continuedSection({ from: 1, commits: null }).join('\n'), /could not tell the commits/);
  assert.doesNotMatch(continuedSection({ from: 1, commits: [] }).join('\n'), /agent-memory/, 'no memory block for a member that keeps none');
  const review = continuedSection({ from: 2, lead: true, commits: [], asked: continuedLines({ run: { steps: [{ fix: 1 }] }, step: { agent: 'lead', role: 'review', final: true, round: 2 }, lead }) }).join('\n');
  for (const part of ['Review round 2', 'You may send it back 1 more time', '~~~chiefmate-review', '~~~project-memory', "Don't change any file", 'No commits since then.']) {
    assert.ok(review.includes(part), `the continued review's turn lacks ${part}`);
  }
  const last = continuedLines({ run: { steps: [{ fix: MAX_ROUNDS }] }, step: { agent: 'lead', role: 'review', final: true, round: MAX_ROUNDS + 1 }, lead }).join('\n');
  assert.match(last, /You may not send it back again/);
});

test('a pass past the limits says who gave it and when, how far it goes, and the old flag counts as one pass from no one known', () => {
  const at = '2026-11-29T11:26:00.000Z';
  assert.equal(limitPass({}), null);
  assert.equal(passMark({ status: 'queued' }), null);
  assert.deepEqual(limitPass({ ignoreLimits: true }), { by: null, at: null, step: null });
  assert.deepEqual(passMark({ limitPass: { by: 'owner', at, step: null } }), { by: 'owner', at, step: null });
  // the record wins over the old flag
  assert.deepEqual(passMark({ ignoreLimits: true, limitPass: { by: 'manager', at, step: 2 } }), { by: 'manager', at, step: 2 });
  const waiting = passText({ by: 'owner', at, step: null }, 'Ana');
  assert.match(waiting, /resumed past the limits by Ana/);
  assert.ok(waiting.includes(formatDateTime(at)) && /only the step it resumes/.test(waiting));
  assert.match(passText({ by: 'manager', at, step: 3 }), /^step 3 runs past the limits, as you allowed .*the next step checks them again$/);
  assert.match(passText({ by: null, at: null, step: null }), /before Chiefmate kept who/);
  assert.equal(passText(null), '');
});

test("a run's next step goes on the project's account in the latest settings, the run's own when they can't be read", () => {
  const started = { accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'max') }], projects: { app: { account: 'team' } } };
  const run = { project: 'app' };
  // switched meanwhile (account-use --project app max)
  const switched = { ...started, projects: { app: { account: 'max' } } };
  const now = stepAccount(run, started, () => switched);
  assert.equal(now.account.id, 'max');
  assert.equal(now.account.configDir, path.join(temp, 'max'));
  assert.equal(now.config, switched);
  // moved meanwhile (account-login team --assist --move): the same account, its new folder
  const moved = { ...started, accounts: [{ id: 'team', name: 'Team', config_dir: path.join(temp, 'team'), legacy: true }, started.accounts[1]] };
  assert.equal(stepAccount(run, started, () => moved).account.configDir, path.join(temp, 'team'));
  // a file being edited: the settings the run started with
  const fallback = stepAccount(run, started, () => { throw new Error('half written'); });
  assert.equal(fallback.account.id, 'team');
  assert.equal(fallback.account.configDir, null);
  assert.equal(fallback.config, started);
});

// ---------- A paused run's working copy: its work put aside, the copy kept, the branch up to date ----------

/** A text file as LF, whatever core.autocrlf did to it. */
const lf = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');

/** origin with a main branch, and the crew's copy of it on the run's branch "run-a". */
function pausedCopy() {
  const top = mkdtempSync(path.join(temp, 'paused-'));
  const origin = path.join(top, 'origin');
  const dir = path.join(top, 'copy');
  mkdirSync(origin);
  gitIn(origin, 'init', '-q', '-b', 'main');
  write(path.join(origin, 'app.md'), 'App\n');
  gitIn(origin, 'add', '-A');
  gitIn(origin, 'commit', '-qm', 'start');
  gitIn(top, 'clone', '-q', origin, dir);
  gitIn(dir, 'checkout', '-q', '-b', 'run-a');
  // A stash is a commit: Chiefmate's own git calls need an identity.
  gitIn(dir, 'config', 'user.name', 'Test');
  gitIn(dir, 'config', 'user.email', 'test@example.com');
  /** A pull request merged on origin's main meanwhile. */
  const merged = (name, text) => {
    write(path.join(origin, name), text);
    gitIn(origin, 'add', '-A');
    gitIn(origin, 'commit', '-qm', `merged ${name}`);
  };
  return { dir, origin, merged, git: (...args) => gitIn(dir, ...args) };
}

test('a paused run keeps its work: another run preparing the copy loses nothing, and it comes back on the current main', async () => {
  const { dir, merged, git } = pausedCopy();
  // Run A's step paused with a new file and a changed one, not committed.
  write(path.join(dir, 'new.md'), 'New\n');
  write(path.join(dir, 'app.md'), 'App by A\n');
  const commit = await shelveWork(dir, 'run-a');
  assert.match(commit, /^[0-9a-f]{40}$/);
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('rev-parse', shelfRef('run-a')), commit);
  assert.match(git('stash', 'list'), /chiefmate: paused run run-a/);
  // Run B of the same project prepares the copy as prepareWorkspace does, and leaves work of its own in the stash list.
  git('checkout', '-q', '-f', 'main');
  git('reset', '--hard', '-q', 'origin/main');
  git('clean', '-fdq');
  write(path.join(dir, 'b.md'), 'B\n');
  git('stash', 'push', '-q', '--include-untracked', '-m', 'other');
  // Seven pull requests merged while A waited.
  for (let n = 1; n <= 7; n++) merged(`pr${n}.md`, `PR ${n}\n`);
  await checkoutBranch(dir, 'run-a');
  const fresh = await freshenBranch(dir, 'main');
  assert.equal(fresh.behind, 7);
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.equal(git('branch', '--show-current'), 'run-a');
  await restoreShelf(dir, 'run-a', commit);
  assert.equal(lf(path.join(dir, 'new.md')), 'New\n');
  assert.equal(lf(path.join(dir, 'app.md')), 'App by A\n');
  assert.ok(existsSync(path.join(dir, 'pr7.md')));
  // Its stash and ref are gone; the other stash stays.
  assert.equal(git('stash', 'list').split('\n').length, 1);
  assert.match(git('stash', 'list'), /other/);
  assert.throws(() => git('rev-parse', '--verify', '-q', shelfRef('run-a')));
  assert.equal(await shelveWork(dir, 'run-a').then(() => shelveWork(dir, 'run-a')), null);
});

test("a branch with commits of its own, or a copy with changes, isn't moved; work that doesn't fit keeps its stash", async () => {
  const { dir, merged, git } = pausedCopy();
  write(path.join(dir, 'own.md'), 'Own\n');
  git('add', '-A');
  git('commit', '-qm', 'own');
  merged('pr1.md', 'PR 1\n');
  const head = git('rev-parse', 'HEAD');
  assert.equal(await freshenBranch(dir, 'main'), null);
  assert.equal(git('rev-parse', 'HEAD'), head);

  const second = pausedCopy();
  second.merged('pr1.md', 'PR 1\n');
  write(path.join(second.dir, 'dirty.md'), 'Dirty\n');
  const start = second.git('rev-parse', 'HEAD');
  assert.equal(await freshenBranch(second.dir, 'main'), null);
  assert.equal(second.git('rev-parse', 'HEAD'), start);

  // The work changes a file main changed too: it doesn't apply there, the copy is left clean and the stash kept.
  const third = pausedCopy();
  write(path.join(third.dir, 'app.md'), 'App by A\n');
  const commit = await shelveWork(third.dir, 'run-a');
  third.merged('app.md', 'App on main\n');
  const fresh = await freshenBranch(third.dir, 'main');
  await assert.rejects(restoreShelf(third.dir, 'run-a', commit), /stash apply/);
  assert.equal(third.git('status', '--porcelain'), '');
  assert.equal(third.git('rev-parse', shelfRef('run-a')), commit);
  // Back on the branch where it was, it applies; over changes already in the copy, it applies and cleans nothing.
  third.git('reset', '--hard', '-q', fresh.from);
  write(path.join(third.dir, 'mine.md'), 'Mine\n');
  await assert.rejects(restoreShelf(third.dir, 'run-a', commit), /changes not committed/);
  assert.equal(lf(path.join(third.dir, 'mine.md')), 'Mine\n');
  assert.equal(third.git('rev-parse', shelfRef('run-a')), commit);
  rmSync(path.join(third.dir, 'mine.md'));
  await restoreShelf(third.dir, 'run-a', commit);
  assert.equal(lf(path.join(third.dir, 'app.md')), 'App by A\n');
});

test("a canceled run's work put aside is deleted, and only it: the other stashes and the copy stay", async () => {
  const { dir, git } = pausedCopy();
  const write = text => writeFileSync(path.join(dir, 'app.md'), text);
  write('Work of A\n');
  const a = await shelveWork(dir, 'run-a');
  write('Work of B\n');
  const b = await shelveWork(dir, 'run-b');
  write('Work going on\n');
  await dropShelf(dir, 'run-a', a);
  assert.deepEqual(git('stash', 'list', '--format=%H').split('\n'), [b]);
  assert.throws(() => git('rev-parse', '--verify', '-q', shelfRef('run-a')));
  assert.equal(git('rev-parse', shelfRef('run-b')), b);
  assert.match(readFileSync(path.join(dir, 'app.md'), 'utf8'), /Work going on/);
  // Deleted already, or a copy that is gone: nothing to do, and never git in a folder above it.
  await dropShelf(dir, 'run-a', a);
  await dropShelf(path.join(dir, 'gone'), 'run-b', b);
  assert.equal(git('rev-parse', shelfRef('run-b')), b);
});

test('a run that waits for a paused run of its project says which one, in the queue and to the manager', () => {
  const run = (id, project, extra = {}) => ({ id, project, title: `Run ${id}`, status: 'queued', ...extra });
  const paused = run('p', 'demo', { status: 'paused', prepared: true, shelf: { commit: 'x' } });
  const all = [paused, run('b', 'demo'), run('c', 'other')];
  const holders = copyHolders(all);
  assert.deepEqual(copyWait(all[1], holders, all), { waitsForCopy: 'p', copyOf: 'Run p' });
  assert.deepEqual(copyWait(all[2], holders, all), { waitsForCopy: null, copyOf: null });
  assert.deepEqual(copyWait(paused, holders, all), { waitsForCopy: null, copyOf: null });
  assert.match(copyWaitText(copyWait(all[1], holders, all)), /^WAITS for the paused run "Run p" \[p\]/);
  assert.match(copyWaitText(copyWait(all[1], holders, all)), /canceling it deletes what its agent had not committed yet; its commits stay/);
  assert.equal(copyWaitText(copyWait(all[2], holders, all)), '');
  // Canceled: it keeps nothing, and nothing waits.
  const after = [{ ...paused, status: 'canceled' }, all[1]];
  assert.equal(copyWait(all[1], copyHolders(after), after).waitsForCopy, null);
});

test('a run that depends on another waits until its work is merged or is known not to come', async () => {
  const { afterNote, afterState, afterText, afterWaits, parseAfter, waitedBy } = await import('../src/after.mjs');
  const all = [
    { id: 'a', title: 'Menu', status: 'queued' }, { id: 'b', title: 'Texts', status: 'queued', after: ['a'] },
    { id: 'f', title: 'Fix', status: 'done', pullRequest: 'u2' },
  ];
  const find = id => all.find(r => r.id === id) ?? null;
  const waits = (fields, run = all[1]) => {
    all[0] = { id: 'a', title: 'Menu', ...fields };
    return afterWaits(run, find).map(w => w.state).join();
  };
  for (const status of ['queued', 'waiting', 'running', 'paused']) assert.equal(waits({ status }), 'going');
  assert.equal(waits({ status: 'failed' }), 'failed');
  assert.match(waitedBy('a', all, find), /"Texts" \[b\].*--after none/);
  assert.match(afterText(afterWaits(all[1], find)), /^WAITS for the work of "Menu" \[a\] \(it FAILED/);
  assert.equal(waits({ status: 'done', pullRequest: 'u' }), 'delivery');
  assert.match(afterNote(all[1], find), /- a "Menu": its work is not merged now/);
  assert.equal(waits({ status: 'done', delivered: 'C:/x' }), 'delivery');
  // Its work is in, or is known not to come.
  assert.equal(waits({ status: 'done' }), '');
  assert.equal(waits({ status: 'canceled' }), '');
  assert.equal(waits({ status: 'done', pullRequest: 'u', discarded: { by: 'owner' } }), '');
  assert.equal(waits({ status: 'done', pullRequest: 'u', merged: { by: 'outside' } }), '');
  assert.match(afterNote(all[1], find), /- a "Menu": its work was merged$/);
  // Merged in the owner's clone only.
  assert.equal(waits({ status: 'done', delivered: 'C:/x', merged: { by: 'owner', how: 'local' } }), '');
  assert.match(afterNote(all[1], find), /- a "Menu": its work was merged in the owner's clone and may not be in this working copy yet: check git log/);
  assert.equal(waitedBy('a', all, find), '');
  assert.equal(afterState('gone', find).over, true);
  // Closed for a newer run's pull request: that one is waited for.
  assert.equal(waits({ status: 'done', pullRequest: 'u', discarded: { replacedBy: 'f' } }), 'delivery');
  assert.deepEqual(afterWaits(all[1], find)[0], { run: 'f', title: 'Fix', state: 'delivery' });
  assert.equal(waits({ status: 'done', pullRequest: 'u', discarded: { replacedBy: 'a' } }), '');
  // A run that started never waits again, nor one that depends on nothing.
  assert.equal(waits({ status: 'queued' }, { ...all[1], prepared: true }), '');
  assert.equal(afterText(afterWaits(all[2], find)), '');
  assert.deepEqual(parseAfter('a, f,a', null, find), ['a', 'f']);
  assert.deepEqual(parseAfter('none', 'b', find), []);
  assert.deepEqual(parseAfter(null), []);
  assert.throws(() => parseAfter('nope', null, find), /nope/);
  assert.throws(() => parseAfter('../x', null, () => ({})));
  assert.throws(() => parseAfter('b', 'b', find));
  assert.throws(() => parseAfter('b', 'a', find), /b/);
  assert.equal(queueHold({ project: 'p', waitsAfter: [{ run: 'a' }] }, {}), 'after');
});

test("before a step, the run's branch gets its base as it is now when that has no conflict", async () => {
  const { dir, merged, git } = pausedCopy();
  const { branchNote } = await import('../src/runs.mjs');
  const opts = { branch: 'run-a' };
  assert.equal(await bringBase(dir, 'main', opts), null);
  // No commits of its own: it starts from the base as it is now.
  merged('pr1.md', 'PR 1\n');
  const moved = await bringBase(dir, 'main', opts);
  assert.equal(moved.behind, 1);
  assert.equal(git('rev-parse', 'HEAD'), git('rev-parse', 'origin/main'));
  assert.match(branchNote({ ...moved, step: true }, 'main'), /Before this step, main had moved on by 1 commit/);
  // Commits of its own: the base is merged in, and only the run's own work differs from it.
  write(path.join(dir, 'own.md'), 'Own\n');
  git('add', '-A');
  git('commit', '-qm', 'own');
  merged('pr2.md', 'PR 2\n');
  // ... never on changes not committed, nor on another branch.
  write(path.join(dir, 'dirty.md'), 'Dirty\n');
  assert.equal(await bringBase(dir, 'main', opts), null);
  rmSync(path.join(dir, 'dirty.md'));
  assert.equal(await bringBase(dir, 'main', { branch: 'other' }), null);
  const brought = await bringBase(dir, 'main', opts);
  assert.equal(brought.merged, true);
  assert.equal(brought.behind, 1);
  assert.equal(git('log', '-1', '--format=%s'), 'Merge main into run-a');
  assert.equal(git('rev-list', '--parents', '-1', 'HEAD').split(' ').length, 3);
  assert.equal(git('diff', '--name-only', brought.to, 'HEAD'), 'own.md');
  assert.match(branchNote({ ...brought, step: true }, 'main'), /merged with no conflict/);
  assert.equal(await bringBase(dir, 'main', opts), null);
  // A conflict: the branch and the copy stay as they were.
  write(path.join(dir, 'app.md'), 'App by A\n');
  git('commit', '-qam', 'app');
  merged('app.md', 'App on main\n');
  const head = git('rev-parse', 'HEAD');
  const clash = await bringBase(dir, 'main', opts);
  assert.deepEqual(clash.files, ['app.md']);
  assert.equal(git('rev-parse', 'HEAD'), head);
  assert.equal(git('status', '--porcelain'), '');
  assert.match(branchNote({ ...clash, step: true }, 'main'), /conflict with this run's branch \(app\.md\)/);
});

test('a run paused in the middle of its work keeps the copy: no other run of the project starts until it resumes', () => {
  const at = '2026-11-26T12:00:00.000Z';
  const runA = { id: 'a', project: 'demo', created: at, status: 'paused', prepared: true, resumeFirst: true };
  const runB = { id: 'b', project: 'demo', created: at, status: 'queued' };
  const runC = { id: 'c', project: 'other', created: at, status: 'queued' };
  assert.equal(holdsCopy(runA), true);
  assert.equal(holdsCopy({ ...runA, resumeFirst: false }), false);
  assert.equal(holdsCopy({ ...runA, resumeFirst: false, shelf: { commit: 'x' } }), true);
  assert.equal(holdsCopy({ ...runA, prepared: false }), false);
  assert.equal(holdsCopy({ ...runA, status: 'done' }), false);
  assert.equal(copyHolder(runB, [runA, runB, runC])?.id, 'a');
  assert.equal(copyHolder(runC, [runA, runB, runC]), null);
  // Paused (held for the owner): B waits, the other project's run goes on.
  const holders = copyHolders([runA, runB, runC]);
  assert.deepEqual(pickNext([runB, runC], [], 3, Date.now(), holders).map(r => r.id), ['c']);
  // Back in the queue (first, as resumeFirst puts it): A starts, never B beside it.
  const back = { ...runA, status: 'queued' };
  assert.deepEqual(pickNext([back, runB, runC], [], 3, Date.now(), copyHolders([back, runB, runC])).map(r => r.id), ['a', 'c']);
  // Waiting for a time ahead: nothing of the project starts.
  const later = { ...runA, status: 'waiting', notBefore: new Date(Date.now() + 3_600_000).toISOString() };
  assert.deepEqual(pickNext([later, runB], [], 3, Date.now(), copyHolders([later, runB])).map(r => r.id), []);
  // Once it resumed and ended, B goes.
  assert.deepEqual(pickNext([runB], [], 3, Date.now(), copyHolders([{ ...runA, status: 'done' }, runB])).map(r => r.id), ['b']);
  // Parked for the owner's answer with its work committed (src/needs.mjs): it leaves the copy, so B goes; once answered
  // it is first in the queue, but waits for a run that keeps the copy. A parked run whose commit failed still keeps it.
  const parked = { ...runA, parked: { request: 'q', committed: true } };
  assert.equal(holdsCopy(parked), false);
  assert.deepEqual(pickNext([runB, runC], [], 3, Date.now(), copyHolders([parked, runB, runC])).map(r => r.id), ['b', 'c']);
  const answered = { ...parked, status: 'queued' };
  const pausedB = { ...runB, status: 'queued', prepared: true, resumeFirst: true };
  assert.deepEqual(pickNext([answered, pausedB], [], 3, Date.now(), copyHolders([answered, pausedB])).map(r => r.id), ['b']);
  assert.deepEqual(pickNext([answered, runB], [], 3, Date.now(), copyHolders([answered, runB])).map(r => r.id), ['a']);
  assert.equal(holdsCopy({ ...runA, parked: { request: 'q' } }), true);
  assert.equal(holdsCopy({ ...parked, shelf: { commit: 'x' } }), true);
});

test("the queue's controls: a held run keeps its place, \"Do now\" holds its project's runs or all, and the manager never undoes the owner's order", () => {
  const at = '2026-11-27T12:00:00.000Z';
  const run = (id, project, extra = {}) => ({ id, project, title: `Run ${id}`, created: at, status: 'queued', ...extra });
  // A held run never starts and doesn't hold up the ones behind it.
  const a = run('a', 'demo', { onHold: { at, by: 'owner', reason: 'wait' } });
  const b = run('b', 'demo');
  const c = run('c', 'other');
  assert.deepEqual(pickNext([a, b, c], [], 3).map(r => r.id), ['b', 'c']);
  // "Do now" on b for its project: the other runs of demo wait, the other projects go on; for all, every other run waits.
  const d = { run: 'b', project: 'demo', scope: 'project', title: 'Run b', by: 'owner', at };
  const x = run('x', 'demo');
  assert.equal(heldByDoNow(b, d), false);
  assert.equal(heldByDoNow(x, d), true);
  assert.equal(heldByDoNow(c, d), false);
  assert.equal(heldByDoNow(c, { ...d, scope: 'all' }), true);
  assert.equal(heldByDoNow(x, null), false);
  // never a run that keeps the project's working copy: it resumes before the run to do now can start there
  assert.equal(heldByDoNow(run('p', 'demo', { prepared: true, resumeFirst: true }), d), false);
  assert.deepEqual(holdOf(x, d), { by: 'owner', at, reason: null, doNow: { run: 'b', title: 'Run b', project: 'demo', scope: 'project' } });
  assert.deepEqual(holdOf(a, d), { by: 'owner', at, reason: 'wait', doNow: null });
  assert.deepEqual(holdOf(run('m', 'other', { onHold: { at, by: 'manager' } }), null), { by: 'manager', at, reason: null, doNow: null });
  assert.equal(holdOf(c, d), null);
  // Moves: up, down, to the top, before and after another run; a run that resumes first stays ahead.
  const q = [run('r1', 'p1', { resumeFirst: true }), run('r2', 'p2'), run('r3', 'p3'), run('r4', 'p4')];
  const place = (id, where, by = 'owner') => {
    const from = q.findIndex(r => r.id === id);
    return placeFor(q[from], from, q.filter(r => r.id !== id), where, by);
  };
  assert.equal(place('r4', { top: true }), 1);
  assert.equal(place('r3', { up: true }), 1);
  assert.equal(place('r2', { up: true }), 1);
  assert.equal(place('r2', { down: true }), 2);
  assert.equal(place('r4', { down: true }), 3);
  assert.equal(place('r4', { before: 'r2' }), 1);
  assert.equal(place('r2', { after: 'r4' }), 3);
  assert.equal(place('r1', { down: true }), 0);
  assert.throws(() => place('r2', { before: 'nope' }));
  assert.throws(() => place('r2', {}));
  // The manager never undoes the owner's order: not a run the owner placed or held, nor past one.
  q[1].movedBy = 'owner';
  assert.throws(() => place('r2', { down: true }, 'manager'));
  assert.throws(() => place('r4', { top: true }, 'manager'), /Run r2/);
  assert.equal(place('r4', { up: true }, 'manager'), 2);
  assert.equal(place('r3', { down: true }, 'manager'), 3);
  q[2].onHold = { at, by: 'owner' };
  assert.throws(() => place('r3', { down: true }, 'manager'));
  assert.equal(place('r4', { top: true }), 1);
});

// ---------- A live session's browser kept open between its turns (src/browserhost.mjs) ----------

test("a session's browser: the calls of each turn keep their own ids, the server is initialized once, a turn gone has its calls canceled", () => {
  const toServer = [];
  const wire = relay(m => toServer.push(m));
  const [first, second] = [[], []];
  const a = wire.connect(m => first.push(m));
  a.receive({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} });
  wire.fromServer({ jsonrpc: '2.0', id: toServer[0].id, result: { serverInfo: 'x' } });
  a.receive({ jsonrpc: '2.0', method: 'notifications/initialized' });
  a.receive({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'browser_wait_for' } });
  wire.fromServer({ jsonrpc: '2.0', id: 'r', method: 'roots/list' }); // its own question, left unanswered
  assert.deepEqual(first.map(m => m.id), [0, 'r']);
  a.leave();
  assert.deepEqual(toServer.slice(3).map(m => m.method ?? m.error?.code), ['notifications/cancelled', -32000]);
  assert.equal(toServer[3].params.requestId, toServer[2].id);
  const b = wire.connect(m => second.push(m));
  b.receive({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} });
  b.receive({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(toServer.length, 5, 'a later turn initialized the server again');
  assert.deepEqual(second, [{ jsonrpc: '2.0', id: 0, result: { serverInfo: 'x' } }]);
  b.receive({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: {} });
  wire.fromServer({ jsonrpc: '2.0', id: toServer[2].id, result: 'late' }); // the answer to the turn gone
  wire.fromServer({ jsonrpc: '2.0', id: toServer[5].id, result: 'mine' });
  assert.deepEqual(second.slice(1), [{ jsonrpc: '2.0', id: 1, result: 'mine' }]);
  a.receive({ jsonrpc: '2.0', id: 9, method: 'tools/call' }); // gone: nothing more from it
  assert.equal(toServer.length, 6);
});

test("a session's browser ends with the session, with no browser open, or long after the last turn; Windows starts npx through cmd.exe", () => {
  assert.deepEqual([{ ended: true, open: true, idle: 0 }, { open: false, idle: 0 }, { open: true, idle: KEEP_MS }, { open: true, idle: KEEP_MS - 1 }].map(hostEnds), ['ended', 'empty', 'idle', null]);
  const on = (command, args) => program(command, args, { windows: true, env: { PATH: 'C:\\n', comspec: 'cmd.exe' }, exists: f => f.toLowerCase() === 'c:\\n\\npx.cmd' || f.toLowerCase() === 'c:\\n\\node.exe' });
  if (process.platform === 'win32') {
    assert.deepEqual(on('npx', ['@x/mcp@latest', 'C:\\a b\\c.json']).args, ['/d', '/s', '/c', '"C:\\n\\npx.cmd ^"@x/mcp@latest^" ^"C:\\a^ b\\c.json^""']);
    assert.equal(on('node', ['x']).options.windowsVerbatimArguments, undefined);
  }
  assert.deepEqual(program('npx', ['a b'], { windows: false }), { file: 'npx', args: ['a b'], options: {} });
});

test("a session's browser outlives the turn that opened it, goes to the next turn, gives way to another task and ends with its session", { timeout: 60_000 }, async t => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-host-'));
  const profile = path.join(dir, 'profile');
  mkdirSync(profile);
  const session = path.join(dir, 's1.json');
  writeFileSync(session, JSON.stringify({ status: 'open' }));
  const record = path.join(dir, 'host-session-s1-pw.json');
  // The stand-in of Playwright's server: its "browser" is the profile's lock, kept until its input ends.
  const server = path.join(dir, 'server.mjs');
  writeFileSync(server, [
    "import { rmSync, symlinkSync, writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "const lock = path.join(process.argv[2], process.platform === 'win32' ? 'lockfile' : 'SingletonLock');",
    "let n = 0, rest = '';",
    "process.stdin.on('data', d => { const p = (rest + d).split('\\n'); rest = p.pop(); for (const l of p) { const m = JSON.parse(l);",
    "  if (m.method === 'tools/call') { if (!n) process.platform === 'win32' ? writeFileSync(lock, '', { mode: 0o444 }) : symlinkSync('x-' + process.pid, lock); n++; }",
    "  if (m.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { n, pid: process.pid, secret: process.env.CLAUDE_TEST ?? null } }) + '\\n'); } });",
    "process.stdin.on('end', () => { rmSync(lock, { recursive: true, force: true }); process.exit(0); });",
  ].join('\n'));
  const env = { ...process.env, CHIEFMATE_BROWSER_TICK_MS: '300', CLAUDE_TEST: 'x' };
  const turn = () => {
    const child = spawn(process.execPath, [path.join(ROOT, 'src', 'browserhost.mjs'), 'bridge', record, session, profile, '--', process.execPath, server, profile], { env, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    const waits = new Map();
    let rest = '';
    child.stdout.on('data', d => {
      const parts = (rest + d).split('\n');
      rest = parts.pop();
      for (const m of parts.map(l => JSON.parse(l))) waits.get(m.id)?.(m.result);
    });
    const call = (id, method) => new Promise(resolve => {
      waits.set(id, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method })}\n`);
    });
    // As Claude Code's turn is stopped: the whole tree under it.
    const stop = () => (process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }) : child.kill('SIGKILL'));
    t.after(stop);
    return { call, stop };
  };
  const until = async what => {
    for (let i = 0; i < 100 && !what(); i++) await new Promise(r => setTimeout(r, 100));
    return what();
  };
  t.after(async () => {
    rmSync(session, { force: true });
    await until(() => !existsSync(record));
    await new Promise(r => setTimeout(r, 500));
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const one = turn();
  await one.call(0, 'initialize');
  const opened = await one.call(1, 'tools/call');
  assert.deepEqual([opened.n, opened.secret], [1, null], "Claude Code's variables stayed in a process that outlives it");
  one.stop();
  await new Promise(r => setTimeout(r, 1500)); // some ticks with no turn
  assert.ok(profileOpen(profile), 'the browser closed with the turn');
  const two = turn();
  await two.call(0, 'initialize');
  const again = await two.call(1, 'tools/call');
  assert.deepEqual([again.n, again.pid], [2, opened.pid], 'the next turn got another browser');
  assert.equal(await askYield(record, 0), null, 'a browser in use gave way');
  two.stop();
  await new Promise(r => setTimeout(r, 500));
  assert.equal(await askYield(record), null, 'a browser gave way right after the turn, the owner perhaps signing in');
  assert.equal(await askYield(record, 0), 's1');
  assert.ok(await until(() => !profileOpen(profile) && !existsSync(record)), 'the browser did not give way');
  // Another turn: a new one, closed once the session ends.
  const three = turn();
  await three.call(0, 'initialize');
  assert.notEqual((await three.call(1, 'tools/call')).pid, opened.pid);
  three.stop();
  writeFileSync(session, JSON.stringify({ status: 'ended' }));
  assert.ok(await until(() => !profileOpen(profile) && !existsSync(record)), 'the browser outlived its session');
});

// ---------- What never goes to git: the crew's scratch folder and the pages Playwright saves ----------

test("the local exclude gets the scratch folder and Playwright's once, and its repeated lines go", () => {
  assert.deepEqual(LOCAL_EXCLUDES, ['.tmp/', '.playwright-mcp/']);
  const template = '# git ls-files --others --exclude-from=.git/info/exclude\n# *~\n';
  const once = excludeText(template);
  assert.equal(once, `${template}.tmp/\n.playwright-mcp/\n`);
  assert.equal(excludeText(once), once);
  assert.equal(excludeText(''), '.tmp/\n.playwright-mcp/\n');
  // The crew added .tmp/ at every step: one copy is left, where the last one was (git's last matching pattern wins).
  // Comments, blank lines and other forms of the line stay; trailing spaces make no other line.
  const repeated = '# notes\n.tmp/\nlogs/\n\n.tmp/\n/.tmp/\n.tmp/  \n!logs/keep.md\n.tmp/\n# notes\n';
  assert.equal(excludeText(repeated, ['.tmp/']), '# notes\nlogs/\n\n/.tmp/\n!logs/keep.md\n.tmp/\n# notes\n');
  // A line without its slash is there already; the file's line ends are kept.
  assert.equal(excludeText('.playwright-mcp\r\nbuild/\r\nbuild/\r\n'), '.playwright-mcp\r\nbuild/\r\n.tmp/\r\n');
  assert.equal(excludeText('a\nb'), 'a\nb\n.tmp/\n.playwright-mcp/\n');
});

test("a clone and its worktrees keep the scratch folder and Playwright's pages out of git, the exclude rewritten only when it changes", async () => {
  const { dir, git } = pausedCopy();
  const exclude = path.join(dir, '.git', 'info', 'exclude');
  write(exclude, '.tmp/\n.tmp/\n.tmp/\n.tmp/\n.tmp/\n');
  assert.equal(await keepOutOfGit(dir), true);
  assert.equal(lf(exclude), '.tmp/\n.playwright-mcp/\n');
  assert.equal(await keepOutOfGit(dir), false);
  // A "Work now" worktree shares its clone's exclude, written even when the clone had none.
  const tree = path.join(path.dirname(dir), 'tree');
  git('worktree', 'add', '-q', '--detach', tree, 'HEAD');
  rmSync(exclude);
  assert.equal(await keepOutOfGit(tree), true);
  assert.equal(lf(exclude), '.tmp/\n.playwright-mcp/\n');
  write(path.join(tree, '.playwright-mcp', 'page-1.yml'), '- heading "Inbox"\n');
  write(path.join(tree, 'site', '.playwright-mcp', 'console-1.log'), 'log\n');
  write(path.join(tree, '.tmp', 'notes.md'), 'notes\n');
  assert.equal(gitIn(tree, 'status', '--porcelain', '--untracked-files=all'), '');
});

/** A working copy (only its .git folder matters here) and the store its runs' scratch is kept in. */
function scratchCopy() {
  const top = mkdtempSync(path.join(temp, 'scratch-'));
  const dir = path.join(top, 'copy');
  mkdirSync(path.join(dir, '.git'), { recursive: true });
  return { dir, store: path.join(top, '.scratch', 'site'), has: file => existsSync(path.join(top, file)) };
}

test("a run takes the copy's scratch folder: another run's goes aside and its own comes back, a run that never left it keeps it", () => {
  const { dir, store, has } = scratchCopy();
  const lines = [];
  const log = line => lines.push(line);
  const runs = { parked: { status: 'paused' }, other: { status: 'done' } };
  const runOf = id => runs[id] ?? null;
  // A copy from before the marker: its scratch belongs to no known run, kept aside (not deleted) all the same.
  write(path.join(dir, '.tmp', 'old.txt'));
  assert.deepEqual(takeScratch({ dir, store, id: 'parked', runOf, log }), { kept: 'unknown', restored: false });
  assert.ok(!has('copy/.tmp'));
  assert.equal(scratchOwner(dir), 'parked');
  const unknown = readdirSync(store).find(n => n.startsWith('unknown-'));
  assert.ok(unknown && has(`.scratch/site/${unknown}/tmp/old.txt`));
  // The parked run's scratch stays aside while another run uses the copy: that run starts without it.
  write(path.join(dir, '.tmp', 'parked.txt'));
  assert.deepEqual(takeScratch({ dir, store, id: 'other', runOf, log }), { kept: 'parked', restored: false });
  assert.ok(!has('copy/.tmp') && has('.scratch/site/parked/tmp/parked.txt'));
  assert.equal(scratchOwner(dir), 'other');
  // Back to the parked run: the other run's scratch goes aside (and, that run being delivered, is deleted), its own comes back.
  write(path.join(dir, '.tmp', 'other.txt'));
  assert.deepEqual(takeScratch({ dir, store, id: 'parked', runOf, log }), { kept: 'other', restored: true });
  assert.ok(has('copy/.tmp/parked.txt') && !has('copy/.tmp/other.txt'));
  assert.ok(!has('.scratch/site/other') && !has('.scratch/site/parked') && has(`.scratch/site/${unknown}`));
  // Resumed without leaving the copy (a pause, a retry): nothing moves.
  assert.deepEqual(takeScratch({ dir, store, id: 'parked', runOf, log }), { kept: null, restored: false });
  assert.ok(has('copy/.tmp/parked.txt'));
  // The marker's first install: a run resuming a copy it kept (adopt) finds its own .tmp/ unmarked and keeps it.
  const first = scratchCopy();
  write(path.join(first.dir, '.tmp', 'mine.txt'));
  assert.deepEqual(takeScratch({ dir: first.dir, store: first.store, id: 'paused', adopt: true, runOf, log }), { kept: null, restored: false });
  assert.ok(first.has('copy/.tmp/mine.txt') && !first.has('.scratch/site'));
  assert.equal(scratchOwner(first.dir), 'paused');
  // A marker naming another run still wins over adopt: that run's scratch goes aside.
  assert.deepEqual(takeScratch({ dir: first.dir, store: first.store, id: 'resumed', adopt: true, runOf, log }), { kept: 'paused', restored: false });
  assert.ok(!first.has('copy/.tmp') && first.has('.scratch/site/paused/tmp/mine.txt'));
  assert.deepEqual(lines, []);
});

test('the scratch kept aside goes once its run is delivered or after a week, a run that can still resume keeps it', () => {
  const { store, has } = scratchCopy();
  const lines = [];
  const at = Date.now();
  const runs = { delivered: { status: 'done' }, failed: { status: 'failed' }, oldFailed: { status: 'failed' }, mine: { status: 'done' } };
  const old = new Date(at - (SCRATCH_DAYS + 1) * 86_400_000);
  for (const name of ['delivered', 'failed', 'oldFailed', 'gone', 'unknown-1', 'unknown-2', 'mine']) write(path.join(store, name, 'tmp', 'a.txt'));
  for (const name of ['oldFailed', 'unknown-2']) utimesSync(path.join(store, name), old, old);
  pruneScratch({ store, skip: 'mine', runOf: id => runs[id] ?? null, log: line => lines.push(line), at });
  assert.deepEqual(readdirSync(store).sort(), ['failed', 'gone', 'mine', 'unknown-1']);
  assert.ok(has('.scratch/site/failed/tmp/a.txt'));
  assert.deepEqual(lines, []);
});

test("the scratch kept aside of a known run has its final files kept before it goes; a keep that fails leaves it for the next try", () => {
  const { store } = scratchCopy();
  const at = Date.now();
  const runs = { delivered: { status: 'done' }, stuck: { status: 'done' }, oldPaused: { status: 'paused' }, waiting: { status: 'failed' } };
  for (const name of ['delivered', 'stuck', 'oldPaused', 'waiting', 'unknown-1']) write(path.join(store, name, 'tmp', 'final', 'a.txt'));
  const old = new Date(at - (SCRATCH_DAYS + 1) * 86_400_000);
  for (const name of ['oldPaused', 'unknown-1']) utimesSync(path.join(store, name), old, old);
  const asked = [];
  const keep = (id, folder) => {
    asked.push(id);
    assert.ok(existsSync(path.join(folder, 'final', 'a.txt')), `keep was not given the run's kept scratch: ${folder}`);
    return id !== 'stuck';
  };
  pruneScratch({ store, runOf: id => runs[id] ?? null, keep, at });
  // Kept from the delivered run and the week-old paused one; none from a run unknown; "stuck" stays for the next try.
  assert.deepEqual(asked.sort(), ['delivered', 'oldPaused', 'stuck']);
  assert.deepEqual(readdirSync(store).sort(), ['stuck', 'waiting']);
});

test("a run's final files are copied out of .tmp/: a final folder first, within the size limit, never node_modules nor a secret", async () => {
  const { keepArtifacts, artifactsRecord, artifactsLines } = await import('../src/artifacts.mjs');
  const top = mkdtempSync(path.join(temp, 'artifacts-'));
  const tmp = path.join(top, 'copy', '.tmp');
  const aside = path.join(top, 'aside', 'tmp');
  const to = path.join(top, 'runs', 'r1', 'artifacts');
  const sized = (file, size, minutesAgo) => {
    write(file, 'v'.repeat(size));
    const when = new Date(Date.now() - minutesAgo * 60_000);
    utimesSync(file, when, when);
  };
  sized(path.join(tmp, 'clip', 'final', 'cut.mp4'), 600, 30); // older, but final: first
  sized(path.join(tmp, 'drafts', 'newest.txt'), 300, 1);
  sized(path.join(tmp, 'drafts', 'big.log'), 500, 2); // doesn't fit once the others are in
  sized(path.join(tmp, 'drafts', 'small.txt'), 50, 3); // fits after the big one is skipped
  for (const f of ['node_modules/pkg/index.js', '.env', 'keys/server.pem', 'id_rsa', 'my-secret.json', '.git/config']) write(path.join(tmp, f));
  sized(path.join(aside, 'clip', 'final', 'cut.mp4'), 10, 0); // the copy's own .tmp/ wins a name both have
  sized(path.join(aside, 'earlier.txt'), 40, 60);
  const kept = keepArtifacts({ sources: [tmp, aside], to, limit: 1000 });
  assert.deepEqual(kept.files.map(f => f.file), ['clip/final/cut.mp4', 'drafts/newest.txt', 'drafts/small.txt', 'earlier.txt']);
  assert.equal(readFileSync(path.join(to, 'clip', 'final', 'cut.mp4'), 'utf8').length, 600);
  assert.deepEqual(kept.skipped, [{ file: 'drafts/big.log', size: 500 }]);
  assert.equal(kept.bytes, 990);
  assert.ok(!existsSync(path.join(to, 'node_modules')) && !existsSync(path.join(to, '.env')) && !existsSync(path.join(to, 'keys')) && !existsSync(path.join(to, 'id_rsa')));
  const record = artifactsRecord(kept, '2026-12-07T10:00:00Z');
  assert.deepEqual([record.dir, record.count, record.skippedCount, record.limitMb, record.more], [to, 4, 1, 0, false]);
  const lines = artifactsLines(kept);
  assert.ok(lines[0].includes(to) && lines[0].includes('4 files') && /not kept: over the limit/.test(lines[1]) && lines[1].includes('drafts/big.log'), lines.join(' | '));
  // Kept again (the run's end, then its scratch dropped): what is there already is not copied twice nor counted twice.
  const again = keepArtifacts({ sources: [tmp], to, limit: 1000 });
  assert.equal(again.copied, 0);
  assert.equal(again.bytes, 990);
  // Nothing in .tmp/: nothing kept, nothing said.
  const none = keepArtifacts({ sources: [path.join(top, 'missing')], to: path.join(top, 'runs', 'r2', 'artifacts') });
  assert.deepEqual([none.files, none.skipped, artifactsLines(none)], [[], [], []]);
  assert.ok(!existsSync(path.join(top, 'runs', 'r2')));
});

test("the viewer opens a run's kept files, and nothing else of Chiefmate's records", async () => {
  const { RUNS } = await import('../src/util.mjs');
  const { blockedPlaces } = await import('../src/files.mjs');
  const kept = path.join(RUNS, 'viewer-run', 'artifacts');
  write(path.join(kept, 'clip', 'final', 'cut.png'));
  write(path.join(kept, '.env'));
  write(path.join(RUNS, 'viewer-run.json'), '{}');
  write(path.join(RUNS, 'viewer-run', '01-generalist.jsonl'));
  const all = viewerRoots(config, { workspaces });
  const guard = { blocked: blockedPlaces() };
  assert.equal(checkPath(path.join(kept, 'clip', 'final', 'cut.png'), all, guard).root.kind, 'kept');
  for (const p of [path.join(RUNS, 'viewer-run.json'), path.join(RUNS, 'viewer-run', '01-generalist.jsonl'), path.join(kept, '.env'), path.join(kept, '..', '01-generalist.jsonl'), RUNS]) {
    assert.throws(() => checkPath(p, all, guard), e => e.code === 403, `${p} was opened`);
  }
  // Its folder is a root of its own: no way up into the run's records.
  const list = listFolder(kept, all, guard);
  assert.equal(list.parent, null);
  assert.deepEqual(list.entries.map(e => e.name), ['clip']);
  assert.equal(listFolder(path.join(kept, 'clip'), all, guard).parent.toLowerCase(), realpathSync.native(kept).toLowerCase());
});

test("a scratch folder that can't be moved or deleted (a file still open) never stops the run: one line in its log", async () => {
  const { dir, store, has } = scratchCopy();
  const busy = Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
  const real = { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync };
  // One file held open: the whole rename fails, the other files still move.
  const held = {
    ...real,
    renameSync: (from, to) => {
      if (from.endsWith('.tmp') || from.endsWith('held.log')) throw busy;
      renameSync(from, to);
    },
  };
  write(path.join(dir, '.git', 'chiefmate-scratch'), 'old\n');
  write(path.join(dir, '.tmp', 'held.log'));
  write(path.join(dir, '.tmp', 'notes.md'));
  const lines = [];
  const log = line => lines.push(line);
  assert.deepEqual(takeScratch({ dir, store, id: 'new', log, fs: held }), { kept: null, restored: false });
  assert.ok(has('copy/.tmp/held.log') && !has('copy/.tmp/notes.md') && has('.scratch/site/old/tmp/notes.md'));
  assert.equal(lines.length, 1);
  assert.match(lines[0], /\.tmp\/.*EBUSY/);
  assert.equal(scratchOwner(dir), 'new');
  // Nothing works at all: no throw, a line each time.
  const broken = Object.fromEntries(['mkdirSync', 'readdirSync', 'readFileSync', 'renameSync', 'rmSync', 'statSync', 'utimesSync', 'writeFileSync'].map(name => [name, () => {
    throw Object.assign(new Error(`EPERM: operation not permitted, ${name}`), { code: 'EPERM' });
  }]));
  lines.length = 0;
  assert.deepEqual(takeScratch({ dir, store, id: 'third', log, fs: { ...broken, existsSync: () => true } }), { kept: null, restored: false });
  pruneScratch({ store, log, fs: { ...real, rmSync: broken.rmSync }, at: Date.now() + 30 * 86_400_000 });
  assert.equal(await withoutScratch({ dir, store, id: 'new', log, fs: { ...broken, existsSync: () => true } }, async () => 'checked'), 'checked');
  assert.ok(lines.length >= 3 && lines.every(line => /EPERM/.test(line)), lines.join('\n'));
  assert.ok(has('copy/.tmp/held.log') && has('.scratch/site/old/tmp/notes.md'));
});

test("the project's checks run without the run's scratch folder, which comes back after them, even when they fail", async () => {
  const { dir, store, has } = scratchCopy();
  write(path.join(dir, '.tmp', 'probe.mjs'), 'lint error');
  const scratch = { dir, store, id: 'run-a' };
  const seen = await withoutScratch(scratch, async () => {
    const saw = existsSync(path.join(dir, '.tmp'));
    write(path.join(dir, '.tmp', 'coverage.json')); // left by the checks themselves
    return saw;
  });
  assert.equal(seen, false);
  assert.ok(has('copy/.tmp/probe.mjs') && !has('copy/.tmp/coverage.json') && !has('.scratch/site/run-a'));
  await assert.rejects(withoutScratch(scratch, async () => {
    throw new Error('check crashed');
  }), /check crashed/);
  assert.ok(has('copy/.tmp/probe.mjs') && !has('.scratch/site/run-a'));
  // No scratch folder: the checks just run.
  rmSync(path.join(dir, '.tmp'), { recursive: true });
  assert.equal(await withoutScratch(scratch, async () => 'ok'), 'ok');
  assert.ok(!has('copy/.tmp'));
});

test("the automatic commit never takes Playwright's pages: without the exclude, staged by the step, or tracked from before", async () => {
  const { dir, git } = pausedCopy();
  write(path.join(dir, '.git', 'info', 'exclude'), '');
  const page = path.join(dir, '.playwright-mcp', 'page-1.yml');
  const deep = path.join(dir, 'site', '.playwright-mcp', 'console-1.log');
  write(page, '- heading "Inbox"\n');
  write(deep, 'log\n');
  const commits = () => Number(git('rev-list', '--count', 'HEAD'));
  // Only Playwright's files: nothing to commit, and no error.
  assert.equal(await commitPending(dir, 'Work'), false);
  assert.equal(commits(), 1);
  // The step's work, staged by the step together with the pages: only the work goes.
  write(path.join(dir, 'work.md'), 'Work\n');
  git('add', '-A');
  assert.equal(await commitPending(dir, 'Work'), true);
  assert.equal(git('show', '--name-only', '--format=', 'HEAD'), 'work.md');
  assert.ok(existsSync(page) && existsSync(deep));
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), '?? .playwright-mcp/page-1.yml\n?? site/.playwright-mcp/console-1.log');
  // A page committed before (history is never rewritten): its changes stay out of the automatic commit too.
  git('add', '-f', '--', page);
  git('commit', '-qm', 'old leak');
  write(page, '- heading "Orders"\n');
  write(path.join(dir, 'work.md'), 'More work\n');
  assert.equal(await commitPending(dir, 'More'), true);
  assert.equal(git('show', '--name-only', '--format=', 'HEAD'), 'work.md');
  // With the exclude Chiefmate puts before every step, the new pages aren't even seen.
  await keepOutOfGit(dir);
  assert.equal(git('status', '--porcelain', '--untracked-files=all'), 'M .playwright-mcp/page-1.yml');
});

test("a run's browser files go to its own folder in the system's temporary folder, removed with its step, old ones swept", () => {
  assert.equal(path.dirname(browserOutput('2026-11-28-1712-generalist')), OUTPUTS);
  assert.equal(path.dirname(OUTPUTS), os.tmpdir());
  const root = mkdtempSync(path.join(temp, 'browser-files-'));
  const [mine, other, old] = ['2026-11-28-1712-generalist', 'other', 'old'].map(id => browserOutput(id, root));
  assert.equal(mine, path.join(root, 'run-2026-11-28-1712-generalist'));
  for (const dir of [mine, other, old]) write(path.join(dir, 'page-1.yml'), '- heading "Inbox"\n');
  const longAgo = new Date(Date.now() - 3 * 86_400_000);
  utimesSync(old, longAgo, longAgo);
  dropBrowserOutput('2026-11-28-1712-generalist', { olderThan: 2 * 86_400_000, root });
  assert.deepEqual([mine, other, old].map(dir => existsSync(dir)), [false, true, false]);
  // Nothing there: no error.
  dropBrowserOutput('gone', { root });
  dropBrowserOutput(null, { olderThan: 0, root: path.join(root, 'missing') });
});

// ---------- The crew's tools (src/tools.mjs): which one a member runs on, until when, and how each is started ----------

test('a member runs on Claude Code unless it asks for Codex or Grok, and the manager and leads always do', () => {
  const config = { tools: { grok: { available_until: '2026-12-17' } } };
  const day = new Date(2026, 11, 1);
  assert.equal(agentTool(config, { id: 'generalist' }, day).tool, 'claude');
  assert.deepEqual(agentTool(config, { id: 'generalist', tool: 'codex' }, day), { tool: 'codex', asked: 'codex', until: null, reason: null });
  assert.deepEqual(agentTool(config, { id: 'writer', tool: 'Grok' }, day), { tool: 'grok', asked: 'grok', until: '2026-12-17', reason: null });
  assert.equal(agentTool(config, { id: 'manager', tool: 'codex' }, day).reason, 'lead');
  assert.equal(agentTool(config, { id: 'lead', lead: true, tool: 'grok' }, day).reason, 'lead');
  assert.deepEqual(agentTool(config, { id: 'x', tool: 'gemini' }, day), { tool: 'claude', asked: 'gemini', until: null, reason: 'unknown' });
  assert.equal(agentTool({ tools: { codex: { enabled: false } } }, { id: 'x', tool: 'codex' }, day).reason, 'off');
  assert.equal(stepTool(config, { id: 'generalist', tool: 'codex' }, true).tool, 'claude', 'the final review left Claude Code');
});

test("a tool's last day: still there on it, gone the day after, by itself", () => {
  const config = { tools: { grok: { available_until: '2026-12-17' }, codex: { available_until: 'soon' } } };
  assert.ok(toolAvailable(config, 'grok', new Date(2026, 11, 17, 23, 59)));
  assert.ok(!toolAvailable(config, 'grok', new Date(2026, 11, 18, 0, 1)));
  assert.deepEqual(availableTools(config, new Date(2026, 11, 18)), ['claude', 'codex'], 'an unreadable date must not take the tool away');
  assert.deepEqual(agentTool(config, { id: 'writer', tool: 'grok' }, new Date(2026, 11, 18)), { tool: 'claude', asked: 'grok', until: '2026-12-17', reason: 'expired' });
  assert.ok(toolAvailable({}, 'claude') && !toolAvailable({}, 'other'));
});

test("a tool's model: the member's own, never a Claude model on Codex or Grok", () => {
  assert.equal(toolModel('codex', 'claude-opus-5-5'), null);
  assert.equal(toolModel('grok', 'Opus'), null);
  assert.equal(toolModel('codex', 'gpt-6.1'), 'gpt-6.1');
  assert.equal(toolModel('claude', 'claude-opus-5-5'), 'claude-opus-5-5');
});

test("a task's tool: over the member's, never for the leads, the final review or a sensitive project", () => {
  const config = { tools: { grok: { available_until: '2026-12-17' } } };
  const day = new Date(2026, 11, 1);
  assert.equal(parseTool(' Codex '), 'codex');
  assert.equal(parseTool(''), null);
  assert.throws(() => parseTool('gemini'), /Unknown tool/);
  assert.deepEqual(chooseTool(config, { id: 'generalist' }, { asked: 'codex', date: day }), { tool: 'codex', asked: 'codex', until: null, reason: null, task: true });
  assert.equal(chooseTool(config, { id: 'writer', tool: 'grok' }, { asked: 'claude', date: day }).tool, 'claude', "the task's choice wins over the member's");
  assert.deepEqual(chooseTool(config, { id: 'writer', tool: 'grok' }, { date: day }), { tool: 'grok', asked: 'grok', until: '2026-12-17', reason: null, task: false });
  assert.equal(chooseTool(config, { id: 'lead', lead: true }, { asked: 'codex', date: day }).reason, 'lead');
  assert.equal(chooseTool(config, { id: 'generalist' }, { asked: 'grok', date: new Date(2026, 11, 18) }).reason, 'expired');
  const sensitive = chooseTool(config, { id: 'generalist', tool: 'codex' }, { asked: 'grok', project: { sensitive: true }, date: day });
  assert.deepEqual([sensitive.tool, sensitive.asked, sensitive.reason], ['claude', 'grok', 'sensitive']);
  assert.equal(chooseTool(config, { id: 'lead', lead: true }, { asked: 'codex', project: { sensitive: true }, date: day }).reason, 'lead', 'a lead is not "sensitive"');
  assert.equal(stepTool(config, { id: 'generalist' }, true, { asked: 'codex' }).tool, 'claude', 'the final review left Claude Code');
  // The step's own tool (a mission's step), else the run's.
  assert.equal(askedTool({ tool: 'grok' }, { toolAsked: 'codex' }), 'codex');
  assert.equal(askedTool({ tool: 'grok' }, {}), 'grok');
  assert.equal(askedTool({}, {}), null);
});

test("a run's tools, for the cards: the ones its crew ran on, or will run on", () => {
  assert.deepEqual(runTools({ kind: 'task', tool: 'codex', steps: [{ agent: 'generalist', status: 'pending' }] }), ['codex']);
  assert.deepEqual(runTools({ kind: 'task', tool: 'codex', steps: [{ agent: 'generalist', status: 'done', tool: 'claude' }] }), [], 'it fell back to Claude Code');
  assert.deepEqual(runTools({ kind: 'mission', steps: [{ agent: 'writer', status: 'pending', toolAsked: 'grok' }, { agent: 'generalist', status: 'done', tool: 'codex' }, { agent: 'manager', status: 'done', tool: 'claude' }] }), ['grok', 'codex']);
  assert.deepEqual(runTools({ kind: 'ask', tool: 'grok', steps: [{ agent: 'lead', role: 'plan', status: 'pending' }] }), ['grok'], 'a request not planned yet');
  assert.deepEqual(runTools({ kind: 'task', steps: [{ agent: 'generalist', status: 'pending' }] }), []);
});

test("the tools' quality: one record per step on Codex or Grok, and the summary by tool", () => {
  assert.equal(correctionLine('## Verdict\n**Corrections:** fixed a missing import\nApprove.'), 'fixed a missing import');
  assert.equal(correctionLine('No such line'), null);
  const run = id => ({
    id, project: 'demo', kind: 'task', title: 'Fix the conflict', tool: 'codex', status: 'done', checks: [{ command: 'npm test', ok: true }],
    steps: [{ agent: 'generalist', status: 'done', tool: 'codex', durationMs: 4 * 60000 }],
    review: { agent: 'manager', status: 'done', tool: 'claude', report: 'Corrections: none' },
  });
  const clean = qualityRecords(run('a'));
  assert.equal(clean.length, 1);
  assert.deepEqual([clean[0].tool, clean[0].kind, clean[0].chosen, clean[0].checks, clean[0].corrected, clean[0].note], ['codex', 'task', 'task', true, false, '']);
  const fixed = qualityRecords({ ...run('b'), review: { status: 'done', report: 'Approve.' } }, ['Chiefmate: manager review']);
  assert.deepEqual([fixed[0].corrected, fixed[0].note], [true, 'Chiefmate: manager review'], 'with no line, its commits count');
  const said = qualityRecords({ ...run('c'), review: { status: 'done', report: 'Corrections: the test was wrong' } });
  assert.deepEqual([said[0].corrected, said[0].note], [true, 'the test was wrong']);
  const failed = qualityRecords({ ...run('d'), status: 'failed', checks: [], review: { status: 'pending' }, steps: [{ agent: 'writer', status: 'failed', tool: 'grok', durationMs: 60000 }] });
  assert.deepEqual([failed[0].tool, failed[0].checks, failed[0].corrected, failed[0].chosen], ['grok', null, null, 'task']);
  assert.deepEqual(qualityRecords({ ...run('e'), steps: [{ agent: 'generalist', status: 'done', tool: 'claude' }] }), [], 'no step on Codex or Grok, no record');
  const summary = qualitySummary([...clean, ...fixed, ...said, ...failed]);
  const codex = summary.find(x => x.tool === 'codex');
  assert.deepEqual([codex.count, codex.clean, codex.corrected, codex.failed, codex.meanMs], [3, 1, 2, 0, 4 * 60000]);
  assert.deepEqual(codex.kinds.map(k => [k.kind, k.count]), [['task', 3]]);
  const grok = summary.find(x => x.tool === 'grok');
  assert.deepEqual([grok.count, grok.clean, grok.failed], [1, 0, 1]);
  assert.ok(!summary.some(x => x.tool === 'claude'));
});

test("the Usage section: Codex's and Grok's plans from their own files, and the steps of each tool", () => {
  const codexHome = path.join(temp, 'codex-home');
  const day = path.join(codexHome, 'sessions', '2026', '11', '25');
  mkdirSync(day, { recursive: true });
  const limits = used => ({ primary: { used_percent: used, window_minutes: 300, resets_at: 1795665767 }, secondary: { used_percent: 8, window_minutes: 10080, resets_in_seconds: 60 }, plan_type: 'plus' });
  const line = (at, used) => JSON.stringify({ timestamp: at, type: 'event_msg', payload: { type: 'token_count', rate_limits: limits(used) } });
  writeFileSync(path.join(day, 'rollout-2026-11-25T10-00-00-a.jsonl'), `${line('2026-11-25T13:00:00.000Z', 30)}\n`);
  const nulls = '{"type":"event_msg","payload":{"type":"token_count","rate_limits":null}}';
  writeFileSync(path.join(day, 'rollout-2026-11-25T09-00-00-b.jsonl'), `${line('2026-11-25T12:00:00.000Z', 5)}\n${line('2026-11-25T14:00:00.000Z', 40)}\n${nulls}\n`);
  const codex = codexPlan(codexHome);
  assert.equal(codex.plan, 'plus');
  assert.equal(codex.updated, '2026-11-25T14:00:00.000Z', 'the newest reading, even in an older session');
  assert.deepEqual(codex.windows, [
    { minutes: 300, used: 0.4, resets: new Date(1795665767000).toISOString() },
    { minutes: 10080, used: 0.08, resets: '2026-11-25T14:01:00.000Z' },
  ]);
  assert.equal(codexPlan(path.join(temp, 'no-codex')), null);

  const grokHome = path.join(temp, 'grok-home');
  mkdirSync(path.join(grokHome, 'logs'), { recursive: true });
  const log = path.join(grokHome, 'logs', 'unified.jsonl');
  const billing = { ts: '2026-11-20T19:38:21.002Z', msg: 'billing: fetched credits config', ctx: { config: { creditUsagePercent: 4, currentPeriod: { type: 'USAGE_PERIOD_TYPE_WEEKLY', start: '2026-11-17T21:21:08.974+00:00', end: '2026-11-24T21:21:08.974+00:00' } }, subscriptionTier: 'SuperGrok' } };
  writeFileSync(log, `${JSON.stringify(billing)}\n{"msg":"other"}\n`);
  const expected = { plan: 'SuperGrok', updated: '2026-11-20T19:38:21.002Z', windows: [{ minutes: 10080, used: 0.04, resets: '2026-11-24T21:21:08.974Z' }] };
  assert.deepEqual(grokPlan(grokHome), expected);
  writeFileSync(log, '{"msg":"only other lines now"}\n');
  assert.deepEqual(grokPlan(grokHome), expected, 'a reading found once stays until a newer one');
  assert.equal(grokPlan(path.join(temp, 'no-grok')), null);

  const runs = [
    { steps: [{ agent: 'generalist', started: '2026-11-25T10:00:00Z' }, { agent: 'writer', tool: 'codex', started: '2026-11-25T11:00:00Z' }, { agent: 'x', status: 'pending' }], review: { agent: 'manager', tool: 'claude', started: '2026-11-25T12:00:00Z' } },
    { steps: [{ agent: 'writer', tool: 'grok', started: '2026-11-10T10:00:00Z' }] },
  ];
  assert.deepEqual(stepsByTool(runs, Date.parse('2026-11-20T00:00:00Z')), { claude: 2, codex: 1, grok: 0 });
  assert.deepEqual(stepsByTool(runs, 0), { claude: 2, codex: 1, grok: 1 });
});

test('Codex: its sandbox, no own configuration, never asking, and no hook', () => {
  const args = codexStepArgs({ dir: 'C:\\work\\demo', model: 'claude-opus-5-5', effort: 'high', session: { id: 'x' } });
  const value = flag => args[args.indexOf(flag) + 1];
  assert.equal(args[0], 'exec');
  assert.ok(args.includes('--ignore-user-config') && args.includes('--json') && args.at(-1) === '-');
  assert.ok(args.includes('sandbox_mode="workspace-write"') && args.includes('approval_policy="never"'));
  assert.ok(!args.some(a => /danger-full-access|bypass-approvals-and-sandbox/.test(a)), 'the sandbox was turned off');
  assert.equal(value('-C'), 'C:\\work\\demo');
  assert.ok(!args.includes('-m'), 'a Claude model went to Codex');
  assert.ok(args.includes('model_reasoning_effort="high"'));
  assert.ok(!args.some(a => a.startsWith('hooks.') || a === '--dangerously-bypass-hook-trust'), 'a hook went to Codex');
  const resumed = codexStepArgs({ dir: 'C:\\work\\demo', session: { id: 'thread-1', resume: true } });
  assert.deepEqual(resumed.slice(0, 2), ['exec', 'resume']);
  assert.equal(resumed.at(-2), 'thread-1');
});

test('Grok: deny rules for every publication, its own session, no Claude or Cursor configuration', () => {
  const args = grokStepArgs({ dir: '/w', model: 'grok-4.7', effort: 'deep', session: { id: 'u1' }, promptFile: '/p.md' });
  const denied = args.flatMap((a, i) => (a === '--deny' ? [args[i + 1]] : []));
  assert.deepEqual(denied, GROK_DENY);
  assert.ok(args.includes('--always-approve') && args.includes('--no-memory') && args[args.indexOf('--output-format') + 1] === 'streaming-json');
  assert.equal(args[args.indexOf('-s') + 1], 'u1');
  assert.equal(args[args.indexOf('-m') + 1], 'grok-4.7');
  assert.ok(!args.includes('--effort'), 'an effort Grok does not know was passed');
  // Grok takes only low, medium, high and xhigh, and refuses any other level as the step starts.
  const effortPassed = effort => { const a = grokStepArgs({ dir: '/w', effort, session: { id: 'u1' }, promptFile: '/p.md' }); return a.includes('--effort') ? a[a.indexOf('--effort') + 1] : null; };
  const levels = [['max', 'xhigh'], ['xhigh', 'xhigh'], ['high', 'high'], ['medium', 'medium'], ['low', 'low'], ['minimal', 'low'], ['none', 'low'], [undefined, null], [null, null]];
  for (const [asked, given] of levels) {
    assert.equal(effortPassed(asked), given, `${asked} on Grok's command line`);
    assert.equal(toolEffort('grok', asked), given, `${asked} in the step's record`);
  }
  assert.equal(grokStepArgs({ dir: '/w', session: { id: 'u1', resume: true }, promptFile: '/p.md' }).at(-1), 'u1');
  // Each rule is a glob over the whole line: these must be caught, the ordinary commands must not.
  const glob = rule => new RegExp(`^${rule.slice(5, -1).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
  const caught = command => GROK_DENY.some(rule => glob(rule).test(command));
  for (const c of ['git push', 'git -C x push origin main', 'bash -c "git push"', 'git remote set-url origin x', 'gh pr create', 'gh repo delete x', 'gh api -X POST repos/a/b/pulls',
    'curl -X POST https://api.github.com/repos/a/b/pulls', 'gh gist create f --public', 'gh release create v1', 'gh workflow run ci', 'gh secret set T',
    'tailscale serve --bg 3000', 'tailscale funnel 443', 'C:/Program Files/Tailscale/tailscale.exe serve 3000']) assert.ok(caught(c), `not refused: ${c}`);
  for (const c of ['git status', 'git commit -m "Fix"', 'npm test', 'node src/cli.mjs plan list', 'git log --oneline', 'tailscale status', 'tailscale ip -4']) assert.ok(!caught(c), `refused: ${c}`);
});

test('Grok: a step is told how to keep its commands checkable; a Claude Code step is not', () => {
  const grok = toolLines('grok').join('\n');
  for (const words of ['No user is available to approve this command', '$LASTEXITCODE', 'Run each command alone', 'try again before giving up']) assert.ok(grok.includes(words), words);
  assert.deepEqual(toolLines('claude'), []);
});

test("Codex's PATH leaves out Windows' app aliases, which its sandbox can't start", { skip: !windows }, () => {
  const key = Object.keys(process.env).find(k => k.toLowerCase() === 'path');
  const saved = process.env[key];
  process.env[key] = ['C:\\Windows\\System32', 'C:\\Users\\x\\AppData\\Local\\Microsoft\\WindowsApps', 'C:\\Tools'].join(';');
  try {
    const env = codexEnvironment({ CHIEFMATE_RUN: 'r' });
    assert.equal(env[key], 'C:\\Windows\\System32;C:\\Tools');
    assert.equal(env.CHIEFMATE_RUN, 'r');
  } finally {
    process.env[key] = saved;
  }
});

test("Codex's and Grok's events become the step's text and actions", () => {
  assert.deepEqual(codexEvents({ type: 'thread.started', thread_id: 't1' }), [{ kind: 'start', session: 't1' }]);
  const call = codexEvents({ type: 'item.started', item: { id: 'i1', type: 'command_execution', command: '"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'npm test\'' } });
  assert.deepEqual(call, [{ kind: 'call', id: 'i1', tool: 'Bash', input: { command: 'npm test' } }]);
  assert.equal(codexEvents({ type: 'item.completed', item: { id: 'i1', type: 'command_execution', command: 'x', exit_code: 1, aggregated_output: 'boom' } })[0].failed, true);
  const changes = [{ kind: 'add', path: 'a.txt' }, { kind: 'delete', path: 'b.txt' }, { kind: 'update', path: 'c.txt' }];
  assert.deepEqual(codexEvents({ type: 'item.completed', item: { id: 'f1', type: 'file_change', changes } }).map(e => e.tool), ['Write', 'Delete', 'Edit'], 'a deletion is no write');
  assert.equal(codexEvents({ type: 'turn.completed', usage: { input_tokens: 5, cached_input_tokens: 2, output_tokens: 1 } }).at(-1).kind, 'end');
  const grokCall = grokEvents({ type: 'tool_call', toolCallId: 'c1', toolName: 'run_terminal_command', rawInput: { command: 'git status' } });
  assert.equal(grokCall[0].tool, 'Bash');
  assert.equal(grokCall[0].input.command, 'git status');
  const denied = grokEvents({ type: 'tool_call_update', toolCallId: 'c2', status: 'failed', content: [{ type: 'content', content: { type: 'text', text: 'Tool was not executed: Denied by permission policy: deny rule on bash matching "*git *push*"' } }] });
  assert.ok(denied[0].denied && denied[0].failed);
  const end = grokEvents({ type: 'end', stopReason: 'end_turn', sessionId: 's1', usage: { input_tokens: 3, output_tokens: 2 }, num_turns: 4 });
  assert.deepEqual(end.map(e => e.kind), ['start', 'usage', 'end']);
  assert.equal(grokEvents({ type: 'end', stopReason: 'max_tokens' }).at(-1).kind, 'fail');
});

test("The crew's browsers: a color and initials per project, the window's name and the theme", () => {
  const config = { projects: { one: { name: 'Atlas Público' }, two: { name: 'Chiefmate', color: '#123ABC' }, three: { name: 'x', color: 'blue' } } };
  assert.equal(projectColor(config, 'one'), PALETTE[0]);
  assert.equal(projectColor(config, 'two'), '#123abc');
  assert.equal(projectColor(config, 'three'), PALETTE[2]); // an invalid color falls back to the palette
  assert.equal(projectColor(config, 'gone'), '#6b7280');
  assert.deepEqual([initials('Atlas Público'), initials('Chiefmate'), initials('riffdex'), initials('')], ['AP', 'CH', 'RI', '?']);
  assert.equal(windowName('Chiefmate', 'Navegadores "da equipe"\n identificados por projeto e com uma tarefa bem longa'), 'Chiefmate · Navegadores da equipe identificados por projeto…');
  assert.equal(windowName('Chiefmate', ''), 'Chiefmate');
  assert.deepEqual(themeManifest({ name: 'X', color: '#3b6ea5' }).theme.colors.frame, [59, 110, 165]);
  assert.deepEqual(
    [['npx', '@playwright/mcp@latest'], ['mcp-server-playwright'], ['node', 'C:/x/node_modules/.bin/mcp-server-playwright'], ['npx', '@executeautomation/playwright-mcp-server']]
      .map(([command, ...args]) => isPlaywright({ command, args })),
    [true, true, true, false], // only Microsoft's server reads Chiefmate's --config
  );
  assert.deepEqual(launchArgs({ name: 'A · b', theme: 'T', owner: 'run:1' }), ['--window-name=A · b', '--disable-extensions-except=T', '--load-extension=T', '--chiefmate-browser=run:1']);
});

test("The crew's browsers: closed when the task is over and left nothing open for the owner", () => {
  assert.equal(shouldClose({ known: true, running: false, request: false }), true);
  assert.equal(shouldClose({ known: true, running: true, request: false }), false);
  assert.equal(shouldClose({ known: true, running: false, request: true }), false); // a sign-in under way
  assert.equal(shouldClose({ known: false, running: false, request: false }), false); // never a browser it can't place
  assert.deepEqual(
    [{ known: true, running: true }, { known: true, request: true }, { known: true }, { known: false }].map(browserState),
    ['running', 'kept', 'done', 'unknown'],
  );
});

test("The crew's browsers among the processes: the main process of each, its project, task and state", () => {
  const config = { projects: { demo: { name: 'Demo' } } };
  const dir = String.raw`C:\chiefmate\data\browsers\demo\profile`;
  const list = [
    { pid: 10, name: 'chrome.exe', cmd: `chrome.exe --user-data-dir=${dir} "--window-name=Demo · Task" --chiefmate-browser=run:r1 about:blank`, started: '2026-01-01T10:00:00.000Z' },
    { pid: 11, name: 'chrome.exe', cmd: `chrome.exe --type=renderer --user-data-dir=${dir}` },
    { pid: 12, name: 'msedge.exe', cmd: String.raw`msedge.exe --user-data-dir=C:\Users\u\AppData\Local\ms-playwright\mcp-msedge-abc about:blank` },
    { pid: 13, name: 'chrome.exe', cmd: String.raw`chrome.exe --user-data-dir=C:\Users\u\Chrome` },
    { pid: 14, name: 'chrome.exe', cmd: `chrome.exe "--user-data-dir=${dir}" --chiefmate-browser=session:s1` },
    { pid: 15, name: 'bash.exe', cmd: 'bash -c "grep -- --chiefmate-browser=run:r1 notes.txt"' }, // only mentions the mark
  ];
  const states = { 'run:r1': { known: true, running: false, request: false, title: 'Run one' }, 'session:s1': { known: true, running: true, request: false, title: 'Live' } };
  const found = findBrowsers(config, list, { launches: { 'run:r1': { project: 'demo', task: 'Task' } }, state: owner => states[owner] });
  assert.deepEqual(found.map(b => b.pid), [10, 12, 14]);
  assert.deepEqual(found.map(b => [b.id, b.task, b.state, b.close]), [['demo', 'Task', 'done', true], [null, null, 'unknown', false], ['demo', 'Live', 'running', false]]);
  assert.equal(found[0].initials, 'DE');
  assert.equal(found[0].since, '2026-01-01T10:00:00.000Z');
});

test("A process's start, as Windows PowerShell writes it", () => {
  assert.equal(startedAt('/Date(1795645561244)/'), new Date(1795645561244).toISOString());
  assert.equal(startedAt({ value: '/Date(0)/' }), new Date(0).toISOString());
  assert.equal(startedAt(null), null);
  assert.equal(startedAt('nonsense'), null);
});

// ---------- The kinds of message in the conversation (ui/tones.js): the events' kinds, the manager's marks, the badges ----------

test("every news event has a kind in the conversation, and a notice takes the one that matters most", () => {
  for (const kind of [...NEWS_EVENTS, 'agent_message']) assert.ok(RANK.includes(EVENT_TONES[kind]), `the event ${kind} has no kind in ui/tones.js`);
  assert.deepEqual(Object.keys(EVENT_TONES).filter(k => k !== 'agent_message' && !NEWS_EVENTS.includes(k)), [], 'a kind for an event that does not exist');
  const notice = news => toneOf({ who: 'manager', text: 'A notice.', news });
  assert.equal(notice(['run_finished']), 'done');
  assert.equal(notice(['merged', 'update_installed']), 'done', 'merged and installed: done');
  assert.equal(notice(['run_finished', 'pr_ready']), 'needs', 'a pull request waiting for approval needs the owner');
  assert.equal(notice(['needs_you']), 'needs');
  assert.equal(notice(['needs_you', 'run_failed']), 'failure', 'a failure beats a call');
  assert.equal(notice(['run_failed', 'memory_alert']), 'alarm', 'an alarm beats a failure');
  assert.equal(notice(['plan_proposed', 'owner_request', 'agent_message']), 'info', 'what only informs');
  assert.equal(notice(['run_failed', 'pr_ready', 'back']), 'report', 'the summary of the time away tells the rest, so it stays a summary');
  assert.equal(notice(['autopilot_report']), 'report');
  assert.equal(notice(['something_new']), 'info', 'an event with no kind yet only informs');
  assert.equal(eventTone('constructor'), 'info', "an object's own names are no events");
  assert.equal(strongest([]), null);
});

test("the manager's mark: its kind wins over the events, and it is not shown", () => {
  assert.deepEqual(takeMark('[needs-you] Sign in to GitHub.'), { tone: 'needs', text: 'Sign in to GitHub.' });
  assert.deepEqual(takeMark('  [Done]\n\nMerged.'), { tone: 'done', text: 'Merged.' }, 'on a line of its own, in any case');
  assert.equal(takeMark('[needs you] Choose.').tone, 'needs', 'a space for the hyphen');
  assert.deepEqual(takeMark('[PR #34] is ready'), { tone: null, text: '[PR #34] is ready' }, 'any other bracket stays text');
  assert.deepEqual(takeMark('[constructor] x'), { tone: null, text: '[constructor] x' });
  assert.deepEqual(takeMark('Merged [done]'), { tone: null, text: 'Merged [done]' }, 'only at the start');
  assert.deepEqual(takeMark(null), { tone: null, text: '' });
  for (const [mark, tone] of Object.entries(MARKS)) assert.equal(takeMark(`[${mark}] x`).tone, tone);
  assert.equal(toneOf({ who: 'manager', text: '[done] The memory is free again.', news: ['memory_alert'] }), 'done', 'the mark wins over the events');
  assert.equal(toneOf({ who: 'manager', text: '[report] While you were away…', news: ['back', 'run_failed'] }), 'report');
  assert.equal(toneOf({ who: 'manager', text: 'Here is the plan.' }), null, 'a plain answer has no kind');
  assert.equal(toneOf({ who: 'manager', text: '[needs-you] Choose one.' }), 'needs', 'an answer with a mark');
  assert.equal(toneOf({ who: 'manager', text: "I couldn't answer: timeout", error: 'timeout' }), 'failure', 'an answer that failed');
  assert.equal(toneOf({ who: 'manager', text: '[done] Half an answer', error: 'timeout' }), 'failure', 'a failure is never shown as done');
  assert.equal(toneOf({ who: 'system', text: 'New conversation. The manager keeps only its notes.' }), 'system');
  assert.equal(toneOf({ who: 'you', text: '[done] mine' }), null, "the owner's messages keep their words");
  assert.equal(toneOf({ who: 'agent', text: '[failure] x', sender: { agent: 'Designer' } }), null, "an agent's message is not the manager's");
  // The manager's instructions name every mark the app reads.
  const instructions = readFileSync(path.join(import.meta.dirname, '..', 'agents', 'manager.md'), 'utf8');
  for (const mark of Object.keys(MARKS)) assert.ok(instructions.includes(`\`[${mark}]\``), `agents/manager.md does not name the mark [${mark}]`);
});

test('a badge says its kind with a word and an icon of its own, so it reads without color', () => {
  const t = text => `«${text}»`;
  const esc = s => String(s).replace(/</g, '&lt;');
  const words = Object.fromEntries(RANK.map(tone => [tone, toneBadge(tone, { t, esc }).match(/«([^»]+)»/)?.[1]]));
  assert.deepEqual(words, { report: 'Summary', alarm: 'Alarm', failure: 'Failure', needs: 'Action needed', done: 'Completed', info: 'Info', system: 'System' });
  for (const tone of RANK) assert.match(toneBadge(tone, { t, esc }), /^<span class="tone-badge"><svg class="tone-icon" viewBox="0 0 16 16" aria-hidden="true">/);
  assert.equal(new Set(RANK.map(toneIcon)).size, RANK.length, 'two kinds share an icon');
  assert.equal(toneBadge(null, { t, esc }), '');
  assert.equal(toneBadge('constructor', { t, esc }), '');
  assert.equal(toneIcon('nonsense'), '');
  assert.equal(toneIcon('constructor'), '');
});

// ---------- The crew's calls (ui/calls.js): the call bar's order and words, the announcements, sound and notification ----------

test('the call bar: the calls that hold their step first, oldest first; those left for later and the sessions out', () => {
  const needs = [
    { id: 'a', run: 'r1', at: '2026-11-27T10:05:00Z', waiting: false },
    { id: 'b', run: 'r2', at: '2026-11-27T10:09:00Z', waiting: true },
    { id: 'c', run: 'r3', at: '2026-11-27T10:01:00Z', waiting: true },
    { id: 'd', run: 'r4', at: '2026-11-27T10:00:00Z', deferred: '2026-11-27T10:02:00Z' },
    { id: 'e', session: 's1', at: '2026-11-27T10:00:00Z', kind: 'permission' },
  ];
  assert.deepEqual(callsOf(needs).map(c => c.id), ['c', 'b', 'a']);
  assert.deepEqual(callsOf(null), []);
  const calls = callsOf(needs);
  assert.deepEqual(callsLayout(calls, false), { count: 3, shown: [calls[0]], more: 2 }, 'closed: the first call and how many more');
  assert.deepEqual(callsLayout(calls, true), { count: 3, shown: calls, more: 0 }, 'open: every call');
  const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
  const words = c => waitLine(c, { t, clockTime: iso => iso.slice(11, 16) });
  assert.equal(words({ waiting: true, until: '2026-11-27T10:31:00Z', wait: true }), 'Waiting for you until 10:31');
  assert.equal(words({ parked: true, wait: true }), 'Parked: it resumes once you answer');
  assert.equal(words({ wait: true, waitEnded: { why: 'away' } }), 'You were away: it went on with what it can');
  assert.equal(words({ wait: true, waitEnded: { why: 'timeout' } }), 'No answer in time: it went on with what it can');
  assert.equal(words({ wait: false }), 'It went on meanwhile', 'a request that never waited');
});

test('a new call is announced once; the calls on screen when the app opens are not', () => {
  const one = { id: 'a', run: 'r1' };
  const two = { id: 'b', run: 'r2' };
  const first = announce([one], null);
  assert.deepEqual(first.fresh, [], 'the first reading only remembers');
  const second = announce([one, two], first.known);
  assert.deepEqual(second.fresh, [two]);
  assert.deepEqual(announce([one, two], second.known).fresh, [], 'never twice');
  const gone = announce([two], second.known);
  assert.deepEqual([...gone.known], ['r2:b'], 'a call answered is forgotten');
  assert.deepEqual(announce([one, two], gone.known).fresh, [one], 'and announced again if it comes back');
  assert.equal(blinkTitle('!! Needs you · Chiefmate', 'Calling you: Ana', true), '!! Calling you: Ana');
  assert.equal(blinkTitle('!! Needs you · Chiefmate', 'Calling you: Ana', false), '!! Needs you · Chiefmate');
  assert.equal(blinkTitle('Chiefmate', '', true), 'Chiefmate', 'nothing to blink');
});

test("the calls' sound and notification: each browser's own choices, the permission and the service worker", async () => {
  const kept = new Map();
  const storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) };
  assert.equal(soundOn(storage), false, 'the sound is off until turned on');
  assert.ok(keepChoice(storage, SOUND_KEY, true) && soundOn(storage));
  assert.equal(notifyOn(storage), true, 'the notification is on once allowed');
  keepChoice(storage, NOTIFY_KEY, false);
  assert.equal(notifyOn(storage), false);
  const broken = { getItem: () => { throw new Error('no storage'); }, setItem: () => { throw new Error('no storage'); } };
  assert.equal(soundOn(broken), false);
  assert.equal(keepChoice(broken, SOUND_KEY, true), false);
  const browser = permission => ({ permission });
  assert.equal(notifyState({ Notification: browser('granted'), here: true, storage }), 'windows', 'on this computer, Windows notifies');
  assert.equal(notifyState({ Notification: undefined, here: false, storage }), 'none');
  assert.equal(notifyState({ Notification: browser('denied'), here: false, storage }), 'blocked');
  assert.equal(notifyState({ Notification: browser('default'), here: false, storage }), 'ask');
  assert.equal(notifyState({ Notification: browser('granted'), here: false, storage }), 'off', 'turned off in this browser');
  keepChoice(storage, NOTIFY_KEY, true);
  assert.equal(notifyState({ Notification: browser('granted'), here: false, storage }), 'on');

  const shown = [];
  const registration = { showNotification: async (title, options) => shown.push([title, options.tag, options.body]) };
  const text = c => ({ title: `${c.id} is calling you`, body: c.what });
  const more = n => ({ title: 'Calling you', body: `${n} more` });
  const calls = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, what: `Do ${id}` }));
  assert.equal(await notifyCalls(calls.slice(0, 2), { Notification: browser('granted'), registration, text, more }), 2);
  assert.equal(await notifyCalls(calls, { Notification: browser('granted'), registration, text, more }), 3, 'from four calls on, two and one that counts the rest');
  assert.deepEqual(shown.at(-1), ['Calling you', 'chiefmate-call-more', '3 more']);
  assert.equal(await notifyCalls(calls, { Notification: browser('default'), registration, text, more }), 0, 'nothing without the permission');
  // Without a service worker, the page's own notification; one the browser refuses is skipped.
  const made = [];
  const Page = Object.assign(function Page(title) { made.push(title); }, { permission: 'granted' });
  assert.equal(await notifyCalls(calls.slice(0, 1), { Notification: Page, registration: null, text, more }), 1);
  const Refusing = Object.assign(function Refusing() { throw new TypeError('Illegal constructor'); }, { permission: 'granted' });
  assert.equal(await notifyCalls(calls.slice(0, 1), { Notification: Refusing, registration: null, text, more }), 0);

  // The chime: two notes on a running context; a suspended one is resumed, and plays only if it resumes at once.
  const context = state => {
    const started = [];
    const node = () => ({ type: '', frequency: { value: 0 }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: x => x, start: at => started.push(at), stop() {} });
    return { state, currentTime: 1, destination: {}, createOscillator: node, createGain: node, started, resume() { this.state = 'running'; return Promise.resolve(); } };
  };
  const running = context('running');
  assert.equal(chime(running), true);
  assert.equal(running.started.length, 2, 'two notes');
  const suspended = context('suspended');
  assert.equal(chime(suspended), false);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(suspended.started.length, 2, 'it played once the browser let it');
  assert.equal(chime(null), false);
  assert.equal(chime({ state: 'closed' }), false);
});

test('under the call bar: nothing with one call; with two, who else is calling, folded, and the way back', () => {
  const calls = [{ id: 'a', run: 'r1', agent: 'Max' }, { id: 'b', run: 'r2', agent: '<Sam>' }];
  const ui = {
    t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]),
    esc: s => s.replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    who: c => c.agent,
    chip: c => `<i>${c.id}</i>`,
  };
  const stack = (list, open) => callStack(list, callsLayout(list, open), { ...ui, open });
  assert.equal(stack(calls.slice(0, 1), false), '', 'one call: no stack');
  const folded = stack(calls, false);
  assert.match(folded, /aria-expanded="false"><i>b<\/i><span class="call-others">\+1 calling you: &lt;Sam&gt;<\/span>/);
  assert.match(folded, /See all 2/);
  const unfolded = stack(calls, true);
  assert.match(unfolded, /aria-expanded="true"><span class="call-toggle">Show less<\/span>/);
  assert.doesNotMatch(unfolded, /<i>|call-others/);
});

test('phones: the calls minimized in one line, with the mark, how many, who and what, opening the bar', () => {
  const ui = { t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]), esc: s => s.replace(/</g, '&lt;').replace(/>/g, '&gt;'), who: c => c.agent };
  const one = callLine({ agent: '<Sam>', what: 'Confirm the\n\n<b>price</b>' }, 1, ui);
  assert.match(one, /data-calls-fold="0" aria-expanded="false"><span class="attn-mark" data-level="urgent" aria-hidden="true"><\/span>/);
  assert.match(one, /Calling you: <\/span>/);
  assert.match(one, /<strong>&lt;Sam&gt;:<\/strong> Confirm the &lt;b&gt;price&lt;\/b&gt;</);
  const two = callLine({ agent: 'Max' }, 2, ui);
  assert.match(two, />2<\/span><span class="visually-hidden">Calling you \(2\): /);
});

test('a phone folds a project crew and header into one line that says who waits for the owner', () => {
  const ui = { t: fill, esc: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') };
  // The choices kept: only folds the app knows, only yes or no; the rest starts as the app says.
  assert.deepEqual(readFolds({ top: true, 'crew:shop': false, other: true, queue: 'no', 'crew:<b>': true }), { ...FOLD_DEFAULTS, top: true, 'crew:shop': false });
  for (const spoiled of [null, undefined, 'x', 3, []]) assert.deepEqual(readFolds(spoiled), FOLD_DEFAULTS);
  assert.equal(isFolded(readFolds(null), 'crew:shop'), true, 'a crew starts folded');
  assert.equal(isFolded({ 'crew:shop': false }, 'crew:shop'), false);
  assert.equal(isFolded(readFolds(null), 'project'), true);
  assert.equal(isFolded(readFolds(null), 'top'), false);

  const crew = (pulse, more = {}) => crewLine({ project: 'shop', name: 'Sam <Shop>', agents: 3, pulse, nameOf: id => ({ dev: 'Ana', qa: 'Rui' })[id] ?? id, ...more }, ui);
  const quiet = crew({ needs: { count: 0, urgent: 0 }, crew: [], live: [] });
  assert.match(quiet, /^<button type="button" class="fold-line" data-fold="crew:shop" aria-expanded="false">/);
  assert.match(quiet, /Sam &lt;Shop></);
  assert.match(quiet, /No one at work · 3 agents/);
  assert.doesNotMatch(quiet, /data-level|fold-line-count/);
  assert.match(crew(null, { agents: 1 }), /No one at work · 1 agent</, 'no pulse (the connection lost): still a line');
  const busy = crew({ needs: { count: 0 }, crew: [{ agent: 'dev' }, { agent: 'dev' }, { agent: 'qa' }], live: [{}] });
  assert.match(busy, /At work: Ana, Rui<\/span> · 1 live session · 3 agents/, 'each agent once');
  const waits = crew({ needs: { count: 2, urgent: 0 }, crew: [{ agent: 'dev' }], live: [] });
  assert.match(waits, /data-level="important"/);
  assert.match(waits, /fold-line-count" aria-hidden="true">2<.*<strong>Needs you: 2<\/strong> · <span class="working">At work: Ana/s, 'what needs the owner comes first');
  assert.match(crew({ needs: { count: 1, urgent: 1 }, crew: [], live: [] }), /data-level="urgent">[^]*data-urgent/);
  assert.match(crew({ needs: { count: 0 }, crew: [], live: [] }, { proposals: 1 }), /data-level="important">[^]*1 proposal of the manager waiting for you/);

  const head = projectLine({ name: 'Shop', word: 'Needs <you>', level: 'urgent', needs: 2, urgent: true, mark: '<i>mark</i>' }, ui);
  assert.match(head, /data-fold="project" aria-expanded="false" data-level="urgent">\s*<span class="fold-line-count" data-urgent aria-hidden="true">2<[^]*<strong>Needs &lt;you><\/strong>/);
  assert.match(projectLine({ name: 'Shop', word: 'Idle', mark: '<i>mark</i>' }, ui), /aria-expanded="false">\s*<i>mark<\/i>[^]*fold-line-under">Idle</);

  // In progress: the Focus block's projects. A project's live sessions: another session that waits stands out.
  assert.match(projectsLine({ projects: 4, working: 2, paused: 1 }, ui), /data-fold="steer"[^]*Projects \(4\)[^]*2 at work<\/span> · 1 paused</);
  assert.match(projectsLine({ projects: 1 }, ui), /No one at work</);
  assert.match(sessionsLine({ open: 1, earlier: 2 }, ui), /data-fold="lives" aria-expanded="false">[^]*1 live session · Earlier: 2</);
  const other = sessionsLine({ open: 2, others: [{ name: 'Codex', word: 'Asks <you>', waits: true }] }, ui);
  assert.match(other, /data-level="important">[^]*<strong>Codex: Asks &lt;you><\/strong></);
  assert.doesNotMatch(other, /live sessions?/);

  // The Audience section's detail: its parts are kept folds too, on every screen.
  assert.deepEqual(readFolds({ 'audience:sources': false, 'audience:<x>': false }), { ...FOLD_DEFAULTS, 'audience:sources': false });
  assert.equal(isFolded(readFolds(null), 'audience:countries'), true, 'the detail starts folded');
});

test('the Audience section: its address, its links, the trend in words and the daily chart', () => {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const fmt = { t: fill, esc, locale: 'en-US' };
  // The address: the section, or one project; anything else is another section.
  assert.deepEqual(audienceAddress('#audience'), { project: null });
  assert.deepEqual(audienceAddress('#audience/'), { project: null });
  assert.deepEqual(audienceAddress('#audience/shop'), { project: 'shop' });
  assert.deepEqual(audienceAddress('#audience/my%20shop'), { project: 'my shop' });
  assert.deepEqual(audienceAddress('#audience/%E0'), { project: null }, 'a spoiled address shows the section');
  for (const other of ['#audiences', '#audience/a/b', '#usage', '', null]) assert.equal(audienceAddress(other), null);
  assert.equal(audienceHash('my shop'), '#audience/my%20shop');
  assert.equal(audienceHash(null), '#audience');

  // Search Console: a site at the root opens its Domain property (no "www."), one under a path its URL-prefix property.
  assert.equal(searchConsoleUrl('https://www.example.com/'), `https://search.google.com/search-console?resource_id=${encodeURIComponent('sc-domain:example.com')}`);
  assert.equal(searchConsoleUrl('https://example.com/shop'), `https://search.google.com/search-console?resource_id=${encodeURIComponent('https://example.com/shop/')}`);
  for (const no of ['javascript:alert(1)', 'http://localhost:4747/', 'https://192.168.0.10/', 'example.com', null]) assert.equal(searchConsoleUrl(no), null, String(no));
  // A page of the site: under the site's own path, http(s) only.
  assert.equal(pageLink('https://example.com/shop', '/guides/a b'), 'https://example.com/shop/guides/a%20b');
  assert.equal(pageLink('https://example.com/', '/'), 'https://example.com/');
  assert.equal(pageLink('https://example.com', 'guides'), null);
  assert.equal(pageLink('javascript:alert(1)', '/'), null);

  // A trend says its direction in words (the arrow repeats it), flat within 5%.
  assert.deepEqual(trendWords({ change: 0.12, direction: 'up' }, fmt), { dir: 'up', arrow: '↑', text: 'Up 12%' });
  assert.deepEqual(trendWords({ change: -0.3, direction: 'down' }, fmt), { dir: 'down', arrow: '↓', text: 'Down 30%' });
  assert.equal(trendWords({ change: 0.02, direction: 'flat' }, fmt).text, 'Steady (+2%)');
  assert.equal(trendWords({ change: null, direction: 'up' }, fmt).text, 'Up from none');
  assert.equal(trendWords(null, fmt).text, 'No comparison yet');
  assert.equal(trendShort({ change: -0.08, direction: 'down' }, fmt).short, '-8%');
  assert.deepEqual(trendBetween(110, 100), { change: 0.1, direction: 'up' });
  assert.deepEqual(trendBetween(5, 0), { change: null, direction: 'up' });
  assert.equal(trendBetween(null, 3), null);
  assert.deepEqual([share(10 / 24000, 'en-US'), share(0.9996, 'en-US'), share(0.42, 'en-US'), share(0, 'en-US'), share(1, 'en-US')], ['<1%', '>99%', '42%', '0%', '100%'], 'a few visits are not 0%, nearly all are not 100%');
  assert.equal(countryName('BR', 'en-US'), 'Brazil');
  assert.equal(countryName('Elsewhere <b>', 'en-US'), 'Elsewhere <b>', 'not a code: as it came (escaped where drawn)');

  // The project shown: the one asked for, or the most visited, or the first with the setting.
  const view = { projects: [{ id: 'a', configured: false }, { id: 'b', configured: true }, { id: 'c', configured: true }], comparison: { projects: [{ id: 'c' }, { id: 'b' }] } };
  assert.equal(shownProject(view).id, 'c');
  assert.equal(shownProject(view, 'a').id, 'a', 'one without the setting, asked for, shows its calm state');
  assert.equal(shownProject(view, 'gone'), null);
  assert.equal(shownProject({ ...view, comparison: { projects: [] } }).id, 'b');

  // The history: its ranges, its days (a missing one marked), its two 7-day windows.
  const series = (n, end = '2026-12-05', skip = []) => Array.from({ length: n }, (_, i) => addDays(end, i - n + 1)).filter(d => !skip.includes(d)).map((date, i) => ({ date, visits: 10 + i, pages: 20 + i }));
  assert.deepEqual(rangeChoices({ today: '2026-12-05', series: series(10) }).map(c => c.days), [28]);
  assert.deepEqual(rangeChoices({ today: '2026-12-05', series: series(30) }), [{ days: 28, all: false }, { days: 30, all: true }]);
  assert.deepEqual(rangeChoices({ today: '2026-12-05', series: series(120) }).map(c => c.days), [28, 90, 120]);
  const p = { today: '2026-12-05', series: series(20, '2026-12-05', ['2026-12-03']) };
  const days = rangeDays(p, 28);
  assert.equal(days.length, 28);
  assert.equal(days.at(-1).date, '2026-12-05');
  assert.deepEqual(days.find(d => d.date === '2026-12-03'), { date: '2026-12-03', missing: true });
  assert.ok(days[0].missing, 'before the history: no number');
  const weeks = weekWindows(p);
  assert.deepEqual([weeks.last7.from, weeks.last7.to, weeks.previous7.from, weeks.previous7.to], ['2026-11-29', '2026-12-05', '2026-11-22', '2026-11-28']);
  assert.equal(weeks.last7.visits, p.series.filter(d => d.date >= '2026-11-29').reduce((s, d) => s + d.visits, 0));
  assert.equal(weekWindows({ ...p, summary: { last7: { visits: 7 }, previous7: { visits: 3 } } }).last7.visits, 7, "the summary's own total first");

  // Where the visits end: pages and entry pages once each, the most exits first.
  const b = { pages: [{ path: '/a', exits: 2 }, { path: '/b', exits: 9 }, { path: '/c', exits: null }], entries: [{ path: '/b', exits: 1 }, { path: '/d', exits: 5 }] };
  assert.deepEqual(exitPages(b).map(r => [r.path, r.exits]), [['/b', 9], ['/d', 5], ['/a', 2]]);

  // The chart: a column a day (none for a missing one), the last 7 days in brass, today outlined, a tooltip per day,
  // the windows' totals; a line above 92 days.
  const svg = dayChartSvg(days, { width: 600, today: '2026-12-05', weeks, ...fmt });
  assert.equal((svg.match(/<rect class="aud-bar/g) ?? []).length, 19);
  assert.equal((svg.match(/class="aud-bar last"/g) ?? []).length, 5, 'the last 7 days, less today and the missing day');
  assert.equal((svg.match(/class="aud-bar today"/g) ?? []).length, 1);
  assert.equal((svg.match(/<title>/g) ?? []).length, 28);
  assert.match(svg, /<title>Thu, Dec 3: no number<\/title>/);
  const last = p.series.at(-1);
  assert.ok(svg.includes(`<title>Sat, Dec 5: ${last.visits} visits · ${last.pages} pages (still counting)</title>`));
  assert.ok(hasGap(days) && !hasGap(days.slice(0, 8)), 'a day missing inside the history is a gap, before it is not');
  assert.match(svg, new RegExp(`aud-bracket-total"[^>]*>${weeks.last7.visits}<`));
  assert.doesNotMatch(svg, /<path class="aud-line/);
  const long = dayChartSvg(rangeDays({ today: '2026-12-05', series: series(120) }, 120), { width: 600, today: null, weeks: weekWindows({ today: '2026-12-05', series: series(120) }), ...fmt });
  assert.match(long, /<path class="aud-line" d="M/);
  assert.match(long, /<path class="aud-line last" d="M/);
  assert.doesNotMatch(long, /aud-bar/);

  // The last day is "today" only on the site's clock; a day later (a failed read since) it is the last day read, partial.
  assert.equal(dateIn('America/Sao_Paulo', new Date('2026-12-06T02:00:00Z')), '2026-12-05', "the site's day, not the UTC one");
  assert.equal(dateIn('Nowhere/Unknown', new Date('2026-12-06T12:00:00Z')), dateIn(undefined, new Date('2026-12-06T12:00:00Z')), "an unknown zone: this computer's day");
  const shop = { today: '2026-12-05', summary: { today: { visits: 3 } }, series: series(5), breakdowns: { timeZone: 'UTC' } };
  assert.deepEqual(openDay(shop, new Date('2026-12-05T20:00:00Z')), { date: '2026-12-05', current: true });
  assert.deepEqual(openDay(shop, new Date('2026-12-06T09:00:00Z')), { date: '2026-12-05', current: false });
  assert.equal(openDay({ ...shop, summary: { today: null } }), null, 'no number for the day: nothing to mark');
  assert.match(dayChartSvg(days, { width: 600, today: '2026-12-05', todayNote: 'partial', weeks, ...fmt }), /pages \(partial\)<\/title>/);
});

test('the Audience panel says a failed read in words, escapes what the site sends and links only to http(s)', () => {
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const ui = { t: fill, esc, locale: () => 'en-US', relative: iso => `at ${iso}`, applyFolds() {}, draw: () => true, shown: () => false, cardProject: () => null, cardChanged() {} };
  const audience = new Audience(ui);
  const shop = {
    id: 'shop', name: 'Shop <b>', configured: true, site: 'https://example.com/shop',
    status: { at: '2026-12-05T10:00:00Z', ok: false, error: 'timeout', message: 'Timeout: the address took too long to answer.', okAt: '2026-12-04T10:00:00Z', next: '2026-12-05T13:00:00Z', failures: 2 },
    today: '2026-12-05',
    summary: { today: { visits: 1, pages: 2 }, last7: { visits: 1234, pages: 3000, pagesPerVisit: 2.4 }, last14: { visits: 2200, pages: 5000 }, previous7: { visits: 966, pages: 2000 }, trend: { change: 0.277, direction: 'up' }, newsletter: null },
    series: [{ date: '2026-12-05', visits: 1, pages: 2 }],
    breakdowns: {
      sections: [{ id: 'g', name: '<img src=x onerror=alert(1)>', revision: '3', last7: { pages: 10, entries: 1, exits: 1 }, previous7: { pages: 5, entries: 1, exits: 1 } }],
      pages: [], entries: [{ path: '/"><script>', pages: 3, entries: 2, exits: 1, exitRate: 0.33 }],
      exits: { from: '2026-11-29', visits: 9, total: 4, list: ['javascript:alert(1)', 'https://example.org/partner'] },
      sources: null, countries: null, newsletter: null, period: null, since: {},
    },
  };
  audience.data = { every: 3 * 3_600_000, projects: [shop, { id: 'manual', name: 'Manual', configured: false, status: null, summary: null, series: [], breakdowns: null }], comparison: { total: null, projects: [] } };
  audience.width = 500;

  const status = audience.statusHtml(shop);
  assert.match(status, /data-state="failed" role="status"/);
  assert.match(status, /The last read failed at 2026-12-05T10:00:00Z:<\/strong> Timeout: the address took too long to answer\./);
  assert.match(status, /The numbers below are from the last good read, at 2026-12-04T10:00:00Z\. · 2 failed reads in a row · Next read: at 2026-12-05T13:00:00Z/);
  assert.match(audience.tilesHtml(shop), /1,234<\/strong>[^]*Up 28%[^]*966 in the 7 days before/);
  assert.match(audience.tilesHtml(shop), /Last day read[^]*Sat, Dec 5: partial, up to the last good read/, 'a day gone by is not "today"');

  const panel = audience.projectHtml(shop);
  assert.match(panel, /<h2 id="aud-title"><a href="#project\/shop">Shop &lt;b&gt;<\/a><\/h2>/);
  assert.match(panel, /data-aud-refresh="shop"><span class="long">Refresh now<\/span><span class="short">Refresh<\/span>/, 'a short word on a phone');
  assert.match(panel, /href="https:\/\/example.com\/shop"[^>]*><span class="long">Open the site<\/span><span class="short">Site<\/span>/);
  assert.match(panel, /resource_id=https%3A%2F%2Fexample.com%2Fshop%2F/);
  assert.doesNotMatch(panel, /<img|<script|javascript:/, 'what the site sends is text, a script address never a link');
  assert.match(panel, /href="https:\/\/example.com\/shop\/%22%3E%3Cscript%3E"/);
  assert.match(panel, /href="https:\/\/example.org\/partner"/);
  assert.match(panel, /data-fold="audience:sections" aria-expanded="false"/);
  assert.match(panel, /Chiefmate reads each site every 3 hours, and at &quot;Refresh now&quot;\./);

  // A project's card on its At a glance: only with the setting, the failed read said in words.
  assert.match(audience.card('shop'), /href="#audience\/shop"[^]*1,234 visits in 7 days[^]*The last read failed/);
  assert.equal(audience.card('manual'), '');
  assert.equal(audience.card('gone'), '');
  // Without the setting: calm, with who fills it in.
  assert.match(audience.unsetHtml(audience.data.projects[1]), /This project has no audience setting\. When it has a site, the manager fills in its local settings/);
  assert.match(audience.compareHtml('shop', [shop], [audience.data.projects[1]]), /Without the setting: Manual\. The manager fills it in the local settings\./);
});

test('a long text on a phone shows "See more" only when it is cut', () => {
  const ui = { t: text => text, esc: s => String(s).replace(/"/g, '&quot;') };
  assert.match(clamped('plan:"1', 'a <b>text</b>', false, ui, 'secondary'), /^<span class="clamp secondary">a <b>text<\/b><\/span><button type="button" class="clamp-more" data-clamp="plan:&quot;1" aria-expanded="false" hidden>See more<\/button>$/);
  assert.match(clamped('x', 'text', true, ui), /class="clamp whole">text<\/span>.*aria-expanded="true">See less</);
  const text = (whole, scrollHeight) => ({ hidden: true, previousElementSibling: { classList: { contains: () => whole }, scrollHeight, clientHeight: 80 } });
  const [short, cut, opened] = [text(false, 80), text(false, 200), text(true, 80)];
  const strip = { dataset: {}, scrollLeft: 0, clientWidth: 300, scrollWidth: 500 };
  markMore({ querySelectorAll: s => (s === '[data-clamp]' ? [short, cut, opened] : [strip]) });
  assert.deepEqual([short.hidden, cut.hidden, opened.hidden, strip.dataset.more], [true, false, false, 'right']);
});

test('a box that scrolls sideways says on which side there is more', () => {
  const box = (scrollLeft, scrollWidth = 500) => moreOf({ scrollLeft, clientWidth: 300, scrollWidth });
  assert.deepEqual([box(0), box(100), box(200), box(0, 300), box(0, 303)], ['right', 'left right', 'left', '', '']);
});

test("a call's notification opens the app on that call, its answer ready; an answer being written is never drawn over", async () => {
  const calls = [{ id: 'a', run: 'r1' }, { id: 'b', run: 'r2' }, { id: 'c', run: 'r3' }];
  assert.equal(callKey(calls[1]), 'r2:b');
  assert.deepEqual(callsLayout(calls, false, 'r3:c'), { count: 3, shown: [calls[2]], more: 2 }, 'the call asked for shows in full, not the first');
  assert.deepEqual(callsLayout(calls, false, 'r9:z'), { count: 3, shown: [calls[0]], more: 2 }, 'a call gone meanwhile: the first');
  assert.deepEqual(callsLayout(calls, true, 'r3:c'), { count: 3, shown: calls, more: 0 }, 'every call when opened');
  assert.deepEqual(callsLayout([], false, 'r1:a'), { count: 0, shown: [], more: 0 });
  // The address the notification opens, read back by the app (and nothing else taken from it).
  assert.equal(callLink('r2:b'), '/?call=r2%3Ab#operations');
  assert.equal(callOfLink(new URL(callLink('2026-11-29-0905-designer:frete01'), 'https://phone.example').search), '2026-11-29-0905-designer:frete01');
  assert.equal(callOfLink('?call=all'), 'all', 'the notification that counts the rest opens every call');
  for (const search of ['', '?pair=123', '?call=', '?call=<b>x</b>', '?call=r1:a:b', null]) assert.equal(callOfLink(search), null, `not a call: ${search}`);
  // A field being written in: the drawing waits while the new content still has it; its call answered, it goes.
  const bar = '<div class="call-answer"><textarea data-reply="req:b" rows="1"></textarea></div>';
  assert.equal(keepsAnswer(bar, 'req:b'), true);
  assert.equal(keepsAnswer(bar.replace('req:b', 'req:c'), 'req:b'), false, 'another call answered in the bar: this field goes');
  assert.equal(keepsAnswer('<div>Nothing needs you now.</div>', 'req:b'), false);
  assert.equal(keepsAnswer(bar, null), false, 'nothing being written');
  assert.equal(keepsAnswer('<textarea data-reply="card:a&amp;b"></textarea>', 'card:a&b'), true, 'its key as the page escapes it');

  // The notification: its call and address; the Answer button only on the service worker's (the page's own refuses buttons).
  const shown = [];
  const registration = { showNotification: async (title, options) => shown.push(options) };
  const text = c => ({ title: `${c.id} is calling you`, body: c.what });
  const more = n => ({ title: 'Calling you', body: `${n} more` });
  const granted = { permission: 'granted' };
  assert.equal(await notifyCalls([{ id: 'b', run: 'r2', what: 'Do b' }], { Notification: granted, registration, text, more, answer: 'Responder' }), 1);
  assert.deepEqual(shown[0].data, { url: '/?call=r2%3Ab#operations', call: 'r2:b' });
  assert.deepEqual(shown[0].actions, [{ action: 'answer', title: 'Responder' }]);
  assert.equal(shown[0].requireInteraction, true);
  shown.length = 0;
  await notifyCalls(['a', 'b', 'c', 'd'].map(id => ({ id, run: 'r', what: id })), { Notification: granted, registration, text, more });
  assert.deepEqual(shown.map(o => o.data.call), ['r:a', 'r:b', 'all']);
  assert.deepEqual(shown[0].actions, [{ action: 'answer', title: 'Answer' }], 'the button in English by default');
  assert.equal(shown[2].actions, undefined, 'the one that counts the rest has no Answer: a tap opens every call');
  const made = [];
  const Page = Object.assign(function Page(title, options) { made.push(options); }, { permission: 'granted' });
  await notifyCalls([{ id: 'b', run: 'r2', what: 'Do b' }], { Notification: Page, registration: null, text, more });
  assert.equal(made[0].actions, undefined);
  assert.equal(made[0].data.call, 'r2:b');
});

test("the service worker: a tap on a call's notification opens the app on it; it caches nothing and answers no request", async () => {
  const handlers = {};
  const posted = [];
  let focused = 0;
  let opened = null;
  let windows = [];
  const client = url => ({ url, postMessage: message => posted.push(JSON.stringify(message)), focus: async () => (focused += 1) });
  const self = {
    location: { origin: 'https://phone.example' }, skipWaiting() {}, addEventListener: (type, fn) => (handlers[type] = fn),
    clients: { claim: async () => {}, matchAll: async () => windows, openWindow: async url => (opened = url) },
  };
  runInNewContext(readFileSync(new URL('../ui/sw.js', import.meta.url), 'utf8'), { self, URL });
  assert.deepEqual(Object.keys(handlers).sort(), ['activate', 'install', 'notificationclick'], 'no fetch: the app always comes from Chiefmate');
  const tap = async (data, action = '') => {
    let waited = null;
    let closed = false;
    handlers.notificationclick({ action, notification: { data, close: () => (closed = true) }, waitUntil: p => (waited = p) });
    await waited;
    return closed;
  };
  const data = { url: '/?call=r2%3Ab#operations', call: 'r2:b' };
  windows = [client('https://other.example/'), client('https://phone.example/#manager')];
  assert.equal(await tap(data, 'answer'), true, 'the notification closes');
  assert.deepEqual(posted, [JSON.stringify({ type: 'chiefmate-call', call: 'r2:b' })], 'the app already open is told which call (its Answer button as a tap)');
  assert.equal(focused, 1, 'and brought to the front');
  assert.equal(opened, null, 'no other window opens');
  windows = [];
  await tap(data);
  assert.equal(opened, 'https://phone.example/?call=r2%3Ab#operations', 'no app open: it opens on the call');
  await tap(undefined);
  assert.equal(opened, 'https://phone.example/', 'a notification of an older app: the app, as before');
  assert.equal(posted.length, 1);
});

test("a request's text keeps its lines, cut only past its limit", () => {
  assert.equal(clipLines('  One   line \r\n\r\n\r\n\r\nTwo\tlines  ', 100), 'One line\n\nTwo lines', 'spaces in a line and blank lines between paragraphs, at most one');
  assert.equal(clipLines('ab\ncd', 100), 'ab\ncd');
  assert.equal(clipLines('abcdef', 4), 'abc…');
  assert.equal(clipLines('ab   \ncd', 4), 'ab…', 'no space left before the mark');
  assert.equal(clipLines(null, 10), '');
});

test("the away summary keeps a long call to 500 characters on one line", () => {
  const call = { id: 'a', status: 'open', wait: true, what: 'A line of a long request.\n'.repeat(200).slice(0, 4000) };
  assert.equal(waitingLine([{ id: 'r1', title: 'T', project: 'p', status: 'running', requests: [call] }]).match(/still waiting\): (.*)\. Don't list them/)?.[1].length, 500);
});

// ---------- A crew member consulted in a live session (ui/consults.js): its card and the "@" list ----------

const consultUi = {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]),
  esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  md: s => `<p>${s}</p>`,
};
const madeCrew = [
  { key: 'nadia', id: 'nadia', name: 'Nádia', specialty: 'Finanças e preços' },
  { key: 'writer@shop', id: 'writer', name: 'Writer (Stories)', specialty: 'Textos da loja' },
  { key: 'jo', id: 'jo', name: 'Jo Lima', specialty: null },
  { key: 'jo2', id: 'jo2', name: 'Jo Prado', specialty: 'Fotos' },
];

test('Consult picker: "@" only at the start of the message, the crew by name, key or specialty', () => {
  assert.equal(mentionQuery('@'), '');
  assert.equal(mentionQuery('  @Na'), 'Na');
  assert.equal(mentionQuery('@Nádia o preço', 6), 'Nádia');
  assert.equal(mentionQuery('@Nádia o preço'), null); // past the name: the list closes
  assert.equal(mentionQuery('ask @Na'), null); // further on, "@" is plain text for the server
  assert.equal(mentionQuery(''), null);
  assert.deepEqual(crewMatches(madeCrew, '').map(c => c.key), ['nadia', 'writer@shop', 'jo', 'jo2']);
  assert.deepEqual(crewMatches(madeCrew, 'nad').map(c => c.key), ['nadia'], 'accents and case do not matter');
  assert.deepEqual(crewMatches(madeCrew, 'lim').map(c => c.key), ['jo'], 'any word of the name');
  assert.deepEqual(crewMatches(madeCrew, 'fot').map(c => c.key), ['jo2'], 'the specialty, after the names');
  assert.deepEqual(crewMatches(madeCrew, 'zz'), []);
  assert.deepEqual(crewMatches(madeCrew, 'red', 8, x => (x === 'Writer (Stories)' ? 'Redator' : x)).map(c => c.key), ['writer@shop'], 'the name as shown, translated');
  assert.equal(crewMatches(madeCrew, '', 2).length, 2);
  assert.equal(mentionLabel(madeCrew, madeCrew[0]), 'Nádia');
  assert.equal(mentionLabel(madeCrew, madeCrew[1]), 'Writer', 'the name before " ("');
  assert.equal(mentionLabel([...madeCrew, { key: 'nadia@x', id: 'n2', name: 'Nádia' }], madeCrew[0]), 'nadia', 'a shared name: the key');
});

test('Consult picker: Send says whom a message calls, as the server reads it', () => {
  assert.equal(mentionTarget(madeCrew, '@Nadia o frete cobre o custo?')?.key, 'nadia');
  assert.equal(mentionTarget(madeCrew, '@nádia, o frete?')?.key, 'nadia');
  assert.equal(mentionTarget(madeCrew, '@Writer: um título?')?.key, 'writer@shop');
  assert.equal(mentionTarget(madeCrew, '@writer@shop um título?')?.key, 'writer@shop');
  assert.equal(mentionTarget(madeCrew, '@Jo Prado as fotos?')?.key, 'jo2', 'the longest name that fits');
  assert.equal(mentionTarget(madeCrew, '@Jo as fotos?')?.key, 'jo', 'a first name two members share: only a key fits');
  assert.equal(mentionTarget(madeCrew.filter(c => c.key !== 'jo').concat({ key: 'j1', id: 'j1', name: 'Jo Lima' }), '@Jo as fotos?'), null, 'a first name two members share');
  assert.equal(mentionTarget(madeCrew, '@Nádia'), null, 'nothing asked: a message');
  assert.equal(mentionTarget(madeCrew, '@Nadiane oi'), null, 'a longer word is another name');
  assert.equal(mentionTarget(madeCrew, 'oi @Nádia o frete?'), null);
});

test('Consult picker: the list marks the one under the keys, says when no one fits', () => {
  const html = mentionListHtml(madeCrew.slice(0, 2), 1, { portrait: c => `<svg data-face="${c.key}"></svg>` }, consultUi);
  assert.match(html, /role="listbox"/);
  assert.equal([...html.matchAll(/role="option"/g)].length, 2);
  assert.match(html, /id="mention-1" data-mention="1" aria-selected="true"/);
  assert.match(html, /id="mention-0" data-mention="0" aria-selected="false"/);
  assert.match(html, /data-face="nadia"[^]*Nádia[^]*Finanças e preços/);
  const none = mentionListHtml([], 0, { portrait: () => '' }, consultUi);
  assert.doesNotMatch(none, /role="option"/);
  assert.match(none, /No one in the crew has that name: the message goes to the agent\./);
});

test('Consult card: thinking, answered, failed, a long answer folded, the owner\'s still to reach the agent', () => {
  const base = { consult: 'c1', agent: 'nadia', name: 'Nádia', specialty: 'Finanças', question: 'O frete cobre o custo?', by: 'owner', at: '2026-12-04T10:00:00Z' };
  const card = (e, o = {}) => consultCardHtml({ ...base, ...e }, { asker: 'You', agent: 'Claude Code', portrait: s => `<svg data-state="${s}"></svg>`, when: '10:00', since: '<span data-since></span>', ...o }, consultUi);
  const running = card({ status: 'running' });
  assert.match(running, /data-state="running"[^]*data-state="thinking"/);
  assert.match(running, /Nádia is thinking…/);
  assert.match(running, /You asked<\/span> O frete cobre o custo\?/);
  assert.match(running, /data-since/);
  assert.doesNotMatch(running, /data-consult-fold/);
  const done = card({ status: 'done', answer: 'Cobre: margem de 32%.' });
  assert.match(done, /data-state="done"[^]*data-state="still"[^]*Cobre: margem de 32%\./);
  assert.doesNotMatch(done, /data-consult-fold|folded/, 'a short answer shows whole');
  assert.match(done, /10:00/);
  const failed = card({ status: 'failed', error: 'Chiefmate restarted' });
  assert.match(failed, /data-state="failed"[^]*data-state="failed"[^]*Nádia could not answer: Chiefmate restarted/);
  assert.match(card({ status: 'failed' }), /could not answer: no answer came/);
  const long = 'Uma linha.\n'.repeat(12);
  assert.ok(isLong(long) && !isLong('curta'));
  const shut = card({ status: 'done', answer: long });
  assert.match(shut, /consult-answer folded/);
  assert.match(shut, /data-consult-fold="c1" aria-expanded="false"[^>]*>Show all</);
  assert.match(shut, /consult-ask one-line/);
  const open = card({ status: 'done', answer: long }, { open: true });
  assert.doesNotMatch(open, /consult-answer folded|one-line/);
  assert.match(open, /aria-expanded="true"[^>]*>Show less</);
  assert.match(card({ status: 'done', answer: 'ok', question: 'q'.repeat(300) }), /data-consult-fold/, 'a long question folds too');
  assert.match(card({ status: 'done', answer: 'ok', question: 'q'.repeat(120) }), /consult-ask" title/, 'a short answer: its question whole');
  assert.match(card({ status: 'done', answer: 'ok' }, { waits: true }), /Claude Code gets this answer with your next message\./);
  assert.doesNotMatch(card({ status: 'running' }, { waits: true }), /gets this answer/);
  assert.match(card({ status: 'done', answer: 'ok', by: 'agent' }, { asker: 'Claude Code' }), /Claude Code asked/);
  assert.doesNotMatch(card({ status: 'done', answer: '<b>x</b>', name: 'N<i>' }), /N<i>/, 'names escaped');
});

// ---------- What a live session asks (ui/asks.js): the compact band, its group and its folds ----------

const askUi = {
  t: (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]),
  esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
  facts: a => `<p class="facts-of-${a.id}">${a.what}</p>`,
};
const ask = (id, summary) => ({ id, kind: 'permission', what: `run ${id}`, ...(summary ? { explain: { summary } } : {}) });
const toggles = html => [...html.matchAll(/data-ask-fold="([^"]+)" aria-expanded="(true|false)"/g)].map(m => [m[1], m[2] === 'true']);

test('Asks band: one ask is one line, its details folded until opened and folded again', () => {
  const one = [ask('a1', 'Delete the build folder')];
  let folds = newFolds('s1');
  let html = asksHtml(one, folds, askUi);
  assert.equal(asksLayout(one, folds).grouped, false);
  assert.match(html, /Needs you/);
  assert.match(html, /Delete the build folder/);
  assert.match(html, /data-live-allow="a1"/);
  assert.match(html, /data-live-refuse="a1"/);
  assert.deepEqual(toggles(html), [['a1', false]]);
  assert.doesNotMatch(html, /facts-of-a1/);
  folds = toggleFold(folds, 'a1');
  html = asksHtml(one, folds, askUi);
  assert.deepEqual(toggles(html), [['a1', true]]);
  assert.match(html, /<div class="ask-details" id="ask-a1"><p class="facts-of-a1">/);
  folds = toggleFold(folds, 'a1');
  assert.deepEqual(toggles(asksHtml(one, folds, askUi)), [['a1', false]]);
  assert.equal(asksHtml([], folds, askUi), '');
});

test('Asks band: from two asks, one line with their number, unfolded into the lines and folded back', () => {
  const two = [ask('a1', 'Delete the build folder'), ask('a2')];
  let folds = newFolds('s1');
  let html = asksHtml(two, folds, askUi);
  assert.equal(GROUP_FROM, 2);
  assert.deepEqual(asksLayout(two, folds), { grouped: true, expanded: false, count: 2, rows: [] });
  assert.match(html, /2 permissions asked/);
  assert.deepEqual(toggles(html), [['band', false]]);
  assert.doesNotMatch(html, /data-live-allow/);
  folds = toggleFold(folds, 'band');
  html = asksHtml(two, folds, askUi);
  assert.deepEqual(toggles(html), [['band', true], ['a1', false], ['a2', false]]);
  assert.match(html, /The agent asks to: run a2/);
  assert.equal((html.match(/data-live-allow=/g) ?? []).length, 2);
  assert.equal((html.match(/Needs you/g) ?? []).length, 1, 'the label shows once, on the group line');
  folds = toggleFold(folds, 'a2');
  assert.deepEqual(toggles(asksHtml(two, folds, askUi)), [['band', true], ['a1', false], ['a2', true]]);
  folds = toggleFold(folds, 'band');
  html = asksHtml(two, folds, askUi);
  assert.deepEqual(toggles(html), [['band', false]]);
  assert.doesNotMatch(html, /facts-of-a2/);
});

test("Asks band: the folds don't change in place, and what was answered is forgotten", () => {
  const folds = newFolds('s1');
  const opened = toggleFold(toggleFold(folds, 'a1'), 'a2');
  assert.deepEqual(folds, { session: 's1', band: false, open: [] });
  assert.deepEqual(opened.open, ['a1', 'a2']);
  assert.deepEqual(keepFolds(opened, [ask('a2')]).open, ['a2']);
  const group = toggleFold(folds, 'band');
  assert.equal(keepFolds(group, [ask('a1')]).band, true, 'the group stays open while asks remain');
  assert.equal(keepFolds(group, []).band, false, 'once all are answered, the next ones come folded');
  assert.match(asksHtml([ask('<x>', 'a "quoted" <b>')], folds, askUi), /data-ask-fold="&lt;x>"[^]*a &quot;quoted&quot; &lt;b>/);
});

test('effort: each level from its place, the project only, the history and the run report', () => {
  const config = {
    owner: 'Someone', crew: { writer: { effort: 'medium' } },
    projects: { demo: { name: 'Demo', effort: { generalist: 'low', manager: 'xhigh' } }, own: { name: 'Own', crew: { editor: { agent: 'writer', effort: 'high' } }, lead: { name: 'Lead' } } },
  };
  const agents = loadAgents(config);
  assert.equal(agents.writer.effort, 'medium');
  assert.equal(effortSource(config, null, agents.writer), 'installation');
  assert.equal(effortSource(config, null, agents.generalist), 'agent');
  const demo = projectCrew(config, 'demo', agents);
  assert.equal(demo.generalist.effort, 'low');
  assert.equal(demo.manager.effort, 'xhigh', "the manager's reviews of the project's runs");
  assert.equal(effortSource(config, 'demo', demo.generalist), 'project');
  assert.equal(projectCrew(config, 'own', agents).editor.effort, 'high');
  assert.equal(effortSource(config, 'own', projectCrew(config, 'own', agents).editor), 'member');
  assert.equal(agents.generalist.effort, loadAgents({ owner: 'x' }).generalist.effort, 'a project never changes the general crew');
  assert.equal(parseEffort('MAX'), 'max');
  assert.equal(parseEffort('padrão'), 'default');
  assert.equal(parseEffort('huge'), null);

  const file = path.join(temp, 'effort-history.jsonl');
  let saved = null;
  const save = c => { saved = c; };
  const one = setEffort({ member: 'generalist', level: 'max', project: 'demo', config, save, file, by: 'manager' });
  assert.deepEqual([one.from, one.to, one.changed, one.by], ['low', 'max', true, 'manager']);
  assert.equal(saved.projects.demo.effort.generalist, 'max');
  assert.equal(config.projects.demo.effort.generalist, 'low', 'the settings given are not changed in place');
  const same = setEffort({ member: 'writer', level: 'medium', config, save: () => assert.fail('saved with no change'), file });
  assert.equal(same.changed, false);
  const back = setEffort({ member: 'writer', level: 'default', config, save, file });
  assert.equal(back.to, loadAgents({ owner: 'x' }).writer.effort ?? null, "back to the agent's own");
  assert.equal(saved.crew.writer, undefined, 'an empty crew setting is removed');
  const chat = setEffort({ member: 'manager', level: 'low', chat: true, config, save, file });
  assert.equal(saved.crew.manager.chat_effort, 'low');
  assert.ok(chat.changed);
  assert.throws(() => setEffort({ member: 'writer', level: 'low', chat: true, config, save, file }), /conversation/);
  assert.throws(() => setEffort({ member: 'nobody', level: 'low', config, save, file }), /Unknown agent/);
  assert.throws(() => setEffort({ member: 'writer', level: 'huge', config, save, file }), /Unknown effort/);
  assert.throws(() => setEffort({ member: 'writer', level: 'low', project: 'nope', config, save, file }), /Unknown project/);

  const all = effortHistory({ file });
  assert.equal(all.length, 3);
  assert.equal(effortHistory({ project: 'own', file }).length, 2, "another project's change is not this project's");
  assert.equal(runEffortChanges({ project: 'demo', started: '2000-01-01T00:00:00Z' }, file).length, 3);
  assert.equal(runEffortChanges({ project: 'demo', started: '2000-01-01T00:00:00Z', ended: '2000-01-02T00:00:00Z' }, file).length, 0);
  assert.match(effortChangeLine(one), /manager: generalist in demo, low → max$/);

  // A step records the level its tool was given: Codex has no max and runs at its own default.
  assert.deepEqual([toolEffort('claude', 'max'), toolEffort('claude', undefined), toolEffort('codex', 'max'), toolEffort('codex', 'xhigh'), toolEffort('grok', 'max')], ['max', null, null, 'xhigh', 'xhigh']);
});

// The agents as entities (src/agents.mjs): made-up settings, nothing written outside the temporary folder.
const agentsConfig = () => ({
  owner: 'Someone', language: 'en', crew: { promoter: { status: 'inactive' } },
  projects: { site: { name: 'Site' }, shop: { name: 'Shop', crew: { generalist: { name: 'Shop dev' }, curator: {} } }, blog: { name: 'Blog', crew: ['writer'] } },
  agents: {
    ana: { name: 'Ana', base: 'designer', projects: ['site', 'shop'], specialty: 'Accessible front end', instructions: 'Check the contrast.', rank: 'senior', status: 'active', effort: 'xhigh' },
    old: { name: 'Old', base: 'writer', projects: ['site'], status: 'inactive' },
    writer: { name: 'Taken', base: 'writer', projects: ['site'] },
  },
});

test("portraits: a bad look is safe, an agent's look reaches the app and never the prompt, and no two ids share a face", () => {
  const bad = [null, 'x', 7, [], { kit: '<script>', head: 'url(#x)', color: '"/><script>', features: 'constructor' }, { kit: '__proto__', color: 'red', head: {}, features: ['soft'] }];
  for (const look of bad) {
    const svg = face({ id: 'ana', look, color: '"><script>', face: 'constructor' }, 'working', 72, 'A "quoted" <name>');
    assert.ok(!/<script|url\(#x|undefined|NaN|"\/>/.test(svg.replace(/<\/?[a-z][^>]*>/g, '')), 'nothing of a bad look enters the drawing');
    assert.ok(!/<script|url\(#x|undefined|NaN|red;/.test(svg), 'nothing of a bad look enters the drawing');
    assert.match(svg, /aria-label="A &quot;quoted&quot; &lt;name&gt;"/);
    assert.equal(face({ id: 'ana', look }, 'idle', 30), face({ id: 'ana' }, 'idle', 30), 'what is missing comes from the id');
  }
  assert.match(face(undefined, 'nonsense', 30), /data-s="idle"/);
  let all = '';
  for (const kit of KINDS.kit) for (const head of KINDS.head) for (const features of ['strong', 'soft', undefined]) for (const size of [20, 30, 88]) all += face({ id: 'z', look: { kit, head, features, color: '#123456' } }, 'planning', size);
  assert.ok(!/undefined|NaN/.test(all), 'every kind draws');
  assert.ok(!/ id="/.test(all), 'a portrait has no id of its own to collide with another');
  assert.equal(new Set(Array.from({ length: 200 }, (_, i) => face({ id: `agent-${i}` }, 'still', 30).replace(/ data-k="[^"]*"|--d:[^;"]*/g, ''))).size, 200, 'no two ids draw the same portrait');
  assert.notEqual(face({ id: 'generalist', seed: 'generalist@site' }), face({ id: 'generalist', seed: 'generalist@shop' }));
  const states = ['idle', 'queued', 'working', 'reviewing', 'thinking', 'planning', 'waiting', 'done', 'failed', 'offline'];
  assert.equal(new Set(states.map(s => face({ id: 'ana' }, s, 72).replace(/ data-s="\w+"/, ''))).size, states.length, 'each state has its own mouth');
  assert.ok(states.every(s => face({ id: 'ana' }, s, 30).includes(`data-s="${s}"`)), 'each state reaches the drawing, for its pose, sign and frame');

  // Gender is never drawn from the id: undeclared features are neutral; declared ones are respected
  for (let i = 0; i < 300; i++) assert.equal(lookOf(null, `agent-${i}`).features, 'neutral');
  assert.ok(!Array.from({ length: 300 }, (_, i) => lookOf({ head: 'oval' }, `x-${i}`).kit).some(k => k === 'butler' || k === 'scholar' || k === 'pen'), 'nor hinted at by a kit with a moustache or a beard plate');
  assert.deepEqual(['strong', 'soft'].map(features => lookOf({ features }, 'ana').features), ['strong', 'soft']);
  const shell = 'M48 16C25 16 20 32 21 49';
  assert.ok(face({ id: 'ana', look: { features: 'soft', kit: 'none' } }, 'idle', 30).includes(shell), 'soft features frame the head');
  assert.ok(![undefined, 'strong'].some(features => face({ id: 'ana', look: { features, kit: 'none' } }, 'idle', 30).includes(shell)), 'neutral and strong ones do not');
  assert.deepEqual(lookOf({ features: 'strong', head: 'long', kit: 'butler', color: '#C3CCD8' }, 'a'), { features: 'strong', head: 'long', kit: 'butler', color: '#c3ccd8' });
  assert.equal(lookOf({}, 'a', 'hardhat', '#9aa5b4').kit, 'hardhat', "the role's accessory gives the kit a look leaves out");
  assert.equal(lookOf({}, 'a', null, '#9aa5b4').color, '#9aa5b4', "and the agent's color, its color");

  // A list drawn again keeps each portrait's movement, and one whose state changed starts from the state it had
  const node = (k, s) => ({ dataset: { k, s }, style: { setProperty(name, v) { this[name] = v; } }, querySelectorAll: () => [] });
  const old = [node('ana|30', 'working'), node('ana|30', 'idle'), node('max|30', 'idle')];
  const fresh = [node('ana|30', 'working'), node('ana|30', 'done'), node('max|30', 'idle'), node('teo|30', 'idle')];
  const before = faceStates({ querySelectorAll: () => old });
  const frames = [];
  globalThis.requestAnimationFrame = f => frames.push(f);
  try {
    keepFaces({ querySelectorAll: () => fresh }, before, 12500);
    assert.deepEqual(fresh.map(x => [x.dataset.s, x.style['--t']]), [['working', '12.5s'], ['idle', '12.5s'], ['idle', '12.5s'], ['idle', '12.5s']]);
    assert.equal(frames.length, 1, 'the new state comes a frame later, so the passage is seen');
  } finally { delete globalThis.requestAnimationFrame; }

  const config = agentsConfig();
  const look = { kit: 'scarf', color: '#123456' };
  config.projects.shop.crew.generalist = { ...config.projects.shop.crew.generalist, look };
  config.agents.ana.look = { kit: 'tie' };
  config.projects.shop.lead = { look: { kit: 'visor' } };
  const shop = projectCrew(config, 'shop');
  assert.deepEqual([shop.generalist.look, shop.ana.look, shop.lead.look], [look, { kit: 'tie' }, { kit: 'visor' }]);
  assert.equal(shop.curator.look, undefined, "a member never takes its base's look");
  for (const m of Object.values(shop)) assert.ok(!/123456|"kit"|scarf/.test(m.instructions + JSON.stringify(m.instructionParts)), 'the look stays out of the prompt');
  assert.ok(Object.values(loadAgents({})).every(a => KINDS.kit.includes(a.look?.kit) && KINDS.features.includes(a.look?.features) && !a.instructions.includes('"kit"')), "every base agent's file gives its look, with its features declared");
  const view = agentsView({ config, runs: [], records: [], defects: [], questions: [] }).list;
  const seen = key => view.find(a => a.key === key);
  assert.deepEqual([seen('generalist@shop').look, seen('generalist@shop').seed, seen('ana').seed], [look, 'generalist@shop', 'ana']);
  assert.deepEqual([shop.lead, shop.generalist, shop.ana].map(faceSeed), ['lead@shop', 'generalist@shop', 'ana'], 'the seed the app gets in the crews (src/server.mjs)');
});

test('agents: the settings\' agents join their projects\' crews, the roles and the projects\' crews are agents too', () => {
  const config = agentsConfig();
  const list = roster(config);
  const kinds = Object.fromEntries(list.map(a => [a.key, a.kind]));
  assert.deepEqual([kinds.generalist, kinds['generalist@shop'], kinds['writer@blog'], kinds.ana], ['role', 'member', 'member', 'agent']);
  assert.ok(!kinds.manager && !kinds.lead, 'the manager and the team leads are not among the agents');
  assert.equal(list.filter(a => a.key === 'writer').length, 1, "an agent of the settings never takes a role's id");
  assert.deepEqual(list.find(a => a.key === 'generalist').projects, ['site'], 'a role works in the projects without a crew of their own');
  assert.equal(list.find(a => a.key === 'promoter').status, 'inactive');
  assert.equal(list.find(a => a.key === 'ana').rank, 'senior');
  assert.equal(list.find(a => a.key === 'generalist').rank, 'mid', 'the rank by default');
  // A base agent's status and rank are its own: a project's member or team lead based on it keeps its own.
  const based = { ...agentsConfig(), crew: { generalist: { status: 'inactive', rank: 'senior' } } };
  based.projects.shop.lead = { agent: 'generalist' };
  assert.ok(projectCrew(based, 'shop').generalist && projectCrew(based, 'shop').lead && !projectCrew(based, 'site').generalist, 'a base agent deactivated leaves the members and leads based on it at work');
  assert.equal(roster(based).find(a => a.key === 'generalist@shop').rank, 'mid', "a member never takes its base's rank");

  const site = projectCrew(config, 'site');
  assert.ok(site.ana && site.generalist && !site.promoter && !site.old, 'an inactive agent takes no new work');
  assert.ok(projectCrew(config, 'site', undefined, { inactive: true }).old, 'a run already queued still finds it');
  assert.deepEqual(Object.keys(projectCrew(config, 'shop')).sort(), ['ana', 'curator', 'generalist', 'manager']);
  assert.match(site.ana.instructions, /In this crew you are Ana \(`ana`\)[\s\S]*Your specialty: Accessible front end\.[\s\S]*Your rank: senior\.[\s\S]*## Your own instructions\n\nCheck the contrast\./);
  assert.deepEqual([site.ana.base, site.ana.effort, site.ana.role], ['designer', 'xhigh', 'Accessible front end']);
  assert.equal(effortSource(config, null, explicitAgent(config, 'ana')), 'member');

  assert.deepEqual([agentKey(config, 'shop', 'generalist'), agentKey(config, 'site', 'generalist'), agentKey(config, 'shop', 'ana'), agentKey(config, 'site', 'manager')], ['generalist@shop', 'generalist', 'ana', null]);
  assert.equal(findAgent(config, 'generalist', 'shop').key, 'generalist@shop');
  assert.equal(findAgent(config, 'Shop dev').key, 'generalist@shop', 'a name only one agent has');
  assert.equal(memberId('generalist@shop', 'shop'), 'generalist');
  assert.equal(memberId('generalist@shop', 'site'), 'generalist@shop', "another project's key is not this project's member");
});

test('agents: hired, adjusted and deactivated by the owner; the manager adjusts but never hires, deactivates or ranks', () => {
  let config = agentsConfig();
  const save = c => { config = c; };
  const file = path.join(temp, 'agents-history.jsonl');
  const effortFile = path.join(temp, 'agents-effort.jsonl');
  const hired = changeAgent({ action: 'add', key: 'leo', fields: { base: 'writer', projects: 'blog,site', specialty: 'Long reads' } }, { config, save, file });
  assert.equal(hired.agent, 'leo');
  assert.deepEqual([config.agents.leo.name, config.agents.leo.rank, config.agents.leo.status, config.agents.leo.projects], ['Leo', 'junior', 'active', ['blog', 'site']]);
  assert.match(config.agents.leo.hired_at, /^\d{4}-\d{2}-\d{2}$/);
  assert.throws(() => changeAgent({ action: 'add', key: 'leo', fields: { base: 'writer' } }, { config, save, file }), /already an agent/);
  assert.throws(() => changeAgent({ action: 'add', key: 'designer', fields: { base: 'writer' } }, { config, save, file }), /base agent/);
  assert.throws(() => changeAgent({ action: 'add', key: 'Bad Id', fields: { base: 'writer' } }, { config, save, file }), /id has 2 to 32/);
  assert.throws(() => changeAgent({ action: 'add', key: 'zed', fields: {} }, { config, save, file }), /based on/);
  assert.throws(() => changeAgent({ action: 'add', key: 'zed', fields: { base: 'manager' } }, { config, save, file }), /base must be/);
  assert.throws(() => changeAgent({ action: 'add', key: 'zed', fields: { base: 'writer', projects: 'nope' } }, { config, save, file }), /Unknown project/);

  const set = changeAgent({ action: 'set', key: 'leo', fields: { specialty: 'Short reads', effort: 'max', model: 'default' }, by: 'manager' }, { config, save, file, effortFile });
  assert.deepEqual(Object.keys(set.changes).sort(), ['effort', 'specialty']);
  assert.deepEqual([config.agents.leo.specialty, config.agents.leo.effort], ['Short reads', 'max']);
  assert.equal(effortHistory({ file: effortFile }).at(-1).member, 'leo', 'the effort goes through its own history');
  assert.throws(() => changeAgent({ action: 'set', key: 'leo', fields: { rank: 'senior' }, by: 'manager' }, { config, save, file }), /owner's/);
  assert.throws(() => changeAgent({ action: 'deactivate', key: 'leo', by: 'manager' }, { config, save, file }), /owner's/);
  assert.throws(() => changeAgent({ action: 'add', key: 'zed', fields: { base: 'writer' }, by: 'manager' }, { config, save, file }), /owner's/);
  assert.throws(() => changeAgent({ action: 'set', key: 'generalist', fields: { projects: 'site' } }, { config, save, file }), /general crew/);

  // A project's crew written as a list becomes the same crew as an object, so its member keeps settings of its own.
  changeAgent({ action: 'set', key: 'writer@blog', fields: { name: 'Blog writer', instructions: 'Short paragraphs.' } }, { config, save, file });
  assert.deepEqual(config.projects.blog.crew, { writer: { name: 'Blog writer', extra_instructions: 'Short paragraphs.' } });
  changeAgent({ action: 'deactivate', key: 'curator@shop' }, { config, save, file });
  assert.equal(config.projects.shop.crew.curator.status, 'inactive');
  assert.ok(!projectCrew(config, 'shop').curator);
  changeAgent({ action: 'activate', key: 'curator@shop' }, { config, save, file });
  assert.equal(config.projects.shop.crew.curator.status, undefined, 'active is the default: no setting is left');
  changeAgent({ action: 'activate', key: 'promoter' }, { config, save, file });
  assert.equal(config.crew.promoter, undefined, "an empty setting of the general crew's agent is removed");

  const history = agentHistory({ file });
  assert.ok(history.length >= 5 && history.every(e => e.at && e.by && e.agent && e.action));
  assert.equal(agentHistory({ agent: 'leo', file }).length, 2);
  assert.deepEqual(agentSettings(config, 'writer@blog').settings.instructions, 'Short paragraphs.');
});

test("agents: each one's record from every crew step, the corrections member by member, and what the rank suggests", () => {
  const config = agentsConfig();
  const run = (id, steps, report, extra = {}) => ({
    id, project: 'shop', kind: 'task', title: `Task ${id}`, status: 'done', updated: id, checks: [{ command: 'npm test', ok: true }], steps,
    review: { agent: 'manager', status: 'done', report }, ...extra,
  });
  const two = run('r1', [{ agent: 'generalist', status: 'done', durationMs: 60000, ended: '2026-11-01T10:00:00Z' }, { agent: 'ana', status: 'done', durationMs: 180000, ended: '2026-11-01T11:00:00Z' }, { agent: 'lead', role: 'review', status: 'done' }],
    '## Verdict\nCorrections: Shop dev: none; ana: two images without alt text\nApprove.');
  const records = stepRecords(two, [], { who: id => agentKey(config, 'shop', id), names: { generalist: 'Shop dev', ana: 'Ana' } });
  assert.deepEqual(records.map(r => [r.who, r.corrected, r.note, r.tool, r.v]), [['generalist@shop', false, '', 'claude', 2], ['ana', true, 'two images without alt text', 'claude', 2]], 'the team lead is not recorded');
  assert.deepEqual(namedCorrections('README: a typo', { generalist: null }), new Map(), 'a word that names no member is about the whole work');
  assert.deepEqual(stepRecords(two, [], { only: s => s.agent === 'ana' }).map(r => r.agent), ['ana'], 'only the steps not recorded yet');
  assert.deepEqual(qualityRecords(two), [], 'how each tool does keeps only the steps on Codex or Grok');
  const onlyAna = { ...two, review: { status: 'done', report: 'Corrections: ana: two images without alt text' } };
  assert.deepEqual(stepRecords(onlyAna, [], { names: { generalist: 'Shop dev', ana: 'Ana' }, only: s => s.agent === 'generalist' }).map(r => r.corrected), [false], 'a member recorded before may be named: the others were not corrected');
  // In a failed run only the step that failed is recorded: the steps done wait for its end, after a retry or resume.
  const broke = run('r2', [{ agent: 'generalist', status: 'done' }, { agent: 'ana', status: 'failed' }], '', { status: 'failed', review: null });
  assert.deepEqual(stepRecords(broke).map(r => [r.agent, r.status]), [['ana', 'failed']]);

  // The register's records cover their run; a run that ended before is read from itself, never twice.
  const older = run('r0', [{ agent: 'ana', status: 'failed', durationMs: 30000, ended: '2026-10-01T10:00:00Z' }], 'Corrections: none', { status: 'failed' });
  const all = agentRecords({ config, runs: [two, older], records: records.map(r => ({ ...r })) });
  assert.equal(all.filter(r => r.run === 'r1').length, 2);
  assert.deepEqual(all.filter(r => r.run === 'r0').map(r => [r.who, r.status]), [['ana', 'failed']]);
  const ana = agentPerformance(all.filter(r => r.who === 'ana'), 1);
  assert.deepEqual([ana.all.count, ana.all.clean, ana.all.corrected, ana.all.failed, ana.defects, ana.all.last], [2, 0, 1, 1, 1, '2026-11-01T11:00:00Z']);
  assert.equal(ana.latest[0].run, 'r1', 'the latest first');

  assert.deepEqual(rankAdvice('mid', { count: 12, clean: 11, failed: 0 }), { move: 'promote', to: 'senior', count: 12, clean: 11, failed: 0 });
  assert.equal(rankAdvice('mid', { count: 9, clean: 9, failed: 0 }), null, 'too few tasks to tell');
  assert.equal(rankAdvice('senior', { count: 6, clean: 2, failed: 0 }).move, 'demote');
  assert.equal(rankAdvice('senior', { count: 4, clean: 0, failed: 4 }), null, 'never demoted on too few tasks');
  assert.equal(rankAdvice('lead', { count: 30, clean: 30, failed: 0 }), null, 'no rank above team lead');
  assert.equal(rankAdvice('junior', { count: 9, clean: 1, failed: 5 }), null, 'no rank below junior');

  const view = agentsView({ config, runs: [two, older], records: [], defects: [], questions: [] });
  const shopDev = view.list.find(a => a.key === 'generalist@shop');
  assert.deepEqual([shopDev.record.all.count, shopDev.record.all.clean, shopDev.kind, shopDev.name], [1, 1, 'member', 'Shop dev']);
  const lines = teamLines(config, view).join('\n');
  assert.match(lines, /General crew, in site: .*Generalist \[generalist\]/);
  assert.match(lines, /Project shop \(only these take its tasks\): Shop dev \[generalist@shop\]/);
  assert.match(lines, /Inactive, taking no new work: .*Promoter \[promoter\]/);
});

test('agents: only a real error the review fixed counts against the record, never a retouch', () => {
  // An older line is read by its words; what they can't tell stays a correction, marked unclear.
  for (const [kind, said] of [
    ['none', 'none'], ['none', 'none (reworded a heading)'], ['none', 'No fixes needed'], ['none', 'nenhuma (troquei uma palavra)'],
    ['none', 'No real errors; reworded a heading'], ['none', 'no bugs found'], ['none', 'No factual errors'], ['none', 'No: the work was right'], ['error', 'no error handling for the empty file'],
    ['error', 'missing alt text on two images (minor)'], ['error', 'did not implement item 386'],
    ['error', 'no source for the date'], ['error', 'the price was wrong'], ['error', 'a check failed'], ['error', 'fixed a typo and a broken link'],
    ['retouch', 'reworded two labels'], ['retouch', 'added an optional caveat'], ['retouch', 'formatting of the table'], ['retouch', 'troquei uma palavra'],
    [null, 'two images without alt text'], [null, 'Chiefmate: manager review'],
  ]) assert.equal(fixKindOf(said), kind, said);
  const run = (report, extra = {}) => ({
    id: 'r', project: 'shop', kind: 'task', title: 'Task', status: 'done', checks: [],
    steps: [{ agent: 'generalist', status: 'done' }, { agent: 'ana', status: 'done' }], review: { agent: 'manager', status: 'done', report }, ...extra,
  });
  const read = (r, commits = []) => stepRecords(r, commits).map(x => [x.agent, x.corrected, x.note, !!x.split, !!x.unclear]);
  assert.deepEqual(read(run('Corrections: generalist: reworded two labels; ana: the price was wrong')),
    [['generalist', false, '', false, false], ['ana', true, 'the price was wrong', false, false]], 'an older line, member by member');
  assert.deepEqual(read(run('Corrections: none (added an optional caveat)'), ['Chiefmate: manager review']),
    [['generalist', false, '', false, false], ['ana', false, '', false, false]], '"none" with a comment never counts, even with commits');
  assert.deepEqual(read(run('Approve.'), ['Chiefmate: manager review'])[0], ['generalist', true, 'Chiefmate: manager review', false, true], 'commits with no line: unclear, still corrected');
  assert.deepEqual(read(run('Approve.'), ['Reword the intro'])[0], ['generalist', false, '', false, false], 'commits that only polish');
  // The line asked now: the review sorted the fixes itself.
  assert.equal(retouchLine('Corrections: none\n**Retouches:** a word'), 'a word');
  assert.deepEqual(read(run('Corrections: ana: a style choice\nRetouches: generalist: reworded two labels')),
    [['generalist', false, '', true, false], ['ana', true, 'a style choice', true, false]], 'what the review calls a correction counts');
  assert.deepEqual(read(run('Corrections: none\nRetouches: generalist: reworded two labels'), ['Chiefmate: manager review']).map(x => x[1]), [false, false]);
  assert.deepEqual(read(run('Retouches: a word'), ['Chiefmate: manager review'])[0], ['generalist', true, 'Chiefmate: manager review', false, true], 'only a Retouches line: an older review, not an error');
  assert.deepEqual(rereadRecords([{ run: 'r', agent: 'ana', status: 'done', run_status: 'done', corrected: true, note: 'x' }, { run: 'r', agent: 'generalist', status: 'done', run_status: 'done', corrected: true, note: 'x' }],
    [run('Corrections: Ana: wrong date; Bruno: none')], () => ({ ana: 'Ana', generalist: 'Bruno' })).map(x => x.corrected), [true, false], 'a line by name, reread with the names');
  // A delegated review: the lead gives each fix its kind; an older fix is read by its words.
  const delegated = fixes => read(run('', { review: { agent: 'manager', delegated: true, status: 'pending' }, steps: [{ agent: 'generalist', status: 'done' }, ...fixes] }))[0].slice(1);
  assert.deepEqual(delegated([{ agent: 'generalist', status: 'done', fix: 1, part: 'Wrong total', fixKind: 'retouch' }]), [false, '', true, false]);
  assert.deepEqual(delegated([{ agent: 'generalist', status: 'done', fix: 1, part: 'Align the logo', fixKind: 'error' }]), [true, 'Align the logo', true, false]);
  assert.deepEqual(delegated([{ agent: 'generalist', status: 'done', fix: 1, part: 'Reword the heading' }]), [false, '', false, false]);
  assert.deepEqual(delegated([{ agent: 'generalist', status: 'done', fix: 1, part: 'Add the missing test' }]), [true, 'Add the missing test', false, false]);

  // The register's older records: from their run when it is there, else from their note.
  const kept = { run: 'gone', agent: 'ana', status: 'done', run_status: 'done', corrected: true };
  const again = rereadRecords([
    { ...kept, note: 'reworded a label' }, { ...kept, note: 'the link was broken' }, { ...kept, note: 'Chiefmate: manager review' },
    { ...kept, note: 'a word', split: true }, { ...kept, run: 'r', agent: 'generalist', note: 'Chiefmate: manager review' }, { ...kept, corrected: null, note: '' },
  ], [run('Corrections: none', { review: { status: 'done', report: 'Corrections: none', commits: ['Chiefmate: manager review'] } })]);
  assert.deepEqual(again.map(x => [x.corrected, !!x.unclear]), [[false, false], [true, false], [true, true], [true, false], [false, false], [null, false]]);
  const sum = sumRecords(again);
  assert.deepEqual([sum.count, sum.clean, sum.corrected, sum.unclear], [6, 3, 3, 1]);
});

test("agents: the memory stays the agent's in each project, within its ceiling; a rank is the manager's proposal and the owner's answer", () => {
  assert.deepEqual(takeAgentMemory('Report.\n\n~~~agent-memory\n- the owner likes short PRs\n~~~\n'), { memory: '- the owner likes short PRs', report: 'Report.' });
  assert.deepEqual(takeAgentMemory('No block here.'), { memory: null, report: 'No block here.' });
  const long = trimMemory(Array.from({ length: 400 }, (_, i) => `- lesson ${i}`).join('\n'), 1000);
  assert.ok(long.trimmed && long.text.length <= 1000 && long.text.startsWith('- lesson 0\n') && /cut at 1000 characters/.test(long.text), 'only the start is kept, with a note');
  assert.deepEqual(trimMemory('- short'), { text: '- short', trimmed: false });
  assert.notEqual(agentMemoryFile('ana', 'site'), agentMemoryFile('ana', 'shop'), "one file per project: never another project's");
  assert.ok(agentMemoryFile('generalist@shop', 'shop').includes(path.join('agents', 'generalist@shop', 'memory', 'shop.md')));
  const lines = agentMemoryLines({ memory: '', name: 'Ana', projectName: 'Site' }).join('\n');
  assert.match(lines, /~~~agent-memory[\s\S]*Never secrets/);

  let config = agentsConfig();
  const save = c => { config = c; };
  const file = path.join(temp, 'agents-rank.jsonl');
  const ana = findAgent(config, 'ana');
  const card = rankProposal(ana, 'lead', 'Leads the front end well.', { stats: { count: 20, clean: 19, failed: 0 } });
  assert.deepEqual([card.rank.from, card.rank.to, card.options.length, card.level, card.project], ['senior', 'lead', 2, 2, null]);
  assert.match(card.question, /Promote Ana from Senior to Team lead\?/);
  assert.match(card.context, /19 of the latest 20/);
  assert.throws(() => rankProposal(ana, 'senior', 'Why not.'), /already/);
  assert.throws(() => rankProposal(ana, 'boss', 'Why not.'), /Unknown rank/);
  assert.throws(() => rankProposal(ana, 'lead', ''), /Say why/);
  assert.throws(() => rankProposal(ana, 'lead', 'Again.', { open: [{ id: 4, status: 'open', rank: { agent: 'ana' } }] }), /question #4/);
  assert.throws(() => rankProposal(findAgent(config, 'old'), 'mid', 'Back.'), /inactive/);
  const kept = settleRank({ id: 7, status: 'answered', answer: card.options[1], options: card.options, rank: card.rank }, { config, save, file });
  assert.equal(kept.applied, false);
  assert.equal(config.agents.ana.rank, 'senior');
  const applied = settleRank({ id: 8, status: 'answered', answer: card.options[0], options: card.options, rank: card.rank }, { config, save, file });
  assert.equal(applied.applied, true);
  assert.equal(config.agents.ana.rank, 'lead');
  assert.deepEqual(agentHistory({ agent: 'ana', file }).map(e => [e.action, e.proposal]), [['rank-kept', 7], ['set', 8]]);
});

test("the settings' backup: a redacted copy in backup_dir, the full one only on this computer", () => {
  const config = {
    owner: 'Someone', port: 4747, default_model: 'claude-opus-5-5',
    backup_dir: path.join(temp, 'backup', 'repo'),
    projects: {
      demo: {
        name: 'Demo', repository: 'https://github.com/someone/demo.git', main_branch: 'main', checks: ['npm test'], sensitive: true,
        about: 'Family budget kept by Jane Roe', notes: 'Pays R$ 1.234,56 a month; write to jane.roe@example.com',
        agent_notes: { writer: 'Call Jane at (51) 99876-5432' },
        crew: { editor: { agent: 'writer', name: 'Editor', extra_instructions: 'Jane Roe owes 300 reais' } },
        lead: { name: 'Lead', extra_instructions: 'Private' },
      },
    },
    missions: { weekly: { name: 'Weekly', project: 'demo', description: 'Text', steps: [{ agent: 'writer', part: 'Text' }], review: { agent: 'manager', part: 'Text' }, schedule: { days: ['mon'], time: '09:00' } } },
    crew: { manager: { max_minutes: 60, extra_instructions: 'Private' } },
    library: { acervo: { name: 'Acervo', repository: 'git@github.com:someone/acervo.git', about: 'Private' } },
    mcp_servers: {
      api: { command: 'npx', args: ['tool@1.2.3', '--access-token', 'sbp_0123456789abcdef0123', '--api-key=sk_live_0123456789abcdef'], env: { SERVICE_KEY: 'abc123' }, headers: { 'X-Any': 'xyz' } },
      web: { type: 'http', url: 'https://me:pa55word@mcp.example.net/mcp?api_key=s3cr3t&lang=en' },
    },
    remote_access: { enabled: true, logins: ['owner@example.com'], api_token: 'tk-9f8e', pin: 4321 },
    prompt_builder: { doc_id: '1AbCdEfGh', environment: 'Home' },
    plan_resets: [{ kind: 'full', expires: '2026-12-10T19:00:00-03:00', used: false, note: 'Free reset' }],
    sessions: { live: { name: 'Live', tool: 'claude', setup: 'Budget of US$ 300; CPF 123.456.789-09; write to ana@example.com' } },
    agents: { ana: { name: 'Ana', base: 'writer', projects: ['demo'], instructions: 'Private: Jane Roe reads every draft' } },
  };
  const before = JSON.stringify(config);
  const red = redactConfig(config);
  assert.equal(JSON.stringify(config), before, 'the settings given are not changed');
  const text = JSON.stringify(red);
  for (const word of ['Jane', 'example.com', '1.234,56', '99876', '300', 'abc123', 'xyz', 'tk-9f8e', '4321', '1AbCdEfGh', '123.456.789', 'Private', 'Free reset', 'sbp_0123', 'sk_live', 'pa55word', 's3cr3t']) {
    assert.ok(!text.includes(word), `${word} left in the redacted copy`);
  }
  const demo = red.projects.demo;
  assert.deepEqual([demo.about, demo.notes, demo.agent_notes, demo.crew.editor.extra_instructions], ['[removed from this copy]', '[removed from this copy]', { writer: '[removed from this copy]' }, '[removed from this copy]']);
  assert.deepEqual([demo.name, demo.repository, demo.main_branch, demo.checks, demo.sensitive, demo.crew.editor.agent], ['Demo', 'https://github.com/someone/demo.git', 'main', ['npm test'], true, 'writer'], 'the structure stays');
  assert.deepEqual(red.missions.weekly.schedule, { days: ['mon'], time: '09:00' });
  assert.equal(red.missions.weekly.steps[0].agent, 'writer');
  assert.deepEqual([red.mcp_servers.api.command, red.mcp_servers.api.env.SERVICE_KEY, red.mcp_servers.api.headers['X-Any']], ['npx', '[secret]', '[secret]']);
  // A secret after a flag or in an address goes; a pinned package and a git remote over SSH are not e-mails.
  assert.deepEqual(red.mcp_servers.api.args, ['tool@1.2.3', '--access-token', '[secret]', '--api-key=[secret]']);
  assert.equal(red.mcp_servers.web.url, 'https://[secret]@mcp.example.net/mcp?api_key=[secret]&lang=en');
  assert.equal(red.library.acervo.repository, 'git@github.com:someone/acervo.git');
  assert.deepEqual([red.remote_access.logins, red.remote_access.api_token, red.remote_access.pin, red.prompt_builder.doc_id], [['[login]'], '[secret]', '[secret]', '[id]']);
  assert.equal(red.plan_resets[0].expires, '2026-12-10T19:00:00-03:00', 'dates are not amounts or phones');
  assert.equal(red.sessions.live.setup, 'Budget of [amount]; CPF [document]; write to [email]');
  assert.deepEqual([red.owner, red.port, red.backup_dir], ['Someone', 4747, config.backup_dir]);
  assert.match(red.backup_note, /Redacted copy/);

  // What fails is kept apart (made up here), by place and cause.
  const problems = path.join(temp, 'backup', 'problems.json');
  const backup = (settings, fullDir) => backupConfig(settings, { fullDir, problems });
  const fullDir = path.join(temp, 'backup', 'local');
  backup(config, fullDir);
  assert.deepEqual(JSON.parse(readFileSync(path.join(config.backup_dir, 'chiefmate.json'), 'utf8')), red);
  assert.deepEqual(JSON.parse(readFileSync(path.join(fullDir, 'chiefmate.json'), 'utf8')), config, 'the full copy, on this computer');
  const other = path.join(temp, 'backup', 'none');
  backup({ owner: 'x' }, other);
  assert.ok(!existsSync(other), 'no backup without backup_dir');
  assert.ok(!existsSync(problems), 'nothing failing, nothing kept');

  // full_backup_dir: the full copy also off this computer, on its own too, but never inside git nor in backup_dir.
  const cloud = path.join(temp, 'backup', 'cloud');
  backup({ ...config, full_backup_dir: cloud }, fullDir);
  assert.equal(JSON.parse(readFileSync(path.join(cloud, 'chiefmate.json'), 'utf8')).projects.demo.notes, config.projects.demo.notes);
  const alone = { owner: 'y', full_backup_dir: path.join(temp, 'backup', 'alone') };
  backup(alone, other);
  for (const dir of [alone.full_backup_dir, other]) assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'chiefmate.json'), 'utf8')), alone);
  const repo = path.join(temp, 'backup', 'git');
  mkdirSync(path.join(repo, '.git'), { recursive: true });
  const logged = console.error;
  const said = [];
  const kept = [];
  console.error = (...words) => said.push(words.join(' '));
  try {
    const inGit = { owner: 'z', full_backup_dir: path.join(repo, 'private') };
    backup(inGit, path.join(temp, 'backup', 'z'));
    kept.push(backupProblems(problems));
    // the same cause again (a save, a retry): the same problem, not in the log again
    backup(inGit, path.join(temp, 'backup', 'z'));
    kept.push(backupProblems(problems));
    backup({ ...config, full_backup_dir: config.backup_dir }, fullDir);
    // the same folder spelled in other letters, on Windows
    if (windows) backup({ ...config, full_backup_dir: `${config.backup_dir.toUpperCase()}\\` }, fullDir);
    kept.push(backupProblems(problems));
    // a value that is not a path neither breaks the save nor Chiefmate's start
    backup({ owner: 'w', full_backup_dir: true }, path.join(temp, 'backup', 'w'));
    kept.push(backupProblems(problems));
  } finally {
    console.error = logged;
  }
  assert.ok(!existsSync(path.join(repo, 'private')), 'no full copy inside a git repository');
  assert.equal(JSON.parse(readFileSync(path.join(config.backup_dir, 'chiefmate.json'), 'utf8')).projects.demo.notes, '[removed from this copy]', 'backup_dir keeps the redacted copy');
  assert.deepEqual(said.map(line => line.match(/full_backup_dir (.+?)(?: \(|, so )/)?.[1] ?? line), ['is inside a git repository', 'is the same folder as backup_dir', 'is not a folder path'], 'the log says why, once per cause');
  const causes = list => list.map(p => `${p.target}:${p.cause}`);
  assert.deepEqual(kept.map(causes), [['full_backup_dir:in_git'], ['full_backup_dir:in_git'], ['full_backup_dir:same_folder'], ['full_backup_dir:invalid']]);
  assert.ok(kept[0][0].since && kept[1][0].since === kept[0][0].since && kept[0][0].told === null, 'the same cause keeps its first time');
  assert.ok(!/chiefmate-unit-|Someone/.test(JSON.stringify(kept)), 'what is kept has no folder nor value of the settings');

  // A copy that can't be written (a file where backup_dir's folder should be) and one refused: the local copy goes on.
  const blocker = path.join(temp, 'backup', 'a-file');
  writeFileSync(blocker, 'not a folder');
  const failing = { owner: 'v', backup_dir: blocker, full_backup_dir: path.join(repo, 'private') };
  const quietly = fn => {
    console.error = () => {};
    try {
      fn();
    } finally {
      console.error = logged;
    }
  };
  quietly(() => backup(failing, path.join(temp, 'backup', 'v')));
  assert.deepEqual(causes(backupProblems(problems)), ['backup_dir:invalid', 'full_backup_dir:in_git']);
  assert.ok(existsSync(path.join(temp, 'backup', 'v', 'chiefmate.json')), 'the local copy is still written');
  assert.deepEqual(['EACCES', 'EPERM', 'ENOENT', 'EEXIST', 'ENOSPC', 'EBUSY', undefined].map(code => backupCause({ code })), ['no_access', 'no_access', 'invalid', 'invalid', 'disk_full', 'failed', 'failed']);

  // The owner is told once per cause (the watch, src/plan.mjs), still told after another failed save; its retry, when
  // due, writes in this test's folders only.
  const alerts = settings => backupAlerts(settings, { problems, fullDir: path.join(temp, 'backup', 'v') });
  assert.deepEqual(causes(alerts(failing)), ['backup_dir:invalid', 'full_backup_dir:in_git']);
  assert.deepEqual(alerts(failing), [], 'a cause already told is not told again');
  quietly(() => backup(failing, path.join(temp, 'backup', 'v')));
  assert.ok(backupProblems(problems).every(p => p.told) && !alerts(failing).length, 'a cause that lasts is told once');
  // The notice and the manager's line name the setting and the cause, never the folder.
  const notices = backupProblems(problems).map(backupText);
  assert.ok(notices.every(n => n.title && n.text && !n.text.includes(blocker) && !n.text.includes(repo)), 'a notice names a folder');
  assert.ok(notices[0].text.includes('backup_dir') && notices[1].text.includes('full_backup_dir') && backupText({ target: 'local', cause: 'failed', code: 'EBUSY' }).text.includes('EBUSY'));
  const line = backupLine('Someone', backupProblems(problems));
  assert.match(line, /redacted copy in backup_dir: the folder is not valid or cannot be reached, since /);
  assert.match(line, /full copy in full_backup_dir: refused, the folder is inside a git repository, since /);
  assert.ok(!line.includes(blocker) && !line.includes(repo) && backupLine('Someone', []) === '', "the manager's line names a folder, or speaks with nothing failing");

  // Fixed: the problems leave; failing again is a new cause to tell; no copy asked for, nothing failing.
  backup({ ...failing, backup_dir: path.join(temp, 'backup', 'fixed'), full_backup_dir: cloud }, path.join(temp, 'backup', 'v'));
  assert.deepEqual(backupProblems(problems), [], 'a copy that works again leaves no problem');
  quietly(() => backup(failing, path.join(temp, 'backup', 'v')));
  assert.ok(backupProblems(problems).every(p => p.told === null), 'a cause back after a fix is told again');
  backup({ owner: 'u' }, other);
  assert.deepEqual(backupProblems(problems), [], 'no copy asked for, no problem');
});

test('npm run check says why a script was not checked, with no pipe a sandbox could refuse', () => {
  const calls = [];
  const fake = result => (command, args, options) => (calls.push(options), result);
  const denied = Object.assign(new Error('spawnSync C:\\Program Files\\nodejs\\node.exe EPERM'), { code: 'EPERM' });
  assert.equal(syntaxProblem('src/a.mjs', fake({ error: denied, status: null, stderr: undefined })),
    "Couldn't check src/a.mjs: EPERM, spawnSync C:\\Program Files\\nodejs\\node.exe EPERM");
  assert.match(syntaxProblem('src/b.mjs', fake({ status: 1, signal: null })), /^Syntax error in src\/b\.mjs \(exit code 1\)/);
  assert.equal(syntaxProblem('src/c.mjs', fake({ status: 0 })), null);
  // An stdio left out (whole or in part) is a pipe too.
  const stdio = o => typeof o?.stdio === 'string' ? [o.stdio, o.stdio, o.stdio] : [0, 1, 2].map(i => o?.stdio?.[i]);
  assert.ok(calls.length === 3 && calls.every(o => stdio(o).every(s => s != null && s !== 'pipe' && s !== 'overlapped')), 'node --check got a pipe');
  assert.equal(syntaxProblem(path.join('scripts', 'fixtures.mjs')), null, 'a real script failed the check');
});

test('speech bubbles: the lines kept, who asked, the line shown now and its state', () => {
  const at = minutes => new Date(Date.parse('2026-11-27T10:00:00Z') + minutes * 60_000).toISOString();
  const run = { id: 'r', kind: 'task', origin: 'manager', title: 'Redo pull request #81 without conflicts', steps: [{ agent: 'generalist', status: 'running' }] };
  // One line: spaces collapsed, at most SPEECH_MAX characters; nothing for an empty text.
  assert.equal(speechLine('  Fixing\n the   tests '), 'Fixing the tests');
  assert.ok(speechLine('x'.repeat(400)).length <= SPEECH_MAX);
  assert.equal(addSpeech(run, { step: 1, agent: 'generalist', text: '   ' }), null);
  // Who asked: the manager for a task it queued; the lead for a task it planned; nobody for a mission or a review.
  assert.deepEqual(askedBy(run, run.steps[0]), { by: 'manager', text: run.title });
  assert.deepEqual(askedBy({ ...run, origin: 'app' }, run.steps[0]), { by: 'owner', text: run.title });
  assert.equal(askedBy({ ...run, kind: 'mission' }, run.steps[0]), null);
  assert.deepEqual(askedBy(run, { agent: 'designer', by: 'lead', part: 'Adjust the Decisions screen' }), { by: 'lead', text: 'Adjust the Decisions screen' });
  assert.equal(askedBy(run, { agent: 'manager', review: true }), null);
  const asked = addSpeech(run, { step: 1, agent: 'generalist', ...askedBy(run, run.steps[0]), at: at(0) });
  assert.equal(asked.by, 'manager');

  // Fresh: the bubble shows who asked; ten minutes later with nothing said, a line from what the agent is doing, marked automatic.
  const live = { step: 1, agent: 'generalist', doing: 'running the tests', held: false, lastAt: at(1), since: at(0) };
  assert.deepEqual([speechNow(run, live, Date.parse(at(2)), 'en').by, speechNow(run, live, Date.parse(at(2)), 'en').auto], ['manager', false]);
  const later = speechNow(run, { ...live, lastAt: at(11) }, Date.parse(at(12)), 'en');
  assert.deepEqual([later.text, later.auto, later.state], ["I'm running the tests.", true, 'working']);
  // The agent's own line; another within a minute takes its place, the same one only refreshes its time.
  addSpeech(run, { step: 1, agent: 'generalist', text: 'Just finishing the tests', at: at(12) });
  addSpeech(run, { step: 1, agent: 'generalist', text: 'Just finishing the tests; one failed and I am fixing it', at: at(12.5) });
  addSpeech(run, { step: 1, agent: 'generalist', text: 'Just finishing the tests; one failed and I am fixing it', at: at(13) });
  assert.deepEqual(run.speech.map(x => x.by), ['manager', 'agent']);
  assert.equal(run.speech[1].at, at(13));
  const said = speechNow(run, { ...live, lastAt: at(13) }, Date.parse(at(14)), 'en');
  assert.deepEqual([said.text, said.by, said.auto], ['Just finishing the tests; one failed and I am fixing it', 'agent', false]);
  addSpeech(run, { step: 1, agent: 'generalist', text: 'Tests pass now', at: at(15) });
  assert.equal(run.speech.length, 3, 'a line more than a minute later is a new line');

  // Calling the owner: the request's line stays while the step waits for them, and is passed over once it goes on.
  addSpeech(run, { step: 1, agent: 'generalist', by: 'auto', state: 'calling', text: 'I need you: sign in to the site', at: at(16) });
  const calling = speechNow(run, { ...live, held: true, lastAt: at(16) }, Date.parse(at(40)), 'en');
  assert.deepEqual([calling.state, calling.text, calling.auto], ['calling', 'I need you: sign in to the site', true]);
  const goingOn = speechNow(run, { ...live, doing: 'changing app.js', lastAt: at(41) }, Date.parse(at(41.5)), 'en');
  assert.deepEqual([goingOn.state, goingOn.text], ['working', "I'm changing app.js."]);
  // Held with no call of its own (a request from before): the line from what it is doing, still calling.
  const heldAuto = speechNow({ speech: [] }, { ...live, doing: 'waiting for you', held: true }, Date.parse(at(42)), 'en');
  assert.deepEqual([heldAuto.state, heldAuto.text], ['calling', "I'm waiting for you."]);
  // No action for twenty minutes: stuck.
  assert.equal(speechNow(run, { ...live, lastAt: at(41) }, Date.parse(at(62)), 'en').state, 'stuck');

  // The step's end: done with the sentence of its summary, stopped with its error, waiting for the plan's limit.
  assert.equal(endLine({ status: 'done', outcome: { change: 'The Decisions screen is clearer.' } }).state, 'done');
  assert.match(endLine({ status: 'done', outcome: { change: 'The Decisions screen is clearer.' } }).text, /The Decisions screen is clearer\./);
  assert.deepEqual([endLine({ status: 'failed', error: 'time limit' }).state, /time limit/.test(endLine({ status: 'failed', error: 'time limit' }).text)], ['stuck', true]);
  assert.equal(endLine({ status: 'pending' }, at(300)).state, 'waiting');
  // A pause says why: each reason its own line, a restart of the computer never an update's.
  const reasons = ['update', 'owner', 'standby', 'focus', 'stop', 'reboot'];
  assert.equal(new Set(reasons.map(pausedLine)).size, reasons.length);
  assert.match(pausedLine('reboot'), /computer is restarting/);

  // Kept: at most SPEECH_KEEP lines; the app gets the last SPEECH_SHOWN, and the line now only for a run going on.
  for (let i = 0; i < SPEECH_KEEP + 20; i++) addSpeech(run, { step: 2, agent: 'designer', by: 'auto', text: `Line ${i}`, at: at(100 + i) });
  assert.equal(run.speech.length, SPEECH_KEEP);
  assert.equal(speechView(run).lines.length, SPEECH_SHOWN);
  assert.equal(speechView(run).now, null);
  assert.equal(speechView({}).lines.length, 0);
  // The rule the crew reads, and a line said through it that is not the agent's doing.
  assert.match(speechRule('node cli.mjs', 'Brazilian Portuguese', 'Sam'), /node cli\.mjs say "<one short line>"`, in Brazilian Portuguese/);
  assert.equal(describeDoing('Bash', { command: 'node "C:/x/src/cli.mjs" say "Adjusting the screen"' }), null);
  assert.equal(describeDoing('Bash', { command: 'node C:/x/src/cli.mjs say "Adjusting the screen"' }), null);
  assert.notEqual(describeDoing('Bash', { command: 'npm test' }), null);
});

test('a live session: a wait the agent set up is told apart, shown with its reason, and cut for a message sent mid-turn', () => {
  // Waits: a pause alone, a loop that sleeps between checks, a call to the owner that waits, the browser waiting.
  for (const command of ['sleep 60', 'Start-Sleep -Seconds 30', 'until curl -sf http://localhost:3000; do sleep 5; done', 'for i in $(seq 1 120); do test -f done.txt && break; sleep 5; done',
    'node C:/x/src/cli.mjs needs-you "Entre no site" --wait']) assert.ok(isWaitAction('Bash', { command }), command);
  assert.ok(isWaitAction('mcp__playwright__browser_wait_for', { time: 600 }));
  // Not waits: work, a pause after work, or another tool.
  // "waiting for"/"for later" inside a text is not a loop. A real loop after work ("npm install; while ...; sleep 1; done")
  // still counts as a wait (the loop starts a command), so the last example keeps the loop word inside a quoted pattern.
  for (const command of ['npm test', 'npm run build && sleep 2', 'git push', 'node C:/x/src/cli.mjs needs-you "Entre no site"',
    'echo "waiting for the build" && npm run build && sleep 2', "git commit -m 'for later' && sleep 1",
    'npm install | grep -c "while" ; sleep 1']) assert.ok(!isWaitAction('Bash', { command }), command);
  assert.ok(!isWaitAction('Read', { file_path: 'sleep.md' }));

  // The turn waits only while every action under way is a wait; since the first, with the words said before it.
  const turn = { calls: new Map(), said: { at: '2026-12-01T10:00:00.000Z', text: 'Sign in on the open page; I wait up to 10 minutes.' } };
  assert.equal(waitingOf(turn), null);
  turn.calls.set('t1', { at: '2026-12-01T10:00:05.000Z', text: 'Ran: until ...', wait: true });
  assert.deepEqual(waitingOf(turn), { since: '2026-12-01T10:00:05.000Z', action: 'Ran: until ...', said: 'Sign in on the open page; I wait up to 10 minutes.' });
  turn.calls.set('t2', { at: '2026-12-01T10:00:06.000Z', text: 'Ran: npm test', wait: false });
  assert.equal(waitingOf(turn), null);
  // Words said after the wait began are not its reason.
  assert.equal(waitingOf({ calls: new Map([['t1', { at: '2026-12-01T10:00:05.000Z', text: 'Ran: sleep 60', wait: true }]]), said: { at: '2026-12-01T10:01:00.000Z', text: 'later' } }).said, null);

  // The turn that carries the messages on: in order, with who wrote them, the wait cut, and a plain go-on when taken back.
  const text = midTurnText('Sam', [
    { at: '2026-12-01T10:03:00.000Z', text: 'I signed in. OWNER-ONE' },
    { at: '2026-12-01T10:03:10.000Z', text: 'Then run the tests. OWNER-TWO', by: 'manager' },
  ], m => (m.by === 'manager' ? ', written by the manager' : ''));
  assert.match(text, /^2 messages from Sam, oldest first, sent while you were working\. Chiefmate paused your turn at a safe point/);
  assert.ok(text.indexOf('OWNER-ONE') < text.indexOf('OWNER-TWO') && text.includes(', written by the manager]') && text.includes('was cut at once') && text.includes('check it again before waiting more'));
  assert.match(midTurnText('Sam', []), /took it back before it reached you/);
});

// ---------- Images attached in the conversations (src/attachments.mjs), tiny made-up bytes only ----------

const PNG_BYTES = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('made-up')]);

test('an attached image: its kind told by its first bytes, at most 10 MB, a random id that names no other path', () => {
  const data = mkdtempSync(path.join(temp, 'attach-'));
  assert.equal(imageKind(PNG_BYTES).mime, 'image/png');
  assert.equal(imageKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2])).mime, 'image/jpeg');
  assert.equal(imageKind(Buffer.from('GIF89a made-up')).mime, 'image/gif');
  assert.equal(imageKind(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])).mime, 'image/webp');
  // Text, a PDF or an SVG named ".png" is no image here.
  for (const other of [Buffer.from('hello.png'), Buffer.from('%PDF-1.7'), Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), Buffer.alloc(0)]) assert.equal(imageKind(other), null);
  assert.throws(() => saveImage('manager', Buffer.from('not an image'), data), e => e.code === 415);
  assert.throws(() => saveImage('manager', Buffer.concat([PNG_BYTES, Buffer.alloc(MAX_IMAGE_BYTES)]), data), e => e.code === 413);
  assert.throws(() => saveImage('../elsewhere', PNG_BYTES, data), e => e.code === 400);
  const saved = saveImage('session/s1', PNG_BYTES, data);
  assert.ok(validImageId(saved.id) && saved.id.endsWith('.png') && saved.mime === 'image/png');
  assert.ok(existsSync(path.join(data, 'attachments', 'session', 's1', saved.id)));
  assert.notEqual(saveImage('session/s1', PNG_BYTES, data).id, saved.id);
  // No conversation or id can leave the folder.
  for (const name of ['session/..', 'session/../manager', 'sessions/x', 'other', '']) assert.equal(conversationDir(name, data), null, name);
  for (const id of ['../x.png', '..\\x.png', 'abc.png', `${'a'.repeat(20)}.svg`, `${'a'.repeat(20)}.png/..`]) assert.equal(imageFile('manager', id, data), null, id);
});

test("a message's images: at most 4, each one of this conversation and still there; one taken back goes at once", () => {
  const data = mkdtempSync(path.join(temp, 'attach-'));
  const ids = Array.from({ length: MAX_IMAGES + 1 }, () => saveImage('manager', PNG_BYTES, data).id);
  assert.deepEqual(takeImages('manager', null, data), []);
  assert.deepEqual(takeImages('manager', ids.slice(0, 2), data), ids.slice(0, 2));
  assert.throws(() => takeImages('manager', ids, data), /4/);
  assert.throws(() => takeImages('session/s1', ids.slice(0, 1), data), /no longer here|não está mais aqui/);
  assert.throws(() => takeImages('manager', ['../../secrets/key.png'], data));
  assert.throws(() => takeImages('manager', 'x', data));
  deleteImages('manager', [ids[0], '../x.png'], data);
  assert.equal(existsSync(imageFile('manager', ids[0], data)), false);
  assert.equal(existsSync(imageFile('manager', ids[1], data)), true);
});

test('the images go 30 days after they came, sent or not, with the folders left empty', () => {
  const data = mkdtempSync(path.join(temp, 'attach-'));
  const at = Date.now();
  const old = saveImage('session/gone', PNG_BYTES, data).id;
  const recent = saveImage('manager', PNG_BYTES, data).id;
  const oldManager = saveImage('manager', PNG_BYTES, data).id;
  const days = n => new Date(at - n * 24 * 3600_000);
  utimesSync(imageFile('session/gone', old, data), days(31), days(31));
  utimesSync(imageFile('manager', oldManager, data), days(30.5), days(30.5));
  utimesSync(imageFile('manager', recent, data), days(29), days(29));
  assert.equal(pruneAttachments({ data, at }), 2);
  assert.equal(existsSync(path.join(data, 'attachments', 'session', 'gone')), false);
  assert.equal(existsSync(imageFile('manager', recent, data)), true);
  assert.equal(pruneAttachments({ data: path.join(temp, 'no-such-data'), at }), 0);
});

test("the agent gets each image's absolute path with how to open it, also in a message of images alone", () => {
  const data = mkdtempSync(path.join(temp, 'attach-'));
  const id = saveImage('session/s1', PNG_BYTES, data).id;
  const file = imageFile('session/s1', id, data);
  const [line] = imageLines('session/s1', [id], { data });
  assert.ok(line.includes(file) && /Read tool/.test(line) && path.isAbsolute(file));
  assert.ok(imageLines('session/s1', [id], { tool: 'codex', data })[0].includes(file));
  assert.equal(withImages('', 'session/s1', [id], { data }), line);
  assert.equal(withImages('Look', 'session/s1', [id], { data }), `Look\n${line}`);
  assert.equal(withImages('Look', 'session/s1', [], { data }), 'Look');
  // One pruned meanwhile is told as such, by its id only.
  assert.match(imageLines('manager', [`${'b'.repeat(20)}.png`], { data })[0], /deleted since/);
  // The manager's message and the turn that carries an answer on: the image's line after the text, an image-only one too.
  const gone = `${'c'.repeat(20)}.jpg`;
  assert.match(composeMessage('Owner', [{ text: 'See this', images: [gone], at: new Date().toISOString() }]), new RegExp(`See this\\n\\[An image attached here was deleted since[^\\n]*${gone}`));
  assert.match(composeMessage('Owner', [{ text: '', images: [gone], at: new Date().toISOString() }]), new RegExp(`Message from Owner:\\n\\[An image[^\\n]*${gone}`));
  assert.match(midAnswerMessage('Owner', [{ text: 'And this', images: [gone], at: new Date().toISOString() }]), new RegExp(`And this\\n\\[An image[^\\n]*${gone}`));
  // A live session's turn: Claude Code reads the path; Codex gets the line too (its file goes with -i).
  const config = { owner: 'Owner' };
  const real = `${'d'.repeat(20)}.png`;
  assert.match(sessionTurnText(config, { id: 's9', tool: 'claude', firstMessage: true }, [{ id: 'm', text: '', images: [real], at: new Date().toISOString() }]), /\[An image attached here was deleted since[^\n]*dddd/);
  assert.equal(sessionTurnText(config, { id: 's9', tool: 'claude', firstMessage: true }, [{ id: 'm', text: 'Plain', at: new Date().toISOString() }]), 'Plain');
  // A message that reaches the agent mid-turn carries its images' lines too.
  const mid = sessionTurnText(config, { id: 's9', tool: 'claude', firstMessage: true, midTurn: new Date().toISOString() }, [{ id: 'm', text: 'Look', images: [real], at: new Date().toISOString() }]);
  assert.match(mid, /sent while you were working/);
  assert.match(mid, /Look\n\[An image attached here was deleted since[^\n]*dddd/);
});

test("a live session's turn reads its own conversation's images only: --add-dir of that folder, the agent in charge's data/ rules opened for it alone", () => {
  const data = mkdtempSync(path.join(temp, 'attach-'));
  mkdirSync(path.join(data, 'runs'));
  writeFileSync(path.join(data, 'config.json'), '{}');
  saveImage('session/s1', PNG_BYTES, data);
  saveImage('session/s2', PNG_BYTES, data);
  saveImage('manager', PNG_BYTES, data);
  const own = path.join(data, 'attachments', 'session', 's1');
  // An ordinary session: the folder is added; its deny rules (pushes, the owner's key, the secrets) stay as they were.
  const plain = sessionAccess({ id: 's1', tool: 'claude' }, null, data);
  assert.deepEqual(plain.addDirs, [own]);
  assert.ok(plain.disallowed.includes('Bash(git push:*)') && plain.disallowed.includes(denyRules(ownerKeyFile(), false)[0]));
  assert.ok(!plain.disallowed.some(r => r.includes(rulePathOf(own))));
  // A session with no image yet gets no folder.
  assert.deepEqual(sessionAccess({ id: 's3', tool: 'claude' }, null, data).addDirs, []);
  // The agent in charge (data/ denied whole): its folder opens, everything else of data/ stays denied.
  const charge = { disallowed: ['Edit', ...denyRules(data), 'Read(//elsewhere/**)'], addDirs: ['/docs'] };
  const inCharge = sessionAccess({ id: 's1', tool: 'claude', charge: true }, charge, data);
  assert.deepEqual(inCharge.addDirs, ['/docs', own]);
  assert.ok(!inCharge.disallowed.includes(denyRules(data)[0]) && inCharge.disallowed.includes('Edit') && inCharge.disallowed.includes('Read(//elsewhere/**)'));
  for (const other of ['runs', path.join('attachments', 'manager'), path.join('attachments', 'session', 's2')]) {
    assert.ok(inCharge.disallowed.includes(denyRules(path.join(data, other))[0]), `${other} is not denied`);
  }
  assert.ok(inCharge.disallowed.includes(denyRules(path.join(data, 'config.json'), false)[0]));
  assert.ok(!inCharge.disallowed.some(r => r.includes(rulePathOf(own))), 'its own folder is denied');
  // With no folder of images, the rules don't change at all.
  assert.deepEqual(attachmentAccess('session/s3', charge.disallowed, data), { addDirs: [], disallowed: charge.disallowed });
});

// A path as the deny rules write it, without the rule around it.
const rulePathOf = p => denyRules(p, false)[0].slice('Read('.length, -1);

test('Codex gets the images with -i, each one ended before the session and the message ("exec" and "exec resume")', () => {
  const images = ['C:\\data\\attachments\\session\\s1\\a.png', 'C:\\data\\attachments\\session\\s1\\b.jpg'];
  const first = codexArgs({ cwd: 'C:\\work', model: 'gpt-x' }, images);
  assert.deepEqual(first.slice(0, 6), ['exec', '-i', images[0], '-i', images[1], '--json']);
  assert.deepEqual(first.slice(-3), ['-C', 'C:\\work', '-']);
  const again = codexArgs({ cwd: 'C:\\work', toolSession: 'thread-1', turns: 2 }, images.slice(0, 1));
  assert.deepEqual(again.slice(0, 5), ['exec', 'resume', '-i', images[0], '--json']);
  assert.deepEqual(again.slice(-2), ['thread-1', '-']);
  assert.ok(!codexArgs({ cwd: 'C:\\work' }).includes('-i'));
});

test("the upload of an image: the owner's (key on this computer), taken from afar, its body capped before it is read whole", async () => {
  const { Readable } = await import('node:stream');
  assert.equal(ownerOnly('/api/attachments'), true);
  assert.equal(ownerOnly('/api/attachments', { by: 'manager' }), true);
  assert.ok(!fromAfar('/api/attachments', {}).refused);
  const request = (chunks, headers = {}) => Object.assign(Readable.from(chunks), { headers });
  assert.deepEqual(await readRaw(request([Buffer.from('ab'), Buffer.from('cd')]), 4), Buffer.from('abcd'));
  assert.equal(await readRaw(request([Buffer.from('abc'), Buffer.from('de')]), 4), null);
  assert.equal(await readRaw(request([], { 'content-length': '5' }), 4), null);
});

// ---------- Files returned through a conversation (src/returns.mjs), with a made-up repository as GitHub ----------

const DOCX = text => Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), Buffer.from('word/document.xml\0' + text)]);

function returnsBox() {
  const dir = mkdtempSync(path.join(temp, 'returns-'));
  const at = (...p) => path.join(dir, ...p);
  const git = (where, ...args) => execFileSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd: where, windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
  const copy = name => {
    git(dir, 'clone', '-q', at('hub.git'), at(name));
    for (const [k, v] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git(at(name), 'config', k, v);
    return at(name);
  };
  git(dir, 'init', '-q', '--bare', '-b', 'main', at('hub.git'));
  const put = (where, file, bytes, push = true) => {
    mkdirSync(path.dirname(path.join(where, file)), { recursive: true });
    writeFileSync(path.join(where, file), bytes);
    git(where, 'add', '-A');
    git(where, 'commit', '-q', '-m', 'made up');
    if (push) git(where, 'push', '-q', 'origin', 'HEAD:main');
  };
  const other = copy('other');
  git(other, 'checkout', '-q', '-b', 'main');
  put(other, 'Book/Main.docx', DOCX('one'));
  put(other, 'notes.txt', 'a');
  const clone = copy('clone');
  const data = at('data');
  mkdirSync(data);
  const config = { projects: { book: { name: 'Book', repository: clone, local_clone: clone, returns: { files: ['Book/Main.docx'] } } } };
  const told = [];
  const give = async (bytes, name = 'Main.docx') => {
    const { id } = stageReturn(name, bytes, { config, data });
    return (await sendReturns([id], { config, data, tell: item => told.push(item.status) }))[0];
  };
  return { dir, at, git, put, other, clone, data, config, told, give, hub: file => git(at('hub.git'), 'show', `main:${file}`), here: file => readFileSync(path.join(clone, file), 'latin1') };
}

test('a long hint in one line with the rest on tap; one New session control with a menu of profiles', () => {
  const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  // the help: the line always, the rest behind the "?"; without a rest, the plain hint
  assert.equal(helpHtml({ line: 'Short <one>.' }, { esc }), '<p class="hint">Short &lt;one&gt;.</p>');
  assert.equal(helpHtml({ line: 'Short.', more: 'The rest & more.', key: 'k1', cls: 'for-x' }, { esc }),
    '<details class="help for-x" data-keep-open="help:k1"><summary><span class="help-line">Short.</span><span class="help-mark" aria-hidden="true">?</span></summary><div class="help-more">The rest &amp; more.</div></details>');
  const raw = helpHtml({ lineHtml: '<b>Line</b>', moreHtml: '<p>One</p><p>Two</p>' }, { esc });
  assert.ok(raw.includes('<span class="help-line"><b>Line</b></span>') && raw.includes('<div class="help-more"><p>One</p><p>Two</p></div>') && !raw.includes('data-keep-open'));

  // the profiles, each named apart: a configured one by its own name, an automatic one by its tool
  const t = (s, v = {}) => s.replace(/\{count:([^|}]*)\|([^}]*)\}/g, (_, one, other) => (v.count === 1 ? one : other)).replace(/\{(\w+)\}/g, (_, k) => v[k]);
  const toolName = tool => (tool === 'codex' ? 'Codex' : 'Claude Code');
  const shortModel = m => m.replace('claude-', '');
  const profiles = [
    { id: 'shop-checkout', name: 'Shop: checkout (Claude Code)', tool: 'claude', model: 'claude-sonnet-5-5', blocks: ['Shop', 'Checkout'] },
    { id: 'project-shop-codex', name: 'Project (Codex)', tool: 'codex', blocks: [], auto: true },
    { id: 'shop-copy', name: 'Shop <copy>', tool: 'claude', blocks: ['Shop'] },
  ];
  const items = profileItems(profiles, { t, esc, toolName, shortModel });
  assert.deepEqual(items.map(x => [x.name, x.detail]), [
    ['Shop: checkout', 'Claude Code · sonnet-5-5 · 2 blocks of the prompt builder'],
    ['Codex', 'automatic, in your clone'],
    ['Shop <copy>', 'Claude Code · 1 block of the prompt builder'],
  ]);
  assert.equal(items[0].attrs, 'data-session-open="shop-checkout"');
  assert.equal(items[0].title, 'Shop: checkout (Claude Code) · Shop · Checkout');

  // the control: nothing with no profile; one button with one; a menu naming each with several; disabled with a reason
  assert.equal(choiceHtml({ label: 'New session', items: [] }, { esc }), '');
  assert.equal(choiceHtml({ label: 'New session', one: 'New session: Codex', items: [items[1]] }, { esc }),
    '<button type="button" class="button secondary" data-session-open="project-shop-codex" title="Project (Codex)">New session: Codex</button>');
  const menu = choiceHtml({ label: 'New session', items, key: 'new-session:shop' }, { esc });
  assert.ok(menu.startsWith('<details class="menu choose" data-keep-open="new-session:shop"><summary class="button secondary">New session</summary><div class="menu-list">'));
  assert.equal(menu.match(/class="menu-item menu-choice"/g).length, 3);
  assert.ok(menu.includes('data-session-open="shop-copy" title="Shop &lt;copy&gt; · Shop"><span class="menu-choice-name">Shop &lt;copy&gt;</span><span class="menu-choice-detail">Claude Code · 1 block of the prompt builder</span></button>'));
  assert.equal(choiceHtml({ label: 'New session', items, off: 'No clone "here".' }, { esc }),
    '<button type="button" class="button secondary" disabled title="No clone &quot;here&quot;.">New session</button>');

  // the keys in an open menu: the arrows go round its items, Escape closes it and gives the focus back to its button
  const focused = [];
  const summary = { focus: () => focused.push('button') };
  const rows = [];
  const box = { open: true, querySelector: () => summary, querySelectorAll: () => rows };
  for (const i of [0, 1, 2]) rows.push({ focus: () => focused.push(i), closest: sel => (sel === '.menu-item' ? rows[i] : box) });
  const button = { closest: sel => (sel === '.menu-item' ? null : box) };
  const key = (k, target) => {
    const done = [];
    menuKey({ key: k, target, preventDefault: () => done.push('prevent'), stopPropagation: () => done.push('stop') });
    return done;
  };
  assert.deepEqual(key('ArrowDown', button), ['prevent']);
  assert.deepEqual(key('ArrowDown', rows[2]), ['prevent']);
  assert.deepEqual(key('ArrowUp', rows[0]), ['prevent']);
  assert.deepEqual(key('ArrowUp', button), ['prevent']);
  assert.deepEqual(focused, [0, 0, 2, 2]);
  assert.deepEqual(key('a', rows[1]), []);
  assert.deepEqual(key('Escape', rows[1]), ['prevent', 'stop']);
  assert.equal(box.open, false);
  assert.deepEqual(focused, [0, 0, 2, 2, 'button']);
  assert.deepEqual(key('Escape', { closest: () => null }), [], 'a key outside an open menu is left alone');
});

test('a returned file is told by its name (a browser or Word copy too) and by its content, inside the project only', () => {
  const config = { projects: { book: { returns: { files: ['Book/Main file.docx', '../out.docx', '/abs.docx', '.git/config', 'C:/x.docx', 7] } }, plain: {} } };
  assert.deepEqual(returnTargets(config).map(x => x.rel), ['Book/Main file.docx', '7']);
  for (const name of ['Main file.docx', 'MAIN FILE.DOCX', 'Main file (1).docx', 'Main file - Copy.docx', 'Main file - Cópia (2).docx']) assert.equal(targetFor(name, config)?.rel, 'Book/Main file.docx', name);
  for (const name of ['Main.docx', 'Main file.pdf', 'Main file 2.docx', 'a/Other.docx']) assert.equal(targetFor(name, config), null, name);
  assert.equal(plainName('Main file (1) (2).docx'), 'Main file.docx');
  assert.throws(() => targetFor('x.docx', { projects: { a: { returns: { files: ['x.docx'] } }, b: { returns: { files: ['y/x.docx'] } } } }), e => e.code === 409);
  // A file whose own name looks like a copy's comes back by that name; its plain name is still no file to return.
  const copies = { projects: { a: { returns: { files: ['x/Plan (1).docx', 'x/Notes - Copy.docx', 'y/Main.docx', 'y/Main (2).docx'] } } } };
  for (const [name, rel] of [['plan (1).docx', 'x/Plan (1).docx'], ['Notes - Copy.docx', 'x/Notes - Copy.docx'], ['Plan.docx', undefined], ['Main (2).docx', 'y/Main (2).docx'], ['Main (1).docx', 'y/Main.docx']]) assert.equal(targetFor(name, copies)?.rel, rel, name);
  assert.equal(contentFits('docx', DOCX('x')), true);
  for (const bytes of [Buffer.alloc(0), Buffer.from('not a docx'), Buffer.from('PK\x03\x04 xl/workbook.xml', 'latin1')]) assert.equal(contentFits('docx', bytes), false);
});

test('a returned file goes to GitHub and to the clone by itself, beside the owner\'s own changes, with the old version in the history', async () => {
  const b = returnsBox();
  writeFileSync(path.join(b.clone, 'notes.txt'), 'changed here, not committed');
  b.put(b.other, 'more.txt', 'sent meanwhile');
  const r = await b.give(DOCX('two'), 'Main (1).docx');
  assert.equal(r.status, 'saved', r.text);
  assert.ok(b.hub('Book/Main.docx').includes('two') && b.here('Book/Main.docx').includes('two'));
  assert.equal(b.here('notes.txt'), 'changed here, not committed');
  assert.ok(existsSync(path.join(b.clone, 'more.txt')));
  assert.ok(b.git(b.at('hub.git'), 'show', 'main~1:Book/Main.docx').includes('one'));
  assert.equal(b.git(b.at('hub.git'), 'log', '-1', '--format=%an', 'main'), 'Test');
  assert.equal(b.git(b.clone, 'status', '--porcelain'), 'M notes.txt');
  // Returned again with no change, then edited further with no download in between.
  assert.equal((await b.give(DOCX('two'))).status, 'same');
  assert.equal((await b.give(DOCX('three'))).status, 'saved');
  assert.deepEqual(b.told, ['saved', 'same', 'saved']);
  assert.deepEqual(readdirSync(path.join(b.data, 'returns')), []);
});

test('a returned file never overwrites a newer one: it goes beside it', async () => {
  const b = returnsBox();
  assert.equal(await noteDownload(path.join(b.clone, 'Book', 'Main.docx'), readFileSync(path.join(b.clone, 'Book', 'Main.docx')), { config: b.config, data: b.data }), true);
  assert.equal(await noteDownload(path.join(b.clone, 'notes.txt'), Buffer.from('a'), { config: b.config, data: b.data }), false);
  // The crew sends a new version after the owner downloaded theirs.
  b.put(b.other, 'Book/Main.docx', DOCX('crew'));
  const r = await b.give(DOCX('mine'));
  assert.equal(r.status, 'aside', r.text);
  assert.ok(b.hub('Book/Main.docx').includes('crew') && b.here('Book/Main.docx').includes('crew'));
  const names = b.git(b.at('hub.git'), 'ls-tree', '--name-only', 'main:Book').split('\n');
  const beside = names.find(n => /^Main \(.+\)\.docx$/.test(n));
  assert.ok(beside && b.hub(`Book/${beside}`).includes('mine'));
  // With the new version downloaded, the next return goes in its place.
  await noteDownload('Book/Main.docx', DOCX('crew'), { config: b.config, data: b.data });
  assert.equal((await b.give(DOCX('mine, on the new one'))).status, 'saved');
  // Edited on this computer and not sent yet, committed or not: beside it too, and the local file is left alone.
  writeFileSync(path.join(b.clone, 'Book', 'Main.docx'), DOCX('local'));
  assert.equal((await b.give(DOCX('other machine'))).status, 'aside');
  assert.ok(b.here('Book/Main.docx').includes('local'));
  b.put(b.clone, 'Book/Main.docx', DOCX('local, committed'), false);
  assert.equal((await b.give(DOCX('other machine again'))).status, 'aside');
  assert.ok(b.here('Book/Main.docx').includes('local, committed'));
});

test('a returned file waiting to be sent does not go over a version that came after it was attached', async () => {
  const b = returnsBox();
  const opts = { config: b.config, data: b.data };
  await noteDownload('Book/Main.docx', DOCX('one'), opts);
  renameSync(b.at('hub.git'), b.at('away.git'));
  assert.equal((await b.give(DOCX('old, from one'))).status, 'waiting');
  renameSync(b.at('away.git'), b.at('hub.git'));
  b.put(b.other, 'Book/Main.docx', DOCX('version two'));
  await noteDownload('Book/Main.docx', DOCX('version two'), opts);
  await returnsTick({ ...opts, tell: i => b.told.push(i.status) });
  assert.deepEqual(b.told, ['waiting', 'aside']);
  assert.ok(b.hub('Book/Main.docx').includes('version two'));
  // Two attached from the same version, then sent: both go in the file's place.
  const ids = ['three', 'four'].map(x => stageReturn('Main.docx', DOCX(x), opts).id);
  const sent = await sendReturns(ids, { ...opts, tell: () => {} });
  assert.deepEqual(sent.map(r => r.status), ['saved', 'saved']);
  assert.ok(b.hub('Book/Main.docx').includes('four'));
});

test('a returned file whose path is not on the branch is not saved and not tried again; a wrong case goes to the one there', async () => {
  const b = returnsBox();
  const tip = () => b.git(b.at('hub.git'), 'rev-parse', 'main');
  const before = tip();
  b.config.projects.book.returns.files = ['Wrong/Main.docx'];
  const r = await b.give(DOCX('lost'));
  assert.equal(r.status, 'missing');
  assert.ok(r.text.includes('Wrong/Main.docx') && r.text.includes('main') && r.text.includes('returns'), r.text);
  assert.equal(tip(), before);
  assert.deepEqual(readdirSync(path.join(b.data, 'returns')), []);
  await returnsTick({ config: b.config, data: b.data, tell: i => b.told.push(i.status) });
  assert.deepEqual(b.told, ['missing']);
  // The folder and the file in another case: the branch's own spelling everywhere, the version known included.
  b.config.projects.book.returns.files = ['book/MAIN.docx'];
  await noteDownload('Book/Main.docx', DOCX('one'), { config: b.config, data: b.data });
  assert.equal((await b.give(DOCX('two'))).status, 'saved');
  b.config.projects.book.returns.files = ['Book/Main.docx'];
  assert.equal((await b.give(DOCX('three'))).status, 'saved');
  b.git(b.other, 'pull', '-q', 'origin', 'main');
  b.put(b.other, 'Book/Main.docx', DOCX('crew'));
  b.config.projects.book.returns.files = ['book/main.docx'];
  const aside = await b.give(DOCX('mine'));
  assert.equal(aside.status, 'aside', aside.text);
  const tree = b.git(b.at('hub.git'), 'ls-tree', '-r', '--name-only', 'main').split('\n');
  assert.equal(tree.filter(n => n.toLowerCase() === 'book/main.docx').join(), 'Book/Main.docx');
  assert.ok(tree.every(n => n === 'notes.txt' || n.startsWith('Book/')), tree.join());
  assert.equal(b.git(b.clone, 'status', '--porcelain'), '');
  // Two files that differ only in case: neither is picked. (Made in the tree: Windows has no such folder.)
  const env = { ...process.env, GIT_INDEX_FILE: b.at('two.index') };
  const raw = (...args) => execFileSync('git', args, { cwd: b.other, env, windowsHide: true, encoding: 'utf8', stdio: 'pipe' }).trim();
  raw('fetch', '-q', 'origin');
  raw('read-tree', 'origin/main');
  raw('update-index', '--add', '--cacheinfo', `100644,${raw('rev-parse', 'origin/main:Book/Main.docx')},BOOK/MAIN.docx`);
  raw('push', '-q', 'origin', `${raw('commit-tree', raw('write-tree'), '-p', 'origin/main', '-m', 'made up')}:refs/heads/main`);
  const two = tip();
  assert.equal((await b.give(DOCX('which'))).status, 'missing');
  assert.equal(tip(), two);
});

test('the periodic tick of the returned files never throws, and one file that cannot be deleted stops nothing else', async () => {
  const b = returnsBox();
  const opts = { config: b.config, data: b.data };
  renameSync(b.at('hub.git'), b.at('away.git'));
  const waiting = await b.give(DOCX('kept'));
  assert.equal(waiting.status, 'waiting');
  renameSync(b.at('away.git'), b.at('hub.git'));
  const [stuck, free] = [0, 1].map(() => stageReturn('Main.docx', DOCX('never sent'), opts).id);
  const stuckPath = path.join(b.data, 'returns', stuck);
  rmSync(stuckPath);
  mkdirSync(stuckPath); // rmSync refuses a folder
  mkdirSync(path.join(b.data, 'returns', 'a-folder'));
  const logged = [];
  const { error } = console;
  console.error = line => logged.push(line);
  try {
    // Settings that can't be read: told in the log, and the file still waits.
    await returnsTick({ data: b.data, config: () => { throw new Error('made-up settings'); } });
    assert.ok(logged.some(l => l.includes('made-up settings')));
    logged.length = 0;
    await returnsTick({ ...opts, at: Date.now() + 25 * 3600_000, tell: i => b.told.push(i.status) });
  } finally {
    console.error = error;
  }
  assert.ok(logged.length >= 2, logged.join());
  assert.deepEqual(b.told, ['waiting', 'saved']);
  assert.ok(b.hub('Book/Main.docx').includes('kept'));
  assert.deepEqual(readdirSync(path.join(b.data, 'returns')).sort(), [stuck, 'a-folder'].sort());
  assert.ok(!existsSync(path.join(b.data, 'returns', free)));
});

test('git ending before it read a whole returned file is an error of that file only, never one nothing catches', async () => {
  const b = returnsBox();
  writeFileSync(path.join(b.clone, '.git', 'config'), '[broken');
  await assert.rejects(noteDownload('Book/Main.docx', Buffer.alloc(20 * 1024 ** 2, 1), { config: b.config, data: b.data }), /bad config/);
});

test("why a returned file could not be sent is told in plain words, or in git's own meaningful line, with no credentials", () => {
  const OFFLINE = 'no connection with GitHub';
  const REFUSED = 'GitHub refused the sign-in or the permission';
  const ACCESS = '\n\nPlease make sure you have the correct access rights\nand the repository exists.';
  for (const [text, said] of [
    ["fatal: unable to access 'https://github.com/a/b.git/': Could not resolve host: github.com", OFFLINE],
    ["fatal: unable to access 'https://github.com/a/b.git/': Failed to connect to github.com port 443 after 21045 ms: Could not connect to server", OFFLINE],
    ['ssh: Could not resolve hostname github.com: Name or service not known\nfatal: Could not read from remote repository.' + ACCESS, OFFLINE],
    ['ssh: connect to host github.com port 22: Connection timed out\r\nfatal: Could not read from remote repository.' + ACCESS, OFFLINE],
    ['fatal: git timed out', OFFLINE],
    ["remote: Invalid username or token.\nfatal: Authentication failed for 'https://github.com/a/b.git/'", REFUSED],
    ["fatal: could not read Username for 'https://github.com': terminal prompts disabled", REFUSED],
    ["remote: Permission to a/b.git denied to someone.\nfatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403", REFUSED],
    ['error: RPC failed; HTTP 403 curl 22 The requested URL returned error: 403\nsend-pack: unexpected disconnect', REFUSED],
    ['git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.' + ACCESS, REFUSED],
    ['fatal: Could not read from remote repository.' + ACCESS, 'Could not read from remote repository.'],
    ['ERROR: Repository not found.\nfatal: Could not read from remote repository.' + ACCESS, 'Could not read from remote repository.'],
    ["To https://github.com/a/b.git\n ! [rejected]        abc -> main (fetch first)\nerror: failed to push some refs to 'https://github.com/a/b.git'\nhint: Updates were rejected", 'abc -> main (fetch first)'],
    ["To https://github.com/a/b.git\n ! [remote rejected] abc -> main (protected branch hook declined)\nerror: failed to push some refs to 'https://github.com/a/b.git'", 'abc -> main (protected branch hook declined)'],
    ["fatal: couldn't find remote ref refs/heads/mian", "couldn't find remote ref refs/heads/mian"],
    // This computer's own refusal is not GitHub's, and a number in a name is no answer of the server.
    ["fatal: Unable to create 'x/.git/index.lock': Permission denied", "Unable to create 'x/.git/index.lock': Permission denied"],
    ["remote: Repository not found.\nfatal: repository 'https://github.com/a/403.git/' not found", "repository 'https://github.com/a/403.git/' not found"],
    ["fatal: repository 'https://me:s3cr@t/x@github.com/a/b.git/' not found", "repository 'https://github.com/a/b.git/' not found"],
    ['To https://token@github.com/a/b.git', 'To https://github.com/a/b.git'],
    ['\n\n  odd words\nmore', 'odd words'],
    ['', ''],
  ]) assert.equal(gitReason(text), said, text);
});

test('where a returned file is not in the folder of this computer yet, the line says it comes at its next sync', () => {
  const base = { name: 'Main.docx', commit: 'abcdef1234567', clone: 'made-up reason', saved: 'Book/Main (returned).docx' };
  for (const status of ['saved', 'aside']) assert.match(returnText({ ...base, status }), /\(made-up reason\): .*next sync with GitHub\.$/);
});

test('a returned file that cannot be sent is kept, told once, and tried again in the order it came', async () => {
  const b = returnsBox();
  renameSync(b.at('hub.git'), b.at('away.git'));
  const first = await b.give(DOCX('first'));
  assert.equal(first.status, 'waiting');
  assert.ok(!first.text.includes('repository exists'), first.text);
  assert.equal((await b.give(DOCX('second'))).status, 'waiting');
  await returnsTick({ config: b.config, data: b.data, tell: i => b.told.push(i.status) });
  assert.deepEqual(b.told, ['waiting']);
  renameSync(b.at('away.git'), b.at('hub.git'));
  await returnsTick({ config: b.config, data: b.data, tell: i => b.told.push(i.status) });
  assert.deepEqual(b.told, ['waiting', 'saved', 'saved']);
  assert.ok(b.hub('Book/Main.docx').includes('second') && b.git(b.at('hub.git'), 'show', 'main~1:Book/Main.docx').includes('first'));
});

test('an attached file that is no file to return is refused, and one taken out or never sent is gone', async () => {
  const b = returnsBox();
  const opts = { config: b.config, data: b.data };
  assert.throws(() => stageReturn('Other.docx', DOCX('x'), opts), e => e.code === 415);
  assert.throws(() => stageReturn('Main.docx', Buffer.from('not a docx'), opts), e => e.code === 415);
  assert.throws(() => stageReturn('Main.docx', Buffer.alloc(0), opts), e => e.code === 415);
  const { id } = stageReturn('../../Main.docx', DOCX('x'), opts);
  assert.match(id, /^[0-9a-f]{20}\.docx$/);
  assert.equal(dropReturn(id, opts), true);
  assert.equal(dropReturn(id, opts), false);
  for (const bad of [[], null, [id], ['../x.docx']]) await assert.rejects(sendReturns(bad, opts), e => [400, 404].includes(e.code));
  stageReturn('Main.docx', DOCX('never sent'), opts);
  await returnsTick({ ...opts, at: Date.now() + 25 * 3600_000 });
  assert.deepEqual(readdirSync(path.join(b.data, 'returns')), []);
  assert.deepEqual(JSON.parse(readFileSync(path.join(b.data, 'returns.json'), 'utf8')).items, []);
  assert.equal(ownerOnly('/api/returns', { by: 'manager' }), true);
  assert.equal(ownerOnly('/api/returns/upload'), true);
});

test("the app reduces a big image before it goes (a screen print stays PNG), and a paste with text keeps the text", () => {
  assert.equal(resizeTo(1920, 1080, 'image/png'), null);
  assert.equal(resizeTo(4000, 3000, 'image/gif'), null);
  assert.deepEqual(resizeTo(4032, 3024, 'image/jpeg'), { width: IMAGE_SIDE, height: 1500, type: 'image/jpeg' });
  assert.deepEqual(resizeTo(3000, 6000, 'image/png'), { width: 1000, height: IMAGE_SIDE, type: 'image/png' });
  assert.deepEqual(resizeTo(4000, 2000, 'image/webp'), { width: IMAGE_SIDE, height: 1000, type: 'image/jpeg' });
  // A kind the server doesn't take (a phone's HEIC, a BMP) is drawn again as JPEG, even small.
  assert.deepEqual(resizeTo(800, 600, 'image/heic'), { width: 800, height: 600, type: 'image/jpeg' });
  const clipboard = (files, text = '') => ({ files, getData: kind => (kind === 'text/plain' ? text : '') });
  const shot = { type: 'image/png', name: 'image.png' };
  assert.deepEqual(pastedImages(clipboard([shot])), [shot]);
  assert.deepEqual(pastedImages(clipboard([shot], 'A1\tB1')), []);
  assert.deepEqual(pastedImages(clipboard([{ type: 'text/plain' }])), []);
  assert.deepEqual(pastedImages(null), []);
  assert.equal(imageUrl('session/s.1', 'ab.png'), '/api/attachments/session/s.1/ab.png');
});

// ---------- From another device (the remote access) ----------

test("a link to a file or a preview written with this computer's address opens from where the app was opened", () => {
  const raw = '/api/files/raw?project=demo&path=docs%2Freview%2Fbefore-after.html';
  // the app's own address on this computer, any port: its path, relative to the address the phone used
  for (const host of ['127.0.0.1:4747', 'localhost:4747', '127.0.0.1:5000', '[::1]:4747']) assert.equal(appPath(`http://${host}${raw}`), raw, host);
  assert.equal(appPath('http://127.0.0.1:4747/api/files/info?project=demo&path=a.md#top'), '/api/files/info?project=demo&path=a.md#top');
  // a project's own system on this computer, another site, or not an address: kept as it is
  for (const url of ['http://localhost:5173/', 'http://127.0.0.1:4747/api/state', 'https://example.com/api/files/raw?path=a', 'file:///C:/a.html', '/api/files/raw?path=a', 'not a link', undefined]) {
    assert.equal(appPath(url), null, String(url));
  }
});

test('from afar, what opens on the computer is refused and not offered, and the rest has a version that works', () => {
  for (const [action, { route, body }] of Object.entries(ONLY_ON_PC)) {
    assert.equal(fromAfar(route, { project: 'demo', ...body }).refused, true, `${action} is offered from afar but the server refuses it`);
    assert.equal(offered(action, 'pc.tailnet.ts.net'), false, `${action} is offered from afar`);
    assert.equal(offered(action, 'localhost'), true, `${action} is not offered on the computer`);
  }
  for (const [action, { route, body, becomes }] of Object.entries(AFAR_VERSION)) {
    const afar = fromAfar(route, { project: 'demo', ...body });
    assert.ok(!afar.refused, `${action} is refused from afar`);
    assert.deepEqual(afar.body, { project: 'demo', ...becomes }, `${action} does not become its version from afar`);
    assert.equal(offered(action, 'pc.tailnet.ts.net'), true, `${action} is not offered from afar`);
  }
  // What doesn't open anything goes on as it is.
  assert.deepEqual(fromAfar('/api/browser', { action: 'close', pid: 1 }), { body: { action: 'close', pid: 1 }, refused: false });
  // the assisted sign-in's window opens only on this computer; a switch may come from afar
  assert.deepEqual([fromAfar('/api/accounts', { assist: 'team', by: 'manager' }).refused, fromAfar('/api/accounts', { use: 'max', by: 'manager' }).refused], [true, false]);
  assert.deepEqual(fromAfar('/api/project/dev', { action: 'stop' }).body, { action: 'stop' });
  assert.deepEqual(fromAfar('/api/task', { x: 1 }), { body: { x: 1 } });
});

test("the remote access takes only Tailscale Serve's connections, from another device of the tailnet", () => {
  const remote = { host: 'pc.tailnet.ts.net', logins: ['owner@example.com'], port: 4748 };
  const request = from => ({ method: 'GET', headers: { host: remote.host, 'tailscale-user-login': 'owner@example.com', ...(from === undefined ? {} : { 'x-forwarded-for': from }) } });
  // The phone, by its tailnet address (IPv4 or IPv6), goes on.
  assert.equal(tailnetSource('100.101.102.103', ['127.0.0.1']), '');
  assert.equal(tailnetSource('fd7a:115c:a1e0::1234', []), '');
  // This computer's own node calling its tailnet name carries the owner's login too: refused.
  assert.equal(tailnetSource('100.94.1.2', ['127.0.0.1', '100.94.1.2']), 'from this computer');
  // No address, one outside the tailnet, or a list of them: not what Serve sends.
  for (const from of [undefined, '', '127.0.0.1', '192.168.0.5', '100.128.0.1', '100.101.102.103, 100.1.2.3']) {
    assert.equal(tailnetSource(from, []), 'not through the tailnet', `${from} was taken as a tailnet device`);
  }
  assert.equal(remoteRefusal(request(undefined), remote), 'not through the tailnet');
  assert.equal(remoteRefusal(request('127.0.0.1'), remote), 'not through the tailnet');
  assert.ok(ownAddresses().includes('127.0.0.1'), "this computer's addresses were not read");
  const ownNode = ownAddresses().find(a => tailnetSource(a, []) === '');
  if (ownNode) assert.equal(remoteRefusal(request(ownNode), remote), 'from this computer');
  assert.equal(remoteRefusal(request('100.101.102.103'), remote), '');

  // Who opened the connection, read from netstat: the client's side of it, never the listener's.
  const netstat = [
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    127.0.0.1:4748         0.0.0.0:0              LISTENING       9768',
    '  TCP    127.0.0.1:4748         127.0.0.1:63518        ESTABLISHED     9768',
    '  TCP    127.0.0.1:63518        127.0.0.1:4748         ESTABELECIDA    8376',
    '  TCP    127.0.0.1:63520        127.0.0.1:4747         ESTABLISHED     5555',
  ].join('\r\n');
  assert.equal(connectionOwner(netstat, 63518, 4748), 8376);
  assert.equal(connectionOwner(netstat, 63520, 4748), 0);
  assert.equal(connectionOwner('', 63518, 4748), 0);
  // Tailscale's service runs in session 0, where a user's programs can't; one named like it elsewhere is refused.
  assert.equal(isTailscaleService('"tailscaled.exe","8376","Services","0","67,904 K"'), true);
  assert.equal(isTailscaleService('"tailscaled.exe","9000","Console","1","10,000 K"'), false);
  assert.equal(isTailscaleService('"svchost.exe","1200","Services","0","9,000 K"'), false);
  assert.equal(isTailscaleService('INFO: No tasks are running which match the specified criteria.'), false);
});

test('a program of this computer sending Serve\'s headers to the remote listener is refused', { skip: process.platform !== 'win32' }, async () => {
  const http = await import('node:http');
  let stand = {};
  const server = http.createServer((req, res) => fromServe(req.socket, stand).then(ok => res.end(String(ok))));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const ask = () => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port: server.address().port, agent: false }, res => {
    let text = '';
    res.on('data', d => (text += d)).on('end', () => resolve(text));
  }).on('error', reject));
  try {
    // This test's own process is not Tailscale's service.
    assert.equal(await ask(), 'false');
    // The lookup finds the process that opened the connection: this one, when it stands in for Serve.
    stand = { servePid: process.pid };
    assert.equal(await ask(), 'true');
    stand = { servePid: process.pid + 1 };
    assert.equal(await ask(), 'false');
  } finally {
    server.close();
  }
});

// ---------- The owner's local key ----------

test("the owner's key is made once, kept in its file and checked exactly", () => {
  const dir = path.join(temp, 'owner-security');
  const key = ownerKey(dir);
  assert.match(key, /^[\w-]{40,}$/);
  assert.equal(readFileSync(ownerKeyFile(dir), 'utf8').trim(), key);
  assert.equal(ownerKey(dir), key, 'the key changed on a second reading');
  assert.equal(isOwner({ [OWNER_HEADER]: key }, dir), true);
  for (const wrong of [undefined, '', key.slice(1), `${key}x`, key.toUpperCase()]) assert.equal(isOwner({ [OWNER_HEADER]: wrong }, dir), false, `${wrong} was taken for the key`);
});

test("only the owner's terminal sends the key: an agent's command never does", () => {
  const dir = path.join(temp, 'owner-security');
  assert.deepEqual(ownerHeaders({}, dir), { [OWNER_HEADER]: ownerKey(dir) });
  for (const name of ['CHIEFMATE_RUN', 'CHIEFMATE_MANAGER', 'CHIEFMATE_SESSION']) {
    assert.equal(forAgent({ [name]: '1' }), true, `${name} is not an agent`);
    assert.deepEqual(ownerHeaders({ [name]: '1' }, dir), {}, `the key goes with ${name}`);
  }
});

test("the owner's key and the secrets are protected places, at the same paths as before", () => {
  const data = path.join(temp, 'owner-data');
  const file = ownerKeyFile(path.join(data, 'security'));
  assert.equal(file, path.join(data, 'security', 'owner-key'));
  const protect = protectedFolders(data);
  assert.ok(protect.includes(file), "the key's file is not protected");
  assert.ok(protect.includes(secretsFolder(data)) && secretsFolder(data) === path.join(data, 'secrets'), 'the secrets folder is not protected');
});

test('a pairing code gives the key once, and only within its time', () => {
  const dir = path.join(temp, 'owner-security');
  const at = Date.now();
  const code = pairingCode(at);
  assert.equal(redeemCode(code, { at, dir }), ownerKey(dir));
  assert.equal(redeemCode(code, { at, dir }), null, 'a code was used twice');
  assert.equal(redeemCode(pairingCode(at), { at: at + 3 * 60_000, dir }), null, 'an expired code was taken');
  for (const wrong of ['made-up', undefined, '']) assert.equal(redeemCode(wrong, { at, dir }), null);
  assert.deepEqual(openAppWindow({ port: 1, dryRun: true }), { opened: false, dryRun: true }, 'a test opened a window');
});

test('without the key, a command may do only what an agent may, never as the owner', () => {
  const owners = [
    ['/api/decide', { card: 'x', action: 'approve' }], ['/api/merge', { run: 'r' }], ['/api/merge', { run: 'r', by: 'owner' }],
    ['/api/close-pr', { run: 'r', replacedBy: 'n' }], ['/api/manager', { message: 'hi' }], ['/api/manager/edit', { id: '1' }],
    ['/api/manager/interrupt', {}], ['/api/needs-you/done', { run: 'r', id: '1', by: 'owner' }], ['/api/needs-you/done', { by: 'check', answer: 'yes' }],
    ['/api/defect/close', { id: 1 }], ['/api/session/say', { id: 's', text: 'x' }], ['/api/steer', { by: 'cli' }], ['/api/power', { action: 'standby' }],
    ['/api/planning', { action: 'approve', id: 1 }], ['/api/planning', { action: 'set', id: 1, status: 'approved' }], ['/api/radar', { action: 'choose', id: 1 }],
    ['/api/radar', { action: 'choose', id: 1, by: 'crew' }], ['/api/radar', { action: 'set', id: 1, status: 'virou projeto', by: 'crew' }], ['/api/radar', { action: 'set', id: 1 }],
    ['/api/update-now', { interruptManager: true }], ['/api/usage-reader', { enabled: true }], ['/api/files/open', { path: 'x' }], ['/api/effort', {}],
    ['/api/autopilot', {}], ['/api/away', { on: true }], ['/api/away', { on: false, use: true }], ['/api/away', { on: true, by: 'owner' }], ['/api/attention/seen', { ids: [] }], ['/api/run/talk', {}], ['/api/new-conversation', {}],
    ['/api/session/permission', {}], ['/api/work-now', {}], ['/api/voice-input', {}], ['/api/no-such-route', {}],
    ['/api/planning', { action: 'triage', id: 1, recommend: 'now' }], ['/api/planning', { action: 'reorder', ids: [1] }], ['/api/planning', { action: 'restore', id: 1 }],
    ['/api/planning', { action: 'add', project: 'p', title: 't', status: 'triaged' }], ['/api/planning', { action: 'triage', id: 1, by: 'owner' }],
    ['/api/say', { text: 'x' }], ['/api/say', { run: '', text: 'x' }],
    ['/api/run/talk', { run: 'r', text: 'x', by: 'owner' }], ['/api/queue', { action: 'hold', id: 'r' }], ['/api/queue', { action: 'move', id: 'r', top: true, by: 'owner' }],
    ['/api/run/edit', { id: 'r', changes: {} }], ['/api/retry', { id: 'r', by: 'owner' }], ['/api/gap', { action: 'close', id: 1 }],
    ['/api/calls', { action: 'park', run: 'r', by: 'owner' }], ['/api/calls', { action: 'done', run: 'r', id: '1', ownerSaid: 'x' }],
    ['/api/quarantine', { action: 'release', project: 'p', by: 'owner' }], ['/api/quarantine', { action: 'release', project: 'p' }],
    ['/api/power', { action: 'reboot', by: 'owner', reason: 'x' }], ['/api/power', { action: 'reboot', reason: 'x' }], ['/api/power', { action: 'cancel', by: 'manager' }],
    ['/api/power', { action: 'stop', by: 'manager' }],
    // Energy saving (src/energy.mjs): only its preview, and the manager's own (its words are checked in changeByManager).
    ['/api/energy', { action: 'set', enabled: true }], ['/api/energy', { action: 'set', enabled: false, by: 'owner' }], ['/api/energy', { action: 'cancel' }], ['/api/energy', { action: 'set', enabled: true, by: 'cli' }],
    ['/api/energy', { action: 'other', by: 'manager' }],
    // The owner's changes to the queue from the app (src/queue.mjs).
    ['/api/queue', { action: 'move', id: 'r', top: true }], ['/api/queue', { action: 'hold', id: 'r', reason: 'x' }], ['/api/queue', { action: 'release', id: 'r' }],
    ['/api/queue', { action: 'do-now', id: 'r', scope: 'all' }], ['/api/queue', { action: 'do-now-end' }], ['/api/queue', { action: 'cancel', id: 'r' }],
    // The session's mode and "Spend all until" the renewal (src/spending.mjs).
    ['/api/spending', { mode: 'all' }], ['/api/spending', { boost: true }], ['/api/spending', { mode: 'save', by: 'manager' }],
    // A window reset of claude.ai (src/windowreset.mjs): the owner's own use, and the automatic mode, even sent as the manager's.
    ['/api/window-reset', { account: 'a', use: true }], ['/api/window-reset', { account: 'a', auto: true }], ['/api/window-reset', { account: 'a', auto: true, by: 'manager' }],
    ['/api/window-reset', { account: 'a', use: true, by: 'manager', auto: true }], ['/api/window-reset', { account: 'a', at_window: 0.5, by: 'manager' }],
  ];
  for (const [route, body] of owners) assert.equal(ownerOnly(route, body), true, `${route} ${JSON.stringify(body)} goes without the key`);
  // What the command line sends for an agent (a step, a live session, the manager, the watchdog).
  const agents = [
    ['/api/needs-you', { run: 'r', what: 'x' }], ['/api/needs-you/poll', { run: 'r', id: '1' }], ['/api/needs-you/done', { run: 'r', id: '1', by: 'check' }],
    ['/api/defect', { text: 'x', from: { run: 'r' } }], ['/api/defect/close', { id: 1, by: 'manager' }], ['/api/manager', { message: 'x', from: { session: 's' } }],
    ['/api/request', { id: 'x', action: 'approve' }], ['/api/ask-owner', { question: 'x' }], ['/api/task', {}], ['/api/ask', {}], ['/api/mission', {}],
    ['/api/level', {}], ['/api/cancel', {}], ['/api/resume', {}], ['/api/planning', { action: 'propose', project: 'p', title: 't', run: 'r' }],
    ['/api/planning', { action: 'approve', id: 1, by: 'manager' }], ['/api/radar', { action: 'add', by: 'crew' }], ['/api/session', { profile: 'x' }],
    ['/api/radar', { action: 'set', id: 1, summary: 'x', by: 'crew' }], ['/api/radar', { action: 'set', id: 1, status: 'project', project: 'p', by: 'manager' }],
    // the manager's away switch (cli.mjs away on|off; its "on" needs the owner's words, checked in awayByManager)
    ['/api/away', { on: false, by: 'manager' }], ['/api/away', { on: true, by: 'manager', ownerSaid: 'x' }],
    ['/api/session/end', { id: 's' }], ['/api/session/say', { id: 's', text: 'x', by: 'manager' }], ['/api/steer', { by: 'manager' }],
    ['/api/merge', { run: 'r', preview: true }], ['/api/merge', { run: 'r', by: 'manager' }], ['/api/merge', { pr: 'o/r#1', by: 'manager' }], ['/api/close-pr', { run: 'r', by: 'manager' }],
    ['/api/limits', {}], ['/api/stop-project', { project: 'p', pids: [1] }], ['/api/project/dev', {}],
    ['/api/prompts-sync', {}], ['/api/update-check', {}], ['/api/update-now', {}], ['/api/usage-reader', { read: true }], ['/api/watchdog', { text: 'x' }],
    ['/api/owner/window', {}], ['/api/owner/pair', { code: 'x' }],
    // The manager's triage and the board's order, and a step's line for its speech bubble.
    ['/api/planning', { action: 'triage', id: 1, recommend: 'now', by: 'manager' }], ['/api/planning', { action: 'reorder', ids: [1], by: 'manager' }],
    ['/api/planning', { action: 'restore', id: 1, by: 'manager' }], ['/api/planning', { action: 'set', id: 1, status: 'triaged', by: 'manager' }],
    ['/api/planning', { action: 'add', project: 'p', title: 't', status: 'approved', by: 'manager' }], ['/api/planning', { action: 'set', id: 1, status: 'done' }],
    ['/api/say', { run: 'r', step: 1, text: 'x' }],
    // The manager's tools: the queue, a queued run, a step redone, its guidance to an agent at work and its tool gaps.
    ['/api/queue', { action: 'move', id: 'r', top: true, by: 'manager' }], ['/api/queue', { action: 'hold', id: 'r', by: 'manager' }],
    ['/api/run/edit', { id: 'r', changes: { title: 'x' }, by: 'manager' }], ['/api/retry', { id: 'r', agent: 'designer', by: 'manager' }],
    ['/api/run/talk', { run: 'r', text: 'x', by: 'manager' }], ['/api/gap', { action: 'record', what: 'x', by: 'manager' }], ['/api/gap', { action: 'close', id: 1, by: 'manager' }],
    // The manager's handling of the calls and the quarantine holds (src/needs.mjs, src/quarantine.mjs).
    ['/api/calls', {}], ['/api/calls', { action: 'list' }], ['/api/calls', { action: 'done', run: 'r', id: '1', ownerSaid: 'x', by: 'manager' }],
    ['/api/calls', { action: 'park', run: 'r', by: 'manager' }], ['/api/quarantine', {}], ['/api/quarantine', { action: 'release', project: 'p', by: 'manager' }],
    // The manager's restart of the computer, and what it would stop.
    ['/api/power', { action: 'preview' }], ['/api/power', { action: 'reboot', by: 'manager', reason: 'x' }],
    // What energy saving would do now, and the manager's cancel and changes.
    ['/api/energy', {}], ['/api/energy', { action: 'preview', enabled: true }], ['/api/energy', { action: 'cancel', by: 'manager' }], ['/api/energy', { action: 'set', enabled: false, by: 'manager' }],
    // What a window reset would do, and the manager's use of one (src/windowreset.mjs).
    ['/api/window-reset', { account: 'a', preview: true }], ['/api/window-reset', { account: 'a', use: true, by: 'manager' }],
  ];
  for (const [route, body] of agents) assert.equal(ownerOnly(route, body), false, `${route} ${JSON.stringify(body)} needs the key`);
  // The app sends the key in the server's header.
  assert.ok(readFileSync(path.join(import.meta.dirname, '..', 'ui', 'app.js'), 'utf8').includes(`'${OWNER_HEADER}': owner`), "the app doesn't send the owner's key");
});

test('the development environment started from afar runs in the background', async () => {
  const dev = { projects: { demo: { name: 'Demo', local_clone: clone, dev_start: 'npm run dev' } } };
  const plan = await startDev('demo', { dryRun: true, background: true, config: dev });
  assert.equal(plan.background, true);
  assert.equal(plan.window, undefined, 'a window would open');
  assert.deepEqual(plan.run, ['dev-run', 'demo', '--background']);
  assert.equal(plan.log, devLog('demo'));
  assert.ok(plan.log.endsWith(path.join('projects', 'demo', 'dev.log')));
  assert.deepEqual((await startDev('demo', { dryRun: true, config: dev })).window, ['dev-run', 'demo'], 'on the computer, it no longer opens in a window');
});

// ---------- The percentages on claude.ai's usage page (src/usagepage.mjs) ----------

test("the usage page: a percentage that is available or remaining is read as what is left, never as used", () => {
  const week = line => parseUsagePage(`Weekly limits\nAll models\n${line}`).seven_day;
  // The week with no use yet, as the page shows it: read as 100% used, the Usage section showed the week as spent.
  assert.equal(week('Nenhum uso ainda. 100% do seu limite semanal está disponível'), 0);
  assert.equal(week('No usage yet. 100% of your weekly limit is available'), 0);
  assert.equal(week('75% do seu limite semanal está disponível'), 0.25);
  assert.equal(week('Resets Mon 9:00 AM · 40% remaining'), 0.6);
  assert.equal(week("You haven't used any of it yet, 100% is available"), 0);
  // What is used stays used, even with "available" in another sentence or farther from the percentage.
  assert.equal(week('25% used'), 0.25);
  assert.equal(week('12,5% usado'), 0.125);
  assert.equal(week("You've used 100% of your weekly limit. Available again on Monday"), 1);
  assert.equal(week('Você usou 100% do seu limite semanal, disponível de novo na segunda'), 1);
  const page = parseUsagePage('Sessão atual\nReinicia em 4 h\n35% usado\nLimites semanais\nTodos os modelos\nNenhum uso ainda. 100% do seu limite semanal está disponível');
  assert.deepEqual([page.five_hour, page.seven_day], [0.35, 0]);
});

// ---------- The window resets of claude.ai (src/usagepage.mjs, src/windowreset.mjs), on made-up pages only ----------

test("the usage page: its free resets, the full one and a model's, with how many are left and until when", () => {
  const at = new Date(2026, 10, 28, 21, 0).getTime();
  const tenth = new Date(2026, 11, 10, 23, 59).toISOString();
  const pt = parseUsagePage('Sessão atual\n35% usado\nRedefinições\nRedefinição completa · Expira em 10 de dez. · Redefinir grátis\nRedefinição do Fable · 3', at);
  assert.deepEqual(pt.resets, [{ kind: 'full', model: null, count: 1, expires: tenth }, { kind: 'window', model: 'Fable', count: 3, expires: null }]);
  assert.deepEqual([pt.grants, pt.window_resets], [{ count: 1, expires: tenth }, { count: 3, expires: null, models: ['Fable'] }]);
  // the same parts on lines of their own, as the browser gives the page's blocks, and in English
  const lines = parseUsagePage('Sessão atual\n35% usado\nRedefinição completa\nExpira em 10 de dez.\nRedefinir grátis\nRedefinição do Fable\n3\nRedefinir grátis', at);
  assert.deepEqual(lines.resets, pt.resets);
  assert.deepEqual(parseUsagePage('Current session\n35% used\nFull reset · Expires Dec 10 · Reset for free\nFable reset · 3 left', at).resets, pt.resets);
  // none left of a model's, and only a model's listed: no full reset either
  const empty = parseUsagePage('Current session\n99% used\nFable reset · 0', at);
  assert.deepEqual([empty.window_resets.count, empty.grants.count], [0, 0]);
  // a page without the list: the older words, and no window reset read; a sentence is no model's label
  const old = parseUsagePage('Current session\n10% used\n1 free reset available, expires 2026-12-01', at);
  assert.deepEqual([old.grants.count, old.window_resets], [1, null]);
  assert.deepEqual(parseUsagePage('Current session\n10% used\nYour limit will reset\nRedefinição do limite\nFree reset', at).resets, []);
  assert.deepEqual(parseUsagePage('Sessão atual\n10% usado\n2 redefinições do Opus 5', at).window_resets, { count: 2, expires: null, models: ['Opus 5'] });
  // a date with no year is the next such day
  assert.equal(pageDate('10 de jan.', at), new Date(2027, 0, 10, 23, 59).toISOString());
  assert.equal(pageDate('December 10, 2026', at), tenth);
  assert.equal(pageDate('Fable', at), null);
});

test("a window reset: only its own button is clicked, and only a confirmation that resets the 5-hour limit is confirmed", async () => {
  const flow = async options => {
    const page = fakePage(sampleUsagePage(options));
    return { ...(await resetFlow(page.driver)), clicks: page.clicks };
  };
  // the right button and the expected confirmation: the model's reset, never the full one's
  const right = await flow();
  assert.deepEqual([right.clicked, right.confirmed, right.reason, right.model, right.count], [true, true, null, 'Fable', 3]);
  assert.deepEqual(right.clicks, ['fable-reset', 'fable-confirm']);
  assert.equal(parseUsagePage(right.page.text).window_resets.count, 2, 'the page read again shows one fewer');
  // a confirmation with another text: closed by its Cancel, never confirmed, its text kept
  const other = await flow({ dialog: 'Isso redefine o seu limite semanal agora.' });
  assert.deepEqual([other.confirmed, other.reason, other.closed, other.clicks], [false, 'unexpected', true, ['fable-reset', 'fable-cancel']]);
  assert.match(other.detail, /limite semanal/);
  // the expected text with a price in it
  const paid = await flow({ dialog: 'Isso redefine o seu limite de 5 horas por R$ 9,90.' });
  assert.deepEqual([paid.confirmed, paid.reason, paid.clicks], [false, 'money', ['fable-reset', 'fable-cancel']]);
  // a purchase button next to it: nothing clicked at all
  const buy = await flow({ row: '<button id="buy">Comprar mais redefinições</button>' });
  assert.deepEqual([buy.clicked, buy.reason, buy.clicks], [false, 'money', []]);
  // none left (its button off), or no window reset listed: nothing clicked
  const empty = await flow({ count: '0', button: '<button id="fable-reset" disabled>Redefinir grátis</button>' });
  assert.deepEqual([empty.clicked, empty.reason, empty.clicks], [false, 'empty', []]);
  const none = await flow({ windowRow: false });
  assert.deepEqual([none.clicked, none.reason, none.clicks], [false, 'none', []]);
  // no confirmation after the click: nothing else pressed, the page read again
  const silent = await flow({ button: '<button id="fable-reset">Redefinir grátis</button>' });
  assert.deepEqual([silent.clicked, silent.confirmed, silent.reason, silent.clicks], [true, false, 'no_dialog', ['fable-reset']]);
  // the labels and buttons side by side, with no row of their own: which button is whose can't be told
  const flat = fakePage('<html><body><div><p>Redefinição completa</p><button id="a">Redefinir grátis</button><p>Redefinição do Fable</p><span>3</span><button id="b">Redefinir grátis</button></div></body></html>');
  assert.deepEqual([(await resetFlow(flat.driver)).reason, flat.clicks], ['unclear', []]);
  // a Cancel that names money is never pressed (Escape closes it instead)
  const d = checkDialog({ text: 'Assine o plano Max por R$ 100/mês', buttons: [{ name: 'Cancelar assinatura', mark: 'a' }, { name: 'Assinar', mark: 'b' }] });
  assert.deepEqual([d.ok, d.reason, d.cancel], [false, 'money', null]);
});

test('a window reset is worth it only with work waiting for the window (or past its share), below the week share and far from the renewal', () => {
  const at = Date.parse('2026-11-28T21:00:00Z');
  const later = minutes => new Date(at + minutes * 60_000).toISOString();
  const config = { usage_reader: { enabled: true }, projects: { app: {} } };
  const account = { id: 'main', name: 'Main' };
  const runs = [{ id: 'r1', project: 'app', status: 'queued', title: 'Fix' }];
  const reader = { read_at: later(-60), window_resets: { count: 3, expires: null, models: ['Fable'] } };
  const full = { five_hour: { used: 0.99, resets: later(120) }, seven_day: { used: 0.5, resets: later(3000) } };
  const facts = (usage, more = {}) => resetFacts(config, account, { runs, usage, reader, on: true, signed: true, at, steer: { mode: 'free', only: [], paused: [] }, doing: null, record: {}, ...more });
  assert.deepEqual([facts(full).worth, facts(full).why, facts(full).work.map(r => r.id)], [true, [], ['r1']]);
  assert.deepEqual(facts({ ...full, five_hour: { used: 0.98, resets: later(120) } }).why, ['window'], '98% is not past 98%');
  // the crew stopped at its pause (85% in the normal mode): its run waiting for the window is enough; one waiting for the week is not
  const paused = { ...full, five_hour: { used: 0.86, resets: later(120) } };
  const waits = window => [{ id: 'r2', project: 'app', status: 'waiting', title: 'Fix', limitWait: { window, account: 'main' } }];
  assert.deepEqual(facts(paused, { runs: waits('five_hour') }).why, [], "a run waiting for the crew's pause below 98%");
  assert.deepEqual(facts(paused, { runs: [{ ...waits()[0], limitWait: { account: 'main' } }] }).why, [], 'a run whose account ran out in a step');
  assert.deepEqual(facts(paused, { runs: waits('seven_day') }).why, ['window'], 'a wait for the week is no window to give back');
  assert.deepEqual(facts({ ...paused, five_hour: { used: 0.86, resets: later(-1) } }, { runs: waits('five_hour') }).why, ['window', 'renews_soon'], 'a window renewed already');
  assert.deepEqual(facts({ ...full, seven_day: { used: 0.9, resets: later(3000) } }).why, ['week']);
  assert.deepEqual(facts({ ...full, five_hour: { used: 1, resets: later(60) } }).why, ['renews_soon']);
  assert.deepEqual(facts(full, { runs: [{ ...runs[0], onHold: { by: 'owner' } }] }).why, ['no_work'], 'a run the owner holds is no work to free');
  assert.deepEqual(facts(full, { reader: { window_resets: { count: 0 } } }).why, ['no_resets']);
  assert.deepEqual(facts(full, { reader: { window_resets: { count: 2, expires: later(-1) } } }).why, ['no_resets'], 'resets past their expiry');
  assert.deepEqual(facts(full, { on: false }).why, ['reader_off']);
  // the values: an account's own, else the general ones, else the defaults
  const own = { ...config, accounts: [{ id: 'main', window_reset: { auto: true, at_window: 0.9 } }], window_reset: { min_minutes: 30 } };
  assert.deepEqual(windowResetSettings(own, account), { auto: true, atWindow: 0.9, belowWeek: 0.9, minMinutes: 30 });
  assert.deepEqual(windowResetSettings({}, account), { auto: false, atWindow: 0.98, belowWeek: 0.9, minMinutes: 60 });
});

test('the automatic window reset is off by default, the owner turns it on for one account, and its values are checked', () => {
  const config = { accounts: [{ id: 'work', name: 'Work' }, { id: 'home', name: 'Home' }] };
  const file = path.join(temp, 'window-reset-changes.json');
  const saves = [];
  const save = c => saves.push(JSON.stringify(c));
  assert.deepEqual(changeWindowReset({ account: 'work', auto: true, at_window: '0.95' }, { config, save, file }), { auto: true, atWindow: 0.95, belowWeek: 0.9, minMinutes: 60 });
  assert.deepEqual([config.accounts[0].window_reset, saves.length], [{ auto: true, at_window: 0.95 }, 1]);
  assert.equal(windowResetSettings(config, { id: 'home' }).auto, false, 'the other account keeps its own');
  assert.equal(readRecord({ id: 'work' }, file).changes.at(-1).by, 'owner');
  for (const wrong of [{ at_window: 2 }, { below_week: 0 }, { min_minutes: 12.5 }, { at_window: '' }]) {
    assert.throws(() => changeWindowReset({ account: 'work', ...wrong }, { config, save, file }), undefined, JSON.stringify(wrong));
  }
  assert.throws(() => changeWindowReset({ account: 'nobody', auto: true }, { config, save, file }));
  assert.equal(saves.length, 1, 'nothing wrong was saved');
});

test('a window reset used: the usage as the page shows it, the runs waiting for the window released and the manager told', async () => {
  const file = path.join(temp, 'window-resets.json');
  const config = { owner: 'Ana', usage_reader: { enabled: true } };
  const saved = [];
  const news = [];
  const told = [];
  const read = html => async (c, { act }) => {
    const page = fakePage(html);
    const outcome = await act(page.driver);
    return { ok: true, ...parseUsagePage(outcome.page?.text ?? page.document.body.innerText), outcome };
  };
  const stand = {
    read: read(sampleUsagePage()), signed: () => true, usage: { five_hour: { used: 1, resets: '2026-11-28T23:00:00.000Z' } }, before: { count: 3 },
    saveUsage: (account, used) => saved.push(used), release: () => ['r1'], report: (kind, text) => news.push([kind, text]), tell: title => told.push(title), file,
  };
  const used = await useWindowReset('main', { config, by: 'manager', ...stand });
  assert.deepEqual([used.used, used.reason, used.left, used.released, used.window], [true, null, 2, ['r1'], '2026-11-28T23:00:00.000Z']);
  assert.deepEqual([saved, news[0][0], told.length], [[0.99], 'window_reset', 1]);
  assert.match(news[0][1], /by the manager: 2 left/);
  // a confirmation with another text: not used, its reason kept, the usage as reported and nothing released
  const refused = await useWindowReset('main', { config, ...stand, read: read(sampleUsagePage({ dialog: 'Isso redefine o seu limite semanal.' })) });
  assert.deepEqual([refused.used, refused.reason, refused.released, saved.length, told.length], [false, 'unexpected', [], 1, 1]);
  assert.match(news.at(-1)[1], /was not used/);
  assert.deepEqual(readRecord({ id: 'main' }, file).attempts.map(a => [a.by, a.used]), [['manager', true], ['owner', false]]);
  // refused before any page: the reading off, or the profile not signed in
  await assert.rejects(useWindowReset('main', { config: { usage_reader: { enabled: false } }, ...stand }));
  await assert.rejects(useWindowReset('main', { config, ...stand, signed: () => false }));
  assert.equal(readRecord({ id: 'main' }, file).attempts.length, 2);
});

test('the automatic mode uses a window reset once per window, and with it off the owner is told at once, urgently', async () => {
  const file = path.join(temp, 'window-reset-auto.json');
  const config = { usage_reader: { enabled: true } };
  const facts = (auto, tried = false) => () => ({
    worth: true, using: false, tried, settings: { auto }, window: { used: 0.99, resets: '2026-11-28T23:00:00.000Z', minutes: 120 },
    work: [{ id: 'r1' }], resets: { count: 3, expires: null }, last: null,
  });
  const uses = [];
  const urgent = [];
  const news = [];
  const stand = {
    config, file, stopped: () => false, use: async (id, o) => uses.push([id, o.by]), tell: (title, text, target, o) => urgent.push(!!o?.urgent), report: kind => news.push(kind),
  };
  await checkWindowResets({ ...stand, facts: facts(true) });
  assert.deepEqual(uses, [['main', 'auto']]);
  // off (or tried already this window): never used; the owner told once for the window, urgently (it shows in away mode)
  for (let i = 0; i < 2; i++) await checkWindowResets({ ...stand, facts: facts(false) });
  await checkWindowResets({ ...stand, facts: facts(true, true) });
  assert.deepEqual([uses.length, urgent, news], [1, [true], ['window_reset']]);
  // nothing at all with the reading off
  await checkWindowResets({ ...stand, config: {}, facts: facts(true) });
  assert.equal(uses.length, 1);
});

test("after a window reset, only the account's runs waiting for its 5-hour window go back to the queue", () => {
  const config = { accounts: [{ id: 'work' }, { id: 'home' }], projects: { a: { account: 'work' }, b: { account: 'home' } } };
  const waiting = (id, project, limitWait) => ({ id, project, status: 'waiting', notBefore: '2026-11-28T23:00:00.000Z', note: 'limit', limitWait });
  const runs = [
    waiting('w1', 'a', { window: 'five_hour', account: 'work' }), waiting('w2', 'a', { account: 'work' }), waiting('w3', 'a', { window: 'seven_day', account: 'work' }),
    waiting('w4', 'b', { window: 'five_hour', account: 'home' }), { id: 'q1', project: 'a', status: 'queued' },
  ];
  const saved = [];
  assert.deepEqual(releaseWindowWaits('work', config, runs, r => saved.push(r.id)), ['w1', 'w2']);
  assert.deepEqual([runs[0].status, runs[0].notBefore, runs[0].note, 'limitWait' in runs[0], saved], ['queued', null, null, false, ['w1', 'w2']]);
  assert.deepEqual(runs.slice(2, 4).map(r => r.status), ['waiting', 'waiting'], "a wait for the week, and another account's, stay");
});

// ---------- The usage resets' countdowns and the spare notice (ui/countdown.js), on a fixed clock ----------

test('the status bar counts down to each usage reset and flags a spare 5-hour window', () => {
  const now = Date.parse('2026-11-26T21:00:00Z');
  const at = minutes => new Date(now + minutes * 60_000).toISOString();
  // Rounded up to the minute: never "0 min" before the reset.
  assert.deepEqual(timeLeft(at(174), now), { days: 0, hours: 2, minutes: 54, total: 174 });
  assert.equal(timeLeft(at(0.2), now).total, 1);
  assert.equal(timeLeft(at(0), now), null);
  assert.equal(timeLeft(null, now), null);
  assert.deepEqual([at(45), at(60), at(174), at(24 * 60), at(2 * 1440 + 14 * 60 + 30)].map(iso => countdown(iso, now)), ['45 min', '1h00', '2h54', '1d0h', '2d14h']);

  // Within a day the time left; beyond it the day and hour; past, the reading is old; unknown, nothing.
  assert.equal(resetLabel(at(174), now), 'renews in 2h54');
  const week = resetLabel(at(2 * 1440 + 14 * 60), now, { locale: 'pt-BR' });
  assert.match(week, /^renews \S+ \d{2}:\d{2}$/);
  assert.ok(!week.includes('.'), "the weekday keeps no abbreviation's period");
  assert.equal(resetLabel(at(-5), now), 'renewed');
  assert.equal(resetLabel(undefined, now), '');
  assert.equal(resetLabel('nonsense', now), '');
  const pt = { 'renews in {left}': 'renova em {left}', '{hours}h{minutes}': '{hours}h{minutes}' };
  const translate = (text, values) => (pt[text] ?? text).replace(/\{(\w+)\}/g, (m, k) => values[k]);
  assert.equal(resetLabel(at(174), now, { t: translate }), 'renova em 2h54');

  // The spare notice: under an hour left and over 30% unused, both needed.
  assert.deepEqual(spare({ used: 0.59, resets: at(48) }, now), { free: 0.41, left: '48 min' });
  assert.equal(spare({ used: 0.59, resets: at(61) }, now), null, 'more than an hour left');
  assert.ok(spare({ used: 0.59, resets: at(SPARE_WITHIN_MS / 60_000) }, now), 'exactly an hour left still counts');
  assert.equal(spare({ used: 1 - SPARE_MIN_FREE, resets: at(30) }, now), null, 'only 30% unused');
  assert.equal(spare({ used: 0.2, resets: at(-1) }, now), null, 'already reset: the reading is old');
  assert.equal(spare({ used: 0.2 }, now), null, 'reset unknown');
  assert.equal(spare(undefined, now), null, 'not measured');
});

// ---------- The warning before Claude Code's sign-in expires ----------

test("Claude Code's sign-in: only its expiry is read, warned 3 days before its earliest end and strongly from the day before", () => {
  const status = { loggedIn: true, email: 'someone@example.com', orgName: 'Org', loginExpiresAt: '2026-12-04T23:08:36.905Z' };
  assert.equal(parseLoginStatus(JSON.stringify(status)), '2026-12-04T23:08:36.905Z');
  assert.equal(parseLoginStatus(JSON.stringify({ loggedIn: false })), null);
  assert.equal(parseLoginStatus('not json'), null);

  // Claude Code says a sign-in ends between 3 days before its expiry and the expiry: the warning counts from the earliest.
  const expires = '2026-12-04T23:08:36.905Z';
  const at = days => Date.parse(expires) - days * 86400_000;
  const info = { expires, checked: new Date(at(10)).toISOString() };
  assert.equal(loginWarning(info, at(6.5)), null, 'warned more than 3 days before the earliest end');
  assert.equal(loginWarning({ expires: null }, at(1)), null, 'warned with no expiry known');
  assert.equal(loginWarning(info, at(5)).step, '3d');
  assert.equal(loginWarning(info, at(3.5)).step, '1d');
  assert.equal(loginWarning(info, at(1)).step, '1d', 'the warning eased once the sign-in may already have ended');
  assert.equal(loginWarning(info, at(-0.1)).step, 'expired');

  // A read that fails, or finds the sign-in gone, keeps the expiry known; a sign-in with no expiry (an API key) clears it.
  const failed = Object.assign(new Error('Command failed'), { code: 1 });
  assert.deepEqual(loginRead(info, failed, '', 'now'), { expires, checked: 'now', error: 'Command failed', signedOut: false });
  assert.equal(loginRead(info, failed, JSON.stringify({ loggedIn: false, loginExpiresAt: null }), 'now').expires, expires);
  assert.equal(loginRead(info, null, JSON.stringify({ loggedIn: true, loginExpiresAt: null }), 'now').expires, null);
  assert.deepEqual(loginRead(info, null, JSON.stringify({ ...status, loginExpiresAt: '2027-01-04T10:00:00.000Z' }), 'now'), { expires: '2027-01-04T10:00:00.000Z', checked: 'now', error: null, signedOut: false });

  // Asked again at the start, after a failed read, once a day, and hourly within the warning (so a renewal shows soon).
  assert.equal(loginDue({ checked: null }), true);
  const checkedAt = (since, days) => ({ expires, checked: new Date(at(days) - since).toISOString() });
  assert.equal(loginDue({ ...checkedAt(10 * 60_000, 10), error: 'timed out' }, at(10)), true, 'a failed read waited a day');
  assert.equal(loginDue(checkedAt(2 * 3600_000, 10), at(10)), false);
  assert.equal(loginDue(checkedAt(24 * 3600_000, 10), at(10)), true);
  assert.equal(loginDue(checkedAt(2 * 3600_000, 2), at(2)), true);
  assert.equal(loginDue(checkedAt(59 * 60_000, 5), at(5)), true, 'the hourly timer, a moment early, skipped an hour');
  assert.equal(loginDue(checkedAt(10 * 60_000, 2), at(2)), false);

  // The owner's warning and the manager's line carry the command to renew it, and nothing of the account.
  const strong = loginText(loginWarning(info, at(3.5)));
  assert.ok(strong.title && strong.text.includes(LOGIN_RENEW) && !strong.text.includes('example.com'));
  assert.notEqual(loginText(loginWarning(info, at(5))).title, strong.title, 'the day before the earliest end reads as the others');
  assert.equal(loginText(null), null);
  // an installation without an accounts list: Claude Code's own sign-in, in a terminal, as before accounts
  const bare = { config: {} };
  assert.equal(loginLine('the owner', info, at(7), bare), null);
  assert.ok(loginLine('the owner', info, at(5), bare).includes(LOGIN_RENEW));
  assert.ok(loginLine('the owner', info, at(0.5), bare).endsWith('remind them now.'));
});

test("the owner's words: found only in the messages of theirs the manager answers, whole and with no \"no\" going with them, however quoted", async () => {
  const { needsSettings, ownerWordsFound } = await import('../src/needs.mjs');
  const at = Date.parse('2026-11-27T10:00:00Z');
  const conversation = [
    { who: 'you', text: 'Liberei o arquivo no antivírus, pode seguir.', at: '2026-11-27T09:50:00Z' },
    { who: 'manager', text: 'ok, done it', at: '2026-11-27T09:51:00Z' },
    { who: 'agent', text: 'I did it myself', at: '2026-11-27T09:52:00Z' },
    { who: 'you', text: 'old yes', at: '2026-11-25T09:00:00Z' },
  ];
  assert.ok(ownerWordsFound('"liberei o arquivo  no antivírus"', conversation, at), 'quotes, case and spaces do not matter');
  assert.ok(ownerWordsFound('Liberei o arquivo no antivírus, pode seguir.', conversation, at));
  assert.equal(ownerWordsFound('ok, done it', conversation, at), null, "the manager's own words are not the owner's");
  assert.equal(ownerWordsFound('I did it myself', conversation, at), null, "an agent's message is not the owner's");
  assert.equal(ownerWordsFound('old yes', conversation, at), null, 'older than a day');
  assert.equal(ownerWordsFound('"', conversation, at), null, 'no words');
  // Whole words, with no "no" going with them: before them in their part of the sentence (or anywhere before, for a
  // "que" part), right after them, in a "but not" after them, or in the words themselves.
  const said = text => [{ who: 'you', text, at: '2026-11-27T09:55:00Z' }];
  assert.equal(ownerWordsFound('de', said('Pode fechar o PR 61'), at), null, 'a piece of a word');
  assert.equal(ownerWordsFound('ok', said('Vou ler o book depois'), at), null);
  assert.ok(ownerWordsFound('ok', said('Ok, pode abrir'), at));
  assert.equal(ownerWordsFound('abra o PR', said('Não abra o PR ainda'), at), null, 'a "no" right before the words');
  assert.equal(ownerWordsFound('abra o PR', said('nao quero que abra o PR'), at), null);
  assert.equal(ownerWordsFound('open the pull request', said("Don't open the pull request yet"), at), null);
  assert.ok(ownerWordsFound('pode abrir o PR', said('Não, pode abrir o PR'), at), 'a "no" in another part of the sentence');
  assert.ok(ownerWordsFound('Abra o PR', said('Abra o PR. Não feche o 61.'), at));
  assert.equal(ownerWordsFound('Não abra o PR', said('Não abra o PR ainda'), at), null, 'words that hold a "no" are no yes');
  assert.equal(ownerWordsFound('abra o PR', said('Eu não quero, por enquanto, que abra o PR'), at), null, 'a "que" part goes on from the "no" before it');
  assert.equal(ownerWordsFound('pode abrir', said('Pode abrir não, espera'), at), null, 'a "no" right after the words');
  assert.equal(ownerWordsFound('abra o PR', said('Abra o PR, mas não agora'), at), null, 'a "but not" after them');
  assert.ok(ownerWordsFound('pode abrir', said('Não tem problema, pode abrir'), at));
  assert.ok(ownerWordsFound('pode abrir', said('Não sei se dá tempo mas pode abrir'), at), 'a "but" turns the "no" before it');
  assert.ok(ownerWordsFound('pode abrir', said('Não sei se dá tempo, mas pode abrir'), at));
  // Only the owner's messages the manager's answer is about (answeredOwner): never the news, an agent's message or an older one.
  const { answeredOwner, chat } = await import('../src/manager.mjs');
  const before = { responding: chat.responding, renewing: chat.renewing, interrupting: chat.interrupting, answered: chat.answered };
  try {
    const yes = { text: 'Pode abrir o PR', at: '2026-12-08T10:00:00Z' };
    Object.assign(chat, { responding: true, renewing: false, answered: [
      yes,
      { from: 'chiefmate', events: [{ kind: 'pr_ready', text: 'Abra o PR' }], at: '2026-12-08T10:01:00Z' },
      { from: 'agent', sender: 'lead', text: 'Abra o PR', at: '2026-12-08T10:02:00Z' },
    ] });
    assert.deepEqual(answeredOwner(), [{ who: 'you', ...yes }], "neither the news nor an agent's message is the owner's");
    chat.answered.push({ text: 'E feche o 61', at: '2026-12-08T10:03:00Z' });
    assert.equal(answeredOwner().length, 2, 'a message that reached the answer on the way counts');
    chat.renewing = true;
    assert.deepEqual(answeredOwner(), [], 'not in the renewal of the conversation');
    Object.assign(chat, { renewing: false, interrupting: true });
    assert.deepEqual(answeredOwner(), [], 'not in an answer the owner is interrupting');
    chat.interrupting = false;
    Object.assign(chat, { renewing: false, answered: [{ from: 'chiefmate', events: [], at: '2026-12-08T10:04:00Z' }] });
    assert.deepEqual(answeredOwner(), [], 'an answer to news alone has none');
    chat.responding = false;
    assert.deepEqual(answeredOwner(), [], 'not outside an answer');
  } finally {
    Object.assign(chat, before);
  }
  assert.deepEqual(needsSettings({}), { maxWaitMinutes: 30, parkAfterMinutes: 15, onCall: false }, 'a step waits 30 minutes at most; the on-call is off');
  assert.equal(needsSettings({ needs_you: { max_wait_minutes: 120 } }).maxWaitMinutes, 120, 'a longer wait of the settings stays');
  assert.equal(needsSettings({ needs_you: { on_call: 'yes' } }).onCall, false, 'only true turns the on-call on');
  assert.equal(needsSettings({ needs_you: { park_after_minutes: 0 } }).parkAfterMinutes, 0, '0 turns the away parking off');
  assert.equal(needsSettings({ needs_you: { park_after_minutes: 30 } }).parkAfterMinutes, 30);
});

test('the manager settles a call itself only as data, an action it did or a level 1 choice; level 2 or 3 stays with the owner', async () => {
  const { settleBlock } = await import('../src/needs.mjs');
  const toAct = { what: 'Which folder holds the backups?' };
  const question = { what: 'Blue or green button?', options: ['Blue', 'Green'] };
  assert.equal(settleBlock({ what: 'The backups are in D:/backup (from the settings)', as: 'data' }, toAct), null, 'data the manager has');
  assert.equal(settleBlock({ what: 'I lifted the hold and resumed the run', as: 'action' }, toAct), null, 'an action the manager did');
  assert.equal(settleBlock({ what: 'Blue, as the rest of the page', as: 'choice', level: '1' }, question), null, 'a level 1 choice within the run');
  assert.equal(settleBlock({ what: 'Blue', as: 'choice', level: 1 }, toAct), null);
  assert.match(settleBlock({ what: 'Blue', as: 'choice', level: 2 }, question), /level 2 call stays with the owner/, 'a level 2 question is refused');
  assert.match(settleBlock({ what: 'Delete it', as: 'choice', level: '3' }, question), /level 3 call stays with the owner/, 'a level 3 question is refused');
  assert.match(settleBlock({ what: 'Here it is', as: 'data', level: 2 }, toAct), /level 2/, 'data the manager itself calls level 2 is refused too');
  assert.match(settleBlock({ what: 'Blue', as: 'choice' }, question), /--level 1/, 'a choice without its level is refused');
  assert.match(settleBlock({ what: 'Blue', as: 'data' }, question), /question with options is a choice/, 'a question with options passed off as data');
  assert.match(settleBlock({ what: 'Done', as: 'guess' }, toAct), /data, action or choice/);
  assert.match(settleBlock({ what: 'Done', as: 'data', level: 'high' }, toAct), /1, 2 or 3/);
  assert.match(settleBlock({ what: '  ', as: 'data' }, toAct), /--resolved/, 'nothing said of what was done');
});

test('a parked step resumes with what the owner answered, and knows its working copy was shared', async () => {
  const { pauseAbout, updatedTurn } = await import('../src/runs.mjs');
  const run = { requests: [
    { id: 'a', what: 'Allow the file', status: 'done', by: 'manager', ownerSaid: 'liberei' },
    { id: 'b', what: 'Resend or SES?', status: 'done', by: 'owner', answer: 'SES', note: 'cheaper' },
    { id: 'c', what: 'Sign in', status: 'open' },
    { id: 'd', what: 'Confirm', status: 'done', by: 'owner' },
    { id: 'e', what: 'Which port?', status: 'done', by: 'manager', resolved: { what: 'Port 4321', as: 'data' } },
  ] };
  assert.match(pauseAbout(run, { why: 'park', request: 'e' }), /manager settled your request "Which port\?" itself, without the owner: Port 4321/);
  const { decisionLines } = await import('../src/resume.mjs');
  assert.match(decisionLines([run.requests[4]], 'Ana')[1], /The manager settled it itself, without Ana: "Port 4321"\.$/, "a call the manager settled is not told as the owner's answer");
  assert.match(pauseAbout(run, { why: 'park', request: 'a' }), /conversation with the manager.*"liberei"/);
  assert.match(pauseAbout(run, { why: 'park', request: 'b' }), /SES — cheaper/);
  assert.match(pauseAbout(run, { why: 'park', request: 'c' }), /not answered/);
  assert.match(pauseAbout(run, { why: 'park', request: 'd' }), /did what you asked/);
  assert.equal(pauseAbout(run, { why: 'update' }), '');
  const turn = updatedTurn([], { owner: 'Ana' }, 'park', '', pauseAbout(run, { why: 'park', request: 'b' }));
  assert.match(turn, /parked your run while it waited for Ana/);
  assert.match(turn, /another run of this project may have used the working copy/);
  assert.match(updatedTurn([], {}, 'quarantine', '', 'the file was C:/x/a.txt'), /quarantined by the antivirus \(the file was C:\/x\/a\.txt\)/);
});

test('a probable antivirus quarantine: the paths an error names, files gone or unreadable, deliberate removals left out', async () => {
  const { blockedPaths, fileState, lostFile, writtenSuspects } = await import('../src/quarantine.mjs');
  const dir = path.join(temp, 'quarantine');
  write(path.join(dir, 'src', 'ok.txt'), 'here');
  const inDir = (...p) => path.resolve(dir, ...p);
  assert.deepEqual(blockedPaths('error: unable to create file src/app.js: Permission denied\nfatal: cannot go on', dir), [inDir('src/app.js')]);
  assert.deepEqual(blockedPaths(`error: unable to index file '${inDir('lib', 'x.dll')}': Invalid argument`, dir), [inDir('lib/x.dll')]);
  assert.deepEqual(blockedPaths(`EPERM: operation not permitted, open '${inDir('a.bin')}'`, dir), [inDir('a.bin')]);
  assert.deepEqual(blockedPaths('error: open("tools/run.ps1"): Permission denied', dir), [inDir('tools/run.ps1')]);
  assert.deepEqual(blockedPaths('error: unable to create file ../outside.txt: Permission denied', dir), [], 'a path outside the working copy');
  assert.deepEqual(blockedPaths('fatal: not a git repository', dir), []);
  assert.equal(fileState(inDir('src', 'ok.txt')), 'ok');
  assert.equal(fileState(inDir('src', 'gone.txt')), 'missing');
  assert.equal(fileState(inDir('src')), 'ok', 'a folder is not a lost file');
  const noWait = { wait: async () => {}, ask: async () => null };
  assert.deepEqual(await lostFile([inDir('src', 'ok.txt'), inDir('src', 'gone.txt')], noWait), { file: inDir('src', 'gone.txt'), state: 'missing' });
  assert.equal(await lostFile([inDir('src', 'ok.txt')], noWait), null);
  // A file a later command names, or one written before a command that can remove or move files, doesn't count (done
  // on purpose); one written again after it does, and so does one followed only by other commands.
  const writes = [
    { file: inDir('src', 'gone.txt'), seq: 1 }, { file: inDir('tmp.txt'), seq: 3 }, { file: inDir('again.txt'), seq: 3 }, { file: inDir('again.txt'), seq: 6 },
    { file: path.join(temp, 'elsewhere.txt'), seq: 6 },
  ];
  assert.deepEqual(writtenSuspects(writes, [{ text: 'Ran: npm test', seq: 2 }, { text: 'Ran: type tmp.txt', seq: 4 }], dir), [inDir('src', 'gone.txt'), inDir('again.txt')]);
  assert.deepEqual(writtenSuspects(writes, [{ text: 'Ran: git checkout -- .', seq: 5 }], dir), [inDir('again.txt')]);
  assert.deepEqual(writtenSuspects(writes, [{ text: 'Ran: Remove-Item build -Recurse', seq: 2 }], dir), [inDir('tmp.txt'), inDir('again.txt')]);
  assert.deepEqual(writtenSuspects(writes, [{ text: `node -e "require('fs').rmSync('build', { recursive: true })"`, seq: 2 }], dir), [inDir('tmp.txt'), inDir('again.txt')]);
  assert.deepEqual(writtenSuspects(writes, [{ text: 'Deleted src/gone.txt', seq: 2 }], dir), [inDir('tmp.txt'), inDir('again.txt')], "a deletion names its file");
  // The crew's scratch files (.tmp, at any depth) never count; a name that only starts with ".tmp" does.
  const scratch = [{ file: inDir('.tmp', 'pt.json'), seq: 1 }, { file: inDir('ui', '.TMP', 'x.js'), seq: 1 }, { file: inDir('.tmpx', 'a.txt'), seq: 1 }];
  assert.deepEqual(writtenSuspects(scratch, [], dir), [inDir('.tmpx', 'a.txt')]);
  // The real false alarm: the removal at the end of a long command, past the logbook's clipped line, still counts.
  const { describeAction, shellCommand } = await import('../src/claude.mjs');
  const long = `cd ${'/c/Users/someone/Documents/GitHub/project/workspaces/project'} && npm run check && npm run smoke && git add -A && git commit -q -m "A change" && rm -rf build`;
  const built = [{ file: inDir('build', 'out.json'), seq: 1 }];
  assert.deepEqual(writtenSuspects(built, [{ text: describeAction('Bash', { command: long }, dir), seq: 2 }], dir), [inDir('build', 'out.json')], "the logbook's clipped line misses it");
  assert.equal(shellCommand('Bash', { command: long }), long);
  assert.deepEqual(writtenSuspects(built, [{ text: shellCommand('Bash', { command: long }), seq: 2 }], dir), []);
  assert.equal(shellCommand('PowerShell', { command: 'Remove-Item build -Recurse' }), 'Remove-Item build -Recurse');
  assert.equal(shellCommand('Write', { file_path: 'a.txt' }), null);
});

test("Microsoft Defender, when it can be asked, clears a lost file it has no record of; another antivirus can't be asked", async () => {
  const { defenderAnswer, lostFile } = await import('../src/quarantine.mjs');
  const dir = path.join(temp, 'quarantine-defender');
  mkdirSync(dir, { recursive: true });
  const gone = path.resolve(dir, 'gone.js');
  const other = path.resolve(dir, 'other.js');
  assert.deepEqual(defenderAnswer(JSON.stringify({ alone: true, found: ['file:_C:\\a\\b.js'] })), { found: ['file:_C:\\a\\b.js'] });
  assert.deepEqual(defenderAnswer(JSON.stringify({ alone: true, found: 'file:_C:\\a\\b.js' })), { found: ['file:_C:\\a\\b.js'] }, 'one detection, not in a list');
  assert.deepEqual(defenderAnswer(JSON.stringify({ alone: true })), { found: [] });
  for (const text of [JSON.stringify({ alone: false, found: [] }), '', 'not json', 'null']) assert.equal(defenderAnswer(text), null, text);
  const asking = found => {
    const ask = async () => (ask.calls++, found && { found });
    ask.calls = 0;
    return ask;
  };
  const cleared = [];
  const options = ask => ({ wait: async () => {}, ask, cleared: file => cleared.push(file) });
  // Defender guards alone and has no record of either: no quarantine, each told, Defender asked once.
  const none = asking([`file:_${gone}.bak`]);
  assert.equal(await lostFile([gone, other], options(none)), null);
  assert.deepEqual(cleared, [gone, other]);
  assert.equal(none.calls, 1);
  // Its record names the file (whatever the case, inside an archive too, or downloaded): a quarantine.
  for (const resource of [`file:_${gone.toUpperCase()}`, `containerfile:_${gone}`, `file:_${gone}->inner.js`, `file:_\\\\?\\${gone}`, `webfile:_${gone}|https://example.com/gone.js|pid:4242,ProcessStart:1`]) {
    assert.deepEqual(await lostFile([gone], options(asking([resource]))), { file: gone, state: 'missing' }, resource);
  }
  // Through a junction, Defender names the file in its real folder.
  linkDir(dir, path.join(temp, 'quarantine-junction'));
  const linked = path.join(temp, 'quarantine-junction', 'gone.js');
  assert.deepEqual(await lostFile([linked], options(asking([`file:_${path.join(realpathSync.native(dir), 'gone.js')}`]))), { file: linked, state: 'missing' });
  // No way to ask (another antivirus, such as Bitdefender, or no answer): the step's own actions decide, as before.
  assert.deepEqual(await lostFile([gone], options(asking(null))), { file: gone, state: 'missing' });
  assert.deepEqual(await lostFile([gone], options(async () => { throw new Error('no PowerShell'); })), { file: gone, state: 'missing' });
  assert.equal(cleared.length, 2);
});

test("a local merge saves the clone's changed tracked files first, only when nothing conflicts, never the untracked ones", async () => {
  const { savePendingFirst, SAVE_MESSAGE } = await import('../src/merge.mjs');
  const repo = path.join(temp, 'save-pending');
  mkdirSync(repo, { recursive: true });
  const git = (...args) => gitIn(repo, ...args);
  git('init', '-q', '-b', 'main');
  for (const f of ['a.txt', 'b.txt']) writeFileSync(path.join(repo, f), `${f}\n`);
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  git('checkout', '-q', '-b', 'work');
  writeFileSync(path.join(repo, 'b.txt'), 'the run\n');
  git('commit', '-q', '-am', 'the run');
  git('checkout', '-q', 'main');
  const start = git('rev-parse', 'HEAD');
  // A change to the same file as the branch: refused, nothing saved, the change still there.
  writeFileSync(path.join(repo, 'b.txt'), 'the owner\n');
  await assert.rejects(savePendingFirst({ dir: repo, branch: 'work' }), e => e.conflict && /conflict/.test(e.message));
  assert.equal(git('rev-parse', 'HEAD'), start, 'nothing committed on a conflict');
  assert.equal(readFileSync(path.join(repo, 'b.txt'), 'utf8'), 'the owner\n');
  git('checkout', '-q', '--', 'b.txt');
  // A change elsewhere, plus an untracked file: only the tracked change is saved, with the neutral message.
  writeFileSync(path.join(repo, 'a.txt'), 'the owner\n');
  writeFileSync(path.join(repo, 'notes.txt'), 'mine\n');
  const saved = await savePendingFirst({ dir: repo, branch: 'work' });
  assert.deepEqual(saved.files, ['a.txt']);
  assert.equal(git('log', '-1', '--format=%s'), SAVE_MESSAGE);
  assert.doesNotMatch(SAVE_MESSAGE, /chiefmate/i);
  assert.equal(git('show', '--name-only', '--format=', 'HEAD'), 'a.txt');
  assert.equal(git('status', '--porcelain'), '?? notes.txt', 'the untracked file is left as it was');
  // A merge under way: refused.
  git('checkout', '-q', '-b', 'side', start);
  writeFileSync(path.join(repo, 'a.txt'), 'side\n');
  git('commit', '-q', '-am', 'side');
  git('checkout', '-q', 'main');
  try {
    git('merge', 'side');
  } catch {
    // the conflict is the point
  }
  await assert.rejects(savePendingFirst({ dir: repo, branch: 'work' }), e => e.conflict && /under way/.test(e.message));
  git('merge', '--abort');
});

test("a pull request that is no run's is merged only when it is the owner's own, as it was shown", async () => {
  const { mergePr, prRef, previewPr } = await import('../src/merge.mjs');
  const { saveRun } = await import('../src/store.mjs');
  assert.deepEqual(prRef('Team/Site#7'), { repo: 'team/site', number: 7, url: 'https://github.com/Team/Site/pull/7' });
  assert.equal(prRef('https://github.com/team/site/pull/7/files').number, 7);
  for (const bad of ['', 'team/site', '#7', '--yes', 'https://example.com/team/site/pull/7', 'team/site#7 --admin', '-x/..', 'a/b/c#1']) assert.equal(prRef(bad), null, bad);

  const config = { projects: {
    site: { name: 'Site', repository: 'https://github.com/Team/Site.git' }, other: { repository: 'team/other', merge_by_owner: false },
    book: { repository: 'team/book', deliver: 'local' },
  } };
  const head = 'abcdef0123456789abcdef0123456789abcdef01';
  const open = {
    title: 'A fix', state: 'OPEN', isDraft: false, author: { login: 'Team' }, baseRefName: 'main', headRefName: 'fix', headRefOid: head, isCrossRepository: false, mergeable: 'MERGEABLE',
    statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS', conclusion: '' }, { state: 'FAILURE' }], changedFiles: 2, additions: 5, deletions: 1,
  };
  // A made-up GitHub: the merge changes its state unless told otherwise.
  const fake = (pr = {}, { merge = { code: 0, output: '' }, then = 'MERGED', login = 'team' } = {}) => {
    const calls = [];
    const now = { ...open, ...pr };
    const gh = async (...args) => {
      calls.push(args.join(' '));
      if (args[0] === 'api') return { code: 0, output: `${login}\n` };
      if (args[1] === 'view') return now.state === null ? { code: 1, output: 'no answer' } : { code: 0, output: `${JSON.stringify(now)}\nA new release of gh is available\n` };
      now.state = then;
      return merge;
    };
    return { calls, gh, settled: [], merged: () => calls.some(c => c.startsWith('pr merge')) };
  };
  const merge = (f, text = 'team/site#7', options = { by: 'manager', head: head.slice(0, 12) }) => mergePr(text, options, config, { gh: f.gh, settle: p => f.settled.push(p) });

  const seen = await previewPr('team/site#7', config, fake());
  assert.equal(seen.project, 'site');
  assert.equal(seen.head, head);
  assert.deepEqual(seen.checks, { total: 3, failed: 1, pending: 1 });

  const good = fake();
  const done = await merge(good);
  assert.equal(done.merged.by, 'manager');
  assert.ok(good.calls.includes(`pr merge https://github.com/team/site/pull/7 --merge --match-head-commit ${head}`), good.calls.join('\n'));
  assert.deepEqual(good.settled, ['site']);
  // gh lost the answer of a merge that went through.
  assert.ok((await merge(fake({}, { merge: { code: 1, output: 'timeout' } }))).merged);

  // Refused before anything is asked of GitHub to change.
  const refused = [
    ['of no project', fake(), 'team/nothing#1', /No project/], ['reviewed by someone else', fake(), 'team/other#1', /Someone else/],
    ['of a local delivery', fake(), 'team/book#1', /delivers locally/], ["not the owner's", fake({ author: { login: 'stranger' } }), undefined, /not the owner's own/],
    ['of a fork', fake({ isCrossRepository: true }), undefined, /not the owner's own/], ['a draft', fake({ isDraft: true }), undefined, /draft/],
    ['merged already', fake({ state: 'MERGED' }), undefined, /already merged/], ['closed', fake({ state: 'CLOSED' }), undefined, /is closed/],
    ['in conflict', fake({ mergeable: 'CONFLICTING' }), undefined, /conflicts with main/], ['with no gh account', fake({}, { login: '' }), undefined, /did not say/],
    ['not shown by GitHub', fake({ state: null }), undefined, /did not show/],
  ];
  for (const [what, f, text, why] of refused) {
    await assert.rejects(merge(f, text), why, what);
    assert.ok(!f.merged(), `merged one ${what}`);
  }
  for (const [options, why] of [[{ by: 'manager' }, /Look at it first/], [{ head: 'abc' }, /Look at it first/], [{ head: 'fffffff' }, /changed since/]]) {
    const f = fake();
    await assert.rejects(merge(f, undefined, options), why);
    assert.ok(!f.merged());
  }
  // GitHub refuses it, or only takes the request: not a merge.
  for (const [f, why] of [[fake({}, { merge: { code: 1, output: 'Head branch was modified' }, then: 'OPEN' }), /Head branch was modified/], [fake({}, { then: 'OPEN' }), /has not merged/]]) {
    await assert.rejects(merge(f), why);
    assert.deepEqual(f.settled, []);
  }

  // A run's pull request goes through its run.
  saveRun({ id: 'pr-of-a-run', project: 'site', status: 'done', pullRequest: 'https://github.com/team/site/pull/8', steps: [] });
  try {
    await assert.rejects(merge(fake(), 'Team/Site#8'), /merge pr-of-a-run/);
  } finally {
    rmSync(path.join(DATA, 'runs', 'pr-of-a-run.json'), { force: true });
  }
});

// ---------- The team leads: the delegated review and the crew writing to its lead first (src/leads.mjs) ----------

// A project whose lead does the final review of level 1 runs, one whose lead only reviews first, and one with no lead.
const leadConfig = {
  owner: 'Someone',
  projects: {
    site: { name: 'Site', lead: { name: 'Site lead' }, checks: ['npm test'] },
    quiet: { name: 'Quiet', lead: { name: 'Quiet lead', delegated_review: false } },
    plain: { name: 'Plain' },
  },
};
const leadCrew = {
  manager: { id: 'manager', name: 'Chiefmate' }, lead: { id: 'lead', name: 'Site lead', lead: true },
  generalist: { id: 'generalist', name: 'Generalist', role: 'Any task' }, designer: { id: 'designer', name: 'Designer', role: 'The look' },
};
// A level 1 task of the project, its member's step done, the lead's review next and the manager's review planned.
const levelOne = (more = {}) => ({
  id: 'lead-run', kind: 'task', project: 'site', title: 'Fix the header', instruction: 'Fix the header', level: 1,
  steps: [{ agent: 'generalist', part: 'Fix the header', status: 'done', report: 'Done.', tool: 'codex' }, leadReviewStep()],
  review: { agent: 'manager', part: 'Review the work', status: 'pending' }, ...more,
});
// The lead's next review: marked as it starts, then done with its decision block (or with the report given).
function leadReview(run, decision, { report = null, status = 'done' } = {}) {
  const step = run.steps.find(s => s.agent === 'lead' && s.role === 'review' && s.status === 'pending');
  markReview(run, step, leadConfig);
  Object.assign(step, { status, report: report ?? `My review.\n\n## Team lead's verdict\nRecommendation: approve.\n\n~~~chiefmate-review\n${JSON.stringify(decision)}\n~~~` });
  return { step, ...applyReview(run, step, leadCrew) };
}

test("delegated review: in a level 1 run the lead's approval is final once the checks pass, and the manager gets only its verdict", () => {
  assert.equal(delegatedReview(levelOne(), leadConfig), true);
  assert.equal(delegatedReview(levelOne({ level: 2 }), leadConfig), false, "level 2 is the manager's");
  assert.equal(delegatedReview(levelOne({ level: null }), leadConfig), false, "no level: the manager's");
  assert.equal(delegatedReview(levelOne({ review: null }), leadConfig), false, 'no final review planned: the lead only reviews first');
  assert.equal(delegatedReview(levelOne({ review: { agent: 'designer', part: 'Review it', status: 'pending' } }), leadConfig), false, "a mission's own reviewer keeps its review");
  assert.equal(delegatedReview(levelOne({ project: 'quiet' }), leadConfig), false, '"delegated_review": false turns it off');
  assert.equal(delegatedReview(levelOne({ project: 'plain' }), leadConfig), false, 'no lead, as before');
  assert.deepEqual([leadReviews(leadConfig, 'site'), leadReviews(leadConfig, 'quiet'), leadReviews(leadConfig, 'plain'), leadReviews({ projects: { x: { lead: true } } }, 'x')], [true, false, false, true]);

  const run = levelOne();
  const { step, decision, why } = leadReview(run, { decision: 'approve', note: 'Header fixed and checked' });
  assert.equal(step.final, true);
  assert.match(step.part, /Final review/);
  assert.deepEqual([decision, why], ['approve', null]);
  assert.doesNotMatch(step.report, /chiefmate-review/, 'the decision block is taken out of the text that goes to the owner');
  assert.equal(awaitsDelegation(run), true);
  const prompt = leadLines({ run, step, agents: leadCrew, memory: '', base: 'main', project: leadConfig.projects.site, owner: 'Someone', lang: 'en' }).join('\n');
  for (const part of ['~~~chiefmate-review', "Team lead's verdict", '"kind": "error"', '`npm test`', 'never merge, push or publish', '`designer` (Designer']) assert.ok(prompt.includes(part), `the lead's final review prompt lacks ${part}`);
  assert.doesNotMatch(prompt, /The mission's final review/, "a task has no mission's review");
  // A mission's run (scheduled ones get the mission's level 1): the lead's final review carries the mission's own review.
  const missionRun = levelOne({ kind: 'mission', mission: 'weekly', instruction: null, review: { agent: 'manager', part: 'Open five sources per article.', status: 'pending' } });
  const missionPrompt = leadLines({ run: missionRun, step, agents: leadCrew, memory: '', base: 'main', project: leadConfig.projects.site }).join('\n');
  assert.ok(missionPrompt.includes("## The mission's final review") && missionPrompt.includes('Open five sources per article.'), "the lead's final review of a mission lacks the mission's review");

  // The checks pass: the manager's review is skipped, and the lead's report is the text of the pull request.
  assert.equal(settleDelegation(run, { delegated: true, checks: [{ command: 'npm test', ok: true }] }), true);
  assert.deepEqual([run.review.status, run.review.delegated], ['skipped', true]);
  assert.deepEqual(reviewedBy(run), { agent: 'lead', delegated: true, rounds: 1, why: null });
  assert.equal(finalStep(run), step);
  assert.deepEqual(verdictIn("# Fix\n\nDone.\n\n## Team lead's verdict\nRecommendation: approve.\n\n## Other\nx"), { text: 'Recommendation: approve.', by: 'lead' });
  assert.deepEqual(verdictIn('### Parecer do chefe de equipe\nAprovar com ressalvas.'), { text: 'Aprovar com ressalvas.', by: 'lead' });
  assert.deepEqual(verdictIn("## Manager's verdict\nApprove."), { text: 'Approve.', by: 'manager' });
  // The tools' record: a delegated run the lead approved at once was not corrected.
  assert.equal(qualityRecords({ ...run, status: 'done' })[0].corrected, false);
});

test('delegated review: the lead sends the work back with what to fix, the crew fixes it and the lead reviews again, at most twice', () => {
  const run = levelOne();
  const first = leadReview(run, { decision: 'return', fixes: [{ agent: 'Designer', task: 'Align the logo', kind: 'error' }, { agent: 'nobody', task: 'x' }], note: 'The logo is off' });
  assert.deepEqual([first.decision, first.why], ['return', null]);
  assert.deepEqual(run.steps.map(s => `${s.agent}${s.fix ? `/fix${s.fix}` : ''}${s.role ? `/${s.role}${s.round ?? ''}` : ''}`), ['generalist', 'lead/review', 'designer/fix1', 'lead/review2']);
  assert.deepEqual([run.steps[2].part, run.steps[2].by, run.steps[2].fixKind], ['Align the logo', 'lead', 'error'], 'a fix keeps its kind, for the record');
  assert.deepEqual(run.lead.reviews[0].dropped, ['nobody: x (not in the crew)']);
  assert.equal(awaitsDelegation(run), false, 'nothing approved yet');
  const lead = leadCrew.lead;
  const fixPrompt = memberLines({ run, step: run.steps[2], lead, memory: '' }).join('\n');
  assert.ok(fixPrompt.includes(`fix round 1 of at most ${MAX_ROUNDS}`) && fixPrompt.includes('Your team lead (Site lead)'), 'a fix does not say it comes from the lead');
  assert.equal(askedBy(run, run.steps[2]).by, 'lead', "a fix's bubble says the lead asked for it");

  run.steps[2].status = 'done';
  leadReview(run, { decision: 'return', fixes: [{ agent: 'designer', task: 'The logo is still off' }] });
  assert.equal(run.steps.filter(s => s.fix === 2).length, 1);
  const last = run.steps.at(-1);
  assert.deepEqual([last.agent, last.round], ['lead', 3]);
  markReview(run, last, leadConfig);
  assert.match(leadLines({ run, step: last, agents: leadCrew, memory: '', base: 'main' }).join('\n'), /may not send it back again/);

  // A third time is too many: the manager reviews it, with the lead's rounds.
  run.steps.filter(s => s.status === 'pending' && s.fix).forEach(s => (s.status = 'done'));
  const third = leadReview(run, { decision: 'return', fixes: [{ agent: 'designer', task: 'Again' }] });
  assert.equal(third.why, 'rounds');
  assert.equal(run.steps.filter(s => s.fix).length, 2, 'no third round of fixes');
  assert.deepEqual([run.review.status, run.lead.escalated.why], ['pending', 'rounds']);
  const manager = finalReviewLines(run, lead).join('\n');
  assert.ok(manager.includes(`${MAX_ROUNDS} rounds of fixes were not enough`) && manager.includes('- Round 1: return (The logo is off); sent back: designer: Align the logo'), "the manager's review lacks the lead's rounds or why it came");
  run.review.status = 'done';
  assert.deepEqual(reviewedBy(run), { agent: 'manager', delegated: false, rounds: 3, why: 'rounds' });
  // The tools' record: sent back by the lead, so corrected.
  const fixed = levelOne();
  leadReview(fixed, { decision: 'return', fixes: [{ agent: 'designer', task: 'Align the logo' }] });
  fixed.steps[2].status = 'done';
  leadReview(fixed, { decision: 'approve' });
  settleDelegation(fixed, { delegated: true, checks: [] });
  const record = qualityRecords({ ...fixed, status: 'done' })[0];
  assert.deepEqual([record.corrected, record.note], [true, 'Align the logo']);
});

test('delegated review: the manager reviews when the lead escalates, the checks fail, the level changes or the review is unclear', () => {
  const asked = levelOne();
  assert.equal(leadReview(asked, { decision: 'escalate', note: 'It touches the payments' }).why, 'lead');
  assert.deepEqual([asked.lead.escalated.note, asked.review.status], ['It touches the payments', 'pending']);
  assert.match(finalReviewLines(asked, leadCrew.lead).join('\n'), /the team lead escalated it to you \(It touches the payments\)/);

  const failing = levelOne();
  leadReview(failing, { decision: 'approve' });
  assert.equal(settleDelegation(failing, { delegated: true, checks: [{ command: 'npm test', ok: false }, { command: 'npm run check', ok: true }] }), false);
  assert.deepEqual([failing.lead.escalated.why, failing.lead.escalated.note, failing.review.status, !!failing.review.delegated], ['checks', 'npm test', 'pending', false]);
  assert.equal(reviewedBy({ ...failing, review: { ...failing.review, status: 'done' } }).why, 'checks');

  const raised = levelOne();
  leadReview(raised, { decision: 'approve' });
  raised.level = 2;
  assert.equal(settleDelegation(raised, { delegated: delegatedReview(raised, leadConfig) }), false);
  assert.equal(raised.lead.escalated.why, 'level');

  assert.equal(leadReview(levelOne(), null, { report: 'I looked at it and it seems fine.' }).why, 'unclear', 'no decision block');
  const broken = levelOne();
  assert.equal(leadReview(broken, null, { report: '~~~chiefmate-review\n{decision: approve\n~~~' }).why, 'unclear');
  assert.match(broken.lead.escalated.note, /not valid JSON/);
  const strangers = levelOne();
  assert.equal(leadReview(strangers, { decision: 'return', fixes: [{ agent: 'nobody', task: 'x' }] }).why, 'unclear', 'sent back to nobody of the crew');
  assert.match(strangers.lead.escalated.note, /no fix a member of the crew can take; left out: nobody/);
  assert.equal(leadReview(levelOne(), null, { status: 'failed', report: '' }).why, 'failed');
  assert.equal(takeReview('~~~chiefmate-review\n{"decision": "maybe"}\n~~~', {}).error, 'unknown decision "maybe"');

  // Not delegated (level 2, or the project turned it off): the lead's review stays a first one, an opinion.
  for (const run of [levelOne({ level: 2 }), levelOne({ project: 'quiet' })]) {
    const step = run.steps[1];
    assert.equal(markReview(run, step, leadConfig), false);
    assert.match(step.part, /First review/);
    assert.match(leadLines({ run, step, agents: leadCrew, memory: '', base: 'main' }).join('\n'), /You do the first review/);
  }
});

test('the crew writes to its lead first: the lead answers or passes it on, and the manager sees one line per lead', () => {
  const file = path.join(temp, 'lead-inbox.json');
  const lead = leadCrew.lead;
  const question = toLead('site', { kind: 'message', text: 'Which logo size do we use?', agent: 'designer', run: 'lead-run', step: 1 }, file);
  const defect = toLead('site', { kind: 'defect', text: 'needs-you did not open the page. Expected: the page.', agent: 'generalist', run: 'lead-run', step: 2, defect: 7 }, file);
  assert.deepEqual([question.id, defect.id, defect.defect, openInbox('site', file).length], [1, 2, 7, 2]);
  assert.throws(() => toLead('site', { text: '  ' }, file), /Write a message/);
  const shown = inboxLines(openInbox('site', file)).join('\n');
  assert.ok(shown.includes('~~~crew-answers') && shown.includes('#1 (message') && shown.includes('#2 (defect #7 of Chiefmate'), "the lead's prompt lacks its crew's messages or how to answer");
  assert.deepEqual(inboxLines([]), []);
  assert.ok(leadLines({ run: levelOne(), step: leadReviewStep(), agents: leadCrew, memory: '', base: 'main', inbox: openInbox('site', file) }).join('\n').includes('Open messages from your crew'));

  // The lead's answers, taken out of its report: one answered, one passed on to the manager.
  const taken = takeAnswers('Review.\n\n~~~crew-answers\n[{"id": 1, "answer": "48 px, as in the memory."}, {"id": 2, "forward": "A real defect of needs-you"}, {"id": 9, "answer": "x"}]\n~~~\n');
  assert.equal(taken.report, 'Review.');
  const done = applyAnswers('site', taken.answers, { run: 'lead-run-2' }, file);
  assert.deepEqual([done.answered.map(x => x.id), done.forwarded.map(x => x.id)], [[1], [2]]);
  assert.deepEqual(readInbox('site', file).map(x => x.status), ['answered', 'forwarded']);
  assert.deepEqual(applyAnswers('site', taken.answers, {}, file), { answered: [], forwarded: [] }, 'an item is answered once');
  const answers = answerLines('site', lead, file);
  assert.ok(answers.join('\n').includes('Which logo size do we use?') && answers.join('\n').includes('48 px, as in the memory.'), "the crew doesn't learn the lead's answers");
  assert.ok(memberLines({ run: levelOne(), step: { agent: 'designer', part: 'x' }, lead, memory: '', answers }).join('\n').includes("The team lead's answers to the crew's messages"));

  // The manager (or the owner) takes one that can't wait; a handled one can't be taken.
  const urgent = toLead('site', { text: 'The build server is down.', agent: 'generalist' }, file);
  assert.throws(() => takeFromLead('site', 1, 'manager', file), /already handled/);
  assert.equal(takeFromLead('site', urgent.id, 'manager', file).status, 'taken');
  assert.throws(() => takeFromLead('site', 99, 'manager', file), /No message #99/);

  // One line per lead in the manager's situation, with what is open (not each message).
  const later = toLead('site', { text: 'May I rename the components folder?', agent: 'designer' }, file);
  const line = leadSituation('site', { name: 'Site lead', base: 'manager' }, null, null, null, { delegated: true, open: openInbox('site', file) });
  assert.ok(line.includes('final review of level 1 runs') && line.includes('1 message(s)') && line.includes(`#${later.id} designer: "May I rename`) && line.includes('inbox site take <n>'), `the lead's line is wrong: ${line}`);
  assert.match(leadSituation('quiet', { name: 'Quiet lead', base: 'manager' }, null, null, null, { delegated: false, open: [] }), /it does the first review, you the final one; nothing open from its crew/);
});

// ---------- The session's spending (src/spending.mjs) and the queue's fair turn (src/queue.mjs), on a fixed clock ----------

test("the session's modes: shortcuts fill both settings, a value changed by hand shows as custom, the week's pause stays", () => {
  assert.equal(sessionMode(1, null), 'save');
  assert.equal(sessionMode(1, SAFETY), 'save'); // no early pause and one at the margin pause alike
  assert.equal(sessionMode(3, SAFETY), 'normal');
  assert.equal(sessionMode(4, SPEND_TO), 'all');
  assert.equal(sessionMode(2, SAFETY), 'custom');
  assert.equal(sessionMode(1, 0.7), 'custom');
  // the settings' defaults are "normal"; what this installation holds today (1 at a time, 85%) is "save"
  assert.deepEqual(sessionNow({}, {}).configured, { parallel: 3, pause: null, limit: SAFETY, start: 0.7, mode: 'normal' });
  assert.equal(sessionNow({ max_parallel: 1, limits: { pause_at_5h_window: 0.85 } }, {}).mode, 'save');
  const file = path.join(temp, 'spending-modes.json');
  const saved = [];
  const notes = [];
  const config = { max_parallel: 3, limits: { pause_at_5h_window: 0.85, pause_at_plan_week: 0.9 } };
  const usage = { five_hour: { used: 0.2, resets: new Date(Date.now() + 3_600_000).toISOString() } };
  const change = body => changeSession(body, { config, file, usage, by: 'app', save: c => saved.push(structuredClone(c)), note: (by, changes) => notes.push([by, changes]) });
  assert.equal(change({ mode: 'save' }).mode, 'save');
  assert.equal(config.max_parallel, 1);
  assert.equal(config.limits.pause_at_5h_window, null);
  assert.equal(config.limits.pause_at_plan_week, 0.9);
  assert.equal(sessionNow(config, {}).limit, SAFETY);
  assert.deepEqual(notes.at(-1), ['app', { max_parallel: [3, 1], pause_at_5h_window: [0.85, null] }]);
  // by hand: custom
  assert.equal(change({ parallel: 2 }).mode, 'custom');
  assert.equal(change({ parallel: 1, pause: 0.6 }).mode, 'custom');
  assert.equal(effectiveLimits(config, {}).pause_at_5h_window, 0.6);
  assert.equal(change({ pause: 'off' }).mode, 'save');
  assert.equal(change({ mode: 'all' }).mode, 'all');
  assert.deepEqual([config.max_parallel, config.limits.pause_at_5h_window], [4, SPEND_TO]);
  assert.equal(change({ mode: 'normal' }).mode, 'normal');
  assert.deepEqual([config.max_parallel, config.limits.pause_at_5h_window, config.limits.pause_at_plan_week], [3, SAFETY, 0.9]);
  assert.equal(saved.length, 6);
  assert.throws(() => change({ mode: 'max' }), /save, normal or all/);
  assert.throws(() => change({ parallel: 5 }), /1 to 4|1 a 4/);
  assert.throws(() => change({ pause: 'much' }), /0.05 to 1|0.05 a 1/);
});

test("the queue's fair turn: the room goes to the project longest without running, in each project's order", () => {
  const at = '2026-11-27T12:00:00.000Z';
  const run = (id, project, created, extra = {}) => ({ id, project, created, status: 'queued', ...extra });
  // a long queue of one project, and a newer run of another
  const c1 = run('c1', 'chiefmate', '2026-11-27T08:00:00.000Z');
  const c2 = run('c2', 'chiefmate', '2026-11-27T08:30:00.000Z');
  const c3 = run('c3', 'chiefmate', '2026-11-27T09:00:00.000Z');
  const r1 = run('r1', 'riffdex', '2026-11-27T11:50:00.000Z');
  const queue = [c1, c2, c3, r1];
  const ran = lastRan([
    { project: 'chiefmate', started: '2026-11-27T10:00:00.000Z', ended: '2026-11-27T11:55:00.000Z' },
    { project: 'riffdex', started: '2026-11-26T09:00:00.000Z', ended: '2026-11-26T09:40:00.000Z' },
    { project: 'riffdex', created: at, status: 'canceled', ended: at }, // canceled before it ran: not a turn
  ]);
  assert.equal(ran.get('riffdex'), '2026-11-26T09:40:00.000Z');
  assert.deepEqual(pickNext(queue, [], 1, Date.parse(at), new Map(), ran).map(r => r.id), ['r1']);
  // riffdex ran last: chiefmate's oldest goes first, never its second one
  const after = new Map([['chiefmate', '2026-11-27T09:00:00.000Z'], ['riffdex', '2026-11-27T11:59:00.000Z']]);
  assert.deepEqual(pickNext(queue, [], 1, Date.parse(at), new Map(), after).map(r => r.id), ['c1']);
  // a project never run goes first; a run marked to go first (resumeFirst) before all
  const a1 = run('a1', 'acervo', '2026-11-27T11:58:00.000Z');
  assert.deepEqual(pickNext([...queue, a1], [], 2, Date.parse(at), new Map(), ran).map(r => r.id), ['a1', 'r1']);
  const back = { ...c2, resumeFirst: true };
  assert.deepEqual(pickNext([back, c1, c3, r1, a1], [], 1, Date.parse(at), new Map(), ran).map(r => r.id), ['c2']);
  // room for all: one per project, as before; a busy project waits
  assert.deepEqual(pickNext(queue, [], 3, Date.parse(at), new Map(), ran).map(r => r.id).sort(), ['c1', 'r1']);
  assert.deepEqual(pickNext(queue, ['riffdex'], 1, Date.parse(at), new Map(), ran).map(r => r.id), ['c1']);
  // the order shown: round by round, one per project
  assert.deepEqual(turnOrder([...queue, a1], ran).map(r => r.id), ['a1', 'r1', 'c1', 'c2', 'c3']);
  assert.deepEqual(turnOrder([...queue, a1, run('a2', 'acervo', '2026-11-27T11:59:00.000Z')], ran).map(r => r.id), ['a1', 'r1', 'c1', 'a2', 'c2', 'c3']);
});

test('the queue in one order: the runs placed by a move as given, then the fair turn for the rest; the spare counts only work that can start', () => {
  const at = Date.parse('2026-11-27T12:00:00.000Z');
  const run = (id, project, created, extra = {}) => ({ id, project, created, status: 'queued', ...extra });
  // A move (the owner's or the manager's) ranked every run then in the queue: that order stands, though riffdex has
  // gone longer without running than chiefmate.
  const c1 = run('c1', 'chiefmate', '2026-11-27T08:00:00.000Z', { rank: 0, movedBy: 'owner' });
  const c2 = run('c2', 'chiefmate', '2026-11-27T08:30:00.000Z', { rank: 1 });
  const r1 = run('r1', 'riffdex', '2026-11-27T09:00:00.000Z', { rank: 2 });
  // queued after it: in turn among themselves, after the runs placed
  const r2 = run('r2', 'riffdex', '2026-11-27T11:00:00.000Z');
  const a1 = run('a1', 'acervo', '2026-11-27T11:10:00.000Z');
  const ran = new Map([['chiefmate', '2026-11-27T11:55:00.000Z'], ['riffdex', '2026-11-26T09:40:00.000Z']]);
  const queue = [c1, c2, r1, r2, a1];
  assert.deepEqual(turnOrder(queue, ran).map(r => r.id), ['c1', 'c2', 'r1', 'a1', 'r2']);
  assert.deepEqual(pickNext(queue, [], 1, at, new Map(), ran).map(r => r.id), ['c1']);
  assert.deepEqual(pickNext(queue, ['chiefmate'], 2, at, new Map(), ran).map(r => r.id), ['r1', 'a1']);
  // a run marked to go first still goes before them
  const back = run('b1', 'acervo', '2026-11-27T11:20:00.000Z', { resumeFirst: true, rank: 3 });
  assert.equal(turnOrder([back, ...queue], ran)[0].id, 'b1');
  assert.deepEqual(pickNext([back, ...queue], [], 1, at, new Map(), ran).map(r => r.id), ['b1']);
  // The session's spare: a run on hold, or one waiting for the owner's "Do now", is no work the crew can do now.
  const free = { mode: 'free', only: [], paused: [] };
  const work = [run('w1', 'a', '2026-11-27T10:00:00.000Z', { onHold: { by: 'owner' } }), run('w2', 'b', '2026-11-27T10:00:00.000Z'), run('w3', 'c', '2026-11-27T10:00:00.000Z', { status: 'running' })];
  assert.equal(projectsWithWork({}, work, [], free, null), 2);
  assert.equal(projectsWithWork({}, work, [], free, { run: 'w3', project: 'c', scope: 'all' }), 1);
});

test("the session's spare near its renewal: spent alone while the owner is away, offered once when present, back after the renewal", () => {
  assert.ok(NEWS_EVENTS.includes('session_spare') && HELD_WHILE_AWAY.includes('session_spare')); // told in the summary when back
  const at = Date.parse('2026-11-27T17:10:00.000Z');
  const resets = '2026-11-27T18:00:00.000Z'; // 50 minutes left
  const usage = { updated: '2026-11-27T17:09:00.000Z', five_hour: { used: 0.4, resets }, seven_day: { used: 0.6, resets: '2026-11-30T08:00:00.000Z' } };
  const samples = [{ at: '2026-11-27T16:00:00.000Z', used: 0.3, resets, running: 1 }];
  const config = { owner: 'Luan', max_parallel: 1, limits: { pause_at_5h_window: 0.85, pause_at_plan_week: 0.95 } };
  const runs = [{ id: 'x', project: 'chiefmate', status: 'running' }];
  // the estimate: 10% an hour with one run; 3 projects with work could spend about 3 times as fast
  const f = forecast({ usage, samples, session: sessionNow(config, {}), running: 1, capacity: 3, at });
  assert.equal(Math.round(f.pace * 100), 10);
  assert.equal(f.minutes, 50);
  assert.equal(Math.round(f.left * 100), 52);
  assert.equal(f.all.runs, 3);
  assert.equal(Math.round(f.all.left * 100), 35);
  assert.equal(f.worth, true);
  // far from the renewal, the margin is the owner's; with little left, nothing to do
  assert.equal(forecast({ usage: { ...usage, five_hour: { used: 0.4, resets: '2026-11-27T20:00:00.000Z' } }, samples: [], session: sessionNow(config, {}), running: 1, capacity: 3, at }).worth, false);
  assert.equal(forecast({ usage: { ...usage, five_hour: { used: 0.9, resets } }, samples: [], session: sessionNow(config, {}), running: 1, capacity: 3, at }).worth, false);

  const told = [];
  const report = (kind, text) => told.push([kind, text]);
  const notes = [];
  const note = (by, changes) => notes.push([by, changes]);
  const check = (file, extra = {}) => checkSpending({ config, usage, at, runs, capacity: 3, file, report, note, away: false, ...extra });
  // the plan's week at its pause holds the crew: nothing to spend, so nothing is offered nor spent (its pause stays)
  const weekFile = path.join(temp, 'spending-week.json');
  writeFileSync(weekFile, JSON.stringify({ samples }));
  const atPause = { ...usage, seven_day: { used: 0.95, resets: '2026-11-30T08:00:00.000Z' } };
  assert.deepEqual([check(weekFile, { usage: atPause }).offered, check(weekFile, { usage: atPause, away: true }).boosted], [false, false]);
  const heldStatus = spendingStatus(config, { usage: atPause, runs, items: [], data: readSpending(weekFile), at });
  assert.deepEqual([heldStatus.week_holds, heldStatus.offer], [true, null]);
  assert.equal(told.length, 0);
  // present: offered once per window, with its button's time; "not now" until the renewal
  const present = path.join(temp, 'spending-present.json');
  writeFileSync(present, JSON.stringify({ samples }));
  assert.equal(check(present).offered, true);
  assert.equal(told.length, 1);
  assert.match(told[0][1], /is here: the app offers "Spend all until/);
  assert.equal(check(present).offered, false);
  assert.equal(told.length, 1);
  const offer = spendingStatus(config, { usage, runs, items: [], data: readSpending(present), at }).offer;
  assert.equal(offer.until, resets);
  changeSession({ dismiss: true }, { config, file: present, usage, at, save: () => {}, note });
  assert.equal(spendingStatus(config, { usage, runs, items: [], data: readSpending(present), at }).offer, null);
  assert.equal(check(present, { away: true }).boosted, false); // "not now" holds while away too
  // its button: "all" until the renewal, then back by itself; a mode chosen meanwhile ends it
  const button = path.join(temp, 'spending-button.json');
  writeFileSync(button, JSON.stringify({ samples }));
  const boosted = changeSession({ boost: true }, { config, file: button, usage, at, by: 'app', save: () => {}, note });
  assert.deepEqual([boosted.mode, boosted.parallel, boosted.limit, boosted.configured.mode], ['all', 4, SPEND_TO, 'save']);
  assert.equal(changeSession({ mode: 'save' }, { config, file: button, usage, at, save: () => {}, note }).boost, null);

  // away: "all" until the renewal by itself, the safety margin included; the week's pause unchanged
  const away = path.join(temp, 'spending-away.json');
  writeFileSync(away, JSON.stringify({ samples }));
  assert.equal(check(away, { away: true }).boosted, true);
  assert.match(told.at(-1)[1], /is away, so Chiefmate put the session in "Spend all" until/);
  assert.deepEqual(notes.at(-1), ['away', { session_boost: [null, resets] }]);
  const data = readSpending(away);
  assert.deepEqual([sessionNow(config, data, at).parallel, effectiveLimits(config, data, at).pause_at_5h_window, effectiveLimits(config, data, at).pause_at_plan_week], [4, SPEND_TO, 0.95]);
  assert.equal(check(away, { away: true }).boosted, false); // once
  // renewed: the boost ends and the mode before it holds again
  const later = Date.parse(resets) + 60_000;
  const renewed = { updated: new Date(later).toISOString(), five_hour: { used: 0.01, resets: '2026-11-27T23:01:00.000Z' } };
  const end = checkSpending({ config, usage: renewed, at: later, runs, capacity: 3, file: away, report, note, away: true });
  assert.equal(end.ended?.until, resets);
  assert.deepEqual([sessionNow(config, readSpending(away), later).mode, effectiveLimits(config, readSpending(away), later).pause_at_5h_window], ['save', SAFETY]);
});

// ---------- The Claude accounts (src/accounts.mjs): each project on its own, with its own limits and sign-in ----------

test('Claude accounts: the list, the default, each project and session on its own account, never another in its place', async () => {
  const { accountData, accountEnv, findAccount, listAccounts, managerAccount, openingAccount, projectAccount, sessionAccount } = await import('../src/accounts.mjs');
  const { DATA } = await import('../src/util.mjs');
  // with no list, one account: Claude Code's own configuration, as before accounts
  const single = listAccounts({});
  assert.equal(single.length, 1);
  assert.deepEqual([single[0].id, single[0].configDir, single[0].default], ['main', null, true]);
  assert.deepEqual(accountEnv(single[0]), {});
  assert.equal(accountData(single[0]), DATA, "Claude Code's own configuration keeps its usage where it was");

  const dir = path.join(temp, 'claude-max');
  const config = {
    accounts: [{ id: 'team', name: 'Team' }, { id: 'Max', name: 'Max', config_dir: dir }, { id: 'max', name: 'twice' }, { id: 'bad id!' }],
    default_account: 'max', manager_account: 'team', sessions_account: 'team',
    projects: { site: {}, office: { account: 'team' }, lab: { account: 'max', sessions_account: 'max' }, typo: { account: 'maxx' } },
  };
  const list = listAccounts(config);
  assert.deepEqual(list.map(a => a.id), ['team', 'max'], 'an id seen before or invalid was kept');
  assert.equal(list.find(a => a.default).id, 'max');
  assert.equal(path.resolve(list[1].configDir), path.resolve(dir));
  assert.deepEqual(accountEnv(list[1]), { CLAUDE_CONFIG_DIR: path.resolve(dir) });
  assert.equal(accountData(list[1]), path.join(DATA, 'accounts', 'max'));
  assert.equal(projectAccount(config, 'site').id, 'max', 'a project without "account" is on the default one');
  assert.equal(projectAccount(config, 'office').id, 'team');
  assert.equal(managerAccount(config).id, 'team');
  // an account missing from the settings never runs, and no other account runs in its place
  const typo = projectAccount(config, 'typo');
  assert.ok(typo.missing);
  assert.throws(() => accountEnv(typo), /not in the settings/);
  assert.ok(findAccount(config, 'nobody').missing);
  // the owner's sessions: the choice, the profile, the project's sessions_account, the general one, then the project's
  assert.equal(openingAccount(config, { project: 'site' }).id, 'team', 'the sessions keep to the general sessions_account');
  assert.equal(openingAccount(config, { project: 'lab' }).id, 'max');
  assert.equal(openingAccount(config, { project: 'site', account: 'max' }).id, 'max');
  assert.equal(openingAccount(config, { project: 'office' }, 'max').id, 'max');
  assert.equal(openingAccount({ ...config, sessions_account: undefined }, { project: 'site' }).id, 'max', "without sessions_account, the project's account");
  // a session keeps the account it opened on; one from before accounts stays on Claude Code's own configuration
  assert.equal(sessionAccount(config, { account: 'max' }).id, 'max');
  assert.equal(sessionAccount(config, {}).id, 'team');
});

test("Claude accounts: the records from before accounts stay the legacy account's, also once it has a folder of its own", async () => {
  const { accountData, legacyAccount, listAccounts, sessionAccount, sharedAccounts } = await import('../src/accounts.mjs');
  const { planResets } = await import('../src/plan.mjs');
  const { profileOf, readerAccount } = await import('../src/usagepage.mjs');
  const { sharedLine } = await import('../src/manager.mjs');
  const { DATA } = await import('../src/util.mjs');
  const dir = id => path.join(temp, `claude-${id}`);
  const resets = [{ kind: 'full', expires: '2099-01-01T00:00:00.000Z', used: false }];
  const before = { owner: 'Ana', default_account: 'max', accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: dir('max') }], plan_resets: resets };
  // the move gives the Team seat a folder of its own and marks its entry: nothing of Chiefmate's moves
  const moved = { ...before, accounts: [{ id: 'team', name: 'Team', config_dir: dir('team'), legacy: true }, before.accounts[1]] };
  for (const config of [before, moved]) {
    const [team, max] = listAccounts(config);
    assert.deepEqual([team.legacy, max.legacy, legacyAccount(config).id], [true, false, 'team']);
    assert.equal(accountData(team), DATA, "the usage, spending and claude.ai reading of the legacy account stay where they were");
    assert.equal(accountData(max), path.join(DATA, 'accounts', 'max'));
    // only the path of the reading's browser profile is worked out: the folder itself is never touched
    assert.deepEqual([profileOf(team), profileOf(max)], [path.join(DATA, 'browser-profile'), path.join(DATA, 'accounts', 'max', 'browser-profile')]);
    assert.equal(readerAccount(config).id, 'team');
    assert.equal(sessionAccount(config, {}).id, 'team', 'a live session from before accounts stays on the legacy account');
    assert.equal(planResets(config)[0].account, 'team', 'a free reset recorded with no account is the legacy account\'s');
  }
  // the shared folder is flagged until the move, and for the manager in one line
  assert.deepEqual(sharedAccounts(before).map(a => a.id), ['team']);
  assert.match(sharedLine(before), /Team \(team\) runs on Claude Code's own folder \(~\/\.claude\), the same one Ana's terminal uses: a sign-in there .*replaces the account/);
  assert.deepEqual([sharedAccounts(moved), sharedLine(moved)], [[], null]);
  assert.deepEqual(sharedAccounts({}), [], 'one account with no list, as before accounts, is not flagged');
  // every account with a folder from the start: none is legacy, the records with no account go to the default one,
  // and each keeps its own data folder
  const own = { default_account: 'b', accounts: [{ id: 'a', config_dir: dir('a') }, { id: 'b', config_dir: dir('b') }] };
  assert.deepEqual([listAccounts(own).some(a => a.legacy), legacyAccount(own).id, accountData(listAccounts(own)[1])], [false, 'b', path.join(DATA, 'accounts', 'b')]);
  // with no list, the one account is Claude Code's own and the legacy one; an account missing from the settings is never
  assert.deepEqual([listAccounts({})[0].legacy, accountData({ id: 'gone', missing: true, legacy: true })], [true, path.join(DATA, 'accounts', 'gone')]);
});

test("API account: the plan's monthly API credit is for a project's steps only, capped, and renews on its day", async () => {
  const { accountEnv, findAccount, legacyAccount, listAccounts, managerAccount, openingAccount, ownAccount, projectAccount } = await import('../src/accounts.mjs');
  const { addCredit, creditBudget, creditCycle, creditHold, creditNow, creditRefused, estimateCost, resultCost } = await import('../src/credit.mjs');
  const { accountFor, switchAccount } = await import('../src/switch.mjs');
  const { configuredParallel, sessionLine, sessionNow } = await import('../src/spending.mjs');
  const { readerAccounts } = await import('../src/usagepage.mjs');
  const { claudeArgs, loginProcess } = await import('../src/claude.mjs');
  const { limitWaitCleared } = await import('../src/runs.mjs');
  const dir = id => path.join(temp, `claude-${id}`);
  const config = {
    max_parallel: 4, default_account: 'api', manager_account: 'api',
    accounts: [
      { id: 'api', name: 'Credit', kind: 'api', config_dir: dir('api'), monthly_credit: 100, renews_on: 31, legacy: true },
      { id: 'max', name: 'Max', config_dir: dir('max') },
    ],
    projects: { site: { account: 'api' }, lab: {} },
  };
  const api = findAccount(config, 'api');
  assert.ok(api.api && !api.default && !api.legacy, 'an API account became the default or the legacy one');
  assert.deepEqual([findAccount(config, null).id, legacyAccount(config).id, managerAccount(config).id], ['max', 'max', 'max']);
  assert.equal(projectAccount(config, 'site').id, 'api');
  assert.equal(openingAccount(config, { project: 'site' }).id, 'max', 'a live session would open on the API account');
  assert.equal(ownAccount(config, { project: 'site' }), false);
  assert.deepEqual(readerAccounts(config).map(a => a.id), ['max'], 'claude.ai would be read for an API account');
  assert.deepEqual(listAccounts({ accounts: [{ id: 'api', kind: 'api' }] }).map(a => a.id), ['main', 'api'], 'with no plan account, the main one');
  assert.throws(() => switchAccount('api', { manager: true }, { why: 'x', config, save: () => {} }), /API account/);
  assert.throws(() => switchAccount('api', { sessions: true }, { why: 'x', config, save: () => {} }), /API account/);
  const out = { five_hour: { used: 1, resets: '2099-01-01T00:00:00.000Z', status: 'rejected' } };
  assert.equal(accountFor(findAccount(config, 'max'), { config, usageOf: a => (a.id === 'max' ? out : {}), store: { read: () => ({}) } }).spare, false, 'an API account stood in for one out of usage');
  // signed in with the Console, in its own folder only; the computer's own key never goes along
  assert.ok(loginProcess(api).args.includes('--console') && !loginProcess(findAccount(config, 'max')).args.includes('--console'));
  const env = accountEnv(api);
  assert.equal(env.CLAUDE_CONFIG_DIR, path.resolve(dir('api')));
  assert.ok('ANTHROPIC_API_KEY' in env && env.ANTHROPIC_API_KEY === undefined && !('ANTHROPIC_API_KEY' in accountEnv(findAccount(config, 'max'))));
  assert.throws(() => accountEnv(findAccount({ accounts: [{ id: 'api', kind: 'api' }] }, 'api')), /folder of its own/);
  // its runs share the credit: one at a time unless its entry says more, whatever the general setting or a boost
  assert.equal(configuredParallel(config, api), 1);
  assert.equal(sessionNow(config, { boost: { until: '2099-01-01T00:00:00.000Z' } }, Date.now(), api).parallel, 1);
  assert.ok(claudeArgs({ model: 'm', maxBudget: 12.5, tools: ['Read'] }).join(' ').includes('--max-budget-usd 12.5') && !claudeArgs({ model: 'm' }).includes('--max-budget-usd'));

  // the cycle: the renewal's day, the last one in a shorter month
  const at = new Date(2026, 1, 10, 12).getTime();
  const cycle = creditCycle(31, at);
  assert.deepEqual([new Date(cycle.start).getDate(), new Date(cycle.start).getMonth(), new Date(cycle.end).getDate(), new Date(cycle.end).getMonth()], [31, 0, 28, 1]);
  const turn = creditCycle(5, new Date(2026, 0, 2).getTime());
  assert.deepEqual([new Date(turn.start).getFullYear(), new Date(turn.start).getMonth(), new Date(turn.end).getMonth()], [2025, 11, 0]);
  // what is spent: only this cycle's; spent, the work waits for the renewal and nothing lets it past
  const record = {};
  const store = { read: () => structuredClone(record), write: (_, r) => { for (const k of Object.keys(record)) delete record[k]; Object.assign(record, r); } };
  const o = { at, store };
  addCredit(api, { usd: 70, at: new Date(2026, 0, 30).getTime(), store });
  addCredit(api, { usd: 40, ...o });
  assert.deepEqual([creditNow(api, o).spent, creditNow(api, o).left, creditBudget(api, o), creditHold(api, o)], [40, 60, 60, null]);
  addCredit(api, { usd: 59.5, ...o });
  for (const retry of [false, true]) assert.equal(creditHold(api, { ...o, retry }).why, 'spent', 'a pass went past the credit');
  assert.equal(creditHold(api, o).until, new Date(cycle.end).toISOString());
  assert.equal(creditHold(api, { at: cycle.end + 1000, store }), null, 'the renewal gave nothing back');
  assert.equal(creditBudget({ ...api, api: { ...api.api, parallel: 2 } }, { at: cycle.end + 1000, store }), 50);
  // refused by the API: held for a day at most, and may be tried again
  const later = { at: cycle.end + 1000, store };
  addCredit(api, { refused: true, ...later });
  assert.equal(creditHold(api, later).why, 'refused');
  assert.equal(creditHold(api, { ...later, retry: true }), null);
  assert.equal(creditHold(api, { at: later.at + 25 * 3600_000, store }), null);
  addCredit(api, { usd: 1, ...later });
  assert.equal(creditHold(api, later), null, 'a call that was charged left it refused');
  assert.equal(creditHold(findAccount({ accounts: [{ id: 'api', kind: 'api', config_dir: dir('x') }] }, 'api'), o).why, 'settings', 'an API account with no cap would run');
  assert.equal(creditHold(findAccount(config, 'max')), null);
  for (const text of ['Ended with an error (success). Credit balance is too low', 'You have reached your specified API usage limits. You will regain access on 2026-03-01']) assert.ok(creditRefused(text), text);
  for (const text of ['Overloaded', 'rate limit reached', 'The credit card form is too low on the page', null]) assert.ok(!creditRefused(text), String(text));
  // a step stopped before saying its cost: estimated, an unknown model at the highest price
  assert.equal(estimateCost('claude-opus-5-5', { input_tokens: 1e6, output_tokens: 1e5 }), 7.5);
  assert.ok(estimateCost('new-model', { output_tokens: 1e6 }) >= 50 && estimateCost('claude-haiku-5-5', { output_tokens: 1 }, 30000) === 0.05);
  // a wait for the credit ends once there is credit; another wait on the account is not touched
  const wait = window => ({ limitWait: { account: 'api', ...(window ? { window } : {}) } });
  assert.equal(limitWaitCleared(wait('credit'), {}, {}, api), true);
  assert.equal(limitWaitCleared(wait(null), {}, {}, api), false);
  // an older Claude Code only says the total: what it grew, unless the session was resumed; a zeroed error says nothing
  assert.deepEqual([resultCost({ total_cost_usd: 5 }, { total: 2 }), resultCost({ total_cost_usd: 5 }, { resumed: true }), resultCost({ total_cost_usd: 0 }, { total: 2 }), resultCost({ total_cost_usd: 40, model_usage_since_last_result: {} }, { resumed: true })], [3, null, null, 0]);
  // it has no 5-hour window: the manager's situation has no session line for it
  assert.ok(!/Credit|\bapi\b/.test(sessionLine(config, { runs: [], items: [] })), 'a session line for an API account');
});

test("a model's context window, as Claude Code reports it, survives a restart", () => {
  const data = path.join(temp, 'windows-data');
  const file = path.join(data, 'context-windows.json');
  const fake = path.join(temp, 'fake-window-claude.mjs');
  writeFileSync(fake, [
    "process.stdin.resume().on('end', () => {",
    "  const say = o => console.log(JSON.stringify(o));",
    "  say({ type: 'system', subtype: 'init', model: 'claude-opus-5-5', session_id: 's' });",
    "  say({ type: 'assistant', message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 294000, output_tokens: 1 }, content: [{ type: 'text', text: 'Ok' }] } });",
    "  if (process.env.FAKE_KIND === 'ends') say({ type: 'result', subtype: 'success', num_turns: 1, result: 'ok', total_cost_usd: 0, modelUsage: { 'claude-opus-5-5': { contextWindow: 1000000 } } });",
    '});',
  ].join('\n'));
  // each call in a process of its own, as after a restart: the windows the context was measured against
  const run = kind => {
    const code = `import { runClaude, contextWindow } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'src', 'claude.mjs')).href)};
      const seen = [];
      await runClaude({ dir: ${JSON.stringify(temp)}, prompt: 'x', model: 'claude-opus-5-5', spend: false, onEvent: e => e.type === 'context' && seen.push(e.window) }).promise;
      console.log(JSON.stringify([...seen, contextWindow('claude-opus-5-5'), contextWindow('other'), contextWindow('other[1m]')]));
      process.exit();`;
    const env = { ...process.env, CHIEFMATE_DATA: data, CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake, FAKE_KIND: kind };
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8', windowsHide: true }).trim().split('\n').at(-1));
  };
  assert.deepEqual(run('ends'), [200_000, 1_000_000, 200_000, 1_000_000]);
  assert.deepEqual(readJson(file, null), { 'claude-opus-5-5': 1_000_000 });
  assert.deepEqual(run('cut'), [1_000_000, 1_000_000, 200_000, 1_000_000], 'the window was forgotten after a restart');
  // a broken file, or a value that is no size, falls back to the starting value
  for (const broken of ['{', 'null', '{"claude-opus-5-5":"big"}', '{"claude-opus-5-5":0}']) {
    writeFileSync(file, broken);
    assert.equal(run('cut')[0], 200_000, broken);
  }
});

test('API account: a step gets the credit left as its budget, without the key of this computer, and its cost is kept, also when stopped', async () => {
  const { runClaude } = await import('../src/claude.mjs');
  const { findAccount } = await import('../src/accounts.mjs');
  const { addCredit, creditNow, creditStore } = await import('../src/credit.mjs');
  const account = findAccount({ accounts: [{ id: 'apirun', name: 'Credit', kind: 'api', config_dir: path.join(temp, 'apirun'), monthly_credit: 10, renews_on: 1 }] }, 'apirun');
  const fake = path.join(temp, 'fake-api-claude.mjs');
  writeFileSync(fake, [
    "process.stdin.resume().on('end', () => {",
    "  const say = o => console.log(JSON.stringify(o));",
    "  const kind = process.env.FAKE_KIND;",
    "  say({ type: 'assistant', message: { id: 'm1', model: 'claude-opus-5-5', usage: { input_tokens: 200000, output_tokens: 1 }, content: [{ type: 'text', text: 'Working' }] } });",
    "  if (kind === 'cut') process.exit(1);",
    "  const spent = (usd, total, since = true) => say({ type: 'result', subtype: 'success', num_turns: 1, result: 'ok', total_cost_usd: total, ...(since ? { model_usage_since_last_result: { 'claude-opus-5-5': { costUSD: usd } } } : {}) });",
    "  if (kind === 'first') spent(3, 3);",
    "  else if (kind === 'again') spent(1, 4);",
    "  else if (kind === 'old') spent(0, 4, false);",
    "  else if (kind === 'refused') say({ type: 'result', subtype: 'success', is_error: true, result: 'Credit balance is too low', total_cost_usd: 0 });",
    "  else say({ type: 'result', subtype: 'success', num_turns: 1, total_cost_usd: 2.5, result: JSON.stringify([process.argv[process.argv.indexOf('--max-budget-usd') + 1], process.env.ANTHROPIC_API_KEY ?? null, process.env.CLAUDE_CONFIG_DIR]) });",
    '});',
  ].join('\n'));
  const before = { claude: process.env.CHIEFMATE_CLAUDE, key: process.env.ANTHROPIC_API_KEY };
  Object.assign(process.env, { CHIEFMATE_CLAUDE: fake, ANTHROPIC_API_KEY: 'made-up' });
  const call = (kind, session) => runClaude({ dir: temp, prompt: 'x', model: 'claude-opus-5-5', account, session, spend: false, env: { FAKE_KIND: kind } }).promise;
  // the spending in memory: nothing is left in the data folder for the next time
  const { read, write } = creditStore;
  let record = {};
  Object.assign(creditStore, { read: () => structuredClone(record), write: (_, r) => (record = r) });
  try {
    const done = await call('fine');
    assert.deepEqual(JSON.parse(done.text), ['10', null, path.resolve(path.join(temp, 'apirun'))]);
    assert.equal(creditNow(account).spent, 2.5);
    const cut = await call('cut');
    assert.equal(cut.ok, false);
    assert.ok(creditNow(account).spent >= 3.5, 'a step that ended without its cost was counted as free');
    const refused = await call('refused');
    assert.ok(refused.noCredit && creditNow(account).refused, 'a refusal for lack of credit went unseen');
    addCredit(account, { usd: 9 });
    const none = await call('fine');
    assert.ok(!none.ok && none.noCredit && /used up|acabou/.test(none.error), 'a call started with the credit spent');
    // a resumed session's total has the earlier calls: only what this process spent counts
    record = {};
    await call('first');
    await call('again', { id: 's1', resume: true });
    assert.equal(creditNow(account).spent, 4, 'a resumed step was counted twice');
    // an older Claude Code, which only says the total: its answers are estimated (200,000 tokens of input: a dollar)
    record = {};
    await call('old', { id: 's1', resume: true });
    assert.ok(creditNow(account).spent >= 1 && creditNow(account).spent < 1.1, "a resumed step's total was counted as its own");
  } finally {
    Object.assign(creditStore, { read, write });
    for (const [name, value] of [['CHIEFMATE_CLAUDE', before.claude], ['ANTHROPIC_API_KEY', before.key]]) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("API account: only the Console's sign-in runs on it, checked; a plan signed in there holds it, and is never confirmed", async () => {
  const { confirmIdentity, identityHold, identityRead, noteIdentity } = await import('../src/identity.mjs');
  const { checkSignIn } = await import('../src/signin.mjs');
  const { findAccount } = await import('../src/accounts.mjs');
  const config = { accounts: [{ id: 'max', name: 'Max', config_dir: path.join(temp, 'idm') }, { id: 'api', name: 'Credit', kind: 'api', config_dir: path.join(temp, 'ida'), monthly_credit: 100, renews_on: 7 }] };
  const store = memoryStore();
  const told = [];
  const o = { config, store, tell: (a, e) => told.push([a.id, e.kind]) };
  const api = findAccount(config, 'api');
  const status = (method, org) => JSON.stringify({ loggedIn: true, authMethod: method, email: 'ana@example.com', orgId: org, orgName: 'Example', ...(method === 'claude.ai' ? { subscriptionType: 'max' } : {}) });
  assert.equal(identityHold(api, store).state, 'signed_out', 'it would run before its sign-in was read');
  noteIdentity('max', identityRead(status('claude.ai', 'org-plan')), o);
  noteIdentity('api', identityRead(status('claude.ai', 'org-other')), o);
  assert.equal(identityHold(api, store).state, 'changed');
  assert.deepEqual(told, [['api', 'changed']]);
  assert.throws(() => confirmIdentity('api', o), /plan/i);
  assert.equal(checkSignIn(status('claude.ai', 'org-other'), { account: api }).status, 'wrong');
  assert.equal(checkSignIn(status('api_key', 'org-console'), { account: api, expect: { plan: 'max' } }).status, 'right');
  noteIdentity('api', identityRead(status('api_key', 'org-console')), o);
  assert.equal(identityHold(api, store), null, "the Console's sign-in did not free it");
  assert.equal(identityHold(findAccount(config, 'max'), store), null);
});

test('Claude accounts: a limit holds only its own account, and each account has its own session and runs at once', async () => {
  const { withinAccounts } = await import('../src/queue.mjs');
  const { listAccounts } = await import('../src/accounts.mjs');
  const dir = id => path.join(temp, `claude-${id}`);
  const config = {
    max_parallel: 3, limits: { pause_at_5h_window: 0.85, pause_at_plan_week: 0.9 },
    accounts: [
      { id: 'team', name: 'Team', config_dir: dir('team'), max_parallel: 1, pause_at_5h_window: 0.5, pause_at_plan_week: 0.8 },
      { id: 'max', name: 'Max', config_dir: dir('max'), max_parallel: 4, pause_at_5h_window: 0.97 },
    ],
    projects: { a: { account: 'team' }, b: { account: 'team' }, c: { account: 'max' }, d: { account: 'max' }, e: { account: 'max' } },
  };
  const [team, max] = listAccounts(config);
  assert.deepEqual([sessionNow(config, {}, Date.now(), team).parallel, sessionNow(config, {}, Date.now(), team).limit], [1, 0.5]);
  assert.deepEqual([sessionNow(config, {}, Date.now(), max).parallel, sessionNow(config, {}, Date.now(), max).mode], [4, 'all']);
  assert.equal(effectiveLimits(config, {}, Date.now(), team).pause_at_plan_week, 0.8, "the account's own week pause");
  assert.equal(effectiveLimits(config, {}, Date.now(), max).pause_at_plan_week, 0.9, 'the general week pause');
  // the queue: Team has one run going on, so its other project waits, while Max starts its three
  const picked = ['a', 'b', 'c', 'd', 'e'].map(project => ({ id: project, project }));
  assert.deepEqual(withinAccounts(picked, ['a'], config).map(r => r.project), ['c', 'd', 'e']);
  assert.deepEqual(withinAccounts(picked, [], config).map(r => r.project), ['a', 'c', 'd', 'e']);
  // a project on an account missing from the settings is not left waiting unseen: it starts, and its step stops with the message
  const typo = { ...config, projects: { ...config.projects, f: { account: 'maxx' } } };
  assert.deepEqual(withinAccounts([...picked, { id: 'f', project: 'f' }], ['a'], typo).map(r => r.project), ['c', 'd', 'e', 'f']);
  // the autopilot stops each project at its own account's session: Max spends all, Team keeps its own stop
  const { autopilotSettings } = await import('../src/autopilot.mjs');
  const pilot = { ...config, autopilot: { enabled: true, stop_at_5h_window: 0.85 } };
  assert.deepEqual([autopilotSettings(pilot, team).window_stop, autopilotSettings(pilot, max).window_stop], [0.85, 0.97]);

  // a run held by the week of Team goes back to the queue once its project is on Max, with Max under its limits
  const resets = new Date(Date.now() + 3600_000).toISOString();
  const run = { status: 'waiting', notBefore: resets, limitWait: { window: 'seven_day', ceiling: 0.8, account: 'team' } };
  const limits = effectiveLimits(config, {}, Date.now(), max);
  const roomy = { five_hour: { used: 0.2, resets }, seven_day: { used: 0.4, resets } };
  const full = { five_hour: { used: 0.2, resets }, seven_day: { used: 0.95, resets } };
  assert.equal(limitWaitCleared(run, limits, roomy, max), true);
  assert.equal(limitWaitCleared(run, limits, full, max), false, 'a full Max still holds the run');
  assert.equal(limitWaitCleared(run, effectiveLimits(config, {}, Date.now(), team), roomy, team), false, 'the same account waits for its reset (or a raised limit)');
  // a wait from before accounts was made on the legacy account; running out mid-step too
  const ranOut = { status: 'waiting', note: 'Your account reached its limit in the middle of a step' };
  assert.equal(limitWaitCleared(ranOut, limits, roomy, max, 'team'), true);
  assert.equal(limitWaitCleared(ranOut, limits, roomy, team, 'team'), false);

  // each account's session changes on its own entry; the boost and the offer in its own file
  let saved = null;
  const file = path.join(temp, 'spending-max.json');
  changeSession({ mode: 'save', account: 'max' }, { config, save: c => (saved = c), file, usage: roomy, note: () => {} });
  assert.deepEqual([saved.accounts[1].max_parallel, saved.accounts[1].pause_at_5h_window, saved.accounts[0].max_parallel, saved.max_parallel], [1, null, 1, 3]);
  assert.throws(() => changeSession({ mode: 'all', account: 'nobody' }, { config, save: () => {}, file, note: () => {} }), /Unknown Claude account/);
});

test("Claude accounts: each account's sign-in is warned on its own, a new one asks to sign in, with its own command", async () => {
  const { loginWarnings } = await import('../src/claude.mjs');
  const config = { accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'claude-max') }] };
  const at = Date.parse('2026-12-01T12:00:00.000Z');
  const infos = { team: { expires: '2026-12-05T12:00:00.000Z', checked: 'x' }, max: { expires: null, checked: 'x', signedOut: true } };
  const warned = loginWarnings(config, at, infos);
  assert.deepEqual(warned.map(w => [w.account.id, w.warning.step]), [['team', '1d'], ['max', 'signed_out']]);
  // the manager starts the assisted sign-in itself (the move for the account on Claude Code's own folder); never Claude Code's own sign-in in a terminal
  const line = loginLine('the owner', undefined, at, { config, infos, store: memoryStore() });
  assert.ok(line.includes('node src/cli.mjs account-login max --assist --expect-plan <plan>"') && line.includes('account-login team --assist --expect-plan <plan> --move') && line.includes('only signs in') && !line.includes(LOGIN_RENEW), line);
  const text = loginText({ step: 'signed_out' }, warned[1].account);
  assert.ok(text.title.includes('Max') && text.text.includes('account-login max'));
  // Claude Code's own configuration is never "signed out" here: its expiry warns, as before accounts
  assert.deepEqual(loginWarnings(config, at, { team: { signedOut: true, expires: null } }), []);
  assert.equal(loginRead({}, Object.assign(new Error('x'), { code: 1 }), JSON.stringify({ loggedIn: false, loginExpiresAt: null }), 'now').signedOut, true);
});

// ---------- Who is signed in to each account's folder (src/identity.mjs), with made-up identities ----------

/** "claude auth status --json" as Claude Code 2.1 answers for a claude.ai sign-in, made up. */
const authStatus = (email, orgId, orgName, plan) => JSON.stringify({
  loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', email, orgId, orgName, subscriptionType: plan, planTier: `${plan}_tier`,
  configDirectory: path.join(temp, 'made-up'), loginExpiresAt: '2026-12-20T12:00:00.000Z',
});
const memoryStore = () => {
  const records = {};
  return { records, read: a => structuredClone(records[a.id] ?? {}), write: (a, r) => (records[a.id] = structuredClone(r)) };
};

test('who is signed in: only a fingerprint, the plan, the organization and a masked e-mail are kept; a failed read is no answer', async () => {
  const { fingerprint, identityRead, maskEmail } = await import('../src/identity.mjs');
  const read = identityRead(authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team'));
  assert.deepEqual(read, { ok: true, signedIn: true, identity: { fingerprint: fingerprint('org-team-1', 'ana@example.com'), email: 'a***@example.com', org: 'Example Team', plan: 'team', tier: 'team_tier' } });
  assert.ok(!JSON.stringify(read).includes('ana@example.com') && !JSON.stringify(read).includes('org-team-1'), 'the e-mail or the organization id was kept');
  assert.equal(fingerprint('org-team-1', ' Ana@Example.com '), fingerprint('org-team-1', 'ana@example.com'));
  assert.notEqual(fingerprint('org-team-1', 'ana@example.com'), fingerprint('org-other', 'ana@example.com'));
  assert.deepEqual(identityRead(JSON.stringify({ loggedIn: false })), { ok: true, signedIn: false });
  for (const bad of ['', 'not json', '[]', JSON.stringify({ loggedIn: true }), JSON.stringify({ loggedIn: true, email: 'ana@example.com' })]) assert.deepEqual(identityRead(bad), { ok: false }, bad);
  assert.deepEqual([maskEmail('ana@example.com'), maskEmail('x'), maskEmail('')], ['a***@example.com', 'x***', '']);
});

test("who is signed in: the first identity is pinned; a change, the same identity as another account or a sign-out holds the crew, told once, until confirmed", async () => {
  const { confirmIdentity, identityHold, identityLines, identityNews, identityNotices, identityRead, identityView, noteIdentity } = await import('../src/identity.mjs');
  const { accountHoldText, queueMarks } = await import('../src/queue.mjs');
  const { accountHold } = await import('../src/watch.mjs');
  const config = { owner: 'Ana', default_account: 'max', accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'claude-max-id') }], projects: { site: { account: 'team' } } };
  const store = memoryStore();
  const told = [];
  const o = { config, store, tell: (account, event) => told.push([account.id, event.kind]) };
  const max = identityRead(authStatus('luca@example.com', 'org-max', 'Example Max', 'max'));
  const team = identityRead(authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team'));
  const [teamAccount, maxAccount] = [{ id: 'team', name: 'Team', configDir: null }, { id: 'max', name: 'Max', configDir: path.join(temp, 'claude-max-id') }];
  const hold = id => identityHold(id === 'team' ? teamAccount : maxAccount, store);

  // the first reading after the update: both folders on one identity; the one on Claude Code's own folder waits
  noteIdentity('max', max, o);
  noteIdentity('team', max, o);
  assert.deepEqual([store.records.max.pin?.email, store.records.team.pin, hold('team')?.state, hold('team')?.other, hold('max')], ['l***@example.com', undefined, 'duplicate', 'max', null]);
  assert.deepEqual(told, [['team', 'duplicate']]);
  noteIdentity('team', max, o);
  noteIdentity('team', { ok: false }, o);
  assert.equal(told.length, 1, 'the same event was told twice, or a failed read changed it');
  // the queue's hold line, the app's mark and the watchdog's reading of it
  const holds = new Map([['team', hold('team')]]);
  assert.equal(queueMarks({ id: 'r1', project: 'site' }, null, holds, config).accountHold.state, 'duplicate');
  assert.match(accountHoldText(hold('team'), config), /^WAITS for its Claude account Team \(team\)'s sign-in .*the same identity as Max \(max\)'s .*accounts confirm team/);
  assert.equal(accountHold({ login: { hold: hold('team') } }), 'identity');
  const notice = identityNotices(config, store);
  assert.deepEqual(notice.map(n => n.account), ['team']);
  assert.ok(notice[0].title.includes('Team') && notice[0].text.includes('l***@example.com') && notice[0].text.includes('Max'));
  assert.ok(identityLines(config, store).includes('DUPLICATE since'));

  // signed in to its own account: pinned, and the hold ends by itself
  noteIdentity('team', team, o);
  assert.deepEqual([store.records.team.pin?.email, hold('team'), identityView(teamAccount, store).folder, identityView(maxAccount, store).folder], ['a***@example.com', null, 'shared', 'own']);
  // a sign-in in the terminal replaces it: changed, the same as Max's
  noteIdentity('team', max, o);
  assert.deepEqual([hold('team')?.state, hold('team')?.before.email, hold('team')?.now.email, hold('team')?.other], ['changed', 'a***@example.com', 'l***@example.com', 'max']);
  assert.deepEqual(told.at(-1), ['team', 'changed']);
  const news = identityNews(teamAccount, store.records.team.event, { config, accounts: [teamAccount, maxAccount] });
  assert.ok(news.includes('accounts confirm team') && news.includes("Never confirm an identity you can't explain") && news.includes('a***@example.com') && !news.includes('ana@example.com'));
  assert.ok(!news.includes('YOUR OWN'), "another account's news said it was the manager's own");
  // the manager's own account: said plainly, with the way out first, before the sign-in or the move
  const ownNews = identityNews(teamAccount, store.records.team.event, { config: { ...config, manager_account: 'team' }, accounts: [teamAccount, maxAccount] });
  const out = ownNews.indexOf('node src/cli.mjs account-use max --manager --why "<reason>"');
  assert.ok(ownNews.includes('YOUR OWN account') && ownNews.includes("Chiefmate's short calls") && out > 0 && out < ownNews.indexOf('What to do') && ownNews.indexOf('What to do') < ownNews.indexOf('account-login team --assist --move'), ownNews);
  // the manager confirms it: pinned, recorded, the crew goes on
  const confirmed = confirmIdentity('team', { ...o, by: 'manager' });
  assert.deepEqual([confirmed.event, confirmed.pinned.email, hold('team'), store.records.team.confirmations.at(-1).before.email, store.records.team.confirmations.at(-1).by], ['changed', 'l***@example.com', null, 'a***@example.com', 'manager']);
  assert.throws(() => confirmIdentity('nobody', o), /Unknown Claude account/);
  // signed out: held and told; nothing to confirm then; signed in again with its pin, it goes on
  noteIdentity('team', identityRead(JSON.stringify({ loggedIn: false })), o);
  assert.deepEqual([hold('team')?.state, told.at(-1)], ['signed_out', ['team', 'signed_out']]);
  assert.throws(() => confirmIdentity('team', o), /nothing to confirm/);
  noteIdentity('team', max, o);
  assert.equal(hold('team'), null);
  // a folder no one ever signed in to waits too, with no alarm: its own notice asks for the sign-in
  const fresh = { ...config, accounts: [...config.accounts, { id: 'new', name: 'New', config_dir: path.join(temp, 'claude-new') }] };
  const before = told.length;
  noteIdentity('new', identityRead(JSON.stringify({ loggedIn: false })), { ...o, config: fresh });
  assert.deepEqual([identityHold({ id: 'new' }, store)?.state, told.length - before, identityNotices(fresh, store).length], ['signed_out', 1, 0]);
});

test("who is signed in: each warning of a sign-in's end reaches the manager once, as it starts; the app gets each account's folder and identity", async () => {
  const { loginStates, noteLoginWarnings } = await import('../src/claude.mjs');
  const { identityRead, noteIdentity } = await import('../src/identity.mjs');
  const config = { owner: 'Ana', accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'claude-max-w') }] };
  const store = memoryStore();
  const reported = [];
  const report = (kind, text, options) => reported.push({ kind, text, urgent: options.urgent });
  const expires = '2026-12-10T12:00:00.000Z';
  const infos = { team: { expires, checked: 'x' }, max: { expires: '2027-02-01T00:00:00.000Z', checked: 'x' } };
  const at = days => Date.parse(expires) - days * 86400_000;
  noteLoginWarnings(config, { at: at(5), infos, store, report });
  noteLoginWarnings(config, { at: at(4.5), infos, store, report });
  assert.deepEqual(reported.map(r => [r.kind, r.urgent]), [['login_ending', false]], 'the 3-day warning did not reach the manager once');
  // the manager starts the assisted sign-in, with the move off the shared folder; Ana only authorizes
  assert.ok(reported[0].text.includes('Team (team)') && reported[0].text.includes('Ana only signs in') && reported[0].text.includes('node src/cli.mjs account-login team --assist --expect-plan <plan> --move') && !reported[0].text.includes('claude auth login'), reported[0].text);
  noteLoginWarnings(config, { at: at(3.5), infos, store, report });
  noteLoginWarnings(config, { at: at(-1), infos, store, report });
  assert.deepEqual(reported.map(r => r.urgent), [false, true, true], 'the day before and the expiry were not told, once each');
  noteIdentity('max', identityRead(authStatus('luca@example.com', 'org-max', 'Example Max', 'max')), { config, store, tell: () => {} });
  const states = loginStates(config, at(5), infos, store);
  assert.deepEqual(states.map(s => [s.id, s.folder, s.state, s.identity?.email ?? null, s.hold]), [['team', 'shared', 'unknown', null, null], ['max', 'own', 'ok', 'l***@example.com', null]]);
  assert.equal(states[0].warning.step, '3d', 'the sign-in warning is still there for the app');
});

test("who is signed in: the account on Claude Code's own folder read first is not pinned with the identity of an account not read yet", async () => {
  const { identityHold, identityRead, noteIdentity } = await import('../src/identity.mjs');
  const config = { accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'first-max') }] };
  const store = memoryStore();
  const o = { config, store, tell: () => {} };
  const max = identityRead(authStatus('luca@example.com', 'org-max', 'Example Max', 'max'));
  // Chiefmate starts and the shared folder answers first: it shows Max's account, left there by the terminal
  noteIdentity('team', max, o);
  assert.equal(store.records.team.pin, undefined, "the shared folder took the identity of an account not read yet");
  noteIdentity('max', max, o);
  assert.deepEqual([store.records.max.pin?.email, store.records.team.pin, identityHold({ id: 'team' }, store)?.state, identityHold({ id: 'max' }, store)], ['l***@example.com', undefined, 'duplicate', null]);
  // alone, with every other account read, it is pinned as before
  const solo = { accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'first-max-2') }] };
  const other = memoryStore();
  noteIdentity('max', max, { config: solo, store: other, tell: () => {} });
  noteIdentity('team', identityRead(authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team')), { config: solo, store: other, tell: () => {} });
  assert.equal(other.records.team.pin?.email, 'a***@example.com');
});

test('usage is recorded on the account actually signed in to the folder, or on none when no account shows that identity', async () => {
  const { identityRead, noteIdentity, usageAccount } = await import('../src/identity.mjs');
  const { listAccounts } = await import('../src/accounts.mjs');
  const config = { accounts: [{ id: 'team', name: 'Team', config_dir: path.join(temp, 'usage-team') }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'usage-max') }] };
  const accounts = listAccounts(config);
  const [team, max] = accounts;
  const store = memoryStore();
  const o = { config, store, tell: () => {} };
  const whose = account => usageAccount(account, accounts, store)?.id ?? null;
  const ana = identityRead(authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team'));
  const luca = identityRead(authStatus('luca@example.com', 'org-max', 'Example Max', 'max'));
  // never read: its own; each folder on its own identity: its own
  assert.equal(whose(team), 'team');
  noteIdentity('max', luca, o);
  noteIdentity('team', ana, o);
  assert.deepEqual([whose(team), whose(max)], ['team', 'max']);
  // a sign-in of Max in Team's folder: changed, the same as Max's, so Max's usage
  noteIdentity('team', luca, o);
  assert.equal(store.records.team.event.kind, 'changed');
  assert.equal(whose(team), 'max');
  // a failed read changes nothing
  noteIdentity('team', { ok: false }, o);
  assert.equal(whose(team), 'max');
  // an identity no account has: kept nowhere
  noteIdentity('team', identityRead(authStatus('rui@example.com', 'org-x', 'Example Other', 'pro')), o);
  assert.equal(whose(team), null);
  // the duplicate of the incident: the shared folder not pinned yet, showing Max's pinned identity
  const shared = { accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'usage-max-2') }] };
  const dup = memoryStore();
  noteIdentity('max', luca, { config: shared, store: dup, tell: () => {} });
  noteIdentity('team', luca, { config: shared, store: dup, tell: () => {} });
  const both = listAccounts(shared);
  assert.equal(dup.records.team.event.kind, 'duplicate');
  assert.deepEqual(both.map(a => usageAccount(a, both, dup)?.id), ['max', 'max']);
});

test('two accounts with identical readings: an important notice and the manager told once per pair; false alarms stay silent; it ends by itself', async () => {
  const { noteTwinReadings, twinNotices, twinReadings } = await import('../src/identity.mjs');
  const { attentionItems } = await import('../src/attention.mjs');
  const at = '2026-11-30T12:00:00.000Z';
  const reading = (five, fiveAt, week, weekAt) => ({ updated: at, five_hour: { used: five, resets: fiveAt, status: 'allowed' }, seven_day: { used: week, resets: weekAt, status: 'allowed' } });
  const [team, max, pro] = [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max' }, { id: 'pro', name: 'Pro' }];
  const twin = reading(0.42, '2026-11-30T15:00:00.000Z', 0.61, '2026-12-03T09:00:00.000Z');
  // false alarms: both at 0% with no renewal, the same 5 hours with another week, another week's renewal, a single account, a week already over
  assert.deepEqual(twinReadings([{ account: team, usage: reading(0, null, 0, null) }, { account: max, usage: reading(0, null, 0, null) }], at), []);
  assert.deepEqual(twinReadings([{ account: team, usage: twin }, { account: max, usage: reading(0.42, '2026-11-30T15:00:00.000Z', 0.3, '2026-12-03T09:00:00.000Z') }], at), []);
  assert.deepEqual(twinReadings([{ account: team, usage: twin }, { account: max, usage: reading(0.42, '2026-11-30T15:00:00.000Z', 0.61, '2026-12-05T09:00:00.000Z') }], at), []);
  assert.deepEqual(twinReadings([{ account: team, usage: twin }], at), []);
  assert.deepEqual(twinReadings([{ account: team, usage: twin }, { account: max, usage: twin }], '2026-12-04T00:00:00.000Z'), []);
  // all at zero with renewals known: still silent
  const zero = reading(0, '2026-11-30T15:00:00.000Z', 0, '2026-12-03T09:00:00.000Z');
  assert.deepEqual(twinReadings([{ account: team, usage: zero }, { account: max, usage: zero }], at), []);
  // identical: one pair, once
  const pairs = twinReadings([{ account: team, usage: twin }, { account: max, usage: twin }, { account: pro, usage: reading(0.1, '2026-11-30T16:00:00.000Z', 0.2, '2026-12-04T09:00:00.000Z') }], at);
  assert.deepEqual(pairs.map(p => p.accounts.map(a => a.id)), [['team', 'max']]);
  // the notice and the news, from the latest readings
  const config = { owner: 'Ana', accounts: [{ id: 'team', name: 'Team', config_dir: path.join(temp, 'twins-team') }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'twins-max') }] };
  const readings = { team: twin, max: twin };
  const read = account => readings[account.id];
  const told = [];
  let keys = [];
  const o = { read, at, report: (kind, text) => told.push({ kind, text }), store: { read: () => keys, write: k => (keys = k) } };
  const notices = twinNotices(config, { read, at });
  assert.deepEqual(notices.map(n => [n.id, n.level, n.manager]), [['twins:max+team', 'important', true]]);
  assert.match(notices[0].title, /Team and Max show the same usage/);
  const item = attentionItems({ config, identities: [], switches: [], twins: notices, logins: [] }).find(i => i.id === 'twins:max+team');
  assert.deepEqual([item?.kind, item?.view], ['account', 'usage']);
  noteTwinReadings(config, o);
  noteTwinReadings(config, o);
  assert.deepEqual(told.map(n => n.kind), ['account_twins'], 'the pair was not told, or told twice while it lasts');
  assert.ok(told[0].text.includes('node src/cli.mjs accounts') && told[0].text.includes('Team (team)') && told[0].text.includes('only a warning'));
  // the readings differ: the notice ends by itself and the pair is forgotten; back again, it is told again
  readings.max = reading(0.5, '2026-11-30T15:00:00.000Z', 0.61, '2026-12-03T09:00:00.000Z');
  assert.deepEqual(twinNotices(config, { read, at }), []);
  noteTwinReadings(config, o);
  assert.deepEqual(keys, []);
  readings.max = twin;
  noteTwinReadings(config, o);
  assert.equal(told.length, 2);
});

// ---------- The manager's switch of an account (src/switch.mjs) and assisted sign-in (src/signin.mjs) ----------

/** A list kept in memory, as the switches' store. */
const listStore = () => {
  const list = [];
  return { list, read: () => structuredClone(list), write: l => list.splice(0, list.length, ...structuredClone(l)) };
};

test('account switch: the manager moves a project, its own conversation or the new sessions, with a reason; recorded, told, refused when the account cannot take the work', async () => {
  const { latestSwitches, switchAccount, switchLines, switchNotices } = await import('../src/switch.mjs');
  const { identityRead, noteIdentity } = await import('../src/identity.mjs');
  const config = {
    owner: 'Ana', default_account: 'team', projects: { site: { name: 'Site' } },
    accounts: [{ id: 'team', name: 'Team', config_dir: path.join(temp, 'sw-team') }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'sw-max') }, { id: 'off', name: 'Off', config_dir: path.join(temp, 'sw-off') }],
  };
  const identities = memoryStore();
  const quiet = { config, store: identities, tell: () => {} };
  noteIdentity('team', identityRead(authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team')), quiet);
  noteIdentity('max', identityRead(authStatus('luca@example.com', 'org-max', 'Example Max', 'max')), quiet);
  noteIdentity('off', identityRead(JSON.stringify({ loggedIn: false })), quiet);
  const store = listStore();
  let saved = null;
  const at = '2026-11-30T10:00:00.000Z';
  const o = { config, save: c => (saved = c), store, identities, at };

  // a project whose step is going on: it ends on Team, the next step runs on Max
  const first = switchAccount('max', { project: 'site' }, { ...o, why: "Team's week is nearly over", running: true });
  assert.deepEqual([saved.projects.site.account, first.from, first.to, first.applies, first.by, first.what], ['max', 'team', 'max', 'next_step', 'manager', 'project']);
  assert.equal(config.projects.site.account, undefined, 'the settings given were changed in place');
  // the manager's own account, switched during its answer: once that answer and its continuations end
  const own = switchAccount('max', { manager: true }, { ...o, why: 'Team is held', answering: true });
  assert.deepEqual([saved.manager_account, own.applies], ['max', 'after_answer']);
  // the new sessions, all of them and a project's
  switchAccount('max', { sessions: true }, { ...o, why: 'New sessions on Max' });
  assert.equal(saved.sessions_account, 'max');
  switchAccount('max', { sessions: true, project: 'site' }, { ...o, why: "Site's sessions on Max" });
  assert.equal(saved.projects.site.sessions_account, 'max');
  assert.equal(store.list.length, 4);

  // refused, and nothing recorded: no reason, an account missing, signed out, already the one in use, held, one thing at a time
  saved = null;
  assert.throws(() => switchAccount('max', { project: 'site' }, o), /Say why/);
  assert.throws(() => switchAccount('ghost', { project: 'site' }, { ...o, why: 'x' }), /not in the settings/);
  assert.throws(() => switchAccount('off', { project: 'site' }, { ...o, why: 'x' }), /No one is signed in/);
  assert.throws(() => switchAccount('max', { project: 'site' }, { ...o, why: 'x', signIns: { max: { signedOut: true } } }), /No one is signed in/);
  assert.throws(() => switchAccount('team', { project: 'site' }, { ...o, why: 'x' }), /already runs on Team/);
  assert.throws(() => switchAccount('max', {}, { ...o, why: 'x' }), /Switch one thing/);
  assert.throws(() => switchAccount('max', { project: 'nope' }, { ...o, why: 'x' }), /Unknown project/);
  noteIdentity('max', identityRead(authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team')), quiet);
  assert.throws(() => switchAccount('max', { manager: true }, { ...o, why: 'x' }), /held for who is signed in/);
  assert.deepEqual([saved, store.list.length], [null, 4], 'a refused switch changed the settings or was recorded');

  // the owner's short notice (info, for a day), the manager's line and the latest first
  const notices = switchNotices(config, store, Date.parse(at) + 3600_000);
  assert.equal(notices.length, 4);
  assert.ok(notices[0].text.includes("Team's week is nearly over") && notices[0].text.includes('Site') && notices[0].text.includes('from its next step'));
  assert.equal(switchNotices(config, store, Date.parse(at) + 2 * 86400_000).length, 0, 'a switch notice stayed past a day');
  assert.equal(latestSwitches(store)[0].why, "Site's sessions on Max");
  assert.ok(switchLines(config, store).includes('you moved your conversation from team to max, once that answer ended (Team is held)'));
});

test('assisted sign-in: where it goes, refused in a folder in use, the crew held while it waits in place, the owner told in one line what to do', async () => {
  const { folderUsers, signInFolder, startAssist } = await import('../src/signin.mjs');
  const { identityHold, identityNotices, identityView } = await import('../src/identity.mjs');
  const { listAccounts } = await import('../src/accounts.mjs');
  const { accountHoldText } = await import('../src/queue.mjs');
  const home = path.join(temp, 'assist-home');
  const config = { owner: 'Ana', accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(home, '.claude-max') }], projects: {} };
  const [team, max] = listAccounts(config);
  // Claude Code's own folder is never signed in to: the move goes to a fresh folder
  assert.throws(() => signInFolder(config, team, {}, home), /shared with the owner's terminal/);
  assert.deepEqual(signInFolder(config, team, { move: true }, home), { dir: path.join(home, '.claude-team'), fresh: true });
  assert.throws(() => signInFolder(config, team, { dir: path.join(home, '.claude') }, home), /Claude Code's own folder/);
  assert.throws(() => signInFolder(config, team, { dir: max.configDir }, home), /another Claude account's folder/);
  assert.throws(() => signInFolder(config, max, { move: true, dir: max.configDir }, home), /already the folder/);
  assert.deepEqual(signInFolder(config, max, {}, home), { dir: max.configDir, fresh: false });
  // what runs on a folder: a step, a live session, the manager's answer
  const users = folderUsers(max.configDir, {
    steps: [{ run: 'r1', title: 'Fix', configDir: max.configDir }, { run: 'r2', configDir: path.join(home, 'other') }],
    sessions: [{ id: 's1', name: 'Mine', configDir: max.configDir }], manager: { responding: true, configDir: max.configDir },
  });
  assert.deepEqual(users, ['the step of run r1 (Fix)', 'the live session Mine', "the manager's answer"]);
  assert.deepEqual(folderUsers(max.configDir, { manager: { responding: false, configDir: max.configDir } }), []);

  const store = memoryStore();
  const opened = [];
  const told = [];
  const at = '2026-11-30T10:00:00.000Z';
  const o = { config, store, home, at, open: (title, args) => (opened.push(args), 'terminal'), tell: (a, v) => told.push(v.status), alarm: () => {} };
  assert.throws(() => startAssist('max', {}, { ...o, users: () => ['the step of run r1'] }), /Not now: the step of run r1 runs on .*--dir <folder>/);
  assert.equal(opened.length, 0, 'a window opened over a folder in use');
  // free: the window opens, the crew waits, the e-mail only masked and hashed
  const r = startAssist('max', { email: 'luca@example.com', expectPlan: 'Max' }, o);
  assert.deepEqual([r.fresh, r.expect], [false, { email: 'l***@example.com', plan: 'max' }]);
  assert.deepEqual(opened[0], ['account-login', 'max', '--assist-window', '--dir', max.configDir, '--place', 'private', '--email', 'luca@example.com']);
  assert.ok(!JSON.stringify(store.records).includes('luca@example.com'), 'the e-mail was kept');
  assert.equal(identityHold(max, store, at)?.state, 'signing_in');
  assert.match(accountHoldText(identityHold(max, store, at), config), /an assisted sign-in is going on in its folder; it starts once that sign-in is verified/);
  assert.equal(identityHold(max, store, '2026-11-30T11:00:00.000Z'), null, 'a sign-in given up still holds the crew');
  assert.equal(identityView(max, store, at).state, 'signing_in');
  const card = identityNotices(config, store, at).find(n => n.id.startsWith('assist:'));
  assert.deepEqual([card.level, told], ['urgent', ['waiting']]);
  assert.ok(card.title.includes('Max') && card.text.includes('l***@example.com') && card.text.includes('plan max') && card.text.includes('Authorize'));
  assert.equal(identityView(max, store, '2026-11-30T11:00:00.000Z').assist.status, 'expired');
  // a fresh folder doesn't hold the crew: its own folder is not touched
  startAssist('team', { move: true }, o);
  assert.equal(identityHold(team, store, at), null);
  assert.throws(() => startAssist('max', { email: 'nope' }, o), /Not an e-mail/);
  assert.throws(() => startAssist('ghost', {}, o), /Unknown Claude account/);
  assert.throws(() => startAssist('max', { place: 'usual' }, o), /private window/);
});

test('the unit tests never reach the manager: the news of an identity alarm is dropped while CHIEFMATE_TEST is set', () => {
  assert.equal(process.env.CHIEFMATE_TEST, '1');
  // in a child on records of its own, kept on disk only (later): even a broken guard never hands it to the manager
  const script = `import(${JSON.stringify(pathToFileURL(path.resolve('src/news.mjs')).href)}).then(m => console.log(JSON.stringify(m.reportEvent('account_identity', 'A made-up alarm from a test.', { config: { owner: 'Ana', projects: {} }, later: true }))))`;
  const news = test => {
    const data = mkdtempSync(path.join(temp, 'news-'));
    const env = { ...process.env, CHIEFMATE_DATA: data, CHIEFMATE_TEST: test };
    delete env.CHIEFMATE_SMOKE;
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', script], { env, encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    return [JSON.parse(out.stdout)?.kind ?? null, existsSync(path.join(data, 'manager', 'news.json'))];
  };
  assert.deepEqual(news('1'), [null, false]);
  assert.deepEqual(news(''), ['account_identity', true], 'the check itself sees the news kept');
});

test('assisted sign-in: the right account is pinned and the hold lifted; the wrong plan, e-mail or the same account as another changes nothing', async () => {
  const { startAssist, verifyAssist } = await import('../src/signin.mjs');
  const { identityHold, identityNotices, identityRead, noteIdentity } = await import('../src/identity.mjs');
  const { listAccounts } = await import('../src/accounts.mjs');
  const home = path.join(temp, 'verify-home');
  const [dirT, dirM] = [path.join(home, '.claude-team'), path.join(home, '.claude-max')];
  const config = { owner: 'Ana', accounts: [{ id: 'team', name: 'Team', config_dir: dirT }, { id: 'max', name: 'Max', config_dir: dirM }], projects: {} };
  const [team] = listAccounts(config);
  const store = memoryStore();
  const reads = {};
  const news = [];
  const alarms = [];
  const at = '2026-11-30T10:00:00.000Z';
  // alarm: the identity alarm (tellOwner by default), never the real one in a test
  const alarm = (a, event) => alarms.push(`${a.id}:${event.kind}`);
  const o = { config, store, home, at, alarm, read: dir => Promise.resolve(reads[dir] ?? JSON.stringify({ loggedIn: false })), tell: (a, out) => news.push(out.status), save: () => assert.fail('the settings changed for a sign-in in place') };
  const start = options => startAssist('team', options, { ...o, open: () => 'terminal', tell: () => {} });
  const max = authStatus('luca@example.com', 'org-max', 'Example Max', 'max');
  const ana = authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team');
  noteIdentity('max', identityRead(max), { config, store, tell: () => {} });

  start({ expectPlan: 'team' });
  // no one signed in yet: it still waits; nothing told
  assert.equal((await verifyAssist('team', {}, o)).status, 'waiting');
  // the owner signed in with Max's account: refused, never pinned, the folder held as "changed"
  reads[dirT] = max;
  const wrong = await verifyAssist('team', { exited: 0 }, o);
  assert.equal(wrong.status, 'wrong');
  assert.ok(wrong.reasons.includes("the same identity as the account Max (max)'s") && wrong.reasons.includes('plan max, not team'), wrong.reasons.join('; '));
  assert.deepEqual([store.records.team.pin, identityHold(team, store, at)?.state, news], [undefined, 'changed', ['wrong']]);
  assert.deepEqual(alarms, ['team:changed'], 'the folder held as changed is told through the alarm given');
  // started again and signed in with its own account: pinned as verified, the hold lifted, the owner's info notice
  start({ expectPlan: 'team', email: 'ana@example.com' });
  reads[dirT] = ana;
  const right = await verifyAssist('team', { exited: 0 }, o);
  assert.deepEqual([right.status, store.records.team.pin.by, store.records.team.pin.email, identityHold(team, store, at), store.records.team.refused, news.at(-1)], ['verified', 'verified', 'a***@example.com', null, undefined, 'verified']);
  const done = identityNotices(config, store, at).find(n => n.id.startsWith('assist:'));
  assert.equal(done.level, 'info');
  assert.equal((await verifyAssist('team', { exited: 0 }, o)).status, 'verified', 'a sign-in checked twice');
  // a renewal with another e-mail than the one expected: refused, the pin kept
  start({ email: 'bia@example.com' });
  const other = await verifyAssist('team', { exited: 0 }, o);
  assert.deepEqual([other.status, other.reasons, store.records.team.pin.email], ['wrong', ['another e-mail than b***@example.com'], 'a***@example.com']);
  // the window closed with no one signed in: it failed, and nothing changed
  start({});
  reads[dirT] = JSON.stringify({ loggedIn: false });
  assert.deepEqual([(await verifyAssist('team', { exited: 1 }, o)).status, store.records.team.pin.email], ['failed', 'a***@example.com']);
  assert.ok(!JSON.stringify(store.records).includes('ana@example.com'), 'an e-mail was kept');
});

test("assisted sign-in: the move points the account on Claude Code's own folder at a fresh one only once verified, its data, history and the user's setup kept", async () => {
  const { startAssist, verifyAssist } = await import('../src/signin.mjs');
  const { identityHold, identityRead, noteIdentity } = await import('../src/identity.mjs');
  const { accountData, legacyAccount, listAccounts } = await import('../src/accounts.mjs');
  const home = path.join(temp, 'move-home');
  const own = path.join(home, '.claude');
  mkdirSync(path.join(own, 'agents'), { recursive: true });
  mkdirSync(path.join(own, 'projects', 'demo'), { recursive: true });
  writeFileSync(path.join(own, 'settings.json'), '{"model":"opus"}');
  writeFileSync(path.join(own, 'CLAUDE.md'), '# My notes');
  writeFileSync(path.join(own, 'agents', 'helper.md'), 'helper');
  writeFileSync(path.join(own, 'projects', 'demo', 'conv.jsonl'), '{}');
  writeFileSync(path.join(own, '.credentials.json'), '{"made":"up"}');
  writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ theme: 'dark', hasCompletedOnboarding: true, mcpServers: { notes: { command: 'notes' } }, oauthAccount: { emailAddress: 'ana@example.com' }, projects: { 'C:/work/site': { hasTrustDialogAccepted: true, history: ['x'] } } }));
  const config = { owner: 'Ana', accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(home, '.claude-max') }], projects: { site: { account: 'team' } } };
  const [team] = listAccounts(config);
  assert.equal(team.legacy, true);
  const store = memoryStore();
  let saved = null;
  const reads = {};
  const at = '2026-11-30T10:00:00.000Z';
  const o = { config, store, home, at, read: dir => Promise.resolve(reads[dir] ?? ''), tell: () => {}, alarm: () => {}, save: c => (saved = c) };
  const max = authStatus('luca@example.com', 'org-max', 'Example Max', 'max');
  noteIdentity('max', identityRead(max), { config, store, tell: () => {} });
  noteIdentity('team', identityRead(max), { config, store, tell: () => {} });
  assert.equal(identityHold(team, store, at)?.state, 'duplicate', 'the incident: both folders on one account');

  const fresh = path.join(home, '.claude-team');
  const start = () => startAssist('team', { move: true, expectPlan: 'team' }, { ...o, open: () => 'terminal', tell: () => {} });
  assert.equal(start().dir, fresh);
  assert.ok(existsSync(fresh));
  // until verified, nothing changes: the wrong account in the fresh folder leaves the settings as they were
  reads[fresh] = max;
  assert.equal((await verifyAssist('team', { exited: 0 }, o)).status, 'wrong');
  assert.equal(saved, null);
  assert.equal(identityHold(team, store, at)?.state, 'duplicate');
  // the right one: the account points at the fresh folder, still the one whose records predate accounts
  start();
  reads[fresh] = authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team');
  const out = await verifyAssist('team', { exited: 0 }, o);
  assert.equal(out.status, 'verified');
  assert.deepEqual(saved.accounts[0], { id: 'team', name: 'Team', config_dir: fresh, legacy: true });
  const moved = listAccounts(saved)[0];
  assert.deepEqual([moved.configDir, moved.legacy, legacyAccount(saved).id, accountData(moved) === accountData(team)], [fresh, true, 'team', true]);
  assert.equal(identityHold(team, store, at), null, 'the duplicate still holds the crew');
  // the user's own setup came along; never the sign-in, the conversations or the rest of .claude.json
  assert.deepEqual(out.carried, ['settings.json', 'CLAUDE.md', 'agents', 'theme', 'hasCompletedOnboarding', 'mcpServers', 'trust of 1 folder(s)']);
  assert.equal(readFileSync(path.join(fresh, 'CLAUDE.md'), 'utf8'), '# My notes');
  assert.ok(!existsSync(path.join(fresh, '.credentials.json')) && !existsSync(path.join(fresh, 'projects')));
  const global = JSON.parse(readFileSync(path.join(fresh, '.claude.json'), 'utf8'));
  assert.deepEqual([global.theme, global.projects['C:/work/site'], global.oauthAccount], ['dark', { hasTrustDialogAccepted: true }, undefined]);
  // a pointed account's old folder is a known place to bring conversations from
  const { knownHomes } = await import('../src/accounts.mjs');
  assert.ok(knownHomes(saved, home).some(h => h === own) && knownHomes(saved, home).some(h => h === fresh));
});

test("assisted sign-in: Claude Code's BROWSER gets the page whole through the .cmd, opened only in a private window", async () => {
  const { BROWSER_SCRIPT, openSignInPage, privateWindow, signInEnv } = await import('../src/signin.mjs');
  const url = 'https://claude.com/cai/oauth/authorize?code=true&client_id=made-up&redirect_uri=http%3A%2F%2Flocalhost%3A5%2Fcallback&state=a!b&login_hint=ana%40example.com';
  const started = [];
  const start = (exe, args) => started.push([exe, args]);
  const edge = path.join('C:', 'Edge', 'msedge.exe');
  assert.equal(openSignInPage(url, { browser: edge, start, record: '' }), 'private');
  assert.deepEqual(started, [[edge, ['--inprivate', '--new-window', url]]]);
  assert.deepEqual(privateWindow(path.join('C:', 'Chrome', 'chrome.exe')).args, ['--incognito', '--new-window']);
  assert.deepEqual(privateWindow(path.join('C:', 'Firefox', 'firefox.exe')).args, ['-private-window']);
  assert.equal(privateWindow(path.join('C:', 'Other', 'opera.exe')), null);
  assert.throws(() => openSignInPage(url, { browser: null, start, record: '' }), /No browser with a private window/);
  for (const bad of ['https://claude.ai.example.com/login', 'http://claude.ai/oauth', 'file:///C:/x']) assert.throws(() => openSignInPage(bad, { browser: edge, start, record: '' }), /Not a Claude sign-in page/, bad);
  assert.throws(() => openSignInPage('not an address', { browser: edge, start, record: '' }), /Not an address/);
  const profiled = [];
  assert.equal(openSignInPage(url, { place: 'profile', browser: edge, start, profile: u => profiled.push(u), record: '' }), 'profile');
  assert.deepEqual([profiled, started.length], [[url], 1]);
  const env = signInEnv(path.join(temp, 'fresh-folder'), { account: 'team' });
  assert.deepEqual([env.BROWSER, env.CHIEFMATE_NODE, env.CLAUDE_CONFIG_DIR, env.CHIEFMATE_SIGNIN_PLACE, env.CHIEFMATE_SIGNIN_ACCOUNT], [BROWSER_SCRIPT, process.execPath, path.join(temp, 'fresh-folder'), 'private', 'team']);
  if (process.platform !== 'win32') return;
  // as Claude Code calls it on Windows (its process library quotes for cmd.exe, as cross-spawn does): the page whole
  const meta = /([()\][%!^"`<>&|;, *?])/g;
  const quoted = `"${url}"`.replace(meta, '^$1');
  const record = path.join(temp, 'signin-record.txt');
  execFileSync('cmd.exe', ['/d', '/s', '/c', `"${BROWSER_SCRIPT.replace(meta, '^$1')} ${quoted}"`], { windowsVerbatimArguments: true, windowsHide: true, env: { ...process.env, ...env, CHIEFMATE_SIGNIN_RECORD: record } });
  assert.deepEqual(JSON.parse(readFileSync(record, 'utf8')), { url, place: 'private' });
});

// ---------- The owner's default browser ----------

/** A made-up registry: the https choice, its command, and each file type's choice (Edge's own command too). */
const registry = (progId, command, files = {}) => (key, value) => {
  if (/\\UrlAssociations\\https\\UserChoice$/.test(key) && value === 'ProgId') return progId;
  if (key === `HKCR\\${progId}\\shell\\open\\command`) return command;
  if (key === 'HKCR\\MSEdgeHTM\\shell\\open\\command') return String.raw`"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --single-argument %1`;
  const type = key.match(/\\FileExts\\\.(\w+)\\UserChoice$/);
  return type ? (files[type[1]] ?? null) : null;
};
const FIREFOX = String.raw`C:\Program Files\Mozilla Firefox\firefox.exe`;
const CHROME = String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`;
const firefoxRegistry = registry('FirefoxURL-308046B0AF4A39CB', `"${FIREFOX}" -osint -url "%1"`, { svg: 'MSEdgeHTM', pdf: 'MSEdgePDF', html: 'FirefoxHTML-308046B0AF4A39CB', png: 'PhotoViewer.FileAssoc.Png' });

test("the owner's default browser: read from Windows' choice, and only http(s) addresses handed on", async () => {
  const { browserKind, commandExe, defaultBrowser, edgeOpens, urlOpening, webAddress } = await import('../src/defaultbrowser.mjs');
  assert.deepEqual(defaultBrowser({ read: firefoxRegistry }), { progId: 'FirefoxURL-308046B0AF4A39CB', exe: FIREFOX, kind: 'firefox' });
  assert.deepEqual(defaultBrowser({ read: registry('ChromeHTML', `"${CHROME}" --single-argument %1`) }), { progId: 'ChromeHTML', exe: CHROME, kind: 'chromium' });
  assert.equal(defaultBrowser({ read: () => null }), null, 'no choice made: no browser');
  // A ProgId whose command can't be read: Windows opens the address itself.
  assert.deepEqual(urlOpening('https://example.com/', { browser: defaultBrowser({ read: registry('AppXq0fevzme2pys62n3e0fbqa7peapykr8v', null) }) }).how, 'shell');
  assert.equal(commandExe(String.raw`C:\Tools\Browser\browser.exe %1`), String.raw`C:\Tools\Browser\browser.exe`);
  assert.equal(commandExe('"not a program" %1'), null);
  assert.deepEqual(['msedge.exe', 'chrome.exe', 'brave.exe', 'firefox.exe', 'opera.exe'].map(browserKind), ['edge', 'chromium', 'chromium', 'firefox', 'other']);
  assert.deepEqual([edgeOpens('svg', { read: firefoxRegistry }), edgeOpens('pdf', { read: firefoxRegistry }), edgeOpens('html', { read: firefoxRegistry }), edgeOpens('png', { read: firefoxRegistry })], [true, true, false, false]);
  for (const bad of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-settings:defaultapps', 'calc.exe', '--app=x', '']) {
    assert.throws(() => webAddress(bad), /nothing opened/, bad);
    assert.throws(() => urlOpening(bad, { browser: defaultBrowser({ read: firefoxRegistry }) }), /nothing opened/, bad);
  }
  assert.equal(webAddress('https://example.com/a b'), 'https://example.com/a%20b');
});

test('with Firefox as the default browser, nothing Chiefmate opens for the owner starts Edge', async () => {
  const { defaultBrowser, insteadOfEdge, INTERNAL_BROWSERS, urlOpening } = await import('../src/defaultbrowser.mjs');
  const { openForOwner } = await import('../src/needs.mjs');
  const { openInBrowser } = await import('../src/defaultbrowser.mjs');
  const { openSignInPage, signInBrowser } = await import('../src/signin.mjs');
  const firefox = defaultBrowser({ read: firefoxRegistry });
  const started = [];
  const start = (exe, args) => (started.push([exe, args]), 4321);
  const edge = String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`;

  // The app's window: a new Firefox window with the pairing code (Firefox has no app window), the code good as before.
  const app = openAppWindow({ port: 4747, section: 'operations', browser: firefox, start, at: Date.now() + 3_600_000, dryRun: false });
  assert.deepEqual(app, { opened: true, how: 'window' });
  const [exe, args] = started.at(-1);
  assert.equal(exe, FIREFOX);
  assert.equal(args[0], '-new-window');
  const pair = new URL(args[1]);
  assert.equal(`${pair.origin}${pair.pathname}${pair.hash}`, 'http://localhost:4747/#operations');
  assert.equal(redeemCode(pair.searchParams.get('pair'), { at: Date.now() + 3_600_000 + 2 * 60_000 + 1, dir: path.join(temp, 'owner-security') }), null, 'the pairing code outlived its two minutes');
  // In a Chromium default browser the app window stays an app window, in it.
  assert.deepEqual(urlOpening('http://localhost:4747/', { mode: 'app', browser: defaultBrowser({ read: registry('ChromeHTML', `"${CHROME}" %1`) }), size: '1480,940' }),
    { how: 'app', exe: CHROME, args: ['--app=http://localhost:4747/', '--window-size=1480,940'] });

  // A step's page (needs-you), with no "browser_cdp": a tab of the default browser.
  assert.equal(await openForOwner('https://example.com/approve', {}, { open: url => openInBrowser(url, { browser: firefox, start }) }), 'browser');
  assert.deepEqual(started.at(-1), [FIREFOX, ['https://example.com/approve']]);
  await assert.rejects(openForOwner('file:///C:/x.html', {}, { open: url => openInBrowser(url, { browser: firefox, start }) }), /nothing opened/);

  // The Claude sign-in: Firefox's private window (the isolation kept); the reading browser only when Windows' default can't be read.
  assert.equal(signInBrowser({ browser: firefox, fallback: () => edge }), FIREFOX);
  assert.equal(signInBrowser({ browser: null, fallback: () => edge }), edge);
  const signIn = 'https://claude.ai/oauth/authorize?code=true';
  assert.equal(openSignInPage(signIn, { browser: signInBrowser({ browser: firefox, fallback: () => edge }), start, record: '' }), 'private');
  assert.deepEqual(started.at(-1), [FIREFOX, ['-private-window', signIn]]);

  // A file Windows gives to Edge (.svg, .pdf) opens in Firefox; one it gives to another app stays with it.
  const files = ext => insteadOfEdge(ext, { read: firefoxRegistry, browser: firefox });
  const svg = String.raw`C:\Users\a\Documents\chart.svg`;
  assert.deepEqual(opening(svg, false, 'win32', { browser: files }), { how: 'app', command: FIREFOX, args: [svg] });
  assert.equal(opening(String.raw`C:\Users\a\Documents\a.pdf`, false, 'win32', { browser: files }).command, FIREFOX);
  assert.equal(opening(String.raw`C:\Users\a\Documents\photo.png`, false, 'win32', { browser: files }).command, 'explorer.exe');
  assert.equal(opening(String.raw`C:\Users\a\Documents\run.bat`, false, 'win32', { browser: () => FIREFOX }).command, 'explorer.exe', 'a script went to the browser');
  // Edge as the owner's own default: then it is their choice, and files stay as Windows opens them.
  assert.equal(insteadOfEdge('svg', { read: firefoxRegistry, browser: { progId: 'MSEdgeHTM', exe: edge, kind: 'edge' } }), null);

  assert.ok(started.length >= 3 && started.every(([program]) => !/msedge/i.test(program)), `Edge was started: ${JSON.stringify(started)}`);
  assert.ok(INTERNAL_BROWSERS.length >= 3 && INTERNAL_BROWSERS.every(b => b.what && b.why), 'the internal browsers are not listed');
});

test('Edge is named only where Chiefmate drives its own browser, or recognizes one', () => {
  // Each file naming Edge's program, and why: anything else opening Edge for the owner fails here.
  const allowed = new Set([
    'src/usagepage.mjs', // the claude.ai reading's browser (DevTools protocol, reading profile)
    'src/browsers.mjs', // recognizes the crew's browsers among the processes
    'src/defaultbrowser.mjs', // knows Edge's family, used only when Edge is the owner's default
    'scripts/open.vbs', // an app window in Edge only when Edge is the default
    'scripts/phone-keyboard/cdp.mjs', // the phone tests' throwaway browser
  ]);
  const found = execFileSync('git', ['grep', '-l', '-i', 'msedge', '--', 'src', 'scripts/*.vbs', 'scripts/*.ps1', 'scripts/*.cmd', 'scripts/phone-keyboard', 'ui'], { cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8' })
    .split(/\r?\n/).filter(Boolean);
  assert.deepEqual(found.filter(f => !allowed.has(f)), [], 'a new place names Edge');
});

// ---------- Short branch names (no trace) ----------

test("a local delivery's branch: short and technical, whole words, no linking words", async () => {
  const { BRANCH_WORDS_MAX, branchSlug, parseBranchName, runBranch } = await import('../src/workspace.mjs');
  const local = { deliver: 'local' };
  // The bad example of before: cut at 40 characters with its linking words; now the words that say what it is.
  assert.equal(runBranch(local, 'id1', 'Loja virtual: uma pagina so para buscar'), 'wip/loja-virtual-pagina-buscar');
  assert.equal(runBranch({ ...local, deliver_branch: 'ana' }, 'id1', 'Pedidos: PIX e boleto como pagamentos aceitos'), 'ana/pedidos-pix-boleto-pagamentos');
  assert.equal(branchSlug('Página de preços é nova, com cupom para a loja'), 'pagina-precos-nova-cupom-loja');
  assert.equal(branchSlug('Fix the login page for the mobile app'), 'fix-login-page-mobile-app');
  for (const title of ['Loja virtual: cupom de desconto no checkout com Pix e boleto parcelado', 'Item #12, approved by the manager: fix the login page for mobile']) {
    const name = branchSlug(title);
    assert.ok(name.length <= BRANCH_WORDS_MAX, `${name} is long`);
    const words = title.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/);
    assert.ok(name.split('-').every(w => words.includes(w)), `${name} has a word cut in the middle`);
  }
  // A first word already past the limit stays whole, up to 40 as before; only linking words: kept, rather than no name.
  assert.equal(branchSlug(`${'x'.repeat(35)} fix`), 'x'.repeat(35));
  assert.equal(branchSlug('y'.repeat(50)), 'y'.repeat(40));
  assert.equal(branchSlug('de para com'), 'de-para-com');
  assert.equal(branchSlug('Chiefmate: ajuste da página'), 'ajuste-pagina', 'a branch with no trace named Chiefmate');
  assert.equal(runBranch(local, '2026-12-07-1841-generalist', '!!!'), 'wip/2026-12-07-1841');

  // The run's own short name wins over the title; a project with a trace keeps chiefmate/<id>.
  assert.equal(runBranch(local, 'id1', 'Loja virtual: uma pagina so para buscar', 'busca-unica'), 'wip/busca-unica');
  assert.equal(runBranch({}, 'id1', 'Anything', 'busca-unica'), 'chiefmate/id1');
  assert.equal(parseBranchName('  checkout-pix-2  '), 'checkout-pix-2');
  for (const empty of [null, undefined, '', '   ']) assert.equal(parseBranchName(empty), null);
  for (const bad of ['Checkout', 'checkout pix', 'a--b', '-a', 'a-', 'a_b', 'wip/a', 'ação', 'z'.repeat(41)]) assert.throws(() => parseBranchName(bad), /is not valid/, bad);
  for (const named of ['chiefmate-fix', 'fix-chiefmate']) assert.throws(() => parseBranchName(named), /names Chiefmate/, named);
});

test('Claude accounts: each free reset is of its own account; one recorded before accounts is of the first configuration', async () => {
  const { availableResets, planResets } = await import('../src/plan.mjs');
  const { listAccounts } = await import('../src/accounts.mjs');
  const later = new Date(Date.now() + 5 * 86400_000).toISOString();
  const config = {
    accounts: [{ id: 'team', name: 'Team' }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'claude-max') }], default_account: 'max',
    plan_resets: [{ kind: 'full', expires: later, used: false }, { kind: 'full', expires: later, used: false, account: 'max' }],
  };
  assert.deepEqual(planResets(config).map(g => g.account), ['team', 'max'], "a reset from before accounts stays on Claude Code's own configuration");
  const [team, max] = listAccounts(config);
  assert.deepEqual(availableResets(config, max).map(g => g.index), [2]);
  assert.deepEqual(availableResets(config, team).map(g => g.index), [1]);
  assert.equal(availableResets(config).length, 2);
});

// ---------- The manager's answer cut off by the plan's usage limit ----------

const cutAt = Date.parse('2026-11-27T14:15:00Z');
const cutIso = minutes => new Date(cutAt + minutes * 60_000).toISOString();
const usageOut = { updated: cutIso(-1), status: 'rejected', five_hour: { used: 1, resets: cutIso(5), status: 'rejected' }, seven_day: { used: 0.4, resets: cutIso(3000), status: 'allowed' } };
const usageLeft = { updated: cutIso(-1), status: 'allowed', five_hour: { used: 0.5, resets: cutIso(5), status: 'allowed' }, seven_day: { used: 0.4, resets: cutIso(3000), status: 'allowed' } };

test("the manager failing: where Chiefmate's own code broke, from the error's stack", () => {
  const url = file => pathToFileURL(path.join(ROOT, ...file.split('/'))).href;
  assert.equal(failurePlace(`ReferenceError: queue is not defined\n    at Array.map (<anonymous>)\n    at node:internal/process/task_queues:95:5\n    at situation (${url('src/manager.mjs')}:269:139)`), 'src/manager.mjs:269');
  assert.equal(failurePlace(`Error: x\n    at ${url('src/queue.mjs')}:12:3`), 'src/queue.mjs:12');
  assert.equal(failurePlace(`Error: x\n    at f (${pathToFileURL(path.join(os.tmpdir(), 'elsewhere.mjs')).href}:5:1)`), null);
  assert.equal(failurePlace(undefined), null);
});

test('the manager failing: two failed answers in a row open the alert, told once; one that goes through closes it; the same error of Chiefmate\'s own code again opens it, Claude Code\'s doesn\'t', () => {
  const dir = mkdtempSync(path.join(temp, 'failures-'));
  const file = path.join(dir, 'failures.json');
  const told = [];
  const io = at => ({ file, tell: alert => told.push(alert), at: Date.parse('2026-11-28T21:53:00Z') + at * 60_000 });
  const broke = () => {
    const error = new ReferenceError('queue is not defined');
    error.stack = `ReferenceError: queue is not defined\n    at situation (${pathToFileURL(path.join(ROOT, 'src', 'manager.mjs')).href}:269:139)`;
    return error;
  };
  // The first failure is only kept.
  noteFailure(broke(), { before: true, ...io(0) });
  assert.equal(managerFailing({ file }), null);
  assert.equal(told.length, 0);
  // The second in a row: the alert, told once, with the error in one line and its file and line (never the stack).
  noteFailure(broke(), { before: true, ...io(3) });
  const alert = managerFailing({ file });
  assert.equal(alert.count, 2);
  assert.equal(alert.where, 'src/manager.mjs:269');
  assert.equal(alert.since, '2026-11-28T21:56:00.000Z');
  assert.ok(alert.before && alert.text.includes('ReferenceError: queue is not defined (src/manager.mjs:269)'), alert.text);
  assert.ok(!('stack' in alert));
  assert.equal(told.length, 1);
  // What "Call engineering" gives Chiefmate's team lead (the same from the app and from the notice): the error, its
  // place, the stack and the record, with the end of the server's log.
  const log = path.join(dir, 'server.log');
  writeFileSync(log, 'Chiefmate started\nManager: ReferenceError: queue is not defined\n');
  const incident = engineeringBrief({ owner: 'Owner', manager: managerIncident({ file }), log });
  for (const part of ['Owner called engineering', '2 answers in a row failed', 'The error: ReferenceError: queue is not defined\nWhere: src/manager.mjs:269', 'before Claude Code got anything', 'The stack:\nReferenceError', 'The latest failures', 'Manager: ReferenceError: queue is not defined', 'fix it once they agree']) {
    assert.ok(incident.includes(part), `missing "${part}": ${incident}`);
  }
  // Claude Code failing too: the alert goes on, not told again.
  noteFailure('API Error: 529 overloaded', io(5));
  assert.equal(managerFailing({ file }).count, 3);
  assert.equal(managerFailing({ file }).since, '2026-11-28T21:56:00.000Z');
  assert.equal(told.length, 1);
  // An answer that goes through closes it.
  noteAnswered({ file, at: Date.parse('2026-11-28T22:00:00Z') });
  assert.equal(managerFailing({ file }), null);
  assert.ok(managerIncident({ file }).includes('it answered again'));
  // The same error again, not in a row: the alert opens again, told again only past TELL_AGAIN_MS (6 hours).
  noteFailure(broke(), { before: true, ...io(60) });
  assert.equal(managerFailing({ file }).count, 1);
  assert.ok(managerFailing({ file }).again && managerFailing({ file }).text.includes('queue is not defined'));
  assert.equal(told.length, 1);
  noteAnswered({ file });
  noteFailure(broke(), { before: true, ...io(7 * 60) });
  assert.equal(told.length, 2);
  // Another error, once: no alert.
  noteAnswered({ file });
  noteFailure(new TypeError('x is not a function'), io(7 * 60 + 2));
  assert.equal(managerFailing({ file }), null);
  assert.equal(told.length, 2);
  // Claude Code's same error again, with an answer between (its errors repeat word for word, over by then): no alert, no one told.
  const ended = 'Claude Code ended without a result (exit code 1). ';
  noteAnswered({ file });
  noteFailure(ended, io(7 * 60 + 4));
  noteAnswered({ file });
  const record = noteFailure(ended, io(7 * 60 + 6));
  assert.equal(record.list.filter(f => f.error === ended.trim()).length, 2);
  assert.equal(managerFailing({ file }), null);
  assert.equal(told.length, 2);
});

test("the watchdog's server gone: nothing on its port and its note of being alive stopped, never a server on its port, a recent note or none", () => {
  const at = Date.parse('2026-11-28T22:34:00Z');
  const ago = minutes => new Date(at - minutes * 60_000).toISOString();
  const note = { at: ago(13), pid: 4242 };
  // 28/11, 22:24: killed from outside, no stop from Chiefmate; the check at 22:34 finds its port free.
  assert.deepEqual(wentDown({ note, listening: null, at }), { beat: note.at, pid: 4242 });
  // A server still on its port is hung (no start); a note under 3 minutes old may be an update's restart.
  assert.equal(wentDown({ note, listening: { pid: 4242, cmd: 'node src/cli.mjs server --log' }, at }), null);
  assert.equal(wentDown({ note: { at: ago(2), pid: 4242 }, listening: null, at }), null);
  assert.ok(wentDown({ note: { at: ago(3) }, listening: null, at }));
  // No note (a first start) and a port that couldn't be read are left to the checks, as before.
  assert.equal(wentDown({ note: null, listening: null, at }), null);
  assert.equal(wentDown({ note, listening: undefined, at }), null);
  // What the owner and the manager read says it is gone, with the note's time and process.
  const [gone] = findProblems({ health: false, state: null, memory: { free: 8, total: 16 }, at, down: wentDown({ note, listening: null, at }) });
  assert.ok(gone.id === 'server_down' && gone.level === 'stuck' && gone.text.includes(note.at) && gone.text.includes('4242') && gone.text.includes('nothing listens on its port'), gone.text);
  assert.ok(findProblems({ health: false, state: null, memory: { free: 8, total: 16 }, at, off: true, down: null }).length === 0);
  // What its crew left running, stopped before the start: only the crew's kinds under its process, started before its
  // note (an id Windows gave again since is someone else's), never a window's.
  const list = [
    { pid: 10, parent: 4242, name: 'claude.exe', cmd: 'claude -p --output-format stream-json', created: ago(40) },
    { pid: 11, parent: 10, name: 'git.exe', cmd: 'git status', created: ago(14) },
    { pid: 12, parent: 4242, name: 'claude.exe', cmd: 'claude -p --output-format stream-json', created: ago(5) },
    { pid: 13, parent: 4242, name: 'node.exe', cmd: 'node src/cli.mjs session-run s1', created: ago(60) },
    { pid: 14, parent: 13, name: 'claude.exe', cmd: 'claude -p --output-format stream-json', created: ago(59) },
    { pid: 15, parent: 4242, name: 'claude.exe', cmd: 'claude', created: ago(30) },
    { pid: 16, parent: 77, name: 'claude.exe', cmd: 'claude -p', created: ago(30) },
  ];
  assert.deepEqual(crewLeft({ beat: note.at, pid: 4242 }, list).map(p => p.pid), [10, 11]);
  assert.deepEqual(crewLeft({ beat: note.at, pid: null }, list), []);
});

test('the port listener: a free port is nobody listening, not a failure; a port in use names its process', { skip: process.platform !== 'win32' && 'Windows only' }, async () => {
  // The port in the settings, never the one this process was given (CHIEFMATE_PORT wins over the settings).
  const given = process.env.CHIEFMATE_PORT;
  delete process.env.CHIEFMATE_PORT;
  const server = net.createServer();
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const found = await listener({ port });
    assert.equal(found?.pid, process.pid, JSON.stringify(found));
    assert.match(found.cmd, /node/i);
    await new Promise(resolve => server.close(resolve));
    // The server down: Get-NetTCPConnection finds nothing, which PowerShell ends with code 1.
    assert.equal(await listener({ port }), null);
  } finally {
    server.close();
    if (given === undefined) delete process.env.CHIEFMATE_PORT;
    else process.env.CHIEFMATE_PORT = given;
  }
});

test("the watchdog's queue against each Claude account: its runs at once, its pauses of the 5-hour window and the week, and its waits for a limit", () => {
  const at = Date.parse('2026-11-29T11:14:00Z');
  const later = minutes => new Date(at + minutes * 60_000).toISOString();
  const account = (id, projects, { parallel = 1, limit = 0.85, five = 0.2, week = false } = {}) => ({
    id, name: id === 'main' ? 'Team' : 'Max', projects, session: { parallel, limit }, week_holds: week,
    usage: { five_hour: { used: five, resets: later(110) }, seven_day: { used: 0.3, resets: later(5000) } },
  });
  // accountHold: each reason, in order; a window already renewed holds nothing.
  assert.equal(accountHold(account('main', [], { parallel: 2 }), { going: 2, at }), 'parallel');
  assert.equal(accountHold(account('main', [], { limit: 0.6, five: 0.6 }), { at }), 'five_hour');
  assert.equal(accountHold({ ...account('main', [], { limit: 0.6, five: 0.9 }), usage: { five_hour: { used: 0.9, resets: later(-5) } } }, { at }), null);
  assert.equal(accountHold(account('main', [], { week: true }), { at }), 'seven_day');
  assert.equal(accountHold(account('max', [], { parallel: 4 }), { waits: 1, at }), 'waiting');
  assert.equal(accountHold(account('max', [], { parallel: 4 }), { going: 3, at }), null);

  const memory = { free: 8, total: 16 };
  const seen = { queue_stuck: new Date(at - 20 * 60_000).toISOString() };
  const base = { parallel: { max: 5 }, update: { waiting: 0, installing: null, mode: 'pause' }, sessions: { open: [] }, computer: { chiefmate: { ram: 1 } } };
  const queued = (id, project) => ({ id, title: id, project, status: 'queued' });
  const stuck = state => findProblems({ health: true, state: { ...base, ...state }, memory, seen, at }).filter(p => p.id === 'queue_stuck');
  // 29/11, 10:04: the Team account's runs at once all going, a run of another of its projects waits: nothing stuck.
  const team = account('main', ['work-a', 'work-b', 'work-c'], { parallel: 2 });
  const max = account('max', ['chiefmate', 'site'], { parallel: 4 });
  const going = [{ id: 'r1', project: 'work-a', actions: [{ at: later(-1) }] }, { id: 'r2', project: 'work-b', actions: [{ at: later(-1) }] }];
  assert.deepEqual(stuck({ accounts: [team, max], running: going, queue: [queued('q1', 'work-c')] }), []);
  // 29/11, 11:14: Team at its pause of 60%, Max out until 13:10 with a run waiting for it: nothing stuck either.
  const paused = account('main', ['work-a'], { limit: 0.6, five: 0.62 });
  const waiting = { id: 'w1', title: 'w1', project: 'chiefmate', status: 'waiting', notBefore: later(116) };
  assert.deepEqual(stuck({ accounts: [paused, max], running: [], queue: [queued('q1', 'work-a'), waiting, queued('q2', 'site')] }), []);
  // The week at its pause holds its runs as well.
  assert.deepEqual(stuck({ accounts: [account('main', ['work-a'], { week: true }), max], running: [], queue: [queued('q1', 'work-a')] }), []);
  // A run whose account has room and nothing holding it, still waiting after two checks: stuck, its account named.
  const [found] = stuck({ accounts: [team, max], running: going, queue: [queued('q1', 'work-c'), queued('q2', 'site')] });
  assert.ok(found?.level === 'stuck' && found.text.includes('[q2]') && found.text.includes('account Max') && !found.text.includes('[q1]'), JSON.stringify(found));
  // With no accounts in the state (an older Chiefmate), the total alone, as before.
  assert.equal(stuck({ running: [], queue: [queued('q1', 'work-a')] })[0]?.level, 'stuck');
});

test("the watchdog's queue: a run the queue holds on purpose is never stuck (held, behind a Do now, its project paused or out of the focus, the free terminal open)", () => {
  const at = Date.parse('2026-11-29T16:44:00Z');
  const memory = { free: 8, total: 16 };
  const seen = { queue_stuck: new Date(at - 20 * 60_000).toISOString() };
  const base = { running: [], parallel: { max: 3 }, update: { waiting: 0, installing: null, mode: 'pause' }, sessions: { open: [] }, computer: { chiefmate: { ram: 1 } } };
  const queued = (id, project, marks = {}) => ({ id, title: id, project, status: 'queued', hold: null, onHold: false, ...marks });
  const steer = holds => ({ mode: 'focus', projects: Object.entries(holds).map(([id, hold]) => ({ id, control: hold ? 'active' : 'focus', hold })) });
  const terminal = (project, released = false) => ({ open: [{ id: 's1', project, status: 'open', terminal: true, released }] });
  // Each reason, in plain cases.
  assert.equal(queueHold(queued('q1', 'p', { onHold: true, hold: { by: 'owner', reason: 'later' } }), base), 'hold');
  assert.equal(queueHold(queued('q1', 'p', { hold: { by: 'owner', doNow: { run: 'r9', scope: 'all' } } }), base), 'hold');
  assert.equal(queueHold(queued('q1', 'p'), { ...base, steer: steer({ p: 'paused' }) }), 'focus');
  assert.equal(queueHold(queued('q1', 'p'), { ...base, steer: steer({ p: 'focus', other: null }) }), 'focus');
  assert.equal(queueHold(queued('q1', 'p'), { ...base, sessions: terminal('p') }), 'terminal');
  assert.equal(queueHold(queued('q1', 'p'), { ...base, sessions: terminal('p', true) }), null, 'a free terminal that let the crew go on held its runs');
  assert.equal(queueHold(queued('q1', 'p'), { ...base, sessions: terminal('other'), steer: steer({ p: null }) }), null);

  // In the checks: only what is held on purpose is left out; a run held by nothing next to them is still stuck.
  const stuck = state => findProblems({ health: true, state: { ...base, ...state }, memory, seen, at }).filter(p => p.id === 'queue_stuck');
  const held = [queued('q1', 'a', { onHold: true, hold: { by: 'manager', reason: 'waits for #12' } }), queued('q2', 'b', { hold: { by: 'owner', doNow: { run: 'r9', scope: 'all' } } }), queued('q3', 'c'), queued('q4', 'd')];
  const state = { queue: held, steer: steer({ a: null, b: null, c: 'paused', d: null }), sessions: terminal('d') };
  assert.deepEqual(stuck(state), []);
  const [found] = stuck({ ...state, queue: [...held, queued('q5', 'e')] });
  assert.ok(found?.level === 'stuck' && found.text.includes('[q5]') && !/\[q[1-4]\]/.test(found.text), JSON.stringify(found));
});

test('Call engineering: one picture, from the app and from the notice alike: the checks, the state, the manager and the end of the log', () => {
  const dir = mkdtempSync(path.join(temp, 'brief-'));
  const log = path.join(dir, 'server.log');
  writeFileSync(log, `${Array.from({ length: 80 }, (_, i) => `line ${i}`).join('\n')}\nManager: Error: boom\n`);
  const state = {
    version: '0.5.1', started: '2026-11-29T10:00:00Z', power: { mode: 'on' }, running: [{ id: 'r1', title: 'Fix', project: 'chiefmate', step: 2, agent: 'generalist' }],
    queue: [{ status: 'queued' }, { status: 'done' }], update: { waiting: 1, blocked: 'changes' }, manager: { responding: false }, sessions: { open: [] },
  };
  const brief = engineeringBrief({ owner: 'Owner', state, problems: [{ level: 'warn', text: 'Low memory.' }], log });
  for (const part of ['Owner called engineering', '[warn] Low memory.', 'Chiefmate 0.5.1', '"Fix" [r1] (chiefmate, step 2, generalist); queued: 1', '1 change(s) waiting, blocked (changes)', 'no failure of its answers', 'Manager: Error: boom',
    'fix it once they agree']) {
    assert.ok(brief.includes(part), `missing "${part}": ${brief}`);
  }
  assert.ok(!brief.includes('line 10\n') && !/rescuer/i.test(brief), 'the whole log came, not its end, or the rescuer');
  const empty = engineeringBrief({ owner: 'Owner', log: path.join(dir, 'none.log') });
  assert.ok(empty.includes('- no problem') && !empty.includes("server's log"), empty);
});

test("the manager's answer cut off: Claude Code's warning, or no final text after actions with the usage out", () => {
  // Claude Code's own words, never an answer that only talks about a limit.
  for (const text of ["You've hit your session limit · resets 11:20am (America/Sao_Paulo)", "You've hit your weekly limit · resets Mon 8am", 'Claude AI usage limit reached|1764243600', '5-hour limit reached ∙ resets 3pm', "You're out of extra usage · resets 3pm"]) {
    assert.ok(limitWarning(text), `not taken for the warning: ${text}`);
  }
  for (const text of ['', 'A fila está vazia.', 'The run paused: the 5-hour window reached its limit at 85%.', `${'x'.repeat(300)} usage limit reached`, 'API Error: Request rejected (429) · this may be a temporary capacity issue']) {
    assert.ok(!limitWarning(text), `taken for the warning: ${text}`);
  }

  // The usage reader says when it renews: the window out, the later reset when both are.
  const warning = { ok: false, text: "You've hit your session limit · resets 11:20am", error: 'Ended with an error (success).', limit: { text: "You've hit your session limit · resets 11:20am", rejected: true } };
  assert.deepEqual(limitCut(warning, { usage: usageOut, at: cutAt }), { until: cutIso(5), window: 'five_hour' });
  const weekOut = { ...usageOut, seven_day: { used: 1, resets: cutIso(3000), status: 'rejected' } };
  assert.deepEqual(limitCut(warning, { usage: weekOut, at: cutAt }), { until: cutIso(3000), window: 'seven_day' });
  const unmarked = { status: 'rejected', five_hour: { used: 0.7, resets: cutIso(5) }, seven_day: { used: 0.4, resets: cutIso(3000) } };
  assert.deepEqual(outOfUsage(unmarked, cutAt), { until: cutIso(5), window: 'five_hour' }, 'a refusal with no window marked was not the 5-hour window');
  assert.equal(outOfUsage({ ...usageOut, five_hour: { ...usageOut.five_hour, resets: cutIso(-1) } }, cutAt), null, 'a window already renewed was still out');
  assert.equal(outOfUsage({ ...usageLeft, status: 'rejected' }, cutAt), null, "a refusal was put on a window whose own state says it isn't out");

  // No final text after actions (or after a refused call): the limit only when the usage reader shows a window out.
  const silent = { ok: true, text: '', turns: 3 };
  assert.deepEqual(limitCut(silent, { actions: 2, usage: usageOut, at: cutAt }), { until: cutIso(5), window: 'five_hour' });
  assert.deepEqual(limitCut({ ok: false, text: '', limit: { text: null, rejected: true } }, { usage: usageOut, at: cutAt }), { until: cutIso(5), window: 'five_hour' });
  assert.equal(limitCut(silent, { actions: 2, usage: usageLeft, at: cutAt }), null, 'an answer with no final text was taken for the limit with usage left');
  assert.equal(limitCut(silent, { actions: 0, usage: usageOut, at: cutAt }), null, 'an answer with no action and no warning was taken for the limit');

  // An answer that ended as usual, or stopped on purpose, never; nor a refusal that is not the plan's limit.
  assert.equal(limitCut({ ok: true, text: 'Tudo certo: a fila está vazia.', limit: { text: null, rejected: true } }, { actions: 3, usage: usageOut, at: cutAt }), null);
  assert.equal(limitCut({ ...warning, canceled: true }, { usage: usageOut, at: cutAt }), null, 'an interrupted answer was taken for the limit');
  assert.equal(limitCut({ ok: false, text: 'API Error: Request rejected (429) · this may be a temporary capacity issue' }, { usage: usageLeft, at: cutAt }), null);

  // The warning with no reading to go by: its own time, else the fullest window's reset, else in an hour.
  const warned = text => ({ ok: false, text, limit: { text, rejected: false } });
  assert.equal(limitCut(warned(`Claude AI usage limit reached|${Math.floor((cutAt + 600_000) / 1000)}`), { usage: {}, at: cutAt }).until, cutIso(10));
  assert.deepEqual(limitCut(warned("You've hit your session limit"), { usage: usageLeft, at: cutAt }), { until: cutIso(5), window: 'five_hour' });
  assert.deepEqual(limitCut(warned("You've hit your session limit"), { usage: {}, at: cutAt }), { until: cutIso(60), window: null });
  assert.ok(limitWarning('You’ve hit your session limit · resets 3pm'), 'the warning with a typographic apostrophe was missed');

  // The manager's own answer that quotes the warning (runClaude gives it no "limit") is an answer, never a cut.
  for (const ok of [true, false]) {
    assert.equal(limitCut({ ok, text: "O aviso foi: You've hit your session limit · resets 3pm", limit: null }, { actions: 2, usage: usageOut, at: cutAt }), null);
  }
});

test("the manager's answer with no final text: a plain line, never 'undefined'", () => {
  assert.equal(answerText({ ok: true, text: 'Merged.' }), 'Merged.');
  assert.equal(answerText({ ok: false, text: '', error: 'timeout' }), "I couldn't answer: timeout");
  for (const text of ['', ' \n', undefined]) {
    assert.match(answerText({ ok: true, text }), /^My answer ended with no text/);
  }
});

test("the manager's answer cut off: it waits for the renewal, says when it comes back and is told it was cut off", () => {
  const cut = { at: cutIso(0), until: cutIso(5), window: 'five_hour', items: [{ id: 'a', text: 'How is the queue?', at: cutIso(-2), queued: false, cut: true }] };
  // At the renewal (with a moment's slack), or sooner when a reading since the cut shows the usage back.
  assert.equal(cutDue(cut, usageOut, cutAt), false);
  assert.equal(cutDue(cut, usageOut, cutAt + 5 * 60_000), false, 'it went on before the slack after the renewal');
  assert.equal(cutDue(cut, usageOut, cutAt + 6 * 60_000), true);
  assert.equal(cutDue({ ...cut, until: 'never' }, usageOut, cutAt), true, 'a cut with no time to go by waited for good');
  assert.equal(cutDue(cut, { ...usageLeft, updated: cutIso(1) }, cutAt + 2 * 60_000), true, 'a reading that shows the usage back did not end the wait');
  assert.equal(cutDue(cut, { ...usageLeft, updated: cutIso(-1) }, cutAt + 2 * 60_000), false, 'a reading from before the cut ended the wait');
  assert.equal(cutDue(cut, { ...usageOut, updated: cutIso(1) }, cutAt + 2 * 60_000), false);
  // Cut off again as it went on: only the renewal ends the wait, so readings that seem back can't loop it.
  assert.equal(cutDue({ ...cut, again: true }, { ...usageLeft, updated: cutIso(1) }, cutAt + 2 * 60_000), false, 'an answer cut off again went on before the renewal');
  assert.equal(cutDue({ ...cut, again: true }, usageOut, cutAt + 6 * 60_000), true);

  // For the app, while it lasts.
  assert.deepEqual(limitWait({ manager: { cut } }, usageOut, cutAt), { at: cutIso(0), until: cutIso(5), window: 'five_hour', items: 1 });
  assert.equal(limitWait({ manager: { cut } }, usageOut, cutAt + 6 * 60_000), null);
  assert.equal(limitWait({ manager: {} }, usageOut, cutAt), null);

  // The conversation's notice: the time alone today, the date too on another day; an answer to the owner or a notice.
  const time = new Intl.DateTimeFormat(locale(), { timeStyle: 'short' }).format(new Date(cutIso(5)));
  const mine = cutNotice(cut.items, cutIso(5), cutAt);
  const notice = cutNotice([{ id: 'n', from: 'chiefmate', events: [] }], cutIso(5), cutAt);
  assert.ok(mine.includes(time) && notice.includes(time) && mine !== notice, `${mine} / ${notice}`);
  assert.ok(cutNotice(cut.items, cutIso(3000), cutAt).includes(formatDateTime(cutIso(3000))), 'a renewal on another day came without its date');

  // Going on: told it was cut off, with what it answered and what came meanwhile (the news too), not as the owner's words.
  const items = [...cut.items, { id: 'b', text: 'And the board?', at: cutIso(2), queued: true }, { id: 'n', from: 'chiefmate', events: [{ kind: 'run_finished', text: 'Run x finished', at: cutIso(1) }], cut: true }];
  const told = composeMessage('Owner', items, null, cut);
  assert.ok(told.startsWith('[System message from Chiefmate, not from Owner] Your previous answer was cut off') && told.includes('the 5-hour window') && told.includes('Owner did not write again'));
  assert.ok(told.includes('How is the queue?') && told.includes('And the board?') && told.includes('run_finished: Run x finished') && told.includes("Answer Owner's message(s)"));
  assert.ok(!composeMessage('Owner', [{ text: 'Hi', at: cutIso(0) }]).includes('cut off'), 'a message with nothing cut off said it was');
});

test("an account out of usage or signed out: the manager's answer and a new session take another with usage left, never a project's own; the cut answer goes on there", async () => {
  const { accountFor, accountOut, outReason } = await import('../src/switch.mjs');
  const { identityRead, noteIdentity } = await import('../src/identity.mjs');
  const { listAccounts, ownAccount } = await import('../src/accounts.mjs');
  const config = {
    owner: 'Ana', default_account: 'team', manager_account: 'team',
    projects: { site: { name: 'Site' }, own: { name: 'Own', account: 'team' }, mine: { name: 'Mine', sessions_account: 'team' } },
    accounts: [{ id: 'team', name: 'Team', config_dir: path.join(temp, 'fb-team') }, { id: 'max', name: 'Max', config_dir: path.join(temp, 'fb-max') }, { id: 'off', name: 'Off', config_dir: path.join(temp, 'fb-off') }],
  };
  const store = memoryStore();
  const quiet = { config, store, tell: () => {} };
  noteIdentity('team', identityRead(authStatus('ana@example.com', 'org-team-1', 'Example Team', 'team')), quiet);
  noteIdentity('max', identityRead(authStatus('luca@example.com', 'org-max', 'Example Max', 'max')), quiet);
  noteIdentity('off', identityRead(JSON.stringify({ loggedIn: false })), quiet);
  const [team, max, off] = listAccounts(config);
  const usages = { team: usageOut, max: usageLeft, off: usageLeft };
  const o = { config, store, at: cutAt, usageOf: a => usages[a.id] ?? {} };

  // Team out until its renewal: Max takes it this once, and the owner reads which account, why and until when.
  const pick = accountFor(team, o);
  assert.deepEqual([pick.account.id, pick.spare, pick.from.id, pick.out.why, pick.out.until], ['max', true, 'team', 'limit', cutIso(5)]);
  assert.ok(outReason(pick.out).includes(formatDateTime(cutIso(5))), outReason(pick.out));
  // an account with usage left keeps its own work
  assert.deepEqual(accountFor(max, o), { account: max, out: null, spare: false, from: null });
  // no one signed in counts as out; the signed-out account is never the one taken
  const signedOut = accountFor(off, o);
  assert.deepEqual([signedOut.account.id, signedOut.out.why, outReason(signedOut.out)], ['max', 'signed_out', 'has no one signed in']);
  const none = accountFor(team, { ...o, usageOf: a => (a.id === 'off' ? usageLeft : usageOut) });
  assert.deepEqual([none.account.id, none.spare, none.out.why], ['team', false, 'limit'], 'a signed-out account or one out of usage was taken');
  // a renewed window is not out
  assert.equal(accountOut(team, { usage: usageOut, store, at: cutAt + 6 * 60_000 }), null);
  // a project's own account (account or sessions_account), the profile's or the owner's choice: never another one
  assert.deepEqual([{ project: 'site' }, { project: 'own' }, { project: 'mine' }, { account: 'team' }, {}].map(p => ownAccount(config, p)), [false, true, true, true, false]);
  assert.equal(ownAccount(config, {}, 'team'), true);
  const own = accountFor(team, { ...o, own: true });
  assert.deepEqual([own.account.id, own.spare, own.out.why], ['team', false, 'limit']);

  // The answer cut off on Team goes on at once on Max, or on the account the conversation was switched to; with no
  // account free it waits; cut off again on Max, it waits for a renewal.
  const cut = { at: cutIso(0), until: cutIso(5), window: 'five_hour', account: 'team', items: [] };
  assert.equal(cutDue(cut, usageOut, cutAt, pick), true, 'the cut answer waited with Max free');
  assert.equal(cutDue(cut, usageOut, cutAt, none), false, 'the cut answer went on with no account free');
  assert.equal(cutDue(cut, usageOut, cutAt, { account: max, out: null, spare: false, from: null }), true, "the conversation's account was switched and it still waited");
  assert.equal(cutDue({ ...cut, account: 'max', again: true }, usageOut, cutAt, pick), false, 'cut off again on Max, it went on there again');
  assert.equal(limitWait({ manager: { cut } }, usageOut, cutAt, pick), null);
  assert.ok(limitWait({ manager: { cut } }, usageOut, cutAt, none), 'the app showed no wait with no account free');
  // told the usage is back before its renewal, not that it renewed
  const early = { ...cut, until: new Date(Date.now() + 3600_000).toISOString() };
  const told = composeMessage('Owner', [{ id: 'a', text: 'Hi', at: cutIso(-2), cut: true }], null, early);
  assert.ok(told.includes('There is usage again before its renewal (on this Claude account or another one), so Chiefmate resumes the conversation on its own; Owner did not write again.') && !told.includes('Now that it renewed'), told);
});

test('"Do now": a run that cannot start now (a paused run keeps its working copy, its account at the limit or waiting for a sign-in, the free terminal open) holds no other project run, and says why', async () => {
  const { doNowBlock, doNowBlockText } = await import('../src/queue.mjs');
  const at = Date.parse('2026-11-29T23:00:00Z');
  const config = { owner: 'Ana', projects: { chiefmate: {}, site: {} } };
  const run = (id, project, extra = {}) => ({ id, project, title: `Run ${id}`, status: 'queued', ...extra });
  const paused = run('p', 'chiefmate', { status: 'paused', prepared: true, shelf: 'refs/chiefmate/shelf/p' });
  const target = run('t', 'chiefmate');
  const other = run('o', 'site');
  const o = { holds: new Map(), config, at, terminal: () => false };
  // the working copy kept by a paused run of its project
  const copy = doNowBlock(target, { ...o, runs: [paused, target, other] });
  assert.deepEqual(copy, { why: 'copy', run: 'p', title: 'Run p' });
  const d = { run: 't', project: 'chiefmate', scope: 'all', title: 'Run t', by: 'owner' };
  assert.equal(heldByDoNow(other, d), true);
  assert.equal(heldByDoNow(other, { ...d, blocked: copy }), false, 'a Do now that cannot start held another project run');
  assert.equal(heldByDoNow(run('x', 'chiefmate'), { ...d, blocked: copy }), true, 'its own project runs went ahead of it');
  assert.equal(holdOf(other, { ...d, blocked: copy }), null, 'the app still showed it held by the Do now');
  assert.match(doNowBlockText(copy, config), /"Run p" \[p\] of its project is paused and keeps the working copy; it starts once that run resumes and ends/);
  // its account's usage limit (a start time set by hand is no block)
  const until = new Date(at + 3600_000).toISOString();
  assert.deepEqual(doNowBlock(run('t', 'chiefmate', { status: 'waiting', notBefore: until, limitWait: { window: 'five_hour', account: 'main' } }), { ...o, runs: [] }), { why: 'limit', until });
  assert.equal(doNowBlock(run('t', 'chiefmate', { status: 'waiting', notBefore: until }), { ...o, runs: [] }), null);
  // its wait for the connection to the AI service (a queued run with its next try set)
  const network = doNowBlock(run('t', 'chiefmate', { notBefore: until, networkWait: { tries: 2, since: new Date(at - 600_000).toISOString(), until } }), { ...o, runs: [] });
  assert.deepEqual(network, { why: 'network', until });
  assert.match(doNowBlockText(network, config), /waits for the connection to the AI service, trying again at .+ \(cancel and resume runs its step at once\)/);
  assert.equal(doNowBlock(run('t', 'chiefmate', { networkWait: { tries: 2, until }, notBefore: new Date(at - 60_000).toISOString() }), { ...o, runs: [] }), null, 'its next try is due');
  // its account's sign-in, and the owner's free terminal
  assert.deepEqual(doNowBlock(target, { ...o, runs: [target], holds: new Map([['main', { account: 'main', state: 'signed_out' }]]) }), { why: 'sign_in', account: 'main' });
  assert.deepEqual(doNowBlock(target, { ...o, runs: [target], terminal: p => p === 'chiefmate' }), { why: 'session' });
  assert.match(doNowBlockText({ why: 'session' }, config), /Ana's free terminal is open on its project/);
  // free to start, or already going: nothing blocks it
  assert.equal(doNowBlock(target, { ...o, runs: [target, other] }), null);
  assert.equal(doNowBlock({ ...target, status: 'running' }, { ...o, runs: [paused, target] }), null);
});

test("the watchdog: a run waiting for a paused run's working copy or for an account at its usage limit is a wait, said as such, never a stuck queue", () => {
  const at = cutAt;
  const memory = { free: 8, total: 16 };
  const seen = { queue_stuck: new Date(at - 20 * 60_000).toISOString(), queue_waits: new Date(at - 20 * 60_000).toISOString() };
  const base = { running: [], parallel: { max: 3 }, update: { waiting: 0, installing: null, mode: 'pause' }, sessions: { open: [] }, computer: { chiefmate: { ram: 1 } } };
  const queued = (id, project, marks = {}) => ({ id, title: id, project, status: 'queued', hold: null, onHold: false, ...marks });
  assert.equal(queueHold(queued('q1', 'a', { waitsForCopy: 'r7' }), base), 'copy');
  assert.equal(accountHold({ id: 'team', usage: usageOut }, { at }), 'five_hour');
  assert.equal(accountHold({ id: 'team', usage: usageLeft }, { at }), null);
  const accounts = [{ id: 'team', name: 'Team', projects: ['b'], usage: usageOut }, { id: 'max', name: 'Max', projects: ['a', 'c'], usage: usageLeft }];
  const state = { ...base, accounts, queue: [queued('q1', 'a', { waitsForCopy: 'r7' }), queued('q2', 'b')] };
  const problems = findProblems({ health: true, state, memory, seen, at });
  assert.ok(!problems.some(p => p.id === 'queue_stuck'), JSON.stringify(problems));
  const wait = problems.find(p => p.id === 'queue_waits');
  assert.ok(wait?.level === 'warn' && wait.text.includes('"q1" [q1] (a) waits for the working copy of a, kept by its paused run r7') && wait.text.includes(`"q2" [q2] (b) waits for the account Team, at its usage limit until ${cutIso(5)}`), JSON.stringify(wait));
  // not lasting yet: nothing said; a run held by nothing next to them is still stuck
  assert.equal(findProblems({ health: true, state, memory, seen: {}, at }).find(p => p.id === 'queue_waits')?.level, 'pending');
  const stuck = findProblems({ health: true, state: { ...state, queue: [...state.queue, queued('q3', 'c')] }, memory, seen, at }).find(p => p.id === 'queue_stuck');
  assert.ok(stuck?.text.includes('[q3]') && !/\[q[12]\]/.test(stuck.text), JSON.stringify(stuck));
});

test('"Work now": the crew run pauses only once the session answered; a turn ended by the usage limit lets it go on, the owner told why', async () => {
  const { pauseCrew } = await import('../src/worknow.mjs');
  const make = () => {
    const rec = { id: 's1', status: 'open', work: { held: [], pauseAfter: ['r1'], titles: { r1: 'Fix' } } };
    const notes = [];
    return { rec, notes, sessions: { readSession: () => structuredClone(rec), updateWork: (id, fields) => Object.assign(rec.work, fields), noteSession: (id, text) => notes.push(text) } };
  };
  const paused = [];
  const pause = (run, why, { holdWhile }) => (paused.push({ run, why, holdWhile }), true);
  // a turn that broke for another reason: kept for the next turn, nothing paused
  const a = make();
  assert.equal(await pauseCrew('s1', { ok: false, error: 'crashed' }, { sessions: a.sessions, pause }), 'kept');
  assert.deepEqual([paused.length, a.rec.work.pauseAfter], [0, ['r1']]);
  // the session answered: the run pauses, held while the session is open
  assert.equal(await pauseCrew('s1', { ok: true }, { sessions: a.sessions, pause }), 'paused');
  assert.deepEqual([paused.map(p => [p.run, p.why]), a.rec.work.held, a.rec.work.pauseAfter], [[['r1', 'owner']], ['r1'], []]);
  assert.equal(paused[0].holdWhile(), true);
  a.rec.status = 'ended';
  assert.equal(paused[0].holdWhile(), false);
  assert.equal(await pauseCrew('s1', { ok: true }, { sessions: a.sessions, pause }), null, 'it paused twice');
  // the first turn ended on the usage limit: nothing paused, the owner reads why
  const b = make();
  const limit = 'You have hit your session limit, resets 3pm';
  assert.equal(await pauseCrew('s1', { ok: false, error: limit, limit: { text: limit } }, { sessions: b.sessions, pause }), 'let_go');
  assert.deepEqual([paused.length, b.rec.work.pauseAfter, b.rec.work.held], [1, [], []]);
  assert.ok(b.notes[0].includes(limit) && b.notes[0].includes('"Fix"') && b.notes[0].includes('was not paused'), b.notes[0]);
});

test('a delivery that no longer merges: git merge-tree tells it, with its files, and touches no files', async () => {
  const dir = mkdtempSync(path.join(temp, 'merge-check-'));
  const git = (...args) => gitIn(dir, ...args);
  const commit = (file, text) => {
    write(path.join(dir, file), text);
    git('add', '--', file);
    git('commit', '-qm', `${file}: ${text.trim()}`);
  };
  git('init', '-q', '-b', 'main');
  commit('a.txt', 'one\n');
  git('branch', 'pr');
  git('branch', 'clean');
  commit('a.txt', 'main\n');
  git('checkout', '-q', 'pr');
  commit('a.txt', 'branch\n');
  git('checkout', '-q', 'clean');
  commit('b.txt', 'new\n');
  git('checkout', '-q', 'main');
  const before = git('status', '--porcelain');
  assert.deepEqual(await mergesCleanly(dir, 'main', 'pr'), { clean: false, files: ['a.txt'] });
  assert.deepEqual(await mergesCleanly(dir, 'main', 'clean'), { clean: true, files: [] });
  assert.equal(await mergesCleanly(dir, 'main', 'no-such-branch'), null);
  assert.equal(git('status', '--porcelain'), before);
  assert.equal(git('branch', '--show-current'), 'main');
});

test("a conflict's fix is told the files in conflict as its step starts, by name only, against the base branch of then", async () => {
  const root = mkdtempSync(path.join(temp, 'conflicts-now-'));
  const origin = path.join(root, 'origin');
  mkdirSync(origin);
  const g = (...args) => gitIn(origin, '-c', 'core.autocrlf=false', ...args);
  const commit = (file, text) => {
    write(path.join(origin, file), text);
    g('add', '--', file);
    g('commit', '-qm', file);
  };
  g('init', '-q', '-b', 'main');
  for (const file of ['a.txt', 'ação nova.md', 'merged.txt']) commit(file, 'one\n2\n3\n4\n5\n');
  g('checkout', '-qb', 'pr');
  for (const file of ['a.txt', 'ação nova.md', 'merged.txt']) commit(file, 'branch\n2\n3\n4\n5\n');
  g('checkout', '-q', 'main');
  commit('a.txt', 'main\n2\n3\n4\n5\n');
  commit('merged.txt', 'one\n2\n3\n4\nmain\n');
  const copy = path.join(root, 'copy');
  gitIn(root, 'clone', '-q', origin, copy);
  // main moves after the fix was queued: the list has the file it brought, and not the one Git merges by itself.
  commit('ação nova.md', 'main\n2\n3\n4\n5\n');
  const fix = { id: 'f1', project: 'p', fixOf: 'r1' };
  const old = { id: 'r1', project: 'p', branch: 'pr', base: 'main', pullRequest: 'https://github.com/o/r/pull/41' };
  const config = { projects: { p: {} } };
  const conflicts = await fixConflicts(fix, copy, { base: 'main', config, old });
  assert.deepEqual(conflicts, { base: 'main', branch: 'pr', found: { clean: false, files: ['a.txt', 'ação nova.md'] } });
  const note = conflictNote(conflicts, '2026-12-02T12:00:00.000Z');
  assert.ok(note.includes('\n- a.txt\n- ação nova.md\n') && note.includes('may be old') && !/merged\.txt|Auto-merging|CONFLICT/.test(note), note);
  assert.equal(gitIn(copy, 'status', '--porcelain'), '');
  // A local delivery: its branch comes from the owner's clone.
  g('checkout', '-qb', 'local', 'main~3');
  g('checkout', '-q', 'main');
  assert.equal((await fixConflicts(fix, copy, { base: 'main', config, old: { ...old, branch: 'pr', pullRequest: null, delivered: origin } })).found.files.length, 2);
  // Nothing to say once the fix's own branch has it; no answer, and no conflict any more, are said as such.
  assert.equal(conflictNote(await fixConflicts(fix, copy, { base: 'main', config, old: { ...old, branch: 'local' } })), '');
  assert.match(conflictNote(await fixConflicts(fix, copy, { base: 'main', config, old: { ...old, branch: 'gone' } })), /could not work out the files in conflict/);
  g('checkout', '-qb', 'apart', 'main');
  commit('other.txt', 'new\n');
  assert.match(conflictNote(await fixConflicts(fix, copy, { base: 'main', config, old: { ...old, branch: 'apart' } })), /no file in conflict now/);
  assert.equal(await fixConflicts({ id: 'x', project: 'p' }, copy, { base: 'main', config }), null);
  assert.equal(conflictNote(null), '');
  assert.equal(await conflictsNow(copy, { base: 'gone', branch: 'pr' }), null);
});

test("a conflict's fix: found by its mark or by the manager's instruction naming the run, never a canceled one, and where it stands", () => {
  const old = { id: 'r1', project: 'p', branch: 'chiefmate/r1', pullRequest: 'https://github.com/o/r/pull/41', ended: '2026-11-27T10:00:00.000Z' };
  const run = (id, fields) => ({ id, project: 'p', status: 'queued', created: '2026-11-27T11:00:00.000Z', instruction: 'Something else', ...fields });
  assert.equal(fixFor(old, [old, run('a'), run('b', { project: 'q', instruction: 'Fix PR #41' })]), null);
  assert.equal(fixFor(old, [run('c', { instruction: 'Solve the conflict of PR #41 with main' })])?.id, 'c');
  assert.equal(fixFor(old, [run('d', { instruction: 'chiefmate/r1 into main', created: '2026-11-27T09:00:00.000Z' })]), null); // queued before the run ended
  assert.equal(fixFor(old, [run('e', { fixOf: 'r1', status: 'canceled' })]), null);
  assert.equal(fixFor(old, [run('f', { fixOf: 'r1' }), run('g', { fixOf: 'r1', created: '2026-11-27T12:00:00.000Z' })])?.id, 'g');
  assert.equal(fixFor(old, [run('h', { fixOf: 'r9', instruction: 'PR #41' })]), null); // the fix of another run
  assert.deepEqual(
    [null, { status: 'queued' }, { status: 'waiting' }, { status: 'running' }, { status: 'paused' }, { status: 'done' }, { status: 'done', merged: {} }, { status: 'done', discarded: {} }, { status: 'failed' }].map(fixState),
    ['manager', 'queued', 'queued', 'running', 'running', 'ready', 'merged', 'stopped', 'stopped'],
  );
});

test("the owner's Approve that failed goes only with Chiefmate's own fix, never with a run that just names the old one", () => {
  const old = { id: 'r1', project: 'p', branch: 'chiefmate/r1', pullRequest: 'https://github.com/o/r/pull/41', ended: '2026-11-27T10:00:00.000Z' };
  const named = { id: 'm1', project: 'p', status: 'queued', created: '2026-11-27T11:00:00.000Z', instruction: 'A follow-up of PR #41: another feature' };
  const found = queueFix(old, { approved: { at: '2026-11-27T10:30:00.000Z' }, config: { projects: { p: {} } }, runs: [named] });
  assert.deepEqual([found.fix?.id, found.queued, found.fix?.ownerApproved], ['m1', false, undefined]);
});

// ---------- The owner's free terminal (src/terminal.mjs) ----------

const terminalConfig = {
  owner: 'Sam', language: 'en', port: 4747, projects: {
    site: { name: 'Site', repository: 'https://github.com/o/site', about: 'A site.', no_trace: true },
    chiefmate: { name: 'Chiefmate', repository: 'https://github.com/o/chiefmate' },
  },
};

test("the free terminal's first message: who it is, where, the rules that always hold and what happens when it closes", () => {
  const site = terminalContext(terminalConfig, 'site', { dir: 'C:\\code\\site', chiefmate: false, crew: [{ run: 'r1', title: 'Fix the menu', paused: true }] });
  for (const piece of [
    '## You: Claude Code, working freely with Sam', 'No guard of Chiefmate checks your commands here', "Sam's own clone of Site: C:\\code\\site",
    '"Fix the menu" (paused at a safe point while this window is open', 'no run of the crew starts in Site', 'carries no trace of Chiefmate',
    'never goes into a public repository', "## The project's notes\nA site.", '## When the window closes',
  ]) assert.ok(site.includes(piece), piece);
  assert.ok(!site.includes('running installation'));
  // Chiefmate itself: its installation folder, how to see how it is, and no change left there uncommitted.
  const own = terminalContext(terminalConfig, 'chiefmate', { dir: ROOT, chiefmate: true, crew: [] }, { cli: 'node C:/chiefmate/src/cli.mjs' });
  for (const piece of [
    "Chiefmate's installation folder, the copy of Chiefmate that is running", '`node C:/chiefmate/src/cli.mjs status`', 'server.log',
    "blocks Chiefmate's automatic update", 'end with a commit and a pull request', 'commit on the main branch here only if Sam tells you to',
    'offer Sam to restart Chiefmate', 'remind Sam to bring the installation back to main',
  ]) assert.ok(own.includes(piece), piece);
  assert.ok(!own.includes('carries no trace'));
  // No project for Chiefmate in the settings: the installation still, with no project's sections nor crew to wait.
  const bare = terminalContext({ owner: 'Sam', projects: {} }, null, { dir: ROOT, chiefmate: true });
  assert.ok(bare.includes('running installation') && !bare.includes('no run of the crew starts') && !bare.includes("project's notes"));
});

test('the free terminal: Claude Code in its default permission mode, only the protected places out of reach, no guard hook', () => {
  const config = { owner: 'Sam', projects: {} };
  const args = sessionArgs({ tool: 'claude', cwd: temp, terminal: {}, toolSession: 'f00d' }, config, 'Hello', {});
  const mode = args.indexOf('--permission-mode');
  assert.deepEqual(args.slice(mode, mode + 2), ['--permission-mode', 'default']);
  // The rules' list ends at the next option: the first message is never read as one more rule.
  const from = args.indexOf('--disallowedTools') + 1;
  const rules = args.slice(from, args.findIndex((a, i) => i >= from && a.startsWith('--')));
  assert.deepEqual(rules, [...LIVE_REFUSED, ...denyRules(path.join(DATA, 'browser-profile')), ...denyRules(ownerKeyFile(), false), ...denyRules(secretsFolder())]);
  assert.deepEqual(args.slice(-3), ['--session-id', 'f00d', 'Hello']);
  assert.equal(JSON.parse(args[args.indexOf('--settings') + 1]).hooks, undefined);
  assert.ok(!args.some(a => /skip-permissions|bypassPermissions|dontAsk/.test(a)));
  // Any other session in a window keeps its own: no permission mode given, only Claude Code's agent tools refused.
  const other = sessionArgs({ tool: 'claude', cwd: temp }, config, 'Hello', {});
  const refused = other.indexOf('--disallowedTools');
  assert.ok(!other.includes('--permission-mode') && refused > 0);
  assert.deepEqual(other.slice(refused + 1, refused + 1 + LIVE_REFUSED.length + 1), [...LIVE_REFUSED, '--mcp-config']);
});

test("ending a session in a window stops its own processes, never Windows Terminal's, which may carry its words and serve other windows", () => {
  const words = 'node C:/chiefmate/src/cli.mjs session-run s-1';
  assert.equal(windowSessionOf({ name: 'node.exe', cmd: words }), 's-1');
  assert.equal(windowSessionOf({ name: 'powershell.exe', cmd: `powershell.exe -NoLogo -Command "& 'C:\\node.exe' 'C:\\chiefmate\\src\\cli.mjs' session-run s-1"` }), 's-1');
  for (const name of ['WindowsTerminal.exe', 'wt.exe', 'OpenConsole.exe']) assert.equal(windowSessionOf({ name, cmd: `${name} -w new new-tab -d C:\\x ${words}` }), null, name);
  assert.equal(windowSessionOf({ name: 'node.exe', cmd: 'node C:/chiefmate/src/cli.mjs server' }), null);
});

test("this computer's reading: a session in a window is its runner and what that started, never Windows Terminal's process, which is no project's to stop either", () => {
  const folder = path.join(temp, 'site-clone');
  const runner = 'node C:/chiefmate/src/cli.mjs session-run s-1';
  const list = [
    { pid: 900001, parent: 1, name: 'WindowsTerminal.exe', exe: '', cmd: `WindowsTerminal.exe -w new new-tab -d ${folder} ${runner}`, ram: 1000 },
    { pid: 900002, parent: 900001, name: 'node.exe', exe: '', cmd: runner, ram: 10 },
    { pid: 900003, parent: 900002, name: 'claude.exe', exe: '', cmd: 'claude', ram: 5 },
    { pid: 900004, parent: 900001, name: 'powershell.exe', exe: '', cmd: 'powershell.exe', ram: 100 },
    { pid: 900005, parent: 1, name: 'node.exe', exe: '', cmd: `node ${folder}/server.js`, ram: 7 },
  ];
  const config = { projects: { site: { local_clone: folder } } };
  const open = group(config, list);
  assert.deepEqual(open.sessions.map(s => [s.id, s.pid, s.ram, s.processes.map(p => p.pid)]), [['s-1', 900002, 15, [900002, 900003]]]);
  // The project's own server is all it may stop: neither Windows Terminal nor its other tab.
  assert.deepEqual(open.byProject.get('site').map(p => p.pid), [900005]);
  // Windows Terminal left behind, serving other windows: the session is no longer open.
  assert.deepEqual(group(config, list.filter(p => ![900002, 900003].includes(p.pid))).sessions, []);
});

test("this computer's reading: the browser a session keeps between its turns is the session's, guarded, never Chiefmate's nor another task's", t => {
  const sessions = path.join(DATA, 'sessions');
  mkdirSync(sessions, { recursive: true });
  const records = { s1: 'alpha', s2: null };
  const file = id => path.join(sessions, `${id}.json`);
  t.after(() => Object.keys(records).forEach(id => rmSync(file(id), { force: true })));
  for (const [id, project] of Object.entries(records)) writeFileSync(file(id), JSON.stringify({ id, name: `Session ${id}`, project, mode: 'app', tool: 'claude', status: 'open', started: '2026-01-01T10:00:00Z', turns: 1 }));
  // Chiefmate's own clone holds the installation: its source and the browsers' profiles.
  const clone = path.join(temp, 'chiefmate-clone');
  const [src, browsers] = [path.join(clone, 'src', 'browserhost.mjs'), path.join(clone, 'data', 'browsers')];
  const config = { projects: { chiefmate: { local_clone: clone }, alpha: { local_clone: path.join(temp, 'alpha-clone') } } };
  const kept = (pid, id, project, parent, quote = '') => {
    const profile = path.join(browsers, project, 'profile');
    return [
      { pid, parent, name: 'node.exe', exe: 'C:/n/node.exe', cmd: `"C:/n/node.exe" ${src} host ${quote}${path.join(browsers, project, 'host-session.json')}${quote} ${quote}${file(id)}${quote} ${profile} -- npx x`, ram: 1 },
      { pid: pid + 1, parent: pid, name: 'node.exe', exe: 'C:/n/node.exe', cmd: `node playwright --config ${path.join(browsers, project, 'config.json')}`, ram: 10 },
      { pid: pid + 2, parent: pid + 1, name: 'chrome.exe', exe: 'C:/chrome.exe', cmd: `chrome.exe --user-data-dir=${profile}`, ram: 100 },
    ];
  };
  const seen = (list, id) => group(config, list).byProject.get(id)?.map(p => [p.pid, p.guarded, p.session, p.crew, p.dev]) ?? [];
  const ofS1 = [[900102, true, 's1', false, false], [900101, true, 's1', false, false], [900100, true, 's1', false, false]];
  const between = kept(900100, 's1', 'alpha', 900099);
  assert.deepEqual(seen(between, 'chiefmate'), [], "the browser counts as Chiefmate's: Stop would close it");
  assert.deepEqual(seen(between, 'alpha'), ofS1);
  assert.deepEqual(seen(kept(900100, 's1', 'alpha', 900099, '"'), 'alpha'), ofS1);
  // The session's row: its memory, and no process of a turn. Idle, it is neither at work nor over.
  const row = group(config, between).sessions;
  assert.deepEqual(row.map(s => [s.id, s.project, s.pid, s.ram, s.processes.length]), [['s1', 'alpha', null, 111, 3]]);
  const idle = sessionsState(config, { supported: true, measured: new Date().toISOString(), sessions: row }).open.find(s => s.id === 's1');
  assert.deepEqual([idle.status, idle.phase, idle.alive, idle.pid, idle.ram], ['open', 'waiting', false, null, 111]);
  // A program of the project's own is still all it may stop.
  const own = { pid: 900200, parent: 1, name: 'node.exe', exe: '', cmd: `node ${path.join(temp, 'alpha-clone')}/server.js`, ram: 7 };
  assert.deepEqual(seen([...between, own], 'alpha').filter(p => !p[1]), [[900200, false, null, false, false]]);
  // The id of its gone parent, reused by a development environment or by another session's window: still its own.
  const reused = cmd => [{ pid: 900099, parent: 1, name: 'node.exe', exe: '', cmd: `node C:/x/cli.mjs ${cmd}`, ram: 5 }, ...between];
  assert.deepEqual(seen(reused('dev-run alpha'), 'alpha').filter(p => p[0] !== 900099), ofS1);
  assert.deepEqual(group(config, reused('dev-run alpha')).dev, [{ project: 'alpha', pids: [900099], ram: 5 }]);
  assert.deepEqual(seen(reused('session-run s-9'), 'alpha'), ofS1);
  // A session of no project: a row of its own, under no project.
  const free = group(config, kept(900300, 's2', 'folder', 900099));
  assert.deepEqual([[...free.byProject.keys()], free.sessions.map(s => [s.id, s.project, s.ram, s.processes.every(p => p.guarded)])], [[], [['s2', null, 111, true]]]);
  // The launch too; not a shell that mentions the host, nor a host of no session of this Chiefmate.
  assert.equal(browserSessionOf({ name: 'node.exe', cmd: `node ${src} launch r.json "C:\\a b\\s1.json" p -- npx` }), 's1');
  assert.equal(browserSessionOf({ name: 'bash.exe', cmd: between[0].cmd }), null);
  assert.equal(browserSessionOf({ name: 'node.exe', cmd: `node ${src} bridge r.json ${file('s1')} p -- npx` }), null);
  assert.deepEqual(group(config, kept(900400, 'unknown', 'alpha', 900099)).sessions, []);
});

test('the free terminal opens only its own way: its profile is no session to open with "session", and it knows its project', () => {
  assert.deepEqual([findTerminalProfile(terminalConfig, 'project-site-terminal')?.terminal, findTerminalProfile(terminalConfig, 'project-site-terminal')?.project], [true, 'site']);
  assert.equal(findTerminalProfile(terminalConfig, 'chiefmate-terminal')?.project, null);
  assert.equal(findTerminalProfile(terminalConfig, 'project-nope-terminal'), null);
  assert.equal(findTerminalProfile(terminalConfig, 'project-site-claude'), null);
  assert.throws(() => planSession(terminalConfig, 'project-site-terminal'), /opens only from its button|só abre pelo botão/);
});

test("the free terminal's conversation, from the file Claude Code saved: what was said and done, the files written and the commits", () => {
  const dir = path.join(temp, 'terminal-clone');
  const file = path.join(temp, 'terminal-conversation.jsonl');
  const at = n => `2026-11-29T10:0${n}:00.000Z`;
  const tool = (id, name, input) => ({ type: 'assistant', timestamp: at(3), message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (id, content) => ({ type: 'user', timestamp: at(4), message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
  writeFileSync(file, [
    { type: 'summary', summary: 'An earlier title' },
    { type: 'user', timestamp: at(0), message: { role: 'user', content: '# Free terminal\nTHE-OPENING-CONTEXT' } },
    { type: 'assistant', timestamp: at(1), message: { role: 'assistant', content: [{ type: 'text', text: 'The project is fine.' }] } },
    { type: 'user', timestamp: at(2), message: { role: 'user', content: [{ type: 'text', text: 'Fix the menu and commit.' }] } },
    tool('t1', 'Edit', { file_path: path.join(dir, 'src', 'menu.js'), old_string: 'a', new_string: 'b' }),
    tool('t2', 'Bash', { command: 'git commit -am "Fix the menu"' }),
    result('t2', '[main 1a2b3c4] Fix the menu\n 1 file changed, 1 insertion(+)'),
    tool('t3', 'Bash', { command: 'git -C sub commit -m "Second"' }),
    result('t3', [{ type: 'text', text: '[fix/footer 5e6f7a8b] Second' }]),
    result('t1', '[main 9999999] not a commit: the result of an edit'),
    { type: 'user', isMeta: true, message: { content: 'Caveat: the messages below were generated by the user while running local commands.' } },
    { type: 'user', message: { content: '<command-name>/exit</command-name>' } },
    { type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'A subagent at work.' }] } },
    { type: 'assistant', timestamp: at(5), message: { content: [{ type: 'text', text: 'Committed both.' }] } },
  ].map(e => JSON.stringify(e)).join('\n') + '\nnot json\n');
  const talk = readConversation(file, dir);
  assert.deepEqual(talk.items.map(e => [e.kind, !!e.first]), [['owner', true], ['say', false], ['owner', false], ['action', false], ['action', false], ['action', false], ['say', false]]);
  assert.equal(talk.items[0].at, at(0));
  assert.deepEqual(talk.files, ['src/menu.js']);
  assert.deepEqual(talk.commits, [{ branch: 'main', sha: '1a2b3c4', subject: 'Fix the menu' }, { branch: 'fix/footer', sha: '5e6f7a8b', subject: 'Second' }]);
  assert.deepEqual(readConversation(path.join(temp, 'no-such-conversation.jsonl')), { items: [], files: [], commits: [] });
});

test("the free terminal's summary: what was done, decided and left open, from the quick model, else the agent's last words", async () => {
  assert.deepEqual(parseTerminalSummary('**Done:** Fixed the menu (1a2b3c4).\nDecided: keep the old colors.\nOpen: none'), { done: 'Fixed the menu (1a2b3c4).', decided: 'keep the old colors.', open: '' });
  assert.deepEqual(parseTerminalSummary('Here it is:\nFeito: corrigiu o menu.\nDecidido: nada\nEm aberto: revisar o rodapé\ncom calma.'), { done: 'corrigiu o menu.', decided: '', open: 'revisar o rodapé com calma.' });
  assert.deepEqual(parseTerminalSummary('Just words.'), { done: 'Just words.', decided: '', open: '' });
  assert.equal(parseTerminalSummary('  '), null);
  const talk = {
    items: [{ kind: 'owner', first: true, text: 'THE-OPENING-CONTEXT' }, { kind: 'owner', text: 'Fix the menu.' }, { kind: 'say', text: 'Fixed and committed.' }],
    files: ['src/menu.js'], commits: [{ branch: 'main', sha: '1a2b3c4', subject: 'Fix the menu' }],
  };
  let asked = '';
  const summary = await terminalSummary(terminalConfig, { project: 'site' }, talk, async prompt => ((asked = prompt), 'Done: fixed the menu.\nDecided: none\nOpen: the footer.'));
  assert.deepEqual(summary, { done: 'fixed the menu.', decided: '', open: 'the footer.' });
  for (const piece of ['1a2b3c4 "Fix the menu" (main)', 'Files the agent changed: src/menu.js', 'Owner: Fix the menu.', 'Agent: Fixed and committed.', 'Decided: <what Sam decided']) assert.ok(asked.includes(piece), piece);
  assert.ok(!asked.includes('THE-OPENING-CONTEXT')); // Chiefmate's opening is no work of the session
  assert.deepEqual(await terminalSummary(terminalConfig, { project: 'site' }, talk, async () => null), { done: 'Fixed and committed.', decided: '', open: '' });
  assert.equal(await terminalSummary(terminalConfig, { project: 'site' }, { items: [talk.items[0]], files: [], commits: [] }, async () => 'Done: x'), null);
});

test("the crew waits for the free terminal of its project until it closes or the owner lets it go on; the manager hears of each", () => {
  const open = { id: 's1', project: 'site', terminal: { held: ['r1'] } };
  assert.equal(terminalHold('site', [open]), true);
  assert.equal(terminalHold('other', [open]), false);
  assert.equal(terminalHold('site', [{ ...open, terminal: { released: '2026-11-29T10:30:00.000Z' } }]), false);
  assert.equal(terminalHold(null, [{ ...open, project: null }]), false);
  const session = { id: 's1', project: 'site', cwd: 'C:\\code\\site', started: '2026-11-29T10:00:00.000Z', ended: '2026-11-29T11:00:00.000Z' };
  const opened = openedNews(terminalConfig, session, [{ run: 'r1', title: 'Fix the menu' }]);
  for (const piece of ['Sam opened a free terminal on Site', 'no guard of Chiefmate', '"Fix the menu" [r1] pauses at a safe point', 'no run of the crew starts in Site', 'Nothing waits for your answer', 'you get its summary']) assert.ok(opened.includes(piece), piece);
  const talk = { items: [], files: ['src/menu.js'], commits: [{ branch: 'main', sha: '1a2b3c4', subject: 'Fix the menu' }] };
  const closed = closedNews(terminalConfig, session, { done: 'Fixed the menu.', decided: 'Keep the colors.', open: 'The footer.' }, talk, ['r1']);
  for (const piece of ["Sam's free terminal on Site", 'Done: Fixed the menu.', 'Decided: Keep the colors.', 'Left open: The footer.', '1a2b3c4 "Fix the menu" (main)', 'Files changed: src/menu.js', "The crew's run r1 went back to the queue", 'node src/cli.mjs session log s1']) assert.ok(closed.includes(piece), piece);
  assert.ok(closedNews(terminalConfig, session, null, null).includes('saved no conversation'));
  assert.ok(terminalLine(terminalConfig, { ...session, held: ['r1'] }).includes("the crew's runs of this project wait while it is open (paused: r1)"));
  assert.ok(terminalLine(terminalConfig, { ...session, released: true }).includes('Sam let the crew go on'));
  // Its commands of Chiefmate come as its own: the owner's free terminal, never the owner.
  assert.equal(senderLabel({ kind: 'session', id: 's1', name: 'Free terminal: Site', terminal: true, tool: 'Claude Code' }), 'the owner\'s free terminal "Free terminal: Site" [s1], Claude Code');
});

test('"Work now": gone quiet, the crew goes on until the owner writes again; quiet for a day, it starts again clean', () => {
  const at = Date.parse('2026-11-29T12:00:00.000Z');
  const ago = hours => new Date(at - hours * 3_600_000).toISOString();
  const open = { id: 'w1', project: 'site', mode: 'app', status: 'open', memberName: 'Ana', started: ago(30), lastTurn: { at: ago(FRESH_HOURS + 1), ok: true }, work: { copy: false, held: [] } };
  // A day since its last activity (its last turn, or when it opened or was resumed), with nothing going on.
  assert.equal(staleWork(open, at), true);
  assert.equal(staleWork({ ...open, lastTurn: { at: ago(2), ok: true } }, at), false);
  assert.equal(staleWork({ ...open, resumed: ago(1) }, at), false);
  // The "quiet" mark counts, whatever a system notice's turn did since.
  assert.equal(staleWork({ ...open, lastTurn: { at: ago(2), ok: true }, work: { copy: false, quiet: ago(FRESH_HOURS + 1) } }, at), true);
  assert.equal(staleWork({ ...open, work: { copy: false, quiet: ago(1) } }, at), false);
  for (const busy of [{ working: ago(25) }, { paused: ago(25) }, { midTurn: ago(25) }, { queue: [{ id: 'm1' }] }, { status: 'login' }, { mode: 'window' }, { work: null }]) assert.equal(staleWork({ ...open, ...busy }, at), false);
  assert.equal(staleWork(null, at), false);
  // The crew pauses again when the owner comes back, as when it opened: not in a separate copy, with "work_now_mode"
  // "copy", nor once the owner let the crew go on.
  assert.equal(holdsCrew({ copy: false }, {}), true);
  assert.equal(holdsCrew({ copy: false }, { work_now_mode: 'ask' }), true);
  for (const [work, config] of [[{ copy: true }, {}], [{ copy: false, released: ago(1) }, {}], [{ copy: false }, { work_now_mode: 'copy' }], [null, {}]]) assert.equal(holdsCrew(work, config), false);
  // The manager reads the quiet sessions apart: their project's crew and queue go on.
  const config = { owner: 'Sam', projects: { site: { name: 'Site' }, shop: { name: 'Shop' } } };
  const quiet = { ...open, id: 'w2', project: 'shop', memberName: 'Fixer', work: { copy: false, held: [], quiet: ago(1) } };
  const [working, resting, more] = workLine([{ ...open, work: { copy: false, held: ['r1'] } }, quiet], config).split('\n');
  assert.ok(working.startsWith('Sam working now') && working.includes('Site with Ana') && working.includes("the crew's run r1 paused") && !working.includes('Shop'), working);
  assert.ok(resting.includes('open but quiet') && resting.includes('Shop with Fixer') && resting.includes('quiet since') && resting.includes('go on as usual until Sam writes again'), resting);
  assert.equal(more, undefined);
  assert.ok(!workLine([quiet], config).includes('working now'));
  assert.equal(workLine([{ ...quiet, status: 'ended' }], config), '');
});

test("a folder goes to the Recycle Bin only when it is no personal folder, nor Chiefmate's, a system's, a protected one or a project's", () => {
  const base = realpathSync.native(mkdtempSync(path.join(temp, 'cleanup-')));
  const home = path.join(base, 'home');
  const docs = path.join(home, 'Documents');
  const root = path.join(docs, 'GitHub', 'chiefmate');
  const clone = path.join(docs, 'site');
  const old = path.join(docs, 'old-project');
  for (const dir of [path.join(root, 'workspaces', 'site'), path.join(clone, 'src'), path.join(old, 'src'), path.join(base, 'Windows'), path.join(home, 'AppData', 'Local', 'x')]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(path.join(old, 'notes.txt'), 'x');
  const config = { projects: { site: { local_clone: clone, repository: 'sample-owner/site' } } };
  const problem = dir => folderProblem(dir, { home, root, config, data: path.join(root, 'data'), env: { SystemRoot: path.join(base, 'Windows') } });
  assert.equal(problem(old), null);
  assert.equal(problem(path.join(old, 'src')), null);
  for (const [dir, words] of [
    ['old-project', 'full path'], [path.join(docs, 'missing'), 'does not exist'], [path.join(old, 'notes.txt'), 'not a folder'], [path.parse(base).root, 'whole drive'],
    [home, 'home folder'], [base, 'home folder'], [docs, 'right in the home folder'],
    [root, "Chiefmate's own"], [path.join(root, 'workspaces', 'site'), "Chiefmate's own"], [path.join(docs, 'GitHub'), "Chiefmate's own"],
    [path.join(base, 'Windows'), 'system'], [path.join(home, 'AppData', 'Local', 'x'), 'system'],
    [clone, 'project site'], [path.join(clone, 'src'), 'project site'],
  ]) assert.match(problem(dir) ?? '', new RegExp(words), dir);
  // OneDrive's folder counts as a home folder (Documents or Desktop may live right in it); deeper folders may go.
  const cloud = path.join(base, 'cloud');
  mkdirSync(path.join(cloud, 'Documents', 'old'), { recursive: true });
  const inCloud = dir => folderProblem(dir, { home, root, config, data: path.join(root, 'data'), env: { OneDrive: cloud } });
  assert.match(inCloud(cloud) ?? '', /OneDrive's/);
  assert.match(inCloud(path.join(cloud, 'Documents')) ?? '', /right in the home folder or in OneDrive/);
  assert.equal(inCloud(path.join(cloud, 'Documents', 'old')), null);
  // A link or a junction is never followed: the folder itself must be named.
  if (windows) {
    symlinkSync(old, path.join(docs, 'link'), 'junction');
    assert.match(problem(path.join(docs, 'link')) ?? '', /link/);
  }
});

test("a folder's size counts its files, not what a link points to; sizes read in KB, MB and GB", () => {
  const dir = mkdtempSync(path.join(temp, 'size-'));
  mkdirSync(path.join(dir, 'a', 'b'), { recursive: true });
  writeFileSync(path.join(dir, 'a', 'one.txt'), 'x'.repeat(1000));
  writeFileSync(path.join(dir, 'a', 'b', 'two.txt'), 'y'.repeat(500));
  const outside = mkdtempSync(path.join(temp, 'outside-'));
  writeFileSync(path.join(outside, 'big.txt'), 'z'.repeat(100_000));
  if (windows) symlinkSync(outside, path.join(dir, 'link'), 'junction');
  assert.deepEqual(folderSize(dir), { size: 1500, files: windows ? 3 : 2, folders: 2, partial: false });
  assert.equal(folderSize(path.join(dir, 'missing')).partial, true);
  assert.match(formatSize(0), /^0 KB$/);
  assert.match(formatSize(1500), /^2 KB$/);
  assert.match(formatSize(1.5 * 1024 ** 2), /^1[.,]5 MB$/);
  assert.match(formatSize(2.25 * 1024 ** 3), /^2[.,]3 GB$/);
});

test('a cleanup card shows what changes: its level, what is lost, what comes back and the command', () => {
  const notice = { id: 'cleanup:c1', level: 'urgent' };
  const repo = {
    id: 'c1', action: 'delete', repo: 'sample-owner/old', visibility: 'private', stars: 3, forks: 2, watchers: 1, issues: 4, size: 2048, pushed: '2026-01-02T03:04:05Z',
    description: 'An old sample', url: 'https://github.com/sample-owner/old', pages: false, projects: ['Old site'], at: '2026-11-29T10:00:00.000Z',
  };
  const deleting = cleanupCard(notice, repo);
  assert.deepEqual([deleting.kind, deleting.action, deleting.approval, deleting.cleanup, deleting.approve], ['cleanup', 'delete', 3, 'c1', true]);
  assert.ok(deleting.title.includes('sample-owner/old') && deleting.change.includes('90') && deleting.after.includes('90'), deleting.change);
  // Its private forks go with it, and the project of the settings that still uses it is named.
  assert.ok(deleting.risk.includes('2') && deleting.risk.includes('Old site'), deleting.risk);
  assert.ok(deleting.what.includes('An old sample') && deleting.detail.includes('`node src/cli.mjs repo-delete sample-owner/old`'), deleting.detail);
  assert.equal(cleanupCard(notice, { ...repo, action: 'archive' }).approval, 2);
  const hiding = cleanupCard(notice, { ...repo, action: 'private', visibility: 'public', pages: true, projects: [] });
  assert.equal(hiding.approval, 2);
  assert.ok(hiding.risk.includes('3') && hiding.risk.includes('1') && !hiding.risk.includes('Old site'), hiding.risk);
  const folder = {
    id: 'c2', action: 'trash', dir: 'C:\\Users\\sample\\Documents\\old', size: 3 * 1024 ** 2, files: 10, folders: 2, partial: false,
    git: { isTop: true, changes: 2, changed: ['a.txt', 'b.txt'], remotes: [], unpushed: 5, stashes: 1 }, nested: [], bin: { max: null }, at: '2026-11-29T10:00:00.000Z',
  };
  const trashing = cleanupCard(notice, folder);
  assert.equal(trashing.approval, 3);
  assert.ok(trashing.title.includes(folder.dir) && trashing.what.includes('3 MB') && trashing.what.includes('5'), trashing.what);
  assert.ok(trashing.detail.includes('`a.txt`') && trashing.detail.includes("folder-trash 'C:/Users/sample/Documents/old'"), trashing.detail);
  // A folder's name with a quote of its own is still read as it is.
  assert.ok(cleanupCard(notice, { ...folder, dir: "C:\\Users\\sample\\Sam's old" }).detail.includes('folder-trash "C:/Users/sample/Sam\'s old"'));
  // A folder that holds repositories: each one's work that is only here.
  const parent = cleanupCard(notice, { ...folder, git: null, nested: [{ name: 'one', changes: 1, unpushed: 0, changed: ['x.txt'] }, { name: 'two', unreadable: 'dubious ownership' }] });
  assert.ok(parent.what.includes('one') && parent.what.includes('two') && parent.detail.includes('`x.txt`'), parent.what);
});

test("model and effort for one task: given with the run or by the lead's plan, never for the reviews, the leads or a sensitive project", () => {
  assert.equal(taskModel('sonnet'), 'sonnet');
  assert.equal(taskModel('claude-opus-5-5[1m]'), 'claude-opus-5-5[1m]');
  for (const none of ['', null, undefined, 'default']) assert.equal(taskModel(none), null);
  assert.throws(() => taskModel('so net; x'), /Unknown model/);
  assert.equal(taskEffort('MEDIUM'), 'medium');
  for (const none of ['', null, 'default']) assert.equal(taskEffort(none), null);
  assert.throws(() => taskEffort('huge'), /Unknown effort/);
  // The step's own choice comes before the run's; the final review, the manager, the lead and a sensitive project keep theirs.
  const run = { model: 'sonnet', effort: 'medium' };
  assert.deepEqual(taskLevels(run, { agent: 'generalist' }), { model: 'sonnet', effort: 'medium' });
  assert.deepEqual(taskLevels(run, { agent: 'generalist', effortAsked: 'high' }), { model: 'sonnet', effort: 'high' });
  assert.deepEqual(taskLevels({}, { agent: 'generalist' }), { model: null, effort: null });
  for (const [step, options] of [[{ agent: 'manager' }, { finalReview: true }], [{ agent: 'lead' }, {}], [{ agent: 'manager' }, {}], [{ agent: 'generalist' }, { project: { sensitive: true } }]]) {
    assert.deepEqual(taskLevels(run, step, options), { model: null, effort: null }, JSON.stringify(step));
  }
  assert.equal(levelsLabel('sonnet', null), 'sonnet · default');
  // The lead's plan: a task's model and effort become its step's; one Chiefmate doesn't know is left out, and said.
  const crew = { lead: { id: 'lead', name: 'Lead' }, generalist: { id: 'generalist', name: 'Dev', model: 'opus', effort: 'high' }, designer: { id: 'designer', name: 'Design' } };
  const ask = { kind: 'ask', steps: [leadPlanStep('Translate the app')], review: { agent: 'manager', status: 'pending' } };
  Object.assign(ask.steps[0], { status: 'done', report: `~~~chiefmate-plan\n${JSON.stringify({ tasks: [
    { agent: 'generalist', task: 'Translate', model: 'sonnet', effort: 'medium' }, { agent: 'designer', task: 'Check the screens', model: 'not a model!', effort: 'xhigh' },
  ], note: 'x' })}\n~~~` });
  const plan = applyPlan(ask, ask.steps[0], crew);
  assert.deepEqual(ask.steps.slice(1, 3).map(s => [s.agent, s.modelAsked ?? null, s.effortAsked ?? null]), [['generalist', 'sonnet', 'medium'], ['designer', null, 'xhigh']]);
  assert.ok(plan.dropped.some(d => d.startsWith('designer: model')), JSON.stringify(plan.dropped));
  // The scale is in the plan's instructions, with each member's own levels, but not in a sensitive project.
  const lines = project => leadLines({ run: ask, step: ask.steps[0], agents: crew, memory: '', base: 'main', project }).join('\n');
  assert.ok(lines({}).includes(SCALE_RULE[0]) && lines({}).includes('Dev; opus, effort high') && lines({}).includes('"model": "sonnet", "effort": "medium"'));
  assert.ok(!lines({ sensitive: true }).includes(SCALE_RULE[0]));
});

/** What a script that queues runs prints, in a child on records of its own. "load" imports a module of src/. */
function onOwnRecords(script) {
  const env = { ...process.env, CHIEFMATE_DATA: mkdtempSync(path.join(temp, 'queued-')), CHIEFMATE_SMOKE: '1' };
  const load = `const load = name => import(new URL(name + '.mjs', ${JSON.stringify(`${pathToFileURL(path.resolve('src')).href}/`)}).href);`;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `${load}\n${script}\nprocess.exit();`], { env, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
  return JSON.parse(out.trim().split('\n').at(-1));
}

const levelProjects = { p: { name: 'P', repository: 'https://github.com/o/r' } };

test("a mission's step may name its own model and effort: its run keeps them, never its final review nor a sensitive project", () => {
  assert.deepEqual(askedLevels({ model: 'sonnet', effort: 'Medium' }), { modelAsked: 'sonnet', effortAsked: 'medium' });
  for (const none of [{}, { model: '', effort: 'default' }]) assert.deepEqual(askedLevels(none), {});
  const steps = [{ agent: 'generalist', part: 'A', model: 'sonnet', effort: 'medium' }, { agent: 'writer', part: 'B' }];
  const mission = list => ({ name: 'Tidy', project: 'p', description: 'A made-up routine.', steps: list, review: { agent: 'manager', part: 'R', model: 'haiku', effort: 'low' } });
  const config = { projects: levelProjects, missions: { tidy: mission(steps), wrong: mission([{ agent: 'generalist', part: 'A', effort: 'huge' }]) } };
  const out = onOwnRecords(`
    const { createRun } = await load('runs');
    const config = ${JSON.stringify(config)};
    const run = createRun({ kind: 'mission', missionId: 'tidy', origin: 'schedule' }, config);
    let refused = '';
    try { createRun({ kind: 'mission', missionId: 'wrong' }, config); } catch (error) { refused = error.message; }
    console.log(JSON.stringify({ run, refused }));`);
  assert.deepEqual(out.run.steps.map(s => [s.agent, s.modelAsked ?? null, s.effortAsked ?? null]), [['generalist', 'sonnet', 'medium'], ['writer', null, null]]);
  assert.deepEqual([out.run.review.modelAsked, out.run.review.effortAsked], [undefined, undefined]);
  assert.match(out.refused, /huge/);
  assert.deepEqual(taskLevels(out.run, out.run.steps[0]), { model: 'sonnet', effort: 'medium' });
  assert.deepEqual(taskLevels(out.run, out.run.steps[0], { project: { sensitive: true } }), { model: null, effort: null });
  assert.deepEqual(taskLevels(out.run, out.run.review, { finalReview: true }), { model: null, effort: null });
});

test("a conflict's fix runs with the model and effort of \"conflict_fix\", else each member's own; a wrong value never holds it back", () => {
  assert.deepEqual(conflictLevels({}), { model: null, effort: null, dropped: [] });
  const old = { id: 'r1', project: 'p', title: 'A change', branch: 'chiefmate/r1', pullRequest: 'https://github.com/o/r/pull/41', ended: '2026-11-27T10:00:00.000Z' };
  const out = onOwnRecords(`
    const { queueFix } = await load('merge');
    const queue = conflict_fix => queueFix(${JSON.stringify(old)}, { base: 'main', config: { projects: ${JSON.stringify(levelProjects)}, ...(conflict_fix ? { conflict_fix } : {}) }, runs: [] });
    console.log(JSON.stringify({ set: queue({ model: 'sonnet', effort: 'medium' }), unset: queue(null), wrong: queue({ model: 'not a model!', effort: 'low' }) }));`);
  assert.deepEqual([out.set.queued, out.set.fix.model, out.set.fix.effort, out.set.dropped], [true, 'sonnet', 'medium', undefined]);
  assert.deepEqual([out.unset.fix.model, out.unset.fix.effort, out.unset.dropped], [undefined, undefined, undefined]);
  assert.deepEqual([out.wrong.queued, out.wrong.fix.model, out.wrong.fix.effort, out.wrong.dropped.length], [true, undefined, 'low', 1]);
  const [crewStep] = out.set.fix.steps;
  assert.deepEqual(taskLevels(out.set.fix, crewStep), { model: 'sonnet', effort: 'medium' });
  assert.deepEqual(taskLevels(out.set.fix, crewStep, { project: { sensitive: true } }), { model: null, effort: null });
  assert.deepEqual(taskLevels(out.set.fix, out.set.fix.review, { finalReview: true }), { model: null, effort: null });
});

test("model and effort in the records: each step's, its tokens, and the comparison by model and effort", () => {
  assert.equal(stepTokens({ input: 1000, output: 500, cacheRead: 2000, cacheWrite: 0 }), 3500);
  assert.equal(stepTokens(null), null);
  const run = { id: 'r1', project: 'p', kind: 'task', title: 'T', status: 'done', steps: [
    { agent: 'generalist', status: 'done', tool: 'claude', model: 'sonnet', effort: 'medium', levels: 'task', durationMs: 60000, tokens: { input: 2000, output: 2000 } },
    { agent: 'designer', status: 'done', tool: 'claude', model: 'opus', effort: 'high', durationMs: 120000 },
  ] };
  const [one, two] = stepRecords(run);
  assert.deepEqual([one.model, one.effort, one.levels, one.tokens], ['sonnet', 'medium', 'task', 4000]);
  assert.deepEqual([two.model, two.effort, two.levels, two.tokens], ['opus', 'high', 'member', null]);
  // A record from before the model and effort were recorded is left out of the comparison.
  const old = { ...one, run: 'r0' };
  delete old.model;
  delete old.effort;
  const fixed = { ...one, run: 'r2', corrected: true, tokens: 6000, durationMs: 180000 };
  assert.ok(!hasLevels(old) && hasLevels(one));
  assert.ok(!hasLevels(stepRecords({ ...run, steps: [{ agent: 'generalist', status: 'done', model: 'opus' }] })[0]), 'a step from before the effort was kept is compared');
  const summary = levelSummary([one, two, fixed, old]);
  assert.deepEqual(summary.map(x => [x.model, x.effort, x.count, x.clean, x.task, x.meanMs, x.meanTokens]), [['sonnet', 'medium', 2, 1, 2, 120000, 5000], ['opus', 'high', 1, 1, 0, 120000, null]]);
  // Each agent's record is split the same way.
  assert.deepEqual(agentPerformance([one, fixed]).byLevels.map(x => [x.model, x.effort, x.count]), [['sonnet', 'medium', 2]]);
});

test('a usage reading past its renewal shows as expired, never as its old share', async () => {
  const { shownUsage } = await import('../src/store.mjs');
  const { windowText } = await import('../src/manager.mjs');
  const at = Date.parse('2026-11-30T10:30:00Z');
  const usage = { updated: '2026-11-30T09:39:00Z', five_hour: { used: 0.4, resets: '2026-11-30T12:00:00Z' }, seven_day: { used: 0.91, resets: '2026-11-30T10:00:00Z' } };
  const shown = shownUsage(usage, at);
  assert.equal(shown.five_hour.used, 0.4, 'a window still within its renewal keeps its share');
  assert.deepEqual([shown.seven_day.used, shown.seven_day.last, shown.seven_day.expired], [null, 0.91, true]);
  assert.equal(usage.seven_day.used, 0.91, 'the reading on disk is left as it is');
  assert.match(windowText(shown.seven_day, 'plan week'), /renewed .*no reading since/);
  assert.doesNotMatch(windowText(shown.seven_day, 'plan week'), /^plan week 91/);
  // A window with no renewal known, or no share, is left alone.
  assert.deepEqual(shownUsage({ five_hour: { used: 0.2, resets: null } }, at).five_hour, { used: 0.2, resets: null });
});

test('consumption: one ledger of every call, by purpose, area, project or agent, in shares and plan points', async () => {
  const c = await import('../src/consumption.mjs');
  const { answerTrigger } = await import('../src/manager.mjs');
  // Areas: given, checked; a run's own, else a conflict's fix or a scheduled mission's.
  assert.equal(c.parseArea(' Security '), 'security');
  assert.equal(c.parseArea(''), null);
  assert.throws(() => c.parseArea('money'), /area/);
  assert.equal(c.runArea({ area: 'app', origin: 'conflict' }), 'app');
  assert.equal(c.runArea({ fixOf: 'r0' }), 'conflicts');
  assert.equal(c.runArea({ origin: 'schedule-late' }), 'routine');
  assert.equal(c.runArea({ origin: 'app', title: 'New screen' }), null);
  assert.deepEqual([c.stepPurpose({ agent: 'lead' }), c.stepPurpose({ agent: 'manager' }, true), c.stepPurpose({ agent: 'generalist' })], ['lead', 'review', 'crew']);
  // Weights follow the models' proportions: an output token weighs 5 inputs, a cache read a twentieth; Fable twice Opus.
  assert.equal(c.weigh({ input: 100, output: 100, cacheRead: 1000, cacheWrite: 100 }, 'claude-opus-5-5'), 100 + 500 + 50 + 200);
  assert.equal(c.weigh({ output: 10 }, 'claude-fable-5-2'), 100);
  // The ledger: a call with nothing spent is left out; an untagged one is a short call; a month per file.
  const dir = mkdtempSync(path.join(os.tmpdir(), 'cm-ledger-'));
  try {
    assert.equal(c.recordSpend(c.spendEntry({ result: {} }), dir), false);
    const e = c.spendEntry({ result: { tokens: { input: 5, output: 7 }, context: { used: 900, window: 1000, compactions: 1 }, ok: true }, account: 'max', model: 'opus', at: '2026-11-30T10:00:00.000Z' });
    assert.equal(e.purpose, 'short');
    assert.ok(c.recordSpend(e, dir));
    c.recordSpend(c.spendEntry({ spend: { purpose: 'crew', run: 'r1', step: 1, project: 'p' }, result: { tokens: { output: 1 } }, at: '2026-10-01T10:00:00.000Z' }), dir);
    assert.deepEqual(c.readSpend({ since: Date.parse('2026-11-01'), dir }).map(x => x.purpose), ['short']);
    // A run step the ledger has is not counted again from the run; one from before the ledger is.
    const runs = [{ id: 'r1', project: 'p', area: 'app', steps: [{ agent: 'generalist', ended: '2026-10-01T10:00:00.000Z', tokens: { output: 9 } }, { agent: 'lead', ended: '2026-10-01T11:00:00.000Z', tokens: { output: 3 } }], review: { agent: 'manager', ended: '2026-10-01T12:00:00.000Z', tokens: { input: 4 } } }];
    const all = c.spendSince(Date.parse('2026-09-30'), { runs, dir });
    assert.deepEqual(all.map(x => [x.purpose, x.step, x.from ?? 'ledger']), [['crew', 1, 'ledger'], ['short', null, 'ledger'], ['lead', 2, 'run'], ['review', 3, 'run']]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // Shares and points: a window's reading goes to the calls on its account inside it, by weighted tokens.
  const at = Date.parse('2026-11-30T12:00:00Z');
  const call = (purpose, area, account, hoursAgo, output, extra = {}) => ({ purpose, area, project: 'p', agent: purpose, account, model: 'opus', at: new Date(at - hoursAgo * 3_600_000).toISOString(), tokens: { output }, ...extra });
  const entries = [
    call('crew', 'app', 'max', 1, 300), call('review', 'security', 'max', 2, 100), call('manager', null, 'team', 1, 100, { trigger: 'news', context: { used: 400_000 } }),
    call('crew', 'app', 'max', 24 * 9, 1000), // before the period: not counted, but part of the week's window
  ];
  const samples = { max: { five_hour: [{ used: 0.4, resets: '2026-11-30T14:00:00Z' }], seven_day: [{ used: 0.5, resets: '2026-12-03T10:00:00Z' }] }, team: { five_hour: [{ used: 0.1, resets: '2026-11-30T14:00:00Z' }] } };
  const r = c.consumption({ by: 'purpose', days: 7, at, entries, samples });
  assert.deepEqual(r.rows.map(x => [x.key, x.share]), [['crew', 60], ['review', 20], ['manager', 20]]);
  assert.deepEqual(r.rows[0].points.max, { five_hour: 30, seven_day: 37.5 });
  assert.deepEqual(r.rows[2].points.team, { five_hour: 10, seven_day: 0 });
  assert.deepEqual(r.answers.map(a => [a.trigger, a.calls, a.share, a.meanContext]), [['news', 1, 20, 400000]]);
  const areas = c.consumption({ by: 'area', days: 7, at, entries, samples });
  assert.deepEqual(areas.rows.map(x => x.key), ['app', 'security', 'none']);
  assert.throws(() => c.consumption({ by: 'money', entries }), /Group by/);
  // A ceiling per area, in points of an account's week: past it, an alert; no ceiling, none.
  assert.deepEqual(c.overBudget(areas, { security: 10, app: 50 }), [{ area: 'security', account: 'max', points: 12.5, ceiling: 10 }]);
  assert.deepEqual(c.overBudget(areas, {}), []);
  // A key "project:<id>" is a project's ceiling, in the same points; the areas' and the projects' never mix.
  const projects = c.consumption({ by: 'project', days: 7, at, entries, samples });
  assert.deepEqual(c.budgetCeilings({ security: 10, 'project:p': 8, 'project:': 3, 'project:q': 0, bad: 'x' }), { areas: { security: 10 }, projects: { p: 8 } });
  assert.deepEqual(c.budgetCeilings(null), { areas: {}, projects: {} });
  assert.deepEqual(c.overBudget(projects, { 'project:p': 8, security: 10 }), [{ project: 'p', account: 'max', points: 50, ceiling: 8 }]);
  assert.deepEqual(c.overBudget(projects, { 'project:p': 60, 'project:other': 1 }), []);
  assert.deepEqual(c.overBudget(areas, { 'project:p': 8 }), []);
  assert.deepEqual(c.overBudget(r, { 'project:p': 8 }), []);
  const line = c.consumptionLine({ entries, samples, budget: { security: 10 }, at });
  assert.match(line, /by purpose crew 60%, review 20%, manager 20%/);
  assert.match(line, /ALERT: area security took 12.5 points/);
  assert.doesNotMatch(c.consumptionLine({ entries, samples, at }), /ALERT/);
  assert.match(c.consumptionLine({ entries, samples, budget: { 'project:p': 8 }, at }), /ALERT: project p took 50 points of account max's plan week, over its ceiling of 8/);
  assert.doesNotMatch(c.consumptionLine({ entries, samples, budget: { 'project:p': 50 }, at }), /ALERT/);
  assert.match(c.consumptionTable(r, { max: 'Max' }), /Max: 5 h 30 pts, week 37.5 pts/);
  // What woke the manager.
  assert.equal(answerTrigger([{ from: 'chiefmate', text: 'n' }]), 'news');
  assert.equal(answerTrigger([{ from: 'chiefmate' }, { from: 'agent' }]), 'agent');
  assert.equal(answerTrigger([{ from: 'chiefmate' }, { text: 'hi' }]), 'owner');
  // A step's line in its report.
  const usage = c.stepUsageLine({ model: 'opus', tokens: { input: 1000, output: 2000, cacheRead: 90_000, cacheWrite: 9000 }, context: { used: 100_000, window: 1_000_000, compactions: 0 }, subagents: 0, costActivity: [{}, {}] });
  assert.match(usage, /cache read 90k, cache written 9k \(90% of the context read from the cache\)/);
  assert.match(usage, /context at the end 100k of 1.0M \(10%\); 0 compaction\(s\); 0 subagent\(s\); went on 1 time\(s\) after a stop/);
  assert.equal(c.stepUsageLine({ tokens: {} }), null);
  // the compactions at the agent's closing point ("/compact", src/compaction.mjs), apart from the forced ones
  assert.match(c.stepUsageLine({ tokens: { input: 1 }, context: { used: 50_000, compactions: 2, manual: 1 } }), /2 compaction\(s\) \(1 at the agent's closing point\)/);
  assert.deepEqual(c.spendEntry({ result: { context: { used: 9, window: 10, compactions: 2, manual: 1 } } }).context, { used: 9, window: 10, compactions: 2, manual: 1 });
  assert.deepEqual(c.spendEntry({ result: { context: { used: 9, window: 10, compactions: 1 } } }).context, { used: 9, window: 10, compactions: 1 });
});

test('consumption: only some purposes, the shares among them', async () => {
  const c = await import('../src/consumption.mjs');
  const at = Date.parse('2026-11-30T12:00:00Z');
  const call = (purpose, project, output) => ({ purpose, project, account: 'max', model: 'opus', at: new Date(at - 3_600_000).toISOString(), tokens: { output } });
  const entries = [call('crew', 'a', 300), call('review', 'b', 100), call('manager', null, 600)];
  const samples = { max: { five_hour: [{ used: 0.5, resets: '2026-11-30T14:00:00Z' }] } };
  const r = c.consumption({ by: 'project', days: 7, at, entries, samples, purposes: ['crew', 'review'] });
  assert.deepEqual(r.rows.map(x => [x.key, x.share]), [['a', 75], ['b', 25]]);
  // the window's reading is still shared out among every call on the account
  assert.equal(r.rows[0].points.max.five_hour, 15);
  assert.match(c.consumptionTable(r), /only crew, review/);
});

test('plan usage by project: each account, the period chosen, the manager and live sessions counted', async () => {
  const c = await import('../src/consumption.mjs');
  const at = new Date(2026, 10, 30, 12).getTime(); // a Monday, noon, local time
  const hour = 3_600_000;
  const call = (purpose, project, account, hoursAgo, output) => ({ purpose, project, account, model: 'opus', at: new Date(at - hoursAgo * hour).toISOString(), tokens: { output } });
  const entries = [
    call('crew', 'a', 'max', 1, 300), call('live', 'a', 'max', 2, 100), call('manager', null, 'max', 1, 100), call('short', null, null, 2.5, 100),
    call('crew', 'b', 'team', 2, 500),
    call('crew', 'b', 'max', 24 * 8, 400), // in the plan week before
    { ...call('crew', 'a', null, 1, 900), tool: 'codex' }, // another tool: no plan of Claude's
  ];
  const iso = ms => new Date(ms).toISOString();
  const samples = {
    max: { five_hour: [{ used: 0.3, resets: iso(at + 2 * hour) }], seven_day: [{ used: 0.4, resets: iso(at + 3 * 24 * hour) }, { used: 0.2, resets: iso(at - 4 * 24 * hour) }] },
    team: { five_hour: [{ used: 0.5, resets: iso(at + hour) }] },
  };
  const base = { at, entries, samples, accounts: ['max', 'team'], legacy: 'max' };
  // The 5-hour window: its reading shared out by weighted tokens, the manager and the legacy short call on the main account.
  const w = c.planUsage({ ...base, period: 'window' });
  assert.equal(w.unit, 'five_hour');
  const max = w.accounts.find(a => a.id === 'max');
  assert.deepEqual(max.rows.map(r => [r.key, r.points]), [['a', 20], ['@manager', 5], ['@other', 5]]);
  assert.deepEqual(max.rows[0].parts, { crew: 15, live: 5, manager: 0, other: 0 });
  assert.deepEqual([max.used, max.left, max.unattributed, max.step], [30, 70, 0, 'hour']);
  assert.equal(max.rows[0].series.reduce((s, n) => s + n, 0), 20);
  assert.deepEqual(w.accounts.find(a => a.id === 'team').rows.map(r => [r.key, r.points]), [['b', 50]]);
  // This plan week: the week's reading; the week before is its own, with what was left.
  const week = c.planUsage({ ...base, period: 'week' }).accounts.find(a => a.id === 'max');
  assert.deepEqual([week.used, week.left, week.step], [40, 60, 'day']);
  assert.deepEqual(week.rows.map(r => r.key), ['a', '@manager', '@other']);
  const last = c.planUsage({ ...base, period: 'lastweek' }).accounts.find(a => a.id === 'max');
  assert.deepEqual([last.used, last.left, last.rows.map(r => [r.key, r.points])], [20, 80, [['b', 20]]]);
  // A reading with no call of Chiefmate's in it: the whole of it unattributed.
  const team = c.planUsage({ ...base, period: 'week', entries: entries.filter(e => e.account !== 'team'), samples: { ...samples, team: { seven_day: [{ used: 0.1, resets: iso(at + 24 * hour) }] } } }).accounts.find(a => a.id === 'team');
  assert.deepEqual([team.used, team.unattributed], [10, 10]);
  // Work with no reading of the plan: left out of the figures, and said.
  const unread = c.planUsage({ ...base, period: '7d', samples: {} }).accounts.find(a => a.id === 'max');
  assert.deepEqual([unread.unmeasured, unread.measured, unread.rows.length], [100, false, 0]);
  // Longer periods add up their windows and have nothing left to show; past 31 days, by week.
  const month = c.planUsage({ ...base, period: 'month' }).accounts.find(a => a.id === 'max');
  assert.deepEqual([month.used, month.left], [60, null]);
  const custom = c.planUsage({ ...base, period: 'custom', from: '2026-09-01', to: '2026-11-30' }).accounts.find(a => a.id === 'max');
  assert.equal(custom.step, 'week');
  assert.throws(() => c.planUsage({ ...base, period: 'custom', from: '2026-01-01', to: '2026-11-30' }), /92 days/);
  assert.throws(() => c.planUsage({ ...base, period: 'custom', from: '2026-02-30', to: '2026-03-02' }), /92 days/);
  assert.throws(() => c.planUsage({ ...base, period: 'year' }), /periods/);
  // The screen offers each period the count knows.
  const html = readFileSync(new URL('../ui/index.html', import.meta.url), 'utf8');
  assert.deepEqual([...html.matchAll(/data-plan-period="([^"]+)"/g)].map(m => m[1]), c.PLAN_PERIODS);
});

test('each news event has a class: now, quiet or the summary (item 382)', () => {
  // Every event has its class, and only the three exist.
  assert.deepEqual(Object.keys(NEWS_CLASSES).sort(), [...NEWS_EVENTS].sort());
  for (const [kind, c] of Object.entries(NEWS_CLASSES)) {
    for (const v of [c.class, c.routine, c.urgent].filter(Boolean)) assert.ok(['now', 'quiet', 'summary'].includes(v), `${kind}: ${v}`);
  }
  // (a) now: what depends on the owner or is urgent, whatever the reporter says about routine.
  for (const kind of ['run_failed', 'merge_failed', 'needs_you', 'update_blocked', 'memory_alert', 'watchdog', 'owner_request', 'account_identity', 'login_ending', 'account_twins', 'back', 'summary']) {
    assert.equal(newsClass(kind), 'now', kind);
    assert.equal(newsClass(kind, { routine: true }), 'now', `${kind} routine`);
  }
  // (b) quiet: the manager's part to do.
  for (const kind of ['plan_proposed', 'idle', 'push_allowed', 'cleanup_allowed', 'defect', 'conflict', 'lead_forward', 'run_parked']) assert.equal(newsClass(kind), 'quiet', kind);
  assert.equal(newsClass('plan_proposed', { routine: true }), 'quiet', 'a low-priority proposal is still triaged');
  assert.equal(newsClass('pr_ready'), 'now', 'a pull request for the owner');
  assert.equal(newsClass('pr_ready', { routine: true }), 'quiet', 'level 1, reviewed by its team lead: the manager merges it');
  // (c) the summary: what asks nothing of anyone.
  for (const kind of ['merged', 'update_installed', 'usage_alert', 'session_ended', 'autopilot_report', 'session_spare', 'question_closed']) assert.equal(newsClass(kind), 'summary', kind);
  assert.equal(newsClass('run_finished'), 'now');
  assert.equal(newsClass('run_finished', { routine: true }), 'summary', 'a run ended with nothing pending');
  assert.equal(newsClass('run_paused', { routine: true }), 'summary', 'it resumes on its own');
  assert.equal(newsClass('owner_decided', { routine: true }), 'summary');
  assert.equal(newsClass('power', { routine: true }), 'summary');
  assert.equal(newsClass('power', { routine: true, urgent: true }), 'now', 'urgent wins');
  assert.equal(newsClass('account_signin', { urgent: true }), 'now');
  assert.equal(newsClass('routine', { routine: 'yes' }), 'now', 'an unknown kind shows; routine must be true');
  // What was kept before the classes: an old digest waits for the summary, the rest shows.
  assert.equal(eventClass({ kind: 'merged', digest: true }), 'summary');
  assert.equal(eventClass({ kind: 'run_failed' }), 'now');
  assert.equal(eventClass({ kind: 'idle', class: 'quiet' }), 'quiet');
  // What goes now waits for its minute only.
  const at = Date.parse('2026-11-30T12:00:00Z');
  const iso = ms => new Date(at + ms).toISOString();
  assert.equal(newsDue([]), null);
  assert.equal(newsDue([{ at: iso(0) }, { at: iso(30_000) }]), at + 60_000);
  assert.ok(!HELD_WHILE_AWAY.includes('plan_proposed'));
});

test('the summaries of the day: their times, once each, a missed one caught once (item 382)', () => {
  assert.deepEqual(summaryTimes({}), [480, 1080], '08:00 and 18:00 by default');
  assert.deepEqual(summaryTimes({ manager_summary_times: ['18:30', '7:15'] }), [435, 1110], 'in order');
  assert.deepEqual(summaryTimes({ manager_summary_times: '12:00, 08:00' }), [480, 720]);
  assert.deepEqual(summaryTimes({ manager_summary_times: ['25:00', 'noon'] }), [480, 1080], 'none valid: the defaults');
  assert.deepEqual(summaryTimes({ manager_summary_times: ['09:00', 'x', '09:00'] }), [540], 'invalid and repeated ones left out');
  for (const off of [false, 'off', []]) assert.deepEqual(summaryTimes({ manager_summary_times: off }), [], String(off));
  assert.equal(minutesOf('08:00'), 480);
  assert.equal(minutesOf('8:60'), null);
  assert.equal(minutesOf('24:00'), null);
  const times = summaryTimes({});
  const day = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime(); // local time, as the summaries
  assert.equal(lastSlot(times, day(7, 9)), day(7, 8));
  assert.equal(lastSlot(times, day(7, 7)), day(6, 18), "before the morning: yesterday's afternoon");
  assert.equal(nextSlot(times, day(7, 9)), day(7, 18));
  assert.equal(nextSlot(times, day(7, 19)), day(8, 8));
  assert.equal(nextSlot(times, day(7, 8)), day(7, 18), 'the time itself is not next');
  assert.equal(lastSlot([], day(7, 9)), null);
  assert.equal(nextSlot([], day(7, 9)), null);
  const iso = ms => new Date(ms).toISOString();
  assert.equal(summaryDue(times, iso(day(7, 7)), day(7, 8, 1)), day(7, 8), 'its time passed: due');
  assert.equal(summaryDue(times, iso(day(7, 8, 1)), day(7, 8, 2)), null, 'handled: not again');
  assert.equal(summaryDue(times, iso(day(7, 8, 1)), day(7, 17, 59)), null);
  assert.equal(summaryDue(times, iso(day(7, 8, 1)), day(7, 18)), day(7, 18), 'the afternoon one');
  // The computer off or asleep through both times: one summary when it is back, not two.
  assert.equal(summaryDue(times, iso(day(6, 19)), day(7, 20)), day(7, 18));
  assert.equal(summaryDue(times, iso(day(7, 20)), day(7, 20, 1)), null);
  assert.equal(summaryDue(times, null, day(7, 9)), null, 'never handled: it starts counting');
});

test('the news survives a restart and the caps fold the older events, never dropping them (item 382)', () => {
  const at = Date.parse('2026-11-30T12:00:00Z');
  const iso = ms => new Date(at - ms).toISOString();
  const events = [
    { kind: 'run_failed', text: 'Broke.', at: iso(5 * 60_000), class: 'now' },
    { kind: 'idle', text: 'Empty.', at: iso(2 * 3600_000), class: 'quiet' },
    { kind: 'merged', text: 'Merged.', at: iso(60_000), digest: true },
    { kind: 'update_installed', text: 'Installed.', at: iso(60_000), class: 'summary' },
  ];
  const { keep, summary } = restartNews(events, at);
  assert.deepEqual(keep.map(e => e.kind), ['run_failed'], 'what is recent still goes');
  assert.deepEqual(summary.map(e => e.kind), ['idle', 'merged', 'update_installed'], 'what is late or routine waits for the summary, not dropped');
  assert.ok(summary.every(e => e.class === 'summary' && !('digest' in e)));
  assert.deepEqual(restartNews([], at), { keep: [], summary: [] });
  // The caps: the older events become one, with their count by kind.
  const list = Array.from({ length: 33 }, (_, i) => ({ kind: i < 2 ? 'run_failed' : 'merged', text: `e${i}`, at: iso((40 - i) * 60_000), class: i < 2 ? 'now' : 'summary' }));
  assert.equal(foldOlder(list.slice(0, 30)).length, 30, 'within the cap: as it is');
  const folded = foldOlder(list);
  assert.equal(folded.length, 30);
  assert.equal(folded[0].kind, 'older');
  assert.equal(folded[0].count, 4);
  assert.deepEqual(folded[0].kinds, { run_failed: 2, merged: 2 });
  assert.equal(folded[0].class, 'now', 'it folded an event that shows');
  assert.match(folded[0].text, /^4 earlier event\(s\) left out for room \(run_failed 2, merged 2\)/);
  assert.equal(folded.at(-1).text, 'e32');
  const again = foldOlder([...folded, ...list.slice(0, 3)]);
  assert.equal(again[0].count, 7, 'a fold counts the earlier fold');
  assert.equal(foldOlder(list.slice(2), 5)[0].class, 'quiet', 'only routine folded');
});

test('the summary event lists what waited and what the manager did quietly (item 382)', () => {
  const store = {
    events: [{ kind: 'merged', text: 'Merged #1.', at: '2026-12-07T10:00:00Z' }],
    notes: [{ at: '2026-12-07T11:00:00Z', events: [{ kind: 'pr_ready', text: 'Level 1.' }], answer: 'Merged it.' }, { at: '2026-12-07T11:30:00Z', events: [{ kind: 'idle', text: 'Empty.' }] }],
    olderNotes: 2,
  };
  const e = summaryEvent(store, { since: '2026-12-07T08:00:00Z', at: Date.parse('2026-12-07T18:00:00Z') });
  assert.equal(e.kind, 'summary');
  assert.equal(e.class, 'now');
  assert.equal(e.at, '2026-12-07T18:00:00.000Z');
  assert.match(e.text, /1 event\(s\) that waited for it and 4 note\(s\)/);
  assert.match(e.text, /merged: Merged #1\./);
  assert.match(e.text, /pr_ready: Level 1\.\n {2}What you did: Merged it\./);
  assert.match(e.text, /idle: Empty\. \(handled in a message of the conversation\)/);
  assert.match(e.text, /2 earlier note\(s\) left out for room/);
  assert.equal(notesText([], 0), '');
  assert.match(summaryEvent({ events: [], notes: store.notes.slice(0, 1), olderNotes: 0 }).text, /no events and 1 note/);
});

test("a run's end is routine only with nothing pending (item 382)", () => {
  const delegated = { review: { delegated: true }, steps: [] };
  assert.equal(routineEnd({ steps: [] }, { changes: false }), true, 'no changes, nothing asked');
  assert.equal(routineEnd(delegated), true, 'level 1 reviewed by its team lead');
  assert.equal(routineEnd({ ...delegated, outcome: { needs: 'Não.' } }), true);
  assert.equal(routineEnd({ ...delegated, outcome: { needs: 'Sim: entrar na conta' } }), false, 'the final summary asks the owner');
  assert.equal(routineEnd(delegated, { failed: 1 }), false, 'a failed check');
  assert.equal(routineEnd({ ...delegated, ownerApproved: { run: 'r1', at: '2026-11-30T10:00:00Z' } }), false, 'a fix the manager merges');
  assert.equal(routineEnd({ review: { status: 'done' }, steps: [] }), false, 'reviewed by the manager: the owner decides');
  assert.equal(routineEnd({ steps: [] }), false, 'not reviewed');
});

test('the news asks for a notice, a quiet note or the summary, by class (item 382)', () => {
  const times = [480, 1080];
  const away = null;
  const failed = { kind: 'run_failed', text: 'Broke.', at: '2026-11-30T12:06:00Z', class: 'now' };
  const triage = { kind: 'plan_proposed', text: 'New proposal.', at: '2026-11-30T12:00:00Z', class: 'quiet' };
  const pr = { kind: 'pr_ready', text: 'Level 1 reviewed.', at: '2026-11-30T12:01:00Z', class: 'quiet' };
  // (a) now: a notice in the conversation.
  const loud = newsMessage('Owner', [failed], false, away, times);
  assert.match(loud, /Write Owner a short, clear notice in the conversation: what happened/);
  assert.doesNotMatch(loud, /\(quiet\)|summary of the day/);
  // (b) quiet alone: a note for the summary, shown only with a loud mark.
  const quiet = newsMessage('Owner', [triage, pr], false, away, times);
  assert.match(quiet, /plan_proposed \(quiet\): New proposal\./);
  assert.match(quiet, /Your answer stays out of the conversation and is kept for the next summary of the day/);
  assert.match(quiet, /begin your answer with \[needs-you\], \[failure\] or \[alarm\]/);
  assert.match(quiet, /Owner hears of them in the next summary/, 'the triage is not told now');
  assert.doesNotMatch(quiet, /Write Owner a short, clear notice/);
  // Both: the notice tells only the ones that show.
  const mixed = newsMessage('Owner', [triage, failed], false, away, times);
  assert.match(mixed, /notice in the conversation about the events not marked \(quiet\)/);
  assert.match(mixed, /so don't mention them in this reply/);
  // With the owner's message: answered, the quiet ones left out of the reply.
  const along = newsMessage('Owner', [triage, failed], true, away, times);
  assert.match(along, /Answer Owner's message\(s\) and, in the same reply, tell Owner about the events not marked \(quiet\)/);
  // The summaries off: the quiet ones are told as the rest, as before.
  const off = newsMessage('Owner', [triage, pr], false, away, []);
  assert.doesNotMatch(off, /\(quiet\)|summary of the day/);
  assert.match(off, /Write Owner a short, clear notice/);
  assert.match(off, /tell Owner so in one line/);
  // (c) the summary: one message, the cards counted and not listed, the app's alerts not repeated.
  const summary = newsMessage('Owner', [{ kind: 'summary', text: 'The summary is due.', at: '2026-11-30T18:00:00Z', class: 'now' }], false, away, times);
  assert.match(summary, /This is the summary of the day/);
  assert.match(summary, /ONE short summary, beginning with \[report\]/);
  assert.match(summary, /how many cards wait in "[^"]+".*without listing them/);
  assert.match(summary, /don't repeat the alerts the app already sent them/);
  assert.doesNotMatch(summary, /Write Owner a short, clear notice/);
  assert.match(newsMessage('Owner', [{ kind: 'summary', text: 'Due.', at: '2026-11-30T18:00:00Z', class: 'now' }, failed], false, away, times), /tell Owner about the other events above/);
});

test("an answer to quiet news or agents' messages alone stays out of the conversation (item 382)", () => {
  const times = [480, 1080];
  const news = events => ({ from: 'chiefmate', events });
  const agent = { from: 'agent', text: 'Done.', sender: { kind: 'run', id: 'r1' }, at: '2026-11-30T12:00:00Z' };
  const owner = { from: 'owner', text: 'Hi.' };
  const idle = { kind: 'idle', text: 'Empty.', class: 'quiet' };
  const failed = { kind: 'run_failed', text: 'Broke.', class: 'now' };
  assert.equal(quietItems([news([idle])], times), true);
  assert.equal(quietItems([news([idle]), agent], times), true);
  assert.equal(quietItems([agent], times), true);
  assert.equal(quietItems([news([idle, failed])], times), false, 'one event that shows');
  assert.equal(quietItems([news([idle]), owner], times), false, "the owner's message");
  assert.equal(quietItems([news([{ kind: 'merged', text: 'Old.', digest: true }])], times), false, 'an old digest is not quiet');
  assert.equal(quietItems([news([idle])], []), false, 'the summaries off');
  assert.equal(quietItems([], times), false);
  for (const text of ['[alarm] Disk full.', ' [failure] Push refused.', '[needs-you] Sign in.', '[Needs You] x', '[needs_you] x']) assert.match(text, LOUD_MARKS);
  for (const text of ['[report] Fine.', 'Merged. [alarm]', '[done] Queued.']) assert.doesNotMatch(text, LOUD_MARKS);
  const events = quietEvents([news([idle, failed]), agent, owner]);
  assert.deepEqual(events.map(e => e.kind), ['idle', 'agent_message']);
  assert.match(events[1].text, /: Done\.$/);
  assert.match(agentMessage('Owner', [agent], times), /stays out of the conversation and goes in the next summary of the day/);
  assert.doesNotMatch(agentMessage('Owner', [agent], []), /summary of the day/);
});

test('a notice gets only what changed in the situation; the whole one after a new session or a compaction (item 383)', () => {
  const base = { at: '2026-11-30T12:00:00Z', text: 'Now: 12:00.\nRunning: nothing.\nQueue: empty.\nDefects: 2 open.', session: 's1', compactions: 0, whole: '2026-11-30T11:00:00Z' };
  const now = 'Now: 12:30.\nRunning: run A.\nQueue: empty.';
  const at = Date.parse('2026-11-30T12:30:00Z');
  const changes = situationChanges(now, base, { session: 's1', compactions: 0, at });
  assert.match(changes, /^<situation changes-since=/);
  assert.match(changes, /Running: run A\./);
  assert.match(changes, /Now: 12:30\./);
  assert.doesNotMatch(changes, /Queue: empty/, 'an unchanged line went again');
  assert.match(changes, /No longer in the situation:\n- Defects: 2 open\./);
  assert.doesNotMatch(changes, /- Running: nothing/, 'a changed line is not also listed as gone');
  assert.equal(situationChanges(now, base, { session: 's2', compactions: 0, at }), null, 'another session');
  assert.equal(situationChanges(now, base, { session: 's1', compactions: 1, at }), null, 'compacted since');
  assert.equal(situationChanges(now, null, { session: 's1', at }), null, 'nothing to compare with');
});

test('the whole situation goes again every 4 hours, also within one conversation', () => {
  const base = { at: '2026-12-07T12:00:00Z', text: 'Now: 12:00.\nQueue: empty.', session: 's1', compactions: 0, whole: '2026-12-07T09:00:00Z' };
  const now = 'Now: 12:30.\nQueue: empty.';
  assert.equal(WHOLE_SITUATION_MS, 4 * 3600_000);
  assert.match(situationChanges(now, base, { session: 's1', at: Date.parse('2026-12-07T12:59:00Z') }), /^<situation changes-since=/, 'within 4 hours of the whole one');
  assert.equal(situationChanges(now, base, { session: 's1', at: Date.parse('2026-12-07T13:00:00Z') }), null, '4 hours after the whole one');
  assert.equal(situationChanges(now, { ...base, whole: undefined }, { session: 's1', at: Date.parse('2026-12-07T12:30:00Z') }), null, 'a base saved before "whole"');
  assert.equal(situationChanges(now, { ...base, whole: 'not a date' }, { session: 's1', at: Date.parse('2026-12-07T12:30:00Z') }), null, 'an unreadable "whole"');
});

test('the conversation renews near 250k tokens, or at 75% of a smaller window (item 384)', () => {
  assert.equal(RENEW_TOKENS, 250_000);
  assert.equal(renewShare(1_000_000, {}), 0.25);
  assert.equal(renewShare(200_000, {}), 0.75, 'a small window keeps the share');
  assert.equal(renewShare(1_000_000, { manager_renew_tokens: '400k' }), 0.4);
  assert.equal(renewShare(1_000_000, { manager_renew_tokens: 'off' }), 0.75);
  assert.equal(renewShare(undefined, {}), 0.75, 'no window measured yet');
});

test('the installation out of main: a branch not on GitHub stops the update and is told; main back is quiet (item 291)', async () => {
  const { branchState, offMain, offMainOwnerText, offMainText } = await import('../src/update.mjs');
  const { attentionItems } = await import('../src/attention.mjs');
  const base = path.join(temp, 'off-main');
  const bare = path.join(base, 'origin.git');
  const seedDir = path.join(base, 'seed');
  const installation = path.join(base, 'installation');
  mkdirSync(base, { recursive: true });
  gitIn(base, 'init', '-q', '--bare', '-b', 'main', bare);
  gitIn(base, 'clone', '-q', bare, seedDir);
  gitIn(seedDir, 'checkout', '-q', '-b', 'main');
  write(path.join(seedDir, 'a.md'), '# A');
  gitIn(seedDir, 'add', '-A');
  gitIn(seedDir, 'commit', '-qm', 'first');
  gitIn(seedDir, 'push', '-q', 'origin', 'main');
  gitIn(base, 'clone', '-q', bare, installation);
  // On main: nothing to tell.
  let found = await branchState(installation);
  assert.deepEqual([found.branch, found.main, found.onGitHub, found.behind], ['main', 'main', true, 0]);
  assert.equal(offMain(found), null);
  // A fix committed on a local branch, and a merge on main meanwhile: the old check saw zero changes and stayed quiet.
  gitIn(installation, 'checkout', '-q', '-b', 'fix/queue');
  write(path.join(installation, 'b.md'), '# B');
  gitIn(installation, 'add', '-A');
  gitIn(installation, 'commit', '-qm', 'local fix');
  write(path.join(seedDir, 'c.md'), '# C');
  gitIn(seedDir, 'add', '-A');
  gitIn(seedDir, 'commit', '-qm', 'merged');
  gitIn(seedDir, 'push', '-q', 'origin', 'main');
  found = await branchState(installation);
  assert.deepEqual([found.branch, found.onGitHub, found.behind, found.target, found.behindMain], ['fix/queue', false, 0, null, 1]);
  const off = offMain(found);
  assert.deepEqual(off, { branch: 'fix/queue', main: 'main', gone: true, behindMain: 1 });
  const told = offMainText(off);
  for (const piece of ['local branch "fix/queue", which does not exist on GitHub, so its automatic update stopped', '1 approved change(s) on main are not installed', 'only after a restart', 'git switch main']) assert.ok(told.includes(piece), piece);
  assert.match(offMainOwnerText(off), /fix\/queue.*not on GitHub.*goes back to main/);
  // The app: an important notice under the manager.
  const item = attentionItems({ config: { owner: 'Ana' }, identities: [], switches: [], twins: [], logins: [], update: { offMain: off } }).find(i => i.id === 'update:branch:fix/queue');
  assert.deepEqual([item?.level, item?.view, item?.title], ['important', 'manager', 'Updates stopped']);
  // The branch pushed: it follows that branch on GitHub, and still says main's changes stay out.
  gitIn(installation, 'push', '-q', 'origin', 'fix/queue');
  found = await branchState(installation);
  assert.deepEqual(offMain(found), { branch: 'fix/queue', main: 'main', gone: false, behindMain: 1 });
  assert.match(offMainText(offMain(found)), /on the branch "fix\/queue", not on main: it installs only what reaches "fix\/queue"/);
  // Deleted on GitHub after its merge: gone again.
  gitIn(seedDir, 'push', '-q', 'origin', '--delete', 'fix/queue');
  assert.equal(offMain(await branchState(installation)).gone, true);
  // On no branch at all.
  gitIn(installation, 'checkout', '-q', '--detach');
  assert.deepEqual(offMain(await branchState(installation)), { branch: 'HEAD', main: 'main', gone: true, behindMain: 1 });
  // Back on main: quiet, and the merged change is waiting to be installed.
  gitIn(installation, 'checkout', '-q', 'main');
  found = await branchState(installation);
  assert.deepEqual([offMain(found), found.behind], [null, 1]);
  assert.equal(attentionItems({ config: { owner: 'Ana' }, identities: [], switches: [], twins: [], logins: [], update: { offMain: null } }).some(i => i.id.startsWith('update:branch')), false);
});

test('notices leave by themselves and the band shows one; each fact of the state is said once', async () => {
  const { BAND_AGE, INFO_LIFE, bandLine, barWork, inBand, noticeAge, presenceNamesWork } = await import('../ui/notices.js');
  const { attentionItems } = await import('../src/attention.mjs');
  const { profileOf } = await import('../src/usagepage.mjs');
  const now = Date.parse('2026-12-06T12:00:00Z');
  const before = hours => new Date(now - hours * 3600_000).toISOString();
  assert.deepEqual([INFO_LIFE, BAND_AGE], [24 * 3600_000, 48 * 3600_000]);
  // an old notice is not on top: the usage reading failing for 8 days leaves the band (its section still lists it)
  assert.equal(inBand({ level: 'important', kind: 'reader', at: before(8 * 24) }, now), false);
  assert.equal(inBand({ level: 'important', kind: 'pr', at: before(47) }, now), true);
  // a routine notice expires from the band in a day
  assert.equal(inBand({ level: 'info', kind: 'done', at: before(23) }, now), true);
  assert.equal(inBand({ level: 'info', kind: 'done', at: before(25) }, now), false);
  // urgent and still current stays; an urgent event (a run failed) leaves after two days
  assert.equal(inBand({ level: 'urgent', kind: 'paused', at: before(10 * 24) }, now), true);
  assert.equal(inBand({ level: 'urgent', kind: 'failed', at: before(49) }, now), false);
  // a call or a session's request never leaves while open, left for later too; a state with no time shows while it lasts
  assert.equal(inBand({ level: 'urgent', kind: 'needs', at: before(30 * 24) }, now), true);
  assert.equal(inBand({ level: 'important', kind: 'needs', at: before(30 * 24) }, now), true);
  assert.equal(inBand({ level: 'important', kind: 'account' }, now), true);
  assert.equal(noticeAge({ at: 'not a date' }, now), 0);
  // one notice in the band, the others a count away; opened, all of them
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd', seen: true }];
  assert.deepEqual(bandLine(list), { shown: [list[0]], more: 2 });
  assert.deepEqual(bandLine(list, true), { shown: list, more: 2 });
  assert.deepEqual(bandLine([list[3]]), { shown: [], more: 0 });

  // the server's side (src/attention.mjs): a resolved failure is gone, a routine notice expired, a call or decision kept
  const base = { config: { owner: 'Ana' }, identities: [], switches: [], twins: [], logins: [] };
  const backup = { target: 'local', cause: 'no_access', since: new Date(Date.now() - 3600_000).toISOString() };
  assert.ok(attentionItems({ ...base, backups: [backup] }).some(i => i.id === 'backup:local:no_access'));
  assert.ok(!attentionItems({ ...base, backups: [] }).some(i => i.id === 'backup:local:no_access'), 'its cause ended: gone');
  const done = (id, h) => ({ id, project: 'shop', title: id, status: 'done', created: new Date(Date.now() - (h + 1) * 3600_000).toISOString(), ended: new Date(Date.now() - h * 3600_000).toISOString() });
  const ids = attentionItems({ ...base, backups: [], runs: [done('fresh-task', 2), done('old-task', 25)] }).map(i => i.id);
  assert.ok(ids.includes('done:fresh-task') && !ids.includes('done:old-task'), 'a finished task is told for a day');
  const month = new Date(Date.now() - 30 * 24 * 3600_000).toISOString();
  const kept = attentionItems({
    ...base, backups: [],
    needs: [{ run: 'r-old', id: 'q1', title: 'Old task', what: 'Sign in', at: month }],
    items: [{ id: 9901, title: 'An old proposal', status: 'triaged', triaged_at: month, updated: month }],
  });
  assert.deepEqual(['needs:r-old:q1', 'decide:9901'].map(id => kept.find(i => i.id === id)?.level), ['urgent', 'important'], 'a call and a decision never expire');

  // the usage reading failing while Claude Code still reports the usage: once seen it stays seen, and says so
  const status = path.join(path.dirname(profileOf()), 'usage-page.json');
  const had = existsSync(status) ? readFileSync(status, 'utf8') : null;
  const profile = !existsSync(profileOf()) && profileOf(); // signed in: the reading's profile is there
  if (profile) mkdirSync(profile, { recursive: true });
  writeFileSync(status, JSON.stringify({ ok: false, error: 'timeout', cause: 'timeout', failing_since: month, attempted: month }));
  try {
    const reader = usage => attentionItems({ ...base, backups: [], config: { owner: 'Ana', usage_reader: { enabled: true } }, usage }).find(i => i.kind === 'reader');
    const fresh = reader({ updated: new Date(Date.now() - 3600_000).toISOString() });
    assert.ok(fresh && !fresh.remind && /still comes from Claude Code/.test(fresh.text));
    const stale = reader({ updated: month });
    assert.ok(stale && stale.remind === 24 * 3600_000 && !/still comes/.test(stale.text), 'no fresh usage: it comes back once a day');
  } finally {
    if (had === null) rmSync(status, { force: true });
    else writeFileSync(status, had);
    if (profile) rmSync(profile, { recursive: true, force: true });
  }

  // each fact once: the status bar never says the run going on nor idle (the focus line at the top does)
  assert.equal(barWork(true, [{ status: 'waiting' }]), null);
  assert.equal(barWork(false, []), null);
  assert.deepEqual(barWork(false, [{ status: 'waiting' }, { status: 'queued' }]), { kind: 'waiting' });
  assert.deepEqual(barWork(false, [{ status: 'queued' }, { status: 'queued' }]), { kind: 'queue', count: 2 });
  // the title bar's presence names the work only where the focus line doesn't show it
  assert.deepEqual([presenceNamesWork(), presenceNamesWork({ focus: true }), presenceNamesWork({ phone: true })], [false, true, true]);
});

test("a session in the installation's folder offers the restart and the way back to main (item 291)", async () => {
  const { isInstallation, sessionPrompt } = await import('../src/sessions.mjs');
  assert.ok(isInstallation(ROOT) && isInstallation(`${ROOT}${path.sep}`) && !isInstallation(temp));
  if (windows) assert.ok(isInstallation(ROOT.toUpperCase()));
  const config = { owner: 'Ana', language: 'en', projects: { chiefmate: { name: 'Chiefmate' } } };
  const profile = { name: 'Chiefmate', project: 'chiefmate', prompt_blocks: [], auto: true };
  const here = sessionPrompt(config, profile, { dir: ROOT, copy: false }).text;
  for (const piece of ["This folder is Chiefmate's running installation", 'only with Ana', 'offer Ana to restart Chiefmate', 'remind Ana to bring the installation back to main (`git switch main`, then `git pull`)']) assert.ok(here.includes(piece), piece);
  assert.ok(!sessionPrompt(config, profile, { dir: temp, copy: false }).text.includes('running installation'), 'another folder');
  assert.ok(!sessionPrompt(config, { ...profile, terminal: {} }, { dir: ROOT, copy: false }).text.includes('running installation'), 'the free terminal says it among its rules');
});

test('a pause in the middle of a merge commits nothing, keeps the copy and tells the step the conflicts as they are now', async () => {
  const { gitHalfway } = await import('../src/workspace.mjs');
  const { halfwayNote, keepHalfway } = await import('../src/runs.mjs');
  const { dir, git } = conflictingRun();
  const before = git('rev-parse', 'HEAD');
  assert.throws(() => git('merge', 'main'));
  write(path.join(dir, 'notes.md'), 'Work in progress\n');
  // The automatic commit of a pause would conclude the merge with the conflict markers: it is refused.
  assert.equal(await commitPending(dir, 'Chiefmate: pause'), false);
  assert.equal(git('rev-parse', 'HEAD'), before);
  assert.ok(existsSync(path.join(dir, '.git', 'MERGE_HEAD')));
  assert.deepEqual(await gitHalfway(dir), { operation: 'merge', files: ['doc.md'] });
  // The run keeps the copy as it is while it waits (no other run of the project prepares it), the paused step marked.
  const run = { prepared: true, status: 'waiting' };
  const step = { paused: { why: 'limit' } };
  const lines = [];
  assert.equal(await keepHalfway(run, dir, step, text => lines.push(text)), true);
  assert.deepEqual(run.halfway.files, ['doc.md']);
  assert.equal(step.paused.halfway, true);
  assert.equal(holdsCopy(run), true);
  assert.equal(holdsCopy({ prepared: true, status: 'waiting' }), false);
  assert.match(lines[0], /merge.*1 file in conflict.*nothing was committed/);
  const note = halfwayNote(await gitHalfway(dir));
  assert.match(note, /in the middle of a git merge/);
  assert.match(note, /Files still in conflict now: doc\.md\./);
  assert.match(note, /then git commit\) or abort it \(git merge --abort\)/);
  // The resumed turn after the limit never claims the work was committed.
  const turn = updatedTurn([], { owner: 'The owner' }, 'limit', note, '', [], { halfway: true });
  assert.doesNotMatch(turn, /committed on your branch/);
  assert.match(turn, /committed nothing and kept the working copy as you left it/);
  assert.match(turn, /Files still in conflict now: doc\.md/);
  assert.match(updatedTurn([], { owner: 'The owner' }, 'limit'), /committed on your branch/);
  assert.doesNotMatch(updatedTurn([], { owner: 'The owner' }, 'park', '', '', [], { halfway: true }), /was committed on your branch/);
  // Resolved but not concluded: still no automatic commit, and the step is told no file is in conflict.
  write(path.join(dir, 'doc.md'), 'Run and main\n');
  git('add', '--', 'doc.md');
  assert.equal(await commitPending(dir, 'Chiefmate: pause'), false);
  assert.match(halfwayNote(await gitHalfway(dir)), /No file is in conflict now, but the operation is not concluded/);
  // Concluded by the step: the run forgets it, and the automatic commit works again.
  git('commit', '-q', '--no-edit');
  assert.equal(await keepHalfway(run, dir, null), false);
  assert.equal(run.halfway, undefined);
  assert.equal(await commitPending(dir, 'Chiefmate: work'), true);
  assert.equal(await gitHalfway(dir), null);
});

test('a rebase or a conflict with no operation left halfway is told with its own way out', async () => {
  const { gitHalfway } = await import('../src/workspace.mjs');
  const { halfwayNote } = await import('../src/runs.mjs');
  const { dir, git } = conflictingRun();
  assert.throws(() => git('rebase', '--merge', 'main'));
  const rebase = await gitHalfway(dir);
  assert.equal(rebase.operation, 'rebase');
  assert.equal(await commitPending(dir, 'Chiefmate: pause'), false);
  // Only a merge is ever concluded by the automatic commit.
  assert.equal(await commitPending(dir, 'Chiefmate: work', { concludeMerge: true }), false);
  assert.match(halfwayNote(rebase), /git rebase --continue\) or abort it \(git rebase --abort\)/);
  const loose = halfwayNote({ operation: null, files: ['a.md', 'b.md'] });
  assert.match(loose, /in the middle of a git operation/);
  assert.match(loose, /Files still in conflict now: a\.md, b\.md\./);
  assert.doesNotMatch(loose, /--abort/);
  assert.equal(halfwayNote(null), '');
});

test('a step that finished concludes a merge it resolved, with both parents; a cut, a pause or a conflict never does', async () => {
  const { gitHalfway } = await import('../src/workspace.mjs');
  const { dir, git } = conflictingRun();
  assert.throws(() => git('merge', 'main'));
  // A file still in conflict: not even a finished step commits.
  assert.equal(await commitPending(dir, 'Chiefmate: work', { concludeMerge: true }), false);
  write(path.join(dir, 'doc.md'), 'Run and main\n');
  git('add', '--', 'doc.md');
  const before = git('rev-parse', 'HEAD').trim();
  // Cut by the limit or paused (the default): still nothing.
  assert.equal(await commitPending(dir, 'Chiefmate: work'), false);
  assert.equal(git('rev-parse', 'HEAD').trim(), before);
  assert.equal(await commitPending(dir, 'Chiefmate: work', { concludeMerge: true }), true);
  const [, ...parents] = git('rev-list', '--parents', '-n', '1', 'HEAD').trim().split(' ');
  assert.deepEqual(parents, [before, git('rev-parse', 'main').trim()]);
  assert.equal(await gitHalfway(dir), null);
});

test("a team lead's step leaves a copy the crew left halfway as it is, told to send it back, and drops its own changes otherwise", async () => {
  const { endLeadStep, halfwayNote } = await import('../src/runs.mjs');
  const calls = [];
  const lines = [];
  const log = text => lines.push(text);
  const discard = async (dir, before) => (calls.push(['discard', dir, before]), true);
  const keep = async (run, dir) => (calls.push(['keep', dir]), true);
  const half = { operation: 'merge', files: ['doc.md'] };
  assert.equal(await endLeadStep({ run: {}, dir: 'C:/copy', before: 'abc', startedHalfway: half, log, discard, keep }), false);
  assert.deepEqual(calls, [['keep', 'C:/copy']]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /middle of a Git merge: the copy stays as the crew left it/);
  calls.length = lines.length = 0;
  assert.equal(await endLeadStep({ run: {}, dir: 'C:/copy', before: 'abc', startedHalfway: null, log, discard, keep }), true);
  assert.deepEqual(calls, [['discard', 'C:/copy', 'abc']]);
  assert.match(lines[0], /The team lead changed files/);
  lines.length = 0;
  assert.equal(await endLeadStep({ run: {}, dir: 'C:/copy', before: 'abc', startedHalfway: null, log, discard: async () => false, keep }), false);
  assert.deepEqual(lines, []);
  // The lead is never told to finish the operation itself.
  const note = halfwayNote(half, { lead: true });
  assert.match(note, /in the middle of a git merge/);
  assert.match(note, /Files still in conflict now: doc\.md\./);
  assert.match(note, /do not finish or abort it yourself: the crew must finish it \(resolve each conflict, git add the files, then git commit\)\. Send the run back to the crew with that fix/);
  assert.doesNotMatch(note, /Before anything else/);
});

test('a run whose copy is still in the middle of a Git operation is not delivered', async () => {
  const { halfwayDelivery } = await import('../src/runs.mjs');
  assert.equal(halfwayDelivery(null), '');
  assert.match(halfwayDelivery({ operation: 'merge', files: ['doc.md', 'a.md'] }), /^Not delivered: .*Git merge, with 2 files in conflict \(doc\.md, a\.md\)\..*Retry the last step/);
  assert.match(halfwayDelivery({ operation: 'merge', files: [] }), /Git merge that was not concluded \(no file in conflict\)/);
  assert.match(halfwayDelivery({ operation: null, files: ['doc.md'] }), /Git operation, with 1 file in conflict/);
});

test('a pause stops the programs a step left running in the background, and the resumed step hears it', async () => {
  const { startedSince, stopLeftovers, stillRunning } = await import('../src/machine.mjs');
  const { stoppedProgramsNote } = await import('../src/runs.mjs');
  const at = Date.parse('2026-12-01T10:00:00Z');
  const iso = ms => new Date(ms).toISOString();
  const list = [
    { pid: 10, parent: 1, name: 'claude.exe', cmd: 'claude -p', started: iso(at - 600_000) },
    { pid: 11, parent: 10, name: 'node.exe', cmd: 'node playwright-mcp', started: iso(at - 590_000) },
    { pid: 12, parent: 11, name: 'chrome.exe', cmd: 'chrome', started: iso(at + 1000) }, // the MCP server's browser
    { pid: 20, parent: 10, name: 'bash.exe', cmd: 'bash -c "npm run dev"', started: iso(at + 500) },
    { pid: 21, parent: 20, name: 'node.exe', cmd: 'node server.js', started: iso(at + 900) },
    { pid: 30, parent: 99, name: 'node.exe', cmd: 'node other.js', started: iso(at + 900) }, // not the step's
  ];
  const found = startedSince(10, at - 2000, list);
  assert.deepEqual(found.map(p => p.pid).sort(), [20, 21]);
  // The bash went away and Windows gave its id to another program: only the server, still the same one, is stopped.
  const now = [list[0], { ...list[3], started: iso(at + 50_000) }, list[4]];
  assert.deepEqual(stillRunning(found, now).map(p => p.pid), [21]);
  const killed = [];
  const stopped = await stopLeftovers(found, { read: async () => now, kill: pid => killed.push(pid) });
  assert.deepEqual(killed, [21]);
  assert.deepEqual(stopped.map(p => p.name), ['node.exe']);
  // With both alive, only the top one is stopped (its tree goes with it).
  killed.length = 0;
  await stopLeftovers(found, { read: async () => list, kill: pid => killed.push(pid) });
  assert.deepEqual(killed, [20]);
  assert.deepEqual(await stopLeftovers([], { read: async () => assert.fail('nothing to read') }), []);
  const note = stoppedProgramsNote([{ name: 'node.exe', command: 'node server.js' }]);
  assert.match(note, /stopped the programs this step had left running in the background \(node server\.js\)/);
  assert.match(note, /Start them again if you still need them/);
  assert.equal(stoppedProgramsNote(undefined), '');
  // Told among the notes: the default line of the resumed turn stays.
  const limit = updatedTurn([], { owner: 'The owner' }, 'limit', '', '', [note]);
  assert.match(limit, /Check with git status and git log before you go on\.\nDuring the pause Chiefmate stopped the programs/);
  assert.match(updatedTurn([], { owner: 'The owner' }, 'update', '', '', [note]), /Continue from where you left off\..*\nDuring the pause Chiefmate stopped/);
});

// ---------- Each project's pulse (src/pulse.mjs): the project tabs and Operations' cards ----------

const PULSE_NOW = Date.UTC(2026, 11, 1, 11); // soon after the latest activity below

/** A made-up app state with one project in each state a tab shows. */
function pulseState(change = {}) {
  const at = m => new Date(Date.UTC(2026, 11, 1, 10, m)).toISOString();
  const projects = ['site', 'mobile', 'shop', 'docs', 'notes', 'blog', 'lab'].map(id => ({ id, name: id.toUpperCase() }));
  return {
    projects,
    sessions: {
      open: [
        { id: 's1', name: 'Menu', tool: 'claude', project: 'site', mode: 'app', status: 'open', phase: 'working', turn: { since: at(50) }, started: at(10), lastTurn: { at: at(40) } },
        { id: 's2', name: 'Login', tool: 'codex', project: 'mobile', mode: 'app', status: 'open', phase: 'waiting', turn: null, started: at(5), lastTurn: { at: at(30) }, charge: true },
        { id: 's3', name: 'Research', tool: 'claude', project: null, mode: 'window', status: 'open', alive: true, started: at(1) },
      ],
      recent: [{ id: 's0', project: 'lab', status: 'ended', started: at(0), ended: at(2) }],
    },
    charge: { mobile: { name: 'Sam' } },
    running: [{ id: 'r1', project: 'shop', title: 'Photos', agent: 'designer', step: 1, steps: [{}, {}], started: at(20), stepStarted: at(45) }],
    queue: [{ id: 'r2', project: 'notes', title: 'PDF', created: at(15), status: 'queued' }],
    history: [],
    decisions: [
      { id: 'decide:1', kind: 'decision', project: 'docs', item: 1, title: 'Search', at: at(25), level: 'important', approval: 2, seen: false },
      { id: 'decide:2', kind: 'decision', project: 'docs', item: 2, title: 'Settled by the manager', at: at(26), approval: 1, seen: false },
      { id: 'pr:r9', kind: 'merge', project: 'docs', item: null, title: 'Seen: not now', at: at(27), approval: 2, seen: true },
      { id: 'pr:r8', kind: 'merge', project: 'docs', item: null, title: 'On hold', at: at(27), approval: 2, seen: false, hold: { kind: 'conflict' } },
      { id: 'question:7', kind: 'question', project: null, title: 'Which day?', at: at(28), approval: 2, seen: false },
    ],
    needs: [],
    planning: { items: [{ id: 1, project: 'docs', status: 'triaged', recommend: 'now' }, { id: 3, project: 'lab', status: 'waiting_owner', archived: true }] },
    steer: { projects: projects.map(p => ({ id: p.id, hold: p.id === 'blog' ? 'paused' : null })) },
    ...change,
  };
}

test("each project's pulse: one word per project, by precedence, with its live sessions, crew, queue and hold", async () => {
  const { projectPulse } = await import('../src/pulse.mjs');
  const pulse = projectPulse(pulseState(), PULSE_NOW);
  const by = Object.fromEntries(pulse.projects.map(p => [p.id, p]));
  // docs has only a proposal of Planning: a discreet count, no "Needs you"
  assert.deepEqual(Object.fromEntries(pulse.projects.map(p => [p.id, p.state])), {
    site: 'agent_working', shop: 'agent_working', mobile: 'owner_live', docs: 'idle', notes: 'queued', lab: 'idle', blog: 'paused',
  });
  assert.deepEqual(by.site.live, [{ id: 's1', name: 'Menu', tool: 'Claude Code', agent: null, charge: false, mode: 'app', phase: 'working', turn: 'agent', since: '2026-12-01T10:50:00.000Z', cooled: false }]);
  assert.equal(by.mobile.live[0].turn, 'owner');
  assert.equal(by.mobile.live[0].agent, 'Sam', 'the agent in charge of the project talks in its session');
  assert.equal(by.mobile.live[0].tool, 'Codex');
  assert.deepEqual(by.shop.crew, [{ run: 'r1', title: 'Photos', agent: 'designer', step: 1, steps: 2 }]);
  assert.equal(by.notes.queued, 1);
  assert.equal(by.blog.hold, 'paused');
  // the latest activity first; a project with none at the end (a discreet need, docs' proposal, is no activity)
  assert.deepEqual(pulse.projects.map(p => p.id), ['site', 'shop', 'mobile', 'notes', 'lab', 'docs', 'blog']);
  assert.equal(by.lab.lastActivity, '2026-12-01T10:02:00.000Z', 'an ended session of the project counts');
  assert.equal(by.blog.lastActivity, null);
});

test("each project's pulse: what waits for the owner adds up to the Decisions counter, the calls and the sessions' requests", async () => {
  const { countedCard, projectPulse } = await import('../src/pulse.mjs');
  const state = pulseState({
    needs: [
      { id: 'q1', run: 'r1', project: 'shop', title: 'Photos', at: '2026-12-01T10:46:00.000Z', waiting: true },
      { id: 'q2', run: 'r1', project: 'shop', title: 'Photos', at: '2026-12-01T10:47:00.000Z', deferred: { at: 'x' } }, // left for later: not counted
      { id: 'p1', session: 's2', project: 'mobile', kind: 'permission', title: 'Login', at: '2026-12-01T10:48:00.000Z' },
    ],
    planning: { items: [{ id: 1, project: 'docs', status: 'triaged', recommend: 'now' }, { id: 4, project: 'lab', status: 'waiting_owner', title: 'Check the panel', updated: '2026-12-01T09:00:00.000Z' }] },
  });
  const pulse = projectPulse(state, PULSE_NOW);
  const by = Object.fromEntries(pulse.projects.map(p => [p.id, p]));
  // the docs' card to decide counts, discreetly; level 1, "not now" and on hold don't (as in the Decisions counter)
  assert.deepEqual(by.docs.needs, { count: 0, quiet: 1, kinds: { decision: 1 }, urgent: false, doNow: true, items: [{ kind: 'decision', id: 'decide:1', title: 'Search', at: '2026-12-01T10:25:00.000Z', urgent: false, level: 'important', lights: false, item: 1 }] });
  assert.deepEqual(by.shop.needs.kinds, { call: 1 });
  assert.equal(by.shop.needs.urgent, true);
  assert.equal(by.shop.state, 'needs_owner', 'a call outranks the crew at work');
  assert.deepEqual(by.mobile.needs.kinds, { permission: 1 });
  assert.equal(by.mobile.state, 'needs_owner');
  // a board item waiting for the owner with no card is Planning's, in no count of Needs you
  assert.deepEqual([by.lab.needs.count, by.lab.needs.quiet, by.lab.board, by.lab.state], [0, 0, 1, 'idle']);
  assert.deepEqual(pulse.other.kinds, { question: 1 }, 'a question with no project');
  const decisionsCounter = state.decisions.filter(countedCard).length;
  const calls = state.needs.filter(n => n.run && !n.deferred).length;
  assert.equal(pulse.total, decisionsCounter + calls + 1, "Decisions + calls + the session's request");
  // the menu's mark of Needs you (needsItems in ui/app.js): the tabs' counts, lit and discreet, plus what has no project
  assert.equal(pulse.total, pulse.projects.reduce((n, p) => n + p.needs.count + p.needs.quiet, pulse.other.count + pulse.other.quiet));
  assert.equal(pulse.total, [...pulse.projects.map(p => p.needs), pulse.other].flatMap(n => n.items).length);
  assert.equal(pulse.board, 1, 'the docs proposal (not the calls, the question or the request)');
  assert.equal(pulse.boardWaiting, 1, 'the board item with no card');
});

test("each project's pulse: Planning's count of board items waiting in Needs you follows Needs you's rule", async () => {
  const { projectPulse } = await import('../src/pulse.mjs');
  const at = '2026-12-01T10:00:00.000Z';
  const card = (id, item, change = {}) => ({ id, kind: 'decision', project: 'site', item, title: `Item ${item}`, at, approval: 2, seen: false, ...change });
  const pulse = projectPulse({
    projects: [{ id: 'site', name: 'Site' }],
    decisions: [
      card('decide:10', 10), // a proposal to decide: counted
      card('plan:11:pr', 11, { kind: 'merge' }), // the merge card of an item waiting for the owner: counted
      card('decide:12', 12, { approval: 1 }), // level 1, the manager settles it: not counted
      card('decide:13', 13, { seen: true }), // "not now": not counted
      card('plan:14:pr', 14, { kind: 'merge', hold: { kind: 'conflict' } }), // on hold: not counted
      card('question:1', null, { kind: 'question' }), // no board item: Needs you only
    ],
    needs: [{ id: 'q1', run: 'r1', project: 'site', title: 'A call', at }],
    planning: { items: [
      { id: 10, project: 'site', status: 'triaged' }, { id: 11, project: 'site', status: 'waiting_owner' },
      { id: 12, project: 'site', status: 'triaged' }, { id: 13, project: 'site', status: 'triaged' },
      { id: 14, project: 'site', status: 'waiting_owner' },
      { id: 15, project: 'site', status: 'waiting_owner', title: 'Check the panel', updated: at }, // no card: Planning's, apart
      { id: 16, project: 'site', status: 'triaged' }, // no card at all: nothing to decide in Needs you
    ] },
  }, Date.parse(at));
  const needs = pulse.projects[0].needs;
  assert.deepEqual(needs.items.map(n => [n.id, n.item]), [['decide:10', 10], ['plan:11:pr', 11], ['question:1', null], ['r1:q1', null]]);
  assert.equal(pulse.board, 2);
  assert.equal(pulse.boardWaiting, 1);
  assert.equal(pulse.projects[0].board, 1);
  assert.equal(pulse.total, 4);
});

/** The pulse of one project, "site", with only what is given. */
async function sitePulse(change = {}, now = PULSE_NOW) {
  const { projectPulse } = await import('../src/pulse.mjs');
  const pulse = projectPulse({ projects: [{ id: 'site', name: 'Site' }], ...change }, now);
  return { pulse, site: pulse.projects[0] };
}
const back = ms => new Date(PULSE_NOW - ms).toISOString();
const HOURS = 3600_000;
const siteCard = change => ({ decisions: [{ id: 'c1', kind: 'merge', project: 'site', item: null, title: 'Menu', at: back(0), level: 'important', approval: 2, seen: false, ...change }] });
const siteSession = change => ({ sessions: { open: [{ id: 's1', name: 'Menu', tool: 'claude', project: 'site', mode: 'app', status: 'open', phase: 'waiting', started: back(40 * HOURS), ...change }], recent: [] } });

test('focus: a card lights and holds its project for 3 days, an urgent one always, a proposal never', async () => {
  const look = async change => {
    const { site, pulse } = await sitePulse(siteCard(change));
    assert.equal(pulse.total, 1, 'lit or not, it is counted in Needs you');
    assert.equal(site.needs.count + site.needs.quiet, 1);
    return [site.group, site.state, site.needs.count];
  };
  const lit = ['focus', 'needs_owner', 1];
  const discreet = ['rest', 'idle', 0];
  const days = 24 * HOURS;
  for (const kind of ['merge', 'question', 'push', 'cleanup']) {
    assert.deepEqual(await look({ kind }), lit, kind);
    assert.deepEqual(await look({ kind, at: back(3 * days) }), lit, `${kind}: at the limit`);
    assert.deepEqual(await look({ kind, at: back(3 * days + 1) }), discreet, `${kind}: just past the limit`);
    assert.deepEqual(await look({ kind, at: back(30 * days), level: 'urgent' }), lit, `${kind}: old, but urgent`);
  }
  assert.deepEqual(await look({ kind: 'decision' }), discreet, 'a proposal, even a new one');
  assert.deepEqual(await look({ kind: 'decision', level: 'urgent' }), lit, 'anything urgent lights');
  assert.deepEqual(await look({ level: 'info' }), discreet, "someone else's review only informs");
  for (const at of [null, undefined, 'not a date']) assert.deepEqual(await look({ at }), lit, `no date (${at}): it never cools nor breaks`);
  assert.deepEqual(await look({ at: back(-HOURS) }), lit, 'a clock ahead');
  // a call and a session's request are always urgent, however old or with no date
  for (const need of [{ id: 'q', run: 'r1' }, { id: 'q', session: 's9' }]) {
    for (const at of [back(90 * days), null]) {
      const { site } = await sitePulse({ needs: [{ ...need, project: 'site', title: 'A call', at }] });
      assert.deepEqual([site.group, site.state, site.needs.urgent], ['focus', 'needs_owner', true]);
    }
  }
});

test('focus: a discreet need is no activity', async () => {
  assert.equal((await sitePulse(siteCard({ kind: 'decision' }))).site.lastActivity, null);
  assert.equal((await sitePulse(siteCard({ at: back(80 * HOURS) }))).site.lastActivity, null);
  assert.equal((await sitePulse(siteCard({}))).site.lastActivity, back(0));
});

test('focus: a board item waiting for the owner neither holds the tab nor lights it; with a card, the card decides', async () => {
  const planning = { items: [{ id: 4, project: 'site', status: 'waiting_owner', title: 'Check the panel', updated: back(0) }] };
  const alone = await sitePulse({ planning });
  assert.deepEqual([alone.site.group, alone.site.state, alone.site.needs.count, alone.site.needs.quiet, alone.site.board, alone.site.lastActivity], ['rest', 'idle', 0, 0, 1, null]);
  assert.deepEqual([alone.pulse.total, alone.pulse.board, alone.pulse.boardWaiting], [0, 0, 1]);
  const live = await sitePulse({ planning, ...siteSession({ lastTurn: { at: back(HOURS) } }) });
  assert.deepEqual([live.site.group, live.site.state, live.site.board], ['focus', 'owner_live', 1], 'the live session holds the tab, not the item');
  const delivery = await sitePulse({ planning, ...siteCard({ item: 4 }) });
  assert.deepEqual([delivery.site.group, delivery.site.needs.count, delivery.site.board, delivery.pulse.board], ['focus', 1, 0, 1]);
  const old = await sitePulse({ planning, ...siteCard({ item: 4, at: back(73 * HOURS) }) });
  assert.deepEqual([old.site.group, old.site.needs.quiet, old.site.board], ['rest', 1, 0]);
  // an item of a project out of the settings is still counted by Planning
  assert.equal((await sitePulse({ planning: { items: [{ id: 5, project: 'gone', status: 'waiting_owner' }] } })).pulse.boardWaiting, 1);
});

test('focus: a live session cools, stays open and comes back with its next turn', async () => {
  const look = async (change, more = {}) => {
    const { site } = await sitePulse({ ...siteSession(change), ...more });
    assert.equal(site.live.length, 1, 'open all the same');
    return [site.group, site.state, site.live[0].cooled];
  };
  const warm = ['focus', 'owner_live', false];
  const cooled = ['rest', 'cooled', true];
  assert.deepEqual(await look({ lastTurn: { at: back(12 * HOURS) } }), warm, "the owner's turn, at the limit");
  assert.deepEqual(await look({ lastTurn: { at: back(12 * HOURS + 1) } }), cooled, "the owner's turn, just past it");
  assert.deepEqual(await look({ lastTurn: { at: back(50 * HOURS) }, started: back(HOURS) }), warm, 'opened again a while ago');
  assert.deepEqual(await look({ started: null }), warm, 'no date: it never cools');
  // a turn going on or the session opening: never, whatever its age
  assert.deepEqual(await look({ phase: 'working' }), ['focus', 'agent_working', false]);
  assert.deepEqual(await look({ status: 'starting' }), ['focus', 'agent_working', false]);
  assert.deepEqual(await look({ lastTurn: { at: back(30 * HOURS) }, phase: 'working', turn: { since: back(0) } }), ['focus', 'agent_working', false], 'its next turn brings it back');
  // in its own window: 24 hours from its start
  const own = { mode: 'window', phase: undefined, alive: true };
  assert.deepEqual(await look({ ...own, started: back(24 * HOURS) }), warm);
  assert.deepEqual(await look({ ...own, started: back(24 * HOURS + 1) }), cooled);
  assert.deepEqual(await look({ ...own, alive: false, started: back(HOURS) }), ['focus', 'agent_working', false], 'opening');
  assert.deepEqual(await look({ ...own, alive: false, started: back(25 * HOURS) }), cooled, 'a window that never opened');
  // a cooled session with the crew at work, a need, a queue or a pause
  const running = [{ id: 'r1', project: 'site', title: 'Photos', agent: 'designer', steps: [{}] }];
  assert.deepEqual(await look({}, { running }), ['focus', 'agent_working', true]);
  assert.deepEqual(await look({}, siteCard({})), ['focus', 'needs_owner', true]);
  assert.deepEqual(await look({}, { queue: [{ id: 'r2', project: 'site' }] }), ['queued', 'queued', true]);
  assert.deepEqual(await look({}, { steer: { projects: [{ id: 'site', hold: 'paused' }] } }), ['rest', 'paused', true]);
});

test('focus: the crew at work holds the tab; a queue is the second group unless held; paused and idle have no tab', async () => {
  const look = async change => {
    const { site } = await sitePulse(change);
    return [site.group, site.state];
  };
  const running = [{ id: 'r1', project: 'site', title: 'Photos', agent: null, steps: [{}] }];
  const queue = [{ id: 'r2', project: 'site', created: back(0) }];
  const held = [{ ...queue[0], hold: { by: 'owner' } }];
  const steer = hold => ({ projects: [{ id: 'site', hold }] });
  assert.deepEqual(await look({ running }), ['focus', 'agent_working']);
  assert.deepEqual(await look({ running, steer: steer('paused') }), ['focus', 'agent_working'], 'it finishes what it is doing');
  assert.deepEqual(await look({ queue }), ['queued', 'queued']);
  for (const hold of ['paused', 'focus', 'all']) assert.deepEqual(await look({ queue, steer: steer(hold) }), ['rest', 'paused'], hold);
  assert.deepEqual(await look({ queue: held }), ['rest', 'paused'], 'its only queued run is held');
  assert.deepEqual(await look({ queue: [...held, ...queue] }), ['queued', 'queued'], 'one of two is held');
  assert.deepEqual(await look({ steer: steer('paused') }), ['rest', 'paused']);
  assert.deepEqual(await look({ history: [{ id: 'r0', project: 'site', status: 'done', ended: back(0) }] }), ['rest', 'idle'], 'a finished project leaves by itself');
});

test('focus: the strip shows the urgent first, then the latest activity; the project on screen always has a tab', () => {
  const p = (id, group, urgent = false) => ({ id, group, needs: { urgent } });
  const list = [p('a', 'focus'), p('b', 'rest'), p('c', 'queued'), p('d', 'focus', true), p('e', 'rest'), p('f', 'focus')]; // the latest activity first
  const ids = g => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map(x => x.id).join(' ')]));
  assert.deepEqual(ids(tabGroups(list)), { focus: 'd a f', queued: 'c', current: '', more: 'b e' });
  assert.deepEqual(ids(tabGroups(list, 'e')), { focus: 'd a f', queued: 'c', current: 'e', more: 'b' });
  for (const on of ['a', 'c', 'other']) assert.deepEqual(ids(tabGroups(list, on)), ids(tabGroups(list)), 'it has a tab already, or is no project');
  assert.deepEqual(ids(tabGroups([], null)), { focus: '', queued: '', current: '', more: '' });
});

test('focus: while the owner reaches for a tab or a row, none moves; what it says is of now', () => {
  const p = (id, group, urgent = false) => ({ id, group, needs: { urgent } });
  const ids = g => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map(x => x.id).join(' ')]));
  const places = { focus: ['a', 'f'], queued: ['c'], current: [], more: ['b', 'e', 'h'] };
  // f became urgent, c started, e has activity, h is gone from the settings, g is new
  const now = [p('e', 'focus'), p('f', 'focus', true), p('c', 'focus'), p('a', 'rest'), p('g', 'rest'), p('b', 'rest')];
  const groups = tabGroups(now);
  assert.equal(heldGroups(now, groups, places), groups, 'no one reaching: as they are now');
  assert.equal(heldGroups(now, groups, null, { tabs: true, list: true }), groups, 'nothing drawn yet');
  assert.deepEqual(ids(heldGroups(now, groups, places, { tabs: true })), { focus: 'a f', queued: 'c', current: 'e', more: 'g b' }, 'the tabs in their places, the new one last; one that left stays while it lasts');
  assert.deepEqual(ids(heldGroups(now, groups, places, { list: true })), { focus: 'f e c', queued: '', current: '', more: 'b e a g' }, 'the rows in their places, the new ones last');
  assert.deepEqual(ids(heldGroups(now, groups, places, { tabs: true, list: true })), { focus: 'a f', queued: 'c', current: 'e', more: 'b e g' });
  assert.equal(heldGroups(now, groups, places, { tabs: true }).focus[1].needs.urgent, true, 'what a held tab says is of now');
  assert.deepEqual(ids(groups), { focus: 'f e c', queued: '', current: '', more: 'a g b' }, 'nothing of the given ones is changed');
});

test('focus: the tabs and the rows of More, their counts never by color alone, and labels that say what is seen', () => {
  const ui = { t: (text, v = {}) => text.replace(/\{(\w+)\}/g, (_, k) => v[k]), esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') };
  const p = (needs = {}, more = {}) => ({ id: 'a b', name: '<Shop>', state: 'idle', group: 'rest', board: 0, needs: { count: 0, quiet: 0, urgent: false, ...needs }, ...more });
  const look = ['needs', 'Needs you', '<Shop>: Needs you: 2'];
  const lit = tabHtml(p({ count: 2, quiet: 1 }), look, { current: true, esc: ui.esc });
  assert.match(lit, /class="ptab-count" aria-hidden="true">2</);
  assert.match(lit, /class="ptab-quiet" aria-hidden="true">1</);
  assert.match(lit, /href="#project\/a%20b"/);
  assert.match(lit, /aria-current="page"/);
  assert.ok(!lit.includes('<Shop>'), 'escaped');
  const urgent = tabHtml(p({ count: 1, urgent: true }), look, { esc: ui.esc });
  assert.match(urgent, /class="ptab-count" data-urgent aria-hidden="true"><svg/, 'a triangle, not only the red');
  assert.ok(!/ptab-quiet|aria-current/.test(urgent));
  const row = moreRow(p({ quiet: 3 }, { board: 12 }), ['idle', 'Idle', '<Shop>: In Needs you, no hurry: 3; On the board, waiting for you: 12'], { when: '2 days ago', ...ui });
  assert.match(row, /In Needs you, no hurry: <span class="ptab-quiet">3<\/span>/, 'the number once, outlined in its sentence');
  assert.match(row, /On the board, waiting for you: <span class="ptab-quiet">12<\/span>/);
  assert.match(row, /aria-label="[^"]*no hurry: 3; On the board, waiting for you: 12; last activity 2 days ago"/);
  assert.match(row, /class="pmore-when" aria-hidden="true">2 days ago</);
  assert.ok(!/pmore-when|last activity|pmore-quiet/.test(moreRow(p(), ['idle', 'Idle', 'Shop: Idle'], ui)));
  assert.match(noneHtml(ui.t, ui.esc), /Nothing active now.*shows up here when/);
});

test("each project's pulse: whose turn it is in a live session", async () => {
  const { sessionTurn } = await import('../src/pulse.mjs');
  const app = phase => sessionTurn({ mode: 'app', status: 'open', phase });
  assert.deepEqual(['working', 'paused', 'waiting', 'permission', 'login'].map(app), ['agent', 'agent', 'owner', 'owner', 'owner']);
  assert.equal(sessionTurn({ mode: 'app', status: 'starting', phase: 'waiting' }), 'opening');
  assert.equal(sessionTurn({ mode: 'window', status: 'open', alive: true }), null, 'a window: its turn is not seen');
  assert.equal(sessionTurn({ mode: 'window', status: 'open', alive: false }), 'opening');
  assert.equal(sessionTurn({ mode: 'window', status: 'login' }), 'owner');
});

test('Needs you: one button per outcome, the recommended one marked, each saying what happens (ui/outcomes.js)', async () => {
  const { callOutcomes, cardOutcomes, notNowLine, recommendedAction } = await import('../ui/outcomes.js');
  const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
  // Every button of a card, a question's free options one by one.
  const buttons = rows => rows.flatMap(r => (r.options ? r.options.map(o => ({ ...o, action: 'answer', label: o.option, line: r.line })) : [r]));
  const marked = rows => buttons(rows).filter(b => b.recommended);
  const primary = rows => buttons(rows).filter(b => b.style === 'primary');
  // A proposal: Do now, Later (back to Planning) and Discard, whatever is recommended; the recommended one alone in brass.
  for (const [advice, action] of [['now', 'approve'], ['later', 'postpone'], ['discard', 'discard']]) {
    const rows = cardOutcomes({ kind: 'decision', advice }, t);
    assert.deepEqual(rows.map(r => r.action), ['approve', 'postpone', 'discard'], 'no Not now on a proposal: its Later says it all');
    assert.deepEqual([marked(rows).map(r => r.action), primary(rows).map(r => r.action)], [[action], [action]]);
    assert.equal(rows.find(r => r.action === 'postpone').label, 'Later');
    assert.match(rows.find(r => r.action === 'postpone').line, /Planning.*nothing is lost/);
  }
  assert.deepEqual(primary(cardOutcomes({ kind: 'decision' }, t)).map(r => r.action), ['approve'], 'with no recommendation, Do now is the main one');
  // A delivery: Approve, Discard and Not now; "Do not approve" points to Discard; with no verdict nothing is tagged.
  const delivery = { kind: 'merge', approve: true, url: 'https://github.com/ana/shop/pull/7' };
  assert.deepEqual(cardOutcomes(delivery, t).map(r => r.action), ['approve', 'discard', 'later']);
  assert.deepEqual(marked(cardOutcomes({ ...delivery, advice: 'discard' }, t)).map(r => r.action), ['discard']);
  assert.deepEqual([marked(cardOutcomes(delivery, t)).length, primary(cardOutcomes(delivery, t)).map(r => r.action)], [0, ['approve']]);
  assert.deepEqual(cardOutcomes({ ...delivery, seen: true }, t).map(r => r.action), ['approve', 'discard'], 'left for later already: no Not now again');
  assert.deepEqual(primary(cardOutcomes({ ...delivery, checksFailed: true }, t)), [], 'failed checks: Approve is not the main button');
  assert.deepEqual(cardOutcomes({ ...delivery, approve: false, hold: { retry: true } }, t).map(r => r.action), ['retry', 'discard', 'later']);
  // Work someone else reviews: no Approve, nothing to leave for later; Remind on GitHub (quiet, recommended only after a
  // week) and the owner's Close. A branch someone else reviews has no reminder.
  const theirs = { kind: 'merge', thirdParty: true, approve: false, url: 'https://github.com/team/site/pull/8', followUp: { overdue: false } };
  assert.deepEqual(cardOutcomes(theirs, t).map(r => [r.act ?? r.action, r.label, r.style]), [['remind', 'Remind on GitHub', 'secondary'], ['discard', 'Close', 'danger']]);
  assert.deepEqual(marked(cardOutcomes({ ...theirs, followUp: { overdue: true } }, t)).map(r => [r.act, r.style]), [['remind', 'primary']]);
  assert.deepEqual(cardOutcomes({ kind: 'merge', thirdParty: true, approve: false }, t).map(r => r.label), ['Discard']);
  assert.ok(!cardOutcomes(theirs, t).some(r => 'quiet' in r), 'the quiet mark stays inside');
  // A main-branch push and a cleanup: allowed once or refused, no Not now.
  assert.deepEqual(cardOutcomes({ kind: 'push' }, t).map(r => r.label), ['Allow push', 'Refuse']);
  assert.deepEqual(cardOutcomes({ kind: 'cleanup' }, t).map(r => r.label), ['Allow once', 'Refuse']);
  // A question: its options (the recommended one tagged), Close unanswered and Not now; a request of an agent in
  // charge, a rank and a restart have their own "no" among the options, each with its effect, and no Close.
  const question = { kind: 'question', question: 1, options: ['Monday', 'Friday'], recommend: 'Friday' };
  assert.deepEqual(marked(cardOutcomes(question, t)).map(b => b.label), ['Friday']);
  assert.deepEqual(buttons(cardOutcomes(question, t)).map(b => b.label), ['Monday', 'Friday', 'Close unanswered', 'Not now']);
  const request = { kind: 'question', question: 2, request: 9, options: ['Authorize', 'Wait', 'Refuse'], recommend: 'Wait' };
  const asked = cardOutcomes(request, t);
  assert.deepEqual([asked.map(r => r.label), marked(asked).map(r => r.label)], [['Authorize', 'Wait', 'Refuse', 'Not now'], ['Wait']]);
  assert.equal(new Set(asked.map(r => r.line)).size, 4, 'each of its options says its own effect');
  assert.deepEqual(cardOutcomes({ kind: 'question', question: 3, rank: { name: 'Ana' }, options: ['Approve', 'Keep as is'], recommend: 'Approve' }, t).map(r => r.line.slice(0, 10)), ["Ana's rank", 'The rank s', notNowLine(t).slice(0, 10)]);
  const restart = cardOutcomes({ kind: 'question', question: 4, restartYes: 'Restart', options: ['Restart', "Don't restart"], recommend: 'Restart' }, t);
  assert.deepEqual([restart.map(r => r.label), marked(restart).map(r => r.label)], [['Restart', "Don't restart", 'Not now'], ['Restart']]);
  // What the manager asks you to do, an action card's own buttons and a session's spare usage.
  assert.deepEqual(cardOutcomes({ kind: 'action', question: 5, options: ['Done'], later: true }, t).map(r => r.label), ['I did it', 'Not now', "Won't do it"]);
  const paused = cardOutcomes({ kind: 'action', action: 'paused', acts: ['resume', 'resume-past', 'cancel'], later: true }, t);
  assert.deepEqual([paused.map(r => r.act ?? r.action), primary(paused).map(r => r.act)], [['resume', 'resume-past', 'cancel', 'later'], ['resume']]);
  assert.deepEqual(cardOutcomes({ kind: 'action', action: 'spare', acts: ['spend'] }, t).map(r => r.act), ['spend', 'spare-later']);
  // A step's call: its options or I did it, and Not now.
  assert.deepEqual(buttons(callOutcomes({ options: ['Yes', 'No'], recommend: 'No' }, t)).map(b => [b.label, !!b.recommended]), [['Yes', false], ['No', true], ['Not now', false]]);
  assert.deepEqual(callOutcomes({}, t).map(r => r.label), ['I did it', 'Not now']);

  // The rule, on every kind: every recommendation has its button, marked alone; every button says what happens (but a
  // link that only opens a page); "Later" is only ever a proposal's, back to Planning, and Not now never says "Later".
  const every = [
    ...['now', 'later', 'discard', undefined].map(advice => ({ kind: 'decision', advice })),
    ...['approve', 'discard', null].map(advice => ({ ...delivery, advice })), { ...delivery, sessionPr: true, advice: 'approve' },
    { kind: 'merge', approve: true, advice: 'discard' }, { ...delivery, approve: false, hold: { retry: false }, advice: 'approve' }, { kind: 'merge', thirdParty: true },
    theirs, { ...theirs, followUp: { overdue: true } }, { ...delivery, approve: false, advice: null }, { ...delivery, sessionPr: true, approve: false, hold: { kind: 'conflict' }, advice: null },
    { kind: 'push' }, { kind: 'cleanup' }, question, request, { ...request, recommend: 'Authorize' }, { kind: 'action', question: 5, options: ['Done'], later: true },
    { kind: 'action', action: 'paused', acts: ['resume', 'resume-past', 'cancel'], later: true }, { kind: 'action', action: 'login', acts: ['sign-in', 'open'] },
    { kind: 'action', action: 'window-reset', acts: ['window-reset', 'open'], later: true }, { kind: 'action', action: 'manager-failing', acts: ['engineering', 'open'] },
  ];
  for (const c of every) {
    const rows = cardOutcomes(c, t);
    const why = JSON.stringify(c);
    assert.ok(marked(rows).length <= 1, `two recommended: ${why}`);
    const advised = recommendedAction(c);
    // A held merge has no Approve: its recommendation can't point there.
    if (advised && (advised !== 'approve' || c.approve !== false)) assert.deepEqual(marked(rows).map(b => b.action), [advised], `the recommendation has no button: ${why}`);
    if (c.recommend) assert.deepEqual(marked(rows).map(b => b.label), [c.recommend], `the recommended option is not marked: ${why}`);
    if (marked(rows).length) assert.deepEqual(primary(rows), marked(rows).filter(b => b.style), `another button looks recommended: ${why}`);
    // A card with no Approve never has one drawn, nor anything that approves; work someone else reviews has no Not now.
    if (c.kind === 'merge' && !c.approve) assert.ok(!rows.some(r => r.action === 'approve'), `an Approve on a card without one: ${why}`);
    if (c.thirdParty) assert.ok(!rows.some(r => ['approve', 'later', 'retry'].includes(r.action)) && !advised, `work someone else reviews asks the owner to decide: ${why}`);
    for (const b of buttons(rows)) {
      if (!['open', 'pull-request'].includes(b.act)) assert.ok(b.line, `a button with no line: ${b.label ?? b.act} of ${why}`);
      if (b.label === 'Later') assert.equal(b.action, 'postpone', `a "Later" that is not the board's: ${why}`);
    }
  }
  for (const c of [{}, { options: ['A', 'B'] }]) assert.ok(buttons(callOutcomes(c, t)).every(b => b.label !== 'Later' && b.line));

  // The app draws them (ui/app.js): no phone label turns Not now into "Later" any more.
  const app = appJs;
  assert.match(app, /outcomesHtml\(cardOutcomes\(c, t\)/);
  assert.match(app, /outcomesHtml\(callOutcomes\(c, t\)/);
  assert.doesNotMatch(app, /t\('Not now'\)\)\}<\/span><span class="short">\$\{esc\(t\('Later'\)\)|label\(t\('Not now'\), t\('Later'\)\)/);
});

test('Needs you: one list, its line and the place kept (ui/needs.js)', async () => {
  const { closedMeanwhile, kindIcon, kindOf, kindWord, needsLine, needsOrder, nextPlace, refOf, signsHtml } = await import('../ui/needs.js');
  const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
  const esc = x => String(x).replace(/</g, '&lt;');
  const merge = (id, more = {}) => ({ id, kind: 'merge', level: 'important', ...more });
  assert.deepEqual([merge('a'), merge('a', { sessionPr: true }), merge('a', { thirdParty: true }), { kind: 'decision' }, { kind: 'push' }].map(kindOf), ['delivery', 'session-pr', 'third-party', 'proposal', 'push']);
  // The urgent first, then by kind; a run's and a session's deliveries together, as they came; what is on hold apart.
  const { now, held } = needsOrder([
    { id: 'proposal', kind: 'decision', level: 'important' }, { id: 'question', kind: 'question', level: 'important' }, merge('run'), merge('session', { sessionPr: true }),
    merge('conflict', { hold: { kind: 'conflict' } }), { id: 'todo', kind: 'action', level: 'important' }, { id: 'push', kind: 'push', level: 'urgent' }, { id: 'paused', kind: 'action', level: 'urgent' },
  ]);
  assert.deepEqual(now.map(c => c.id), ['paused', 'push', 'todo', 'run', 'session', 'question', 'proposal']);
  assert.deepEqual(held.map(c => c.id), ['conflict']);
  for (const kind of ['call', 'permission', 'action', 'push', 'session-pr', 'delivery', 'question', 'proposal', 'third-party']) {
    assert.ok(kindWord(kind, t), `${kind} has its word`);
    assert.match(kindIcon(kind), /aria-hidden="true".*<path d="M/);
  }
  assert.equal(new Set(['call', 'action', 'session-pr', 'delivery', 'question', 'proposal'].map(k => kindIcon(k))).size, 6, 'each its own icon');
  assert.equal(kindIcon('delivery', true), kindIcon('session-pr', true), 'on hold, one mark');
  assert.equal(refOf({ kind: 'merge', url: 'https://github.com/a/b/pull/34' }), 'PR #34');
  assert.equal(refOf({ kind: 'decision', item: 7 }), '#7');
  assert.equal(refOf({ kind: 'question', item: 7 }), '');
  assert.equal(signsHtml([], esc), '');
  assert.equal(signsHtml([{ state: 'warn', text: 'Nobody <b>' }], esc), '<ul class="need-signs"><li data-state="warn">Nobody &lt;b></li></ul>');
  // The line: how many, how many urgent, and of each kind, in the list's order.
  assert.equal(needsLine([], { t, esc }), '');
  assert.match(needsLine([{ kind: 'question' }], { t, esc }), /^<strong>1 matter waits for you<\/strong>\s+<span class="needs-kinds">1 question</);
  const line = needsLine([{ kind: 'question' }, { kind: 'call', urgent: true }, { kind: 'call', urgent: true }, { kind: 'cleanup' }], { t, esc });
  assert.match(line, /4 matters wait for you.*2 of them urgent[\s\S]*2 calls · 1 cleanup · 1 question/);
  // A card that left: the next one takes its place, or the last when it was the last.
  assert.deepEqual(nextPlace({ card: 'b', before: ['a', 'b', 'c'], after: ['a', 'b'] }), { keep: 'b' });
  assert.deepEqual(nextPlace({ card: 'b', before: ['a', 'b', 'c'], after: ['a', 'c'] }), { next: 'c' });
  assert.deepEqual(nextPlace({ card: 'c', before: ['a', 'b', 'c'], after: ['a', 'b'] }), { next: 'b' });
  assert.deepEqual(nextPlace({ card: 'a', before: ['a'], after: [] }), { next: null });
  assert.deepEqual(closedMeanwhile(['question:1', 'question:2', 'question:3'], ['question:1'], new Set(['question:2'])), ['question:3']);
});

// ---------- Consulting a crew member in real time (src/consult.mjs) ----------

// A made-up installation: a project with a crew of its own (two "Ana"s, the shorter name first; an inactive member), another project.
const consultConfig = () => ({
  owner: 'Lia', language: 'en', agent_memory: false,
  projects: {
    acme: {
      name: 'Acme', about: 'A made-up shop.', notes: 'Prices in BRL.', lead: { name: 'Bruna (Lead)' },
      crew: {
        analyst: { agent: 'generalist', name: 'Sérgio', specialty: 'personal finance', model: 'claude-sonnet-5-5', effort: 'low', extra_instructions: 'Think in cash flow.' },
        ana: { agent: 'generalist', name: 'Ana' }, writer: { name: 'Ana Lúcia' }, idle: { agent: 'generalist', name: 'Otto', status: 'inactive' },
      },
    },
    other: { name: 'Other', crew: { rui: { agent: 'writer', name: 'Rui' } } },
  },
});

test('consulting the crew: who can be consulted, by name or key, and who is refused', () => {
  const config = consultConfig();
  const keyOf = asked => resolveMember(config, 'acme', asked).member?.key ?? null;
  const errorOf = (asked, self = null) => resolveMember(config, 'acme', asked, { self }).error ?? '';
  // by key, name, name without accents or case, first name when it is the only one, the general crew's roles
  assert.deepEqual(['analyst@acme', 'Sérgio', 'SERGIO', '@sergio', 'Ana Lúcia', 'ana lucia', 'Ana', 'lead@acme', 'Bruna', 'designer'].map(keyOf),
    ['analyst@acme', 'analyst@acme', 'analyst@acme', 'analyst@acme', 'writer@acme', 'writer@acme', 'ana@acme', 'lead@acme', 'lead@acme', 'designer']);
  assert.ok(resolveMember(config, 'acme', 'designer').member.general && !resolveMember(config, 'acme', 'Sérgio').member.general);
  // another project's member, the manager, someone unknown, the caller itself, an inactive member, no one
  assert.match(errorOf('rui@other'), /not in the crew of Acme/);
  assert.match(errorOf('Rui'), /No one in the crew of Acme is called "Rui"\. The crew: .*Sérgio \[analyst@acme\]/);
  assert.ok(!/Otto/.test(errorOf('Rui')), 'an inactive member offered');
  assert.match(errorOf('manager'), /No one in the crew/);
  assert.match(errorOf('Ana Lúcia', 'writer@acme'), /Ana Lúcia is you/);
  assert.match(errorOf('Otto'), /Otto is inactive/);
  assert.match(errorOf('  '), /Whom do you want to consult/);
  assert.ok(!consultable(config, 'acme').some(c => c.id === 'manager'));
  assert.deepEqual(consultable(config, 'nowhere'), []);
});

test("consulting the crew: the owner's \"@Name\" in a session, the longest name first, accents and case ignored", () => {
  const config = consultConfig();
  const of = text => {
    const m = mentionOf(config, 'acme', text);
    return m ? [m.member.key, m.question] : null;
  };
  assert.deepEqual(of('@Sérgio, is the price right?'), ['analyst@acme', 'is the price right?']);
  assert.deepEqual(of('  @sergio: and the rent?'), ['analyst@acme', 'and the rent?']);
  assert.deepEqual(of('@Ana Lúcia can you check the title?'), ['writer@acme', 'can you check the title?']);
  assert.deepEqual(of('@ANA LUCIA - hi'), ['writer@acme', 'hi']);
  assert.deepEqual(of('@Ana what now?'), ['ana@acme', 'what now?']);
  assert.deepEqual(of('@analyst@acme why?'), ['analyst@acme', 'why?']);
  // an unknown name, a name glued to more letters, nothing asked, no "@" first: a message like any other
  for (const text of ['@Nobody hello', '@Sérgiox hello', '@Sérgio', '@Sérgio  ,', 'hello @Sérgio, there', '', null]) assert.equal(of(text), null, String(text));
  assert.equal(mentionOf(config, 'nowhere', '@Sérgio hi'), null);
  // the app's Send reads a message the same way (ui/consults.js), from the crew the session gives it
  const crew = consultable(config, 'acme').map(c => ({ key: c.key, id: c.id, name: c.name, specialty: c.specialty }));
  for (const text of ['@Sérgio, is the price right?', '  @sergio: and the rent?', '@Ana Lúcia can you check the title?', '@ANA LUCIA - hi', '@Ana what now?', '@analyst@acme why?', '@Nobody hello', '@Sérgiox hello', '@Sérgio', 'hello @Sérgio, there']) {
    assert.equal(mentionTarget(crew, text)?.key ?? null, of(text)?.[0] ?? null, text);
  }
});

test("consulting the crew: what a live session's agent and a step are told, rendered whole", async () => {
  const config = consultConfig();
  const text = managerAddress(config, 's-unit', { project: 'acme', member: 'writer' });
  const consult = text.slice(text.indexOf('You can consult'));
  const cli = text.match(/`(\S+ \S+) chat say/)[1];
  const crew = consult.split('\n').slice(2);
  assert.equal(consult, [
    `You can consult another member of Acme's crew in real time: \`${cli} consult --from s-unit <member> "<question>"\` (it works from this folder), with your command tool's timeout at 600000 ms. It waits for the answer, usually a minute or two, and prints it. The member answers in one short turn, reading only (this folder, the project's documentation and the web), with its own instructions, memory and notes, and remembers what it already told you in this session. Use it for a view you lack (a specialist's judgment, a second opinion on a choice), not for routine questions you can settle by reading; one at a time, at most 10 an hour. Relay the answer to Lia naming who gave it ("Ana says: ..."). Lia may also call a member by name, starting a message with @ and its name: the answer shows in the app, and you get it with Lia's next message.`,
    'The crew you can consult (name [key]: specialty):',
    ...crew,
  ].join('\n'));
  assert.deepEqual(crew.map(l => /^- [^\n[]+ \[([^\]]+)\](?:: .+)?$/.exec(l)?.[1]), consultable(config, 'acme').filter(c => c.active && c.key !== 'writer@acme').map(c => c.key));
  assert.ok(consult.includes('- Sérgio [analyst@acme]: personal finance') && consult.includes('- Bruna (Lead) [lead@acme]') && !consult.includes('[writer@acme]') && !consult.includes('Otto'));
  // a session with no project is told nothing of it
  assert.ok(!/consult/.test(managerAddress(config, 's-unit')));
  // a step's crew rules: one line, without the step's own member; none in the final review
  const run = { id: 'r-unit', kind: 'task', project: 'acme', title: 'Price page', branch: 'b', steps: [{ agent: 'writer', part: 'Write it', status: 'pending' }], review: { agent: 'manager', part: 'Review', status: 'pending' } };
  const { promptParts } = await import('../src/runs.mjs');
  const prompt = args => promptParts({ run, previous: [], changes: '', traces: [], config, libraries: [], base: 'main', access: { addDirs: [], denied: [], docs: null }, built: null, agents: {}, project: config.projects.acme, ...args }).flatMap(p => p.lines).join('\n');
  const rule = prompt({ step: run.steps[0], finalReview: false }).split('\n').filter(l => l.includes(' consult <member> '));
  assert.equal(rule.length, 1);
  assert.match(rule[0], /^- To get a specialist's view from another member of this project's crew \(Bruna \(Lead\) \[lead@acme\], Sérgio \[analyst@acme\], Ana \[ana@acme\], Generalist \[generalist\].*\), run `\S+ \S+ consult <member> "<question>"` with the Bash tool's timeout at 600000 ms: .* at most 10 an hour\. Name who answered when you use it in your work or report\.$/);
  assert.ok(!rule[0].includes('[writer@acme]') && !rule[0].includes('Otto'));
  assert.ok(!prompt({ step: run.review, finalReview: true }).includes(' consult <member> '));
  assert.equal(consultRule(config, 'acme', 'cli', 'writer@acme'), rule[0].replace(/`\S+ \S+ consult/, '`cli consult'));
});

test("consulting the crew: the member's instructions and what its turn may do", async () => {
  const { claudeArgs } = await import('../src/claude.mjs');
  const config = consultConfig();
  const sergio = resolveMember(config, 'acme', 'Sérgio').member;
  const system = consultSystem(config, 'acme', sergio, { label: 'Ana Lúcia', kind: 'session' });
  assert.ok(system.startsWith(sergio.member.instructionParts[0].text.trim().slice(0, 40)), 'not its own instructions first');
  for (const part of ['Think in cash flow.', '## Your role here: consulted by another agent of Acme', 'Ana Lúcia is working with Lia on Acme and consults you, Sérgio (personal finance)',
    'in English', "the current folder (Lia's session folder)", 'You never edit, write, commit, run commands, queue work, propose board items, call Lia or consult anyone else',
    "other projects' files are out of reach", '## The project: Acme', 'A made-up shop.', '### Notes for the crew\n\nPrices in BRL.']) assert.ok(system.includes(part), part);
  assert.ok(consultSystem(config, 'acme', sergio, { label: 'X', kind: 'step' }).includes("the current folder (the run's working copy)"));
  // the team lead answers as itself, never with its lead's role
  const lead = resolveMember(config, 'acme', 'lead@acme').member;
  assert.ok(!consultSystem(config, 'acme', lead, { label: 'X', kind: 'session' }).includes('## Your role here: team lead of'));
  assert.ok(lead.member.instructionParts.some(p => p.key === 'lead-role'), 'the test lost its point: the lead has no lead-role part');

  const cwd = path.join(temp, 'consult-session');
  const otherClone = path.join(temp, 'other-clone');
  const caller = { kind: 'session', cwd };
  const cloneOf = p => (p === config.projects.other ? otherClone : null);
  const o = consultOptions(config, 'acme', sergio, caller, { account: { id: 'max' }, cloneOf });
  assert.deepEqual(o.tools, ['Read', 'Glob', 'Grep', 'WebSearch', 'WebFetch']);
  for (const tool of ['Edit', 'Write', 'Bash', 'Agent', 'Task', 'NotebookEdit']) assert.ok(o.disallowed.includes(tool), tool);
  assert.ok(o.disallowed.some(r => r.includes('other-clone')), 'another project\'s clone not refused');
  assert.deepEqual([o.dir, o.model, o.effort, o.maxMinutes, o.mcpServers, o.session.resume], [cwd, 'claude-sonnet-5-5', 'low', 5, {}, false]);
  const general = consultOptions(config, 'acme', resolveMember(config, 'acme', 'generalist').member, caller, { cloneOf });
  assert.deepEqual([general.model, general.effort], ['claude-opus-5-5', 'high']);
  // the conversation is resumed when the caller has one with this member, on the same account
  const resumed = c => consultOptions(config, 'acme', sergio, caller, { conversation: c, account: { id: 'max' }, cloneOf }).session;
  assert.deepEqual(resumed({ toolSession: 'conv-1', turns: 2, account: 'max' }), { id: 'conv-1', resume: true });
  for (const c of [{ toolSession: 'conv-1', turns: 0, account: 'max' }, { toolSession: 'conv-1', turns: 2, account: 'other' }, null]) {
    const s = resumed(c);
    assert.ok(!s.resume && s.id !== 'conv-1' && /^[0-9a-f-]{36}$/.test(s.id), JSON.stringify(c));
  }
  const args = claudeArgs({ ...o, session: resumed({ toolSession: 'conv-1', turns: 1, account: 'max' }) });
  const rest = flag => args.slice(args.indexOf(flag) + 1);
  assert.deepEqual([args[args.indexOf('--model') + 1], args[args.indexOf('--effort') + 1], args[args.indexOf('--resume') + 1]], ['claude-sonnet-5-5', 'low', 'conv-1']);
  assert.deepEqual(rest('--allowedTools'), o.tools);
  assert.ok(rest('--disallowedTools').includes('Bash') && rest('--disallowedTools').includes('Edit'));
});

test('consulting the crew: none while Chiefmate holds new work or the account cannot answer', () => {
  const account = { id: 'max', name: 'Max' };
  const session = { kind: 'session', account };
  const free = { pausing: () => false, out: () => null };
  assert.equal(holdReason(session, free), null);
  assert.match(holdReason(session, { ...free, pausing: () => true }), /Chiefmate is pausing/);
  assert.match(holdReason({ kind: 'session', account: null }, free), /No Claude account/);
  assert.match(holdReason({ kind: 'session', account: { id: 'x', name: 'x', missing: true } }, free), /No Claude account/);
  assert.match(holdReason(session, { ...free, out: () => ({ why: 'signed_out' }) }), /The Claude account Max has no one signed in/);
  assert.match(holdReason({ kind: 'session', account: { id: 'api', name: 'Api', api: {} } }, free), /API account/);
  // a step: the pause set in Usage, as its next step would wait for it
  const step = blocked => ({ kind: 'step', account, limitsConfig: {}, blocking: () => blocked });
  const limits = () => ({});
  assert.match(holdReason(step(true), { ...free, limits, usageOf: () => ({}) }), /at the pause set in Usage/);
  assert.equal(holdReason(step(false), { ...free, limits, usageOf: () => ({}) }), null);
});

test("consulting the crew: what the session's agent hears of the owner's, and a step's report", async () => {
  const at = '2026-12-04T10:00:00.000Z';
  const news = consultNewsText('Lia', [
    { at, agent: 'analyst@acme', name: 'Sérgio', question: 'Is it cheap?', status: 'done', answer: 'Yes, by 10%.' },
    { at, agent: 'ana@acme', name: 'Ana', question: 'A title?', status: 'failed', error: 'the session ended' },
  ]);
  assert.match(news, /^Since your previous turn, Lia consulted members of the crew directly, by name in the app \(Chiefmate ran it; you did not; Lia already read the answers\):\n- Lia asked Sérgio \[analyst@acme\] \([^)]+\): "Is it cheap\?"\n {2}Sérgio answered: "Yes, by 10%\."\n- Lia asked Ana \[ana@acme\]: "A title\?"; it could not answer \(the session ended\)\.$/);
  assert.equal(consultNewsText('Lia', []), '');
  const run = { consults: [{ step: 1, name: 'Sérgio', question: 'Q1', status: 'done', answer: 'A1' }, { step: 2, name: 'Ana', question: 'Q2', status: 'failed', error: 'timed out' }, { step: 1, name: 'Ana', question: 'Q3', status: 'running' }] };
  assert.equal(consultSection(run, 1), '\n\n---\n**Consultations of the crew during this step**\n- Sérgio was consulted: "Q1". Answer: "A1"\n- Ana was consulted: "Q3" (no answer: it did not end)');
  assert.equal(consultSection(run, 3), '');
  const c = await import('../src/consumption.mjs');
  assert.ok(c.PURPOSES.includes('consult'));
  assert.deepEqual((({ purpose, project, agent, caller }) => ({ purpose, project, agent, caller }))(c.spendEntry({ spend: { purpose: 'consult', project: 'acme', agent: 'analyst@acme', caller: 'writer@acme' }, result: {} })),
    { purpose: 'consult', project: 'acme', agent: 'analyst@acme', caller: 'writer@acme' });
});

test('consulting the crew, end to end with a made-up Claude Code: recorded, resumed, one at a time, capped, and the owner\'s "@Name"', () => {
  const data = path.join(temp, 'consult-data');
  const fake = path.join(temp, 'fake-consult-claude.mjs');
  const slow = path.join(temp, 'consult-slow');
  // It answers with what it was started with; while the "slow" file is there, it takes its time.
  writeFileSync(fake, [
    "import { existsSync } from 'node:fs';",
    "let input = '';",
    "process.stdin.on('data', d => (input += d)).on('end', () => {",
    '  const a = process.argv.slice(2);',
    "  const v = f => (a.includes(f) ? a[a.indexOf(f) + 1] : null);",
    "  const say = o => console.log(JSON.stringify(o));",
    "  const id = v('--resume') ?? v('--session-id');",
    "  const text = JSON.stringify({ model: v('--model'), effort: v('--effort'), resume: v('--resume'), args: a.join(' '), consult: process.env.CHIEFMATE_CONSULT ?? null, prompt: input });",
    "  const answer = () => {",
    "    say({ type: 'system', subtype: 'init', model: v('--model'), session_id: id });",
    "    say({ type: 'assistant', message: { id: 'm1', model: v('--model'), usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text }] } });",
    "    say({ type: 'result', subtype: 'success', num_turns: 1, result: text, total_cost_usd: 0, session_id: id, usage: { input_tokens: 10, output_tokens: 5 } });",
    '  };',
    `  if (existsSync(${JSON.stringify(slow)})) setTimeout(answer, 60_000); else answer();`,
    '});',
  ].join('\n'));
  const config = { ...consultConfig(), accounts: [{ id: 'max', name: 'Max', config_dir: path.join(temp, 'consult-account') }] };
  const mod = name => JSON.stringify(pathToFileURL(path.join(ROOT, 'src', name)).href);
  const code = `
    import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
    import path from 'node:path';
    import { cancelConsults, consulting, consultNow, consultSection, ownerMention, recordConsult, startConsult, waitConsult } from ${mod('consult.mjs')};
    import { readRun, saveRun } from ${mod('store.mjs')};
    import { readSession, sessionHistory, sessionTurnText } from ${mod('sessions.mjs')};
    import { readSpend } from ${mod('consumption.mjs')};
    import { DATA } from ${mod('util.mjs')};
    const config = ${JSON.stringify(config)};
    const out = {};
    const sessions = path.join(DATA, 'sessions');
    mkdirSync(sessions, { recursive: true });
    const open = (id, more = {}, history = []) => {
      const cwd = path.join(DATA, 'cwd-' + id);
      mkdirSync(cwd, { recursive: true });
      writeFileSync(path.join(sessions, id + '.json'), JSON.stringify({ id, name: 'Prices', project: 'acme', cwd, tool: 'claude', mode: 'app', account: 'max', ...more }));
      writeFileSync(path.join(sessions, id + '.jsonl'), history.map(e => JSON.stringify(e) + '\\n').join(''));
    };
    const error = async f => { try { await f(); return null; } catch (e) { return e.message; } };
    const from = session => ({ session });

    // Two questions to the same member: the second resumes the first's conversation.
    open('s-one', { member: 'writer', memberName: 'Ana Lúcia' });
    out.first = await consultNow({ from: from('s-one'), member: 'sergio', question: 'Is the price right?', config });
    out.kept1 = readSession('s-one').consults;
    out.second = await consultNow({ from: from('s-one'), member: 'Sérgio', question: 'And the rent?', config });
    out.kept2 = readSession('s-one').consults;
    out.history = sessionHistory('s-one').items.filter(e => e.kind === 'consult').map(e => [e.agent, e.status, e.by, e.question]);
    out.self = await error(() => consultNow({ from: from('s-one'), member: 'Ana Lúcia', question: 'Me?', config }));
    out.empty = await error(() => consultNow({ from: from('s-one'), member: 'Sérgio', question: '  ', config }));
    out.other = await error(() => consultNow({ from: from('s-one'), member: 'rui@other', question: 'Hi', config }));

    // The owner's "@Name": no turn of the agent; its next message carries the answer.
    out.notOne = await ownerMention('s-one', '@Nobody hello', { config });
    out.mention = (await ownerMention('s-one', '@sergio what about taxes?', { config })).consult;
    out.mentionEnd = await waitConsult(from('s-one'), out.mention.consult, 20000, config);
    out.news = readSession('s-one').consultNews?.length ?? 0;
    out.turn = sessionTurnText(config, readSession('s-one'), [{ id: 'm', text: 'Go on', at: new Date().toISOString() }]);

    // One at a time: the same question attaches, another waits; the session's end stops it.
    open('s-two');
    writeFileSync(${JSON.stringify(slow)}, '');
    const going = await startConsult({ from: from('s-two'), member: 'Ana', question: 'A title?', config });
    out.consulting = consulting('s-two');
    out.attached = (await startConsult({ from: from('s-two'), member: 'ana', question: 'A title?', config })).attached;
    out.busy = await error(() => startConsult({ from: from('s-two'), member: 'Sérgio', question: 'Other?', config }));
    out.running = readSession('s-two').consulting?.agent ?? null;
    out.cancelled = cancelConsults({ session: 's-two' });
    out.cancelledEnd = await going.promise;
    out.afterCancel = [consulting('s-two'), readSession('s-two').consulting ?? null];
    rmSync(${JSON.stringify(slow)});

    // At most 10 of the agent's own an hour; the owner's are not counted.
    const at = new Date().toISOString();
    const earlier = (n, by) => Array.from({ length: n }, (_, i) => ({ kind: 'consult', consult: by + i, agent: 'analyst@acme', status: 'running', by, at }));
    open('s-three', {}, [...earlier(9, 'agent'), ...earlier(5, 'owner'), { kind: 'consult', status: 'running', by: 'agent', at: '2020-01-01T00:00:00.000Z' }]);
    out.ninth = (await consultNow({ from: from('s-three'), member: 'Sérgio', question: 'Q', config })).status;
    out.capped = await error(() => consultNow({ from: from('s-three'), member: 'Sérgio', question: 'Q again', config }));
    out.ownerPasses = (await ownerMention('s-three', '@Sérgio still?', { config })) ? true : false;
    out.noProject = await error(() => consultNow({ from: from('s-none'), member: 'Sérgio', question: 'Q', config }));

    // A step's consultation: one row in the run, its conversation kept; ended after its run did, the run as saved since.
    const run = { id: 'r-unit', project: 'acme', title: 'Prices', status: 'running', steps: [{ agent: 'writer', status: 'running' }] };
    saveRun(run);
    const step = { kind: 'step', id: 'r-unit', step: 1, record: run, current: () => null };
    const asked = { consult: 'c-unit', at, agent: 'analyst@acme', name: 'Sérgio', question: 'Cheap?', status: 'running', by: 'agent' };
    recordConsult(step, asked, 'start');
    saveRun({ ...readRun('r-unit'), status: 'done' });
    recordConsult(step, { ...asked, at: new Date(Date.now() + 1000).toISOString(), status: 'done', answer: 'Yes.' }, 'end', { key: 'analyst@acme', conversation: { toolSession: 't-unit', turns: 1 } });
    const saved = readRun('r-unit');
    out.run = { status: saved.status, consults: saved.consults.map(c => [c.step, c.status, c.at === at, !!c.ended, c.answer]), kept: saved.consultSessions['analyst@acme'].toolSession, section: consultSection(saved, 1) };

    out.ledger = readSpend({ since: 0 }).filter(e => e.purpose === 'consult').map(e => [e.project, e.agent, e.caller]);
    console.log(JSON.stringify(out));
    process.exit();`;
  const env = { ...process.env, CHIEFMATE_DATA: data, CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: fake };
  const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env, encoding: 'utf8', windowsHide: true, timeout: 120_000 }).trim().split('\n').at(-1));
  const said = entry => JSON.parse(entry.answer);

  // the member's own model and effort, read-only tools, Chiefmate's mark, and the question as it reads it
  const first = said(out.first);
  assert.equal(out.first.status, 'done');
  assert.deepEqual([first.model, first.effort, first.resume, first.consult], ['claude-sonnet-5-5', 'low', null, '1']);
  assert.match(first.args, /--allowedTools Read Glob Grep WebSearch WebFetch$/);
  assert.match(first.args, /--disallowedTools Edit MultiEdit Write NotebookEdit Bash Agent Task TodoWrite /);
  assert.match(first.prompt, /^\[Ana Lúcia asks you, [^\]]+\]\n\nIs the price right\?$/);
  assert.equal(existsSync(path.join(data, 'consults', 'session_s-one--analyst@acme.jsonl.instructions.md')), true, 'its instructions file');
  assert.match(readFileSync(path.join(data, 'consults', 'session_s-one--analyst@acme.jsonl.instructions.md'), 'utf8'), /Think in cash flow\.[\s\S]*## Your role here: consulted by another agent of Acme/);
  // the conversation is kept and resumed
  assert.deepEqual([out.kept1['analyst@acme'].turns, out.kept1['analyst@acme'].account], [1, 'max']);
  assert.equal(said(out.second).resume, out.kept1['analyst@acme'].toolSession);
  assert.deepEqual([out.kept2['analyst@acme'].turns, out.kept2['analyst@acme'].toolSession], [2, out.kept1['analyst@acme'].toolSession]);
  assert.deepEqual(out.history.slice(0, 4), [
    ['analyst@acme', 'running', 'agent', 'Is the price right?'], ['analyst@acme', 'done', 'agent', 'Is the price right?'],
    ['analyst@acme', 'running', 'agent', 'And the rent?'], ['analyst@acme', 'done', 'agent', 'And the rent?'],
  ]);
  assert.match(out.self, /Ana Lúcia is you/);
  assert.match(out.empty, /Write the question for Sérgio/);
  assert.match(out.other, /not in the crew of Acme/);
  // the owner's "@Name"
  assert.equal(out.notOne, null);
  assert.deepEqual([out.mention.status, out.mention.by, out.mention.agent, out.mention.question], ['running', 'owner', 'analyst@acme', 'what about taxes?']);
  assert.equal(out.mentionEnd.status, 'done');
  assert.match(said(out.mentionEnd).prompt, /^\[Lia asks you directly, from the app \(in their session with Ana Lúcia\)/);
  assert.equal(out.news, 1);
  assert.match(out.turn, /Lia consulted members of the crew directly[\s\S]*Lia asked Sérgio \[analyst@acme\][^\n]*"what about taxes\?"\n {2}Sérgio answered: [\s\S]*Go on/);
  // one at a time, and the session's end
  assert.deepEqual([out.consulting, out.attached, out.running], [true, true, 'ana@acme']);
  assert.match(out.busy, /Ana is still answering a question of this conversation/);
  assert.equal(out.cancelled, true);
  assert.deepEqual([out.cancelledEnd.status, /session ended/.test(out.cancelledEnd.error)], ['failed', true]);
  assert.deepEqual(out.afterCancel, [false, null]);
  // the cap
  assert.equal(out.ninth, 'done');
  assert.match(out.capped, /You already consulted the crew 10 times in the last hour/);
  assert.equal(out.ownerPasses, true);
  assert.match(out.noProject, /Session not found/);
  // the ledger: each turn under "consult", with its project, member and caller
  assert.ok(out.ledger.length >= 4, JSON.stringify(out.ledger));
  assert.deepEqual(out.ledger[0], ['acme', 'analyst@acme', 'writer@acme']);
  // a step's, in its run and its report
  assert.deepEqual(out.run, { status: 'done', consults: [[1, 'done', true, true, 'Yes.']], kept: 't-unit', section: '\n\n---\n**Consultations of the crew during this step**\n- Sérgio was consulted: "Cheap?". Answer: "Yes."' });
});

test("a team lead runs on the leads' own base: short, without the manager's work, and never a crew member", () => {
  const config = {
    owner: 'Ana',
    crew: { manager: { extra_instructions: 'Notes for the manager.' }, lead: { extra_instructions: 'Notes for every lead.' } },
    projects: { shop: { name: 'Shop', lead: { name: 'Bia', extra_instructions: 'Notes for the lead of Shop.' } }, blog: { name: 'Blog' }, old: { name: 'Old', lead: { agent: 'manager' } } },
  };
  const agents = loadAgents(config);
  const lead = projectCrew(config, 'shop', agents).lead;
  assert.equal(lead.base, 'lead');
  assert.deepEqual(lead.instructionParts.map(p => p.source), ['agents/lead.md', 'crew.lead.extra_instructions', 'Chiefmate (src/config.mjs, projectLead)', 'projects.shop.lead.extra_instructions']);
  assert.ok(['Notes for every lead.', 'Notes for the lead of Shop.', 'team lead of the project Shop', 'Level 2', 'plan propose'].every(x => lead.instructions.includes(x)));
  // none of the manager's own work: its conversation with the owner, its commands, its installation's notes
  for (const x of ['## 1. Talking with Ana', 'ask-owner', 'merge <run id> --yes', 'Notes for the manager.', "not as Chiefmate's manager"]) assert.ok(!lead.instructions.includes(x), x);
  assert.ok(lead.instructions.length * 5 < agents.manager.instructions.length, `${lead.instructions.length} of ${agents.manager.instructions.length}`);
  // "agent": "manager" still gives the old base; either way the same model, effort, time and tools, never one that edits
  const old = projectCrew(config, 'old', agents).lead;
  assert.ok(old.base === 'manager' && old.instructions.includes('## 1. Talking with Ana') && !old.instructions.includes('Notes for every lead.'));
  assert.deepEqual([lead.model, lead.effort, lead.max_minutes, lead.tools, lead.disallowed], [old.model, old.effort, old.max_minutes, old.tools, old.disallowed]);
  // the leads' base is no agent: not in the crew, the roster, the takers of a plan, nor a base for an agent of the settings
  assert.ok(!Object.hasOwn(agents, 'lead') && !Object.hasOwn(projectCrew(config, 'blog', agents), 'lead'));
  assert.ok(!roster(config, agents).some(a => a.id === 'lead' || a.key === 'lead'));
  assert.ok(!Object.hasOwn(taskTakers(projectCrew(config, 'shop', agents)), 'lead'));
  assert.equal(explicitAgent({ ...config, agents: { rex: { base: 'lead', projects: ['blog'] } } }, 'rex', agents), null);
});

test("the radar's filters and orders work together, and a broken or old choice falls back to the default", () => {
  const now = Date.parse('2026-12-06T12:00:00Z');
  const day = n => new Date(now - n * 86400000).toISOString();
  const idea = (id, title, [potential, effort, risk], status, created, updated = created, summary = '') => ({ id, title, summary, scores: { potential, effort, risk }, status, created, updated });
  const ideas = [
    idea(1, 'Escola: agenda de provas', [5, 4, 3], 'new', day(2), day(2), 'Calendário para pais'),
    idea(2, 'Loja de discos usados', [3, 1, 1], 'studying', day(40), day(1)),
    idea(3, 'escola: Cantina online', [4, 2, 2], 'chosen', day(10)),
    idea(4, 'Clínica: fila virtual', [5, 2, 4], 'discarded', day(100)),
    idea(5, 'Bairro: feira de trocas e muito mais palavras aqui: fim', [2, 2, 2], 'new', day(5)),
  ];
  // the track is the title's short prefix before ":"; case and accents don't split it
  assert.deepEqual([trackOf('Escola: agenda'), trackOf('Sem prefixo'), trackOf('Um prefixo longo demais para trilha: x'), trackOf('Hora:minuto'), trackOf('#3: nada')], ['Escola', '', '', '', '']);
  assert.deepEqual(trackChoices(ideas), [{ track: 'Escola', count: 2 }, { track: 'Bairro', count: 1 }, { track: 'Clínica', count: 1 }, { track: NO_TRACK, count: 1 }]);
  assert.deepEqual(trackChoices([ideas[1]]), [], 'no track at all: no track filter');
  const f = changes => ({ ...readRadarFilters(null), ...changes });
  const ids = v => [v.cards.map(i => i.id), v.discarded.map(i => i.id)];
  // by default: every idea, the highest potential first, the discarded ones in their own list
  const all = radarView(ideas, f({}), now);
  assert.deepEqual([ids(all), all.shown, all.total, all.inUse], [[[1, 3, 2, 5], [4]], 5, 5, 0]);
  // the best bet: high potential, low effort and risk (2·P − E − R)
  assert.deepEqual([bestScore({ potential: 5, effort: 4, risk: 3 }), sortIdeas(ideas, 'best').map(i => i.id)], [3, [4, 3, 2, 1, 5]]);
  assert.deepEqual(['newest', 'updated', 'effort'].map(s => sortIdeas(ideas, s).map(i => i.id)), [[1, 5, 3, 2, 4], [2, 1, 5, 3, 4], [2, 4, 3, 5, 1]]);
  // filters together: potential 4 or more, effort up to 2, in the last 30 days: only #3
  assert.deepEqual(ids(radarView(ideas, f({ potential: 4, effort: 2, when: 'created:30' }), now)), [[3], []]);
  assert.deepEqual(ids(radarView(ideas, f({ when: 'updated:7', sort: 'updated' }), now)), [[2, 1, 5], []]);
  assert.deepEqual(ids(radarView(ideas, f({ track: 'ESCOLA' }), now)), [[1, 3], []]);
  assert.deepEqual(ids(radarView(ideas, f({ track: NO_TRACK }), now)), [[2], []]);
  // statuses: the discarded list only with no status picked or "discarded" picked
  assert.deepEqual(ids(radarView(ideas, f({ statuses: ['new'] }), now)), [[1, 5], []]);
  assert.deepEqual(ids(radarView(ideas, f({ statuses: ['discarded', 'chosen'], risk: 3 }), now)), [[3], []]);
  assert.deepEqual(ids(radarView(ideas, f({ statuses: ['discarded'] }), now)), [[], [4]]);
  // the search: every word, accents and case aside, in the title, the summary or the number
  assert.deepEqual(ids(radarView(ideas, f({ q: 'calendario PAIS' }), now)), [[1], []]);
  assert.deepEqual(ids(radarView(ideas, f({ q: '#2' }), now)), [[2], []]);
  const some = radarView(ideas, f({ q: 'escola', risk: 2, statuses: ['chosen'] }), now);
  assert.deepEqual([ids(some), some.shown, some.inUse], [[[3], []], 1, 3]);
  // a track gone from the radar is not a filter anymore
  const gone = radarView(ideas, f({ track: 'Padaria' }), now);
  assert.deepEqual([gone.shown, gone.inUse], [5, 0]);
  // what was kept in the browser: cleaned, never thrown
  assert.deepEqual(readRadarFilters('{broken'), { ...RADAR_DEFAULTS, statuses: [] });
  assert.deepEqual(readRadarFilters({ sort: 'x', potential: 9, effort: 2, when: 'ever', statuses: ['new', 'new', 3], q: 7, open: 'yes' }), { ...RADAR_DEFAULTS, statuses: ['new'], effort: 2 });
  assert.deepEqual(readRadarFilters(JSON.stringify({ sort: 'best', track: 'Escola', open: false })), { ...RADAR_DEFAULTS, statuses: [], sort: 'best', track: 'Escola', open: false });
  // clearing keeps the order and the panel
  assert.deepEqual(clearedFilters(f({ q: 'x', sort: 'newest', risk: 2, open: true, statuses: ['new'] })), { ...RADAR_DEFAULTS, statuses: [], sort: 'newest', open: true });
});

test('project sections: the setting is read and checked, the list is ordered by section, none set changes nothing', async () => {
  const { readSections, sectionsState } = await import('../src/sections.mjs');
  const config = { projects: { shop: {}, hobby: {}, garden: {}, piano: {} } };
  assert.deepEqual(readSections(config).list, []);
  assert.equal(sectionsState(config).state, null, 'no setting: nothing added to the state');
  const set = { ...config, project_sections: [
    { id: 'leisure', name: 'Leisure', projects: ['piano', 'ghost', 'hobby'] },
    { id: 'leisure', name: 'Again', projects: ['garden'] },
    { id: 'home', projects: ['hobby', 'garden'] },
    { id: 'Bad Id', projects: ['shop'] },
  ] };
  const read = readSections(set);
  assert.deepEqual(read.list, [{ id: 'leisure', name: 'Leisure', projects: ['piano', 'hobby'] }, { id: 'home', name: 'home', projects: ['garden'] }]);
  assert.deepEqual(read.of.get('hobby'), { id: 'leisure', name: 'Leisure', index: 0, at: 1 }, 'a project in two sections stays in the first');
  assert.equal(read.of.get('garden').id, 'home');
  assert.equal(read.of.has('shop'), false);
  assert.deepEqual(read.problems.map(p => p.code), ['unknown_project', 'repeated_section', 'in_two_sections', 'bad_id']);
  assert.equal(readSections({ ...config, project_sections: 'x' }).problems[0].code, 'not_a_list');
  assert.deepEqual(sectionsState(set).state.problems.map(p => typeof p.text), ['string', 'string', 'string', 'string']);

  const sec = (id, index, at) => ({ id, name: id, index, at });
  const list = [{ id: 'a', section: sec('x', 1, 0) }, { id: 'b' }, { id: 'c', section: sec('y', 0, 1) }, { id: 'd', section: sec('y', 0, 0) }, { id: 'e' }];
  const ids = l => l.map(p => p.id).join(' ');
  assert.equal(ids(bySection(list)), 'b e c d a');
  assert.equal(ids(bySection(list, { within: 'setting' })), 'b e d c a');
  const plain = list.filter(p => !p.section);
  assert.equal(bySection(plain), plain, 'no section: the same list');
  assert.deepEqual(sectionBlocks(list).map(b => [b.section?.id ?? null, ids(b.projects)]), [[null, 'b e'], ['y', 'c d'], ['x', 'a']]);
});

test('project sections in the app: the strip in blocks, More, the headings and the selects; none set draws as before', () => {
  const ui = {
    t: (text, values = {}) => text.replace(/\{(\w+):([^|}]*)\|([^}]*)\}/g, (_, k, one, other) => (values[k] === 1 ? one : other)).replace(/\{(\w+)\}/g, (_, k) => values[k]),
    esc: s => String(s).replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  };
  const home = { id: 'home', name: 'Home <and> leisure', index: 0, at: 0 };
  const p = (id, { section = null, count = 0, urgent = 0, at = 0 } = {}) => ({ id, needs: { count, urgent }, ...(section ? { section: { ...section, at } } : {}) });
  const tab = x => '<a data-tab-project="' + x.id + '"></a>';
  const sep = '<span class="pstrip-sep" aria-hidden="true"></span>';
  const label = '<span class="pstrip-section" title="Home &lt;and&gt; leisure">Home &lt;and&gt; leisure</span>';
  const bare = '<span class="pstrip-section" aria-hidden="true"></span>';

  // no section: what the strip always drew
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => p(id));
  assert.deepEqual(stripTabs({ focus: [a, b], queued: [c], current: [d] }, tab, ui), { html: tab(a) + tab(b) + sep + tab(c) + sep + tab(d), order: [] });
  assert.equal(stripTabs({ focus: [], queued: [c], current: [] }, tab, ui).html, noneHtml(ui.t, ui.esc) + sep + tab(c));

  // the projects with none first, then the section under its name, its focus and queued ones apart
  const g1 = p('g1', { section: home }), g2 = p('g2', { section: home, at: 1 });
  const plain = stripTabs({ focus: [g1, a], queued: [g2], current: [d] }, tab, ui);
  assert.deepEqual(plain, { html: tab(a) + sep + tab(d) + label + tab(g1) + sep + tab(g2), order: ['', 'home'] });
  // what needs the owner is never further than without the sections: its block comes first
  const asks = p('g1', { section: home, count: 1 });
  assert.deepEqual(stripTabs({ focus: [asks, a], queued: [g2], current: [] }, tab, ui), { html: label + tab(asks) + sep + tab(g2) + bare + tab(a), order: ['home', ''] });
  const hurry = p('a', { urgent: 1, count: 1 });
  assert.deepEqual(stripTabs({ focus: [hurry, asks], queued: [], current: [] }, tab, ui).order, ['', 'home'], 'the urgent block before the one that only asks');
  // while the owner reaches for a tab the blocks keep their places; a new one comes last
  assert.deepEqual(stripTabs({ focus: [asks, a], queued: [], current: [] }, tab, { ...ui, held: ['', 'home'] }).order, ['', 'home']);
  assert.deepEqual(stripTabs({ focus: [asks, a], queued: [], current: [] }, tab, { ...ui, held: ['home', 'gone'] }).order, ['home', '']);
  // a tab new since the last drawing comes after the blocks, so none moves while the owner reaches for one
  const fresh = p('n');
  const placed = new Set(['g1', 'a']);
  assert.deepEqual(stripTabs({ focus: [a], queued: [], current: [fresh, g1] }, tab, { ...ui, held: ['', 'home'], placed }).html, tab(a) + label + tab(g1) + bare + tab(fresh));
  assert.equal(stripTabs({ focus: [a], queued: [], current: [fresh] }, tab, { ...ui, held: [''], placed: new Set(['a']) }).html, stripTabs({ focus: [a], queued: [], current: [fresh] }, tab, ui).html, 'in the last block it stays there');
  // nothing in focus: the calm line first, as before
  assert.equal(stripTabs({ focus: [], queued: [c, g2], current: [] }, tab, ui).html, noneHtml(ui.t, ui.esc) + sep + tab(c) + label + tab(g2));

  // More: as always with no section; else the section's name over its rows
  const row = x => '<li>' + x.id + '</li>';
  assert.equal(moreRows([c, d], row, ui), '<li>c</li><li>d</li>');
  assert.equal(moreRows([g2, c, g1], row, ui), '<li>c</li><li class="pmore-section">Home &lt;and&gt; leisure</li><li>g2</li><li>g1</li>');

  // the Focus panel, the Projects page and Crew: blocks by section; none set, one block with the list itself
  const items = [{ id: 'x' }, { id: 'y' }];
  const none = groupBySection(items, () => null);
  assert.deepEqual(none, [{ section: null, items }]);
  assert.equal(none[0].items, items);
  const of = { g1: home, g2: { ...home, at: 1 }, w: { id: 'work', name: 'Work', index: 1, at: 0 } };
  const list = [{ id: 'g2' }, { id: 'w' }, { id: 'x' }, { id: 'g1' }];
  const blocks = (l, o) => groupBySection(l, i => of[i.id], o).map(({ section, items }) => [section?.id ?? null, items.map(i => i.id).join(' ')]);
  assert.deepEqual(blocks(list), [[null, 'x'], ['home', 'g1 g2'], ['work', 'w']], "the setting's order");
  assert.deepEqual(blocks(list, { within: 'list' }), [[null, 'x'], ['home', 'g2 g1'], ['work', 'w']], "the list's order inside a section (the largest first)");
  assert.equal(areaHead(home, 2, ui), '<h3 class="area-head" data-section="home"><span class="area-name">Home &lt;and&gt; leisure</span><span class="area-count">2 projects</span></h3>');
  assert.match(areaHead(home, 1, { ...ui, tag: 'span' }), /^<span [^]*>1 project<\/span><\/span>$/);

  // the selects: the projects with none as they are, each section in a group of its name
  const opts = [['g2', '<option>g2</option>'], ['x', '<option>x</option>'], ['g1', '<option>g1</option>']];
  assert.equal(optionGroups(opts, () => null, ui), '<option>g2</option><option>x</option><option>g1</option>');
  assert.equal(optionGroups(opts, id => of[id], ui), '<option>x</option><optgroup label="Home &lt;and&gt; leisure"><option>g1</option><option>g2</option></optgroup>');

  // phones: the Focus panel's line says the sections too
  assert.match(projectsLine({ projects: 6, working: 1, areas: [['Home', 4]] }, ui), /1 at work<\/span> · 4 in Home</);
});

test('parallel fronts in the app: the tag with who marked it, the waits, the menu, the files in common; no mark draws as before', () => {
  const ui = {
    t: (text, values = {}) => fill(text, values),
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  };
  const plain = { id: 'r1', title: 'Plain', project: 'shop', maxFronts: 2 };
  const owner = { id: 'r2', title: 'Urgent', project: 'shop', maxFronts: 2, front: { by: 'owner', at: 'x', reason: 'blocks <the> release' } };
  const manager = { id: 'r3', title: 'Side', project: 'shop', maxFronts: 2, front: { by: 'manager', at: 'x' } };
  const inCopy = { ...manager, id: 'r4', front: { by: 'manager', at: 'x', dir: 'D' } };

  // no mark: nothing new is drawn, and the line over the runs going on reads as before
  assert.equal(isFront(plain), false);
  assert.equal(frontTag(plain, ui), '');
  assert.equal(frontLine(plain, null, ui), '');
  assert.equal(runCountText([plain], 3, ui), '1 of at most 3 runs at once, one per project.');
  assert.equal(runCountText([plain, owner], 3, ui), '2 of at most 3 runs at once, one per project besides the parallel fronts.');

  // the tag says who marked it and why on hover, escaped
  assert.equal(frontTag(owner, ui), '<span class="tag front" title="marked by you · Why: blocks &lt;the&gt; release">Parallel front</span>');
  assert.equal(frontTag(manager, ui), '<span class="tag front" title="marked by the manager">Parallel front</span>');
  assert.match(frontLine(owner, null, ui), /^<span class="front-line"><span class="tag front"[^>]*>Parallel front<\/span><span class="front-who">marked by you · why: blocks &lt;the&gt; release<\/span><\/span>$/);
  assert.match(frontLine(manager, null, { ...ui, tag: 'div', withTag: false }), /^<div class="front-line"><span class="front-who">marked by the manager<\/span><\/div>$/);

  // why a marked run still waits for its project, and whether it may join it
  assert.equal(frontWaitWords({ ...owner, frontWait: { why: 'full', going: 2, max: 2 } }, ui), 'Its project already has 2 runs going on, its limit (max_fronts): it waits for one to end.');
  assert.match(frontWaitWords({ ...owner, frontWait: { why: 'off', going: 1, max: 1 } }, ui), /one run at a time \(max_fronts 1\)/);
  assert.match(frontLine({ ...owner, frontWait: { why: 'full', going: 1, max: 1 } }, null, ui), /<span class="queue-why">Its project already has 1 run going on/);
  assert.equal(joinsProject(owner, 1), true);
  assert.equal(joinsProject(owner, 2), false);
  assert.equal(joinsProject({ ...owner, frontWait: { why: 'off' } }, 0), false);
  assert.equal(joinsProject(plain, 0), false);

  // the files in common, from the state's fronts: a warning only
  const fronts = { runs: [{ id: 'r2', overlap: [{ id: 'g', title: 'Going', status: 'running', files: ['a.js', 'b.js', 'c.js', 'd.js', 'e.js', 'f.js'], count: 9 }] }], kept: [] };
  assert.equal(overlapWords(fronts.runs[0].overlap, ui), 'Files in common with “Going”: a.js, b.js, c.js, d.js, e.js and 4 more');
  assert.equal(overlapWords([{ title: 'Going', files: ['a.js'], count: 1 }], ui), 'Files in common with “Going”: a.js');
  assert.equal(overlapWords([], ui), '');
  assert.match(frontLine(owner, fronts, ui), /<span class="queue-why front-overlap">Files in common with “Going”: a\.js.*Only a warning: both go on/);

  // the menu: "Do now in parallel…" for a run not marked where its project allows it, the mark taken off before it starts
  const item = (action, label) => `[${action}:${label}]`;
  assert.equal(frontMenuItems(plain, item, ui), '[front-now:Do now in parallel…]');
  assert.equal(frontMenuItems({ ...plain, maxFronts: 1 }, item, ui), '');
  assert.equal(frontMenuItems(owner, item, ui), '[front-off:Take out of the parallel front]');
  assert.equal(frontMenuItems(inCopy, item, ui), '');

  // the confirmation says what it does and what it costs, with the files in common
  const text = frontNowText(owner, { busy: 1, overlap: fronts.runs[0].overlap, project: 'Shop', t: ui.t });
  assert.match(text, /^“Urgent” goes to the top of the queue and starts beside the run of Shop going on, in a copy of its own/);
  assert.match(text, /It uses more of the account/);
  assert.match(text, /Files in common with “Going”/);
  assert.match(frontNowText(owner, { project: 'Shop', t: ui.t }), /when another run of Shop starts meanwhile, it does not wait for it/);

  // the own copies kept, escaped, and what the queue's drawing looks at
  assert.equal(keptHtml([], ui), '');
  assert.match(keptHtml([{ id: 'k', title: 'A <b>', project: 'shop', dir: 'C:/w/.fronts/shop/k' }], { ...ui, projectName: () => 'Shop' }), /title="C:\/w\/\.fronts\/shop\/k">The parallel front “A &lt;b&gt;” \(Shop\) ended with work not committed/);
  assert.notEqual(frontsKey([plain, owner], fronts), frontsKey([plain, { ...owner, front: { by: 'manager' } }], fronts));
  assert.equal(frontsKey([plain], null), frontsKey([plain], null));
});

test("a step ended by an error of the API stops the run: never delivered as done; the usage limit and the agent's own errors don't", () => {
  // Claude Code's result with no connection (its own words, from a real call to a host that does not resolve)
  const offline = { type: 'result', subtype: 'success', is_error: true, api_error: 'connection_failed', result: "API Error: Can't reach the API server — check your internet or DNS (ENOTFOUND)" };
  assert.equal(apiErrorKind(offline), 'connection_failed');
  assert.equal(apiErrorKind({ ...offline, api_error: undefined }), 'api_error', 'the "API Error" message without its kind');
  assert.equal(apiErrorKind({ ...offline, api_error: undefined, result: 'Claude AI usage limit reached|1764370800' }), null);
  assert.equal(apiErrorKind({ type: 'result', subtype: 'error_during_execution', is_error: true }), null, 'an interrupted turn');
  assert.equal(apiErrorKind({ ...offline, is_error: false }), null, 'a result that ended well');

  // the step's call: Claude Code's kind, else a connection error in its words (another tool, or no result at all)
  assert.equal(stepApiError({ ok: false, apiError: 'connection_failed', error: 'Ended with an error (success).' }), 'connection_failed');
  assert.equal(stepApiError({ ok: false, error: 'Claude Code ended without a result (exit code 1). getaddrinfo ENOTFOUND api.example.com' }), 'network');
  assert.equal(stepApiError({ ok: false, error: 'Ended with an error (Grok). API Error: 503 Service Unavailable' }), 'network');
  assert.equal(stepApiError({ ok: false, error: 'Ended with an error (error_max_turns).' }), null, "the agent's own end");
  assert.equal(stepApiError({ ok: false, canceled: true, error: 'went over the time limit (60 min)' }), null);
  assert.equal(stepApiError({ ok: false, interrupted: true, apiError: 'connection_failed' }), null);
  assert.equal(stepApiError({ ok: true, apiError: 'connection_failed' }), null);

  // the run stops after a failed step only when the API ended it
  const failed = { agent: 'generalist', status: 'failed', apiError: 'connection_failed', error: "Ended with an error (success). API Error: Can't reach the API server (ENOTFOUND)" };
  const stop = stopAfterStep(failed, { name: 'Ana' });
  assert.equal(stop, "Ana stopped on an error of the AI service: the run stopped there and delivered nothing; resume it once the connection is back. Ended with an error (success). API Error: Can't reach the API server (ENOTFOUND)");
  assert.equal(stopAfterStep({ ...failed, apiError: undefined }), null, 'a crew step that failed for another reason still goes to the review');
  assert.equal(stopAfterStep({ ...failed, status: 'done' }), null);
  assert.equal(stopAfterStep({ ...failed, status: 'pending' }), null, 'a step paused by the usage limit');
  assert.ok(stopAfterStep({ ...failed, error: 'x'.repeat(2000) }).length < 500, 'the error is clipped');
  // the manager's final review that failed for any reason: the work never goes out without its verdict
  const review = { agent: 'manager', status: 'failed', error: 'went over the time limit (60 min)' };
  assert.equal(stopAfterStep(review, { finalReview: true }), "The manager's final review failed: nothing was delivered without its verdict; resume the run to review it again. went over the time limit (60 min)");
  assert.equal(stopAfterStep({ ...review, status: 'done' }, { finalReview: true }), null);
  assert.equal(stopAfterStep(review), null, "a crew member's step that failed is not the final review");
});
