import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The tracking-replay slice of the antqueen demo fixture: a base Character.State
 * plus a chapter-ordered DeltaLog. Replaying at a chapter boundary must be a pure
 * projection: later deltas stay invisible, a remove names one entry, and the base
 * state is never mutated.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-tracking-replay");
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const require = createRequire(import.meta.url);
const sim = require(join(SCRIPTS, "story-sim.js"));
const jsonSchema = require(join(SCRIPTS, "json-schema.js"));
const catalog = sim.loadCatalog();
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };

const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
// Character.Profile/State/DeltaLog are owned by the character module fragment, not core;
// validating against core.$defs used to be vacuous (undefined schema accepts anything).
const characterModule = refs["oh-story/module/character/v1"];
const validate = (definition, value) => jsonSchema.validate(definition, value, characterModule, "$", refs);
const skillsOf = (person) => Object.fromEntries(person.dynamic_traits.map((entry) => [entry.target_slug, entry.level]));

describe("demo fixture: full delta replay", () => {
  it("validates the profile, the base state and the delta log", () => {
    assert.deepEqual(validate(characterModule.$defs["Character.Profile"], read("settings/characters/asakura-yuma.json")), []);
    assert.deepEqual(validate(characterModule.$defs["Character.State"], read("tracking/personal/d14a0345d6a41c15.json")), []);
    assert.deepEqual(validate(characterModule.$defs["Character.DeltaLog"], read("tracking/changes.json")), []);
  });

  it("replays only the deltas up to the chapter", () => {
    const person = sim.snapshotPerson(read("tracking/personal/d14a0345d6a41c15.json"), read("tracking/changes.json"), 8, catalog);
    assert.deepEqual(skillsOf(person), { japanese: 2, martial: 1 });
    assert.equal(person.chapter, 8);
    assert.equal(person.is_adult, true);
  });

  it("a remove names the entry, not the first of its kind", () => {
    const person = sim.snapshotPerson(read("tracking/personal/d14a0345d6a41c15.json"), read("tracking/changes.json"), 12, catalog);
    const skills = skillsOf(person);
    assert.equal(skills.martial, undefined, "被點名的 martial 要移除");
    assert.equal(skills.japanese, 2, "同 kind 的其他技能不能一起消失");
    assert.equal(skills.charm, 1);
  });

  it("keeps the base state unchanged and the projection repeatable", () => {
    const base = read("tracking/personal/d14a0345d6a41c15.json");
    const before = JSON.stringify(base);
    const first = sim.snapshotPerson(base, read("tracking/changes.json"), 12, catalog);
    const second = sim.snapshotPerson(base, read("tracking/changes.json"), 12, catalog);
    assert.equal(JSON.stringify(base), before);
    assert.deepEqual(first, second);
  });
});
