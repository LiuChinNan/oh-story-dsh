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

const SHOT = (n, extra = {}) => `### 镜 ${n}

- 看什么：${extra.look ?? "柜台面上一圈没擦干的浅水渍"}
- 谁在动：${extra.act ?? "她把兜帽往后一推"}
- 藏住：${extra.hide ?? "匣子是谁拿走的"}
- 声音：${extra.sound ?? "顶灯电流声、雨打窗"}
- 剪到：${extra.cut ?? "他的手在袖口里攥了一下"}`;

const VALID = `# 第1章《雨夜》分镜

- 章号：1
- 卷纲段：L1-01 第一段剧情：接班惊魂
- 本章目标：顾禾接班发现号牌不见，先压住不报
- 字数目标：2200

## 场 1：值班室交接

- 地点：旧渡站值班室
- 在场：顾禾、魏叔
- 视点：顾禾
- 这场图什么：读者要知道她接了个烫手班

${SHOT(1)}

${SHOT(2)}

## 本章剪接

- 场间衔接：单场到底
- 本章停在哪：她回头看向铁皮轻响的方向
`;

async function board(text = VALID, name = "storyboard-001.md") {
  const root = await mkdtemp(join(tmpdir(), "storyboard-"));
  roots.push(root);
  await mkdir(join(root, "outline"), { recursive: true });
  const file = join(root, "outline", name);
  await writeFile(file, text, "utf8");
  return { root, file };
}

const codes = (report) => report.hard.map((item) => item.code);

describe("story-long-write check-storyboard-contract", () => {
  it("accepts a well-formed storyboard and resolves it from the book layout", async () => {
    const { root, file } = await board();
    const report = verify(file, { chapter: 1 });
    assert.deepEqual(report.hard, []);
    assert.equal(report.scenes, 1);
    assert.equal(report.shots, 2);
    assert.equal(report.ok, true);
    const layout = require(join(writeScripts, "layout.js"));
    assert.equal(layout.resolveBookLayout(root).path("storyboard", 1), file);
  });

  it("requires the four top fields", async () => {
    const { file } = await board(VALID.replace("- 卷纲段：L1-01 第一段剧情：接班惊魂\n", ""));
    assert.ok(codes(verify(file, {})).includes("SB-04"));
  });

  it("rejects a chapter number that disagrees with the file name or --chapter", async () => {
    const { file } = await board(VALID.replace("- 章号：1", "- 章号：2"));
    assert.ok(codes(verify(file, {})).includes("SB-04"));
    const other = await board(VALID, "storyboard-003.md");
    assert.ok(codes(verify(other.file, {})).includes("SB-04"));
  });

  it("rejects a non-numeric 字数目标", async () => {
    const { file } = await board(VALID.replace("- 字数目标：2200", "- 字数目标：两千"));
    assert.ok(codes(verify(file, {})).includes("SB-04"));
  });

  it("requires sequential scene numbers and a single POV", async () => {
    const { file } = await board(VALID.replace("## 场 1：值班室交接", "## 场 2：值班室交接").replace("- 视点：顾禾", "- 视点：顾禾、魏叔"));
    const report = verify(file, {});
    assert.ok(codes(report).includes("SB-05"));
    assert.ok(codes(report).includes("SB-06"));
  });

  it("requires the five fields on every shot", async () => {
    const { file } = await board(VALID.replace("- 声音：顶灯电流声、雨打窗\n", ""));
    assert.ok(codes(verify(file, {})).includes("SB-08"));
  });

  it("requires the closing cut fields", async () => {
    const { file } = await board(VALID.replace("- 本章停在哪：她回头看向铁皮轻响的方向\n", ""));
    assert.ok(codes(verify(file, {})).includes("SB-09"));
  });

  it("warns on thin scenes, too many shots, and an all-empty 藏住", async () => {
    const thin = VALID.replace(SHOT(2), "").replace("- 藏住：匣子是谁拿走的", "- 藏住：无");
    const { file } = await board(thin);
    const report = verify(file, {});
    assert.deepEqual(report.hard, []);
    assert.ok(report.soft.some((item) => item.code === "SB-11"));
    assert.ok(report.soft.some((item) => item.code === "SB-15"));
    assert.equal(verify(file, { strict: true }).ok, false);
  });

  it("reports an unreadable file instead of throwing", async () => {
    const { root } = await board();
    const report = verify(join(root, "outline/missing.md"), {});
    assert.equal(report.ok, false);
    assert.ok(codes(report).includes("SB-00"));
  });
});
