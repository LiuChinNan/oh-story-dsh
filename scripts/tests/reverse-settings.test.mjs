import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const reverse = require(join(scripts, "reverse-settings.js"));
const SCRIPT = join(scripts, "reverse-settings.js");

function makeBook() {
  return mkdtempSync(join(tmpdir(), "reverse-settings-"));
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function writeJson(book, rel, value) {
  return write(book, rel, JSON.stringify(value, null, 2) + "\n");
}

function readJson(book, rel) {
  return JSON.parse(readFileSync(join(book, rel), "utf8"));
}

function withBook(run) {
  const book = makeBook();
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

function snapshotTree(root) {
  const out = new Map();
  if (!existsSync(root)) return out;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.set(relative(root, full).split(sep).join("/"), readFileSync(full, "utf8"));
    }
  };
  walk(root);
  return out;
}

function seedBook(book) {
  write(book, "chapters/ch-001.md", "林晚拔出《青雲劍》，劍光照亮大殿。\n");
  write(book, "chapters/ch-002.md", "林晚收劍入鞘，《青雲劍》歸位。\n");
  write(book, "settings/characters/林晚.md", "# 林晚\n");
  writeJson(book, "tracking/_tracking-state.json", {
    characters: { 林晚: {} },
    foreshadow: { F001: { opened_at_chapter: 1, updated_at_chapter: 2, status: "已埋" } },
    timeline: { E001: { first_recorded_at_chapter: 2, updated_at_chapter: 2 } },
  });
}

function draftFile(book, entries) {
  return writeJson(book, "incoming.json", entries);
}

describe("reverse-settings plan", () => {
  it("lists characters, new terms and tracking facts for the selected chapters", () => withBook((book) => {
    seedBook(book);

    const result = reverse.plan(book);

    assert.deepEqual([...new Set(result.targets.map((item) => item.kind))].sort(), ["character", "term", "tracking"]);
    const character = result.targets.find((item) => item.kind === "character");
    assert.equal(character.name, "林晚");
    assert.equal(character.target, "settings/characters/林晚.json");
    assert.deepEqual(character.chapters, [1, 2]);
    const term = result.targets.find((item) => item.kind === "term");
    assert.equal(term.name, "青雲劍");
    assert.equal(term.target, "settings/world/terms.json");
    assert.deepEqual(term.chapters, [1, 2]);
    assert.ok(result.targets.some((item) => item.kind === "tracking" && item.name === "F001"));
    assert.ok(result.targets.some((item) => item.kind === "tracking" && item.name === "E001"));
    assert.deepEqual(result.counts, { character: 1, faction: 0, term: 1, tracking: 2, world: 0 });
    assert.equal(existsSync(join(book, ".story")), false);
  }));

  it("limits the plan to the requested chapter range", () => withBook((book) => {
    seedBook(book);

    const first = reverse.plan(book, { chapters: "1" });
    assert.deepEqual(first.chapters, [1]);
    assert.deepEqual(first.targets.find((item) => item.kind === "term").chapters, [1]);
    assert.ok(!first.targets.some((item) => item.kind === "tracking" && item.name === "E001"));

    assert.deepEqual(reverse.plan(book, { chapters: "2-2" }).chapters, [2]);
    assert.deepEqual(reverse.plan(book, { chapters: "1-" }).chapters, [1, 2]);
    assert.throws(() => reverse.plan(book, { chapters: "3-1" }), reverse.UsageError);
    assert.throws(() => reverse.plan(book, { chapters: "abc" }), reverse.UsageError);
  }));
});

