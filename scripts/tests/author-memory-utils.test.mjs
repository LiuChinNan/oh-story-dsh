import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const utils = require(`${scripts}/author-memory-utils.js`);
const { AuthorMemoryError } = require(`${scripts}/author-memory-contract.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("author memory utils", () => {
  it("round-trips a JSON file through the atomic writer", () => {
    const dir = mkdtempSync(join(tmpdir(), "author-memory-"));
    dirs.push(dir);
    const file = join(dir, "nested", "state.json");
    utils.atomicWriteText(file, JSON.stringify({ b: 2, a: 1 }));
    assert.deepEqual(utils.readJson(file), { b: 2, a: 1 });
    assert.equal(utils.exists(file), true);
  });

  it("sorts keys deeply and serializes with a trailing newline", () => {
    const sorted = utils.sortKeysDeep({ b: { z: 1, a: 2 }, a: 1 });
    assert.deepEqual(Object.keys(sorted), ["a", "b"]);
    assert.deepEqual(Object.keys(sorted.b), ["a", "z"]);
    assert.match(utils.jsonPayload({ a: 1 }), /\n$/u);
  });

  it("raises AuthorMemoryError for a failed condition or an unknown key", () => {
    assert.throws(() => utils.requireCondition(false, "不行"), AuthorMemoryError);
    assert.doesNotThrow(() => utils.requireCondition(true, "不行"));
    assert.throws(() => utils.requireKnownKeys({ a: 1, b: 2 }, new Set(["a"]), "doc"), AuthorMemoryError);
  });
});
