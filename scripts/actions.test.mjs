// Tests of the action cards of "Needs you" (src/actions.mjs): what only the owner can do, each kind with its button and
// gone with its cause, no matter shown twice, and one count for the menu, the tabs and the manager's line. Made-up names
// and records; nothing is opened or sent. They keep their own data folder: CHIEFMATE_DATA when given (run twice on the
// same one, they pass again), else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-actions-'));
process.env.CHIEFMATE_SMOKE = '1'; // no notification on the screen, no news to a manager
const temp = process.env.CHIEFMATE_DATA;
const { isAction, openCardsLine } = await import('../src/actions.mjs');
const { attentionItems, attentionSummary, unmarkSeen } = await import('../src/attention.mjs');
const decisions = await import('../src/decisions.mjs');
const { projectPulse, countedCard, managerSettles } = await import('../src/pulse.mjs');
const { newsMessage } = await import('../src/manager.mjs');
const { addItem } = await import('../src/planning.mjs');
const { waitingLine } = await import('../src/news.mjs');
const { ownerOnly } = await import('../src/server.mjs');
const { cardOutcomes } = await import('../ui/outcomes.js');
const { readState, saveRun, saveState } = await import('../src/store.mjs');
const appJs = readFileSync(new URL('../ui/app.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const prompt = readFileSync(new URL('../agents/manager.md', import.meta.url), 'utf8');

after(() => {
  if (own) removeTestFolder(temp);
});

// Every name is new on each run, so the same data folder can be used again.
let count = Number(String(Date.now()).slice(-8));
const id = name => `${name}${++count}`;
const HOUR = 3600_000;
const ago = ms => new Date(Date.now() - ms).toISOString();
const soon = ms => new Date(Date.now() + ms).toISOString();
const config = { owner: 'Ana', projects: { shop: { name: 'Shop', repository: 'ana/shop' }, reviewed: { name: 'Reviewed', repository: 'ana/reviewed', merge_by_owner: false } } };
const two = { ...config, accounts: [{ id: 'team', name: 'Team', config_dir: path.join(temp, 'team') }, { id: 'home', name: 'Home', config_dir: path.join(temp, 'home') }] };

/** What the app's state does: the notices, the cards and the counts. */
function now(facts = {}) {
  const { config: settings = config, runs = [], items = [], questions = [], needs = [], ...rest } = facts;
  const notices = attentionItems({ config: settings, runs, items, questions, needs, backups: [], logins: [], identities: [], switches: [], twins: [], ...rest });
  const cards = decisions.decisionCards({ config: settings, attention: notices, items, questions, pushes: [], cleanups: [], runs, prs: [] });
  const state = { projects: Object.entries(settings.projects).map(([key, p]) => ({ id: key, name: p.name })), decisions: cards, needs, planning: { items }, attention: { items: notices } };
  return { notices, cards, state: { ...state, pulse: projectPulse(state) }, pulse: projectPulse(state) };
}
const card = (facts, match) => now(facts).cards.find(c => c.id.startsWith(match));
const click = (c, action, facts) => decisions.decide({ card: c.id, action }, now(facts).cards);

// The app's own buttons of an action card (its outcomes' rows, ui/outcomes.js, each drawn by actButton in ui/app.js),
// with stand-ins for what it uses of the page.
const say = (text, values = {}) => text.replace(/\{(\w+)\}/g, (_, k) => values[k]);
const actButton = new Function('esc', 't', 'offered', 'assistButton', 'clockTime', `${/function actButton\(c, act, kind\) \{[\s\S]+?\n\}\n/.exec(appJs)[0]}; return actButton;`)(
  String, say, () => true, c => `<button data-account-assist="${c.account}">`, String);
const buttonsOf = c => cardOutcomes(c, say).filter(r => r.act).map(r => actButton(c, r.act, r.style === 'primary' ? '' : ' secondary')).join('');
const clicked = /const target = event\.target\.closest\('(\[data-run\].+?)'\);/.exec(appJs)[1];

const saved = run => { saveRun(run); return run; }; // a delivery's card reads its run
const paused = (more = {}) => ({ id: id('run'), project: 'shop', title: 'Photos', status: 'paused', note: 'The week is at 92%', pausedAt: ago(HOUR), created: ago(5 * HOUR), ...more });
const delivered = (more = {}) => saved({ id: id('run'), project: 'shop', title: 'Cart', status: 'done', created: ago(40 * HOUR), ended: ago(30 * HOUR), pullRequest: `https://github.com/ana/shop/pull/${++count}`, level: 2, ...more });
const memory = free => ({ machine: { memory: { free, total: 100 }, projects: [] } });
const waitingSignIn = (account, status = 'waiting') => ({ id: `assist:${account}:${status}:${ago(60_000)}`, account, level: 'urgent', title: `Sign in to ${account}`, text: 'In the private window.', at: ago(60_000) });
const windowReset = account => ({ id: `window-reset:${account}:${id('w')}`, level: 'urgent', kind: 'window-reset', account, view: 'usage', title: 'Work waits for the 5-hour window', text: 'A window reset gives it back now.' });

// ---------- Each kind: appears, has its button, leaves ----------

const KINDS = {
  'a run paused until the owner decides': () => {
    const r = paused();
    return { on: { runs: [r] }, off: { runs: [{ ...r, status: 'queued' }] }, id: `paused:${r.id}:`, button: `data-resume="${r.id}"`, also: ['data-ignore', `data-cancel="${r.id}"`], later: true };
  },
  'the session with usage to spare': () => {
    const offer = { window: id('w'), until: soon(HOUR), left: 0.4, at: ago(60_000) };
    return { on: { spare: offer }, off: { spare: null }, id: `spare:${offer.window}`, button: 'data-session-boost="on"', later: false };
  },
  'a window reset waiting for the owner': () => {
    const n = windowReset('main');
    return { on: { windowResets: [n] }, off: {}, id: n.id, button: 'data-window-reset-use="main"', later: true };
  },
  'a free reset about to expire': () => {
    const note = id('gift');
    const at = used => ({ config: { ...config, plan_resets: [{ kind: 'full', expires: '2020-01-01T00:00:00Z' }, { kind: 'full', expires: soon(10 * HOUR), note, used }] } });
    return { on: at(false), off: at(true), id: 'reset:', button: 'data-reset-used="2"', later: true };
  },
  'a sign-in of Claude Code ending': () => {
    const expires = soon(5 * HOUR + ++count);
    return { on: { logins: [{ warning: { step: '1d', expires }, account: { id: 'team', name: 'Team' } }] }, off: {}, id: `login:team:${expires}`, button: 'data-account-assist="team"', later: false };
  },
  'an assisted sign-in waiting': () => {
    const n = waitingSignIn('team');
    return { on: { identities: [n] }, off: { identities: [{ ...n, id: n.id.replace(':waiting:', ':verified:'), level: 'info' }] }, id: n.id, button: 'href="#usage"', later: true };
  },
  'the sign-in of the usage reading': () => ({ on: { config: { ...config, usage_reader: { enabled: true } } }, off: {}, id: 'reader:login', button: 'data-reader="login"', later: true }),
  'a file in quarantine': () => {
    const since = ago(++count);
    return { on: { quarantine: [{ project: 'shop', file: 'C:/copy/tool.exe', since }] }, off: {}, id: `quarantine:shop:${since}`, button: 'href="#operations"', later: false };
  },
  'a backup that failed': () => {
    const target = id('D:/copies');
    return { on: { backups: [{ target, cause: 'disk_full', since: ago(HOUR) }] }, off: {}, id: `backup:${target}`, button: null, later: true };
  },
  'low memory': () => ({ on: memory(5), off: memory(60), id: 'memory:low', button: 'href="#projects"', later: true }),
  'the manager failing': () => {
    const since = ago(++count);
    return { on: { managerFailing: { since, at: since, text: 'Invalid model', project: 'shop' } }, off: {}, id: `manager-failing:${since}`, button: 'data-call-engineering="shop"', later: false };
  },
  'an update blocked': () => ({ on: { update: { waiting: 2, blocked: 'changes' } }, off: { update: { waiting: 0 } }, id: 'update:changes', button: 'href="#manager"', later: true }),
  'updates stopped': () => {
    const branch = id('side');
    return { on: { update: { offMain: { branch } } }, off: {}, id: `update:branch:${branch}`, button: 'href="#manager"', later: true };
  },
  "a board item's pull request that is no run's": () => {
    const item = { id: ++count, project: 'shop', title: 'Prices', status: 'waiting_owner', pr: `https://github.com/ana/shop/pull/${++count}`, updated: ago(HOUR) };
    return { on: { items: [item] }, off: { items: [{ ...item, status: 'done' }] }, id: `plan:${item.id}:`, button: `href="${item.pr}"`, later: true };
  },
};

for (const [name, make] of Object.entries(KINDS)) {
  test(`an action card: ${name}`, async () => {
    const k = make();
    const before = now();
    const on = now(k.on);
    const c = on.cards.filter(x => x.id.startsWith(k.id));
    assert.equal(c.length, 1, `one card: ${JSON.stringify(on.notices.map(n => n.id))}`);
    assert.equal(c[0].kind, 'action');
    assert.ok(c[0].title && c[0].what && c[0].what !== c[0].title, 'its title and one sentence');
    const html = buttonsOf(c[0]);
    if (k.button) assert.ok(html.includes(k.button), html);
    else assert.equal(html, '');
    for (const more of k.also ?? []) assert.ok(html.includes(more), html);
    // Its buttons are the app's own: each is one the app's click already takes.
    for (const [, attribute] of html.matchAll(/<button[^>]*? (data-[a-z-]+)[ =]/g)) assert.ok(clicked.includes(`[${attribute}]`), attribute);
    assert.equal(c[0].later, k.later);
    // Counted once, everywhere: the pulse's total is the cards counted (no call nor request here), and it lights.
    assert.equal(on.pulse.total, on.cards.filter(countedCard).length);
    assert.equal(on.pulse.total, before.pulse.total + 1);
    const need = [...on.pulse.projects.map(p => p.needs), on.pulse.other].flatMap(n => n.items).filter(i => i.id === c[0].id);
    assert.deepEqual(need.map(i => [i.kind, i.lights]), [['action', true]]);
    assert.equal(c[0].approve, false, 'no approval in it');
    for (const action of ['approve', 'discard', 'answer', 'retry']) await assert.rejects(click(c[0], action, k.on), /does not take that action/);
    if (k.later) {
      await click(c[0], 'later', k.on);
      const left = now(k.on);
      assert.equal(left.cards.find(x => x.id === c[0].id).seen, true, 'left for later');
      assert.equal(left.pulse.total, on.pulse.total - 1, 'not counted');
      unmarkSeen([c[0].id]);
    } else await assert.rejects(click(c[0], 'later', k.on), /does not take that action/);
    // Gone with its cause.
    const off = now(k.off);
    assert.ok(!off.cards.some(x => x.id === c[0].id), 'it leaves by itself');
    assert.equal(off.pulse.total, before.pulse.total);
  });
}

test('what only informs, or is the manager\'s, stays a notice with no card', () => {
  const failed = { id: id('run'), project: 'shop', title: 'Menu', status: 'failed', created: ago(HOUR), ended: ago(HOUR), result: 'Error' };
  const thirdParty = { id: ++count, project: 'reviewed', title: 'Theirs', status: 'waiting_owner', pr: `https://github.com/ana/reviewed/pull/${++count}` };
  const onlyWaits = { id: ++count, project: 'shop', title: 'Check the panel', status: 'waiting_owner' };
  const { notices, cards, pulse } = now({
    runs: [failed], items: [thirdParty, onlyWaits], usage: { seven_day: { used: 0.95, resets: soon(50 * HOUR) } }, update: { waiting: 1, blocked: 'timeout' },
    identities: [{ id: `identity:team:changed:${ago(++count)}`, account: 'team', level: 'urgent', title: 'Another account', text: 'x', manager: true }, waitingSignIn('home', 'wrong')],
    switches: [{ id: id('switch:'), title: 'Switched', text: 'x', at: ago(60_000) }], twins: [{ id: id('twins:'), level: 'important', title: 'Twins', text: 'x', manager: true }],
  });
  for (const start of [`failed:${failed.id}`, 'usage:', 'update:timeout', 'identity:', 'assist:', 'switch:', 'twins:', `plan:${thirdParty.id}:`, `plan:${onlyWaits.id}:`]) {
    assert.ok(notices.some(n => n.id.startsWith(start)), `the notice ${start}`);
  }
  assert.deepEqual(cards.map(c => c.id), []);
  assert.equal(pulse.total, 0);
  assert.equal(notices.find(n => n.id === `failed:${failed.id}`).manager, true, 'a failed run is the manager\'s');
  assert.equal(notices.find(n => /^assist:home:wrong/.test(n.id)).manager, true);
});

test('a paused run held by an open session, or that waits for an answer, is no action', () => {
  const held = paused();
  const parked = paused({ parked: { request: 'q' }, requests: [{ id: 'q', status: 'open', what: 'Sign in' }] });
  const { cards } = now({ runs: [held, parked], sessionHeld: [held.id] });
  assert.deepEqual(cards.map(c => c.id), []);
  // The session gone, or the request answered with the run still paused: it waits for the owner after all.
  const after = now({ runs: [held, { ...parked, requests: [{ id: 'q', status: 'done' }] }] });
  assert.deepEqual(after.cards.map(c => c.run).sort(), [held.id, parked.id].sort());
  // Paused again: a new card, even if the first was left for later.
  assert.notEqual(card({ runs: [{ ...held, pausedAt: ago(60_000) }] }, `paused:${held.id}`).id, after.cards.find(c => c.run === held.id).id);
});

// ---------- Not now, and a cause that flickers ----------

test('a cause that flickers neither makes the card blink nor asks again', async () => {
  const note = id('gift');
  // Memory: from 15% free until 20%.
  const share = free => !!card(memory(free), 'memory:low');
  assert.deepEqual([18, 14, 16, 19.9, 20, 16].map(share), [false, true, true, true, false, false], note);
  // Left for later, gone and back within the hour: still left for later. Past it, it asks again.
  await click(card(memory(5), 'memory:low'), 'later', memory(5));
  assert.equal(share(60), false);
  assert.equal(card(memory(5), 'memory:low').seen, true, 'back at once: still left for later');
  assert.equal(share(60), false);
  const state = readState();
  state.attention_gone['memory:low'] = ago(2 * HOUR);
  saveState(state);
  now(memory(60));
  assert.equal(card(memory(5), 'memory:low').seen, false, 'back much later: it asks again');
  assert.equal(readState().attention_gone['memory:low'], undefined);
  now(memory(60));
  // A notice that is no action keeps its rule: back, it is new.
  assert.equal(isAction({ id: 'reader:page', kind: 'reader' }), false);
});

// ---------- No duplicates ----------

const matters = ({ notices, cards }) => {
  const carded = new Set(cards.map(c => c.id));
  return notices.filter(n => !n.covered).map(n => `${carded.has(n.id) ? 'card' : 'notice'} ${n.id.split(':')[0]}`).sort();
};

test('a stalled delivery is its own card, up to a month old, and nothing besides', () => {
  const r = delivered();
  const old = delivered({ ended: ago(9 * 24 * HOUR), created: ago(9 * 24 * HOUR) });
  const onBoard = delivered();
  const item = { id: ++count, project: 'shop', title: 'Cart', status: 'waiting_owner', run: onBoard.id, pr: onBoard.pullRequest };
  const state = now({ runs: [r, old, onBoard], items: [item] });
  assert.deepEqual(matters(state), ['card plan', 'card pr', 'card pr']);
  assert.deepEqual(state.notices.filter(n => n.kind === 'stale').map(n => [n.run, n.covered]).sort(), [[r.id, `pr:${r.id}`], [old.id, `pr:${old.id}`], [onBoard.id, `plan:${item.id}:${onBoard.pullRequest}`]].sort());
  const needs = state.pulse.projects.find(p => p.id === 'shop').needs;
  assert.deepEqual([needs.count, needs.quiet], [2, 1], 'the one over three days old is discreet');
  assert.deepEqual(attentionSummary(state.notices).counts, { urgent: 0, important: 3, info: 0 }, 'each once');
});

test('a stalled delivery left for later comes back on its card a day later, with no notice besides', async () => {
  const r = delivered();
  const facts = { runs: [r] };
  await click(card(facts, `pr:${r.id}`), 'later', facts);
  assert.equal(card(facts, `pr:${r.id}`).seen, true);
  const state = readState();
  state.attention_seen[`pr:${r.id}`] = ago(25 * HOUR);
  saveState(state);
  assert.equal(card(facts, `pr:${r.id}`).seen, false);
  assert.deepEqual(matters(now(facts)), ['card pr']);
});

test('an account has one card for its sign-in', () => {
  const login = (step, account = { id: 'team', name: 'Team' }) => ({ warning: { step, expires: step === 'signed_out' ? null : soon(5 * HOUR) }, account });
  const alarm = { id: `identity:team:signed_out:${ago(++count)}`, account: 'team', level: 'urgent', title: 'No one is signed in to Team', text: 'x', manager: true };
  const waiting = waitingSignIn('team');
  assert.deepEqual(matters(now({ config: two, logins: [login('1d')], identities: [alarm, waiting] })), ['card assist']);
  assert.deepEqual(matters(now({ config: two, logins: [login('signed_out')], identities: [alarm] })), ['card login']);
  // Another account's sign-in is another matter; the only account's has no name.
  assert.deepEqual(matters(now({ config: two, logins: [login('1d', { id: 'home', name: 'Home' })], identities: [waiting] })), ['card assist', 'card login']);
  assert.deepEqual(matters(now({ logins: [{ ...login('1d'), account: null }], identities: [waiting] })), ['card assist']);
  // The card says what it stands for.
  assert.match(card({ config: two, logins: [login('1d')], identities: [waiting] }, 'assist:').detail, /about to end/);
});

test('a window reset and a free reset of one account are one card; the soonest to expire stands for the others', async () => {
  const week = { seven_day: { used: 0.95, resets: soon(50 * HOUR) } };
  const grants = [{ kind: 'full', expires: soon(60 * HOUR), note: id('b') }, { kind: 'full', expires: soon(20 * HOUR), note: id('a') }];
  const facts = { config: { ...config, plan_resets: grants }, usage: week };
  const of = more => now({ ...facts, ...more });
  const first = of();
  const shown = first.cards.filter(c => c.kind === 'action');
  assert.deepEqual(shown.map(c => [c.action, c.reset]), [['reset', 2]], 'the first to expire');
  assert.match(shown[0].detail, /almost used up/);
  assert.equal(first.notices.filter(n => n.kind === 'reset' && n.covered === shown[0].id).length, 2);
  // While a window reset of that account waits, it is the only card; left for later, the free reset's is back.
  const reset = windowReset('main');
  const both = { ...facts, windowResets: [reset] };
  const cards = now(both).cards;
  assert.deepEqual(cards.map(c => c.action), ['window-reset']);
  await click(cards[0], 'later', both);
  assert.deepEqual(now(both).cards.filter(c => !c.seen).map(c => c.action), ['reset']);
  // Another account's window reset hides nothing.
  assert.deepEqual(now({ ...facts, windowResets: [windowReset('other')] }).cards.map(c => c.action).sort(), ['reset', 'window-reset']);
});

// ---------- What the manager asks the owner to do ----------

const clean = () => decisions.openQuestions().filter(q => q.todo).length;
// A question about a project is about one of its tasks.
const task = () => addItem({ project: 'shop', title: `The keys ${id('t')}`, status: 'todo' }, { by: 'manager' }).id;

test('"ask-owner --todo": a card with "I did it", told to the manager and undoable', async () => {
  // The manager's line names six: what another test left open on the same data would push this one out of it.
  for (const x of decisions.openQuestions()) await decisions.closeOwnQuestion(x.id, { reason: 'Left by another test' }, config);
  const start = clean();
  const q = decisions.addQuestion({ question: `Create the key ${id('k')}`, context: 'The shop needs it.', project: 'shop', level: 1, todo: true, plan: task() }, config);
  assert.equal(clean(), start + 1);
  const at = () => now({ questions: decisions.openQuestions().filter(x => x.id === q.id) });
  const c = at().cards[0];
  assert.deepEqual([c.kind, c.action, c.title, c.what, c.project], ['action', 'todo', q.question, 'The shop needs it.', 'shop']);
  assert.deepEqual([managerSettles(c), countedCard(c)], [false, true], 'never folded, whatever its level');
  assert.deepEqual(at().pulse.projects.find(p => p.id === 'shop').needs.kinds, { action: 1 });
  assert.match(decisions.questionsLine(), new RegExp(`#${q.id} .*\\(to do; level 1\\)`));
  const decide = fields => decisions.decide({ card: c.id, rev: c.rev, ...fields }, at().cards);
  const done = await decide({ action: 'answer', option: c.options[0] });
  assert.equal(done.done, 'answered');
  assert.ok(!at().cards.length, 'gone once done');
  const closed = { ...q, status: 'answered', answer: c.options[0], note: 'It is in the safe' };
  assert.match(decisions.questionNews(closed), /says they did what you asked of them, #\d+ .*and wrote: It is in the safe/);
  assert.match(decisions.questionNews({ ...closed, answer: null }), /wrote about what you asked/);
  // Undone while the manager has not read it: back as it was.
  assert.equal(decisions.undoBlock({ kind: 'question', to: 'answered', undo: { question: q.id } }), null);
  decisions.undoDecision(done.logged);
  assert.equal(at().cards.length, 1);
  // Not now, a word instead of the button, an old card refused, a discard.
  await decide({ action: 'later' });
  assert.equal(at().cards[0].seen, true);
  decisions.editQuestion(q.id, { question: 'Create the test key' }, config);
  await assert.rejects(decide({ action: 'answer', option: c.options[0] }), /changed since/);
  const written = await decisions.decide({ card: c.id, action: 'answer', note: 'Next week', rev: 2 }, at().cards);
  assert.equal(written.note, 'Next week');
});

test('the manager hears how many of its open questions its line leaves out', async () => {
  const before = decisions.openQuestions().length;
  const plan = task();
  const made = Array.from({ length: 8 }, () => decisions.addQuestion({ question: `Sign the paper ${id('p')}`, project: 'shop', level: 1, todo: true, plan }, config));
  const close = x => decisions.closeOwnQuestion(x.id, { reason: 'Test over' }, config);
  assert.ok(decisions.questionsLine().includes(`; and ${before + 2} more ("ask-owner list" shows them all).`));
  for (const x of made.slice(0, 2 + before)) await close(x);
  assert.equal(decisions.openQuestions().length, 6);
  assert.ok(!decisions.questionsLine().includes('more ("ask-owner list"'), 'six: all named');
  for (const x of made.slice(2 + before)) await close(x);
});

test('an action of the manager\'s has no options, and closes with what it is about', async () => {
  assert.throws(() => decisions.addQuestion({ question: 'Do it', options: 'A|B', todo: true }, config), /nothing to choose/);
  assert.throws(() => decisions.addQuestion({ question: 'Do it', recommend: 'A', todo: true }, config), /nothing to choose/);
  const q = decisions.addQuestion({ question: `Call the bank ${id('k')}`, level: 2, todo: true }, config);
  assert.throws(() => decisions.editQuestion(q.id, { options: 'A|B' }, config), /has no options/);
  decisions.editQuestion(q.id, { context: 'About the card' }, config);
  const { question } = await decisions.closeOwnQuestion(q.id, { reason: 'Not needed any more' }, config);
  assert.equal(question.status, 'closed');
  // Opened by the manager as any question; the click stays the owner's.
  assert.equal(ownerOnly('/api/ask-owner', { question: 'x', todo: true }), false);
  assert.equal(ownerOnly('/api/decide', { card: `question:${q.id}`, action: 'answer' }), true);
});

// ---------- The whole section, and the manager's line ----------

test('a made-up full state: every matter once, one count for all', () => {
  const run = paused();
  const delivery = delivered();
  const question = { id: 990001, question: 'Which color?', options: ['Blue', 'Red'], at: ago(HOUR), status: 'open', level: 2, rev: 1, project: 'shop' };
  const todo = { ...question, id: 990002, question: 'Create the key', options: ['I did it'], todo: true };
  const items = [{ id: 880001, project: 'shop', title: 'Search', status: 'triaged', level: 2 }, { id: 880002, project: 'shop', title: 'Look at the panel', status: 'waiting_owner' }];
  const needs = [
    { id: 'c1', run: 'r-call', project: 'shop', title: 'Photos', what: 'Sign in', at: ago(HOUR) },
    { id: 'c2', run: 'r-call', project: 'shop', title: 'Photos', what: 'Later', at: ago(HOUR), deferred: { at: ago(60_000) } },
    { id: 'p1', session: 's1', project: 'shop', title: 'Codex', kind: 'permission', what: 'Delete a file', at: ago(HOUR) },
  ];
  const expires = soon(5 * HOUR);
  const facts = {
    config: { ...two, plan_resets: [{ kind: 'full', expires: soon(20 * HOUR), account: 'team' }] }, runs: [run, delivery], items, questions: [question, todo], needs,
    logins: [{ warning: { step: '1d', expires }, account: { id: 'team', name: 'Team' } }], identities: [waitingSignIn('team')], windowResets: [windowReset('team')],
    spare: { window: id('w'), until: soon(HOUR), left: 0.3, account: 'team', accountName: 'Team' }, quarantine: [{ project: 'shop', file: 'C:/x.exe', since: ago(HOUR) }],
    backups: [{ target: 'local', cause: 'disk_full', since: ago(HOUR) }], managerFailing: { since: ago(HOUR), at: ago(HOUR), text: 'Invalid', project: 'shop' },
    update: { waiting: 1, blocked: 'merge' }, ...memory(5),
  };
  const { cards, notices, pulse, state } = now(facts);
  const kinds = {};
  for (const c of cards) kinds[c.action ?? c.kind] = (kinds[c.action ?? c.kind] ?? 0) + 1;
  assert.deepEqual(kinds, { paused: 1, merge: 1, question: 1, todo: 1, decision: 1, account: 1, 'window-reset': 1, spare: 1, quarantine: 1, backup: 1, 'manager-failing': 1, update: 1, memory: 1 });
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
  assert.deepEqual(notices.filter(n => n.covered).map(n => n.kind).sort(), ['login', 'reset', 'stale']);
  // Left out of the cards: the calls and the request (their own lists) and the board item that only waits.
  const carded = new Set(cards.map(c => c.id));
  assert.deepEqual(notices.filter(n => !n.covered && !carded.has(n.id)).map(n => n.kind).sort(), ['needs', 'needs', 'needs', 'proposal']);
  // One count: the cards, the call not left for later and the session's request.
  assert.equal(pulse.total, cards.filter(countedCard).length + 2);
  assert.equal(pulse.total, 15);
  assert.equal(pulse.total, pulse.projects.reduce((n, p) => n + p.needs.count + p.needs.quiet, pulse.other.count + pulse.other.quiet));
  const line = openCardsLine('Ana', state);
  assert.match(line, /^Open cards in "Needs you" \(15; Ana already sees each/);
  assert.match(line, /call \(already Ana's to answer\) "Photos" \(shop\)/);
  assert.match(line, /and 3 more\./);
  assert.match(openCardsLine('Ana', now().state), /none waits for Ana\./);
  assert.equal(openCardsLine('Ana'), '', 'with no server running, nothing is read');
  assert.equal(line.split('\n').length, 1);
});

test('the app shows each matter once: the band, the pages and the section', () => {
  // (an archived project's notices wait in each screen's archive section, ui/archive.js)
  assert.match(appJs, /const attnItems = \(\) => \(online \? \(state\?\.attention\?\.items \?\? \[\]\)\.filter\(i => !i\.covered && !i\.standing\) : \[\]\);/);
  // The band leaves out what has a card, the calls, and the ones left for later.
  const band = /function bandItems[\s\S]+?\n\}\n/.exec(appJs)[0];
  assert.match(band, /!carded\.has\(i\.id\) && !inCallBar\(i\) && !callLater\(i\)/);
  // A project's page doesn't list again what is in Needs you.
  assert.match(/function drawProjectNeeds[\s\S]+?\n\}\n/.exec(appJs)[0], /!carded\.has\(i\.id\) && !ownerNeed\(i\)/);
  // The section lists the calls as cards with their answer field, and the ones left for later in their fold; there, the
  // bar doesn't repeat them.
  const section = /function drawDecisions[\s\S]+?\n\}\n/.exec(appJs)[0];
  assert.match(section, /calls\.map\(callCardHtml\)/);
  assert.match(/function callsBar[\s\S]+?\n\}\n/.exec(appJs)[0], /callsListed\(\)/);
  const card = /function callCardHtml[\s\S]+?\n\}\n/.exec(appJs)[0];
  // Its outcomes (ui/outcomes.js): the agent's options or I did it, and Not now, each with its line.
  for (const part of ['data-call-open', 'data-needs-done', 'data-answer', 'data-call-later', 'callOutcomes(', 'replyField(']) assert.ok(card.includes(part), part);
  assert.match(section, /fold\('later', .+, later, laterCalls\)/);
  const call = /function callHtml[\s\S]+?\n\}\n/.exec(appJs)[0];
  for (const button of ['data-call-open', 'data-needs-done', 'data-call-answer', 'data-call-later']) assert.ok(call.includes(button), button);
});

