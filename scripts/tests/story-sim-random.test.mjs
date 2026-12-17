import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The seeded helpers were extracted from story-sim.js so NPC generation and
 * volume planning share one deterministic source. These tests pin the module
 * boundary, not the whole simulator.
 */

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { createRng, pick, randInt, shuffle } = require(`${scripts}/story-sim-random.js`);
const { isInt, isObject } = require(`${scripts}/story-sim-utils.js`);

const sequence = (seed, count) => {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng());
};

describe("seeded random helpers", () => {
  it("replays the same sequence for the same seed", () => {
    assert.deepEqual(sequence(7, 5), sequence(7, 5));
  });

  it("diverges for a different seed", () => {
    assert.notDeepEqual(sequence(7, 5), sequence(8, 5));
  });

  it("keeps randInt inside the inclusive range", () => {
    const rng = createRng(11);
    for (let index = 0; index < 100; index += 1) {
      const value = randInt(rng, 3, 9);
      assert.ok(isInt(value) && value >= 3 && value <= 9, String(value));
    }
  });

  it("picks a member and shuffles without mutating the input", () => {
    const rng = createRng(3);
    const items = ["a", "b", "c", "d"];
    assert.ok(items.includes(pick(rng, items)));
    const shuffled = shuffle(rng, items);
    assert.deepEqual([...shuffled].sort(), items);
    assert.deepEqual(items, ["a", "b", "c", "d"]);
  });
});

describe("shape helpers", () => {
  it("separates plain objects from arrays and null", () => {
    assert.equal(isObject({}), true);
    assert.equal(isObject([]), false);
    assert.equal(isObject(null), false);
  });

  it("accepts only integers", () => {
    assert.equal(isInt(1), true);
    assert.equal(isInt(1.5), false);
    assert.equal(isInt("1"), false);
  });
});
