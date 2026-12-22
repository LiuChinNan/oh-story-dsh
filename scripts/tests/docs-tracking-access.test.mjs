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
});
