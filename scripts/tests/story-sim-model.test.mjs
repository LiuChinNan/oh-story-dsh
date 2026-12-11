import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execPath, pid } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const sim = require(join(scripts, "story-sim.js"));
const SCRIPT = join(scripts, "story-sim.js");

function runSim(args, cwd) {
  return spawnSync(execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
}

const catalog = sim.loadCatalog();
const personSchema = require(join(scripts, "..", "references", "data", "story-sim", "person-state.schema.json"));

describe("story-sim person-state schema", () => {
  it("declares the same required fields as the validator", () => {
    assert.deepEqual([...personSchema.required].sort(), [...sim.PERSON_REQUIRED_FIELDS].sort());
  });

  it("accepts every field a generated NPC emits", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    for (const key of Object.keys(npc)) {
      assert.ok(key in personSchema.properties, "schema 缺欄位：" + key);
    }
  });
});

describe("story-sim data model", () => {
  it("catalog has no errors", () => {
    assert.deepEqual(sim.validateCatalog(catalog).errors, []);
  });

  it("generates the same NPC for the same seed", () => {
    assert.deepEqual(sim.generateNpc(catalog, { seed: 7 }), sim.generateNpc(catalog, { seed: 7 }));
  });

  it("generated NPC passes state validation", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("blocks an intimacy profile for a minor", () => {
    const npc = sim.generateNpc(catalog, { seed: 3, age: 17 });
    npc.intimacy = { profile: catalog.intimacy[0].id };
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => item.code === "adult-only"));
  });

  it("blocks opposite traits", () => {
    const npc = sim.generateNpc(catalog, { seed: 5, age: 20 });
    npc.traits = ["brave", "craven"];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => item.code === "opposite-pair"));
  });
});

describe("story-sim volume plan", () => {
  it("keeps the requested slots and fills the rest", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [], new Set(), 11, 9);
    const kept = JSON.parse(JSON.stringify(plan.slots[0]));
    sim.regenPlan(plan, catalog, [], new Set([1]), 12, 9);
    assert.deepEqual(plan.slots[0], kept);
    assert.ok(plan.slots.slice(1).filter((slot) => slot.eventId).length > 0);
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
  });

  it("rejects a fixed calendar event in the wrong month", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    plan.slots[0].eventId = "cal-school-festival";
    plan.slots[0].month = 3;
    const report = sim.validatePlan(plan, catalog);
    assert.ok(report.errors.some((item) => item.code === "time"));
  });

  it("never assigns the same event twice", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [], new Set(), 21, 9);
    const ids = plan.slots.map((slot) => slot.eventId).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("story-sim plan edit", () => {
  it("fills the month of a fixed calendar event and clears stale scoring", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], { eventId: "evt-quiet-respite", month: 9, score: 99, reason: "舊事件的分數" });
    sim.editSlot(plan, catalog, { slot: 1, event: "cal-school-festival" });
    assert.equal(plan.slots[0].eventId, "cal-school-festival");
    assert.equal(plan.slots[0].month, 10);
    assert.equal(plan.slots[0].score, 0);
    assert.equal(plan.slots[0].reason, "");
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
  });

  it("keeps an explicit month for a flexible calendar event", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.editSlot(plan, catalog, { slot: 2, event: "cal-national-competition", month: 5 });
    assert.equal(plan.slots[1].month, 5);
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
  });

  it("rejects an unknown event", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    assert.throws(() => sim.editSlot(plan, catalog, { slot: 1, event: "evt-nope" }), /未知事件/);
  });

  it("rejects a slot outside 1..12", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    assert.throws(() => sim.editSlot(plan, catalog, { slot: 13 }), /1\.\.12/);
  });
});

describe("story-sim plan write discipline", () => {
  it("does not overwrite a plan file when the edit is invalid", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-"));
    try {
      const file = join(dir, "vol-1.json");
      const plan = sim.newVolumePlan({ chapters: 12 });
      sim.regenPlan(plan, catalog, [], new Set(), 11, 9);
      writeFileSync(file, JSON.stringify(plan, null, 2) + "\n");
      const before = readFileSync(file, "utf8");
      const edited = JSON.parse(before);
      sim.editSlot(edited, catalog, { slot: 1, event: "cal-national-competition", month: 12 });
      assert.throws(() => sim.savePlanChecked(file, edited, catalog), /未寫入/);
      assert.equal(readFileSync(file, "utf8"), before);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("writes a valid plan", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-"));
    try {
      const file = join(dir, "vol-1.json");
      const plan = sim.newVolumePlan({ chapters: 12 });
      sim.regenPlan(plan, catalog, [], new Set(), 11, 9);
      sim.savePlanChecked(file, plan, catalog);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), plan);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("story-sim person state files", () => {
  it("validates a directory and warns about a dangling relation", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-"));
    try {
      const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
      npc.relations = [{ target: "nobody-here", attitude: 10 }];
      writeFileSync(join(dir, npc.character + ".json"), JSON.stringify(npc));
      const report = sim.validatePersonDir(dir, catalog);
      assert.deepEqual(report.errors, []);
      assert.ok(report.warnings.some((item) => item.code === "dangling-relation"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a file whose character does not match its name", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-"));
    try {
      const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
      writeFileSync(join(dir, "wrong-name.json"), JSON.stringify(npc));
      const report = sim.validatePersonDir(dir, catalog);
      assert.ok(report.errors.some((item) => item.where.startsWith("wrong-name.json") && item.code === "schema"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("blocks a minor whose history includes an adult-only event", () => {
    const npc = sim.generateNpc(catalog, { seed: 3, age: 17 });
    npc.history = [{ chapter: 1, event: "evt-intimacy-crossroads" }];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => item.code === "age-min"));
  });

  it("accepts an adult with the same event history", () => {
    const npc = sim.generateNpc(catalog, { seed: 3, age: 18 });
    npc.history = [{ chapter: 1, event: "evt-intimacy-crossroads" }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("never gives a minor measurements or an intimacy profile", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const npc = sim.generateNpc(catalog, { seed, age: 17 });
      assert.equal(npc.intimacy, null);
      assert.equal(npc.appearance.measurements, undefined);
      assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
    }
  });
});

describe("story-sim write containment", () => {
  it("accepts a relative --out inside the working directory", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-"));
    try {
      const result = runSim(["npc", "--out", "npc.json"], dir);
      assert.equal(result.status, 0, result.stderr);
      assert.ok(existsSync(join(dir, "npc.json")));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses --out outside the working directory unless --allow-outside", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-"));
    const outside = join(dir, "..", `outside-${pid}.json`);
    try {
      const refused = runSim(["npc", "--out", outside], dir);
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, /--allow-outside/);
      assert.equal(existsSync(outside), false);

      const allowed = runSim(["npc", "--out", outside, "--allow-outside"], dir);
      assert.equal(allowed.status, 0, allowed.stderr);
      assert.ok(existsSync(outside));
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { force: true });
    }
  });

  it("refuses --file outside the working directory unless --allow-outside", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-"));
    const outside = join(dir, "..", `plan-${pid}.json`);
    try {
      assert.equal(runSim(["plan", "init", "--out", outside, "--allow-outside"], dir).status, 0);
      const refused = runSim(["plan", "edit", "--file", outside, "--slot", "1", "--event", "cal-school-festival"], dir);
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, /--allow-outside/);

      const allowed = runSim(
        ["plan", "edit", "--file", outside, "--slot", "1", "--event", "cal-school-festival", "--allow-outside"],
        dir,
      );
      assert.equal(allowed.status, 0, allowed.stderr);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { force: true });
    }
  });
});
