import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execPath, pid } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

import { definitionsOf } from "../schema-module-graph.mjs";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const sim = require(join(scripts, "story-sim.js"));
const jsonSchema = require(join(scripts, "json-schema.js"));
const SCRIPT = join(scripts, "story-sim.js");

function runSim(args, cwd) {
  return spawnSync(execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
}

const catalog = sim.loadCatalog();
const HERO_ID = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" }).character_id;
const dataDir = join(scripts, "..", "references", "data", "story-sim");
const characterStateSchema = require(join(dataDir, "character-state.schema.json"));
const universalSchema = require(join(dataDir, "..", "core.schema.json"));
const allDefs = Object.assign({}, ...Object.values(jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data"))).map((doc) => doc.$defs ?? {}));
const factionId = (slug) => catalog.factions.find((item) => item.slug === slug).id;
const placeId = (slug) => catalog.places.find((item) => item.slug === slug).id;

describe("story-sim character-state schema", () => {
  const personDef = jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data"))["oh-story/module/character/v1"].$defs["Character.State"];

  it("is a thin $ref into the universal schema", () => {
    assert.equal(characterStateSchema.$ref, "oh-story/module/character/v1#/$defs/Character.State");
    assert.equal(characterStateSchema.$defs, undefined);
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
    const context = sim.createDataSchemaContext(characterStateSchema, join(dataDir, "character-state.schema.json"), dataDir);
    sim.checkSchema(npc, characterStateSchema, context, "0123456789abcdef.json", errors);
    assert.deepEqual(errors, []);
  });
});

describe("story-sim catalog schema", () => {
  const schema = catalog.schema;
  const defs = universalSchema.$defs;

  it("is a thin $ref into the universal schema", () => {
    assert.equal(schema.$ref, "oh-story/module/registry/v1#/$defs/Catalog.Document");
    assert.equal(schema.$defs, undefined);
  });

  it("declares one shared envelope for every kind", () => {
    const resolved = (def) => {
      const out = { ...def.properties };
      for (const branch of def.allOf ?? []) {
        if (branch.$ref) Object.assign(out, defs[branch.$ref.split("/").pop()].properties);
      }
      return out;
    };
    const envelope = resolved(defs["Catalog.Envelope"]);
    assert.equal(defs["Catalog.SchemaVersion"].const, 1);
    assert.equal(envelope.schema_version.$ref, "#/$defs/Catalog.SchemaVersion");
    assert.equal(envelope.note.type, "string");
    assert.deepEqual(
      [...envelope.kind.enum].sort(),
      ["calendar", "decisions", "desires", "events", "factions", "intimacy-profiles", "items", "places", "religions", "scales", "skills", "species", "traits"],
    );
    assert.equal(envelope.kind.enum.length, Object.keys(sim.CATALOG_FILES).length);
  });

  it("matches every catalog file", () => {
    const context = sim.createDataSchemaContext(schema, join(dataDir, "catalog.schema.json"), dataDir);
    for (const [key, doc] of Object.entries(catalog.docs)) {
      const errors = [];
      sim.checkSchema(doc, schema, context, sim.CATALOG_FILES[key], errors);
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
      docs: { ...catalog.docs, factions: { ...catalog.docs.factions, schema_version: 2 } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some(
      (item) => item.where.startsWith("factions.json") && /必須是 1/.test(item.message),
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
    const nameless = { ...catalog.docs.factions.factions[0] };
    delete nameless.name;
    const broken = {
      ...catalog,
      docs: { ...catalog.docs, factions: { ...catalog.docs.factions, factions: [nameless] } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some(
      (item) => item.where === "factions.json.factions[0]" && /缺少必填欄位：name/.test(item.message),
    ));
  });
});

describe("story-sim religions catalog", () => {
  it("ships religions.json as a bundled catalog document", () => {
    assert.ok(existsSync(join(dataDir, "religions.json")), "缺少內建 religions.json");
  });

  it("passes story-sim validate with the bundled data directory", () => {
    const result = runSim(["validate", "--data", dataDir, "--json"]);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.deepEqual(JSON.parse(result.stdout).errors, []);
  });

  it("loads the four bundled faiths and their id and slug lookups", () => {
    const religions = catalog.religions ?? [];
    assert.deepEqual(religions.map((item) => item.name), ["神社本山", "浄土真宗", "真言宗", "曹洞宗"]);
    assert.equal(catalog.religionIds?.size, 4);
    for (const religion of religions) {
      assert.equal(catalog.religionBySlug?.get(religion.slug), religion);
    }
  });

  it("uses only known faith ids and the closed stance enum", () => {
    const religions = catalog.religions ?? [];
    assert.equal(religions.length, 4);
    for (const religion of religions) {
      for (const [faithId, stance] of Object.entries(religion.stance ?? {})) {
        assert.ok(religions.some((other) => other.id === faithId && other.id !== religion.id), "未知或自身 stance 鍵：" + faithId);
        assert.ok(["unaware", "astray", "hostile", "evil"].includes(stance), "未知 stance：" + stance);
      }
    }
  });

  it("rejects a stance key that does not reference another bundled faith", () => {
    const religions = (catalog.religions ?? []).map((item, index) => index === 0
      ? { ...item, stance: { ...item.stance, "0000000000000000": "astray" } }
      : item);
    const broken = {
      ...catalog,
      religions,
      docs: { ...catalog.docs, religions: { ...catalog.docs.religions, religions } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some((item) => item.code === "unknown-ref" && item.where.endsWith(".stance")));
  });

  it("rejects a non-string diction slot", () => {
    const religions = (catalog.religions ?? []).map((item, index) => index === 0
      ? { ...item, diction: { ...item.diction, high_god: 1 } }
      : item);
    const broken = {
      ...catalog,
      religions,
      docs: { ...catalog.docs, religions: { ...catalog.docs.religions, religions } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some((item) => item.code === "schema" && (item.where ?? "").includes("diction.high_god")));
  });
});

describe("story-sim universal schema", () => {
  it("resolves a cross-file $ref by $id and relative path", () => {
    const viaThin = [];
    const catalogContext = sim.createDataSchemaContext(catalog.schema, join(dataDir, "catalog.schema.json"), dataDir);
    sim.checkSchema(catalog.docs.traits, catalog.schema, catalogContext, "traits.json", viaThin);
    assert.deepEqual(viaThin, []);

    const viaId = [];
    const byId = { $id: "story-sim/by-id.schema.json", $ref: "oh-story/module/character/v1#/$defs/Character.State" };
    const context = sim.createDataSchemaContext(byId, join(dataDir, "by-id.schema.json"), dataDir);
    sim.checkSchema(sim.generateNpc(catalog, { seed: 7, age: 18 }), byId, context, "npc.json", viaId);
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
      .filter((key) => /^intimacy/i.test(key) || key === "Catalog.IntimacyDocument")
      .sort();
    assert.deepEqual(intimacyDefs(catalog.schema), []);
    assert.deepEqual(intimacyDefs(characterStateSchema), []);
    assert.deepEqual(intimacyDefs(universalSchema), []);
    const dataDir = resolve("packages/knowledge/oh-story/shared/references/data");
    const documents = readdirSync(dataDir)
      .filter((name) => name.endsWith(".schema.json"))
      .map((name) => JSON.parse(readFileSync(join(dataDir, name), "utf8")));
    const { defs, duplicates } = definitionsOf(documents);
    assert.deepEqual(duplicates, []);
    assert.deepEqual([...defs.keys()].filter((key) => /^intimacy/i.test(key) || key === "Catalog.IntimacyDocument").sort(), [
      "Catalog.IntimacyDocument",
      "Intimacy.Axis",
      "Intimacy.Consent",
      "Intimacy.Layers",
      "Intimacy.Plan",
      "Intimacy.PlanCore",
      "Intimacy.Profile",
      "Intimacy.Record",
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

  it("does not gate an intimacy profile on age", () => {
    const npc = sim.generateNpc(catalog, { seed: 3, age: 17 });
    npc.relations = [{ target_character_id: "1111111111111111", attitude: 10, intimacy: { intimacy_profile_slug: catalog.intimacy[0].id } }];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(!report.errors.some((item) => item.code === "adult-only"));
  });

  it("blocks opposite traits", () => {
    const npc = sim.generateNpc(catalog, { seed: 5, age: 20 });
    npc.static_traits = [{ trait_slug: "brave" }, { trait_slug: "craven" }];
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
    assert.ok(plan.slots.slice(1).filter((slot) => slot.event_slug).length > 0);
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
  });

  it("rejects a fixed calendar event in the wrong month", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    plan.slots[0].event_slug = "cal-school-festival";
    plan.slots[0].month = 3;
    const report = sim.validatePlan(plan, catalog);
    assert.ok(report.errors.some((item) => item.code === "time"));
  });

  it("never assigns the same event twice", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [], new Set(), 21, 9);
    const ids = plan.slots.map((slot) => slot.event_slug).filter(Boolean);
    assert.equal(new Set(ids).size, ids.length);
  });

  it("stores the start month in the plan", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [], new Set(), 11, 4);
    assert.equal(plan.start_month, 4);
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
  });

  it("is part of the VolumePlan schema contract", () => {
    const def = allDefs["Volume.Plan"];
    assert.ok(def.required.includes("start_month"));
    assert.equal(def.properties.start_month.$ref, "oh-story/core/v1#/$defs/Month");
    assert.equal(universalSchema.$defs.Month.minimum, 1);
    assert.equal(universalSchema.$defs.Month.maximum, 12);
  });

  it("rejects months that run backwards from the start month", () => {
    const plan = sim.newVolumePlan({ chapters: 12, start_month: 9 });
    Object.assign(plan.slots[0], { event_slug: "evt-rival-provocation", month: 3, slot_status: "edited" });
    Object.assign(plan.slots[1], { event_slug: "evt-ally-test", month: 11, slot_status: "edited" });
    const report = sim.validatePlan(plan, catalog);
    assert.ok(report.errors.some((item) => item.code === "month-order"));
  });

  it("revalidates kept slots when the start month changes", () => {
    const plan = sim.newVolumePlan({ chapters: 12, start_month: 9 });
    Object.assign(plan.slots[0], { event_slug: "evt-rival-provocation", month: 10, slot_status: "edited" });
    Object.assign(plan.slots[1], { event_slug: "evt-ally-test", month: 2, slot_status: "edited" });
    assert.deepEqual(
      sim.validatePlan(plan, catalog).errors.filter((item) => item.code === "month-order"),
      [],
    );
    plan.start_month = 2;
    assert.ok(sim.validatePlan(plan, catalog).errors.some((item) => item.code === "month-order"));
  });
});

describe("story-sim plan edit", () => {
  it("fills the month of a fixed calendar event and clears stale scoring", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], { event_slug: "evt-quiet-respite", month: 9, score: 99, reason: "舊事件的分數" });
    sim.editSlot(plan, catalog, { slot: 1, event: "cal-school-festival" });
    assert.equal(plan.slots[0].event_slug, "cal-school-festival");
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
      npc.relations = [{ target_character_id: "9999999999999999", attitude: 10 }];
      writeFileSync(join(dir, npc.character_id + ".json"), JSON.stringify(npc));
      const report = sim.validatePersonDir(dir, catalog);
      assert.deepEqual(report.errors, []);
      assert.ok(report.warnings.some((item) => item.code === "dangling-relation"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("rejects a file whose name is not a character x-tag", () => {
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
    npc.history = [{ chapter: 1, event_slug: "evt-intimacy-crossroads" }];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => item.code === "age-min"));
  });

  it("accepts an adult with the same event history", () => {
    const npc = sim.generateNpc(catalog, { seed: 3, age: 18 });
    npc.history = [{ chapter: 1, event_slug: "evt-intimacy-crossroads" }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("validates the sexual section shape, not age", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 17 });
    npc.sexual = { cues: [] };
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
    npc.sexual = "not an object";
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /sexual 必須是物件/.test(item.message)));
  });

  it("gives every character measurements but no intimacy profile to a minor", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const npc = sim.generateNpc(catalog, { seed, age: 17 });
      assert.equal(npc.relations.every((relation) => relation.intimacy === undefined), true);
      assert.equal(typeof npc.body.bust_cm, "number");
      assert.equal(typeof npc.body.waist_cm, "number");
      assert.equal(typeof npc.body.hip_cm, "number");
      assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
    }
  });
});

describe("story-sim personal roster boundary", () => {
  function makeBook(roster) {
    const root = mkdtempSync(join(tmpdir(), "story-sim-roster-"));
    const personal = join(root, "tracking", "personal");
    mkdirSync(personal, { recursive: true });
    writeFileSync(join(root, "tracking", "_tracking-state.json"), JSON.stringify(roster));
    return { root, personal };
  }

  it("warns when the roster does not list a personal character", () => {
    const { root, personal } = makeBook({ character_snapshots: { 別的角色: {} } });
    try {
      const npc = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
      writeFileSync(join(personal, npc.character_id + ".json"), JSON.stringify(npc));
      const report = sim.validatePersonDir(personal, catalog);
      assert.deepEqual(report.errors, []);
      assert.ok(report.warnings.some((item) => item.code === "roster-missing"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("accepts a personal character listed by name or slug", () => {
    const { root, personal } = makeBook({
      character_snapshots: { 主角: {}, 配角: {} },
      context: { active_character_names: ["hero"] },
    });
    try {
      const first = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
      const second = sim.generateNpc(catalog, { seed: 8, age: 18, slug: "side", name: "配角" });
      writeFileSync(join(personal, first.character_id + ".json"), JSON.stringify(first));
      writeFileSync(join(personal, second.character_id + ".json"), JSON.stringify(second));
      const report = sim.validatePersonDir(personal, catalog);
      assert.deepEqual(report.warnings.filter((item) => item.code === "roster-missing"), []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reads the roster from character entry files", () => {
    const { root, personal } = makeBook({ character_snapshots: { 別的角色: {} } });
    try {
      mkdirSync(join(root, "tracking", "characters"), { recursive: true });
      writeFileSync(join(root, "tracking", "characters", "主角.json"),
        JSON.stringify({ kind: "tracking-character", id: "主角", sections: {} }));
      const npc = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
      writeFileSync(join(personal, npc.character_id + ".json"), JSON.stringify(npc));
      const report = sim.validatePersonDir(personal, catalog);
      assert.deepEqual(report.warnings.filter((item) => item.code === "roster-missing"), []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("stays silent without a tracking state file", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-roster-"));
    try {
      const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
      writeFileSync(join(dir, npc.character_id + ".json"), JSON.stringify(npc));
      const report = sim.validatePersonDir(dir, catalog);
      assert.deepEqual(report.warnings.filter((item) => item.code === "roster-missing"), []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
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
        slots: [{ index: 1, eventId: "evt-a", chapter: 1, slot_status: "generated", score: 1, reason: "" }],
      }, null, 2) + "\n");

      const dry = sim.migrateKeys([person, plan]);
      assert.equal(dry.changed, 2);
      assert.equal(JSON.parse(readFileSync(person, "utf8")).schemaVersion, 1);

      sim.migrateKeys([person, plan], { apply: true });
      const migrated = JSON.parse(readFileSync(person, "utf8"));
      assert.equal(migrated.schema_version, 1);
      assert.equal(migrated.character_slug, "lin_wan");
      assert.equal("character" in migrated, false);
      assert.equal(migrated.body.height_cm, 165);
      assert.equal(migrated.body.weight_kg, 50);
      assert.deepEqual(migrated.static_traits, []);
      assert.deepEqual(migrated.dynamic_traits, []);
      assert.equal("traits" in migrated, false);
      assert.equal("skills" in migrated, false);
      assert.equal(JSON.parse(readFileSync(plan, "utf8")).chapter_start, 1);

      assert.equal(sim.migrateKeys([person, plan]).changed, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("converts legacy traits and skills into the state containers", () => {
    const doc = {
      schema_version: 1,
      character: "lin_wan",
      name: "林晚",
      age: 20,
      traits: ["brave", { trait_slug: "loyal", awareness: "known" }],
      skills: [{ id: "japanese", level: 1 }],
      health: 100,
      stress: 0,
      relations: [],
      secrets: [],
      history: [],
    };
    sim.migratePersonStateShapes(doc);
    assert.deepEqual(doc.static_traits, [{ trait_slug: "brave" }, { trait_slug: "loyal", awareness: "known" }]);
    assert.deepEqual(doc.dynamic_traits, [{ kind: "skill", target_slug: "japanese", level: 1 }]);
    assert.equal("traits" in doc, false);
    assert.equal("skills" in doc, false);
    assert.equal(sim.migratePersonStateShapes(doc).length, 0);
  });

  it("refuses to guess a legacy numeric skill map", () => {
    const doc = { character: "lin_wan", name: "林晚", age: 20, skills: { japanese: 40 } };
    assert.throws(() => sim.migratePersonStateShapes(doc), /無法自動決定等級/);
  });

  it("renames the intimacy, history and plan option keys", () => {
    const doc = {
      character: "lin_wan",
      name: "林晚",
      age: 20,
      history: [{ chapter: 1, event: "evt-a", option: "go" }, { chapter: 2, event_id: "evt-b" }],
      relations: [{ target: "1111111111111111", intimacy: { intimacy_profile: "soft" } }],
    };
    sim.migratePersonStateShapes(doc);
    assert.equal(doc.character_slug, "lin_wan");
    assert.deepEqual(doc.history, [
      { chapter: 1, event_slug: "evt-a", option_slug: "go" },
      { chapter: 2, event_slug: "evt-b" },
    ]);
    assert.equal(doc.relations[0].target_character_id, "1111111111111111");
    assert.deepEqual(doc.relations[0].intimacy, { intimacy_profile_slug: "soft" });
    assert.equal(sim.migratePersonStateShapes(doc).length, 0);

    const plan = { volume: 1, slots: [{ index: 1, option: "go" }] };
    sim.migrateVolumePlanShapes(plan);
    assert.equal(plan.slots[0].option_slug, "go");
    assert.equal("option" in plan.slots[0], false);
    assert.equal(sim.migrateVolumePlanShapes(plan).length, 0);
  });

  it("renames only a sequence document's event reference", () => {
    // `event_id` 現在只有一個意思：角色身上那次事件紀錄的 x-tag。
    // 細綱那一側存的是被挑中的 PlotEvent，所以它有自己的名字。
    const doc = {
      schema_version: 1,
      kind: "sequence",
      id: "v1-s2",
      event_id: "plot-event:v1-e4",
      parts: [{ label: "起", summary: "把主角放進比賽場。" }],
      chapter_budget: 3,
      word_budget: 9000,
    };
    assert.deepEqual(sim.migrateSequenceShapes(doc), ["$.event_id -> plot_event_ref"]);
    assert.equal(doc.plot_event_ref, "plot-event:v1-e4");
    assert.equal("event_id" in doc, false);
    assert.equal(sim.migrateSequenceShapes(doc).length, 0);

    // 別種文件不因同名的 key 被改寫。
    const other = { kind: "volume-outline", sections: { event_id: "keep-me" } };
    assert.equal(sim.migrateSequenceShapes(other).length, 0);
    assert.equal(other.sections.event_id, "keep-me");

    // 落盤路徑：migrate-keys 會把舊的細綱檔改名，重跑是 no-op。
    const dir = mkdtempSync(join(tmpdir(), "story-sim-sequence-"));
    try {
      const file = join(dir, "sequence-v1-s2.json");
      writeFileSync(file, JSON.stringify({
        schema_version: 1,
        kind: "sequence",
        id: "v1-s2",
        event_id: "plot-event:v1-e4",
        parts: [{ label: "起", summary: "把主角放進比賽場。" }],
        chapter_budget: 3,
        word_budget: 9000,
      }, null, 2) + "\n");
      assert.equal(sim.migrateKeys([file]).changed, 1);
      assert.equal(JSON.parse(readFileSync(file, "utf8")).event_id, "plot-event:v1-e4");
      assert.equal(sim.migrateKeys([file], { apply: true }).changed, 1);
      const migrated = JSON.parse(readFileSync(file, "utf8"));
      assert.equal(migrated.plot_event_ref, "plot-event:v1-e4");
      assert.equal("event_id" in migrated, false);
      assert.equal(sim.migrateKeys([file]).changed, 0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("story-sim CK3-style memory fields", () => {
  it("gives every generated NPC the six abilities", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    assert.deepEqual(Object.keys(npc.abilities).sort(), ["combat", "craft", "insight", "lore", "social", "vigor"]);
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("keeps abilities and skills as separate namespaces with overlapping names", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    const shared = catalog.skills[0].id;
    npc.abilities = { ...npc.abilities, [shared]: 10 };
    npc.dynamic_traits = [...npc.dynamic_traits.filter((entry) => entry.target_slug !== shared), { kind: "skill", target_slug: shared, level: 1, since_chapter: 0 }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
    assert.equal(npc.abilities[shared], 10);
    assert.equal(npc.dynamic_traits.find((entry) => entry.target_slug === shared).level, 1);
  });

  it("rejects a skill level the catalog does not define", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "skill", target_slug: "japanese", level: 99 }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /沒有等級/.test(item.message)));
  });

  it("rejects the same skill twice", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "skill", target_slug: "japanese", level: 1 }, { kind: "skill", target_slug: "japanese", level: 2 }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /重複/.test(item.message)));
  });

  it("accepts a wish list that points at real traits and skill levels", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.wishes = [
      { target_kind: "trait", target_slug: "brave", why: "不想再退縮" },
      { target_kind: "skill", target_slug: "japanese", level: 2, why: "想讀懂那封信", priority: 80 },
    ];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("rejects malformed wishes", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.wishes = [
      { target_kind: "skill", target_slug: "nope", level: 1 },
      { target_kind: "skill", target_slug: "japanese" },
      { target_kind: "trait", target_slug: "brave", level: 2 },
      { target_kind: "trait", target_slug: "brave" },
      { target_kind: "trait", target_slug: "brave" },
      { target_kind: "skill", target_slug: "japanese", level: 1, priority: 200 },
    ];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => /未知技能/.test(item.message)));
    assert.ok(report.errors.some((item) => /沒有等級/.test(item.message)));
    assert.ok(report.errors.some((item) => /特質渴望不得有 level/.test(item.message)));
    assert.ok(report.errors.some((item) => /渴望重複/.test(item.message)));
    assert.ok(report.errors.some((item) => /priority/.test(item.message)));
  });

  it("rejects an unknown skill group", () => {
    const wrong = [{ id: "japanese", name: "日文", group: "mystic", levels: [{ level: 1, effect: "a" }] }];
    const broken = {
      ...catalog,
      skills: wrong,
      docs: { ...catalog.docs, skills: { ...catalog.docs.skills, skills: wrong } },
    };
    assert.ok(sim.validateCatalog(broken).errors.some((item) => /group 必須是/.test(item.message)));
  });

  it("rejects a catalog ladder with a gap or duplicate level", () => {
    const ladder = [{ id: "japanese", name: "日文", group: "knowledge", levels: [{ level: 1, effect: "a" }, { level: 3, effect: "b" }] }];
    const broken = {
      ...catalog,
      skills: ladder,
      docs: { ...catalog.docs, skills: { ...catalog.docs.skills, skills: ladder } },
    };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some((item) => /連續遞增/.test(item.message)));
    const repeated = [{ id: "japanese", name: "日文", group: "knowledge", levels: [{ level: 1, effect: "a" }, { level: 1, effect: "b" }] }];
    const duplicate = {
      ...broken,
      skills: repeated,
      docs: { ...broken.docs, skills: { ...broken.docs.skills, skills: repeated } },
    };
    assert.ok(sim.validateCatalog(duplicate).errors.some((item) => /level 重複/.test(item.message)));
  });

  it("accepts any named ability above 100 but rejects a negative one", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.abilities = { ...npc.abilities, charm: 1000 };
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
    npc.abilities = { ...npc.abilities, bogus: -1 };
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => /必須是 >= 0 的整數/.test(item.message)));
  });

  it("rejects an empty appearance mark", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.body.marks = ["左眉疤", ""];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /marks/.test(item.where)));
  });

  it("accepts an alliance relation and rejects a mismatched one", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.relations = [{
      target_character_id: "1111111111111111",
      attitude: 40,
      kind: "alliance",
      alliance: { kind: "marriage", acceptance: 80, obligations: ["mutual defense"], broken: false },
    }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
    npc.relations[0].kind = "rivalry";
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /kind=alliance/.test(item.message)));
    npc.relations[0].kind = "alliance";
    npc.relations[0].alliance.kind = "trade";
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /未知結盟種類/.test(item.message)));
  });

  it("validates the place catalog and its terrain vocabulary", () => {
    assert.ok(catalog.places.length > 0);
    assert.deepEqual(sim.validateCatalog(catalog).errors, []);

    const brokenTerrain = {
      ...catalog,
      docs: { ...catalog.docs, places: { ...catalog.docs.places, places: [{ id: "nowhere", name: "無處", terrain: "moon" }] } },
      places: [{ id: "nowhere", name: "無處", terrain: "moon" }],
    };
    assert.ok(sim.validateCatalog(brokenTerrain).errors.some((item) => /地形/.test(item.message)));

    const brokenAttribute = {
      ...catalog,
      docs: { ...catalog.docs, places: { ...catalog.docs.places, places: [{ id: "nowhere", name: "無處", terrain: "plains", attributes: { travel_danger: 150 } }] } },
      places: [{ id: "nowhere", name: "無處", terrain: "plains", attributes: { travel_danger: 150 } }],
    };
    assert.ok(sim.validateCatalog(brokenAttribute).errors.some((item) => /travel_danger/.test(item.where)));
  });
});

describe("story-sim dynamic traits", () => {
  it("accepts multiple faction roles, student status, place and location", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [
      { kind: "faction-role", target_id: factionId("literature"), role: "leader", visibility: "public", since_chapter: 0 },
      { kind: "faction-role", target_id: factionId("student-council"), role: "member", visibility: "secret", since_chapter: 3 },
      { kind: "student", target_slug: "academy", stage: "high-school", year: 3 },
      { kind: "place", target_id: placeId("academy-courtyard"), since_chapter: 5 },
      { kind: "region", target_slug: "east-district", since_chapter: 5 },
    ];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("keeps one role per faction and one active place", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [
      { kind: "faction-role", target_id: factionId("literature"), role: "leader" },
      { kind: "faction-role", target_id: factionId("literature"), role: "member" },
      { kind: "place", target_id: placeId("academy-courtyard") },
      { kind: "place", target_id: placeId("old-library") },
    ];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => /同一個派閥只能有一個角色/.test(item.message)));
    assert.ok(report.errors.some((item) => /只能有一個生效中/.test(item.message)));
  });

  it("checks student year against the stage", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "student", target_slug: "academy", stage: "high-school", year: 4 }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /1\.\.3/.test(item.message)));
    npc.dynamic_traits = [{ kind: "student", target_slug: "university", stage: "university", year: 4 }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("rejects an unknown place", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "place", target_slug: "nowhere" }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /未知場景/.test(item.message)));
  });

  it("allows a past place but not two active ones", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [
      { kind: "place", target_id: placeId("academy-courtyard"), since_chapter: 1, until_chapter: 4 },
      { kind: "place", target_id: placeId("old-library"), since_chapter: 5 },
    ];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("rejects resource entries now that resources are gone", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "resource", id: "money", amount: 5 }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /未知 kind/.test(item.message)));
    const kinds = allDefs["Character.DynamicTrait"].oneOf
      .map((branch) => allDefs[branch.$ref.split("/").pop()].properties.kind.const);
    assert.equal(kinds.includes("resource"), false);
    assert.equal(universalSchema.$defs.ResourceEntry, undefined);
  });

  it("requires a job employer", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "job", target_slug: "clerk", income: 10 }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /employer/.test(item.message)));
    npc.dynamic_traits = [{ kind: "job", target_slug: "clerk", employer_id: factionId("kendo"), income: 10 }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("keeps every validator vocabulary equal to its schema enum", () => {
    const defs = allDefs;
    assert.deepEqual(new Set(sim.FACTION_ROLES), new Set(defs["Faction.Role"].enum));
    assert.deepEqual(new Set(sim.AWARENESSES), new Set(defs.Awareness.enum));
    assert.deepEqual(new Set(sim.VISIBILITIES), new Set(defs.Visibility.enum));
    assert.deepEqual(new Set(sim.STUDENT_STAGES), new Set(defs.StudentEntry.properties.stage.enum));
    assert.deepEqual(new Set(sim.ABILITY_NAMES), new Set(Object.keys(defs.Abilities.properties)));
  });

  it("provides a fact for every name the condition validator allows", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18 });
    person.species_slug = catalog.species[0].id;
    person.static_traits = [{ trait_slug: catalog.traits[0].id }];
    person.dynamic_traits = [
      { kind: "skill", target_slug: catalog.skills[0].id, level: 1 },
      { kind: "faction-role", target_id: catalog.factions[0].id, role: "member" },
    ];
    const facts = sim.personGrantFacts(person);
    for (const head of sim.GRANT_FACT_HEADS) {
      assert.ok(Object.keys(facts).some((key) => key.split(":")[0] === head), head);
    }
  });

  it("keeps the dynamic trait union closed to the kinds the validator knows", () => {
    const schemaKinds = allDefs["Character.DynamicTrait"].oneOf.map((branch) => {
      const name = branch.$ref.split("/").pop();
      return allDefs[name].properties.kind.const;
    });
    assert.deepEqual(new Set(schemaKinds), new Set(sim.DYNAMIC_TRAIT_KINDS));
  });
});

