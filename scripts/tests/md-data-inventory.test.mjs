import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";

import { classifyMarkdown, parseMarkdown } from "../md-data-to-json.mjs";

/**
 * Guards the Markdown/JSON split of the Oh Story bundle. The classification is
 * computed from the tree with the same rule the converter uses; there is no
 * committed snapshot to regenerate when a line moves.
 */

const bundleRoot = resolve("packages/knowledge/oh-story");

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)]
  );
}

const entries = walk(bundleRoot)
  .filter((file) => file.endsWith(".md"))
  .map((file) => {
    const path = relative(bundleRoot, file).split("\\").join("/");
    const parsed = parseMarkdown(readFileSync(file, "utf8"));
    return { path, parsed, ...classifyMarkdown(path, parsed) };
  })
  .sort((left, right) => left.path.localeCompare(right.path));

describe("Oh Story markdown data inventory", () => {
  it("classifies every Markdown file with a known class and a reason", () => {
    assert.ok(entries.length > 0);
    for (const entry of entries) {
      assert.ok(["data", "contract", "prose"].includes(entry.classification), `${entry.path}: ${entry.classification}`);
      assert.ok(entry.reason.length > 0, `${entry.path}: missing reason`);
    }
  });

  it("gives every data catalog a JSON sibling", () => {
    for (const entry of entries.filter((item) => item.classification === "data")) {
      const jsonPath = entry.path.replace(/\.md$/u, ".json");
      assert.ok(existsSync(join(bundleRoot, jsonPath)), `${entry.path}: missing ${jsonPath}`);
    }
  });

  it("never classifies chapter prose as data", () => {
    for (const entry of entries.filter((item) => /(^|\/)(chapters\/[^/]+|manuscript)\.md$/u.test(item.path))) {
      assert.notEqual(entry.classification, "data", entry.path);
    }
  });
});
