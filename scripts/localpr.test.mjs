// Tests of a local delivery sent as a pull request (src/localpr.mjs): the owner's click on its card records the OK and
// sends it (a plain push, then "gh pr create" with the delivery's title and text, or those of the manager's preview,
// which someone else's repository requires; no trace of Chiefmate); the manager's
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
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-localpr-'));
const temp = process.env.CHIEFMATE_DATA;
const scene = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-localpr-scene-'));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// The stand-in gh: records each call (its arguments, folder and the text of --body-file), answers from a state file.
const ghLog = path.join(scene, 'gh-log.jsonl');
const ghState = path.join(scene, 'gh-state.json');
const fakeGh = path.join(scene, 'fake-gh.mjs');
writeFileSync(fakeGh, `import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(process.env.FAKE_GH_STATE, 'utf8'));
const at = name => args[args.indexOf(name) + 1];
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ args, cwd: process.cwd(), body: args.includes('--body-file') ? readFileSync(at('--body-file'), 'utf8') : null }) + '\\n');
if (state.down) { console.error('error connecting to api.github.com'); process.exit(1); }
// GitHub's API, read from the made-up repositories on disk (state.repos): a repository, a branch, a comparison.
if (args[0] === 'api') {
  const m = /^repos\\/([\\w-]+\\/[\\w.-]+)(?:\\/(.*))?$/.exec(args.at(-1));
  const bare = m && state.repos[m[1]];
  const missing = () => { console.error('gh: Not Found (HTTP 404)'); process.exit(1); };
  if (!bare) missing();
  const g = (...a) => execFileSync('git', a, { cwd: bare, encoding: 'utf8', stdio: 'pipe' }).trim();
  const show = data => { console.log(JSON.stringify(data)); process.exit(0); };
  if (!m[2]) show({ full_name: m[1], default_branch: state.defaults[m[1]] ?? 'main' });
  const ref = /^git\\/ref\\/heads\\/(.+)$/.exec(m[2]);
  if (ref) {
    let sha;
    try { sha = g('rev-parse', '--verify', 'refs/heads/' + ref[1] + '^{commit}'); } catch { missing(); }
    show({ ref: 'refs/heads/' + ref[1], object: { sha, type: 'commit' } });
  }
  const cmp = /^compare\\/(.+?)\\.\\.\\.(.+)$/.exec(m[2]);
  if (cmp) {
    const range = cmp[1] + '...' + cmp[2];
    const shas = g('rev-list', '--reverse', cmp[1] + '..' + cmp[2]).split('\\n').filter(Boolean);
    const person = (sha, k) => ({ name: g('log', '-1', '--format=%' + k + 'n', sha), email: g('log', '-1', '--format=%' + k + 'e', sha) });
    const commits = shas.map(sha => ({ sha, commit: { message: g('log', '-1', '--format=%B', sha), author: person(sha, 'a'), committer: person(sha, 'c') } }));
    const files = g('diff', '--name-only', range).split('\\n').filter(Boolean).map(filename => {
      const patch = g('diff', range, '--', filename);
      return { filename, patch: patch.slice(patch.indexOf('@@')) };
    });
    show({ ahead_by: shas.length, total_commits: shas.length, commits, files });
  }
  missing();
}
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
writeFileSync(ghState, JSON.stringify({ down: false, open: {}, next: 41, repos: {}, defaults: {} }));
const prStates = path.join(scene, 'pr-states.json');
writeFileSync(prStates, '{}');
Object.assign(process.env, {
  CHIEFMATE_SMOKE: '1', CHIEFMATE_GH: fakeGh, FAKE_GH_LOG: ghLog, FAKE_GH_STATE: ghState, CHIEFMATE_PR_STATES: prStates,
  GIT_AUTHOR_NAME: 'Ana', GIT_AUTHOR_EMAIL: 'ana@example.com', GIT_COMMITTER_NAME: 'Ana', GIT_COMMITTER_EMAIL: 'ana@example.com',
});

const decisions = await import('../src/decisions.mjs');
const { attentionItems, checkPullRequests, pullRequestTargets } = await import('../src/attention.mjs');
const { readDecisionLog, readRun, readState, saveRun } = await import('../src/store.mjs');
const { planItems } = await import('../src/planning.mjs');
const localpr = await import('../src/localpr.mjs');
const { cardOutcomes } = await import('../ui/outcomes.js');

after(() => {
  removeTestFolder(scene);
  if (own) removeTestFolder(temp);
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
// Someone else's repository for "Loja virtual": the owner's clone of it never has the branch sent, only GitHub does.
const loja = github('acme/loja');
setGh({ repos: { 'acme/site': site.bare, 'acme/shop': shop.bare, 'acme/loja': loja.bare } });
const config = {
  owner: 'Ana', language: 'en', projects: {
    site: { name: 'Site', repository: 'https://github.com/acme/site', deliver: 'local', local_clone: site.clone, main_branch: 'main', merge_by_owner: false, deliver_branch: 'ana/' },
    shop: { name: 'Shop', repository: 'acme/shop', deliver: 'local', local_clone: shop.clone, main_branch: 'main' },
    notes: { name: 'Notes', repository: site.clone, deliver: 'local', local_clone: site.clone, main_branch: 'main' },
    blog: { name: 'Blog', repository: 'acme/site', local_clone: site.clone, main_branch: 'main' },
    loja: { name: 'Loja virtual', repository: 'https://github.com/acme/loja', deliver: 'local', local_clone: loja.clone, main_branch: 'main', merge_by_owner: false },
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
// The manager's dry run of a run's delivery, its card's preview (src/localpr.mjs, previewOf), with gh reachable: what a
// send to someone else's repository takes. Returns the preview ({ at, until }).
const previewed = async (run, { title = 'Make the header fit small screens', body = 'The header now fits small screens.\n\nTested on a phone and a laptop.\n' } = {}) =>
  (await localpr.sendOnWords({ run: run.id, title, body, dryRun: true, by: 'manager' }, { config })).preview;
// The owner's click on the preview the card shows.
const confirm = async (run, text) => click(run, { preview: (await previewed(run, text)).at });

test("the card offers to send a local delivery: the main button on work someone else reviews, beside Approve otherwise", () => {
  const third = track(delivered('site'));
  const c = cardOf(third);
  assert.equal(c.thirdParty, true);
  assert.deepEqual({ ...c.send, title: c.send.title }, { repo: 'acme/site', branch: third.branch, base: 'main', title: 'Fix the header', failed: null, granted: null, preview: null, asked: null, needsPreview: true });
  assert.equal(c.followUp.state, 'unsent', 'not sent yet: nothing reached the reviewer');
  const rows = cardOutcomes(c, t);
  assert.deepEqual(rows.map(r => [r.action ?? r.act, r.style]), [['send', 'primary'], ['discard', 'danger']]);
  assert.match(rows[0].line, new RegExp(`Pushes ${third.branch} to acme/site and opens a pull request into main`));

  const mine = track(delivered('shop'));
  const m = cardOf(mine);
  assert.equal(m.thirdParty, false);
  assert.equal(m.approve, true, 'Approve still merges into the clone');
  assert.equal(m.send.needsPreview, false, "the owner's own repository takes the delivery's own text");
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

  // The owner's click on the manager's preview while GitHub is unreachable: the OK is on record, bound to the tip and
  // the preview's title and text; the push went.
  const shown = await previewed(run);
  setGh({ down: true });
  const failed = await click(run, { preview: shown.at });
  assert.equal(failed.done, 'send_failed');
  const ok = readRun(run.id).prGrant;
  assert.deepEqual([ok.by, ok.via, ok.tip, ok.repo, ok.branch, ok.base, ok.used], ['owner', 'app', run.deliveredCommit, 'acme/site', run.branch, 'main', null]);
  assert.deepEqual([ok.title, ok.preview], ['Make the header fit small screens', shown.at]);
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
  // The manager's title and text, never the review's report.
  assert.deepEqual([at('--repo'), at('--base'), at('--head'), at('--title')], ['acme/site', 'main', run.branch, 'Make the header fit small screens']);
  assert.match(create.body, /^The header now fits small screens\.\n\nTested on a phone and a laptop\.\n?$/);
  assert.doesNotMatch(create.body, /What changed|Recommendation/);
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
  const shown = await previewed(run);
  setGh({ down: true });
  assert.equal((await click(run, { preview: shown.at })).done, 'send_failed');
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
  // A text changed since the OK is refused the same way (the delivery's own, in the owner's own repository).
  const other = track(delivered('shop'));
  setGh({ down: true });
  await click(other);
  setGh({ down: false });
  saveRun({ ...readRun(other.id), prOutcome: { ...readRun(other.id).prOutcome, change: 'Another text.' } });
  await assert.rejects(localpr.sendWithOk(other.id, { config }), /title, the text or the target changed/);
  // The owner's new click, on a new preview (the one before went with the failed send), is a new OK: it goes.
  assert.equal((await confirm(readRun(run.id))).done, 'pr_opened');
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
  const r = await confirm(run);
  assert.equal(r.done, 'send_failed');
  assert.match(r.why, /was refused/);
  assert.equal(remoteTip(site.bare, run.branch), before, 'their commit is still there');
  assert.equal(ghCalls().filter(c => c.args[1] === 'create').length, creates);
  assert.match(readRun(run.id).prSendFailed.why, /never forced/);
});

test('once merged on GitHub it settles like any pull request; nothing in this path ever merged', async () => {
  const run = track(delivered('site'));
  const r = await confirm(run);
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

// ---------- On the owner's words (open-pr --owner-said) ----------

const said = 'Pode abrir o pull request da loja';
const talk = (text = `Ok. ${said}, com o texto que você escreveu.`, at = new Date().toISOString()) => [
  { who: 'manager', text: 'Abro o pull request da Loja virtual?', at },
  { who: 'you', text, at },
];
const onWords = { config, conversation: talk() };
const creates = () => ghCalls().filter(c => c.args[0] === 'pr' && c.args[1] === 'create');

/** The dry run of an input, then the owner's yes: the context its send goes with. */
async function yesAfterDryRun(input, text = `Ok. ${said}, com o texto que você escreveu.`) {
  const { ownerSaid, ...look } = input;
  await localpr.sendOnWords({ ...look, dryRun: true }, { config });
  return { config, conversation: talk(text) };
}

/** A branch sent to a repository on GitHub that is no run's: only on GitHub, not in the owner's clone. Its tip. */
function pushedOnly(bare, branch, { message = 'Catalog pages for the store', file = `catalog-${next()}.html`, text = '<h1>Catálogo</h1>\n' } = {}) {
  const work = path.join(scene, `pushed-${next()}`);
  git(scene, 'clone', '-q', bare, work);
  git(work, 'checkout', '-q', '-b', branch);
  writeFileSync(path.join(work, file), text);
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', message);
  git(work, 'push', '-q', 'origin', branch);
  rmSync(work, { recursive: true, force: true });
  return remoteTip(bare, branch);
}

/** A refusal that sends nothing, pushes nothing and records nothing. */
async function refusedOnWords(input, pattern, ctx = onWords, bare = null, branch = null) {
  const [log, made, tip] = [sends().length, creates().length, bare && remoteTip(bare, branch)];
  await assert.rejects(localpr.sendOnWords(input, ctx), pattern);
  assert.equal(sends().length, log, 'nothing recorded');
  assert.equal(creates().length, made, 'no pull request opened');
  if (bare) assert.equal(remoteTip(bare, branch), tip, 'nothing pushed');
}

test("open-pr on the owner's words is refused without them, or with words they never wrote", async () => {
  const run = track(delivered('shop'));
  const input = { run: run.id, title: 'Header fits small screens', body: 'The header now fits small screens.' };
  await refusedOnWords(input, /Give the owner's own words/, onWords, shop.bare, run.branch);
  await refusedOnWords({ ...input, ownerSaid: '   ' }, /Give the owner's own words/, onWords, shop.bare, run.branch);
  await refusedOnWords({ ...input, ownerSaid: 'Pode abrir e juntar tudo' }, /not in the owner's messages/, onWords, shop.bare, run.branch);
  // The manager's own message is not the owner's; nor is a message older than a day.
  await refusedOnWords({ ...input, ownerSaid: 'Abro o pull request da Loja virtual' }, /not in the owner's messages/, onWords, shop.bare, run.branch);
  const old = { ...onWords, conversation: talk(undefined, new Date(Date.now() - 26 * 3600_000).toISOString()) };
  await refusedOnWords({ ...input, ownerSaid: said }, /not in the owner's messages/, old, shop.bare, run.branch);
  // The same for a branch that is no run's.
  const branch = `feature/catalog-${next()}`;
  pushedOnly(loja.bare, branch);
  await refusedOnWords({ branch, repo: 'acme/loja', title: 'Catalog', body: 'Text.', ownerSaid: 'Pode abrir o catálogo' }, /not in the owner's messages/);
  await refusedOnWords({ branch, repo: 'acme/loja', title: 'Catalog', body: 'Text.' }, /Give the owner's own words/);
  assert.equal(readRun(run.id).prGrant, undefined, 'no OK on the run');
});

test("on the owner's words the manager opens a run's delivery with its own title and text, recorded as the owner's OK through the manager", async () => {
  const run = track(delivered('shop', { title: 'Fix the header' }));
  const body = 'The header now fits small screens.\n\n- Tested on phones.\n';
  const input = { run: run.id, ownerSaid: said, title: 'Header fits small screens', body };
  const r = await localpr.sendOnWords(input, await yesAfterDryRun(input));
  assert.equal(r.done, 'pr_opened');
  const create = creates().at(-1);
  const at = name => create.args[create.args.indexOf(name) + 1];
  assert.deepEqual([at('--repo'), at('--base'), at('--head'), at('--title'), create.body], ['acme/shop', 'main', run.branch, 'Header fits small screens', body]);
  assert.equal(remoteTip(shop.bare, run.branch), run.deliveredCommit, 'a plain push of exactly the tip checked');
  const after = readRun(run.id);
  assert.equal(after.pullRequest, r.url);
  assert.deepEqual([after.prGrant.by, after.prGrant.via, after.prGrant.ownerSaid, after.prGrant.tip, !!after.prGrant.used], ['owner', 'manager', said, run.deliveredCommit, true]);
  const entry = sends().find(e => e.id === after.prGrant.decision);
  assert.deepEqual([entry.by, entry.via, entry.ref, entry.to, entry.answer, entry.title], ['owner', 'manager', run.id, 'allowed', said, 'Header fits small screens']);
  // The card now follows the pull request: nothing left to send.
  assert.equal(cardOf(after)?.send ?? null, null);
  assert.equal(ghCalls().some(c => c.args.includes('merge')), false, 'never merged');
});

test("a send on the owner's words goes only after a dry run of exactly what goes, in a project's repository", async () => {
  const run = track(delivered('shop', { title: 'Fix the menu' }));
  const input = { run: run.id, ownerSaid: said, title: 'Menu fits small screens', body: 'The menu now fits small screens.' };
  await refusedOnWords(input, /--dry-run first/, onWords, shop.bare, run.branch);
  // Another text, title or base than the one shown.
  const yes = await yesAfterDryRun(input);
  await refusedOnWords({ ...input, body: 'Another text.' }, /changed since your dry run/, yes, shop.bare, run.branch);
  await refusedOnWords({ ...input, title: 'Another title' }, /changed since your dry run/, yes, shop.bare, run.branch);
  assert.equal(readRun(run.id).prGrant, undefined, 'no OK on the run');
  // A repository of no project: never from here, not even a dry run.
  await refusedOnWords({ branch: 'feature/x', repo: 'stranger/tool', title: 'Tool', body: 'Text.', dryRun: true }, /repository of no project/, { config });
  const r = await localpr.sendOnWords(input, yes);
  assert.equal(r.done, 'pr_opened', JSON.stringify(r));
});

test('a dry run stays in the state with no time limit: hours later, after a restart, the yes to it still sends', async () => {
  const run = track(delivered('shop', { title: 'Fix the footer' }));
  const input = { run: run.id, ownerSaid: said, title: 'Footer fits small screens', body: 'The footer now fits small screens.' };
  const yes = await yesAfterDryRun(input);
  assert.equal(readState().prShown?.[`acme/shop#${run.branch}`]?.tip, run.deliveredCommit, 'kept in data/state.json');
  // A fresh copy of the module, as after a restart, five hours later.
  const restarted = await import(`../src/localpr.mjs?restart=${next()}`);
  const realNow = Date.now;
  Date.now = () => realNow() + 5 * 3_600_000;
  try {
    const r = await restarted.sendOnWords(input, yes);
    assert.equal(r.done, 'pr_opened', JSON.stringify(r));
  } finally {
    Date.now = realNow;
  }
});

