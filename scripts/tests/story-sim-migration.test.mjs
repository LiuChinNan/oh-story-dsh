import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { migrateKeys } = require(`${scripts}/migration.js`);

const workdirs = [];
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

function legacyFile(content) {
  const dir = mkdtempSync(join(tmpdir(), "story-sim-migrate-"));
  workdirs.push(dir);
  const file = join(dir, "state.json");
  writeFileSync(file, JSON.stringify(content, null, 2) + "\n");
  return file;
}

describe("legacy key migration", () => {
  it("reports pending changes without writing in dry-run", () => {
    const file = legacyFile({ adultOnly: true, chapterStart: 1, createdAt: "now" });
    const before = readFileSync(file, "utf8");
    const result = migrateKeys([file]);
    assert.equal(result.changed, 1);
    assert.equal(result.rows[0].action, "pending");
    assert.equal(readFileSync(file, "utf8"), before);
  });

  it("renames legacy keys on apply and is idempotent", () => {
    const file = legacyFile({ adultOnly: true, chapterStart: 1, createdAt: "now" });
    const applied = migrateKeys([file], { apply: true });
    assert.equal(applied.rows[0].action, "updated");
    const document = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(document.adult_only, true);
    assert.equal(document.chapter_start, 1);
    assert.equal(document.created_at, "now");
    assert.equal(migrateKeys([file]).changed, 0);
  });

  it("refuses a file that is not valid JSON", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-migrate-"));
    workdirs.push(dir);
    const file = join(dir, "broken.json");
    writeFileSync(file, "{ not json");
    assert.throws(() => migrateKeys([file]));
  });
});
