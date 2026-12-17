import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The proposal slice of the antqueen demo fixture: a partial Proposal and its Candidate.
 * A rejected item is memory, not a trash can, so its original content and reason must
 * survive. The candidate is the content body the ledger may later accept.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-proposal");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const dataOf = (file) =>
  JSON.parse(
    readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", file), "utf8")
  );
const proposalSchema = dataOf("proposal.schema.json");
const candidateSchema = dataOf("candidate.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };

const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", refs);

describe("demo fixture: the trimmed proposal ledger", () => {
  it("validates the proposal and the candidate", () => {
    assert.deepEqual(validate(proposalSchema, read(".story/proposals/pending/prop-008-1a2b.json")), []);
    assert.deepEqual(validate(candidateSchema, read(".story/candidates/chapter-008/cand-corridor-pickup.json")), []);
  });

  it("keeps a rejected item's content and reason", () => {
    const proposal = read(".story/proposals/pending/prop-008-1a2b.json");
    const rejected = proposal.items.filter((item) => item.item_status === "rejected");
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].rejection.reason, "走廊撿紙袋的節拍與前一章重複");
    assert.ok(rejected[0].after && typeof rejected[0].after === "object");
    assert.equal(proposal.proposal_status, "partial");
  });

  it("keeps one id and one status per item", () => {
    const proposal = read(".story/proposals/pending/prop-008-1a2b.json");
    const ids = proposal.items.map((item) => item.item_id);
    assert.equal(new Set(ids).size, ids.length);
    for (const item of proposal.items) {
      assert.ok(["accepted", "rejected", "pending"].includes(item.item_status), item.item_id);
      assert.equal(item.rejection === null, item.item_status !== "rejected", item.item_id);
    }
  });
});
