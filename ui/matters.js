// A project's work by matter (src/matters.mjs): what its tasks are about, as the owner would name it. On the project's
// page, each matter is one fold: its name, its state, how many tasks of each kind and its last activity; opened, its
// tasks by their reference ("AP-682"), grouped by what they wait for. The most pressing matter first; the matters with
// only ideas or only closed tasks fold together, and the tasks with no matter yet come last, in a fold of their own.

const CLOSED = ['done', 'discarded'];
// The groups of a matter's tasks, the most pressing first: what waits for the owner in Sua vez (a card of theirs,
// whatever the task's status), then by status. "waiting": a delivery with no card of the owner's (someone else reviews
// it, or the owner set it aside). A proposal triaged with no card of the owner's is the manager's to decide (level 1):
// it stays among the ideas, as the owner never sees it.
export const GROUPS = [
  ['you', []],
  ['running', ['in_progress']],
  ['queued', ['queued']],
  ['waiting', ['waiting_owner']],
  ['approved', ['approved']],
  ['todo', ['todo']],
  ['ideas', ['proposed', 'triaged', 'future']],
  ['closed', CLOSED],
];
// The groups that make a matter calm: nothing going on, nothing waiting.
const CALM = ['ideas', 'closed'];
// The groups of more than one status: their tasks show their own.
const MIXED = new Set(GROUPS.filter(([, statuses]) => statuses.length !== 1).map(([k]) => k));
/** Whether a group's tasks show their status: in a group of several statuses. */
export const showsStatus = group => MIXED.has(group);

/** A task's reference: its project's code and its number ("AP-682"), or "#682" when its project has no code. */
export const taskRef = (item, codes = {}) => (codes?.[item?.project] ? `${codes[item.project]}-${item.id}` : `#${item?.id}`);

/** The group of a task: "you" when it has a card in Sua vez (yours: the items' numbers), else by its status. */
export const groupOf = (item, yours = new Set()) => (yours.has(item.id) && !CLOSED.includes(item.status) ? 'you'
  : GROUPS.find(([, statuses]) => statuses.includes(item.status))?.[0] ?? 'todo');

/** What two spellings of one matter share: no case, no accents, spaces collapsed (as src/matters.mjs). */
export const matterKey = name => String(name ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
const key = matterKey;

/**
 * A project's matters from its items (not archived): [{ name (null: no matter yet), key, groups: { <group>: [items] },
 * state (its most pressing group), last (the latest update), calm }]. The matters by their state, then the latest first;
 * the tasks with no matter, when there are any, last. yours: the numbers of the items with a card in Sua vez.
 */
export function matterList(items, project, yours = new Set()) {
  const byKey = new Map();
  for (const item of items ?? []) {
    if (item.project !== project || item.archived) continue;
    const k = item.matter ? key(item.matter) : '';
    const m = byKey.get(k) ?? { name: item.matter || null, key: k, groups: {}, last: '' };
    (m.groups[groupOf(item, yours)] ??= []).push(item);
    if ((item.updated ?? '') > m.last) m.last = item.updated ?? '';
    byKey.set(k, m);
  }
  const rank = g => GROUPS.findIndex(([k]) => k === g);
  const list = [...byKey.values()].map(m => {
    const state = GROUPS.map(([k]) => k).find(k => m.groups[k]?.length);
    for (const g of Object.values(m.groups)) g.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '') || b.id - a.id);
    return { ...m, state, calm: CALM.includes(state) };
  });
  const loose = list.filter(m => !m.name);
  return [...list.filter(m => m.name).sort((a, b) => rank(a.state) - rank(b.state) || b.last.localeCompare(a.last) || a.name.localeCompare(b.name)), ...loose];
}

