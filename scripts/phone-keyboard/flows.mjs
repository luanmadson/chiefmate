// The screens walked on each phone, as the owner would. Each flow says which made-up data it needs ("scene": the
// request to act first in the call bar, the question first, or no call) and returns what it measured.
// ctx: { page, model, server, open(hash), tap(selector), type(lines), measure({ field, send }), capture(name), sleep(ms) }
import { lookAll, sideways, width } from './width.mjs';

const REFRESH = 3200; // the app reads Chiefmate every 2.5 s while in view: a bit more than one reading

const replyField = '.call-bar .call-answer textarea[data-reply]';
const replySend = '.call-bar .call-answer [data-reply-send]';

// Where the page is, the keyboard closed: the app on the whole screen, the bottom bar, the title bar, the screen's own
// scrolling and the field ("field": its selector).
const placeOf = (page, field = null) => page.eval(`(() => {
  const app = document.querySelector('.app').getBoundingClientRect();
  const panel = document.querySelector('#agent-panel');
  const shown = s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none'; };
  const view = document.querySelector('.view.active');
  const el = ${JSON.stringify(field)} ? document.querySelector(${JSON.stringify(field)}) : null;
  return {
    keyboard: !!window.__keyboard?.().open, typing: document.documentElement.className.includes('typing'), appTop: Math.round(app.top), appBottom: Math.round(app.bottom),
    screen: innerHeight, nav: shown('.nav'), title: shown('.app-header'), panelTop: panel.hidden ? null : Math.round(panel.getBoundingClientRect().top),
    viewScroll: view ? Math.round(view.scrollTop) : null, fieldTop: el ? Math.round(el.getBoundingClientRect().top) : null,
  };
})()`);

// The keyboard closed (the field left): everything back in place, the app on the whole screen. With "before" (placeOf
// before the field was tapped), what is not where it was ("moved") and where it was then ("was").
async function closeKeyboard({ page, sleep, capture }, { field = null, before = null, shot = null } = {}) {
  await page.eval('document.activeElement?.blur()');
  await sleep(900);
  const after = await placeOf(page, field);
  if (before) {
    after.moved = Object.keys(before).filter(k => before[k] !== after[k]);
    after.was = Object.fromEntries(after.moved.map(k => [k, before[k]]));
  }
  if (shot) await capture(shot);
  return after;
}

// A toast or the Undo band with an agent's panel open: where it is, whether it is seen (not drawn under the panel: what
// the point at its middle shows; a toast lets taps through, so it takes them for this one look) and what of the panel
// it covers.
const overPanel = (page, selector) => page.eval(`(() => {
  const b = document.querySelector(${JSON.stringify(selector)});
  if (!b || b.hidden || (b.id === 'toast' && !b.classList.contains('visible'))) return null;
  const r = b.getBoundingClientRect(), vv = visualViewport;
  b.style.pointerEvents = 'auto';
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  b.style.pointerEvents = '';
  const over = s => { const x = document.querySelector(s)?.getBoundingClientRect(); return !!x && r.bottom > x.top && r.top < x.bottom && r.right > x.left && r.left < x.right; };
  return {
    top: Math.round(r.top - vv.offsetTop), bottom: Math.round(r.bottom - vv.offsetTop), left: Math.round(r.left), right: Math.round(r.right), seen: !!hit && b.contains(hit),
    overField: over('#agent-form textarea'), overSend: over('#agent-form button[type=submit]'), overClose: over('#agent-close'), text: b.textContent.trim().slice(0, 60),
  };
})()`);

// The call bar whole: on a phone it starts minimized into one line (an older app has no such line).
const openBar = page => page.eval("document.querySelector('.call-line')?.click()");

/**
 * The live conversation with a task's agent (src/talk.mjs), made up in the page: no step runs here. asked: { run (the
 * shop's run), project, agent, title, state: "offer" (a task at work, no conversation yet), "pending", "answering",
 * "waiting", "back" (just ended: the task goes on), "ended" (the run canceled), "parked" (paused waiting for the owner),
 * "resuming", "tool" (a Codex step), "lead", "queued", "several" }. Runs in the page (toString), so it stands alone.
 */
function taskTalk(asked, at) {
  const { run, project = 'loja', agent = 'designer', title = 'Frete no checkout', state } = asked;
  const on = ['pending', 'answering', 'waiting', 'resuming'].includes(state);
  const paused = ['parked', 'resuming'].includes(state);
  const target = { run, title, step: 1, agent, state: paused ? 'parked' : 'working', on, fallback: { tool: 'tool', lead: 'lead' }[state] ?? null, tool: state === 'tool' ? 'codex' : 'claude' };
  const other = { run: `${run}-b`, title: 'Fotos da coleção de verão', step: 2, agent: 'generalist', state: 'paused', on: false, fallback: null, tool: 'claude' };
  const minute = n => new Date(Date.parse(at) - n * 60_000 + 60_000).toISOString();
  const said = [];
  if (['pending', 'answering', 'waiting', 'back'].includes(state)) {
    said.push({ id: 'lt-open', at: minute(6), who: 'system', kind: 'talk-open', step: 1, agent });
    said.push({ id: 'lt-o1', at: minute(5), who: 'owner', step: 1, text: 'Antes de seguir: o frete grátis vai valer só para o Sul e o Sudeste. Ajuste o texto do checkout para dizer isso.', status: state === 'pending' ? 'pending' : 'delivered' });
  }
  if (['waiting', 'back'].includes(state)) {
    said.push({ id: 'lt-a1', at: minute(3), who: 'agent', kind: 'answer', step: 1, agent, text: 'Feito: o checkout agora diz "Frete grátis para o Sul e o Sudeste" e mostra o valor fixo para as outras regiões. Ajustei o teste e fiz o commit na branch da tarefa. Quer mudar mais alguma coisa antes de eu voltar aos testes do frete?' });
  }
  if (state === 'back') said.push({ id: 'lt-end', at: minute(1), who: 'system', kind: 'talk-end', why: 'owner', step: 1, agent });
  if (state === 'ended') said.push({ id: 'lt-end', at: minute(1), who: 'system', kind: 'talk-end', why: 'ended', step: 1, agent });
  if (state === 'parked') said.push({ id: 'lt-req', at: minute(12), who: 'agent', kind: 'request', step: 1, agent, text: 'Confirme no painel da transportadora o valor fixo do frete para o Norte.', request: 'frete02' });
  return {
    run,
    // what Chiefmate answers when the app opens the conversation or lets the task go on
    reply(path) {
      // the app before this change: Work now opened a separate session (seed.mjs "loja-agora"), as Chiefmate answered then
      if (asked.before) return path.includes('/api/work-now') ? { id: 'loja-agora', project, status: 'open' } : null;
      if (path.includes('/api/work-now')) return state === 'several' && !asked.chosen ? { choose: [target, other] } : { talk: { run, agent, title, step: 1 } };
      if (path.includes('/api/run/talk-live')) return { ok: true };
      return null;
    },
    state(d) {
      d.taskTalk = { ...(d.taskTalk ?? {}), [project]: state === 'queued' ? { targets: [], queued: [{ run, title }] } : { targets: state === 'several' ? [target, other] : [target], queued: [] } };
      // the run at work, as the server shows one going on (the made-up run has no process here)
      const going = !paused && !['ended', 'queued', 'several'].includes(state);
      if (going && !(d.running ?? []).some(r => r.id === run)) {
        d.running = [...(d.running ?? []), {
          id: run, kind: 'task', project, title, summary: title, status: 'running', origin: 'app', branch: `chiefmate/${run}`, created: minute(30), started: minute(28),
          steps: [{ agent, status: 'running', instruction: title, started: minute(28) }], step: 1, agent, stepStarted: minute(28), context: null, actions: [], talking: true,
          doing: 'Rodando os testes do frete', pastLimits: null, speech: null,
        }];
      }
      for (const r of d.running ?? []) if (r.id === run) r.liveTalk = on ? { agent, step: 1, state: state === 'resuming' ? 'starting' : state } : null;
    },
    feed(f) {
      f.talk = [...(f.talk ?? []), ...said];
      if (state === 'ended') Object.assign(f, { status: 'canceled', live: false, talking: false, stepStatus: 'canceled', doing: null, liveTalk: null });
      else if (paused) Object.assign(f, { status: 'paused', live: false, talking: false, stepStatus: 'paused', doing: null, note: null });
      if (state === 'parked') f.requests = [{ id: 'frete02', step: 1, agent, what: said.at(-1).text, wait: true, status: 'open', at: minute(12) }];
      if (state !== 'ended' && state !== 'queued') f.liveTalk = { step: 1, agent, fallback: target.fallback, paused, on, state: on ? (state === 'resuming' ? 'starting' : state) : null, since: on ? minute(6) : null };
    },
  };
}
const TASK_TALK = taskTalk.toString();

/**
 * "Work now" with an agent the owner chooses (ui/workwith.js), made up in the page over what the server lists
 * (state.charge.<project>.work.agents): asked: { project, task (the member at work on the shop's task), open (the member
 * whose "Work now" session, "loja-agora", is open), names ({ member: made-up name }) }. /api/work-now answers { switch }
 * for another member while one is open, the session once the owner says to end it. Runs in the page (toString).
 */
function workWith(asked) {
  const { project = 'loja', task = null, open = null, names = {}, run = '2026-11-29-0905-designer', title = 'Frete no checkout' } = asked;
  const named = a => (names[a.member] ? { ...a, name: names[a.member] } : a);
  let agents = [];
  return {
    reply(path, body) {
      if (!path.includes('/api/work-now')) return null;
      const who = agents.find(a => a.key === body.member || a.member === body.member);
      if (open && who && who.member !== open && !body.switch) {
        const was = agents.find(a => a.member === open);
        return { switch: { id: 'loja-agora', member: open, memberName: was?.name ?? open, to: who.member, toName: who.name } };
      }
      return { id: 'loja-agora', project, status: 'open', work: true, member: who?.member ?? null, memberName: who?.name ?? null, ...(body.switch ? { replaced: 'loja-agora' } : {}) };
    },
    state(d) {
      const work = d.charge?.[project]?.work;
      if (!work) return;
      work.agents = (work.agents ?? []).map(a => named({ ...a, tasks: a.member === task ? [{ run, title, state: 'working', talk: true }] : [], session: a.member === open ? 'loja-agora' : null }));
      agents = work.agents;
      // an older app's server lists no agents: the session's own member, by its made-up name
      const mine = agents.find(a => a.member === open) ?? (open ? { member: open, name: names[open] ?? open } : null);
      if (!mine) return;
      Object.assign(work, { session: 'loja-agora', member: mine.member, memberName: mine.name });
      for (const x of d.sessions?.open ?? []) if (x.id === 'loja-agora') Object.assign(x, { work: true, member: mine.member, memberName: mine.name, name: `Loja virtual: ${mine.name}, trabalhando com você` });
    },
  };
}
const WORK_WITH = workWith.toString();
/** In the page: the made-up clone's real folder written as D:/loja; whether a path of this computer's users is still shown. */
function tidyPaths() {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const clone = /[A-Za-z]:[\\/]\S*?clones[\\/]loja/g;
  while (w.nextNode()) w.currentNode.nodeValue = w.currentNode.nodeValue.replace(clone, 'D:/loja');
  for (const x of document.querySelectorAll('[title]')) x.title = x.title.replace(clone, 'D:/loja');
  return /[\\/]Users[\\/]/i.test(document.body.innerText);
}
const TIDY = `(${tidyPaths})()`;
/** In the page: the test app's missing Claude Code (CHIEFMATE_CLAUDE) shown as "claude"; whether a path of this computer's users is still shown. */
function hideClaude() {
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const path = /[A-Za-z]:[\\/]\S*?no-claude(\.exe)?/g;
  while (w.nextNode()) w.currentNode.nodeValue = w.currentNode.nodeValue.replace(path, 'claude');
  for (const x of document.querySelectorAll('a[title]')) x.title = x.title.replace(path, 'claude');
  return /[\\/]Users[\\/]/i.test(document.body.innerText);
}
const HIDE_CLAUDE = `(${hideClaude})()`;

