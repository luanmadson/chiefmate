// Made-up changes to the agents' instructions (data/instructions/history.jsonl), for the Instructions tab of
// Deliveries and the project's Context tab: the owner's, the manager's, an agent's, one made outside the app and one
// from a commit, with their reasons and origins. In the "wide" scene, lines with no break and long paths. Nothing of
// the owner's: the names, texts and numbers are invented.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString();
const HOUR = 60;
const DAY = 24 * HOUR;
const CONTEXT = 2; // lines kept around each change, as the server keeps them

/** The edit from one text to the other, line by line: [[" " | "-" | "+", text]] (the longest common lines kept, removed before added). */
function edit(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  const keep = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) keep[i][j] = a[i] === b[j] ? keep[i + 1][j + 1] + 1 : Math.max(keep[i + 1][j], keep[i][j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      ops.push([' ', a[i]]);
      i++;
      j++;
    } else if (i < a.length && (j === b.length || keep[i + 1][j] >= keep[i][j + 1])) ops.push(['-', a[i++]]);
    else ops.push(['+', b[j++]]);
  }
  return ops;
}

/** The regions of the edit, in the history's format: { hunks, added, removed }. */
function hunksOf(before, after) {
  const ops = edit(before, after);
  const at = [];
  let a = 1;
  let b = 1;
  for (const [op] of ops) {
    at.push([a, b]);
    if (op !== '+') a++;
    if (op !== '-') b++;
  }
  const ranges = [];
  ops.forEach(([op], i) => {
    if (op === ' ') return;
    const from = Math.max(0, i - CONTEXT);
    const to = Math.min(ops.length - 1, i + CONTEXT);
    const last = ranges.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else ranges.push([from, to]);
  });
  return {
    hunks: ranges.map(([from, to]) => ({ before: at[from][0], after: at[from][1], lines: ops.slice(from, to + 1) })),
    added: ops.filter(([op]) => op === '+').length,
    removed: ops.filter(([op]) => op === '-').length,
  };
}

const plural = (n, one, other) => `${n} ${n === 1 ? one : other}`;
function summaryOf(label, added, removed) {
  if (added && removed) return `${label}: ${plural(added, 'linha acrescentada', 'linhas acrescentadas')}, ${plural(removed, 'linha removida', 'linhas removidas')}`;
  if (added) return `${label}: ${plural(added, 'linha acrescentada', 'linhas acrescentadas')}`;
  return `${label}: ${plural(removed, 'linha removida', 'linhas removidas')}`;
}

const entry = ({ id, minutes, source, kind, scope, label, by, via, before, after, ...rest }) => {
  const diff = hunksOf(before, after);
  return {
    id, at: ago(minutes), scope, source, kind, label, by, via, ...rest,
    summary: summaryOf(label, diff.added, diff.removed), added: diff.added, removed: diff.removed,
    hash: createHash('sha256').update(after).digest('hex').slice(0, 16), hunks: diff.hunks,
  };
};

// ---------- The texts, before and after ----------

const SHOP_NOTES = [
  '# Loja virtual',
  '',
  'Loja de roupas com entrega para todo o país.',
  '',
  '## Frete',
  '- Frete grátis no Sul e no Sudeste para pedidos acima de R$ 299.',
  '- Fora do Sul e do Sudeste, valor fixo de R$ 19,90.',
  '- O prazo aparece na página do produto, em dias úteis.',
  '',
  '## Fotos',
  '- Fundo claro e liso, sem objetos de cena.',
  '- Três fotos por produto: frente, costas e detalhe do tecido.',
  '- Nome do arquivo com o código do produto.',
  '',
  '## Textos',
  '- Frases curtas, sem gíria.',
  '- Medidas em centímetros, com a tabela de cada marca.',
  '- Preço sempre com centavos.',
  '',
  '## Antes de publicar',
  '- Conferir o checkout no celular.',
  '- Rodar os testes do cálculo do frete.',
];
const shopNotesAfter = wide => SHOP_NOTES.flatMap(line => {
  if (line.startsWith('- Fora do Sul')) return ['- Fora do Sul e do Sudeste, valor fixo de R$ 24,90 a partir de dezembro, como no contrato novo da transportadora.', '- No Nordeste, mostrar o prazo de 8 dias úteis até a transportadora confirmar o de 5.'];
  if (line.startsWith('- Rodar os testes')) return [line, wide ? '- Conferir a tabela em https://example.com/painel/transportadora/regioes/frete-gratis?origem=curitiba&destino=porto-alegre&tabela=2026-12&pagina=condicoes-comerciais#prazo-de-entrega antes de mudar um valor.' : '- Conferir a tabela da transportadora antes de mudar um valor.'];
  return [line];
});

