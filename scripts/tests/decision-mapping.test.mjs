import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * decision.js 是審核帳本的讀取視圖：同一筆決定不管在哪份清單，都投影成同一個六欄形狀。
 * 它不讀寫檔案，也不做驗證；壞的輸入一律丟 TypeError，不回半筆。
 */

const require = createRequire(import.meta.url);
const decision = require(resolve("packages/knowledge/oh-story/shared/scripts/decision.js"));

const ENTRY = (over = {}) => ({
  id: "coin-law",
  target: "world:w1#laws",
  accepted_at: "2026-12-16T01:00:00Z",
  content: { statement: "沉默可以抵債。" },
  ...over,
});

describe("審核帳本的條目投影成共同視圖", () => {
  it("三份清單各自對應一種 outcome，時刻只抄真實寫下的那個欄位", () => {
    const accepted = decision.fromReviewEntry({ list: "accepted", entry: ENTRY() });
    assert.equal(accepted.outcome, "accepted");
    assert.equal(accepted.at, "2026-12-16T01:00:00Z");
    assert.equal(accepted.subject, "world:w1#laws");
    assert.deepEqual(accepted.content, { statement: "沉默可以抵債。" });

    const rejected = decision.fromReviewEntry({
      list: "rejected",
      entry: ENTRY({ rejected_at: "2026-12-16T02:00:00Z", reason: "與現行的沉默法重複", accepted_at: undefined }),
    });
    assert.equal(rejected.outcome, "rejected");
    assert.equal(rejected.at, "2026-12-16T02:00:00Z");
    assert.equal(rejected.reason, "與現行的沉默法重複");

    const pending = decision.fromReviewEntry({
      list: "candidates",
      entry: ENTRY({ created_at: "2026-12-16T00:00:00Z", accepted_at: undefined }),
    });
    assert.equal(pending.outcome, "pending");
    assert.equal(pending.at, "2026-12-16T00:00:00Z");
  });

  it("條目沒寫時間與理由時，at 與 reason 都是 null", () => {
    const view = decision.fromReviewEntry({ list: "candidates", entry: { id: "x", target: "world:w1" } });
    assert.equal(view.at, null);
    assert.equal(view.reason, null);
    assert.equal(view.content, null);
  });

  it("未知清單或壞的 input 丟 TypeError", () => {
    for (const [input, message] of [
      [{ list: "proposed", entry: ENTRY() }, /未知 list/],
      [{ list: "accepted", entry: null }, /必須是物件/],
      [{ list: "accepted", entry: { id: "x" } }, /target/],
      [{ list: "accepted", entry: ENTRY({ accepted_at: "" }) }, /accepted_at/],
    ]) {
      assert.throws(() => decision.fromReviewEntry(input), message);
    }
  });
});

describe("視圖的邊界", () => {
  it("只有那六欄，順序一致", () => {
    assert.deepEqual(decision.DECISION_FIELDS, ["subject", "outcome", "reason", "at", "content", "extra"]);
    const view = decision.fromReviewEntry({ list: "accepted", entry: ENTRY() });
    assert.deepEqual(Object.keys(view), decision.DECISION_FIELDS);
  });

  it("outcome 只有 accepted／rejected／pending 三個值", () => {
    assert.deepEqual(decision.OUTCOMES, ["accepted", "rejected", "pending"]);
    for (const list of ["candidates", "accepted", "rejected"]) {
      const view = decision.fromReviewEntry({ list, entry: ENTRY({ created_at: "2026-12-16T00:00:00Z" }) });
      assert.ok(decision.OUTCOMES.includes(view.outcome), list);
    }
  });

  it("沒有丟資料：來源的每個欄位都出現在 view 的共同欄位或 extra", () => {
    const entry = ENTRY({ reason: "作者的理由", extra_field: 7 });
    const view = decision.fromReviewEntry({ list: "accepted", entry });
    const seen = new Set([
      view.subject === entry.target ? "target" : null,
      view.reason === entry.reason ? "reason" : null,
      view.at === entry.accepted_at ? "accepted_at" : null,
      view.content === entry.content ? "content" : null,
      ...Object.keys(view.extra),
    ].filter(Boolean));
    for (const key of Object.keys(entry)) assert.ok(seen.has(key), key + " 不見了");
  });

  it("reason 與 at 的型別只可能是字串或 null", () => {
    for (const list of ["candidates", "accepted", "rejected"]) {
      const view = decision.fromReviewEntry({ list, entry: ENTRY({ created_at: "2026-12-16T00:00:00Z" }) });
      assert.ok(view.reason === null || typeof view.reason === "string");
      assert.ok(view.at === null || typeof view.at === "string");
    }
  });

  it("文字模式是三欄：outcome、subject、reason 或 -", () => {
    const view = decision.fromReviewEntry({ list: "accepted", entry: ENTRY() });
    assert.equal(decision.renderDecisionLine(view), "accepted world:w1#laws -");
  });
});

// 這個視圖必須真的被工具使用：只被測試使用不算消費者。
describe("review CLI publishes the list", () => {
  const REVIEW_CLI = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");

  it("review.js list --json prints the six-field shape", () => {
    const dir = mkdtempSync(join(tmpdir(), "decision-cli-"));
    try {
      const file = join(dir, ".story", "reviews", "world.json");
      mkdirSync(dirname(file), { recursive: true });
      // 落盤只有一份決定：accepted／rejected 由 decisions 投影，所以檔案裡沒有那兩個欄位。
      writeFileSync(file, JSON.stringify({
        schema_version: 1, kind: "review", id: "world", subject: "world:w1", raw_inputs: [],
        candidates: [],
        decisions: {
          "mute-trade": { id: "mute-trade", outcome: "reject", decided_at: "2026-12-16T02:00:00Z", target: "world:w1#laws", content: "一切以硬幣計價。", reason: "與現行的沉默法重複", seq: 1 },
        },
      }, null, 2) + "\n");
      const result = spawnSync(process.execPath, [REVIEW_CLI, "list", "--review", ".story/reviews/world.json", "--json"], { cwd: dir, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
      const views = JSON.parse(result.stdout);
      assert.equal(views.length, 1);
      assert.deepEqual(Object.keys(views[0]), decision.DECISION_FIELDS);
      const line = spawnSync(process.execPath, [REVIEW_CLI, "list", "--review", ".story/reviews/world.json"], { cwd: dir, encoding: "utf8" }).stdout.trimEnd();
      assert.match(line, /^rejected world:w1#laws 與現行的沉默法重複$/u);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
