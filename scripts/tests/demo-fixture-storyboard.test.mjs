import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

/**
 * End-to-end storyboard projection: Volume -> Sequence -> Storyboard -> ChapterCut.
 * The storyboard is the source; the sequence cell carries its stamp and present_ids,
 * and the cut carries the chapter-level stamp and cast projected from those cells.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-storyboard");
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const require = createRequire(import.meta.url);
const checker = require(join(SCRIPTS, "check-storyboard-projection.js"));
const layout = require(join(SCRIPTS, "layout.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const sharedDir = resolve("packages/knowledge/oh-story/shared/references/data");
const core = JSON.parse(readFileSync(resolve(sharedDir, "core.schema.json"), "utf8"));
const dataOf = (skill, file) =>
  JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills", skill, "references/data", file), "utf8"));
const refs = { ...jsonSchema.loadSchemaDirectory(sharedDir), "oh-story/core/v1": core };
const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", refs);

const workdirs = [];
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const union = (scenes) => {
  const names = [];
  for (const scene of scenes) for (const name of scene.present_ids ?? []) if (!names.includes(name)) names.push(name);
  return names;
};

describe("demo fixture: end-to-end storyboard projection", () => {
  it("validates the four layers against their schemas", () => {
    const documents = [
      ["outline/volume-01.json", dataOf("story-proposal", "volume-outline.schema.json")],
      ["outline/sequence-001.json", dataOf("story-proposal", "sequence.schema.json")],
      ["outline/storyboard-008.json", dataOf("story-long-write", "storyboard.schema.json")],
      ["outline/chapter-cuts.json", JSON.parse(readFileSync(resolve(sharedDir, "chapter-cuts.schema.json"), "utf8"))],
    ];
    for (const [file, schema] of documents) assert.deepEqual(validate(schema, read(file)), [], file);
  });

  /**
   * Ported from the deleted antqueen-narrative slice: the volume document transcribes
   * the real 卷綱 headings of 蟻后的前夜 into volume-outline sections, and no invented
   * notes section survives the transcription.
   */
  it("structures real volume headings into volume-outline sections", () => {
    const document = read("outline/volume-01.json");
    assert.deepEqual(validate(dataOf("story-proposal", "volume-outline.schema.json"), document), []);
    assert.match(document.sections.chapter_range, /章節範圍/u);
    assert.match(document.sections.intent, /卷次：卷一/u);
    assert.match(document.sections.word_target, /字數目標/u);
    assert.equal(document.sections.notes, undefined);
  });

  it("keeps one stamp and one cast across sequence, storyboard and cut", () => {
    const volume = read("outline/volume-01.json");
    const sequence = read("outline/sequence-001.json");
    const board = read("outline/storyboard-008.json");
    const cuts = read("outline/chapter-cuts.json");
    const cut = cuts.cuts.find((row) => row.chapter === 8);
    const stamp = { storyboard_slug: board.id, revision: board.revision };
    assert.deepEqual(volume.sections.sequence_ids, [sequence.id]);
    assert.deepEqual(sequence.scenes[0].storyboard, stamp);
    assert.deepEqual(sequence.scenes[0].present_ids, board.scenes[0].present_ids);
    assert.deepEqual(cut.storyboard, stamp);
    assert.deepEqual(cut.cast, union(sequence.scenes.filter((scene) => scene.chapter === 8)));
  });

  it("passes the projection checker", () => {
    const report = checker.check(layout.resolveBookLayout(FIXTURE), 8);
    assert.deepEqual(report.errors, []);
    assert.equal(report.ok, true);
    assert.deepEqual(report.stamp, { storyboard_slug: "ch8-board", revision: 2 });
  });

  it("reports a cut that is older than its storyboard", () => {
    const dir = mkdtempSync(join(tmpdir(), "antqueen-storyboard-"));
    workdirs.push(dir);
    cpSync(FIXTURE, dir, { recursive: true });
    const cutPath = join(dir, "outline/chapter-cuts.json");
    const stale = JSON.parse(readFileSync(cutPath, "utf8"));
    stale.cuts[0].storyboard.revision = 1;
    writeFileSync(cutPath, JSON.stringify(stale, null, 2) + "\n");

    const report = checker.check(layout.resolveBookLayout(dir), 8);
    assert.equal(report.ok, false);
    assert.ok(report.errors.length > 0);
  });
});
