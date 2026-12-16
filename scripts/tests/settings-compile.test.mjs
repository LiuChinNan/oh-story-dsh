import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const SCRIPT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js");
const compile = require(SCRIPT);

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "settings-compile-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function writeJson(book, relative, value) {
  const file = join(book, relative);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
  return file;
}

function writeText(book, relative, text) {
  const file = join(book, relative);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
}

function concept(over = {}) {
  return {
    schema_version: 1,
    kind: "concept",
    id: "0123456789abcdef",
    topic: "母權社會",
    name: "氏族制度",
    accepted_items: [{
      active_from: "2029-04-17",
      active_until: "9999",
      effects: [{
        effect_id: "E1",
        text: "氏族主母位階受三要素影響。",
        awareness: "known",
        visibility: "secret",
        apply: { target_kind: "character", target_id: "fedcba9876543210", trait_id: "0011223344556677" },
      }],
    }],
    current_proposal: [{ active_from: "2029-05", active_until: "2029-06", effects: [{ text: "候選效果" }] }],
    rejected_items: [{ active_from: "2029-01", active_until: "2029-02", effects: [{ text: "不要這個" }] }],
    ...over,
  };
}

function seed(book) {
  writeJson(book, "settings/world/concept/母權社會_0000_氏族制度.json", concept());
  writeJson(book, "settings/world/concept/蟻后教_0000_赤備眾.json", concept({
    id: "fedcba9876543210",
    topic: "蟻后教",
    name: "赤備眾",
    accepted_items: [{ active_from: "2029-04-01", active_until: "2029-12-31", effects: [{ text: "赤備眾成立。" }] }],
    current_proposal: [],
    rejected_items: [],
  }));
}

describe("settings-compile dates", () => {
  it("accepts every story date form and expands a sort key", () => {
    for (const value of ["0000", "2029", "2029-04", "2029-Q2", "2029-04-17", "9999"]) {
      assert.equal(compile.parseStoryDate(value, "date"), value);
    }
    assert.equal(compile.sortKey("2029"), "2029-01-01");
    assert.equal(compile.sortKey("2029-04"), "2029-04-01");
    assert.equal(compile.sortKey("2029-Q2"), "2029-04-01");
    assert.equal(compile.sortKey("0000"), "0000-00-00");
  });

  it("rejects an impossible date", () => {
    assert.throws(() => compile.parseStoryDate("2029-02-30", "date"), /不是有效日期/);
    assert.throws(() => compile.parseStoryDate("2029-13", "date"), /月份不合法/);
  });
});

