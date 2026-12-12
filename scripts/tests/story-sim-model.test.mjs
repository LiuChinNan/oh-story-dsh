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
const dataDir = join(scripts, "..", "references", "data", "story-sim");
const personSchema = require(join(dataDir, "person-state.schema.json"));
const universalSchema = require(join(dataDir, "story-sim.schema.json"));

describe("story-sim person-state schema", () => {
  const personDef = universalSchema.$defs.PersonState;

  it("is a thin $ref into the universal schema", () => {
    assert.equal(personSchema.$ref, "./story-sim.schema.json#/$defs/PersonState");
    assert.equal(personSchema.$defs, undefined);
  });

  it("declares the same required fields as the validator", () => {
    assert.deepEqual([...personDef.required].sort(), [...sim.PERSON_REQUIRED_FIELDS].sort());
  });

  it("accepts every field a generated NPC emits", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    for (const key of Object.keys(npc)) {
      assert.ok(key in personDef.properties, "schema 缺欄位：" + key);
    }
  });

  it("validates a generated NPC through the cross-file $ref", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    const errors = [];
    sim.checkSchema(npc, personSchema, personSchema, npc.character + ".json", errors);
    assert.deepEqual(errors, []);
  });
});

describe("story-sim catalog schema", () => {
  const schema = catalog.schema;
  const defs = universalSchema.$defs;

  it("is a thin $ref into the universal schema", () => {
    assert.equal(schema.$ref, "./story-sim.schema.json#/$defs/CatalogDocument");
    assert.equal(schema.$defs, undefined);
  });

  it("declares one shared envelope for every kind", () => {
    assert.equal(defs.SchemaVersion.const, 1);
    assert.equal(defs.Envelope.properties.schema_version.$ref, "#/$defs/SchemaVersion");
    assert.equal(defs.Envelope.properties.note.type, "string");
    assert.deepEqual(
      [...defs.Envelope.properties.kind.enum].sort(),
      ["calendar", "clubs", "decisions", "desires", "events", "intimacy-profiles", "skills", "traits"],
    );
    assert.equal(defs.Envelope.properties.kind.enum.length, Object.keys(sim.CATALOG_FILES).length);
  });

  it("matches every catalog file", () => {
    for (const [key, doc] of Object.entries(catalog.docs)) {
      const errors = [];
      sim.checkSchema(doc, schema, schema, sim.CATALOG_FILES[key], errors);
      assert.deepEqual(errors, [], sim.CATALOG_FILES[key] + " 不符 catalog.schema.json");
    }
  });

  it("rejects a wrong envelope kind", () => {
    const broken = {
      ...catalog,
      docs: { ...catalog.docs, traits: { ...catalog.docs.traits, kind: "skills" } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some((item) => item.where === "traits.json" && item.code === "schema"));
  });

  it("rejects a wrong schema_version", () => {
    const broken = {
      ...catalog,
      docs: { ...catalog.docs, clubs: { ...catalog.docs.clubs, schema_version: 2 } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some(
      (item) => item.where.startsWith("clubs.json") && /必須是 1/.test(item.message),
    ));
  });

  it("rejects an item with an unknown field", () => {
    const brokenSkill = { ...catalog.docs.skills.skills[0], bogus: true };
    const broken = {
      ...catalog,
      docs: { ...catalog.docs, skills: { ...catalog.docs.skills, skills: [brokenSkill] } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some(
      (item) => item.where === "skills.json.skills[0]" && /多餘欄位/.test(item.message),
    ));
  });

  it("rejects an item that misses a required field", () => {
    const nameless = { ...catalog.docs.clubs.clubs[0] };
    delete nameless.name;
    const broken = {
      ...catalog,
      docs: { ...catalog.docs, clubs: { ...catalog.docs.clubs, clubs: [nameless] } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some(
      (item) => item.where === "clubs.json.clubs[0]" && /缺少必填欄位：name/.test(item.message),
    ));
  });

  it("rejects an intimacy catalog without adult_only", () => {
    const rest = { ...catalog.docs.intimacy };
    delete rest.adult_only;
    const broken = { ...catalog, docs: { ...catalog.docs, intimacy: rest } };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some(
      (item) => item.where === "intimacy-profiles.json" && /adult_only/.test(item.message),
    ));
  });
});

describe("story-sim universal schema", () => {
  it("resolves a cross-file $ref by $id and relative path", () => {
    const viaThin = [];
    sim.checkSchema(catalog.docs.traits, catalog.schema, catalog.schema, "traits.json", viaThin);
    assert.deepEqual(viaThin, []);

    const viaId = [];
    const byId = { $id: "story-sim/by-id.schema.json", $ref: "oh-story/story-sim/v1#/$defs/PersonState" };
    sim.checkSchema(sim.generateNpc(catalog, { seed: 7, age: 18 }), byId, byId, "npc.json", viaId);
    assert.deepEqual(viaId, []);
  });

  it("reports a broken $ref as an error at its location", () => {
    const broken = {
      $id: "story-sim/broken.schema.json",
      $ref: "./missing.schema.json#/$defs/Nope",
    };
    const errors = [];
    sim.checkSchema({}, broken, broken, "broken.json", errors);
    assert.ok(errors.some(
      (item) => item.code === "schema-ref" && item.where === "broken.json" && /missing\.schema\.json/.test(item.message),
    ));
  });

  it("defines intimacy exactly once", () => {
    const intimacyDefs = (schema) => Object.keys(schema.$defs || {})
      .filter((key) => /^intimacy/i.test(key))
      .sort();
    assert.deepEqual(intimacyDefs(catalog.schema), []);
    assert.deepEqual(intimacyDefs(personSchema), []);
    assert.deepEqual(intimacyDefs(universalSchema), [
      "IntimacyAxis",
      "IntimacyDoc",
      "IntimacyLayers",
      "IntimacyProfile",
      "IntimacyState",
    ]);
  });

  it("classifies a manuscript path as the Markdown exception", () => {
    assert.equal(sim.classifyDocumentPath("demo/chapters/0001-開場.md"), "ManuscriptDocument");
    assert.equal(sim.classifyDocumentPath("demo/manuscript.md"), "ManuscriptDocument");
    assert.equal(sim.classifyDocumentPath("demo/settings/world/world.json"), "JsonDocument");
    assert.equal(sim.classifyDocumentPath("demo/outline/vol-1.md"), null);

    const errors = [];
    sim.checkSchema(
      { path: "chapters/0001-開場.md", format: "markdown", converted: false },
      universalSchema,
      universalSchema,
      "manuscript",
      errors,
    );
    assert.deepEqual(errors, []);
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
    assert.ok(plan.slots.slice(1).filter((slot) => slot.event_id).length > 0);
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
  });

  it("rejects a fixed calendar event in the wrong month", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    plan.slots[0].event_id = "cal-school-festival";
    plan.slots[0].month = 3;
    const report = sim.validatePlan(plan, catalog);
    assert.ok(report.errors.some((item) => item.code === "time"));
  });

  it("never assigns the same event twice", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [], new Set(), 21, 9);
    const ids = plan.slots.map((slot) => slot.event_id).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
  });
});

