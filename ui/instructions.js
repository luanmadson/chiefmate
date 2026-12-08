// The instructions' history in the app (src/instructions.mjs, GET /api/instructions): every change to what the agents
// are told, newest first, the way a desktop git client shows its history. The list (a one-line summary of what changed
// and where, who made it, when, why and where it came from) and, beside it, the change: only the regions that changed,
// with a few lines around them, side by side (before | after) or as marked lines (removed "-", added "+"). On a phone,
// the list, then the change on a screen of its own, always as marked lines, long lines wrapped.
// Two places draw it, each in a container of its own: the Instructions tab of Deliveries (#instructions,
// #instructions/<id>, filtered with ?project=<id>&agent=<key>) and a project's Context tab (that project's, in place).
// ui/app.js passes what it needs (Instructions' ui); the rules are pure functions, tested in scripts/unit.mjs.

import { fill } from './i18n.js';

/** The filter's value for the changes that hold for every project (the base texts, the general crew's). */
export const NO_PROJECT = '-';
/** At most this many are read at once (the route's own limit): the newest. */
export const LIMIT = 200;
/** The list read again after this long while it is on screen. */
const FRESH_MS = 60_000;
const MODE_KEY = 'chiefmate.instructions.mode';

const ID = /^[a-f0-9]{8}$/;

/** The Instructions tab's address: { id, project, agent } ("#instructions[/<id>][?project=&agent=]"), or null. */
export function instructionsAddress(hash) {
  const m = /^#instructions(?:\/([^?]*))?(?:\?(.*))?$/.exec(hash ?? '');
  if (!m) return null;
  const q = new URLSearchParams(m[2] ?? '');
  return { id: ID.test(m[1] ?? '') ? m[1] : null, project: q.get('project') || null, agent: q.get('agent') || null };
}

/** The address of the tab with a change open and a filter: "#instructions/<id>?project=<id>&agent=<key>". */
export function instructionsHash({ id = null, project = null, agent = null } = {}) {
  const q = new URLSearchParams();
  if (project) q.set('project', project);
  if (agent) q.set('agent', agent);
  const query = q.toString();
  return `#instructions${id && ID.test(id) ? `/${id}` : ''}${query ? `?${query}` : ''}`;
}

/** Whether a change is in the filter: its project (NO_PROJECT: one for every project) and its agent. */
export const inFilter = (e, { project = null, agent = null } = {}) =>
  (!project || (project === NO_PROJECT ? !e?.scope?.project : e?.scope?.project === project)) && (!agent || e?.scope?.agent === agent);

/** The changes shown: in the filter, the ones opened here since the list was read ("read": their ids) no longer new. */
export const changesOf = (entries, { project = null, agent = null, read = new Set() } = {}) => (entries ?? [])
  .filter(e => inFilter(e, { project, agent }))
  .map(e => (e.new && read.has(e.id) ? { ...e, new: false } : e));

/** The new and total counts of a list. */
export const changeCounts = list => ({ total: list.length, new: list.filter(e => e.new).length });

/**
 * The filter's choices, each with its counts ([{ id, total, new }]): the projects, counted on the changes of the agent
 * picked, and the agents, counted on the project picked. The one picked stays among them even with none. NO_PROJECT
 * comes last, the rest in the order of "name".
 */
export function filterChoices(entries, { project = null, agent = null } = {}, name = { project: x => x, agent: x => x }) {
  const tally = (list, keyOf) => {
    const have = new Map();
    for (const e of list) {
      const key = keyOf(e);
      if (!key) continue;
      const c = have.get(key) ?? { id: key, total: 0, new: 0 };
      c.total++;
      if (e.new) c.new++;
      have.set(key, c);
    }
    return have;
  };
  const projects = tally((entries ?? []).filter(e => inFilter(e, { agent })), e => e.scope?.project ?? NO_PROJECT);
  const agents = tally((entries ?? []).filter(e => inFilter(e, { project })), e => e.scope?.agent ?? null);
  if (project && !projects.has(project)) projects.set(project, { id: project, total: 0, new: 0 });
  if (agent && !agents.has(agent)) agents.set(agent, { id: agent, total: 0, new: 0 });
  const sorted = (map, label) => [...map.values()].sort((a, b) => Number(a.id === NO_PROJECT) - Number(b.id === NO_PROJECT) || String(label(a.id)).localeCompare(String(label(b.id))));
  return { projects: sorted(projects, name.project), agents: sorted(agents, name.agent) };
}

