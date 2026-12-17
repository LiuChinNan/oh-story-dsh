import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * Character.State 是角色追蹤的主帳，Snapshot（oh-story/snapshot/v1）是卷邊界的讀取模型。
 * 這裡證的是那段投影：每一條 class_name 都是 core $defs 的真實全名、來源的值不遺失、
 * 缺的段落不產生條目，而且整份輸出能通過 snapshot.schema.json。
 * 本輪不新增契約，所以 fixture 必須先用真的 schema 驗過，否則「無損」沒有意義。
 */

const require = createRequire(import.meta.url);
const SCRIPTS = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const CLI = join(SCRIPTS, "snapshot.js");
const snapshot = require(CLI);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const snapshotSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/snapshot.schema.json"), "utf8"));
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };

const validateSnapshot = (document) => jsonSchema.validate(snapshotSchema, document, snapshotSchema, "$", refs);
const validateState = (document) => jsonSchema.validate(core.$defs["Character.State"], document, core, "$", refs);
const validateReview = (value) => jsonSchema.validate(core.$defs.Review, value, core, "$", refs);
const entriesOf = (document, className) => document.state.filter((item) => item.class_name === className);
const classNames = (document) => document.state.map((item) => item.class_name);

/** 最小合法的 Character.State：只放 schema 的 required 段落。 */
const minimalState = () => ({
  schema_version: 1,
  character_id: "0123456789abcdef",
  character_slug: "gu-he",
  name: "顧和",
  age: 28,
  health: 70,
  stress: 30,
  dynamic_traits: [{ kind: "skill", target_slug: "song-writing", level: 3 }],
  static_traits: [{ trait_slug: "stubborn" }],
  relations: [{ target_character_id: "2222222222222222", attitude: 40, kind: "mentor" }],
  secrets: ["她從未簽下那份調令"],
  history: [{ chapter: 3, note: "她第一次當眾唱歌" }],
});

/** 帶上所有可選段落，用来證明每一段都進得了 Snapshot。 */
const fullState = () => ({
  ...minimalState(),
  species_slug: "human",
  through_chapter: 12,
  profile_revision: "md5:1f4a",
  life_state: "active",
  life_changed_at: { chapter: 12, story_time: "第三天夜裡" },
  abilities: { vigor: 12, insight: 14, named_skill: 8 },
  body: { summary: "肩線很直", height_cm: 178 },
  sexual: { notes: "只在熟人面前放鬆" },
  wishes: [{ target_kind: "trait", target_slug: "compose" }],
  relations: [
    { target_character_id: "2222222222222222", attitude: 40, kind: "mentor" },
    { target_character_id: "3333333333333333", attitude: -20, hooks: ["章尾的對質"] },
  ],
  static_traits: [{ trait_slug: "stubborn" }, { trait_slug: "thrifty" }],
  history: [{ chapter: 3, note: "她第一次當眾唱歌" }, { chapter: 12, event_slug: "v1-e4", option_slug: "sign" }],
  secrets: ["她從未簽下那份調令", "錄音檔其實是她拍的"],
});

/** 一份合法的 Review 片段；內容是什麼不重要，重要的是原樣內嵌、不增不減。 */
const REVIEW = {
  candidates: [{ id: "c1", target: "character:gu-he", created_at: "2026-12-17", source: null }],
  accepted: [{ id: "a1", target: "character:gu-he", accepted_at: "2026-12-17", content: { note: "接受" } }],
  rejected: [{ id: "r1", target: "character:gu-he", rejected_at: "2026-12-17", reason: "不要", content: { note: "否決" } }],
};

const stateWithReview = () => ({ ...minimalState(), through_chapter: 4, review_id: "review:gu-he" });

const workdirs = [];
function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "snapshot-projection-"));
  workdirs.push(dir);
  for (const [name, value] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + "\n");
  }
  return dir;
}
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});
function run(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
}

