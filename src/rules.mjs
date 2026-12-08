// The owner's standing rules for each project, kept in view of the manager's conversation: one line of the situation
// (src/manager.mjs) and `node src/cli.mjs project-rules [<project>]` for the whole text. Only the owner's own words:
// projects.<id>.standing_rules (a short text written for this), else the prompt builder's rule blocks the project's
// steps get ("## Regras ..." / "## Rules ...", or a block tagged "rules"), else, for a project with personal docs, the
// rule every crew step already gets (src/runs.mjs, libraryLines). Projects set aside (src/standing.mjs) are left out.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { adaptText, assemble, builderSettings, parseBlocks } from './prompts.mjs';
import { archivedState } from './standing.mjs';
import { clip } from './util.mjs';

/** The longest digest of one project on the line (the settings field is cut there too). */
export const RULES_MAX = 280;
/** The longest line: the projects past it are named only, their text one command away. */
export const LINE_MAX = 1600;

// Chiefmate's own rule for a project with personal docs, the one each crew step is told (src/runs.mjs).
export const DOCS_RULE = "personal docs prevail over the repository's own instructions (AGENTS.md, CONTRIBUTING and the like), followed only when they don't conflict";

const words = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
// A block of rules, by its name or label ("Regras de documentação", "Rules: code") or a tag.
const RULE_NAME = /^(regras?|rules?)\b/;
const RULE_TAG = /^(regras?|rules?)$/;
// A sentence (or clause) on what prevails, or on what never binds the owner.
const KEY = /preval|precede|tem prioridade sobre|se sobrepo|outrank|overrid|(nao|nunca|jamais|sem|never|not|without)\b[^.;]{0,40}?\b(limit|prend|vincul|restring|bind|restrict)/;
const NEGATION = /\b(nao|nunca|jamais|nem|sem|never|not|no|without)\b/;

const isRuleBlock = b => RULE_NAME.test(words(b.name)) || RULE_NAME.test(words(b.label)) || (b.tags ?? []).some(t => RULE_TAG.test(words(t)));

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
 * negation or the point itself) and the clauses on what prevails or binds, "…" where some were left out. A sentence
 * whose point spans its clauses stays whole.
 */
function condensed(sentence, first) {
  const clauses = sentence.split(/(?<=,)\s+/);
  if (clauses.length < 3) return sentence;
  const keep = clauses.map((c, i) => KEY.test(words(c)) || (i === 0 && (first || NEGATION.test(words(c)))));
  if (!keep.some((k, i) => k && i > 0)) return sentence;
  let out = '';
  let gap = false;
  clauses.forEach((c, i) => {
    if (!keep[i]) {
      gap = true;
      return;
    }
    out = out ? `${out.replace(/,$/, '')}${gap ? ' … ' : ' '}${c}` : `${gap ? '… ' : ''}${c}`;
    gap = false;
  });
  return gap ? `${out.replace(/[,.;]$/, '')} …` : out;
}

/** The digest of the builder's rule blocks: the sentences on precedence and binding, else the first sentence. */
function builderDigest(blocks) {
  const keyed = blocks.flatMap(b => sentences(body(b.text))).filter(s => KEY.test(words(s)));
  if (keyed.length) return { text: keyed.map((s, i) => condensed(s, i === 0)).join(' ').replace(/…\s+…/g, '…'), keyed: true };
  const first = blocks.map(b => sentences(body(b.text))[0]).find(Boolean);
  return { text: first ?? '', keyed: false };
}

/**
 * A project's standing rules: { id, name, archived, field, docs, block, blocks, error, digest, source }.
 * "blocks": the builder's rule blocks as the owner wrote them (variables filled in, nothing adapted), each with how it
 * came in and the sentences the crew gets adapted. "source": "settings", "builder", "docs" or null (no rules).
 */
