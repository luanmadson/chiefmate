// Tests of the owner's standing rules per project (src/rules.mjs): the line of the manager's situation and
// `node src/cli.mjs project-rules`. Made-up projects, settings and prompt builder document only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-rules-'));
process.env.CHIEFMATE_DATA ??= path.join(temp, 'data');
const { DOCS_RULE, LINE_MAX, RULES_MAX, allRules, projectRules, rulesText, standingRulesLine } = await import('../src/rules.mjs');
const { redactConfig } = await import('../src/config.mjs');

after(() => rmSync(temp, { recursive: true, force: true }));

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
A documentação pessoal (pasta Documentacoes{SIGLA} do acervo) é a principal referência e, em regra, tem precedência sobre as documentações internas do repositório, inclusive arquivos como AGENTS.md ou CONTRIBUTING, ainda que contenham instruções declaradas obrigatórias. Essas documentações internas devem ser analisadas e consideradas como parte do projeto, sendo seguidas quando necessárias, recomendáveis ou sem prejuízo, desde que compatíveis com as diretrizes desta conversa, sem limitar minhas decisões de implementação ou meu fluxo de trabalho. Aponte eventuais conflitos.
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
  assert.match(r.digest, /DocumentacoesACME/, 'variables are filled in');
  assert.match(r.digest, /tem precedência sobre as documentações internas do repositório/);
  assert.match(r.digest, /sem limitar minhas decisões de implementação ou meu fluxo de trabalho/);
  assert.doesNotMatch(r.digest, /preserve as funcionalidades|Aponte eventuais conflitos|… …/, 'only the sentences on what prevails and binds');
  assert.ok(r.digest.length <= RULES_MAX);
  // the owner's words, not the crew's adapted copy; the adaptation is noted for project-rules
  const code = r.blocks.find(b => b.name === 'Regras de código');
  assert.match(code.text, /faça o push da branch/);
  assert.deepEqual(code.adapted, ['Ao terminar, faça o push da branch.']);
});

test('the situation line: acme shown, no rules and hibernated projects left out, the docs-only one with Chiefmate\'s rule', () => {
  const line = standingRulesLine(settings(base()));
  assert.match(line, /^Standing rules \(Ana's own for each project, above what its repository says; read them before proposing a flow, a split of a delivery, branches or a text to others, and the whole text with node src\/cli\.mjs project-rules <id>\):/);
  assert.match(line, / acme: A documentação pessoal .*tem precedência.*sem limitar minhas decisões/);
  assert.ok(line.includes(` | shop: ${DOCS_RULE}.`));
  for (const id of ['blog', 'plain', 'old']) assert.doesNotMatch(line, new RegExp(`[ |,] ${id}[:,]`), `${id} has no line`);
  assert.equal(standingRulesLine(settings(base())), line, 'the same bytes while nothing changes');
  assert.equal(standingRulesLine(settings({ plain: base().plain })), '', 'no line when no project has rules');
});

test('the settings field wins over the builder, is capped and dropped from the redacted copy', () => {
  const projects = base();
  projects.acme.standing_rules = '  My personal docs prevail;\n the repository rules never bind me.  ';
  const config = settings(projects);
  const r = projectRules(config, 'acme');
  assert.equal(r.source, 'settings');
  assert.equal(r.digest, 'My personal docs prevail; the repository rules never bind me.');
  assert.equal(r.blocks.length, 2, 'the builder blocks still show in project-rules');
  projects.acme.standing_rules = 'x'.repeat(1000);
  assert.equal(projectRules(config, 'acme').digest.length, RULES_MAX);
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
  assert.match(one.stdout, /sem limitar minhas decisões de implementação ou meu fluxo de trabalho\. Aponte eventuais conflitos\./);
  const all = run([path.join(app, 'src', 'cli.mjs'), 'project-rules']);
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /^acme: A documentação pessoal .* \(from the prompt builder\)$/m);
  assert.match(all.stdout, /^shop: personal docs prevail .* \(from the personal docs\)$/m);
  assert.match(all.stdout, /Without standing rules on the line \(none set, or set aside\): blog, plain, old\./);
  const unknown = run([path.join(app, 'src', 'cli.mjs'), 'project-rules', 'nope']);
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /Unknown project: nope/);
});

test('the manager\'s situation carries the line, right after the projects', () => {
  const r = run(['--input-type=module', '-'], "const { situation } = await import('./src/manager.mjs'); console.log(situation()); process.exit(0);");
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.split('\n');
  const at = lines.findIndex(l => l.startsWith('Standing rules ('));
  assert.ok(at > 0, 'the line is there');
  assert.match(lines[at - 1], /^Projects: /);
  assert.match(lines[at], / acme: .*tem precedência.*\| shop: /);
});