describe("reverse-settings ingest", () => {
  it("stores drafts only and leaves settings and tracking untouched", () => withBook((book) => {
    seedBook(book);
    const settingsBefore = snapshotTree(join(book, "settings"));
    const trackingBefore = snapshotTree(join(book, "tracking"));
    const from = draftFile(book, [
      {
        target: "settings/characters/林晚.json",
        kind: "character",
        value: { id: "lin-wan", name: "林晚", role: "主角" },
        evidence: "第1章 林晚出場",
      },
      {
        target: "settings/world/terms.json",
        kind: "term",
        value: { 青雲劍: { kind: "武器" } },
        evidence: ["第1章", "第2章"],
      },
    ]);

    const result = reverse.ingest(book, { from });

    assert.match(result.run, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    assert.equal(result.entries, 2);
    const drafts = readJson(book, join(".story", "work", "reverse", result.run, "drafts.json"));
    assert.equal(drafts.entries.length, 2);
    assert.deepEqual(drafts.entries[0], {
      target: "settings/characters/林晚.json",
      kind: "character",
      value: { id: "lin-wan", name: "林晚", role: "主角" },
      evidence: ["第1章 林晚出場"],
    });
    assert.deepEqual(drafts.entries[1].evidence, ["第1章", "第2章"]);
    assert.deepEqual(snapshotTree(join(book, "settings")), settingsBefore);
    assert.deepEqual(snapshotTree(join(book, "tracking")), trackingBefore);
    assert.equal(existsSync(join(book, "settings", "characters", "林晚.json")), false);
  }));

  it("accepts an object with an entries array and refuses malformed entries", () => withBook((book) => {
    seedBook(book);
    const from = writeJson(book, "incoming.json", {
      entries: [{ target: "settings/world/terms.json", kind: "term", value: { 靈石: { kind: "資源" } } }],
    });
    assert.equal(reverse.ingest(book, { from }).entries, 1);

    for (const entries of [
      [],
      [null],
      [{ target: "settings/world/terms.json", kind: "nope", value: { a: 1 } }],
      [{ target: "settings/world/terms.json", kind: "term", value: "字串" }],
    ]) {
      const bad = writeJson(book, "bad.json", entries);
      assert.throws(() => reverse.ingest(book, { from: bad }), reverse.ReverseSettingsError);
    }
    // JSON.parse creates an own __proto__ key; an object literal would not.
    const polluted = write(book, "bad.json",
      '[{"target":"settings/world/terms.json","kind":"term","value":{"__proto__":{"a":1}}}]');
    assert.throws(() => reverse.ingest(book, { from: polluted }), reverse.ReverseSettingsError);
  }));
});

describe("reverse-settings apply", () => {
  it("backs up and merges new keys without clobbering existing ones", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/characters/林晚.json", { id: "lin-wan", name: "林晚", role: "配角", tags: ["舊"] });
    const from = draftFile(book, [{
      target: "settings/characters/林晚.json",
      kind: "character",
      value: { id: "lin-wan", name: "林晚", role: "配角", tags: ["舊"], goal: "找回青雲劍" },
      evidence: "第1章",
    }]);
    const { run } = reverse.ingest(book, { from });

    const report = reverse.apply(book, { run });

    assert.equal(report.applied, true);
    assert.deepEqual(report.totals, { added: 1, merged: 4, forced: 0, conflicts: 0 });
    assert.ok(report.backup.startsWith(join(".story", "work", "reverse-backup")));
    assert.deepEqual(readJson(book, join(report.backup, "settings", "characters", "林晚.json")), {
      id: "lin-wan", name: "林晚", role: "配角", tags: ["舊"],
    });
    assert.deepEqual(readJson(book, "settings/characters/林晚.json"), {
      id: "lin-wan", name: "林晚", role: "配角", tags: ["舊"], goal: "找回青雲劍",
    });
  }));

  it("merges nested objects by key and treats arrays as atomic values", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/world/terms.json", { 青雲劍: { kind: "武器", tags: ["劍"] } });
    const from = draftFile(book, [{
      target: "settings/world/terms.json",
      kind: "term",
      value: { 青雲劍: { kind: "武器", tags: ["劍"], origin: "崑崙" } },
      evidence: "第1章",
    }]);
    const { run } = reverse.ingest(book, { from });

    const report = reverse.apply(book, { run });

    assert.equal(report.applied, true);
    assert.deepEqual(report.totals, { added: 1, merged: 2, forced: 0, conflicts: 0 });
    assert.deepEqual(readJson(book, "settings/world/terms.json"), {
      青雲劍: { kind: "武器", tags: ["劍"], origin: "崑崙" },
    });
  }));

  it("refuses a conflicting value without --force and merges it with --force", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/characters/林晚.json", { id: "lin-wan", role: "配角" });
    const before = readFileSync(join(book, "settings", "characters", "林晚.json"), "utf8");
    const from = draftFile(book, [{
      target: "settings/characters/林晚.json",
      kind: "character",
      value: { role: "主角", goal: "復仇" },
      evidence: "第2章",
    }]);
    const { run } = reverse.ingest(book, { from });
    assert.deepEqual(reverse.status(book).runs[0].conflicts.map((item) => item.path), ["role"]);

    const refused = reverse.apply(book, { run });

    assert.equal(refused.applied, false);
    assert.equal(refused.backup, null);
    assert.deepEqual(refused.targets[0].conflicts, [{ path: "role", existing: "配角", proposed: "主角" }]);
    assert.equal(readFileSync(join(book, "settings", "characters", "林晚.json"), "utf8"), before);
    assert.equal(existsSync(join(book, ".story", "work", "reverse-backup")), false);

    const forced = reverse.apply(book, { run, force: true });

    assert.equal(forced.applied, true);
    assert.deepEqual(forced.targets[0].forced, ["role"]);
    assert.deepEqual(readJson(book, "settings/characters/林晚.json"), { id: "lin-wan", role: "主角", goal: "復仇" });
    assert.ok(forced.backup);
  }));

  it("is idempotent on a second apply", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/world/terms.json", { 青雲劍: { kind: "武器" } });
    const from = draftFile(book, [{
      target: "settings/world/terms.json",
      kind: "term",
      value: { 靈石: { kind: "資源" }, 青雲劍: { kind: "武器" } },
      evidence: "第1章",
    }]);
    const { run } = reverse.ingest(book, { from });
    const first = reverse.apply(book, { run });
    assert.equal(first.applied, true);
    assert.equal(first.totals.added, 1);
    const afterFirst = readFileSync(join(book, "settings", "world", "terms.json"), "utf8");

    const second = reverse.apply(book, { run });

    assert.equal(second.applied, true);
    assert.equal(second.backup, null);
    assert.equal(second.totals.added, 0);
    assert.equal(second.totals.conflicts, 0);
    assert.equal(second.totals.merged, 2);
    assert.equal(readFileSync(join(book, "settings", "world", "terms.json"), "utf8"), afterFirst);
  }));

  it("refuses an unknown run and defaults to the newest pending run", () => withBook((book) => {
    seedBook(book);
    assert.throws(() => reverse.apply(book, { run: "nope" }), /找不到草稿 run/);
    assert.throws(() => reverse.apply(book, { run: "../escape" }), /run id 不合法/);
    assert.throws(() => reverse.apply(book), /沒有待套用的草稿 run/);

    const from = draftFile(book, [{ target: "settings/world/terms.json", kind: "term", value: { 靈石: { kind: "資源" } } }]);
    const { run } = reverse.ingest(book, { from });
    assert.equal(reverse.apply(book).run, run);
  }));
});

