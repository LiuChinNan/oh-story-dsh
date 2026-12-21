import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
import { readCheckpoint, scenarioEntryPath, withBookFixture } from "./helpers/book-fixtures.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-checkpoint-load");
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
    assert.equal(state.state_revision, 42, "五章以自身正文與 Record 重做：先五筆預填交易、再五筆重提交，最終修訂 32+10");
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

// manifest kind 對應到底账在記憶體中的表。
const STATE_MAP_BY_KIND = {
  "tracking-character": "characters",
  "tracking-promise": "foreshadow",
  "tracking-event": "timeline",
  "tracking-faction": "factions",
  "tracking-world": "world",
};

function subjectOf(book, relative) {
  const row = readCheckpoint(book).manifest.find((item) => item.path === relative);
  assert.ok(row, `manifest should still list ${relative}`);
  const stateMap = STATE_MAP_BY_KIND[row.kind];
  assert.ok(stateMap, `unknown manifest kind ${row.kind}`);
  // 主帳 key 是 slug（角色條目的 slug 就是 x-tag）；檔名與 manifest 記的是 x-tag 身分。
  // 被排除的主體一律以它在條目檔裡的 slug 為準；missing-entry 已刪檔時退回 manifest 的 id。
  const entry = JSON.parse(readFileSync(join(FIXTURE, "tracking", relative), "utf8"));
  assert.equal(row.id, entry.id);
  const subject = typeof entry.slug === "string" && entry.slug !== "" ? entry.slug : entry.id;
  assert.ok(subject, `no usable subject handle for ${relative}`);
  return { stateMap, subject };
}

function listedSubjects(book, stateMap) {
  // 以正本（未變異的 fixture）讀出同類條目的全部主帳 key；變異只發生在暫存副本。
  return readCheckpoint(book).manifest
    .filter((row) => STATE_MAP_BY_KIND[row.kind] === stateMap)
    .map((row) => {
      const entry = JSON.parse(readFileSync(join(FIXTURE, "tracking", row.path), "utf8"));
      return typeof entry.slug === "string" && entry.slug !== "" ? entry.slug : entry.id;
    });
}

/**
 * The defensive scenarios of the shared book-fixture kit (helpers/book-fixtures.mjs),
 * ported from the deleted antqueen-checkpoint slice: they run against this book as the
 * kit's BASE_BOOK, so every count matches the chapter-13 ledger with the entropy set.
 */
describe("book fixture kit scenarios on this base book", () => {
  it("legacy 場景無 manifest 時拒絕，allowLegacy 依 origin 取回全部七名角色", async () => {
    await withBookFixture("legacy", (book) => {
      assert.equal(readCheckpoint(book).manifest, undefined);
      assert.throws(() => trackingCommit.loadState(book), /no manifest/);
      const state = trackingCommit.loadState(book, { allowLegacy: true });
      assert.equal(Object.keys(state.characters).length, 7, "六個來源角色＋霧崎千夏");
      assert.ok(state.characters[MINATSU]);
      assert.equal(state.last_committed_chapter, 13);
    });
  });

  it("tampered 場景一個位元組改動只排除該條目，載入仍成功", async () => {
    await withBookFixture("tampered", (book) => {
      const target = scenarioEntryPath(book);
      const { stateMap, subject } = subjectOf(book, target);
      const state = trackingCommit.loadState(book);
      assert.equal(state[stateMap][subject], undefined, `${subject} should be dropped from ${stateMap}`);
      // 其餘同類條目不受影響，證明只有摘要對不上的那一條被排除。
      const remaining = Object.keys(state[stateMap]);
      assert.deepEqual(remaining.sort(), listedSubjects(book, stateMap).filter((id) => id !== subject).sort());
    });
  });

  it("missing-entry 場景缺檔不丟錯，該主體缺席且同類其餘條目完好", async () => {
    await withBookFixture("missing-entry", (book) => {
      const target = scenarioEntryPath(book);
      const { stateMap, subject } = subjectOf(book, target);
      const state = trackingCommit.loadState(book);
      assert.equal(state[stateMap][subject], undefined, `${subject} should be absent from ${stateMap}`);
      const remaining = Object.keys(state[stateMap]);
      assert.deepEqual(remaining.sort(), listedSubjects(book, stateMap).filter((id) => id !== subject).sort());
    });
  });

  it("untrusted-extra 場景未被 manifest 登記的角色即使帶 origin 也不被採信", async () => {
    await withBookFixture("untrusted-extra", (book) => {
      const state = trackingCommit.loadState(book);
      assert.equal(state.characters.新角色, undefined);
      // 原有七名角色不受影響。
      assert.equal(Object.keys(state.characters).length, 7);
    });
  });
});
