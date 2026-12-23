/**
 * Shared guards for the antqueen-sub-* small complete books.
 *
 * Every sub-* fixture is the same sound base: the kept chapter range 9-13 of
 * 蟻后的前夜, the book's outline rows filtered to that range, the book's settings
 * and Review ledgers, the chapter-13 tracking ledger (the smallest sound superset,
 * because the ledger requires a delta for every chapter 1..last_committed), plus a
 * documented entropy expansion: one added character (霧崎千夏), one added faction
 * (放送部), one added world topic (都市伝説), a three-chapter added arc
 * (E023@9 -> E024@11 -> E025@13, E025 revealed) and two added promises
 * (F018 planted, F019 paid). These helpers assert the base and the entropy counts,
 * so a future trim back to one chapter or a silent drop of an added layer fails.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const SHARED = resolve("packages/knowledge/oh-story/shared/references/data");
const core = JSON.parse(readFileSync(join(SHARED, "core.schema.json"), "utf8"));
export const refs = { ...jsonSchema.loadSchemaDirectory(SHARED), "oh-story/core/v1": core };
const dataOf = (file) =>
  JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", file), "utf8"));
export const schemas = {
  character: dataOf("character.schema.json"),
  faction: dataOf("faction.schema.json"),
  world: dataOf("world.schema.json"),
  premise: dataOf("premise.schema.json"),
  sequence: dataOf("sequence.schema.json"),
  chapterCuts: JSON.parse(readFileSync(join(SHARED, "chapter-cuts.schema.json"), "utf8")),
  trackingCharacter: dataOf("tracking-character.schema.json"),
  trackingEvent: dataOf("tracking-event.schema.json"),
  trackingPromise: dataOf("tracking-promise.schema.json"),
  trackingFact: dataOf("tracking-fact.schema.json"),
  trackingKnowledge: dataOf("tracking-knowledge.schema.json"),
  review: refs["oh-story/module/review/v1"].$defs["Review.Document"],
};
export const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", refs);
export const validateIn = (root, definition, value) => jsonSchema.validate(definition, value, root, "$", refs);

export const RANGE = [9, 10, 11, 12, 13];
export const CHAPTER_FILES = [
  "第009章_深夜的點名簿.md",
  "第010章_第三排.md",
  "第011章_站前便利商店.md",
  "第012章_量測.md",
  "第013章_洗髮椅.md",
];
// every id below is what mintXTag mints for the documented slug; none is hand-typed hex.
export const MINATSU = "111526bb4fc393fa";
export const BROADCAST_CLUB = "ea4a85da1a6f122e";
export const URBAN_LEGEND = "69fd286e592ef135";
export const ADDED_EVENTS = { E023: "f7236b95bab1c042", E024: "466d828810a96efa", E025: "53ab415e5c0317e3" };
export const ADDED_PROMISES = { F018: "3b1d8d1eaf5cbfc7", F019: "a0664e3d289fdaea" };

export const readJson = (...parts) => JSON.parse(readFileSync(join(...parts), "utf8"));

/**
 * The kept range is exactly chapters 9-13 and every chapter is real prose.
 * Byte equality with the source book is no longer an invariant: an overlay may
 * own its own chapters (its own story, scenes and close-ups), so comparing to
 * 蟻后的前夜 would forbid the very thing the sub fixtures now prove.
 */
export function assertProseRange(fix, book) {
  const files = readdirSync(join(fix, "chapters")).sort();
  assert.deepEqual(files, [...CHAPTER_FILES].sort(), "正文只能有第 9–13 章");
  for (const name of CHAPTER_FILES) {
    const text = readFileSync(join(fix, "chapters", name), "utf8");
    assert.ok(text.trim().length > 0, `${name} 必須有正文`);
  }
}

