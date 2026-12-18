import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const genre = require(`${scripts}/writer-prompt-genre.js`);

describe("writer prompt genre", () => {
  it("removes a leading YAML frontmatter block and leaves plain text alone", () => {
    assert.equal(genre.stripLeadingYamlFrontmatter("---\na: b\n---\nbody"), "body");
    assert.equal(genre.stripLeadingYamlFrontmatter("body"), "body");
  });

  it("exports the prose-slice path", () => {
    for (const name of ["sliceGenrePack", "collectProseSlices", "extractProseSlices", "extractGenreProseTechniques"]) {
      assert.equal(typeof genre[name], "function", name);
    }
  });
});
