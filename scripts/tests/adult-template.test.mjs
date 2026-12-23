import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const dataDir = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
const load = (name) => JSON.parse(readFileSync(resolve(dataDir, name), "utf8"));
const errorsOf = (schema, document) => jsonSchema.validate(schema, document, schema, "$", refs);

const character = load("character.schema.json");
const world = load("world.schema.json");
const premise = load("premise.schema.json");
const trackingRecord = load("tracking-record.schema.json");

function characterWith(adult) {
  return {
    schema_version: 1,
    kind: "character",
    id: "0123456789abcdef",
    sections: { identity: { name: "甲", age: 20 }, sexual: adult },
  };
}

function worldWith(adult) {
  return { schema_version: 1, kind: "world", id: "1234567890abcdef", sections: { ...adult } };
}

describe("adult template: character sexual section", () => {
  it("accepts sexual keys without an age flag", () => {
    assert.deepEqual(errorsOf(character, characterWith({
      sensitivity: [{ id: "neck", level: 70, awareness: "known" }],
      cues: [{ id: "c1", kind: "excitation", text: "耳邊低語" }],
    })), []);
  });

  it("rejects an unknown key inside sexual", () => {
    assert.ok(errorsOf(character, characterWith({ adult_only: true })).length > 0);
  });
});

describe("adult template: world settings", () => {
  it("accepts legality, norms, places and institutions", () => {
    assert.deepEqual(errorsOf(world, worldWith({
      legality: { nudity: "restricted", public_sex: "banned", prostitution: "regulated" },
      norms: [{ id: "silence", statement: "在公共場所保持沉默", cost: "被側目", scope: "global", enforced_by: "1234567890abcdef", maturity: "general" }],
      places: [{ id: "1234567890abcdef", name: "更衣室", privacy: "semi_private", capacity: 4, features: ["鎖", "鏡子"] }],
      institutions: [{ id: "fedcba0987654321", name: "學園", type: "academy", notes: "有宿舍與教職員" }],
    })), []);
  });

  it("rejects a consent age below 18 and an unknown privacy", () => {
    assert.ok(errorsOf(world, worldWith({ legality: { public_sex: "sometimes" } })).length > 0);
    assert.ok(errorsOf(world, worldWith({ places: [{ id: "1234567890abcdef", name: "X", privacy: "secret" }] })).length > 0);
  });

  it("rejects an unknown norm scope or maturity", () => {
    const norm = { id: "silence", statement: "保持沉默" };
    assert.ok(errorsOf(world, worldWith({ norms: [{ ...norm, scope: "everywhere" }] })).length > 0);
    assert.ok(errorsOf(world, worldWith({ norms: [{ ...norm, maturity: "explicit" }] })).length > 0);
    assert.deepEqual(errorsOf(world, worldWith({ norms: [{ ...norm, scope: "faction", maturity: "adult" }] })), []);
  });

  it("rejects unknown keys", () => {
    assert.ok(errorsOf(world, worldWith({ legality: { murder: "allowed" } })).length > 0);
  });
});

describe("adult template: premise consent model", () => {
  const document = (consent_model) => ({
    schema_version: 1,
    kind: "premise",
    id: "0123456789abcdef",
    sections: { adult_profile: { consent_model, content_rating: "r18", adult_only: true } },
  });

  it("accepts an author-defined consent model, not just the three examples", () => {
    assert.deepEqual(errorsOf(premise, document("ongoing")), []);
    assert.deepEqual(errorsOf(premise, document("negotiated")), []);
  });

  it("rejects an empty consent model", () => {
    assert.ok(errorsOf(premise, document("")).length > 0);
  });
});
describe("adult template: tracking chapter record", () => {
  const record = (intimate) => ({ schema_version: 1, kind: "tracking-record", id: "ch-001", sections: intimate === undefined ? {} : { intimate } });

  it("carries the record layer as one attribute of the generic chapter record", () => {
    assert.deepEqual(errorsOf(trackingRecord, record({ consent: { model: "negotiated" }, aftercare: "披上外套" })), []);
    assert.deepEqual(errorsOf(trackingRecord, record(undefined)), []);
  });

  it("rejects record fields with the wrong shape and plan-only fields", () => {
    assert.ok(errorsOf(trackingRecord, record({ orgasm: { count: "many" } })).length > 0);
    assert.ok(errorsOf(trackingRecord, record({ phase: "tease" })).length > 0);
  });
});

describe("adult template: intimacy layers", () => {
  const sequence = load("sequence.schema.json");
  const sequenceWith = (beats) => ({
    schema_version: 1,
    kind: "sequence",
    id: "seq-1",
    plot_event_ref: "plot-event:first-meeting",
    parts: [{ label: "setup", summary: "建立局面" }],
    chapter_budget: 1,
    word_budget: 1200,
    scenes: [{ id: "sc1", chapter: 1, order: 1, summary: "更衣室" }],
    beats,
  });

  it("accepts adult annotations on a beat", () => {
    assert.deepEqual(errorsOf(sequence, sequenceWith([
      { beat: "她把燈調暗" },
      { beat: "她靠近", intimacy: { term_id: "kiss", sensation: "唇、齒、呼吸" } },
    ])), []);
  });

  it("rejects a beat annotation without a term", () => {
    assert.ok(errorsOf(sequence, sequenceWith([{ beat: "她靠近", intimacy: { sensation: "呼吸" } }])).length > 0);
  });

  it("keeps the record layer and the plan layer as two separate fragments", () => {
    const intimacy = load("intimacy.module.schema.json");
    const recordFields = Object.keys(intimacy.$defs["Intimacy.Record"].properties);
    const planFields = Object.keys(intimacy.$defs["Intimacy.PlanCore"].properties);
    assert.deepEqual(recordFields, ["consent", "warnings", "orgasm", "aftercare", "narrative_function", "direction"]);
    assert.deepEqual(planFields, ["phase", "sensation", "tags", "depiction", "note"]);
    assert.deepEqual(intimacy.$defs["Intimacy.Plan"].allOf, [{ $ref: "#/$defs/Intimacy.PlanCore" }]);
    assert.equal(intimacy.$defs["Intimacy.Plan"].unevaluatedProperties, false);
    // 十個欄位全留，但兩邊不重疊。
    assert.deepEqual(recordFields.filter((name) => planFields.includes(name)), []);
    // 沒有第三種「親密面向」片段：兩層之外不另立欄位。
    assert.equal(intimacy.$defs["Intimacy.Note"], undefined);
    // 計畫層挂在 Sequence 的場景格上：卷綱不再有 Cut，也沒有親密面向。
    assert.equal(
      sequence.$defs["Sequence.Scene"].properties.intimate_plan.$ref,
      "oh-story/module/intimacy/v1#/$defs/Intimacy.Plan",
    );
    const volume = load("volume-outline.schema.json");
    assert.equal(volume.$defs["VolumeOutline.Cut"], undefined);
    assert.equal(JSON.stringify(volume).includes("IntimatePlan"), false);
  });
});
