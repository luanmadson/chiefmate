// The plan's free resets, the week's pace, and the alerts about your account, this computer and the settings' backup.
// Alerts only warn (a band in the app and a Windows notification, once each): they never pause anything.
import { accountLabel, findAccount, legacyAccount, listAccounts, manyAccounts } from './accounts.mjs';
import { loginCommand, loginFrom, loginWarning, loginWarnings } from './claude.mjs';
import { BACKUP_PROBLEMS, backupConfig, backupProblems, FULL_BACKUP_DIR, loadConfig, markBackupTold, saveConfig } from './config.mjs';
import { formatDateTime, formatPercent, t } from './i18n.mjs';
import { computer, formatBytes, freeShare, processes } from './machine.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { readState, readUsage, saveState } from './store.mjs';
import { readerSettings, readerStatus, readWhenDue } from './usagepage.mjs';
import { now } from './util.mjs';

const DAY = 86400_000;
const WEEK = 7 * DAY;
export const RAM_LOW = 0.15; // an episode of low memory starts below 15% free...
export const RAM_BACK = 0.2; // ...and ends above 20%
const USAGE_STEPS = [0.9, 0.7];
const WINDOWS = [
  ['five_hour', () => t('The 5-hour window')],
  ['seven_day', () => t("The plan's week")],
];

/** A window still running (its value is not from before a reset). */
export const current = w => typeof w?.used === 'number' && (!w.resets || Date.parse(w.resets) > Date.now());

// ---------- Free resets of the plan ----------

/** "2026-12-01" is the end of that day, in local time; anything else is read as a date and time. */
export function parseExpiry(text) {
  const s = String(text ?? '').trim();
  const day = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), 23, 59) : new Date(s);
  if (!s || Number.isNaN(d.getTime())) throw new Error(t('Invalid date: {text}. Use YYYY-MM-DD.', { text: s }));
  return d.toISOString();
}

/**
 * "plan_resets" in the settings: [{ kind: "full", expires: ISO, used: false, note, account }]. Claude Code doesn't
 * report them, so you record them (or the optional claude.ai reading does). Each comes back with its number, from 1,
 * and its Claude account (src/accounts.mjs): one recorded without it is of the account there was before accounts
 * (legacyAccount), also once that account has a folder of its own.
 */
export const planResets = (config = loadConfig()) => {
  const legacy = legacyAccount(config).id;
  return (config.plan_resets ?? []).map((g, i) => ({ ...g, account: g.account ?? legacy, index: i + 1, available: !g.used && (!g.expires || Date.parse(g.expires) > Date.now()) }));
};

/** The free resets still available, the first to expire first; with an account, only its own. */
export const availableResets = (config, account = null) =>
  planResets(config).filter(g => g.available && (!account || g.account === account.id)).sort((a, b) => (a.expires ?? '9').localeCompare(b.expires ?? '9'));

/** action: "add" (expires, note, account: the id of its Claude account, the default one when not given), "used" or "remove" (index, from 1). */
export function changeResets({ action, index, expires, note, account }) {
  const config = loadConfig();
  const list = config.plan_resets ?? [];
  const owner = findAccount(config, account);
  if (action === 'add' && owner.missing) throw new Error(t('Unknown Claude account: {id}', { id: owner.id }));
  if (action === 'add') list.push({ kind: 'full', expires: parseExpiry(expires), used: false, note: String(note ?? '').trim(), source: 'manual', account: owner.id });
  else {
    const i = Number(index) - 1;
    if (!list[i]) throw new Error(t('There is no free reset number {index}.', { index }));
    if (action === 'used') Object.assign(list[i], { used: true, used_at: now() });
    else if (action === 'remove') list.splice(i, 1);
    else throw new Error(t('Unknown action: {action}', { action }));
  }
  config.plan_resets = list;
  saveConfig(config);
  return planResets(config);
}

