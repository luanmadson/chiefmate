// The window resets of claude.ai: a model's free reset ("Redefinição do Fable", "Fable reset") gives the 5-hour window
// back at once (the week changes only if that model was used in it). Chiefmate uses one only when asked (the owner's
// button, the manager's "reset-window --yes") or, with an account's automatic mode on (off by default, the owner's
// switch on its card in Usage), by itself when it is worth it. Never the full reset, which zeroes the plan's week (at
// most a card for the owner, src/plan.mjs), and never anything that costs money.
// It acts through the claude.ai reader's own browser, on the account's reading profile (src/usagepage.mjs): it clicks
// only the window reset's button, and confirms only a confirmation that says it resets the 5-hour limit, with nothing
// about payment, a purchase, credits or the plan. Anything else is closed unconfirmed, and its reason kept. Each
// account's attempts and the owner's changes are kept in its window-resets.json (src/accounts.mjs, accountData).
import path from 'node:path';
import { accountData, findAccount, manyAccounts, projectAccount } from './accounts.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { formatDateTime, formatPercent, t } from './i18n.mjs';
import { isLocked } from './lockdown.mjs';
import { reportEvent } from './news.mjs';
import { notify } from './notify.mjs';
import { held } from './power.mjs';
import { quarantineHold } from './quarantine.mjs';
import { activeDoNow, heldByDoNow, releaseWindowWaits } from './queue.mjs';
import { accountEntry } from './spending.mjs';
import { holdReason, readSteer } from './steer.mjs';
import { listRuns, noteWindowReset, readUsage } from './store.mjs';
import { terminalHold } from './terminal.mjs';
import { readerAccount, readerAccounts, readerSettings, readerStatus, readUsagePage, RESET_WORDS, resetLabel, signedIn } from './usagepage.mjs';
import { clip, now, readJson, writeJson } from './util.mjs';

export const WINDOW_RESET_DEFAULTS = { auto: false, at_window: 0.98, below_week: 0.9, min_minutes: 60 };
const KEEP = 30; // the attempts and changes kept per account

// ---------- The settings ----------

const share = v => typeof v === 'number' && v > 0 && v <= 1;
const minutes = v => Number.isInteger(v) && v >= 0 && v <= 300;

/**
 * "window_reset": { "auto": false, "at_window": 0.98, "below_week": 0.9, "min_minutes": 60 }, general and in an
 * account's own entry in "accounts" (its own values first). The automatic mode uses a reset when the account's work
 * waits for the 5-hour window (or it is past "at_window" with work queued), the week is below "below_week" and more
 * than "min_minutes" are left before the window renews.
 */
export function windowResetSettings(config, account) {
  const general = config?.window_reset ?? {};
  const own = accountEntry(config, account)?.window_reset ?? {};
  const value = (key, ok) => [own[key], general[key]].find(ok) ?? WINDOW_RESET_DEFAULTS[key];
  return {
    auto: typeof own.auto === 'boolean' ? own.auto : general.auto === true,
    atWindow: value('at_window', share),
    belowWeek: value('below_week', share),
    minMinutes: value('min_minutes', minutes),
  };
}

/**
 * The owner's change (the switch on the account's card, "reset-window --auto"): { account, auto, at_window,
 * below_week, min_minutes }, saved in the account's own entry (in "window_reset" with no list), kept with who made it.
 */
export function changeWindowReset(body = {}, { config = loadConfig(), save = saveConfig, by = 'owner', file = null } = {}) {
  const account = findAccount(config, body.account);
  if (account.missing) throw new Error(t('Unknown Claude account: {id}', { id: account.id }));
  const entry = accountEntry(config, account);
  const target = entry ? (entry.window_reset ??= {}) : (config.window_reset ??= {});
  const changes = {};
  if (body.auto !== undefined) changes.auto = body.auto === true;
  for (const [key, ok, problem] of [
    ['at_window', share, () => t('The window share is a number above 0 and up to 1, such as 0.98.')],
    ['below_week', share, () => t('The week share is a number above 0 and up to 1, such as 0.9.')],
    ['min_minutes', minutes, () => t('The minutes before the renewal are a whole number from 0 to 300.')],
  ]) {
    if (body[key] === undefined) continue;
    const n = Number(body[key]);
    if (body[key] === '' || !ok(n)) throw new Error(problem());
    changes[key] = n;
  }
  Object.assign(target, changes);
  save(config);
  const record = readRecord(account, file);
  record.changes = [...(record.changes ?? []), { at: now(), by, ...changes }].slice(-KEEP);
  writeRecord(account, record, file);
  return windowResetSettings(config, account);
}

