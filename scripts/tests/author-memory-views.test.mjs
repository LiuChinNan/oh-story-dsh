import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const views = require(`${scripts}/author-memory-views.js`);

const empty = { items: {} };

describe("author memory views", () => {
  it("fits an empty item list into an ok query envelope", () => {
    const { result, omittedIds } = views.fitItems([], 0);
    assert.equal(result.ok, true);
    assert.equal(result.revision, 0);
    assert.deepEqual(result.items, []);
    assert.deepEqual(omittedIds, []);
  });

  it("merges empty stores without budget warnings", () => {
    const { result } = views.mergedQuery(empty, empty, ["prose_style"], null);
    assert.equal(result.ok, true);
    assert.deepEqual(result.items, []);
    assert.deepEqual(views.queryBudgetWarnings(empty, empty), []);
  });

  it("exports the query surface", () => {
    for (const name of ["buildQueryResult", "compareQueryItems", "renderLine", "worstCaseItems"]) {
      assert.equal(typeof views[name], "function", name);
    }
  });
});