test("someone else's repository takes only the manager's own text: without --body-file the review's report never goes", async () => {
  const run = track(delivered('site', { report: 'Risks: the cache may hide the change. Recommendation: approve.' }));
  await refusedOnWords({ run: run.id, ownerSaid: said }, /someone else's repository.*--body-file/s, onWords, site.bare, run.branch);
  await refusedOnWords({ run: run.id, dryRun: true }, /someone else's repository.*--body-file/s, onWords, site.bare, run.branch);
  const preview = await localpr.sendOnWords({ run: run.id, dryRun: true, body: 'The header fits small screens.' }, { config });
  assert.deepEqual([preview.dryRun, preview.repo, preview.branch, preview.title, preview.body, preview.pushes], [true, 'acme/site', run.branch, 'Fix the header', 'The header fits small screens.', true]);
});

test('never the base, the main or the default branch, in both modes', async () => {
  await refusedOnWords({ run: track(delivered('shop', { branch: 'main' })).id, ownerSaid: said }, /base or the main branch/);
  // The repository's default branch on GitHub, even when the project names another main branch.
  const run = track(delivered('shop', { branch: `develop-${next()}` }));
  setGh({ defaults: { 'acme/shop': run.branch } });
  try {
    await refusedOnWords({ run: run.id, ownerSaid: said }, /base or the main branch/, onWords, shop.bare, run.branch);
  } finally {
    setGh({ defaults: {} });
  }
  // The run's branch given as the base.
  await refusedOnWords({ run: run.id, ownerSaid: said, base: run.branch }, /base or the main branch/, onWords, shop.bare, run.branch);
  // A branch that is no run's: main, master, the default branch, the base given.
  const text = { repo: 'acme/loja', title: 'Catalog', body: 'Text.', ownerSaid: said };
  pushedOnly(loja.bare, 'master');
  const trunk = `trunk-${next()}`;
  pushedOnly(loja.bare, trunk);
  for (const branch of ['main', 'master']) await refusedOnWords({ ...text, branch }, /base or the main branch/);
  setGh({ defaults: { 'acme/loja': trunk } });
  try {
    await refusedOnWords({ ...text, branch: trunk, base: 'main' }, /base or the main branch/);
  } finally {
    setGh({ defaults: {} });
  }
  await refusedOnWords({ ...text, branch: trunk, base: trunk }, /base or the main branch/);
  // Not a branch name, no repository, a run and a branch at once.
  await refusedOnWords({ ...text, branch: '../main' }, /Not a valid branch name/);
  await refusedOnWords({ ...text, branch: trunk, repo: 'acme/..' }, /Not a valid repository/);
  await refusedOnWords({ ...text, branch: trunk, repo: null }, /Give a run/);
  await refusedOnWords({ ...text, branch: trunk, run: run.id }, /Give a run/);
});

test('traces of Chiefmate are refused in the title, the text and the commits, through GitHub or the local clone', async () => {
  const text = { repo: 'acme/loja', title: 'Catalog pages', body: 'Catalog pages for the store.', ownerSaid: said };
  const clean = `feature/clean-${next()}`;
  pushedOnly(loja.bare, clean);
  await refusedOnWords({ ...text, branch: clean, title: 'Catalog pages (Chiefmate)' }, /still names Chiefmate \(the title/);
  await refusedOnWords({ ...text, branch: clean, body: 'Opened with chiefmate.' }, /still names Chiefmate \(the text/);
  await refusedOnWords({ ...text, branch: `feature/chiefmate-${next()}` }, /names Chiefmate/);
  // In the commits, read through GitHub's comparison (the owner's clone doesn't have the branch).
  const credited = `feature/credited-${next()}`;
  pushedOnly(loja.bare, credited, { message: 'Catalog pages\n\nCo-authored-by: Claude <noreply@anthropic.com>' });
  await refusedOnWords({ ...text, branch: credited }, /still names Chiefmate \(commit/);
  const marked = `feature/marked-${next()}`;
  pushedOnly(loja.bare, marked, { text: '<!-- made with chiefmate -->\n' });
  await refusedOnWords({ ...text, branch: marked }, /still names Chiefmate \(text in/);
  // GitHub unreachable: nothing can be checked, so nothing goes.
  setGh({ down: true });
  try {
    await refusedOnWords({ ...text, branch: clean }, /Couldn't read the repository/);
  } finally {
    setGh({ down: false });
  }
  // A project's clone with the branch at the same commit: the run's own check (traces) reads it there.
  const branch = `ana/credited-${next()}`;
  branchIn(site.clone, branch, { message: 'Fix the footer\n\nGenerated with Claude Code' });
  git(site.clone, 'push', '-q', 'origin', branch);
  const viaClone = { repo: 'acme/site', branch, title: 'Fix the footer', body: 'The footer reads well.', dryRun: true };
  await assert.rejects(localpr.sendOnWords(viaClone, { config }), /still names Chiefmate \(commit/);
  // A run's delivery with no trace on: the manager's own title and text are checked too.
  const run = track(delivered('shop'));
  await refusedOnWords({ run: run.id, ownerSaid: said, title: 'Header by Chiefmate' }, /still names Chiefmate \(the title/, onWords, shop.bare, run.branch);
  await refusedOnWords({ run: run.id, ownerSaid: said, body: 'Made with Chiefmate.' }, /still names Chiefmate \(the text/, onWords, shop.bare, run.branch);
});

test("a branch that is no run's: the title and the text are the manager's, GitHub limits hold, an open pull request is taken, nothing is pushed", async () => {
  const branch = `feature/catalog-${next()}`;
  const tip = pushedOnly(loja.bare, branch);
  const text = { branch, repo: 'acme/loja', ownerSaid: said };
  await refusedOnWords({ ...text, body: 'Text.' }, /needs your own --title and --body-file/);
  await refusedOnWords({ ...text, title: 'Catalog' }, /needs your own --title and --body-file/);
  await refusedOnWords({ ...text, title: 'x'.repeat(257), body: 'Text.' }, /past GitHub's limit of 256/);
  await refusedOnWords({ ...text, title: 'Two\nlines', body: 'Text.' }, /plain text on one line/);
  await refusedOnWords({ ...text, title: '--web', body: 'Text.' }, /can't start with "-"/);
  await refusedOnWords({ ...text, title: 'Catalog', body: 'y'.repeat(65_537) }, /past GitHub's limit of 65536/);
  await refusedOnWords({ ...text, title: 'Catalog', body: 'bin\u0000ary' }, /plain text/);
  await refusedOnWords({ ...text, branch: `feature/never-sent-${next()}`, title: 'Catalog', body: 'Text.' }, /not on acme\/loja on GitHub: this mode never pushes/);
  // Sent: the pull request opens with exactly that title and text; the branch on GitHub is as it was.
  const body = 'Catalog pages for the store.\n';
  const yes = await yesAfterDryRun({ ...text, title: 'Catalog pages', body });
  const r = await localpr.sendOnWords({ ...text, title: 'Catalog pages', body }, yes);
  assert.deepEqual([r.done, r.reused], ['pr_opened', false]);
  const create = creates().at(-1);
  const at = name => create.args[create.args.indexOf(name) + 1];
  assert.deepEqual([at('--repo'), at('--base'), at('--head'), at('--title'), create.body], ['acme/loja', 'main', branch, 'Catalog pages', body]);
  assert.equal(remoteTip(loja.bare, branch), tip);
  const entry = sends().at(-1);
  assert.deepEqual([entry.by, entry.via, entry.ref, entry.answer], ['owner', 'manager', `acme/loja:${branch}`, said]);
  // Again, on the same yes: its dry run stays, and the pull request open for the branch is taken, never a second one.
  const made = creates().length;
  const again = await localpr.sendOnWords({ ...text, title: 'Catalog pages', body }, yes);
  assert.deepEqual([again.done, again.url, again.reused, creates().length], ['pr_opened', r.url, true, made]);
});

test("the real case's shape: open-pr --dry-run of a branch already on GitHub, no run's, in someone else's repository, prints exactly the title and the text from the file and sends nothing", async () => {
  const branch = `ana/catalog-pages-${next()}`;
  const tip = pushedOnly(loja.bare, branch, { message: 'Catálogo e páginas da loja' });
  const title = 'Catálogo: páginas de produto e busca por categoria';
  const body = '## Resumo\r\n\r\nPáginas do catálogo da Loja virtual, com busca por categoria.\r\n\r\n- Testado no celular e no computador.\r\n';
  const file = path.join(scene, 'texto.md');
  writeFileSync(file, `﻿${body}`);
  assert.equal(localpr.readBodyFile(file), body, 'the file as written, without its byte order mark');
  const binary = path.join(scene, 'image.md');
  writeFileSync(binary, Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x10]));
  assert.throws(() => localpr.readBodyFile(binary), /not UTF-8 text/);
  // The command line, against a stand-in of Chiefmate's route that runs the same check the server does.
  const http = await import('node:http');
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', d => (raw += d));
    req.on('end', async () => {
      try {
        const out = await localpr.sendOnWords(JSON.parse(raw), { config, conversation: [] });
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
      } catch (error) {
        res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: error.message }));
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { execFile } = await import('node:child_process');
  const cli = args => new Promise(resolve => execFile(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'open-pr', ...args], {
    cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, CHIEFMATE_PORT: String(server.address().port), CHIEFMATE_MANAGER: '1', CHIEFMATE_RUN: '' },
  }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, out: `${stdout}${stderr}` })));
  const [log, calls] = [sends().length, ghCalls().length];
  let r;
  try {
    r = await cli(['--branch', branch, '--repo', 'acme/loja', '--title', title, '--body-file', file, '--dry-run']);
  } finally {
    server.close();
  }
  assert.equal(r.code, 0, r.out);
  assert.ok(r.out.includes(`Repository: acme/loja\nBase: main\nBranch: ${branch}\nTip commit: ${tip} (on GitHub: never pushed from here)`), r.out);
  assert.ok(r.out.includes(`Title: ${title}\nText:\n-----\n${body}\n-----`), 'exactly the title and the text of the file');
  assert.match(r.out, /checked through GitHub's comparison; none found/);
  assert.match(r.out, /Dry run: nothing was pushed, sent nor recorded/);
  const used = ghCalls().slice(calls);
  assert.ok(used.length > 0 && used.every(c => c.args[0] === 'api' ? c.args[2] === 'GET' : c.args[1] === 'list'), `only reads: ${JSON.stringify(used.map(c => c.args))}`);
  assert.equal(sends().length, log, 'nothing recorded');
  assert.equal(remoteTip(loja.bare, branch), tip, 'nothing pushed');
});

test("open-pr on the owner's words: refused inside a step, and to anyone but the manager unless it is a dry run", () => {
  const run = (args, env) => spawnSync(process.execPath, [path.join(root, 'src', 'cli.mjs'), 'open-pr', ...args], { cwd: root, encoding: 'utf8', windowsHide: true, env: { ...process.env, CHIEFMATE_PORT: '9', ...env } });
  const args = ['--branch', 'feature/x', '--repo', 'acme/loja', '--title', 'T', '--owner-said', said];
  const step = run(args, { CHIEFMATE_RUN: 'some-run', CHIEFMATE_MANAGER: '' });
  assert.match(`${step.stdout}${step.stderr}`, /The crew never pushes nor opens pull requests/);
  const stranger = run(args, { CHIEFMATE_RUN: '', CHIEFMATE_MANAGER: '' });
  assert.match(`${stranger.stdout}${stranger.stderr}`, /Only the manager, in its conversation/);
  const half = run(['--branch', 'feature/x', '--repo', 'acme/loja'], { CHIEFMATE_RUN: '', CHIEFMATE_MANAGER: '1' });
  assert.match(`${half.stdout}${half.stderr}`, /open-pr <run> \| --branch/);
});
