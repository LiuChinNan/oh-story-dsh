import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The review module on a complete small book: the two Review ledgers linked by
 * sections.review_id are filled into a real history — author raw inputs,
 * candidates with from_raw_input_ids provenance, an author-written baseline
 * decision (no candidate), a decide-shaped accept that settles a candidate, and a
 * reject that keeps the 原文 with a reason. Only the decisions are stored:
 * `decisions` is a map keyed by the candidate slug it settles, and accepted／
 * rejected are the views `listsOf` projects from it in `seq` order. The volume
 * fields are what the digest filters on. Every assertion binds to
 * `oh-story/module/review/v1`, and the real CLI
 * (review.js check／decide／project／pool／context／summary) is what answers;
 * the write path and both negatives run only in a temp copy, and a refused
 * write must leave the ledger byte-identical.
 */
import { assertBaseBook, readJson, refs, schemas, validate } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const { spawnSync } = require("node:child_process");
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
const { listsOf, decisionEntries } = require(resolve("packages/knowledge/oh-story/shared/scripts/review-ledger.js"));

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-review");
const REVIEW_JS = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");
const TRACKING = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js");
const SETTINGS_COMPILE = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js");
const BIBLE = resolve("packages/knowledge/oh-story/skills/story-bible/scripts/bible.js");

const WORLD_LEDGER = join(FIXTURE, ".story/reviews/world/c04e7553fa9deee7.json");
const FACTION_LEDGER = join(FIXTURE, ".story/reviews/faction/971533864af9e513.json");
const WORLD_REF = "world:1236187cd569d7d7";
const FACTION_REF = "faction:528b547c87d30c77";

const reviewModule = refs["oh-story/module/review/v1"];
const checkDef = (name, value) => {
  assert.ok(reviewModule.$defs[name], `review 模組必須有 ${name}`);
  return validate(reviewModule.$defs[name], value);
};

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-review-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

function runReview(args, cwd = resolve(".")) {
  return spawnSync(process.execPath, [REVIEW_JS, ...args], { encoding: "utf8", cwd });
}

const worldLedger = () => readJson(FIXTURE, ".story/reviews/world", "c04e7553fa9deee7.json");
const factionLedger = () => readJson(FIXTURE, ".story/reviews/faction", "971533864af9e513.json");
const worldSettings = () => readJson(FIXTURE, "settings/world", "總綱.json");
const factionSettings = () => readJson(FIXTURE, "settings/factions", "江戸氏一族.json");

