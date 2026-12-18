import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/shared/scripts");
const record = require(`${scripts}/wordcount-record.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("wordcount record", () => {
  it("finds a chapter file by number", () => {
    const dir = mkdtempSync(join(tmpdir(), "wc-record-"));
    dirs.push(dir);
    const chapters = join(dir, "chapters");
    mkdirSync(chapters);
    const file = join(chapters, "第001章_開始.md");
    writeFileSync(file, "第一章內文。\n");
    assert.equal(record.findChapterFile(chapters, 1, { outline: false }), file);
  });

  it("slices one chapter out of a longer manuscript", () => {
    assert.equal(record.extractChapterSlice("前言\n## 第1章\n內文\n## 第2章\n二", 1), "## 第1章\n內文");
  });

  it("exports the record path", () => {
    for (const name of ["readProjectChapter", "readChapterOutline", "normalizeWordcountRecord", "wordcountRecordDrift", "validateCurrentWordcountRecord", "buildProjectWordcountRecord"]) {
      assert.equal(typeof record[name], "function", name);
    }
  });
});
