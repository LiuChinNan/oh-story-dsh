import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import process from "node:process";
import { describe, it, mock } from "node:test";

const require = createRequire(import.meta.url);
const lint = require(resolve("packages/knowledge/oh-story/shared/scripts/book_lint.js"));

describe("book-lint CLI dispatch", () => {
  it("returns 0 for help, 2 for a missing project and 2 for an unreadable project", () => {
    mock.method(process.stdout, "write", () => true);
    mock.method(process.stderr, "write", () => true);
    try {
      assert.equal(lint.main(["--help"]), 0);
      assert.equal(lint.main([]), 2);
      assert.equal(lint.main(["--project", "/tmp/does-not-exist"]), 2);
    } finally {
      mock.restoreAll();
    }
  });
});
