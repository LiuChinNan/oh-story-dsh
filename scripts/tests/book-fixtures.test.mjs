import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath, URL } from "node:url";

import {
  BASE_BOOK,
  fixtureBook,
  fixtureBookNames,
  readCheckpoint,
  scenarioEntryPath,
  trackingInitDocument,
  withAdoptableBook,
  withBookFixture,
  withFixtureBook,
  withTempBook,
} from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const trackingCommit = require(fileURLToPath(
  new URL("../../packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js", import.meta.url)
));

// manifest kind 對應到底账在記憶體中的表。
const STATE_MAP_BY_KIND = {
  "tracking-character": "characters",
  "tracking-promise": "foreshadow",
  "tracking-event": "timeline",
  "tracking-faction": "factions",
  "tracking-world": "world",
};

function manifestRowFor(book, relative) {
  const row = readCheckpoint(book).manifest.find((item) => item.path === relative);
  assert.ok(row, `manifest should still list ${relative}`);
  return row;
}

function subjectOf(book, relative) {
  const row = manifestRowFor(book, relative);
  const stateMap = STATE_MAP_BY_KIND[row.kind];
  assert.ok(stateMap, `unknown manifest kind ${row.kind}`);
  // 主帳 key 是 slug；檔名與 manifest 記的是 x-tag 身分。
  let entry = null;
  try {
    entry = JSON.parse(readFileSync(join(book, "tracking", relative), "utf8"));
  } catch {
    // The missing-entry scenario deliberately removes the file; its x-tag name is the only handle left.
  }
  const subject = typeof entry?.id === "string" && entry.id !== "" ? entry.id : basename(relative, ".json");
  if (entry?.id !== undefined) assert.equal(row.id, entry.id);
  return { stateMap, subject };
}

describe("book fixture kit derived from the demo book", () => {
  it("checkpoint 場景原樣載入：第一章與兩名角色", async () => {
    await withBookFixture("checkpoint", (book) => {
      assert.ok(existsSync(BASE_BOOK));
      const state = trackingCommit.loadState(book);
      assert.equal(state.last_committed_chapter, 1);
      assert.deepEqual(Object.keys(state.characters).sort(), ["4a230e02c58f020c", "d14a0345d6a41c15"].sort());
      assert.equal(Object.keys(state.factions).length, 1);
      assert.equal(Object.keys(state.world).length, 1);
    });
  });

  it("legacy 場景無 manifest 時拒絕，allowLegacy 依 origin 取回同樣兩名角色", async () => {
    await withBookFixture("legacy", (book) => {
      assert.equal(readCheckpoint(book).manifest, undefined);
      assert.throws(() => trackingCommit.loadState(book), /no manifest/);
      const state = trackingCommit.loadState(book, { allowLegacy: true });
      assert.equal(Object.keys(state.characters).length, 2);
      assert.equal(state.last_committed_chapter, 1);
    });
  });

  it("tampered 場景一個位元組改動讓該條目被排除，載入仍成功", async () => {
    await withBookFixture("tampered", (book) => {
      const target = scenarioEntryPath(book);
      const { stateMap, subject } = subjectOf(book, target);
      const state = trackingCommit.loadState(book);
      assert.equal(state[stateMap][subject], undefined, `${subject} should be dropped from ${stateMap}`);
      // 其餘同類條目不受影響，證明只有摘要對不上的那一條被排除。
      const remaining = Object.keys(state[stateMap]);
      const listed = readCheckpoint(book).manifest
        .filter((row) => STATE_MAP_BY_KIND[row.kind] === stateMap)
        .map((row) => {
          const entry = JSON.parse(readFileSync(join(book, "tracking", row.path), "utf8"));
          return entry.id ?? row.id;
        });
      assert.deepEqual(remaining.sort(), listed.filter((id) => id !== subject).sort());
    });
  });

  it("missing-entry 場景缺檔不丟錯，該主體缺席", async () => {
    await withBookFixture("missing-entry", (book) => {
      const target = scenarioEntryPath(book);
      const { stateMap, subject } = subjectOf(book, target);
      const state = trackingCommit.loadState(book);
      assert.equal(state[stateMap][subject], undefined, `${subject} should be absent from ${stateMap}`);
    });
  });

  it("untrusted-extra 場景未被 manifest 登記的角色即使帶 origin 也不被採信", async () => {
    await withBookFixture("untrusted-extra", (book) => {
      const state = trackingCommit.loadState(book);
      assert.equal(state.characters.新角色, undefined);
      // 原有兩名角色不受影響。
      assert.equal(Object.keys(state.characters).length, 2);
    });
  });
});

describe("withBookFixture 清理暫存目錄", () => {
  it("回調正常結束後刪除暫存目錄", async () => {
    let captured = null;
    await withBookFixture("checkpoint", (book) => {
      captured = book;
      assert.ok(existsSync(book));
    });
    assert.ok(captured);
    assert.ok(!existsSync(captured), "temp dir should be removed after the callback returns");
  });

  it("回拋擲例外時同樣刪除暫存目錄並原樣傳播例外", async () => {
    let captured = null;
    await assert.rejects(
      withBookFixture("checkpoint", (book) => {
        captured = book;
        throw new Error("fixture-callback-failed");
      }),
      /fixture-callback-failed/
    );
    assert.ok(captured);
    assert.ok(!existsSync(captured), "temp dir should be removed even when the callback throws");
  });
});

describe("adoptable book", () => {
  it("carries a minimal valid tracking init document", () => {
    assert.deepEqual(Object.keys(trackingInitDocument()).sort(), [
      "book_title", "character_snapshots", "context", "foreshadow", "last_chapter", "schema_version", "timeline_events",
    ]);
  });

  it("builds a usable adopt book and removes it afterwards", () => {
    let captured = null;
    withAdoptableBook(({ book, record, transaction, chapterPath, newText }) => {
      captured = book;
      assert.equal(readFileSync(chapterPath, "utf8"), "舊的正文。\n");
      assert.match(record.id, /^prop-/);
      assert.equal(transaction.chapter, 1);
      assert.equal(newText, "新的正文。\n");
    });
    assert.ok(captured);
    assert.equal(existsSync(captured), false);
  });
});

describe("fixture registry", () => {
  it("lists every story fixture directory on disk", () => {
    const names = fixtureBookNames();
    for (const expected of ["antqueen-trimmed", "蟻后的前夜", "让你管账号，你高燃混剪炸全网"]) {
      assert.ok(names.includes(expected), expected);
    }
  });

  it("copies a named fixture and cleans it up", () => {
    let captured = null;
    withFixtureBook("antqueen-trimmed", (book) => {
      captured = book;
      assert.ok(existsSync(join(book, "tracking/personal/d14a0345d6a41c15.json")));
    });
    assert.ok(captured);
    assert.equal(existsSync(captured), false);
  });

  it("refuses an unknown fixture name", () => {
    assert.throws(() => fixtureBook("nope"), /unknown story fixture/);
  });
});

describe("withTempBook", () => {
  it("removes the directory after a throw", () => {
    let captured = null;
    assert.throws(() => withTempBook("temp-book", (book) => {
      captured = book;
      throw new Error("boom");
    }), /boom/);
    assert.ok(captured);
    assert.equal(existsSync(captured), false);
  });
});
