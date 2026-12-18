import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * Place and Item already carry x-tag identity in the world module. This pins
 * it so a later schema edit cannot quietly downgrade them to a bare string.
 */

const world = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/world.module.schema.json"), "utf8"));

describe("place and item identity", () => {
  it("types Place.id and Item.id as XTagId", () => {
    for (const name of ["Place", "Item"]) {
      assert.equal(world.$defs[name].properties.id.$ref, "oh-story/core/v1#/$defs/XTagId", name);
    }
  });
});
