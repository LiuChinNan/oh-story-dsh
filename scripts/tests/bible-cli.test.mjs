import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import process from "node:process";
import { describe, it, mock } from "node:test";

const require = createRequire(import.meta.url);
const bible = require(resolve("packages/knowledge/oh-story/skills/story-bible/scripts/bible.js"));

describe("bible CLI dispatch", () => {
  it("returns 0 for help and 2 when no command is given", () => {
    mock.method(process.stdout, "write", () => true);
    mock.method(process.stderr, "write", () => true);
    try {
      assert.equal(bible.main(["--help"]), 0);
      assert.equal(bible.main([]), 2);
    } finally {
      mock.restoreAll();
    }
  });
});
