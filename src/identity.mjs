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
// A call's usage is kept on the account actually signed in to its folder (usageAccount); two accounts with identical
// usage readings warn the owner and the manager (twinReadings), a second net for a read that missed a change.
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { accountData, accountHome, accountLabel, listAccounts, managerAccount } from './accounts.mjs';
import { formatDateTime, t } from './i18n.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { readUsage } from './store.mjs';
import { DATA, clip, now, readJson, writeJson } from './util.mjs';

export const IDENTITY_FILE = 'claude-identity.json';
const TWINS_FILE = path.join(DATA, 'accounts', 'twins.json');
/** The states that hold the crew's runs on an account until the manager confirms it (or a verified sign-in). */
export const HOLDING = ['changed', 'duplicate', 'signed_out'];
const KEEP = 20; // the confirmations and the ended events kept
/** How long an assisted sign-in (src/signin.mjs) waits for the owner before it counts as given up. */
export const ASSIST_MS = 45 * 60_000;

/** An account's assisted sign-in still waiting for the owner (its record's "assist"), or null. */
export const pendingAssist = (r, at = now()) =>
  (r?.assist?.status === 'waiting' && Date.parse(at) - Date.parse(r.assist.since) < ASSIST_MS ? r.assist : null);

/** One in the account's own folder (not a fresh one): its crew waits, and what shows there is not judged until it ends. */
const signingInPlace = (r, at) => !!pendingAssist(r, at) && !r.assist.fresh;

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
 * (masked), org (the organization's name), plan (subscriptionType), tier (planTier), api (true: the Claude Console's
 * sign-in, charged to an API organization; absent for a plan's) } }. The e-mail itself, the ids and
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
    identity: { fingerprint: fingerprint(org, email), email: maskEmail(email), org: clip(s.orgName, 80) || null, plan: clip(s.subscriptionType, 40) || null, tier: clip(s.planTier, 40) || null, ...(s.authMethod === 'api_key' ? { api: true } : {}) },
  };
}

/** An identity as kept in an event or a pin: its fingerprint and what is shown. */
const kept = id => (id ? { fingerprint: id.fingerprint, email: id.email ?? null, org: id.org ?? null, plan: id.plan ?? null, tier: id.tier ?? null, ...(id.api ? { api: true } : {}) } : null);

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
 * An API account's folder signed in to a plan instead of the Claude Console is "changed", whatever its pin.
 * An assisted sign-in going on in the account's own folder is "signing_in" (nothing judged nor pinned until it is
 * verified); an identity an assisted sign-in refused ("refused") is "changed", never pinned as the first one.
 * Returns Map(id → { state, other, pin }).
 */
