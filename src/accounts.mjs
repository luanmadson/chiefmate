// The Claude accounts Chiefmate works with. Each one has its own Claude Code configuration folder (CLAUDE_CONFIG_DIR),
// so its sign-in, its conversations and its usage (the plan's 5-hour window and week) are its own. Each project stays on
// one account ("projects.<id>.account"; without it, the default one), and so do the manager's conversation
// ("manager_account") and each live session (its profile's "account", else its project's). Chiefmate never moves the
// crew's work to another account by itself when one runs out: moving a project, the manager's conversation or the new
// sessions is the manager's to do when the work needs it, with a reason, the owner told (account-use, src/switch.mjs).
// Only one answer of the manager, or one new live session not on an account of its own, takes another account with
// usage left while its own is out (accountFor in src/switch.mjs), the owner told in one line.
// Beside them, the Codex account (an entry with "kind": "codex", codexAccount): the plan of the Codex CLI, in its own
// folder (CODEX_HOME). A project put on it runs its crew's steps on Codex, within that plan's 5-hour window and week
// (src/codexaccount.mjs); an active Codex account may take the manager's conversation. Final reviews and
// live sessions of Claude Code default to Claude. A project can select Codex for manager reviews with review_tool.
// On standby ("standby": true) until the owner turns it on: then
// a project goes there only for a test (account-use --test, src/switch.mjs).
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from './config.mjs';
import { t } from './i18n.mjs';
import { DATA } from './util.mjs';

/** The id of the one account of settings without "accounts": Claude Code's own configuration, as before accounts. */
export const MAIN = 'main';
const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/**
 * An API account's terms, from its entry ("kind": "api"): { credit (the plan's monthly API credit, in dollars, or null),
 * day (of the month it renews, or null), parallel (its runs at once, 1 without "max_parallel": they share the credit) }.
 */
function apiTerms(entry) {
  const credit = Number(entry.monthly_credit);
  const day = Number(entry.renews_on);
  return {
    credit: Number.isFinite(credit) && credit > 0 ? credit : null, day: Number.isInteger(day) && day >= 1 && day <= 31 ? day : null,
    parallel: Math.max(1, Math.floor(Number(entry.max_parallel)) || 1),
  };
}

/** The settings, or none when they can't be read now (a file being edited): then only the main account. */
function settings(config) {
  if (config) return config;
  try {
    return loadConfig();
  } catch {
    return {};
  }
}

/**
 * The accounts: [{ id, name, configDir (null: Claude Code's own, ~/.claude), default, legacy }]. From "accounts":
 * [{ "id": "team", "name": "Team seat" }, { "id": "personal", "name": "Personal", "config_dir": "<folder>" }], the
 * default one named by "default_account" (else the first); an entry without a valid id, or with an id seen before, is
 * left out. With no list, one account: MAIN, on Claude Code's own configuration. "legacy" marks the account whose
 * records predate accounts (legacyAccount): the entry with "legacy": true (the move to a folder of its own writes it),
 * else the first one on Claude Code's own configuration. An entry with "kind": "api" is an API account: "api" (apiTerms)
 * marks it. It spends the plan's monthly API credit (src/credit.mjs), signed in with the Claude Console, and only takes
 * the crew's steps of the projects put on it: it is never the default nor the legacy account, nor the manager's, nor a
 * live session's (that credit doesn't cover interactive use).
 */
export function listAccounts(config, { implicit = true } = {}) {
  const c = settings(config);
  const accounts = [];
  let marked = null;
  for (const a of Array.isArray(c.accounts) ? c.accounts : []) {
    const id = String(a?.id ?? '').trim().toLowerCase();
    // the Codex account is no Claude account (codexAccount)
    if (isCodexEntry(a)) continue;
    const api = String(a?.kind ?? '').trim().toLowerCase() === 'api';
    if (!ID.test(id) || accounts.some(x => x.id === id) || (api && id === MAIN)) continue;
    const dir = typeof a.config_dir === 'string' && a.config_dir.trim() ? path.resolve(a.config_dir.trim()) : null;
    accounts.push({ id, name: String(a.name ?? '').trim() || id, configDir: dir, ...(api ? { api: apiTerms(a) } : {}) });
    if (a.legacy === true && !api) marked ??= accounts.at(-1);
  }
  // The legacy default keeps older settings working. It is never an
  // owner's choice of a spare for an answer on another tool.
  if (implicit && !accounts.some(a => !a.api)) accounts.unshift({ id: MAIN, name: t('Claude account'), configDir: null });
  const plans = accounts.filter(a => !a.api);
  const chosen = plans.find(a => a.id === String(c.default_account ?? '').trim().toLowerCase()) ?? plans[0];
  const legacy = marked ?? plans.find(a => !a.configDir) ?? null;
  return accounts.map(a => ({ ...a, default: a === chosen, legacy: a === legacy }));
}

