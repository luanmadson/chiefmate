// A table's chart in the file viewer (a CSV, TSV or XLSX sheet from src/files.mjs): which columns can be drawn, the
// values read in Brazilian or English formats (R$ 1.234,56, -50,00, 12%, dd/mm/yyyy, yyyy-mm-dd, mm/yyyy), the points
// summed by month or by category, the totals line and the chart itself, as inline SVG drawn here: no library, nothing
// from the network. Pure functions: ui/app.js passes the table and the texts; scripts/unit.mjs tests them.

const CURRENCIES = [['R$', 'BRL'], ['US$', 'USD'], ['€', 'EUR'], ['£', 'GBP'], ['$', 'USD']];

/**
 * A cell as a number: { value, currency (an ISO code or null), percent } or null when it is not one. A lone comma is
 * the decimal mark (Brazilian first: "50,00"); "1.234" is a thousand, "12.5" a decimal; with both marks, the last one is
 * the decimal mark. A minus sign, before or after the currency, or parentheses make it negative.
 */
export function parseNumber(text) {
  let s = String(text ?? '').trim().replace(/[  ]/g, ' ');
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) [negative, s] = [true, s.slice(1, -1).trim()];
  if (/^[-−]/.test(s)) [negative, s] = [!negative, s.slice(1).trim()];
  let currency = null;
  for (const [symbol, code] of CURRENCIES) {
    if (s.toUpperCase().startsWith(symbol)) {
      [currency, s] = [code, s.slice(symbol.length).trim()];
      break;
    }
  }
  if (!currency) {
    const code = s.match(/^(BRL|USD|EUR)\s+/i) ?? s.match(/\s+(BRL|USD|EUR)$/i);
    if (code) [currency, s] = [code[1].toUpperCase(), s.replace(code[0], '').trim()];
  }
  if (/^[-−]/.test(s)) [negative, s] = [!negative, s.slice(1).trim()];
  const percent = s.endsWith('%');
  if (percent) s = s.slice(0, -1).trim();
  s = s.replace(/ (?=\d{3}\b)/g, ''); // "1 234,56"
  if (!/^\d[\d.,]*$/.test(s) || /[.,]$/.test(s)) return null;
  const comma = s.lastIndexOf(',');
  const dot = s.lastIndexOf('.');
  let plain;
  if (comma >= 0 && dot >= 0) plain = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (comma >= 0) {
    if ((s.match(/,/g) ?? []).length > 1) {
      if (!/^\d{1,3}(,\d{3})+$/.test(s)) return null;
      plain = s.replace(/,/g, '');
    } else plain = s.replace(',', '.');
  } else if (dot >= 0) plain = /^[1-9]\d{0,2}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s;
  else plain = s;
  if (!/^\d+(\.\d+)?$/.test(plain)) return null;
  const value = Number(plain) * (negative ? -1 : 1);
  return Number.isFinite(value) ? { value: Object.is(value, -0) ? 0 : value, currency, percent } : null;
}

const validDate = (y, m, d = 1) => {
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const pad = n => String(n).padStart(2, '0');

/**
 * A cell as a date: { year, month, day (null for a month alone), key ("2026-03-05" or "2026-03") } or null. Reads
 * dd/mm/yyyy (also with "-" or "."), yyyy-mm-dd (a time after it is left out), mm/yyyy and yyyy-mm.
 */
export function parseDate(text) {
  const s = String(text ?? '').trim();
  let m;
  let y, mo, d = null;
  if ((m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/))) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = s.match(/^(\d{1,2})\/(\d{4})$/))) [mo, y] = [+m[1], +m[2]];
  else if ((m = s.match(/^(\d{4})-(\d{1,2})$/))) [y, mo] = [+m[1], +m[2]];
  else return null;
  if (!validDate(y, mo, d ?? 1)) return null;
  return { year: y, month: mo, day: d, key: d ? `${y}-${pad(mo)}-${pad(d)}` : `${y}-${pad(mo)}` };
}

