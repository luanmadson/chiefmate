// A conflict repair carries real commits. Only Chiefmate writes Git metadata for a Codex step.
// Keep the approved source separate from the branch's last observed tip (which can move).
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { verdictIn } from './digest.mjs';
import { t } from './i18n.mjs';
import { finalStep } from './leads.mjs';
import { readRun, saveRun } from './store.mjs';
import { gitHalfway, localDeliveryClone, run as exec, sameRepository } from './workspace.mjs';

const oid = value => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value ?? '');
const historyError = () => new Error(t('Conflict repair stopped. Check the source branches, their history and the current base before trying again. Nothing was delivered.'));
const unresolved = () => new Error(t('Conflict repair stopped. Check the unresolved files in the working copy before resuming. Nothing was delivered.'));
const git = (dir, ...args) => exec('git', ['--no-replace-objects', ...args], dir, { maxMinutes: 3 });
async function output(dir, ...args) {
  const result = await git(dir, ...args);
  // The process log keeps only its tail. Never treat a partial list as complete.
  if (result.code !== 0 || result.output.length >= 20000) throw historyError();
  return result.output.trimEnd();
}

export const sourceHead = run => run.pullRequest ? run.mergeCheck?.head : run.deliveredCommit;

// A repair may itself need a repair after a later base change. An old, rejected or
// unverified repair must never start a series of replacements, even on an owner click.
export function canRepairAgain(run, heads) {
  if (!run.fixOf) return true;
  const proof = run.repair;
  return !!proof?.recommended && oid(proof.checked) && proof.checked === sourceHead(run) &&
    finalStep(run)?.repairHead === proof.checked && run.checks?.every(c => c.ok) &&
    proof.sources?.[0]?.id === run.fixOf &&
    (!heads || (heads.get(run.branch) === proof.checked &&
      proof.sources.every(s => heads.get(s.branch) === s.head)));
}

async function tips(dir, repository, branches) {
  const refs = branches.map(name => 'refs/heads/' + name);
  for (const ref of refs) await output(dir, 'check-ref-format', ref);
  const lines = await output(dir, 'ls-remote', '--heads', '--', repository, ...refs);
  const map = new Map(lines.split(/\r?\n/).map(line => line.split('\t')).map(([hash, ref]) => [ref, hash]));
  return refs.map(ref => map.get(ref));
}

// Resolve every link from the run records, never a path or revision supplied in a prompt.
// A working copy and an owner's local delivery clone can be different repositories.
async function sourcesOf(run, dir, config) {
  const project = config.projects[run.project];
  const local = project.deliver === 'local';
  const seen = new Set([run.id]);
  const sources = [];
  const prior = [];
  for (let id = run.fixOf; id;) {
    if (seen.has(id) || !/^[\w.-]+$/.test(id)) throw historyError();
    seen.add(id);
    const old = readRun(id);
    if (!old || old.id !== id || old.project !== run.project || old.status !== 'done' || old.merged || old.discarded ||
        !old.branch || old.branch === run.branch || old.branch === run.base || (old.base && old.base !== run.base) ||
        (local ? !localDeliveryClone(old, config) : !old.pullRequest) || !canRepairAgain(old)) throw historyError();
    if (old.fixOf) prior.push(old.repair.sources);
    sources.push({ id, branch: old.branch, head: sourceHead(old) });
    id = old.fixOf;
  }
  if (!sources.length || run.branch === run.base || (await output(dir, 'branch', '--show-current')) !== run.branch ||
      !sameRepository(await output(dir, 'remote', 'get-url', 'origin'), project.repository)) throw historyError();
  const repository = local ? project.local_clone : 'origin';
  const [base, ...heads] = await tips(dir, repository, [run.base, ...sources.map(s => s.branch)]);
  if (!oid(base) || (local && !sameRepository(project.local_clone, project.repository) &&
      (await tips(dir, 'origin', [run.base]))[0] !== base)) throw historyError();
  for (const [i, source] of sources.entries()) {
    if (!oid(heads[i]) || (source.head && source.head !== heads[i])) throw historyError();
    source.head = heads[i];
  }
  if (run.fixHead && run.fixHead !== sources[0].head) throw historyError();
  // A branch name may have been reused since an earlier repair. Require the
  // same chain each previous review saw, even if later checks updated its tips.
  for (const [i, expected] of [run.repair?.sources, ...prior].entries()) {
    if (expected && (expected.length !== sources.length - i || expected.some(({ id, branch, head }, j) =>
      id !== sources[i + j].id || branch !== sources[i + j].branch || head !== sources[i + j].head))) throw historyError();
  }
  return { base, sources, repository };
}

async function contains(dir, head, tip) {
  const result = await git(dir, 'merge-base', '--is-ancestor', head, tip);
  if (![0, 1].includes(result.code)) throw historyError();
  return result.code === 0;
}

async function unmergedFiles(dir) {
  const entries = await output(dir, 'ls-files', '--unmerged', '-z');
  const files = new Map();
  for (const entry of entries.split('\0').filter(Boolean)) {
    const match = /^100(?:644|755) [0-9a-f]+ ([123])\t(.+)$/s.exec(entry);
    if (!match) throw unresolved();
    const [, stage, file] = match;
    files.set(file, (files.get(file) ?? '') + stage);
  }
  if ([...files.values()].some(stages => !stages.endsWith('23'))) throw unresolved();
  return [...files.keys()];
}

