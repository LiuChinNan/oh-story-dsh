import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const sim = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/sim-core.js"));
const beat = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/beat_contract.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const BOOK = resolve("scripts/demo-fixtures/story/antqueen-beat-triggers");
const DATA = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const CORE = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const REFS = { "oh-story/core/v1": CORE };
const read = (relative) => JSON.parse(readFileSync(join(BOOK, relative), "utf8"));

const card = read("outline/chapter-001.json");
const sequence = read("outline/sequence-001.json");
const log = read("tracking/records/ch-001.triggers.json");
const beatMap = read(".story/work/ch-001/beat-map.json");

describe("antqueen-beat-triggers fixture", () => {
  it("validates the chapter card and the sequence with their trigger slots", () => {
    const chapterSchema = JSON.parse(readFileSync(join(DATA, "chapter-card.schema.json"), "utf8"));
    const sequenceSchema = JSON.parse(readFileSync(join(DATA, "sequence.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(chapterSchema, card, chapterSchema, "$", REFS), []);
    assert.deepEqual(jsonSchema.validate(sequenceSchema, sequence, sequenceSchema, "$", REFS), []);
  });

  it("resolves one ordered timeline across chapter, scene and beats", () => {
    const rows = sim.resolveTriggerOrder({ chapter: card.sections, scenes: sequence.scenes, beats: card.sections.beats });
    assert.deepEqual(rows.map((row) => row.trigger.id), ["c1", "s1", "t1", "s2", "c2"]);
    assert.deepEqual(rows.map((row) => row.ordinal), [1, 2, 3, 4, 5]);
  });

  it("replays the frozen records into per-beat frames", () => {
    const { frames, stale } = beat.beatFrames({
      checkpointValues: { characters: { 淺倉悠真: { trust: 0 } } },
      records: log.records,
      chapterTriggers: card.sections,
      scenes: sequence.scenes,
      beats: card.sections.beats,
    });
    assert.deepEqual(stale, []);
    assert.deepEqual(frames.B1, {
      before: { characters: { 淺倉悠真: { trust: 2 } } },
      after: { characters: { 淺倉悠真: { trust: 3 } } },
    });
    assert.deepEqual(frames.B2, {
      before: { characters: { 淺倉悠真: { trust: 3 } } },
      after: { characters: { 淺倉悠真: { trust: 3 } } },
    });
  });

  it("validates the beat map and renders its sheet", () => {
    const result = beat.validateBeatMap(beatMap, { beatIds: ["B1", "B2", "B3"], paragraphCount: 5 });
    assert.deepEqual(result.errors, []);
    const sheet = beat.formatBeatSheet(beatMap.beats.map((row) => ({
      beat_id: row.beat_id,
      intent: row.declared,
      forbidden: row.forbidden,
    })));
    assert.match(sheet, /【B1】/);
    assert.match(sheet, /relation-change：淺倉悠真（characters\.淺倉悠真\.trust）/);
    assert.match(sheet, /禁區：不得揭露 W001/);
  });

  it("drafts the same paragraph split the fixture stores", () => {
    const { frames } = beat.beatFrames({
      checkpointValues: { characters: { 淺倉悠真: { trust: 0 } } },
      records: log.records,
      chapterTriggers: card.sections,
      scenes: sequence.scenes,
      beats: card.sections.beats,
    });
    const drafted = beat.draftBeatMap({
      chapter: 1,
      beats: card.sections.beats,
      paragraphCount: 5,
      frames,
      records: log.records,
    });
    assert.deepEqual(drafted.beats.map((row) => row.paragraphs), beatMap.beats.map((row) => row.paragraphs));
    assert.deepEqual(drafted.beats[0].declared.map((row) => row.path), ["characters.淺倉悠真.trust"]);
    assert.deepEqual(beat.validateBeatMap(drafted, { beatIds: ["B1", "B2", "B3"], paragraphCount: 5 }).errors, []);
  });
});
