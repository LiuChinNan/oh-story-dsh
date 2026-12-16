/* global console */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

/**
 * Companion to module-ownership.test.mjs: the ownership map says who owns each
 * core $defs; this test checks the dependency graph that ownership implies.
 * Every `#/$defs/<Name>` (and its absolute `oh-story/core/v1#/$defs/<Name>`
 * spelling, which resolves to the same document) whose target belongs to a
 * different module becomes one edge (source module -> target module).
 * Invariants: every referenced $defs has an owner, `kernel` has no outgoing
 * edge (it is the sink every module may depend on), and the module graph
 * has no cycle.
 */

const root = resolve(import.meta.dirname, "..", "..");
const map = JSON.parse(readFileSync(join(root, "scripts/schema-modules.json"), "utf8"));
const core = JSON.parse(
  readFileSync(join(root, "packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);

const definitions = core.$defs ?? {};
const SELF_ID = core.$id ?? "oh-story/core/v1";

function ownerByName() {
  const owners = new Map();
  for (const [moduleName, names] of Object.entries(map.ownership)) {
    for (const name of names) owners.set(name, moduleName);
  }
  return owners;
}

const owners = ownerByName();

function unescapeToken(token) {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** Resolve a local pointer inside core.schema.json; returns the def name when the pointer targets $defs. */
function defNameFromPointer(pointer) {
  const raw = pointer.startsWith("#") ? pointer.slice(1) : pointer;
  if (!raw.startsWith("/$defs/")) return null;
  const parts = raw.slice("/$defs/".length).split("/");
  const name = parts.map(unescapeToken);
  // $defs keys are plain names (may contain dots); a pointer deeper than one segment is not a def root.
  if (name.length !== 1) return null;
  return name[0];
}

/** Collect every $ref string inside a value. */
function collectRefs(node, out) {
  if (Array.isArray(node)) {
    for (const item of node) collectRefs(item, out);
    return;
  }
  if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string") out.push(value);
      else collectRefs(value, out);
    }
  }
}

/**
 * Build module-level edges from core $defs references.
 * Returns { edges: Map<"src->dst", {count, examples:Set}>, unowned: [{from, to}], unknown: [...] }.
 */
function buildGraph() {
  const edges = new Map();
  const unowned = [];
  const unknown = [];
  for (const [fromDef, body] of Object.entries(definitions)) {
    const refs = [];
    collectRefs(body, refs);
    const fromMod = owners.get(fromDef); // may be undefined; ownership test covers that
    for (const ref of refs) {
      const hash = ref.indexOf("#");
      const idPart = hash === -1 ? ref : ref.slice(0, hash);
      const pointer = hash === -1 ? "" : ref.slice(hash);
      if (idPart !== "" && idPart !== SELF_ID) continue; // external document, not part of this graph
      const toDef = defNameFromPointer(pointer);
      if (toDef === null) continue;
      if (!(toDef in definitions)) {
        unknown.push({ from: fromDef, to: toDef });
        continue;
      }
      const toMod = owners.get(toDef);
      if (toMod === undefined) {
        unowned.push({ from: fromDef, to: toDef });
        continue;
      }
      if (fromMod === undefined || fromMod === toMod) continue; // no module edge
      const key = `${fromMod}->${toMod}`;
      let edge = edges.get(key);
      if (!edge) {
        edge = { from: fromMod, to: toMod, count: 0, examples: new Set() };
        edges.set(key, edge);
      }
      edge.count += 1;
      if (edge.examples.size < 3) edge.examples.add(`${fromDef} -> ${toDef}`);
    }
  }
  return { edges, unowned, unknown };
}

const { edges, unowned, unknown } = buildGraph();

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
    "references to $defs that do not exist in core.schema.json"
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
