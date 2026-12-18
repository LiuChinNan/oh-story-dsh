import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-analyze/scripts");
const plan = require(`${scripts}/analysis-run-plan.js`);
const { RunError } = require(`${scripts}/analysis-run-state.js`);

describe("analysis run plan", () => {
  it("parses a single chapter and a window", () => {
    assert.deepEqual(plan.parseChapterWindow("3"), [3, 3]);
    assert.deepEqual(plan.parseChapterWindow("2-5"), [2, 5]);
    assert.equal(plan.parseChapterWindow(""), null);
  });

  it("refuses a reversed or malformed window", () => {
    for (const bad of ["5-2", "0", "x"]) {
      assert.throws(() => plan.parseChapterWindow(bad), (error) => error instanceof RunError && error.code === "invalid_chapter_window");
    }
  });

  it("chunks a range at the chapter cap", () => {
    assert.deepEqual(plan.chunkRange(1, 5, null), [[1, plan.MAX_CHAPTERS], [plan.MAX_CHAPTERS + 1, 5]]);
  });

  it("exports the plan entry point", () => {
    for (const name of ["planCommand", "cachePath", "completedBatch", "listBatchCaches"]) {
      assert.equal(typeof plan[name], "function", name);
    }
  });
});