const isCodexEntry = entry => String(entry?.kind ?? '').trim().toLowerCase() === 'codex';

/**
 * The Codex account: the first entry of "accounts" with "kind": "codex" and a valid id no Claude account has, as
 * { id, name, configDir (its Codex folder, CODEX_HOME; null: Codex's own, ~/.codex), codex: { standby, model, effort } },
 * or null. model and effort: what its steps run with when the member's own is a Claude model or a level Codex lacks
 * (Chiefmate starts Codex without the owner's own Codex settings).
 */
export function codexAccount(config) {
  const c = settings(config);
  const claude = new Set(listAccounts(c).map(a => a.id));
  for (const a of Array.isArray(c.accounts) ? c.accounts : []) {
    if (!isCodexEntry(a)) continue;
    const id = String(a?.id ?? '').trim().toLowerCase();
    if (!ID.test(id) || claude.has(id)) continue;
    const text = v => (typeof v === 'string' && v.trim() ? v.trim() : null);
    return {
      id, name: String(a.name ?? '').trim() || id, configDir: text(a.config_dir) ? path.resolve(text(a.config_dir)) : null, default: false, legacy: false,
      codex: { standby: a.standby === true, model: text(a.model), effort: text(a.effort) },
    };
  }
  return null;
}

/** The message that refuses a Claude Code use of the Codex account: its sign-in, its usage page, a session. */
export const codexRefusal = account => t('{account} is the Codex account: Claude Code never runs on it. Its sign-in is Codex\'s own ("codex login", in its folder {folder}).', {
  account: account.name, folder: account.configDir ?? path.join(os.homedir(), '.codex'),
});

/**
 * The account whose records predate accounts: its usage, spending samples and claude.ai reading stay in the data
 * folder itself (accountData), the reading on the browser profile from before accounts; and the free resets, costs and
 * queue waits recorded with no account, and the live sessions from before accounts, are its own. It is the one on
 * Claude Code's own configuration, and it stays that account once it has a folder of its own (its entry's "legacy":
 * true). With none (every account had its own folder from the start), the default one.
 */
export function legacyAccount(config) {
  const list = listAccounts(config);
  return list.find(a => a.legacy) ?? list.find(a => a.default);
}

/**
 * The accounts of the "accounts" list on Claude Code's own folder (~/.claude, no "config_dir"): it is shared with the
 * owner's terminal, so a sign-in there replaces the account with whichever signs in. They keep working, flagged (a
 * notice, a line for the manager), until each gets a folder of its own. Settings with no list (one account, as before
 * accounts) flag nothing.
 */
export function sharedAccounts(config) {
  const c = settings(config);
  const listed = new Set((Array.isArray(c.accounts) ? c.accounts : []).map(a => String(a?.id ?? '').trim().toLowerCase()));
  return listAccounts(c).filter(a => !a.api && !a.configDir && listed.has(a.id));
}

/** Whether the settings list more than one account (the app and the manager then name the account of each thing). */
export const manyAccounts = config => listAccounts(config).length > 1;

export const defaultAccount = config => listAccounts(config).find(a => a.default);

/**
 * The account an id names. A missing id is the default one; an id not in the list comes back with "missing", so
 * nothing runs on it (accountEnv refuses it) and no other account is used in its place.
 */
export function findAccount(config, id) {
  const list = listAccounts(config);
  const want = String(id ?? '').trim().toLowerCase();
  if (!want) return list.find(a => a.default);
  const codex = codexAccount(config);
  return list.find(a => a.id === want) ?? (codex?.id === want ? codex : null) ?? { id: want, name: want, configDir: null, default: false, missing: true };
}

/**
 * A live session's account (src/sessions.mjs): the one recorded when it opened; a session from before accounts ran
 * on the account of that time (legacyAccount), where its conversation is, so it stays there.
 */
export function sessionAccount(config, session) {
  const c = settings(config);
  if (session?.account) return findAccount(c, session.account);
  return legacyAccount(c);
}

/**
 * The account a live session opens on (the owner's own work: a session, "Work now", the agent in charge): the owner's
 * choice, else its profile's "account", else its project's "sessions_account", else the general "sessions_account",
 * else its project's account, else the default. So the crew may work on one account while the owner's sessions keep
 * to another. A project on an API account (its steps' only) opens its sessions on the default one; an API account
 * named for sessions comes back as it is, for the caller to refuse.
 */
export function openingAccount(config, profile, chosen = null) {
  const c = settings(config);
  if (chosen) return findAccount(c, chosen);
  if (profile?.account) return findAccount(c, profile.account);
  const own = (profile?.project ? c.projects?.[profile.project]?.sessions_account : null) ?? c.sessions_account;
  if (own) return findAccount(c, own);
  const account = profile?.project ? projectAccount(c, profile.project) : null;
  return account && !account.api && !account.codex ? account : findAccount(c, null);
}

