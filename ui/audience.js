// The Audience section (GET /api/audience, src/audience.mjs): the visits to the projects' sites, read by Chiefmate every
// few hours. "#audience" shows the project with the most visits, "#audience/<id>" one project. At the top, the projects
// compared over the last 7 days (each row picks its project); then the project's state (when it was read, a failed read
// with its reason), its numbers at a glance (today, 7 and 14 days with the trend, the newsletter), the daily visits and,
// folded, the detail: sections, entry pages, exits, sources, countries and the newsletter by source. A project's At a
// glance shows a card of it (card()). ui/app.js passes what it needs (Audience's ui); the rules are pure functions,
// tested in scripts/unit.mjs. Every value of the answer is escaped; links are http(s) only.

import { niceTicks } from './charts.js';
import { audienceLine } from './folds.js';

/** The list read again after this long while it is on screen (the server reads each site every few hours). */
const FRESH_MS = 120_000;
/** "Refresh now" waits this long for the server, which gives a site 15 seconds to answer. */
const REFRESH_MS = 25_000;
const RANGE_KEY = 'chiefmate.audience.range';
const DAY = 86_400_000;
/** Above this many days the history is drawn as a line, not as columns. */
const LINE_FROM = 92;
/** The folded parts of a project's detail, in order. */
export const AUDIENCE_PARTS = ['sections', 'entries', 'exits', 'sources', 'countries', 'newsletter'];

// ---------- Addresses and links ----------

/** The section's address: { project } ("#audience", "#audience/<id>"), or null for another one. */
export function audienceAddress(hash) {
  const m = /^#audience(?:\/([^?#/]*))?\/?$/.exec(hash ?? '');
  if (!m) return null;
  let project = null;
  try {
    project = m[1] ? decodeURIComponent(m[1]) : null;
  } catch {
    project = null;
  }
  return { project };
}

/** The address of a project's audience ("#audience" without one). */
export const audienceHash = id => (id ? `#audience/${encodeURIComponent(id)}` : '#audience');

/** An http(s) address, or null. */
export function webLink(href, base) {
  try {
    const url = base ? new URL(href, base) : new URL(href);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

/** A page of the site: its address on the site ("site" plus the page's path), or null. */
export function pageLink(site, path) {
  const root = webLink(site);
  if (!root || typeof path !== 'string' || !path.startsWith('/')) return null;
  const base = new URL(root);
  // the site's own path is where its pages start ("https://example.com/shop" + "/guides" is ".../shop/guides")
  const prefix = base.pathname.replace(/\/+$/, '');
  return webLink(`${base.origin}${prefix}${path}`);
}

/**
 * The project's site in Google Search Console. A site at the root of its address opens its Domain property
 * ("sc-domain:<host>", without "www."), Google's recommended kind: one property for http, https, www and every
 * subdomain. A site under a path opens its URL-prefix property ("https://host/path/"), the only kind that covers part of
 * a host. null for what Search Console cannot hold (not http(s), an IP address, a name without a dot).
 */
export function searchConsoleUrl(site) {
  const href = webLink(site);
  if (!href) return null;
  const url = new URL(href);
  const host = url.hostname;
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[')) return null;
  const path = url.pathname.replace(/\/+$/, '');
  const resource = path ? `${url.origin}${path}/` : `sc-domain:${host.replace(/^www\./, '')}`;
  return `https://search.google.com/search-console?resource_id=${encodeURIComponent(resource)}`;
}

// ---------- Numbers and words ----------

const dayMs = d => Date.parse(`${d}T00:00:00Z`);
const dayKey = ms => new Date(ms).toISOString().slice(0, 10);
export const addDays = (d, n) => dayKey(dayMs(d) + n * DAY);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date (2026-12-06) in the site's time zone, or in this computer's when the zone is missing or unknown. */
export function dateIn(timeZone, now = new Date()) {
  const parts = zone => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).map(x => [x.type, x.value]));
  let p;
  try { p = parts(timeZone || undefined); } catch { p = parts(undefined); }
  return `${p.year}-${p.month}-${p.day}`;
}

const number = (n, locale) => (n == null || !Number.isFinite(n) ? '—' : new Intl.NumberFormat(locale).format(n));
/** A count's values for a text: {n} written in the language's way (1.234), {count} picking the word. */
const counted = (n, locale) => ({ n: number(n ?? 0, locale), count: n ?? 0 });
const percent = (f, locale, sign = false) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0, ...(sign ? { signDisplay: 'exceptZero' } : {}) }).format(f);
/** A part of a whole: never 0% for a few visits nor 100% for nearly all (<1%, >99%). */
export const share = (f, locale) => (f > 0 && f < 0.005 ? `<${percent(0.01, locale)}` : f < 1 && f >= 0.995 ? `>${percent(0.99, locale)}` : percent(f, locale));
const dayText = (d, locale, options = { day: '2-digit', month: '2-digit' }) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
const longDay = (d, locale) => dayText(d, locale, { weekday: 'short', day: 'numeric', month: 'short' });

