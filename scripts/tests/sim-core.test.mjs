import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const sim = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/sim-core.js"));

describe("resolveTriggerOrder", () => {
  it("orders chapter, scenes by order, beats by beat_ids, then chapter again", () => {
    const rows = sim.resolveTriggerOrder({
      chapter: { triggers_before: [{ id: "c1" }], triggers_after: [{ id: "c2" }] },
      scenes: [
        { id: "S2", order: 2, beat_ids: ["B3"], triggers_before: [{ id: "s2b" }], triggers_after: [{ id: "s2a" }] },
        { id: "S1", order: 1, beat_ids: ["B2", "B1"], triggers_before: [{ id: "s1b" }], triggers_after: [{ id: "s1a" }] },
      ],
      beats: [
        { serial_id: "B1", triggers_after: [{ id: "b1" }] },
        { serial_id: "B2", triggers_after: [{ id: "b2" }] },
        { serial_id: "B3", triggers_after: [{ id: "b3" }] },
      ],
    });
    assert.deepEqual(rows.map((row) => row.ordinal), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(rows.map((row) => row.trigger.id), ["c1", "s1b", "b2", "b1", "s1a", "s2b", "b3", "s2a", "c2"]);
    assert.deepEqual(rows[0].point, { where: "chapter-enter" });
    assert.deepEqual(rows[2].point, { where: "beat", id: "B2" });
  });

  it("keeps beats no scene names, in beat-list order", () => {
    const rows = sim.resolveTriggerOrder({
      beats: [
        { serial_id: "B1", triggers_after: [{ id: "b1" }] },
        { serial_id: "B2", triggers_after: [{ id: "b2" }] },
      ],
    });
    assert.deepEqual(rows.map((row) => row.trigger.id), ["b1", "b2"]);
  });

  it("skips a disabled trigger but keeps the rest in order", () => {
    const rows = sim.resolveTriggerOrder({
      chapter: { triggers_before: [{ id: "a" }, { id: "b", enabled: false }, { id: "c" }] },
    });
    assert.deepEqual(rows.map((row) => row.trigger.id), ["a", "c"]);
    assert.deepEqual(rows.map((row) => row.ordinal), [1, 2]);
  });

  it("refuses an unknown or doubly referenced beat", () => {    assert.throws(() => sim.resolveTriggerOrder({
      scenes: [{ id: "S1", order: 1, beat_ids: ["missing"] }],
      beats: [],
    }), /不存在的 beat/);
    assert.throws(() => sim.resolveTriggerOrder({
      scenes: [
        { id: "S1", order: 1, beat_ids: ["B1"] },
        { id: "S2", order: 2, beat_ids: ["B1"] },
      ],
      beats: [{ serial_id: "B1" }],
    }), /多個 scene/);
  });
});

describe("frames", () => {  it("folds in ordinal order and records what ran", () => {
    const checkpoint = sim.createFrame({ subject: "character:林晚", chapter: 3, values: { trust: 0 } });
    const rows = [
      { ordinal: 2, point: { where: "beat", id: "B2" }, trigger: { delta: 5 } },
      { ordinal: 1, point: { where: "chapter-enter" }, trigger: { delta: 2 } },
    ];
    const result = sim.foldFrame(checkpoint, rows, (frame, row) => ({
      ...frame,
      values: { ...frame.values, trust: frame.values.trust + row.trigger.delta },
    }));
    assert.equal(result.frame.values.trust, 7);
    assert.deepEqual(result.applied.map((row) => row.ordinal), [1, 2]);
    assert.equal(checkpoint.values.trust, 0, "the checkpoint must not be mutated");
  });

  it("diffs nested values and whole arrays", () => {
    const before = sim.createFrame({ subject: "character:林晚", chapter: 1, values: { trust: 2, tags: ["a"], nested: { goal: "找劍" } } });
    const after = sim.createFrame({ subject: "character:林晚", chapter: 2, values: { trust: 5, tags: ["a", "b"], nested: { goal: "找劍" } } });
    assert.deepEqual(sim.diffFrames(before, after), [
      { path: "tags", before: ["a"], after: ["a", "b"] },
      { path: "trust", before: 2, after: 5 },
    ]);
  });

  it("matches declared intents against the diff", () => {
    const diff = [
      { path: "knowledge.林晚", before: [], after: ["知道密信"] },
      { path: "rank.global", before: 5, after: 3 },
    ];
    const result = sim.matchIntent(diff, [{ path: "knowledge" }, { path: "relation.周薄森" }]);
    assert.deepEqual(result.matched, [{ path: "knowledge" }]);
    assert.deepEqual(result.missing, [{ path: "relation.周薄森" }]);
    assert.deepEqual(result.extra, [{ path: "rank.global", before: 5, after: 3 }]);
  });
});

describe("applyDiff", () => {
  it("applies resolved paths to a copy and leaves the source alone", () => {
    const values = { trust: 2, nested: { goal: "找劍", tags: ["a"] }, gone: 1 };
    const next = sim.applyDiff(values, [
      { path: "trust", before: 2, after: 5 },
      { path: "nested.goal", before: "找劍", after: "找到劍" },
      { path: "nested.tags", before: ["a"], after: ["a", "b"] },
      { path: "gone", before: 1, after: undefined },
    ]);
    assert.deepEqual(next, { trust: 5, nested: { goal: "找到劍", tags: ["a", "b"] } });
    assert.deepEqual(values, { trust: 2, nested: { goal: "找劍", tags: ["a"] }, gone: 1 });
  });

  it("creates missing intermediate objects", () => {
    assert.deepEqual(sim.applyDiff({}, [{ path: "a.b.c", after: 1 }]), { a: { b: { c: 1 } } });
  });
});

// 凍結日誌副本，逐字取自 antqueen-beat-triggers 的 tracking/records/ch-001.triggers.json
// （第 1 章 trust 0→1→2→3→4，ordinal 1..4）。該檔的契約由
// demo-fixture-beat-triggers.test.mjs 那個家族守住；本檔只做回放單測，不借用 fixture。
const fixtureLog = {
  schema_version: 1,
  kind: "trigger-log",
  chapter: 1,
  records: [
    { point: { where: "scene-enter", id: "scene-1" }, id: "c1", ordinal: 1, event_slug: "evt-open", resolved: [{ path: "characters.淺倉悠真.trust", before: 0, after: 1 }] },
    { point: { where: "scene-enter", id: "scene-1" }, id: "s1", ordinal: 2, event_slug: "evt-arrive", resolved: [{ path: "characters.淺倉悠真.trust", before: 1, after: 2 }] },
    { point: { where: "beat", id: "B1" }, id: "t1", ordinal: 3, event_slug: "evt-meet", resolved: [{ path: "characters.淺倉悠真.trust", before: 2, after: 3 }] },
    { point: { where: "scene-leave", id: "scene-1" }, id: "s2", ordinal: 4, event_slug: "evt-leave", resolved: [{ path: "characters.淺倉悠真.trust", before: 3, after: 4 }] },
  ],
};
const fixtureRecords = fixtureLog.records.map((record) => ({ chapter: fixtureLog.chapter, ...record }));
const trustOf = (values) => values.characters["淺倉悠真"].trust;

describe("rewindFrame / frameAt", () => {
  it("rewinds a chapter-1 checkpoint of trust 4 back through the frozen records", () => {
    const checkpointValues = { characters: { 淺倉悠真: { trust: 4 } } };
    // 回到 B1（ordinal 3）之前：只回退 ordinal 4 與 3。
    assert.equal(trustOf(sim.rewindFrame(checkpointValues, fixtureRecords, { chapter: 1, ordinal: 2 })), 2);
    // 回到 B1 結束：只回退 ordinal 4。
    assert.equal(trustOf(sim.rewindFrame(checkpointValues, fixtureRecords, { chapter: 1, ordinal: 3 })), 3);
    // 原物件不被改动。
    assert.equal(trustOf(checkpointValues), 4);
  });

  it("frameAt returns the checkpoint at its end and rewinds inside", () => {
    const checkpoint = {
      values: { characters: { 淺倉悠真: { trust: 4 } } },
      chapter: 1,
      trigger_position: { chapter: 1, ordinal: 4 },
    };
    assert.equal(trustOf(sim.frameAt(checkpoint, fixtureRecords, { chapter: 1, ordinal: 4 })), 4);
    assert.equal(trustOf(sim.frameAt(checkpoint, fixtureRecords, { chapter: 1, ordinal: 2 })), 2);
  });

  it("frameAt folds forward for a target beyond the checkpoint chapter", () => {
    const checkpoint = {
      values: { characters: { 淺倉悠真: { trust: 0 } } },
      chapter: 0,
      trigger_position: { chapter: 1, ordinal: 4 },
    };
    assert.equal(trustOf(sim.frameAt(checkpoint, fixtureRecords, { chapter: 1, ordinal: 4 })), 4);
    assert.equal(trustOf(sim.frameAt(checkpoint, fixtureRecords, { chapter: 1, ordinal: 1 })), 1);
  });

  it("refuses when the frozen log's tail differs from the checkpoint's trigger_position", () => {
    const checkpoint = {
      values: { characters: { 淺倉悠真: { trust: 4 } } },
      chapter: 1,
      trigger_position: { chapter: 1, ordinal: 3 },
    };
    // 报错必须同时点名两个位置并给出补救。
    assert.throws(
      () => sim.frameAt(checkpoint, fixtureRecords, { chapter: 1, ordinal: 2 }),
      /trigger_position 是第1章 ordinal 3[\s\S]*日誌尾端是第1章 ordinal 4[\s\S]*提交/
    );
    // 沒有日誌就配 0/0：這是誠實的配對，可以回放。
    assert.deepEqual(
      sim.frameAt({ values: { a: 1 }, chapter: 0, trigger_position: { chapter: 0, ordinal: 0 } }, [], { chapter: 0, ordinal: 0 }),
      { a: 1 }
    );
  });

  it("rejects malformed targets, records and checkpoints", () => {
    assert.throws(() => sim.rewindFrame({}, [], { chapter: 1 }), TypeError);
    assert.throws(() => sim.rewindFrame({}, [{ ordinal: 1 }], { chapter: 1, ordinal: 0 }), TypeError);
    assert.throws(
      () => sim.frameAt({ values: {}, chapter: 1, trigger_position: { chapter: 0, ordinal: 0 } }, [], { chapter: 1, ordinal: "x" }),
      TypeError
    );
    // 缺 trigger_position 的 checkpoint 不可回放。
    assert.throws(() => sim.frameAt({ values: {}, chapter: 1 }, [], { chapter: 1, ordinal: 0 }), /trigger_position/);
  });
});
