import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The world slice of the antqueen demo fixture: one trimmed world document and one
 * trimmed faction document, both produced by bible.js. The world document links to
 * an external Review.Document; the faction document has no review slot.
 */

const STORY = resolve("scripts/demo-fixtures/story");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const dataOf = (file) =>
  JSON.parse(
    readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", file), "utf8")
  );
const worldSchema = dataOf("world.schema.json");
const factionSchema = dataOf("faction.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };

const read = (relativePath) => JSON.parse(readFileSync(join(STORY, "antqueen-world", relativePath), "utf8"));
const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", refs);

describe("demo fixture: the trimmed world and faction documents", () => {
  it("validates the world document and its external ledger", () => {
    const world = read("settings/world/總綱.json");
    assert.deepEqual(validate(worldSchema, world), []);
    assert.match(String(world.sections.review_id), /^review:/u);
  });

  it("validates the faction document", () => {
    const faction = read("settings/factions/江戸氏一族.json");
    assert.deepEqual(validate(factionSchema, faction), []);
  });
});
