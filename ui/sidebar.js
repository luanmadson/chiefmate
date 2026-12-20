// The desktop sidebar and activity sheets share one reading of the app state. A project can be
// running, waiting for the owner and blocked on an earlier delivery at the same time.
import { sectionBlocks } from './tabs.js';
import { icon } from './marks.js';

export function sidebarProjects(state) {
  const pulse = new Map(state.pulse.projects.map(p => [p.id, p]));
  // The pulse arrives newest first. Start with the configured order even outside a section.
  const ordered = state.projects.map(project => pulse.get(project.id)).filter(p => p && !p.standing);
  return sectionBlocks(ordered, { within: 'setting' });
}

export function sessionKind(s) {
  if (s.status === 'login' || s.phase === 'login') return 'login';
  if (s.status === 'starting') return 'opening';
  if (s.mode !== 'app') return 'window';
  if (s.phase === 'paused') return 'paused';
  if (s.phase === 'permission' || (s.request?.kind === 'permission' && s.request.status === 'open')) return 'permission';
  if (s.turn?.waiting || s.phase === 'usage') return 'waiting';
  if (s.phase === 'working' || (s.phase === 'waiting' && s.consulting)) return 'active';
  return s.phase === 'waiting' ? 'owner' : 'open';
}

function runKind(r) {
  if (r.status === 'paused') return 'paused';
  if (r.needsYou) return 'owner';
  if (r.status === 'waiting' || r.onHold) return 'waiting';
  return r.agent || r.steps?.some(step => step.status === 'running') ? 'active' : 'opening';
}

export function projectActivity(state, p) {
  const runs = state.running.filter(r => r.project === p.id).map(run => ({ run, kind: runKind(run) }));
  const sessions = state.sessions.open.filter(s => s.project === p.id && s.status !== 'ended')
    .map(session => ({ session, kind: sessionKind(session) }));
  const queue = state.queue.filter(q => q.project === p.id);
  const counts = {};
  for (const { kind } of [...runs, ...sessions]) counts[kind] = (counts[kind] ?? 0) + 1;
  const held = queue.filter(q => q.hold || q.accountHold || q.waitsAfter?.length || q.waitsForCopy || p.hold).length;
  return { runs, sessions, queue, counts, held };
}

// Only identifiers, result kinds and times persist here, never conversation text or filenames.
const KEY = 'chiefmate.sidebar.v1';
const eventKey = e => JSON.stringify([e.type, e.id, e.at]);

export function completions(state) {
  const result = [];
  for (const r of state.history ?? []) {
    if (!r.project || !r.ended || !['done', 'failed', 'canceled'].includes(r.status)) continue;
    const delivery = r.status === 'done' && !!(r.pullRequest || state.decisions?.some(c => c.kind === 'merge' && c.run === r.id));
    result.push({ type: 'run', project: r.project, id: r.id, at: r.ended, kind: delivery ? 'delivery' : r.status });
  }
  for (const s of [...state.sessions.open, ...(state.sessions.recent ?? [])]) {
    // An update pause or stop en route to the next turn is not an answer. A false
    // result can also be an interruption, so it must not be labelled a failure.
    if (!s.project || s.mode !== 'app' || !s.lastTurn?.at || s.phase === 'paused') continue;
    if (!s.lastTurn.ok && s.phase !== 'waiting') continue;
    result.push({ type: 'session', project: s.project, id: s.id, at: s.lastTurn.at, kind: s.lastTurn.ok ? 'reply' : 'check' });
  }
  return result;
}

// The first snapshot establishes a baseline. The latest unread turn leads to the
// whole conversation, so several turns in that conversation need just one link.
export function advance(previous, state) {
  const now = Date.parse(state.now);
  if (!Number.isFinite(now) || previous?.until >= now) return { value: previous, arrived: [] };
  const projects = new Set(state.pulse.projects.filter(p => !p.standing).map(p => p.id));
  const pending = (previous?.pending ?? []).filter(e => projects.has(e.project));
  const arrived = [];
  const updates = completions(state);
  if (previous) {
    for (const e of updates) {
      if (!projects.has(e.project) || !(Date.parse(e.at) > previous.until) || previous.keys.includes(eventKey(e))) continue;
      const index = pending.findIndex(x => x.type === e.type && x.id === e.id);
      if (index >= 0) {
        if (Date.parse(pending[index].at) >= Date.parse(e.at)) continue;
        pending.splice(index, 1);
      }
      pending.unshift(e);
      arrived.push(e);
    }
  }
  pending.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { value: { until: now, keys: updates.map(eventKey), pending }, arrived };
}