// ---------- What a reset would find ----------

const recordFile = account => path.join(accountData(account), 'window-resets.json');
/** An account's record: { attempts: [{ at, by, used, reason, ... }], told: { <window>: at }, changes }. */
export const readRecord = (account, file = null) => readJson(file ?? recordFile(account), {});
const writeRecord = (account, record, file = null) => writeJson(file ?? recordFile(account), record);

const live = (w, at) => typeof w?.used === 'number' && (!w.resets || Date.parse(w.resets) > at);

/**
 * The account's work in the queue: its projects' runs queued or waiting (for its limit), but those that can't start
 * anyway (held by the owner, a "Do now", the owner's focus, a quarantined file or the owner's free terminal).
 */
export function queuedWork(config, account, runs = listRuns(), { steer = readSteer(), doing = activeDoNow(runs) } = {}) {
  return runs.filter(r => ['queued', 'waiting'].includes(r.status) && !r.onHold && !heldByDoNow(r, doing)
    && projectAccount(config, r.project).id === account.id && !holdReason(r.project, steer) && !quarantineHold(r.project) && !terminalHold(r.project));
}

/**
 * What a window reset of an account would find now: its 5-hour window and week (as Claude Code last reported them),
 * the window resets the claude.ai reading last saw, its work in the queue, the settings, and whether the automatic
 * mode would use one now ("worth"; else "why": reader_off, not_signed_in, no_resets, window, week, renews_soon, no_work).
 * The window counts as full once a run of that work waits for it: the crew pauses at its own limit (85% in the normal
 * mode, src/spending.mjs), so its work stops before the window itself fills.
 */
export function resetFacts(config, account, { runs = listRuns(), usage = readUsage(account), reader = readerStatus(account), on = readerSettings(config).enabled, signed = signedIn(account), at = Date.now(), steer, doing, record = readRecord(account) } = {}) {
  const settings = windowResetSettings(config, account);
  const w = usage.five_hour;
  const week = usage.seven_day;
  const left = live(w, at) && w.resets ? Math.floor((Date.parse(w.resets) - at) / 60_000) : null;
  const seen = reader.window_resets ?? null;
  const valid = !!seen && (!seen.expires || Date.parse(seen.expires) > at);
  const count = valid ? seen.count : 0;
  const work = queuedWork(config, account, runs, { steer, doing });
  // its runs waiting for the 5-hour window (the crew's pause, or the account running out in a step), as releaseWindowWaits frees them
  const stopped = work.some(r => r.status === 'waiting' && r.limitWait?.window !== 'seven_day');
  const full = live(w, at) && (stopped || w.used > settings.atWindow || w.status === 'rejected');
  const why = [
    !on && 'reader_off',
    on && !signed && 'not_signed_in',
    !count && 'no_resets',
    !full && 'window',
    !(live(week, at) && week.used < settings.belowWeek) && 'week',
    !(left !== null && left > settings.minMinutes) && 'renews_soon',
    !work.length && 'no_work',
  ].filter(Boolean);
  const last = (record.attempts ?? []).at(-1) ?? null;
  return {
    account: { id: account.id, name: account.name },
    settings,
    window: { used: live(w, at) ? w.used : null, resets: live(w, at) ? w.resets ?? null : null, minutes: left, status: w?.status ?? null },
    week: { used: live(week, at) ? week.used : null, resets: live(week, at) ? week.resets ?? null : null },
    resets: { count, seen: seen?.count ?? null, expires: seen?.expires ?? null, models: seen?.models ?? [], read_at: seen ? reader.read_at ?? null : null },
    full: reader.grants ?? null,
    work: work.map(r => ({ id: r.id, title: r.title ?? r.id, project: r.project, status: r.status })),
    worth: !why.length,
    why,
    last,
    // a try for this window already made (used or not): the automatic mode tries once per window
    tried: !!w?.resets && (record.attempts ?? []).some(a => a.window === w.resets),
    using: using.has(account.id),
  };
}

