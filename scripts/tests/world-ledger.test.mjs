import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const { parseLedgerLine } = require(resolve("packages/knowledge/oh-story/skills/story-bible/scripts/world-ledger.js"));

// 四行真實 ledger 樣本，逐字照抄（含全形標點與 x-tag 標記）。
const LINE_METEOR =
  "- 2029-04-17深夜｜生效：<x-tag id=\"09ca4fd2c2dc4b33\" type=\"event\">火流星</x-tag>群過東京上空，他在生日夜隨口<x-tag id=\"d2b53a3693779d40\" type=\"event\">許願</x-tag>。效果：願望進入時間差與認知差，他不自知。依據：背景與年表.md 二之三節、蟻后視角機制指南.md 1.3。";
const LINE_RANGE =
  "- 2029-04-17深夜至2029-04-18清晨｜生效：他身上第一條貼身織物化開（穿上起算六個半小時）。效果：貼身織物計時自本日開始，第 1 週為基準週。依據：病毒與改造.md 六小時保證值條。";
const LINE_MONTH = "- 2029-04下旬｜生效：學校零公告；學生自發替代遮掩。效果：遮掩成本由個人承擔。依據：制度.md。";
const LINE_WEEK =
  "- 2029-04-18至2029-04-23（第 1 週）｜效果：貼身織物乾爽可撐六小時以上。依據：病毒與改造.md 加速曲線條。";

const day = (year, month, dayNumber) => ({ year, month, day: dayNumber, quarter: null, precision: "day" });

describe("parseLedgerLine date", () => {
  it("reads the date, the qualifier and no range for a single day", () => {
    const record = parseLedgerLine(LINE_METEOR);
    assert.deepEqual(record.from, day(2029, 4, 17));
    assert.equal(record.to, null);
    assert.equal(record.qualifier, "深夜");
    assert.equal(record.raw, LINE_METEOR.slice(2));
  });

  it("reads a range and keeps both ends of the qualifier in order", () => {
    const record = parseLedgerLine(LINE_RANGE);
    assert.deepEqual(record.from, day(2029, 4, 17));
    assert.deepEqual(record.to, day(2029, 4, 18));
    assert.match(record.qualifier, /深夜/);
    assert.match(record.qualifier, /清晨/);
    assert.equal(record.qualifier.indexOf("深夜") < record.qualifier.indexOf("清晨"), true);
  });

  it("reads a month-precision date with no range", () => {
    const record = parseLedgerLine(LINE_MONTH);
    assert.deepEqual(record.from, { year: 2029, month: 4, day: null, quarter: null, precision: "month" });
    assert.equal(record.to, null);
    assert.equal(record.qualifier, "下旬");
  });

  it("keeps a trailing qualifier such as （第 1 週）", () => {
    const record = parseLedgerLine(LINE_WEEK);
    assert.deepEqual(record.from, day(2029, 4, 18));
    assert.deepEqual(record.to, day(2029, 4, 23));
    assert.match(record.qualifier, /（第 1 週）/);
  });
});

describe("parseLedgerLine tags", () => {
  it("reads every inline identity marker in the line", () => {
    const { tags } = parseLedgerLine(LINE_METEOR);
    assert.deepEqual(tags, [
      { id: "09ca4fd2c2dc4b33", type: "event", subtype: null, name: "火流星" },
      { id: "d2b53a3693779d40", type: "event", subtype: null, name: "許願" },
    ]);
  });

  it("keeps a subtype when the marker carries one", () => {
    const line =
      "- 2029-04-19｜生效：<x-tag id=\"0f0f0f0f0f0f0f0f\" type=\"character\" subtype=\"minor\">她</x-tag>在場。效果：x。依據：y。";
    assert.deepEqual(parseLedgerLine(line).tags, [
      { id: "0f0f0f0f0f0f0f0f", type: "character", subtype: "minor", name: "她" },
    ]);
  });

  it("returns no tags for a line without markers", () => {
    assert.deepEqual(parseLedgerLine(LINE_WEEK).tags, []);
  });
});

