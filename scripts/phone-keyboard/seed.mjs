// Made-up data for the phone check: three projects, two calls from the crew (a request to act and a question with
// options), a run's live feed, a live session and a conversation with the manager; and, for the accounts scene, four
// made-up Claude accounts with their sign-ins, switches and runs past the limits; and, for the images scene, a drawn
// screen print in the conversations. Nothing of the owner's.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import zlib, { deflateSync } from 'node:zlib';
import { keepAnswer, normalizeAudience, writeStatus } from '../../src/audience.mjs';
import { changeStanding, migrateHibernation } from '../../src/standing.mjs';
import { sampleAudienceAnswer } from '../fixtures.mjs';
import { needsConfig, needsParts } from './seed-needs.mjs';
import { wideConfig } from './seed-wide.mjs';

const write = (file, data) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2));
};
const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString();

/** A call much longer than usual (defect: the app showed only its first 500 characters, flattened). */
export const LONG_CALL = `Preciso que você confirme três coisas no painel da transportadora antes de eu publicar o frete no checkout.

1. Regiões com frete grátis: hoje o código dá frete grátis para todo o Brasil, mas a proposta comercial que está na pasta do projeto fala só em Sul e Sudeste. Confirme quais estados entram.

2. Valor fixo para as outras regiões: a tabela antiga tinha R$ 19,90, mas o contrato novo menciona R$ 24,90 a partir de dezembro. Diga qual valor vale para os pedidos feitos a partir de hoje.

3. Prazo de entrega: o painel mostra dois prazos (5 e 8 dias úteis) para o Nordeste. Preciso saber qual mostrar na página do produto, ou se mostro os dois com a explicação de cada um.

Se for mais fácil, cole aqui o texto da tela de condições do painel e eu ajusto o checkout a partir dele. Enquanto isso, sigo com os testes do cálculo e deixo o frete grátis desligado no ambiente de teste, para ninguém ver um valor errado.`;

/**
 * The settings of the temporary Chiefmate: made-up owner and projects, the interface in Brazilian Portuguese. The
 * "accounts" scene adds four made-up Claude accounts (homes: their folders, under the temporary data).
 */
export const config = (port, scene = null, homes = '') => ({
  owner: 'Ana',
  language: 'pt-BR',
  port,
  default_model: 'claude-opus-5-5',
  projects: isArchive(scene) ? archiveConfig(scene).projects : scene === 'projects' ? PROJECTS : {
    loja: { name: 'Loja virtual', repository: 'https://example.com/loja.git', main_branch: 'main', about: 'Loja de roupas.', audience: audienceSetting('loja'), ...(scene === 'accounts' ? { account: 'team' } : {}), ...clone(scene, homes, 'loja') },
    blog: { name: 'Blog de receitas', repository: 'https://example.com/blog.git', main_branch: 'main', about: 'Receitas da semana.', audience: audienceSetting('blog'), ...(scene === 'accounts' ? { account: 'max' } : {}), ...clone(scene, homes, 'blog') },
    manual: { name: 'Manual do cliente', repository: 'https://example.com/manual.git', main_branch: 'main', about: 'Ajuda ao cliente.', ...(scene === 'accounts' ? { account: 'consultoria' } : {}), ...clone(scene, homes, 'manual') },
  },
  missions: isArchive(scene) ? archiveConfig(scene).missions : [],
  limits: {},
  // the projects scene: four of its projects listed together in a section (src/sections.mjs)
  ...(scene === 'projects' || isArchive(scene) ? { project_sections: SECTIONS } : {}),
  // two agents of the shop's crew, consulted in its live session "loja-consultas" (seedBase)
  ...(consultScene(scene) ? { agents: CONSULTED } : {}),
  ...(needsParts(scene) ? needsConfig(needsParts(scene)) : {}),
  ...(scene === 'wide' ? wideConfig(clonesOf(homes), path.dirname(homes)) : {}),
  ...(scene === 'accounts' ? {
    default_account: 'team',
    accounts: [
      { id: 'team', name: 'Team' }, // on Claude Code's own folder, shared with the terminal
      { id: 'max', name: 'Max', config_dir: path.join(homes, '.claude-max') },
      { id: 'estudos', name: 'Estudos', config_dir: path.join(homes, '.claude-estudos') },
      { id: 'consultoria', name: 'Consultoria', config_dir: path.join(homes, '.claude-consultoria') },
    ],
  } : {}),
});

// ---------- Audience (src/audience.mjs): made-up endpoints, never fetched (the smoke test's Chiefmate asks no real site) ----------

/** A made-up audience setting: the address and the key are examples only. */
const audienceSetting = id => ({ url: `https://example.com/${id}/api/stats`, token: 'a'.repeat(64), site: `https://example.com/${id}` });

/**
 * The shop's and the blog's audience: 30 days of history, one made-up answer kept each day. The shop's visits rise
 * and its last fetch went well; the blog's fall, its last fetch failed (a timeout) after its last good one, a day
 * ago, and it has no newsletter. The manual has no setting: the panel's empty state.
 */
export function seedAudience(data, at = Date.now()) {
  const dir = path.join(data, 'audience');
  const day = n => new Date(at - n * 86_400_000).toISOString().slice(0, 10);
  for (const [id, base, seed, trend, until] of [['loja', 60, 1, 0.12, 0], ['blog', 18, 2, -0.1, 1]]) {
    for (let n = 29; n >= until; n--) {
      const answer = sampleAudienceAnswer({ today: day(n), base, seed, trend });
      if (id === 'blog') answer.newsletter = null;
      keepAnswer(id, normalizeAudience(answer), { dir, at: new Date(at - n * 86_400_000 - (n ? 0 : 40 * 60_000)).toISOString() });
    }
  }
  const iso = ms => new Date(ms).toISOString();
  writeStatus('loja', { at: iso(at - 40 * 60_000), ok: true, error: null, okAt: iso(at - 40 * 60_000), failures: 0, next: iso(at + 140 * 60_000) }, { dir });
  writeStatus('blog', { at: iso(at - 20 * 60_000), ok: false, error: 'timeout', okAt: iso(at - 86_400_000), failures: 2, next: iso(at + 40 * 60_000) }, { dir });
}

// ---------- The deliveries scene: made-up clones with studies, and the runs that delivered them ----------

/** The made-up clones' folder, beside the temporary data (the viewer never opens Chiefmate's data folder). */
export const clonesOf = homes => path.join(path.dirname(path.dirname(homes)), 'clones');
const clone = (scene, homes, id) => (scene === 'deliveries' ? { local_clone: path.join(clonesOf(homes), id), deliveries: { folders: ['estudos'] } }
  : scene === 'task-talk' && id === 'loja' ? { local_clone: path.join(clonesOf(homes), id) } : {}); // the shop's own clone, for Work now's separate session

