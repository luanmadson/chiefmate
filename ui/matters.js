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

const key = name => String(name ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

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

/**
 * The project's Matters panel, "" with no task. h: { t, esc, ref (an item's reference), row (an item and its group →
 * its line under its title: its status when its group has several, who does it, its run and pull request), when (a
 * date, relative), project (its id, for the folds kept open), settled (how many of its proposals the manager decides,
 * level 1) }.
 */
export function mattersHtml(list, h) {
  const { t, esc } = h;
  if (!list.length) return '';
  const words = headings(t);
  const count = n => `<span class="num">${n}</span>`;
  // Its parts: how many of each open group; a matter with only closed tasks, how many.
  const parts = m => {
    const open = GROUPS.filter(([k]) => k !== 'closed' && m.groups[k]?.length).map(([k]) => part(t, k, m.groups[k].length));
    const all = open.length ? open : [part(t, 'closed', m.groups.closed?.length ?? 0)];
    return [...all, m.last ? t('Last activity {when}', { when: h.when(m.last) }) : ''].filter(Boolean).map(esc).join(' · ');
  };
  const task = (item, k) => `<li class="matter-task"><span class="num matter-ref">${esc(h.ref(item))}</span><span class="matter-task-main"><span class="primary">${esc(item.title)}</span>${h.row(item, k)}</span></li>`;
  const group = (m, k) => {
    const items = m.groups[k] ?? [];
    if (!items.length) return '';
    if (k !== 'closed') return `<div class="matter-group" data-group="${k}"><div class="label">${esc(words[k])} ${count(items.length)}</div><ul class="matter-tasks">${items.map(i => task(i, k)).join('')}</ul></div>`;
    const rest = items.length - CLOSED_SHOWN;
    return `<details class="matter-group matter-closed" data-group="closed" data-keep-open="matter-closed:${esc(h.project)}:${esc(m.key)}"><summary class="label">${esc(words.closed)} ${count(items.length)}</summary>
      <ul class="matter-tasks">${items.slice(0, CLOSED_SHOWN).map(i => task(i, k)).join('')}</ul>${rest > 0 ? `<p class="hint">${esc(t('And {count} more in Planning.', { count: rest }))}</p>` : ''}</details>`;
  };
  const fold = m => `<details class="matter${m.name ? '' : ' matter-loose'}" data-state="${m.state}" data-keep-open="matter:${esc(h.project)}:${esc(m.key)}">
      <summary><span class="matter-head"><span class="matter-name">${esc(m.name ?? t('No matter yet'))}</span>${m.name ? `<span class="state state-${TONES[m.state] ?? 'neutral'}">${esc(states(t)[m.state])}</span>` : ''}</span><span class="hint matter-parts">${parts(m)}</span></summary>
      <div class="matter-body">${m.name ? '' : `<p class="hint">${esc(t('The manager gives each task its matter when it opens or triages it.'))}</p>`}${GROUPS.map(([k]) => group(m, k)).join('')}</div>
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
