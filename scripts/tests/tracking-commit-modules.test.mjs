import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

/**
 * The tracking kernel is split into io (filesystem and value primitives) and
 * model (normalizers). These tests pin the boundary without replaying the
 * tracking integration suites.
 */

const require = createRequire(import.meta.url);
const shared = resolve("packages/knowledge/oh-story/shared/scripts");
const io = require(`${shared}/tracking-io.js`);
const model = require(`${shared}/tracking-model.js`);
const views = require(`${shared}/tracking-views.js`);
const transaction = require(`${shared}/tracking-transaction.js`);
const { TrackingError } = require(`${shared}/tracking-commit-utils.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "tracking-modules-"));
  dirs.push(dir);
  return dir;
}

describe("tracking io", () => {
  it("writes atomically, creates the directory and normalizes CRLF", () => {
    const file = join(tempDir(), "nested", "state.json");
    io.atomicWriteText(file, JSON.stringify({ a: 1 }, null, 2).replaceAll("\n", "\r\n"));
    assert.deepEqual(io.readJson(file), { a: 1 });
  });

  it("reports malformed JSON as TrackingError", () => {
    const file = join(tempDir(), "broken.json");
    writeFileSync(file, "{ nope");
    assert.throws(() => io.readJson(file), TrackingError);
  });

  it("refuses a path whose parent is a file", () => {
    const dir = tempDir();
    const parent = join(dir, "parent");
    writeFileSync(parent, "x");
    assert.throws(() => io.atomicWriteText(join(parent, "child.json"), "{}"), Error);
  });
});

describe("tracking views", () => {
  it("exports the four entry points the commit path uses", () => {
    for (const name of ["planViews", "renderViews", "renderSnapshotDocument", "syncViews"]) {
      assert.equal(typeof views[name], "function", name);
    }
  });
});

describe("tracking transaction", () => {
  it("exports the write and check path", () => {
    for (const name of ["normalizeTransaction", "mergeTransaction", "applyTransaction", "checkProject", "draftTransaction"]) {
      assert.equal(typeof transaction[name], "function", name);
    }
  });
});

describe("tracking model", () => {
  it("exports the normalizers the write path uses", () => {
    for (const name of ["normalizeState", "normalizeSnapshot", "normalizeFactions", "normalizeWorld", "validateContextInput"]) {
      assert.equal(typeof model[name], "function", name);
    }
  });
});
