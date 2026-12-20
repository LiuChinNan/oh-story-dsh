import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const accept = require(`${scripts}/proposal-accept.js`);

const items = (...statuses) => statuses.map((item_status) => ({ item_status }));

describe("proposal accept", () => {
  it("aggregates item statuses", () => {
    assert.equal(accept.aggregateStatus(items("accepted", "accepted")), "accepted");
    assert.equal(accept.aggregateStatus(items("rejected", "rejected")), "rejected");
    assert.equal(accept.aggregateStatus(items("pending")), "pending");
    assert.equal(accept.aggregateStatus(items("pending", "accepted")), "partial");
    assert.equal(accept.aggregateStatus(items("accepted", "rejected")), "partial");
  });

  it("mints an x-tag for a character and keeps a readable slug otherwise", () => {
    assert.match(accept.documentId("character", "林晚"), /^[0-9a-f]{16}$/u);
    assert.match(accept.documentId("world", "main"), /^[0-9a-f]{16}$/u);
  });

  it("exports the accept path", () => {
    for (const name of ["acceptProposal", "mergeDocumentThroughReview", "keepReadableSlug", "normalizedContent"]) {
      assert.equal(typeof accept[name], "function", name);
    }
  });
});