/** Who made a change: { kind: owner | manager | agent | outside, agent (the portrait's agent, or null), likely }. */
export function whoOf(e) {
  const by = String(e?.by ?? '');
  if (by === 'owner') return { kind: 'owner', agent: null, likely: false };
  if (by === 'manager') return { kind: 'manager', agent: 'manager', likely: !!e.inferred };
  if (by.startsWith('agent:') && by.length > 6) return { kind: 'agent', agent: by.slice(6), likely: !!e.inferred };
  return { kind: 'outside', agent: null, likely: false };
}

/** How it was changed, in words: in the app, on the command line, by hand in the settings, by a commit, in the builder's document. */
export function viaWord(via, t = fill) {
  return {
    app: t('in the app'), cli: t('on the command line'), file: t('by hand in the settings'), git: t('by a commit'), builder: t("in the prompt builder's document"),
  }[via] ?? '';
}

/**
 * Where a change came from, as links ([{ what, label, href, external, open }]): its run (its page), its pull request
 * (the run's, when known: "pr(n)" gives its address, else no address), its board item and the audit proposal it applied
 * ("open": the document in the file viewer, when it is on this computer). Only http(s) addresses go out.
 */
export function originLinks(e, { t = fill, run = () => null } = {}) {
  const links = [];
  const ref = e?.ref ?? {};
  if (typeof ref.run === 'string' && ref.run) {
    const r = run(ref.run);
    links.push({ what: 'run', label: r?.title ? t('Run: {title}', { title: r.title }) : t('Run {id}', { id: ref.run }), href: `#log/${encodeURIComponent(ref.run)}` });
  }
  const prNumber = ref.pr ?? e?.git?.pr;
  if (Number.isInteger(prNumber)) {
    const url = ref.run ? run(ref.run)?.pr : null;
    links.push({ what: 'pr', label: t('PR #{n}', { n: prNumber }), href: typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null, external: true });
  }
  if (Number.isInteger(ref.plan)) links.push({ what: 'plan', label: t('Board item #{n}', { n: ref.plan }), href: '#planning' });
  const audit = e?.audit;
  if (audit?.proposal) {
    const doc = String(audit.path ?? '').split('/').pop() || String(audit.library ?? '');
    links.push({ what: 'audit', label: t('Audit proposal {proposal} ({document})', { proposal: audit.proposal, document: doc }), href: null, open: typeof audit.open?.path === 'string' ? { path: audit.open.path } : null });
  }
  return links;
}

/** A region's lines with their numbers in each text: [{ op, text, a (before's number, none for "+"), b (after's, none for "-") }]. */
export function markedRows(hunk) {
  let a = Number(hunk?.before) || 1;
  let b = Number(hunk?.after) || 1;
  return (hunk?.lines ?? []).map(([op, text]) => {
    const row = { op, text: String(text ?? ''), a: op === '+' ? null : a, b: op === '-' ? null : b };
    if (op !== '+') a++;
    if (op !== '-') b++;
    return row;
  });
}

/**
 * A region side by side: [{ left, right }], each a row of markedRows or null. A line that stayed is on both sides; a
 * run of changed lines puts its removed lines on the left and its added ones on the right, paired from the top.
 */
export function splitRows(hunk) {
  const rows = [];
  const marked = markedRows(hunk);
  for (let i = 0; i < marked.length;) {
    if (marked[i].op === ' ') {
      rows.push({ left: marked[i], right: marked[i] });
      i++;
      continue;
    }
    const out = [];
    const into = [];
    while (i < marked.length && marked[i].op !== ' ') (marked[i].op === '-' ? out : into).push(marked[i++]);
    for (let k = 0; k < Math.max(out.length, into.length); k++) rows.push({ left: out[k] ?? null, right: into[k] ?? null });
  }
  return rows;
}

/** The lines a region shows, in the text after the change (or before, when it only removed): { from, to, after }. */
export function hunkRange(hunk) {
  const rows = markedRows(hunk);
  const after = rows.filter(r => r.b != null);
  const list = after.length ? after.map(r => r.b) : rows.map(r => r.a);
  return { from: list[0] ?? 1, to: list.at(-1) ?? 1, after: !!after.length };
}

/** The lines left unchanged between two regions (counted in the text before), 0 when they touch. */
export function gapBetween(previous, next) {
  if (!previous || !next) return 0;
  const end = Number(previous.before) + previous.lines.filter(([op]) => op !== '+').length;
  return Math.max(0, Number(next.before) - end);
}

