import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";
import { withAdoptableBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const SCRIPT = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");

/**
 * adopt 不再收 beat map 檔案：接受前要核的是正本的 beats（含 declared／forbidden）與正文的
 * `<span x-beat>` 對不對，再拿 declared 跟這份交易會碰的路徑比。所以 fixture 是一份
 * `outline/sequence-001.json` 加一段帶標記的正文，沒有別的 JSON 檔。
 */

// 測試自己放的 JSON 檔（transaction.json）；回傳絕對路徑給 CLI 參數。
function writeJson(book, rel, value) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
  return file;
}

function adopt(book, id, transaction, extra = []) {
  return spawnSync(execPath, [
    SCRIPT, "adopt", "--book", book, "--id", id, "--input", transaction, ...extra,
  ], { cwd: book, encoding: "utf8" });
}

const SPANNED_TEXT = '<span x-beat="B1" x-pov="character:阿明">新的正文。</span>\n';

function sequenceWith(declared) {
  return {
    schema_version: 1,
    kind: "sequence",
    id: "seq-001",
    plot_event_ref: "plot-event:E001",
    parts: [{ label: "第一段", summary: "開場", chapter_ids: [1] }],
    chapter_budget: 1,
    word_budget: 2000,
    scenes: [{ id: "scene-001", chapter: 1, order: 1, summary: "開場", beat_ids: ["B1"] }],
    beats: [{ serial_id: "B1", beat: "開場", declared }],
  };
}

describe("proposal adopt cli", () => {
  it("adopts a chapter end to end and is idempotent", () => withAdoptableBook(({ book, record, transaction, chapterPath, newText }) => {
    const transactionFile = writeJson(book, ".story/work/ch-001/transaction.json", transaction);
    writeJson(book, "outline/sequence-001.json", sequenceWith([
      { id: "i1", kind: "state-set", path: "context" },
    ]));

    const result = adopt(book, record.id, transactionFile);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /已採用/);
    assert.equal(readFileSync(chapterPath, "utf8"), newText);
    const state = trackingCommit.loadState(book);
    assert.equal(state.last_committed_chapter, 1);
    assert.ok(existsSync(join(book, ".story/proposals/accepted", record.id + ".json")));
    const journal = JSON.parse(readFileSync(join(book, `.story/work/adopt/${record.id}.json`), "utf8"));
    assert.equal(journal.status, "done");
    assert.equal(journal.beat_sheet, "outline/sequence-001.json");

    const again = adopt(book, record.id, transactionFile);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(trackingCommit.loadState(book).state_revision, state.state_revision);
  }, { newText: SPANNED_TEXT }));

  it("refuses an undeclared change before writing, and a deviation reason lets it through", () => withAdoptableBook(({ book, record, transaction, chapterPath }) => {
    const transactionFile = writeJson(book, ".story/work/ch-001/transaction.json", transaction);
    // 正文會改動 context，但這一拍什麼都沒宣告。
    writeJson(book, "outline/sequence-001.json", sequenceWith([]));

    const result = adopt(book, record.id, transactionFile);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /節拍表未通過/);
    assert.match(result.stderr, /交易有但沒有宣告：context/);
    assert.equal(readFileSync(chapterPath, "utf8"), "舊的正文。\n");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);

    const allowed = adopt(book, record.id, transactionFile, ["--deviation", "作者同意多記位置"]);
    assert.equal(allowed.status, 0, allowed.stderr);
    const journal = JSON.parse(readFileSync(join(book, `.story/work/adopt/${record.id}.json`), "utf8"));
    assert.equal(journal.deviation, "作者同意多記位置");
  }, { newText: SPANNED_TEXT }));

  it("refuses prose whose paragraphs do not say which beat they serve", () => withAdoptableBook(({ book, record, transaction, chapterPath }) => {
    const transactionFile = writeJson(book, ".story/work/ch-001/transaction.json", transaction);
    writeJson(book, "outline/sequence-001.json", sequenceWith([
      { id: "i1", kind: "state-set", path: "context" },
    ]));

    const result = adopt(book, record.id, transactionFile);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /第 1 段：段落沒有 span 包覆/);
    assert.equal(readFileSync(chapterPath, "utf8"), "舊的正文。\n");
  }));

  it("refuses an x-beat the 正本 does not declare", () => withAdoptableBook(({ book, record, transaction, chapterPath }) => {
    const transactionFile = writeJson(book, ".story/work/ch-001/transaction.json", transaction);
    writeJson(book, "outline/sequence-001.json", sequenceWith([
      { id: "i1", kind: "state-set", path: "context" },
    ]));

    const result = adopt(book, record.id, transactionFile);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /x-beat「B7」不在正本的 beats/);
    assert.equal(readFileSync(chapterPath, "utf8"), "舊的正文。\n");
  }, { newText: '<span x-beat="B7" x-pov="character:阿明">新的正文。</span>\n' }));

  it("adopts a chapter whose 正本 has no beats without a beat sheet check", () => withAdoptableBook(({ book, record, transaction, chapterPath }) => {
    const transactionFile = writeJson(book, ".story/work/ch-001/transaction.json", transaction);
    writeJson(book, "outline/sequence-001.json", { ...sequenceWith([]), beats: [] });

    const result = adopt(book, record.id, transactionFile);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(chapterPath, "utf8"), "新的正文。\n");
  }));
});
