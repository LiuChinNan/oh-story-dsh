import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The record's external id is the chapter number by explicit producer
 * approval. This keeps the schema and the identity ledger saying the same
 * thing: if either side starts minting a chapter x-tag, this test fails.
 */

const schema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-record.schema.json"), "utf8"));
const chapterCard = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json"), "utf8"));
const ledger = JSON.parse(readFileSync(resolve("scripts/schema-id-identities.json"), "utf8"));

describe("record chapter identity", () => {
  it("keeps the record id as a chapter coordinate, not an x-tag", () => {
    assert.equal(schema.properties.id.type, "string");
    assert.equal(schema.properties.id.$ref, undefined);
  });

  it("registers the approved exception with its reason", () => {
    const entry = ledger.sites["tracking-record#$.id"];
    assert.ok(entry, "tracking-record#$.id must stay registered");
    assert.equal(entry.identity, "identifier");
    assert.match(entry.reason, /批准/u);
    assert.match(entry.reason, /章號/u);
  });
});

describe("chapter card identity", () => {
  it("keeps the chapter card id as the chapter number, not an x-tag", () => {
    assert.equal(chapterCard.properties.id.type, "string");
    assert.equal(chapterCard.properties.id.$ref, undefined);
  });

  it("registers the same approved exception for the chapter card", () => {
    const entry = ledger.sites["chapter-card#$.id"];
    assert.ok(entry, "chapter-card#$.id must stay registered");
    assert.equal(entry.identity, "identifier");
    assert.match(entry.reason, /批准/u);
    assert.match(entry.reason, /章號/u);
  });
});