/** A country's name in the app's language, from its code ("BR"); anything else as it came. */
export function countryName(code, locale) {
  if (!/^[A-Z]{2}$/.test(code ?? '')) return String(code ?? '');
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * A trend in words, never in color alone: { dir: up | down | flat | none, arrow, text }. trend: { change (a fraction),
 * direction } of src/audience.mjs (flat within 5%; change null when the 7 days before had none).
 */
export function trendWords(trend, { t, locale }) {
  const dir = trend?.direction ?? null;
  const change = trend?.change ?? null;
  if (!dir) return { dir: 'none', arrow: '', text: t('No comparison yet') };
  if (change == null) return dir === 'up' ? { dir: 'up', arrow: '↑', text: t('Up from none') } : { dir: 'flat', arrow: '→', text: t('Steady') };
  if (dir === 'up') return { dir, arrow: '↑', text: t('Up {pct}', { pct: percent(Math.abs(change), locale) }) };
  if (dir === 'down') return { dir, arrow: '↓', text: t('Down {pct}', { pct: percent(Math.abs(change), locale) }) };
  return { dir: 'flat', arrow: '→', text: t('Steady ({pct})', { pct: percent(change, locale, true) }) };
}

/** The same in a table's narrow cell: the arrow and the signed change ("↑ +12%"), the words in its tooltip. */
export function trendShort(trend, { t, locale }) {
  const w = trendWords(trend, { t, locale });
  const change = trend?.change ?? null;
  return { ...w, short: change != null ? percent(change, locale, true) : w.dir === 'up' ? t('new') : '—' };
}

const trendHtml = (trend, ui, short = false) => {
  if (short) {
    const w = trendShort(trend, ui);
    return `<span class="aud-trend" data-dir="${w.dir}" title="${ui.esc(w.text)}">${w.arrow ? `<span class="aud-arrow" aria-hidden="true">${w.arrow}</span> ` : ''}${ui.esc(w.short)}<span class="visually-hidden"> (${ui.esc(w.text)})</span></span>`;
  }
  const w = trendWords(trend, ui);
  return `<span class="aud-trend" data-dir="${w.dir}">${w.arrow ? `<span class="aud-arrow" aria-hidden="true">${w.arrow}</span> ` : ''}${ui.esc(w.text)}</span>`;
};

/** The change between two numbers as a trend (the server's rule: flat within 5%). */
export function trendBetween(now, before) {
  if (now == null || before == null) return null;
  if (!before) return { change: null, direction: now > 0 ? 'up' : 'flat' };
  const change = (now - before) / before;
  return { change, direction: Math.abs(change) < 0.05 ? 'flat' : change > 0 ? 'up' : 'down' };
}

/** The project shown: the one asked for, or the one with the most visits in 7 days, or the first with the setting. */
export function shownProject(view, asked = null) {
  const projects = view?.projects ?? [];
  if (asked) return projects.find(p => p.id === asked) ?? null;
  const top = view?.comparison?.projects?.[0]?.id;
  return projects.find(p => p.id === top) ?? projects.find(p => p.configured) ?? null;
}

/** The day the project's numbers end on: its "today", or its history's last day. */
const lastDay = p => (DATE.test(p?.today ?? '') ? p.today : p?.series?.at(-1)?.date ?? null);

/**
 * The project's last day as the chart and the tiles mark it: `today` when it is still today on the site's clock (so
 * still counting), else the last day read (a failed read since, or the site stopped answering): counted only up to
 * the last good read. Null when there is no number for it.
 */
export function openDay(p, now = new Date()) {
  const day = p?.summary?.today ? lastDay(p) : null;
  if (!day) return null;
  return { date: day, current: day === dateIn(p.breakdowns?.timeZone, now) };
}

/** How many days the history spans, up to the project's last day. */
export function historyDays(p) {
  const end = lastDay(p);
  const first = p?.series?.find(d => DATE.test(d.date))?.date;
  return end && first ? Math.round((dayMs(end) - dayMs(first)) / DAY) + 1 : 0;
}

/** The chart's ranges, in days: 28 always; 90 and all of it when the history is longer ("all" is its length). */
export function rangeChoices(p) {
  const span = historyDays(p);
  const choices = [{ days: 28, all: false }];
  if (span > 28 && span <= 90) choices.push({ days: span, all: true });
  if (span > 90) choices.push({ days: 90, all: false }, { days: span, all: true });
  return choices;
}

/** The days of a range ending on the project's last day, oldest first; a day the history lacks is { date, missing }. */
export function rangeDays(p, days) {
  const end = lastDay(p);
  if (!end) return [];
  const have = new Map((p.series ?? []).map(d => [d.date, d]));
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(end, i - days + 1);
    const d = have.get(date);
    return d && d.visits != null ? { date, visits: d.visits, pages: d.pages ?? null } : { date, missing: true };
  });
}

/**
 * The project's 7-day windows: { last7: { from, to, visits }, previous7: { … } }. The totals are the summary's (the same
 * as its numbers above the chart), or the history's sum when the summary lacks one.
 */
export function weekWindows(p) {
  const end = lastDay(p);
  if (!end) return null;
  const sum = (from, to) => (p.series ?? []).filter(d => d.date >= from && d.date <= to && d.visits != null).reduce((s, d) => s + d.visits, 0);
  const last = { from: addDays(end, -6), to: end };
  const before = { from: addDays(end, -13), to: addDays(end, -7) };
  return {
    last7: { ...last, visits: p.summary?.last7?.visits ?? sum(last.from, last.to) },
    previous7: { ...before, visits: p.summary?.previous7?.visits ?? sum(before.from, before.to) },
  };
}

/** Whether a day is missing inside the history (not before its first day). */
export const hasGap = days => days.some((d, i) => d.missing && days.slice(0, i).some(x => !x.missing));

/** Where the visits end: the pages with exits (pages and entry pages together, once each), the most first. */
export function exitPages(b, n = 10) {
  const byPath = new Map();
  for (const row of [...(b?.pages ?? []), ...(b?.entries ?? [])]) if (row.exits != null && !byPath.has(row.path)) byPath.set(row.path, row);
  return [...byPath.values()].sort((a, b2) => b2.exits - a.exits || a.path.localeCompare(b2.path)).slice(0, n);
}

// ---------- The daily chart ----------

/**
 * The daily visits of a range as inline SVG, at its real width (so its text never shrinks on a phone): the last 7 days
 * in white, the days before in gray, today (still counting) outlined; above, a bracket over each 7-day window with its
 * total; one axis, a hairline grid, a tooltip on every day. Above LINE_FROM days, a line instead of columns.
 */
