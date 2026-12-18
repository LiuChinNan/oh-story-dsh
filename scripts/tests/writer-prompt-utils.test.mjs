import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const utils = require(`${scripts}/writer-prompt-utils.js`);

describe("writer prompt utils", () => {
  it("drops HTML comments and keeps the surrounding text", () => {
    assert.equal(utils.stripHtmlComments("a<!-- hidden -->b"), "ab");
  });

  it("treats whitespace as not substantive", () => {
    assert.equal(utils.substantive("  "), false);
    assert.equal(utils.substantive(" x "), true);
  });

  it("truncates to the requested length with an ellipsis", () => {
    assert.equal(utils.truncateChars("abcdef", 3), "ab…");
    assert.equal(utils.truncateChars("ab", 3), "ab");
  });

  it("escapes a regular expression and splits bullet lines", () => {
    assert.equal(utils.escapeRegExp("a.b"), "a\\.b");
    assert.deepEqual(utils.cleanBulletLines("- a\n• b\nc"), ["- a", "• b", "c"]);
  });
});
