import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The social module on a complete small book: faction catalog entries with grant
 * conditions, x-tag titles in settings/titles and character title_ids; faction norms with an enforced_by
 * x-tag; a relationship-map document whose edges are referenced from the
 * character cards; and the Relation.Kind / Relation.Intimacy vocabulary inside
 * the personal states. Every assertion binds to `oh-story/module/social/v1`;
 * cross-references are resolved both by this test and by the repo's own tools
 * (story-sim.js validate / check-state, bible.js check), whose real output is
 * asserted, negatives only in a temp copy.
 */
import { assertBaseBook, readJson, validate } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const { spawnSync } = require("node:child_process");
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const refs = jsonSchema.loadSchemaDirectory(SHARED);
refs["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
const social = refs["oh-story/module/social/v1"];
const socialFragment = (name) => {
  assert.ok(social.$defs[name], `social 模組必須有 ${name}`);
  return social.$defs[name];
};
const validateSocial = (name, value) => jsonSchema.validate(socialFragment(name), value, social, "$", refs);
const character = refs["oh-story/module/character/v1"];
const dataOf = (file) =>
  JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", file), "utf8"));
const defaultCatalog = (file) =>
  JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-long-write/references/data/story-sim", file), "utf8"));

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-social");
const CAT = join(FIXTURE, ".story/story-sim");
const PERSONAL = join(FIXTURE, "tracking/personal");
const SIM_JS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js");
const BIBLE_JS = resolve("packages/knowledge/oh-story/skills/story-bible/scripts/bible.js");

const ASAKURA = "d14a0345d6a41c15";
const SHIRAYAMA = "4a230e02c58f020c";
const TSUKUBA = "61c21acd7dd22d3d";
const EDO_SAEKO = "25a02572d2f8f224";
const EDO_CLAN = "528b547c87d30c77";
const STUDENT_COUNCIL = "0a014b295abb0a05";
const BROADCAST_CLUB = "ea4a85da1a6f122e";
const MINATSU = "111526bb4fc393fa";

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-social-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

function runTool(script, args, cwd) {
  return spawnSync(process.execPath, [script, ...args], { encoding: "utf8", cwd });
}

const cards = (dir = FIXTURE) =>
  readdirSync(join(dir, "settings/characters"))
    .filter((n) => n.endsWith(".json"))
    .map((n) => readJson(dir, "settings/characters", n));
const factionDoc = (dir = FIXTURE) => readJson(dir, ".story/story-sim", "factions.json");
const titleDocs = (dir = FIXTURE) =>
  readdirSync(join(dir, "settings/titles")).filter((n) => n.endsWith(".json")).sort()
    .map((n) => readJson(dir, "settings/titles", n));
const settingsFactions = (dir = FIXTURE) =>
  ["broadcast-club.json", "student-council.json", "江戸氏一族.json"].map((n) => readJson(dir, "settings/factions", n));
const card = (name, dir = FIXTURE) => readJson(dir, "settings/characters", name);
const relMap = (dir = FIXTURE) => readJson(dir, "settings", "relationships.json");
const states = (dir = FIXTURE) =>
  ["d14a0345d6a41c15.json", "4a230e02c58f020c.json", "111526bb4fc393fa.json"].map((n) => readJson(dir, "tracking/personal", n));
const allConditionFields = (condition, out = []) => {
  if (condition.all) for (const row of condition.all) allConditionFields(row, out);
  else if (condition.any) for (const row of condition.any) allConditionFields(row, out);
  else if (condition.not) allConditionFields(condition.not, out);
  else if (typeof condition.field === "string") out.push(condition.field);
  return out;
};

describe("social fixture: faction catalog, norms, and a relationship map that both sides resolve", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("keeps the faction catalog and x-tag titles inside the social module fragment", () => {
    const doc = factionDoc();
    assert.deepEqual(validateSocial("Catalog.FactionsDocument", doc), [], "factions 目錄要符合 social 模組的目錄契約");
    assert.equal(doc.factions.length, 3);
    for (const faction of doc.factions) {
      assert.deepEqual(validateSocial("Faction", faction), [], faction.id);
      assert.equal(faction.titles, undefined, "派系不再內嵌 titles");
      assert.equal(faction.hierarchy, undefined, "派系不再內嵌 hierarchy");
    }
    const titles = titleDocs();
    assert.equal(titles.length, 7);
    const titleIds = titles.map((t) => t.id);
    assert.equal(new Set(titleIds).size, titleIds.length, "title x-tag 不可重複");
    for (const t of titles) {
      assert.deepEqual(validateSocial("Title.Document", t), [], t.slug);
      assert.deepEqual(validateSocial("Title", t.sections.title), [], t.slug);
      assert.equal(t.id, t.sections.title.id);
      assert.equal(t.slug, t.sections.title.slug);
      assert.ok(Number.isInteger(t.sections.title.tier) && t.sections.title.tier >= 1, `${t.slug}.tier`);
      assert.ok(["keigo", "plain"].includes(t.sections.title.default_register), `${t.slug}.default_register`);
    }
    const held = new Set(cards().flatMap((c) => c.sections.title_ids ?? []));
    for (const id of held) assert.ok(titleIds.includes(id), `角色卡持有的 title x-tag 必須存在：${id}`);
    assert.equal(held.size, 7, "七份 title 都有角色持有");
    // 授予條件只能掛在 grants_traits 上，條件裡的每個 fact 都要解析得到。
    const traitIds = new Set([...defaultCatalog("traits.json").traits.map((t) => t.id), ...readJson(CAT, "traits.json").traits.map((t) => t.id)]);
    const skillIds = new Set([...defaultCatalog("skills.json").skills.map((s) => s.id), ...readJson(CAT, "skills.json").skills.map((s) => s.id)]);
    for (const faction of doc.factions) {
      for (const [trait, condition] of Object.entries(faction.grant_conditions ?? {})) {
        assert.ok(faction.grants_traits.includes(trait), `${faction.id}.grant_conditions.${trait} 必須對應一個 grants_traits`);
        for (const field of allConditionFields(condition)) {
          const [kind, id] = field.split(":");
          if (kind === "trait") assert.ok(traitIds.has(id), `${faction.id} 條件引用未知特質：${field}`);
          if (kind === "skill") assert.ok(skillIds.has(id), `${faction.id} 條件引用未知技能：${field}`);
        }
      }
    }
    for (const t of titles) {
      for (const id of t.sections.title.grants_traits ?? []) assert.ok(traitIds.has(id), `${t.slug}.grants_traits`);
    }
    assert.equal(doc.factions.filter((f) => Object.keys(f.grant_conditions ?? {}).length > 0).length, 3, "三個派系都要有可評估的授予條件");
    // 目錄的 id 就是設定檔的 x-tag，不是另外配發的。
    assert.deepEqual(doc.factions.map((f) => f.id), [BROADCAST_CLUB, STUDENT_COUNCIL, EDO_CLAN]);
    for (const f of settingsFactions()) {
      assert.ok(doc.factions.some((c) => c.id === f.id), `設定派系 ${f.id} 必須在目錄裡`);
    }
    const validated = runTool(SIM_JS, ["validate", "--book", FIXTURE, "--json"]);
    assert.equal(validated.status, 0, validated.stdout + validated.stderr);
    assert.deepEqual(JSON.parse(validated.stdout).errors, [], "story-sim validate 必須接受這份目錄");
    const dir = copyFixture();
    const broken = titleDocs(dir)[0];
    broken.sections.title.grants_traits = ["not-a-trait"];
    writeFileSync(join(dir, "settings/titles", broken.slug + ".json"), JSON.stringify(broken, null, 2) + "\n");
    const bad = runTool(SIM_JS, ["validate", "--book", dir, "--json"]);
    assert.notEqual(bad.status, 0, "未知特質必須被自己的工具擋下");
    assert.match(bad.stdout, /not-a-trait/u);
  });

  it("gives the faction norms an enforcer, a cost and a declared scope", () => {
    const docs = settingsFactions();
    const factionIds = new Set(docs.map((d) => d.id));
    for (const doc of docs) {
      for (const norm of doc.sections.norms) {
        assert.deepEqual(validateSocial("Norm", norm), [], `${doc.id}/${norm.id}`);
      }
    }
    const enforced = docs.flatMap((d) => d.sections.norms.filter((n) => n.enforced_by !== undefined));
    assert.equal(enforced.length, 4, "四條新規範都要有執行者");
    for (const norm of enforced) {
      assert.ok(factionIds.has(norm.enforced_by), `${norm.id}.enforced_by 必須解析到派系的 x-tag：${norm.enforced_by}`);
      assert.equal(norm.scope, "faction", "新增規範一律宣告適用範圍");
      assert.ok(norm.cost.length > 0, `${norm.id} 要寫出違反的代價`);
    }
    const crossFaction = enforced.filter((n) => {
      const owner = docs.find((d) => d.sections.norms.includes(n));
      return n.enforced_by !== owner.id;
    });
    assert.equal(crossFaction.length, 1, "恰有一條由別個派系執行（經費規則由學生會執行）");
    const adultNorms = docs.flatMap((d) => d.sections.norms.filter((n) => n.maturity === "adult"));
    assert.equal(adultNorms.length, 1, "成人規範用 maturity 標出，不是第二個 gate");
    assert.ok(adultNorms[0].enforced_by, "成人規範也要有執行者");
    assert.deepEqual(docs.map((d) => d.sections.norms.length), [2, 3, 5], "來源規範逐字保留，新增四條");
  });

  it("keeps a relationship map whose edges the character cards actually reference", () => {
    const doc = relMap();
    const kindSchema = dataOf("relationship-map.schema.json");
    assert.deepEqual(jsonSchema.validate(kindSchema, doc, kindSchema, "$", refs), [], "relationship-map 要通過自己的 kind 文件");
    assert.deepEqual(validateSocial("Relation.Document", doc), [], "同一份文件也是 social 模組的 Relation.Document");
    assert.equal(doc.kind, "relationship-map");
    assert.equal(doc.id, "relationships", "singleton 的可讀 id，與 bible.js 遷移一致");
    const edges = doc.sections.edges;
    assert.equal(edges.length, 6);
    const edgeIds = edges.map((e) => e.id);
    assert.equal(new Set(edgeIds).size, edgeIds.length, "edge id 不可重複");
    for (const edge of edges) {
      assert.match(edge.id, /^rel-\d{4}$/u, edge.id);
      assert.deepEqual(validateSocial("Relation.Edge", edge), [], edge.id);
    }
    const kinds = new Set(edges.map((e) => e.kind));
    for (const kind of kinds) assert.ok(social.$defs["Relation.Kind"].enum.includes(kind), `未知關係種類：${kind}`);
    assert.ok(kinds.size >= 5, "至少示範五種關係種類");
    // 兩端都要解析到這本書的實體：角色卡或派系設定檔。
    const entityIds = new Set([...cards().map((c) => c.id), ...settingsFactions().map((f) => f.id)]);
    for (const edge of edges) {
      for (const end of [edge.from, edge.to]) {
        const [kind, id] = end.split(":");
        assert.ok(["character", "faction"].includes(kind), `${edge.id} 的端點kind：${end}`);
        assert.ok(entityIds.has(id), `${edge.id} 指向不存在的實體：${end}`);
      }
    }
    for (const node of doc.sections.nodes) assert.ok(entityIds.has(node.split(":")[1]), `nodes 指向不存在的實體：${node}`);
    // 角色卡指向 edge id，而且每一條邊至少被一端的卡片引用（bible check 的 relation-edge-missing 不許響）。
    const referenced = new Set();
    const perCard = {};
    for (const name of ["asakura-yuma.json", "kirisaki-minatsu.json", "tsukuba-homeroom-teacher.json", "edo-saeko.json"]) {
      const c = card(name);
      perCard[c.id] = new Set(c.sections.relations ?? []);
      for (const id of c.sections.relations ?? []) referenced.add(id);
    }
    assert.deepEqual(perCard[ASAKURA], new Set(["rel-0001", "rel-0002", "rel-0005"]));
    assert.deepEqual(perCard[MINATSU], new Set(["rel-0004"]));
    assert.deepEqual(perCard[TSUKUBA], new Set(["rel-0003"]));
    assert.deepEqual(perCard[EDO_SAEKO], new Set(["rel-0005", "rel-0006"]));
    assert.deepEqual([...referenced].sort(), edgeIds.slice().sort(), "卡片引用的 edge id 必須正是圖上的邊");
    for (const edge of edges) {
      const ends = new Set([edge.from, edge.to].map((end) => end.split(":")[1]));
      let byEndpoint = false;
      for (const [cardId, ids] of Object.entries(perCard)) {
        if (ends.has(cardId) && ids.has(edge.id)) byEndpoint = true;
      }
      assert.ok(byEndpoint, `${edge.id} 至少要被其中一端的角色卡引用`);
    }
    // 時間界限只在圖上描述：本副本推薦線裡，保證欄的邊從第 9 章的簽名成立。
    assert.equal(edges.find((e) => e.id === "rel-0002").since_chapter, 9, "推薦書保證欄的邊從第 9 章成立");
    assert.equal(edges.find((e) => e.id === "rel-0003").until_chapter, undefined, "仍生效的邊不填 until_chapter");
    // 派系 stance 與圖上的結盟邊是同一個立場，不是兩份事實。
    const club = settingsFactions().find((f) => f.id === BROADCAST_CLUB);
    const alliance = edges.find((e) => e.id === "rel-0004");
    assert.equal(club.sections.stance.toward, `character:${MINATSU}`);
    assert.equal(alliance.to, `character:${MINATSU}`);
    assert.equal(club.sections.stance.attitude, "ally");
    assert.deepEqual(validateSocial("Relation.Edge", { id: "rel-0007", from: `character:${ASAKURA}`, to: `faction:${BROADCAST_CLUB}`, kind: "not-a-kind" }).length > 0, true, "未知關係種類必須被拒");
  });

  it("carries Relation.Kind and Relation.Intimacy into the personal states, and the tool resolves both", () => {
    const list = states();
    assert.equal(list.length, 3);
    for (const state of list) {
      assert.deepEqual(jsonSchema.validate(character.$defs["Character.State"], state, character, "$", refs), [], state.character_slug);
      for (const relation of state.relations) {
        if (relation.kind !== undefined) assert.deepEqual(validateSocial("Relation.Kind", relation.kind), [], `${state.character_slug}.relations.kind`);
      }
    }
    const intimacyProfiles = readJson(CAT, "intimacy-profiles.json");
    const axisIds = new Set(intimacyProfiles.axes.map((a) => a.id));
    const profileIds = new Set(intimacyProfiles.profiles.map((p) => p.id));
    const withIntimacy = list.filter((s) => s.relations.some((r) => r.intimacy !== undefined));
    assert.equal(withIntimacy.length, 2, "兩段關係要帶出親密分層");
    for (const state of withIntimacy) {
      for (const relation of state.relations) {
        if (relation.intimacy === undefined) continue;
        assert.deepEqual(validateSocial("Relation.Intimacy", relation.intimacy), [], `${state.character_slug}.relations.intimacy`);
        assert.ok(profileIds.has(relation.intimacy.intimacy_profile_slug), "profile 必須在親密目錄裡");
        for (const axis of Object.keys(relation.intimacy.axes ?? {})) assert.ok(axisIds.has(axis), `未知軸向：${axis}`);
        for (const axis of Object.values(relation.intimacy.layers ?? {})) assert.ok(axisIds.has(axis), `未知軸向：${axis}`);
      }
    }
    // 契約自己會擋：超過 100 的親密值、超過 10 的軸向。
    assert.ok(validateSocial("Relation.Intimacy", { level: 101 }).length > 0, "level 上限 100");
    assert.ok(validateSocial("Relation.Intimacy", { axes: { sensory: 11 } }).length > 0, "軸向上限 10");
    // _repo 自己的工具_把這些引用解析掉：axes 與 profile 都要在疊加的目錄裡。
    const checked = runTool(SIM_JS, ["check-state", PERSONAL, "--book", FIXTURE, "--json"]);
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    assert.deepEqual(JSON.parse(checked.stdout).errors, [], "check-state 必須解析親密軸向與 profile");
    const dir = copyFixture();
    const state = readJson(dir, "tracking/personal", "d14a0345d6a41c15.json");
    state.relations[0].intimacy.axes.myth = 3;
    writeFileSync(join(dir, "tracking/personal", "d14a0345d6a41c15.json"), JSON.stringify(state, null, 2) + "\n");
    const bad = runTool(SIM_JS, ["check-state", join(dir, "tracking/personal"), "--book", dir, "--json"]);
    assert.notEqual(bad.status, 0, "未知軸向必須被 check-state 擋下");
    assert.match(bad.stdout, /未知軸向：myth/u);
  });

  it("runs bible.js check on the fixture and asserts its real output", () => {
    const run = runTool(BIBLE_JS, ["check", "--book", FIXTURE]);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    const lines = run.stdout.trim().split("\n");
    const byRule = {};
    for (const line of lines) {
      const rule = line.split(/\s+/u)[0];
      byRule[rule] = (byRule[rule] || 0) + 1;
    }
    // 底册的檔名是 slug、name 是顯示名，name-mismatch 是來源書既有狀態；
    // 這個 fixture 要證的是它自己新增的交叉引用都不報錯。
    assert.deepEqual(byRule, { "name-mismatch": 9 }, "唯一允許的發現就是底册既有的九筆 name-mismatch");
    assert.doesNotMatch(run.stdout, /relation-edge-missing|review-ledger|index-/u, "關係邊、Review 帳本與設定索引都不能被報缺");
    assert.ok(existsSync(join(FIXTURE, "settings/_index.json")), "設定索引由 bible.js index --apply 產生");
    const dir = copyFixture();
    rmSync(join(dir, "settings/relationships.json"));
    const broken = runTool(BIBLE_JS, ["check", "--book", dir]);
    assert.equal(broken.status, 1);
    assert.equal(broken.stdout.split("\n").filter((line) => line.startsWith("relation-edge-missing")).length, 7, "拆掉圖之後，卡片上的七個引用全部要被抓到");
    assert.match(broken.stdout, /rel-0001/u, "被點名的 edge id 要出現在報告裡");
  });

  it("counts the social surface so a thinner fixture fails", () => {
    const doc = factionDoc();
    assert.equal(doc.factions.length, 3);
    assert.equal(titleDocs().length, 7);
    assert.equal(doc.factions.reduce((n, f) => n + Object.keys(f.grant_conditions ?? {}).length, 0), 3);
    assert.equal(settingsFactions().reduce((n, d) => n + d.sections.norms.filter((x) => x.enforced_by).length, 0), 4);
    assert.equal(relMap().sections.edges.length, 6);
    assert.equal(relMap().sections.edges.flatMap((e) => [e.kind]).filter((k) => ["family", "alliance", "mentor", "rivalry", "debt"].includes(k)).length, 6);
    assert.equal(["asakura-yuma.json", "kirisaki-minatsu.json", "tsukuba-homeroom-teacher.json", "edo-saeko.json"].reduce((n, name) => n + (card(name).sections.relations?.length ?? 0), 0), 7);
    assert.equal(states().length, 3);
    assert.equal(states().reduce((n, s) => n + s.relations.filter((r) => r.intimacy).length, 0), 2);
    // 新增層全部由工具或 mint 生成，不手寫 hex：relationship-map 是邊 id 唯一容許的可讀 id。
    assert.equal(mintXTag("factions.id", "broadcast-club"), BROADCAST_CLUB, "派系 x-tag 是 mintXTag 配發的");
    assert.equal(mintXTag("characters.id", "霧崎千夏"), MINATSU, "角色 x-tag 是 mintXTag 配發的");
  });
});

