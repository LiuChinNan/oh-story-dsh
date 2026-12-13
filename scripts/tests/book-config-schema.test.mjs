import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/json-schema.js"));
const schema = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/book-config.schema.json"),
  "utf8",
));

const errorsOf = (document) => jsonSchema.validate(schema, document);

describe("book-config schema", () => {
  it("accepts a minimal config and every spec language", () => {
    assert.deepEqual(errorsOf({ schema_version: 1, kind: "book-config" }), []);
    for (const language of ["en", "zh-CN", "zh-TW"]) {
      assert.deepEqual(errorsOf({ schema_version: 1, kind: "book-config", spec_language: language, spec_file_names: language }), []);
    }
  });

  it("rejects a wrong kind or schema_version", () => {
    assert.ok(errorsOf({ schema_version: 1, kind: "character" }).length > 0);
    assert.ok(errorsOf({ schema_version: 2, kind: "book-config" }).length > 0);
  });

  it("rejects an unknown layout or language", () => {
    assert.ok(errorsOf({ schema_version: 1, kind: "book-config", layout: "zh-CN" }).length > 0);
    assert.ok(errorsOf({ schema_version: 1, kind: "book-config", spec_language: "fr" }).length > 0);
    assert.ok(errorsOf({ schema_version: 1, kind: "book-config", spec_file_names: "ja" }).length > 0);
  });

  it("rejects unknown keys", () => {
    assert.ok(errorsOf({ schema_version: 1, kind: "book-config", welcome_guide: true }).length > 0);
  });
});
