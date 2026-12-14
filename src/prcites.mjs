// What an old text names (an earlier session's summary, a memory, the project's notes, a board item) and where each
// stands now, so a live session's opening never repeats as current what was true when the text was written
// (src/worknow.mjs). Pull requests count only of the project's own repository, named as "PR #12", "PRs #12 and #13",
// "pull request 12", its address (.../pull/12) or "owner/name#12": a bare "#12" is usually a board item's number, never
// taken for one. Board items count as "item #12" ("items #12 and #13"), by the project's code ("AP-12", src/matters.mjs)
// and as a bare "#12" when the project's board has that item, unless a word before it names something else (a card, an
// issue, a defect...) or the same text names it as a pull request (CH-876: the crew writes "take #845 to the owner", as
// the opening lists the board); a run's branch, by its name. Only reads: GitHub's answers come from the opening's reading
// (src/prcheck.mjs), the board and the runs from the caller.
import { formatDate } from './i18n.mjs';

// A list after the first number: ", #13", " and #14", " e #15" (the same form as the first: with "#" when it had one).
const TAIL = String.raw`((?:\s*(?:,\s*(?:and\s+|or\s+|e\s+|ou\s+)?|\s+(?:and|or|e|ou)\s+|\s*[&/]\s*)#?\d+)*)`;
// Not "close-pr 2026-12-04-…" nor "--pr 12": a word glued to a hyphen before it is a command or a flag, and a number
// followed by a hyphen is a date or a run's id.
const PR_WORDS = new RegExp(String.raw`(?<![\w-])(?:PRs?|pull\s+requests?)\s*(#?)(\d+)\b(?!-)${TAIL}`, 'gi');
const ITEM_WORDS = new RegExp(String.raw`\b(?:board\s+)?(?:items?|itens)\s*(#?)(\d+)\b${TAIL}`, 'gi');
const ADDRESS = /\bhttps?:\/\/github\.com\/([\w-]+\/[\w.-]+?)\/pull\/(\d+)/gi;
const SHORT = /(?<![\w/.-])([\w-]+\/[\w.-]+)#(\d+)\b/g;
// A number after a word naming something other than a board item or a pull request (a card, a request, an issue, a
// defect, a gap, a reminder, a proposal, a recommendation, a run, a commit), with its list: never a bare item.
const OTHER_WORDS = new RegExp(String.raw`(?<![\p{L}\w-])(?:cart(?:ão|ões|ao|oes)|cards?|pedidos?|requests?|issues?|defeitos?|defects?|lacunas?|gaps?|lembretes?|reminders?|propostas?|proposals?|recomenda(?:ção|ções|cao|coes)|recommendations?|runs?|commits?)\s*\(?\s*(#?)(\d+)\b${TAIL}`, 'giu');
// A bare "#12": not glued to a word, a path or an entity ("x#1", "a/b#1", "&#38;"), nor a date or a run's id ("#12-").
const BARE = /(?<![\p{L}\w/.&-])#(\d+)\b(?!-)/gu;
// A board item by its project's code: "AP-845" (2 to 4 capitals or digits, the first a letter, as src/matters.mjs makes them).
const CODED = /(?<![\p{L}\w-])([A-Z][A-Z0-9]{1,3})-(\d+)\b(?!-)/gu;
const MAX = 20; // of each kind, per text

