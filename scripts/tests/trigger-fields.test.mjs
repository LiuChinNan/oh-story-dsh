import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const sim = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/sim-core.js"));

const DATA = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const CORE = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const CHAPTER_CARD = JSON.parse(readFileSync(resolve(DATA, "chapter-card.schema.json"), "utf8"));
const SEQUENCE = JSON.parse(readFileSync(resolve(DATA, "sequence.schema.json"), "utf8"));
const REFS = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": CORE };

const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", REFS);

function chapterCard(sections) {
  return { schema_version: 1, kind: "chapter-card", id: "12", sections };
}

function sequence(scenes) {
  return {
    schema_version: 1,
    kind: "sequence",
    id: "s1",
    plot_event_ref: "plot-event:first-meeting",
    parts: [{ label: "setup", summary: "建立局面" }],
    chapter_budget: 1,
    word_budget: 1200,
    scenes,
  };
}

describe("trigger fields", () => {
  it("accepts chapter, beat and scene triggers and defaults to empty", () => {
    assert.deepEqual(validate(CHAPTER_CARD, chapterCard({
      triggers_before: [{ id: "t1", event_slug: "evt-ambush" }],
      triggers_after: [],
      beats: [{
        serial_id: "B1",
        beat: "開場",
        triggers_after: [{ id: "t2", event_slug: "evt-news", option_slug: "a", cast_slugs: ["lin-wan"] }],
      }],
    })), []);
    assert.deepEqual(validate(CHAPTER_CARD, chapterCard({ beats: [{ serial_id: "B1", beat: "開場" }] })), []);
    assert.deepEqual(validate(SEQUENCE, sequence([{ id: "sc1", chapter: 1, order: 1, summary: "進場" }])), []);
    assert.deepEqual(validate(SEQUENCE, sequence([{
      id: "sc1",
      chapter: 1,
      order: 1,
      summary: "進場",
      triggers_before: [{ id: "t3", event_slug: "evt-ambush" }],
      triggers_after: [{ id: "t4", event_slug: "evt-aftermath", enabled: false }],
    }])), []);
  });

  it("rejects a trigger without an event and a trigger in the wrong slot", () => {
    const missingEvent = validate(CHAPTER_CARD, chapterCard({
      triggers_before: [{ id: "t1" }],
    }));
    assert.ok(missingEvent.some((error) => /event_slug/.test(error)), missingEvent.join("；"));

    const wrongSlot = validate(CHAPTER_CARD, chapterCard({
      beats: [{ serial_id: "B1", beat: "開場", triggers_before: [{ id: "t1", event_slug: "evt-ambush" }] }],
    }));
    assert.ok(wrongSlot.some((error) => /triggers_before/.test(error)), wrongSlot.join("；"));

    const badScene = validate(SEQUENCE, sequence([{
      id: "sc1", chapter: 1, order: 1, summary: "進場",
      triggers_after: [{ id: "t1", event_slug: "evt", unknown: true }],
    }]));
    assert.ok(badScene.some((error) => /unknown/.test(error)), badScene.join("；"));
  });

  it("feeds the same fields into one ordered timeline", () => {
    const card = chapterCard({
      triggers_before: [{ id: "c1", event_slug: "evt-open" }],
      triggers_after: [{ id: "c2", event_slug: "evt-close" }],
      beats: [
        { serial_id: "B1", beat: "第一拍", triggers_after: [{ id: "b1", event_slug: "evt-turn" }] },
        { serial_id: "B2", beat: "第二拍" },
      ],
    });
    const seq = sequence([{
      id: "sc1", chapter: 1, order: 1, summary: "進場", beat_ids: ["B1", "B2"],
      triggers_before: [{ id: "s1", event_slug: "evt-enter" }],
      triggers_after: [{ id: "s2", event_slug: "evt-leave" }],
    }]);
    assert.deepEqual(validate(CHAPTER_CARD, card), []);
    assert.deepEqual(validate(SEQUENCE, seq), []);

    const rows = sim.resolveTriggerOrder({
      chapter: card.sections,
      scenes: seq.scenes,
      beats: card.sections.beats,
    });
    assert.deepEqual(rows.map((row) => row.trigger.id), ["c1", "s1", "b1", "s2", "c2"]);
    assert.deepEqual(rows.map((row) => sim.pointKey(row.point)), [
      "chapter-enter", "scene-enter:sc1", "beat:B1", "scene-leave:sc1", "chapter-leave",
    ]);
  });
});
