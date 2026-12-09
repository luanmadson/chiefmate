// Tests of what became, on GitHub, of the deliveries someone else reviews (src/ongithub.mjs, through the background
// reading of src/attention.mjs and the cards of src/decisions.mjs): a closing's comment that names the merge taking the
// work in makes it "accepted" until that commit is in GitHub's main, then merged; the manager marks what that reading
// misses; a delivery sent another way is linked to its pull request; a send that waits for another pull request is not
// the owner's until that one is in, and the manager's preview after it.
// No network: the reading's GitHub is a stand-in given to checkPullRequests ("ask"), and the commands' gh a function;
// any other call of gh would fail. Its own data folder: CHIEFMATE_DATA when given, else a temporary one removed at
// the end.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-ongithub-'));
const temp = process.env.CHIEFMATE_DATA;
const scene = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-ongithub-scene-'));
// No reading in the background (attentionItems reads only with a stand-in then, and there is none): each test reads
// with its own. A gh that always fails, should anything reach for it.
const noGh = path.join(scene, 'no-gh.mjs');
writeFileSync(noGh, "console.error('no GitHub in this test'); process.exit(1);\n");
delete process.env.CHIEFMATE_PR_STATES;
Object.assign(process.env, { CHIEFMATE_SMOKE: '1', CHIEFMATE_GH: noGh });

const decisions = await import('../src/decisions.mjs');
const { attentionItems, checkPullRequests, pullRequestReview, pullRequestTargets, readAgain, waitTargets } = await import('../src/attention.mjs');
const { acceptanceOf, findSent, linkByHand, linkRun, markAccepted, matterSent, mergeCommitIn, setWait, withAcceptance } = await import('../src/ongithub.mjs');
const { NEWS_CLASSES, NEWS_EVENTS } = await import('../src/news.mjs');
const { ownerOnly } = await import('../src/server.mjs');
const { readRun, saveRun } = await import('../src/store.mjs');
const { planItems } = await import('../src/planning.mjs');
const { countedCard, toSend } = await import('../src/pulse.mjs');
const { cardOutcomes } = await import('../ui/outcomes.js');
const { kindOf } = await import('../ui/needs.js');

