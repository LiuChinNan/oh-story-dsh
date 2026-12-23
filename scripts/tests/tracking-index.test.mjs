import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { describe, it } from "node:test";

import { trackingInitDocument, withFixtureBook } from "./helpers/book-fixtures.mjs";

/**
 * tracking-index.js 是 tracking JSON 之上可棄的 SQLite 讀取索引。
 * 這裡守的四件事：索引與 JSON 路徑回同一批條目（parity）；一次真正的章節
 * commit 改變指紋、下一次查詢就看到新資料；刪掉或弄壞 DB 會透明重建；
 * 索引只寫 .story/cache/，tracking/ 一個位元組都不動，而且永遠不進版控。
 */

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const index = require(join(scripts, "tracking-index.js"));
const trackingCommit = require(join(scripts, "tracking_commit.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));

const LIN = mintXTag("characters.id", "林晚");
const SNAPSHOT = {
  identity: "劍客", location: "書房", goal: "找劍", state: "清醒",
  abilities_resources: [], relationships: [], open_threads: [],
};
const POSITION = { volume: "第一卷", volume_start_chapter: 1, story_time: "第一天", scene: "書房" };

function withTempBookDir(prefix, run) {
  const book = mkdtempSync(join(tmpdir(), prefix));
  try {
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

/** relpath -> md5(bytes)：用來證明 tracking/ 樹一個位元組都沒動。 */
function treeHashes(root, prefix = "") {
  const out = {};
  for (const entry of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) Object.assign(out, treeHashes(join(root, entry.name), relative));
    else out[relative] = createHash("md5").update(readFileSync(join(root, entry.name))).digest("hex");
  }
  return out;
}

describe("tracking SQLite 讀取索引", () => {
  it("(a) parity：queryEntries 與 JSON 條目路徑回同一批記錄", () => withFixtureBook("antqueen-sub-checkpoint-load", (book) => {
    for (const kind of ["tracking-character", "tracking-promise", "tracking-event"]) {
      const json = index.jsonQueryEntries(book, { kind });
      assert.ok(json.length > 0, `${kind} 應有條目`);
      assert.deepEqual(index.queryEntries(book, { kind }), json, `${kind} 全表`);
      const one = json[0];
      assert.deepEqual(index.queryEntries(book, { kind, id: one.id }), [one], `${kind} 單 id`);
      for (const chapter of [9, 11, 13]) {
        assert.deepEqual(index.queryEntries(book, { kind, chapter }), index.jsonQueryEntries(book, { kind, chapter }), `${kind} 章 ${chapter}`);
      }
      assert.deepEqual(index.queryEntries(book, { kind, id: "不存在" }), []);
    }
  }));

  it("(b) 真正的章節 commit 改變指紋，下一次查詢就看到新資料", () => withTempBookDir("tracking-index-commit-", (book) => {
    trackingCommit.initialize(book, trackingInitDocument({ snapshots: { [LIN]: SNAPSHOT }, position: POSITION }));
    const before = index.stateFingerprint(book);
    assert.equal(index.queryEntries(book, { kind: "tracking-character", id: LIN })[0].sections.goal, "找劍");

    const { document } = trackingCommit.draftTransaction(book, 1);
    document.chapter_title = "開場";
    document.delta.result = "決定換一把劍";
    document.context.position.story_time = "第二天";
    document.context.position.scene = "道場";
    document.character_snapshots = { [LIN]: { ...SNAPSHOT, goal: "找新的劍" } };
    document.delta.character_changes = [{ name: LIN, change: "決定換一把劍" }];
    trackingCommit.applyTransaction(book, document);

    const after = index.stateFingerprint(book);
    assert.notEqual(after, before, "state_revision 與 manifest 行都變了，指紋必須變");
    assert.equal(index.queryEntries(book, { kind: "tracking-character", id: LIN })[0].sections.goal, "找新的劍");
    assert.ok(index.buildIndex(book).indexed >= 1);
  }));

  it("(c) 刪掉或弄壞 DB 都透明重建", () => withFixtureBook("antqueen-sub-checkpoint-load", (book) => {
    const first = index.queryEntries(book, { kind: "tracking-event" });
    assert.ok(first.length > 0);

    rmSync(index.indexPath(book), { force: true });
    assert.deepEqual(index.queryEntries(book, { kind: "tracking-event" }), first);

    writeFileSync(index.indexPath(book), "這不是 SQLite 檔");
    assert.deepEqual(index.queryEntries(book, { kind: "tracking-event" }), first);
    assert.ok(readFileSync(index.indexPath(book)).length > 0, "重建後 DB 又存在且可用");
  }));

  it("(d) 建立與查詢只寫 .story/cache/，tracking/ 逐位元組不變", () => withFixtureBook("antqueen-sub-checkpoint-load", (book) => {
    const trackingBefore = treeHashes(join(book, "tracking"));
    const topBefore = new Set(readdirSync(book));
    const storyBefore = new Set(readdirSync(join(book, ".story")));

    index.buildIndex(book);
    for (const kind of ["tracking-character", "tracking-promise", "tracking-event"]) index.queryEntries(book, { kind });

    assert.deepEqual(treeHashes(join(book, "tracking")), trackingBefore, "tracking/ 必須逐位元組相同");
    assert.deepEqual([...readdirSync(book)].filter((name) => !topBefore.has(name)), [], "書根不得新增東西");
    assert.deepEqual([...readdirSync(join(book, ".story"))].filter((name) => !storyBefore.has(name)), ["cache"], "只允許新增 .story/cache/");
    for (const name of readdirSync(join(book, ".story", "cache"))) {
      assert.ok(name.startsWith("tracking-index.sqlite"), `.story/cache 只放索引檔：${name}`);
    }
  }));

  it("(e) 索引檔被 gitignore，永不進版控", () => {
    const probe = "scripts/demo-fixtures/story/antqueen-sub-checkpoint-load/.story/cache/tracking-index.sqlite";
    const ignored = spawnSync("git", ["check-ignore", "-q", "--", probe], { encoding: "utf8" });
    assert.equal(ignored.status, 0, `git check-ignore 未忽略 ${probe}：${ignored.stderr}`);
  });
});
