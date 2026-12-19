import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const schema = read("packages/knowledge/oh-story/skills/story-proposal/references/data/sequence.schema.json");
const refs = {
  "oh-story/core/v1": read("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
};

const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", refs);
const part = (label, summary) => ({ label, summary });
const minimal = {
  schema_version: 1,
  kind: "sequence",
  id: "v1-s2",
  plot_event_ref: "plot-event:v1-e4",
  parts: [
    part("setup", "把主角放進比賽場，交代名額只有一個。"),
    part("development", "練習與試煉逐級加壓，代價開始累積。"),
    part("turn", "對手退賽，名額反而變成必須自己爭取。"),
    part("resolution", "拿下位置，同時欠下一個人情。"),
  ],
  chapter_budget: 3,
  word_budget: 9000,
};

describe("sequence schema", () => {
  it("is a kind document with the sequence envelope", () => {
    assert.equal(schema.$id, "oh-story/sequence/v1");
    assert.equal(schema.properties.kind.const, "sequence");
    assert.deepEqual(schema.required, [
      "schema_version",
      "kind",
      "id",
      "plot_event_ref",
      "parts",
      "chapter_budget",
      "word_budget",
    ]);
  });

  it("parts is an open-ended array of SequencePart", () => {
    assert.equal(schema.properties.parts.type, "array");
    assert.equal(schema.properties.parts.minItems, 1);
    assert.equal(schema.properties.parts.maxItems, undefined);
    assert.equal(schema.properties.parts.items.$ref, "#/$defs/SequencePart");
    assert.deepEqual(schema.$defs.SequencePart.required, ["label", "summary"]);
    assert.equal(schema.$defs.SequencePart.properties.label.enum, undefined);
  });

  it("accepts the minimal sequence", () => {
    assert.deepEqual(errorsOf(minimal), []);
  });

  it("accepts a single part", () => {
    assert.deepEqual(errorsOf({ ...minimal, parts: [part("setup", "只有一段，全串一章收掉。")] }), []);
  });

  it("accepts any part label: the naming is the writer's call", () => {
    for (const label of ["coda", "轉", "起", "hook", "第二折"]) {
      assert.deepEqual(errorsOf({ ...minimal, parts: [part(label, "任一段名都合法。")] }), [], label);
    }
  });

  it("accepts a part that names the chapters it lands on", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      parts: [...minimal.parts.slice(0, -1), { ...minimal.parts[3], chapter_ids: [2, 3] }],
    }), []);
  });

  it("does not police repeated chapter numbers inside chapter_ids", () => {
    // schema 只管章號是整數且從 1 起算；重複由作者與工具檢查。
    assert.deepEqual(errorsOf({
      ...minimal,
      parts: [...minimal.parts.slice(0, -1), { ...minimal.parts[3], chapter_ids: [3, 3] }],
    }), []);
  });

  it("rejects an empty parts array", () => {
    assert.ok(errorsOf({ ...minimal, parts: [] }).length > 0);
  });

  it("rejects a part without a label or without a summary", () => {
    const noLabel = { ...minimal, parts: [{ summary: "沒有名字的段落。" }] };
    assert.ok(errorsOf(noLabel).length > 0);
    const noSummary = { ...minimal, parts: [{ label: "setup" }] };
    assert.ok(errorsOf(noSummary).length > 0);
  });

  it("rejects a bad chapter number inside chapter_ids", () => {
    for (const bad of [0, -1, 2.5, "3"]) {
      const errors = errorsOf({ ...minimal, parts: [part("setup", "一段。"), { label: "turn", summary: "另一段。", chapter_ids: [bad] }] });
      assert.ok(errors.length > 0, String(bad));
      assert.ok(errors.some((item) => /chapter_ids/.test(String(item))), JSON.stringify(errors));
    }
  });

  it("rejects an unknown key inside a part", () => {
    assert.ok(errorsOf({
      ...minimal,
      parts: [{ label: "setup", summary: "一段。", beat: "extra" }],
    }).length > 0);
  });

  it("rejects a zero or fractional chapter budget and a zero word budget", () => {
    for (const bad of [
      { ...minimal, chapter_budget: 0 },
      { ...minimal, chapter_budget: 2.5 },
      { ...minimal, word_budget: 0 },
    ]) {
      assert.ok(errorsOf(bad).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects a bad plot_event_ref that is not a logical reference", () => {
    for (const bad of ["", "plot event", "plot-event:", "books/x.json", 42]) {
      assert.ok(errorsOf({ ...minimal, plot_event_ref: bad }).length > 0, String(bad));
    }
  });

  it("rejects a bad id slug", () => {
    assert.ok(errorsOf({ ...minimal, id: "V1 S2" }).length > 0);
  });

  it("rejects an unknown key and a missing required field", () => {
    assert.ok(errorsOf({ ...minimal, act: "act-1" }).length > 0);
    for (const key of ["schema_version", "kind", "id", "plot_event_ref", "parts", "chapter_budget", "word_budget"]) {
      const bad = { ...minimal };
      delete bad[key];
      assert.ok(errorsOf(bad).length > 0, "少了 " + key + " 仍被接受");
    }
  });
});

