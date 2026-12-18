import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const memory = require(`${scripts}/writer-prompt-memory.js`);
const { premisePath } = require(`${scripts}/writer-prompt-benchmark.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function bookWithPremise(text) {
  const book = mkdtempSync(join(tmpdir(), "writer-memory-"));
  dirs.push(book);
  const file = premisePath(book);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  return book;
}

describe("writer prompt memory", () => {
  it("returns the author-decided block and no cut when it fits", () => {
    const book = bookWithPremise("## 作者已定\n- 短\n\n## 其他\n忽略\n");
    assert.deepEqual(memory.authorDecided(book), { decided: "- 短", cut: false });
  });

  it("reports a cut when the block exceeds its budget", () => {
    const long = "- " + "字".repeat(700);
    const book = bookWithPremise("## 作者已定\n" + long + "\n");
    const result = memory.authorDecided(book);
    assert.equal(result.cut, true);
    assert.equal(result.decided, "");
  });

  it("collects genre labels in order without duplicates", () => {
    const book = bookWithPremise("题材：校园\n题材：校园\n流派：悬疑\n");
    assert.equal(memory.genreLine(book), "悬疑 / 校园");
  });
});
