import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require("../../packages/knowledge/oh-story/shared/scripts/json-schema.js");

const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const PROPOSAL = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");

function load(dir, name) {
  return JSON.parse(readFileSync(join(dir, name), "utf8"));
}

const CORE = load(SHARED, "core.schema.json");
const KNOWLEDGE = load(SHARED, "knowledge.schema.json");
const TRACKING_KNOWLEDGE = load(PROPOSAL, "tracking-knowledge.schema.json");
const TRACKING_FACT = load(PROPOSAL, "tracking-fact.schema.json");
const REFS = {
  "oh-story/core/v1": CORE,
  "oh-story/knowledge/v1": KNOWLEDGE
};

// knowledge.schema.json 的 $defs 用帶域名的名稱（L002：`<Scope>.<Local>`），
// 這裡照契約實際名稱呼叫，不在 schema 端加不帶域名的別名。
function check(name, value, refs = REFS) {
  const schema = { $ref: "#/$defs/" + name, $defs: KNOWLEDGE.$defs };
  return jsonSchema.validate(schema, value, schema, "$", refs);
}

function tracking(value) {
  return jsonSchema.validate(TRACKING_KNOWLEDGE, value, TRACKING_KNOWLEDGE, "$", REFS);
}

function fact(value) {
  return jsonSchema.validate(TRACKING_FACT, value, TRACKING_FACT, "$", REFS);
}

function factDocument(sections) {
  return { schema_version: 1, kind: "tracking-fact", id: sections.fact_id ?? "F001", sections };
}

function knowledgeDocument(sections) {
  return { schema_version: 1, kind: "tracking-knowledge", id: "K001", sections };
}

describe("knowledge/v1 Knowledge.Fact", () => {
  it("accepts a minimal fact", () => {
    assert.deepEqual(check("Knowledge.Fact", { fact_id: "F1", statement: "城門在夜裡關閉", truth: "true" }), []);
  });

  it("accepts an open-ended fact with a chapter time and secret flag", () => {
    assert.deepEqual(check("Knowledge.Fact", {
      fact_id: "F2",
      statement: "王弟其實還活著",
      truth: "false",
      established_at: { chapter: 3, story_time: "第三天" },
      secret: true
    }), []);
  });

  it("rejects a truth outside true, false and unknown", () => {
    const errors = check("Knowledge.Fact", { fact_id: "F1", statement: "x", truth: "maybe" });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /truth/);
  });

  it("rejects a fact without a statement", () => {
    const errors = check("Knowledge.Fact", { fact_id: "F1", truth: "true" });
    assert.ok(errors.some((error) => /缺少必填 statement/.test(error)));
  });

  it("rejects an unknown property", () => {
    const errors = check("Knowledge.Fact", { fact_id: "F1", statement: "x", truth: "true", holder: "character:a" });
    assert.ok(errors.length > 0);
  });
});

describe("knowledge/v1 Knowledge.Belief", () => {
  const base = { holder_id: "character:lin-wan", fact_id: "F1", belief_state: "suspects" };

  it("accepts a minimal belief", () => {
    assert.deepEqual(check("Knowledge.Belief", base), []);
  });

  it("accepts a complete belief", () => {
    assert.deepEqual(check("Knowledge.Belief", {
      ...base,
      belief_state: "believes_false",
      learned_at: { chapter: 4 },
      learned_from: "deceived",
      confidence: 70,
      evidence_refs: ["chapter:4", "document:letter"]
    }), []);
  });

  it("rejects a state outside the six closed values", () => {
    const errors = check("Knowledge.Belief", { ...base, belief_state: "believes" });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /state/);
  });

  it("rejects a learned_from outside the closed values", () => {
    const errors = check("Knowledge.Belief", { ...base, learned_from: "heard" });
    assert.equal(errors.length, 1);
  });

  it("rejects confidence above 100 and below 0", () => {
    assert.equal(check("Knowledge.Belief", { ...base, confidence: 101 }).length, 1);
    assert.equal(check("Knowledge.Belief", { ...base, confidence: -1 }).length, 1);
    assert.deepEqual(check("Knowledge.Belief", { ...base, confidence: 0 }), []);
    assert.deepEqual(check("Knowledge.Belief", { ...base, confidence: 100 }), []);
  });

  it("rejects evidence_refs that is not an array", () => {
    const errors = check("Knowledge.Belief", { ...base, evidence_refs: "chapter:4" });
    assert.equal(errors.length, 1);
  });

  it("rejects a holder_id that is not a logical ref", () => {
    const errors = check("Knowledge.Belief", { ...base, holder_id: "林晚" });
    assert.equal(errors.length, 1);
  });
});