const MANUAL_NOTES = ['# Manual do cliente', '', 'Ajuda ao cliente: trocas, prazos e pagamentos.', '', '- Uma pergunta por página.', '- Resposta no primeiro parágrafo.'];
const manualNotesAfter = [...MANUAL_NOTES, '- No máximo cinco passos por resposta, cada um numa frase.', '- Sem termos internos da loja: o cliente não conhece "SKU" nem "pedido em trânsito".'];

const DESIGNER_BASE = [
  '---',
  'name: Designer',
  '---',
  '',
  'Você cuida da aparência e da clareza das telas.',
  '',
  '- Siga as cores, fontes e espaços que o projeto já usa.',
  '- Confira o contraste do texto.',
  '- Confira a tela no celular.',
  '- Mostre o antes e depois de toda mudança visual.',
];
const designerAfter = wide => DESIGNER_BASE.flatMap(line => (line.startsWith('- Confira a tela no celular')
  ? ['- Confira a tela no celular, sem rolagem para o lado: quebre linhas longas, endereços e nomes de arquivo.', ...(wide ? ['- Nomes como AtualizacaoAutomaticaDoCatalogoDeProdutosComSincronizacaoDoEstoqueEntreLojas também quebram.'] : [])]
  : [line]));

const WRITER_EXTRA = ['Escreva para quem compra, não para quem vende.', '', '- Títulos com até oito palavras.', '- Um exemplo por seção.'];
const writerAfter = [...WRITER_EXTRA.slice(0, 2), '- Títulos com até oito palavras, sem ponto final.', '- Um exemplo por seção, com números reais da loja.', '- Leia o texto em voz alta antes de entregar.'];

const LEAD_EXTRA = ['Divida o trabalho em tarefas pequenas.', '- Cada tarefa diz o que fica pronto.'];
const leadAfter = [...LEAD_EXTRA, '- Toda mudança visual pede antes e depois, no computador e no celular.'];

const DESIGNER_NOTES = ['Vitrine da loja:', '- Cartões de produto com foto, nome e preço.'];
const designerNotesAfter = ['Vitrine da loja:', '- Cartões de produto com foto, nome, preço e o selo de frete grátis quando valer.', '- O selo some quando o pedido não chega ao valor mínimo.'];

/** The entries' ids, fixed so the flows can open one by its address (#instructions/<id>). */
export const INSTRUCTION_IDS = { manual: '0a1b2c3d', designer: '1b2c3d4e', writer: '2c3d4e5f', shop: '3d4e5f60', notes: '4e5f6071', lead: '5f607182' };

/**
 * Writes the made-up history, oldest first, and the shop's log of changes made in its Context tab (what that tab
 * listed before the history). runs: the scene's runs ({ pr: the checkout's pull request run }), for the origins; wide:
 * the long lines of the "wide" scene. Every change is new for the owner except the owner's own and the oldest, read
 * already. Returns the ids (INSTRUCTION_IDS).
 */
