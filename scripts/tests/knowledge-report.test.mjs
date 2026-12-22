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
      md5: createHash("md5").update(bytes).digest("hex"),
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
        abilities_resources: [], relationships: [], open_threads: ["未結 C"],
      },
      配角: {
        identity: "書僮", location: "門口", goal: "送信", state: "疲累",
        abilities_resources: [], relationships: [], open_threads: [],
      },
    },
    foreshadow: {},
    timeline: {
      T001: {
        story_time: "第一天", objective_fact: "主角得到劍", reader_belief: "讀者看到劍",
        reveal_status: "已揭示", reveal_chapter: 1, characters: ["主角"],
        first_recorded_at_chapter: 1, updated_at_chapter: 1,
      },
      T002: {
        story_time: "第三天", objective_fact: "配角藏起信", reader_belief: "讀者還不知道",
        reveal_status: "未揭示", reveal_chapter: null, characters: ["配角"],
        first_recorded_at_chapter: 3, updated_at_chapter: 3,
      },
    },
    ...overrides,
  };
}

function factDocument(sections) {
  return { schema_version: 1, kind: "tracking-fact", id: sections.fact_id, sections };
}

function beliefDocument(id, sections) {
  return { schema_version: 1, kind: "tracking-knowledge", id, sections };
}