/** Why the automatic mode would not use one now, in words: what holds it back first. */
export function whyText(f, lang) {
  const s = f.settings;
  const reasons = {
    reader_off: () => t('the claude.ai reading is off', {}, lang),
    not_signed_in: () => t("the account's reading profile is not signed in to claude.ai", {}, lang),
    no_resets: () => t('the last reading saw no window reset left', {}, lang),
    window: () => t('no run waits for the 5-hour window, at {used}, not past {at}', { used: formatPercent(f.window.used), at: formatPercent(s.atWindow) }, lang),
    week: () => t("the plan's week is at {used}, not below {below}", { used: formatPercent(f.week.used), below: formatPercent(s.belowWeek) }, lang),
    renews_soon: () => (f.window.minutes === null ? t('it is not known when the 5-hour window renews', {}, lang) : t('the 5-hour window renews in {minutes} min, not more than {min}', { minutes: f.window.minutes, min: s.minMinutes }, lang)),
    no_work: () => t("the account's projects have no work in the queue", {}, lang),
  };
  return f.why.map(k => reasons[k]()).join('; ');
}

// ---------- Acting on the page ----------

// What gives a reset away as something else: payment, a purchase, credits, the plan (in Portuguese and English).
const MONEY = /\b(?:pag(?:ar|amento|o|ue)|cobr(?:ar|an[çc]a|ad[oa])|compr(?:a|ar|e)|adquir\w*|cr[ée]ditos?|uso extra|assinatura|assinar|fatura|cart[ãa]o|pre[çc]o|cust(?:a|o)|upgrade|downgrade|pay(?:ment)?|paid|charge[ds]?|billing|bill(?:ed)?|purchase|buy|credits?|extra usage|overage|subscri(?:be|ption)|invoice|card|price|cost)\b|(?:mudar|mudan[çc]a|alterar|altera[çc][ãa]o|trocar|troca) (?:de |do |o )?plano|(?:change|switch) (?:your |the )?plan|R\$|US\$|€|\$\s?\d|\/(?:m[êe]s|month|mo)\b/i;
// What the confirmation of a window reset says: it resets the 5-hour limit.
const EXPECTED = /redefin\w*[^.]{0,80}(?:limite|janela) de (?:5|cinco) horas|(?:limite|janela) de (?:5|cinco) horas[^.]{0,80}redefin|reset\w*[^.]{0,80}(?:5|five)[- ]hour (?:limit|window)|(?:5|five)[- ]hour (?:limit|window)[^.]{0,80}reset/i;
const CONFIRM = /^(?:redefinir|confirmar|reset|confirm|sim|yes|continuar|continue|usar|use|ok)\b/i;
const CANCEL = /^(?:cancelar|cancel|fechar|close|voltar|back|agora n[ãa]o|not now|n[ãa]o|no)\b/i;
const pair = r => [r.source, r.flags];
const FLOW_WORDS = { ...RESET_WORDS, press: pair(/^(?:redefinir|reset|usar|use)\b/i), money: pair(MONEY) };

/**
 * In the page: the helpers both page functions use (they stand alone, as they go as their text): the visible parts of
 * an element's text, a control's name (its label, text and title), whether it is hidden or off, and the controls inside.
 */
export function pageTools(doc) {
  const text = el => String(el.innerText ?? el.textContent ?? '');
  const flat = s => s.replace(/\s+/g, ' ').trim();
  const hidden = el => {
    for (let e = el; e && e.getAttribute; e = e.parentElement) if (e.hasAttribute('hidden') || e.getAttribute('aria-hidden') === 'true') return true;
    return typeof el.checkVisibility === 'function' && !el.checkVisibility();
  };
  const control = el => ['BUTTON', 'A'].includes(el.tagName) || ['button', 'menuitem', 'link'].includes(el.getAttribute('role'))
    || (el.tagName === 'INPUT' && /^(?:button|submit)$/i.test(el.getAttribute('type') ?? ''));
  const controls = root => {
    const found = [];
    const walk = el => {
      for (const c of el.children) {
        if (control(c)) found.push(c);
        walk(c);
      }
    };
    walk(root);
    return found.filter(el => !hidden(el));
  };
  return {
    flat, hidden, controls,
    parts: el => text(el).split(/\n/).flatMap(l => l.split(/\s+[·•|]\s+/)).map(flat).filter(Boolean),
    name: el => flat([el.getAttribute('aria-label'), text(el), el.getAttribute('title'), el.getAttribute('value')].filter(Boolean).join(' ')),
    off: el => el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
  };
}

