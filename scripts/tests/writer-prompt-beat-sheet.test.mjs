import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const prompt = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/build_writer_prompt.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const triggerLog = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/trigger_log.js"));

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
}

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "writer-prompt-beat-sheet-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const beatMap = {
  schema_version: 1,
  kind: "beat-map",
  chapter: 1,
  beats: [
    {
      beat_id: "b1",
      paragraphs: [1, 3],
      declared: [
        { id: "i1", kind: "state-set", path: "characters.阿明.state", subject: "阿明" },
      ],
      forbidden: ["不許揭露火場真相"],
    },
    { beat_id: "b2", paragraphs: [4, 6] },
  ],
};

describe("writer prompt beat sheet section", () => {
  it("renders declared intents and forbidden facts for each beat", () =>
    withBook((book) => {
      write(book, ".story/work/ch-001/beat-map.json", JSON.stringify(beatMap, null, 2) + "\n");
      const section = prompt.beatSheetSection(book, 1);
      assert.notEqual(section, null);
      assert.equal(section.error, undefined);
      assert.equal(section.beats, 2);
      assert.equal(section.chapter, 1);
      // 兩個節拍都在，b2 是空宣告，只留節拍名。
      assert.match(section.text, /【b1】/);
      assert.match(section.text, /【b2】/);
      // 意圖行與禁區行來自 formatBeatSheet，不編造 before/after 幀。
      assert.match(section.text, /這段要發生：/);
      assert.match(section.text, /state-set：阿明（characters\.阿明\.state）/);
      assert.match(section.text, /禁區：不許揭露火場真相/);
      assert.doesNotMatch(section.text, /進場：|出場：/);
    }));

  it("returns null when the chapter has no beat map and nothing to draft from", () =>
    withBook((book) => {
      assert.equal(prompt.beatSheetSection(book, 1), null);
    }));

  it("drafts a beat map from the chapter card and prose when none is stored", () =>
    withBook((book) => {
      write(book, "outline/chapter-001.json", JSON.stringify({
        schema_version: 1,
        kind: "chapter-card",
        id: "1",
        sections: { beats: [{ id: "b1", beat: "開場" }, { id: "b2", beat: "收束" }] },
      }, null, 2) + "\n");
      write(book, "chapters/第001章_起點.md", "第一段。\n\n第二段。\n\n第三段。\n");

      const section = prompt.beatSheetSection(book, 1);
      assert.notEqual(section, null);
      assert.equal(section.drafted, true);
      assert.equal(section.beats, 2);
      assert.match(section.text, /【b1】/);
      assert.match(section.text, /【b2】/);
    }));

  it("returns an error object instead of throwing on broken JSON", () =>
    withBook((book) => {
      write(book, ".story/work/ch-001/beat-map.json", '{ "beats": [ , ] }\n');
      const section = prompt.beatSheetSection(book, 1);
      assert.notEqual(section, null);
      assert.equal(typeof section.error, "string");
      assert.match(section.error, /beat-map\.json/);
      assert.equal(section.text, undefined);
    }));

  it("renders before and after frames from the frozen trigger log", () =>
    withBook((book) => {
      trackingCommit.initialize(book, trackingInitDocument({
        snapshots: {
          阿明: {
            identity: "學生", location: "教室", goal: "告白", state: "清醒",
            abilities_resources: [], relationships: [], beliefs: [], open_threads: [],
          },
        },
      }));
      write(book, "outline/chapter-001.json", JSON.stringify({
        schema_version: 1,
        kind: "chapter-card",
        id: "1",
        sections: {
          beats: [
            { id: "b1", beat: "開場", triggers_after: [{ id: "t1", event_slug: "evt-injury" }] },
            { id: "b2", beat: "收束" },
          ],
        },
      }, null, 2) + "\n");
      write(book, ".story/work/ch-001/beat-map.json", JSON.stringify(beatMap, null, 2) + "\n");
      triggerLog.writeTriggerLog(book, 1, [{
        point: { where: "beat", id: "b1" },
        id: "t1",
        ordinal: 1,
        event_slug: "evt-injury",
        resolved: [{ path: "characters.阿明.state", before: "清醒", after: "受傷" }],
      }]);

      const section = prompt.beatSheetSection(book, 1);
      assert.equal(section.error, undefined);
      assert.equal(section.framed, 1);
      assert.equal(section.stale, 0);
      assert.match(section.text, /進場：characters\.阿明\.state=清醒/);
      assert.match(section.text, /出場：characters\.阿明\.state 清醒 → 受傷/);
    }));
});
