// The manager's switch of a Claude account (src/accounts.mjs): the account a project's crew runs on, the manager's own
// conversation's, or the one new live sessions open on (all of them, or a project's). Accounts are the manager's to
// manage: it switches with a reason, the owner is told (a short info notice), not asked. A switch writes the settings
// (saveConfig, whose backups follow) and is kept in the accounts' data (data/accounts/switches.json: who, when, what,
// from and to, why). Never in the middle of a turn: a step going on ends on the account it started on (it keeps its
// folder, src/runs.mjs) and the next one runs on the new account, its conversation carried (src/resume.mjs); live
// sessions open keep their account; the manager's answer going on, and its continuations, keep theirs (src/manager.mjs
// reads its account once per answer). Refused: an account missing from the settings, signed out, held for who is
// signed in to its folder (src/identity.mjs), or the one already in use. On standby the Codex account takes only
// a project for a test. Once active it can also take the manager's conversation.
import path from 'node:path';
import { accountLabel, findAccount, listAccounts, managerAccount, openingAccount, projectAccount } from './accounts.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { identityHold, identityStore, identityView } from './identity.mjs';
import { readUsage } from './store.mjs';
import { toolAvailable } from './tools.mjs';
import { DATA, clip, now, readJson, writeJson } from './util.mjs';

export const SWITCHES_FILE = path.join(DATA, 'accounts', 'switches.json');
const KEEP = 50;
const WHY_MAX = 300;
/** How long the owner's info notice of a switch stays. */
export const SWITCH_NOTICE_MS = 24 * 3600_000;

/** Where the switches are kept. Tests give their own. */
export const switchStore = { read: () => readJson(SWITCHES_FILE, []), write: list => writeJson(SWITCHES_FILE, list) };

/**
 * What a switch moves: { what: "project" | "manager" | "sessions", project (for a project, or a project's sessions),
 * from (its account now) }. One of project, manager or sessions (sessions with a project: that project's).
 */
export function switchTarget(config, { project = null, manager = false, sessions = false } = {}) {
  const kinds = [manager, sessions, !!project && !sessions].filter(Boolean).length;
  if (kinds !== 1) throw new Error('Switch one thing: --project <id>, --manager, or --sessions [--project <id>].');
  if (project && !config.projects?.[project]) throw new Error(`Unknown project: ${project}`);
  if (manager) return { what: 'manager', project: null, from: managerAccount(config) };
  if (sessions) return { what: 'sessions', project: project || null, from: openingAccount(config, { project: project || null }) };
  return { what: 'project', project, from: projectAccount(config, project) };
}

/**
 * Why an account can't take work now, or null: missing from the settings, signed out (its sign-in read says so:
 * signIns, the logins of src/claude.mjs), or held for who is signed in to its folder (src/identity.mjs).
 */
export function refusal(account, { signIns = {}, store = identityStore } = {}) {
  if (account.missing) return `The Claude account "${account.id}" is not in the settings ("accounts"). The ids: node src/cli.mjs accounts`;
  // the Codex account's sign-in is Codex's own: its steps ask for it when it is missing (src/runs.mjs)
  if (account.codex) return null;
  const view = identityView(account, store);
  if (view.state === 'signed_out' || signIns[account.id]?.signedOut) return `No one is signed in to the folder of the Claude account ${accountLabel(account)}: sign it in first (node src/cli.mjs account-login ${account.id} --assist).`;
  const hold = identityHold(account, store);
  if (hold) return `The Claude account ${accountLabel(account)} is held for who is signed in to its folder (${hold.state.replace('_', ' ')}): settle that first (node src/cli.mjs accounts).`;
  return null;
}

/**
 * Switches what a target runs on to the account "to" (an id), with the reason "why" (required): writes the settings
 * (save) and keeps the switch (store). answering: the manager's answer is going on (its own account then switches once
 * that answer and its continuations end); running: the project's step going on (it ends on its account). Returns the
 * switch kept: { at, by, what, project, from, to, why, applies ("now", "next_step" or "after_answer") }.
 */
