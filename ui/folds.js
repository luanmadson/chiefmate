// Phones: what folds into one line, opened with a tap, each choice kept on the device ("chiefmate.folds"). Pure: ui/app.js
// keeps the choices and draws, ui/style.css shows the lines on phones only (the Audience detail's on every screen),
// scripts/unit.mjs tests this.

/**
 * The app's own folds and how each starts (true: folded). A project's crew in the Crew section ("crew:<id>") and each
 * part of the Audience section's detail ("audience:<part>", on every screen) start folded.
 */
export const FOLD_DEFAULTS = { top: false, queue: true, calls: true, project: true, steer: true, lives: true };
const CREW = /^(crew|audience):[\w.-]+$/;

/** The choices kept, without what is not a fold or is not a choice (a value spoiled by hand). */
export const readFolds = saved => ({
  ...FOLD_DEFAULTS,
  ...Object.fromEntries(Object.entries(saved && typeof saved === 'object' ? saved : {}).filter(([name, on]) => typeof on === 'boolean' && (name in FOLD_DEFAULTS || CREW.test(name)))),
});

/** Whether a block is folded: the choice kept, or how it starts. */
export const isFolded = (folds, name) => folds[name] ?? FOLD_DEFAULTS[name] ?? true;

/** The line's button. aria-expanded is set apart (applyFolds in ui/app.js), so a tap alone never draws it again. */
const line = (name, { level = '', mark, title, under, t, esc }) => `<button type="button" class="fold-line" data-fold="${esc(name)}" aria-expanded="false"${level ? ` data-level="${level}"` : ''}>
      ${mark}<span class="fold-line-text"><span class="fold-line-name">${esc(title)}</span><span class="fold-line-under">${under}</span></span><span class="fold-line-toggle" aria-hidden="true"><span class="when-closed">${esc(t('Open'))}</span><span class="when-open">${esc(t('Close'))}</span></span>
    </button>`;
const needsMark = (count, urgent) => `<span class="fold-line-count"${urgent ? ' data-urgent' : ''} aria-hidden="true">${count || '!'}</span>`;

/**
 * A project's crew in one line: what needs the owner first, then who is at work, then how many agents. pulse: the
 * project's (src/pulse.mjs) or null; proposals: the manager's proposals about its agents that wait for the owner.
 */
export function crewLine({ project, name, agents, pulse = null, proposals = 0, nameOf }, { t, esc }) {
  const needs = pulse?.needs.count ?? 0;
  const urgent = !!pulse?.needs.urgent;
  const working = [...new Set((pulse?.crew ?? []).map(r => (r.agent ? nameOf(r.agent) : t('preparing'))))];
  const live = (pulse?.live ?? []).length;
  const parts = [
    needs ? `<strong>${esc(t('Needs you: {count}', { count: needs }))}</strong>` : proposals ? `<strong>${esc(t("{count} {count:proposal|proposals} of the manager waiting for you", { count: proposals }))}</strong>` : '',
    working.length ? `<span class="working">${esc(t('At work: {who}', { who: working.join(', ') }))}</span>` : '',
    live ? esc(t('{count} live {count:session|sessions}', { count: live })) : '',
    working.length || live ? '' : esc(t('No one at work')),
    esc(agents === 1 ? t('1 agent') : t('{count} agents', { count: agents })),
  ].filter(Boolean);
  const waits = needs || proposals;
  return line(`crew:${project}`, { level: waits ? (urgent ? 'urgent' : 'important') : '', mark: waits ? needsMark(needs || proposals, urgent) : '', title: name, under: parts.join(' · '), t, esc });
}

/**
 * The Focus block's projects (In progress) in one line: how many, how many at work and how many on pause; "areas":
 * the owner's sections among them ([name, how many]), each said after, so the line tells the cards are grouped.
 */
export function projectsLine({ projects, working = 0, paused = 0, areas = [] }, { t, esc }) {
  const parts = [
    working ? `<span class="working">${esc(t('{count} at work', { count: working }))}</span>` : esc(t('No one at work')),
    paused ? esc(t('{count} paused', { count: paused })) : '',
    ...areas.map(([area, count]) => esc(t('{count} in {area}', { count, area }))),
  ].filter(Boolean);
  return line('steer', { title: `${t('Projects')} (${projects})`, under: parts.join(' · '), mark: '', t, esc });
}

/** A project's live sessions in one line, over the conversation of one: the others' states are said in it. */
export function sessionsLine({ open, earlier = 0, others = [] }, { t, esc }) {
  const parts = [...others.map(x => `${x.waits ? '<strong>' : ''}${esc(`${x.name}: ${x.word}`)}${x.waits ? '</strong>' : ''}`), others.length ? '' : esc(t('{count} live {count:session|sessions}', { count: open })), earlier ? esc(`${t('Earlier')}: ${earlier}`) : ''].filter(Boolean);
  return line('lives', { level: others.some(x => x.waits) ? 'important' : '', title: t('Live sessions'), under: parts.join(' · '), mark: '', t, esc });
}

/** A part of a project's audience in one line (ui/audience.js): its name and its main point (HTML, escaped by the caller). */
export function audienceLine({ part, title, under }, { t, esc }) {
  return line(`audience:${part}`, { title, under, mark: '', t, esc });
}

/** A project's header in one line, inside its tabs: its state's mark, its name and its situation in words. */
export function projectLine({ name, word, level = '', mark = '', needs = 0, urgent = false }, { t, esc }) {
  return line('project', { level, mark: needs ? needsMark(needs, urgent) : mark, title: name, under: needs ? `<strong>${esc(word)}</strong>` : esc(word), t, esc });
}
