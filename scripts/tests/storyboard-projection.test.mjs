import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * 分镜是源、细纲是投影，所以细纲不能默默比它的分镜旧。分鏡帶 id 與 revision，章卡帶
 * sections.storyboard { storyboard_slug, revision } 的戳記；這裡驗的是 check-storyboard-projection.js
 * 是否把兩者比對出來，以及它用 layout 解析路徑（不分方言檔名都認）。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const CLI = join(SCRIPTS, "check-storyboard-projection.js");
const checker = require(CLI);
const layoutModule = require(join(SCRIPTS, "layout.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const load = (path) => JSON.parse(readFileSync(path, "utf8"));
const core = load(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"));
const BOARD_SCHEMA = load(join(SCRIPTS, "..", "references", "data", "storyboard.schema.json"));
const CARD_SCHEMA = load(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-card.schema.json"));
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };

const roots = [];
function book(files = {}) {
  const root = mkdtempSync(join(tmpdir(), "storyboard-projection-"));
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

// --- 合法 fixture：兩份文件都通過各自 schema 的必填（最後一條測試會證明這點） ---
const SHOT = {
  order: 1,
  looking_at: "柜台面上一圈没擦干的浅水渍",
  moving: "她把兜帽往后一推",
  hidden: "匣子是谁拿走的",
  sound: "顶灯电流声、雨打窗",
  cut_to: "他的手在袖口里攥了一下",
};
function board(over = {}) {
  return {
    schema_version: 1,
    kind: "storyboard",
    id: "ch1-board",
    chapter: 1,
    title: "雨夜",
    volume_segment: "L1-01 第一段剧情：接班惊魂",
    goal: "顾禾接班发现号牌不见，先压住不报",
    word_target: 2200,
    revision: 1,
    scenes: [{
      id: "s1",
      name: "值班室交接",
      place_slug: "old-station-office",
      present_ids: ["character:gu-he"],
      viewpoint_id: "character:gu-he",
      purpose: "读者要知道她接了个烫手班",
      shots: [SHOT, { ...SHOT, order: 2 }],
    }],
    edit: { scene_links: "单场到底", ends_at: "她回头看向铁皮轻响的方向" },
    ...over,
  };
}
function card(stamp, chapter = "1") {
  return { schema_version: 1, kind: "chapter-card", id: chapter, sections: stamp ? { storyboard: stamp } : {} };
}
const STAMP = (over = {}) => ({ storyboard_slug: "ch1-board", revision: 1, ...over });

function checkOf(root, chapter) {
  return checker.check(layoutModule.resolveBookLayout(root), chapter);
}

after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("story-long-write check-storyboard-projection", () => {
  it("passes when the card was stamped with this very 分镜", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card(STAMP()) });
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.equal(report.ok, true);
    assert.equal(report.chapter, 1);
    assert.deepEqual(report.storyboard, { id: "ch1-board", revision: 1, file: "outline/storyboard-001.json" });
    assert.deepEqual(report.stamp, { storyboard_slug: "ch1-board", revision: 1 });

    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /^PASS 1 章/u);
  });

  it("reports a 分镜 whose card carries no stamp", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card(null) });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.deepEqual(report.stamp, null);
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0], /outline\/chapter-001\.json/u);
    assert.match(report.errors[0], /sections\.storyboard/u);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /阻断/u);
  });

  it("names both ids when the two sides are different 分镜", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card(STAMP({ storyboard_slug: "ch2-board" })) });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /ch2-board/u);
    assert.match(report.errors.join("\n"), /ch1-board/u);
    assert.match(report.errors.join("\n"), /不是同一个分镜/u);
  });

  it("names both revisions when the 细纲 is older than its 分镜", () => {
    const root = book({ "storyboard-001.json": board({ revision: 4 }), "chapter-001.json": card(STAMP({ revision: 1 })) });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /revision 是 4/u);
    assert.match(report.errors.join("\n"), /记的是 1/u);
    assert.match(report.errors.join("\n"), /回分镜重投影/u);
  });

  it("reports a stamp whose 分镜 file is gone", () => {
    const root = book({ "chapter-001.json": card(STAMP()) });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.storyboard, null);
    assert.match(report.errors.join("\n"), /outline\/storyboard-001\.json/u);
    assert.match(report.errors.join("\n"), /分镜档不存在/u);
  });

  it("skips a chapter that has neither file", () => {
    const root = book();
    assert.deepEqual(checkOf(root, 1), { ok: true, chapter: 1, storyboard: null, stamp: null, errors: [], warnings: [] });
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    const scanned = run(root, ["--json"]);
    assert.equal(scanned.status, 0, scanned.stderr);
    assert.deepEqual(JSON.parse(scanned.stdout), []);
    assert.match(run(root, []).stdout, /这本书没有分镜也没有章卡/u);
  });

  it("skips a card that has no stamp and no 分镜, and reports it under --strict", () => {
    const root = book({ "chapter-001.json": card(null) });
    assert.equal(checkOf(root, 1).ok, true);
    assert.equal(run(root, ["--chapter", "1"]).status, 0);
    const strict = checker.check(layoutModule.resolveBookLayout(root), 1, { strict: true });
    assert.equal(strict.ok, false);
    assert.match(strict.errors.join("\n"), /没有分镜来源/u);
    assert.equal(run(root, ["--chapter", "1", "--strict"]).status, 1);
    // 掃描只列出書裡有的檔案；這種只有章卡、沒有分鏡的章照原流程是跳過，
    // 只有 --strict 會把它當成缺陷。
    const layout = layoutModule.resolveBookLayout(root);
    assert.deepEqual(checker.scanChapters(layout), [1]);
    assert.equal(run(root, []).status, 0);
    assert.deepEqual(JSON.parse(run(root, ["--json"]).stdout)[0].errors, []);
    assert.equal(run(root, ["--strict"]).status, 1);
  });

  it("resolves the 分镜 under a dialect name instead of building one", () => {
    // 分鏡有三種方言名；腳本向 layout 要路徑，所以 zh-CN 的檔名一樣認得。
    const root = book({ "分镜_第001章.json": board(), "chapter-001.json": card(STAMP()) });
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.equal(report.storyboard.file, "outline/分镜_第001章.json");
  });

  it("scans every chapter that has a 分镜 or a card", () => {
    const root = book({
      "storyboard-001.json": board(),
      "chapter-001.json": card(STAMP()),
      "storyboard-003.json": board({ id: "ch3-board", chapter: 3, revision: 2 }),
      "chapter-003.json": card({ id: "ch3-board", revision: 1 }, "3"),
    });
    const layout = layoutModule.resolveBookLayout(root);
    assert.deepEqual(checker.scanChapters(layout), [1, 3]);
    const cli = run(root, ["--json"]);
    assert.equal(cli.status, 1);
    const reports = JSON.parse(cli.stdout);
    assert.equal(reports.length, 2);
    assert.deepEqual(reports.map((report) => report.chapter), [1, 3]);
    assert.equal(reports[0].ok, true);
    assert.equal(reports[1].ok, false);
    assert.match(run(root, []).stdout, /^FAIL 3 章/um);
  });

  it("prints exactly the documented shape with --json", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card(STAMP({ revision: 0 })) });
    const cli = run(root, ["--chapter", "1", "--json"]);
    assert.equal(cli.status, 1, cli.stderr);
    const report = JSON.parse(cli.stdout);
    assert.deepEqual(Object.keys(report).sort(), ["chapter", "errors", "ok", "stamp", "storyboard", "warnings"]);
    assert.equal(report.ok, false);
    assert.equal(report.chapter, 1);
    assert.deepEqual(Object.keys(report.storyboard).sort(), ["file", "id", "revision"]);
    assert.deepEqual(Object.keys(report.stamp).sort(), ["revision", "storyboard_slug"]);
    assert.ok(Array.isArray(report.errors) && report.errors.every((line) => typeof line === "string"));
    assert.deepEqual(report.warnings, []);
  });

  it("refuses a 分镜 that carries no identity of its own", () => {
    const root = book({
      "storyboard-001.json": board({ id: undefined, revision: undefined }),
      "chapter-001.json": card(STAMP()),
    });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /缺 storyboard_slug（分镜 slug）、revision（修订版号）/u);
  });

  it("names the file when a document is not readable JSON", () => {
    const root = book({ "chapter-001.json": card(STAMP()) });
    writeFileSync(join(root, "outline", "storyboard-001.json"), "## 场 1\n", "utf8");
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /分镜 JSON 解析失败：.*outline\/storyboard-001\.json/u);
  });

  it("uses exit 2 for usage errors", () => {
    const root = book({ "storyboard-001.json": board(), "chapter-001.json": card(STAMP()) });
    const cases = [
      [],
      ["--chapter", "1"],
      ["--book"],
      ["--book", root, "--chapter"],
      ["--chapter", "0"],
      ["--chapter", "abc"],
      ["--project", root],
      ["--book", root, "outline/storyboard-001.json"],
    ];
    for (const args of cases) {
      const cli = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
      assert.equal(cli.status, 2, args.join(" ") + " 该是参数错误：" + cli.stderr);
      assert.match(cli.stderr, /用法: node scripts\/check-storyboard-projection\.js/u);
    }
    // 書目錄不存在也是用法錯誤，但訊息要點名是哪個目錄。
    const missing = spawnSync(process.execPath, [CLI, "--book", join(root, "no-such-book")], { encoding: "utf8" });
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /book folder not found/u);
    assert.equal(checker.parseArgs(["--book", root, "--chapter", "1"]).chapter, 1);
    assert.equal(checker.parseArgs(["--book", root, "--chapter", "-2"]), null);
  });

  it("the fixtures satisfy both contracts, so the checks run on real documents", () => {
    assert.deepEqual(jsonSchema.validate(BOARD_SCHEMA, board(), BOARD_SCHEMA, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(CARD_SCHEMA, card(STAMP()), CARD_SCHEMA, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(CARD_SCHEMA, card(null), CARD_SCHEMA, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(CARD_SCHEMA, card(STAMP({ path: "outline/storyboard-001.json" })), CARD_SCHEMA, "$", refs).length, 1);
  });
});

// cast 與各場 present_ids 現在都是 core 的 Ref（`character:<id>`），
// 所以同一個人兩邊寫的是同一個字串，投影守衛可以比值，而不只比 id 與修訂版號。
const CAST_A = "character:gu-he";
const CAST_B = "character:zhou-wan";
const CAST_C = "character:lin-shi";
const scenesWith = (presentLists) => presentLists.map((present, index) => ({
  id: "s" + String(index + 1),
  name: "場 " + String(index + 1),
  place_slug: "old-station-office",
  present_ids: present,
  viewpoint_id: present[0] ?? "character:gu-he",
  purpose: "讀者要知道這一章發生了什麼",
  shots: [{ ...SHOT, order: 1 }],
}));
const boardWithRoster = (presentLists) => board({ scenes: scenesWith(presentLists) });
const cardWithCast = (cast, stamp = STAMP()) => ({
  schema_version: 1,
  kind: "chapter-card",
  id: "1",
  sections: { storyboard: stamp, ...(cast === undefined ? {} : { cast }) },
});

describe("story-long-write check-storyboard-projection roster", () => {
  it("the roster fixtures satisfy both contracts, so the checks run on real documents", () => {
    const rosterBoard = boardWithRoster([[CAST_A], [CAST_A, CAST_B]]);
    assert.deepEqual(jsonSchema.validate(BOARD_SCHEMA, rosterBoard, BOARD_SCHEMA, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(CARD_SCHEMA, cardWithCast([CAST_A, CAST_B]), CARD_SCHEMA, "$", refs), []);
    // 裸名字不是 Ref：契約層就先擋掉，守衛不需要處理兩種寫法。
    assert.ok(jsonSchema.validate(CARD_SCHEMA, cardWithCast(["gu-he"]), CARD_SCHEMA, "$", refs).length > 0);
  });

  it("passes when cast is exactly the roster, in the same order", () => {
    const root = book({
      "storyboard-001.json": boardWithRoster([[CAST_A], [CAST_A, CAST_B]]),
      "chapter-001.json": cardWithCast([CAST_A, CAST_B]),
    });
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.ok, true);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /^PASS 1 章/um);
  });

  it("blocks a cast member no scene puts on stage, and names that Ref", () => {
    const root = book({
      "storyboard-001.json": boardWithRoster([[CAST_A], [CAST_A, CAST_B]]),
      "chapter-001.json": cardWithCast([CAST_A, CAST_B, CAST_C]),
    });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0], /outline\/chapter-001\.json/u);
    assert.match(report.errors[0], /sections\.cast/u);
    assert.match(report.errors[0], new RegExp(CAST_C, "u"));
    assert.match(report.errors[0], /沒有他/u);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /阻断/u);
  });

  it("blocks a person on stage that cast left out, and names the scene and the Ref", () => {
    const root = book({
      "storyboard-001.json": boardWithRoster([[CAST_A], [CAST_A, CAST_B]]),
      "chapter-001.json": cardWithCast([CAST_A]),
    });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0], /outline\/storyboard-001\.json/u);
    assert.match(report.errors[0], /scenes\[1\]\.present_ids/u);
    assert.match(report.errors[0], new RegExp(CAST_B, "u"));
    assert.match(report.errors[0], /補進 cast/u);
    assert.deepEqual(report.warnings, []);
  });

  // 順序是投影規則（出场顺序＝各场 present_ids 按场序去重），但只當軟提醒：
  // 選定的行為是 warning 不進 errors、不影響結束碼，--strict 也不把它升級成錯誤。
  it("warns without blocking when the same people are in a different order, and --strict does not escalate it", () => {
    const root = book({
      "storyboard-001.json": boardWithRoster([[CAST_A], [CAST_A, CAST_B]]),
      "chapter-001.json": cardWithCast([CAST_B, CAST_A]),
    });
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.equal(report.warnings.length, 1);
    assert.match(report.warnings[0], /sections\.cast 順序是 character:zhou-wan、character:gu-he/u);
    assert.match(report.warnings[0], /present_ids 第一次出現的順序是 character:gu-he、character:zhou-wan/u);
    assert.equal(report.ok, true);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /提醒/u);
    const strict = checker.check(layoutModule.resolveBookLayout(root), 1, { strict: true });
    assert.deepEqual(strict.errors, []);
    assert.equal(strict.ok, true);
    assert.equal(run(root, ["--chapter", "1", "--strict"]).status, 0);
    const json = JSON.parse(run(root, ["--chapter", "1", "--json"]).stdout);
    assert.equal(json.ok, true);
    assert.equal(json.warnings.length, 1);
  });

  it("skips the roster when the card has no cast or the 分镜 has no scenes", () => {
    // 章卡沒有 cast：只有戳記比對，不報名單。
    const noCast = book({ "storyboard-001.json": boardWithRoster([[CAST_A], [CAST_A, CAST_B]]), "chapter-001.json": card(STAMP()) });
    assert.deepEqual(checkOf(noCast, 1).errors, []);
    assert.deepEqual(checkOf(noCast, 1).warnings, []);
    assert.equal(run(noCast, ["--chapter", "1"]).status, 0);
    // 分鏡沒有 scenes：同理跳過。
    const noScenes = book({ "storyboard-001.json": board({ scenes: [] }), "chapter-001.json": cardWithCast([CAST_A]) });
    assert.deepEqual(checkOf(noScenes, 1).errors, []);
    assert.deepEqual(checkOf(noScenes, 1).warnings, []);
    assert.equal(run(noScenes, ["--chapter", "1"]).status, 0);
    // 兩者都沒有：照舊是跳過，不是錯誤。
    const neither = book({ "storyboard-001.json": board({ scenes: [] }), "chapter-001.json": card(STAMP()) });
    assert.deepEqual(checkOf(neither, 1), { ok: true, chapter: 1, storyboard: { id: "ch1-board", revision: 1, file: "outline/storyboard-001.json" }, stamp: { storyboard_slug: "ch1-board", revision: 1 }, errors: [], warnings: [] });
    // 讀取端自己也要能區分「沒有」與「空的」。
    assert.equal(checker.castOf(card(STAMP())), null);
    assert.deepEqual(checker.castOf(cardWithCast([])), []);
    assert.equal(checker.rosterOf(board({ scenes: [] })), null);
    assert.deepEqual(checker.rosterOf(boardWithRoster([[CAST_A], [CAST_B, CAST_A]])).order, [CAST_A, CAST_B]);
  });
});
