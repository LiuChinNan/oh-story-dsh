import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The intimacy module on a complete small book: the R-18 vocabulary with hard
 * edges. The single adult gate is the book-level premise declaration
 * (`adult_profile`, made of the intimacy module's Adult.Gate); profiles and axes
 * live in the story-sim overlay; the plan layer appears only as
 * `Sequence.Scene.intimate_plan`; the record layer's fields must never appear in
 * a plan. Every assertion binds to `oh-story/module/intimacy/v1`. Per the
 * producer's ruling there is no second gate, no scene-level age check and no
 * warning anywhere downstream — the test asserts that absence.
 */
import { assertBaseBook, readJson, schemas, validate } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const refs = jsonSchema.loadSchemaDirectory(SHARED);
refs["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
const intimacy = refs["oh-story/module/intimacy/v1"];
const intimacyFragment = (name) => {
  assert.ok(intimacy.$defs[name], `intimacy 模組必須有 ${name}`);
  return intimacy.$defs[name];
};
const validateIntimacy = (name, value) => jsonSchema.validate(intimacyFragment(name), value, intimacy, "$", refs);

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-intimacy");

const walkJson = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walkJson(p, out);
    else if (entry.name.endsWith(".json")) out.push(p);
  }
  return out;
};
const walkAll = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walkAll(p, out);
    else out.push(p);
  }
  return out;
};

const cards = () =>
  readdirSync(join(FIXTURE, "settings/characters"))
    .filter((n) => n.endsWith(".json"))
    .map((n) => readJson(FIXTURE, "settings/characters", n));
const profileDoc = () => readJson(FIXTURE, ".story/story-sim", "intimacy-profiles.json");
const planScenes = () => readJson(FIXTURE, "outline", "sequence-001.json").scenes.filter((s) => s.intimate_plan !== undefined);

