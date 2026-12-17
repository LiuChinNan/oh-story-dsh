import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

/**
 * Derive a shared asset's consumers from the $ref graph instead of copying it
 * to every skill. A skill needs a document when one of its own (non-generated)
 * schema or script files references that document, directly or transitively.
 */

export function buildRefGraph(documents) {
  const byId = new Map(documents.filter((doc) => doc.$id).map((doc) => [doc.$id, doc]));
  const graph = new Map();
  const refsOf = (node, out = []) => {
    if (Array.isArray(node)) node.forEach((item) => refsOf(item, out));
    else if (node && typeof node === "object") {
      for (const [key, value] of Object.entries(node)) {
        if (key === "$ref" && typeof value === "string") out.push(value);
        else refsOf(value, out);
      }
    }
    return out;
  };
  for (const [id, doc] of byId) {
    const targets = new Set();
    for (const ref of refsOf(doc)) {
      const target = ref.split("#")[0];
      if (target && byId.has(target)) targets.add(target);
    }
    graph.set(id, targets);
  }
  return graph;
}

export function transitiveClosure(graph, seeds) {
  const seen = new Set();
  const stack = [...seeds];
  while (stack.length > 0) {
    const id = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const next of graph.get(id) ?? []) stack.push(next);
  }
  return seen;
}

const REF = /oh-story\/[a-z0-9/-]+\/v1/g;

/** Seed ids named by a skill's own files. */
export function seedIds(texts, known) {
  const seeds = new Set();
  for (const text of texts) {
    for (const match of text.matchAll(REF)) if (known.has(match[0])) seeds.add(match[0]);
  }
  return seeds;
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

/**
 * Read the bundle and return Map(skill -> Set(shared $id)) using only tracked-
 * style files: generated copies named by shared/manifest.json are skipped.
 */
export function computeBundleConsumers(bundleRoot = resolve(import.meta.dirname, "..", "..", "..", "packages/knowledge/oh-story")) {
  const dataDir = join(bundleRoot, "shared", "references", "data");
  const documents = readdirSync(dataDir)
    .filter((name) => name.endsWith(".schema.json"))
    .map((name) => JSON.parse(readFileSync(join(dataDir, name), "utf8")));
  const graph = buildRefGraph(documents);
  const known = new Set(graph.keys());
  const manifest = JSON.parse(readFileSync(join(bundleRoot, "shared", "manifest.json"), "utf8"));
  const generated = new Set(manifest.assets.map((asset) => asset.file));

  const consumers = new Map();
  for (const skill of readdirSync(join(bundleRoot, "skills"), { withFileTypes: true })) {
    if (!skill.isDirectory()) continue;
    const dir = join(bundleRoot, "skills", skill.name);
    const texts = walk(dir)
      .filter((file) => /\.(schema\.json|js|mjs)$/.test(file))
      .filter((file) => !generated.has(relative(dir, file)))
      .map((file) => readFileSync(file, "utf8"));
    // A script that scans the whole data directory can reach any document, so
    // such a skill is a consumer of every shared schema.
    const seeds = texts.some((text) => text.includes("loadSchemaDirectory"))
      ? new Set(known)
      : seedIds(texts, known);
    consumers.set(skill.name, transitiveClosure(graph, seeds));
  }
  return consumers;
}

/** The shared $id of each manifest asset, read from its source document. */
export function assetIds(bundleRoot = resolve(import.meta.dirname, "..", "..", "..", "packages/knowledge/oh-story")) {
  const manifest = JSON.parse(readFileSync(join(bundleRoot, "shared", "manifest.json"), "utf8"));
  const ids = new Map();
  for (const asset of manifest.assets) {
    const file = join(bundleRoot, "shared", asset.file);
    let document;
    try {
      document = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    if (document.$id) ids.set(asset.file, document.$id);
  }
  return ids;
}
