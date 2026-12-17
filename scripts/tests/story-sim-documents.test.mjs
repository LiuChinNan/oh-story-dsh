import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { classifyDocumentPath, registryEntries } = require(`${scripts}/documents.js`);
const { SimError } = require(`${scripts}/story-sim-utils.js`);

const catalog = (overrides = {}) => ({
  traits: [], skills: [], factions: [], places: [], events: [], calendar: [], decisions: [], desires: [], intimacy: [],
  ...overrides,
});

describe("document classification", () => {
  it("keeps chapter prose as the Markdown exception", () => {
    for (const file of ["chapters/0001-開場.md", "book/manuscript.md"]) {
      assert.equal(classifyDocumentPath(file), "ManuscriptDocument", file);
    }
  });

  it("classifies other JSON and refuses unknown suffixes", () => {
    assert.equal(classifyDocumentPath("settings/world/world.json"), "JsonDocument");
    assert.equal(classifyDocumentPath("outline/volume-01.md"), null);
    assert.equal(classifyDocumentPath("notes.txt"), null);
  });
});

describe("catalog registry rows", () => {
  it("projects type, id, name and a stable md5, sorted", () => {
    const rows = registryEntries(catalog({
      traits: [{ id: "brave", name: "勇敢" }],
      skills: [{ id: "sword", name: "劍術" }],
    }));
    assert.deepEqual(rows.map((row) => [row.type, row.id, row.name]), [
      ["skill", "sword", "劍術"],
      ["trait", "brave", "勇敢"],
    ]);
    assert.match(rows[0].md5, /^[0-9a-f]{32}$/u);
  });

  it("refuses a duplicate display name inside one type", () => {
    assert.throws(
      () => registryEntries(catalog({ traits: [{ id: "a", name: "同名" }, { id: "b", name: "同名" }] })),
      SimError,
    );
  });
});