function beliefEdge(holder, fact, beliefState, chapter) {
  return {
    holder_id: holder,
    fact_id: fact,
    belief_state: beliefState,
    learned_from: "told",
    learned_at: { chapter },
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
    // The event's people are participants, never knowers; who knows is known_by.
    assert.deepEqual(report.facts[0].participants, ["主角"]);
    assert.equal("characters" in report.facts[0], false);
    assert.equal(report.facts[0].known_by, undefined);
    assert.deepEqual(report.character_knowledge.map((item) => item.character), ["主角", "配角"]);
    // Character knowledge is only the typed edges; with no edges it is empty.
    assert.deepEqual(report.character_knowledge[0].beliefs, []);
    assert.equal(report.character_knowledge[0].as_of_chapter, null);
    assert.deepEqual(report.reader.known.map((item) => item.fact_id), ["T001"]);
    assert.deepEqual(report.reader.hidden.map((item) => item.fact_id), ["T002"]);
    assert.deepEqual(report.unresolved, []);
  }));

  it("names the trusted character entry file as the source", () => withBook(state(), (book) => {
    write(book, "tracking/characters/主角.json", JSON.stringify({
      kind: "tracking-character", id: "主角", origin: "tracking-commit",
      sections: { identity: "劍客", open_threads: ["條目檔的線"] }
    }) + "\n");
    write(book, "tracking/characters/配角.json", JSON.stringify({
      kind: "tracking-character", id: "配角", sections: { identity: "書僮" }
    }) + "\n");
    commitManifest(book, ["characters/主角.json"], entryKind);
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    const byId = Object.fromEntries(report.character_knowledge.map((entry) => [entry.character, entry]));
    assert.match(byId["主角"].path, /characters\/主角\.json/);
    assert.equal(byId["配角"].path, "_tracking-state.json#characters.配角");
  }));

  it("does not name an entry file whose bytes are not the committed ones", () => withBook(state(), (book) => {
    const entryText = JSON.stringify({
      kind: "tracking-character", id: "主角", origin: "tracking-commit",
      sections: { beliefs: ["條目檔的內容"] }
    }) + "\n";
    write(book, "tracking/characters/主角.json", entryText);
    // The checkpoint committed a different digest: the file on disk is not the
    // entry that state came from, so naming it as the source would be a lie.
    const ledgerPath = join(book, "tracking/_tracking-state.json");
    const ledger = JSON.parse(readFileSync(ledgerPath, "utf8"));
    ledger.manifest = [{
      path: "characters/主角.json",
      kind: "tracking-character",
      id: "主角",
      md5: createHash("md5").update(entryText.replace("條目檔的內容", "已提交的舊內容")).digest("hex"),
    }];
    writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n");
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    const byId = Object.fromEntries(report.character_knowledge.map((entry) => [entry.character, entry]));
    assert.deepEqual(byId["主角"].beliefs, []);
    assert.equal(byId["主角"].path, "_tracking-state.json#characters.主角");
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
        abilities_resources: [], relationships: [], open_threads: ["條目檔的線"],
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
        reader_note: "讀者看到劍",
        updated_at: { chapter: 1 },
      },
    }) + "\n");

    commitManifest(book, ["characters/主角.json", "timeline/T001.json"], entryKind);
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    assert.deepEqual(report.facts.map((item) => item.fact_id), ["T001"]);
    assert.deepEqual(report.character_knowledge.map((item) => item.character), ["主角"]);
    assert.deepEqual(report.character_knowledge[0].beliefs, []);
    assert.match(report.character_knowledge[0].path, /characters\/主角\.json/);
  }));

  it("projects secret facts with their subject and holders", () => withBook(state(), (book) => {
    write(book, "tracking/facts/T002.json", JSON.stringify(factDocument({
      fact_id: "T002", statement: "配角藏起信", truth: "true", secret: true,
      subject_id: "character:配角",
      reader: { reveal_state: "hidden", reveal_chapter: null },
    })) + "\n");
    write(book, "tracking/knowledge/B001.json", JSON.stringify(beliefDocument("B001", beliefEdge("character:主角", "T002", "knows", 3))) + "\n");
    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    assert.deepEqual(report.secrets, [{
      fact_id: "T002",
      statement: "配角藏起信",
      subject_id: "character:配角",
      reader_known: false,
      known_by: ["character:主角"],
    }]);
  }));

  it("reconciles typed facts and belief edges with the timeline", () => withBook(state(), (book) => {
    write(book, "tracking/facts/T001.json", JSON.stringify(factDocument({
      fact_id: "T001", statement: "主角得到劍", truth: "true",
      reader: { reveal_state: "revealed", reveal_chapter: 1 },
    })) + "\n");
    write(book, "tracking/facts/T002.json", JSON.stringify(factDocument({
      fact_id: "T002", statement: "配角藏起信", truth: "true",
      reader: { reveal_state: "hidden", reveal_chapter: null },
    })) + "\n");
    write(book, "tracking/facts/F003.json", JSON.stringify(factDocument({
      fact_id: "F003", statement: "鏡子會吞人", truth: "false",
      reader: { reveal_state: "revealed", reveal_chapter: 3 },
    })) + "\n");
    write(book, "tracking/knowledge/B001.json", JSON.stringify(beliefDocument("B001", beliefEdge("character:主角", "T002", "knows", 3))) + "\n");
    write(book, "tracking/knowledge/B002.json", JSON.stringify(beliefDocument("B002", beliefEdge("character:配角", "T001", "suspects", 4))) + "\n");
    write(book, "tracking/knowledge/B003.json", JSON.stringify(beliefDocument("B003", beliefEdge(undefined, "T002", "knows", 3))) + "\n");
    write(book, "tracking/knowledge/B004.json", JSON.stringify(beliefDocument("B004", beliefEdge("character:主角", "F999", "knows", 3))) + "\n");

    const { status, report } = reportOf(book, ["--chapter", "3"]);
    assert.equal(status, 0);
    const t1 = report.facts.find((item) => item.fact_id === "T001");
    assert.equal(t1.truth, "true");
    assert.equal(t1.reader_known, true);
    assert.deepEqual(t1.known_by, []);
    const t2 = report.facts.find((item) => item.fact_id === "T002");
    assert.deepEqual(t2.known_by, ["character:主角"]);
    assert.ok(report.facts.some((item) => item.fact_id === "F003"));
    assert.deepEqual(report.beliefs.map((item) => item.holder_id), ["character:主角"]);
    assert.deepEqual(report.beliefs[0].reveal, { author: true, character: true, reader: false });
    assert.ok(report.unresolved.some((item) => item.at === "knowledge/B003.json.holder_id"));
    assert.ok(report.unresolved.some((item) => item.at === "knowledge/B004.json.fact_id"));
  }));

  it("projects the reader state from the fact, not from the event", () => withBook(state(), (book) => {
    write(book, "tracking/facts/T001.json", JSON.stringify(factDocument({
      fact_id: "T001", statement: "主角得到劍", truth: "true",
      reader: { reveal_state: "hidden", reveal_chapter: null },
    })) + "\n");
    const { report } = reportOf(book, ["--chapter", "3"]);
    assert.ok(!report.conflicts.some((item) => item.kind === "reader_reveal_mismatch"));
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

  it("treats a world fact as a pointer, not a second reader row", () => withBook(state({
    world: {
      校園: {
        facts: [
          { id: "W1", fact_id: "fact:T001", statement: "校舍夜間封閉" },
        ],
      },
    },
  }), (book) => {
    write(book, "tracking/facts/T001.json", JSON.stringify(factDocument({
      fact_id: "T001", statement: "主角得到劍", truth: "true",
      reader: { reveal_state: "revealed", reveal_chapter: 2 },
    })) + "\n");
    const { report } = reportOf(book, ["--chapter", "3"]);
    assert.ok(!report.facts.some((item) => item.fact_id.startsWith("world:")));
    assert.ok(!report.unresolved.some((item) => item.at === "world.校園.facts[0].fact_id"));
    assert.ok(report.reader.known.some((item) => item.fact_id === "T001"));
  }));

  it("reconciles a world fact that names its canonical fact", () => withBook(state({
    world: {
      校園: {
        facts: [
          { id: "W1", fact_id: "fact:T001", statement: "主角得到劍" },
          { id: "W2", fact_id: "fact:F999", statement: "不存在的指涉" }
        ]
      }
    },
  }), (book) => {
    write(book, "tracking/facts/T001.json", JSON.stringify(factDocument({
      fact_id: "T001", statement: "主角得到劍", truth: "true",
      reader: { reveal_state: "hidden", reveal_chapter: null },
    })) + "\n");
    const { report } = reportOf(book, ["--chapter", "3"]);
    assert.ok(!report.conflicts.some((item) => item.kind === "reader_reveal_mismatch"));
    assert.ok(report.unresolved.some((item) => item.at === "world.校園.facts[1].fact_id"));
    assert.ok(!report.facts.some((item) => item.fact_id.startsWith("world:")));
  }));

  it("keeps malformed entries in unresolved instead of guessing", () => withBook(state({
    timeline: {
      T001: { objective_fact: "有劍", reveal_status: "已揭示", first_recorded_at_chapter: 1 },
      T002: "不是物件",
      T003: { story_time: "第二天", reveal_status: "未揭示", first_recorded_at_chapter: 2 },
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
    assert.ok(sources.includes("characters.主角.beliefs"));
    assert.ok(sources.includes("characters.壞角色"));
    assert.deepEqual(report.character_knowledge[0].beliefs, []);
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