/** The outline names only the kept chapters, and validates against its own schema. */
export function assertOutlineTrimmed(fix) {
  const sequence = readJson(fix, "outline/sequence-001.json");
  assert.deepEqual(validate(schemas.sequence, sequence), [], "sequence 必須通過自己的 schema");
  assert.deepEqual(sequence.scenes.map((r) => r.chapter), RANGE);
  assert.deepEqual(
    sequence.timeline.map((r) => Number(String(r.span.qualifier).match(/第(\d+)章/)[1])),
    RANGE,
    "時序列只能點名第 9–13 章"
  );
  const cuts = readJson(fix, "outline/chapter-cuts.json");
  assert.deepEqual(validate(schemas.chapterCuts, cuts), [], "chapter-cuts 必須通過自己的 schema");
  assert.deepEqual(cuts.cuts.map((r) => r.chapter), RANGE);
  for (const chapter of RANGE) {
    const sceneBeats = sequence.timeline.find((r) => r.span.qualifier === `第${chapter}章`).beat_ids;
    assert.deepEqual(cuts.cuts.find((r) => r.chapter === chapter).beat_ids, sceneBeats, `第${chapter}章的切點與正本必須一致`);
    const row = sequence.scenes.find((r) => r.chapter === chapter);
    assert.ok(existsSync(join(fix, cuts.cuts.find((r) => r.chapter === chapter).prose_path)), row.id);
  }
}

/** Settings + Review ledgers: the book's own plus the added entropy entities. */
export function assertSettingsLayer(fix) {
  const cards = readdirSync(join(fix, "settings/characters")).filter((n) => n.endsWith(".json"));
  assert.equal(cards.length, 7, "角色設定卡：來源 6 張＋新增霧崎千夏");
  const ids = new Set();
  for (const name of cards) {
    const doc = readJson(fix, "settings/characters", name);
    assert.deepEqual(validate(schemas.character, doc), [], name);
    ids.add(doc.id);
  }
  assert.ok(ids.has(MINATSU), "新增角色必須有設定卡");

  const factions = readdirSync(join(fix, "settings/factions")).filter((n) => n.endsWith(".json"));
  assert.equal(factions.length, 3);
  for (const name of factions) {
    const doc = readJson(fix, "settings/factions", name);
    assert.deepEqual(validate(schemas.faction, doc), [], name);
  }
  assert.ok(factions.map((n) => readJson(fix, "settings/factions", n).id).includes(BROADCAST_CLUB));

  const worlds = readdirSync(join(fix, "settings/world")).filter((n) => n.endsWith(".json"));
  assert.equal(worlds.length, 3, "世界觀條目：總綱、校園場域＋新增都市伝説");
  for (const name of worlds) {
    const doc = readJson(fix, "settings/world", name);
    assert.deepEqual(validate(schemas.world, doc), [], name);
  }
  assert.ok(worlds.map((n) => readJson(fix, "settings/world", n).id).includes(URBAN_LEGEND));

  for (const kind of ["faction", "world"]) {
    for (const name of readdirSync(join(fix, ".story/reviews", kind))) {
      const ledger = readJson(fix, ".story/reviews", kind, name);
      assert.deepEqual(validate(schemas.review, ledger), [], `${kind}/${name}`);
    }
  }
  assert.ok(existsSync(join(fix, "settings/world/chronicle/YEAR_MON_DATE.json")), "chronicle 是 settings-compile 的派生產物");
}

