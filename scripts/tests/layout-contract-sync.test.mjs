import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, it } from "node:test";
/* global process */

/**
 * The DSH plugin's story families are generated from the shared layout.js. If
 * someone edits either side by hand the generated module drifts, and the
 * workbench silently stops recognizing a directory. This runs the generator's
 * own check so drift fails here instead of in a user's book.
 */

describe("layout contract stays generated", () => {
  it("has no drift between layout.js and creative-paths.contract.generated.ts", () => {
    const result = spawnSync(process.execPath, [resolve("scripts/sync-layout-contract.mjs"), "--check"], {
      encoding: "utf8"
    });
    assert.equal(result.status, 0, result.stderr);
  });
});