/** The week's pace: the share used against the share of the week gone by. */
export function weekPace(usage = readUsage()) {
  const w = usage.seven_day;
  if (!current(w) || !w.resets) return null;
  const elapsed = Math.min(1, Math.max(0, 1 - (Date.parse(w.resets) - Date.now()) / WEEK));
  const margin = elapsed - w.used;
  return { used: w.used, elapsed, margin, status: margin >= 0.05 ? 'slack' : margin > -0.05 ? 'even' : 'ahead' };
}

// ---------- Alerts ----------

function ramText(c) {
  const share = c.memory.free / c.memory.total;
  const top = c.projects.filter(p => p.ram > 0).slice(0, 3).map(p => `${p.name} ${formatBytes(p.ram)}`);
  return [
    t('Free memory on this computer is down to {percent} ({free} of {total}).', { percent: formatPercent(share), free: formatBytes(c.memory.free), total: formatBytes(c.memory.total) }),
    top.length ? t('Using the most: {list}.', { list: top.join(', ') }) : '',
  ].filter(Boolean).join(' ');
}

const usageText = (name, w) =>
  t('{window} of your account is at {percent}.', { window: name, percent: formatPercent(w.used) }) +
  (w.resets ? ` ${t('It resets {when}.', { when: formatDateTime(w.resets) })}` : '');

const suggestText = (week, grant) =>
  t("The plan's week is at {percent} and you have a free reset available until {when}: a good time to use it.", {
    percent: formatPercent(week.used), when: grant.expires ? formatDateTime(grant.expires) : '—',
  });

const expiryText = grant =>
  t('A free reset of your plan expires {when}, still unused.', { when: formatDateTime(grant.expires) }) + (grant.note ? ` (${grant.note})` : '');

/**
 * The warning about Claude Code's sign-in (src/claude.mjs): { title, text } for the owner, or null. With "account"
 * (several accounts in the settings, src/accounts.mjs), it names the account and its own command; "signed_out" is an
 * account no one signed in to yet.
 */
export function loginText(w = loginWarning(), account = null) {
  if (!w) return null;
  const named = account ? ` (${accountLabel(account)})` : '';
  if (w.step === 'signed_out') {
    return { title: t('Sign in to the Claude account {name}', { name: accountLabel(account) }), text: `${t("No one is signed in to this account yet, so its projects can't run. Use its Sign in button in Usage, or run in a terminal: {command}", { command: loginCommand(account) })}` };
  }
  // with accounts, the notice's button is the assisted sign-in (src/signin.mjs): a terminal's sign-in on Claude Code's
  // own folder would sign in whichever account the browser has
  const renew = account ? t("Renew it with the account's button in Usage, on the computer: a private window opens and Chiefmate checks the account.") : t('To renew it, run in a terminal: {command}', { command: loginCommand(account) });
  if (w.step === 'expired') {
    const text = account ? t('The sign-in of Claude Code to this account expired {when}: its work stops until you sign in again.', { when: formatDateTime(w.expires) }) : t('The sign-in of Claude Code on this computer expired {when}: the crew and the manager stop until you sign in again.', { when: formatDateTime(w.expires) });
    return { title: `${t('Claude Code sign-in expired')}${named}`, text: `${text} ${renew}` };
  }
  const facts = { from: formatDateTime(loginFrom(w.expires)), when: formatDateTime(w.expires) };
  const text = account ? t('The sign-in of Claude Code to this account may end from {from} on, and by {when} at the latest. Without it, its work stops.', facts) : t('The sign-in of Claude Code on this computer may end from {from} on, and by {when} at the latest. Without it, the crew and the manager stop.', facts);
  return { title: `${w.step === '1d' ? t('Claude Code sign-in about to end') : t('Claude Code sign-in expiring')}${named}`, text: `${text} ${renew}` };
}

