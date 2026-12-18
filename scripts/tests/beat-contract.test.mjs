import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const beat = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/beat_contract.js"));

function valid(overrides = {}) {
  return {
    schema_version: 1,
    kind: "beat-map",
    chapter: 12,
    beats: [
      {
        beat_id: "B1",
        paragraphs: [1, 3],
        declared: [{ id: "i1", kind: "knowledge-create", path: "knowledge.林晚", subject: "林晚" }],
        forbidden: ["不得揭露 E013"],
      },
      {
        beat_id: "B2",
        paragraphs: [4, 6],
        declared: [{ id: "i2", kind: "rank-change", path: "rank.global", subject: "江晨" }],
      },
    ],
    ...overrides,
  };
}

describe("beat map contract", () => {
  it("accepts a complete, ordered map", () => {
    const result = beat.validateBeatMap(valid(), { beatIds: ["B1", "B2"], paragraphCount: 6 });
    assert.deepEqual(result.errors, []);
  });

  it("requires paragraphs to cover the prose exactly once and in order", () => {
    const gap = valid({ beats: [{ beat_id: "B1", paragraphs: [1, 2], declared: [] }] });
    assert.ok(beat.validateBeatMap(gap, { paragraphCount: 6 }).errors.some((error) => /沒有涵蓋/.test(error)));

    const overlap = valid({
      beats: [
        { beat_id: "B1", paragraphs: [1, 4], declared: [] },
        { beat_id: "B2", paragraphs: [4, 6], declared: [] },
      ],
    });
    assert.ok(beat.validateBeatMap(overlap, { paragraphCount: 6 }).errors.some((error) => /重疊/.test(error)));

    const reversed = valid({
      beats: [
        { beat_id: "B1", paragraphs: [4, 6], declared: [] },
        { beat_id: "B2", paragraphs: [1, 3], declared: [] },
      ],
    });
    assert.ok(beat.validateBeatMap(reversed, { paragraphCount: 6 }).errors.some((error) => /順序/.test(error)));
  });

  it("refuses unknown beats, duplicate intents and unknown intent kinds", () => {
    assert.ok(beat.validateBeatMap(valid(), { beatIds: ["B1"] }).errors.some((error) => /B2/.test(error)));

    const duplicate = valid();
    duplicate.beats[1].declared[0].id = "i1";
    assert.ok(beat.validateBeatMap(duplicate).errors.some((error) => /重複/.test(error)));

    const unknown = valid();
    unknown.beats[0].declared[0].kind = "made-up";
    assert.ok(beat.validateBeatMap(unknown).errors.some((error) => /kind/.test(error)));
  });

  it("flattens declared intents with their beat", () => {
    assert.deepEqual(beat.intentsOf(valid()), [
      { beat_id: "B1", id: "i1", kind: "knowledge-create", path: "knowledge.林晚", subject: "林晚" },
      { beat_id: "B2", id: "i2", kind: "rank-change", path: "rank.global", subject: "江晨" },
    ]);
  });

  it("predicts the state paths a transaction will touch before it is written", () => {
    const paths = beat.transactionDiffPaths({
      character_snapshots: { 林晚: { beliefs: ["新知識"] } },
      retired_characters: ["配角"],
      foreshadow_changes: [{ id: "F001", summary: "密信" }],
      timeline_events: [{ id: "E001", objective_fact: "失火" }],
      context: { next_chapter_commitments: ["接住密信"] },
    });
    assert.deepEqual(paths.map((row) => row.path), [
      "characters.林晚", "characters.配角", "context", "foreshadow.F001", "timeline.E001",
    ]);
  });

  it("matches declared intents against the predicted paths", () => {
    const diff = beat.transactionDiffPaths({
      character_snapshots: { 林晚: {} },
      timeline_events: [{ id: "E001" }],
    });
    const sim = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/sim-core.js"));
    const result = sim.matchIntent(diff, [{ path: "characters.林晚" }, { path: "foreshadow.F001" }]);
    assert.deepEqual(result.matched, [{ path: "characters.林晚" }]);
    assert.deepEqual(result.missing, [{ path: "foreshadow.F001" }]);
    assert.deepEqual(result.extra, [{ path: "timeline.E001" }]);
  });
});

