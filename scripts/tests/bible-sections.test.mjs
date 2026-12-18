import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const sections = require(`${scripts}/bible-sections.js`);

describe("bible sections", () => {
  it("maps a heading alias to its declared section", () => {
    assert.equal(sections.sectionKey("character", "外貌"), "appearance");
  });

  it("splits a Markdown body into sections and their text", () => {
    const parsed = sections.splitMarkdownSections("## A\ntext\n## B\nmore");
    assert.deepEqual(parsed.map((item) => [item.heading, item.lines]), [["A", ["text"]], ["B", ["more"]]]);
    assert.equal(sections.sectionText(parsed[0]), "text");
  });

  it("reads bullets and table rows", () => {
    assert.deepEqual(sections.bulletLines(["- a", "- b"]), ["a", "b"]);
    assert.deepEqual(sections.tableRows(["| a | b |", "|---|---|", "| 1 | 2 |"]), [["a", "b"], ["1", "2"]]);
  });

  it("looks a key up without inventing a value", () => {
    assert.equal(sections.lookup({ a: 1 }, "a"), 1);
    assert.equal(sections.lookup({ a: 1 }, "b"), null);
  });
});
