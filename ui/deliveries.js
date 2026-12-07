// The deliveries in the app (src/deliveries.mjs, GET /api/deliveries): the studies, documents and results the crew
// delivered, newest first, the new ones marked until the owner opens them. The Deliveries view (#deliveries, or
// #deliveries/<project> filtered on a project), its counter in the side nav, and a small panel on each project's page.
// Each one draws in a container of its own (#deliveries-view, #counter-deliveries, #project-deliveries), so moving the
// panel elsewhere is moving its container. Opening one shows it in the file viewer with the files that came with it.
// ui/app.js passes what it needs (Deliveries' ui); the list's rules are pure functions, tested in scripts/unit.mjs.
// A hibernated or retired project's deliveries (ui.archived, ui/archive.js) leave the list, its counts and "Show all"
// for the folded section at the view's end, unless that project is the one filtered.

import { archiveFold } from './archive.js';

/** The panel's rows on a project's page (each with its brief and buttons). */
export const PANEL_ROWS = 3;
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

/** Whether an entry shows as new: never opened, and not set aside (one set aside asks nothing of the owner). */
export const isFresh = e => e.status === 'new' && !e.aside;

/** The new and total counts of a list. */
export const listCounts = list => ({ total: list.length, new: list.filter(isFresh).length });

/**
 * What the list shows: by default only what is the owner's to read or decide, the entries the server set aside
 * ("aside", src/deliveries.mjs setAside: merged, notes, a hibernating project's...) left out; "all" shows every one.
 */
export const forOwner = (list, all = false) => (all ? list : list.filter(e => !e.aside));

