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
const PROPOSAL = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");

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

/**
 * 把「接受這次投影」的提案放進書的帳本：走 story-proposal 的正式入口
 * （proposal.js create → accept --all），不另造第二種帳本格式。
 * sequence 的 id 取檔名號（targets.js 的解析形），chapter-cuts 是單例。
 */
function acceptProjectionProposals(root, sequenceId = "1") {
  const input = {
    node: "volume.chapter-outlines",
    items: [
      { item_id: "i1", target: `sequence:${sequenceId}`, op: "replace", after: { note: "分鏡投影落盤" } },
      { item_id: "i2", target: "chapter-cuts", op: "replace", after: { note: "切點表落盤" } },
    ],
  };
  const file = join(root, "proposal-input.json");
  writeFileSync(file, JSON.stringify(input, null, 2) + "\n");
  const created = spawnSync(process.execPath, [PROPOSAL, "create", "--book", root, "--input", file], { encoding: "utf8" });
  if (created.status !== 0) throw new Error(`proposal create 失敗：${created.stderr}`);
  const id = created.stdout.trim().split("\n").pop();
  const accepted = spawnSync(process.execPath, [PROPOSAL, "accept", "--book", root, "--id", id, "--all"], { encoding: "utf8" });
  if (accepted.status !== 0) throw new Error(`proposal accept 失敗：${accepted.stderr}`);
  return id;
}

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

  it("refuses to write without an accepted proposal and leaves the files byte-identical", () => {
    const root = book(files());
    const before = ["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8"));
    const report = projector.projectChapter(layout.resolveBookLayout(root), 1, { write: true });
    assert.equal(report.ok, false);
    assert.equal(report.changed, false);
    assert.match(report.errors.join("\n"), /缺少已接受的提案：sequence:1、chapter-cuts/u);
    assert.match(report.errors.join("\n"), /proposal\.js create/u); // 報出確切的下一步
    // dry-run 的結論仍在報告裡，只是不落盤。
    assert.deepEqual(report.cast, [A]);
    assert.deepEqual(["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8")), before);
  });

  it("writes both layers once an accepted proposal covers both targets, then reports unchanged", () => {
    const root = book(files());
    acceptProjectionProposals(root);
    const first = projector.projectChapter(layout.resolveBookLayout(root), 1, { write: true });
    assert.equal(first.ok, true, first.errors.join("\n"));
    assert.deepEqual(read(root, "sequence-001.json").scenes[0].present_ids, [A]);
    assert.deepEqual(read(root, "sequence-001.json").scenes[0].storyboard, { storyboard_slug: "ch1-board", revision: 1 });
    const cutRow = read(root, "chapter-cuts.json").cuts[0];
    assert.deepEqual(cutRow.cast, [A]);
    assert.deepEqual(cutRow.storyboard, { storyboard_slug: "ch1-board", revision: 1 });
    const snapshot = ["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8"));
    // 冪等重跑不落盤，所以不再需要門；帳本缺了也不會擋。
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

  it("--write is proposal-gated: exit 1 with the next step, exit 0 after the proposal is accepted", () => {
    const root = book({ "storyboard-001.json": board(), "sequence-001.json": sequence([scene()]), "chapter-cuts.json": cuts([cut()]) });
    const before = ["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8"));

    const refused = run(root, ["--chapter", "1", "--write"]);
    assert.equal(refused.status, 1);
    assert.match(refused.stdout, /^FAIL /u);
    assert.match(refused.stdout, /缺少已接受的提案：sequence:1、chapter-cuts/u);
    assert.match(refused.stdout, /proposal\.js accept/u);
    assert.deepEqual(["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8")), before);

    acceptProjectionProposals(root);
    const written = run(root, ["--chapter", "1", "--write"]);
    assert.equal(written.status, 0, written.stderr);
    assert.notDeepEqual(["sequence-001.json", "chapter-cuts.json"].map((name) => readFileSync(join(root, "outline", name), "utf8")), before);
  });
});
