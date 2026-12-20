import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
// 來源只有一份：shared/scripts/tracking_commit.js（本工單在彼處實作）。
// shared 目錄缺少 wordcount_core.js，無法直接 require；這裡載入的是
// assets:sync:shared 從來源生成的副本，assets:check:shared 保證兩者一致。
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const trackingTransaction = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking-transaction.js"));

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "tracking-subjects-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const statePathOf = (book) => join(book, "tracking", "_tracking-state.json");
const checkpointOf = (book) => JSON.parse(readFileSync(statePathOf(book), "utf8"));

const FACTION_ID = "1111111111111111";
const WORLD_ID = "2222222222222222";
const FACTION = {
  [FACTION_ID]: {
    stance: ["對學生會：官方中立，個別成員私下幫忙"],
    influence: 40,
    resources: ["鏢局兩間", "河堤夜巡名額"],
    claims: ["河堤經營權"],
    members: ["會長・鐵山"],
    relations: ["與水上商幫：竞争"],
    open_threads: ["舊火口的權屬未裁"],
    secrets: ["知道火口核的位置"],
    notes: { text: "作者備註：别把它写成反派。" },
  },
};
const WORLD = {
  [WORLD_ID]: {
    facts: [
      { id: "W1", statement: "河堤下埋著舊火口的核。", reveal_status: "未揭示" },
      { id: "W2", statement: "火口核會引來火流星。", reveal_status: "部分揭示", reveal_chapter: 1 },
      { id: "W3", statement: "二〇二九年的流星群是真的。", reveal_status: "已揭示", reveal_chapter: 1 },
    ],
    institutions: ["義工名單由學生會審核"],
    places: ["河堤：市政府管制中"],
    costs: ["夜巡需要兩名人手"],
    open_threads: ["火口核還沒人查"],
  },
};

function commitWithSubjects(book) {
  const clone = (value) => JSON.parse(JSON.stringify(value));
  trackingCommit.initialize(book, trackingInitDocument());
  const { document } = trackingCommit.draftTransaction(book, 1);
  document.chapter_title = "開場";
  document.delta.result = "派系表態，河川規則浮現";
  document.context.position.story_time = "第一天";
  document.context.position.scene = "河堤";
  document.faction_snapshots = clone(FACTION);
  document.world_snapshots = clone(WORLD);
  trackingCommit.applyTransaction(book, document);
}

