import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

/**
 * The module map is an architecture hypothesis: every $defs in the shared
 * Oh Story core schema has exactly one owning module. It is tooling data, not
 * a shipped skill asset. These are schema modules, not DDD bounded contexts.
 */

const root = resolve(import.meta.dirname, "..", "..");
const map = JSON.parse(readFileSync(join(root, "scripts/schema-modules.json"), "utf8"));
const core = JSON.parse(
  readFileSync(join(root, "packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);

const definitions = Object.keys(core.$defs ?? {});
const declared = map.modules;
const ownership = map.ownership;

function ownersByName() {
  const seen = new Map();
  const duplicates = [];
  for (const [moduleName, names] of Object.entries(ownership)) {
    for (const name of names) {
      if (seen.has(name)) duplicates.push(`${name}: ${seen.get(name)} and ${moduleName}`);
      else seen.set(name, moduleName);
    }
  }
  return { seen, duplicates };
}

test("every module is declared and owns at least one definition", () => {
  for (const moduleName of Object.keys(ownership)) {
    assert.ok(declared.includes(moduleName), `undeclared module "${moduleName}"`);
  }
  for (const moduleName of declared) {
    assert.ok(ownership[moduleName]?.length > 0, `declared module "${moduleName}" owns nothing`);
  }
});

test("every definition has exactly one owner", () => {
  const { seen, duplicates } = ownersByName();
  assert.deepEqual(duplicates, []);
  for (const name of definitions) assert.ok(seen.has(name), `"${name}" has no module owner`);
});

test("the map has no stale definitions", () => {
  const { seen } = ownersByName();
  for (const name of seen.keys()) {
    assert.ok(definitions.includes(name), `"${name}" is mapped but absent from core.schema.json`);
  }
});

test("module counts sum to the definition count", () => {
  const total = declared.reduce((sum, moduleName) => sum + ownership[moduleName].length, 0);
  assert.equal(total, definitions.length);
});