/** The sign-ins that need the owner now, each with its account when the settings list several: [{ warning, account }]. */
export function loginNotices(config) {
  const many = manyAccounts(config);
  return loginWarnings(config).map(({ account, warning }) => ({ warning, account: many || warning.step === 'signed_out' ? account : null }));
}

// While a copy of the settings fails, it is tried again this often (besides every save and start).
export const BACKUP_RETRY_MINUTES = 10;

/**
 * A copy of the settings that fails (backupProblems in src/config.mjs), for the owner: { title, text }. It names the
 * setting, never its value nor the folder, and says the cause.
 */
export function backupText(p) {
  const setting = p.target === 'local' ? 'data/config-backup' : p.target;
  const why = {
    invalid: () => t('The copy of the settings in {setting} was not written: the folder is not valid or cannot be reached (a missing drive, a name not allowed, or a file in its place).', { setting }),
    no_access: () => t('The copy of the settings in {setting} was not written: Chiefmate has no permission to write in that folder.', { setting }),
    disk_full: () => t('The copy of the settings in {setting} was not written: the disk is full.', { setting }),
    in_git: () => t('The full copy of the settings is not written in {setting}: the folder is inside a git repository, and that copy carries your notes and secrets.', { setting }),
    same_folder: () => t('The full copy of the settings is not written in {setting}: it is the same folder as backup_dir, which keeps the redacted copy.', { setting }),
  }[p.cause] ?? (() => t('The copy of the settings in {setting} was not written (error {code}).', { setting, code: p.code ?? '?' }));
  return { title: t('Settings backup failed'), text: `${why()} ${t('Fix the folder or the setting: Chiefmate tries again every {minutes} minutes, and the last copy written stays as it was.', { minutes: BACKUP_RETRY_MINUTES })}` };
}

/** What the band at the top of the app shows now: { level: "warn" | "critical", text, view }. */
export function alerts(config, usage, c) {
  const list = [];
  if (c.memory.free / c.memory.total < RAM_LOW) list.push({ level: 'critical', text: ramText(c), view: 'projects' });
  // each Claude account's own windows and free resets (src/accounts.mjs), named when there are several
  for (const { account, usage: u, label } of accountUsages(config, usage)) {
    for (const [key, name] of WINDOWS) {
      const w = u[key];
      if (current(w) && w.used >= USAGE_STEPS.at(-1)) list.push({ level: w.used >= USAGE_STEPS[0] ? 'critical' : 'warn', text: usageText(label(name()), w), view: 'usage' });
    }
    const own = availableResets(config, account);
    if (own.length && current(u.seven_day) && u.seven_day.used >= 0.9) list.push({ level: 'warn', text: suggestText(u.seven_day, own[0]), view: 'usage' });
  }
  const available = availableResets(config);
  for (const g of available) if (g.expires && Date.parse(g.expires) - Date.now() <= 3 * DAY) list.push({ level: 'warn', text: expiryText(g), view: 'usage' });
  const reader = readerStatus();
  if (readerSettings(config).enabled && reader.error) list.push({ level: 'warn', text: t('Reading claude.ai: {problem}', { problem: reader.error }), view: 'usage' });
  return list;
}

/** The usage to watch: each Claude account's, named, with several (src/accounts.mjs); else the one account's, as before. */
function accountUsages(config, usage = readUsage()) {
  if (!manyAccounts(config)) return [{ account: null, usage, label: name => name, tag: '' }];
  return listAccounts(config).map(account => ({ account, usage: readUsage(account), label: name => `${name} (${account.name})`, tag: `${account.id}:` }));
}