export function readUpdates(value, keys) {
  return { ...value, pending: value.pending.filter(e => !keys.has(eventKey(e))) };
}

function load() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY));
    if (Number.isFinite(value?.until) && Array.isArray(value.keys) && Array.isArray(value.pending)
      && value.pending.every(e => e && typeof e.project === 'string' && typeof e.id === 'string' && typeof e.at === 'string')) return value;
  } catch { /* Storage disabled or unreadable. */ }
  return null;
}

function save(value) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* Keep it in memory for this visit. */ }
}

export function stateWords(kind, t) {
  switch (kind) {
    case 'active': return t('Working');
    case 'owner': return t('Waiting for you');
    case 'login': return t('Waiting for you to sign in');
    case 'permission': return t('Asks your permission');
    case 'paused': return t('Paused');
    case 'opening': return t('Preparing…');
    case 'waiting': return t('Waiting');
    case 'window': return t('In a separate window');
    default: return t('Live conversation open');
  }
}

function resultWords(kind, t) {
  switch (kind) {
    case 'reply': return t('New reply');
    case 'check': return t('Check the conversation');
    case 'delivery': return t('Delivery recorded');
    case 'failed': return t('Failed');
    case 'canceled': return t('Canceled');
    default: return t('Run ended');
  }
}

export function shortActivity(p, { runs, sessions, counts: c, queue, held }, t) {
  const tasks = runs.filter(turn => turn.kind === 'active').length;
  const chats = sessions.filter(turn => turn.kind === 'active').length;
  const action = (c.permission ?? 0) + (c.login ?? 0);
  const readings = [
    tasks && ['active', t('{count} {count:task|tasks}', { count: tasks })],
    chats && ['active', t('{count} {count:conversation|conversations}', { count: chats })],
    action && ['permission', c.permission && !c.login ? t('Permission') : c.login && !c.permission ? t('Sign in') : t('Action needed')],
    c.owner && ['owner', t('{count} waiting for you', { count: c.owner })],
    held && ['queued', t('{count} blocked', { count: held })],
    queue.length > held && ['queued', t('{count} in the queue', { count: queue.length - held })],
    c.paused && ['other', t('Paused')],
    c.waiting && ['other', t('Waiting')],
    c.opening && ['other', t('Preparing…')],
    (c.window || c.open) && ['other', t('Session open')],
    p.hold && !queue.length && ['other', t('Paused')],
  ].filter(Boolean);
  return readings;
}

// Reserve the first line for the project and its unread marks. When the
// second line is crowded, shorten the waits before shortening active work.
export function watchLine(words, activity) {
  const { counts, held, queue } = activity;
  const active = words.filter(([k]) => k === 'active');
  const rest = words.filter(([k]) => k !== 'active');
  if (words.map(([, word]) => word).join(' · ').length <= 27) return words;
  const compact = [...active];
  const actions = (counts.permission ?? 0) + (counts.login ?? 0);
  if (actions) compact.push(['permission', String(actions), 'warn']);
  if (counts.owner) compact.push(['owner', String(counts.owner), 'flag']);
  if (held) compact.push(['queued', String(held), 'lock']);
  if (queue.length > held) compact.push(['queued', String(queue.length - held), 'clock']);
  const other = rest.filter(([k]) => k === 'other');
  if (other.length && compact.length < 2) compact.push(other.shift());
  const remaining = other.length + Math.max(0, compact.length - 4);
  if (remaining) return [...compact.slice(0, 4), ['extra', '+' + remaining]];
  return compact;
}

// Keep all turns visible, including two conversations in different states on one project.
// Opening a session is distinct from a turn already doing work.
export function turnGroups(runs, sessions) {
  const working = [], opening = [], waiting = [];
  const add = entry => {
    const group = entry.kind === 'active' ? working : entry.kind === 'opening' ? opening : waiting;
    group.push(entry);
  };
  for (const run of runs) add({ run, kind: runKind(run) });
  for (const session of sessions) {
    if (session.status !== 'ended') add({ session, kind: sessionKind(session) });
  }
  return { working, opening, waiting };
}

