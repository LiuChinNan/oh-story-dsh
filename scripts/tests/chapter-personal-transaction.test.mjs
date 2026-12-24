import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

/**
 * 章交易的 personal_snapshots：一筆交易同時提交主帳與角色個人狀態。
 *
 * 規則是 2026-12-24 的 personal 車道裁定（tracking 是 tracking/personal 的唯一
 * 寫入者）加上本次的合併設計：
 *   - 交易的 personal_snapshots 以角色 x-tag 為鍵；結構與身分由 tracking 驗，
 *     CK3 語意仍是 story-sim 的事。
 *   - split 為每個角色狀態出一個 personal 片段；join 把它們組回來。
 *   - propose 把每份狀態變成該角色帳本的候選（連結的 review_id 優先，否則由
 *     x-tag 派生一份 tracking-personal 帳本），tracking/ 一位元組都不動。
 *   - apply 只投影帳本看過、未被否決、未被手改的片段，並在同一個 checkpoint 裡
 *     寫出 tracking/personal/<x-tag>.json 與它的 manifest 條目。
 *   - 走 storyctl chapter propose／apply 與直接 applyTransaction 必須生出同一棵
 *     tracking/ 樹。
 */

const require = createRequire(import.meta.url);
const storyctl = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/storyctl.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const trackingTransaction = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking-transaction.js"));
const core = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/wordcount_core.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/x-tag.js"));
const REVIEW_JS = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");

const CHARACTER_ID = mintXTag("characters.id", "lin-qinghe");
const PERSONAL_ID = mintXTag("characters.id", "lin-qinghe.inner");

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

function personState(overrides = {}) {
  return {
    schema_version: 1,
    character_id: PERSONAL_ID,
    character_slug: "lin-qinghe.inner",
    name: "林清禾",
    health: 100,
    stress: 20,
    through_chapter: 1,
    history: [{ chapter: 1, event_slug: "e001", applied_effects: { stress: 5 }, note: "南下" }],
    ...overrides,
  };
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function md5Of(file) {
  return createHash("md5").update(readFileSync(file)).digest("hex");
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

function assertSameTree(leftRoot, rightRoot, label) {
  const mine = treeOf(join(leftRoot, "tracking"));
  const theirs = treeOf(join(rightRoot, "tracking"));
  assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort(), `${label}：tracking/ 檔案清單不同`);
  for (const rel of Object.keys(theirs)) {
    assert.ok(mine[rel].equals(theirs[rel]), `${label}：tracking/${rel} 位元組不同`);
  }
}

function assertTreeUnchanged(book, before, label) {
  const after = treeOf(join(book, "tracking"));
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort(), `${label}：propose 動了 tracking/ 的檔案清單`);
  for (const rel of Object.keys(before)) {
    assert.ok(before[rel].equals(after[rel]), `${label}：propose 動到了 tracking/${rel}`);
  }
}

