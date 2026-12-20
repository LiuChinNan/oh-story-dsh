import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const knowledgeReport = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js"));
const proposals = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
const dataOf = (file) => JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", file), "utf8"));
const characterSchema = dataOf("character.schema.json");
const factionSchema = dataOf("faction.schema.json");
const worldSchema = dataOf("world.schema.json");
const reviewDocument = () => refs["oh-story/module/review/v1"].$defs["Review.Document"];
const readJson = (...parts) => JSON.parse(readFileSync(join(BOOK, ...parts), "utf8"));

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");

describe("蟻后的前夜 demo fixture", () => {
  it("is a coherent checkpoint book committed through chapter 13", () => {
    const state = trackingCommit.loadState(BOOK);
    assert.equal(state.last_committed_chapter, 13);
    assert.equal(state.state_revision, 27);
    assert.equal(Object.keys(state.characters).length, 6);
    assert.equal(Object.keys(state.foreshadow).length, 12);
    assert.equal(Object.keys(state.timeline).length, 16);
    assert.equal(state.manifest.length, 34);
  });

  it("keeps the checkpoint free of living-state maps", () => {
    const checkpoint = JSON.parse(readFileSync(join(BOOK, "tracking/_tracking-state.json"), "utf8"));
    for (const key of ["characters", "foreshadow", "timeline"]) assert.equal(checkpoint[key], undefined, key);
    assert.deepEqual(Object.keys(checkpoint).sort(), [
      "book_title", "context", "imported_through_chapter", "last_committed_chapter",
      "manifest", "schema_version", "state_revision", "wordcount_records",
    ]);
  });

  it("has one prose file and one record per committed chapter", () => {
    const prose = readdirSync(join(BOOK, "chapters")).filter((name) => name.endsWith(".md"));
    const records = readdirSync(join(BOOK, "tracking/records")).filter((name) => name.endsWith(".md"));
    assert.equal(prose.length, 13);
    assert.equal(records.length, 13);
    for (let chapter = 1; chapter <= 13; chapter += 1) {
      assert.ok(prose.some((name) => new RegExp(`^第0*${chapter}章`).test(name)), `第${chapter}章正文`);
      assert.ok(records.includes(`ch-${String(chapter).padStart(3, "0")}.md`), `第${chapter}章記錄`);
    }
  });

  it("passes the strict tracking check", () => {
    assert.doesNotThrow(() => trackingCommit.checkProject(BOOK, { strict: true }));
  });

  it("feeds the knowledge report and the proposal address layer", () => {
    const state = trackingCommit.loadState(BOOK);
    const report = knowledgeReport.buildReport(state, 13);
    assert.equal(report.facts.length, 16);
    assert.equal(report.character_knowledge.length, 6);

    const counts = {};
    for (const entry of proposals.trackingViews(BOOK)) {
      counts[entry.target.kind] = (counts[entry.target.kind] ?? 0) + 1;
    }
    assert.equal(counts["tracking-event"], 16);
    assert.equal(counts["tracking-promise"], 12);
    assert.ok(counts["tracking-character-state"] >= 6);
  });
});

describe("蟻后的前夜 derived settings layer", () => {
  it("carries current-contract settings cards for every core character", () => {
    const state = trackingCommit.loadState(BOOK);
    const cards = readdirSync(join(BOOK, "settings/characters")).filter((n) => n.endsWith(".json"));
    assert.ok(cards.length >= Object.keys(state.characters).length);
    for (const card of cards) {
      const doc = readJson("settings/characters", card);
      assert.deepEqual(jsonSchema.validate(characterSchema, doc, characterSchema, "$", refs), [], card);
      assert.ok(state.characters[doc.id], `${card} 的 id 必須是主帳在册角色的 x-tag`);
    }
  });

  it("keeps the faction and world documents and their Review ledgers valid", () => {
    const kinds = { "settings/factions": "faction", "settings/world": "world" };
    for (const [dir, kind] of Object.entries(kinds)) {
      const schema = kind === "faction" ? factionSchema : worldSchema;
      for (const file of readdirSync(join(BOOK, dir)).filter((n) => n.endsWith(".json"))) {
        const doc = readJson(dir, file);
        assert.deepEqual(jsonSchema.validate(schema, doc, schema, "$", refs), [], `${dir}/${file}`);
        const reviewRef = doc.sections.review_id;
        if (!reviewRef) continue;
        assert.match(reviewRef, /^review:[0-9a-f]{16}$/);
        const ledger = readJson(".story/reviews", kind, `${reviewRef.slice(7)}.json`);
        assert.deepEqual(jsonSchema.validate(reviewDocument(), ledger, reviewDocument(), "$", refs), [], reviewRef);
        assert.equal(ledger.subject, `${kind}:${doc.id}`);
      }
    }
  });
});