test('the manager points to the section instead of listing it again', () => {
  const event = kind => ({ kind, text: 'x', at: ago(60_000) });
  for (const kind of ['back', 'autopilot_report', 'plan_proposed', 'run_finished', 'merge_failed', 'conflict']) assert.match(newsMessage('Ana', [event(kind)], false, null), /"Needs you"/, kind);
  assert.match(newsMessage('Ana', [event('back')], false, null), /is not listed again/);
  assert.match(newsMessage('Ana', [event('merge_failed')], false, null), /--todo --run/);
  const call = { id: 'a', status: 'open', wait: true, what: 'Sign in' };
  assert.match(waitingLine([{ id: 'r1', title: 'T', project: 'p', status: 'running', requests: [call] }]), /Don't list them in the summary/);
  assert.match(prompt, /\*\*What depends on \{\{owner\}\} is always a card\.\*\*/);
  assert.match(prompt, /never ask for a yes in the conversation for it/);
  assert.ok(!/put it in the summary|keep those questions for later/.test(prompt));
});

test("the manager's cards line names a board item's card by its code first, as the app shows it in every list", async () => {
  const { projectCodes } = await import('../src/matters.mjs');
  const codes = projectCodes({ site: { name: 'Atlas Site' } });
  const state = { decisions: [], pulse: { projects: [{ id: 'site', needs: { items: [{ kind: 'merge', title: 'IDECAN: still needed?', item: 693 }, { kind: 'question', title: 'No item', item: null }] } }], other: { items: [] } } };
  const line = openCardsLine('Ana', state, codes);
  assert.ok(line.includes(`merge ${codes.site}-693 "IDECAN: still needed?" (site)`), line);
  assert.match(line, /question "No item" \(site\)/, 'a card with no item keeps its title alone');
  assert.match(line, /by the card's code first/);
  assert.match(openCardsLine('Ana', state), /merge #693 "IDECAN/, 'with no codes, its number');
});
