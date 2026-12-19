// The "wide" scene: demanding made-up data for the sideways scrolling check (width.mjs). Long paths, links, branch
// names, file names, commands, code, wide tables and words with no break, in every place where the text of agents,
// runs, files or the owner appears. Nothing of the owner's.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { keepAnswer, normalizeAudience, writeStatus } from '../../src/audience.mjs';
import { sampleAudienceAnswer } from '../fixtures.mjs';

const write = (file, data) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
};
const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString();
const ahead = hours => new Date(Date.now() + hours * 3600_000).toISOString();
const DAY = 24 * 60;

const PATH = 'D:\\projetos\\loja-virtual-de-roupas\\aplicacao\\componentes\\checkout\\frete\\CalculadoraDeFretePorRegiaoComDescontoProgressivo.test.tsx';
const LINK = 'https://example.com/painel/transportadora/regioes/frete-gratis?origem=curitiba&destino=porto-alegre&tabela=2026-12&pagina=condicoes-comerciais#prazo-de-entrega';
const WORD = 'AtualizacaoAutomaticaDoCatalogoDeProdutosComSincronizacaoDoEstoqueEntreLojas';
const BRANCH = 'chiefmate/2026-12-03-0905-designer-calculadora-de-frete-por-regiao-com-desconto-progressivo';
const COMMAND = 'node --test --test-name-pattern="frete gratis por regiao" aplicacao/componentes/checkout/frete/CalculadoraDeFretePorRegiaoComDescontoProgressivo.test.tsx --reporter=spec';
const CODE = `export const calcularFretePorRegiaoComDescontoProgressivo = async ({ regiaoDeDestino, valorDoPedido, tabelaDaTransportadora }) => tabelaDaTransportadora.find(linha => linha.regiao === regiaoDeDestino)?.valor ?? 0;`;
const FILE = 'relatorio-comparativo-de-fornecedores-de-embalagem-reciclavel-por-regiao-e-prazo-de-entrega.md';
const COLUMNS = ['Fornecedor', 'Preço por mil unidades', 'Prazo de entrega', 'Frete para Curitiba', 'Pedido mínimo', 'Forma de pagamento', 'Contato comercial', 'Observações da negociação'];
const TABLE = [`| ${COLUMNS.join(' | ')} |`, `|${COLUMNS.map(() => '---').join('|')}|`, `| Caixa Verde | R$ 420,00 | 5 dias úteis | R$ 35,00 | 2.000 unidades | 30 dias | vendas.caixa.verde@example.com | ${WORD} |`, '| EcoPack | R$ 465,00 | 8 dias úteis | Grátis acima de 5 mil | 1.000 unidades | À vista | comercial@example.com | Só a partir de janeiro |'].join('\n');
const SAID = `Conferi o arquivo ${PATH} e o painel ${LINK}. O nome interno é ${WORD}.`;
const QUOTED = `${WORD} ${LINK} ${PATH}`.slice(0, 300); // what a reply quotes, capped as src/reply.mjs does
const REPORT = `## O que foi feito\n\n${SAID}\n\n${TABLE}\n\n\`\`\`js\n${CODE}\n\`\`\`\n\n- Ramo: \`${BRANCH}\`\n- Comando: \`${COMMAND}\`\n- Arquivo: ${FILE}\n  - ${WORD}\n    - ${LINK}\n\n1. **${WORD}**\n2. [${LINK}](${LINK})\n\n> ${SAID}\n\n### ${WORD}`;

// ---------- Every other text of the server's answers, made long ----------

