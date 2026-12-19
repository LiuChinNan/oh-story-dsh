import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * AGENTS.md 的「待確認先提案」規則要可驗，而不是只靠人讀。
 * 檢查三件事：機器可讀的 rule 標記（意圖）、原話還在（措辭是契約的一部分）、
 * 沒有舊的衝突條文（停下來問／提案不必先問）。
 * 這三重檢查在 experiment 中對四種變體（原樣、改寫、刪除、加回衝突）全數判對；
 * 單獨用 grep 或單獨用結構化標記都會漏一種。
 */

const AGENTS = readFileSync(resolve("AGENTS.md"), "utf8");

function rulesOf(text) {
  return [...text.matchAll(/<!--\s*rule:([a-z0-9-]+)\s*([^>]*)-->/gu)].map((match) => ({
    id: match[1],
    attributes: Object.fromEntries([...match[2].matchAll(/([a-z-]+)="([^"]*)"/gu)].map((item) => [item[1], item[2]])),
  }));
}

describe("AGENTS.md 的待確認規則", () => {
  const rules = rulesOf(AGENTS);

  it("恰好宣告一次 confirm-first", () => {
    assert.deepEqual(rules.filter((rule) => rule.id === "confirm-first").map((rule) => rule.id), ["confirm-first"]);
  });

  it("帶機器可讀的範圍、優先序與禁止事項", () => {
    const rule = rules.find((item) => item.id === "confirm-first");
    assert.ok(rule, "缺 confirm-first 標記");
    assert.equal(rule.attributes.scope, "uncertain-only");
    assert.equal(rule.attributes.precedence, "auto-continue");
    const forbidden = (rule.attributes.forbid ?? "").split(",");
    assert.ok(forbidden.includes("announce-then-stop"), "要禁止宣告後停止");
    assert.ok(forbidden.includes("ask-before-proposal"), "要禁止在提案前先問");
  });

  it("保留作者的原話", () => {
    assert.match(AGENTS, /有待確認的時候，先提供 proposal 再問我/u);
  });

  it("沒有留下舊的衝突條文", () => {
    assert.doesNotMatch(AGENTS, /停下來問/u);
    assert.doesNotMatch(AGENTS, /提案不必先問/u);
  });
});