/** The chapter-13 ledger plus the documented entropy expansion, counted exactly. */
export function assertTrackingLedger(fix) {
  const state = readJson(fix, "tracking/_tracking-state.json");
  if (state.trigger_position !== undefined) {
    assert.ok(
      Number.isInteger(state.trigger_position.chapter) && Number.isInteger(state.trigger_position.ordinal),
      "trigger_position 是 { chapter, ordinal }，由 commit writer 寫入"
    );
  }
  assert.equal(state.last_committed_chapter, 13);
  const byKind = {};
  for (const row of state.manifest) byKind[row.kind] = (byKind[row.kind] || 0) + 1;
  // personal 是另一條寫入車道：它的條目數由該 fixture 的 personal 檔決定，
  // 但必須與 manifest 一對一，其餘 kind 的熵計數仍是硬斷言。
  const personalDir = join(fix, "tracking/personal");
  const personalFiles = existsSync(personalDir) ? readdirSync(personalDir).filter((name) => name.endsWith(".json")) : [];
  const personalRows = state.manifest.filter((row) => row.kind === "tracking-personal");
  const expectedByKind = { "tracking-character": 7, "tracking-event": 19, "tracking-promise": 14 };
  if (personalRows.length) expectedByKind["tracking-personal"] = personalRows.length;
  assert.deepEqual(byKind, expectedByKind, "帳本計數就是熵斷言");
  assert.equal(personalRows.length, personalFiles.length, "personal 條目檔與 manifest 一對一");
  assert.equal(state.manifest.length, 40 + personalRows.length);
  assert.equal(Object.keys(state.wordcount_records).length, 13, "字數帳與逐章記錄是最小健全超集（1..13）");
  assert.deepEqual(state.context.active_character_names.length, 7);
  assert.ok(state.context.active_character_names.includes(MINATSU), "新增角色必须在名冊裡");

  const chars = {};
  const events = {};
  const promises = {};
  for (const row of state.manifest) {
    if (row.kind === "tracking-personal") {
      // 個人狀態有自己的 CK3 schema（由 story-sim 驗），不是通用條目信封。
      const doc = readJson(fix, "tracking", row.path);
      assert.equal(doc.character_id, row.id, `${row.path} 的 character_id 必須等於 manifest 登記`);
      continue;
    }
    const doc = readJson(fix, "tracking", row.path);
    const schema = row.kind === "tracking-character" ? schemas.trackingCharacter
      : row.kind === "tracking-event" ? schemas.trackingEvent : schemas.trackingPromise;
    assert.deepEqual(validate(schema, doc), [], row.path);
    if (row.kind === "tracking-character") chars[doc.slug] = doc;
    if (row.kind === "tracking-event") events[doc.slug] = doc;
    if (row.kind === "tracking-promise") promises[doc.slug] = doc;
    assert.equal(doc.id, row.id, `${row.path} 的 id 必須等於 manifest 登記`);
  }
  assert.equal(Object.keys(chars).length, 7);
  for (const [slug, doc] of Object.entries(chars)) assert.equal(slug, doc.id, "角色條目的 slug 就是它的 x-tag");
  assert.ok(chars[MINATSU], "新增角色條目要在帳本裡");

  // reveal states are mixed, and the added arc spans three kept chapters.
  // Reader state lives on the fact; the event only records what it revealed.
  const factReader = (slug) => {
    const file = join(fix, "tracking", "facts", `${slug}.json`);
    return existsSync(file) ? readJson(fix, "tracking", "facts", `${slug}.json`).sections.reader : null;
  };
  const reveal = Object.entries(events).map(([slug, event]) => {
    const linked = (event.sections.reveals ?? []).some((item) => String(item.fact_id).endsWith(slug));
    const reader = linked ? factReader(slug) : null;
    return [slug, reader?.reveal_state ?? "hidden", event.sections.at.chapter];
  });
  const revealed = reveal.filter(([, status]) => status === "revealed");
  assert.deepEqual(revealed.map(([slug]) => slug), ["E025"], "必須且只有一個已揭示事件");
  assert.equal(factReader("E025").reveal_chapter, 13);
  assert.equal(reveal.length - revealed.length, 18);
  for (const [slug, id, chapter] of [["E023", ADDED_EVENTS.E023, 9], ["E024", ADDED_EVENTS.E024, 11], ["E025", ADDED_EVENTS.E025, 13]]) {
    assert.equal(events[slug].id, id, `${slug} 的 id 是 mintXTag 配發的`);
    assert.equal(events[slug].sections.at.chapter, chapter, `${slug} 必須落在第 ${chapter} 章`);
  }
  const arcHolders = new Set();
  for (const slug of ["E023", "E024", "E025"]) for (const p of events[slug].sections.participants) arcHolders.add(p);
  assert.ok(arcHolders.has("character:霧崎千夏"), "多章弧的驱动者必须参与整条弧");

  // promise states are mixed too: 13 planted, 1 paid.
  const promiseStatus = Object.values(promises).map((p) => p.sections.status);
  assert.equal(promiseStatus.filter((s) => s === "paid").length, 1, "至少要有一筆已兌現的伏筆");
  assert.equal(promiseStatus.filter((s) => s === "planted").length, 13);
  assert.equal(promises.F019.id, ADDED_PROMISES.F019);
  assert.equal(promises.F018.id, ADDED_PROMISES.F018);

  // every chapter 1..13 keeps its delta file (the sound superset).
  for (let chapter = 1; chapter <= 13; chapter += 1) {
    assert.ok(existsSync(join(fix, `tracking/records/ch-${String(chapter).padStart(3, "0")}.md`)), `ch-${chapter}`);
  }
  return state;
}

/** One call for everything the base book must be. */
export function assertBaseBook(fix, book) {
  assertProseRange(fix, book);
  assertOutlineTrimmed(fix);
  assertSettingsLayer(fix);
  return assertTrackingLedger(fix);
}
