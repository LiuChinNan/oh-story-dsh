'use strict';

/** Shape, identity and adult-floor helpers shared by the story-sim modules. */

class SimError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SimError';
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInt(value) {
  return typeof value === 'number' && Number.isInteger(value);
}

/** The one adult floor in this bundle; adult.js owns the cross-skill contract. */
const ADULT_MINIMUM_AGE = 18;

/** Adult terms live in the trait catalog under an `adult:` group. */
function isAdultTerm(trait) {
  return typeof trait?.group === 'string' && trait.group.startsWith('adult:');
}

const ABILITY_NAMES = ['social', 'combat', 'craft', 'insight', 'lore', 'vigor'];

module.exports = { ABILITY_NAMES, ADULT_MINIMUM_AGE, SimError, isAdultTerm, isInt, isObject };