/** Every 15 seconds: sends each alert to Windows once (per window and threshold, per reset, per episode of low memory). */
async function watch() {
  const config = loadConfig();
  const usage = readUsage();
  const state = readState();
  const before = JSON.stringify(state.alerts ?? null);
  const a = (state.alerts ??= { sent: {} });
  const fresh = key => !a.sent[key] && (a.sent[key] = now());
  const send = [];

  let lowMemory = false;
  const share = freeShare();
  if (share < RAM_LOW && !a.ram_low) lowMemory = a.ram_low = true;
  else if (share >= RAM_BACK && a.ram_low) a.ram_low = false;

  for (const { account, usage: u, label, tag } of accountUsages(config, usage)) {
    for (const [key, name] of WINDOWS) {
      const w = u[key];
      if (!current(w)) continue;
      const step = USAGE_STEPS.find(s => w.used >= s);
      if (!step) continue;
      const keys = USAGE_STEPS.filter(s => s <= step).map(s => `usage:${tag}${key}:${w.resets}:${s}`);
      if (keys.map(fresh)[0]) send.push({ title: `${t('Account usage at {percent}', { percent: formatPercent(w.used) })}${account ? ` (${account.name})` : ''}`, text: usageText(label(name()), w), target: 'chiefmate:usage', event: 'usage_alert', urgent: step >= 0.9 });
    }
    const own = availableResets(config, account);
    const week = u.seven_day;
    if (own.length && current(week) && week.used >= 0.9 && fresh(`reset-suggest:${tag}${week.resets}`)) {
      send.push({ title: `${t('Free reset available')}${account ? ` (${account.name})` : ''}`, text: suggestText(week, own[0]), target: 'chiefmate:usage', event: 'usage_alert' });
    }
  }
  const available = availableResets(config);
  for (const g of available.filter(x => x.expires)) {
    const left = Date.parse(g.expires) - Date.now();
    const id = `reset-expiry:${g.expires}:${g.note ?? ''}`;
    const step = left <= DAY ? '1d' : left <= 3 * DAY ? '3d' : null;
    if (!step) continue;
    const keys = step === '1d' ? [`${id}:1d`, `${id}:3d`] : [`${id}:3d`];
    if (keys.map(fresh)[0]) send.push({ title: t('Free reset expiring'), text: expiryText(g), target: 'chiefmate:usage', event: 'usage_alert', urgent: step === '1d' });
  }

  // Claude Code's sign-in, for each account: once 3 days before its earliest end, again from the day before it, and
  // once it expired; an account no one signed in to yet, once.
  for (const { warning: login, account } of loginNotices(config)) {
    const steps = ['3d', '1d', 'expired'];
    const tag = account ? `${account.id}:` : '';
    const keys = login.step === 'signed_out' ? [`login:${tag}signed_out`] : steps.slice(0, steps.indexOf(login.step) + 1).reverse().map(step => `login:${tag}${login.expires}:${step}`);
    if (keys.map(fresh)[0]) send.push({ ...loginText(login, account), target: 'chiefmate:usage', event: 'usage_alert', urgent: !['3d', 'signed_out'].includes(login.step) });
  }

  for (const [key, at] of Object.entries(a.sent)) if (Date.now() - Date.parse(at) > 30 * DAY) delete a.sent[key];
  if (JSON.stringify(a) !== before) saveState(state);
  readWhenDue(config);

  // A copy of the settings failing: the manager has it in its situation (backupLine), so it isn't news. Its trouble
  // never holds back the alerts above, already marked as sent.
  try {
    for (const p of backupAlerts(config)) send.push({ ...backupText(p), target: 'chiefmate:operations' });
  } catch (error) {
    console.error('Settings backup:', error.message);
  }

  if (lowMemory) {
    await processes(60_000).catch(() => {});
    send.unshift({ title: t('Low memory on this computer'), text: ramText(computer(config)), target: 'chiefmate:projects', event: 'memory_alert', urgent: true });
  }
  for (const n of send) {
    notify(n.title, n.text, n.target, { urgent: !!n.urgent });
    // The manager gets the alert as the owner does (in the owner's language): it only warns, nothing pauses.
    if (n.event) reportEvent(n.event, `Alert sent to the owner: ${n.title}. ${n.text}`, { config });
  }
}