const GAINS_CSV = `Data;Descrição;Tipo;Valor
08/01/2026;Frete renegociado com a transportadora;Economia;R$ 380,00
15/01/2026;Venda no atacado para a feira;Ganho;R$ 2.450,00
04/02/2026;Embalagem reciclável mais barata;Economia;R$ 215,50
19/02/2026;Cupom de primeira compra;Ganho;R$ 1.120,00
06/03/2026;Plano de internet trocado;Economia;R$ 89,90
21/03/2026;Taxa de antecipação cobrada;Gasto;-R$ 64,30
02/04/2026;Coleção de outono;Ganho;R$ 3.870,00
17/04/2026;Fornecedor de etiquetas novo;Economia;R$ 142,00
09/05/2026;Devoluções do mês;Gasto;-R$ 410,00
23/05/2026;Parceria com o blog de moda;Ganho;R$ 960,00
11/06/2026;Energia com lâmpadas LED;Economia;R$ 118,40
28/06/2026;Liquidação de inverno;Ganho;R$ 2.980,00
`;
const GAINS_MD = `# Ganhos e economias da loja em 2026

Registro do que a loja ganhou a mais e economizou no primeiro semestre: **R$ 11.851,50** somados, em 12 lançamentos.

## Resumo por tipo

| Tipo | Lançamentos | Total |
|:-----|:-----------:|------:|
| Ganho | 5 | R$ 11.380,00 |
| Economia | 5 | R$ 945,80 |
| Gasto | 2 | -R$ 474,30 |

![Total por mês](grafico-mensal.png)

## O que mais pesou

1. **Coleção de outono** em abril: R$ 3.870,00, o maior ganho do semestre.
2. **Frete renegociado**: R$ 380,00 por mês a partir de janeiro.
3. **Devoluções** de maio: o único mês com gasto acima de R$ 400,00.

### Próximos passos

- Repetir a venda no atacado na feira de agosto.
- Rever a taxa de antecipação com o banco.

A planilha completa está em \`ganhos-e-economias.csv\`, ao lado deste arquivo. Referência do mercado: ![Painel do setor](https://example.com/painel.png)
`;
const PUBLIC_MD = `# Pesquisa de público do blog

Quem lê o blog e o que procura: 214 respostas no formulário de novembro, a maioria em busca de receitas rápidas para a semana.

## Perfil

| Faixa | Respostas | Parte |
|-------|----------:|------:|
| 18 a 29 anos | 62 | 29% |
| 30 a 44 anos | 101 | 47% |
| 45 anos ou mais | 51 | 24% |
`;
const PACKS_MD = `# Fornecedores de embalagem reciclável

Três fornecedores comparados pelo preço por mil unidades com frete: a Caixa Verde sai mais barata para o volume da loja.

## Recomendação

Fechar com a Caixa Verde por seis meses: custa 18% menos que a embalagem atual e entrega em 4 dias.
`;
// A design review's before and after page, as the crew writes one (its captures beside it).
const COMPARE_HTML = `<!doctype html><meta charset="utf-8"><title>Antes e depois: frete no checkout</title>
<style>body{margin:24px;background:#101318;color:#d7dbe1;font:15px system-ui}figure{display:inline-block;margin:0 16px 16px 0}img{border:1px solid #2e3541}</style>
<h1>Frete no checkout: antes e depois</h1><figure><img src="before.png" alt="Antes"><figcaption>Antes</figcaption></figure><figure><img src="after.png" alt="Depois"><figcaption>Depois</figcaption></figure>`;
const FAQ_MD = `# Perguntas frequentes sobre trocas

As dez dúvidas mais comuns dos clientes sobre trocas e devoluções, com a resposta curta de cada uma.
`;

