import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { isAbsolute, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const stores = require(`${scripts}/author-memory-stores.js`);

describe("author memory stores", () => {
  it("compares directories after normalizing the trailing separator", () => {
    assert.equal(stores.sameDirectory("/a/b", "/a/b/"), true);
    assert.equal(stores.sameDirectory("/a/b", "/a/c"), false);
  });

  it("starts an empty store at the current schema", () => {
    assert.deepEqual(stores.emptyState(), {
      schema_version: 1,
      state_revision: 0,
      next_item_number: 1,
      items: {},
      journal: [],
      applied_transactions: {},
    });
  });

  it("resolves a missing path to an absolute one", () => {
    const resolved = stores.realOrResolve("/tmp/does-not-exist");
    assert.equal(isAbsolute(resolved), true);
    assert.equal(resolved, "/tmp/does-not-exist");
  });

  it("exports the store entry points", () => {
    for (const name of ["Store", "projectStore", "bookStore", "resolveTargetStore", "authorMemoryRoot"]) {
      assert.equal(typeof stores[name], "function", name);
    }
  });
});