// The words of a matter: its groups' headings, its state, and its parts (how many tasks of each group).
const headings = t => ({
  you: t('Needs you'), running: t('Running'), queued: t('Queued'), waiting: t('Waiting'), approved: t('Approved, waiting their turn'),
  todo: t('To do'), ideas: t('Ideas'), closed: t('Completed and discarded'),
});
const states = t => ({
  you: t('Needs you'), running: t('Running'), queued: t('Queued'), waiting: t('Waiting'), approved: t('Waiting its turn'),
  todo: t('To do'), ideas: t('Only ideas'), closed: t('Quiet'),
});
const part = (t, k, count) => ({
  you: () => t('{count} in Needs you', { count }), running: () => t('{count} running', { count }), queued: () => t('{count} queued', { count }),
  waiting: () => t('{count} waiting', { count }), approved: () => t('{count} approved', { count }), todo: () => t('{count} to do', { count }),
  ideas: () => t('{count} {count:idea|ideas}', { count }), closed: () => t('{count} closed', { count }),
})[k]();
// The tone of a matter's state (the app's state colors): what waits for the owner stands out, what goes on is blue.
const TONES = { you: 'warn', running: 'info', queued: 'info', approved: 'info' };
// At most this many closed tasks are listed in a matter: the rest are in Planning.
const CLOSED_SHOWN = 20;

const count = n => `<span class="num">${n}</span>`;

/** A matter's parts: how many tasks of each open group (with only closed ones, how many), and its last activity. */
export function matterParts(m, h) {
  const { t, esc } = h;
  const open = GROUPS.filter(([k]) => k !== 'closed' && m.groups[k]?.length).map(([k]) => part(t, k, m.groups[k].length));
  const all = open.length ? open : [part(t, 'closed', m.groups.closed?.length ?? 0)];
  return [...all, m.last ? t('Last activity {when}', { when: h.when(m.last) }) : ''].filter(Boolean).map(esc).join(' · ');
}

/** A matter's state, a word in its color; "" for the tasks with no matter. */
export const matterState = (m, { t, esc }) => (m.name ? `<span class="state state-${TONES[m.state] ?? 'neutral'}">${esc(states(t)[m.state])}</span>` : '');

/** A matter's tasks by group, the most pressing first, each by its reference; its closed ones folded, the latest 20 listed. */
export function matterGroupsHtml(m, h) {
  const { t, esc } = h;
  const words = headings(t);
  const task = (item, k) => `<li class="matter-task"><span class="num matter-ref">${esc(h.ref(item))}</span><span class="matter-task-main"><span class="primary">${esc(item.title)}</span>${h.row(item, k)}</span></li>`;
  const group = k => {
    const items = m.groups[k] ?? [];
    if (!items.length) return '';
    if (k !== 'closed') return `<div class="matter-group" data-group="${k}"><div class="label">${esc(words[k])} ${count(items.length)}</div><ul class="matter-tasks">${items.map(i => task(i, k)).join('')}</ul></div>`;
    const rest = items.length - CLOSED_SHOWN;
    return `<details class="matter-group matter-closed" data-group="closed" data-keep-open="matter-closed:${esc(h.project)}:${esc(m.key)}"><summary class="label">${esc(words.closed)} ${count(items.length)}</summary>
      <ul class="matter-tasks">${items.slice(0, CLOSED_SHOWN).map(i => task(i, k)).join('')}</ul>${rest > 0 ? `<p class="hint">${esc(t('And {count} more in Planning.', { count: rest }))}</p>` : ''}</details>`;
  };
  return GROUPS.map(([k]) => group(k)).join('');
}

/**
 * A matter's pull requests on GitHub, in a project someone else reviews (src/ongithub.mjs matterSent, read with the
 * matter's thread): those still open there, each with what it waits for, then, folded, the accepted, merged, closed and
 * replaced ones. "" with none. Nothing here asks the owner anything: their cards are in Needs you. h: { t, esc, ref (a
 * task's reference by its id, or ""), reviewer (the project's "reviewer" setting, or null), project, key (the matter's,
 * for the fold kept open) }.
 */
