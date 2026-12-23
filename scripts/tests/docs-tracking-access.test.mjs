import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, it } from "node:test";

const ROOT = resolve("packages/knowledge/oh-story");

/**
 * What agents must never be told again: grep the tracking files, or read the
 * retired Markdown views. The query interface is tracking_query.js.
 */
const FORBIDDEN = [
  "grep tracking/",
  "Grep tracking/",
  "tracking/context.md",
  "tracking/foreshadow.md",
  "tracking/timeline/author-truth",
  "tracking/timeline/reader-known",
];

function markdownFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      // references/data keeps the legacy name tables on purpose.
      if (entry.name === "data") continue;
      files.push(...markdownFiles(full));
    } else if (entry.name.endsWith(".md")) {
      files.push(full);
    }
  }
  return files;
}

describe("tracking documentation", () => {
  it("sends agents to tracking_query.js, not to grep or Markdown views", () => {
    const offences = [];
    for (const file of markdownFiles(ROOT)) {
      const where = relative(ROOT, file);
      const text = readFileSync(file, "utf8");
      for (const pattern of FORBIDDEN) {
        if (text.includes(pattern)) offences.push(`${where}: ${pattern}`);
      }
      for (const line of text.split("\n")) {
        if (/tracking\/characters\/[^\s`]*\.md/u.test(line)) offences.push(`${where}: ${line.trim()}`);
      }
    }
    assert.deepEqual(offences, []);
  });

  it("sends README readers to the living tracking state, not to context.json", () => {
    // `tracking/context.json` is a migration output: `tracking_migrate.js` writes it,
    // and nothing reads it back (`loadState()` overlays only the entry files on the
    // checkpoint, whose `context` section holds the living context). A README that
    // presents it as the current state sends every reader to a stale file.
    const readmes = ["README.md", "README_EN.md", "README_ZH_TW.md", "packages/dsh-plugin/README.md"];
    const offences = [];
    for (const file of readmes) {
      const text = readFileSync(file, "utf8");
      for (const pattern of ["tracking/context.json", "tracking/context.md"]) {
        if (text.includes(pattern)) offences.push(`${file}: ${pattern}`);
      }
    }
    assert.deepEqual(offences, []);
    for (const file of readmes.slice(0, 3)) {
      assert.ok(
        readFileSync(file, "utf8").includes("tracking/_tracking-state.json"),
        `${file} must point at the tracking checkpoint that actually holds the context`
      );
    }
  });
});
