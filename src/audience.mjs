// Each project's audience numbers (visits, pages, sections, entries, exits, sources, countries, newsletter), read from
// an audience endpoint its site serves, and a local daily history of them, aggregates only, in data/audience/.
//
// The setting: projects.<id>.audience = { "url": "<base address>", "token": "<key>", "site": "<the site, optional>" }.
// The endpoint answers GET <url>/<token> with the audience format, version 1 (field names in Portuguese: "formato",
// "dias", "totais", ...). The key is a segment of the address's path, so it is kept apart from the address ("token" is
// a name the redacted copy of the settings masks) and the full address is built only inside the fetch: it never goes
// into a status, an error, a log, a file of data/ or an answer of the API.
//
// Files (data/audience/):
// - <project>.jsonl: the history, one line per day ({ type: "day", date, visits, pages }), upserted from each answer's
//   last 14 days, and one per fetch day ({ type: "snapshot", date, generated, totals, sections, entries, sources,
//   countries, newsletter }) of what the endpoint only gives as windows;
// - <project>.latest.json: the last good answer, normalized ({ fetchedAt, data });
// - status.json: by project, the last fetch ({ at, ok, error, okAt, failures, next });
// - summary.json: the aggregated summary of every project with the setting and their comparison, rewritten after each
//   fetch (see "The aggregated summary" below and the README's "Audience" section).
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { t } from './i18n.mjs';
import { DATA, ensureDir, now, readJson, writeJson } from './util.mjs';

export const AUDIENCE_DIR = path.join(DATA, 'audience');
/** The only version of the audience format read. */
export const AUDIENCE_FORMAT = 1;
/** A fetch every 3 hours: the numbers are daily aggregates, and the sites are asked little. */
export const EVERY = 3 * 3_600_000;
/** After failures: 30 minutes, doubled at each one, up to 12 hours. */
const RETRY = 30 * 60_000;
const RETRY_MAX = 12 * 3_600_000;
/** A manual refresh of the same project, at most once a minute. */
export const REFRESH_GAP = 60_000;
const TIMEOUT = 15_000;
const MAX_BYTES = 2 * 1024 * 1024;
/** The daily series the API gives, at most (a bit over a year). */
const SERIES_DAYS = 400;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PROJECT_ID = /^[A-Za-z0-9][\w.-]{0,80}$/;

/** A project id usable as a file name, else null. */
const fileId = id => (typeof id === 'string' && PROJECT_ID.test(id) && !id.includes('..') ? id : null);

// ---------- The setting ----------

/** An http(s) address with no login, query nor fragment, else null. */
function webAddress(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  return url;
}

/** A project's site for the app's links (a Search Console shortcut): an http(s) address, else null. */
export function audienceSite(setting) {
  const url = webAddress(setting?.site);
  return url ? url.href : null;
}

/**
 * A project's audience setting, checked: { ok: true, base, token, site } or { ok: false, error } ("not_set": no
 * setting, never an error to show; "invalid_url", "no_token", "key_in_url").
 */
export function audienceSetting(project) {
  const setting = project?.audience;
  if (!setting || typeof setting !== 'object' || Array.isArray(setting)) return { ok: false, error: 'not_set' };
  const url = webAddress(setting.url);
  if (!url || url.search || url.hash) return { ok: false, error: 'invalid_url' };
  const token = typeof setting.token === 'string' ? setting.token.trim() : '';
  if (token.length < 8 || token.length > 512) return { ok: false, error: 'no_token' };
  // the whole address pasted in "url": the key would go where the settings keep addresses in the clear
  if (url.href.includes(token) || decodeURIComponent(url.href).includes(token)) return { ok: false, error: 'key_in_url' };
  return { ok: true, base: url.href.replace(/\/+$/, ''), token, site: audienceSite(setting) };
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** Whether a setting points at this computer: the smoke test's Chiefmate fetches only those. */
const loopback = setting => {
  try {
    return LOOPBACK.has(new URL(setting.base).hostname);
  } catch {
    return false;
  }
};

// ---------- The fetch ----------

/** An error of the fetch, with a code only: its text never carries the address. */
const failure = code => Object.assign(new Error(code), { code });

/**
 * Reads a project's audience: GET <base>/<token>, with a timeout and a size cap. The full address lives only here.
 * Returns the parsed JSON; throws an error whose code says what happened ("not_found", "http_<status>", "timeout",
 * "unreachable", "too_large", "not_json").
 */
export async function fetchAudience(setting, { fetch: get = globalThis.fetch, timeout = TIMEOUT, maxBytes = MAX_BYTES } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeout);
  try {
    let response;
    try {
      response = await get(`${setting.base}/${encodeURIComponent(setting.token)}`, {
        method: 'GET', headers: { accept: 'application/json' }, redirect: 'follow', credentials: 'omit', cache: 'no-store', signal: controller.signal,
      });
    } catch {
      throw failure(timedOut ? 'timeout' : 'unreachable');
    }
    if (response.status === 404) throw failure('not_found');
    if (!response.ok) throw failure(`http_${Number(response.status) || 0}`);
    if (Number(response.headers?.get?.('content-length')) > maxBytes) throw failure('too_large');
    let text = '';
    try {
      const reader = response.body?.getReader?.();
      if (!reader) text = await response.text();
      else {
        const chunks = [];
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > maxBytes) {
            reader.cancel().catch(() => {});
            throw failure('too_large');
          }
          chunks.push(value);
        }
        text = Buffer.concat(chunks.map(c => Buffer.from(c))).toString('utf8');
      }
    } catch (error) {
      if (error.code === 'too_large') throw error;
      throw failure(timedOut ? 'timeout' : 'unreachable');
    }
    if (text.length > maxBytes) throw failure('too_large');
    try {
      return JSON.parse(text);
    } catch {
      throw failure('not_json');
    }
  } finally {
    clearTimeout(timer);
  }
}