export function dayChartSvg(days, { width = 640, today = null, todayNote = null, weeks = null, t, esc, locale }) {
  const W = Math.max(240, Math.round(width));
  const H = 176;
  const TOP = 30;
  const BOTTOM = 22;
  const values = days.filter(d => !d.missing).map(d => d.visits);
  const ticks = niceTicks(0, Math.max(3, ...values), 3); // whole visits: never a 0.5 on the axis
  const top = ticks.at(-1) || 1;
  const LEFT = Math.max(...ticks.map(v => number(v, locale).length)) * 7 + 10;
  const RIGHT = 4;
  const plotW = W - LEFT - RIGHT;
  const plotH = H - TOP - BOTTOM;
  const y = v => TOP + plotH - (v / top) * plotH;
  const step = plotW / Math.max(1, days.length);
  const line = days.length > LINE_FROM;
  const gap = step >= 7 ? 2 : step >= 3 ? 1 : 0;
  const x = i => LEFT + i * step;
  const inLast = d => weeks && d.date >= weeks.last7.from && d.date <= weeks.last7.to;
  const out = [];
  out.push(`<svg class="chart aud-chart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(t('Visits by day, {from} to {to}', { from: dayText(days[0].date, locale), to: dayText(days.at(-1).date, locale) }))}">`);
  for (const v of ticks) {
    out.push(`<line class="${v === 0 ? 'chart-zero' : 'chart-grid'}" x1="${LEFT}" x2="${W - RIGHT}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`);
    out.push(`<text class="chart-axis" x="${LEFT - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${esc(number(v, locale))}</text>`);
  }
  // the dates: a week apart on a short range (on the windows' first days), a month apart on a long one
  const ticksX = [];
  if (days.length <= 31) {
    for (let back = 6; back < days.length; back += 7) ticksX.push(days.length - 1 - back);
    if (!ticksX.length) ticksX.push(0);
  } else {
    const every = Math.max(1, Math.ceil(56 / (step * 30.4)));
    let months = 0;
    days.forEach((d, i) => {
      if (d.date.endsWith('-01') && i > 0) {
        if (months % every === 0) ticksX.push(i);
        months++;
      }
    });
  }
  for (const i of ticksX) {
    const d = days[i].date;
    const label = days.length <= 31 ? dayText(d, locale) : dayText(d, locale, { month: 'short', ...(d.slice(5, 7) === '01' ? { year: '2-digit' } : {}) });
    out.push(`<line class="chart-grid aud-tick" x1="${(x(i) + step / 2).toFixed(1)}" x2="${(x(i) + step / 2).toFixed(1)}" y1="${TOP + plotH}" y2="${TOP + plotH + 4}"/>`);
    out.push(`<text class="chart-axis" x="${(x(i) + step / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(label)}</text>`);
  }
  if (line) {
    // a gray line for the whole range, broken where a day is missing, and the last 7 days over it in white
    const path = keep => {
      let d = '';
      let pen = false;
      days.forEach((day, i) => {
        if (day.missing || !keep(day)) return void (pen = false);
        d += `${pen ? 'L' : 'M'}${(x(i) + step / 2).toFixed(1)} ${y(day.visits).toFixed(1)}`;
        pen = true;
      });
      return d;
    };
    out.push(`<path class="aud-line" d="${path(() => true)}"/>`);
    if (weeks) out.push(`<path class="aud-line last" d="${path(inLast)}"/>`);
  } else {
    days.forEach((d, i) => {
      if (d.missing) return;
      const h = Math.max(d.visits > 0 ? 1 : 0, (d.visits / top) * plotH);
      const kind = d.date === today ? 'aud-bar today' : inLast(d) ? 'aud-bar last' : 'aud-bar';
      out.push(`<rect class="${kind}" x="${(x(i) + gap / 2).toFixed(1)}" y="${(TOP + plotH - h).toFixed(1)}" width="${Math.max(0.6, step - gap).toFixed(1)}" height="${h.toFixed(1)}"/>`);
    });
  }
  // the 7-day windows' brackets, with their totals, where a window is wide enough to carry its number
  if (weeks && step * 7 >= 26) {
    for (const [key, cls] of [['previous7', 'aud-bracket'], ['last7', 'aud-bracket last']]) {
      const w = weeks[key];
      const from = days.findIndex(d => d.date === w.from);
      const to = days.findIndex(d => d.date === w.to);
      if (from < 0 || to < 0) continue;
      const x1 = x(from) + 1;
      const x2 = x(to) + step - 1;
      const by = TOP - 8;
      out.push(`<path class="${cls}" d="M${x1.toFixed(1)} ${by + 4}V${by}H${x2.toFixed(1)}V${by + 4}"/>`);
      out.push(`<text class="chart-value aud-bracket-total" x="${((x1 + x2) / 2).toFixed(1)}" y="${by - 5}" text-anchor="middle">${esc(number(w.visits, locale))}</text>`);
    }
  }
  // a tooltip on every day, over its whole height
  days.forEach((d, i) => {
    const said = d.missing
      ? t('{day}: no number', { day: longDay(d.date, locale) })
      : `${longDay(d.date, locale)}: ${t('{n} {count:visit|visits}', counted(d.visits, locale))}${d.pages != null ? ` · ${t('{n} {count:page|pages}', counted(d.pages, locale))}` : ''}${d.date === today ? ` (${todayNote ?? t('still counting')})` : ''}`;
    out.push(`<rect class="chart-hit aud-hit" x="${x(i).toFixed(1)}" y="${TOP}" width="${step.toFixed(2)}" height="${plotH}"><title>${esc(said)}</title></rect>`);
  });
  out.push('</svg>');
  return out.join('');
}

// ---------- The section ----------

export class Audience {
  constructor(ui) {
    this.ui = ui;
    this.data = null; // the last GET /api/audience
    this.error = null;
    this.loading = false;
    this.readAt = 0;
    this.busy = null; // the project being read now ("Refresh now")
    this.note = null; // { id, text }: why "Refresh now" did not read
    this.mode = 'chart';
    try {
      this.range = localStorage.getItem(RANGE_KEY) ?? '28';
    } catch {
      this.range = '28';
    }
  }

  /** What the texts need: t, esc and the language's locale ("pt-BR"; ui.locale is the app's function). */
  get fmt() {
    return { t: this.ui.t, esc: this.ui.esc, locale: this.ui.locale() };
  }

  /** Reads the list when the section or a project's card is on screen and it is missing or older than two minutes. */
  ensure() {
    if (this.loading || !(this.ui.shown() || this.ui.cardProject())) return;
    if (!this.data || Date.now() - this.readAt > FRESH_MS) this.load();
  }