export function judge(accounts, records, at = now()) {
  const verdicts = new Map();
  const seenOf = id => (records[id]?.signedIn === false ? null : records[id]?.seen?.fingerprint ?? null);
  for (const a of accounts) {
    const r = records[a.id] ?? {};
    if (signingInPlace(r, at)) {
      verdicts.set(a.id, { state: 'signing_in' });
      continue;
    }
    if (r.signedIn === false) {
      verdicts.set(a.id, { state: 'signed_out' });
      continue;
    }
    const fp = seenOf(a.id);
    if (!fp) {
      verdicts.set(a.id, { state: 'unknown' });
      continue;
    }
    // an API account's folder with a plan's sign-in would spend the plan
    if (a.api && !r.seen.api) {
      verdicts.set(a.id, { state: 'changed', other: null });
      continue;
    }
    const partners = accounts.filter(b => b.id !== a.id && (seenOf(b.id) === fp || records[b.id]?.pin?.fingerprint === fp));
    if (r.pin) {
      verdicts.set(a.id, r.pin.fingerprint === fp ? { state: 'ok' } : { state: 'changed', other: partners[0]?.id ?? null });
      continue;
    }
    if (r.refused?.fingerprint === fp) {
      verdicts.set(a.id, { state: 'changed', other: partners[0]?.id ?? null });
      continue;
    }
    // Not pinned yet: an identity no other account has is this one's; one another account pinned is that one's; with
    // neither pinned, the account on its own folder keeps it against one on Claude Code's own folder. One on Claude
    // Code's own folder is pinned only once every other account was read: read first, it would take the identity a
    // sign-in in the terminal left there from the account it belongs to.
    if (!a.configDir && !partners.length && accounts.some(b => b.id !== a.id && !records[b.id]?.checked && records[b.id]?.signedIn === undefined)) {
      verdicts.set(a.id, { state: 'ok' });
      continue;
    }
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
  const verdicts = judge(accounts, records, at);
  for (const a of accounts) {
    const r = records[a.id];
    const v = verdicts.get(a.id);
    if (v.state === 'signing_in') continue; // judged once the assisted sign-in is verified (src/signin.mjs)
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

/**
 * Reads every account's record, lets change(records, accounts) work on them, settles them and writes those that
 * changed. Returns { result (what change returned), records }. Also for src/signin.mjs.
 */
export const changeRecords = (change, { config, at = now(), tell = tellOwner, store = identityStore } = {}) => update(config, at, tell, store, change);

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
    if (account.api && !r.seen.api) throw new Error(t('The folder of {account} is signed in to a plan, not to the Claude Console: sign it in again.', { account: account.name }));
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
export function identityHold(account, store = identityStore, at = now()) {
  if (!account || account.missing) return null;
  const r = store.read(account) ?? {};
  // an assisted sign-in going on in its own folder: nothing starts there until it is verified (src/signin.mjs)
  if (signingInPlace(r, at)) return { account: account.id, state: 'signing_in', since: r.assist.since, before: shownIdentity(r.pin), now: null, other: null };
  const e = r.event;
  // an API account runs only once its Console sign-in was read: what it spends is money
  if (account.api && !e && !(r.signedIn && r.seen?.api)) return { account: account.id, state: 'signed_out', since: null, before: shownIdentity(r.pin), now: null, other: null };
  if (!e || !HOLDING.includes(e.kind)) return null;
  return { account: account.id, state: e.kind, since: e.since ?? null, before: shownIdentity(e.before), now: shownIdentity(e.now), other: e.other ?? null };
}

/**
 * An account's assisted sign-in for the app and the command line (its record's "assist", src/signin.mjs), or null:
 * { status ("waiting", "verified", "wrong", "failed" or "expired"), since, ended, fresh (a folder of its own being
 * signed in, the account pointed at it once verified), dir, move, expect ({ email (masked), plan }), seen (who signed
 * in, shownIdentity), reason (why it was refused) }.
 */
export function assistView(r, at = now()) {
  const a = r?.assist;
  if (!a) return null;
  const status = a.status === 'waiting' && !pendingAssist(r, at) ? 'expired' : a.status;
  return {
    status, since: a.since, ended: a.ended ?? null, fresh: !!a.fresh, dir: a.dir ?? null, move: !!a.move,
    expect: { email: a.expect?.email ?? null, plan: a.expect?.plan ?? null }, seen: shownIdentity(a.seen), reason: a.reason ?? null,
  };
}

/**
 * An account's sign-in for the app and the command line: { folder ("own", or "shared": Claude Code's own, shared with
 * the owner's terminal), identity (who is signed in now, shownIdentity, or null), pinned (the identity pinned), state
 * ("ok", "changed", "duplicate", "signed_out" or "unknown"), since (of the state, for an event), hold (identityHold),
 * identified (the last good read), confirmed (the latest confirmation) }.
 */
export function identityView(account, store = identityStore, at = now()) {
  const r = store.read(account) ?? {};
  const state = signingInPlace(r, at) ? 'signing_in' : r.event?.kind ?? (r.signedIn === false ? 'signed_out' : r.seen ? 'ok' : 'unknown');
  const last = r.confirmations?.at(-1) ?? null;
  return {
    folder: account.configDir ? 'own' : 'shared', identity: r.signedIn === false ? null : shownIdentity(r.seen), pinned: shownIdentity(r.pin), state,
    since: state === 'signing_in' ? r.assist.since : r.event?.since ?? null, hold: identityHold(account, store, at), identified: r.checked ?? null,
    confirmed: last ? { at: last.at, by: last.by, event: last.event, now: shownIdentity(last.now) } : null,
    assist: assistView(r, at),
  };
}

/**
 * Whose usage a call in an account's folder spends, by who is signed in there: the account itself while its folder
 * shows its own identity (ok), nothing known yet (unknown) or no event; the other account when the folder shows the
 * identity that account shows or pinned (an event "changed" or "duplicate"); null when it shows an identity no account
 * has, so the numbers are kept nowhere rather than on the wrong account. Two accounts held on one identity with no pin
 * to tell (both "duplicate") spend that one identity: each keeps its own. accounts: the settings' (listAccounts).
 */
export function usageAccount(account, accounts, store = identityStore) {
  if (!account || account.missing) return account ?? null;
  const r = store.read(account) ?? {};
  if (!['changed', 'duplicate'].includes(r.event?.kind)) return account;
  const fp = r.seen?.fingerprint ?? r.event.now?.fingerprint;
  if (!fp) return account;
  const others = accounts.filter(b => b.id !== account.id).map(b => ({ b, rec: store.read(b) ?? {} }));
  const pinned = others.find(o => o.rec.pin?.fingerprint === fp);
  if (pinned) return pinned.b;
  const shows = others.find(o => o.rec.signedIn !== false && o.rec.seen?.fingerprint === fp);
  if (shows) return shows.rec.event?.kind === 'duplicate' && r.event.kind === 'duplicate' ? account : shows.b;
  return null;
}

// ---------- Two accounts with identical readings (a second net for when the identity read fails) ----------

/** One reading's window, comparable: its percentage and renewal, or null when its renewal is unknown. */
const windowOf = w => (w && w.resets && Number.isFinite(w.used) ? `${w.used}@${w.resets}` : null);

/**
 * The pairs of accounts whose latest readings are identical (readings: [{ account, usage }], usage as readUsage gives):
 * the same 5-hour percentage and renewal and the same week percentage and renewal, both renewals known, the week's not
 * passed yet, and not everything at zero. Two folders signed in to one account report the same numbers; two accounts
 * rarely do. Returns [{ accounts: [a, b], usage }], each pair once.
 */
export function twinReadings(readings, at = now()) {
  const keyed = readings.map(({ account, usage }) => {
    const five = windowOf(usage?.five_hour);
    const week = windowOf(usage?.seven_day);
    const live = week && Date.parse(usage.seven_day.resets) > Date.parse(at);
    const zero = usage?.five_hour?.used === 0 && usage?.seven_day?.used === 0;
    return { account, usage, key: five && live && !zero ? `${five}|${week}` : null };
  });
  const pairs = [];
  keyed.forEach((x, i) => {
    for (const y of keyed.slice(i + 1)) if (x.key && x.key === y.key) pairs.push({ accounts: [x.account, y.account], usage: x.usage });
  });
  return pairs;
}

/** Each account's latest reading (src/store.mjs, readUsage), for twinReadings. */
const latestReadings = (config, read) => listAccounts(config).map(account => ({ account, usage: read(account) }));

/** The pairs told to the manager while they last (data/accounts/twins.json: their keys). Tests give their own. */
export const twinStore = { read: () => readJson(TWINS_FILE, []), write: keys => writeJson(TWINS_FILE, keys) };
const pairKey = ([a, b]) => [a.id, b.id].sort().join('+');

/** The owner's important notice of each pair, while it lasts: only a warning, nothing is held. */
export function twinNotices(config, { read = readUsage, at = now() } = {}) {
  return twinReadings(latestReadings(config, read), at).map(({ accounts: [a, b], usage }) => ({
    id: `twins:${pairKey([a, b])}`, level: 'important', account: a.id, manager: true, at: usage.updated ?? null,
    title: t('{a} and {b} show the same usage', { a: a.name, b: b.name }),
    text: t('Both accounts show exactly the same usage and renewal, which happens when one account is signed in to both folders. The manager checks who is signed in to each.', { a: a.name, b: b.name }),
  }));
}

/**
 * The manager's news of each pair, once while it lasts (the event "account_twins"): told when a pair starts, forgotten
 * once its readings differ, so a pair that comes back is told again. Called after each usage reading is recorded.
 */
export function noteTwinReadings(config, { read = readUsage, store = twinStore, report = reportEvent, at = now() } = {}) {
  const pairs = twinReadings(latestReadings(config, read), at);
  const keys = pairs.map(p => pairKey(p.accounts));
  const told = store.read() ?? [];
  for (const p of pairs) {
    if (told.includes(pairKey(p.accounts))) continue;
    const [a, b] = p.accounts;
    report('account_twins', `The Claude accounts ${accountLabel(a)} and ${accountLabel(b)} show identical usage readings (5 hours ${Math.round(p.usage.five_hour.used * 100)}%, renewing ${formatDateTime(p.usage.five_hour.resets)}; week ${Math.round(p.usage.seven_day.used * 100)}%, renewing ${formatDateTime(p.usage.seven_day.resets)}): one account may be signed in to both folders while the identity read missed it. Check who is signed in to each with "node src/cli.mjs accounts"; if one folder shows the wrong account, sign it in again with the assisted sign-in (or confirm it if that is meant). Nothing is held for this: it is only a warning.`, { config });
  }
  if (JSON.stringify(told) !== JSON.stringify(keys)) store.write(keys);
  return pairs;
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
  const signIn = account.configDir
    ? `the assisted sign-in, "node src/cli.mjs account-login ${account.id} --assist${account.api ? '' : ' --expect-plan <plan>'}" (add --dir <fresh folder> while something runs on it)`
    : `the move to a folder of its own with the assisted sign-in, "node src/cli.mjs account-login ${account.id} --assist --move --expect-plan <plan>"`;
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
  // the manager's own account: its answers and Chiefmate's short calls run in that folder, on whoever is signed in there
  const mine = managerAccount(config).id === account.id;
  const way = accounts.find(b => b.id !== account.id && !b.missing);
  const own = mine
    ? ` This is YOUR OWN account (manager_account): your answers and Chiefmate's short calls run in that folder and spend whichever account is signed in there. First move yourself off it, before the sign-in or the move: node src/cli.mjs account-use ${way?.id ?? '<an account that is fine>'} --manager --why "<reason>"${way ?' (if its state is ok in node src/cli.mjs accounts; else another that is fine)' : ''}; then do the rest.`
    : '';
  return `The Claude account ${label}, on ${folderText(account)}: ${what}. Before: ${identityText(event.before)}. Now: ${event.kind === 'signed_out' ? 'no one signed in' : identityText(event.now)}. The crew's runs on it wait in the queue until you confirm it or a verified sign-in comes in; your conversation and ${owner}'s live sessions on it go on, only warned.${own} What to do: ${todo}`;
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

/** What an assisted sign-in expects, for the owner: "a***@example.com, plan team", or "". */
const expectText = expect => [expect?.email, expect?.plan ? t('plan {plan}', { plan: expect.plan }) : null].filter(Boolean).join(', ');

/**
 * The owner's notice of an account's assisted sign-in (assistView), or null: urgent while it waits for them (one line:
 * what to do) and when the wrong account signed in; for a day, an info one once verified.
 */
export function assistNotice(account, assist, at = now()) {
  const name = account.name ?? account.id;
  const want = expectText(assist.expect);
  const base = { id: `assist:${account.id}:${assist.status}:${assist.since}`, account: account.id, at: assist.ended ?? assist.since };
  if (assist.status === 'waiting') {
    return {
      ...base, level: 'urgent', title: t('Sign in to {account} in the window that opened', { account: name }),
      text: want
        ? t('In the private browser window, sign in with the account {expected} and click Authorize. Chiefmate checks the account by itself.', { expected: want })
        : t('In the private browser window, sign in with the account of {account} and click Authorize. Chiefmate checks the account by itself.', { account: name }),
    };
  }
  const recent = Date.parse(at) - Date.parse(assist.ended ?? assist.since) < 24 * 3600_000;
  // in its own folder, the wrong account is the "changed" alarm's (identityNotice)
  if (assist.status === 'wrong' && assist.fresh && recent) {
    return {
      ...base, level: 'urgent', title: t('The wrong account signed in to {account}', { account: name }),
      text: t('The sign-in brought {now}, not the account expected for {account}{expected}. Nothing was switched; the manager signs it in again.', { now: shownText(assist.seen), account: name, expected: want ? ` (${want})` : '' }),
    };
  }
  if (assist.status === 'verified' && recent) {
    return {
      ...base, level: 'info', title: t('{account} signed in and checked', { account: name }),
      text: assist.fresh
        ? t('{now}, now in a folder of its own ({dir}). Its work goes on there.', { now: shownText(assist.seen), dir: assist.dir ?? '' })
        : t('{now}. Its work goes on.', { now: shownText(assist.seen) }),
    };
  }
  return null;
}

/**
 * The app's notices of the accounts' sign-ins: an urgent one per account in an alarm, until it ends (a folder never
 * signed in has its own), and those of its assisted sign-in (assistNotice). Each with its "level".
 */
export function identityNotices(config, store = identityStore, at = now()) {
  const accounts = listAccounts(config);
  return accounts.flatMap(account => {
    const r = store.read(account) ?? {};
    const e = r.event;
    const assist = assistView(r, at);
    const shown = assist ? assistNotice(account, assist, at) : null;
    const alarm = !e || !HOLDING.includes(e.kind) || (e.kind === 'signed_out' && !e.before) ? null
      : { id: `identity:${account.id}:${e.kind}:${e.since}`, level: 'urgent', account: account.id, at: e.since, manager: true, ...identityNotice(account, e, accounts) };
    return [alarm, shown].filter(Boolean);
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
  const assist = ({ a, v }) => {
    const s = v.assist;
    if (!s || (s.status !== 'waiting' && Date.now() - Date.parse(s.ended ?? s.since) > 24 * 3600_000)) return '';
    const where = s.fresh ? ` in a fresh folder (${s.dir}), the account pointed at it once verified` : ' in its own folder (its crew waits meanwhile)';
    const what = {
      waiting: `waits for ${owner} to sign in and authorize since ${formatDateTime(s.since)}${where}`,
      verified: `verified ${formatDateTime(s.ended)}: ${identityText(s.seen)}${s.fresh ? `, now in ${s.dir}` : ''}`,
      wrong: `REFUSED ${formatDateTime(s.ended)}: ${identityText(s.seen)} signed in (${s.reason}); nothing was switched: sign it in again with the right account ("node src/cli.mjs account-login ${a.id} --assist ...")`,
      failed: `ended ${formatDateTime(s.ended)} with no one signed in (${s.reason ?? 'the window closed'})`,
      expired: `gave up waiting for ${owner} (started ${formatDateTime(s.since)}); nothing changed`,
    }[s.status];
    return what ? ` Assisted sign-in: ${what}.` : '';
  };
  const one = x => `${line(x)}${assist(x)}`;
  const line = ({ a, v, r }) => {
    if (v.state === 'signing_in') return `${accountLabel(a)}: SIGNING IN`;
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
