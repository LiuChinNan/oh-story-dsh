import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const utils = require(`${scripts}/bible-utils.js`);

describe("bible utils", () => {
  it("keeps UsageError a BibleError", () => {
    const usage = new utils.UsageError("用法");
    assert.ok(usage instanceof utils.BibleError);
    assert.ok(usage instanceof Error);
    assert.equal(usage.message, "用法");
  });

  it("unquotes one pair and splits aliases", () => {
    assert.equal(utils.unquote('"x"'), "x");
    assert.equal(utils.unquote("x"), "x");
    assert.deepEqual(utils.aliasList("a、b,c"), ["a", "b", "c"]);
  });

  it("tells a plain object from an array", () => {
    assert.equal(utils.isObject({}), true);
    assert.equal(utils.isObject([]), false);
  });
});
