// The Context section (#rules[/<agent key>]; GET /api/agent-context, src/agentcontext.mjs): each agent's rules in force,
// the manager first. On the left, the agents, each with the size of its rules and how many of their changes are new for
// you; on the right, the agent open: the layers of its instructions in the order they reach it, each in the color of
// where it comes from (Chiefmate's base text, your settings, a project, what the agent keeps itself) with its latest
// change; what each of its projects adds; then its changes, lines added and removed (ui/instructions.js, below it).

/** Where a layer comes from, in the order of the legend. */
export const CATEGORIES = ['base', 'settings', 'project', 'memory'];
const FRESH_MS = 60_000;

/** The agent an address opens: "#rules/<key>" gives its key, "#rules" null; undefined when the address is another section's. */
export function rulesAddress(hash) {
  const m = /^#rules(?:\/(.+))?$/.exec(hash ?? '');
  if (!m) return undefined;
  return m[1] ? decodeURIComponent(m[1]) : null;
}

/** The address of the section, open on an agent or not. */
export const rulesHash = key => (key ? `#rules/${encodeURIComponent(key)}` : '#rules');

/** The instructions' history filter of an agent's key: its id, and its project for a project's member or team lead ("<id>@<project>"). */
export function historyFilter(key) {
  const [agent, project] = String(key ?? '').split('@');
  return { agent: agent || null, project: project || null };
}

/** A size in tokens, short ("≈1.5K tokens"). */
export function sizeWords(n, { t, locale }) {
  const size = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(Math.max(0, n ?? 0));
  return t('≈{size} tokens', { size });
}

/** Who changed a layer last, in words; '' when unknown. */
export function byWords(last, { t, agentName = id => id } = {}) {
  const by = String(last?.by ?? '');
  if (by === 'owner') return t('by you');
  if (by === 'manager') return t('by the manager');
  if (by === 'agent') return t('by the agent itself');
  if (by.startsWith('agent:') && by.length > 6) return t('by {agent}', { agent: agentName(by.slice(6)) });
  if (by === 'outside') return t('outside the app');
  return '';
}

/** The words of a category, for its label and the legend. */
export function categoryWord(category, t) {
  return { base: t("Chiefmate's base"), settings: t('Your settings'), project: t('Project'), memory: t('Memory') }[category] ?? category;
}

/** The groups of the list, in order: the manager, the general crew, the projects' own crews, hired agents, team leads. */
export function groupsOf(agents) {
  const order = [['manager', 'manager'], ['role', 'crew'], ['member', 'members'], ['agent', 'agents'], ['lead', 'leads']];
  return order.map(([kind, group]) => ({ group, agents: (agents ?? []).filter(a => a.kind === kind) })).filter(g => g.agents.length);
}

export class AgentContext {
  constructor(ui) {
    this.ui = ui;
    this.list = null; // the last GET /api/agent-context
    this.listAt = 0;
    this.detail = new Map(); // key -> { data, at }
    this.error = null;
    this.loading = new Set();
    this.seen = null; // the history's counts when the data was read: a change recorded or read since reads it again
  }

  /** The agent open: the address's, else the manager (on a wide screen). */
  key() {
    const asked = rulesAddress(location.hash);
    if (asked) return asked;
    return this.ui.narrow() ? null : this.list?.agents?.[0]?.key ?? null;
  }

  /** Reads what is on screen when it is missing, older than a minute, or the instructions changed or were read since (counts: the state's { total, new }). */
  ensure(counts = null) {
    if (!this.ui.shown()) return;
    const seen = counts ? `${counts.total}/${counts.new}` : null;
    if (seen != null && this.seen != null && seen !== this.seen) {
      // read again, what is on screen staying meanwhile
      this.listAt = 0;
      for (const d of this.detail.values()) d.at = 0;
    }
    if (seen != null) this.seen = seen;
    if ((!this.list || Date.now() - this.listAt > FRESH_MS) && !this.loading.has('')) this.load('');
    const key = this.key();
    const had = key ? this.detail.get(key) : null;
    if (key && (!had || Date.now() - had.at > FRESH_MS) && !this.loading.has(key)) this.load(key);
  }

  async load(key) {
    this.loading.add(key);
    try {
      const data = await this.ui.api(`/api/agent-context${key ? `?agent=${encodeURIComponent(key)}` : ''}`);
      if (key) this.detail.set(key, { data, at: Date.now() });
      else [this.list, this.listAt] = [data, Date.now()];
      this.error = null;
    } catch (error) {
      this.error = error.message;
      if (key) this.detail.set(key, { data: this.detail.get(key)?.data ?? null, at: Date.now(), error: error.message });
    }
    this.loading.delete(key);
    this.draw();
  }

  /** The section, from the app's state (its instructions' counts): the nav's counter, then the view when it is shown. */
  draw(counts = null) {
    if (counts) this.counts = counts;
    const n = this.counts?.new ?? 0;
    const label = n ? this.ui.esc(this.ui.t('{count} new {count:change|changes}', { count: n })) : '';
    this.ui.draw('#counter-rules', label, label);
    this.ensure(this.counts);
    if (!this.ui.shown()) return;
    const { t, esc } = this.ui;
    const key = this.key();
    const open = key ? this.detail.get(key) : null;
    const narrow = this.ui.narrow();
    const list = !narrow || !key ? this.listHtml(key) : '';
    const detail = key ? this.detailHtml(key, open) : '';
    const html = `<div class="rules${key ? ' rules-open' : ''}">${list ? `<nav class="rules-list" aria-label="${esc(t('Agents'))}">${list}</nav>` : ''}${detail ? `<div class="rules-agent">${detail}</div>` : ''}</div>`;
    // Drawn again, the box of its changes is new and empty: ui/instructions.js draws them there again.
    if (this.ui.draw(this.ui.box, JSON.stringify([key, narrow, this.list?.agents, open?.data, open?.error, this.error]), html)) this.ui.forget('#rules-changes');
    this.ui.changes();
  }