  async load() {
    this.loading = true;
    try {
      this.data = await this.ui.api('/api/audience');
      this.error = null;
    } catch (error) {
      this.error = error.message;
    }
    this.readAt = Date.now();
    this.loading = false;
    this.drawView();
    this.ui.cardChanged();
  }

  /** From the app's refresh and on a change of page. */
  draw() {
    this.ensure();
    this.drawView();
  }

  /** A project's card on its At a glance (a link to its audience), or '' without the setting or before the list is read. */
  card(id) {
    const { t, esc, locale } = this.fmt;
    const { relative } = this.ui;
    const p = this.data?.projects?.find(x => x.id === id);
    if (!p?.configured) return '';
    const failed = p.status && !p.status.ok && (p.status.error || p.status.at);
    const visits = p.summary?.last7?.visits;
    const primary = visits != null ? t('{n} {count:visit|visits} in 7 days', counted(visits, locale)) : t('Waiting for the first read');
    const hint = failed
      ? `<span class="aud-failed"><span aria-hidden="true">⚠</span> ${esc(t('The last read failed'))}</span>`
      : `${visits != null ? `${trendHtml(p.summary?.trend, this.fmt)} · ` : ''}${esc(p.status?.at ? t('Read {time}', { time: relative(p.status.at) }) : t('No read yet'))}`;
    return `<a class="summary-card aud-card" href="${audienceHash(id)}"><span class="label">${esc(t('Site audience'))}</span><span class="primary">${esc(primary)}</span><span class="hint">${hint}</span></a>`;
  }

  /** The section, when it is on screen. */
  drawView() {
    if (!this.ui.shown()) return;
    const box = document.querySelector(this.ui.box);
    if (!box) return;
    const html = this.html(box);
    if (this.ui.draw(this.ui.box, html, html)) {
      this.ui.applyFolds();
      // the chart is drawn at its box's real width: once the box is on screen, drawn again if the guess was off
      const chart = box.querySelector('.aud-chart-box');
      if (chart && Math.abs(chart.clientWidth - this.width) > 2) this.drawView();
    }
  }

  html(box) {
    const { t, esc } = this.ui;
    if (!this.data) return `<div class="empty">${esc(this.error ? t('Could not read the audience: {error}', { error: this.error }) : t('Loading…'))}</div>`;
    const asked = audienceAddress(location.hash)?.project ?? null;
    const configured = this.data.projects.filter(p => p.configured);
    const without = this.data.projects.filter(p => !p.configured);
    const failedRead = this.error ? `<p class="aud-stale" role="status">${esc(t('Could not read the audience again: {error}', { error: this.error }))}</p>` : '';
    if (!configured.length && !asked) return failedRead + this.noneHtml();
    const p = shownProject(this.data, asked);
    const chart = box.querySelector('.aud-chart-box');
    this.width = chart?.clientWidth || Math.max(240, box.clientWidth - 40);
    const body = !p ? `<div class="panel aud-empty"><p>${esc(t('No project with this id: pick one in the list.'))}</p></div>`
      : !p.configured ? this.unsetHtml(p) : this.projectHtml(p);
    return `${failedRead}${this.compareHtml(p?.id ?? null, configured, without)}${body}`;
  }

  /** No project has the setting yet: what it is and who fills it in. */
  noneHtml() {
    const { t, esc } = this.ui;
    return `<div class="panel aud-empty">
      <h2>${esc(t('No project has the audience yet'))}</h2>
      <p>${esc(t("When a project has a site, the manager fills in its local settings: the address of the site's visits summary, its key and the site's address. The numbers then show here on their own."))}</p>
    </div>`;
  }

  /** A project without the setting, asked for by its address: calm, never a broken box. */
  unsetHtml(p) {
    const { t, esc } = this.ui;
    return `<div class="panel aud-empty">
      <h2>${esc(p.name)}</h2>
      <p>${esc(t('This project has no audience setting.'))} ${esc(t("When it has a site, the manager fills in its local settings: the address of the site's visits summary, its key and the site's address."))}</p>
      <p class="hint"><a href="#project/${esc(encodeURIComponent(p.id))}">${esc(t("Open the project's page"))}</a></p>
    </div>`;
  }

  /** The projects compared over the last 7 days, the most visits first; each row opens its project. */
  compareHtml(current, configured, without) {
    const { t, esc, locale } = this.fmt;
    const cmp = this.data.comparison ?? { total: null, projects: [] };
    const ranked = new Map(cmp.projects.map(c => [c.id, c]));
    const order = [...cmp.projects.map(c => configured.find(p => p.id === c.id)).filter(Boolean), ...configured.filter(p => !ranked.has(p.id))];
    const unset = without.length
      ? `<details class="aud-unset hint" data-keep-open="aud-unset"><summary>${esc(t('Sites without data settings ({count})', { count: without.length }))}</summary>${esc(t('Without the setting: {names}.', { names: without.map(p => p.name).join(', ') }))} ${esc(t('The manager fills it in the local settings.'))}</details>`
      : '';
    if (order.length < 2) return unset;
    const max = Math.max(...cmp.projects.map(c => c.share ?? 0), 0);
    const rows = order.map(p => {
      const c = ranked.get(p.id);
      const failed = p.status && !p.status.ok && (p.status.error || p.status.at);
      const flag = failed ? `<span class="aud-failed"><span aria-hidden="true">⚠</span> ${esc(t('Read failed'))}</span>` : !p.status?.at ? `<span class="hint">${esc(t('No read yet'))}</span>` : '';
      const bar = c ? `<span class="aud-meter-track" aria-hidden="true"><span style="width:${max ? ((c.share / max) * 100).toFixed(1) : 0}%"></span></span>` : '<span class="aud-meter-track" aria-hidden="true"></span>';
      return `<a class="aud-row" href="${audienceHash(p.id)}"${p.id === current ? ' aria-current="page"' : ''}>
        <span class="aud-row-name">${esc(p.name)}</span>
        ${bar}
        <span class="aud-row-visits num">${c ? esc(number(c.visits7, locale)) : '—'}</span>
        <span class="aud-row-share num">${c?.share != null ? esc(share(c.share, locale)) : ''}</span>
        <span class="aud-row-trend">${c ? trendHtml({ change: c.change, direction: c.direction }, this.fmt) : ''}${flag ? ` ${flag}` : ''}</span>
      </a>`;
    }).join('');
    const total = cmp.total?.visits7 != null
      ? `<span class="aud-compare-total">${esc(t('Together: {n} {count:visit|visits}', counted(cmp.total.visits7, locale)))} · ${trendHtml(cmp.total, this.fmt)}</span>`
      : '';
    return `<section class="aud-compare" aria-labelledby="aud-compare-title">
      <div class="aud-compare-head"><h2 class="label" id="aud-compare-title">${esc(t('Projects, last 7 days'))}</h2>${total}</div>
      <div class="aud-compare-columns hint" aria-hidden="true"><span>${esc(t('Project'))}</span><span>${esc(t('Share of the visits'))}</span><span>${esc(t('Visits'))}</span><span></span><span>${esc(t('On the 7 days before'))}</span></div>
      <div class="aud-rows">${rows}</div>
      ${unset}
    </section>`;
  }

