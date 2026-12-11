// What only the owner can do, as cards of "Needs you" (kind "action"): a run that waits for them to resume or cancel it,
// a sign-in, a reset to use, a file in quarantine... Each is built from its notice (src/attention.mjs), so it leaves
// when the notice's cause ends. A card offers only what the app already lets the owner do ("acts": the app's own
// buttons, with their confirmations), and "Not now" where the notice can be left for later ("later").
// What the manager asks the owner to do outside the app (cli.mjs ask-owner --todo) is an action too, built from its
// question (src/decisions.mjs), with "I did it". What only informs stays a notice, with no card.
import { t } from './i18n.mjs';
import { taskRef } from './matters.mjs';

// The buttons of each kind of notice (actButton in ui/app.js): what the app already has for it, the main one first.
const ACTS = {
  paused: ['resume', 'resume-past', 'cancel'],
  spare: ['spend'],
  'window-reset': ['window-reset', 'open'],
  reset: ['reset-used', 'open'],
  login: ['sign-in', 'open'],
  'reader-login': ['reader-login', 'open'],
  quarantine: ['open'],
  memory: ['open'],
  backup: [],
  'manager-failing': ['engineering', 'open'],
  update: ['open'],
  account: ['open'],
  pr: ['pull-request'],
};

/**
 * Whether a notice asks the owner for something only they can do, with no other kind of card: an account's notice only
 * while its sign-in waits for them in the window that opened (the manager handles the rest), an update only when it
 * doesn't try again by itself, a pull request only when its board item names one that is nobody's card ("plan:").
 */
export function isAction(n) {
  if (n.kind === 'account') return /^assist:.+:waiting:/.test(n.id);
  if (n.kind === 'update') return n.id !== 'update:timeout';
  if (n.kind === 'pr') return n.id.startsWith('plan:') && !!n.url && n.level !== 'info';
  return Object.hasOwn(ACTS, n.kind);
}

/** What an action is about, beside its kind: its project, else the part of Chiefmate or the computer. */
function about(n, projectName) {
  if (n.project) return projectName(n.project);
  return {
    login: t('Claude account'), account: t('Claude account'), 'reader-login': t('Usage reading'), spare: t("The account's session"),
    'window-reset': t('5-hour window'), reset: t("The plan's free resets"), memory: t('This computer'),
  }[n.kind] ?? 'Chiefmate';
}

/** A notice's action card. "also": the notices whose matter this card shows too ("covered", src/attention.mjs), under Details. */
export function actionCard(n, { projectName = id => id, runs = [], items = [], also = [] } = {}) {
  const run = n.run ? runs.find(r => r.id === n.run) : null;
  const item = n.id.startsWith('plan:') ? items.find(i => n.id.startsWith(`plan:${i.id}:`)) : null;
  return {
    id: n.id, kind: 'action', action: n.kind, level: n.level, seen: !!n.seen, at: n.at ?? null, project: n.project ?? null,
    label: about(n, projectName), title: n.title, what: n.text, change: '', risk: '', recommend: '', recommendShort: '',
    detail: also.map(x => `**${x.title}.** ${x.text}`).join('\n\n'),
    acts: ACTS[n.kind] ?? [], later: !!n.seenable, approve: false, approval: null,
    view: n.view ?? null, url: n.url ?? null, run: n.run ?? null, item: item?.id ?? null,
    account: n.account ?? null, until: n.until ?? null, reset: n.reset ?? null, signedOut: !!n.signedOut, shelved: !!run?.shelf,
  };
}

// ---------- The manager's line ----------

const CALL_KINDS = ['call', 'permission'];
const clipTitle = text => (String(text ?? '').length > 70 ? `${String(text).slice(0, 69)}…` : String(text ?? ''));
let readState = null;

/** The server's reading of the app's state ({ decisions, pulse }), for openCardsLine. */
export const setCardsReader = fn => { readState = fn; };

/**
 * The manager's line: what waits for the owner in "Needs you" now, as the app counts it, with what was left for later;
 * '' when it can't be read. "state" stands in for the server's in the tests. A card of a board item is named by its
 * code first (codes: projectCodes of src/matters.mjs, as AP-693), the one the app shows on it in every list: the
 * title can differ between them (a delivery's own in "Your turn", its item's in the notices).
 */
export function openCardsLine(owner = 'the owner', state = undefined, codes = {}) {
  let now;
  try {
    now = state ?? readState?.();
  } catch (error) {
    return `Open cards in "${t('Needs you')}": could not be read (${error.message}).`;
  }
  if (!now?.pulse) return '';
  const open = [...now.pulse.projects.flatMap(p => p.needs.items.map(i => ({ ...i, project: p.id }))), ...now.pulse.other.items];
  const left = (now.decisions ?? []).filter(c => c.seen && !c.standing).length;
  const later = left ? ` ${left} left for later: don't ask again today.` : '';
  if (!open.length) return `Open cards in "${t('Needs you')}": none waits for ${owner}.${later}`;
  const one = i => `${CALL_KINDS.includes(i.kind) ? `${i.kind} (already ${owner}'s to answer)` : i.kind} ${i.item != null ? `${taskRef({ id: i.item, project: i.project }, codes)} ` : ''}"${clipTitle(i.title)}"${i.project ? ` (${i.project})` : ''}`;
  return `Open cards in "${t('Needs you')}" (${open.length}; ${owner} already sees each with its buttons: check them before you ask, and in the conversation only point there, by the card's code first when it has one, as the app shows it on the card in every list, then its title): ${open.slice(0, 12).map(one).join('; ')}${open.length > 12 ? `; and ${open.length - 12} more` : ''}.${later}`;
}
