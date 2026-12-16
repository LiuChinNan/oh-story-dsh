import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

/**
 * The per-skill copies of shared assets are generated. This policy test keeps them out of Git:
 * every declared consumer path is ignored and untracked, while a skill-owned file that merely
 * shares a name with an old shared asset stays visible.
 */

const root = resolve(import.meta.dirname, "..", "..");
const manifest = JSON.parse(
  readFileSync(join(root, "packages/knowledge/oh-story/shared/manifest.json"), "utf8")
);

const isIgnored = (relativePath) =>
  spawnSync("git", ["check-ignore", "--quiet", relativePath], { cwd: root }).status === 0;

const copyPath = (consumer, file) =>
  join("packages/knowledge/oh-story/skills", consumer, file);

test("every declared shared copy is generated and ignored", () => {
  for (const asset of manifest.assets) {
    for (const consumer of asset.consumers) {
      const relativePath = copyPath(consumer, asset.file);
      assert.ok(isIgnored(relativePath), relativePath + " must be ignored, not committed");
    }
  }
});

test("skill-owned files are not swallowed by the generated-copy rules", () => {
  for (const relativePath of [
    "packages/knowledge/oh-story/skills/story-long-write/references/data/storyboard.schema.json",
    "packages/knowledge/oh-story/skills/story-bible/scripts/adult.js",
    "packages/knowledge/oh-story/skills/story-long-write/scripts/grant-condition.js",
  ]) {
    assert.equal(isIgnored(relativePath), false, relativePath + " is skill-owned");
  }
});
