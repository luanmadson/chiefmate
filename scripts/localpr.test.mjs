// Tests of a local delivery sent as a pull request (src/localpr.mjs): the owner's click on its card records the OK and
// sends it (a plain push, then "gh pr create" with the delivery's title and text, no trace of Chiefmate); the manager's
// open-pr only uses that OK, while the branch and the text are still what was agreed; every refusal sends nothing; an
// open pull request is taken, never a second; nothing is ever merged; once open, it is followed like any pull request
// and settles when GitHub shows it merged.
// No network: GitHub is a bare repository on disk (the clone's "origin", reached through git's insteadOf) and a
// stand-in "gh" that records its arguments. Its own data folder: CHIEFMATE_DATA when given (run twice on the same one,
// they pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, test } from 'node:test';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-localpr-'));
const temp = process.env.CHIEFMATE_DATA;
const scene = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-localpr-scene-'));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The stand-in gh: records each call (its arguments, folder and the text of --body-file), answers from a state file.
const ghLog = path.join(scene, 'gh-log.jsonl');
const ghState = path.join(scene, 'gh-state.json');
const fakeGh = path.join(scene, 'fake-gh.mjs');
writeFileSync(fakeGh, `import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(process.env.FAKE_GH_STATE, 'utf8'));
const at = name => args[args.indexOf(name) + 1];
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ args, cwd: process.cwd(), body: args.includes('--body-file') ? readFileSync(at('--body-file'), 'utf8') : null }) + '\\n');
if (state.down) { console.error('error connecting to api.github.com'); process.exit(1); }
if (args[0] === 'pr' && args[1] === 'list') { console.log(state.open[at('--head')] ?? ''); process.exit(0); }
if (args[0] === 'pr' && args[1] === 'create') {
  const url = 'https://github.com/' + at('--repo') + '/pull/' + state.next++;
  state.open[at('--head')] = url;
  writeFileSync(process.env.FAKE_GH_STATE, JSON.stringify(state));
  console.log(url);
  process.exit(0);
}
console.error('unknown command: ' + args.join(' '));
process.exit(1);
`);
writeFileSync(ghState, JSON.stringify({ down: false, open: {}, next: 41 }));
const prStates = path.join(scene, 'pr-states.json');
writeFileSync(prStates, '{}');
Object.assign(process.env, {
  CHIEFMATE_SMOKE: '1', CHIEFMATE_GH: fakeGh, FAKE_GH_LOG: ghLog, FAKE_GH_STATE: ghState, CHIEFMATE_PR_STATES: prStates,
  GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com',
});

const decisions = await import('../src/decisions.mjs');
const { attentionItems, checkPullRequests, pullRequestTargets } = await import('../src/attention.mjs');
const { readDecisionLog, readRun, saveRun } = await import('../src/store.mjs');
const { planItems } = await import('../src/planning.mjs');
const localpr = await import('../src/localpr.mjs');
const { cardOutcomes } = await import('../ui/outcomes.js');

