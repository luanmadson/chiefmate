import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { BROWSERS, launch, newPage, sleep } from './phone-keyboard/cdp.mjs';
import { activeWork, activityTitle, advance, completions, projectActivity, readUpdates, sessionKind, shortActivity, sidebarProjects, turnGroups, watchLine } from '../ui/sidebar.js';

const time = i => new Date(Date.UTC(2026, 0, 1, 12, 0, i)).toISOString();
const project = { id: 'shop', name: 'Shop', needs: { items: [] } };
const session = (id, phase, lastTurn) => ({ project: 'shop', mode: 'app', status: 'open', id, phase, lastTurn });
const run = (id, status, n) => ({ project: 'shop', id, status, ended: time(n) });
function state(n, open = [], history = []) {
  return { now: time(n), projects: [project], pulse: { projects: [project] }, running: [], queue: [], sessions: { open }, history };
}

test('the settings order survives the pulse changing order, including ungrouped projects', () => {
  const s = state(0);
  const p = (id, at) => ({ id, section: { id: 'team', name: 'Team', index: 0, at } });
  s.projects.push({ id: 'market' }, p('news', 1), p('ideas', 0), { id: 'past', standing: 'retired' });
  s.pulse.projects = [...s.projects].reverse();
  const ids = () => sidebarProjects(s).map(g => g.projects.map(x => x.id));
  assert.deepEqual(ids(), [['shop', 'market'], ['ideas', 'news']]);
  s.pulse.projects.reverse();
  assert.deepEqual(ids(), [['shop', 'market'], ['ideas', 'news']]);
});

test('a project with an owner turn and a working turn still has an active agent', () => {
  const s = state(1, [session('x', 'waiting'), session('y', 'working')]);
  const count = () => projectActivity(s, project).counts;
  assert.deepEqual(count(), { owner: 1, active: 1 });
  s.sessions.open.reverse();
  assert.deepEqual(count(), { owner: 1, active: 1 });
  s.sessions.open.push(session('z', 'working'));
  s.running.push({ project: 'shop', agent: 'writer' }, { project: 'other', agent: 'editor' });
  assert.deepEqual(count(), { active: 3, owner: 1 });
  s.running[0].needsYou = 1;
  assert.deepEqual(count(), { active: 2, owner: 2 });
});

test('the activity shortcut counts every working turn but names each active project once', () => {
  const tasks = [{ project: 'shop', agent: 'writer' }, { project: 'other', needsYou: 1 }];
  const sessions = [session('a', 'working'), session('b', 'permission'), { ...session('c', 'working'), project: 'market' }];
  assert.deepEqual(activeWork(tasks, sessions), { count: 3, projects: ['shop', 'market'] });
  assert.deepEqual(activeWork([], [session('a', 'waiting')]), { count: 0, projects: [] });
});

test('a pause, a permission, an external window and a waiting tool are not working agents', () => {
  const s = state(1, [
    session('a', 'paused'), session('b', 'permission'), { ...session('c', 'working'), turn: { waiting: {} } },
    { ...session('d', 'working'), mode: 'window' }, { ...session('e', 'waiting'), status: 'login' },
    { ...session('f', 'waiting'), status: 'ended' }, { ...session('g', 'waiting'), status: 'starting' },
  ]);
  s.queue = [{ project: 'shop', waitsAfter: [{}] }, { project: 'shop', accountHold: {} }, { project: 'shop' }];
  const a = projectActivity(s, project);
  assert.deepEqual(a.counts, { paused: 1, permission: 1, waiting: 1, window: 1, login: 1, opening: 1 });
  assert.equal(a.held, 2);
  assert.equal(a.queue.length, 3);
});

test('Now, a project and its sidebar count working turns and running steps together', () => {
  const s = state(2, [
    { ...session('a', 'working'), subject: 'Inventory' },
    { ...session('b', 'waiting'), subject: 'Returns' },
    session('c', 'permission'), session('d', 'paused'),
    { ...session('e', 'working'), turn: { waiting: { since: time(1) } } },
  ]);
  s.running = [{ project: 'shop', agent: 'writer', title: 'Price list' }, { project: 'shop', agent: null }];
  s.queue = [{ project: 'shop', waitsAfter: [{ run: 'orders' }] }];
  const a = projectActivity(s, project);
  assert.equal(activeWork(s.running, s.sessions.open).count, 2);
  assert.equal(a.counts.active, 2);
  assert.equal(activityTitle(a, text => text), 'Price list · Inventory');
  assert.deepEqual(shortActivity(project, a, text => text).map(([kind]) => kind),
    ['active', 'active', 'permission', 'owner', 'queued', 'other', 'other', 'other']);
  const compact = watchLine(shortActivity(project, a, text => text), a);
  assert.deepEqual(compact.slice(0, 2).map(x => x[0]), ['active', 'active']);
  assert.deepEqual(compact.slice(2), [['permission', '1', 'warn'], ['owner', '1', 'flag'], ['extra', '+4']]);
  assert.equal(sessionKind(s.sessions.open[4]), 'waiting');
  s.sessions.open[0].phase = 'waiting';
  assert.equal(activeWork([], s.sessions.open).count, 0);
});

