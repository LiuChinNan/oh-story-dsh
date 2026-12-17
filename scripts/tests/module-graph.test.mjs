import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { definitionsOf, moduleEdges } from "../schema-module-graph.mjs";

/**
 * Group fixtures for the module graph. The real tree is one core document
 * today; these fixtures are the two-document shape the split will produce, so
 * the ownership and edge rules are proven before any file moves.
 */

const core = {
  $id: "oh-story/core/v1",
  $defs: {
    "A.X": {
      properties: {
        local: { $ref: "#/$defs/B.Y" },
        external: { $ref: "oh-story/skill-io/v1#/$defs/InputCommon" },
        missing: { $ref: "oh-story/core/v1#/$defs/Gone.Z" },
        unowned: { $ref: "#/$defs/Loose.W" },
      },
    },
    "Loose.W": { type: "string" },
  },
};

const fragment = {
  $id: "oh-story/b/v1",
  "x-fragment": true,
  $defs: {
    "B.Y": { $ref: "oh-story/core/v1#/$defs/A.X" },
  },
};

const skillIo = {
  $id: "oh-story/skill-io/v1",
  $defs: { InputCommon: { type: "object" } },
};

const ownership = { a: ["A.X"], b: ["B.Y"] };

describe("module graph fixtures", () => {
  it("collects definitions across core and fragment documents", () => {
    const { defs, duplicates } = definitionsOf([core, fragment, skillIo]);
    assert.deepEqual([...defs.keys()].sort(), ["A.X", "B.Y", "Loose.W"]);
    assert.deepEqual(duplicates, []);
  });

  it("reports a name that two module documents both define", () => {
    const twin = { $id: "oh-story/c/v1", "x-fragment": true, $defs: { "B.Y": { type: "string" } } };
    const { duplicates } = definitionsOf([core, fragment, twin]);
    assert.deepEqual(duplicates, ["B.Y"]);
  });

  it("builds edges in both directions across documents", () => {
    const { edges } = moduleEdges([core, fragment, skillIo], ownership);
    assert.deepEqual([...edges.keys()].sort(), ["a->b", "b->a"]);
    assert.equal(edges.get("a->b").count, 1);
    assert.equal(edges.get("b->a").count, 1);
  });

  it("separates external refs from unknown and unowned refs", () => {
    const { unknown, unowned } = moduleEdges([core, fragment, skillIo], ownership);
    assert.deepEqual(unknown, [{ from: "A.X", to: "Gone.Z" }]);
    assert.deepEqual(unowned, [{ from: "A.X", to: "Loose.W" }]);
  });
});
