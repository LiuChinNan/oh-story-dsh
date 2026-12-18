import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * Personal state is already addressed by x-tag: the file name is the
 * character_id and the readable character_slug is only a handle. This guards
 * that rule across every demo book.
 */

const fixtures = resolve("scripts/demo-fixtures");

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

const personal = walk(fixtures).filter((file) => /\/tracking\/personal\/[^/]+\.json$/.test(file));

describe("personal entry identity", () => {
  it("finds personal state files", () => {
    assert.ok(personal.length > 0);
  });

  it("names every file by its character_id and keeps a readable slug", () => {
    for (const file of personal) {
      const document = JSON.parse(readFileSync(file, "utf8"));
      const stem = basename(file, ".json");
      assert.match(stem, /^[0-9a-f]{16}$/u, file);
      assert.equal(document.character_id, stem, file);
      assert.ok(typeof document.character_slug === "string" && document.character_slug.length > 0, file);
    }
  });
});
