import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unreadAfter } from '../ui/reading.js';

test('read through a known reply, excluding the initial baseline and expired marks', () => {
  assert.deepEqual(unreadAfter(['a', 'b', 'c'], 'a'), ['b', 'c']);
  assert.deepEqual(unreadAfter(['a', 'b', 'c'], 'c'), []);
  assert.deepEqual(unreadAfter(['c'], 'a'), []);
  assert.deepEqual(unreadAfter(['a'], null), []);
  assert.deepEqual(unreadAfter([], 'a'), []);
});
