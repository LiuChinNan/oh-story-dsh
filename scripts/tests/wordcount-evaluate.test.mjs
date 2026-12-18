import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/shared/scripts");
const evaluate = require(`${scripts}/wordcount-evaluate.js`);

describe("wordcount evaluate", () => {
  it("measures the visible characters under the one metric", () => {
    const measured = evaluate.measureWordcount("abc");
    assert.equal(measured.schema, "story-wordcount-measurement/v1");
    assert.equal(measured.metric, "visible_chars_v1");
    assert.equal(measured.actual, 3);
  });

  it("judges a chapter against its target", () => {
    const result = evaluate.evaluateWordcount("abc", 100);
    assert.equal(result.schema, "story-wordcount-result/v1");
    assert.equal(result.target, 100);
    assert.equal(result.actual, 3);
    assert.equal(result.internal_band.status, "fail");
    assert.equal(result.user_band.status, "fail");
  });

  it("records a checkpoint with the remaining range", () => {
    const checkpoint = evaluate.checkpointWordcount("abc", 100);
    assert.equal(checkpoint.schema, "story-wordcount-checkpoint/v1");
    assert.deepEqual(checkpoint.remaining_user_range, { min: 82, max: 112 });
  });
});
