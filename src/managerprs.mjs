// A fixed GitHub read for a manager turn. No shell, caller-supplied repository, free text or change to a delivery.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { githubRepo } from './pushes.mjs';
import { ROOT } from './util.mjs';

const execute = promisify(execFile);
const LIMIT = 20;
const FIELDS = 'number,url,state,headRefOid,isDraft,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup';

async function readGithub(args) {
  const stand = process.env.CHIEFMATE_SMOKE && process.env.CHIEFMATE_GH;
  if ((process.env.CHIEFMATE_SMOKE || process.env.CHIEFMATE_TEST) && !stand) throw new Error('No test reader.');
  const { stdout } = await execute(stand ? process.execPath : 'gh', stand ? [stand, ...args] : args, {
    cwd: ROOT, windowsHide: true, timeout: 15_000, maxBuffer: 2 * 1024 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: '1', CHIEFMATE_PR_TURN: undefined, CHIEFMATE_MANAGER_TURN: undefined, CHIEFMATE_BOX_TURN: undefined },
  });
  return JSON.parse(stdout);
}

// Unknown results never count as passing. A check name, annotation or target URL can contain arbitrary text.
function checksOf(rows) {
  if (!Array.isArray(rows)) return null;
  const counts = { total: rows.length, passed: 0, failed: 0, pending: 0, skipped: 0, unknown: 0 };
  for (const row of rows) {
    const result = row?.conclusion || row?.state || row?.status;
    if (result === 'SUCCESS') counts.passed++;
    else if (['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'STALE'].includes(result)) counts.failed++;
    else if (['PENDING', 'QUEUED', 'IN_PROGRESS', 'EXPECTED', 'WAITING', 'REQUESTED'].includes(result)) counts.pending++;
    else if (['NEUTRAL', 'SKIPPED'].includes(result)) counts.skipped++;
    else counts.unknown++;
  }
  return counts;
}

function facts(row, repo, number) {
  if (!Number.isSafeInteger(row?.number) || row.number < 1 || (number && row.number !== Number(number)) ||
      row.url?.toLowerCase() !== 'https://github.com/' + repo + '/pull/' + row.number ||
      !['OPEN', 'MERGED', 'CLOSED'].includes(row.state) || (!number && row.state !== 'OPEN') ||
      typeof row.headRefOid !== 'string' || !/^[0-9a-f]{40}$/i.test(row.headRefOid)) throw new Error('Unexpected pull request.');
  return {
    number: row.number, state: row.state, head: row.headRefOid, draft: typeof row.isDraft === 'boolean' ? row.isDraft : null,
    mergeable: ['MERGEABLE', 'CONFLICTING'].includes(row.mergeable) ? row.mergeable : 'UNKNOWN',
    mergeState: ['BEHIND', 'BLOCKED', 'CLEAN', 'DIRTY', 'DRAFT', 'HAS_HOOKS', 'UNSTABLE'].includes(row.mergeStateStatus) ? row.mergeStateStatus : 'UNKNOWN',
    review: ['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED'].includes(row.reviewDecision) ? row.reviewDecision : null,
    checks: checksOf(row.statusCheckRollup),
  };
}

export async function managerPrStatus(body, config, read = readGithub) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !['project', 'number'].includes(k)) ||
      typeof body.project !== 'string' || !Object.hasOwn(config.projects ?? {}, body.project) ||
      (body.number !== undefined && (typeof body.number !== 'string' || !/^[1-9]\d{0,9}$/.test(body.number)))) {
    throw new Error('Expected a configured project and an optional pull request number.');
  }
  const { project, number } = body;
  const settings = config.projects[project];
  const source = settings?.repository;
  const repo = typeof source === 'string' && /^(?:(?:https:\/\/|ssh:\/\/git@)github\.com\/|git@github\.com:)?[\w-]+\/[\w.-]+\/?$/i.test(source)
    ? githubRepo(settings) : null;
  if (!repo || !/^[a-z0-9][a-z0-9-]*\/[\w.-]+$/.test(repo) || ['.', '..'].includes(repo.split('/')[1])) {
    throw new Error('This project has no GitHub repository.');
  }
  const action = number ? ['view', number] : ['list', '--state', 'open', '--limit', String(LIMIT + 1)];
  try {
    const response = await read(['pr', ...action, '--repo', 'github.com/' + repo, '--json', FIELDS]);
    const rows = number ? [response] : response;
    if (!Array.isArray(rows)) throw new Error('Invalid list.');
    return { project, repository: repo, checked: new Date().toISOString(), truncated: rows.length > LIMIT,
      pulls: rows.slice(0, LIMIT).map(row => facts(row, repo, number)) };
  } catch {
    // Never relay the command, authentication diagnostics, response text or a stale result.
    throw new Error('GitHub status unavailable. The pull request state is unconfirmed. No changes were made.');
  }
}
