import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const schema = read("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-world.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": read("packages/knowledge/oh-story/shared/references/data/core.schema.json") };

const errorsOf = (document) => jsonSchema.validate(schema, document, schema, "$", refs);

const full = {
  schema_version: 1,
  kind: "tracking-world",
  id: "0939a8d2b594c0f7",
  slug: "world-river",
  origin: "tracking-commit",
  sections: {
    facts: [
      { id: "W1", fact_id: "fact:F001", statement: "河堤下埋著舊火口的核。" },
      { id: "W2", fact_id: "fact:F002", statement: "火口核會引來火流星。" },
      { id: "W3", fact_id: "fact:F003" },
    ],
    institutions: ["義工名單由學生會審核"],
    places: ["河堤：市政府管制中"],
    costs: ["夜巡需要兩名人手"],
    open_threads: ["舊火口的核還沒人查"],
    header: { title: "河川世界", state_revision: 2, through_chapter: 5 },
    notes: { text: "作者留下的備註。" },
  },
};
const minimal = {
  schema_version: 1,
  kind: "tracking-world",
  id: "0939a8d2b594c0f7",
  slug: "world-river",
  sections: {},
};

describe("tracking-world schema", () => {
  it("is a kind document with the tracking entry envelope", () => {
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.equal(schema.$id, "oh-story/tracking-world/v1");
    assert.equal(schema.title, "tracking world state view");
    assert.equal(schema.properties.kind.const, "tracking-world");
    assert.equal(schema.properties.schema_version.const, 1);
    assert.deepEqual(schema.required, ["schema_version", "kind", "id", "sections", "slug"]);
    assert.equal(schema.additionalProperties, false);
  });

  it("accepts a full document with one fact per pointer and all sections", () => {
    assert.deepEqual(errorsOf(full), []);
  });

  it("accepts the minimal document with only the required envelope and sections", () => {
    assert.deepEqual(errorsOf(minimal), []);
  });

  it("rejects a document without sections", () => {
    const withoutSections = { ...full };
    delete withoutSections.sections;
    assert.ok(errorsOf(withoutSections).length > 0);
    for (const key of ["schema_version", "kind", "id"]) {
      const bad = { ...full };
      delete bad[key];
      assert.ok(errorsOf(bad).length > 0, "少了 " + key + " 仍被接受");
    }
  });

  it("rejects an unknown root key and an unknown section", () => {
    assert.ok(errorsOf({ ...full, summary: "多餘的" }).length > 0);
    assert.ok(errorsOf({ ...full, sections: { ...full.sections, laws: ["萬有引力"] } }).length > 0);
  });

  it("rejects a fact without a canonical fact or with a retired reveal field", () => {
    for (const fact of [
      { id: "W1", statement: "一句話。" },
      { id: "W1", fact_id: "fact:F001", reveal_status: "未揭示" },
      { id: "W1", fact_id: "fact:F001", reveal_chapter: 3 },
      { id: "W1", fact_id: "", statement: "一句話。" },
      { id: "W1", fact_id: "fact:F001", statement: "" },
    ]) {
      assert.ok(errorsOf({ ...full, sections: { ...full.sections, facts: [fact] } }).length > 0, JSON.stringify(fact));
    }
  });

  it("rejects an unknown key inside notes", () => {
    assert.ok(errorsOf({ ...full, sections: { ...full.sections, notes: { text: "備註。", author: " editor" } } }).length > 0);
  });
});
