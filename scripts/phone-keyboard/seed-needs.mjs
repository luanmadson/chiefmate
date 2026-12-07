// The "needs-*" scenes: the Needs you section with made-up matters of every kind and in every state. Nothing of the
// owner's. A scene is the parts it shows (SCENES), each a function here. The four kinds the owner decides (a question,
// a proposal, a delivery and a pull request, an action to do) each carry attachments (src/cardlinks.mjs: an address, a
// report, a board item, a file the viewer can't open, shown as text with why) and a recommendation with its reason.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const write = (file, data) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2));
};
const HOUR = 60;
const DAY = 24 * HOUR;
const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString();

const SETS = {
  few: ['delivery', 'question', 'proposal'],
  each: ['calls', 'permission', 'paused', 'todo', 'push', 'delivery', 'sessionPr', 'question', 'proposal', 'left', 'managers', 'board', 'third'],
  states: ['checksFailed', 'moved', 'conflict', 'mergeFailed', 'runFailed', 'edited'],
  many: ['calls', 'permission', 'paused', 'reader', 'todo', 'push', 'delivery', 'sessionPr', 'checksFailed', 'moved', 'conflict', 'mergeFailed', 'question', 'edited', 'proposal', 'proposals', 'left', 'managers', 'board', 'third'],
  // work someone else reviews ("merge_by_owner": false) beside one delivery of the owner's: its own fold, never counted
  third: ['delivery', 'third'],
  empty: [],
};
SETS.long = SETS.many; // its texts made long on the way (stretch in seed-wide.mjs)
/** The parts of a scene ("needs-each"), or null for a scene that is not one of these. */
export const needsParts = scene => SETS[/^needs-(\w+)$/.exec(scene ?? '')?.[1]] ?? null;

const REPO = {
  shop: 'https://github.com/exemplo-ana/loja-virtual', blog: 'https://github.com/exemplo-ana/blog-de-receitas', manual: 'https://github.com/exemplo-ana/manual-do-cliente',
  club: 'https://github.com/clube-exemplo/portal-do-clube', guide: 'https://github.com/guia-exemplo/guia-aberto',
};
const PROJECTS = {
  shop: { name: 'Loja virtual', repository: REPO.shop, main_branch: 'main', about: 'Loja de roupas.' },
  blog: { name: 'Blog de receitas', repository: REPO.blog, main_branch: 'main', about: 'Receitas da semana.', main_push: 'card' },
  manual: { name: 'Manual do cliente', repository: REPO.manual, main_branch: 'main', about: 'Ajuda ao cliente.' },
};
// Projects whose work someone else reviews and merges: one names who reviews it, the other leaves it to GitHub.
const THEIRS = {
  club: { name: 'Portal do clube', repository: REPO.club, main_branch: 'main', about: 'Site do clube de leitura.', merge_by_owner: false, reviewer: 'Bia Souza' },
  guide: { name: 'Guia aberto', repository: REPO.guide, main_branch: 'main', about: 'Guia colaborativo de trilhas.', merge_by_owner: false },
};
export const needsConfig = parts => ({ projects: { ...PROJECTS, ...(parts.includes('third') ? THEIRS : {}) }, ...(parts.includes('reader') ? { usage_reader: { enabled: true } } : {}) });

