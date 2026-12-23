import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

/**
 * storyctl chapter propose／apply：章工作流的手動管線。
 *
 * 規則是 2026-12-20 的交易所有權筆記與 2026-12-21 的投影裁定：
 *   - propose 只把交易變成每實體一筆 Review 候選，tracking/ 一位元組都不動，
 *     last_committed_chapter 也不前進。
 *   - propose 把 header 與實體片段存進章工作目錄的 fragments.json，apply 讀它。
 *   - apply 是唯一的投影器：它要求片段仍在 Review 裡、未被否決、未被手改，
 *     而且 tracking 修訂與正文自 propose 以來都沒變。
 *   - propose 加 apply 的結果必須與一步 commit 逐位元組相同。
 */

const require = createRequire(import.meta.url);
const storyctl = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/storyctl.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const core = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/wordcount_core.js"));
const trackingTransaction = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking-transaction.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/x-tag.js"));
const REVIEW_JS = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");
const TRACKING_COMMIT_JS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js");

const CHARACTER_ID = mintXTag("characters.id", "lin-qinghe");

const BODY = [
  "雨停在傍晚，車站的燈一盞一盞亮起來。",
  "她站在月台末端，手裡那張票被捏出摺痕，邊角軟得像布。",
  "南下的人潮從她身後湧過，行李箱輪子在磁磚上拖出長長的聲音。",
  "「你確定不回去？」電話那頭的人問了第二次。",
  "她沒有立刻回答，只是看著鐵軌上的水光，想起早上廚房裡那鍋還沒關火的湯。",
  "「確定。」她說。聲音比自己預期的穩。",
  "掛掉電話以後，她把票收進外套內袋，沿著月台往出口走。",
  "出口的樓梯又長又濕，扶手冰得讓人清醒。",
  "街上的店都還開著，燒臘店的燈把路面照成一塊暖黃，隔壁的藥局卻已經拉下鐵門。",
  "她在一家小麵攤前停下，老闆正把最後一鍋湯舀進碗裡。",
  "「還有一碗。」老闆娘抬頭看她一眼，沒多問，把碗推過來。",
  "湯很燙，她吹了兩口才喝。胃裡暖起來之後，肩膀才慢慢鬆開。",
  "隔壁桌坐了兩個剛下班的店員，一個在講電話，一個低頭剝蒜。",
  "「你那個朋友今天又沒來？」剝蒜的女生問。",
  "「她說要搬去南部。」講電話的人捂住話筒，壓低聲音。",
  "她假裝沒聽見，把湯喝完，留下一半的麵。",
  "結帳時老闆娘只收了湯的錢，說麵是送的，吃不完不要硬吃。",
  "她道了謝，走出幾步又回頭，看見老闆娘把她的碗收走，動作很輕。",
  "旅館在巷子裡，招牌的燈壞了一個字，櫃檯的人正在看一台小小的電視。",
  "「住一晚。」她說，把證件放上檯面。",
  "房間在三樓，窗戶對著後面的防火巷，冷氣機滴水滴在鐵皮上，一聲一聲。",
  "她把行李放下，坐了很久，才打開手機，把那個沒送出的訊息刪掉。",
  "訊息本來只有四個字：我到了。",
  "她改成兩個字：晚安。然後關機。",
  "外面還在下雨。她把窗簾拉上，房間裡只剩冷氣機的燈。",
].join("\n");

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function treeOf(dir) {
  const found = {};
  const walk = (current, prefix) => {
    for (const name of readdirSync(current).sort()) {
      const full = join(current, name);
      const rel = prefix === "" ? name : `${prefix}/${name}`;
      if (statSync(full).isDirectory()) walk(full, rel);
      else found[rel] = readFileSync(full);
    }
  };
  walk(dir, "");
  return found;
}

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "chapter-propose-"));
  try {
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function writeChapter(book) {
  mkdirSync(join(book, "outline"), { recursive: true });
  mkdirSync(join(book, "chapters"), { recursive: true });
  writeFileSync(join(book, "chapters", "第001章_開場.md"), `${BODY}\n`, "utf8");
  const actual = core.measureWordcount(`${BODY}\n`, { chapter: 1 }).actual;
  writeFileSync(join(book, "outline", "chapter-001.md"), `## 第1章 開場\n\n字数目标：${actual}\n`, "utf8");
}

function initBook(book) {
  writeChapter(book);
  trackingCommit.initialize(book, trackingInitDocument());
}

function transactionDocument(book) {
  const { document } = trackingCommit.draftTransaction(book, 1);
  document.chapter_title = "開場";
  document.delta.result = "林清禾南下，住進巷內的旅館";
  document.context.position.story_time = "第一晚";
  document.context.position.scene = "車站";
  document.character_snapshots = {
    [CHARACTER_ID]: { identity: "林清禾", location: "旅館三樓", goal: "離開原來的城市", state: "疲憊但平靜" },
  };
  document.delta.character_changes = [{ name: CHARACTER_ID, change: "離開車站，住進旅館" }];
  return document;
}

function writeTransaction(book) {
  const file = join(book, "transaction.json");
  writeFileSync(file, JSON.stringify(transactionDocument(book), null, 2), "utf8");
  return file;
}

const ledgerFileOf = (book) => join(book, ".story", "reviews", "tracking-character", `${CHARACTER_ID}.json`);
const fragmentsFileOf = (book) => join(book, ".story", "work", "ch-001", "fragments.json");

describe("storyctl chapter propose and apply", () => {
  it("propose leaves tracking byte-identical and apply commits exactly what commit would", () => withBook((book) => {
    const direct = mkdtempSync(join(tmpdir(), "chapter-propose-direct-"));
    try {
      initBook(book);
      initBook(direct);
      const trackingBefore = treeOf(join(book, "tracking"));
      const input = writeTransaction(book);

      const proposed = storyctl.chapterPropose(book, 1, input);
      assert.equal(proposed.transaction_id, "1-r0");
      assert.equal(proposed.proposed.length, 1);
      assert.equal(proposed.fragments_file, fragmentsFileOf(book));
      assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0, "propose 不能推進主帳");
      const trackingAfter = treeOf(join(book, "tracking"));
      assert.deepEqual(Object.keys(trackingAfter).sort(), Object.keys(trackingBefore).sort());
      for (const rel of Object.keys(trackingBefore)) {
        assert.ok(trackingBefore[rel].equals(trackingAfter[rel]), `tracking/${rel} 被 propose 動到了`);
      }
      const record = readJson(fragmentsFileOf(book));
      assert.equal(record.transaction_id, "1-r0");
      assert.equal(record.chapter, 1);
      assert.equal(record.state_revision, 0);
      assert.equal(record.fragments[0].part, "chapter");
      assert.equal(record.fragments.length, 2, "header 加一個實體片段");
      assert.ok(existsSync(ledgerFileOf(book)), "實體片段要進該實體的帳本");

      const applied = storyctl.chapterApply(book, 1);
      assert.equal(applied.status, "committed");
      assert.equal(applied.tracking_committed, true);
      assert.equal(trackingCommit.loadState(book).last_committed_chapter, 1);
      assert.equal(existsSync(join(book, ".story", "work", "ch-001")), false, "apply 成功後工作目錄要清掉");

      // 對照組：同一份交易直接投影。
      const directDocument = transactionDocument(direct);
      directDocument.wordcount = core.buildProjectWordcountRecord(direct, 1, { resolution: "within_user_band" });
      trackingCommit.applyTransaction(direct, directDocument);
      const mine = treeOf(join(book, "tracking"));
      const theirs = treeOf(join(direct, "tracking"));
      assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort());
      for (const rel of Object.keys(theirs)) {
        assert.ok(mine[rel].equals(theirs[rel]), `tracking/${rel} 與一步 commit 不同`);
      }
      trackingCommit.checkProject(book, { strict: true });
      trackingCommit.checkProject(direct, { strict: true });
    } finally {
      rmSync(direct, { recursive: true, force: true });
    }
  }));

  it("apply refuses when tracking changed since propose", () => withBook((book) => {
    initBook(book);
    storyctl.chapterPropose(book, 1, writeTransaction(book));
    const record = readJson(fragmentsFileOf(book));
    record.state_revision = 99;
    writeFileSync(fragmentsFileOf(book), `${JSON.stringify(record, null, 2)}\n`, "utf8");
    assert.throws(() => storyctl.chapterApply(book, 1), /tracking changed since propose/u);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));

  it("apply refuses when the chapter body changed since propose", () => withBook((book) => {
    initBook(book);
    storyctl.chapterPropose(book, 1, writeTransaction(book));
    writeFileSync(join(book, "chapters", "第001章_開場.md"), `${BODY}\n多寫一句。\n`, "utf8");
    assert.throws(() => storyctl.chapterApply(book, 1), /wordcount record is stale/u);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));

  it("tracking_commit apply accepts the chapter proposal record and enforces its revision", () => withBook((book) => {
    initBook(book);
    storyctl.chapterPropose(book, 1, writeTransaction(book));
    const record = readJson(fragmentsFileOf(book));
    const tampered = join(book, "stale-fragments.json");
    writeFileSync(tampered, `${JSON.stringify({ ...record, state_revision: record.state_revision + 1 }, null, 2)}\n`, "utf8");
    const stale = spawnSync(process.execPath, [TRACKING_COMMIT_JS, "apply", "--project", book, "--input", tampered], { encoding: "utf8" });
    assert.notEqual(stale.status, 0);
    assert.match(stale.stdout + stale.stderr, /state_revision 已改變/u);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);

    const ok = spawnSync(process.execPath, [TRACKING_COMMIT_JS, "apply", "--project", book, "--input", fragmentsFileOf(book)], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr + ok.stdout);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 1);
  }));

  it("the revision guard is checked inside the apply lock, not only before it", () => withBook((book) => {
    initBook(book);
    storyctl.chapterPropose(book, 1, writeTransaction(book));
    const record = readJson(fragmentsFileOf(book));
    assert.throws(
      () => trackingCommit.applyTransaction(book, trackingTransaction.joinFragments(record.fragments), {
        prepared: true,
        expectedStateRevision: record.state_revision + 1,
      }),
      /state_revision 已改變/u
    );
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));

  it("apply refuses a rejected fragment instead of dropping it", () => withBook((book) => {
    initBook(book);
    storyctl.chapterPropose(book, 1, writeTransaction(book));
    const run = spawnSync(process.execPath, [
      REVIEW_JS, "settle",
      "--review", ledgerFileOf(book),
      "--target", `tracking-character:${CHARACTER_ID}`,
      "--decision", "reject",
      "--reason", "作者不要這段快照",
      "--json",
    ], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.throws(() => storyctl.chapterApply(book, 1), /已被否決/u);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));
});
