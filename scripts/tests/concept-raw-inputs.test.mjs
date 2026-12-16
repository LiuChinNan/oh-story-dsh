import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const schema = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/skills/story-concept/references/data/concept.schema.json"),
  "utf8"
));

const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", {});
const minimal = {
  schema_version: 1,
  kind: "concept",
  id: "0123456789abcdef",
  topic: "母權社會",
  name: "露乳禮",
  type: "term",
  subtype: "ritual",
  user_prompts: ["雜項_發想_20261130-033732.md 行 36"],
  accepted_items: [],
  current_proposal: [],
  rejected_items: [],
  status: "draft",
};

describe("concept raw inputs", () => {
  it("is optional and keeps user_prompts as source pointers", () => {
    assert.deepEqual(errorsOf(minimal), []);
    assert.equal(schema.properties.user_prompts.items.type, "string");
  });

  it("keeps the author's words with their source", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      raw_inputs: [{ source: "雜項_發想_20261130-033732.md 行 36", text: "露乳是敬意的表現，不是羞辱。" }],
    }), []);
  });

  it("rejects an entry without text, an empty text and an unknown key", () => {
    assert.ok(errorsOf({ ...minimal, raw_inputs: [{ source: "x.md 行 1" }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, raw_inputs: [{ source: "x.md 行 1", text: "" }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, raw_inputs: [{ source: "x.md 行 1", text: "原文", at: "2029" }] }).length > 0);
  });
});
