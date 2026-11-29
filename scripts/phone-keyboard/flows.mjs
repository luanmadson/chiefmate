// The screens walked on each phone, as the owner would. Each flow says which made-up data it needs ("scene": the
// request to act first in the call bar, the question first, or no call) and returns what it measured.
// ctx: { page, model, server, open(hash), tap(selector), type(lines), measure({ field, send }), capture(name), sleep(ms) }
const REFRESH = 3200; // the app reads Chiefmate every 2.5 s while in view: a bit more than one reading

const replyField = '.call-bar .call-answer textarea[data-reply]';
const replySend = '.call-bar .call-answer [data-reply-send]';

// The keyboard closed (the field left): everything back in place, the app on the whole screen.
async function closeKeyboard({ page, sleep }) {
  await page.eval('document.activeElement?.blur()');
  await sleep(900);
  return page.eval(`(() => {
    const app = document.querySelector('.app').getBoundingClientRect();
    const panel = document.querySelector('#agent-panel');
    return {
      keyboard: !!window.__keyboard?.().open, typing: document.documentElement.className.includes('typing'), appTop: Math.round(app.top), appBottom: Math.round(app.bottom),
      screen: innerHeight, nav: getComputedStyle(document.querySelector('.nav')).display !== 'none', panelTop: panel.hidden ? null : Math.round(panel.getBoundingClientRect().top),
    };
  })()`);
}

export const FLOWS = {
  // The call bar: "Answer here" on a request to act, three lines typed, then a reading of Chiefmate.
  'call-answer': {
    scene: 'action',
    async run({ open, tap, type, measure, capture, sleep, page, model, afterReading }) {
      await open('#operations');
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
      return { opened, typed, afterReading: after, lastLineAfterComposing: composing };
    },
  },
  // The call bar: "Answer here" on a question (its options), a tap on the field, one line typed, a reading.
  'call-question': {
    scene: 'question',
    async run({ open, tap, type, measure, capture, sleep, afterReading }) {
      await open('#operations');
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
      return { opened, typed, afterReading: after };
    },
  },
  // "Open" in the call bar: the agent's panel; then a tap on its field and a line typed; Enter on a touch screen.
  'agent-panel': {
    scene: 'action',
    async run({ open, tap, type, measure, capture, sleep, page }) {
      await open('#operations');
      await tap('.call-bar [data-call-open]');
      await sleep(800);
      const opened = await measure({ field: '#agent-form textarea', send: '#agent-form button[type=submit]' });
      await capture('agent-panel-opened');
      await tap('#agent-form textarea');
      await type(['Pode seguir com Sul e Sudeste;', 'o resto eu confirmo à tarde.']);
      await sleep(1500);
      const typed = await measure({ field: '#agent-form textarea', send: '#agent-form button[type=submit]' });
      await capture('agent-panel');
      const value = await page.eval("document.querySelector('#agent-form textarea').value");
      return { opened, typed, enterMadeNewLine: value.includes('\n'), closed: await closeKeyboard({ page, sleep }) };
    },
  },
  // The manager's conversation: a tap on the field and a line typed.
  manager: {
    scene: 'none',
    async run({ open, tap, type, measure, capture, sleep, page }) {
      await open('#manager');
      await tap('#message');
      await type(['Pode adiantar a revisão do manual para agora?']);
      await sleep(1500);
      const typed = await measure({ field: '#message', send: '#send' });
      await capture('manager');
      return { typed, closed: await closeKeyboard({ page, sleep }) };
    },
  },
  // A live session in the app: a tap on its field and a line typed.
  'live-session': {
    scene: 'none',
    async run({ open, tap, type, measure, capture, sleep, page }) {
      await open('#session/pesquisa-embalagens');
      await sleep(800);
      await page.eval("document.querySelector('#live-text').scrollIntoView({ block: 'end' })"); // the owner scrolls down to the conversation
      await sleep(300);
      await tap('#live-text');
      await type(['Compare também com frete para Porto Alegre.']);
      await sleep(1500);
      const typed = await measure({ field: '#live-text', send: '#live-send' });
      await capture('live-session');
      return { typed };
    },
  },
  // The answer sent from the bar: the call closes, the undo band shows where it can be seen, the other call stays.
  'call-send': {
    scene: 'action',
    async run({ open, tap, type, measure, capture, sleep, page }) {
      await open('#operations');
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
    async run({ open, tap, type, measure, capture, sleep, page }) {
      await open('#operations');
      await tap('.call-bar [data-call-open]');
      await sleep(800);
      await tap('#agent-form textarea');
      await type(['Pode seguir com Sul e Sudeste.']);
      await tap('#agent-form button[type=submit]');
      await sleep(1800);
      const sent = await measure({ field: '#agent-form textarea', send: '#agent-form button[type=submit]' });
      const toast = await page.eval(`(() => { const b = document.querySelector('#toast'); if (!b.classList.contains('visible')) return null; const r = b.getBoundingClientRect(), vv = visualViewport, f = document.querySelector('#agent-form textarea').getBoundingClientRect(); return { top: Math.round(r.top - vv.offsetTop), bottom: Math.round(r.bottom - vv.offsetTop), overField: r.bottom > f.top && r.top < f.bottom, text: b.textContent.slice(0, 80) }; })()`);
      const talk = await page.eval("document.querySelector('#agent-talk').textContent.includes('Pode seguir com Sul e Sudeste.')");
      await capture('agent-sent');
      return { sent, toast, messageInTalk: talk, fieldEmpty: await page.eval("document.querySelector('#agent-form textarea').value === ''") };
    },
  },
  // A long call (defect: cut at 500 characters): its first lines and "See more", then whole, then answered.
  'call-long': {
    scene: 'long',
    desktop: true,
    async run({ open, tap, type, measure, capture, sleep, page, model, visible }) {
      await open('#operations');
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
  // A project's conversation with the agent in charge (its In charge tab).
  'project-charge': {
    scene: 'none',
    async run({ open, tap, type, measure, capture, sleep }) {
      await open('#project/loja/charge');
      await sleep(1200);
      await tap('#live-text');
      await type(['Coloque o cupom de primeira compra antes das fotos.']);
      await sleep(1500);
      const typed = await measure({ field: '#live-text', send: '#live-send' });
      await capture('project-charge');
      return { typed };
    },
  },
};