/** The project chips of the view: the projects with deliveries, the ones with new ones first, then by name. */
export function projectChips(projects, entries) {
  const have = new Map();
  for (const e of entries) {
    const c = have.get(e.project) ?? { total: 0, new: 0 };
    c.total++;
    if (isFresh(e)) c.new++;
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

/** The kinds the list can be filtered by, in order: a file, a pull request, a local branch, a routine's result. */
export const TYPES = ['file', 'pr', 'branch', 'routine'];

/** Whether an entry counts under a kind ("" or null: every one); a file a pull request delivered counts under both. */
export const ofType = (e, type) => !type || (type === 'file' ? !!e.ref : type === 'pr' ? !!e.links?.pr : type === 'branch' ? !!e.links?.branch : type === 'routine' ? !!e.routine : false);

/** The kinds present in a list, with their counts ([{ type, total, new }]); none when fewer than two kinds are there. */
export function typeChips(entries) {
  const list = TYPES.map(type => {
    const of = (entries ?? []).filter(e => ofType(e, type));
    return { type, total: of.length, new: of.filter(isFresh).length };
  }).filter(c => c.total);
  return list.length > 1 ? list : [];
}

/**
 * A brief's lines as they are shown ([{ text, tone }]): "needs" for the line that asks the owner something, "quiet" for
 * the line that says nothing is needed, "" for the rest. With no brief (an entry built before briefs), its summary.
 */
export function briefLines(e, t = s => s) {
  const lines = Array.isArray(e?.brief?.lines) && e.brief.lines.length ? e.brief.lines.map(String) : e?.summary ? [String(e.summary)] : [];
  const quiet = new Set([t("Doesn't need you."), t('Nothing to do besides reviewing it.')]);
  const needs = e?.brief?.needs ? String(e.brief.needs) : '';
  return lines.map((text, i) => ({
    text, tone: needs && i === lines.length - 1 && text.includes(needs.slice(0, 24)) ? 'needs' : quiet.has(text) ? 'quiet' : '',
  }));
}

/** A brief's lines in HTML: one paragraph each, the one that asks the owner something marked. */
export const briefHtml = (e, { t, esc }, cls = 'brief') => {
  const lines = briefLines(e, t);
  return lines.length ? `<div class="${cls}">${lines.map(l => `<p${l.tone ? ` class="${l.tone}"` : ''}>${esc(l.text)}</p>`).join('')}</div>` : '';
};

/**
 * What a delivery offers to open, in the order shown ([{ what, label, href, external, title }]): its file (in the
 * viewer), its pull request, its local branch (its run's page, where it is merged), its before and after, and its run's
 * full report. "what": file, pr, branch, compare (with "index", its place in compareLinks) or report.
 */
export function deliveryLinks(e, t = s => s) {
  const links = [];
  const page = e.links?.page ?? null;
  if (e.ref) links.push({ what: 'file', label: t('Open the file'), title: e.path ?? e.name ?? '' });
  if (e.links?.pr && /^https?:\/\//i.test(e.links.pr)) links.push({ what: 'pr', label: t('See the PR'), href: e.links.pr, external: true });
  if (e.links?.branch && page) links.push({ what: 'branch', label: t('See the branch and how to merge'), href: page, title: e.links.branch });
  compareLinks(e.compare, t).forEach((c, index) => links.push({ what: 'compare', index, label: c.label, href: c.href, external: !!c.href, title: c.path ?? c.name }));
  // the branch's button already leads to its run's page
  if (page && !links.some(l => l.what === 'branch')) links.push({ what: 'report', label: t('Full report'), href: page });
  return links;
}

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
    this.type = ''; // the kind the view shows ("": every kind; TYPES), for this visit only
    this.all = false; // "Show all": the entries set aside too, for this visit only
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

  /** The new ones on the side nav (never the ones set aside): the state's count, less what was opened here since. */
  drawCounter(counts) {
    const { t } = this.ui;
    const list = this.data ? forOwner(deliveriesOf(this.data.entries, { read: this.read })) : null;
    const fresh = list && (!counts?.at || counts.at === this.data.at) ? listCounts(list).new : (counts?.new ?? 0);
    this.ui.draw('#counter-deliveries', String(fresh), fresh ? String(fresh) : '');
    const link = document.querySelector('#counter-deliveries')?.parentElement;
    if (link) link.title = fresh ? t('{count} new {count:delivery|deliveries}', { count: fresh }) : '';
  }

  /**
   * A delivery's row: on top, what it is, whether it is new or waits for a merge, its project, who made it and when;
   * its title; its brief (2 to 4 short lines: what it is, the result, whether it needs the owner); then, only after
   * it, the buttons to go deeper (the file, the pull request, the branch, the before and after, the full report).
   */
  rowHtml(e, { project = true, archive = false } = {}) {
    const { t, esc } = this.ui;
    // A run with no file (a pull request, a local branch, a mission's result) says what it is instead.
    const kind = { markdown: t('Document'), table: t('Table'), pdf: 'PDF' }[e.kind] ?? { pr: t('Pull request'), branch: t('Local branch'), routine: t('Routine') }[e.type] ?? e.kind ?? '';
    const fresh = isFresh(e);
    const state = { waiting: [t('Waiting for the merge'), 'warn'], merged: [t('Merged'), 'ok'] }[e.state];
    const who = (this.ui.faceChip ? (e.agents ?? []).map(id => this.ui.faceChip(id, e.project)).join('') : '') + esc(e.by?.length ? e.by.join(', ') : e.source === 'folder' ? t('Study folder') : '');
    const meta = [project ? esc(e.projectName ?? e.project) + (archive ? this.ui.projectBadge?.(e.project, true) ?? '' : '') : '', who ? `<span class="delivery-who">${who}</span>` : '', this.dateHtml(e.date)]
      .filter(Boolean).join('<span aria-hidden="true"> · </span>');
    const more = e.companions?.length ? `<span class="delivery-more">${esc(t('+{count} {count:file|files} with it', { count: e.companions.length }))}</span>` : '';
    const key = esc(e.key);
    // Shown with "Show all": why it is out of the list by default ("merged" already says it in its state).
    // in the archive's section, its project's badge says why it is there
    const aside = e.aside && !(archive && e.aside === 'resting') ? this.asideWord(e.aside) : '';
    const buttons = deliveryLinks(e, t).map(l => {
      const title = l.title ? ` title="${esc(l.title)}"` : '';
      // the file opens in the viewer, a README's before and after too; the rest are addresses (a new tab when outside)
      if (l.what === 'file') return `<button type="button" class="button secondary small" data-delivery="${key}"${title}>${esc(l.label)}</button>`;
      if (!l.href) return `<button type="button" class="button secondary small" data-delivery-compare="${key}" data-index="${l.index}"${title}>${esc(l.label)}</button>`;
      return `<a class="button secondary small" href="${esc(l.href)}" data-delivery-link="${key}"${l.external ? ' target="_blank" rel="noopener"' : ''}${title}>${esc(l.label)}${l.external ? '<span class="out" aria-hidden="true">↗</span>' : ''}</a>`;
    });
    return `<li class="delivery${fresh ? ' new' : ''}${aside ? ' aside' : ''}" data-key="${key}" data-type="${esc(e.type ?? 'file')}"${e.brief?.needs ? ' data-needs' : ''}${e.aside ? ` data-aside="${esc(e.aside)}"` : ''}>
        <div class="delivery-head">
          <span class="delivery-kind">${esc(kind)}</span>${fresh ? `<span class="tag delivery-new">${esc(t('New'))}</span>` : ''}${state && e.aside !== 'merged' ? `<span class="state state-${state[1]}">${esc(state[0])}</span>` : ''}${aside ? `<span class="delivery-aside">${esc(t('Set aside: {reason}', { reason: aside }))}</span>` : ''}
          <span class="delivery-meta">${meta}${more}</span>
        </div>
        <div class="delivery-title" title="${esc(e.path ?? e.runTitle ?? e.title)}">${esc(e.title)}</div>
        ${briefHtml(e, { t, esc }, 'delivery-brief')}
        ${buttons.length ? `<div class="delivery-links">${buttons.join('')}</div>` : ''}
      </li>`;
  }

  dateHtml(iso) {
    if (!iso) return '';
    const date = new Date(iso);
    const text = date.toLocaleDateString(this.ui.locale(), { day: '2-digit', month: '2-digit', year: 'numeric' });
    return `<time class="num" datetime="${this.ui.esc(iso)}" title="${this.ui.esc(date.toLocaleString(this.ui.locale()))}">${this.ui.esc(text)}</time>`;
  }

  /** Why an entry is set aside, in a few words (src/deliveries.mjs ASIDE). */
  asideWord(reason) {
    const { t } = this.ui;
    return {
      resting: t('hibernating project'), older: t('older routine result'), merged: t('already merged'), notes: t('task note'),
      reviewed: t('review of merged work'), app: t("Chiefmate's internal document"),
    }[reason] ?? reason;
  }

  /**
   * The line under the count: what the list leaves out by default, or that it shows everything. "resting": an archived
   * project's deliveries may be among them (that project filtered; elsewhere they are in the archive's own section).
   */
  asideLine(count, resting = false) {
    const { t } = this.ui;
    if (!count) return '';
    if (this.all) return t('Showing everything, with the {count} {count:delivery|deliveries} set aside marked.', { count });
    return resting
      ? t('Only what is yours to read or decide. {count} set aside: merged work, task notes, internal documents, older routine results and hibernating projects.', { count })
      : t('Only what is yours to read or decide. {count} set aside: merged work, task notes, internal documents and older routine results.', { count });
  }

  /** How many are new of how many, in words (one and many apart). */
  countLine(c) {
    const { t } = this.ui;
    if (c.total === 1 && c.new) return t('1 new delivery');
    if (c.new) return c.new === 1 ? t('1 new of {total} deliveries', { total: c.total }) : t('{new} new of {total} deliveries', { new: c.new, total: c.total });
    return c.total === 1 ? t('1 delivery, already read') : t('{total} deliveries, all read', { total: c.total });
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
    const archived = this.ui.archived ?? (() => false);
    const entries = deliveriesOf(this.data.entries, { read: this.read });
    // an archived project's: in the section at the end, out of everything else (but when that project is the one filtered)
    const asleep = project && archived(project) ? [] : entries.filter(e => archived(e.project));
    const every = asleep.length ? entries.filter(e => !archived(e.project)) : entries;
    // by default, only what is the owner's to read or decide; "Show all" brings back what was set aside
    const all = forOwner(every, this.all);
    const mine = deliveriesOf(all, { project });
    const asideCount = deliveriesOf(every, { project }).filter(e => e.aside && ofType(e, this.type)).length;
    // the filter by kind, when the list has more than one; a kind gone from the list shows them all again
    const types = typeChips(mine);
    if (!types.some(x => x.type === this.type)) this.type = '';
    const list = mine.filter(e => ofType(e, this.type));
    const c = listCounts(list);
    const name = project ? this.data.projects.find(p => p.id === project)?.name ?? project : null;
    const line = c.total
      ? this.countLine(c)
      : '';
    const chips = projectChips(this.data.projects, all);
    // the project open keeps its chip when all of its deliveries are set aside
    if (project && !chips.some(p => p.id === project) && entries.some(e => e.project === project)) chips.push({ id: project, name, total: 0, new: 0 });
    const chip = (id, label, n) => `<a class="tab${(id ?? null) === project ? ' active' : ''}"${(id ?? null) === project ? ' aria-current="page"' : ''} href="#deliveries${id ? `/${encodeURIComponent(id)}` : ''}">${esc(label)}${n ? ` <span class="counter">${n}</span>` : ''}</a>`;
    const filter = chips.length > 1 || project ? `<nav class="tabs deliveries-filter" aria-label="${esc(t('Filter by project'))}">${chip(null, t('All deliveries'), listCounts(all).new)}${chips.map(p => chip(p.id, p.name, p.new)).join('')}</nav>` : '';
    const typeWord = { file: t('Files'), pr: t('Pull requests'), branch: t('Local branches'), routine: t('Routines') };
    const typeChip = (type, label, n) => `<button type="button" class="kind-chip${this.type === type ? ' active' : ''}" aria-pressed="${this.type === type}" data-deliveries-type="${type}">${esc(label)}${n ? ` <span class="num">${n}</span>` : ''}</button>`;
    // chips on the computer; on a phone, one list to pick from (the chips would take two rows over the list)
    const option = (type, label, n) => `<option value="${type}"${this.type === type ? ' selected' : ''}>${esc(label)} (${n})</option>`;
    const kinds = types.length ? `<div class="deliveries-types" role="group" aria-label="${esc(t('Filter by kind'))}">${typeChip('', t('Every kind'), mine.length)}${types.map(x => typeChip(x.type, typeWord[x.type], x.total)).join('')}</div>
      <label class="deliveries-type-pick"><span>${esc(t('Kind'))}</span><select data-deliveries-type-pick>${option('', t('Every kind'), mine.length)}${types.map(x => option(x.type, typeWord[x.type], x.total)).join('')}</select></label>` : '';
    const empty = asideCount && !this.all
      ? t('Nothing here waits for you to read or decide.')
      : project
        ? t('No deliveries in {project} yet.', { project: name })
        : t('No deliveries yet. A run that delivers a document, a table or a PDF shows here, as do the files of each project\'s study folders ("deliveries.folders" in its settings).');
    const shown = this.all ? c.total : c.total + asideCount;
    const toggle = asideCount ? `<button type="button" class="kind-chip deliveries-all${this.all ? ' active' : ''}" aria-pressed="${this.all}" data-deliveries-all>${esc(t('Show all'))} <span class="num">${shown}</span></button>` : '';
    const read = c.new ? `<button type="button" class="button secondary small" data-deliveries-read="${esc(project ?? '')}">${esc(t('Mark all as read'))}</button>` : '';
    const note = this.asideLine(asideCount, !!project && archived(project));
    const head = c.total || asideCount
      ? `<div class="deliveries-head"><p class="deliveries-line">${esc(line)}</p><div class="deliveries-actions">${toggle}${read}</div></div>${note ? `<p class="deliveries-aside-line">${esc(note)}</p>` : ''}`
      : '';
    const shelf = asleep.filter(e => !project || e.project === project);
    const archive = archiveFold('deliveries', shelf.length, `<ul class="deliveries">${shelf.map(e => this.rowHtml(e, { project: true, archive: true })).join('')}</ul>`, { t, esc });
    const html = `${filter}${kinds}${head}${c.total ? `<ul class="deliveries">${list.map(e => this.rowHtml(e, { project: !project })).join('')}</ul>` : shelf.length && !every.length ? '' : `<div class="empty">${esc(empty)}</div>`}${archive}`;
    this.ui.draw('#deliveries-view', html, html);
  }

  /** A project's panel: its count line, its newest few (new ones marked) and "See all deliveries". */
  drawPanel(id) {
    const { t, esc } = this.ui;
    if (!document.querySelector('#project-deliveries')) return;
    let body;
    if (!this.data) body = this.statusHtml();
    else {
      const every = deliveriesOf(this.data.entries, { project: id, read: this.read });
      // only what is the owner's to read or decide; the rest stays one tap away in Deliveries ("Show all")
      const list = forOwner(every);
      const c = listCounts(list);
      const aside = every.length - list.length;
      const more = `<a class="button secondary small" href="#deliveries/${encodeURIComponent(id)}">${esc(t('See all deliveries'))}</a>`;
      body = c.total
        ? `<p class="deliveries-line">${esc(this.countLine(c))}</p>
           <ul class="deliveries in-panel">${list.slice(0, PANEL_ROWS).map(e => this.rowHtml(e, { project: false })).join('')}</ul>
           ${more}`
        : aside
          ? `<div class="empty">${esc(this.ui.archived?.(id)
            ? t('Nothing here waits for you to read or decide. {count} set aside: merged work, task notes, internal documents, older routine results and hibernating projects.', { count: aside })
            : t('Nothing here waits for you to read or decide. {count} set aside: merged work, task notes, internal documents and older routine results.', { count: aside }))}</div>${more}`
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
    this.seen(key);
  }

  /** Marks deliveries read: { keys } or { all: true, project }; at once on screen, then on the server. */
  async markRead(body) {
    const keys = body.keys ?? deliveriesOf(this.data?.entries, { project: body.project || null }).filter(e => e.status === 'new').map(e => e.key);
    for (const k of keys) this.read.add(k);
    this.draw(this.counts);
    try {
      // the server takes up to 500 keys a call
      if (body.keys) for (let i = 0; i < body.keys.length; i += 500) await this.ui.api('/api/deliveries/read', { keys: body.keys.slice(i, i + 500) });
      else await this.ui.api('/api/deliveries/read', body);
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
    // A README's before and after, in the viewer with the delivery's other files.
    const compare = event.target.closest('[data-delivery-compare]');
    if (compare) {
      const e = this.data?.entries.find(x => x.key === compare.dataset.deliveryCompare);
      const c = e && compareLinks(e.compare, this.ui.t)[Number(compare.dataset.index)];
      if (c) this.ui.openFile(c.ref, { related: relatedOf(e) });
      if (e) this.seen(e.key);
      return true;
    }
    // A link it follows (its pull request, its run's page, a before and after in a new tab): marked read on the way.
    const link = event.target.closest('[data-delivery-link]');
    if (link) {
      this.seen(link.dataset.deliveryLink);
      return false;
    }
    const kind = event.target.closest('[data-deliveries-type]');
    if (kind) {
      this.type = kind.dataset.deliveriesType;
      this.drawView();
      return true;
    }
    const toggle = event.target.closest('[data-deliveries-all]');
    if (toggle) {
      this.all = !this.all;
      this.drawView();
      return true;
    }
    const all = event.target.closest('[data-deliveries-read]');
    if (all) {
      const project = all.dataset.deliveriesRead;
      // with a kind picked or entries set aside out of sight, only the ones shown
      const shown = forOwner(deliveriesOf(this.data?.entries, { project: project || null, read: this.read }), this.all);
      if (this.type || shown.length < deliveriesOf(this.data?.entries, { project: project || null }).length) {
        const keys = shown.filter(e => e.status === 'new' && ofType(e, this.type)).map(e => e.key);
        if (keys.length) this.markRead({ keys });
      } else this.markRead(project ? { all: true, project } : { all: true });
      return true;
    }
    return false;
  }

  /** The kind picked in the phone's list; true when the change was its. */
  change(event) {
    const pick = event.target.closest?.('[data-deliveries-type-pick]');
    if (!pick) return false;
    this.type = pick.value;
    this.drawView();
    return true;
  }

  /** Marks one delivery read, when it is new. */
  seen(key) {
    const e = this.data?.entries.find(x => x.key === key);
    if (e?.status === 'new' && !this.read.has(key)) this.markRead({ keys: [key] });
  }
}
