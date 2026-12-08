import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const promptScripts = resolve("packages/knowledge/oh-story/skills/story-image-prompts/scripts");
const { verify } = require(join(promptScripts, "check-prompts.js"));

const roots = [];
after(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const ASSETS = `- 制作形态：写实厚涂单幅插画（2:3 直幅）
- 时代背景：当下（2020 年代）。

## 造型 · 顾禾—夜班雨衣

- 外观特征：橙色长款防风雨衣，袖口磨毛。
- 连戏锁：LOCK-GUHE-RAIN《顾禾—夜班雨衣》（章：入画；插画项：IMG-GUHE-SHEET）· 锁定词：faded orange raincoat
`;

const PROMPT = "> Full-body character sheet of a woman in her late twenties, front view alongside a head-and-shoulders inset on one shared ground line. Narrow oval face, black hair tied low, a faded orange raincoat with frayed cuffs over charcoal trousers. Soft even key light from upper front-left, plain neutral grey background, no view labels, no text, no watermark.";

const VALID = `## IMG-GUHE-SHEET · 顾禾角色板

- 用途：造型「顾禾—夜班雨衣」多视图角色设定板
- 参考：无（纯文生图）

### 可复制提示词
${PROMPT}

## IMG-GUHE-STYLE · 风格定调

- 用途：人物「顾禾」定调图
- 参考：REF-STYLE-1（顺序：1）· 封面/封面_v1.png《本书封面》（用途：风格；控制：色调冷暖与笔触肌理；不得控制：人物长相、书名与笔名）

### 可复制提示词
> Close-up lookdev portrait of the same woman at dusk by a river, cold blue rim light, coarse dry-brush texture, shallow depth of field, no text, no watermark, no title lettering.
`;

async function book(files = {}) {
  const root = await mkdtemp(join(tmpdir(), "story-prompts-"));
  roots.push(root);
  await mkdir(join(root, "settings"), { recursive: true });
  await mkdir(join(root, "封面"), { recursive: true });
  await writeFile(join(root, "settings/visual-assets.md"), files.assets ?? ASSETS, "utf8");
  await writeFile(join(root, "settings/visual-prompts.md"), files.prompts ?? VALID, "utf8");
  if (files.cover !== false) await writeFile(join(root, "封面/封面_v1.png"), "png", "utf8");
  return { root, file: join(root, "settings/visual-prompts.md") };
}

const codes = (report) => report.hard.map((item) => item.code);

describe("story-image-prompts check-prompts", () => {
  it("accepts a well-formed document and verifies lock words and reference paths", async () => {
    const { root, file } = await book();
    const report = verify(file, { project: root });
    assert.deepEqual(report.hard, []);
    assert.equal(report.lockCheck, "checked");
    assert.equal(report.entries, 2);
    assert.equal(report.ok, true);
  });

  it("rejects headings without an IMG id and still validates their fields", async () => {
    const { root, file } = await book({
      prompts: VALID.replace("## IMG-GUHE-SHEET · 顾禾角色板", "## 顾禾角色板").replace("- 参考：无（纯文生图）\n", "")
    });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("PROMPT-01"));
    assert.ok(codes(report).includes("PROMPT-03"));
  });

  it("requires a - 参考： field on every entry", async () => {
    const { root, file } = await book({ prompts: VALID.replace("- 参考：无（纯文生图）\n", "") });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("PROMPT-03"));
  });

  it("rejects a REF slot whose order or 用途 is wrong", async () => {
    const { root, file } = await book({
      prompts: VALID.replace("（顺序：1）", "（顺序：2）").replace("用途：风格", "用途：长相")
    });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("PROMPT-04"));
  });

  it("rejects a missing reference image only when a project is supplied", async () => {
    const { root, file } = await book({ cover: false });
    const withProject = verify(file, { project: root });
    assert.ok(codes(withProject).includes("PROMPT-05"));
    const withoutProject = verify(file, {});
    assert.equal(withoutProject.ok, true);
    assert.equal(withoutProject.lockCheck, "skipped");
  });

  it("rejects non-quote lines inside 可复制提示词", async () => {
    const { root, file } = await book({
      prompts: VALID.replace(`### 可复制提示词\n${PROMPT}`, `### 可复制提示词\n- 这是列表行\n${PROMPT}`)
    });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("PROMPT-07"));
  });

  it("rejects entry ids and file paths inside the prompt body", async () => {
    const { root, file } = await book({
      prompts: VALID.replace("no view labels", "IMG-OTHER settings/visual-prompts.md no view labels")
    });
    const report = verify(file, { project: root });
    const messages = report.hard.filter((item) => item.code === "PROMPT-07").map((item) => item.message);
    assert.ok(messages.some((message) => message.includes("IMG-/REF-/LOCK-")));
    assert.ok(messages.some((message) => message.includes("文件路径")));
  });

  it("rejects duplicate IMG ids", async () => {
    const { root, file } = await book({ prompts: `${VALID}\n## IMG-GUHE-SHEET · 重复\n\n- 参考：无\n\n### 可复制提示词\n${PROMPT}\n` });
    const report = verify(file, { project: root });
    assert.ok(codes(report).includes("PROMPT-02"));
  });

  it("rejects a prompt that drops the lock word named by 插画项", async () => {
    const { root, file } = await book({ prompts: VALID.replace("a faded orange raincoat", "an orange coat") });
    const report = verify(file, { project: root });
    assert.ok(report.hard.some((item) => item.code === "PROMPT-08" && item.message.includes("faded orange raincoat")));
  });

  it("warns on filler words and CJK bodies, and fails them under --strict", async () => {
    const { root, file } = await book({
      prompts: VALID.replace(
        "Soft even key light",
        "8K masterpiece ultra detailed, 这是一段相当长的中文正文，用来确认语种提醒会真的触发，而不是被英文正文稀释掉, soft even key light"
      )
    });
    const soft = verify(file, { project: root });
    assert.deepEqual(soft.hard, []);
    assert.ok(soft.soft.some((item) => item.code === "PROMPT-12"));
    assert.ok(soft.soft.some((item) => item.code === "PROMPT-13"));
    assert.equal(soft.ok, true);
    assert.equal(verify(file, { project: root, strict: true }).ok, false);
  });

  it("reports an unreadable document instead of throwing", async () => {
    const { root } = await book();
    const report = verify(join(root, "settings/missing.md"), { project: root });
    assert.equal(report.ok, false);
    assert.ok(codes(report).includes("PROMPT-00"));
  });
});
