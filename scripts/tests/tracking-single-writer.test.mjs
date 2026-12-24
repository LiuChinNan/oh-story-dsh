import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

/**
 * 單一寫入者守門：propose 只追加 Review 候選，不碰 checkpoint；
 * 只有 apply 提交時才寫 _tracking-state.json。
 * 獨立成檔，不修改已綁定在 .ael/ael.lock 的 verifier 檔。
 */
const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const trackingTransaction = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking-transaction.js"));
const { statePath, _hooks } = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking-io.js"));

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-single-writer-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function transactionDocument(book) {
  const { document } = trackingCommit.draftTransaction(book, 1);
  document.chapter_title = "開場";
  document.delta.result = "單一寫入者測試";
  document.context.position.story_time = "第一天";
  document.context.position.scene = "河堤";
  return document;
}

describe("tracking ownership: propose never writes the checkpoint", () => {
  it("writes _tracking-state.json only when apply commits", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const checkpoint = statePath(book);
    const original = _hooks.atomicWriteText;
    const checkpointWrites = [];
    _hooks.atomicWriteText = (filePath, payload) => {
      if (filePath === checkpoint) checkpointWrites.push(payload);
      return original(filePath, payload);
    };
    try {
      trackingTransaction.proposeTransaction(book, transactionDocument(book));
      assert.equal(checkpointWrites.length, 0, "propose 只追加 Review 候選，不寫 checkpoint");
      trackingCommit.applyTransaction(book, transactionDocument(book));
      assert.equal(checkpointWrites.length, 1, "只有 apply 寫 checkpoint");
    } finally {
      _hooks.atomicWriteText = original;
    }
  }));
});
