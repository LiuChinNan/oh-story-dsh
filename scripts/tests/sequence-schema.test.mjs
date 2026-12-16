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
  event_id: "plot-event:v1-e4",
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
      "event_id",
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

  it("rejects a bad event_id that is not a logical reference", () => {
    for (const bad of ["", "plot event", "plot-event:", "books/x.json", 42]) {
      assert.ok(errorsOf({ ...minimal, event_id: bad }).length > 0, String(bad));
    }
  });

  it("rejects a bad id slug", () => {
    assert.ok(errorsOf({ ...minimal, id: "V1 S2" }).length > 0);
  });

  it("rejects an unknown key and a missing required field", () => {
    assert.ok(errorsOf({ ...minimal, act: "act-1" }).length > 0);
    for (const key of ["schema_version", "kind", "id", "event_id", "parts", "chapter_budget", "word_budget"]) {
      const bad = { ...minimal };
      delete bad[key];
      assert.ok(errorsOf(bad).length > 0, "少了 " + key + " 仍被接受");
    }
  });
});