describe("adopt preflight", () => {  const map = (declared) => valid({
    beats: [{ beat_id: "B1", paragraphs: [1, 3], declared }],
  });

  it("passes when every declared intent is in the transaction", () => {
    const report = beat.preflightBeatMap({
      beatMap: map([{ id: "i1", kind: "state-set", path: "characters.林晚" }]),
      beatIds: ["B1"],
      paragraphCount: 3,
      transaction: { character_snapshots: { 林晚: {} } },
    });
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.intent.extra, []);
    assert.equal(report.deviation, null);
  });

  it("blocks an undeclared change until a deviation reason is given", () => {
    const input = {
      beatMap: map([{ id: "i1", kind: "state-set", path: "characters.林晚" }]),
      beatIds: ["B1"],
      paragraphCount: 3,
      transaction: { character_snapshots: { 林晚: {} }, timeline_events: [{ id: "E001" }] },
    };
    const blocked = beat.preflightBeatMap(input);
    assert.equal(blocked.errors.length, 1);
    assert.match(blocked.errors[0], /timeline\.E001/);

    const allowed = beat.preflightBeatMap({ ...input, deviation: "作者要求多記一筆事件" });
    assert.deepEqual(allowed.errors, []);
    assert.equal(allowed.deviation, "作者要求多記一筆事件");
  });

  it("reports a declared intent the transaction does not touch", () => {
    const report = beat.preflightBeatMap({
      beatMap: map([{ id: "i1", kind: "knowledge-reveal", path: "foreshadow.F001" }]),
      beatIds: ["B1"],
      paragraphCount: 3,
      transaction: { character_snapshots: { 林晚: {} } },
    });
    assert.match(report.errors[0], /foreshadow\.F001/);
  });
});

describe("beat sheet", () => {
  it("renders entry, intent, exit diff and forbidden lines in order", () => {
    const text = beat.formatBeatSheet([{
      beat_id: "B1",
      title: "軍報採訪之後",
      before: { values: { trust: 55, rank: { global: 5 } } },
      after: { values: { trust: 40, rank: { global: 3 } } },
      intent: [{ id: "i1", kind: "rank-change", path: "rank.global", subject: "江晨" }],
      forbidden: ["不得揭露 E013"],
    }]);
    assert.match(text, /^【B1】軍報採訪之後/m);
    assert.match(text, /進場：rank\.global=5；trust=55/);
    assert.match(text, /rank-change：江晨（rank\.global）/);
    assert.match(text, /出場：rank\.global 5 → 3；trust 55 → 40/);
    assert.match(text, /禁區：不得揭露 E013/);
  });

  it("omits empty sections and is deterministic", () => {
    const frame = { beat_id: "B2", before: { values: { a: 1 } }, after: { values: { a: 1 } }, intent: [], forbidden: [] };
    const first = beat.formatBeatSheet([frame]);
    assert.equal(first, beat.formatBeatSheet([frame]));
    assert.doesNotMatch(first, /這段要發生|出場|禁區/);
  });
});

describe("trigger frames", () => {
  it("accumulates resolved trigger diffs into per-point before/after frames", () => {
    const frames = beat.framesOfTriggers({ trust: 0, rank: 5 }, [
      { ordinal: 2, point: { where: "beat", id: "B1" }, resolved: [{ path: "rank", after: 3 }] },
      { ordinal: 1, point: { where: "chapter-enter" }, resolved: [{ path: "trust", after: 2 }] },
    ]);
    assert.deepEqual(frames["chapter-enter"], { before: { trust: 0, rank: 5 }, after: { trust: 2, rank: 5 } });
    assert.deepEqual(frames["beat:B1"], { before: { trust: 2, rank: 5 }, after: { trust: 2, rank: 3 } });
  });

  it("merges several triggers at the same point and keeps a no-op point", () => {
    const frames = beat.framesOfTriggers({ a: 0 }, [
      { ordinal: 1, point: { where: "beat", id: "B1" }, resolved: [{ path: "a", after: 1 }] },
      { ordinal: 2, point: { where: "beat", id: "B1" }, resolved: [] },
      { ordinal: 3, point: { where: "beat", id: "B2" }, resolved: [] },
    ]);
    assert.deepEqual(frames["beat:B1"], { before: { a: 0 }, after: { a: 1 } });
    assert.deepEqual(frames["beat:B2"], { before: { a: 1 }, after: { a: 1 } });
  });
});

