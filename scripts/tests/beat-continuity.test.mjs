import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

import { withFixtureBook } from "./helpers/book-fixtures.mjs";

/**
 * 拍的連續性：大綱的 declared intents 是權威，AI 不能改，作者在衝突時裁決。
 *
 * 目前只有 knowledge-reveal 有前提：它要揭示的認知必須由更早被接受的拍建立。
 * 被否決的拍不貢獻任何意圖，所以後面的拍依賴它時就會被點名。
 */

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const { beatsOfChapter, continuityOf } = require(join(scripts, "beat-continuity.js"));
const proposals = require(join(scripts, "proposal.js"));

const create = (id, path) => ({ id, kind: "knowledge-create", path });
const reveal = (id, path) => ({ id, kind: "knowledge-reveal", path });
const BEATS = [
  { id: "beat-01", declared: [create("i1", "characters.aya.knowledge.secret")] },
  { id: "beat-02", declared: [reveal("i2", "characters.aya.knowledge.secret")] },
];

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "beat-continuity-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function write(book, rel, value) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n", "utf8");
  return file;
}

const outline = (book, beats, order = beats.map((beat) => beat.id)) => {
  write(book, "outline/chapter-cuts.json", { schema_version: 1, kind: "chapter-cuts", cuts: [{ cut_slug: "cut-001", chapter: 1, beat_ids: order }] });
  write(book, "outline/sequence-001.json", { schema_version: 1, kind: "sequence", beats: beats.map((beat) => ({ serial_id: beat.id, declared: beat.declared })) });
};

describe("beat continuity: the outline declares, the engine checks", () => {
  it("passes when the reveal follows an accepted create", () => {
    assert.deepEqual(continuityOf(BEATS, new Set(["beat-01", "beat-02"])), { ok: true, conflicts: [] });
  });

  it("names a reveal whose creating beat was not accepted", () => {
    const result = continuityOf(BEATS, new Set(["beat-02"]));
    assert.equal(result.ok, false);
    assert.equal(result.conflicts.length, 1);
    assert.equal(result.conflicts[0].beat, "beat-02");
    assert.equal(result.conflicts[0].path, "characters.aya.knowledge.secret");
  });

  it("does not let a rejected beat contribute its intent", () => {
    assert.equal(continuityOf(BEATS, new Set(["beat-01"])).ok, true, "只接受建立那一拍，沒有後續要求");
    assert.equal(continuityOf(BEATS, new Set(["beat-02"])).ok, false, "建立那一拍被否決，揭示就斷");
  });

  it("does not flag a reveal whose premise may come from an earlier chapter", () => {
    // 這份提案沒有任何人建立那個認知，所以不能斷定它是斷的。
    assert.equal(continuityOf([BEATS[1]], new Set(["beat-02"])).ok, true);
  });

  it("reads the chapter's beats in cut order and returns null without an outline", () => withBook((book) => {
    assert.equal(beatsOfChapter(book, 1), null, "沒有大綱不是錯誤");
    outline(book, [
      { id: "beat-02", declared: [reveal("i2", "x")] },
      { id: "beat-01", declared: [create("i1", "x")] },
    ], ["beat-01", "beat-02"]);
    assert.deepEqual(beatsOfChapter(book, 1).map((beat) => beat.id), ["beat-01", "beat-02"], "順序照 cut 的 beat_ids，不照檔案順序");
  }));
});

describe("accept: a beat that breaks continuity is refused until the author decides", () => {
  const CHAPTER = "chapters/第001章_十八歲的流星.md";
  const items = () => [
    { item_id: "b01", target: "chapter:1", section: "bbeat-01", op: "replace", after: "" },
    { item_id: "p01", target: "chapter:1", section: "p1", op: "replace", parent_item_id: "b01", after: "第一段改。" },
    { item_id: "b02", target: "chapter:1", section: "bbeat-02", op: "replace", after: "" },
    { item_id: "p02", target: "chapter:1", section: "p2", op: "replace", parent_item_id: "b02", after: "第二段改。" },
  ];

  it("refuses the revealing beat alone, accepts it with an author override", () => withFixtureBook("antqueen-beat-continuity", (book) => {
    const file = join(book, CHAPTER);
    const before = readFileSync(file, "utf8");
    const record = proposals.createProposal(book, { node: "volume.chapter.revise", items: items() });

    assert.throws(
      () => proposals.acceptProposal(book, record.id, { items: ["b02"], reason: "先收第二拍" }),
      /拍的狀態接不上/u
    );
    assert.equal(readFileSync(file, "utf8"), before, "被拒的裁決不動正文");

    const result = proposals.acceptProposal(book, record.id, { items: ["b02"], reason: "先收第二拍", override: "作者確認這一拍不依賴前一拍" });
    assert.equal(result.items.find((item) => item.item_id === "b02").override.reason, "作者確認這一拍不依賴前一拍");
    assert.notEqual(readFileSync(file, "utf8"), before, "override 之後才寫入");
  }));

  it("accepts both beats without an override", () => withFixtureBook("antqueen-beat-continuity", (book) => {
    const record = proposals.createProposal(book, { node: "volume.chapter.revise", items: items() });
    const result = proposals.acceptProposal(book, record.id, { items: ["b01", "b02"] });
    assert.equal(result.proposal_status, "accepted");
  }));

  it("remembers the beats an earlier proposal accepted", () => withFixtureBook("antqueen-beat-continuity", (book) => {
    const [b01, p01] = items();
    const first = proposals.createProposal(book, { node: "volume.chapter.revise", items: [b01, p01] });
    proposals.acceptProposal(book, first.id, { all: true });

    // 第二份提案重提兩拍，這次只收第二拍。第一拍已被上一份提案接受，
    // 所以它不是斷點；沒有跨提案記憶時，這裡會因為 offered 而誤報。
    const second = proposals.createProposal(book, { node: "volume.chapter.revise", items: items() });
    const result = proposals.acceptProposal(book, second.id, { items: ["b02"], reason: "第二拍" });
    assert.equal(result.proposal_status, "partial");
  }));
});
