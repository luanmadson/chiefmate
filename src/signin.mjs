// The manager's assisted sign-in of a Claude account ("node src/cli.mjs account-login <id> --assist"), through the
// server on this computer (never from the remote access nor from a crew step, like the app's Sign in button). It opens
// a window on this computer with Claude Code's own sign-in ("claude auth login --claudeai", "--email" filling in the
// address), whose page opens in a private window of the owner's default browser (Firefox's private window, Chrome's
// incognito...), never the owner's usual profile, which may be signed in to another account: Claude Code opens the page with the program in BROWSER, called with
// the address as its only argument (scripts/signin-browser.cmd, which hands it to "cli.mjs signin-browser"). The owner
// gets an urgent notice saying what to do: sign in with the expected account and authorize. Once Claude Code is done,
// Chiefmate reads who signed in (src/identity.mjs) and checks it: the identity pinned, or, with none, one no other
// account has, of the plan and e-mail expected when given. Right: pinned, the hold lifted, the manager and the owner
// told. Wrong: nothing switched (the account's own folder is held as "changed"), an urgent notice and the manager told;
// Chiefmate never signs out nor touches the credentials. The sign-in of a folder never changes while a step, the
// manager's answer or a live session runs on it: the manager waits for a gap, or signs in to a fresh folder ("--dir"),
// which the account is pointed at once verified. The move ("--move") is that for an account on Claude Code's own folder,
// shared with the owner's terminal: a fresh folder (<home>/.claude-<id>), the sign-in checked, then "config_dir" written
// with the account's "legacy" mark (src/accounts.mjs), so its data, history and claude.ai reading stay, and the user's
// own Claude Code setup it had (settings, CLAUDE.md, MCP servers...) is carried over (carryUserSetup). No password is
// ever seen nor kept, and of the expected e-mail only a hash, until the sign-in ends.
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountHome, accountLabel, codexRefusal, findAccount, knownHomes, listAccounts, sameFolder } from './accounts.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { defaultBrowser, privateArgs, startDetached } from './defaultbrowser.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { assistNotice, assistView, changeRecords, identityRead, identityStore, identityText, maskEmail, pendingAssist, tellOwner } from './identity.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { ROOT, clip, now, readJson, writeJson } from './util.mjs';

/** The program Claude Code is given as BROWSER: it hands the page's address to "cli.mjs signin-browser". */
export const BROWSER_SCRIPT = path.join(ROOT, 'scripts', 'signin-browser.cmd');
/** The only pages the sign-in window opens: Claude's and Anthropic's, over https. */
const SIGN_IN_HOST = /^(?:[a-z0-9-]+\.)*(?:claude\.ai|claude\.com|anthropic\.com)$/i;
const KEEP = 20;

/** A hash of an e-mail, to check the one that signs in against the one expected without keeping it. */
export const emailHash = email => createHash('sha256').update(`email\n${String(email ?? '').trim().toLowerCase()}`).digest('hex').slice(0, 32);

/**
 * Where an account's assisted sign-in goes: { dir, fresh }. Its own folder (in place), or with "move" or "dir" a fresh
 * one (by default <home>/.claude-<id>, like ~/.claude-max), which the account is pointed at once verified. Refused: in
 * place on Claude Code's own folder (shared with the owner's terminal), and a fresh folder that is Claude Code's own or
 * another account's.
 */
export function signInFolder(config, account, { move = false, dir = null } = {}, home = os.homedir()) {
  if (!move && !dir) {
    if (!account.configDir) throw new Error(`The Claude account ${accountLabel(account)} is on Claude Code's own folder (~/.claude), shared with the owner's terminal: never signed in there. Move it to a folder of its own: node src/cli.mjs account-login ${account.id} --assist --move`);
    return { dir: account.configDir, fresh: false };
  }
  const target = path.resolve(String(dir || path.join(home, `.claude-${account.id}`)));
  if (account.configDir && sameFolder(target, account.configDir)) throw new Error(`${target} is already the folder of ${accountLabel(account)}: sign in there without --move, or give --dir <another folder>.`);
  const taken = knownHomes(config, home).find(h => sameFolder(h, target));
  if (taken) throw new Error(sameFolder(taken, path.join(home, '.claude')) ? `${target} is Claude Code's own folder, shared with the owner's terminal: choose a fresh one.` : `${target} is another Claude account's folder: choose a fresh one.`);
  return { dir: target, fresh: true };
}

/**
 * What runs on a folder now, in a few words each: the crew's steps (steps: [{ run, title, configDir }]), the live
 * sessions (sessions: [{ id, name, configDir }]) and the manager's answer (manager: { responding, configDir }).
 */
