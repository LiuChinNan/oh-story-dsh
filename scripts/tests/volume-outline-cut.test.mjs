import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const schema = read("packages/knowledge/oh-story/skills/story-proposal/references/data/volume-outline.schema.json");
const cut = schema.$defs["VolumeOutline.Cut"];
const refs = {
  "oh-story/core/v1": read("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
  "oh-story/chapter-card/v1": read("packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json"),
};

const errorsOf = (document) => jsonSchema.validate(cut, document, schema, "$", refs);
const minimal = { id: "v1-c1", chapter: 1, order: 1, summary: "開場的第一次碰撞。" };

describe("VolumeOutline.Cut", () => {
  it("is wired into the cuts section", () => {
    assert.equal(schema.properties.sections.properties.cuts.items.$ref, "#/$defs/VolumeOutline.Cut");
  });

  it("accepts the minimal cut", () => {
    assert.deepEqual(errorsOf(minimal), []);
  });

  it("accepts the shared dramatic fields through allOf", () => {
    assert.deepEqual(errorsOf({ ...minimal, want: "拿到名額", need: "承認自己怕輸", turn: "當眾退讓" }), []);
  });

  it("accepts a rejection record", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      rejection: { reason: "太早揭露", at: "ch1" },
    }), []);
  });

  it("accepts an open adult hint at cut level", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      intimate: { phase: "tease", tags: ["first_time"], depiction: "implied", note: "只寫手和呼吸。" },
    }), []);
  });

  it("keeps the hint vocabulary open", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      intimate: { phase: "slow-burn", tags: ["自創標籤"], depiction: "畫外" },
    }), []);
  });

  it("rejects an unknown key inside the hint", () => {
    assert.ok(errorsOf({
      ...minimal,
      intimate: { consent: { model: "negotiated" } },
    }).length > 0);
  });

  it("rejects an unknown key even with allOf present", () => {
    assert.ok(errorsOf({ ...minimal, shot: "close-up" }).length > 0);
  });

  it("rejects missing required fields and a bad order", () => {
    for (const bad of [
      { chapter: 1, order: 1, summary: "x" },
      { ...minimal, chapter: undefined },
      { ...minimal, order: 0 },
      { ...minimal, summary: undefined },
    ]) {
      assert.ok(errorsOf(bad).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects a bad cross-file reference value", () => {
    assert.ok(errorsOf({ ...minimal, intimate: { consent: { model: "maybe" } } }).length > 0);
    assert.ok(errorsOf({ ...minimal, viewpoint_id: "not a ref" }).length > 0);
  });
});
