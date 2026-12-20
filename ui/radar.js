// The project radar's filters and order: what the owner picks above the ideas (a text, the statuses, a track, the
// scores, a period) and how they are sorted. Pure functions, so the unit tests can run them; app.js draws the screen.

export const RADAR_KEY = 'chiefmate.radar'; // the owner's choice, kept in this browser
export const RADAR_SORTS = ['potential', 'best', 'newest', 'updated', 'effort'];
export const RADAR_WHEN = ['created:7', 'created:30', 'created:90', 'updated:7', 'updated:30'];
export const NO_TRACK = '-'; // the track filter's value for the ideas with no prefix in their title
const DAY = 86400000;

export const RADAR_DEFAULTS = Object.freeze({ q: '', sort: 'potential', statuses: [], track: '', review: '', cell: '', potential: 0, effort: 0, risk: 0, when: '', open: null });

/** The stored choice, cleaned: anything unknown or broken falls back to the default. */
export function readRadarFilters(raw) {
  let saved = raw;
  if (typeof raw === 'string') {
    try {
      saved = JSON.parse(raw);
    } catch {
      saved = null;
    }
  }
  const s = saved && typeof saved === 'object' ? saved : {};
  const level = v => (Number.isInteger(v) && v >= 1 && v <= 5 ? v : 0);
  return {
    q: typeof s.q === 'string' ? s.q.slice(0, 80) : '',
    sort: RADAR_SORTS.includes(s.sort) ? s.sort : RADAR_DEFAULTS.sort,
    statuses: Array.isArray(s.statuses) ? [...new Set(s.statuses.filter(x => typeof x === 'string'))].slice(0, 8) : [],
    track: typeof s.track === 'string' ? s.track.slice(0, 40) : '',
    review: ['investigate', 'excluded', 'changed', 'unknown'].includes(s.review) ? s.review : '',
    cell: typeof s.cell === 'string' && /^[1-5]-[1-5]$/.test(s.cell) ? s.cell : '',
    potential: level(s.potential),
    effort: level(s.effort),
    risk: level(s.risk),
    when: RADAR_WHEN.includes(s.when) ? s.when : '',
    open: typeof s.open === 'boolean' ? s.open : null,
  };
}

/** The choice with every filter cleared: the order and the open panel stay. */
export const clearedFilters = f => ({ ...RADAR_DEFAULTS, statuses: [], sort: f.sort, open: f.open });

const plain = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * The idea's track: the prefix of its title before ":" ("Escola: agenda de provas" is in "Escola"), when it is short
 * (up to 4 words, 32 characters) and something follows it. '' when the title has none.
 */