/** How many are new of how many, in words (one and many apart). */
export function changesLine(c, t = fill) {
  if (!c.total) return '';
  if (c.total === 1 && c.new) return t('1 new change');
  if (c.new) return t('{new} {new:new|new} of {total} {total:change|changes}', { new: c.new, total: c.total });
  return c.total === 1 ? t('1 change, already read') : t('{total} changes, all read', { total: c.total });
}

/**
 * The instructions' history on screen. ui: { api, t, esc, locale, draw, toast, openFile, face(agent, project, size),
 * agentName(key, project), projectName(id), run(id) ({ title, pr } or null), view() (the app's current view), phone()
 * and narrow() (the layouts where the list and the change take turns) }. place: { box (its container's selector), name,
 * shown() (whether its container is on screen), project (a fixed project, the Context tab's), routed (it follows the
 * address: the Deliveries' tab) }.
 */
export class Instructions {
  constructor(ui, place) {
    this.ui = ui;
    this.place = place;
    this.data = null; // the last GET /api/instructions
    this.error = null;
    this.loading = false;
    this.readAt = 0;
    this.read = new Set(); // the ids opened here since the list was read
    this.picked = null; // the change open (not routed: the Context tab's)
    this.noting = null; // the change whose reason is being written
    this.saving = false;
    this.counts = null;
    try {
      this.mode = localStorage.getItem(MODE_KEY) === 'lines' ? 'lines' : 'split';
    } catch {
      this.mode = 'split';
    }
  }

  /** The filter and the change open: from the address (the Deliveries' tab), or its own (a project's Context tab, an agent's in the Context section). */
  where() {
    if (this.place.routed) return instructionsAddress(location.hash) ?? { id: null, project: null, agent: null };
    return { id: this.picked, project: this.place.project ?? null, agent: this.place.agent ?? null };
  }

  /** What the list is read for: a project's (its Context tab), an agent's (the Context section; its project too for a project's member). */
  scope() {
    return { project: this.place.project ?? null, agent: this.place.routed ? null : this.place.agent ?? null };
  }

  /** Whether the list read is the one for the place's scope. */
  inScope(data = this.data) {
    const { project, agent } = this.scope();
    return !!data && data.project === project && (data.agent ?? null) === agent;
  }

  /** Reads the list when it is on screen and missing, older than a minute, or with changes recorded since. */
  ensure() {
    if (!this.place.shown() || this.loading || this.noting) return;
    const stale = !this.inScope() || Date.now() - this.readAt > FRESH_MS || (this.counts && this.counts.total !== this.data.seenTotal);
    if (stale && !(this.error && Date.now() - this.readAt < FRESH_MS && this.inScope())) this.load();
  }

  async load() {
    const { project, agent } = this.scope();
    this.loading = true;
    try {
      const data = await this.ui.api(`/api/instructions?limit=${LIMIT}${project ? `&project=${encodeURIComponent(project)}` : ''}${agent ? `&agent=${encodeURIComponent(agent)}` : ''}`);
      this.data = { ...data, project, agent, seenTotal: this.counts?.total ?? null };
      this.error = null;
      this.read.clear();
    } catch (error) {
      this.error = error.message;
      if (this.data && !this.inScope()) this.data = null;
    }
    this.readAt = Date.now();
    this.loading = false;
    this.draw(this.counts);
  }

  /** Everything at once, from the app's state (its instructions' counts { total, new }): the tab's counter and the list. */
  draw(counts) {
    if (counts) this.counts = counts;
    this.ensure();
    if (this.place.counter) this.drawCounter();
    if (this.place.shown()) this.drawView();
  }

  /** The new ones on the tab: the state's, less what was opened here since the list was read (while no change came since). */
  drawCounter() {
    const { t } = this.ui;
    const current = this.data && !this.place.project && this.counts?.total === this.data.seenTotal;
    const fresh = current ? Math.max(0, (this.data.new ?? 0) - this.data.entries.filter(e => e.new && this.read.has(e.id)).length) : (this.counts?.new ?? 0);
    this.ui.draw(this.place.counter, String(fresh), fresh ? String(fresh) : '');
    const tab = document.querySelector(this.place.counter)?.parentElement;
    if (tab) tab.title = fresh ? t('{count} new {count:change|changes} to the instructions', { count: fresh }) : '';
  }

  /** Who made it, at the start of its row: the agent's portrait, or a plate for you and for a change made outside. */
  whoFace(e, size) {
    const { t, esc } = this.ui;
    const who = whoOf(e);
    if (who.agent) return this.ui.face(who.agent, e.scope?.project ?? null, size);
    const word = who.kind === 'owner' ? t('You') : e.git ? 'git' : t('Outside');
    return `<span class="instr-plate${size < 44 ? ' small' : ''}" style="--size:${size}px" aria-hidden="true">${esc(word)}</span>`;
  }

