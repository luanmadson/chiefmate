// Tests of the work someone else reviews and merges ("merge_by_owner": false; src/decisions.mjs, src/attention.mjs,
// src/pulse.mjs): its card asks the owner nothing and is never counted, has no level, no recommendation and no Approve,
// gives its follow-up (who reviews, how long, its state on GitHub, a reminder), has no stalled alert, settles by itself
// once merged or closed on GitHub, and only the owner closes it. The final review writes an opinion for the reviewer.
// Its board item waits for that review, never for the owner, wherever that is told (src/pushes.mjs othersReview).
// A made-up GitHub: nothing reaches it. Its own data folder: CHIEFMATE_DATA when given (run twice on the same one, they
// pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-third-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager, no reading of GitHub
const temp = process.env.CHIEFMATE_DATA;
const decisions = await import('../src/decisions.mjs');
const { attentionItems, checkPullRequests, pullRequestTargets, reviewOf, staleLine } = await import('../src/attention.mjs');
const { readRun, runDir, saveRun } = await import('../src/store.mjs');
const { addItem, planItem, planItems } = await import('../src/planning.mjs');
const { countedCard, managerSettles, projectPulse } = await import('../src/pulse.mjs');
const { cardOutcomes, recommendedAction } = await import('../ui/outcomes.js');
const { leadLines } = await import('../src/leads.mjs');

after(() => {
  if (own) removeTestFolder(temp);
});

// Every name is new on each run, so the same data folder can be used again.
let count = Number(String(Date.now()).slice(-8));
const next = () => ++count;
const repo = `team/site${next()}`;
const config = {
  owner: 'Ana', projects: {
    site: { name: 'Site', repository: repo, merge_by_owner: false },
    named: { name: 'Named', repository: `team/named${next()}`, merge_by_owner: false, reviewer: 'Bea' },
    shop: { name: 'Shop', repository: `ana/shop${next()}` },
  },
};
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
const hoursAgo = h => new Date(Date.now() - h * 3600_000).toISOString();
const url = n => `https://github.com/${repo}/pull/${n}`;
/** A finished run with its pull request (or a branch), and the final review's verdict in its pull request text. */
function delivered(project, { verdict = 'Recommendation: approve, the tests pass.', ended = hoursAgo(20), ...more } = {}) {
  const n = next();
  const run = { id: `third-${n}`, project, title: `Fix ${n}`, status: 'done', created: ended, ended, pullRequest: more.branch ? undefined : url(n), checks: [{ ok: true }], steps: [], ...more };
  saveRun(run);
  if (verdict) writeFileSync(path.join(runDir(run.id), 'pull-request.md'), `## Summary\n\nDone.\n\n## Manager's verdict\n\nWhat I fixed: nothing.\n\n${verdict}\n`);
  return readRun(run.id);
}
const notices = runs => attentionItems({ config, runs, items: planItems(), questions: [], backups: [], logins: [], identities: [], switches: [], twins: [] });
function cardsNow(runs) {
  const items = planItems();
  const attention = notices(runs);
  return { attention, cards: decisions.decisionCards({ config, attention, items, questions: [], prs: [], pushes: [], cleanups: [], runs }) };
}
const cardOf = (run, runs = [run]) => cardsNow(runs).cards.find(c => c.run === run.id);