describe("parseLedgerLine sections", () => {
  it("splits 生效：, 效果： and 依據： by marker position", () => {
    const record = parseLedgerLine(LINE_METEOR);
    assert.equal(
      record.active,
      "<x-tag id=\"09ca4fd2c2dc4b33\" type=\"event\">火流星</x-tag>群過東京上空，他在生日夜隨口<x-tag id=\"d2b53a3693779d40\" type=\"event\">許願</x-tag>",
    );
    assert.equal(record.effect, "願望進入時間差與認知差，他不自知");
    assert.equal(record.basis, "背景與年表.md 二之三節、蟻后視角機制指南.md 1.3");
  });

  it("keeps the parenthesised clause of a range line", () => {
    const record = parseLedgerLine(LINE_RANGE);
    assert.equal(record.active, "他身上第一條貼身織物化開（穿上起算六個半小時）");
    assert.equal(record.effect, "貼身織物計時自本日開始，第 1 週為基準週");
    assert.equal(record.basis, "病毒與改造.md 六小時保證值條");
  });

  it("leaves active null when the line has no 生效：", () => {
    const record = parseLedgerLine(LINE_WEEK);
    assert.equal(record.active, null);
    assert.equal(record.effect, "貼身織物乾爽可撐六小時以上");
    assert.equal(record.basis, "病毒與改造.md 加速曲線條");
  });

  it("never splits a section on a period inside it", () => {
    const record = parseLedgerLine("- 2029-04-20｜生效：第一句。第二句。效果：只有句號後的一段。依據：x。");
    assert.equal(record.active, "第一句。第二句");
    assert.equal(record.effect, "只有句號後的一段");
    assert.equal(record.basis, "x");
  });
});

describe("parseLedgerLine rejects a malformed line", () => {
  it("requires the full-width bar", () => {
    assert.throws(() => parseLedgerLine("2029-04-17 生效：沒有分隔符"), /沒有 ｜/);
    assert.throws(() => parseLedgerLine("- 2029-04-17|效果：半形豎線不算"), /沒有 ｜/);
  });

  it("requires a date token at the start", () => {
    assert.throws(() => parseLedgerLine("- 四月下旬｜效果：沒有日期"), /沒有日期 token/);
    assert.throws(() => parseLedgerLine("- 04-17｜效果：年份缺失"), /沒有日期 token/);
  });

  it("rejects a date token that is not a real day", () => {
    assert.throws(() => parseLedgerLine("- 2029-02-30｜效果：不存在的一天"), /2029-02-30/);
  });

  it("requires a date token after 至", () => {
    assert.throws(() => parseLedgerLine("- 2029-04-17至月底｜效果：範圍沒有終日"), /至 之後沒有日期 token/);
  });

  it("rejects a range that ends before it starts", () => {
    assert.throws(() => parseLedgerLine("- 2029-04-18至2029-04-17｜效果：起止倒反"), /起日 2029-04-18 晚於終日 2029-04-17/);
    assert.throws(() => parseLedgerLine("- 2029-06至2029-04｜效果：月級倒反"), /起日 2029-06 晚於終日 2029-04/);
  });

  it("requires a 16-character lowercase hex x-tag id", () => {
    assert.throws(
      () => parseLedgerLine("- 2029-04-19｜生效：<x-tag id=\"09CA4FD2C2DC4B33\" type=\"event\">她</x-tag>。效果：x。"),
      /x-tag id 必須是 16 位小寫十六進位/,
    );
    assert.throws(
      () => parseLedgerLine("- 2029-04-19｜生效：<x-tag id=\"abc\" type=\"event\">她</x-tag>。效果：x。"),
      /x-tag id/,
    );
    assert.throws(() => parseLedgerLine("- 2029-04-19｜生效：<x-tag type=\"event\">她</x-tag>。效果：x。"), /x-tag id/);
  });

  it("requires a non-empty string", () => {
    assert.throws(() => parseLedgerLine(null), TypeError);
    assert.throws(() => parseLedgerLine(""), /空行/);
    assert.throws(() => parseLedgerLine("-   "), /空行/);
  });
});
