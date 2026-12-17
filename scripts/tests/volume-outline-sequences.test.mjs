import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const schema = read("packages/knowledge/oh-story/skills/story-proposal/references/data/volume-outline.schema.json");
const refs = {
  ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")),
  "oh-story/core/v1": read("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
  "oh-story/chapter-card/v1": read("packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json"),
};

const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", refs);
const volume = (sections) => ({ schema_version: 1, kind: "volume-outline", id: "1", sections });

/**
 * 卷不再持有剪接單位：VolumeOutline.Cut 已併進 Sequence 的場景格，
 * 卷只留 id 弱連結（sections.sequence_ids），不複製內容。
 */
describe("volume outline keeps only weak links to sequences", () => {
  it("no longer defines a cut", () => {
    assert.equal(schema.$defs["VolumeOutline.Cut"], undefined);
    assert.equal(JSON.stringify(schema).includes("VolumeOutline.Cut"), false);
    assert.equal(schema.properties.sections.properties.cuts, undefined);
  });

  it("declares sequence_ids as an array of core slugs", () => {
    const field = schema.properties.sections.properties.sequence_ids;
    assert.equal(field.type, "array");
    assert.equal(field.items.$ref, "oh-story/core/v1#/$defs/Slug");
    assert.ok(typeof field.description === "string" && field.description.length > 0);
    // 只存 id：不要求必填，也不内嵌內容。
    assert.ok(!schema.properties.sections.required?.includes("sequence_ids"));
  });

  it("accepts a volume that names its sequences by id", () => {
    assert.deepEqual(errorsOf(volume({ sequence_ids: ["v1-s2", "v1-s3"] })), []);
    assert.deepEqual(errorsOf(volume({ sequence_ids: [] })), []);
  });

  it("rejects anything that is not a slug", () => {
    for (const bad of [
      ["V1 S2"],
      [""],
      ["books/volume-01.json"],
      ["sequence:v1-s2"],
      [1],
      [null],
      [{ id: "v1-s2" }],
      [{ id: "v1-s2", summary: "把內容也複製過來了。" }],
    ]) {
      assert.ok(errorsOf(volume({ sequence_ids: bad })).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects the cut's own fields at the volume level", () => {
    const errors = errorsOf(volume({
      sequence_ids: ["v1-s2"],
      cuts: [{ id: "v1-c1", chapter: 1, order: 1, summary: "還留在卷裡。" }],
    }));
    assert.ok(errors.length > 0);
    assert.ok(errors.some((item) => /cuts/.test(String(item))), "錯誤訊息要點名被移除的 cuts 段落");
  });

  it("the fields the cut had now live in the sequence", () => {
    const sequence = read("packages/knowledge/oh-story/skills/story-proposal/references/data/sequence.schema.json");
    const scene = sequence.$defs["Sequence.Scene"];
    for (const name of ["id", "chapter", "order", "summary", "beat_ids", "scene_id", "viewpoint_id", "place_slug", "time_span", "snapshot_query", "intimate_plan", "rejection"]) {
      assert.ok(scene.properties[name] !== undefined, "Scene 少了 " + name);
    }
    // 卷不重複這些欄位：弱連結只有 id。
    assert.deepEqual(Object.keys(schema.properties.sections.properties).filter((name) => name.includes("cut")), []);
  });
});

/**
 * 事件池只有一份 schema：VolumeOutline.EventSlot 已併入 narrative module 的 Volume.Slot。
 */
describe("event slots use the one Volume.Slot schema", () => {
  it("references Volume.Slot and no longer defines its own slot", () => {
    assert.equal(schema.$defs["VolumeOutline.EventSlot"], undefined);
    assert.equal(
      schema.properties.sections.properties.event_slots.items.$ref,
      "oh-story/module/narrative/v1#/$defs/Volume.Slot"
    );
  });

  it("accepts a slot and rejects a field the merged schema does not have", () => {
    const slot = {
      index: 1,
      event_slug: "evt-school-festival",
      event_source: "event",
      name: "體育祭",
      month: 6,
      chapter: 3,
      slot_status: "generated",
      score: 0,
      reason: "排在六月",
    };
    assert.deepEqual(errorsOf(volume({ event_slots: [slot] })), []);
    assert.ok(errorsOf(volume({ event_slots: [{ ...slot, event_id: "evt-old" }] })).length > 0);
  });
});
