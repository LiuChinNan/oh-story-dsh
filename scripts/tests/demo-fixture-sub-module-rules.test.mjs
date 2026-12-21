import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The rules module on a complete small book: the shared grammar of effects and
 * conditions that character history, event options and world conditions all use.
 * The fixture carries a catalog overlay whose options, decision requirements and
 * faction grant_conditions exercise every effect namespace, the recursive grant
 * condition tree (all/any/not over predicates) and the eight comparison ops.
 * Every assertion binds to `oh-story/module/rules/v1`; story-sim.js validate is
 * the repo's own semantic checker for the same files.
 */
import { assertBaseBook, readJson } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const { spawnSync } = require("node:child_process");
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const refs = jsonSchema.loadSchemaDirectory(SHARED);
refs["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
const rules = refs["oh-story/module/rules/v1"];
const rulesFragment = (name) => {
  assert.ok(rules.$defs[name], `rules 模組必須有 ${name}`);
  return rules.$defs[name];
};
const validateRules = (name, value) => jsonSchema.validate(rulesFragment(name), value, rules, "$", refs);

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-rules");
const CAT = join(FIXTURE, ".story/story-sim");
const SIM = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js");

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-rules-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const catalog = (dir, name) => JSON.parse(readFileSync(join(dir, ".story/story-sim", name), "utf8"));

function effectEntries(dir) {
  const found = [];
  for (const event of catalog(dir, "events.json").events) {
    for (const option of event.options) {
      if (option.effects !== undefined) found.push({ where: `events/${event.id}/${option.id}`, effects: option.effects });
    }
    if (event.conditions !== undefined) found.push({ where: `events/${event.id}.conditions`, conditions: event.conditions });
  }
  for (const decision of catalog(dir, "decisions.json").decisions) {
    found.push({ where: `decisions/${decision.id}.requirements`, conditions: decision.requirements });
    found.push({ where: `decisions/${decision.id}.effects`, effects: decision.effects });
  }
  for (const faction of catalog(dir, "factions.json").factions) {
    for (const [key, condition] of Object.entries(faction.grant_conditions ?? {})) {
      found.push({ where: `factions/${faction.id}.grant_conditions.${key}`, grant: condition });
    }
  }
  return found;
}

/** Recursive walk of the grant tree: all / any / not / predicate. */
function grantDepth(node) {
  if (!node || typeof node !== "object") return 0;
  if (node.all) return 1 + Math.max(...node.all.map(grantDepth));
  if (node.any) return 1 + Math.max(...node.any.map(grantDepth));
  if (node.not) return 1 + grantDepth(node.not);
  return 1;
}
function grantNodes(node, out = []) {
  if (!node || typeof node !== "object") return out;
  out.push(node);
  for (const child of node.all ?? []) grantNodes(child, out);
  for (const child of node.any ?? []) grantNodes(child, out);
  if (node.not) grantNodes(node.not, out);
  return out;
}

function simValidate(book) {
  return spawnSync(process.execPath, [SIM, "validate", "--book", book], { encoding: "utf8" });
}

describe("rules fixture: effects and conditions are one shared grammar", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("uses every effect namespace the grammar allows, and each value fits Effect.Value", () => {
    const entries = effectEntries(FIXTURE).filter((e) => e.effects);
    assert.equal(entries.length, 4, "三個事件選項與一個決策的效果");
    const namespaces = new Set();
    let plain = 0;
    let chanced = 0;
    let setOp = 0;
    let world = 0;
    for (const { where, effects } of entries) {
      assert.deepEqual(validateRules("Effects", effects), [], where);
      for (const [key, raw] of Object.entries(effects)) {
        namespaces.add(key.split(/[:.]/)[0]);
        assert.deepEqual(validateRules("Effect.Value", raw), [], `${where}.${key}`);
        if (typeof raw === "number") plain += 1;
        if (raw && typeof raw === "object" && raw.chance !== undefined) {
          chanced += 1;
          assert.ok(raw.chance >= 0 && raw.chance <= 100, `${where}.${key}.chance 是機率 0..100`);
          assert.deepEqual(validateRules("Effect.Chanced", raw), [], `${where}.${key}`);
          if (raw.min !== undefined) assert.ok(raw.min <= raw.max, `${where}.${key} 的隨機幅度 min<=max`);
        }
        if (raw && typeof raw === "object" && raw.op === "set") setOp += 1;
        if (key.startsWith("world:")) {
          world += 1;
          assert.deepEqual(validateRules("Effect.World", raw), [], `${where}.${key}`);
          if (typeof raw === "object") assert.ok(["add", "remove"].includes(raw.op), `${where}.${key}.op`);
        }
      }
    }
    assert.deepEqual([plain > 0, chanced, setOp, world], [true, 2, 1, 2], "整數、帶機率、set、世界觀四種值形状都要有");
    for (const ns of ["stress", "health", "ability", "trait", "skill", "relation", "faction", "event", "step", "world"]) {
      assert.ok(namespaces.has(ns), `效果鍵必須示範 ${ns}:`);
    }
  });

  it("nests grant conditions and uses every comparison operator", () => {
    const entries = effectEntries(FIXTURE).filter((e) => e.conditions || e.grant);
    assert.equal(entries.length, 4);
    const keys = new Set();
    const ops = new Set();
    let deepest = 0;
    for (const entry of entries) {
      if (entry.conditions) {
        assert.deepEqual(validateRules("Conditions", entry.conditions), [], entry.where);
        for (const key of Object.keys(entry.conditions)) keys.add(key);
        if (entry.conditions.expr) {
          deepest = Math.max(deepest, grantDepth(entry.conditions.expr));
          assert.deepEqual(validateRules("Condition.Grant", entry.conditions.expr), [], `${entry.where}.expr`);
        }
        for (const [field, value] of Object.entries(entry.conditions.state_min ?? entry.conditions.state_max ?? {})) {
          assert.deepEqual(validateRules("State.Targets", { [field]: value }), [], `${entry.where}.${field}`);
        }
      }
      if (entry.grant) {
        assert.deepEqual(validateRules("Condition.Grant", entry.grant), [], entry.where);
        deepest = Math.max(deepest, grantDepth(entry.grant));
      }
      for (const node of grantNodes(entry.conditions?.expr ?? entry.grant)) {
        if (node.field !== undefined) {
          assert.deepEqual(validateRules("Condition.Predicate", node), [], `${entry.where}#${node.field}`);
          ops.add(node.op);
          assert.ok(node.field.startsWith("trait:") || node.field.startsWith("skill:") || node.field.startsWith("faction-role:") || ["age", "health", "stress", "species"].includes(node.field), `fact 頭必須是文法認得的：${node.field}`);
        }
      }
    }
    assert.ok(deepest >= 3, `grant 樹至少三層，實測 ${deepest}`);
    assert.deepEqual(
      [...ops].sort(),
      ["eq", "exists", "gt", "gte", "in", "lt", "ne"],
      "七種比較運算都要出現（all/any/not 是結構，不是運算）"
    );
    for (const key of ["traits_all", "traits_any", "traits_none", "skills_min", "state_min", "state_max", "chapter_min", "age_min", "tracking", "expr"]) {
      assert.ok(keys.has(key), `條件鍵必須示範 ${key}`);
    }
  });

  it("refers only to catalog ids the tool can resolve, and still fails when broken", () => {
    const ok = simValidate(FIXTURE);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /result: 0 error\(s\), 0 warning\(s\)/u);
    const dir = copyFixture();
    const path = join(dir, ".story/story-sim/events.json");
    const doc = readJson(dir, ".story/story-sim", "events.json");
    doc.events[0].options[0].effects["step:not-a-scale"] = 1;
    doc.events[1].conditions.traits_all = ["not-a-trait"];
    doc.events[1].conditions.not_a_condition = 1;
    writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
    const broken = simValidate(dir);
    assert.notEqual(broken.status, 0);
    const text = broken.stdout + broken.stderr;
    assert.match(text, /未知尺度/u);
    assert.match(text, /traits_all 指向不存在的特質/u);
    assert.match(text, /未知條件/u);
  });

  it("refuses its own grammar mistakes at the schema level", () => {
    assert.ok(validateRules("Condition.Predicate", { field: "trait:calm", op: "between" }).length > 0, "運算子只有七種");
    assert.ok(validateRules("Condition.Predicate", { field: "trait:calm", op: "eq" }).length === 0, "eq 可以沒有 expected");
    assert.ok(validateRules("Condition.GrantAll", { all: [] }).length > 0, "空的全體條件不是條件");
    assert.ok(validateRules("Effect.Chanced", { chance: 101, min: 1, max: 2 }).length > 0, "機率不超過 100");
    assert.ok(validateRules("Effect.Chanced", { chance: 50, min: 5, max: 1 }).length === 0, "min>max 由工具擋，不由 schema 擋");
    assert.ok(validateRules("Effect.World", { op: "multiply", value: "x" }).length > 0, "世界觀效果只有 add/remove");
    assert.ok(validateRules("State.Targets", { stress: 120 }).length > 0, "狀態目標是 0..100");
    assert.ok(validateRules("Conditions", { skills_min: { observer: -1 } }).length > 0, "技能門檻不為負");
  });

  it("counts the grammar surface so a thinner fixture fails", () => {
    assert.deepEqual(readdirSync(CAT).sort(), ["decisions.json", "desires.json", "events.json", "factions.json", "scales.json", "skills.json", "traits.json"]);
    const events = catalog(FIXTURE, "events.json").events;
    assert.equal(events.length, 2);
    assert.equal(events.reduce((n, e) => n + e.options.length, 0), 3);
    assert.equal(catalog(FIXTURE, "decisions.json").decisions.length, 1);
    assert.equal(catalog(FIXTURE, "traits.json").traits.length, 4);
    const scales = catalog(FIXTURE, "scales.json").scales;
    assert.equal(scales.length, 2);
    for (const scale of scales) {
      assert.ok(scale.values.length >= 3, `${scale.id} 要有可移動的階梯`);
      assert.deepEqual(new Set(scale.values).size, scale.values.length, `${scale.id} 的尺度值不可重複`);
      assert.match(scale.target, /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/u);
    }
    const skills = catalog(FIXTURE, "skills.json").skills;
    assert.deepEqual(skills.map((s) => s.levels.length), [3, 1], "技能要有等級階梯");
    for (const skill of skills) {
      assert.deepEqual(skill.levels.map((l) => l.level), [...Array(skill.levels.length).keys()].map((i) => i + 1), "等級必須從 1 連續遞增");
    }
  });
});
