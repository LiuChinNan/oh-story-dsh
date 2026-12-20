import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

/**
 * tracking_commit propose：把一筆章節交易變成 Review 候選，不寫 tracking。
 *
 * 規則是 2026-12-20 那則決策筆記定的：
 *   - 每個實體一個候選，進那個實體自己的帳本（tracking-character／-faction／-world
 *     三個 kind，檔名就是快照鍵那個 x-tag）。
 *   - chapter header 不進 Review：它由 propose 的輸出回傳，留給 apply 重建共用封套。
 *   - transaction id 未指定時是 `<chapter>-r<state_revision>`；條目 id 是
 *     `<transaction_id>-<part>-<x-tag>`，三段都是 Slug。
 *   - 冪等：同一 transaction id 已提過就整筆拒絕，一個帳本都不動。
 *   - volume 不帶：主帳只有卷名與卷首章，算不出卷號，猜一個會讓卷末摘要錯。
 * 最後一段要證明的是这条路不會改變結果：settle 接受全部片段、join 回交易、apply
 * 之後，tracking/ 的每一位元組都跟直接 commit 一模一樣。settle 的表態只存一份：
 * 它寫進帳本的 `decisions`，鍵是那個候選 slug，`accepted` 只是讀取視圖。
 */

const require = createRequire(import.meta.url);
// 只有一份實作：shared/scripts 是來源，這裡載入的是 sync-shared-assets 生成的副本。
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const trackingTransaction = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking-transaction.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/json-schema.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/x-tag.js"));
const { listsOf, decisionsOf } = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/review-ledger.js"));
const REVIEW_JS = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");
const TRACKING_COMMIT_JS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js");

const refs = jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data"));
const reviewModule = refs["oh-story/module/review/v1"];

const CHARACTER_ID = mintXTag("characters.id", "asakura-yuma");
const FACTION_ID = mintXTag("factions.id", "river-guild");
const WORLD_ID = mintXTag("world.id", "riverbank-law");

const SNAPSHOT = { identity: "淺倉悠真", location: "河堤", goal: "守住鏢局", state: "警戒" };
const FACTION = {
  stance: ["對學生會：官方中立，個別成員私下幫忙"],
  influence: 40,
  resources: ["鏢局兩間", "河堤夜巡名額"],
  claims: ["河堤經營權"],
  members: ["會長・鐵山"],
  relations: ["與水上商幫：競爭"],
  open_threads: ["舊火口的權屬未裁"],
  secrets: ["知道火口核的位置"],
  notes: { text: "作者備註：別把它寫成反派。" },
};
const WORLD = {
  facts: [
    { id: "W1", statement: "河堤下埋著舊火口的核。", reveal_status: "未揭示" },
    { id: "W2", statement: "火口核會引來火流星。", reveal_status: "部分揭示", reveal_chapter: 1 },
  ],
  institutions: ["義工名單由學生會審核"],
  places: ["河堤：市政府管制中"],
  costs: ["夜巡需要兩名人手"],
  open_threads: ["火口核還沒人查"],
};
const ENTITIES = [
  { part: "character", name: CHARACTER_ID },
  { part: "faction", name: FACTION_ID },
  { part: "world", name: WORLD_ID },
];

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-propose-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

/** 一個目錄的每一位元組：路徑 → bytes。用在「propose 不能動 tracking」的比對。 */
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

const ledgerFileOf = (book, part, name) => join(book, ".story", "reviews", `tracking-${part}`, `${name}.json`);
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

/** 一份第 1 章的合法交易，三個實體各帶一份快照。兩個對照組要用同一份。 */
function transactionDocument(book) {
  const { document } = trackingCommit.draftTransaction(book, 1);
  document.chapter_title = "開場";
  document.delta.result = "派系表態，河川規則浮現";
  document.context.position.story_time = "第一天";
  document.context.position.scene = "河堤";
  document.character_snapshots = { [CHARACTER_ID]: JSON.parse(JSON.stringify(SNAPSHOT)) };
  document.delta.character_changes = [{ name: CHARACTER_ID, change: "接下面子的電話，決定守住河堤" }];
  document.faction_snapshots = { [FACTION_ID]: JSON.parse(JSON.stringify(FACTION)) };
  document.world_snapshots = { [WORLD_ID]: JSON.parse(JSON.stringify(WORLD)) };
  return document;
}

