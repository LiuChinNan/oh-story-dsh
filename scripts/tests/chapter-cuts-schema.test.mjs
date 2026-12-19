import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * chapter-cuts 是細綱的切點表：cut_slug 是身分，chapter 只是顯示順序。
 * 這裡只驗 schema 形狀；「beat 存在於細綱、每個 root 最多一個主章、章號連續」
 * 是 runtime 不變量，schema 判不到。
 */

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const dataDir = resolve("packages/knowledge/oh-story/shared/references/data");
const schema = JSON.parse(readFileSync(resolve(dataDir, "chapter-cuts.schema.json"), "utf8"));
const core = JSON.parse(readFileSync(resolve(dataDir, "core.schema.json"), "utf8"));
const refs = { ...jsonSchema.loadSchemaDirectory(dataDir), "oh-story/core/v1": core };
const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", refs);

const cut = (over = {}) => ({ cut_slug: "cut-001", chapter: 1, beat_ids: ["beat-01"], status: "draft", ...over });
const document = (over = {}) => ({ schema_version: 1, kind: "chapter-cuts", revision: 0, cuts: [cut()], ...over });

describe("chapter-cuts schema", () => {
  it("accepts a minimal cut table", () => {
    assert.deepEqual(errorsOf(document()), []);
  });

  it("accepts every lifecycle status but not written", () => {
    for (const status of ["draft", "approved", "rejected"]) {
      assert.deepEqual(errorsOf(document({ cuts: [cut({ status })] })), [], status);
    }
    assert.ok(errorsOf(document({ cuts: [cut({ status: "written" })] })).length > 0);
  });

  it("types cut_slug as a slug and chapter as a positive chapter number", () => {
    assert.ok(errorsOf(document({ cuts: [cut({ cut_slug: "Cut-001" })] })).length > 0);
    assert.ok(errorsOf(document({ cuts: [cut({ cut_slug: "cut 001" })] })).length > 0);
    assert.ok(errorsOf(document({ cuts: [cut({ chapter: 0 })] })).length > 0);
    assert.deepEqual(errorsOf(document({ cuts: [cut({ cut_slug: "cut-002", chapter: 12 })] })), []);
  });

  it("keeps beat_ids a unique rooted list, and allows none before beats exist", () => {
    assert.deepEqual(errorsOf(document({ cuts: [cut({ beat_ids: [] })] })), []);
    assert.equal(schema.$defs.ChapterCut.properties.beat_ids.uniqueItems, true);
    assert.ok(errorsOf(document({ cuts: [cut({ beat_ids: [""] })] })).length > 0);
    assert.deepEqual(errorsOf(document({ cuts: [cut({ beat_ids: ["beat-01", "beat-02"] })] })), []);
  });

  it("allows a null prose path and an optional display name", () => {
    assert.deepEqual(errorsOf(document({ cuts: [cut({ prose_path: null })] })), []);
    assert.deepEqual(errorsOf(document({ cuts: [cut({ prose_path: "chapters/cut-001/", display_name: "十八歲的流星" })] })), []);
  });

  it("requires revision and rejects unknown keys", () => {
    assert.ok(errorsOf({ schema_version: 1, kind: "chapter-cuts", cuts: [cut()] }).length > 0);
    assert.ok(errorsOf(document({ revision: -1 })).length > 0);
    assert.ok(errorsOf(document({ extra: true })).length > 0);
    assert.ok(errorsOf(document({ cuts: [cut({ md5: "deadbeef" })] })).length > 0);
  });

  it("carries the chapter-level planning attributes on the cut", () => {
    const row = cut({
      word_range: { min: 2000, max: 3000 },
      word_basis: "可見字元",
      stop_point: "停在門關上",
      hook: "誰在門後",
      stage: "發展",
      notes: { text: "下一章換景" },
      review_id: "review:r1",
    });
    assert.deepEqual(errorsOf(document({ cuts: [row] })), []);
    assert.ok(errorsOf(document({ cuts: [cut({ word_range: { min: -1 } })] })).length > 0);
    assert.ok(errorsOf(document({ cuts: [cut({ review_id: "not a ref" })] })).length > 0);
    assert.ok(errorsOf(document({ cuts: [cut({ hook: "" })] })).length > 0);
  });

  it("shares one Status fragment with the rest of the schemas", () => {
    assert.deepEqual(core.$defs.Status.enum, ["draft", "approved", "rejected"]);
    assert.equal(schema.$defs.ChapterCut.properties.status.$ref, "oh-story/core/v1#/$defs/Status");
  });
});