export function switchAccount(to, target = {}, { why, by = 'manager', config = loadConfig(), save = saveConfig, store = switchStore, identities = identityStore, signIns = {}, answering = false, running = false, test = false, at = now() } = {}) {
  const reason = clip(String(why ?? '').trim(), WHY_MAX);
  if (!reason) throw new Error('Say why: --why "<reason>" (the owner reads it).');
  const { what, project, from } = switchTarget(config, target);
  const account = findAccount(config, to);
  if (account.api && what !== 'project') throw new Error(`${accountLabel(account)} is an API account: only a project's steps run on it, never your conversation nor live sessions (the plan's monthly API credit does not cover interactive use).`);
  if (account.codex) {
    if (what === 'sessions') throw new Error('Claude Code live sessions require a Claude account.');
    if (what === 'manager' && account.codex.standby) throw new Error('The Codex account is on standby. Only a project can use it for a test.');
    if (what === 'manager' && !toolAvailable(config, 'codex')) throw new Error('Codex is disabled or past its last available day.');
    if (account.codex.standby && !test) throw new Error(`${accountLabel(account)} is on standby until ${config.owner || 'the owner'} turns it on: until then a project goes there only for a test or a need of the kind, with --test (say which in --why), and comes back once it is over.`);
  }
  if (!String(to ?? '').trim()) throw new Error('Which account? node src/cli.mjs account-use <account> ... (the ids: node src/cli.mjs accounts)');
  const refused = refusal(account, { signIns, store: identities });
  if (refused) throw new Error(refused);
  if (from.id === account.id) throw new Error(`${what === 'manager' ? 'Your conversation' : what === 'sessions' ? `New sessions${project ? ` of ${project}` : ''}` : `The project ${project}`} already ${what === 'project' ? 'runs' : 'run'} on ${accountLabel(account)}.`);
  const next = structuredClone(config);
  if (what === 'manager') next.manager_account = account.id;
  else if (what === 'sessions' && !project) next.sessions_account = account.id;
  else next.projects[project] = { ...next.projects[project], [what === 'sessions' ? 'sessions_account' : 'account']: account.id };
  save(next);
  const applies = what === 'manager' && answering ? 'after_answer' : what === 'project' && running ? 'next_step' : 'now';
  const record = { at, by, what, project, from: from.missing ? null : from.id, to: account.id, why: reason, applies, ...(test && account.codex?.standby ? { test: true } : {}) };
  store.write([...(store.read() ?? []), record].slice(-KEEP));
  return record;
}

/**
 * The window the usage reader (data/usage.json, from Claude Code's rate_limit_event) says ran out: refused or at 100%,
 * with its reset still ahead. Returns { until, window } (the later reset when both ran out), or null.
 */
export function outOfUsage(usage = {}, at = Date.now()) {
  const windows = ['five_hour', 'seven_day'];
  const ahead = windows.filter(k => Date.parse(usage[k]?.resets ?? '') > at);
  let out = ahead.filter(k => usage[k].status === 'rejected' || usage[k].used >= 1);
  // A refusal with no window's own state to go by: the 5-hour window, as the runs take it.
  if (!out.length && usage.status === 'rejected' && !windows.some(k => usage[k]?.status)) out = ahead.slice(0, 1);
  if (!out.length) return null;
  const window = out.reduce((a, b) => (Date.parse(usage[b].resets) > Date.parse(usage[a].resets) ? b : a));
  return { until: usage[window].resets, window };
}

/**
 * Why an account can't answer now: no one signed in to its folder ({ why: "signed_out" }) or its plan's usage ran out
 * ({ why: "limit", until, window }, outOfUsage). Else null: an account held for its identity or missing is not "out"
 * (its own refusals stay as they are).
 */
export function accountOut(account, { usage, store = identityStore, at = Date.now() } = {}) {
  if (!account || account.missing) return null;
  if (!account.codex && identityView(account, store).state === 'signed_out') return { why: 'signed_out', until: null, window: null };
  const out = outOfUsage(usage ?? readUsage(account), at);
  return out ? { why: 'limit', ...out } : null;
}

