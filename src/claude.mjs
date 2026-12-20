// Runs Claude Code headless (claude -p) and follows what it does, step by step.
import { execFile, spawn, spawnSync } from 'node:child_process';
import { closeSync, createWriteStream, existsSync, fstatSync, openSync, readSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { userClaudeExcludes } from './access.mjs';
import { spawnBackground } from './background.mjs';
import { accountEnv, accountLabel, listAccounts, managerClaudeAccount, manyAccounts } from './accounts.mjs';
import { readContextWindows, saveContextWindow } from './store.mjs';
import { loadConfig } from './config.mjs';
import { addCredit, creditBudget, creditHold, creditRefused, estimateCost, resultCost } from './credit.mjs';
import { recordSpend, spendEntry } from './consumption.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { identityHold, identityRead, identityStore, identityView, noteIdentity, noteTwinReadings, signInStamp, usageAccount } from './identity.mjs';
import { reportEvent } from './news.mjs';
import { recordUsage } from './store.mjs';
import { clip, now, workedSince } from './util.mjs';

/** The settings, or none when they can't be read now. */
const settingsOf = config => {
  if (config) return config;
  try {
    return loadConfig();
  } catch {
    return {};
  }
};

/** The Claude Code executable: CHIEFMATE_CLAUDE, the one from the official installer, or whatever is on the PATH. */
export function executable() {
  if (process.env.CHIEFMATE_CLAUDE) return process.env.CHIEFMATE_CLAUDE;
  const home = process.env.USERPROFILE ?? process.env.HOME ?? '';
  const installed = path.join(home, '.local', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude');
  return existsSync(installed) ? installed : 'claude';
}

/**
 * The agent's environment: this computer's, minus the variables of any Claude session that started Chiefmate
 * (with them, Claude Code thinks it is running inside another session).
 */
export function environment(extra = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/^CLAUDE/i.test(key)) delete env[key];
  env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';
  return { ...env, ...extra };
}

/** The steps' auto-compact window when nothing sets one, in tokens: rereading a long context on every turn is costly. */
export const COMPACT_WINDOW = 300_000;

/**
 * A setting of the auto-compact window read as tokens: a number or "300k"/"1M", kept within what Claude Code accepts
 * (100k to 1M; it also caps it at the model's window); null for "off" or false (Claude Code's own default, about 967k on
 * 1M models); undefined when not set or not a size.
 */
export function compactTokens(value) {
  if (value === undefined || value === '') return undefined;
  if (value === null || value === false || String(value).trim().toLowerCase() === 'off') return null;
  const m = String(value).trim().match(/^(\d+(?:\.\d+)?)\s*([km])?$/i);
  if (!m) return undefined;
  const n = Number(m[1]) * ({ k: 1e3, m: 1e6 }[m[2]?.toLowerCase()] ?? 1);
  return n > 0 ? Math.round(Math.min(1_000_000, Math.max(100_000, n))) : undefined;
}

/**
 * The auto-compact window of a step, in tokens, or null (Claude Code's own default): its agent's "compact_window" (in
 * "crew.<id>" or a project's crew member), else its project's, else the installation's, else COMPACT_WINDOW.
 */
export function compactWindow({ agent, project, config } = {}) {
  for (const v of [agent?.compact_window, project?.compact_window, config?.compact_window]) {
    const n = compactTokens(v);
    if (n !== undefined) return n;
  }
  return COMPACT_WINDOW;
}

/** The variable that gives Claude Code a step's auto-compact window (CLAUDE_CODE_AUTO_COMPACT_WINDOW, in tokens), if any. */
export const compactEnv = tokens => (tokens ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(tokens) } : {});

/**
 * How to start Claude Code: its executable and the arguments that come first. A CHIEFMATE_CLAUDE ending in .mjs or .js
 * is a stand-in script run with this Node.js (the smoke test uses one, so nothing real starts).
 */
function command() {
  const file = executable();
  return /\.(m?js)$/i.test(file) ? [process.execPath, [file]] : [file, []];
}

/** Whether Claude Code is installed, and which version. Checked when Chiefmate starts and every 10 minutes. */
export const claudeInfo = { found: null, version: null, checked: null };

export function checkClaude() {
  const [file, first] = command();
  execFile(file, [...first, '--version'], { timeout: 30_000, windowsHide: true, env: environment() }, (error, stdout) => {
    Object.assign(claudeInfo, {
      found: !error,
      version: error ? null : String(stdout).trim().split(/\s+/)[0] || null,
      checked: now(),
    });
  });
}

// ---------- Claude Code's sign-in on this computer ----------

const DAY = 86400_000;
// Claude Code itself says a sign-in ends between 3 days before the expiry it reports and that expiry. The owner is
// warned 3 days before that earliest end, and strongly from the day before it.
export const LOGIN_EARLY = 3 * DAY;
export const LOGIN_WARN = 3 * DAY;
export const LOGIN_URGENT = DAY;
export const LOGIN_RENEW = 'claude auth login';

/**
 * Each account's sign-in (src/accounts.mjs), by account id: { expires, checked, error, signedOut }. Read when Chiefmate
 * starts, every IDENTITY_MS, as soon as the account's sign-in file changes and before a step starts on it after such a
 * change (who is signed in: src/identity.mjs). "loginInfo" is the default account's, for older readers.
 */
export const logins = {};
export const loginInfo = { expires: null, checked: null, error: null };
// Who is signed in is read again this often at least, and the sign-in files looked at (their date only) this often.
export const IDENTITY_MS = 10 * 60_000;
export const WATCH_MS = 30_000;

function parseStatus(text) {
  try {
    return JSON.parse(String(text ?? ''));
  } catch {
    return null;
  }
}

/**
 * The expiry in the output of `claude auth status --json`, and nothing else: the account's details (e-mail,
 * organization, plan) are never kept. An expiry missing or unreadable is null.
 */
