// The design's marks (ui/marks.js): each project's color, the states' icons, the short "when" of a row's right
// column, the names and titles as the rows say them, and a run's track of steps.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  andList, bareTitle, metaItems, PROJECT_HUES, projectHue, runKind, runLead, shortName, stateMark, stepsHtml, tileHtml, whenAt,
} from '../ui/marks.js';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const t = (text, values = {}) => text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));

test("a project's color: its own when set, else the hue of its place in the settings; none for one not there", () => {
  const projects = [{ id: 'a' }, { id: 'b', color: '#123ABC' }, { id: 'c', color: 'red' }];
  assert.equal(projectHue('a', projects), PROJECT_HUES[0]);
  assert.equal(projectHue('b', projects), '#123ABC', 'its own, #rrggbb');
  assert.equal(projectHue('c', projects), PROJECT_HUES[2], 'not a color of six digits: the hue of its place');
  assert.equal(projectHue('x', projects), null);
  const many = Array.from({ length: PROJECT_HUES.length + 1 }, (_, i) => ({ id: `p${i}` }));
  assert.equal(projectHue(`p${PROJECT_HUES.length}`, many), PROJECT_HUES[0], 'past the last hue, the first again');
  assert.equal(new Set(PROJECT_HUES).size, PROJECT_HUES.length, 'each hue its own');
  assert.equal(tileHtml('A<B', '#00ab89', esc, 'sm'), '<span class="tile sm" style="--pc:#00ab89" aria-hidden="true">A&lt;B</span>');
  assert.equal(tileHtml('AB', 'javascript:x', esc), '<span class="tile" aria-hidden="true">AB</span>', 'only a color goes in the style');
});

test('a state says its word with its icon, never the color alone; a running one turns', () => {
  assert.match(stateMark('you', 'Your turn <now>', esc), /^<span class="st you"><svg class="ic" aria-hidden="true"><use href="#i-flag"\/><\/svg>Your turn &lt;now&gt;<\/span>$/);
  assert.match(stateMark('run', 'Running', esc), /class="ic spin".*#i-run/);
  assert.match(stateMark('unknown', 'x', esc), /#i-info/, 'a kind with no icon: the neutral one');
  const line = metaItems([['you', '2 for you'], ['', '3 matters', 'pasta']], esc);
  assert.match(line, /^<span class="mi you">.*#i-flag.*2 for you<\/span><span class="mi ">.*#i-pasta.*3 matters<\/span>$/);
  assert.equal(metaItems(null, esc), '');
  assert.deepEqual(['running', 'queued', 'done', 'canceled', 'failed', 'other'].map(runKind), ['run', 'queue', 'ok', 'off', 'fail', 'fail']);
  assert.match(runLead('done'), /^<span class="lead okc">.*#i-check/);
  assert.match(runLead('failed'), /^<span class="lead failc">.*#i-warn/);
  assert.match(runLead('running'), /class="ic spin"/);
});

test("when, short: the hour today, yesterday and tomorrow in words, a weekday within the week ahead, else the date", () => {
  const now = new Date(2026, 11, 9, 15, 0).getTime(); // a Wednesday, in this computer's time
  const at = (d, h = 9, m = 5) => new Date(2026, 11, d, h, m).toISOString();
  const h = { t, locale: 'en-GB', now };
  assert.equal(whenAt(at(9), h), '09:05');
  assert.equal(whenAt(at(8, 22, 30), h), 'yesterday 22:30');
  assert.equal(whenAt(at(10, 8, 0), h), 'tomorrow 08:00');
  assert.equal(whenAt(at(12, 10, 0), h), 'Sat 10:00');
  assert.equal(whenAt(at(1), h), '01/12', 'more than a day back: the date');
  assert.equal(whenAt(at(25), h), '25/12', 'a week ahead or more: the date');
  assert.equal(whenAt(null, h), '');
  assert.equal(whenAt('not a date', h), '');
});

test('names and titles as a row says them: the short name, the title without its project, a list in words', () => {
  assert.equal(shortName('Paulo (Writer)'), 'Paulo');
  assert.equal(shortName('Bia'), 'Bia');
  assert.equal(shortName('(only)'), '(only)', 'nothing left: the name as it is');
  assert.equal(shortName(null), '');
  assert.equal(bareTitle('Acervo: levar as notas', 'Acervo', 'pt-BR'), 'Levar as notas');
  assert.equal(bareTitle('Acervo levar', 'Acervo', 'pt-BR'), 'Acervo levar', 'only a name with its colon');
  assert.equal(bareTitle('écrire', '', 'fr'), 'Écrire');
  assert.equal(andList(['a', 'b', 'c'], 'pt-BR'), 'a, b e c');
  assert.equal(andList(['a'], 'en'), 'a');
  assert.equal(andList(null, 'en'), '');
});

test("a run's track: a bar per step in its state, who does it by the short name, the review said", () => {
  assert.equal(stepsHtml([], { esc, t, name: x => x }), '');
  const html = stepsHtml([{ agent: 'dev', status: 'done' }, { agent: 'rev', status: 'running', review: true }, { agent: 'w<x>', status: 'pending' }], { esc, t, name: a => ({ dev: 'Daniel (Developer)', rev: 'Rafael (Lead)' })[a] ?? a });
  const steps = [...html.matchAll(/<span class="sg (\w*)"><i><\/i><small>(.*?)<\/small><\/span>/g)].map(m => [m[1], m[2].replace(/<svg[^]*?<\/svg>/g, '[icon]')]);
  assert.deepEqual(steps, [['done', '[icon]Daniel'], ['running', '[icon]Rafael, review'], ['pending', 'w&lt;x&gt;']]);
  assert.match(html, /^<div class="steps">/);
  assert.match(html, /class="ic spin"/, 'the running step turns');
});