describe("faction and world living state", () => {
  it("an append transaction with faction and world snapshots commits entry files", () => withBook((book) => {
    commitWithSubjects(book);

    const factionFile = join(book, "tracking", checkpointOf(book).manifest.find((row) => row.kind === "tracking-faction").path);
    const worldFile = join(book, "tracking", checkpointOf(book).manifest.find((row) => row.kind === "tracking-world").path);
    assert.ok(existsSync(factionFile));
    assert.ok(existsSync(worldFile));
    const factionEntry = JSON.parse(readFileSync(factionFile, "utf8"));
    const worldEntry = JSON.parse(readFileSync(worldFile, "utf8"));
    assert.equal(factionEntry.kind, "tracking-faction");
    assert.equal(factionEntry.origin, "tracking-commit");
    assert.equal(worldEntry.kind, "tracking-world");
    assert.ok(Number.isInteger(worldEntry.sections.header.state_revision));

    // 活狀態不落 checkpoint：底账裡沒有 factions／world 鍵。
    const checkpoint = checkpointOf(book);
    assert.equal(checkpoint.factions, undefined);
    assert.equal(checkpoint.world, undefined);

    // manifest 點名兩個條目與摘要。
    assert.ok(checkpoint.manifest.some((row) => row.kind === "tracking-faction"));
    assert.ok(checkpoint.manifest.some((row) => row.kind === "tracking-world"));

    // loadState 從條目檔取回同樣的段落（不含 header）。
    const state = trackingCommit.loadState(book);
    assert.deepEqual(state.factions[FACTION_ID], FACTION[FACTION_ID]);
    assert.deepEqual(state.world[WORLD_ID], WORLD[WORLD_ID]);

    // renderViews 是唯一渲染器：checkProject 對既有視圖零漂移（不丟錯即通過）。
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("a prepared transaction commits the same state as its raw document", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const { document } = trackingCommit.draftTransaction(book, 1);
    document.chapter_title = "開場";
    document.delta.result = "準備好的交易";
    document.context.position.story_time = "第一天";
    document.context.position.scene = "河堤";
    const prepared = trackingTransaction.normalizeTransaction(book, trackingCommit.loadState(book), document);
    trackingCommit.applyTransaction(book, prepared, { prepared: true });
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 1);
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("splits a transaction into per-entity fragments and rejoins the accepted ones", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const { document } = trackingCommit.draftTransaction(book, 1);
    document.chapter_title = "開場";
    document.delta.result = "多實體";
    document.context.position.story_time = "第一天";
    document.context.position.scene = "河堤";
    document.faction_snapshots = JSON.parse(JSON.stringify(FACTION));
    document.world_snapshots = JSON.parse(JSON.stringify(WORLD));
    const prepared = trackingTransaction.normalizeTransaction(book, trackingCommit.loadState(book), document);

    const fragments = trackingTransaction.splitTransaction(prepared, { transactionId: "tx-1" });
    assert.deepEqual(fragments.map((fragment) => fragment.part), ["chapter", "faction", "world"]);
    assert.deepEqual(trackingTransaction.joinFragments(fragments), prepared);

    const dropped = trackingTransaction.joinFragments(fragments.filter((fragment) => fragment.part !== "faction"));
    assert.deepEqual(dropped.factionSnapshots, {});
    assert.deepEqual(dropped.worldSnapshots, prepared.worldSnapshots);
    assert.equal(dropped.chapter, prepared.chapter);

    assert.throws(() => trackingTransaction.joinFragments(fragments.filter((fragment) => fragment.part !== "chapter")), /chapter fragment/u);
    assert.throws(() => trackingTransaction.joinFragments([...fragments, fragments[1]]), /duplicate fragment/u);
  }));

  it("applies accepted fragments through the prepared path", () => withBook((book) => {
    trackingCommit.initialize(book, trackingInitDocument());
    const { document } = trackingCommit.draftTransaction(book, 1);
    document.chapter_title = "開場";
    document.delta.result = "片段套用";
    document.context.position.story_time = "第一天";
    document.context.position.scene = "河堤";
    const prepared = trackingTransaction.normalizeTransaction(book, trackingCommit.loadState(book), document);
    const fragments = trackingTransaction.splitTransaction(prepared, { transactionId: "tx-apply" });
    trackingCommit.applyTransaction(book, trackingTransaction.joinFragments(fragments), { prepared: true });
    assert.equal(trackingCommit.loadState(book).last_committed_chapter, 1);
    trackingCommit.checkProject(book, { strict: true });
  }));

  it("tampering one entry file without the manifest drops only that subject", () => withBook((book) => {
    commitWithSubjects(book);
    const factionFile = join(book, "tracking", checkpointOf(book).manifest.find((row) => row.kind === "tracking-faction").path);
    const entry = JSON.parse(readFileSync(factionFile, "utf8"));
    entry.sections.stance = "被手改的立場";
    writeFileSync(factionFile, JSON.stringify(entry, null, 2) + "\n", "utf8");

    const state = trackingCommit.loadState(book);
    assert.equal(state.factions[FACTION_ID], undefined);
    assert.deepEqual(state.world[WORLD_ID], WORLD[WORLD_ID]);
  }));

  it("an unknown faction section key is rejected by name", () => withBook((book) => {
    commitWithSubjects(book);
    const { document } = trackingCommit.draftTransaction(book, 1);
    document.faction_snapshots = { [FACTION_ID]: { banner: "戰旗" } };
    assert.throws(
      () => trackingCommit.applyTransaction(book, document),
      (error) => {
        assert.match(error.message, /banner/);
        return true;
      }
    );
    // 拒絕發生在落盤前：既有條目檔不受波及。
    assert.deepEqual(trackingCommit.loadState(book).factions[FACTION_ID], FACTION[FACTION_ID]);
  }));
});
