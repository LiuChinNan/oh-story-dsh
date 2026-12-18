import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const DATA = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const FACTION_SCHEMA = JSON.parse(readFileSync(resolve(DATA, "tracking-faction.schema.json"), "utf8"));
const CORE_SCHEMA = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const REFS = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": CORE_SCHEMA };

const check = (document) => jsonSchema.validate(FACTION_SCHEMA, document, FACTION_SCHEMA, "$", REFS);

function full() {
  return {
    schema_version: 1,
    kind: "tracking-faction",
    id: "1a4e0cd7e603be79",
    slug: "kendo",
    origin: "tracking-commit",
    sections: {
      stance: ["對學生會：公開敵對"],
      influence: 42,
      resources: ["劍道場", "校隊名額"],
      claims: ["校際賽代表權"],
      members: ["character:淺倉悠真:隊長", "character:白山実咲:經理"],
      relations: ["與文學社：合作"],
      open_threads: ["主將受傷"],
      secrets: ["暗中借用場地"],
      header: { title: "劍道社｜目前狀態", state_revision: 3, through_chapter: 12 },
      notes: { text: "作者備註" },
    },
  };
}

describe("tracking faction schema", () => {
  it("passes a full living-state document", () => {
    assert.deepEqual(check(full()), []);
  });

  it("passes a minimal envelope with empty sections", () => {
    assert.deepEqual(check({ schema_version: 1, kind: "tracking-faction", id: "1a4e0cd7e603be79", slug: "kendo", sections: {} }), []);
  });

  it("requires the sections object", () => {
    const document = full();
    delete document.sections;
    assert.ok(check(document).some((error) => /sections/u.test(error)));
  });

  it("rejects unknown root and section keys", () => {
    const root = full();
    root.extra = true;
    assert.ok(check(root).some((error) => /extra/u.test(error)));

    const section = full();
    section.sections.mood = "憤怒";
    assert.ok(check(section).some((error) => /mood/u.test(error)));
  });

  it("bounds influence and keeps list entries as strings", () => {
    const high = full();
    high.sections.influence = 101;
    assert.ok(check(high).length > 0);

    const wrong = full();
    wrong.sections.members = ["kendo", 42];
    assert.ok(check(wrong).length > 0);
  });

  it("closes the notes object", () => {
    const document = full();
    document.sections.notes.extra = "不該存在";
    assert.ok(check(document).length > 0);
  });
});