function initBook(book) {
  trackingCommit.initialize(book, trackingInitDocument());
}

describe("tracking propose: a transaction becomes Review candidates", () => {
  it("appends one candidate per entity into that entity's own ledger and writes nothing into tracking", () => withBook((book) => {
    initBook(book);
    const document = transactionDocument(book);
    const trackingBefore = treeOf(join(book, "tracking"));
    // commit 那條路會寫進主帳的快照：propose 放進帳本的必須是同一份，不多不少。
    const prepared = trackingTransaction.normalizeTransaction(book, trackingCommit.loadState(book), document);
    const snapshotsByPart = {
      character: prepared.snapshots,
      faction: prepared.factionSnapshots,
      world: prepared.worldSnapshots,
    };

    const result = trackingTransaction.proposeTransaction(book, document, { at: "2026-12-20T00:00:00Z" });

    // transaction id：未指定就是 <chapter>-r<state_revision>。
    assert.equal(result.transaction_id, "1-r0");
    assert.equal(result.chapter, 1);
    assert.equal(result.state_revision, 0);
    // header 留在結果裡，不進任何帳本。
    assert.equal(result.header.part, "chapter");
    assert.equal(result.header.transaction_id, "1-r0");
    assert.equal(result.header.shared.chapter, 1);
    assert.deepEqual(Object.keys(result.header.shared).sort(), ["chapter", "context", "delta", "mode", "skippedChapters", "title", "wordcount"]);
    assert.equal(result.proposed.length, ENTITIES.length);

    for (const entity of ENTITIES) {
      const file = ledgerFileOf(book, entity.part, entity.name);
      const ledger = readJson(file);
      const subject = `tracking-${entity.part}:${entity.name}`;
      // 帳本本身是一份合法的 Review.Document，subject 認得出這個實體。
      assert.deepEqual(jsonSchema.validate(reviewModule.$defs["Review.Document"], ledger, reviewModule, "$", refs), []);
      assert.equal(ledger.id, entity.name);
      assert.equal(ledger.subject, subject);
      assert.deepEqual(ledger.candidates.length, 1);
      assert.deepEqual(decisionsOf(ledger), {}, "propose 只提候選，不替作者做決定");
      const entry = ledger.candidates[0];
      assert.equal(entry.id, `1-r0-${entity.part}-${entity.name}`);
      assert.equal(entry.target, subject);
      assert.equal(entry.created_at, "2026-12-20T00:00:00Z");
      assert.equal(entry.source, "chapter:1");
      // 卷號不猜：主帳只有卷名與卷首章，沒有可從章號算出的卷號。
      assert.equal(entry.volume, undefined);
      assert.deepEqual(Object.keys(entry.content).sort(), ["name", "part", "snapshot", "transaction_id"]);
      assert.deepEqual(entry.content, {
        transaction_id: "1-r0",
        part: entity.part,
        name: entity.name,
        snapshot: snapshotsByPart[entity.part][entity.name],
      });
      // 快照不是原文照抄輸入而沒驗證：它是 commit 那條路會寫進主帳的那一份。
      assert.ok(Object.keys(snapshotsByPart[entity.part][entity.name]).length > 0);
      assert.ok(entry.id.match(/^[a-z0-9][a-z0-9-]*$/u), "條目 id 必須是 Slug");
      assert.ok(ledger.id.match(/^[0-9a-f]{16}$/u), "帳本 id 就是快照鍵那個 x-tag");
    }

    // 一位元組都不動：propose 不寫 tracking，也不改主帳。
    assert.deepEqual(Object.keys(trackingBefore).sort(), Object.keys(treeOf(join(book, "tracking"))).sort());
    for (const [rel, bytes] of Object.entries(trackingBefore)) {
      assert.ok(bytes.equals(readFileSync(join(book, "tracking", rel))), `tracking/${rel} 被動到了`);
    }
    // 主帳還是初始狀態：沒有提交任何章。
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
    assert.equal(trackingCommit.loadState(book).state_revision, 0);
  }));

  it("refuses a second propose of the same transaction id and leaves every ledger byte-identical", () => withBook((book) => {
    initBook(book);
    const document = transactionDocument(book);
    trackingTransaction.proposeTransaction(book, document, { transactionId: "ch1-take-1" });
    const ledgers = ENTITIES.map((entity) => ledgerFileOf(book, entity.part, entity.name));
    const before = ledgers.map((file) => readFileSync(file));

    assert.throws(
      () => trackingTransaction.proposeTransaction(book, document, { transactionId: "ch1-take-1" }),
      (error) => {
        assert.match(error.message, /這筆交易已經提過了/u);
        assert.match(error.message, /ch1-take-1/u);
        return true;
      }
    );

    ledgers.forEach((file, index) => {
      assert.ok(before[index].equals(readFileSync(file)), `${file} 被動到了`);
      assert.equal(readJson(file).candidates.length, 1, "被拒的 propose 不能多出第二個候選");
    });
  }));

  it("a bad transaction is refused with the same error the commit path gives", () => withBook((book) => {
    initBook(book);
    const document = transactionDocument(book);
    document.expected_state_revision = 99;

    let commitError;
    try {
      trackingCommit.applyTransaction(book, document);
    } catch (error) {
      commitError = error;
    }
    let proposeError;
    try {
      trackingTransaction.proposeTransaction(book, document);
    } catch (error) {
      proposeError = error;
    }
    assert.ok(commitError, "commit 那條路要擋下來");
    assert.ok(proposeError, "propose 也要擋下來");
    assert.equal(proposeError.message, commitError.message);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
    assert.equal(statSync(join(book, ".story", "reviews"), { throwIfNoEntry: false }), undefined, "被拒的交易不留任何帳本");
  }));

  it("settling every candidate and applying the joined fragments commits exactly what a direct commit would", () => withBook((book) => {
    // 對照組：同一本書、同一份交易，直接 commit。
    const direct = mkdtempSync(join(tmpdir(), "tracking-propose-direct-"));
    try {
      initBook(direct);
      trackingCommit.applyTransaction(direct, transactionDocument(direct));

      initBook(book);
      const document = transactionDocument(book);
      const result = trackingTransaction.proposeTransaction(book, document, { at: "2026-12-20T00:00:00Z" });

      // 作者表態：每個 target 一次批次接受。
      for (const entity of ENTITIES) {
        const file = ledgerFileOf(book, entity.part, entity.name);
        const run = spawnSync(process.execPath, [
          REVIEW_JS, "settle",
          "--review", file,
          "--target", `tracking-${entity.part}:${entity.name}`,
          "--decision", "accept",
          "--json",
        ], { encoding: "utf8" });
        assert.equal(run.status, 0, run.stderr);
        const settled = JSON.parse(run.stdout);
        assert.equal(settled.settled, 1);
      }

      // 被接受的片段 ＋ propose 印出的 header ＝ apply 的輸入。
      // 決定落在 decisions，鍵就是那個候選 slug；accepted 只是它的讀取視圖。
      const accepted = ENTITIES.map((entity) => {
        const ledger = readJson(ledgerFileOf(book, entity.part, entity.name));
        const candidateId = `1-r0-${entity.part}-${entity.name}`;
        const stored = decisionsOf(ledger)[candidateId];
        assert.equal(Object.keys(decisionsOf(ledger)).length, 1, "一個候選一份決定");
        assert.ok(stored, `decisions 要以候選 slug「${candidateId}」為鍵記錄決定`);
        assert.equal(stored.outcome, "accept");
        assert.equal(ledger.candidates.length, 1);
        const [decision] = listsOf(ledger).accepted;
        assert.ok(decision, "接受的決定要投影進 accepted 視圖");
        assert.equal(decision.candidate_slug, candidateId);
        return {
          transaction_id: decision.content.transaction_id,
          part: decision.content.part,
          name: decision.content.name,
          snapshot: decision.content.snapshot,
        };
      });
      const state = trackingCommit.applyTransaction(
        book,
        trackingTransaction.joinFragments([result.header, ...accepted]),
        { prepared: true }
      );
      assert.equal(state.last_committed_chapter, 1);

      // 結果與直接 commit 一致：tracking/ 每一位元組都相同。
      const mine = treeOf(join(book, "tracking"));
      const theirs = treeOf(join(direct, "tracking"));
      assert.deepEqual(Object.keys(mine).sort(), Object.keys(theirs).sort());
      for (const rel of Object.keys(mine)) {
        assert.ok(mine[rel].equals(theirs[rel]), `tracking/${rel} 與直接 commit 不同`);
      }
      // 派生的條目檔與視圖真的落地了（三個實體都在 manifest 裡）。
      const checkpoint = readJson(join(book, "tracking", "_tracking-state.json"));
      for (const kind of ["tracking-character", "tracking-faction", "tracking-world"]) {
        assert.ok(checkpoint.manifest.some((row) => row.kind === kind), `${kind} 的條目檔要存在`);
      }
      trackingCommit.checkProject(book, { strict: true });
      trackingCommit.checkProject(direct, { strict: true });
    } finally {
      rmSync(direct, { recursive: true, force: true });
    }
  }));

  it("the CLI prints the header the caller must keep for apply", () => withBook((book) => {
    initBook(book);
    const input = join(book, "transaction.json");
    writeFileSync(input, JSON.stringify(transactionDocument(book), null, 2), "utf8");

    const run = spawnSync(process.execPath, [
      TRACKING_COMMIT_JS, "propose",
      "--project", book,
      "--input", input,
      "--json",
    ], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    const payload = JSON.parse(run.stdout);
    assert.equal(payload.transaction_id, "1-r0");
    assert.equal(payload.header.part, "chapter");
    assert.equal(payload.proposed.length, ENTITIES.length);
    for (const row of payload.proposed) {
      assert.equal(row.file, `.story/reviews/tracking-${row.part}/${row.name}.json`);
      assert.equal(row.subject, `tracking-${row.part}:${row.name}`);
      assert.equal(row.candidate_id, `1-r0-${row.part}-${row.name}`);
      assert.equal(row.counts.candidate, 1);
      assert.ok(statSync(ledgerFileOf(book, row.part, row.name)).isFile());
    }
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0);
  }));
});