describe("story-sim per-book catalog", () => {
  it("merges a book document over the defaults by id", () => {
    const merged = sim.mergeCatalogDocs(
      { kind: "traits", traits: [{ id: "a", name: "A" }, { id: "b", name: "B" }] },
      { traits: [{ id: "b", name: "B2" }, { id: "c", name: "C" }] },
    );
    assert.deepEqual(merged.traits, [{ id: "a", name: "A" }, { id: "b", name: "B2" }, { id: "c", name: "C" }]);
  });

  it("removes a default item through remove_id_list and rejects a bad directive", () => {
    const merged = sim.mergeCatalogDocs(
      { kind: "traits", traits: [{ id: "a" }, { id: "b" }] },
      { remove_id_list: ["a"], traits: [] },
    );
    assert.deepEqual(merged.traits, [{ id: "b" }]);
    assert.equal("remove_id_list" in merged, false);

    assert.throws(() => sim.mergeCatalogDocs(
      { traits: [{ id: "a" }] },
      { remove_id_list: ["nope"] },
    ), /不存在/);
    assert.throws(() => sim.mergeCatalogDocs(
      { traits: [{ id: "a" }] },
      { remove_id_list: ["a", "a"] },
    ), /重複/);
    assert.throws(() => sim.mergeCatalogDocs(
      { traits: [{ id: "a" }], skills: [{ id: "a" }] },
      { remove_id_list: ["a"] },
    ), /多個清單/);
    assert.throws(() => sim.mergeCatalogDocs(
      { traits: [{ id: "a" }] },
      { remove_id_list: ["a"], traits: [{ id: "a", name: "A2" }] },
    ), /衝突/);
  });

  it("accepts remove_id_list in a book catalog document", () => {
    const doc = { kind: "traits", schema_version: 1, traits: [], remove_id_list: ["brave"] };
    const errors = [];
    const context = sim.createDataSchemaContext(catalog.schema, join(dataDir, "catalog.schema.json"), dataDir);
    sim.checkSchema(doc, catalog.schema, context, "traits.json", errors);
    assert.deepEqual(errors, []);
  });

  it("resolves the book layer from a nested path and skips it for explicit --data", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-book-"));
    try {
      const book = join(dir, "book");
      const catalogDir = join(book, ".story", "story-sim");
      const statesDir = join(book, "tracking", "personal");
      mkdirSync(catalogDir, { recursive: true });
      mkdirSync(statesDir, { recursive: true });
      assert.deepEqual(sim.resolveCatalogLayers({ values: { states: statesDir } }), [catalogDir]);
      assert.deepEqual(sim.resolveCatalogLayers({ values: { data: catalogDir, states: join(book, "tracking", "personal") } }), []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("gives each book its own traits, skills and adult terms", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-book-"));
    try {
      const book = join(dir, "book");
      const catalogDir = join(book, ".story", "story-sim");
      mkdirSync(catalogDir, { recursive: true });
      mkdirSync(join(book, "tracking", "personal"), { recursive: true });
      writeFileSync(join(catalogDir, "traits.json"), JSON.stringify({
        kind: "traits",
        schema_version: 1,
        traits: [
          { id: "brave", name: "勇敢（本書版）", group: "virtue" },
          { id: "moon-blessed", name: "月庇", group: "supernatural" },
          { id: "holding-hands", name: "手を繋ぐ", group: "adult:act", tags: ["adult"] },
        ],
      }, null, 2) + "\n");
      writeFileSync(join(catalogDir, "skills.json"), JSON.stringify({
        kind: "skills",
        schema_version: 1,
        skills: [{ id: "tea-ceremony", name: "茶道", group: "knowledge", levels: [{ level: 1, effect: "點茶" }] }],
      }, null, 2) + "\n");

      const layered = sim.loadCatalog(sim.DEFAULT_DATA_DIR, [catalogDir]);
      assert.equal(layered.traitById.get("brave").name, "勇敢（本書版）");
      assert.equal(layered.traitById.get("brave").opposite, "craven");
      assert.ok(layered.traitIds.has("moon-blessed"));
      assert.ok(layered.skillIds.has("tea-ceremony"));
      assert.deepEqual(sim.validateCatalog(layered).errors, []);

      const npc = sim.generateNpc(layered, { seed: 7, age: 18 });
      npc.static_traits = [{ trait_slug: "holding-hands" }];
      assert.ok(sim.validatePersonState(npc, layered).errors.some((item) => /成人術語不能當人格特質/.test(item.message)));
      npc.static_traits = [];
      npc.dynamic_traits = [
        { kind: "fetish", target_slug: "holding-hands", intensity: 20 },
        { kind: "skill", target_slug: "tea-ceremony", level: 1 },
      ];
      assert.deepEqual(sim.validatePersonState(npc, layered).errors, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("story-sim plan apply", () => {
  const hero = () => sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });

  it("applies skill, trait, health and stress effects to the cast", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], {
      event_slug: "evt-injury",
      event_source: "event",
      name: "受傷",
      slot_status: "edited",
      cast_slugs: ["hero"],
      option_slug: "push-through",
    });
    const person = hero();
    const before = person.health;
    const result = sim.applyPlan(plan, catalog, [person]);
    const draft = result.drafts.get("hero");
    assert.equal(draft.health, Math.max(0, before - 20));
    assert.ok(draft.static_traits.some((entry) => entry.trait_slug === "brave"));
    assert.ok(draft.dynamic_traits.some((entry) => entry.kind === "skill" && entry.target_slug === "resolve"));
    assert.ok(result.applied.has(1));
    assert.equal(draft.through_chapter, plan.slots[0].chapter);
  });

  it("requires an option when the event has several", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], {
      event_slug: "evt-injury", event_source: "event", name: "受傷", slot_status: "edited", cast_slugs: ["hero"], option_slug: null,
    });
    assert.throws(() => sim.applyPlan(plan, catalog, [hero()]), /需要 --option/);
  });

  it("rejects an unknown cast member before writing", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], {
      event_slug: "evt-injury", event_source: "event", name: "受傷", slot_status: "edited", cast_slugs: ["nobody"], option_slug: "push-through",
    });
    assert.throws(() => sim.applyPlan(plan, catalog, [hero()]), /角色不存在/);
  });

  it("skips a slot that is already applied", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], {
      event_slug: "evt-injury", event_source: "event", name: "受傷", slot_status: "applied", cast_slugs: ["hero"], option_slug: "push-through",
    });
    const result = sim.applyPlan(plan, catalog, [hero()]);
    assert.equal(result.drafts.size, 0);
    assert.equal(result.applied.size, 0);
  });

  it("rejects an option the event does not have", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    Object.assign(plan.slots[0], {
      event_slug: "evt-injury", event_source: "event", name: "受傷", slot_status: "edited", cast_slugs: ["hero"], option_slug: "nope",
    });
    assert.ok(sim.validatePlan(plan, catalog).errors.some((item) => /沒有選項/.test(item.message)));
  });
});