// Columns that number rows rather than measure something.
const COUNTER = /^(id|#|n[º°o.]?|nº|num(ero|ber)?|c[oó]d(igo)?|code|ano|year|linha|row)$|_id$/i;
const MONEY = /valor|total|saldo|pre[cç]o|custo|ganho|economia|receita|despesa|amount|price|cost|value|r\$/i;
const MAX_CATEGORIES = 40;

/**
 * What a table offers to draw: the columns with numbers ("values") and the ones to group them by ("groups": dates or
 * categories, dates first), each { index, name, type }; null when there is nothing to draw (no number, or nothing to
 * group by). rows: the table's rows, the first one its header.
 */
export function chartOffer(rows) {
  const [head = [], ...body] = rows ?? [];
  if (!body.length) return null;
  const width = Math.max(head.length, ...body.map(r => r.length));
  const values = [];
  const dates = [];
  const categories = [];
  for (let i = 0; i < width; i++) {
    const name = String(head[i] ?? '').trim() || `${i + 1}`;
    const cells = body.map(r => String(r[i] ?? '').trim()).filter(Boolean);
    if (!cells.length) continue;
    const share = f => cells.filter(f).length / cells.length;
    if (share(c => parseDate(c)) >= 0.8) dates.push({ index: i, name, type: 'date' });
    else if (share(c => parseNumber(c)) >= 0.8) {
      if (!COUNTER.test(name)) values.push({ index: i, name, type: 'number', money: MONEY.test(name) || cells.some(c => parseNumber(c)?.currency) });
    } else {
      const distinct = new Set(cells).size;
      if (distinct >= 2 && distinct <= MAX_CATEGORIES && (distinct < cells.length || cells.length <= 15)) categories.push({ index: i, name, type: 'category', distinct });
    }
  }
  // The categories that repeat the most first: a "type" column groups better than a "description" one.
  categories.sort((a, b) => a.distinct - b.distinct || a.index - b.index);
  const groups = [...dates, ...categories.map(({ distinct, ...c }) => c)];
  if (!values.length || !groups.length) return null;
  // The money column first: it is what a table of gains and costs is about.
  values.sort((a, b) => Number(b.money) - Number(a.money));
  return { values: values.map(({ money, ...v }) => v), groups };
}

/** The month a date key falls in, and the months from one to another (both included). */
const monthKey = key => key.slice(0, 7);
function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  while (y < ty || (y === ty && m <= tm)) {
    out.push(`${y}-${pad(m)}`);
    [y, m] = m === 12 ? [y + 1, 1] : [y, m + 1];
  }
  return out;
}

/**
 * The points of a chart: the value column summed by the group column (a percentage column is averaged instead).
 * Dates: by day within about a month and a half, otherwise by month (the months in between with nothing at zero), by
 * year past 60 months. Categories: the largest first, past 12 the rest summed in one "other" point.
 * Returns { kind: 'time'|'category', unit: 'day'|'month'|'year'|null, agg: 'sum'|'mean', points: [{ key, value, rows,
 * other? }], totals: { value, currency, percent, rows, skipped, from, to } }.
 */