/**
 * In the page: the button of the window reset, marked with arg.mark. Its row is the nearest element around a button
 * whose text holds one reset's label: only a model's (never the full reset's), one row, one reset button in it, nothing
 * about money in it, and a reset left. { ok, reason (none, unclear, several, money, no_button, empty), label, model, count }.
 */
export function findWindowReset(doc, arg, pageTools, resetLabel) {
  const k = pageTools(doc);
  const re = w => new RegExp(w[0], w[1]);
  const money = re(arg.words.money);
  const rowOf = el => {
    for (let a = el; a && a !== doc.body.parentElement; a = a.parentElement) {
      const parts = k.parts(a);
      const labels = parts.map(p => ({ part: p, label: resetLabel(p, arg.words) })).filter(x => x.label);
      if (labels.length) return { el: a, parts, labels };
    }
    return null;
  };
  const rows = [];
  for (const button of k.controls(doc.body)) {
    const row = rowOf(button);
    if (!row || row.labels.length !== 1 || row.labels[0].label.kind !== 'window') continue;
    const known = rows.find(r => r.el === row.el);
    if (known) known.buttons.push(button);
    else rows.push({ ...row, buttons: [button] });
  }
  if (!rows.length) {
    const listed = k.parts(doc.body).some(p => resetLabel(p, arg.words)?.kind === 'window');
    return { ok: false, reason: listed ? 'unclear' : 'none' };
  }
  if (rows.length > 1) return { ok: false, reason: 'several' };
  const [row] = rows;
  const { part: label, label: found } = row.labels[0];
  const about = { label, model: found.model };
  if (money.test(row.parts.join(' · ')) || row.buttons.some(b => money.test(k.name(b)))) return { ok: false, reason: 'money', ...about };
  const press = row.buttons.filter(b => re(arg.words.press).test(k.name(b)));
  if (!press.length) return { ok: false, reason: 'no_button', ...about };
  if (press.length > 1) return { ok: false, reason: 'several', ...about };
  // how many are left: the label's own number, else the first number after it
  const after = row.parts.slice(row.parts.indexOf(label) + 1).map(p => p.match(re(arg.words.count))).find(Boolean);
  const count = found.count ?? (after ? Number(after[1]) : null);
  if (count === 0 || k.off(press[0])) return { ok: false, reason: 'empty', ...about, count: 0 };
  press[0].setAttribute('data-chiefmate-mark', arg.mark);
  return { ok: true, ...about, count, button: k.name(press[0]) };
}

/** In the page: the dialogs open now, each with its text and its controls, marked so they can be pressed. */
export function readDialogs(doc, arg, pageTools) {
  const k = pageTools(doc);
  const found = [];
  const walk = el => {
    for (const c of el.children) {
      const role = c.getAttribute('role');
      if (role === 'dialog' || role === 'alertdialog' || (c.tagName === 'DIALOG' && c.hasAttribute('open'))) found.push(c);
      else walk(c);
    }
  };
  walk(doc.body);
  return found.filter(d => !k.hidden(d)).map((d, i) => ({
    text: k.parts(d).join(' · '),
    buttons: k.controls(d).map((b, j) => {
      const mark = `${arg.mark}-d${i}-${j}`;
      b.setAttribute('data-chiefmate-mark', mark);
      return { name: k.name(b), mark, off: k.off(b) };
    }),
  }));
}

/**
 * Whether a confirmation may be confirmed: it says it resets the 5-hour limit, nothing in it is about money, and one
 * button confirms. { ok, reason (money, unexpected, no_confirm, several), confirm, cancel }; "cancel" (never one that
 * names money, "Cancel the subscription") closes it.
 */
