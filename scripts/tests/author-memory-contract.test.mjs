import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const contract = require(`${scripts}/author-memory-contract.js`);

describe("author memory contract", () => {
  it("keeps AuthorMemoryError an Error with its own name", () => {
    const error = new contract.AuthorMemoryError("壞了");
    assert.ok(error instanceof Error);
    assert.equal(error.name, "AuthorMemoryError");
    assert.equal(error.message, "壞了");
  });

  it("exports the shared vocabulary", () => {
    assert.equal(contract.STATE_SCHEMA_VERSION, 1);
    assert.equal(contract.VIEW_HARD_CAP_BYTES, 65536);
    assert.ok(contract.KINDS.includes("prose_style"));
    assert.deepEqual(contract.STORE_PREFIX, { project: "AP", book: "BP" });
  });

  it("has no undefined export", () => {
    for (const [name, value] of Object.entries(contract)) assert.notEqual(value, undefined, name);
  });
});