const PROSE = new Set(['text', 'what', 'title', 'summary', 'description', 'note', 'why', 'reason', 'recommend_note', 'doing', 'context', 'question', 'result', 'report', 'instruction', 'plan', 'asked', 'hint', 'change', 'undo', 'where', 'risk', 'about', 'answer', 'problem', 'audience', 'market', 'trend', 'revenue', 'advantage', 'risks', 'error', 'label', 'last', 'lastLine', 'status_text', 'words', 'phrase', 'runTitle', 'stepTitle', 'fix']);
const TITLES = new Set(['title', 'runTitle', 'label', 'doing']);
/** Appends a path, a link and a long word to the prose of an answer (codes, ids, dates and addresses left as they are). */
export function stretch(value, key = '') {
  if (Array.isArray(value)) return value.map(x => stretch(x, key === 'options' || key === 'files' ? '' : key));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stretch(v, k)]));
  if (typeof value !== 'string' || !PROSE.has(key) || value.length > 1200) return value;
  if (/^[a-z0-9_.:/-]*$/.test(value) || /^\d{4}-\d\d-\d\d/.test(value) || value.includes(WORD)) return value;
  return TITLES.has(key) ? `${value} ${WORD} ${BRANCH}` : `${value} ${PATH} ${LINK} ${WORD}`;
}

// ---------- The settings ----------

const PROJECTS = {
  loja: ['Loja virtual de roupas, calçados e acessórios para o interior', 'Loja de roupas.'],
  atendimento: ['AtendimentoAoClienteIntegradoComMarketplaces', `O nome interno é ${WORD}.`],
  manual: ['Manual do cliente', `Ajuda ao cliente em ${LINK}`],
  campo: ['Notas de campo', 'Caderno de visitas.'],
  parado: ['CadastroDeFornecedoresDeEmbalagensReciclaveisPorRegiao', 'Nada em andamento: só em "Mais".'],  // set aside (src/standing.mjs): its things in each screen's folded "Archived" section, with a long reason
  arquivo: ['ArquivoDeCampanhasDePromocaoDasLojasDoInteriorEncerradas', 'Hibernado.'],
};
const ASIDE = { arquivo: { state: 'hibernated', since: '2026-11-20T12:00:00.000Z', reason: `Pausado até a próxima temporada ${WORD}`, by: 'owner' } };
const AUDIENCE = { loja: 'https://example.com/loja', atendimento: 'https://example.com/atendimento-ao-cliente-integrado-com-marketplaces/central-de-ajuda' };
export function wideConfig(clones, data) {
  return {
    projects: Object.fromEntries(Object.entries(PROJECTS).map(([id, [name, about]]) => [id, {
      name, about, repository: `https://example.com/equipe-de-desenvolvimento/${id}-repositorio-principal-da-aplicacao.git`, main_branch: 'main',
      local_clone: path.join(clones, id), deliveries: { folders: ['estudos'] }, prompt_block: 'Loja virtual',
      ...(ASIDE[id] ? { standing: ASIDE[id] } : {}),
      // the audience of two of them (made-up endpoints, never fetched): the shop's, and the service's with long names
      ...(AUDIENCE[id] ? { audience: { url: `https://example.com/${id}/api/estatisticas`, token: 'a'.repeat(64), site: AUDIENCE[id] } } : {}),
    }])),
    missions: {
      conferencia: { name: `Conferência diária ${WORD}`, project: 'loja', description: SAID, steps: [{ agent: 'generalist', part: SAID }, { agent: 'writer', part: COMMAND }], review: { agent: 'manager', part: SAID }, schedule: { days: [], time: '09:00' }, level: 2 },
      boletim: { name: `Boletim das campanhas ${WORD}`, project: 'arquivo', description: SAID, steps: [{ agent: 'writer', part: SAID }], schedule: { days: ['mon'], time: '08:00' }, level: 1, suspended: { at: '2026-11-20T12:00:00.000Z', by: 'owner', reason: ASIDE.arquivo.reason, cause: 'project' } },
    },
    // a section whose name is one long word (the setting keeps 60 characters), one project with a tab and one in More
    project_sections: [{ id: 'campo', name: WORD, projects: ['campo', 'parado', 'arquivo'] }],
    default_account: 'principal',
    accounts: [{ id: 'principal', name: 'Conta principal da equipe de desenvolvimento' }, { id: 'reserva', name: WORD, config_dir: path.join(data, 'homes', '.claude-reserva') }],
    prompt_builder: { file: path.join(data, 'montador.md') },
    // two live session profiles of the shop's own, one with a long word (its automatic Codex profile is the third):
    // the Live tab's New session is a menu naming each one
    sessions: {
      'loja-checkout': { name: `Loja: checkout ${WORD} (Claude Code)`, tool: 'claude', project: 'loja', prompt_blocks: ['Loja virtual'], model: 'claude-sonnet-5-5' },
      'loja-textos': { name: 'Loja: textos do site', tool: 'claude', project: 'loja', prompt_blocks: ['Loja virtual', 'Começar'] },
    },
  };
}
const BUILDER = [
  '# AMBIENTES', '// seleção: uma', '// rótulo: Ambiente', '## Casa', 'Na casa.', `## ${WORD}`, SAID,
  '# PROJETOS', '// seleção: uma', '// rótulo: Projeto', '## Loja virtual', SAID, `## Projeto com um nome bem comprido, ${WORD}`, SAID,
  '# MÓDULOS', '// seleção: várias', '## Começar', SAID, `## ${WORD}Dois`, `${PATH}\n${LINK}`, '## Conferir o endereço e o caminho completos do arquivo antes de publicar', COMMAND,
  '# COMBINAÇÕES PRONTAS', '// seleção: combinações', '', `Loja em casa ${WORD} = Loja virtual + Casa + Começar`,
].join('\n');