test('Today keeps a paused or interrupted step out of the working group, even with an agent attached', () => {
  const runs = [
    { id: 'working', steps: [{ status: 'running' }] }, { id: 'warmup' },
    { id: 'paused', status: 'paused', agent: 'writer' }, { id: 'owner', needsYou: 1, agent: 'writer' },
  ];
  const sessions = [
    session('owner', 'waiting'), session('active', 'working'), session('permission', 'permission'),
    { ...session('closed', 'working'), status: 'ended' }, { ...session('starting', 'working'), status: 'starting' },
  ];
  const { working, opening, waiting } = turnGroups(runs, sessions);
  const ids = list => list.map(x => (x.run ?? x.session).id);
  assert.deepEqual(ids(working), ['working', 'active']);
  assert.deepEqual(ids(opening), ['warmup', 'starting']);
  assert.deepEqual(waiting.map(x => x.kind), ['paused', 'owner', 'owner', 'permission']);
  assert.equal(working.length, activeWork(runs, sessions).count);
});

test('the first snapshot is quiet, a new result persists through reloads, a read result stays read', () => {
  const old = run('a', 'done', 1);
  const first = advance(null, state(2, [], [old]));
  assert.deepEqual(first.arrived, []);
  const now = run('b', 'done', 3);
  const second = advance(first.value, state(4, [], [old, now]));
  assert.deepEqual(second.arrived.map(e => e.id), ['b']);
  const again = advance(JSON.parse(JSON.stringify(second.value)), state(5, [], [old, now]));
  assert.equal(again.value.pending.length, 1);
  assert.deepEqual(again.arrived, []);
  const read = readUpdates(again.value, new Set(again.value.keys));
  assert.deepEqual(advance(read, state(6, [], [old, now])).value.pending, []);
  assert.equal(advance(read, state(2, [], [old])).value, read);
});

test('simultaneous results stay independent and never expose task text or assistant replies to storage', () => {
  const start = advance(null, state(1)).value;
  const reply = session('d', 'waiting', { at: time(2), ok: true });
  reply.said = 'private';
  const fresh = state(4, [reply, session('e', 'working')], [
    { ...run('a', 'done', 3), pullRequest: 'private', title: 'private' }, run('b', 'failed', 3), run('c', 'done', 3),
  ]);
  const { value, arrived } = advance(start, fresh);
  assert.deepEqual(arrived.map(e => e.kind), ['delivery', 'failed', 'done', 'reply']);
  assert.doesNotMatch(JSON.stringify(value), /private/);
  assert.deepEqual(projectActivity(fresh, project).counts, { owner: 1, active: 1 });
  const partlyRead = readUpdates(value, new Set([value.keys[0]]));
  assert.deepEqual(partlyRead.pending.map(e => e.id).sort(), ['b', 'c', 'd']);
  reply.lastTurn.at = time(5);
  const later = advance(partlyRead, { ...fresh, now: time(6) });
  assert.equal(later.arrived.length, 1);
  assert.equal(later.value.pending.filter(e => e.id === 'd').length, 1);
  assert.equal(later.value.pending[0].at, time(5));
});

test('no false finish on a step, automatic pause, lost connection or archived project', () => {
  const failed = { ok: false, at: time(2) };
  const s = state(3, [session('a', 'paused', failed), session('b', 'working', failed)], [run('z', 'paused', 2)]);
  assert.deepEqual(completions(s), []);
  s.sessions.open[0].phase = 'waiting';
  assert.equal(completions(s)[0].kind, 'check');
  s.sessions.open[1].lastTurn = { at: time(3), ok: true };
  const first = advance(null, state(0)).value;
  const next = advance(first, s);
  assert.equal(next.arrived.length, 2);
  assert.deepEqual(advance(next.value, s).arrived, []);
  const asleep = state(10);
  asleep.pulse.projects = [{ ...project, standing: 'hibernated' }];
  assert.deepEqual(advance(next.value, asleep).value.pending, []);
});

