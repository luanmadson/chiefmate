// The owner's cleanup through the manager, each change allowed once on its card (src/decisions.mjs): archive one of the
// owner's GitHub repositories, make it private or delete it, or move one of the owner's local folders to the Windows
// Recycle Bin. The manager asks with "cli.mjs repo-archive|repo-private|repo-delete <account>/<name>" or "cli.mjs
// folder-trash <folder>": a request here and a card that shows what changes. Once the owner allows it (that change of
// that repository or folder, once, within GRANT_MINUTES), the same command does it. Making a repository public is never
// one of them, and the guard refuses these changes made any other way (gh, GitHub's API, a deletion in a shell).
// GitHub's command line (gh) and git are run from here for src/decisions.mjs too, with gh's stand-in in the smoke test.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { GRANT_MINUTES, readPushes, repoOf, samePath } from './guard.mjs';
import { formatDateTime, formatNumber, t } from './i18n.mjs';
import { protectedFolders, refuseWhileLocked } from './lockdown.mjs';
import { notify } from './notify.mjs';
import { clip, DATA, ensureDir, now, ROOT, writeJson } from './util.mjs';

const runCommand = (file, args, { env, timeout = 120_000 } = {}) => {
  const r = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout, ...(env ? { env } : {}) });
  return { ok: r.status === 0, out: String(r.stdout ?? '').trim(), err: String(r.stderr || r.error?.message || '').trim() };
};
/** git in a folder: { ok, out, err }. */
export const gitIn = (dir, ...args) => runCommand('git', ['-C', dir, ...args]);
/** GitHub's command line; in the smoke test, a stand-in (CHIEFMATE_GH, a .mjs run with this Node.js). */
export function gh(...args) {
  const stand = process.env.CHIEFMATE_SMOKE && process.env.CHIEFMATE_GH;
  return stand ? runCommand(process.execPath, [stand, ...args]) : runCommand('gh', args);
}

// Each change: its command and its approval level (2: the owner approves it; 3: never without the owner).
export const CLEANUPS = {
  archive: { command: 'repo-archive', level: 2 },
  private: { command: 'repo-private', level: 2 },
  delete: { command: 'repo-delete', level: 3 },
  trash: { command: 'folder-trash', level: 3 },
};
// What each change is while the emergency lockdown refuses it.
const LOCKED = {
  archive: () => t('archiving a repository'), private: () => t('making a repository private'),
  delete: () => t('deleting a repository'), trash: () => t('moving a folder to the Recycle Bin'),
};

export const cleanupFile = () => path.join(ensureDir(path.join(DATA, 'manager')), 'cleanup.json');
const OPEN_FOR = 24 * 3600_000; // a request not answered in a day leaves the cards
const KEEP = 100;
// A folder in a command line, as bash and PowerShell both read it as it is: in single quotes (no "$" expanded), unless it has one.
const quoted = p => (p.includes("'") ? `"${p}"` : `'${p}'`);
/** The command that asks for a change, and makes it once allowed. */
export const cleanupCommand = r => `node src/cli.mjs ${CLEANUPS[r.action].command} ${r.action === 'trash' ? quoted(r.dir.replaceAll('\\', '/')) : r.repo}`;

/** 820 KB, 1.5 MB, 2.3 GB. */
export function formatSize(bytes) {
  const kb = (bytes ?? 0) / 1024;
  if (kb < 1024) return `${formatNumber(Math.ceil(kb))} KB`;
  const mb = kb / 1024;
  return mb < 1024 ? `${formatNumber(Math.round(mb * 10) / 10)} MB` : `${formatNumber(Math.round((mb / 1024) * 10) / 10)} GB`;
}

// ---------- A repository of the owner's ----------

const REPO_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/;

/** How the owner lets gh delete repositories, once, for the manager to tell them: Chiefmate keeps no secret for it. */
export const deleteScopeHelp = login => `GitHub's login on this computer (gh, account ${login ?? '?'}) may not delete repositories: it lacks that permission (the "delete_repo" scope). Tell the owner how to grant it, once: in a terminal on this computer, run "gh auth refresh -h github.com -s delete_repo" and confirm in the browser that opens. The permission stays with gh's own login on GitHub; Chiefmate keeps no token or password.`;

