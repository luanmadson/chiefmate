// Tests of the owner's standing rules per project (src/rules.mjs): the line of the manager's situation and
// `node src/cli.mjs project-rules`. Made-up projects, settings and prompt builder document only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { removeTestFolder } from './fixtures.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-rules-'));
process.env.CHIEFMATE_DATA ??= path.join(temp, 'data');
const { DOCS_RULE, LINE_MAX, RULES_MAX, allRules, projectRules, rulesText, standingRulesLine } = await import('../src/rules.mjs');
const { redactConfig } = await import('../src/config.mjs');

after(() => removeTestFolder(temp));

// A builder document like the owner's: a project block, an environment, and automatic rule blocks.
const BUILDER = `# Ambientes
// seleção: uma
## Casa
Estou na minha máquina pessoal.

# Projetos
// seleção: uma
// rótulo: Projeto
## Acme
// tags: código
SIGLA = ACME
Trabalharemos no Acme, um repositório de outra pessoa.

## Blog de receitas
// tags: texto
Um blog de receitas, sem regras próprias.

## Loja virtual
// tags: código
SIGLA = LOJA
A loja virtual.

# Regras
// seleção: automática
## Regras de código
// incluir com: código
Ao implementar, preserve as funcionalidades existentes. Ao terminar, faça o push da branch.

## Regras de documentação
// incluir com: código
As notas pessoais (pasta Notas{SIGLA} da biblioteca) são a referência principal e, salvo exceção, prevalecem sobre os arquivos internos do repositório, como AGENTS.md ou CONTRIBUTING, mesmo quando se dizem obrigatórios. Os arquivos internos fazem parte do projeto, são seguidos quando úteis ou inofensivos, desde que compatíveis com estas notas, sem prender minhas decisões nem meu modo de trabalhar. Avise quando houver conflito.
`;
const builderFile = path.join(temp, 'builder.md');
writeFileSync(builderFile, BUILDER);

const settings = (projects, extra = {}) => ({ owner: 'Ana', prompt_builder: { file: builderFile, environment: 'Casa' }, projects, ...extra });
const base = () => ({
  acme: { name: 'Acme', repository: 'ana/acme', prompt_block: 'Acme', docs: 'notes/DocsACME' },
  blog: { name: 'Blog de receitas', repository: 'ana/blog', prompt_block: 'Blog de receitas' },
  plain: { name: 'Plain', repository: 'ana/plain' },
  shop: { name: 'Shop', repository: 'ana/shop', docs: 'notes/shop' },
  old: { name: 'Old', repository: 'ana/old', prompt_block: 'Loja virtual', docs: 'notes/old', standing: { state: 'hibernated', since: '2026-11-01T00:00:00Z' } },
});

test('the builder\'s rule blocks give acme a digest on precedence and binding, in the owner\'s words', () => {
  const r = projectRules(settings(base()), 'acme');
  assert.equal(r.source, 'builder');
  assert.deepEqual(r.blocks.map(b => b.name), ['Regras de código', 'Regras de documentação']);
  assert.match(r.digest, /NotasACME/, 'variables are filled in');
  assert.match(r.digest, /prevalecem sobre os arquivos internos do repositório/);
  assert.match(r.digest, /sem prender minhas decisões nem meu modo de trabalhar/);
  assert.equal(r.digest, 'As notas pessoais (pasta NotasACME da biblioteca) são a referência principal e, salvo exceção, prevalecem sobre os arquivos internos do repositório … sem prender minhas decisões nem meu modo de trabalhar.', "only the sentences on what prevails and binds, with the owner's exceptions, commas and all");
  assert.ok(r.digest.length <= RULES_MAX);
  // the owner's words, not the crew's adapted copy; the adaptation is noted for project-rules
  const code = r.blocks.find(b => b.name === 'Regras de código');
  assert.match(code.text, /faça o push da branch/);
  assert.deepEqual(code.adapted, ['Ao terminar, faça o push da branch.']);
});

