import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const data = resolve("packages/knowledge/oh-story/skills/story-long-write/references/data/presets");
const lint = require(join(scripts, "story-lint.js"));

const read = (name) => JSON.parse(readFileSync(join(data, name), "utf8"));
const schema = read("presets.schema.json");
const structures = read("structures.json");
const keys = read("keys.json");

describe("presets data contract", () => {
  it("ships a valid structures and keys document", () => {
    assert.deepEqual(lint.validatePresets(structures, keys, schema), []);
  });

  it("keeps the eight source structures", () => {
    assert.deepEqual(
      structures.structures.map((item) => item.id),
      [
        "battle-duel",
        "build-and-release",
        "kishotenketsu",
        "long-climax",
        "mystery-reveal",
        "short-punchy",
        "slice-of-life",
        "three-act",
      ],
    );
  });

  it("has beats that add up to a full chapter", () => {
    for (const structure of structures.structures) {
      const total = structure.beats.reduce((sum, beat) => sum + beat.share, 0);
      assert.equal(total, 100, structure.id);
    }
  });

  it("keeps the migrated key tables at their source size", () => {
    assert.equal(Object.keys(keys.json.keys).length, 153);
    assert.equal(keys.json.native.length, 12);
    assert.equal(keys.frontmatter.pairs.length, 26);
    assert.equal(Object.keys(keys.tables.metrics).length, 13);
    assert.equal(Object.keys(keys.tables.fingerprint).length, 14);
    assert.equal(Object.keys(keys.tables.dna).length, 19);
    assert.equal(Object.keys(keys.tables.skeleton).length, 21);
    assert.equal(Object.keys(keys.tables.excluded).length, 4);
  });

  it("reports OK for the shipped files", () => {
    assert.equal(lint.checkPresets().status, "OK");
  });
});

describe("presets linter", () => {
  it("rejects beats that do not fill 100 percent", () => {
    const broken = JSON.parse(JSON.stringify(structures));
    broken.structures[0].beats[0].share += 5;
    const errors = lint.validatePresets(broken, keys, schema);
    assert.ok(errors.some((item) => /合計必須是 100/.test(item.message)));
  });

  it("rejects a duplicate structure id", () => {
    const broken = JSON.parse(JSON.stringify(structures));
    broken.structures[1].id = broken.structures[0].id;
    const errors = lint.validatePresets(broken, keys, schema);
    assert.ok(errors.some((item) => /id 重複/.test(item.message)));
  });

  it("rejects a JSON key that collides with a native workbench key", () => {
    const broken = JSON.parse(JSON.stringify(keys));
    broken.json.native.push(Object.keys(broken.json.keys)[0]);
    const errors = lint.validatePresets(structures, broken, schema);
    assert.ok(errors.some((item) => /原生鍵相撞/.test(item.message)));
  });

  it("rejects two source keys that map to one English key in a data table", () => {
    const broken = JSON.parse(JSON.stringify(keys));
    const table = broken.tables.metrics;
    const english = Object.values(table)[0];
    table["另一個中文指標"] = english;
    const errors = lint.validatePresets(structures, broken, schema);
    assert.ok(errors.some((item) => /同一個英文鍵對到多個來源/.test(item.message)));
  });

  it("rejects a value kind whose Chinese key is not in the JSON key map", () => {
    const broken = JSON.parse(JSON.stringify(keys));
    broken.json.value_kinds["不存在的鍵"] = "role";
    const errors = lint.validatePresets(structures, broken, schema);
    assert.ok(errors.some((item) => /列舉值的中文鍵不在 json.keys/.test(item.message)));
  });
});