/**
 * The account one answer of the manager or one new live session takes. "account" when it can answer; when it is out
 * (accountOut) and another account of the settings can (not refused, its usage not out), that one, this once:
 * { account, out, spare: true, from }. own: the account is a project's own or chosen on purpose, so nothing takes its
 * place ({ account, out } for the caller to refuse). The crew's work never comes here: it waits for its own account.
 */
export function accountFor(account, { config = loadConfig(), own = false, usageOf = readUsage, store = identityStore, at = Date.now(), spareReady = () => true } = {}) {
  const out = accountOut(account, { usage: account?.missing ? {} : usageOf(account), store, at });
  if (!out || own) return { account, out, spare: false, from: null };
  const spare = listAccounts(config, { implicit: false }).find(a =>
    !a.api && a.id !== account.id && spareReady(a) && !refusal(a, { store }) && !outOfUsage(usageOf(a), at));
  return spare ? { account: spare, out, spare: true, from: account } : { account, out, spare: false, from: null };
}

/** Why an account is out (accountOut), in the owner's words: "is at its usage limit until 14:00" or "has no one signed in". */
export function outReason(out) {
  return out?.why === 'limit' ? t('is at its usage limit until {time}', { time: formatDateTime(out.until) }) : t('has no one signed in');
}

/** The latest switches, newest first. */
export const latestSwitches = (store = switchStore, count = 5) => [...(store.read() ?? [])].reverse().slice(0, count);

/** What a switch moved, in the owner's language. */
function movedText(s, config) {
  const name = id => (id ? findAccount(config, id).name ?? id : '—');
  const facts = { from: name(s.from), to: name(s.to), project: config.projects?.[s.project]?.name ?? s.project ?? '' };
  if (s.what === 'manager') return t("The manager's conversation goes from {from} to {to}", facts);
  if (s.what === 'sessions') return s.project ? t('New sessions of {project} go from {from} to {to}', facts) : t('New sessions go from {from} to {to}', facts);
  return t('The project {project} goes from {from} to {to}', facts);
}

/** The owner's info notices of the switches of the last day (src/attention.mjs). */
export function switchNotices(config = loadConfig(), store = switchStore, at = Date.now()) {
  return (store.read() ?? []).filter(s => at - Date.parse(s.at) < SWITCH_NOTICE_MS).map(s => ({
    id: `switch:${s.at}:${s.what}:${s.project ?? ''}`, account: s.to, at: s.at,
    title: t('The manager switched an account'),
    text: `${movedText(s, config)}${s.test ? ` (${t('a test')})` : ''}: ${s.why}${s.applies === 'after_answer' ? ` (${t('once its answer ends')})` : s.applies === 'next_step' ? ` (${t('from its next step')})` : ''}`,
  }));
}

/** A switch in a few words, for the manager and the command line. */
export function switchText(s, owner = 'the owner') {
  const who = { manager: 'you', owner }[s.by] ?? s.by;
  const what = s.what === 'manager' ? 'your conversation' : s.what === 'sessions' ? `new sessions${s.project ? ` of ${s.project}` : ''}` : `project ${s.project}`;
  const when = { after_answer: ', once that answer ended', next_step: ', from its next step' }[s.applies] ?? '';
  return `${formatDateTime(s.at)}: ${who} moved ${what} from ${s.from ?? '-'} to ${s.to}${s.test ? ' as a test' : ''}${when} (${s.why})`;
}

/** The manager's line on the latest switches, or null. */
export function switchLines(config = loadConfig(), store = switchStore) {
  const list = latestSwitches(store, 3);
  if (!list.length) return null;
  return `Latest account switches (node src/cli.mjs account-use; ${config.owner || 'the owner'} gets a short notice of each): ${list.map(s => switchText(s, config.owner || 'the owner')).join('; ')}.`;
}
