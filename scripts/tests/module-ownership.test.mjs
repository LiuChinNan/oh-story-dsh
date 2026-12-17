import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { definitionsOf } from "../schema-module-graph.mjs";

/**
 * The module map is an architecture hypothesis: every $defs of every module
 * schema document has exactly one owning module. It is tooling data, not a
 * shipped skill asset. These are schema modules, not DDD bounded contexts.
 */

const root = resolve(import.meta.dirname, "..", "..");
const map = JSON.parse(readFileSync(join(root, "scripts/schema-modules.json"), "utf8"));
const dataDir = join(root, "packages/knowledge/oh-story/shared/references/data");
const documents = readdirSync(dataDir)
  .filter((name) => name.endsWith(".schema.json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(dataDir, name), "utf8")));

const { defs, duplicates } = definitionsOf(documents);
const definitions = [...defs.keys()];
const declared = map.modules;
const ownership = map.ownership;

test("every module is declared and owns at least one definition", () => {
  for (const moduleName of Object.keys(ownership)) {
    assert.ok(declared.includes(moduleName), `undeclared module "${moduleName}"`);
  }
  for (const moduleName of declared) {
    assert.ok(ownership[moduleName]?.length > 0, `declared module "${moduleName}" owns nothing`);
  }
});

test("every definition has exactly one owner", () => {
  assert.deepEqual(duplicates, [], "a $defs name appears in more than one module document");
  const seen = new Set(Object.values(ownership).flat());
  for (const name of definitions) assert.ok(seen.has(name), `"${name}" has no module owner`);
});

test("the map has no stale definitions", () => {
  for (const name of Object.values(ownership).flat()) {
    assert.ok(definitions.includes(name), `"${name}" is mapped but absent from the module documents`);
  }
});

test("module counts sum to the definition count", () => {
  const total = declared.reduce((sum, moduleName) => sum + ownership[moduleName].length, 0);
  assert.equal(total, definitions.length);
});
