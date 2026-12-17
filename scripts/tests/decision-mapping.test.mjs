import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { describe, it } from "node:test";

/**
 * R2：三個決策帳本之上的共同 Decision 視圖。
 *
 * 這一輪不改任何 schema，所以這裡要證的是映射本身：
 *   1. 三個來源都能投影成同一個六欄形狀，outcome 詞彙一致。
 *   2. 每一筆來源的原始內容都在 view 裡（在 content 或在 extra）。
 *   3. 來源的每一欄都能在 view 裡找到出處：由某個共同欄位表達，或逐字留在 extra。
 *   4. at 只抄來源真正寫下的時刻，來源沒有就是 null。
 * 範例都是先用真的 schema 驗過的合法文件，否則「無損」沒有意義。
 */

const require = createRequire(import.meta.url);
const decision = require(resolve("packages/knowledge/oh-story/shared/scripts/decision.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const core = read("packages/knowledge/oh-story/shared/references/data/core.schema.json");
const conceptSchema = read("packages/knowledge/oh-story/skills/story-concept/references/data/concept.schema.json");
const proposalSchema = read("packages/knowledge/oh-story/skills/story-proposal/references/data/proposal.schema.json");
const refs = {
  ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")),
  "oh-story/core/v1": core,
  "oh-story/concept/v1": conceptSchema,
  "oh-story/proposal/v1": proposalSchema,
};
const errorsOf = (schema, value, root = schema) => jsonSchema.validate(schema, value, root, "$", refs);
const HASH_A = "a".repeat(32);
const HASH_B = "b".repeat(32);
const CONCEPT_ID = "0f1e2d3c4b5a6978";

/**
 * 無損檢查：來源每一欄都要在 view 裡找得到出處。
 * `represented` 是「這個欄位的值已經由某個共同欄位表達」的清單，其餘欄位必須逐字在 extra。
 */
function assertNoLoss(source, view, { represented, contentKey }) {
  for (const [key, value] of Object.entries(source)) {
    if (key === contentKey) {
      assert.deepEqual(view.content, value, key + " 的內容要原樣留在 content");
      continue;
    }
    if (represented.has(key)) continue;
    assert.ok(Object.prototype.hasOwnProperty.call(view.extra, key), key + " 要留在 extra");
    assert.deepEqual(view.extra[key], value, key + " 的值要逐字保留");
  }
}

const conceptPhase = (activeFrom, activeUntil, effects, reason) => {
  const phase = { active_from: activeFrom, active_until: activeUntil, effects };
  if (reason !== undefined) phase.reason = reason;
  return phase;
};

const conceptDoc = {
  schema_version: 1,
  kind: "concept",
  id: CONCEPT_ID,
  topic: "母權社會",
  name: "繼承規則",
  accepted_items: [
    conceptPhase("2024-03", "9999", [{ text: "長女繼承家名", awareness: "known", visibility: "public", effect_id: "E1" }]),
  ],
  current_proposal: [conceptPhase("2025-01", "9999", [{ text: "次女也可繼承家名" }], "作者還沒點頭")],
  rejected_items: [conceptPhase("0000", "9999", [{ text: "收養不算繼承" }], "與既有章節矛盾")],
};

const reviewLedger = {
  candidates: [
    { id: "cand-heir", target: "character:" + CONCEPT_ID, created_at: "2026-03-01T10:00:00Z", source: "story-review" },
  ],
  accepted: [
    { id: "cand-market", target: "world:world-river", accepted_at: "2026-02-02T09:00:00Z", content: "河階地每月逢三開市。" },
  ],
  rejected: [
    {
      id: "cand-twin",
      target: "faction:" + CONCEPT_ID,
      rejected_at: "2026-02-05T11:30:00Z",
      reason: "雙線繼承會拆掉第三卷的衝突",
      content: "次女也進入家名繼承。",
    },
  ],
};

const proposalItem = (itemId, target, after, itemStatus, rejection) => ({
  item_id: itemId,
  target,
  section: "sections.event_plan",
  op: "replace",
  item_type: "change",
  parent_item_id: null,
  path_hint: "outline/volume-1.json",
  before_md5: HASH_A,
  after,
  after_md5: HASH_B,
  item_status: itemStatus,
  rejection: rejection ?? null,
});

const proposalDoc = {
  schema_version: 2,
  kind: "proposal",
  id: "prop-1-2f4a9c",
  node: "outline/volume-1",
  attempt: 1,
  origin: null,
  created_at: "2026-03-05T08:00:00Z",
  proposal_status: "partial",
  rejection: null,
  supersedes: null,
  items: [
    proposalItem("i1", { kind: "character", id: CONCEPT_ID }, "長女在第三章回家。", "accepted", null),
    proposalItem("i2", { kind: "faction", id: "1a2b3c4d5e6f7a8b" }, "派閥改名。", "rejected", {
      reason: "改名會破壞已發表的卷名",
      at: "2026-03-06T09:15:00Z",
    }),
    proposalItem("i3", { kind: "volume-outline", id: null }, "追加一段春試。", "pending", null),
  ],
};

describe("概念檔的 phase 投影成共同視圖", () => {
  it("三份清單各自對應一種 outcome", () => {
    assert.deepEqual(errorsOf(conceptSchema, conceptDoc), []);
    const accepted = decision.fromConceptPhase({ concept_id: conceptDoc.id, list: "accepted", phase: conceptDoc.accepted_items[0] });
    const current = decision.fromConceptPhase({ concept_id: conceptDoc.id, list: "current_proposal", phase: conceptDoc.current_proposal[0] });
    const rejected = decision.fromConceptPhase({ concept_id: conceptDoc.id, list: "rejected", phase: conceptDoc.rejected_items[0] });
    assert.equal(accepted.outcome, "accepted");
    assert.equal(current.outcome, "pending");
    assert.equal(rejected.outcome, "rejected");
    for (const [view, phase] of [[accepted, conceptDoc.accepted_items[0]], [current, conceptDoc.current_proposal[0]], [rejected, conceptDoc.rejected_items[0]]]) {
      assert.equal(view.subject, "concept:" + CONCEPT_ID + "#" + phase.active_from + ".." + phase.active_until);
      assert.deepEqual(view.content, phase.effects);
      assert.equal(view.extra.active_from, phase.active_from);
      assert.equal(view.extra.active_until, phase.active_until);
    }
    assert.equal(accepted.reason, null);
    assert.equal(current.reason, "作者還沒點頭");
    assert.equal(rejected.reason, "與既有章節矛盾");
  });

  it("概念沒有表態時刻，at 就是 null", () => {
    const view = decision.fromConceptPhase({ concept_id: conceptDoc.id, list: "accepted", phase: conceptDoc.accepted_items[0] });
    assert.equal(view.at, null);
    assertNoLoss(conceptDoc.accepted_items[0], view, { represented: new Set(["reason"]), contentKey: "effects" });
  });

  it("未知清單或壞的 input 丟 TypeError", () => {
    const args = [
      [{ concept_id: CONCEPT_ID, list: "proposed", phase: conceptDoc.accepted_items[0] }, /未知 list/],
      [{ concept_id: CONCEPT_ID, list: "accepted", phase: "x" }, /phase 必須是物件/],
      [{ list: "accepted", phase: conceptDoc.accepted_items[0] }, /concept_id/],
      [{ concept_id: CONCEPT_ID, list: "accepted", phase: { effects: [] } }, /active_from/],
    ];
    for (const [input, message] of args) {
      assert.throws(() => decision.fromConceptPhase(input), message);
    }
  });
});

describe("文件內審核帳本的條目投影成共同視圖", () => {
  it("三份清單各自對應一種 outcome，時刻只抄真實寫下的那個欄位", () => {
    // candidates／accepted／rejected 各照 core 的 Candidate.Metadata／Candidate.Accepted／
    // Candidate.Rejected，整份帳本一次驗過。
    assert.deepEqual(errorsOf(core.$defs.Review, reviewLedger, core), []);
    const candidate = decision.fromReviewEntry({ list: "candidates", entry: reviewLedger.candidates[0] });
    const accepted = decision.fromReviewEntry({ list: "accepted", entry: reviewLedger.accepted[0] });
    const rejected = decision.fromReviewEntry({ list: "rejected", entry: reviewLedger.rejected[0] });
    assert.equal(candidate.outcome, "pending");
    assert.equal(accepted.outcome, "accepted");
    assert.equal(rejected.outcome, "rejected");
    assert.equal(candidate.subject, reviewLedger.candidates[0].target);
    assert.equal(accepted.subject, reviewLedger.accepted[0].target);
    assert.equal(rejected.subject, reviewLedger.rejected[0].target);
    assert.equal(candidate.at, "2026-03-01T10:00:00Z");
    assert.equal(accepted.at, "2026-02-02T09:00:00Z");
    assert.equal(rejected.at, "2026-02-05T11:30:00Z");
    assert.equal(accepted.reason, null);
    assert.equal(rejected.reason, "雙線繼承會拆掉第三卷的衝突");
    assert.deepEqual(accepted.content, reviewLedger.accepted[0].content);
    assert.deepEqual(rejected.content, reviewLedger.rejected[0].content);
    // 候選的內容本體在 .story/candidates 的候選檔裡，帳本沒有，所以 content 是 null。
    assert.equal(candidate.content, null);
    assert.equal(candidate.extra.id, "cand-heir");
    // 各清單被共同欄位表達的欄位不同：時刻欄只有真正進 view.at 的那一個算已表達。
    const representedByList = {
      candidates: new Set(["target", "created_at"]),
      accepted: new Set(["target", "accepted_at"]),
      rejected: new Set(["target", "rejected_at", "reason"]),
    };
    for (const [list, view] of [["candidates", candidate], ["accepted", accepted], ["rejected", rejected]]) {
      assertNoLoss(reviewLedger[list][0], view, { represented: representedByList[list], contentKey: "content" });
    }
  });

  it("條目沒寫時間與理由時，at 與 reason 都是 null", () => {
    const bare = { id: "cand-bare", target: "world:world-river" };
    const view = decision.fromReviewEntry({ list: "candidates", entry: bare });
    assert.equal(view.at, null);
    assert.equal(view.reason, null);
    assert.equal(view.content, null);
    assert.equal(view.extra.id, "cand-bare");
    assert.equal(Object.prototype.hasOwnProperty.call(view.extra, "created_at"), false);
  });

  it("未知清單或壞的 input 丟 TypeError", () => {
    const args = [
      [{ list: "withdrawn", entry: reviewLedger.accepted[0] }, /未知 list/],
      [{ list: "accepted", entry: { id: "x" } }, /target/],
      [{ list: "accepted", entry: "x" }, /entry 必須是物件/],
      [null, /input 必須是物件/],
    ];
    for (const [input, message] of args) {
      assert.throws(() => decision.fromReviewEntry(input), message);
    }
  });
});

describe("提案檔的 item 投影成共同視圖", () => {
  it("准、否、未表態三種 item 都能投影", () => {
    assert.deepEqual(errorsOf(proposalSchema, proposalDoc), []);
    const viewOf = (index) => decision.fromProposalItem({ proposal: proposalDoc, item: proposalDoc.items[index] });
    const accepted = viewOf(0);
    const rejected = viewOf(1);
    const pending = viewOf(2);
    assert.equal(accepted.outcome, "accepted");
    assert.equal(rejected.outcome, "rejected");
    assert.equal(pending.outcome, "pending");
    assert.equal(accepted.subject, "character:" + CONCEPT_ID);
    assert.equal(rejected.subject, "faction:1a2b3c4d5e6f7a8b");
    // 提案可以指向整份文件：target.id 是 null 時 subject 只剩 kind。
    assert.equal(pending.subject, "volume-outline");
    for (const [view, item] of [[accepted, proposalDoc.items[0]], [rejected, proposalDoc.items[1]], [pending, proposalDoc.items[2]]]) {
      assert.deepEqual(view.content, item.after);
      assert.equal(view.at, proposalDoc.created_at);
      assert.equal(view.extra.proposal_id, proposalDoc.id);
      assert.equal(view.extra.item_id, item.item_id);
      assertNoLoss(item, view, { represented: new Set(["target", "item_status"]), contentKey: "after" });
    }
    assert.equal(accepted.reason, null);
    assert.equal(rejected.reason, "改名會破壞已發表的卷名");
    assert.equal(pending.reason, null);
    // Rejection 的 at 放不進 view.at（那是提案的建立時刻），所以整份否決紀錄留在 extra。
    assert.deepEqual(rejected.extra.rejection, proposalDoc.items[1].rejection);
  });

  it("item_status 寫了視圖表達不了的值，照規則落到 pending，原值逐字留在 extra", () => {
    const odd = { ...proposalDoc.items[2], item_status: "reviewed" };
    const view = decision.fromProposalItem({ proposal: proposalDoc, item: odd });
    assert.equal(view.outcome, "pending");
    assert.equal(view.extra.item_status, "reviewed");
    assertNoLoss(odd, view, { represented: new Set(["target"]), contentKey: "after" });
  });

  it("item_status 是 rejected 但沒有否決紀錄，照規則算還沒表態", () => {
    const odd = { ...proposalDoc.items[1], rejection: null };
    const view = decision.fromProposalItem({ proposal: proposalDoc, item: odd });
    assert.equal(view.outcome, "pending");
    assert.equal(view.reason, null);
    assert.equal(view.extra.item_status, "rejected");
  });

  it("item_status 與是否帶否決紀錄不一致時，兩個值都留著", () => {
    const odd = { ...proposalDoc.items[0], rejection: { reason: "作者改主意", at: "2026-03-07T12:00:00Z" } };
    const view = decision.fromProposalItem({ proposal: proposalDoc, item: odd });
    assert.equal(view.outcome, "rejected");
    assert.equal(view.reason, "作者改主意");
    assert.equal(view.extra.item_status, "accepted");
    assert.deepEqual(view.extra.rejection, odd.rejection);
  });

  it("壞的 input 丟 TypeError", () => {
    const args = [
      [{ proposal: { id: "prop-1-2f4a9c" }, item: { ...proposalDoc.items[0], item_id: "" } }, /item_id/],
      [{ proposal: proposalDoc, item: { ...proposalDoc.items[0], target: { id: CONCEPT_ID } } }, /target\.kind/],
      [{ proposal: proposalDoc, item: { ...proposalDoc.items[0], target: null } }, /target 必須是物件/],
      [{ proposal: { created_at: "x" }, item: proposalDoc.items[0] }, /proposal\.id/],
      [{ proposal: proposalDoc, item: { ...proposalDoc.items[0], item_status: 7 } }, /item_status 必須是字串/],
      [{ proposal: proposalDoc, item: { ...proposalDoc.items[0], rejection: "no" } }, /rejection 必須是物件/],
    ];
    for (const [input, message] of args) {
      assert.throws(() => decision.fromProposalItem(input), message);
    }
  });
});

describe("三個來源共用同一個詞彙與同一個形狀", () => {
  const oneOfEach = () => [
    decision.fromConceptPhase({ concept_id: conceptDoc.id, list: "rejected", phase: conceptDoc.rejected_items[0] }),
    decision.fromReviewEntry({ list: "rejected", entry: reviewLedger.rejected[0] }),
    decision.fromProposalItem({ proposal: proposalDoc, item: proposalDoc.items[1] }),
  ];

  it("視圖只有那六欄，順序一致", () => {
    assert.deepEqual(decision.DECISION_FIELDS, ["subject", "outcome", "reason", "at", "content", "extra"]);
    for (const view of oneOfEach()) assert.deepEqual(Object.keys(view), decision.DECISION_FIELDS);
  });

  it("outcome 只有 accepted／rejected／pending 三個值", () => {
    assert.deepEqual(decision.OUTCOMES, ["accepted", "rejected", "pending"]);
    const seen = new Set();
    for (const view of oneOfEach()) {
      assert.ok(decision.OUTCOMES.includes(view.outcome), view.outcome);
      seen.add(view.outcome);
    }
    assert.deepEqual([...seen], ["rejected"]);
    // 同一個詞在三個來源指同一件事：三個來源的 rejected 都帶 reason 與原文。
    for (const view of oneOfEach()) {
      assert.equal(typeof view.reason, "string");
      assert.notEqual(view.content, null);
    }
  });

  it("reason 與 at 的型別只可能是字串或 null", () => {
    for (const view of oneOfEach()) {
      assert.ok(view.reason === null || typeof view.reason === "string");
      assert.ok(view.at === null || typeof view.at === "string");
    }
    const conceptView = decision.fromConceptPhase({ concept_id: conceptDoc.id, list: "accepted", phase: conceptDoc.accepted_items[0] });
    assert.equal(conceptView.at, null);
  });
});

// 兩個決策工具都必須真的用這個視圖：只被測試使用不算消費者。
describe("both decision tools publish the same list", () => {
  const REVIEW_CLI = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");
  const CONCEPT_CLI = resolve("packages/knowledge/oh-story/skills/story-concept/scripts/concept.js");

  it("the two CLIs print the same six-field shape and the same line format", () => {
    const dir = mkdtempSync(join(tmpdir(), "decision-clis-"));
    try {
      const reviewFile = join(dir, ".story", "reviews", "world.json");
      mkdirSync(dirname(reviewFile), { recursive: true });
      writeFileSync(reviewFile, JSON.stringify({
        schema_version: 1, kind: "review", id: "world", subject: "world:w1",
        candidates: [],
        accepted: [],
        rejected: [{ id: "mute-trade", target: "world:w1#laws", rejected_at: "2026-12-16T02:00:00Z", reason: "與現行的沉默法重複", content: "一切以硬幣計價。" }],
      }, null, 2) + "\n");
      writeFileSync(join(dir, "concept.json"), JSON.stringify({
        schema_version: 1, kind: "concept", id: CONCEPT_ID, topic: "母權社會", name: "繼承規則",
        accepted_items: [], current_proposal: [],
        rejected_items: [conceptPhase("0000", "9999", [{ text: "收養不算繼承" }], "與既有章節矛盾")],
      }, null, 2) + "\n");
      const run = (cli, flag, file) => spawnSync(process.execPath, [cli, "list", flag, file, "--json"], { cwd: dir, encoding: "utf8" });
      const review = run(REVIEW_CLI, "--review", ".story/reviews/world.json");
      const concept = run(CONCEPT_CLI, "--file", "concept.json");
      assert.equal(review.status, 0, review.stderr);
      assert.equal(concept.status, 0, concept.stderr);
      const views = [JSON.parse(review.stdout), JSON.parse(concept.stdout)];
      for (const [name, list] of [["review", views[0]], ["concept", views[1]]]) {
        assert.equal(list.length, 1, name);
        assert.deepEqual(Object.keys(list[0]), decision.DECISION_FIELDS, name);
        assert.deepEqual(list[0].outcome, "rejected", name);
        assert.equal(typeof list[0].reason, "string", name);
        assert.notEqual(list[0].content, null, name + " 要留住原文");
      }
      // 文字模式：兩邊都是同一種三欄行，第一個欄位只能是那三個值。
      const lineOf = (cli, flag, file) => spawnSync(process.execPath, [cli, "list", flag, file], { cwd: dir, encoding: "utf8" }).stdout.trimEnd();
      for (const [cli, flag, file] of [[REVIEW_CLI, "--review", ".story/reviews/world.json"], [CONCEPT_CLI, "--file", "concept.json"]]) {
        const line = lineOf(cli, flag, file);
        const [outcome, subject] = line.split(" ");
        assert.ok(decision.OUTCOMES.includes(outcome), line);
        assert.equal(outcome, "rejected");
        assert.ok(subject.length > 0 && !subject.includes("\t"), line);
        assert.equal(line.split(" ").length, 3, line);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
