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

const XTAG_PATTERN = '^[0-9a-f]{16}$';
const XTAG_RE = new RegExp(XTAG_PATTERN, 'u');

/** True when value is a 16-character lowercase hex x-tag id. */
function isXTagId(value) {
  return typeof value === 'string' && XTAG_RE.test(value);
}

module.exports = { XTAG_PATTERN, XTAG_RE, isXTagId };