export function matterSentHtml(list, h) {
  const { t, esc } = h;
  if (!list?.length) return '';
  const named = d => (d.reviewers?.length ? d.reviewers.map(x => `@${x}`).join(', ') : null);
  // Who reviews: the settings' name, else whom GitHub names; for an acceptance, who wrote its closing.
  const who = d => h.reviewer ?? named(d) ?? t('the reviewer');
  const taker = d => h.reviewer ?? (d.accepted?.how === 'comment' && d.accepted.by ? `@${d.accepted.by}` : named(d)) ?? t('the reviewer');
  const line = d => ({
    open: d.review === 'changes_requested' ? t('Changes requested on GitHub') : d.review === 'approved' ? t('Approved on GitHub, waiting for the merge') : t('Waiting for {who}', { who: who(d) }),
    accepted: t("Accepted by {who}, still outside GitHub's main", { who: taker(d) }),
    merged: t("In GitHub's main"),
    closed: t('Closed without going in'),
    replaced: d.replacedBy?.number ? t('Replaced by {pr}', { pr: `#${d.replacedBy.number}` }) : t('Replaced by a newer pull request'),
  })[d.state] ?? '';
  const row = d => {
    const number = d.number ? `#${d.number}` : t('Pull request');
    const ref = d.item != null ? h.ref(d.item) : '';
    return `<li class="matter-task matter-sent" data-state="${esc(d.state)}"><a class="num matter-ref" href="${esc(d.url)}" target="_blank" rel="noopener" aria-label="${esc(`${t('Open the pull request')} ${number}`)}">${esc(number)}</a><span class="matter-task-main"><span class="primary">${esc(d.title)}</span><span class="hint matter-task-line">${[ref, line(d)].filter(Boolean).map(esc).join(' · ')}</span></span></li>`;
  };
  const open = list.filter(d => d.state === 'open');
  const rest = list.filter(d => d.state !== 'open');
  return `<h2 class="section-title">${esc(t('On GitHub'))} ${count(open.length)}</h2><div class="matter-body">${open.length ? `<ul class="matter-tasks">${open.map(row).join('')}</ul>` : ''}${rest.length ? `<details class="matter-group matter-closed" data-group="sent" data-keep-open="matter-sent:${esc(h.project)}:${esc(h.key)}"><summary class="label">${esc(t('Closed and replaced'))} ${count(rest.length)}</summary><ul class="matter-tasks">${rest.map(row).join('')}</ul></details>` : ''}</div>`;
}

/** A matter's page in the app: "#matter/<project>/<its name>". */
export const matterHash = (project, name) => `#matter/${encodeURIComponent(project)}/${encodeURIComponent(name)}`;

/** The matter of a page's address: { project, matter (its name as written there) }, or null. */
export function matterOfHash(hash) {
  const m = /^#matter\/([^/]+)\/(.+)$/.exec(String(hash ?? ''));
  if (!m) return null;
  try {
    const [project, matter] = [decodeURIComponent(m[1]), decodeURIComponent(m[2]).replace(/\s+/g, ' ').trim()];
    return project && matter ? { project, matter } : null;
  } catch {
    return null; // a broken address (a lone "%")
  }
}

/**
 * The project's Matters panel, "" with no task. h: { t, esc, ref (an item's reference), row (an item and its group →
 * its line under its title: its status when its group has several, who does it, its run and pull request), when (a
 * date, relative), project (its id, for the folds kept open), settled (how many of its proposals the manager decides,
 * level 1) }. Each named matter opens its page, with its conversation and history.
 */