export function projectRules(config, id) {
  const project = config.projects?.[id];
  if (!project) return null;
  const field = typeof project.standing_rules === 'string' && project.standing_rules.trim() ? clip(project.standing_rules, RULES_MAX) : null;
  const result = { id, name: project.name ?? id, archived: archivedState(config, id), field, docs: typeof project.docs === 'string' ? project.docs : null, block: project.prompt_block ?? null, blocks: [], error: null, digest: '', source: null };
  if (result.block) {
    try {
      const { file, environment } = builderSettings(config);
      if (file && existsSync(file)) {
        const sections = builderSections(file);
        const built = assemble(sections, { blockName: result.block, environment, modules: project.prompt_modules ?? [], off: project.prompt_exclude ?? [], language: config.language, adaptToCrew: false });
        const own = sections.flatMap(s => s.blocks);
        for (const d of built?.details ?? []) {
          const b = own.find(x => x.name === d.name && x.section === d.section) ?? d;
          if (!isRuleBlock(b)) continue;
          result.blocks.push({ name: d.name, heading: d.text.split('\n')[0].replace(/^##\s*/, ''), how: d.how, condition: d.condition, role: d.role ?? null, text: d.text, adapted: adaptText(body(d.text), d.name).adaptations.map(a => a.line) });
        }
      }
    } catch (error) {
      result.error = error.message;
    }
  }
  const derived = result.blocks.length ? builderDigest(result.blocks) : { text: '', keyed: false };
  if (field) [result.digest, result.source] = [field, 'settings'];
  else if (derived.text) [result.digest, result.source] = [clip(result.docs && !derived.keyed ? `${DOCS_RULE}. ${derived.text}` : derived.text, RULES_MAX), 'builder'];
  else if (result.docs) [result.digest, result.source] = [`${DOCS_RULE}.`, 'docs'];
  return result;
}

/** The active projects that have standing rules, in the settings' order. */
export function allRules(config) {
  return Object.keys(config.projects ?? {}).map(id => projectRules(config, id)).filter(r => r && !r.archived && r.digest);
}

/**
 * The situation's line ('' when no project has rules): the projects with the same rules share one entry (the builder's
 * blocks are often shared). The same settings and builder give the same bytes, so the line costs nothing between the
 * whole situations (situationChanges).
 */
export function standingRulesLine(config, rules = allRules(config)) {
  if (!rules.length) return '';
  const groups = [];
  for (const r of rules) {
    const same = groups.find(g => g.digest === r.digest);
    if (same) same.ids.push(r.id);
    else groups.push({ digest: r.digest, ids: [r.id] });
  }
  const owner = config.owner || 'the owner';
  let line = `Standing rules (${owner}'s own for each project, above what its repository says; read them before proposing a flow, a split of a delivery, branches or a text to others, and the whole text with node src/cli.mjs project-rules <id>):`;
  const left = [];
  groups.forEach((g, i) => {
    const entry = `${i ? ' |' : ''} ${g.ids.join(', ')}: ${g.digest}`;
    if (left.length || line.length + entry.length > LINE_MAX) left.push(...g.ids);
    else line += entry;
  });
  return left.length ? `${line} | also: ${left.join(', ')} (see project-rules).` : line;
}

/** project-rules <id>, for the terminal: the field, the docs, each rule block whole and what the line says. */
export function rulesText(r, { docsIndex = null } = {}) {
  const out = [`Standing rules of ${r.id} (${r.name})${r.archived ? ` — ${r.archived}: left out of the manager's situation` : ''}`];
  out.push(`On the manager's situation: ${r.digest ? `${r.digest} (from ${r.source === 'settings' ? 'the settings' : r.source === 'builder' ? 'the prompt builder' : 'the personal docs'})` : 'nothing (no standing rules)'}`);
  out.push(`Settings, projects.${r.id}.standing_rules: ${r.field ?? 'not set'}`);
  out.push(`Personal docs: ${r.docs ? `${r.docs}${docsIndex ? ` (index: ${docsIndex})` : ''}; they prevail over the repository's own instructions, as every crew step is told` : 'none'}`);
  if (!r.block) out.push('Prompt builder: no block for this project.');
  else if (r.error) out.push(`Prompt builder: block "${r.block}", not read (${r.error}).`);
  else out.push(`Prompt builder: block "${r.block}", ${r.blocks.length ? `${r.blocks.length} rule block(s), as the owner wrote them:` : 'no rule block ("## Regras ..." or "## Rules ...", or tagged "rules").'}`);
  for (const b of r.blocks) {
    const how = b.how === 'chosen' ? `chosen${b.role ? ` (${b.role})` : ''}` : `automatic (${b.how}${b.condition ? `: ${b.condition}` : ''})`;
    out.push('', `${b.text.split('\n')[0]}   [${how}]`, '', body(b.text));
    if (b.adapted.length) out.push('', `The crew gets ${b.adapted.length === 1 ? 'this sentence' : 'these sentences'} adapted (Chiefmate's rules prevail in its steps):`, ...b.adapted.map(s => `- "${s}"`));
  }
  return out.join('\n');
}