  /** Who made it, in words: "You", the agent's name ("likely" when the watch inferred it), the commit's author, "Outside the app". */
  whoName(e) {
    const { t } = this.ui;
    const who = whoOf(e);
    if (who.kind === 'owner') return t('You');
    if (who.kind === 'outside') return e.git?.author ? t('{author}, by a commit', { author: e.git.author }) : t('Outside the app');
    const name = this.ui.agentName(who.agent, e.scope?.project ?? null);
    return who.likely ? t('Likely {who}', { who: name }) : name;
  }

  dateHtml(iso, long = false) {
    const { esc, locale } = this.ui;
    if (!iso) return '';
    const date = new Date(iso);
    const text = long ? date.toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '')
      : date.toLocaleString(locale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
    return `<time class="num" datetime="${esc(iso)}" title="${esc(date.toLocaleString(locale()))}">${esc(text)}</time>`;
  }

  /** Where it came from, in a row: plain links (a run's page, its pull request, the board, the audit's document). */
  originHtml(e, { buttons = false } = {}) {
    const { t, esc } = this.ui;
    const links = originLinks(e, { t, run: this.ui.run });
    if (!links.length) return '';
    const cls = buttons ? 'button secondary small' : 'instr-link';
    return links.map(l => {
      if (l.open) return `<button type="button" class="${buttons ? cls : 'instr-link as-link'}" data-instr-audit="${esc(e.id)}">${esc(l.label)}</button>`;
      if (!l.href) return `<span class="${buttons ? 'instr-ref' : 'instr-link plain'}">${esc(l.label)}</span>`;
      const out = /^https?:/i.test(l.href);
      return `<a class="${cls}" href="${esc(l.href)}"${out ? ' target="_blank" rel="noopener"' : ''}>${esc(l.label)}${out ? '<span class="out" aria-hidden="true">↗</span>' : ''}</a>`;
    }).join(buttons ? '' : '<span aria-hidden="true"> · </span>');
  }

  /** A change's row: who (its portrait), new or not, where and when; the one-line summary; why; where it came from. */
  rowHtml(e, { open, project }) {
    const { t, esc } = this.ui;
    const meta = [
      project && e.scope?.project ? esc(this.ui.projectName(e.scope.project)) : '',
      esc(this.whoName(e)),
      this.dateHtml(e.at),
    ].filter(Boolean).join('<span aria-hidden="true"> · </span>');
    const origin = this.originHtml(e);
    return `<li class="instr-row${e.new ? ' new' : ''}${open ? ' open' : ''}" data-id="${esc(e.id)}">
        <button type="button" class="instr-open" data-instr-open="${esc(e.id)}"${open ? ' aria-current="true"' : ''}>
          <span class="instr-face">${this.whoFace(e, 44)}</span>
          <span class="instr-main">
            <span class="instr-head">${e.new ? `<span class="tag instr-new">${esc(t('New'))}</span>` : ''}<span class="instr-meta">${meta}</span></span>
            <span class="instr-summary">${esc(e.summary ?? e.label ?? '')}</span>
            ${e.reason ? `<span class="instr-reason">${esc(t('Why: {reason}', { reason: e.reason }))}</span>` : ''}
          </span>
        </button>
        ${origin ? `<div class="instr-origin">${origin}</div>` : ''}
      </li>`;
  }

  /** One line of the marked lines: its numbers before and after, its sign and its text. */
  lineHtml(r) {
    const { t, esc } = this.ui;
    const kind = { '-': 'del', '+': 'add' }[r.op] ?? 'same';
    const said = { '-': t('Removed:'), '+': t('Added:') }[r.op];
    return `<div class="il ${kind}"><span class="ln">${r.a ?? ''}</span><span class="ln">${r.b ?? ''}</span><span class="sg" aria-hidden="true">${r.op === ' ' ? '' : r.op === '-' ? '-' : '+'}</span><span class="tx">${said ? `<span class="visually-hidden">${esc(said)} </span>` : ''}${esc(r.text)}</span></div>`;
  }

