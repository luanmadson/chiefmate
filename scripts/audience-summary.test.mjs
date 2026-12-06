// Tests of the audience's readout for the crew and the portfolio routine (src/audience.mjs, "audience" in src/cli.mjs):
// the aggregated summary (windows, trend, weeks, sections, coverage, the cross-project comparison), its file, the API's
// comparison, and the command's output shape, each also run twice on the same data. Everything is made up, in its own
// data folder (CHIEFMATE_DATA when given, else a temporary one); the endpoint is a stand-in on this computer.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sampleAudienceAnswer } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-audience-summary-'));
const temp = process.env.CHIEFMATE_DATA;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { audienceSummary, audienceView, compareProjects, exportRows, keepAnswer, normalizeAudience, writeStatus, writeSummary } = await import('../src/audience.mjs');

const KEY = 'c2b7e49a1d3f5a6b8c0d2e4f6a8b0c1d3e5f7a9b1c3d5e7f9a0b2c4d6e8f0a1b';
const dir = path.join(temp, 'audience');
const SETTING = { url: 'http://127.0.0.1:9/api/stats', token: KEY };
const config = {
  projects: {
    alfa: { name: 'Project Alfa', audience: SETTING },
    beta: { name: 'Project Beta', audience: SETTING },
    gama: { name: 'Project Gama', audience: SETTING },
    delta: { name: 'Project Delta' },
  },
};
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A project's history written as is: one line per day, from `value(i)` for the days not in `skip`. */
function history(id, { first, last, value, skip = [] }) {
  const lines = [];
  for (let day = first, i = 0; day <= last; day = addDays(day, 1), i++) {
    if (!skip.includes(day)) lines.push(JSON.stringify({ type: 'day', date: day, visits: value(i), pages: value(i) * 2 }));
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.jsonl`), `${lines.join('\n')}\n`);
}

before(() => {
  rmSync(dir, { recursive: true, force: true });
  // alfa: 35 days, visits 1..35 (the sums below are worked out by hand)
  history('alfa', { first: '2026-11-01', last: '2026-12-05', value: i => i + 1 });
  // beta: 17 days of a flat 10, two days missing in the last week
  history('beta', { first: '2026-11-19', last: '2026-12-05', value: () => 10, skip: ['2026-12-01', '2026-12-02'] });
  writeStatus('alfa', { at: '2026-12-05T20:00:00.000Z', ok: true, error: null, okAt: '2026-12-05T20:00:00.000Z', failures: 0, next: '2026-12-05T23:00:00.000Z' }, { dir });
  writeStatus('beta', { at: '2026-12-05T20:10:00.000Z', ok: false, error: 'timeout', okAt: '2026-12-04T20:10:00.000Z', failures: 1, next: '2026-12-05T20:40:00.000Z' }, { dir });
});
after(() => {
  if (own) rmSync(temp, { recursive: true, force: true });
});

test('the summary works out the windows, the trend, the weeks and the coverage from the daily series', () => {
  const alfa = audienceSummary({ config, dir }).projects.find(p => p.id === 'alfa');
  assert.equal(alfa.asOf, '2026-12-05');
  assert.deepEqual(alfa.visits, { last7: 224, last14: 399, last28: 602, previous7: 175 });
  assert.deepEqual(alfa.pages, { last7: 448, last14: 798, last28: 1204, previous7: 350 });
  assert.deepEqual(alfa.trend, { change: 0.28, direction: 'up' });
  assert.deepEqual(alfa.weeks.map(w => w.visits), [77, 126, 175, 224]);
  assert.deepEqual(alfa.weeks.at(-1), { from: '2026-11-29', to: '2026-12-05', visits: 224, pages: 448, days: 7 });
  assert.deepEqual(alfa.coverage, { since: '2026-11-01', until: '2026-12-05', days: 35, missing: 0, missingDays: [] });
  assert.deepEqual(alfa.status, { ok: true, error: null, at: '2026-12-05T20:00:00.000Z', okAt: '2026-12-05T20:00:00.000Z' });
  assert.equal(alfa.newsletter, null);
  assert.deepEqual(alfa.sections, []);
});

test('a window that lacks a day is null, never a partial sum, and the coverage names the missing days', () => {
  const beta = audienceSummary({ config, dir }).projects.find(p => p.id === 'beta');
  assert.equal(beta.visits.last7, null);
  assert.equal(beta.visits.last28, null);
  assert.equal(beta.visits.previous7, 70);
  assert.deepEqual(beta.trend, { change: null, direction: null });
  assert.deepEqual(beta.coverage, { since: '2026-11-19', until: '2026-12-05', days: 15, missing: 2, missingDays: ['2026-12-01', '2026-12-02'] });
  assert.equal(beta.weeks.at(-1).visits, null);
  assert.equal(beta.weeks.at(-1).days, 5);
  assert.deepEqual(beta.status, { ok: false, error: 'timeout', at: '2026-12-05T20:10:00.000Z', okAt: '2026-12-04T20:10:00.000Z' });
});

test('a project with the setting and no history is listed with empty numbers; one without the setting is left out', () => {
  const summary = audienceSummary({ config, dir });
  assert.deepEqual(summary.projects.map(p => p.id), ['alfa', 'beta', 'gama']);
  const gama = summary.projects.find(p => p.id === 'gama');
  assert.equal(gama.asOf, null);
  assert.deepEqual(gama.visits, { last7: null, last14: null, last28: null, previous7: null });
  assert.deepEqual(gama.weeks, []);
  assert.equal(gama.coverage.since, null);
  assert.equal(summary.updatedAt, '2026-12-05T20:10:00.000Z');
});

test('the comparison gives each counted project its share of the visits, its ranks and the total', () => {
  const { comparison } = audienceSummary({ config, dir });
  // beta has no 7-day number, gama no history: only alfa is counted
  assert.deepEqual(comparison.projects.map(p => p.id), ['alfa']);
  assert.deepEqual(comparison.projects[0], { id: 'alfa', name: 'Project Alfa', visits7: 224, share: 1, change: 0.28, direction: 'up', visitsRank: 1, trendRank: 1 });
  assert.deepEqual(comparison.total, { visits7: 224, previous7: 175, change: 0.28, direction: 'up' });
  const row = (id, visits7, previous7) => ({ id, name: id, visits: { last7: visits7, previous7 }, trend: { change: previous7 ? Math.round(((visits7 - previous7) / previous7) * 1000) / 1000 : null } });
  const three = compareProjects([row('a', 100, 200), row('b', 300, 150), row('c', 100, null)]);
  assert.deepEqual(three.projects.map(p => [p.id, p.share, p.visitsRank, p.trendRank]), [['b', 0.6, 1, 1], ['a', 0.2, 2, 2], ['c', 0.2, 3, null]]);
  assert.deepEqual(three.total, { visits7: 500, previous7: null, change: null, direction: null });
  assert.deepEqual(compareProjects([]), { total: { visits7: null, previous7: null, change: null, direction: null }, projects: [] });
});

test('the summary of a fetched answer matches what the panel shows, with the sections and the newsletter', () => {
  const answer = normalizeAudience(sampleAudienceAnswer({ today: '2026-12-05', base: 50, seed: 3, trend: 0.1 }));
  keepAnswer('gama', answer, { dir, at: '2026-12-05T21:00:00.000Z' });
  const gama = audienceSummary({ config, dir }).projects.find(p => p.id === 'gama');
  const view = audienceView({ config, dir }).projects.find(p => p.id === 'gama');
  assert.equal(gama.visits.last7, view.summary.last7.visits);
  assert.equal(gama.visits.last14, view.summary.last14.visits);
  assert.equal(gama.visits.previous7, view.summary.previous7.visits);
  assert.deepEqual(gama.trend, view.summary.trend);
  assert.equal(gama.visits.last28, null); // the answer holds 14 days: not enough for 28
  assert.deepEqual(gama.newsletter, view.summary.newsletter);
  assert.deepEqual(gama.sections.map(s => s.id), ['guias', 'ferramentas', 'novidades', 'sobre']);
  assert.deepEqual(Object.keys(gama.sections[0]), ['id', 'name', 'pages7', 'previous7', 'change', 'direction', 'entries7']);
  assert.ok(gama.sections[0].pages7 >= gama.sections[1].pages7);
  rmSync(path.join(dir, 'gama.jsonl'));
  rmSync(path.join(dir, 'gama.latest.json'));
});

test('the API view carries the comparison of the projects with the setting, whichever project is asked for', () => {
  const all = audienceView({ config, dir });
  assert.deepEqual(Object.keys(all), ['format', 'every', 'projects', 'comparison']);
  assert.deepEqual(all.comparison, audienceSummary({ config, dir }).comparison);
  const one = audienceView({ config, dir, project: 'beta' });
  assert.deepEqual(one.projects.map(p => p.id), ['beta']);
  assert.deepEqual(one.comparison, all.comparison);
  const text = JSON.stringify(all);
  assert.ok(!text.includes(KEY) && !text.includes('127.0.0.1:9'));
});

test('the summary file is written once, changes only with the data, and holds no key nor address', () => {
  const file = path.join(dir, 'summary.json');
  rmSync(file, { force: true });
  assert.equal(writeSummary({ config, dir }), true);
  const first = readFileSync(file, 'utf8');
  assert.equal(writeSummary({ config, dir }), false); // the same data twice: nothing changes
  assert.equal(readFileSync(file, 'utf8'), first);
  const parsed = JSON.parse(first);
  assert.deepEqual(Object.keys(parsed), ['format', 'updatedAt', 'projects', 'comparison']);
  assert.equal(parsed.format, 1);
  assert.deepEqual(Object.keys(parsed.projects[0]), ['id', 'name', 'status', 'asOf', 'visits', 'pages', 'trend', 'weeks', 'newsletter', 'sections', 'coverage']);
  assert.ok(!first.includes(KEY) && !first.includes('127.0.0.1'));
  writeStatus('beta', { at: '2026-12-05T21:30:00.000Z', ok: true, error: null, okAt: '2026-12-05T21:30:00.000Z', failures: 0, next: '2026-12-06T00:30:00.000Z' }, { dir });
  assert.equal(writeSummary({ config, dir }), true); // a new status changes it
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).updatedAt, '2026-12-05T21:30:00.000Z');
  // no setting anywhere: no file is made
  const empty = path.join(temp, 'audience-empty');
  assert.equal(writeSummary({ config: { projects: { delta: {} } }, dir: empty }), false);
  assert.equal(existsSync(path.join(empty, 'summary.json')), false);
  writeStatus('beta', { at: '2026-12-05T20:10:00.000Z', ok: false, error: 'timeout', okAt: '2026-12-04T20:10:00.000Z', failures: 1, next: '2026-12-05T20:40:00.000Z' }, { dir });
});

test('the export gives the daily rows, cut at the same date for every project', () => {
  const all = exportRows({ config, dir });
  assert.equal(all.length, 35 + 15);
  assert.deepEqual(all[0], { project: 'alfa', date: '2026-11-01', visits: 1, pages: 2 });
  const two = exportRows({ config, dir, days: 2 });
  assert.deepEqual(two.map(r => `${r.project} ${r.date}`), ['alfa 2026-12-04', 'alfa 2026-12-05', 'beta 2026-12-04', 'beta 2026-12-05']);
  assert.deepEqual(exportRows({ config, dir, project: 'beta', days: 1 }).map(r => r.project), ['beta']);
  assert.deepEqual(exportRows({ config: { projects: {} }, dir }), []);
});

// ---------- The command, in a copy of the app with its own settings and data ----------

let app;
let settings;
let endpoint;
let base;
let port;
const answered = [];
const free = () => new Promise(resolve => {
  const server = net.createServer();
  server.listen(0, '127.0.0.1', () => {
    const { port: p } = server.address();
    server.close(() => resolve(p));
  });
});
/** The command with no run of the crew and a free port with nobody on it: it never touches a real board. */
const cli = (...args) => {
  const env = { ...process.env, CHIEFMATE_DATA: path.join(temp, 'cli-data'), CHIEFMATE_PORT: String(port) };
  delete env.CHIEFMATE_RUN;
  delete env.CHIEFMATE_STEP;
  delete env.CHIEFMATE_MANAGER;
  const r = spawnSync(process.execPath, [path.join(app, 'src', 'cli.mjs'), ...args], { env, encoding: 'utf8', timeout: 60_000 });
  return { out: r.stdout, err: r.stderr, code: r.status };
};
/** The same, without blocking this process: the made-up endpoint answers from here. */
const cliAsync = (...args) => new Promise(resolve => {
  const env = { ...process.env, CHIEFMATE_DATA: path.join(temp, 'cli-data'), CHIEFMATE_PORT: String(port) };
  delete env.CHIEFMATE_RUN;
  delete env.CHIEFMATE_STEP;
  delete env.CHIEFMATE_MANAGER;
  const child = spawn(process.execPath, [path.join(app, 'src', 'cli.mjs'), ...args], { env });
  let out = '';
  let err = '';
  child.stdout.on('data', c => (out += c));
  child.stderr.on('data', c => (err += c));
  child.on('close', code => resolve({ out, err, code }));
});
const cliDir = () => path.join(temp, 'cli-data', 'audience');

test('the command reads the history: list, show, export (text, CSV, JSON) and the aggregates, twice the same', async t => {
  app = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-audience-app-'));
  for (const d of ['src', 'agents', 'ui']) cpSync(path.join(root, d), path.join(app, d), { recursive: true });
  cpSync(path.join(root, 'package.json'), path.join(app, 'package.json'));
  mkdirSync(path.join(app, 'config'));
  settings = JSON.parse(readFileSync(path.join(root, 'config', 'example.json'), 'utf8'));
  endpoint = http.createServer((req, res) => {
    answered.push(req.url);
    if (req.url !== `/api/stats/${KEY}`) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(sampleAudienceAnswer({ today: '2026-12-05', base: 30, seed: 2 })));
  });
  await new Promise(resolve => endpoint.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${endpoint.address().port}/api/stats`;
  port = await free();
  settings.projects = {
    alfa: { name: 'Project Alfa', audience: { url: base, token: KEY } },
    beta: { name: 'Project Beta', audience: { url: base, token: KEY } },
    delta: { name: 'Project Delta' },
  };
  writeFileSync(path.join(app, 'config', 'chiefmate.json'), JSON.stringify(settings));
  rmSync(path.join(temp, 'cli-data'), { recursive: true, force: true });
  cpSync(dir, cliDir(), { recursive: true });
  rmSync(path.join(cliDir(), 'summary.json'), { force: true });
  rmSync(path.join(cliDir(), 'gama.jsonl'), { force: true });

  await t.test('audience: one row per project with the setting, the others left out', () => {
    for (const round of [1, 2]) {
      const { out, code } = cli('audience');
      assert.equal(code, 0, `round ${round}`);
      const lines = out.trim().split('\n');
      assert.match(lines[0], /^project\s+7 days\s+14 days\s+trend\s+share\s+newsletter\s+last fetch\s+status$/);
      assert.equal(lines.length, 3);
      assert.match(lines[1], /^alfa\s+224\s+399\s+up \+28%\s+100%\s+-\s/);
      assert.match(lines[2], /^beta\s+-\s+/);
      assert.match(lines[2], /failed: Timeout/);
      assert.ok(!out.includes('delta') && !out.includes(KEY) && !out.includes('127.0.0.1'));
      if (round === 1) assert.equal(out, cli('audience').out);
    }
  });

  await t.test('audience --json: the aggregates, in the summary file\'s own shape', () => {
    const a = JSON.parse(cli('audience', '--json').out);
    const b = JSON.parse(cli('audience', '--json').out);
    assert.deepEqual(a, b);
    assert.deepEqual(a, audienceSummary({ config: { projects: settings.projects }, dir: cliDir() }));
    assert.deepEqual(Object.keys(a), ['format', 'updatedAt', 'projects', 'comparison']);
    assert.deepEqual(a.projects.map(p => p.id), ['alfa', 'beta']);
  });

  await t.test('audience show: the series, the sections and the figures; --json too', () => {
    const { out, code } = cli('audience', 'show', 'alfa', '--days', '3');
    assert.equal(code, 0);
    assert.match(out, /^Project Alfa \[alfa\]/);
    assert.match(out, /7 days: 224 visits, 448 pages; the 7 before: 175 visits; trend up \+28%/);
    assert.match(out, /weeks: 77 > 126 > 175 > 224/);
    assert.match(out, /Daily series \(the last 3 days\):\n\s*date\s+visits\s+pages\n2026-12-03\s+33\s+66\n2026-12-04\s+34\s+68\n2026-12-05\s+35\s+70/);
    const json = JSON.parse(cli('audience', 'show', 'alfa', '--days', '3', '--json').out);
    assert.deepEqual(Object.keys(json), ['project', 'series', 'breakdowns']);
    assert.equal(json.series.length, 3);
    assert.equal(json.project.id, 'alfa');
    assert.equal(cli('audience', 'show', 'delta').code, 1);
    assert.match(cli('audience', 'show', 'delta').err, /no audience setting/);
    assert.match(cli('audience', 'show', 'nobody').err, /Project not found/);
    assert.match(cli('audience', 'show').err, /Use: node src\/cli\.mjs audience show/);
  });

  await t.test('audience export: CSV, JSON and text rows, --days and --project', () => {
    const csv = cli('audience', 'export', '--csv', '--days', '2').out.trim().split('\n');
    assert.deepEqual(csv, ['project,date,visits,pages', 'alfa,2026-12-04,34,68', 'alfa,2026-12-05,35,70', 'beta,2026-12-04,10,20', 'beta,2026-12-05,10,20']);
    assert.equal(cli('audience', 'export', '--csv', '--days', '2').out.trim().split('\n').join('|'), csv.join('|'));
    const json = JSON.parse(cli('audience', 'export', '--json', '--days', '1', '--project', 'alfa').out);
    assert.deepEqual(json, { format: 1, days: 1, rows: [{ project: 'alfa', date: '2026-12-05', visits: 35, pages: 70 }] });
    assert.equal(JSON.parse(cli('audience', 'export', '--json').out).rows.length, 50);
    assert.match(cli('audience', 'export', '--days', '2').out, /^project\s+date\s+visits\s+pages\n/);
    assert.match(cli('audience', 'export', '--days', '0').err, /--days takes a whole number/);
    assert.match(cli('audience', 'frobnicate').err, /Use: node src\/cli\.mjs audience/);
  });

  await t.test('audience refresh: fetches through the command when no server runs, writes the summary, and waits a minute', async () => {
    const first = await cliAsync('audience', 'refresh', 'beta');
    assert.equal(first.code, 0, first.err);
    assert.equal(first.out.trim(), 'beta: refreshed');
    assert.deepEqual(answered, [`/api/stats/${KEY}`]);
    const file = path.join(cliDir(), 'summary.json');
    assert.ok(existsSync(file));
    const summary = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(summary.projects.find(p => p.id === 'beta').status.ok, true);
    assert.ok(!readFileSync(file, 'utf8').includes(KEY));
    // twice in a minute: refused, nothing fetched again, the file as it was
    const before = readFileSync(file, 'utf8');
    const again = await cliAsync('audience', 'refresh', 'beta');
    assert.equal(again.code, 1);
    assert.match(again.out, /beta: Refreshed less than a minute ago/);
    assert.equal(answered.length, 1);
    assert.equal(readFileSync(file, 'utf8'), before);
    assert.match(cli('audience', 'refresh', 'nobody').err, /Project not found/);
    assert.match(cli('audience', 'refresh', 'delta').err, /no audience setting/);
  });

  await t.test('no real board is written: the data is the temporary folder\'s and nothing listened on the port', () => {
    assert.ok(!existsSync(path.join(app, 'data')));
    assert.ok(existsSync(path.join(temp, 'cli-data', 'audience')));
  });
});

after(() => {
  endpoint?.closeAllConnections?.();
  endpoint?.close();
  if (app) rmSync(app, { recursive: true, force: true });
});