describe("settings-compile compile", () => {
  it("writes class chronicles and the full chronicle, accepted plus candidate only", () => withBook((book) => {
    seed(book);
    const result = compile.compile(book);
    assert.equal(result.written.length, 2);
    assert.equal(result.entries, 3);

    const social = JSON.parse(readFileSync(join(book, "settings/world/母權社會.json"), "utf8"));
    assert.equal(social.kind, "topic-chronicle");
    assert.deepEqual(social.entries.map((entry) => entry.active_from), ["2029-04-17", "2029-05"]);
    assert.equal(social.entries.some((entry) => entry.text === "不要這個"), false);
    assert.deepEqual(social.entries[0].apply, { target_kind: "character", target_id: "fedcba9876543210", trait: "0011223344556677" });

    const chronicle = JSON.parse(readFileSync(join(book, "settings/world/YEAR_MON_DATE.json"), "utf8"));
    assert.equal(chronicle.kind, "chronicle");
    assert.deepEqual(chronicle.entries.map((entry) => entry.active_from), ["2029-04-01", "2029-04-17", "2029-05"]);
    assert.equal(existsSync(join(book, ".story/settings-log")), false);
  }));

  it("reads a legacy concept that still uses the old field names", () => withBook((book) => {
    writeJson(book, "settings/world/concept/母權社會_0000_氏族制度.json", {
      schema_version: 1, kind: "concept", id: "0123456789abcdef", topic: "母權社會", name: "氏族制度",
      source_refs: ["舊稿"],
      accepted: [{ active_from: "2029-04-17", active_until: "9999", effects: [{ text: "舊名效果" }] }],
      candidate: [], rejected: [],
    });
    const result = compile.compile(book);
    assert.equal(result.entries, 1);
    const social = JSON.parse(readFileSync(join(book, "settings/world/母權社會.json"), "utf8"));
    assert.equal(social.entries[0].text, "舊名效果");
  }));

  it("applies an effect only when its condition holds", () => withBook((book) => {
    const source = "0123456789abcdef";
    const target = "fedcba9876543210";
    const trait = "0011223344556677";
    writeJson(book, "settings/world/concept/事件_0000_條件效果.json", concept({
      id: source,
      topic: "事件",
      name: "條件效果",
      accepted_items: [{
        active_from: "2029-04-01",
        active_until: "9999",
        effects: [{
          text: "得到特質",
          apply: {
            target_kind: "character",
            target_id: target,
            trait_id: trait,
            when: { all: [{ field: "gender", op: "eq", expected: "female" }, { field: "age", op: "gt", expected: 20 }] },
          },
        }],
      }],
      current_proposal: [],
      rejected_items: [],
    }));
    writeJson(book, "settings/world/concept/角色_0000_林晚.json", concept({
      id: target,
      topic: "角色",
      name: "林晚",
      accepted_items: [],
      current_proposal: [],
      rejected_items: [],
    }));
    writeText(book, "settings/characters/林晚.md", "---\nname: 林晚\ngender: female\nage: 21\n---\n");
    compile.compile(book);
    const read = () => JSON.parse(readFileSync(join(book, "settings/world/YEAR_MON_DATE.json"), "utf8"))
      .entries.find((entry) => entry.text === "得到特質");
    assert.deepEqual(read().apply, { target_kind: "character", target_id: target, trait });

    writeText(book, "settings/characters/林晚.md", "---\nname: 林晚\ngender: male\nage: 21\n---\n");
    compile.compile(book);
    assert.equal(read().apply, null);

    writeText(book, "settings/characters/林晚.md", "---\nname: 林晚\ngender: female\nage: 18\n---\n");
    compile.compile(book);
    assert.equal(read().apply, null);
  }));

  it("rejects an unknown fact in an apply condition", () => withBook((book) => {
    writeJson(book, "settings/world/concept/事件_0000_條件效果.json", concept({
      accepted_items: [{
        active_from: "2029-04-01",
        active_until: "9999",
        effects: [{ text: "得到特質", apply: { target_kind: "character", target_id: "fedcba9876543210", trait_id: "0011223344556677", when: { field: "height", op: "gt", expected: 160 } } }],
      }],
      current_proposal: [],
      rejected_items: [],
    }));
    writeJson(book, "settings/world/concept/角色_0000_林晚.json", concept({
      id: "fedcba9876543210",
      topic: "角色",
      name: "林晚",
      accepted_items: [],
      current_proposal: [],
      rejected_items: [],
    }));
    const report = compile.check(book);
    assert.ok(report.errors.some((line) => /未知 fact height/.test(line)));
  }));

  it("projects the chronicle by an overlapping date range", () => withBook((book) => {
    seed(book);
    compile.compile(book);
    const result = compile.project(book, { from: "2029-05", to: "2029-12", out: "outline/volume-01.chronicle.json" });
    assert.equal(result.entries, 3);
    const projection = JSON.parse(readFileSync(join(book, "outline/volume-01.chronicle.json"), "utf8"));
    assert.equal(projection.kind, "chronicle-projection");
    assert.deepEqual(projection.range, { active_from: "2029-05", active_until: "2029-12" });
    assert.deepEqual(projection.entries.map((entry) => entry.active_from), ["2029-04-01", "2029-04-17", "2029-05"]);
  }));

  it("rejects a reversed range", () => withBook((book) => {
    seed(book);
    compile.compile(book);
    assert.throws(() => compile.project(book, { from: "2029-12", to: "2029-01", out: "x.json" }), /早於或等於/);
  }));
});

describe("settings-compile check", () => {
  it("passes after compile", () => withBook((book) => {
    seed(book);
    compile.compile(book);
    const report = compile.check(book);
    assert.equal(report.ok, true, report.errors.join("\n"));
    assert.equal(report.concepts, 2);
  }));

  it("flags stale output", () => withBook((book) => {
    seed(book);
    compile.compile(book);
    writeJson(book, "settings/world/concept/母權社會_0000_氏族制度.json", concept({
      accepted_items: [{ active_from: "2029-07", active_until: "9999", effects: [{ text: "改過的效果" }] }],
    }));
    const report = compile.check(book);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((line) => /與磁碟不一致/.test(line)));
  }));

  it("flags a duplicate x-tag id and a dangling apply id", () => withBook((book) => {
    seed(book);
    writeJson(book, "settings/world/concept/重複_0000_同名.json", concept({ id: "fedcba9876543210" }));
    const report = compile.check(book);
    assert.ok(report.errors.some((line) => /x-tag id 重複/.test(line)));
  }));

  it("flags an apply id that no concept defines", () => withBook((book) => {
    writeJson(book, "settings/world/concept/母權社會_0000_氏族制度.json", concept());
    const report = compile.check(book);
    assert.ok(report.errors.some((line) => /apply\.target_id 找不到/.test(line)));
  }));

  it("rejects a phase whose from is later than to", () => withBook((book) => {
    writeJson(book, "settings/world/concept/壞_0000_範圍.json", concept({
      accepted_items: [{ active_from: "2029-12", active_until: "2029-01", effects: [{ text: "反向" }] }],
    }));
    assert.throws(() => compile.check(book), /active_from 晚於 active_until/);
  }));
});