  /** One row side by side: before on the left, after on the right (an empty half where a line has no partner). */
  splitHtml(row) {
    const { t, esc } = this.ui;
    const half = (r, side) => {
      if (!r) return '<div class="sc none" aria-hidden="true"><span class="ln"></span><span class="tx"></span></div>';
      const kind = r.op === ' ' ? 'same' : side === 'left' ? 'del' : 'add';
      const said = kind === 'del' ? t('Removed:') : kind === 'add' ? t('Added:') : '';
      return `<div class="sc ${kind}"><span class="ln">${side === 'left' ? r.a : r.b}</span><span class="tx">${said ? `<span class="visually-hidden">${esc(said)} </span>` : ''}${esc(r.text)}</span></div>`;
    };
    return `<div class="sr">${half(row.left, 'left')}${half(row.right, 'right')}</div>`;
  }

  /** The changed regions: a heading with their lines, the unchanged lines between them counted, as the mode asks. */
  diffHtml(e, mode) {
    const { t, esc } = this.ui;
    const hunks = Array.isArray(e.hunks) ? e.hunks : [];
    if (!hunks.length) return `<p class="hint">${esc(t('No lines to show: the change was only in spaces or line breaks.'))}</p>`;
    const parts = hunks.map((h, i) => {
      const gap = gapBetween(hunks[i - 1], h);
      const range = hunkRange(h);
      const where = range.from === range.to ? t('Line {n}', { n: range.from }) : t('Lines {from} to {to}', { from: range.from, to: range.to });
      const head = `<div class="instr-hunk-head">${esc(range.after ? where : t('{where}, in the text before', { where }))}</div>`;
      const body = mode === 'split'
        ? `<div class="instr-split" role="group" aria-label="${esc(t('Before and after, side by side'))}"><div class="sr heads" aria-hidden="true"><div class="sc">${esc(t('Before'))}</div><div class="sc">${esc(t('After'))}</div></div>${splitRows(h).map(r => this.splitHtml(r)).join('')}</div>`
        : `<div class="instr-lines">${markedRows(h).map(r => this.lineHtml(r)).join('')}</div>`;
      return `${gap ? `<div class="instr-gap">${esc(t('{count} unchanged {count:line|lines}', { count: gap }))}</div>` : ''}<div class="instr-hunk">${head}${body}</div>`;
    });
    return `${parts.join('')}${e.truncated ? `<p class="hint instr-cut">${esc(t('Only the first changed lines were kept: the change was too big to keep whole.'))}</p>` : ''}`;
  }

  /** The reason: as said, or a line saying none was given; you can say it (or change it) here. */
  reasonHtml(e) {
    const { t, esc } = this.ui;
    if (this.noting === e.id) {
      return `<form class="instr-note" data-instr-note="${esc(e.id)}">
          <label><span class="visually-hidden">${esc(t('Why this change was made'))}</span><textarea name="reason" rows="3" maxlength="500" data-instr-reason placeholder="${esc(t('Why this change was made, in one line.'))}">${esc(this.draft ?? e.reason ?? '')}</textarea></label>
          <div class="actions left"><button type="submit" class="button small"${this.saving ? ' disabled' : ''}>${esc(t('Save the reason'))}</button><button type="button" class="button secondary small" data-instr-note-cancel>${esc(t('Cancel'))}</button></div>
        </form>`;
    }
    const said = e.reason ? `<span class="instr-why">${esc(e.reason)}</span>` : `<span class="hint">${esc(t('Nobody said why yet.'))}</span>`;
    const who = e.reason && e.noted ? ` <span class="hint">${esc(e.noted.by === 'manager' ? t('(said afterwards by the manager)') : t('(said afterwards by you)'))}</span>` : '';
    return `${said}${who} <button type="button" class="button secondary small" data-instr-note-open="${esc(e.id)}">${esc(e.reason ? t('Change the reason') : t('Say why'))}</button>`;
  }

  /** What git says of it: the commit, its author and subject, and who merged and approved it, as recorded. */
  gitHtml(g) {
    const { t, esc } = this.ui;
    const by = { owner: t('you'), manager: t('the manager'), outside: t('outside the app') };
    const parts = [
      g.commit ? `<code>${esc(g.commit)}</code>` : '',
      g.author ? esc(t('by {author}', { author: g.author })) : '',
      g.subject ? `“${esc(g.subject)}”` : '',
      g.mergedBy ? esc(t('merged by {who}', { who: by[g.mergedBy] ?? g.mergedBy })) : '',
      g.approvedBy ? esc(t('item approved by {who}', { who: by[g.approvedBy] ?? g.approvedBy })) : '',
    ].filter(Boolean);
    return parts.join('<span aria-hidden="true"> · </span>');
  }