test('an old run with no level of a project someone else reviews: no level, no recommendation, no Approve, never counted', () => {
  // As the real case: delivered long ago, no level, its verdict says "approve".
  const run = delivered('site', { level: undefined });
  const c = cardOf(run);
  assert.equal(c.thirdParty, true);
  assert.equal(c.approval, null, 'no level: its badge names the review instead');
  assert.deepEqual([c.approve, c.recommend, c.recommendShort, c.advice, c.change, c.hold, c.approvedBefore], [false, '', '', null, '', null, null]);
  assert.equal(recommendedAction(c), null);
  assert.deepEqual(c.opinion, { short: 'Ready to merge', text: 'Approve, the tests pass.', by: 'manager' }, 'the verdict, as an opinion for the reviewer');
  assert.match(c.detail, /^Opinion for the reviewer, by the manager:/);
  assert.doesNotMatch(c.risk, /approving/);
  assert.deepEqual([managerSettles(c), countedCard(c)], [false, false]);
  const rows = cardOutcomes(c, t);
  assert.deepEqual(rows.map(r => r.act ?? r.action), ['remind', 'discard']);
  // Never in the pulse: not in the tabs, the menu's Needs you, the project's pulse nor the manager's open cards.
  const pulse = projectPulse({ projects: [{ id: 'site', name: 'Site' }], decisions: [c] });
  assert.deepEqual([pulse.total, pulse.projects[0].needs.count, pulse.projects[0].needs.quiet, pulse.projects[0].state], [0, 0, 0, 'idle']);
  // A level given later changes nothing on the card (a level 1 is not "the manager settles it" either).
  saveRun({ ...readRun(run.id), level: 1 });
  const again = cardOf(readRun(run.id));
  assert.deepEqual([again.approval, managerSettles(again), countedCard(again)], [null, false, false]);
});

test('its follow-up: who reviews (settings, else GitHub, else someone else), how long, its state on GitHub and a reminder', async () => {
  const run = delivered('site');
  const before = cardOf(run).followUp;
  assert.deepEqual([before.reviewer, before.reviewerFrom, before.state, before.checked, before.overdue, before.since], [null, null, null, null, false, run.ended]);
  assert.equal(before.remind, 'Hi, could you take a look at this pull request when you have a moment? Thank you!');
  // The background reading asks for its review too (a made-up gh), and the card shows what it saw.
  const asked = [];
  const targets = pullRequestTargets(cardsNow([run]).attention, [run], []);
  assert.deepEqual(targets.map(x => [x.url, x.third]), [[run.pullRequest, true]]);
  await checkPullRequests(targets, config, { pr: async (u, o) => (asked.push([u, o]), { state: 'open', review: 'changes_requested', reviewers: ['bea-dev'] }), branch: async () => null });
  assert.deepEqual(asked, [[run.pullRequest, { review: true }]]);
  const c = cardOf(run);
  assert.deepEqual([c.followUp.reviewer, c.followUp.reviewerFrom, c.followUp.state], ['@bea-dev', 'github', 'changes_requested']);
  assert.ok(c.followUp.checked && c.signs.some(s => s.state === 'bad' && s.text === 'Changes requested on GitHub'));
  assert.match(c.followUp.remind, /^Hi @bea-dev, could you/);
  // The project's own setting names the reviewer first.
  const named = cardOf(delivered('named'));
  assert.deepEqual([named.followUp.reviewer, named.followUp.reviewerFrom], ['Bea', 'settings']);
  assert.equal(decisions.projectReviewer({ projects: { x: { reviewer: { name: 'Caio' } } } }, 'x'), 'Caio');
  // Over a week and still open: its reminder becomes the recommended button; approved on GitHub, no reminder needed.
  const old = delivered('named', { ended: hoursAgo(8 * 24) });
  const late = cardOf(old);
  assert.equal(late.followUp.overdue, true);
  assert.deepEqual(cardOutcomes(late, t).filter(r => r.recommended).map(r => r.act), ['remind']);
  await checkPullRequests([{ url: old.pullRequest, run: old, third: true }], config, { pr: async () => ({ state: 'open', review: 'approved', reviewers: [] }), branch: async () => null });
  assert.deepEqual([cardOf(old).followUp.state, cardOf(old).followUp.overdue], ['approved', false]);
});

test("its delivery's brief and before and after, without the line for when the owner reviews", () => {
  const run = delivered('site', { outcome: { done: ['The menu opens again'], change: 'The menu works on the phone', needs: null } });
  const c = cardOf(run);
  assert.deepEqual(c.brief.lines, ['The menu opens again', 'The menu works on the phone']);
  assert.ok(Array.isArray(c.compare));
  // The owner's own delivery keeps that line.
  assert.ok(cardOf(delivered('shop', { outcome: run.outcome })).brief.lines.includes('Nothing to do besides reviewing it.'));
});