export function checkDialog(d) {
  const cancel = d.buttons.find(b => CANCEL.test(b.name) && !MONEY.test(b.name)) ?? null;
  if (MONEY.test(d.text) || d.buttons.some(b => MONEY.test(b.name))) return { ok: false, reason: 'money', cancel };
  if (!EXPECTED.test(d.text)) return { ok: false, reason: 'unexpected', cancel };
  const confirm = d.buttons.filter(b => !b.off && CONFIRM.test(b.name) && !CANCEL.test(b.name));
  if (confirm.length !== 1) return { ok: false, reason: confirm.length ? 'several' : 'no_confirm', cancel };
  return { ok: true, confirm: confirm[0], cancel };
}

/** Closes what is open without confirming it: its cancel button, else Escape (twice at most). Whether it closed. */
async function dismiss(driver, cancel, dialogs, tries) {
  if (cancel) await driver.press(cancel.mark);
  else await driver.key('Escape');
  for (let i = 0; i < tries; i++) {
    if (!(await dialogs()).length) return true;
    await driver.wait(250);
  }
  await driver.key('Escape');
  return !(await dialogs()).length;
}

/**
 * The click itself, on the page the reader opened (driver: src/usagepage.mjs, or a made-up page in the tests): the
 * window reset's button, then its confirmation only when checkDialog allows it. { clicked, confirmed, reason, detail,
 * label, model, count, closed, page (the page read again after it) }.
 */
export async function resetFlow(driver, { tries = 40 } = {}) {
  const arg = { mark: `chiefmate-${Date.now().toString(36)}`, words: FLOW_WORDS };
  const dialogs = () => driver.run(readDialogs, arg, pageTools);
  const result = fields => ({ clicked: false, confirmed: false, reason: null, detail: null, label: null, model: null, count: null, ...fields });
  if ((await dialogs()).length) return result({ reason: 'dialog_open' });
  const found = await driver.run(findWindowReset, arg, pageTools, resetLabel);
  const about = { label: found.label ?? null, model: found.model ?? null, count: found.count ?? null };
  if (!found.ok) return result({ ...about, reason: found.reason });
  if (!(await driver.press(arg.mark))) return result({ ...about, reason: 'covered' });
  let open = [];
  for (let i = 0; i < tries && !(open = await dialogs()).length; i++) await driver.wait(250);
  const clicked = { ...about, clicked: true };
  if (!open.length) return result({ ...clicked, reason: 'no_dialog', page: await driver.reload() });
  const detail = clip(open[0].text, 300);
  if (open.length > 1) return result({ ...clicked, reason: 'several_dialogs', detail, closed: await dismiss(driver, null, dialogs, tries / 2) });
  const check = checkDialog(open[0]);
  if (!check.ok) return result({ ...clicked, reason: check.reason, detail, closed: await dismiss(driver, check.cancel, dialogs, tries / 2) });
  if (!(await driver.press(check.confirm.mark))) return result({ ...clicked, reason: 'covered', detail, closed: await dismiss(driver, check.cancel, dialogs, tries / 2) });
  // done once the confirmation closes; one that stays (or turns into something else) is closed as it is
  for (let i = 0; i < tries * 1.5 && (open = await dialogs()).length; i++) await driver.wait(250);
  if (open.length) {
    const stays = { ...clicked, confirmed: true, reason: 'still_open', detail: clip(open[0].text, 300) };
    return result({ ...stays, closed: await dismiss(driver, checkDialog(open[0]).cancel, dialogs, tries / 2), page: await driver.reload() });
  }
  return result({ ...clicked, confirmed: true, detail, page: await driver.reload() });
}

// ---------- Using one ----------

