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

function concept(over = {}) {
  const id = over.id ?? "0123456789abcdef";
  return {
    schema_version: 1,
    kind: "concept",
    id,
    topic: "母權社會",
    name: "氏族制度",
    review_id: "review:" + id,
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
    rejected_items: [{ active_from: "2029-01", active_until: "2029-02", effects: [{ text: "不要這個" }], reason: "與既有設定重複" }],
    ...over,
  };
}

/** The Review ledger for one concept: the phases are the decision source, not the concept file. */
function ledgerOf(document) {
  const id = document.review_id.slice("review:".length);
  const target = "concept:" + document.id;
  const at = "2026-12-20T00:00:00Z";
  const phase = (entry) => {
    const { reason, ...content } = entry;
    return content;
  };
  const decisions = {};
  let seq = 1;
  document.accepted_items.forEach((entry, index) => {
    const entryId = "acc-" + index;
    decisions[entryId] = { id: entryId, outcome: "accept", decided_at: at, target, content: phase(entry), seq };
    seq += 1;
  });
  document.rejected_items.forEach((entry, index) => {
    const entryId = "rej-" + index;
    decisions[entryId] = { id: entryId, outcome: "reject", decided_at: at, target, content: phase(entry), reason: entry.reason ?? "不要", seq };
    seq += 1;
  });
  return {
    schema_version: 1,
    kind: "review",
    id,
    subject: target,
    raw_inputs: [],
    candidates: document.current_proposal.map((entry, index) => ({
      id: "cand-" + index, target, created_at: at, source: null, content: phase(entry),
    })),
    decisions,
  };
}

/** Write the concept metadata and its Review ledger; the concept file never holds phases. */
function seedConcept(book, relative, over = {}) {
  const document = concept(over);
  const { accepted_items, current_proposal, rejected_items, ...metadata } = document;
  writeJson(book, relative, metadata);
  writeJson(book, ".story/reviews/concept/" + metadata.review_id.slice("review:".length) + ".json", ledgerOf(document));
  return document;
}

