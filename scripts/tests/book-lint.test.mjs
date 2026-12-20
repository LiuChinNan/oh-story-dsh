import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const SCRIPT = join(scripts, "book_lint.js");
const TRACKING_COMMIT = join(scripts, "tracking_commit.js");

function run(book, args = []) {
  return spawnSync(execPath, [SCRIPT, "--project", book, ...args], { encoding: "utf8" });
}

function runJson(book, args = []) {
  const result = run(book, ["--json", ...args]);
  return { ...result, report: JSON.parse(result.stdout) };
}

function withBook(runFn) {
  const book = mkdtempSync(join(tmpdir(), "book-lint-"));
  try {
    runFn(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function writeJson(book, rel, value) {
  return write(book, rel, JSON.stringify(value, null, 2) + "\n");
}

function cleanBook(book) {
  write(book, "settings/premise.md", "# 題材定位\n\n一句話賣點。\n");
  write(book, "settings/characters/林晚.md", "---\nname: 林晚\n---\n\n# 林晚\n");
  write(book, "outline/volume-01.md", "# 卷綱\n\n| 項目 | 內容 |\n|---|---|\n| 章節範圍 | 第 1–10 章 |\n");
  write(book, "outline/chapter-001.md", "# 細綱（第 1 章）\n");
  write(book, "chapters/第001章_開端.md", "# 第 1 章\n\n正文。\n");
}

function rulesOf(report) {
  return report.findings.map((finding) => finding.rule);
}

describe("book-lint", () => {
  it("passes a clean book", () => withBook((book) => {
    cleanBook(book);
    const result = runJson(book);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(result.report.summary, { errors: 0, warnings: 0, allowed: 0, by_rule: {} });
  }));

  it("is idempotent", () => withBook((book) => {
    cleanBook(book);
    write(book, "chapters/第1章_壞名.md", "x\n");
    const first = runJson(book);
    const second = runJson(book);
    assert.deepEqual(first.report, second.report);
  }));

  it("N001 reports canonical and legacy directories together", () => withBook((book) => {
    cleanBook(book);
    mkdirSync(join(book, "設定"));
    assert.ok(rulesOf(runJson(book, ["--rules", "N001"]).report).includes("N001"));
  }));

  it("N002 reports a legacy-only directory and promotes it with --strict", () => withBook((book) => {
    cleanBook(book);
    write(book, "設定/premise.md", "# 題材\n");
    rmSync(join(book, "settings"), { recursive: true });
    const normal = runJson(book, ["--rules", "N002"]);
    assert.equal(normal.report.findings[0].severity, "warning");
    const strict = runJson(book, ["--rules", "N002", "--strict"]);
    assert.equal(strict.report.findings[0].severity, "error");
    assert.equal(strict.status, 1);
  }));

  it("N003 reports an unknown first-level directory", () => withBook((book) => {
    cleanBook(book);
    mkdirSync(join(book, "random"));
    assert.ok(rulesOf(runJson(book, ["--rules", "N003"]).report).includes("N003"));
  }));

  it("N004 reports one spec file under several language names", () => withBook((book) => {
    cleanBook(book);
    write(book, "settings/題材定位.md", "# 題材\n");
    assert.ok(rulesOf(runJson(book, ["--rules", "N004"]).report).includes("N004"));
  }));

  it("N005 reports a spec file that is not the write name", () => withBook((book) => {
    cleanBook(book);
    rmSync(join(book, "settings/premise.md"));
    write(book, "settings/題材定位.md", "# 題材\n");
    assert.ok(rulesOf(runJson(book, ["--rules", "N005"]).report).includes("N005"));
  }));

  it("N006 and N007 report bad and duplicate prose names", () => withBook((book) => {
    cleanBook(book);
    write(book, "chapters/第1章_壞名.md", "x\n");
    write(book, "chapters/第001章_重複.md", "x\n");
    const report = runJson(book, ["--rules", "N006,N007"]).report;
    assert.ok(rulesOf(report).includes("N006"));
    assert.ok(rulesOf(report).includes("N007"));
  }));

  it("N008 reports a chapter gap unless --allow-gap", () => withBook((book) => {
    cleanBook(book);
    write(book, "chapters/第003章_跳章.md", "x\n");
    assert.ok(rulesOf(runJson(book, ["--rules", "N008"]).report).includes("N008"));
    assert.ok(!rulesOf(runJson(book, ["--rules", "N008", "--allow-gap"]).report).includes("N008"));
  }));

  it("N009 reports non-canonical outline digits", () => withBook((book) => {
    cleanBook(book);
    write(book, "outline/volume-1.md", "# 卷綱\n");
    assert.ok(rulesOf(runJson(book, ["--rules", "N009"]).report).includes("N009"));
  }));

  it("N010 reports a non-canonical record name", () => withBook((book) => {
    cleanBook(book);
    write(book, "tracking/records/ch-1.md", "# 記錄\n");
    assert.ok(rulesOf(runJson(book, ["--rules", "N010"]).report).includes("N010"));
  }));

  it("N011 reports a symlink inside a managed directory", () => withBook((book) => {
    cleanBook(book);
    symlinkSync(join(book, "settings/premise.md"), join(book, "settings/linked.md"));
    assert.ok(rulesOf(runJson(book, ["--rules", "N011"]).report).includes("N011"));
  }));

  it("N012 reports a settings directory at the book root", () => withBook((book) => {
    cleanBook(book);
    mkdirSync(join(book, "illustrations"));
    assert.ok(rulesOf(runJson(book, ["--rules", "N012"]).report).includes("N012"));
  }));

  it("J001 reports missing and unknown root keys", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, "tracking/_tracking-state.json", { schema_version: 4, mystery: true });
    assert.ok(rulesOf(runJson(book, ["--rules", "J001"]).report).includes("J001"));
  }));

  it("J002 and J003 report context and position keys", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, "tracking/_tracking-state.json", {
      schema_version: 4, book_title: "書", last_committed_chapter: 0, imported_through_chapter: 0,
      state_revision: 0, characters: {}, foreshadow: {}, timeline: {},
      context: { position: { volume: "卷一", volume_start_chapter: 1, story_time: "日", scene: "場", extra: 1 }, extra: 1 },
    });
    const report = runJson(book, ["--rules", "J002,J003"]).report;
    assert.ok(rulesOf(report).includes("J002"));
    assert.ok(rulesOf(report).includes("J003"));
  }));

  it("J001 reports the legacy living-state collection keys", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, "tracking/_tracking-state.json", {
      schema_version: 4, book_title: "書", last_committed_chapter: 0, imported_through_chapter: 0,
      state_revision: 0, characters: [], foreshadow: {}, timeline: {},
      context: { position: { volume: "卷一", volume_start_chapter: 1, story_time: "日", scene: "場" }, long_term_constraints: [], active_character_names: [], continuity_risks: [] },
    });
    assert.ok(rulesOf(runJson(book, ["--rules", "J001"]).report).includes("J001"));
  }));

  it("J001 accepts the trigger_position the commit writer records", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, "tracking/_tracking-state.json", {
      schema_version: 4, book_title: "測試書", last_committed_chapter: 0, imported_through_chapter: 0, state_revision: 0,
      context: {
        position: { volume: "卷一", volume_start_chapter: 1, story_time: "第一天", scene: "書房" },
        long_term_constraints: [], active_character_names: [], continuity_risks: [],
      },
      trigger_position: { chapter: 0, ordinal: 0 },
    });
    assert.deepEqual(rulesOf(runJson(book, ["--rules", "J001"]).report), []);
  }));

  it("J005 reports an invalid config enum", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, ".story/config.json", { layout: "zh-CN" });
    assert.ok(rulesOf(runJson(book, ["--rules", "J005"]).report).includes("J005"));
  }));

  it("J005 accepts a known spec_language without crashing", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, ".story/config.json", { spec_language: "zh-TW", spec_file_names: "en" });
    assert.deepEqual(rulesOf(runJson(book, ["--rules", "J005"]).report), []);
  }));

  it("J006 delegates personal states to story-sim", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, "tracking/personal/hero.json", { not: "a state" });
    assert.ok(rulesOf(runJson(book, ["--rules", "J006"]).report).includes("J006"));
  }));

  it("J007 passes when views match and fails when they drift", () => withBook((book) => {
    cleanBook(book);
    writeJson(book, "init.json", {
      schema_version: 1, book_title: "測試書", last_chapter: 0,
      context: {
        position: { volume: "第一卷", volume_start_chapter: 1, story_time: "第一天", scene: "開場" },
        long_term_constraints: [], active_character_names: [], continuity_risks: [],
        recent_chapters: [], next_chapter_commitments: [],
      },
    });
    const init = spawnSync(execPath, [TRACKING_COMMIT, "init", "--project", book, "--input", join(book, "init.json")], { encoding: "utf8" });
    assert.equal(init.status, 0, init.stdout + init.stderr);
    assert.ok(!rulesOf(runJson(book, ["--rules", "J007"]).report).includes("J007"));
    write(book, "tracking/context.md", readFileSync(join(book, "tracking/context.md"), "utf8") + "\n手改\n");
    assert.ok(rulesOf(runJson(book, ["--rules", "J007"]).report).includes("J007"));
  }));

  it("F001-F004 check frontmatter", () => withBook((book) => {
    cleanBook(book);
    write(book, "settings/characters/甲.md", "---\nalias: 甲\nage: 老\nalias: 甲二\n---\n");
    const report = runJson(book, ["--rules", "F001,F002,F003,F004"]).report;
    assert.ok(rulesOf(report).includes("F001"));
    assert.ok(rulesOf(report).includes("F002"));
    assert.ok(rulesOf(report).includes("F003"));
    assert.ok(rulesOf(report).includes("F004"));
  }));

  it("X001-X006 report cross-file problems", () => withBook((book) => {
    cleanBook(book);
    write(book, "outline/volume-02.md", "# 卷綱\n\n| 章節範圍 | 第 5–12 章 |\n");
    write(book, "outline/chapter-011.md", "# 細綱\n");
    write(book, "outline/chapter-011-013.md", "# 細綱\n");
    write(book, "chapters/第002章_無綱.md", "x\n");
    write(book, "tracking/records/ch-009.md", "# 記錄\n");
    writeJson(book, "tracking/_tracking-state.json", {
      schema_version: 4, book_title: "書", last_committed_chapter: 9, imported_through_chapter: 0,
      state_revision: 0, characters: {}, foreshadow: {}, timeline: {},
      context: { position: { volume: "卷一", volume_start_chapter: 1, story_time: "日", scene: "場" }, long_term_constraints: [], active_character_names: [], continuity_risks: [] },
    });
    const report = runJson(book, ["--rules", "X001,X002,X003,X004,X005,X006"]).report;
    const rules = rulesOf(report);
    for (const rule of ["X001", "X002", "X003", "X004", "X005", "X006"]) assert.ok(rules.includes(rule), rule);
  }));

  it("M001 reports novel-studio artifacts", () => withBook((book) => {
    cleanBook(book);
    mkdirSync(join(book, "bible"));
    assert.ok(rulesOf(runJson(book, ["--rules", "M001"]).report).includes("M001"));
  }));

  it("writes a baseline and only reports new findings with --diff", () => withBook((book) => {
    cleanBook(book);
    write(book, "chapters/第1章_壞名.md", "x\n");
    const baseline = join(book, "baseline.json");
    assert.equal(run(book, ["--baseline", baseline]).status, 1);
    assert.equal(run(book, ["--diff", baseline]).status, 0);
    write(book, "chapters/第2章_壞名.md", "x\n");
    const diff = run(book, ["--diff", baseline]);
    assert.equal(diff.status, 1);
    assert.ok(diff.stdout.includes("N006"));
  }));

  it("--allow demotes a known rule with a reason", () => withBook((book) => {
    cleanBook(book);
    write(book, "chapters/第2章_壞名.md", "x\n");
    const result = runJson(book, ["--allow", "N006:舊稿待改名"]);
    assert.equal(result.status, 0);
    assert.equal(result.report.summary.allowed, 1);
    assert.equal(result.report.findings.find((finding) => finding.rule === "N006").reason, "舊稿待改名");
  }));

  it("rejects unknown rules and flags with exit 2", () => withBook((book) => {
    cleanBook(book);
    assert.equal(run(book, ["--rules", "Z999"]).status, 2);
    assert.equal(run(book, ["--nope"]).status, 2);
    assert.equal(spawnSync(execPath, [SCRIPT], { encoding: "utf8" }).status, 2);
  }));
});
