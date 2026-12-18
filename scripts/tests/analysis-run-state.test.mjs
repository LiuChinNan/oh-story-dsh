import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-analyze/scripts");
const state = require(`${scripts}/analysis-run-state.js`);

describe("analysis run state", () => {
  it("keeps the error code, detail and author message", () => {
    const error = new state.RunError("BAD", "細節", "訊息");
    assert.ok(error instanceof Error);
    assert.equal(error.code, "BAD");
    assert.equal(error.detail, "細節");
    assert.equal(error.authorMessage, "訊息");
    assert.equal(error.message, "細節");
  });

  it("starts an empty run with no batches or stages", () => {
    assert.deepEqual(state.emptyState(), { batches: {}, stages: {} });
  });

  it("owns the managed-block markers", () => {
    assert.match(state.STATE_START, /runtime-state:start/u);
    assert.match(state.STATE_END, /runtime-state:end/u);
  });

  it("exports the read and write path", () => {
    for (const name of ["loadState", "renderState", "writeState", "readIndex"]) {
      assert.equal(typeof state[name], "function", name);
    }
  });
});
