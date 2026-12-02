// The monthly API credit of an API account (src/accounts.mjs, "kind": "api"): what the crew's steps spent of it in the
// current cycle, kept in the account's own data (api-credit.json: dollars by day), and when its work waits. The cap is
// Chiefmate's own: past the credit, an organization with purchased credits or auto-reload would go on being charged, so
// no step starts with the credit spent, and each one gets what is left as its budget (--max-budget-usd). What a step
// costs is what Claude Code reports (resultCost); one stopped before reporting is estimated high (estimateCost).
import path from 'node:path';
import { accountData } from './accounts.mjs';
import { formatDateTime, formatMoney, t } from './i18n.mjs';
import { now, readJson, writeJson } from './util.mjs';

const FILE = 'api-credit.json';
const DAY = 86400_000;
const KEEP_DAYS = 100;
/** After the API refused a call for lack of credit, the account is tried again this much later at most. */
export const RETRY_MS = DAY;

/** Where an account's spending is kept. Tests give their own. */
export const creditStore = {
  read: account => readJson(path.join(accountData(account), FILE), {}),
  write: (account, record) => writeJson(path.join(accountData(account), FILE), record),
};

const dayKey = at => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const cents = usd => Math.round(usd * 1e6) / 1e6;

/** The cycle going on, for a renewal on a day of the month (the last one in a shorter month): { start, end } in ms. */
export function creditCycle(day, at = Date.now()) {
  const d = new Date(at);
  const on = month => {
    const last = new Date(d.getFullYear(), month + 1, 0).getDate();
    return new Date(d.getFullYear(), month, Math.min(day, last)).getTime();
  };
  const start = on(d.getMonth());
  return start <= at ? { start, end: on(d.getMonth() + 1) } : { start: on(d.getMonth() - 1), end: start };
}

/** What is wrong with an API account's settings, in the owner's words, or null. */
export function creditProblem(account) {
  if (!account?.api) return null;
  if (!account.configDir) return t('The API account {account} needs a folder of its own ("config_dir").', { account: account.name });
  if (!account.api.credit || !account.api.day) return t('The API account {account} needs "monthly_credit" (in dollars) and "renews_on" (the day of the month it renews) in the settings.', { account: account.name });
  return null;
}

/** An API account's credit now: { credit, spent, left, share, start, end, refused (until, or null), problem }; null for a plan's account. */
export function creditNow(account, { at = Date.now(), store = creditStore } = {}) {
  if (!account?.api) return null;
  const problem = creditProblem(account);
  if (problem) return { credit: account.api.credit, spent: 0, left: 0, share: null, start: null, end: null, refused: null, problem };
  const { start, end } = creditCycle(account.api.day, at);
  const record = store.read(account) ?? {};
  const from = dayKey(start);
  const spent = cents(Object.entries(record.days ?? {}).reduce((sum, [day, usd]) => (day >= from ? sum + (Number(usd) || 0) : sum), 0));
  const until = Date.parse(record.refused ?? '');
  const { credit } = account.api;
  return {
    credit, spent, left: Math.max(0, cents(credit - spent)), share: spent / credit,
    start: new Date(start).toISOString(), end: new Date(end).toISOString(), refused: until > at ? record.refused : null, problem: null,
  };
}

/**
 * Why an API account takes no new work now, or null: { why: "settings" | "spent" | "refused", until (null: until the
 * settings are fixed), note }. With too little left for a useful step (a dollar, or a tenth of a small credit), it is
 * spent. retry: only the hard stops (a refusal by the API may be tried again; the cap never gives way).
 */