export function mattersHtml(list, h) {
  const { t, esc } = h;
  if (!list.length) return '';
  const fold = m => `<details class="matter${m.name ? '' : ' matter-loose'}" data-state="${m.state}" data-keep-open="matter:${esc(h.project)}:${esc(m.key)}">
      <summary><span class="matter-head"><span class="matter-name">${esc(m.name ?? t('No matter yet'))}</span>${matterState(m, h)}</span><span class="hint matter-parts">${matterParts(m, h)}</span></summary>
      <div class="matter-body">${m.name ? `<a class="matter-open" href="${esc(matterHash(h.project, m.name))}">${esc(t('Open the matter, with its conversation and history'))}</a>` : `<p class="hint">${esc(t('The manager gives each task its matter when it opens or triages it.'))}</p>`}${matterGroupsHtml(m, h)}</div>
    </details>`;
  const named = list.filter(m => m.name);
  const busy = named.filter(m => !m.calm);
  const calm = named.filter(m => m.calm);
  const loose = list.filter(m => !m.name);
  const calmFold = calm.length
    ? `<details class="matters-calm" data-keep-open="matters-calm:${esc(h.project)}"${busy.length ? '' : ' open'}><summary>${esc(t('Only ideas or quiet ({count})', { count: calm.length }))}</summary>${calm.map(fold).join('')}</details>`
    : '';
  // Why a project's ideas can be many: the level 1 proposals stay there, with the manager.
  const settled = h.settled ? `<p class="hint matters-note">${esc(t("Level 1 proposals are the manager's to decide ({count} in this project): they stay among each matter's ideas and don't reach you.", { count: h.settled }))}</p>` : '';
  return `<h2 class="section-title">${esc(t('Matters'))} ${count(named.length)}</h2>
    <div class="matters">${busy.map(fold).join('')}${calmFold}${loose.map(fold).join('')}</div>${settled}`;
}

/** The project's matters for a field's suggestions (a datalist): their names, the most pressing first. */
export const matterOptions = (list, esc) => list.filter(m => m.name).map(m => `<option value="${esc(m.name)}"></option>`).join('');

// ---------- A matter's thread (src/thread.mjs): what was said about it and what happened to its tasks ----------

// Tasks opened or approved one after the other by the same one, within this time of each other, make one line.
const TOGETHER_MS = 30 * 60_000;

/**
 * The thread's lines, oldest first: its events as they come, but the tasks opened or approved one after the other by
 * the same one make one line, { ...the first event, items: [each item] }.
 */
export function threadLines(events) {
  const lines = [];
  for (const e of events ?? []) {
    const last = lines.at(-1);
    if (['opened', 'approved'].includes(e.kind) && last?.kind === e.kind && last.by === e.by && Date.parse(e.at) - Date.parse(last.until) <= TOGETHER_MS) {
      last.items.push(e.item);
      last.until = e.at;
      continue;
    }
    lines.push(e.item ? { ...e, items: [e.item], until: e.at } : { ...e });
  }
  return lines;
}

const dayKey = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** A day's heading: Today, Yesterday, else its weekday and date. now: the clock (ms). */
export function dayHeading(at, { t, locale, now = Date.now() }) {
  const d = new Date(at);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayKey(d) === dayKey(new Date(now))) return t('Today');
  if (dayKey(d) === dayKey(yesterday)) return t('Yesterday');
  return d.toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' });
}

/** A sentence already translated, its words escaped and each {place} given as HTML. */
const put = (h, said, html = {}) => h.esc(said).replace(/\{(\w+)\}/g, (m, k) => (k in html ? html[k] : m));

// Who did it, as a sentence starts: you, the manager, the autopilot, Chiefmate, else an agent by its name ("" unknown).
const PEOPLE = ['owner', 'manager', 'autopilot', 'chiefmate'];
const whoOf = (by, h) => (({ owner: h.t('You'), manager: h.t('The manager'), autopilot: h.t('The autopilot'), chiefmate: h.t('Chiefmate') })[by]
  ?? (by && by !== 'outside' ? h.agent(by) : ''));

