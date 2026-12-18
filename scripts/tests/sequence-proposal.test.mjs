import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { withFixtureBook } from "./helpers/book-fixtures.mjs";

const SEQUENCE_VIEW = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/sequence_view.js");
const PROPOSAL = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");

function run(script, args) {
  const result = spawnSync(execPath, [script, ...args], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function proposalInput(book, chapter) {
  const text = run(SEQUENCE_VIEW, ["--book", book, "--chapter", String(chapter), "--proposal"]);
  return text.trim() ? JSON.parse(text) : null;
}

describe("scene gaps as proposal findings", () => {
  it("creates a sequence finding and stops proposing it after reject", () => withFixtureBook("trick-narrative-demo", (book) => {
    const input = proposalInput(book, 2);
    assert.equal(input.node, "volume.sequence-plan");
    assert.equal(input.items.length, 1);
    assert.equal(input.items[0].target, "sequence:002");
    assert.equal(input.items[0].item_type, "finding");

    const file = join(book, "proposal-input.json");
    writeFileSync(file, JSON.stringify(input));
    const id = run(PROPOSAL, ["create", "--book", book, "--input", file]).trim();
    assert.match(id, /^prop-/);
    run(PROPOSAL, ["reject", "--book", book, "--id", id, "--reason", "故意的詭計"]);
    assert.equal(proposalInput(book, 2), null);
  }));

  it("keeps proposing a different chapter and stops after accept", () => withFixtureBook("trick-narrative-demo", (book) => {
    const input = proposalInput(book, 1);
    assert.equal(input.items.length, 1);
    assert.equal(input.items[0].target, "sequence:001");
    const file = join(book, "proposal-input.json");
    writeFileSync(file, JSON.stringify(input));
    const id = run(PROPOSAL, ["create", "--book", book, "--input", file]).trim();
    run(PROPOSAL, ["accept", "--book", book, "--id", id, "--all"]);
    assert.equal(proposalInput(book, 1), null);
    assert.equal(proposalInput(book, 2).items.length, 1);
  }));
});