describe("beat frames", () => {
  const record = (point, id, path, after) => ({ point, id, resolved: [{ path, after }] });

  it("gives every beat a before and after frame in timeline order", () => {
    const result = beat.beatFrames({
      checkpointValues: { trust: 0 },
      chapterTriggers: { triggers_before: [{ id: "c1" }], triggers_after: [{ id: "c2" }] },
      scenes: [{ id: "S1", order: 1, beat_ids: ["B1", "B2"], triggers_before: [{ id: "s1" }], triggers_after: [{ id: "s2" }] }],
      beats: [{ serial_id: "B1", triggers_after: [{ id: "b1" }] }, { serial_id: "B2" }],
      records: [
        record({ where: "chapter-enter" }, "c1", "trust", 1),
        record({ where: "scene-enter", id: "S1" }, "s1", "trust", 2),
        record({ where: "beat", id: "B1" }, "b1", "trust", 3),
        record({ where: "scene-leave", id: "S1" }, "s2", "trust", 4),
        record({ where: "chapter-leave" }, "c2", "trust", 5),
      ],
    });
    assert.deepEqual(result.frames.B1, { before: { trust: 2 }, after: { trust: 3 } });
    assert.deepEqual(result.frames.B2, { before: { trust: 3 }, after: { trust: 3 } });
    assert.deepEqual(result.stale, []);
  });

  it("reports records the current outline no longer names", () => {
    const result = beat.beatFrames({
      checkpointValues: { trust: 0 },
      scenes: [{ id: "S1", order: 1, beat_ids: ["B1"] }],
      beats: [{ serial_id: "B1" }],
      records: [record({ where: "beat", id: "B9" }, "gone", "trust", 9)],
    });
    assert.deepEqual(result.frames.B1, { before: { trust: 0 }, after: { trust: 0 } });
    assert.deepEqual(result.stale, ["beat:B9:gone"]);
  });
});

describe("trigger commit preflight", () => {
  const records = [{ resolved: [{ path: "context.position.story_time", after: "第一天" }] }];

  it("passes when the transaction commits what the trigger log recorded", () => {
    const report = beat.preflightTriggerCommit({
      transaction: { context: { position: { story_time: "第一天" } } },
      records,
    });
    assert.deepEqual(report.errors, []);
  });

  it("blocks an unrecorded transaction path until a deviation reason is given", () => {
    const input = {
      transaction: { context: { position: { story_time: "第一天" } }, timeline_events: [{ id: "E001" }] },
      records,
    };
    const blocked = beat.preflightTriggerCommit(input);
    assert.equal(blocked.errors.length, 1);
    assert.match(blocked.errors[0], /timeline\.E001/);
    assert.deepEqual(beat.preflightTriggerCommit({ ...input, deviation: "手動補記事件" }).errors, []);
  });

  it("blocks a recorded path the transaction does not commit", () => {
    const report = beat.preflightTriggerCommit({
      transaction: { context: {} },
      records: [{ resolved: [{ path: "characters.林晚", after: {} }] }],
    });
    assert.match(report.errors[0], /characters\.林晚/);
  });
});

describe("beat map draft", () => {
  it("splits paragraphs evenly and declares the resolved paths", () => {
    const map = beat.draftBeatMap({
      chapter: 1,
      beats: [{ serial_id: "B1" }, { serial_id: "B2" }, { serial_id: "B3" }],
      paragraphCount: 5,
      records: [{ point: { where: "beat", id: "B1" }, resolved: [{ path: "characters.林晚.trust" }] }],
      frames: { B2: { before: { stress: 0 }, after: { stress: 5 } } },
    });
    assert.deepEqual(map.beats.map((row) => row.paragraphs), [[1, 2], [3, 4], [5, 5]]);
    assert.deepEqual(map.beats[0].declared.map((row) => row.path), ["characters.林晚.trust"]);
    assert.deepEqual(map.beats[1].declared.map((row) => row.path), ["stress"]);
    assert.deepEqual(beat.validateBeatMap(map, { beatIds: ["B1", "B2", "B3"], paragraphCount: 5 }).errors, []);
  });
});
