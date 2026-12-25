#!/usr/bin/env node
/* global process */
/**
 * Check (or fill) Chinese descriptions on every Oh Story JSON Schema property.
 *
 * The full key path glossary is the single source:
 * packages/knowledge/oh-story/shared/references/data/field-glossary.json (schemaVersion 3).
 * Its keys are "$id#/<json-pointer>" and each entry is { layer, domain, persona,
 * realism, zh, examples? }, ordered by identity -> dramaturgy -> r18 -> ck3_shape.
 *
 * This tool never injects `enum`: closed lists are protocol contracts in the
 * schema itself, while glossary `examples` are illustrative guide words for
 * the AI writer.
 *
 * Usage:
 *   node scripts/annotate-oh-story-schemas.mjs            # dry run, report gaps
 *   node scripts/annotate-oh-story-schemas.mjs --check    # exit 1 on a gap
 *   node scripts/annotate-oh-story-schemas.mjs --apply    # write missing descriptions
 */

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const bundle = join(root, "packages", "knowledge", "oh-story");
const glossaryPath = join(bundle, "shared", "references", "data", "field-glossary.json");

const args = new Set(process.argv.slice(2));
const apply = args.has("--apply");
const check = args.has("--check");

const glossary = JSON.parse(readFileSync(glossaryPath, "utf8"));
if (glossary.schemaVersion !== 3) throw new Error("field-glossary.json must be schemaVersion 3");
const fields = glossary.fields ?? {};

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const missing = new Set();
const badChinese = new Set();
let annotated = 0;

function hasChinese(text) {
  return /[\u3400-\u9fff]/u.test(text);
}

function visit(node, pointer, $id) {
  if (node === null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    node.forEach((item, index) => visit(item, pointer + "[" + index + "]", $id));
    return;
  }
  if (node.properties !== undefined && typeof node.properties === "object") {
    for (const [name, property] of Object.entries(node.properties)) {
      if (property === null || typeof property !== "object") continue;
      const fullPath = $id + "#" + pointer + "/properties/" + name;
      const entry = fields[fullPath];
      if (entry === undefined) {
        missing.add(fullPath);
      } else if (typeof entry.zh !== "string" || !hasChinese(entry.zh)) {
        badChinese.add(fullPath);
      } else if (property.description === undefined) {
        property.description = entry.zh;
        annotated += 1;
      }
      if (property.description !== undefined && !hasChinese(property.description)) badChinese.add(fullPath);
      visit(property, pointer + "/properties/" + name, $id);
    }
  }
  for (const [name, child] of Object.entries(node.$defs ?? {})) {
    visit(child, "/$defs/" + name, $id);
  }
  for (const branch of ["allOf", "anyOf", "oneOf", "items"]) {
    if (node[branch]) visit(node[branch], pointer + "/" + branch, $id);
  }
}

const files = walk(bundle).filter((file) => file.endsWith(".schema.json")).sort();
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const schema = JSON.parse(text);
  if (typeof schema.$id !== "string") continue;
  visit(schema, "", schema.$id);
  const next = JSON.stringify(schema, null, 2) + "\n";
  if (apply && next !== text) writeFileSync(file, next);
}

process.stdout.write("schemas " + files.length + "  annotated " + annotated
  + "  missing full paths " + missing.size + "  not Chinese " + badChinese.size + "\n");
if (missing.size > 0) {
  process.stdout.write("missing: " + [...missing].sort().slice(0, 20).join(", ") + "\n");
}
if (badChinese.size > 0) {
  process.stdout.write("not Chinese: " + [...badChinese].sort().slice(0, 20).join(", ") + "\n");
}
if (check && (missing.size > 0 || badChinese.size > 0)) process.exit(1);