/** What exists before the server starts. */
export function seedWide(data, clones) {
  write(path.join(data, 'montador.md'), BUILDER);
  const file = (project, rel, text) => write(path.join(clones, project, ...rel.split('/')), text);
  for (const id of Object.keys(PROJECTS)) file(id, 'LEIAME.md', `# ${id}\n`);
  file('loja', `estudos/${FILE}`, `# Estudo ${WORD}\n\n${REPORT}\n\nLinha de código:\n\n    ${CODE}\n`);
  file('loja', 'estudos/calculo-de-frete-por-regiao-com-desconto-progressivo.csv', [COLUMNS.join(';'), ...['2026-01-08', '2026-02-11', '2026-03-09', '2026-04-20'].map((d, i) => [`Fornecedor ${WORD}`, 420 + i * 9, d, 35 + i, 2000, '30 dias', 'vendas@example.com', SAID].join(';'))].join('\n'));
  file('loja', 'estudos/vendas-por-mes.csv', 'Data;Descrição;Tipo;Valor\n08/01/2026;Frete renegociado com a transportadora;Economia;R$ 380,00\n15/02/2026;Venda no atacado para a feira de agosto;Ganho;R$ 2.450,00\n04/03/2026;Embalagem mais barata;Economia;R$ 215,50\n19/04/2026;Cupom de primeira compra;Ganho;R$ 1.120,00\n');
  file('loja', 'estudos/CalculadoraDeFretePorRegiaoComDescontoProgressivo.js', `${CODE}\n${CODE}\n// ${LINK}\n`);
  file('loja', 'aplicacao/componentes/checkout/frete/subpasta-com-um-nome-bem-comprido-para-conferir/LEIAME.md', '# Frete\n');
  write(path.join(data, 'manager', 'conversation.json'), [
    { who: 'you', text: `Veja ${LINK} e o arquivo ${PATH}\n${WORD}`, at: ago(50) },
    { who: 'manager', text: REPORT, at: ago(49) },
    { who: 'system', text: SAID, at: ago(30) },
    { who: 'manager', text: `${SAID}\n\n${TABLE}`, at: ago(29) },
    // a reply to the report, its quote a word with no break, a link and a path (ui/reply.js)
    { who: 'you', text: WORD, at: ago(28), replyTo: { id: `at:${ago(49)}`, who: `Chiefmate ${WORD}`, excerpt: QUOTED, from: 'other' } },
  ]);
  const session = (id, record, history, log = []) => {
    write(path.join(data, 'sessions', `${id}.json`), { id, tool: 'claude', mode: 'app', status: 'open', created: ago(40), started: ago(40), turns: 2, toolSession: '00000000-0000-4000-8000-000000000003', lastTurn: { at: ago(3) }, ...record });
    write(path.join(data, 'sessions', `${id}.jsonl`), [...history, ...log].map(h => JSON.stringify(h)).join('\n') + '\n');
  };
  const spoken = [
    { at: ago(38), kind: 'owner', text: `Rode ${COMMAND}\n${LINK}`, first: true },
    { at: ago(37), kind: 'action', text: `Bash: ${COMMAND}` },
    { at: ago(37), kind: 'action', text: `Read: ${PATH}`, failed: true },
    { at: ago(36), kind: 'note', text: SAID },
    { at: ago(35), kind: 'say', text: REPORT },
    { at: ago(34), kind: 'owner', text: WORD, replyTo: { id: 'h1', who: `Claude Code ${WORD}`, excerpt: QUOTED, from: 'recipient' } },
    { at: ago(33), kind: 'permission', text: `Bash(${COMMAND})`, status: 'allowed' },
    // members of the crew consulted (src/consult.mjs): answered at length, failed, and still going on
    { at: ago(32), kind: 'consult', consult: 'c1', agent: 'writer', name: `Teresa ${WORD}`, specialty: SAID, question: `${SAID} ${COMMAND}`, by: 'agent', status: 'done', answer: REPORT },
    { at: ago(31), kind: 'consult', consult: 'c2', agent: 'designer', name: WORD, specialty: WORD, question: LINK, by: 'owner', status: 'failed', error: SAID },
    { at: ago(1), kind: 'consult', consult: 'c3', agent: 'designer', name: WORD, specialty: SAID, question: WORD, by: 'owner', status: 'running' },
  ];
  session('loja-frete', {
    name: `Pesquisa de frete ${WORD}`, project: 'loja', cwd: path.join(clones, 'loja'), branch: BRANCH,
    queue: [{ id: 'q1', at: ago(2), text: SAID, replyTo: { id: 'h1', who: 'Claude Code', excerpt: QUOTED, from: 'recipient' } }, { id: 'q2', at: ago(1), text: COMMAND }],
    requests: [{ id: 'r1', kind: 'permission', tool: 'Bash', rule: `Bash(${COMMAND}:*)`, what: COMMAND, status: 'open', at: ago(2), explain: { summary: SAID, where: PATH, change: SAID, undo: SAID, risk: SAID, why: SAID, command: COMMAND } },
      { id: 'r2', kind: 'question', what: SAID, options: [WORD, `Usar ${LINK}`], recommend: WORD, why: SAID, status: 'open', at: ago(1) }],
  }, spoken);
  session('pesquisa-solta', { name: 'PesquisaDeEmbalagensReciclaveisComPrazoDeEntrega', cwd: 'D:/pesquisa/embalagens-reciclaveis/fornecedores-por-regiao' }, spoken);
  session('loja-encarregado', { name: 'Encarregado', project: 'loja', charge: true }, spoken);
  session('encerrada', { name: `Antiga ${WORD}`, project: 'loja', status: 'ended', ended: ago(300), cwd: path.join(clones, 'loja') }, spoken);

  const item = (id, project, status, extra = {}) => ({ id, project, title: `${WORD} item ${id}`, description: `${SAID}\n\n\`${COMMAND}\``, priority: ['high', 'medium', 'low'][id % 3], status, agent: 'generalist', created: ago(300 + id), updated: ago(40), ...extra });
  write(path.join(data, 'plan.json'), { next: 20, items: [
    item(1, 'loja', 'triaged', { matter: 'Orders', level: 2, recommend: 'now', recommend_note: SAID, triaged_at: ago(40), risk: SAID }), item(2, 'atendimento', 'triaged', { level: 1, recommend: 'later', recommend_note: LINK, triaged_at: ago(40) }),
    item(3, 'loja', 'proposed'), item(4, 'loja', 'todo'), item(5, 'manual', 'todo', { due: ahead(40).slice(0, 10) }), item(6, 'loja', 'future'), item(7, 'loja', 'in_progress'), item(8, 'loja', 'waiting_owner', { note: SAID }),
    item(9, 'loja', 'done', { closed: ago(100), result: SAID }), item(10, 'campo', 'discarded', { reason: SAID }), item(11, 'parado', 'waiting_owner'), item(12, 'arquivo', 'triaged', { level: 2, recommend: 'later', recommend_note: LINK, triaged_at: ago(40) }),
  ] });
  write(path.join(data, 'radar.json'), { next: 4, ideas: [1, 2, 3].map(id => ({
    id, title: id === 1 ? WORD : `Ideia ${id} ${LINK}`, summary: SAID, problem: SAID, audience: SAID, fundamentals: { market: SAID, competitors: [{ name: WORD, url: LINK }, { name: 'Outro', url: LINK }], trend: SAID, revenue: SAID, advantage: SAID, risks: SAID },
    scores: { potential: 8, effort: 4, risk: 3 }, sources: [LINK, `${LINK}&b=2`], series: [2023, 2024, 2025, 2026].map(y => ({ label: String(y), value: y - 2000 })), status: id === 3 ? 'studying' : 'new', created: ago(400), updated: ago(300), by: 'generalist', ...(id === 3 ? { plan: 1 } : {}),
  })) });
  write(path.join(data, 'manager', 'questions.json'), [
    { id: 1, question: `Qual endereço usar? ${LINK}`, context: `${SAID}\n\n${TABLE}`, options: [WORD, `Usar ${PATH}`, 'Nenhum'], recommend: WORD, project: 'loja', level: 2, at: ago(60), status: 'open' },
    { id: 2, question: SAID, context: COMMAND, options: [], recommend: '', project: null, level: 3, at: ago(50), status: 'open' },
  ]);
  write(path.join(data, 'manager', 'owner-requests.json'), [
    { id: 1, project: 'loja', session: 'loja-encarregado', member: 'lead', memberName: 'Encarregado', asked: SAID, plan: `${SAID} ${COMMAND}`, size: 'M', risk: 'medium', urgency: true, status: 'owner', at: ago(20), note: SAID },
    { id: 2, project: 'loja', session: 'loja-encarregado', member: 'lead', memberName: 'Encarregado', asked: SAID, plan: WORD, size: 'S', risk: 'low', status: 'rejected', at: ago(120), note: LINK },
  ]);
  write(path.join(data, 'manager', 'decision-log.json'), [1, 2, 3].map(n => ({ id: `d${n}`, at: ago(n * 60), kind: 'plan', ref: '4', label: WORD, title: `${WORD} ${PATH}`, from: 'triaged', to: 'approved', by: 'owner', via: 'app', answer: SAID, final: true })));
  write(path.join(data, 'projects', 'loja', 'memory.md'), `- ${SAID}\n- ${COMMAND}\n- ${WORD}\n`);
  write(path.join(data, 'projects', 'loja', 'inbox.json'), [{ id: 1, kind: 'message', text: SAID, at: ago(30), status: 'open', sender: null, run: null, step: 1, agent: 'designer' }]);
  for (const a of ['generalist', 'designer', 'writer']) write(path.join(data, 'agents', a, 'memory', 'loja.md'), `- ${SAID}\n- ${COMMAND}\n`);
  write(path.join(data, 'project-expenses', '11111111-1111-4111-8111-111111111111.json'), { id: '11111111-1111-4111-8111-111111111111', project: 'loja', name: WORD, currency: 'BRL', minor: 1234567890, frequency: 'monthly', due: ahead(200).slice(0, 10), by: 'owner', created: ago(900) });
  const usage = (five, week) => ({ five_hour: { used: five, resets: ahead(3), status: 'allowed' }, seven_day: { used: week, resets: ahead(90), status: 'allowed' }, updated: ago(3) });
  write(path.join(data, 'usage.json'), usage(0.18, 0.71));
  write(path.join(data, 'accounts', 'reserva', 'usage.json'), usage(0.42, 0.37));
  write(path.join(data, 'deliveries.json'), { runs: { '2026-12-02-1010-generalist': { at: ago(150), candidates: [
    { file: `estudos/${FILE}`, status: 'A', kind: 'markdown' }, { file: 'estudos/calculo-de-frete-por-regiao-com-desconto-progressivo.csv', status: 'A', kind: 'table' }, { file: 'estudos/vendas-por-mes.csv', status: 'A', kind: 'table' },
  ] } }, read: {} });
  write(path.join(data, 'defects.json'), [{ id: 1, text: SAID, status: 'open', first: ago(90), last: ago(80), count: 2, at: ago(90), reporters: [{ at: ago(90), agent: 'designer', project: 'loja' }] }]);
  write(path.join(data, 'effort-history.jsonl'), `${JSON.stringify({ at: ago(80), what: 'member', id: 'designer', from: 'high', to: 'medium', by: 'manager', reason: SAID })}\n`);
  seedWideAudience(data);
}