describe("story-sim plan edit", () => {
  it("fills the month of a fixed calendar event and clears stale scoring", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], { event_id: "evt-quiet-respite", month: 9, score: 99, reason: "舊事件的分數" });
    sim.editSlot(plan, catalog, { slot: 1, event: "cal-school-festival" });
    assert.equal(plan.slots[0].event_id, "cal-school-festival");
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

describe("story-sim key migration", () => {
  it("renames legacy camelCase keys and is idempotent", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-keys-"));
    try {
      const person = join(dir, "person.json");
      writeFileSync(person, JSON.stringify({
        schemaVersion: 1,
        character: "lin_wan",
        name: "林晚",
        age: 20,
        skills: {},
        traits: [],
        health: 100,
        stress: 0,
        relations: {},
        secrets: [],
        history: [],
        appearance: { heightCm: 165, weightKg: 50, skinTone: "pale" },
      }, null, 2) + "\n");
      const plan = join(dir, "plan.json");
      writeFileSync(plan, JSON.stringify({
        schemaVersion: 1,
        volume: 1,
        chapterStart: 1,
        chapterEnd: 10,
        seed: 1,
        slots: [{ index: 1, eventId: "evt-a", chapter: 1, status: "generated", score: 1, reason: "" }],
      }, null, 2) + "\n");

      const dry = sim.migrateKeys([person, plan]);
      assert.equal(dry.changed, 2);
      assert.equal(JSON.parse(readFileSync(person, "utf8")).schemaVersion, 1);

      sim.migrateKeys([person, plan], { apply: true });
      const migrated = JSON.parse(readFileSync(person, "utf8"));
      assert.equal(migrated.schema_version, 1);
      assert.equal(migrated.appearance.height_cm, 165);
      assert.equal(migrated.appearance.weight_kg, 50);
      assert.equal(JSON.parse(readFileSync(plan, "utf8")).chapter_start, 1);

      assert.equal(sim.migrateKeys([person, plan]).changed, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
