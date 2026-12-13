import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const dataDir = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const refs = { "oh-story/core/v1": core };
const load = (name) => JSON.parse(readFileSync(resolve(dataDir, name), "utf8"));
const errorsOf = (schema, document) => jsonSchema.validate(schema, document, schema, "$", refs);

const character = load("character.schema.json");
const world = load("world.schema.json");
const terms = load("adult-terms.schema.json");
const scene = load("adult-scene.schema.json");

function characterWith(adult) {
  return {
    schema_version: 1,
    kind: "character",
    id: "甲",
    sections: { identity: { name: "甲", age: 20 }, adult },
  };
}

function worldWith(adult) {
  return { schema_version: 1, kind: "world", id: "w", sections: { adult } };
}

describe("adult template: character gate", () => {
  it("accepts a gate with only the adult flag", () => {
    assert.deepEqual(errorsOf(character, characterWith({ gate: { adult_only: true } })), []);
  });

  it("rejects a second age inside the gate", () => {
    assert.ok(errorsOf(character, characterWith({ gate: { adult_only: true, actor_age: 20 } })).length > 0);
  });

  it("rejects a gate that is not adult-only", () => {
    assert.ok(errorsOf(character, characterWith({ gate: { adult_only: false } })).length > 0);
  });

  it("accepts a profile with cues and limits", () => {
    assert.deepEqual(errorsOf(character, characterWith({
      gate: { adult_only: true },
      profile: { rating: "r18", sensitivity: { neck: 70 }, cues: { excitation: ["耳邊低語"], inhibition: ["有人在場"] }, limits: ["暴力"] },
      history: { partners: 2, first_time: false, history: ["第 3 章：第一次親密場景"] },
    })), []);
  });
});

describe("adult template: world settings", () => {
  it("accepts legality, norms, places and institutions", () => {
    assert.deepEqual(errorsOf(world, worldWith({
      legality: { nudity: "restricted", public_sex: "banned", prostitution: "regulated", age_of_consent: 18 },
      norms: [{ id: "silence", statement: "在公共場所保持沉默", cost: "被側目" }],
      places: [{ id: "dressing-room", name: "更衣室", privacy: "semi_private", capacity: 4, features: ["鎖", "鏡子"] }],
      institutions: [{ id: "academy", name: "學園", kind: "academy", notes: "有宿舍與教職員" }],
    })), []);
  });

  it("rejects a consent age below 18 and an unknown privacy", () => {
    assert.ok(errorsOf(world, worldWith({ legality: { age_of_consent: 17 } })).length > 0);
    assert.ok(errorsOf(world, worldWith({ places: [{ id: "x", name: "X", privacy: "secret" }] })).length > 0);
  });

  it("rejects unknown keys", () => {
    assert.ok(errorsOf(world, worldWith({ legality: { murder: "allowed" } })).length > 0);
  });
});

describe("adult template: term glossary", () => {
  it("accepts a term with a stable English id and a Japanese display name", () => {
    assert.deepEqual(errorsOf(terms, {
      schema_version: 1,
      kind: "adult-terms",
      terms: [{ id: "fellatio", ja: "フェラチオ", en: "fellatio", category: "act", aliases: ["口交"] }],
    }), []);
  });

  it("rejects an unknown category and an unknown key", () => {
    const base = { schema_version: 1, kind: "adult-terms" };
    assert.ok(errorsOf(terms, { ...base, terms: [{ id: "x", ja: "x", en: "x", category: "mood" }] }).length > 0);
    assert.ok(errorsOf(terms, { ...base, terms: [{ id: "x", ja: "x", en: "x", category: "act", kanji: "x" }] }).length > 0);
  });
});

describe("adult template: scene participants", () => {
  const sceneWith = (ages) => ({
    schema_version: 1,
    kind: "adult-scene",
    id: "vol02.ch03.s02",
    sections: {
      where: { place_id: "dressing-room", privacy: "semi_private" },
      when: { chapter: 23, story_time: "秋祭第二夜" },
      who: ages.map((age, index) => ({ character_id: `c${String(index)}`, actor_age: age })),
      consent: { status: "negotiated", evidence: "口頭答應，可隨時停" },
      acts: [{ term_id: "kiss", beat: "試探" }],
    },
  });

  it("accepts adult participants", () => {
    assert.deepEqual(errorsOf(scene, sceneWith([18, 25])), []);
  });

  it("rejects a participant under 18", () => {
    assert.ok(errorsOf(scene, sceneWith([17, 25])).length > 0);
  });
});
