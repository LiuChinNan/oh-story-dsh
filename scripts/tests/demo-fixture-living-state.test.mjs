import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { withFixtureBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const knowledgeReport = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js"));
const snapshot = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/snapshot.js"));

const BOOK = resolve("scripts/demo-fixtures/story/antqueen-living-state");

describe("antqueen-living-state fixture", () => {
  it("is a coherent checkpoint with faction and world living state", () => {
    const state = trackingCommit.loadState(BOOK);
    assert.equal(state.last_committed_chapter, 1);
    assert.deepEqual(state.factions["b8c2579a1cd4e781"].stance, ["對學生會：觀望"]);
    assert.deepEqual(state.factions["b8c2579a1cd4e781"].secrets, ["暗中借用舊禮堂"]);
    assert.equal(state.world["0939a8d2b594c0f7"].facts.length, 2);
    assert.doesNotThrow(() => trackingCommit.checkProject(BOOK, { strict: true }));
  });

  it("feeds faction secrets and world reveal into the knowledge report", () => {
    const report = knowledgeReport.buildReport(trackingCommit.loadState(BOOK), 1);
    assert.deepEqual(report.faction_knowledge, [
      { faction: "b8c2579a1cd4e781", stance: ["對學生會：觀望"], secrets: ["暗中借用舊禮堂"] },
    ]);
    assert.ok(report.reader.hidden.some((item) => item.fact_id === "world:0939a8d2b594c0f7:W001"));
    assert.ok(report.reader.known.some((item) => item.fact_id === "world:0939a8d2b594c0f7:W002"));
  });

  it("projects the tracking-character entry into a Snapshot", () => {
    const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
    const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
    const row = trackingCommit.loadState(BOOK).manifest.find((item) => item.kind === "tracking-character" && item.id === mintXTag("characters.id", "淺倉悠真"));
    const entry = JSON.parse(readFileSync(join(BOOK, "tracking", row.path), "utf8"));
    const document = snapshot.projectSubjectSnapshot(entry, { volume: 1, phase: "chapter-end" });
    assert.equal(document.subject, "character:" + row.id);
    assert.equal(document.state[0].class_name, "Character.Current");
    assert.deepEqual(document.state[0].value.beliefs, ["校舍夜間封閉"]);
  });

  it("builds character, faction and world snapshots from the book", () => {
    withFixtureBook("antqueen-living-state", (book) => {
      const rows = snapshot.buildSnapshots(book, { volume: 1, phase: "chapter-end", chapter: 1 });
      const subjects = rows.map((row) => row.subject).sort();
      assert.deepEqual(subjects, ["character:d14a0345d6a41c15", "faction:b8c2579a1cd4e781", "world:0939a8d2b594c0f7"]);
    });
  });
});
