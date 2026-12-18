import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const adult = require(join(resolve("packages/knowledge/oh-story/skills/story-bible/scripts"), "adult.js"));

describe("adult gate", () => {
  it("normalizes every historical shape to one gating field", () => {
    assert.deepEqual(adult.adultGate({ adult_only: true }), { adult_only: true });
    assert.deepEqual(adult.adultGate({ gate: { adult_only: true } }), { adult_only: true });
    assert.deepEqual(adult.adultGate({ all_actors_adult: true }), { adult_only: true });
    assert.equal(adult.adultGate(undefined), undefined);
    assert.equal(adult.adultGate("nope"), undefined);
  });
});

describe("no new adult gate", () => {
  it("keeps adult.js to the book-level normalizer and fact address", () => {
    assert.deepEqual(Object.keys(adult).sort(), ["adultGate", "factAddress"]);
  });

  it("has no character-level age rule in the skill scripts", () => {
    const root = resolve("packages/knowledge/oh-story");
    const hits = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== "node_modules") walk(full);
          continue;
        }
        if (!entry.name.endsWith(".js")) continue;
        if (/adult-minor|adult-age-mismatch/u.test(readFileSync(full, "utf8"))) hits.push(full.slice(root.length + 1));
      }
    };
    walk(root);
    assert.deepEqual(hits, []);
  });
});

describe("adult fact address", () => {
  it("builds one address per entry and rejects empty parts", () => {
    assert.equal(adult.factAddress("sensitivity", "0123456789abcdef", "neck"), "sensitivity:0123456789abcdef/neck");
    assert.equal(adult.factAddress("cue", "0123456789abcdef", "c1"), "cue:0123456789abcdef/c1");
    assert.equal(adult.factAddress("sensitivity", "aya", "neck"), undefined);
    assert.equal(adult.factAddress("Sensitivity", "0123456789abcdef", "neck"), undefined);
    assert.equal(adult.factAddress("cue", "0123456789abcdef", ""), undefined);
  });
});