function seed(book) {
  seedConcept(book, "settings/world/concept/母權社會_0000_氏族制度.json");
  seedConcept(book, "settings/world/concept/蟻后教_0000_赤備眾.json", {
    id: "fedcba9876543210",
    topic: "蟻后教",
    name: "赤備眾",
    accepted_items: [{ active_from: "2029-04-01", active_until: "2029-12-31", effects: [{ text: "赤備眾成立。" }] }],
    current_proposal: [],
    rejected_items: [],
  });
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

    const social = JSON.parse(readFileSync(join(book, "settings/world/chronicle/母權社會.json"), "utf8"));
    assert.equal(social.kind, "topic-chronicle");
    assert.deepEqual(social.entries.map((entry) => entry.active_from), ["2029-04-17", "2029-05"]);
    assert.equal(social.entries.some((entry) => entry.text === "不要這個"), false);
    assert.deepEqual(social.entries[0].apply, { target_kind: "character", target_id: "fedcba9876543210", trait: "0011223344556677" });

    const chronicle = JSON.parse(readFileSync(join(book, "settings/world/chronicle/YEAR_MON_DATE.json"), "utf8"));
    assert.equal(chronicle.kind, "chronicle");
    assert.deepEqual(chronicle.entries.map((entry) => entry.active_from), ["2029-04-01", "2029-04-17", "2029-05"]);
    assert.equal(existsSync(join(book, ".story/settings-log")), false);
  }));

  it("refuses a concept file that still carries phase lists", () => withBook((book) => {
    writeJson(book, "settings/world/concept/母權社會_0000_氏族制度.json", {
      schema_version: 1, kind: "concept", id: "0123456789abcdef", topic: "母權社會", name: "氏族制度",
      review_id: "review:0123456789abcdef",
      accepted_items: [{ active_from: "2029-04-17", active_until: "9999", effects: [{ text: "舊位置的效果" }] }],
    });
    assert.throws(() => compile.compile(book), /只留中繼資料/);
  }));

  it("a candidate that was accepted compiles once, not twice", () => withBook((book) => {
    const document = seedConcept(book, "settings/world/concept/事件_0000_晋升.json", {
      id: "aaaabbbbccccdddd",
      topic: "事件",
      name: "晋升",
      accepted_items: [],
      current_proposal: [{ active_from: "2030-01", active_until: "2030-02", effects: [{ text: "只該出現一次" }] }],
      rejected_items: [],
    });
    const ledgerFile = join(book, ".story/reviews", "concept", document.review_id.slice("review:".length) + ".json");
    const ledger = JSON.parse(readFileSync(ledgerFile, "utf8"));
    const candidate = ledger.candidates[0];
    const seq = Math.max(0, ...Object.values(ledger.decisions).map((entry) => entry.seq)) + 1;
    ledger.decisions[candidate.id] = {
      id: "acc-9",
      outcome: "accept",
      decided_at: "2026-12-20T00:00:00Z",
      target: candidate.target,
      content: candidate.content,
      seq,
    };
    writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2) + "\n");

    const result = compile.compile(book);
    assert.equal(result.entries, 1, "已決定的候選不該再以 candidate 身分編譯一次");
  }));

  it("applies an effect only when its condition holds", () => withBook((book) => {
    const source = "0123456789abcdef";
    const target = "fedcba9876543210";
    const trait = "0011223344556677";
    seedConcept(book, "settings/world/concept/事件_0000_條件效果.json", {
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
    });
    seedConcept(book, "settings/world/concept/角色_0000_林晚.json", {
      id: target,
      topic: "角色",
      name: "林晚",
      accepted_items: [],
      current_proposal: [],
      rejected_items: [],
    });
    writeJson(book, "settings/characters/林晚.json", {
      schema_version: 1, kind: "character", id: target,
      sections: { identity: { name: "林晚", age: 21, gender: "female" } },
    });
    compile.compile(book);
    const read = () => JSON.parse(readFileSync(join(book, "settings/world/chronicle/YEAR_MON_DATE.json"), "utf8"))
      .entries.find((entry) => entry.text === "得到特質");
    assert.deepEqual(read().apply, { target_kind: "character", target_id: target, trait });

    writeJson(book, "settings/characters/林晚.json", {
      schema_version: 1, kind: "character", id: target,
      sections: { identity: { name: "林晚", age: 21, gender: "male" } },
    });
    compile.compile(book);
    assert.equal(read().apply, null);

    writeJson(book, "settings/characters/林晚.json", {
      schema_version: 1, kind: "character", id: target,
      sections: { identity: { name: "林晚", age: 18, gender: "female" } },
    });
    compile.compile(book);
    assert.equal(read().apply, null);
  }));

  it("rejects an unknown fact in an apply condition", () => withBook((book) => {
    seedConcept(book, "settings/world/concept/事件_0000_條件效果.json", {
      accepted_items: [{
        active_from: "2029-04-01",
        active_until: "9999",
        effects: [{ text: "得到特質", apply: { target_kind: "character", target_id: "fedcba9876543210", trait_id: "0011223344556677", when: { field: "height", op: "gt", expected: 160 } } }],
      }],
      current_proposal: [],
      rejected_items: [],
    });
    seedConcept(book, "settings/world/concept/角色_0000_林晚.json", {
      id: "fedcba9876543210",
      topic: "角色",
      name: "林晚",
      accepted_items: [],
      current_proposal: [],
      rejected_items: [],
    });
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
    seedConcept(book, "settings/world/concept/母權社會_0000_氏族制度.json", {
      accepted_items: [{ active_from: "2029-07", active_until: "9999", effects: [{ text: "改過的效果" }] }],
    });
    const report = compile.check(book);
    assert.equal(report.ok, false);
    assert.ok(report.errors.some((line) => /與磁碟不一致/.test(line)));
  }));

  it("flags a duplicate x-tag id and a dangling apply id", () => withBook((book) => {
    seed(book);
    seedConcept(book, "settings/world/concept/重複_0000_同名.json", { id: "fedcba9876543210" });
    const report = compile.check(book);
    assert.ok(report.errors.some((line) => /x-tag id 重複/.test(line)));
  }));

  it("flags an apply id that no concept defines", () => withBook((book) => {
    seedConcept(book, "settings/world/concept/母權社會_0000_氏族制度.json");
    const report = compile.check(book);
    assert.ok(report.errors.some((line) => /apply\.target_id 找不到/.test(line)));
  }));

  it("rejects a phase whose from is later than to", () => withBook((book) => {
    seedConcept(book, "settings/world/concept/壞_0000_範圍.json", {
      accepted_items: [{ active_from: "2029-12", active_until: "2029-01", effects: [{ text: "反向" }] }],
    });
    assert.throws(() => compile.check(book), /active_from 晚於 active_until/);
  }));
});
