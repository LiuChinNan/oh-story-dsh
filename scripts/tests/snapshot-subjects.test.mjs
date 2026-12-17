import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const snapshot = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/snapshot.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const DATA = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const SNAPSHOT_SCHEMA = JSON.parse(readFileSync(resolve(DATA, "snapshot.schema.json"), "utf8"));
const CORE_SCHEMA = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const REFS = { "oh-story/core/v1": CORE_SCHEMA };

const check = (document) => jsonSchema.validate(SNAPSHOT_SCHEMA, document, SNAPSHOT_SCHEMA, "$", REFS);

function faction() {
  return {
    schema_version: 1,
    kind: "tracking-faction",
    id: "kendo",
    origin: "tracking-commit",
    sections: {
      stance: ["對學生會：公開敵對"],
      influence: 42,
      members: ["character:淺倉悠真:隊長"],
      secrets: ["暗中借用場地"],
      header: { title: "劍道社｜目前狀態", state_revision: 3, through_chapter: 12 },
      notes: { text: "作者備註" },
    },
  };
}

function world() {
  return {
    schema_version: 1,
    kind: "tracking-world",
    id: "main",
    origin: "tracking-commit",
    sections: {
      facts: [{ id: "W1", statement: "魔法存在", reveal_status: "已揭示", reveal_chapter: 2 }],
      institutions: ["王立學院"],
      header: { title: "世界｜目前狀態", state_revision: 7, through_chapter: 12 },
    },
  };
}

describe("snapshot subjects", () => {
  it("projects a faction entry into Faction.State", () => {
    const document = snapshot.projectSubjectSnapshot(faction(), { volume: 1 });
    assert.equal(document.subject, "faction:kendo");
    assert.equal(document.volume, 1);
    assert.equal(document.chapter, 12);
    assert.equal(document.revision, 3);
    assert.equal(document.state.length, 1);
    assert.equal(document.state[0].class_name, "Faction.State");
    assert.equal(document.state[0].value.influence, 42);
    assert.equal(document.state[0].value.header, undefined);
    assert.equal(document.state[0].value.notes, undefined);
    assert.deepEqual(check(document), []);
  });

  it("projects a world entry into World.State", () => {
    const document = snapshot.projectSubjectSnapshot(world(), { volume: 2, chapter: 20 });
    assert.equal(document.subject, "world:main");
    assert.equal(document.volume, 2);
    assert.equal(document.chapter, 20);
    assert.equal(document.revision, 7);
    assert.equal(document.state[0].class_name, "World.State");
    assert.equal(document.state[0].value.facts[0].id, "W1");
    assert.deepEqual(check(document), []);
  });

  it("refuses an unsupported document and a missing chapter", () => {
    assert.throws(() => snapshot.projectSubjectSnapshot({ kind: "tracking-character", id: "a", sections: {} }, { volume: 1 }), /不支援/);
    const withoutHeader = faction();
    delete withoutHeader.sections.header;
    assert.throws(() => snapshot.projectSubjectSnapshot(withoutHeader, { volume: 1 }), /through_chapter/);
  });
});