// 場景格：VolumeOutline.Cut 的欄位全部搬到这里，由 Sequence 持有；卷綱只留 id 弱連結。
// 它是分鏡的投影，所以重複來源欄位時必須帶 storyboard 版本戳記。
describe("Sequence.Scene", () => {
  const sceneSchema = schema.$defs["Sequence.Scene"];
  const storyboard = { storyboard_slug: "v1-s2-tk-01", revision: 3 };
  const base = { id: "v1-s2-c1", chapter: 1, order: 1, summary: "開場的第一次碰撞。" };
  const sceneRefs = { ...refs, "oh-story/module/intimacy/v1": read("packages/knowledge/oh-story/shared/references/data/intimacy.module.schema.json") };
  const errorsOfScene = (document) => jsonSchema.validate(sceneSchema, document, schema, "$", sceneRefs);

  it("is the item of the optional scenes section", () => {
    assert.equal(schema.properties.scenes.type, "array");
    assert.equal(schema.properties.scenes.minItems, 1);
    assert.equal(schema.properties.scenes.items.$ref, "#/$defs/Sequence.Scene");
    // required 不動：scenes 是選用段落，舊的細綱仍然合法。
    assert.ok(!schema.required.includes("scenes"));
    assert.deepEqual(errorsOfScene(base), []);
  });

  it("carries every field the cut used to have", () => {
    assert.deepEqual(Object.keys(sceneSchema.properties), [
      "id", "chapter", "order", "summary", "emotion", "core_events", "beat_ids", "scene_id",
      "viewpoint_id", "place_slug", "present_ids", "time_span", "snapshot_query",
      "shows_fact_ids", "withholds_fact_ids", "intimate_plan",
      "rejection", "storyboard", "triggers_before", "triggers_after",
    ]);
    for (const [name, prop] of Object.entries(sceneSchema.properties)) {
      assert.ok(typeof prop.description === "string" && prop.description.length > 0, name);
    }
    assert.deepEqual(sceneSchema.required, ["id", "chapter", "order", "summary"]);
    assert.equal(sceneSchema.allOf[0].$ref, "oh-story/core/v1#/$defs/Dramatic");
    assert.equal(sceneSchema.unevaluatedProperties, false);
    // 戳記是 core 的共用片段，不再是這一格自己的 def；兩個來源欄位都要它。
    assert.equal(schema.$defs.SequenceStoryboard, undefined);
    assert.equal(sceneSchema.properties.storyboard.$ref, "oh-story/core/v1#/$defs/StoryboardStamp");
    assert.deepEqual(sceneSchema.dependentRequired, { viewpoint_id: ["storyboard"], place_slug: ["storyboard"] });
  });

  it("accepts a scene with the cut's own detail", () => {
    assert.deepEqual(errorsOfScene({
      ...base,
      beat_ids: ["b1", "b2"],
      scene_id: "dressing-room",
      rejection: { reason: "太早揭露", at: "ch1" },
    }), []);
    assert.deepEqual(errorsOfScene({ ...base, emotion: { start: "緊張", end: "鬆一口氣" } }), []);
    assert.ok(errorsOfScene({ ...base, emotion: { start: "緊張", extra: true } }).length > 0);
  });

  it("accepts the dramatic fields through allOf", () => {
    assert.deepEqual(errorsOfScene({ ...base, want: "拿到名額", need: "承認自己怕輸", turn: "當眾退讓" }), []);
  });

  it("accepts a projected scene with viewpoint and place when it names its storyboard", () => {
    assert.deepEqual(errorsOfScene({
      ...base,
      viewpoint_id: "character:aya",
      place_slug: "dressing-room",
      storyboard,
    }), []);
  });

  it("requires a storyboard stamp for a viewpoint copied from the source", () => {
    const errors = errorsOfScene({ ...base, viewpoint_id: "character:aya" });
    assert.ok(errors.length > 0);
    assert.ok(errors.some((item) => /viewpoint_id|storyboard/.test(String(item))), JSON.stringify(errors));
  });

  it("requires a storyboard stamp for a place copied from the source", () => {
    const errors = errorsOfScene({ ...base, place_slug: "dressing-room" });
    assert.ok(errors.length > 0);
    assert.ok(errors.some((item) => /place_slug|storyboard/.test(String(item))), JSON.stringify(errors));
  });

  it("does not accept the old cut name or the old intimate name", () => {
    for (const old of [{ cut: base }, { intimate: { phase: "tease" } }]) {
      assert.ok(errorsOfScene({ ...base, ...old }).length > 0, JSON.stringify(old));
    }
  });

  it("rejects an unknown key", () => {
    assert.ok(errorsOfScene({ ...base, shot: "close-up" }).length > 0);
    assert.ok(errorsOfScene({ ...base, storyboard: { storyboard_slug: "v1-s2-tk-01", revision: 3, note: "手改的說明" } }).length > 0);
  });

  it("requires the storyboard stamp to name a slug and a revision", () => {
    const stamp = sceneSchema.properties.storyboard;
    assert.equal(stamp.$ref, "oh-story/core/v1#/$defs/StoryboardStamp");
    const shared = refs["oh-story/core/v1"].$defs.StoryboardStamp;
    assert.deepEqual(shared.required, ["storyboard_slug", "revision"]);
    assert.equal(shared.additionalProperties, false);
    assert.equal(shared.properties.storyboard_slug.$ref, "#/$defs/Slug");
    assert.equal(shared.properties.revision.type, "integer");
    assert.equal(shared.properties.revision.minimum, 0);
    for (const bad of [
      {},
      { storyboard_slug: "v1-s2-tk-01" },
      { revision: 3 },
      { id: "v1-s2-tk-01", revision: -1 },
      { id: "v1-s2-tk-01", revision: 1.5 },
      { id: "V1 S2", revision: 3 },
      "storyboard.json",
    ]) {
      assert.ok(errorsOfScene({ ...base, viewpoint_id: "character:aya", storyboard: bad }).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects missing required fields and a bad order", () => {
    for (const bad of [
      { chapter: 1, order: 1, summary: "x" },
      { ...base, chapter: undefined },
      { ...base, order: 0 },
      { ...base, summary: undefined },
    ]) {
      assert.ok(errorsOfScene(bad).length > 0, JSON.stringify(bad));
    }
  });

  it("accepts the intimate plan but not the record layer", () => {
    assert.deepEqual(errorsOfScene({ ...base, intimate_plan: { phase: "tease", tags: ["first_time"], depiction: "implied", note: "只寫手和呼吸。" } }), []);
    // 開放詞彙：值由作者與 adult-terms catalog 決定，不是封閉清單。
    assert.deepEqual(errorsOfScene({ ...base, intimate_plan: { phase: "slow-burn", tags: ["自創標籤"], depiction: "畫外" } }), []);
    for (const record_field of [
      { consent: { model: "negotiated", evidence: "口頭確認" } },
      { orgasm: { count: 1, character_ids: ["aya"], aftermath: "額頭抵著肩" } },
      { aftercare: "披上外套" },
      { narrative_function: "權力翻轉" },
      { direction: "強調呼吸，不寫全貌" },
    ]) {
      assert.ok(errorsOfScene({ ...base, intimate_plan: record_field }).length > 0, JSON.stringify(record_field));
    }
  });

  it("rejects a bad cross-file reference value", () => {
    assert.ok(errorsOfScene({ ...base, intimate_plan: { orgasm: { count: "many" } } }).length > 0);
    assert.ok(errorsOfScene({ ...base, viewpoint_id: "not a ref", storyboard }).length > 0);
  });
});

describe("Sequence.Scene time and snapshot query", () => {
  const scene = schema.$defs["Sequence.Scene"];
  const sceneRefs = { ...refs, "oh-story/module/intimacy/v1": read("packages/knowledge/oh-story/shared/references/data/intimacy.module.schema.json") };
  const base = { id: "v1-s2-c1", chapter: 1, order: 1, summary: "開場的第一次碰撞。" };
  const errorsOfScene = (document) => jsonSchema.validate(scene, document, schema, "$", sceneRefs);
  const sceneProperties = scene.properties;

  it("declares the story time and the snapshot query it needs", () => {
    assert.equal(sceneProperties.time_span.$ref, "oh-story/core/v1#/$defs/TimeSpan");
    assert.equal(sceneProperties.snapshot_query.type, "object");
    assert.equal(sceneProperties.snapshot_query.additionalProperties, false);
    assert.deepEqual(sceneProperties.snapshot_query.required, ["subjects", "span"]);
    assert.equal(sceneProperties.snapshot_query.properties.subjects.minItems, 1);
    assert.equal(sceneProperties.snapshot_query.properties.subjects.items.$ref, "oh-story/core/v1#/$defs/Ref");
    assert.equal(sceneProperties.snapshot_query.properties.span.$ref, "oh-story/core/v1#/$defs/TimeSpan");
    // 時間與快照查詢是這一格的宣告，不是必填：舊的細綱仍然合法。
    for (const optional of ["time_span", "snapshot_query"]) {
      assert.ok(!scene.required.includes(optional), optional + " 不該是必填");
    }
  });

  it("accepts a story time with a fuzzy qualifier", () => {
    assert.deepEqual(errorsOfScene({ ...base, time_span: { from: "2029-04", qualifier: "下旬" } }), []);
  });

  it("accepts a snapshot query naming subjects and a span", () => {
    assert.deepEqual(errorsOfScene({
      ...base,
      snapshot_query: { subjects: ["character:aya"], span: { from: "2029-04-17", to: "2029-04-18" } },
    }), []);
  });

  it("accepts both together as the time of the scene", () => {
    assert.deepEqual(errorsOfScene({
      ...base,
      time_span: { from: "2029-04-17", to: "2029-04-18", qualifier: "深夜至清晨" },
      snapshot_query: { subjects: ["character:aya", "faction:kendo-club"], span: { from: "2029-04" } },
    }), []);
  });

  it("requires a start for the scene's own time span", () => {
    assert.ok(errorsOfScene({ ...base, time_span: { to: "2029-05" } }).length > 0);
  });

  it("rejects a month that is not a month", () => {
    assert.ok(errorsOfScene({ ...base, time_span: { from: "2029-13" } }).length > 0);
  });

  it("requires at least one snapshot subject", () => {
    assert.ok(errorsOfScene({
      ...base,
      snapshot_query: { subjects: [], span: { from: "2029-04" } },
    }).length > 0);
  });

  it("requires each subject to be a logical reference", () => {
    assert.ok(errorsOfScene({
      ...base,
      snapshot_query: { subjects: ["aya"], span: { from: "2029-04" } },
    }).length > 0);
  });

  it("requires the snapshot query to name a span", () => {
    assert.ok(errorsOfScene({ ...base, snapshot_query: { subjects: ["character:aya"] } }).length > 0);
  });

  it("rejects an unknown key inside the snapshot query", () => {
    assert.ok(errorsOfScene({
      ...base,
      snapshot_query: { subjects: ["character:aya"], span: { from: "2029-04" }, at: "2029-04" },
    }).length > 0);
  });
});

describe("a sequence that carries its scenes", () => {
  const scene = {
    id: "v1-s2-c1",
    chapter: 1,
    order: 1,
    summary: "開場的第一次碰撞。",
    viewpoint_id: "character:aya",
    place_slug: "dressing-room",
    storyboard: { storyboard_slug: "v1-s2-tk-01", revision: 3 },
  };

  it("accepts scenes beside the parts it was cut from", () => {
    assert.deepEqual(errorsOf({ ...minimal, scenes: [scene, { ...scene, id: "v1-s2-c2", order: 2 }] }), []);
  });

  it("keeps scenes optional", () => {
    assert.deepEqual(errorsOf(minimal), []);
  });

  it("rejects an empty scenes array and an unknown key inside it", () => {
    assert.ok(errorsOf({ ...minimal, scenes: [] }).length > 0);
    assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, camera: "low" }] }).length > 0);
  });
});

