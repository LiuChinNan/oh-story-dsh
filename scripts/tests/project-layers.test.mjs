import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * 分層投影：storyboard 場 → Sequence.Scene（present_ids、戳記）→ ChapterCut（cast、戳記）。
 * 每層只搬來源已有的事實；章級 cast 是各場 present_ids 的聯集，戳記不一致要報錯而不是猜。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const PROJECT = require(resolve(SCRIPTS, "project_layers.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const sharedDir = resolve("packages/knowledge/oh-story/shared/references/data");
const dataDir = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const load = (dir, name) => JSON.parse(readFileSync(resolve(dir, name), "utf8"));

const sequenceSchema = load(dataDir, "sequence.schema.json");
const cutsSchema = load(sharedDir, "chapter-cuts.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(sharedDir), "oh-story/sequence/v1": sequenceSchema };

const A = "character:aya";
const B = "character:yuma";
const C = "character:misaki";

const board = (over = {}) => ({
  schema_version: 1,
  kind: "storyboard",
  id: "ch1-board",
  chapter: 1,
  title: "雨夜",
  volume_segment: "L1-01 第一段劇情",
  goal: "兩個人在走廊相遇",
  word_target: 2000,
  revision: 2,
  scenes: [
    { id: "s1", name: "走廊", place_slug: "school-corridor", present_ids: [A, B], viewpoint_id: A, purpose: "距離靠近", shots: [{ order: 1 }] },
    { id: "s2", name: "儲藏室", place_slug: "storage", present_ids: [B, C], viewpoint_id: B, purpose: "藏起東西", shots: [{ order: 1 }] },
  ],
  edit: { scene_links: "單場到底", ends_at: "她關上門" },
  ...over,
});

const sequence = (scenes) => ({
  schema_version: 1,
  kind: "sequence",
  id: "seq-001",
  plot_event_ref: "plot-event:E001",
  parts: [{ label: "走廊", summary: "相遇" }],
  scenes,
  chapter_budget: 1,
  word_budget: 2000,
});
const scene = (over = {}) => ({ id: "v1-s1", chapter: 1, order: 1, summary: "相遇", scene_id: "s1", ...over });
const cuts = (rows) => ({ schema_version: 1, kind: "chapter-cuts", revision: 0, cuts: rows });
const cut = (over = {}) => ({ cut_slug: "cut-001", chapter: 1, beat_ids: ["beat-01"], status: "draft", ...over });

describe("projectSequence", () => {
  it("copies present_ids and the stamp from the matching storyboard scene", () => {
    const result = PROJECT.projectSequence(sequence([scene(), scene({ id: "v1-s2", order: 2, scene_id: "s2" })]), board());
    assert.deepEqual(result.sequence.scenes[0].present_ids, [A, B]);
    assert.deepEqual(result.sequence.scenes[1].present_ids, [B, C]);
    assert.deepEqual(result.sequence.scenes[0].storyboard, { storyboard_slug: "ch1-board", revision: 2 });
    assert.deepEqual(result.missing, []);
  });

  it("leaves a scene without a storyboard source untouched and reports it", () => {
    const result = PROJECT.projectSequence(sequence([scene({ scene_id: "s9" })]), board());
    assert.deepEqual(result.missing, ["s9"]);
    assert.equal(result.sequence.scenes[0].present_ids, undefined);
    assert.equal(result.sequence.scenes[0].storyboard, undefined);
  });
});

describe("projectCuts", () => {
  const projected = () => PROJECT.projectSequence(sequence([
    scene(),
    scene({ id: "v1-s2", order: 2, scene_id: "s2" }),
    scene({ id: "v2-s1", chapter: 2, order: 1, scene_id: "s1" }),
  ]), board()).sequence;

  it("unions present_ids in scene order and de-duplicates", () => {
    const result = PROJECT.projectCuts(cuts([cut(), cut({ cut_slug: "cut-002", chapter: 2 })]), projected());
    assert.deepEqual(result.cuts.cuts[0].cast, [A, B, C]);
    assert.deepEqual(result.cuts.cuts[1].cast, [A, B]);
    assert.deepEqual(result.cuts.cuts[0].storyboard, { storyboard_slug: "ch1-board", revision: 2 });
    assert.deepEqual(result.errors, []);
  });

  it("refuses to write a stamp when the chapter's scenes disagree", () => {
    const source = projected();
    source.scenes[1].storyboard = { storyboard_slug: "ch1-board", revision: 3 };
    const result = PROJECT.projectCuts(cuts([cut()]), source);
    assert.equal(result.cuts.cuts[0].storyboard, undefined);
    assert.match(result.errors.join("\n"), /戳記不一致/u);
  });

  it("reports a cut whose chapter has no Sequence scene", () => {
    const result = PROJECT.projectCuts(cuts([cut({ chapter: 9 })]), projected());
    assert.match(result.errors.join("\n"), /第 9 章沒有 Sequence\.Scene/u);
    assert.equal(result.cuts.cuts[0].cast, undefined);
  });
});

describe("projectLayers", () => {
  const input = () => ({
    board: board(),
    sequence: sequence([scene(), scene({ id: "v1-s2", order: 2, scene_id: "s2" })]),
    cuts: cuts([cut()]),
  });

  it("projects both layers and validates against both schemas", () => {
    const result = PROJECT.projectLayers(input());
    assert.deepEqual(result.errors, []);
    assert.deepEqual(jsonSchema.validate(sequenceSchema, result.sequence, sequenceSchema, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(cutsSchema, result.cuts, cutsSchema, "$", refs), []);
    assert.deepEqual(result.cuts.cuts[0].cast, [A, B, C]);
  });

  it("is idempotent: projecting the result again changes nothing", () => {
    const once = PROJECT.projectLayers(input());
    const twice = PROJECT.projectLayers({ board: board(), sequence: once.sequence, cuts: once.cuts });
    assert.deepEqual(twice.sequence, once.sequence);
    assert.deepEqual(twice.cuts, once.cuts);
    assert.deepEqual(twice.errors, []);
  });

  it("carries a missing storyboard scene into errors without clearing the roster", () => {
    const result = PROJECT.projectLayers({
      board: board(),
      sequence: sequence([scene({ scene_id: "s9", present_ids: [A] })]),
      cuts: cuts([cut()]),
    });
    assert.match(result.errors.join("\n"), /s9/u);
    assert.deepEqual(result.sequence.scenes[0].present_ids, [A]);
  });
});