describe("knowledge/v1 Knowledge.Reveal", () => {
  it("accepts a minimal reveal", () => {
    assert.deepEqual(check("Knowledge.Reveal", { fact_id: "F1", audience: "reader", at_chapter: 2 }), []);
  });

  it("rejects a changed_beliefs list: a belief has no independent id", () => {
    assert.equal(check("Knowledge.Reveal", {
      fact_id: "F1",
      audience: "characters",
      at_chapter: 2,
      method: "told",
      changed_beliefs: ["B1", "B2"]
    }).length, 1);
  });

  it("rejects chapter zero", () => {
    assert.equal(check("Knowledge.Reveal", { fact_id: "F1", audience: "reader", at_chapter: 0 }).length, 1);
  });

  it("rejects an audience outside reader, characters and public", () => {
    assert.equal(check("Knowledge.Reveal", { fact_id: "F1", audience: "world", at_chapter: 2 }).length, 1);
  });
});

describe("tracking-fact is the truth layer", () => {
  it("accepts a fact with a subject and a reader reveal", () => {
    assert.deepEqual(fact(factDocument({
      fact_id: "F001",
      statement: "館長已死",
      truth: "true",
      subject_id: "character:館長",
      secret: true,
      reader: { reveal_state: "revealed", reveal_chapter: 3, method: "document" }
    })), []);
  });

  it("rejects a fact without a statement", () => {
    const errors = fact(factDocument({ fact_id: "F001", truth: "true" }));
    assert.ok(errors.some((error) => /缺少必填 statement/.test(error)));
  });

  it("rejects a reader state outside hidden, partial and revealed", () => {
    const errors = fact(factDocument({
      fact_id: "F001", statement: "x", truth: "true",
      reader: { reveal_state: "known" }
    }));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /reveal_state/);
  });

  it("rejects a subject that is not a Ref", () => {
    const errors = fact(factDocument({
      fact_id: "F001", statement: "x", truth: "true", subject_id: "館長"
    }));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /subject_id/);
  });
});

describe("tracking-knowledge uses the shared vocabulary", () => {
  it("accepts the expanded belief fields", () => {
    assert.deepEqual(tracking(knowledgeDocument({
      holder_id: "character:lin-wan",
      statement: "知道密信",
      belief_state: "partial",
      confidence: 40,
      evidence_refs: ["chapter:2"]
    })), []);
  });

  it("rejects the removed boolean belief; readers normalize it to state", () => {
    assert.ok(tracking(knowledgeDocument({ holder_id: "character:lin-wan", belief: false })).length > 0);
  });

  it("rejects a state outside the shared enum", () => {
    const errors = tracking(knowledgeDocument({ belief_state: "believes" }));
    assert.equal(errors.length, 1);
  });

  it("rejects confidence above 100", () => {
    assert.equal(tracking(knowledgeDocument({ confidence: 101 })).length, 1);
  });

  it("is deterministic across repeated runs", () => {
    const value = knowledgeDocument({ belief_state: "knows", confidence: 90 });
    assert.deepEqual(tracking(value), tracking(value));
  });

  it("accepts every field of the shared BeliefCore in both documents", () => {
    const shared = {
      holder_id: "character:lin-wan",
      fact_id: "F1",
      belief_state: "knows",
      learned_at: { chapter: 2 },
      learned_from: "witness",
      confidence: 60,
      evidence_refs: ["chapter:2"]
    };
    assert.deepEqual(check("Knowledge.Belief", shared), []);
    assert.deepEqual(tracking(knowledgeDocument(shared)), []);
  });

  it("stays closed: Knowledge.Belief rejects a tracking-only section", () => {
    const errors = check("Knowledge.Belief", {
      holder_id: "character:lin-wan",
      fact_id: "F1",
      belief_state: "knows",
      statement: "只屬於追蹤文件"
    });
    assert.ok(errors.length > 0);
  });
});
