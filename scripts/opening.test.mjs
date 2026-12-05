// Tests of what a live session's first message tells of its project (src/worknow.mjs projectSections, src/charge.mjs
// openMatters/mattersText/turnChanges, src/prcheck.mjs): an earlier session labeled by its start and end, never as the
// one opening now (case 1); board items whose status disagrees with the runs or GitHub warned, the pull requests read on
// GitHub at the opening (gh faked) with their runs settled, a plain line when GitHub can't answer in time, and the
// project's runs in the queue or going on (case 2). Everything is made up, in its own data folder: CHIEFMATE_DATA when
// given (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-opening-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, GitHub never asked unless faked
const temp = process.env.CHIEFMATE_DATA;
const { noteLabel, projectSections, readWorkNotes, saveWorkNote } = await import('../src/worknow.mjs');
const { mattersText, openMatters, turnChanges } = await import('../src/charge.mjs');
const { checkProjectPrs, forgetGithub, githubFacts } = await import('../src/prcheck.mjs');
const { readRun, saveRun } = await import('../src/store.mjs');
const { formatDateTime } = await import('../src/i18n.mjs');

after(() => {
  if (own) rmSync(temp, { recursive: true, force: true });
});

let count = Number(String(Date.now()).slice(-8));
const id = name => `${name}-${++count}`;
const minutesAgo = m => new Date(Date.now() - m * 60_000).toISOString();
// Each test its own project, so a second run on the same data folder starts clean.
const project = (extra = {}) => {
  const key = id('shop');
  return { key, config: { owner: 'Ana', language: 'en', projects: { [key]: { name: `Shop ${count}`, repository: `https://github.com/acme/${key}`, ...extra } } } };
};
const run = fields => saveRun({ kind: 'task', created: minutesAgo(90), steps: [], ...fields });

