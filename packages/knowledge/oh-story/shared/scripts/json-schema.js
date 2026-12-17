#!/usr/bin/env node
'use strict';
/**
 * json-schema.js - a zero-dependency validator for the JSON Schema subset the
 * Oh Story skills use.
 *
 * Supported keywords: $ref (local #/...), type, const, enum, pattern,
 * minLength, minimum, maximum, minItems, maxItems, not, oneOf, anyOf, allOf,
 * required, properties, additionalProperties, dependentRequired, unevaluatedProperties and items.
 *
 * validate(schema, value) returns a list of "path: message" strings; an empty
 * list means valid. assertValid throws SchemaError with every error attached.
 */

const fs = require('node:fs');
const path = require('node:path');

class SchemaError extends Error {
  constructor(message, errors) {
    super(message);
    this.name = 'SchemaError';
    this.errors = errors;
  }
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number' && Number.isInteger(value)) return 'integer';
  return typeof value;
}

function resolveRef(ref, root, refs) {
  if (typeof ref !== 'string') throw new SchemaError('$ref 必須是字串', []);
  const hash = ref.indexOf('#');
  const uri = hash < 0 ? ref : ref.slice(0, hash);
  const pointer = hash < 0 ? '' : ref.slice(hash + 1);
  let node = uri === '' ? root : refs[uri];
  if (node === undefined) throw new SchemaError('未知的 $ref 文件：' + uri, []);
  if (pointer !== '') {
    if (!pointer.startsWith('/')) throw new SchemaError('只支援 JSON Pointer：' + ref, []);
    for (const raw of pointer.slice(1).split('/')) {
      const part = raw.replace(/~1/gu, '/').replace(/~0/gu, '~');
      if (node === null || typeof node !== 'object' || !(part in node)) {
        throw new SchemaError('$ref 解析失敗：' + ref, []);
      }
      node = node[part];
    }
  }
  return node;
}

