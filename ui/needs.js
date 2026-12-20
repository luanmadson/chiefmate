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
 * The cards in the section's order: the urgent first, then the newest first (the owner's ask, 11/12: an older card
 * never above a new one of the same urgency); by kind (a run's and a session's deliveries together) when they came at
 * the same time or carry no time. { now, held }: "held" has no Approve now (a failed Approve, a conflict) and isn't counted.
 */
export function needsOrder(cards) {
  const deliveries = ['session-pr', 'delivery'];
  const rank = c => ORDER.indexOf(deliveries.includes(kindOf(c)) ? deliveries[0] : kindOf(c));
  const when = c => Date.parse(c.created ?? c.at ?? '') || 0;
  const sorted = [...cards].sort((a, b) => Number(b.level === 'urgent') - Number(a.level === 'urgent') || when(b) - when(a) || rank(a) - rank(b));
  return { now: sorted.filter(c => !c.hold), held: sorted.filter(c => c.hold) };
}

/** Each kind's icon, by its name in the page's sprite (ui/index.html): the word beside it says the same. */
export const KIND_ICONS = {
  call: 'run', permission: 'lock', action: 'flag', push: 'send', cleanup: 'x', 'session-pr': 'branch', delivery: 'branch',
  send: 'pc', question: 'info', proposal: 'idea', 'third-party': 'team',
};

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

// Keep the words of the decision, including any condition after a short
// verdict. A question's recommended option is already marked on its button.
export function decisionFacts(c, t, waiting = false) {
  const change = c.change?.trim() || '';
  const risk = c.risk?.trim() || '';
  const needs = c.brief?.needs?.trim() || '';
  const signs = c.signs ?? [];
  const quiet = risk === t('No risk noted.');
  const sameSign = signs.some(s => s.text === risk);
  const advice = c.recommend?.trim() || c.recommendShort || '';
  const choice = c.kind === 'question' && c.options?.includes(advice);
  const old = t('The manager wrote this before its latest commits.');
  const stale = !!c.sessionPr && advice.endsWith(old);
  let recommendation = stale ? advice.slice(0, -old.length).trim() : advice;
  // Only the generated action label changes. Keep the manager's reason in full.
  if (waiting && c.kind === 'decision' && c.advice === 'now' && c.recommendShort && recommendation.startsWith(c.recommendShort)) {
    recommendation = t('Approve for the queue') + recommendation.slice(c.recommendShort.length);
  }
  // Older card notes were shortened on save. A trailing ellipsis at that
  // exact boundary is a reason to check the source, not evidence of approval.
  const legacy = (v, n) => v?.length === n && v.endsWith('…');
  const incomplete = !!c.sessionPr && (legacy(c.what, 600) || legacy(recommendation, 400));
  return {
    change: waiting && c.kind === 'decision' ? t('It joins the queue and waits for the earlier work to be resolved.') : change,
    risk: quiet || sameSign ? '' : risk, quiet: quiet ? risk : '',
    needs: needs && !risk.includes(needs) ? needs : '',
    recommendation: choice ? '' : recommendation,
    stale: stale ? old : '', incomplete,
  };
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

// The first reading is a baseline, never a claim about unobserved history.
// Compare only the same pending decision. Keep the last observed difference in
// memory while the card exists, without persisting review text in the browser.
export function decisionChanges(before, current, prior, at) {
  const seen = new Map(before.map(c => [c.id, c]));
  const changes = new Map();
  for (const c of current) {
    if (c.thirdParty || !['decision', 'merge'].includes(c.kind)) continue;
    const was = seen.get(c.id);
    if (!was || ['kind', 'project', 'item', 'run', 'url'].some(k => was[k] !== c[k])) continue;
    const fields = ['head', 'risk', 'change', 'recommend', 'title'].filter(k => (was[k] ?? '') !== (c[k] ?? ''));
    if (fields.length) changes.set(c.id, { at, fields, previous: fields.map(k => k === 'head' ? '' : was[k] ?? '') });
    else if (prior.has(c.id)) changes.set(c.id, prior.get(c.id));
  }
  return changes;
}