export function creditHold(account, { at = Date.now(), store = creditStore, retry = false } = {}) {
  const c = creditNow(account, { at, store });
  if (!c) return null;
  if (c.problem) return { why: 'settings', until: null, note: c.problem };
  if (c.left < Math.min(1, c.credit / 10)) {
    return { why: 'spent', until: c.end, note: t('The month\'s API credit of {account} is used up ({spent} of {credit})', { account: account.name, spent: formatMoney(c.spent), credit: formatMoney(c.credit) }) };
  }
  if (c.refused && !retry) return { why: 'refused', until: c.refused, note: t('Anthropic refused the API account {account} for lack of credit', { account: account.name }) };
  return null;
}

/** What one call may spend, in dollars: what is left, shared among the account's runs at once. */
export const creditBudget = (account, options = {}) => cents((creditNow(account, options)?.left ?? 0) / account.api.parallel);

/** Adds what a call cost; refused: the API refused it for lack of credit (the account waits, at most RETRY_MS). Never throws. */
export function addCredit(account, { usd = 0, refused = false, at = Date.now(), store = creditStore } = {}) {
  try {
    const record = store.read(account) ?? {};
    const oldest = dayKey(at - KEEP_DAYS * DAY);
    const days = Object.fromEntries(Object.entries(record.days ?? {}).filter(([day]) => day >= oldest));
    const today = dayKey(at);
    if (usd > 0) days[today] = cents((Number(days[today]) || 0) + usd);
    const next = { ...record, days, updated: now() };
    if (refused) next.refused = new Date(Math.min(at + RETRY_MS, creditCycle(account.api.day, at).end)).toISOString();
    else if (usd > 0) delete next.refused; // a call that was charged: there is credit again
    store.write(account, next);
  } catch (error) {
    console.error('API credit:', error.message); // the record never gets in the way of the call
  }
}

// The API's words for no credit left, or a spend limit set in the Console, as Claude Code passes them on.
const REFUSED = /credit balance is too low|reached your specified (?:workspace )?api usage limits/i;
export const creditRefused = text => REFUSED.test(String(text ?? ''));

/**
 * What a result of Claude Code adds to its process's cost, in dollars: its "model_usage_since_last_result", which never
 * has the calls of an earlier process. Without it (an older Claude Code, an error before the run), what its total grew
 * ("total": the process's last one); never in a resumed session, whose total has the earlier processes' calls. null: it
 * doesn't tell, and the answers keep their estimate.
 */
export function resultCost(event, { total = 0, resumed = false } = {}) {
  const since = event.model_usage_since_last_result;
  if (since && typeof since === 'object') return Object.values(since).reduce((sum, m) => sum + (Number(m?.costUSD) || 0), 0);
  const grew = (Number(event.total_cost_usd) || 0) - total;
  return !resumed && grew > 0 ? grew : null;
}

/** Dollars per million tokens by model family, never below the price list's current models: [input, output, cache read, cache write]. */
const RATES = [[/haiku/i, [1, 5, 0.1, 2]], [/sonnet/i, [3, 15, 0.3, 6]], [/opus/i, [5, 25, 0.5, 10]], [/./, [10, 50, 1, 20]]];

/** A high estimate, in dollars, of one model answer's cost (its "usage", and the length of what it wrote, which the usage of a stream may leave out). */
export function estimateCost(model, usage = {}, written = 0) {
  const [input, output, read, write] = RATES.find(([family]) => family.test(model || '?'))[1];
  return ((usage?.input_tokens ?? 0) * input + Math.max(usage?.output_tokens ?? 0, written / 3) * output
    + (usage?.cache_read_input_tokens ?? 0) * read + (usage?.cache_creation_input_tokens ?? 0) * write) / 1e6;
}

/** An API account's credit in a few words, for the manager and the command line. */
export function creditText(account, options = {}) {
  const c = creditNow(account, options);
  if (!c) return '';
  if (c.problem) return c.problem;
  return `monthly API credit ${formatMoney(c.spent)} of ${formatMoney(c.credit)} used, renews ${formatDateTime(c.end)}${c.refused ? `; refused by the API for lack of credit, tried again ${formatDateTime(c.refused)}` : ''}`;
}
