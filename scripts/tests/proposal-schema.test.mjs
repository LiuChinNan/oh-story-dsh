import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const schema = require(`${scripts}/proposal-schema.js`);
const { ProposalError } = require(`${scripts}/support.js`);

describe("proposal schema", () => {
  it("projects a target kind to its document kind", () => {
    assert.equal(schema.documentKind("volume-outline"), "volume-outline");
    assert.equal(schema.documentKind("tracking.state"), "tracking-state");
  });

  it("derives the declared sections from the kind schema", () => {
    const character = schema.sectionsFor("character");
    assert.ok(character.includes("identity"));
    assert.ok(character.includes("review_id"));
    assert.ok(schema.sectionsFor("synopsis").includes("arc"));
  });

  it("follows allOf when the sections schema is composed", () => {
    const knowledge = schema.sectionsFor("tracking-knowledge");
    assert.ok(knowledge.includes("learned_from"), "belief field from allOf");
    assert.ok(knowledge.includes("fact_id"), "fact field from allOf");
    assert.ok(knowledge.includes("statement"), "tracking-only field declared directly");
  });

  it("passes a valid value and refuses an invalid one with ProposalError", () => {
    const doc = { type: "object", required: ["a"], properties: { a: { type: "string" } } };
    assert.doesNotThrow(() => schema.assertSchema(doc, { a: "x" }, "doc"));
    assert.throws(() => schema.assertSchema(doc, { a: 1 }, "doc"), (error) => error instanceof ProposalError && /a/u.test(error.message));
  });
});
