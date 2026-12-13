// Tests of the manager's controls (docs/manager-controls.md): its reminders (src/reminders.mjs), the daily check
// (src/dailycheck.mjs) and its place in the morning summary (src/news.mjs), the local deliveries it sets aside and brings
// back (src/merge.mjs), and the memory it keeps of a project with no team lead (src/leads.mjs). Everything is made up,
// in its own data folder: CHIEFMATE_DATA when given, else a temporary one.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-controls-'));
process.env.CHIEFMATE_TEST = '1';
const temp = process.env.CHIEFMATE_DATA;

const reminders = await import('../src/reminders.mjs');
const { checkLines, checkText, replacedDeliveries, NOTES_MAX } = await import('../src/dailycheck.mjs');
const news = await import('../src/news.mjs');
const { discardLocal, localReplacement, restoreLocal } = await import('../src/merge.mjs');
const { saveRun, readRun } = await import('../src/store.mjs');
const leads = await import('../src/leads.mjs');

after(() => {
  if (own) rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
});

const DAY = 86_400_000;
const from = new Date(2026, 11, 9, 10, 0); // Wednesday, 9 December 2026, 10:00
const local = d => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()];

test('reminders: the times the manager writes', () => {
  assert.deepEqual(local(reminders.parseWhen('2026-12-15', from)), [2026, 12, 15, 8, 0], 'a day alone is at 08:00');
  assert.deepEqual(local(reminders.parseWhen('15/12 09:30', from)), [2026, 12, 15, 9, 30]);
  assert.deepEqual(local(reminders.parseWhen('15/12/2027 9h', from)), [2027, 12, 15, 9, 0]);
  assert.deepEqual(local(reminders.parseWhen('tomorrow', from)), [2026, 12, 10, 8, 0]);
  assert.deepEqual(local(reminders.parseWhen('amanhã 14:00', from)), [2026, 12, 10, 14, 0]);
  assert.deepEqual(local(reminders.parseWhen('17:00', from)), [2026, 12, 9, 17, 0], 'a time still ahead: today');
  assert.deepEqual(local(reminders.parseWhen('09:00', from)), [2026, 12, 10, 9, 0], 'a time passed: tomorrow');
  assert.deepEqual(local(reminders.parseWhen('5/1', from)), [2027, 1, 5, 8, 0], 'a day past this year, with no year: next year');
  assert.equal(reminders.parseWhen('+2h', from).getTime() - from.getTime(), 2 * 3_600_000);
  assert.equal(reminders.parseWhen('+3d', from).getTime() - from.getTime(), 3 * DAY);
  for (const bad of ['', 'banana', '31/02', '25:00', 'tomorrow noon', '2026-12-15 9:99']) assert.equal(reminders.parseWhen(bad, from), null, bad);
});

test('reminders: told once at their time, due until closed or moved', () => {
  const a = reminders.addReminder({ when: '15/12 09:30', text: 'Check  the jury', project: 'pessoal', from });
  const b = reminders.addReminder({ when: '+1h', text: 'Look at CI', quiet: true, from });
  assert.equal(a.text, 'Check the jury');
  assert.throws(() => reminders.addReminder({ when: 'someday', text: 'x' }), /Not a time/);
  assert.throws(() => reminders.addReminder({ when: '+1h', text: ' ' }), /What should/);

  assert.deepEqual(reminders.takeDueReminders(from.getTime()).map(r => r.id), [], 'nothing before its time');
  const due = reminders.takeDueReminders(from.getTime() + 2 * 3_600_000);
  assert.deepEqual(due.map(r => r.id), [b.id]);
  assert.deepEqual(reminders.takeDueReminders(from.getTime() + 3 * 3_600_000), [], 'told once');
  assert.match(reminders.reminderNews(due[0]), new RegExp(`remind done ${b.id}`));

  const line = reminders.remindersLine(from.getTime() + 3 * 3_600_000);
  assert.match(line, /due and not closed[^.]*Look at CI/);
  assert.match(line, /next: [^]*Check the jury/);

  assert.equal(reminders.moveReminder(b.id, '+1d', { from }).status, 'open', 'moved, it waits again');
  assert.equal(reminders.closeReminder(b.id, { note: 'green' }).status, 'done');
  assert.throws(() => reminders.closeReminder(b.id), /already done/);
  assert.equal(reminders.closeReminder(a.id, { status: 'canceled' }).status, 'canceled');
  assert.equal(reminders.remindersLine(), null, 'none open, no line');
  assert.equal(reminders.readReminders().length, 2, 'the closed ones stay on record');
});