// Only ordinary text conflicts with visible markers are eligible for automatic
// staging. A binary, a delete/modify or a symlink needs an explicit resolution.
function markers(dir, file) {
  let full = dir;
  for (const part of file.split('/')) {
    if (!part || part === '.' || part === '..') throw unresolved();
    full = path.join(full, part);
    if (lstatSync(full, { throwIfNoEntry: false })?.isSymbolicLink()) throw unresolved();
  }
  if (!lstatSync(full, { throwIfNoEntry: false })?.isFile()) throw unresolved();
  const bytes = readFileSync(full);
  if (bytes.includes(0)) throw unresolved();
  return bytes.toString('utf8').match(/^(?:<{7,}|>{7,}|\|{7,}|={7,})(?= |\r?$)/gm) ?? [];
}

// Only a fresh, clean run branch starts a merge. On resume, keep the same
// MERGE_HEAD and any edits. Never infer ancestry from matching file content.
export async function prepareRepair(run, dir, config, codex) {
  const { base, sources, repository } = await sourcesOf(run, dir, config);
  const source = sources[0];
  if (!run.repair) {
    run.repair = { sources };
    saveRun(run);
  }
  if (!codex) return;
  const tip = await output(dir, 'rev-parse', 'HEAD');
  let half = await gitHalfway(dir);
  if (!half) {
    await output(dir, 'fetch', '-q', '--no-tags', '--no-write-fetch-head', '--', repository, 'refs/heads/' + source.branch);
    if (await contains(dir, source.head, tip)) return;
    if (tip !== base || tip !== run.baseCommit || await output(dir, 'status', '--porcelain')) throw historyError();
    for (const parent of sources.slice(1)) {
      if (!await contains(dir, parent.head, source.head)) throw historyError();
    }
    const merge = await git(dir, '-c', 'rerere.enabled=false', 'merge', '--no-ff', '--no-commit', '--no-edit', source.head);
    half = await gitHalfway(dir);
    if (half) {
      run.halfway = half;
      saveRun(run);
    }
    if (merge.code !== 0 && !half?.files.length) throw historyError();
  }
  if (half?.operation !== 'merge' || await output(dir, 'rev-parse', 'MERGE_HEAD') !== source.head ||
      tip !== run.baseCommit) throw historyError();
  if (!run.repair.conflicts) {
    const files = await unmergedFiles(dir);
    for (const file of files) {
      const signs = markers(dir, file);
      if (!signs.some(s => s.startsWith('<')) || !signs.some(s => s.startsWith('>'))) throw unresolved();
    }
    run.repair.conflicts = files;
    saveRun(run);
  }
}

// Called only after a successful Codex worker turn. The normal commitPending
// concludes the real merge with both parents, including a tree identical to HEAD.
export async function stageRepair(run, dir) {
  const { sources, conflicts } = run.repair;
  if (!conflicts) return;
  if (await output(dir, 'branch', '--show-current') !== run.branch ||
      await output(dir, 'rev-parse', 'HEAD') !== run.baseCommit ||
      await output(dir, 'rev-parse', 'MERGE_HEAD') !== sources[0].head) throw historyError();
  for (const file of conflicts) if (markers(dir, file).length) throw unresolved();
  const left = await unmergedFiles(dir);
  if (left.some(file => !conflicts.includes(file))) throw unresolved();
  if (left.length) await output(dir, '--literal-pathspecs', 'add', '--', ...left);
}

// Check again after the review and checks, immediately before either kind of
// delivery. A new base or a changed source needs another look at the files.
export async function verifyRepair(run, dir, config, { delivery = false } = {}) {
  const { base, sources } = await sourcesOf(run, dir, config);
  const tip = await output(dir, 'rev-parse', 'HEAD');
  if (!run.repair || !oid(tip) || base !== run.baseCommit || await gitHalfway(dir) ||
      await output(dir, 'status', '--porcelain') || !await contains(dir, base, tip)) throw historyError();
  let descendant = tip;
  for (const source of sources) {
    if (!await contains(dir, source.head, descendant)) throw historyError();
    descendant = source.head;
  }
  // Also catch markers reintroduced during review or committed by another tool.
  const check = await git(dir, '-c', 'core.whitespace=-blank-at-eol,-blank-at-eof,-space-before-tab', 'diff', '--check', base, tip, '--');
  if (check.code !== 0) throw unresolved();
  if (!delivery) return;
  const review = finalStep(run);
  if (!review || review.repairHead !== tip || run.checks.some(c => !c.ok)) {
    throw new Error(t('Conflict repair stopped. Review this version and pass all checks before delivery.'));
  }
  const { verdictRecommendation } = await import('./decisions.mjs');
  const verdict = verdictIn(review.report);
  const forReviewer = config.projects[run.project].merge_by_owner === false;
  const advice = verdictRecommendation(verdict?.text ?? review.report, { forReviewer });
  if (advice.act === 'discard' || (forReviewer && advice.short === t('Not ready'))) {
    throw new Error(t('The review advised against this repair. Nothing was delivered.'));
  }
  const recommended = forReviewer ? [t('Ready to merge'), t('Ready, with caveats')].includes(advice.short) : advice.act === 'approve';
  Object.assign(run.repair, { checked: tip, recommended });
}
