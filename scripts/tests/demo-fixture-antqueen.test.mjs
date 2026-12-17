import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const knowledgeReport = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js"));
const proposals = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));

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
      "manifest", "schema_version", "state_revision", "trigger_position", "wordcount_records",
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
