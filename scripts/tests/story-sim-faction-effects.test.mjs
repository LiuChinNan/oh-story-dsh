import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const SCRIPT = join(scripts, "story-sim.js");
const trackingCommit = require(join(scripts, "tracking_commit.js"));
const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-faction-effects");

function runSim(args, cwd) {
  return spawnSync(execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
}

function withBook(run) {
  // macOS 的 tmpdir 是符號連結：解析真實路徑，plan 檔才落在 CLI 認可的工作目錄內。
  const book = realpathSync(mkdtempSync(join(tmpdir(), "story-sim-faction-")));
  try {
    cpSync(FIXTURE, book, { recursive: true });
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const factionFile = (book) => {
  const row = trackingCommit.loadState(book).manifest.find((item) => item.kind === "tracking-faction");
  return join(book, "tracking", row.path);
};
const logFile = (book) => join(book, "tracking", "records", "ch-001.triggers.json");

function planWithFactionSlot(book) {
  const planFile = join(book, "plan.json");
  const init = runSim(["plan", "init", "--out", planFile, "--seed", "5"], book);
  assert.equal(init.status, 0, init.stderr);
  const edit = runSim(
    ["plan", "edit", "--file", planFile, "--slot", "1", "--event", "evt-faction-shift", "--chapter", "1",
      "--month", "9", "--cast", "asakura-yuma", "--point", "beat:B1"],
    book
  );
  assert.equal(edit.status, 0, edit.stderr);
  return { planFile, statesDir: join(book, "tracking", "personal") };
}

describe("story-sim faction effects hand off a patch", () => {
  it("dry-run 產出 patch 與 resolved 記錄，但不碰 tracking 檔", () => withBook((book) => {
    const { planFile, statesDir } = planWithFactionSlot(book);
    const factionBefore = readFileSync(factionFile(book), "utf8");

    const dry = runSim(["plan", "apply", "--file", planFile, "--states", statesDir, "--dry-run", "--json"], book);
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    const result = JSON.parse(dry.stdout);

    // patch：草稿值是 20 + 5 = 25；world 在本切片恆為空。
    assert.equal(result.tracking_patch.faction_snapshots["b8c2579a1cd4e781"].influence, 25);
    assert.deepEqual(result.tracking_patch.world_snapshots, {});

    // 觸發記錄的 resolved 帶派系路徑與前後值。
    assert.equal(result.records.length, 1);
    const row = result.records[0].resolved.find((r) => r.path === "factions.b8c2579a1cd4e781.influence");
    assert.ok(row, "resolved 必須含 factions.b8c2579a1cd4e781.influence");
    assert.deepEqual({ before: row.before, after: row.after }, { before: 20, after: 25 });

    // 只交 patch：tracking 檔逐字節不變，也不寫日誌。
    assert.equal(readFileSync(factionFile(book), "utf8"), factionBefore);
    assert.ok(!existsSync(logFile(book)), "dry-run 不該寫觸發日誌");
  }));

  it("正式套用寫角色狀態與日誌，但派系條目檔與 manifest 摘要逐字節不變", () => withBook((book) => {
    const { planFile, statesDir } = planWithFactionSlot(book);
    const factionBefore = readFileSync(factionFile(book), "utf8");
    const digestBefore = trackingCommit
      .loadState(book)
      .manifest.find((row) => row.kind === "tracking-faction").md5;

    const applied = runSim(["plan", "apply", "--file", planFile, "--states", statesDir], book);
    assert.equal(applied.status, 0, applied.stdout + applied.stderr);
    assert.match(applied.stdout, /派系／世界觀變更（patch，不寫盤）：1 段/);

    // 個人狀態可以變：through_chapter 單調，不往第 1 章倒退。
    const person = JSON.parse(readFileSync(join(statesDir, "asakura-yuma.json"), "utf8"));
    assert.equal(person.through_chapter, 7);

    // 但派系活狀態只有 patch：條目檔與 checkpoint manifest 的摘要必須原封不動。
    assert.equal(readFileSync(factionFile(book), "utf8"), factionBefore);
    const after = trackingCommit.loadState(book);
    const digestAfter = after.manifest.find((row) => row.kind === "tracking-faction").md5;
    assert.equal(digestAfter, digestBefore);
    assert.equal(after.factions["b8c2579a1cd4e781"].influence, 20, "influence 仍是被套用前的 20：story-sim 不寫 tracking");

    // 日誌照 F14 規則寫入，resolved 帶派系路徑。
    const envelope = JSON.parse(readFileSync(logFile(book), "utf8"));
    assert.equal(envelope.records.length, 1);
    assert.ok(envelope.records[0].resolved.some((r) => r.path === "factions.b8c2579a1cd4e781.influence"));
  }));

  it("dry-run 的世界觀效果只交被碰到欄位的 patch，resolved 帶 world 陣列前後的值", () => withBook((book) => {
    const planFile = join(book, "plan.json");
    assert.equal(runSim(["plan", "init", "--out", planFile, "--seed", "6"], book).status, 0);
    const edit = runSim(
      ["plan", "edit", "--file", planFile, "--slot", "2", "--event", "evt-world-shift", "--chapter", "1",
        "--month", "9", "--point", "beat:B2"],
      book
    );
    assert.equal(edit.status, 0, edit.stderr);
    const worldFile = join(book, "tracking", trackingCommit.loadState(book).manifest.find((row) => row.kind === "tracking-world").path);
    const worldBefore = readFileSync(worldFile, "utf8");

    const dry = runSim(["plan", "apply", "--file", planFile, "--states", join(book, "tracking", "personal"),
      "--dry-run", "--json"], book);
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    const result = JSON.parse(dry.stdout);

    // patch 只有被碰到主題的被碰到欄位；新增的條目在列。
    assert.deepEqual(Object.keys(result.tracking_patch.world_snapshots), ["0939a8d2b594c0f7"]);
    assert.deepEqual(Object.keys(result.tracking_patch.world_snapshots["0939a8d2b594c0f7"]), ["institutions"]);
    assert.deepEqual(result.tracking_patch.world_snapshots["0939a8d2b594c0f7"].institutions, ["學生會", "話劇社"]);

    // resolved 列的 path 是 world.<主題>.<欄位>，before/after 是陣列。
    const rows = result.records.flatMap((record) => record.resolved.filter((r) => r.path.startsWith("world.")));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].path, "world.0939a8d2b594c0f7.institutions");
    assert.deepEqual(rows[0].before, ["學生會"]);
    assert.deepEqual(rows[0].after, ["學生會", "話劇社"]);

    // 只交 patch：世界觀條目檔逐字節不變。
    assert.equal(readFileSync(worldFile, "utf8"), worldBefore);
  }));

  it("tracking 缺席時只警告不憑空生派系；未知派系欄位走未知效果錯誤", () => {
    const sim = require(join(scripts, "story-sim.js"));
    const catalog = sim.loadCatalog();
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], {
      event_slug: "evt-faction-shift",
      slot_status: "edited",
      month: 9,
      chapter: 1,
      cast_slugs: [],
      point: { where: "beat", id: "B1" },
    });
    // 一個只有派系效果、無演員的格子：tracking 為 null 時必須走警告路徑。
    const event = {
      id: "evt-faction-shift",
      name: "派系表態",
      options: [{ id: "press", effects: { "faction:b8c2579a1cd4e781.influence": 5 } }],
    };
    const layerCatalog = { ...catalog, eventById: new Map([...catalog.eventById, [event.id, event]]) };
    const result = sim.applyPlan(plan, layerCatalog, []);
    assert.ok(result.warnings.some((line) => line.includes("沒有可套用的派閥狀態：b8c2579a1cd4e781")));
    assert.deepEqual(result.trackingPatch.faction_snapshots, {});

    // 未知派系欄位（stance）在 catalog 驗證就報未知效果。
    const book = realpathSync(mkdtempSync(join(tmpdir(), "story-sim-faction-bad-")));
    try {
      cpSync(FIXTURE, book, { recursive: true });
      const bad = runSim(["validate", "--book", book, "--json"], book);
      assert.notEqual(bad.status, 0);
      const report = JSON.parse(bad.stdout);
      const row = report.errors.find((item) => item.message && item.message.includes("faction:b8c2579a1cd4e781.stance"));
      assert.ok(row, "未知派系欄位必須報未知效果錯誤：" + JSON.stringify(report.errors).slice(0, 300));
      assert.match(row.message, /只支援 faction:<id>\.influence/);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});
