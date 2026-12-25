'use strict';

/**
 * Proposal schema layer: load the kind schemas, resolve a target to its
 * document kind, derive the declared sections and validate a value.
 */

const fs = require('node:fs');
const path = require('node:path');

const jsonSchema = require('./json-schema.js');
const { ProposalError } = require('./support.js');

const CORE_SCHEMA = loadSchema('core.schema.json');
const INTIMACY_SCHEMA = loadSchema('intimacy.module.schema.json');
const KNOWLEDGE_SCHEMA = loadSchema('knowledge.schema.json');
const TRACKING_SCHEMA = loadSchema('tracking.schema.json');
const SCHEMA_REFS = {
  ...jsonSchema.loadSchemaDirectory(path.join(__dirname, '..', 'references', 'data')),
  'oh-story/core/v1': CORE_SCHEMA,
  'oh-story/intimacy/v1': INTIMACY_SCHEMA,
  'oh-story/knowledge/v1': KNOWLEDGE_SCHEMA,
  'oh-story/tracking/v1': TRACKING_SCHEMA
};
const KIND_SCHEMA_FILES = {
  character: 'character.schema.json',
  faction: 'faction.schema.json',
  world: 'world.schema.json',
  culture: 'culture.schema.json',
  diction: 'diction.schema.json',
  title: 'settings-title.schema.json',
  premise: 'premise.schema.json',
  synopsis: 'synopsis.schema.json',
  'prose-style': 'prose-style.schema.json',
  'relationship-map': 'relationship-map.schema.json',
  'visual-setting': 'visual-setting.schema.json',
  'image-prompt-set': 'image-prompt-set.schema.json',
  'volume-outline': 'volume-outline.schema.json',
  'book-outline': 'book-outline.schema.json',
  'scene-plan': 'scene-plan.schema.json',
  'tracking-event': 'tracking-event.schema.json',
  'tracking-knowledge': 'tracking-knowledge.schema.json',
  'tracking-secret': 'tracking-secret.schema.json',
  'tracking-promise': 'tracking-promise.schema.json',
  'tracking-relation': 'tracking-relation.schema.json',
  'tracking-character-state': 'tracking-character-state.schema.json',
  'tracking-open-thread': 'tracking-open-thread.schema.json',
  candidate: 'candidate.schema.json',
  'settings-log': 'settings-log.schema.json',
  'tracking-state': 'tracking-state.schema.json',
  'tracking-context': 'tracking-context.schema.json',
  'tracking-foreshadow': 'tracking-foreshadow.schema.json',
  'tracking-record': 'tracking-record.schema.json',
  'tracking-character': 'tracking-character.schema.json',
  'tracking-faction': 'tracking-faction.schema.json',
  'tracking-world': 'tracking-world.schema.json',
};
const KIND_SCHEMAS = Object.fromEntries(Object.entries(KIND_SCHEMA_FILES)
  .map(([kind, file]) => [kind, loadSchema(file)]));
const DOCUMENT_KINDS = {};


function loadSchema(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'references', 'data', name), 'utf8'));
}


function assertSchema(schema, value, label, root = schema) {
  try {
    jsonSchema.assertValid(schema, value, label, root, SCHEMA_REFS);
  } catch (error) {
    throw new ProposalError(error.message);
  }
}


/** A target kind's document kind: volume-outline -> volume-outline, world -> world. */
function documentKind(kind) {
  return DOCUMENT_KINDS[kind] ?? kind.replaceAll('.', '-');
}


/** Section ids come from the kind's schema, never from a second literal list. */
/** Resolve a local or core `$ref` to its schema node. */
function resolveSchemaRef(ref, root) {
  if (typeof ref !== 'string') return undefined;
  let node;
  let pointer;
  if (ref.startsWith('#/')) {
    node = root;
    pointer = ref.slice(2);
  } else {
    const match = /^(oh-story\/[^#]+)#\/(.*)$/u.exec(ref);
    if (match === null || SCHEMA_REFS[match[1]] === undefined) return undefined;
    node = SCHEMA_REFS[match[1]];
    pointer = match[2];
  }
  for (const raw of pointer.split('/')) {
    const part = raw.replace(/~1/gu, '/').replace(/~0/gu, '~');
    node = node?.[part];
  }
  return node;
}


/** The declared sections of a kind, following $ref and allOf through a composed document. */
// sections 可以組合：自己的 properties 加上 allOf 各分支（含 $ref）的 properties。
// 只看頂層 properties 會漏掉被組合進來的段落，例如 tracking-knowledge 的 belief 欄位。
function mergeSectionProperties(node, root, seen = new Set()) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return {};
  seen.add(node);
  if (node.$ref !== undefined) return mergeSectionProperties(resolveSchemaRef(node.$ref, root), root, seen);
  const merged = { ...(node.properties ?? {}) };
  for (const sub of node.allOf ?? []) {
    const resolved = sub.$ref === undefined ? sub : resolveSchemaRef(sub.$ref, root);
    Object.assign(merged, mergeSectionProperties(resolved, root, seen));
  }
  return merged;
}

function sectionsOf(schema, root = schema, seen = new Set()) {
  if (schema === null || typeof schema !== 'object' || seen.has(schema)) return undefined;
  seen.add(schema);
  if (schema.properties?.sections !== undefined) return mergeSectionProperties(schema.properties.sections, root);
  const referenced = schema.$ref === undefined ? undefined : sectionsOf(resolveSchemaRef(schema.$ref, root), root, seen);
  if (referenced !== undefined) return referenced;
  for (const sub of schema.allOf ?? []) {
    const found = sectionsOf(sub, root, seen);
    if (found !== undefined) return found;
  }
  return undefined;
}


function sectionsFor(kind) {
  const sections = sectionsOf(KIND_SCHEMAS[documentKind(kind)]);
  return sections === undefined ? undefined : Object.keys(sections);
}

module.exports = { loadSchema, assertSchema, documentKind, resolveSchemaRef, sectionsOf, sectionsFor, KIND_SCHEMAS, KIND_SCHEMA_FILES };
