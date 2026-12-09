// The design's marks: each project a color, in the tile of its code and in its tasks' numbers; each state a color and
// an icon (amber with a flag waits for you, blue turning runs now, green is done, red is an error, the rest gray). Pure:
// whoever draws them passes esc, and the icons are the sprite at the top of ui/index.html.

/** The projects' hues, checked against color blindness on the six bases: the n-th project of the settings takes the n-th. */
export const PROJECT_HUES = ['#00ab89', '#737ade', '#df7a32', '#c3518d', '#83af3e', '#9256b3', '#46abd4', '#c46dbd'];

const HEX = /^#[0-9a-f]{6}$/i;

/** A project's color: its own ("color" in its settings, #rrggbb), else the hue of its place in the settings; null when unknown. */
export function projectHue(id, projects = []) {
  const i = (projects ?? []).findIndex(p => p.id === id);
  if (i < 0) return null;
  const own = projects[i].color;
  return HEX.test(own ?? '') ? own : PROJECT_HUES[i % PROJECT_HUES.length];
}

/** The attribute that gives an element its project's color (--pc), or '' with none. */
export const hueStyle = hue => (HEX.test(hue ?? '') ? ` style="--pc:${hue}"` : '');

/** One icon of the sprite ("i-<name>" in ui/index.html); "spin" turns it. */
export const icon = (name, cls = '') => `<svg class="ic${cls ? ` ${cls}` : ''}" aria-hidden="true"><use href="#i-${name}"/></svg>`;

/** A project's code in its tile, in its color: "sm" in a line of text, "big" at the head of its page. */
export const tileHtml = (code, hue, esc, cls = '') => `<span class="tile${cls ? ` ${cls}` : ''}"${hueStyle(hue)} aria-hidden="true">${esc(code ?? '')}</span>`;

/**
 * Each state's icon: yours (a flag), running (turning), in the queue (a clock), ready on this computer, waiting for
 * someone else, stopped with nothing asked, an idea, done, failed, canceled.
 */
export const STATE_ICONS = { you: 'flag', run: 'run', queue: 'clock', wait: 'pc', ext: 'team', gap: 'warn', idea: 'idea', done: 'check', ok: 'check', fail: 'warn', off: 'x' };

const stateIcon = kind => icon(STATE_ICONS[kind] ?? 'info', kind === 'run' ? 'spin' : '');

/** A state's word in its color, after its icon. */
export const stateMark = (kind, word, esc) => `<span class="st ${kind}">${stateIcon(kind)}${esc(word)}</span>`;

/** A line of facts, each in its state's color and icon: [[kind, text], …]. */
export const metaItems = (list, esc) => (list ?? []).map(([kind, text, name]) => `<span class="mi ${kind}">${name ? icon(name) : stateIcon(kind)}${esc(text)}</span>`).join('');

/** A run's state for its mark: running, in the queue, done, canceled, or failed. */
export const runKind = status => ({ running: 'run', queued: 'queue', done: 'ok', canceled: 'off' })[status] ?? 'fail';

/** A run's lead mark in a row: its state's icon in its color. */
export const runLead = status => {
  const kind = runKind(status);
  const cls = { run: 'runc', ok: 'okc', fail: 'failc' }[kind] ?? '';
  return `<span class="lead${cls ? ` ${cls}` : ''}">${icon({ run: 'run', queue: 'clock', ok: 'check', off: 'x' }[kind] ?? 'warn', kind === 'run' ? 'spin' : '')}</span>`;
};

/**
 * When, short, as a row's right column says it: the hour today; yesterday or tomorrow with the hour; a weekday and the
 * hour within the next week; else the day and month. h: { t, locale, now (the clock, ms) }.
 */
export function whenAt(iso, { t, locale, now = Date.now() }) {
  const d = new Date(iso ?? NaN);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const hm = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const day = x => new Date(x).toDateString();
  const shift = n => { const x = new Date(now); x.setDate(x.getDate() + n); return x; };
  if (day(d) === day(now)) return hm;
  if (day(d) === day(shift(-1))) return t('yesterday {time}', { time: hm });
  if (day(d) === day(shift(1))) return t('tomorrow {time}', { time: hm });
  const ahead = (d.getTime() - now) / 86_400_000;
  if (ahead > 0 && ahead < 7) return `${d.toLocaleDateString(locale, { weekday: 'short' }).replace('.', '')} ${hm}`;
  return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
}

/** A name without what follows it in parentheses: "Paulo (Writer)" → "Paulo". */
export const shortName = name => String(name ?? '').replace(/\s*\(.*\)\s*$/, '').trim() || String(name ?? '');

/** A title without its project's name before it ("Acervo: levar…" in Acervo's group: "Levar…"), its first letter capital. */
export function bareTitle(title, name, locale) {
  const s = String(title ?? '');
  const pre = name ? `${name}:` : '';
  const rest = pre && s.startsWith(pre) ? s.slice(pre.length).trimStart() : s;
  return rest.charAt(0).toLocaleUpperCase(locale) + rest.slice(1);
}

/** A run's steps as the track the design draws: one bar each, done green, running blue; under it who, turning or checked. */
export function stepsHtml(steps, { esc, name, t }) {
  if (!steps?.length) return '';
  const mark = s => (s.status === 'done' ? icon('check') : s.status === 'running' ? icon('run', 'spin') : '');
  return `<div class="steps">${steps.map(s => `<span class="sg ${esc(s.status ?? '')}"><i></i><small>${mark(s)}${esc(shortName(name(s.agent)))}${s.review ? esc(`, ${t('review')}`) : ''}</small></span>`).join('')}</div>`;
}

/** A list in words, in the language's way: "a, b e c". */
export const andList = (list, locale) => new Intl.ListFormat(locale, { type: 'conjunction' }).format((list ?? []).map(String));
