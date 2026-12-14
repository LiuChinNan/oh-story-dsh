#!/usr/bin/env node
/* global process */
/**
 * Find merge candidates among the Oh Story JSON Schemas.
 *
 * It compares each unique schema by $id (copies collapse) on two signals:
 *   - property-name Jaccard overlap, collected recursively
 *   - shared $defs names
 * High overlap is evidence for a shared definition, not proof: two documents
 * may use the same words for different concepts.
 *
 * Usage:
 *   node scripts/audit-schema-overlap.mjs [--json] [--min 0.6]
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const bundle = join(root, "packages", "knowledge", "oh-story");
const args = process.argv.slice(2);
const json = args.includes("--json");
const minIndex = args.indexOf("--min");
const min = minIndex >= 0 ? Number(args[minIndex + 1]) : 0.6;

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function collectProperties(node, names = new Set()) {
  if (Array.isArray(node)) {
    node.forEach((item) => collectProperties(item, names));
    return names;
  }
  if (node === null || typeof node !== "object") return names;
  if (node.properties !== undefined && typeof node.properties === "object") {
    for (const [name, child] of Object.entries(node.properties)) {
      names.add(name);
      collectProperties(child, names);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key !== "properties") collectProperties(value, names);
  }
  return names;
}

const byId = new Map();
for (const file of walk(bundle).filter((name) => name.endsWith(".schema.json")).sort()) {
  let schema;
  try {
    schema = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    continue;
  }
  if (typeof schema.$id !== "string" || byId.has(schema.$id)) continue;
  byId.set(schema.$id, {
    file: relative(bundle, file),
    document: schema,
    kind: schema.$id.replace(/^oh-story\//, "").replace(/\/v1$/, ""),
    properties: collectProperties(schema),
    defs: new Set(Object.keys(schema.$defs ?? {})),
    required: new Set(schema.required ?? []),
  });
}

function jaccard(left, right) {
  let shared = 0;
  for (const item of left) if (right.has(item)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

const entries = [...byId.values()];
const pairs = [];
for (let i = 0; i < entries.length; i += 1) {
  for (let j = i + 1; j < entries.length; j += 1) {
    const a = entries[i];
    const b = entries[j];
    const overlap = jaccard(a.properties, b.properties);
    const sharedDefs = [...a.defs].filter((name) => b.defs.has(name));
    if (overlap < min && sharedDefs.length < 2) continue;
    pairs.push({
      left: a.kind,
      right: b.kind,
      property_overlap: Number(overlap.toFixed(3)),
      shared_properties: [...a.properties].filter((name) => b.properties.has(name)).length,
      shared_defs: sharedDefs.sort(),
    });
  }
}
pairs.sort((a, b) => b.property_overlap - a.property_overlap || b.shared_defs.length - a.shared_defs.length);

const defOwners = new Map();
for (const entry of entries) {
  for (const name of entry.defs) {
    if (!defOwners.has(name)) defOwners.set(name, []);
    defOwners.get(name).push({ kind: entry.kind, shape: JSON.stringify(stripNotes(defOf(entry, name))) });
  }
}
function stripNotes(node) {
  if (Array.isArray(node)) return node.map(stripNotes);
  if (node === null || typeof node !== "object") return node;
  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (["description", "title", "$comment"].includes(key)) continue;
    out[key] = stripNotes(value);
  }
  return out;
}

function defOf(entry, name) {
  const schema = byId.get('oh-story/' + entry.kind + '/v1');
  return schema?.document?.$defs?.[name];
}
const repeatedDefs = [...defOwners.entries()]
  .filter(([, owners]) => owners.length > 1)
  .map(([name, owners]) => ({
    name,
    owners: owners.map((item) => item.kind).sort(),
    count: owners.length,
    distinct_shapes: new Set(owners.map((item) => item.shape)).size,
    identical: new Set(owners.map((item) => item.shape)).size === 1
  }))
  .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

const report = {
  schema: "schema-overlap-audit/v1",
  unique_schemas: entries.length,
  compared_pairs: (entries.length * (entries.length - 1)) / 2,
  merge_candidates: pairs,
  repeated_defs: repeatedDefs,
};

if (json) {
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} else {
  process.stdout.write(`schema overlap: ${entries.length} unique schemas, ${report.compared_pairs} pairs, ${pairs.length} above ${min}\n`);
  process.stdout.write("\ntop pairs:\n");
  for (const pair of pairs.slice(0, 25)) {
    process.stdout.write(`  ${String(pair.property_overlap).padEnd(5)}  ${pair.left}  /  ${pair.right}  shared props ${pair.shared_properties}${pair.shared_defs.length ? `  defs ${pair.shared_defs.join(", ")}` : ""}\n`);
  }
  process.stdout.write("\nrepeated $defs:\n");
  for (const item of repeatedDefs.slice(0, 20)) process.stdout.write(`  ${item.name}  x${item.count}  ${item.identical ? "identical" : item.distinct_shapes + " shapes"}  ${item.owners.join(", ")}\n`);
}