after(() => {
  rmSync(scene, { recursive: true, force: true });
  if (own) rmSync(temp, { recursive: true, force: true });
});

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
const slash = p => p.replaceAll('\\', '/');
const ghCalls = () => (existsSync(ghLog) ? readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const setGh = fields => writeFileSync(ghState, JSON.stringify({ ...JSON.parse(readFileSync(ghState, 'utf8')), ...fields }));

/** A made-up GitHub repository (a bare one) and the owner's clone of it, its origin named as on GitHub. */
function github(repo) {
  const bare = path.join(scene, `${repo.replace('/', '-')}.git`);
  const seed = path.join(scene, `${repo.replace('/', '-')}-seed`);
  const clone = path.join(scene, `${repo.replace('/', '-')}-clone`);
  git(scene, 'init', '-q', '--bare', '-b', 'main', bare);
  git(scene, 'init', '-q', '-b', 'main', seed);
  writeFileSync(path.join(seed, 'README.md'), '# Site\n');
  git(seed, 'add', '.');
  git(seed, 'commit', '-q', '-m', 'First page');
  git(seed, 'push', '-q', bare, 'main');
  git(scene, 'clone', '-q', bare, clone);
  const address = `https://github.com/${repo}.git`;
  git(clone, 'config', 'remote.origin.url', address);
  git(clone, 'config', `url.${slash(bare)}.insteadOf`, address);
  return { bare, clone };
}

const site = github('acme/site');
const shop = github('acme/shop');
const config = {
  owner: 'Ana', language: 'en', projects: {
    site: { name: 'Site', repository: 'https://github.com/acme/site', deliver: 'local', local_clone: site.clone, main_branch: 'main', merge_by_owner: false, deliver_branch: 'ana/' },
    shop: { name: 'Shop', repository: 'acme/shop', deliver: 'local', local_clone: shop.clone, main_branch: 'main' },
    notes: { name: 'Notes', repository: site.clone, deliver: 'local', local_clone: site.clone, main_branch: 'main' },
    blog: { name: 'Blog', repository: 'acme/site', local_clone: site.clone, main_branch: 'main' },
  },
};

let count = Number(String(Date.now()).slice(-7));
const next = () => ++count;

/** A branch with one commit in a clone, as a local delivery leaves it: its tip. */
function branchIn(clone, branch, { message = 'Fix the header', file = `page-${next()}.html`, text = '<h1>Site</h1>\n' } = {}) {
  git(clone, 'branch', '-f', branch, 'main');
  const work = path.join(scene, `work-${next()}`);
  git(scene, 'clone', '-q', '--no-checkout', clone, work);
  git(work, 'checkout', '-q', branch);
  writeFileSync(path.join(work, file), text);
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', message);
  git(work, 'push', '-q', 'origin', branch);
  rmSync(work, { recursive: true, force: true });
  return git(clone, 'rev-parse', `refs/heads/${branch}`);
}

/** A finished run delivered locally to a clone, with its final summary and review. */
function delivered(project, { branch = `ana/fix-${next()}`, title = 'Fix the header', report = "What changed: the header.\n\nRecommendation: approve, it reads well.", commit = {}, ...more } = {}) {
  const clone = config.projects[project].local_clone;
  const tip = branch === 'main' ? git(clone, 'rev-parse', 'main') : branchIn(clone, branch, commit);
  const n = next();
  const ended = new Date(Date.now() - 3600_000).toISOString();
  saveRun({
    id: `localpr-${n}`, project, title, status: 'done', created: ended, ended, branch, base: 'main', delivered: clone, deliveredCommit: tip,
    checks: [{ command: 'npm test', ok: true }], steps: [{ agent: 'generalist', status: 'done', report: 'Done.' }],
    review: { agent: 'manager', status: 'done', report },
    prOutcome: { title, done: ['The header reads well on phones.'], change: 'The header fits small screens.', needs: '' },
    result: 'Ready on the branch of your clone. Nothing was sent to GitHub.', ...more,
  });
  return readRun(`localpr-${n}`);
}

const notices = () => attentionItems({ config, runs: listAll(), items: planItems(), questions: [], backups: [], logins: [], identities: [], switches: [], twins: [] });
let runsMade = [];
const listAll = () => runsMade.map(id => readRun(id)).filter(Boolean);
const track = run => (runsMade.push(run.id), run);
const cardsNow = () => decisions.decisionCards({ config, attention: notices(), items: planItems(), questions: [], prs: [], pushes: [], cleanups: [], runs: listAll() });
const cardOf = run => cardsNow().find(c => c.run === run.id);
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
const remoteTip = (bare, branch) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: bare, encoding: 'utf8' }).stdout.trim();
const sends = () => readDecisionLog().filter(e => e.kind === 'send');
const click = (run, extra = {}) => decisions.decide({ card: cardOf(run).id, action: 'send', ...extra }, cardsNow(), { config });

