// A crew member consulted in a live session (src/consult.mjs): its card in the conversation, and the "@" list of the
// message box that calls one by name. Pure: ui/app.js draws them and keeps what is open, scripts/unit.mjs tests this.

/** A text without accents nor case, as src/consult.mjs compares names. */
export const fold = text => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const shortName = name => String(name ?? '').split(' (')[0];
const firstName = name => shortName(name).split(/\s+/)[0];

/** An answer this long (characters or lines) shows folded to its first lines until opened, its question in one line; a question this long folds the card too. */
export const LONG_ANSWER = 480;
export const LONG_LINES = 7;
export const LONG_QUESTION = 240;
export const isLong = text => String(text ?? '').length > LONG_ANSWER || String(text ?? '').split('\n').length > LONG_LINES;

/**
 * The name being written at the very start of the message, after "@": what follows it ('' right after the "@"), or null.
 * Only the start counts: the server takes "@Name" there alone, so a "@" further on is plain text.
 */
export function mentionQuery(text, caret = String(text ?? '').length) {
  const m = /^\s*@([^\s@]*)$/.exec(String(text ?? '').slice(0, caret));
  return m ? m[1] : null;
}

/**
 * The members whose name (any word, as written or as shown: tr), key or specialty (any word) starts with the query: by
 * name first, then by specialty.
 */
export function crewMatches(crew, query, max = 8, tr = text => text) {
  const q = fold(query);
  if (!q) return crew.slice(0, max);
  const words = text => fold(text).split(/[^\p{L}\p{N}@.-]+/u).filter(Boolean);
  const named = crew.filter(c => [...words(c.name), ...words(tr(c.name ?? '')), fold(c.key), fold(c.id)].some(w => w.startsWith(q)));
  const skilled = crew.filter(c => !named.includes(c) && [...words(c.specialty), ...words(c.specialty ? tr(c.specialty) : '')].some(w => w.startsWith(q)));
  return [...named, ...skilled].slice(0, max);
}

/** What the list writes after "@" for a member: its name before " (", or its key when another member shares that name. */
export function mentionLabel(crew, c) {
  const name = shortName(c.name);
  return crew.some(o => o.key !== c.key && fold(shortName(o.name)) === fold(name)) || /[\s,.:;!?-]$/.test(name) || !name ? c.key : name;
}

/**
 * The member a message calls ("@Name question"), read as the server reads it (src/consult.mjs mentionOf): the longest
 * name that fits, followed by a space or a punctuation mark and a question. null: a message to the agent.
 */
export function mentionTarget(crew, text) {
  const m = /^\s*@(\S[\s\S]*)$/.exec(String(text ?? ''));
  if (!m) return null;
  const chars = [...m[1].normalize('NFC')];
  const folded = chars.map(ch => fold(ch) || ch.toLowerCase());
  const counts = new Map();
  for (const c of crew) counts.set(fold(firstName(c.name)), (counts.get(fold(firstName(c.name))) ?? 0) + 1);
  let best = null;
  for (const c of crew) {
    const first = firstName(c.name);
    for (const label of [c.key, c.id, c.name, shortName(c.name), ...(counts.get(fold(first)) === 1 ? [first] : [])]) {
      const want = fold(label);
      if (!want) continue;
      let taken = 0;
      let got = '';
      while (taken < chars.length && got.length < want.length) got += folded[taken++];
      if (got !== want || (taken < chars.length && !/[\s,.:;!?-]/.test(chars[taken]))) continue;
      if (!best || taken > best.taken) best = { member: c, taken };
    }
  }
  if (!best) return null;
  return chars.slice(best.taken).join('').replace(/^[\s,.:;!?-]+/, '').trim() ? best.member : null;
}

/**
 * The "@" list: the crew one can ask, each with its portrait, name and specialty, the one under the keys marked.
 * list: crewMatches'; active: its index; portrait(c): the member's face.
 */
export function mentionListHtml(list, active, { portrait }, { t, esc }) {
  const head = `<p class="mention-head">${esc(t('Ask someone in the crew directly: the answer shows in this conversation.'))}</p>`;
  if (!list.length) return `${head}<p class="mention-none">${esc(t('No one in the crew has that name: the message goes to the agent.'))}</p>`;
  return `${head}<ul class="mention-options" role="listbox" id="mention-options" aria-label="${esc(t('The crew'))}">${list.map((c, i) => `<li class="mention-option" role="option" id="mention-${i}" data-mention="${i}" aria-selected="${i === active}">
      ${portrait(c)}<span class="mention-name">${esc(t(c.name))}</span>${c.specialty ? `<span class="mention-skill">${esc(t(c.specialty))}</span>` : ''}</li>`).join('')}</ul>`;
}

/**
 * A consultation in the conversation: the member's portrait, name and specialty, who asked and the question in one line,
 * then its answer (a long one folded to its first lines), "thinking" while it goes on, or why it failed.
 * e: the history entry ({ consult, name, specialty, question, answer, error, status, by, at }); asker: who asked, in
 * words; agent: the session's agent, in words; portrait(state): the member's face; open: unfolded; waits: the owner's
 * answer that the session's agent gets with their next message; when: its time; since: how long it has gone on.
 */
export function consultCardHtml(e, { asker, agent, portrait, open = false, waits = false, when = '', since = '' }, { t, esc, md }) {
  const state = e.status === 'running' ? 'running' : e.status === 'done' ? 'done' : 'failed';
  const name = t(e.name ?? ''); // a base agent's name, translated
  const question = String(e.question ?? '').replace(/\s+/g, ' ').trim();
  const folds = state === 'done' && (isLong(e.answer) || question.length > LONG_QUESTION);
  const shut = folds && !open;
  const head = `<div class="consult-head">${portrait({ running: 'thinking', done: 'still', failed: 'failed' }[state])}
      <span class="consult-who"><span class="msg-author">${esc(name)}</span>${e.specialty ? `<span class="consult-skill">${esc(t(e.specialty))}</span>` : ''}</span>
      <span class="msg-meta">${state === 'running' ? since : esc(when)}</span></div>`;
  const ask = `<p class="consult-ask${shut || state === 'running' ? ' one-line' : ''}" title="${esc(question)}"><span class="consult-asker">${esc(t('{who} asked', { who: asker }))}</span> ${esc(question)}</p>`;
  let body;
  if (state === 'running') body = `<p class="consult-status" role="status">${esc(t('{name} is thinking…', { name }))} <span class="hint">${esc(t('The answer shows here, usually within a minute or two.'))}</span></p>`;
  else if (state === 'failed') body = `<p class="consult-status error">${esc(t('{name} could not answer: {error}', { name, error: e.error || t('no answer came') }))}</p>`;
  else body = `<div class="msg-body consult-answer${shut ? ' folded' : ''}" id="consult-${esc(e.consult)}">${md(e.answer ?? '')}</div>`;
  const more = folds ? `<button type="button" class="button secondary small consult-more" data-consult-fold="${esc(e.consult)}" aria-expanded="${!shut}" aria-controls="consult-${esc(e.consult)}">${esc(shut ? t('Show all') : t('Show less'))}</button>` : '';
  const after = waits && state !== 'running' ? `<p class="consult-note hint">${esc(t('{agent} gets this answer with your next message.', { agent }))}</p>` : '';
  return `<article class="msg consult" data-state="${state}" aria-label="${esc(t('{name}, consulted', { name }))}">${head}${ask}${body}${more}${after}</article>`;
}
