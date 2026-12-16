import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * The shared-asset copier is the only writer of the per-skill copies. These tests run it against
 * a temporary tree, so the real bundle is never mutated, and prove the three findings plus the
 * apply rule: only declared consumers receive a copy.
 */

const SCRIPT = resolve("scripts/sync-shared-assets.mjs");
const workdirs = [];

function tree() {
  const root = mkdtempSync(join(tmpdir(), "shared-assets-"));
  workdirs.push(root);
  const bundle = join(root, "packages", "knowledge", "oh-story");
  mkdirSync(join(bundle, "shared", "scripts"), { recursive: true });
  mkdirSync(join(bundle, "skills", "a", "scripts"), { recursive: true });
  mkdirSync(join(bundle, "skills", "b", "scripts"), { recursive: true });
  writeFileSync(join(bundle, "shared", "scripts", "foo.js"), "export const x = 1;\n");
  writeFileSync(
    join(bundle, "shared", "manifest.json"),
    JSON.stringify({ schemaVersion: 1, assets: [{ file: "scripts/foo.js", consumers: ["a", "b"] }] }, null, 2) + "\n"
  );
  writeFileSync(join(bundle, "skills", "a", "scripts", "foo.js"), "export const x = 1;\n");
  return root;
}

function run(root, ...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], {
    env: { ...process.env, OH_STORY_SYNC_ROOT: root },
    encoding: "utf8",
  });
}

after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

describe("shared asset materialization", () => {
  it("reports a missing copy for a declared consumer", () => {
    const root = tree();
    const result = run(root, "--check");
    assert.equal(result.status, 1);
    assert.match(result.stdout, /missing-copy {2}scripts\/foo\.js {2}b/u);
  });

  it("apply creates only the declared copies", () => {
    const root = tree();
    assert.equal(run(root, "--apply").status, 0);
    assert.ok(existsSync(join(root, "packages/knowledge/oh-story/skills/b/scripts/foo.js")));
    assert.equal(run(root, "--check").status, 0);
  });

  it("reports drift and apply restores the source bytes", () => {
    const root = tree();
    writeFileSync(join(root, "packages/knowledge/oh-story/skills/a/scripts/foo.js"), "export const x = 2;\n");
    const check = run(root, "--check");
    assert.equal(check.status, 1);
    assert.match(check.stdout, /drift {2}scripts\/foo\.js {2}a/u);
    assert.equal(run(root, "--apply").status, 0);
    assert.equal(
      readFileSync(join(root, "packages/knowledge/oh-story/skills/a/scripts/foo.js"), "utf8"),
      "export const x = 1;\n"
    );
  });

  it("reports an orphan copy and never rewrites it", () => {
    const root = tree();
    mkdirSync(join(root, "packages/knowledge/oh-story/skills/c/scripts"), { recursive: true });
    writeFileSync(join(root, "packages/knowledge/oh-story/skills/c/scripts/foo.js"), "export const x = 9;\n");
    const check = run(root, "--check");
    assert.equal(check.status, 1);
    assert.match(check.stdout, /orphan-copy {2}scripts\/foo\.js {2}c/u);
    assert.equal(run(root, "--apply").status, 0);
    assert.equal(
      readFileSync(join(root, "packages/knowledge/oh-story/skills/c/scripts/foo.js"), "utf8"),
      "export const x = 9;\n",
      "an undeclared consumer is never rewritten"
    );
  });

  it("without a mode prints the dry-run plan and writes nothing", () => {
    const root = tree();
    const result = run(root);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /dry run: 1 copy\(ies\) planned/u);
    assert.ok(!existsSync(join(root, "packages/knowledge/oh-story/skills/b/scripts/foo.js")));
  });
});
