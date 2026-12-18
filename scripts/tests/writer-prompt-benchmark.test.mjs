import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const benchmark = require(`${scripts}/writer-prompt-benchmark.js`);

describe("writer prompt benchmark", () => {
  it("extracts the body of a matching Markdown section", () => {
    const text = "# T\n\n## A\ntext\n## B\nmore";
    assert.equal(benchmark.extractMarkdownSection(text, /^A$/u), "text");
    assert.equal(benchmark.extractMarkdownSection(text, /^missing$/u), "");
  });

  it("scores overlap and treats empty input as zero", () => {
    assert.ok(benchmark.scoreOverlap("abc sword fight", "sword") > 0);
    assert.equal(benchmark.scoreOverlap("", "sword"), 0);
    assert.equal(benchmark.scoreOverlap("abc", ""), 0);
  });

  it("exports the discovery path the builder uses", () => {
    for (const name of ["benchmarkSearchRoots", "findPrimaryBenchmarkDir", "findBenchmarkStyleFile", "premisePath", "bookLayout"]) {
      assert.equal(typeof benchmark[name], "function", name);
    }
  });
});
