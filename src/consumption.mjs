// One ledger of every call Chiefmate makes to a model (data/manager/consumption/<YYYY-MM>.jsonl): who spent it (its
// purpose), on what (the run's area, project and agent), on which account and model, its tokens, its context and cache.
// From it: what each purpose, area, project or agent took of the total and of each account's plan windows, never money.
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { listAccounts } from './accounts.mjs';
import { t } from './i18n.mjs';
import { readUsage, stepsOf, usageWindows } from './store.mjs';
import { DATA, ensureDir, now, readJson } from './util.mjs';

export const LEDGER = path.join(DATA, 'manager', 'consumption');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const SPANS = { five_hour: 5 * HOUR, seven_day: 7 * DAY };

// Who spent: the crew's steps, the manager's final reviews, the team leads, the manager's conversation, the live
// sessions, a crew member consulted in real time (src/consult.mjs; "caller": who asked) and Chiefmate's own short calls
// (titles, summaries, digests); "rescuer" and "analyst" are older rows'.
export const PURPOSES = ['crew', 'review', 'lead', 'manager', 'live', 'consult', 'rescuer', 'analyst', 'short'];
// What a run is for, chosen by who queues it (--area), else by its mission or board item; conflicts and scheduled
// missions have their own when none was given.
export const AREAS = ['product', 'app', 'accounts', 'security', 'continuity', 'conflicts', 'routine'];
export const GROUPS = ['purpose', 'area', 'project', 'agent'];

/** An area as given ("" or none: null); an unknown one is an error. */
export function parseArea(value) {
  const area = String(value ?? '').trim().toLowerCase();
  if (!area) return null;
  if (!AREAS.includes(area)) throw new Error(t('Unknown area "{area}": choose one of {list}.', { area, list: AREAS.join(', ') }));
  return area;
}

/** A run's area: its own, else a conflict's fix or a scheduled mission's; null when nothing says. */
export const runArea = run => run?.area
  ?? (run?.fixOf || run?.origin === 'conflict' || /\bconflit|\bconflict/i.test(run?.title ?? '') ? 'conflicts' : null)
  ?? (String(run?.origin ?? '').startsWith('schedule') ? 'routine' : null);

/** Who spent a step's calls: the team lead's, the final review's (the manager's) or the crew's. */
export const stepPurpose = (step, finalReview = false) => (step?.agent === 'lead' ? 'lead' : finalReview || step?.agent === 'manager' ? 'review' : 'crew');

// The relative weight of a token by model and kind (input, output, cache write, cache read), in proportion to the
// list prices with Opus's input as 1: how the plan's usage tends to weigh them. A weight, never a price.
const WEIGHTS = { fable: [2, 10, 4, 0.05], opus: [1, 5, 2, 0.05], sonnet: [0.5, 2.5, 1, 0.025], haiku: [0.025, 0.125, 0.05, 0.0025] };
const num = n => (Number.isFinite(n) && n > 0 ? n : 0);

/** A call's tokens weighed by its model (an unknown model, and Codex or Grok, as Opus). */
export function weigh(tokens = {}, model = '') {
  const family = Object.keys(WEIGHTS).find(f => String(model ?? '').toLowerCase().includes(f)) ?? 'opus';
  const [input, output, write, read] = WEIGHTS[family];
  return num(tokens.input) * input + num(tokens.output) * output + num(tokens.cacheWrite) * write + num(tokens.cacheRead) * read;
}

const sumTokens = tokens => num(tokens?.input) + num(tokens?.output) + num(tokens?.cacheRead) + num(tokens?.cacheWrite);

/**
 * One entry of the ledger from a call's result. spend: { purpose, project, area, run, step, agent, trigger } as the
 * caller tagged it (no purpose: a short call). account: the id of the account its usage went to (null: none, or not Claude).
 */
