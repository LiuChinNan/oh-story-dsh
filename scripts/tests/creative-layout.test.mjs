import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import process from "node:process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const skillScripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const layout = require(join(skillScripts, "layout.js"));
const migrateScript = join(skillScripts, "migrate-layout.js");

const roots = [];
after(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function temp(prefix) {
  const root = await mkdtemp(join(tmpdir(), prefix));
  roots.push(root);
  return root;
}

async function englishBook() {
  const root = await temp("layout-en-");
  await mkdir(join(root, "settings", "characters"), { recursive: true });
  await mkdir(join(root, "settings", "world"), { recursive: true });
  await mkdir(join(root, "outline"));
  await mkdir(join(root, "chapters"));
  await mkdir(join(root, "tracking"));
  await writeFile(join(root, "settings", "premise.md"), "# premise\n");
  return root;
}

async function legacyBook(script) {
  const root = await temp("layout-legacy-");
  const dirs = script === "tw"
    ? ["設定/角色", "設定/世界觀", "大綱", "正文", "追蹤/逐章記錄"]
    : ["设定/角色", "设定/世界观", "大纲", "正文", "追踪/逐章记录"];
  for (const dir of dirs) await mkdir(join(root, dir), { recursive: true });
  await writeFile(join(root, script === "tw" ? "設定/題材定位.md" : "设定/题材定位.md"), "# premise\n");
  return root;
}

describe("layout resolver", () => {
  it("resolves the canonical English tree and spec paths", async () => {
    const root = await englishBook();
    const book = layout.resolveBookLayout(root);
    assert.equal(book.rel(book.dir("settings")), "settings");
    assert.equal(book.rel(book.dir("settings.characters")), "settings/characters");
    assert.equal(book.rel(book.path("premise")), "settings/premise.md");
    assert.equal(book.rel(book.path("volume", 3)), "outline/volume-03.md");
    assert.equal(book.rel(book.path("chapterOutline", 7)), "outline/chapter-007.md");
    assert.equal(book.rel(book.path("chapterOutline", [1, 10])), "outline/chapter-001-010.md");
    assert.equal(book.rel(book.path("record", 12)), "tracking/records/ch-012.md");
    assert.equal(book.rel(book.workChapter(4)), ".story/work/ch-004");
    assert.equal(book.specLanguage, "zh-CN");
  });

  it("writes every spec language with its own padding", () => {
    assert.equal(layout.specName("volume", "en", 3), "volume-03.md");
    assert.equal(layout.specName("volume", "zh-CN", 3), "卷纲_第3卷.md");
    assert.equal(layout.specName("volume", "zh-TW", 3), "卷綱_第3卷.md");
    assert.equal(layout.specName("chapterOutline", "en", 7), "chapter-007.md");
    assert.equal(layout.specName("chapterOutline", "zh-CN", 7), "细纲_第007章.md");
    assert.equal(layout.specName("chapterOutline", "zh-TW", [1, 10]), "細綱_第001-010章.md");
  });

  it("reads the legacy zh-TW tree without renaming anything", async () => {
    const root = await legacyBook("tw");
    const book = layout.resolveBookLayout(root);
    assert.equal(book.rel(book.dir("settings")), "設定");
    assert.equal(book.rel(book.dir("outline")), "大綱");
    assert.equal(book.rel(book.path("premise")), "設定/題材定位.md");
    assert.deepEqual(book.legacyDirs().map((entry) => entry.key).sort(), ["chapters", "outline", "settings", "tracking"]);
  });

  it("reads the legacy zh-CN tree and keeps canonical write paths", async () => {
    const root = await legacyBook("cn");
    const book = layout.resolveBookLayout(root);
    assert.equal(book.rel(book.dir("settings")), "设定");
    assert.equal(book.rel(book.dir("tracking.records")), "追踪/逐章记录");
    assert.equal(book.rel(book.writePath("premise")), "settings/premise.md");
  });

  it("honors spec_language and spec_file_names from .story/config.json", async () => {
    const root = await englishBook();
    await mkdir(join(root, ".story"), { recursive: true });
    await writeFile(join(root, ".story", "config.json"), JSON.stringify({ schema_version: 1, layout: "en", spec_language: "zh-TW", spec_file_names: "zh-TW" }));
    const book = layout.resolveBookLayout(root);
    assert.equal(book.specLanguage, "zh-TW");
    assert.equal(book.rel(book.writePath("premise")), "settings/題材定位.md");
    assert.equal(book.rel(book.writePath("chapterOutline", 2)), "outline/細綱_第002章.md");
  });

  it("resolves short-story files in both spellings", async () => {
    const root = await temp("layout-short-");
    await writeFile(join(root, "正文.md"), "x\n");
    await writeFile(join(root, "設定.md"), "x\n");
    const book = layout.resolveBookLayout(root);
    assert.equal(book.rel(book.shortFile("manuscript")), "正文.md");
    assert.equal(book.rel(book.shortFile("settings")), "設定.md");
    assert.equal(book.rel(book.shortFile("sections")), "sections.md");
  });
});

describe("layout migration", () => {
  async function legacyTree() {
    const root = await temp("migrate-");
    await mkdir(join(root, "设定", "角色"), { recursive: true });
    await mkdir(join(root, "大纲"));
    await mkdir(join(root, "正文"));
    await mkdir(join(root, "追踪", "逐章记录"), { recursive: true });
    await mkdir(join(root, ".story", "work", "第001章"), { recursive: true });
    await writeFile(join(root, "设定", "题材定位.md"), "# premise\n");
    await writeFile(join(root, "大纲", "卷纲_第1卷.md"), "# volume\n");
    await writeFile(join(root, "大纲", "细纲_第001章.md"), "# outline\n");
    await writeFile(join(root, "正文", "第001章_开局.md"), "# prose\n");
    await writeFile(join(root, "追踪", "逐章记录", "第001章.md"), "# record\n");
    return root;
  }

  it("dry-runs without touching disk, then applies and stays idempotent", async () => {
    const root = await legacyTree();
    const dry = spawnSync(process.execPath, [migrateScript, "--project", root], { encoding: "utf8" });
    assert.equal(dry.status, 0, dry.stderr);
    const plan = JSON.parse(dry.stdout);
    assert.ok(plan.renames.length >= 7);
    assert.ok(existsSync(join(root, "设定")), "dry run must not rename");
    assert.ok(plan.warnings.length === 0, JSON.stringify(plan.warnings));

    const applied = spawnSync(process.execPath, [migrateScript, "--project", root, "--apply"], { encoding: "utf8" });
    assert.equal(applied.status, 0, applied.stderr);
    for (const path of ["settings/premise.md", "outline/volume-01.md", "outline/chapter-001.md", "chapters/第001章_开局.md", "tracking/records/ch-001.md", ".story/work/ch-001"]) {
      assert.ok(existsSync(join(root, path)), "missing " + path);
    }
    const again = spawnSync(process.execPath, [migrateScript, "--project", root], { encoding: "utf8" });
    assert.equal(JSON.parse(again.stdout).renames.length, 0);
  });

  it("skips a symlinked layer instead of moving the physical target", async (t) => {
    const external = await temp("migrate-external-");
    await mkdir(join(external, "角色"), { recursive: true });
    await writeFile(join(external, "題材定位.md"), "# premise\n");
    const root = await temp("migrate-link-");
    try {
      await symlink(external, join(root, "設定"), "dir");
    } catch {
      t.skip("symlinks unavailable");
      return;
    }
    await mkdir(join(root, "大纲"));
    const result = spawnSync(process.execPath, [migrateScript, "--project", root], { encoding: "utf8" });
    const plan = JSON.parse(result.stdout);
    assert.ok(plan.warnings.some((warning) => warning.kind === "symlink-layer" && warning.path === "設定"));
    assert.ok(existsSync(join(root, "設定")));
    assert.ok(!plan.renames.some((rename) => rename.from.startsWith("設定/")));
  });
});
