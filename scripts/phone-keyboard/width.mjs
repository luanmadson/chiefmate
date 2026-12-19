// Nothing scrolls sideways on the phone: what looks for it on a screen, the few blocks that may (with the reason), and
// the flow that walks the whole app on the "wide" scene's demanding data (seed-wide.mjs).
// Used by the flows `width` and `audit` (flows.mjs) and by scripts/phone-width.test.mjs.

/** The only blocks that may scroll sideways, each inside itself and never moving the page. [selector, why] */
export const ALLOWED = [
  ['.pstrip-tabs', 'the strip of projects: one line at the top of every page, as many tabs as projects'],
  ['.doc-table', "a document's table in the viewer: many columns, each too narrow to read if squeezed into the screen"],
  ['.viewer-table', "a spreadsheet's rows in the viewer: columns stay aligned under their headers"],
];

/**
 * In the page: every block that scrolls sideways (the page, or a block inside itself, whether "auto" was asked for or
 * came with overflow-y), what runs off the screen, text cut with no sign of it, and an allowed block that would pull the
 * page along. [{ what, block, by }]
 */
const look = allowed => {
  const name = x => (x.id ? `#${x.id}` : x.tagName.toLowerCase() + (typeof x.className === 'string' && x.className.trim() ? `.${x.className.trim().split(/\s+/).join('.')}` : ''));
  const path = x => { const parent = x.parentElement?.closest('[id]'); return (x.id || !parent ? '' : `#${parent.id} `) + name(x); };
  const said = x => (x ? `${path(x)} "${(x.value ?? x.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)}"` : '');
  const may = x => x.closest(allowed || 'no-such-tag');
  const found = [];
  const add = (what, x, by = null) => found.push({ what, block: path(x), by: said(by) });
  const inside = document.documentElement;
  for (const x of [inside, document.body]) if (x.scrollWidth > inside.clientWidth + 1) add('the page scrolls', x);
  const roots = '.app, .app *, dialog[open], dialog[open] *, #agent-panel:not([hidden]), #agent-panel:not([hidden]) *, #toast, #undo-bar:not([hidden]), #undo-bar:not([hidden]) *, #energy-notice:not([hidden])';
  // the widest thing inside a block, what makes it scroll
  const widest = box => {
    const right = box.getBoundingClientRect().left + box.clientLeft + box.clientWidth;
    let most = null, far = right + 1;
    for (const y of box.querySelectorAll('*')) {
      const r = y.getBoundingClientRect();
      if ((() => { for (let p = y.parentElement; p && p !== box; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true; return false; })()) continue; // held by a block of its own
      if (r.width && r.right > far) [most, far] = [y, r.right];
    }
    return most ?? box;
  };
  for (const x of document.querySelectorAll(roots)) {
    if (x.closest('svg') && x.tagName !== 'svg') continue;
    const r = x.getBoundingClientRect();
    if (!r.width || !r.height || x.matches('input, select, option')) continue; // a one-line field shows part of its text
    const s = getComputedStyle(x);
    if (s.visibility === 'hidden') continue;
    const over = x.scrollWidth - x.clientWidth;
    const scrolls = ['auto', 'scroll'].includes(s.overflowX) && over > 1;
    if (scrolls && !may(x)) add(`scrolls ${over} px inside itself`, x, widest(x));
    if (scrolls && may(x) && s.overscrollBehaviorX === 'auto') add('an allowed block that moves the page at its end (overscroll-behavior-x)', x);
    if (over > 1 && ['hidden', 'clip'].includes(s.overflowX) && s.clipPath === 'none' && s.textOverflow !== 'ellipsis' && s.webkitLineClamp === 'none' && x.textContent.trim() && r.width > 2 && !x.querySelector('svg.face') && !may(x)) {
      const by = widest(x);
      if (by === x || (by.textContent.trim() && getComputedStyle(by).textOverflow !== 'ellipsis')) add(`cuts ${over} px of its text`, x, by);
    }
    // centered text cut on its left too (which scrollWidth doesn't count)
    if (['hidden', 'clip'].includes(s.overflowX) && s.textOverflow !== 'ellipsis' && r.width > 2 && !may(x)) {
      const by = [...x.children].find(y => y.textContent.trim() && getComputedStyle(y).position !== 'absolute' && y.getClientRects().length && y.getBoundingClientRect().left < r.left - 1);
      if (by) add(`cuts ${Math.round(r.left - by.getBoundingClientRect().left)} px of its text on the left`, x, by);
    }
    // a word a line is readable, a letter a line is not: a text squeezed into a sliver
    const own = [...x.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
    if (own.length > 11 && parseFloat(s.fontSize) > 0 && r.width < 40 && r.height > 5 * parseFloat(s.fontSize) && s.writingMode === 'horizontal-tb') add(`squeezed into ${Math.round(r.width)} px`, x);
    // off the screen, unless an allowed block's scroll (checked by itself) or a clipped one holds it
    const holder = (() => { for (let p = x.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible' && p !== document.body && p !== inside) return p; return null; })();
    const limit = holder && (may(holder) || getComputedStyle(holder).overflowX !== 'visible') ? Infinity : inside.clientWidth;
    // off the left edge of the screen or of its box: nothing scrolls there, so it can't be read at all
    const edge = holder ? holder.getBoundingClientRect().left : 0;
    if ((own || x.matches('button')) && r.left < edge - 1 && r.right > edge && !may(x) && s.clipPath === 'none' && r.width > 2 && s.position !== 'absolute') add(`runs ${Math.round(edge - r.left)} px off the left`, x);
    if (r.right > limit + 1) add(`runs ${Math.round(r.right - inside.clientWidth)} px off the screen`, x);
  }
  // the same block, once; a block inside another that scrolls for the same reason stays listed
  return [...new Map(found.map(f => [f.what.replace(/\d+/g, '') + f.block, f])).values()];
};
export const sideways = page => page.eval(`(${look})(${JSON.stringify(ALLOWED.map(a => a[0]).join(', '))})`);

const LONG = 'D:/projetos/loja-virtual/aplicacao/componentes/checkout/CalculadoraDeFretePorRegiao.test.tsx https://example.com/painel/transportadora/regioes?origem=curitiba&destino=porto-alegre AtualizacaoAutomaticaDoCatalogoDeProdutosComSincronizacaoDoEstoqueEntreLojas';

// Opens what is folded on the screen: details, notices, calls, lists, process rows.
const OPEN_ALL = `(async () => {
  const roots = [...document.querySelectorAll('.view.active, #alerts, dialog[open], #agent-panel:not([hidden])')];
  const all = s => roots.flatMap(r => [...r.querySelectorAll(s)]).filter(x => x.getClientRects().length);
  for (const d of all('details:not([open])')) d.open = true;
  for (const key of ['tr[data-expand]:not(.selected)', '[data-attn-more]', '[data-calls-more]', '[data-call-more]', 'button[aria-expanded="false"]']) {
    for (const b of all(key)) if (b.isConnected && !b.disabled && !b.matches('[data-call-answer], .mic') && !(b.getAttribute('aria-expanded') === 'true')) b.click();
  }
  for (const f of all('textarea, input[type=text], input:not([type]), input[type=search]')) if (!f.value && !f.readOnly && !f.matches('[type=search], [list], #strong-word')) { f.value = ${JSON.stringify(LONG)}; f.dispatchEvent(new Event('input', { bubbles: true })); }
  await new Promise(ok => setTimeout(ok, 350));
  for (const d of all('details:not([open])')) d.open = true;
  await new Promise(ok => setTimeout(ok, 150));
})()`;
// A dialog whose text comes from what is being done, opened with long texts in its places.
const openDialog = id => `(() => {
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  const d = document.querySelector('#${id}');
  for (const x of d.querySelectorAll('.label[id], p[id], code[id], span[id], button[id]')) if (!x.children.length && (!x.textContent.trim() || x.matches('p, code'))) { x.hidden = false; x.textContent = ${JSON.stringify(LONG)}; }
  for (const x of d.querySelectorAll('ul[id]')) x.innerHTML = '<li>${LONG}</li>';
  d.showModal();
})()`;
const click = selector => `(() => { const x = document.querySelector(${JSON.stringify(selector)}); x?.click(); return !!x; })()`;

// Clicks the first shown element of "selector" whose text says "words", once the page has it (a list still loading).
const CLICK_WHEN = (selector, words = '') => `(() => {
  let tries = 0;
  const go = () => {
    const x = [...document.querySelectorAll(${JSON.stringify(selector)})].find(x => x.getClientRects().length && x.textContent.includes(${JSON.stringify(words)}));
    if (x) x.click();
    else if (++tries < 30) setTimeout(go, 200);
  };
  go();
})()`;
// The made-up changes to the instructions opened by their address (INSTRUCTION_IDS of seed-instructions.mjs).
const CHANGE = { shop: '#instructions/3d4e5f60', writer: '#instructions/2c3d4e5f' };

// The same, without the calls and the notices above the screen (what a capture of the screen itself needs).
const OPEN_VIEW = OPEN_ALL.replace('#alerts, ', '');

/**
 * The screens, in order: name, where (hash), what must be on it (has), what to do there first (act), what is opened by
 * hand instead of all at once (whole: false). phone: this phone's choices (folds, focus), with a fresh load.
 */
export const SCREENS = [
  { name: 'conversation', hash: '#manager', has: '#chat .msg', act: "const f = document.querySelector('#message'); f.value = LONG; f.dispatchEvent(new Event('input', { bubbles: true }))" },
  { name: 'conversation, its blocks folded', hash: '#manager', phone: { folds: { top: true, queue: true, calls: true } }, has: '.call-line' },
  { name: 'conversation, its blocks open', hash: '#manager', phone: { folds: { top: false, queue: false, calls: false } }, has: '.call-bar .call' },
  { name: 'conversation, focus mode', hash: '#manager', phone: { focus: true }, has: '[data-focus-leave]' },
  // Replying to a message (ui/reply.js): the band above the box with the last message, and the replies sent with their quotes
  { name: 'conversation, replying to a message', hash: '#manager', act: "[...document.querySelectorAll('#chat [data-msg-reply]')].at(-1).click()", has: '#manager-quote:not([hidden])' },
  { name: 'calls, answering', hash: '#operations', phone: { folds: { calls: false } }, act: "for (const b of [...document.querySelectorAll('.call-bar [data-call-answer]')].slice(-1)) b.click()", has: '.call-bar .call-answer' },
  { name: 'new conversation', hash: '#manager', phone: {}, act: "document.querySelector('#new-conversation').click()", has: '#confirm[open]' },
  { name: 'suggestions of a first message', hash: '#manager', phone: {}, act: "document.querySelector('#suggestions').classList.remove('started')", has: '#suggestions .suggestion' },
  { name: 'connection lost', hash: '#manager', phone: {}, act: "window.fetch = () => Promise.reject(new Error('offline'))", has: '.statusbar.offline' },
  { name: 'sleep countdown', hash: '#operations', phone: {}, act: "const x = document.querySelector('#energy-notice'); x.hidden = false; x.textContent = LONG", has: '#energy-notice:not([hidden])' },
  { name: 'activity, all projects', hash: '#projects', act: click('#phone-now'), has: '#project-activity[open] .activity-group' },
  { name: 'activity, one project', hash: '#project/loja', act: click('#project-status [data-activity]'), has: '#project-activity[open] .watch-entry' },
  { name: 'project, live, conversation details', hash: '#project/loja/live/loja-frete', act: click('#live-head [data-live-options]'), has: '#live-options[open] .live-title' },
  { name: 'phone controls', hash: '#operations', phone: {}, act: click('#phone-controls'), has: '#quick-controls #energy' },
  { name: 'project sections', hash: '#project/loja', act: click('#project-tabs .tab-menu summary'), has: '#project-tabs .menu-item' },
  { name: 'notices', hash: '#operations', act: "document.querySelector('#op-notices details').open = true", has: '#op-attention .attn, #op-notices .attn, #op-notices .attn-archived' },
  { name: 'system', hash: '#system', has: '#system-accounts .acct' },
  { name: 'settings', hash: '#system', act: "document.querySelector('.preferences').open = true", has: '#bases .base-option' },
  { name: 'project instructions', hash: '#rules', has: '#rules-view > *' },
  { name: 'message boxes', hash: '#channel', has: '#channel-body > *' },
  { name: 'matter', hash: '#matter/loja/Orders', has: '#matter-head h1' },
  { name: 'task', hash: '#task/1', has: '#task-head h1' },
  { name: 'project, conversation', hash: '#project/loja/talk', has: '#project-form' },
  { name: 'project, missions', hash: '#project/loja/missions', has: '#project-missions .row' },
  { name: 'project, functions', hash: '#project/loja/team', has: '#project-team .row' },
  { name: 'decisions', hash: '#decisions', has: '#view-decisions .decision' },
  // the manager's page (its tab in the project strip): its conversation, then each of its tabs
  { name: "manager's page", hash: '#manager-page', has: '#mpage-talk #chat .msg' },
  { name: "manager's page, decided by itself", hash: '#manager-page/decided', has: '#mpage-decided > *' },
  { name: "manager's page, needs you", hash: '#manager-page/needs', has: '#mpage-needs .decision' },
  { name: "manager's page, queue", hash: '#manager-page/queue', has: '#mpage-queue .queue-place' },
  { name: "manager's page, accounts and usage", hash: '#manager-page/usage', has: '#mpage-usage #usage .panel' },
  { name: 'in progress', hash: '#operations', has: '#op-queue .queue-place' },
  { name: 'projects', hash: '#projects', has: '#view-projects .view-header' },
  // A project's processes (their old place: its At a glance), opened from its address or the Memory on its status line
  { name: "projects, one project's processes", hash: '#projects/loja', has: '#computer tr.selected[data-expand="loja"]' },
  { name: 'deliveries', hash: '#deliveries', has: '#deliveries-view .delivery' },
  // the Instructions tab of Deliveries (ui/instructions.js): the list, a change open in marked lines, its reason written
  { name: 'instructions', hash: '#instructions', has: '#instructions-view .instr-row' },
  { name: 'instructions, a change open', hash: CHANGE.shop, has: '#instructions-view .instr-detail .il.add' },
  { name: 'instructions, saying why', hash: CHANGE.writer, act: CLICK_WHEN('#instructions-view [data-instr-note-open]'), has: '#instructions-view [data-instr-reason]' },
  { name: 'planning', hash: '#planning', has: '#view-planning .plan-row' },
  // A long hint in one line, the rest on a tap of its "?" (ui/help.js)
  { name: 'planning, its help open', hash: '#planning', act: "const d = document.querySelector('#view-planning .view-header .help'); if (!d.open) d.querySelector('summary').click()", has: '#view-planning .view-header .help[open] .help-more' },
  { name: 'radar', hash: '#radar', has: '#view-radar .radar-card' },
  { name: 'missions', hash: '#missions', act: "document.querySelector('#missions .mission-group').open = true", has: '#missions .mission-summary' },
  // The archive of the projects set aside (ui/archive.js): each screen's one folded section, open
  { name: 'missions, archived open', hash: '#missions', act: "const d = document.querySelector('#missions .archive-fold'); if (d && !d.open) d.querySelector('summary').click()", has: '#missions .archive-fold[open] .mission' },
  { name: 'planning, archived open', hash: '#planning', act: "const d = document.querySelector('#planning-list .archive-fold'); if (d && !d.open) d.querySelector('summary').click()", has: '#planning-list .archive-fold[open] .plan-row' },
  { name: 'in progress, archived open', hash: '#operations', act: "const d = document.querySelector('#op-aside .archive-fold'); if (d && !d.open) d.querySelector('summary').click()", has: '#op-aside .archive-fold[open] .archive-body > *' },
  { name: 'projects, archived open', hash: '#projects', act: "document.querySelector('#projects-list .archive-fold').open = true", has: '#projects-list .archive-fold[open] .pcard' },
  { name: 'crew, folded', hash: '#crew', phone: {}, has: '#teams .fold-line' },
  { name: 'crew, a project open', hash: '#crew', phone: { folds: { 'crew:loja': false } }, has: '#teams .fold-line[aria-expanded="true"] ~ .team-top' },
  { name: 'crew', hash: '#crew', has: '#view-crew .crew-card' },
  // "Give a task" on a base agent: the project asked first when it works in several, else that project's Tasks form
  { name: 'crew, giving a task to a base agent', hash: '#crew', act: CLICK_WHEN('#view-crew [data-assign]:not([data-assign-project])'), has: '#give-dialog[open], #view-project.active #project-task-form' },
  { name: 'audience', hash: '#audience', has: '#view-audience .aud-project .aud-chart' },
  { name: 'audience, a failed read with long names', hash: '#audience/atendimento', has: '#view-audience .aud-status[data-state="failed"]' },
  { name: 'audience, a project without the setting', hash: '#audience/manual', has: '#view-audience .aud-empty' },
  { name: 'usage', hash: '#usage', has: '#view-usage .account-card' },
  { name: 'log', hash: '#log', has: '#log-list tr' },
  // The Log as In progress's History tab: reached from the Now tab
  { name: 'in progress, its History tab', hash: '#operations', act: "document.querySelector('#view-operations [data-progress-tab=\"history\"]').click()", has: '#view-log.active [data-progress-tab="history"].active' },
  { name: 'a run opened from the log', hash: '#log', phone: {}, act: "document.querySelector('#log-list [data-select]').click()", has: '#view-log.run-open .log-back' },
  { name: 'builder', hash: '#builder', has: '#view-builder .builder-grid' },
  { name: "a run going on's page", hash: '#log/2026-12-03-0905-designer', has: '#log-detail .report' },
  { name: "a finished run's page", hash: '#log/2026-12-02-1010-generalist', has: '#log-detail .report-full' },
  { name: "a failed run's page", hash: '#log/2026-12-02-0900-writer', has: '#log-detail .report' },
  { name: 'project, at a glance', hash: '#project/loja', act: "document.querySelector('.project-about').open = true", has: '#project-summary > *' },
  { name: "a project's tab, its header folded", hash: '#project/loja/files', phone: {}, has: '#project-line .fold-line' },
  { name: "a project's tab, its header open", hash: '#project/loja/files', phone: { folds: { project: false } }, has: '#project-actions .button' },
  { name: 'project, live, its sessions open', hash: '#project/loja/live/loja-frete', phone: { folds: { lives: false } }, has: '.live-list .live-card' },
  { name: 'in progress, its projects open', hash: '#operations', phone: { folds: { steer: false } }, act: "document.querySelector('.focus-controls').open = true", has: '#steer-cards .steer-card' },
  { name: 'project, live', hash: '#project/loja/live/loja-frete', has: '#live-feed .live-action' },
  // One New session control (ui/choose.js): with several profiles, a menu naming each one apart
  { name: 'project, live, the New session menu', hash: '#project/loja/live/loja-frete', act: "const d = document.querySelector('#project-live-list .choose'); if (!d.open) d.querySelector('summary').click()", has: '#project-live-list .choose[open] .menu-choice' },
  { name: 'project, live, its consultations unfolded', hash: '#project/loja/live/loja-frete', act: "for (const b of document.querySelectorAll('[data-consult-fold][aria-expanded=\"false\"]')) b.click()", has: '#live-feed .consult[data-state="done"] .consult-answer:not(.folded)' },
  { name: 'project, live, the @ list', hash: '#project/loja/live/loja-frete', act: "const f = document.querySelector('#live-text'); f.focus(); f.value = '@'; f.dispatchEvent(new Event('input', { bubbles: true }))", has: '#mention-list:not([hidden]) .mention-option' },
  { name: 'project, live, replying to a message', hash: '#project/loja/live/loja-frete', act: "[...document.querySelectorAll('#live-feed [data-msg-reply]')].at(-1).click()", has: '#live-quote:not([hidden])' },
  // The tabs that left the project's page (their old addresses kept): the Conversation with its tag "About: <project>",
  // the lead's conversation pinned in Live with its requests above, the project's team in Crew
  { name: 'conversation, about a project', hash: '#project/loja/manager', has: '#manager-about .about-tag' },
  { name: 'project, live, the lead pinned', hash: '#project/loja/charge', has: '#project-live .live-requests .charge-request' },
  { name: "crew, a project's team", hash: '#project/loja/crew', has: '#teams [data-team="loja"]' },
  { name: 'project, tasks', hash: '#project/loja/tasks', has: '#project-history > *' },
  { name: 'planning, one project', hash: '#project/loja/planning', act: "document.querySelector('#board-toggle').setAttribute('aria-expanded','true')", has: '#planning-filters [data-plan-filter="project"]' },
  { name: 'project, files', hash: '#project/loja/files', has: '#project-files .file-row' },
  { name: 'project, context', hash: '#project/loja/context', has: '#project-context > *' },
  { name: 'project, context, a change to the instructions open', hash: '#project/loja/context', act: CLICK_WHEN('#context-instructions [data-instr-open]', 'Notas do projeto'), has: '#context-instructions .instr-detail .il' },
  { name: 'builder, a project', hash: '#project/loja/builder', has: '#view-builder.active .builder-grid' },
  { name: 'a project with a name that does not break', hash: '#project/atendimento', has: '#project-title h1' },
  { name: 'live session', hash: '#session/pesquisa-solta', has: '#live-feed .msg' },
  { name: 'ended live session', hash: '#project/loja/live/encerrada', has: '#live-feed .msg' },
  { name: "agent's panel", hash: '#operations', act: "document.querySelector('#view-operations [data-agent-run]').click()", has: '#agent-panel:not([hidden]) #agent-talk .talk' },
  // its talk read first: Reply on its last message once there
  { name: "agent's panel, replying to a message", hash: '#operations', act: "document.querySelector('#view-operations [data-agent-run]').click(); let n = 0; const t = setInterval(() => { const b = [...document.querySelectorAll('#agent-talk [data-msg-reply]')].at(-1); if (b || ++n > 40) clearInterval(t); b?.click(); }, 200)", has: '#agent-quote:not([hidden])' },
  // Work now with the shop's task going on: the live conversation with its agent (flows.mjs taskTalk, made up in the page)
  { name: "agent's panel, a live conversation", hash: '#project/loja', phone: { talk: { run: '2026-12-03-0905-designer', state: 'waiting' } }, act: "document.querySelector('[data-task-talk]').click()", has: '#agent-convo:not([hidden]) .agent-convo-top' },
  { name: 'work now, several tasks', hash: '#project/loja', phone: { talk: { run: '2026-12-03-0905-designer', state: 'several', title: 'Revisão-do-checkout-com-frete-grátis-para-todas-as-regiões e os cupons que somam com ele' } }, act: "document.querySelector('[data-task-talk]').click()", has: '#task-dialog[open] [data-choose-task]' },
  // Work now with an agent the owner chooses (ui/workwith.js): the list of whom to call
  { name: 'work now, choose the agent', hash: '#project/loja', act: "document.querySelector('[data-work-pick]').click()", has: '#pick-dialog[open] [data-pick-agent]' },
  { name: 'toast', hash: '#operations', act: "const x = document.querySelector('#toast'); x.textContent = LONG; x.classList.add('visible')", has: '#toast.visible' },
  { name: 'viewer, document', hash: '#project/loja/files', files: ['estudos', '.md'], has: '#viewer[open] .viewer-doc .doc-table' },
  { name: 'viewer, code', hash: '#project/loja/files', files: ['estudos', '.js'], has: '#viewer[open] .viewer-text' },
  { name: 'viewer, table', hash: '#project/loja/files', files: ['estudos', 'progressivo.csv'], table: true, has: '#viewer[open] .viewer-table' },
  { name: 'viewer, chart', hash: '#project/loja/files', files: ['estudos', 'vendas-por-mes.csv'], has: '#viewer[open] .chart' },
  { name: "viewer, a delivery's files", hash: '#deliveries', act: "document.querySelector('[data-delivery][title$=\".md\"]').click()", has: '#viewer-related:not([hidden]) .tab' },
  { name: 'power', hash: '#operations', act: "document.querySelector('[data-power-open]').click()", has: '#power-dialog[open]' },
  { name: 'energy', hash: '#operations', act: "document.querySelector('#energy').click()", has: '#energy-dialog[open]' },
  { name: 'what the crew said', hash: '#operations', act: "document.querySelector('[data-speech-run]').click()", has: '#speech-dialog[open] #speech-list li' },
  { name: 'hire an agent', hash: '#crew', act: "document.querySelector('[data-agent-hire]').click()", has: '#agent-dialog[open] #agent-fields label' },
  { name: 'queue, do now', hash: '#operations', act: "document.querySelector('[data-queue=do-now]').click()", has: '#do-now-dialog[open]' },
  { name: 'queue, hold', hash: '#operations', act: "document.querySelector('[data-queue=hold]').click()", has: '#hold-dialog[open]' },
  { name: 'undo', hash: '#decisions', phone: {}, act: "document.querySelector('#decisions :is([data-decide=later], [data-decide=postpone])').click()", has: '#undo-bar:not([hidden])' },
  ...['keys-dialog', 'send-preview', 'live-review', 'conversation-dialog', 'confirm', 'steer-dialog', 'work-dialog', 'strong-confirm', 'voice-notice', 'context-dialog', 'archive-dialog', 'path-dialog', 'switch-dialog'].map(id => ({ name: `dialog ${id}`, hash: '#operations', dialog: id, has: `#${id}[open]` })),
];

/** What a screen still needs once its address is open: its file, its dialog, its action. Whether it was reached. */
async function arrive({ page, sleep }, s) {
  const there = async selector => {
    for (let i = 0; i < 24; i++) {
      if (await page.eval(`[...document.querySelectorAll(${JSON.stringify(selector)})].some(x => x.getClientRects().length)`).catch(() => false)) return true;
      await sleep(250);
    }
    return false;
  };
  if (s.files) {
    if (!(await there('#project-files .file-row'))) throw new Error('no files');
    await page.eval(click(`#project-files [data-folder$="${s.files[0]}"]`));
    const file = `#project-files [data-file-path*="${s.files[0]}"][data-file-path$="${s.files[1]}"]`; // in the folder, not the one above
    await there(file);
    await page.eval(click(file));
  }
  if (s.table && (await there('#viewer[open] [data-viewer-mode="table"]'))) await page.eval(click('#viewer [data-viewer-mode="table"]'));
  if (s.dialog) await page.eval(openDialog(s.dialog));
  if (s.act) await page.eval(`(() => { const LONG = ${JSON.stringify(LONG)}; ${s.act} })()`);
  return there(s.has);
}

/**
 * A capture of every screen, whole (the phone made as tall as the screen needs), to look at them one by one: as it opens
 * and with its blocks open (the calls and the notices above stay folded). PHONE_SCREENS: only some.
 */
export const lookAll = {
  scene: 'wide',
  desktop: true, // the computer too, to compare it with another version of the app
  async run(ctx, { openAs, faults }) {
    const { page, sleep, capture, afterReading } = ctx;
    const only = new RegExp(process.env.PHONE_SCREENS ?? '.');
    const { width: wide, height } = page.phone;
    const tall = async h => {
      page.phone = { ...page.phone, height: h };
      await page.send('Emulation.setDeviceMetricsOverride', { width: wide, height: h, deviceScaleFactor: 1, mobile: !page.phone.desktop, screenWidth: wide, screenHeight: h });
      await sleep(400);
    };
    const whole = async name => {
      const more = await page.eval("(() => { const v = document.querySelector('dialog[open]') ?? document.querySelector('.view.active'); return v && !v.closest('.viewer') ? v.scrollHeight - v.clientHeight : 0; })()");
      if (more > 4 && !page.keyboard) await tall(Math.min(height + more, 3400));
      await capture(`look-${name}`);
      const small = (await faults(ctx)).small;
      if (page.phone.height !== height) await tall(height);
      return small;
    };
    const small = {};
    for (const s of SCREENS.filter(x => only.test(x.name))) {
      const name = s.name.replace(/\W+/g, '-');
      try {
        await openAs(ctx, s.hash, s.phone ?? {});
        await afterReading();
        if (!(await arrive(ctx, s))) console.error(`not reached: ${s.name}`);
        await sleep(400);
        small[s.name] = await whole(name);
        await page.eval(OPEN_VIEW);
        small[s.name] = [...new Set([...small[s.name], ...(await whole(`${name}-open`))])];
      } catch (error) {
        console.error(`${s.name}: ${error.message}`);
      }
    }
    return { small };
  },
};

export const width = {
  scene: 'wide',
  async run(ctx, { openAs }) {
    const { page, sleep, capture, afterReading } = ctx;
    const only = new RegExp(process.env.PHONE_SCREENS ?? '.'); // some of the screens alone, while working on one
    const shots = process.env.PHONE_SHOTS; // a capture of each, to look at them
    const screens = {};
    const walked = { views: new Set(), dialogs: new Set(), tabs: new Set() };
    let fresh = false;
    for (const s of SCREENS) {
      if (!only.test(s.name)) continue;
      const out = (screens[s.name] = { reached: false, faults: [] });
      const note = async state => { for (const f of await sideways(page)) if (!out.faults.some(x => x.block === f.block && x.what.replace(/\d+/g, '') === f.what.replace(/\d+/g, ''))) out.faults.push({ ...f, state }); };
      try {
        if (s.phone || !fresh) {
          await openAs(ctx, s.hash, s.phone ?? {});
          await afterReading();
          fresh = !s.phone; // the next one starts with nothing folded by hand
        } else {
          await page.eval(`(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); document.querySelector('#toast').classList.remove('visible'); const p = document.querySelector('#agent-panel'); if (!p.hidden) document.querySelector('#agent-close').click(); document.activeElement?.blur(); location.hash = ${JSON.stringify(s.hash)}; })()`);
          await sleep(500);
        }
        out.reached = await arrive(ctx, s);
        await sleep(350);
        await note('as it opens');
        if (shots) await capture(`width-${s.name.replace(/\W+/g, '-')}`);
        await page.eval(OPEN_ALL);
        await note('all open');
        if (shots) await capture(`width-${s.name.replace(/\W+/g, '-')}-open`);
        // its own switches (a section's filters, a table's chart or rows)
        const tabs = await page.eval("[...document.querySelectorAll('.view.active .tabs button.tab, dialog[open] .tabs button.tab')].filter(x => x.getClientRects().length && !x.matches('[data-viewer-related], [data-browse-root]')).length");
        for (let i = 0; i < Math.min(tabs, 8); i++) {
          await page.eval(`[...document.querySelectorAll('.view.active .tabs button.tab, dialog[open] .tabs button.tab')].filter(x => x.getClientRects().length && !x.matches('[data-viewer-related], [data-browse-root]'))[${i}]?.click()`);
          await sleep(300);
          await note(`switch ${i + 1}`);
        }
        const at = await page.eval("({ view: document.querySelector('.view.active')?.id, dialogs: [...document.querySelectorAll('dialog[open]')].map(d => d.id), tab: document.querySelector('#project-tabs a.active')?.getAttribute('href') })");
        walked.views.add(at.view);
        for (const d of at.dialogs) walked.dialogs.add(d);
        if (at.view === 'view-project') walked.tabs.add(at.tab);
      } catch (error) {
        out.error = error.message;
      }
    }
    // what the app has, against what was walked: a new section, dialog or tab is walked too
    const has = await page.eval("({ views: [...document.querySelectorAll('section.view')].map(x => x.id), dialogs: [...document.querySelectorAll('dialog')].map(x => x.id) })");
    await page.eval("location.hash = '#project/loja'");
    await sleep(1200);
    const tabs = await page.eval("[...document.querySelectorAll('#project-tabs a')].map(x => x.getAttribute('href'))");
    return { screens, missed: { views: has.views.filter(x => !walked.views.has(x)), dialogs: has.dialogs.filter(x => !walked.dialogs.has(x)), tabs: tabs.filter(x => !walked.tabs.has(x)) } };
  },
};
