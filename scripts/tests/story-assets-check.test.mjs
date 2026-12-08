import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const assetsScripts = resolve("packages/knowledge/oh-story/skills/story-assets/scripts");
const { verify } = require(join(assetsScripts, "check-assets.js"));

const roots = [];
after(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const VALID = `- 制作形态：写实厚涂单幅插画（2:3 直幅）
- 时代背景：当下（2020 年代）；设备：全面屏智能手机。

## 人物 · 顾禾

- 外观特征：二十八岁上下女性，窄长脸，左眉尾有一道短缺口。
- 角色声线：女中音偏干爽，语速平实利落。
- 提示词名称：Guhe

## 造型 · 顾禾—夜班雨衣

- 外观特征：灰绿工装夹克外罩洗旧褪色的橙色长款防风雨衣。
- 本章状态：CH001-S1 出门前穿上至 S2 脱下。
- 连戏锁：LOCK-GUHE-RAIN《顾禾—夜班雨衣》（章：入画；插画项：封面_v1）· 锁定词：faded orange raincoat

## 地点 · 旧渡站值班室

- 外观特征：狭长平房内室；北门通候船厅，东墙开一扇临河横窗。

## 道具 · 铁皮号牌匣

- 外观特征：小臂长的扁长黑漆铁皮匣，带铜搭扣，匣身右前角有一块旧凹坑。
`;

const OUTLINE = `## 细纲（第 1 章）

### 第 1 章：雨夜

- 核心事件：顾禾接班发现号牌不见。

#### 分场

- 第一场：值班室，顾禾推门，冷白顶灯。
- 第二场：栈桥，暴雨，顾禾巡检。
`;

async function book(files) {
  const root = await mkdtemp(join(tmpdir(), "story-assets-"));
  roots.push(root);
  await mkdir(join(root, "settings"), { recursive: true });
  await mkdir(join(root, "outline"), { recursive: true });
  await writeFile(join(root, "settings/visual-assets.md"), files.document ?? VALID, "utf8");
  if (files.outline !== null) await writeFile(join(root, "outline/chapter-001.md"), files.outline ?? OUTLINE, "utf8");
  return { root, file: join(root, "settings/visual-assets.md") };
}

const codes = (report) => report.hard.map((item) => item.code);

describe("story-assets check-assets", () => {
  it("accepts a well-formed document and resolves scenes against the outline", async () => {
    const { root, file } = await book({});
    const report = verify(file, { project: root });
    assert.deepEqual(report.hard, []);
    assert.equal(report.sceneCheck, "checked");
    assert.equal(report.entries, 4);
    assert.equal(report.ok, true);
  });

  it("requires the top 制作形态 and 时代背景 lines", async () => {
    const { root, file } = await book({ document: VALID.replace(/- 制作形态：.*\n/u, "") });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("ASSETS-01"));
    assert.equal(report.ok, false);
  });

  it("rejects headings that are not 人物|造型|地点|道具", async () => {
    const { root, file } = await book({ document: VALID.replace("## 人物 · 顾禾", "## 角色 · 顾禾") });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("ASSETS-02"));
  });

  it("keeps validating fields under a broken heading", async () => {
    const { root, file } = await book({
      document: VALID.replace("## 人物 · 顾禾", "## 角色 · 顾禾").replace("- 角色声线：女中音偏干爽，语速平实利落。", "- 角色声线：无")
    });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("ASSETS-02"));
    assert.ok(codes(report).includes("ASSETS-07"));
  });

  it("requires a non-empty 外观特征 on every entry", async () => {
    const { root, file } = await book({ document: VALID.replace("- 外观特征：狭长平房内室；北门通候船厅，东墙开一扇临河横窗。\n", "") });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("ASSETS-05"));
  });

  it("requires a 提示词名称 of at least two characters", async () => {
    const { root, file } = await book({ document: VALID.replace("- 提示词名称：Guhe", "- 提示词名称：G") });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("ASSETS-08"));
  });

  it("rejects duplicate 连戏锁 ids and a 造型 lock that is not 入画", async () => {
    const duplicate = `${VALID}\n## 造型 · 顾禾—夜班雨衣（备用）\n\n- 外观特征：同款备用。\n- 连戏锁：LOCK-GUHE-RAIN《备用》（章：入画）· 锁定词：spare raincoat\n`;
    const { root, file } = await book({ document: duplicate.replace("（章：入画；插画项：封面_v1）", "（章：全书）") });
    const report = verify(file, { project: root });
    const locks = report.hard.filter((item) => item.code === "ASSETS-09").map((item) => item.message);
    assert.ok(locks.some((message) => message.includes("重复")));
    assert.ok(locks.some((message) => message.includes("造型条目下")));
  });

  it("rejects a chapter that has no outline", async () => {
    const { root, file } = await book({ document: VALID.replace("CH001-S1", "CH002-S1") });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("ASSETS-10"));
  });

  it("rejects a scene number beyond the declared 分场 count", async () => {
    const { root, file } = await book({ document: VALID.replace("CH001-S1 出门前穿上至 S2 脱下", "CH001-S5 出门前穿上至 S6 脱下") });
    const report = verify(file, { project: root });
    assert.ok(report.hard.some((item) => item.code === "ASSETS-10" && item.message.includes("只有 2 场")));
  });

  it("skips scene checks when no project is supplied", async () => {
    const { file } = await book({ document: VALID.replace("CH001-S1", "CH999-S1") });
    const report = verify(file, {});
    assert.equal(report.sceneCheck, "skipped");
    assert.equal(report.ok, true);
  });

  it("passes with only soft warnings, and fails those under --strict", async () => {
    const { root, file } = await book({
      document: `${VALID}\n## 人物 · 魏叔\n\n- 外观特征：六十岁上下，圆脸，左耳缺一块。\n`
    });
    const soft = verify(file, { project: root });
    assert.deepEqual(soft.hard, []);
    assert.ok(soft.soft.some((item) => item.code === "ASSETS-13"));
    assert.equal(soft.ok, true);
    const strict = verify(file, { project: root, strict: true });
    assert.equal(strict.ok, false);
  });

  it("reports an unreadable document instead of throwing", async () => {
    const { root } = await book({});
    const report = verify(join(root, "settings/missing.md"), { project: root });
    assert.equal(report.ok, false);
    assert.ok(codes(report).includes("ASSETS-00"));
  });
});