test('reminders: the news always reaches the manager, and quiet ones stay out of the conversation', () => {
  assert.ok(news.NEWS_EVENTS.includes('reminder'));
  assert.equal(news.newsClass('reminder'), 'now');
  assert.equal(news.newsClass('reminder', { routine: true }), 'quiet');
});

const at = Date.parse('2026-12-20T12:00:00Z');
const iso = days => new Date(at - days * DAY).toISOString();
const run = (id, fields) => ({ id, project: 'site', title: `Run ${id}`, status: 'done', ...fields });

test('daily check: what was left standing, each with its command', () => {
  const runs = [
    run('2026-12-01-0900-a', { plan: 7, delivered: 'C:/clone', branch: 'cm/a', ended: iso(19) }),
    run('2026-12-02-0900-b', { plan: 7, pullRequest: 'https://github.com/x/y/pull/3', ended: iso(18) }),
    run('2026-12-03-0900-c', { plan: 7, delivered: 'C:/clone', branch: 'cm/c', ended: iso(17) }),
    run('2026-12-04-0900-d', { project: 'old', delivered: 'C:/clone', branch: 'cm/d', ended: iso(2) }),
    run('2026-12-05-0900-e', { delivered: 'C:/clone', branch: 'cm/e', ended: iso(10) }),
    run('2026-12-06-0900-f', { delivered: 'C:/clone', branch: 'cm/f', ended: iso(1) }),
  ];
  assert.deepEqual(replacedDeliveries(runs).map(x => [x.old.id, x.newer.id]), [['2026-12-01-0900-a', '2026-12-03-0900-c'], ['2026-12-02-0900-b', '2026-12-03-0900-c']]);
  const lines = checkLines({
    at, runs, archived: { old: 'retired' },
    items: [
      { id: 1, project: 'site', title: 'Old idea', status: 'triaged', level: 1, triaged_at: iso(9) },
      { id: 2, project: 'site', title: 'Big one', status: 'triaged', level: 3, triaged_at: iso(9) },
      { id: 3, project: 'site', title: 'Fresh', status: 'triaged', level: 1, triaged_at: iso(1) },
      { id: 4, project: 'site', title: 'Nobody looked', status: 'proposed', created: iso(3) },
      { id: 5, project: 'site', title: 'Stuck', status: 'todo', updated: iso(20) },
      { id: 6, project: 'site', title: 'Archived', status: 'todo', updated: iso(30), archived: iso(1) },
    ],
    defects: [{ id: 9, status: 'open', text: 'Something broke', last: iso(12) }, { id: 10, status: 'open', text: 'New', last: iso(1) }, { id: 11, status: 'closed', text: 'Done', last: iso(30) }],
    questions: [{ id: 4, status: 'open', question: 'Which logo?', at: iso(8) }, { id: 5, status: 'open', question: 'Today?', at: iso(1) }],
    reminders: [{ id: 1, status: 'due', text: 'Call back', due: iso(2), told: iso(2) }, { id: 2, status: 'due', text: 'Just now', due: iso(0.1), told: iso(0.1) }],
    notesChars: NOTES_MAX + 1,
  });
  const text = lines.join('\n');
  assert.match(text, /Reminders told and not closed[^\n]*#1 [^\n]*Call back/);
  assert.doesNotMatch(text, /Just now/);
  assert.match(text, /discard-delivery 2026-12-01-0900-a --replaced-by 2026-12-03-0900-c/);
  assert.match(text, /close-pr 2026-12-02-0900-b --replaced-by 2026-12-03-0900-c/);
  assert.match(text, /projects set aside: [^\n]*2026-12-04-0900-d[^\n]*retired[^\n]*discard-delivery 2026-12-04-0900-d --reason/);
  assert.match(text, /over 7 days: [^\n]*2026-12-05-0900-e/);
  assert.doesNotMatch(text, /2026-12-06-0900-f/, 'a delivery of yesterday is not named');
  assert.doesNotMatch(text, /discard-delivery 2026-12-03-0900-c/, 'the newest of an item is not named as replaced');
  assert.match(text, /#1 site "Old idea"[^\n]*#2 site "Big one"[^\n]*The 1 of level 1 are yours/);
  assert.doesNotMatch(text, /Fresh/);
  assert.match(text, /not triaged[^\n]*#4/);
  assert.match(text, /nothing moving[^\n]*#5 site "Stuck"/);
  assert.doesNotMatch(text, /Archived/);
  assert.match(text, /Open defects[^\n]*: 1 \(the oldest: #9/);
  assert.match(text, /Questions to the owner[^\n]*#4 Which logo/);
  assert.doesNotMatch(text, /Today\?/);
  assert.match(text, /notes[^\n]*past 25000/);
  assert.match(checkText(lines), /^Daily check \(put together by Chiefmate from the records, no AI\): 10 point/);
  assert.equal(checkText(checkLines({ at })), '', 'nothing standing, nothing sent');
});

test('daily check: only with the first summary of the day, inside it', async () => {
  const times = news.summaryTimes({});
  const morning = new Date(2026, 11, 9, 8, 0).getTime();
  const evening = new Date(2026, 11, 9, 18, 0).getTime();
  assert.equal(await news.morningCheck({}, times, evening), '');
  assert.equal(await news.morningCheck({ manager_daily_check: false }, times, morning), '');
  assert.equal(typeof (await news.morningCheck({}, times, morning)), 'string');
  const e = news.summaryEvent({ events: [], notes: [], olderNotes: 0 }, { at: morning, check: 'Daily check: 1 point.' });
  assert.match(e.text, /no events[\s\S]*Daily check: 1 point\./);
});

test('discard-delivery: a local delivery replaced, or of a project set aside, and back again', async () => {
  const config = { projects: { site: { name: 'Site' }, old: { name: 'Old', standing: { state: 'hibernated' } } } };
  const plan = 42;
  saveRun(run('2026-12-10-0900-old', { plan, delivered: 'C:/clone', branch: 'cm/old' }));
  saveRun(run('2026-12-11-0900-new', { plan, delivered: 'C:/clone', branch: 'cm/new' }));
  saveRun(run('2026-12-11-0900-other', { plan: 43, delivered: 'C:/clone', branch: 'cm/other' }));
  saveRun(run('2026-12-11-0900-pr', { plan, pullRequest: 'https://github.com/x/y/pull/9' }));
  saveRun(run('2026-12-12-0900-gone', { project: 'old', delivered: 'C:/clone', branch: 'cm/gone' }));
  saveRun(run('2026-12-12-0900-busy', { status: 'running', branch: 'cm/busy' }));

  await assert.rejects(discardLocal('2026-12-10-0900-old', { replacedBy: '2026-12-11-0900-new' }, config), /Say why/);
  await assert.rejects(discardLocal('2026-12-10-0900-old', { reason: 'Old' }, config), /Nothing lets you discard/);
  await assert.rejects(discardLocal('2026-12-10-0900-old', { reason: 'Old', replacedBy: '2026-12-11-0900-other' }, config), /Nothing says[^]*not in a clone/);
  await assert.rejects(discardLocal('2026-12-11-0900-pr', { reason: 'Old', replacedBy: '2026-12-11-0900-new' }, config), /close-pr/);
  await assert.rejects(discardLocal('2026-12-12-0900-busy', { reason: 'Old' }, config), /no delivery waiting/);
  assert.throws(() => localReplacement(readRun('2026-12-10-0900-old'), readRun('2026-12-10-0900-old')), /does not replace itself/);
  assert.throws(() => localReplacement(readRun('2026-12-10-0900-old'), readRun('2026-12-11-0900-other')), /Nothing says/);

  const done = await discardLocal('2026-12-10-0900-old', { reason: 'The newer run carries it', replacedBy: '2026-12-11-0900-new' }, config);
  assert.match(done.ground, /same board item #42/);
  assert.deepEqual([readRun('2026-12-10-0900-old').discarded.by, readRun('2026-12-10-0900-old').discarded.how], ['manager', 'local']);
  await assert.rejects(discardLocal('2026-12-10-0900-old', { reason: 'again', replacedBy: '2026-12-11-0900-new' }, config), /already discarded/);
  assert.match((await discardLocal('2026-12-12-0900-gone', { reason: 'Project asleep' }, config)).ground, /hibernated/);

  const back = await restoreLocal('2026-12-10-0900-old');
  assert.equal(back.run, '2026-12-10-0900-old');
  assert.equal(readRun('2026-12-10-0900-old').discarded, undefined);
  await assert.rejects(restoreLocal('2026-12-10-0900-old'), /not discarded/);
});

test('discard-delivery of a run a newer one of the same item replaced: the item keeps following the newer run', async () => {
  const { addItem, planItems } = await import('../src/planning.mjs');
  const config = { projects: { site: { name: 'Site' } } };
  const item = addItem({ project: 'site', title: `Replaced work ${Date.now()}` });
  saveRun(run('2026-12-07-1708-first', { plan: item.id, delivered: 'C:/clone', branch: 'cm/first' }));
  saveRun(run('2026-12-09-1127-second', { plan: item.id, delivered: 'C:/clone', branch: 'cm/second' }));
  const now = () => planItems().find(i => i.id === item.id);
  assert.deepEqual([now().run, now().status], ['2026-12-09-1127-second', 'waiting_owner']);
  await discardLocal('2026-12-07-1708-first', { reason: 'The newer run carries it', replacedBy: '2026-12-09-1127-second' }, config);
  assert.deepEqual([now().run, now().status], ['2026-12-09-1127-second', 'waiting_owner'], 'the item went back to the older run, or to a decision');
  // An older run saved again (its status read once more) does not take the item back either; merged, it does.
  saveRun({ ...readRun('2026-12-07-1708-first') });
  assert.equal(now().run, '2026-12-09-1127-second');
});

test("discard-delivery on the owner's word: their words in the conversation, or their answer on a question about the run", async () => {
  const config = { projects: { site: { name: 'Site' } } };
  const stamp = new Date().toISOString();
  saveRun(run('2026-12-12-0815-word', { mission: 'mails', delivered: 'C:/clone', branch: 'cm/word' }));
  saveRun(run('2026-12-12-0815-card', { mission: 'mails', delivered: 'C:/clone', branch: 'cm/card' }));
  saveRun(run('2026-12-12-0815-mine', { delivered: 'C:/clone', branch: 'cm/mine' }));
  const conversation = [{ who: 'you', text: 'Ok, descarte. Aceitei os 600.', at: stamp }, { who: 'chiefmate', text: 'Pode descartar tudo', at: stamp }];
  const questions = [
    { id: 159, status: 'answered', answer: 'Descartar', answered_at: stamp, link: { run: '2026-12-12-0815-card' } },
    { id: 160, status: 'answered', answer: 'Apagar', answered_at: stamp, link: { run: '2026-12-12-0815-other' } },
    { id: 161, status: 'closed', answer: null, link: { run: '2026-12-12-0815-word' } },
  ];
  const ask = { conversation, questions };

  await assert.rejects(discardLocal('2026-12-12-0815-word', { reason: 'Old', ownerSaid: 'pode descartar tudo' }, config, ask), /not in the owner's messages[^]*question about/, "the manager's own words are not the owner's");
  const said = await discardLocal('2026-12-12-0815-word', { reason: 'The next reading has it', ownerSaid: 'ok, descarte' }, config, ask);
  assert.match(said.ground, /the owner said "ok, descarte"/);
  assert.deepEqual([said.discarded.by, said.discarded.ownerSaid], ['manager', 'ok, descarte']);

  await assert.rejects(discardLocal('2026-12-12-0815-card', { reason: 'Old', ownerSaid: 'Apagar' }, config, ask), /not in the owner's messages/, "an answer on another run's question does not count");
  const answered = await discardLocal('2026-12-12-0815-card', { reason: 'The next reading has it', ownerSaid: 'Descartar' }, config, ask);
  assert.match(answered.ground, /answered "Descartar" on question #159/);

  await assert.rejects(discardLocal('2026-12-12-0815-mine', { reason: 'Old' }, config, ask), /Nothing lets you discard[^]*--owner-said/);
  assert.match((await discardLocal('2026-12-12-0815-mine', { reason: 'Not needed', by: 'owner' }, config, ask)).ground, /the owner's own command/);
});

test('discard-delivery by git: commits carried to another branch, or a later round of the same mission that redid it', async () => {
  const { execFileSync } = await import('node:child_process');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const clone = path.join(temp, `clone-${Date.now()}`);
  mkdirSync(clone, { recursive: true });
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com' };
  const git = (...args) => execFileSync('git', args, { cwd: clone, encoding: 'utf8', windowsHide: true, stdio: 'pipe', env }).trim();
  const commit = (files, message) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(path.join(clone, name), text);
    git('add', '.');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  const base = commit({ 'pending.md': '- one\n', 'log.md': '- start\n', 'readme.md': '# Mine\n' }, 'Start');
  const branchAt = (name, from, files) => { git('checkout', '-q', '-b', name, from); commit(files, name); git('checkout', '-q', 'main'); };
  // Two rounds of a daily reading, each rewriting the same two files; a third round that changed only one of them.
  branchAt('wip/mails-5', base, { 'pending.md': '- one\n- two\n', 'log.md': '- start\n- 12/12\n' });
  branchAt('wip/mails-6', base, { 'pending.md': '- one\n- two\n- three\n', 'log.md': '- start\n- 13/12\n' });
  git('merge', '-q', '--no-ff', '--no-edit', 'refs/heads/wip/mails-6');
  const later = git('rev-parse', 'HEAD');
  branchAt('wip/mails-7', later, { 'pending.md': '- four\n' });
  git('merge', '-q', '--no-ff', '--no-edit', 'refs/heads/wip/mails-7');
  // An article a day: each round adds a file of its own.
  branchAt('wip/article-1', base, { 'one.md': 'First\n' });
  branchAt('wip/article-2', base, { 'two.md': 'Second\n' });
  git('merge', '-q', '--no-ff', '--no-edit', 'refs/heads/wip/article-2');
  // Two deliveries joined: the second branch carries the first one's commits.
  branchAt('luan/idecan', base, { 'idecan.md': 'IDECAN\n' });
  git('checkout', '-q', '-b', 'luan/vunesp', 'refs/heads/luan/idecan');
  commit({ 'vunesp.md': 'VUNESP\n' }, 'VUNESP');
  git('checkout', '-q', 'main');

  const config = { projects: { home: { name: 'Home', local_clone: clone } } };
  const delivery = (id, fields) => saveRun({ id, project: 'home', title: id, status: 'done', delivered: clone, base: 'main', ...fields });
  delivery('2026-12-12-0815-mails', { mission: 'mails', branch: 'wip/mails-5', baseCommit: base });
  delivery('2026-12-13-0815-mails', { mission: 'mails', branch: 'wip/mails-6', baseCommit: base, merged: { by: 'manager', how: 'local' } });
  delivery('2026-12-14-0815-mails', { mission: 'mails', branch: 'wip/mails-7', baseCommit: later, merged: { by: 'manager', how: 'local' } });
  delivery('2026-12-11-0930-article', { mission: 'articles', branch: 'wip/article-1', baseCommit: base });
  delivery('2026-12-12-0930-article', { mission: 'articles', branch: 'wip/article-2', baseCommit: base, merged: { by: 'owner', how: 'local' } });
  delivery('2026-12-10-0930-article', { mission: 'articles', branch: 'wip/article-2', baseCommit: base, merged: { by: 'owner', how: 'local' } });
  delivery('2026-12-09-1127-idecan', { branch: 'luan/idecan', baseCommit: base });
  delivery('2026-12-09-1127-vunesp', { branch: 'luan/vunesp', baseCommit: base });
  delivery('2026-12-15-0815-mails', { mission: 'mails', branch: 'wip/mails-8', baseCommit: later });

  await assert.rejects(discardLocal('2026-12-12-0815-mails', { reason: 'Old', replacedBy: '2026-12-14-0815-mails' }, config), /did not change log\.md/, 'a later round that skipped a file');
  await assert.rejects(discardLocal('2026-12-11-0930-article', { reason: 'Old', replacedBy: '2026-12-10-0930-article' }, config), /not a later round/, 'an earlier round never replaces a later one');
  await assert.rejects(discardLocal('2026-12-11-0930-article', { reason: 'Old', replacedBy: '2026-12-12-0930-article' }, config), /did not change one\.md/, 'an article a day is never replaced by the next one');
  await assert.rejects(discardLocal('2026-12-12-0815-mails', { reason: 'Old', replacedBy: '2026-12-09-1127-vunesp' }, config), /not rounds of one mission/);
  await assert.rejects(discardLocal('2026-12-12-0815-mails', { reason: 'Old', replacedBy: '2026-12-15-0815-mails' }, config), /no work delivered|not merged/);

  const round = await discardLocal('2026-12-12-0815-mails', { reason: 'The reading of 13/12 reread it all', replacedBy: '2026-12-13-0815-mails' }, config);
  assert.match(round.ground, /later round of the mission mails, merged, that changed every file this one did \(log\.md, pending\.md\)/);
  const carried = await discardLocal('2026-12-09-1127-idecan', { reason: 'Joined to VUNESP', replacedBy: '2026-12-09-1127-vunesp' }, config);
  assert.match(carried.ground, /its commits are all in luan\/vunesp/);
  assert.equal(readRun('2026-12-09-1127-idecan').discarded.replacedBy, '2026-12-09-1127-vunesp');
});

test('project memory with no team lead: dated lines, no repeats, within its ceiling', () => {
  const id = `memo-${Date.now()}`;
  const at = new Date('2026-12-09T12:00:00Z');
  assert.equal(leads.addMemoryLine(id, 'Planos never leaves the bar', { source: 'owner, 09/12', at }).added, true);
  assert.equal(leads.addMemoryLine(id, 'Planos never leaves the bar').added, false);
  leads.addMemoryLine(id, 'The counts come from the page, never from memory', { at });
  assert.equal(leads.readMemory(id), '- 2026-12-09 Planos never leaves the bar (owner, 09/12)\n- 2026-12-09 The counts come from the page, never from memory');
  assert.throws(() => leads.addMemoryLine(id, ' '), /What should/);
  const blank = `${id}-blank`;
  leads.saveMemory(blank, '# Decisions\n\n- one\n\n- two\n- three');
  assert.equal(leads.removeMemoryLine(blank, 3), '- two', 'numbered as the list shows them, blank lines left out');
  assert.equal(leads.readMemory(blank), '# Decisions\n\n- one\n\n- three');
  assert.match(leads.removeMemoryLine(id, 1), /Planos/);
  assert.equal(leads.removeMemoryLine(id, 5), null);
  for (let i = 0; i < 60; i++) leads.addMemoryLine(id, `Fact ${i} ${'x'.repeat(380)}`);
  const whole = leads.readMemory(id);
  assert.ok(whole.length > 20_000 && whole.includes('Fact 0 ') && whole.includes('Fact 59 '), 'no ceiling: every line kept');
});

test("the daily check names an agent's text past its size, for the owner to shorten; one under it, not", async () => {
  const { AGENT_TEXT_MAX, agentTexts } = await import('../src/dailycheck.mjs');
  const at = Date.parse('2026-12-10T12:00:00Z');
  const big = { agent: 'generalist', name: 'Daniel', chars: AGENT_TEXT_MAX + 1, projects: ['site'], parts: [['crew.generalist.extra_instructions', 20000], ['projects.site.notes', 9000]] };
  const text = checkLines({ at, agentTexts: [big, { agent: 'writer', name: 'Bea', chars: AGENT_TEXT_MAX, projects: ['site'], parts: [] }] }).join('\n');
  assert.match(text, new RegExp(`past ${AGENT_TEXT_MAX} characters[^\\n]*Daniel \\(generalist\\) in site: ${AGENT_TEXT_MAX + 1} \\(the largest parts: crew.generalist.extra_instructions 20000, projects.site.notes 9000\\)[^\\n]*Only the owner shortens them`));
  assert.doesNotMatch(text, /Bea/, 'one at the size is not named');
  // From the settings: the role's file, the installation's notes for it, the project's notes and its notes there.
  const config = {
    owner: 'Mira', language: 'en',
    crew: { generalist: { extra_instructions: 'x'.repeat(AGENT_TEXT_MAX) } },
    projects: {
      site: { name: 'Site', notes: 'n'.repeat(2000), agent_notes: { generalist: 'a'.repeat(200) }, crew: { generalist: { name: 'Daniel' } } },
      small: { name: 'Small', crew: { generalist: { name: 'Daniel' } } },
    },
  };
  const [daniel] = (await agentTexts(config)).filter(a => a.agent === 'generalist');
  assert.deepEqual(daniel.projects, ['site'], 'at its largest, in the project with the most');
  assert.ok(daniel.chars > AGENT_TEXT_MAX + 2200, String(daniel.chars));
  assert.deepEqual(daniel.parts.map(([where]) => where).slice(0, 2), ['crew.generalist.extra_instructions', 'projects.site.notes']);
  // Its memory in the project counts too: kept whole, it may grow past what it had.
  const { agentKey, saveAgentMemory } = await import('../src/agents.mjs');
  saveAgentMemory(agentKey(config, 'site', 'generalist'), 'site', `- ${'m'.repeat(998)}`);
  const [again] = (await agentTexts(config)).filter(a => a.agent === 'generalist');
  assert.equal(again.chars, daniel.chars + 1000);
  assert.deepEqual(again.parts[2], ['its pitfalls in site', 1000]);
});