test("gh's reading of a review: the decision, else the latest reviews; the reviewers asked, else who reviewed", () => {
  assert.deepEqual(reviewOf({ state: 'OPEN', reviewDecision: 'REVIEW_REQUIRED', reviewRequests: [{ login: 'bea' }, { name: 'Core team', slug: 'core' }], latestReviews: [] }), { state: 'open', review: null, reviewers: ['bea', 'Core team'] });
  assert.deepEqual(reviewOf({ state: 'OPEN', reviewDecision: '', reviewRequests: [], latestReviews: [{ state: 'APPROVED', author: { login: 'caio' } }] }), { state: 'open', review: 'approved', reviewers: ['caio'] });
  assert.deepEqual(reviewOf({ state: 'OPEN', reviewDecision: '', latestReviews: [{ state: 'APPROVED', author: { login: 'a' } }, { state: 'CHANGES_REQUESTED', author: { login: 'b' } }] }).review, 'changes_requested');
  assert.deepEqual(reviewOf({ state: 'MERGED' }), { state: 'merged', review: null, reviewers: [] });
  assert.deepEqual(reviewOf({}), { state: null, review: null, reviewers: [] });
});

test('no stalled alert for work someone else reviews, nor in the manager\'s call to remind the owner; the owner\'s still has one', () => {
  const theirs = delivered('site', { ended: hoursAgo(30) });
  const mine = delivered('shop', { ended: hoursAgo(30), level: 2 });
  const list = notices([theirs, mine]);
  assert.equal(list.some(i => i.id === `stale:${theirs.id}`), false);
  assert.equal(list.find(i => i.id === `stale:${mine.id}`)?.level, 'important');
  const line = staleLine([theirs, mine], 'Ana', config);
  assert.ok(line.includes(`[${mine.id}]`) && line.includes('level 2') && !line.includes(theirs.id), line);
  assert.match(staleLine([delivered('shop', { ended: hoursAgo(30) })], 'Ana', config), /no level given/);
  assert.doesNotMatch(staleLine([delivered('shop', { ended: hoursAgo(30) })], 'Ana', config), /level \?/);
  assert.equal(staleLine([theirs], 'Ana', config), '');
  // Its notice is never taken away by a seen mark (it keeps being read from GitHub) and is never "left for later".
  const notice = list.find(i => i.run === theirs.id);
  assert.deepEqual([notice.level, notice.seenable, notice.seen], ['info', false, false]);
});

test('merged or closed on GitHub, it settles by itself: the run, its card and its board item follow', async () => {
  const merged = delivered('site');
  const item = addItem({ project: 'site', title: `Linked ${next()}`, status: 'todo' }, { by: 'manager' });
  const closed = delivered('site', { plan: item.id });
  assert.equal(planItem(item.id).status, 'waiting_owner');
  const runs = () => [readRun(merged.id), readRun(closed.id)];
  const ids = cardsNow(runs()).cards.map(c => c.run);
  assert.deepEqual([ids.includes(merged.id), ids.includes(closed.id)], [true, true]);
  const states = { [merged.pullRequest]: { state: 'merged', review: null, reviewers: [] }, [closed.pullRequest]: { state: 'closed', review: null, reviewers: [] } };
  await checkPullRequests(pullRequestTargets(notices(runs()), runs(), planItems()), config, { pr: async u => states[u], branch: async () => null });
  const { cards } = cardsNow(runs());
  assert.equal(cards.some(c => [merged.id, closed.id].includes(c.run)), false);
  assert.deepEqual([readRun(merged.id).merged?.by, readRun(closed.id).discarded?.by], ['outside', 'outside']);
  assert.notEqual(planItem(item.id).status, 'waiting_owner', 'its board item no longer waits for the owner');
});

test('one hidden before this version comes back to its follow-up place', async () => {
  const run = delivered('site');
  const { markSeen } = await import('../src/attention.mjs');
  const { readState, saveState } = await import('../src/store.mjs');
  const id = `pr:${run.id}`;
  markSeen([id]);
  const state = readState();
  state.attention_archive = { ...(state.attention_archive ?? {}), [id]: { id, level: 'info', kind: 'pr', run: run.id, archived: new Date().toISOString(), reason: 'seen' } };
  saveState(state);
  const c = cardOf(run);
  assert.ok(c && !c.seen, 'shown again, not as left for later');
});

