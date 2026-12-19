import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * project-storyboard.js 是分層投影的寫入端：分鏡 → Sequence.Scene（present_ids、戳記）
 * → ChapterCut（cast、戳記）。它只寫 sequence 與 chapter-cuts，不碰章卡。
 * 這裡驗解析器、純函式、冪等與 CLI 的乾跑／寫入／錯誤碼。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const CLI = join(SCRIPTS, "project-storyboard.js");
const projector = require(CLI);
const layout = require(join(SCRIPTS, "layout.js"));

const A = "character:gu-he";
const B = "character:zhou-wan";

const board = (over = {}) => ({
  schema_version: 1,
  kind: "storyboard",
  id: "ch1-board",
  chapter: 1,
  title: "雨夜",
  volume_segment: "L1-01",
  goal: "接班",
  word_target: 2000,
  revision: 1,
  scenes: [
    { id: "s1", name: "值班室", place_slug: "office", present_ids: [A], viewpoint_id: A, purpose: "交接", shots: [{ order: 1 }] },
    { id: "s2", name: "走廊", place_slug: "hall", present_ids: [A, B], viewpoint_id: A, purpose: "追上", shots: [{ order: 1 }] },
  ],
  edit: { scene_links: "單場到底", ends_at: "她回頭" },
  ...over,
});
const sequence = (scenes, over = {}) => ({
  schema_version: 1,
  kind: "sequence",
  id: "seq-001",
  plot_event_ref: "plot-event:E001",
  parts: [{ label: "走廊", summary: "相遇" }],
  scenes,
  chapter_budget: 1,
  word_budget: 2000,
  ...over,
});
const scene = (over = {}) => ({ id: "v1-s1", chapter: 1, order: 1, summary: "相遇", scene_id: "s1", ...over });
const cuts = (rows) => ({ schema_version: 1, kind: "chapter-cuts", revision: 0, cuts: rows });
const cut = (over = {}) => ({ cut_slug: "cut-001", chapter: 1, beat_ids: ["beat-01"], status: "draft", ...over });

const roots = [];
function book(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "project-storyboard-"));
  roots.push(root);
  mkdirSync(join(root, "outline"), { recursive: true });
  for (const [name, value] of Object.entries(files)) {
    writeFileSync(join(root, "outline", name), JSON.stringify(value, null, 2) + "\n");
  }
  return root;
}
const run = (root, args) => spawnSync(process.execPath, [CLI, "--book", root, ...args], { encoding: "utf8" });
const read = (root, name) => JSON.parse(readFileSync(join(root, "outline", name), "utf8"));

after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("sequenceFile", () => {
  it("finds the sequence that holds the chapter, not by file name", () => {
    const root = book({
      "sequence-001.json": sequence([scene({ chapter: 2 })], { id: "seq-001" }),
      "sequence-002.json": sequence([scene({ chapter: 1 })], { id: "seq-002" }),
    });
    const bookLayout = layout.resolveBookLayout(root);
    assert.equal(projector.sequenceFile(bookLayout, 1), join(root, "outline", "sequence-002.json"));
    assert.equal(projector.sequenceFile(bookLayout, 9), null);
  });
});

describe("projectChapter", () => {
  const files = () => ({ "storyboard-001.json": board(), "sequence-001.json": sequence([scene()]), "chapter-cuts.json": cuts([cut()]) });

  it("dry-runs: reports the projected stamp and cast without writing", () => {
    const root = book(files());
    const before = readFileSync(join(root, "outline", "sequence-001.json"), "utf8");
    const report = projector.projectChapter(layout.resolveBookLayout(root), 1, { write: false });
    assert.equal(report.ok, true, report.errors.join("\n"));
    assert.equal(report.changed, true);
    assert.deepEqual(report.stamp, { storyboard_slug: "ch1-board", revision: 1 });
    assert.deepEqual(report.cast, [A]);
    assert.equal(readFileSync(join(root, "outline", "sequence-001.json"), "utf8"), before);
  });

  it("writes both layers, then reports unchanged with identical bytes", () => {
    const root = book(files());
    const first = projector.projectChapter(layout.resolveBookLayout(root), 1, { write: true });
    assert.equal(first.ok, true, first.errors.join("\n"));
    assert.deepEqual(read(root, "sequence-001.json").scenes[0].present_ids, [A]);
    assert.deepEqual(read(root, "sequence-001.json").scenes[0].storyboard, { storyboard_slug: "ch1-board", revision: 1 });
    const cutRow = read(root, "chapter-cuts.json").cuts[0];
    assert.deepEqual(cutRow.cast, [A]);
    assert.deepEqual(cutRow.storyboard, { storyboard_slug: "ch1-board", revision: 1 });
    const snapshot = ["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8"));
    const second = projector.projectChapter(layout.resolveBookLayout(root), 1, { write: true });
    assert.equal(second.changed, false);
    assert.deepEqual(["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8")), snapshot);
  });

  it("blocks when the chapter has no sequence file, no cut or no storyboard", () => {
    const noSequence = book({ "storyboard-001.json": board(), "chapter-cuts.json": cuts([cut()]) });
    assert.match(projector.projectChapter(layout.resolveBookLayout(noSequence), 1, {}).errors.join("\n"), /sequence/u);

    const noCuts = book({ "storyboard-001.json": board(), "sequence-001.json": sequence([scene()]) });
    assert.match(projector.projectChapter(layout.resolveBookLayout(noCuts), 1, {}).errors.join("\n"), /chapter-cuts\.json/u);

    const noBoard = book({ "sequence-001.json": sequence([scene()]), "chapter-cuts.json": cuts([cut()]) });
    assert.match(projector.projectChapter(layout.resolveBookLayout(noBoard), 1, {}).errors.join("\n"), /分鏡/u);
  });

  it("does not write when the stamps disagree", () => {
    const root = book({
      "storyboard-001.json": board(),
      "sequence-001.json": sequence([
        scene(),
        scene({ id: "v1-s2", order: 2, scene_id: "s9", storyboard: { storyboard_slug: "ch1-board", revision: 9 } }),
      ]),
      "chapter-cuts.json": cuts([cut()]),
    });
    const before = readFileSync(join(root, "outline", "sequence-001.json"), "utf8");
    const report = projector.projectChapter(layout.resolveBookLayout(root), 1, { write: true });
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /戳記不一致/u);
    assert.equal(readFileSync(join(root, "outline", "sequence-001.json"), "utf8"), before);
  });
});

describe("project-storyboard CLI", () => {
  it("prints a JSON report and uses the documented exit codes", () => {
    const root = book({ "storyboard-001.json": board(), "sequence-001.json": sequence([scene()]), "chapter-cuts.json": cuts([cut()]) });
    const ok = run(root, ["--chapter", "1", "--json"]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(Object.keys(JSON.parse(ok.stdout)).sort(), ["cast", "changed", "chapter", "errors", "ok", "stamp"]);

    for (const args of [[], ["--chapter", "0"], ["--chapter", "abc"], ["--nope"]]) {
      assert.equal(run(root, args).status, 2, args.join(" "));
    }
    const missing = spawnSync(process.execPath, [CLI, "--book", join(root, "no-such-book"), "--chapter", "1"], { encoding: "utf8" });
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /book folder not found/u);
  });
});
