import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const triggerLog = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/trigger_log.js"));

// 測試書的本輪快照與位置；交给共用的 trackingInitDocument，書本內容與原先一致。
const LINWAN_SNAPSHOT = {
  林晚: {
    identity: "劍客", location: "書房", goal: "找劍", state: "清醒",
    abilities_resources: [], relationships: [], beliefs: ["知道 A"], open_threads: [],
  },
};
const POSITION = { volume: "第一卷", volume_start_chapter: 1, story_time: "第一天", scene: "書房" };

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-manifest-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function checkpointOf(book) {
  return JSON.parse(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"));
}

function writeCheckpoint(book, value) {
  writeFileSync(join(book, "tracking/_tracking-state.json"), JSON.stringify(value, null, 2) + "\n");
}

describe("tracking checkpoint manifest", () => {
  it("commits every living-state entry with its digest and no content maps", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    const checkpoint = checkpointOf(book);
    assert.deepEqual(checkpoint.manifest.map((row) => row.path), [`characters/${mintXTag("characters.id", "林晚")}.json`]);
    for (const row of checkpoint.manifest) {
      const bytes = readFileSync(join(book, "tracking", row.path));
      assert.equal(row.kind, "tracking-character");
      assert.equal(row.id, mintXTag("characters.id", "林晚"));
      assert.equal(row.md5, createHash("md5").update(bytes).digest("hex"));
    }
    assert.equal(checkpoint.characters, undefined);
    assert.deepEqual(trackingCommit.loadState(book).characters.林晚.beliefs, ["知道 A"]);
  }));

  it("ignores an entry whose bytes no longer match the manifest", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    const file = join(book, "tracking", `characters/${mintXTag("characters.id", "林晚")}.json`);
    const document = JSON.parse(readFileSync(file, "utf8"));
    document.sections.beliefs = ["被手改的知識"];
    writeFileSync(file, JSON.stringify(document, null, 2) + "\n");
    assert.deepEqual(trackingCommit.loadState(book).characters, {});
  }));

  it("ignores an entry the manifest never committed", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    const extra = join(book, "tracking", `characters/${mintXTag("characters.id", "新角色")}.json`);
    mkdirSync(dirname(extra), { recursive: true });
    writeFileSync(extra, JSON.stringify({
      schema_version: 1, kind: "tracking-character", id: "新角色", origin: "tracking-commit",
      sections: { identity: "路人", beliefs: ["不該被讀"] },
    }) + "\n");
    assert.equal(trackingCommit.loadState(book).characters.新角色, undefined);
  }));

  it("refuses a checkpoint without a manifest but keeps the origin path for migration", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    const checkpoint = checkpointOf(book);
    delete checkpoint.manifest;
    writeCheckpoint(book, checkpoint);
    assert.throws(() => trackingCommit.loadState(book), /no manifest/);
    assert.deepEqual(trackingCommit.loadState(book, { allowLegacy: true }).characters.林晚.beliefs, ["知道 A"]);
  }));

  it("tolerates a missing committed file instead of failing the load", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    rmSync(join(book, "tracking", `characters/${mintXTag("characters.id", "林晚")}.json`));
    assert.deepEqual(trackingCommit.loadState(book).characters, {});
  }));

  it("refreshes the manifest after sync-views applies", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    const file = join(book, "tracking", `characters/${mintXTag("characters.id", "林晚")}.json`);
    const document = JSON.parse(readFileSync(file, "utf8"));
    document.sections.beliefs = ["被手改的知識"];
    writeFileSync(file, JSON.stringify(document, null, 2) + "\n");

    trackingCommit.syncViews(book, { apply: true });
    const checkpoint = checkpointOf(book);
    assert.equal(checkpoint.manifest.some((row) => row.path === `characters/${mintXTag("characters.id", "林晚")}.json`), false);
  }));

  it("reports entry files the manifest does not commit", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    writeFileSync(
      join(book, "tracking", `characters/${mintXTag("characters.id", "新角色")}.json`),
      JSON.stringify({ schema_version: 1, kind: "tracking-character", id: "新角色", origin: "tracking-commit", sections: {} }) + "\n"
    );
    const drift = [];
    trackingCommit.checkProject(book, { driftWarningsOut: drift });
    assert.deepEqual(drift.filter((row) => row.type === "uncommitted_entry").map((row) => row.file), [`characters/${mintXTag("characters.id", "新角色")}.json`]);
  }));

  it("reports a changed digest and a missing committed entry", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    const file = join(book, "tracking", `characters/${mintXTag("characters.id", "林晚")}.json`);
    const document = JSON.parse(readFileSync(file, "utf8"));
    document.sections.beliefs = ["被手改的知識"];
    writeFileSync(file, JSON.stringify(document, null, 2) + "\n");
    rmSync(join(book, "tracking/foreshadow"), { recursive: true, force: true });

    const drift = [];
    trackingCommit.checkProject(book, { driftWarningsOut: drift });
    assert.ok(drift.some((row) => row.type === "entry_digest_mismatch" && row.file === `characters/${mintXTag("characters.id", "林晚")}.json`));

    rmSync(file);
    const missing = [];
    trackingCommit.checkProject(book, { driftWarningsOut: missing });
    assert.ok(missing.some((row) => row.type === "missing_entry" && row.file === `characters/${mintXTag("characters.id", "林晚")}.json`));
  }));
});

// checkpoint 必須記錄自己代表觸發日誌的哪一個尾端：frameAt 靠它拒絕回放錯歷史。
describe("checkpoint trigger position", () => {
  it("init writes 0/0 and each commit follows the frozen log tail", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: LINWAN_SNAPSHOT, position: POSITION }));
    assert.deepEqual(checkpointOf(book).trigger_position, { chapter: 0, ordinal: 0 });

    triggerLog.writeTriggerLog(book, 1, [
      { point: { where: "chapter-enter" }, id: "c1", ordinal: 1, resolved: [] },
      { point: { where: "beat", id: "B1" }, id: "t1", ordinal: 2, resolved: [] },
    ]);
    assert.deepEqual(triggerLog.tailOf(book), { chapter: 1, ordinal: 2 });

    const { document } = trackingCommit.draftTransaction(book, 1);
    document.chapter_title = "尾端";
    document.delta.result = "觸發定案後提交，checkpoint 對準日誌尾端。";
    document.context.position.story_time = "第一天";
    document.context.position.scene = "書房";
    trackingCommit.applyTransaction(book, document);

    assert.deepEqual(checkpointOf(book).trigger_position, triggerLog.tailOf(book));
    assert.deepEqual(checkpointOf(book).trigger_position, { chapter: 1, ordinal: 2 });
  }));

  it("tailOf is 0/0 without a records directory and refuses malformed logs", () => withBook((book) => {
    assert.deepEqual(triggerLog.tailOf(book), { chapter: 0, ordinal: 0 });
    const dir = join(book, "tracking/records");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "ch-001.triggers.json"), JSON.stringify({ kind: "not-trigger-log", chapter: 1, records: [] }));
    assert.throws(() => triggerLog.tailOf(book), /kind 是/);
    writeFileSync(join(dir, "ch-001.triggers.json"), JSON.stringify({ kind: "trigger-log", chapter: 1, records: [{ id: "x", ordinal: "2" }] }));
    assert.throws(() => triggerLog.tailOf(book), /ordinal/);
  }));
});
