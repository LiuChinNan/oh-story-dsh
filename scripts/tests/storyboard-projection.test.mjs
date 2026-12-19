import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";
/* global structuredClone */

/**
 * 分鏡是源，正本（Sequence）是它的場景，切點（chapter-cuts）是那一章的視角，所以正本與切點都不能
 * 默默比它的分鏡舊。分鏡帶 id 與 revision，Sequence.Scene 與 ChapterCut 帶 storyboard
 * { storyboard_slug, revision } 的戳記，切點的 cast 是各場 present_ids 按場序去重；這裡驗的是
 * check-storyboard-projection.js 會不會把三者的不一致報出來，以及它向 layout 要路徑
 * （分鏡的方言檔名、正本由 scenes[].chapter 認，不靠檔名）。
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
const SEQUENCE_SCHEMA = load(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/sequence.schema.json"));
const CUTS_SCHEMA = load(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/chapter-cuts.schema.json"));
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

// --- 合法 fixture：三份文件都通過各自 schema 的必填（最後一條測試會證明這點） ---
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
const STAMP = (over = {}) => ({ storyboard_slug: "ch1-board", revision: 1, ...over });
/** 正本：章號在 scenes[].chapter 裡，檔名只是 sequence-{NNN}.json。 */
function cell(id, chapter, order, sceneId, present, stamp) {
  return {
    id,
    chapter,
    order,
    summary: "她把兜帽往後一推，紙袋掉地。",
    scene_id: sceneId,
    viewpoint_id: present[0] ?? "character:gu-he",
    ...(present === undefined ? {} : { present_ids: present }),
    ...(stamp === undefined ? {} : { storyboard: stamp }),
  };
}
function sequence(cells, over = {}) {
  return {
    schema_version: 1,
    kind: "sequence",
    id: "seq-001",
    plot_event_ref: "plot-event:E001",
    parts: [{ label: "第一段", summary: "接班惊魂", chapter_ids: [1] }],
    scenes: cells,
    chapter_budget: 1,
    word_budget: 2200,
    ...over,
  };
}
function cut(over = {}) {
  return {
    cut_slug: "cut-001",
    chapter: 1,
    beat_ids: ["beat-001"],
    status: "draft",
    cast: ["character:gu-he"],
    storyboard: STAMP(),
    ...over,
  };
}
function cuts(rows, over = {}) {
  return { schema_version: 1, kind: "chapter-cuts", revision: 0, cuts: rows, ...over };
}
/** 一個章節的三份文件都對好。 */
function projected(over = {}) {
  const cells = over.cells ?? [
    cell("seq-scene-001", 1, 1, "s1", ["character:gu-he"], STAMP()),
  ];
  const rows = over.rows ?? [cut({ cast: ["character:gu-he"], storyboard: STAMP() })];
  return {
    "storyboard-001.json": over.board ?? board(),
    "sequence-001.json": sequence(cells, over.sequence ?? {}),
    "chapter-cuts.json": cuts(rows, over.cuts ?? {}),
  };
}

function checkOf(root, chapter, options) {
  return checker.check(layoutModule.resolveBookLayout(root), chapter, options);
}