  /** The state of the project's reads: when, the next, and a failed read with its reason in words. */
  statusHtml(p) {
    const { t, esc, relative } = this.ui;
    const s = p.status ?? {};
    const next = s.next ? esc(t('Next read: {time}', { time: relative(s.next) })) : '';
    const setting = ['invalid_url', 'no_token', 'key_in_url', 'bad_id'].includes(s.error);
    if (s.error || (s.at && !s.ok)) {
      const when = s.at ? t('The last read failed {time}:', { time: relative(s.at) }) : t('The last read failed:');
      const reason = s.message || t('The fetch failed.');
      const good = s.okAt ? t('The numbers below are from the last good read, {time}.', { time: relative(s.okAt) }) : t('No read has worked yet.');
      const fix = setting ? t('The manager fixes it in the local settings.') : '';
      return `<div class="aud-status" data-state="failed" role="status">
        <span class="aud-status-mark" aria-hidden="true">⚠</span>
        <div><strong>${esc(when)}</strong> ${esc(reason)}
        <div class="hint">${[esc(good), s.failures > 1 ? esc(t('{count} {count:failed read|failed reads} in a row', { count: s.failures })) : '', esc(fix), next].filter(Boolean).join(' · ')}</div></div>
      </div>`;
    }
    if (!s.at) return `<div class="aud-status" data-state="waiting" role="status"><span class="aud-status-mark" aria-hidden="true">○</span><div>${esc(t('Waiting for the first read'))}${next ? ` · ${next}` : ''}</div></div>`;
    return `<div class="aud-status" data-state="ok" role="status"><span class="aud-status-mark" aria-hidden="true">●</span><div>${esc(t('Read {time}', { time: relative(s.at) }))}${next ? ` · ${next}` : ''}</div></div>`;
  }

  /** The numbers at a glance: today, 7 days (with the trend), 14 days and the newsletter. */
  tilesHtml(p) {
    const { t, esc, locale } = this.fmt;
    const s = p.summary;
    if (!s) return '';
    const visits = n => esc(t('{count:visit|visits}', { count: n ?? 0 }));
    const pages = n => (n != null ? esc(t('{n} {count:page|pages}', counted(n, locale))) : '');
    const tile = (label, value, lines, cls = '') => `<div class="aud-tile${cls}"><span class="label">${esc(label)}</span><span class="aud-tile-value"><strong class="num">${value}</strong></span>${lines.filter(Boolean).map(l => `<span class="aud-tile-line">${l}</span>`).join('')}</div>`;
    const today = s.today;
    const open = openDay(p);
    const counting = !open || open.current;
    const tiles = [
      tile(counting ? t('Today') : t('Last day read'), today ? esc(number(today.visits, locale)) : '—', today ? [
        `${visits(today.visits)}${today.pages != null ? ` · ${pages(today.pages)}` : ''}`,
        counting ? esc(t('still counting')) : esc(t('{date}: partial, up to the last good read', { date: longDay(open.date, locale) })),
      ] : [esc(t('No number for today yet'))]),
      tile(t('Last 7 days'), esc(number(s.last7?.visits, locale)), [
        trendHtml(s.trend, this.fmt),
        s.previous7?.visits != null ? esc(t('{n} in the 7 days before', { n: number(s.previous7.visits, locale) })) : '',
      ], ' aud-tile-main'),
      tile(t('Last 14 days'), esc(number(s.last14?.visits ?? (s.last7?.visits != null && s.previous7?.visits != null ? s.last7.visits + s.previous7.visits : null), locale)), [
        `${visits(s.last14?.visits ?? 0)}${s.last14?.pages != null ? ` · ${pages(s.last14.pages)}` : ''}`,
        s.last7?.pagesPerVisit != null ? esc(t('{value} pages per visit in 7 days', { value: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(s.last7.pagesPerVisit) })) : '',
      ]),
    ];
    if (s.newsletter) {
      const n = s.newsletter;
      tiles.push(tile(t('Newsletter'), esc(number(n.confirmed, locale)), [
        esc(t('{count:confirmed|confirmed}', { count: n.confirmed ?? 0 })),
        [n.waiting ? esc(t('{count} waiting for confirmation', { count: n.waiting })) : '', n.new7 != null ? esc(t('+{count} in 7 days', { count: n.new7 })) : ''].filter(Boolean).join(' · '),
      ]));
    }
    return `<div class="aud-tiles">${tiles.join('')}</div>`;
  }