export function spendEntry({ spend = {}, result = {}, account = null, tool = 'claude', model = null, effort = null, resumed = false, at = now() }) {
  const tokens = result.tokens ?? {};
  return {
    v: 1, at, purpose: PURPOSES.includes(spend.purpose) ? spend.purpose : 'short',
    project: spend.project ?? null, area: spend.area ?? null, run: spend.run ?? null, step: spend.step ?? null, agent: spend.agent ?? null,
    ...(spend.trigger ? { trigger: spend.trigger } : {}),
    ...(spend.caller ? { caller: spend.caller } : {}),
    account, tool, model: model ?? null, effort: effort ?? null,
    tokens: { input: num(tokens.input), output: num(tokens.output), cacheRead: num(tokens.cacheRead), cacheWrite: num(tokens.cacheWrite) },
    context: result.context ? { used: num(result.context.used), window: num(result.context.window), compactions: num(result.context.compactions), ...(num(result.context.manual) ? { manual: num(result.context.manual) } : {}) } : null,
    subagents: num(result.subagents), turns: num(result.turns), resumed: !!resumed, durationMs: num(result.durationMs), ok: !!result.ok,
  };
}

/** Appends a call to the ledger (one file a month); a call with no tokens and no time is left out. Never throws. */
export function recordSpend(entry, dir = LEDGER) {
  if (!sumTokens(entry.tokens) && !entry.durationMs) return false;
  try {
    ensureDir(dir);
    appendFileSync(path.join(dir, `${entry.at.slice(0, 7)}.jsonl`), `${JSON.stringify(entry)}\n`);
    return true;
  } catch (error) {
    console.error('Consumption ledger:', error.message); // a ledger that fails never gets in the way of the call
    return false;
  }
}

/** The ledger's entries since a moment (ms). */
export function readSpend({ since = 0, dir = LEDGER } = {}) {
  let names;
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const month = new Date(since).toISOString().slice(0, 7);
  return names.filter(n => /^\d{4}-\d{2}\.jsonl$/.test(n) && n.slice(0, 7) >= month).sort().flatMap(n => {
    let text = '';
    try {
      text = readFileSync(path.join(dir, n), 'utf8');
    } catch {
      return [];
    }
    return text.split('\n').flatMap(line => {
      try {
        const e = JSON.parse(line);
        return Date.parse(e.at) >= since ? [e] : [];
      } catch {
        return [];
      }
    });
  });
}

/**
 * The run steps the ledger has no entry for (the ones before it existed), as entries: one per step, with its totals.
 * seen: the "<run>#<step>" the ledger has.
 */
export function runEntries(runs = [], seen = new Set()) {
  return runs.flatMap(run => {
    const steps = stepsOf(run);
    return steps.flatMap((step, i) => {
      const at = step.ended ?? step.paused?.at ?? step.started;
      if (!at || seen.has(`${run.id}#${i + 1}`) || !sumTokens(step.tokens)) return [];
      const finalReview = !!run.review && i === steps.length - 1;
      return [{
        ...spendEntry({
          spend: { purpose: stepPurpose(step, finalReview), project: run.project, area: runArea(run), run: run.id, step: i + 1, agent: step.agent },
          result: { tokens: step.tokens, context: step.context, subagents: step.subagents, turns: step.turns, durationMs: step.durationMs, ok: step.status === 'done' },
          account: step.account ?? null, tool: step.tool ?? 'claude', model: step.model, effort: step.effort, at,
        }),
        from: 'run',
      }];
    });
  });
}

/** Every entry since a moment: the ledger's, and the run steps from before it. */
export function spendSince(since, { runs = [], dir = LEDGER } = {}) {
  const ledger = readSpend({ since, dir });
  const seen = new Set(ledger.filter(e => e.run && e.step).map(e => `${e.run}#${e.step}`));
  return [...ledger, ...runEntries(runs, seen).filter(e => Date.parse(e.at) >= since)];
}

