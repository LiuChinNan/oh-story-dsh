#!/usr/bin/env node
'use strict';

/**
 * x-tag.js - one definition of the x-tag identity.
 *
 * An x-tag id is 16 lowercase hex characters. It is the cross-file identity of
 * a concept, so references use it instead of a file name or display name.
 * Schemas repeat the same pattern as JSON Schema cannot call this module; this
 * file is the single source for the scripts.
 */

const crypto = require('node:crypto');

const XTAG_PATTERN = '^[0-9a-f]{16}$';
const XTAG_RE = new RegExp(XTAG_PATTERN, 'u');

/** True when value is a 16-character lowercase hex x-tag id. */
function isXTagId(value) {
  return typeof value === 'string' && XTAG_RE.test(value);
}

/**
 * Mint an x-tag id from a JSON key path and a slug.
 *
 * The seed is `<keyPath>$<slug>`, hashed with MD5 and cut to the first 16
 * lowercase hex characters. The key path is the stable logical path of the id
 * field, without array indexes, for example `factions.id` or `characters.id`.
 * The same path and slug always give the same id.
 */
function mintXTag(keyPath, slug) {
  if (typeof keyPath !== 'string' || !keyPath) throw new TypeError('keyPath 必須是非空字串');
  if (typeof slug !== 'string' || !slug) throw new TypeError('slug 必須是非空字串');
  return crypto.createHash('md5').update(keyPath + '$' + slug, 'utf8').digest('hex').slice(0, 16);
}

/**
 * Mint an id that does not collide with the ids already taken.
 *
 * On a collision the seed is re-rolled by appending `#2`, `#3` and so on, the
 * same discipline the glossary uses for id-md5.
 */
function mintUniqueXTag(keyPath, slug, taken = new Set()) {
  let attempt = 1;
  let id = mintXTag(keyPath, slug);
  while (taken.has(id)) {
    attempt += 1;
    id = mintXTag(keyPath, slug + '#' + attempt);
  }
  return id;
}

module.exports = { XTAG_PATTERN, XTAG_RE, isXTagId, mintXTag, mintUniqueXTag };