test('case 1: a note saved the minute the new session opens reads as an earlier session, with its start and end', () => {
  const { key, config } = project();
  const opening = new Date().toISOString();
  saveWorkNote(key, { session: '2026-12-04-1712-project-shop-work', tool: 'claude', started: minutesAgo(38), at: opening, done: 'Fixed the cart total.', open: 'The coupon field.' });
  const text = projectSections(config, key, { at: opening }).join('\n\n');
  const line = text.split('\n').find(l => l.includes('Fixed the cart total.'));
  assert.ok(line, text);
  assert.match(line, /From the earlier "Work now" session started .+, ended .+ \(an EARLIER session, not this one: it ended less than a minute before this one opened\)/);
  assert.ok(!line.includes(`session of ${formatDateTime(opening)}`), line);
  // An older note, written before "started" was kept: its start comes from its id.
  const old = noteLabel({ session: '2026-12-04-1712-project-shop-work', at: minutesAgo(120) });
  assert.match(old, /started .+, ended /);
  assert.ok(!old.includes('EARLIER'), 'a session that ended two hours ago is not said to have just ended');
  assert.match(noteLabel({ session: 'odd-id', at: minutesAgo(5) }), /that ended .+ \(an EARLIER session, not this one: it ended 5 minutes before/);
  assert.equal(readWorkNotes(key, 1)[0].started !== undefined, true);
});

test('case 1: the heading carries the time the state was read, and later changes are said to come as notices', () => {
  const { key, config } = project();
  const at = new Date().toISOString();
  const live = projectSections(config, key, { at }).join('\n\n');
  assert.ok(live.includes(`## The project's open matters, as this session opens (read at ${formatDateTime(at)})`), live);
  assert.match(live, /reaches you as Chiefmate's notices at the start of a turn/);
  const window = projectSections(config, key, { at, live: false }).join('\n\n');
  assert.match(window, /this window gets no updates/);
});

test('case 2: board items whose status disagrees with the runs are warned; a live one is not', () => {
  const { key, config } = project();
  const merged = run({ id: id('r-merged'), project: key, title: 'Cart total', status: 'done', ended: minutesAgo(60), pullRequest: `https://github.com/acme/${key}/pull/18`, merged: { by: 'outside' } });
  const going = run({ id: id('r-going'), project: key, title: 'Coupon field', status: 'running', steps: [{ agent: 'generalist', role: 'code', status: 'done' }, { agent: 'designer', role: 'look', status: 'running' }] });
  const canceled = run({ id: id('r-canceled'), project: key, title: 'Old search', status: 'canceled', ended: minutesAgo(30) });
  const items = [
    { id: 513, project: key, title: 'Checkout copy', status: 'in_progress', priority: 'high', run: null },
    { id: 514, project: key, title: 'Cart total', status: 'in_progress', priority: 'high', run: merged.id },
    { id: 515, project: key, title: 'Coupon field', status: 'in_progress', priority: 'medium', run: going.id },
    { id: 516, project: key, title: 'Old search', status: 'queued', priority: 'low', run: canceled.id },
  ];
  const m = openMatters(config, key, { runs: [merged, going, canceled], items, github: null });
  const stale = Object.fromEntries(m.plan.map(i => [i.id, i.stale]));
  assert.equal(stale[513], 'no run of the crew is linked to it');
  assert.match(stale[514], /was already merged/);
  assert.equal(stale[515], null);
  assert.match(stale[516], /was canceled/);
  const text = mattersText(m, 'Ana');
  assert.match(text, /#513 Checkout copy \(in progress, high priority\): WARNING, no run of the crew is linked to it: the board may be stale: check the main branch before treating it as pending\./);
  assert.match(text, /#515 Coupon field \(in progress, medium priority\): next, its run is going on\./);
  assert.ok(!/#514[^\n]*its run is going on/.test(text), text);
});

test('runs section: the project\'s runs running, paused, waiting or queued, with their step and hold', () => {
  const { key, config } = project();
  const runs = [
    run({ id: id('r-run'), project: key, title: 'New footer', status: 'running', steps: [{ agent: 'generalist', role: 'code', status: 'running' }, { agent: 'designer', status: 'pending' }] }),
    run({ id: id('r-held'), project: key, title: 'Price table', status: 'queued', onHold: { by: 'manager', reason: 'waits for the owner session' }, steps: [{ agent: 'generalist', status: 'pending' }] }),
    run({ id: id('r-paused'), project: key, title: 'Search box', status: 'paused', note: 'Paused at the owner click.', steps: [{ agent: 'generalist', status: 'pending' }] }),
    run({ id: id('r-done'), project: key, title: 'Logo', status: 'done', ended: minutesAgo(10) }),
    run({ id: id('r-other'), project: 'elsewhere', title: 'Not ours', status: 'running' }),
  ];
  const m = openMatters(config, key, { runs, items: [], github: null });
  assert.deepEqual(m.going.map(r => r.status), ['running', 'paused', 'queued']);
  const text = mattersText(m, 'Ana');
  assert.match(text, /### Runs of this project in the queue or going on/);
  assert.match(text, new RegExp(`- New footer \\[run ${runs[0].id}\\]: running, step 1 of 2 \\(generalist, code\\)\\.`));
  assert.match(text, new RegExp(`- Price table \\[run ${runs[1].id}\\]: queued, held by manager: waits for the owner session\\.`));
  assert.match(text, /- Search box \[run .+\]: paused, step 1 of 1 \(generalist\)\. Paused at the owner click\./);
  assert.ok(!text.includes('Not ours') && !m.going.some(r => r.title === 'Logo'), text);
  // A turn of the session later: a run that started is told, one already seen is not told again.
  const seen = turnChanges(config, key, null, { resumed: false, runs, items: [] }).seen;
  const started = run({ id: id('r-new'), project: key, title: 'Contact form', status: 'running', steps: [{ agent: 'generalist', status: 'running' }] });
  const changes = turnChanges(config, key, seen, { runs: [...runs, started], items: [] }).text;
  assert.match(changes, /- Run in the queue or going on: Contact form \[run .+\]: running, step 1 of 1 \(generalist\)\./);
  assert.ok(!changes.includes('New footer'), changes);
});

test('case 2: a pull request the record says open but GitHub says merged settles its run; the text says so', async () => {
  forgetGithub();
  const { key, config } = project();
  const url18 = `https://github.com/acme/${key}/pull/18`;
  const url21 = `https://github.com/acme/${key}/pull/21`;
  const r18 = run({ id: id('r18'), project: key, title: 'Cart total', status: 'done', ended: minutesAgo(120), pullRequest: url18 });
  const r21 = run({ id: id('r21'), project: key, title: 'Coupon field', status: 'done', ended: minutesAgo(100), pullRequest: url21 });
  const items = [{ id: 601, project: key, title: 'Cart total', status: 'in_progress', priority: 'high', run: r18.id }];
  const asked = [];
  const gh = async (...args) => {
    asked.push(args[2]);
    return { code: 0, output: args[2] === url18 ? 'MERGED\n' : 'OPEN\n' };
  };
  const facts = await checkProjectPrs(config, key, { gh, runs: [r18, r21], items });
  assert.deepEqual(asked.sort(), [url18, url21].sort());
  assert.equal(facts.failed, 0);
  assert.equal(readRun(r18.id).merged?.by, 'outside', 'the run merged on GitHub was not settled');
  assert.ok(!readRun(r21.id).merged);
  assert.equal(githubFacts(key), facts);
  const runs = [readRun(r18.id), readRun(r21.id)];
  const m = openMatters(config, key, { runs, items });
  assert.deepEqual(m.deliveries.map(d => d.run), [r21.id], 'the merged one is still listed as waiting');
  assert.match(m.plan[0].stale, /was already merged/);
  const text = mattersText(m, 'Ana');
  assert.match(text, /### Pull requests of this project, checked on GitHub at /);
  assert.ok(text.includes(`- ${url18} "Cart total" [run ${r18.id}] (board #601): merged on GitHub (Chiefmate's record said open; now settled).`), text);
  assert.ok(text.includes(`- ${url21} "Coupon field" [run ${r21.id}]: open on GitHub.`), text);
});

test('GitHub not answering: the opening waits a few seconds at most and says the list comes from the records', async () => {
  const { key, config } = project();
  const url = `https://github.com/acme/${key}/pull/30`;
  const r = run({ id: id('r30'), project: key, title: 'Newsletter', status: 'done', ended: minutesAgo(50), pullRequest: url });
  const started = Date.now();
  const hung = await checkProjectPrs(config, key, { gh: () => new Promise(() => {}), wait: 300, runs: [r], items: [] });
  assert.ok(Date.now() - started < 2000, 'the opening waited for GitHub');
  assert.equal(hung.failed, 1);
  assert.match(hung.why, /no answer within/);
  assert.ok(!readRun(r.id).merged);
  const text = mattersText(openMatters(config, key, { runs: [r], items: [], github: hung }), 'Ana');
  assert.match(text, /Could not check GitHub now \(no answer within 0 s\): these come from Chiefmate's records, at the time each says\./);
  assert.match(text, new RegExp(`${url} "Newsletter" \\[run ${r.id}\\]: open by Chiefmate's record of .+, not checked now\\.`));
  // No gh on the computer: the same plain line, with gh's words.
  const missing = await checkProjectPrs(config, key, { gh: async () => ({ code: -1, output: 'spawn gh ENOENT' }), runs: [r], items: [] });
  assert.match(mattersText(openMatters(config, key, { runs: [r], items: [], github: missing }), 'Ana'), /Could not check GitHub now \(spawn gh ENOENT\)/);
});

test('a project with no repository on GitHub opens as before: nothing asked, no GitHub section', async () => {
  const { key, config } = project({ repository: undefined });
  let asked = 0;
  const facts = await checkProjectPrs(config, key, { gh: async () => (asked++, { code: 0, output: 'OPEN' }), runs: [], items: [] });
  assert.equal(facts, null);
  assert.equal(asked, 0);
  const local = project({ deliver: 'local' });
  assert.equal(await checkProjectPrs(local.config, local.key, { gh: async () => (asked++, { code: 0, output: 'OPEN' }), runs: [], items: [] }), null);
  assert.equal(asked, 0);
  assert.ok(!mattersText(openMatters(config, key, { runs: [], items: [], github: null }), 'Ana').includes('checked on GitHub'));
});
