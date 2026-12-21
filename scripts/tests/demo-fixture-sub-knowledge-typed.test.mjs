import assert from "node:assert/strict";
import { readdirSync, rmSync, writeFileSync, cpSync, mkdtempSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { execPath } from "node:process";
import { after, describe, it } from "node:test";

/**
 * The knowledge-typed subfeature on a complete small book: every kept event —
 * including the added arc E023/E024/E025 — is derived into a tracking-fact and
 * per-participant tracking-knowledge edges with the documented (and guessed)
 * fields, and the real reconciliation paths of knowledge_report.js report no
 * conflict on the fixture itself. Breakages are injected only in temp copies.
 */
import { assertBaseBook, readJson, schemas, validate } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-knowledge-typed");
const require = createRequire(import.meta.url);
const REPORT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js");
const MIGRATE = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_migrate.js");

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-typed-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const runReport = (book, chapter) => spawnSync(execPath, [REPORT, "--book", book, "--chapter", String(chapter)], { encoding: "utf8" });

describe("knowledge-typed fixture: derived typed layer over a small complete book", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("derives 19 facts that mirror the kept events, including the revealed E025", () => {
    const facts = readdirSync(join(FIXTURE, "tracking/facts")).filter((n) => n.endsWith(".json")).sort();
    assert.equal(facts.length, 19);
    const slugToPath = new Map();
    for (const row of readJson(FIXTURE, "tracking/_tracking-state.json").manifest.filter((r) => r.kind === "tracking-event")) {
      slugToPath.set(readJson(FIXTURE, "tracking", row.path).slug, row.path);
    }
    let revealed = 0;
    for (const name of facts) {
      const fact = readJson(FIXTURE, "tracking/facts", name);
      assert.deepEqual(validate(schemas.trackingFact, fact), [], name);
      assert.equal(fact.id, name.replace(".json", ""), "事實檔 id 就是事件 slug，不是另鑄的 x-tag");
      assert.equal(fact.sections.fact_id, fact.id);
      const ev = readJson(FIXTURE, "tracking", slugToPath.get(fact.id));
      assert.equal(fact.sections.statement, ev.sections.fact, "陳述逐字來自事件");
      assert.deepEqual(fact.sections.established_at, ev.sections.at);
      assert.equal(fact.sections.reader.reveal_state, ev.sections.reveals?.some((item) => String(item.fact_id).endsWith(fact.id)) ? "revealed" : "hidden", "讀者狀態只存在事實，事件只記揭露");
      assert.equal(ev.sections.reader, undefined, "事件不再持有讀者狀態");
      assert.equal(fact.sections.truth, "true", "truth 是全表單一的猜測，README 已標明");
      if (fact.sections.reader.reveal_state === "revealed") revealed += 1;
    }
    assert.equal(revealed, 1, "typed 層必須帶上一個已揭示事件（E025）");
  });

  it("derives 37 knowledge edges, one per participant, with guessed fields documented", () => {
    const edges = readdirSync(join(FIXTURE, "tracking/knowledge")).filter((n) => n.endsWith(".json"));
    assert.equal(edges.length, 37);
    const state = readJson(FIXTURE, "tracking/_tracking-state.json");
    const expected = new Set();
    for (const row of state.manifest.filter((r) => r.kind === "tracking-event")) {
      const ev = readJson(FIXTURE, "tracking", row.path);
      ev.sections.participants.forEach((holder, index) => expected.add(`${ev.slug}-${index + 1}`));
    }
    assert.equal(expected.size, 37);
    let witness = 0;
    for (const name of edges) {
      const edge = readJson(FIXTURE, "tracking/knowledge", name);
      assert.deepEqual(validate(schemas.trackingKnowledge, edge), [], name);
      assert.equal(edge.id, name.replace(".json", ""));
      assert.ok(expected.has(edge.id.replace(/^K-/, "")), name);
      assert.equal(edge.sections.belief_state, "knows", "belief_state 是猜測，README 已標明");
      assert.equal(edge.sections.learned_from, "witness");
      assert.equal(edge.sections.confidence, undefined, "沒把握就不寫 confidence");
      if (edge.id.startsWith("K-E025")) witness += 1;
    }
    assert.equal(witness, 4, "已揭示的 E025 要有四位參與者的 belief 邊");
  });

  it("reconciles clean at chapter 13, thins edges earlier, and migrates nothing", () => {
    const full = runReport(FIXTURE, 13);
    assert.equal(full.status, 0, full.stderr);
    assert.match(full.stdout, /事實 19 筆/u);
    assert.doesNotMatch(full.stdout, /衝突/u, "本體不許有對账衝突");
    assert.doesNotMatch(full.stdout, /未歸戶/u, "本體不許有未歸戶");
    assert.match(full.stdout, /character:霧崎千夏/u, "新增弧的 belief 邊要進入對账");
    const early = runReport(FIXTURE, 1);
    assert.equal(early.status, 0, early.stderr);
    const earlyHolders = (early.stdout.match(/知道：/g) || []).length;
    assert.ok(earlyHolders < 37 && earlyHolders > 0, "第 1 章只統計 learned_at ≤ 1 的邊");
    const migrate = spawnSync(execPath, [MIGRATE, "--book", FIXTURE], { encoding: "utf8" });
    assert.equal(migrate.status, 0, migrate.stderr);
    assert.match(migrate.stdout, /0/u, "沒有舊欄位可遷移");
  });

  it("exercises the reconciliation paths with breakage injected only in temp copies", () => {
    {
      const dir = copyFixture();
      const state = readJson(dir, "tracking/_tracking-state.json");
      const row = state.manifest.find((item) => item.kind === "tracking-event" && readJson(dir, "tracking", item.path).slug === "E021");
      assert.ok(row, "E021 必須在 manifest");
      const event = readJson(dir, "tracking", row.path);
      event.sections.reveals = [{ fact_id: "fact:E999", audience: "reader" }];
      const bytes = `${JSON.stringify(event, null, 2)}\n`;
      writeFileSync(join(dir, "tracking", row.path), bytes);
      row.md5 = createHash("md5").update(bytes).digest("hex");
      writeFileSync(join(dir, "tracking/_tracking-state.json"), `${JSON.stringify(state, null, 2)}\n`);
      const report = runReport(dir, 13);
      assert.match(report.stdout, /衝突 reveal_without_fact/u);
      assert.match(report.stdout, /E999/u);
    }
    {
      const dir = copyFixture();
      rmSync(join(dir, "tracking/knowledge/K-E021-2.json"));
      const report = runReport(dir, 13);
      assert.match(report.stdout, /衝突 timeline_character_without_belief/u);
      assert.match(report.stdout, /白山実咲/u);
    }
    {
      const dir = copyFixture();
      const edge = readJson(dir, "tracking/knowledge/K-E025-3.json");
      edge.sections.fact_id = "E999";
      writeFileSync(join(dir, "tracking/knowledge/K-E025-3.json"), `${JSON.stringify(edge, null, 2)}\n`);
      const report = runReport(dir, 13);
      assert.match(report.stdout, /未歸戶 \S*K-E025-3/u);
      assert.match(report.stdout, /不存在的事實 E999/u);
    }
    // the untouched fixture stays clean
    const clean = runReport(FIXTURE, 13);
    assert.doesNotMatch(clean.stdout, /衝突|未歸戶/u);
  });

  it("does not let the typed layer disturb the tracking layer's checks", () => {
    const check = spawnSync(
      execPath,
      [resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"), "check", "--project", FIXTURE, "--strict"],
      { encoding: "utf8" }
    );
    assert.equal(check.status, 0, check.stdout + check.stderr);
    const state = readJson(FIXTURE, "tracking/_tracking-state.json");
    assert.ok(!state.manifest.some((row) => row.path.startsWith("facts/") || row.path.startsWith("knowledge/")), "facts/ 與 knowledge/ 不進 manifest");
  });
});
