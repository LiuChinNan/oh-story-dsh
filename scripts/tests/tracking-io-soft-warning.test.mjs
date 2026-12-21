import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * `cleanText` lives in tracking-io, but the soft-warning channel lives in
 * tracking-model, which itself requires tracking-io. The warning branch was
 * reached only for over-long values, where it threw `addSoftWarning is not
 * defined` instead of recording the hint; a real chapter commit crashed on it.
 */
const require = createRequire(import.meta.url);
const io = require(resolve("packages/knowledge/oh-story/shared/scripts/tracking-io.js"));
const model = require(resolve("packages/knowledge/oh-story/shared/scripts/tracking-model.js"));

describe("tracking io", () => {
  it("records a soft warning instead of crashing when text exceeds its hint", () => {
    model.beginSoftWarnings();
    const long = "字".repeat(400);
    const cleaned = io.cleanText(long, "field", { maxBytes: 100 });
    assert.equal(cleaned, long);
    assert.equal(model.takeSoftWarnings().length, 1);
  });
});
