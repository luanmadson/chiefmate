// Tests of the send preview (src/localpr.mjs previewOf, sendByOwner, askPreview; src/decisions.mjs "ask-preview"; the
// counts of src/pulse.mjs and src/attention.mjs; the kind in ui/needs.js): the manager's dry run of a run's delivery is
// its card's preview, good for an hour, for one send, for the commit it showed; a send to someone else's repository
// takes nothing else, and the owner's Confirm sends exactly it; the owner may ask the manager for it; a delivery of
// someone else's project not sent yet waits for the owner, and once sent, for the reviewer.
// No network: GitHub is a bare repository on disk (the clone's "origin", reached through git's insteadOf) and a
// stand-in "gh" that records its arguments. Its own data folder: CHIEFMATE_DATA when given, else a temporary one
// removed at the end.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-preview-'));
const temp = process.env.CHIEFMATE_DATA;
const scene = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-preview-scene-'));

// The stand-in gh: records each call (its arguments and the text of --body-file), answers from a state file.
const ghLog = path.join(scene, 'gh-log.jsonl');
const ghState = path.join(scene, 'gh-state.json');
const fakeGh = path.join(scene, 'fake-gh.mjs');
writeFileSync(fakeGh, `import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const state = JSON.parse(readFileSync(process.env.FAKE_GH_STATE, 'utf8'));
const at = name => args[args.indexOf(name) + 1];
appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify({ args, body: args.includes('--body-file') ? readFileSync(at('--body-file'), 'utf8') : null }) + '\\n');
if (state.down) { console.error('error connecting to api.github.com'); process.exit(1); }
if (args[0] === 'api') {
  const m = /^repos\\/([\\w-]+\\/[\\w.-]+)(?:\\/(.*))?$/.exec(args.at(-1));
  const bare = m && state.repos[m[1]];
  const missing = () => { console.error('gh: Not Found (HTTP 404)'); process.exit(1); };
  if (!bare) missing();
  const show = data => { console.log(JSON.stringify(data)); process.exit(0); };
  if (!m[2]) show({ full_name: m[1], default_branch: 'main' });
  const ref = /^git\\/ref\\/heads\\/(.+)$/.exec(m[2]);
  if (ref) {
    let sha;
    try { sha = execFileSync('git', ['rev-parse', '--verify', 'refs/heads/' + ref[1] + '^{commit}'], { cwd: bare, encoding: 'utf8', stdio: 'pipe' }).trim(); } catch { missing(); }
    show({ ref: 'refs/heads/' + ref[1], object: { sha, type: 'commit' } });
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
writeFileSync(ghState, JSON.stringify({ down: false, open: {}, next: 61, repos: {} }));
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
const { countedCard, toSend } = await import('../src/pulse.mjs');
const localpr = await import('../src/localpr.mjs');
const { KIND_ICONS, kindOf, kindWord, needsLine } = await import('../ui/needs.js');

after(() => {
  removeTestFolder(scene);
  if (own) removeTestFolder(temp);
});

const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', windowsHide: true, stdio: 'pipe' }).trim();
const slash = p => p.replaceAll('\\', '/');
const ghCalls = () => (existsSync(ghLog) ? readFileSync(ghLog, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const setGh = fields => writeFileSync(ghState, JSON.stringify({ ...JSON.parse(readFileSync(ghState, 'utf8')), ...fields }));
const remoteTip = (bare, branch) => spawnSync('git', ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: bare, encoding: 'utf8' }).stdout.trim();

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
setGh({ repos: { 'acme/site': site.bare, 'acme/shop': shop.bare } });
// "site": someone else reviews and merges its work; "shop": the owner's own repository.
const config = {
  owner: 'Ana', language: 'en', projects: {
    site: { name: 'Site', repository: 'https://github.com/acme/site', deliver: 'local', local_clone: site.clone, main_branch: 'main', merge_by_owner: false },
    shop: { name: 'Shop', repository: 'acme/shop', deliver: 'local', local_clone: shop.clone, main_branch: 'main' },
  },
};

let count = Number(String(Date.now()).slice(-7));
const next = () => ++count;

/** A commit on a branch of a clone, as a local delivery leaves it (or as more work on it): the branch's tip. */
function commitOn(clone, branch, { from = 'main', file = `page-${next()}.html` } = {}) {
  if (from) git(clone, 'branch', '-f', branch, from);
  const work = path.join(scene, `work-${next()}`);
  git(scene, 'clone', '-q', '--no-checkout', clone, work);
  git(work, 'checkout', '-q', branch);
  writeFileSync(path.join(work, file), '<h1>Site</h1>\n');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'Fix the header');
  git(work, 'push', '-q', 'origin', branch);
  rmSync(work, { recursive: true, force: true });
  return git(clone, 'rev-parse', `refs/heads/${branch}`);
}

/** A finished run delivered locally to a clone, with its final summary and review. */
function delivered(project) {
  const clone = config.projects[project].local_clone;
  const branch = `ana/fix-${next()}`;
  const tip = commitOn(clone, branch);
  const id = `preview-${next()}`;
  const ended = new Date(Date.now() - 3600_000).toISOString();
  saveRun({
    id, project, title: 'Fix the header', status: 'done', created: ended, ended, branch, base: 'main', delivered: clone, deliveredCommit: tip,
    checks: [{ command: 'npm test', ok: true }], steps: [{ agent: 'generalist', status: 'done', report: 'Done.' }],
    review: { agent: 'manager', status: 'done', report: 'What changed: the header.\n\nRecommendation: approve, it reads well.' },
    prOutcome: { title: 'Fix the header', done: ['The header reads well on phones.'], change: 'The header fits small screens.', needs: '' },
    result: 'Ready on the branch of your clone. Nothing was sent to GitHub.',
  });
  runsMade.push(id);
  return readRun(id);
}

const runsMade = [];
const listAll = () => runsMade.map(id => readRun(id)).filter(Boolean);
const notices = () => attentionItems({ config, runs: listAll(), items: planItems(), questions: [], backups: [], logins: [], identities: [], switches: [], twins: [] });
const cardsNow = () => decisions.decisionCards({ config, attention: notices(), items: planItems(), questions: [], prs: [], pushes: [], cleanups: [], runs: listAll() });
const cardOf = run => cardsNow().find(c => c.run === run.id);
const decide = (run, action, extra = {}) => decisions.decide({ card: cardOf(run).id, action, ...extra }, cardsNow(), { config });
const sends = () => readDecisionLog().filter(e => e.kind === 'send');
const creates = () => ghCalls().filter(c => c.args[0] === 'pr' && c.args[1] === 'create');
const TEXT = { title: 'Make the header fit small screens', body: 'The header now fits small screens.\n\nTested on a phone and a laptop.\n' };
/** The dry run of a run's delivery, by the manager unless "by" says otherwise: what it returns. */
const dryRun = (run, { by = 'manager', ...text } = {}) => localpr.sendOnWords({ run: run.id, ...TEXT, ...text, dryRun: true, ...(by ? { by } : {}) }, { config });
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]).replace(/\{\w+:([^|}]*)\|([^}]*)\}/g, (_, one, many) => (values.count === 1 ? one : many));
const esc = x => String(x).replace(/</g, '&lt;');

test("the manager's dry run is the card's preview: an hour, the commit it showed, its title and text; anyone else's only shows", async () => {
  const run = delivered('site');
  assert.deepEqual([cardOf(run).send.preview, cardOf(run).send.asked, cardOf(run).send.needsPreview], [null, null, true]);
  // A dry run by anyone but the manager (a live session's) shows what would go and leaves nothing on the card.
  const shown = await dryRun(run, { by: null });
  assert.equal(shown.preview, null);
  assert.equal(shown.title, TEXT.title);
  assert.equal(readRun(run.id).prPreview, undefined);
  // The manager's: on the card for an hour, with what it showed.
  const r = await dryRun(run);
  assert.equal(Date.parse(r.preview.until) - Date.parse(r.preview.at), localpr.PREVIEW_MS);
  assert.equal(localpr.PREVIEW_MS, 3600_000);
  assert.match(localpr.previewText(r), /On the owner's card until .*: their Confirm there sends exactly this title and text, for this commit, once\./);
  const p = cardOf(readRun(run.id)).send.preview;
  assert.deepEqual([p.state, p.title, p.body, p.tip, p.base, p.repo, p.branch, p.at, p.by], ['ready', TEXT.title, TEXT.body, run.deliveredCommit, 'main', 'acme/site', run.branch, r.preview.at, 'manager']);
  assert.equal(localpr.previewOf(readRun(run.id), Date.parse(r.preview.until)).state, 'expired', 'past its hour');
  // A new one replaces it.
  const again = await dryRun(run, { title: 'Fit the header to small screens' });
  assert.notEqual(again.preview.at, r.preview.at);
  assert.equal(cardOf(readRun(run.id)).send.preview.title, 'Fit the header to small screens');
});

test("someone else's repository takes nothing but the preview; the owner asks the manager for it from the card", async () => {
  const run = delivered('site');
  const [log, calls] = [sends().length, ghCalls().length];
  await assert.rejects(decide(run, 'send', { preview: 'none' }), /Someone else reviews this project's work: its pull request goes only with the title and the text the manager writes/);
  assert.deepEqual([sends().length, ghCalls().length, remoteTip(site.bare, run.branch)], [log, calls, ''], 'nothing recorded, asked or pushed');
  // The ask: kept on the run for its card, on record as the owner's.
  const asked = await decide(run, 'ask-preview');
  assert.equal(asked.done, 'preview_asked');
  const at = readRun(run.id).prAsked?.at;
  assert.ok(at);
  assert.equal(cardOf(readRun(run.id)).send.asked, at);
  const entry = sends().at(-1);
  assert.deepEqual([entry.ref, entry.to, entry.by, entry.via], [cardOf(readRun(run.id)).id, 'preview_asked', 'owner', 'app']);
  // The manager's dry run answers it; with a preview ready, there is nothing to ask.
  await dryRun(run);
  assert.equal(readRun(run.id).prAsked, undefined);
  await assert.rejects(decide(run, 'ask-preview'), /preview is ready/);
  // A card with nothing to send takes no ask.
  const sent = delivered('shop');
  assert.equal((await decide(sent, 'send', { preview: 'none' })).done, 'pr_opened');
  assert.throws(() => localpr.askPreview(sent.id, config), /nothing to send/);
});

test("the owner's Confirm sends exactly the preview it showed, once; another, an expired one or a moved branch is refused", async () => {
  const run = delivered('site');
  const first = await dryRun(run);
  const refused = async (extra, pattern) => {
    const [log, calls] = [sends().length, ghCalls().length];
    await assert.rejects(decide(readRun(run.id), 'send', extra), pattern);
    assert.deepEqual([sends().length, ghCalls().length, remoteTip(site.bare, run.branch)], [log, calls, ''], 'nothing recorded, asked or pushed');
  };
  // Not the one the card showed: none, or an older one.
  await refused({ preview: 'none' }, /preview changed since the card showed it/);
  const second = await dryRun(run);
  await refused({ preview: first.preview.at }, /preview changed since the card showed it/);
  // Past its hour.
  saveRun({ ...readRun(run.id), prPreview: { ...readRun(run.id).prPreview, until: new Date(Date.now() - 1000).toISOString() } });
  assert.equal(cardOf(readRun(run.id)).send.preview.state, 'expired');
  await refused({ preview: second.preview.at }, /preview was good until .*: ask for a new one/);
  // A commit after it: refused, and the card says the branch moved.
  const third = await dryRun(run);
  const moved = commitOn(site.clone, run.branch, { from: null });
  await refused({ preview: third.preview.at }, /changed after the manager's preview/);
  const p = cardOf(readRun(run.id)).send.preview;
  assert.deepEqual([p.state, p.tip, p.now], ['changed', run.deliveredCommit, moved]);
  // A new preview, of the new commit: it goes, with its title and text, and the OK on record says which.
  const fourth = await dryRun(readRun(run.id), { title: 'Make the header fit', body: 'Only the header changes.\n' });
  assert.equal(cardOf(readRun(run.id)).send.preview.tip, moved);
  const r = await decide(readRun(run.id), 'send', { preview: fourth.preview.at });
  assert.equal(r.done, 'pr_opened');
  const create = creates().at(-1);
  assert.equal(create.args[create.args.indexOf('--title') + 1], 'Make the header fit');
  assert.match(create.body, /^Only the header changes\.\n?$/);
  assert.equal(remoteTip(site.bare, run.branch), moved, 'the commit the preview showed went');
  const after = readRun(run.id);
  assert.deepEqual([after.prGrant.preview, after.prGrant.title, after.prGrant.tip, !!after.prGrant.used], [fourth.preview.at, 'Make the header fit', moved, true]);
  assert.equal(after.prPreview.used, after.prGrant.at, 'one send only');
  assert.equal(localpr.previewOf(after).state, 'used');
  assert.match(sends().at(-1).answer, /the manager's preview of /);
  assert.equal(cardOf(after).send, null, 'sent: nothing left to send');
});

test("the owner's own repository: with no preview the delivery's own text goes; with one, the preview's", async () => {
  const plain = delivered('shop');
  assert.equal(cardOf(plain).send.needsPreview, false);
  assert.equal((await decide(plain, 'send', { preview: 'none' })).done, 'pr_opened');
  assert.match(creates().at(-1).body, /The header fits small screens\./);
  const written = delivered('shop');
  const shown = await dryRun(written, { title: 'Header for small screens', body: 'Fits small screens.\n' });
  await assert.rejects(decide(written, 'send', { preview: 'none' }), /preview changed since the card showed it/);
  assert.equal((await decide(readRun(written.id), 'send', { preview: shown.preview.at })).done, 'pr_opened');
  const create = creates().at(-1);
  assert.equal(create.args[create.args.indexOf('--title') + 1], 'Header for small screens');
  assert.match(create.body, /^Fits small screens\.\n?$/);
});

test("a delivery of someone else's project not sent yet waits for the owner: counted, important, of its own kind; once sent, for the reviewer", async () => {
  const run = delivered('site');
  const notice = notices().find(i => i.run === run.id);
  assert.deepEqual([notice.level, notice.title], ['important', 'Waiting for your OK to send']);
  const card = cardOf(run);
  assert.deepEqual([card.level, card.thirdParty, toSend(card), countedCard(card)], ['important', true, true, true]);
  assert.equal(kindOf(card), 'send');
  assert.equal(kindWord('send', t), 'To send');
  assert.equal(KIND_ICONS.send, 'pc', 'the computer: it is still on yours');
  assert.notEqual(KIND_ICONS.send, KIND_ICONS['third-party'], 'its own icon');
  assert.match(needsLine([{ kind: 'send' }, { kind: 'send' }, { kind: 'question' }], { t, esc }), /3 cards wait for you<\/strong>[\s\S]*2 to send · 1 question/);
  // Sent: it waits for the reviewer, as any of its pull requests.
  const r = await decide(run, 'send', { preview: (await dryRun(run)).preview.at });
  writeFileSync(prStates, JSON.stringify({ [r.url]: { state: 'OPEN', reviewDecision: '', reviewRequests: [{ login: 'otto' }], latestReviews: [] } }));
  await checkPullRequests(pullRequestTargets(notices(), listAll(), planItems()), config);
  const followed = cardOf(readRun(run.id));
  assert.deepEqual([followed.followUp.state, toSend(followed), countedCard(followed), kindOf(followed)], ['open', false, false, 'third-party']);
  const info = notices().find(i => i.run === run.id);
  assert.deepEqual([info.level, info.title], ['info', 'Waiting for a third-party review']);
});

test("after a failed send, the manager's open-pr sends again the title and the text the owner confirmed", async () => {
  const run = delivered('site');
  const shown = await dryRun(run);
  setGh({ down: true });
  assert.equal((await decide(run, 'send', { preview: shown.preview.at })).done, 'send_failed');
  setGh({ down: false });
  // The delivery's own text changed meanwhile: what goes is still the preview the owner confirmed.
  saveRun({ ...readRun(run.id), prOutcome: { ...readRun(run.id).prOutcome, change: 'Another text.' } });
  const r = await localpr.sendWithOk(run.id, { config });
  assert.equal(r.done, 'pr_opened');
  const create = creates().at(-1);
  assert.equal(create.args[create.args.indexOf('--title') + 1], TEXT.title);
  assert.match(create.body, /^The header now fits small screens\.\n\nTested on a phone and a laptop\.\n?$/);
});