/** What a fetch's status code says, in the owner's language: only what happened, never the address. */
export function audienceMessage(code) {
  if (!code) return null;
  if (code === 'not_found') return t('Key refused or wrong address (404).');
  if (code === 'timeout') return t('Timeout: the address took too long to answer.');
  if (code === 'unreachable') return t('Could not reach the address.');
  if (code === 'too_large') return t('The answer was too large.');
  if (code === 'not_json' || code === 'format') return t('Not the expected format.');
  if (code === 'version') return t('A version of the audience format Chiefmate does not read.');
  if (code === 'invalid_url') return t('The audience address must start with http:// or https://, with no query.');
  if (code === 'no_token') return t('The audience setting has no key ("token").');
  if (code === 'key_in_url') return t('The key goes in "token", not in the address.');
  if (code === 'bad_id') return t('This project id cannot name a file.');
  if (code === 'storage') return t('The history could not be saved.');
  const http = code.match(/^http_(\d+)$/);
  if (http) return t('The address answered with an error ({status}).', { status: http[1] });
  return t('The fetch failed.');
}

// ---------- Normalizing an answer ----------

const num = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const date = v => (typeof v === 'string' && DATE.test(v) ? v : null);
const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}\b/;
const IPV6 = /\b[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){4,7}\b/i;
/** A short label; null when it could be a person's (an e-mail, an IP address). */
const label = (v, size = 120) => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const text = String(v).replace(/\s+/g, ' ').trim().slice(0, size);
  return !text || EMAIL.test(text) || IPV4.test(text) || IPV6.test(text) ? null : text;
};
/** A page's path, without query nor fragment (where ids and e-mails go). */
const pagePath = v => {
  if (typeof v !== 'string') return null;
  const bare = v.split(/[?#]/)[0];
  return bare.startsWith('/') ? label(bare, 300) : null;
};
/** An address a visitor left to: its site and path only, http(s). */
const exitAddress = v => {
  const url = webAddress(typeof v === 'string' ? v : '');
  return url ? label(`${url.origin}${url.pathname === '/' ? '' : url.pathname}`, 300) : null;
};
const ISO = v => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v.slice(0, 40) : null);

function window_(w) {
  w = obj(w);
  return w ? { from: date(w.de), to: date(w.ate), visits: num(w.visitas), pages: num(w.paginas), pagesPerVisit: num(w.paginasPorVisita) } : null;
}
function sectionWindow(w) {
  w = obj(w);
  return w ? { pages: num(w.paginas), entries: num(w.entradas), exits: num(w.saidas) } : null;
}
function pageRow(p) {
  p = obj(p);
  const where = p && pagePath(p.caminho);
  return where ? { path: where, pages: num(p.paginas), entries: num(p.entradas), exits: num(p.saidas), measuredPages: num(p.paginasMedidas), exitRate: num(p.taxaDeSaida) } : null;
}

// Optional activity from the same aggregate response. Event counts are not
// visits. A missing day must never turn into a zero or a partial weekly total.
function activityOf(r) {
  const end = date(r.hoje) && Date.parse(`${r.hoje}T00:00:00Z`);
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
  const daily = new Map(list(r.dias, 60).filter(d => obj(d) && date(d.dia)).map(d => [d.dia, d]));
  const week = key => {
    if (!Number.isFinite(end)) return null;
    let total = 0;
    for (let i = 0; i < 7; i++) {
      const day = new Date(end - i * 86400000).toISOString().slice(0, 10);
      const n = count(daily.get(day)?.[key]);
      if (n == null) return null;
      total += n;
    }
    return count(total);
  };
  const started = week('comecos');
  const finished = week('terminos');
  const downloads = count(r.totais?.ultimos7?.downloads) ?? week('downloads');
  const games = list(r.jogosPorTipo, 50).map(g => {
    const name = obj(g) && label(g.tipo, 80);
    if (!name || /[?#/]/.test(name)) return null;
    return { name, started: count(g.comecos), finished: count(g.terminos) };
  }).filter(Boolean);
  const pages = list(r.paginas, 50).map(p => {
    const path = obj(p) && pagePath(p.caminho);
    return path && count(p.downloads) > 0 ? { path, downloads: p.downloads } : null;
  }).filter(Boolean).sort((a, b) => b.downloads - a.downloads);
  if (started == null && finished == null && downloads == null && !games.length && !pages.length) return null;
  return { started, finished, downloads, outside: count(r.downloadsForaDoSite), games, pages };
}

/**
 * An answer of the audience format, version 1, in Chiefmate's own shape (English names), with only what it knows:
 * unknown keys are dropped, missing or null blocks stay null, lists are capped, and what could be a person's (e-mails,
 * IP addresses, queries in addresses) is left out. Throws { code: "format" } for anything not an answer of the format,
 * and { code: "version" } for another version.
 */
export function normalizeAudience(raw) {
  const r = obj(raw);
  if (!r || !('formato' in r)) throw failure('format');
  if (r.formato !== AUDIENCE_FORMAT) throw failure('version');
  const totals = obj(r.totais);
  const period = obj(r.periodo);
  const exits = obj(r.saidas);
  const sources = obj(r.origens);
  const countries = obj(r.paises);
  const news = obj(r.newsletter);
  const days = new Map();
  for (const d of list(r.dias, 60)) {
    const day = obj(d) && date(d.dia);
    if (day) days.set(day, { date: day, visits: num(d.visitas), pages: num(d.paginas), pagesPerVisit: num(d.paginasPorVisita) });
  }
  return {
    format: AUDIENCE_FORMAT,
    activity: activityOf(r),
    generated: ISO(r.geradoEm),
    timeZone: label(r.fuso, 60),
    today: date(r.hoje),
    countingSince: date(r.contandoDesde),
    sourcesSince: date(r.origemDesde),
    exitsSince: date(r.saidasDesde),
    countriesSince: date(r.paisesDesde),
    check: ['pagina', 'formato'].includes(r.conferencia) ? r.conferencia : null,
    days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)),
    totals: totals ? { today: window_(totals.hoje), last7: window_(totals.ultimos7), last14: window_(totals.ultimos14), last30: window_(totals.ultimos30) } : null,
    period: period ? { from: date(period.de), to: date(period.ate), visits: num(period.visitas), pages: num(period.paginas), addresses: num(period.enderecos) } : null,
    sections: list(r.secoes, 40).map(s => {
      s = obj(s);
      const id = s && label(s.secao, 80);
      return id ? { id, name: label(s.nome) ?? id, revision: label(s.revisao, 40), last7: sectionWindow(s.ultimos7), previous7: sectionWindow(s.anteriores7) } : null;
    }).filter(Boolean),
    pages: list(r.paginas, 50).map(pageRow).filter(Boolean),
    entries: list(r.entradas, 50).map(pageRow).filter(Boolean),
    exits: exits ? { from: date(exits.de), visits: num(exits.visitas), total: num(exits.total), list: list(exits.lista, 50).map(exitAddress).filter(Boolean) } : null,
    sources: sources ? {
      from: date(sources.de), visits: num(sources.visitas), withSource: num(sources.comOrigem),
      list: list(sources.lista, 50).map(s => (obj(s) && label(s.origem) ? { source: label(s.origem), visits: num(s.visitas) } : null)).filter(Boolean),
    } : null,
    countries: countries ? {
      from: date(countries.de), visits: num(countries.visitas), withCountry: num(countries.comPais),
      list: list(countries.lista, 60).map(c => (obj(c) && label(c.pais, 60) ? { country: label(c.pais, 60), visits: num(c.visitas) } : null)).filter(Boolean),
      weeks: list(countries.semanas, 20).map(w => (obj(w) && date(w.de) ? {
        from: date(w.de), to: date(w.ate), partial: w.parcial === true, known: num(w.conhecidas), abroad: num(w.foraDoBrasil), share: num(w.fracao),
      } : null)).filter(Boolean),
    } : null,
    newsletter: news ? {
      confirmed: num(news.confirmados), waiting: num(news.esperandoConfirmacao), new7: num(news.novosConfirmados7), new14: num(news.novosConfirmados14),
      bySource: list(news.porOrigem, 20).map(s => (obj(s) && label(s.origem) ? {
        source: label(s.origem), name: label(s.nome) ?? label(s.origem), confirmed: num(s.confirmados), waiting: num(s.esperandoConfirmacao),
        new7: num(s.novosConfirmados7), new7Before: num(s.novosConfirmados7Antes),
      } : null)).filter(Boolean),
    } : null,
  };
}

// ---------- The history ----------

const historyFile = (id, dir) => path.join(dir, `${id}.jsonl`);
const latestFile = (id, dir) => path.join(dir, `${id}.latest.json`);
const statusFile = dir => path.join(dir, 'status.json');

/** A project's history: { days: [{ date, visits, pages }], snapshots: [...] }, each oldest first. */
export function readHistory(projectId, { dir = AUDIENCE_DIR } = {}) {
  const id = fileId(projectId);
  const days = new Map();
  const snapshots = new Map();
  if (!id) return { days: [], snapshots: [] };
  let text = '';
  try {
    text = readFileSync(historyFile(id, dir), 'utf8');
  } catch {
    return { days: [], snapshots: [] };
  }
  for (const line of text.split('\n')) {
    let row;
    try {
      row = line.trim() ? JSON.parse(line) : null;
    } catch {
      continue; // a damaged line is skipped, the rest still read
    }
    if (!obj(row) || !date(row.date)) continue;
    if (row.type === 'day') days.set(row.date, { date: row.date, visits: num(row.visits), pages: num(row.pages) });
    else if (row.type === 'snapshot') snapshots.set(row.date, row);
  }
  const sorted = map => [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  return { days: sorted(days), snapshots: sorted(snapshots) };
}

/** The windows of a fetch day the endpoint gives only as totals, for studying interest over time. */
function snapshotOf(data, day) {
  const top = (rows, n) => rows.slice(0, n);
  return {
    type: 'snapshot',
    date: day,
    generated: data.generated,
    totals: data.totals,
    sections: data.sections.map(s => ({ id: s.id, name: s.name, last7: s.last7, previous7: s.previous7 })),
    entries: top(data.entries, 20).map(e => ({ path: e.path, pages: e.pages, entries: e.entries, exits: e.exits })),
    sources: data.sources && { visits: data.sources.visits, withSource: data.sources.withSource, list: top(data.sources.list, 20) },
    countries: data.countries && { visits: data.countries.visits, withCountry: data.countries.withCountry, list: top(data.countries.list, 20) },
    newsletter: data.newsletter,
    ...(data.activity ? { activity: data.activity } : {}),
  };
}

/** Writes a file only when its text changes, through a temporary file. */
function writeIfChanged(file, text) {
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false;
  ensureDir(path.dirname(file));
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, text);
  try {
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return true;
}

/**
 * Keeps a normalized answer in a project's history: each of its days upserted by date (each fetch refreshes and fills
 * the last 14 days) and its snapshot as the one of its day (the answer's "today", else the fetch's date). The same
 * answer twice changes nothing. Returns whether the file changed.
 */
export function recordAudience(projectId, data, { dir = AUDIENCE_DIR, at = now() } = {}) {
  const id = fileId(projectId);
  if (!id) throw failure('bad_id');
  const { days: oldDays, snapshots: oldSnapshots } = readHistory(id, { dir });
  const days = new Map(oldDays.map(d => [d.date, d]));
  for (const d of data.days) if (d.visits != null || d.pages != null) days.set(d.date, { date: d.date, visits: d.visits, pages: d.pages });
  const snapshots = new Map(oldSnapshots.map(s => [s.date, s]));
  const day = data.today ?? at.slice(0, 10);
  snapshots.set(day, snapshotOf(data, day));
  const lines = [
    ...[...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map(d => ({ type: 'day', ...d })),
    ...[...snapshots.values()].sort((a, b) => a.date.localeCompare(b.date)),
  ];
  return writeIfChanged(historyFile(id, dir), lines.map(l => JSON.stringify(l)).join('\n') + '\n');
}

/** Every project's last fetch: { <project>: { at, ok, error, okAt, failures, next } }. */
export function readStatus({ dir = AUDIENCE_DIR } = {}) {
  const all = readJson(statusFile(dir), {});
  return obj(all) ?? {};
}

/** Sets a project's last fetch (the smoke test's and the screens' made-up states use it too). */
export function writeStatus(projectId, status, { dir = AUDIENCE_DIR } = {}) {
  const all = readStatus({ dir });
  if (status) all[projectId] = status;
  else delete all[projectId];
  writeJson(statusFile(dir), all);
}

/** A project's last good answer: { fetchedAt, data } or null. */
export function readLatest(projectId, { dir = AUDIENCE_DIR } = {}) {
  const id = fileId(projectId);
  const latest = id ? readJson(latestFile(id, dir), null) : null;
  return obj(latest) && obj(latest.data) ? latest : null;
}

/** Keeps a project's last good answer and its history. */
export function keepAnswer(projectId, data, { dir = AUDIENCE_DIR, at = now() } = {}) {
  recordAudience(projectId, data, { dir, at });
  writeJson(latestFile(fileId(projectId), dir), { fetchedAt: at, data });
}

// ---------- Fetching a project now ----------

const going = new Map();

/** When to try again after `failures` failures in a row (0: the next regular fetch). */
export const nextDelay = failures => (failures > 0 ? Math.min(RETRY * 2 ** (failures - 1), RETRY_MAX) : EVERY);

/**
 * Fetches a project's audience now, keeps it and its status, and returns the status. A project without the setting
 * is never fetched (null). Two calls for one project at once share one fetch. Never throws.
 */
export function refreshAudience(projectId, { config, dir = AUDIENCE_DIR, fetch: get, at = () => Date.now(), timeout, maxBytes } = {}) {
  const project = config?.projects?.[projectId];
  const setting = audienceSetting(project);
  if (!project || setting.error === 'not_set') return Promise.resolve(null);
  const key = `${dir}\0${projectId}`;
  if (going.has(key)) return going.get(key);
  const work = (async () => {
    const before = readStatus({ dir })[projectId] ?? {};
    const when = new Date(at()).toISOString();
    let error = null;
    try {
      if (!fileId(projectId)) throw failure('bad_id');
      if (!setting.ok) throw failure(setting.error);
      const data = normalizeAudience(await fetchAudience(setting, { fetch: get, timeout, maxBytes }));
      try {
        keepAnswer(projectId, data, { dir, at: when });
      } catch {
        throw failure('storage');
      }
    } catch (e) {
      error = typeof e?.code === 'string' && /^[a-z_0-9]+$/.test(e.code) ? e.code : 'failed';
    }
    const failures = error ? (before.failures ?? 0) + 1 : 0;
    const status = { at: when, ok: !error, error, okAt: error ? before.okAt ?? null : when, failures, next: new Date(at() + nextDelay(failures)).toISOString() };
    try {
      writeStatus(projectId, status, { dir });
    } catch {
      // the status is kept again at the next fetch
    }
    writeSummary({ config, dir });
    if (error && error !== before.error) console.error(`Audience (${projectId}): ${audienceMessage(error)}`);
    return status;
  })().finally(() => going.delete(key));
  going.set(key, work);
  return work;
}

/**
 * The owner's (or the crew's) refresh of one project now: { status } or { error, code } ("unknown": no such project,
 * "not_set": no audience setting, "wait": refreshed less than a minute ago, with "retryAfter" seconds).
 */
export async function refreshNow(projectId, { config, dir = AUDIENCE_DIR, fetch: get, at = () => Date.now(), smoke = !!process.env.CHIEFMATE_SMOKE } = {}) {
  if (typeof projectId !== 'string' || !Object.hasOwn(config?.projects ?? {}, projectId)) return { code: 'unknown', error: t('Project not found.') };
  const setting = audienceSetting(config.projects[projectId]);
  if (setting.error === 'not_set') return { code: 'not_set', error: t('This project has no audience setting.') };
  // the smoke test's Chiefmate never reaches a real site
  if (smoke && setting.ok && !loopback(setting)) return { code: 'test', error: t("The smoke test's Chiefmate fetches no real site.") };
  const last = Date.parse(readStatus({ dir })[projectId]?.at ?? '') || 0;
  const wait = last + REFRESH_GAP - at();
  if (wait > 0 && !going.has(`${dir}\0${projectId}`)) return { code: 'wait', error: t('Refreshed less than a minute ago: try again soon.'), retryAfter: Math.ceil(wait / 1000) };
  return { status: await refreshAudience(projectId, { config, dir, fetch: get, at }) };
}

/**
 * The periodic fetch: every project with the setting whose next fetch is due (at the start: one not fetched for 30
 * minutes). Never throws; returns the projects it fetched.
 */
export async function audienceTick({ config, dir = AUDIENCE_DIR, fetch: get, at = () => Date.now(), start = false, smoke = !!process.env.CHIEFMATE_SMOKE } = {}) {
  const done = [];
  try {
    const status = readStatus({ dir });
    for (const [id, project] of Object.entries(config?.projects ?? {})) {
      const setting = audienceSetting(project);
      if (setting.error === 'not_set' || (smoke && (!setting.ok || !loopback(setting)))) continue;
      const last = status[id];
      const due = start
        ? !last || at() - (Date.parse(last.at) || 0) >= 30 * 60_000 || (last.next && Date.parse(last.next) <= at())
        : !last || (Date.parse(last.next) || 0) <= at();
      if (!due) continue;
      await refreshAudience(id, { config, dir, fetch: get, at });
      done.push(id);
    }
  } catch (error) {
    console.error(`Audience: ${error?.code ? audienceMessage(error.code) : 'the periodic fetch failed'}`);
  }
  return done;
}

/**
 * Starts the fetches in this process (the server): soon after the start, then a look every 10 minutes for what is
 * due. paused(): Chiefmate stopping or on standby, when nothing is fetched. Not in energy saving's facts
 * (src/energyfacts.mjs): a few small reads a day never keep the computer awake nor wake it; one missed while it slept
 * is due at the first look after it wakes.
 */
export function startAudience({ config = () => ({}), paused = () => false } = {}) {
  const run = start => {
    if (paused()) return;
    let settings;
    try {
      settings = config();
    } catch {
      return;
    }
    audienceTick({ config: settings, start }).then(() => (start ? writeSummary({ config: settings }) : false)).catch(() => {});
  };
  setTimeout(() => run(true), 15_000).unref();
  setInterval(() => run(false), 10 * 60_000).unref();
}

// ---------- What the app sees ----------

const sum = (rows, key) => (rows.length && rows.every(r => r[key] != null) ? rows.reduce((s, r) => s + r[key], 0) : null);
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The 7 days ending on `to` and the 7 before, from the daily series: { last7, previous7 } of visits and pages. */
function weeksFrom(series, to) {
  const byDate = new Map(series.map(d => [d.date, d]));
  const span = (end, n) => Array.from({ length: n }, (_, i) => byDate.get(addDays(end, -i))).filter(Boolean);
  const a = span(to, 7);
  const b = span(addDays(to, -7), 7);
  const pick = rows => (rows.length === 7 ? { visits: sum(rows, 'visits'), pages: sum(rows, 'pages') } : null);
  return { last7: pick(a), previous7: pick(b) };
}

/** The trend of the last 7 days against the 7 before: { change (a fraction, or null), direction: up, down, flat or null }. */
export function trendOf(current, previous) {
  if (current == null || previous == null) return { change: null, direction: null };
  if (previous === 0) return { change: null, direction: current > 0 ? 'up' : 'flat' };
  const change = Math.round(((current - previous) / previous) * 1000) / 1000;
  return { change, direction: Math.abs(change) < 0.05 ? 'flat' : change > 0 ? 'up' : 'down' };
}

/** One project for the app: never its address nor its key. */
export function projectAudience(id, project, { dir = AUDIENCE_DIR, status = readStatus({ dir }) } = {}) {
  const setting = audienceSetting(project);
  const configured = setting.error !== 'not_set';
  const { days } = readHistory(id, { dir });
  const latest = readLatest(id, { dir });
  const data = latest?.data ?? null;
  const last = status[id] ?? null;
  const settingError = configured && !setting.ok ? setting.error : null;
  const error = settingError ?? (last && !last.ok ? last.error : null);
  const series = days.slice(-SERIES_DAYS);
  const totals = data?.totals ?? null;
  const today = data?.today ?? series.at(-1)?.date ?? null;
  const weeks = today ? weeksFrom(series, today) : { last7: null, previous7: null };
  const last7 = totals?.last7 ?? (weeks.last7 && { from: today && addDays(today, -6), to: today, ...weeks.last7 });
  const last14 = totals?.last14 ?? null;
  const previous7 = last14?.visits != null && totals?.last7?.visits != null
    ? { visits: last14.visits - totals.last7.visits, pages: last14.pages != null && totals.last7.pages != null ? last14.pages - totals.last7.pages : null }
    : weeks.previous7;
  const news = data?.newsletter ?? null;
  return {
    id,
    name: project?.name ?? id,
    configured,
    site: configured ? audienceSite(project.audience) : null,
    status: configured ? {
      at: last?.at ?? null, ok: !error && !!last?.ok, error, message: audienceMessage(error), okAt: last?.okAt ?? null, next: last?.next ?? null, failures: last?.failures ?? 0,
    } : null,
    fetchedAt: latest?.fetchedAt ?? null,
    generated: data?.generated ?? null,
    today,
    summary: data || series.length ? {
      today: totals?.today ? { visits: totals.today.visits, pages: totals.today.pages } : (s => (s ? { visits: s.visits, pages: s.pages } : null))(series.find(d => d.date === today)),
      last7: last7 ?? null,
      last14,
      previous7: previous7 ?? null,
      trend: trendOf(last7?.visits ?? null, previous7?.visits ?? null),
      newsletter: news ? { confirmed: news.confirmed, waiting: news.waiting, new7: news.new7 } : null,
    } : null,
    series,
    breakdowns: data ? {
      activity: data.activity ?? null,
      sections: data.sections, pages: data.pages, entries: data.entries, exits: data.exits, sources: data.sources, countries: data.countries, newsletter: news,
      period: data.period, since: { counting: data.countingSince, sources: data.sourcesSince, exits: data.exitsSince, countries: data.countriesSince }, timeZone: data.timeZone,
    } : null,
  };
}

// ---------- The aggregated summary, for the crew and the portfolio routine ----------

/** The summary file's format version: the shape below is stable, a change of it raises this number. */
export const SUMMARY_FORMAT = 1;
const summaryFile = dir => path.join(dir, 'summary.json');
/** Windows of the 4-week series, the longest window of the totals, and the sections kept. */
const WEEKS = 4;
const LONG = 28;
const TOP_SECTIONS = 10;
const MISSING_LISTED = 60;

/** The visits and pages of the `n` days ending on `end`: null sums unless every one of the n days has its number. */
function windowOf(byDate, end, n) {
  const rows = Array.from({ length: n }, (_, i) => byDate.get(addDays(end, -i))).filter(Boolean);
  const whole = rows.length === n;
  return { from: addDays(end, 1 - n), to: end, visits: whole ? sum(rows, 'visits') : null, pages: whole ? sum(rows, 'pages') : null, days: rows.length };
}

/** A section row for the summary: this week's pages against the week before, as a fraction. */
function sectionRow(s) {
  const pages = s.last7?.pages ?? null;
  const before = s.previous7?.pages ?? null;
  const { change, direction } = trendOf(pages, before);
  return { id: s.id, name: s.name, pages7: pages, previous7: before, change, direction, entries7: s.last7?.entries ?? null };
}

/**
 * One project in the aggregated summary, from its view (projectAudience): the visits and pages of the last 7, 14 and
 * 28 days (the 7 and 14 as the panel shows them, the 28 and the weeks from the daily series; null when a window lacks a
 * day), the week-over-week trend, the 4 weeks, the newsletter, the top sections and the data coverage. Aggregates only.
 */
export function summaryOf(view) {
  const series = view.series ?? [];
  const byDate = new Map(series.filter(d => d.visits != null || d.pages != null).map(d => [d.date, d]));
  const asOf = view.today ?? series.at(-1)?.date ?? null;
  const s = view.summary;
  const win = n => (asOf ? windowOf(byDate, asOf, n) : { visits: null, pages: null, days: 0 });
  const seven = win(7);
  const fortnight = win(14);
  const pick = (given, own, key) => given?.[key] ?? own[key] ?? null;
  const visits = {
    last7: pick(s?.last7, seven, 'visits'), last14: pick(s?.last14, fortnight, 'visits'), last28: win(LONG).visits,
    previous7: s?.previous7?.visits ?? (asOf ? windowOf(byDate, addDays(asOf, -7), 7).visits : null),
  };
  const pages = {
    last7: pick(s?.last7, seven, 'pages'), last14: pick(s?.last14, fortnight, 'pages'), last28: win(LONG).pages,
    previous7: s?.previous7?.pages ?? (asOf ? windowOf(byDate, addDays(asOf, -7), 7).pages : null),
  };
  const since = series[0]?.date ?? null;
  const missingDays = [];
  let missing = 0;
  if (since && asOf) {
    for (let day = since; day <= asOf; day = addDays(day, 1)) {
      if (byDate.has(day)) continue;
      missing++;
      if (missingDays.length < MISSING_LISTED) missingDays.push(day);
    }
  }
  const news = s?.newsletter ?? null;
  return {
    id: view.id,
    name: view.name,
    status: { ok: !!view.status?.ok, error: view.status?.error ?? null, at: view.status?.at ?? null, okAt: view.status?.okAt ?? null },
    asOf,
    visits,
    pages,
    trend: trendOf(visits.last7, visits.previous7),
    weeks: asOf ? Array.from({ length: WEEKS }, (_, i) => windowOf(byDate, addDays(asOf, -7 * (WEEKS - 1 - i)), 7)) : [],
    newsletter: news ? { confirmed: news.confirmed, waiting: news.waiting, new7: news.new7 } : null,
    sections: [...(view.breakdowns?.sections ?? [])].map(sectionRow).sort((a, b) => (b.pages7 ?? -1) - (a.pages7 ?? -1) || a.id.localeCompare(b.id)).slice(0, TOP_SECTIONS),
    coverage: { since, until: asOf, days: byDate.size, missing, missingDays },
  };
}

/**
 * The cross-project comparison from the projects of a summary: each project with 7-day visits counted, its share of
 * their total, its trend and the ranks (visitsRank: 1 is the most visited; trendRank: 1 is the fastest growing, null
 * with no trend). Projects with no 7-day number are left out.
 */
export function compareProjects(projects) {
  const counted = projects.filter(p => p.visits?.last7 != null);
  const total = counted.reduce((n, p) => n + p.visits.last7, 0);
  const withBefore = counted.filter(p => p.visits.previous7 != null);
  const before = withBefore.length === counted.length ? withBefore.reduce((n, p) => n + p.visits.previous7, 0) : null;
  const byVisits = [...counted].sort((a, b) => b.visits.last7 - a.visits.last7 || a.id.localeCompare(b.id));
  const byTrend = counted.filter(p => p.trend.change != null).sort((a, b) => b.trend.change - a.trend.change || b.visits.last7 - a.visits.last7 || a.id.localeCompare(b.id));
  return {
    total: { visits7: counted.length ? total : null, previous7: counted.length ? before : null, ...trendOf(counted.length ? total : null, before) },
    projects: byVisits.map((p, i) => ({
      id: p.id, name: p.name, visits7: p.visits.last7, share: total ? Math.round((p.visits.last7 / total) * 1000) / 1000 : null,
      change: p.trend.change, direction: p.trend.direction, visitsRank: i + 1, trendRank: byTrend.includes(p) ? byTrend.indexOf(p) + 1 : null,
    })),
  };
}

/** The summary of every project with an audience setting, from the local history: nothing is fetched. */
export function audienceSummary({ config, dir = AUDIENCE_DIR } = {}) {
  const status = readStatus({ dir });
  const projects = Object.entries(config?.projects ?? {})
    .filter(([, project]) => audienceSetting(project).error !== 'not_set')
    .map(([id, project]) => summaryOf(projectAudience(id, project, { dir, status })));
  const fetched = projects.map(p => p.status.at).filter(Boolean).sort();
  return { format: SUMMARY_FORMAT, updatedAt: fetched.at(-1) ?? null, projects, comparison: compareProjects(projects) };
}

/** Keeps the summary in data/audience/summary.json (written only when it changes). Never throws. */
export function writeSummary({ config, dir = AUDIENCE_DIR } = {}) {
  try {
    const summary = audienceSummary({ config, dir });
    if (!summary.projects.length && !existsSync(summaryFile(dir))) return false; // no setting anywhere: no file
    return writeIfChanged(summaryFile(dir), `${JSON.stringify(summary, null, 2)}\n`);
  } catch {
    return false;
  }
}

/**
 * The daily rows of every project (or of one), oldest first: [{ project, date, visits, pages }]. `days` keeps the last n
 * days up to the latest day of any project, so the projects are cut at the same date.
 */
export function exportRows({ config, dir = AUDIENCE_DIR, project = null, days = null } = {}) {
  const ids = Object.entries(config?.projects ?? {}).filter(([id, p]) => (!project || id === project) && audienceSetting(p).error !== 'not_set').map(([id]) => id);
  const all = ids.map(id => [id, readHistory(id, { dir }).days]);
  const last = all.map(([, rows]) => rows.at(-1)?.date).filter(Boolean).sort().at(-1) ?? null;
  const from = days && last ? addDays(last, 1 - days) : null;
  return all.flatMap(([id, rows]) => rows.filter(d => !from || d.date >= from).map(d => ({ project: id, date: d.date, visits: d.visits, pages: d.pages })));
}

/**
 * GET /api/audience: every project (one when "project" is given), with the setting or not, in the settings' order, and
 * the comparison of the projects with an audience setting (always of all of them).
 */
export function audienceView({ config, dir = AUDIENCE_DIR, project = null } = {}) {
  const status = readStatus({ dir });
  const ids = Object.keys(config?.projects ?? {});
  const all = ids.map(id => projectAudience(id, config.projects[id], { dir, status }));
  const comparison = compareProjects(all.filter(p => p.configured).map(summaryOf));
  return { format: AUDIENCE_FORMAT, every: EVERY, projects: all.filter(p => !project || p.id === project), comparison };
}