test('only the owner closes it, with its card; nothing is approved or left for later', async () => {
  // A branch someone else reviews: Close leaves it unmerged, with no call to GitHub.
  const run = delivered('site', { branch: `work/${next()}`, delivered: path.join(temp, 'no-clone') });
  const { cards } = cardsNow([run]);
  const c = cards.find(x => x.run === run.id);
  assert.deepEqual(cardOutcomes(c, t).map(r => r.label), ['Discard']);
  for (const action of ['approve', 'later']) await assert.rejects(decisions.decide({ card: c.id, action }, cards));
  const done = await decisions.decide({ card: c.id, action: 'discard' }, cards);
  assert.equal(done.done, 'discarded');
  assert.equal(readRun(run.id).discarded?.by, 'owner');
});

test('the verdict of work someone else reviews is an opinion: never an approve advice', () => {
  const read = text => decisions.verdictRecommendation(text, { forReviewer: true });
  assert.deepEqual([read('Recommendation: approve.').act, read('Recommendation: approve.').short], [null, 'Ready to merge']);
  assert.deepEqual([read('Opinion: ready with caveats: check the phone.').short, read('Opinion: ready with caveats: check the phone.').text], ['Ready, with caveats', 'Ready with caveats: check the phone.']);
  assert.equal(read('Opinion: not ready, the build fails.').short, 'Not ready');
  assert.equal(read('Parecer: pronto para juntar.').short, 'Ready to merge');
  assert.equal(decisions.verdictRecommendation('Recommendation: approve.').act, 'approve', "the owner's own verdicts are read as before");
});

