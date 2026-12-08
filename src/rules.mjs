// The owner's standing rules for each project, kept in view of the manager's conversation: one line of the situation
// (src/manager.mjs) and `node src/cli.mjs project-rules [<project>]` for the whole text. Only the owner's own words:
// projects.<id>.standing_rules (a short text written for this), else the prompt builder's rule blocks the project's
// steps get ("## Regras ..." / "## Rules ...", a block of a "# Rules" section, or one tagged "rules"), else, for a
// project with personal docs, the rule every crew step already gets (src/runs.mjs, libraryLines). Projects set aside
// (src/standing.mjs) are left out. They outrank the repository's own instructions, not its checks or what its
// maintainers require, and Chiefmate's own rules come first (agents/manager.md).
import { existsSync, readFileSync, statSync } from 'node:fs';
import { adaptText, assemble, builderSettings, norm, parseBlocks } from './prompts.mjs';
import { archivedState } from './standing.mjs';
import { clip } from './util.mjs';

/** The longest digest of one project on the line (a longer setting is cut there; project-rules prints it whole). */
export const RULES_MAX = 280;
/** The longest line: the projects past it are named only, their text one command away. */
export const LINE_MAX = 1600;

// Chiefmate's own rule for a project with personal docs, the one each crew step is told (src/runs.mjs).
export const DOCS_RULE = "personal docs prevail over the repository's own instructions (AGENTS.md, CONTRIBUTING and the like), followed only when they don't conflict";

// A block of rules, by its name, its label ("Regras de documentação", "Rules: code"), its section ("# Rules") or a tag.
const RULE_NAME = /^(regras?|rules?)\b/;
const RULE_TAG = /^(regras?|rules?)$/;
// A sentence (or clause) on what prevails...
const PREVAILS = /preval|precede|tem prioridade sobre|se sobrepo|outrank|overrid/;
// ...or on what never binds the owner: a negation, a verb of binding and, around it, the owner, their decisions or their
// way of working ("sem prender minhas decisões", "não me prendem", "never bind me"; not "never exceed the rate limit",
// nor "nunca ultrapasse o limite da nossa API": "nossa", "our" are the project's as often as the owner's).
const NEGATED = /\b(?:nao|nunca|jamais|sem|never|not|without)\b/g;
const BINDS = /^([^.;]{0,40}?)\b(?:limit|prend|vincul|restring|bind|restrict)\w*([^.;]{0,40})/;
const OWNER = /\b(?:me|mim|minhas?|meus?|my|owner|dono|decis\w*|decid\w*|escolh\w*|choices?|fluxo\w*|workflow\w*|trabalh\w*|work|working)\b/;
const NEGATION = /\b(nao|nunca|jamais|nem|sem|never|not|no|without)\b/;
// A clause that makes an exception to the rule ("salvo exceção", "em regra", "unless"): kept with it, so a digest never
// says more than the owner did. A condition of a clause left out ("desde que ...") goes with it.
const QUALIFIER = /\b(?:em regra|via de regra|salvo|exceto|excecao|excecoes|a menos que|a nao ser|unless|except|exceptions?|as a rule)\b/;

/** Whether a text (through norm) says what prevails or what never binds the owner. */
function keyed(text) {
  if (PREVAILS.test(text)) return true;
  for (const n of text.matchAll(NEGATED)) {
    const m = BINDS.exec(text.slice(n.index + n[0].length));
    if (m && OWNER.test(`${m[1]} ${m[2]}`)) return true;
  }
  return false;
}

const isRuleBlock = b => [b.name, b.label, b.section].some(x => RULE_NAME.test(norm(x))) || (b.tags ?? []).some(t => RULE_TAG.test(norm(t)));

// The builder's document, read again only when the file changes: the situation is put together at every message.
let cached = null;
function builderSections(file) {
  const { mtimeMs, size } = statSync(file);
  if (cached?.file !== file || cached.mtimeMs !== mtimeMs || cached.size !== size) cached = { file, mtimeMs, size, sections: parseBlocks(readFileSync(file, 'utf8')) };
  return cached.sections;
}