/** The account gh is signed in to and its token's scopes (null when GitHub doesn't list them: a token of another kind). */
function ghAccount() {
  const r = gh('api', '-i', 'user');
  if (!r.ok) return { problem: `GitHub's command line (gh) is not signed in, or GitHub did not answer: ${r.err || r.out}` };
  const at = r.out.search(/\r?\n\r?\n/);
  let login = null;
  try {
    login = JSON.parse(at < 0 ? '' : r.out.slice(at).trim()).login ?? null;
  } catch {
    // no account in the answer: refused below
  }
  if (!login) return { problem: 'GitHub did not say which account gh is signed in to.' };
  const scopes = /^x-oauth-scopes:[ \t]*(.*)$/im.exec(at < 0 ? r.out : r.out.slice(0, at));
  return { login, scopes: scopes ? scopes[1].split(',').map(s => s.trim()).filter(Boolean) : null };
}

/** Chiefmate's own repository, the one it updates from (its folder's "origin"): never changed from here. */
function ownRepo(root = ROOT) {
  const url = gitIn(root, 'remote', 'get-url', 'origin');
  return url.ok && url.out ? repoOf(url.out) : null;
}

/** The projects of the settings that use the repository, by name. */
const projectsOf = (config, repo) => Object.entries(config?.projects ?? {})
  .filter(([, p]) => typeof p?.repository === 'string' && repoOf(p.repository) === repo.toLowerCase()).map(([id, p]) => p.name ?? id);

/**
 * A repository as its card shows it, checked now for the change ("archive", "private" or "delete"): { repo, login,
 * visibility, archived, fork, stars, forks, watchers, issues, pushed, size, branch, description, url, pages, projects },
 * or { problem }: not "<account>/<name>", not in the account gh is signed in to, Chiefmate's own, not found, already
 * archived or private, or (to delete it) gh's login without the permission to delete repositories.
 */