test("the card offers to send a local delivery: the main button on work someone else reviews, beside Approve otherwise", () => {
  const third = track(delivered('site'));
  const c = cardOf(third);
  assert.equal(c.thirdParty, true);
  assert.deepEqual({ ...c.send, title: c.send.title }, { repo: 'acme/site', branch: third.branch, base: 'main', title: 'Fix the header', failed: null, granted: null });
  assert.equal(c.followUp.state, 'unsent', 'not sent yet: nothing reached the reviewer');
  const rows = cardOutcomes(c, t);
  assert.deepEqual(rows.map(r => [r.action ?? r.act, r.style]), [['send', 'primary'], ['discard', 'danger']]);
  assert.match(rows[0].line, new RegExp(`Pushes ${third.branch} to acme/site and opens a pull request into main`));

  const mine = track(delivered('shop'));
  const m = cardOf(mine);
  assert.equal(m.thirdParty, false);
  assert.equal(m.approve, true, 'Approve still merges into the clone');
  assert.deepEqual(cardOutcomes(m, t).map(r => [r.action, r.style]), [['approve', 'primary'], ['send', 'secondary'], ['discard', 'danger'], ['later', 'secondary']]);

  // Not offered: a project with no repository on GitHub, one that delivers as pull requests.
  for (const project of ['notes', 'blog']) assert.equal(localpr.sendOffer({ ...mine, project }, config), null, project);
});