/** A made-up PNG of two series of columns (brass and gray) on the app's dark ground, drawn pixel by pixel. */
function barsPng(a, b, width = 480, height = 200) {
  const px = Buffer.alloc((width * 3 + 1) * height);
  const paint = (x0, y0, x1, y1, rgb) => {
    for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) px.set(rgb, y * (width * 3 + 1) + 1 + x * 3);
  };
  paint(0, 0, width, height, [16, 19, 24]);
  const max = Math.max(...a, ...b);
  const slot = width / a.length;
  a.forEach((v, i) => {
    const x = Math.round(i * slot + slot * 0.2);
    paint(x, height - 20 - Math.round((b[i] / max) * 160), x + 26, height - 20, [201, 164, 93]);
    paint(x + 30, height - 20 - Math.round((v / max) * 160), x + 56, height - 20, [138, 147, 160]);
  });
  paint(0, height - 20, width, height - 19, [46, 53, 65]);
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = buf => {
    let c = 0xffffffff;
    for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0);
    out.write(type, 4, 'ascii');
    body.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * The deliveries scene: three made-up clones with an "estudos" folder each, and the finished runs that delivered some
 * of their files, with their picks kept as the server keeps them (data/deliveries.json, so no git branch is needed).
 * One delivery already read. Returns { loja } (the gains-and-savings delivery's run).
 */
export function seedDeliveries(data, clones) {
  const day = n => new Date(Date.now() - n * DAY);
  const file = (project, rel, text, days) => {
    const full = path.join(clones, project, ...rel.split('/'));
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
    utimesSync(full, day(days), day(days));
  };
  file('loja', 'estudos/ganhos-e-economias.md', GAINS_MD, 0.2);
  file('loja', 'estudos/ganhos-e-economias.csv', GAINS_CSV, 0.2);
  file('loja', 'estudos/grafico-mensal.png', barsPng([380, 215, 90, 142, 0, 118], [2450, 1120, 3870, 0, 960, 2980]), 0.2);
  file('loja', 'estudos/fornecedores-de-embalagem.md', PACKS_MD, 6);
  file('blog', 'estudos/pesquisa-de-publico.md', PUBLIC_MD, 2);
  file('manual', 'estudos/perguntas-frequentes.md', FAQ_MD, 9);
  // a design review's before and after, delivered by the checkout's pull request
  const review = 'docs/design-review/2026-12-04-frete-checkout';
  file('loja', `${review}/before-after.html`, COMPARE_HTML, 0.05);
  file('loja', `${review}/before.png`, barsPng([300, 120], [80, 260], 240, 120), 0.05);
  file('loja', `${review}/after.png`, barsPng([140, 300], [260, 90], 240, 120), 0.05);
  const runs = path.join(data, 'runs');
  const run = (id, project, agent, title, days, extra = {}) => write(path.join(runs, `${id}.json`), {
    id, kind: 'task', project, title, summary: title, created: day(days + 0.1).toISOString(), started: day(days + 0.1).toISOString(), ended: day(days).toISOString(),
    status: 'done', origin: 'app', branch: `chiefmate/${id}`, steps: [{ agent, status: 'done', instruction: title, started: day(days + 0.1).toISOString(), ended: day(days).toISOString() }],
    requests: [], talk: [], ...extra,
  });
  const loja = '2026-11-30-1010-generalist';
  run(loja, 'loja', 'generalist', 'Registro de ganhos e economias', 0.2, {
    outcome: { done: ['Planilha de ganhos e economias do semestre, com gráfico por mês'], change: 'A loja somou R$ 11.851,50 entre ganhos e economias; o maior peso foi o frete renegociado.', needs: '' },
  });
  run('2026-11-29-1500-writer', 'blog', 'writer', 'Pesquisa de público', 2);
  // A pull request with a long brief and a before and after; a branch delivered in the clone; a routine's result.
  const pr = '2026-12-04-1500-designer';
  run(pr, 'loja', 'designer', 'Frete por região no checkout, com valor e prazo de cada região antes do pagamento', 0.05, {
    delivered: true, level: 2, pullRequest: 'https://github.com/exemplo-ana/loja-virtual/pull/31', checks: [{ command: 'npm test', ok: true }],
    outcome: {
      done: ['O checkout mostra o valor e o prazo do frete de cada região antes do pagamento', 'Testes do cálculo para as cinco regiões'],
      change: 'O cliente vê quanto paga de frete e quando recebe antes de digitar o cartão, sem surpresa no fim da compra.',
      needs: 'Escolher se o Nordeste mostra o prazo de 5 ou de 8 dias úteis antes de juntar.',
    },
  });
  write(path.join(runs, pr, 'pull-request.md'), "Frete por região no checkout\n\n## Manager's verdict\n\nTestei o frete nas cinco regiões.\n\nRecommendation: aprovar com ressalvas. O prazo do Nordeste ainda é estimado.\n");
  const branch = '2026-12-03-0900-writer';
  run(branch, 'manual', 'writer', 'Página de trocas em passos curtos', 1, {
    delivered: path.join(clones, 'manual'), level: 1,
    outcome: { done: ['A página de trocas reescrita em cinco passos curtos'], change: 'O cliente entende como trocar um produto sem ligar para a loja.', needs: '' },
  });
  const routine = '2026-12-04-0700-promoter';
  run(routine, 'blog', 'promoter', 'Resumo semanal de visitas', 0.3, {
    kind: 'mission', mission: 'resumo-semanal', origin: 'schedule', branch: null,
    outcome: { done: ['Leu as visitas da semana no painel do blog'], change: 'As receitas rápidas tiveram 38% das visitas; a de bolo de caneca foi a mais lida.', needs: '' },
  });
  // Set aside by default ("Show all" brings them back): two pull requests already merged, the routine's older result,
  // a task's note and a design review of merged work.
  const merged = { at: day(3).toISOString() };
  run('2026-11-27-1100-generalist', 'loja', 'generalist', 'Cupom de primeira compra', 4, {
    pullRequest: 'https://github.com/exemplo-ana/loja-virtual/pull/28', merged, outcome: { done: ['Cupom de 10% na primeira compra'], change: 'O cupom vale uma vez por cliente.', needs: '' },
  });
  run('2026-11-26-1400-writer', 'blog', 'writer', 'Tempo de preparo nas receitas', 5, {
    pullRequest: 'https://github.com/exemplo-ana/blog-receitas/pull/12', merged, outcome: { done: ['Tempo de preparo no topo de cada receita'], change: 'O leitor vê quanto tempo leva antes de rolar a página.', needs: '' },
  });
  run('2026-11-27-0700-promoter', 'blog', 'promoter', 'Resumo semanal de visitas', 7.3, {
    kind: 'mission', mission: 'resumo-semanal', origin: 'schedule', pullRequest: 'https://github.com/exemplo-ana/blog-receitas/pull/11', merged,
    outcome: { done: ['Leu as visitas da semana no painel do blog'], change: 'As visitas subiram 12% na semana.', needs: '' },
  });
  file('loja', 'tarefas/2026-11-25-boletos.md', '# Boletos de novembro conferidos\n\nOs três boletos do mês foram pagos no prazo.\n', 8);
  run('2026-11-25-0900-generalist', 'loja', 'generalist', 'Conferir boletos de novembro', 8, { delivered: path.join(clones, 'loja'), merged });
  file('blog', 'docs/design-review/2026-11-20-capa/README.md', '# Design review: a capa do blog\n\nA capa nova, antes e depois.\n', 10);
  run('2026-11-20-1500-designer', 'blog', 'designer', 'Capa do blog mais clara', 10, { pullRequest: 'https://github.com/exemplo-ana/blog-receitas/pull/9', merged });
  const key = (project, rel) => createHash('sha1').update(`${project}\0${rel}`).digest('hex').slice(0, 16);
  write(path.join(data, 'deliveries.json'), {
    runs: {
      '2026-11-27-1100-generalist': { at: day(4).toISOString(), candidates: [], compare: [] },
      '2026-11-26-1400-writer': { at: day(5).toISOString(), candidates: [], compare: [] },
      '2026-11-27-0700-promoter': { at: day(7.3).toISOString(), candidates: [], compare: [] },
      '2026-11-25-0900-generalist': { at: day(8).toISOString(), candidates: [{ file: 'tarefas/2026-11-25-boletos.md', status: 'A', kind: 'markdown' }], compare: [] },
      '2026-11-20-1500-designer': { at: day(10).toISOString(), candidates: [{ file: 'docs/design-review/2026-11-20-capa/README.md', status: 'A', kind: 'markdown' }], compare: [] },
      [loja]: { at: day(0.2).toISOString(), candidates: [
        { file: 'estudos/ganhos-e-economias.md', status: 'A', kind: 'markdown' }, { file: 'estudos/ganhos-e-economias.csv', status: 'A', kind: 'table' },
      ], compare: [] },
      '2026-11-29-1500-writer': { at: day(2).toISOString(), candidates: [{ file: 'estudos/pesquisa-de-publico.md', status: 'A', kind: 'markdown' }], compare: [] },
      [pr]: { at: day(0.05).toISOString(), candidates: [], compare: [{ file: `${review}/before-after.html`, kind: 'html' }] },
      [branch]: { at: day(1).toISOString(), candidates: [], compare: [] },
      [routine]: { at: day(0.3).toISOString(), candidates: [], compare: [] },
    },
    read: { [key('manual', 'estudos/perguntas-frequentes.md')]: { at: new Date().toISOString(), date: new Date().toISOString() } },
    kindsSince: day(30).toISOString(), // the runs with no file are listed already: the new ones show as new
  });
  return { loja, pr, branch, routine };
}

// ---------- The accounts scene: who is signed in to each made-up account's folder ----------

const DAY = 24 * 3600_000;
const later = ms => new Date(Date.now() + ms).toISOString();
const status = (email, orgId, orgName, plan, days) => ({ loggedIn: true, authMethod: 'claude.ai', email, orgId, orgName, subscriptionType: plan, planTier: plan, loginExpiresAt: later(days * DAY) });
const IDS = {
  team: status('ana@example.com', 'org-team', 'Example Team', 'team', 40),
  max: status('ana.costa@example.net', 'org-max', 'Example Max', 'max', 5), // its sign-in ends within the warning
  estudos: status('ana@example.org', 'org-estudos', 'Example Estudos', 'pro', 20),
  consultoria: status('ana@consultoria.example', 'org-consultoria', 'Example Consultoria', 'pro', 20),
};
const fp = s => createHash('sha256').update(`${s.orgId}\n${s.email.toLowerCase()}`).digest('hex').slice(0, 32);
const shown = s => ({ fingerprint: fp(s), email: `${s.email[0]}***${s.email.slice(s.email.indexOf('@'))}`, org: s.orgName, plan: s.subscriptionType, tier: s.planTier });

/**
 * A stand-in for Claude Code (CHIEFMATE_CLAUDE): "auth status --json" answers with the who.json of the folder in
 * CLAUDE_CONFIG_DIR (Claude Code's own folder when unset), or "no one signed in". Nothing else runs.
 */
export function seedAccounts(data, homes) {
  const own = path.join(homes, '.claude');
  // The incident: the terminal signed in to the Max account on Claude Code's own folder, the Team account's.
  write(path.join(own, 'who.json'), IDS.max);
  write(path.join(homes, '.claude-max', 'who.json'), IDS.max);
  write(path.join(homes, '.claude-estudos', 'who.json'), IDS.estudos);
  mkdirSync(path.join(homes, '.claude-consultoria'), { recursive: true }); // signed out
  const stand = path.join(data, 'stand-in-claude.mjs');
  write(stand, [
    "import { existsSync, readFileSync } from 'node:fs';",
    "import path from 'node:path';",
    `const home = process.env.CLAUDE_CONFIG_DIR || ${JSON.stringify(own)};`,
    "const who = path.join(home, 'who.json');",
    "if (process.argv[2] === 'auth' && process.argv[3] === 'status') {",
    "  if (!existsSync(who)) { process.stdout.write(JSON.stringify({ loggedIn: false })); process.exit(1); }",
    "  process.stdout.write(readFileSync(who, 'utf8'));",
    "}",
  ].join('\n'));
  // Each account's record (src/identity.mjs): the Team pinned to its own account; Estudos in an assisted sign-in
  // waiting for the owner; Consultoria pinned, and now no one signed in. Max is pinned at its first read.
  const pin = s => ({ ...shown(s), at: ago(3 * 24 * 60), by: 'first' });
  write(path.join(data, 'claude-identity.json'), { pin: pin(IDS.team) }); // the Team keeps the records from before accounts
  write(path.join(data, 'accounts', 'estudos', 'claude-identity.json'), {
    pin: pin(IDS.estudos), seen: { ...shown(IDS.estudos), at: ago(60) }, checked: ago(60), signedIn: true,
    assist: { status: 'waiting', since: ago(4), by: 'manager', dir: path.join(homes, '.claude-estudos'), fresh: false, move: false, place: 'private', expect: { email: 'a***@example.org', emailHash: null, plan: 'pro' } },
  });
  write(path.join(data, 'accounts', 'consultoria', 'claude-identity.json'), { pin: pin(IDS.consultoria), seen: { ...shown(IDS.consultoria), at: ago(600) }, checked: ago(600), signedIn: true });
  // The manager's latest switches (src/switch.mjs).
  write(path.join(data, 'accounts', 'switches.json'), [
    { at: ago(26 * 60), by: 'manager', what: 'project', project: 'manual', from: 'max', to: 'consultoria', why: 'O manual é trabalho da consultoria: roda na conta dela.', applies: 'now' },
    { at: ago(95), by: 'manager', what: 'project', project: 'blog', from: 'team', to: 'max', why: 'A semana da Team está no fim; o blog segue na Max até sexta.', applies: 'next_step' },
    { at: ago(20), by: 'manager', what: 'sessions', project: null, from: 'team', to: 'max', why: 'A pasta da Team mostra a conta da Max: as sessões novas abrem na Max até a Team voltar.', applies: 'now' },
  ]);
  // Each account's usage, as Claude Code reports it.
  const usage = (five, week, fiveH, weekD) => ({ five_hour: { used: five, resets: later(fiveH * 3600_000), status: 'allowed' }, seven_day: { used: week, resets: later(weekD * DAY), status: 'allowed' }, updated: ago(3) });
  write(path.join(data, 'usage.json'), usage(0.18, 0.71, 3.5, 1.2));
  write(path.join(data, 'accounts', 'max', 'usage.json'), usage(0.42, 0.37, 2, 4));
  write(path.join(data, 'accounts', 'estudos', 'usage.json'), usage(0.05, 0.12, 4.5, 6));
  write(path.join(data, 'accounts', 'consultoria', 'usage.json'), usage(0, 0.22, 5, 3));
  return stand;
}

/**
 * The accounts scene's runs: a run of the blog going on past the limits (the owner's pass; the proxy shows it at work),
 * one of the blog waiting with the manager's pass, and runs of the Team and the Consultoria waiting for their accounts.
 * The queued ones wait for a time ahead, so the temporary Chiefmate starts none.
 */
export function seedAccountRuns(data) {
  const runs = path.join(data, 'runs');
  const run = (id, project, agent, title, status, extra = {}) => write(path.join(runs, `${id}.json`), {
    id, kind: 'task', project, title, summary: title, created: ago(50), status, origin: 'app', branch: `chiefmate/${id}`,
    steps: [{ agent, status: status === 'running' ? 'running' : 'pending', instruction: title }, { agent: 'lead', status: 'pending', instruction: 'Revisão' }], requests: [], talk: [], ...extra,
  });
  const going = '2026-11-30-0805-generalist';
  run(going, 'blog', 'generalist', 'Página de receitas de Natal', 'running', { started: ago(25), limitPass: { by: 'owner', at: ago(26), step: 1 } });
  run('2026-11-30-0810-designer', 'blog', 'designer', 'Fotos das receitas no celular', 'queued', { notBefore: later(2 * 3600_000), limitPass: { by: 'manager', at: ago(12), step: null } });
  run('2026-11-30-0815-generalist', 'loja', 'generalist', 'Cupom de primeira compra', 'queued', { notBefore: later(3 * 3600_000) });
  run('2026-11-30-0820-generalist', 'manual', 'generalist', 'Revisão das páginas de troca', 'queued', { notBefore: later(3 * 3600_000) });
  return { going };
}

// ---------- The projects scene: one made-up project in each state a project tab shows ----------

const project = (name, about) => ({ name, repository: `https://example.com/${name.toLowerCase().replace(/\W+/g, '-')}.git`, main_branch: 'main', about });
const PROJECTS = {
  site: project('Site da empresa', 'Site institucional.'), // a live session, the agent's turn (the proxy shows it at work)
  mobile: project('App do celular', 'Aplicativo dos clientes.'), // a live session, the owner's turn
  shop: project('Loja virtual', 'Loja de roupas.'), // a crew run going on (the proxy shows it at work)
  docs: project('Central de ajuda', 'Ajuda ao cliente.'), // a proposal of Planning waiting for the owner's decision (discreet)
  notes: project('Notas de campo', 'Caderno de visitas.'), // a run in the queue
  blog: project('Blog de receitas', 'Receitas da semana.'), // paused by the owner
  lab: project('Laboratório de dados', 'Painéis internos.'), // idle
  portal: project('Portal do cliente', 'Área de pedidos.'), // only a board item waiting for the owner's action
  agenda: project('Agenda da equipe', 'Escala e folgas.'), // a live session idle for two days
  convite: project('Convite da festa', 'Página de um evento.'), // finished: its work merged days ago
  horta: project('Horta do quintal', 'Canteiros e regas.'), // a live session, the owner's turn (in the section)
  piano: project('Aulas de piano', 'Partituras e treinos.'), // idle (in the section)
};
// The owner's section of the projects scene: one at work, the others with no tab (More); the shop's work stays apart.
const SECTIONS = [{ id: 'casa', name: 'Casa e lazer', projects: ['horta', 'piano', 'blog', 'convite'] }];

/**
 * The radar scene: a dozen made-up ideas in three tracks (the title's prefix before ":") and some with none, every
 * status, scores and dates spread out, so the filters and orders have something to tell apart.
 */
export function seedRadar(data) {
  const DAY = 24 * 60;
  const idea = (id, title, [potential, effort, risk], status, days, updated = days, summary = 'Uma ideia de exemplo, com fontes.') => ({
    id, title, summary, problem: '', audience: '', fundamentals: { market: '', competitors: [], trend: '', revenue: '', advantage: '', risks: '' },
    scores: { potential, effort, risk }, sources: [{ name: 'Pesquisa de exemplo', url: 'https://example.com/pesquisa' }], series: [],
    status, created: ago(days * DAY), updated: ago(updated * DAY), by: 'manager', plan: status === 'chosen' ? 7 : null, project: status === 'project' ? 'site' : null,
    discarded_at: status === 'discarded' ? ago(updated * DAY) : null, discard_reason: status === 'discarded' ? 'Concorrência demais.' : '',
  });
  write(path.join(data, 'radar.json'), { next: 13, ideas: [
    idea(1, 'Escola: agenda de provas para pais', [5, 2, 2], 'new', 2, 2, 'Calendário das provas e trabalhos, com aviso no celular dos pais.'),
    idea(2, 'Escola: cantina com pedido antecipado', [4, 3, 3], 'new', 5),
    idea(3, 'Escola: troca de livros usados', [3, 2, 1], 'studying', 40, 6),
    idea(4, 'Clínica: fila virtual da recepção', [5, 4, 3], 'new', 1),
    idea(5, 'Clínica: lembrete de retorno', [4, 2, 4], 'chosen', 20, 3),
    idea(6, 'Bairro: feira de trocas', [2, 2, 1], 'studying', 70, 30),
    idea(7, 'Bairro: mapa de serviços locais', [3, 3, 2], 'discarded', 90, 50),
    idea(8, 'Orçamento de reforma por cômodo', [4, 4, 2], 'new', 12),
    idea(9, 'Guia de feiras de artesanato', [3, 2, 2], 'project', 110, 60),
    idea(10, 'Aluguel de ferramentas entre vizinhos', [4, 2, 3], 'studying', 35, 10),
    idea(11, 'Diário de treino de corrida', [2, 1, 1], 'new', 3),
    idea(12, 'Comparador de planos de internet', [3, 3, 4], 'discarded', 120, 80),
  ] });
}

/** The projects scene before the server starts: three live sessions (one idle for two days), the board's items, finished work and the pause. */
export function seedProjects(data) {
  const DAY = 24 * 60;
  const session = (id, record, history) => {
    write(path.join(data, 'sessions', `${id}.json`), { id, tool: 'claude', mode: 'app', status: 'open', created: ago(30), started: ago(30), turns: history.filter(h => h.kind === 'owner').length, toolSession: '00000000-0000-4000-8000-000000000001', lastTurn: { at: history.at(-1).at }, ...record });
    write(path.join(data, 'sessions', `${id}.jsonl`), history.map(h => JSON.stringify(h)).join('\n') + '\n');
  };
  session('site-menu', { name: 'Menu do site', project: 'site', cwd: 'D:/site' }, [
    { at: ago(3), kind: 'owner', text: 'Deixe o menu do topo fixo ao rolar a página.', first: true },
  ]);
  session('mobile-login', { name: 'Tela de entrada do app', project: 'mobile', cwd: 'D:/mobile' }, [
    { at: ago(12), kind: 'owner', text: 'Por que a tela de entrada pisca ao abrir?', first: true },
    { at: ago(10), kind: 'say', text: 'A tela pisca porque o tema é lido depois do primeiro desenho. Posso ler o tema antes: quer que eu faça?' },
  ]);
  session('agenda-folgas', { name: 'Folgas de dezembro', project: 'agenda', cwd: 'D:/agenda', created: ago(2 * DAY + 20), started: ago(2 * DAY + 20) }, [
    { at: ago(2 * DAY + 12), kind: 'owner', text: 'Monte a escala de folgas de dezembro.', first: true },
    { at: ago(2 * DAY), kind: 'say', text: 'A escala está pronta. Quer trocar algum dia?' },
  ]);
  session('horta-canteiros', { name: 'Plano dos canteiros', project: 'horta', cwd: 'D:/horta' }, [
    { at: ago(40), kind: 'owner', text: 'Monte o calendário de regas da horta.', first: true },
    { at: ago(25), kind: 'say', text: 'O calendário está pronto. Rego os canteiros novos todo dia ou dia sim, dia não?' },
  ]);
  write(path.join(data, 'runs', '2026-11-26-1000-generalist.json'), {
    id: '2026-11-26-1000-generalist', kind: 'task', project: 'convite', title: 'Página do convite', summary: 'Página do convite', created: ago(6 * DAY), started: ago(6 * DAY - 2), ended: ago(6 * DAY - 40), status: 'done', origin: 'app',
    branch: 'chiefmate/convite', pullRequest: 'https://example.com/convite-da-festa/pull/1', merged: { at: ago(5 * DAY), by: 'owner' }, steps: [{ agent: 'generalist', status: 'done', instruction: 'Página do convite' }], requests: [], talk: [],
  });
  write(path.join(data, 'plan.json'), {
    next: 4,
    items: [
      { id: 3, project: 'portal', title: 'Enviar o logotipo novo', description: 'O time precisa do arquivo do logotipo.', priority: 'medium', status: 'waiting_owner', agent: null, created: ago(9 * DAY), updated: ago(90) },
      { id: 1, project: 'docs', title: 'Busca nas perguntas frequentes', description: 'Uma caixa de busca no topo da central de ajuda.', priority: 'high', status: 'triaged', agent: 'generalist', level: 2, recommend: 'now', recommend_note: 'É o pedido mais comum dos clientes.', created: ago(300), updated: ago(40), triaged_at: ago(40) },
      { id: 2, project: 'lab', title: 'Painel de vendas por região', description: 'Um painel novo para o time comercial.', priority: 'low', status: 'todo', agent: 'generalist', created: ago(2000), updated: ago(2000) },
    ],
  });
  write(path.join(data, 'state.json'), { schedule: {}, reminders_sent: {}, manager: {}, steer: { mode: 'free', only: [], paused: ['blog'], since: ago(90), by: 'owner', until: null, previous: null, changes: [] } });
}

/** The projects scene's runs, written after the server started: the shop's run going on and the notes' run queued. */
export function seedProjectRuns(data) {
  const runs = path.join(data, 'runs');
  const run = (id, project, agent, title, status, extra = {}) => write(path.join(runs, `${id}.json`), {
    id, kind: 'task', project, title, summary: title, created: ago(40), status, origin: 'app', branch: `chiefmate/${id}`,
    steps: [{ agent, status: status === 'running' ? 'running' : 'pending', instruction: title, ...(status === 'running' ? { started: ago(18) } : {}) }], requests: [], talk: [], ...extra,
  });
  const going = '2026-12-01-0900-designer';
  run(going, 'shop', 'designer', 'Fotos da coleção nova', 'running', { started: ago(18) });
  // a time ahead: the temporary Chiefmate starts none
  run('2026-12-01-0910-generalist', 'notes', 'generalist', 'Exportar as notas em PDF', 'queued', { notBefore: new Date(Date.now() + 3 * 3600_000).toISOString() });
  return { going, session: 'site-menu' };
}

// ---------- The archive scene: the projects scene with a project hibernated, one retired and a mission suspended ----------

/** The archive scenes: "archive" (the old marks migrated and the projects set aside, src/standing.mjs) and "archive-legacy" (the manager's old way, as it was). */
export const isArchive = scene => scene === 'archive' || scene === 'archive-legacy';

const DAY_MS = 24 * 3600_000;
const daysAgo = days => new Date(Date.now() - days * DAY_MS).toISOString();
// The "(hibernado)" mark belongs to the name only: the description and the step read as the owner wrote them.
const mission = (name, project, schedule, more = {}) => {
  const plain = name.replace(/ \(hibernado\)$/, '');
  return { name, project, description: `${plain}.`, schedule, steps: [{ agent: 'writer', instruction: `${plain}.` }], ...more };
};

/**
 * The archive scene's settings as the manager left them with the old way to hibernate: the newspaper's and the fair's
 * missions with no days, their schedules kept under schedule_hibernado (the name marked "(hibernado)"), the lab's report
 * under schedule_desligado (no mark), the help center's mission with no days and no such key (run only when asked: never
 * suspended) and the site's news on its days.
 */
export const archiveLegacy = () => ({
  projects: {
    ...PROJECTS,
    jornal: project('Jornal do bairro', 'Notícias da vizinhança.'), // hibernated: a mission, a stalled delivery and board items
    feira: project('Feira de trocas', 'Página da feira anual.'), // retired: a mission and a board item
  },
  missions: {
    'site-noticias': mission('Notícias do site', 'site', { days: ['mon', 'thu'], time: '08:00' }),
    'docs-faq': mission('Revisar as perguntas frequentes', 'docs', { days: [], time: '09:00' }),
    'jornal-pauta': mission('Pauta da semana (hibernado)', 'jornal', { days: [], time: '07:30' }, { schedule_hibernado: { days: ['mon'], time: '07:30' } }),
    'feira-divulgacao': mission('Divulgação da feira (hibernado)', 'feira', { days: [], time: '10:00' }, { schedule_hibernado: { days: ['sat'], time: '10:00' } }),
    'lab-relatorio': mission('Relatório de vendas', 'lab', { days: [], time: '18:00' }, { schedule_desligado: { days: ['fri'], time: '18:00' } }),
  },
});

/**
 * The archive scene's settings: the old marks migrated (hibernation-migrate), then the newspaper hibernated and the fair
 * retired, each dated back (--since), as the manager does after the update. "archive-legacy" keeps the old way.
 */
export function archiveConfig(scene = 'archive') {
  const legacy = archiveLegacy();
  if (scene === 'archive-legacy') return legacy;
  const by = 'manager';
  let c = migrateHibernation(legacy, { by }).config;
  c = changeStanding(c, 'jornal', 'hibernated', { reason: 'Pausado até o fim do ano.', since: daysAgo(2), by }).config;
  return changeStanding(c, 'feira', 'retired', { reason: 'A feira deste ano acabou.', since: daysAgo(10), by }).config;
}

/**
 * The archive scene's data, after seedProjects: the newspaper's stalled delivery (a pull request finished 30 hours ago,
 * neither merged nor discarded) with its board item waiting for the owner, a run of it in the queue (held), its items
 * the old way moved to "future", the fair's item, and the old pause of the newspaper in the owner's focus.
 */
export function seedArchive(data) {
  const runs = path.join(data, 'runs');
  const id = '2026-12-04-1500-generalist';
  write(path.join(runs, `${id}.json`), {
    id, kind: 'task', project: 'jornal', title: 'Seção de classificados', summary: 'Uma seção de classificados no jornal.', created: daysAgo(1.4), started: daysAgo(1.4), ended: daysAgo(1.25),
    status: 'done', origin: 'app', branch: 'chiefmate/jornal-classificados', pullRequest: 'https://example.com/jornal-do-bairro/pull/4',
    steps: [{ agent: 'generalist', status: 'done', instruction: 'Seção de classificados' }], requests: [], talk: [],
  });
  write(path.join(runs, '2026-12-04-1600-writer.json'), {
    id: '2026-12-04-1600-writer', kind: 'task', project: 'jornal', title: 'Entrevista com a padaria', summary: 'Entrevista com a padaria', created: daysAgo(2.5), status: 'queued', origin: 'app',
    branch: 'chiefmate/2026-12-04-1600-writer', steps: [{ agent: 'writer', status: 'pending', instruction: 'Entrevista com a padaria' }], requests: [], talk: [],
  });
  const plan = JSON.parse(readFileSync(path.join(data, 'plan.json'), 'utf8'));
  plan.items.push(
    { id: 4, project: 'jornal', title: 'Seção de classificados', description: 'Anúncios dos moradores.', priority: 'medium', status: 'waiting_owner', agent: 'generalist', run: id, pr: 'https://example.com/jornal-do-bairro/pull/4', created: daysAgo(3), updated: daysAgo(1.25) },
    { id: 5, project: 'jornal', title: 'Agenda cultural de janeiro', description: 'Eventos do mês.', priority: 'low', status: 'future', agent: 'writer', created: daysAgo(6), updated: daysAgo(2) },
    { id: 6, project: 'feira', title: 'Fotos da feira', description: 'Galeria com as fotos do evento.', priority: 'low', status: 'future', agent: 'designer', created: daysAgo(20), updated: daysAgo(10) },
  );
  plan.next = 7;
  write(path.join(data, 'plan.json'), plan);
  const state = JSON.parse(readFileSync(path.join(data, 'state.json'), 'utf8'));
  state.steer.paused = [...state.steer.paused, 'jornal']; // the old way: a pause with no end
  write(path.join(data, 'state.json'), state);
}

/** The scenes on the base data (the runs' scenes), where the shop's live session consulted its crew. */
export const consultScene = scene => !['projects', 'wide', 'accounts', 'deliveries', 'images'].includes(scene) && !isArchive(scene) && !needsParts(scene);

/** The made-up agents of the shop's crew that its live session consults (config, in those scenes). */
const CONSULTED = {
  teresa: { name: 'Teresa', base: 'writer', projects: ['loja'], specialty: 'Finanças: preços, margens e frete' },
  otto: { name: 'Otto', base: 'designer', projects: ['loja'], specialty: 'Vitrine e fotos dos produtos' },
};

/**
 * A live session of the shop where members of the crew were consulted: by its agent (answered), by the owner with
 * "@Name" (a long answer, folded), one that failed and one still going on.
 */
function consultHistory() {
  const asked = (at, consult, who, by, question, end) => ({ at: ago(at), kind: 'consult', consult, agent: who, name: CONSULTED[who].name, specialty: CONSULTED[who].specialty, question, by, ...end });
  return [
    { at: ago(30), kind: 'owner', text: 'Vamos fechar o frete do checkout: R$ 24,90 fixo fora do Sul e Sudeste, grátis acima de R$ 299.', first: true },
    { at: ago(29), kind: 'say', text: 'Antes de mudar o código, vou pedir à Teresa uma conta rápida da margem com esse frete.' },
    asked(28, 'a1b2c3d4', 'teresa', 'agent', 'Com frete fixo de R$ 24,90 para Norte, Nordeste e Centro-Oeste e grátis acima de R$ 299, a margem média dos pedidos continua acima de 30%?', { status: 'done', answer: 'Continua: a margem média fica em **32%**. O frete grátis acima de R$ 299 custa cerca de 2 pontos, coberto pelo tíquete maior. Só o Norte fica abaixo, em 27%.' }),
    { at: ago(27), kind: 'say', text: 'A Teresa diz que a margem média fica em 32%; só o Norte cai para 27%. Sigo com o valor fixo?' },
    { at: ago(20), kind: 'owner', text: 'Sim, siga.' },
    asked(12, 'e5f6a7b8', 'otto', 'owner', 'As fotos da coleção de verão servem para a faixa do frete grátis no topo da página?', {
      status: 'done',
      answer: 'Servem, com dois ajustes.\n\n1. **Recorte:** a faixa tem 1200 × 160 px; as fotos estão em 4:5, então use só o detalhe do tecido, não o corpo inteiro.\n2. **Contraste:** o texto "Frete grátis acima de R$ 299" precisa de fundo escuro por trás; nas fotos claras ele some.\n\nSugiro três versões:\n\n- linho cru com texto em grafite;\n- estampa azul com texto branco;\n- foto do provador, escurecida em 40%.\n\nPosso deixar as três prontas na pasta `vitrine/faixas` para você escolher. A do linho é a que melhor combina com o resto da página, porque repete o tom da logo e não briga com os botões de compra.',
    }),
    asked(6, 'c9d0e1f2', 'teresa', 'agent', 'O cupom de primeira compra soma com o frete grátis?', { status: 'failed', error: 'o Chiefmate reiniciou antes da resposta' }),
    asked(1, 'a3b4c5d6', 'teresa', 'owner', 'Quanto custa manter o frete grátis em dezembro, com o volume do ano passado?', { status: 'running' }),
  ];
}

/** What exists before the server starts: the manager's conversation and the live sessions. */
export function seedBase(data, { charge = true, consult = false, workNow = false } = {}) {
  seedAudience(data);
  // The temporary owner's key, made now so the stand-in can carry it from the first command (src/owner.mjs).
  write(path.join(data, 'security', 'owner-key'), `${randomBytes(32).toString('base64url')}
`);
  write(path.join(data, 'manager', 'conversation.json'), [
    { who: 'you', text: 'Bom dia! Como estão os projetos hoje?', at: ago(50) },
    { who: 'manager', text: 'Bom dia, Ana. Três frentes andando:\n\n- **Loja virtual:** o Designer está ligando o frete no checkout e precisa de você para uma informação da transportadora.\n- **Blog de receitas:** o Generalista pergunta qual serviço usar nos e-mails de pedido.\n- **Manual do cliente:** revisão das páginas de troca, sem pendências.', at: ago(49) },
    { who: 'you', text: 'Ótimo. Deixa o manual para depois do almoço.', at: ago(30) },
    { who: 'manager', text: 'Combinado: deixei a revisão do manual para as 14h. Aviso quando terminar.', at: ago(29) },
  ]);
  const session = (id, record, history) => {
    write(path.join(data, 'sessions', `${id}.json`), { id, tool: 'claude', mode: 'app', status: 'open', created: ago(40), started: ago(40), turns: history.filter(h => h.kind === 'owner').length, toolSession: '00000000-0000-4000-8000-000000000000', ...record });
    write(path.join(data, 'sessions', `${id}.jsonl`), history.map(h => JSON.stringify(h)).join('\n') + '\n');
  };
  session('pesquisa-embalagens', { name: 'Pesquisa de embalagens', cwd: 'D:/pesquisa' }, [
    { at: ago(38), kind: 'owner', text: 'Liste três fornecedores de embalagem reciclável com o preço por mil unidades.', first: true },
    { at: ago(37), kind: 'say', text: 'Encontrei três fornecedores com preço publicado:\n\n1. **Caixa Verde**: R$ 420 por mil, entrega em 5 dias.\n2. **EcoPack**: R$ 465 por mil, frete grátis acima de 5 mil.\n3. **Papel & Cia**: R$ 398 por mil, só retirada.\n\nQuer que eu compare o custo com frete para a sua cidade?' },
    { at: ago(20), kind: 'owner', text: 'Sim, compare para Curitiba.' },
    { at: ago(19), kind: 'say', text: 'Com frete para Curitiba, a **Caixa Verde** sai mais barata (R$ 455 por mil). A EcoPack só compensa acima de 5 mil unidades.' },
  ]);
  if (charge) session('loja-encarregado', { name: 'Encarregado da Loja virtual', project: 'loja', charge: true }, [
    { at: ago(35), kind: 'owner', text: 'Como está a fila da loja?', first: true },
    { at: ago(34), kind: 'say', text: 'Uma tarefa em andamento (frete no checkout) e duas na fila: fotos da coleção nova e o cupom de primeira compra.' },
  ]);
  if (consult) session('loja-consultas', { name: 'Frete do checkout', project: 'loja', cwd: 'D:/loja', turns: 2 }, consultHistory());
  // the task-talk scene, as "Work now" was before the live conversation with the task's agent: a separate session in
  // the owner's clone, whose agent knows nothing of the task going on (the app before the change is sent here)
  if (workNow) session('loja-agora', { name: 'Trabalhar agora: Loja virtual', project: 'loja', cwd: 'D:/loja', turns: 1 }, [
    { at: ago(2), kind: 'owner', text: 'O Designer está mexendo no frete do checkout. Ajuste o texto para dizer que o frete grátis vale só para o Sul e o Sudeste.', first: true },
    { at: ago(1), kind: 'say', text: 'Não encontrei nenhuma tarefa sobre o frete: no seu clone, o checkout ainda diz "Frete grátis para todo o Brasil". Quer que eu mude o texto aqui, na main do seu clone?' },
  ]);
}

/**
 * A made-up screen print, drawn here (never a real one): a store's page with a header, three product cards and a red
 * warning band. A PNG of width x height, built with Node's own zlib.
 */
export function sampleScreen(width = 720, height = 450) {
  const px = Buffer.alloc(width * height * 3);
  const fill = (x0, y0, w, h, [r, g, b]) => {
    for (let y = Math.max(0, y0); y < Math.min(height, y0 + h); y++) {
      for (let x = Math.max(0, x0); x < Math.min(width, x0 + w); x++) px.set([r, g, b], (y * width + x) * 3);
    }
  };
  fill(0, 0, width, height, [244, 241, 234]);
  fill(0, 0, width, 56, [29, 39, 51]);
  fill(24, 18, 96, 20, [201, 164, 93]);
  for (let i = 0; i < 4; i++) fill(width - 330 + i * 76, 24, 56, 8, [160, 172, 186]);
  fill(24, 80, 300, 18, [40, 44, 52]);
  fill(24, 108, 440, 8, [150, 150, 150]);
  for (let i = 0; i < 3; i++) {
    const x = 24 + i * 228;
    fill(x, 140, 208, 200, [255, 255, 255]);
    fill(x + 12, 152, 184, 110, [[120, 160, 140], [200, 150, 110], [130, 140, 190]][i]);
    fill(x + 12, 274, 150, 10, [60, 60, 60]);
    fill(x + 12, 292, 90, 10, [120, 120, 120]);
    fill(x + 12, 312, 70, 18, [201, 164, 93]);
  }
  fill(24, 362, width - 48, 48, [214, 64, 58]);
  fill(44, 380, 360, 12, [255, 236, 234]);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) px.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3);
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), body])));
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * The images scene: the made-up print sent with a message in the manager's conversation and in a live session, and a
 * message whose image was deleted after 30 days (its id kept, its file gone).
 */