/**
 * The service's audience (the shop's comes from seed.mjs): large numbers, long section, page, source and newsletter
 * names, links with no break, and its last read failed after a good one a day ago (the panel's widest state).
 */
function seedWideAudience(data, at = Date.now()) {
  const dir = path.join(data, 'audience');
  const iso = ms => new Date(ms).toISOString();
  const long = p => `/atendimento-ao-cliente/perguntas-frequentes-sobre-trocas-e-devolucoes${p === '/' ? '' : p}`;
  for (let n = 29; n >= 1; n--) {
    const a = sampleAudienceAnswer({ today: iso(at - n * 86_400_000).slice(0, 10), base: 2600, seed: 3, trend: 0.04 });
    a.secoes = a.secoes.map(s => ({ ...s, nome: `${s.nome} ${WORD}` }));
    for (const list of [a.paginas, a.entradas]) for (const r of list) r.caminho = long(r.caminho);
    a.saidas.lista = [LINK, ...a.saidas.lista];
    a.origens.lista = a.origens.lista.map((o, i) => (i === 3 ? { ...o, origem: 'comunidade-de-lojistas-do-interior-que-vendem-em-marketplaces.example.com' } : o));
    a.newsletter.porOrigem = a.newsletter.porOrigem.map(o => ({ ...o, nome: `${o.nome} ${WORD}` }));
    keepAnswer('atendimento', normalizeAudience(a), { dir, at: iso(at - n * 86_400_000) });
  }
  writeStatus('atendimento', { at: iso(at - 15 * 60_000), ok: false, error: 'http_503', okAt: iso(at - 86_400_000), failures: 5, next: iso(at + 60 * 60_000) }, { dir });
}

