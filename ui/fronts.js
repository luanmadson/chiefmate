// Parallel fronts in the app (src/fronts.mjs): a run marked by the owner or the manager may start while another run of
// its project goes on, in a copy of its own when the project's is busy. Never by default: the owner marks one with
// "Do now in parallel" in the queue's menu (POST /api/run/front, the owner's only), and takes the mark off there.
// Only how the app shows them: the tag with who marked it and why, why a marked run still waits, the files it may have
// in common with the other runs of its project (a warning, nothing is held) and the own copies kept for work not
// committed. With no run marked, every function gives what the app showed before. Tested in scripts/unit.mjs.

/** Whether a run is a parallel front: marked, or already working in a copy of its own. */
export const isFront = r => !!(r?.front?.by || r?.front?.dir);

/** Who marked a parallel front, in words. */
export const frontWho = (front, { t }) => (front?.by === 'owner' ? t('marked by you') : front?.by === 'manager' ? t('marked by the manager') : '');

/** The parallel front of a run in the app's state (state.fronts.runs: who, why, max_fronts, files in common), or null. */
export const frontOf = (id, fronts) => fronts?.runs?.find(f => f.id === id) ?? null;

/** The files a run may have in common with the other runs of its project, in one sentence ('' with none). */
export function overlapWords(overlap, { t }) {
  if (!overlap?.length) return '';
  return overlap.map(o => {
    const more = o.count > o.files.length ? o.count - o.files.length : 0;
    const files = o.files.slice(0, 5).join(', ');
    const rest = more + Math.max(0, o.files.length - 5);
    return rest
      ? t('Files in common with “{title}”: {files} and {count} more', { title: o.title, files, count: rest })
      : t('Files in common with “{title}”: {files}', { title: o.title, files });
  }).join('. ');
}

/** The tag of a parallel front, with who marked it and why on hover ('' for any other run). */
export function frontTag(r, { t, esc }) {
  if (!isFront(r)) return '';
  const who = frontWho(r.front, { t });
  const title = [who, r.front.reason ? t('Why: {reason}', { reason: r.front.reason }) : ''].filter(Boolean).join(' · ');
  return `<span class="tag front"${title ? ` title="${esc(title)}"` : ''}>${esc(t('Parallel front'))}</span>`;
}

/** Why a marked run of the queue still waits for its project (r.frontWait, src/queue.mjs frontWait), or ''. */
export function frontWaitWords(r, { t }) {
  const w = r?.frontWait;
  if (!w) return '';
  return w.why === 'off'
    ? t('Its project allows one run at a time (max_fronts 1): it waits for the run of its project, like any other.')
    : t('Its project already has {count} {count:run|runs} going on, its limit (max_fronts): it waits for one to end.', { count: w.going });
}

/**
 * The line under a parallel front, in the queue or going on: the tag, who marked it and why, why it still waits and
 * the files it may have in common with the other runs of its project. tag: the element ('span' in a table cell);
 * withTag: false where the tag already shows (queueTags). fronts: state.fronts. '' for any other run.
 */
export function frontLine(r, fronts, { t, esc, tag = 'span', withTag = true }) {
  if (!isFront(r)) return '';
  const f = frontOf(r.id, fronts);
  const words = [frontWho(r.front, { t }), r.front.reason ? t('why: {reason}', { reason: r.front.reason }) : ''].filter(Boolean).join(' · ');
  const wait = frontWaitWords(r, { t });
  const overlap = overlapWords(f?.overlap, { t });
  return `<${tag} class="front-line">${withTag ? frontTag(r, { t, esc }) : ''}${words ? `<span class="front-who">${esc(words)}</span>` : ''}</${tag}>`
    + (wait ? `<${tag} class="queue-why">${esc(wait)}</${tag}>` : '')
    + (overlap ? `<${tag} class="queue-why front-overlap">${esc(`${overlap}. ${t('Only a warning: both go on; a merge that conflicts goes to the conflict fix.')}`)}</${tag}>` : '');
}

/**
 * The queue menu's items for a parallel front (item: the menu's own button maker, (action, label) → html): "Do now in
 * parallel…" for a run not marked in a project that allows it (max_fronts above 1), and "Take out of the parallel
 * front" for a marked run that has no copy of its own yet. '' otherwise.
 */
export function frontMenuItems(r, item, { t }) {
  if (r?.front?.dir) return '';
  if (r?.front?.by) return item('front-off', t('Take out of the parallel front'));
  return (r?.maxFronts ?? 2) > 1 ? item('front-now', t('Do now in parallel…')) : '';
}

/**
 * Whether a marked run of the queue may start beside the n runs of its project going on: a parallel front that does
 * not wait for its project (frontWait) and whose project has room under max_fronts.
 */
export const joinsProject = (r, n) => !!r?.front?.by && !r.frontWait && n < (r.maxFronts ?? 2);

/** The line over the runs going on: as before, unless a parallel front is among them. */
export function runCountText(runs, max, { t }) {
  return runs.some(isFront)
    ? t('{count} of at most {max} runs at once, one per project besides the parallel fronts.', { count: runs.length, max })
    : t('{count} of at most {max} runs at once, one per project.', { count: runs.length, max });
}

/**
 * What "Do now in parallel" does, said before it is confirmed: it goes first and starts beside the runs of its
 * project going on (busy: how many), still within the runs at once and its account; the files it may have in common.
 */
export function frontNowText(r, { busy = 0, overlap = [], project = '', t }) {
  const parts = [busy
    ? t('“{title}” goes to the top of the queue and starts beside the run of {project} going on, in a copy of its own, as soon as there is room for one more run and its account allows it.', { title: r.title, project })
    : t('“{title}” goes to the top of the queue; when another run of {project} starts meanwhile, it does not wait for it.', { title: r.title, project })];
  parts.push(t('No other run waits for it. It uses more of the account: use it when something is urgent or blocks you.'));
  const common = overlapWords(overlap, { t });
  if (common) parts.push(`${common}. ${t('Only a warning: both go on; a merge that conflicts goes to the conflict fix.')}`);
  return parts.join(' ');
}

/** The own copies kept after their run ended, for work not committed (state.fronts.kept), as warnings ('' with none). */
export function keptHtml(kept, { t, esc, projectName = id => id }) {
  if (!kept?.length) return '';
  const text = k => (k.stray
    ? t('The parallel front “{title}” ({project}) left a folder that is not a worktree of the project in {dir}: Chiefmate does not remove it. Delete it once nothing in it is wanted.', { title: k.title, project: projectName(k.project), dir: k.dir })
    : t('The parallel front “{title}” ({project}) ended with work not committed: its own copy stays in {dir} until that is committed or discarded.', { title: k.title, project: projectName(k.project), dir: k.dir }));
  return kept.map(k => `<div class="queue-why front-kept" title="${esc(k.dir)}">${esc(text(k))}</div>`).join('');
}

/** What the queue's drawing must look at for parallel fronts (marks, waits, files in common, copies kept). */
export const frontsKey = (list, fronts) => JSON.stringify([list.filter(isFront).map(r => [r.id, r.front, r.frontWait ?? null]), list.map(r => r.maxFronts ?? null), fronts ?? null]);
