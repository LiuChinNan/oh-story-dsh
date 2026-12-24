#!/usr/bin/env node
'use strict';

/**
 * build-kit key-tree walker: turn one kind/module schema into a full-key-path
 * agenda for grill-flow. Read-only; the only authorities are the full-key-path
 * field-glossary.json (layer, zh, examples) and build-kit persona-map.md
 * (department ownership). Same full-path traversal as
 * annotate-oh-story-schemas.mjs: properties, $defs, allOf/anyOf/oneOf/items.
 *
 * Usage:
 *   node key-tree.js --schema <schema.json> [--scope <pointer>] [--check]
 *
 * Output: build-key-tree/v1 JSON. --check exits 1 when any path is unreviewed.
 */

const fs = require('node:fs');
const path = require('node:path');

const GLOSSARY = path.resolve(__dirname, '..', 'references', 'data', 'field-glossary.json');
const PERSONA_MAP = path.resolve(__dirname, '..', 'references', 'build-kit', 'persona-map.md');
const GUIDE_LAYERS = new Set(['dramaturgy', 'r18', 'ck3_shape']);

function loadGlossary(glossaryPath = GLOSSARY) {
  const glossary = JSON.parse(fs.readFileSync(glossaryPath, 'utf8'));
  if (glossary.schemaVersion !== 2) throw new Error('field-glossary.json must be schemaVersion 2');
  return glossary;
}

/** Extract the single fenced ```json persona-map/v1 block from persona-map.md. */
function loadPersonaMap(mapPath = PERSONA_MAP) {
  const text = fs.readFileSync(mapPath, 'utf8');
  const start = text.indexOf('```json persona-map/v1');
  if (start < 0) throw new Error('persona-map.md 缺少 persona-map/v1 區塊');
  const body = text.slice(start).split('\n').slice(1);
  const end = body.findIndex((line) => line.trim() === '```');
  if (end < 0) throw new Error('persona-map/v1 區塊未關閉');
  return JSON.parse(body.slice(0, end).join('\n'));
}

function joinPointer(pointer, segment) {
  return pointer + '/' + segment;
}

/** Full property paths under one schema, as `#/properties/...` pointers (no $id). */
function walkPointers(node, pointer, out) {
  if (!node || typeof node !== 'object' || Array.isArray(node)) return;
  if (node.properties !== undefined && typeof node.properties === 'object') {
    for (const [key, prop] of Object.entries(node.properties)) {
      const childPointer = joinPointer(pointer, 'properties/' + key);
      out.set(childPointer, { pointer: childPointer, leaf: key, schema: prop });
      walkPointers(prop, childPointer, out);
    }
  }
  for (const [name, def] of Object.entries(node.$defs ?? {})) {
    walkPointers(def, joinPointer(pointer, '$defs/' + name), out);
  }
  for (const branch of ['allOf', 'anyOf', 'oneOf', 'items']) {
    if (node[branch]) walkPointers(node[branch], joinPointer(pointer, branch), out);
  }
}

/** Nearest enclosing $defs name for a pointer, or undefined for top-level paths. */
function nearestDef(pointer) {
  const parts = pointer.split('/');
  for (let i = parts.length - 1; i >= 0; i--) {
    if (parts[i] === '$defs') return parts[i + 1];
  }
  return undefined;
}

/** Internal $ref target ($defs name) when the uri is empty or the schema's own $id. */
function localRefDef(schema, prop) {
  const candidates = [prop, prop?.items].filter(Boolean);
  for (const candidate of candidates) {
    if (typeof candidate.$ref !== 'string' || !candidate.$ref.includes('#')) continue;
    const uri = candidate.$ref.slice(0, candidate.$ref.indexOf('#'));
    if (uri !== '' && uri !== schema.$id) continue;
    const fragment = candidate.$ref.slice(candidate.$ref.indexOf('#') + 1);
    const match = /^\/\$defs\/(.+)$/u.exec(fragment);
    if (match) return match[1];
  }
  return undefined;
}