  /** A change open: the summary on top, who, when, how, why and where it came from, then its lines. */
  detailHtml(e, { narrow, phone, back }) {
    const { t, esc } = this.ui;
    const mode = phone ? 'lines' : this.mode;
    const origin = this.originHtml(e, { buttons: true });
    const where = [e.scope?.project ? this.ui.projectName(e.scope.project) : t('Every project'), viaWord(e.via, t)].filter(Boolean).join(' · ');
    const facts = [
      [t('Why'), this.reasonHtml(e)],
      ...(origin ? [[t('Came from'), `<div class="instr-origin-buttons">${origin}</div>`]] : []),
      ...(e.git ? [[t('Commit'), this.gitHtml(e.git)]] : []),
      [t('Where'), `${esc(e.label ?? '')} <code class="instr-source">${esc(e.source ?? '')}</code>`],
    ];
    const toggle = phone ? '' : `<div class="instr-modes" role="group" aria-label="${esc(t('How to show the lines'))}">
        <button type="button" class="kind-chip${mode === 'split' ? ' active' : ''}" aria-pressed="${mode === 'split'}" data-instr-mode="split">${esc(t('Side by side'))}</button>
        <button type="button" class="kind-chip${mode === 'lines' ? ' active' : ''}" aria-pressed="${mode === 'lines'}" data-instr-mode="lines">${esc(t('Marked lines'))}</button>
      </div>`;
    const counts = `<span class="instr-counts num"><span class="add" title="${esc(t('{count} {count:line added|lines added}', { count: e.added ?? 0 }))}">+${Number(e.added) || 0}</span> <span class="del" title="${esc(t('{count} {count:line removed|lines removed}', { count: e.removed ?? 0 }))}">−${Number(e.removed) || 0}</span></span>`;
    return `<article class="instr-detail" aria-label="${esc(e.summary ?? '')}">
        ${narrow ? back : ''}
        <h2 class="instr-title">${esc(e.summary ?? e.label ?? '')}</h2>
        <div class="instr-by">${this.whoFace(e, 36)}<div class="instr-by-text"><div class="instr-by-name">${esc(this.whoName(e))}</div><div class="hint">${this.dateHtml(e.at, true)}${where ? ` · ${esc(where)}` : ''}</div></div>${e.new ? `<span class="tag instr-new">${esc(t('New'))}</span>` : ''}</div>
        <dl class="facts instr-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
        <div class="instr-diff-head">${counts}${toggle}</div>
        <div class="instr-diff ${mode}">${this.diffHtml(e, mode)}</div>
      </article>`;
  }

  /** The waiting line while the list is read, or why it failed. */
  statusHtml() {
    const { t, esc } = this.ui;
    return `<div class="empty">${esc(this.error ?? t('Loading…'))}</div>`;
  }

