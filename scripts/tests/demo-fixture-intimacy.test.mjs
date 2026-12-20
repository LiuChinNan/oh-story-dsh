import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The intimacy slice of the antqueen demo fixture: adult vocabulary and a host slot.
 * All depicted actors are adult fictional characters; the adult boundary is declared
 * once at the book level, not re-checked per character or scene.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-intimacy");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const refs = jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data"));

const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const validate = (definition, value) => jsonSchema.validate(definition, value, core, "$", refs);

describe("demo fixture: the trimmed intimacy vocabulary", () => {
  it("validates the catalog; the adult gate is not repeated on it", () => {
    const catalog = read("catalog/intimacy-profiles.json");
    assert.deepEqual(validate(core.$defs["Catalog.Document"], catalog), []);
    assert.equal(catalog.adult_only, undefined);
    assert.equal(catalog.min_age, undefined);
    assert.ok(catalog.axes.length >= 4);
    assert.ok(catalog.profiles.length >= 2);
  });

  it("validates the character profile and its sexual slot", () => {
    const profile = read("settings/characters/淺倉悠真.json");
    assert.deepEqual(validate(core.$defs["Character.Profile"], profile), []);
    assert.ok(profile.sections.identity.age >= 18);
    assert.deepEqual(validate(core.$defs["Character.Sexual"], profile.sections.sexual), []);
  });

  it("validates the character state with the same sexual slot", () => {
    const state = read("tracking/personal/d14a0345d6a41c15.json");
    assert.deepEqual(validate(core.$defs["Character.State"], state), []);
    assert.deepEqual(validate(core.$defs["Character.Sexual"], state.sexual), []);
  });
});