function buildKeyTree({ schema, glossary, personaMap, scope = '$' }) {
  const paths = new Map();
  let root = schema;
  let scopePointer = '';
  if (scope !== '$') {
    let node = schema;
    for (const part of scope.slice(1).split('/')) {
      node = node?.[part];
      if (node === undefined) throw new Error('scope 不存在: ' + scope);
      scopePointer = joinPointer(scopePointer, part);
    }
    root = node;
  }
  walkPointers(root, scopePointer, paths);

  const byObject = new Map();
  for (const department of personaMap.departments ?? []) {
    for (const object of department.objects ?? []) byObject.set(object, department);
  }

  /** Internal $refs into mapped $defs pull their own subtree into the agenda. */
  const expanded = new Set();
  const pending = [...paths.values()].map((item) => localRefDef(schema, item.schema)).filter(Boolean);
  while (pending.length > 0) {
    const defName = pending.pop();
    if (expanded.has(defName) || !schema.$defs?.[defName]) continue;
    expanded.add(defName);
    walkPointers(schema.$defs[defName], '/$defs/' + defName, paths);
    for (const item of [...paths.values()]) {
      if (!item.schema) continue;
      const ref = localRefDef(schema, item.schema);
      if (ref && byObject.has(ref) && !expanded.has(ref)) pending.push(ref);
    }
  }

  const envelope = { department: 'envelope', persona: 'envelope', card: null, status: 'auto', identity_paths: [], guide_paths: [] };
  const departments = new Map([['envelope', envelope]]);
  const unreviewed = [];
  const externals = [];

  const keys = [...paths.keys()].sort();
  for (const pointer of keys) {
    const { schema: prop } = paths.get(pointer);
    const fullPath = (schema.$id ?? '') + '#' + pointer;
    const entry = glossary.fields?.[fullPath];
    if (entry === undefined) {
      unreviewed.push(fullPath);
      continue;
    }
    const uri = typeof prop?.$ref === 'string' && prop.$ref.includes('#') ? prop.$ref.slice(0, prop.$ref.indexOf('#')) : '';
    if (uri !== '' && uri !== schema.$id) {
      externals.push({ path: fullPath, ref: prop.$ref });
      continue;
    }
    const layer = entry.layer;
    const department = byObject.get(nearestDef(pointer)) ?? envelope;
    const bucket = departments.get(department.department) ?? {
      department: department.department,
      persona: department.persona,
      card: department.card,
      status: department.status,
      identity_paths: [],
      guide_paths: [],
    };
    departments.set(department.department, bucket);
    if (layer === 'identity') bucket.identity_paths.push(fullPath);
    else if (GUIDE_LAYERS.has(layer)) {
      bucket.guide_paths.push({ path: fullPath, layer, zh: entry.zh, examples: entry.examples ?? [] });
    }
  }

  const ordered = (personaMap.departments ?? [])
    .filter((d) => departments.has(d.department))
    .map((d) => departments.get(d.department));
  if (envelope.identity_paths.length > 0 || envelope.guide_paths.length > 0) ordered.unshift(envelope);

  const blocked = (personaMap.departments ?? [])
    .filter((d) => d.status === 'planned' && ordered.some((o) => o.department === d.department))
    .map((d) => ({ department: d.department, card: d.card, reason: 'planned card not drafted' }));

  return {
    schema: 'build-key-tree/v1',
    kind: schema.$id ?? '',
    scope,
    departments: ordered,
    blocked,
    externals,
    unreviewed,
  };
}

function main(argv) {
  const check = argv.includes('--check');
  const pick = (flag) => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const schemaPath = pick('--schema');
  if (!schemaPath) {
    process.stderr.write('usage: key-tree.js --schema <schema.json> [--scope <pointer>] [--check]\n');
    return 2;
  }
  const scope = pick('--scope') ?? '$';
  const tree = buildKeyTree({
    schema: JSON.parse(fs.readFileSync(path.resolve(schemaPath), 'utf8')),
    glossary: loadGlossary(),
    personaMap: loadPersonaMap(),
    scope,
  });
  process.stdout.write(JSON.stringify(tree, null, 2) + '\n');
  return tree.unreviewed.length > 0 && check ? 1 : 0;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = { loadGlossary, loadPersonaMap, buildKeyTree };