test("the final reviews ask for an opinion for the reviewer, never for the owner's approval", async () => {
  const run = { id: 'r', kind: 'task', title: 'Fix', steps: [] };
  const step = { agent: 'lead', role: 'review', final: true };
  const theirs = leadLines({ run, step, agents: {}, memory: '', base: 'main', project: { merge_by_owner: false }, owner: 'Ana' }).join('\n');
  assert.match(theirs, /"Opinion:", your opinion for the reviewer/);
  assert.match(theirs, /never as a request for Ana's approval/);
  assert.doesNotMatch(theirs, /to decide the merge with Ana|ready to go to Ana /);
  const mine = leadLines({ run, step, agents: {}, memory: '', base: 'main', project: {}, owner: 'Ana' }).join('\n');
  assert.match(mine, /to decide the merge with Ana/);
  assert.match(mine, /your recommendation \(approve, or approve with caveats\)/);
  // The manager's final review, the whole text as the step gets it.
  const { promptParts } = await import('../src/runs.mjs');
  const parts = project => promptParts({
    run: { id: 'r', project: 'site', title: 'Fix', branch: 'work/fix', steps: [] }, step: { agent: 'manager', part: 'Review it.' }, project: { name: 'Site', ...project },
    finalReview: true, previous: [], changes: 'a.txt', traces: [], config: { owner: 'Ana', projects: {} }, libraries: [], base: 'main', access: {}, built: null, agents: null,
  }).flatMap(p => p.lines).join('\n');
  const review = parts({ merge_by_owner: false });
  assert.match(review, /Someone else reviews and merges this project's work, not the owner/);
  assert.match(review, /"Opinion:", your opinion for the reviewer/);
  assert.doesNotMatch(review, /for approval|recommendation \(approve/);
  assert.match(parts({}), /goes to the owner for approval[\s\S]*your recommendation \(approve, approve with caveats, or do not approve\)/);
});

test('a board item waiting on a pull request someone else reviews waits for that review, never for the owner (CH-885)', async () => {
  const { othersReview, withReview } = await import('../src/pushes.mjs');
  const news = await import('../src/sessionnews.mjs');
  const { planningLine } = await import('../src/planning.mjs');
  const { mattersText, openMatters } = await import('../src/charge.mjs');
  const waiting = (project, more = {}) => ({ id: next(), project, title: `Contest page ${next()}`, status: 'waiting_owner', pr: url(next()), ...more });
  // Its pull request on GitHub, linked by a live session or its run's: that review's, with who reviews when the settings name them.
  assert.deepEqual(othersReview(config, waiting('site')), { reviewer: null });
  assert.deepEqual(othersReview(config, waiting('named')), { reviewer: 'Bea' });
  const sent = delivered('site');
  assert.deepEqual(othersReview(config, waiting('site', { pr: null, run: sent.id }), sent), { reviewer: null });
  // The owner's: a project of theirs, a delivery not sent yet (only their OK sends it), no pull request (their action), another status.
  assert.equal(othersReview(config, waiting('shop')), null);
  const local = { id: `local-${next()}`, project: 'site', status: 'done', delivered: true };
  assert.equal(othersReview(config, waiting('site', { run: local.id }), local), null);
  assert.equal(othersReview(config, waiting('site', { pr: null })), null);
  assert.equal(othersReview(config, waiting('site', { status: 'in_progress' })), null);
  assert.deepEqual(withReview(waiting('site'), config).waitsReview, { reviewer: null });
  assert.equal(withReview(waiting('shop'), config).waitsReview, undefined);

  // The note in the project's live sessions, as the agent there reads it: that review, not the owner.
  const got = [];
  news.startSessionNews([], (project, entries) => got.push(news.newsText(entries)), () => 'Ana', () => config);
  const theirs = waiting('site');
  const mine = waiting('shop');
  news.itemChanged({ ...theirs, status: 'todo' }, theirs, 'manager');
  news.itemChanged({ ...mine, status: 'todo' }, mine, 'manager');
  news.flushSessionNews('site');
  news.flushSessionNews('shop');
  news.stopSessionNews();
  assert.match(got[0], /now waiting for a third-party review, by the manager/);
  assert.doesNotMatch(got[0], /waiting for Ana/);
  assert.match(got[1], /now waiting for Ana, by the manager/);
  const ran = run => news.runChanges(news.runMark({ ...run, status: 'running' }), news.runMark(run), run, 'Ana', config);
  assert.deepEqual(ran(sent), [`finished: its pull request waits for a third-party review (${sent.pullRequest})`]);
  const own = delivered('shop');
  assert.deepEqual(ran(own), [`finished: its delivery waits for Ana (${own.pullRequest})`]);

  // The manager's board line, the agents' open matters, the pulse and a question's card: that review, apart from the owner's.
  const item = addItem({ project: 'site', title: `Contest page ${next()}`, status: 'waiting_owner', pr: url(next()) }, { by: 'manager' });
  const parts = planningLine('Ana', config).split('. ');
  assert.ok(parts.find(p => p.startsWith("waiting for someone else's review of their pull request"))?.includes(item.title), parts.join('\n'));
  assert.ok(!(parts.find(p => p.startsWith('waiting for Ana:')) ?? '').includes(item.title), parts.join('\n'));
  const m = openMatters(config, 'site', { runs: [], items: [planItem(item.id)], sessions: [], github: null, hold: null });
  assert.deepEqual(m.plan[0].waitsReview, { reviewer: null });
  const text = mattersText(m, 'Ana');
  assert.ok(text.includes(`#${item.id} ${item.title} (waiting for review, medium priority): next, waits for someone else's review of its pull request (merge_by_owner false), not for the owner`), text);
  assert.doesNotMatch(text, /approve its delivery or act/);
  const pulseOf = (id, items) => projectPulse({ projects: [{ id, name: id }], planning: { items: items.map(i => withReview(i, config)) } });
  assert.equal(pulseOf('site', [planItem(item.id)]).boardWaiting, 0, 'Planning\'s "waits for your action here" leaves it out');
  assert.equal(pulseOf('shop', [waiting('shop')]).boardWaiting, 1);
  const q = { id: next(), question: 'Which name?', link: { plan: item.id, was: { plan: 'in_progress' } } };
  const lines = decisions.questionChanges(q, { config, items: [planItem(item.id)], runs: [] });
  assert.ok(lines.includes(`Item #${item.id} of the board: in progress → waiting for a third-party review.`), lines.join('\n'));
});