export function seedImages(data) {
  const print = 'a1b2c3d4e5f6a7b8c9d0.png';
  const gone = 'f0e1d2c3b4a5f6e7d8c9.png';
  write(path.join(data, 'attachments', 'manager', print), sampleScreen());
  write(path.join(data, 'attachments', 'session', 'pesquisa-embalagens', print), sampleScreen());
  const file = path.join(data, 'manager', 'conversation.json');
  write(file, [
    { who: 'you', text: 'Olha o aviso que apareceu no mês passado no checkout.', images: [gone], at: ago(60 * 24 * 31) },
    { who: 'manager', text: 'Era o aviso do cupom vencido; já foi corrigido.', at: ago(60 * 24 * 31 - 1) },
    ...JSON.parse(readFileSync(file, 'utf8')),
    { who: 'you', text: 'Apareceu este aviso vermelho na página da loja. O que é?', images: [print], at: ago(5) },
    { who: 'manager', text: 'É o aviso de frete indisponível: a tabela da transportadora ainda não foi carregada. Peço ao Designer para ligar o frete antes de publicar.', at: ago(4) },
  ]);
  const log = path.join(data, 'sessions', 'pesquisa-embalagens.jsonl');
  write(log, `${readFileSync(log, 'utf8')}${JSON.stringify({ at: ago(3), kind: 'owner', text: 'Esta é a caixa que usamos hoje. Algum dos três tem uma parecida?', images: [print] })}\n`);
}