describe("story-sim formula effects", () => {
  const hero = () => sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
  const withEvent = (effects) => {
    const event = { id: "evt-formula", name: "公式", weight: 1, options: [{ id: "go", name: "套用", effects }] };
    const events = [...catalog.events, event];
    return { ...catalog, events, eventById: new Map(events.map((item) => [item.id, item])) };
  };
  const run = (effects, person = hero(), seed = 1) => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    plan.seed = seed;
    Object.assign(plan.slots[0], {
      event_slug: "evt-formula", event_source: "event", name: "公式", slot_status: "edited",
      cast_slugs: ["hero"], option_slug: "go", chapter: 3,
    });
    return sim.applyPlan(plan, withEvent(effects), [person]);
  };

  it("steps a scale value and clamps at both ends", () => {
    const person = hero();
    person.body = { breasts: { japan_cup: "B" } };
    assert.equal(run({ "step:japan-cup": 2 }, person).drafts.get("hero").body.breasts.japan_cup, "D");
    assert.equal(run({ "step:japan-cup": 99 }, person).drafts.get("hero").body.breasts.japan_cup, "J");
    assert.equal(run({ "step:japan-cup": -99 }, person).drafts.get("hero").body.breasts.japan_cup, "AA");
  });

  it("adds or sets a named ability with no upper bound", () => {
    const person = hero();
    assert.equal(run({ "ability:charm": 1000 }, person).drafts.get("hero").abilities.charm, 1000);
    assert.equal(run({ "ability:charm": { op: "set", amount: 42 } }, person).drafts.get("hero").abilities.charm, 42);
  });

  it("rolls chance and range deterministically from the plan seed", () => {
    assert.equal(run({ "ability:luck": { chance: 0, amount: 5 } }).drafts.get("hero").abilities.luck, undefined);
    assert.equal(run({ "ability:luck": { chance: 100, amount: 5 } }).drafts.get("hero").abilities.luck, 5);
    const first = run({ "ability:luck": { min: 1, max: 3 } }, hero(), 9).drafts.get("hero").abilities.luck;
    const second = run({ "ability:luck": { min: 1, max: 3 } }, hero(), 9).drafts.get("hero").abilities.luck;
    assert.equal(first, second);
    assert.ok(first >= 1 && first <= 3);
  });

  it("rejects an unknown scale and a malformed chance", () => {
    const event = { id: "evt-bad", name: "壞", weight: 1, options: [{ id: "go", name: "go", effects: { "step:nope": 1, "ability:x": { chance: 200, amount: 1 } } }] };
    const events = [...catalog.events, event];
    const broken = { ...catalog, events, eventById: new Map(events.map((item) => [item.id, item])) };
    const report = sim.validateCatalog(broken);
    assert.ok(report.errors.some((item) => /未知尺度/.test(item.message)));
    assert.ok(report.errors.some((item) => /chance/.test(item.message)));
  });
});

