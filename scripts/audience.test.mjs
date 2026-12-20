// Tests of each project's audience (src/audience.mjs): the setting (http(s) only, the key apart from the address), the
// normalizer on a full and on a sparse made-up answer, the daily history upserted by date (the same answer twice changes
// nothing), the fetch's statuses (404, timeout, another format, too large), the cadence and its back-off, the API's view,
// and the key nowhere but in the settings: not in the state, the API's answers, the statuses, the logs, data/ nor the
// redacted copy. A made-up endpoint on this computer answers; the network is never asked.
// Everything is made up, in its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass
// again), else a temporary one.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sampleAudienceAnswer } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-audience-'));
const temp = process.env.CHIEFMATE_DATA;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const {
  audienceSetting, audienceTick, audienceView, fetchAudience, nextDelay, normalizeAudience, readHistory, readStatus, recordAudience, refreshAudience,
  refreshNow, trendOf,
} = await import('../src/audience.mjs');
const { redactConfig } = await import('../src/config.mjs');

const KEY = 'f3a9c1d27b4e8f6a0c5d9e1b3a7f2c4d6e8a0b1c3d5e7f9a2b4c6d8e0f1a3b5c';
const dirOf = name => {
  const dir = path.join(temp, 'audience-tests', name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
};
/** Every file's text under a folder, joined. */
const allText = dir => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(f => path.join(dir, f)).filter(f => statSync(f).isFile()).map(f => readFileSync(f, 'utf8')).join('\n') : '');