  listHtml(key) {
    const { t, esc } = this.ui;
    if (!this.list) return `<p class="hint">${esc(this.error ? t('Could not read the agents: {error}', { error: this.error }) : t('Reading the agents…'))}</p>`;
    const titles = { manager: t('Manager'), crew: t('General crew'), members: t("Projects' own crews"), agents: t('Hired agents'), leads: t('Team leads') };
    return groupsOf(this.list.agents).map(g => `<div class="rules-group"><h2>${esc(titles[g.group])}</h2>${g.agents.map(a => {
      const fresh = a.new ? `<span class="rules-new" title="${esc(t('{count} new {count:change|changes} to its instructions', { count: a.new }))}">${esc(String(a.new))}</span>` : '';
      const off = a.status === 'inactive' ? ` <span class="rules-off">${esc(t('inactive'))}</span>` : '';
      return `<a class="rules-item${a.key === key ? ' active' : ''}" href="${esc(rulesHash(a.key))}"${a.key === key ? ' aria-current="page"' : ''}>
          <span class="rules-name">${esc(a.name)}${off}</span>${fresh}
          <span class="rules-role" title="${esc(a.role ?? '')}">${esc(a.role ?? '')}</span><span class="rules-size">${esc(sizeWords(a.tokens, { t, locale: this.ui.locale() }))}</span>
        </a>`;
    }).join('')}</div>`).join('');
  }

  detailHtml(key, open) {
    const { t, esc } = this.ui;
    const back = this.ui.narrow() ? `<a class="button secondary small rules-back" href="#rules"><span aria-hidden="true">←</span>${esc(t('Every agent'))}</a>` : '';
    if (!open?.data) {
      const text = open?.error ? t('Could not read its rules: {error}', { error: open.error }) : t('Reading its rules…');
      return `${back}<p class="hint">${esc(text)}</p>`;
    }
    const { agent, layers, projects } = open.data;
    const fmt = { t, locale: this.ui.locale() };
    const legend = CATEGORIES.map(c => `<span class="rules-cat" data-category="${c}">${esc(categoryWord(c, t))}</span>`).join('');
    const tool = agent.kind === 'manager' ? '' : ` · ${esc(agent.tool === 'claude' ? 'Claude Code' : agent.tool)}${agent.model ? ` · ${esc(agent.model)}` : ''}`;
    const head = `<div class="rules-head">
        <h2>${esc(agent.name)}</h2>
        <p class="rules-line">${esc(agent.role ?? '')}${agent.role ? ' · ' : ''}${esc(t('rules: {size}', { size: sizeWords(agent.tokens, fmt) }))}${tool}</p>
        <p class="rules-legend">${legend}</p>
      </div>`;
    const own = `<section class="rules-part"><h3>${esc(t('Rules in force, in the order they reach it'))}</h3>${layers.map(l => this.layerHtml(key, l)).join('') || `<p class="hint">${esc(t('No rules of its own.'))}</p>`}</section>`;
    const adds = projects.length ? `<section class="rules-part"><h3>${esc(t('What each project adds'))}</h3>${projects.map(p => `<div class="rules-project">
          <h4>${esc(p.name)} <a class="rules-link" href="#project/${esc(encodeURIComponent(p.id))}/context">${esc(t('everything a step gets there'))}</a></h4>
          ${p.layers.map(l => this.layerHtml(`${key}/${p.id}`, l)).join('')}
        </div>`).join('')}</section>` : '';
    const changes = `<section class="rules-part"><h3>${esc(t('Latest changes'))}</h3><div id="rules-changes" class="rules-changes"></div></section>`;
    return `${back}${head}${own}${adds}${changes}`;
  }

  /** One layer: its category, its name, where it comes from, its size and latest change, its text folded. */
  layerHtml(where, l) {
    const { t, esc } = this.ui;
    const when = l.last?.at ? [t('changed {when}', { when: this.ui.relative(l.last.at) }), byWords(l.last, { t, agentName: id => this.ui.agentName(id) })].filter(Boolean).join(' ') : '';
    const fresh = l.last?.new ? `<span class="rules-fresh">${esc(t('new'))}</span>` : '';
    const note = l.key === 'notes' ? `<p class="hint">${esc(t('Not in every answer: the manager reads them when it needs to, and gets them whole when its conversation is renewed.'))}</p>`
      : l.key === 'live' ? `<p class="hint">${esc(t('Only in its live sessions ("Work now"): its steps in the runs never get them.'))}</p>` : '';
    return `<details class="rules-layer" data-category="${esc(l.category)}" data-keep-open="${esc(`${where}:${l.source}`)}"${l.last?.new ? ' open' : ''}>
        <summary>
          <span class="rules-cat" data-category="${esc(l.category)}">${esc(categoryWord(l.category, t))}</span>
          <span class="rules-label">${esc(l.label)}</span>${fresh}
          <span class="rules-meta"><code>${esc(l.source)}</code> · ${esc(sizeWords(l.tokens, { t, locale: this.ui.locale() }))}${when ? ` · ${esc(when)}` : ''}</span>
        </summary>
        ${note}<pre class="rules-text">${esc(l.text)}</pre>
      </details>`;
  }
}