function withBook(run, { prefix = "chapter-personal-" } = {}) {
  const book = mkdtempSync(join(tmpdir(), prefix));
  try {
    return run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

/** A chapter-0 book with no prose: enough for propose/apply, not for storyctl. */
function initBook(book) {
  trackingCommit.initialize(book, trackingInitDocument());
}

/** A book storyctl can check and count: one prose chapter plus its outline. */
function initProseBook(book) {
  mkdirSync(join(book, "outline"), { recursive: true });
  mkdirSync(join(book, "chapters"), { recursive: true });
  writeFileSync(join(book, "chapters", "第001章_開場.md"), `${BODY}\n`, "utf8");
  const actual = core.measureWordcount(`${BODY}\n`, { chapter: 1 }).actual;
  writeFileSync(join(book, "outline", "chapter-001.md"), `## 第1章 開場\n\n字数目标：${actual}\n`, "utf8");
  initBook(book);
}

/**
 * A chapter-1 transaction that carries a core snapshot and one person state.
 * Built from draft so the context envelope is always the current one.
 */
function transactionDocument(book, { personal = { [PERSONAL_ID]: personState() } } = {}) {
  const { document } = trackingCommit.draftTransaction(book, 1);
  document.chapter_title = "開場";
  document.delta.result = "林清禾南下，住進巷內的旅館";
  document.context.position.story_time = "第一晚";
  document.context.position.scene = "車站";
  document.character_snapshots = {
    [CHARACTER_ID]: { identity: "林清禾", location: "旅館三樓", goal: "離開原來的城市", state: "疲憊但平靜" },
  };
  document.delta.character_changes = [{ name: CHARACTER_ID, change: "離開車站，住進旅館" }];
  document.personal_snapshots = personal;
  return document;
}

const personalFileOf = (book) => join(book, "tracking", "personal", `${PERSONAL_ID}.json`);
const fragmentsFileOf = (book) => join(book, ".story", "work", "ch-001", "fragments.json");
const personalRowOf = (proposed) => proposed.proposed.find((row) => row.part === "personal");

/** Put the transaction where storyctl chapter propose reads its --input. */
function writeTransactionFile(book) {
  const file = join(book, "transaction.json");
  writeFileSync(file, JSON.stringify(transactionDocument(book), null, 2), "utf8");
  return file;
}

describe("chapter transaction personal_snapshots: one transaction, two writes", () => {
  it("a chapter transaction with personal_snapshots round-trips and commits both states in one checkpoint", () => withBook((book) => {
    initBook(book);
    const document = transactionDocument(book);

    // split → join is the fragment contract the caller sees.
    const fragments = trackingTransaction.splitTransaction(
      trackingTransaction.normalizeTransaction(book, trackingCommit.loadState(book), document),
      { transactionId: "t-roundtrip" }
    );
    const personalFragments = fragments.filter((fragment) => fragment.part === "personal");
    assert.equal(personalFragments.length, 1);
    assert.deepEqual(personalFragments[0], {
      transaction_id: "t-roundtrip",
      part: "personal",
      name: PERSONAL_ID,
      snapshot: personState(),
    });
    const joined = trackingTransaction.joinFragments(fragments);
    assert.deepEqual(joined.personalSnapshots, { [PERSONAL_ID]: personState() });

    const proposed = trackingTransaction.proposeTransaction(book, document, { transactionId: "1-r0" });
    const personalRow = personalRowOf(proposed);
    assert.ok(personalRow, "propose 要輸出 personal 候选的登記列");
    assert.equal(personalRow.name, PERSONAL_ID);
    assert.equal(personalRow.subject, `tracking-personal:${PERSONAL_ID}`);
    assert.equal(personalRow.candidate_id, `1-r0-personal-${PERSONAL_ID}`);
    assert.ok(personalRow.file.startsWith(".story/reviews/tracking-personal/"));
    const ledgerFile = join(book, personalRow.file);
    assert.ok(existsSync(ledgerFile), "角色狀態要進該角色的 Review 帳本");
    const ledger = readJson(ledgerFile);
    assert.equal(ledger.subject, `tracking-personal:${PERSONAL_ID}`);
    const candidate = ledger.candidates.find((item) => item.id === personalRow.candidate_id);
    assert.ok(candidate);
    assert.deepEqual(candidate.content, {
      transaction_id: "1-r0",
      part: "personal",
      name: PERSONAL_ID,
      snapshot: personState(),
    });

    // 同一筆交易重提：整筆拒絕，一個帳本都不動。
    const ledgerBefore = readFileSync(ledgerFile, "utf8");
    assert.throws(() => trackingTransaction.proposeTransaction(book, document, { transactionId: "1-r0" }), /已經提過了/u);
    assert.equal(readFileSync(ledgerFile, "utf8"), ledgerBefore);

    // 片段落盤後再讀回：apply 的輸入就是 propose 的輸出。
    const recordFile = join(book, "fragments.json");
    writeFileSync(recordFile, `${JSON.stringify({ fragments: [proposed.header, ...proposed.fragments] }, null, 2)}\n`, "utf8");
    const record = readJson(recordFile);
    trackingCommit.requireProjectableFragments(book, record.fragments);
    const applied = trackingCommit.applyTransaction(book, trackingTransaction.joinFragments(record.fragments), { prepared: true });
    assert.equal(applied.last_committed_chapter, 1);
    assert.equal(applied.state_revision, 1);

    assert.ok(existsSync(personalFileOf(book)), "apply 要寫出角色個人狀態條目檔");
    assert.deepEqual(readJson(personalFileOf(book)), personState());
    const state = trackingCommit.loadState(book);
    assert.equal(state.last_committed_chapter, 1, "本章主帳要一起提交");
    assert.ok(state.characters[CHARACTER_ID], "本章角色快照要一起提交");
    assert.equal(state.personal[PERSONAL_ID].character_slug, "lin-qinghe.inner", "回傳的 state 要能看到個人狀態");
    const row = state.manifest.find((item) => item.path === `personal/${PERSONAL_ID}.json`);
    assert.ok(row, "同一個 checkpoint 的 manifest 要登記個人狀態條目");
    assert.equal(row.kind, "tracking-personal");
    assert.equal(row.id, PERSONAL_ID);
    assert.equal(row.md5, md5Of(personalFileOf(book)), "manifest 摘要要對上盤上位元組");
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("propose with personal snapshots writes nothing under tracking/", () => withBook((book) => {
    initBook(book);
    const before = treeOf(join(book, "tracking"));
    const stateBefore = readFileSync(join(book, "tracking", "_tracking-state.json"), "utf8");
    const proposed = trackingTransaction.proposeTransaction(book, transactionDocument(book), { transactionId: "1-r0" });
    assert.ok(personalRowOf(proposed));
    assert.equal(existsSync(personalFileOf(book)), false, "propose 不能寫 personal");
    assert.equal(readFileSync(join(book, "tracking", "_tracking-state.json"), "utf8"), stateBefore, "propose 不能動 checkpoint");
    assertTreeUnchanged(book, before, "personal 片段");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0, "propose 不能推進主帳");
  }));

  it("apply refuses a rejected personal fragment and writes nothing", () => withBook((book) => {
    initProseBook(book);
    const before = treeOf(join(book, "tracking"));
    const proposed = storyctl.chapterPropose(book, 1, writeTransactionFile(book));
    const personalRow = personalRowOf(proposed);
    assert.ok(personalRow, "propose 要輸出 personal 候选的登記列");
    const run = spawnSync(process.execPath, [
      REVIEW_JS, "settle",
      "--review", join(book, personalRow.file),
      "--target", personalRow.subject,
      "--decision", "reject",
      "--reason", "這個個人狀態不對",
      "--json",
    ], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const fragments = readJson(fragmentsFileOf(book)).fragments;
    assert.throws(() => trackingCommit.requireProjectableFragments(book, fragments), /已被否決/u);
    assert.throws(() => storyctl.chapterApply(book, 1), /已被否決/u);
    assert.equal(existsSync(personalFileOf(book)), false);
    assertTreeUnchanged(book, before, "被否決的 personal 片段");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));

  it("apply refuses a hand-edited personal fragment", () => withBook((book) => {
    initProseBook(book);
    const before = treeOf(join(book, "tracking"));
    const proposed = storyctl.chapterPropose(book, 1, writeTransactionFile(book));
    assert.ok(personalRowOf(proposed));
    const record = readJson(fragmentsFileOf(book));
    const personalFragment = record.fragments.find((fragment) => fragment.part === "personal");
    personalFragment.snapshot.stress = 99;
    writeFileSync(fragmentsFileOf(book), `${JSON.stringify(record, null, 2)}\n`, "utf8");
    assert.throws(() => trackingCommit.requireProjectableFragments(book, record.fragments), /與帳本內容不同/u);
    assert.throws(() => storyctl.chapterApply(book, 1), /與帳本內容不同/u);
    assert.equal(existsSync(personalFileOf(book)), false);
    assertTreeUnchanged(book, before, "手改的 personal 片段");
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));

  it("normalizeTransaction refuses a bad personal snapshot and writes nothing", () => {
    const badDocuments = () => [
      { label: "鍵不是 x-tag", personal: { "lin-qinghe": personState() } },
      { label: "缺 through_chapter", personal: { [PERSONAL_ID]: (() => { const row = personState(); delete row.through_chapter; return row; })() } },
      { label: "through_chapter 不是整數", personal: { [PERSONAL_ID]: personState({ through_chapter: "1" }) } },
      { label: "history 不是陣列", personal: { [PERSONAL_ID]: personState({ history: {} }) } },
      { label: "character_slug 是空字串", personal: { [PERSONAL_ID]: personState({ character_slug: "" }) } },
      { label: "character_id 與鍵不一致", personal: { [PERSONAL_ID]: personState({ character_id: mintXTag("characters.id", "someone-else") }) } },
      { label: "review_id 不是 review:<id>", personal: { [PERSONAL_ID]: personState({ review_id: "ledger:abc" }) } },
    ];
    for (const { label, personal } of badDocuments()) {
      withBook((book) => {
        initBook(book);
        const before = treeOf(join(book, "tracking"));
        const document = transactionDocument(book, { personal });
        assert.throws(
          () => trackingTransaction.proposeTransaction(book, document, { transactionId: "1-r0" }),
          /personal_snapshots/u,
          `${label}：應該被拒絕`
        );
        assertTreeUnchanged(book, before, `${label}：被拒絕的 propose 不能寫 tracking/`);
        assert.equal(existsSync(join(book, ".story", "reviews", "tracking-personal")), false, `${label}：被拒絕的 propose 不能寫帳本`);
        assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
      }, { prefix: "chapter-personal-bad-" });
    }
  });

  it("storyctl chapter propose/apply and a direct applyTransaction yield the same tracking tree", () => {
    const viaStoryctl = mkdtempSync(join(tmpdir(), "chapter-personal-cli-"));
    const viaDirect = mkdtempSync(join(tmpdir(), "chapter-personal-direct-"));
    try {
      initProseBook(viaStoryctl);
      initProseBook(viaDirect);

      const input = join(viaStoryctl, "transaction.json");
      const document = transactionDocument(viaStoryctl);
      writeFileSync(input, JSON.stringify(document, null, 2), "utf8");
      const proposed = storyctl.chapterPropose(viaStoryctl, 1, input);
      assert.equal(proposed.transaction_id, "1-r0");
      const record = readJson(fragmentsFileOf(viaStoryctl));
      assert.equal(record.fragments.filter((fragment) => fragment.part === "personal").length, 1);
      assert.equal(existsSync(personalFileOf(viaStoryctl)), false, "propose 不能寫 personal");
      const applied = storyctl.chapterApply(viaStoryctl, 1);
      assert.equal(applied.status, "committed");
      assert.ok(existsSync(personalFileOf(viaStoryctl)));

      const directDocument = transactionDocument(viaDirect);
      directDocument.wordcount = core.buildProjectWordcountRecord(viaDirect, 1, { resolution: "within_user_band" });
      trackingCommit.applyTransaction(viaDirect, directDocument);

      assertSameTree(viaStoryctl, viaDirect, "storyctl 與直接 apply");
      trackingCommit.checkProject(viaStoryctl, { strict: true });
      trackingCommit.checkProject(viaDirect, { strict: true });
      assert.equal(trackingCommit.loadState(viaStoryctl).personal[PERSONAL_ID].character_slug, "lin-qinghe.inner");
    } finally {
      rmSync(viaStoryctl, { recursive: true, force: true });
      rmSync(viaDirect, { recursive: true, force: true });
    }
  });
});