export function seedInstructions(data, { runs = {}, wide = false } = {}) {
  const shop = wide ? 'Loja virtual de roupas, calçados e acessórios para o interior' : 'Loja virtual';
  const entries = [
    entry({
      id: INSTRUCTION_IDS.manual, minutes: 9 * DAY, source: 'projects.manual.notes', kind: 'notes', scope: { project: 'manual' }, label: 'Notas do projeto Manual do cliente',
      by: 'owner', via: 'app', reason: 'Clientes pediram respostas mais curtas.', before: MANUAL_NOTES.join('\n'), after: manualNotesAfter.join('\n'),
    }),
    entry({
      id: INSTRUCTION_IDS.designer, minutes: 4 * DAY, source: 'agents/designer.md', kind: 'base', scope: { agent: 'designer' }, label: 'Texto base de Designer',
      by: 'outside', via: 'git', inferred: true, before: DESIGNER_BASE.join('\n'), after: designerAfter(wide).join('\n'),
      git: { commit: '4f2c9a17e0b3', author: 'Bruno Lima', subject: 'Designer: no sideways scrolling on the phone', date: ago(4 * DAY + 30), pr: 228, mergedBy: 'Ana' },
    }),
    entry({
      id: INSTRUCTION_IDS.writer, minutes: 2 * DAY, source: 'crew.writer.extra_instructions', kind: 'extra', scope: { agent: 'writer' }, label: 'Instruções de Writer em todos os projetos',
      by: 'outside', via: 'file', inferred: true, before: WRITER_EXTRA.join('\n'), after: writerAfter.join('\n'),
    }),
    entry({
      id: INSTRUCTION_IDS.shop, minutes: 20 * HOUR, source: 'projects.loja.notes', kind: 'notes', scope: { project: 'loja' }, label: `Notas do projeto ${shop}`,
      by: 'manager', via: 'cli', reason: 'O contrato novo da transportadora mudou o frete fora do Sul e do Sudeste.',
      ref: { ...(runs.pr ? { run: runs.pr } : {}), pr: 31 }, before: SHOP_NOTES.join('\n'), after: shopNotesAfter(wide).join('\n'),
    }),
    entry({
      id: INSTRUCTION_IDS.notes, minutes: 5 * HOUR, source: 'projects.loja.agent_notes.designer', kind: 'agent-notes', scope: { project: 'loja', agent: 'designer' }, label: `Notas de ${shop} para Designer`,
      by: 'manager', via: 'cli', reason: 'Proposta 3 da auditoria de instruções: o selo de frete grátis estava sem regra.',
      audit: { library: 'biblioteca', path: 'auditorias/2026-12-05-instrucoes-da-loja.md', proposal: '3' }, before: DESIGNER_NOTES.join('\n'), after: designerNotesAfter.join('\n'),
    }),
    entry({
      id: INSTRUCTION_IDS.lead, minutes: 40, source: 'projects.loja.lead.extra_instructions', kind: 'lead', scope: { project: 'loja', agent: 'lead' }, label: `Instruções do chefe de equipe em ${shop}`,
      by: 'owner', via: 'app', reason: 'Pedir antes e depois em toda mudança visual.', ref: { plan: 12 }, before: LEAD_EXTRA.join('\n'), after: leadAfter.join('\n'),
    }),
  ];
  const dir = path.join(data, 'instructions');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'history.jsonl'), entries.map(e => `${JSON.stringify(e)}\n`).join(''));
  // the oldest change read already: everything recorded until it
  writeFileSync(path.join(dir, 'seen.json'), JSON.stringify({ at: entries[0].at }));
  // the shop's Context tab: its main branch through the owner's card, then the team lead's instructions
  const log = [
    { at: ago(3 * DAY), by: 'app', changes: [{ field: 'projects.loja.main_push', before: '', after: 'card' }] },
    { at: entries.at(-1).at, by: 'app', reason: entries.at(-1).reason, changes: [{ field: 'projects.loja.lead.extra_instructions', before: LEAD_EXTRA.join('\n'), after: leadAfter.join('\n') }] },
  ];
  mkdirSync(path.join(data, 'projects', 'loja'), { recursive: true });
  writeFileSync(path.join(data, 'projects', 'loja', 'context-history.jsonl'), log.map(x => `${JSON.stringify(x)}\n`).join(''));
  return INSTRUCTION_IDS;
}
