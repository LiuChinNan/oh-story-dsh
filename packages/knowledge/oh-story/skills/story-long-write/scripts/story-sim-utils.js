'use strict';

/** Shape helpers shared by the story-sim modules. */

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isInt(value) {
  return typeof value === 'number' && Number.isInteger(value);
}

module.exports = { isInt, isObject };
