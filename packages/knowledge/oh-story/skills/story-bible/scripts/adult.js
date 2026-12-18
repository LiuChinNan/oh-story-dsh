'use strict';

/**
 * adult.js - the single source for the adult template's shared rules.
 *
 * It holds no story data and reads no file: callers pass the parsed values.
 * Consumers declare it in shared/manifest.json and carry a copy.
 *
 * Contract: docs/DATA-CONTRACT.md section 七 and the R-18 template note.
 */

const { isXTagId } = require('./x-tag.js');

/**
 * The one gating field of the book-level adult profile, normalized to `{ adult_only }`.
 * New documents put it at `adult.adult_only`; older ones used `adult.gate.adult_only`
 * or the book-level name `all_actors_adult`. The declaration lives at the book level
 * only: there is no per-character or per-scene adult gate.
 */
function adultGate(adult) {
  if (adult === null || typeof adult !== 'object' || Array.isArray(adult)) return undefined;
  if (adult.adult_only !== undefined) return { adult_only: adult.adult_only };
  if (adult.gate?.adult_only !== undefined) return { adult_only: adult.gate.adult_only };
  if (adult.all_actors_adult !== undefined) return { adult_only: adult.all_actors_adult };
  return undefined;
}

/**
 * Stable address of one adult entry, usable as a fact_id in knowledge or secret.
 * The holder is an x-tag id (16 lowercase hex), never a file name or display name,
 * because this address crosses files. Example: `sensitivity:0123456789abcdef/neck`.
 */
function factAddress(kind, xTag, id) {
  if (typeof kind !== 'string' || typeof xTag !== 'string' || typeof id !== 'string') return undefined;
  if (!/^[a-z][a-z0-9-]*$/.test(kind) || !isXTagId(xTag) || id.trim() === '') return undefined;
  return kind + ':' + xTag + '/' + id.trim();
}

module.exports = {
  adultGate,
  factAddress,
};