// The Review gate. ingest registers each entry as a Review candidate on the
// entry's logical settings target; apply projects only accepted or still
// undecided candidates and refuses rejected ones, entries the ledger never
// saw, and drafts whose content differs from the ledger (hand edits).
// Decisions are made with story-proposal's own review.js, not by hand.
const review = require(join(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts"), "review.js"));
const reviewLedger = require(join(scripts, "review-ledger.js"));

function ledgerOf(book, target) {
  return reverse.locateLedger(book, { target });
}

function candidatesOf(book, target) {
  return JSON.parse(readFileSync(ledgerOf(book, target).file, "utf8")).candidates;
}

function decide(book, target, candidateId, decision, extra = {}) {
  const ledger = JSON.parse(readFileSync(ledgerOf(book, target).file, "utf8"));
  const next = review.decideLedger(ledger, { candidate: candidateId, id: "d-001", decision, ...extra }).ledger;
  writeFileSync(ledgerOf(book, target).file, JSON.stringify(next, null, 2) + "\n");
}

describe("reverse-settings Review gate", () => {
  it("ingest registers a Review candidate on each entry's logical target", () => withBook((book) => {
    seedBook(book);
    const from = draftFile(book, [
      { target: "settings/characters/林晚.json", kind: "character", value: { role: "主角" }, evidence: "第1章" },
      { target: "settings/world/terms.json", kind: "term", value: { 青雲劍: { kind: "武器" } } },
    ]);

    const result = reverse.ingest(book, { from });

    const character = ledgerOf(book, "settings/characters/林晚.json");
    assert.equal(character.subject, "character:林晚");
    const term = ledgerOf(book, "settings/world/terms.json");
    assert.equal(term.subject, "world:terms");
    assert.deepEqual(candidatesOf(book, "settings/characters/林晚.json").map((item) => item.id),
      [reverse.reviewCandidateId(result.run, "character", 0)]);
    assert.equal(candidatesOf(book, "settings/characters/林晚.json")[0].target, "character:林晚");
    assert.equal(candidatesOf(book, "settings/world/terms.json")[0].target, "world:terms");
    assert.equal(result.reviewCandidates, 2);
    assert.equal(result.reviewLedgers, 2);
  }));

  it("(a) refuses a run whose ledger is missing and writes nothing", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/characters/林晚.json", { role: "配角" });
    const settingsBefore = snapshotTree(join(book, "settings"));
    const from = draftFile(book, [{
      target: "settings/characters/林晚.json", kind: "character", value: { goal: "復仇" }, evidence: "第2章",
    }]);
    const { run } = reverse.ingest(book, { from });
    rmSync(ledgerOf(book, "settings/characters/林晚.json").file);

    const report = reverse.apply(book, { run });

    assert.equal(report.applied, false);
    assert.match(report.refused[0].reason, /沒有 Review 帳本/);
    assert.equal(report.backup, null);
    assert.deepEqual(snapshotTree(join(book, "settings")), settingsBefore);
    assert.equal(existsSync(join(book, ".story", "work", "reverse-backup")), false);
  }));

  it("(b) an accepted candidate applies and the settings file matches the merged value", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/characters/林晚.json", { id: "lin-wan", role: "配角" });
    const from = draftFile(book, [{
      target: "settings/characters/林晚.json", kind: "character", value: { role: "配角", goal: "找回青雲劍" }, evidence: "第1章",
    }]);
    const { run } = reverse.ingest(book, { from });
    decide(book, "settings/characters/林晚.json", candidatesOf(book, "settings/characters/林晚.json")[0].id, "accept");

    const report = reverse.apply(book, { run });

    assert.equal(report.applied, true);
    assert.deepEqual(readJson(book, "settings/characters/林晚.json"), {
      id: "lin-wan", role: "配角", goal: "找回青雲劍",
    });
  }));

  it("(c) a rejected candidate is refused and nothing is written", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/characters/林晚.json", { id: "lin-wan", role: "配角" });
    writeJson(book, "settings/world/terms.json", { 青雲劍: { kind: "武器" } });
    const settingsBefore = snapshotTree(join(book, "settings"));
    const from = draftFile(book, [
      { target: "settings/characters/林晚.json", kind: "character", value: { role: "配角", goal: "復仇" }, evidence: "第1章" },
      { target: "settings/world/terms.json", kind: "term", value: { 靈石: { kind: "資源" } }, evidence: "第1章" },
    ]);
    const { run } = reverse.ingest(book, { from });
    // One rejection vetoes the whole run: the undecided term entry writes nothing either.
    decide(book, "settings/characters/林晚.json", candidatesOf(book, "settings/characters/林晚.json")[0].id, "reject", { reason: "目標與人物弧線不符" });

    const report = reverse.apply(book, { run });

    assert.equal(report.applied, false);
    assert.match(report.refused[0].reason, /已被否決/);
    assert.deepEqual(snapshotTree(join(book, "settings")), settingsBefore);
    assert.equal(existsSync(join(book, ".story", "work", "reverse-backup")), false);
    assert.equal(existsSync(join(book, ".story", "work", "reverse", run, "applied.json")), false);
  }));

  it("(d) a hand-edited drafts file is refused", () => withBook((book) => {
    seedBook(book);
    const from = draftFile(book, [{
      target: "settings/characters/林晚.json", kind: "character", value: { motto: "劍不離手" }, evidence: "第1章",
    }]);
    const { run } = reverse.ingest(book, { from });
    const file = join(book, ".story", "work", "reverse", run, "drafts.json");
    const drafts = JSON.parse(readFileSync(file, "utf8"));
    drafts.entries[0].value.motto = "劍在人在";
    writeFileSync(file, JSON.stringify(drafts, null, 2) + "\n");

    const report = reverse.apply(book, { run });

    assert.equal(report.applied, false);
    assert.match(report.refused[0].reason, /與帳本內容不同/);
    assert.equal(existsSync(join(book, "settings", "characters", "林晚.json")), false);
    assert.equal(existsSync(join(book, ".story", "work", "reverse-backup")), false);
  }));

  it("(e) a successful apply keeps its backup of every changed file", () => withBook((book) => {
    seedBook(book);
    writeJson(book, "settings/characters/林晚.json", { id: "lin-wan", role: "配角" });
    const from = draftFile(book, [{
      target: "settings/characters/林晚.json", kind: "character", value: { role: "配角", goal: "找回青雲劍" }, evidence: "第1章",
    }]);
    const { run } = reverse.ingest(book, { from });
    decide(book, "settings/characters/林晚.json", candidatesOf(book, "settings/characters/林晚.json")[0].id, "accept");

    const report = reverse.apply(book, { run });

    assert.equal(report.applied, true);
    assert.ok(report.backup);
    const backupFile = join(book, report.backup, "settings", "characters", "林晚.json");
    assert.ok(existsSync(backupFile), "changed files must keep a backup");
    assert.deepEqual(JSON.parse(readFileSync(backupFile, "utf8")), { id: "lin-wan", role: "配角" });
  }));

  // One entity, one ledger: the identity is the settings document's own x-tag
  // id (what story-bible's attachReviewRef keys its ledger by), not the file
  // stem. The file stem is only the fallback when no document or no id exists.
  it("an id-carrying settings document keeps its candidate in the x-tag-keyed ledger", () => withBook((book) => {
    seedBook(book);
    const xTag = "dc1e490473e4b6e5";
    writeJson(book, "settings/characters/akagi-reina.json", { id: xTag, name: "赤嶺レイナ" });

    reverse.ingest(book, { from: draftFile(book, [
      { target: "settings/characters/akagi-reina.json", kind: "character", value: { role: "主角" }, evidence: "第1章" },
    ]) });

    const expectedLedgerId = reviewLedger.mintLedgerId("character", xTag);
    const expectedFile = join(book, ".story", "reviews", "character", expectedLedgerId + ".json");
    const located = ledgerOf(book, "settings/characters/akagi-reina.json");
    assert.equal(located.ledgerId, expectedLedgerId);
    assert.equal(located.subject, "character:" + xTag);
    assert.equal(located.file, expectedFile);
    assert.ok(existsSync(expectedFile), "the ledger is exactly mintLedgerId(kind, document.id)");
    const ledger = JSON.parse(readFileSync(expectedFile, "utf8"));
    assert.equal(ledger.id, expectedLedgerId);
    assert.equal(ledger.subject, "character:" + xTag);
    assert.equal(candidatesOf(book, "settings/characters/akagi-reina.json").length, 1);
    // No second ledger keyed by the file stem.
    assert.deepEqual(readdirSync(join(book, ".story", "reviews", "character")), [expectedLedgerId + ".json"]);
    assert.notEqual(reviewLedger.mintLedgerId("character", "akagi-reina"), expectedLedgerId);
  }));

  it("a decision made in the x-tag-keyed ledger is honored by apply", () => withBook((book) => {
    seedBook(book);
    const xTag = "1236187cd569d7d7";
    // The ledger story-bible would have linked: review_id points at it and it
    // already carries an accepted baseline decision before reverse runs.
    const bibleLedgerId = reviewLedger.mintLedgerId("world", xTag);
    const bibleLedgerFile = join(book, ".story", "reviews", "world", bibleLedgerId + ".json");
    writeJson(book, "settings/world/總綱.json", {
      id: xTag, sections: { review_id: "review:" + bibleLedgerId }, 世界: { 地理: "舊港城市" },
    });
    const baseline = review.seedLedger(
      { kind: "world", id: xTag, sections: { 世界: { 地理: "舊港城市" } } },
      { id: bibleLedgerId, at: "2026-12-24T00:00:00Z" }
    );
    mkdirSync(join(book, ".story", "reviews", "world"), { recursive: true });
    writeFileSync(bibleLedgerFile, JSON.stringify(baseline, null, 2) + "\n");

    const from = draftFile(book, [
      { target: "settings/world/總綱.json", kind: "world", value: { 世界: { 交通: "路面電車" } }, evidence: "第1章" },
    ]);
    const { run } = reverse.ingest(book, { from });

    // ingest found the existing ledger instead of opening a second one.
    assert.equal(ledgerOf(book, "settings/world/總綱.json").ledgerId, bibleLedgerId);
    assert.equal(ledgerOf(book, "settings/world/總綱.json").file, bibleLedgerFile);
    assert.deepEqual(readdirSync(join(book, ".story", "reviews", "world")), [bibleLedgerId + ".json"]);
    // The baseline decision survives; the reverse candidate is appended next to it.
    const ledger = JSON.parse(readFileSync(bibleLedgerFile, "utf8"));
    assert.ok(Object.keys(ledger.decisions).some((key) => key.startsWith("base-")));
    assert.equal(ledger.candidates.length, 1);

    // Deciding in that same ledger is what apply honors.
    decide(book, "settings/world/總綱.json", ledger.candidates[0].id, "reject", { reason: "路面電車不在這卷的舞台" });
    const report = reverse.apply(book, { run });
    assert.equal(report.applied, false);
    assert.match(report.refused[0].reason, /已被否決/);
    assert.equal(existsSync(join(book, ".story", "work", "reverse-backup")), false);
    assert.deepEqual(readdirSync(join(book, ".story", "reviews", "world")), [bibleLedgerId + ".json"]);
    const value = readJson(book, "settings/world/總綱.json");
    assert.ok(!("交通" in value.世界), "a rejected candidate must not merge");
  }));
});