export function chartData(rows, { value, group }) {
  const [head = [], ...body] = rows ?? [];
  const gtype = group?.type ?? 'category';
  const parsed = [];
  let skipped = 0;
  for (const r of body) {
    const n = parseNumber(r[value.index]);
    const raw = String(r[group.index] ?? '').trim();
    const g = gtype === 'date' ? parseDate(raw) : raw ? { key: raw } : null;
    if (!n || !g) {
      if (r.some(c => String(c ?? '').trim())) skipped++;
      continue;
    }
    parsed.push({ n, g });
  }
  const currencies = new Map();
  for (const { n } of parsed) if (n.currency) currencies.set(n.currency, (currencies.get(n.currency) ?? 0) + 1);
  const currency = [...currencies].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const percent = parsed.length > 0 && parsed.filter(p => p.n.percent).length > parsed.length / 2;
  const agg = percent ? 'mean' : 'sum';
  const total = parsed.reduce((s, p) => s + p.n.value, 0);
  const totals = { value: parsed.length ? (agg === 'mean' ? total / parsed.length : total) : 0, currency, percent, rows: parsed.length, skipped, from: null, to: null };
  const buckets = new Map();
  const add = (key, v) => {
    const b = buckets.get(key) ?? { key, sum: 0, rows: 0 };
    b.sum += v;
    b.rows++;
    buckets.set(key, b);
  };
  let unit = null;
  if (gtype === 'date') {
    const keys = parsed.map(p => p.g.key).sort();
    totals.from = keys[0] ?? null;
    totals.to = keys.at(-1) ?? null;
    const days = new Set(parsed.filter(p => p.g.day).map(p => p.g.key));
    const allDays = parsed.every(p => p.g.day);
    const span = parsed.length ? (Date.parse(`${totals.to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${totals.from.slice(0, 7)}-01T00:00:00Z`)) / 864e5 : 0;
    unit = allDays && days.size <= 31 && span <= 45 ? 'day' : 'month';
    if (unit === 'month' && parsed.length && monthsBetween(monthKey(totals.from), monthKey(totals.to)).length > 60) unit = 'year';
    for (const p of parsed) add(unit === 'day' ? p.g.key : unit === 'month' ? monthKey(p.g.key) : String(p.g.year), p.n.value);
    if (unit === 'month' && parsed.length) for (const k of monthsBetween(monthKey(totals.from), monthKey(totals.to))) if (!buckets.has(k)) buckets.set(k, { key: k, sum: 0, rows: 0 });
  } else for (const p of parsed) add(p.g.key, p.n.value);
  let points = [...buckets.values()].map(b => ({ key: b.key, value: agg === 'mean' ? (b.rows ? b.sum / b.rows : 0) : b.sum, rows: b.rows }));
  if (gtype === 'date') points.sort((a, b) => a.key.localeCompare(b.key));
  else {
    points.sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
    if (points.length > 12) {
      const rest = points.slice(11);
      const sum = rest.reduce((s, p) => s + p.value * (agg === 'mean' ? p.rows : 1), 0);
      const count = rest.reduce((s, p) => s + p.rows, 0);
      points = [...points.slice(0, 11), { key: null, value: agg === 'mean' ? sum / count : sum, rows: count, other: rest.length }];
    }
  }
  return { kind: gtype === 'date' ? 'time' : 'category', unit, agg, name: String(head[value.index] ?? ''), points, totals };
}

/** A number as text: with its currency, as a percentage, or plain; "compact" for an axis (1,2 mil). */
export function formatValue(v, { currency = null, percent = false, locale = 'pt-BR', compact = false } = {}) {
  const options = compact ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 };
  if (percent) return `${new Intl.NumberFormat(locale, { maximumFractionDigits: compact ? 0 : 1 }).format(v)}%`;
  if (currency) return new Intl.NumberFormat(locale, { style: 'currency', currency, ...(compact ? options : { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }).format(v);
  return new Intl.NumberFormat(locale, options).format(v);
}

/** A point's name on the chart: a day (05/03), a month (mar 2026), a year, or the category itself. */
export function pointLabel(key, unit, locale = 'pt-BR') {
  if (!unit) return key;
  if (unit === 'year') return key;
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d || 1));
  if (unit === 'day') return date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  return date.toLocaleDateString(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }).replace(/\.|\sde\s/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Round steps for an axis from lo to hi (zero always in it): about 4 lines. */
export function niceTicks(lo, hi, count = 4) {
  lo = Math.min(0, lo);
  hi = Math.max(0, hi);
  if (lo === hi) hi = 1;
  const raw = (hi - lo) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => s >= raw);
  const ticks = [];
  for (let v = Math.floor(lo / step) * step; v <= hi + step * 1e-9; v += step) ticks.push(Math.round(v / step) * step);
  if (ticks.at(-1) < hi) ticks.push(ticks.at(-1) + step);
  return ticks;
}

const escXml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fit = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * The chart as inline SVG, colored by the app's own palette through its classes (ui/style.css .chart-*). Over time:
 * columns from the zero line, one per day, month or year, only some names under them when they would touch. By
 * category: bars across, the name on the left and the value at the end. Each mark carries its value as a tooltip.
 * width: the room on screen, in pixels; label(point): the point's name ("Other" for the rest).
 */
