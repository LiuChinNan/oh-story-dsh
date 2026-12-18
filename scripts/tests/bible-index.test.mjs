import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const index = require(`${scripts}/bible-index.js`);

describe("bible index", () => {
  it("parses frontmatter and keeps the body", () => {
    const parsed = index.parseFrontmatter("---\nname: 林晚\naliases: [a, b]\n---\nbody\n");
    assert.deepEqual(parsed.data, { name: "林晚", aliases: ["a", "b"] });
    assert.equal(parsed.body, "body\n");
  });

  it("normalizes strictly and loosely", () => {
    assert.equal(index.strictNorm("林 晚"), "林晚");
    assert.equal(index.looseNorm("林 晚 市"), "林晚");
  });

  it("serializes stably across key order", () => {
    assert.equal(index.stable({ b: 2, a: 1 }), index.stable({ a: 1, b: 2 }));
  });

  it("exports the index path", () => {
    for (const name of ["buildIndex", "writeIndex", "readEntries", "findDuplicates", "personalState"]) {
      assert.equal(typeof index[name], "function", name);
    }
  });
});
