import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The tracking_commit modules share one constants/error surface. This pins the
 * boundary so a later split cannot silently drop a name the main script uses.
 */

const require = createRequire(import.meta.url);
const shared = resolve("packages/knowledge/oh-story/shared/scripts");
const utils = require(`${shared}/tracking-commit-utils.js`);

describe("tracking commit utils", () => {
  it("keeps TrackingError an Error with its own name", () => {
    const error = new utils.TrackingError("壞了");
    assert.ok(error instanceof Error);
    assert.equal(error.name, "TrackingError");
    assert.equal(error.message, "壞了");
  });

  it("exports the contract constants the views and state share", () => {
    assert.equal(utils.INPUT_SCHEMA_VERSION, 1);
    assert.equal(utils.TRACKING_SCHEMA_VERSION, 4);
    assert.equal(utils.VIEW_HARD_CAP_BYTES, 65536);
    assert.equal(utils.CONTEXT_HEADINGS, undefined, "Markdown context view is retired");
    assert.ok(Array.isArray(utils.REVEAL_STATUSES) && utils.REVEAL_STATUSES.length > 0);
  });

  it("has no undefined export", () => {
    for (const [name, value] of Object.entries(utils)) assert.notEqual(value, undefined, name);
  });
});
