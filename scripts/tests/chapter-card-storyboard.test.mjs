import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const card = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json"),
  "utf8"
));
const refs = {
  "oh-story/core/v1": JSON.parse(readFileSync(
    resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
    "utf8"
  )),
};

const errorsOf = (document) => jsonSchema.validate(card, document, card, "$", refs);
const withStoryboard = (storyboard) => ({
  schema_version: 1,
  kind: "chapter-card",
  id: "1",
  sections: { storyboard },
});

describe("chapter card storyboard reference", () => {
  it("is optional", () => {
    assert.deepEqual(errorsOf({ schema_version: 1, kind: "chapter-card", id: "1", sections: {} }), []);
  });

  it("accepts an id and a revision", () => {
    assert.deepEqual(errorsOf(withStoryboard({ id: "sb-001", revision: 0 })), []);
    assert.deepEqual(errorsOf(withStoryboard({ id: "sb-001", revision: 7 })), []);
  });

  it("rejects a missing revision, a negative one and an unknown key", () => {
    assert.ok(errorsOf(withStoryboard({ id: "sb-001" })).length > 0);
    assert.ok(errorsOf(withStoryboard({ id: "sb-001", revision: -1 })).length > 0);
    assert.ok(errorsOf(withStoryboard({ id: "sb-001", revision: 0, path: "x" })).length > 0);
  });

  it("rejects a malformed id", () => {
    for (const id of ["SB-001", "sb 001", "", 1]) {
      assert.ok(errorsOf(withStoryboard({ id, revision: 0 })).length > 0, String(id));
    }
  });
});

const withCast = (cast) => ({ schema_version: 1, kind: "chapter-card", id: "1", sections: { cast } });

describe("chapter card cast names characters by reference", () => {
  it("accepts character refs, and an empty list is still allowed", () => {
    assert.deepEqual(errorsOf(withCast([])), []);
    assert.deepEqual(errorsOf(withCast(["character:aya"])), []);
    assert.deepEqual(errorsOf(withCast(["character:aya", "character:mayo"])), []);
  });

  it("rejects a bare name, so the card and the storyboard can be compared", () => {
    for (const cast of [["aya"], ["aya", "character:mayo"], [""], ["character:"], ["character:aya a"], [null]]) {
      assert.ok(errorsOf(withCast(cast)).length > 0, JSON.stringify(cast));
    }
  });

  it("uses the same reference type as the storyboard scene roster", () => {
    const storyboard = JSON.parse(readFileSync(
      resolve("packages/knowledge/oh-story/shared/references/data/storyboard.schema.json"),
      "utf8"
    ));
    assert.equal(
      card.properties.sections.properties.cast.items.$ref,
      storyboard.$defs["Storyboard.Scene"].properties.present_ids.items.$ref,
      "cast 與 present_ids 必須是同一种身分型別，兩邊的名單才能比對",
    );
  });
});
