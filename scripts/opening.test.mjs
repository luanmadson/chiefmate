// Tests of what a live session's first message tells of its project (src/worknow.mjs projectSections, src/charge.mjs
// openMatters/mattersText/turnChanges, src/prcheck.mjs): an earlier session labeled by its start and end, never as the
// one opening now (case 1); board items whose status disagrees with the runs or GitHub warned, the pull requests read on
// GitHub at the opening (gh faked) with their runs settled, a plain line when GitHub can't answer in time, and the
// project's runs in the queue or going on (case 2); the earlier summaries' pull requests read on GitHub and marked with
// where they stand now, and the board items naming one only in their text, or linked to one with no run (CH-873), following it (the real case of a summary
// saying "await review" of pull requests merged or closed since), a link made once it was merged being a reference (CH-878); a board item named by a bare "#845" or by the project's code
// marked once it ended (CH-876). Everything is made up, in its own data folder: CHIEFMATE_DATA when
// given (run twice on the same one, they pass again), else a temporary one.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-opening-'));
process.env.CHIEFMATE_SMOKE = '1'; // no news to a manager, GitHub never asked unless faked
const temp = process.env.CHIEFMATE_DATA;
const { noteLabel, projectSections, readWorkNotes, saveWorkNote } = await import('../src/worknow.mjs');
const { mattersText, openMatters, turnChanges } = await import('../src/charge.mjs');
const { checkProjectPrs, forgetGithub, githubFacts } = await import('../src/prcheck.mjs');
const { readRun, saveRun } = await import('../src/store.mjs');
const { formatDate, formatDateTime } = await import('../src/i18n.mjs');
const { addItem, followCitedPrs, planItems, updateItem } = await import('../src/planning.mjs');
const { followNamedPrs } = await import('../src/openprs.mjs');
const { citeContext, citeMarks, citesOf } = await import('../src/prcites.mjs');

