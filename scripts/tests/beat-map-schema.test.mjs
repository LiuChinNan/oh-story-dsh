import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const beatContract = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/beat_contract.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const schema = read("packages/knowledge/oh-story/skills/story-proposal/references/data/beat-map.schema.json");

const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", {});

const intent = (id, kind, path, extra = {}) => ({ id, kind, path, ...extra });
const minimalBeat = (beatId, start, end) => ({
  beat_id: beatId,
  paragraphs: [start, end],
});
const minimal = {
  schema_version: 1,
  kind: "beat-map",
  chapter: 3,
  beats: [minimalBeat("b1", 1, 4), minimalBeat("b2", 5, 9)],
};
const full = {
  schema_version: 1,
  kind: "beat-map",
  chapter: 3,
  beats: [
    {
      ...minimalBeat("b1", 1, 4),
      declared: [
        intent("i1", "knowledge-reveal", "characters.淺倉悠真.beliefs", { subject: "淺倉悠真" }),
        intent("i2", "relation-change", "characters.白山実咲.relationships"),
      ],
      forbidden: ["不許提及火流星群的真相"],
    },
    {
      ...minimalBeat("b2", 5, 9),
      declared: [intent("i3", "event-trigger", "timeline.E004")],
      forbidden: ["不許讓班導知道這晚的事"],
    },
  ],
};

describe("beat-map schema", () => {
  it("is a kind document with the beat-map envelope", () => {
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.equal(schema.$id, "oh-story/beat-map/v1");
    assert.equal(schema.properties.kind.const, "beat-map");
    assert.equal(schema.properties.schema_version.const, 1);
    assert.deepEqual(schema.required, ["schema_version", "kind", "chapter", "beats"]);
    assert.equal(schema.additionalProperties, false);
  });

  it("accepts a full map with two beats, declared intents and forbidden", () => {
    assert.deepEqual(errorsOf(full), []);
  });

  it("accepts beats without declared or forbidden (absent means empty)", () => {
    assert.deepEqual(errorsOf(minimal), []);
  });

  it("mirrors the runtime INTENT_KINDS as the single source", () => {
    const schemaKinds = schema.$defs.Intent.properties.kind.enum;
    assert.deepEqual(schemaKinds, beatContract.INTENT_KINDS);
  });

  it("rejects a wrong schema_version or a wrong kind", () => {
    for (const bad of [
      { ...full, schema_version: 2 },
      { ...full, schema_version: "1" },
      { ...full, kind: "beat_table" },
    ]) {
      assert.ok(errorsOf(bad).length > 0, JSON.stringify(bad).slice(0, 80));
    }
  });

  it("rejects a missing or non-array beats", () => {
    const missing = { ...full };
    delete missing.beats;
    assert.ok(errorsOf(missing).length > 0);
    assert.ok(errorsOf({ ...full, beats: "b1,b2" }).length > 0);
  });

  it("rejects a chapter that is not a positive integer", () => {
    for (const bad of [0, -1, 2.5, "3"]) {
      assert.ok(errorsOf({ ...full, chapter: bad }).length > 0, String(bad));
    }
  });

  it("rejects a beat without a beat_id or with an empty beat_id", () => {
    const noId = { ...minimalBeat("b1", 1, 4) };
    delete noId.beat_id;
    assert.ok(errorsOf({ ...full, beats: [noId, full.beats[1]] }).length > 0);
    assert.ok(errorsOf({ ...full, beats: [minimalBeat("", 1, 4), full.beats[1]] }).length > 0);
  });

  it("rejects paragraphs that are not exactly two positive integers", () => {
    for (const bad of [[1, 4, 9], [1], [0, 4], [1, 4.5], ["1", "4"], 4]) {
      assert.ok(errorsOf({ ...full, beats: [minimalBeat("b1", 1, 4), { ...full.beats[1], paragraphs: bad }] }).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects an unknown intent kind (the enum is the runtime list)", () => {
    const bad = JSON.parse(JSON.stringify(full));
    bad.beats[0].declared[0].kind = "feeling-change";
    const errors = errorsOf(bad);
    assert.ok(errors.length > 0);
    assert.ok(errors.some((item) => /kind/.test(String(item))), JSON.stringify(errors));
  });

  it("rejects an intent without path, without id, or with an empty id", () => {
    const noPath = { ...intent("i1", "state-set", "context"), path: undefined };
    const noId = { id: undefined, kind: "state-set", path: "context" };
    for (const bad of [noPath, noId, intent("", "state-set", "context")]) {
      const doc = JSON.parse(JSON.stringify(full));
      if (bad.path === undefined) delete doc.beats[0].declared[0].path;
      else if (bad.id === undefined) delete doc.beats[0].declared[0].id;
      else doc.beats[0].declared[0] = bad;
      assert.ok(errorsOf(doc).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects an empty string inside forbidden", () => {
    const doc = JSON.parse(JSON.stringify(full));
    doc.beats[0].forbidden = [""];
    assert.ok(errorsOf(doc).length > 0);
  });

  it("rejects unknown properties at every closed level", () => {
    assert.ok(errorsOf({ ...full, notes: "多餘的" }).length > 0);
    assert.ok(errorsOf({ ...full, beats: [{ ...full.beats[0], tone: "慢" }, full.beats[1]] }).length > 0);
    const doc = JSON.parse(JSON.stringify(full));
    doc.beats[0].declared[0].extra = "多餘的";
    assert.ok(errorsOf(doc).length > 0);
  });

  it("the same map still passes the runtime validator", () => {
    const { errors } = beatContract.validateBeatMap(full, { beatIds: ["b1", "b2"], paragraphCount: 9 });
    assert.deepEqual(errors, []);
  });
});
