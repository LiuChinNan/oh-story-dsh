import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import process from "node:process";
import { describe, it } from "node:test";

/**
 * The committed demo fixture is a trimmed book from 蟻后的前夜. It proves two
 * contracts end to end: a setting document links to an external Review.Document,
 * and a Snapshot embeds a read-only copy while a history entry keeps its Effects
 * value. The module that owns Effects is `rules`, so no fixture here needs the
 * simulation catalog.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-trimmed");
const CLI = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/snapshot.js");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const snapshotSchema = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/snapshot.schema.json"), "utf8")
);
const refs = { "oh-story/core/v1": core };

const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const ledgerIdOf = (reviewId) => String(reviewId).replace(/^review:/u, "");

describe("demo fixture: the trimmed antqueen book", () => {
  it("links the character profile to an external Review.Document", () => {
    const profile = read("settings/characters/淺倉悠真.json");
    const ledgerId = ledgerIdOf(profile.sections.review_id);
    const ledger = read(`.story/reviews/${ledgerId}.json`);
    assert.equal(profile.sections.review_id, "review:" + ledger.id);
    assert.equal(ledger.subject, "character:" + profile.id);
    assert.deepEqual(jsonSchema.validate(core.$defs["Review.Document"], ledger, core, "$", refs), []);
  });

  it("projects a Snapshot with the embedded ledger and an Effects-typed history entry", () => {
    const result = spawnSync(
      process.execPath,
      [CLI, "project", "--file", "tracking/personal/淺倉悠真.json", "--volume", "1", "--chapter", "8", "--json"],
      { cwd: FIXTURE, encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr);
    const snapshot = JSON.parse(result.stdout);
    assert.deepEqual(jsonSchema.validate(snapshotSchema, snapshot, snapshotSchema, "$", refs), []);

    const history = snapshot.state.find((entry) => entry.class_name === "Character.HistoryEntry");
    assert.ok(history, "history entry is projected");
    assert.deepEqual(history.value.applied_effects, { stress: 5, "ability:insight": 1 });
    assert.deepEqual(jsonSchema.validate(core.$defs.Effects, history.value.applied_effects, core, "$", refs), []);

    const state = read("tracking/personal/淺倉悠真.json");
    const ledger = read(`.story/reviews/${ledgerIdOf(state.review_id)}.json`);
    const review = snapshot.state.find((entry) => entry.class_name === "Review");
    assert.ok(review, "the ledger is embedded as a typed entry");
    assert.deepEqual(review.value, {
      candidates: ledger.candidates,
      accepted: ledger.accepted,
      rejected: ledger.rejected,
    });
  });
});