/** Each Claude account's window readings ({ five_hour: [{ used, resets }], seven_day: [...] }) ending after a moment. */
export function accountSamples(config, since) {
  return Object.fromEntries(listAccounts(config).map(account => {
    const usage = readUsage(account);
    return [account.id, Object.fromEntries(Object.keys(SPANS).map(kind => {
      const dir = path.join(usageWindows(account), kind);
      let names = [];
      try {
        names = readdirSync(dir);
      } catch {
        // no window read yet
      }
      const byReset = new Map(names.filter(n => /^\d+\.json$/.test(n) && Number.parseInt(n, 10) > since)
        .map(n => readJson(path.join(dir, n), null)).filter(Boolean).map(s => [s.resets, s]));
      if (usage[kind]?.resets) byReset.set(usage[kind].resets, usage[kind]);
      return [kind, [...byReset.values()]];
    }))];
  }));
}

const groupOf = (e, by) => (by === 'purpose' ? e.purpose : by === 'area' ? e.area ?? 'none' : by === 'project' ? e.project ?? 'none' : e.agent ?? e.purpose);

/**
 * What each group (by purpose, area, project or agent) took over the last days: { by, days, since, total, rows, accounts,
 * answers }. Each row: { key, calls, tokens, weighted, share (of the weighted total), cacheRead (the share of the context
 * read from the cache), context (the mean context of a call), compactions, subagents, resumed, points: { account: {
 * five_hour, seven_day } } }. The points are each account's window readings (samples) shared out by weighted tokens among
 * the calls on that account inside each window: a window's whole reading goes to its calls, the group's part to the
 * group, and the windows that ended in the period, or go on, add up. answers: the manager's answers by what woke it.
 */
export function consumption({ by = 'purpose', days = 7, at = Date.now(), entries, samples = {}, purposes = null } = {}) {
  if (!GROUPS.includes(by)) throw new Error(t('Group by one of {list}.', { list: GROUPS.join(', ') }));
  days = Number(days);
  if (!Number.isFinite(days) || days <= 0 || days > 90) throw new Error(t('Choose between 1 and 90 days.'));
  const since = at - days * DAY;
  const timed = entries.map(e => ({ ...e, ms: Date.parse(e.at), weight: weigh(e.tokens, e.model) })).filter(e => Number.isFinite(e.ms) && e.ms <= at);
  // only some purposes (--purpose crew,review): the shares among them; a window's points still weigh every call
  const only = purposes?.length ? new Set(purposes) : null;
  const inPeriod = timed.filter(e => e.ms >= since && (!only || only.has(e.purpose)));
  const rows = new Map();
  const row = key => rows.get(key) ?? rows.set(key, { key, calls: 0, tokens: 0, weighted: 0, input: 0, cacheRead: 0, contextSum: 0, contextCalls: 0, compactions: 0, manual: 0, subagents: 0, resumed: 0, points: {} }).get(key);
  for (const e of inPeriod) {
    const r = row(groupOf(e, by));
    r.calls++;
    r.tokens += sumTokens(e.tokens);
    r.weighted += e.weight;
    r.input += num(e.tokens?.input) + num(e.tokens?.cacheRead) + num(e.tokens?.cacheWrite);
    r.cacheRead += num(e.tokens?.cacheRead);
    if (e.context?.used) [r.contextSum, r.contextCalls] = [r.contextSum + e.context.used, r.contextCalls + 1];
    r.compactions += num(e.context?.compactions);
    r.manual += num(e.context?.manual);
    r.subagents += num(e.subagents);
    if (e.resumed) r.resumed++;
  }
  for (const [account, kinds] of Object.entries(samples)) {
    for (const [kind, list] of Object.entries(kinds ?? {})) {
      for (const s of list ?? []) {
        const end = Date.parse(s.resets);
        if (!Number.isFinite(end) || !Number.isFinite(s.used) || end <= since || end - SPANS[kind] > at) continue;
        const inside = timed.filter(e => e.account === account && e.ms > end - SPANS[kind] && e.ms <= end);
        const whole = inside.reduce((sum, e) => sum + e.weight, 0);
        if (!whole) continue;
        for (const e of inside) {
          if (e.ms < since || (only && !only.has(e.purpose))) continue;
          const points = (row(groupOf(e, by)).points[account] ??= { five_hour: 0, seven_day: 0 });
          points[kind] += (s.used * 100 * e.weight) / whole;
        }
      }
    }
  }
  const total = inPeriod.reduce((sum, e) => sum + e.weight, 0);
  const round = n => Math.round(n * 10) / 10;
  const list = [...rows.values()].filter(r => r.calls).map(({ input, contextSum, contextCalls, ...r }) => ({
    ...r, weighted: Math.round(r.weighted), share: total ? round((r.weighted / total) * 100) : 0,
    cacheRead: input ? round((r.cacheRead / input) * 100) : null, context: contextCalls ? Math.round(contextSum / contextCalls) : null,
    points: Object.fromEntries(Object.entries(r.points).map(([a, p]) => [a, { five_hour: round(p.five_hour), seven_day: round(p.seven_day) }])),
  })).sort((a, b) => b.weighted - a.weighted);
  return {
    by, days, since: new Date(since).toISOString(), at: new Date(at).toISOString(),
    total: { calls: inPeriod.length, tokens: inPeriod.reduce((sum, e) => sum + sumTokens(e.tokens), 0), weighted: Math.round(total) },
    ...(only ? { purposes: [...only] } : {}), rows: list, accounts: Object.keys(samples), answers: managerAnswers(inPeriod, total),
  };
}