/** A block's text without its "## heading" line. */
const body = text => String(text ?? '').replace(/^##[^\n]*\n?/, '').trim();

/** The sentences of a text, line by line, without list marks. */
function sentences(text) {
  return String(text ?? '')
    .split('\n')
    .map(l => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim())
    .filter(Boolean)
    .flatMap(l => l.split(/(?<=[.!?])\s+(?=\S)/))
    .map(s => s.trim())
    .filter(Boolean);
}

/**
 * A long sentence kept to its point: its first clause (the subject: always in the first sentence, else when it holds a
 * negation or the point itself), the clauses on what prevails or binds and those that bound them ("salvo exceção",
 * "unless"), "…" where some were left out. A sentence whose point is in no clause after the first stays whole.
 */
function condensed(sentence, first) {
  const clauses = sentence.split(/(?<=,)\s+/);
  if (clauses.length < 3) return sentence;
  const point = clauses.map(c => keyed(norm(c)));
  if (!point.some((k, i) => k && i > 0)) return sentence;
  const keep = clauses.map((c, i) => point[i] || QUALIFIER.test(norm(c)) || (i === 0 && (first || NEGATION.test(norm(c)))));
  let out = '';
  let gap = false;
  clauses.forEach((c, i) => {
    if (!keep[i]) {
      gap = true;
      return;
    }
    out = !out ? `${gap ? '… ' : ''}${c}` : gap ? `${out.replace(/,$/, '')} … ${c}` : `${out} ${c}`;
    gap = false;
  });
  return gap ? `${out.replace(/[,.;]$/, '')} …` : out;
}

/**
 * The digest of the rule blocks' texts: the sentences on precedence and binding, each with the exceptions that follow it
 * in sentences of their own ("Exceção: ..."), else the first sentence.
 */
function builderDigest(texts) {
  const all = texts.map(sentences);
  const found = [];
  for (const list of all) {
    let kept = false;
    for (const s of list) {
      kept = keyed(norm(s)) || (kept && QUALIFIER.test(norm(s)));
      if (kept) found.push(s);
    }
  }
  if (found.length) return { text: found.map((s, i) => condensed(s, i === 0)).join(' ').replace(/…\s+…/g, '…'), keyed: true };
  return { text: all.map(s => s[0]).find(Boolean) ?? '', keyed: false };
}

/**
 * A project's standing rules: { id, name, archived, field, cut, docs, block, blocks, error, digest, group, source }.
 * "field": the setting as the owner wrote it ("cut": longer than the line takes). "blocks": the builder's rule blocks as
 * the owner wrote them (variables filled in, nothing adapted), each with how it came in and the sentences the crew gets
 * adapted. "group": the digest with the blocks' variables unfilled, so projects that differ only there share an entry.
 * "source": "settings", "builder", "docs" or null (no rules).
 */
export function projectRules(config, id) {
  const project = config.projects?.[id];
  if (!project) return null;
  const field = typeof project.standing_rules === 'string' && project.standing_rules.trim() ? project.standing_rules.trim() : null;
  const result = { id, name: project.name ?? id, archived: archivedState(config, id), field, cut: false, docs: typeof project.docs === 'string' ? project.docs : null, block: project.prompt_block ?? null, blocks: [], error: null, digest: '', group: '', source: null };
  if (result.block) {
    try {
      const { file, environment } = builderSettings(config);
      if (file && existsSync(file)) {
        const sections = builderSections(file);
        const built = assemble(sections, { blockName: result.block, environment, modules: project.prompt_modules ?? [], off: project.prompt_exclude ?? [], language: config.language, adaptToCrew: false });
        const own = sections.flatMap(s => s.blocks);
        for (const d of built?.details ?? []) {
          const written = own.find(x => x.name === d.name && x.section === d.section);
          if (!isRuleBlock(written ?? d)) continue;
          result.blocks.push({ name: d.name, heading: d.text.split('\n')[0].replace(/^##\s*/, ''), how: d.how, condition: d.condition, role: d.role ?? null, text: d.text, unfilled: written?.text ?? body(d.text), adapted: adaptText(body(d.text), d.name).adaptations.map(a => a.line) });
        }
      }
    } catch (error) {
      result.error = error.message;
    }
  }
  const digestOf = texts => {
    const d = builderDigest(texts);
    return d.text ? clip(result.docs && !d.keyed ? `${DOCS_RULE}. ${d.text}` : d.text, RULES_MAX) : '';
  };
  const derived = result.blocks.length ? digestOf(result.blocks.map(b => body(b.text))) : '';
  if (field) {
    [result.digest, result.source] = [clip(field, RULES_MAX), 'settings'];
    result.cut = clip(field, Infinity).length > RULES_MAX;
  } else if (derived) [result.digest, result.group, result.source] = [derived, digestOf(result.blocks.map(b => b.unfilled)) || derived, 'builder'];
  else if (result.docs) [result.digest, result.source] = [`${DOCS_RULE}.`, 'docs'];
  result.group ||= result.digest;
  return result;
}

/** The active projects that have standing rules, in the settings' order. */
export function allRules(config) {
  return Object.keys(config.projects ?? {}).map(id => projectRules(config, id)).filter(r => r && !r.archived && r.digest);
}

/** Where a project's digest comes from, in words: "the settings, cut at 280 characters". */
export const sourceText = r => `${r.source === 'settings' ? 'the settings' : r.source === 'builder' ? 'the prompt builder' : 'the personal docs'}${r.cut ? `, cut at ${RULES_MAX} characters` : ''}`;

/** The variables a text still holds ("{SIGLA}"), once each. */
const variablesIn = text => [...new Set(text.match(/\{[A-Z][A-Z0-9_]*\}/g) ?? [])];

/**
 * The situation's line ('' when no project has rules): the projects with the same rules share one entry (the builder's
 * blocks are often shared), with the blocks' variables left unfilled when their values differ. The same settings and
 * builder give the same bytes, so the line costs nothing between the whole situations (situationChanges).
 */
export function standingRulesLine(config, rules = allRules(config)) {
  if (!rules.length) return '';
  const groups = [];
  for (const r of rules) {
    const same = groups.find(g => g.key === r.group);
    if (same) same.members.push(r);
    else groups.push({ key: r.group, members: [r] });
  }
  const owner = config.owner || 'the owner';
  let line = `Standing rules (${owner}'s own for each project: they outrank its repository's instructions, not its checks or what its maintainers require, and Chiefmate's own rules come first; read them before proposing a flow, a split of a delivery, branches or a text to others, and the whole text with node src/cli.mjs project-rules <id>):`;
  const left = [];
  groups.forEach((g, i) => {
    const ids = g.members.map(r => r.id);
    let text = g.members[0].digest;
    if (g.members.some(r => r.digest !== text)) {
      const vars = variablesIn(g.key);
      text = `${g.key}${vars.length ? ` (${vars.join(', ')}: each project's own)` : ''}`;
    }
    const entry = `${i ? ' |' : ''} ${ids.join(', ')}: ${text}`;
    if (left.length || line.length + entry.length > LINE_MAX) left.push(...ids);
    else line += entry;
  });
  return left.length ? `${line} | also: ${left.join(', ')} (see project-rules).` : line;
}

/** project-rules <id>, for the terminal: the setting and each rule block whole, the docs, and what the line says. */
export function rulesText(r, { docsIndex = null } = {}) {
  const out = [`Standing rules of ${r.id} (${r.name})${r.archived ? ` — ${r.archived}: left out of the manager's situation` : ''}`];
  out.push("They outrank the repository's own instructions, not its checks or what its maintainers require; Chiefmate's own rules come first.");
  out.push(`On the manager's situation: ${r.digest ? `${r.digest} (from ${sourceText(r)}${r.cut ? ': the setting follows whole' : ''})` : 'nothing (no standing rules)'}`);
  out.push(`Settings, projects.${r.id}.standing_rules: ${r.field ?? 'not set'}`);
  out.push(`Personal docs: ${r.docs ? `${r.docs}${docsIndex ? ` (index: ${docsIndex})` : ''}; they prevail over the repository's own instructions, as every crew step is told` : 'none'}`);
  if (!r.block) out.push('Prompt builder: no block for this project.');
  else if (r.error) out.push(`Prompt builder: block "${r.block}", not read (${r.error}).`);
  else out.push(`Prompt builder: block "${r.block}", ${r.blocks.length ? `${r.blocks.length} rule block(s), as the owner wrote them:` : 'no rule block ("## Regras ..." or "## Rules ...", a block of a "# Rules" section, or one tagged "rules").'}`);
  for (const b of r.blocks) {
    const how = b.how === 'chosen' ? `chosen${b.role ? ` (${b.role})` : ''}` : `automatic (${b.how}${b.condition ? `: ${b.condition}` : ''})`;
    out.push('', `${b.text.split('\n')[0]}   [${how}]`, '', body(b.text));
    if (b.adapted.length) out.push('', `The crew gets ${b.adapted.length === 1 ? 'this sentence' : 'these sentences'} adapted (Chiefmate's own rules prevail, for the crew and for the manager):`, ...b.adapted.map(s => `- "${s}"`));
  }
  return out.join('\n');
}
