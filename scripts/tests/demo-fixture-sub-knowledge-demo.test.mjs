import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execPath } from "node:process";
import { after, describe, it } from "node:test";

/**
 * The knowledge-demo subfeature on a complete small book: `knowledge_report.js`
 * and the proposal address layer read only the entry files and the ledger — never
 * the derived .md views. The book carries the documented entropy expansion, so
 * the report shows mixed reveal states (18 hidden + 1 revealed) and a 7th
 * character; the counts are asserted, and a one-chapter trim would fail them.
 */
import { assertBaseBook } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-knowledge-demo");
const require = createRequire(import.meta.url);
const SCRIPT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js");
const proposals = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-kd-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const run = (book, chapter = "13") => spawnSync(execPath, [SCRIPT, "--book", book, "--chapter", chapter], { encoding: "utf8" });

describe("knowledge-demo fixture: the knowledge report over a small complete book", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("reports 19 facts with mixed reader states and seven character rows", () => {
    const result = run(FIXTURE);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^knowledge-report 蟻后的前夜 第13章$/mu);
    assert.match(result.stdout, /事實 24 筆/u);
    assert.match(result.stdout, /讀者已知 1 筆，未知 23 筆/u);
    const facts = result.stdout.split("\n").filter((line) => /^  E\d{3} /u.test(line));
    assert.equal(facts.length, 19);
    assert.equal(facts.filter((line) => line.includes("（未揭示）")).length, 18);
    assert.ok(facts.some((line) => line.includes("第13章揭示")), "新增弧的 E025 必須已揭示");
    for (const [id, count] of [["111526bb4fc393fa", 1], ["4a230e02c58f020c", 1], ["61c21acd7dd22d3d", 1], ["d14a0345d6a41c15", 2]]) {
      assert.match(result.stdout, new RegExp("^  " + id + " 已知 " + count + " 項", "mu"), id);
    }
  });

  it("addresses every ledger entry through the proposal layer", () => {
    const counts = {};
    for (const entry of proposals.trackingViews(FIXTURE)) counts[entry.target.kind] = (counts[entry.target.kind] ?? 0) + 1;
    assert.equal(counts["tracking-event"], 19);
    assert.equal(counts["tracking-promise"], 14);
    assert.ok(counts["tracking-character-state"] >= 7);
  });

  it("does not read the derived .md views", () => {
    const copy = copyFixture();
    const md = [];
    const walk = (dir) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".md")) md.push(full);
      }
    };
    walk(join(copy, "tracking"));
    assert.ok(md.length > 0);
    for (const file of md) rmSync(file);
    const stripped = run(copy);
    const original = run(FIXTURE);
    assert.equal(stripped.status, 0, stripped.stderr);
    assert.equal(stripped.stdout, original.stdout, "報告只讀條目與主帳，逐字不變");
  });
});
