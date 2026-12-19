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
  ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")),
  "oh-story/core/v1": JSON.parse(readFileSync(
    resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"),
    "utf8"
  )),
};

const errorsOf = (document) => jsonSchema.validate(card, document, card, "$", refs);
const cuts = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/shared/references/data/chapter-cuts.schema.json"),
  "utf8"
));
const errorsOfCut = (document) => jsonSchema.validate(cuts, document, cuts, "$", refs);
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

  it("accepts a slug and a revision", () => {
    assert.deepEqual(errorsOf(withStoryboard({ storyboard_slug: "sb-001", revision: 0 })), []);
    assert.deepEqual(errorsOf(withStoryboard({ storyboard_slug: "sb-001", revision: 7 })), []);
  });

  it("rejects a missing revision, a negative one and an unknown key", () => {
    assert.ok(errorsOf(withStoryboard({ storyboard_slug: "sb-001" })).length > 0);
    assert.ok(errorsOf(withStoryboard({ storyboard_slug: "sb-001", revision: -1 })).length > 0);
    assert.ok(errorsOf(withStoryboard({ storyboard_slug: "sb-001", revision: 0, path: "x" })).length > 0);
  });

  it("rejects a malformed slug", () => {
    for (const slug of ["SB-001", "sb 001", "", 1]) {
      assert.ok(errorsOf(withStoryboard({ storyboard_slug: slug, revision: 0 })).length > 0, String(slug));
    }
  });
});

const withCast = (cast) => ({
  schema_version: 1,
  kind: "chapter-cuts",
  revision: 0,
  cuts: [{ cut_slug: "cut-001", chapter: 1, beat_ids: ["beat-01"], status: "draft", cast }],
});

describe("chapter cut cast names characters by reference", () => {
  it("accepts character refs, and an empty list is still allowed", () => {
    assert.deepEqual(errorsOfCut(withCast([])), []);
    assert.deepEqual(errorsOfCut(withCast(["character:aya"])), []);
    assert.deepEqual(errorsOfCut(withCast(["character:aya", "character:mayo"])), []);
  });

  it("rejects a bare name, so the card and the storyboard can be compared", () => {
    for (const cast of [["aya"], ["aya", "character:mayo"], [""], ["character:"], ["character:aya a"], [null]]) {
      assert.ok(errorsOfCut(withCast(cast)).length > 0, JSON.stringify(cast));
    }
  });

  it("uses the same reference type as the storyboard scene roster", () => {
    const storyboard = JSON.parse(readFileSync(
      resolve("packages/knowledge/oh-story/skills/story-long-write/references/data/storyboard.schema.json"),
      "utf8"
    ));
    assert.equal(
      cuts.$defs.ChapterCut.properties.cast.items.$ref,
      storyboard.$defs["Storyboard.Scene"].properties.present_ids.items.$ref,
      "cast 與 present_ids 必須是同一种身分型別，兩邊的名單才能比對",
    );
  });
});

const CHARACTER_REF = "oh-story/core/v1#/$defs/CharacterRef";
const OK_REFS = ["character:aya", "character:lin-wan", "character:江晨", "character:Upper", "character:aya-2"];
const BAD_REFS = ["character:", "character:Bad Slug", "place:aya", "aya", "Character:aya"];

describe("chapter cut cast names characters by the named type", () => {
  it("points at core CharacterRef, not the general Ref", () => {
    const core = refs["oh-story/core/v1"];
    assert.equal(cuts.$defs.ChapterCut.properties.cast.items.$ref, CHARACTER_REF);
    // 具名型別本身要有可檢查的 pattern，不能只寫在 description 裡。
    assert.equal(core.$defs.CharacterRef.type, "string");
    assert.equal(core.$defs.CharacterRef.pattern, "^character:[^\\s/\\\\]+$");
  });

  it("accepts character: followed by any Ref id, including a Chinese entry name", () => {
    for (const value of OK_REFS) {
      assert.deepEqual(errorsOfCut(withCast([value])), [], value);
    }
  });

  it("rejects an empty id, a space, another kind and a bare name", () => {
    for (const value of BAD_REFS) {
      assert.ok(errorsOfCut(withCast([value])).length > 0, value);
    }
  });

  it("keeps the general Ref general, so only role fields were tightened", () => {
    const core = refs["oh-story/core/v1"];
    for (const value of ["place:aya", "item:old-letter", "faction:0123456789abcdef"]) {
      assert.deepEqual(jsonSchema.validate(core.$defs.Ref, value, core, "$", refs), [], value);
    }
    for (const value of BAD_REFS) {
      assert.ok(jsonSchema.validate(core.$defs.CharacterRef, value, core, "$", refs).length > 0, value);
    }
  });
});
