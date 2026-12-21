import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

/**
 * A chapter transaction may carry the adult intimacy record (Intimacy.Record)
 * that the chapter actually wrote. The plan stays in Sequence.Scene.intimate_plan;
 * the record rides the chapter record file and comes back on prefill unchanged.
 */
const require = createRequire(import.meta.url);
const tx = require(resolve("packages/knowledge/oh-story/shared/scripts/tracking-transaction.js"));

const RECORD = {
  consent: { model: "negotiated", evidence: "「要不要」／「要」" },
  warnings: ["explicit_sexual_content"],
  orgasm: { count: 1, character_ids: ["d14a0345d6a41c15"], aftermath: "把吹風機的線收好" },
  aftercare: "先問要不要喝水",
  narrative_function: "權力翻轉",
  direction: "由提出條件的一方主導",
};

const normalize = (delta) =>
  tx.normalizeDelta(delta, { throughChapter: 13, snapshots: {}, existingCoreNames: new Set() });

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("intimate record in a chapter transaction", () => {
  it("carries the intimacy record through normalization", () => {
    const delta = normalize({ result: "本章有成人向記錄", intimate: RECORD });
    assert.deepEqual(delta.intimate, RECORD);
  });

  it("rejects a record field the intimacy contract does not know", () => {
    assert.throws(
      () => normalize({ result: "x", intimate: { ...RECORD, bogus: true } }),
      /intimate/
    );
  });

  it("round-trips the record through the chapter record file", () => {
    const dir = mkdtempSync(join(tmpdir(), "intimate-record-"));
    dirs.push(dir);
    const file = join(dir, "ch-009.md");
    const delta = normalize({ result: "本章有成人向記錄", intimate: RECORD });
    writeFileSync(file, tx.renderDelta(9, "深夜的點名簿", delta, new Set(["淺倉悠真"])));
    assert.deepEqual(tx.parseChapterRecord(file).intimate, RECORD);
  });

  it("reads a record written with Traditional Chinese labels", () => {
    const dir = mkdtempSync(join(tmpdir(), "intimate-record-"));
    dirs.push(dir);
    const file = join(dir, "ch-009.md");
    writeFileSync(
      file,
      [
        "# 第009章 · 深夜的點名簿",
        "- 結果：她在玄關先開口。",
        "- 下一章承諾：把簿子還回去",
        "",
        "## 親密記錄",
        "- 同意：negotiated",
        "- 同意證據：她問「要不要」，他說「要」",
        "- 事後照護：先問要不要喝水",
        "- 敘事功能：權力翻轉",
        "",
      ].join("\n")
    );
    const record = tx.parseChapterRecord(file);
    assert.equal(record.result, "她在玄關先開口。");
    assert.deepEqual(record.next_chapter_commitments, ["把簿子還回去"]);
    assert.equal(record.intimate.consent.model, "negotiated");
    assert.equal(record.intimate.consent.evidence, "她問「要不要」，他說「要」");
    assert.equal(record.intimate.aftercare, "先問要不要喝水");
    assert.equal(record.intimate.narrative_function, "權力翻轉");
  });
});
