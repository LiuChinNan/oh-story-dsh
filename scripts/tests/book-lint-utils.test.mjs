import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/shared/scripts");
const utils = require(`${scripts}/book-lint-utils.js`);

describe("book lint utils", () => {
  it("pads a chapter number to three digits", () => {
    assert.equal(utils.pad3(7), "007");
    assert.equal(utils.pad3(120), "120");
  });

  it("infers and matches simple value types", () => {
    assert.equal(utils.valueType("18"), "integer");
    assert.equal(utils.valueType("true"), "boolean");
    assert.equal(utils.matchesType("18", "integer"), true);
    assert.equal(utils.matchesType("x", "integer"), false);
  });

  it("converts a glob to a regular expression", () => {
    assert.equal(utils.globToRegExp("*.md").test("a.md"), true);
    assert.equal(utils.globToRegExp("*.md").test("a.json"), false);
  });

  it("reads frontmatter pairs and reports duplicates", () => {
    assert.deepEqual(utils.parseFrontmatter("---\na: 1\na: 2\n---\nbody"), {
      present: true,
      pairs: [{ key: "a", value: "1" }, { key: "a", value: "2" }],
      duplicates: ["a"],
    });
    assert.deepEqual(utils.parseFrontmatter("body"), { present: false, pairs: [], duplicates: [] });
  });
});
