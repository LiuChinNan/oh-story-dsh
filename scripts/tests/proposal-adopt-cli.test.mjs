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

// 測試自己放的 JSON 檔（transaction.json 與 beat-map.json）；回傳絕對路徑給 CLI 參數。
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

describe("proposal adopt cli", () => {
  it("adopts a chapter end to end and is idempotent", () => withAdoptableBook(({ book, record, transaction, chapterPath, newText }) => {
    const transactionFile = writeJson(book, ".story/work/ch-001/transaction.json", transaction);
    const beatMap = writeJson(book, ".story/work/ch-001/beat-map.json", {
      schema_version: 1,
      kind: "beat-map",
      chapter: 1,
      beats: [{ beat_id: "B1", paragraphs: [1, 1], declared: [{ id: "i1", kind: "state-set", path: "context" }] }],
    });

    const result = adopt(book, record.id, transactionFile, ["--beat-map", beatMap]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /已採用/);
    assert.equal(readFileSync(chapterPath, "utf8"), newText);
    const state = trackingCommit.loadState(book);
    assert.equal(state.last_committed_chapter, 1);
    assert.ok(existsSync(join(book, ".story/proposals/accepted", record.id + ".json")));
    const journal = JSON.parse(readFileSync(join(book, `.story/work/adopt/${record.id}.json`), "utf8"));
    assert.equal(journal.status, "done");

    const again = adopt(book, record.id, transactionFile, ["--beat-map", beatMap]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(trackingCommit.loadState(book).state_revision, state.state_revision);
  }));

  it("refuses a beat map mismatch before writing and reports it", () => withAdoptableBook(({ book, record, transaction, chapterPath }) => {
    const transactionFile = writeJson(book, ".story/work/ch-001/transaction.json", transaction);
    const beatMap = writeJson(book, ".story/work/ch-001/beat-map.json", {
      schema_version: 1,
      kind: "beat-map",
      chapter: 1,
      beats: [{ beat_id: "B1", paragraphs: [1, 1], declared: [] }],
    });

    const result = adopt(book, record.id, transactionFile, ["--beat-map", beatMap]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /beat map 未通過/);
    assert.equal(readFileSync(chapterPath, "utf8"), "舊的正文。\n");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));
});
