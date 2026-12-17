import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

/**
 * End-to-end storyboard projection: Volume -> Sequence -> Storyboard -> ChapterCard.
 * The storyboard is the source, the sequence cell and the chapter card carry its
 * {id, revision} stamp, and the checker refuses a card that is older than its source.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-storyboard");
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const require = createRequire(import.meta.url);
const checker = require(join(SCRIPTS, "check-storyboard-projection.js"));
const layout = require(join(SCRIPTS, "layout.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const dataOf = (skill, file) =>
  JSON.parse(
    readFileSync(resolve("packages/knowledge/oh-story/skills", skill, "references/data", file), "utf8")
  );
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", refs);

const workdirs = [];
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

describe("demo fixture: end-to-end storyboard projection", () => {
  it("validates all four layers against their schemas", () => {
    const documents = [
      ["outline/volume-01.json", dataOf("story-proposal", "volume-outline.schema.json")],
      ["outline/sequence-001.json", dataOf("story-proposal", "sequence.schema.json")],
      ["outline/storyboard-008.json", dataOf("story-long-write", "storyboard.schema.json")],
      ["outline/chapter-008.json", dataOf("story-proposal", "chapter-card.schema.json")],
    ];
    for (const [file, schema] of documents) assert.deepEqual(validate(schema, read(file)), [], file);
  });

  it("keeps one stamp across sequence, storyboard and chapter card", () => {
    const volume = read("outline/volume-01.json");
    const sequence = read("outline/sequence-001.json");
    const board = read("outline/storyboard-008.json");
    const card = read("outline/chapter-008.json");
    assert.deepEqual(volume.sections.sequence_ids, [sequence.id]);
    assert.deepEqual(sequence.scenes[0].storyboard, { storyboard_slug: board.id, revision: board.revision });
    assert.deepEqual(card.sections.storyboard, { storyboard_slug: board.id, revision: board.revision });
    assert.deepEqual(card.sections.cast, board.scenes[0].present_ids);
  });

  it("passes the projection checker", () => {
    const report = checker.check(layout.resolveBookLayout(FIXTURE), 8);
    assert.deepEqual(report.errors, []);
    assert.equal(report.ok, true);
    assert.deepEqual(report.stamp, { storyboard_slug: "ch8-board", revision: 2 });
  });

  it("reports a chapter card that is older than its storyboard", () => {
    const dir = mkdtempSync(join(tmpdir(), "antqueen-storyboard-"));
    workdirs.push(dir);
    cpSync(FIXTURE, dir, { recursive: true });
    const cardPath = join(dir, "outline/chapter-008.json");
    const stale = JSON.parse(readFileSync(cardPath, "utf8"));
    stale.sections.storyboard.revision = 1;
    writeFileSync(cardPath, JSON.stringify(stale, null, 2) + "\n");

    const report = checker.check(layout.resolveBookLayout(dir), 8);
    assert.equal(report.ok, false);
    assert.ok(report.errors.length > 0);
  });
});