  /** The daily visits: its ranges, chart or table, and the legend. */
  chartHtml(p) {
    const { t, esc, locale } = this.fmt;
    if (!p.series?.length) return `<div class="aud-chart-block"><h3 class="label">${esc(t('Visits by day'))}</h3><p class="empty">${esc(t('No history yet: it grows by a day at each read.'))}</p></div>`;
    const choices = rangeChoices(p);
    const chosen = choices.find(c => (c.all ? 'all' : String(c.days)) === this.range) ?? choices[0];
    const days = rangeDays(p, chosen.days);
    const weeks = weekWindows(p);
    const open = openDay(p);
    const today = open?.date ?? null;
    const note = open && !open.current ? t('partial') : t('still counting');
    const range = choices.length > 1 ? choices.map(c => {
      const key = c.all ? 'all' : String(c.days);
      const label = c.all ? t('All ({count} days)', { count: c.days }) : t('{count} days', { count: c.days });
      return `<button type="button" class="tab${c === chosen ? ' active' : ''}" aria-pressed="${c === chosen}" data-aud-range="${key}">${esc(label)}</button>`;
    }).join('') : '';
    const mode = `<button type="button" class="tab${this.mode === 'table' ? ' active' : ''}" aria-pressed="${this.mode === 'table'}" data-aud-mode>${esc(t('Table'))}</button>`;
    const legend = `<div class="aud-legend">
      <span><i class="aud-key last" aria-hidden="true"></i>${esc(t('Last 7 days'))}</span>
      <span><i class="aud-key" aria-hidden="true"></i>${esc(t('Days before'))}</span>
      ${open ? `<span><i class="aud-key today" aria-hidden="true"></i>${esc(open.current ? t('Today, still counting') : t('Last day read, partial'))}</span>` : ''}
      ${hasGap(days) && days.length <= LINE_FROM ? `<span class="hint">${esc(t('A gap: a day with no number'))}</span>` : ''}
    </div>`;
    const table = `<div class="aud-day-table"><table class="aud-table">
      <thead><tr><th scope="col">${esc(t('Day'))}</th><th scope="col" class="num">${esc(t('Visits'))}</th><th scope="col" class="num">${esc(t('Pages'))}</th></tr></thead>
      <tbody>${[...days].reverse().map(d => `<tr><td>${esc(longDay(d.date, locale))}${d.date === today ? ` <span class="hint">(${esc(note)})</span>` : ''}</td><td class="num">${d.missing ? '—' : esc(number(d.visits, locale))}</td><td class="num">${d.missing ? '—' : esc(number(d.pages, locale))}</td></tr>`).join('')}</tbody>
    </table></div>`;
    const svg = dayChartSvg(days, { width: this.width, today, todayNote: note, weeks, t, esc, locale });
    return `<div class="aud-chart-block">
      <div class="aud-chart-head"><h3 class="label">${esc(t('Visits by day'))}</h3><div class="tabs aud-ranges" role="group" aria-label="${esc(t('Period'))}">${range}${mode}</div></div>
      ${this.mode === 'table' ? table : `<div class="aud-chart-box">${svg}</div>${legend}`}
    </div>`;
  }

