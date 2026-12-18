import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const migrate = require(`${scripts}/bible-migrate.js`);

describe("bible migrate", () => {
  it("maps each setting group to its kind", () => {
    assert.deepEqual(migrate.KIND_BY_GROUP, { characters: "character", factions: "faction", world: "world" });
  });

  it("names the singleton files and their targets", () => {
    const premise = [...migrate.SINGLETONS].find((entry) => entry[0] === "premise");
    assert.deepEqual(premise, ["premise", "premise", "premise.json"]);
    assert.ok([...migrate.SINGLETONS].some((entry) => entry[0] === "style" && entry[1] === "prose-style"));
  });

  it("exports the migrate entry point", () => {
    for (const name of ["migrateSettings", "migrateOne"]) {
      assert.equal(typeof migrate[name], "function", name);
    }
  });
});
