// The deliveries in the app (src/deliveries.mjs, GET /api/deliveries): the studies, documents and results the crew
// delivered, newest first, the new ones marked until the owner opens them. The Deliveries view (#deliveries, or
// #deliveries/<project> filtered on a project), its counter in the side nav, and a small panel on each project's page.
// Each one draws in a container of its own (#deliveries-view, #counter-deliveries, #project-deliveries), so moving the
// panel elsewhere is moving its container. Opening one shows it in the file viewer with the files that came with it.
// ui/app.js passes what it needs (Deliveries' ui); the list's rules are pure functions, tested in scripts/unit.mjs.

/** The panel's rows on a project's page. */
export const PANEL_ROWS = 4;
/** The list read again after this long while it is on screen (the server builds it again after 30 seconds). */
const FRESH_MS = 60_000;

/** The project of a "#deliveries/<id>" address (null: every project). */
export const deliveriesProject = hash => (/^#deliveries\/./.test(hash ?? '') ? decodeURIComponent(hash.slice('#deliveries/'.length).split('/')[0]) : null);

/**
 * The entries shown: one project's or every one, newest first (no date last), with the ones the owner opened here
 * since the list was read ("read": their keys) marked read.
 */
export function deliveriesOf(entries, { project = null, read = new Set() } = {}) {
  return (entries ?? [])
    .filter(e => !project || e.project === project)
    .map(e => (read.has(e.key) && e.status === 'new' ? { ...e, status: 'read' } : e))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
}

/** The new and total counts of a list. */
export const listCounts = list => ({ total: list.length, new: list.filter(e => e.status === 'new').length });

/** The project chips of the view: the projects with deliveries, the ones with new ones first, then by name. */
export function projectChips(projects, entries) {
  const have = new Map();
  for (const e of entries) {
    const c = have.get(e.project) ?? { total: 0, new: 0 };
    c.total++;
    if (e.status === 'new') c.new++;
    have.set(e.project, c);
  }
  return (projects ?? []).filter(p => have.has(p.id)).map(p => ({ id: p.id, name: p.name ?? p.id, ...have.get(p.id) }))
    .sort((a, b) => Number(!!b.new) - Number(!!a.new) || a.name.localeCompare(b.name));
}

/** A viewer's reference as it may be used here: { path } or { run, file }, strings only (null for anything else). */
const cleanRef = ref => (ref && typeof ref.path === 'string' && ref.path ? { path: ref.path }
  : ref && typeof ref.run === 'string' && typeof ref.file === 'string' && ref.run && ref.file ? { run: ref.run, file: ref.file } : null);

/**
 * A delivery's or a run's before and after files (src/deliveries.mjs compareOf) as links: [{ name, kind, path, ref,
 * href, label }]. A page (html) or a PDF opens in its own tab ("href": the app's own /api/files/raw address, never an
 * address from a file); a README ("md") opens in the viewer ("href" null). Items with no usable reference are left out.
 */
export function compareLinks(items, t = s => s) {
  const list = (Array.isArray(items) ? items : []).map(c => ({ ...c, ref: cleanRef(c?.ref) })).filter(c => c.ref && ['html', 'pdf', 'md'].includes(c.kind));
  const folder = c => String(c.path ?? c.ref.file ?? c.ref.path ?? '').split(/[/]/).slice(-2, -1)[0] ?? '';
  return list.map(c => {
    const label = { html: t('Before and after'), pdf: t('Before and after (PDF)'), md: t('Before and after (text)') }[c.kind];
    const same = list.filter(x => x.kind === c.kind).length > 1;
    return {
      name: String(c.name ?? ''), kind: c.kind, path: c.path ?? null, ref: c.ref,
      href: c.kind === 'md' ? null : `/api/files/raw?${new URLSearchParams(c.ref)}`,
      label: same && folder(c) ? `${label} · ${folder(c)}` : label,
    };
  });
}

/** The files a delivery opens with, for the viewer: the main one first, then its companions, then its before and after. */
export const relatedOf = e => {
  const list = [...(e.ref ? [{ ref: e.ref, name: e.name, kind: e.kind }] : []), ...(e.companions ?? []).map(c => ({ ref: c.ref, name: c.name, kind: c.kind }))];
  const same = (a, b) => (a.file ? a.run === b.run && a.file === b.file : !b.file && String(a.path ?? '').toLowerCase() === String(b.path ?? '').toLowerCase());
  for (const c of compareLinks(e.compare)) if (!list.some(r => r.ref && same(r.ref, c.ref))) list.push({ ref: c.ref, name: c.name, kind: c.kind === 'md' ? 'markdown' : c.kind });
  return list;
};

/**
 * The deliveries' screens. ui: { api, t, esc, locale, view() (the app's current view), project() (the project page's
 * id), draw(selector, signature, html), openFile(ref, { related }), toast }.
 */
export class Deliveries {
  constructor(ui) {
    this.ui = ui;
    this.data = null; // the last GET /api/deliveries
    this.error = null;
    this.loading = false;
    this.readAt = 0; // when it was read
    this.read = new Set(); // the keys opened or marked here since then
  }

  /** Reads the list when it is on screen and missing, older than a minute, or rebuilt on the server since. */
  ensure(counts) {
    const { ui } = this;
    const shown = ui.view() === 'deliveries' || (ui.view() === 'project' && !document.querySelector('#project-deliveries')?.closest('[hidden]'));
    if (!shown || this.loading) return;
    const stale = !this.data || Date.now() - this.readAt > FRESH_MS || (counts?.at && this.data.at && counts.at !== this.data.at);
    if (stale && !(this.error && Date.now() - this.readAt < FRESH_MS)) this.load();
  }

  async load() {
    this.loading = true;
    try {
      this.data = await this.ui.api('/api/deliveries');
      this.error = null;
      this.read.clear();
    } catch (error) {
      this.error = error.message;
    }
    this.readAt = Date.now();
    this.loading = false;
    this.draw(this.counts);
  }

  /** Everything at once, from the app's state (its deliveries' counts): the counter, the view and the panel. */
  draw(counts) {
    this.counts = counts;
    this.ensure(counts);
    this.drawCounter(counts);
    if (this.ui.view() === 'deliveries') this.drawView();
    if (this.ui.view() === 'project' && this.ui.project()) this.drawPanel(this.ui.project());
  }

  /** The new ones on the side nav: the state's count, less what was opened here since the list was read. */
  drawCounter(counts) {
    const { t } = this.ui;
    const list = this.data ? deliveriesOf(this.data.entries, { read: this.read }) : null;
    const fresh = list && (!counts?.at || counts.at === this.data.at) ? listCounts(list).new : (counts?.new ?? 0);
    this.ui.draw('#counter-deliveries', String(fresh), fresh ? String(fresh) : '');
    const link = document.querySelector('#counter-deliveries')?.parentElement;
    if (link) link.title = fresh ? t('{count} new delivery(ies)', { count: fresh }) : '';
  }

  /** A delivery's row: what it is, its title (the new ones marked), its line, and the project, who made it and when. */
  rowHtml(e, { project = true } = {}) {
    const { t, esc } = this.ui;
    // A run with no file (a pull request, a local branch, a mission's result) says what it is instead.
    const kind = { markdown: t('Document'), table: t('Table'), pdf: 'PDF' }[e.kind] ?? { pr: t('Pull request'), branch: t('Local branch'), routine: t('Routine') }[e.type] ?? e.kind ?? '';
    const fresh = e.status === 'new';
    const meta = [project ? esc(e.projectName ?? e.project) : '', (this.ui.faceChip ? (e.agents ?? []).map(id => this.ui.faceChip(id, e.project)).join('') : '') + esc(e.by?.length ? e.by.join(', ') : e.source === 'folder' ? t('Study folder') : ''), this.dateHtml(e.date)]
      .filter(Boolean).join('<span aria-hidden="true"> · </span>');
    const more = e.companions?.length ? `<span class="delivery-more">${esc(t('+{count} file(s) with it', { count: e.companions.length }))}</span>` : '';
    return `<li class="delivery${fresh ? ' new' : ''}"><button type="button" class="delivery-open" data-delivery="${esc(e.key)}" title="${esc(e.path ?? e.runTitle ?? e.title)}">
        <span class="delivery-kind">${esc(kind)}</span>
        <span class="delivery-main">
          <span class="delivery-title">${fresh ? `<span class="tag delivery-new">${esc(t('New'))}</span>` : ''}${esc(e.title)}</span>
          ${e.summary ? `<span class="delivery-summary">${esc(e.summary)}</span>` : ''}
          <span class="delivery-meta">${meta}${more}</span>
        </span>
      </button></li>`;
  }

  dateHtml(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    const text = date.toLocaleDateString(this.ui.locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
    return `<time class="num" datetime="${this.ui.esc(iso)}" title="${this.ui.esc(date.toLocaleString(this.ui.locale()))}">${this.ui.esc(text)}</time>`;
  }

  /** The waiting line while the list is read (the first build can take a minute) or why it failed. */
  statusHtml() {
    const { t, esc } = this.ui;
    if (this.error) return `<div class="empty">${esc(this.error)}</div>`;
    return `<div class="empty">${esc(t('Looking for deliveries in the projects… The first time can take a minute.'))}</div>`;
  }

  /** The Deliveries view: the summary line and "Mark all as read", the project chips, then the list. */
  drawView() {
    const { t, esc } = this.ui;
    const project = deliveriesProject(location.hash);
    if (!this.data) return this.ui.draw('#deliveries-view', `wait-${this.error}`, this.statusHtml());
    const all = deliveriesOf(this.data.entries, { read: this.read });
    const list = deliveriesOf(all, { project });
    const c = listCounts(list);
    const name = project ? this.data.projects.find(p => p.id === project)?.name ?? project : null;
    const line = c.total
      ? (c.new ? t('{new} new of {total} deliveries', { new: c.new, total: c.total }) : t('{total} deliveries, all read', { total: c.total }))
      : '';
    const chips = projectChips(this.data.projects, all);
    const chip = (id, label, n) => `<a class="tab${(id ?? null) === project ? ' active' : ''}"${(id ?? null) === project ? ' aria-current="page"' : ''} href="#deliveries${id ? `/${encodeURIComponent(id)}` : ''}">${esc(label)}${n ? ` <span class="counter">${n}</span>` : ''}</a>`;
    const filter = chips.length > 1 || project ? `<nav class="tabs deliveries-filter" aria-label="${esc(t('Filter by project'))}">${chip(null, t('All deliveries'), listCounts(all).new)}${chips.map(p => chip(p.id, p.name, p.new)).join('')}</nav>` : '';
    const empty = project
      ? t('No deliveries in {project} yet.', { project: name })
      : t('No deliveries yet. A run that delivers a document, a table or a PDF shows here, as do the files of each project\'s study folders ("deliveries.folders" in its settings).');
    const head = `<div class="deliveries-head"><p class="deliveries-line">${esc(line)}</p>${c.new ? `<button type="button" class="button secondary small" data-deliveries-read="${esc(project ?? '')}">${esc(t('Mark all as read'))}</button>` : ''}</div>`;
    const html = `${filter}${c.total ? head : ''}${c.total ? `<ul class="deliveries">${list.map(e => this.rowHtml(e, { project: !project })).join('')}</ul>` : `<div class="empty">${esc(empty)}</div>`}`;
    this.ui.draw('#deliveries-view', html, html);
  }

  /** A project's panel: its count line, its newest few (new ones marked) and "See all deliveries". */
  drawPanel(id) {
    const { t, esc } = this.ui;
    if (!document.querySelector('#project-deliveries')) return;
    let body;
    if (!this.data) body = this.statusHtml();
    else {
      const list = deliveriesOf(this.data.entries, { project: id, read: this.read });
      const c = listCounts(list);
      body = c.total
        ? `<p class="deliveries-line">${esc(c.new ? t('{new} new of {total} deliveries', { new: c.new, total: c.total }) : t('{total} deliveries, all read', { total: c.total }))}</p>
           <ul class="deliveries in-panel">${list.slice(0, PANEL_ROWS).map(e => this.rowHtml(e, { project: false })).join('')}</ul>
           <a class="button secondary small" href="#deliveries/${encodeURIComponent(id)}">${esc(t('See all deliveries'))}</a>`
        : `<div class="empty">${esc(t('No deliveries yet: the studies, documents and results the crew delivers in this project show here.'))}</div>`;
    }
    const html = `<div class="panel project-deliveries"><div class="label">${esc(t('Deliveries'))}</div>${body}</div>`;
    this.ui.draw('#project-deliveries', html, html);
  }

  /** Opens a delivery in the viewer, with its companions, and marks it read. */
  open(key) {
    const e = this.data?.entries.find(x => x.key === key);
    if (!e) return;
    // With no file, its run's page: the brief, the pull request or branch and the full report.
    if (e.ref) this.ui.openFile(e.ref, { related: relatedOf(e) });
    else if (e.links?.page) location.hash = e.links.page;
    if (e.status === 'new' && !this.read.has(key)) this.markRead({ keys: [key] });
  }

  /** Marks deliveries read: { keys } or { all: true, project }; at once on screen, then on the server. */
  async markRead(body) {
    const keys = body.keys ?? deliveriesOf(this.data?.entries, { project: body.project || null }).filter(e => e.status === 'new').map(e => e.key);
    for (const k of keys) this.read.add(k);
    this.draw(this.counts);
    try {
      await this.ui.api('/api/deliveries/read', body);
    } catch (error) {
      for (const k of keys) this.read.delete(k);
      this.draw(this.counts);
      this.ui.toast(error.message);
    }
  }

  /** The clicks of its screens; true when the click was one of theirs. */
  click(event) {
    const open = event.target.closest('[data-delivery]');
    if (open) {
      this.open(open.dataset.delivery);
      return true;
    }
    const all = event.target.closest('[data-deliveries-read]');
    if (all) {
      const project = all.dataset.deliveriesRead;
      this.markRead(project ? { all: true, project } : { all: true });
      return true;
    }
    return false;
  }
}