/** Why a reset was not used, for the owner (their language) or the manager ("en"). */
export function reasonText(code, lang) {
  const reasons = {
    dialog_open: () => t('Something was already open over the usage page: nothing was clicked.', {}, lang),
    none: () => t('The page lists no window reset.', {}, lang),
    unclear: () => t("The page doesn't show which button is the window reset's: nothing was clicked.", {}, lang),
    several: () => t('More than one button could be the window reset: none was clicked.', {}, lang),
    money: () => t('Something about payment, a purchase, credits or the plan was there: nothing was confirmed.', {}, lang),
    no_button: () => t("The window reset's button was not found.", {}, lang),
    empty: () => t('The page shows no window reset left.', {}, lang),
    covered: () => t('Something covered the button: it was not clicked.', {}, lang),
    no_dialog: () => t('No confirmation appeared after the click.', {}, lang),
    several_dialogs: () => t('More than one window opened after the click: nothing was confirmed.', {}, lang),
    unexpected: () => t("The confirmation didn't say it resets the 5-hour limit: it was not confirmed.", {}, lang),
    no_confirm: () => t("The confirmation's button was not found: it was not confirmed.", {}, lang),
    still_open: () => t('The confirmation stayed open after the click.', {}, lang),
    signed_out: () => t('The reading profile is signed out of claude.ai.', {}, lang),
    lockdown: () => t('The emergency lockdown engaged while the page opened: nothing was clicked.', {}, lang),
    error: () => t('The page could not be used.', {}, lang),
  };
  return (reasons[code] ?? (() => t('The usage page could not be read.', {}, lang)))();
}

const using = new Set();
const who = (by, owner) => (by === 'auto' ? 'the automatic mode' : by === 'manager' ? 'the manager' : owner);

/**
 * Uses one window reset of an account now, on its claude.ai page: refused in a lockdown, with the reading off or not
 * signed in, or while another one of the account goes on. Then the account's usage as the page shows it (store.mjs),
 * its runs waiting for the 5-hour window back in the queue, the manager's news and the owner's notification. Returns
 * the attempt kept in the record: { at, by, used, reason, reasonText, left, five_hour, released, ... }.
 * The stand-ins (read, signed, usage, before, saveUsage, release, report, tell, file) are the tests'.
 */
export async function useWindowReset(id, { config = loadConfig(), by = 'owner', at = Date.now(), ...stand } = {}) {
  const { read = readUsagePage, signed = signedIn, saveUsage = noteWindowReset, release = releaseWindowWaits, report = reportEvent, tell = notify, file = null } = stand;
  const account = readerAccount(config, id ?? null);
  if (account.missing) throw new Error(t('Unknown Claude account: {id}', { id: account.id }));
  if (isLocked()) throw new Error(t('Refused: Chiefmate is in emergency lockdown ({what}). Only the owner can release it, in the app or the command line on this computer.', { what: t('a window reset') }));
  if (process.env.CHIEFMATE_SMOKE) throw new Error(t("The smoke test's Chiefmate never opens claude.ai."));
  if (!readerSettings(config).enabled) throw new Error(t('The claude.ai reading is off: turn it on in Usage before using a window reset.'));
  if (!signed(account)) throw new Error(t("The account's reading profile is not signed in to claude.ai: sign in first, from its card in Usage."));
  if (using.has(account.id)) throw new Error(t('A window reset of this account is already going on.'));
  using.add(account.id);
  try {
    const usage = stand.usage ?? readUsage(account);
    const before = stand.before !== undefined ? stand.before : readerStatus(account).window_resets ?? null;
    const status = await read(config, { account, act: driver => resetFlow(driver) });
    const out = status.outcome ?? { clicked: false, confirmed: false, reason: status.cause === 'signed_out' ? 'signed_out' : 'error', detail: status.error ?? null };
    const left = status.ok ? status.window_resets?.count ?? null : null;
    const had = out.count ?? before?.count ?? null;
    // confirmed and closed, or (with no confirmation to go by) one fewer on the page
    const used = (out.confirmed && !out.reason) || (out.clicked && left !== null && had !== null && left < had);
    const entry = {
      at: new Date(at).toISOString(), by, used, reason: used ? null : out.reason ?? 'error', detail: out.detail ?? null,
      label: out.label ?? null, model: out.model ?? null, closed: out.closed ?? null, left,
      five_hour: status.ok ? status.five_hour ?? null : null, window: usage.five_hour?.resets ?? null, released: [],
    };
    if (used) {
      saveUsage(account, entry.five_hour);
      entry.released = release(account.id, config);
    }
    const record = readRecord(account, file);
    record.attempts = [...(record.attempts ?? []), entry].slice(-KEEP);
    writeRecord(account, record, file);
    tellAbout(entry, account, config, { report, tell });
    return { ...entry, reasonText: entry.reason ? reasonText(entry.reason) : null };
  } finally {
    using.delete(account.id);
  }
}

