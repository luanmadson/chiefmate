// Who is signed in to each Claude account's folder (src/accounts.mjs). Claude Code says it when asked ("claude auth
// status --json", read by readSignIn in src/claude.mjs: the e-mail, the organization, the plan); Chiefmate keeps only
// what tells one account from another, in each account's own data (claude-identity.json, accountData): a fingerprint
// (a hash of the organization's id and the e-mail) and, to show, the plan, the organization's name and a masked e-mail.
// Never the e-mail itself, nor anything of the credentials. The first identity seen is pinned. When a folder shows
// another identity than its pin, the same identity as another account before it was pinned, or no one signed in, the
// owner gets an urgent notice at once (the app and a Windows notification, also while away) and the manager the news
// ("account_identity"); until the manager confirms it ("node src/cli.mjs accounts confirm <id>", which pins what is
// signed in now) or a verified sign-in pins it, the crew's runs on that account wait in the queue. The manager's
// conversation and the owner's live sessions are only warned. A read that fails, or lacks those fields, changes nothing.
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountData, accountHome, accountLabel, listAccounts } from './accounts.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { clip, now, readJson, writeJson } from './util.mjs';

export const IDENTITY_FILE = 'claude-identity.json';
/** The states that hold the crew's runs on an account until the manager confirms it (or a verified sign-in). */
export const HOLDING = ['changed', 'duplicate', 'signed_out'];
const KEEP = 20; // the confirmations and the ended events kept

/** Where each account's record is: its own data (src/accounts.mjs, accountData). Tests give their own. */
export const identityStore = {
  read: account => readJson(path.join(accountData(account), IDENTITY_FILE), {}),
  write: (account, record) => writeJson(path.join(accountData(account), IDENTITY_FILE), record),
};

/** What tells two identities apart, and nothing to read back: a hash of the organization's id and the e-mail. */
export const fingerprint = (orgId, email) => createHash('sha256').update(`${String(orgId).trim()}\n${String(email).trim().toLowerCase()}`).digest('hex').slice(0, 32);

/** An e-mail to show, masked: "ana@example.com" becomes "a***@example.com". */
export function maskEmail(email) {
  const s = String(email ?? '').trim();
  const at = s.lastIndexOf('@');
  if (!s) return '';
  return at > 0 ? `${s[0]}***${s.slice(at)}` : `${s[0]}***`;
}

/**
 * Who a read of "claude auth status --json" says is signed in: { ok: false } for one that failed or lacks the fields
 * (never a change); { ok: true, signedIn: false }; or { ok: true, signedIn: true, identity: { fingerprint, email
 * (masked), org (the organization's name), plan (subscriptionType), tier (planTier) } }. The e-mail itself, the ids and
 * everything else of the answer are dropped here.
 */
export function identityRead(stdout) {
  let s;
  try {
    s = JSON.parse(String(stdout ?? ''));
  } catch {
    return { ok: false };
  }
  if (!s || typeof s !== 'object') return { ok: false };
  if (s.loggedIn === false) return { ok: true, signedIn: false };
  const email = typeof s.email === 'string' ? s.email.trim() : '';
  const org = typeof s.orgId === 'string' ? s.orgId.trim() : '';
  if (s.loggedIn !== true || !email || !org) return { ok: false };
  return {
    ok: true, signedIn: true,
    identity: { fingerprint: fingerprint(org, email), email: maskEmail(email), org: clip(s.orgName, 80) || null, plan: clip(s.subscriptionType, 40) || null, tier: clip(s.planTier, 40) || null },
  };
}

/** An identity as kept in an event or a pin: its fingerprint and what is shown. */
const kept = id => (id ? { fingerprint: id.fingerprint, email: id.email ?? null, org: id.org ?? null, plan: id.plan ?? null, tier: id.tier ?? null } : null);

/** An identity for the app and the owner's texts: the masked e-mail, the organization and the plan, with no fingerprint. */
export const shownIdentity = id => (id ? { email: id.email ?? null, org: id.org ?? null, plan: id.plan ?? null, tier: id.tier ?? null } : null);

/** An identity in a few words, for the manager: "a***@example.com, Example Team, plan team". */
export const identityText = id => (id ? [id.email, id.org, id.plan ? `plan ${id.plan}` : null].filter(Boolean).join(', ') : 'no one');

/** The same, for the owner (no word to translate): "a***@example.com · Example Team · team". */
const shownText = id => (id ? [id.email, id.org, id.plan].filter(Boolean).join(' · ') : '—');