  /** The detail, each part folded into one line that already says its main point. */
  detailHtml(p) {
    const { t, esc, locale } = this.fmt;
    const b = p.breakdowns;
    if (!b) return '';
    const since = d => (DATE.test(d ?? '') ? esc(t('Counted since {date}', { date: dayText(d, locale, { day: '2-digit', month: '2-digit', year: 'numeric' }) })) : '');
    const n = v => esc(number(v, locale));
    const shareOf = (v, of) => (v != null && of ? share(v / of, locale) : ''); // escaped where written
    const page = path => {
      const href = pageLink(p.site, path);
      return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" class="aud-path">${esc(path)}</a>` : `<span class="aud-path">${esc(path)}</span>`;
    };
    const fold = (part, title, under, body) => `<div class="aud-fold">${audienceLine({ part, title, under }, this.fmt)}<div class="aud-fold-body">${body}</div></div>`;
    const table = (head, rows) => `<table class="aud-table"><thead><tr>${head.map((h, i) => `<th scope="col"${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
    const meters = (rows, of) => {
      const top = Math.max(1, ...rows.map(r => r.visits ?? 0));
      return `<div class="aud-meters">${rows.map(r => `<div class="aud-meter"><span class="aud-meter-name">${r.name}</span><span class="aud-meter-track" aria-hidden="true"><span style="width:${(((r.visits ?? 0) / top) * 100).toFixed(1)}%"></span></span><span class="num">${n(r.visits)}</span><span class="num aud-meter-share">${esc(shareOf(r.visits, of))}</span></div>`).join('')}</div>`;
    };
    const parts = [];

    const sections = [...(b.sections ?? [])].sort((a, c) => (c.last7?.pages ?? -1) - (a.last7?.pages ?? -1));
    if (sections.length) {
      const top = sections[0];
      const under = `${esc(top.name)}: ${esc(t('{n} {count:page|pages}', counted(top.last7?.pages, locale)))} · ${trendHtml(trendBetween(top.last7?.pages, top.previous7?.pages), this.fmt)}`;
      const rows = sections.map(s => `<tr><td><span class="aud-cell-name">${esc(s.name)}</span><span class="hint">${[
        s.last7?.entries != null ? esc(t('{n} {count:entry|entries}', counted(s.last7.entries, locale))) : '', s.last7?.exits != null ? esc(t('{n} {count:exit|exits}', counted(s.last7.exits, locale))) : '',
        s.revision ? esc(t('revision {revision}', { revision: s.revision })) : '',
      ].filter(Boolean).join(' · ')}</span></td><td class="num">${n(s.last7?.pages)}</td><td class="num">${n(s.previous7?.pages)}</td><td class="num">${trendHtml(trendBetween(s.last7?.pages, s.previous7?.pages), this.fmt, true)}</td></tr>`);
      parts.push(fold('sections', t('Sections'), under, `<p class="hint">${esc(t('Pages seen in each section: the last 7 days against the 7 before.'))}</p>${table([t('Section'), t('7 days'), t('7 before'), t('Trend')], rows)}`));
    }

    const entries = b.entries ?? [];
    if (entries.length) {
      const top = entries[0];
      const under = `${esc(top.path)}: ${esc(t('{n} {count:entry|entries}', counted(top.entries, locale)))}`;
      const rows = entries.map(e => `<tr><td>${page(e.path)}</td><td class="num">${n(e.entries)}</td><td class="num">${n(e.pages)}</td><td class="num">${e.exitRate != null ? esc(percent(e.exitRate, locale)) : '—'}</td></tr>`);
      parts.push(fold('entries', t('Entry pages'), under, `<p class="hint">${esc(t('Where the visits start, in the last 7 days.'))}</p>${table([t('Page'), t('Entries'), t('Pages seen'), t('Exit rate')], rows)}`));
    }

    const ends = exitPages(b);
    const out = b.exits;
    if (ends.length || out) {
      const under = [
        ends.length ? esc(t('Most exits at {path}: {n}', { path: ends[0].path, n: number(ends[0].exits, locale) })) : '',
        out?.total != null ? esc(t('{n} {count:click|clicks} to other sites', counted(out.total, locale))) : '',
      ].filter(Boolean).join(' · ');
      const links = (out?.list ?? []).map(href => webLink(href)).filter(Boolean);
      const body = [
        ends.length ? `<h4 class="aud-sub">${esc(t('Where the visits end'))}</h4>${table([t('Page'), t('Exits'), t('Exit rate')], ends.map(e => `<tr><td>${page(e.path)}</td><td class="num">${n(e.exits)}</td><td class="num">${e.exitRate != null ? esc(percent(e.exitRate, locale)) : '—'}</td></tr>`))}` : '',
        out ? `<h4 class="aud-sub">${esc(t('Links to other sites'))}</h4><p class="hint">${[out.total != null ? esc(t('{n} {count:click|clicks} in the last 7 days', counted(out.total, locale))) : '', since(b.since?.exits)].filter(Boolean).join(' · ')}</p>${links.length ? `<ul class="aud-links">${links.map(href => `<li><a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(href.replace(/^https?:\/\//, ''))}</a></li>`).join('')}</ul>` : ''}` : '',
      ].join('');
      parts.push(fold('exits', t('Exits'), under, body));
    }

    const src = b.sources;
    if (src?.list?.length) {
      const of = src.withSource ?? src.list.reduce((s, r) => s + (r.visits ?? 0), 0);
      const top = src.list[0];
      const under = esc(t('{name}: {pct} of the visits with a known source', { name: top.source, pct: shareOf(top.visits, of) || '—' }));
      const body = `<p class="hint">${[esc(t('{known} of {n} {count:visit|visits} with a known source, in the last 7 days', { known: number(src.withSource, locale), ...counted(src.visits, locale) })), since(b.since?.sources)].filter(Boolean).join(' · ')}</p>${meters(src.list.map(r => ({ name: esc(r.source), visits: r.visits })), of)}`;
      parts.push(fold('sources', t('Traffic sources'), under, body));
    }

    const c = b.countries;
    if (c?.list?.length) {
      const of = c.withCountry ?? c.list.reduce((s, r) => s + (r.visits ?? 0), 0);
      const week = (c.weeks ?? []).at(-1);
      const under = [esc(`${countryName(c.list[0].country, locale)}: ${shareOf(c.list[0].visits, of) || '—'}`), week?.share != null ? esc(t('outside Brazil: {pct} this week', { pct: percent(week.share, locale) })) : ''].filter(Boolean).join(' · ');
      const weeks = (c.weeks ?? []).length ? `<h4 class="aud-sub">${esc(t('Visits from outside Brazil, by week'))}</h4>${table([t('Week'), t('Visits'), t('Share')], [...c.weeks].reverse().map(w => `<tr><td>${esc(t('{from} to {to}', { from: dayText(w.from, locale), to: dayText(w.to, locale) }))}${w.partial ? ` <span class="hint">(${esc(t('still counting'))})</span>` : ''}</td><td class="num">${n(w.abroad)}</td><td class="num">${w.share != null ? esc(percent(w.share, locale)) : '—'}</td></tr>`))}` : '';
      const body = `<p class="hint">${[esc(t('{known} of {n} {count:visit|visits} with a known country, in the last 7 days', { known: number(c.withCountry, locale), ...counted(c.visits, locale) })), since(b.since?.countries)].filter(Boolean).join(' · ')}</p>${meters(c.list.map(r => ({ name: esc(countryName(r.country, locale)), visits: r.visits })), of)}${weeks}`;
      parts.push(fold('countries', t('Countries'), under, body));
    }

    const news = b.newsletter;
    if (news?.bySource?.length) {
      const top = [...news.bySource].sort((a, d) => (d.confirmed ?? 0) - (a.confirmed ?? 0))[0];
      const under = esc(`${top.name}: ${t('{n} {count:confirmed|confirmed}', counted(top.confirmed, locale))}${top.new7 ? ` · ${t('+{count} in 7 days', { count: top.new7 })}` : ''}`);
      const rows = news.bySource.map(s => `<tr><td>${esc(s.name)}</td><td class="num">${n(s.confirmed)}</td><td class="num">${n(s.waiting)}</td><td class="num">${n(s.new7)}<span class="hint"> / ${n(s.new7Before)}</span></td></tr>`);
      parts.push(fold('newsletter', t('Newsletter by source'), under, `<p class="hint">${esc(t('Where the subscribers signed up: confirmed, waiting for confirmation, and new in the last 7 days against the 7 before.'))}</p>${table([t('Source'), t('Confirmed'), t('Waiting'), t('New: 7 days / 7 before')], rows)}`));
    }

    if (!parts.length) return '';
    return `<section class="aud-detail" aria-labelledby="aud-detail-title"><h3 class="label" id="aud-detail-title">${esc(t('Detail'))}</h3>${parts.join('')}</section>`;
  }

  // Keep the basis of each comparison explicit, including a zero baseline.
  highlightsHtml(p) {
    const { t, esc, locale } = this.fmt;
    const b = p.breakdowns;
    const activity = b?.activity;
    const rows = [];
    const entry = (title, value, note) => rows.push(`<div><span>${esc(title)}</span><strong>${esc(value)}</strong><small>${esc(note)}</small></div>`);
    const current = p.summary?.last7?.visits;
    const prior = p.summary?.previous7?.visits;
    if (current != null && prior != null) {
      const diff = current - prior;
      entry(t('Change in visits'), (diff > 0 ? '+' : '') + number(diff, locale), t('{before} previously · {now} now', { before: number(prior, locale), now: number(current, locale) }));
    }
    const top = [...(b?.sections ?? [])].filter(x => x.last7?.pages != null).sort((x, y) => y.last7.pages - x.last7.pages)[0];
    if (top?.last7.pages > 0) entry(t('Most viewed section'), top.name, t('{n} {count:page|pages}', counted(top.last7.pages, locale)));
    if (activity?.started != null || activity?.finished != null) {
      entry(t('Games started'), number(activity.started, locale), t('Finished: {n}', { n: number(activity.finished, locale) }));
    }
    if (activity?.downloads != null) entry(t('PDF downloads'), number(activity.downloads, locale),
      activity.outside == null ? t('Last 7 days') : t('{count} without a referring page on the site', { count: number(activity.outside, locale) }));
    if (!rows.length && !activity) return '';
    const fold = (key, title, data, render) => !data?.length ? '' : `<details data-keep-open="aud-${key}-${esc(p.id)}">
      <summary>${esc(title)}</summary><ul>${data.map(x => `<li>${render(x)}</li>`).join('')}</ul></details>`;
    return `<section class="aud-highlights"><h3>${esc(t('Last 7 days'))}${p.today ? ' · ' + esc(t('Through {date}', { date: dayText(p.today, locale) })) : ''}</h3>
      <div class="aud-insights">${rows.join('')}</div>
      ${fold('games', t('Games by type · 30 days'), activity?.games, x => `<span>${esc(x.name)}</span><b>${esc(t('Started: {a} · Finished: {b}', { a: number(x.started, locale), b: number(x.finished, locale) }))}</b>`)}
      ${fold('downloads', t('PDF downloads by page · 7 days'), activity?.pages, x => `<span>${esc(x.path)}</span><b>${esc(number(x.downloads, locale))}</b>`)}
    </section>`;
  }

  /** The project's panel: its name and actions, the state of its reads, its numbers, the chart and the detail. */
  projectHtml(p) {
    const { t, esc, locale } = this.fmt;
    const site = webLink(p.site ?? '');
    const console_ = searchConsoleUrl(site);
    const busy = this.busy === p.id;
    const note = this.note?.id === p.id ? `<p class="aud-note" role="status">${esc(this.note.text)}</p>` : '';
    const actions = `<div class="aud-actions">
      <button type="button" class="button small" data-aud-refresh="${esc(p.id)}"${busy ? ' disabled aria-busy="true"' : ''}>${busy ? esc(t('Reading…')) : `<span class="long">${esc(t('Refresh now'))}</span><span class="short">${esc(t('Refresh'))}</span>`}</button>
      ${site ? `<a class="button small secondary" href="${esc(site)}" target="_blank" rel="noopener noreferrer"><span class="long">${esc(t('Open the site'))}</span><span class="short">${esc(t('Site'))}</span> <span aria-hidden="true">↗</span></a>` : ''}
      ${console_ ? `<a class="button small secondary" href="${esc(console_)}" target="_blank" rel="noopener noreferrer" title="${esc(t('Google Search Console: searches, positions and clicks on Google'))}">Search Console <span aria-hidden="true">↗</span></a>` : ''}
    </div>`;
    const period = p.breakdowns?.period;
    const foot = [
      period?.visits != null && DATE.test(period.from ?? '') ? esc(t('Since {date}: {n} {count:visit|visits}', { date: dayText(period.from, locale, { day: '2-digit', month: '2-digit', year: 'numeric' }), ...counted(period.visits, locale) })) : '',
      this.data.every ? esc(t('Chiefmate reads each site every {count} {count:hour|hours}, and at "Refresh now".', { count: Math.round(this.data.every / 3_600_000) })) : '',
    ].filter(Boolean).join(' · ');
    return `<article class="panel aud-project" aria-labelledby="aud-title">
      <div class="aud-head">
        <h2 id="aud-title"><a href="#project/${esc(encodeURIComponent(p.id))}">${esc(p.name)}</a></h2>
        ${actions}
      </div>
      ${note}
      ${this.statusHtml(p)}
      ${p.summary ? this.tilesHtml(p) : ''}
      ${this.highlightsHtml(p)}
      ${p.summary || p.series?.length ? this.chartHtml(p) : ''}
      ${this.detailHtml(p)}
      ${foot ? `<p class="hint aud-foot">${foot}</p>` : ''}
    </article>`;
  }

  /** "Refresh now": the server reads the site at once (not again within a minute). */
  async refresh(id) {
    const { t, api, inTime } = this.ui;
    this.busy = id;
    this.note = null;
    this.drawView();
    try {
      const fresh = await inTime(api('/api/audience/refresh', { project: id }), REFRESH_MS, t('The read is taking long: it goes on, and this page shows it when it ends.'));
      if (this.data) this.data.projects = this.data.projects.map(x => (x.id === id ? fresh : x));
      this.readAt = 0; // the comparison too
    } catch (error) {
      const wait = error.data?.retryAfter;
      this.note = { id, text: wait ? `${error.message} ${t('Try again in {count} {count:second|seconds}.', { count: wait })}` : error.message };
    }
    this.busy = null;
    this.draw();
    this.ui.cardChanged();
  }

  /** Its buttons; true when the click was its own. */
  click(event) {
    const box = document.querySelector(this.ui.box);
    if (!box?.contains(event.target)) return false;
    const refresh = event.target.closest('[data-aud-refresh]');
    if (refresh) {
      if (!this.busy) this.refresh(refresh.dataset.audRefresh);
      return true;
    }
    const range = event.target.closest('[data-aud-range]');
    if (range) {
      this.range = range.dataset.audRange;
      this.mode = 'chart';
      try {
        localStorage.setItem(RANGE_KEY, this.range);
      } catch {
        // kept for this visit only
      }
      this.drawView();
      return true;
    }
    if (event.target.closest('[data-aud-mode]')) {
      this.mode = this.mode === 'table' ? 'chart' : 'table';
      this.drawView();
      return true;
    }
    return false;
  }
}
