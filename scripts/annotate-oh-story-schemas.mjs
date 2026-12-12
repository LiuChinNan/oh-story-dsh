#!/usr/bin/env node
/* global process */
/**
 * Fill every JSON Schema property with a bilingual description and, where the
 * glossary declares a closed set, a representative enum.
 *
 * The glossary is the single source: packages/knowledge/oh-story/shared/
 * references/data/field-glossary.json. Each entry is { zh, en, enum? }.
 *
 * Usage:
 *   node scripts/annotate-oh-story-schemas.mjs            # dry run, report gaps
 *   node scripts/annotate-oh-story-schemas.mjs --check    # exit 1 on a gap
 *   node scripts/annotate-oh-story-schemas.mjs --apply    # write the schemas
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
const fields = glossary.fields ?? {};

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const missing = new Set();
const badBilingual = new Set();
let annotated = 0;
let enumed = 0;

function isBilingual(text) {
  return /[\u3400-\u9fff]/u.test(text) && /[A-Za-z]/.test(text);
}

function visit(node) {
  if (Array.isArray(node)) {
    node.forEach(visit);
    return;
  }
  if (node === null || typeof node !== "object") return;
  if (node.properties !== undefined && typeof node.properties === "object") {
    for (const [name, property] of Object.entries(node.properties)) {
      if (property === null || typeof property !== "object") continue;
      const entry = fields[name];
      if (entry !== undefined) {
        property.description = entry.zh + " / " + entry.en;
        annotated += 1;
      } else if (property.description === undefined) {
        missing.add(name);
      }
      if (property.description !== undefined && !isBilingual(property.description)) badBilingual.add(name);
      if (entry?.enum !== undefined && property.enum === undefined && property.const === undefined
        && property.$ref === undefined && (property.type === undefined || property.type === "string")) {
        property.enum = [...entry.enum];
        enumed += 1;
      }
    }
  }
  for (const value of Object.values(node)) visit(value);
}

const files = walk(bundle).filter((file) => file.endsWith(".schema.json")).sort();
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const schema = JSON.parse(text);
  visit(schema);
  const next = JSON.stringify(schema, null, 2) + "\n";
  if (apply && next !== text) writeFileSync(file, next);
}

process.stdout.write("schemas " + files.length + "  annotated " + annotated + "  enums " + enumed
  + "  missing names " + missing.size + "  not bilingual " + badBilingual.size + "\n");
if (missing.size > 0) {
  process.stdout.write("missing: " + [...missing].sort().join(", ") + "\n");
}
if (badBilingual.size > 0) {
  process.stdout.write("not bilingual: " + [...badBilingual].sort().join(", ") + "\n");
}
if (check && (missing.size > 0 || badBilingual.size > 0)) process.exit(1);
