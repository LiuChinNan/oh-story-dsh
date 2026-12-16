import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

/**
 * The context labels are a semantic view over the module map, not a second
 * ownership authority. A module may serve more than one context only while it
 * is explicitly recorded as mixed debt in `context_notes`.
 */

const root = resolve(import.meta.dirname, "..", "..");
const map = JSON.parse(readFileSync(join(root, "scripts/schema-modules.json"), "utf8"));

const EXPECTED_CONTEXTS = [
  "fiction",
  "narrative",
  "simulation",
  "intimacy",
  "tracking",
  "review",
  "shared",
];

const contexts = map.contexts ?? {};
const notes = map.context_notes ?? {};
const declared = new Set(map.modules);

function modulesInContexts() {
  const seen = new Map();
  for (const [context, modules] of Object.entries(contexts)) {
    for (const moduleName of modules) {
      const owners = seen.get(moduleName) ?? [];
      owners.push(context);
      seen.set(moduleName, owners);
    }
  }
  return seen;
}

test("the context view declares the expected contexts", () => {
  assert.deepEqual(Object.keys(contexts).sort(), [...EXPECTED_CONTEXTS].sort());
});

test("every module appears in at least one context", () => {
  const seen = modulesInContexts();
  for (const moduleName of declared) {
    assert.ok(seen.has(moduleName), `module "${moduleName}" has no context`);
  }
});

test("every context lists known modules and is not empty", () => {
  for (const [context, modules] of Object.entries(contexts)) {
    assert.ok(modules.length > 0, `context "${context}" is empty`);
    for (const moduleName of modules) {
      assert.ok(declared.has(moduleName), `context "${context}" names unknown module "${moduleName}"`);
    }
  }
});

test("every module belongs to exactly one context", () => {
  const seen = modulesInContexts();
  const mixed = [...seen.entries()]
    .filter(([, owners]) => owners.length > 1)
    .map(([moduleName]) => moduleName)
    .sort();
  assert.deepEqual(mixed, [], "a module that serves two contexts must be split, not labelled twice");
  assert.deepEqual(Object.keys(notes), [], "context_notes is only for recorded mixed-module debt");
});