/**
 * Whether a live session's account is set on purpose, so no other one takes its place while it is out (accountFor in
 * src/switch.mjs): the owner's choice, its profile's "account", or its project's own ("account" or "sessions_account").
 */
export function ownAccount(config, profile, chosen = null) {
  const project = profile?.project ? settings(config).projects?.[profile.project] : null;
  const kind = project?.account ? findAccount(config, project.account) : null;
  return !!(chosen || profile?.account || project?.sessions_account || (kind && !kind.api && !kind.codex));
}

/**
 * The tool a project's "Work now" opens with (src/worknow.mjs): Codex for a project on the Codex account (its crew's
 * steps run there), else Claude Code. Its "sessions_account" stays the Claude account of its Claude Code sessions, the
 * other choice a click away (the app's More): the Codex account is never a live session's (src/switch.mjs).
 */
export const workTool = (config, projectId) => (settings(config).projects?.[projectId]?.account && projectAccount(config, projectId)?.codex ? 'codex' : 'claude');

/** A project's account: "projects.<id>.account", else the default one. */
export const projectAccount = (config, projectId) => findAccount(settings(config), settings(config).projects?.[projectId]?.account);

/** The manager's conversation. A standby Codex account and API credit cannot take it. */
export function managerAccount(config) {
  const c = settings(config);
  const account = findAccount(c, c.manager_account);
  return account.api || account.codex?.standby ? defaultAccount(c) : account;
}

/** The Claude account for short calls and any Claude steps or reviews of projects on Codex. */
export function managerClaudeAccount(config) {
  const c = settings(config);
  const account = managerAccount(c);
  return account.codex ? defaultAccount(c) : account;
}

/**
 * The environment that points Claude Code at an account: its CLAUDE_CONFIG_DIR, or nothing for Claude Code's own
 * configuration. An account missing from the settings is refused: work never runs on another account in its place.
 * An API account runs only with its folder's own sign-in: a key or address of this computer's environment, which Claude
 * Code would use first, is left out (undefined), so no other organization is ever charged.
 */
export function accountEnv(account) {
  if (!account) return {};
  if (account.missing) {
    throw new Error(t('The Claude account "{id}" is not in the settings ("accounts"). Fix the setting: Chiefmate never moves work to another account by itself.', { id: account.id }));
  }
  if (account.codex) throw new Error(codexRefusal(account));
  if (account.api) {
    if (!account.configDir) throw new Error(t('The API account {account} needs a folder of its own ("config_dir").', { account: account.name }));
    return { CLAUDE_CONFIG_DIR: account.configDir, ANTHROPIC_API_KEY: undefined, ANTHROPIC_AUTH_TOKEN: undefined, ANTHROPIC_BASE_URL: undefined };
  }
  return account.configDir ? { CLAUDE_CONFIG_DIR: account.configDir } : {};
}

/** The environment that points Codex at the Codex account's folder (CODEX_HOME), or nothing: Codex's own, ~/.codex. */
export const codexEnv = account => (account?.codex && account.configDir ? { CODEX_HOME: account.configDir } : {});

/** Where Claude Code keeps an account's conversations (the "projects" folder of its configuration). */
export const accountHome = (account, home) => account?.configDir ?? path.join(home, '.claude');

/** Whether two paths name the same folder (Windows' file names ignore case). */
export function sameFolder(a, b) {
  if (!a || !b) return false;
  const [x, y] = [path.resolve(a), path.resolve(b)];
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

/**
 * Every Claude Code configuration folder Chiefmate knows, where a conversation may be: Claude Code's own (~/.claude of
 * the user folder home), where every account without a folder of its own ran, as did everything before accounts, and
 * each account's own.
 */
export function knownHomes(config, home = os.homedir()) {
  const homes = [];
  for (const dir of [path.join(home, '.claude'), ...listAccounts(config).map(a => a.configDir)]) {
    if (dir && !homes.some(h => sameFolder(h, dir))) homes.push(path.resolve(dir));
  }
  return homes;
}

/**
 * Where Chiefmate keeps what is an account's own (its usage, the spending's samples, the usage page's reading): the
 * data folder itself for the account whose records predate accounts (legacy, also once it has a folder of its own, so
 * nothing moves), else data/accounts/<id>.
 */
export const accountData = account => (account && !(account.legacy && !account.missing) ? path.join(DATA, 'accounts', account.id) : DATA);

/** How the manager and the app name an account: its name, with its id when they differ. */
export const accountLabel = account => (account ? (account.name && account.name !== account.id ? `${account.name} (${account.id})` : account.id) : '');
