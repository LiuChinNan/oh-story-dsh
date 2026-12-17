'use strict';

/**
 * Schema resolution for story-sim: the root document plus every sibling schema
 * file, with cross-file $id and relative-path references. Validation itself is
 * the shared json-schema.js; this module only supplies the document context.
 */

const fs = require('node:fs');
const path = require('node:path');

const jsonSchema = require('./json-schema.js');
const { collect, isDir, isFile, isInt, isObject, readJson } = require('./story-sim-utils.js');
const { DEFAULT_DATA_DIR } = require('./story-sim-constants.js');


function isSchemaContext(value) {
  return isObject(value) && value.schemaContext === true && value.docs instanceof Map;
}


/** A resolution context: the root schema document plus every schema file seen so far. */
function createSchemaContext(root, options = {}) {
  const context = {
    schemaContext: true,
    root,
    dir: options.dir || DEFAULT_DATA_DIR,
    docs: new Map(),
    fileByDoc: new Map(),
  };
  registerSchemaDoc(context, root, options.file);
  if (isDir(context.dir)) {
    for (const name of fs.readdirSync(context.dir)) {
      if (!name.endsWith('.schema.json')) continue;
      const file = path.join(context.dir, name);
      registerSchemaDoc(context, readSchemaFile(file), file);
    }
  }
  return context;
}


/** A schema context for one data directory, with every sibling module schema registered. */
function createDataSchemaContext(root, file, dir = DEFAULT_DATA_DIR) {
  const context = createSchemaContext(root, { dir, file });
  const parentDir = path.join(dir, '..');
  if (isDir(parentDir)) {
    for (const name of fs.readdirSync(parentDir)) {
      if (!name.endsWith('.schema.json')) continue;
      const sibling = path.join(parentDir, name);
      if (!isFile(sibling)) continue;
      registerSchemaDoc(context, readSchemaFile(sibling), sibling);
    }
  }
  return context;
}


function registerSchemaDoc(context, doc, file) {
  if (!isObject(doc)) return;
  const entry = { doc, file: typeof file === 'string' ? path.resolve(file) : null };
  if (typeof doc.$id === 'string' && doc.$id !== '') context.docs.set(doc.$id, entry);
  if (entry.file) {
    context.docs.set(entry.file, entry);
    context.fileByDoc.set(doc, entry.file);
  }
}


/** Resolve a $ref base against the current document's $id, URL or relative path. */
function schemaUri(base, ref) {
  if (!base) return ref;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(base)) return new URL(ref, base).href;
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref)) return ref;
  return path.posix.normalize(path.posix.join(path.posix.dirname(base), ref));
}


function readSchemaFile(file) {
  try {
    return readJson(file);
  } catch {
    return null;
  }
}


/** Resolve a $ref against one root document and the registered documents. */
function schemaAtRef(ref, root, refs) {
  const hash = ref.indexOf('#');
  const id = hash === -1 ? ref : ref.slice(0, hash);
  const pointer = hash === -1 ? '' : ref.slice(hash + 1);
  let node = id === '' ? root : refs[id];
  for (const raw of pointer.split('/').filter(Boolean)) {
    if (!isObject(node)) return undefined;
    node = node[raw.replace(/~1/g, '/').replace(/~0/g, '~')];
  }
  return node;
}


/** The kind a oneOf branch is for, so a wrong-shaped document reports its own errors. */
function branchKind(schema, root, refs) {
  let node = schema;
  const seen = new Set();
  while (isObject(node) && node.$ref !== undefined) {
    if (seen.has(node.$ref)) return undefined;
    seen.add(node.$ref);
    node = schemaAtRef(node.$ref, root, refs);
  }
  return isObject(node?.properties?.kind) ? node.properties.kind.const : undefined;
}


function checkSchema(value, schema, context, where, errors) {
  const ctx = isSchemaContext(context) ? context : createSchemaContext(context);
  const refs = {};
  for (const entry of ctx.docs.values()) {
    if (isObject(entry.doc) && typeof entry.doc.$id === 'string') refs[entry.doc.$id] = entry.doc;
  }
  let effective = schema;
  if (Array.isArray(schema.oneOf) && isObject(value) && typeof value.kind === 'string') {
    const branch = schema.oneOf.find((sub) => branchKind(sub, ctx.root, refs) === value.kind);
    if (branch !== undefined) effective = branch;
  }
  let messages;
  try {
    messages = jsonSchema.validate(effective, value, ctx.root, '$', refs);
  } catch (error) {
    collect(errors, 'schema-ref', where, error.message);
    return;
  }
  for (const message of messages) {
    const at = message.indexOf(': ');
    const pointer = at === -1 ? '$' : message.slice(0, at);
    let text = at === -1 ? message : message.slice(at + 2);
    let locationPointer = pointer;
    if (text.startsWith('缺少必填 ')) {
      text = '缺少必填欄位：' + text.slice('缺少必填 '.length);
    } else if (text === '不允許任何值') {
      const parts = pointer.split('.');
      text = '多餘欄位：' + parts.pop().replace(/\[\d+\]$/u, '');
      locationPointer = parts.join('.');
    }
    const location = locationPointer === '$' ? where : where + locationPointer.slice(1);
    collect(errors, 'schema', location, text);
  }
}

module.exports = { checkSchema, createDataSchemaContext, createSchemaContext, isSchemaContext };
