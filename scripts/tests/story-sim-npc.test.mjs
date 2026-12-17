import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * NPC generation is a seeded pure function of the catalog. These tests cover
 * the extracted module: replay, the adult floor and faction lookup.
 */

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { generateNpc } = require(`${scripts}/npc-generator.js`);
const { SimError } = require(`${scripts}/story-sim-utils.js`);

const faction = { id: "faction:kendo", slug: "kendo", name: "劍道社" };
const catalog = {
  traits: [
    { id: "brave", name: "勇敢", group: "personality", opposite: null },
    { id: "adult-desire", name: "成人傾向", group: "adult:desire" },
  ],
  skills: [{ id: "sword", name: "劍術", levels: ["basic", "advanced"] }],
  places: [{ id: "place:school" }],
  factions: [faction],
  factionById: new Map([[faction.id, faction]]),
  factionBySlug: new Map([[faction.slug, faction]]),
  desires: [{ id: "belonging", name: "歸屬" }],
  species: [],
};

describe("npc generation", () => {
  it("replays the same person for the same seed", () => {
    assert.deepEqual(generateNpc(catalog, { seed: 5, age: 18 }), generateNpc(catalog, { seed: 5, age: 18 }));
  });

  it("keeps adult body fields behind the age floor", () => {
    const minor = generateNpc(catalog, { seed: 5, age: 17 });
    const adult = generateNpc(catalog, { seed: 5, age: 18 });
    assert.equal(minor.body.bust_cm, undefined);
    assert.equal(typeof adult.body.bust_cm, "number");
  });

  it("never assigns an adult term as a personality trait", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const state = generateNpc(catalog, { seed, age: 18 });
      assert.ok(!state.static_traits.some((entry) => entry.trait_slug === "adult-desire"));
    }
  });

  it("accepts a known faction and refuses an unknown one", () => {
    const state = generateNpc(catalog, { seed: 1, age: 18, faction: "kendo" });
    assert.ok(state.dynamic_traits.some((entry) => entry.kind === "faction-role" && entry.target_id === faction.id));
    assert.throws(() => generateNpc(catalog, { seed: 1, age: 18, faction: "nope" }), SimError);
  });
});