export const PLAN_PERIODS = ['window', 'week', 'lastweek', '7d', 'month', 'custom'];
// Each purpose's part in a project's usage: the crew's work (steps, reviews, team leads), live sessions, the manager's
// conversation, and Chiefmate's short calls (titles, summaries).
const PART = { crew: 'crew', review: 'crew', lead: 'crew', consult: 'crew', rescuer: 'crew', analyst: 'crew', live: 'live', manager: 'manager', short: 'other' };
const MANAGER = '@manager';
const OTHER = '@other';
const localDayStart = ms => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime();
const addDays = (ms, n) => { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); };
const parseDay = text => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text ?? ''));
  const d = m && new Date(+m[1], m[2] - 1, +m[3]);
  return d && d.getDate() === +m[3] ? d.getTime() : NaN;
};

/** The time buckets of a period: by hour (the 5-hour window), by day, or by week (Monday) past 31 days. */
function buckets(from, to, period) {
  if (period === 'window') {
    const list = [];
    for (let ms = from - (from % HOUR); ms < to; ms += HOUR) list.push(ms);
    return { step: 'hour', list };
  }
  const weekly = to - from > 31 * DAY;
  let ms = localDayStart(from);
  if (weekly) ms = addDays(ms, -((new Date(ms).getDay() + 6) % 7));
  const list = [];
  for (; ms < to; ms = addDays(ms, weekly ? 7 : 1)) list.push(ms);
  return { step: weekly ? 'week' : 'day', list };
}

/**
 * What each project took of each Claude account's plan in a period, for the Usage section's chart: { period, unit
 * ('five_hour' or 'seven_day'), accounts: [{ id, from, to, used, left, measured, unmeasured, step, buckets, rows }] }.
 * period: the current 5-hour window, the current plan week, the one before, the last 7 days, this calendar month, or
 * from..to (YYYY-MM-DD, both included, up to 92 days). Each window's reading on an account is shared out by weighted
 * tokens among the calls on that account inside it (the crew's, live sessions', the manager's conversation, Chiefmate's
 * short calls; an estimate), and each call's share counts in the period where it was made. Each row: { key (a project, or
 * '@manager' and '@other' for the calls tied to none), points, parts: { crew, live, manager, other }, series (points per
 * bucket) }, largest first. used and left: the account's reading of a period that is one window (5 hours, a plan week);
 * else used is the rows' sum and left null. unattributed: the part of the reading with no call of Chiefmate's in the
 * period (Claude used elsewhere, or before the ledger). unmeasured: the share of the period's weighted tokens with no reading.
 */
