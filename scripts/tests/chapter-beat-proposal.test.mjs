import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * 章節正文的決定單位是拍（beat），段落只是它的排版。
 *
 * 一個拍是 `b<beat>` 且 `parent_item_id` 為 null 的項目；它的段落是 `p<N>` 且
 * `parent_item_id` 指向那個拍的子項目。規則都落在 acceptProposal：
 *   - 作者不能對段落單獨表態，要點名就點名那個拍（訊息要點名該拍）。
 *   - 接受一個拍，把它還沒決定的段落全部帶進來；拍本身不寫任何檔案，只標成已決定。
 *   - 一個拍至少要有一個段落，否則這次表態沒有產出，寫任何東西之前先拒掉。
 *   - 被否決的拍連同它的段落一起被否決，理由同一個。
 *   - 既有保證不變：一章一次寫入、重複的 p<N> 拒、超出範圍拒、只支援 replace。
 */

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const proposals = require(join(scripts, "proposal.js"));

function makeBook() {
  return mkdtempSync(join(tmpdir(), "chapter-beat-"));
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function withBook(run) {
  const book = makeBook();
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

// 四個自然段：b01 管第 1、2 段，b02 管第 3、4 段。
const PROSE = "第一段。\n\n第二段。\n\n第三段。\n\n第四段。\n";
const CHAPTER = "chapters/第001章_測試.md";
const TARGET = "chapter:1";

const beat = (item_id, section) => ({ item_id, target: TARGET, section, op: "replace", after: "" });
const paragraph = (item_id, parent_item_id, section, after) => ({ item_id, target: TARGET, section, op: "replace", parent_item_id, after });
const BEAT_ONE = beat("b01", "b01");
const BEAT_TWO = beat("b02", "b02");
const P1 = () => paragraph("p01", "b01", "p1", "第一段改。");
const P2 = () => paragraph("p02", "b01", "p2", "第二段改。");
const P3 = () => paragraph("p03", "b02", "p3", "第三段改。");
const P4 = () => paragraph("p04", "b02", "p4", "第四段改。");
const TWO_BEATS = () => [BEAT_ONE, P1(), P2(), BEAT_TWO, P3(), P4()];
const statusOf = (record, id) => record.items.find((item) => item.item_id === id).item_status;

describe("accept: a beat is the unit the author decides", () => {
  it("accepting one beat applies its paragraphs and leaves the other beat's prose byte for byte", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, { node: "volume.chapter.revise", items: TWO_BEATS() });
    const result = proposals.acceptProposal(book, record.id, { items: ["b01"], reason: "第二拍之後再說" });
    // 兩個段落由同一次寫入落地：任何一次用舊讀取的覆寫都會抹掉其中一段。
    assert.equal(readFileSync(file, "utf8"), "第一段改。\n\n第二段改。\n\n第三段。\n\n第四段。\n");
    // 接受一個拍就把它還沒決定的段落都帶進來，不必逐段點名。
    assert.equal(statusOf(result, "b01"), "accepted");
    assert.equal(typeof result.items.find((item) => item.item_id === "b01").accepted_at, "string", "拍要標成已決定");
    assert.equal(statusOf(result, "p01"), "accepted");
    assert.equal(statusOf(result, "p02"), "accepted");
    assert.equal(result.proposal_status, "partial");
  }));

  it("a beat parent writes nothing itself", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      // 拍的 after 是空字串：正文只由段落承擔，所以它不進 merge，也不寫檔案。
      items: [beat("b01", "b01"), paragraph("p01", "b01", "p2", "只改第二段。")],
    });
    const result = proposals.acceptProposal(book, record.id, { all: true });
    assert.equal(statusOf(result, "b01"), "accepted");
    assert.equal(statusOf(result, "p01"), "accepted");
    assert.equal(readFileSync(file, "utf8"), "第一段。\n\n只改第二段。\n\n第三段。\n\n第四段。\n");
    assert.equal(result.proposal_status, "accepted");
  }));

  it("refuses deciding a paragraph on its own and names the beat to decide instead", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, { node: "volume.chapter.revise", items: TWO_BEATS() });
    assert.throws(
      () => proposals.acceptProposal(book, record.id, { items: ["p01"], reason: "只要第一段" }),
      (error) => /段落由拍決定/u.test(error.message) && /b01/u.test(error.message),
      "要擋下對段落單獨表態，並點名它所屬的拍"
    );
    assert.equal(readFileSync(file, "utf8"), PROSE, "被拒的表態一個字都不寫");
  }));

  it("rejecting a beat rejects its paragraphs with the same reason", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, { node: "volume.chapter.revise", items: TWO_BEATS() });
    const result = proposals.acceptProposal(book, record.id, { items: ["b01"], reason: "b02 這拍整段砍掉" });
    for (const id of ["b02", "p03", "p04"]) {
      const item = result.items.find((entry) => entry.item_id === id);
      assert.equal(item.item_status, "rejected", id);
      assert.equal(item.rejection.reason, "b02 這拍整段砍掉", id + " 要用同一個理由");
      assert.equal(typeof item.rejection.at, "string", id);
    }
    assert.equal(readFileSync(file, "utf8"), "第一段改。\n\n第二段改。\n\n第三段。\n\n第四段。\n");
  }));

  it("refuses a beat with no paragraph before writing anything", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, { node: "volume.chapter.revise", items: [beat("b09", "b09")] });
    assert.throws(
      () => proposals.acceptProposal(book, record.id, { all: true }),
      (error) => /拍沒有段落可以決定/u.test(error.message) && /b09/u.test(error.message),
      "沒有段落的拍不是決定"
    );
    assert.equal(readFileSync(file, "utf8"), PROSE, "被拒的拍不留任何寫入");
  }));
});

describe("accept: the beat group keeps the paragraph guarantees", () => {
  it("refuses the same p<N> claimed by two beats and leaves the chapter unchanged", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, P1(), BEAT_TWO, paragraph("p03", "b02", "p1", "第一段另一個寫法。")],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /同一個段落有兩個提案項目：p1/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));

  it("refuses an out-of-range p<N> under a beat and leaves the chapter unchanged", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, paragraph("p09", "b01", "p9", "沒有第九段。")],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /段落索引超出範圍：p9/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));

  it("refuses a chapter that mixes a whole-file item with a beat", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [{ item_id: "whole", target: TARGET, op: "replace", after: "整章重寫。\n" }, BEAT_ONE, P1()],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /同一章不能同時有整檔與段落項目/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));

  it("refuses a paragraph child that is not a replace", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, { item_id: "p01", target: TARGET, section: "p2", op: "append", parent_item_id: "b01", after: "追加一段。\n" }],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /章節段落目前只支援 replace：p2 append/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));
});