/** A line of the thread that is not a message: what happened, in words, with its tasks by their reference. */
function eventHtml(e, h) {
  const { t, esc } = h;
  const task = i => `<span class="num thread-ref">${esc(h.ref(i))}</span> ${esc(i.title)}`;
  const b = text => `<b>${esc(text)}</b>`;
  const who = whoOf(e.by, h);
  const many = e.items?.length > 1;
  const count = e.items?.length ?? 0;
  const list = many ? `<ul class="thread-tasks">${e.items.map(i => `<li>${task(i)}</li>`).join('')}</ul>` : '';
  // The places of a sentence: who did it (bold) and its task.
  const at = { who: b(who), task: e.item ? task(e.item) : '' };
  const hint = text => (text ? `<span class="hint thread-said">${esc(text)}</span>` : '');
  let said = '';
  let more = '';
  switch (e.kind) {
    case 'opened':
      // An agent's task is its proposal; the owner's, the manager's, or one opened with its run, went on the board.
      if (!who) said = many ? t('{count} tasks went on the board', { count }) : t('{task} went on the board');
      else if (PEOPLE.includes(e.by)) said = many ? t('{who} opened {count} tasks', { count }) : t('{who} opened {task}');
      else said = many ? t('{who} proposed {count} tasks', { count }) : t('{who} proposed {task}');
      break;
    case 'approved':
      if (!who) said = many ? t('{count} tasks were approved', { count }) : t('{task} was approved');
      else said = many ? t('{who} approved {count} tasks', { count }) : t('{who} approved {task}');
      break;
    case 'discarded':
      said = who ? t('{who} discarded {task}') : t('{task} was discarded');
      more = hint(e.reason);
      break;
    case 'done':
      said = t('{task} is done');
      break;
    case 'started':
      at.who = b(e.agent ? h.agent(e.agent) : '');
      said = e.agent ? t('{who} started {task}') : t('The run of {task} started');
      break;
    case 'ended':
      said = e.status === 'failed' ? t('The run of {task} failed') : e.status === 'canceled' ? t('The run of {task} was canceled') : t('The run of {task} ended');
      break;
    case 'merged':
      said = who ? t('{who} merged the work of {task}') : t('The work of {task} was merged');
      break;
    case 'dropped':
      said = who ? t('{who} discarded the work of {task}') : t('The work of {task} was discarded');
      break;
    case 'asked':
      at.who = b(t('The manager'));
      said = e.question.todo ? t('{who} asked you to act on {task}') : t('{who} asked you about {task}');
      more = hint(e.question.text);
      break;
    case 'answered':
      at.who = b(t('You'));
      at.answer = esc(e.answer ?? '');
      said = e.answer ? t('{who} answered "{answer}"') : t('{who} answered in your own words');
      more = hint(e.question.text) + (e.note ? `<span class="thread-note">${esc(e.note)}</span>` : '');
      break;
    case 'dismissed':
      at.who = b(t('You'));
      said = t('{who} set the question aside');
      more = hint(e.question.text);
      break;
    case 'closed':
      at.who = b(t('The manager'));
      said = e.by === 'chiefmate' ? t('The question closed by itself') : e.by === 'manager' ? t('{who} closed the question') : t('The question was closed');
      more = hint(e.question.text) + hint(e.reason);
      break;
    default:
      return '';
  }
  return `<div class="thread-event" data-kind="${esc(e.kind)}"><p class="thread-line"><span>${put(h, said, at)}</span><span class="hint thread-time">${esc(h.time(e.at))}</span></p>${list}${more}</div>`;
}

/** A message of the thread: the owner's or the manager's, with its time, and whether it still waits in the queue. */
function messageHtml(e, h) {
  const { t, esc } = h;
  const meta = [h.time(e.at), e.queued ? t('queued') : '', e.partial ? t('partial') : ''].filter(Boolean).join(' · ');
  return `<div class="thread-msg ${e.who === 'manager' ? 'manager' : 'you'}"><p class="thread-msg-head"><b>${esc(e.who === 'manager' ? h.manager : t('You'))}</b><span class="hint">${esc(meta)}</span></p><div class="msg-body">${h.body(e)}</div></div>`;
}

/**
 * A matter's thread, oldest first, by day: the messages about it and what happened to its tasks. h: { t, esc, locale,
 * now, ref (an item's reference), agent (an agent's name), manager (the manager's name), time (a date's hour), body
 * (a message's text as HTML) }.
 */
export function threadHtml(events, h) {
  const lines = threadLines(events);
  if (!lines.length) return `<p class="hint thread-empty">${h.esc(h.t('Nothing said or done about this matter yet. What you write here reaches the manager with the matter.'))}</p>`;
  let html = '';
  let last = '';
  for (const e of lines) {
    const day = dayKey(new Date(e.at));
    if (day !== last) html += `<p class="thread-day">${h.esc(dayHeading(e.at, h))}</p>`;
    last = day;
    html += e.kind === 'message' ? messageHtml(e, h) : eventHtml(e, h);
  }
  return html;
}