describe("snapshot projection: the fixtures are real documents", () => {
  it("both state fixtures pass Character.State, so the projection runs on legal input", () => {
    assert.deepEqual(validateState(minimalState()), []);
    assert.deepEqual(validateState(fullState()), []);
  });

  it("maps every section to a class name that really exists in module $defs", () => {
    const known = new Set(Object.values(jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")))
      .flatMap((document) => Object.keys(document.$defs ?? {})));
    for (const className of Object.values(snapshot.CLASS_NAMES)) {
      assert.ok(known.has(className), "module $defs 裡沒有 " + className);
    }
    for (const document of [snapshot.projectCharacterSnapshot(minimalState(), { volume: 1, chapter: 3 }), snapshot.projectCharacterSnapshot(fullState(), { volume: 1, chapter: 3 })]) {
      for (const name of classNames(document)) assert.ok(known.has(name), name);
    }
  });
});

describe("snapshot projection: the envelope", () => {
  it("names the subject and the volume boundary", () => {
    const document = snapshot.projectCharacterSnapshot(fullState(), { volume: 2, chapter: 12, revision: 7 });
    assert.equal(document.schema_version, 1);
    assert.equal(document.kind, "snapshot");
    assert.equal(document.subject, "character:0123456789abcdef");
    assert.equal(document.volume, 2);
    assert.equal(document.chapter, 12);
    assert.equal(document.revision, 7);
  });

  it("falls back to through_chapter and revision 0 when they are not asked for", () => {
    const document = snapshot.projectCharacterSnapshot(fullState(), { volume: 1 });
    assert.equal(document.chapter, 12, "chapter 要用狀態自己的 through_chapter");
    assert.equal(document.revision, 0, "沒記過修訂就是 0");
    assert.equal(document.state.length, snapshot.projectCharacterSnapshot(fullState(), { volume: 1, chapter: 12, revision: 0 }).state.length);
  });

  it("never invents a story_date", () => {
    const document = snapshot.projectCharacterSnapshot(fullState(), { volume: 1, chapter: 12 });
    assert.ok(!("story_date" in document), "角色狀態沒有可靠的故事日期，不能補一個");
    for (const item of document.state) assert.ok(!("story_date" in item), item.class_name);
  });
});

describe("snapshot projection: the sections", () => {
  it("copies the list sections one entry per item, verbatim", () => {
    const state = fullState();
    const document = snapshot.projectCharacterSnapshot(state, { volume: 1, chapter: 12 });
    assert.deepEqual(entriesOf(document, "Character.StaticTrait").map((item) => item.value), state.static_traits);
    assert.deepEqual(entriesOf(document, "Character.DynamicTrait").map((item) => item.value), state.dynamic_traits);
    assert.deepEqual(entriesOf(document, "Character.HistoryEntry").map((item) => item.value), state.history);
    assert.deepEqual(entriesOf(document, "Character.Wish").map((item) => item.value), state.wishes);
  });

  it("turns each relation into one Relation.Edge with both ends", () => {
    const document = snapshot.projectCharacterSnapshot(fullState(), { volume: 1, chapter: 12 });
    const edges = entriesOf(document, "Relation.Edge");
    assert.equal(edges.length, 2, "兩筆關係就要兩條邊");
    assert.deepEqual(edges[0].value, { id: "rel-0001", from: "character:0123456789abcdef", to: "character:2222222222222222", attitude: 40, kind: "mentor" });
    assert.deepEqual(edges[1].value, { id: "rel-0002", from: "character:0123456789abcdef", to: "character:3333333333333333", attitude: -20, hooks: ["章尾的對質"] });
    // Edge 契約要求的 id 由清單位置生成，兩端的角色 slug 才是這條邊的身分。
    assert.match(edges[1].value.id, /^rel-\d{4}$/u);
  });

  it("wraps a plain secret into Character.HoldingSecret.fact_id", () => {
    const document = snapshot.projectCharacterSnapshot(fullState(), { volume: 1, chapter: 12 });
    const secrets = entriesOf(document, "Character.HoldingSecret");
    assert.deepEqual(secrets.map((item) => item.value.fact_id), ["她從未簽下那份調令", "錄音檔其實是她拍的"]);
    // State 的 secrets 是字串，而那個 class 的必填欄位就是 fact_id：值放到那裡，不另造文字。
    const character = jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data"))["oh-story/module/character/v1"];
    assert.deepEqual(character.$defs["Character.HoldingSecret"].required, ["fact_id"]);
  });

  it("emits the single-object sections exactly once, verbatim", () => {
    const state = fullState();
    const document = snapshot.projectCharacterSnapshot(state, { volume: 1, chapter: 12 });
    for (const [className, value] of [["Abilities", state.abilities], ["Character.Body", state.body], ["Character.Sexual", state.sexual]]) {
      const items = entriesOf(document, className);
      assert.equal(items.length, 1, className + " 只能有一條");
      assert.deepEqual(items[0].value, value, className);
    }
  });

  it("keeps the scalars in one Character.State entry without losing a value", () => {
    const state = fullState();
    const document = snapshot.projectCharacterSnapshot(state, { volume: 1, chapter: 12 });
    const items = entriesOf(document, "Character.State");
    assert.equal(items.length, 1, "純量段落合成成一條");
    assert.deepEqual(items[0].value, {
      age: 28,
      name: "顧和",
      species_slug: "human",
      health: 70,
      stress: 30,
      life_state: "active",
      life_changed_at: { chapter: 12, story_time: "第三天夜裡" },
      through_chapter: 12,
      profile_revision: "md5:1f4a",
    });
    // 每個被點名的純量欄位都要在這裡，缺一個就是丟值。
    for (const field of snapshot.SCALAR_FIELDS) assert.ok(field in state, "fixture 少了 " + field);
    for (const field of snapshot.SCALAR_FIELDS) assert.ok(field in items[0].value, "投影丢了 " + field);
  });

  it("skips a scalar that has no value instead of writing null", () => {
    const state = { ...minimalState(), through_chapter: 5 };
    delete state.life_state;
    const document = snapshot.projectCharacterSnapshot(state, { volume: 1, chapter: 5 });
    assert.ok(!("life_state" in entriesOf(document, "Character.State")[0].value));
    assert.ok(!("species_slug" in entriesOf(document, "Character.State")[0].value));
  });

  it("produces no entry for an empty or missing section", () => {
    const state = minimalState();
    state.static_traits = [];
    state.dynamic_traits = [];
    state.relations = [];
    state.secrets = [];
    const document = snapshot.projectCharacterSnapshot(state, { volume: 1, chapter: 4 });
    assert.deepEqual(classNames(document), ["Character.HistoryEntry", "Character.State"]);
    // 沒有 body／sexual／abilities 時也不該出現那三條。
    for (const absent of ["Character.Body", "Character.Sexual", "Abilities", "Character.StaticTrait", "Character.DynamicTrait", "Relation.Edge", "Character.HoldingSecret", "Character.Wish"]) {
      assert.deepEqual(entriesOf(document, absent), [], absent);
    }
    assert.deepEqual(validateSnapshot(document), []);
  });
});

describe("snapshot projection: the whole document is a legal Snapshot", () => {
  it("validates against snapshot.schema.json for the minimal and the full state", () => {
    assert.deepEqual(validateSnapshot(snapshot.projectCharacterSnapshot(minimalState(), { volume: 1, chapter: 4 })), []);
    assert.deepEqual(validateSnapshot(snapshot.projectCharacterSnapshot(fullState(), { volume: 3, chapter: 12, revision: 2 })), []);
  });

  it("keeps the documented section order, so a diff between two snapshots stays readable", () => {
    const document = snapshot.projectCharacterSnapshot(fullState(), { volume: 1, chapter: 12 });
    assert.deepEqual(classNames(document), [
      "Character.StaticTrait", "Character.StaticTrait",
      "Character.DynamicTrait",
      "Relation.Edge", "Relation.Edge",
      "Character.HistoryEntry", "Character.HistoryEntry",
      "Character.Wish",
      "Character.HoldingSecret", "Character.HoldingSecret",
      "Abilities", "Character.Body", "Character.Sexual",
      "Character.State",
    ]);
  });
});

describe("snapshot projection: the review ledger is embedded", () => {
  it("embeds one Review entry when a ledger is given", () => {
    const document = snapshot.projectCharacterSnapshot(stateWithReview(), { volume: 1, chapter: 4, review: REVIEW });
    const reviews = entriesOf(document, "Review");
    assert.equal(reviews.length, 1, "一份帳本只內嵌一次");
    assert.deepEqual(reviews[0].value, REVIEW, "內嵌是副本，不增不減");
    assert.deepEqual(validateReview(reviews[0].value), []);
    assert.deepEqual(validateSnapshot(document), []);
  });

  it("embeds nothing when no ledger is given", () => {
    const document = snapshot.projectCharacterSnapshot(stateWithReview(), { volume: 1, chapter: 4 });
    assert.deepEqual(entriesOf(document, "Review"), []);
  });

  it("CLI reads .story/reviews/<id>.json when the state has review_id", () => {
    const dir = workspace({
      "gu-he.json": stateWithReview(),
      ".story/reviews/gu-he.json": { schema_version: 1, kind: "review", id: "gu-he", subject: "character:gu-he", ...REVIEW },
    });
    const result = run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--chapter", "4", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(entriesOf(JSON.parse(result.stdout), "Review")[0].value, REVIEW);
  });

  it("CLI --review overrides the path derived from review_id", () => {
    const dir = workspace({
      "gu-he.json": stateWithReview(),
      "other.json": { schema_version: 1, kind: "review", id: "other", subject: "character:gu-he", ...REVIEW },
    });
    const result = run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--chapter", "4", "--review", "other.json", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(entriesOf(JSON.parse(result.stdout), "Review")[0].value, REVIEW);
  });

  it("CLI fails when review_id points to a missing ledger", () => {
    const dir = workspace({ "gu-he.json": stateWithReview() });
    const result = run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--chapter", "4", "--json"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /review/u);
  });
});

describe("snapshot projection: bad input is refused, not guessed", () => {
  it("refuses a state that is not an object", () => {
    for (const value of [null, "x", [], 7]) assert.throws(() => snapshot.projectCharacterSnapshot(value, { volume: 1, chapter: 1 }), TypeError, JSON.stringify(value));
  });

  it("refuses a state without character_id", () => {
    for (const id of [undefined, "", 12]) {
      const state = { ...minimalState(), through_chapter: 4 };
      if (id === undefined) delete state.character_id;
      else state.character_id = id;
      assert.throws(() => snapshot.projectCharacterSnapshot(state, { volume: 1 }), TypeError, JSON.stringify(id));
    }
  });

  it("refuses a volume that is not a positive integer", () => {
    const state = { ...minimalState(), through_chapter: 4 };
    for (const volume of [0, -1, 1.5, "3", undefined, null]) {
      assert.throws(() => snapshot.projectCharacterSnapshot(state, { volume }), TypeError, JSON.stringify(volume));
    }
  });

  it("refuses a chapter when neither the option nor through_chapter has one", () => {
    assert.throws(() => snapshot.projectCharacterSnapshot(minimalState(), { volume: 1 }), TypeError);
    assert.throws(() => snapshot.projectCharacterSnapshot({ ...minimalState(), through_chapter: 0 }, { volume: 1 }), TypeError);
    assert.throws(() => snapshot.projectCharacterSnapshot({ ...minimalState(), through_chapter: 4 }, { volume: 1, chapter: 0 }), TypeError);
  });

  it("refuses a negative revision", () => {
    const state = { ...minimalState(), through_chapter: 4 };
    assert.throws(() => snapshot.projectCharacterSnapshot(state, { volume: 1, revision: -1 }), TypeError);
    assert.throws(() => snapshot.projectCharacterSnapshot(state, { volume: 1, revision: 1.5 }), TypeError);
  });

  it("names the place of a relation or secret it cannot project", () => {
    const noTarget = { ...minimalState(), through_chapter: 4, relations: [{ attitude: 10 }] };
    assert.throws(() => snapshot.projectCharacterSnapshot(noTarget, { volume: 1 }), /state\.relations\[0\]/u);
    const badSecret = { ...minimalState(), through_chapter: 4, secrets: [7] };
    assert.throws(() => snapshot.projectCharacterSnapshot(badSecret, { volume: 1 }), /state\.secrets\[0\]/u);
    const badHistory = { ...minimalState(), through_chapter: 4, history: ["第三章"] };
    assert.throws(() => snapshot.projectCharacterSnapshot(badHistory, { volume: 1 }), /state\.history\[0\]/u);
  });
});

describe("snapshot CLI: project reads a state file and prints a Snapshot", () => {
  it("--json prints the same document the library returns", () => {
    const dir = workspace({ "gu-he.json": fullState() });
    const result = run(dir, ["project", "--file", "gu-he.json", "--volume", "3", "--chapter", "12", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const printed = JSON.parse(result.stdout);
    assert.deepEqual(printed, snapshot.projectCharacterSnapshot(fullState(), { volume: 3, chapter: 12 }));
    assert.deepEqual(validateSnapshot(printed), []);
  });

  it("prints the class counts in text mode", () => {
    const dir = workspace({ "gu-he.json": minimalState() });
    const result = run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--chapter", "4"]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^character:0123456789abcdef 第 1 卷 第 4 章邊界/u);
    assert.match(result.stdout, /^ {2}Relation\.Edge 1 筆$/mu);
    assert.match(result.stdout, /^ {2}Character\.State 1 筆$/mu);
  });

  it("takes the chapter from the state file when --chapter is absent", () => {
    const state = { ...minimalState(), through_chapter: 9 };
    const dir = workspace({ "gu-he.json": state });
    const withFlag = run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--chapter", "4", "--json"]);
    const withoutFlag = run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--json"]);
    assert.equal(withoutFlag.status, 0, withoutFlag.stderr);
    assert.equal(JSON.parse(withoutFlag.stdout).chapter, 9);
    assert.equal(JSON.parse(withFlag.stdout).chapter, 4);
  });

  it("exits 2 with the usage when a required option is missing", () => {
    const dir = workspace({ "gu-he.json": fullState() });
    for (const args of [
      ["project", "--volume", "1"],
      ["project", "--file", "gu-he.json"],
      ["project"],
    ]) {
      const result = run(dir, args);
      assert.equal(result.status, 2, args.join(" "));
      assert.match(result.stderr, /用法：node snapshot\.js project/u);
    }
  });

  it("exits 2 for an unknown subcommand or flag", () => {
    const dir = workspace({ "gu-he.json": fullState() });
    assert.equal(run(dir, ["show", "--file", "gu-he.json", "--volume", "1"]).status, 2);
    assert.equal(run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--out", "x.json"]).status, 2);
  });

  it("exits 1 when the state file cannot be read or the input is refused", () => {
    const dir = workspace({});
    assert.equal(run(dir, ["project", "--file", "nope.json", "--volume", "1"]).status, 1);
    const bad = workspace({ "bad.json": { schema_version: 1, name: "沒有 id" } });
    const result = run(bad, ["project", "--file", "bad.json", "--volume", "1"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /character_id/u);
  });

  it("does not write any file: projecting is read-only", () => {
    const dir = workspace({ "gu-he.json": fullState() });
    const before = readFileSync(join(dir, "gu-he.json"), "utf8");
    assert.equal(run(dir, ["project", "--file", "gu-he.json", "--volume", "1", "--json"]).status, 0);
    assert.equal(readFileSync(join(dir, "gu-he.json"), "utf8"), before);
  });
});