// The made-up endpoint: GET /api/stats/<KEY> answers as "mode" says; anything else, 404 with no body, as a real one.
let mode = 'ok';
let today = '2026-12-05';
const asked = [];
const endpoint = http.createServer((req, res) => {
  asked.push({ method: req.method, url: req.url });
  if (req.url !== `/api/stats/${KEY}` || req.method !== 'GET') return res.writeHead(404).end();
  if (mode === 'slow') return; // never answers: the fetch's timeout
  const head = { 'content-type': 'application/json', 'cache-control': 'private, no-store' };
  if (mode === 'html') return res.writeHead(200, { 'content-type': 'text/html' }).end('<html>maintenance</html>');
  if (mode === 'v2') return res.writeHead(200, head).end(JSON.stringify({ formato: 2, dias: [] }));
  if (mode === 'big') return res.writeHead(200, head).end(JSON.stringify({ formato: 1, filler: 'x'.repeat(300_000) }));
  if (mode === 'error') return res.writeHead(503).end();
  res.writeHead(200, head).end(JSON.stringify(sampleAudienceAnswer({ today })));
});
let base;
before(async () => {
  await new Promise(resolve => endpoint.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${endpoint.address().port}/api/stats`;
});
after(() => {
  endpoint.closeAllConnections?.();
  endpoint.close();
  rmSync(path.join(temp, 'audience-tests'), { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});
const configWith = (audience, extra = {}) => ({ projects: { demo: { name: 'Demo', audience }, plain: { name: 'Plain' }, ...extra } });

test('the setting: the base address and the key apart, http(s) only', () => {
  const ok = audienceSetting({ audience: { url: 'https://example.org/api/stats/', token: KEY, site: 'https://example.org' } });
  assert.deepEqual(ok, { ok: true, base: 'https://example.org/api/stats', token: KEY, site: 'https://example.org/' });
  assert.equal(audienceSetting({}).error, 'not_set');
  assert.equal(audienceSetting(undefined).error, 'not_set');
  for (const url of ['ftp://example.org/api', 'javascript:alert(1)', 'file:///C:/stats', 'example.org/api', '', 42, 'https://me:pw@example.org/api', 'https://example.org/api?x=1']) {
    assert.equal(audienceSetting({ audience: { url, token: KEY } }).error, 'invalid_url', `${url} was taken`);
  }
  assert.equal(audienceSetting({ audience: { url: 'https://example.org/api' } }).error, 'no_token');
  assert.equal(audienceSetting({ audience: { url: `https://example.org/api/${KEY}`, token: KEY } }).error, 'key_in_url', 'the whole address pasted in "url"');
  assert.equal(audienceSetting({ audience: { url: 'https://example.org/api', token: KEY, site: 'javascript:alert(1)' } }).site, null, 'a site not http(s) gives no link');
});

test('the normalizer: a full made-up answer in Chiefmate\'s own shape, without what could be a person\'s', () => {
  const raw = sampleAudienceAnswer({ today: '2026-12-05' });
  raw.extraBlock = { anything: 1 };
  raw.origens.lista.push({ origem: 'ana@example.com', visitas: 1 }, { origem: '203.0.113.9', visitas: 1 });
  raw.paginas.push({ caminho: '/sair?email=ana@example.com', paginas: 1 }, { caminho: 'no-slash', paginas: 1 });
  const data = normalizeAudience(raw);
  assert.equal(data.format, 1);
  assert.equal(data.today, '2026-12-05');
  assert.equal(data.days.length, 14);
  assert.deepEqual(Object.keys(data.days[0]), ['date', 'visits', 'pages', 'pagesPerVisit']);
  assert.equal(data.totals.last7.from, '2026-11-29');
  assert.equal(data.totals.last7.to, '2026-12-05');
  assert.equal(data.totals.last7.visits, raw.totais.ultimos7.visitas);
  assert.deepEqual(data.sections.map(s => s.id), ['guias', 'ferramentas', 'novidades', 'sobre']);
  assert.equal(data.sections[1].previous7.exits, null, 'a null stays null');
  assert.ok(data.pages.some(p => p.path === '/ferramentas/calculadora'), 'the query goes, the path stays');
  assert.ok(data.pages.some(p => p.path === '/sair'));
  assert.ok(!data.pages.some(p => p.path === 'no-slash'));
  assert.deepEqual(data.exits.list, ['https://example.org/parceiro', 'https://example.net/loja'], 'exits: pages, not people (no mailto, no query)');
  assert.deepEqual(data.sources.list.map(s => s.source), ['google', 'direto', 'newsletter', 'instagram.com']);
  assert.equal(data.countries.weeks[0].abroad, 14);
  assert.equal(data.newsletter.bySource[1].name, 'Fim do guia');
  const text = JSON.stringify(data);
  for (const word of ['ana@example.com', '203.0.113.9', 'extraBlock', 'utm=', 'mailto']) assert.ok(!text.includes(word), `${word} kept`);
});

test('the normalizer: a sparse answer, missing and null blocks, unknown keys, other versions', () => {
  const sparse = normalizeAudience({ ...sampleAudienceAnswer({ sparse: true }), newsletter: null, paises: null, secoes: 'not a list', more: [1, 2] });
  assert.equal(sparse.days.length, 14);
  assert.deepEqual([sparse.newsletter, sparse.countries, sparse.sources, sparse.exits, sparse.period], [null, null, null, null, null]);
  assert.deepEqual([sparse.sections, sparse.pages, sparse.entries], [[], [], []]);
  const bare = normalizeAudience({ formato: 1 });
  assert.deepEqual([bare.days, bare.totals, bare.today], [[], null, null]);
  const odd = normalizeAudience({ formato: 1, dias: [{ dia: 'yesterday', visitas: 3 }, null, { dia: '2026-12-01', visitas: -4, paginas: 'many' }], totais: { ultimos7: 'x' } });
  assert.deepEqual(odd.days, [{ date: '2026-12-01', visits: null, pages: null, pagesPerVisit: null }]);
  assert.equal(odd.totals.last7, null);
  for (const raw of [null, 'text', [], {}, { dias: [] }]) assert.throws(() => normalizeAudience(raw), e => e.code === 'format');
  for (const raw of [{ formato: 2 }, { formato: '1' }, { formato: 0 }]) assert.throws(() => normalizeAudience(raw), e => e.code === 'version');
});

test('the history: days upserted by date, one snapshot per day, the same answer twice changes nothing', () => {
  const dir = dirOf('history');
  const first = normalizeAudience(sampleAudienceAnswer({ today: '2026-12-05' }));
  assert.equal(recordAudience('demo', first, { dir }), true);
  const text = readFileSync(path.join(dir, 'demo.jsonl'), 'utf8');
  assert.equal(recordAudience('demo', first, { dir }), false, 'the same answer again');
  assert.equal(readFileSync(path.join(dir, 'demo.jsonl'), 'utf8'), text);
  // the next day: one day more, the 13 others refreshed (today's partial count grew), a second snapshot
  const next = sampleAudienceAnswer({ today: '2026-12-06' });
  next.dias.find(d => d.dia === '2026-12-05').visitas += 7;
  recordAudience('demo', normalizeAudience(next), { dir });
  const history = readHistory('demo', { dir });
  assert.equal(history.days.length, 15);
  assert.equal(history.days[0].date, '2026-11-22');
  assert.equal(history.days.at(-1).date, '2026-12-06');
  assert.equal(history.days.find(d => d.date === '2026-12-05').visits, first.days.at(-1).visits + 7, 'a day refreshed by the newer answer');
  assert.deepEqual(history.snapshots.map(s => s.date), ['2026-12-05', '2026-12-06']);
  const snap = history.snapshots[1];
  assert.deepEqual(Object.keys(snap), ['type', 'date', 'generated', 'totals', 'sections', 'entries', 'sources', 'countries', 'newsletter']);
  assert.ok(snap.sections.every(s => s.last7 && s.previous7) && snap.entries.length && snap.sources.list.length && snap.newsletter.confirmed > 0);
  // a damaged line is skipped; a bad project id never names a file
  writeFileSync(path.join(dir, 'demo.jsonl'), `${readFileSync(path.join(dir, 'demo.jsonl'), 'utf8')}{half\n`);
  assert.equal(readHistory('demo', { dir }).days.length, 15);
  assert.throws(() => recordAudience('../x', first, { dir }), e => e.code === 'bad_id');
});

test('the fetch: GET <url>/<token>, and what each failure says, never the address', async () => {
  const setting = audienceSetting({ audience: { url: base, token: KEY } });
  mode = 'ok';
  asked.length = 0;
  assert.equal((await fetchAudience(setting)).formato, 1);
  assert.deepEqual(asked, [{ method: 'GET', url: `/api/stats/${KEY}` }], 'only a GET, the key as the path\'s last segment');
  const code = async (s, options = {}) => fetchAudience(s, options).then(() => 'ok', e => e.code);
  assert.equal(await code(audienceSetting({ audience: { url: base, token: 'wrong-key-0000' } })), 'not_found');
  mode = 'slow';
  assert.equal(await code(setting, { timeout: 300 }), 'timeout');
  mode = 'html';
  assert.equal(await code(setting), 'not_json');
  mode = 'big';
  assert.equal(await code(setting, { maxBytes: 100_000 }), 'too_large');
  mode = 'error';
  assert.equal(await code(setting), 'http_503');
  assert.equal(await code(audienceSetting({ audience: { url: 'http://127.0.0.1:9/api', token: KEY } })), 'unreachable');
  mode = 'ok';
});

test('a project fetched: its status, its history and its last answer, with the key nowhere', async () => {
  const dir = dirOf('refresh');
  let clock = Date.parse('2026-12-05T12:00:00Z');
  const at = () => clock;
  const config = configWith({ url: base, token: KEY, site: 'https://example.org' });
  const logged = [];
  const error = console.error;
  console.error = (...args) => logged.push(args.join(' '));
  try {
    mode = 'ok';
    const ok = await refreshAudience('demo', { config, dir, at });
    assert.deepEqual([ok.ok, ok.error, ok.failures, ok.next], [true, null, 0, '2026-12-05T15:00:00.000Z'], 'the next fetch in 3 hours');
    assert.equal(await refreshAudience('plain', { config, dir, at }), null, 'a project without the setting is never fetched');
    // failures back off: 30 minutes, then 60, ...; the last good answer stays
    mode = 'v2';
    clock += 3_600_000;
    const v2 = await refreshAudience('demo', { config, dir, at });
    assert.deepEqual([v2.ok, v2.error, v2.failures, v2.okAt], [false, 'version', 1, ok.at]);
    assert.equal(Date.parse(v2.next) - clock, 30 * 60_000);
    const bad = configWith({ url: `${base}-gone`, token: KEY });
    clock += 3_600_000;
    const gone = await refreshAudience('demo', { config: bad, dir, at });
    assert.deepEqual([gone.error, gone.failures], ['not_found', 2]);
    assert.equal(Date.parse(gone.next) - clock, 60 * 60_000);
    assert.equal(nextDelay(10), 12 * 3_600_000, 'at most 12 hours');
    const view = audienceView({ config: bad, dir });
    const demo = view.projects.find(p => p.id === 'demo');
    assert.equal(demo.status.message, 'Key refused or wrong address (404).');
    assert.equal(demo.summary.last7.visits, sampleAudienceAnswer().totais.ultimos7.visitas, 'the last good answer still shown');
    assert.ok(logged.length >= 2 && logged.every(l => l.startsWith('Audience (demo): ')));
  } finally {
    console.error = error;
  }
  const everything = [allText(dir), JSON.stringify(audienceView({ config, dir })), logged.join('\n'), JSON.stringify(readStatus({ dir }))].join('\n');
  assert.ok(!everything.includes(KEY), 'the key left the settings');
  assert.ok(!everything.includes(base), 'the address left the settings');
});

test('the refresh now: the project checked, at most once a minute, no real site in the smoke test', async () => {
  const dir = dirOf('now');
  let clock = Date.parse('2026-12-05T12:00:00Z');
  const at = () => clock;
  const config = configWith({ url: base, token: KEY });
  mode = 'ok';
  assert.equal((await refreshNow('nope', { config, dir, at })).code, 'unknown');
  assert.equal((await refreshNow({ id: 'demo' }, { config, dir, at })).code, 'unknown');
  assert.equal((await refreshNow('__proto__', { config, dir, at })).code, 'unknown');
  assert.equal((await refreshNow('plain', { config, dir, at })).code, 'not_set');
  const [a, b] = await Promise.all([refreshNow('demo', { config, dir, at }), refreshNow('demo', { config, dir, at })]);
  assert.equal(a.status.ok, true);
  assert.equal(b.status, a.status, 'two at once share one fetch');
  const wait = await refreshNow('demo', { config, dir, at });
  assert.deepEqual([wait.code, wait.retryAfter], ['wait', 60]);
  clock += 61_000;
  assert.equal((await refreshNow('demo', { config, dir, at })).status.ok, true);
  const real = configWith({ url: 'https://example.org/api/stats', token: KEY });
  assert.equal((await refreshNow('demo', { config: real, dir, at, smoke: true })).code, 'test');
});

test('the periodic fetch: what is due, at the start too, and it never throws', async () => {
  const dir = dirOf('tick');
  let clock = Date.parse('2026-12-05T12:00:00Z');
  const at = () => clock;
  const config = configWith({ url: base, token: KEY }, { invalid: { audience: { url: 'ftp://example.org', token: KEY } }, odd: { audience: 5 }, none: null });
  mode = 'ok';
  assert.deepEqual(await audienceTick({ config, dir, at, smoke: false }), ['demo', 'invalid']);
  assert.equal(readStatus({ dir }).invalid.error, 'invalid_url');
  assert.equal(readStatus({ dir }).odd, undefined);
  clock += 60 * 60_000;
  // an hour later: only the failed one (checked again after 30 minutes, here without asking the network)
  assert.deepEqual(await audienceTick({ config, dir, at, smoke: false }), ['invalid']);
  assert.equal(readStatus({ dir }).invalid.failures, 2);
  assert.deepEqual(await audienceTick({ config, dir, at, smoke: false, start: true }), ['demo'], 'at the start: what was not fetched for 30 minutes');
  clock += 3 * 3_600_000;
  assert.deepEqual(await audienceTick({ config, dir, at, smoke: false }), ['demo', 'invalid']);
  assert.deepEqual(await audienceTick({ config: configWith({ url: 'https://example.org/api', token: KEY }), dir, at, smoke: true }), [], 'the smoke test fetches no real site');
  for (const weird of [null, {}, { projects: null }, { projects: 'x' }]) assert.deepEqual(await audienceTick({ config: weird, dir, at }), []);
});

test("the app's view: summary, trend, a series longer than 14 days, and the empty state", () => {
  const dir = dirOf('view');
  for (let i = 0; i < 30; i += 7) {
    const day = new Date(Date.parse('2026-11-06T00:00:00Z') + i * 86_400_000).toISOString().slice(0, 10);
    recordAudience('demo', normalizeAudience(sampleAudienceAnswer({ today: day })), { dir });
  }
  const answer = sampleAudienceAnswer({ today: '2026-12-05' });
  recordAudience('demo', normalizeAudience(answer), { dir });
  writeFileSync(path.join(dir, 'demo.latest.json'), JSON.stringify({ fetchedAt: '2026-12-05T21:00:00.000Z', data: normalizeAudience(answer) }));
  const config = configWith({ url: base, token: KEY, site: 'https://example.org' });
  const view = audienceView({ config, dir });
  assert.deepEqual(view.projects.map(p => [p.id, p.configured]), [['demo', true], ['plain', false]]);
  const [demo, plain] = view.projects;
  assert.ok(demo.series.length > 14, 'the stored history, longer than the answer\'s 14 days');
  assert.equal(demo.site, 'https://example.org/');
  assert.equal(demo.summary.today.visits, answer.totais.hoje.visitas);
  assert.equal(demo.summary.previous7.visits, answer.totais.ultimos14.visitas - answer.totais.ultimos7.visitas);
  assert.equal(demo.summary.trend.direction, trendOf(answer.totais.ultimos7.visitas, demo.summary.previous7.visits).direction);
  assert.deepEqual(demo.summary.newsletter, { confirmed: answer.newsletter.confirmados, waiting: 4, new7: 6 });
  assert.ok(demo.breakdowns.sections.length && demo.breakdowns.entries.length && demo.breakdowns.sources.list.length && demo.breakdowns.countries.list.length);
  assert.deepEqual([plain.status, plain.site, plain.summary, plain.series], [null, null, null, []], 'no setting: a calm empty state, no error');
  assert.equal(audienceView({ config, dir, project: 'plain' }).projects.length, 1);
  assert.deepEqual([trendOf(110, 100).direction, trendOf(104, 100).direction, trendOf(80, 100).direction, trendOf(5, 0).direction, trendOf(null, 3).direction], ['up', 'flat', 'down', 'up', null]);
  const text = JSON.stringify(view);
  assert.ok(!text.includes(KEY) && !text.includes(base) && !/"(url|token)"/.test(text), 'never the address nor the key');
});

test("the redacted copy of the settings masks the key, also pasted into the address", () => {
  const red = redactConfig({ projects: { demo: { audience: { url: `https://example.org/api/stats/${KEY}`, token: KEY, site: 'https://example.org' } } } });
  assert.deepEqual(red.projects.demo.audience, { url: 'https://example.org/api/stats/[secret]', token: '[secret]', site: 'https://example.org' });
  const plain = redactConfig({ repository: 'https://github.com/someone/demo.git', url: 'https://example.org/a-long-folder-name-with-no-digits-at-all/x' });
  assert.equal(plain.repository, 'https://github.com/someone/demo.git');
  assert.equal(plain.url, 'https://example.org/a-long-folder-name-with-no-digits-at-all/x');
});

// ---------- The server, on a copy of the app with its own settings ----------

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer().once('error', reject).listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

test('the server: fetches a made-up endpoint, answers /api/audience, and the key appears nowhere outside the settings', { timeout: 120_000 }, async () => {
  const app = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-audience-app-'));
  const data = path.join(app, 'records');
  let child = null;
  let said = '';
  try {
    for (const part of ['src', 'agents', 'ui']) cpSync(path.join(root, part), path.join(app, part), { recursive: true });
    cpSync(path.join(root, 'package.json'), path.join(app, 'package.json'));
    mkdirSync(path.join(app, 'config'), { recursive: true });
    const port = await freePort();
    const settings = {
      owner: 'Ana', language: 'en', port, quick_model: false, backup_dir: path.join(app, 'redacted-backup'),
      projects: {
        demo: { name: 'Demo', audience: { url: base, token: KEY, site: 'https://example.org' } },
        broken: { name: 'Broken', audience: { url: `${base}-gone`, token: KEY } },
        plain: { name: 'Plain' },
      },
    };
    writeFileSync(path.join(app, 'config', 'chiefmate.json'), JSON.stringify(settings, null, 2));
    mode = 'ok';
    today = '2026-12-05';
    const env = {
      ...process.env, CHIEFMATE_DATA: data, CHIEFMATE_PORT: String(port), CHIEFMATE_SMOKE: '1', CHIEFMATE_CLAUDE: path.join(app, 'no-claude.exe'),
      GH_CONFIG_DIR: path.join(app, 'no-gh'), GH_TOKEN: '', GITHUB_TOKEN: '', CHIEFMATE_RUN: '', CHIEFMATE_STEP: '', CHIEFMATE_MANAGER: '', CHIEFMATE_SESSION: '',
    };
    child = spawn(process.execPath, [path.join(app, 'src', 'cli.mjs'), 'server'], { cwd: app, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    child.stdout.on('data', d => (said += d));
    child.stderr.on('data', d => (said += d));
    const url = `http://127.0.0.1:${port}`;
    for (let i = 0; ; i++) {
      if (await fetch(`${url}/api/health`).then(r => r.ok, () => false)) break;
      assert.ok(i < 150 && child.exitCode === null, `the server did not start: ${said.slice(-2000)}`);
      await new Promise(r => setTimeout(r, 200));
    }
    const post = (route, body) => fetch(url + route, { method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1' }, body: JSON.stringify(body) });
    // the refresh needs no owner's key (the crew's command line asks it too); the project is checked
    const refreshed = await post('/api/audience/refresh', { project: 'demo' });
    assert.equal(refreshed.status, 200, await refreshed.clone().text());
    const fresh = await refreshed.json();
    assert.deepEqual([fresh.id, fresh.status.ok, fresh.series.length], ['demo', true, 14]);
    const failed = await (await post('/api/audience/refresh', { project: 'broken' })).json();
    assert.deepEqual([failed.status.ok, failed.status.error, failed.status.message], [false, 'not_found', 'Key refused or wrong address (404).']);
    assert.equal((await post('/api/audience/refresh', { project: 'demo' })).status, 429, 'at most once a minute');
    assert.equal((await post('/api/audience/refresh', { project: 'nope' })).status, 404);
    assert.equal((await post('/api/audience/refresh', { project: 'plain' })).status, 400);
    assert.equal((await post('/api/audience/refresh', {})).status, 404);
    // the view: same-origin only, never cached
    const got = await fetch(`${url}/api/audience`);
    assert.equal(got.headers.get('cache-control'), 'no-store');
    const view = await got.json();
    assert.deepEqual(view.projects.map(p => p.id), ['demo', 'broken', 'plain']);
    const demo = view.projects[0];
    assert.ok(demo.summary.last7.visits > 0 && demo.summary.trend.direction && demo.breakdowns.sections.length);
    assert.equal((await fetch(`${url}/api/audience`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    assert.equal((await fetch(`${url}/api/audience?project=nope`)).status, 404);
    assert.equal((await fetch(`${url}/api/audience?project=plain`).then(r => r.json())).projects[0].configured, false);
    // the key and the full address: nowhere but the settings
    const state = await (await fetch(`${url}/api/state`)).text();
    const project = await (await fetch(`${url}/api/project/demo`)).text();
    const context = await (await fetch(`${url}/api/project/demo/context`)).text();
    for (const [where, text] of [['the state', state], ['the project page', project], ['the project context', context], ['/api/audience', JSON.stringify(view)], ['the refresh', JSON.stringify([fresh, failed])], ['the logs', said], ['data/', allText(data)], ['the redacted copy', allText(settings.backup_dir)]]) {
      assert.ok(!text.includes(KEY), `the key is in ${where}`);
      assert.ok(!text.includes(`${base}/`), `the full address is in ${where}`);
    }
    assert.ok(existsSync(path.join(data, 'audience', 'demo.jsonl')) && existsSync(path.join(data, 'audience', 'demo.latest.json')), 'the history kept');
    assert.ok(asked.every(a => a.method === 'GET'), 'only GETs to the endpoint');
  } finally {
    if (child && child.exitCode === null) {
      child.kill();
      await new Promise(r => child.once('exit', r));
    }
    try {
      rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch (error) {
      // On Windows, a command the server started (git, gh) may still run in the folder after the server is gone and
      // keep it locked: what the test checks is above, and the folder is left in the system's temporary folder.
      if (!['EPERM', 'EBUSY'].includes(error.code)) throw error;
    }
  }
});

test('optional game and PDF metrics keep distinct periods, zeroes and missing days', () => {
  const raw = { formato: 1, hoje: '2026-12-07',
    dias: Array.from({ length: 7 }, (_, i) => ({ dia: `2026-12-0${i + 1}`, comecos: i, terminos: 0, downloads: 1 })),
    jogosPorTipo: [{ tipo: 'Sample', comecos: 8, terminos: 3 }, { tipo: 'name@example.org', comecos: 25 }],
    paginas: [{ caminho: '/page?source=test', downloads: 3 }, { caminho: '/missing', downloads: -1 }],
    downloadsForaDoSite: 2 };
  const x = normalizeAudience(raw).activity;
  assert.deepEqual([x.started, x.finished, x.downloads, x.outside], [21, 0, 7, 2]);
  assert.deepEqual(x.games, [{ name: 'Sample', started: 8, finished: 3 }]);
  assert.deepEqual(x.pages, [{ path: '/page', downloads: 3 }]);
  assert.equal(normalizeAudience({ formato: 1 }).activity, null);
  raw.dias.pop();
  raw.totais = { ultimos7: { downloads: 15 } };
  const missing = normalizeAudience(raw).activity;
  assert.deepEqual([missing.started, missing.finished, missing.downloads], [null, null, 15]);
});