export function parseLoginStatus(text) {
  const at = Date.parse(parseStatus(text)?.loginExpiresAt ?? '');
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/**
 * Whether to ask Claude Code again: never asked or the last read failed, a day since, or hourly within the warning
 * (a renewal shows soon). Five minutes of slack: the hourly timer may tick just before a full hour since the last read.
 */
export function loginDue(info = loginInfo, at = Date.now()) {
  if (!info.checked || info.error) return true;
  const since = at - Date.parse(info.checked) + 5 * 60_000;
  return since >= DAY || (!!loginWarning(info, at) && since >= DAY / 24);
}

/**
 * The sign-in's facts after a read. The command ends with an error when signed out, with its JSON still on stdout.
 * A read that fails or finds no sign-in keeps the last expiry known, so the warning stays until a new sign-in shows its own.
 * "signedOut": Claude Code says no one is signed in on that configuration (a new account, before its first sign-in).
 */
export function loginRead(info, error, stdout, at = now()) {
  const expires = parseLoginStatus(stdout);
  const signedOut = parseStatus(stdout)?.loggedIn === false;
  return { expires: expires ?? (error ? info.expires : null), checked: at, error: expires || !error ? null : error.message, signedOut };
}

// By account id: the sign-in file's stamp when it was last read (src/identity.mjs, signInStamp), and the reads going on.
const stamps = new Map();
const reading = new Map();
// Whether this process watches the sign-in files (the server: watchSignIns).
let watching = false;

/**
 * Reads one account's sign-in now (`claude auth status --json`, with the account's CLAUDE_CONFIG_DIR; it reads only,
 * nothing changes): its expiry, and who is signed in (noteIdentity in src/identity.mjs keeps only what it needs). One read
 * per account at a time. Resolves with the account's facts once noted.
 */
export function readSignIn(account, { config } = {}) {
  if (reading.has(account.id)) return reading.get(account.id);
  const [file, first] = command();
  const info = (logins[account.id] ??= { expires: null, checked: null, error: null });
  const read = new Promise(resolve => {
    execFile(file, [...first, 'auth', 'status', '--json'], { timeout: 30_000, windowsHide: true, env: environment(accountEnv(account)) }, (error, stdout) => {
      // the stamp after the read: a token Claude Code renewed while answering is no change to read again
      stamps.set(account.id, signInStamp(account));
      Object.assign(info, loginRead(info, error, stdout));
      if (account.default) Object.assign(loginInfo, info);
      try {
        noteIdentity(account.id, identityRead(stdout), { config });
        noteLoginWarnings(config);
      } catch (e) {
        console.error('Sign-in:', e.message);
      }
      resolve(info);
    });
  }).finally(() => reading.delete(account.id));
  reading.set(account.id, read);
  return read;
}

/**
 * Asks Claude Code about each account's sign-in (readSignIn) when it is due: never read, its expiry's own pace
 * (loginDue), or IDENTITY_MS since the last read. force: every account now; "only": one account's id, asked now.
 */
export function checkLogin({ force = false, only = null, config } = {}) {
  const accounts = listAccounts(config);
  for (const account of accounts) {
    if (only && account.id !== only) continue;
    const info = (logins[account.id] ??= { expires: null, checked: null, error: null });
    const age = info.checked ? Date.now() - Date.parse(info.checked) : Infinity;
    // due: never read, IDENTITY_MS since the last read, or its expiry's own pace; a failed read is tried again after 5 minutes
    const due = age >= IDENTITY_MS - 5_000 || (loginDue(info) && (!info.error || age >= 5 * 60_000));
    if (!force && !only && !due) continue;
    readSignIn(account, { config }).catch(() => {});
  }
  // an account taken out of the settings takes its sign-in with it
  for (const id of Object.keys(logins)) if (!accounts.some(a => a.id === id)) delete logins[id];
}

/**
 * In the server: every WATCH_MS, each account's sign-in file is looked at (its date and size, never what it holds) and
 * the account read again at once when it changed (a sign-in, a sign-out, another account signed in), besides the reads
 * that are due (checkLogin). So a change shows within a minute. every: 0 (tests) only reads again before each step.
 */
export function watchSignIns({ every = WATCH_MS } = {}) {
  watching = true;
  if (!every) return;
  setInterval(() => {
    try {
      for (const account of listAccounts()) if (signInStamp(account) !== stamps.get(account.id)) readSignIn(account).catch(() => {});
      checkLogin();
    } catch (error) {
      console.error('Sign-in:', error.message);
    }
  }, every).unref();
}

/**
 * Before a step starts on an account: in the server, its sign-in is read again first when its file changed since the
 * last read (at most 30 seconds); then why its runs wait, if they do (identityHold in src/identity.mjs), or null.
 */
export async function signInBeforeStep(account) {
  // the Codex account's sign-in is Codex's own, asked for by its step (signInFirst in src/runs.mjs)
  if (!account || account.missing || account.codex) return null;
  if (watching && signInStamp(account) !== stamps.get(account.id)) await Promise.race([readSignIn(account), new Promise(resolve => setTimeout(resolve, 30_000).unref())]);
  return identityHold(account);
}

/**
 * How to sign an account in: Claude Code's own sign-in for a Claude subscription ("auth login --claudeai", which opens
 * the browser), or, for an API account, for the Claude Console ("--console": the key it makes stays in that folder), with
 * the account's CLAUDE_CONFIG_DIR. Chiefmate never sees the password nor the credentials.
 */
export function loginProcess(account, { email = null, env = {} } = {}) {
  const [file, first] = command();
  return { file, args: [...first, 'auth', 'login', account.api ? '--console' : '--claudeai', ...(email ? ['--email', email] : [])], env: environment({ ...accountEnv(account), ...env }) };
}

/**
 * Asks Claude Code who is signed in to a folder (`claude auth status --json` with CLAUDE_CONFIG_DIR; it only reads):
 * resolves with its stdout, also when it ends with an error (signed out). For the assisted sign-in's check (src/signin.mjs).
 */
export function readStatusIn(dir) {
  const [file, first] = command();
  return new Promise(resolve => {
    execFile(file, [...first, 'auth', 'status', '--json'], { timeout: 30_000, windowsHide: true, env: environment({ CLAUDE_CONFIG_DIR: dir }) }, (error, stdout) => resolve(String(stdout ?? '')));
  });
}

/** The earliest end of a sign-in, LOGIN_EARLY before the expiry Claude Code reports. */
export const loginFrom = expires => new Date(Date.parse(expires) - LOGIN_EARLY).toISOString();

/**
 * The warning the sign-in calls for now: null until 3 days before its earliest end (or with no expiry known);
 * else { expires, left (ms to the expiry), step: "3d" | "1d" (from the day before the earliest end) | "expired" }.
 */
export function loginWarning(info = loginInfo, at = Date.now()) {
  if (!info?.expires) return null;
  const left = Date.parse(info.expires) - at;
  if (left - LOGIN_EARLY > LOGIN_WARN) return null;
  return { expires: info.expires, left, step: left <= 0 ? 'expired' : left - LOGIN_EARLY <= LOGIN_URGENT ? '1d' : '3d' };
}

/** The command that signs an account in: Claude Code's own for its own configuration, else Chiefmate's. */
export const loginCommand = account => (account?.configDir ? `node src/cli.mjs account-login ${account.id}` : LOGIN_RENEW);

/**
 * Each account's sign-in that needs the owner now: [{ account, warning }], with loginWarning's warning, or
 * { step: "signed_out" } for an account with a folder of its own that no one signed in to yet (Claude Code's own
 * configuration is warned by its expiry, as before accounts). The default account first.
 */
export function loginWarnings(config, at = Date.now(), infos = logins) {
  return listAccounts(config).flatMap(account => {
    const info = infos[account.id] ?? (account.default ? loginInfo : null);
    if (!info) return [];
    if (info.signedOut && account.configDir) return [{ account, warning: { step: 'signed_out', expires: null, left: null } }];
    const warning = loginWarning(info, at);
    return warning ? [{ account, warning }] : [];
  });
}

/**
 * Each account's sign-in, for the app's Usage section and the command line: [{ id, name, default, legacy, configDir,
 * expires, checked, signedOut, warning, folder, identity, pinned, state, since, hold, confirmed }], the last ones from
 * identityView in src/identity.mjs (who is signed in, its state and the hold of its crew's runs).
 */
export function loginStates(config, at = Date.now(), infos = logins, store = identityStore) {
  const warnings = loginWarnings(config, at, infos);
  return listAccounts(config).map(a => {
    const info = infos[a.id] ?? (a.default ? loginInfo : {});
    return { ...a, expires: info.expires ?? null, checked: info.checked ?? null, signedOut: !!info.signedOut, warning: warnings.find(w => w.account.id === a.id)?.warning ?? null, ...identityView(a, store) };
  });
}

/**
 * The manager's news when a warning of a sign-in's end starts (3 days before its earliest end, the day before, once
 * expired: loginWarnings), once each for each account ("login_ending"; noted in its record of src/identity.mjs). The
 * owner's notices keep their own ids (src/attention.mjs).
 */
export function noteLoginWarnings(config, { at = Date.now(), infos = logins, store = identityStore, report = reportEvent } = {}) {
  const owner = settingsOf(config).owner || 'the owner';
  for (const { account, warning: w } of loginWarnings(config, at, infos)) {
    if (!['3d', '1d', 'expired'].includes(w.step)) continue;
    const key = `${w.expires}:${w.step}`;
    const record = store.read(account) ?? {};
    if ((record.loginNews ?? []).includes(key)) continue;
    report('login_ending', `Claude Code's sign-in to the Claude account ${accountLabel(account)} ${whenEnds(w)}: without it, the work on that account stops (the crew, and your conversation or the live sessions on it). ${renewText(account, { config, owner, plan: record.pin?.plan, now: w.step !== '3d' })}`, { config, urgent: w.step !== '3d' });
    store.write(account, { ...record, loginNews: [...(record.loginNews ?? []), key].slice(-10) });
  }
}

const whenEnds = w => (w.step === 'expired' ? `expired ${formatDateTime(w.expires)}` : `may end from ${formatDateTime(loginFrom(w.expires))} on, by ${formatDateTime(w.expires)} at the latest`);

/** The manager's assisted sign-in of an account (src/signin.mjs); one on Claude Code's own folder is moved off it too. */
export const assistCommand = (account, plan = null) => `node src/cli.mjs account-login ${account.id} --assist${account.api ? '' : ` --expect-plan ${plan || '<plan>'}`}${account.configDir ? '' : ' --move'}`;

/** Whether an account is in the settings' "accounts" (not the one an installation without that list runs on). */
const listed = (config, account) => {
  const list = settingsOf(config).accounts;
  return Array.isArray(list) && list.some(a => String(a?.id ?? '').trim().toLowerCase() === account.id);
};

/**
 * How the manager renews an account's sign-in: for an account of the list, it starts the assisted sign-in itself (with
 * the move for one on Claude Code's own folder, which a sign-in in the owner's terminal would replace) and the owner
 * only authorizes; with no list, Claude Code's own sign-in in a terminal, as before accounts. now: an urgent warning.
 */
function renewText(account, { config, owner = 'the owner', plan = null, now = false } = {}) {
  if (!listed(config, account)) return `Only ${owner} can renew it, by running "${LOGIN_RENEW}" in a terminal; remind them${now ? ' now' : ''}.`;
  const move = account.configDir ? '' : `, which also moves it off Claude Code's own folder (~/.claude, shared with ${owner}'s terminal: never have it signed in again there from a terminal)`;
  return `Start the assisted sign-in${now ? ' now' : ''}: "${assistCommand(account, plan)}"${move}; ${owner} only signs in with the right account and authorizes in the private window it opens, and Chiefmate checks who signed in.`;
}

/** One line for the manager's situation while a warning lasts, else null; with several accounts, one per account warned. */
export function loginLine(owner = 'the owner', info = loginInfo, at = Date.now(), { config, infos, store = identityStore } = {}) {
  if (infos || manyAccounts(config)) {
    const lines = loginWarnings(config, at, infos ?? logins).map(({ account, warning: w }) => {
      const name = `the Claude account ${accountLabel(account)}`;
      const renew = renewText(account, { config, owner, plan: store.read(account)?.pin?.plan, now: w.step !== '3d' });
      if (w.step === 'signed_out') return `No one is signed in to ${name} yet: its projects can't run until it is signed in. ${renew}`;
      return `Claude Code's sign-in to ${name} ${whenEnds(w)}: without it, the work on that account stops. ${renew}`;
    });
    return lines.length ? lines.join(' ') : null;
  }
  const w = loginWarning(info, at);
  if (!w) return null;
  const account = listAccounts(config).find(a => a.default);
  return `Claude Code's sign-in on this computer ${whenEnds(w)}: without it the crew and you stop. ${renewText(account, { config, owner, plan: account && listed(config, account) ? store.read(account)?.pin?.plan : null, now: w.step !== '3d' })}`;
}

/** The file a file tool writes (Write, Edit, MultiEdit, NotebookEdit), or null. */
export const writtenFile = (name, input = {}) => (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(name) ? input?.file_path ?? input?.notebook_path ?? null : null);

/** The whole command a shell tool runs (Bash, PowerShell), or null: the logbook's line keeps only its start. */
export const shellCommand = (name, input = {}) => (/^(Bash|PowerShell)$/.test(name) && input?.command ? String(input.command) : null);

// Claude Code's own words when the plan's usage runs out: "You've hit your session limit · resets 3pm", "Weekly limit
// reached ∙ resets Mon 8am", the older "Claude AI usage limit reached|1700000000", "You're out of extra usage".
const LIMIT_WARNING = /\b(?:you['’]ve|you have) (?:hit|reached) your\b.{0,40}\blimit\b|\busage limit reached\b|\b(?:session|weekly|5-hour|daily) limit reached\b|\bout of (?:extra )?usage\b/i;

/** Whether a text is Claude Code's warning that the plan's usage ran out: a short text only, never an answer that mentions a limit. */
export function limitWarning(text) {
  const s = String(text ?? '').trim();
  return s.length > 0 && s.length <= 300 && LIMIT_WARNING.test(s);
}

/** One line saying what the agent did, for the logbook. */
export function describeAction(name, input = {}, dir) {
  const file = p => (p ? path.relative(dir, p) || p : '');
  switch (name) {
    case 'Bash':
      return t('Ran: {command}', { command: clip(input.command, 140) });
    case 'Read':
      return t('Read {file}', { file: file(input.file_path) });
    case 'Edit':
    case 'MultiEdit':
      return t('Edited {file}', { file: file(input.file_path) });
    case 'Write':
      return t('Wrote {file}', { file: file(input.file_path) });
    case 'Delete':
      return t('Deleted {file}', { file: file(input.file_path) });
    case 'Glob':
      return t('Looked for files: {pattern}', { pattern: clip(input.pattern, 80) });
    case 'Grep':
      return t('Searched the text: {pattern}', { pattern: clip(input.pattern, 80) });
    case 'WebSearch':
      return t('Searched the web: {query}', { query: clip(input.query, 120) });
    case 'WebFetch':
      return t('Opened {url}', { url: clip(input.url, 120) });
    case 'Agent':
    case 'Task':
      return t('Started a subagent: {task}', { task: clip(input.description ?? input.prompt, 100) });
    case 'TodoWrite':
      return t('Updated the to-do list');
    default:
      return t('Used {tool}', { tool: name });
  }
}

// A wait the agent set up: a pause alone, a loop that sleeps between checks (a sign-in, a page, a build), a call to the
// owner that waits for the answer, or the browser waiting for something. Cutting one leaves nothing half done.
const SOLE_SLEEP = /^\s*(?:sleep|Start-Sleep|timeout(?:\.exe)?\s+\/t)\b[^;&|\n]*$/i;
// The loop word must start a command: "waiting for" in a message or "for later" in a commit doesn't make a loop.
const SLEEP_LOOP = /(?:^|[;&|(]\s*)(?:until|while|for)\s[\s\S]*\b(?:sleep|Start-Sleep)\b/i;
const OWNER_WAIT = /\bneeds-you\b[\s\S]*\s--wait\b/;

/** Whether a tool call ({ name, input } of a tool_use) is only a wait (see above). */
export function isWaitAction(name, input = {}) {
  if (/(?:^|__)browser_wait_for$/.test(String(name ?? ''))) return true;
  if (name !== 'Bash' && name !== 'PowerShell') return false;
  const command = String(input?.command ?? '');
  return SOLE_SLEEP.test(command) || SLEEP_LOOP.test(command) || OWNER_WAIT.test(command);
}

const CODE_FILE = /\.(m?[jt]sx?|c[jt]s|py|rb|go|rs|java|kt|cs|php|swift|c|cc|cpp|h|css|scss|html?|vue|svelte|sh|ps1|vbs|sql)$/i;
const TEST_COMMAND = /\b(test|tests|smoke|check|lint|pytest|jest|vitest|mocha|tsc|eslint|phpunit)\b/i;

/** What the agent is doing now, in plain words and one short line, for the owner (In progress, focus, the manager); null: no change. */
export function describeDoing(name, input = {}, dir) {
  const file = input.file_path ? path.basename(input.file_path) : '';
  const kind = f => (CODE_FILE.test(f) ? 'code' : /\.(md|txt|rst|adoc)$/i.test(f) ? 'docs' : 'file');
  switch (name) {
    case 'Bash': {
      const command = String(input.command ?? '').trim();
      if (/needs-you/.test(command)) return t('waiting for you');
      // A line for its speech bubble (cli.mjs say) leaves what it was doing as it was.
      if (/cli\.mjs"?\s+say\s/.test(command)) return null;
      if (/^git\s+commit\b/.test(command)) return t('saving the work (commit)');
      if (/^git\s+(diff|log|status|show)\b/.test(command)) return t('reviewing the changes');
      if (/^git\b/.test(command)) return t('working with git');
      if (/\b(npm|pnpm|yarn)\s+(install|ci|add)\b|\bpip\s+install\b/.test(command)) return t('installing dependencies');
      if (TEST_COMMAND.test(command)) return t('running the tests');
      if (/\bbuild\b/.test(command)) return t('building the project');
      if (/^gh\b/.test(command)) return t('looking at GitHub');
      if (/^(ls|dir|tree|find|Get-ChildItem)\b/i.test(command)) return t('looking at the files');
      if (/^(cat|head|tail|type|less|grep|rg|sed -n|Get-Content|Select-String)\b/i.test(command)) return t('reading files');
      return t('running a command');
    }
    case 'Read':
      return { code: t('reading the code ({file})', { file }), docs: t('reading the documentation ({file})', { file }), file: t('reading {file}', { file }) }[kind(file)];
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
    case 'Delete':
      return t('changing {file}', { file: file || path.basename(input.notebook_path ?? '') });
    case 'Write':
      return t('writing {file}', { file });
    case 'Glob':
    case 'Grep':
      return t('searching the project');
    case 'WebSearch':
      return t('searching the web');
    case 'WebFetch':
      return t('reading a web page');
    case 'Agent':
    case 'Task':
      return t('working with a helper agent');
    case 'TodoWrite':
      return t('planning the next steps');
    default:
      return t('using {tool}', { tool: String(name).replace(/^mcp__/, '').replace(/__/g, ': ') });
  }
}

// The context window of each model, as Claude Code reports it at the end of every call ("contextWindow").
// Kept in data/context-windows.json, so a restart doesn't forget it. Until a model has been seen: 1 million tokens for
// the "[1m]" variants, 200,000 for the others.
const windows = readContextWindows();
export const contextWindow = model => windows[model] ?? (/\[1m\]/i.test(model ?? '') ? 1_000_000 : 200_000);

/** The context a turn filled: the input it read, fresh or from the cache. */
/** A turn's context, in tokens, from its usage. */
export const contextOf = usage => (usage?.input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0);

/** Ends the process and everything it started (on Windows, the whole tree). */
function stop(child) {
  if (!child?.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGTERM');
}

/** The command line of a step (see runClaude below). */
export function claudeArgs({ model, effort, tools = [], disallowed = [], addDirs = [], mcpServers = {}, attribution = true, systemFile, session, noTools = false, hooks = null, streaming = false, maxBudget = null }) {
  const args = [
    '-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--permission-mode', 'dontAsk',
    '--setting-sources', 'project,local', '--strict-mcp-config', '--mcp-config', JSON.stringify({ mcpServers }),
  ];
  // the turns go in as JSON lines, with standard input kept open for the next one (see runClaude's nextTurn)
  if (streaming) args.push('--input-format', 'stream-json');
  if (effort) args.push('--effort', String(effort));
  // an API account's: what is left of its monthly credit (src/credit.mjs)
  if (maxBudget) args.push('--max-budget-usd', String(maxBudget));
  const settings = { claudeMdExcludes: userClaudeExcludes() };
  if (!attribution) Object.assign(settings, { includeCoAuthoredBy: false, attribution: { commit: '', pr: '' } });
  if (hooks) settings.hooks = hooks;
  args.push('--settings', JSON.stringify(settings));
  if (systemFile) args.push('--append-system-prompt-file', systemFile);
  if (session?.resume) args.push('--resume', session.id);
  else if (session?.id) args.push('--session-id', session.id);
  else args.push('--no-session-persistence');
  for (const extra of addDirs) args.push('--add-dir', extra);
  // The lists go last: each one runs until the next "--", and the prompt goes through standard input.
  if (disallowed.length) args.push('--disallowedTools', ...disallowed);
  if (tools.length) args.push('--allowedTools', ...tools);
  // No tool at all (a short call that only writes text, such as a run's title and summary).
  if (noTools) args.push('--tools', '');
  return args;
}

/**
 * Runs one step. Returns { promise, cancel }. The time limit is the only cap: there is no spending cap, but on an API
 * account, where each call may spend at most what is left of its monthly credit (src/credit.mjs) and is refused with none.
 * options: dir, prompt, system (the agent's instructions), model, effort, tools, disallowed, addDirs (more folders
 * the agent may read), mcpServers (the external tools from Chiefmate's settings, by name), hooks (Claude Code hooks of
 * Chiefmate's own), env (more environment variables), attribution (false: commits and pull requests don't credit Claude), maxMinutes, isHeld() (true while
 * the agent waits for the owner: that time doesn't count against maxMinutes), session ({ id, resume }),
 * log (a .jsonl file), onEvent(event), account (src/accounts.mjs: the Claude account it runs on, the manager's when not
 * given; one missing from the settings never runs). Its usage is recorded on the account actually signed in to that
 * folder (usageAccount in src/identity.mjs: another account when the folder shows that one's identity, none when it
 * shows an identity no account has); the "usage" event's "account" is that one's id, or null.
 * spend: how the consumption ledger files the call ({ purpose, project, area, run, step, agent, trigger }, see
 * src/consumption.mjs; none: one of Chiefmate's short calls).
 *
 * Nothing of the user's own Claude Code configuration reaches the agent, by the owner's decision and with no option to
 * turn it on: no user settings, hooks, plugins or skills (--setting-sources project,local), no ~/.claude/CLAUDE.md or
 * rules (claudeMdExcludes), and no MCP server other than those given here (--strict-mcp-config).
 * spentMs: the time the step already worked before this call (a step resumed for the owner's message keeps its clock).
 * Returns { promise, cancel, interrupt, pid, args }. interrupt() stops the agent at a safe point, as soon as the
 * actions under way finish (at most 2 minutes later), so the same session can be resumed with --resume: the result
 * then has "interrupted" and no error. interrupt({ patient: true }) sets no 2-minute cap: the actions under way always
 * finish first. Once the agent's final result is in, there is nothing left to interrupt:
 * interrupt() returns false, and a result that came before the stop is the call's, with no "interrupted".
 * stopLingering: once that final result is in with no input to come, the process may live on for the commands the
 * agent left running in the background (a development server: Claude Code waits for them, and may start a turn of its
 * own when one ends); interrupt() then stops it at once, with all it started, and the call ends with that result,
 * "leftRunning" on it. Each result's refusals not reported before reach onEvent at once: "denied" ({ denials }); and
 * "answered" says a final result came in with no input to come (a new "say" or "action" says Claude Code went on).
 * nextTurn(ended): with it, the process stays alive between turns (--input-format stream-json), so the programs the agent
 * started (the browser of its MCP server, commands in the background) live on. At the end of each turn it gives the
 * text of the next one, or null to let the process end ("ended": { error, limit, stopped } of the turn that ended;
 * stopped: deliver ended it). deliver()
 * then ends the turn going on at a safe point (once the actions under way finish, however long they take: a
 * needs-you --wait or a long command is never cut for it) with Claude Code's own interrupt, keeping the process, so
 * nextTurn hands over a message at once; false when there is no turn to end. The result sums
 * the tokens and turns of every turn and carries the last one's text; "turns" counts the agent's turns in all of them.
 * nextTurn may give a promise of that text: the process then waits between turns, its input open, until it settles
 * (the agent waiting for the owner's next message in a live conversation, src/talk.mjs); interrupt() meanwhile stops it
 * at once, "interrupted", as nothing is under way.
 * interrupt({ cutWaits: true }) does not wait for the actions that are only waits (isWaitAction): with nothing else
 * under way, it stops at once, and a wait started after it is cut as it starts.
 * Each "action" carries its call's "id" and "wait" (isWaitAction); "done" ({ id }) says that call got its result.
 * "start" carries what Claude Code loaded ({ init: tools, mcp_servers, skills, plugins, ... }). Besides "start", "say", "action" and "usage", onEvent gets "context" ({ used, window }: the tokens the last turn
 * filled) and "compact" (Claude Code compacted the conversation: { trigger, before }). A "say" that is Claude Code's
 * warning of the plan's usage running out, not the agent's words, has "limit".
 * The result's "limit" ({ text, rejected }, else null): that warning (or a final result with its words that is not
 * the agent's own answer, which may quote it), or the account's usage refused during the call.
 */
/** Whose usage a call on an account spends (usageAccount); the account itself when the settings can't be read now. */
function spentOn(account) {
  try {
    return usageAccount(account, listAccounts(loadConfig()));
  } catch {
    return account;
  }
}

/** After a reading: two accounts with identical readings tell the manager, once per pair (noteTwinReadings). */
function twinCheck() {
  try {
    noteTwinReadings(loadConfig());
  } catch (error) {
    console.error('Identical readings:', error.message); // a warning never gets in the way of the call
  }
}

/**
 * The kind of a call's end on an error of the API rather than of the agent's own work: Claude Code's "api_error"
 * ("connection_failed", ...), or "api_error" for its "API Error: ..." message without one. Null otherwise.
 */
export function apiErrorKind(final) {
  if (!final?.is_error) return null;
  if (typeof final.api_error === 'string' && final.api_error) return final.api_error.slice(0, 40);
  return /^\s*API Error\b/.test(typeof final.result === 'string' ? final.result : '') ? 'api_error' : null;
}

/** A step's error text that says the connection failed (another tool's, or Claude Code's without a result). */
export const NETWORK_ERROR = /\b(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH)\b|\bAPI Error\b/;

export function runClaude(options) {
  const {
    dir, prompt, system, model, env = {}, maxMinutes = 60, isHeld = () => false, log, onEvent = () => {}, spentMs = 0,
  } = options;
  // The account it runs on (src/accounts.mjs): the one given, else the manager's (Chiefmate's own short calls); never
  // the Codex account, where Claude Code doesn't run (the manager's in its place).
  const account = options.account?.codex ? managerClaudeAccount() : options.account ?? managerClaudeAccount();
  let accountVars;
  let hold = null;
  try {
    accountVars = accountEnv(account);
    hold = creditHold(account, { retry: true });
    if (hold) throw new Error(hold.note);
  } catch (error) {
    return { promise: Promise.resolve({ ok: false, canceled: false, interrupted: false, spentMs, text: '', error: error.message, tokens: {}, denials: [], ...(hold ? { noCredit: true } : {}) }), cancel() {}, interrupt: () => false, deliver: () => false, halt: () => false, pid: null, args: [] };
  }
  let systemFile = null;
  if (system) {
    systemFile = `${log}.instructions.md`;
    writeFileSync(systemFile, system);
  }
  const streaming = typeof options.nextTurn === 'function';
  const args = claudeArgs({ ...options, systemFile, streaming, maxBudget: account.api ? creditBudget(account) : null });

  const [file, before] = command();
  const launch = env.CHIEFMATE_RUN || env.CHIEFMATE_SESSION ? spawnBackground : spawn;
  const child = launch(file, [...before, ...args], { cwd: dir, env: environment({ ...env, ...accountVars }), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const logStream = log ? createWriteStream(log, { flags: 'a' }) : null;
  let cancelReason = null;
  let final = null;
  let stderr = '';
  let limitText = null; // Claude Code's warning that the plan's usage ran out
  let rejected = false; // the account's usage refused a call (rate_limit_event)
  let said = null; // the agent's own last words, not Claude Code's
  let mainModel = model;
  let cost = 0; // what Claude Code says this process spent so far
  let total = 0; // its last total, which in a resumed session has the earlier processes' calls too
  const answers = new Map(); // an API account's answers: their cost, estimated (for a process stopped before it says)
  let charged; // the account the usage readings went to (spentOn), for the consumption ledger
  const context = { used: 0, window: contextWindow(model), compactions: 0 };

  // The time limit counts only the time the agent works: while it waits for the owner, the clock stops.
  let spent = spentMs;
  let last = Date.now();
  const timer = setInterval(() => {
    const at = Date.now();
    if (!isHeld()) spent += workedSince(last, at);
    last = at;
    if (spent >= maxMinutes * 60_000) cancel(t('went over the time limit ({minutes} min)', { minutes: maxMinutes }));
  }, 5000);
  function cancel(reason = t('canceled')) {
    cancelReason = reason;
    stop(child);
  }

  // The actions under way (tool calls without their result yet): an interruption waits for them, so no command or
  // edit is cut in the middle and the session resumes cleanly. Nor does it stop the agent before the model first
  // answers: until then, this call's prompt may not be in the session yet, and a resume would go on without it.
  const inFlight = new Map(); // the call's id: whether it is only a wait
  let begun = false;
  let interrupting = null;
  let cutWaits = false;
  // Between two turns, nextTurn's promise not settled yet (the agent waits for the owner's next message, src/talk.mjs):
  // nothing is under way, so an interruption stops the process at once (idleCut), the session kept for --resume.
  let idle = false;
  let idleCut = false;
  // The final result in, no input to come and nothing said since: the process lives on only for the commands the agent
  // left running in the background (stopLingering).
  const stopLingering = !!options.stopLingering;
  let lingering = false;
  let answeredAt = 0;
  let lingerTimer = null;
  let lingerStopped = false;
  // Nothing under way that the interruption waits for.
  const settled = () => [...inFlight.values()].every(wait => cutWaits && wait);
  function interrupt(options = {}) {
    if (idle && !cancelReason && !idleCut && child.exitCode === null) {
      idleCut = true;
      stop(child);
      return true;
    }
    if (stopLingering && lingering && !cancelReason && child.exitCode === null) {
      // a process ending by itself right after its result is let end: only one still there is stopped
      if (!lingerTimer) {
        lingerTimer = setTimeout(() => {
          if (!lingering || cancelReason || child.exitCode !== null) return;
          lingerStopped = true;
          stop(child);
        }, Math.max(0, answeredAt + 2000 - Date.now()));
      }
      return true;
    }
    if (cancelReason || interrupting || child.exitCode !== null || final) return false;
    // patient (a message to hand over, not a pause): no cap, the actions under way always finish
    interrupting = options.patient ? true : setTimeout(() => stop(child), 120_000);
    cutWaits = !!options.cutWaits;
    if (begun && settled()) stop(child);
    return true;
  }

  // A turn to end with the process kept (deliver): Claude Code's interrupt goes once the actions under way finish, however
  // long they take (a needs-you --wait, a build, a request to the Windows administrator): none is ever cut for it. Only
  // once the interrupt is asked, with no end of the turn 2 minutes later, the process stops as interrupt() does (the
  // step resumes the session then).
  let inputOpen = streaming;
  let delivering = false;
  let cap = null; // the interrupt asked: the process stops if the turn has not ended by then
  let stopAsked = false;
  let cut = false; // the process stopped for a turn that did not end at the interrupt
  const userLine = text => `${JSON.stringify({ type: 'user', session_id: '', parent_tool_use_id: null, message: { role: 'user', content: [{ type: 'text', text }] } })}\n`;
  const capStop = ms => {
    clearTimeout(cap);
    cap = setTimeout(() => {
      cut = true;
      stop(child);
    }, ms);
  };
  const askStop = () => {
    if (stopAsked || !inputOpen) return;
    stopAsked = true;
    child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: `chiefmate-${Date.now()}`, request: { subtype: 'interrupt' } })}\n`);
    if (!cap) capStop(120_000);
  };
  function deliver() {
    if (!inputOpen || cancelReason || interrupting || child.exitCode !== null) return false;
    if (delivering) return true;
    delivering = true;
    if (begun && !inFlight.size) askStop();
    return true;
  }
  // The owner's Interrupt in a live conversation (src/talk.mjs): the turn going on ends now, actions under way cut, the
  // process kept (nextTurn then gives the wait for the owner). With no end of the turn 30 seconds later, the process
  // stops as interrupt() does. False when there is no turn going on (between turns, or no input to send to).
  function halt() {
    if (!inputOpen || idle || cancelReason || interrupting || child.exitCode !== null) return false;
    delivering = true;
    capStop(30_000);
    askStop();
    return true;
  }
  // The sums of the turns that ended in this process (one, without nextTurn).
  const sum = { turns: 0, durationMs: 0, subagents: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, denials: [] };

  child.stdin.on('error', () => {}); // the process ended before its input did
  if (streaming) child.stdin.write(userLine(prompt));
  else child.stdin.end(prompt);
  child.stderr.on('data', d => (stderr = (stderr + d).slice(-4000)));
  createInterface({ input: child.stdout }).on('line', line => {
    logStream?.write(`${line}\n`);
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (event.type === 'system' && event.subtype === 'init') {
      if (event.model) [mainModel, context.window] = [event.model, contextWindow(event.model)];
      const { tools: loaded, mcp_servers, skills, plugins, agents, memory_paths, additional_directories } = event;
      onEvent({ type: 'start', model: event.model, session: event.session_id, init: { tools: loaded, mcp_servers, skills, plugins, agents, memory_paths, additional_directories } });
    } else if (event.type === 'system' && event.subtype === 'compact_boundary') {
      context.compactions++;
      // asked for ("/compact", src/compaction.mjs) rather than forced at the auto-compact window
      if (event.compact_metadata?.trigger === 'manual') context.manual = (context.manual ?? 0) + 1;
      onEvent({ type: 'compact', trigger: event.compact_metadata?.trigger ?? 'auto', before: event.compact_metadata?.pre_tokens ?? null });
    } else if (event.type === 'assistant') {
      begun = true;
      lingering = false;
      // Claude Code went on by itself: a stop asked meanwhile waits for its next answer (asked again then)
      clearTimeout(lingerTimer);
      lingerTimer = null;
      if (account.api && event.message?.id) {
        const a = answers.get(event.message.id) ?? { written: 0 };
        a.written += JSON.stringify(event.message.content ?? '').length;
        a.usd = estimateCost(event.message.model, event.message.usage, a.written);
        answers.set(event.message.id, a);
      }
      // Claude Code's own message about the refused call (its "error", or a message no model wrote), not the agent's.
      const fromClaudeCode = event.error === 'rate_limit' || event.message?.model === '<synthetic>';
      for (const block of event.message?.content ?? []) {
        if (block.type === 'text' && block.text.trim()) {
          const limit = fromClaudeCode && limitWarning(block.text);
          if (limit) limitText = block.text.trim();
          else if (!fromClaudeCode) said = block.text.trim();
          onEvent({ type: 'say', text: block.text, ...(limit ? { limit: true } : {}) });
        }
        if (block.type === 'tool_use') {
          const wait = isWaitAction(block.name, block.input);
          inFlight.set(block.id, wait);
          onEvent({
            type: 'action', id: block.id, wait, tool: block.name, text: describeAction(block.name, block.input, dir), doing: describeDoing(block.name, block.input, dir), file: writtenFile(block.name, block.input),
            command: shellCommand(block.name, block.input),
            // a command left running in the background (a development server, a watcher)
            ...(block.input?.run_in_background === true ? { background: true } : {}),
          });
        }
      }
      // A wait started after the interruption was asked: cut as it starts.
      if (interrupting && cutWaits && inFlight.size && settled()) stop(child);
      // A subagent's turns fill its own context, not this one.
      const used = event.parent_tool_use_id ? 0 : contextOf(event.message?.usage);
      if (used && used !== context.used) {
        context.used = used;
        onEvent({ type: 'context', used, window: context.window });
      }
    } else if (event.type === 'user') {
      for (const block of event.message?.content ?? []) {
        if (block?.type !== 'tool_result') continue;
        inFlight.delete(block.tool_use_id);
        options.onToolResult?.(block);
        onEvent({ type: 'done', id: block.tool_use_id });
      }
      if (interrupting && settled()) stop(child);
      else if (delivering && begun && !inFlight.size) askStop();
    } else if (event.type === 'rate_limit_event') {
      if (event.rate_limit_info?.status === 'rejected') rejected = true;
      // kept on the account actually signed in to the folder (src/identity.mjs), or nowhere when no account shows it
      const spent = spentOn(account);
      charged = spent ?? null;
      if (spent) {
        recordUsage(event.rate_limit_info, spent);
        twinCheck();
      }
      onEvent({ type: 'usage', info: event.rate_limit_info, account: spent?.id ?? null });
    } else if (event.type === 'result') {
      final = event;
      // our own interrupt ends a turn as an error: not the agent's
      final.ourStop = stopAsked && !!event.is_error;
      // only what this result adds; the answers it covers need no estimate
      const added = resultCost(event, { total, resumed: !!options.session?.resume });
      if (added !== null) {
        cost += added;
        answers.clear();
      }
      total = Math.max(total, Number(event.total_cost_usd) || 0);
      const usage = event.usage ?? {};
      sum.turns += event.num_turns ?? 0;
      sum.durationMs += event.duration_ms ?? 0;
      sum.subagents += event.subagent_stats?.spawned ?? 0;
      sum.input += usage.input_tokens ?? 0;
      sum.output += usage.output_tokens ?? 0;
      sum.cacheRead += usage.cache_read_input_tokens ?? 0;
      sum.cacheWrite += usage.cache_creation_input_tokens ?? 0;
      // each refusal once, should a later turn list it again; told at once, not when the process ends
      const denied = [];
      for (const d of Array.isArray(event.permission_denials) ? event.permission_denials : []) {
        if (!d?.tool_use_id || !sum.denials.some(x => x.tool_use_id === d.tool_use_id)) denied.push(d);
      }
      sum.denials.push(...denied);
      if (denied.length) onEvent({ type: 'denied', denials: denied });
      // No input to come: the call has its answer, and the process lives on only for what runs in the background.
      if (!inputOpen) {
        [lingering, answeredAt] = [true, Date.now()];
        inFlight.clear(); // the model's turn is over: nothing of it is under way
        onEvent({ type: 'answered' });
      }
      const models = event.modelUsage ?? {};
      const reported = models[mainModel]?.contextWindow ?? Math.max(0, ...Object.values(models).map(m => m?.contextWindow || 0));
      if (reported > 0) {
        context.window = windows[mainModel] = reported;
        saveContextWindow(mainModel, reported);
      }
      if (inputOpen) nextOrEnd(event);
    }
  });

  // At the end of a turn with the process kept: the next turn's text goes in at once, or the input ends (the process
  // then ends by itself, once the commands it runs in the background finish, as without nextTurn).
  function nextOrEnd(event) {
    clearTimeout(cap);
    cap = null;
    delivering = false;
    inFlight.clear(); // the turn is over: a call cut by an interrupt never gets its result
    let next = null;
    if (!cancelReason && !interrupting) {
      try {
        // stopped: ended by deliver at a safe point, not by the agent itself
        next = options.nextTurn({ error: !!event.is_error && !event.ourStop, limit: !!limitText || rejected, stopped: !!event.ourStop });
      } catch (error) {
        console.error('Next turn:', error.message);
      }
    }
    stopAsked = false;
    // A promise: the process waits, its input open, until it gives the next turn (or null to end).
    if (typeof next?.then === 'function') {
      idle = true;
      next.then(text => text, () => null).then(text => {
        idle = false;
        if (!cancelReason && !idleCut && inputOpen && child.exitCode === null) send(text);
      });
      return;
    }
    send(next);
  }
  function send(next) {
    if (next) {
      [final, said, begun] = [null, null, false];
      child.stdin.write(userLine(next));
    } else {
      inputOpen = false;
      child.stdin.end();
    }
  }

  const promise = new Promise(resolve => {
    child.on('error', error => {
      clearInterval(timer);
      clearTimeout(interrupting);
      clearTimeout(cap);
      clearTimeout(lingerTimer);
      resolve({ ok: false, error: t("Couldn't start Claude Code: {error}", { error: error.message }) });
    });
    child.on('close', code => {
      clearInterval(timer);
      clearTimeout(interrupting);
      clearTimeout(cap);
      clearTimeout(lingerTimer);
      logStream?.end();
      const interrupted = !cancelReason && (idleCut || ((!!interrupting || cut) && !final) || !!final?.ourStop);
      const result = {
        ok: !!final && !final.is_error && !cancelReason && !interrupted,
        canceled: !!cancelReason,
        interrupted,
        spentMs: spent + (isHeld() ? 0 : Date.now() - last),
        text: typeof final?.result === 'string' && !final.ourStop ? final.result : '',
        turns: sum.turns,
        durationMs: sum.durationMs,
        session: final?.session_id,
        tokens: { input: sum.input, output: sum.output, cacheRead: sum.cacheRead, cacheWrite: sum.cacheWrite },
        context: { ...context },
        subagents: sum.subagents,
        end: final?.subtype ?? null,
        // The tool uses refused for lack of permission: { tool_name, tool_use_id, tool_input }.
        denials: sum.denials,
        // stopped after its result, with the commands it had left running in the background (stopLingering)
        ...(lingerStopped ? { leftRunning: true } : {}),
      };
      // The final result in the warning's words: Claude Code's, unless the call ended well with the agent's own answer.
      const ended = typeof final?.result === 'string' ? final.result.trim() : '';
      const ownWords = !!said && ended.includes(said);
      const warned = limitText ?? (limitWarning(ended) && (final?.is_error || !ownWords) ? ended : null);
      result.limit = warned || rejected ? { text: warned, rejected } : null;
      if (cancelReason) result.error = cancelReason;
      else if (interrupted) result.error = null;
      else if (!final) result.error = t('Claude Code ended without a result (exit code {code}). {output}', { code, output: clip(stderr, 600) });
      else if (final.is_error) result.error = t('Ended with an error ({kind}). {output}', { kind: final.subtype ?? '?', output: clip(final.result ?? '', 600) });
      // Claude Code could not reach the model (no connection, the API failing): the agent did not end its work
      if (!cancelReason && !interrupted && final?.is_error && !result.limit) {
        const kind = apiErrorKind(final);
        if (kind) result.apiError = kind;
      }
      if (account.api) {
        const refused = !result.ok && creditRefused(`${result.error ?? ''} ${final?.is_error ? ended : ''}`);
        if (refused) result.noCredit = true;
        addCredit(account, { usd: cost + [...answers.values()].reduce((sum, a) => sum + a.usd, 0), refused });
      }
      // every call goes to the consumption ledger (src/consumption.mjs), tagged by its caller ("spend"; none: a short call)
      if (options.spend !== false) {
        recordSpend(spendEntry({
          spend: options.spend ?? {}, result, account: (charged === undefined ? spentOn(account) : charged)?.id ?? null,
          model: mainModel, effort: options.effort ?? null, resumed: !!options.session?.resume,
        }));
      }
      resolve(result);
    });
  });

  return { promise, cancel, interrupt, deliver, halt, pid: child.pid, args };
}

/**
 * What an agent did, read from its step's log (the .jsonl Claude Code writes, as runClaude saves it), from a byte
 * offset on: only whole lines. Returns { items, next } (the offset to read from next time). Each item:
 * { type: 'action', tool, text } or { type: 'say', text }. With no offset and a long log, only its end is read.
 */
export function readFeed(file, dir, from = null, tail = 1_000_000) {
  if (!existsSync(file)) return { items: [], next: 0 };
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const start = from == null ? Math.max(0, size - tail) : Math.min(Math.max(0, Number(from) || 0), size);
    const length = Math.min(size - start, 4_000_000);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, start);
    const end = buffer.lastIndexOf(10) + 1; // only whole lines: the last one may still be being written
    let first = 0;
    if (from == null && start > 0) first = buffer.indexOf(10) + 1; // started in the middle of a line
    const items = [];
    for (const line of buffer.subarray(first, end).toString('utf8').split('\n')) {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.type === 'chiefmate_action' && typeof event.text === 'string') {
        items.push({ type: 'action', text: event.text });
        continue;
      }
      if (event.type !== 'assistant' || event.parent_tool_use_id) continue;
      for (const block of event.message?.content ?? []) {
        if (block.type === 'text' && block.text.trim()) items.push({ type: 'say', text: clip(block.text, 4000) });
        if (block.type === 'tool_use') items.push({ type: 'action', tool: block.name, text: describeAction(block.name, block.input, dir) });
      }
    }
    return { items, next: start + end };
  } finally {
    closeSync(fd);
  }
}
