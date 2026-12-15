#!/usr/bin/env node
/* global process */
/**
 * Audit property naming across every Oh Story JSON Schema.
 *
 * It reports, rather than renames:
 *   collision   one property name carrying several shapes across kinds
 *   synonym     several property names sharing one glossary meaning
 *   plural      a singular and a plural name both in use
 *   banned      a generic word the schema linter already rejects
 *
 * Usage:
 *   node scripts/audit-schema-naming.mjs [--json] [--name <property>]
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const bundle = join(root, "packages", "knowledge", "oh-story");
const glossaryPath = join(bundle, "shared", "references", "data", "field-glossary.json");

// Piping into head is normal; do not crash on the closed pipe.
process.stdout.on("error", (error) => { if (error.code === "EPIPE") process.exit(0); throw error; });

const args = process.argv.slice(2);
const json = args.includes("--json");
const nameIndex = args.indexOf("--name");
const onlyName = nameIndex >= 0 ? args[nameIndex + 1] : undefined;

const BANNED = new Set(["data", "info", "content", "value", "meta", "payload", "manager", "helper"]);
// The document discriminator changes per kind by design.
const EXEMPT = new Set(["kind", "entries", "source", "action", "effects"]);

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function shapeOf(node) {
  const parts = [];
  if (node.const !== undefined) parts.push("const:" + JSON.stringify(node.const));
  if (Array.isArray(node.enum)) parts.push("enum:" + node.enum.join("|"));
  if (node.type !== undefined) parts.push("type:" + (Array.isArray(node.type) ? node.type.join("|") : node.type));
  if (node.$ref !== undefined) parts.push("ref:" + node.$ref);
  if (Array.isArray(node.oneOf)) parts.push("oneOf:" + node.oneOf.map((item) => item.$ref ?? item.type ?? "?").join("|"));
  if (Array.isArray(node.anyOf)) parts.push("anyOf:" + node.anyOf.map((item) => item.$ref ?? item.type ?? "?").join("|"));
  if (node.items !== undefined) parts.push("items:" + shapeOf(node.items));
  return parts.length ? parts.join(",") : "any";
}

const occurrences = new Map();
const kindFiles = new Map();

function visitProperties(node, kind, file, pathParts) {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((item, index) => visitProperties(item, kind, file, [...pathParts, String(index)]));
    return;
  }
  if (node.properties !== undefined && typeof node.properties === "object") {
    for (const [name, child] of Object.entries(node.properties)) {
      if (child === null || typeof child !== "object") continue;
      const where = `${file}#${pathParts.concat(name).join(".")}`;
      if (!occurrences.has(name)) occurrences.set(name, new Map());
      occurrences.get(name).set(where, { kind, path: pathParts.concat(name).join("."), shape: shapeOf(child) });
      visitProperties(child, kind, file, [...pathParts, name]);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "properties") continue;
    visitProperties(value, kind, file, [...pathParts, key]);
  }
}

for (const file of walk(bundle).filter((name) => name.endsWith(".schema.json")).sort()) {
  let schema;
  try {
    schema = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    continue;
  }
  const match = /^oh-story\/([a-z0-9-]+)\/v1$/.exec(schema.$id ?? "");
  const kind = match ? match[1] : relative(bundle, file);
  kindFiles.set(kind, relative(bundle, file));
  visitProperties(schema, kind, relative(bundle, file), []);
}

const collisions = [];
const pluracs = [];
for (const [name, places] of occurrences) {
  const shapes = new Map();
  for (const place of places.values()) {
    if (!shapes.has(place.shape)) shapes.set(place.shape, []);
    shapes.get(place.shape).push(place);
  }
  const kinds = new Set([...places.values()].map((place) => place.kind));
  if (!EXEMPT.has(name) && shapes.size > 1 && kinds.size > 1) {
    collisions.push({
      name,
      kinds: [...kinds].sort(),
      shapes: [...shapes.entries()].map(([shape, list]) => ({ shape, count: list.length, example: `${list[0].kind} ${list[0].path}` })),
    });
  }
  if (name.endsWith("s") && occurrences.has(name.slice(0, -1))) {
    pluracs.push({ singular: name.slice(0, -1), plural: name });
  }
}

const glossary = JSON.parse(readFileSync(glossaryPath, "utf8")).fields ?? {};
const byMeaning = new Map();
for (const [name, entry] of Object.entries(glossary)) {
  if (typeof entry?.zh !== "string") continue;
  if (!byMeaning.has(entry.zh)) byMeaning.set(entry.zh, []);
  byMeaning.get(entry.zh).push(name);
}
const synonyms = [...byMeaning.entries()]
  .filter(([, names]) => names.length > 1)
  .map(([meaning, names]) => ({ meaning, names: names.sort() }));

const banned = [...occurrences.keys()].filter((name) => BANNED.has(name)).sort();

const report = {
  schema: "schema-naming-audit/v1",
  kinds: kindFiles.size,
  property_names: occurrences.size,
  collisions: collisions.sort((a, b) => b.shapes.length - a.shapes.length || a.name.localeCompare(b.name)),
  synonyms: synonyms.sort((a, b) => a.meaning.localeCompare(b.meaning)),
  plural_pairs: pluracs.sort((a, b) => a.singular.localeCompare(b.singular)),
  banned,
};

if (json) {
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
} else {
  process.stdout.write(`schema naming audit: ${report.kinds} kinds, ${report.property_names} property names\n`);
  process.stdout.write(`\ncollisions (${report.collisions.length}):\n`);
  for (const item of report.collisions.slice(0, onlyName ? undefined : 25)) {
    if (onlyName && item.name !== onlyName) continue;
    process.stdout.write(`  ${item.name}  ${item.shapes.length} shapes  ${item.kinds.join(", ")}\n`);
    for (const shape of item.shapes) process.stdout.write(`    ${shape.shape}  x${shape.count}  ${shape.example}\n`);
  }
  process.stdout.write(`\nsynonyms from the glossary (${report.synonyms.length}):\n`);
  for (const item of report.synonyms) process.stdout.write(`  ${item.names.join(" / ")}  <- ${item.meaning}\n`);
  process.stdout.write(`\nplural pairs (${report.plural_pairs.length}): ${report.plural_pairs.map((item) => `${item.singular}/${item.plural}`).join(", ")}\n`);
  process.stdout.write(`banned words (${report.banned.length}): ${report.banned.join(", ")}\n`);
}