export function repoTargetFacts(action, target, { config = loadConfig(), root = ROOT } = {}) {
  const repo = String(target ?? '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/(\.git)?\/?$/i, '');
  if (!REPO_NAME.test(repo) || /\/\.+$/.test(repo)) return { problem: `"${String(target ?? '')}" is not a repository: give it as <account>/<name>.` };
  const account = ghAccount();
  if (account.problem) return account;
  const own = ownRepo(root);
  const refused = n => (n.split('/')[0].toLowerCase() !== account.login.toLowerCase()
    ? `${n} is not in the owner's account (${account.login}, the one gh is signed in to): Chiefmate changes only the owner's own repositories.`
    : own === n.toLowerCase() ? `${n} is Chiefmate's own repository, which it updates from: Chiefmate never archives, hides or deletes it.` : null);
  if (refused(repo)) return { problem: refused(repo) };
  const seen = gh('api', `repos/${repo}`);
  if (!seen.ok) return { problem: /\b404\b|not found/i.test(seen.err) ? `${repo} was not found on GitHub.` : `Could not read ${repo} on GitHub: ${seen.err || seen.out}` };
  let r;
  try {
    r = JSON.parse(seen.out);
  } catch {
    return { problem: `GitHub's answer about ${repo} could not be read.` };
  }
  const name = r.full_name ?? repo;
  // A renamed or transferred repository answers under its new name (GitHub redirects the old one): checked again as that.
  if (refused(name)) return { problem: `${repo} is now ${name}. ${refused(name)}` };
  if (r.permissions?.admin === false) return { problem: `The account ${account.login} is not an admin of ${repo}, so it can't change it.` };
  const facts = {
    repo: name, login: account.login, visibility: r.visibility ?? (r.private ? 'private' : 'public'), archived: !!r.archived, fork: !!r.fork,
    stars: r.stargazers_count ?? 0, forks: r.forks_count ?? 0, watchers: r.subscribers_count ?? 0, issues: r.open_issues_count ?? 0,
    pushed: r.pushed_at ?? null, size: (r.size ?? 0) * 1024, branch: r.default_branch ?? null, description: clip(r.description ?? '', 300),
    url: r.html_url ?? `https://github.com/${name}`, pages: !!r.has_pages, projects: projectsOf(config, name),
  };
  if (action === 'archive' && facts.archived) return { problem: `${name} is already archived.` };
  if (action === 'private' && facts.visibility !== 'public') return { problem: `${name} is already ${facts.visibility}.` };
  if (action === 'delete' && account.scopes && !account.scopes.includes('delete_repo')) {
    return { problem: `${deleteScopeHelp(account.login)} Nothing was asked: once it is granted, run this command again.` };
  }
  return facts;
}

// ---------- A folder of the owner's ----------

const low = s => (process.platform === 'win32' ? s.toLowerCase() : s);
/** Whether "inner" is "outer" or inside it (on Windows, whatever the case). */
const inside = (inner, outer) => {
  const rel = path.relative(low(path.resolve(outer)), low(path.resolve(inner)));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
const near = (a, b) => inside(a, b) || inside(b, a);
const asDir = x => (typeof x === 'string' && path.isAbsolute(x.trim()) ? path.resolve(x.trim()) : null);
// A path as it really is: no junction, link or short name on the way.
const real = p => {
  try {
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};

/**
 * Why a folder may never go to the Recycle Bin from here, or null: not a full path, missing, not a folder, a link, a
 * whole drive, the home folder or OneDrive's or a folder right in them, Chiefmate's own folder (its data, the crew's
 * working copies), inside it or holding it, a system or program folder, a protected one, or one a project of the
 * settings uses (its clone, its folders, its docs). The paths compared are the real ones.
 */
export function folderProblem(dir, { home = os.homedir(), root = ROOT, config = loadConfig(), data = DATA, env = process.env } = {}) {
  const given = String(dir ?? '').trim();
  if (!given || !path.isAbsolute(given)) return `Give the folder's full path ("${given}" is not one).`;
  let stat;
  try {
    stat = lstatSync(given);
  } catch {
    return `${given} does not exist.`;
  }
  if (stat.isSymbolicLink()) return `${given} is a link (or a junction) to another place: give the folder itself.`;
  if (!stat.isDirectory()) return `${given} is not a folder.`;
  const p = real(given);
  const homeDir = real(home);
  // OneDrive's folder counts as a home folder: Documents and Desktop may live right in it.
  const homes = [homeDir, ...[env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial].map(asDir).filter(Boolean).map(real)];
  if (samePath(path.parse(p).root, p)) return `${p} is a whole drive: never.`;
  if (homes.some(h => inside(h, p))) return `${p} is the home folder or OneDrive's, or holds one: never.`;
  if (homes.some(h => samePath(path.dirname(p), h))) return `${p} is one of the folders right in the home folder or in OneDrive (Documents, Desktop, Downloads...): never.`;
  if (near(p, real(root))) return `${p} is Chiefmate's own folder (with its data and the crew's working copies), inside it or holding it: never.`;
  const system = [env.SystemRoot, env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData, path.join(homeDir, 'AppData')].map(asDir).filter(Boolean);
  if (system.some(s => near(p, real(s)))) return `${p} is a system or program folder, inside one or holding one: never.`;
  if (protectedFolders(config, data).some(s => near(p, real(s)))) return `${p} is one of Chiefmate's protected folders, inside one or holding one: never.`;
  for (const [id, project] of Object.entries(config?.projects ?? {})) {
    const used = [project?.local_clone, ...[project?.local_dirs ?? []].flat(), project?.docs, project?.repository].map(asDir).filter(Boolean);
    if (used.some(u => near(p, real(u)))) return `${p} is used by the project ${id} in Chiefmate's settings (its clone, its folders or its docs): take it out of the project's settings first.`;
  }
  return null;
}

const SIZE_ENTRIES_MAX = 200_000; // entries looked at to weigh a folder; past it, its size is "at least"

/**
 * A folder's size: { size (bytes), files, folders, partial (some of it could not be read, or there was too much) }. A
 * link counts as one entry among the files: it is neither followed nor weighed.
 */
export function folderSize(dir) {
  let size = 0;
  let files = 0;
  let folders = 0;
  let partial = false;
  const stack = [dir];
  while (stack.length) {
    const d = stack.pop();
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      partial = true;
      continue;
    }
    for (const e of entries) {
      if (files + folders >= SIZE_ENTRIES_MAX) return { size, files, folders, partial: true };
      const full = path.join(d, e.name);
      if (e.isDirectory() && !e.isSymbolicLink()) {
        folders++;
        stack.push(full);
        continue;
      }
      files++;
      try {
        if (e.isFile()) size += lstatSync(full).size;
      } catch {
        partial = true;
      }
    }
  }
  return { size, files, folders, partial };
}

const lines = text => String(text ?? '').split('\n').map(l => l.trimEnd()).filter(Boolean);

/**
 * What a folder holds in git that is only here: { top, isTop, head, changes, changed (up to 10) } and, for a
 * repository's top folder, { remotes, unpushed (commits on no remote), stashes }. null when it is in no git repository;
 * { unreadable } when git can't read the one it is.
 */
function gitState(dir) {
  const top = gitIn(dir, 'rev-parse', '--show-toplevel');
  if (!top.ok) return existsSync(path.join(dir, '.git')) ? { unreadable: clip(top.err || 'git could not read it', 200) } : null;
  const changed = lines(gitIn(dir, 'status', '--porcelain', '--', '.').out);
  const state = {
    top: path.resolve(top.out), isTop: samePath(top.out, dir), head: gitIn(dir, 'rev-parse', '-q', '--verify', 'HEAD').out || null,
    changes: changed.length, changed: changed.slice(0, 10).map(l => l.slice(3)),
  };
  if (!state.isTop) return state;
  return {
    ...state, remotes: lines(gitIn(dir, 'remote').out),
    unpushed: Number(gitIn(dir, 'rev-list', '--count', '--branches', '--not', '--remotes').out) || 0, stashes: lines(gitIn(dir, 'stash', 'list').out).length,
  };
}

const NESTED_MAX = 20;
/** The git repositories inside a folder that is in none, up to two levels down (at most NESTED_MAX), each with its state. */
function nestedRepos(dir) {
  const found = [];
  const look = (d, depth) => {
    let entries;
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (found.length >= NESTED_MAX || !e.isDirectory() || e.isSymbolicLink() || e.name === 'node_modules') continue;
      const sub = path.join(d, e.name);
      if (existsSync(path.join(sub, '.git'))) found.push({ name: path.relative(dir, sub).replaceAll('\\', '/'), ...gitState(sub) });
      else if (depth < 2) look(sub, depth + 1);
    }
  };
  look(dir, 1);
  return found;
}

// Windows's Recycle Bin, through PowerShell, the folder's path given in the environment (never in the script). FACTS:
// the drive's kind and its Recycle Bin's settings (the most it keeps, in MB, and whether it deletes at once). MOVE: the
// folder to the Recycle Bin (SHFileOperation: FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_SILENT and FOF_NOERRORUI, so no
// window but one: FOF_WANTNUKEWARNING asks before anything would be deleted for good instead).
const BIN_FACTS = String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = [System.IO.Path]::GetPathRoot($env:CHIEFMATE_TRASH_PATH)
$drive = New-Object System.IO.DriveInfo -ArgumentList $root
$out = [ordered]@{ type = [string]$drive.DriveType; max = $null; nuke = $null }
if ($drive.DriveType -eq [System.IO.DriveType]::Fixed) {
  $vol = Get-CimInstance -ClassName Win32_Volume | Where-Object { $_.Name -eq $root } | Select-Object -First 1
  $guid = if ($vol) { [regex]::Match([string]$vol.DeviceID, '\{[^}]+\}').Value } else { '' }
  if ($guid) {
    $bin = Get-ItemProperty -LiteralPath ('HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\' + $guid) -ErrorAction SilentlyContinue
    if ($bin) { $out.max = $bin.MaxCapacity; $out.nuke = $bin.NukeOnDelete }
  }
}
$out | ConvertTo-Json -Compress`;
const TO_BIN = String.raw`$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$p = $env:CHIEFMATE_TRASH_PATH
Add-Type -Namespace Chiefmate -Name Bin -MemberDefinition '
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
public struct Op { public IntPtr hwnd; public uint wFunc; public string pFrom; public string pTo; public ushort fFlags; public bool fAnyOperationsAborted; public IntPtr hNameMappings; public string lpszProgressTitle; }
[DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SHFileOperation(ref Op op);
'
$op = New-Object Chiefmate.Bin+Op
$op.wFunc = 3
$op.pFrom = $p + [char]0
$op.fFlags = 0x4454
$code = [Chiefmate.Bin]::SHFileOperation([ref]$op)
if ($code -ne 0) { Write-Output ('Windows refused it (error 0x' + $code.ToString('X') + ').'); exit 4 }
if ($op.fAnyOperationsAborted) { Write-Output 'It stopped before the end (a question answered No, or a file in use).'; exit 5 }
Write-Output 'moved'`;

/** The Recycle Bin of a folder's drive ("facts") or the folder moved there ("move"); in the smoke test, a stand-in (CHIEFMATE_RECYCLE). */
function recycleBin(mode, dir) {
  const stand = process.env.CHIEFMATE_SMOKE && process.env.CHIEFMATE_RECYCLE;
  if (stand) return runCommand(process.execPath, [stand, mode, dir]);
  if (process.platform !== 'win32') return { ok: false, out: '', err: "the Recycle Bin is Windows's, and this computer runs another system" };
  const script = Buffer.from(mode === 'move' ? TO_BIN : BIN_FACTS, 'utf16le').toString('base64');
  // The move ends within the two minutes the manager's command gets: past that, what was moved is in the Recycle Bin.
  return runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', script], { env: { ...process.env, CHIEFMATE_TRASH_PATH: dir }, timeout: mode === 'move' ? 110_000 : 60_000 });
}

/**
 * A folder as its card shows it, checked now: { dir, size, files, folders, partial, git, nested, bin: { max } }, or
 * { problem }: folderProblem, or a drive whose Recycle Bin can't keep it (not a local disk, set to delete at once, or
 * smaller than the folder): Windows would delete it for good.
 */
export function folderFacts(dir, options = {}) {
  const problem = folderProblem(dir, options);
  if (problem) return { problem };
  const p = real(String(dir).trim());
  const read = recycleBin('facts', p);
  let bin;
  try {
    bin = JSON.parse(read.out);
  } catch {
    return { problem: `Could not read the Recycle Bin of ${p}'s drive: ${read.err || read.out || 'no answer'}` };
  }
  if (bin?.type !== 'Fixed') return { problem: `${p} is not on a local disk (${bin?.type ?? '?'}): Windows would delete it for good, with no Recycle Bin.` };
  if (Number(bin.nuke) === 1) return { problem: `The Recycle Bin of ${p}'s drive is set to delete at once: Windows would delete the folder for good.` };
  const weight = folderSize(p);
  const max = Number(bin.max) > 0 ? Number(bin.max) * 1024 ** 2 : null;
  if (max && weight.size > max) {
    return { problem: `${p} (${formatSize(weight.size)}) is bigger than the Recycle Bin of its drive (${formatSize(max)}): Windows would delete it for good. The owner may delete it by hand, or make the Recycle Bin bigger first.` };
  }
  const git = gitState(p);
  return { dir: p, ...weight, git, nested: git ? [] : nestedRepos(p), bin: { max } };
}

/** What changing "target" would do, checked now, or { problem }. */
export function cleanupFacts(action, target, options = {}) {
  if (!CLEANUPS[action]) return { problem: `Unknown change: ${action}.` };
  return action === 'trash' ? folderFacts(target, options) : repoTargetFacts(action, target, options);
}

/** What a card of a deletion or a move showed that must still hold when it is done (else a new card): the last push; the files and git's state. */
function shown(action, f) {
  if (action === 'delete') return `${f.pushed ?? ''}|${f.visibility}`;
  if (action !== 'trash') return '';
  const g = s => (s ? [s.head ?? '', s.changes ?? 0, s.unpushed ?? 0, s.stashes ?? 0] : []);
  return JSON.stringify([f.files, f.folders, g(f.git), (f.nested ?? []).map(n => [n.name, ...g(n)])]);
}

// ---------- The requests and the grants ----------

/** The cleanup requests still waiting for the owner, oldest first. */
export const openCleanups = (list = readPushes(cleanupFile())) => list.filter(r => r.status === 'open' && Date.now() - Date.parse(r.at) < OPEN_FOR);
const sameTarget = (r, action, facts) => r.action === action && (action === 'trash' ? samePath(r.dir, facts.dir) : String(r.repo).toLowerCase() === String(facts.repo).toLowerCase());

/** A request's notice (src/attention.mjs) and notification: { title, text }. */
export function cleanupNotice(r) {
  const title = {
    archive: () => t('The manager asks to archive a repository'), private: () => t('The manager asks to make a repository private'),
    delete: () => t('The manager asks to delete a repository'), trash: () => t('The manager asks to move a folder to the Recycle Bin'),
  }[r.action]();
  return { title, text: r.action === 'trash' ? r.dir : r.repo };
}

/** A cleanup request for the owner: { request, again } (again: the same one already waited, now brought up to date). */
export function addCleanup(action, facts) {
  const list = readPushes(cleanupFile());
  const fields = { action, ...facts, shown: shown(action, facts) };
  const open = openCleanups(list).find(r => sameTarget(r, action, facts));
  if (open) {
    Object.assign(open, fields);
    writeJson(cleanupFile(), list);
    return { request: open, again: true };
  }
  const request = { id: randomUUID().slice(0, 8), status: 'open', ...fields, at: now() };
  writeJson(cleanupFile(), [...list, request].slice(-KEEP));
  const notice = cleanupNotice(request);
  notify(notice.title, notice.text, 'chiefmate:decisions', { urgent: true });
  return { request, again: false };
}

/**
 * "cli.mjs repo-archive|repo-private|repo-delete|folder-trash": without the owner's grant, a request and its card
 * ({ request, again }); with it, the change made once ({ done }). A deletion or a move whose repository or folder
 * changed since its card spends the grant and gets a new card ({ request, changed: true }). Throws what refuses it.
 */
export function cleanup({ action, target }, options = {}) {
  if (!CLEANUPS[action]) throw new Error(`Unknown change: ${action}.`);
  refuseWhileLocked(LOCKED[action]());
  const facts = cleanupFacts(action, target, options);
  if (facts.problem) throw new Error(facts.problem);
  const grant = readPushes(cleanupFile()).find(r => r.status === 'allowed' && Date.parse(r.expires) > Date.now() && sameTarget(r, action, facts));
  if (!grant) return addCleanup(action, facts);
  const record = fields => writeJson(cleanupFile(), readPushes(cleanupFile()).map(r => (r.id === grant.id ? { ...r, ...fields } : r)));
  if ((grant.shown ?? '') !== shown(action, facts)) {
    record({ status: 'changed', used: now() });
    return { ...addCleanup(action, facts), changed: true };
  }
  // Used up at once, before anything changes.
  record({ status: 'used', used: now() });
  const fail = (what, said, more = '') => {
    const detail = `${String(said || 'no answer').trim().replace(/\.+$/, '')}.${more ? ` ${more}` : ''}`;
    record({ status: 'failed', error: clip(`${what}: ${detail}`, 500) });
    throw new Error(`${what}: ${detail} The grant was used: run the same command again to ask the owner once more.`);
  };
  if (action === 'trash') {
    const moved = recycleBin('move', facts.dir);
    if (existsSync(facts.dir)) fail(`${facts.dir} was not moved to the Recycle Bin, or only part of it`, moved.out || moved.err);
  } else {
    const made = action === 'delete' ? gh('api', '-X', 'DELETE', `repos/${facts.repo}`)
      : gh('api', '-X', 'PATCH', `repos/${facts.repo}`, '-F', action === 'archive' ? 'archived=true' : 'private=true');
    if (!made.ok) {
      const said = made.err || made.out;
      const scope = action === 'delete' && /HTTP 403|admin rights|delete_repo/i.test(said) ? deleteScopeHelp(facts.login) : '';
      fail(`GitHub did not ${{ archive: 'archive', private: 'make private', delete: 'delete' }[action]} ${facts.repo}`, said, scope);
    }
  }
  record({ status: 'done', done: now() });
  return { done: { ...grant, ...facts, status: 'done' } };
}

/** A request in words, for the manager: "deleting the repository a/b". */
export const cleanupWhat = r => ({
  archive: `archiving the repository ${r.repo}`, private: `making the repository ${r.repo} private`,
  delete: `deleting the repository ${r.repo}`, trash: `moving the folder ${r.dir} to the Recycle Bin`,
})[r.action];

/** The manager's news of the owner's answer on a cleanup card: allowed (with the command to run once) or refused. */
export const cleanupNews = r => (r.status === 'allowed'
  ? `The owner allowed, from the app, ${cleanupWhat(r)}, once, until ${formatDateTime(r.expires)}. Run it now: ${cleanupCommand(r)}.`
  : `The owner refused, from the app, ${cleanupWhat(r)}. Don't ask for it again.`);

/** The manager's line: its cleanup requests waiting for the owner, and the ones allowed and not used yet. */
export function cleanupLine() {
  const list = readPushes(cleanupFile());
  const open = openCleanups(list);
  const allowed = list.filter(r => r.status === 'allowed' && Date.parse(r.expires) > Date.now());
  const parts = [
    open.length ? `waiting for the owner's card: ${open.map(cleanupWhat).join('; ')}` : '',
    allowed.length ? `allowed by the owner, once each: ${allowed.map(r => `${cleanupWhat(r)}, until ${formatDateTime(r.expires)} (${cleanupCommand(r)})`).join('; ')}` : '',
  ].filter(Boolean);
  return parts.length ? `Your cleanups of repositories and folders: ${parts.join('. ')}.` : '';
}

// ---------- The card ----------

const visibilityWord = v => ({ public: t('Public'), private: t('Private'), internal: t('Internal') })[v] ?? v;
const listed = (title, items, total) => (items?.length
  ? `${title}:\n- ${items.map(x => `\`${x}\``).join('\n- ')}${total > items.length ? `\n- ${t('and {count} more', { count: total - items.length })}` : ''}`
  : '');

function repoCard(r) {
  const values = { repo: r.repo, minutes: GRANT_MINUTES, stars: formatNumber(r.stars), watchers: formatNumber(r.watchers), forks: formatNumber(r.forks) };
  const what = [
    t('{visibility} repository: {stars} star(s), {forks} fork(s), {issues} open issue(s) and pull request(s), {size}; last push {when}.', {
      ...values, visibility: visibilityWord(r.visibility), issues: formatNumber(r.issues), size: formatSize(r.size), when: r.pushed ? formatDateTime(r.pushed) : '—',
    }),
    r.archived ? t('Already archived.') : '',
    r.description ? `"${r.description}"` : '',
  ].filter(Boolean).join(' ');
  const used = r.projects?.length ? t('Chiefmate still uses it for the project {projects}: its runs could no longer deliver there.', { projects: r.projects.join(', ') }) : '';
  const card = {
    archive: () => ({
      title: t('Archive the repository {repo}', values),
      change: t('It becomes read-only on GitHub: no more pushes, issues, pull requests or comments. Everything in it stays as it is, seen by whoever sees it today, and you can unarchive it any time in its settings on GitHub. Only this change is allowed: this repository, once, within {minutes} minutes.', values),
      risk: [t('Whatever still sends to it (a clone, an automation) starts failing.'), used],
      after: t('You can unarchive it any time on GitHub.'),
    }),
    private: () => ({
      title: t('Make the repository {repo} private', values),
      change: t('From then on only you and the collaborators you invite see it. Only this change is allowed: this repository, once, within {minutes} minutes. Chiefmate never makes a repository public.', values),
      risk: [
        t("Its {stars} star(s) and {watchers} watcher(s) are erased for good: making it public again won't bring them back.", values),
        r.forks ? t('Its {forks} public fork(s) stay public, detached from it.', values) : '',
        r.pages ? t('On GitHub Free, its GitHub Pages site goes offline.') : '',
        t('Links, sites or tools that read it without signing in stop working.'), used,
      ],
      after: t('Its stars and watchers are erased for good; making it public again is up to you, on GitHub.'),
    }),
    delete: () => ({
      title: t('Delete the repository {repo} from GitHub', values),
      change: t("The repository leaves GitHub with its code, issues, pull requests, wiki, releases and settings. GitHub lets you restore it for 90 days (on GitHub: Settings, Repositories, Deleted repositories), unless it belongs to a fork network that is not empty; team permissions don't come back. Only this deletion is allowed: this repository as shown, once, within {minutes} minutes.", values),
      risk: [
        r.visibility === 'private' && r.forks ? t('Its {forks} fork(s) are deleted with it.', values) : '',
        t('After the 90 days, whatever exists only there is lost for good: keep a copy of what matters.'), used,
      ],
      after: t('GitHub lets you restore it for 90 days.'),
    }),
  }[r.action]();
  return { ...card, what, risk: card.risk.filter(Boolean).join(' '), detail: [r.url ? `${t('On GitHub')}: ${r.url}` : ''] };
}

/** A folder's git state in one sentence. */
function gitLine(r) {
  const g = r.git;
  if (g?.unreadable) return t('A git repository that git could not read: {why}', { why: g.unreadable });
  if (g?.isTop) {
    const values = { changes: g.changes, unpushed: g.unpushed, stashes: g.stashes };
    return g.remotes?.length
      ? t('A git repository: {changes} change(s) not committed, {unpushed} commit(s) on no remote, {stashes} stash(es).', values)
      : t('A git repository with no remote: its {unpushed} commit(s) exist only here; {changes} change(s) not committed, {stashes} stash(es).', values);
  }
  if (g) return t('A folder inside the git repository {top}: {changes} change(s) not committed in it.', { top: g.top, changes: g.changes });
  if (r.nested?.length) {
    const each = r.nested.map(n => (n.unreadable ? t('{name}: git could not read it', { name: n.name })
      : t('{name}: {changes} change(s) not committed, {unpushed} commit(s) on no remote', { name: n.name, changes: n.changes ?? 0, unpushed: n.unpushed ?? 0 })));
    return t('Not a git repository; inside it: {list}.', { list: each.join('; ') });
  }
  return t('Neither a git repository nor holding one: whatever is in it exists only here, unless you keep a copy elsewhere.');
}

/** How much of a folder's work is only here: changes not committed, commits on no remote and stashes, its repositories inside included. */
const onlyHere = r => [r.git, ...(r.nested ?? [])].filter(Boolean).reduce((n, g) => n + (g.changes ?? 0) + (g.unpushed ?? 0) + (g.stashes ?? 0) + (g.unreadable ? 1 : 0), 0);

function folderCard(r) {
  const values = { folder: r.dir, minutes: GRANT_MINUTES };
  const size = t('{size} in {files} file(s) and {folders} folder(s).', { size: formatSize(r.size), files: formatNumber(r.files), folders: formatNumber(r.folders) });
  return {
    title: t('Move the folder {folder} to the Recycle Bin', values),
    what: [size, r.partial ? t('(At least: part of it could not be read or counted.)') : '', gitLine(r)].filter(Boolean).join(' '),
    change: t('The whole folder goes to the Windows Recycle Bin: you can restore it from there (right-click, Restore) until the Recycle Bin is emptied. Nothing on GitHub changes. Only this move is allowed: this folder as shown, once, within {minutes} minutes; if it changes meanwhile, a new card shows it.', values),
    risk: [
      onlyHere(r) ? t('It holds work that exists only here (changes not committed, commits on no remote): once the Recycle Bin is emptied, it is lost.') : t('Once the Recycle Bin is emptied, it is gone for good.'),
      r.bin?.max ? '' : t("The size of this drive's Recycle Bin could not be read: if the folder doesn't fit, Windows asks you before deleting it for good."),
    ].filter(Boolean).join(' '),
    after: t('You can restore it from the Recycle Bin until it is emptied.'),
    detail: [
      listed(t('Changes not committed'), r.git?.changed, r.git?.changes ?? 0),
      ...(r.nested ?? []).filter(n => n.changes).map(n => listed(t('Changes not committed in {name}', { name: n.name }), n.changed, n.changes)),
    ],
  };
}

/** A cleanup request as a card (src/decisions.mjs): { kind: 'cleanup', action, title, what, change, risk, after, detail, cleanup (its id), approval, ... }. */
export function cleanupCard(notice, r) {
  const card = r.action === 'trash' ? folderCard(r) : repoCard(r);
  return {
    id: notice.id, kind: 'cleanup', action: r.action, level: notice.level, seen: false, at: r.at, project: null,
    label: t('Cleanup asked by the manager'), recommend: '', recommendShort: '', ...card,
    detail: [...card.detail, `${t('Command')}: \`${cleanupCommand(r)}\``].filter(Boolean).join('\n\n'),
    cleanup: r.id, approve: true, approval: CLEANUPS[r.action].level,
  };
}
