#!/usr/bin/env node
'use strict';

/**
 * storyboard.js - checks that JSON Schema cannot express for a storyboard.
 *
 * The schema checks each shot's shape. This checks the document-level rules:
 * at least one shot, and one order per shot so the writer can follow the list.
 */

/**
 * @param {object} document parsed storyboard document
 * @returns {string[]} one message per broken rule; empty means valid
 */
function validateStoryboard(document) {
  const errors = [];
  const shots = Array.isArray(document?.shots) ? document.shots : [];
  if (shots.length === 0) errors.push('shots: at least one shot is required');
  const seen = new Map();
  shots.forEach((shot, index) => {
    const order = shot?.order;
    if (!Number.isInteger(order)) {
      errors.push(`shots[${index}].order: must be an integer`);
      return;
    }
    if (seen.has(order)) {
      errors.push(`shots[${index}].order: ${order} already used by shots[${seen.get(order)}]`);
    } else {
      seen.set(order, index);
    }
  });
  return errors;
}

module.exports = { validateStoryboard };