describe("story-sim faction rank", () => {
  const TITLE_IDS = {
    member: "1111111111111111",
    manager: "2222222222222222",
    captain: "3333333333333333",
  };
  const titles = [
    { id: TITLE_IDS.member, slug: "member", name: "社員", tier: 1, default_register: "plain" },
    { id: TITLE_IDS.manager, slug: "manager", name: "經理", tier: 4, default_register: "keigo" },
    { id: TITLE_IDS.captain, slug: "captain", name: "主將", tier: 5, default_register: "keigo" },
  ];
  const withTitles = (list = titles) => ({
    ...catalog,
    titles: list,
    titleById: new Map(list.map((title) => [title.id, title])),
    titleBySlug: new Map(list.map((title) => [title.slug, title])),
  });
  const member = (title) => ({
    ...sim.generateNpc(catalog, { seed: 7, age: 18 }),
    dynamic_traits: [{ kind: "faction-role", target_id: "kendo", role: "member", title_id: TITLE_IDS[title] }],
  });

  it("measures social standing by the highest title tier and flags inversions", () => {
    const rank = sim.personRank(member("captain"), withTitles());
    assert.equal(rank.global, 5);
    assert.equal(rank.factions[0].level, 5);
    assert.equal(rank.factions[0].direction, "aligned");
    assert.equal(rank.inversions.length, 0);
  });

  it("flags an inversion when one held title outranks another by two or more tiers", () => {
    const person = {
      ...member("manager"),
      dynamic_traits: [
        ...member("manager").dynamic_traits,
        { kind: "faction-role", target_id: "kendo", role: "member", title_id: TITLE_IDS.member },
      ],
    };
    const rank = sim.personRank(person, withTitles());
    assert.equal(rank.global, 4);
    assert.equal(rank.inversions.length, 1);
    assert.equal(rank.inversions[0].direction, "outside-high");
  });

  it("grants title traits through the effective trait list", () => {
    const local = withTitles(titles.map((title) => title.slug === "captain" ? { ...title, grants_traits: ["brave"] } : title));
    const traits = sim.effectiveTraits(member("captain"), local);
    assert.ok(traits.some((item) => item.id === "brave" && item.from.includes("faction:kendo/captain")));
  });

  it("rejects a bad title id, tier or default register", () => {
    const broken = withTitles([{ id: "a", slug: "a", name: "A", tier: 0, default_register: "nope" }]);
    const messages = sim.validateCatalog(broken).errors.map((item) => item.message).join("\n");
    assert.match(messages, /x-tag/);
    assert.match(messages, /tier/);
    assert.match(messages, /default_register/);
  });
});

