import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const illustrateScripts = resolve("packages/knowledge/oh-story/skills/story-illustrate/scripts");
const { list } = require(join(illustrateScripts, "list-pending.js"));

const roots = [];
after(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const PROMPTS = `## IMG-GUHE-SHEET · 顾禾角色板

- 用途：造型「顾禾—夜班雨衣」多视图角色设定板
- 参考：无（纯文生图）

### 可复制提示词
> Full-body character sheet of a woman in her late twenties.

## IMG-REPAIR-ROOM · 维修间空镜

- 参考：无外部参考

### 可复制提示词
> Empty interior location plate of a narrow repair room.
`;

async function book(files = {}) {
  const root = await mkdtemp(join(tmpdir(), "story-illustrate-"));
  roots.push(root);
  await mkdir(join(root, "settings"), { recursive: true });
  await writeFile(join(root, "settings/visual-prompts.md"), files.prompts ?? PROMPTS, "utf8");
  for (const [dir, names] of Object.entries(files.images ?? {})) {
    await mkdir(join(root, dir), { recursive: true });
    for (const name of names) await writeFile(join(root, dir, name), "png", "utf8");
  }
  return { root, file: join(root, "settings/visual-prompts.md") };
}

describe("story-illustrate list-pending", () => {
  it("lists every entry with its next version path", async () => {
    const { root, file } = await book();
    const report = list(file, { project: root });
    assert.equal(report.ok, true);
    assert.equal(report.items.length, 2);
    assert.equal(report.pending.length, 2);
    assert.equal(report.items[0].id, "IMG-GUHE-SHEET");
    assert.equal(report.items[0].target, "illustrations/IMG-GUHE-SHEET_v1.png");
    assert.equal(report.items[1].purpose, "");
  });

  it("marks entries with an existing image as done and bumps the version", async () => {
    const { root, file } = await book({ images: { illustrations: ["IMG-GUHE-SHEET_v1.png", "IMG-GUHE-SHEET_v2.png"] } });
    const report = list(file, { project: root });
    const sheet = report.items.find((item) => item.id === "IMG-GUHE-SHEET");
    assert.equal(sheet.status, "done");
    assert.equal(sheet.version, 2);
    assert.equal(sheet.target, "illustrations/IMG-GUHE-SHEET_v3.png");
    assert.equal(report.pending.length, 1);
  });

  it("reads legacy 插画 directories as already produced", async () => {
    const { root, file } = await book({ images: { 插画: ["IMG-REPAIR-ROOM_v1.jpg"] } });
    const report = list(file, { project: root });
    const room = report.items.find((item) => item.id === "IMG-REPAIR-ROOM");
    assert.equal(room.status, "done");
    assert.equal(room.version, 1);
  });

  it("ignores files that are not IMG entries", async () => {
    const { root, file } = await book({ images: { illustrations: ["cover.png", "IMG-GUHE-SHEET_v1.png.bak"] } });
    const report = list(file, { project: root });
    assert.equal(report.pending.length, 2);
  });

  it("reports an unreadable document instead of throwing", async () => {
    const { root } = await book();
    const report = list(join(root, "settings/missing.md"), { project: root });
    assert.equal(report.ok, false);
    assert.match(report.reason, /无法读取/u);
  });
});