test("without the owner's OK the manager's open-pr sends nothing; the owner's click records it, a failed GitHub keeps it, and open-pr then opens the pull request", async () => {
  const run = track(delivered('site', { title: 'Fix the header on phones' }));
  const before = ghCalls().length;
  await assert.rejects(localpr.sendWithOk(run.id, { config }), /No OK of the owner's is waiting/);
  assert.equal(ghCalls().length, before, 'gh never asked');
  assert.equal(remoteTip(site.bare, run.branch), '', 'nothing pushed');

  // The owner's click while GitHub is unreachable: the OK is on record, bound to the tip and the text; the push went.
  setGh({ down: true });
  const failed = await click(run);
  assert.equal(failed.done, 'send_failed');
  const ok = readRun(run.id).prGrant;
  assert.deepEqual([ok.by, ok.via, ok.tip, ok.repo, ok.branch, ok.base, ok.used], ['owner', 'app', run.deliveredCommit, 'acme/site', run.branch, 'main', null]);
  const entry = sends().find(e => e.id === ok.decision);
  assert.deepEqual([entry.by, entry.via, entry.ref, entry.to, entry.final], ['owner', 'app', run.id, 'allowed', true]);
  assert.equal(readRun(run.id).pullRequest, undefined);
  const card = cardOf(readRun(run.id));
  assert.ok(card.send.failed, 'the card shows the failure');
  assert.ok(card.signs.some(s => s.send && s.state === 'bad'));

  // Back online: the manager's open-pr uses the owner's OK.
  setGh({ down: false });
  const sent = await localpr.sendWithOk(run.id, { config });
  assert.equal(sent.done, 'pr_opened');
  assert.match(sent.url, /^https:\/\/github\.com\/acme\/site\/pull\/\d+$/);
  const after = readRun(run.id);
  assert.equal(after.pullRequest, sent.url);
  assert.ok(after.prGrant.used, 'the OK is used up');
  assert.equal(after.prSendFailed, undefined);
  assert.match(after.result, /pull request .* opened from/);
  assert.equal(remoteTip(site.bare, run.branch), run.deliveredCommit, 'exactly the commit agreed went');

  const create = ghCalls().filter(c => c.args[1] === 'create').at(-1);
  const at = name => create.args[create.args.indexOf(name) + 1];
  assert.deepEqual([at('--repo'), at('--base'), at('--head'), at('--title')], ['acme/site', 'main', run.branch, 'Fix the header on phones']);
  assert.match(create.body, /The header fits small screens\./);
  assert.match(create.body, /What changed: the header\./);
  for (const text of [create.body, at('--title'), at('--head')]) {
    assert.doesNotMatch(text, /chiefmate|Done by|generalist|localpr-/i, 'no trace in the title, the text or the branch');
  }
  assert.equal(path.resolve(create.cwd), path.resolve(site.clone), 'from the clone the branch lives in');

  // Used up: a second open-pr refuses, with nothing asked.
  const calls = ghCalls().length;
  await assert.rejects(localpr.sendWithOk(run.id, { config }), /No OK of the owner's is waiting/);
  assert.equal(ghCalls().length, calls);

  // The card now follows the pull request on GitHub, like any delivery by pull request.
  writeFileSync(prStates, JSON.stringify({ [sent.url]: { state: 'OPEN', reviewDecision: '', reviewRequests: [{ login: 'otto' }], latestReviews: [] } }));
  await checkPullRequests(pullRequestTargets(notices(), listAll(), planItems()), config);
  const followed = cardOf(readRun(run.id));
  assert.equal(followed.send, null);
  assert.equal(followed.url, sent.url);
  assert.equal(followed.followUp.state, 'open');
  assert.deepEqual(cardOutcomes(followed, t).map(r => r.act ?? r.action), ['remind', 'discard']);
});

test('the OK holds only for what was agreed: a new commit on the branch needs a new click', async () => {
  const run = track(delivered('site'));
  setGh({ down: true });
  assert.equal((await click(run)).done, 'send_failed');
  setGh({ down: false });
  const work = path.join(scene, `later-${next()}`);
  git(scene, 'clone', '-q', site.clone, work);
  git(work, 'checkout', '-q', run.branch);
  writeFileSync(path.join(work, 'more.html'), '<p>More</p>\n');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'Add a line');
  git(work, 'push', '-q', 'origin', run.branch);
  rmSync(work, { recursive: true, force: true });
  const creates = ghCalls().filter(c => c.args[1] === 'create').length;
  await assert.rejects(localpr.sendWithOk(run.id, { config }), /changed since the owner's OK/);
  assert.equal(ghCalls().filter(c => c.args[1] === 'create').length, creates);
  assert.equal(remoteTip(site.bare, run.branch), run.deliveredCommit, 'the new commit was not pushed');
  // A text changed since the OK is refused the same way.
  const other = track(delivered('site'));
  setGh({ down: true });
  await click(other);
  setGh({ down: false });
  saveRun({ ...readRun(other.id), prOutcome: { ...readRun(other.id).prOutcome, change: 'Another text.' } });
  await assert.rejects(localpr.sendWithOk(other.id, { config }), /title, the text or the target changed/);
  // The owner's new click is a new OK: it goes.
  assert.equal((await click(readRun(run.id))).done, 'pr_opened');
});

test('a pull request already open for the branch is taken, never a second one', async () => {
  const run = track(delivered('shop'));
  const existing = 'https://github.com/acme/shop/pull/7';
  setGh({ open: { ...JSON.parse(readFileSync(ghState, 'utf8')).open, [run.branch]: existing } });
  const creates = ghCalls().filter(c => c.args[1] === 'create').length;
  const r = await click(run);
  assert.deepEqual([r.done, r.url, r.reused], ['pr_opened', existing, true]);
  assert.equal(ghCalls().filter(c => c.args[1] === 'create').length, creates);
  assert.equal(readRun(run.id).pullRequest, existing);
  // The owner's card now merges it on GitHub, as any pull request; nothing here merged it.
  const c = cardOf(readRun(run.id));
  assert.deepEqual([c.url, c.send], [existing, null]);
});

test('each refusal sends nothing and records nothing', async () => {
  const refused = async (run, pattern) => {
    const bare = run.project === 'shop' ? shop.bare : site.bare;
    const [log, calls, tip] = [sends().length, ghCalls().length, remoteTip(bare, run.branch)];
    await assert.rejects(localpr.sendByOwner(run.id, { config }), pattern);
    assert.equal(sends().length, log, 'no OK recorded');
    assert.equal(ghCalls().length, calls, 'gh never asked');
    assert.equal(remoteTip(bare, run.branch), tip, 'nothing pushed');
  };
  await refused(delivered('notes'), /no repository on GitHub/);
  await refused(delivered('blog'), /delivers as pull requests/);
  await refused(delivered('site', { status: 'running' }), /Only a finished delivery/);
  await refused(delivered('site', { merged: { at: '2026-01-01T00:00:00Z', by: 'owner', how: 'local' } }), /already merged/);
  await refused(delivered('site', { discarded: { at: '2026-01-01T00:00:00Z', by: 'owner', how: 'local' } }), /discarded/);
  await refused(delivered('site', { pullRequest: 'https://github.com/acme/site/pull/3' }), /already has its pull request/);
  await refused(delivered('site', { branch: 'main' }), /base or the main branch/);
  await refused(delivered('site', { branch: `ana/chiefmate-${next()}` }), /names Chiefmate/);
  await refused(delivered('site', { commit: { message: 'Fix the header\n\nCo-authored-by: Claude <noreply@anthropic.com>' } }), /still names Chiefmate \(commit/);
  await refused(delivered('site', { title: 'Fix the header (Chiefmate)' }), /still names Chiefmate \(the title/);
  await refused(delivered('site', { report: 'Reviewed by Chiefmate.' }), /still names Chiefmate \(the text/);
  await refused(delivered('site', { commit: { text: '<!-- made with chiefmate -->\n' } }), /still names Chiefmate \(text in/);
  // A branch gone from the clone and the working copy.
  const gone = delivered('site');
  git(site.clone, 'branch', '-D', gone.branch);
  await refused(gone, /no longer in your clone/);
  // The card's own route refuses a card with nothing to send.
  const notes = track(delivered('notes'));
  await assert.rejects(decisions.decide({ card: cardOf(notes).id, action: 'send' }, cardsNow(), { config }), /does not take that action/);
});

test('a push GitHub refuses is never forced: the branch there stays as it was and no pull request opens', async () => {
  const run = track(delivered('site'));
  // Someone else's commit is already on that branch on GitHub.
  const theirs = path.join(scene, `theirs-${next()}`);
  git(scene, 'clone', '-q', site.bare, theirs);
  git(theirs, 'checkout', '-q', '-b', run.branch);
  writeFileSync(path.join(theirs, 'theirs.txt'), 'theirs\n');
  git(theirs, 'add', '.');
  git(theirs, 'commit', '-q', '-m', 'Their change');
  git(theirs, 'push', '-q', 'origin', run.branch);
  const before = remoteTip(site.bare, run.branch);
  rmSync(theirs, { recursive: true, force: true });
  const creates = ghCalls().filter(c => c.args[1] === 'create').length;
  const r = await click(run);
  assert.equal(r.done, 'send_failed');
  assert.match(r.why, /was refused/);
  assert.equal(remoteTip(site.bare, run.branch), before, 'their commit is still there');
  assert.equal(ghCalls().filter(c => c.args[1] === 'create').length, creates);
  assert.match(readRun(run.id).prSendFailed.why, /never forced/);
});

test('once merged on GitHub it settles like any pull request; nothing in this path ever merged', async () => {
  const run = track(delivered('site'));
  const r = await click(run);
  assert.equal(r.done, 'pr_opened');
  writeFileSync(prStates, JSON.stringify({ [r.url]: { state: 'MERGED', reviewDecision: 'APPROVED', reviewRequests: [], latestReviews: [] } }));
  // The first reading after the pull request opened (the background one may not have run yet).
  await checkPullRequests(pullRequestTargets(notices(), listAll(), planItems()), config);
  notices();
  const settled = readRun(run.id);
  assert.deepEqual([settled.merged?.by, settled.merged?.how], ['outside', 'pr']);
  assert.equal(cardsNow().some(c => c.run === run.id), false, 'its card left');
  // No merge anywhere: gh was never asked to merge, and the main branches are as they began.
  assert.equal(ghCalls().some(c => c.args.includes('merge')), false);
  for (const { bare, clone } of [site, shop]) {
    assert.equal(git(bare, 'log', '--format=%s', 'main'), 'First page');
    assert.equal(git(clone, 'log', '--format=%s', 'main'), 'First page');
  }
});

test("open-pr is refused inside a run's step", () => {
  const r = spawnSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'open-pr', 'localpr-1'], {
    cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, CHIEFMATE_RUN: 'some-run', CHIEFMATE_MANAGER: '' },
  });
  assert.notEqual(r.status, 0);
  assert.match(`${r.stdout}${r.stderr}`, /The crew never pushes nor opens pull requests/);
});
