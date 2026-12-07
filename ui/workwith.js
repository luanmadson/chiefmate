// "Work now" with an agent the owner chooses (src/worknow.mjs callableAgents, in state.charge.<project>.work.agents):
// the project page's choice, each agent's button in the Crew view and the question before ending another agent's
// session. Pure: ui/app.js draws them and calls Chiefmate, scripts/workwith-ui.test.mjs tests this.

/** The agents the owner can call to work now in a project (the agent in charge first), as the state lists them. */
export const callableOf = (state, project) => state?.charge?.[project]?.work?.agents ?? [];

/** The agent a key or a crew id names among those callable, or null. */
export const callableAgent = (list, key) => (list ?? []).find(a => a.key === key || a.member === key) ?? null;

/** A task of the agent's, going on in the project, whose live conversation the owner can open; else null. */
export const taskOf = a => (a?.tasks ?? []).find(x => x.talk) ?? null;

/**
 * What choosing the agent does, in one plain line: the task's conversation (the one it is at work on), back to the
 * session open with it, or a new session in the owner's clone.
 */
export function pickHint(a, { t }) {
  const task = taskOf(a);
  const more = (a.tasks ?? []).filter(x => x.talk).length - 1;
  if (task) return more > 0 ? t('At work on "{task}" and {count} more: you choose the task, then talk with it there', { task: task.title, count: more })
    : t('At work on "{task}": opens that task\'s conversation', { task: task.title });
  if (a.session) return t('Your session with {name} is open: back to it', { name: t(a.name).split(' (')[0] });
  return t('Acts with you in your clone, with its memory and instructions here');
}

// A specialty longer than this (a base agent's whole role, say) gives way to its title in the list.
const SHORT_SPECIALTY = 64;

/** Who the agent is, in a few words: its specialty (else its title), and "in charge" for the default one. */
export function pickWho(a, { t }) {
  const specialty = a.specialty ? t(a.specialty) : '';
  const what = specialty && (specialty.length <= SHORT_SPECIALTY || !a.role) ? specialty : a.role ? t(a.role) : '';
  return [a.inCharge ? (a.lead ? t('Team lead, in charge of this project') : t('In charge of this project')) : '', what].filter(Boolean).join(' · ');
}

/**
 * The choice's list: one button per agent, its portrait (chip: the agent's face, drawn by the app), name and who it is;
 * the one at work on a task or with its session open, what choosing it does (the dialog's own line says the rest).
 * noClone: the disabled attribute and its reason, for the agents that would need the owner's clone.
 */
export function pickListHtml(list, { t, esc, chip, noClone = '' }) {
  return list.map(a => {
    const task = taskOf(a);
    const mark = task ? 'task' : a.session ? 'open' : a.inCharge ? 'charge' : '';
    const tag = task ? t('At work') : a.session ? t('Session open') : a.inCharge ? t('Default') : '';
    // a new session needs the owner's clone; a task's conversation or the session open don't
    const off = task || a.session ? '' : noClone;
    return `<button type="button" class="action-big work-pick" data-pick-agent="${esc(a.key)}" title="${esc(pickHint(a, { t }))}"${mark ? ` data-mark="${mark}"` : ''}${off}>
      <span class="action-title">${chip(a)}<span class="work-pick-name">${esc(t(a.name))}</span>${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</span>
      ${pickWho(a, { t }) ? `<span class="action-hint work-pick-who">${esc(pickWho(a, { t }))}</span>` : ''}
      ${mark === 'task' || mark === 'open' ? `<span class="action-hint work-pick-does">${esc(pickHint(a, { t }))}</span>` : ''}
    </button>`;
  }).join('');
}

/**
 * The project page's "with whom" arrow, on Work now's right: it opens the list of the crew (the first names in its
 * tip); '' with only the agent in charge (there is no one else to choose).
 */
export function pickArrowHtml(list, { t, esc }) {
  if (list.length < 2) return '';
  const others = list.filter(a => !a.inCharge);
  const names = others.slice(0, 3).map(a => t(a.name).split(' (')[0]);
  const who = others.length > 3 ? t('{names} and {count} more', { names: names.join(', '), count: others.length - 3 }) : names.join(', ');
  const label = t('Work now with another agent: {names}', { names: who });
  return `<button type="button" class="action-arrow work-pick-open" data-work-pick aria-haspopup="dialog" aria-label="${esc(label)}" title="${esc(label)}"><svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 6 8 10.5 12.5 6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>`;
}

/**
 * The agent's own button on its card (Crew view), or '': "Talk with <name>" to the task it is at work on, "Back to the
 * session with <name>" when theirs is open, else "Work now with <name>". Not for the manager nor an inactive agent, nor
 * where the owner has no clone (noClone: the disabled attribute and its reason, as on the project page).
 */
export function cardActionHtml(a, project, { t, esc, noClone = '' }) {
  if (!a || a.member === 'manager') return '';
  const name = t(a.name).split(' (')[0];
  const task = taskOf(a);
  const attrs = `data-work-member="${esc(a.key)}" data-work-project="${esc(project)}"`;
  if (task) return `<button type="button" class="button secondary small" ${attrs} data-work-run="${esc(task.run)}" title="${esc(`"${task.title}"`)}">${esc(t('Talk with {agent}', { agent: name }))}</button>`;
  if (a.session) return `<button type="button" class="button secondary small" ${attrs}>${esc(t('Back to the session with {name}', { name }))}</button>`;
  return `<button type="button" class="button secondary small" ${attrs}${noClone}>${esc(t('Work now with {name}', { name }))}</button>`;
}

/**
 * The question when another agent's "Work now" session is open in the project ({ switch } from /api/work-now): one
 * session at a time, since they share the owner's clone. { title, text, back, yes }.
 */
export function switchTexts(sw, { t }) {
  const from = t(sw.memberName ?? sw.member ?? '').split(' (')[0] || t('the other agent');
  const to = t(sw.toName ?? sw.to ?? '').split(' (')[0];
  return {
    title: t('Your session with {from} is open', { from }),
    text: t("One Work now session per project at a time: they share your clone. {from}'s ends with its summary kept, and {to} starts from it; what {from} left uncommitted stays in the folder.", { from, to }),
    back: t('Back to {from}', { from }),
    yes: t("End {from}'s and open with {to}", { from, to }),
  };
}