describe("tracking commit through Review: immediate projection is auto-accept", () => {
  it("accepts every proposed fragment and writes the same tracking as a direct commit", () => withBook((book) => {
    initBook(book);
    const second = mkdtempSync(join(tmpdir(), "tracking-propose-control-"));
    try {
      initBook(second);
      const committed = trackingCommit.commitThroughReview(book, transactionDocument(book), { at: "2026-12-21T00:00:00Z" });
      trackingCommit.applyTransaction(second, transactionDocument(second));

      // 主帳前進了，而且與直接 apply 的交易逐位元組相同。
      assert.equal(committed.last_committed_chapter, 1);
      assert.equal(committed.state_revision, 1);
      const actual = treeOf(join(book, "tracking"));
      const control = treeOf(join(second, "tracking"));
      assert.deepEqual(Object.keys(actual).sort(), Object.keys(control).sort());
      for (const rel of Object.keys(control)) {
        assert.ok(actual[rel].equals(control[rel]), `tracking/${rel} 與直接 commit 不同`);
      }
      assert.deepEqual(trackingCommit.checkProject(book, { strict: true }).warnings ?? [], []);

      // 決定已落盤：鍵是候選 slug，值是 accept，accepted 只是視圖。
      for (const entity of ENTITIES) {
        const ledger = readJson(ledgerFileOf(book, entity.part, entity.name));
        const decisions = decisionsOf(ledger);
        const key = `1-r0-${entity.part}-${entity.name}`;
        assert.deepEqual(Object.keys(decisions), [key]);
        assert.equal(decisions[key].outcome, "accept");
        assert.equal(decisions[key].target, `tracking-${entity.part}:${entity.name}`);
        assert.equal(decisions[key].decided_at, "2026-12-21T00:00:00Z");
        assert.equal(decisions[key].seq, 1);
        assert.equal(listsOf(ledger).accepted.length, 1);
        assert.equal(listsOf(ledger).accepted[0].candidate_slug, key);
      }
    } finally {
      rmSync(second, { recursive: true, force: true });
    }
  }));
});