// 分鏡格的視點是一個人，所以它的型別是具名的 CharacterRef，不是泛用 Ref。
const CHARACTER_REF = "oh-story/core/v1#/$defs/CharacterRef";
const GENERAL_REF = "oh-story/core/v1#/$defs/Ref";
const OK_REFS = ["character:aya", "character:lin-wan", "character:江晨", "character:Upper", "character:aya-2"];
const BAD_REFS = ["character:", "character:Bad Slug", "place:aya", "aya", "Character:aya"];

describe("Sequence.Scene viewpoint is a character reference", () => {
  const scene = schema.$defs["Sequence.Scene"];
  const checkValue = (subschema, value) => jsonSchema.validate(subschema, value, schema, "$", refs);

  it("types the viewpoint as core CharacterRef", () => {
    assert.equal(scene.properties.viewpoint_id.$ref, CHARACTER_REF);
  });

  it("accepts any Ref id after character: and rejects every other shape", () => {
    for (const value of OK_REFS) {
      assert.deepEqual(checkValue(scene.properties.viewpoint_id, value), [], value);
    }
    for (const value of BAD_REFS) {
      assert.ok(checkValue(scene.properties.viewpoint_id, value).length > 0, value);
    }
  });

  it("leaves the fields that are not character-only as the general Ref", () => {
    // 快照的 subjects 可以是角色、派系或世界；事件引用也不是角色專屬。
    assert.equal(scene.properties.snapshot_query.properties.subjects.items.$ref, GENERAL_REF);
    assert.equal(schema.properties.plot_event_ref.$ref, GENERAL_REF);
    for (const value of ["character:aya", "faction:0123456789abcdef", "world:world-river#laws"]) {
      assert.deepEqual(checkValue(scene.properties.snapshot_query.properties.subjects.items, value), [], value);
    }
    assert.deepEqual(checkValue(schema.properties.plot_event_ref, "plot-event:v1-e4"), []);
  });
});
