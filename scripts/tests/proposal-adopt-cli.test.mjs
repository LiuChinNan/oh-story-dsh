import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const proposals = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const SCRIPT = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "proposal-adopt-cli-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function initDocument() {
  return {
    schema_version: 1,
    book_title: "測試書",
    last_chapter: 0,
    context: {
      position: { volume: "第一卷", volume_start_chapter: 1, story_time: "起點", scene: "開場" },
      long_term_constraints: [],
      active_character_names: [],
      continuity_risks: [],
    },
    character_snapshots: {},
    foreshadow: [],
    timeline_events: [],
  };
}

function adoptBook(book) {
  write(book, "chapters/第001章_開場.md", "舊的正文。\n");
  trackingCommit.initialize(book, initDocument());
  const record = proposals.createProposal(book, {
    node: "volume.chapter.write",
    items: [{ item_id: "i1", target: "chapter:1", op: "replace", after: "新的正文。\n" }],
  });
  const { document } = trackingCommit.draftTransaction(book, 1);
  document.chapter_title = "開場";
  document.delta.result = "主角入局";
  document.context.position.story_time = "第一天";
  document.context.position.scene = "書房";
  const transaction = write(book, ".story/work/ch-001/transaction.json", JSON.stringify(document, null, 2) + "\n");
  return { record, transaction };
}

function adopt(book, id, transaction, extra = []) {
  return spawnSync(execPath, [
    SCRIPT, "adopt", "--book", book, "--id", id, "--input", transaction, ...extra,
  ], { cwd: book, encoding: "utf8" });
}

describe("proposal adopt cli", () => {
  it("adopts a chapter end to end and is idempotent", () => withBook((book) => {
    const { record, transaction } = adoptBook(book);
    const beatMap = write(book, ".story/work/ch-001/beat-map.json", JSON.stringify({
      schema_version: 1,
      kind: "beat-map",
      chapter: 1,
      beats: [{ beat_id: "B1", paragraphs: [1, 1], declared: [{ id: "i1", kind: "state-set", path: "context" }] }],
    }, null, 2) + "\n");

    const result = adopt(book, record.id, transaction, ["--beat-map", beatMap]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /已採用/);
    assert.equal(readFileSync(join(book, "chapters/第001章_開場.md"), "utf8"), "新的正文。\n");
    const state = trackingCommit.loadState(book);
    assert.equal(state.last_committed_chapter, 1);
    assert.ok(existsSync(join(book, ".story/proposals/accepted", record.id + ".json")));
    const journal = JSON.parse(readFileSync(join(book, `.story/work/adopt/${record.id}.json`), "utf8"));
    assert.equal(journal.status, "done");

    const again = adopt(book, record.id, transaction, ["--beat-map", beatMap]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(trackingCommit.loadState(book).state_revision, state.state_revision);
  }));

  it("refuses a beat map mismatch before writing and reports it", () => withBook((book) => {
    const { record, transaction } = adoptBook(book);
    const beatMap = write(book, ".story/work/ch-001/beat-map.json", JSON.stringify({
      schema_version: 1,
      kind: "beat-map",
      chapter: 1,
      beats: [{ beat_id: "B1", paragraphs: [1, 1], declared: [] }],
    }, null, 2) + "\n");

    const result = adopt(book, record.id, transaction, ["--beat-map", beatMap]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /beat map 未通過/);
    assert.equal(readFileSync(join(book, "chapters/第001章_開場.md"), "utf8"), "舊的正文。\n");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));
});
