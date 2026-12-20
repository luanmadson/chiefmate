// Tests of a pull request closed on the owner's words (src/decisions.mjs, closeUnreplaced): the words must be in their
// messages of the last day, and which pull request they mean is the manager's reading of them. And of the
// recommendation a merge card reads in the final review's verdict (verdictRecommendation, defect #179).
// A stand-in gh: nothing reaches GitHub. Its own data folder, removed at the end.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { removeTestFolder } from './fixtures.mjs';

const temp = mkdtempSync(path.join(os.tmpdir(), 'chiefmate-decisions-'));
process.env.CHIEFMATE_DATA ??= path.join(temp, 'data');
const { closeUnreplaced, verdictRecommendation } = await import('../src/decisions.mjs');
const { t } = await import('../src/i18n.mjs');

after(() => removeTestFolder(temp));

test("the manager closes on the owner's words of the last day: never without them, nor on words they never wrote", async () => {
  const config = { projects: { p: { repository: 'https://github.com/o/r' } } };
  const prs = {};
  for (const n of [61, 62]) prs[`https://github.com/o/r/pull/${n}`] = { state: 'OPEN', title: `Draft ${n}`, author: { login: 'me' }, headRefName: `try-${n}` };
  prs['https://github.com/x/y/pull/7'] = { state: 'OPEN', title: 'Upstream fix', author: { login: 'me' }, headRefName: 'fix-7' };
  const gh = async (...args) => {
    if (args[0] === 'api') return { code: 0, output: 'me\n' };
    const pr = prs[args[2]];
    if (!pr) return { code: 1, output: 'no pull requests found' };
    if (args[1] === 'close') pr.state = 'CLOSED';
    return { code: 0, output: args[1] === 'view' ? JSON.stringify(pr) : '' };
  };
  const now = new Date().toISOString();
  const dayAndMore = new Date(Date.now() - 25 * 3_600_000).toISOString();
  const close = (pr, ownerSaid, text, at = now) => closeUnreplaced({ pr, reason: 'Not needed.', ownerSaid },
    { by: 'manager', gh, config, conversation: [{ who: 'you', text, at }] });
  const state = url => prs[url].state;
  await assert.rejects(close('o/r#61', '', 'Pode fechar o PR 61.'), /--owner-said/);
  await assert.rejects(close('o/r#61', 'pode fechar', 'Ainda não sei.'), /not in the owner's messages/);
  await assert.rejects(close('o/r#61', 'pode fechar', 'Pode fechar o PR 61.', dayAndMore), /not in the owner's messages/);
  assert.equal(state('https://github.com/o/r/pull/61'), 'OPEN');
  // Their words found: the pull request is the manager's reading of them, in a repository of no project too.
  assert.equal((await close('o/r#62', 'pode fechar os dois', 'Pode fechar os dois rascunhos.')).number, 62);
  assert.equal(state('https://github.com/o/r/pull/62'), 'CLOSED');
  assert.equal((await close('x/y#7', 'feche o 7', 'Feche o 7 do x/y, já resolveram lá.')).number, 7);
  assert.equal(state('https://github.com/x/y/pull/7'), 'CLOSED');
});

test('a merge card reads the recommendation on its own line, never from a word elsewhere in the verdict', () => {
  const read = text => verdictRecommendation(text);
  const checked = ['**O que conferi**', '- O servidor só aceita os tipos da lista, e um nome inventado é recusado.', '- Não aprovar o item antigo foi decisão de 05/12.'];
  // The recommendation comes last, after what the review checked, and before the lines it writes for the record.
  const owner = read([...checked, '', '**Recomendação:** aprovar.', '', 'Corrections: none', 'Retouches: one sentence'].join('\n'));
  assert.deepEqual([owner.act, owner.short, owner.text], ['approve', t('Approve'), 'Aprovar.']);
  // After an item's code of the owner's lettering, or with a period, or as a decision.
  assert.equal(read('**D. O que conferi**\n- D1. Tudo.\n\n**G. Recomendação:** aprovar, depois que o dono vir o PDF.').act, 'approve');
  assert.equal(read('**Recomendação.** Aprovar. O código está coberto por testes.').text, 'Aprovar. O código está coberto por testes.');
  assert.equal(read('**Decisão: aprovar, na primeira volta.**').act, 'approve');
  // With no label, the verdict itself on its first or last line.
  assert.deepEqual([read('**Approve, with caveats.** The new path is solid.\n- Risk: low.').short, read('What I fixed: nothing.\n\nApprove.\n\nRetouches: none').act], [t('Approve with caveats'), 'approve']);
  // Its words say it at their start: a "refused" further on is no "do not approve".
  assert.equal(read('Recomendação: aprovar; o servidor recusa nomes inventados.').act, 'approve');
  assert.equal(read('Recomendação: aprovar. Sem ressalvas.').short, t('Approve'));
  assert.deepEqual([read('Recommendation: do not approve, the tests fail.').act, read('Recomendação: não aprovar ainda.').act], ['discard', 'discard']);
  // No recommendation written: none, never a guess (it said "Do not approve" from "recusado" in what was checked).
  assert.deepEqual(read(checked.join('\n')), { short: '', text: '', act: null });
  assert.deepEqual(read('Conferi o diff inteiro. O risco é baixo e as checagens passaram.'), { short: '', text: '', act: null });
  // The opinion for someone else's reviewer, the same way.
  assert.equal(verdictRecommendation([...checked, 'Opinion: ready to merge with caveats.', 'Corrections: none'].join('\n'), { forReviewer: true }).short, t('Ready, with caveats'));
});
