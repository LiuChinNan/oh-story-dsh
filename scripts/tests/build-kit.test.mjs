import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const keyTreeModule = require(resolve("packages/knowledge/oh-story/shared/scripts/key-tree.js"));
const { buildKeyTree, loadGlossary, loadPersonaMap } = keyTreeModule;

const BUNDLE = "packages/knowledge/oh-story";
const MODULE_CHARACTER = BUNDLE + "/shared/references/data/character.module.schema.json";
const rolesPath = (card) => BUNDLE + "/roles/" + card;

describe("build-kit persona map", () => {
  const map = loadPersonaMap();

  it("is the machine-readable persona-map/v1 block and covers the character module", () => {
    assert.equal(map.schema, "build-persona-map/v1");
    assert.ok(map.departments.length >= 10);
    assert.ok(map.covered_modules.includes("character"));
    for (const module of map.pending_modules) assert.notEqual(module, "character");
  });

  it("keeps one primary department per schema object", () => {
    const seen = new Map();
    for (const department of map.departments) {
      for (const object of department.objects ?? []) {
        assert.ok(!seen.has(object), "物件重複主責: " + object);
        seen.set(object, department.department);
      }
    }
  });

  it("only names cards that exist or are honestly planned", () => {
    for (const department of map.departments) {
      const exists = existsSync(rolesPath(department.card));
      if (department.status === "planned") continue;
      assert.ok(exists, "card 應存在: " + department.card);
    }
  });
});

describe("build-kit key-tree walker", () => {
  const glossary = loadGlossary();
  const personaMap = loadPersonaMap();
  const schema = JSON.parse(readFileSync(MODULE_CHARACTER, "utf8"));

  it("walks Character.Profile with zero unreviewed paths and no blocked department", () => {
    const tree = buildKeyTree({ schema, glossary, personaMap, scope: "/$defs/Character.Profile" });
    assert.deepEqual(tree.unreviewed, []);
    assert.deepEqual(tree.blocked, []);
    assert.ok(tree.departments.some((d) => d.department === "character-craft"));
    assert.ok(tree.departments.some((d) => d.department === "casting"));
    assert.ok(tree.departments.some((d) => d.department === "costume"));
  });

  it("reports planned departments as blocked instead of inventing persona", () => {
    const social = JSON.parse(readFileSync(BUNDLE + "/shared/references/data/social.module.schema.json", "utf8"));
    const tree = buildKeyTree({ schema: social, glossary, personaMap });
    assert.ok(tree.departments.some((d) => d.department === "producer"), "Faction 物件應落在 producer 部門");
    assert.deepEqual(tree.blocked, [], "draft 卡已存在，social module 不應 blocked");
    const plannedMap = JSON.parse(JSON.stringify(personaMap));
    const producer = plannedMap.departments.find((d) => d.department === "producer");
    producer.status = "planned";
    const blockedTree = buildKeyTree({ schema: social, glossary, personaMap: plannedMap });
    assert.deepEqual(blockedTree.blocked, [{ department: "producer", card: "showrunner.md", reason: "planned card not drafted" }]);
  });

  it("fails loudly on a glossary path that was never reviewed", () => {
    const emptyGlossary = { schemaVersion: 2, layer_order: [], fields: {} };
    const tree = buildKeyTree({ schema, glossary: emptyGlossary, personaMap });
    assert.ok(tree.unreviewed.length > 0, "缺條目的路徑必須整批列出");
  });

  it("is deterministic: same inputs, byte-identical output", () => {
    const first = JSON.stringify(buildKeyTree({ schema, glossary, personaMap, scope: "/$defs/Character.Profile" }));
    const second = JSON.stringify(buildKeyTree({ schema, glossary, personaMap, scope: "/$defs/Character.Profile" }));
    assert.equal(first, second);
  });
});
