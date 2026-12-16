import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { validateStoryboard } = require(
  resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/storyboard.js")
);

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
const shot = { order: 1, focus_id: "character:aya", framing: "close_up", angle: "eye_level" };
const minimal = { schema_version: 1, kind: "storyboard", chapter: 1, revision: 0, shots: [shot] };

describe("storyboard schema", () => {
  it("accepts the minimal storyboard and every framing", () => {
    assert.deepEqual(errorsOf(minimal), []);
    for (const framing of ["close_up", "medium", "wide", "insert", "over_shoulder"]) {
      assert.deepEqual(errorsOf({ ...minimal, shots: [{ ...shot, framing }] }), []);
    }
  });

  it("accepts optional hints only when they add something", () => {
    assert.deepEqual(errorsOf({
      ...minimal,
      shots: [{ ...shot, viewpoint_id: "character:mahiru", emphasis: "手指停在門把上", motion: "push_in" }],
    }), []);
  });

  it("rejects unknown keys at both levels", () => {
    assert.ok(errorsOf({ ...minimal, book: "x" }).length > 0);
    assert.ok(errorsOf({ ...minimal, shots: [{ ...shot, place_id: "place:studio" }] }).length > 0);
  });

  it("rejects a shot that misses a framing, an angle, a focus or an order", () => {
    for (const bad of [
      { ...shot, framing: undefined },
      { ...shot, angle: undefined },
      { ...shot, focus_id: undefined },
      { ...shot, order: undefined },
    ]) {
      assert.ok(errorsOf({ ...minimal, shots: [bad] }).length > 0, JSON.stringify(bad));
    }
  });

  it("rejects unknown enum values and malformed refs", () => {
    assert.ok(errorsOf({ ...minimal, shots: [{ ...shot, framing: "extreme_close_up" }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, shots: [{ ...shot, angle: "tilted" }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, shots: [{ ...shot, motion: "zoom" }] }).length > 0);
    assert.ok(errorsOf({ ...minimal, shots: [{ ...shot, focus_id: "aya" }] }).length > 0);
  });

  it("rejects an empty shot list, a negative revision and a zero order", () => {
    assert.ok(errorsOf({ ...minimal, shots: [] }).length > 0);
    assert.ok(errorsOf({ ...minimal, revision: -1 }).length > 0);
    assert.ok(errorsOf({ ...minimal, shots: [{ ...shot, order: 0 }] }).length > 0);
  });
});

describe("storyboard document rules", () => {
  it("accepts one order per shot", () => {
    assert.deepEqual(validateStoryboard(minimal), []);
    assert.deepEqual(validateStoryboard({ ...minimal, shots: [shot, { ...shot, order: 2 }] }), []);
  });

  it("reports a duplicated order and an empty list", () => {
    const duplicated = validateStoryboard({ ...minimal, shots: [shot, { ...shot, order: 1 }] });
    assert.equal(duplicated.length, 1);
    assert.match(duplicated[0], /order: 1 already used/);
    assert.equal(validateStoryboard({ ...minimal, shots: [] }).length, 1);
  });
});