  /** The tab, or the Context tab's part: the filter, the count line and "Mark all as read", the list and the change open. */
  drawView() {
    const { t, esc } = this.ui;
    const box = this.place.box;
    if (!document.querySelector(box)) return;
    if (!this.inScope()) return this.ui.draw(box, `wait-${this.error}`, this.statusHtml());
    const { id, project, agent } = this.where();
    const filter = { project: this.place.project ? null : project, agent };
    const list = changesOf(this.data.entries, { ...filter, read: this.read });
    const c = changeCounts(list);
    const narrow = this.ui.narrow();
    const phone = this.ui.phone();
    // the change open: the one asked for; on a wide screen, the newest when none was
    const asked = id ? this.data.entries.find(e => e.id === id) ?? null : null;
    const open = asked ? (changesOf([asked], { read: this.read })[0]) : narrow ? null : list[0] ?? null;
    const showing = narrow && open;
    const routed = this.place.routed;
    const back = routed
      ? `<a class="button secondary small instr-back" href="${esc(instructionsHash({ project, agent }))}"><span aria-hidden="true">←</span>${esc(t('Back to the list'))}</a>`
      : `<button type="button" class="button secondary small instr-back" data-instr-back><span aria-hidden="true">←</span>${esc(t('Back to the list'))}</button>`;
    // the filter: the projects and the agents with changes, each with its count (the Deliveries' tab only)
    let filters = '';
    if (routed && !showing) {
      const choices = filterChoices(changesOf(this.data.entries, { read: this.read }), filter, {
        project: x => (x === NO_PROJECT ? '' : this.ui.projectName(x)), agent: x => this.ui.agentName(x, null),
      });
      const option = (value, label, n, on) => `<option value="${esc(value)}"${on ? ' selected' : ''}>${esc(label)}${n != null ? ` (${n})` : ''}</option>`;
      const all = changesOf(this.data.entries, { read: this.read });
      const projects = option('', t('Every project'), changesOf(all, { agent }).length, !project)
        + choices.projects.map(p => option(p.id, p.id === NO_PROJECT ? t('For every project') : this.ui.projectName(p.id), p.total, p.id === project)).join('');
      const agents = option('', t('Every agent'), changesOf(all, { project }).length, !agent)
        + choices.agents.map(a => option(a.id, this.ui.agentName(a.id, null), a.total, a.id === agent)).join('');
      filters = `<div class="instr-filters">
          <label><span>${esc(t('Project'))}</span><select data-instr-filter="project">${projects}</select></label>
          <label><span>${esc(t('Agent'))}</span><select data-instr-filter="agent">${agents}</select></label>
          ${project || agent ? `<a class="instr-link" href="${esc(instructionsHash({}))}">${esc(t('Clear the filter'))}</a>` : ''}
        </div>`;
    }
    const more = this.data.total > this.data.entries.length ? `<p class="hint">${esc(t('The newest {count} of {total} changes.', { count: this.data.entries.length, total: this.data.total }))}</p>` : '';
    const head = c.total && !showing
      ? `<div class="deliveries-head instr-count"><p class="deliveries-line">${esc(changesLine(c, t))}</p>${c.new ? `<button type="button" class="button secondary small" data-instr-read-all>${esc(t('Mark all as read'))}</button>` : ''}</div>`
      : '';
    const empty = this.place.empty ?? (this.place.project ? t('No change to the instructions of this project yet. Each change to its notes or its crew\'s instructions shows here, with the lines that changed.')
      : project || agent ? t('No change with this filter.')
        : t('No change to the instructions yet. Each change to what the agents are told (the projects\' notes, each agent\'s instructions, the missions\' steps, the base texts) shows here, with only the lines that changed.'));
    const rows = list.map(e => this.rowHtml(e, { open: open?.id === e.id, project: !this.place.project && !project })).join('');
    const body = !c.total && !asked ? `<div class="empty">${esc(empty)}</div>`
      : `<div class="instr-panes${showing ? ' showing' : ''}${narrow ? ' narrow' : ''}">
          ${showing ? '' : `<div class="instr-list-pane">${more}<ul class="instr-list" aria-label="${esc(t('Changes to the instructions'))}">${rows}</ul></div>`}
          ${open ? `<div class="instr-detail-pane">${this.detailHtml(open, { narrow, phone, back })}</div>` : ''}
        </div>`;
    const html = `${filters}${head}${body}`;
    // the portraits move with their agents' state: a new state draws the rows again
    const looks = [...new Set(list.map(e => `${whoOf(e).agent ?? ''}|${e.scope?.project ?? ''}`))].map(k => this.ui.look?.(...k.split('|')) ?? '');
    const signature = JSON.stringify([this.data.seenTotal, this.data.entries.length, list.map(e => [e.id, e.new, e.reason ?? '']), open?.id, open?.reason, narrow, phone, this.mode, this.noting, this.saving, project, agent,
      list.map(e => this.whoName(e)), looks]);
    // where the list was, so going back to it from a change open on its own screen finds it there
    const element = document.querySelector(box);
    const scroller = element.closest('.view');
    const top = scroller?.scrollTop ?? 0;
    if (this.ui.draw(box, signature, html) && this.noting) {
      const field = document.querySelector(`${box} [data-instr-reason]`);
      if (field && document.activeElement !== field) field.focus({ preventScroll: true });
    }
    if (showing && !this.showing) {
      this.listTop = top;
      element.scrollIntoView({ block: 'start' });
    } else if (!showing && this.showing && scroller) scroller.scrollTop = this.listTop ?? 0;
    this.showing = !!showing;
    // a change shown open is read, however it was opened: a tap, its address, or the newest opened beside the list
    if (open?.new) this.seen([open.id]);
  }

  /** Opens a change: the tab's address (a new screen where the list and the change take turns), or the Context tab's own. */
  open(id) {
    const e = this.data?.entries.find(x => x.id === id);
    if (!e) return;
    this.noting = null;
    if (this.place.routed) {
      const { project, agent } = this.where();
      const hash = instructionsHash({ id, project, agent });
      // side by side with the list: the address follows, without a step back for each one opened
      if (!this.ui.narrow()) {
        history.replaceState(null, '', hash);
        this.drawView();
      } else location.hash = hash;
    } else {
      this.picked = id;
      this.drawView();
    }
  }