describe("review fixture: real ledgers the tool itself checks, decides, projects and pools", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("keeps two linked ledgers that pass Review.Document, every entry fragment, and the tool's own check", () => {
    // the settings files link these ledgers; the ids and subjects must stay linked.
    assert.equal(worldSettings().sections.review_id, "review:c04e7553fa9deee7");
    assert.equal(factionSettings().sections.review_id, "review:971533864af9e513");
    for (const [ledgerFile, ledger, subject] of [
      [WORLD_LEDGER, worldLedger(), WORLD_REF],
      [FACTION_LEDGER, factionLedger(), FACTION_REF],
    ]) {
      assert.deepEqual(validate(schemas.review, ledger), [], `${ledgerFile} 必須是 Review.Document`);
      assert.equal(ledger.subject, subject, "subject 必須等於設定檔的 <kind>:<id>");
      // 只有兩份清單會落盤：作者原話與候選。
      const seen = new Set();
      const once = (id) => {
        assert.ok(!seen.has(id), `id 空間共用：${id} 只能出現一次`);
        seen.add(id);
      };
      for (const [list, def] of [["raw_inputs", "RawInput"], ["candidates", "Candidate"]]) {
        for (const entry of ledger[list]) {
          assert.deepEqual(checkDef(def, entry), [], `${list}/${entry.id}`);
          once(entry.id);
        }
      }
      // 決定只存一份：decisions 的鍵是它認領的候選 slug，值照 $defs.Review.Decision 驗。
      assert.equal(ledger.accepted, undefined, "accepted 不是落盤的欄位");
      assert.equal(ledger.rejected, undefined, "rejected 不是落盤的欄位");
      // 兩個視圖 $defs 仍然是讀取形狀：由 decisions 按 seq 投影，逐條照視圖 $defs 驗。
      const views = listsOf(ledger);
      const candidateIds = new Set(ledger.candidates.map((entry) => entry.id));
      for (const [key, decision] of decisionEntries(ledger)) {
        assert.deepEqual(checkDef("Review.Decision", decision), [], `decisions/${key}`);
        once(decision.id);
        const view = [...views.accepted, ...views.rejected].find((entry) => entry.id === decision.id);
        assert.ok(view, `decisions/${key} 要投影出一個視圖條目`);
        assert.equal(view.outcome === undefined, true, "視圖不帶 outcome：它按 accepted／rejected 分邊");
        assert.equal(view.candidate_slug, candidateIds.has(key) ? key : undefined, `decisions/${key} 的視圖只能由鍵認出候選`);
      }
      // 決定順序由 seq 定義，不靠 JSON 鍵序；同一本帳本內 seq 唯一且遞增。
      const seqs = decisionEntries(ledger).map(([, decision]) => decision.seq);
      assert.deepEqual(seqs, [...seqs].sort((left, right) => left - right), "seq 要遞增");
      assert.equal(new Set(seqs).size, seqs.length, "seq 在同一本帳本內唯一");
      // 視圖本身逐條照兩個讀取 $defs 驗，計數與 decisions 一致。
      for (const [view, def] of [["accepted", "Candidate.Accepted"], ["rejected", "Candidate.Rejected"]]) {
        for (const entry of views[view]) {
          assert.deepEqual(checkDef(def, entry), [], `${view}/${entry.id}`);
        }
      }
      assert.equal(
        views.accepted.length + views.rejected.length,
        Object.keys(ledger.decisions).length,
        "每份決定恰好投影進一個視圖"
      );
    }
    const worldCheck = runReview(["check", "--review", WORLD_LEDGER, "--json"]);
    assert.equal(worldCheck.status, 0, worldCheck.stdout + worldCheck.stderr);
    assert.deepEqual(JSON.parse(worldCheck.stdout), {
      ok: true,
      errors: [],
      counts: { candidate: 3, accepted: 2, rejected: 1, "raw-input": 3 },
    });
    const factionCheck = runReview(["check", "--review", FACTION_LEDGER, "--json"]);
    assert.equal(factionCheck.status, 0, factionCheck.stdout + factionCheck.stderr);
    assert.deepEqual(JSON.parse(factionCheck.stdout), {
      ok: true,
      errors: [],
      counts: { candidate: 1, accepted: 1, rejected: 0, "raw-input": 1 },
    });
  });

  it("proves the provenance chain, the rejection memory and the volume counts", () => {
    const w = worldLedger();
    const wViews = listsOf(w);
    const rawIds = new Set(w.raw_inputs.map((r) => r.id));
    assert.deepEqual([...rawIds], ["raw-001", "raw-002", "raw-003"]);
    // every candidate names the author words it grew from, and they resolve.
    assert.deepEqual(
      w.candidates.map((c) => [c.id, c.from_raw_input_ids]),
      [["cand-laws-001", ["raw-001"]], ["cand-lawadd-001", ["raw-002"]], ["cand-logline-002", ["raw-003"]]]
    );
    for (const candidate of w.candidates) {
      assert.ok(candidate.source.length > 0, `${candidate.id} 要寫出提案來源`);
      for (const ref of candidate.from_raw_input_ids) assert.ok(rawIds.has(ref), `${candidate.id} 指向不存在的原話：${ref}`);
    }
    // one decision is author-written (keyed by its own id, so the view has no candidate_slug);
    // one settles a candidate, and the map key is what names that candidate.
    assert.deepEqual(Object.keys(w.decisions), ["base-logline", "cand-laws-001", "cand-lawadd-001"]);
    assert.deepEqual(wViews.accepted.map((a) => a.candidate_slug ?? null), [null, "cand-laws-001"]);
    assert.deepEqual(
      wViews.accepted.map((a) => a.target),
      [`${WORLD_REF}#logline`, `${WORLD_REF}#laws`]
    );
    assert.deepEqual(wViews.accepted[1].content, worldSettings().sections.laws, "已接受的 laws 就是設定檔現行 laws");
    // the rejection keeps a reason and the原文, and its draft law id is minted, not typed.
    assert.equal(wViews.rejected.length, 1);
    const rejected = wViews.rejected[0];
    assert.equal(w.decisions["cand-lawadd-001"].id, "rej-lawadd-001", "決定以它表態的候選 slug 為鍵");
    assert.equal(w.decisions["cand-lawadd-001"].outcome, "reject");
    assert.equal(rejected.candidate_slug, "cand-lawadd-001");
    assert.ok(rejected.reason.includes("不得再提第二次"), "否決理由是下次生成的輸入");
    assert.deepEqual(rejected.content.slice(0, 3), worldSettings().sections.laws, "被否決的原文留住原樣");
    const draft = rejected.content[3];
    assert.equal(draft.id, mintXTag("world.laws.id", "c04e7553fa9deee7:law-4-draft"), "草稿 law id 是 mintXTag 配發的");
    assert.deepEqual(
      w.candidates.find((c) => c.id === "cand-lawadd-001").content,
      rejected.content,
      "決定保留的是候選原來的 content"
    );
    // the faction ledger repeats the same shape under a faction subject.
    const f = factionLedger();
    assert.deepEqual(f.candidates.map((c) => [c.id, c.from_raw_input_ids]), [["cand-norms-001", ["raw-001"]]]);
    assert.equal(f.decisions["cand-norms-001"].id, "acc-norms-001");
    assert.equal(listsOf(f).accepted[0].candidate_slug, "cand-norms-001");
    assert.deepEqual(listsOf(f).accepted[0].content, factionSettings().sections.norms);
    // volume is an explicit field on 6 stored entries, and the volume digest counts only those.
    assert.equal(
      [w, f].reduce((n, l) => n
        + [l.raw_inputs, l.candidates].reduce((m, list) => m + list.filter((e) => e.volume === 1).length, 0)
        + Object.values(l.decisions).filter((d) => d.volume === 1).length, 0),
      6,
      "六條條目帶 volume 1"
    );
    const wSummary = runReview(["summary", "--review", WORLD_LEDGER, "--volume", "1", "--json"]);
    assert.equal(wSummary.status, 0, wSummary.stdout + wSummary.stderr);
    const wDigest = JSON.parse(wSummary.stdout);
    assert.deepEqual(wDigest.totals, { pending: 1, accepted: 0, rejected: 1 }, "卷末摘要只數帶 volume 的條目");
    assert.deepEqual(
      Object.fromEntries(Object.entries(wDigest.targets).map(([t, s]) => [t, { pending: s.pending.length, accepted: s.accepted, rejected: s.rejected }])),
      { [`${WORLD_REF}#logline`]: { pending: 1, accepted: 0, rejected: 0 }, [`${WORLD_REF}#laws`]: { pending: 0, accepted: 0, rejected: 1 } }
    );
    const fSummary = runReview(["summary", "--review", FACTION_LEDGER, "--volume", "1", "--json"]);
    assert.equal(fSummary.status, 0, fSummary.stdout + fSummary.stderr);
    assert.deepEqual(JSON.parse(fSummary.stdout).totals, { pending: 0, accepted: 1, rejected: 0 });
  });

  it("projects the document: accepted values equal the settings, the pending candidate previews, --base keeps the rest", () => {
    const cfg = worldSettings();
    const plain = runReview(["project", "--review", WORLD_LEDGER, "--json"]);
    assert.equal(plain.status, 0, plain.stdout + plain.stderr);
    const { document, source } = JSON.parse(plain.stdout);
    assert.deepEqual(document, { schema_version: 1, kind: "world", id: cfg.id, sections: document.sections }, "投影文件就是 subject 的文件形状");
    assert.deepEqual(source, { logline: "candidate", laws: "accepted" }, "段落來源：待決候選以 candidate 覆寫预览");
    assert.deepEqual(document.sections.laws, cfg.sections.laws, "已接受的段落投影等於設定現值");
    const pending = worldLedger().candidates.find((c) => c.id === "cand-logline-002");
    assert.deepEqual(document.sections.logline, pending.content, "待決的 logline 草稿以预览出現");
    assert.notDeepEqual(document.sections.logline, cfg.sections.logline, "設定檔仍保留現行 logline：候選沒有直接落盤");
    assert.equal(document.sections.notes, undefined, "沒有帳本條目的段落不憑空出現");
    const withBase = runReview(["project", "--review", WORLD_LEDGER, "--base", join(FIXTURE, "settings/world/總綱.json"), "--json"]);
    assert.equal(withBase.status, 0, withBase.stdout + withBase.stderr);
    const fallback = JSON.parse(withBase.stdout);
    assert.deepEqual(fallback.document.sections.notes, cfg.sections.notes, "--base 保留未被點名的段落（遷移期回退）");
    assert.deepEqual(fallback.source, source);
  });

  it("pools per target and shows the generation context with its rejection memory", () => {
    const cfg = worldSettings();
    const pool = runReview(["pool", "--review", WORLD_LEDGER, "--json"]);
    assert.equal(pool.status, 0, pool.stdout + pool.stderr);
    const { targets } = JSON.parse(pool.stdout);
    const laws = targets[`${WORLD_REF}#laws`];
    assert.deepEqual(laws.candidates, [], "已決定的候選離開待決");
    assert.deepEqual(laws.decided, [
      { candidate: "cand-laws-001", decision: "acc-laws-001", outcome: "accepted" },
      { candidate: "cand-lawadd-001", decision: "rej-lawadd-001", outcome: "rejected" },
    ], "已決定的候選在 decided 裡仍可被清點");
    assert.deepEqual(laws.accepted_pool.map((a) => a.id), ["acc-laws-001"]);
    assert.deepEqual(laws.current, cfg.sections.laws, "current 是最後一笔已接受值");
    const logline = targets[`${WORLD_REF}#logline`];
    assert.deepEqual(logline.candidates.map((c) => c.id), ["cand-logline-002"], "待決候選留在池裡");
    assert.deepEqual(logline.current, logline.candidates[0].content, "未決候選就是現在的值");
    assert.equal(logline.current_source, "candidate");
    const one = runReview(["pool", "--review", WORLD_LEDGER, "--target", `${WORLD_REF}#laws`, "--json"]);
    assert.deepEqual(Object.keys(JSON.parse(one.stdout).targets), [`${WORLD_REF}#laws`], "--target 只看一個 target");

    const context = runReview(["context", "--review", WORLD_LEDGER, "--json"]);
    assert.equal(context.status, 0, context.stdout + context.stderr);
    const ctx = JSON.parse(context.stdout);
    assert.equal(ctx.subject, WORLD_REF);
    assert.equal(ctx.raw_inputs.current.id, "raw-003", "省略 --raw-input 取最新一條");
    assert.deepEqual(ctx.raw_inputs.previous.map((r) => r.id), ["raw-001", "raw-002"]);
    assert.deepEqual(ctx.accepted.map((a) => a.id), ["base-logline", "acc-laws-001"]);
    assert.deepEqual(ctx.rejected.map((r) => r.id), ["rej-lawadd-001"]);
    const chosen = runReview(["context", "--review", WORLD_LEDGER, "--raw-input", "raw-001", "--json"]);
    assert.equal(JSON.parse(chosen.stdout).raw_inputs.current.id, "raw-001");
    const limited = runReview(["context", "--review", WORLD_LEDGER, "--limit", "1", "--json"]);
    const cut = JSON.parse(limited.stdout);
    assert.deepEqual(cut.accepted.map((a) => a.id), ["acc-laws-001"], "--limit 取最新的一段");
    const text = runReview(["context", "--review", WORLD_LEDGER]);
    assert.match(text.stdout, /已否決（不要重提）/u);
    assert.match(text.stdout, /不得再提第二次/u, "否決理由必須出現在生成前 context 裡");
  });

  it("decides through the real CLI in a temp copy, and a second decision is refused byte-for-byte", () => {
    const dir = copyFixture();
    const ledgerFile = join(dir, ".story/reviews/world/c04e7553fa9deee7.json");
    const first = runReview(["decide", "--review", ledgerFile, "--candidate", "cand-logline-002", "--id", "acc-logline-002", "--decision", "accept", "--json"]);
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.deepEqual(JSON.parse(first.stdout), {
      file: ledgerFile,
      id: "acc-logline-002",
      decision: "accept",
      candidate: "cand-logline-002",
      counts: { candidate: 3, accepted: 3, rejected: 1, "raw-input": 3 },
    });
    const written = readFileSync(ledgerFile);
    const after = JSON.parse(written.toString());
    // 決定落在 decisions，鍵就是被表態的候選 slug。
    const decision = after.decisions["cand-logline-002"];
    assert.equal(decision.id, "acc-logline-002");
    assert.equal(decision.outcome, "accept");
    assert.equal(decision.seq, 4, "決定接在既有三筆之後，按 seq 排序");
    assert.deepEqual(decision.content, worldLedger().candidates.find((c) => c.id === "cand-logline-002").content, "決定複製候選的 content");
    assert.equal(listsOf(after).accepted.find((a) => a.id === "acc-logline-002").candidate_slug, "cand-logline-002");
    // the same candidate may not be decided twice — and the refusal writes nothing.
    const twice = runReview(["decide", "--review", ledgerFile, "--candidate", "cand-logline-002", "--id", "acc-logline-003", "--decision", "accept"]);
    assert.equal(twice.status, 1, "第二次決定必須被拒");
    assert.match(twice.stderr, /已經有決定：decisions\[cand-logline-002\]/u);
    assert.deepEqual(readFileSync(ledgerFile), written, "拒寫之後帳本位元組不變（append-only）");
    // appending a taken id is refused the same way, and rejects write nothing either.
    const dup = runReview(["decide", "--review", ledgerFile, "--candidate", "cand-laws-001", "--id", "base-logline", "--decision", "accept"]);
    assert.equal(dup.status, 1);
    assert.match(dup.stderr, /已經有 id「base-logline」/u);
    assert.deepEqual(readFileSync(ledgerFile), written);
    // the candidate lists keep every candidate: nothing moved or deleted.
    assert.equal(after.candidates.length, 3);
    // the fixture's own ledger was never touched by any of this.
    const fixtureCheck = runReview(["check", "--review", WORLD_LEDGER, "--json"]);
    assert.deepEqual(JSON.parse(fixtureCheck.stdout).counts, { candidate: 3, accepted: 2, rejected: 1, "raw-input": 3 });
  });

  it("flags a decision that names no existing candidate through check — injected only in a temp copy", () => {
    const dir = copyFixture();
    const ledgerFile = join(dir, ".story/reviews/world/c04e7553fa9deee7.json");
    const ledger = JSON.parse(readFileSync(ledgerFile, "utf8"));
    const seq = Math.max(...Object.values(ledger.decisions).map((d) => d.seq)) + 1;
    // 決定由 decisions 的鍵認出對象：鍵指不到任何候選，就是這本書的破處。
    ledger.decisions["cand-does-not-exist"] = {
      id: "acc-dangling",
      outcome: "accept",
      decided_at: "2026-11-19T00:00:00Z",
      target: `${WORLD_REF}#laws`,
      content: [],
      seq,
    };
    writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + "\n");
    const bad = runReview(["check", "--review", ledgerFile, "--json"]);
    assert.equal(bad.status, 1, "悬空的決定鍵必須被 check 抓到");
    const report = JSON.parse(bad.stdout);
    assert.equal(report.ok, false);
    assert.deepEqual(report.errors, ["decisions[cand-does-not-exist] 既不是候選 slug，鍵也不等於決定 id acc-dangling"]);
    // 把 candidate_slug 寫成決定的一欄也不是契約：對象只由鍵点名，所以 $defs.Decision 沒有這一欄。
    assert.equal(reviewModule.$defs["Review.Decision"].properties.candidate_slug, undefined);
    assert.ok(checkDef("Review.Decision", {
      id: "acc-dangling", outcome: "accept", decided_at: "2026-11-19T00:00:00Z",
      target: `${WORLD_REF}#laws`, content: [], seq, candidate_slug: "cand-does-not-exist",
    }).length > 0, "Decision 不接受 candidate_slug 欄位");
    const fixtureCheck = runReview(["check", "--review", WORLD_LEDGER, "--json"]);
    assert.equal(fixtureCheck.status, 0, "fixture 本體仍是乾淨的：反例只存在於暫存副本");
  });

  it("keeps the base book green under the repo's own checkers with the ledgers filled", () => {
    const tracking = spawnSync(process.execPath, [TRACKING, "check", "--project", FIXTURE, "--strict"], { encoding: "utf8" });
    assert.equal(tracking.status, 0, tracking.stdout + tracking.stderr);
    const compile = spawnSync(process.execPath, [SETTINGS_COMPILE, "check", "--book", FIXTURE], { encoding: "utf8" });
    assert.equal(compile.status, 0, compile.stdout + compile.stderr);
    assert.ok(existsSync(join(FIXTURE, "settings/_index.json")), "設定索引由 bible.js index --apply 產生");
    const bible = spawnSync(process.execPath, [BIBLE, "check", "--book", FIXTURE], { encoding: "utf8" });
    assert.equal(bible.status, 1, bible.stdout + bible.stderr);
    const byRule = {};
    for (const line of bible.stdout.trim().split("\n")) byRule[line.split(/\s+/u)[0]] = (byRule[line.split(/\s+/u)[0]] || 0) + 1;
    assert.deepEqual(byRule, { "name-mismatch": 9 }, "唯一允許的發現就是底册既有的九筆 name-mismatch");
    assert.doesNotMatch(bible.stdout, /review-ledger|index-/u, "填滿的帳本與設定索引都必須被 bible check 接受");
  });
});
