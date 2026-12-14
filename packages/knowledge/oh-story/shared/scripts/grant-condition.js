#!/usr/bin/env node
'use strict';

/**
 * grant-condition.js - evaluate the shared GrantCondition expression.
 *
 * The schema owns the shape; this module owns the meaning. A condition is a
 * recursive all/any/not tree whose leaves compare one named fact:
 *
 *   { "field": "age", "op": "gt", "expected": 20 }
 *
 * Callers build the fact map for their surface (a person state, a character
 * frontmatter, a concept document) and pass it in. A missing fact is absent:
 * every comparison except `exists` is false, so a typo never grants by accident.
 */

class GrantConditionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GrantConditionError';
  }
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function compare(actual, op, expected) {
  if (op === 'exists') return (actual !== undefined && actual !== null) === Boolean(expected);
  if (actual === undefined || actual === null) return false;
  switch (op) {
    case 'eq': return actual === expected;
    case 'ne': return actual !== expected;
    case 'gt': return typeof actual === 'number' && typeof expected === 'number' && actual > expected;
    case 'gte': return typeof actual === 'number' && typeof expected === 'number' && actual >= expected;
    case 'lt': return typeof actual === 'number' && typeof expected === 'number' && actual < expected;
    case 'lte': return typeof actual === 'number' && typeof expected === 'number' && actual <= expected;
    case 'in': return Array.isArray(expected) && expected.includes(actual);
    default: throw new GrantConditionError('未知比較方式：' + op);
  }
}

/** Evaluate one GrantCondition against a flat fact map. */
function evaluateGrantCondition(condition, facts) {
  if (!isObject(condition)) throw new GrantConditionError('條件必須是物件');
  if (condition.all !== undefined) {
    if (!Array.isArray(condition.all) || condition.all.length === 0) throw new GrantConditionError('all 必須是非空陣列');
    return condition.all.every((item) => evaluateGrantCondition(item, facts));
  }
  if (condition.any !== undefined) {
    if (!Array.isArray(condition.any) || condition.any.length === 0) throw new GrantConditionError('any 必須是非空陣列');
    return condition.any.some((item) => evaluateGrantCondition(item, facts));
  }
  if (condition.not !== undefined) return !evaluateGrantCondition(condition.not, facts);
  if (typeof condition.field !== 'string' || !condition.field) throw new GrantConditionError('條件缺少 field');
  if (typeof condition.op !== 'string') throw new GrantConditionError('條件缺少 op');
  return compare(facts[condition.field], condition.op, condition.expected);
}

/** Every fact name the condition reads, for validating it against one surface. */
function grantConditionFields(condition, out = new Set()) {
  if (!isObject(condition)) return out;
  for (const key of ['all', 'any']) {
    if (Array.isArray(condition[key])) for (const item of condition[key]) grantConditionFields(item, out);
  }
  if (condition.not !== undefined) grantConditionFields(condition.not, out);
  if (typeof condition.field === 'string') out.add(condition.field);
  return out;
}

module.exports = { GrantConditionError, evaluateGrantCondition, grantConditionFields };