after(() => {
  rmSync(scene, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

// "site": someone else reviews and merges its work; "shop": the owner's own repository.
const config = {
  owner: 'Ana', language: 'en', projects: {
    site: { name: 'Site', repository: 'https://github.com/acme/site', deliver: 'local', local_clone: path.join(scene, 'site'), main_branch: 'main', merge_by_owner: false },
    shop: { name: 'Shop', repository: 'acme/shop', deliver: 'local', local_clone: path.join(scene, 'shop'), main_branch: 'main' },
  },
};
const named = { ...config, projects: { ...config.projects, site: { ...config.projects.site, reviewer: 'Rui' } } };
const url = n => `https://github.com/acme/site/pull/${n}`;

let count = Number(String(Date.now()).slice(-7));
const next = () => ++count;
const made = [];

/** A finished run delivered locally to the project's clone, not sent; "fields" on top (its pull request, ...). */
function delivered(project = 'site', fields = {}) {
  const id = `gh-${next()}`;
  const ended = new Date(Date.now() - 3600_000).toISOString();
  saveRun({
    id, project, title: 'Fix the header', status: 'done', created: ended, ended, branch: `ana/fix-${next()}`, base: 'main', delivered: config.projects[project].local_clone,
    checks: [{ command: 'npm test', ok: true }], steps: [{ agent: 'generalist', status: 'done', report: 'Done.' }],
    review: { agent: 'manager', status: 'done', report: 'What changed: the header.\n\nRecommendation: approve, it reads well.' },
    prOutcome: { title: 'Fix the header', done: ['The header reads well on phones.'], change: 'The header fits small screens.', needs: '' },
    ...fields,
  });
  made.push(id);
  return readRun(id);
}

const listAll = () => made.map(id => readRun(id)).filter(Boolean);
const notices = (cfg = config) => attentionItems({ config: cfg, runs: listAll(), items: planItems(), questions: [], backups: [], logins: [], identities: [], switches: [], twins: [] });
const cardsNow = (cfg = config) => decisions.decisionCards({ config: cfg, attention: notices(cfg), items: planItems(), questions: [], prs: [], pushes: [], cleanups: [], runs: listAll() });
const cardOf = (run, cfg = config) => cardsNow(cfg).find(c => c.run === run.id);
const decide = (run, action) => decisions.decide({ card: cardOf(run).id, action }, cardsNow(), { config });
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);

/** GitHub for the reading: each pull request's state, its closing, which commits are in main, what a delivery went out in. */
function reader({ prs = {}, closings = {}, inBase = {}, found = {} } = {}) {
  const calls = { pr: [], closing: [], inBase: [], find: [] };
  return {
    calls,
    pr: async u => (calls.pr.push(u), prs[u] ?? { state: 'open', review: null, reviewers: [] }),
    branch: async () => null,
    closing: async u => (calls.closing.push(u), closings[u] ?? null),
    inBase: async (repo, base, commit) => (calls.inBase.push(commit), inBase[commit] ?? false),
    find: async run => (calls.find.push(run.id), found[run.id] ?? null),
  };
}
/** One reading of what the notices and the waits show, as the app's background does it. */
const read = ask => checkPullRequests([...pullRequestTargets(notices(), listAll(), planItems()), ...waitTargets(listAll())], config, ask);
const CLOSED = '2026-11-20T15:00:00Z';
const said = (login, authorAssociation, createdAt, body) => ({ author: { login }, authorAssociation, createdAt, body });
const closing = (comments, fields = {}) => ({ state: 'CLOSED', closedAt: CLOSED, author: { login: 'ana' }, baseRefName: 'main', comments, ...fields });
const shut = { state: 'closed', review: null, reviewers: [] };
// gh for the commands: a pull request of the address it is asked about.
const viewGh = async args => ({ code: 0, output: JSON.stringify({ url: args[2], number: Number(args[2].split('/').pop()), state: 'OPEN', title: 'Fix the header' }) });

test('the merge commit a closing names, and whose closing says it', () => {
  assert.equal(mergeCommitIn('Merged into our main through our task flow (task 12, merge 1a2b3c4), with your commits.'), '1a2b3c4');
  assert.equal(mergeCommitIn('Entrou na main pelo nosso fluxo (tarefa 31, merge 5D6E7F8), com os seus commits.'), '5d6e7f8');
  // Another commit after it, or before it: the one after "merge".
  assert.equal(mergeCommitIn('Incorporado à main pela tarefa 40 (merge 0a0b0c1). Ajustes da revisão no commit 9f8e7d6.'), '0a0b0c1');
  assert.equal(mergeCommitIn('O commit 4c5d6e7f80 entrou por cherry-pick (a1b2c3d4e5, merge 7e8f9a0).'), '7e8f9a0');
  assert.equal(mergeCommitIn('Merged as 5e6f7a8b9c, thanks!'), '5e6f7a8b9c');
  // No "merge": the only commit of a text that names the base branch.
  assert.equal(mergeCommitIn('Trouxemos para a main em 3b4c5d6 (tarefa 52).'), '3b4c5d6');
  assert.equal(mergeCommitIn('Landed on trunk as 3b4c5d6.', 'trunk'), '3b4c5d6');
  // Nothing to go by: two commits and no "merge", one but no base branch, none, a date.
  assert.equal(mergeCommitIn('main now has 3b4c5d6 and 1234abc.'), null);
  assert.equal(mergeCommitIn('See 3b4c5d6 for the other fix.'), null);
  assert.equal(mergeCommitIn('Fechando: o merge entrou por outro caminho.'), null);
  assert.equal(mergeCommitIn('Closed on 20261208: main moved on.'), null);

  // The closing's own comment, by the repository's side: its author, its time, the commit.
  const a = acceptanceOf(closing([said('rui', 'OWNER', '2026-11-20T14:30:00Z', 'Approved: it goes in through our flow.'), said('rui', 'OWNER', CLOSED, 'In our main through our flow (task 31, merge 5d6e7f8). Thank you!')]));
  assert.deepEqual([a.by, a.at, a.commit, a.said], ['rui', '2026-11-20T15:00:00.000Z', '5d6e7f8', 'In our main through our flow (task 31, merge 5d6e7f8). Thank you!']);
  // A member or a collaborator speaks for the repository too, written a little after the closing; the base branch is the pull request's.
  assert.equal(acceptanceOf(closing([said('bia', 'MEMBER', '2026-11-20T15:07:00Z', 'merge 5d6e7f8')])).commit, '5d6e7f8');
  assert.equal(acceptanceOf(closing([said('rui', 'COLLABORATOR', CLOSED, 'Now in develop at 0a1b2c3.')], { baseRefName: 'develop' })).commit, '0a1b2c3');
  // Never the pull request's author, someone outside the repository, a comment two days later, nor one with no commit.
  assert.equal(acceptanceOf(closing([said('ana', 'OWNER', CLOSED, 'merge 5d6e7f8')])), null);
  assert.equal(acceptanceOf(closing([said('bia', 'CONTRIBUTOR', CLOSED, 'merge 5d6e7f8')])), null);
  assert.equal(acceptanceOf(closing([said('rui', 'OWNER', '2026-11-22T15:00:00Z', 'merge 5d6e7f8')])), null);
  assert.equal(acceptanceOf(closing([said('rui', 'OWNER', CLOSED, 'Closing: the merge was done already.')])), null);
  // Open, or with no closing time: nothing to read.
  assert.equal(acceptanceOf({ ...closing([said('rui', 'OWNER', CLOSED, 'merge 5d6e7f8')]), state: 'OPEN' }), null);
  assert.equal(acceptanceOf({ ...closing([said('rui', 'OWNER', CLOSED, 'merge 5d6e7f8')]), closedAt: null }), null);
});

test("a pull request the reviewer took in through their own flow: accepted until its merge commit is in GitHub's main, then merged", async () => {
  const run = delivered('site', { pullRequest: url(11) });
  const ask = reader({ prs: { [url(11)]: shut }, closings: { [url(11)]: closing([said('rui', 'OWNER', CLOSED, 'In our main through our flow (task 44, merge 2f3e4d5).')]) } });
  await read(ask);
  assert.equal(pullRequestReview(url(11)).state, 'accepted');
  assert.deepEqual([pullRequestReview(url(11)).accepted.commit, pullRequestReview(url(11)).accepted.inBase], ['2f3e4d5', false]);
  assert.deepEqual(ask.calls.inBase, ['2f3e4d5']);
  const kept = readRun(run.id).prAccepted;
  assert.deepEqual([kept.by, kept.commit, kept.how], ['rui', '2f3e4d5', 'comment']);
  // Its card informs: who took it in (the settings' name first), no Remind nor Close; it stays, never counted.
  let c = cardOf(run);
  assert.deepEqual([c.followUp.state, c.followUp.say], ['accepted', "Accepted by @rui, still outside GitHub's main"]);
  assert.equal(cardOf(run, named).followUp.say, "Accepted by Rui, still outside GitHub's main");
  // GitHub names no reviewer: who wrote the closing reviewed it.
  assert.deepEqual([c.followUp.reviewer, c.followUp.reviewerFrom, cardOf(run, named).followUp.reviewer], ['@rui', 'github', 'Rui']);
  assert.deepEqual([c.followUp.accepted.commit, c.followUp.remind, c.followUp.overdue], ['2f3e4d5', '', false]);
  assert.deepEqual(cardOutcomes(c, t), []);
  assert.equal(countedCard(c), false);
  assert.equal(notices().find(i => i.id === `pr:${run.id}`).level, 'info');
  // Read again later, its closing kept: only whether the commit is in main yet.
  const again = reader({ inBase: { '2f3e4d5': true } });
  const merged = await withAcceptance(url(11), shut, pullRequestReview(url(11)), again, {});
  assert.deepEqual([merged.state, merged.accepted.inBase, again.calls.closing.length], ['merged', true, 0]);
  // GitHub out of reach for a reading: the run keeps it, and the card still says it.
  readAgain(url(11));
  await read(reader({ prs: { [url(11)]: { state: null } } }));
  assert.equal(readRun(run.id).prAccepted.commit, '2f3e4d5');
  assert.deepEqual([cardOf(run).followUp.state, cardOf(run).followUp.say], ['accepted', "Accepted by @rui, still outside GitHub's main"]);
  // In main: merged, and its run with it, its acceptance kept on it.
  readAgain(url(11));
  await read(reader({ prs: { [url(11)]: shut }, closings: { [url(11)]: closing([said('rui', 'OWNER', CLOSED, 'merge 2f3e4d5')]) }, inBase: { '2f3e4d5': true } }));
  assert.equal(pullRequestReview(url(11)).state, 'merged');
  notices();
  assert.equal(readRun(run.id).merged?.by, 'outside');
  assert.equal(readRun(run.id).prAccepted.commit, '2f3e4d5');
  assert.equal(cardOf(run), undefined);
  // Merged on GitHub itself, a closing is never read.
  const plain = delivered('site', { pullRequest: url(19) });
  const gh = reader({ prs: { [url(19)]: { state: 'merged', review: null, reviewers: [] } } });
  await read(gh);
  assert.ok(!gh.calls.closing.includes(url(19)));
  notices();
  assert.equal(readRun(plain.id).merged?.by, 'outside');
});

test("the manager's mark: accepted when the closing doesn't say it, not accepted when misread, or the reading again", async () => {
  const run = delivered('site', { pullRequest: url(12) });
  const ask = reader({ prs: { [url(12)]: shut }, closings: { [url(12)]: closing([said('rui', 'OWNER', CLOSED, 'Closing here: the merge was done already.')]) } });
  await read(ask);
  notices();
  assert.equal(readRun(run.id).discarded?.by, 'outside');
  // Accepted, with its merge commit: read again from scratch, its run open again and then accepted.
  const r = await markAccepted({ pr: url(12), commit: 'ABC1234' }, config, { gh: viewGh });
  assert.deepEqual([r.url, r.mark.accepted, r.mark.commit, r.mark.by], [url(12), true, 'abc1234', 'manager']);
  assert.deepEqual(readAgain(r.url), [run.id]);
  assert.equal(readRun(run.id).discarded, undefined);
  await read(ask);
  let c = cardOf(run);
  assert.deepEqual([c.followUp.state, c.followUp.say], ['accepted', "Accepted by the reviewer, still outside GitHub's main"]);
  assert.equal(readRun(run.id).prAccepted.how, 'manager');
  // Not accepted after all: as GitHub says, closed, and discarded again.
  await markAccepted({ run: run.id, not: true }, config, { gh: viewGh });
  readAgain(url(12));
  await read(ask);
  notices();
  assert.equal(readRun(run.id).discarded?.by, 'outside');
  assert.equal(readRun(run.id).prAccepted, undefined);
  // No mark: the reading decides again.
  assert.equal((await markAccepted({ pr: url(12), clear: true }, config, { gh: viewGh })).mark, null);
  // Refused: the owner's own repository, a commit that is none, two marks at once, a run that follows nothing.
  await assert.rejects(markAccepted({ pr: 'acme/shop#3' }, config, { gh: viewGh }), /not the repository of a project someone else reviews/);
  await assert.rejects(markAccepted({ pr: url(12), commit: 'xyz' }, config, { gh: viewGh }), /7 to 40 hexadecimal/);
  await assert.rejects(markAccepted({ pr: url(12), commit: 'abc1234', not: true }, config, { gh: viewGh }), /One of --commit, --not or --clear/);
  await assert.rejects(markAccepted({ run: delivered('site').id }, config, { gh: viewGh }), /follows no pull request yet/);
});

test('a delivery sent another way: found on GitHub and linked, at most every half hour; by hand when the reading cannot', async () => {
  const run = delivered('site');
  const mine = delivered('shop');
  assert.equal(cardOf(run).followUp.state, 'unsent');
  const ask = reader({ found: { [run.id]: { url: url(13), number: 13, how: 'branch' } }, prs: { [url(13)]: { state: 'open', review: null, reviewers: ['rui'] } } });
  await read(ask);
  assert.deepEqual([readRun(run.id).pullRequest, readRun(run.id).prLink.how, readRun(run.id).prLink.by], [url(13), 'branch', 'chiefmate']);
  // The owner's own deliveries are never looked for.
  assert.ok(!ask.calls.find.includes(mine.id));
  await read(ask);
  const c = cardOf(run);
  assert.deepEqual([c.followUp.state, c.send, c.followUp.link.how, toSend(c)], ['open', null, 'branch', false]);
  // Not found: not looked for again within the half hour.
  const lone = delivered('site');
  const looks = reader();
  await read(looks);
  await read(looks);
  assert.equal(looks.calls.find.filter(id => id === lone.id).length, 1);

  // findSent: its branch's pull request at its tip (the newest), else the oldest that holds the tip; only the project's repository.
  const gh = async args => ({
    code: 0,
    output: args.includes('--head')
      ? JSON.stringify([{ url: url(20), number: 20, headRefOid: 'tip1' }, { url: url(21), number: 21, headRefOid: 'tip1', title: 'Fit the header' }, { url: url(22), number: 22, headRefOid: 'old' }])
      : JSON.stringify([{ url: url(30), number: 30 }, { url: url(25), number: 25, title: '  Fit   the header ' }]),
  });
  assert.deepEqual(await findSent(lone, config, { gh, home: async () => ({ tip: 'tip1' }) }), { url: url(21), number: 21, how: 'branch', title: 'Fit the header' });
  assert.deepEqual(await findSent(lone, config, { gh, home: async () => ({ tip: 'tip2' }) }), { url: url(25), number: 25, how: 'commit', title: 'Fit the header' });
  const elsewhere = async () => ({ code: 0, output: JSON.stringify([{ url: 'https://github.com/acme/shop/pull/4', number: 4, headRefOid: 'tip1' }]) });
  assert.equal(await findSent(lone, config, { gh: elsewhere, home: async () => ({ tip: 'tip1' }) }), null);
  assert.equal(await findSent(lone, config, { gh, home: async () => null }), null);

  // By hand: "#n" of the project's repository; once only; undone, its Send again and the reading leaves it alone.
  const r = await linkByHand({ run: lone.id, pr: '#14' }, config, { gh: viewGh });
  assert.deepEqual([r.done, r.url, r.number, readRun(lone.id).prLink.how], ['linked', url(14), 14, 'hand']);
  await assert.rejects(linkByHand({ run: lone.id, pr: '#15' }, config, { gh: viewGh }), /already follows/);
  const u = await linkByHand({ run: lone.id, clear: true }, config, { gh: viewGh });
  assert.deepEqual([u.done, u.url, readRun(lone.id).pullRequest, readRun(lone.id).prLink.none], ['unlinked', url(14), undefined, true]);
  assert.equal(cardOf(lone).followUp.state, 'unsent');
  assert.equal(linkRun(lone.id, { url: url(14), number: 14, how: 'branch' }), null);
  assert.equal(readRun(lone.id).pullRequest, undefined);
  // Refused: another repository's pull request, the owner's own project, a delivery already sent by its card.
  await assert.rejects(linkByHand({ run: delivered('site').id, pr: 'acme/shop#2' }, config, { gh: viewGh }), /not of the project's repository/);
  await assert.rejects(linkByHand({ run: mine.id, pr: '#2' }, config, { gh: viewGh }), /not a local delivery of a project someone else reviews/);
  await assert.rejects(linkByHand({ run: delivered('site', { pullRequest: url(40) }).id, pr: '#41' }, config, { gh: viewGh }), /already follows/);
});

test("a send that waits for another pull request: not the owner's until that one is in GitHub's main and the manager's preview after it", async () => {
  const run = delivered('site');
  const w = await setWait({ run: run.id, pr: url(16) }, config, { gh: viewGh });
  assert.deepEqual([w.done, w.url, w.number], ['waiting', url(16), 16]);
  let c = cardOf(run);
  assert.deepEqual([c.followUp.state, c.send, c.followUp.say], ['waiting', null, "Waiting for PR #16 to be in GitHub's main"]);
  assert.deepEqual([toSend(c), countedCard(c), kindOf(c)], [false, false, 'third-party']);
  assert.deepEqual(cardOutcomes(c, t).map(o => o.action ?? o.act), ['discard']);
  let n = notices().find(i => i.id === `pr:${run.id}`);
  assert.deepEqual([n.level, n.title], ['info', 'Waiting for another pull request first']);
  await assert.rejects(decide(run, 'send'), /does not take that action/);
  // Merged on GitHub: the wait is over; the send waits for the manager's preview made after it.
  await read(reader({ prs: { [url(16)]: { state: 'merged', review: null, reviewers: [] } } }));
  const over = readRun(run.id).waitsFor.over;
  assert.ok(over);
  c = cardOf(run);
  assert.deepEqual([c.followUp.state, c.followUp.say, countedCard(c)], ['waiting', "PR #16 is in GitHub's main: the manager brings this delivery up to date and writes its text", false]);
  const preview = at => ({ title: 'Make the header fit', body: 'It fits.\n', tip: 'a'.repeat(40), base: 'main', repo: 'acme/site', branch: run.branch, at, until: new Date(Date.parse(at) + 3600_000).toISOString(), by: 'manager' });
  saveRun({ ...readRun(run.id), prPreview: preview(new Date(Date.parse(over) - 60_000).toISOString()) });
  assert.equal(cardOf(run).followUp.state, 'waiting');
  saveRun({ ...readRun(run.id), prPreview: preview(new Date(Date.now() + 1000).toISOString()) });
  c = cardOf(run);
  assert.deepEqual([c.followUp.state, c.send.preview.state, countedCard(c), toSend(c)], ['unsent', 'ready', true, true]);
  n = notices().find(i => i.id === `pr:${run.id}`);
  assert.deepEqual([n.level, n.title], ['important', 'Waiting for your OK to send']);

  // Closed without going in: told on the card, and the manager decides; --clear gives the Send back.
  const other = delivered('site');
  await setWait({ run: other.id, pr: url(17) }, config, { gh: viewGh });
  await read(reader({ prs: { [url(17)]: shut }, closings: { [url(17)]: closing([said('rui', 'OWNER', CLOSED, 'Not taking this one.')]) } }));
  assert.ok(readRun(other.id).waitsFor.closed);
  assert.equal(cardOf(other).followUp.say, 'PR #17 was closed without going in: the manager decides what this delivery waits for');
  const cl = await setWait({ run: other.id, clear: true }, config, { gh: viewGh });
  assert.deepEqual([cl.done, readRun(other.id).waitsFor, readRun(other.id).waited.pr, cardOf(other).followUp.state], ['wait_cleared', undefined, url(17), 'unsent']);
  // Accepted, its merge commit not in main yet: still waiting.
  const third = delivered('site');
  await setWait({ run: third.id, pr: url(18) }, config, { gh: viewGh });
  await read(reader({ prs: { [url(18)]: shut }, closings: { [url(18)]: closing([said('rui', 'OWNER', CLOSED, 'merge 7a8b9c0')]) } }));
  assert.equal(readRun(third.id).waitsFor.over, undefined);
  // Only a delivery not sent yet waits.
  await assert.rejects(setWait({ run: delivered('site', { pullRequest: url(42) }).id, pr: url(43) }, config, { gh: viewGh }), /has no send waiting/);
  await assert.rejects(setWait({ run: delivered('site').id, clear: true }, config, { gh: viewGh }), /waits for no pull request/);
});

test("a matter's pull requests on GitHub, for its page: one per address, the newest first, each with how it stands", () => {
  const at = h => new Date(Date.now() - h * 3600_000).toISOString();
  const runOf = (fields) => readRun(delivered('site', fields).id);
  const open = runOf({ plan: 40, pullRequest: url(50), ended: at(30), prLink: { at: at(20), by: 'chiefmate', how: 'branch', number: 50, title: 'Header, as sent' } });
  const accepted = runOf({ plan: 40, pullRequest: url(51), ended: at(29), prAccepted: { by: 'rui', at: at(10), commit: '3c4d5e6', how: 'comment', said: 'merge 3c4d5e6' } });
  const merged = runOf({ plan: 41, pullRequest: url(52), ended: at(40), merged: { at: at(5), by: 'outside', how: 'pr' } });
  const newer = runOf({ plan: 41, pullRequest: url(54), ended: at(3) });
  const replaced = runOf({ plan: 41, pullRequest: url(53), ended: at(50), discarded: { at: at(4), by: 'owner', how: 'pr', replacedBy: newer.id } });
  const closed = runOf({ plan: 42, pullRequest: url(55), ended: at(60), discarded: { at: at(2), by: 'outside', how: 'pr' } });
  // Two runs that went out in one pull request: once, as the newest.
  const twin = runOf({ plan: 42, pullRequest: url(50), ended: at(70) });
  // Another repository's address, and a delivery not sent: left out.
  const stray = runOf({ plan: 42, pullRequest: 'https://github.com/acme/shop/pull/3', ended: at(1) });
  const unsent = runOf({ plan: 42, ended: at(1) });
  const runs = [open, accepted, merged, newer, replaced, closed, twin, stray, unsent];
  const items = [
    { id: 40, project: 'site', title: 'Header', status: 'in_progress', pr: url(50), updated: at(1) },
    // A task's pull request that is no run's, closed on GitHub, and one with nothing read.
    { id: 43, project: 'site', title: 'Footer by hand', status: 'in_progress', pr: url(56), updated: at(6) },
    { id: 44, project: 'site', title: 'Old menu', status: 'discarded', pr: url(57), updated: at(80) },
  ];
  const reads = { [url(50)]: { state: 'open', review: 'changes_requested', reviewers: ['bia'] }, [url(54)]: { state: 'open', review: null, reviewers: [] }, [url(56)]: { state: 'closed', review: null, reviewers: [] } };
  const list = matterSent({ project: 'site', runs, items }, config, u => reads[u] ?? null);
  assert.deepEqual(list.map(d => [d.number, d.state]), [[55, 'closed'], [54, 'open'], [53, 'replaced'], [52, 'merged'], [56, 'closed'], [51, 'accepted'], [50, 'open'], [57, 'closed']]);
  const of = n => list.find(d => d.number === n);
  assert.deepEqual([of(50).title, of(50).item, of(50).run, of(50).review, of(50).reviewers], ['Header, as sent', 40, open.id, 'changes_requested', ['bia']]);
  // Accepted, not read since (a restart): as the run keeps it.
  assert.deepEqual([of(51).accepted.by, of(51).accepted.commit, of(51).review], ['rui', '3c4d5e6', null]);
  // As the reading saw it, when it did.
  const seen = { state: 'accepted', review: null, reviewers: [], accepted: { by: 'bia', at: at(9), commit: '4d5e6f7', how: 'manager' } };
  assert.deepEqual(matterSent({ project: 'site', runs: [accepted], items: [] }, config, () => seen).map(d => [d.state, d.accepted.by, d.accepted.commit]), [['accepted', 'bia', '4d5e6f7']]);
  assert.deepEqual(of(53).replacedBy, { url: url(54), number: 54 });
  assert.equal(of(55).accepted, null);
  assert.deepEqual([of(56).title, of(56).item, of(56).run], ['Footer by hand', 43, null]);
  // The owner's own project: nothing (its pull requests are its cards).
  assert.deepEqual(matterSent({ project: 'shop', runs: [readRun(delivered('shop', { plan: 45, pullRequest: 'https://github.com/acme/shop/pull/9' }).id)], items: [] }, config), []);
});

test("the commands are the manager's without the owner's key, and its two news are quiet", () => {
  for (const route of ['/api/pr-link', '/api/pr-accepted', '/api/pr-wait']) {
    assert.equal(ownerOnly(route, { by: 'manager' }), false);
    assert.equal(ownerOnly(route, {}), true);
  }
  for (const kind of ['pr_accepted', 'send_unblocked']) {
    assert.ok(NEWS_EVENTS.includes(kind));
    assert.equal(NEWS_CLASSES[kind].class, 'quiet');
  }
});