// Count simultaneous turns separately, even when their project only needs naming once.
export function activeWork(runs, sessions) {
  const { working } = turnGroups(runs, sessions);
  const projects = new Set(working.map(({ run, session }) => (run ?? session).project).filter(Boolean));
  return { count: working.length, projects: [...projects] };
}

export function activityTitle(activity, t) {
  const tasks = activity.runs.filter(r => r.kind === 'active').map(r => r.run.title);
  const live = activity.sessions.filter(r => r.kind === 'active').map(r => sessionTitle(r.session, t));
  return tasks.concat(live).join(' · ');
}

const sessionTitle = (s, t) => s.subject || s.name || t('Live conversation open');
const runUrl = id => '#log/' + encodeURIComponent(id);

function detailHtml(p, a, news, state, ui) {
  const { t, esc, projectTile, sessionHash, shortDate, agentName, toolName } = ui;
  const row = (href, tone, label, title, detail, key = '') =>
    `<a class="watch-entry" href="${esc(href)}"${key ? ` data-update="${esc(key)}"` : ''}>
      <span class="watch-${tone}">${esc(label)}</span><strong>${esc(title)}</strong>
      ${detail ? `<small>${esc(detail)}</small>` : ''}</a>`;
  const join = words => words.filter(Boolean).join(' · ');
  const changes = news.map(e => {
    const record = e.type === 'session' ? [...state.sessions.open, ...(state.sessions.recent ?? [])].find(s => s.id === e.id)
      : state.history.find(r => r.id === e.id);
    const href = e.type === 'session' ? sessionHash(record ?? e) : runUrl(e.id);
    const title = e.type === 'session' ? sessionTitle(record ?? {}, t) : record?.title || t('See the run');
    return row(href, e.kind, resultWords(e.kind, t), title, shortDate(e.at), eventKey(e));
  });
  const tasks = a.runs.map(({ run: r, kind }) => {
    const step = r.steps?.find(x => x.status === 'running');
    const who = agentName(r.agent || step?.agent, p.id);
    return row(runUrl(r.id), kind, join([stateWords(kind, t), who, step?.tool && toolName(step.tool)]), r.title,
      join([r.step && r.steps?.length && t('Step {n} of {total}', { n: r.step, total: r.steps.length }),
        r.doing || r.actions?.at(-1)?.text, r.started && t('started {when}', { when: shortDate(r.started) })]));
  });
  const turns = [...a.sessions].sort((x, y) => Number(y.kind === 'active') - Number(x.kind === 'active')).map(({ session: s, kind }) => {
    const agent = s.consulting?.name ?? s.memberName;
    const since = s.turn?.last?.at ?? s.turn?.since ?? s.lastTurn?.at ?? s.started;
    return row(sessionHash(s), kind, join([stateWords(kind, t), agent && t(agent), toolName(s.tool)]), sessionTitle(s, t),
      join([s.turn?.last?.text, since && shortDate(since)]));
  });
  const waits = a.queue.map(q => {
    const why = q.waitsAfter?.map(w => w.title || w.run).join(', ');
    return row(runUrl(q.id), 'queued', t('In the queue'), q.title, why ? t('Waiting for {work}', { work: why })
      : q.hold || q.accountHold || q.waitsForCopy || p.hold ? t('On hold') : '');
  });
  const block = (title, list) => list.length ? `<div class="watch-heading">${esc(title)}</div>${list.join('')}` : '';
  const actions = news.length ? `<button class="button secondary small" type="button" data-watch-read>${esc(t('Mark updates as read'))}</button>` : '';
  const pending = p.needs.items.length ? t('{count} pending for you', { count: p.needs.items.length }) : '';
  return `<div class="watch-top">${projectTile(p.id)}<b>${esc(p.name)}</b>${pending ? `<span>${esc(pending)}</span>` : ''}</div>
    ${block(t('New since your last visit'), changes)}${actions}
    ${block(t('Tasks'), tasks)}${block(t('Live sessions'), turns)}${block(t('Queue'), waits)}
    ${!changes.length && !tasks.length && !turns.length && !waits.length ? `<p class="watch-empty">${esc(t('Nothing running'))}</p>` : ''}
    <a class="watch-open" href="${esc(ui.projectHash(p.id))}">${esc(t("Open the project's page"))} →</a>`;
}

