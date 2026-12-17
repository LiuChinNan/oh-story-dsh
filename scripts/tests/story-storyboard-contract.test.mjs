import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const writeScripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { verify } = require(join(writeScripts, "check-storyboard-contract.js"));

const roots = [];
after(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const SHOT = (n, extra = {}) => ({
  order: n,
  looking_at: extra.look ?? "柜台面上一圈没擦干的浅水渍",
  moving: extra.act ?? "她把兜帽往后一推",
  hidden: extra.hide ?? "匣子是谁拿走的",
  sound: extra.sound ?? "顶灯电流声、雨打窗",
  cut_to: extra.cut ?? "他的手在袖口里攥了一下",
});

const VALID = {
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
    present_ids: ["character:gu-he", "character:wei-shu"],
    viewpoint_id: "character:gu-he",
    purpose: "读者要知道她接了个烫手班",
    shots: [SHOT(1), SHOT(2)],
  }],
  edit: { scene_links: "单场到底", ends_at: "她回头看向铁皮轻响的方向" },
};

/** 一本書的 outline/storyboard-001.json；分鏡是 JSON，不再是 Markdown。 */
async function board(document = VALID, name = "storyboard-001.json") {
  const root = await mkdtemp(join(tmpdir(), "storyboard-"));
  roots.push(root);
  await mkdir(join(root, "outline"), { recursive: true });
  const file = join(root, "outline", name);
  await writeFile(file, JSON.stringify(document, null, 2), "utf8");
  return { root, file };
}

const codes = (report) => report.hard.map((item) => item.code);
/** 測試用的深拷貝：fixture 都是 JSON，不需要 structuredClone（eslint 不認得那個全域）。 */
const clone = (value) => JSON.parse(JSON.stringify(value));
/** 把文件裡的內容照 JSON 路徑拿掉一個欄位，模擬漏填。 */
const without = (document, path) => {
  const copy = clone(document);
  const keys = path.split(".");
  let node = copy;
  for (const key of keys.slice(0, -1)) node = Array.isArray(node) ? node[Number(key)] : node[key];
  const last = keys.at(-1);
  if (Array.isArray(node)) node.splice(Number(last), 1);
  else delete node[last];
  return copy;
};

