import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const trackingCommit = require(join(scripts, "tracking_commit.js"));

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-reader-projection-"));
  try {
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function writeFact(book, { factId, statement, revealState, revealChapter }) {
  const dir = join(book, "tracking", "facts");
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `${factId}.json`),
    `${JSON.stringify({
      schema_version: 1,
      kind: "tracking-fact",
      id: factId,
      sections: {
        fact_id: factId,
        statement,
        truth: "true",
        reader: { reveal_state: revealState, reveal_chapter: revealChapter, method: null },
      },
    }, null, 2)}\n`
  );
}

describe("reader belief projection", () => {
  it("projects the fact statement once revealed and the author note while hidden", () => withBook((book) => {
    trackingCommit.initialize(book, {
      ...trackingInitDocument(),
      last_chapter: 2,
      timeline_events: [{
        id: "E001",
        story_time: "第一天",
        objective_fact: "密信被藏进書架",
        reader_note: "讀者以為那是舊帳本",
        reveals: [{ fact_id: "fact:F001", audience: "reader" }],
        reveal_status: "未揭示",
        reveal_chapter: null,
        characters: [],
      }],
    });
    writeFact(book, { factId: "F001", statement: "密信藏在書架第三層", revealState: "hidden", revealChapter: null });

    let state = trackingCommit.loadState(book);
    assert.equal(state.timeline.E001.reader_belief, "讀者以為那是舊帳本");
    assert.equal(state.timeline.E001.reader_note, "讀者以為那是舊帳本");
    assert.equal(state.timeline.E001.reveal_status, "未揭示");

    writeFact(book, { factId: "F001", statement: "密信藏在書架第三層", revealState: "revealed", revealChapter: 2 });
    state = trackingCommit.loadState(book);
    assert.equal(state.timeline.E001.reader_belief, "密信藏在書架第三層");
    assert.equal(state.timeline.E001.reveal_status, "已揭示");
    assert.equal(state.timeline.E001.reveal_chapter, 2);
  }));

  it("falls back to the objective fact when a hidden event has no note", () => withBook((book) => {
    trackingCommit.initialize(book, {
      ...trackingInitDocument(),
      last_chapter: 1,
      timeline_events: [{
        id: "E001",
        story_time: "第一天",
        objective_fact: "劍斷了",
        reveals: [],
        reveal_status: "未揭示",
        reveal_chapter: null,
        characters: [],
      }],
    });
    const state = trackingCommit.loadState(book);
    assert.equal(state.timeline.E001.reader_belief, "劍斷了");
    assert.equal(state.timeline.E001.reader_note, "");
  }));
});