/**
 * Each account's state from its pin and its last good read (records: by account id, { pin, seen, signedIn }):
 * "unknown" (never read, or no fields), "ok", "changed" (another identity than its pin), "duplicate" (not pinned yet,
 * and the same identity as another account's, seen or pinned) or "signed_out". With two accounts on one identity and no
 * pin to tell, the one on Claude Code's own folder (shared with the owner's terminal) is the duplicate and the other is
 * pinned; when that doesn't tell either, both wait. pin: true when the identity seen is to be pinned (the first one).
 * Returns Map(id → { state, other, pin }).
 */
export function judge(accounts, records) {
  const verdicts = new Map();
  const seenOf = id => (records[id]?.signedIn === false ? null : records[id]?.seen?.fingerprint ?? null);
  for (const a of accounts) {
    const r = records[a.id] ?? {};
    if (r.signedIn === false) {
      verdicts.set(a.id, { state: 'signed_out' });
      continue;
    }
    const fp = seenOf(a.id);
    if (!fp) {
      verdicts.set(a.id, { state: 'unknown' });
      continue;
    }
    const partners = accounts.filter(b => b.id !== a.id && (seenOf(b.id) === fp || records[b.id]?.pin?.fingerprint === fp));
    if (r.pin) {
      verdicts.set(a.id, r.pin.fingerprint === fp ? { state: 'ok' } : { state: 'changed', other: partners[0]?.id ?? null });
      continue;
    }
    // Not pinned yet: an identity no other account has is this one's; one another account pinned is that one's; with
    // neither pinned, the account on its own folder keeps it against one on Claude Code's own folder.
    const keeps = partners.every(b => records[b.id]?.pin?.fingerprint !== fp && !!a.configDir && !b.configDir);
    verdicts.set(a.id, keeps ? { state: 'ok', pin: true } : { state: 'duplicate', other: partners[0].id });
  }
  return verdicts;
}

/**
 * Judges every account again and settles each record (records: by id, changed in place): a first identity pinned, an
 * event opened on a change (told once: tell) and closed once it ended.
 */
function settle(accounts, records, at, tell, config) {
  const verdicts = judge(accounts, records);
  for (const a of accounts) {
    const r = records[a.id];
    const v = verdicts.get(a.id);
    if (v.pin && r.seen) r.pin = { ...kept(r.seen), at, by: 'first' };
    const kind = HOLDING.includes(v.state) ? v.state : null;
    if (!kind) {
      if (r.event) {
        r.ended = [...(r.ended ?? []), { ...r.event, ended: at }].slice(-KEEP);
        delete r.event;
      }
      continue;
    }
    const seen = kind === 'signed_out' ? null : kept(r.seen);
    const other = v.other ?? null;
    // the same event goes on: told once
    if (r.event?.kind === kind && (r.event.now?.fingerprint ?? null) === (seen?.fingerprint ?? null) && (r.event.other ?? null) === other) continue;
    r.event = { kind, since: at, before: kept(r.pin), now: seen, other };
    try {
      tell(a, r.event, { config, accounts });
    } catch (error) {
      console.error('Sign-in:', error.message); // telling never gets in the way of the hold
    }
  }
}

/** Reads every account's record, lets change(records) work on them, settles them and writes those that changed. */
function update(config, at, tell, store, change) {
  const accounts = listAccounts(config);
  const records = Object.fromEntries(accounts.map(a => [a.id, { ...(store.read(a) ?? {}) }]));
  const before = Object.fromEntries(accounts.map(a => [a.id, JSON.stringify(records[a.id])]));
  const result = change(records, accounts);
  settle(accounts, records, at, tell, config);
  for (const a of accounts) if (JSON.stringify(records[a.id]) !== before[a.id]) store.write(a, records[a.id]);
  return { result, records };
}

/**
 * Notes a read of an account's sign-in (identityRead) and judges every account again, as a read of one may make or end
 * another's duplicate. A read that failed changes nothing. Returns the account's record.
 */
export function noteIdentity(id, read, { config, at = now(), tell = tellOwner, store = identityStore } = {}) {
  const { records } = update(config, at, tell, store, records => {
    const mine = records[id];
    if (!mine || !read?.ok) return;
    Object.assign(mine, { checked: at, signedIn: read.signedIn });
    if (read.signedIn) mine.seen = { ...kept(read.identity), at };
  });
  return records[id] ?? null;
}

/**
 * The manager's (or the owner's) confirmation of what is signed in to an account's folder now: it is pinned, the event
 * ends and the hold with it, kept in the record's confirmations (who, when, the identity before and now). by: "manager",
 * "owner" or "verified" (a sign-in checked by Chiefmate). Refused for an account missing from the settings or with no
 * one signed in. Returns { account, pinned, event (the one it ended, or null) }.
 */
