import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The simulation module on a complete small book: the CK3-shaped vocabulary —
 * traits, skills with level ladders, events with options, decisions, desires and
 * scales — plus the personal states that read them. Assertions bind to
 * `oh-story/module/simulation/v1`; the projection itself is exercised through the
 * repo's own tools (story-sim.js validate / check-state / effective), so a
 * catalog that no longer lines up with the states fails here instead of silently
 * drifting.
 */
import { assertBaseBook, readJson } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const { spawnSync } = require("node:child_process");
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const refs = jsonSchema.loadSchemaDirectory(SHARED);
refs["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
const sim = refs["oh-story/module/simulation/v1"];
const simFragment = (name) => {
  assert.ok(sim.$defs[name], `simulation 模組必須有 ${name}`);
  return sim.$defs[name];
};
const validateSim = (name, value) => jsonSchema.validate(simFragment(name), value, sim, "$", refs);

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-simulation");
const CAT = join(FIXTURE, ".story/story-sim");
const PERSONAL = join(FIXTURE, "tracking/personal");
const SIM_JS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js");
const DEFAULT_TRAITS = new Set(JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-long-write/references/data/story-sim/traits.json"), "utf8")).traits.map((t) => t.id));

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-sim-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const catalog = (dir, name) => JSON.parse(readFileSync(join(dir, ".story/story-sim", name), "utf8"));
function runSim(args, cwd) {
  return spawnSync(process.execPath, [SIM_JS, ...args], { encoding: "utf8", cwd });
}

describe("simulation fixture: traits, skills, events and the states that read them", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("keeps every simulation catalog inside its own simulation-module document", () => {
    const cases = [
      ["traits.json", "Catalog.TraitsDocument", "traits"],
      ["skills.json", "Catalog.SkillsDocument", "skills"],
      ["events.json", "Catalog.EventsDocument", "events"],
      ["decisions.json", "Catalog.DecisionsDocument", "decisions"],
      ["desires.json", "Catalog.DesiresDocument", "desires"],
      ["scales.json", "Catalog.ScalesDocument", "scales"],
    ];
    for (const [file, fragment, listKey] of cases) {
      const doc = catalog(FIXTURE, file);
      assert.deepEqual(validateSim(fragment, doc), [], file);
      assert.ok(doc[listKey].length > 0, file);
    }
    assert.equal(refs["oh-story/module/registry/v1"].$defs["Trait"], undefined, "Trait 的形狀在 simulation，不在 registry");
  });

  it("keeps traits paired, skill ladders contiguous and events schedulable", () => {
    const traits = catalog(FIXTURE, "traits.json").traits;
    assert.equal(traits.length, 4);
    const byId = new Map(traits.map((t) => [t.id, t]));
    for (const trait of traits) {
      assert.deepEqual(validateSim("Trait", trait), [], trait.id);
      assert.ok(trait.group.length > 0, `${trait.id}.group`);
      if (trait.opposite !== undefined) {
        assert.ok(byId.has(trait.opposite), `${trait.id}.opposite 必須是同一份目錄裡的原質`);
        assert.equal(byId.get(trait.opposite).opposite, trait.id, "相反特質必須互指");
      }
    }
    const skills = catalog(FIXTURE, "skills.json").skills;
    assert.equal(skills.length, 2);
    for (const skill of skills) {
      assert.deepEqual(validateSim("Skill", skill), [], skill.id);
      assert.ok(["social", "combat", "knowledge", "survival"].includes(skill.group), `${skill.id}.group`);
      assert.deepEqual(skill.levels.map((l) => l.level), skill.levels.map((_, i) => i + 1), `${skill.id} 的等級必須從 1 連續`);
      for (const level of skill.levels) {
        assert.deepEqual(validateSim("Skill.Level", level), [], `${skill.id}@${level.level}`);
        assert.ok(level.effect.length > 4, `${skill.id}@${level.level}.effect 要寫出這一級能做什麼`);
      }
    }
    const events = catalog(FIXTURE, "events.json").events;
    assert.equal(events.length, 2);
    let withConditions = 0;
    for (const event of events) {
      assert.deepEqual(validateSim("Sim.Event", event), [], event.id);
      assert.ok(event.weight >= 1, `${event.id}.weight 至少 1`);
      assert.ok(event.chapter_min >= 9 && event.chapter_min <= 13, `${event.id}.chapter_min 要落在保留範圍`);
      const optionIds = event.options.map((o) => o.id);
      assert.equal(new Set(optionIds).size, optionIds.length, `${event.id} 的選項 id 不可重複`);
      for (const option of event.options) assert.deepEqual(validateSim("Sim.EventOption", option), [], `${event.id}/${option.id}`);
      if (event.conditions !== undefined) withConditions += 1;
    }
    assert.equal(withConditions, 2, "兩條事件都要有可評估的條件，不是只靠權重");
    const decisions = catalog(FIXTURE, "decisions.json").decisions;
    assert.equal(decisions.length, 1);
    for (const decision of decisions) {
      assert.deepEqual(validateSim("Decision", decision), [], decision.id);
      assert.ok(decision.cooldown >= 0, `${decision.id}.cooldown`);
      assert.deepEqual(Object.keys(decision.cost), ["chapter"], "成本只開 chapter");
      assert.ok(decision.requirements !== undefined, `${decision.id} 要有門檻`);
    }
    const desires = catalog(FIXTURE, "desires.json").desires;
    assert.equal(desires.length, 2);
    const traitIds = new Set([...DEFAULT_TRAITS, ...traits.map((t) => t.id)]);
    const eventTags = new Set(events.flatMap((e) => e.tags));
    for (const desire of desires) {
      assert.deepEqual(validateSim("Desire", desire), [], desire.id);
      for (const slug of desire.related_traits) assert.ok(traitIds.has(slug), `${desire.id}.related_traits.${slug}`);
      for (const tag of desire.event_tags) assert.ok(eventTags.has(tag), `${desire.id}.event_tags.${tag}`);
    }
    for (const scale of catalog(FIXTURE, "scales.json").scales) {
      assert.deepEqual(validateSim("Scale", scale), [], scale.id);
      assert.ok(scale.values.length >= 3, `${scale.id} 要有可移動的階梯`);
    }
  });

  it("projects the states through the repo's own tools", () => {
    const files = readdirSync(PERSONAL).filter((n) => n.endsWith(".json"));
    assert.equal(files.length, 3);
    const checked = runSim(["check-state", PERSONAL, "--json"]);
    assert.equal(checked.status, 0);
    assert.equal(JSON.parse(checked.stdout).errors.length, 0);
    const effective = runSim(["effective", "--states", PERSONAL]);
    assert.equal(effective.status, 0, effective.stderr);
    for (const name of ["淺倉悠真", "白山実咲", "霧崎千夏"]) assert.ok(effective.stdout.includes(name), `${name} 要出現在投影裡`);
    for (const trait of ["勤勉", "耐心", "沉穩"]) assert.ok(effective.stdout.includes(trait), `${trait} 要從目錄解析成顯示名`);
    const reconcile = runSim(["reconcile", "--book", FIXTURE, "--json"]);
    assert.equal(JSON.parse(reconcile.stdout).ok, true, reconcile.stdout);
  });

  it("still fails when a state or a catalog stops matching", () => {
    const dir = copyFixture();
    const target = join(dir, "tracking/personal", "d14a0345d6a41c15.json");
    const state = JSON.parse(readFileSync(target, "utf8"));
    state.static_traits.push({ trait_slug: "not-a-trait" });
    writeFileSync(target, `${JSON.stringify(state, null, 2)}\n`);
    const broken = runSim(["check-state", join(dir, "tracking/personal"), "--json"]);
    assert.notEqual(broken.status, 0);
    assert.match(broken.stdout + broken.stderr, /not-a-trait/u);
    const dir2 = copyFixture();
    const path = join(dir2, ".story/story-sim/events.json");
    const events = readJson(dir2, ".story/story-sim", "events.json");
    events.events[0].weight = 0;
    events.events[1].options[0].id = events.events[1].options[0].id;
    writeFileSync(path, `${JSON.stringify(events, null, 2)}\n`);
    const bad = runSim(["validate", "--book", dir2]);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stdout + bad.stderr, /weight/u);
  });

  it("counts the simulation surface so a thinner catalog fails", () => {
    assert.deepEqual(readdirSync(CAT).sort(), ["decisions.json", "desires.json", "events.json", "factions.json", "scales.json", "skills.json", "traits.json"]);
    assert.equal(catalog(FIXTURE, "traits.json").traits.length, 4);
    assert.deepEqual(catalog(FIXTURE, "skills.json").skills.map((s) => s.levels.length), [3, 1]);
    assert.equal(catalog(FIXTURE, "events.json").events.length, 2);
    assert.equal(catalog(FIXTURE, "decisions.json").decisions.length, 1);
    assert.equal(catalog(FIXTURE, "desires.json").desires.length, 2);
    assert.equal(catalog(FIXTURE, "scales.json").scales.length, 2);
    assert.equal(readdirSync(PERSONAL).length, 3);
    const states = readdirSync(PERSONAL).map((n) => readJson(PERSONAL, n));
    assert.equal(states.reduce((n, s) => n + s.static_traits.length, 0), 4, "四條靜態特質要能被投影出来");
  });

  it("types the event option effects as Effects, owned by the rules module", () => {
    const rules = refs["oh-story/module/rules/v1"];
    for (const event of catalog(FIXTURE, "events.json").events) {
      for (const option of event.options) {
        assert.deepEqual(jsonSchema.validate(rules.$defs.Effects, option.effects, rules, "$", refs), [], `${event.id}/${option.id}.effects`);
      }
    }
  });
});

