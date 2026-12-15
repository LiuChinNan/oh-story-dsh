import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { cwd, execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const sim = require(join(scripts, "story-sim.js"));
const SCRIPT = join(scripts, "story-lint.js");
const catalog = sim.loadCatalog();

function runLint(args) {
  return spawnSync(execPath, [SCRIPT, ...args], { cwd: cwd(), encoding: "utf8" });
}

function withBook(run) {
  const book = mkdtempSync(join(tmpdir(), "story-lint-"));
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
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

function parse(result) {
  assert.equal(result.stderr, "");
  return JSON.parse(result.stdout);
}

function checkById(report, id) {
  const check = report.checks.find((item) => item.id === id);
  assert.ok(check, "缺少檢查：" + id);
  return check;
}

function seedValidPlan(book) {
  const plan = sim.newVolumePlan({ chapters: 12 });
  sim.regenPlan(plan, catalog, [], new Set(), 11, 9);
  writeJson(book, "outline/volume-001.events.json", plan);
}

describe("story-lint catalog", () => {
  it("reports the clean data catalog with no errors", () => {
    const result = runLint(["--json"]);
    assert.equal(result.status, 0, result.stderr);
    const report = parse(result);
    assert.deepEqual(report.checks.map((item) => item.id), ["catalog", "presets"]);
    assert.equal(checkById(report, "catalog").status, "OK");
    assert.equal(checkById(report, "presets").status, "OK");
    assert.equal(report.counts.error, 0);
  });

  it("prints one human line per check plus a summary", () => {
    const result = runLint([]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^OK catalog /m);
    assert.match(result.stdout, /^summary: \d+ ok, \d+ warn, \d+ error$/m);
  });
});

describe("story-lint book", () => {
  it("accepts a valid personal state and a valid plan", () => withBook((book) => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    writeJson(book, "tracking/personal/" + npc.character_slug + ".json", npc);
    seedValidPlan(book);

    const result = runLint(["--book", book, "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const report = parse(result);
    assert.equal(report.counts.error, 0);
    assert.equal(checkById(report, "personal").status, "OK");
    assert.equal(checkById(report, "plans").status, "OK");
  }));

  it("flags an under-18 intimacy state as an error", () => withBook((book) => {
    const npc = sim.generateNpc(catalog, { seed: 3, age: 17 });
    npc.relations = [{ target_character_slug: "other-person", attitude: 10, intimacy: { intimacy_profile_slug: catalog.intimacy[0].id } }];
    writeJson(book, "tracking/personal/" + npc.character_slug + ".json", npc);

    const result = runLint(["--book", book, "--json"]);
    assert.equal(result.status, 1);
    const check = checkById(parse(result), "personal");
    assert.equal(check.status, "ERROR");
    assert.ok(check.messages.some((message) => message.includes("18 歲")), check.messages.join("\n"));
  }));

  it("flags a malformed plan as an error", () => withBook((book) => {
    writeJson(book, "outline/broken.json", { schemaVersion: 1, slots: [] });

    const result = runLint(["--book", book, "--json"]);
    assert.equal(result.status, 1);
    const check = checkById(parse(result), "plans");
    assert.equal(check.status, "ERROR");
    assert.ok(check.messages.some((message) => message.includes("slots")), check.messages.join("\n"));
  }));

  it("treats a missing directory as a warning, not an error", () => withBook((book) => {
    const result = runLint(["--book", book, "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const report = parse(result);
    assert.equal(report.counts.error, 0);
    for (const id of ["personal", "plans", "candidates", "reverse"]) {
      assert.equal(checkById(report, id).status, "WARN", id);
    }
  }));

  it("prints the documented --json shape", () => withBook((book) => {
    const result = runLint(["--book", book, "--json"]);
    const report = parse(result);
    assert.deepEqual(Object.keys(report).sort(), ["checks", "counts"]);
    for (const item of report.checks) {
      assert.deepEqual(Object.keys(item).sort(), ["id", "messages", "status"]);
      assert.equal(typeof item.id, "string");
      assert.ok(["OK", "WARN", "ERROR"].includes(item.status));
      assert.ok(Array.isArray(item.messages));
    }
    assert.deepEqual(Object.keys(report.counts).sort(), ["error", "ok", "warn"]);
    assert.equal(report.counts.ok + report.counts.warn + report.counts.error, report.checks.length);
  }));
});

describe("story-lint usage", () => {
  it("rejects an unknown flag with exit 2", () => {
    const result = runLint(["--nope"]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /未知參數/);
  });
});