export function confirmIdentity(id, { by = 'manager', config, at = now(), tell = tellOwner, store = identityStore } = {}) {
  const want = String(id ?? '').trim().toLowerCase();
  const account = listAccounts(config).find(a => a.id === want);
  if (!account) throw new Error(t('Unknown Claude account: {id}', { id: want }));
  const { result } = update(config, at, tell, store, records => {
    const r = records[account.id];
    if (r.signedIn === false || !r.seen) throw new Error(t('No one is signed in to the folder of {account}: there is nothing to confirm. Sign it in first.', { account: account.name }));
    const event = r.event ?? null;
    r.confirmations = [...(r.confirmations ?? []), { at, by, event: event?.kind ?? null, before: kept(r.pin), now: kept(r.seen) }].slice(-KEEP);
    r.pin = { ...kept(r.seen), at, by };
    if (event) {
      r.ended = [...(r.ended ?? []), { ...event, ended: at, by }].slice(-KEEP);
      delete r.event;
    }
    return { account: account.id, pinned: shownIdentity(r.pin), event: event?.kind ?? null };
  });
  return result;
}

/**
 * Why an account's runs wait for its sign-in, or null: { account, state ("changed", "duplicate", "signed_out"), since,
 * before and now (shownIdentity), other (the account it shows the same identity as) }.
 */
export function identityHold(account, store = identityStore) {
  if (!account || account.missing) return null;
  const e = store.read(account)?.event;
  if (!e || !HOLDING.includes(e.kind)) return null;
  return { account: account.id, state: e.kind, since: e.since ?? null, before: shownIdentity(e.before), now: shownIdentity(e.now), other: e.other ?? null };
}

/**
 * An account's sign-in for the app and the command line: { folder ("own", or "shared": Claude Code's own, shared with
 * the owner's terminal), identity (who is signed in now, shownIdentity, or null), pinned (the identity pinned), state
 * ("ok", "changed", "duplicate", "signed_out" or "unknown"), since (of the state, for an event), hold (identityHold),
 * identified (the last good read), confirmed (the latest confirmation) }.
 */
export function identityView(account, store = identityStore) {
  const r = store.read(account) ?? {};
  const state = r.event?.kind ?? (r.signedIn === false ? 'signed_out' : r.seen ? 'ok' : 'unknown');
  const last = r.confirmations?.at(-1) ?? null;
  return {
    folder: account.configDir ? 'own' : 'shared', identity: r.signedIn === false ? null : shownIdentity(r.seen), pinned: shownIdentity(r.pin), state,
    since: r.event?.since ?? null, hold: identityHold(account, store), identified: r.checked ?? null,
    confirmed: last ? { at: last.at, by: last.by, event: last.event, now: shownIdentity(last.now) } : null,
  };
}

// ---------- Telling the owner and the manager ----------

/** The owner's urgent notice of an event, in their language: { title, text }. accounts: to name the other account. */
export function identityNotice(account, event, accounts = []) {
  const name = account.name ?? account.id;
  const other = event.other ? accounts.find(a => a.id === event.other)?.name ?? event.other : null;
  const facts = { account: name, before: shownText(event.before), now: shownText(event.now), other: other ?? '' };
  if (event.kind === 'duplicate') {
    return {
      title: t('{account} shows the same account as {other}', facts),
      text: t('The folder of the Claude account {account} shows {now}, the same account as {other}. Its crew waits until the manager gives it a folder of its own, signed in to its own account, or confirms it.', facts),
    };
  }
  if (event.kind === 'signed_out') {
    return {
      title: t('No one is signed in to {account}', facts),
      text: t('The folder of the Claude account {account} was signed in to {before} and now has no one signed in. Its crew waits until it is signed in again.', facts),
    };
  }
  return {
    title: t('Another account is signed in to {account}', facts),
    text: other
      ? t('The folder of the Claude account {account} was signed in to {before}; now it shows {now}, the same account as {other}. Its crew waits until the manager confirms it or signs it in again with the right account.', facts)
      : t('The folder of the Claude account {account} was signed in to {before}; now it shows {now}. Its crew waits until the manager confirms it or signs it in again with the right account.', facts),
  };
}

/** Where an account's folder is, for the manager. */
const folderText = account => (account.configDir ? `its own folder (${account.configDir})` : "Claude Code's own folder (~/.claude), shared with the owner's terminal");

