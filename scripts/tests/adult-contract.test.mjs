import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const adult = require(join(resolve("packages/knowledge/oh-story/skills/story-bible/scripts"), "adult.js"));

describe("adult gate", () => {
  it("normalizes every historical shape to one gating field", () => {
    assert.deepEqual(adult.adultGate({ adult_only: true }), { adult_only: true });
    assert.deepEqual(adult.adultGate({ gate: { adult_only: true } }), { adult_only: true });
    assert.deepEqual(adult.adultGate({ all_actors_adult: true }), { adult_only: true });
    assert.equal(adult.adultGate(undefined), undefined);
    assert.equal(adult.adultGate("nope"), undefined);
  });
});

describe("adult age findings", () => {
  it("uses the personal age first", () => {
    assert.equal(adult.adultAgeFindings(30, 20).currentAge, 20);
    assert.equal(adult.adultAgeFindings(30, undefined).currentAge, 30);
    assert.equal(adult.adultAgeFindings(undefined, undefined).currentAge, null);
  });

  it("allows a time skip but not going backwards", () => {
    assert.deepEqual(adult.adultAgeFindings(10, 18).findings, []);
    assert.equal(adult.adultAgeFindings(20, 10).findings[0].rule, "adult-age-mismatch");
  });

  it("blocks a current age under 18", () => {
    assert.equal(adult.adultAgeFindings(17, undefined).findings[0].rule, "adult-minor");
    assert.ok(adult.adultAgeFindings(30, 17).findings.some((item) => item.rule === "adult-minor"));
    assert.equal(adult.adultAgeFindings(undefined, undefined).findings[0].rule, "adult-minor");
    assert.deepEqual(adult.adultAgeFindings(18, 18).findings, []);
  });
});

describe("adult fact address", () => {
  it("builds one address per entry and rejects empty parts", () => {
    assert.equal(adult.factAddress("sensitivity", "0123456789abcdef", "neck"), "sensitivity:0123456789abcdef/neck");
    assert.equal(adult.factAddress("cue", "0123456789abcdef", "c1"), "cue:0123456789abcdef/c1");
    assert.equal(adult.factAddress("sensitivity", "aya", "neck"), undefined);
    assert.equal(adult.factAddress("Sensitivity", "0123456789abcdef", "neck"), undefined);
    assert.equal(adult.factAddress("cue", "0123456789abcdef", ""), undefined);
  });
});
