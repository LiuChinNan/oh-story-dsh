import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { highestTitleLevel, rankAtLeast, rankGap, titleLevel } = require(
  '../../packages/knowledge/oh-story/shared/scripts/title-rank.js'
);

const head = [
  { level: 4, scope: 'global' },
  { level: 2, scope: 'faction' }
];
const heir = [{ level: 2, scope: 'global' }];

test('counts only globally comparable titles', () => {
  assert.equal(titleLevel({ level: 4, scope: 'global' }), 4);
  assert.equal(titleLevel({ level: 9, scope: 'faction' }), null);
  assert.equal(titleLevel({ scope: 'global' }), null);
});

test('takes the highest held level', () => {
  assert.equal(highestTitleLevel(head), 4);
  assert.equal(highestTitleLevel([]), null);
});

test('computes the gap without inventing a zero', () => {
  assert.equal(rankGap(head, heir), 2);
  assert.equal(rankGap(head, []), null);
});

test('answers the CK3-style comparison', () => {
  assert.equal(rankAtLeast(head, 4), true);
  assert.equal(rankAtLeast(head, 5), false);
  assert.equal(rankAtLeast([], 1), false);
});
