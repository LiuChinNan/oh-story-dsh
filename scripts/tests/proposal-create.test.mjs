import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const create = require(`${scripts}/proposal-create.js`);

describe("proposal create", () => {
  it("carries the input schema and its version", () => {
    assert.equal(create.SCHEMA_VERSION, 2);
    assert.equal(create.INPUT_SCHEMA.$id, "oh-story/proposal-input/v1");
  });

  it("registers the opening nodes", () => {
    for (const node of ["opening.book-create", "opening.core", "opening.volume-outline"]) {
      assert.ok(node in create.NODES, node);
    }
  });

  it("exports create and reject", () => {
    assert.equal(typeof create.createProposal, "function");
    assert.equal(typeof create.rejectProposal, "function");
  });
});