describe("tracking apply: Review is the authority over the fragments", () => {
  function settleAll(book) {
    for (const entity of ENTITIES) {
      const run = spawnSync(process.execPath, [
        REVIEW_JS, "settle",
        "--review", ledgerFileOf(book, entity.part, entity.name),
        "--target", `tracking-${entity.part}:${entity.name}`,
        "--decision", "accept",
        "--json",
      ], { encoding: "utf8" });
      assert.equal(run.status, 0, run.stderr);
    }
  }

  function acceptedFragments(book, header) {
    return [header, ...ENTITIES.map((entity) => listsOf(readJson(ledgerFileOf(book, entity.part, entity.name))).accepted[0].content)];
  }

  function applyFragments(book, fragments) {
    const input = join(book, "fragments.json");
    writeFileSync(input, JSON.stringify(fragments, null, 2), "utf8");
    return spawnSync(process.execPath, [TRACKING_COMMIT_JS, "apply", "--project", book, "--input", input], { encoding: "utf8" });
  }

  it("refuses a fragment with no accepted decision, and refuses a hand-edited snapshot", () => withBook((book) => {
    initBook(book);
    const result = trackingTransaction.proposeTransaction(book, transactionDocument(book), { at: "2026-12-21T00:00:00Z" });
    const pending = [result.header, ...ENTITIES.map((entity) => readJson(ledgerFileOf(book, entity.part, entity.name)).candidates[0].content)];

    const refused = applyFragments(book, pending);
    assert.equal(refused.status, 2);
    assert.match(refused.stderr, /沒有已被接受的決定/u);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0, "拒絕時主帳不動");

    settleAll(book);
    const forged = acceptedFragments(book, result.header);
    forged[1] = { ...forged[1], snapshot: { ...forged[1].snapshot, goal: "手改的目標" } };
    const edited = applyFragments(book, forged);
    assert.equal(edited.status, 2);
    assert.match(edited.stderr, /與已接受的內容不同/u);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 0, "手改片段不能繞過 Review");

    const accepted = applyFragments(book, acceptedFragments(book, result.header));
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 1);
  }));
});

describe("tracking merge: a dropped core-character fragment is refused", () => {
  it("refuses a prepared transaction whose snapshot was dropped while the delta still changes it", () => withBook((book) => {
    initBook(book);
    const document = transactionDocument(book);
    const prepared = trackingTransaction.normalizeTransaction(book, trackingCommit.loadState(book), document);
    trackingCommit.applyTransaction(book, document);
    const state = trackingCommit.loadState(book);
    // 對照：快照還在時，同一份 prepared 交易可以合併。
    trackingTransaction.mergeTransaction(state, prepared);
    delete prepared.snapshots[CHARACTER_ID];
    assert.throws(
      () => trackingTransaction.mergeTransaction(state, prepared),
      /core character changed but has no current snapshot/u
    );
  }));
});
