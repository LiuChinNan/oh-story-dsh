import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const ledger = require(`${scripts}/proposal-ledger.js`);

describe("proposal ledger", () => {
  it("hashes text and key-order-independent content", () => {
    assert.equal(ledger.md5("abc"), "900150983cd24fb0d6963f7d28e17f72");
    assert.equal(ledger.contentHash({ a: 1, b: 2 }), ledger.contentHash({ b: 2, a: 1 }));
  });

  it("mints a unique proposal id", () => {
    const first = ledger.newProposalId();
    const second = ledger.newProposalId();
    assert.match(first, /^prop-[a-z0-9]+-[a-z0-9]+$/u);
    assert.notEqual(first, second);
  });

  it("places the ledger under the book's .story tree", () => {
    assert.equal(ledger.proposalsRoot("/tmp/x"), "/tmp/x/.story/proposals");
    assert.equal(ledger.proposalDir("/tmp/x", "pending"), "/tmp/x/.story/proposals/pending");
  });

  it("caps an excerpt at the requested limit", () => {
    assert.equal(ledger.excerptOf("abcdefghij", 5), "abcde");
  });

  it("exports the read and write path", () => {
    for (const name of ["findProposal", "listProposals", "writeProposal", "rejectedMemory"]) {
      assert.equal(typeof ledger[name], "function", name);
    }
  });
});
