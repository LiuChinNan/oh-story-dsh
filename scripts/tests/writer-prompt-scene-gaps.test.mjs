import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

import { withTempBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const prompt = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/writer-prompt-assembly.js"));

function write(book, rel, value) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

const withBook = (run) => withTempBook("writer-prompt-gaps", run);

function checkpoint(book) {
  write(book, "tracking/_tracking-state.json", {
    schema_version: 4,
    book_title: "測試書",
    last_committed_chapter: 3,
    imported_through_chapter: 0,
    state_revision: 0,
    context: {
      position: { volume_start_chapter: 1 },
      long_term_constraints: [],
      active_character_names: [],
      continuity_risks: [],
    },
    manifest: [],
  });
}

describe("writer prompt scene gaps", () => {
  it("injects the misled and unaware gaps from the sequence projection", () => withBook((book) => {
    checkpoint(book);
    write(book, "tracking/facts/F001.json", {
      schema_version: 1, kind: "tracking-fact", id: "F001",
      sections: { fact_id: "F001", statement: "館長已死", truth: "true", reader: { reveal_state: "hidden", reveal_chapter: null } },
    });
    write(book, "tracking/facts/F002.json", {
      schema_version: 1, kind: "tracking-fact", id: "F002",
      sections: { fact_id: "F002", statement: "館長還活著", truth: "false", reader: { reveal_state: "revealed", reveal_chapter: 2 } },
    });
    write(book, "tracking/knowledge/B001.json", {
      schema_version: 1, kind: "tracking-knowledge", id: "B001",
      sections: { holder_id: "character:主角", fact_id: "F002", belief_state: "believes_true", learned_at: { chapter: 2 } },
    });
    write(book, "outline/sequence-001.json", {
      schema_version: 1, kind: "sequence", id: "seq-001", plot_event_ref: "plot-event:E1",
      parts: [{ label: "p", summary: "s", chapter_ids: [3] }],
      scenes: [{
        id: "s1", chapter: 3, order: 1, summary: "x", viewpoint_id: "character:主角",
        shows_fact_ids: ["fact:F002", "fact:F001"], withholds_fact_ids: [],
      }],
      chapter_budget: 1, word_budget: 800,
    });

    const gaps = prompt.sceneGapSection(book, 3);
    assert.equal(gaps.error, undefined);
    assert.equal(gaps.count, 3);
    assert.match(gaps.text, /視角相信了假事實：F002/);
    assert.match(gaps.text, /場景想給但讀者還沒看到：F001/);
    assert.match(gaps.text, /場景給出但視角不知道：F001/);
  }));

  it("returns null when the chapter has no sequence", () => withBook((book) => {
    checkpoint(book);
    assert.equal(prompt.sceneGapSection(book, 3), null);
  }));

  it("reports an unreadable project instead of throwing", () => withBook((book) => {
    const gaps = prompt.sceneGapSection(book, 3);
    assert.match(gaps.error, /tracking state/);
  }));
});