describe("story-sim preview", () => {
  it("highlights field changes and rank movement without writing", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero" });
    const doc = { changes: [{ chapter: 1, character_id: HERO_ID, state_action: "set", entry: { kind: "faction-role", target_id: catalog.factions[0].id, role: "leader" } }] };
    const result = sim.previewChanges([person], doc, catalog);
    assert.equal(result.rows.length, 1);
    assert.ok(result.rows[0].changes.some((item) => item.field.startsWith("dynamic_traits.")));
    assert.ok(result.rows[0].rank.after >= result.rows[0].rank.before);
    assert.equal(person.dynamic_traits.some((item) => item.kind === "faction-role" && item.role === "leader"), false);
  });
});

describe("story-sim snapshot", () => {
  it("projects a character to a chapter without mutating the base", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 17, slug: "hero" });
    const doc = { changes: [
      { chapter: 1, character_id: HERO_ID, state_action: "add", entry: { kind: "skill", target_slug: "japanese", level: 1 } },
      { chapter: 3, character_id: HERO_ID, state_action: "add", entry: { kind: "skill", target_slug: "resolve", level: 1 } },
    ] };
    const snap3 = sim.snapshotPerson(person, doc, 3, catalog);
    assert.equal(snap3.chapter, 3);
    assert.ok(snap3.dynamic_traits.some((entry) => entry.kind === "skill" && entry.target_slug === "resolve"));
    assert.equal(snap3.is_adult, false);
    assert.equal(person.dynamic_traits.some((entry) => entry.target_slug === "resolve"), false);
    const snap2 = sim.snapshotPerson(person, doc, 2, catalog);
    assert.equal(snap2.dynamic_traits.some((entry) => entry.target_slug === "resolve"), false);
    assert.equal(sim.snapshotPerson(person, doc, 3, catalog).chapter, 3);
  });
});

describe("story-sim awareness and visibility", () => {
  it("records self-awareness apart from who else knows", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.static_traits = [
      { trait_slug: "loyal", awareness: "known", visibility: "public" },
      { trait_slug: "proud", awareness: "denied", visibility: "secret" },
    ];
    npc.dynamic_traits = [{ kind: "skill", target_slug: "japanese", level: 1, awareness: "subconscious", visibility: "secret" }];
    npc.wishes = [{ target_kind: "skill", target_slug: "japanese", level: 2, awareness: "subconscious", visibility: "secret", why: "想讀懂那封信" }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("rejects unknown awareness or visibility values", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.static_traits = [{ trait_slug: "brave", awareness: "maybe", visibility: "rumored" }];
    npc.dynamic_traits = [{ kind: "skill", target_slug: "japanese", level: 1, awareness: "maybe", visibility: "rumored" }];
    npc.wishes = [{ target_kind: "trait", target_slug: "brave", awareness: "maybe", visibility: "rumored" }];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.filter((item) => /awareness/.test(item.message)).length >= 3);
    assert.ok(report.errors.filter((item) => /visibility/.test(item.message)).length >= 3);
  });
});

describe("story-sim beat workflow", () => {
  it("keeps accepted beats when regenerating", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [], new Set(), 11, 9);
    const eventId = plan.slots[0].event_slug;
    sim.acceptSlot(plan, 1);
    sim.regenPlan(plan, catalog, [], new Set(), 12, 9);
    assert.equal(plan.slots[0].event_slug, eventId);
    assert.equal(plan.slots[0].slot_status, "accepted");
  });

  it("remembers rejected events and avoids them next time", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [], new Set(), 11, 9);
    const rejected = plan.slots[1].event_slug;
    sim.rejectSlot(plan, 2, "太早了");
    sim.regenPlan(plan, catalog, [], new Set(), 12, 9);
    assert.ok(plan.rejected_events.some((item) => item.event_slug === rejected));
    assert.notEqual(plan.slots[1].event_slug, rejected);
  });

  it("requires a reason to reject", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    assert.throws(() => sim.rejectSlot(plan, 1, "  "), /reason/);
  });

  it("edits the beat goal, emotion and place and validates them", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.editSlot(plan, catalog, { slot: 1, event: "evt-quiet-respite", month: 9, goal: "讓主角欠人情", emotion: "不安", place: placeId("old-library") });
    assert.equal(plan.slots[0].goal, "讓主角欠人情");
    assert.equal(plan.slots[0].emotion, "不安");
    assert.equal(plan.slots[0].place, placeId("old-library"));
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
    plan.slots[0].place = "nowhere";
    assert.ok(sim.validatePlan(plan, catalog).errors.some((item) => /未知場景/.test(item.message)));
  });

  it("builds a brief with resolved names and the planned beats", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
    const plan = sim.newVolumePlan({ chapters: 12 });
    sim.regenPlan(plan, catalog, [person], new Set(), 11, 9);
    const brief = sim.buildBrief(plan, catalog, [person]);
    assert.match(brief, /主角（hero/);
    assert.match(brief, /現況：/);
    assert.match(brief, /渴望：/);
    assert.match(brief, /已排：/);
  });

  it("shows outfit and holdings in the brief, and omits them when absent", () => {
    const withGear = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
    withGear.outfit = [{
      id: "ot-school",
      name: "夏季制服",
      occasion: "上學",
      garments: [{ id: "gm-blazer", name: "西裝外套" }, { id: "gm-scarf", name: "領結" }],
    }];
    withGear.init = {
      holding_resource: [{ id: "coin", name: "金幣", amount: 3 }],
      holding_items: [{ item_id: "i1" }, { item_id: "i2" }, { item_id: "i3" }, { item_id: "i4" }],
    };
    const brief = sim.buildBrief(sim.newVolumePlan({ chapters: 12 }), catalog, [withGear]);
    assert.match(brief, /^ {2}穿著：夏季制服（上學）／西裝外套、領結$/m);
    assert.match(brief, /^ {2}持有：資源 1、道具 4$/m);
    const plain = sim.generateNpc(catalog, { seed: 8, age: 18, slug: "extra", name: "路人" });
    const plainBrief = sim.buildBrief(sim.newVolumePlan({ chapters: 12 }), catalog, [plain]);
    assert.doesNotMatch(plainBrief, /穿著：/);
    assert.doesNotMatch(plainBrief, /持有：/);
  });
});

describe("story-sim profile revision", () => {
  it("fingerprints a profile stably and changes with its content", () => {
    const a = { schema_version: 1, kind: "character", id: "0123456789abcdef", sections: { identity: { name: "甲" } } };
    const b = { sections: { identity: { name: "甲" } }, id: "0123456789abcdef", kind: "character", schema_version: 1 };
    assert.equal(sim.profileRevision(a), sim.profileRevision(b));
    assert.match(sim.profileRevision(a), /^[0-9a-f]{32}$/);
    assert.notEqual(sim.profileRevision(a), sim.profileRevision({ ...a, sections: { identity: { name: "乙" } } }));
  });

  it("rejects a malformed revision or a negative chapter", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.profile_revision = "not-hex";
    npc.through_chapter = -1;
    const messages = sim.validatePersonState(npc, catalog).errors.map((item) => item.message).join("\n");
    assert.match(messages, /profile_revision/);
    assert.match(messages, /through_chapter/);
    npc.profile_revision = "0123456789abcdef0123456789abcdef";
    npc.through_chapter = 0;
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });
});

describe("story-sim adult threshold", () => {
  it("keeps the informational adult floor at 18", () => {
    assert.equal(sim.ADULT_MINIMUM_AGE, 18);
  });

  it("marks a person adult exactly at the floor", () => {
    const base = {
      ...sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" }),
      dynamic_traits: [],
      static_traits: [],
    };
    delete base.body;
    delete base.sexual;
    const changes = { changes: [] };
    assert.equal(sim.snapshotPerson(base, changes, 1, catalog).is_adult, true);
    assert.equal(sim.snapshotPerson({ ...base, age: 17 }, changes, 1, catalog).is_adult, false);
  });
});