/** The runs, written after the server started (one marked as running at the start would go back to the queue). */
export function seedWideRuns(data) {
  const runs = path.join(data, 'runs');
  const run = (id, project, agent, title, status, extra = {}) => write(path.join(runs, `${id}.json`), {
    id, kind: 'task', project, title, summary: SAID, instruction: `${SAID}\n\n${COMMAND}`, created: ago(40), status, origin: 'app', branch: `${BRANCH}-${id}`,
    steps: [{ agent, status: status === 'running' ? 'running' : 'pending', instruction: SAID, ...(status === 'running' ? { started: ago(18) } : {}) }, { agent: 'writer', status: 'pending', instruction: SAID }], requests: [], talk: [], note: SAID, ...extra,
  });
  const going = '2026-12-03-0905-designer';
  const other = '2026-12-03-0915-generalist';
  const ask = { id: 'frete01', step: 1, agent: 'designer', what: `${SAID}\n\n${COMMAND}`, url: LINK, wait: true, check: null, status: 'open', at: ago(6) };
  const choose = { id: 'email01', step: 1, agent: 'generalist', what: `Qual uso? ${LINK}`, url: null, wait: true, check: null, status: 'open', at: ago(3), options: [WORD, `Usar o endereço ${LINK}`, 'Nenhum dos dois'], recommend: WORD, why: SAID };
  const talk = (q, agent) => [{ id: `t-${q.id}-1`, at: ago(20), who: 'agent', kind: 'answer', step: 1, agent, text: REPORT }, { id: `t-${q.id}-2`, at: q.at, who: 'agent', kind: 'request', step: 1, agent, text: q.what, request: q.id }, { id: `t-${q.id}-3`, at: ago(2), who: 'owner', step: 1, text: SAID, status: 'delivered' }];
  const running = (id, project, agent, title, q) => run(id, project, agent, title, 'running', { started: ago(28), requests: [q], talk: talk(q, agent) });
  running(going, 'loja', 'designer', `Frete no checkout ${WORD}`, ask);
  running(other, 'atendimento', 'generalist', 'E-mails de confirmação de pedido', choose);
  const queued = (n, project, extra = {}) => run(`2026-12-03-09${20 + n}-writer`, project, 'writer', `Texto ${n} ${WORD}`, 'queued', { notBefore: ahead(3 + n), ...extra });
  queued(1, 'loja', { hold: { by: 'owner', at: ago(9), reason: SAID } });
  queued(2, 'manual');
  queued(3, 'campo', { due: ahead(30) });
  const outcome = { summary: SAID, done: [SAID, WORD, LINK], changes: SAID, you: LINK, needs: SAID };
  const step = (agent, status, extra = {}) => ({ agent, status, instruction: SAID, started: ago(200), ended: ago(150), durationMs: 3e6, turns: 40, model: 'claude-opus-5-5', ...extra });
  const done = '2026-12-02-1010-generalist';
  run(done, 'loja', 'generalist', `Registro de ganhos ${WORD}`, 'done', {
    started: ago(DAY), ended: ago(150), result: SAID, delivered: true, pullRequest: LINK,
    steps: [step('generalist', 'done', { report: REPORT }), step('designer', 'done', { report: `### O que foi feito\n- ${SAID}\n- ${WORD}\n\n### O que muda para você\n${SAID}\n\n### Precisa de você?\nSim: ${LINK}\n\n### Relatório completo\n${REPORT}`, outcome })],
    review: { agent: 'manager', status: 'done', report: REPORT, instruction: SAID, started: ago(160), ended: ago(150) }, outcome,
    checks: [{ command: COMMAND, ok: true }, { command: `npm run ${WORD}`, ok: false }],
    requests: [{ ...ask, status: 'done', answer: SAID }], speech: [{ id: 's1', at: ago(170), step: 1, agent: 'generalist', by: 'agent', text: SAID, state: 'shown' }],
  });
  run('2026-12-02-0900-writer', 'manual', 'writer', `Falhou ${WORD}`, 'failed', { started: ago(DAY), ended: ago(DAY - 20), result: PATH, error: SAID, steps: [step('writer', 'failed', { error: `${COMMAND}\n${PATH}` })] });
  const say = text => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
  const tool = (name, input) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
  const feed = [say(SAID), tool('Read', { file_path: PATH }), tool('Grep', { pattern: WORD }), say(REPORT), tool('Bash', { command: COMMAND }), tool('WebFetch', { url: LINK })];
  for (const [id, n, agent] of [[going, '01', 'designer'], [other, '01', 'generalist'], [done, '01', 'generalist'], [done, '02', 'designer']]) write(path.join(runs, id, `${n}-${agent}.jsonl`), feed.join('\n') + '\n');
  return { going, other, done };
}

