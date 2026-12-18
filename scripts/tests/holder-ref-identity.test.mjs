import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require("../../packages/knowledge/oh-story/shared/scripts/json-schema.js");

const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const WRITE = resolve("packages/knowledge/oh-story/skills/story-long-write/references/data");

function load(dir, name) {
  return JSON.parse(readFileSync(join(dir, name), "utf8"));
}

const CORE = load(SHARED, "core.schema.json");
const CHARACTER = load(SHARED, "character.module.schema.json");
const REPORT = load(WRITE, "knowledge-report.schema.json");
const REFS = { "oh-story/core/v1": CORE };

function check(defs, name, value) {
  const schema = { $defs: defs, $ref: `#/$defs/${name}` };
  return jsonSchema.validate(schema, value, schema, "$", REFS);
}

describe("holder references use one Ref form", () => {
  it("accepts character and faction refs in Fact holder lists", () => {
    assert.deepEqual(check(CORE.$defs, "Fact", {
      holder_ids: ["character:aya", "faction:mirror-house"],
      hidden_from_ids: ["character:aya"],
    }), []);
  });

  it("rejects a bare x-tag in Fact holder lists", () => {
    const errors = check(CORE.$defs, "Fact", { holder_ids: ["0123456789abcdef"] });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /holder_ids/);
  });

  it("accepts a Ref in Character.HoldingSecret.hidden_from_ids", () => {
    assert.deepEqual(check(CHARACTER.$defs, "Character.HoldingSecret", {
      fact_id: "F001",
      hidden_from_ids: ["character:aya"],
    }), []);
  });

  it("rejects a bare x-tag in Character.HoldingSecret.hidden_from_ids", () => {
    const errors = check(CHARACTER.$defs, "Character.HoldingSecret", {
      fact_id: "F001",
      hidden_from_ids: ["0123456789abcdef"],
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /hidden_from_ids/);
  });
});

describe("knowledge report names participants apart from knowers", () => {
  it("has participants and known_by, and no characters field", () => {
    const factEvent = REPORT.$defs["KnowledgeReport.FactEvent"];
    assert.ok(factEvent.properties.participants);
    assert.ok(factEvent.properties.known_by);
    assert.equal(factEvent.properties.characters, undefined);
    assert.ok(factEvent.required.includes("participants"));
  });
});
