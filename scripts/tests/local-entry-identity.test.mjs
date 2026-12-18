import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The cross-domain rule: only ids that identify a thing across documents are
 * x-tags. World sub-entries and a chapter-card beat are addressed inside one
 * parent document, so they stay Identifier until something else references them.
 */

const world = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json"), "utf8"));
const ledger = JSON.parse(readFileSync(resolve("scripts/schema-id-identities.json"), "utf8"));

const LOCAL = [
  "world#$.$defs.World.Law.id",
  "world#$.$defs.World.Mechanic.id",
  "world#$.$defs.World.AdultPlace.id",
  "world#$.$defs.World.AdultInstitution.id",
  "chapter-card#$.$defs.ChapterCard.Beat.id",
];

describe("local entry identity", () => {
  it("does not type a parent-scoped id as XTagId", () => {
    for (const name of ["World.Law", "World.Mechanic", "World.AdultPlace", "World.AdultInstitution"]) {
      assert.notEqual(world.$defs[name].properties.id.$ref, "oh-story/core/v1#/$defs/XTagId", name);
    }
  });

  it("records each local id with a non-cross-domain reason", () => {
    for (const key of LOCAL) {
      assert.ok(ledger.sites[key], key);
      assert.match(ledger.sites[key].reason, /非跨領域|區域/u, key);
    }
  });
});
