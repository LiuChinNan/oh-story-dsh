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
      intimate: { camera: { angle: "low" } },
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
    assert.ok(errorsOf({ ...minimal, intimate: { orgasm: { count: "many" } } }).length > 0);
    assert.ok(errorsOf({ ...minimal, viewpoint_id: "not a ref" }).length > 0);
  });
});

describe("VolumeOutline.Cut time and snapshot query", () => {
  const cutProperties = cut.properties;

  it("declares the story time and the snapshot query it needs", () => {
    assert.equal(cutProperties.time_span.$ref, "oh-story/core/v1#/$defs/TimeSpan");
    assert.equal(cutProperties.snapshot_query.type, "object");
    assert.equal(cutProperties.snapshot_query.additionalProperties, false);
    assert.deepEqual(cutProperties.snapshot_query.required, ["subjects", "span"]);
    assert.equal(cutProperties.snapshot_query.properties.subjects.minItems, 1);
    assert.equal(cutProperties.snapshot_query.properties.subjects.items.$ref, "oh-story/core/v1#/$defs/Ref");
    assert.equal(cutProperties.snapshot_query.properties.span.$ref, "oh-story/core/v1#/$defs/TimeSpan");
    // 時間與快照查詢是這一刀的宣告，不是必填：舊的卷綱仍然合法。
    for (const optional of ["time_span", "snapshot_query"]) {
      assert.ok(!cut.required.includes(optional), optional + " 不該是必填");
    }
  });

  it("accepts a story time with a fuzzy qualifier", () => {
    assert.deepEqual(errorsOf({ ...minimal, time_span: { from: "2029-04", qualifier: "下旬" } }), []);
  });

  it("accepts a snapshot query naming subjects and a span", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      snapshot_query: { subjects: ["character:aya"], span: { from: "2029-04-17", to: "2029-04-18" } },
    }), []);
  });

  it("accepts both together as the time of the cut", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      time_span: { from: "2029-04-17", to: "2029-04-18", qualifier: "深夜至清晨" },
      snapshot_query: { subjects: ["character:aya", "faction:kendo-club"], span: { from: "2029-04" } },
    }), []);
  });

  it("requires a start for the cut's own time span", () => {
    assert.ok(errorsOf({ ...minimal, time_span: { to: "2029-05" } }).length > 0);
  });

  it("rejects a month that is not a month", () => {
    assert.ok(errorsOf({ ...minimal, time_span: { from: "2029-13" } }).length > 0);
  });

  it("requires at least one snapshot subject", () => {
    assert.ok(errorsOf({
      ...minimal,
      snapshot_query: { subjects: [], span: { from: "2029-04" } },
    }).length > 0);
  });

  it("requires each subject to be a logical reference", () => {
    assert.ok(errorsOf({
      ...minimal,
      snapshot_query: { subjects: ["aya"], span: { from: "2029-04" } },
    }).length > 0);
  });

  it("requires the snapshot query to name a span", () => {
    assert.ok(errorsOf({ ...minimal, snapshot_query: { subjects: ["character:aya"] } }).length > 0);
  });

  it("rejects an unknown key inside the snapshot query", () => {
    assert.ok(errorsOf({
      ...minimal,
      snapshot_query: { subjects: ["character:aya"], span: { from: "2029-04" }, at: "2029-04" },
    }).length > 0);
  });
});
