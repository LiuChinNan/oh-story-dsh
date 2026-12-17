import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const DATA = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const CHECKPOINT_SCHEMA = JSON.parse(readFileSync(resolve(DATA, "tracking-state.schema.json"), "utf8"));
const TRACKING_SCHEMA = JSON.parse(readFileSync(resolve(DATA, "tracking.schema.json"), "utf8"));
const CORE_SCHEMA = JSON.parse(readFileSync(resolve(DATA, "core.schema.json"), "utf8"));
const REFS = { "oh-story/tracking/v1": TRACKING_SCHEMA, "oh-story/core/v1": CORE_SCHEMA };

const CONTEXT = {
  position: { volume: "第一卷", volume_start_chapter: 1, story_time: "第一天", scene: "書房" },
  long_term_constraints: [],
  active_character_names: ["林晚"],
  continuity_risks: []
};

/** 只有位置、修訂與帳簿的 checkpoint：沒有 characters／foreshadow／timeline。 */
function positionOnly() {
  return {
    schema_version: 4,
    book_title: "測試書",
    last_committed_chapter: 3,
    imported_through_chapter: 0,
    state_revision: 7,
    context: CONTEXT
  };
}

const check = (document) => jsonSchema.validate(CHECKPOINT_SCHEMA, document, CHECKPOINT_SCHEMA, "$", REFS);

describe("tracking checkpoint schema", () => {
  it("passes a position-only ledger without living-state maps", () => {
    assert.deepEqual(check(positionOnly()), []);
  });

  it("still passes a legacy ledger that carries characters, foreshadow and timeline", () => {
    const legacy = positionOnly();
    legacy.characters = {
      林晚: {
        identity: "劍客", location: "書房", goal: "找劍", state: "清醒",
        abilities_resources: [], relationships: [], beliefs: ["知道 A"], open_threads: []
      }
    };
    legacy.foreshadow = {
      "p-1": { id: "p-1", summary: "斷劍的來歷", planted_chapter: 1, status: "pending", updated_chapter: 3 }
    };
    legacy.timeline = {
      "e-1": { id: "e-1", story_time: "第一天", objective_fact: "劍斷了", first_recorded_chapter: 1, updated_chapter: 3 }
    };
    assert.deepEqual(check(legacy), []);
  });

  it("fails a ledger without context", () => {
    const document = positionOnly();
    delete document.context;
    const errors = check(document);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /缺少必填 context/u);
  });

  it("fails a ledger with an unknown root key", () => {
    const document = positionOnly();
    document.character_snapshots = {};
    const errors = check(document);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /\$\.character_snapshots/u);
  });
});
