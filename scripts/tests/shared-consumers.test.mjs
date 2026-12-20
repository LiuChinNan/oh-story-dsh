import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assetIds, buildRefGraph, computeBundleConsumers, seedIds, transitiveClosure } from "./helpers/shared-consumers.mjs";

/**
 * Module fragments are distributed by usage, not to every skill. The manifest
 * consumer list is the single record of that decision; these fixtures prove the
 * closure rule and the real bundle pins the list.
 */

const a = { $id: "oh-story/module/a/v1", $defs: { A: { $ref: "oh-story/core/v1#/$defs/K" } } };
const b = { $id: "oh-story/module/b/v1", $defs: { B: { $ref: "oh-story/module/a/v1#/$defs/A" } } };
const c = { $id: "oh-story/module/c/v1", $defs: { C: { type: "string" } } };
const kernel = { $id: "oh-story/core/v1", $defs: { K: { type: "string" } } };

describe("shared consumer fixtures", () => {
  it("follows refs transitively and stops at unused documents", () => {
    const graph = buildRefGraph([a, b, c, kernel]);
    assert.deepEqual([...transitiveClosure(graph, ["oh-story/module/b/v1"])].sort(), [
      "oh-story/core/v1",
      "oh-story/module/a/v1",
      "oh-story/module/b/v1",
    ]);
    assert.deepEqual([...transitiveClosure(graph, ["oh-story/module/c/v1"])], ["oh-story/module/c/v1"]);
  });

  it("seeds only ids the shared tree knows", () => {
    const known = new Set(["oh-story/core/v1", "oh-story/module/a/v1"]);
    const seeds = seedIds(['require("./x"); // oh-story/module/a/v1 and oh-story/unknown/v1'], known);
    assert.deepEqual([...seeds], ["oh-story/module/a/v1"]);
  });
});

describe("real bundle consumers", () => {
  const bundle = "packages/knowledge/oh-story";
  const manifest = JSON.parse(readFileSync(bundle + "/shared/manifest.json", "utf8"));
  const consumers = computeBundleConsumers();
  const ids = assetIds();

  it("narrows every module fragment to the skills whose refs reach it", () => {
    for (const asset of manifest.assets.filter((item) => item.file.includes(".module.schema.json"))) {
      const id = ids.get(asset.file);
      const expected = [...consumers].filter(([, set]) => set.has(id)).map(([skill]) => skill).sort();
      assert.deepEqual([...asset.consumers].sort(), expected, asset.file);
    }
  });

  it("inherits the ids a carried shared script names, and only those", () => {
    // review-ledger.js 點名 oh-story/module/review/v1；被指定帶它每個 skill 就需要那份片段。
    const carried = manifest.assets.find((item) => item.file === "scripts/review-ledger.js");
    for (const skill of carried.consumers) {
      assert.ok(consumers.get(skill).has("oh-story/module/review/v1"), skill);
    }
    for (const skill of ["story-concept", "story-world-builder"]) {
      assert.ok(!consumers.get(skill).has("oh-story/module/review/v1"), skill);
    }
  });

  it("keeps kernel in every skill that references it, including concept and world-builder", () => {
    const core = manifest.assets.find((item) => item.file === "references/data/core.schema.json");
    const expected = [...consumers].filter(([, set]) => set.has("oh-story/core/v1")).map(([skill]) => skill).sort();
    assert.deepEqual([...core.consumers].sort(), expected);
    for (const skill of ["story-concept", "story-world-builder"]) assert.ok(core.consumers.includes(skill), skill);
  });
});