export function planUsage({ period = 'week', from, to, at = Date.now(), entries = [], samples = {}, accounts = [], legacy = null } = {}) {
  if (!PLAN_PERIODS.includes(period)) throw new Error(t('Choose one of the periods: {list}.', { list: PLAN_PERIODS.join(', ') }));
  let customFrom, customTo;
  if (period === 'custom') {
    customFrom = parseDay(from);
    customTo = Number.isFinite(parseDay(to)) ? addDays(parseDay(to), 1) : NaN;
    if (!Number.isFinite(customFrom) || !Number.isFinite(customTo) || customTo <= customFrom || customTo - customFrom > 92 * DAY) {
      throw new Error(t('Choose a start and an end date, at most 92 days apart.'));
    }
  }
  const unit = period === 'window' ? 'five_hour' : 'seven_day';
  const span = SPANS[unit];
  const claude = entries.map(e => ({ ...e, account: e.account ?? legacy, ms: Date.parse(e.at), weight: weigh(e.tokens, e.model) }))
    .filter(e => (e.tool ?? 'claude') === 'claude' && e.account && Number.isFinite(e.ms) && e.ms <= at && e.weight > 0);
  const ids = [...new Set([...accounts, ...Object.keys(samples), ...claude.map(e => e.account)])];
  const round = n => Math.round(n * 10) / 10;
  return {
    period, unit, at: new Date(at).toISOString(),
    accounts: ids.map(id => {
      const list = (samples[id]?.[unit] ?? []).map(s => ({ ...s, end: Date.parse(s.resets) })).filter(s => Number.isFinite(s.end) && Number.isFinite(s.used));
      const current = list.find(s => s.end - span <= at && at < s.end);
      // the period's bounds on this account, and its reading when the period is one of its windows
      let start, end, reading = null;
      if (period === 'window' || period === 'week') {
        [start, end, reading] = current ? [current.end - span, at, current] : [at - span, at, null];
      } else if (period === 'lastweek') {
        const close = current ? current.end - span : at - span;
        reading = list.find(s => Math.abs(s.end - close) < HOUR) ?? null;
        [start, end] = [(reading?.end ?? close) - span, reading?.end ?? close];
      } else if (period === '7d') [start, end] = [at - 7 * DAY, at];
      else if (period === 'month') [start, end] = [new Date(new Date(at).getFullYear(), new Date(at).getMonth(), 1).getTime(), at];
      else [start, end] = [customFrom, Math.min(customTo, at)];
      const mine = claude.filter(e => e.account === id);
      // each call's points: its share of the reading of the window it falls in
      const points = new Map();
      for (const s of list) {
        const inside = mine.filter(e => e.ms > s.end - span && e.ms <= s.end);
        const whole = inside.reduce((sum, e) => sum + e.weight, 0);
        for (const e of inside) points.set(e, (s.used * 100 * e.weight) / whole);
      }
      const { step, list: times } = buckets(start, end, period);
      const rows = new Map();
      let weighted = 0;
      let unmeasured = 0;
      for (const e of mine.filter(x => x.ms >= start && x.ms < end)) {
        weighted += e.weight;
        if (!points.has(e)) {
          unmeasured += e.weight;
          continue;
        }
        const key = e.project ?? (e.purpose === 'manager' ? MANAGER : OTHER);
        const r = rows.get(key) ?? rows.set(key, { key, points: 0, parts: { crew: 0, live: 0, manager: 0, other: 0 }, series: times.map(() => 0) }).get(key);
        const p = points.get(e);
        r.points += p;
        r.parts[PART[e.purpose] ?? 'other'] += p;
        let i = times.length - 1;
        while (i > 0 && times[i] > e.ms) i--;
        r.series[i] += p;
      }
      const sum = [...rows.values()].reduce((n, r) => n + r.points, 0);
      const used = reading ? reading.used * 100 : sum;
      return {
        id, from: new Date(start).toISOString(), to: new Date(end).toISOString(),
        used: round(used), left: reading ? round(Math.max(0, 100 - used)) : null, unattributed: round(Math.max(0, used - sum)), measured: !!reading || list.some(s => s.end > start && s.end - span < end),
        unmeasured: weighted ? round((unmeasured / weighted) * 100) : 0, step, buckets: times.map(ms => new Date(ms).toISOString()),
        rows: [...rows.values()].map(r => ({
          key: r.key, points: round(r.points),
          parts: Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, round(v)])), series: r.series.map(round),
        })).sort((a, b) => b.points - a.points),
      };
    }),
  };
}