/** The manager's news (always, in English) and, for a reset used, the owner's notification. */
function tellAbout(entry, account, config, { report, tell }) {
  const owner = config.owner || 'the owner';
  const name = manyAccounts(config) ? ` of the account ${account.name} (${account.id})` : '';
  const left = entry.left === null ? 'how many are left is not known' : `${entry.left} left`;
  if (entry.used) {
    const back = entry.released.length ? `${entry.released.length} run(s) waiting for its limit went back to the queue (${entry.released.join(', ')})` : 'no run was waiting for its limit';
    const shows = entry.five_hour === null ? '' : ` The 5-hour window shows ${formatPercent(entry.five_hour)} now;`;
    report('window_reset', `Window reset used on claude.ai${name}${entry.model ? ` (${entry.model})` : ''}, by ${who(entry.by, owner)}: ${left}.${shows} ${back}.`, { config });
    tell(t('Window reset used'), `${manyAccounts(config) ? `${account.name}: ` : ''}${entry.left === null ? t('The 5-hour window is back.') : t('The 5-hour window is back; {count} window reset(s) left.', { count: entry.left })}`, 'chiefmate:usage');
    return;
  }
  report('window_reset', `A window reset${name} was not used (asked by ${who(entry.by, owner)}): ${reasonText(entry.reason, 'en')}${entry.detail ? ` What the page showed: "${entry.detail}".` : ''}${entry.closed === false ? ' The confirmation could not be closed.' : ''} Nothing else was clicked; ${owner} can use one by hand on claude.ai.`, { config });
}

// ---------- The automatic mode, and the owner told ----------

let checking = false;

/**
 * Every minute (the server): for each account read on claude.ai whose window reset is worth it now (resetFacts), once
 * per window: with its automatic mode on, uses one; off (or after a try that failed), tells the owner at once, an
 * urgent notification that shows in away mode too (the app's card is resetNotices). Nothing in a lockdown or on
 * standby ("stopped"). "facts", "use", "tell", "report", "stopped" and "file" are the tests'.
 */
export async function checkWindowResets({ config = loadConfig(), at = Date.now(), facts = null, use = useWindowReset, tell = notify, report = reportEvent, stopped = () => isLocked() || held(), file = null } = {}) {
  if (checking || stopped() || !readerSettings(config).enabled) return [];
  checking = true;
  const done = [];
  try {
    const runs = facts ? [] : listRuns();
    for (const account of readerAccounts(config)) {
      const record = readRecord(account, file);
      const f = facts ? facts(account, record) : resetFacts(config, account, { runs, at, record });
      if (!f.worth || f.using) continue;
      const window = f.window.resets;
      if (f.settings.auto && !f.tried) {
        done.push(await use(account.id, { config, by: 'auto', file }).catch(error => ({ used: false, reason: 'error', detail: error.message })));
        continue;
      }
      if (record.told?.[window]) continue;
      record.told = Object.fromEntries([...Object.entries(record.told ?? {}).slice(-KEEP), [window, now()]]);
      writeRecord(account, record, file);
      const named = manyAccounts(config) ? ` (${account.name})` : '';
      tell(`${t('Work waits for the 5-hour window')}${named}`, noticeText(f), 'chiefmate:usage', { urgent: true });
      report('window_reset', `The 5-hour window${named ? ` of the account ${account.name} (${account.id})` : ''} is at ${formatPercent(f.window.used)} with ${f.work.length} run(s) waiting and ${f.resets.count} window reset(s) left; ${f.settings.auto ? 'the automatic mode tried this window already and stopped' : 'its automatic mode is off'}, so ${config.owner || 'the owner'} got an urgent notification and a card. Use one (reset-window --account ${account.id} --yes) only on their word.`, { config });
      done.push({ told: account.id, window });
    }
  } finally {
    checking = false;
  }
  return done;
}

