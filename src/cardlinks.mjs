// A card's attachments in Needs you ("links"): what the owner opens to decide without asking: an address on the web,
// a pull request, its files changed on GitHub, a file of the project or of a run (in the app's viewer), a run's report,
// an item of the board. The manager gives them with "ask-owner --link" and a step with "needs-you --link"
// ("Label=target", the label optional); the automatic cards (deliveries, pull requests, proposals, actions) get theirs
// from what they already have (cardLinks). Nothing here opens a file nor grants a new reading: an address is http(s)
// only, and a file is offered only once the viewer's own check lets it be opened (checkPath in src/files.mjs), else it
// is plain text with the reason. The viewer checks again on every opening.
import path from 'node:path';
import { blockedPlaces, checkPath, compareKind, newestCopy, projectPlaces, viewerRoots } from './files.mjs';
import { t } from './i18n.mjs';
import { clip } from './util.mjs';

/** The most attachments a card carries, and the longest label and target. */
export const LINKS_MAX = 8;
export const LABEL_MAX = 80;
export const TARGET_MAX = 1000;

const PR_URL = /^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/pull\/(\d+)\/?$/i;
const RUN_ID = /^[\w-]{1,80}$/;
// Words that start a target, never a label: "C:\…", "/…", "./…", "~/…", "#log/…", a scheme ("https://"), a prefix.
const NOT_A_LABEL = /:\/\/|^[a-z]:[\\/]|^[\\/.~#]|^(?:run|report|item|plan|pr):/i;

/**
 * One attachment as given ("Label=target", or the target alone; or { label, target }), stored as it will be offered:
 * { kind: url | pr | report | item | file, label ('' for the default one), href | run | item | path }. Refused with
 * a plain reason: an empty one, a control character, a target too long, any scheme other than http(s).
 */
export function parseLink(given) {
  let label = '';
  let target = '';
  if (given && typeof given === 'object') [label, target] = [String(given.label ?? ''), String(given.target ?? given.href ?? given.path ?? '')];
  else {
    const raw = String(given ?? '').trim();
    const eq = raw.indexOf('=');
    const left = eq > 0 ? raw.slice(0, eq).trim() : '';
    [label, target] = left && !NOT_A_LABEL.test(left) ? [left, raw.slice(eq + 1)] : ['', raw];
  }
  target = target.trim();
  if (!target) throw new Error(`An attachment needs a target: --link "Label=<address, file, run:<id>, item:<n> or <account>/<repository>#<n>>".`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(label + target)) throw new Error('An attachment has a control character.');
  if (target.length > TARGET_MAX) throw new Error(`An attachment's target has more than ${TARGET_MAX} characters.`);
  label = clip(label, LABEL_MAX);
  let m;
  if (/^https?:\/\//i.test(target)) {
    let url;
    try {
      url = new URL(target);
    } catch {
      throw new Error(`Not a valid address: ${clip(target, 120)}`);
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error(`Only http:// or https:// addresses, with no user or password in them: ${clip(target, 120)}`);
    return PR_URL.test(url.href) ? { kind: 'pr', label, href: url.href } : { kind: 'url', label, href: url.href };
  }
  if ((m = /^(?:#log\/|run:|report:)(.+)$/i.exec(target))) {
    if (!RUN_ID.test(m[1])) throw new Error(`Not a run's id: ${clip(m[1], 80)}`);
    return { kind: 'report', label, run: m[1] };
  }
  if ((m = /^(?:item:|plan:|#)(\d{1,7})$/i.exec(target))) return { kind: 'item', label, item: Number(m[1]) };
  if ((m = /^(?:pr:)?([\w-]+\/[\w.-]+)#(\d{1,7})$/i.exec(target))) return { kind: 'pr', label, href: `https://github.com/${m[1]}/pull/${m[2]}` };
  // Any other scheme (javascript:, file:, data:...) is refused; a drive letter ("C:\") is a path.
  if (/^[a-z][a-z0-9+.-]+:/i.test(target)) throw new Error(`Only http:// or https:// addresses: ${clip(target, 120)}`);
  return { kind: 'file', label, path: target };
}

/** The attachments as given (one, or a list), each once, at most LINKS_MAX: [] for none. Refused with the reason. */
export function parseLinks(given) {
  const list = (Array.isArray(given) ? given : given == null || given === '' ? [] : [given]).filter(x => x != null && x !== '');
  const links = [];
  for (const one of list) {
    const link = parseLink(one);
    if (!links.some(x => linkKey(x) === linkKey(link))) links.push(link);
  }
  if (links.length > LINKS_MAX) throw new Error(`At most ${LINKS_MAX} attachments on a card (${links.length} given): keep the ones the owner needs to decide.`);
  return links;
}

const linkKey = l => `${l.kind}:${l.href ?? l.run ?? l.item ?? l.path ?? ''}`.toLowerCase();

/** An address's default label: its host and path, short ("example.com/panel"). */
const addressLabel = href => {
  try {
    const u = new URL(href);
    return clip(`${u.host.replace(/^www\./, '')}${u.pathname === '/' ? '' : u.pathname}`, 60);
  } catch {
    return clip(href, 60);
  }
};

/**
 * The roots and protected places a card's files are checked against, read once per drawing: the viewer's own roots,
 * a project's limited to its own folders, the libraries and the extra folders (as the project's folder browser).
 */
export function linkContext(config) {
  let roots = null;
  let blocked = null;
  return {
    config,
    roots: project => (roots ??= viewerRoots(config)).filter(r => !project || !r.project || r.project === project),
    blocked: () => (blocked ??= blockedPlaces()),
  };
}

/** A file attachment as offered: { kind: file, label, path, page } once the viewer may open it, else { kind: text, label, text, why }. */
function fileLink(link, project, ctx) {
  const given = link.path;
  const name = path.basename(given.replace(/[\\/]+$/, '')) || given;
  try {
    const roots = ctx.roots(project);
    const blocked = ctx.blocked();
    let real;
    if (/^[a-z]:[\\/]/i.test(given) || /^[\\/]/.test(given)) real = checkPath(given, roots, { blocked }).real;
    else {
      const rel = given.replace(/\\/g, '/').replace(/^\.\//, '');
      if (rel.split('/').some(p => p === '..')) throw new Error(t('This file is outside the folders the viewer may open.'));
      const copy = newestCopy(rel, projectPlaces(ctx.config, project, roots), roots, blocked);
      if (!copy) throw new Error(t('File not found: {path}.', { path: rel }));
      real = copy.real;
    }
    const page = ['html', 'pdf'].includes(compareKind(real)) ? compareKind(real) : null;
    return { kind: 'file', label: link.label || path.basename(real), path: real, ...(page ? { page } : {}) };
  } catch (error) {
    return { kind: 'text', label: link.label || name, text: clip(given, 300), why: clip(error.message, 200) };
  }
}

/** The attachments as the app shows them, each with its label: files checked now (fileLink), the rest as given. */
export function resolveLinks(links, { project = null, ctx } = {}) {
  return (Array.isArray(links) ? links : []).slice(0, LINKS_MAX).map(l => {
    if (l.kind === 'file' && l.path) return fileLink(l, project, ctx);
    if (l.kind === 'file' && l.run && l.file) return { ...l, label: l.label || path.posix.basename(l.file) };
    if ((l.kind === 'url' || l.kind === 'pr' || l.kind === 'diff') && /^https?:\/\//i.test(l.href ?? '')) {
      const number = PR_URL.exec(l.href)?.[2];
      return { kind: l.kind, label: l.label || (l.kind === 'pr' && number ? t('PR #{number}', { number }) : addressLabel(l.href)), href: l.href };
    }
    if (l.kind === 'report' && RUN_ID.test(l.run ?? '')) return { kind: 'report', label: l.label || t('Full report'), run: l.run };
    if (l.kind === 'item' && Number.isInteger(l.item)) return { kind: 'item', label: l.label || t('Item #{number} of the board', { number: l.item }), item: l.item };
    return null;
  }).filter(Boolean);
}

/**
 * What an automatic card already has, as attachments: its pull request and the files it changed on GitHub, its before
 * and after (compare), its run's report, its board item and the run that proposed it.
 */
export function autoLinks(c, { items = [] } = {}) {
  const links = [];
  const pr = typeof c.url === 'string' && PR_URL.exec(c.url);
  if (pr) {
    links.push({ kind: 'pr', label: t('See the PR'), href: c.url });
    links.push({ kind: 'diff', label: t('Files changed on GitHub'), href: `${c.url.replace(/\/$/, '')}/files` });
  } else if (typeof c.url === 'string' && /^https?:\/\//i.test(c.url)) links.push({ kind: 'url', label: t('Open the address'), href: c.url });
  for (const x of Array.isArray(c.compare) ? c.compare : []) {
    const label = { html: t('Before and after'), pdf: t('Before and after (PDF)'), md: t('Before and after (text)') }[x?.kind];
    if (!label) continue;
    const page = ['html', 'pdf'].includes(x.kind) ? { page: x.kind } : {};
    if (typeof x.ref?.path === 'string') links.push({ kind: 'file', label, path: x.ref.path, ...page });
    else if (typeof x.ref?.run === 'string' && typeof x.ref?.file === 'string') links.push({ kind: 'file', label, run: x.ref.run, file: x.ref.file, ...page });
  }
  if (c.run) links.push({ kind: 'report', label: t('Full report'), run: c.run });
  if (c.item != null) {
    links.push({ kind: 'item', label: t('Item #{number} of the board', { number: c.item }), item: Number(c.item) });
    const proposed = c.kind === 'decision' ? items.find(i => i.id === Number(c.item))?.proposed_run : null;
    if (proposed && proposed !== c.run) links.push({ kind: 'report', label: t('Report of the run that proposed it'), run: proposed });
  }
  return links;
}

/**
 * A card's attachments: its own first (a question's, a call's), then what it already has (autoLinks), each once, at
 * most LINKS_MAX. A file on the disk is checked here, a before and after too (resolveLinks).
 */
export function cardLinks(c, own = [], { items = [], ctx } = {}) {
  const all = [];
  for (const l of [...resolveLinks(own, { project: c.project, ctx }), ...resolveLinks(autoLinks(c, { items }), { project: c.project, ctx })]) {
    if (!all.some(x => shownKey(x) === shownKey(l))) all.push(l);
  }
  return all.slice(0, LINKS_MAX);
}

const shownKey = l => `${l.kind === 'pr' || l.kind === 'url' ? 'web' : l.kind}:${l.href ?? l.run ?? ''}:${l.item ?? l.path ?? l.file ?? l.text ?? ''}`.toLowerCase();

// The verdict's opening words, before its reason: "Approve with caveats: …", "Aprovar. …", "Do not approve — …".
const VERDICT_WORDS = /^(?:do\s+not\s+approve|don't\s+approve|not\s+approve|approve(?:\s+with\s+(?:caveats|conditions))?|reject|n[ãa]o\s+aprovar|aprovar(?:\s+com\s+(?:ressalvas|condi[çc][õo]es))?|recusar)\b[\s.:;,—–-]*/i;

/** A recommendation's reason: its text past the verdict's words ("Approve with caveats: X" -> "X"), or ''. */
export function reasonOf(text) {
  return String(text ?? '').trim().replace(VERDICT_WORDS, '').trim().replace(/^./, ch => ch.toUpperCase());
}

/**
 * Why the manager recommends what a card recommends, apart from the recommendation itself (the app shows them once,
 * together): a question's own (ask-owner --why), a proposal's triage note, a delivery's or a pull request's review
 * reason; '' with no recommendation or no reason.
 */
export function recommendWhy(c, { items = [] } = {}) {
  if (c.why) return c.why;
  if (c.kind === 'decision') return clip(items.find(i => i.id === Number(c.item))?.recommend_note ?? '', 300);
  if (c.kind === 'merge' && !c.thirdParty && c.recommend) return clip(reasonOf(c.recommend), 300);
  return '';
}
