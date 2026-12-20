import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewTag, radarView, readRadarFilters, clearedFilters } from '../ui/radar.js';

test('a revised idea does not qualify from a historical mention or a high score', () => {
  const idea = (id, summary, effort = 2) => Object.freeze({ id, title: 'Round 9: Sample', summary, scores: { effort, potential: 4, risk: 1 }, status: 'new' });
  const ideas = [idea(1, 'Promising for investigation. Check costs.'),
    idea(2, 'Removed from the shortlist. Previously promising for investigation.'),
    idea(3, 'Notes: promising for investigation last year.', 5),
    idea(4, 'Sem recomendação · 01/01/2026. Promissora para investigar.')];
  assert.deepEqual(ideas.map(reviewTag), ['investigate', 'changed', 'unknown', 'investigate']);
  const f = readRadarFilters({ q: 'round 9', review: 'investigate' });
  assert.deepEqual(radarView(ideas, f).cards.map(x => x.id), [4, 1]);
  const view = radarView(ideas, { ...clearedFilters(f), cell: '4-2' });
  assert.equal(view.cards.length, 3);
  assert.equal(view.grid.length, 4);
  assert.equal(readRadarFilters({ cell: '0-7' }).cell, '');
  assert.equal(readRadarFilters({ review: 'unknown-value' }).review, '');
  assert.equal(clearedFilters(f).review, '');
});
