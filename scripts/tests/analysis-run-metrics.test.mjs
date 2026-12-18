import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-analyze/scripts");
const metrics = require(`${scripts}/analysis-run-metrics.js`);

describe("analysis run metrics", () => {
  it("rounds to one decimal and computes a median", () => {
    assert.equal(metrics.round1(1.234), 1.2);
    assert.equal(metrics.calcMedian([1, 2, 3]), 2);
    assert.equal(metrics.calcMedian([1, 2]), 1.5);
  });

  it("exports the prose-stats entry point", () => {
    for (const name of ["computeProseMetrics", "formatProseStatsMarkdown", "proseStatsCommand", "extractBodyParagraphs"]) {
      assert.equal(typeof metrics[name], "function", name);
    }
  });
});
