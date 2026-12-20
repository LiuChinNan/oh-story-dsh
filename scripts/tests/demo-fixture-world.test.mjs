import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The world slice of the antqueen demo fixture: one trimmed world document and one
 * trimmed faction document, both produced by bible.js. Every kind that carries a
 * review slot — world and faction included — links to an external Review.Document
 * whose id is minted from the document's x-tag, never from its slug or file name.
 */

const STORY = resolve("scripts/demo-fixtures/story");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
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
const validateIn = (root, definition, value) => jsonSchema.validate(definition, value, root, "$", refs);
const ledgerIdOf = (reviewId) => String(reviewId).replace(/^review:/u, "");
const reviewDocument = () => refs["oh-story/module/review/v1"].$defs["Review.Document"];

describe("demo fixture: the trimmed world and faction documents", () => {
  it("validates the world document and its x-tag minted ledger", () => {
    const world = read("settings/world/總綱.json");
    assert.deepEqual(validate(worldSchema, world), []);
    assert.equal(world.id, mintXTag("world.id", "總綱"), "the world x-tag is what the local mint produces");
    const ledgerId = ledgerIdOf(world.sections.review_id);
    assert.equal(ledgerId, mintXTag("reviews.id", "world:" + world.id), "the ledger id is minted from the document x-tag");
    const ledger = read(`.story/reviews/world/${ledgerId}.json`);
    assert.equal(ledger.subject, "world:" + world.id, "the subject Ref names the x-tag, not the file name");
    assert.deepEqual(validateIn(refs["oh-story/module/review/v1"], reviewDocument(), ledger), []);
  });

  it("validates the faction document and its x-tag minted ledger", () => {
    const faction = read("settings/factions/江戸氏一族.json");
    assert.deepEqual(validate(factionSchema, faction), []);
    assert.equal(faction.id, mintXTag("factions.id", "江戸氏一族"), "the faction x-tag is what the local mint produces");
    const ledgerId = ledgerIdOf(faction.sections.review_id);
    assert.equal(ledgerId, mintXTag("reviews.id", "faction:" + faction.id));
    const ledger = read(`.story/reviews/faction/${ledgerId}.json`);
    assert.equal(ledger.subject, "faction:" + faction.id);
    assert.deepEqual(validateIn(refs["oh-story/module/review/v1"], reviewDocument(), ledger), []);
    assert.deepEqual(
      faction.sections.norms.map((row) => row.id),
      ["norm-001", "norm-002", "norm-003"],
      "norms keep file-local stable ids in source order"
    );
    assert.ok(faction.sections.norms.every((row) => row.statement.length > 0));
  });
});
