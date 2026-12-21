import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { copyFixtureBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const trackingCommit = require(join(scripts, "tracking_commit.js"));

const BOOK = resolve("scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网");

describe("timeline entry ownership", () => {
  it("refuses a timeline entry whose kind is not tracking-event", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-timeline-"));
    try {
      copyFixtureBook(book, { book: BOOK });
      const dir = join(book, "tracking/timeline");
      const name = "not-an-event.json";
      writeFileSync(join(dir, name), JSON.stringify({
        schema_version: 1,
        kind: "tracking-timeline",
        id: name.slice(0, -5),
        origin: "tracking-commit",
        sections: { entries: {} },
      }, null, 2) + "\n");
      assert.throws(
        () => trackingCommit.overlayEntryFiles(book, { timeline: {} }, { allowLegacy: true }),
        /kind 不是 tracking-event/
      );
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("refuses two timeline entries with the same slug", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-timeline-"));
    try {
      copyFixtureBook(book, { book: BOOK });
      const dir = join(book, "tracking/timeline");
      const names = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
      assert.ok(names.length >= 2, "fixture needs at least two timeline entries");
      const target = JSON.parse(readFileSync(join(dir, names[0]), "utf8"));
      const source = JSON.parse(readFileSync(join(dir, names[1]), "utf8"));
      target.slug = source.slug;
      writeFileSync(join(dir, names[0]), JSON.stringify(target, null, 2) + "\n");
      assert.throws(
        () => trackingCommit.overlayEntryFiles(book, { timeline: {} }, { allowLegacy: true }),
        /slug 重複/
      );
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});
