import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The simulation slice of the antqueen demo fixture: a trimmed CK3-like catalog and one
 * character state that references it. The event option carries Effects, owned by the
 * `rules` module, so this fixture never needs the simulation catalog to type a history.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-simulation");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const intimacy = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/intimacy.schema.json"), "utf8")
);
const refs = { "oh-story/core/v1": core, "oh-story/intimacy/v1": intimacy };

const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const validate = (definition, value) => jsonSchema.validate(definition, value, core, "$", refs);

describe("demo fixture: the trimmed simulation catalog", () => {
  it("validates every catalog document as Catalog.Document", () => {
    for (const file of ["catalog/traits.json", "catalog/skills.json", "catalog/events.json"]) {
      assert.deepEqual(validate(core.$defs["Catalog.Document"], read(file)), [], file);
    }
  });

  it("types the event option effects as Effects", () => {
    const event = read("catalog/events.json").events[0];
    assert.equal(event.options[0].id, "accept");
    assert.deepEqual(validate(core.$defs.Effects, event.options[0].effects), []);
  });

  it("validates the character state and its catalog references", () => {
    const state = read("tracking/personal/d14a0345d6a41c15.json");
    assert.deepEqual(validate(core.$defs["Character.State"], state), []);
    const traitIds = new Set(read("catalog/traits.json").traits.map((trait) => trait.id));
    const skillIds = new Set(read("catalog/skills.json").skills.map((skill) => skill.id));
    for (const entry of state.static_traits) assert.ok(traitIds.has(entry.trait_slug), entry.trait_slug);
    for (const entry of state.dynamic_traits) assert.ok(skillIds.has(entry.target_slug), entry.target_slug);
  });
});