/** The manager's news of an event (the event "account_identity"), with what to do. */
export function identityNews(account, event, { config = {}, accounts = [] } = {}) {
  const owner = config.owner || 'the owner';
  const label = accountLabel(account);
  const other = event.other ? accounts.find(a => a.id === event.other) ?? { id: event.other, name: event.other } : null;
  const confirm = `node src/cli.mjs accounts confirm ${account.id}`;
  const signIn = `"node src/cli.mjs account-login ${account.id}" in a terminal on this computer, or the account's Sign in button in Usage`;
  const what = {
    changed: `another identity is signed in to its folder than the one pinned${other ? `, the same as the account ${accountLabel(other)}'s` : ''}`,
    duplicate: `its folder shows the same identity as the account ${accountLabel(other ?? { id: '?' })}'s`,
    signed_out: 'no one is signed in to its folder any more',
  }[event.kind];
  const todo = {
    changed: `if ${owner} meant this identity for the account, run "${confirm}"; if not, have its folder signed in again with the right account (${signIn}) and tell ${owner}. Never confirm an identity you can't explain.`,
    duplicate: `the account on Claude Code's own folder is probably the one a sign-in in the terminal replaced: give it a folder of its own, signed in to its own account (${signIn}); only if ${owner} meant both to be the same account, run "${confirm}".`,
    signed_out: `have it signed in again (${signIn}): only ${owner} can authorize the sign-in.`,
  }[event.kind];
  return `The Claude account ${label}, on ${folderText(account)}: ${what}. Before: ${identityText(event.before)}. Now: ${event.kind === 'signed_out' ? 'no one signed in' : identityText(event.now)}. The crew's runs on it wait in the queue until you confirm it or a verified sign-in comes in; your conversation and ${owner}'s live sessions on it go on, only warned. What to do: ${todo}`;
}

/**
 * Tells an event at once: the owner's urgent notification (shown while away too) and the manager's news. A folder no
 * one ever signed in to is not an alarm: its own notice asks for the sign-in (loginWarnings in src/claude.mjs).
 */
export function tellOwner(account, event, { config, accounts } = {}) {
  if (event.kind === 'signed_out' && !event.before) return;
  const { title, text } = identityNotice(account, event, accounts);
  notify(title, text, 'chiefmate:usage', { urgent: true });
  reportEvent('account_identity', identityNews(account, event, { config, accounts }), { config, urgent: true });
}

/** The app's urgent notices of the events: one per account in an alarm, until it ends (a folder never signed in has its own). */
export function identityNotices(config, store = identityStore) {
  const accounts = listAccounts(config);
  return accounts.flatMap(account => {
    const e = store.read(account)?.event;
    if (!e || !HOLDING.includes(e.kind) || (e.kind === 'signed_out' && !e.before)) return [];
    return [{ id: `identity:${account.id}:${e.kind}:${e.since}`, account: account.id, at: e.since, ...identityNotice(account, e, accounts) }];
  });
}

/**
 * The manager's lines on who is signed in to each account's folder: the identity, its pin, and an event with what to
 * do. Null when nothing was read yet.
 */
export function identityLines(config, store = identityStore) {
  const owner = config?.owner || 'the owner';
  const accounts = listAccounts(config);
  const views = accounts.map(a => ({ a, v: identityView(a, store), r: store.read(a) ?? {} }));
  if (!views.some(x => x.v.state !== 'unknown')) return null;
  const by = pin => (pin.by === 'owner' ? `confirmed by ${owner}` : pin.by === 'manager' ? 'confirmed by you' : pin.by === 'verified' ? 'by a verified sign-in' : 'the first seen');
  const one = ({ a, v, r }) => {
    if (r.event && HOLDING.includes(r.event.kind)) return `${r.event.kind.toUpperCase().replace('_', ' ')} since ${formatDateTime(r.event.since)}: ${identityNews(a, r.event, { config, accounts })}`;
    if (v.state === 'unknown') return `${accountLabel(a)}: not read yet`;
    if (v.state === 'signed_out') return `${accountLabel(a)}: no one signed in yet`;
    return `${accountLabel(a)}: ${identityText(v.identity)}${r.pin ? ` (pinned${r.pin.at ? ` ${formatDateTime(r.pin.at)}` : ''}, ${by(r.pin)})` : ''}`;
  };
  return `Who is signed in to each Claude account's folder (read from Claude Code; only a fingerprint, the plan, the organization and a masked e-mail are kept): ${views.map(one).join('; ')}.`;
}

// ---------- The sign-in file, watched without reading it ----------

/** The file Claude Code keeps an account's sign-in in: only its date and size are ever looked at, never what it holds. */
export const signInFile = (account, home = os.homedir()) => path.join(accountHome(account, home), '.credentials.json');

/** The sign-in file's stamp now: its date and size, or "none". */
export function signInStamp(account, home = os.homedir()) {
  try {
    const s = statSync(signInFile(account, home));
    return `${s.mtimeMs}:${s.size}`;
  } catch {
    return 'none';
  }
}
