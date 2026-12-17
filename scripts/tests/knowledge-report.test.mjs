import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const SCRIPT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_report.js");

function run(args, cwd) {
  return spawnSync(execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
}

/** Commit the listed entry files in the checkpoint manifest, as the writer does. */
function commitManifest(book, relatives, kindOf) {
  const file = join(book, "tracking/_tracking-state.json");
  const ledger = JSON.parse(readFileSync(file, "utf8"));
  ledger.manifest = [...relatives].sort().map((relative) => {
    const bytes = readFileSync(join(book, "tracking", relative));
    return {
      path: relative,
      kind: kindOf(relative),
      id: basename(relative, ".json"),
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  });
  writeFileSync(file, JSON.stringify(ledger, null, 2) + "\n");
}

const entryKind = (relative) => relative.startsWith("characters/") ? "tracking-character"
  : relative.startsWith("timeline/") ? "tracking-event" : "tracking-promise";

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function state(overrides = {}) {
  return {
    schema_version: 4,
    book_title: "測試書",
    last_committed_chapter: 3,
    imported_through_chapter: 0,
    state_revision: 0,
    context: {
      position: { volume: "第一卷", volume_start_chapter: 1, story_time: "第三天", scene: "書房" },
      long_term_constraints: [],
      active_character_names: ["主角"],
      continuity_risks: [],
    },
    characters: {
      主角: {
        identity: "劍客", location: "書房", goal: "找劍", state: "清醒",
        abilities_resources: [], relationships: [], beliefs: ["知道 A", "誤信 B"], open_threads: ["未結 C"],
      },
      配角: {
        identity: "書僮", location: "門口", goal: "送信", state: "疲累",
        abilities_resources: [], relationships: [], beliefs: ["知道 C"], open_threads: [],
      },
    },
    foreshadow: {},
    timeline: {
      T001: {
        story_time: "第一天", objective_fact: "主角得到劍", reader_belief: "讀者看到劍",
        reveal_status: "已揭示", reveal_chapter: 1, characters: ["主角"],
        first_recorded_chapter: 1, updated_chapter: 1,
      },
      T002: {
        story_time: "第三天", objective_fact: "配角藏起信", reader_belief: "讀者還不知道",
        reveal_status: "未揭示", reveal_chapter: null, characters: ["配角"],
        first_recorded_chapter: 3, updated_chapter: 3,
      },
    },
    ...overrides,
  };
}

function withBook(value, runFn) {
  const book = mkdtempSync(join(tmpdir(), "knowledge-report-"));
  try {
    if (value !== null) write(book, "tracking/_tracking-state.json", JSON.stringify(value, null, 2) + "\n");
    runFn(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function reportOf(book, args = []) {
  const result = run(["--book", book, "--json", ...args], book);
  return { ...result, report: result.stdout ? JSON.parse(result.stdout) : null };
}

describe("knowledge report", () => {
  it("projects truth, characters and reader knowledge for one chapter", () => withBook(state(), (book) => {
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    assert.equal(report.schema, "knowledge-report/v1");
    assert.equal(report.chapter, 3);
    assert.deepEqual(report.facts.map((item) => item.fact_id), ["T001", "T002"]);
    assert.deepEqual(report.character_knowledge.map((item) => item.character), ["主角", "配角"]);
    assert.deepEqual(report.character_knowledge[0].beliefs, ["知道 A", "誤信 B"]);
    assert.equal(report.character_knowledge[0].as_of_chapter, null);
    assert.deepEqual(report.reader.known.map((item) => item.fact_id), ["T001"]);
    assert.deepEqual(report.reader.hidden.map((item) => item.fact_id), ["T002"]);
    assert.deepEqual(report.unresolved, []);
  }));

  it("prefers trusted character entry files over the ledger", () => withBook(state(), (book) => {
    write(book, "tracking/characters/主角.json", JSON.stringify({
      kind: "tracking-character", id: "主角", origin: "tracking-commit",
      sections: { beliefs: ["條目檔優先"] }
    }) + "\n");
    write(book, "tracking/characters/配角.json", JSON.stringify({
      kind: "tracking-character", id: "配角", sections: { beliefs: ["舊遷移"] }
    }) + "\n");
    commitManifest(book, ["characters/主角.json"], entryKind);
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    const byId = Object.fromEntries(report.character_knowledge.map((entry) => [entry.character, entry]));
    assert.deepEqual(byId["主角"].beliefs, ["條目檔優先"]);
    assert.match(byId["主角"].path, /characters\/主角\.json/);
    assert.deepEqual(byId["配角"].beliefs, ["知道 C"]);
  }));

  it("reads living state from entry files when the ledger is a checkpoint", () => withBook((() => {
    const ledger = state();
    delete ledger.characters;
    delete ledger.foreshadow;
    delete ledger.timeline;
    ledger.state_revision = 1;
    return ledger;
  })(), (book) => {
    write(book, "tracking/characters/主角.json", JSON.stringify({
      schema_version: 1,
      kind: "tracking-character",
      id: "主角",
      origin: "tracking-commit",
      sections: {
        identity: "劍客", location: "書房", goal: "找劍", state: "清醒",
        abilities_resources: [], relationships: [], beliefs: ["條目知識"], open_threads: [],
        header: { through_chapter: 3, state_revision: 1 },
      },
    }) + "\n");
    write(book, "tracking/timeline/T001.json", JSON.stringify({
      schema_version: 1,
      kind: "tracking-event",
      id: "T001",
      origin: "tracking-commit",
      sections: {
        at: { chapter: 1, story_time: "第一天" },
        participants: ["character:主角"],
        fact: "主角得到劍",
        reader: { reveal_status: "revealed", reveal_chapter: 1, belief: "讀者看到劍" },
        updated_at: { chapter: 1 },
      },
    }) + "\n");

    commitManifest(book, ["characters/主角.json", "timeline/T001.json"], entryKind);
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    assert.deepEqual(report.facts.map((item) => item.fact_id), ["T001"]);
    assert.deepEqual(report.character_knowledge.map((item) => item.character), ["主角"]);
    assert.deepEqual(report.character_knowledge[0].beliefs, ["條目知識"]);
  }));

  it("filters truth by first recorded chapter", () => withBook(state(), (book) => {
    const { report } = reportOf(book, ["--chapter", "1"]);
    assert.deepEqual(report.facts.map((item) => item.fact_id), ["T001"]);
    assert.deepEqual(report.reader.hidden.map((item) => item.fact_id), []);
  }));

  it("defaults to the last committed chapter", () => withBook(state(), (book) => {
    const { report } = reportOf(book);
    assert.equal(report.chapter, 3);
  }));

  it("is deterministic", () => withBook(state(), (book) => {
    const first = run(["--book", book, "--json", "--chapter", "3"], book);
    const second = run(["--book", book, "--json", "--chapter", "3"], book);
    assert.equal(first.stdout, second.stdout);
  }));

  it("includes faction stance and secrets", () => withBook(state({
    factions: { 演劇社: { stance: ["對學生會：觀望"], secrets: ["暗中借場地"] } },
  }), (book) => {
    const { report } = reportOf(book, ["--chapter", "3"]);
    assert.deepEqual(report.faction_knowledge, [
      { faction: "演劇社", stance: ["對學生會：觀望"], secrets: ["暗中借場地"] },
    ]);
  }));

  it("includes world facts with their reveal status", () => withBook(state({
    world: {
      校園: {
        facts: [
          { id: "W1", statement: "校舍夜間封閉", reveal_status: "已揭示", reveal_chapter: 2 },
          { id: "W2", statement: "地下的門", reveal_status: "未揭示" },
        ],
      },
    },
  }), (book) => {
    const { report } = reportOf(book, ["--chapter", "3"]);
    assert.ok(report.facts.some((item) => item.fact_id === "world:校園:W1"));
    assert.ok(report.reader.known.some((item) => item.fact_id === "world:校園:W1"));
    assert.ok(report.reader.hidden.some((item) => item.fact_id === "world:校園:W2"));
  }));

  it("keeps malformed entries in unresolved instead of guessing", () => withBook(state({
    timeline: {
      T001: { objective_fact: "有劍", reveal_status: "已揭示", first_recorded_chapter: 1 },
      T002: "不是物件",
      T003: { story_time: "第二天", reveal_status: "未揭示", first_recorded_chapter: 2 },
    },
    characters: {
      主角: { beliefs: ["知道 A", 42], open_threads: [] },
      壞角色: "不是物件",
    },
  }), (book) => {
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    const sources = report.unresolved.map((item) => item.at);
    assert.ok(sources.includes("timeline.T002"));
    assert.ok(sources.includes("timeline.T003.objective_fact"));
    assert.ok(sources.includes("characters.主角.beliefs[1]"));
    assert.ok(sources.includes("characters.壞角色"));
    assert.deepEqual(report.character_knowledge[0].beliefs, ["知道 A"]);
  }));

  it("prints a human report without --json", () => withBook(state(), (book) => {
    const result = run(["--book", book, "--chapter", "3"], book);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /knowledge-report 測試書 第3章/);
    assert.match(result.stdout, /T001/);
  }));

  it("exits 1 when the tracking state is missing or invalid", () => withBook(null, (book) => {
    const missing = run(["--book", book, "--chapter", "1"], book);
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, "");
    write(book, "tracking/_tracking-state.json", "{ not json\n");
    const invalid = run(["--book", book, "--chapter", "1"], book);
    assert.equal(invalid.status, 1);
  }));

  it("exits 2 on a usage error", () => withBook(state(), (book) => {
    assert.equal(run(["--chapter", "1"], book).status, 2);
    assert.equal(run(["--book", book, "--chapter", "x"], book).status, 2);
    assert.equal(run(["--book", book, "--nope"], book).status, 2);
  }));
});
