import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const SCRIPT = join(scripts, "story-sim.js");
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-simulation");

const recordSchema = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/trigger-record.schema.json"), "utf8")
);
const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));

function runSim(args, cwd) {
  return spawnSync(execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
}

function withBook(run) {
  // macOS 的 tmpdir 是符號連結：解析真實路徑，plan 檔才落在 CLI 認可的工作目錄內。
  const book = realpathSync(mkdtempSync(join(tmpdir(), "story-sim-trigger-")));
  try {
    cpSync(FIXTURE, book, { recursive: true });
    // 把 fixture 目錄放進書的 overlay 層（.story/story-sim），由 story-sim 自己疊在內建目錄上。
    mkdirSync(join(book, ".story", "story-sim"), { recursive: true });
    cpSync(join(book, "catalog"), join(book, ".story", "story-sim"), { recursive: true });
    rmSync(join(book, "catalog"), { recursive: true, force: true });
    // 第二個帶效果的事件：只給無 point 的格子用，證明無 point 的格子不產生記錄。
    const eventsFile = join(book, ".story", "story-sim", "events.json");
    const events = JSON.parse(readFileSync(eventsFile, "utf8"));
    events.events.push({
      id: "hallway-word",
      name: "走廊遞話",
      tags: ["school"],
      weight: 1,
      options: [{ id: "say", name: "說出", effects: { stress: -5 }, outcome: "他把那句話說了出來。" }],
    });
    writeFileSync(eventsFile, JSON.stringify(events, null, 2) + "\n", "utf8");
    // fixture 的 static_traits 用了 adult: 分組的 gaze-bonus；plan apply 的狀態驗證
    // 硬擋「成人術語不能當人格特質」。這裡只改 temp 副本（fixture 原檔不動），
    // 換成同一 catalog 的普通特質 tinker，讓 plan apply 能讀到角色狀態。
    const personFile = join(book, "tracking", "personal", "d14a0345d6a41c15.json");
    const person = JSON.parse(readFileSync(personFile, "utf8"));
    person.static_traits = [{ trait_slug: "tinker" }];
    writeFileSync(personFile, JSON.stringify(person, null, 2) + "\n", "utf8");
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const logFile = (book) => join(book, "tracking", "records", "ch-001.triggers.json");

function planToSlotOnePoint(book) {
  const planFile = join(book, "plan.json");
  const init = runSim(["plan", "init", "--out", planFile, "--seed", "7"], book);
  assert.equal(init.status, 0, init.stderr);
  const statesDir = join(book, "tracking", "personal");
  const edit1 = runSim(
    ["plan", "edit", "--file", planFile, "--slot", "1", "--event", "corridor-pickup", "--chapter", "1", "--month", "9",
      "--cast", "asakura-yuma", "--point", "beat:B1"],
    book
  );
  assert.equal(edit1.status, 0, edit1.stderr);
  const edit2 = runSim(
    ["plan", "edit", "--file", planFile, "--slot", "2", "--event", "hallway-word", "--chapter", "1", "--month", "9",
      "--cast", "asakura-yuma"],
    book
  );
  assert.equal(edit2.status, 0, edit2.stderr);
  return { planFile, statesDir };
}

describe("story-sim plan apply writes trigger records", () => {
  it("dry-run 不寫日誌；正式套用只為附 point 的格子寫一條記錄，重跑冪等", () => withBook((book) => {
    const { planFile, statesDir } = planToSlotOnePoint(book);
    const applyArgs = ["plan", "apply", "--file", planFile, "--states", statesDir];

    const dry = runSim([...applyArgs, "--dry-run"], book);
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok(!existsSync(logFile(book)), "dry-run 不該寫觸發日誌");

    const applied = runSim(applyArgs, book);
    assert.equal(applied.status, 0, applied.stdout + applied.stderr);

    const envelope = JSON.parse(readFileSync(logFile(book), "utf8"));
    assert.equal(envelope.kind, "trigger-log");
    assert.equal(envelope.chapter, 1);
    assert.equal(envelope.records.length, 1);
    const [record] = envelope.records;
    assert.equal(record.ordinal, 1);
    assert.equal(record.event_slug, "corridor-pickup");
    assert.deepEqual(record.point, { where: "beat", id: "B1" });
    assert.deepEqual(record.cast_slugs, ["asakura-yuma"]);
    assert.equal(record.seed, 7);
    assert.ok(record.resolved.length > 0);
    for (const row of record.resolved) {
      assert.ok(row.path.startsWith("characters.asakura-yuma."), row.path);
    }
    const stressRow = record.resolved.find((row) => row.path === "characters.asakura-yuma.stress");
    assert.deepEqual({ before: stressRow.before, after: stressRow.after }, { before: 30, after: 35 });
    // 記錄列要過 trigger-record schema。
    assert.deepEqual(jsonSchema.validate(recordSchema, record, recordSchema, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core }), []);

    const first = readFileSync(logFile(book), "utf8");
    const again = runSim(applyArgs, book);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(readFileSync(logFile(book), "utf8"), first, "沒有新格子時日誌必須一字不變（冪等，不重排序號）");
  }));

  it("無 point 的格子照樣套用效果，但不產生記錄；非法 --point 被擋下", () => withBook((book) => {
    const { planFile, statesDir } = planToSlotOnePoint(book);
    const applied = runSim(["plan", "apply", "--file", planFile, "--states", statesDir], book);
    assert.equal(applied.status, 0, applied.stderr);
    // 兩個格子都套用了效果（無 point 的 slot2 也改了角色狀態）。
    // 注意：plan apply 以 character_slug 寫檔，原中文名檔保持不動。
    const person = JSON.parse(readFileSync(join(statesDir, "asakura-yuma.json"), "utf8"));
    assert.equal(person.stress, 30, "30 +5 -5：兩個格子的效果都落了盤");
    assert.equal(person.abilities.insight, 1);
    const envelope = JSON.parse(readFileSync(logFile(book), "utf8"));
    assert.equal(envelope.records.length, 1);
    assert.equal(envelope.records[0].event_slug, "corridor-pickup");

    const bad = runSim(["plan", "edit", "--file", planFile, "--slot", "3", "--event", "hallway-word", "--month", "10", "--point", "beat"], book);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stdout + bad.stderr, /--point beat 需要寫成 beat:<id>/);
  }));
});
