import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const model = require(`${scripts}/author-memory-model.js`);
const { AuthorMemoryError } = require(`${scripts}/author-memory-contract.js`);

describe("author memory model", () => {
  it("trims text and accepts only integers", () => {
    assert.equal(model.cleanText("  a  "), "a");
    assert.equal(model.asInt(3, "x"), 3);
    assert.throws(() => model.asInt("3", "x"), AuthorMemoryError);
  });

  it("answers the filesystem predicates", () => {
    assert.equal(model.isDir("."), true);
    assert.equal(model.isFile("package.json"), true);
  });

  it("exports validation and rendering", () => {
    for (const name of ["validateState", "renderViews", "normalizeItem", "renderProfile", "renderJournal"]) {
      assert.equal(typeof model[name], "function", name);
    }
  });
});
