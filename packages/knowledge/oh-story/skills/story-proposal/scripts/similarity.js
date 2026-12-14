'use strict';
/**
 * similarity.js - approximate-duplicate scoring for story-proposal.
 *
 * The exact fingerprint catches byte-identical re-proposals; a reworded
 * version of a rejected idea needs a fuzzy check or it slips back in. Tokens
 * keep CJK characters separate and Latin words whole, and overlapping token
 * shingles make the comparison order-sensitive.
 */

const { canonical } = require('./support.js');

const SIMILARITY_THRESHOLD = 0.8;
const SHINGLE_SIZE = 3;

function tokensOf(value) {
  const text = typeof value === 'string' ? value : canonical(value);
  return text.toLowerCase().match(/\p{Script=Han}|[\p{L}\p{N}]+/gu) ?? [];
}

function shinglesOf(value) {
  const tokens = tokensOf(value);
  if (tokens.length === 0) return new Set();
  if (tokens.length <= SHINGLE_SIZE) return new Set([tokens.join(' ')]);
  const shingles = new Set();
  for (let index = 0; index + SHINGLE_SIZE <= tokens.length; index += 1) {
    shingles.add(tokens.slice(index, index + SHINGLE_SIZE).join(' '));
  }
  return shingles;
}

function jaccard(left, right) {
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const shingle of left) if (right.has(shingle)) shared += 1;
  return shared / (left.size + right.size - shared);
}

module.exports = {
  SHINGLE_SIZE,
  SIMILARITY_THRESHOLD,
  jaccard,
  shinglesOf,
  tokensOf,
};
