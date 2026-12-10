import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const sim = require(join(scripts, "story-sim.js"));

const catalog = sim.loadCatalog();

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
