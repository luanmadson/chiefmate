// Matters and project codes. A matter is what a project's tasks are about, named as the owner would say it in a
// conversation ("Concursos", "Busca da capa"): a short name on each board item (item.matter), given by the manager when
// it adds, triages or queues a task (--matter), or by the owner in the app. A run queued without a board item gets one
// of its own (src/planning.mjs), so every task the crew does is a numbered task in a matter. A project's code goes
// before its tasks' numbers ("AP-682"): its own "code" in the settings, or one made from its name.

export const MATTER_MAX = 60;

/** A matter's name as given: spaces collapsed, at most 60 characters; "" for none. */
export const matterName = value => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MATTER_MAX).trim();

/** What two spellings of one matter share: no case, no accents ("Busca da capa" and "busca da  Capa" are one). */
export const matterKey = value => matterName(value).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * The name an item of a project gets: the spelling that project's matter already has when one has the same key (so
 * "concursos" joins "Concursos"), else the name as given; "" for none. items: the board's items.
 */
export function sameMatter(items, project, value) {
  const name = matterName(value);
  if (!name) return '';
  const key = matterKey(name);
  return (items ?? []).find(i => i.project === project && i.matter && matterKey(i.matter) === key)?.matter ?? name;
}

const CLOSED = ['done', 'discarded'];

/**
 * A project's matters, from its items not archived: [{ name, open, total, last }] (open: not done nor discarded; last:
 * the latest update), the one with the most open items first, then the latest. Items with no matter are left out.
 */
export function projectMatters(items, project) {
  const byKey = new Map();
  for (const i of items ?? []) {
    if (i.project !== project || i.archived || !i.matter) continue;
    const key = matterKey(i.matter);
    const m = byKey.get(key) ?? { name: i.matter, open: 0, total: 0, last: '' };
    m.total += 1;
    if (!CLOSED.includes(i.status)) m.open += 1;
    if ((i.updated ?? '') > m.last) m.last = i.updated ?? '';
    byKey.set(key, m);
  }
  return [...byKey.values()].sort((a, b) => b.open - a.open || b.last.localeCompare(a.last) || a.name.localeCompare(b.name));
}

// ---------- Codes ----------

const CODE = /^[A-Z][A-Z0-9]{1,3}$/;
// Left out of a name's initials: "Varal de Editais" is VE.
const LINKS = new Set(['A', 'AS', 'O', 'OS', 'E', 'DE', 'DA', 'DO', 'DAS', 'DOS', 'THE', 'OF', 'AND']);
const words = text => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/** The codes a project's name could have, best first: its first two words' initials, then its first word's letters. */
function candidates(id, name) {
  const all = words(name).filter(w => !LINKS.has(w));
  const first = all[0] ?? words(id)[0] ?? 'P';
  const list = all.length > 1 ? [all[0][0] + all[1][0]] : [];
  list.push(first.slice(0, 2));
  for (const letter of first.slice(2)) list.push(first[0] + letter);
  list.push(first.slice(0, 3));
  return list.filter(c => CODE.test(c));
}

/**
 * Each project's code, { <id>: "AP" }: its own "code" in the settings (2 to 4 letters or digits, the first a letter),
 * else one from its name: the initials of its first two words ("Atlas Público": AP), or the first two letters of a
 * one-word name ("Acervo": AC); when an earlier project has it already, the first letter and a later one ("Riffroom"
 * after "Riffdex": RF). In the settings' order, and never the same for two projects. projects: the settings' projects.
 */
export function projectCodes(projects) {
  const out = {};
  const used = new Set();
  const entries = Object.entries(projects ?? {});
  const take = (id, code) => {
    out[id] = code;
    used.add(code);
  };
  for (const [id, p] of entries) {
    const own = String(p?.code ?? '').trim().toUpperCase();
    if (CODE.test(own) && !used.has(own)) take(id, own);
  }
  for (const [id, p] of entries) {
    if (out[id]) continue;
    const code = candidates(id, p?.name || id).find(c => !used.has(c));
    if (code) take(id, code);
    else {
      // Every letter of the name taken: its first two and a number.
      const base = (words(id)[0] ?? 'P').padEnd(2, 'X').slice(0, 2);
      let n = 2;
      while (used.has(`${base}${n}`)) n++;
      take(id, `${base}${n}`);
    }
  }
  return out;
}

/** A task's reference: its project's code and its number ("AP-682"), or "#682" when its project has no code. */
export const taskRef = (item, codes = {}) => (codes?.[item?.project] ? `${codes[item.project]}-${item.id}` : `#${item?.id}`);

/** A task as written ("682", "#682", "AP-682"): { n, code } (code uppercase, or null); n is NaN when it is none of these. */
export function parseItemRef(text) {
  const m = /^\s*(?:#|([A-Za-z][A-Za-z0-9]{1,3})-)?(\d+)\s*$/.exec(String(text ?? ''));
  return m ? { n: Number(m[2]), code: m[1] ? m[1].toUpperCase() : null } : { n: Number.NaN, code: null };
}

// ---------- What a message is about ----------

/**
 * What a message of the owner's to the manager is about, checked: { project (one of the settings'), matter (its name,
 * optional) }, or null. The app tags one written on a matter's page with both, and one written with a project's tag in
 * the conversation with the project alone. A project not in the settings tags nothing.
 */
export function aboutOf(value, projects = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const project = String(value.project ?? '').trim();
  if (!project || !Object.hasOwn(projects ?? {}, project)) return null;
  const matter = matterName(value.matter);
  return { project, ...(matter ? { matter } : {}) };
}

/** The line the manager reads before such a message: which project, and which of its matters, it is about. '' with none. */
export function aboutLine(about, projects = {}) {
  if (!about?.project) return '';
  const name = projects?.[about.project]?.name;
  const project = name && name !== about.project ? `the project ${name} (${about.project})` : `the project ${about.project}`;
  return about.matter ? `[About ${project}, its matter "${about.matter}": written from that matter's page]` : `[About ${project}]`;
}

/** Whether two messages are about the same project and the same matter of it (or both about the project alone). */
export const sameAbout = (a, b) => !!a?.project && a.project === b?.project && matterKey(a.matter) === matterKey(b?.matter);

/**
 * What an answer of the manager's is about: what every message of the owner's it answers is about, when they all share
 * it; null when one has none, they differ, or there is none.
 */
export function answerAbout(messages) {
  const list = messages ?? [];
  const first = list[0]?.about;
  return first?.project && list.every(m => sameAbout(m.about, first)) ? { project: first.project, ...(first.matter ? { matter: first.matter } : {}) } : null;
}