describe("intimacy fixture: one book-level gate, a plan layer, a separate record layer", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("declares the adult gate exactly once, at book level", () => {
    const premise = readJson(FIXTURE, "settings/premise.json");
    assert.deepEqual(validate(schemas.premise, premise), [], "premise 要通過自己的 kind 文件");
    assert.equal(premise.sections.adult_profile.adult_only, true, "書級 adult_profile 是唯一的 gate");
    assert.equal(premise.sections.adult_profile.adult_only, true);
    assert.ok(premise.sections.adult_profile.min_age === undefined || premise.sections.adult_profile.min_age === 18, "min_age 只能是契約的 18 或不寫");
    const carriers = walkJson(FIXTURE).filter((p) => {
      const text = readFileSync(p, "utf8");
      return /"adult_only"|"adult_profile"|"adult_gate"|"age_check"/u.test(text);
    });
    assert.deepEqual(
      carriers.map((p) => p.slice(FIXTURE.length + 1)),
      ["settings/premise.json"],
      "成人 gate 只在書級宣告一次（2026-12-18 製作人裁定）"
    );
    for (const scene of readJson(FIXTURE, "outline", "sequence-001.json").scenes) {
      assert.equal(scene.adult_gate, undefined, "場景層不再設第二個 gate");
      assert.equal(scene.age_check, undefined, "場景層不做年齡檢查");
      assert.equal(scene.warnings, undefined, "場景層不產生成人警告");
    }
    for (const file of walkAll(join(FIXTURE, "chapters"))) {
      assert.doesNotMatch(readFileSync(file, "utf8"), /年滿十八|adult only|18\+/iu, "正文不再重複宣告成年門檻");
    }
  });

  it("keeps the profile catalog with four axes and resolvable desires", () => {
    const doc = profileDoc();
    assert.deepEqual(validateIntimacy("Catalog.IntimacyDocument", doc), [], "親密目錄要满足信封契約；成人門檻只在書級");
    const axes = doc.axes;
    assert.deepEqual(axes.map((a) => a.id).sort(), ["exchange", "performance", "sensory", "taboo"], "四軸是契約固定數");
    for (const axis of axes) assert.deepEqual(validateIntimacy("Intimacy.Axis", axis), [], axis.id);
    const axisIds = new Set(axes.map((a) => a.id));
    assert.equal(axisIds.size, 4);
    const desireIds = new Set(
      JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-long-write/references/data/story-sim/desires.json"), "utf8")).desires.map((d) => d.id)
    );
    for (const profile of doc.profiles) {
      assert.deepEqual(validateIntimacy("Intimacy.Profile", profile), [], profile.id);
      assert.ok(profile.desires.length >= 1, `${profile.id} 要有欲望`);
      for (const slug of profile.desires) assert.ok(desireIds.has(slug), `${profile.id}.desires.${slug} 必須在欲望目錄`);
    }
    assert.equal(doc.profiles.length, 2);
    // 只描述心理傾向的片段不接受行為欄位
    assert.ok(validateIntimacy("Intimacy.Axis", { id: "x", name: "x", description: "x", acts: ["hold"] }).length > 0, "軸向不描述行為");
  });

  it("points every sexual section at a profile, read at age 18 or above", () => {
    const withSex = cards().filter((doc) => doc.sections.sexual);
    assert.equal(withSex.length, 5, "五張成年角色卡帶性設定");
    const profileIds = new Set(profileDoc().profiles.map((p) => p.id));
    for (const doc of withSex) {
      assert.ok(doc.sections.identity.age >= 18, `${doc.id}: 以 age 讀取成年門檻`);
      assert.deepEqual(validateIntimacy("Intimacy.Layers", doc.sections.sexual.layers ?? {}), []);
      if (doc.sections.sexual.intimacy_profile_slug !== undefined) {
        assert.ok(profileIds.has(doc.sections.sexual.intimacy_profile_slug), `${doc.id} 的 profile 必須在目錄裡`);
      }
      for (const cue of doc.sections.sexual.cues ?? []) {
        assert.ok(["excitation", "inhibition"].includes(cue.kind), `${doc.id} 的線索要標明勾起或退縮`);
      }
    }
    assert.ok(
      withSex.filter((d) => d.sections.sexual.intimacy_profile_slug !== undefined).length >= 3,
      "至少三張卡指向可重用的 profile"
    );
  });

  it("keeps the plan layer in the sequence and never in the record shape", () => {
    const scenes = planScenes();
    assert.equal(scenes.length, 2, "兩拍有成人向計畫");
    for (const scene of scenes) {
      assert.deepEqual(validateIntimacy("Intimacy.Plan", scene.intimate_plan), [], `第${scene.chapter}章的計畫`);
      assert.ok(scene.chapter === 12 || scene.chapter === 13, "計畫只落在保留範圍内的兩拍");
    }
    const planFields = new Set(Object.keys(intimacy.$defs["Intimacy.PlanCore"].properties));
    const recordFields = new Set(Object.keys(intimacy.$defs["Intimacy.Record"].properties));
    assert.deepEqual([...planFields].filter((f) => recordFields.has(f)), [], "計畫層與記錄層的欄位不重疊");
    for (const field of ["consent", "warnings", "orgasm", "aftercare", "narrative_function", "direction"]) {
      assert.ok(recordFields.has(field), `記錄層要有 ${field}`);
      assert.ok(!planFields.has(field), `計畫層不得有 ${field}`);
    }
    // 記錄層自己可驗證，但放進計畫層就會被拒
    const record = { consent: { model: "環境擺位下的默示同意", evidence: "第 13 章的洗髮椅" }, warnings: ["explicit_sexual_content"], orgasm: { count: 1, character_ids: ["d14a0345d6a41c15"], aftermath: "把吹風機的線收好" }, aftercare: "下一段先問要不要喝水", narrative_function: "權力換手", direction: "由提出條件的一方主導" };
    assert.deepEqual(validateIntimacy("Intimacy.Record", record), [], "記錄層通過自己的契約");
    assert.ok(validateIntimacy("Intimacy.Plan", record).length > 0, "同一組欄位放進計畫層必須被拒");
    assert.ok(validateIntimacy("Intimacy.Consent", { evidence: "只有結果，沒有根據" }).length > 0, "同意要寫出模型");
    const layers = { core: "sensory", contrast: "performance", hidden: "taboo" };
    assert.deepEqual(validateIntimacy("Intimacy.Layers", layers), [], "三層個性指向軸向 id");
    assert.ok(validateIntimacy("Intimacy.Layers", { core: "sensory", contrast: "sensory" }).length === 0, "三層可同軸，由作者决定");
  });

  it("counts the intimacy surface so a thinner fixture fails", () => {
    assert.equal(cards().filter((d) => d.sections.sexual).length, 5);
    assert.equal(profileDoc().profiles.length, 2);
    assert.equal(profileDoc().axes.length, 4);
    assert.equal(planScenes().length, 2);
    const norms = readJson(FIXTURE, "settings/world", "校園場域.json").sections.norms.filter((n) => n.maturity === "adult");
    assert.equal(norms.length, 2, "場所常規是常規，不是第二個 gate");
    for (const norm of norms) assert.ok(norm.enforced_by, "常規要有執行者，而不是只寫禁止");
  });
});