/** What exists before the server starts: the pull requests read, the questions, the board, a push request, the session's request. */
export function seedNeeds(data, parts) {
  const on = name => parts.includes(name);
  // The pull requests of live sessions, as the last reading left them.
  const prs = {};
  const pr = (number, project, title, extra = {}) => {
    const repo = REPO[project].replace('https://github.com/', '').toLowerCase();
    prs[`${repo}#${number}`] = {
      repo, number, url: `${REPO[project]}/pull/${number}`, project, title, what: '', branch: `ajuste-${number}`, base: 'main', head: String(number).padStart(40, 'a'), files: 3, additions: 84, deletions: 12,
      checks: { total: 2, failed: 0, pending: 0 }, conflict: null, opened: ago(95), found: ago(90), status: 'open', failed: null, moved: null, session: null, note: null, ...extra,
    };
  };
  if (on('sessionPr')) pr(34, 'shop', 'Carrinho: o total soma o frete escolhido', { what: 'O total do carrinho passa a somar o frete que o cliente escolheu, antes de pagar.', session: { id: 'shop-carrinho', name: 'Carrinho da loja' }, note: { recommend: 'Aprovar: mudança pequena, testada na sessão.', level: 2, at: ago(80), head: String(34).padStart(40, 'a') } });
  if (on('checksFailed')) pr(35, 'shop', 'Cupom de primeira compra', { what: 'O cupom de boas-vindas passa a valer uma vez por cliente.', checks: { total: 3, failed: 1, pending: 0 }, opened: ago(5 * HOUR), files: 9, additions: 310, deletions: 45 });
  if (on('moved')) pr(12, 'blog', 'Receitas com foto maior no celular', { what: 'A foto da receita ocupa a largura da tela no celular.', moved: { at: ago(4) }, checks: { total: 2, failed: 0, pending: 2 }, opened: ago(3 * HOUR), session: { id: 'blog-fotos', name: 'Fotos do blog' } });
  if (on('conflict')) pr(36, 'shop', 'Filtro por tamanho na vitrine', { what: 'A vitrine ganha um filtro por tamanho.', conflict: { at: ago(50) }, opened: ago(DAY + 60) });
  if (on('mergeFailed')) pr(9, 'manual', 'Página de trocas reescrita', { what: 'A página de trocas em passos curtos.', failed: { at: ago(12), why: 'the base branch requires a review' }, opened: ago(7 * HOUR) });
  write(path.join(data, 'open-prs.json'), { prs, watched: {} });
  // What GitHub says of the pull requests someone else reviews (CHIEFMATE_PR_STATES, src/attention.mjs): one waiting,
  // one with changes asked, one approved, one merged and one closed there (these two settle by themselves).
  if (on('third')) {
    const review = (state, latest = [], requests = []) => ({ state, reviewDecision: '', reviewRequests: requests.map(login => ({ login })), latestReviews: latest.map(([login, s]) => ({ author: { login }, state: s })) });
    write(path.join(data, 'pr-states.json'), {
      [`${REPO.club}/pull/18`]: review('OPEN'),
      [`${REPO.guide}/pull/52`]: review('OPEN', [['carla-m', 'CHANGES_REQUESTED']]),
      [`${REPO.guide}/pull/53`]: review('OPEN'),
      [`${REPO.guide}/pull/54`]: review('OPEN', [['carla-m', 'APPROVED']]),
      [`${REPO.club}/pull/19`]: review('MERGED', [['bia-souza', 'APPROVED']]),
      [`${REPO.guide}/pull/50`]: review('CLOSED'),
    });
  }

  const ask = (id, project, question, extra = {}) => ({ id, question, context: '', options: ['Sim', 'Não'], recommend: null, project, level: 2, at: ago(3 * HOUR), status: 'open', answer: null, answered_at: null, rev: 1, ...extra });
  write(path.join(data, 'manager', 'questions.json'), [
    on('question') && ask(41, 'blog', 'Para os e-mails do blog, uso Resend ou SES?', {
      context: 'Os dois atendem ao volume atual. O Resend é mais simples de configurar; o SES custa menos a partir de 50 mil e-mails por mês.', options: ['Resend', 'SES', 'Nenhum dos dois'], recommend: 'Resend',
      why: 'Configura em uma tarde e o volume do blog está longe dos 50 mil e-mails.',
      effects: ['Os e-mails saem pelo Resend a partir de amanhã; custo zero até 3 mil por mês.', 'Dois dias de configuração; fica mais barato só acima de 50 mil por mês.', 'Os e-mails continuam como hoje, sem confirmação de inscrição.'],
      links: [{ kind: 'url', label: 'Comparação de preços', href: 'https://example.com/precos-de-email' }, { kind: 'report', label: 'Relatório da pesquisa', run: '2026-12-02-1400-generalist' }, { kind: 'file', label: 'Rascunho do e-mail', path: 'emails/rascunho-boas-vindas.md' }],
    }),
    on('edited') && ask(42, 'shop', 'Frete grátis a partir de que valor?', { options: ['R$ 199', 'R$ 249', 'Não ter'], recommend: 'R$ 249', at: ago(DAY + 5 * HOUR), rev: 3, changes: [{ at: ago(6 * HOUR), what: 'recommend', from: 'R$ 199', to: 'R$ 249' }, { at: ago(5 * HOUR), what: 'options', from: ['R$ 199', 'R$ 299', 'Não ter'], to: ['R$ 199', 'R$ 249', 'Não ter'] }] }),
    on('todo') && ask(43, 'manual', 'Assine o contrato novo da transportadora no site dela.', {
      todo: true, options: ['Fiz isso'], context: 'O acesso chega por e-mail em seu nome. Sem a assinatura, a tabela de preços nova não vale.', at: ago(2 * HOUR),
      links: [{ kind: 'url', label: 'Site da transportadora', href: 'https://example.com/transportadora/contrato' }, { kind: 'item', label: '', item: 11 }],
    }),
    on('left') && ask(44, 'manual', 'Publicar o manual em PDF também?', { at: ago(2 * DAY) }),
  ].filter(Boolean));

  const item = (id, project, title, status, extra = {}) => ({ id, project, title, description: title, priority: 'medium', status, agent: 'generalist', created: ago(3 * DAY), updated: ago(90), ...extra });
  write(path.join(data, 'plan.json'), {
    next: 30,
    items: [
      on('proposal') && item(7, 'blog', 'Busca por ingrediente', 'triaged', { description: 'Uma caixa de busca no topo: o leitor digita o que tem em casa e vê as receitas.', level: 2, recommend: 'now', recommend_note: 'é o pedido mais comum dos leitores', recommend_risk: 'A busca pode ficar lenta com muitas receitas.', triaged_at: ago(DAY), proposed_by: 'promoter', proposed_run: '2026-12-01-1000-promoter' }),
      on('proposals') && item(8, 'shop', 'Aviso quando um produto volta ao estoque', 'triaged', { level: 2, recommend: 'later', recommend_note: 'depois da liquidação', triaged_at: ago(2 * DAY) }),
      on('proposals') && item(9, 'manual', 'Vídeo curto de como trocar um produto', 'triaged', { level: 2, recommend: 'discard', recommend_note: 'o texto já resolve', triaged_at: ago(4 * DAY) }),
      on('managers') && item(10, 'manual', 'Corrigir dois links quebrados', 'triaged', { level: 1, recommend: 'now', triaged_at: ago(40) }),
      on('board') && item(11, 'shop', 'Mandar o arquivo do logotipo novo', 'waiting_owner', { agent: null }),
    ].filter(Boolean),
  });

  if (on('permission')) {
    const id = 'shop-carrinho';
    write(path.join(data, 'sessions', `${id}.json`), {
      id, name: 'Carrinho da loja', project: 'shop', cwd: 'D:/loja', tool: 'claude', mode: 'app', status: 'open', created: ago(120), started: ago(120), turns: 1, toolSession: '00000000-0000-4000-8000-000000000002', lastTurn: { at: ago(3) },
      requests: [{ id: 'perm1', kind: 'permission', tool: 'Bash', rule: 'Bash(npm install:*)', what: 'npm install frete-calculo', status: 'open', at: ago(3), explain: { summary: 'Quer instalar um pacote que calcula o frete.', where: 'Na pasta do projeto Loja virtual', change: 'Acrescenta um pacote ao projeto', undo: 'Sim, desinstalando o pacote', risk: 'medium', why: 'O cálculo novo depende dele.', command: 'npm install frete-calculo' } }],
    });
    write(path.join(data, 'sessions', `${id}.jsonl`), `${JSON.stringify({ at: ago(110), kind: 'owner', text: 'Some o frete no carrinho.', first: true })}\n`);
  }
}

