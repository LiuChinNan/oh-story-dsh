import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const prompt = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/build_writer_prompt.js"));

function write(book, rel, value) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "writer-prompt-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

describe("writer prompt timeline anchors", () => {
  it("reads timeline events from entry files when the ledger is a checkpoint", () => withBook((book) => {
    const entry = {
      schema_version: 1,
      kind: "tracking-event",
      id: "E001",
      origin: "tracking-commit",
      sections: {
        at: { chapter: 1, story_time: "第一天" },
        participants: [],
        fact: "密信被燒",
        reader: { reveal_status: "revealed", reveal_chapter: 1, belief: "讀者知道" },
        updated_at: { chapter: 1 },
      },
    };
    const entryText = JSON.stringify(entry, null, 2) + "\n";
    write(book, "tracking/timeline/E001.json", entry);
    write(book, "tracking/_tracking-state.json", {
      schema_version: 4,
      book_title: "測試書",
      last_committed_chapter: 3,
      imported_through_chapter: 0,
      state_revision: 1,
      context: {
        position: { volume_start_chapter: 1, story_time: "第三天" },
        long_term_constraints: [],
        active_character_names: [],
        continuity_risks: [],
      },
      manifest: [{
        path: "timeline/E001.json",
        kind: "tracking-event",
        id: "E001",
        sha256: createHash("sha256").update(entryText).digest("hex"),
      }],
    });

    const anchors = prompt.recentTimelineAnchors(book);
    assert.notEqual(anchors, null);
    assert.equal(anchors.count, 1);
    assert.match(anchors.text, /密信被燒/);
    assert.match(anchors.text, /第一天/);
  }));
});