export function trackOf(title) {
  const m = /^\s*([^:#]{2,32}?)\s*:\s+\S/.exec(String(title ?? ''));
  return m && m[1].split(/\s+/).length <= 4 ? m[1] : '';
}
const sameTrack = (a, b) => plain(a) === plain(b);

/** The tracks on the radar, the largest first, then the ideas with no track: [{ track, count }]. */
export function trackChoices(ideas) {
  const found = [];
  for (const i of ideas) {
    const track = trackOf(i.title);
    const known = found.find(x => sameTrack(x.track, track));
    if (known) known.count++;
    else found.push({ track, count: 1 });
  }
  const named = found.filter(x => x.track).sort((a, b) => b.count - a.count || a.track.localeCompare(b.track));
  const none = found.find(x => !x.track);
  return named.length ? [...named, ...(none ? [{ track: NO_TRACK, count: none.count }] : [])] : [];
}

/** The best bet: high potential counts twice, effort and risk count against it (from -8 to 8). */
export const bestScore = s => 2 * (s?.potential ?? 0) - (s?.effort ?? 0) - (s?.risk ?? 0);

const newest = (a, b) => (b.created ?? '').localeCompare(a.created ?? '') || b.id - a.id;
const byPotential = (a, b) =>
  b.scores.potential - a.scores.potential || a.scores.effort - b.scores.effort || a.scores.risk - b.scores.risk || newest(a, b);
const ORDERS = {
  potential: byPotential,
  best: (a, b) => bestScore(b.scores) - bestScore(a.scores) || byPotential(a, b),
  newest,
  updated: (a, b) => (b.updated ?? b.created ?? '').localeCompare(a.updated ?? a.created ?? '') || newest(a, b),
  effort: (a, b) => a.scores.effort - b.scores.effort || byPotential(a, b),
};
export const sortIdeas = (ideas, sort) => [...ideas].sort(ORDERS[sort] ?? byPotential);

// Only explicit classifications at the start of a summary count. Do not
// infer a decision from a score, a later mention or the owner's status.
export function reviewTag(idea) {
  const line = plain(idea.summary).trim().replace(/^(?:sem recomendacao|no recommendation)\s*·\s*\d{2}\/\d{2}\/\d{4}\.\s*/, '');
  if (/^(?:saiu das promissoras na revisao|removed from the shortlist)\b/.test(line)) return 'changed';
  if (/^(?:excluida na triagem|excluded at screening)\b/.test(line)) return 'excluded';
  if (/^(?:promissora para investigar|unica pista da rodada a investigar|promising for investigation)\s*(?:[.!]|$)/.test(line)) return 'investigate';
  return 'unknown';
}

export const scoreCell = idea => `${idea.scores?.potential}-${idea.scores?.effort}`;

/** Whether an idea passes every filter but the status (the discarded ones keep their own list). */
export function passes(idea, f, now = Date.now(), tracks = null) {
  const s = idea.scores ?? {};
  if (f.review && reviewTag(idea) !== f.review) return false;
  if (f.potential && s.potential < f.potential) return false;
  if (f.effort && s.effort > f.effort) return false;
  if (f.risk && s.risk > f.risk) return false;
  if (f.track && (!tracks || tracks.some(x => sameTrack(x.track, f.track)))) {
    const track = trackOf(idea.title);
    if (f.track === NO_TRACK ? track : !sameTrack(track, f.track)) return false;
  }
  if (f.when) {
    const [field, days] = f.when.split(':');
    const at = Date.parse(idea[field] ?? idea.created ?? '');
    if (!(at >= now - Number(days) * DAY)) return false;
  }
  // every word of the search, in any order, in the title, the summary or the number ("#12")
  const words = plain(f.q).split(/\s+/).filter(Boolean);
  const text = plain(`${idea.title} ${idea.summary} #${idea.id}`);
  return words.every(w => text.includes(w));
}

/** How many filters are in use (the order is not a filter). A track gone from the radar doesn't count. */
export function filtersInUse(f, tracks = []) {
  const track = f.track && tracks.some(x => sameTrack(x.track, f.track));
  return [f.q.trim(), f.statuses.length, track, f.review, f.cell, f.potential, f.effort, f.risk, f.when].filter(Boolean).length;
}

/**
 * What the radar shows: the cards (every status but discarded, or the statuses picked), the discarded ideas for the
 * list at the bottom (when no status is picked, or "discarded" is), both in the order chosen, and the counts.
 */
export function radarView(ideas, f, now = Date.now()) {
  const tracks = trackChoices(ideas);
  const kept = sortIdeas(ideas.filter(i => passes(i, f, now, tracks)), f.sort);
  const picked = s => (f.statuses.length ? f.statuses.includes(s) : s !== 'discarded');
  const grid = kept.filter(i => i.status !== 'discarded' && picked(i.status));
  const cards = f.cell ? grid.filter(i => scoreCell(i) === f.cell) : grid;
  const discarded = !f.statuses.length || f.statuses.includes('discarded') ? kept.filter(i => i.status === 'discarded' && (!f.cell || scoreCell(i) === f.cell)) : [];
  return { cards, discarded, tracks, grid, shown: cards.length + discarded.length, total: ideas.length, inUse: filtersInUse(f, tracks) };
}