// A made-up state in the page (no Claude Code runs here): what the app reads, changed as "phone-check" (localStorage)
// says, from the next load. { work: the manager and the live sessions at work, with three messages in each queue;
// calls: false, no call from the crew; project: the live sessions are this project's; coarse: false, a phone whose touch screen the browser doesn't tell;
// unseen: the app opened with the keyboard already there, so nothing tells it is open }
const MADE_UP = `(() => {
  const asked = JSON.parse(localStorage.getItem('phone-check') ?? '{}');
  if (asked.coarse === false) {
    const real = window.matchMedia.bind(window);
    window.matchMedia = query => (/pointer: *coarse/.test(query) ? { matches: false, media: query, addEventListener() {}, removeEventListener() {} } : real(query));
  }
  const real = window.fetch;
  const at = new Date(Date.now() - 60000).toISOString();
  const line = (id, text) => ({ id, at, text });
  const queue = [line('q1', 'Confira também o frete para Porto Alegre.'), line('q2', 'E veja o prazo da coleção nova.'), line('q3', 'Depois me mande o resumo do dia.')];
  const talk = asked.talk ? (${TASK_TALK})(asked.talk, at) : null;
  const who = asked.who ? (${WORK_WITH})(asked.who) : null;
  window.fetch = async (url, ...rest) => {
    const path = String(url?.url ?? url);
    let body = {};
    try { body = JSON.parse(rest[0]?.body ?? '{}'); } catch {}
    const reply = talk?.reply(path) ?? who?.reply(path, body);
    if (reply) return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
    const r = await real(url, ...rest);
    const state = path.includes('/api/state'), session = path.includes('/api/session/') && !path.includes('/api/session/say');
    const feed = !!talk && path.includes(\`/api/run/\${talk.run}/feed\`);
    if (!r.ok || !(state || session || feed)) return r;
    const d = await r.json();
    if (feed) talk.feed(d);
    if (state && talk) talk.state(d);
    if (state && who) who.state(d);
    if (state && asked.calls === false) d.needs = [];
    // A question closed by the manager while the owner writes an answer (the needs-use screen), read at each answer.
    const closing = JSON.parse(localStorage.getItem('phone-check') ?? '{}').closeQuestion;
    if (state && closing) {
      d.decisions = d.decisions.filter(c => c.id !== closing);
      d.decisionLog = [{ at, kind: 'question', ref: closing, title: 'Pergunta', from: 'pending', to: 'closed', answer: 'O PR foi fechado: a pergunta perdeu o sentido.', by: 'manager' }, ...(d.decisionLog ?? [])];
    }
    if (asked.project) for (const x of [...(d.sessions?.open ?? []), d.session]) if (x) x.project = asked.project;
    if (asked.work) {
      const turn = { since: at, last: { text: 'Comparando os fretes' } };
      if (state) {
        Object.assign(d.manager, { responding: true, since: at, midAnswer: true, pending: queue, lastAction: { at, text: 'Lendo a fila da equipe' } });
        for (const x of d.sessions?.open ?? []) Object.assign(x, { phase: 'working', turn });
      } else {
        d.queue = queue;
        if (d.session) Object.assign(d.session, { phase: 'working', turn });
      }
    }
    return new Response(JSON.stringify(d), { status: r.status, headers: { 'content-type': 'application/json' } });
  };
})()`;
/** Opens a screen with a made-up state and this phone's own choices (folds, focus), as if chosen before. */
async function openAs({ page, open }, hash, { folds = {}, focus = false, ...madeUp } = {}) {
  if (!page.madeUp) {
    page.madeUp = true;
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (location.protocol.startsWith('http')) ${MADE_UP}` });
    await open('#manager'); // a first load, to have the phone's own storage
  }
  await page.eval(`localStorage.setItem('phone-check', ${JSON.stringify(JSON.stringify(madeUp))}); localStorage.setItem('chiefmate.folds', ${JSON.stringify(JSON.stringify(folds))}); ${focus} ? localStorage.setItem('chiefmate.focus', '1') : localStorage.removeItem('chiefmate.focus')`);
  await open(hash, { unseen: madeUp.unseen });
}

// The field and Send as the owner sees them: each one's height whole in the visible area, most of its width, and nothing
// over it at five points of what shows. list: a list opened over the field too (the "@" list of a live session).
const inSight = (page, { field, send, list = null, quote = null }) => page.eval(`(() => {
  const vv = visualViewport;
  const box = { top: vv.offsetTop, bottom: vv.offsetTop + vv.height, left: vv.offsetLeft, right: vv.offsetLeft + vv.width };
  const name = x => (x ? x.id || String(x.className).trim().split(/\\s+/)[0] || x.tagName : 'nothing');
  const look = selector => {
    const x = document.querySelector(selector);
    const r = x.getBoundingClientRect();
    const left = Math.max(r.left, box.left), right = Math.min(r.right, box.right);
    const whole = r.height > 30 && r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && right - left >= r.width * 0.6;
    const over = new Set();
    for (const [fx, fy] of [[0.5, 0.5], [0.1, 0.15], [0.9, 0.15], [0.1, 0.85], [0.9, 0.85]]) {
      const hit = document.elementFromPoint(left + (right - left) * fx, r.top + r.height * fy);
      if (hit !== x && !x.contains(hit)) over.add(name(hit));
    }
    return { whole, over: [...over], top: Math.round(r.top - box.top), bottom: Math.round(r.bottom - box.top) };
  };
  return { keyboard: !!window.__keyboard?.().open, visible: Math.round(vv.height), zoom: Math.round(vv.scale * 100) / 100, field: look(${JSON.stringify(field)}), send: look(${JSON.stringify(send)}), ...(${JSON.stringify(list)} ? { list: look(${JSON.stringify(list)}) } : {}), ...(${JSON.stringify(quote)} ? { quote: look(${JSON.stringify(quote)}) } : {}) };
})()`);
// What a pinch with no keyboard must leave as it was.
const layoutOf = page => page.eval(`JSON.stringify(['.app', '.titlebar', '.view.active', '#message', '#send', '.nav'].map(s => { const r = document.querySelector(s).getBoundingClientRect(); return [s, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }).concat([[document.documentElement.className]]))`);
const OPEN = { top: false, queue: false, calls: false };
const TALKING = { run: '2026-11-29-0905-designer', state: 'waiting' }; // the shop's run (seed.mjs), its agent waiting for the owner
/** Where the keyboard is measured: a field and its Send, where they are and what is tapped first to have them. */
// feed and quote: its messages, and the band above the field with the one being answered (ui/reply.js)
const PLACES = {
  manager: { field: '#message', send: '#send', hash: '#manager', feed: '#chat', quote: '#manager-quote' },
  live: { field: '#live-text', send: '#live-send', hash: '#session/pesquisa-embalagens', feed: '#live-feed', quote: '#live-quote' },
  'project live': { field: '#live-text', send: '#live-send', hash: '#project/loja/live/pesquisa-embalagens', feed: '#live-feed', quote: '#live-quote' },
  // a live session of the shop where the crew was consulted (seed.mjs), "@" typed: the crew's list over the field
  consult: { field: '#live-text', send: '#live-send', list: '#mention-list', hash: '#project/loja/live/loja-consultas', text: '@' },
  'needs call': { field: '.decision[data-kind="call"] textarea', send: '.decision[data-kind="call"] [data-reply-send]', hash: '#decisions', inList: true },
  'needs to do': { field: '.decision[data-kind="action"] textarea', send: '.decision[data-kind="action"] [data-reply-send]', hash: '#decisions', inList: true },
  'needs question': { field: '.decision[data-kind="question"] textarea', send: '.decision[data-kind="question"] [data-reply-send]', hash: '#decisions', inList: true },
  panel: { field: '#agent-form textarea', send: '#agent-form button[type=submit]', hash: '#operations', bar: true, tap: '.call-bar [data-call-open]', feed: '#agent-talk', quote: '#agent-quote' },
  // Work now on the shop with its task going on: the live conversation with the task's agent, waiting for the owner (taskTalk)
  'task talk': { field: '#agent-form textarea', send: '#agent-form button[type=submit]', hash: '#project/loja', tap: '[data-task-talk]', feed: '#agent-talk', quote: '#agent-quote' },
  // A change to the instructions with no reason (seed-instructions.mjs, the writer's), "Say why" tapped: its reason
  'instruction reason': { field: '#instructions-view [data-instr-reason]', send: '#instructions-view [data-instr-note] button[type=submit]', hash: '#instructions/2c3d4e5f', tap: '#instructions-view [data-instr-note-open]' },
};
/** The states of scripts/phone-keyboard.test.mjs: the manager's conversation with each block open and folded, then a live
    session and an agent's panel ("at"). */
const KEYBOARD_STATES = {
  plain: { calls: false },
  'manager answering': { calls: false, work: true },
  'queue open': { calls: false, work: true, folds: { queue: false } },
  'call bar open': { folds: { calls: false } },
  'everything open, the manager answering': { work: true, folds: OPEN },
  'header folded': { calls: false, folds: { top: true } },
  'focus mode': { calls: false, focus: true },
  // a project's old Manager tab: the Conversation with its tag "About: <project>" above the field
  'the Conversation about a project': { calls: false, hash: '#project/loja/manager' },
  'the Conversation about a project, the call bar open': { folds: { calls: false }, hash: '#project/loja/manager' },
  "the manager's page": { calls: false, hash: '#manager-page' },
  "the manager's page, the call bar open": { folds: { calls: false }, hash: '#manager-page' },
  'zoom 1.02': { calls: false, zoom: 1.02 },
  'zoom 1.1': { calls: false, zoom: 1.1 },
  'zoom 1.1, the call bar open': { folds: { calls: false }, zoom: 1.1 },
  'zoomed while typing': { calls: false, zoomTyping: 1.1 },
  'keyboard not recognized, the call bar folded': { coarse: false },
  'keyboard not recognized, the call bar open': { coarse: false, folds: { calls: false } },
  'keyboard not recognized, everything open': { coarse: false, work: true, folds: OPEN },
  'keyboard already there, the call bar folded': { coarse: false, unseen: true },
  'keyboard already there, the call bar open': { coarse: false, unseen: true, folds: { calls: false } },
  'keyboard already there, everything open': { coarse: false, unseen: true, work: true, folds: OPEN },
  'a live session': { at: 'live', calls: false },
  'a live session, keyboard not recognized': { at: 'live', coarse: false },
  'a live session, keyboard already there': { at: 'live', coarse: false, unseen: true },
  'a live session at work, its queue and the call bar open, keyboard already there': { at: 'live', coarse: false, unseen: true, work: true, folds: OPEN },
  "a project's live session, keyboard already there": { at: 'project live', project: 'loja', coarse: false, unseen: true },
  'a live session, the @ list open': { at: 'consult', calls: false },
  'a live session, the @ list open, keyboard not recognized': { at: 'consult', coarse: false },
  'a live session, the @ list open, zoom 1.1': { at: 'consult', calls: false, zoom: 1.1 },
  "an agent's panel": { at: 'panel' },
  "an agent's panel, keyboard not recognized": { at: 'panel', coarse: false },
  "an agent's panel, keyboard already there": { at: 'panel', coarse: false, unseen: true },
  "a task's live conversation": { at: 'task talk', calls: false, talk: TALKING },
  "a task's live conversation, keyboard not recognized": { at: 'task talk', coarse: false, talk: TALKING },
  "a task's live conversation, zoom 1.1": { at: 'task talk', calls: false, zoom: 1.1, talk: TALKING },
  // A reply open (quote: the band above the field, with the last message of the conversation): the band seen too
  'a reply open': { calls: false, quote: true },
  'a reply open, zoom 1.1': { calls: false, zoom: 1.1, quote: true },
  'a reply open, keyboard not recognized, everything open': { coarse: false, work: true, folds: OPEN, quote: true },
  'a reply open, keyboard already there, everything open': { coarse: false, unseen: true, work: true, folds: OPEN, quote: true },
  'a live session, a reply open, keyboard not recognized': { at: 'live', coarse: false, quote: true },
  'a live session at work, a reply open, its queue and the call bar open, keyboard not recognized': { at: 'live', coarse: false, work: true, folds: OPEN, quote: true },
  "an agent's panel, a reply open": { at: 'panel', quote: true },
  "an agent's panel, a reply open, keyboard not recognized": { at: 'panel', coarse: false, quote: true },
  "a task's live conversation, a reply open, zoom 1.1": { at: 'task talk', calls: false, zoom: 1.1, talk: TALKING, quote: true },
};

/** The same over Needs you's answer fields: a call's, a thing to do's and a question's, near the end of the list. */
const NEEDS_STATES = Object.fromEntries(['needs call', 'needs to do', 'needs question'].flatMap(at => [
  [at, { at, shot: `keyboard-${at.replace(/ /g, '-')}` }], [`${at}, keyboard not recognized`, { at, coarse: false }], [`${at}, keyboard already there`, { at, coarse: false, unseen: true }], [`${at}, zoom 1.1`, { at, zoom: 1.1 }],
]));

/** The same over the reason of a change to the instructions. */
const INSTRUCTION_STATES = {
  'the reason of a change to the instructions': { at: 'instruction reason', shot: 'keyboard-instruction-reason' },
  'the reason of a change to the instructions, keyboard not recognized': { at: 'instruction reason', coarse: false },
  'the reason of a change to the instructions, keyboard already there': { at: 'instruction reason', coarse: false, unseen: true },
  'the reason of a change to the instructions, zoom 1.1': { at: 'instruction reason', zoom: 1.1 },
};

// The keyboard opened, closed and opened again over a field in each state of a list.
async function keyboardStates(ctx, list) {
  const { tap, type, sleep, page, zoom } = ctx;
  const states = {};
  const only = new RegExp(process.env.PHONE_STATES ?? '.'); // some of the states alone, while working on one
  for (const [name, { at = 'manager', hash = PLACES[at].hash, zoom: before, zoomTyping, shot, quote, ...as }] of Object.entries(list)) {
    if (!only.test(name)) continue;
    const out = (states[name] = {});
    const place = quote ? PLACES[at] : { ...PLACES[at], quote: null };
    const { field } = place;
    try {
      await openAs(ctx, hash, as);
      await page.eval('document.activeElement?.blur()'); // the field focused at the opening, as on a computer
      await sleep(500);
      if (before) await zoom(before);
      if (place.bar) await openBar(page);
      if (place.tap) await tap(place.tap);
      if (place.tap) {
        await sleep(800);
        if (!as.unseen) await page.eval('document.activeElement?.blur()'); // the panel's field focused as it opens
        await sleep(500);
      }
      if (quote) { // Reply on the conversation's last message: its band above the field
        out.quoted = await page.eval(`(() => {
          const b = [...document.querySelectorAll(${JSON.stringify(`${place.feed} [data-msg-reply]`)})].at(-1);
          if (!b) return null;
          b.click();
          document.activeElement?.blur();
          const q = document.querySelector(${JSON.stringify(place.quote)});
          return q && !q.hidden ? q.innerText.replace(/\\s+/g, ' ').trim() : null;
        })()`);
        if (!out.quoted) throw new Error('No reply opened');
        await sleep(400);
      }
      const el = `document.querySelector(${JSON.stringify(field)})`;
      if (hash !== '#manager') await page.eval(`${el}.scrollIntoView({ block: ${at === 'manager' ? "'center'" : "'nearest'"} })`); // the owner scrolls to it
      const were = await placeOf(page, field);
      await tap(field);
      out.expected = place.text ?? 'Pode adiantar a revisão?';
      await type([out.expected], { fast: true });
      if (zoomTyping) await zoom(zoomTyping);
      await sleep(500);
      out.typing = await inSight(page, place);
      if (shot) await ctx.capture(shot); // as the owner sees it, typing
      out.value = await page.eval(`${el}.value`);
      if (zoomTyping) await zoom(1);
      await page.eval(`${el}.value = ''; ${el}.dispatchEvent(new Event('input', { bubbles: true }))`);
      const closed = await closeKeyboard(ctx, { field, before: were });
      // opened shorter, its place before says nothing; a field in a list stays where the list was scrolled to show it
      out.moved = as.unseen ? [] : closed.moved.filter(x => !(place.inList && ['viewScroll', 'fieldTop'].includes(x)));
      await tap(field);
      await sleep(300);
      out.again = await inSight(page, { ...place, list: null }); // the field empty again: no list
      await page.eval('document.activeElement.blur()');
      await sleep(300);
      await zoom(1);
    } catch (error) {
      out.error = error.message;
    }
  }
  return states;
}

// What the owner would stumble on in a screen: scrolling sideways (width.mjs), text cut without saying so, taps under 44 px.
const faults = async ({ page, measure }) => page.eval(`(() => {
  const name = x => (x.id ? '#' + x.id : x.tagName.toLowerCase() + (typeof x.className === 'string' && x.className.trim() ? '.' + x.className.trim().split(/\\s+/).join('.') : ''));
  const cut = [];
  for (const x of document.querySelectorAll('.app *, dialog[open] *, .agent-panel:not([hidden]) *')) {
    const r = x.getBoundingClientRect();
    if (!r.width || !r.height || x.closest('svg')) continue;
    const s = getComputedStyle(x);
    if (['hidden', 'clip'].includes(s.overflowX) && x.scrollWidth > x.clientWidth + 1 && x.textContent.trim() && s.clipPath === 'none') cut.push(name(x) + ' "' + x.textContent.trim().replace(/\\s+/g, ' ').slice(0, 60) + '"' + (s.textOverflow === 'ellipsis' ? ' …' : ''));
  }
  return { cut: [...new Set(cut)].slice(0, 12) };
})()`).then(async x => ({ sideways: (await sideways(page)).map(f => `${f.block}: ${f.what}${f.by ? ` (${f.by})` : ''}`), ...x, small: (await measure({})).small }));

// The Needs you section in a scene of seed-needs.mjs: as it opens, then whole (the screen made as tall as it needs), with
// what the owner would stumble on.
const needsFlow = name => ({
  scene: `needs-${name}`,
  desktop: true,
  async run(ctx) {
    const { page, sleep, capture, afterReading } = ctx;
    const { width, height } = page.phone;
    await openAs(ctx, '#decisions');
    await page.eval("fetch('/api/attention/seen', { method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1' }, body: JSON.stringify({ ids: ['question:44'] }) }).then(r => r.status)"); // left for later
    await afterReading();
    await afterReading();
    // Work someone else reviews: its state read from the made-up GitHub (in the background), the merged and closed gone.
    const third = '[data-detail="third"] .decision';
    for (let i = 0; i < 30 && (await page.eval(`!!document.querySelector('[data-detail="third"]') && document.querySelectorAll('${third}').length !== 4 || !!document.querySelector('${third} [data-state="unknown"]')`)); i++) await afterReading();
    await capture(`needs-${name}`);
    // its fold opened, as the owner would to follow it
    if (await page.eval(`(() => { const d = document.querySelector('[data-detail="third"]'); if (!d) return false; d.open = true; d.scrollIntoView({ block: 'start' }); return true; })()`)) {
      await sleep(300);
      await capture(`needs-${name}-third`);
      // the first one's opinion for its reviewer, unfolded
      await page.eval(`(() => { const d = document.querySelector('[data-detail="third"] .follow-opinion'); d.open = true; d.closest('.decision').scrollIntoView({ block: 'start' }); })()`);
      await sleep(300);
      await capture(`needs-${name}-opinion`);
    }
    const seen = await faults(ctx);
    const more = await page.eval("(() => { const v = document.querySelector('.view.active'); return v.scrollHeight - v.clientHeight; })()");
    if (more > 4) {
      page.phone = { ...page.phone, height: Math.min(height + more, 7000) };
      await page.send('Emulation.setDeviceMetricsOverride', { width, height: page.phone.height, deviceScaleFactor: 1, mobile: !page.phone.desktop, screenWidth: width, screenHeight: page.phone.height });
      await sleep(500);
      await capture(`needs-${name}-whole`);
    }
    return { ...seen, ...(await faults(ctx)), screens: Math.round((10 * (height + more)) / height) / 10 };
  },
});

export const FLOWS = {
  ...Object.fromEntries(['few', 'each', 'states', 'many', 'long', 'third', 'empty'].map(name => [`needs-${name}`, needsFlow(name)])),
  // Every screen with long paths, links, words, tables and code: what scrolls sideways (width.mjs, scripts/phone-width.test.mjs).
  width: { ...width, run: ctx => width.run(ctx, { openAs }) },
  // Every screen of the width check, captured whole: to look at them one by one.
  look: { ...lookAll, run: ctx => lookAll.run(ctx, { openAs, faults }) },
  // Every section of the app from the top, whole (the screen made as tall as it needs): what an audit of the phone looks at.
  audit: {
    scene: 'projects',
    async run(ctx) {
      const { open, tap, capture, sleep, page, afterReading, visible } = ctx;
      const found = {};
      const { width, height } = page.phone;
      const tall = h => page.send('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 1, mobile: true, screenWidth: width, screenHeight: h });
      const shot = async (name, { whole = true } = {}) => {
        await sleep(500);
        found[name] = await faults(ctx);
        const more = whole ? await page.eval("(() => { const v = document.querySelector('.view.active'); return v ? v.scrollHeight - v.clientHeight : 0; })()") : 0;
        if (more > 0) {
          page.phone = { ...page.phone, height: Math.min(height + more, 3600) };
          await tall(page.phone.height);
          await sleep(500);
          const below = await faults(ctx);
          for (const k of Object.keys(below)) found[name][k] = [...new Set([...found[name][k], ...below[k]])];
        }
        await capture(`audit-${name}`);
        if (more > 0) {
          page.phone = { ...page.phone, height };
          await tall(height);
        }
      };
      for (const hash of ['manager', 'decisions', 'operations', 'projects', 'deliveries', 'planning', 'radar', 'missions', 'crew', 'usage', 'log', 'builder']) {
        await open(`#${hash}`);
        await afterReading();
        await shot(hash);
      }
      for (const tab of await page.eval("(location.hash = '#project/site', new Promise(ok => setTimeout(() => ok([...document.querySelectorAll('#view-project .tabs a, #view-project .tabs [data-tab]')].map(x => x.getAttribute('href')?.split('/')[2] ?? x.dataset.tab ?? '')), 1500)))")) {
        await open(`#project/site${tab ? '/' + tab : ''}`);
        await afterReading();
        await shot(`project-${tab || 'overview'}`);
      }
      const session = await page.eval("document.querySelector('a[href*=\"/live/\"]')?.getAttribute('href') ?? null");
      if (session) {
        await open(session);
        await afterReading();
        await shot('session', { whole: false });
      }
      await open('#manager');
      await tap('#nav-more');
      await shot('more', { whole: false });
      for (const [name, selector] of [['power', '#power button'], ['energy', '#energy'], ['away', '#away']]) {
        await open('#operations');
        await afterReading();
        if (!(await visible(selector))) continue;
        await tap(selector);
        await shot(name, { whole: false });
      }
      await open('#operations');
      await afterReading();
      if (await visible('#operations [data-agent-run]')) {
        await tap('#operations [data-agent-run]');
        await shot('agent-panel', { whole: false });
      }
      for (const [name, selector] of [['new-conversation', '#new-conversation']]) {
        await open('#manager');
        await tap(selector);
        await shot(name, { whole: false });
      }
      // The Undo band, after a proposal put off; then the message it leaves once undone.
      await open('#decisions');
      const later = "document.querySelector('#view-decisions :is([data-decide=later], [data-decide=postpone])')";
      if (await page.eval(`(() => { const b = ${later}; if (b) b.id = 'audit-later'; return Boolean(b); })()`)) {
        await tap('#audit-later');
        await sleep(600);
        await shot('undo', { whole: false });
        if (await visible('#undo-bar [data-undo]')) {
          await tap('#undo-bar [data-undo]');
          await sleep(600);
          await shot('toast', { whole: false });
        }
      }
      return found;
    },
  },
  // The keyboard over the manager's conversation in each state (KEYBOARD_STATES), closed and opened again in each, then
  // a pinch with no keyboard.
  'keyboard-states': {
    scene: 'action',
    async run(ctx) {
      const { sleep, page, zoom } = ctx;
      const states = await keyboardStates(ctx, KEYBOARD_STATES);
      const pinch = {};
      for (const [name, as] of Object.entries({ folded: { work: true }, open: { work: true, folds: OPEN } })) {
        await openAs(ctx, '#manager', as);
        const before = await layoutOf(page);
        for (const scale of [1.02, 1.1, 1.6]) {
          await zoom(scale);
          pinch[`${name}, ${scale}`] = (await layoutOf(page)) === before;
          if (page.model === 'iphone') { // moved around while zoomed
            await page.eval('window.__panTo(9999)');
            await sleep(200);
            pinch[`${name}, ${scale}, panned`] = (await layoutOf(page)) === before;
          }
        }
        await zoom(1);
        pinch[`${name}, back`] = (await layoutOf(page)) === before;
      }
      return { states, pinch };
    },
  },
  // The keyboard over the answer fields of Needs you, one card of each kind in it.
  'keyboard-needs': { scene: 'needs-each', desktop: false, run: async ctx => ({ states: await keyboardStates(ctx, NEEDS_STATES) }) },
  // Click safety (docs/design-review/2026-12-04-click-safety): a proposal's Later and its Undo band, a delivery's Discard
  // asking first, Away mode on with its Undo band, and Spend all asking first. On an older app, what it showed instead.
  'click-safety': {
    scene: 'needs-each',
    desktop: true,
    async run(ctx) {
      const { page, sleep, capture, tap, visible, open, afterReading } = ctx;
      const out = {};
      const mark = (selector, id) => page.eval(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); if (!b) return false; b.id = ${JSON.stringify(id)}; b.scrollIntoView({ block: 'center' }); return true; })()`);
      const seen = () => page.eval(`(() => { const b = document.querySelector('#undo-bar'), t = document.querySelector('#toast'), d = document.querySelector('dialog[open]'); return { undo: b && !b.hidden ? b.textContent.trim() : '', toast: t.classList.contains('visible') ? t.textContent : '', dialog: d ? d.textContent.replace(/\\s+/g, ' ').trim().slice(0, 200) : '' }; })()`);
      const clear = async () => {
        await page.eval(`(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); document.querySelector('#undo-bar').hidden = true; document.querySelector('#toast').classList.remove('visible'); })()`);
        await sleep(300);
      };
      const undo = async () => {
        if (!(await visible('#undo-bar [data-undo]'))) return null;
        await tap('#undo-bar [data-undo]');
        await sleep(900);
        return seen();
      };
      await openAs(ctx, '#decisions');
      await sleep(800);
      if (await mark('.decision[data-kind="proposal"] [data-decide="postpone"]', 'cs-later')) {
        await sleep(300);
        await tap('#cs-later');
        await sleep(900);
        out.later = await seen();
        await capture('safety-later');
        out.laterUndone = await undo();
      }
      await clear();
      if (await mark('.decision[data-kind="delivery"] [data-decide="discard"]', 'cs-discard')) {
        await sleep(300);
        await tap('#cs-discard');
        await sleep(700);
        out.discard = await seen();
        await capture('safety-discard');
      }
      await clear();
      await open('#operations');
      await afterReading();
      if (await visible('#away')) {
        await tap('#away');
        await sleep(1200);
        out.away = await seen();
        await capture('safety-away');
        out.awayUndone = await undo();
      }
      await clear();
      await open('#usage');
      await afterReading();
      if (await mark('[data-session-mode="all"], [data-autopilot-mode="all"]', 'cs-spend')) {
        await sleep(300);
        await tap('#cs-spend');
        await sleep(900);
        out.spend = await seen();
        await capture('safety-spend');
      }
      await clear();
      return out;
    },
  },
  // Needs you in use: Later pressed with the keyboard (the focus goes to the next card), a question closed by the manager
  // while its answer is half written (said in a toast), and a call's notification tapped there (its card shown).
  'needs-use': {
    scene: 'needs-each',
    desktop: true,
    async run(ctx) {
      const { page, sleep, capture } = ctx;
      const key = code => ['keyDown', 'keyUp'].map(type => page.send('Input.dispatchKeyEvent', { type, key: code, code, windowsVirtualKeyCode: { Enter: 13, Tab: 9 }[code], ...(type === 'keyDown' && code === 'Enter' ? { text: '\r' } : {}) }));
      const focused = () => page.eval(`(() => { const x = document.activeElement, c = x?.closest('.decision'); return { card: c?.dataset.card ?? null, kind: c?.dataset.kind ?? null, tag: x?.tagName, text: x?.textContent.trim().slice(0, 40) }; })()`);
      await openAs(ctx, '#decisions');
      await sleep(800);
      const out = {};
      out.left = await page.eval(`(() => { const c = document.querySelector('.decision[data-kind="delivery"]'); c.querySelector('[data-decide="later"]').focus(); return c.dataset.card; })()`);
      for (const step of key('Enter')) await step;
      await sleep(300);
      await sleep(2500);
      out.after = await focused();
      out.leftShown = await page.eval(`!![...document.querySelectorAll('.decision')].find(x => x.dataset.card === ${JSON.stringify(out.left)} && !x.closest('details:not([open])'))`);
      for (const step of key('Tab')) await step;
      out.tabbed = await focused();
      await capture('needs-use-focus');
      const question = await page.eval(`(() => { const c = document.querySelector('.decision[data-kind="question"]'), f = c.querySelector('textarea'); f.value = 'Prefiro esperar o fim do mês'; f.dispatchEvent(new Event('input', { bubbles: true })); f.blur(); return c.dataset.card; })()`);
      await page.eval(`localStorage.setItem('phone-check', JSON.stringify({ ...JSON.parse(localStorage.getItem('phone-check') ?? '{}'), closeQuestion: ${JSON.stringify(question)} }))`);
      for (let i = 0; i < 20 && !out.toast; i++) {
        await sleep(500);
        out.toast = await page.eval(`(() => { const x = document.querySelector('#toast'); return x.classList.contains('visible') ? x.textContent : ''; })()`);
      }
      await capture('needs-use-closed');
      await page.eval(`localStorage.setItem('phone-check', '{}')`);
      // A call's notification tapped (the app opened by its address, as ui/sw.js does): its card in view, focused.
      const call = await page.eval(`[...document.querySelectorAll('.decision[data-kind="call"]')].at(-1).dataset.card`);
      await page.eval(`location.href = '/?call=' + encodeURIComponent(${JSON.stringify(call.replace(/^call:/, ''))}) + '#decisions'`);
      await sleep(3000);
      out.call = call;
      out.opened = await focused();
      out.inView = await page.eval(`(() => { const r = document.activeElement.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight; })()`);
      out.bar = await page.eval(`!!document.querySelector('.call-bar .call')`);
      return out;
    },
  },
  // The call bar: "Answer here" on a request to act, three lines typed, then a reading of Chiefmate.
  'call-answer': {
    scene: 'action',
    async run(ctx) {
      const { open, tap, type, measure, capture, sleep, page, model, afterReading } = ctx;
      await open('#operations');
      await openBar(page);
      const before = await placeOf(page);
      await tap('.call-bar [data-call-answer]');
      const opened = await measure({ field: replyField, send: replySend });
      await afterReading(); // typed between two readings, to see it before the next one
      await type(['Conferi o painel da transportadora.', 'Frete grátis só para Sul e Sudeste.', 'Nas outras regiões, R$ 19,90 fixo.'], { fast: true });
      const typed = await measure({ field: replyField, send: replySend });
      await capture('call-answer');
      await sleep(REFRESH);
      const after = await measure({ field: replyField, send: replySend });
      await capture('call-answer-reading');
      // A word being composed (Android keyboards compose each word before committing it) across a reading.
      let composing = null;
      if (model === 'android' && after.field?.focused) {
        await page.send('Input.imeSetComposition', { text: ' pala', selectionStart: 5, selectionEnd: 5 });
        await sleep(REFRESH);
        await page.send('Input.imeSetComposition', { text: ' palavra', selectionStart: 8, selectionEnd: 8 });
        await page.send('Input.insertText', { text: ' palavra' });
        await sleep(200);
        composing = await page.eval(`document.querySelector(${JSON.stringify(replyField)})?.value.split('\\n').pop() ?? null`);
      }
      return { opened, typed, afterReading: after, lastLineAfterComposing: composing, closed: await closeKeyboard(ctx, { before, shot: 'call-answer-closed' }) };
    },
  },
  // The call bar: "Answer here" on a question (its options), a tap on the field, one line typed, a reading.
  'call-question': {
    scene: 'question',
    async run(ctx) {
      const { open, tap, type, measure, capture, sleep, afterReading, page } = ctx;
      await open('#operations');
      await openBar(page);
      const before = await placeOf(page);
      await tap('.call-bar [data-call-answer]');
      const opened = await measure({ field: replyField, send: replySend });
      await tap(replyField);
      await afterReading();
      await type(['Prefiro SES: a loja já usa a AWS.'], { fast: true });
      const typed = await measure({ field: replyField, send: replySend });
      await capture('call-question');
      await sleep(REFRESH);
      const after = await measure({ field: replyField, send: replySend });
      await capture('call-question-reading');
      return { opened, typed, afterReading: after, closed: await closeKeyboard(ctx, { before, shot: 'call-question-closed' }) };
    },
  },
  // "Work now" on the shop with its task going on (seed.mjs, the shop's run; the conversation made up in the page,
  // taskTalk): the project page, then the conversation with the task's agent in each state, the reply typed while it
  // waits, the choice among two tasks and the lines when there is no one to talk with. On an older app (--app-from),
  // "Work now" as it was: the separate session, and the agent's panel.
  'task-talk': {
    scene: 'task-talk',
    desktop: true,
    async run(ctx) {
      const { tap, type, capture, sleep, page, afterReading, visible } = ctx;
      const run = '2026-11-29-0905-designer';
      // this computer's folders out of the captures: the shop's made-up clone shows as D:/loja; anything else of this
      // computer still in sight is noted (leaks), so the captures can go in the repository
      const leaks = new Set();
      const shoot = async name => {
        if (await page.eval(TIDY)) leaks.add(name);
        await capture(name);
      };
      const field = '#agent-form textarea';
      const send = '#agent-form button[type=submit]';
      const found = {};
      const actionsInSight = () => page.eval("document.querySelector('#project-actions')?.scrollIntoView({ block: 'center' })");
      const at = async (state, extra = {}) => {
        await openAs(ctx, '#project/loja', { calls: false, talk: { run, state, ...extra } });
        await afterReading();
        await actionsInSight();
        await sleep(300);
      };
      const panel = async (state, shot) => {
        await at(state);
        if (!(await visible('[data-task-talk]'))) return (found[state] = 'no talk button');
        await tap('[data-task-talk]');
        await sleep(600);
        const toast = await overPanel(page, '#toast'); // "Live conversation with …": off the panel's field, Send and Close
        await afterReading();
        await page.eval("document.querySelector('#toast')?.classList.remove('visible'); document.activeElement?.blur()");
        await sleep(300);
        found[state] = { toast, ...(await faults(ctx)), strip: await page.eval("document.querySelector('#agent-convo')?.hidden === false ? document.querySelector('#agent-convo').innerText.replace(/\\s+/g, ' ') : null") };
        await shoot(shot);
      };
      await at('offer');
      found.project = await faults(ctx);
      await shoot('task-talk-project');
      const old = !(await visible('[data-task-talk]'));
      if (old) {
        // the app before this change: Work now opens the separate session; the agent's panel answers once and goes on
        await openAs(ctx, '#project/loja', { calls: false, talk: { run, state: 'offer', before: true } });
        await afterReading();
        await actionsInSight();
        await tap('.action-big[data-work-now]');
        await sleep(1500);
        found.said = await page.eval("document.querySelector('#toast')?.textContent ?? null");
        found.at = await page.eval('location.hash');
        await afterReading();
        await shoot('task-talk-separate');
        await ctx.open('#operations');
        await afterReading();
        await page.eval("document.querySelector('#view-operations [data-agent-run]')?.click()");
        await sleep(800);
        await afterReading();
        await shoot('task-talk-panel');
        return { ...found, leaks: [...leaks] };
      }
      await panel('offer', 'task-talk-offer');
      await panel('pending', 'task-talk-pending');
      await panel('answering', 'task-talk-answering');
      await panel('waiting', 'task-talk-waiting');
      // the owner's next message, typed while the agent waits: the field and Send above the keyboard
      const before = await placeOf(page, field);
      await tap(field);
      await type(['Só isso. Pode voltar aos testes do frete.'], { fast: true });
      await sleep(500);
      found.typing = await inSight(page, { field, send });
      await shoot('task-talk-typing');
      await page.eval(`const f = document.querySelector('${field}'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true }))`);
      found.closed = await closeKeyboard(ctx, { field, before });
      // In progress, while the agent waits for the owner: its card says so
      await openAs(ctx, '#operations', { calls: false, talk: { run, state: 'waiting' } });
      await afterReading();
      await page.eval("document.querySelector('#view-operations .panel.live')?.scrollIntoView({ block: 'center' })");
      await sleep(300);
      found.operations = await page.eval("document.querySelector('#view-operations .live-label')?.innerText.replace(/\\s+/g, ' ') ?? null");
      await shoot('task-talk-operations');
      await panel('back', 'task-talk-back');
      await panel('ended', 'task-talk-ended');
      await panel('parked', 'task-talk-parked');
      await at('parked');
      await shoot('task-talk-project-parked');
      await panel('resuming', 'task-talk-resuming');
      await at('several');
      await tap('[data-task-talk]');
      await sleep(700);
      found.several = await faults(ctx);
      await shoot('task-talk-choose');
      await page.eval("document.querySelector('#task-dialog').close('')");
      for (const state of ['tool', 'queued']) {
        await at(state);
        found[state] = await page.eval("document.querySelector('#project-actions').innerText.replace(/\\s+/g, ' ').slice(0, 300)");
        await shoot(`task-talk-${state}`);
      }
      return { ...found, leaks: [...leaks] };
    },
  },
  // Work now's arrow (ui/workwith.js) on the shop's page, made up in the page (workWith): the page with its
  // arrow, the list (the default, one at work on a task, one with its session open), the question before ending
  // another agent's session and going back to it, the page and the Live tab saying whose the session is, then the Crew
  // view's agent card with its own button. Local folders shown as D:/loja; leaks lists any capture with a personal path.
  'work-with': {
    scene: 'task-talk',
    desktop: true,
    async run(ctx) {
      const { tap, capture, sleep, page, afterReading, visible } = ctx;
      const leaks = new Set();
      // each capture with where its marked parts are (fractions of the screen), for the before-and-after page
      const rects = {};
      const shoot = async (name, marks = []) => {
        if (await page.eval(TIDY)) leaks.add(name);
        rects[name] = await page.eval(`(${JSON.stringify(marks)}).map(s => {
          const x = [...document.querySelectorAll(s)].find(e => e.getClientRects().length && e.getBoundingClientRect().height > 0);
          if (!x) return null;
          const r = x.getBoundingClientRect();
          return { s, top: r.top / innerHeight, left: r.left / innerWidth, width: r.width / innerWidth, height: r.height / innerHeight };
        })`);
        await capture(name);
      };
      const names = { generalist: 'Rui (Desenvolvedor)', designer: 'Marina (Designer)', writer: 'Davi (Redator)', curator: 'Lia (Curadora)', promoter: 'Caio (Audiência)' };
      const found = {};
      const at = async (hash, who) => {
        await openAs(ctx, hash, { calls: false, who: { names, ...who } });
        await afterReading();
        await page.eval("document.querySelector('#project-actions')?.scrollIntoView({ block: 'center' })");
        await sleep(300);
      };
      // the page as it opens: Work now with the agent in charge, and the choice beside it
      await at('#project/loja', {});
      found.button = await page.eval("(() => { const b = document.querySelector('[data-work-pick]'); return b ? (b.getAttribute('aria-label') || b.innerText).replace(/\\s+/g, ' ') : null; })()");
      found.project = await faults(ctx);
      await shoot('work-with-project', ['#project-actions .action-big[data-work-now], #project-actions .action-big[data-work-open]', '[data-work-pick]']);
      // an older app (--app-from) has no choice: its page with a session open, its Live tab and Crew, for the captures before
      const old = !(await visible('[data-work-pick]'));
      if (old) {
        await at('#project/loja', { task: 'designer', open: 'writer' });
        found.page = await page.eval("document.querySelector('#project-actions').innerText.replace(/\\s+/g, ' ').slice(0, 400)");
        await shoot('work-with-open', ['#project-actions [data-work-open]', '#project-actions [data-charge-open]', '#project-status .project-status-run']);
        await openAs(ctx, '#project/loja/live/loja-agora', { calls: false, who: { names, task: 'designer', open: 'writer' } });
        await afterReading();
        found.live = await page.eval("[...document.querySelectorAll('#project-live-list .live-card .primary')].map(x => x.innerText.replace(/\\s+/g, ' '))");
        await shoot('work-with-live', ['#project-live-list .live-card', '#live-head .live-title', '#live-feed .msg.manager .msg-head']);
      }
      if (!old) {
        await tap('[data-work-pick]');
        await sleep(500);
        found.list = await page.eval("[...document.querySelectorAll('#pick-dialog [data-pick-agent]')].map(b => b.innerText.replace(/\\s+/g, ' '))");
        found.pick = await faults(ctx);
        await shoot('work-with-pick', ['#pick-dialog .task-choices']);
        await page.eval("document.querySelector('#pick-dialog').close('')");
        // one at work on the shop's task, another's session open
        await at('#project/loja', { task: 'designer', open: 'writer' });
        found.page = await page.eval("document.querySelector('#project-actions').innerText.replace(/\\s+/g, ' ').slice(0, 400)");
        await shoot('work-with-open', ['#project-actions [data-work-open]', '#project-actions [data-charge-open]', '#project-status .project-status-run']);
        await tap('[data-work-pick]');
        await sleep(500);
        found.marks = await page.eval("[...document.querySelectorAll('#pick-dialog [data-pick-agent]')].map(b => (b.dataset.mark ?? '') + ': ' + b.innerText.replace(/\\s+/g, ' '))");
        found.pickMarks = await faults(ctx);
        await shoot('work-with-pick-marks', ['#pick-dialog [data-mark="open"]', '#pick-dialog [data-mark="task"]']);
        // another member while the writer's session is open: the question
        await tap('#pick-dialog [data-pick-agent="curator"]');
        await sleep(700);
        found.switch = await page.eval("document.querySelector('#switch-dialog[open]') ? document.querySelector('#switch-dialog').innerText.replace(/\\s+/g, ' ') : null");
        found.switchFaults = await faults(ctx);
        await shoot('work-with-switch', ['#switch-dialog']);
        // back to the writer: nothing ended, its session shown
        if (found.switch) await tap('#switch-back');
        await sleep(900);
        await afterReading();
        found.back = await page.eval('location.hash');
        found.live = await page.eval("[...document.querySelectorAll('#project-live-list .live-card .primary')].map(x => x.innerText.replace(/\\s+/g, ' '))");
        found.head = await page.eval("document.querySelector('#live-head .live-title')?.innerText.replace(/\\s+/g, ' ') ?? null");
        await page.eval("document.querySelector('#project-live-list')?.scrollIntoView({ block: 'start' })");
        await shoot('work-with-live', ['#project-live-list .live-card', '#live-head .live-title', '#live-feed .msg.manager .msg-head']);
      }
      // the Crew view: the shop's crew open, the designer's card (Talk with, at work) and the curator's (Work now with)
      await openAs(ctx, '#crew', { calls: false, folds: { 'crew:loja': false }, who: { names, task: 'designer', open: 'writer' } });
      await afterReading();
      await page.eval(`(() => {
        for (const key of ['designer', 'curator']) {
          const d = [...document.querySelectorAll('#teams details.agent-row')].find(x => x.dataset.keepOpen === 'agent:loja:' + key);
          if (d) d.open = true;
        }
        document.querySelector('#teams details.agent-row[open] .agent-card .actions')?.scrollIntoView({ block: 'center' });
      })()`);
      await sleep(500);
      found.cards = await page.eval("[...document.querySelectorAll('#teams [data-work-member]')].map(b => b.dataset.workProject + ' ' + b.dataset.workMember + ': ' + b.innerText.trim() + (b.disabled ? ' (off)' : ''))");
      found.crew = await faults(ctx);
      await shoot('work-with-card', ['#teams .agent-card [data-work-member]', '#teams details.agent-row[open] .agent-card .actions']);
      return { ...found, rects, leaks: [...leaks] };
    },
  },
  // "Open" in the call bar: the agent's panel; then a tap on its field and a line typed; Enter on a touch screen.
  'agent-panel': {
    scene: 'action',
    async run(ctx) {
      const { open, tap, type, measure, capture, sleep, page } = ctx;
      await open('#operations');
      await openBar(page);
      await tap('.call-bar [data-call-open]');
      await sleep(800);
      const before = await placeOf(page, '#agent-form textarea');
      const opened = await measure({ field: '#agent-form textarea', send: '#agent-form button[type=submit]' });
      await capture('agent-panel-opened');
      await tap('#agent-form textarea');
      await type(['Pode seguir com Sul e Sudeste;', 'o resto eu confirmo à tarde.']);
      await sleep(1500);
      const typed = await measure({ field: '#agent-form textarea', send: '#agent-form button[type=submit]' });
      await capture('agent-panel');
      const value = await page.eval("document.querySelector('#agent-form textarea').value");
      return { opened, typed, enterMadeNewLine: value.includes('\n'), closed: await closeKeyboard(ctx, { field: '#agent-form textarea', before, shot: 'agent-panel-closed' }) };
    },
  },
  // The agent's panel opened from the call bar on a long question with options (seed.mjs, long-question), its live feed
  // with a long command: the question whole in sight, not cut in a small box, and its link to the app's file relative to
  // the address the app was opened from (not this computer's 127.0.0.1).
  'agent-question': {
    scene: 'long-question',
    desktop: true,
    async run(ctx) {
      const { open, capture, sleep, page, afterReading } = ctx;
      await open('#operations');
      await openBar(page);
      await sleep(300);
      await page.eval("document.querySelector('.call-bar [data-call-open]')?.click()");
      await sleep(1200);
      await afterReading();
      await page.eval("document.activeElement?.blur()");
      await sleep(300);
      const out = await page.eval(`(() => {
        const q = [...document.querySelectorAll('#agent-talk .talk.request')].at(-1);
        if (!q) return { request: null };
        // the room it has: the talk's own box, or (the talk with no box of its own) between the head and the field
        const talk = document.querySelector('#agent-talk');
        const own = getComputedStyle(talk).overflowY !== 'visible';
        const box = talk.getBoundingClientRect();
        const top = Math.max(0, own ? box.top : document.querySelector('.agent-panel-head').getBoundingClientRect().bottom);
        const bottom = Math.min(innerHeight, own ? box.bottom : document.querySelector('#agent-form').getBoundingClientRect().top);
        const r = q.getBoundingClientRect();
        return {
          whole: r.top >= top - 1 && r.bottom <= bottom + 1,
          request: Math.round(r.height), room: Math.round(bottom - top),
          link: q.querySelector('.talk-text a')?.getAttribute('href') ?? null,
          feed: document.querySelector('#agent-feed')?.offsetHeight ?? 0,
          explained: !!document.querySelector('#agent-convo .agent-convo-text')?.offsetHeight,
        };
      })()`);
      await capture('agent-question');
      return out;
    },
  },
  // Replying to one message (ui/reply.js) in the three conversations: the Reply button on the computer, a finger held
  // still on the message on a phone; the band above the box (Esc takes it away on the computer), the reply sent with its
  // quote, the band gone, and a tap on the quote lighting the message it answers. Captures for the design review: the
  // message with its Reply (under the mouse on the computer), the press under way (a phone, the manager's), the band, the
  // reply sent and the message lit; the test app's missing Claude Code shows as "claude", and leaks lists any capture
  // still showing a path of this computer's users.
  reply: {
    scene: 'action',
    desktop: true,
    async run(ctx) {
      const { open, tap, type, capture, sleep, page, afterReading } = ctx;
      const desk = !!page.phone.desktop;
      const leaks = new Set();
      const shoot = async name => {
        if (await page.eval(HIDE_CLAUDE)) leaks.add(name);
        // the test app's failed turns (no Claude Code to start) and a notice over the box stay out of the captures
        await page.eval(`for (const m of document.querySelectorAll('#chat .msg, #live-feed > *, #agent-talk > *')) if (/ENOENT/.test(m.innerText)) m.hidden = true; document.querySelector('#toast')?.classList.remove('visible')`);
        await sleep(250); // the notice's fade
        await capture(name);
      };
      // The message as the owner comes to it: under the mouse on the computer (its Reply shows), in view on a phone.
      const before = async (selector, name) => {
        const at = await page.eval(`(() => {
          const m = document.querySelector(${JSON.stringify(selector)});
          if (!m) return null;
          m.scrollIntoView({ block: 'center' });
          const r = m.getBoundingClientRect();
          return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(r.height / 2, 30)) };
        })()`);
        if (!at) return;
        if (desk) await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: at.x, y: at.y });
        await sleep(300);
        await shoot(name);
      };
      const answer = async (selector, pressShot = null) => {
        if (desk) return tap(`${selector} [data-msg-reply]`);
        const at = await page.eval(`(() => {
          const m = document.querySelector(${JSON.stringify(selector)});
          const b = m?.querySelector('.msg-body, .talk-text, .msg-text') ?? m;
          if (!b) return null;
          b.scrollIntoView({ block: 'center' });
          const r = b.getBoundingClientRect();
          return { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + Math.min(r.height / 2, 12)) };
        })()`);
        if (!at) throw new Error(`Nothing to press: ${selector}`);
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
        if (pressShot) { // the wash filling the message, the finger still down
          await sleep(120); // with the capture's own wait, about 400 ms of the 500
          await shoot(pressShot);
          await sleep(150);
        } else await sleep(750);
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(500);
      };
      const bar = selector => page.eval(`(() => { const b = document.querySelector(${JSON.stringify(selector)}); return b && !b.hidden ? b.innerText.replace(/\\s+/g, ' ').trim() : null; })()`);
      // the quote on the last reply sent in a feed, marked to be tapped next
      const quoted = feed => page.eval(`(() => {
        document.querySelector('[data-probe]')?.removeAttribute('data-probe');
        const q = [...document.querySelectorAll(${JSON.stringify(`${feed} .msg-quote`)})].at(-1);
        if (!q) return null;
        q.setAttribute('data-probe', '');
        return q.innerText.replace(/\\s+/g, ' ').trim();
      })()`);
      // A tap on the quote, the keyboard still open from the reply typed: the message it answers, lit (its id).
      const jump = async () => {
        await tap('[data-probe]');
        await sleep(400);
        return page.eval("document.querySelector('.quote-target')?.dataset.msgId ?? null");
      };
      const out = {};
      try {
        await walk();
      } catch (error) {
        out.error = error.message; // what was measured before it stays
      }
      out.leaks = [...leaks];
      return out;

      async function walk() {
      // The manager's conversation: one of its older messages (kept before messages had ids: its time stands in).
      await open('#manager');
      await afterReading();
      // An app from before replies (--app-from): the same three conversations as they were, for a before and after
      if (!(await page.eval("!!document.querySelector('#chat [data-msg-reply]')"))) {
        out.before = true;
        await before('#chat .msg.manager', 'reply-manager-button');
        await open('#session/pesquisa-embalagens');
        await afterReading();
        await before('#live-feed .msg.manager', 'reply-live-button');
        await open('#operations');
        await openBar(page);
        await tap('.call-bar [data-call-open]');
        await sleep(1200);
        await before('#agent-talk .talk', 'reply-agent-button');
        return;
      }
      await before('#chat .msg.manager', 'reply-manager-button');
      await answer('#chat .msg.manager', 'reply-manager-press');
      out.manager = { bar: await bar('#manager-quote'), focus: await page.eval('document.activeElement?.id ?? null') };
      if (desk) {
        await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await sleep(300);
        out.manager.afterEsc = await bar('#manager-quote');
        await answer('#chat .msg.manager');
      }
      await shoot('reply-manager-bar');
      await type(['Pode, mas só depois das 14h.']);
      await tap('#send');
      await afterReading();
      Object.assign(out.manager, { sent: await quoted('#chat'), barAfter: await bar('#manager-quote') });
      await shoot('reply-manager-sent');
      out.manager.jumped = await jump();
      await shoot('reply-manager-jump');

      // A live session: the agent's first answer.
      await open('#session/pesquisa-embalagens');
      await afterReading();
      await before('#live-feed .msg.manager', 'reply-live-button');
      await answer('#live-feed .msg.manager');
      out.live = { bar: await bar('#live-quote') };
      await shoot('reply-live-bar');
      await type(['Sim, compare com frete para Curitiba.']);
      await tap('#live-send');
      await afterReading();
      await afterReading();
      Object.assign(out.live, { sent: await quoted('#live-feed'), barAfter: await bar('#live-quote') });
      await shoot('reply-live-sent');
      out.live.jumped = await jump();
      await shoot('reply-live-jump');

      // A step's direct talk, from the call bar: the agent's message (or, with none, the owner's own first one).
      await open('#operations');
      await openBar(page);
      await tap('.call-bar [data-call-open]');
      await sleep(1200);
      if (!(await page.eval("!!document.querySelector('#agent-talk [data-msg-id]')"))) {
        await tap('#agent-form textarea');
        await type(['Pode seguir com Sul e Sudeste.']);
        await tap('#agent-form button[type=submit]');
        await afterReading();
      }
      await before('#agent-talk [data-msg-id]', 'reply-agent-button');
      await answer('#agent-talk [data-msg-id]');
      out.agent = { bar: await bar('#agent-quote') };
      await shoot('reply-agent-bar');
      await type(['O Norte fica para amanhã.']);
      await tap('#agent-form button[type=submit]');
      await afterReading();
      Object.assign(out.agent, { sent: await quoted('#agent-talk'), barAfter: await bar('#agent-quote') });
      await shoot('reply-agent-sent');
      out.agent.jumped = await jump();
      await shoot('reply-agent-jump');
      }
    },
  },
  // The manager's conversation: a tap on the field and a line typed.
  manager: {
    scene: 'none',
    async run(ctx) {
      const { open, tap, type, measure, capture, sleep, page } = ctx;
      await open('#manager');
      await sleep(800);
      const before = await placeOf(page, '#message');
      await tap('#message');
      await type(['Pode adiantar a revisão do manual para agora?']);
      await sleep(1500);
      const typed = await measure({ field: '#message', send: '#send' });
      await capture('manager');
      return { typed, closed: await closeKeyboard(ctx, { field: '#message', before, shot: 'manager-closed' }) };
    },
  },
  // The room left for the conversation, the blocks open and folded, with the keyboard closed and open: two calls, the
  // manager idle ("room", what each block takes), then at work with three messages in its queue, and a live session.
  compact: {
    scene: 'action',
    async run(ctx) {
      const { tap, capture, sleep, page, visible } = ctx;
      const heights = () => page.eval(`Object.fromEntries([['strip', '#project-strip'], ['calls', '.call-bar'], ['header', '.view.active .view-header'], ['messages', '.view.active .chat'], ['queue', '.view.active .chat-queue'], ['box', '.view.active .compose']].map(([n, s]) => { const x = document.querySelector(s), r = x?.getBoundingClientRect(); const margin = n === 'header' && r ? parseFloat(getComputedStyle(x).marginBottom) : 0; return [n, Math.round((r?.height ?? 0) + margin)]; }).concat([['wide', document.documentElement.scrollWidth - innerWidth]]))`);
      const shown = {};
      const shot = async name => { await sleep(400); shown[name] = await heights(); await capture(`compact-${name}`); };
      const folded = { top: true, queue: true, calls: true };
      for (const [name, folds, work] of [['open', OPEN, false], ['folded', folded, false], ['open-work', OPEN, true], ['folded-work', { ...folded, top: false }, true]]) {
        await openAs(ctx, '#manager', { folds, work });
        await shot(name);
        await tap('#message');
        await shot(`${name}-keyboard`);
        await page.eval('document.activeElement.blur()');
        await sleep(600);
      }
      await openAs(ctx, '#manager', { folds: { calls: false } });
      if (await visible('.call-bar [data-call-answer]')) {
        await tap('.call-bar [data-call-answer]');
        await page.eval('document.activeElement?.blur()');
        await shot('call-answering');
        if (await visible('[data-calls-fold]')) {
          await tap('[data-calls-fold]');
          shown.foldedAgain = await page.eval("[!!document.querySelector('.call-line'), document.activeElement?.className]");
        }
      }
      for (const [name, folds] of [['session', {}], ['session-queue-open', { queue: false }]]) {
        await openAs(ctx, '#session/pesquisa-embalagens', { folds, work: true });
        await sleep(2600);
        await page.eval("document.querySelector('#live-form').scrollIntoView({ block: 'end' })");
        await shot(name);
      }
      return shown;
    },
  },
  // A live session in the app: a tap on its field and a line typed.
  'live-session': {
    scene: 'none',
    async run(ctx) {
      const { open, tap, type, measure, capture, sleep, page } = ctx;
      await open('#session/pesquisa-embalagens');
      await sleep(800);
      await page.eval("document.querySelector('#live-text').scrollIntoView({ block: 'end' })"); // the owner scrolls down to the conversation
      await sleep(300);
      const before = await placeOf(page, '#live-text');
      await tap('#live-text');
      await type(['Compare também com frete para Porto Alegre.']);
      await sleep(1500);
      const typed = await measure({ field: '#live-text', send: '#live-send' });
      await capture('live-session');
      return { typed, closed: await closeKeyboard(ctx, { field: '#live-text', before, shot: 'live-session-closed' }) };
    },
  },
  // The reader's place in the conversations (ui/follow.js): the manager's and a step's talk in the agent's panel. Each
  // grows long and is read at its end, then the owner scrolls up; messages arrive (and, in the manager's, the block below
  // the conversation grows, as when the queue or a second line of the field shows): the message read must stay where it
  // was on the screen, with "New messages" offered, which goes back to the end. Messages come through the API, as from elsewhere: a session's agent to the manager, the owner's to
  // the step (kept by the stand-in, proxy.mjs).
  follow: {
    scene: 'action',
    desktop: true,
    async run(ctx) {
      const { open, sleep, page, capture, server } = ctx;
      const post = (route, body) => page.eval(`fetch(${JSON.stringify(route)}, { method: 'POST', headers: { 'content-type': 'application/json', 'x-chiefmate': '1' }, body: ${JSON.stringify(JSON.stringify(body))} }).then(r => r.status)`);
      const toManager = async (from, n) => {
        for (let i = from; i < from + n; i++) await post('/api/manager', { message: `Mensagem ${i} da sessão: ${'conferi o frete, os testes e o texto do checkout. '.repeat(1 + (i % 3))}`, from: { session: 'pesquisa-embalagens' } });
      };
      const toStep = async (from, n) => {
        for (let i = from; i < from + n; i++) await post('/api/run/talk', { run: server.runs.loja, text: `Pergunta ${i}: ${'e o frete para o Norte? '.repeat(1 + (i % 4))}` });
      };
      // Where the reader is in a feed: how far from the end, the first message in view and how far below the top of
      // the view it starts (and where on the screen), the last one in view and how far above the bottom it ends, and the
      // button over the feed.
      const look = feed => page.eval(`(() => {
        const feed = document.querySelector(${JSON.stringify(feed)});
        let box = feed;
        if (getComputedStyle(feed).overflowY === 'visible') for (let e = feed.parentElement; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) { box = e; break; }
        const r = box.getBoundingClientRect();
        const items = [...feed.children].filter(x => x.getClientRects().length);
        const key = x => x.dataset.msgId ?? x.textContent.trim().slice(0, 24);
        const first = items.find(x => x.getBoundingClientRect().bottom > r.top + 1);
        const last = [...items].reverse().find(x => x.getBoundingClientRect().top < r.bottom - 1);
        const b = feed.nextElementSibling;
        return { end: Math.round(box.scrollHeight - box.scrollTop - box.clientHeight), first: first && key(first), top: first && Math.round(first.getBoundingClientRect().top - r.top), y: first && Math.round(first.getBoundingClientRect().top),
          last: last && key(last), bottom: last && Math.round(r.bottom - last.getBoundingClientRect().bottom), button: b?.classList.contains('to-end') && !b.hidden ? b.textContent : null };
      })()`);
      const scrollUp = (feed, by) => page.eval(`(() => {
        const feed = document.querySelector(${JSON.stringify(feed)});
        let box = feed;
        if (getComputedStyle(feed).overflowY === 'visible') for (let e = feed.parentElement; e; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) { box = e; break; }
        box.scrollTop = Math.max(0, box.scrollHeight - box.clientHeight - ${by});
      })()`);
      const out = {};
      await open('#manager');
      await sleep(1000);
      await toManager(1, 12);
      await sleep(3500);
      out.managerAtEnd = await look('#chat');
      await scrollUp('#chat', 420);
      await sleep(500);
      out.managerUp = await look('#chat');
      await toManager(13, 2);
      await sleep(3500);
      out.managerArrived = await look('#chat');
      await page.eval("(() => { const m = document.querySelector('#message'); m.style.height = (m.offsetHeight + 48) + 'px'; })()");
      await sleep(800);
      out.managerBelow = await look('#chat');
      // the stand-in's error names the folder it runs from, with the computer's user: cut from the picture, which is
      // published with the design reviews
      await page.eval(`(() => {
        const walk = document.createTreeWalker(document.querySelector('#chat'), NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) n.nodeValue = n.nodeValue.replace(/[A-Za-z]:\\\\Users\\\\\\S*?(no-claude\\.exe)/g, '…\\\\$1');
      })()`);
      await capture('follow-manager');
      await page.eval("document.querySelector('#chat + .to-end')?.click()");
      await sleep(500);
      out.managerBack = await look('#chat');
      await page.eval("document.querySelector('#message').style.height = ''");
      await open('#operations');
      await sleep(1500);
      if (!(await page.eval("!!document.querySelector('.call-bar [data-call-open]')"))) await page.eval("document.querySelector('[data-calls-fold]')?.click()"); // a phone's bar, in one line
      await sleep(500);
      await page.eval(`document.querySelector('.call-bar [data-call-open="${server.runs.loja}"]')?.click()`);
      await sleep(2500);
      await toStep(1, 8);
      await sleep(3500);
      out.talkAtEnd = await look('#agent-talk');
      await scrollUp('#agent-talk', 360);
      await sleep(500);
      out.talkUp = await look('#agent-talk');
      await toStep(9, 2);
      await sleep(3500);
      out.talkArrived = await look('#agent-talk');
      await capture('follow-talk');
      return out;
    },
  },
  // A live session where members of the crew were consulted (seed.mjs "loja-consultas"): the cards as they open, the long
  // answer unfolded, then "@" typed (the crew's list above the keyboard), a name picked by touch and a question.
  consult: {
    desktop: true,
    async run(ctx) {
      const { open, tap, type, capture, sleep, page } = ctx;
      const field = '#live-text';
      const send = '#live-send';
      await open('#project/loja/live/loja-consultas');
      await sleep(1200);
      // the conversation in sight, from its first consultation (the agent's), then at its end (the owner's, one going on)
      const feedAt = which => page.eval(`(() => {
        document.querySelector('#live-form').scrollIntoView({ block: 'end' });
        const f = document.querySelector('#live-feed');
        const c = ${JSON.stringify(which)} === 'end' ? null : document.querySelector(${JSON.stringify(which)});
        f.scrollTop = c ? f.scrollTop + c.getBoundingClientRect().top - f.getBoundingClientRect().top - 8 : f.scrollHeight;
      })()`);
      await feedAt('#live-feed .msg.consult, #live-feed .msg[data-state]');
      await sleep(400);
      const seen = await faults(ctx);
      await capture('consult');
      await feedAt('end');
      await sleep(400);
      await capture('consult-end');
      await page.eval("document.querySelector('[data-consult-fold]')?.click()");
      await sleep(400);
      const unfolded = await page.eval("!!document.querySelector('.consult .consult-answer:not(.folded) ~ .consult-more[aria-expanded=true]')");
      await feedAt('.consult:has(.consult-more[aria-expanded=true])');
      await sleep(300);
      await capture('consult-open');
      await page.eval("document.querySelector('#live-form').scrollIntoView({ block: 'end' })"); // the field and its buttons
      await sleep(300);
      const before = await placeOf(page, field);
      await tap(field);
      await type(['@']);
      await sleep(600);
      const list = await inSight(page, { field, send, list: '#mention-list' });
      const options = await page.eval("[...document.querySelectorAll('#mention-list .mention-option')].map(x => x.querySelector('.mention-name').textContent)");
      await capture('consult-list');
      await type(['te'], { fast: true });
      await sleep(400);
      const filtered = await page.eval("[...document.querySelectorAll('#mention-list .mention-option')].map(x => x.querySelector('.mention-name').textContent)");
      await tap('#mention-list .mention-option');
      await sleep(400);
      const picked = await page.eval(`({ value: document.querySelector('${field}').value, focused: document.activeElement?.id, open: !document.querySelector('#mention-list').hidden })`);
      await type(['o cupom soma com o frete grátis?']);
      await sleep(400);
      const asking = await page.eval(`document.querySelector('${send}').textContent`);
      const typed = await inSight(page, { field, send });
      await capture('consult-ask');
      await page.eval(`const f = document.querySelector('${field}'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true }))`);
      return { ...seen, unfolded, list, options, filtered, picked, asking, typed, closed: await closeKeyboard(ctx, { field, before, shot: 'consult-closed' }) };
    },
  },
  // The answer sent from the bar: the call closes, the undo band shows where it can be seen, the other call stays.
  'call-send': {
    scene: 'action',
    async run({ open, tap, type, measure, capture, sleep, page }) {
      await open('#operations');
      await openBar(page);
      await tap('.call-bar [data-call-answer]');
      await type(['Só Sul e Sudeste.', 'Resto: R$ 19,90.']);
      const typed = await measure({ field: replyField, send: replySend });
      await tap(replySend);
      await sleep(1500);
      const sent = await measure({ field: null, send: null });
      const undo = await page.eval(`(() => { const b = document.querySelector('#undo-bar'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(), vv = visualViewport; return { top: Math.round(r.top - vv.offsetTop), bottom: Math.round(r.bottom - vv.offsetTop), seen: r.top >= vv.offsetTop - 1 && r.bottom <= vv.offsetTop + vv.height + 1, text: b.textContent.trim().slice(0, 80) }; })()`);
      const bar = await page.eval("[...document.querySelectorAll('.call-bar .call-who')].map(x => x.textContent)");
      await capture('call-sent');
      return { typed, sent, undo, barNow: bar };
    },
  },
  // A message sent from the agent's panel: the keyboard stays open, the field empties, the toast off the field.
  'agent-send': {
    scene: 'action',
    desktop: true, // the toast over the panel on the computer too
    async run({ open, tap, type, measure, capture, sleep, page }) {
      await open('#operations');
      await openBar(page);
      await tap('.call-bar [data-call-open]');
      await sleep(800);
      await tap('#agent-form textarea');
      await type(['Pode seguir com Sul e Sudeste.']);
      await tap('#agent-form button[type=submit]');
      await sleep(1800);
      const sent = await measure({ field: '#agent-form textarea', send: '#agent-form button[type=submit]' });
      const toast = await overPanel(page, '#toast');
      const talk = await page.eval("document.querySelector('#agent-talk').textContent.includes('Pode seguir com Sul e Sudeste.')");
      await capture('agent-sent');
      return { sent, toast, messageInTalk: talk, fieldEmpty: await page.eval("document.querySelector('#agent-form textarea').value === ''") };
    },
  },
  // "I did it" in the agent's panel (its talk), the keyboard closed: the Undo band off the field, Send and Close.
  'agent-done': {
    scene: 'action',
    desktop: true,
    async run({ open, tap, capture, sleep, page }) {
      await open('#operations');
      await openBar(page);
      await tap('.call-bar [data-call-open]');
      await sleep(800);
      await tap('#agent-talk [data-needs-done]');
      await sleep(1200);
      const undo = await overPanel(page, '#undo-bar');
      await capture('agent-done');
      return { undo };
    },
  },
  // A long call (defect: cut at 500 characters): its first lines and "See more", then whole, then answered.
  'call-long': {
    scene: 'long',
    desktop: true,
    async run({ open, tap, type, measure, capture, sleep, page, model, visible }) {
      await open('#operations');
      await openBar(page);
      const text = await page.eval("document.querySelector('.call-bar .call-what')?.textContent ?? ''");
      await capture('call-long');
      const more = await visible('.call-bar [data-call-more]');
      let whole = null;
      if (more) {
        await tap('.call-bar [data-call-more]');
        whole = await page.eval("(() => { const w = document.querySelector('.call-bar .call-what'); return { scrolls: w.scrollHeight > w.clientHeight + 1, height: Math.round(w.getBoundingClientRect().height) }; })()");
        await capture('call-long-whole');
        await tap('.call-bar [data-call-more]'); // back to its first lines
      }
      let answering = null;
      if (model !== 'desktop') {
        await tap('.call-bar [data-call-answer]');
        await type(['Sul e Sudeste; R$ 24,90 nas outras regiões.', 'Prazo: mostre os dois.']);
        answering = await measure({ field: replyField, send: replySend });
        await capture('call-long-answer');
      }
      return { length: text.length, lines: text.split('\n').length, endsCut: text.trim().endsWith('…'), seeMore: more, whole, answering };
    },
  },
  // A tap on a call's notification while the app is open on another page: the service worker tells it which call.
  notification: {
    scene: 'question',
    async run({ open, measure, capture, sleep, page, cdp, server }) {
      await open('#manager');
      const key = `${server.runs.loja}:${server.runs.freight.id}`;
      // The notification as the app shows it for a new call (ui/calls.js), through the app's own service worker.
      const shown = await page.eval(`(async () => {
        const { notifyCalls } = await import('/calls.js');
        await navigator.serviceWorker.register('/sw.js');
        const registration = await navigator.serviceWorker.ready;
        const call = { id: ${JSON.stringify(server.runs.freight.id)}, run: ${JSON.stringify(server.runs.loja)}, what: 'Confirme o frete' };
        return notifyCalls([call], { Notification, registration, text: c => ({ title: 'Designer is calling you', body: c.what }), more: n => ({ title: 'Calling you', body: n + ' more' }), answer: 'Responder' });
      })()`);
      await sleep(500);
      const { targetInfos } = await cdp.send('Target.getTargets');
      const worker = targetInfos.find(t => t.type === 'service_worker' && t.url.endsWith('/sw.js'));
      if (!worker) return { shown, error: 'no service worker' };
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId: worker.targetId, flatten: true });
      const tapped = await cdp.send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: `(async () => {
        const list = await self.registration.getNotifications();
        const n = list.find(x => x.data?.call === ${JSON.stringify(key)});
        if (!n) return { found: false, count: list.length };
        const info = { found: true, title: n.title, data: n.data, actions: n.actions.map(a => a.action + ': ' + a.title), requireInteraction: n.requireInteraction };
        // The owner's tap on its Answer button (focus() may be refused here: no real tap behind it).
        self.dispatchEvent(new NotificationEvent('notificationclick', { notification: n, action: 'answer' }));
        return info;
      })()` }, sessionId);
      await sleep(1000);
      const bar = await page.eval(`(() => ({ answerOpen: [...document.querySelectorAll('.call-bar [data-call-answer]')].some(b => b.dataset.callAnswer === ${JSON.stringify(key)} && b.getAttribute('aria-expanded') === 'true'), shownWho: [...document.querySelectorAll('.call-bar .call-who')].map(x => x.textContent), field: !!document.querySelector('.call-bar .call-answer textarea'), panelOpen: !document.querySelector('#agent-panel').hidden }))()`);
      const after = await measure({ field: replyField, send: replySend });
      await capture('notification-open');
      return { shown, notification: tapped.result?.value, bar, keyboard: after.keyboard, focused: after.focused };
    },
  },
  // The app opened by a notification (no window open): its address carries the call.
  'notification-link': {
    scene: 'question',
    async run({ open, measure, capture, page, server }) {
      const key = `${server.runs.loja}:${server.runs.freight.id}`;
      await open(`/?call=${encodeURIComponent(key)}#operations`);
      const bar = await page.eval(`(() => ({ address: location.href.replace(location.origin, ''), shownWho: [...document.querySelectorAll('.call-bar .call-who')].map(x => x.textContent), answerOpen: !!document.querySelector('.call-bar .call-answer') }))()`);
      const after = await measure({ field: replyField, send: replySend });
      await capture('notification-link');
      return { bar, keyboard: after.keyboard, focused: after.focused };
    },
  },
  // Usage, Your Claude accounts (the accounts scene): each card in view in turn, then the latest switches unfolded.
  // No keyboard: what is measured is what a finger can tap under 44 px.
  'accounts-usage': {
    scene: 'accounts',
    desktop: true,
    async run({ open, measure, capture, sleep, page, model, afterReading, server }) {
      await open(model === 'desktop' ? `http://127.0.0.1:${server.port}/#usage` : '#usage'); // the computer: as on it, with its sign-in buttons
      await afterReading();
      const cards = await page.eval("document.querySelectorAll('.account-card').length");
      const small = [];
      const shot = async (name, selector, block = 'start') => {
        await page.eval(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: ${JSON.stringify(block)} })`);
        await sleep(300);
        small.push(...(await measure({})).small);
        await capture(name);
      };
      await shot('accounts', '.accounts-panel');
      // a phone shows one card or two at a time: each in turn; the computer shows them side by side
      if (model !== 'desktop') for (let i = 2; i <= cards; i++) await shot(`accounts-${i}`, `.account-card:nth-child(${i})`);
      const folded = await page.eval("(() => { const d = document.querySelector('.account-card details'); if (!d) return false; d.open = true; return true; })()");
      if (folded) await shot('accounts-switches', '.account-card details', model === 'desktop' ? 'center' : 'start');
      // on the computer, the notices at the top, all of them ("+N others"), with their sign-in buttons
      if (model === 'desktop') {
        await page.eval("document.querySelector('[data-attn-more]')?.click()");
        await sleep(500);
        await capture('notices');
      }
      return { cards, switchesFolded: folded, small: [...new Set(small)] };
    },
  },
  // Operations with the accounts scene: the notices waiting for the owner, the run going past the limits and the queue.
  'accounts-operations': {
    scene: 'accounts',
    desktop: true,
    async run({ open, measure, capture, sleep, page, model, afterReading }) {
      await open('#operations'); // through the stand-in, which shows the made-up run at work
      await afterReading();
      const small = [];
      const shot = async (name, selector) => {
        await page.eval(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'start' })`);
        await sleep(300);
        small.push(...(await measure({})).small);
        await capture(name);
      };
      await shot('operations', '#view-operations');
      if (model !== 'desktop') await shot('operations-live', '.panel.live');
      await shot('operations-queue', '#op-queue');
      const marks = await page.eval("[...document.querySelectorAll('.tag.past-limits, .past-limits')].map(e => e.textContent.trim())");
      // on a phone, the notices at the top, all of them ("+N others"): what needs the owner first, the accounts' among
      // them (the computer's, with its sign-in buttons, in accounts-usage)
      if (model === 'desktop') return { marks, small: [...new Set(small)] };
      await page.eval("document.querySelector('[data-attn-more]')?.click()");
      await sleep(500);
      await page.eval("document.querySelector('.content')?.scrollTo?.(0, 0)");
      await capture('notices');
      return { marks, small: [...new Set(small)] };
    },
  },
  // The archive scenes (seedArchive in seed.mjs): a project hibernated with its mission, a stalled delivery, a run in
  // the queue and board items; one retired; a mission suspended in an active project. "archive-legacy": the same data
  // with the manager's old marks, not migrated (the before): each section where they show, from the top, then
  // (`-item`) at the first of them in the list, in the middle of the screen.
  'archive-legacy': {
    scene: 'archive-legacy',
    desktop: true,
    async run({ open, capture, sleep, page, afterReading }) {
      const seen = {};
      const FIRST = { operations: 'Jornal do bairro', decisions: 'Seção de classificados', projects: 'Jornal do bairro', missions: 'Pauta da semana', planning: 'Seção de classificados', deliveries: 'Seção de classificados' };
      for (const view of Object.keys(FIRST)) {
        await open(`#${view}`);
        await afterReading();
        await sleep(500);
        seen[view] = { sideways: await page.eval('document.documentElement.scrollWidth - innerWidth') };
        await capture(`archive-legacy-${view}`);
        seen[view].item = await page.eval(`(() => {
          const all = [...document.querySelectorAll('main *')].filter(x => x.offsetParent && x.textContent.includes(${JSON.stringify(FIRST[view])}));
          const x = all.find(x => ![...x.children].some(y => all.includes(y)));
          if (!x) return false;
          x.scrollIntoView({ block: 'center' });
          return true;
        })()`);
        await sleep(300);
        if (seen[view].item) await capture(`archive-legacy-${view}-item`);
      }
      // More's list, open from the top
      await page.eval("document.querySelector('#pstrip-more-button').click()");
      await sleep(300);
      await capture('archive-legacy-more');
      return seen;
    },
  },
  // "archive" (ui/archive.js): on each screen nothing of the two archived projects in the default view, all of it in
  // the screen's one folded section ("Show archived"), opened; the strip's archived ones in More's list, folded; the
  // mission suspended in an active project in its place with its badge; then the newspaper reactivated (the manager's
  // command) and back in the default view. Captures of each screen, folded and open.
  archive: {
    scene: 'archive',
    desktop: true,
    async run({ open, capture, sleep, page, afterReading, cli }) {
      const problems = [];
      const must = (ok, what) => ok || problems.push(what);
      const NAMES = ['Jornal do bairro', 'Feira de trocas'];
      // where each screen lists them, and what of the archived projects must be in its section
      const SCREENS = [
        ['operations', '#view-operations', ['Jornal do bairro', 'Feira de trocas', 'Entrevista com a padaria']],
        ['decisions', '#decisions', ['Jornal do bairro']],
        ['projects', '#computer', NAMES],
        ['missions', '#missions', ['Pauta da semana', 'Divulgação da feira']],
        ['planning', '#planning-list', ['Seção de classificados', 'Fotos da feira']],
        ['deliveries', '#deliveries-view', ['Seção de classificados']],
        ['crew', '#teams', NAMES],
      ];
      // what a box shows without its archive's section (a folded block shows its summary alone, as on the screen),
      // its sections' text, and where a name shows outside them: the innermost block saying it
      const texts = (box, names = []) => page.eval(`(() => {
        const b = document.querySelector(${JSON.stringify(box)});
        if (!b) return null;
        const c = b.cloneNode(true);
        const folds = [...c.querySelectorAll('.archive-fold')];
        const inside = folds.map(f => f.textContent).join(' ');
        for (const f of folds) f.remove();
        for (const d of c.querySelectorAll('details:not([open])')) for (const x of [...d.children]) if (x.tagName !== 'SUMMARY') x.remove();
        const where = {};
        for (const name of ${JSON.stringify(names)}) {
          const all = [...c.querySelectorAll('*')].filter(x => x.textContent.includes(name));
          const x = all.filter(x => ![...x.children].some(y => all.includes(y))).at(-1);
          if (x) where[name] = x.tagName.toLowerCase() + (typeof x.className === 'string' && x.className ? '.' + x.className.trim().split(' ').join('.') : '') + ' "' + x.textContent.trim().split(String.fromCharCode(10)).join(' ').slice(0, 100) + '"';
        }
        return { out: c.textContent, inside, folds: folds.length, where };
      })()`);
      const seen = {};
      for (const [view, box, wanted] of SCREENS) {
        await open(`#${view}`);
        await afterReading();
        await sleep(500);
        const got = await texts(box, [...NAMES, ...wanted]);
        if (!got) {
          problems.push(`${view}: no ${box}`);
          continue;
        }
        for (const name of [...NAMES, ...wanted]) if (got.out.includes(name)) problems.push(`${view}: "${name}" in the default view, in ${got.where[name]}`);
        must(got.folds === 1, `${view}: ${got.folds} archive sections (one per screen)`);
        for (const name of wanted) must(got.inside.includes(name), `${view}: "${name}" not in the archive's section`);
        // the default view's end: the last of the active ones, then the section folded
        await page.eval(`document.querySelector(${JSON.stringify(`${box} .archive-fold`)})?.scrollIntoView({ block: 'end' })`);
        await sleep(300);
        await capture(`archive-${view}`);
        // "Show archived": the section open, what is in it in sight, nothing sideways
        await page.eval(`(() => { const d = document.querySelector(${JSON.stringify(`${box} .archive-fold`)}); if (d && !d.open) d.querySelector('summary').click(); d?.scrollIntoView({ block: 'start' }); })()`);
        await sleep(400);
        const open_ = await page.eval(`!!document.querySelector(${JSON.stringify(`${box} .archive-fold[open] .archive-body`)})?.getClientRects().length`);
        must(open_, `${view}: the section did not open`);
        const side = await sideways(page);
        must(!side.length, `${view}, its archive open: sideways ${JSON.stringify(side)}`);
        seen[view] = { sideways: side.length };
        await capture(`archive-${view}-open`);
      }
      // the counts: the menu's Needs you and the queue's counter never count them
      await open('#operations');
      await afterReading();
      const counts = await page.eval(`(() => ({ queue: document.querySelector('#counter-operations')?.textContent ?? '', title: document.title }))()`);
      must(!/Classificados|classificados/.test(counts.title), `the title names an archived project's notice: ${counts.title}`);
      seen.counts = counts;
      // the mission suspended in an active project: in its place, with its badge
      await open('#missions');
      await afterReading();
      const lab = await page.eval(`(() => { const m = [...document.querySelectorAll('#missions > .mission')].find(x => x.textContent.includes('Relatório de vendas')); return m ? m.querySelector('.standing-badge')?.textContent.trim() ?? '' : null; })()`);
      must(lab !== null, 'the suspended mission of an active project left the default view');
      must(lab && /Suspens/.test(lab), `the suspended mission's badge: ${lab}`);
      // the strip: no tab of theirs; More's list with them at its end, folded
      const strip = await page.eval(`(() => ({ tabs: document.querySelector('#pstrip-tabs').textContent, button: document.querySelector('#pstrip-more-button').textContent.trim() }))()`);
      for (const name of NAMES) must(!strip.tabs.includes(name), `the strip: a tab of "${name}"`);
      await page.eval("document.querySelector('#pstrip-more-button').click()");
      await sleep(300);
      const more = await texts('#pstrip-list');
      for (const name of NAMES) must(!more.out.includes(name) && more.inside.includes(name), `More's list: "${name}" not in its archive`);
      await page.eval("(() => { const d = document.querySelector('#pstrip-list .archive-fold'); if (d && !d.open) d.querySelector('summary').click(); })()");
      await sleep(300);
      const side = await sideways(page);
      must(!side.length, `More's archive open: sideways ${JSON.stringify(side)}`);
      // its projects in sight, not under the list's end
      const shown = await page.eval(`(() => { const r = document.querySelector('#pstrip-list .archive-fold .pmore-row')?.getBoundingClientRect(); if (!r) return false; const x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!x?.closest('.archive-fold .pmore-row'); })()`);
      must(shown, "More's archive open: its first project is not in sight");
      await capture('archive-strip-open');
      seen.strip = strip;
      // the newspaper's own page: its badge beside its name, since when and why on a tap
      await open('#project/jornal');
      await afterReading();
      await sleep(500);
      const badge = await page.eval(`(() => { const b = document.querySelector('#project-title .standing-badge'); if (!b) return null; b.querySelector('summary')?.click(); return { word: b.querySelector('.standing-word')?.textContent ?? '', more: b.querySelector('.standing-more')?.textContent ?? '' }; })()`);
      must(badge?.word === 'Hibernado', `the project's page: its badge says ${JSON.stringify(badge?.word)}`);
      must(/^Desde /.test(badge?.more ?? ''), `the project's page: its badge tells ${JSON.stringify(badge?.more)}`);
      await sleep(300);
      await capture('archive-project');
      seen.page = badge;
      // the newspaper back: its mission, its board items and its delivery in the default view again
      try {
        cli('project-reactivate', 'jornal');
      } catch (error) {
        problems.push(`project-reactivate: ${error.message}`);
      }
      const back = [['missions', '#missions', 'Pauta da semana'], ['planning', '#planning-list', 'Seção de classificados'], ['deliveries', '#deliveries-view', 'Seção de classificados']];
      for (const [view, box, name] of back) {
        let got = null;
        // the server's next state may take a moment (its deliveries are read again on a change of the settings)
        for (let i = 0; i < 8 && !got?.out.includes(name); i++) {
          await open(`#${view}`);
          await afterReading();
          await sleep(500 + i * 250);
          got = await texts(box);
        }
        must(got?.out.includes(name), `reactivated, ${view}: "${name}" not back in the default view`);
        must(!got?.inside.includes('Jornal do bairro'), `reactivated, ${view}: still in the archive`);
        if (view !== 'missions') continue;
        // its mission back among the active ones, in color, its time kept
        await page.eval(`[...document.querySelectorAll('#missions > .mission')].find(m => m.textContent.includes(${JSON.stringify(name)}))?.scrollIntoView({ block: 'center' })`);
        await sleep(300);
        await capture('archive-reactivated');
      }
      return { seen, problems };
    },
  },
  // The top bar on every page, then the power dialog opened from it. No keyboard: what a finger can tap under 44 px.
  'top-power': {
    scene: 'none',
    desktop: true,
    async run({ open, measure, capture, sleep, page, afterReading }) {
      await open('#operations');
      await afterReading();
      const top = (await measure({})).small;
      await capture('top');
      await page.eval("document.querySelector('[data-power-open]')?.click()");
      await sleep(600);
      const power = (await measure({})).small;
      await capture('power');
      return { small: [...new Set([...top, ...power])] };
    },
  },
  // The deliveries (the deliveries scene): a project's Deliveries card, the list, the gains-and-savings study opened as a
  // document, its CSV as a chart and as a table. On an app without them (--app-from an older copy), the same files
  // through the project's Files tab. No keyboard: whether the page scrolls sideways.
  deliveries: {
    scene: 'deliveries',
    desktop: true,
    async run({ open, capture, sleep, page, server }) {
      const wait = async (selector, ms = 45_000) => {
        for (let i = 0; i < ms / 250; i++) {
          if (await page.eval(`!!document.querySelector(${JSON.stringify(selector)})`)) return true;
          await sleep(250);
        }
        return false;
      };
      const click = selector => page.eval(`document.querySelector(${JSON.stringify(selector)})?.click()`);
      const sideways = () => page.eval('Math.max(0, document.documentElement.scrollWidth - innerWidth)');
      const bodyWide = () => page.eval("(() => { const b = document.querySelector('#viewer-body'); return b ? Math.max(0, b.scrollWidth - b.clientWidth) : null; })()");
      const fromFiles = async name => {
        await open('#project/loja/files');
        await wait('[data-folder$="estudos"]');
        await click('[data-folder$="estudos"]');
        await wait(`[data-file-path$="${name}"]`);
        await click(`[data-file-path$="${name}"]`);
      };
      const result = {};
      await open('#project/loja');
      const has = await page.eval("!!document.querySelector('#view-deliveries')");
      if (has) {
        // its Deliveries card among the summary's (an older app: its Deliveries panel)
        await wait('#project-summary a.summary-card[href^="#deliveries/"], #project-deliveries .delivery');
        await page.eval("document.querySelector('#project-deliveries:not([hidden]), #project-summary').scrollIntoView({ block: 'start' })");
      }
      await sleep(600);
      // The made-up clone sits in this copy's scratch folder, under the user's own folder: its path and branch are
      // shown as a made-up place in the captures.
      await page.eval(`(() => { const codes = document.querySelectorAll('#project-facts dd code'); if (codes[0]) codes[0].textContent = 'D:/projetos/loja'; if (codes[1]) codes[1].textContent = 'main'; })()`);
      await capture('project');
      result.project = await sideways();
      if (has) {
        await open('#deliveries');
        result.listed = await wait('#deliveries-view .delivery');
        await sleep(500);
        await capture('list');
        result.list = await sideways();
        // further down the list: the pull request with a long brief, the branch and the routine
        const down = async (selector, name) => {
          if (!(await page.eval(`(() => { const e = document.querySelectorAll('#deliveries-view .delivery')[${JSON.stringify(selector)}]; if (!e) return false; e.scrollIntoView({ block: 'start' }); return true; })()`))) return;
          await sleep(400);
          await capture(name);
          result[name] = await sideways();
        };
        await down(2, 'list-more');
        await down(4, 'list-end');
        // the filter by kind, where the app has one: the pull requests only
        if (await page.eval("!!document.querySelector('[data-deliveries-type=\"pr\"]')")) {
          await click('[data-deliveries-type="pr"]');
          await sleep(400);
          await page.eval("document.querySelector('#view-deliveries').scrollIntoView({ block: 'start' })");
          await capture('filter');
          result.filter = await page.eval("document.querySelectorAll('#deliveries-view .delivery').length");
          await click('[data-deliveries-type=""]');
          await sleep(300);
        }
        // "Show all": the deliveries set aside by default (merged, a task's note, an older routine result) come back, marked
        result.shown = await page.eval("document.querySelectorAll('#deliveries-view .delivery').length");
        if (await page.eval("!!document.querySelector('[data-deliveries-all]')")) {
          await click('[data-deliveries-all]');
          await sleep(400);
          result.all = await page.eval("document.querySelectorAll('#deliveries-view .delivery').length");
          result.aside = await page.eval("document.querySelectorAll('#deliveries-view .delivery[data-aside]').length");
          await page.eval("document.querySelector('#deliveries-view').scrollIntoView({ block: 'start' })");
          await sleep(500);
          await capture('all');
          await page.eval("document.querySelector('#deliveries-view .delivery[data-aside]')?.scrollIntoView({ block: 'start' })");
          await sleep(300);
          await capture('all-aside');
          result.allSideways = await sideways();
          await click('[data-deliveries-all]');
          await sleep(300);
        }
        await page.eval("document.querySelector('#view-deliveries').scrollIntoView({ block: 'start' })");
        await click('[data-delivery][title$="ganhos-e-economias.md"]');
      } else await fromFiles('ganhos-e-economias.md');
      await wait('#viewer[open] .viewer-doc');
      await sleep(900);
      await capture('doc');
      await page.eval("(() => { const b = document.querySelector('#viewer-body'); const t = b.querySelector('.doc-table, pre'); if (t) b.scrollTop = t.offsetTop - 80; })()");
      await sleep(400);
      await capture('doc-table');
      result.doc = await bodyWide();
      if (has) await click('[data-viewer-related="1"]');
      else {
        await page.eval("document.querySelector('#viewer').close()");
        await fromFiles('ganhos-e-economias.csv');
      }
      await wait('#viewer[open] .chart, #viewer[open] .viewer-table');
      await sleep(900);
      await capture('chart');
      result.chart = await bodyWide();
      if (await page.eval("!!document.querySelector('[data-viewer-mode=\"table\"]')")) {
        await click('[data-viewer-mode="table"]');
        await sleep(500);
        await capture('table');
      }
      if (has) {
        await page.eval("document.querySelector('#viewer').close()");
        await sleep(3200);
        result.counter = await page.eval("document.querySelector('#counter-deliveries')?.textContent ?? null");
      }
      // The pull request's run page (its brief and links at the top), then its card in Needs you, Details open.
      const pr = server.runs?.pr;
      if (pr) {
        if (await page.eval("!!document.querySelector('#viewer[open]')")) await page.eval("document.querySelector('#viewer').close()");
        await open(`#log/${pr}`);
        await wait('#log-detail h2');
        await sleep(900);
        await page.eval("document.querySelector('#log-detail').scrollIntoView({ block: 'start' })");
        await sleep(300);
        await capture('run');
        result.run = await sideways();
        await open('#decisions');
        if (await wait('.decision[data-kind="delivery"]', 20_000)) {
          await page.eval("document.querySelector('.decision[data-kind=\"delivery\"]').scrollIntoView({ block: 'start' })");
          await sleep(400);
          await capture('card');
          result.card = await sideways();
          await page.eval("(() => { const d = document.querySelector('.decision[data-kind=\"delivery\"] details'); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } })()");
          await sleep(400);
          await capture('card-open');
          result.cardOpen = await sideways();
        }
      }
      return result;
    },
  },
  // The changes to the agents' instructions (the deliveries scene, seed-instructions.mjs): the Instructions tab of
  // Deliveries, a change open side by side and in marked lines (the phone: marked lines only), its reason written and
  // saved, the shop's Context tab and one agent's changes from its card. On an app without them (--app-from an older
  // copy), what it showed instead: Deliveries alone and the Context tab's table. No keyboard: whether it scrolls sideways.
  instructions: {
    scene: 'deliveries',
    desktop: true,
    async run({ open, capture, sleep, page, server }) {
      const wait = async (selector, ms = 20_000) => {
        for (let i = 0; i < ms / 250; i++) {
          if (await page.eval(`[...document.querySelectorAll(${JSON.stringify(selector)})].some(x => x.getClientRects().length)`)) return true;
          await sleep(250);
        }
        return false;
      };
      const click = (selector, words = '') => page.eval(`(() => { const x = [...document.querySelectorAll(${JSON.stringify(selector)})].find(x => x.getClientRects().length && x.textContent.includes(${JSON.stringify(words)})); x?.click(); return !!x; })()`);
      const sideways = () => page.eval('Math.max(0, document.documentElement.scrollWidth - innerWidth)');
      const atTop = selector => page.eval(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'start' })`);
      const ids = server.instructions ?? {};
      const result = {};
      await open('#deliveries');
      if (!(await page.eval("!!document.querySelector('#instructions-view')"))) {
        await wait('#deliveries-view .delivery');
        await sleep(500);
        await capture('list');
        result.list = await sideways();
        await open('#project/loja/context');
        await wait('#project-context table, #project-context .empty');
        await page.eval("for (const d of document.querySelectorAll('#project-context table details')) d.open = true");
        await page.eval("document.querySelector('#project-context table')?.closest('.view').scrollTo(0, 1e6)");
        await sleep(500);
        await capture('context');
        result.context = await sideways();
        return result;
      }
      await open('#instructions');
      result.listed = await wait('#instructions-view .instr-row');
      await sleep(700);
      await capture('list');
      result.list = await sideways();
      result.counter = await page.eval("document.querySelector('#counter-instructions')?.textContent ?? null");
      // the shop's notes, changed in two places
      await open(`#instructions/${ids.shop}`);
      await wait('#instructions-view .instr-detail .instr-hunk');
      await sleep(400);
      if (page.phone.desktop) {
        // the two panes on the whole screen: the open change's top, then its lines each way (the pane scrolled to them)
        await atTop('#instructions-view .instr-panes');
        await sleep(300);
        await capture('detail');
        const toLines = () => page.eval("(() => { const pane = document.querySelector('#instructions-view .instr-detail-pane'); const head = pane?.querySelector('.instr-diff-head'); if (head) pane.scrollTop += head.getBoundingClientRect().top - pane.getBoundingClientRect().top - 8; })()");
        for (const mode of ['split', 'lines']) {
          await click(`#instructions-view [data-instr-mode="${mode}"]`);
          await sleep(400);
          await atTop('#instructions-view .instr-panes');
          await toLines();
          await sleep(300);
          await capture(mode);
          result[mode] = await sideways();
        }
      } else {
        await capture('detail');
        result.detail = await sideways();
        await atTop('#instructions-view .instr-diff');
        await sleep(300);
        await capture('detail-lines');
      }
      // the writer's change, with no reason: one written, then saved
      await open(`#instructions/${ids.writer}`);
      await wait('#instructions-view [data-instr-note-open]');
      await click('#instructions-view [data-instr-note-open]');
      result.noting = await wait('#instructions-view [data-instr-reason]');
      await page.eval(`(() => {
        const f = document.querySelector('#instructions-view [data-instr-reason]');
        f.value = 'Os textos do blog estavam longos demais para ler no celular.';
        f.dispatchEvent(new Event('input', { bubbles: true }));
        f.blur();
        f.closest('form').scrollIntoView({ block: 'center' });
      })()`);
      await sleep(400);
      await capture('reason');
      await page.eval("document.querySelector('#instructions-view [data-instr-note]').requestSubmit()");
      await wait('#instructions-view .instr-detail .instr-why');
      await sleep(400);
      result.saved = await page.eval("document.querySelector('#instructions-view .instr-detail .instr-why')?.textContent ?? null");
      // the shop's Context tab: the same history, the shop's changes only
      await open('#project/loja/context');
      result.context = await wait('#context-instructions .instr-row');
      await atTop('.context-history-head');
      await sleep(500);
      await capture('context');
      await click('#context-instructions [data-instr-open]', 'Notas do projeto');
      await wait('#context-instructions .instr-detail .instr-hunk');
      await sleep(400);
      if (!page.phone.desktop) await atTop('#context-instructions .instr-detail');
      await sleep(300);
      await capture('context-open');
      result.contextOpen = await sideways();
      // below it, what the tab's log keeps: the main branch's setting
      await page.eval("document.querySelector('#project-context').closest('.view').scrollTo(0, 1e6)");
      await sleep(400);
      await capture('context-end');
      // one agent's changes, from its card in the shop's crew
      await open('#project/loja/crew'); // its old address: the Crew section, the shop's team open
      await wait('#teams [data-team="loja"] .agent-row');
      await page.eval("(() => { const row = [...document.querySelectorAll('#teams [data-team=loja] .agent-row')].find(d => d.querySelector('a[href$=\"#instructions?agent=designer\"]')); if (row) { row.open = true; row.scrollIntoView({ block: 'start' }); } })()");
      await sleep(400);
      await capture('agent-card');
      result.agentLink = await page.eval("document.querySelector('#teams [data-team=loja] details[open] a[href*=\"#instructions?agent=\"]')?.getAttribute('href') ?? null");
      if (result.agentLink) {
        await open(result.agentLink);
        await wait('#instructions-view .instr-row');
        await sleep(500);
        await capture('agent');
        result.agent = await page.eval("document.querySelectorAll('#instructions-view .instr-row').length");
      }
      return result;
    },
  },
  // The Audience section (ui/audience.js, the seed's made-up reads): the projects compared and the shop's summary, its
  // daily chart, two parts of its detail opened, the blog's failed read, the manual without the setting, "Refresh now"
  // refused (the test's Chiefmate reads no site), and the shop's card on its At a glance.
  audience: {
    scene: 'none',
    desktop: true,
    async run({ open, capture, sleep, page }) {
      const wait = async (selector, ms = 20_000) => {
        for (let i = 0; i < ms / 250; i++) {
          if (await page.eval(`[...document.querySelectorAll(${JSON.stringify(selector)})].some(x => x.getClientRects().length)`)) return true;
          await sleep(250);
        }
        return false;
      };
      const sideways = () => page.eval('Math.max(0, document.documentElement.scrollWidth - innerWidth)');
      const atTop = selector => page.eval(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'start' })`);
      const result = {};
      await open('#audience');
      result.shown = await wait('#audience .aud-project .aud-tiles');
      await sleep(600);
      await capture('summary');
      result.summary = await sideways();
      // on a phone, where the section is: More's list
      if (!page.phone?.desktop) {
        await page.eval("document.querySelector('#nav-more')?.click()");
        await sleep(400);
        await capture('menu');
        await page.eval("document.querySelector('#nav-more')?.click()");
        await sleep(300);
      }
      await atTop('#audience .aud-chart-block');
      await sleep(300);
      await capture('chart');
      // two parts of the detail opened (each a line that says its main point, folded until opened)
      for (const part of ['sections', 'sources']) await page.eval(`document.querySelector('#audience [data-fold="audience:${part}"][aria-expanded="false"]')?.click()`);
      await sleep(400);
      await atTop('#audience .aud-detail');
      await sleep(300);
      await capture('detail');
      result.detail = await sideways();
      await atTop('#audience [data-fold="audience:sources"]');
      await sleep(300);
      await capture('detail-sources');
      for (const part of ['sections', 'sources']) await page.eval(`document.querySelector('#audience [data-fold="audience:${part}"][aria-expanded="true"]')?.click()`);
      // the blog: its last read failed, said in words with its reason
      await open('#audience/blog');
      await wait('#audience .aud-status[data-state="failed"]');
      await sleep(400);
      await atTop('#audience .aud-project');
      await sleep(300);
      await capture('failed');
      result.failed = await sideways();
      // "Refresh now": the test's Chiefmate reads no real site, so it says why, in place
      await page.eval("document.querySelector('#audience [data-aud-refresh]')?.click()");
      result.refreshNote = await wait('#audience .aud-note');
      await sleep(300);
      await capture('refresh');
      // the manual: no setting, a calm state that says who fills it in
      await open('#audience/manual');
      await wait('#audience .aud-empty');
      await sleep(400);
      await atTop('#audience .aud-empty');
      await sleep(300);
      await capture('unset');
      result.unset = await sideways();
      // the shop's card on its At a glance
      await open('#project/loja');
      result.card = await wait('#project-summary .aud-card');
      await atTop('#project-summary');
      await sleep(400);
      await capture('card');
      return result;
    },
  },
  // The project radar's filters (the radar scene: a dozen ideas in three tracks): as it opens, the list, then a status,
  // a minimum potential and the best-bet order together, a search, a search with no match, and the choice kept after
  // the page opens again. An older app (--app-from) has no filters: the same captures show what it had.
  radar: {
    scene: 'radar',
    desktop: true,
    async run({ open, capture, sleep, page }) {
      const sideways = () => page.eval('Math.max(0, document.documentElement.scrollWidth - innerWidth)');
      const atTop = selector => page.eval(`document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'start' })`);
      const count = () => page.eval("document.querySelector('#radar-count')?.textContent.trim() ?? ''");
      const set = (key, value) => page.eval(`(() => { const e = document.querySelector('[data-radar-filter="${key}"]'); if (!e) return false;
        e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event(e.tagName === 'INPUT' ? 'input' : 'change', { bubbles: true })); return true; })()`);
      const result = { sideways: {} };
      await open('#radar');
      for (let i = 0; i < 80 && !(await page.eval("!!document.querySelector('#view-radar .radar-card')")); i++) await sleep(250);
      await sleep(500);
      await capture('top');
      result.sideways.top = await sideways();
      result.cards = await page.eval("document.querySelectorAll('#view-radar .radar-card').length");
      await atTop('#radar-list');
      await sleep(300);
      await capture('list');
      // typing with real keys, one letter at a time (setting .value never redraws as a keyboard does): the box keeps
      // focus and the whole text, and the Filters button counts the search as 1 in use; erasing it all keeps focus too
      const box = "document.querySelector('[data-radar-filter=\"q\"]')";
      const typing = () => page.eval(`(() => { const e = ${box}; const b = document.querySelector('[data-radar-more]');
        return { focus: !!e && document.activeElement === e, value: e?.value ?? null, inUse: b?.querySelector('.counter')?.textContent ?? '', marked: !!b?.classList.contains('in-use') }; })()`);
      const backspace = async () => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8, nativeVirtualKeyCode: 8 }); };
      await page.eval(`${box}?.focus()`);
      result.typing = [];
      for (const letter of 'esc') {
        await page.send('Input.insertText', { text: letter });
        await sleep(250);
        result.typing.push(await typing());
      }
      await capture('typing');
      for (let i = 0; i < 3; i++) {
        await backspace();
        await sleep(250);
      }
      result.erased = await typing();
      const last = result.typing.at(-1);
      result.typingKept = result.typing.every(x => x.focus) && last.value === 'esc' && last.inUse === '1' && last.marked
        && result.erased.focus && result.erased.value === '' && result.erased.inUse === '' && !result.erased.marked;
      await page.eval(`${box}?.blur()`);
      // a status, a minimum potential and the best bet, together
      if (await page.eval("document.querySelector('[data-radar-more]')?.getAttribute('aria-expanded') === 'false'")) await page.eval("document.querySelector('[data-radar-more]').click()");
      await page.eval("document.querySelector('[data-radar-status=\"new\"]')?.click()");
      result.filtered = (await set('potential', '4')) && (await set('sort', 'best'));
      await sleep(400);
      await page.eval('scrollTo(0, 0)');
      await atTop('#radar-summary');
      await sleep(300);
      await capture('filtered');
      result.filteredCount = await count();
      result.filteredCards = await page.eval("[...document.querySelectorAll('#view-radar .radar-card')].map(c => Number(c.dataset.idea))");
      result.sideways.filtered = await sideways();
      await atTop('#radar-chart');
      await sleep(300);
      await capture('filtered-list');
      // a search on top of them; then one that matches nothing
      await set('q', 'escola');
      await sleep(400);
      await atTop('#radar-filters');
      await sleep(300);
      await capture('search');
      result.searchCards = await page.eval("[...document.querySelectorAll('#view-radar .radar-card')].map(c => Number(c.dataset.idea))");
      await set('q', 'padaria');
      await sleep(400);
      await atTop('#radar-filters');
      await sleep(300);
      await capture('empty');
      result.empty = await page.eval("!!document.querySelector('#radar-list .empty [data-radar-clear]')");
      result.sideways.empty = await sideways();
      // the choice is kept in the browser: the page loaded again shows the same
      await set('q', 'escola');
      await open('#radar');
      await sleep(800);
      result.kept = { q: await page.eval("document.querySelector('[data-radar-filter=\"q\"]')?.value ?? ''"), count: await count() };
      // clearing the filters keeps the order
      await page.eval("document.querySelector('[data-radar-clear]')?.click()");
      await sleep(400);
      result.cleared = { count: await count(), sort: await page.eval("document.querySelector('[data-radar-filter=\"sort\"]')?.value ?? ''"), q: await page.eval("document.querySelector('[data-radar-filter=\"q\"]')?.value ?? ''") };
      return result;
    },
  },
  // The Audience section with no project set up (the projects scene has no audience): the calm state saying who fills it in.
  'audience-none': {
    scene: 'projects',
    desktop: true,
    async run({ open, capture, sleep, page }) {
      await open('#audience');
      let shown = false;
      for (let i = 0; i < 80 && !shown; i++) if (!(shown = await page.eval("!!document.querySelector('#audience .aud-empty')"))) await sleep(250);
      await sleep(400);
      await capture('none');
      return { shown, sideways: await page.eval('Math.max(0, document.documentElement.scrollWidth - innerWidth)') };
    },
  },
  // The keyboard over the reason of a change to the instructions (the deliveries scene): "Say why" tapped, then typed.
  'keyboard-instructions': { scene: 'deliveries', desktop: false, run: async ctx => ({ states: await keyboardStates(ctx, INSTRUCTION_STATES) }) },
  // Images in the conversations (the images scene: a made-up print sent, one deleted after 30 days): three pasted in
  // the manager's field (one ready, one refused, one still going up), a file dragged over the conversation, the image
  // opened whole, the deleted one's placeholder, and a live session's conversation with its print.
  images: {
    scene: 'images',
    desktop: true,
    async run({ open, measure, capture, sleep, page }) {
      await open('#manager');
      await sleep(1500);
      // The upload of "sending.png" never ends, so its chip stays as it is while going up.
      await page.eval(`(() => {
        const send = window.fetch;
        window.fetch = (url, init) => init?.body?.name === 'sending.png' ? new Promise(() => {}) : send(url, init);
      })()`);
      const paste = (name, real) => page.eval(`(async () => {
        const bytes = ${real} ? await (await fetch(document.querySelector('a.msg-image img').src)).blob() : new Blob(['not an image']);
        const data = new DataTransfer();
        data.items.add(new File([bytes], ${JSON.stringify(name)}, { type: 'image/png' }));
        document.querySelector('#message').dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      })()`);
      await paste('print.png', true);
      await sleep(800);
      await paste('notes.png', false);
      await sleep(800);
      await paste('sending.png', true);
      await sleep(800);
      await page.eval("document.querySelector('#message').value = 'E este outro aviso, também é do frete?'");
      await page.eval("document.querySelector('#manager-form').scrollIntoView({ block: 'end' })");
      await sleep(300);
      const compose = (await measure({})).small;
      await capture('images-compose');
      // A file dragged over the conversation, not dropped yet.
      await page.eval(`(() => {
        const data = new DataTransfer();
        data.items.add(new File(['x'], 'print.png', { type: 'image/png' }));
        document.querySelector('#manager-form').dispatchEvent(new DragEvent('dragover', { dataTransfer: data, bubbles: true, cancelable: true }));
      })()`);
      await sleep(300);
      await capture('images-drop');
      await page.eval("document.querySelector('#manager-form').dispatchEvent(new DragEvent('dragleave', { bubbles: true }))");
      // The image opened whole in the app's viewer (before it had one, a new tab: not captured).
      let viewer = false;
      if (await page.eval("!!document.querySelector('.button.attach svg')")) {
        await page.eval("document.querySelector('a.msg-image img').click()");
        await sleep(600);
        viewer = await page.eval("document.querySelector('#viewer').open");
        await capture('images-viewer');
        await page.eval("document.querySelector('#viewer').close()");
      }
      await page.eval("document.querySelector('.msg-image.gone, .msg-image')?.scrollIntoView({ block: 'center' })");
      await sleep(300);
      await capture('images-gone');
      await open('#session/pesquisa-embalagens');
      await sleep(1500);
      await page.eval("document.querySelector('#live-text').scrollIntoView({ block: 'end' })");
      await sleep(300);
      const live = (await measure({})).small;
      await capture('images-session');
      const chips = await page.eval("[...document.querySelectorAll('#manager-form .image-chip')].map(c => c.className)").catch(() => null);
      return { viewer, chips, small: [...new Set([...compose, ...live])] };
    },
  },
  // A project's conversation with the agent in charge, pinned at the top of its Live tab (the old In charge tab's address).
  'project-charge': {
    scene: 'none',
    async run(ctx) {
      const { open, tap, type, measure, capture, sleep, page } = ctx;
      await open('#project/loja/charge');
      await sleep(1200);
      await page.eval("document.querySelector('#live-text').scrollIntoView({ block: 'end' })"); // the owner scrolls down to the conversation
      await sleep(300);
      const before = await placeOf(page, '#live-text');
      await tap('#live-text');
      await type(['Coloque o cupom de primeira compra antes das fotos.']);
      await sleep(1500);
      const typed = await measure({ field: '#live-text', send: '#live-send' });
      await capture('project-charge');
      return { typed, closed: await closeKeyboard(ctx, { field: '#live-text', before, shot: 'project-charge-closed' }) };
    },
  },
  // The projects scene (seedProjects): one made-up project in each state a tab shows. The title bar with its project
  // tabs (on a phone, the strip scrolled to its middle and its end too; with an older app, its project switcher
  // unfolded), then each section and one project's page, from the top.
  // Energy saving: each of its states, made up in the page (the temporary Chiefmate never reads nor touches Windows), with
  // the title bar's fit measured in each. On the computer the app opens at its own address, as the owner's.
  energy: {
    scene: 'projects',
    desktop: true,
    async run({ open, tap, measure, capture, sleep, page, server, model }) {
      const out = {};
      const { send } = page;
      const home = page.phone.desktop ? `http://localhost:${server.port}/#operations` : '#operations';
      await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
        const real = window.fetch;
        const get = () => JSON.parse(sessionStorage.getItem('energy') || 'null');
        window.fetch = async (route, options) => {
          if (String(route) === '/api/energy') return new Response(JSON.stringify(get()), { status: 200, headers: { 'content-type': 'application/json' } });
          if (String(route).startsWith('/api/state')) {
            const r = await real(route, { ...options, headers: {} });
            // away: the away mode that comes on with energy saving (src/energy.mjs), made up with it
            const e = get();
            return r.ok ? new Response(JSON.stringify({ ...(await r.json()), energy: e, ...(e?.away ? { away: e.away } : {}) }), { status: 200, headers: { 'content-type': 'application/json' } }) : r;
          }
          return real(route, options);
        };
      })()` });
      const iso = ms => new Date(Date.now() + ms).toISOString();
      const atHour = (days, hour, minute) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return d.toISOString(); };
      const base = {
        enabled: true, hours: '', restart: { on: true, possible: true, why: null }, problems: [], countdownUntil: null, holding: false, changes: [],
        last: { sleptAt: atHour(-1, 1, 10), wokeAt: atHour(-1, 5, 55), wakeAt: atHour(-1, 5, 55), by: 'alarm', restarted: true },
        now: { action: 'wait', blockers: [], next: { at: atHour(1, 6, 0), what: 'a missão Leitura da manhã' }, napAt: null, wakeAt: null, willRestart: false, restartWhy: null },
      };
      const block = (id, text) => ({ id, text });
      const planned = { ...base, hours: '23:00-07:00', now: { ...base.now, blockers: [block('hours', 'Está fora do horário que você escolheu (23:00-07:00).')], napAt: atHour(0, 23, 0), wakeAt: atHour(1, 5, 55), willRestart: true } };
      const states = {
        off: { ...base, enabled: false, last: null, now: { ...base.now, next: null, blockers: [block('off', 'A economia de energia está desligada.')] } },
        waiting: { ...base, away: { since: iso(-40 * 60_000), held: 2, by: 'energy' }, now: { ...base.now, blockers: [block('run', 'A equipe está trabalhando.'), block('turn', 'Uma sessão ao vivo está respondendo.'), block('input', 'O teclado ou o mouse foi usado nos últimos 10 minutos.')] } },
        'next-nap': planned,
        countdown: { ...base, holding: true, countdownUntil: iso(3600_000), now: { ...planned.now, action: 'nap', blockers: [] } },
        problem: {
          ...base, restart: { on: true, possible: false, why: 'x' }, problems: [{ id: 'wake_timers', text: 'O Windows não deixa alarmes acordarem o computador.', fix: 'No Windows: Painel de Controle, Opções de Energia, Alterar configurações do plano, Alterar configurações de energia avançadas, Suspender, Permitir temporizadores de ativação: Habilitar.' }],
          now: { ...base.now, blockers: [block('wake_timers', 'O Windows não deixa alarmes acordarem o computador.')] },
        },
      };
      const set = async (name, hash = home) => {
        if (states[name].countdownUntil) states[name].countdownUntil = iso(47_000);
        await page.eval(`sessionStorage.setItem('energy', ${JSON.stringify(JSON.stringify(states[name]))})`);
        await open(hash);
      };
      await open(home);
      await page.eval("window.__errors = []; addEventListener('error', e => __errors.push(e.message))");
      for (const name of Object.keys(states)) {
        await set(name);
        const bar = await page.eval(`(() => {
          const right = document.querySelector('.titlebar-right');
          const boxes = [...right.children].filter(x => x.getClientRects().length).map(x => { const r = x.getBoundingClientRect(); return [x.id, Math.round(r.left), Math.round(r.right), Math.round(r.width) + 'x' + Math.round(r.height)]; });
          return { wide: document.documentElement.scrollWidth - innerWidth, titlebar: Math.round(document.querySelector('.titlebar').getBoundingClientRect().height), focus: Math.round(document.querySelector('#focus').getBoundingClientRect().width), boxes };
        })()`);
        if (name === 'countdown') {
          await capture('energy-notice-operations');
          await set(name, page.phone.desktop ? `http://localhost:${server.port}/#manager` : '#manager');
          await capture('energy-notice-conversation');
        } else if (['next-nap', 'off'].includes(name)) await capture(`energy-bar-${name}`);
        await tap('#energy');
        await sleep(700);
        if (name === 'countdown') await page.eval("document.activeElement?.blur()");
        const panel = await page.eval(`(() => { const d = document.querySelector('#energy-dialog'); return { open: d.open, over: d.scrollWidth - d.clientWidth, height: Math.round(d.getBoundingClientRect().height), scrolls: d.scrollHeight - d.clientHeight }; })()`);
        await capture(`energy-${name}`);
        const small = (await measure({})).small;
        if (panel.scrolls > 4) {
          await page.eval("document.querySelector('#energy-dialog').scrollTop = 9999");
          await sleep(300);
          await capture(`energy-${name}-end`);
        }
        out[name] = { bar, panel, small: small.filter(s => /energy|summary/.test(s)) };
      }
      return { model, ...out };
    },
  },
  // The manager's page and the larger portraits (the action scene: two calls waiting for the owner, a run at work): the
  // conversation with the call bar open, In progress, the manager's page and each of its tabs, a project and the crew.
  // With an older app (--app-from), "#manager-page" is the Conversation: the same captures show what there was before.
  'manager-page': {
    scene: 'action',
    desktop: true,
    async run(ctx) {
      const { measure, capture, sleep, page, afterReading } = ctx;
      // made up in the page: Claude Code found, the manager answering, the generalist at work (a run going on) and the designer waiting
      if (!page.madeUp) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
        const real = window.fetch;
        const status = { generalist: 'working', designer: 'waiting' };
        window.fetch = async (route, options) => {
          const r = await real(route, options);
          if (!String(route).startsWith('/api/state') || !r.ok) return r;
          const d = await r.json();
          d.ai = { ...d.ai, claude: { found: true, version: '2.1.0' }, account: { ...d.ai?.account, status: 'allowed' } };
          d.manager = { ...d.manager, responding: true, since: new Date(Date.now() - 40000).toISOString() };
          for (const a of [...(d.crew ?? []), ...(d.teams ?? []).flatMap(x => x.members ?? [])]) a.status = status[a.id] ?? 'idle';
          // the generalist's run going on in the manual (it has no process here): the Running now card in In progress
          const started = new Date(Date.now() - 28 * 60000).toISOString(), title = 'Páginas de troca do manual';
          if (!(d.running ?? []).some(r => r.id === 'manual-trocas')) d.running = [...(d.running ?? []), {
            id: 'manual-trocas', kind: 'task', project: 'manual', title, summary: title, status: 'running', origin: 'app', branch: 'chiefmate/manual-trocas', created: started, started,
            steps: [{ agent: 'generalist', status: 'running', instruction: title, started }], step: 1, agent: 'generalist', stepStarted: started, context: null, actions: [],
            doing: 'Revendo os links das páginas de troca', pastLimits: null, speech: null,
          }];
          return new Response(JSON.stringify(d), { status: 200, headers: { 'content-type': 'application/json' } });
        };
      })()` });
      const out = {};
      const shot = async (name, hash, at = null) => {
        await openAs(ctx, hash, { folds: { calls: false, top: false, queue: true } });
        await afterReading();
        if (at) await page.eval(`document.querySelector(${JSON.stringify(at)})?.scrollIntoView({ block: 'start' })`);
        await sleep(900); // the portraits' passage to their state
        const seen = await page.eval(`({
          wide: document.documentElement.scrollWidth - innerWidth,
          view: document.querySelector('.view.active')?.id,
          strip: document.querySelector('#pstrip-manager')?.getAttribute('aria-label') ?? null,
          faces: [...document.querySelectorAll('.view.active svg.face, .alerts svg.face')].filter(x => x.getClientRects().length).map(x => Math.round(x.getBoundingClientRect().width)),
        })`);
        out[name] = { ...seen, small: (await measure({})).small };
        await capture(name);
      };
      await shot('conversation', '#manager');
      await shot('operations', '#operations');
      await shot('operations-live', '#operations', '#view-operations .panel.live'); // Running now: the agent at work, under the call bar
      await shot('manager-page', '#manager-page');
      for (const tab of ['decided', 'needs', 'queue', 'usage']) await shot(`manager-${tab}`, `#manager-page/${tab}`);
      await shot('project', '#project/loja');
      await shot('crew', '#crew', '#teams');
      return out;
    },
  },
  'project-tabs': {
    scene: 'projects',
    desktop: true,
    /** More's list (with an app that has it): opened, kept open by a reading of the app, closed by Esc and by a tap outside. */
    async more({ page, tap, measure, capture, sleep, afterReading, visible }) {
      if (!(await visible('#pstrip-more-button'))) return null;
      const now = () => page.eval(`(() => {
        const list = document.querySelector('#pstrip-list');
        const button = document.querySelector('#pstrip-more-button');
        const r = list.getBoundingClientRect();
        const rows = [...list.querySelectorAll('.pmore-row')];
        const row = rows[0]?.getBoundingClientRect();
        const top = row && document.elementFromPoint(row.left + 20, row.top + row.height / 2);
        return {
          open: !list.hidden, said: button.getAttribute('aria-expanded'), focus: document.activeElement === button, rows: rows.map(x => x.innerText.replace(/\\s+/g, ' ').trim()),
          seen: list.hidden || (r.left >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight && rows.length > 0 && list.contains(top)),
          low: rows.map(x => x.getBoundingClientRect().height).filter(h => h && h < 44),
        };
      })()`);
      const key = async k => { for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: { Escape: 27, Enter: 13 }[k], ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}) }); await sleep(200); };
      const problems = [];
      const must = (ok, what) => ok || problems.push(what);
      await tap('#pstrip-more-button');
      await sleep(300);
      const opened = await now();
      must(opened.open && opened.said === 'true' && opened.seen && !opened.low.length, `not open, cut, covered or under 44 px: ${JSON.stringify(opened)}`);
      const { small } = await measure({});
      await capture('more-open');
      await afterReading();
      await sleep(3000);
      must((await now()).open, 'a reading of the app closed the list');
      await key('Escape');
      const closed = await now();
      must(!closed.open && closed.said === 'false' && closed.focus, `Esc did not close it, or lost the focus: ${JSON.stringify(closed)}`);
      await key('Enter');
      must((await now()).open, 'Enter on its button did not open it');
      await tap('.view.active h1');
      await sleep(300);
      must(!(await now()).open, 'a tap outside did not close it');
      return { rows: opened.rows, small, problems };
    },
    /** While the owner reaches (the pointer over the tabs, More open, the keyboard on a row), nothing moves; then all is of now. */
    async still({ page, open, sleep, afterReading, variant, visible }) {
      if (!(await visible('#pstrip-more-button'))) return null;
      const look = () => page.eval(`({
        tabs: [...document.querySelectorAll('#pstrip-tabs .ptab')].map(x => x.dataset.tabProject), rows: [...document.querySelectorAll('#pstrip-list [data-tab-project]')].map(x => x.dataset.tabProject),
        open: !document.querySelector('#pstrip-list').hidden, on: document.activeElement?.dataset.tabProject ?? document.activeElement?.id,
      })`);
      const problems = [];
      const must = (ok, what, seen) => ok || problems.push(`${what}: ${JSON.stringify(seen)}`);
      const before = await look();
      await page.eval(`document.querySelector('#pstrip-more-button').click(); document.querySelectorAll('#pstrip-list .pmore-row')[2].focus(); window.__reach = setInterval(() => document.querySelector('#project-strip').dispatchEvent(new PointerEvent('pointermove')), 500)`);
      const on = (await look()).on;
      await variant('swap');
      await afterReading();
      const held = await look();
      must(before.tabs.every((id, i) => held.tabs[i] === id), 'a tab moved', [before.tabs, held.tabs]);
      must(String(held.rows) === String(before.rows) && held.open && held.on === on, 'a row moved, or the list or the focus was lost', [before, held]);
      await page.eval(`clearInterval(window.__reach); document.activeElement.blur(); document.querySelector('#pstrip-more-button').click()`);
      await sleep(5000);
      await afterReading();
      const after = await look();
      must(after.tabs[0] === 'agenda' || after.tabs[0] === 'mobile', 'the order is not of now', after);
      must(after.tabs.includes('agenda') && !after.rows.includes('agenda'), 'the session with activity has no tab', after);
      await variant(null);
      await open('#operations');
      return problems;
    },
    async run(ctx) {
      const { open, measure, capture, sleep, page, afterReading, variant } = ctx;
      const small = [];
      const shot = async (name, hash, at = null) => {
        await open(hash);
        await afterReading();
        if (at) await page.eval(`document.querySelector(${JSON.stringify(at)})?.scrollIntoView({ block: 'start' })`);
        await sleep(400);
        small.push(...(await measure({})).small);
        await capture(name);
      };
      await open('#operations');
      await afterReading();
      const more = await this.more(ctx);
      const still = await this.still(ctx);
      // the switcher unfolded as a list (a select's own menu is not drawn in a capture)
      const switcher = await page.eval(`(() => {
        const s = document.querySelector('#project-jump');
        if (!s || !s.getClientRects().length) return null;
        s.size = Math.min(s.options.length, 9);
        Object.assign(s.style, { height: 'auto', position: 'absolute', top: '4px', zIndex: '50' });
        return [...s.options].map(o => o.textContent.trim());
      })()`);
      await sleep(300);
      small.push(...(await measure({})).small);
      await capture('titlebar');
      // a strip wider than the screen: its middle and its end, so every tab is seen
      const scroll = `document.querySelector('.pstrip-tabs')`;
      const wide = await page.eval(`(() => { const s = ${scroll}; return s ? s.scrollWidth - s.clientWidth : 0; })()`);
      if (wide > 40) {
        for (const [name, share] of [['tabs-middle', 0.5], ['tabs-end', 1]]) {
          await page.eval(`${scroll}.scrollLeft = ${Math.round(wide * share)}`);
          await sleep(300);
          await capture(name);
        }
        await page.eval(`${scroll}.scrollLeft = 0`);
      }
      await shot('conversation', '#manager');
      await shot('decisions', '#decisions');
      await shot('operations', '#operations');
      await shot('planning', '#planning');
      await shot('projects', '#projects');
      await shot('project', '#project/site');
      // a project out of the strip, on screen: its tab is there
      await shot('project-idle', '#project/agenda');
      if (more) {
        small.push(...more.small);
        const whole = await page.eval(`(() => { const x = document.querySelector('#pstrip-tabs [data-tab-project="agenda"][aria-current]'); if (!x) return 'no tab'; const r = x.getBoundingClientRect(), b = x.parentElement.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1 ? '' : 'its tab is cut'; })()`);
        if (whole) more.problems.push(`the project on screen: ${whole}`);
      }
      const tabs = await page.eval(`[...document.querySelectorAll('#project-strip .ptab')].map(x => x.getAttribute('aria-label'))`);
      // a project with only a board item; an urgent call; nothing active, More closed and open
      await shot('project-board', '#project/portal');
      await variant('urgent');
      await shot('urgent', '#operations');
      await variant('calm');
      await shot('calm', '#manager');
      if (more) {
        await page.eval(`document.querySelector('#pstrip-more-button').click()`);
        await sleep(300);
        await capture('calm-more');
      }
      await variant(null);
      return { switcher, more: more && { rows: more.rows, problems: [...more.problems, ...(still ?? [])] }, tabs, small: [...new Set(small)] };
    },
  },
  // The projects scene's section (project_sections, seed.mjs: "Casa e lazer"), wherever the app lists projects side by
  // side: the tabs (on a phone, the strip scrolled to its end too), More's list, the tabs when a project of the section
  // needs the owner (a question of the manager's), the Focus panel (on a phone, its line, then open) and its "Focus on…"
  // choice, the Projects section, the Crew's org charts (whole, then where the section starts) and Planning's project
  // filter (unfolded as a list: a select's own menu is not drawn in a capture). On an older app (--app-from), the same
  // places as they were.
  sections: {
    scene: 'projects',
    desktop: true,
    async run({ open, tap, measure, capture, sleep, page, afterReading, variant }) {
      const small = [];
      const seen = {};
      const phone = !page.phone.desktop;
      const { width, height } = page.phone;
      const tall = h => page.send('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 1, mobile: phone, screenWidth: width, screenHeight: h });
      // what the strip and More show, in order: a section's name, a tab or a row
      const strip = () => page.eval(`[...document.querySelectorAll('#pstrip-tabs > *, #pstrip-list > li')].map(x => x.matches('.ptab, li:has(.pmore-row)') ? (x.dataset.tabProject ?? x.querySelector('[data-tab-project]')?.dataset.tabProject ?? 'all') : x.textContent.trim() ? '[' + x.textContent.trim() + ']' : '|')`);
      const sideways = () => page.eval('document.documentElement.scrollWidth - innerWidth');
      const shot = async (name, at = null) => {
        if (at) await page.eval(`document.querySelector(${JSON.stringify(at)})?.scrollIntoView({ block: 'start' })`);
        await sleep(400);
        small.push(...(await measure({})).small);
        seen[name] = { sideways: await sideways() };
        await capture(name);
      };
      // a block whole: the screen made as tall as it needs (at most 2400 px), then back
      const whole = async (name, at) => {
        const need = await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(at)}); if (!e) return 0; e.scrollIntoView({ block: 'start' }); return Math.ceil(e.getBoundingClientRect().height); })()`);
        if (need > height - 120) {
          page.phone = { ...page.phone, height: Math.min(need + 160, 2400) };
          await tall(page.phone.height);
          await page.eval("window.visualViewport?.dispatchEvent(new Event('resize'))"); // the app fits the new height now
          await sleep(500);
        }
        await shot(name, at);
        if (page.phone.height !== height) {
          page.phone = { ...page.phone, height };
          await tall(height);
          await sleep(300);
        }
      };
      await open('#operations');
      await afterReading();
      await shot('tabs');
      seen.tabs.order = await strip();
      const wide = await page.eval(`(() => { const s = document.querySelector('.pstrip-tabs'); return s ? s.scrollWidth - s.clientWidth : 0; })()`);
      if (wide > 40) {
        await page.eval(`document.querySelector('.pstrip-tabs').scrollLeft = ${wide}`);
        await shot('tabs-end');
        await page.eval(`document.querySelector('.pstrip-tabs').scrollLeft = 0`);
      }
      if (await page.eval("!!document.querySelector('#pstrip-more-button') && !document.querySelector('#pstrip-more').hidden")) {
        await tap('#pstrip-more-button');
        await sleep(300);
        seen.more = { order: await strip() };
        await shot('more');
        const end = await page.eval("(() => { const l = document.querySelector('#pstrip-list'); const more = l.scrollHeight - l.clientHeight; l.scrollTop = more; return more; })()");
        if (end > 20) await shot('more-end');
        await page.eval("document.querySelector('#pstrip-more-button').click()");
      }
      // the Focus panel: on a phone its line first, then open
      await open('#operations');
      await afterReading();
      if (phone && (await page.eval("!!document.querySelector('[data-fold=\"steer\"]')"))) {
        await shot('focus-line', '#steer');
        await tap('[data-fold="steer"]');
        await sleep(300);
      }
      await whole('focus', '#steer');
      await page.eval("document.querySelector('[data-steer-mode=\"focus\"]')?.click()");
      await sleep(400);
      await whole('focus-pick', '#steer');
      await page.eval("document.querySelector('[data-steer-cancel]')?.click()");
      await open('#projects');
      await afterReading();
      await whole('projects', '#computer');
      await open('#crew');
      await afterReading();
      await whole('crew', '#teams');
      // the org charts are tall: where the section starts (on an older app, the first chart of its projects), mid-screen
      await page.eval(`(document.querySelector('#teams .area-head') ?? document.querySelector('#teams [data-fold="crew:horta"], #teams .team:has(a[href="#project/horta"])'))?.scrollIntoView({ block: 'center' })`);
      await shot('crew-area');
      await open('#planning');
      await afterReading();
      seen.filter = await page.eval(`(() => {
        const s = document.querySelector('[data-plan-filter="project"]');
        if (!s) return null;
        s.size = Math.min(s.options.length + s.querySelectorAll('optgroup').length, 16);
        Object.assign(s.style, { height: 'auto' });
        return [...s.children].map(x => x.tagName === 'OPTGROUP' ? { group: x.label, options: [...x.children].map(o => o.textContent.trim()) } : x.textContent.trim());
      })()`);
      await shot('planning', '#planning-filters');
      // a project of the section needs the owner: where its tab is
      await variant('section-needs');
      await open('#operations');
      await afterReading();
      await shot('needs');
      seen.needs.order = await strip();
      await variant(null);
      return { seen, small: [...new Set(small)] };
    },
  },
};