describe("story-sim project settings", () => {
  function book() {
    const root = mkdtempSync(join(tmpdir(), "story-sim-project-"));
    const settings = join(root, "settings", "characters");
    const states = join(root, "tracking", "personal");
    mkdirSync(settings, { recursive: true });
    mkdirSync(states, { recursive: true });
    return { root, settings, states };
  }

  const settingsDoc = () => ({
    schema_version: 1,
    kind: "character",
    id: "0123456789abcdef",
    sections: {
      identity: { name: "林晚", age: 20, slug: "lin-wan" },
      psyche: {
        static_traits: [{ trait_slug: "brave" }],
        dynamic_traits: [{ kind: "skill", target_slug: "japanese", level: 1, since_chapter: 0 }],
        wishes: [{ target_kind: "skill", target_slug: "japanese", level: 2 }],
      },
    },
  });

  it("creates a personal state from a settings document", () => {
    const { root, settings, states } = book();
    try {
      writeFileSync(join(settings, "lin-wan.json"), JSON.stringify(settingsDoc(), null, 2));
      const results = sim.deriveSettings(settings, states, catalog);
      assert.equal(results.length, 1);
      assert.equal(results[0].slug, "lin-wan");
      assert.equal(results[0].person.age, 20);
      assert.equal(results[0].person.static_traits[0].trait_slug, "brave");
      assert.equal(results[0].person.dynamic_traits[0].target_slug, "japanese");
      assert.equal(results[0].person.wishes[0].level, 2);
      assert.match(results[0].person.profile_revision, /^[0-9a-f]{32}$/);
      assert.equal(results[0].person.through_chapter, 0);
      assert.ok(results[0].changes.includes("建立新檔案"));
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("carries review_id from the profile into a new personal state", () => {
    const { root, settings, states } = book();
    try {
      const doc = settingsDoc();
      doc.sections.review_id = "review:0123456789abcdef";
      writeFileSync(join(settings, "lin-wan.json"), JSON.stringify(doc, null, 2));
      const results = sim.deriveSettings(settings, states, catalog);
      assert.equal(results[0].person.review_id, "review:0123456789abcdef");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("updates an existing state's review_id and keeps it when the profile has none", () => {
    const { root, settings, states } = book();
    try {
      const existing = sim.generateNpc(catalog, { seed: 7, age: 20, slug: "lin-wan", name: "林晚" });
      existing.review_id = "review:0123456789abcdef";
      existing.character_id = "0123456789abcdef";
      writeFileSync(join(states, "0123456789abcdef.json"), JSON.stringify(existing, null, 2));
      writeFileSync(join(settings, "lin-wan.json"), JSON.stringify(settingsDoc(), null, 2));

      const kept = sim.deriveSettings(settings, states, catalog);
      assert.equal(kept[0].person.review_id, "review:0123456789abcdef", "沒有新連結時不能清掉舊的");

      writeFileSync(join(states, "0123456789abcdef.json"), JSON.stringify(kept[0].person, null, 2));
      const doc = settingsDoc();
      doc.sections.review_id = "review:fedcba9876543210";
      writeFileSync(join(settings, "lin-wan.json"), JSON.stringify(doc, null, 2));
      const moved = sim.deriveSettings(settings, states, catalog);
      assert.equal(moved[0].person.review_id, "review:fedcba9876543210");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("merges upward and is idempotent", () => {
    const { root, settings, states } = book();
    try {
      const existing = sim.generateNpc(catalog, { seed: 7, age: 20, slug: "lin-wan", name: "林晚" });
      existing.static_traits = [{ trait_slug: "brave" }];
      existing.dynamic_traits = [{ kind: "skill", target_slug: "japanese", level: 2, since_chapter: 3 }];
      existing.character_id = "0123456789abcdef";
      existing.wishes = [{ target_kind: "skill", target_slug: "japanese", level: 2 }];
      writeFileSync(join(states, "0123456789abcdef.json"), JSON.stringify(existing, null, 2));
      writeFileSync(join(settings, "lin-wan.json"), JSON.stringify(settingsDoc(), null, 2));

      const first = sim.deriveSettings(settings, states, catalog);
      assert.deepEqual(first[0].changes, []);
      assert.equal(first[0].person.dynamic_traits.find((entry) => entry.target_slug === "japanese").level, 2);

      const second = sim.deriveSettings(settings, states, catalog);
      assert.deepEqual(second[0].changes, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("raises a lower skill level but never lowers a higher one", () => {
    const { root, settings, states } = book();
    try {
      const doc = settingsDoc();
      doc.sections.psyche.dynamic_traits[0].level = 3;
      const existing = sim.generateNpc(catalog, { seed: 7, age: 20, slug: "lin-wan", name: "林晚" });
      existing.dynamic_traits = [{ kind: "skill", target_slug: "japanese", level: 1, since_chapter: 0 }];
      existing.character_id = "0123456789abcdef";
      writeFileSync(join(states, "0123456789abcdef.json"), JSON.stringify(existing, null, 2));
      writeFileSync(join(settings, "lin-wan.json"), JSON.stringify(doc, null, 2));

      const raised = sim.deriveSettings(settings, states, catalog);
      assert.ok(raised[0].changes.some((line) => /1 → 3/.test(line)));
      assert.equal(raised[0].person.dynamic_traits.find((entry) => entry.target_slug === "japanese").level, 3);
      writeFileSync(join(states, "0123456789abcdef.json"), JSON.stringify(raised[0].person, null, 2));

      doc.sections.psyche.dynamic_traits[0].level = 1;
      writeFileSync(join(settings, "lin-wan.json"), JSON.stringify(doc, null, 2));
      const kept = sim.deriveSettings(settings, states, catalog);
      assert.deepEqual(kept[0].changes, []);
      assert.equal(kept[0].person.dynamic_traits.find((entry) => entry.target_slug === "japanese").level, 3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("adds faction and place details to the brief", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
    person.dynamic_traits = [
      { kind: "faction-role", target_id: factionId("literature"), role: "member", visibility: "public" },
      { kind: "place", target_id: placeId("old-library"), since_chapter: 1 },
    ];
    const plan = sim.newVolumePlan({ chapters: 12 });
    const brief = sim.buildBrief(plan, catalog, [person]);
    assert.match(brief, /派閥：文學社（literature）／種類 academy-society/);
    assert.match(brief, /場景：舊圖書館（old-library）／地形 hills/);
    assert.match(brief, /travel_danger 5/);
  });
});

describe("story-sim plan init", () => {
  it("seeds explicit events with chapters and months", () => {
    const plan = sim.newVolumePlan({ chapters: 12, start_month: 9 });
    sim.seedPlanEvents(plan, catalog, ["evt-quiet-respite", "cal-study-trip"], 9);
    assert.equal(plan.slots[0].event_slug, "evt-quiet-respite");
    assert.equal(plan.slots[0].month, 9);
    assert.equal(plan.slots[1].event_slug, "cal-study-trip");
    assert.equal(plan.slots[1].month, 5);
    assert.equal(plan.slots[1].event_source, "calendar");
    assert.equal(plan.slots[2].event_slug, null);
    assert.deepEqual(sim.validatePlan(plan, catalog).errors, []);
  });

  it("rejects an unknown or repeated event", () => {
    const plan = sim.newVolumePlan({ chapters: 12 });
    assert.throws(() => sim.seedPlanEvents(plan, catalog, ["evt-nope"], 9), /未知事件/);
    assert.throws(() => sim.seedPlanEvents(plan, catalog, ["evt-injury", "evt-injury"], 9), /事件重複/);
  });

  it("writes a validated plan and refuses an unknown event", () => {
    const dir = mkdtempSync(join(tmpdir(), "story-sim-init-"));
    try {
      const bad = runSim(["plan", "init", "--out", "plan.json", "--events", "evt-nope"], dir);
      assert.notEqual(bad.status, 0);
      assert.equal(existsSync(join(dir, "plan.json")), false);

      const good = runSim(["plan", "init", "--out", "plan.json", "--start-month", "9", "--events", "evt-quiet-respite,cal-study-trip"], dir);
      assert.equal(good.status, 0, good.stderr);
      const plan = JSON.parse(readFileSync(join(dir, "plan.json"), "utf8"));
      assert.equal(plan.start_month, 9);
      assert.equal(plan.slots[0].event_slug, "evt-quiet-respite");
      assert.equal(plan.slots[1].month, 5);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("story-sim registry", () => {
  it("registers every catalog object with type, id, name and md5", () => {
    const entries = sim.registryEntries(catalog);
    const expected = catalog.traits.length + catalog.skills.length + catalog.factions.length
      + catalog.places.length + catalog.events.length + catalog.calendar.length
      + catalog.decisions.length + catalog.desires.length + catalog.intimacy.length;
    assert.equal(entries.length, expected);
    assert.equal(new Set(entries.map((entry) => entry.md5)).size, entries.length);
    for (const entry of entries) assert.match(entry.md5, /^[0-9a-f]{32}$/);
    const brave = entries.find((entry) => entry.type === "trait" && entry.id === "brave");
    assert.equal(brave.name, "勇敢");
    assert.equal(brave.md5, createHash("md5").update("trait:brave").digest("hex"));
  });
});

describe("story-sim claims", () => {
  it("accepts a claim with a basis, strength and rivals", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{
      kind: "claim",
      target_slug: "student-council-presidency",
      basis: "血統與功績",
      strength: 60,
      contested_by_slugs: ["rival-a"],
      visibility: "secret",
    }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("rejects a claim without a basis or with invalid fields", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "claim", target_slug: "seat", strength: 120, contested_by_slugs: ["Bad Slug"] }];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => /需要 basis/.test(item.message)));
    assert.ok(report.errors.some((item) => /strength/.test(item.message)));
    assert.ok(report.errors.some((item) => /contested_by_slugs/.test(item.message)));
  });

  it("rejects the claiming character itself in contested_by_slugs", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "claim", target_slug: "seat", basis: "功績", strength: 40, contested_by_slugs: [npc.character_slug] }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /不能是自己/.test(item.message)));
  });
});

describe("story-sim aversions", () => {
  it("accepts a strong, hidden aversion", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{
      kind: "aversion",
      target_kind: "concept",
      target_slug: "physical-touch",
      severity: 5,
      reason: "童年陰影",
      awareness: "denied",
      visibility: "secret",
      since_chapter: 2,
    }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("checks the referenced object and the severity", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [
      { kind: "aversion", target_kind: "trait", target_slug: "nope", severity: 9 },
      { kind: "aversion", target_kind: "place", target_slug: "nowhere", severity: 3 },
    ];
    const report = sim.validatePersonState(npc, catalog);
    assert.ok(report.errors.some((item) => /未知特質/.test(item.message)));
    assert.ok(report.errors.some((item) => /未知場景/.test(item.message)));
    assert.ok(report.errors.some((item) => /severity/.test(item.message)));
  });

  it("rejects the same aversion twice", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [
      { kind: "aversion", target_kind: "concept", id: "blood", severity: 2 },
      { kind: "aversion", target_kind: "concept", id: "blood", severity: 4 },
    ];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /重複/.test(item.message)));
  });
});

describe("story-sim replay", () => {
  const hero = () => sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
  const changes = () => ({
    schema_version: 1,
    kind: "state-changes",
    changes: [
      { chapter: 3, character_id: HERO_ID, state_action: "add", entry: { kind: "skill", target_slug: "japanese", level: 1, since_chapter: 3 } },
      { chapter: 8, character_id: HERO_ID, state_action: "set", entry: { kind: "skill", target_slug: "japanese", level: 2, since_chapter: 8 } },
      { chapter: 9, character_id: HERO_ID, state_action: "add", entry: { kind: "condition", target_slug: "wounded", severity: 2, since_chapter: 9 } },
      { chapter: 10, character_id: HERO_ID, state_action: "remove", kind: "condition", target_slug: "wounded" },
    ],
  });

  it("applies changes in chapter order", () => {
    const doc = changes();
    doc.changes.reverse();
    const result = sim.replayChanges([hero()], doc, catalog);
    const draft = result.drafts.get(HERO_ID);
    assert.equal(draft.dynamic_traits.find((entry) => entry.target_slug === "japanese").level, 2);
    assert.equal(draft.dynamic_traits.some((entry) => entry.id === "wounded"), false);
  });

  it("reports drift against the on-disk state", () => {
    const disk = hero();
    const result = sim.replayChanges([disk], changes(), catalog);
    const drift = sim.diffPerson(disk, result.drafts.get(HERO_ID));
    assert.ok(drift.some((item) => item.field.includes("japanese")));
  });

  it("rejects an unknown character", () => {
    const doc = changes();
    doc.changes[0].character_id = "9999999999999999";
    assert.throws(() => sim.replayChanges([hero()], doc, catalog), /未知角色/);
  });

  it("rejects a skill level the catalog does not define", () => {
    const doc = changes();
    doc.changes[0].entry.level = 99;
    assert.throws(() => sim.replayChanges([hero()], doc, catalog), /不合法/);
  });

  it("warns when removing something that is not there", () => {
    const doc = changes();
    doc.changes = [{ chapter: 2, character_id: HERO_ID, state_action: "remove", kind: "condition", target_slug: "wounded" }];
    const result = sim.replayChanges([hero()], doc, catalog);
    assert.ok(result.warnings.some((line) => /不存在/.test(line)));
  });
});

describe("story-sim world memory", () => {
  it("rejects a place whose parent does not exist or forms a cycle", () => {
    const orphan = { id: "orphan", name: "孤兒樓", terrain: "plains", parent: "missing" };
    const broken = {
      ...catalog,
      places: [orphan],
      docs: { ...catalog.docs, places: { ...catalog.docs.places, places: [orphan] } },
    };
    assert.ok(sim.validateCatalog(broken).errors.some((item) => /上層地點不存在/.test(item.message)));

    const cycle = [
      { id: "a", name: "A", terrain: "plains", parent: "b" },
      { id: "b", name: "B", terrain: "plains", parent: "a" },
    ];
    const looped = {
      ...catalog,
      placeIds: new Set(cycle.map((item) => item.id)),
      places: cycle,
      docs: { ...catalog.docs, places: { ...catalog.docs.places, places: cycle } },
    };
    assert.ok(sim.validateCatalog(looped).errors.some((item) => /循環/.test(item.message)));
  });

  it("rejects an item held by something other than a character or faction", () => {
    const item = { id: "probe", name: "試探物", category: "keepsake", holder_id: "place:" + placeId("old-library") };
    const broken = {
      ...catalog,
      items: [item],
      docs: { ...catalog.docs, items: { ...catalog.docs.items, items: [item] } },
    };
    assert.ok(sim.validateCatalog(broken).errors.some((item) => /character 或 faction/.test(item.message)));
  });

  it("checks the holder id shape by holder kind", () => {
    const item = { id: "probe", name: "試探物", category: "keepsake", holder_id: "character:Bad Slug" };
    const broken = {
      ...catalog,
      items: [item],
      docs: { ...catalog.docs, items: { ...catalog.docs.items, items: [item] } },
    };
    assert.ok(sim.validateCatalog(broken).errors.some((entry) => /小寫 slug/.test(entry.message)));
  });

  it("rejects a party that is not a Ref string", () => {
    for (const [label, holder_id] of [
      ["舊的 {kind,id} 物件", { kind: "character", id: "lin-wan" }],
      ["裸名字", "aya"],
      ["空字串", ""],
    ]) {
      const item = { id: "probe", name: "試探物", category: "keepsake", holder_id };
      const broken = {
        ...catalog,
        items: [item],
        docs: { ...catalog.docs, items: { ...catalog.docs.items, items: [item] } },
      };
      const errors = sim.validateCatalog(broken).errors.filter((entry) => /holder_id/.test(entry.where ?? ""));
      assert.ok(errors.length > 0, label + " 沒被擋下");
    }
  });

  it("rejects a faction holder that is not in the faction roster", () => {
    const item = { id: "probe", name: "試探物", category: "keepsake", holder_id: "faction:0000000000000000" };
    const broken = {
      ...catalog,
      items: [item],
      docs: { ...catalog.docs, items: { ...catalog.docs.items, items: [item] } },
    };
    assert.ok(sim.validateCatalog(broken).errors.some((entry) => /派閥不存在/.test(entry.message)));
    // 對的名冊與形状就合法：拿真實存在的派閥再跑一次。
    const good = {
      ...catalog,
      items: [{ id: "probe", name: "試探物", category: "keepsake", holder_id: "faction:" + factionId("literature") }],
      docs: { ...catalog.docs, items: { ...catalog.docs.items, items: [{ id: "probe", name: "試探物", category: "keepsake", holder_id: "faction:" + factionId("literature") }] } },
    };
    assert.deepEqual(sim.validateCatalog(good).errors.filter((entry) => /probe/.test(entry.where ?? "")), []);
  });

  it("ships items that are valid core Item documents", () => {
    // 同一個模型：story-sim 的道具檔要能直接被 core 的 Item 與 Catalog.ItemsDocument 接受。
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": universalSchema };
    assert.deepEqual(allDefs.Item.allOf, [{ $ref: "oh-story/core/v1#/$defs/Period" }]);
    for (const item of catalog.items) {
      assert.deepEqual(jsonSchema.validate(allDefs.Item, item, refs["oh-story/module/world/v1"], "$", refs), [], item.slug);
      assert.equal(item.holder === undefined, true, item.slug + " 不該再有 holder 欄位");
      assert.equal(item.owner === undefined, true, item.slug + " 不該再有 owner 欄位");
    }
    const document = jsonSchema.validate(allDefs["Catalog.ItemsDocument"], catalog.docs.items, refs["oh-story/module/registry/v1"], "$", refs);
    assert.deepEqual(document, []);
    const context = sim.createDataSchemaContext(catalog.schema, join(dataDir, "catalog.schema.json"), dataDir);
    const errors = [];
    sim.checkSchema(catalog.docs.items, catalog.schema, context, "items.json", errors);
    assert.deepEqual(errors, []);
  });

  it("gets since_chapter and note from the shared Period fragment", () => {
    // 這兩個欄位不在 Item 上重複宣告：它們來自 core 的 Period 片段。
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": universalSchema };
    const base = { id: "eb1ae87cd1bbbd68", slug: "probe", name: "試探物", category: "keepsake" };
    assert.deepEqual(jsonSchema.validate(allDefs.Item, { ...base, since_chapter: 0, note: "作者補充" }, universalSchema, "$", refs), []);
    assert.deepEqual(jsonSchema.validate(allDefs.Item, { ...base, since_chapter: -1 }, universalSchema, "$", refs).length > 0, true);
    assert.ok(Object.keys(allDefs.Item.properties).includes("holder_id"));
    assert.equal(Object.keys(allDefs.Item.properties).includes("since_chapter"), false);
  });

  it("shows items held by the cast or their factions in the brief", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "lin-wan", name: "林晚" });
    person.dynamic_traits = [{ kind: "faction-role", target_id: factionId("literature"), role: "member", visibility: "public" }];
    const brief = sim.buildBrief(sim.newVolumePlan({ chapters: 12 }), catalog, [person]);
    assert.match(brief, /道具：舊信（old-letter）／document／持有 character:lin-wan/);
    assert.match(brief, /道具：銀鎖片（silver-locket）／keepsake／持有 faction:literature/);
  });
});

describe("story-sim species and faction inheritance", () => {
  it("derives species and faction traits without copying them", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero" });
    person.species_slug = "elf";
    person.dynamic_traits = [{ kind: "faction-role", target_id: factionId("literature"), role: "member", visibility: "public" }];
    const traits = sim.effectiveTraits(person, catalog);
    assert.ok(traits.find((item) => item.id === "patient").from.includes("species:elf"));
    assert.ok(traits.find((item) => item.id === "calm").from.includes("faction:" + factionId("literature")));
    assert.equal(person.static_traits.some((entry) => entry.id === "patient"), false);
  });

  it("loses faction traits when the role is removed", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero" });
    person.dynamic_traits = [{ kind: "faction-role", target_id: factionId("literature"), role: "member" }];
    assert.ok(sim.effectiveTraits(person, catalog).some((item) => item.from.includes("faction:" + factionId("literature"))));
    person.dynamic_traits = [];
    assert.equal(sim.effectiveTraits(person, catalog).some((item) => item.from.includes("faction:" + factionId("literature"))), false);
  });

  it("merges sources when the same trait is static and inherited", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero" });
    person.species_slug = "elf";
    person.static_traits = [{ trait_slug: "patient" }];
    const patient = sim.effectiveTraits(person, catalog).find((item) => item.id === "patient");
    assert.deepEqual(patient.from.sort(), ["species:elf", "static"]);
  });

  it("rejects an unknown species and an unknown species trait", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18 });
    person.species_slug = "martian";
    assert.ok(sim.validatePersonState(person, catalog).errors.some((item) => /未知種族/.test(item.message)));

    const species = { id: "probe", name: "試探族", grants_traits: ["nope"] };
    const broken = {
      ...catalog,
      species: [species],
      docs: { ...catalog.docs, species: { ...catalog.docs.species, species: [species] } },
    };
    assert.ok(sim.validateCatalog(broken).errors.some((item) => /未知特質/.test(item.message)));
  });

  it("rejects an unknown faction trait", () => {
    const faction = { id: "probe", name: "試探派", grants_traits: ["nope"] };
    const broken = {
      ...catalog,
      factions: [...catalog.factions, faction],
      docs: { ...catalog.docs, factions: { ...catalog.docs.factions, factions: [...catalog.docs.factions.factions, faction] } },
    };
    assert.ok(sim.validateCatalog(broken).errors.some((item) => /未知特質/.test(item.message)));
  });

  it("gates inherited traits with grant conditions", () => {
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero" });
    person.static_traits = [];
    person.dynamic_traits = [];
    const species = {
      id: "probe",
      name: "試探族",
      grants_traits: ["brave", "loyal"],
      grant_conditions: {
        brave: { field: "age", op: "gte", expected: 20 },
        loyal: { field: "gender", op: "eq", expected: "female" },
      },
    };
    person.species_slug = species.id;
    const local = { ...catalog, speciesById: new Map([[species.id, species]]) };
    let traits = sim.effectiveTraits(person, local);
    assert.equal(traits.some((item) => item.id === "brave"), false);
    assert.equal(traits.some((item) => item.id === "loyal"), false, "gender 不是 story-sim 的 fact");
    person.age = 20;
    traits = sim.effectiveTraits(person, local);
    assert.ok(traits.find((item) => item.id === "brave").from.includes("species:probe"));
  });

  it("rejects malformed grant conditions", () => {
    const base = { id: "probe", name: "試探族", grants_traits: ["brave"] };
    const cases = [
      [{ ...base, grant_conditions: { loyal: { field: "age", op: "gte", expected: 20 } } }, /必須在 grants_traits/],
      [{ ...base, grant_conditions: { brave: { field: "skill:nope", op: "gte", expected: 1 } } }, /不存在的技能/],
      [{ ...base, grant_conditions: { brave: { field: "bogus", op: "eq", expected: 1 } } }, /未知 fact/],
    ];
    for (const [species, re] of cases) {
      const broken = {
        ...catalog,
        species: [species],
        docs: { ...catalog.docs, species: { ...catalog.docs.species, species: [species] } },
      };
      assert.ok(sim.validateCatalog(broken).errors.some((item) => re.test(item.message)), String(re));
    }
  });

  it("checks a generic event condition against a personal state", () => {
    const event = {
      id: "evt-probe",
      name: "試探",
      weight: 1,
      options: [{ id: "go", name: "去" }],
      conditions: { expr: { field: "age", op: "gt", expected: 20 } },
    };
    const local = { ...catalog, eventById: new Map([...catalog.eventById, [event.id, event]]) };
    const person = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero" });
    person.history = [{ chapter: 1, event_slug: event.id, option_slug: "go" }];
    assert.ok(sim.validatePersonState(person, local).errors.some((item) => /條件不成立/.test(item.message)));
    person.age = 21;
    assert.deepEqual(sim.validatePersonState(person, local).errors, []);

    const errors = [];
    sim.validateConditions({ expr: { field: "skill:nope", op: "gte", expected: 1 } }, catalog, "probe", errors);
    assert.ok(errors.some((item) => /不存在的技能/.test(item.message)));
  });
});

describe("story-sim relation intimacy", () => {
  it("accepts an adult relation intimacy with axes and layers", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    const axis = catalog.intimacyAxisIds.values().next().value;
    npc.relations = [{
      target_character_id: "1111111111111111",
      attitude: 40,
      kind: "romance",
      intimacy: { intimacy_profile_slug: catalog.intimacy[0].id, level: 40, axes: { [axis]: 5 }, layers: { core: axis }, since_chapter: 0 },
    }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);
  });

  it("rejects an unknown axis", () => {
    const adult = sim.generateNpc(catalog, { seed: 7, age: 18 });
    adult.relations = [{ target_character_id: "1111111111111111", attitude: 10, intimacy: { intimacy_profile_slug: catalog.intimacy[0].id, axes: { nope: 5 } } }];
    assert.ok(sim.validatePersonState(adult, catalog).errors.some((item) => /未知軸向/.test(item.message)));
  });
});

