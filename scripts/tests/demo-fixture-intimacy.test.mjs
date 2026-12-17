import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The intimacy slice of the antqueen demo fixture: adult vocabulary, a host slot and
 * the hard age gate. All depicted actors are adult fictional characters, and the gate
 * is checked in code, not only in prose.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-intimacy");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const adult = require(resolve("packages/knowledge/oh-story/skills/story-bible/scripts/adult.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const intimacy = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/intimacy.schema.json"), "utf8")
);
const refs = { "oh-story/core/v1": core, "oh-story/intimacy/v1": intimacy };

const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const validate = (definition, value) => jsonSchema.validate(definition, value, core, "$", refs);

describe("demo fixture: the trimmed intimacy vocabulary", () => {
  it("validates the catalog and keeps the adult gate on it", () => {
    const catalog = read("catalog/intimacy-profiles.json");
    assert.deepEqual(validate(core.$defs["Catalog.Document"], catalog), []);
    assert.equal(catalog.adult_only, true);
    assert.equal(catalog.min_age, 18);
    assert.ok(catalog.axes.length >= 4);
    assert.ok(catalog.profiles.length >= 2);
  });

  it("validates the character profile, its sexual slot and its adult age", () => {
    const profile = read("settings/characters/淺倉悠真.json");
    assert.deepEqual(validate(core.$defs["Character.Profile"], profile), []);
    assert.ok(profile.sections.identity.age >= 18);
    assert.deepEqual(validate(core.$defs["Character.Sexual"], profile.sections.sexual), []);
    assert.deepEqual(adult.adultAgeFindings(profile.sections.identity.age, null).findings, []);
  });

  it("validates the character state with the same sexual slot", () => {
    const state = read("tracking/personal/d14a0345d6a41c15.json");
    assert.deepEqual(validate(core.$defs["Character.State"], state), []);
    assert.deepEqual(validate(core.$defs["Character.Sexual"], state.sexual), []);
    assert.deepEqual(adult.adultAgeFindings(state.age, state.age).findings, []);
  });

  it("blocks a minor in code, not only in prose", () => {
    const findings = adult.adultAgeFindings(17, null).findings;
    assert.equal(findings.length, 1);
    assert.equal(findings[0].rule, "adult-minor");
  });
});
