import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
  "utf8"
));

const refs = jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data"));
const errorsOf = (name, document) => jsonSchema.validate(core.$defs[name], document, core, "$", refs);

describe("StoryDate", () => {
  it("accepts every precision the ledger writes", () => {
    for (const date of ["2029", "2029-Q2", "2029-04", "2029-04-17", "2030-01-14"]) {
      assert.deepEqual(errorsOf("StoryDate", date), [], date);
    }
  });

  it("rejects a padded, impossible or malformed date", () => {
    for (const date of ["2029-4", "2029-13", "2029-Q5", "2029-04-17x", "29-04", "", 2029]) {
      assert.ok(errorsOf("StoryDate", date).length > 0, String(date));
    }
  });
});

describe("TimeSpan", () => {
  it("accepts an open span, a closed span and a qualifier", () => {
    assert.deepEqual(errorsOf("TimeSpan", { from: "2029-04" }), []);
    assert.deepEqual(errorsOf("TimeSpan", { from: "2029-04-17", to: "2029-04-18", qualifier: "深夜" }), []);
  });

  it("rejects a missing start, an unknown key and a bad date", () => {
    assert.ok(errorsOf("TimeSpan", { to: "2029-04-18" }).length > 0);
    assert.ok(errorsOf("TimeSpan", { from: "2029-04", chapter: 1 }).length > 0);
    assert.ok(errorsOf("TimeSpan", { from: "2029-13" }).length > 0);
    assert.ok(errorsOf("TimeSpan", { from: "2029-04", qualifier: "" }).length > 0);
  });
});
