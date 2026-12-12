import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { lintSchema, lintTree } from "../check-oh-story-schemas.mjs";

describe("Oh Story schema lint", () => {
  it("passes the real tree", () => {
    assert.deepEqual(lintTree("packages/knowledge/oh-story"), []);
  });

  it("catches each naming rule", () => {
    const bad = {
      $id: "story-bad/v1",
      type: "object",
      required: ["schema_version"],
      properties: {
        schema_version: { const: 1 },
        kind: { const: "bad" },
        Bad_Field: { type: "string" },
        data: { type: "object", properties: { x: { type: "string" } } },
      },
      $defs: {
        lower: { $ref: "#/$defs/missing" },
      },
    };
    const rules = new Set(lintSchema(bad).map((finding) => finding.rule));
    for (const rule of ["L001", "L002", "L003", "L004", "L005", "L006", "L007", "L008"]) {
      assert.ok(rules.has(rule), rule);
    }
  });

  it("honours a declared naming exception but still checks structure", () => {
    const declared = {
      $id: "story-sim/example.schema.json",
      "x-naming-exception": "camelCase tool payload",
      type: "object",
      properties: { schemaVersion: { type: "integer", description: "payload version" } },
    };
    assert.deepEqual(lintSchema(declared).map((finding) => finding.rule), ["L005"]);
  });
});
