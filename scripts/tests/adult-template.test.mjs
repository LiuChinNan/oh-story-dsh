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
    assert.deepEqual(errorsOf(character, characterWith({ adult_only: true })), []);
  });

  it("rejects a second age inside the gate", () => {
    assert.ok(errorsOf(character, characterWith({ adult_only: true, actor_age: 20 })).length > 0);
  });

  it("rejects a gate that is not adult-only", () => {
    assert.ok(errorsOf(character, characterWith({ adult_only: false })).length > 0);
  });

  it("accepts attributes with aware senses; limits moved to the book profile", () => {
    assert.deepEqual(errorsOf(character, characterWith({
      adult_only: true,
      attributes: { sensitivity: [{ id: "neck", level: 70, awareness: "known" }], cues: [{ id: "c1", kind: "excitation", text: "耳邊低語" }] },
    })), []);
  });
});

describe("adult template: world settings", () => {
  it("accepts legality, norms, places and institutions", () => {
    assert.deepEqual(errorsOf(world, worldWith({
      legality: { nudity: "restricted", public_sex: "banned", prostitution: "regulated" },
      norms: [{ id: "silence", statement: "在公共場所保持沉默", cost: "被側目" }],
      places: [{ id: "dressing-room", name: "更衣室", privacy: "semi_private", capacity: 4, features: ["鎖", "鏡子"] }],
      institutions: [{ id: "academy", name: "學園", type: "academy", notes: "有宿舍與教職員" }],
    })), []);
  });

  it("rejects a consent age below 18 and an unknown privacy", () => {
    assert.ok(errorsOf(world, worldWith({ legality: { public_sex: "sometimes" } })).length > 0);
    assert.ok(errorsOf(world, worldWith({ places: [{ id: "x", name: "X", privacy: "secret" }] })).length > 0);
  });

  it("rejects unknown keys", () => {
    assert.ok(errorsOf(world, worldWith({ legality: { murder: "allowed" } })).length > 0);
  });
});

describe("adult template: chapter card", () => {
  const card = load("chapter-card.schema.json");
  const cardWith = (adult, beats = [{ beat: "她把燈調暗" }]) => ({
    schema_version: 1,
    kind: "chapter-card",
    id: "1",
    sections: { summary: "雨夜的更衣室", beats, adult },
  });

  it("accepts adult annotations on the card and one beat", () => {
    assert.deepEqual(errorsOf(card, cardWith(
      { consent: { model: "negotiated", evidence: "口頭確認，可隨時停" }, climax: { character_ids: ["aya"], count: 1, aftermath: "額頭抵著肩" }, aftercare: "披上外套", warnings: ["explicit_sexual_content"] },
      [{ beat: "她靠近", adult: { term_id: "kiss", sensation: "唇、齒、呼吸" } }],
    )), []);
  });

  it("rejects a consent model outside the enum", () => {
    assert.ok(errorsOf(card, cardWith({ consent: { model: "assumed" } })).length > 0);
  });

  it("rejects a beat annotation without a term", () => {
    assert.ok(errorsOf(card, cardWith(undefined, [{ beat: "她靠近", adult: { sensation: "呼吸" } }])).length > 0);
  });

  it("rejects a second participant list: cast comes from the card", () => {
    assert.ok(errorsOf(card, cardWith({ who: [{ character_id: "aya", actor_age: 26 }] })).length > 0);
  });
});
