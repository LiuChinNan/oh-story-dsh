import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const adopt = require(`${scripts}/proposal-adopt.js`);
const { ProposalError } = require(`${scripts}/support.js`);

describe("proposal adopt", () => {
  it("counts prose paragraphs", () => {
    assert.equal(adopt.countProseParagraphs("a\n\nb\n\nc"), 3);
    assert.equal(adopt.countProseParagraphs(""), 0);
  });

  it("names the adopt journal under the book's work tree", () => {
    assert.equal(adopt.adoptJournalPath("/tmp/book", "p1"), "/tmp/book/.story/work/adopt/p1.json");
  });

  it("refuses an unsupported tracking patch key", () => {
    assert.throws(() => adopt.mergeTrackingPatch({ character_changes: [] }, { context: {} }), ProposalError);
  });

  it("exports the adopt entry point", () => {
    for (const name of ["adoptProposal", "planAdoptable", "readAdoptJournal", "writeAdoptJournal"]) {
      assert.equal(typeof adopt[name], "function", name);
    }
  });
});
