import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const routing = require(`${scripts}/author-memory-routing.js`);

describe("author memory routing", () => {
  it("routes an item id by its store prefix", () => {
    assert.equal(routing.idStore("AP-0001"), "project");
    assert.equal(routing.idStore("BP-0002"), "book");
  });

  it("labels each store", () => {
    assert.equal(routing.storeKindLabel("project"), "项目级（AP）");
    assert.equal(routing.storeKindLabel("book"), "书级（BP）");
  });

  it("exports the scope and transaction routes", () => {
    for (const name of ["scopeStoreKind", "operationStoreKind", "transactionStoreKind"]) {
      assert.equal(typeof routing[name], "function", name);
    }
  });
});