/**
 * The trigger-record flow, ported from the deleted antqueen-simulation slice and its
 * story-sim-trigger-records tests: plan apply writes a frozen log only for slots that
 * carry a point, and the log is idempotent. A second effect-only event is appended to
 * the temp copy (never to the fixture) to prove an unpinned slot still lands effects
 * without writing a record.
 */
const recordSchema = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/trigger-record.schema.json"), "utf8")
);

function withTriggerBook(run) {
  // macOS 的 tmpdir 是符號連結：解析真實路徑，plan 檔才落在 CLI 認可的工作目錄內。
  const book = realpathSync(mkdtempSync(join(tmpdir(), "antqueen-sub-sim-")));
  try {
    cpSync(FIXTURE, book, { recursive: true });
    // 第二個帶效果的事件：只給無 point 的格子用，證明無 point 的格子不產生記錄。
    const eventsFile = join(book, ".story", "story-sim", "events.json");
    const events = JSON.parse(readFileSync(eventsFile, "utf8"));
    events.events.push({
      id: "hallway-word",
      name: "走廊遞話",
      tags: ["school"],
      weight: 1,
      options: [{ id: "say", name: "說出", effects: { stress: -5 }, outcome: "他把那句話說了出來。" }],
    });
    writeFileSync(eventsFile, `${JSON.stringify(events, null, 2)}\n`, "utf8");
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const logFile = (book) => join(book, "tracking", "records", "ch-001.triggers.json");

function planToSlotOnePoint(book) {
  const planFile = join(book, "plan.json");
  const init = runSim(["plan", "init", "--out", planFile, "--seed", "7"], book);
  assert.equal(init.status, 0, init.stderr);
  const statesDir = join(book, "tracking", "personal");
  const edit1 = runSim(
    ["plan", "edit", "--file", planFile, "--slot", "1", "--event", "form-audit", "--chapter", "1", "--month", "9",
      "--cast", "asakura-yuma", "--point", "beat:B1"],
    book
  );
  assert.equal(edit1.status, 0, edit1.stderr);
  const edit2 = runSim(
    ["plan", "edit", "--file", planFile, "--slot", "2", "--event", "hallway-word", "--chapter", "1", "--month", "9",
      "--cast", "asakura-yuma"],
    book
  );
  assert.equal(edit2.status, 0, edit2.stderr);
  return { planFile, statesDir };
}

describe("plan apply writes trigger records on this book", () => {
  it("dry-run 不寫日誌；正式套用只為附 point 的格子寫一條記錄，重跑冪等", () => withTriggerBook((book) => {
    const { planFile, statesDir } = planToSlotOnePoint(book);
    const applyArgs = ["plan", "apply", "--file", planFile, "--states", statesDir];

    const dry = runSim([...applyArgs, "--dry-run"], book);
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok(!existsSync(logFile(book)), "dry-run 不該寫觸發日誌");

    const applied = runSim(applyArgs, book);
    assert.equal(applied.status, 0, applied.stdout + applied.stderr);

    const envelope = JSON.parse(readFileSync(logFile(book), "utf8"));
    assert.equal(envelope.kind, "trigger-log");
    assert.equal(envelope.chapter, 1);
    assert.equal(envelope.records.length, 1);
    const [record] = envelope.records;
    assert.equal(record.ordinal, 1);
    assert.equal(record.event_slug, "form-audit");
    assert.deepEqual(record.point, { where: "beat", id: "B1" });
    assert.deepEqual(record.cast_slugs, ["asakura-yuma"]);
    assert.equal(record.seed, 7);
    assert.ok(record.resolved.length > 0);
    for (const row of record.resolved) {
      assert.ok(row.path.startsWith("characters.asakura-yuma."), row.path);
    }
    const skillRow = record.resolved.find((row) => row.path === "characters.asakura-yuma.dynamic_traits");
    assert.ok(skillRow, "skill:anchor 的效果必須以 dynamic_traits 條目落帳");
    assert.ok(!skillRow.before.some((row) => row.target_slug === "anchor"));
    assert.ok(skillRow.after.some((row) => row.kind === "skill" && row.target_slug === "anchor" && row.level === 1));
    // 記錄列要過 trigger-record schema。
    assert.deepEqual(jsonSchema.validate(recordSchema, record, recordSchema, "$", refs), []);

    const first = readFileSync(logFile(book), "utf8");
    const again = runSim(applyArgs, book);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(readFileSync(logFile(book), "utf8"), first, "沒有新格子時日誌必須一字不變（冪等，不重排序號）");
  }));

  it("無 point 的格子照樣套用效果，但不產生記錄；非法 --point 被擋下", () => withTriggerBook((book) => {
    const { planFile, statesDir } = planToSlotOnePoint(book);
    const applied = runSim(["plan", "apply", "--file", planFile, "--states", statesDir], book);
    assert.equal(applied.status, 0, applied.stdout + applied.stderr);
    // 兩個格子都套用了效果（無 point 的 slot2 也改了角色狀態）。
    // plan apply 以 character_id（x-tag）寫回真正的條目檔，不再另造 slug 檔。
    const person = JSON.parse(readFileSync(join(statesDir, "d14a0345d6a41c15.json"), "utf8"));
    assert.equal(person.stress, 40, "45 -5：無 point 格子的效果也落了盤");
    assert.ok(person.dynamic_traits.some((row) => row.kind === "skill" && row.target_slug === "anchor"), "附 point 格子的效果也落了盤");
    assert.ok(!existsSync(join(statesDir, "asakura-yuma.json")), "不得另造 slug 檔");
    const envelope = JSON.parse(readFileSync(logFile(book), "utf8"));
    assert.equal(envelope.records.length, 1);
    assert.equal(envelope.records[0].event_slug, "form-audit");

    const bad = runSim(["plan", "edit", "--file", planFile, "--slot", "3", "--event", "hallway-word", "--month", "10", "--point", "beat"], book);
    assert.notEqual(bad.status, 0);
    assert.match(bad.stdout + bad.stderr, /--point beat 需要寫成 beat:<id>/);
  }));
});