let backupTried = Date.now(); // the start has just made the copies

/**
 * The settings' backup, for the watch: while a copy fails, tries again every BACKUP_RETRY_MINUTES (the notice leaves
 * once it works), then returns the problems the owner was not told of yet, marked as told: each cause once while it lasts.
 */
export function backupAlerts(config, { problems = BACKUP_PROBLEMS, fullDir = FULL_BACKUP_DIR } = {}) {
  if (!backupProblems(problems).length) return [];
  if (Date.now() - backupTried >= BACKUP_RETRY_MINUTES * 60_000) {
    backupTried = Date.now();
    backupConfig(config, { fullDir, problems });
  }
  const fresh = backupProblems(problems).filter(p => !p.told);
  if (fresh.length) markBackupTold(fresh, problems);
  return fresh;
}

export function startWatch() {
  const tick = () => watch().catch(error => console.error('Watch:', error.message));
  setInterval(tick, 15_000);
  tick();
}

// ---------- For the manager's situation ----------

export function computerLine(config) {
  const c = computer(config);
  const memory = `free memory ${formatPercent(c.memory.free / c.memory.total)} (${formatBytes(c.memory.free)} of ${formatBytes(c.memory.total)})`;
  if (!c.supported) return `This computer: ${memory}; the projects' processes are read on Windows only.`;
  const running = c.projects.filter(p => p.ram > 0).map(p => `${p.id} ${formatBytes(p.ram)}${[p.agent ? 'crew at work' : '', p.session ? 'live session' : ''].filter(Boolean).map(x => ` (${x})`).join('')}`);
  return `This computer: ${memory}; projects running here: ${running.join(', ') || 'none'}; Chiefmate itself ${formatBytes(c.chiefmate.ram)}.`;
}

/** The copies of the settings failing now (src/config.mjs), or '' when none: the place and cause, never a value. */
export function backupLine(owner = 'the owner', problems = backupProblems()) {
  if (!problems.length) return '';
  const place = { backup_dir: 'the redacted copy in backup_dir', local: 'the full copy on this computer (data/config-backup)', full_backup_dir: 'the full copy in full_backup_dir' };
  const why = { invalid: 'the folder is not valid or cannot be reached', no_access: 'no permission to write in the folder', disk_full: 'the disk is full', in_git: 'refused, the folder is inside a git repository', same_folder: 'refused, the same folder as backup_dir' };
  const list = problems.map(p => `${place[p.target] ?? p.target}: ${why[p.cause] ?? `error ${p.code ?? '?'}`}, since ${formatDateTime(p.since)}`);
  return `Settings backup failing (${owner} has a notice in the app and a Windows notification, once per cause; the last copy written stays; Chiefmate tries again every ${BACKUP_RETRY_MINUTES} minutes and on every save of the settings): ${list.join('; ')}. If ${owner} asks, explain the cause and that the fix is the folder or the setting in config/chiefmate.json.`;
}

export function planLine(config, usage) {
  const available = availableResets(config);
  const many = manyAccounts(config);
  const whose = g => (many ? `, of the account ${accountLabel(findAccount(config, g.account))}` : '');
  const resets = available.length
    ? `${available.length} available (${available.map(g => `#${g.index} ${g.expires ? `until ${formatDateTime(g.expires)}` : 'expiry unknown'}${whose(g)}${g.note ? `, ${g.note}` : ''}`).join('; ')})`
    : 'none available';
  const p = weekPace(usage);
  const pace = p
    ? `${formatPercent(p.used)} of the week used with ${formatPercent(p.elapsed)} of it gone (${p.status === 'slack' ? `${Math.round(p.margin * 100)} points of slack` : p.status === 'even' ? 'on pace' : `${Math.round(-p.margin * 100)} points ahead of pace`})`
    : 'not measured yet';
  return `Free plan resets: ${resets}. Week pace: ${pace}.`;
}