export class Sidebar {
  constructor(ui) {
    this.ui = ui;
    this.list = document.getElementById('nav-projects');
    this.panel = document.getElementById('sidebar-detail');
    this.sheet = document.getElementById('project-activity');
    if (this.sheet) {
      document.addEventListener('click', event => {
        const button = event.target.closest('[data-activity]');
        if (!button || !this.data) return;
        this.hide();
        this.sheet.dataset.project = button.dataset.activity;
        this.renderSheet();
        this.sheet.showModal();
        this.sheet.scrollTop = 0;
      });
      this.sheet.addEventListener('click', event => {
        const target = event.target.closest('a, button');
        if (!target) return;
        if (target.hasAttribute('data-watch-read')) {
          const changes = target.closest('.activity-group').querySelectorAll('[data-update]');
          this.mark(new Set([...changes].map(link => link.dataset.update)));
          return;
        }
        this.sheet.close();
        if (target.dataset.update) this.mark(new Set([target.dataset.update]));
      });
    }
    this.desktop = matchMedia('(min-width: 901px)');
    this.snapshot = load();
    this.rows = new Map();
    this.desktop.addEventListener('change', () => this.draw(this.data, this.current));
    window.addEventListener('storage', event => {
      if (event.key !== KEY) return;
      this.snapshot = load();
      this.paint();
      this.ui.changed?.();
    });
    const rowOf = node => node?.closest?.('[data-watch]');
    const hideLater = () => {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        if (!this.panel.matches(':hover, :focus-within') && !this.anchor?.matches(':focus-within')) this.hide();
      }, 200);
    };
    this.list.addEventListener('pointerover', e => {
      const row = rowOf(e.target);
      if (!row || row.contains(e.relatedTarget) || e.pointerType === 'touch' || this.panel.matches(':focus-within')) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.open(row), 270);
    });
    this.list.addEventListener('pointerout', e => {
      const row = rowOf(e.target);
      if (row && !row.contains(e.relatedTarget)) hideLater();
    });
    this.panel.addEventListener('pointerenter', () => clearTimeout(this.timer));
    this.panel.addEventListener('pointerleave', hideLater);
    this.list.addEventListener('focusin', e => {
      const row = rowOf(e.target);
      if (row && e.target.matches(':focus-visible') && !this.returning) this.open(row);
    });
    this.list.addEventListener('click', e => {
      const trigger = e.target.closest('[data-watch-open]');
      if (trigger) this.open(rowOf(trigger), true);
      else this.hide();
    });
    this.panel.addEventListener('click', e => {
      const link = e.target.closest('a');
      if (link) {
        if (link.dataset.update) this.mark(new Set([link.dataset.update]));
        this.hide();
      } else if (e.target.closest('[data-watch-read]')) {
        this.mark(new Set([...this.panel.querySelectorAll('[data-update]')].map(x => x.dataset.update)));
        this.back();
      }
    });
    document.addEventListener('focusin', e => {
      if (!this.panel.contains(e.target) && !this.list.contains(e.target)) this.hide();
    });
    document.addEventListener('pointerdown', e => {
      if (!this.panel.contains(e.target) && !this.anchor?.contains(e.target)) this.hide();
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' && rowOf(e.target)) {
        e.preventDefault();
        this.open(rowOf(e.target), true);
      } else if (e.key === 'Escape' && this.anchor) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.panel.contains(document.activeElement)) this.back();
        else this.hide();
      }
    }, true);
    window.addEventListener('hashchange', () => {
      this.hide();
      // Opening the exact report or conversation elsewhere counts too. Hovering
      // over the project or opening its overview leaves the updates intact.
      if (this.sheet?.open) this.sheet.close();
      if (!this.snapshot?.pending.length || !this.data) return;
      const opened = this.snapshot.pending.filter(e => location.hash ===
        (e.type === 'session' ? this.ui.sessionHash(e) : runUrl(e.id)));
      if (opened.length) this.mark(new Set(opened.map(eventKey)));
    });
    window.addEventListener('resize', () => this.position());
    this.list.closest('nav').addEventListener('scroll', () => this.position(), true);
  }

  hide() {
    clearTimeout(this.timer);
    this.anchor?.querySelector('button').setAttribute('aria-expanded', 'false');
    this.anchor = null;
    this.panel.hidden = true;
  }

  back() {
    const link = this.anchor?.querySelector('a');
    this.hide();
    this.returning = true;
    link?.focus({ preventScroll: true });
    this.returning = false;
  }

  open(row, focus = false) {
    this.hide();
    if (!row?.isConnected || !this.desktop.matches || !this.data || !row.offsetHeight) return;
    this.anchor = row;
    row.querySelector('button').setAttribute('aria-expanded', 'true');
    this.detail();
    if (focus) this.panel.querySelector('a')?.focus({ preventScroll: true });
  }

  position() {
    if (!this.anchor) return;
    const box = this.anchor.getBoundingClientRect();
    const menu = this.list.closest('nav').getBoundingClientRect();
    const list = this.list.getBoundingClientRect();
    if (!box.height || box.bottom <= Math.max(menu.top, list.top) || box.top >= Math.min(menu.bottom, list.bottom)) return this.hide();
    this.panel.style.left = `${menu.right - 1}px`;
    this.panel.style.top = `${Math.max(8, Math.min(box.top - 8, innerHeight - this.panel.offsetHeight - 8))}px`;
  }

  detail() {
    const id = this.anchor?.dataset.watch;
    const item = this.rows.get(id);
    if (!item) return this.hide();
    const { panel } = this;
    const html = detailHtml(item.p, item.activity, item.news, this.data, this.ui);
    if (html !== this.detailKey) {
      const field = document.activeElement;
      const ref = panel.contains(field) && (field.dataset.update || field.getAttribute('href') || 'read');
      this.detailKey = html;
      panel.innerHTML = html;
      panel.setAttribute('aria-label', item.p.name);
      if (ref) {
        const next = [...panel.querySelectorAll('a, button')].find(x => (x.dataset.update || x.getAttribute('href') || 'read') === ref);
        (next ?? panel.querySelector('a')).focus({ preventScroll: true });
      }
    }
    if (panel.hidden) panel.scrollTop = 0;
    panel.hidden = false;
    this.position();
  }

  mark(keys) {
    this.snapshot = readUpdates(this.snapshot, keys);
    save(this.snapshot);
    this.paint();
    this.ui.changed?.();
  }

  news(id) {
    return (this.snapshot?.pending ?? []).filter(e => !id || e.project === id);
  }

  renderSheet() {
    const { data, sheet, ui } = this;
    const { t, esc } = ui;
    const id = sheet.dataset.project;
    const groups = [];
    for (const p of sidebarProjects(data).flatMap(block => block.projects)) {
      if (id && id !== p.id) continue;
      const news = this.news(p.id);
      const activity = projectActivity(data, p);
      if (!id && !news.length && !activity.runs.length && !activity.sessions.length && !activity.queue.length) continue;
      const rank = news.length || p.needs.urgent ? 0 : activity.counts.active ? 1 : 2;
      groups.push({ rank, html: `<section class="activity-group">${detailHtml(p, activity, news, data, ui)}</section>` });
    }
    const html = groups.sort((a, b) => a.rank - b.rank).map(x => x.html).join('')
      || `<p>${esc(t('Nothing active or waiting.'))}</p>`;
    const body = document.getElementById('activity-body');
    if (this.sheetKey === html) return;
    this.sheetKey = html;
    const focused = body.contains(document.activeElement) && document.activeElement.getAttribute('href');
    body.innerHTML = html;
    if (focused) [...body.querySelectorAll('a')].find(a => a.getAttribute('href') === focused)?.focus({ preventScroll: true });
  }

  // The update record belongs to the browser, including narrow layouts that
  // have no sidebar. Only its presentation depends on the window width.
  draw(data, current) {
    this.data = data;
    this.current = current;
    if (!this.desktop.matches) {
      this.hide();
      this.list.replaceChildren();
      this.structure = null;
      this.rows.clear();
    }
    if (!data) {
      this.hide();
      if (this.sheet?.open) this.sheet.close();
      return;
    }
    if (this.last !== data) {
      const { value, arrived } = advance(this.snapshot, data);
      this.last = data;
      if (value && value !== this.snapshot) {
        const changed = !this.snapshot || arrived.length || this.snapshot.pending.length !== value.pending.length
          || value.keys.join() !== this.snapshot.keys.join();
        this.snapshot = value;
        if (changed) save(value);
      }
    }
    this.paint();
  }

  paint() {
    const { data: s, list, ui } = this;
    if (s && this.sheet?.open) this.renderSheet();
    if (!s || !this.desktop.matches) return;
    const { esc, t, projectTile, projectHash } = ui;
    const blocks = sidebarProjects(s);
    const shell = blocks.map(b => (b.section ? `<div class="nav-section">${esc(b.section.name)}</div>` : '')
      + b.projects.map(p => `<div class="watch-row" data-watch="${esc(p.id)}">
        <a class="nav-project" href="${esc(projectHash(p.id))}" data-project="${esc(p.id)}">
          ${projectTile(p.id)}<span class="nav-name">${esc(p.name)}</span><span class="watch-status"></span>
        </a>
        <button class="watch-more" type="button" data-watch-open aria-controls="sidebar-detail" aria-expanded="false"></button>
      </div>`).join('')).join('');
    if (this.structure !== shell) {
      this.hide();
      this.structure = shell;
      list.innerHTML = shell;
      this.rows = new Map([...list.querySelectorAll('[data-watch]')].map(row => [row.dataset.watch, { row }]));
    }
    for (const p of blocks.flatMap(b => b.projects)) {
      const item = this.rows.get(p.id);
      const { row } = item;
      const link = row.querySelector('a');
      const button = row.querySelector('button');
      const status = row.querySelector('.watch-status');
      const a = projectActivity(s, p);
      const news = this.news(p.id);
      Object.assign(item, { p, activity: a, news });
      const words = shortActivity(p, a, t);
      const compact = watchLine(words, a);
      const lines = compact.map(([kind, word, mark], index) => {
        const glyph = mark ? icon(mark) : kind === 'active' && !index ? icon('run', 'spin') : '';
        return `<span class="watch-${kind}${mark ? ' symbol' : ''}">${glyph}${esc(word)}</span>`;
      }).join('');
      row.classList.toggle('dense', compact.length > 2 || compact.some(([, , mark]) => mark)
        || words.map(([, word]) => word).join(' · ').length > 23);
      const count = p.needs.items.length;
      const pending = count ? t('{count} pending for you', { count }) : '';
      const failed = news.some(e => e.kind === 'failed');
      const single = news.length === 1 ? news[0].kind : null;
      const tone = failed ? 'failed' : single === 'check' ? 'check' : ['done', 'canceled'].includes(single) ? 'neutral' : 'new';
      const fresh = !news.length ? '' : failed ? t('Failed') : single === 'check' ? t('Check conversation')
        : single === 'done' ? t('Ended') : single === 'canceled' ? t('Canceled') : t('{count} new', { count: news.length });
      const marks = (news.length ? `<span class="watch-fresh watch-${tone}">${esc(fresh)}</span>` : '')
        + (count ? `<span class="attn-mark" data-level="${p.needs.urgent ? 'urgent' : 'important'}">${count}</span>` : '')
        || icon('eye');
      if (item.lines !== lines) {
        status.innerHTML = lines;
        item.lines = lines;
      }
      if (item.marks !== marks) {
        button.innerHTML = marks;
        item.marks = marks;
      }
      const info = [p.name, ...words.map(([, word]) => word), pending, fresh].filter(Boolean).join(' · ');
      link.setAttribute('aria-label', info);
      status.title = info;
      button.setAttribute('aria-label', t('Activity of {name}', { name: info }));
      row.classList.toggle('has-state', !!lines);
      row.classList.toggle('has-marks', !!(count || news.length));
      row.classList.toggle('has-news', !!news.length);
      row.classList.toggle('is-working', !!a.counts.active);
      row.classList.toggle('has-failure', failed);
      if (this.current === p.id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (this.anchor) this.detail();
  }
}
