// The screens walked on each phone, as the owner would. Each flow says which made-up data it needs ("scene": the
// request to act first in the call bar, the question first, or no call) and returns what it measured.
// ctx: { page, model, server, open(hash), tap(selector), type(lines), measure({ field, send }), capture(name), sleep(ms) }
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

export const FLOWS = {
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
  // The room left for the conversation: the manager at work with three messages in its queue (the state read by the
  // page changed, no Claude Code runs here) and two calls, then a live session at work with its queue, each block folded
  // and unfolded; the heights say what each takes. "narrow": the same at 360 px.
  compact: {
    scene: 'action',
    async run({ open, tap, capture, sleep, page, visible, afterReading }) {
      const fake = () => page.eval(`(() => {
        const real = window.fetch;
        const at = new Date(Date.now() - 60000).toISOString();
        const line = (id, text) => ({ id, at, text });
        const queue = [line('q1', 'Confira também o frete para Porto Alegre.'), line('q2', 'E veja o prazo da coleção nova.'), line('q3', 'Depois me mande o resumo do dia.')];
        window.fetch = async (url, ...rest) => {
          const r = await real(url, ...rest);
          const path = String(url?.url ?? url);
          const state = path.includes('/api/state'), session = path.includes('/api/session/') && !path.includes('/api/session/say');
          if (!r.ok || !(state || session)) return r;
          const d = await r.json();
          const turn = { since: at, last: { text: 'Comparando os fretes' } };
          if (state) {
            Object.assign(d.manager, { responding: true, since: at, midAnswer: true, pending: queue, lastAction: { at, text: 'Lendo a fila da equipe' } });
            for (const x of d.sessions?.open ?? []) Object.assign(x, { phase: 'working', turn });
          } else {
            d.queue = queue;
            if (d.session) Object.assign(d.session, { phase: 'working', turn });
          }
          return new Response(JSON.stringify(d), { status: r.status, headers: { 'content-type': 'application/json' } });
        };
      })()`);
      const heights = () => page.eval(`Object.fromEntries(['.call-bar', '.view.active .chat', '.view.active .chat-queue', '.view.active .compose', '.view.active .suggestions'].map(s => [s, Math.round(document.querySelector(s)?.getBoundingClientRect().height ?? 0)]).concat([['wide', document.documentElement.scrollWidth]]))`);
      const shown = {};
      const shot = async name => { await sleep(400); shown[name] = await heights(); await capture(`compact-${name}`); };
      const narrow = async name => {
        await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 1, mobile: true });
        await shot(name);
        await page.send('Emulation.setDeviceMetricsOverride', { width: page.phone.width, height: page.phone.height, deviceScaleFactor: 1, mobile: true, screenWidth: page.phone.width, screenHeight: page.phone.height });
        await sleep(300);
      };
      await open('#manager');
      await shot('manager-idle');
      await fake();
      await afterReading();
      await shot('manager');
      await narrow('manager-narrow');
      if (await visible('[data-calls-fold]')) {
        await tap('[data-calls-fold]');
        await shot('call-open');
        await tap('.call-bar [data-call-answer]');
        await shot('call-answering');
        await tap('[data-calls-fold]');
        shown.foldedAgain = await page.eval("[!!document.querySelector('.call-line'), document.activeElement?.className]");
      }
      await open('#session/pesquisa-embalagens');
      await fake();
      await sleep(2600);
      await afterReading();
      await page.eval("document.querySelector('#live-text').scrollIntoView({ block: 'end' })");
      await shot('session');
      await narrow('session-narrow');
      if (await visible('#live-queue [data-fold]')) {
        await tap('#live-queue [data-fold]');
        await shot('session-queue-open');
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
  // The deliveries (the deliveries scene): a project's panel, the list, the gains-and-savings study opened as a
  // document, its CSV as a chart and as a table. On an app without them (--app-from an older copy), the same files
  // through the project's Files tab. No keyboard: whether the page scrolls sideways.
  deliveries: {
    scene: 'deliveries',
    desktop: true,
    async run({ open, capture, sleep, page }) {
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
        await wait('#project-deliveries .delivery');
        await page.eval("document.querySelector('#project-deliveries').scrollIntoView({ block: 'start' })");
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
      return result;
    },
  },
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
  // A project's conversation with the agent in charge (its In charge tab).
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
            return r.ok ? new Response(JSON.stringify({ ...(await r.json()), energy: get() }), { status: 200, headers: { 'content-type': 'application/json' } }) : r;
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
        waiting: { ...base, now: { ...base.now, blockers: [block('run', 'A equipe está trabalhando.'), block('turn', 'Uma sessão ao vivo está respondendo.'), block('input', 'O teclado ou o mouse foi usado nos últimos 10 minutos.')] } },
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
  'project-tabs': {
    scene: 'projects',
    desktop: true,
    async run({ open, measure, capture, sleep, page, afterReading }) {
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
      return { switcher, small: [...new Set(small)] };
    },
  },
};
