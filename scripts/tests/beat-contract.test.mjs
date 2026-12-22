import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const beat = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/beat_contract.js"));

/**
 * 節拍表不是檔案：節拍在正本（Sequence）的 `beats`（declared／forbidden 是 Beat 的欄位），
 * 段落對應哪一拍在正文的 `<span x-beat>`。所以這裡的 fixture 是一份正本加一段帶標記的正文，
 * 沒有一份 beat map，也沒有段落範圍。
 */

const POV = "character:林晚";
const span = (attributes, text) => `<span ${attributes}>${text}</span>`;
const proseOf = (...paragraphs) => paragraphs.join("\n\n") + "\n";
const spanned = (...beatIds) => proseOf(...beatIds.map((id) => span(`x-beat="${id}" x-pov="${POV}"`, "正文一段。")));

function sequence(overrides = {}) {
  return {
    schema_version: 1,
    kind: "sequence",
    id: "seq-001",
    plot_event_ref: "plot-event:E013",
    parts: [{ label: "第一段", summary: "開場", chapter_ids: [12] }],
    chapter_budget: 1,
    word_budget: 2000,
    scenes: [{ id: "scene-1", chapter: 12, order: 1, summary: "開場", beat_ids: ["B1", "B2"] }],
    beats: [
      {
        serial_id: "B1",
        beat: "軍報採訪之後",
        declared: [{ id: "i1", kind: "knowledge-create", path: "knowledge.林晚", subject: "林晚" }],
        forbidden: ["不得揭露 E013"],
      },
      {
        serial_id: "B2",
        beat: "名次落地",
        declared: [{ id: "i2", kind: "rank-change", path: "rank.global", subject: "江晨" }],
      },
    ],
    ...overrides,
  };
}

