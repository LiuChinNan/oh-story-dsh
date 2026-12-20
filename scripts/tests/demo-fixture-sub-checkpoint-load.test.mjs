import assert from "node:assert/strict";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The checkpoint-load subfeature on a complete small book: the chapter-13 ledger
 * of 蟻后的前夜 loads, passes the strict check with zero drift, and its defensive
 * lines (active-character snapshots, entry MD5s) still fail loudly when broken.
 * The book also carries the documented entropy expansion (an added 7th character
 * and a three-chapter added arc), so a future trim back to a one-chapter slice
 * fails the counts.
 */
import { assertBaseBook, MINATSU, readJson } from "./helpers/sub-book.mjs";

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-sub-checkpoint-load");
const require = createRequire(import.meta.url);
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-cp-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

function cli(command, book, extra = []) {
  return spawnSync(
    process.execPath,
    [resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"), command, "--project", resolve(book), ...extra],
    { encoding: "utf8" }
  );
}

describe("checkpoint-load fixture: loading the chapter-13 ledger of a small complete book", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("loads a checkpoint with seven characters, nineteen events and fourteen promises", () => {
    const state = trackingCommit.loadState(FIXTURE);
    assert.equal(state.last_committed_chapter, 13);
    assert.equal(state.state_revision, 27);
    assert.equal(Object.keys(state.characters).length, 7, "六個來源角色＋霧崎千夏");
    assert.ok(state.characters[MINATSU]);
    assert.equal(Object.keys(state.foreshadow).length, 14);
    assert.equal(Object.keys(state.timeline).length, 19);
    assert.equal(state.manifest.length, 40);
  });

  it("passes the strict check and the view sync with zero drift", () => {
    const check = cli("check", FIXTURE, ["--strict"]);
    assert.equal(check.status, 0, check.stdout + check.stderr);
    assert.deepEqual(JSON.parse(check.stdout).warnings, []);
    assert.deepEqual(JSON.parse(check.stdout).drift_warnings, []);
    const sync = cli("sync-views", FIXTURE);
    assert.equal(sync.status, 0, sync.stderr);
    assert.deepEqual(JSON.parse(sync.stdout).rows, [], "派生視圖與條目檔零漂移");
  });

  it("keeps loading when the kept prose is removed: the ledger never needed it", () => {
    const dir = copyFixture();
    rmSync(join(dir, "chapters"), { recursive: true, force: true });
    const state = trackingCommit.loadState(dir);
    assert.equal(state.last_committed_chapter, 13);
    const check = cli("check", dir, ["--strict"]);
    assert.equal(check.status, 0, check.stdout + check.stderr);
  });

  it("still fails when an active character entry is missing", () => {
    const dir = copyFixture();
    for (const id of [MINATSU, "d14a0345d6a41c15"]) {
      const copy = copyFixture();
      rmSync(join(copy, `tracking/characters/${id}.json`));
      assert.throws(() => trackingCommit.loadState(copy), /has no current snapshot/u, id);
      const check = cli("check", copy, ["--strict"]);
      assert.equal(check.status, 2, id);
    }
  });

  it("still drops an entry whose bytes were flipped, and the strict check reports drift", () => {
    const dir = copyFixture();
    const row = readJson(FIXTURE, "tracking/_tracking-state.json").manifest.find((item) => item.kind === "tracking-promise");
    const doc = readJson(dir, "tracking", row.path);
    doc.sections.summary += "。";
    writeFileSync(join(dir, "tracking", row.path), `${JSON.stringify(doc, null, 2)}\n`);
    const state = trackingCommit.loadState(dir);
    assert.equal(Object.keys(state.foreshadow).length, 13, "摘要對不上的條目會被排除");
    const check = cli("check", dir, ["--strict"]);
    assert.equal(check.status, 2);
    assert.match(check.stdout + check.stderr, /drift|missing|differs/u);
  });
});