  /** Marks changes read: at once on screen, then on the server ({ ids }, or every one recorded until the newest). */
  async markRead(ids, all = false) {
    const fresh = ids.filter(id => !this.read.has(id));
    if (!fresh.length && !all) return;
    for (const id of fresh) this.read.add(id);
    this.draw();
    try {
      const newest = this.data?.entries[0]?.at;
      await this.ui.api('/api/instructions/read', all && newest ? { until: newest } : { ids: fresh });
      // every one read: the list again, with the server's count
      if (all) this.load();
    } catch (error) {
      for (const id of fresh) this.read.delete(id);
      this.draw();
      this.ui.toast(error.message);
    }
  }

  /** Marks the ones given read, when they are new. */
  seen(ids) {
    const fresh = ids.filter(id => this.data?.entries.find(e => e.id === id)?.new && !this.read.has(id));
    if (fresh.length) this.markRead(fresh);
  }

  /** Saves the reason written for a change (POST /api/instructions/note) and shows it. */
  async saveReason(id, text) {
    const reason = String(text ?? '').trim();
    if (!reason) return this.ui.toast(this.ui.t('Write why first.'));
    this.saving = true;
    this.drawView();
    try {
      const entry = await this.ui.api('/api/instructions/note', { id, reason });
      const e = this.data?.entries.find(x => x.id === id);
      if (e) Object.assign(e, { reason: entry.reason, noted: entry.noted });
      this.noting = null;
      this.draft = null;
      this.ui.toast(this.ui.t('Reason saved.'));
    } catch (error) {
      this.ui.toast(error.message);
    }
    this.saving = false;
    this.drawView();
  }

  /** The clicks of its screen; true when the click was one of its own. */
  click(event) {
    const box = document.querySelector(this.place.box);
    if (!box || !box.contains(event.target)) return false;
    const open = event.target.closest('[data-instr-open]');
    if (open) {
      this.open(open.dataset.instrOpen);
      return true;
    }
    if (event.target.closest('[data-instr-back]')) {
      this.picked = null;
      this.noting = null;
      this.drawView();
      return true;
    }
    const mode = event.target.closest('[data-instr-mode]');
    if (mode) {
      this.mode = mode.dataset.instrMode === 'lines' ? 'lines' : 'split';
      try {
        localStorage.setItem(MODE_KEY, this.mode);
      } catch {
        // kept for this visit only
      }
      this.drawView();
      return true;
    }
    if (event.target.closest('[data-instr-read-all]')) {
      const { project, agent } = this.where();
      const shown = changesOf(this.data?.entries, { project: this.place.project ? null : project, agent, read: this.read }).filter(e => e.new).map(e => e.id);
      // every one, or only the ones the filter shows
      const everything = !this.place.project && !project && !agent && (this.data?.total ?? 0) <= (this.data?.entries.length ?? 0);
      this.markRead(shown, everything);
      return true;
    }
    const audit = event.target.closest('[data-instr-audit]');
    if (audit) {
      const e = this.data?.entries.find(x => x.id === audit.dataset.instrAudit);
      if (e?.audit?.open?.path) this.ui.openFile({ path: e.audit.open.path });
      return true;
    }
    const note = event.target.closest('[data-instr-note-open]');
    if (note) {
      this.noting = note.dataset.instrNoteOpen;
      this.draft = null;
      this.drawView();
      return true;
    }
    if (event.target.closest('[data-instr-note-cancel]')) {
      this.noting = null;
      this.draft = null;
      this.drawView();
      return true;
    }
    return false;
  }

  /** The filter's lists and the reason being written; true when the event was its own. */
  change(event) {
    const pick = event.target.closest?.('[data-instr-filter]');
    if (pick && document.querySelector(this.place.box)?.contains(pick)) {
      const { project, agent } = this.where();
      const next = { project, agent, [pick.dataset.instrFilter]: pick.value || null };
      location.hash = instructionsHash(next);
      return true;
    }
    return false;
  }

  input(event) {
    if (!event.target.matches?.('[data-instr-reason]') || !document.querySelector(this.place.box)?.contains(event.target)) return false;
    this.draft = event.target.value;
    return true;
  }

  submit(event) {
    const form = event.target.closest?.('[data-instr-note]');
    if (!form || !document.querySelector(this.place.box)?.contains(form)) return false;
    event.preventDefault();
    this.saveReason(form.dataset.instrNote, form.elements.reason.value);
    return true;
  }
}
