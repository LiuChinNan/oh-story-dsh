import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import process from "node:process";
import { describe, it, mock } from "node:test";

const require = createRequire(import.meta.url);
const proposals = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));

describe("proposal CLI dispatch", () => {
  it("returns 0 for help, 2 for a missing option and 2 for an unknown command", () => {
    mock.method(process.stdout, "write", () => true);
    mock.method(process.stderr, "write", () => true);
    try {
      assert.equal(proposals.main(["--help"]), 0);
      assert.equal(proposals.main(["list"]), 2);
      assert.equal(proposals.main(["nope", "--book", "x"]), 2);
    } finally {
      mock.restoreAll();
    }
  });
});
