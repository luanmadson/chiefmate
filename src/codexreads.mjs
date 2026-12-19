// Narrow reads for a Windows Codex step. The hook runs *before* the sandboxed command. Only these typed operations
// may use Chiefmate's own GitHub sign-in. Never pass a shell command, a working copy's remote or its git settings
// to a host process. Return data to the step through a short-lived file, never as executable text.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const NAME = /^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i;
const BRANCH = /^[a-z0-9_][a-z0-9_.\/-]{0,199}$/i;
const valid = (name, branch) => typeof name === 'string' && NAME.test(name) && !/\/\.+$/.test(name) &&
  typeof branch === 'string' && BRANCH.test(branch) && !branch.includes('..') && !branch.endsWith('/');

// Only a configured GitHub project. Local folders and other hosts get no read capability.
export function readProject(project, base) {
  const name = String(project?.repository ?? '').replace(/^https:\/\/github\.com\//i, '').replace(/\.git$/i, '');
  const branch = base || project?.main_branch || 'main';
  return valid(name, branch) ? { name, branch } : null;
}

// A documentation task can check which revision it describes. Only the base commit id, only for a project
// whose documentation lives here and whose name the task gives. No file, ref list, pull request or snapshot.
export function documentedRevisions(projectId, projects, texts) {
  const revisions = [];
  const task = texts.join('\n');
  for (const [id, project] of Object.entries(projects ?? {})) {
    if (id === projectId || project.sensitive || !String(project.docs ?? '').startsWith(projectId + '/')) continue;
    const mentioned = [id, project.name].some(name => name && new RegExp(
      '(?<![\\p{L}\\p{N}_-])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}_-])', 'iu').test(task));
    const repo = mentioned && readProject(project);
    if (repo) revisions.push(repo);
  }
  return revisions;
}

// A whole command only. Rebuild every argument, including the repository, from checked values. Substitution,
// redirection, pipelines, paging, templates, arbitrary endpoints and write operations never qualify.
export function projectRead(command, project) {
  if (typeof command !== 'string' || !project || !valid(project.name, project.branch)) return null;
  const line = command.trim();
  if (!/^[a-z0-9,:_.\-\/ \t]+$/i.test(line)) return null;
  const [program, action, ...args] = line.split(/[ \t]+/);
  if (/^git(?:\.exe)?$/i.test(program) && action === 'ls-remote') {
    const remote = args.shift()?.toLowerCase();
    const matches = p => valid(p?.name, p?.branch) && ['https://github.com/' + p.name.toLowerCase(), 'https://github.com/' + p.name.toLowerCase() + '.git'].includes(remote);
    const own = remote === 'origin' || matches(project);
    const repo = own ? project : project.revisions?.find(matches);
    if (!repo || args.length !== 1 || (args[0] !== 'refs/heads/' + repo.branch && !(own && args[0] === 'HEAD'))) return null;
    return { kind: action, name: repo.name, ref: args[0] };
  }
  if (/^git(?:\.exe)?$/i.test(program) && action === 'fetch') {
    if (args[0] === '--quiet' || args[0] === '-q') args.shift();
    if (args.length && args.shift() !== 'origin') return null;
    if (args.length && args.shift() !== project.branch) return null;
    return args.length ? null : { kind: 'fetch' };
  }
  if (!/^gh(?:\.exe)?$/i.test(program) || action !== 'pr') return null;
  const kind = args.shift();
  if (!['view', 'list'].includes(kind)) return null;
  const query = ['pr', kind];
  if (kind === 'view') {
    const number = args.shift();
    if (!/^[1-9]\d{0,9}$/.test(number ?? '')) return null;
    query.push(number);
  }
  const used = new Set();
  while (args.length) {
    const flag = args.shift();
    const value = args.shift();
    if (!value || used.has(flag)) return null;
    used.add(flag);
    if (flag === '--repo' || flag === '-R') {
      if (value.toLowerCase() !== project.name.toLowerCase()) return null;
    } else if (flag === '--json' && /^[a-zA-Z]+(?:,[a-zA-Z]+)*$/.test(value) && value.length < 500) query.push(flag, value);
    else if (kind === 'list' && flag === '--state' && ['open', 'closed', 'merged', 'all'].includes(value)) query.push(flag, value);
    else if (kind === 'list' && flag === '--limit' && /^([1-9]|[1-4]\d|50)$/.test(value)) query.push(flag, value);
    else return null;
  }
  if (!used.has('--json')) query.push('--json', 'number,title,state,url,baseRefName,headRefName,mergedAt' + (kind === 'view' ? ',body' : ''));
  return { kind, args: [...query, '--repo', project.name] };
}

const quote = value => "'" + value.replaceAll("'", "''") + "'";

// Only literal, standalone local reads in a Windows app session. Run Git inside
// the original sandbox. The host hook neither reads the checkout nor runs Git.
export function remoteRead(command) {
  if (typeof command !== 'string') return null;
  const line = command.trim().replace(/[ \t]+/g, ' ');
  if (line === 'git remote -v') return 'list';
  if (line === 'git remote get-url origin') return 'origin';
  return null;
}

export function remoteReadCommand(command) {
  const kind = remoteRead(command);
  return kind && 'node ' + quote(fileURLToPath(import.meta.url)) + ' ' + kind;
}

// Local URLs may contain a user, password, query string or private file path.
// Return only plain GitHub repository addresses. Never relay Git diagnostics.
export function remoteSummary(kind, exec = execFileSync) {
  const args = kind === 'list' ? ['remote', '-v'] : kind === 'origin' ? ['remote', 'get-url', 'origin'] : null;
  if (!args) throw new Error('Unknown local read.');
  const raw = exec('git', args, { encoding: 'utf8', windowsHide: true, timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'] });
  const url = value => /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(value)
    && !/(?:github_pat_|gh[pousr]_)/i.test(value) ? value : '[address hidden]';
  if (kind === 'origin') return url(raw.trim());
  return raw.split(/\r?\n/).filter(Boolean).map(line => {
    const match = /^(\S+)\s+(.+)\s+(\((?:fetch|push)\))$/.exec(line);
    if (!match) return '[remote hidden]';
    const name = ['origin', 'upstream'].includes(match[1]) ? match[1] : '[remote]';
    return name + '\t' + url(match[2]) + ' ' + match[3];
  }).join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    console.log(remoteSummary(process.argv[2]));
  } catch {
    console.error('Could not read the local Git destination.');
    process.exitCode = 1;
  }
}

export function readCommand(command, rules, rulesFile, exec = execFileSync) {
  const { project, reads } = rules;
  const request = projectRead(command, project);
  if (!request || !reads || rules.session) return null;
  const options = {
    cwd: ROOT, timeout: 18000, windowsHide: true, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(GIT_|GH_DEBUG$|GH_REPO$|GH_CONFIG_DIR$)/i.test(key))),
      GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never',
    },
  };
  const target = path.join(reads, randomUUID());
  if (request.kind === 'view' || request.kind === 'list') {
    const text = exec('gh', request.args, options);
    JSON.parse(text);
    writeFileSync(target, text, { flag: 'wx', mode: 0o600 });
    return 'Get-Content -LiteralPath ' + quote(target) + ' -Raw -Encoding UTF8';
  }
  // The step's .git stays read-only. Build a fresh, shallow bare repository in Chiefmate's private folder.
  // Only expose it once Git has exited. Never run host Git in a directory the step controls.
  const temp = mkdtempSync(path.join(path.dirname(rulesFile), 'fetch-'));
  const ref = 'refs/heads/' + project.branch;
  const url = 'https://github.com/' + (request.name ?? project.name) + '.git';
  const git = (...args) => exec('git', ['-c', 'http.sslBackend=openssl', '-c', 'http.sslVerify=true', '-c', 'core.hooksPath=NUL', ...args],
    { ...options, cwd: temp, timeout: args[0] === 'fetch' ? 105000 : 18000 });
  try {
    if (request.kind === 'ls-remote') {
      const line = git('ls-remote', '--exit-code', url, request.ref).trim();
      if (!/^[0-9a-f]{40,64}\t/i.test(line) || line.slice(line.indexOf('\t') + 1) !== request.ref) throw new Error('Invalid revision');
      return 'Write-Output ' + quote(line);
    }
    git('init', '--bare', '--quiet', '--template=', '--initial-branch=' + project.branch);
    git('fetch', '--no-tags', '--no-recurse-submodules', '--no-auto-maintenance', '--depth=1', url, ref + ':' + ref);
    const sha = git('rev-parse', '--verify', ref).trim();
    if (!/^[0-9a-f]{40,64}$/i.test(sha)) throw new Error('Invalid revision');
    renameSync(temp, target);
    return 'Write-Output ' + quote('Fetched ' + ref + ' at ' + sha + '. Read this temporary snapshot with git --git-dir="' + target + '" show HEAD:<path>. The working copy did not change.');
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}
