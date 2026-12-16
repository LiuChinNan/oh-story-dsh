import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const schema = read("packages/knowledge/oh-story/skills/story-proposal/references/data/snapshot.schema.json");
const refs = {
  "oh-story/core/v1": read("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
};

const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", refs);
const REQUIRED_FIELDS = ["schema_version", "kind", "subject", "volume", "chapter", "revision", "state"];
const minimal = {
  schema_version: 1,
  kind: "snapshot",
  subject: "character:aya",
  volume: 1,
  chapter: 12,
  revision: 0,
  state: [{ class_name: "World.Law", value: { statement: "夜間宵禁" } }],
};

describe("snapshot schema", () => {
  it("is one envelope for every subject", () => {
    assert.equal(schema.$id, "oh-story/snapshot/v1");
    assert.equal(schema.title, "snapshot");
    assert.equal(schema.properties.kind.const, "snapshot");
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, REQUIRED_FIELDS);
    assert.equal(schema.properties.subject.$ref, "oh-story/core/v1#/$defs/Ref");
    assert.equal(schema.properties.chapter.$ref, "oh-story/core/v1#/$defs/ChapterNumber");
    assert.equal(schema.properties.story_date.$ref, "oh-story/core/v1#/$defs/StoryDate");
  });

  it("keeps state as typed entries", () => {
    const state = schema.properties.state;
    assert.equal(state.type, "array");
    assert.equal(state.items.$ref, "#/$defs/Snapshot.StateEntry");
    const entry = schema.$defs["Snapshot.StateEntry"];
    assert.deepEqual(entry.required, ["class_name", "value"]);
    assert.equal(entry.additionalProperties, false);
    assert.match("World.Law", new RegExp(entry.properties.class_name.pattern));
    assert.doesNotMatch("world.law", new RegExp(entry.properties.class_name.pattern));
    assert.deepEqual(errorsOf({ ...minimal, state: [{ class_name: "World.Law", story_date: "2029-04", value: {} }] }), []);
    // 同一份封套換 subject 就用得著：world 與 faction 不需要另一個 kind。
    for (const subject of ["world:main", "faction:kendo-club", "place:tokyo-east"]) {
      assert.deepEqual(errorsOf({ ...minimal, subject }), []);
    }
  });

  it("accepts the minimal snapshot", () => {
    assert.deepEqual(errorsOf(minimal), []);
  });

  it("accepts a story date at month or day precision", () => {
    for (const story_date of ["2029-04", "2029-04-17", "2029-Q2", "2029"]) {
      assert.deepEqual(errorsOf({ ...minimal, story_date }), [], story_date);
    }
  });

  it("rejects a missing required field", () => {
    for (const key of REQUIRED_FIELDS) {
      const bad = { ...minimal };
      delete bad[key];
      assert.ok(errorsOf(bad).length > 0, "少了 " + key + " 仍被接受");
    }
  });

  it("rejects a subject that is not a logical reference", () => {
    for (const bad of ["aya", "character", "character:", "books/aya.json", 42]) {
      assert.ok(errorsOf({ ...minimal, subject: bad }).length > 0, String(bad));
    }
  });

  it("requires a volume starting at 1", () => {
    for (const bad of [0, -1, 1.5, "1"]) {
      assert.ok(errorsOf({ ...minimal, volume: bad }).length > 0, String(bad));
    }
  });

  it("requires a chapter number starting at 1", () => {
    for (const bad of [0, -3, "12"]) {
      assert.ok(errorsOf({ ...minimal, chapter: bad }).length > 0, String(bad));
    }
  });

  it("rejects a story date that is not a story date", () => {
    for (const bad of ["2029-13", "2029-1", "29-04-17", "2029-Q5", "四月下旬"]) {
      assert.ok(errorsOf({ ...minimal, story_date: bad }).length > 0, bad);
    }
  });

  it("requires a revision of 0 or more", () => {
    for (const bad of [-1, -100, 1.5]) {
      assert.ok(errorsOf({ ...minimal, revision: bad }).length > 0, String(bad));
    }
    assert.deepEqual(errorsOf({ ...minimal, revision: 0 }), []);
    assert.deepEqual(errorsOf({ ...minimal, revision: 41 }), []);
  });

  it("rejects a state that is not an entry array", () => {
    for (const bad of [{}, "composure=steady", null, 7]) {
      assert.ok(errorsOf({ ...minimal, state: bad }).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects a malformed entry", () => {
    for (const bad of [
      [{ value: {} }],
      [{ class_name: "world.law", value: {} }],
      [{ class_name: "World.Law" }],
      [{ class_name: "World.Law", value: 1 }],
      [{ class_name: "World.Law", value: {}, extra: 1 }],
      [{ class_name: "World.Law", story_date: "2029-13", value: {} }],
    ]) {
      assert.ok(errorsOf({ ...minimal, state: bad }).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects an unknown key", () => {
    for (const extra of [{ generated_by: "build-world" }, { story_date_kind: "month" }, { notes: "x" }]) {
      assert.ok(errorsOf({ ...minimal, ...extra }).length > 0, JSON.stringify(extra));
    }
  });
});
