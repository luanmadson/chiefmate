// The archive of the projects set aside (ui/archive.js): which project is archived, the split of a list, the badge of a
// state and the one folded section of a screen. Everything made up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { archivedName, archivedProjects, archiveFold, splitArchived, standingBadge, standingMore, standingWord } from '../ui/archive.js';

const pt = JSON.parse(readFileSync(new URL('../ui/locales/pt-BR.json', import.meta.url), 'utf8'));
const t = (key, vars = {}) => String(pt[key] ?? key).replace(/\{(\w+)(?::([^|}]*)\|([^}]*))?\}/g, (_, k, one, other) =>
  one === undefined ? String(vars[k] ?? '') : (vars[k] === 1 ? one : other));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const date = iso => iso.slice(0, 10);
const projects = [
  { id: 'horta', name: 'Horta comunitária' },
  { id: 'jornal', name: 'Jornal do bairro', standing: { state: 'hibernated', since: '2026-11-01T10:00:00Z', reason: 'Pausa de fim de ano.' } },
  { id: 'feira', name: 'Feira de trocas', standing: { state: 'retired', since: '2026-10-01T10:00:00Z' } },
  { id: 'lab', name: 'Laboratório', standing: { state: 'active' } },
];

test('archive: only hibernated and retired projects are archived', () => {
  const archived = archivedProjects(projects);
  assert.deepEqual([...archived.keys()], ['jornal', 'feira']);
  assert.equal(archived.get('jornal').reason, 'Pausa de fim de ano.');
  assert.equal(archivedProjects(undefined).size, 0);
});

test('archive: a list splits into the active and the archived, in its order', () => {
  const archived = archivedProjects(projects);
  const items = [{ project: 'horta', n: 1 }, { project: 'jornal', n: 2 }, { project: 'lab', n: 3 }, { project: 'feira', n: 4 }, { n: 5 }];
  const [active, aside] = splitArchived(items, x => x.project, archived);
  assert.deepEqual(active.map(x => x.n), [1, 3, 5]);
  assert.deepEqual(aside.map(x => x.n), [2, 4]);
  assert.deepEqual(splitArchived(null, x => x, archived), [[], []]);
});

test('archive: the badge says the state, and since when and why on a tap', () => {
  assert.equal(standingWord('hibernated', t), 'Hibernado');
  assert.equal(standingWord('suspended', t), 'Suspensa');
  assert.equal(standingWord('active', t), '');
  assert.equal(standingMore(projects[1].standing, { t, date }), 'Desde 2026-11-01. Pausa de fim de ano.');
  assert.equal(standingMore({ state: 'retired' }, { t, date }), '');
  const badge = standingBadge(projects[1].standing, { t, esc, date });
  assert.match(badge, /^<details class="standing-badge" data-standing="hibernated"><summary><span class="standing-word">Hibernado<\/span><\/summary>/);
  assert.match(badge, /Desde 2026-11-01\. Pausa de fim de ano\./);
  const plain = standingBadge(projects[1].standing, { t, esc, date, plain: true });
  assert.match(plain, /^<span class="standing-badge"[^>]* title="Hibernado\. Desde 2026-11-01\. Pausa de fim de ano\."><span class="standing-word">Hibernado<\/span><\/span>$/);
  assert.match(standingBadge({ state: 'retired' }, { t, esc, date }), /^<span class="standing-badge" data-standing="retired"><span class="standing-word">Desativado<\/span><\/span>$/);
  assert.equal(standingBadge({ state: 'active' }, { t, esc, date }), '');
  assert.equal(standingBadge(null, { t, esc, date }), '');
});

test('archive: one folded section, named with its count, closed at first and kept open across drawings', () => {
  assert.equal(archiveFold('missions', 0, '<p>x</p>', { t, esc }), '');
  const fold = archiveFold('missions', 2, '<p>x</p>', { t, esc });
  assert.match(fold, /^<details class="archive-fold" data-archive="missions" data-keep-open="archive:missions">/);
  assert.doesNotMatch(fold, /<details[^>]* open/);
  assert.match(fold, /<span class="archive-name">Arquivados \(2\)<\/span>/);
  assert.match(fold, /Mostrar arquivados/);
  assert.match(fold, /<div class="archive-body"><p>x<\/p><\/div>/);
  const named = archiveFold('planning', 1, '', { t, esc, label: t('From archived projects ({count})', { count: 1 }) });
  assert.match(named, /De projetos arquivados \(1\)/);
});

test('archive: a radar track names an archived project by its id or its name, case and accents aside', () => {
  const archived = archivedProjects(projects);
  const nameOf = id => projects.find(p => p.id === id)?.name ?? id;
  assert.equal(archivedName('JORNAL', archived, nameOf), true);
  assert.equal(archivedName(' feira de TROCAS ', archived, nameOf), true);
  assert.equal(archivedName('Horta comunitária', archived, nameOf), false);
  assert.equal(archivedName('', archived, nameOf), false);
});