// Render the actual sidebar markup and styles with a small, self-contained data set.
test('desktop controls do not overlap and an update links to the right conversation', {
  skip: BROWSERS.some(existsSync) ? false : 'no Edge or Chrome here',
}, async t => {
  const read = name => readFileSync(new URL('../ui/' + name, import.meta.url), 'utf8');
  const nav = read('index.html').match(/<nav class="nav"[\s\S]*?<\/nav>/)[0];
  const sheet = read('index.html').match(/<dialog [^>]*id="project-activity"[\s\S]*?<\/dialog>/)[0];
  const pageHtml = `<!doctype html><html class="assistant-view"><link rel="stylesheet" href="/style.css">
    <body><div class="app">${nav}<aside id="sidebar-detail" hidden></aside>${sheet}
      <button data-activity="shop" id="one"></button><button data-activity="" id="all"></button></div>
    <script type="module">
      import { Sidebar } from '/sidebar.js';
      import { fill } from '/i18n.js';
      const labels = await (await fetch('/pt-BR.json')).json();
      const t = (s, v) => fill(labels[s] ?? s, v);
      const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
      window.sidebar = new Sidebar({ t, esc, projectTile: () => '<span class="tile">AP</span>',
        projectHash: id => '#project/' + id, sessionHash: s => '#session/' + s.id, toolName: () => 'Codex',
        shortDate: s => s, agentName: id => id });
      document.querySelector('#nav-work').textContent = '1 em execução · 2 na fila';
    </script>`;
  const server = createServer((req, res) => {
    const files = ['/style.css', '/sidebar.js', '/tabs.js', '/sections.js', '/marks.js', '/i18n.js', '/assistant.js', '/pt-BR.json'];
    if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pageHtml);
    if (!files.includes(req.url)) return res.writeHead(404).end();
    res.setHeader('content-type', req.url.endsWith('.css') ? 'text/css' : req.url.endsWith('.js') ? 'text/javascript' : 'application/json');
    res.end(read(req.url.endsWith('.json') ? 'locales/pt-BR.json' : req.url.slice(1)));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const chrome = await launch({ profile: path.join(os.tmpdir(), 'chiefmate-sidebar-' + process.pid) });
  t.after(() => chrome.close());
  const page = await newPage(chrome.cdp);
  const size = width => page.send('Emulation.setDeviceMetricsOverride', { width, height: 768, deviceScaleFactor: 1, mobile: false });
  const motion = value => page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] });
  await motion('no-preference');
  await size(1366);
  await page.send('Page.navigate', { url: 'http://127.0.0.1:' + server.address().port + '/' });
  for (let i = 0; i < 100 && !await page.eval('!!window.sidebar').catch(() => false); i++) await sleep(100);
  const draw = s => page.eval('window.sidebar.draw(' + JSON.stringify(s) + ', null)');
  const sample = state(1, [session('a', 'working'), session('b', 'working')]);
  await draw(sample);
  const check = () => page.eval(`(() => {
    const el = s => document.querySelector(s);
    const rect = s => el(s).getBoundingClientRect();
    return [rect('#nav-work').bottom <= rect('.nav [data-view=crew]').top,
      el('.nav').scrollWidth <= el('.nav').clientWidth, Math.round(rect('.watch-row').top)];
  })()`);
  for (const width of [1024, 1366]) {
    await size(width);
    for (const zoom of [0.8, 1, 1.4]) {
      await page.eval(`document.documentElement.style.setProperty('--z', '${zoom}')`);
      assert.deepEqual((await check()).slice(0, 2), [true, true]);
    }
  }
  const before = await check();
  const done = state(3, [session('a', 'waiting', { at: time(2), ok: true }), session('b', 'working')]);
  await draw(done);
  assert.deepEqual(await check(), before);
  assert.equal(await page.eval("document.querySelector('.watch-active').textContent"), '1 conversa');
  assert.equal(await page.eval("document.querySelector('.watch-owner').textContent"), '1 aguarda você');
  const pulse = () => page.eval("getComputedStyle(document.querySelector('.watch-row')).animationName");
  assert.equal(await pulse(), 'watch-complete');
  assert.equal(await page.eval("getComputedStyle(document.querySelector('.watch-row')).animationIterationCount"), 'infinite');
  await page.eval("document.querySelector('.watch-row').getAnimations()[0].currentTime = 10500");
  assert.equal(await page.eval("document.querySelector('.watch-row').getAnimations()[0].playState"), 'running');
  await motion('reduce');
  assert.equal(await pulse(), 'none');
  assert.equal(await page.eval("!!document.querySelector('.watch-fresh')"), true);
  await motion('no-preference');
  assert.equal(await pulse(), 'watch-complete');
  await page.eval("document.querySelector('.watch-more').click()");
  assert.equal(await page.eval("document.querySelector('[data-update]').getAttribute('href')"), '#session/a');
  assert.equal(await pulse(), 'watch-complete');
  await page.eval("document.querySelector('[data-update]').click()");
  assert.equal(await pulse(), 'none');
  await draw({ ...done, now: time(5) });
  assert.equal(await page.eval("document.querySelectorAll('.watch-fresh').length"), 0);
  const multiple = state(9, done.sessions.open, [run('first', 'done', 6), run('second', 'failed', 8)]);
  await draw(multiple);
  const visit = hash => page.eval(`new Promise(resolve => {
    window.addEventListener('hashchange', () => resolve(true), { once: true });
    location.hash = ${JSON.stringify(hash)};
  })`);
  await visit('#project/shop');
  assert.equal(await pulse(), 'watch-complete');
  await visit('#log/first');
  assert.equal(await pulse(), 'watch-complete', 'another result in the same project is unread');
  await visit('#log/second');
  assert.equal(await pulse(), 'none');
  // In a tall sidebar the project list can scroll without taking System or the other shortcuts with it.
  const many = state(9);
  many.projects = many.pulse.projects = Array.from({ length: 30 }, (_, i) => ({ ...project, id: 'shop' + i }));
  await draw(many);
  assert.equal(await page.eval(`(() => {
    const list = document.querySelector('#nav-projects');
    const bottom = document.querySelector('.nav-system');
    const start = bottom.getBoundingClientRect().top;
    list.scrollTop = list.scrollHeight;
    return list.scrollTop > 0 && start === bottom.getBoundingClientRect().top && bottom.getBoundingClientRect().bottom <= innerHeight;
  })()`), true);
  // A count competes for space with the longest translation at the largest text size.
  await page.eval(`(() => {
    const link = document.querySelector('.nav [data-view="decisions"]');
    link.querySelector('.nav-name').textContent = 'Pendências';
    link.insertAdjacentHTML('beforeend', '<span class="nav-attn"><span class="attn-mark">123</span></span>');
    document.querySelector('.nav [data-view="planning"] .nav-name').textContent = 'Planejamento';
  })()`);
  for (const assistant of [true, false]) {
    await page.eval("document.documentElement.classList.toggle('assistant-view', " + assistant + ")");
    for (const width of [320, 390, 600, 601, 768, 900]) {
      await size(width);
      const visible = await page.eval(`(() => {
        const links = [...document.querySelectorAll('.nav > a[data-view]')].filter(e => e.offsetWidth);
        const count = document.querySelector('.nav .attn-mark').getBoundingClientRect();
        const item = links[0].getBoundingClientRect();
        return [links.length, links.every(e => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1),
          count.left >= item.left && count.right <= item.right];
      })()`);
      assert.deepEqual(visible, [assistant && width > 600 ? 8 : 4, true, true], 'menu at ' + width);
    }
  }
  await size(390);
  assert.equal(await page.eval("document.querySelector('.nav-projects').offsetWidth"), 0);
  await draw(state(11, [session('a', 'working'), session('b', 'waiting', { at: time(10), ok: true })]));
  await page.eval("document.querySelector('#one').click()");
  const open = () => page.eval("document.querySelector('#project-activity').open");
  assert.equal(await open(), true);
  assert.equal(await page.eval("document.querySelectorAll('#activity-body .watch-entry').length"), 3);
  assert.equal(await page.eval("document.querySelector('#activity-body [data-update]').getAttribute('href')"), '#session/b');
  await page.eval("document.querySelector('[data-activity-close]').click()");
  assert.equal(await open(), false);
  assert.equal(await page.eval("window.sidebar.news('shop').length"), 1, 'inspecting the sheet is not reading the answer');
  await page.eval("document.querySelector('#all').click()");
  await page.eval("document.querySelector('#activity-body [data-update]').click()");
  assert.equal(await open(), false);
  assert.equal(await page.eval("window.sidebar.news('shop').length"), 0);
});
