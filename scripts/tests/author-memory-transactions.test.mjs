import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const transactions = require(`${scripts}/author-memory-transactions.js`);

describe("author memory transactions", () => {
  it("keeps the stronger level", () => {
    assert.equal(transactions.bestLevel("low", "high"), "high");
    assert.equal(transactions.bestLevel("medium", "low"), "medium");
    assert.equal(transactions.bestLevel("high", "high"), "high");
  });

  it("exports the write path", () => {
    for (const name of ["normalizeTransaction", "applyTransaction", "sealTransaction", "transactionDigest"]) {
      assert.equal(typeof transactions[name], "function", name);
    }
  });
});
