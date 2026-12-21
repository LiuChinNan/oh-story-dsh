import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const importer = require(join(scripts, "tracking_timeline_import.js"));
const trackingCommit = require(join(scripts, "tracking_commit.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const LEGACY = resolve("scripts/tests/fixtures/legacy-timeline");
const LEGACY_NAMES = ["作者真相.json", "读者已知.json"];
const EVENT_SCHEMA = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-event.schema.json"), "utf8"));

/** A minimal book built from scratch: one existing event, chapter 20, no demo fixture. */
function withBook(callback) {
  const book = mkdtempSync(join(tmpdir(), "tracking-timeline-import-"));
  try {
    trackingCommit.initialize(book, {
      ...trackingInitDocument(),
      last_chapter: 20,
      timeline_events: [{
        id: "E001",
        story_time: "起點",
        objective_fact: "既有事件。",
        reader_belief: "已知",
        reveal_status: "未揭示",
        characters: [],
      }],
    });
    for (const name of LEGACY_NAMES) {
      writeFileSync(join(book, "tracking/timeline", name), readFileSync(join(LEGACY, name)));
    }
    return callback(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const filesIn = (book) => LEGACY_NAMES.map((name) => join(book, "tracking/timeline", name));

describe("legacy timeline import", () => {
  it("plans 13 events, keeps legacy ids unique, and allocates after the current max", () => withBook((book) => {
    const plan = importer.planImport(book, filesIn(book));

    assert.equal(plan.rows.length, 13);
    assert.deepEqual(plan.duplicates, []);
    assert.equal(new Set(plan.rows.map((row) => row.id)).size, 13);
    assert.deepEqual(plan.rows.map((row) => row.id), Array.from({ length: 13 }, (_, index) => `E${String(index + 2).padStart(3, "0")}`));
    assert.deepEqual(plan.rows.filter((row) => row.source === "作者真相.json").map((row) => row.legacyId), ["E001", "E002", "E003", "E004", "E005", "E006", "E007", "E008"]);
    assert.deepEqual(plan.rows.filter((row) => row.source === "读者已知.json").map((row) => row.legacyId), ["E001", "E002", "E003", "E004", "E005"]);
    assert.equal(plan.headers.length, 2);
    assert.deepEqual(plan.notes.map((row) => row.source), ["读者已知.json"]);
  }));

  it("refuses --apply without --purge and writes nothing", () => withBook((book) => {
    const plan = importer.planImport(book, filesIn(book));
    assert.throws(() => importer.applyImport(book, plan, { apply: true, dropUnmapped: true }), /--purge/);
    for (const file of filesIn(book)) assert.ok(existsSync(file));
  }));

  it("refuses to purge while legacy notes have no event home", () => withBook((book) => {
    const plan = importer.planImport(book, filesIn(book));
    assert.throws(() => importer.applyImport(book, plan, { apply: true, purge: true }), /notes/);
    for (const file of filesIn(book)) assert.ok(existsSync(file));
  }));

  it("imports every field, writes schema-valid events and the manifest, and purges the legacy files", () => withBook((book) => {
    const before = Object.keys(trackingCommit.loadState(book).timeline);
    const plan = importer.planImport(book, filesIn(book));
    const summary = importer.applyImport(book, plan, { apply: true, purge: true, dropUnmapped: true });

    assert.equal(summary.applied, true);
    assert.equal(summary.imported, 13);
    assert.equal(summary.purged.length, 2);
    for (const file of filesIn(book)) assert.equal(existsSync(file), false);

    const state = trackingCommit.loadState(book);
    assert.equal(Object.keys(state.timeline).length, before.length + 13);

    const mapped = summary.mapping.find((row) => row.source === "作者真相.json" && row.legacy_id === "E002").id;
    const second = state.timeline[mapped];
    assert.equal(second.story_time, "同日午後");
    assert.deepEqual(second.characters, ["林晚", "江晨"]);
    assert.equal(second.reader_belief, "以為是戲班遺物");
    assert.equal(second.reveal_status, "部分揭示");
    assert.equal(second.reveal_chapter, 6);
    assert.equal(second.first_recorded_at_chapter, 4);
    assert.equal(second.updated_at_chapter, 4);

    const checkpoint = JSON.parse(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"));
    const eventRows = checkpoint.manifest.filter((row) => row.kind === "tracking-event");
    assert.equal(eventRows.length, Object.keys(state.timeline).length);

    const refs = jsonSchema.loadSchemaDirectory(SHARED);
    for (const row of eventRows) {
      const document = JSON.parse(readFileSync(join(book, "tracking", row.path), "utf8"));
      assert.equal(document.kind, "tracking-event");
      assert.equal(document.id, row.path.split("/").pop().replace(/\.json$/u, ""));
      assert.deepEqual(jsonSchema.validate(EVENT_SCHEMA, document, EVENT_SCHEMA, "$", refs), [], row.path);
    }
  }));

  it("refuses an entry the timeline model cannot represent", () => withBook((book) => {
    const bad = join(book, "tracking/timeline/bad.json");
    writeFileSync(bad, JSON.stringify({
      schema_version: 1,
      kind: "tracking-timeline",
      id: "壞資料",
      sections: {
        entries: {
          E001: {
            id: "E001",
            story_time: "某日",
            objective_fact: "未揭示卻有揭示章。",
            reader_belief: "不該如此",
            characters: [],
            first_recorded_at_chapter: 2,
            updated_at_chapter: 2,
            reveal_status: "未揭示",
            reveal_chapter: 3,
          },
        },
      },
    }, null, 2) + "\n");
    assert.throws(() => importer.planImport(book, [bad]), /未揭示卻有揭示章/);
  }));
});