export function folderUsers(dir, { steps = [], sessions = [], manager = null } = {}) {
  return [
    ...steps.filter(s => sameFolder(s.configDir, dir)).map(s => `the step of run ${s.run}${s.title ? ` (${s.title})` : ''}`),
    ...sessions.filter(s => sameFolder(s.configDir, dir)).map(s => `the live session ${s.name ?? s.id}`),
    ...(manager?.responding && sameFolder(manager.configDir, dir) ? ["the manager's answer"] : []),
  ];
}

/** What the sign-in expects: { email (masked), emailHash, plan }, from the manager's --email and --expect-plan. */
export function expectation({ email = null, expectPlan = null } = {}) {
  const address = String(email ?? '').trim();
  if (address && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new Error(`Not an e-mail address: ${address}`);
  const plan = clip(String(expectPlan ?? '').trim().toLowerCase(), 40) || null;
  return { email: address ? maskEmail(address) : null, emailHash: address ? emailHash(address) : null, plan };
}

/**
 * Starts an account's assisted sign-in: checks where it goes (signInFolder) and that nothing runs there when in place
 * (users(dir): folderUsers), keeps it in the account's record ("assist", which holds its crew while in place), opens
 * the window (open(title, args): the console of "cli.mjs account-login <id> --assist-window") and tells the owner (an
 * urgent notification; the notice is identityNotices'). place: "private" (a private browser window) or "profile" (the
 * account's own claude.ai reading profile). Returns { account, dir, fresh, opened, expect }.
 */
export function startAssist(id, { email = null, expectPlan = null, move = false, dir = null, place = 'private', by = 'manager' } = {}, { config = loadConfig(), users = () => [], open, store = identityStore, at = now(), home = os.homedir(), tell = notifyOwner, alarm = tellOwner } = {}) {
  const account = findAccount(config, id);
  if (!String(id ?? '').trim() || account.missing) throw new Error(`Unknown Claude account: ${String(id ?? '')} (the ids: node src/cli.mjs accounts)`);
  if (account.codex) throw new Error(codexRefusal(account));
  if (!['private', 'profile'].includes(place)) throw new Error('The sign-in page opens in a private window ("private") or the account\'s reading profile ("profile").');
  const expect = expectation({ email, expectPlan });
  const folder = signInFolder(config, account, { move, dir }, home);
  if (!folder.fresh) {
    const busy = users(folder.dir);
    if (busy.length) throw new Error(`Not now: ${busy.join(', ')} ${busy.length > 1 ? 'run' : 'runs'} on ${folder.dir}, and its sign-in never changes under them. Wait for a gap, or sign in to a fresh folder (--dir <folder>), which the account is pointed at once verified.`);
  }
  const { result: assist } = changeRecords(records => {
    const r = records[account.id];
    const before = r.assist;
    if (before) r.assists = [...(r.assists ?? []), { ...before, ...(pendingAssist(r, at) ? { status: 'replaced', ended: at } : {}) }].slice(-KEEP);
    r.assist = { status: 'waiting', since: at, by, dir: folder.dir, fresh: folder.fresh, move: !!move, place, expect };
    return r.assist;
  }, { config, at, store, tell: alarm });
  if (folder.fresh) mkdirSync(folder.dir, { recursive: true });
  const args = ['account-login', account.id, '--assist-window', '--dir', folder.dir, '--place', place, ...(email ? ['--email', String(email).trim()] : [])];
  const opened = open(t('Sign in to {name}', { name: account.name }), args);
  try {
    tell(account, assistView({ assist }, at));
  } catch (error) {
    console.error('Sign-in:', error.message);
  }
  return { account: account.id, dir: folder.dir, fresh: folder.fresh, opened, expect: { email: expect.email, plan: expect.plan } };
}

/** The owner's urgent notification of an assisted sign-in waiting for them or refused (assistNotice's words). */
export function notifyOwner(account, assist) {
  const n = assistNotice(account, assist);
  if (n && n.level === 'urgent') notify(n.title, n.text, 'chiefmate:usage', { urgent: true });
}

/**
 * The environment the sign-in window gives Claude Code: its folder, and the page opened by BROWSER_SCRIPT (with this
 * Node.js), in the place asked for.
 */
export const signInEnv = (dir, { place = 'private', account = null } = {}) => ({
  CLAUDE_CONFIG_DIR: dir, BROWSER: BROWSER_SCRIPT, CHIEFMATE_NODE: process.execPath, CHIEFMATE_SIGNIN_PLACE: place, ...(account ? { CHIEFMATE_SIGNIN_ACCOUNT: account } : {}),
});

/** The private window of a browser: { exe, args } for Edge (InPrivate), Chrome and its kin (incognito) or Firefox, or null. */
export const privateWindow = exe => (exe ? privateArgs(exe) : null);

/**
 * The browser of the private sign-in window: the owner's default one (Firefox, Chrome...) when it has a private window;
 * only when Windows' default can't be read or has none, the reading browser (fallback(): Edge or Chrome), as before.
 */
export function signInBrowser({ browser = defaultBrowser(), fallback = () => null } = {}) {
  return browser?.exe && privateArgs(browser.exe) ? browser.exe : fallback();
}

/**
 * Opens Claude Code's sign-in page (the BROWSER it was given): only an https page of Claude or Anthropic, in a private
 * window of the owner's default browser (privateWindow(browser), see signInBrowser), or on the account's reading profile
 * (profile(url): place "profile"). Private on purpose: the owner's usual profile may be signed in to another account.
 * CHIEFMATE_SIGNIN_RECORD (tests): the address is written to that file and nothing opens. Returns where it opened.
 */
export function openSignInPage(url, { place = 'private', browser = null, profile = null, start = startDetached, record = process.env.CHIEFMATE_SIGNIN_RECORD } = {}) {
  let page;
  try {
    page = new URL(String(url ?? ''));
  } catch {
    throw new Error('Not an address: nothing opened.');
  }
  if (page.protocol !== 'https:' || !SIGN_IN_HOST.test(page.hostname)) throw new Error(`Not a Claude sign-in page (${page.hostname}): nothing opened.`);
  if (record) {
    appendFileSync(record, `${JSON.stringify({ url: page.href, place })}\n`);
    return 'recorded';
  }
  if (place === 'profile' && profile) {
    profile(page.href);
    return 'profile';
  }
  const win = privateWindow(browser);
  if (!win) throw new Error('No browser with a private window found: nothing opened. Copy the address Claude Code shows into a private window yourself.');
  start(win.exe, [...win.args, page.href]);
  return 'private';
}

/**
 * Checks who an assisted sign-in brought (stdout: "claude auth status --json" in its folder) against what is expected:
 * the account's pin, or, with none, an identity no other account shows or pinned; and the plan and e-mail expected.
 * Returns { status: "unread" | "signed_out" | "right" | "wrong", identity, reasons, other }.
 */
export function checkSignIn(stdout, { account, accounts = [], records = {}, expect = {} }) {
  const read = identityRead(stdout);
  if (!read.ok) return { status: 'unread' };
  if (!read.signedIn) return { status: 'signed_out' };
  const id = read.identity;
  const r = records[account.id] ?? {};
  const reasons = [];
  let other = null;
  if (r.pin) {
    if (r.pin.fingerprint !== id.fingerprint) reasons.push(`not the identity pinned (${identityText(r.pin)})`);
  } else {
    other = accounts.find(b => b.id !== account.id && [records[b.id]?.signedIn === false ? null : records[b.id]?.seen?.fingerprint, records[b.id]?.pin?.fingerprint].includes(id.fingerprint)) ?? null;
    if (other) reasons.push(`the same identity as the account ${accountLabel(other)}'s`);
  }
  if (account.api && !id.api) reasons.push('a plan signed in, not the Claude Console');
  if (!account.api && expect.plan && ![id.plan, id.tier].some(v => v && String(v).toLowerCase().includes(expect.plan))) reasons.push(`plan ${id.plan ?? 'unknown'}, not ${expect.plan}`);
  if (expect.emailHash) {
    let email = '';
    try {
      email = JSON.parse(String(stdout)).email ?? '';
    } catch {
      // read above already
    }
    if (emailHash(email) !== expect.emailHash) reasons.push(`another e-mail than ${expect.email}`);
  }
  return { status: reasons.length ? 'wrong' : 'right', identity: id, reasons, other: other?.id ?? null };
}

/**
 * The settings with an account pointed at a folder of its own ("config_dir"), keeping it the account whose records
 * predate accounts ("legacy": true) when it was: its data, history and claude.ai reading stay where they are. Settings
 * with no "accounts" list get one, with that account.
 */
export function pointAccount(config, account, dir) {
  const next = structuredClone(config);
  if (!Array.isArray(next.accounts) || !next.accounts.length) next.accounts = [{ id: account.id, name: account.name }];
  const entry = next.accounts.find(e => String(e?.id ?? '').trim().toLowerCase() === account.id);
  if (!entry) throw new Error(`The Claude account ${account.id} is not in the settings' "accounts".`);
  entry.config_dir = dir;
  if (account.legacy) {
    for (const e of next.accounts) if (e !== entry) delete e.legacy;
    entry.legacy = true;
  }
  return next;
}

// What of the user's own Claude Code setup a fresh folder gets from the one the account ran on: its files and folders
// (never its conversations, its sign-in or its caches), and, of its global settings (.claude.json), only these keys.
const SETUP_FILES = ['settings.json', 'CLAUDE.md'];
const SETUP_DIRS = ['agents', 'commands', 'skills', 'output-styles'];
const SETUP_KEYS = ['theme', 'hasCompletedOnboarding', 'lastOnboardingVersion', 'mcpServers', 'editorMode'];
const TRUST_KEYS = ['hasTrustDialogAccepted', 'hasCompletedProjectOnboarding'];

/**
 * Carries the user's own Claude Code setup into a fresh folder, so the account's interactive sessions start as before
 * (no first-run screens, the folders already trusted, the same settings, CLAUDE.md and MCP servers): from the folder
 * "from" (globalFile: its .claude.json; ~/.claude.json for Claude Code's own folder), SETUP_FILES and SETUP_DIRS missing
 * in "to", and SETUP_KEYS and each project's TRUST_KEYS missing in its .claude.json. Nothing that is already there is
 * replaced. Returns what was carried.
 */
export function carryUserSetup(from, to, { globalFile = path.join(from, '.claude.json') } = {}) {
  const carried = [];
  for (const name of [...SETUP_FILES, ...SETUP_DIRS]) {
    const source = path.join(from, name);
    const target = path.join(to, name);
    if (!existsSync(source) || existsSync(target)) continue;
    cpSync(source, target, { recursive: true, errorOnExist: false, force: false });
    carried.push(name);
  }
  const old = readJson(globalFile, null);
  if (old && typeof old === 'object') {
    const file = path.join(to, '.claude.json');
    const next = readJson(file, {}) ?? {};
    let changed = false;
    for (const key of SETUP_KEYS) {
      if (old[key] === undefined || next[key] !== undefined) continue;
      next[key] = old[key];
      carried.push(key);
      changed = true;
    }
    const trusted = Object.entries(old.projects ?? {}).filter(([, p]) => p && TRUST_KEYS.some(k => p[k] === true));
    for (const [dir, p] of trusted) {
      next.projects ??= {};
      const mine = (next.projects[dir] ??= {});
      for (const k of TRUST_KEYS) {
        if (p[k] === true && mine[k] === undefined) {
          mine[k] = true;
          changed = true;
        }
      }
    }
    if (trusted.length) carried.push(`trust of ${trusted.length} folder(s)`);
    if (changed) writeJson(file, next);
  }
  return carried;
}

/**
 * Checks an account's assisted sign-in waiting for the owner (read(dir): "claude auth status --json" in its folder,
 * resolving with its stdout). exited: the window's Claude Code ended (its exit code): with no one signed in, the sign-in
 * failed; without it (a later look), it still waits. Right: the identity pinned ("verified"), the event and the hold
 * ended, and for a fresh folder the account pointed at it (save(pointAccount(...))) and the user's setup carried.
 * Wrong: nothing switched, in place the folder held as "changed" (refused). The manager hears of the result (news
 * "account_signin") and the owner gets the notice (identityNotices). Returns { status, account, dir, fresh, identity,
 * reasons, carried }.
 */
export async function verifyAssist(id, { exited = null } = {}, { config = loadConfig(), read, save = saveConfig, store = identityStore, at = now(), home = os.homedir(), tell = tellResult, alarm = tellOwner, carry = carryUserSetup } = {}) {
  const account = findAccount(config, id);
  if (!String(id ?? '').trim() || account.missing || account.codex) throw new Error(`Unknown Claude account: ${String(id ?? '')}`);
  const waiting = store.read(account)?.assist;
  if (!waiting || waiting.status !== 'waiting') return { status: waiting?.status ?? 'none', account: account.id };
  const stdout = await read(waiting.dir);
  const accounts = listAccounts(config);
  const { result } = changeRecords((records) => {
    const r = records[account.id];
    const a = r.assist;
    if (!a || a.status !== 'waiting' || a.since !== waiting.since) return { status: a?.status ?? 'none' };
    const check = checkSignIn(stdout, { account, accounts, records, expect: a.expect ?? {} });
    if (check.status === 'unread' || check.status === 'signed_out') {
      if (exited === null || exited === undefined) return { status: 'waiting' };
      Object.assign(a, { status: 'failed', ended: at, reason: check.status === 'signed_out' ? 'no one signed in' : "Claude Code's answer could not be read" });
      return { status: 'failed', reasons: [a.reason] };
    }
    const seen = { ...check.identity };
    delete seen.at;
    Object.assign(a, { seen, ended: at });
    if (check.status === 'wrong') {
      a.status = 'wrong';
      a.reason = check.reasons.join('; ');
      if (!a.fresh) {
        // in place: the folder now shows the wrong account, held as "changed" until signed in again or confirmed
        Object.assign(r, { checked: at, signedIn: true, seen: { ...seen, at } });
        if (!r.pin) r.refused = seen;
      }
      return { status: 'wrong', identity: seen, reasons: check.reasons };
    }
    if (a.fresh) save(pointAccount(config, account, a.dir));
    a.status = 'verified';
    Object.assign(r, { checked: at, signedIn: true, seen: { ...seen, at } });
    delete r.refused;
    r.confirmations = [...(r.confirmations ?? []), { at, by: 'verified', event: r.event?.kind ?? null, before: r.pin ?? null, now: seen }].slice(-KEEP);
    r.pin = { ...seen, at, by: 'verified' };
    if (r.event) {
      r.ended = [...(r.ended ?? []), { ...r.event, ended: at, by: 'verified' }].slice(-KEEP);
      delete r.event;
    }
    return { status: 'verified', identity: seen };
  }, { config, at, store, tell: alarm });
  const out = { ...result, account: account.id, dir: waiting.dir, fresh: !!waiting.fresh, reasons: result.reasons ?? [] };
  if (out.status === 'verified' && waiting.fresh) {
    try {
      const from = accountHome(account, home);
      out.carried = carry(from, waiting.dir, { globalFile: account.configDir ? path.join(from, '.claude.json') : path.join(home, '.claude.json') });
    } catch (error) {
      out.carried = [];
      out.carryError = error.message;
    }
  }
  if (['verified', 'wrong', 'failed'].includes(out.status)) {
    try {
      tell(account, out, { config });
    } catch (error) {
      console.error('Sign-in:', error.message);
    }
  }
  return out;
}

/** The manager's news of an assisted sign-in's result (the event "account_signin"). */
export function resultNews(account, out, config = {}) {
  const owner = config.owner || 'the owner';
  const label = accountLabel(account);
  if (out.status === 'verified') {
    return `The assisted sign-in of the Claude account ${label} is verified: ${identityText(out.identity)}, pinned${out.fresh ? `; the account now runs on its own folder ${out.dir} (its data, history and claude.ai reading stay; your conversation and the live sessions go on, carried)${out.carried?.length ? `; carried from its previous folder: ${out.carried.join(', ')}` : ''}${out.carryError ? `; its setup could not be carried (${out.carryError}): ${owner}'s interactive sessions on it may show Claude Code's first-run screens` : ''}` : ''}. Its crew's runs go on. ${owner} got a notice.`;
  }
  if (out.status === 'wrong') {
    return `The assisted sign-in of the Claude account ${label} brought the wrong account: ${identityText(out.identity)} (${out.reasons.join('; ')}). Nothing was switched${out.fresh ? ` (the fresh folder ${out.dir} is left as it is, the account still on its folder)` : '; its folder now shows that account, so its crew waits ("changed")'}. Chiefmate never signs out nor touches the credentials. Tell ${owner} in one line and start it again with the right account (node src/cli.mjs account-login ${account.id} --assist ...).`;
  }
  return `The assisted sign-in of the Claude account ${label} ended with no one signed in (${out.reasons.join('; ') || 'the window closed'}). Nothing changed.`;
}

/** Tells an assisted sign-in's result: the manager's news, and the owner's urgent notification when wrong. */
export function tellResult(account, out, { config } = {}) {
  reportEvent('account_signin', resultNews(account, out, config), { config, urgent: out.status !== 'verified' });
  // in its own folder, the "changed" alarm tells the owner (src/identity.mjs)
  if (out.status === 'wrong' && out.fresh) notifyOwner(account, { status: 'wrong', fresh: true, since: now(), seen: out.identity, expect: {} });
}

/** An assisted sign-in for the command line, in one line. */
export function assistLine(view) {
  if (!view) return '';
  const where = view.fresh ? ` (fresh folder ${view.dir})` : '';
  const when = formatDateTime(view.ended ?? view.since);
  return `assisted sign-in ${view.status} ${when}${where}${view.seen ? `: ${identityText(view.seen)}` : ''}${view.reason ? ` (${view.reason})` : ''}`;
}