/**
 * The manager's answers in a period, by what woke it (the owner, an agent, Chiefmate's news): how many, the mean weighted
 * tokens and context of one, and their share of the total.
 */
export function managerAnswers(entries, total = entries.reduce((sum, e) => sum + weigh(e.tokens, e.model), 0)) {
  const by = new Map();
  for (const e of entries.filter(x => x.purpose === 'manager')) {
    const key = e.trigger ?? 'unknown';
    const r = by.get(key) ?? by.set(key, { trigger: key, calls: 0, weighted: 0, context: 0 }).get(key);
    r.calls++;
    r.weighted += weigh(e.tokens, e.model);
    r.context += num(e.context?.used);
  }
  return [...by.values()].map(r => ({
    trigger: r.trigger, calls: r.calls, meanWeighted: Math.round(r.weighted / r.calls), meanContext: Math.round(r.context / r.calls),
    share: total ? Math.round((r.weighted / total) * 1000) / 10 : 0,
  })).sort((a, b) => b.share - a.share);
}

const short = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const TRIGGERS = { owner: "the owner's messages", agent: "an agent's message", news: "Chiefmate's news only", renewal: 'the renewal of its conversation', resume: 'an answer cut off, going on', other: 'other', unknown: 'not recorded' };

/** consumption()'s result as text, for the command line. names: { account id: its name }. */
export function consumptionTable(result, names = {}) {
  const lines = [`Consumption by ${result.by}${result.purposes ? ` (only ${result.purposes.join(', ')})` : ''}, last ${result.days} day(s): ${result.total.calls} call(s), ${short(result.total.tokens)} tokens, ${short(result.total.weighted)} weighted (shares of the weighted tokens; plan points are each account's window readings shared out by weighted tokens, estimates).`];
  if (!result.rows.length) lines.push('  Nothing recorded in this period.');
  const width = Math.max(8, ...result.rows.map(r => r.key.length));
  for (const r of result.rows) {
    const points = Object.entries(r.points).map(([a, p]) => `${names[a] ?? a}: 5 h ${p.five_hour} pts, week ${p.seven_day} pts`).join('; ');
    const extra = [r.cacheRead == null ? '' : `${r.cacheRead}% of the context read from the cache`, r.context ? `mean context ${short(r.context)}` : '', r.compactions ? `${r.compactions} compaction(s)${r.manual ? ` (${r.manual} at the agent's closing point)` : ''}` : '', r.subagents ? `${r.subagents} subagent(s)` : '', r.resumed ? `${r.resumed} resumed` : ''].filter(Boolean).join(', ');
    lines.push(`  ${r.key.padEnd(width)} ${`${r.share}%`.padStart(6)}  ${r.calls} call(s), ${short(r.weighted)} weighted${extra ? `; ${extra}` : ''}${points ? ` | ${points}` : ''}`);
  }
  if (result.answers.length) {
    lines.push('', "The manager's answers, by what woke it:");
    for (const a of result.answers) lines.push(`  ${TRIGGERS[a.trigger] ?? a.trigger}: ${a.calls} call(s), ${a.share}% of the total, ${short(a.meanWeighted)} weighted and ${short(a.meanContext)} of context each`);
  }
  return lines.join('\n');
}

/**
 * A step's consumption in one line, for its report (node src/cli.mjs report): its tokens (input, output, read from and
 * written to the cache), the context at its end, its compactions and subagents, and how many times it went on after a
 * stop (each call after the first: a pause, a limit, the owner's message). null: nothing recorded.
 */
export function stepUsageLine(step) {
  const k = step?.tokens;
  if (!sumTokens(k)) return null;
  const c = step.context;
  const calls = Array.isArray(step.costActivity) ? step.costActivity.length : 0;
  const read = num(k.input) + num(k.cacheRead) + num(k.cacheWrite);
  return [
    `Tokens: input ${short(num(k.input))}, output ${short(num(k.output))}, cache read ${short(num(k.cacheRead))}, cache written ${short(num(k.cacheWrite))} (${read ? Math.round((num(k.cacheRead) / read) * 100) : 0}% of the context read from the cache), ${short(weigh(k, step.model))} weighted`,
    c?.used ? `context at the end ${short(c.used)}${c.window ? ` of ${short(c.window)} (${Math.round((c.used / c.window) * 100)}%)` : ''}` : '',
    `${num(c?.compactions)} compaction(s)${num(c?.manual) ? ` (${num(c.manual)} at the agent's closing point)` : ''}`,
    `${num(step.subagents)} subagent(s)`,
    // a fix or a review round that went on in the session of an earlier step of the run (src/runs.mjs, warmFrom)
    step.resumed?.step ? `continued the session of step ${step.resumed.step}` : '',
    calls > 1 ? `went on ${calls - 1} time(s) after a stop` : step.resumed ? '' : 'not resumed',
  ].filter(Boolean).join('; ');
}

const PROJECT_KEY = 'project:';

/**
 * The ceilings in usage_budget, apart: { areas: { <area>: n }, projects: { <project id>: n } }. A key "project:<id>" is a
 * project's, any other an area's; a value that is not a number above 0 is no ceiling.
 */
export function budgetCeilings(budget = {}) {
  const out = { areas: {}, projects: {} };
  for (const [key, cap] of Object.entries(budget && typeof budget === 'object' ? budget : {})) {
    const ceiling = Number(cap);
    if (!Number.isFinite(ceiling) || ceiling <= 0) continue;
    if (key.startsWith(PROJECT_KEY)) {
      if (key.length > PROJECT_KEY.length) out.projects[key.slice(PROJECT_KEY.length)] = ceiling;
    } else out.areas[key] = ceiling;
  }
  return out;
}

/**
 * What is over its ceiling (usage_budget in the settings: { <area>: <% of an account's plan week>, "project:<id>": ... }).
 * result is consumption() by area (the areas' ceilings) or by project (the projects'): each one over has the account, the
 * points it took of that account's week in the period and its ceiling, as { area } or { project }. No ceiling, no alert.
 */
export function overBudget(result, budget = {}) {
  const field = result.by === 'area' ? 'area' : result.by === 'project' ? 'project' : null;
  if (!field) return [];
  return Object.entries(budgetCeilings(budget)[`${field}s`]).flatMap(([name, ceiling]) => {
    const r = result.rows.find(x => x.key === name);
    if (!r) return [];
    return Object.entries(r.points).filter(([, p]) => p.seven_day > ceiling).map(([account, p]) => ({ [field]: name, account, points: p.seven_day, ceiling }));
  });
}

/** The manager's line: the 3 largest by purpose, area and project over 7 days, and the areas and projects over their ceiling. */
export function consumptionLine({ entries, samples = {}, budget = {}, at = Date.now() }) {
  const top = by => consumption({ by, days: 7, at, entries, samples }).rows.slice(0, 3).map(r => `${r.key} ${r.share}%`).join(', ');
  const areas = consumption({ by: 'area', days: 7, at, entries, samples });
  if (!areas.total.calls) return 'Consumption, last 7 days: nothing recorded yet.';
  const projects = consumption({ by: 'project', days: 7, at, entries, samples });
  const over = [...overBudget(areas, budget), ...overBudget(projects, budget)]
    .map(o => `${o.area ? `area ${o.area}` : `project ${o.project}`} took ${o.points} points of account ${o.account}'s plan week, over its ceiling of ${o.ceiling} (usage_budget)`);
  return `Consumption, last 7 days (share of the weighted tokens; node src/cli.mjs costs --by purpose|area|project|agent): by purpose ${top('purpose')}; by area ${top('area')}; by project ${top('project')}.${over.length ? ` ALERT: ${over.join('; ')}.` : ''}`;
}