/**
 * The runs with their calls, written after the server started (a run marked as running at the start would go back to
 * the queue). scene: "action" puts the request to act first in the bar, "question" the question, "quiet" asks nothing.
 */
export function seedRuns(data, scene = 'action', workspaces = '') {
  const runs = path.join(data, 'runs');
  const action = scene === 'action' ? 6 : 3; // minutes ago: the oldest call that waits comes first
  const question = scene === 'action' ? 3 : 6;
  const loja = '2026-11-29-0905-designer';
  const blog = '2026-11-29-0840-generalist';
  const freight = { id: 'frete01', step: 1, agent: 'designer', what: 'Confirme no painel da transportadora para quais regiões vale o frete grátis e me diga o valor fixo para as outras, para eu mostrar o frete certo no checkout.', url: null, wait: true, check: null, status: 'open', at: ago(action) };
  const mail = { id: 'email01', step: 1, agent: 'generalist', what: 'Para os e-mails de confirmação de pedido, uso Resend ou SES?', url: null, wait: true, check: null, status: 'open', at: ago(question), options: ['Resend', 'SES'], recommend: 'Resend', why: 'Mais simples de configurar, e o plano grátis cobre o volume do blog.' };
  // A long question with three options and a link to a comparison page written with this computer's address (the
  // agent-question flow): it must read whole in the agent's panel on a phone, its link opening from the phone.
  if (scene === 'long-question') {
    Object.assign(mail, {
      what: 'Preparei três disposições para o e-mail de confirmação de pedido, cada uma com o antes e o depois lado a lado, no computador e no celular: http://127.0.0.1:4747/api/files/raw?project=blog&path=docs%2Frevisao%2Fantes-e-depois.html\n\nA) Resumo no topo: o número do pedido e o prazo em destaque, os itens abaixo.\nB) Duas colunas: os itens à esquerda, o pagamento e a entrega à direita.\nC) Linha do tempo: pedido, pagamento, envio e entrega, em passos.\n\nQual sigo?',
      options: ['A', 'B', 'C'], recommend: 'C', why: 'A linha do tempo responde ao que mais chega ao suporte: quando o pedido chega.',
    });
  }
  const talk = (request, agent) => [
    { id: `t-${request.id}-1`, at: ago(20), who: 'agent', kind: 'answer', step: 1, agent, text: 'Comecei pela página do checkout e pelos testes que já existem.' },
    { id: `t-${request.id}-2`, at: request.at, who: 'agent', kind: 'request', step: 1, agent, text: request.what, request: request.id },
  ];
  const quiet = scene === 'quiet';
  const run = (id, project, agent, title, request) => ({
    id, kind: 'task', project, title, summary: title, created: ago(30), started: ago(28), status: 'running', origin: 'app', branch: `chiefmate/${id}`,
    steps: [{ agent, status: 'running', instruction: title, started: ago(28) }], requests: quiet ? [] : [request], talk: quiet ? talk(request, agent).slice(0, 1) : talk(request, agent),
  });
  write(path.join(runs, `${loja}.json`), run(loja, 'loja', 'designer', 'Frete no checkout', freight));
  write(path.join(runs, `${blog}.json`), run(blog, 'blog', 'generalist', 'E-mails de confirmação de pedido', mail));
  // The step's log, as Claude Code writes it: what the agent said and did, for its panel's live feed.
  const say = text => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  const tool = (name, input) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  const file = (project, name) => path.join(workspaces, project, name); // shown relative to the project's folder
  const feed = project => [
    say('Vou ligar o cálculo de frete no checkout. Primeiro leio a página e os testes.'),
    tool('Read', { file_path: file(project, 'src/checkout/frete.js') }),
    tool('Read', { file_path: file(project, 'src/checkout/frete.test.js') }),
    tool('Grep', { pattern: 'freteGratis' }),
    say('O frete grátis está fixo para todo o país. Preciso saber as regiões certas: pedi para a Ana.'),
    tool('Bash', { command: 'npm test -- frete' }),
    ...(scene === 'long-question' ? [tool('Bash', { command: 'node scripts/render-email.mjs --template pedido-confirmado --data test/fixtures/pedido-com-tres-itens-e-cupom.json --out .tmp/email-preview.html && node scripts/check-links.mjs .tmp/email-preview.html --strict' })] : []),
  ];
  for (const id of [loja, blog]) write(path.join(runs, id, `01-${id === loja ? 'designer' : 'generalist'}.jsonl`), feed(id === loja ? 'loja' : 'blog').join('\n') + '\n');
  return { loja, blog, freight, mail };
}
