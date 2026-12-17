/* global console */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { moduleEdges } from "../schema-module-graph.mjs";

/**
 * Companion to module-ownership.test.mjs: the ownership map says who owns each
 * $defs; this test checks the dependency graph that ownership implies. Every
 * `$ref` across module documents whose target belongs to a different module
 * becomes one edge (source module -> target module). Invariants: every
 * referenced $defs has an owner, `kernel` has no outgoing edge, and the module
 * graph has no cycle.
 */

const root = resolve(import.meta.dirname, "..", "..");
const map = JSON.parse(readFileSync(join(root, "scripts/schema-modules.json"), "utf8"));
const dataDir = join(root, "packages/knowledge/oh-story/shared/references/data");
const documents = readdirSync(dataDir)
  .filter((name) => name.endsWith(".schema.json"))
  .sort()
  .map((name) => JSON.parse(readFileSync(join(dataDir, name), "utf8")));

const { edges, unowned, unknown } = moduleEdges(documents, map.ownership);

function printEdgeMatrix() {
  console.log("module edge matrix (source -> target, ref count, example defs):");
  const sorted = [...edges.values()].sort(
    (a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)
  );
  if (sorted.length === 0) console.log("  (no cross-module edges)");
  for (const edge of sorted) {
    console.log(`  ${edge.from} -> ${edge.to}: ${edge.count} [${[...edge.examples].join("; ")}]`);
  }
}
printEdgeMatrix();

test("every referenced $defs has a module owner", () => {
  assert.deepEqual(
    unknown.map((e) => `${e.from} -> ${e.to}`),
    [],
    "references to $defs that no module document defines"
  );
  assert.deepEqual(
    unowned.map((e) => `${e.from} -> ${e.to}`),
    [],
    "referenced $defs without an owner in schema-modules.json"
  );
});

test("kernel has no outgoing module edge", () => {
  const outgoing = [...edges.values()]
    .filter((edge) => edge.from === "kernel")
    .map((edge) => `${edge.from} -> ${edge.to} [${[...edge.examples].join("; ")}]`);
  assert.deepEqual(outgoing, [], "kernel definitions must not reference other modules");
});

test("character has no module edge to simulation", () => {
  // Character.HistoryEntry applies effects through the shared `rules` grammar,
  // not through the simulation catalog. A character->simulation edge here means
  // a character definition reached a simulation-owned $defs directly.
  const direct = [...edges.values()]
    .filter((edge) => edge.from === "character" && edge.to === "simulation")
    .map((edge) => `${edge.from} -> ${edge.to} [${[...edge.examples].join("; ")}]`);
  assert.deepEqual(direct, [], "character must not depend on the simulation module");
});

test("the module dependency graph has no cycle", () => {
  const adjacency = new Map();
  for (const moduleName of map.modules) adjacency.set(moduleName, []);
  for (const edge of edges.values()) adjacency.get(edge.from).push(edge.to);

  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map(map.modules.map((moduleName) => [moduleName, WHITE]));
  const cycles = [];

  function dfs(node, stack) {
    color.set(node, GRAY);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      if (color.get(next) === GRAY) {
        const start = stack.indexOf(next);
        cycles.push([...stack.slice(start), next].join(" -> "));
      } else if (color.get(next) === WHITE) {
        dfs(next, stack);
      }
    }
    stack.pop();
    color.set(node, BLACK);
  }

  for (const moduleName of map.modules) {
    if (color.get(moduleName) === WHITE) dfs(moduleName, []);
  }
  assert.deepEqual(cycles, [], "cycle detected in the module dependency graph");
});