/** The parts of the state only a working computer has, made up: the two runs at work, the computer's use, the browsers. */
export function wideState(state, runs, read) {
  for (const id of [runs.going, runs.other]) {
    if ((state.running ?? []).some(r => r.id === id)) continue;
    const run = read(id);
    state.running = [...(state.running ?? []), {
      ...run, step: 1, agent: run.steps[0].agent, stepStarted: run.started, context: { used: 120_000, size: 200_000 }, talking: false, doing: `Bash: ${COMMAND}`,
      actions: [{ at: ago(3), text: `Bash: ${COMMAND}` }, { at: ago(2), text: `Read: ${PATH}` }, { at: ago(1), text: SAID }], pastLimits: null,
      speech: { now: { at: ago(1), step: 1, agent: run.steps[0].agent, by: 'agent', text: SAID.slice(0, 160), state: 'working' }, lines: [{ at: ago(4), step: 1, agent: run.steps[0].agent, by: 'agent', text: SAID.slice(0, 160), state: 'waiting' }] },
    }];
  }
  const proc = { name: 'node-servidor-de-desenvolvimento-da-loja-virtual.exe', pid: 4242, ram: 812e6, command: COMMAND, crew: true, dev: false, guarded: false };
  for (const p of state.computer?.projects ?? []) Object.assign(p, { processes: [proc, { ...proc, pid: 4243, crew: false, name: WORD, command: PATH }], ram: 1.6e9, count: 2 });
  for (const s of state.sessions?.open ?? []) if (s.id === 'loja-frete') Object.assign(s, { phase: 'working', turn: { since: ago(2), last: { text: `Bash: ${COMMAND}` } } });
  return state;
}
