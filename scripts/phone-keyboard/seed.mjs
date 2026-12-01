// Made-up data for the phone check: three projects, two calls from the crew (a request to act and a question with
// options), a run's live feed, a live session and a conversation with the manager; and, for the accounts scene, four
// made-up Claude accounts with their sign-ins, switches and runs past the limits; and, for the images scene, a drawn
// screen print in the conversations. Nothing of the owner's.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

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
  projects: {
    loja: { name: 'Loja virtual', repository: 'https://example.com/loja.git', main_branch: 'main', about: 'Loja de roupas.', ...(scene === 'accounts' ? { account: 'team' } : {}) },
    blog: { name: 'Blog de receitas', repository: 'https://example.com/blog.git', main_branch: 'main', about: 'Receitas da semana.', ...(scene === 'accounts' ? { account: 'max' } : {}) },
    manual: { name: 'Manual do cliente', repository: 'https://example.com/manual.git', main_branch: 'main', about: 'Ajuda ao cliente.', ...(scene === 'accounts' ? { account: 'consultoria' } : {}) },
  },
  missions: [],
  limits: {},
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
