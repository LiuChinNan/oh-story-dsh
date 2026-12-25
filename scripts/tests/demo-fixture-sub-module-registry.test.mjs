import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The registry module on a complete small book: the catalog envelope and the
 * kind-dispatched union. The fixture carries one overlay catalog file per kind
 * under `.story/story-sim/` — the path story-sim.js merges over its built-in
 * defaults — so the test can assert the registry's own behaviour: every file
 * matches exactly one branch of `Catalog.Document`, a wrong kind or a foreign
 * schema_version matches none, and the ids the catalogs point at each other and
 * at the book all resolve. story-sim.js validate is run as the repo's own
 * cross-catalog checker.
 */
import { assertBaseBook, readJson } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const refs = jsonSchema.loadSchemaDirectory(SHARED);
refs["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
const registry = refs["oh-story/module/registry/v1"];
const union = registry.$defs["Catalog.Document"];
const branchOf = (ref) => {
  const [rootId, defName] = ref.split("#");
  const root = refs[rootId];
  assert.ok(root, `unknown schema root ${rootId}`);
  assert.ok(root.$defs[defName.replace(/^\/?\$defs\//, "")], `${rootId} has no ${defName}`);
  return root;
};
const validateUnion = (doc) => jsonSchema.validate(union, doc, registry, "$", refs);
const branchHits = (doc) =>
  union.oneOf.filter((branch) => {
    const root = branchOf(branch.$ref);
    return jsonSchema.validate(branch, doc, root, "$", refs).length === 0;
  });

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-registry");
const CATALOG = join(FIXTURE, ".story/story-sim");
const SIM = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js");

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-registry-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const KIND_FILES = [
  "calendar.json",
  "decisions.json",
  "desires.json",
  "events.json",
  "factions.json",
  "intimacy-profiles.json",
  "items.json",
  "places.json",
  "scales.json",
  "skills.json",
  "species.json",
  "traits.json",
];
const EXPECTED_COUNTS = {
  calendar: 2,
  decisions: 1,
  desires: 2,
  events: 2,
  factions: 2,
  "intimacy-profiles": 2,
  items: 2,
  places: 3,
  scales: 1,
  skills: 2,
  species: 1,
  traits: 4,
};
const BRANCH_DEF = {
  traits: "TraitsDocument",
  skills: "SkillsDocument",
  events: "EventsDocument",
  decisions: "DecisionsDocument",
  desires: "DesiresDocument",
  "intimacy-profiles": "IntimacyDocument",
  calendar: "CalendarDocument",
  factions: "FactionsDocument",
  places: "PlacesDocument",
  items: "ItemsDocument",
  species: "SpeciesDocument",
  scales: "ScalesDocument",
};
const docs = (dir) => new Map(readdirSync(dir).sort().map((name) => [name, readJson(dir, name)]));

describe("registry fixture: the catalog union dispatches by kind", () => {
  it("is a sound base book first", () => {
    assertBaseBook(FIXTURE, BOOK);
  });

  it("carries exactly one overlay catalog per registry kind", () => {
    assert.deepEqual(readdirSync(CATALOG).sort(), KIND_FILES);
    assert.equal(KIND_FILES.length, Object.keys(EXPECTED_COUNTS).length);
  });

  it("matches exactly one branch of Catalog.Document per file", () => {
    for (const [name, doc] of docs(CATALOG)) {
      assert.deepEqual(validateUnion(doc), [], `${name}: 必須通過 registry 的 union`);
      const hits = branchHits(doc);
      assert.equal(hits.length, 1, `${name}: 只該命中一個分支，實測 ${hits.length}`);
      assert.equal(hits[0].$ref.split("#")[1], `/$defs/Catalog.${BRANCH_DEF[doc.kind]}`);
    }
  });

  it("refuses a wrong kind, a foreign schema_version and an unknown kind", () => {
    for (const [mutation, why] of [
      [{ kind: "skills" }, "traits 檔寫成 skills 的 kind"],
      [{ kind: "inventions" }, "union 不认识的 kind"],
      [{ schema_version: 2 }, "信封钉死 schema_version 1"],
    ]) {
      const dir = copyFixture();
      const path = join(dir, ".story/story-sim/traits.json");
      const doc = { ...readJson(dir, ".story/story-sim", "traits.json"), ...mutation };
      writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
      assert.ok(validateUnion(doc).length > 0, why);
      assert.equal(branchHits(doc).length, 0, `${why}：不該有任何分支成立`);
    }
  });

  it("keeps the ids the catalogs point at each other resolvable", () => {
    const all = docs(CATALOG);
    const traits = new Set(all.get("traits.json").traits.map((t) => t.id));
    assert.ok(traits.size >= 4);
    for (const trait of all.get("traits.json").traits) {
      if (trait.opposite !== undefined) assert.ok(traits.has(trait.opposite), `${trait.id}.opposite`);
    }
    for (const file of ["factions.json", "desires.json", "species.json"]) {
      const list = all.get(file)[file.replace(".json", "")];
      for (const entry of list) {
        for (const slug of entry.grants_traits ?? []) assert.ok(traits.has(slug), `${file}/${entry.id}.grants_traits`);
        for (const slug of entry.related_traits ?? []) assert.ok(traits.has(slug), `${file}/${entry.id}.related_traits`);
        for (const [key, condition] of Object.entries(entry.grant_conditions ?? {})) {
          assert.ok((entry.grants_traits ?? []).includes(key), `${file}/${entry.id}.grant_conditions.${key} 必須是同一份授予清單的鍵`);
          assert.ok(condition.any || condition.all || condition.not || condition.field, `${key}: 條件必須是 grant 文法`);
        }
        assert.equal(entry.titles, undefined, `${file}/${entry.id} 不再內嵌 titles`);
        assert.equal(entry.hierarchy, undefined, `${file}/${entry.id} 不再內嵌 hierarchy`);
      }
    }
    const titleDir = join(FIXTURE, "settings/titles");
    for (const name of readdirSync(titleDir).filter((n) => n.endsWith(".json"))) {
      const doc = readJson(FIXTURE, "settings/titles", name);
      assert.match(doc.id, /^[0-9a-f]{16}$/, `${name}.id 必須是 x-tag`);
      assert.equal(doc.sections.title.id, doc.id);
      assert.ok(Number.isInteger(doc.sections.title.tier) && doc.sections.title.tier >= 1, `${name}.tier`);
      for (const slug of doc.sections.title.grants_traits ?? []) assert.ok(traits.has(slug), `${name}.grants_traits`);
    }
    const eventTags = new Set(all.get("events.json").events.flatMap((e) => e.tags ?? []));
    for (const desire of all.get("desires.json").desires) {
      for (const tag of desire.event_tags) assert.ok(eventTags.has(tag), `${desire.id}.event_tags.${tag}`);
    }
    const desires = new Set(all.get("desires.json").desires.map((d) => d.id));
    for (const faction of all.get("factions.json").factions) {
      for (const slug of faction.desires ?? []) assert.ok(desires.has(slug), `factions/${faction.id}.desires`);
    }
    for (const profile of all.get("intimacy-profiles.json").profiles) {
      for (const slug of profile.desires) assert.ok(desires.has(slug), `intimacy-profiles/${profile.id}.desires`);
    }
    const axisIds = new Set(all.get("intimacy-profiles.json").axes.map((a) => a.id));
    assert.equal(axisIds.size, 4, "四軸是契約固定數");
  });

  it("keeps catalog identities aligned with the book's own identities", () => {
    const all = docs(CATALOG);
    const cardIds = new Set(
      ["settings/characters", "settings/factions", "settings/world"].flatMap((sub) =>
        readdirSync(join(FIXTURE, sub)).filter((n) => n.endsWith(".json")).map((n) => readJson(FIXTURE, sub, n).id)
      )
    );
    const catalogFactions = new Set(all.get("factions.json").factions.map((f) => f.id));
    for (const id of cardIds) if (catalogFactions.has(id)) assert.ok(catalogFactions.has(id));
    // 放送部與學生會在目錄與設定層是同一個 x-tag 身分，不是兩套 id
    const bookFactions = new Set(
      readdirSync(join(FIXTURE, "settings/factions")).map((n) => readJson(FIXTURE, "settings/factions", n).id)
    );
    assert.deepEqual(
      [...catalogFactions].filter((id) => bookFactions.has(id)),
      [...catalogFactions],
      "目錄的派系就是書裡的派系"
    );
    for (const item of all.get("items.json").items) {
      if (item.holder_id === undefined) continue;
      const target = item.holder_id.slice(item.holder_id.indexOf(":") + 1);
      assert.ok(cardIds.has(target), `items/${item.id}.holder_id 必須指向書中的設定身分`);
    }
    for (const place of all.get("places.json").places) {
      if (place.parent_id !== undefined) {
        assert.ok(all.get("places.json").places.some((p) => p.id === place.parent_id), `${place.id}.parent_id`);
      }
    }
    for (const event of all.get("calendar.json").events) {
      if (event.window) {
        assert.ok(event.window.month_start >= 1 && event.window.month_end <= 12, `${event.id}.window`);
        assert.ok(event.window.month_start <= event.window.month_end, `${event.id}.window 起月不得晚於迄月`);
      }
      if (event.month !== undefined) assert.ok(event.month >= 1 && event.month <= 12, `${event.id}.month`);
    }
  });

  it("counts the registry surface so a thin fixture fails", () => {
    const all = docs(CATALOG);
    const counted = {};
    for (const [name, doc] of all) {
      const key = doc.kind;
      const listKey = { "intimacy-profiles": "profiles", calendar: "events" }[key] ?? key;
      counted[key] = doc[listKey].length;
    }
    assert.deepEqual(counted, EXPECTED_COUNTS, "每一類都要有可斷言的條目數");
    assert.equal(readdirSync(CATALOG).length, 12);
  });

  it("passes the repo's own cross-catalog checker, and it still fails when broken", () => {
    const ok = spawnSim(["validate", "--book", FIXTURE]);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /result: 0 error\(s\), 0 warning\(s\)/u);
    const dir = copyFixture();
    const path = join(dir, ".story/story-sim/desires.json");
    const doc = readJson(dir, ".story/story-sim", "desires.json");
    doc.desires[0].related_traits = ["not-a-trait"];
    doc.desires[0].event_tags = ["not-a-tag"];
    writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
    const broken = spawnSim(["validate", "--book", dir]);
    assert.notEqual(broken.status, 0);
    assert.match(broken.stdout + broken.stderr, /未知特質|未知事件標籤/u);
  });
});

function spawnSim(args) {
  const { spawnSync } = require("node:child_process");
  const out = spawnSync(process.execPath, [SIM, ...args], { encoding: "utf8" });
  return { status: out.status, stdout: out.stdout, stderr: out.stderr };
}
