import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-analyze/scripts");
const commands = require(`${scripts}/analysis-run-commands.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("analysis run commands", () => {
  it("measures a cache file by its bytes", () => {
    const dir = mkdtempSync(join(tmpdir(), "analysis-commands-"));
    dirs.push(dir);
    const file = join(dir, "cache.md");
    writeFileSync(file, "abc");
    assert.equal(commands.fileSize(file), 3);
  });

  it("exports the command entry points the CLI dispatches", () => {
    for (const name of ["commitCommand", "repairCommand", "splitCommand", "markStageCommand", "digestCommand"]) {
      assert.equal(typeof commands[name], "function", name);
    }
  });
});