describe("story-sim reconcile", () => {
  const trait = { kind: "place", target_id: placeId("academy-courtyard") };
  const block = (value) => "```changes\n" + JSON.stringify(value) + "\n```\n";

  function makeBook({ person, records }) {
    const root = mkdtempSync(join(tmpdir(), "story-sim-reconcile-"));
    const personal = join(root, "tracking", "personal");
    const recordDir = join(root, "tracking", "records");
    mkdirSync(personal, { recursive: true });
    mkdirSync(recordDir, { recursive: true });
    if (person) writeFileSync(join(personal, person.character_id + ".json"), JSON.stringify(person, null, 2));
    for (const [name, text] of Object.entries(records || {})) writeFileSync(join(recordDir, name), text);
    return root;
  }

  function hero(traits) {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
    npc.dynamic_traits = traits;
    return npc;
  }

  const change = { character_id: HERO_ID, state_action: "add", entry: trait };

  it("reports no drift when a record replays onto the stored state", () => {
    const book = makeBook({ person: hero([trait]), records: { "ch-001.md": block({ changes: [change] }) } });
    try {
      const result = sim.reconcileBook(book, catalog);
      assert.deepEqual(result.people, []);
      assert.equal(result.changes, 1);
      assert.equal(result.ok, true);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("reports drift when the stored state disagrees with the record", () => {
    const book = makeBook({ person: hero([]), records: { "ch-001.md": block({ changes: [change] }) } });
    try {
      const result = sim.reconcileBook(book, catalog);
      assert.equal(result.ok, false);
      assert.equal(result.people.length, 1);
      assert.equal(result.people[0].character, "hero");
      assert.equal(result.people[0].drift[0].field, "dynamic_traits.place:" + placeId("academy-courtyard"));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("takes the chapter from the record name when a change omits it", () => {
    const book = makeBook({
      person: hero([]),
      records: {
        "ch-003.md": block({ changes: [change] }),
        "ch-001.md": block({ chapter: 1, changes: [{ ...change, state_action: "remove" }] }),
      },
    });
    try {
      const result = sim.reconcileBook(book, catalog);
      // Chapter 1 removes nothing (warning), chapter 3 adds the trait.
      assert.equal(result.changes, 2);
      assert.equal(result.people.length, 1);
      assert.ok(result.warnings.some((line) => line.includes("第1章")));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("skips records without a changes block or with invalid JSON", () => {
    const book = makeBook({
      person: hero([]),
      records: {
        "ch-001.md": "# 第1章 · 開場\n\n沒有區塊。\n",
        "ch-002.md": "```changes\n{ not json\n```\n",
      },
    });
    try {
      const result = sim.reconcileBook(book, catalog);
      assert.equal(result.changes, 0);
      assert.deepEqual(result.skipped.map((item) => item.record), ["ch-001.md", "ch-002.md"]);
      assert.equal(result.ok, true);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("rejects a change for an unknown character", () => {
    const book = makeBook({
      person: hero([]),
      records: { "ch-001.md": block({ changes: [{ ...change, character_id: "9999999999999999" }] }) },
    });
    try {
      assert.throws(() => sim.reconcileBook(book, catalog), /未知角色：9999999999999999/);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("exits 0 on drift by default and 1 with --strict", () => {
    const book = makeBook({ person: hero([]), records: { "ch-001.md": block({ changes: [change] }) } });
    try {
      const normal = runSim(["reconcile", "--book", book, "--json"], book);
      assert.equal(normal.status, 0, normal.stderr);
      assert.equal(JSON.parse(normal.stdout).ok, false);
      const strict = runSim(["reconcile", "--book", book, "--strict"], book);
      assert.equal(strict.status, 1);
      assert.ok(strict.stdout.includes("DRIFT"));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});

describe("story-sim fetish trait", () => {
  it("accepts an intensity and rejects a bad one or a duplicate", () => {
    const npc = sim.generateNpc(catalog, { seed: 7, age: 18 });
    npc.dynamic_traits = [{ kind: "fetish", target_slug: "bondage", intensity: 40, since_chapter: 3 }];
    assert.deepEqual(sim.validatePersonState(npc, catalog).errors, []);

    npc.dynamic_traits = [{ kind: "fetish", target_slug: "bondage", intensity: 140 }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /intensity/.test(item.message)));

    npc.dynamic_traits = [{ kind: "fetish", target_slug: "not-a-term", intensity: 20 }];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => /未知成人術語/.test(item.message)));

    npc.dynamic_traits = [
      { kind: "fetish", target_slug: "bondage", intensity: 40 },
      { kind: "fetish", target_slug: "bondage", intensity: 50 },
    ];
    assert.ok(sim.validatePersonState(npc, catalog).errors.some((item) => item.code === "duplicate"));
  });

  it("reports a fetish drift during reconcile", () => {
    const book = mkdtempSync(join(tmpdir(), "story-sim-fetish-"));
    try {
      const personal = join(book, "tracking", "personal");
      const records = join(book, "tracking", "records");
      mkdirSync(personal, { recursive: true });
      mkdirSync(records, { recursive: true });
      const npc = sim.generateNpc(catalog, { seed: 7, age: 18, slug: "hero", name: "主角" });
      npc.dynamic_traits = [];
      writeFileSync(join(personal, npc.character_id + ".json"), JSON.stringify(npc));
      writeFileSync(join(records, "ch-001.md"), "```changes\n" + JSON.stringify({
        changes: [{ character_id: HERO_ID, state_action: "add", entry: { kind: "fetish", target_slug: "bondage", intensity: 40 } }],
      }) + "\n```\n");
      const result = sim.reconcileBook(book, catalog);
      assert.equal(result.ok, false);
      assert.equal(result.people[0].drift[0].field, "dynamic_traits.fetish:bondage");
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});
