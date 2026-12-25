import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { lintSchema, lintTree } from "../check-oh-story-schemas.mjs";
import { defaultDiffBase, diffScope, loadGuideGlossary } from "../schema-guide-rules.mjs";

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

describe("L009 full-key-path guide words", () => {
  const glossary = loadGuideGlossary();
  const fp = "oh-story/premise/v1#/properties/sections/properties/direction";
  const scope = new Set([fp]);
  const clean = JSON.parse(readFileSync("packages/knowledge/oh-story/skills/story-proposal/references/data/premise.schema.json", "utf8"));
  const withEnum = JSON.parse(JSON.stringify(clean));
  withEnum.properties.sections.properties.direction.enum = ["tragic", "comic"];
  const withRequired = JSON.parse(JSON.stringify(clean));
  withRequired.properties.sections.required = ["direction"];

  it("allows a newly edited guide path to declare a reviewed enum", () => {
    const findings = lintSchema(withEnum, "premise.schema.json", { glossary, scope });
    assert.equal(findings.filter((f) => f.rule === "L009" && f.message.includes("enum")).length, 0);
  });

  it("fails when a newly edited guide path becomes required", () => {
    const findings = lintSchema(withRequired, "premise.schema.json", { glossary, scope });
    assert.equal(findings.filter((f) => f.rule === "L009" && f.message.includes("required")).length, 1);
  });

  it("passes when the same guide path stays open and optional", () => {
    assert.deepEqual(lintSchema(clean, "premise.schema.json", { glossary, scope }), []);
  });

  it("enforces L009 on the current diff scope without legacy debt", () => {
    const base = defaultDiffBase();
    const { scope: changed } = diffScope("packages/knowledge/oh-story", base);
    assert.deepEqual(lintTree("packages/knowledge/oh-story", { glossary, scope: changed })
      .filter((f) => f.rule === "L009"), []);
  });
});
