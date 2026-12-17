import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const buildWorld = require(resolve("packages/knowledge/oh-story/skills/story-bible/scripts/build-world.js"));
const { parseLedgerLine } = require(resolve("packages/knowledge/oh-story/skills/story-bible/scripts/world-ledger.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { toChronicleEntry, buildWorldChronicle } = buildWorld;

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const chronicleSchema = read("packages/knowledge/oh-story/skills/story-long-write/references/data/chronicle.schema.json");
const schemaRefs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": read("packages/knowledge/oh-story/shared/references/data/core.schema.json") };

// 四行真實 ledger 樣本，逐字照抄（與 world-ledger.test.mjs 相同）。
const LINE_METEOR =
  "- 2029-04-17深夜｜生效：<x-tag id=\"09ca4fd2c2dc4b33\" type=\"event\">火流星</x-tag>群過東京上空，他在生日夜隨口<x-tag id=\"d2b53a3693779d40\" type=\"event\">許願</x-tag>。效果：願望進入時間差與認知差，他不自知。依據：背景與年表.md 二之三節、蟻后視角機制指南.md 1.3。";
const LINE_RANGE =
  "- 2029-04-17深夜至2029-04-18清晨｜生效：他身上第一條貼身織物化開（穿上起算六個半小時）。效果：貼身織物計時自本日開始，第 1 週為基準週。依據：病毒與改造.md 六小時保證值條。";
const LINE_MONTH = "- 2029-04下旬｜生效：學校零公告；學生自發替代遮掩。效果：遮掩成本由個人承擔。依據：制度.md。";
const LINE_WEEK =
  "- 2029-04-18至2029-04-23（第 1 週）｜效果：貼身織物乾爽可撐六小時以上。依據：病毒與改造.md 加速曲線條。";

// 編入 chronicle 需要身分，所以下面三份只在原句上包一個 x-tag，字面一字未改。
const TAGGED_RANGE = LINE_RANGE.replace("貼身織物化開", "<x-tag id=\"1111111111111111\" type=\"event\">貼身織物</x-tag>化開");
const TAGGED_MONTH = LINE_MONTH.replace("學校零公告", "學校<x-tag id=\"2222222222222222\" type=\"event\">零公告</x-tag>");
const TAGGED_WEEK = LINE_WEEK.replace("效果：貼身織物", "效果：貼身織物<x-tag id=\"3333333333333333\" type=\"event\">乾爽</x-tag>");
const LINE_JANUARY = "- 2030-01-10｜生效：<x-tag id=\"4444444444444444\" type=\"event\">寒假</x-tag>開始。效果：課業暫停。依據：校曆.md。";

const OPTIONS = { topic: "病毒與改造" };
const ENTRY_KEYS = [
  "concept_id", "topic", "name", "active_from", "active_until", "effect_id",
  "text", "awareness", "visibility", "apply", "category",
];
const parsedOf = (line) => parseLedgerLine(line);

describe("toChronicleEntry", () => {
  it("uses the first x-tag as the identity and the effect as the text", () => {
    const entry = toChronicleEntry(parsedOf(LINE_METEOR), OPTIONS);
    assert.equal(entry.concept_id, "09ca4fd2c2dc4b33");
    assert.equal(entry.name, "火流星");
    assert.equal(entry.text, "願望進入時間差與認知差，他不自知");
  });

  it("keeps a single day open-ended with 9999", () => {
    const entry = toChronicleEntry(parsedOf(LINE_METEOR), OPTIONS);
    assert.equal(entry.active_from, "2029-04-17");
    assert.equal(entry.active_until, "9999");
  });

  it("writes both ends of a range at the written precision", () => {
    const entry = toChronicleEntry(parsedOf(TAGGED_RANGE), OPTIONS);
    assert.equal(entry.active_from, "2029-04-17");
    assert.equal(entry.active_until, "2029-04-18");
  });

  it("does not pad a month-level date up to a day", () => {
    const entry = toChronicleEntry(parsedOf(TAGGED_MONTH), OPTIONS);
    assert.equal(entry.active_from, "2029-04");
    assert.doesNotMatch(entry.active_from, /^\d{4}-\d{2}-\d{2}$/);
  });

  it("renders year and quarter precision as written", () => {
    const tag = [{ id: "abcdef0123456789", type: "event", subtype: null, name: "百年" }];
    const year = toChronicleEntry({ tags: tag, from: { year: 2029, month: null, day: null, quarter: null, precision: "year" }, to: null, effect: "x" }, OPTIONS);
    assert.equal(year.active_from, "2029");
    const quarter = toChronicleEntry({ tags: tag, from: { year: 2029, month: null, day: null, quarter: 2, precision: "quarter" }, to: { year: 2029, month: null, day: null, quarter: 3, precision: "quarter" }, effect: "x" }, OPTIONS);
    assert.equal(quarter.active_from, "2029-Q2");
    assert.equal(quarter.active_until, "2029-Q3");
  });

  it("falls back to 生效 text when there is no 效果", () => {
    const parsed = parsedOf("- 2029-04-20｜生效：<x-tag id=\"5555555555555555\" type=\"event\">公告</x-tag>貼上走廊。依據：制度.md。");
    assert.equal(toChronicleEntry(parsed, OPTIONS).text, "<x-tag id=\"5555555555555555\" type=\"event\">公告</x-tag>貼上走廊");
  });

  it("refuses a line with neither section", () => {
    assert.throws(() => toChronicleEntry({
      tags: [{ id: "abcdef0123456789", name: "空段" }],
      from: { year: 2029, month: 4, day: 21, quarter: null, precision: "day" },
      to: null,
      active: null,
      effect: null,
      raw: "- 2029-04-21｜依據：制度.md。",
    }, OPTIONS), TypeError);
  });

  it("emits exactly the Chronicle.Entry keys with topic and category filled in", () => {
    const entry = toChronicleEntry(parsedOf(LINE_METEOR), { topic: "背景與年表", category: "world" });
    assert.deepEqual(Object.keys(entry).sort(), [...ENTRY_KEYS].sort());
    assert.equal(entry.topic, "背景與年表");
    assert.equal(entry.category, "world");
    assert.equal(entry.effect_id, null);
    assert.equal(entry.awareness, null);
    assert.equal(entry.visibility, null);
    assert.equal(entry.apply, null);
    assert.equal(toChronicleEntry(parsedOf(LINE_METEOR), { topic: "t", category: "character" }).category, "character");
  });

  it("refuses a line without an x-tag instead of inventing an id", () => {
    assert.throws(() => toChronicleEntry(parsedOf(LINE_RANGE), OPTIONS), /沒有 x-tag/);
    assert.throws(() => toChronicleEntry(parsedOf(LINE_WEEK), OPTIONS), /沒有 x-tag/);
  });

  it("requires a topic and a known category", () => {
    assert.throws(() => toChronicleEntry(parsedOf(LINE_METEOR), {}), /options\.topic/);
    assert.throws(() => toChronicleEntry(parsedOf(LINE_METEOR), { topic: "" }), /options\.topic/);
    assert.throws(() => toChronicleEntry(parsedOf(LINE_METEOR), { topic: "t", category: "mythology" }), /options\.category/);
    assert.throws(() => toChronicleEntry(null, OPTIONS), /parseLedgerLine/);
  });
});

describe("buildWorldChronicle", () => {
  it("returns a chronicle document", () => {
    const document = buildWorldChronicle([LINE_METEOR], OPTIONS);
    assert.equal(document.kind, "chronicle");
    assert.equal(document.schema_version, 1);
    assert.equal(document.entries.length, 1);
    assert.equal(document.entries[0].concept_id, "09ca4fd2c2dc4b33");
  });

  it("orders by story date, so a January entry stays after April", () => {
    const document = buildWorldChronicle(
      [LINE_JANUARY, TAGGED_WEEK, TAGGED_RANGE, TAGGED_MONTH, LINE_METEOR],
      { topic: "校曆", category: "world" },
    );
    assert.deepEqual(document.entries.map((entry) => entry.name), ["零公告", "火流星", "貼身織物", "乾爽", "寒假"]);
    assert.deepEqual(document.entries.map((entry) => entry.active_from), ["2029-04", "2029-04-17", "2029-04-17", "2029-04-18", "2030-01-10"]);
  });

  it("ignores blank lines and Markdown headings", () => {
    const document = buildWorldChronicle(
      ["", "   ", "# 年月日", "## 第二節", LINE_METEOR, ""],
      OPTIONS,
    );
    assert.equal(document.entries.length, 1);
  });

  it("produces a document the chronicle schema accepts", () => {
    const document = buildWorldChronicle([LINE_METEOR, TAGGED_RANGE, TAGGED_MONTH, TAGGED_WEEK, LINE_JANUARY], OPTIONS);
    assert.equal(document.entries.length, 5);
    assert.deepEqual(jsonSchema.validate(chronicleSchema, document, chronicleSchema, "$", schemaRefs), []);
  });

  it("passes the same options to every entry", () => {
    const document = buildWorldChronicle([LINE_METEOR, TAGGED_MONTH], { topic: "制度", category: "character" });
    for (const entry of document.entries) {
      assert.equal(entry.topic, "制度");
      assert.equal(entry.category, "character");
    }
  });

  it("rejects anything that is not an array of lines or a bad ledger line", () => {
    assert.throws(() => buildWorldChronicle("one whole file", OPTIONS), /行的陣列/);
    assert.throws(() => buildWorldChronicle([LINE_RANGE], OPTIONS), /沒有 x-tag/);
    assert.throws(() => buildWorldChronicle(["沒有分隔符的散文行"], OPTIONS), /沒有 ｜/);
  });
});