describe("reverse-settings status", () => {
  it("reports pending and applied runs", () => withBook((book) => {
    seedBook(book);
    const from = draftFile(book, [{ target: "settings/characters/林晚.json", kind: "character", value: { role: "主角" }, evidence: "第1章" }]);
    const { run } = reverse.ingest(book, { from });

    let result = reverse.status(book);
    assert.equal(result.pending, 1);
    assert.equal(result.applied, 0);
    assert.equal(result.runs[0].applied, false);
    assert.equal(result.runs[0].entries, 1);

    reverse.apply(book, { run });

    result = reverse.status(book);
    assert.equal(result.pending, 0);
    assert.equal(result.applied, 1);
    assert.equal(result.runs[0].applied, true);
    assert.ok(result.runs[0].appliedAt);
    assert.ok(result.runs[0].backup);
  }));
});

describe("reverse-settings path containment", () => {
  it("refuses targets outside the book, outside settings/tracking or on the ledger", () => withBook((book) => {
    seedBook(book);
    for (const target of [
      "../escape.json",
      "a/../../escape.json",
      "/tmp/escape.json",
      "settings/../../escape.json",
      "settings\\..\\escape.json",
    ]) {
      const from = draftFile(book, [{ target, kind: "character", value: { a: 1 } }]);
      assert.throws(() => reverse.ingest(book, { from }), reverse.ReverseSettingsError, target);
    }
    for (const target of ["chapters/note.json", "tracking/_tracking-state.json", "settings/note.md"]) {
      const from = draftFile(book, [{ target, kind: "character", value: { a: 1 } }]);
      assert.throws(() => reverse.ingest(book, { from }), reverse.ReverseSettingsError, target);
    }
    assert.equal(existsSync(join(book, ".story")), false);
  }));

  it("refuses a traversal target stored in a tampered draft", () => withBook((book) => {
    seedBook(book);
    const from = draftFile(book, [{ target: "settings/world/terms.json", kind: "term", value: { 靈石: { kind: "資源" } } }]);
    const { run } = reverse.ingest(book, { from });
    const file = join(book, ".story", "work", "reverse", run, "drafts.json");
    const drafts = JSON.parse(readFileSync(file, "utf8"));
    drafts.entries[0].target = "../outside.json";
    writeFileSync(file, JSON.stringify(drafts));

    assert.throws(() => reverse.apply(book, { run }), /不可包含|必須在書目錄內/);
    assert.equal(existsSync(join(book, "..", "outside.json")), false);
  }));
});

describe("reverse-settings CLI", () => {
  it("exits 0 for plan, 2 for usage and 1 for a refused conflict", () => withBook((book) => {
    seedBook(book);
    assert.equal(spawnSync(execPath, [SCRIPT, "plan", "--book", book], { encoding: "utf8" }).status, 0);
    assert.equal(spawnSync(execPath, [SCRIPT], { encoding: "utf8" }).status, 2);

    writeJson(book, "settings/characters/林晚.json", { role: "配角" });
    const from = draftFile(book, [{ target: "settings/characters/林晚.json", kind: "character", value: { role: "主角" } }]);
    const { run } = reverse.ingest(book, { from });
    const conflict = spawnSync(execPath, [SCRIPT, "apply", "--book", book, "--run", run], { encoding: "utf8" });
    assert.equal(conflict.status, 1);
    assert.match(conflict.stdout, /衝突 role/);
    assert.equal(spawnSync(execPath, [SCRIPT, "apply", "--book", book, "--run", run, "--force"], { encoding: "utf8" }).status, 0);
  }));
});
