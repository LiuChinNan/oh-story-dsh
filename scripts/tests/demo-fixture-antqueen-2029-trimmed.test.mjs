import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

import { fixtureDir } from "./helpers/fixture-overlay.mjs";

/**
 * Guards for the antqueen-2029-trimmed overlay fixture.
 *
 * 這個具的契約（見其 README）：它是底册《蟻后的前夜》上的純疊加具，
 * 新增的只有來源書現行版的第 21–23 章正文與大綱兩層的追加列；
 * 主帳停在第 13 章，正文領先於主帳。這裡斷言的都是那個文件化的狀態：
 * 疊加能材料化、底册完好、三章新正文在場、主帳嚴檢查照過、
 * 大綱追加列能被 sequence_view 解析、book_lint 唯一 warning 就是裁掉的 14–20 章。
 * 不重跑底册自身的守門（那是 demo-fixture-antqueen.test.mjs 的職責）。
 */

const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));

const FIXTURE = "antqueen-2029-trimmed";
const STORY = join(import.meta.dirname, "..", "demo-fixtures", "story");
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");

const NEW_CHAPTERS = [
  "第021章_三指寬的妒嫉.md",
  "第022章_排演過的每一步.md",
  "第023章_汗不會那樣往下走.md",
];

const runJson = (args) => {
  const result = spawnSync(execPath, args, { encoding: "utf8" });
  assert.equal(result.status, 0, `${args[0]}: ${result.stderr}`);
  return JSON.parse(result.stdout);
};

describe("antqueen-2029-trimmed 疊加具", () => {
  it("manifest 以底册為 base 且不删除底册任何路徑", () => {
    const manifest = JSON.parse(readFileSync(join(STORY, FIXTURE, "overlay.json"), "utf8"));
    assert.equal(manifest.base, "蟻后的前夜");
    assert.deepEqual(manifest.remove, []);
  });

  it("材料化後底册十三章俱在，三章來源新正文在場且是現行標記形制", () => {
    const book = fixtureDir(FIXTURE);
    const prose = readdirSync(join(book, "chapters")).filter((name) => name.endsWith(".md"));
    for (let chapter = 1; chapter <= 13; chapter += 1) {
      const padded = String(chapter).padStart(3, "0");
      assert.ok(prose.some((name) => name.startsWith(`第${padded}章`)), `底册第${chapter}章`);
    }
    for (const file of NEW_CHAPTERS) {
      const path = join(book, "chapters", file);
      assert.ok(existsSync(path), `缺 ${file}`);
      const chapter = Number(file.slice(1, 4));
      const text = readFileSync(path, "utf8");
      assert.match(text, new RegExp(`^## 第${chapter}章 `), `${file} 的章標題`);
      // 來源現行版帶 <p id= point=> 段落標記與 x-tag，這是它與底册正文的區別，也是它的測試價值。
      assert.match(text, /<p id="p0*1" point="point1">/, `${file} 的段落標記形制`);
      assert.match(text, /<x-tag id="[a-f0-9]{16}" type="name" subtype="full_name">江戸冴子<\/x-tag>/, `${file} 的 x-tag 具名角色`);
    }
    assert.ok(!existsSync(join(book, ".story", "work")), ".story/work 不得進 fixture");
  });

  it("主帳停在第 13 章而正文到第 23 章：文檔化的『正文領先於主帳』狀態", () => {
    const book = fixtureDir(FIXTURE);
    const state = trackingCommit.loadState(book);
    assert.equal(state.last_committed_chapter, 13);
    assert.ok(state.wordcount_records["13"], "底账应有第 13 章字数记录");
    assert.equal(state.wordcount_records["21"], undefined, "第 21 章不得已有帳");
    const records = readdirSync(join(book, "tracking", "records")).filter((name) => name.endsWith(".md"));
    assert.equal(records.length, 13);
    for (const file of NEW_CHAPTERS) assert.ok(existsSync(join(book, "chapters", file)));
    assert.ok(state.last_committed_chapter < 21, "主帳必須落後於新增正文");
  });

  it("通過 strict 主帳嚴檢查（疊加不引入帳本漂移）", () => {
    const book = fixtureDir(FIXTURE);
    assert.doesNotThrow(() => trackingCommit.checkProject(book, { strict: true }));
  });

  it("大綱追加列能被 sequence_view 解析（21–23 章各解析出自己的場景列）", () => {
    const book = fixtureDir(FIXTURE);
    for (const chapter of [21, 22, 23]) {
      const view = runJson([join(SCRIPTS, "sequence_view.js"), "--book", book, "--chapter", String(chapter), "--json"]);
      assert.equal(view.schema, "sequence-view/v1");
      assert.equal(view.chapter, chapter);
      assert.equal(view.scenes.length, 1, `第${chapter}章應只有一列場景`);
      assert.equal(view.scenes[0].scene_id, `scene-${String(chapter).padStart(3, "0")}`);
      assert.deepEqual(view.unresolved, [], `第${chapter}章的視圖不得有未決引用`);
    }
  });

  it("book_lint --strict 零錯誤，唯一 warning 就是文件化的 N008（14–20 章斷號）", () => {
    const book = fixtureDir(FIXTURE);
    const lint = runJson([join(SCRIPTS, "book_lint.js"), "--project", book, "--strict", "--json"]);
    assert.equal(lint.summary.errors, 0);
    assert.equal(lint.findings.length, 1, "不得出現文件之外的 lint finding");
    const [finding] = lint.findings;
    assert.equal(finding.rule, "N008");
    assert.equal(finding.severity, "warning");
    assert.deepEqual(finding.evidence.missing, [14, 15, 16, 17, 18, 19, 20]);
  });
});
