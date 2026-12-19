import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * 分鏡是源、章卡是投影。project-storyboard.js 是 check-storyboard-projection.js 的產生端：
 * 它只寫 sections.storyboard 戳記與 sections.cast 名單，兩者都是可重算的投影。
 * 這裡驗純函式的契約、冪等，以及 CLI 的乾跑／寫入／錯誤碼。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const CLI = join(SCRIPTS, "project-storyboard.js");
const projector = require(CLI);

const SHOT = {
  order: 1,
  looking_at: "櫃檯上一圈沒擦乾的淺水漬",
  moving: "她把兜帽往後一推",
  hidden: "匣子是誰拿走的",
  sound: "頂燈電流聲、雨打窗",
  cut_to: "他的手在袖口裡攥了一下",
};

function board(over = {}) {
  return {
    schema_version: 1,
    kind: "storyboard",
    id: "ch1-board",
    chapter: 1,
    title: "雨夜",
    volume_segment: "L1-01 第一段劇情：接班驚魂",
    goal: "顧禾接班發現號牌不見，先壓住不報",
    word_target: 2200,
    revision: 1,
    scenes: [{
      id: "s1",
      name: "值班室交接",
      place_slug: "old-station-office",
      present_ids: ["character:gu-he"],
      viewpoint_id: "character:gu-he",
      purpose: "讀者要知道她接了燙手班",
      shots: [SHOT, { ...SHOT, order: 2 }],
    }],
    edit: { scene_links: "單場到底", ends_at: "她回頭看向鐵皮輕響的方向" },
    ...over,
  };
}

function card(sections = {}) {
  return { schema_version: 1, kind: "chapter-card", id: "1", sections: { summary: "雨夜", ...sections } };
}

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
function run(root, args) {
  return spawnSync(process.execPath, [CLI, "--book", root, ...args], { encoding: "utf8" });
}
const cardPath = (root, chapter = 1) => join(root, "outline", `chapter-${String(chapter).padStart(3, "0")}.json`);

after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("project", () => {
  it("takes the stamp from the board identity and the cast from scene order", () => {
    const source = board({
      scenes: [
        { ...board().scenes[0], present_ids: ["character:gu-he", "character:zhou-wan"] },
        { ...board().scenes[0], id: "s2", present_ids: ["character:zhou-wan", "character:lin-shi"] },
      ],
    });
    assert.deepEqual(projector.project(source), {
      stamp: { storyboard_slug: "ch1-board", revision: 1 },
      cast: ["character:gu-he", "character:zhou-wan", "character:lin-shi"],
    });
  });

  it("returns a null cast when the board has no scenes, rather than an empty roster", () => {
    assert.equal(projector.project(board({ scenes: [] })).cast, null);
    assert.equal(projector.project(board({ scenes: undefined })).cast, null);
  });

  it("refuses a board with no identity", () => {
    assert.throws(() => projector.project(board({ id: undefined })), /id|身分|識別/u);
    assert.throws(() => projector.project(board({ revision: "2" })), /revision|修訂|版/u);
    assert.throws(() => projector.project(null), /分鏡|object|物件/u);
  });
});

describe("applyProjection", () => {
  const projection = { stamp: { storyboard_slug: "ch1-board", revision: 1 }, cast: ["character:gu-he"] };

  it("writes the stamp and the cast, and keeps every other key", () => {
    const before = card({ summary: "雨夜", beats: [{ beat: "她把燈調暗" }] });
    const after = projector.applyProjection(before, projection);
    assert.deepEqual(after.sections.storyboard, projection.stamp);
    assert.deepEqual(after.sections.cast, projection.cast);
    assert.equal(after.sections.summary, "雨夜");
    assert.deepEqual(after.sections.beats, [{ beat: "她把燈調暗" }]);
    assert.equal(after.kind, "chapter-card");
  });

  it("does not mutate its input", () => {
    const before = card();
    const snapshot = JSON.stringify(before);
    projector.applyProjection(before, projection);
    assert.equal(JSON.stringify(before), snapshot);
  });

  it("leaves an existing cast alone when the projection has none", () => {
    const before = card({ cast: ["character:gu-he"] });
    const after = projector.applyProjection(before, { stamp: projection.stamp, cast: null });
    assert.deepEqual(after.sections.cast, ["character:gu-he"]);
    assert.deepEqual(after.sections.storyboard, projection.stamp);
  });

  it("is idempotent: applying twice gives the same document", () => {
    const once = projector.applyProjection(card(), projection);
    const twice = projector.applyProjection(once, projection);
    assert.deepEqual(twice, once);
  });
});

