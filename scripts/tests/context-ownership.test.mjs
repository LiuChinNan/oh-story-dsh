import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

/**
 * The context map is an architecture hypothesis: every $defs in the shared
 * Oh Story core schema has exactly one owning context. It is tooling data, not
 * a shipped skill asset.
 */

const root = resolve(import.meta.dirname, "..", "..");
const map = JSON.parse(readFileSync(join(root, "scripts/schema-contexts.json"), "utf8"));
const core = JSON.parse(
  readFileSync(join(root, "packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);

const definitions = Object.keys(core.$defs ?? {});
const declared = map.contexts;
const ownership = map.ownership;

function ownersByName() {
  const seen = new Map();
  const duplicates = [];
  for (const [context, names] of Object.entries(ownership)) {
    for (const name of names) {
      if (seen.has(name)) duplicates.push(`${name}: ${seen.get(name)} and ${context}`);
      else seen.set(name, context);
    }
  }
  return { seen, duplicates };
}

test("every context is declared and owns at least one definition", () => {
  for (const context of Object.keys(ownership)) {
    assert.ok(declared.includes(context), `undeclared context "${context}"`);
  }
  for (const context of declared) {
    assert.ok(ownership[context]?.length > 0, `declared context "${context}" owns nothing`);
  }
});

test("every definition has exactly one owner", () => {
  const { seen, duplicates } = ownersByName();
  assert.deepEqual(duplicates, []);
  for (const name of definitions) assert.ok(seen.has(name), `"${name}" has no context owner`);
});

test("the map has no stale definitions", () => {
  const { seen } = ownersByName();
  for (const name of seen.keys()) {
    assert.ok(definitions.includes(name), `"${name}" is mapped but absent from core.schema.json`);
  }
});

test("context counts sum to the definition count", () => {
  const total = declared.reduce((sum, context) => sum + ownership[context].length, 0);
  assert.equal(total, definitions.length);
});
