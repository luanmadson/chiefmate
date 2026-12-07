// Tests of the cards of "Needs you" (src/openprs.mjs, src/decisions.mjs): the owner's open pull requests that are no
// run's, with a made-up GitHub, the manager's questions listed, edited, closed and closed by themselves, and the cards'
// attachments and reasons (src/cardlinks.mjs, ui/cardlinks.js). Nothing
// reaches GitHub. They keep their own data folder: CHIEFMATE_DATA when given (run twice on the same one, they pass
// again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-cards-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const prs = await import('../src/openprs.mjs');
const decisions = await import('../src/decisions.mjs');
const { attentionArchive, attentionItems, checkPullRequests } = await import('../src/attention.mjs');
const { addItem, archiveItem, planItem, planItems, settleWaitingItems, updateItem } = await import('../src/planning.mjs');
const { readDecisionLog, saveRun } = await import('../src/store.mjs');
const charge = await import('../src/charge.mjs');
const { projectPulse, managerSettles, countedCard } = await import('../src/pulse.mjs');
const { ownerOnly } = await import('../src/server.mjs');

after(() => {
  if (own) rmSync(temp, { recursive: true, force: true });
});

// Every name is new on each run, so the same data folder can be used again.
let count = Number(String(Date.now()).slice(-8));
const next = () => ++count;
const repo = `ana/shop${next()}`;
const config = { owner: 'Ana', projects: {
  shop: { name: 'Shop', repository: `https://github.com/${repo}.git` },
  reviewed: { name: 'Reviewed', repository: `ana/reviewed${next()}`, merge_by_owner: false },
  local: { name: 'Local', repository: `ana/local${next()}`, deliver: 'local' },
  nothing: { name: 'No repository' },
} };
const sha = n => String(n).padStart(40, 'a');
const opened = new Date(Date.now() - 5 * 3600_000).toISOString();
const made = (number, more = {}) => ({
  number, title: `A fix ${number}`, body: '## Summary\n\n- **Fixes** the [cart](https://example.com) total.\n', state: 'OPEN', isDraft: false, author: { login: 'Ana' },
  baseRefName: 'main', headRefName: `fix-${number}`, headRefOid: sha(number), isCrossRepository: false, mergeable: 'MERGEABLE',
  statusCheckRollup: [{ status: 'COMPLETED', conclusion: 'SUCCESS' }], changedFiles: 3, additions: 12, deletions: 4, createdAt: opened, ...more,
});
/** A made-up GitHub with these pull requests: "broken" names the commands that fail. */
function hub(list, { broken = [], merge = null, login = 'ana' } = {}) {
  const calls = [];
  const of = url => list.find(p => url.endsWith(`/pull/${p.number}`));
  const gh = async (...args) => {
    calls.push(args.join(' '));
    const what = args[0] === 'api' ? 'api' : args[1];
    if (broken.includes(what)) return { code: 1, output: 'no connection' };
    if (what === 'api') return { code: 0, output: `${login}\n` };
    if (what === 'list') {
      const rows = args[args.indexOf('--repo') + 1] === repo ? list.filter(p => p.state === 'OPEN') : [];
      return { code: 0, output: `${JSON.stringify(rows.map(p => ({ number: p.number, headRefName: p.headRefName, isDraft: p.isDraft, isCrossRepository: p.isCrossRepository, author: p.author.login })))}\nA new release of gh is available\n` };
    }
    const p = of(args[2]);
    if (!p) return { code: 1, output: 'not found' };
    if (what === 'view') return { code: 0, output: JSON.stringify(p) };
    if (what === 'merge') {
      if (merge) return merge(p);
      p.state = 'MERGED';
    }
    if (what === 'close') p.state = 'CLOSED';
    return { code: 0, output: '' };
  };
  return { gh, calls, list, changed: () => calls.filter(c => /^pr (merge|close)/.test(c)) };
}
const key = n => `${repo}#${n}`;
const url = n => `https://github.com/${repo}/pull/${n}`;
const read = (h, more = {}) => prs.readOpenPrs(config, { gh: h.gh, runs: [], ...more });
const shown = () => prs.openPrs({ config, runs: [], items: planItems() }).filter(p => p.repo === repo);
/** What the app's state does: the notices, then the cards. */
function cardsNow({ runs = [], items = planItems() } = {}) {
  const list = prs.openPrs({ config, runs, items });
  const questions = decisions.openQuestions();
  const notices = attentionItems({ config, runs, items, questions, prs: list, backups: [], logins: [], identities: [], switches: [], twins: [] });
  return { notices, cards: decisions.decisionCards({ config, attention: notices, items, questions, prs: list, pushes: [], cleanups: [], runs }) };
}
const cardOf = n => cardsNow().cards.find(c => c.id === `session-pr:${key(n)}`);
const click = (n, action, h, more = {}) => decisions.decide({ card: `session-pr:${key(n)}`, action, head: cardOf(n)?.head, ...more }, cardsNow().cards, { gh: h.gh, settle: () => {}, config });
const log = () => readDecisionLog().at(-1);

// ---------- The open pull requests with no run ----------

test("only the owner's own ready pull requests of a project they merge on GitHub get a card, and no run's", async () => {
  const [mine, draft, fork, stranger, ofRun, going] = Array.from({ length: 6 }, next);
  const h = hub([
    made(mine), made(draft, { isDraft: true }), made(fork, { isCrossRepository: true }), made(stranger, { author: { login: 'stranger' } }),
    made(ofRun), made(going, { headRefName: 'work/going' }),
  ]);
  // A run's pull request, by its address; and one of a run still delivering, by its branch.
  const runId = `cards-run-${ofRun}`;
  saveRun({ id: runId, project: 'shop', status: 'done', pullRequest: url(ofRun), steps: [], merged: { at: new Date().toISOString(), by: 'owner' } });
  const runs = [{ id: runId, project: 'shop', status: 'done', pullRequest: url(ofRun) }, { id: 'going', project: 'shop', status: 'running', branch: 'work/going' }];
  assert.deepEqual(await read(h, { runs }), []);
  assert.deepEqual(shown().map(p => p.number), [mine]);
  const asked = h.calls.filter(c => c.startsWith('pr list')).map(c => /--repo (\S+)/.exec(c)[1]);
  assert.deepEqual(asked, [repo], "another's review, a local delivery and a project with no repository are not read");
  assert.deepEqual(h.changed(), [], 'reading changes nothing on GitHub');

  const c = cardOf(mine);
  assert.equal(c.kind, 'merge');
  assert.equal(c.label, `PR #${mine} of Shop`);
  assert.equal(c.title, `A fix ${mine}`);
  assert.equal(c.what, 'Fixes the cart total.', 'the first plain line of the description');
  assert.equal(c.head, sha(mine));
  assert.ok(c.approve && !c.hold && !c.run);
  const glance = [...c.signs.map(s => `${s.state}: ${s.text}`), ...c.facts].join(' ');
  for (const piece of [`Branch fix-${mine} into main: 3 files, +12 −4.`, 'good: The check on GitHub passed.', 'Opened outside the tasks of the crew.', 'warn: Nobody of the crew reviewed it.']) assert.ok(glance.includes(piece), `${piece} in ${glance}`);

  // A project changed to another's review, or to a local delivery, has no card; nor the one of a run known later.
  const changed = { ...config, projects: { shop: { ...config.projects.shop, merge_by_owner: false } } };
  assert.deepEqual(prs.openPrs({ config: changed, runs: [], items: [] }).filter(p => p.repo === repo), []);
  assert.deepEqual(prs.openPrs({ config, runs: [{ id: 'r', pullRequest: url(mine).toUpperCase().replace('HTTPS', 'https') }], items: [] }).filter(p => p.repo === repo), []);
  // Back to a draft: no card while it is so.
  h.list[0].isDraft = true;
  await read(h);
  assert.equal(cardOf(mine), undefined);
  h.list[0].isDraft = false;
  await read(h);
  assert.ok(cardOf(mine));
  h.list[0].state = 'CLOSED';
  await read(h);
});