after(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("story-long-write check-storyboard-projection", () => {
  it("passes when the 正本 cell and the cut carry this very 分镜's stamp", () => {
    const root = book(projected());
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

  it("reports a 正本 cell that carries no stamp", () => {
    const root = book(projected({
      cells: [cell("seq-scene-001", 1, 1, "s1", ["character:gu-he"])],
    }));
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0], /outline\/sequence-001\.json/u);
    assert.match(report.errors[0], /storyboard 戳記/u);
    assert.match(report.errors[0], /id「seq-scene-001」/u);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /阻断/u);
  });

  it("names both ids when a 正本 cell points at another 分镜", () => {
    const root = book(projected({
      cells: [cell("seq-scene-001", 1, 1, "s1", ["character:gu-he"], STAMP({ storyboard_slug: "ch2-board" }))],
      rows: [cut({ cast: ["character:gu-he"], storyboard: STAMP({ storyboard_slug: "ch2-board" }) })],
    }));
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /ch2-board/u);
    assert.match(report.errors.join("\n"), /ch1-board/u);
    assert.match(report.errors.join("\n"), /不是同一個分鏡/u);
  });

  it("names both revisions when the 正本 is older than its 分镜", () => {
    const root = book(projected({
      board: board({ revision: 4 }),
      rows: [cut({ cast: ["character:gu-he"], storyboard: STAMP({ revision: 4 }) })],
    }));
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /revision 是 4/u);
    assert.match(report.errors.join("\n"), /記的 revision 是 1/u);
    assert.match(report.errors.join("\n"), /回分鏡重投影/u);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
  });

  it("reports a 分镜 that was never written into the 正本", () => {
    const root = book({ "storyboard-001.json": board() });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0], /outline\/storyboard-001\.json/u);
    assert.match(report.errors[0], /第 1 章沒有任何 Sequence\.Scene/u);
  });

  it("names the missing 分镜 file when a stamp points at a gone source", () => {
    const root = book({
      "sequence-001.json": sequence([cell("seq-scene-001", 1, 1, "s1", ["character:gu-he"], STAMP())]),
      "chapter-cuts.json": cuts([cut({ cast: ["character:gu-he"], storyboard: STAMP() })]),
    });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.storyboard, null);
    assert.match(report.errors.join("\n"), /outline\/storyboard-001\.json 不存在/u);
    assert.match(report.errors.join("\n"), /ch1-board/u);
  });

  it("skips a chapter that has none of the three", () => {
    const root = book();
    assert.deepEqual(checkOf(root, 1), { ok: true, chapter: 1, storyboard: null, stamp: null, errors: [], warnings: [] });
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    const scanned = run(root, ["--json"]);
    assert.equal(scanned.status, 0, scanned.stderr);
    assert.deepEqual(JSON.parse(scanned.stdout), []);
    assert.match(run(root, []).stdout, /無需核對/u);
  });

  it("blocks a chapter whose scenes exist but has no cut", () => {
    const root = book({
      "storyboard-001.json": board(),
      "sequence-001.json": sequence([cell("seq-scene-001", 1, 1, "s1", ["character:gu-he"], STAMP())]),
    });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.deepEqual(report.errors, ["第 1 章有 Sequence.Scene 但 chapter-cuts.json 沒有對應切點"]);
    const cutless = book({
      ...projected(),
      "chapter-cuts.json": cuts([cut({ chapter: 2, cut_slug: "cut-002", cast: ["character:gu-he"] })]),
    });
    assert.deepEqual(checkOf(cutless, 1).errors, ["第 1 章有 Sequence.Scene 但 chapter-cuts.json 沒有對應切點"]);
    assert.equal(run(cutless, ["--chapter", "1"]).status, 1);
  });

  it("names both values when the cut's stamp is a different 分镜 or revision", () => {
    const root = book(projected({ rows: [cut({ cast: ["character:gu-he"], storyboard: STAMP({ storyboard_slug: "ch9-board" }) })] }));
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /切點「cut-001」/u);
    assert.match(report.errors.join("\n"), /ch9-board/u);
    assert.match(report.errors.join("\n"), /ch1-board/u);

    const stale = checkOf(book(projected({ rows: [cut({ cast: ["character:gu-he"], storyboard: STAMP({ revision: 0 }) })] })), 1);
    assert.ok(stale.errors.some((line) => /記的 revision 是 0/u.test(line) && /revision 是 1/u.test(line)));
  });

  it("resolves the 分镜 under a dialect name instead of building one", () => {
    // 分鏡有三種方言名；腳本向 layout 要路徑，所以 zh-CN 的檔名一樣認得。
    const files = projected();
    const root = book({ "分镜_第001章.json": files["storyboard-001.json"], "sequence-001.json": files["sequence-001.json"], "chapter-cuts.json": files["chapter-cuts.json"] });
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.equal(report.storyboard.file, "outline/分镜_第001章.json");
  });

  it("scans every chapter that has a 分镜, a 正本 scene, or a cut", () => {
    const root = book({
      ...projected(),
      "chapter-cuts.json": cuts([
        cut({ cast: ["character:gu-he"], storyboard: STAMP() }),
        cut({ cut_slug: "cut-003", chapter: 3, beat_ids: ["beat-009"], cast: [], storyboard: STAMP() }),
      ]),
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
    const root = book(projected({ rows: [cut({ cast: ["character:gu-he"], storyboard: STAMP({ revision: 0 }) })] }));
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
    const root = book(projected({ board: board({ id: undefined, revision: undefined }) }));
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), /缺 storyboard_slug（分镜 slug）、revision（修订版号）/u);
  });

  it("names the file when a document is not readable JSON", () => {
    const root = book(projected());
    writeFileSync(join(root, "outline", "storyboard-001.json"), "## 场 1\n", "utf8");
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /分镜 JSON 解析失败：.*outline\/storyboard-001\.json/u);
  });

  it("names the cut file when it is not readable JSON", () => {
    const root = book(projected());
    writeFileSync(join(root, "outline", "chapter-cuts.json"), "{ not json", "utf8");
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /切點表 JSON 解析失败：.*outline\/chapter-cuts\.json/u);
  });

  it("uses exit 2 for usage errors", () => {
    const root = book(projected());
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

  it("the fixtures satisfy all three contracts, so the checks run on real documents", () => {
    assert.deepEqual(jsonSchema.validate(BOARD_SCHEMA, board(), BOARD_SCHEMA, "$", refs), []);
    const files = projected();
    assert.deepEqual(jsonSchema.validate(SEQUENCE_SCHEMA, files["sequence-001.json"], SEQUENCE_SCHEMA, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(CUTS_SCHEMA, files["chapter-cuts.json"], CUTS_SCHEMA, "$", refs), []);
    // 戳記的欄位名寫錯就不是同一份契約：contract 層先擋掉。
    const wrongKey = structuredClone(files["chapter-cuts.json"]);
    wrongKey.cuts[0].storyboard = { storyboard_slug: "ch1-board", rev: 1 };
    assert.ok(jsonSchema.validate(CUTS_SCHEMA, wrongKey, CUTS_SCHEMA, "$", refs).length > 0);
  });
});

// cast 與各場 present_ids 都是 core 的 Ref（`character:<id>`），所以同一個人兩邊寫的是同一個字串，
// 投影守衛可以比值，而不只比 id 與修訂版號。
const CAST_A = "character:gu-he";
const CAST_B = "character:zhou-wan";
const CAST_C = "character:lin-shi";
const rosterCells = (presentLists) => presentLists.map((present, index) =>
  cell("seq-scene-00" + String(index + 1), 1, index + 1, "s" + String(index + 1), present, STAMP()));
const rosterFiles = (presentLists, cast) => ({
  "storyboard-001.json": boardWithRoster(presentLists),
  "sequence-001.json": sequence(rosterCells(presentLists)),
  "chapter-cuts.json": cuts([cut({ cast, storyboard: STAMP() })]),
});
function boardWithRoster(presentLists) {
  return board({
    scenes: presentLists.map((present, index) => ({
      id: "s" + String(index + 1),
      name: "場 " + String(index + 1),
      place_slug: "old-station-office",
      present_ids: present,
      viewpoint_id: present[0] ?? CAST_A,
      purpose: "讀者要知道這一章發生了什麼",
      shots: [{ ...SHOT, order: 1 }],
    })),
  });
}

describe("story-long-write check-storyboard-projection roster", () => {
  it("the roster fixtures satisfy all three contracts, so the checks run on real documents", () => {
    const files = rosterFiles([[CAST_A], [CAST_A, CAST_B]], [CAST_A, CAST_B]);
    assert.deepEqual(jsonSchema.validate(BOARD_SCHEMA, files["storyboard-001.json"], BOARD_SCHEMA, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(SEQUENCE_SCHEMA, files["sequence-001.json"], SEQUENCE_SCHEMA, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(CUTS_SCHEMA, files["chapter-cuts.json"], CUTS_SCHEMA, "$", refs), []);
    // 裸名字不是 Ref：契約層就先擋掉，守衛不需要處理兩種寫法。
    const bare = structuredClone(files["chapter-cuts.json"]);
    bare.cuts[0].cast = ["gu-he"];
    assert.ok(jsonSchema.validate(CUTS_SCHEMA, bare, CUTS_SCHEMA, "$", refs).length > 0);
  });

  it("passes when cast is exactly the roster, in scene order", () => {
    const root = book(rosterFiles([[CAST_A], [CAST_A, CAST_B]], [CAST_A, CAST_B]));
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
    assert.equal(report.ok, true);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 0, cli.stderr);
    assert.match(cli.stdout, /^PASS 1 章/um);
  });

  it("follows 場序, not the order the 正本 file happens to list", () => {
    const cells = [
      cell("seq-scene-002", 1, 2, "s2", [CAST_A, CAST_B], STAMP()),
      cell("seq-scene-001", 1, 1, "s1", [CAST_A], STAMP()),
    ];
    const root = book({
      "storyboard-001.json": boardWithRoster([[CAST_A], [CAST_A, CAST_B]]),
      "sequence-001.json": sequence(cells),
      "chapter-cuts.json": cuts([cut({ cast: [CAST_A, CAST_B], storyboard: STAMP() })]),
    });
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(checker.chapterScenes(sequence(cells), 1).map((scene) => scene.order), [1, 2]);
  });

  it("blocks a cast member no scene puts on stage, and names that Ref", () => {
    const root = book(rosterFiles([[CAST_A], [CAST_A, CAST_B]], [CAST_A, CAST_B, CAST_C]));
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0], /outline\/chapter-cuts\.json/u);
    assert.match(report.errors[0], /cast 有/u);
    assert.match(report.errors[0], new RegExp(CAST_C, "u"));
    assert.match(report.errors[0], /沒有他/u);
    const cli = run(root, ["--chapter", "1"]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /阻断/u);
  });

  it("blocks a person on stage that cast left out, and names the scene and the Ref", () => {
    const root = book(rosterFiles([[CAST_A], [CAST_A, CAST_B]], [CAST_A]));
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.equal(report.errors.length, 1);
    assert.match(report.errors[0], /outline\/sequence-001\.json/u);
    assert.match(report.errors[0], /scenes\[seq-scene-002\]\.present_ids/u);
    assert.match(report.errors[0], new RegExp(CAST_B, "u"));
    assert.match(report.errors[0], /補進 cast/u);
    assert.deepEqual(report.warnings, []);
  });

  it("blocks a cut with no cast at all: nobody was projected into the chapter view", () => {
    const rows = [cut({ cast: undefined, storyboard: STAMP() })];
    delete rows[0].cast;
    const root = book({
      "storyboard-001.json": boardWithRoster([[CAST_A]]),
      "sequence-001.json": sequence(rosterCells([[CAST_A]])),
      "chapter-cuts.json": cuts(rows),
    });
    const report = checkOf(root, 1);
    assert.equal(report.ok, false);
    assert.match(report.errors.join("\n"), new RegExp(CAST_A, "u"));
    assert.match(report.errors.join("\n"), /cast 沒有他/u);
  });

  // 順序是投影規則（出场顺序＝各場 present_ids 按場序去重），但只當軟提醒：
  // warning 不進 errors、不影響結束碼，--strict 也不把它升級成錯誤。
  it("warns without blocking when the same people are in a different order, and --strict does not escalate it", () => {
    const root = book(rosterFiles([[CAST_A], [CAST_A, CAST_B]], [CAST_B, CAST_A]));
    const report = checkOf(root, 1);
    assert.deepEqual(report.errors, []);
    assert.equal(report.warnings.length, 1);
    assert.match(report.warnings[0], /cast 順序是 character:zhou-wan、character:gu-he/u);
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

  it("reports a chapter whose 正本 exists without any 分镜 only under --strict", () => {
    // 正本與切點都沒有戳記：沒有分鏡時沒有可比，所以照原流程通過，只有 --strict 才算缺陷。
    const row = cut({ cast: [CAST_A] });
    delete row.storyboard;
    const clean = book({
      "sequence-001.json": sequence([cell("seq-scene-001", 1, 1, "s1", [CAST_A])]),
      "chapter-cuts.json": cuts([row]),
    });
    assert.deepEqual(checkOf(clean, 1).errors, []);
    assert.equal(run(clean, ["--chapter", "1"]).status, 0);
    const strict = checker.check(layoutModule.resolveBookLayout(clean), 1, { strict: true });
    assert.equal(strict.ok, false);
    assert.match(strict.errors.join("\n"), /沒有分鏡來源/u);
    assert.equal(run(clean, ["--chapter", "1", "--strict"]).status, 1);
    // 掃描列出書裡真的有的章：這種沒有分鏡的正本章節照原流程是核對不出戳記，不是跳過。
    assert.deepEqual(checker.scanChapters(layoutModule.resolveBookLayout(clean)), [1]);
    assert.equal(run(clean, []).status, 0);
  });

  it("skips the roster when there are no scenes, and reads an empty cast as empty", () => {
    // 該章沒有分鏡、也沒有正本的場景，切點也沒有戳記：照舊是跳過，不是錯誤。
    const row = cut({ cast: [CAST_A] });
    delete row.storyboard;
    const skip = book({ "chapter-cuts.json": cuts([row]) });
    assert.deepEqual(checkOf(skip, 1), { ok: true, chapter: 1, storyboard: null, stamp: null, errors: [], warnings: [] });
    assert.equal(run(skip, ["--chapter", "1"]).status, 0);
    // 讀取端自己也要能區分「沒有」與「空的」，並把場序去重當成唯一名單來源。
    assert.deepEqual(checker.castOf(cut({ cast: [] })), []);
    assert.deepEqual(checker.castOf({ cut_slug: "x" }), []);
    assert.equal(checker.rosterOf([]), null);
    assert.deepEqual(checker.rosterOf(rosterCells([[CAST_A], [CAST_B, CAST_A]])).order, [CAST_A, CAST_B]);
    assert.deepEqual(checker.rosterOf([cell("seq-scene-001", 1, 1, "s1", [CAST_A])]).where.get(CAST_A), "scenes[seq-scene-001].present_ids");
    assert.equal(checker.stampOf(cut({ storyboard: undefined })), null);
    assert.deepEqual(checker.stampOf({ cut_slug: "x", storyboard: {} }), { storyboard_slug: null, revision: null });
    assert.deepEqual(checker.chapterScenes(sequence([cell("a", 2, 1, "s1", [CAST_A])]), 1), []);
  });
});
