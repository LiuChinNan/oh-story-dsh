import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

// Guards the Markdown/JSON split of the Oh Story bundle. Every count comes from the inventory
// or the tree, never from a literal, so adding or converting a reference cannot silently pass.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const bundleRoot = join(repoRoot, "packages/knowledge/oh-story");
const inventory = JSON.parse(readFileSync(join(repoRoot, "scripts/data-md-inventory.json"), "utf8"));
const files = inventory.files;

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]
  );
}

function relativeFiles(suffix) {
  return walk(bundleRoot)
    .filter((path) => path.endsWith(suffix))
    .map((path) => relative(bundleRoot, path).split("\\").join("/"))
    .sort();
}

const markdownOnDisk = relativeFiles(".md");
const jsonOnDisk = relativeFiles(".json");

describe("Oh Story markdown data inventory", () => {
  it("assigns exactly one classification and disposition to every inventoried .md", () => {
    const seen = new Set();
    for (const entry of files) {
      assert.ok(!seen.has(entry.path), `duplicate inventory entry: ${entry.path}`);
      seen.add(entry.path);
      assert.ok(["data", "contract", "prose"].includes(entry.classification), `${entry.path}: ${entry.classification}`);
      assert.ok(["keep", "converted"].includes(entry.disposition), `${entry.path}: ${entry.disposition}`);
      assert.equal(
        entry.disposition,
        entry.classification === "data" ? "converted" : "keep",
        `${entry.path}: ${entry.classification} cannot be ${entry.disposition}`
      );
      assert.ok(entry.reason.length > 0, `${entry.path}: missing reason`);
      assert.ok(Number.isInteger(entry.headings) && entry.headings >= 0, `${entry.path}: headings`);
      assert.ok(Number.isInteger(entry.maxDepth) && entry.maxDepth >= 0, `${entry.path}: maxDepth`);
    }
  });

  it("covers the markdown that is still on disk exactly once", () => {
    const kept = files
      .filter((entry) => entry.disposition === "keep")
      .map((entry) => entry.path)
      .sort();
    assert.deepEqual(kept, markdownOnDisk);
  });

  it("gives every data file a valid .json sibling and no other file one", () => {
    for (const entry of files) {
      const jsonPath = entry.path.replace(/\.md$/u, ".json");
      if (entry.classification !== "data") {
        assert.ok(!existsSync(join(bundleRoot, jsonPath)), `${entry.path}: ${entry.classification} must stay markdown`);
        continue;
      }
      assert.equal(entry.jsonPath, jsonPath, `${entry.path}: jsonPath must keep the stem`);
      const target = join(bundleRoot, jsonPath);
      assert.ok(existsSync(target), `${entry.path}: missing ${jsonPath}`);
      assert.doesNotThrow(() => JSON.parse(readFileSync(target, "utf8")), `${entry.path}: invalid JSON`);
    }
  });

  it("has no .json output without an inventory entry", () => {
    const registered = new Set(files.filter((entry) => entry.jsonPath !== undefined).map((entry) => entry.jsonPath));
    const stems = new Set(files.map((entry) => entry.path));
    for (const jsonPath of jsonOnDisk) {
      // Pre-existing bundle JSON (manifest, package.json, story-sim data) has no markdown stem
      // and is outside this inventory; only JSON that replaces an inventoried .md is governed.
      if (!stems.has(jsonPath.replace(/\.json$/u, ".md"))) continue;
      assert.ok(registered.has(jsonPath), `unregistered JSON output: ${jsonPath}`);
    }
    for (const jsonPath of registered) {
      assert.ok(jsonOnDisk.includes(jsonPath), `inventory promises a missing JSON output: ${jsonPath}`);
    }
  });

  it("derives its totals instead of hard-coding them", () => {
    const derived = { md: files.length, data: 0, contract: 0, prose: 0, converted: 0, kept: 0 };
    for (const entry of files) {
      derived[entry.classification] += 1;
      derived[entry.disposition === "converted" ? "converted" : "kept"] += 1;
    }
    assert.deepEqual(inventory.totals, derived);
    assert.equal(derived.md, markdownOnDisk.length + derived.converted);
  });
});
