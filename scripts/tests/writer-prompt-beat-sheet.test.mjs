import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

import { withTempBook, trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const prompt = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/build_writer_prompt.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const triggerLog = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/trigger_log.js"));

/**
 * 寫手 prompt 的節拍意圖段落：節拍在正本（`outline/sequence-*.json` 的 `beats`），
 * 段落對應哪一拍在正文的 `<span x-beat>`。這裡驗的是它從這兩邊取出每拍的 declared
 * 與 forbidden，並套上已凍結的觸發幀，不再讀任何 beat map 檔案。
 */

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
}

const withBook = (run) => withTempBook("writer-prompt-beat-sheet", run);

const SPAN = (beatId) => `<span x-beat="${beatId}" x-pov="character:aaaaaaaaaaaaaaaa">正文一段。</span>`;

function sequenceDoc(overrides = {}) {
  return {
    schema_version: 1,
    kind: "sequence",
    id: "seq-001",
    plot_event_ref: "plot-event:E001",
    parts: [{ label: "第一段", summary: "開場", chapter_ids: [1] }],
    chapter_budget: 1,
    word_budget: 2000,
    scenes: [{ id: "scene-001", chapter: 1, order: 1, summary: "開場", beat_ids: ["b1", "b2"] }],
    beats: [
      {
        serial_id: "b1",
        beat: "開場",
        declared: [{ id: "i1", kind: "state-set", path: "characters.aaaaaaaaaaaaaaaa.state", subject: "aaaaaaaaaaaaaaaa" }],
        forbidden: ["不許揭露火場真相"],
      },
      { serial_id: "b2", beat: "收束" },
    ],
    ...overrides,
  };
}
const writeSequence = (book, overrides = {}) =>
  write(book, "outline/sequence-001.json", JSON.stringify(sequenceDoc(overrides), null, 2) + "\n");

describe("writer prompt beat sheet section", () => {
  it("renders declared intents and forbidden facts for each beat", () =>
    withBook((book) => {
      writeSequence(book);
      const section = prompt.beatSheetSection(book, 1);
      assert.notEqual(section, null);
      assert.equal(section.error, undefined);
      assert.equal(section.beats, 2);
      assert.equal(section.chapter, 1);
      assert.equal(section.sequence, "outline/sequence-001.json");
      // 兩個節拍都在，b2 是空宣告，只留節拍名。
      assert.match(section.text, /【b1】開場/);
      assert.match(section.text, /【b2】收束/);
      // 意圖行與禁區行來自 formatBeatSheet，不編造 before/after 幀。
      assert.match(section.text, /這段要發生：/);
      assert.match(section.text, /state-set：aaaaaaaaaaaaaaaa（characters\.aaaaaaaaaaaaaaaa\.state）/);
      assert.match(section.text, /禁區：不許揭露火場真相/);
      assert.doesNotMatch(section.text, /進場：|出場：/);
    }));

  it("returns null when the chapter has no 正本", () =>
    withBook((book) => {
      assert.equal(prompt.beatSheetSection(book, 1), null);
    }));

  it("returns null when the 正本 declares no beats for the chapter", () =>
    withBook((book) => {
      write(book, "outline/sequence-001.json", JSON.stringify({
        ...sequenceDoc(),
        scenes: [{ id: "scene-001", chapter: 1, order: 1, summary: "開場" }],
        beats: [],
      }, null, 2) + "\n");
      assert.equal(prompt.beatSheetSection(book, 1), null);
    }));

  it("adds the beats the prose spans cite, even when no scene names them", () =>
    withBook((book) => {
      // 場景只標了 b2；正文寫到 b1，那一拍的意圖與禁區也要出現在寫手眼前。
      writeSequence(book, {
        scenes: [{ id: "scene-001", chapter: 1, order: 1, summary: "開場", beat_ids: ["b2"] }],
      });
      write(book, "chapters/第001章_起點.md", [SPAN("b2"), SPAN("b1")].join("\n\n") + "\n");
      const section = prompt.beatSheetSection(book, 1);
      assert.equal(section.error, undefined);
      assert.equal(section.beats, 2);
      assert.match(section.text, /【b1】/);
      assert.match(section.text, /【b2】/);
    }));

  it("ignores an x-beat the 正本 does not declare: the preflight is what blocks it", () =>
    withBook((book) => {
      writeSequence(book);
      write(book, "chapters/第001章_起點.md", [SPAN("b2"), SPAN("b9")].join("\n\n") + "\n");
      const section = prompt.beatSheetSection(book, 1);
      assert.equal(section.error, undefined);
      assert.equal(section.beats, 2);
      assert.doesNotMatch(section.text, /【b9】/);
    }));

  it("treats a 正本 that is not readable JSON as no 正本 at all", () =>
    withBook((book) => {
      // layout.js 的正本解析器略過讀不出 JSON 的檔案：它不會回一條錯誤，所以這裡也不會。
      // 要點名這種檔案的是守衛（check-storyboard-projection.js 的讀取錯誤），不是寫手 prompt。
      write(book, "outline/sequence-001.json", '{ "beats": [ , ] }\n');
      assert.equal(prompt.beatSheetSection(book, 1), null);
    }));

  it("renders before and after frames from the frozen trigger log", () =>
    withBook((book) => {
      trackingCommit.initialize(book, trackingInitDocument({
        snapshots: {
          aaaaaaaaaaaaaaaa: {
            identity: "學生", location: "教室", goal: "告白", state: "清醒",
            abilities_resources: [], relationships: [], beliefs: [], open_threads: [],
          },
        },
      }));
      writeSequence(book, {
        beats: [
          {
            serial_id: "b1",
            beat: "開場",
            triggers_after: [{ id: "t1", event_slug: "evt-injury" }],
            declared: [{ id: "i1", kind: "state-set", path: "characters.aaaaaaaaaaaaaaaa.state", subject: "aaaaaaaaaaaaaaaa" }],
            forbidden: ["不許揭露火場真相"],
          },
          { serial_id: "b2", beat: "收束" },
        ],
      });
      triggerLog.writeTriggerLog(book, 1, [{
        point: { where: "beat", id: "b1" },
        id: "t1",
        ordinal: 1,
        event_slug: "evt-injury",
        resolved: [{ path: "characters.aaaaaaaaaaaaaaaa.state", before: "清醒", after: "受傷" }],
      }]);

      const section = prompt.beatSheetSection(book, 1);
      assert.equal(section.error, undefined);
      assert.equal(section.framed, 1);
      assert.equal(section.stale, 0);
      assert.match(section.text, /進場：characters\.aaaaaaaaaaaaaaaa\.state=清醒/);
      assert.match(section.text, /出場：characters\.aaaaaaaaaaaaaaaa\.state 清醒 → 受傷/);
    }));
});