test('a failure of GitHub keeps the cards as they were, and one is told only once', async () => {
  const n = next();
  const h = hub([made(n)]);
  await read(h);
  const file = path.join(temp, 'open-prs.json');
  const before = JSON.parse(readFileSync(file, 'utf8')).prs[key(n)];
  assert.ok(before.told, 'told when found');
  for (const broken of [['api'], ['list'], ['view']]) {
    const problems = await read(hub([made(n)], { broken }));
    assert.equal(problems.length, 1, broken[0]);
    assert.ok(cardOf(n), `the card stays when ${broken[0]} fails`);
  }
  assert.match(prs.openPrsLine(shown()), /could not be read since/);
  // Not in the list and not shown: kept, never guessed.
  await read(hub([], { broken: ['view'] }));
  assert.ok(cardOf(n));
  assert.ok(!attentionArchive().some(i => i.id === `session-pr:${key(n)}`), 'never archived');
  await read(h);
  const now = JSON.parse(readFileSync(file, 'utf8')).prs[key(n)];
  assert.deepEqual([now.told, now.found], [before.told, before.found], 'never new again');
  // GitHub still working out whether it merges: what was known of the same commit stays.
  h.list[0].mergeable = 'CONFLICTING';
  await read(h);
  h.list[0].mergeable = 'UNKNOWN';
  await read(h);
  assert.equal(cardOf(n).hold?.kind, 'conflict');
  h.list[0].headRefOid = sha(next());
  await read(h);
  assert.equal(cardOf(n).hold, null, 'a new commit: not known any more');
  h.list[0].state = 'MERGED';
  await read(h);
  assert.equal(cardOf(n), undefined, 'merged elsewhere: the card leaves by itself');
  // A reading that began before a merge never brings its card back.
  h.list[0].state = 'OPEN';
  await read(h);
  assert.equal(cardOf(n), undefined);
});

test("Approve merges the commit the card showed; a pull request that moved is not merged, and the card says so", async () => {
  const n = next();
  const h = hub([made(n)]);
  await read(h);
  const old = cardOf(n).head;
  // Something was sent to it after the reading.
  h.list[0].headRefOid = sha(next());
  assert.equal((await click(n, 'approve', h, { head: old })).done, 'changed');
  assert.deepEqual(h.changed(), []);
  assert.match(cardOf(n).moved, /It changed at .*nothing was merged/);
  assert.equal(cardOf(n).head, h.list[0].headRefOid, 'the card is fresh');
  // The old card clicked after the refresh, or a click that carries no commit: the same.
  assert.equal((await click(n, 'approve', h, { head: old })).done, 'changed');
  assert.equal((await click(n, 'approve', h, { head: undefined })).done, 'changed');
  assert.deepEqual(h.changed(), []);
  const done = await click(n, 'approve', h);
  assert.equal(done.done, 'merged');
  assert.deepEqual(h.changed(), [`pr merge ${url(n)} --merge --match-head-commit ${h.list[0].headRefOid}`]);
  assert.deepEqual([log().kind, log().ref, log().to, log().by, log().final], ['merge', url(n), 'merged', 'owner', true]);
  assert.equal(cardOf(n), undefined);
  assert.equal(prs.prState(url(n)), 'merged');
  await assert.rejects(click(n, 'approve', h), /no longer pending/);
});