test('the situation line: acme shown, no rules and hibernated projects left out, the docs-only one with Chiefmate\'s rule', () => {
  const line = standingRulesLine(settings(base()));
  assert.match(line, /^Standing rules \(Ana's own for each project: they outrank its repository's instructions, not its checks or what its maintainers require, and Chiefmate's own rules come first; read them before proposing a flow, a split of a delivery, branches or a text to others, and the whole text with node src\/cli\.mjs project-rules <id>\):/);
  assert.match(line, / acme: As notas pessoais .*prevalecem.*sem prender minhas decisões/);
  assert.ok(line.includes(` | shop: ${DOCS_RULE}.`));
  for (const id of ['blog', 'plain', 'old']) assert.doesNotMatch(line, new RegExp(`[ |,] ${id}[:,]`), `${id} has no line`);
  assert.equal(standingRulesLine(settings(base())), line, 'the same bytes while nothing changes');
  assert.equal(standingRulesLine(settings({ plain: base().plain })), '', 'no line when no project has rules');
});

test('the settings field wins over the builder, is capped on the line only and dropped from the redacted copy', () => {
  const projects = base();
  projects.acme.standing_rules = '  My personal docs prevail;\n the repository rules never bind me.  ';
  const config = settings(projects);
  const r = projectRules(config, 'acme');
  assert.equal(r.source, 'settings');
  assert.equal(r.digest, 'My personal docs prevail; the repository rules never bind me.');
  assert.equal(r.field, 'My personal docs prevail;\n the repository rules never bind me.', 'as written');
  assert.equal(r.cut, false);
  assert.equal(r.blocks.length, 2, 'the builder blocks still show in project-rules');
  projects.acme.standing_rules = `${'x'.repeat(1000)} The last rule.`;
  const long = projectRules(config, 'acme');
  assert.equal(long.digest.length, RULES_MAX);
  assert.equal(long.cut, true);
  const text = rulesText(long);
  assert.ok(text.includes(`Settings, projects.acme.standing_rules: ${'x'.repeat(1000)} The last rule.`), 'project-rules prints the setting whole');
  assert.match(text, /\(from the settings, cut at 280 characters: the setting follows whole\)/);
  projects.acme.standing_rules = 42;
  assert.equal(projectRules(config, 'acme').source, 'builder', 'not text: ignored');
  assert.equal(redactConfig(settings({ acme: { name: 'Acme', standing_rules: 'Ana decides alone.' } })).projects.acme.standing_rules, '[removed from this copy]');
});

test('projects with the same rules share one entry, and a long line names the rest only', () => {
  const projects = base();
  projects.shop2 = { name: 'Shop 2', repository: 'ana/shop2', docs: 'notes/shop2' };
  assert.ok(standingRulesLine(settings(projects)).includes(` | shop, shop2: ${DOCS_RULE}.`));
  const many = {};
  for (let i = 0; i < 20; i++) many[`p${i}`] = { name: `P${i}`, standing_rules: `Rule ${i} ${'y'.repeat(300)}` };
  const line = standingRulesLine(settings(many));
  assert.ok(line.length <= LINE_MAX + 200, `capped: ${line.length}`);
  assert.match(line, / \| also: (p\d+, )*p19 \(see project-rules\)\.$/);
});

test('projects whose rule blocks differ only in a variable share one entry, the variable left unfilled', () => {
  const projects = base();
  projects.loja = { name: 'Loja', repository: 'ana/loja', prompt_block: 'Loja virtual', docs: 'notes/loja' };
  const config = settings(projects);
  assert.match(projectRules(config, 'loja').digest, /NotasLOJA/, 'each project keeps its own value');
  const line = standingRulesLine(config);
  assert.match(line, / acme, loja: As notas pessoais \(pasta Notas\{SIGLA\} da biblioteca\) .*sem prender minhas decisões nem meu modo de trabalhar\. \(\{SIGLA\}: each project's own\) \| shop: /);
  assert.doesNotMatch(line, /NotasACME|NotasLOJA/);
  delete projects.loja;
  assert.match(standingRulesLine(config), / acme: As notas pessoais \(pasta NotasACME da biblioteca\)/, 'alone, filled in');
});

test('rule blocks also by their section, and only sentences on precedence or on binding the owner are taken as such', () => {
  const file = path.join(temp, 'sections.md');
  writeFileSync(file, `# Projects
// selection: one
## Mine
// tags: code
A project.

## Styled
// tags: style
Another project.

# Rules
// selection: automatic
## Code rules
// include with: code
Keep the existing comments, except the generated ones. As regras do repositório não me prendem. Exceção: os testes do CI sempre valem. Avise quando houver conflito.

## Style
// include with: style
Não ultrapasse o limite de 300 linhas por arquivo. Never exceed the API rate limit. Nunca ultrapasse o limite de chamadas da nossa API. Os testes usem o limite padrão.
`);
  const config = { prompt_builder: { file }, projects: { mine: { name: 'Mine', prompt_block: 'Mine' }, styled: { name: 'Styled', prompt_block: 'Styled', docs: 'notes/styled' } } };
  const mine = projectRules(config, 'mine');
  assert.deepEqual(mine.blocks.map(b => b.name), ['Code rules'], 'a block of a "# Rules" section, as in the README');
  // An exception in a sentence of its own goes with the rule it follows; one in a sentence on nothing kept does not.
  assert.equal(mine.digest, 'As regras do repositório não me prendem. Exceção: os testes do CI sempre valem.');
  const styled = projectRules(config, 'styled');
  assert.deepEqual(styled.blocks.map(b => b.name), ['Style']);
  assert.equal(styled.digest, `${DOCS_RULE}. Não ultrapasse o limite de 300 linhas por arquivo.`, 'no limit of lines, rates or "our" API is a rule on precedence');
});

test('a builder that can\'t be read never fails: the docs rule stands in', () => {
  const projects = base();
  const config = settings(projects, { prompt_builder: { file: path.join(temp, 'missing.md') } });
  const r = projectRules(config, 'acme');
  assert.equal(r.blocks.length, 0);
  assert.equal(r.source, 'docs');
  const broken = settings(projects, { prompt_builder: { file: temp } }); // a folder: reading it throws
  const b = projectRules(broken, 'acme');
  assert.ok(b.error, 'the error is kept for project-rules');
  assert.equal(b.source, 'docs');
  assert.doesNotThrow(() => standingRulesLine(broken));
});

test('project-rules text: the field, the docs and each rule block whole', () => {
  const r = projectRules(settings(base()), 'acme');
  const text = rulesText(r, { docsIndex: 'notes/DocsACME/INDEX.md' });
  assert.match(text, /^Standing rules of acme \(Acme\)/);
  assert.match(text, /Settings, projects\.acme\.standing_rules: not set/);
  assert.match(text, /Personal docs: notes\/DocsACME \(index: notes\/DocsACME\/INDEX\.md\)/);
  assert.match(text, /## Regras de documentação {3}\[automatic \(include-with: código\)\]/);
  assert.ok(text.includes(BUILDER.split('## Regras de documentação\n// incluir com: código\n')[1].trim().replace('{SIGLA}', 'ACME')), 'the whole block');
  assert.match(text, /The crew gets this sentence adapted .*\n- "Ao terminar, faça o push da branch\."/);
  const old = rulesText(projectRules(settings(base()), 'old'));
  assert.match(old, /hibernated: left out of the manager's situation/);
  assert.deepEqual(allRules(settings(base())).map(x => x.id), ['acme', 'shop']);
});

// The command and the manager's situation, run from a copy of Chiefmate with made-up settings.
let app;
const run = (args, code) => spawnSync(process.execPath, args, { cwd: app, env: { ...process.env, CHIEFMATE_DATA: path.join(temp, 'app-data'), CHIEFMATE_PORT: '1' }, encoding: 'utf8', timeout: 60_000, input: code });
before(() => {
  app = path.join(temp, 'app');
  for (const d of ['src', 'agents', 'ui/locales', 'package.json']) cpSync(path.join(root, d), path.join(app, d), { recursive: true });
  mkdirSync(path.join(app, 'config'), { recursive: true });
  writeFileSync(path.join(app, 'config', 'chiefmate.json'), JSON.stringify(settings(base(), { language: 'en', default_model: 'claude-opus-5-5' }), null, 2));
});

test('node src/cli.mjs project-rules, with a project and without', () => {
  const one = run([path.join(app, 'src', 'cli.mjs'), 'project-rules', 'acme']);
  assert.equal(one.status, 0, one.stderr);
  assert.match(one.stdout, /Standing rules of acme \(Acme\)/);
  assert.match(one.stdout, /sem prender minhas decisões nem meu modo de trabalhar\. Avise quando houver conflito\./);
  const all = run([path.join(app, 'src', 'cli.mjs'), 'project-rules']);
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /^acme: As notas pessoais .* \(from the prompt builder\)$/m);
  assert.match(all.stdout, /^shop: personal docs prevail .* \(from the personal docs\)$/m);
  assert.match(all.stdout, /Without standing rules on the line \(none set, or set aside\): blog, plain, old\./);
  const unknown = run([path.join(app, 'src', 'cli.mjs'), 'project-rules', 'nope']);
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /Unknown project: nope/);
});

test('a step or a live session reads only its own project\'s standing rules', () => {
  const data = path.join(temp, 'app-data');
  mkdirSync(path.join(data, 'runs'), { recursive: true });
  mkdirSync(path.join(data, 'sessions'), { recursive: true });
  writeFileSync(path.join(data, 'runs', 'r-shop.json'), JSON.stringify({ id: 'r-shop', project: 'shop', status: 'running' }));
  writeFileSync(path.join(data, 'sessions', 's-acme.json'), JSON.stringify({ id: 's-acme', project: 'acme', name: 'Acme work' }));
  writeFileSync(path.join(data, 'sessions', 's-free.json'), JSON.stringify({ id: 's-free', project: null, name: 'Free' }));
  const as = (env, ...args) => spawnSync(process.execPath, [path.join(app, 'src', 'cli.mjs'), 'project-rules', ...args], { cwd: app, env: { ...process.env, CHIEFMATE_DATA: data, CHIEFMATE_PORT: '1', CHIEFMATE_RUN: '', CHIEFMATE_SESSION: '', CHIEFMATE_MANAGER: '', ...env }, encoding: 'utf8', timeout: 60_000 });
  const step = as({ CHIEFMATE_RUN: 'r-shop', CHIEFMATE_STEP: '1' });
  assert.equal(step.status, 0, step.stderr);
  assert.match(step.stdout, /^Standing rules of shop \(Shop\)/, 'without a project: its own, whole');
  const other = as({ CHIEFMATE_RUN: 'r-shop', CHIEFMATE_STEP: '1' }, 'acme');
  assert.notEqual(other.status, 0);
  assert.match(other.stderr, /A step reads only its own project's standing rules: node src\/cli\.mjs project-rules shop/);
  assert.doesNotMatch(other.stdout, /As notas pessoais/);
  const session = as({ CHIEFMATE_SESSION: 's-acme' }, 'shop');
  assert.match(session.stderr, /A live session reads only its own project's standing rules: node src\/cli\.mjs project-rules acme/);
  assert.match(as({ CHIEFMATE_SESSION: 's-acme' }, 'acme').stdout, /^Standing rules of acme \(Acme\)/);
  assert.match(as({ CHIEFMATE_SESSION: 's-free' }).stderr, /this one has no project/);
  const manager = as({ CHIEFMATE_SESSION: 's-acme', CHIEFMATE_MANAGER: '1' });
  assert.equal(manager.status, 0, manager.stderr);
  assert.match(manager.stdout, /^acme: .*\n^shop: /m, 'the manager reads every project\'s');
});

test('the manager\'s situation carries the line, right after the projects', () => {
  const r = run(['--input-type=module', '-'], "const { situation } = await import('./src/manager.mjs'); console.log(situation()); process.exit(0);");
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  const at = lines.findIndex(l => l.startsWith('Standing rules ('));
  assert.ok(at > 0, 'the line is there');
  assert.match(lines[at - 1], /^Projects: /);
  assert.match(lines[at], / acme: .*prevalecem.*\| shop: /);
});