describe("story-long-write check-storyboard-contract", () => {
  it("accepts a well-formed storyboard and resolves it from the book layout", async () => {
    const { root, file } = await board();
    const report = verify(file, { chapter: 1 });
    assert.deepEqual(report.hard, []);
    assert.equal(report.scenes, 1);
    assert.equal(report.shots, 2);
    assert.equal(report.chapter, 1);
    assert.equal(report.ok, true);
    const layout = require(join(writeScripts, "layout.js"));
    assert.equal(layout.resolveBookLayout(root).path("storyboard", 1), file);
    assert.match(file, /outline\/storyboard-001\.json$/);
  });

  it("requires the four chapter-header fields", async () => {
    const { file } = await board(without(VALID, "volume_segment"));
    const report = verify(file, {});
    assert.ok(codes(report).includes("SB-04"));
    assert.ok(report.hard.some((item) => /volume_segment|卷纲段/.test(item.message)));
  });

  it("rejects a chapter number that disagrees with the file name or --chapter", async () => {
    const { file } = await board({ ...VALID, chapter: 2 });
    const report = verify(file, {});
    assert.ok(codes(report).includes("SB-04"));
    assert.ok(report.hard.some((item) => /文件名章号 001 与 chapter 2 不一致/.test(item.message)));
    const other = await board(VALID, "storyboard-003.json");
    assert.ok(codes(verify(other.file, {})).includes("SB-04"));
    // 檔名對、文件對，但 --chapter 要的是另一章。
    const asked = verify(file, { chapter: 1 });
    assert.ok(asked.hard.some((item) => /与请求的 --chapter 1 不一致/.test(item.message)));
  });

  it("rejects a non-numeric word_target", async () => {
    const { file } = await board({ ...VALID, word_target: "两千" });
    const report = verify(file, {});
    assert.ok(codes(report).includes("SB-04"));
    assert.ok(report.hard.some((item) => /word_target/.test(item.message)));
  });

  it("requires sequential scene and shot numbers and a single POV", async () => {
    // 場次：兩場用同一個 id，就是舊版「場 2 寫成場 2／跳號」的等價缺陷。
    const repeated = clone(VALID);
    repeated.scenes.push({ ...clone(VALID.scenes[0]), name: "同一场的第二段" });
    const sceneReport = verify((await board(repeated)).file, {});
    assert.ok(codes(sceneReport).includes("SB-05"));
    assert.ok(sceneReport.hard.some((item) => /场 id「s1」重复/.test(item.message)));

    // 鏡號：跳號就阻斷，並點名第幾個鏡寫成幾號。
    const gap = clone(VALID);
    gap.scenes[0].shots = [SHOT(1), SHOT(3)];
    const shotReport = verify((await board(gap)).file, {});
    assert.ok(codes(shotReport).includes("SB-07"));
    assert.ok(shotReport.hard.some((item) => /第 2 个镜写的是镜 3/.test(item.message)));

    // 視點：只能是一個邏輯身分。
    const manyPov = clone(VALID);
    manyPov.scenes[0].viewpoint_id = "character:gu-he、wei-shu";
    const povReport = verify((await board(manyPov)).file, {});
    assert.ok(codes(povReport).includes("SB-06"));
    assert.ok(povReport.hard.some((item) => /viewpoint_id/.test(item.message)));
  });

  it("requires the five fields on every shot", async () => {
    for (const field of ["looking_at", "moving", "hidden", "sound", "cut_to"]) {
      const { file } = await board(without(VALID, "scenes.0.shots.0." + field));
      const report = verify(file, {});
      assert.ok(codes(report).includes("SB-08"), field + " 缺欄沒被擋下");
      assert.ok(report.hard.some((item) => new RegExp(field).test(item.message)), field + " 的錯誤要點名欄位");
    }
    // 空字串也不齊全：五欄要寫得出東西。
    const blank = clone(VALID);
    blank.scenes[0].shots[0].sound = "   ";
    const blankReport = verify((await board(blank)).file, {});
    assert.ok(blankReport.hard.some((item) => /sound/.test(item.message)));
  });

  it("requires the closing cut fields", async () => {
    for (const field of ["scene_links", "ends_at"]) {
      const { file } = await board(without(VALID, "edit." + field));
      const report = verify(file, {});
      assert.ok(codes(report).includes("SB-09"), field + " 缺欄沒被擋下");
      assert.ok(report.hard.some((item) => new RegExp(field).test(item.message)));
    }
  });

  it("warns on thin scenes, too many shots, and an all-empty 藏住", async () => {
    const thin = clone(VALID);
    thin.scenes[0].shots = [{ ...SHOT(1), hidden: "无" }];
    const { file } = await board(thin);
    const report = verify(file, {});
    assert.deepEqual(report.hard, []);
    assert.ok(report.soft.some((item) => item.code === "SB-11"));
    assert.ok(report.soft.some((item) => item.code === "SB-15"));
    assert.equal(report.ok, true);
    assert.equal(verify(file, { strict: true }).ok, false);

    // 超過阈值該提醒拆場：阈值沿用原本的 6 個，不另寫新數字。
    // 字數預算調成 400 只是为了让「每鏡平均 57 字」這條提醒真的觸發，不是新的阈值。
    const crowded = clone(VALID);
    crowded.word_target = 400;
    crowded.scenes[0].shots = Array.from({ length: 7 }, (_, index) => SHOT(index + 1));
    const crowdedReport = verify((await board(crowded)).file, {});
    assert.ok(crowdedReport.soft.some((item) => item.code === "SB-12"));
    assert.ok(crowdedReport.soft.some((item) => item.code === "SB-13"));
  });

  it("reports an unreadable file instead of throwing", async () => {
    const { root } = await board();
    const report = verify(join(root, "outline/missing.json"), {});
    assert.equal(report.ok, false);
    assert.ok(codes(report).includes("SB-00"));
  });

  it("reports a file that is not valid JSON as a blocking failure", async () => {
    const root = await mkdtemp(join(tmpdir(), "storyboard-"));
    roots.push(root);
    await mkdir(join(root, "outline"), { recursive: true });
    const file = join(root, "outline/storyboard-001.json");
    await writeFile(file, '# 第1章《雨夜》分镜\n\n- 章号：1\n', "utf8");
    const report = verify(file, {});
    assert.equal(report.ok, false);
    assert.ok(codes(report).includes("SB-00"));
    assert.match(report.hard[0].message, /storyboard-001\.json/);
  });
});
