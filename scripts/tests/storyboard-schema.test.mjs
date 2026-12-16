import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const schema = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/storyboard.schema.json"),
  "utf8"
));
const refs = {
  "oh-story/core/v1": JSON.parse(readFileSync(
    resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
    "utf8"
  )),
};

const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", refs);
const shot = {
  order: 1,
  looking_at: "她的手停在門把上",
  moving: "她推門",
  hidden: "門後是誰",
  sound: "走廊的雨聲",
  cut_to: "門開一半",
};
const scene = {
  id: "s1",
  name: "更衣室",
  place_id: "changing-room",
  present_ids: ["character:aya"],
  viewpoint_id: "character:aya",
  purpose: "她知道有人在等",
  shots: [shot],
};
const minimal = {
  schema_version: 1,
  kind: "storyboard",
  id: "sb-001",
  chapter: 1,
  title: "雨夜的更衣室",
  volume_segment: "L1-01 第一段劇情",
  goal: "她第一次主動",
  word_target: 2200,
  revision: 0,
  scenes: [scene],
  edit: { scene_links: "單場到底", ends_at: "門開一半" },
};

describe("storyboard schema", () => {
  it("accepts the template-shaped document", () => {
    assert.deepEqual(errorsOf(minimal), []);
  });

  it("accepts more than one scene and more than one shot", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      scenes: [scene, { ...scene, id: "s2", shots: [shot, { ...shot, order: 2 }] }],
    }), []);
  });

  it("rejects a missing top-level field", () => {
    for (const key of Object.keys(minimal)) {
      const bad = { ...minimal };
      delete bad[key];
      assert.ok(errorsOf(bad).length > 0, key);
    }
  });

  it("rejects a scene without a viewpoint, an empty cast or a bad ref", () => {
    assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, viewpoint_id: undefined }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, present_ids: [] }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, present_ids: ["aya"] }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, shots: [] }] }).length > 0);
  });

  it("rejects a shot that misses one of the five fields", () => {
    for (const key of ["looking_at", "moving", "hidden", "sound", "cut_to"]) {
      const bad = { ...shot };
      delete bad[key];
      assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, shots: [bad] }] }).length > 0, key);
    }
  });

  it("rejects an empty field, an unknown key and a bad count", () => {
    assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, shots: [{ ...shot, hidden: "" }] }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, scenes: [{ ...scene, shots: [{ ...shot, framing: "close_up" }] }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, word_target: 0 }).length > 0);
    assert.ok(errorsOf({ ...minimal, chapter: 0 }).length > 0);
    assert.ok(errorsOf({ ...minimal, revision: -1 }).length > 0);
  });
});
