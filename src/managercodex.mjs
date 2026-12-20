// The manager gets a working directory of its own. Never give Codex write access to the installation,
// the manager's queue or the guard. Only its plain text notes go back, after the child closes.
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { codexEnv } from './accounts.mjs';
import { deniedCommands, deniedPaths } from './codexguard.mjs';
import { boxesOf } from './messagebox.mjs';
import { protectedFolders } from './owner.mjs';
import { checkGuard, codexEnvironment, codexHome, codexWindowsSandbox, runTool, signedIn, toolAvailable, windowsToolAdvice } from './tools.mjs';
import { DATA, ensureDir, ROOT, writeJson } from './util.mjs';
import { t } from './i18n.mjs';

const manager = path.join(DATA, 'manager');
const work = path.join(manager, 'codex-work');
const notes = path.join(manager, 'notes.md');
const scratch = path.join(work, 'notes.md');

function replaceNotes(file, text) {
  const tmp = path.join(path.dirname(file), randomUUID() + '.tmp');
  writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 });
  renameSync(tmp, file);
}

function readNotes(file) {
  if (!existsSync(file)) return null;
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024) throw new Error('Invalid manager notes file.');
  return readFileSync(file, 'utf8');
}

// Only repeat a timed-out preflight, before any turn, grant or note copy. Both probes must pass together.
async function managerGuard(file, env, summary, canRetry) {
  const report = (attempt, result) => console.error('Manager guard:', new Date().toISOString(),
    summary ? 'summary' : 'answer', { attempt, ...result });
  const first = await checkGuard(file, env, { summary });
  if (first.ok) return true;
  report(1, first);
  if (summary || ![first.probe, first.read].every(x => x === 'ok' || x === 'timeout') || !canRetry()) return false;
  const second = await checkGuard(file, env);
  report(2, second);
  return second.ok;
}

// The caller checks readiness before taking any messages out of the queue permanently.
export async function prepareCodexManager(config, account, disallowed, { summary = false, answerId = randomUUID(), canRetry = () => true } = {}) {
  if (!account?.codex || account.codex.standby || !toolAvailable(config, 'codex') || !(await signedIn('codex'))) {
    throw new Error(t('Codex is unavailable for the manager. Check its settings and sign-in.'));
  }
  const home = account.configDir || codexHome();
  const windows = codexWindowsSandbox(home);
  const guardFile = path.join(ensureDir(manager), summary ? 'codex-summary.guard.json' : 'codex.guard.json');
  const paths = [...protectedFolders(), ...deniedPaths(disallowed), home, path.join(ROOT, 'config'), guardFile];
  writeJson(guardFile, { paths, commands: deniedCommands(disallowed), summary });
  if (!(await managerGuard(guardFile, codexEnvironment(codexEnv(account)), summary, canRetry))) {
    throw new Error(t("Chiefmate's guard for Codex did not respond. The manager did not start."));
  }
  ensureDir(work);
  if (!lstatSync(work).isDirectory()) throw new Error('Invalid manager working directory.');
  let initial = summary ? null : readNotes(notes);
  if (!summary) replaceNotes(scratch, initial ?? '');
  const cli = path.join(ROOT, 'src', 'cli.mjs').replaceAll('\\', '/');
  const instructions = summary
    ? 'Write only the requested handoff. Use no tools, commands or file changes.'
    : [
      'You are the Chiefmate manager. Use the Chiefmate CLI for operations and keep all existing approval rules.',
      'Your working directory is private scratch space. The installation at ' + ROOT + ' is read-only.',
      'Where the instructions say node src/cli.mjs, use node "' + cli + '" with the same arguments.',
      'Use notes.md in this folder for data/manager/notes.md. Chiefmate saves those notes after the turn.',
      'Use the CLI for reminders, decisions, project memory, agent lessons and recorded expenses. Leave the underlying records to Chiefmate.',
      'Read GitHub pull request status only with node "' + cli + '" pr-status <project> [number]. Omit the number to list open pull requests. A missing result gives no permission to act.',
      'Use only the Chiefmate message-box commands for external messages. If delivery is uncertain, check the log and ask the owner before sending again.',
      'Never publish directly, commit, start subagents or read credentials. Report any action the sandbox refuses.',
      windowsToolAdvice(windows),
    ].join('\n');
  return {
    dir: work, guardFile, windows, manager: true, readOnly: summary, instructions,
    boxAnswer: !summary && boxesOf(config).length ? answerId : null,
    env: { ...codexEnv(account), CHIEFMATE_MANAGER: '1', CHIEFMATE_PORT: String(process.env.CHIEFMATE_PORT || config.port || 4747) },
    saveNotes() {
      if (summary) return;
      if (!lstatSync(work).isDirectory()) throw new Error('Invalid manager working directory.');
      const updated = readNotes(scratch);
      if (updated === null || updated === (initial ?? '')) return;
      if (readNotes(notes) !== initial) throw new Error('Manager notes changed during the answer.');
      replaceNotes(notes, updated);
      initial = updated;
    },
  };
}

// A normal manager turn may ask its own local server to change records. Every child gets a different
// random value, never the owner's key. A summary gets no grant, even when resuming the same thread.
const activeTurns = new Set();
// A separate temporary grant permits only the fixed project status lookup.
const prTurns = new Set();
export const activePrTurn = value => typeof value === 'string' && prTurns.has(value);
// A record grant cannot invoke an external command. The box grant is separate and expires with the turn.
// Only the non-secret id of the originating message stays the same across continuations of this answer.
const boxTurns = new Map();
export const managerBoxAnswer = value => boxTurns.get(value) ?? null;
export const activeManagerTurn = value => typeof value === 'string' && activeTurns.has(value);

export function runCodexManager(prepared, options) {
  const turn = prepared.readOnly ? null : randomUUID();
  const boxTurn = turn && prepared.boxAnswer ? randomUUID() : null;
  const prTurn = turn ? randomUUID() : null;
  const env = { ...prepared.env, CHIEFMATE_PR_TURN: prTurn ?? undefined, CHIEFMATE_MANAGER_TURN: turn ?? undefined, CHIEFMATE_BOX_TURN: boxTurn ?? undefined };
  const run = runTool('codex', { ...options, ...prepared, env });
  if (turn) activeTurns.add(turn);
  if (prTurn) prTurns.add(prTurn);
  if (boxTurn) boxTurns.set(boxTurn, prepared.boxAnswer);
  const promise = run.promise.then(result => {
    // Only tool errors indicate a limit. A successful answer can quote the same words.
    if (!result.ok && !result.interrupted && !result.canceled &&
        /usage.limit.reached|(?:hit|reached|exceeded) (?:your |the )?(?:codex )?usage limit/i.test(result.error ?? '')) {
      result.limit = { text: result.error, rejected: true };
    }
    try {
      prepared.saveNotes();
    } catch (error) {
      console.error('Manager notes:', error.message);
      result.notesFailed = true;
    }
    return result;
  });
  return { ...run, promise: promise.finally(() => {
    activeTurns.delete(turn);
    prTurns.delete(prTurn);
    boxTurns.delete(boxTurn);
  }) };
}
