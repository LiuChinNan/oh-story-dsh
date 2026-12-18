import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/shared/scripts");
const project = require(`${scripts}/wordcount-project.js`);
const { WordcountError } = require(`${scripts}/wordcount-utils.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), "wordcount-project-"));
  dirs.push(dir);
  return dir;
};

describe("wordcount project", () => {
  it("keeps the canonical book directory list", () => {
    assert.deepEqual(project.BOOK_DIRS, ["settings", "outline", "chapters", "tracking"]);
    assert.ok(project.BOOK_DIR_NAMES.every((name) => typeof name === "string" && !name.startsWith(".")));
  });

  it("returns the project itself when it already has story directories", () => {
    const root = temp();
    mkdirSync(join(root, "chapters"));
    assert.equal(project.resolveBookDir(root), root);
  });

  it("follows an .active-book marker inside the workspace", () => {
    const root = temp();
    mkdirSync(join(root, "book-a"));
    writeFileSync(join(root, ".active-book"), "book-a\n");
    assert.equal(project.resolveBookDir(root), join(root, "book-a"));
  });

  it("refuses a marker that points outside the workspace", () => {
    const root = temp();
    writeFileSync(join(root, ".active-book"), "../outside\n");
    assert.throws(() => project.resolveBookDir(root), WordcountError);
  });
});