after(() => {
  if (own) removeTestFolder(temp);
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

// The real case: three earlier summaries said "PRs #261, #262 and #263 await review"; since then GitHub merged #263 and
// closed #261. The opening asks GitHub about the pull requests the summaries name and marks each line with where it
// stands now; a bare "#374" (a board item's number) and another repository's pull requests are never asked.
const MERGED_AT = '2026-12-04T15:20:00Z';
const CLOSED_AT = '2026-12-04T11:05:00Z';
const fakeGithub = (key, states, asked = []) => async (...args) => {
  asked.push(args[2]);
  const n = /\/pull\/(\d+)$/.exec(args[2])?.[1];
  const state = states[n] ?? 'OPEN';
  return { code: 0, output: `${state}${state === 'MERGED' ? ` ${MERGED_AT}` : state === 'CLOSED' ? ` ${CLOSED_AT}` : ''}\n` };
};

test('the real case: old summaries saying "await review" are marked with what GitHub says now, line by line', async () => {
  forgetGithub();
  const { key, config } = project();
  const done = addItem({ project: key, title: 'Old checkout copy', status: 'done' });
  saveWorkNote(key, { session: '2026-11-30-1010-project-shop-work', started: '2026-11-30T10:10:00Z', at: '2026-11-30T11:00:00Z', done: 'Opened PRs #261, #262 and #263; they await review.', open: `Board item #374 and item #${done.id} wait for them.` });
  saveWorkNote(key, { session: '2026-12-02-0900-project-shop-work', started: '2026-12-02T09:00:00Z', at: '2026-12-02T10:00:00Z', done: 'Rebased the cart fix.', open: 'PR #261 has a conflict; #374 still waits (see https://github.com/other/repo/pull/9 and other/repo#12).' });
  saveWorkNote(key, { session: '2026-12-03-1400-project-shop-work', started: '2026-12-03T14:00:00Z', at: '2026-12-03T15:00:00Z', done: 'Nothing new.', open: `PRs #261, #262 and #263 await review (https://github.com/acme/${key}/pull/263).` });
  const asked = [];
  const facts = await checkProjectPrs(config, key, { gh: fakeGithub(key, { 263: 'MERGED', 261: 'CLOSED' }, asked), runs: [], items: [] });
  const url = n => `https://github.com/acme/${key}/pull/${n}`;
  assert.deepEqual([...asked].sort(), [url(261), url(262), url(263)].sort(), 'only the project\'s pull requests the summaries name are asked: never #374 nor another repository\'s');
  assert.equal(facts.failed, 0);
  const text = projectSections(config, key, { at: new Date().toISOString() }).join('\n\n');
  const marks = `[Now: PR #261 closed without merging on ${formatDate(CLOSED_AT)}; PR #262 still open; PR #263 merged on ${formatDate(MERGED_AT)}`;
  const lines = text.split('\n').filter(l => l.includes('await review'));
  assert.equal(lines.length, 2, text);
  assert.ok(lines[0].endsWith(`${marks}.]`), lines[0]);
  assert.ok(lines[1].endsWith(`${marks}; item #${done.id} done.]`), lines[1]);
  const conflict = text.split('\n').find(l => l.includes('PR #261 has a conflict'));
  assert.ok(conflict.endsWith(`[Now: PR #261 closed without merging on ${formatDate(CLOSED_AT)}.]`), conflict);
  assert.ok(!text.includes('PR #374') && !text.includes('PR #9') && !text.includes('PR #12'), 'a bare #374 or another repository\'s pull request was marked');
  assert.match(text, new RegExp(`item #${done.id} done`), 'a board item the summary names, done since, is not marked');
  assert.match(text, /## Subjects left open\nWhat the earlier sessions' summaries say of pull requests, branches, board items and the main branch is what was known when each ended/);
  assert.match(text, /the sections above \(the board, the pull requests checked on GitHub\) prevail over the summaries/);
  assert.ok(!text.includes('Not checked now'), text);
  // The block checked on GitHub names them too, as named in the summaries, and settles nothing Chiefmate doesn't keep.
  assert.ok(text.includes(`- ${url(263)} (named in the summaries, notes or memory below): merged on GitHub on ${formatDate(MERGED_AT)}.`), text);
  assert.ok(text.includes(`- ${url(261)} (named in the summaries, notes or memory below): closed without merging on GitHub on ${formatDate(CLOSED_AT)}.`), text);
  // GitHub not answering: the lines say so, and a plain sentence says the GitHub block prevails and to check first.
  forgetGithub();
  await checkProjectPrs(config, key, { gh: () => new Promise(() => {}), wait: 200, runs: [], items: [] });
  const late = projectSections(config, key, { at: new Date().toISOString() }).join('\n\n');
  assert.match(late, /\[Now: PR #261 not checked now; PR #262 not checked now; PR #263 not checked now\.\]/);
  assert.match(late, /Not checked now: PR #261, PR #262, PR #263 \(GitHub didn't answer in time, or past the reading's ceiling\): don't state where they stand before checking\./);
});

test('a board item naming a pull request only in its text follows it: merged, done; closed, noted and warned; a bare "#374" is no pull request', async () => {
  forgetGithub();
  const { key, config } = project();
  const merged = addItem({ project: key, title: 'Cart fix review', description: 'PR #263 waits for review.', status: 'in_progress' });
  const closed = addItem({ project: key, title: 'Coupon fix', description: 'PR #261 waits for review.', status: 'in_progress' });
  const bare = addItem({ project: key, title: 'Search box', description: 'Waits for #374 on the board.', status: 'todo' });
  const later = addItem({ project: key, title: 'Follow-up of PR #262', description: 'Tests for what it changed.', status: 'in_progress' });
  const waits = addItem({ project: key, title: 'Docs after the cart fix', description: 'Starts once PR #263 is merged.', status: 'todo' });
  // Queued with a run of its own, still without a pull request (waiting for another, --after): it follows its run.
  const first = run({ id: id('r-first'), project: key, title: 'Cart fix', status: 'running' });
  const ownRun = run({ id: id('r-after'), project: key, title: 'Docs after the cart fix', status: 'queued', after: [first.id] });
  const linked = addItem({ project: key, title: 'Docs after the cart fix, queued', description: 'Starts once PR #263 is merged.', run: ownRun.id, status: 'queued' });
  const at = Date.parse(merged.created);
  const asked = [];
  const gh = async (...args) => {
    asked.push(args[2]);
    const n = /\/pull\/(\d+)$/.exec(args[2])?.[1];
    // #263 merged after its item was written; #262 merged before the follow-up item was written.
    const answer = { 263: `MERGED ${new Date(at + 60_000).toISOString()}`, 261: `CLOSED ${new Date(at + 120_000).toISOString()}`, 262: `MERGED ${new Date(at - 3600_000).toISOString()}` }[n];
    return { code: 0, output: `${answer ?? 'OPEN'}\n` };
  };
  const facts = await checkProjectPrs(config, key, { gh, runs: [], items: planItems() });
  const url = n => `https://github.com/acme/${key}/pull/${n}`;
  assert.deepEqual([...asked].sort(), [url(261), url(262), url(263)].sort(), 'a bare #374 was asked as a pull request');
  const now = id => planItems().find(i => i.id === id);
  assert.equal(now(merged.id).status, 'done', 'the item whose pull request was merged is not done');
  assert.equal(now(merged.id).pr, url(263));
  assert.equal(now(merged.id).pr_outcomes[`acme/${key}#263`].state, 'merged');
  assert.equal(now(closed.id).status, 'in_progress', 'a closed pull request changed its item\'s status');
  assert.equal(now(closed.id).pr_outcomes[`acme/${key}#261`].state, 'closed');
  assert.equal(now(later.id).status, 'in_progress', 'a follow-up written after the merge was marked done');
  assert.equal(now(waits.id).status, 'todo', 'an item not under way, waiting for the pull request, was marked done');
  assert.equal(now(waits.id).pr_outcomes[`acme/${key}#263`].state, 'merged');
  assert.equal(now(linked.id).status, 'queued', 'an item with a run of its own was marked done by a pull request it only names');
  assert.equal(now(linked.id).run, ownRun.id);
  assert.ok(!now(linked.id).pr, 'the item with a run took the named pull request as its own');
  assert.equal(now(linked.id).pr_outcomes[`acme/${key}#263`].state, 'merged', 'the item with a run has no note of the pull request it names');
  assert.deepEqual([...facts.prs.find(p => p.key.endsWith('#263')).follows].sort((a, b) => a - b), [merged.id, waits.id, linked.id].sort((a, b) => a - b));
  assert.equal(now(bare.id).status, 'todo');
  assert.ok(!now(bare.id).pr_outcomes);
  const m = openMatters(config, key, { runs: [], items: planItems() });
  const stale = Object.fromEntries(m.plan.map(i => [i.id, i.stale]));
  assert.equal(stale[closed.id], `the pull request it names, ${url(261)}, was closed on GitHub without merging`);
  assert.ok(!m.plan.some(i => i.id === merged.id), 'the done item is still listed as open');
  assert.match(mattersText(m, 'Ana'), new RegExp(`#${closed.id} Coupon fix \\(in progress, medium priority\\): WARNING, the pull request it names, ${url(261).replaceAll('/', '\\/')}, was closed on GitHub without merging`));
  // Told once: a second reading changes nothing.
  assert.deepEqual(followCitedPrs(new Map([[`acme/${key}#261`, { url: url(261), state: 'closed', at: null }]]), config), []);
});

test('the periodic reading makes the board items follow the pull requests their text names, between sessions', async () => {
  const { key, config } = project();
  const item = addItem({ project: key, title: 'Newsletter', description: `Waits for https://github.com/acme/${key}/pull/40 and for #41.`, status: 'waiting_owner' });
  const asked = [];
  const gh = async (...args) => {
    asked.push(args[2]);
    return { code: 0, output: `MERGED ${new Date(Date.parse(item.created) + 1000).toISOString()}\n` };
  };
  await followNamedPrs(config, { gh, runs: [], items: planItems() });
  assert.deepEqual(asked, [`https://github.com/acme/${key}/pull/40`]);
  assert.equal(planItems().find(i => i.id === item.id).status, 'done');
  // Settled on the item: never asked again.
  await followNamedPrs(config, { gh, runs: [], items: planItems() });
  assert.equal(asked.length, 1);
});

test('a project with no repository on GitHub opens as before: nothing asked, no GitHub section', async () => {
  const { key, config } = project({ repository: undefined });
  let asked = 0;
  const facts = await checkProjectPrs(config, key, { gh: async () => (asked++, { code: 0, output: 'OPEN' }), runs: [], items: [] });
  assert.equal(facts, null);
  assert.equal(asked, 0);
  // A local folder is no repository on GitHub, whatever its delivery (one delivering locally with its repository on
  // GitHub is read: the next test).
  const local = project({ deliver: 'local', repository: path.join(temp, 'a-folder') });
  assert.equal(await checkProjectPrs(local.config, local.key, { gh: async () => (asked++, { code: 0, output: 'OPEN' }), runs: [], items: [] }), null);
  assert.equal(asked, 0);
  assert.ok(!mattersText(openMatters(config, key, { runs: [], items: [], github: null }), 'Ana').includes('checked on GitHub'));
});

test('a board item linked to a pull request with no run follows it: merged after the link, done whatever its status, on a project delivering locally too; closed, noted (CH-873)', async () => {
  forgetGithub();
  const { key, config } = project({ deliver: 'local', merge_by_owner: false });
  const url = n => `https://github.com/acme/${key}/pull/${n}`;
  // Its work went into a live session's pull request, merged before anyone looked at the board: still "to do".
  const todo = addItem({ project: key, title: 'Contest page after the exam', status: 'todo', pr: '627' });
  const proposed = addItem({ project: key, title: 'Footer link', status: 'proposed', pr: url(628) });
  const closed = addItem({ project: key, title: 'Header name', status: 'in_progress', pr: `acme/${key}#629` });
  const ownRun = run({ id: id('r-local'), project: key, title: 'Board tidy', status: 'queued' });
  const withRun = addItem({ project: key, title: 'Board tidy', run: ownRun.id, status: 'queued', pr: '#630' });
  assert.ok(todo.pr_linked, 'the time of the link was not kept');
  const after = new Date(Date.now() + 60_000).toISOString();
  const states = { 627: `MERGED ${after}`, 628: `MERGED ${after}`, 629: `CLOSED ${after}`, 630: `MERGED ${after}`, 700: `MERGED ${after}` };
  const gh = async (...args) => ({ code: 0, output: `${states[/\/pull\/(\d+)$/.exec(args[2])?.[1]] ?? 'OPEN'}\n` });
  const facts = await checkProjectPrs(config, key, { gh, runs: [ownRun], items: planItems() });
  assert.ok(facts, 'a project whose runs deliver locally, with its repository on GitHub, was not read');
  const now = i => planItems().find(x => x.id === i.id);
  assert.equal(now(todo).status, 'done', 'the "to do" item whose own pull request was merged is not done');
  assert.ok(now(todo).done_by_pr, 'not marked as closed by a merge');
  assert.equal(now(todo).pr, url(627));
  assert.equal(now(todo).pr_outcomes[`acme/${key}#627`].state, 'merged');
  assert.equal(now(proposed).status, 'done');
  assert.equal(now(closed).status, 'in_progress', 'a pull request closed without merging changed its item');
  assert.equal(now(closed).pr_outcomes[`acme/${key}#629`].state, 'closed');
  assert.equal(now(withRun).status, 'queued', 'an item with a run of its own was closed by a pull request');
  assert.equal(now(withRun).pr_outcomes[`acme/${key}#630`].state, 'merged');
  // Between sessions, the background reading does the same.
  const later = addItem({ project: key, title: 'Page title', status: 'todo', pr: '#700' });
  await followNamedPrs(config, { gh, runs: [], items: planItems().filter(i => i.project === key) });
  assert.equal(now(later).status, 'done', 'the background reading left a merged linked item open');
});

test('a board item linked to a pull request merged already keeps its status, a reference, and so does one linked before the time of a link was kept (CH-878)', () => {
  const { key, config } = project();
  const url = n => `https://github.com/acme/${key}/pull/${n}`;
  const merged = (n, at) => new Map([[`acme/${key}#${n}`, { url: url(n), state: 'merged', at }]]);
  const soon = () => new Date(Date.now() + 60_000).toISOString();
  const now = i => planItems().find(x => x.id === i.id);
  // The real case: a part of its work merged, the item linked to it two minutes later, still under way.
  const part = addItem({ project: key, title: 'Cart: payment service and nightly job', status: 'in_progress', pr: url(82) });
  const before = new Date(Date.parse(part.pr_linked) - 2 * 60_000).toISOString();
  assert.deepEqual(followCitedPrs(merged(82, before), config).map(i => i.id), [part.id], 'the merge was not noted');
  assert.equal(now(part).status, 'in_progress', 'linked once merged, it closed the item');
  assert.equal(now(part).pr_outcomes[`acme/${key}#82`].state, 'merged');
  assert.ok(!now(part).done_by_pr);
  // A merge GitHub gave no time for: never a guess.
  const timeless = addItem({ project: key, title: 'No time', status: 'in_progress', pr: '#85' });
  followCitedPrs(merged(85, null), config);
  assert.equal(now(timeless).status, 'in_progress', 'a merge with no time closed the item');
  // Linked before the time of a link was kept (data written before): a reference too.
  const old = addItem({ project: key, title: 'Old link', status: 'in_progress', pr: '#83' });
  const file = path.join(temp, 'plan.json');
  const board = JSON.parse(readFileSync(file, 'utf8'));
  delete board.items.find(i => i.id === old.id).pr_linked;
  writeFileSync(file, JSON.stringify(board, null, 2));
  followCitedPrs(merged(83, soon()), config);
  assert.equal(now(old).status, 'in_progress', 'a link with no time closed the item');
  // The app's form sends the same address at every save: the time stays. Another one is a new link; "" takes it away.
  const page = addItem({ project: key, title: 'Page title', status: 'todo', pr: '#84' });
  assert.equal(updateItem(page.id, { title: 'Page title, again', pr: '#84' }).pr_linked, page.pr_linked, 'the same address made a new link');
  assert.ok(!updateItem(page.id, { pr: '' }).pr_linked);
  assert.ok(updateItem(page.id, { pr: '84' }).pr_linked);
  // Merged after the link: done, and marked; a new status given by hand takes the mark away, the same one does not.
  followCitedPrs(merged(84, soon()), config);
  assert.equal(now(page).status, 'done');
  assert.ok(now(page).done_by_pr);
  assert.ok(updateItem(page.id, { title: 'Page title', status: 'done' }).done_by_pr, 'the form sending the same status took the mark away');
  assert.ok(!updateItem(page.id, { status: 'in_progress' }).done_by_pr);
});

test("a command, a flag or a date is no pull request: close-pr 2026-12-04-1334-generalist, --pr 12", () => {
  assert.deepEqual(citesOf('Run close-pr 2026-12-04-1334-generalist and plan set 5 --pr 12, then PR #7.', 'acme/site').prs, [7]);
  assert.deepEqual(citesOf('PR 2026-12-04 was a date; pr 12 and pull request 13 count.', 'acme/site').prs, [12, 13]);
});

test('a pull request the text names that GitHub says does not exist is set aside, not asked at each reading', async () => {
  const { key, config } = project();
  addItem({ project: key, title: 'Typo', description: 'Follows PR #9999.', status: 'waiting_owner' });
  const asked = [];
  const gh = async (...args) => {
    asked.push(args[2]);
    return { code: 1, output: 'GraphQL: Could not resolve to a PullRequest with the number of 9999. (repository.pullRequest)' };
  };
  await followNamedPrs(config, { gh, runs: [], items: planItems() }); // no problem thrown
  await followNamedPrs(config, { gh, runs: [], items: planItems() });
  assert.deepEqual(asked, [`https://github.com/acme/${key}/pull/9999`]);
});

test("deliveries of a project someone else reviews: a local branch not sent yet waits for the owner's OK to send, one sent waits for them", () => {
  const { key, config } = project({ deliver: 'local', merge_by_owner: false });
  const local = run({ id: id('r-local'), project: key, title: 'Bancas tracked', status: 'done', ended: minutesAgo(60), delivered: temp, branch: 'me/bancas' });
  const sent = run({ id: id('r-sent'), project: key, title: 'Agency name', status: 'done', ended: minutesAgo(50), delivered: temp, branch: 'me/agency', pullRequest: `https://github.com/acme/${key}/pull/9` });
  const text = mattersText(openMatters(config, key, { runs: [local, sent], items: [], github: null }), 'Ana');
  const line = title => text.split('\n').find(l => l.includes(title)) ?? '';
  assert.match(line('Bancas tracked'), /not sent yet: someone else reviews this project's work, and it reaches them only once Ana allows the send on its card/, text);
  assert.ok(!line('Bancas tracked').includes("someone else's review"), line('Bancas tracked'));
  assert.match(line('Agency name'), /for someone else's review \(nothing for the owner to approve\)/, text);
});

test('the open matters cut nothing: each list past its size says how many more it leaves out, and the text is whole', () => {
  const { key, config } = project();
  const items = Array.from({ length: 15 }, (_, i) => ({ id: 900 + i, project: key, title: `Item ${i} ${'w'.repeat(900)}`, status: 'todo', priority: 'medium', run: null }));
  const m = openMatters(config, key, { runs: [], items, github: null });
  assert.equal(m.plan.length, 12);
  assert.equal(m.more.plan, 3);
  const text = mattersText(m, 'Ana');
  assert.match(text, /- \.\.\. and 3 more open items \(the planning board has them all\), not listed here\./);
  assert.ok(text.length > 9000 && !text.endsWith('…'), 'no ceiling on the whole text');
  assert.doesNotMatch(mattersText(openMatters(config, key, { runs: [], items: items.slice(0, 2), github: null }), 'Ana'), /more open items/, 'none left out, nothing said');
});

test('a board item named by a bare "#845" or by the project\'s code is marked once it ended; a card, an issue or a pull request with that number is not (CH-876)', () => {
  const { key, config } = project({ code: 'SP' });
  const done = addItem({ project: key, title: 'Footer after the exam', status: 'done' });
  const coded = addItem({ project: key, title: 'Header', status: 'discarded' });
  const open = addItem({ project: key, title: 'Search', status: 'todo' });
  const other = addItem({ project: `elsewhere-${key}`, title: 'Elsewhere', status: 'done' });
  // What a text names: a bare number alone, never inside a pull request's list, a card's, an issue's, another repository's or an entity.
  assert.deepEqual(citesOf(`Take #${done.id} to Ana; PRs #9012 and #9013; card #9014, issues #9015 and #9016; other/repo#9017; &#38; #9018-a; SP-${coded.id}.`, `acme/${key}`),
    { prs: [9012, 9013], items: [], bare: [done.id], coded: [{ code: 'SP', n: coded.id }], mentions: [{ n: done.id, kind: 'bare' }, { n: coded.id, kind: 'coded', code: 'SP' }] });
  // The real case: a front's next step "take #845 to the owner", the item done since.
  config.projects[key].notes = `Next: take #${done.id} (the footer) to Ana, then SP-${coded.id}; #${open.id} waits; #${other.id} is elsewhere.`;
  const text = projectSections(config, key, { at: new Date().toISOString() }).join('\n\n');
  assert.ok(text.includes(`(Where what this names stands now: item #${done.id} done; item #${coded.id} discarded. This replaces what the text above says of it.)`), text);
  assert.ok(!text.includes(`item #${open.id} `) && !text.includes(`item #${other.id} `), 'an open item, or another project\'s, was marked');
  const ctx = citeContext('', { items: planItems().filter(i => i.project === key), code: 'SP', onGithub: false });
  assert.deepEqual(citeMarks(`PR #${done.id} merged; #${done.id} too.`, ctx).marks, [], 'a number the text names as a pull request is no bare item');
  assert.deepEqual(citeMarks(`XY-${done.id}, card #${done.id}, issue #${done.id}.`, ctx).marks, [], "another project's code, a card or an issue was taken for the item");
  assert.deepEqual(citeMarks(`Item #${done.id} and SP-${coded.id}.`, ctx).marks, [`item #${done.id} done`, `item #${coded.id} discarded`]);
});
