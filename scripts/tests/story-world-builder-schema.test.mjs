import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
const input = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-world-builder/references/data/story-world-builder-input.schema.json"), "utf8"));
const output = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-world-builder/references/data/story-world-builder-output.schema.json"), "utf8"));

function errorsOf(schema, document) {
  return jsonSchema.validate(schema, document, schema, "$", refs);
}

describe("story-world-builder input schema", () => {
  it("accepts a minimal request and a full world brief", () => {
    assert.deepEqual(errorsOf(input, { schema_version: 1, kind: "story-world-builder-input", request: "建一所高中" }), []);
    assert.deepEqual(errorsOf(input, {
      schema_version: 1,
      kind: "story-world-builder-input",
      request: "建一所高中",
      book: "books/academy",
      args: {
        root_place: "academy",
        depth: 3,
        factions: [{ name: "kendo", stance: "rival" }, { name: "literature" }],
        protagonists: [{ name: "林晚", want: "找到舊校徽" }],
        apply: false,
      },
    }), []);
  });

  it("rejects a missing request or a wrong kind", () => {
    assert.ok(errorsOf(input, { schema_version: 1, kind: "story-world-builder-input" }).length > 0);
    assert.ok(errorsOf(input, { schema_version: 1, kind: "story-concept-input", request: "x" }).length > 0);
  });

  it("rejects an out-of-range depth and an unknown faction stance", () => {
    const base = { schema_version: 1, kind: "story-world-builder-input", request: "x" };
    assert.ok(errorsOf(input, { ...base, args: { depth: 0 } }).length > 0);
    assert.ok(errorsOf(input, { ...base, args: { depth: 6 } }).length > 0);
    assert.ok(errorsOf(input, { ...base, args: { factions: [{ name: "kendo", stance: "friendly" }] } }).length > 0);
  });

  it("rejects unknown keys", () => {
    assert.ok(errorsOf(input, { schema_version: 1, kind: "story-world-builder-input", request: "x", extra: 1 }).length > 0);
    assert.ok(errorsOf(input, { schema_version: 1, kind: "story-world-builder-input", request: "x", args: { gap: 1 } }).length > 0);
  });
});

describe("story-world-builder output schema", () => {
  it("accepts an ok report with counts and conflicts", () => {
    assert.deepEqual(errorsOf(output, {
      schema_version: 1,
      kind: "story-world-builder-output",
      run_status: "ok",
      summary: "4 個地點、2 個派閥、3 個角色、1 件道具。",
      counts: { places: 4, factions: 2, characters: 3, items: 1, species: 0 },
      conflicts: ["劍道社與文學社都宣稱擁有舊校徽。"],
      artifacts: ["outline/world/places.json"],
    }), []);
  });

  it("accepts needs_input with core questions", () => {
    assert.deepEqual(errorsOf(output, {
      schema_version: 1,
      kind: "story-world-builder-output",
      run_status: "needs_input",
      summary: "缺地點層數。",
      questions: [{ id: "depth", question: "校園要幾層？", options: ["2", "3"], suggested: "3" }],
    }), []);
  });

  it("rejects an unknown status, a bad question and undefined counts", () => {
    const base = { schema_version: 1, kind: "story-world-builder-output", summary: "x" };
    assert.ok(errorsOf(output, { ...base, run_status: "done" }).length > 0);
    assert.ok(errorsOf(output, { ...base, run_status: "needs_input", questions: [{ id: "q" }] }).length > 0);
    assert.ok(errorsOf(output, { ...base, run_status: "ok", counts: { places: -1 } }).length > 0);
    assert.ok(errorsOf(output, { ...base, run_status: "ok", counts: { castles: 1 } }).length > 0);
  });
});
