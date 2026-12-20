// Tests of the manager's tool gaps (src/gaps.mjs): the same missing tool said in other words counts as one gap
// ("--same-as", "gap merge") and becomes a proposal the second time; a new gap that looks like an open one is pointed out.
// They keep their own data folder: CHIEFMATE_DATA when given, else a temporary one removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const own = !process.env.CHIEFMATE_DATA;
process.env.CHIEFMATE_DATA ??= mkdtempSync(path.join(os.tmpdir(), 'chiefmate-gaps-'));
process.env.CHIEFMATE_TEST = '1';
const { closeGap, mergeGap, readGaps, recordGap, similarGaps } = await import('../src/gaps.mjs');

after(() => {
  if (own) removeTestFolder(process.env.CHIEFMATE_DATA);
});

const config = { owner: 'Ana', language: 'en', projects: { chiefmate: { name: 'Chiefmate' } } };
const workWith = [
  "Abrir pela linha de comando a sessao 'trabalhar com' um agente (ex.: Alfredo no Pessoal), como o botao do app; hoje session so abre Claude Code generico",
  "Abrir pela linha de comando a sessao 'Trabalhar com' o agente do projeto (ex.: Heitor no ATLAS), como o botao do app; abri um Claude Code generico e o Luan corrigiu",
];

test('the same tool in other words looks like the open gap; another tool does not', async () => {
  const first = await recordGap({ what: workWith[0] }, { config });
  const like = similarGaps(workWith[1]);
  assert.equal(like[0]?.gap.id, first.id);
  assert.deepEqual(similarGaps('Fechar um PR antigo sem substituto'), []);
  assert.deepEqual(similarGaps(workWith[1], readGaps(), { except: first.id }), [], 'a gap is not like itself');
});

test('"--same-as" counts one more case of an open gap: the second one makes the proposal', async () => {
  const [first] = readGaps();
  const again = await recordGap({ what: workWith[1], example: 'node src/cli.mjs session atlas', same: `#${first.id}` }, { config });
  assert.equal(again.id, first.id);
  assert.equal(again.count, 2);
  assert.deepEqual(again.also, [workWith[1]]);
  assert.equal(again.status, 'proposed');
  assert.ok(Number.isInteger(again.plan), 'no proposal on the planning board');
  assert.equal(readGaps().length, 1, 'a second gap was made');
  await assert.rejects(recordGap({ what: 'x', same: 99 }, { config }), /Gap 99 not found/);
});

test('"gap merge" joins a gap recorded again in other words: its cases count, and it closes as the same', async () => {
  const a = await recordGap({ what: 'Fechar a pedido do dono um PR antigo sem substituto' }, { config });
  const b = await recordGap({ what: 'Descartar um PR superado sem esperar o substituto', example: 'close-pr 266' }, { config });
  assert.deepEqual([a.count, b.count, a.plan ?? null], [1, 1, null]);
  const joined = await mergeGap(b.id, a.id, { config });
  assert.equal(joined.id, a.id);
  assert.equal(joined.count, 2);
  assert.deepEqual(joined.examples, ['close-pr 266']);
  assert.ok(joined.also.includes(b.what));
  assert.equal(joined.status, 'proposed');
  const closed = readGaps().find(g => g.id === b.id);
  assert.deepEqual([closed.status, closed.note, closed.merged], ['closed', `same as #${a.id}`, a.id]);
  await assert.rejects(mergeGap(b.id, a.id, { config }), /already closed/);
  await assert.rejects(mergeGap(a.id, a.id, { config }), /not merged into itself/);
  closeGap(a.id, 'done');
  const c = await recordGap({ what: 'Outra coisa qualquer que falta' }, { config });
  await assert.rejects(mergeGap(c.id, a.id, { config }), /closed: merge into an open one/);
  await assert.rejects(recordGap({ what: 'y', same: a.id }, { config }), /closed: record this one on its own/);
});

test('words a gap took in a merge count on it, even once out of its "also"; "--same-as" needs no words', async () => {
  const x = await recordGap({ what: 'Listar os pull requests abertos de um projeto pela linha de comando' }, { config });
  const y = await recordGap({ what: 'Ver no terminal quais PRs seguem abertos em cada repositorio' }, { config });
  await mergeGap(y.id, x.id, { config });
  const again = await recordGap({ what: y.what }, { config });
  assert.deepEqual([again.id, again.count], [x.id, 3], 'the words of the merged gap count on the one it joined');
  for (const n of [1, 2, 3, 4, 5]) await recordGap({ what: `Outra forma de pedir a lista de PRs abertos, numero ${n}`, same: x.id }, { config });
  assert.ok(!readGaps().find(g => g.id === x.id).also.includes(y.what), 'the oldest words leave "also"');
  const later = await recordGap({ what: y.what }, { config });
  assert.deepEqual([later.id, later.count], [x.id, 9], 'the closed gap still points to the one it joined');
  const quiet = await recordGap({ what: '', same: x.id }, { config });
  assert.deepEqual([quiet.id, quiet.count], [x.id, 10]);
  assert.equal(readGaps().filter(g => g.status !== 'closed' && g.what === y.what).length, 0, 'no gap was made again');
});

test('words merged twice count on the open gap they joined last, even after the first gap they joined closed', async () => {
  const words = 'Exportar o historico de decisoes como planilha';
  const a = await recordGap({ what: words }, { config });
  const b = await recordGap({ what: 'Baixar as decisoes num arquivo de planilha' }, { config });
  await mergeGap(a.id, b.id, { config });
  closeGap(b.id, 'built');
  const c = await recordGap({ what: words }, { config });
  assert.ok(![a.id, b.id].includes(c.id), 'a gap closed for good takes nothing more');
  const d = await recordGap({ what: 'Levar o registro de decisoes para uma planilha do Excel' }, { config });
  await mergeGap(c.id, d.id, { config });
  for (const n of [1, 2, 3, 4, 5]) await recordGap({ what: `Mais um jeito de pedir as decisoes em planilha, numero ${n}`, same: d.id }, { config });
  assert.ok(!readGaps().find(g => g.id === d.id).also.includes(words), 'the words left "also"');
  const again = await recordGap({ what: words }, { config });
  assert.equal(again.id, d.id, 'the newest closed gap in these words leads to the open one, not the oldest to a closed one');
});

test('merging two gaps already on the planning board points out the item left there', async () => {
  const p = await recordGap({ what: 'Reabrir uma execucao cancelada por engano' }, { config });
  await recordGap({ what: p.what }, { config });
  const q = await recordGap({ what: 'Desfazer o cancelamento de uma tarefa' }, { config });
  await recordGap({ what: q.what }, { config });
  const [kept, left] = [p, q].map(g => readGaps().find(x => x.id === g.id).plan);
  assert.ok(Number.isInteger(kept) && Number.isInteger(left) && kept !== left, 'two proposals on the board');
  const joined = await mergeGap(q.id, p.id, { config });
  assert.deepEqual([joined.id, joined.plan, joined.orphanPlan, joined.count], [p.id, kept, left, 4]);
  assert.equal(readGaps().find(g => g.id === p.id).orphanPlan, undefined, 'the hint is not stored on the gap');
});
