import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The trimmed 蟻后的前夜 fixture: chapters 1-13 plus the tracking state committed
 * through chapter 13, copied from the source book's 正文.old. This test guards the
 * trim contract in README.md: nothing above chapter 13, no dangling entry files,
 * and every manifest row still matches the bytes on disk.
 */

const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const md5Hex = (bytes) => createHash("md5").update(bytes).digest("hex");
const chapterNumber = (name) => {
  const match = /^第(\d{3})章/.exec(name);
  return match ? Number(match[1]) : null;
};

describe("蟻后的前夜 trimmed fixture", () => {
  it("keeps exactly chapters 1 to 13 and nothing above 13", () => {
    const prose = readdirSync(join(BOOK, "chapters")).filter((name) => name.endsWith(".md"));
    const numbers = prose.map(chapterNumber).sort((a, b) => a - b);
    assert.deepEqual(numbers, Array.from({ length: 13 }, (_, i) => i + 1));
    const records = readdirSync(join(BOOK, "tracking/records")).filter((name) => name.endsWith(".md")).sort();
    assert.deepEqual(records, Array.from({ length: 13 }, (_, i) => `ch-${String(i + 1).padStart(3, "0")}.md`));
  });

  it("resolves every manifest entry with matching digest and identity", () => {
    const state = trackingCommit.loadState(BOOK);
    assert.equal(state.last_committed_chapter, 13);
    for (const entry of state.manifest) {
      const file = join(BOOK, "tracking", entry.path);
      assert.ok(existsSync(file), `manifest 指向的檔案要存在：${entry.path}`);
      const bytes = readFileSync(file);
      assert.equal(md5Hex(bytes), entry.md5, `md5 要相符：${entry.path}`);
      const document = JSON.parse(bytes.toString("utf8"));
      assert.equal(document.id, entry.id, `id 要相符：${entry.path}`);
      assert.equal(document.kind, entry.kind, `kind 要相符：${entry.path}`);
    }
  });

  it("has no entry file outside the manifest", () => {
    const state = JSON.parse(readFileSync(join(BOOK, "tracking/_tracking-state.json"), "utf8"));
    const listed = new Set(state.manifest.map((entry) => entry.path));
    for (const dir of ["characters", "foreshadow", "timeline"]) {
      for (const name of readdirSync(join(BOOK, "tracking", dir))) {
        if (name.endsWith(".json")) assert.ok(listed.has(`${dir}/${name}`), `未登記的條目檔：${dir}/${name}`);
      }
    }
  });

  it("keeps every wordcount record pointing at the chapter prose it names", () => {
    const state = JSON.parse(readFileSync(join(BOOK, "tracking/_tracking-state.json"), "utf8"));
    const prose = readdirSync(join(BOOK, "chapters"));
    assert.deepEqual(Object.keys(state.wordcount_records).map(Number).sort((a, b) => a - b), Array.from({ length: 13 }, (_, i) => i + 1));
    for (const [chapter, record] of Object.entries(state.wordcount_records)) {
      const name = prose.find((candidate) => chapterNumber(candidate) === Number(chapter));
      assert.ok(name, `第${chapter}章正文`);
      assert.equal(md5Hex(readFileSync(join(BOOK, "chapters", name))), record.body_md5, `第${chapter}章 body_md5`);
    }
  });

  it("references no chapter above 13 and no removed legacy folder", () => {
    const scanned = [];
    for (const dir of ["chapters", "tracking"]) {
      for (const name of readdirSync(join(BOOK, dir))) {
        if (name.endsWith(".md") || name.endsWith(".json")) scanned.push(join(BOOK, dir, name));
        if (name === "records") for (const r of readdirSync(join(BOOK, dir, name))) scanned.push(join(BOOK, dir, name, r));
      }
    }
    for (const file of scanned) {
      const text = readFileSync(file, "utf8");
      for (const marker of ["追踪.old", "正文.old", "_旧追踪存档"]) {
        assert.ok(!text.includes(marker), `${file} 不應引用 ${marker}`);
      }
      for (const match of text.matchAll(/"(?:chapter|through_chapter)":\s*(\d+)/g)) {
        assert.ok(Number(match[1]) <= 13, `${file} 引用了第${match[1]}章（>13）`);
      }
    }
  });

  it("still passes the strict tracking check", () => {
    assert.doesNotThrow(() => trackingCommit.checkProject(BOOK, { strict: true }));
  });

  it("has an outline layer that covers every chapter exactly once", () => {
    const sequence = JSON.parse(readFileSync(join(BOOK, "outline/sequence-001.json"), "utf8"));
    const cuts = JSON.parse(readFileSync(join(BOOK, "outline/chapter-cuts.json"), "utf8"));
    assert.deepEqual(cuts.cuts.map((cut) => cut.chapter), Array.from({ length: 13 }, (_, index) => index + 1));

    const beatIds = new Set(sequence.beats.map((beat) => beat.serial_id));
    const assigned = new Set();
    for (const cut of cuts.cuts) {
      for (const id of cut.beat_ids) {
        assert.ok(beatIds.has(id), `切點引用不存在的 beat：${id}`);
        assigned.add(id);
      }
      assert.ok(existsSync(join(BOOK, cut.prose_path)), cut.prose_path);
    }
    assert.deepEqual([...assigned].sort(), [...beatIds].sort(), "每個 beat 恰好一個主章");

    const inTimeline = new Set(sequence.timeline.flatMap((group) => group.beat_ids));
    assert.deepEqual([...inTimeline].sort(), [...beatIds].sort(), "timeline 要涵蓋所有 beat");
  });
});