/** The numbers of a match and its list, in order: "#261, #262 and #263". */
function numbers(m) {
  const hash = m[1] === '#';
  const out = [Number(m[2])];
  for (const n of String(m[3] ?? '').matchAll(/(#?)(\d+)/g)) {
    if (hash && !n[1]) break; // "PR #12, 3 files": the list ended
    out.push(Number(n[2]));
  }
  return out;
}

/**
 * What a text names: { prs (numbers of pull requests of "repo", "owner/name" lowercase), items (board items' numbers, as
 * "item #12"), bare (numbers written "#12" alone: a board item's when the project's board has it, see citeMarks), coded
 * ([{ code, n }]: "AP-845"), mentions (those three together, [{ n, kind: "item", "bare" or "coded", code }], in the
 * text's order) }, each in the order it first appears, without repeats.
 */
export function citesOf(text, repo = '') {
  const s = String(text ?? '');
  const own = String(repo ?? '').toLowerCase();
  const prs = [];
  const items = [];
  const bare = [];
  const coded = [];
  const put = (list, n) => list.length < MAX && n > 0 && !list.includes(n) && list.push(n);
  const found = [];
  const mentions = [];
  // Where a number is already something's (a pull request, an item, a card...): a "#12" inside is no bare one.
  const taken = [];
  const take = m => taken.push([m.index, m.index + m[0].length]);
  for (const m of s.matchAll(PR_WORDS)) {
    found.push([m.index, numbers(m)]);
    take(m);
  }
  for (const m of s.matchAll(ADDRESS)) if (m[1].toLowerCase() === own) found.push([m.index, [Number(m[2])]]);
  for (const m of s.matchAll(SHORT)) {
    if (m[1].toLowerCase() === own) found.push([m.index, [Number(m[2])]]);
    take(m);
  }
  for (const [, list] of found.sort((a, b) => a[0] - b[0])) for (const n of list) put(prs, n);
  for (const m of s.matchAll(ITEM_WORDS)) {
    for (const n of numbers(m)) {
      put(items, n);
      mentions.push({ at: m.index, n, kind: 'item' });
    }
    take(m);
  }
  for (const m of s.matchAll(OTHER_WORDS)) take(m);
  for (const m of s.matchAll(BARE)) {
    if (taken.some(([a, b]) => m.index >= a && m.index < b)) continue;
    put(bare, Number(m[1]));
    mentions.push({ at: m.index, n: Number(m[1]), kind: 'bare' });
  }
  for (const m of s.matchAll(CODED)) {
    if (coded.length < MAX && !coded.some(c => c.code === m[1] && c.n === Number(m[2]))) coded.push({ code: m[1], n: Number(m[2]) });
    mentions.push({ at: m.index, n: Number(m[2]), kind: 'coded', code: m[1] });
  }
  return { prs, items, bare, coded, mentions: mentions.sort((a, b) => a.at - b.at).slice(0, 3 * MAX).map(({ at, ...x }) => x) };
}

/**
 * What the marks are read against: { repo, github (the opening's reading: { prs: [{ key, state, at }] } or null), items
 * (the project's board items), runs (the project's runs), code (the project's, "AP": its items written "AP-845") }.
 */
export function citeContext(repo, { github = null, items = [], runs = [], onGithub = !!repo, code = '' } = {}) {
  const own = String(repo ?? '').toLowerCase();
  const prs = new Map();
  for (const p of github?.prs ?? []) {
    const [r, n] = String(p.key ?? '').split('#');
    if (r === own) prs.set(Number(n), p);
  }
  return { repo: own, github, prs, onGithub, code: String(code ?? ''), items: new Map(items.map(i => [Number(i.id), i])), runs: runs.filter(r => r.branch && String(r.branch).length > 5) };
}

/** One pull request's mark: { text, checked }. */
function prMark(n, ctx) {
  const p = ctx.prs.get(n);
  const on = p?.at ? ` on ${formatDate(p.at)}` : '';
  if (p?.state === 'merged') return { text: `PR #${n} merged${on}`, checked: true };
  if (p?.state === 'closed') return { text: `PR #${n} closed without merging${on}`, checked: true };
  if (p?.state === 'open') return { text: `PR #${n} still open`, checked: true };
  return { text: `PR #${n} not checked now`, checked: false };
}

const ITEM_ENDED = { done: 'done', discarded: 'discarded' };

/**
 * What changed of what a text names, as marks: { marks (["PR #263 merged on 12/4/26", "item #374 done", ...]), unchecked
 * (pull requests GitHub didn't answer for, or past the reading's ceiling) }. Pull requests only of a project on GitHub;
 * board items only when they ended or were archived (named "item #12", by the project's code, or as a bare "#12" the
 * project's board has and the text doesn't name as a pull request); a run's branch only when its work was merged or
 * discarded.
 */
export function citeMarks(text, ctx) {
  if (!ctx) return { marks: [], unchecked: [] };
  const s = String(text ?? '');
  const { prs, mentions } = citesOf(s, ctx.repo);
  const counts = x => x.kind === 'item' || (x.kind === 'coded' && !!ctx.code && x.code === ctx.code) || (x.kind === 'bare' && ctx.items?.has(x.n) && !prs.includes(x.n));
  const items = [...new Set(mentions.filter(counts).map(x => x.n))].slice(0, MAX);
  const marks = [];
  const unchecked = [];
  if (ctx.onGithub) {
    for (const n of prs) {
      const m = prMark(n, ctx);
      marks.push(m.text);
      if (!m.checked) unchecked.push(n);
    }
  }
  for (const n of items) {
    const i = ctx.items.get(n);
    if (!i) continue;
    if (i.archived) marks.push(`item #${n} archived`);
    else if (ITEM_ENDED[i.status]) marks.push(`item #${n} ${ITEM_ENDED[i.status]}`);
  }
  for (const r of ctx.runs) {
    if (!s.includes(r.branch)) continue;
    if (r.merged) marks.push(`branch ${r.branch} merged (run ${r.id})`);
    else if (r.discarded) marks.push(`branch ${r.branch} discarded (run ${r.id})`);
  }
  return { marks, unchecked };
}

/** A paragraph after an old text (a memory, the notes) with where what it names stands now, or '' when there is nothing to say. */
export function nowNote(text, ctx, what = 'the text above') {
  const { marks } = citeMarks(text, ctx);
  return marks.length ? `\n\n(Where what this names stands now: ${marks.join('; ')}. This replaces what ${what} says of it.)` : '';
}

/** The marks of a text as a bracket at the end of its line (" [Now: ...]"), or '' when there are none. */
export function citeSuffix(text, ctx) {
  const { marks } = citeMarks(text, ctx);
  return marks.length ? ` [Now: ${marks.join('; ')}.]` : '';
}
