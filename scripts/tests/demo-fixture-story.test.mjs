import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import process from "node:process";
import { describe, it } from "node:test";

/**
 * The committed demo fixtures are trimmed books from 蟻后的前夜. Each one proves one
 * feature slice end to end: a setting document links to an external Review.Document,
 * a Snapshot embeds a read-only copy while a history entry keeps its Effects value,
 * a volume outline structures real headings, and world/faction documents validate.
 * The module that owns Effects is `rules`, so no fixture needs the simulation catalog.
 */

const STORY = resolve("scripts/demo-fixtures/story");
const CLI = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/snapshot.js");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const dataOf = (skill, file) =>
  JSON.parse(
    readFileSync(resolve("packages/knowledge/oh-story/skills", skill, "references/data", file), "utf8")
  );
const snapshotSchema = dataOf("story-proposal", "snapshot.schema.json");
const volumeOutlineSchema = dataOf("story-proposal", "volume-outline.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };

const read = (fixture, relativePath) => JSON.parse(readFileSync(join(STORY, fixture, relativePath), "utf8"));
const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", refs);
const ledgerIdOf = (reviewId) => String(reviewId).replace(/^review:/u, "");

describe("demo fixture: the trimmed antqueen book", () => {
  it("links the character profile to an external Review.Document", () => {
    const profile = read("antqueen-trimmed", "settings/characters/淺倉悠真.json");
    const ledgerId = ledgerIdOf(profile.sections.review_id);
    const ledger = read("antqueen-trimmed", `.story/reviews/character/${ledgerId}.json`);
    assert.equal(profile.sections.review_id, "review:" + ledger.id);
    assert.equal(ledger.subject, "character:" + profile.id);
    assert.deepEqual(jsonSchema.validate(core.$defs["Review.Document"], ledger, core, "$", refs), []);
  });

  it("projects a Snapshot with the embedded ledger and an Effects-typed history entry", () => {
    const result = spawnSync(
      process.execPath,
      [CLI, "project", "--file", "tracking/personal/d14a0345d6a41c15.json", "--volume", "1", "--chapter", "8", "--json"],
      { cwd: join(STORY, "antqueen-trimmed"), encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr);
    const snapshot = JSON.parse(result.stdout);
    assert.deepEqual(jsonSchema.validate(snapshotSchema, snapshot, snapshotSchema, "$", refs), []);

    const history = snapshot.state.find((entry) => entry.class_name === "Character.HistoryEntry");
    assert.ok(history, "history entry is projected");
    assert.deepEqual(history.value.applied_effects, { stress: 5, "ability:insight": 1 });
    assert.deepEqual(jsonSchema.validate(core.$defs.Effects, history.value.applied_effects, core, "$", refs), []);

    const state = read("antqueen-trimmed", "tracking/personal/d14a0345d6a41c15.json");
    const ledger = read("antqueen-trimmed", `.story/reviews/character/${ledgerIdOf(state.review_id)}.json`);
    const review = snapshot.state.find((entry) => entry.class_name === "Review");
    assert.ok(review, "the ledger is embedded as a typed entry");
    assert.deepEqual(review.value, {
      candidates: ledger.candidates,
      accepted: ledger.accepted,
      rejected: ledger.rejected,
    });
  });
});

describe("demo fixture: the trimmed volume outline", () => {
  it("structures real volume headings into volume-outline sections", () => {
    const document = read("antqueen-narrative", "outline/volume-01.json");
    assert.deepEqual(validate(volumeOutlineSchema, document), []);
    assert.match(document.sections.chapter_range, /章節範圍/u);
    assert.match(document.sections.intent, /卷次：卷一/u);
    assert.match(document.sections.word_target, /字數目標/u);
    assert.equal(document.sections.notes, undefined);
  });
});
