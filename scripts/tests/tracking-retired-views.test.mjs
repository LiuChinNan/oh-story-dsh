import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

import { copyFixtureBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const trackingCommit = require(join(scripts, "tracking_commit.js"));

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-retired-views-"));
  try {
    copyFixtureBook(book);
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function write(book, relative) {
  const file = join(book, "tracking", relative);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "legacy view\n");
  return file;
}

describe("retired tracking views", () => {
  it("sync-views deletes every Markdown view and the strict check turns green", () => withBook((book) => {
    const state = trackingCommit.loadState(book);
    const name = Object.keys(state.characters)[0];
    const retired = [
      write(book, "context.md"),
      write(book, "foreshadow.md"),
      write(book, "timeline/author-truth.md"),
      write(book, "timeline/reader-known.md"),
      write(book, `characters/${name}.md`),
    ];
    assert.throws(
      () => trackingCommit.checkProject(book, { strict: true }),
      /retired tracking files are not supported/u
    );

    trackingCommit.syncViews(book, { apply: true });

    for (const file of retired) assert.equal(existsSync(file), false, file);
    assert.doesNotThrow(() => trackingCommit.checkProject(book, { strict: true }));
  }));
});
