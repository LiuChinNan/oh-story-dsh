import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  fixtureBook,
  fixtureBookNames,
  trackingInitDocument,
  withAdoptableBook,
  withBookFixture,
  withFixtureBook,
  withTempBook,
} from "./helpers/book-fixtures.mjs";

// The checkpoint/legacy/tampered/missing-entry/untrusted-extra scenarios run against the
// base book and belong to its owner: see demo-fixture-sub-checkpoint-load.test.mjs.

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
    for (const expected of ["蟻后的前夜", "让你管账号，你高燃混剪炸全网"]) {
      assert.ok(names.includes(expected), expected);
    }
  });

  it("copies a named fixture and cleans it up", () => {
    let captured = null;
    withFixtureBook("蟻后的前夜", (book) => {
      captured = book;
      assert.ok(existsSync(join(book, "tracking/_tracking-state.json")));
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
