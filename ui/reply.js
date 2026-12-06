// Replying to one earlier message of a conversation, as in a messaging app: the message's Reply button (or a long
// press on a phone), the band above the message box with what is being answered, and the quote over the reply sent.
// The same in the three conversations: the manager's, a step's direct talk and a live session. Pure but for
// longPress: ui/app.js keeps which message is being answered and draws these; scripts/unit.mjs tests them.
// The server checks and caps the same fields again (src/reply.mjs).

export const REPLY_EXCERPT = 300;
// A long press: this long, still (a move this far is a scroll), opens the reply.
export const PRESS_MS = 500;
export const PRESS_SLOP = 10;

/** A message's text in one line, at most "max" characters, cut at a whole word ("…" at the cut), as src/reply.mjs. */
export function excerpt(text, max = REPLY_EXCERPT) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
}

/**
 * The reply a message makes: { id, who, excerpt, at, from } from its marks (data-msg-*, see msgAttrs) and its text.
 * from: whose it is for the reader: "owner" (the owner's own), "recipient" (the reader's own) or "other".
 */
export function replyOf(data, text) {
  if (!data?.msgId) return null;
  return {
    id: data.msgId, who: data.msgWho ?? '', excerpt: excerpt(text),
    ...(data.msgAt ? { at: data.msgAt } : {}), from: data.msgFrom || 'other',
  };
}

/** What goes to the server with the message: { replyTo }, or nothing. */
export const replyPayload = reply => (reply ? { replyTo: { id: reply.id, who: reply.who, excerpt: reply.excerpt, at: reply.at, from: reply.from } } : {});

/** The marks of a message that can be answered: its id, who wrote it (as shown), when, and whose it is for the reader. */
export const msgAttrs = ({ id, who, at, from }, { esc }) => (id
  ? ` data-msg-id="${esc(id)}" data-msg-who="${esc(who ?? '')}"${at ? ` data-msg-at="${esc(at)}"` : ''} data-msg-from="${esc(from)}"`
  : '');

/** A message's Reply button (its marks as msgAttrs'): the word, and for a screen reader whose message it answers. */
export const replyButtonHtml = ({ who, from }, { t, esc }) => {
  const label = from === 'owner' ? t('Reply to your message') : who ? t('Reply to the message from {who}', { who }) : t('Reply to this message');
  return `<button type="button" class="button secondary small msg-reply" data-msg-reply aria-label="${esc(label)}" title="${esc(label)}">${esc(t('Reply'))}</button>`;
};

/** Whose message a reply quotes, in words: "You" for the owner's own. */
const whoWords = (reply, t) => (reply.from === 'owner' ? t('You') : reply.who || t('A message'));

/**
 * The quote over a message sent as a reply: who wrote the message answered and its excerpt; a tap goes to it. '' with
 * none (an older message, or the agent's own mark of what it answered: a plain id).
 */
export function quoteHtml(reply, { t, esc }) {
  if (!reply || typeof reply !== 'object' || !reply.id) return '';
  const who = whoWords(reply, t);
  const text = reply.excerpt || t('(an image or a file)');
  const label = reply.from === 'owner' ? t('Go to your message: {text}', { text }) : t('Go to the message from {who}: {text}', { who, text });
  return `<button type="button" class="msg-quote" data-quote-jump="${esc(reply.id)}" aria-label="${esc(label)}"><span class="msg-quote-who">${esc(who)}</span><span class="msg-quote-text">${esc(text)}</span></button>`;
}

/** The band above the message box: which message the next one answers, and X to cancel it. '' with none. */
export function replyBarHtml(reply, { t, esc }) {
  if (!reply) return '';
  const head = reply.from === 'owner' ? t('Replying to your own message') : t('Replying to {who}', { who: reply.who || t('a message') });
  return `<div class="quote-bar-body"><span class="quote-bar-who">${esc(head)}</span><span class="quote-bar-text">${esc(reply.excerpt || t('(an image or a file)'))}</span></div>`
    + `<button type="button" class="quote-bar-cancel" data-quote-cancel aria-label="${esc(t('Cancel the reply'))}" title="${esc(t('Cancel the reply (Esc)'))}">×</button>`;
}

/**
 * A long press on a message of "box" (a touch only, not on a control), held still for PRESS_MS: onPress(message) then,
 * as the finger lifts, onRelease(message) (where a phone lets a field take the focus and open its keyboard). A move past
 * PRESS_SLOP (a scroll), lifting the finger or the box scrolling cancels it; while a press is under way, the browser's
 * own text selection and menu for it are held back, so the two don't fight, and the lift is no tap.
 */
export function longPress(box, onPress, { onRelease = null, selector = '[data-msg-id]', ms = PRESS_MS, slop = PRESS_SLOP } = {}) {
  let press = null;
  const cancel = () => {
    if (press) {
      clearTimeout(press.timer);
      press.message.classList?.remove('pressing');
    }
    press = null;
  };
  box.addEventListener('pointerdown', event => {
    cancel();
    if (event.pointerType !== 'touch' || !event.isPrimary) return;
    const message = event.target.closest(selector);
    if (!message || !box.contains(message) || event.target.closest('button, a, input, textarea, select, summary, label, [contenteditable]')) return;
    press = { x: event.clientX, y: event.clientY, fired: false, message };
    message.classList?.add('pressing'); // its look (ui/style.css): a wash filling in while the finger holds, till it lifts
    press.timer = setTimeout(() => {
      if (!press) return;
      press.fired = true;
      globalThis.getSelection?.()?.removeAllRanges();
      onPress(message);
    }, ms);
  });
  box.addEventListener('pointermove', event => {
    if (press && !press.fired && Math.hypot(event.clientX - press.x, event.clientY - press.y) > slop) cancel();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    box.addEventListener(type, () => {
      // A press that fired keeps its mark until the click that follows it is held back.
      if (press?.fired) setTimeout(cancel, 0);
      else cancel();
    });
  }
  // The lift after a press that fired: no tap made of it (no mouse events, no click, the focus kept), then onRelease.
  box.addEventListener('touchend', event => {
    if (!press?.fired) return;
    event.preventDefault();
    const { message } = press;
    cancel();
    onRelease?.(message);
  }, { passive: false });
  // A scroll before it fires is the finger moving the feed; after, the band above the box taking its room.
  box.addEventListener('scroll', () => press?.fired || cancel(), { passive: true });
  for (const type of ['contextmenu', 'selectstart']) {
    box.addEventListener(type, event => {
      if (press) event.preventDefault();
    });
  }
  // The tap that ends a press that fired does nothing else (a link under the finger stays closed).
  box.addEventListener('click', event => {
    if (press?.fired) {
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
  }, true);
  return cancel;
}
