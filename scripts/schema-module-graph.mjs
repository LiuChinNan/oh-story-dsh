/**
 * Pure helpers for the schema module map.
 *
 * A module document is either the core schema or a fragment document: a
 * `*.schema.json` whose root says `x-fragment: true` and whose `$id` is
 * `oh-story/<module>/v1`. The kind inventory skips fragments; the ownership
 * and edge tests read all of them as one graph.
 */

/** Keep only the documents that participate in the module map. */
export function moduleDocuments(documents) {
  return documents.filter((doc) => doc && (doc.$id === "oh-story/core/v1" || doc["x-fragment"] === true));
}

/** Collect every `$defs` entry across module documents, reporting name collisions. */
export function definitionsOf(documents) {
  const defs = new Map();
  const duplicates = [];
  for (const doc of moduleDocuments(documents)) {
    for (const [name, body] of Object.entries(doc.$defs ?? {})) {
      if (defs.has(name)) duplicates.push(name);
      else defs.set(name, { doc, body });
    }
  }
  return { defs, duplicates };
}

/** Invert the ownership map: definition name -> module name. */
export function ownerByName(ownership) {
  const owners = new Map();
  for (const [moduleName, names] of Object.entries(ownership)) {
    for (const name of names) owners.set(name, moduleName);
  }
  return owners;
}

/** Every `$ref` string inside a value. */
export function collectRefs(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out);
    return out;
  }
  if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") out.push(value);
      else collectRefs(value, out);
    }
  }
  return out;
}

/** Resolve a `$ref` against the document that contains it. */
function resolveTarget(ref, fromDoc, byId) {
  const hash = ref.indexOf("#");
  const idPart = hash === -1 ? ref : ref.slice(0, hash);
  const pointer = hash === -1 ? "" : ref.slice(hash);
  const doc = idPart === "" ? fromDoc : byId.get(idPart);
  if (doc === undefined) return { external: idPart };
  const match = /^#\/\$defs\/([^/]+)/u.exec(pointer);
  if (match === null) return null;
  return { name: match[1], doc };
}

/**
 * Build module-level edges from `$ref`s across every module document.
 * Returns { edges: Map<"src->dst", {from,to,count,examples}>, unowned, unknown }.
 * `unowned` is a ref to a definition with no owner; `unknown` is a ref to a
 * `$defs` name that no module document defines. Refs to non-module documents
 * (for example the skill I/O fragment) are external and ignored.
 */
export function moduleEdges(documents, ownership) {
  const { defs } = definitionsOf(documents);
  const owners = ownerByName(ownership);
  const byId = new Map(moduleDocuments(documents).map((doc) => [doc.$id, doc]));
  const edges = new Map();
  const unowned = [];
  const unknown = [];

  for (const [fromDef, { doc, body }] of defs) {
    const fromModule = owners.get(fromDef);
    for (const ref of collectRefs(body)) {
      const target = resolveTarget(ref, doc, byId);
      if (target === null || target.external !== undefined) continue;
      if (!defs.has(target.name)) {
        unknown.push({ from: fromDef, to: target.name });
        continue;
      }
      const toModule = owners.get(target.name);
      if (toModule === undefined) {
        unowned.push({ from: fromDef, to: target.name });
        continue;
      }
      if (fromModule === undefined || fromModule === toModule) continue;
      const key = fromModule + "->" + toModule;
      let edge = edges.get(key);
      if (edge === undefined) {
        edge = { from: fromModule, to: toModule, count: 0, examples: new Set() };
        edges.set(key, edge);
      }
      edge.count += 1;
      if (edge.examples.size < 3) edge.examples.add(fromDef + " -> " + target.name);
    }
  }
  return { edges, unowned, unknown };
}
