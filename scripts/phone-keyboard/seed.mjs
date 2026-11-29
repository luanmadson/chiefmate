// Made-up data for the phone check: three projects, two calls from the crew (a request to act and a question with
// options), a run's live feed, a live session and a conversation with the manager. Nothing of the owner's.
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const write = (file, data) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
};
const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString();

/** A call much longer than usual (defect: the app showed only its first 500 characters, flattened). */
export const LONG_CALL = `Preciso que você confirme três coisas no painel da transportadora antes de eu publicar o frete no checkout.

1. Regiões com frete grátis: hoje o código dá frete grátis para todo o Brasil, mas a proposta comercial que está na pasta do projeto fala só em Sul e Sudeste. Confirme quais estados entram.

2. Valor fixo para as outras regiões: a tabela antiga tinha R$ 19,90, mas o contrato novo menciona R$ 24,90 a partir de dezembro. Diga qual valor vale para os pedidos feitos a partir de hoje.

3. Prazo de entrega: o painel mostra dois prazos (5 e 8 dias úteis) para o Nordeste. Preciso saber qual mostrar na página do produto, ou se mostro os dois com a explicação de cada um.

Se for mais fácil, cole aqui o texto da tela de condições do painel e eu ajusto o checkout a partir dele. Enquanto isso, sigo com os testes do cálculo e deixo o frete grátis desligado no ambiente de teste, para ninguém ver um valor errado.`;

/** The settings of the temporary Chiefmate: made-up owner and projects, the interface in Brazilian Portuguese. */
export const config = port => ({
  owner: 'Ana',
  language: 'pt-BR',
  port,
  default_model: 'claude-opus-5-5',
  projects: {
    loja: { name: 'Loja virtual', repository: 'https://example.com/loja.git', main_branch: 'main', about: 'Loja de roupas.' },
    blog: { name: 'Blog de receitas', repository: 'https://example.com/blog.git', main_branch: 'main', about: 'Receitas da semana.' },
    manual: { name: 'Manual do cliente', repository: 'https://example.com/manual.git', main_branch: 'main', about: 'Ajuda ao cliente.' },
  },
  missions: [],
  limits: {},
});

/** What exists before the server starts: the manager's conversation and the live sessions. */
export function seedBase(data) {
  // The temporary owner's key, made now so the stand-in can carry it from the first command (src/owner.mjs).
  write(path.join(data, 'security', 'owner-key'), `${randomBytes(32).toString('base64url')}
`);
  write(path.join(data, 'manager', 'conversation.json'), [
    { who: 'you', text: 'Bom dia! Como estão os projetos hoje?', at: ago(50) },
    { who: 'manager', text: 'Bom dia, Ana. Três frentes andando:\n\n- **Loja virtual:** o Designer está ligando o frete no checkout e precisa de você para uma informação da transportadora.\n- **Blog de receitas:** o Faz-tudo pergunta qual serviço usar nos e-mails de pedido.\n- **Manual do cliente:** revisão das páginas de troca, sem pendências.', at: ago(49) },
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
  session('loja-encarregado', { name: 'Encarregado da Loja virtual', project: 'loja', charge: true }, [
    { at: ago(35), kind: 'owner', text: 'Como está a fila da loja?', first: true },
    { at: ago(34), kind: 'say', text: 'Uma tarefa em andamento (frete no checkout) e duas na fila: fotos da coleção nova e o cupom de primeira compra.' },
  ]);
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
  ];
  for (const id of [loja, blog]) write(path.join(runs, id, `01-${id === loja ? 'designer' : 'generalist'}.jsonl`), feed(id === loja ? 'loja' : 'blog').join('\n') + '\n');
  return { loja, blog, freight, mail };
}