export function chartSvg(data, { width = 640, locale = 'pt-BR', label = p => p.key, title = '' } = {}) {
  const fmt = (v, compact) => formatValue(v, { currency: data.totals.currency, percent: data.totals.percent, locale, compact });
  const pts = data.points;
  if (!pts.length) return '';
  const w = Math.max(280, Math.round(width));
  const tip = p => `<title>${escXml(`${label(p)}: ${fmt(p.value)}`)}</title>`;
  const aria = `role="img" aria-label="${escXml(title)}"`;
  if (data.kind === 'category') {
    const row = 30;
    const left = Math.min(180, Math.max(90, Math.round(w * 0.3)));
    const right = 86;
    const h = pts.length * row + 8;
    const lo = Math.min(0, ...pts.map(p => p.value));
    const hi = Math.max(0, ...pts.map(p => p.value));
    const span = hi - lo || 1;
    const x = v => left + ((v - lo) / span) * (w - left - right);
    const chars = Math.max(8, Math.floor((left - 12) / 7));
    const bars = pts.map((p, i) => {
      const y = i * row + 4;
      const [a, b] = [x(Math.min(0, p.value)), x(Math.max(0, p.value))];
      const end = p.value < 0 ? a - 6 : b + 6;
      return `<g class="chart-mark">${tip(p)}<rect class="chart-hit" x="0" y="${y}" width="${w}" height="${row}"/>
        <text class="chart-name" x="${left - 10}" y="${y + row / 2}" text-anchor="end" dominant-baseline="middle">${escXml(fit(label(p), chars))}</text>
        <rect class="chart-bar${p.value < 0 ? ' negative' : ''}" x="${a.toFixed(1)}" y="${y + 6}" width="${Math.max(1, b - a).toFixed(1)}" height="${row - 12}"/>
        <text class="chart-value" x="${end.toFixed(1)}" y="${y + row / 2}" text-anchor="${p.value < 0 ? 'end' : 'start'}" dominant-baseline="middle">${escXml(fmt(p.value, true))}</text></g>`;
    }).join('');
    const zero = lo < 0 ? `<line class="chart-zero" x1="${x(0).toFixed(1)}" x2="${x(0).toFixed(1)}" y1="0" y2="${h}"/>` : '';
    return `<svg class="chart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" ${aria}>${bars}${zero}</svg>`;
  }
  const h = 260;
  const top = 24;
  const bottom = 28;
  const ticks = niceTicks(Math.min(...pts.map(p => p.value)), Math.max(...pts.map(p => p.value)));
  const axisW = Math.min(110, 12 + Math.max(...ticks.map(v => fmt(v, true).length)) * 7);
  const left = axisW;
  const right = 8;
  const [lo, hi] = [ticks[0], ticks.at(-1)];
  const y = v => top + (1 - (v - lo) / (hi - lo)) * (h - top - bottom);
  const slot = (w - left - right) / pts.length;
  const bar = Math.min(64, Math.max(1, slot - Math.min(2 + slot * 0.25, 16))); // thin columns, however wide the screen
  // Each column's value over it, when there is room for it (no hover on a phone).
  const values = pts.length <= 24 && slot >= Math.max(...pts.map(p => fmt(p.value, true).length)) * 6.2 + 4;
  const grid = ticks.map(v => `<line class="${v === 0 ? 'chart-zero' : 'chart-grid'}" x1="${left}" x2="${w - right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>
    <text class="chart-axis" x="${left - 8}" y="${y(v).toFixed(1)}" text-anchor="end" dominant-baseline="middle">${escXml(fmt(v, true))}</text>`).join('');
  // Names under the columns: every n-th one, so that none touches the next.
  const longest = Math.max(...pts.map(p => label(p).length));
  const every = Math.max(1, Math.ceil(((longest * 6.5) + 8) / slot));
  const marks = pts.map((p, i) => {
    const x0 = left + i * slot;
    const [a, b] = [y(Math.max(0, p.value)), y(Math.min(0, p.value))];
    const name = i % every === 0 ? `<text class="chart-axis" x="${(x0 + slot / 2).toFixed(1)}" y="${h - 8}" text-anchor="middle">${escXml(label(p))}</text>` : '';
    const value = values && p.value ? `<text class="chart-value" x="${(x0 + slot / 2).toFixed(1)}" y="${(p.value < 0 ? b + 13 : a - 6).toFixed(1)}" text-anchor="middle">${escXml(fmt(p.value, true))}</text>` : '';
    return `<g class="chart-mark">${tip(p)}<rect class="chart-hit" x="${x0.toFixed(1)}" y="${top}" width="${slot.toFixed(1)}" height="${h - top - bottom}"/>
      <rect class="chart-bar${p.value < 0 ? ' negative' : ''}" x="${(x0 + (slot - bar) / 2).toFixed(1)}" y="${a.toFixed(1)}" width="${bar.toFixed(1)}" height="${Math.max(p.value ? 1 : 0, b - a).toFixed(1)}"/>${name}${value}</g>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" ${aria}>${grid}${marks}</svg>`;
}

/** The period of a chart's dates, as a person reads it: "05/03/2026" or "mar 2026". */
const dateText = (key, locale) => (key.length > 7
  ? new Date(`${key}T00:00:00Z`).toLocaleDateString(locale, { timeZone: 'UTC' })
  : pointLabel(key, 'month', locale));

/**
 * A table in the viewer with its "Table | Chart" switch, when the table offers a chart (chartOffer): the chart first
 * says what it sums (the totals line: the plotted column's total with its currency, the rows, the period), then lets
 * the owner pick the column to plot and the one to group by. view: { mode: 'table'|'chart', value, group (column
 * indexes), width }. ui: { t, esc, locale, table(data) (the table as the viewer draws it), sheets(data) (its tabs) }.
 */
export function tableViewHtml(data, view, ui) {
  const { t, esc, locale } = ui;
  const offer = chartOffer(data.rows);
  if (!offer) return ui.table(data);
  const mode = view.mode === 'table' ? 'table' : 'chart';
  const tab = (key, label) => `<button type="button" class="tab${mode === key ? ' active' : ''}" aria-pressed="${mode === key}" data-viewer-mode="${key}">${esc(label)}</button>`;
  const modes = `<div class="tabs viewer-modes">${tab('chart', t('Chart'))}${tab('table', t('Table'))}</div>`;
  if (mode === 'table') return modes + ui.table(data);
  const value = offer.values.find(v => v.index === view.value) ?? offer.values[0];
  const group = offer.groups.find(g => g.index === view.group) ?? offer.groups[0];
  const chart = chartData(data.rows, { value, group });
  const { totals } = chart;
  const money = formatValue(totals.value, { currency: totals.currency, percent: totals.percent, locale });
  const period = totals.from ? (totals.from === totals.to ? dateText(totals.from, locale) : t('{from} to {to}', { from: dateText(totals.from, locale), to: dateText(totals.to, locale) })) : '';
  const line = [
    `<strong>${esc(chart.agg === 'mean' ? t('Average of {column}: {value}', { column: value.name, value: money }) : t('Total of {column}: {value}', { column: value.name, value: money }))}</strong>`,
    esc(t('{count} {count:row|rows}', { count: totals.rows })),
    esc(period),
  ].filter(Boolean).join(' · ');
  const select = (attr, label, list, chosen) => list.length < 2 ? '' : `<label><span>${esc(label)}</span><select ${attr}>${list.map(c => `<option value="${c.index}"${c.index === chosen.index ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>`;
  const picks = [select('data-chart-value', t('Plot'), offer.values, value), select('data-chart-group', t('Group by'), offer.groups, group)].join('');
  const caption = chart.unit === 'day' ? t('{value} by day', { value: value.name }) : chart.unit === 'month' ? t('{value} by month', { value: value.name })
    : chart.unit === 'year' ? t('{value} by year', { value: value.name }) : t('{value} by {group}', { value: value.name, group: group.name });
  const notes = [
    totals.skipped ? t('{count} {count:row|rows} left out: no number or no {column} in {count:it|them}.', { count: totals.skipped, column: group.name }) : '',
    data.truncated ? t('The chart covers the first {count} rows of the file.', { count: data.rows.length - 1 }) : '',
  ].filter(Boolean).map(n => `<p class="hint">${esc(n)}</p>`).join('');
  // Months of one year: the month alone under each column (the year is in the period above).
  const oneYear = chart.unit === 'month' && totals.from?.slice(0, 4) === totals.to?.slice(0, 4);
  const label = p => (p.other ? t('Other ({count})', { count: p.other }) : oneYear ? pointLabel(p.key, chart.unit, locale).replace(/\s*\d{4}$/, '') : pointLabel(p.key, chart.unit, locale));
  const svg = chartSvg(chart, { width: view.width, locale, label, title: caption });
  return `${modes}${ui.sheets(data)}<div class="chart-panel">
      <p class="chart-totals">${line}</p>
      ${picks ? `<div class="chart-picks">${picks}</div>` : ''}
      <div class="label">${esc(caption)}</div>
      <div class="chart-box">${svg || `<div class="empty">${esc(t('Nothing to draw in these columns.'))}</div>`}</div>
      ${notes}
    </div>`;
}