test('a merge that fails says why on the card; only Try again tries it again', async () => {
  const n = next();
  const h = hub([made(n)], { merge: () => ({ code: 1, output: 'Base branch was modified' }) });
  await read(h);
  await assert.rejects(click(n, 'approve', h), /Base branch was modified/);
  let c = cardOf(n);
  assert.deepEqual([c.hold.kind, c.hold.retry, c.approve], ['failed', true, false]);
  assert.match(c.hold.text, /GitHub refused it: Base branch was modified/);
  assert.equal(countedCard(c), false, 'it waits: not counted');
  assert.equal((await click(n, 'approve', h)).done, 'waiting_fix');
  assert.equal(h.changed().length, 1, 'an Approve that failed is not tried again by another');
  await read(h);
  assert.ok(cardOf(n).hold, 'it stays with the same commit');
  const ok = hub(h.list);
  assert.equal((await click(n, 'retry', ok)).done, 'merged');
  // GitHub only took the request: the same, in words the owner reads.
  const m = next();
  const queued = hub([made(m)], { merge: () => ({ code: 0, output: '' }) });
  await read(queued);
  await assert.rejects(click(m, 'approve', queued), /has not merged it yet/);
  c = cardOf(m);
  assert.equal(c.hold.kind, 'failed');
  // GitHub not answering is no failure of the merge: nothing on the card.
  const p = next();
  const mute = hub([made(p)]);
  await read(mute);
  await assert.rejects(click(p, 'approve', hub([], { broken: ['view'] })), /didn't answer/);
  assert.equal(cardOf(p).hold, null);
  queued.list[0].state = 'CLOSED';
  await read(queued);
});

test('in conflict there is no Approve: its session brings the base branch in, and no fix is queued', async () => {
  const n = next();
  const h = hub([made(n, { mergeable: 'CONFLICTING' })]);
  await read(h);
  const c = cardOf(n);
  assert.deepEqual([c.approve, c.hold.kind, c.hold.progress, c.hold.retry, c.hold.fix], [false, 'conflict', 'session', false, null]);
  assert.match(c.hold.text, /the session that opened it has to bring main in/);
  for (const action of ['approve', 'retry']) assert.equal((await click(n, action, h)).done, 'waiting_fix');
  assert.deepEqual(h.changed(), []);
  // A conflict met only at the click.
  const m = next();
  const late = hub([made(m)]);
  await read(late);
  late.list[0].mergeable = 'CONFLICTING';
  assert.equal((await click(m, 'approve', late)).done, 'waiting_fix');
  assert.deepEqual(late.changed(), []);
  assert.equal(cardOf(m).hold.kind, 'conflict');
  // A conflicted one can still be discarded.
  assert.equal((await click(m, 'discard', late)).done, 'discarded');
  assert.deepEqual(late.changed(), [`pr close ${url(m)}`]);
});

test('one card per pull request: a board item waiting with its address is that same card, and settles with it', async () => {
  const [n, m, closed, kept] = Array.from({ length: 4 }, next);
  const h = hub([made(n), made(m), made(closed), made(kept)]);
  await read(h);
  const add = (pr, more = {}) => addItem({ project: 'shop', title: `Cart ${pr}`, status: 'waiting_owner', pr, ...more }, { by: 'manager' });
  const [a, twin, b, c] = [add(url(n)), add(`#${n}`), add(url(m)), add(url(closed), { agent: 'generalist' })];
  const { notices, cards } = cardsNow();
  for (const i of [a, twin, b, c]) assert.ok(!notices.some(x => x.id.startsWith(`plan:${i.id}:`)), 'no notice besides the card');
  assert.deepEqual(cards.filter(x => x.pr === key(n)).map(x => [x.item, x.items.length]), [[a.id, 2]]);
  // Counted once, and not among the items waiting with no card.
  const pulse = projectPulse({ projects: [{ id: 'shop', name: 'Shop' }], decisions: cards.filter(x => x.pr === key(n)), planning: { items: [planItem(a.id)] } });
  assert.deepEqual([pulse.total, pulse.boardWaiting], [1, 0]);
  // Merged by the owner's click; elsewhere; closed elsewhere; discarded on its card.
  assert.equal((await click(n, 'approve', h)).done, 'merged');
  assert.deepEqual([planItem(a.id).status, planItem(twin.id).status], ['done', 'done']);
  h.list.find(p => p.number === m).state = 'MERGED';
  h.list.find(p => p.number === closed).state = 'CLOSED';
  await read(h);
  assert.equal(planItem(b.id).status, 'done');
  const back = addItem({ project: 'shop', title: 'Taken up again', status: 'todo', pr: url(m) }, { by: 'manager' });
  assert.deepEqual(settleWaitingItems([back.id], 'merged'), [], 'only the items waiting for the owner settle');
  archiveItem(back.id);
  assert.equal(planItem(c.id).status, 'triaged', "closed: the owner's to decide again");
  const d = add(url(kept));
  assert.equal((await click(kept, 'discard', h)).done, 'discarded');
  assert.deepEqual(h.changed().at(-1), `pr close ${url(kept)}`);
  assert.equal(planItem(d.id).status, 'discarded');
  assert.ok(readDecisionLog().some(e => e.ref === `session-pr:${key(kept)}` && e.to === 'discarded' && e.final), 'a discard is on record, final');
  for (const i of [a, twin, b, c, d]) archiveItem(i.id);
});

test("a board item with a run's delivery waiting is never taken for the pull request's", async () => {
  const n = next();
  await read(hub([made(n)]));
  const run = { id: `cards-own-${n}`, project: 'shop', status: 'done', delivered: 'C:/made/up', branch: 'x', ended: new Date().toISOString() };
  const items = [
    { id: 1, project: 'shop', status: 'waiting_owner', pr: url(n), run: run.id, title: 'Own' },
    { id: 2, project: 'reviewed', status: 'waiting_owner', pr: `#${n}`, title: 'The same number in another project' },
    { id: 3, project: 'shop', status: 'waiting_owner', pr: url(n), title: 'Its own' },
  ];
  assert.deepEqual(prs.openPrs({ config, runs: [run], items }).filter(p => p.number === n).map(p => p.items), [[3]]);
});

test('a board item whose pull request is not a card settles too when that is merged', async () => {
  const n = next();
  const item = addItem({ project: 'shop', title: 'By someone else', status: 'waiting_owner', pr: url(n) }, { by: 'manager' });
  const { notices } = cardsNow();
  assert.ok(notices.some(x => x.id === `plan:${item.id}:${url(n)}`));
  await checkPullRequests([{ url: url(n), run: null }], config, { pr: async () => 'merged', branch: async () => null });
  cardsNow();
  assert.equal(planItem(item.id).status, 'done');
  archiveItem(item.id);
});

test('merged or closed elsewhere at the moment of the click: nothing is done, and the card leaves', async () => {
  const [n, m, d] = [next(), next(), next()];
  const h = hub([made(n), made(m), made(d)]);
  await read(h);
  h.list[0].state = 'MERGED';
  h.list[1].state = 'CLOSED';
  assert.equal((await click(n, 'discard', h)).done, 'already_merged');
  assert.equal((await click(m, 'approve', h)).done, 'already_closed');
  h.list[2].isDraft = true;
  await assert.rejects(click(d, 'approve', h), /draft again/);
  assert.deepEqual(h.changed(), []);
  assert.deepEqual([cardOf(n), cardOf(m)], [undefined, undefined]);
  // Closed and opened again on GitHub: its card is back, after the margin of the settling.
  const file = path.join(temp, 'open-prs.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  data.prs[key(m)].settled = new Date(Date.now() - 10 * 60_000).toISOString();
  writeFileSync(file, JSON.stringify(data));
  h.list[1].state = 'OPEN';
  await read(h);
  assert.ok(cardOf(m));
});

test('Not now leaves it for later, as the other cards', async () => {
  const n = next();
  const h = hub([made(n)]);
  await read(h);
  const r = await click(n, 'later', h);
  assert.equal(r.done, 'later');
  assert.ok(r.logged, 'it can be undone');
  assert.equal(cardOf(n).seen, true);
  assert.equal(countedCard(cardOf(n)), false);
  decisions.undoDecision(r.logged);
  assert.equal(cardOf(n).seen, false);
});

test("the manager writes what the card says, and that merges nothing; level 1 stays the owner's", async () => {
  const n = next();
  const h = hub([made(n)]);
  await read(h);
  assert.match(prs.openPrsLine(shown().filter(p => p.number === n)), /no recommendation of yours/);
  assert.throws(() => prs.describePr(key(n), {}, config), /What should the card say/);
  assert.throws(() => prs.describePr(key(next()), { summary: 'x' }, config), /has no card/);
  assert.throws(() => prs.describePr(key(n), { level: '9' }, config), /Unknown level/);
  prs.describePr(url(n), { summary: 'Ana sees the right total.', recommend: 'Approve with caveats: try it once.', level: '1' }, config);
  const c = cardOf(n);
  assert.deepEqual([c.what, c.recommend, c.recommendShort, c.approval], ['Ana sees the right total.', 'Approve with caveats: try it once.', 'Approve with caveats', 1]);
  assert.equal(c.detail, 'Fixes the cart total.', 'the description stays under Details');
  assert.deepEqual([managerSettles(c), countedCard(c)], [false, true], 'never folded, even at level 1: only the owner merges it');
  prs.describePr(key(n), { level: '2' }, config);
  assert.deepEqual([cardOf(n).what, cardOf(n).approval], ['Ana sees the right total.', 2], 'what was not given stays');
  h.list[0].headRefOid = sha(next());
  await read(h);
  assert.match(cardOf(n).recommend, /before its latest commits/);
  assert.deepEqual(h.changed(), []);
});

test('the session that opened it: the one that spoke of its address right then, else unknown', () => {
  const at = Date.parse('2026-03-03T10:00:00Z');
  const min = m => new Date(at + m * 60_000).toISOString();
  const p = { repo: 'ana/shop', number: 7, project: 'shop', opened: min(0) };
  const sessions = [
    { id: 'a', name: 'Cart', project: 'shop', started: min(-30) }, { id: 'b', name: 'Menu', project: 'shop', started: min(-30) },
    { id: 'c', name: 'Other project', project: 'blog', started: min(-30) }, { id: 'd', name: 'Ended', project: 'shop', started: min(-30), ended: min(-10) },
    { id: 'e', name: 'Later', project: 'shop', started: min(5) },
  ];
  const address = 'Opened https://github.com/Ana/Shop/pull/7.';
  const says = said => id => (said[id] ?? []).map(([m, text, kind = 'say']) => ({ at: min(m), text, kind }));
  const who = said => prs.sessionThatOpened(p, sessions, says(said))?.id ?? null;
  assert.equal(who({ a: [[1, address]] }), 'a');
  assert.equal(who({ a: [[9, address]], b: [[2, address]] }), 'b', 'the first');
  assert.equal(who({ a: [[1, 'https://github.com/ana/shop/pull/77']] }), null, 'another number');
  assert.equal(who({ a: [[90, address]], b: [[-60, address]] }), null, 'another time');
  assert.equal(who({ a: [[1, address, 'note']], c: [[1, address]], d: [[1, address]], e: [[6, address]] }), null);
});

// ---------- The manager's questions ----------

const ask = (more = {}) => decisions.addQuestion({ question: `Ship ${next()}?`, options: 'Yes|No|Wait', recommend: 'yes', ...more }, config);
const questionOf = q => cardsNow().cards.find(c => c.id === `question:${q.id}`);
const answer = (q, more = {}) => decisions.decide({ card: `question:${q.id}`, action: 'answer', option: 'Yes', ...more }, cardsNow().cards);

test('a question asked to the owner is never folded, whatever its level; the app and the pulse agree', () => {
  for (const level of [1, 2, 3, null]) {
    const c = questionOf(ask({ level }));
    assert.deepEqual([managerSettles(c), countedCard(c)], [false, true], `level ${level}`);
  }
  // What the manager does settle: a delivery or a proposal of level 1, and the fix of what the owner approved.
  for (const kind of ['merge', 'decision']) assert.equal(managerSettles({ kind, approval: 1 }), true);
  assert.equal(managerSettles({ kind: 'merge', approval: 2, approvedBefore: { at: 'x' } }), true);
  const source = /const managerSettles = (c => .+);/.exec(readFileSync(new URL('../ui/app.js', import.meta.url), 'utf8'))[1];
  const ui = Function(`return ${source}`)();
  for (const kind of ['merge', 'decision', 'question', 'push', 'cleanup']) {
    for (const approval of [1, 2, 3, null]) {
      for (const sessionPr of [true, false]) {
        for (const approvedBefore of [null, { at: 'x' }]) {
          for (const thirdParty of [false, true]) {
            const c = { kind, approval, sessionPr, approvedBefore, thirdParty };
            assert.equal(ui(c), managerSettles(c), JSON.stringify(c));
            // Work someone else reviews: nobody here settles it, and it is never counted.
            if (thirdParty) assert.deepEqual([managerSettles(c), countedCard(c)], [false, false], JSON.stringify(c));
          }
        }
      }
    }
  }
});

test('an edited question: the card says what changed, and a click on the old card is refused', async () => {
  const q = ask({ project: 'shop' });
  assert.deepEqual([questionOf(q).rev, questionOf(q).changed, questionOf(q).created], [1, [], q.at], 'nothing said when nothing changed');
  const { question: e, changed } = decisions.editQuestion(q.id, { options: 'Yes|Later', recommend: 'later' }, config);
  assert.deepEqual([e.rev, changed, e.options, e.recommend], [2, ['options', 'recommend'], ['Yes', 'Later'], 'Later']);
  assert.deepEqual(questionOf(q).changed, ['The recommendation went from "Yes" to "Later".', 'The options went from Yes / No / Wait to Yes / Later.']);
  for (const more of [{ rev: 1 }, {}, { rev: '1', action: 'discard' }]) await assert.rejects(answer(q, more), /changed since this card was shown/);
  assert.ok(questionOf(q), 'nothing was answered');
  // Edited back: nothing changed in the end.
  decisions.editQuestion(q.id, { options: 'Yes|No|Wait', recommend: 'Yes' }, config);
  assert.deepEqual(questionOf(q).changed, []);
  assert.equal((await answer(q, { rev: '3' })).done, 'answered');
  assert.throws(() => decisions.editQuestion(q.id, { context: 'x' }, config), /no longer open/);
  // One asked before revisions existed is at 1, as the click of its card.
  assert.equal((await answer(ask(), { rev: undefined })).done, 'answered');
});

test('an edit is checked: the recommendation among the options, something to change, a project of the settings', () => {
  const q = ask();
  const edit = fields => decisions.editQuestion(q.id, fields, config);
  assert.throws(() => edit({ options: 'A|B' }), /no longer among the options/);
  assert.throws(() => edit({ recommend: 'Maybe' }), /must be one of the options/);
  assert.throws(() => edit({ options: 'A' }), /2 to/);
  assert.throws(() => edit({}), /Nothing to change/);
  assert.throws(() => edit({ recommend: 'Yes' }), /Nothing to change/);
  assert.throws(() => edit({ project: 'unknown' }), /not a project/);
  assert.throws(() => decisions.editQuestion(99_999_999, { context: 'x' }, config), /not found/);
  assert.equal(decisions.openQuestions().find(x => x.id === q.id).rev, 1, 'a refused edit changes nothing');
  assert.equal(edit({ recommend: 'none' }).question.recommend, null);
  assert.equal(edit({ options: 'A|B' }).question.options.length, 2);
  assert.equal(edit({ options: 'None|All', recommend: 'none' }).question.recommend, 'None', 'an option named none');
  assert.deepEqual(edit({ project: 'shop', level: '3', context: 'Why', question: 'Other?' }).changed, ['question', 'context', 'level', 'project']);
  assert.equal(edit({ project: 'none', level: 'none' }).question.project, null);
});

test('a closed question is on record as the manager\'s, with its reason; a click on it says so', async () => {
  const q = ask({ project: 'shop' });
  await assert.rejects(decisions.closeOwnQuestion(q.id, {}, config), /Say why/);
  await assert.rejects(decisions.closeOwnQuestion(q.id, { reason: '  ' }, config), /Say why/);
  assert.ok(questionOf(q));
  const { question } = await decisions.closeOwnQuestion(`#${q.id}`, { reason: 'Ana already said it.' }, config);
  assert.equal(question.status, 'closed');
  assert.equal(questionOf(q), undefined);
  assert.deepEqual([log().kind, log().to, log().answer, log().by, log().via, log().final], ['question', 'closed', 'Ana already said it.', 'manager', 'cli', true]);
  assert.ok(decisions.recentDecisions().some(e => e.id === log().id && !e.canUndo));
  await assert.rejects(answer(q), /This question was closed: Ana already said it\./);
  await assert.rejects(decisions.closeOwnQuestion(q.id, { reason: 'x' }, config), /no longer open/);
});

test('a question whose option starts something: its words stay, and closing it leaves the thing behind consistent', async () => {
  const { readState } = await import('../src/store.mjs');
  // A restart: refused on record.
  const reboot = decisions.askReboot({ reason: 'Memory' }, config);
  for (const fields of [{ question: 'x' }, { options: 'A|B' }]) assert.throws(() => decisions.editQuestion(reboot.id, fields, config), /restarts the computer/);
  assert.equal(decisions.editQuestion(reboot.id, { recommend: 'none' }, config).changed[0], 'recommend');
  await decisions.closeOwnQuestion(reboot.id, { reason: 'Not needed' }, config);
  const power = readState().power_log.at(-1);
  assert.deepEqual([power.outcome, power.question ?? null, /Not needed/.test(power.why)], ['refused', null, true]);

  // An agent's rank: kept, recorded as the manager's.
  const rank = decisions.addQuestion({ question: 'Promote Bia?', options: 'Approve|Keep as is', recommend: 'Approve', rank: { agent: 'bia', name: 'Bia', from: 'junior', to: 'senior', why: 'x', by: 'manager' } }, config);
  assert.throws(() => decisions.editQuestion(rank.id, { options: 'A|B', recommend: 'none' }, config), /agent's rank/);
  await decisions.closeOwnQuestion(rank.id, { reason: 'Too soon' }, config);
  const kept = readFileSync(path.join(temp, 'agents', 'history.jsonl'), 'utf8').trim().split('\n').map(x => JSON.parse(x)).findLast(x => x.proposal === rank.id);
  assert.deepEqual([kept.action, kept.by], ['rank-kept', 'manager']);

  // A request of an agent in charge: the manager's to answer again, but never to approve.
  const file = path.join(temp, 'manager', 'owner-requests.json');
  const list = charge.readRequests();
  const id = Math.max(0, ...list.map(r => r.id)) + 1;
  writeFileSync(file, JSON.stringify([...list, { id, project: 'shop', member: 'bia', memberName: 'Bia', session: null, asked: 'Do it', plan: 'The cart', size: 'S', risk: 'low', status: 'pending', at: new Date().toISOString(), note: '', history: [] }]));
  const taken = await charge.answerRequest(id, 'ask-owner', { note: 'Ana decides' }, config);
  assert.throws(() => decisions.editQuestion(taken.question.id, { question: 'x' }, config), /answers request/);
  await assert.rejects(charge.answerRequest(id, 'reject', { note: 'x' }, config), /waits for the owner/);
  const closed = await decisions.closeOwnQuestion(taken.question.id, { reason: 'Changed' }, config);
  assert.deepEqual([closed.request.id, closed.request.status, closed.request.question], [id, 'pending', null]);
  await assert.rejects(charge.answerRequest(id, 'approve', { note: 'x' }, config), /only their answer approves it/);
  assert.equal((await charge.answerRequest(id, 'reject', { note: 'No longer needed' }, config)).request.status, 'rejected');
});

test('a question linked to a board item, a run or a pull request closes by itself; one with no link never does', async () => {
  const [n, m] = [next(), next()];
  const item = title => addItem({ project: 'shop', title, status: 'todo' }, { by: 'manager' });
  const [done, gone, filed] = [item('Done'), item('Discarded'), item('Archived')];
  const run = (id, more) => saveRun({ id: `cards-${id}-${n}`, title: 'The cart', project: 'shop', status: 'running', steps: [], created: new Date().toISOString(), ...more });
  for (const id of ['merged', 'discarded', 'canceled', 'failed']) run(id);
  const h = hub([made(n)]);
  await read(h);
  const qs = {
    done: ask({ plan: done.id }), gone: ask({ plan: `#${gone.id}` }), filed: ask({ plan: filed.id }), pr: ask({ pr: key(n) }), other: ask({ pr: url(m) }),
    ...Object.fromEntries(['merged', 'discarded', 'canceled', 'failed'].map(id => [id, ask({ run: `cards-${id}-${n}` })])), free: ask(),
  };
  assert.equal(qs.pr.project, 'shop', 'the project of what it is about');
  assert.equal(qs.done.project, 'shop');
  assert.deepEqual(decisions.linkedPrs().slice(-2), [url(n), url(m)]);
  const still = () => Object.entries(qs).filter(([, q]) => decisions.openQuestions().some(x => x.id === q.id)).map(([k]) => k);
  const left = decisions.closeLinkedQuestions({ config }); // what the other tests (or an earlier run) left settled
  assert.ok(!left.some(x => Object.values(qs).some(q => q.id === x.id)), 'nothing of these is settled yet');
  updateItem(done.id, { status: 'done' });
  updateItem(gone.id, { status: 'discarded' });
  archiveItem(filed.id);
  run('merged', { status: 'done', merged: { at: new Date().toISOString(), by: 'owner' } });
  run('discarded', { status: 'done', discarded: { at: new Date().toISOString(), by: 'owner' } });
  run('canceled', { status: 'canceled' });
  run('failed', { status: 'failed' });
  h.list[0].state = 'MERGED';
  h.list.push(made(m, { state: 'CLOSED', author: { login: 'stranger' } }));
  await read(h, { watch: decisions.linkedPrs() });
  const closed = decisions.closeLinkedQuestions({ config });
  assert.equal(closed.length, 8);
  assert.deepEqual(still().sort(), ['failed', 'free']);
  assert.deepEqual(decisions.closeLinkedQuestions({ config }), [], 'once each');
  const entry = readDecisionLog().find(e => e.ref === `question:${qs.pr.id}`);
  assert.deepEqual([entry.to, entry.by, entry.via, entry.answer], ['closed', 'chiefmate', 'auto', `PR #${n} was merged.`]);
  await assert.rejects(answer(qs.done), /Item #\d+ of the board is done/);
  // Refused when there is nothing to follow, or it is already settled.
  for (const [link, why] of [[{ plan: 99_999_999 }, /not found/], [{ run: 'no-such-run' }, /not found/], [{ run: '../x' }, /not found/], [{ pr: 'x' }, /Which pull request/], [{ plan: done.id }, /already done/], [{ pr: key(n) }, /already merged/]]) {
    assert.throws(() => ask(link), why, JSON.stringify(link));
  }
  // A failure of GitHub closes nothing.
  const p = next();
  const asked = ask({ pr: url(p) });
  await read(hub([], { broken: ['view'] }), { watch: [url(p)] });
  decisions.closeLinkedQuestions({ config });
  assert.ok(questionOf(asked));
  for (const i of [done, gone]) archiveItem(i.id);
});

test('a question linked to an item waiting for the owner has no second notice of it', () => {
  const item = addItem({ project: 'shop', title: 'Which photo', status: 'waiting_owner' }, { by: 'manager' });
  assert.ok(cardsNow().notices.some(n => n.id.startsWith(`plan:${item.id}:`)));
  const q = ask({ plan: item.id });
  const { notices, cards } = cardsNow();
  assert.ok(!notices.some(n => n.id.startsWith(`plan:${item.id}:`)));
  assert.equal(cards.find(c => c.question === q.id).item, item.id);
  archiveItem(item.id);
});

test("what changed since a question was asked: edits, what it is about and the project's deliveries, at most four lines", () => {
  const item = addItem({ project: 'shop', title: 'Photos', status: 'todo', agent: 'generalist' }, { by: 'manager' });
  const run = { id: `cards-task-${next()}`, project: 'shop', title: 'Photos', status: 'queued' };
  saveRun(run);
  const q = ask({ plan: item.id, run: run.id });
  const since = changes => decisions.questionChanges(decisions.openQuestions().find(x => x.id === q.id), { config, items: planItems(), runs: [], ...changes });
  assert.deepEqual(since(), []);
  updateItem(item.id, { status: 'in_progress' });
  const merged = (title, at, project = 'shop') => ({ id: title, title, project, merged: { at: new Date(Date.parse(q.at) + at).toISOString() } });
  const runs = [merged('Before', -1000), merged('One', 1000), merged('Two', 2000), merged('Three', 3000), merged('Four', 4000), merged('Elsewhere', 1000, 'reviewed')];
  assert.deepEqual(since({ runs }).map(x => x.replace(/#\d+/, '#1')), ['Item #1 of the board: to do → in progress.', 'Merged in Shop since: "Four", "Three", "Two" and 1 more.']);
  decisions.editQuestion(q.id, { question: 'Other?', context: 'Why', options: 'Yes|No', recommend: 'No' }, config);
  const lines = since({ runs });
  assert.equal(lines.length, 4);
  assert.match(lines[0], /recommendation went from "Yes" to "No"/);
  assert.match(lines[2], /in progress/);
  // The task moved too: still four lines, the deliveries' last.
  saveRun({ ...run, status: 'running' });
  const all = since({ runs: [...runs, { ...run, status: 'running' }] });
  assert.equal(all.length, 4);
  assert.match(all[3], /Merged in Shop/);
  archiveItem(item.id);
});

test('without the key, only the manager writes a card or touches its questions', () => {
  for (const body of [{ pr: 'a/b#1', describe: true, recommend: 'x' }, { pr: 'a/b#1', describe: true, by: 'owner' }]) assert.equal(ownerOnly('/api/merge', body), true, JSON.stringify(body));
  assert.equal(ownerOnly('/api/merge', { pr: 'a/b#1', describe: true, by: 'manager' }), false);
  for (const action of ['edit', 'close']) {
    assert.equal(ownerOnly('/api/ask-owner', { action, id: 1 }), true);
    assert.equal(ownerOnly('/api/ask-owner', { action, id: 1, by: 'owner' }), true);
    assert.equal(ownerOnly('/api/ask-owner', { action, id: 1, by: 'manager' }), false);
  }
  assert.equal(ownerOnly('/api/ask-owner', { action: 'list' }), false);
  assert.equal(ownerOnly('/api/ask-owner', { question: 'x' }), false);
  assert.equal(ownerOnly('/api/decide', { card: 'session-pr:a/b#1', action: 'approve', head: 'x' }), true, 'the click stays the owner\'s');
});

// A proposal's card (src/decisions.mjs): its recommendation points to one of its buttons ("advice"), and its Later is
// the board's own later: the item goes back to Planning as Future, nothing lost, on record and undone with the band.
test("a proposal's Later sends it back to Planning as Future; Not now only leaves the card; both undone", async () => {
  const { triageItem } = await import('../src/planning.mjs');
  const { recentDecisions } = decisions;
  const proposal = recommend => {
    const item = addItem({ project: 'shop', title: `Faster cart ${next()}`, status: 'proposed' }, { by: 'manager' });
    triageItem(item.id, { agent: 'generalist', recommend, note: 'It can wait a week.', level: 2 });
    return item.id;
  };
  const cardFor = id => cardsNow().cards.find(c => c.id === `decide:${id}`);
  const id = proposal('later');
  const c = cardFor(id);
  assert.deepEqual([c.kind, c.advice, c.recommendShort], ['decision', 'later', 'Later']);
  const r = await decisions.decide({ card: c.id, action: 'postpone' }, cardsNow().cards);
  assert.equal(r.done, 'postponed');
  assert.equal(planItem(id).status, 'future', 'it is back on the board as Future');
  assert.equal(cardFor(id), undefined, 'its card left Needs you');
  const entry = readDecisionLog().find(e => e.id === r.logged);
  assert.deepEqual([entry?.kind, entry?.from, entry?.to, entry?.by], ['plan', 'triaged', 'future', 'owner']);
  assert.equal(recentDecisions(100).find(e => e.id === r.logged)?.canUndo, true, 'the band can undo it');
  decisions.undoDecision(r.logged);
  assert.equal(planItem(id).status, 'triaged', 'undone, it waits for the owner again');
  assert.ok(cardFor(id), 'and its card is back');
  // Not now is not Later: the item stays waiting for the owner, the card only fades.
  const left = await decisions.decide({ card: c.id, action: 'later' }, cardsNow().cards);
  assert.equal(left.done, 'later');
  assert.deepEqual([planItem(id).status, cardFor(id).seen], ['triaged', true]);
  decisions.undoDecision(left.logged);
  // Postpone is a proposal's only: another card refuses it, and a question keeps its own buttons.
  const q = decisions.addQuestion({ question: 'Which day?', options: 'Monday|Friday', recommend: 'Friday' }, config);
  await assert.rejects(decisions.decide({ card: `question:${q.id}`, action: 'postpone' }, cardsNow().cards), /does not take that action/);
  await decisions.decide({ card: `question:${q.id}`, action: 'discard' }, cardsNow().cards);
  // The other recommendations point to their buttons too.
  assert.equal(cardFor(proposal('now')).advice, 'now');
  assert.equal(cardFor(proposal('discard')).advice, 'discard');
  assert.equal(decisions.verdictRecommendation('Recommendation: do not approve, it breaks the cart.').act, 'discard');
  assert.equal(decisions.verdictRecommendation('Recommendation: approve with caveats.').act, 'approve');
  assert.equal(decisions.verdictRecommendation('Recommendation: wait for the designer.').act, null);
  assert.equal(ownerOnly('/api/decide', { card: c.id, action: 'postpone' }), true, 'the click stays the owner\'s');
  for (const i of planItems().filter(x => x.title.startsWith('Faster cart') && !x.archived)) archiveItem(i.id);
});

// ---------- The cards' attachments and reasons (src/cardlinks.mjs, ui/cardlinks.js, ui/outcomes.js) ----------
// What "--link" takes and refuses, the files offered only where the viewer may open them, the questions' reason and
// what each option changes, the automatic cards' attachments, and how the app draws them. The viewer's one folder here
// is its extra root (CHIEFMATE_VIEWER, read at each check): a document, a page, a protected file; one more outside it.
const shared = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-cardlinks-root-'));
const outside = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-cardlinks-out-'));
mkdirSync(path.join(shared, 'docs'));
writeFileSync(path.join(shared, 'docs', 'plan.md'), '# Plan');
writeFileSync(path.join(shared, 'docs', 'before-after.html'), '<p>made up</p>');
writeFileSync(path.join(shared, '.env'), 'TOKEN=made-up');
writeFileSync(path.join(outside, 'notes.md'), 'made up');
process.env.CHIEFMATE_VIEWER = JSON.stringify({ extra_roots: [shared] });
after(() => {
  for (const dir of [shared, outside]) rmSync(dir, { recursive: true, force: true });
});
const links = await import('../src/cardlinks.mjs');
const { linksHtml } = await import('../ui/cardlinks.js');
const { callOutcomes, cardOutcomes } = await import('../ui/outcomes.js');
const linkConfig = { owner: 'Ana', projects: { shop: { name: 'Shop', repository: 'https://github.com/acme/site.git' } } };
const same = s => s;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

test('--link: "Label=target" or the target alone, each kind recognized, other schemes refused', () => {
  const { parseLink, parseLinks, LINKS_MAX } = links;
  assert.deepEqual(parseLink('Painel=https://example.com/panel'), { kind: 'url', label: 'Painel', href: 'https://example.com/panel' });
  // An "=" inside an address is never a label.
  assert.deepEqual(parseLink('https://example.com/?a=b'), { kind: 'url', label: '', href: 'https://example.com/?a=b' });
  assert.equal(parseLink('https://github.com/acme/site/pull/12').kind, 'pr');
  assert.deepEqual(parseLink('PR=acme/site#12'), { kind: 'pr', label: 'PR', href: 'https://github.com/acme/site/pull/12' });
  assert.deepEqual(parseLink('run:2026-01-02-0300-generalist'), { kind: 'report', label: '', run: '2026-01-02-0300-generalist' });
  assert.deepEqual(parseLink('#log/2026-01-02-0300-generalist'), { kind: 'report', label: '', run: '2026-01-02-0300-generalist' });
  assert.deepEqual(parseLink('Item=item:7'), { kind: 'item', label: 'Item', item: 7 });
  assert.deepEqual(parseLink('Plano=C:\\projetos\\loja\\plano.md'), { kind: 'file', label: 'Plano', path: 'C:\\projetos\\loja\\plano.md' });
  assert.deepEqual(parseLink('docs/plan.md'), { kind: 'file', label: '', path: 'docs/plan.md' });
  for (const bad of ['javascript:alert(1)', 'Ver=javascript:alert(1)', 'file:///C:/x.md', 'data:text/html,hi', 'https://ana:pw@example.com/', 'run:../x', 'Ver=', 'A\u0007=https://example.com']) {
    assert.throws(() => parseLink(bad), Error, bad);
  }
  assert.throws(() => parseLink(`https://example.com/${'a'.repeat(links.TARGET_MAX)}`), /more than/);
  // A label is capped; the same target twice is one attachment; more than LINKS_MAX are refused.
  assert.equal(parseLink(`${'L'.repeat(200)}=https://example.com`).label.length, links.LABEL_MAX);
  assert.equal(parseLinks(['A=https://example.com/x', 'B=https://example.com/x']).length, 1);
  assert.equal(parseLinks(null).length, 0);
  assert.throws(() => parseLinks(Array.from({ length: LINKS_MAX + 1 }, (_, i) => `https://example.com/${i}`)), /At most 8/);
});

test("a file is offered only where the viewer may open it, else shown as text with why", () => {
  const ctx = links.linkContext(linkConfig);
  const [doc, page, secret, away, relative, missing] = links.resolveLinks(links.parseLinks([
    `Plano=${path.join(shared, 'docs', 'plan.md')}`, path.join(shared, 'docs', 'before-after.html'), path.join(shared, '.env'), path.join(outside, 'notes.md'), 'docs/plan.md', 'docs/none.md',
  ]), { project: null, ctx });
  assert.equal(doc.kind, 'file');
  assert.equal(doc.label, 'Plano');
  assert.equal(page.page, 'html', 'a before and after page opens in its own tab');
  assert.equal(secret.kind, 'text');
  assert.match(secret.why, /protected/);
  assert.equal(away.kind, 'text');
  assert.match(away.why, /outside/);
  assert.equal(relative.kind, 'file', 'a relative path is looked for in the folders');
  assert.equal(missing.kind, 'text');
  // The defaults: an address's host, a report's and an item's words.
  const [web, report, item] = links.resolveLinks(links.parseLinks(['https://www.example.com/panel', 'run:abc-1', 'item:7']), { ctx });
  assert.equal(web.label, 'example.com/panel');
  assert.equal(report.label, 'Full report');
  assert.equal(item.label, 'Item #7 of the board');
});

test('ask-owner: --why with its recommendation, --effects one per option, --link kept; edit changes and clears them', () => {
  assert.throws(() => decisions.addQuestion({ question: 'Which?', options: 'A|B', why: 'Because.' }, linkConfig), /--recommend/);
  assert.throws(() => decisions.addQuestion({ question: 'Which?', options: 'A|B', effects: 'only one' }, linkConfig), /one per option/);
  assert.throws(() => decisions.addQuestion({ question: 'Do it', todo: true, effects: 'x' }, linkConfig), /--todo/);
  assert.throws(() => decisions.addQuestion({ question: 'Which?', links: ['javascript:alert(1)'] }, linkConfig), /http/);
  const q = decisions.addQuestion({
    question: 'Resend or SES?', options: 'Resend|SES', recommend: 'Resend', why: 'Simpler to set up.', effects: 'Sends from today|Cheaper past 50k e-mails',
    links: ['Comparação=https://example.com/compare', 'item:3'], project: 'shop', level: 2,
  }, linkConfig);
  assert.equal(q.why, 'Simpler to set up.');
  assert.deepEqual(q.effects, ['Sends from today', 'Cheaper past 50k e-mails']);
  assert.equal(q.links.length, 2);
  // New options with the old effects: said, not silently misaligned.
  assert.throws(() => decisions.editQuestion(q.id, { options: 'Resend|SES|Neither' }, linkConfig), /--effects/);
  const { question: edited, changed } = decisions.editQuestion(q.id, { why: 'none', effects: 'none', links: ['none'] }, linkConfig);
  assert.deepEqual(changed.sort(), ['effects', 'links', 'why']);
  assert.ok(!edited.why && !edited.effects && !edited.links);
  const again = decisions.editQuestion(q.id, { links: ['https://example.com/a', 'https://example.com/b'], why: 'Faster.' }, linkConfig).question;
  assert.equal(again.links.length, 2);
  assert.equal(again.why, 'Faster.');
  assert.ok(decisions.questionChanges(again, { config: linkConfig, items: [], runs: [] }).some(line => /why it recommends/.test(line)));
  decisions.editQuestion(q.id, { recommend: 'none' }, linkConfig);
});

test('the cards carry their attachments and the reason for their recommendation', () => {
  const q = decisions.addQuestion({
    question: 'Publish the new menu?', options: 'Publish|Wait', recommend: 'Publish', why: 'The photos are ready.', effects: 'Goes live today|Nothing changes',
    links: [`Cardápio=${path.join(shared, 'docs', 'plan.md')}`, path.join(outside, 'notes.md')], project: 'shop', level: 2,
  }, linkConfig);
  // A board proposal the manager triaged, proposed by a run's step (made up: the cards read only this list).
  const item = { id: 7, project: 'shop', title: 'Search by ingredient', description: 'A search box.', status: 'triaged', agent: 'generalist', recommend: 'now', recommend_note: 'readers ask for it most', level: 2, proposed_run: '2026-01-01-0100-generalist' };
  const items = [item];
  const cards = decisions.decisionCards({
    config: linkConfig, items, questions: [q], pushes: [], cleanups: [], runs: [],
    attention: [{ id: `question:${q.id}`, kind: 'question', level: 'important', at: q.at }, { id: `decide:${item.id}`, kind: 'decision', level: 'important', at: q.at }],
  });
  const asked = cards.find(c => c.question === q.id);
  assert.equal(asked.why, 'The photos are ready.');
  assert.deepEqual(asked.effects, ['Goes live today', 'Nothing changes']);
  assert.deepEqual(asked.links.map(l => l.kind), ['file', 'text']);
  assert.equal(asked.links[0].label, 'Cardápio');
  const proposal = cards.find(c => c.kind === 'decision');
  assert.equal(proposal.why, 'readers ask for it most');
  assert.deepEqual(proposal.links.map(l => l.kind), ['item', 'report']);
  // A delivery's: its pull request, the files it changed, its before and after, its report; its review's reason.
  const delivery = links.cardLinks({ kind: 'merge', project: 'shop', url: 'https://github.com/acme/site/pull/31', run: 'r1', item: null, compare: [{ kind: 'pdf', ref: { run: 'r1', file: 'docs/antes-depois.pdf' } }] }, [], { ctx: links.linkContext(linkConfig) });
  assert.deepEqual(delivery.map(l => l.kind), ['pr', 'diff', 'file', 'report']);
  assert.equal(delivery[1].href, 'https://github.com/acme/site/pull/31/files');
  assert.equal(delivery[2].page, 'pdf');
  assert.equal(links.recommendWhy({ kind: 'merge', recommend: 'Aprovar com ressalvas. O prazo do Nordeste ainda é estimado.' }), 'O prazo do Nordeste ainda é estimado.');
  assert.equal(links.recommendWhy({ kind: 'merge', recommend: 'Approve' }), '');
  assert.equal(links.recommendWhy({ kind: 'merge', thirdParty: true, recommend: 'Approve: x' }), '');
});

test('the app draws the attachments escaped, http(s) only, and each option with what it changes', () => {
  const html = linksHtml([
    { kind: 'url', label: '<b>Painel</b>', href: 'https://example.com/?a=1&b=2' },
    { kind: 'url', label: 'Bad', href: 'javascript:alert(1)' },
    { kind: 'file', label: 'Plano', path: 'C:\\x\\plano.md' },
    { kind: 'file', label: 'Antes e depois', run: 'r1', file: 'docs/antes-depois.pdf', page: 'pdf' },
    { kind: 'report', label: 'Relatório', run: 'r 1' },
    { kind: 'text', label: 'Segredo', text: 'C:\\x\\.env', why: 'protected <file>' },
    { kind: 'text', label: 'Rascunho', text: './docs\\rascunho.md', why: 'File not found: docs/rascunho.md.' },
  ], { t: same, esc });
  // the path once: in the row, not again in its reason
  assert.ok(html.includes('<code>./docs\\rascunho.md</code> <span class="secondary">(File not found)</span>'));
  assert.ok(html.includes('&lt;b&gt;Painel&lt;/b&gt;') && !html.includes('<b>'));
  assert.ok(!html.includes('javascript:'));
  assert.ok(html.includes('data-file="C:\\x\\plano.md"'));
  assert.ok(html.includes('href="/api/files/raw?run=r1&amp;file=docs%2Fantes-depois.pdf"'));
  assert.ok(html.includes('href="#log/r%201"'));
  assert.ok(html.includes('protected &lt;file&gt;') && !html.includes('data-file="C:\\x\\.env"'));
  assert.equal(linksHtml([], { t: same, esc }), '');
  // A question with what each option changes: one row per option, each with its line, the recommended one marked.
  const rows = cardOutcomes({ kind: 'question', options: ['Resend', 'SES'], recommend: 'Resend', effects: ['Sends today', ''] }, same);
  assert.deepEqual(rows.filter(r => r.option).map(r => [r.option, r.recommended, !!r.line]), [['Resend', true, true], ['SES', false, true]]);
  assert.equal(rows.find(r => r.option === 'Resend').line, 'Sends today');
  assert.ok(rows.some(r => r.action === 'discard'), 'Close unanswered stays');
  assert.ok(rows.filter(r => r.option).every(r => r.action === 'answer'), 'each option still answers the question');
  const call = callOutcomes({ options: ['Leva', 'Não leva'], recommend: 'Leva', effects: ['Mais gente abre', 'Fica como está'] }, same);
  assert.deepEqual(call.filter(r => r.option).map(r => [r.option, r.style, r.line]), [['Leva', 'primary', 'Mais gente abre'], ['Não leva', 'secondary', 'Fica como está']]);
});
