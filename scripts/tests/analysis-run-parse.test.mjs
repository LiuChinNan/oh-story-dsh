import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-analyze/scripts");
const parse = require(`${scripts}/analysis-run-parse.js`);
const { RunError } = require(`${scripts}/analysis-run-state.js`);

describe("analysis run parse", () => {
  it("parses a raw batch id and refuses a malformed one", () => {
    assert.deepEqual(parse.parseBatchId("RAW-1-3"), ["raw-original", 1, 3]);
    assert.throws(() => parse.parseBatchId("bad"), (error) => error instanceof RunError && error.code === "invalid_batch_id");
  });

  it("compares token strings by equality", () => {
    assert.equal(parse.tokensEqual("甲 乙", "甲 乙"), true);
    assert.equal(parse.tokensEqual("甲 乙", "乙 甲"), false);
  });

  it("exports the plan-facing helpers", () => {
    for (const name of ["parsePlotPoints", "parseModelOutput", "parseCache", "renderCache", "minPlotPoints", "maxPlotPoints"]) {
      assert.equal(typeof parse[name], "function", name);
    }
  });
});
