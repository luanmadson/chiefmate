// External maintenance is coordinated by the running server. A claim never
// grants approval, queues a run, touches a worktree or changes permissions.
import { createHash } from 'node:crypto';
import { formatDateTime, t } from './i18n.mjs';

const STAGES = ['investigating', 'implementing', 'testing', 'reviewing', 'installing', 'recording', 'waiting'];
const IDLE = 30 * 60_000;
const hash = text => createHash('sha256').update(text).digest('hex');
const identity = /^(codex|claude)-[a-f0-9]{16}$/;

// Only the public label goes on the board. The CLI sends a derived value
// to localhost, never the actual thread ID or an account credential.
export function claimSession(env = process.env) {
  const thread = env.CODEX_THREAD_ID || env.CODEX_SESSION_ID;
  const tool = thread ? 'codex' : 'claude';
  const seed = thread || env.CHIEFMATE_CONTROL_SESSION || env.CLAUDE_CODE_SESSION_ID;
  if (!seed || seed.length < 16) throw new Error('No unique session ID. Open a new external control session.');
  const proof = hash('chiefmate:maintenance:' + tool + ':' + seed);
  return { tool, proof };
}

export function sessionLabel({ tool, proof }) {
  if (!['codex', 'claude'].includes(tool) || typeof proof !== 'string' || !/^[a-f0-9]{64}$/.test(proof)) {
    throw new Error(t('A valid external session is required.'));
  }
  return tool + '-' + hash(proof).slice(0, 16);
}

export const idleClaim = (claim, at = Date.now()) => at - Date.parse(claim.updated) >= IDLE;
export const claimable = item => item.project === 'chiefmate' && item.status === 'todo' && !item.run && !item.archived && !item.discarded_at;

export function checkUnclaimed(item) {
  if (item?.claim) throw new Error(t('Item #{id} is reserved by {session} since {at}. Do not start another copy.', {
    id: item.id, session: item.claim.session, at: formatDateTime(item.claim.started),
  }));
}

function text(value, max) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) {
    throw new Error(t('Give a single line of up to {max} characters.', { max }));
  }
  return value.trim();
}

// Directory names are labels only. Never accept a path, resolve it or
// expose a machine's full paths in the planning view.
function folder(value) {
  const name = text(value, 120);
  if (/[\\/:*?"<>|]/.test(name) || /^\.+$/.test(name)) throw new Error(t('Give just the worktree folder name.'));
  return name;
}

const stale = () => new Error(t('This reservation changed. Check the current session before continuing.'));
const start = (session, number, at) => ({ session, number, started: at, updated: at, stage: 'investigating', steps: [{ at, stage: 'investigating' }] });

// One entry per holder. Its number changes even when a former holder
// returns. A retry of a successful claim reads the same entry. A late
// update, release or finish can never affect a successor.
export function applyClaim(item, body, at = new Date().toISOString()) {
  const { action, number } = body;
  const current = item.claim;
  const next = (item.claimHistory?.length ?? 0) + 1;
  const owner = action === 'free' || action === 'transfer';
  const session = owner ? null : sessionLabel(body);
  if (action === 'claim') {
    if (current?.session === session && current.number === number) return false;
    checkUnclaimed(item);
    if (!claimable(item)) throw new Error(t('Only an open Chiefmate to-do without a run can be reserved.'));
    if (number !== next) throw stale();
    item.claim = start(session, next, at);
  } else {
    if (!current || current.number !== number || (owner ? body.updated !== current.updated : current.session !== session)) throw stale();
    if (action === 'progress') {
      at = new Date(Math.max(Date.parse(at), Date.parse(current.updated) + 1)).toISOString();
      const previous = current.steps.at(-1);
      if (body.stage !== undefined) {
        if (!STAGES.includes(body.stage)) throw new Error(t('Unknown maintenance stage.'));
        current.stage = body.stage;
      }
      if (body.worktree !== undefined) current.worktree = folder(body.worktree);
      if (previous.stage !== current.stage || previous.worktree !== current.worktree || body.note !== undefined) {
        const step = { at, stage: current.stage, worktree: current.worktree };
        if (body.note !== undefined) step.note = text(body.note, 400);
        current.steps.push(step);
      }
      current.updated = at;
    } else {
      if (!['finish', 'release', 'free', 'transfer'].includes(action)) throw new Error(t('Unknown maintenance action.'));
      if (action === 'transfer' && (typeof body.target !== 'string' || !identity.test(body.target) || body.target === current.session)) {
        throw new Error(t('Enter a different session ID from the receiving terminal.'));
      }
      const entry = { ...current, ended: at, action };
      if (owner) entry.by = 'owner';
      if (body.note !== undefined) entry.note = text(body.note, 400);
      if (action === 'transfer') entry.target = body.target;
      if (action === 'finish') {
        item.status = 'done';
        entry.result = item.pr ?? null;
      }
      (item.claimHistory ??= []).push(entry);
      if (action === 'transfer') item.claim = start(body.target, next + 1, at);
      else delete item.claim;
    }
  }
  item.updated = at;
  return true;
}
