// The Needs you section as one list (src/decisions.mjs, ui/app.js): its order, each card's kind at a glance, the line
// that says how many wait, and what keeps the owner's place when a card leaves. Pure: ui/app.js passes what it needs;
// scripts/unit.mjs tests it.
import { taskRef } from './matters.js';

// The kinds in their order among the same urgency; what the owner can do now comes before what only waits.
const ORDER = ['call', 'permission', 'action', 'push', 'cleanup', 'session-pr', 'delivery', 'send', 'question', 'proposal', 'third-party'];

/**
 * A card's kind as the section shows it: a pull request no task opened is not a delivery of the crew; work someone else
 * reviews, not sent yet, waits for the owner's Send ("send"), and once sent, for that person.
 */
export function kindOf(c) {
  if (c.kind === 'merge') return c.thirdParty ? (c.followUp?.state === 'unsent' ? 'send' : 'third-party') : c.sessionPr ? 'session-pr' : 'delivery';
  return { decision: 'proposal' }[c.kind] ?? (ORDER.includes(c.kind) ? c.kind : 'proposal');
}

/**
 * The cards in the section's order: the urgent first, then by kind (a run's and a session's deliveries together), as
 * they came within each. { now, held }: "held" has no Approve now (a failed Approve, a conflict) and isn't counted.
 */
export function needsOrder(cards) {
  const deliveries = ['session-pr', 'delivery'];
  const rank = c => ORDER.indexOf(deliveries.includes(kindOf(c)) ? deliveries[0] : kindOf(c));
  const sorted = [...cards].sort((a, b) => Number(b.level === 'urgent') - Number(a.level === 'urgent') || rank(a) - rank(b));
  return { now: sorted.filter(c => !c.hold), held: sorted.filter(c => c.hold) };
}

// Line icons in the app's look (a 16-unit grid, thin strokes), one shape for each kind.
const ICONS = {
  call: 'M2.5 3h11v7.5H8L5 13.5v-3H2.5z',
  permission: 'M4 7.5h8V13H4zM5.8 7.3V5.2a2.2 2.2 0 0 1 4.4 0v2.1',
  action: 'M3 3h10v10H3zM5.5 8l2 2 3-4',
  push: 'M8 13V4M4.5 7L8 3.5 11.5 7M3 13.5h10',
  cleanup: 'M2.5 3.5h11v3h-11zM3.5 6.5v6.5h9V6.5M6.5 9h3',
  'session-pr': 'M2.5 4l4 4-4 4M8.5 12.5h5',
  delivery: 'M4.5 2.5v11M4.5 9C9 9 11.5 8 11.5 4.5M9.5 6l2-2.2 2 2.2',
  send: 'M1.5 2.5h13v8.5h-13zM5.5 14h5M8 11v3',
  question: 'M5.5 5.6a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.1.8-1.1 1.9M8 12.2v1',
  proposal: 'M3 3.5h10M3 8h6M3 12.5h4M12.5 9v5M10 11.5h5',
  'third-party': 'M1.8 8C4 4.8 6 4 8 4s4 .8 6.2 4C12 11.2 10 12 8 12s-4-.8-6.2-4zM8 6.6v2.8',
  held: 'M8 3v6.5M8 12v1.2',
};

/** A kind's icon in its square, for the eyes only: the word beside it says the same. */
export const kindIcon = (kind, hold = false) => `<span class="need-icon" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="${ICONS[hold ? 'held' : kind] ?? ICONS.proposal}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square"/></svg></span>`;

/** A kind's word. */
export const kindWord = (kind, t) => ({
  call: t('Calling you'), permission: t('Permission'), action: t('To do'), push: t('Push'), 'session-pr': t('Session pull request'), delivery: t('Crew delivery'), send: t('To send'),
  question: t('Question'), proposal: t('Proposal'), 'third-party': t('Waiting for a third-party review'),
})[kind] ?? '';

/**
 * What a card is about, short, beside its project: its pull request, its branch or its board item, by its reference
 * ("AP-682": its project's code, codes, and its number; ui/matters.js).
 */
export function refOf(c, codes = {}) {
  const pr = /\/pull\/(\d+)/.exec(c.url ?? '')?.[1] ?? /#(\d+)$/.exec(c.pr ?? '')?.[1];
  if (pr) return `PR #${pr}`;
  return c.kind === 'decision' && c.item ? taskRef({ id: c.item, project: c.project }, codes) : '';
}

/** The signs under a card's title ([{ state: good, bad, wait, warn or none, text }]): who reviewed it, its checks, who opened it. */
export const signsHtml = (signs, esc) => (signs?.length
  ? `<ul class="need-signs">${signs.map(s => `<li data-state="${esc(s.state)}">${esc(s.text)}</li>`).join('')}</ul>` : '');

/** The line at the top: how many wait, how many urgent, and how many of each kind, in the list's order. [{ kind, urgent }] */
export function needsLine(list, { t, esc }) {
  if (!list.length) return '';
  const urgent = list.filter(x => x.urgent).length;
  const counts = ORDER.map(kind => [kind, list.filter(x => x.kind === kind).length]).filter(([, n]) => n);
  const word = (kind, n) => ({
    call: n === 1 ? t('1 call') : t('{count} calls', { count: n }),
    permission: n === 1 ? t('1 permission') : t('{count} permissions', { count: n }),
    action: t('{count} to do', { count: n }),
    push: n === 1 ? t('1 push') : t('{count} pushes', { count: n }),
    cleanup: n === 1 ? t('1 cleanup') : t('{count} cleanups', { count: n }),
    'session-pr': n === 1 ? t('1 session pull request') : t('{count} session pull requests', { count: n }),
    delivery: n === 1 ? t('1 crew delivery') : t('{count} crew deliveries', { count: n }),
    send: t('{count} to send', { count: n }),
    question: n === 1 ? t('1 question') : t('{count} questions', { count: n }),
    proposal: n === 1 ? t('1 proposal') : t('{count} proposals', { count: n }),
    'third-party': t('{count} with someone else', { count: n }),
  })[kind];
  const head = list.length === 1 ? t('1 card waits for you') : t('{count} cards wait for you', { count: list.length });
  return `<strong>${esc(head)}</strong>${urgent ? `<span class="needs-urgent">${esc(urgent === 1 ? t('1 urgent') : t('{count} of them urgent', { count: urgent }))}</span>` : ''}
    <span class="needs-kinds">${counts.map(([kind, n]) => esc(word(kind, n))).join(' · ')}</span>`;
}

/**
 * Where the focus goes when the list is drawn again: { card, button } kept ("keep"), or the card now in the place of the
 * one that left ("next", with its id; null when the list is empty). place: the one focused, in "before" (the ids).
 */
export function nextPlace({ card, before, after }) {
  if (after.includes(card)) return { keep: card };
  const at = before.indexOf(card);
  const following = before.slice(at + 1).find(id => after.includes(id));
  return { next: at < 0 ? null : following ?? after.at(-1) ?? null };
}

/** The questions that closed with an answer of the owner's half written: the ids of "drafts" no longer among "now", not just decided here ("mine"). */
export const closedMeanwhile = (drafts, now, mine) => drafts.filter(id => !now.includes(id) && !mine.has(id));
