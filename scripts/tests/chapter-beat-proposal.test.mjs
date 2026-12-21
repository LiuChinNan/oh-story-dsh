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
 *   - 既有保證不變：一章一次寫入、重複的 p<N> 拒、超出範圍拒。
 *
 * 段落項目支援三種操作，全部對同一份基準正文一次算完、再一次寫入：
 *   replace p<N> 取代第 N 段；delete p<N> 刪掉第 N 段（連同它後面的一個分隔）；
 *   append p<N> 在第 N 段之後插入一段（p0 是最前面），after 就是新段正文。
 * 同一批裡兩個項目不能搶同一個 N，不論操作；項目在提案裡的順序不影響結果。
 * 存活的段落與它們之間的分隔逐字節保留。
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

// 四個自然段、以空行分隔，結尾一個換行：b01 管第 1、2 段，b02 管第 3、4 段。
const PROSE = "第一段。\n\n第二段。\n\n第三段。\n\n第四段。\n";
const CHAPTER = "chapters/第001章_測試.md";
const TARGET = "chapter:1";

const beat = (item_id, section) => ({ item_id, target: TARGET, section, op: "replace", after: "" });
const paragraph = (item_id, parent_item_id, section, after) => ({ item_id, target: TARGET, section, op: "replace", parent_item_id, after });
// 插入：在第 N 段之後放一段新正文（p0 是最前面）。刪除：去掉第 N 段和它後面的一個分隔。
const insert = (item_id, parent_item_id, section, after) => ({ item_id, target: TARGET, section, op: "append", parent_item_id, after });
const remove = (item_id, parent_item_id, section) => ({ item_id, target: TARGET, section, op: "delete", parent_item_id, after: "" });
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
      items: [BEAT_ONE, paragraph("p01", "b01", "p2", "只改第二段。")],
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

