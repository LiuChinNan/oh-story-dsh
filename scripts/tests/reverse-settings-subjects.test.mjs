import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const reverse = require(join(scripts, "reverse-settings.js"));
const SCRIPT = join(scripts, "reverse-settings.js");

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function writeJson(book, rel, value) {
  return write(book, rel, JSON.stringify(value, null, 2) + "\n");
}

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "reverse-settings-subjects-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

/**
 * 一卷正文同時點名派系『演劇社』與世界觀主題『校園』；checkpoint 的
 * factions／world 帶這些 id，settings 目錄另帶只有 .md 條目的名字，
 * 用以驗證兩邊取並集。單字名稱（乙／丙／丁）一律跳過。
 */
function seedBook(book) {
  write(book, "chapters/ch-001.md", "白山実咲留在校園，先幫話劇社搬道具，再跟演劇社排第二幕；河川邊的舊事沒人提。\n");
  write(book, "settings/characters/白山実咲.md", "# 白山実咲\n");
  write(book, "settings/factions/話劇社.md", "# 話劇社\n");
  write(book, "settings/world/河川.md", "# 河川\n");
  writeJson(book, "tracking/_tracking-state.json", {
    characters: { 乙: {}, 白山実咲: {} },
    factions: { 丙: {}, 演劇社: { stance: ["對學生會：觀望"] } },
    world: { 丁: {}, 校園: { facts: [] } },
    foreshadow: {},
    timeline: {},
  });
}

describe("reverse-settings plan reads faction and world living state", () => {
  it("lists faction and world targets from checkpoint maps and settings dirs", () => withBook((book) => {
    seedBook(book);

    const result = reverse.plan(book);

    const faction = result.targets.find((item) => item.kind === "faction" && item.name === "演劇社");
    assert.ok(faction, "checkpoint 的 factions id 在正文出現時必須列為目標");
    assert.equal(faction.target, "settings/factions/演劇社.json");
    assert.deepEqual(faction.chapters, [1]);
    const world = result.targets.find((item) => item.kind === "world" && item.name === "校園");
    assert.ok(world, "checkpoint 的 world 主題在正文出現時必須列為目標");
    assert.equal(world.target, "settings/world/校園.json");
    assert.deepEqual(world.chapters, [1]);

    // settings 目錄的 .md 條目與 checkpoint 取並集。
    assert.ok(result.targets.some((item) => item.kind === "faction" && item.name === "話劇社"));
    assert.ok(result.targets.some((item) => item.kind === "world" && item.name === "河川"));

    // 既有角色目標不受影響；單字名稱照樣跳過。
    assert.ok(result.targets.some((item) => item.kind === "character" && item.name === "白山実咲"));
    for (const short of ["乙", "丙", "丁"]) {
      assert.ok(!result.targets.some((item) => item.name === short), short + " 必須被跳過");
    }

    assert.deepEqual(result.counts, { character: 1, faction: 2, term: 0, tracking: 0, world: 2 });

    // plan 只讀不寫。
    assert.equal(require("node:fs").existsSync(join(book, ".story")), false);
  }));

  it("the CLI plan prints the extended summary line with faction and world", () => withBook((book) => {
    seedBook(book);

    const json = spawnSync(execPath, [SCRIPT, "plan", "--book", book, "--json"], { encoding: "utf8" });
    assert.equal(json.status, 0, json.stderr);
    const parsed = JSON.parse(json.stdout);
    assert.equal(parsed.counts.faction, 2);
    assert.equal(parsed.counts.world, 2);

    const text = spawnSync(execPath, [SCRIPT, "plan", "--book", book], { encoding: "utf8" });
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /合計：角色 1、派閥 2、世界觀 2、名詞 0、追蹤 0/);
    assert.ok(readFileSync(join(book, "chapters", "ch-001.md"), "utf8").includes("演劇社"));
  }));
});