/** The card's sentence: how full the window is, when it renews, the work waiting and the resets left. */
function noticeText(f) {
  const facts = {
    used: formatPercent(f.window.used), minutes: f.window.minutes ?? '—', runs: f.work.length, count: f.resets.count,
    until: f.resets.expires ? formatDateTime(f.resets.expires) : '—',
  };
  const tried = f.settings.auto && f.tried && f.last && !f.last.used ? ` ${t('The automatic mode tried and stopped: {reason}', { reason: reasonText(f.last.reason) })}` : '';
  return `${t('It is at {used} and renews in {minutes} min, with {runs} run(s) waiting. A window reset of claude.ai gives it back now ({count} left, valid until {until}).', facts)}${tried}`;
}

/**
 * The owner's card for each account whose window reset is worth it and waits for them (its automatic mode off, or a
 * try of it that failed this window), for src/attention.mjs: urgent, with the button that uses one.
 */
export function resetNotices(config = loadConfig(), { runs = listRuns(), at = Date.now() } = {}) {
  if (!readerSettings(config).enabled) return [];
  const many = manyAccounts(config);
  return readerAccounts(config).flatMap(account => {
    const f = resetFacts(config, account, { runs, at });
    if (!f.worth || f.using || (f.settings.auto && !f.tried)) return [];
    return [{
      id: `window-reset:${account.id}:${f.window.resets}`, level: 'urgent', kind: 'window-reset', account: account.id, view: 'usage', seenable: false,
      title: many ? t('The work of {account} waits for the 5-hour window', { account: account.name }) : t('Work waits for the 5-hour window'),
      text: noticeText(f),
    }];
  });
}

/**
 * Each account's window resets for the app's card: the settings, what was read, whether it is worth it now, the last
 * try, and "held": with the automatic mode on and the window past its share, what keeps it from using one.
 */
export function resetView(config, account, { runs = listRuns(), at = Date.now() } = {}) {
  const f = resetFacts(config, account, { runs, at });
  return {
    settings: f.settings, resets: f.resets, worth: f.worth, using: f.using,
    held: f.settings.auto && !f.worth && !f.why.includes('window') ? whyText(f) : null,
    last: f.last ? { at: f.last.at, by: f.last.by, used: f.last.used, left: f.last.left, reason: f.last.reason ? reasonText(f.last.reason) : null } : null,
  };
}

/** The manager's lines: each account's window resets, its automatic mode and what holds it back now, or '' with the reading off. */
export function windowResetLines(config = loadConfig(), { runs = listRuns(), at = Date.now() } = {}) {
  if (!readerSettings(config).enabled) return '';
  const owner = config.owner || 'the owner';
  const many = manyAccounts(config);
  const lines = readerAccounts(config).map(account => {
    const f = resetFacts(config, account, { runs, at });
    const s = f.settings;
    const seen = f.resets.seen === null ? 'none seen on claude.ai yet' : `${f.resets.count} left${f.resets.models.length ? ` (${f.resets.models.join(', ')})` : ''}${f.resets.expires ? `, valid until ${formatDateTime(f.resets.expires)}` : ''}, read ${formatDateTime(f.resets.read_at)}`;
    const mode = `automatic mode ${s.auto ? 'on' : 'off'} (it uses one when the account's work waits for the 5-hour window or the window passes ${formatPercent(s.atWindow)}, with the week below ${formatPercent(s.belowWeek)} and more than ${s.minMinutes} min before the window renews)`;
    const now = f.worth ? `worth it now (${f.work.length} run(s) waiting)` : `not now: ${whyText(f, 'en')}`;
    const last = f.last ? ` Last try ${formatDateTime(f.last.at)} by ${who(f.last.by, owner)}: ${f.last.used ? `used, ${f.last.left ?? '?'} left` : `not used, ${reasonText(f.last.reason, 'en')}`}.` : '';
    return `- ${many ? `${account.name} (${account.id})` : 'The account'}: ${seen}; ${mode}; ${now}.${last}`;
  });
  return [`Window resets of claude.ai (a model's free reset gives the 5-hour window back; the week changes only if that model was used in it). "node src/cli.mjs reset-window --account <id>" shows what it would do; "--yes" uses one: while an account's automatic mode is off, only on ${owner}'s word. The full reset (it zeroes the week) is never used by Chiefmate nor by you:`, ...lines].join('\n');
}

export function startWindowResets() {
  const tick = () => checkWindowResets().catch(error => console.error('Window resets:', error.message));
  setInterval(tick, 60_000).unref?.();
  setTimeout(tick, 30_000).unref?.();
}
