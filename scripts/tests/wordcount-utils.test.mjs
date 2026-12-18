import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/shared/scripts");
const utils = require(`${scripts}/wordcount-utils.js`);

describe("wordcount utils", () => {
  it("normalizes newlines and counts visible characters", () => {
    assert.equal(utils.normalizeNewlines("a\r\nb"), "a\nb");
    assert.equal(utils.countVisibleChars("abc"), 3);
  });

  it("strips frontmatter and markup from the visible body", () => {
    assert.equal(utils.visibleBody("---\na: 1\n---\nhello"), "hello");
  });

  it("parses a target and derives the wordcount bands", () => {
    assert.equal(utils.parseTarget("1000"), 1000);
    assert.deepEqual(utils.computeWordcountBands(1000), {
      internal: { min: 880, max: 1120 },
      user: { min: 850, max: 1150 },
    });
  });
});
