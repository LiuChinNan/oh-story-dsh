import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * Nested world entries are x-tag addressed. The chapter-card beat id is also
 * specified as an x-tag but is still pending because it is referenced across
 * documents; its ledger entry records that state.
 */

const world = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json"), "utf8"));

describe("world sub-entry identity", () => {
  it("types the four nested world entries as XTagId", () => {
    for (const name of ["World.Law", "World.Mechanic", "World.AdultPlace", "World.AdultInstitution"]) {
      assert.equal(world.$defs[name].properties.id.$ref, "oh-story/core/v1#/$defs/XTagId", name);
    }
  });
});

describe("serial id naming", () => {
  it("names the chapter-card beat serial id serial_id, not id", () => {
    const card = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json"), "utf8"));
    const beat = card.$defs["ChapterCard.Beat"];
    assert.equal(beat.properties.id, undefined);
    assert.equal(beat.properties.serial_id.type, "string");
  });
});
