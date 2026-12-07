// The archive of the projects set aside (hibernated or retired, src/standing.mjs): what is theirs leaves each screen's
// default view for one folded section at the screen's end, "Archived (N)", where it stays whole and actionable (a
// delivery or a card keeps Approve and Discard). One helper for every screen: which project is archived, the badge of
// its state, and the folded section, whose summary is the screen's only "Show archived". Pure: ui/app.js and
// ui/deliveries.js draw with it, scripts/unit.mjs tests it.

/** The states of a project set aside. */
export const SET_ASIDE = ['hibernated', 'retired'];

/** The projects set aside, from the state's projects (each with its "standing"): Map id -> { state, since, reason }. */
export function archivedProjects(projects = []) {
  return new Map((projects ?? []).filter(p => SET_ASIDE.includes(p?.standing?.state)).map(p => [p.id, p.standing]));
}

/** [the active ones, the archived ones] of a list, in its order; "projectOf" tells each one's project. */
export function splitArchived(list, projectOf, archived) {
  const active = [];
  const aside = [];
  for (const x of list ?? []) (archived.has(projectOf(x)) ? aside : active).push(x);
  return [active, aside];
}

/** The badge's word: Hibernated, Retired, or Suspended (a mission suspended in an active project). */
export const standingWord = (state, t) => ({ hibernated: t('Hibernated'), retired: t('Retired'), suspended: t('Suspended') })[state] ?? '';

/** What the badge tells on a tap: since when and why ("date" formats a day; either part may be missing). */
export function standingMore(s, { t, date }) {
  const since = s?.since ? t('Since {date}.', { date: date(s.since) }) : '';
  return [since, s?.reason ?? ''].filter(Boolean).join(' ');
}

/**
 * A state's badge (s: { state, since, reason }; state "hibernated", "retired" or "suspended"). Its word always shows, in
 * a tag of its own (.standing-word: on a phone the line around it is a finger's height, the tag stays small); since
 * when and why open on a tap (a <details>, as the app's help). "plain": a <span> with all of it in its title, for a
 * place a tap can't take (inside a link or a button). Empty for an active one.
 */
export function standingBadge(s, { t, esc, date, plain = false }) {
  const word = standingWord(s?.state, t);
  if (!word) return '';
  const more = standingMore(s, { t, date });
  const tag = `<span class="standing-word">${esc(word)}</span>`;
  if (plain || !more) return `<span class="standing-badge" data-standing="${esc(s.state)}"${more ? ` title="${esc(`${word}. ${more}`)}"` : ''}>${tag}</span>`;
  return `<details class="standing-badge" data-standing="${esc(s.state)}"><summary>${tag}</summary><span class="standing-more">${esc(more)}</span></details>`;
}

/**
 * The screen's one folded section, at its end: "Archived (N)" (another "label", its whole text, where that name is
 * taken: the board's own archive in Planning, the notices' in In progress), "Show archived" to open it. "count": how many things are in it; its
 * html never counts in the screen's own numbers. Kept open across drawings (data-keep-open, draw in ui/app.js). Empty
 * with nothing in it.
 */
export function archiveFold(key, count, html, { t, esc, label = null }) {
  if (!count) return '';
  const name = label ?? t('Archived ({count})', { count });
  return `<details class="archive-fold" data-archive="${esc(key)}" data-keep-open="archive:${esc(key)}">
      <summary><span class="archive-name">${esc(name)}</span><span class="archive-toggle"><span class="when-closed">${esc(t('Show archived'))}</span><span class="when-open">${esc(t('Hide'))}</span></span></summary>
      <div class="archive-body">${html}</div>
    </details>`;
}

const plain = s => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Whether a name (a radar idea's track, "Name: ...") is an archived project's: its id or its name ("nameOf"), the case
 * and the accents aside.
 */
export function archivedName(text, archived, nameOf = id => id) {
  const said = plain(text);
  return !!said && [...archived.keys()].some(id => plain(id) === said || plain(nameOf(id)) === said);
}