/** The runs, written after the server started. */
export function seedNeedsRuns(data, parts) {
  const on = name => parts.includes(name);
  const run = (id, project, agent, title, status, extra = {}) => write(path.join(data, 'runs', `${id}.json`), {
    id, kind: 'task', project, title, summary: title, created: ago(6 * HOUR), started: ago(5 * HOUR), status, origin: 'app', branch: `chiefmate/${id}`,
    steps: [{ agent, status: status === 'running' ? 'running' : 'done', instruction: title, started: ago(40) }], requests: [], talk: [], ...extra,
  });
  const done = (id, project, agent, title, number, extra = {}) => {
    run(id, project, agent, title, 'done', { ended: ago(2 * HOUR), delivered: true, level: 2, pullRequest: `${REPO[project]}/pull/${number}`, checks: [{ command: 'npm test', ok: true }], outcome: { done: ['O frete aparece antes do pagamento', 'Testes do cálculo'], change: 'O cliente vê o frete antes de pagar.', needs: null }, ...extra });
    write(path.join(data, 'runs', id, 'pull-request.md'), `${title}\n\n## Manager's verdict\n\nLi as mudanças e testei o frete em três regiões.\n\nRecommendation: aprovar com ressalvas. O prazo do Nordeste ainda é estimado.\n`);
  };
  if (on('calls')) {
    const call = (id, project, agent, title, request) => run(id, project, agent, title, 'running', { requests: [request] });
    call('2026-12-03-0905-designer', 'shop', 'designer', 'Frete no checkout', { id: 'frete01', step: 1, agent: 'designer', what: 'Confirme no painel da transportadora para quais regiões vale o frete grátis e me diga o valor fixo para as outras.', url: 'https://example.com/painel', wait: true, check: null, status: 'open', at: ago(6) });
    call('2026-12-03-0840-generalist', 'blog', 'generalist', 'E-mails de confirmação', {
      id: 'email01', step: 1, agent: 'generalist', what: 'O assunto do e-mail leva o nome do leitor?', url: null, wait: true, check: null, status: 'open', at: ago(3), options: ['Leva', 'Não leva'], recommend: 'Leva', why: 'Mais gente abre o e-mail.',
      effects: ['"Ana, sua receita de domingo chegou"', '"Sua receita de domingo chegou"'],
      links: [{ kind: 'url', label: 'Modelo do e-mail', href: 'https://example.com/modelo-email' }, { kind: 'file', label: 'Texto do assunto', path: 'emails/assunto.md' }],
    });
  }
  if (on('paused')) run('2026-12-03-0700-writer', 'manual', 'writer', 'Perguntas frequentes de trocas', 'paused', { pausedAt: ago(70), note: 'A semana do plano está em 92%.', pause: { by: 'limit' } });
  if (on('delivery')) done('2026-12-03-0500-generalist', 'shop', 'generalist', 'Frete por região no checkout', 31);
  if (on('runFailed')) done('2026-12-02-0500-generalist', 'manual', 'generalist', 'Índice do manual com busca', 8, { mergeFailed: { at: ago(30), why: 'a conflict with main', conflict: true, base: 'main', by: 'owner', how: 'pr' }, conflict: { base: 'main', at: ago(30), files: ['docs/indice.md', 'docs/busca.js'] } });
  if (on('managers')) done('2026-12-03-0300-writer', 'manual', 'writer', 'Erros de digitação do manual', 7, { level: 1 });
  if (on('third')) {
    // Pull requests of the projects someone else reviews: an old run with no level and the old verdict ("Recommendation"),
    // the others with the opinion for the reviewer; two of them merged or closed on GitHub meanwhile.
    const theirs = (id, project, agent, title, number, ended, verdict, extra = {}) => {
      run(id, project, agent, title, 'done', { ended, delivered: true, pullRequest: `${REPO[project]}/pull/${number}`, checks: [{ command: 'npm test', ok: true }], outcome: { done: [title], change: 'Quem visita o site passa a ver isso assim que o merge for feito.', needs: null }, ...extra });
      write(path.join(data, 'runs', id, 'pull-request.md'), `${title}\n\n## Manager's verdict\n\n${verdict}\n`);
    };
    theirs('2026-11-25-0040-generalist', 'club', 'generalist', 'Agenda de encontros com lembrete por e-mail', 18, ago(9 * DAY), 'Li as mudanças e testei o lembrete com três datas.\n\nRecommendation: aprovar. O texto do e-mail segue o modelo do clube.');
    theirs('2026-12-03-1100-generalist', 'guide', 'generalist', 'Mapa das trilhas com altitude', 52, ago(2 * DAY), 'O mapa abre rápido no celular; a escala de altitude foi conferida em duas trilhas.\n\nOpinion: pronto, com ressalvas. A legenda ainda está só em português.', { level: 2 });
    theirs('2026-12-04-1500-designer', 'guide', 'designer', 'Página inicial com as trilhas da estação', 53, ago(20 * HOUR), 'As fotos têm texto alternativo e o contraste passa.\n\nOpinion: pronto para juntar.', { level: 2 });
    theirs('2026-12-02-0900-writer', 'guide', 'writer', 'Glossário de termos de trilha', 54, ago(3 * DAY), 'Os termos foram conferidos com o guia impresso.\n\nOpinion: pronto para juntar.', { level: 2 });
    theirs('2026-11-28-1000-generalist', 'club', 'generalist', 'Lista de livros do mês', 19, ago(6 * DAY), 'Opinion: pronto para juntar.');
    theirs('2026-11-27-1000-writer', 'guide', 'writer', 'Texto de boas-vindas antigo', 50, ago(7 * DAY), 'Opinion: não está pronto: repete a página inicial.');
  }
  if (on('push')) write(path.join(data, 'manager', 'pushes.json'), [{ id: 'push0001', status: 'open', repo: 'exemplo-ana/blog-de-receitas', branch: 'main', dir: 'D:/blog', remote: 'origin', src: 'main', commits: ['a1b2c3d Receita de domingo', 'b2c3d4e Foto da capa'], count: 2, files: ['receitas/domingo.md', 'img/capa.jpg'], fileCount: 2, migrations: [], migrationCount: 0, tip: 'a1b2c3d', command: 'node src/cli.mjs push "D:/blog" main', main: true, project: 'blog', at: ago(25) }]);
  return { needs: true };
}

/** The calls' runs at work: the made-up runs are no process of the temporary Chiefmate. */
export function needsState(state, data) {
  for (const id of ['2026-12-03-0905-designer', '2026-12-03-0840-generalist']) {
    if ((state.running ?? []).some(r => r.id === id)) continue;
    let run;
    try {
      run = JSON.parse(readFileSync(path.join(data, 'runs', `${id}.json`), 'utf8'));
    } catch {
      continue;
    }
    if (run.status === 'running') state.running = [...(state.running ?? []), { ...run, step: 1, agent: run.steps[0].agent, stepStarted: run.started, context: null, actions: [], talking: false, doing: null, pastLimits: null, speech: null }];
  }
}