describe("project-storyboard CLI", () => {
  it("dry-runs without writing and reports the projected stamp and cast", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card() });
    const before = readFileSync(cardPath(root), "utf8");
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /試算/u);
    assert.equal(readFileSync(cardPath(root), "utf8"), before);
  });

  it("writes once, then reports unchanged with identical bytes", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card() });
    const first = run(root, ["--chapter", "1", "--write"]);
    assert.equal(first.status, 0, first.stderr);
    const written = readFileSync(cardPath(root), "utf8");
    const document = JSON.parse(written);
    assert.deepEqual(document.sections.storyboard, { storyboard_slug: "ch1-board", revision: 1 });
    assert.deepEqual(document.sections.cast, ["character:gu-he"]);
    assert.equal(document.sections.summary, "雨夜");

    const second = run(root, ["--chapter", "1", "--write"]);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /未變更/u);
    assert.equal(readFileSync(cardPath(root), "utf8"), written);
  });

  it("blocks when a storyboard exists but its chapter card does not, and creates nothing", () => {
    const root = book({ "storyboard-001.json": board() });
    const cli = run(root, ["--chapter", "1", "--write"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /chapter-001\.json 不存在/u);
    assert.throws(() => readFileSync(cardPath(root), "utf8"), /ENOENT/u);
  });

  it("skips a chapter with no storyboard", () => {
    const root = book({ "chapter-001.json": card() });
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /跳過|略過/u);
  });

  it("prints a stable JSON report shape", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card() });
    const cli = run(root, ["--chapter", "1", "--json"]);
    assert.equal(cli.status, 0, cli.stderr);
    const report = JSON.parse(cli.stdout);
    assert.deepEqual(Object.keys(report).sort(), ["cast", "changed", "chapter", "errors", "ok", "stamp"]);
    assert.equal(report.chapter, 1);
    assert.equal(report.ok, true);
    assert.equal(report.changed, true);
    assert.deepEqual(report.stamp, { storyboard_slug: "ch1-board", revision: 1 });
  });

  it("uses exit 2 for usage errors", () => {
    const root = book();
    for (const args of [[], ["--chapter", "1"], ["--book"], ["--chapter", "0"], ["--chapter", "abc"], ["--nope"]]) {
      const cli = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
      assert.equal(cli.status, 2, args.join(" ") + " 該是參數錯誤：" + cli.stderr);
      assert.match(cli.stderr, /用法: node scripts\/project-storyboard\.js/u);
    }
    const missing = spawnSync(process.execPath, [CLI, "--book", join(root, "no-such-book")], { encoding: "utf8" });
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /book folder not found/u);
  });

  it("reproduces the checked-in 第 8 章 fixture projection", () => {
    const fixture = resolve("scripts/demo-fixtures/story/antqueen-storyboard/outline");
    const source = JSON.parse(readFileSync(join(fixture, "storyboard-008.json"), "utf8"));
    const existing = JSON.parse(readFileSync(join(fixture, "chapter-008.json"), "utf8"));
    const projected = projector.project(source);
    assert.deepEqual(projected.stamp, existing.sections.storyboard);
    assert.deepEqual(projected.cast, existing.sections.cast);
  });
});
