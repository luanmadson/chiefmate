// A Work now command run by Codex inside its own Windows sandbox. The
// server only builds the instruction, never runs Git against an agent's
// remote or grants a new writable root.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const oid = s => /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s);
const safeBranch = s => typeof s === 'string' && !/^HEAD$/i.test(s) && /^[a-z0-9_][a-z0-9_./-]{0,199}$/i.test(s)
  && !s.includes('..') && !s.includes('//') && !/[./]$|\.lock$|\/\./i.test(s);
const github = url => /^https:\/\/github\.com\/[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(url) && !/\/\.+$|github_pat_|gh[pousr]_/i.test(url);
const script = fileURLToPath(import.meta.url);
const commandFor = base => "node '" + script.split(path.sep).join('/').replaceAll("'", "''") + "' " + base;

// These projects use a local folder as the crew's source. The work session
// sees the owner's checkout, whose origin can still be a GitHub repository.
export function liveGitRule(project, tool, platform = process.platform) {
  if (platform !== 'win32' || tool !== 'codex' || project?.deliver !== 'local' || typeof project.local_clone !== 'string' ||
      !path.isAbsolute(project.local_clone) || typeof project.repository !== 'string' ||
      !path.isAbsolute(project.repository) || path.relative(project.local_clone, project.repository) !== '' ||
      path.relative(project.local_clone, path.dirname(path.dirname(script))) === '') return '';
  const base = project.main_branch || 'main';
  if (!safeBranch(base) || base === 'current') return '';
  const command = commandFor(base);
  return [
    '## Opening Git check for this Windows work session',
    'At the start, run the following standalone command in this checkout, in place of generic instructions to fetch first. Repeat before relying on a previous reading.',
    command,
    'It compares the checked-out commit and local base with the live GitHub tips. It only tries to refresh stale remote-tracking references. Report the result in one line, including pending edits and any commits ahead or behind. checkoutVsBase compares HEAD with the remote base. Behind with zero ahead means the remote base already contains HEAD. If the remote commit is unavailable locally, warn that the copy may be behind. If unverified, say so. Never treat cached tracking refs as current on failure.',
    'If tracking is stale, a revision is unavailable, the base has unpublished commits, or pending is true or unknown, warn the owner. Do not retry a refused write, ask for a card, pull or switch branches. Never overwrite local work or publish it. All separate checkout and approval rules still apply.',
  ].join('\n');
}

function localGit(args) {
  return execFileSync('git', ['--no-optional-locks', '--no-lazy-fetch', '--no-replace-objects', ...args], {
    cwd: process.cwd(), windowsHide: true, timeout: 12000, maxBuffer: 4 * 1024 * 1024,
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
  }).trim();
}

function compare(git, local, remote) {
  if (!local) return { state: 'missing-local' };
  if (!remote) return { state: 'missing-remote' };
  if (local === remote) return { state: 'same', ahead: 0, behind: 0 };
  const have = git(['cat-file', '-t', remote]);
  if (have !== 'commit') return { state: 'remote-commit-unavailable' };
  if (git(['rev-parse', '--is-shallow-repository']) !== 'false') return { state: 'unverified' };
  const counts = git(['rev-list', '--left-right', '--count', local + '...' + remote]);
  if (!/^\d+\s+\d+$/.test(counts)) return { state: 'unverified' };
  const [ahead, behind] = counts.split(/\s+/).map(Number);
  return { state: behind ? ahead ? 'diverged' : 'behind' : 'ahead', ahead, behind };
}

/** No file names, addresses, command output or Git diagnostics leave this
 * helper. A failed refresh cannot turn into a successful freshness claim. */
export function liveGitCheck(base, run = localGit) {
  const unknown = { state: 'unverified' };
  if (!safeBranch(base) || base === 'current') return unknown;
  const git = args => {
    try { return run(args); } catch { return null; }
  };
  const ref = name => {
    const sha = git(['rev-parse', '--verify', '--quiet', name + '^{commit}']);
    return oid(sha) ? sha : null;
  };
  const head = ref('HEAD');
  const current = git(['symbolic-ref', '--quiet', '--short', 'HEAD']);
  const status = git(['status', '--porcelain=v1', '-z', '--untracked-files=normal', '--ignore-submodules=none']);
  const pending = status == null ? null : !!status;
  if (!head || !github(git(['remote', 'get-url', 'origin']))) return { ...unknown, pending };
  const names = [base];
  if (current && current !== base && safeBranch(current)) names.push(current);
  const remote = git(['ls-remote', '--refs', '--heads', 'origin', ...names.map(n => 'refs/heads/' + n)]);
  if (remote == null) return { ...unknown, pending };
  const tips = new Map();
  for (const line of remote.split(/\r?\n/).filter(Boolean)) {
    const [sha, name] = line.split(/\s+/);
    if (!oid(sha) || !name?.startsWith('refs/heads/') || !names.includes(name.slice(11)) || tips.has(name.slice(11))) return { ...unknown, pending };
    tips.set(name.slice(11), sha);
  }
  const tracking = name => ref('refs/remotes/origin/' + name);
  const stale = names.filter(n => tips.has(n) && tracking(n) !== tips.get(n));
  // An explicit refmap excludes all other configured fetch destinations.
  // Never touch local branches, the index, tags, FETCH_HEAD or other copies.
  if (stale.length) git(['fetch', '--no-write-fetch-head', '--no-tags', '--no-prune', '--no-recurse-submodules',
    '--no-auto-maintenance', '--refmap=', 'origin', ...stale.map(n => 'refs/heads/' + n + ':refs/remotes/origin/' + n)]);
  if (ref('HEAD') !== head || git(['symbolic-ref', '--quiet', '--short', 'HEAD']) !== current) return { ...unknown, pending };
  const describe = (name, sha) => {
    const tip = tips.get(name);
    return { ...compare(git, sha, tip), tracking: tip ? tracking(name) === tip ? 'current' : 'stale' : 'unverified' };
  };
  const localBase = ref('refs/heads/' + base);
  return {
    pending, base: describe(base, localBase),
    checkoutVsBase: compare(git, head, tips.get(base)),
    checkoutVsOrigin: current ? names.includes(current) ? describe(current, head) : unknown : { state: 'detached' },
  };
}

/** Only a short, known result from the standalone command reaches the app. */
export function liveGitResult(command, output, failed = false) {
  const base = command.split(' ').at(-1);
  // Codex can render the single quotes of a PowerShell command as shell
  // escapes. Match only the complete command, never execute display text.
  if (!safeBranch(base) || command.replaceAll(`'"'"'`, "'") !== commandFor(base)) return null;
  if (failed) return 'unknown';
  try {
    const result = JSON.parse(output);
    const states = [result.base, result.checkoutVsBase, result.checkoutVsOrigin];
    if (states.some(x => x?.behind > 0 || x?.state === 'remote-commit-unavailable')) return 'behind';
    if (states.some(x => x?.tracking === 'stale')) return 'stale';
    if (typeof result.pending !== 'boolean' || !['same', 'ahead'].includes(result.checkoutVsBase?.state) ||
        !['same', 'ahead'].includes(result.base?.state) ||
        !['same', 'ahead', 'detached', 'missing-remote'].includes(result.checkoutVsOrigin?.state)) return 'unknown';
    return 'current';
  } catch {
    return 'unknown';
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const result = liveGitCheck(process.argv[2]);
  console.log(JSON.stringify(result));
  if (result.state === 'unverified') process.exitCode = 1;
}
