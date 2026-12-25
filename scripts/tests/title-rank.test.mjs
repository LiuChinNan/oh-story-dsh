import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const { highestTitleLevel, rankAtLeast, rankGap, titleLevel } = require(
  '../../packages/knowledge/oh-story/shared/scripts/title-rank.js'
);

const head = [
  { tier: 4, default_register: 'keigo' },
  { tier: 2, default_register: 'plain' }
];
const heir = [{ tier: 2, default_register: 'plain' }];

test('reads the global tier of an x-tag title', () => {
  assert.equal(titleLevel({ tier: 4, default_register: 'keigo' }), 4);
  assert.equal(titleLevel({ default_register: 'keigo' }), null);
  assert.equal(titleLevel({ tier: 0 }), null);
});

test('takes the highest held tier', () => {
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