describe("accept: a beat's paragraphs replace, insert and delete in one pass", () => {
  it("inserts a paragraph after p2 and reuses the separator it lands next to", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, insert("i01", "b01", "p2", "插進第二段之後。")],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    // 插入用的分隔就是它旁邊那一個：第二段後面的 \n\n；第二段本身一個字不動。
    assert.equal(readFileSync(file, "utf8"), "第一段。\n\n第二段。\n\n插進第二段之後。\n\n第三段。\n\n第四段。\n");
  }));

  it("inserts at the very start with p0", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, insert("i00", "b01", "p0", "放在最前面。")],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    assert.equal(readFileSync(file, "utf8"), "放在最前面。\n\n第一段。\n\n第二段。\n\n第三段。\n\n第四段。\n");
  }));

  it("deletes a paragraph and drops one adjacent separator with it", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_TWO, remove("d03", "b02", "p3")],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    // 第三段與它後面的分隔一起消失；第一、二、四段與它們之間的分隔逐字節不動。
    assert.equal(readFileSync(file, "utf8"), "第一段。\n\n第二段。\n\n第四段。\n");
  }));

  it("applies a replace, a delete and two inserts against one base in a single write", () => withBook((book) => {
    // 四個位置各由一個項目搶，全部指同一份 base：p1 被取代、p2 被刪掉、
    // p3 之後插入一段、p4（最後那段）之後再接一段。
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [
        BEAT_ONE,
        paragraph("r01", "b01", "p1", "第一段改。"),
        remove("d02", "b01", "p2"),
        BEAT_TWO,
        insert("i03", "b02", "p3", "插在第三段之後。"),
        insert("i04", "b02", "p4", "加在結尾。"),
      ],
    });
    const result = proposals.acceptProposal(book, record.id, { all: true });
    const MIXED = "第一段改。\n\n第三段。\n\n插在第三段之後。\n\n第四段。\n\n加在結尾。\n";
    assert.equal(readFileSync(file, "utf8"), MIXED);
    for (const id of ["b01", "r01", "d02", "b02", "i03", "i04"]) {
      assert.equal(statusOf(result, id), "accepted", id);
    }
  }));

  it("replaces the last paragraph and keeps the file's own final line break", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_TWO, paragraph("r04", "b02", "p4", "第四章節改寫。")],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    assert.equal(readFileSync(file, "utf8"), "第一段。\n\n第二段。\n\n第三段。\n\n第四章節改寫。\n");
  }));

  it("refuses to name a paragraph past the last one", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, paragraph("r05", "b01", "p5", "第四段之外沒有正文。")],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /段落索引超出範圍：p5（共 4 段）/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));

  it("appends at the end of a chapter that has no final line break", () => withBook((book) => {
    // 沒有檔尾換行時，最後那一段本身就是結尾的插入點：p3 是第三段之後。
    const BASE = "第一段。\n\n第二段。\n\n第三段。";
    const file = write(book, CHAPTER, BASE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, insert("i03", "b01", "p3", "加在結尾。")],
    });
    proposals.acceptProposal(book, record.id, { all: true });
    assert.equal(readFileSync(file, "utf8"), "第一段。\n\n第二段。\n\n第三段。\n\n加在結尾。");
  }));

  it("refuses the same p<N> claimed by a replace and an insert", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [
        BEAT_ONE,
        paragraph("r02", "b01", "p2", "第二段改。"),
        insert("i02", "b01", "p2", "第二段之後。"),
      ],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /同一個段落位置有兩個提案項目：p2/u);
    assert.equal(readFileSync(file, "utf8"), PROSE, "被拒的這一次連一個字節都沒動");
  }));

  it("refuses an out-of-range insert and delete before writing", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const afterEnd = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, insert("i09", "b01", "p9", "沒有第九段。")],
    });
    assert.throws(() => proposals.acceptProposal(book, afterEnd.id, { all: true }), /段落索引超出範圍：p9（共 4 段）/u);
    const pastEnd = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, remove("d05", "b01", "p5")],
    });
    assert.throws(() => proposals.acceptProposal(book, pastEnd.id, { all: true }), /段落索引超出範圍：p5（共 4 段）/u);
    assert.equal(readFileSync(file, "utf8"), PROSE, "被拒的索引一個字節都不動");
  }));

  it("refuses to name the place before the first paragraph with replace or delete", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, remove("d00", "b01", "p0")],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /p0 只在追加時表示最前面，不能取代或刪除第 0 段/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));

  it("refuses a non-string after for a paragraph edit", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, { item_id: "i02", target: TARGET, section: "p2", op: "append", parent_item_id: "b01", after: { text: "段落不是物件。" } }],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /章節段落的 after 必須是字串：p2/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));

  it("reaches the same text whatever order the items are written in", () => {
    const MIXED = "第一段改。\n\n第二段。\n\n插在第二段之後。\n";
    // 四個段落編輯各搶 p1、p2、p3、p4，彼此不相干；拍排在它的段落前面（create
    // 的規則）。這裡換的是每個拍內部段落的順序，以及兩個拍的先後。
    const groupOne = () => [paragraph("r01", "b01", "p1", "第一段改。"), insert("i02", "b01", "p2", "插在第二段之後。")];
    const groupTwo = () => [remove("d03", "b02", "p3"), remove("d04", "b02", "p4")];
    const seen = new Set();
    for (const order of [
      [BEAT_ONE, ...groupOne(), BEAT_TWO, ...groupTwo()],
      [BEAT_TWO, ...groupTwo().reverse(), BEAT_ONE, ...groupOne().reverse()],
    ]) {
      withBook((book) => {
        const file = write(book, CHAPTER, PROSE);
        const record = proposals.createProposal(book, { node: "volume.chapter.revise", items: order });
        const result = proposals.acceptProposal(book, record.id, { all: true });
        assert.equal(statusOf(result, "d04"), "accepted", "p4 的刪除在任何排列都要被接受");
        seen.add(readFileSync(file, "utf8"));
      });
    }
    assert.deepEqual([...seen], [MIXED], "同一批編輯換序走一遍，結果逐字節相同");
  });
});

describe("accept: the beat group keeps the paragraph guarantees", () => {
  it("refuses the same p<N> claimed by two beats and leaves the chapter unchanged", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, P1(), BEAT_TWO, paragraph("p03", "b02", "p1", "第一段另一個寫法。")],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /同一個段落位置有兩個提案項目：p1/u);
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

  it("refuses a paragraph child whose op is not one of the three paragraph ops", () => withBook((book) => {
    const file = write(book, CHAPTER, PROSE);
    const record = proposals.createProposal(book, {
      node: "volume.chapter.revise",
      items: [BEAT_ONE, { item_id: "p01", target: TARGET, section: "p2", op: "create", parent_item_id: "b01", after: "新建一段。" }],
    });
    assert.throws(() => proposals.acceptProposal(book, record.id, { all: true }), /章節段落不支援的 op：p2 create/u);
    assert.equal(readFileSync(file, "utf8"), PROSE);
  }));
});
