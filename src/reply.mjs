// A reply to one earlier message of a conversation (the app's "Reply", as in a messaging app): the owner's message
// carries "replyTo" { id, who, excerpt, at, from }, kept with it and written plainly before it in what its reader gets
// (the manager, a step's agent, a live session's agent). from: whose the quoted message was, for that reader:
// "owner" (the owner's own), "recipient" (the reader's own) or "other" (someone else: another agent, Chiefmate).
// The app makes the excerpt (ui/reply.js, the same rule); here it is checked and capped again.
import { formatDateTime, t } from './i18n.mjs';

export const REPLY_EXCERPT = 300;
const WHO_MAX = 60;
const ID = /^[\w:.-]{1,64}$/;
const FROM = ['owner', 'recipient', 'other'];

/** A message's text in one line, at most "max" characters, cut at a whole word ("…" at the cut). */
export function excerpt(text, max = REPLY_EXCERPT) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
}

/**
 * The "replyTo" of a message, checked and capped: null when there is none; an error when it is not one (no id, or an
 * id that is no message's). who: one line, capped; at: kept only when it is a date.
 */
export function cleanReply(value) {
  if (value == null || value === '' || value === false) return null;
  const id = typeof value === 'object' && !Array.isArray(value) ? String(value.id ?? '') : '';
  if (!ID.test(id)) throw new Error(t('The message you are replying to is not valid: send it again without the reply.'));
  const who = String(value.who ?? '').replace(/\s+/g, ' ').trim().slice(0, WHO_MAX);
  const at = Date.parse(String(value.at ?? ''));
  return {
    id, who, excerpt: excerpt(value.excerpt),
    ...(Number.isFinite(at) ? { at: new Date(at).toISOString() } : {}),
    from: FROM.includes(value.from) ? value.from : 'other',
  };
}

/** The line its reader gets before the message: which earlier message it answers, with its excerpt. '' with none. */
export function replyLine(reply, owner = 'the owner') {
  if (!reply?.id) return '';
  const whose = reply.from === 'recipient' ? 'your message'
    : reply.from === 'owner' ? `${owner}'s own earlier message`
      : `${reply.who ? `${reply.who}'s` : 'an earlier'} message`;
  const when = reply.at ? ` of ${formatDateTime(reply.at)}` : '';
  return `[Replying to ${whose}${when}: "${reply.excerpt || '(no text: an image or a file)'}"]`;
}

/** A message's text with the line of the message it replies to before it (none: the text as it is). */
export const withReply = (text, reply, owner) => (reply?.id ? `${replyLine(reply, owner)}\n${text}` : text);

/** The "replyTo" field to spread into a stored message: {} with none. */
export const replyField = reply => (reply?.id ? { replyTo: reply } : {});
