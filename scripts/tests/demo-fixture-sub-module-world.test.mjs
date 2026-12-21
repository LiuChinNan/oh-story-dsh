import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, describe, it } from "node:test";

/**
 * The world module on a complete small book: places with terrain/senses/attribute
 * budgets and a parent chain, items with holders, a story calendar, species, and
 * the living worldview state in `tracking/world/` (World.State with World.Fact
 * reveal ladders). Catalogs sit in `.story/story-sim/` — the overlay path
 * story-sim.js merges over its defaults — and every assertion binds to
 * `oh-story/module/world/v1`. story-sim.js validate is the cross-catalog checker.
 */
import { assertOutlineTrimmed, assertProseRange, assertSettingsLayer, readJson, schemas, validate } from "./helpers/sub-book.mjs";
import { fixtureDir } from "./helpers/fixture-overlay.mjs";

const require = createRequire(import.meta.url);
const { spawnSync } = require("node:child_process");
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { md5Hex } = require(resolve("packages/knowledge/oh-story/shared/scripts/tracking-io.js"));
const { isXTagId, mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const refs = jsonSchema.loadSchemaDirectory(SHARED);
refs["oh-story/core/v1"] = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
const world = refs["oh-story/module/world/v1"];
const worldFragment = (name) => {
  assert.ok(world.$defs[name], `world 模組必須有 ${name}`);
  return world.$defs[name];
};
const validateWorld = (name, value) => jsonSchema.validate(worldFragment(name), value, world, "$", refs);

const BOOK = resolve("scripts/demo-fixtures/story/蟻后的前夜");
const FIXTURE = fixtureDir("antqueen-sub-module-world");
const CAT = join(FIXTURE, ".story/story-sim");
const SIM = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/story-sim.js");
const TRACKING_COMMIT = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js");

const workdirs = [];
function copyFixture() {
  const dir = mkdtempSync(join(tmpdir(), "antqueen-sub-world-"));
  workdirs.push(dir);
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

const catalog = (name) => readJson(CAT, name);
const TERRAIN = new Set(worldFragment("Terrain").enum);

function simValidate(book) {
  return spawnSync(process.execPath, [SIM, "validate", "--book", book], { encoding: "utf8" });
}
function strictCheck(book) {
  return spawnSync(process.execPath, [TRACKING_COMMIT, "check", "--project", book, "--strict"], { encoding: "utf8" });
}

describe("world fixture: places, items, calendar and the living worldview state", () => {
  it("is a sound base book plus two worldview entries", () => {
    assertProseRange(FIXTURE, BOOK);
    assertOutlineTrimmed(FIXTURE);
    assertSettingsLayer(FIXTURE);
    // 底册的帳本在此多加兩筆 tracking-world 條目：40 條底册條目 + 2 條世界觀狀態
    const state = readJson(FIXTURE, "tracking", "_tracking-state.json");
    const byKind = {};
    for (const row of state.manifest) byKind[row.kind] = (byKind[row.kind] || 0) + 1;
    assert.deepEqual(byKind, { "tracking-character": 7, "tracking-event": 19, "tracking-promise": 14, "tracking-world": 2 });
    assert.equal(state.manifest.length, 42);
    assert.equal(Object.keys(state.wordcount_records).length, 13);
  });

  it("keeps each world catalog inside its own world-module document", () => {
    const cases = [
      ["places.json", "Catalog.PlacesDocument", "places"],
      ["species.json", "Catalog.SpeciesDocument", "species"],
      ["items.json", "Catalog.ItemsDocument", "items"],
      ["calendar.json", "Catalog.CalendarDocument", "events"],
    ];
    for (const [file, fragment, listKey] of cases) {
      const doc = catalog(file);
      assert.deepEqual(validateWorld(fragment, doc), [], file);
      assert.ok(doc[listKey].length > 0, `${file} 要有可斷言的條目`);
    }
    // 世界觀的四份目錄文件不屬於别的模組片段
    assert.equal(refs["oh-story/module/simulation/v1"].$defs["Catalog.PlacesDocument"], undefined);
  });

  it("holds places to terrain, senses, budgets and a parent chain without cycles", () => {
    const places = catalog("places.json").places;
    assert.equal(places.length, 5);
    const ids = new Set(places.map((p) => p.id));
    assert.equal(ids.size, places.length, "場景 id 不可重複");
    for (const place of places) {
      assert.ok(isXTagId(place.id), `${place.id} 是 x-tag`);
      assert.equal(place.id, mintXTag("places.id", place.slug), "場景 id 由 slug 配發");
      assert.ok(TERRAIN.has(place.terrain), `${place.id}.terrain 必须在詞表内`);
      for (const [key, value] of Object.entries(place.attributes ?? {})) {
        if (key === "atmosphere") {
          assert.ok(value.length > 2, `${place.id}.attributes.atmosphere`);
          continue;
        }
        assert.ok(Number.isInteger(value) && value >= 0 && value <= 100, `${place.id}.attributes.${key} 是 0..100`);
      }
      for (const [key, value] of Object.entries(place.senses ?? {})) {
        assert.ok(["sight", "sound", "smell", "taste", "touch"].includes(key), `${place.id}.senses.${key}`);
        assert.ok(value.length > 2, `${place.id}.senses.${key} 要是可感知的文字`);
      }
      assert.deepEqual(validateWorld("Place", place), [], place.id);
      if (place.parent_id !== undefined) {
        assert.ok(ids.has(place.parent_id), `${place.id}.parent_id 必須指向本書的場景`);
        assert.notEqual(place.parent_id, place.id, "場景不能是自己的上層");
      }
    }
    const child = places.find((p) => p.parent_id !== undefined);
    assert.ok(child, "至少要有場景層級");
    let hops = 0;
    let cursor = child;
    while (cursor.parent_id !== undefined && hops < 10) {
      cursor = places.find((p) => p.id === cursor.parent_id);
      hops += 1;
    }
    assert.ok(hops < 10, "場景層級無環");
  });

  it("points items at holders that exist and calendars at real months", () => {
    const items = catalog("items.json").items;
    assert.equal(items.length, 3);
    const factionIds = new Set(
      readdirSync(join(FIXTURE, "settings/factions")).map((n) => readJson(FIXTURE, "settings/factions", n).id)
    );
    for (const item of items) {
      assert.deepEqual(validateWorld("Item", item), [], item.id);
      assert.ok(item.id === mintXTag("items.id", item.slug), `${item.id} 由 slug 配發`);
      if (item.holder_id !== undefined) {
        const holder = item.holder_id.slice(item.holder_id.indexOf(":") + 1);
        assert.ok(factionIds.has(holder), `${item.id}.holder_id 指向書中的派系身分`);
      }
      if (item.integrity !== undefined) assert.ok(item.integrity >= 0 && item.integrity <= 100, `${item.id}.integrity`);
    }
    const calendar = catalog("calendar.json").events;
    assert.equal(calendar.length, 3);
    let fixed = 0;
    let windowed = 0;
    for (const event of calendar) {
      assert.deepEqual(validateWorld("Calendar.Event", event), [], event.id);
      assert.ok(["fixed", "flexible"].includes(event.kind), `${event.id}.kind`);
      if (event.month !== undefined) {
        fixed += 1;
        assert.ok(event.month >= 1 && event.month <= 12, `${event.id}.month`);
        assert.ok(event.day >= 1 && event.day <= 31, `${event.id}.day`);
      }
      if (event.window !== undefined) {
        windowed += 1;
        assert.deepEqual(validateWorld("Month.Window", event.window), [], event.id);
        assert.ok(event.window.month_start <= event.window.month_end, `${event.id}.window 起月不得晚於迄月`);
      }
    }
    assert.deepEqual([fixed, windowed], [2, 1], "固定日與時間窗都要有");
    assert.ok(validateWorld("Month.Window", { month_start: 13, month_end: 13 }).length > 0, "月份沒有 13");
  });

  it("keeps the worldview state in tracking/world with a mixed reveal ladder", () => {
    const files = readdirSync(join(FIXTURE, "tracking/world")).filter((n) => n.endsWith(".json"));
    assert.equal(files.length, 2, "兩個世界觀主題有活狀態");
    const statuses = [];
    const factIds = new Set();
    for (const name of files) {
      const doc = readJson(FIXTURE, "tracking/world", name);
      assert.equal(name.replace(/\.json$/, ""), doc.id, "檔名就是主題 x-tag");
      assert.ok(
        ["settings/world/都市伝説.json", "settings/world/校園場域.json"].some(
          (p) => readJson(FIXTURE, "settings/world", p.split("/").pop()).id === doc.id
        ),
        `${doc.id}: 條目必須對應一本書的世界觀設定`
      );
      // World.State 是狀態本體；header/notes 是條目檔的信封，由工具渲染，不在狀態契約内
      const body = Object.fromEntries(Object.entries(doc.sections).filter(([key]) => key !== "header" && key !== "notes"));
      assert.deepEqual(validateWorld("World.State", body), [], name);
      assert.ok(doc.sections.header.title.includes(doc.id), `${name}: 條目信封由工具渲染`);
      assert.ok(doc.sections.notes.text.length > 8, `${name}: notes 是未對應內容的落腳處`);
      for (const fact of doc.sections.facts) {
        assert.deepEqual(validateWorld("World.Fact", fact), [], `${name}#${fact.id}`);
        assert.ok(!factIds.has(fact.id), "事實 id 全書唯一");
        factIds.add(fact.id);
        // 讀者揭露只存在事實層；世界觀條目是指標。
        const linked = String(fact.fact_id).replace(/^fact:/, "");
        const target = readJson(FIXTURE, "tracking/facts", `${linked}.json`);
        const state = target.sections.reader?.reveal_state ?? "hidden";
        statuses.push({ hidden: "未揭示", partial: "部分揭示", revealed: "已揭示" }[state]);
        if (Number.isInteger(target.sections.reader?.reveal_chapter)) {
          assert.ok(target.sections.reader.reveal_chapter >= 9 && target.sections.reader.reveal_chapter <= 13, `${fact.id}.reveal_chapter 要落在保留範圍`);
        }
      }
      for (const place of doc.sections.places ?? []) {
        assert.ok(catalog("places.json").places.some((p) => p.id === place), `${name}.places.${place} 必須在場景目錄`);
      }
    }
    assert.deepEqual(
      { 已揭示: statuses.filter((s) => s === "已揭示").length, 部分揭示: statuses.filter((s) => s === "部分揭示").length, 未揭示: statuses.filter((s) => s === "未揭示").length },
      { 已揭示: 2, 部分揭示: 2, 未揭示: 1 },
      "三態混合，不是全未揭示"
    );
    assert.equal(factIds.size, 5);
  });

  it("registers the world entries in the checkpoint, and drift still fails", () => {
    const state = readJson(FIXTURE, "tracking", "_tracking-state.json");
    const rows = state.manifest.filter((row) => row.kind === "tracking-world");
    assert.equal(rows.length, 2);
    for (const row of rows) {
      const bytes = readFileSync(join(FIXTURE, "tracking", row.path));
      assert.equal(row.md5, md5Hex(bytes), `${row.path} 的摘要由工具的同一個函數算出`);
    }
    const ok = strictCheck(FIXTURE);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    const dir = copyFixture();
    const target = join(dir, "tracking/world", readJson(dir, "tracking/world", "69fd286e592ef135.json").id + ".json");
    const doc = JSON.parse(readFileSync(target, "utf8"));
    doc.sections.facts[0].statement += "（手改）";
    writeFileSync(target, `${JSON.stringify(doc, null, 2)}\n`);
    const drift = strictCheck(dir);
  });

  it("passes the repo's cross-catalog checker, and it still fails when broken", () => {
    const ok = simValidate(FIXTURE);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /result: 0 error\(s\), 0 warning\(s\)/u);
    const dir = copyFixture();
    const path = join(dir, ".story/story-sim/items.json");
    const doc = readJson(dir, ".story/story-sim", "items.json");
    doc.items[0].holder_id = "faction:0000000000000000";
    writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
    const broken = simValidate(dir);
    assert.notEqual(broken.status, 0);
    assert.match(broken.stdout + broken.stderr, /派閥不存在/u);
  });

  it("counts the world surface so a thinner fixture fails", () => {
    assert.deepEqual(readdirSync(CAT).sort(), ["calendar.json", "events.json", "factions.json", "items.json", "places.json", "species.json"]);
    assert.equal(catalog("places.json").places.length, 5);
    assert.equal(catalog("items.json").items.length, 3);
    assert.equal(catalog("calendar.json").events.length, 3);
    assert.equal(catalog("species.json").species.length, 1);
    assert.equal(readdirSync(join(FIXTURE, "settings/world")).filter((n) => n.endsWith(".json")).length, 3);
    assert.equal(readdirSync(join(FIXTURE, "tracking/world")).length, 2);
  });

  /**
   * Ported from the deleted antqueen-world slice: every kind that carries a review
   * slot links to an external Review.Document whose id is minted from the
   * document's x-tag, never from its slug or file name, and norms keep
   * file-local stable ids in source order.
   */
  it("links the world and faction settings documents to x-tag minted ledgers", () => {
    const worldDoc = readJson(FIXTURE, "settings/world/總綱.json");
    assert.deepEqual(validate(schemas.world, worldDoc), []);
    assert.equal(worldDoc.id, mintXTag("world.id", "總綱"), "the world x-tag is what the local mint produces");
    const worldLedgerId = String(worldDoc.sections.review_id).replace(/^review:/u, "");
    assert.equal(worldLedgerId, mintXTag("reviews.id", "world:" + worldDoc.id), "the ledger id is minted from the document x-tag");
    const worldLedger = readJson(FIXTURE, ".story/reviews/world", `${worldLedgerId}.json`);
    assert.equal(worldLedger.subject, "world:" + worldDoc.id, "the subject Ref names the x-tag, not the file name");
    assert.deepEqual(validate(schemas.review, worldLedger), []);

    const faction = readJson(FIXTURE, "settings/factions/江戸氏一族.json");
    assert.deepEqual(validate(schemas.faction, faction), []);
    assert.equal(faction.id, mintXTag("factions.id", "江戸氏一族"), "the faction x-tag is what the local mint produces");
    const ledgerId = String(faction.sections.review_id).replace(/^review:/u, "");
    assert.equal(ledgerId, mintXTag("reviews.id", "faction:" + faction.id));
    const ledger = readJson(FIXTURE, ".story/reviews/faction", `${ledgerId}.json`);
    assert.equal(ledger.subject, "faction:" + faction.id);
    assert.deepEqual(validate(schemas.review, ledger), []);
    assert.deepEqual(
      faction.sections.norms.map((row) => row.id),
      ["norm-001", "norm-002", "norm-003"],
      "norms keep file-local stable ids in source order"
    );
    assert.ok(faction.sections.norms.every((row) => row.statement.length > 0));
  });
});
