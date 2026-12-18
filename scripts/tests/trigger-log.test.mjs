import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const triggerLog = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/trigger_log.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const recordSchema = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/trigger-record.schema.json"), "utf8")
);

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "trigger-log-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const trig = (id, eventSlug, extra = {}) => ({ id, event_slug: eventSlug, ...extra });

// 時間線：chapter-enter t1 → scene-enter s1 t2 → chapter-leave t3。
const scenes = [{ id: "s1", order: 1, beat_ids: ["b1"], triggers_before: [trig("t2", "evt-meet", { option_slug: "opt-x", cast_slugs: ["a-ming"], seed: 7 })] }];
const beats = [{ serial_id: "b1" }];
const baseChapter = {
  triggers_before: [trig("t1", "evt-open")],
  triggers_after: [trig("t3", "evt-close", { resolved: [{ path: "characters.阿明.state", before: "平靜", after: "警覺" }] })],
};

const ordinalsOf = (records) => records.map((record) => [record.id, record.ordinal]);

describe("freezeTriggerOrder 定案觸發順序", () => {
  it("首次定案按解析順序賦予 1..N 序號並複製觸發欄位", () => {
    const records = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: baseChapter, scenes, beats });
    assert.deepEqual(ordinalsOf(records), [["t1", 1], ["t2", 2], ["t3", 3]]);
    assert.deepEqual(records[0].point, { where: "chapter-enter" });
    assert.deepEqual(records[1].point, { where: "scene-enter", id: "s1" });
    assert.deepEqual(records[2].point, { where: "chapter-leave" });
    for (const record of records) {
      assert.equal(record.schema_version, 1);
      assert.equal(record.kind, "trigger-record");
      assert.equal(record.chapter, 1);
      // 每一列都要過 trigger-record schema。
      assert.deepEqual(jsonSchema.validate(recordSchema, record, recordSchema, "$", {}), [], record.id);
    }
    // resolved、option_slug、cast_slugs、seed 照觸發複製；沒有 resolved 的預設空清單。
    assert.deepEqual(records[2].resolved, [{ path: "characters.阿明.state", before: "平靜", after: "警覺" }]);
    assert.deepEqual(records[0].resolved, []);
    assert.equal(records[1].option_slug, "opt-x");
    assert.deepEqual(records[1].cast_slugs, ["a-ming"]);
    assert.equal(records[1].seed, 7);
  });

  it("同樣輸入再定案一次是冪等的", () => {
    const first = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: baseChapter, scenes, beats });
    const second = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: baseChapter, scenes, beats, existing: first });
    assert.deepEqual(second, first);
  });

  it("append：新觸發排在最後時既有序號不動並接新號", () => {
    const first = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: baseChapter, scenes, beats });
    const grownChapter = {
      triggers_before: baseChapter.triggers_before,
      triggers_after: [...baseChapter.triggers_after, trig("t4", "evt-after")],
    };
    const next = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: grownChapter, scenes, beats, existing: first });
    assert.deepEqual(ordinalsOf(next), [["t1", 1], ["t2", 2], ["t3", 3], ["t4", 4]]);
    assert.deepEqual(next.slice(0, 3), first);
  });

  it("append：新觸發插進既有歷史之前是錯誤，要改走 revision", () => {
    const first = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: baseChapter, scenes, beats });
    const insertedChapter = {
      triggers_before: [trig("t0", "evt-early"), ...baseChapter.triggers_before],
      triggers_after: baseChapter.triggers_after,
    };
    assert.throws(
      () => triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: insertedChapter, scenes, beats, existing: first }),
      /revision/
    );
  });

  it("revision：附理由才重排，序號按新時間線從 1 起算", () => {
    const chapter = { triggers_before: [trig("t1", "evt-a"), trig("t2", "evt-b")] };
    const first = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: chapter });
    assert.deepEqual(ordinalsOf(first), [["t1", 1], ["t2", 2]]);
    const swapped = { triggers_before: [trig("t2", "evt-b"), trig("t1", "evt-a")] };
    assert.throws(
      () => triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: swapped, existing: first, mode: "revision" }),
      /reason/
    );
    assert.throws(
      () => triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: swapped, existing: first, mode: "revision", reason: "  " }),
      /reason/
    );
    const revised = triggerLog.freezeTriggerOrder({
      chapter: 1,
      chapterTriggers: swapped,
      existing: first,
      mode: "revision",
      reason: "作者改了觸發清單的順序",
    });
    assert.deepEqual(ordinalsOf(revised), [["t2", 1], ["t1", 2]]);
    assert.equal(revised[0].id, "t2");
    assert.equal(revised[0].event_slug, "evt-b");
  });

  it("point 的條件必填要用 repo 自帶驗證器判得出來（不是 if/then）", () => {
    const pointSchema = recordSchema.$defs.TriggerPoint;
    const errorsOfPoint = (point) => jsonSchema.validate(pointSchema, point, recordSchema, "$", {});
    // where 必填且只能是五值之一；id 非空由 schema 把關，scene／beat 類必帶 id 由排序器保證。
    assert.deepEqual(errorsOfPoint({ where: "beat", id: "B1" }), []);
    assert.deepEqual(errorsOfPoint({ where: "chapter-enter" }), []);
    assert.ok(errorsOfPoint({ where: "beat", id: "" }).length > 0);
    assert.ok(errorsOfPoint({ where: "nope" }).length > 0);
  });

  it("寫入後讀回一致；沒有記錄檔回空陣列；kind 或 chapter 不符會報錯", () => withBook((book) => {
    assert.deepEqual(triggerLog.readTriggerLog(book, 1), []);
    const records = triggerLog.freezeTriggerOrder({ chapter: 1, chapterTriggers: baseChapter, scenes, beats });
    const file = triggerLog.writeTriggerLog(book, 1, records);
    assert.equal(file, join(book, "tracking", "records", "ch-001.triggers.json"));
    const envelope = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(envelope, { schema_version: 1, kind: "trigger-log", chapter: 1, records });
    assert.deepEqual(triggerLog.readTriggerLog(book, 1), records);
    // 另一章還沒有定案：缺席即空，不是錯誤。
    assert.deepEqual(triggerLog.readTriggerLog(book, 2), []);

    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ schema_version: 1, kind: "trigger-plan", chapter: 1, records: [] }) + "\n", "utf8");
    assert.throws(() => triggerLog.readTriggerLog(book, 1), /kind/);
    writeFileSync(file, JSON.stringify({ schema_version: 1, kind: "trigger-log", chapter: 7, records: [] }) + "\n", "utf8");
    assert.throws(() => triggerLog.readTriggerLog(book, 1), /chapter/);
  }));
});
