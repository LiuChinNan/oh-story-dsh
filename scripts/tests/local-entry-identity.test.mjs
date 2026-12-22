import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * Nested world entries are x-tag addressed. The beat id is also
 * specified as an x-tag but is still pending because it is referenced across
 * documents; its ledger entry records that state. Beat now lives in the shared
 * narrative fragment, and Sequence is its container.
 */

const world = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json"), "utf8"));
const narrative = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/narrative.module.schema.json"), "utf8"));

describe("world sub-entry identity", () => {
  it("types the four nested world entries as XTagId", () => {
    for (const name of ["World.Law", "World.Mechanic", "World.AdultPlace", "World.AdultInstitution"]) {
      assert.equal(world.$defs[name].properties.id.$ref, "oh-story/core/v1#/$defs/XTagId", name);
    }
  });
});

describe("serial id naming", () => {
  it("names the beat serial id serial_id, not id", () => {
    const beat = narrative.$defs.Beat;
    assert.equal(beat.properties.id, undefined);
    assert.equal(beat.properties.serial_id.type, "string");
  });

  it("types the beat reveal as a fact reference with audience and chapter", () => {
    const perspective = narrative.$defs["Beat.Perspective"];
    assert.equal(narrative.$defs.Beat.properties.perspective.$ref, "#/$defs/Beat.Perspective");
    assert.equal(perspective.properties.reveal.$ref, "#/$defs/Beat.RevealMove");
    const move = narrative.$defs["Beat.RevealMove"];
    assert.equal(move.properties.fact_id.$ref, "oh-story/core/v1#/$defs/Ref");
    assert.deepEqual(move.properties.audience.enum, ["reader", "characters", "public"]);
    assert.ok(move.required.includes("at_chapter"));
    assert.equal(perspective.properties.viewpoint_id.$ref, "oh-story/core/v1#/$defs/CharacterRef");
    assert.equal(narrative.$defs.Beat.properties.viewpoint_id, undefined);
    assert.equal(narrative.$defs.Beat.properties.reveal, undefined);
    assert.equal(move.properties.holder_id.$ref, "oh-story/core/v1#/$defs/Ref");
  });
});