function same(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Property names a schema evaluates for one value, across its composition
 * branches. Used by `unevaluatedProperties`, which closes a document only
 * after every allOf branch and every matching anyOf/oneOf branch has run.
 */
function evaluatedProperties(schema, value, root, refs, out = new Set()) {
  if (schema === true || schema === undefined || schema === false) return out;
  if (schema.$ref !== undefined) return evaluatedProperties(resolveRef(schema.$ref, root, refs), value, root, refs, out);
  for (const key of Object.keys(schema.properties ?? {})) out.add(key);
  if (schema.additionalProperties !== undefined && value !== null && typeof value === 'object') {
    for (const key of Object.keys(value)) out.add(key);
  }
  for (const sub of schema.allOf ?? []) evaluatedProperties(sub, value, root, refs, out);
  for (const sub of schema.anyOf ?? []) {
    if (validate(sub, value, root, '$', refs).length === 0) evaluatedProperties(sub, value, root, refs, out);
  }
  for (const sub of schema.oneOf ?? []) {
    if (validate(sub, value, root, '$', refs).length === 0) evaluatedProperties(sub, value, root, refs, out);
  }
  return out;
}

function validate(schema, value, root = schema, path = '$', refs = {}) {
  if (schema === true || schema === undefined) return [];
  if (schema === false) return [path + ': 不允許任何值'];
  if (schema.$ref !== undefined) {
    const ref = schema.$ref;
    const hash = ref.indexOf('#');
    const uri = hash < 0 ? ref : ref.slice(0, hash);
    // A local pointer inside an external document belongs to that document, not to the caller.
    const document = uri === '' ? root : refs[uri] ?? root;
    return validate(resolveRef(ref, root, refs), value, document, path, refs);
  }

  const errors = [];
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const actual = typeOf(value);
    const matches = types.some((type) => type === actual
      || (type === 'number' && actual === 'integer'));
    if (!matches) return [path + ': 需要 ' + types.join('|') + '，實際是 ' + actual];
  }
  if (schema.const !== undefined && !same(schema.const, value)) {
    errors.push(path + ': 必須是 ' + JSON.stringify(schema.const));
  }
  if (schema.enum !== undefined && !schema.enum.some((option) => same(option, value))) {
    errors.push(path + ': 不在 ' + JSON.stringify(schema.enum) + ' 之內');
  }
  if (schema.pattern !== undefined && typeof value === 'string' && !new RegExp(schema.pattern, 'u').test(value)) {
    errors.push(path + ': 不符合 ' + schema.pattern);
  }
  if (schema.minLength !== undefined && typeof value === 'string' && value.length < schema.minLength) {
    errors.push(path + ': 長度小於 ' + schema.minLength);
  }
  if (schema.minimum !== undefined && typeof value === 'number' && value < schema.minimum) {
    errors.push(path + ': 小於 ' + schema.minimum);
  }
  if (schema.maximum !== undefined && typeof value === 'number' && value > schema.maximum) {
    errors.push(path + ': 大於 ' + schema.maximum);
  }
  if (schema.minItems !== undefined && Array.isArray(value) && value.length < schema.minItems) {
    errors.push(path + ': 項目少於 ' + schema.minItems);
  }
  if (schema.maxItems !== undefined && Array.isArray(value) && value.length > schema.maxItems) {
    errors.push(path + ': 項目多於 ' + schema.maxItems);
  }
  if (schema.not !== undefined && validate(schema.not, value, root, path, refs).length === 0) {
    errors.push(path + ': 命中禁止的 schema');
  }
  if (schema.oneOf !== undefined) {
    const matches = schema.oneOf.filter((option) => validate(option, value, root, path, refs).length === 0);
    if (matches.length !== 1) {
      errors.push(path + ': oneOf 命中 ' + matches.length + ' 個，應為 1');
      // A discriminated union should still report the branch the value names,
      // instead of only "nothing matched".
      if (matches.length === 0 && value !== null && typeof value === "object" && typeof value.kind === "string") {
        const branch = schema.oneOf.find((option) => kindOf(option, root, refs) === value.kind);
        if (branch !== undefined) errors.push(...validate(branch, value, root, path, refs));
      }
    }
  }
  if (schema.anyOf !== undefined && !schema.anyOf.some((option) => validate(option, value, root, path, refs).length === 0)) {
    errors.push(path + ': anyOf 沒有任何命中');
  }
  if (schema.allOf !== undefined) {
    for (const option of schema.allOf) errors.push(...validate(option, value, root, path, refs));
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push(path + ': 缺少必填 ' + key);
    }
    for (const [key, child] of Object.entries(schema.properties ?? {})) {
      if (key in value) errors.push(...validate(child, value[key], root, path + '.' + key, refs));
    }
    if (schema.additionalProperties !== undefined) {
      const known = new Set(Object.keys(schema.properties ?? {}));
      for (const [key, child] of Object.entries(value)) {
        if (!known.has(key)) errors.push(...validate(schema.additionalProperties, child, root, path + '.' + key, refs));
      }
    }
    if (schema.dependentRequired !== undefined && value !== null && typeof value === "object" && !Array.isArray(value)) {
      for (const [key, dependencies] of Object.entries(schema.dependentRequired)) {
        if (!(key in value)) continue;
        for (const dependency of dependencies) {
          if (!(dependency in value)) errors.push(path + ": " + key + " 需要同時有 " + dependency);
        }
      }
    }
    if (schema.unevaluatedProperties !== undefined) {
      const evaluated = evaluatedProperties(schema, value, root, refs);
      for (const [key, child] of Object.entries(value)) {
        if (!evaluated.has(key)) errors.push(...validate(schema.unevaluatedProperties, child, root, path + '.' + key, refs));
      }
    }
  }
  if (Array.isArray(value) && schema.items !== undefined) {
    value.forEach((item, index) => errors.push(...validate(schema.items, item, root, path + '[' + index + ']', refs)));
  }
  return errors;
}

/** The `kind` a branch is for, following $refs so a wrong-shaped document reports its own errors. */
function kindOf(schema, root, refs, seen = new Set()) {
  if (schema === null || typeof schema !== "object") return undefined;
  if (schema.$ref !== undefined) {
    if (seen.has(schema.$ref)) return undefined;
    seen.add(schema.$ref);
    try {
      return kindOf(resolveRef(schema.$ref, root, refs), root, refs, seen);
    } catch {
      return undefined;
    }
  }
  return schema.properties?.kind?.const;
}

function assertValid(schema, value, label = 'document', root = schema, refs = {}) {
  const errors = validate(schema, value, root, '$', refs);
  if (errors.length > 0) throw new SchemaError(label + ' 不符合 schema：' + errors[0], errors);
  return value;
}

function compile(schema, label = 'document') {
  return (value) => assertValid(schema, value, label);
}

/**
 * Read every *.schema.json in a directory into a $ref table keyed by $id.
 * Skills deploy as file copies, so a validator is handed a directory of
 * sibling schema documents rather than one file.
 */
function loadSchemaDirectory(dir) {
  const refs = {};
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.schema.json')) continue;
    const document = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    if (typeof document.$id === 'string' && document.$id !== '') refs[document.$id] = document;
  }
  return refs;
}

module.exports = { SchemaError, assertValid, compile, loadSchemaDirectory, validate };