describe("beat sheet contract", () => {
  it("accepts spans that name the 正本's beats", () => {
    const result = beat.validateBeatSheet({ sequence: sequence(), prose: spanned("B1", "B1", "B2") });
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
  });

  it("blocks a paragraph that carries no span", () => {
    const prose = proseOf(span(`x-beat="B1" x-pov="${POV}"`, "有標記。"), "沒有標記的一段。");
    const result = beat.validateBeatSheet({ sequence: sequence(), prose });
    assert.deepEqual(result.errors, ["第 2 段：段落沒有 span 包覆"]);
  });

  it("blocks a span that does not say which beat it serves", () => {
    const prose = proseOf(span(`x-pov="${POV}"`, "沒寫 x-beat。"));
    const result = beat.validateBeatSheet({ sequence: sequence(), prose });
    assert.deepEqual(result.errors, ["第 1 段：x-beat 必填（段落要標明它寫的是哪一拍）"]);
  });

  it("blocks an x-beat the 正本 does not declare, and names it", () => {
    const result = beat.validateBeatSheet({ sequence: sequence(), prose: spanned("B1", "B9") });
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /第 2 段/u);
    assert.match(result.errors[0], /x-beat「B9」不在正本的 beats/u);
  });

  it("does not judge x-pov here: the span contract owns the viewpoint", () => {
    const prose = proseOf(span('x-beat="B1"', "沒有 x-pov。"));
    assert.deepEqual(beat.validateBeatSheet({ sequence: sequence(), prose }).errors, []);
  });

  it("requires every beat to have an identity, once", () => {
    const missing = beat.validateBeatSheet({
      sequence: sequence({ beats: [{ beat: "無 id" }] }),
      prose: "",
    });
    assert.ok(missing.errors.some((error) => /beats\[0\]\.serial_id 必須是非空字串/u.test(error)));

    const duplicate = beat.validateBeatSheet({
      sequence: sequence({ beats: [{ serial_id: "B1", beat: "一" }, { serial_id: "B1", beat: "二" }] }),
      prose: "",
    });
    assert.ok(duplicate.errors.some((error) => /beats\[1\]\.serial_id 重複：B1/u.test(error)));
  });

  it("rejects an intent that is incomplete, repeated, or not a known kind", () => {
    const bad = beat.validateBeatSheet({
      sequence: sequence({
        beats: [
          { serial_id: "B1", beat: "一", declared: [{ id: "i1", kind: "mind-change", path: "knowledge.林晚" }] },
          { serial_id: "B2", beat: "二", declared: [{ id: "i1", kind: "state-set", path: "  " }] },
        ],
      }),
      prose: "",
    });
    assert.ok(bad.errors.some((error) => /declared\[0\]\.kind 不是已知的意圖種類：mind-change/u.test(error)));
    assert.ok(bad.errors.some((error) => /可用：knowledge-create/u.test(error)));
    // 同一個 intent id 在兩拍重複，也是缺陷：id 是整份細綱唯一的。
    assert.ok(bad.errors.some((error) => /beats\[1\]\.declared\[0\]\.id 重複：i1/u.test(error)));
    assert.ok(bad.errors.some((error) => /path 必須是非空字串/u.test(error)));
  });

  it("rejects a forbidden list that is not a list of facts", () => {
    const result = beat.validateBeatSheet({
      sequence: sequence({ beats: [{ serial_id: "B1", beat: "一", forbidden: ["不得揭露 E013", "  "], }] }),
      prose: "",
    });
    assert.deepEqual(result.errors, ["beats[0].forbidden 必須是非空字串的陣列"]);
  });

  it("has nothing to check when the 正本 declares no beats", () => {
    // 沒有節拍的正本沒有節拍表；段落要不要標記，是 span 契約自己對有節拍的章的規則。
    const result = beat.validateBeatSheet({ sequence: sequence({ beats: [] }), prose: "沒有標記的一段。" });
    assert.deepEqual(result.errors, []);
  });

  it("reports a sheet whose halves are not documents", () => {
    assert.deepEqual(beat.validateBeatSheet({}).errors, ["正本（Sequence）必須是物件"]);
    assert.deepEqual(beat.validateBeatSheet({ sequence: { beats: "B1" } }).errors, ["sequence.beats 必須是陣列"]);
    assert.deepEqual(beat.validateBeatSheet({ sequence: sequence(), prose: undefined }).errors, []);
  });

  it("flattens declared intents with their beat", () => {
    const rows = [
      { beat_id: "B1", id: "i1", kind: "knowledge-create", path: "knowledge.林晚", subject: "林晚" },
      { beat_id: "B2", id: "i2", kind: "rank-change", path: "rank.global", subject: "江晨" },
    ];
    assert.deepEqual(beat.intentsOf(sequence()), rows);
    // 已拿到 beats 的呼叫者不必先把它包回一份正本。
    assert.deepEqual(beat.intentsOf(sequence().beats), rows);
  });

  it("normalizes a 正本's beats into sheet rows, without paragraph ranges", () => {
    const sheet = beat.draftBeatSheet({ beats: sequence().beats });
    assert.deepEqual(sheet.beats, [
      {
        beat_id: "B1",
        title: "軍報採訪之後",
        declared: [{ id: "i1", kind: "knowledge-create", path: "knowledge.林晚", subject: "林晚" }],
        forbidden: ["不得揭露 E013"],
      },
      { beat_id: "B2", title: "名次落地", declared: [{ id: "i2", kind: "rank-change", path: "rank.global", subject: "江晨" }], forbidden: [] },
    ]);
    assert.throws(() => beat.draftBeatSheet({ beats: [{ beat: "沒有 id" }] }), /serial_id/);
    assert.throws(() => beat.draftBeatSheet({ beats: "B1" }), /beats 必須是陣列/);
  });

  it("predicts the state paths a transaction will touch before it is written", () => {
    const paths = beat.transactionDiffPaths({
      character_snapshots: { 林晚: { open_threads: ["新知識"] } },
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

describe("adopt preflight", () => {
  const declaring = (declared) => sequence({
    beats: [{ serial_id: "B1", beat: "軍報採訪之後", declared }],
  });

  it("passes when every declared intent is in the transaction", () => {
    const report = beat.preflightBeatSheet({
      sequence: declaring([{ id: "i1", kind: "state-set", path: "characters.林晚" }]),
      prose: spanned("B1", "B1"),
      transaction: { character_snapshots: { 林晚: {} } },
    });
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.intent.extra, []);
    assert.equal(report.deviation, null);
  });

  it("blocks an undeclared change until a deviation reason is given", () => {
    const input = {
      sequence: declaring([{ id: "i1", kind: "state-set", path: "characters.林晚" }]),
      prose: spanned("B1", "B1"),
      transaction: { character_snapshots: { 林晚: {} }, timeline_events: [{ id: "E001" }] },
    };
    const blocked = beat.preflightBeatSheet(input);
    assert.equal(blocked.errors.length, 1);
    assert.match(blocked.errors[0], /timeline\.E001/);

    const allowed = beat.preflightBeatSheet({ ...input, deviation: "作者要求多記一筆事件" });
    assert.deepEqual(allowed.errors, []);
    assert.equal(allowed.deviation, "作者要求多記一筆事件");
  });

  it("reports a declared intent the transaction does not touch", () => {
    const report = beat.preflightBeatSheet({
      sequence: declaring([{ id: "i1", kind: "knowledge-reveal", path: "foreshadow.F001" }]),
      prose: spanned("B1"),
      transaction: { character_snapshots: { 林晚: {} } },
    });
    assert.match(report.errors[0], /foreshadow\.F001/);
  });

  it("stops at the mapping when a paragraph names a beat that is not there", () => {
    // 段落與節拍的對應先要對，才談得上比對意圖。
    const report = beat.preflightBeatSheet({
      sequence: declaring([{ id: "i1", kind: "state-set", path: "characters.林晚" }]),
      prose: proseOf(span('x-beat="B7"', "这一段標了不存在的拍。")),
      transaction: { character_snapshots: { 林晚: {} } },
    });
    assert.deepEqual(report.errors, ["第 1 段：x-beat「B7」不在正本的 beats：先把它寫進細綱，或改掉段落上的標記"]);
    assert.equal(report.intent, null);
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
