import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";
import { tmpdir } from "node:os";

/**
 * 審核帳本是一份獨立文件：`.story/reviews/<kind>/<id>.json`，一個帳本一個檔案。
 * world／character／scene-plan 不再自己帶帳本，只在 `sections.review_id` 放一個
 * Ref（`review:<id>`）指向它。兩條作者定的規則不變：
 *   1. 生成前要讀被否決的決定與它的 reason，同一個壞點子不提第二次。
 *   2. 候選與決定只追加；只有作者能編輯或撤回。
 * 落盤只有一份決定：`decisions` 是以候選 slug 為鍵的映射（沒有候選的作者直寫決定
 * 用自己的 id 當鍵）。`accepted` 與 `rejected` 不是儲存，而是 `listsOf` 按 `seq`
 * 投影出的讀取視圖，所以測試要分清「檔裡存了什麼」與「視圖看到什麼」。
 */

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { listsOf } = require(resolve("packages/knowledge/oh-story/shared/scripts/review-ledger.js"));
const mintXTag = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/x-tag.js")).mintXTag;
const CLI = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const core = read("packages/knowledge/oh-story/shared/references/data/core.schema.json");
const world = read("packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json");
const character = read("packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json");
const scenePlan = read("packages/knowledge/oh-story/skills/story-proposal/references/data/scene-plan.schema.json");
const faction = read("packages/knowledge/oh-story/skills/story-proposal/references/data/faction.schema.json");
const premise = read("packages/knowledge/oh-story/skills/story-proposal/references/data/premise.schema.json");
const synopsis = read("packages/knowledge/oh-story/skills/story-proposal/references/data/synopsis.schema.json");
const proseStyle = read("packages/knowledge/oh-story/skills/story-proposal/references/data/prose-style.schema.json");
const visualSetting = read("packages/knowledge/oh-story/skills/story-proposal/references/data/visual-setting.schema.json");
const imagePromptSet = read("packages/knowledge/oh-story/skills/story-proposal/references/data/image-prompt-set.schema.json");
const bookOutline = read("packages/knowledge/oh-story/skills/story-proposal/references/data/book-outline.schema.json");
const volumeOutline = read("packages/knowledge/oh-story/skills/story-proposal/references/data/volume-outline.schema.json");
const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };

const reviewModule = refs["oh-story/module/review/v1"];
const characterModule = refs["oh-story/module/character/v1"];
const LEDGER_ID = "world-w1";
const SUBJECT = "world:w1";
/** 契約上的位置：一個帳本一個檔案，檔名就是帳本 id。 */
const LEDGER_DIR = ".story/reviews";
const LEDGER_FILE = LEDGER_DIR + "/" + LEDGER_ID + ".json";
/** 設定文件指向帳本的那個 Ref：review: 加帳本 id。 */
const REVIEW_REF = "review:" + LEDGER_ID;

/** Validate a copy of `value` with one key removed, so "required" rules are really tested. */
const missing = (defName, value, key) => {
  const copy = JSON.parse(JSON.stringify(value));
  delete copy[key];
  const doc = Object.values(refs).find((item) => item.$defs?.[defName]);
  return jsonSchema.validate(doc.$defs[defName], copy, doc, "$", refs);
};

const workspaces = [];
function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "review-contract-"));
  workspaces.push(dir);
  for (const [name, value] of Object.entries(files)) {
    const target = join(dir, name);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(value, null, 2) + "\n");
  }
  return dir;
}
function run(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
}
const readFrom = (dir, name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const textOf = (dir, name) => readFileSync(join(dir, name), "utf8");
const createArgs = (spec = {}, extra = []) => ["create", "--review", spec.review ?? LEDGER_FILE, "--id", spec.id ?? LEDGER_ID, "--subject", spec.subject ?? SUBJECT, ...extra];
const appendArgs = (itemFile, to, extra = []) => ["append", "--review", LEDGER_FILE, "--item", itemFile, "--to", to, ...extra];
const listArgs = (extra = []) => ["list", "--review", LEDGER_FILE, ...extra];

// --- 三份採用者的文件骨架（都要能通過自己的 schema，才看得出 review_id 有沒有破坏它們） ---
const WORLD = () => ({
  schema_version: 1,
  kind: "world",
  id: "1236187cd569d7d7",
  sections: { logline: { text: "一座把沉默當貨幣的城市。" }, notes: { text: "作者備註。" } },
});
const SCENE_DOC = () => ({
  schema_version: 1,
  kind: "scene-plan",
  id: "1",
  sections: { scenes: [{ viewpoint_id: "character:aya", want: "她知道有人在等" }] },
});
const CHARACTER_DOC = () => ({
  schema_version: 1,
  kind: "character",
  id: "0123456789abcdef",
  sections: { identity: { name: "甲", age: 20 } },
});
const FACTION_DOC = () => ({
  schema_version: 1,
  kind: "faction",
  id: "0f1e2d3c4b5a6978",
  sections: { identity: { name: "江戸氏" } },
});
const PREMISE_DOC = () => ({ schema_version: 1, kind: "premise", id: "1111111111111111", sections: { notes: { text: "備註。" } } });
const SYNOPSIS_DOC = () => ({ schema_version: 1, kind: "synopsis", id: "2222222222222222", sections: { notes: { text: "備註。" } } });
const PROSE_STYLE_DOC = () => ({ schema_version: 1, kind: "prose-style", id: "3333333333333333", sections: { notes: { text: "備註。" } } });
const VISUAL_SETTING_DOC = () => ({ schema_version: 1, kind: "visual-setting", id: "4444444444444444", sections: { notes: { text: "備註。" } } });
const IMAGE_PROMPT_SET_DOC = () => ({ schema_version: 1, kind: "image-prompt-set", id: "5555555555555555", sections: { notes: { text: "備註。" } } });
const BOOK_OUTLINE_DOC = () => ({ schema_version: 1, kind: "book-outline", id: null, sections: { notes: { text: "備註。" } } });
const VOLUME_OUTLINE_DOC = () => ({ schema_version: 1, kind: "volume-outline", id: "1", sections: { notes: { text: "備註。" } } });

// --- 帳本條目 ---
const CANDIDATE = { id: "silence-law", target: "world:w1#laws", created_at: "2026-12-16T00:00:00Z", source: "prompt/01.md", content: { statement: "沉默法草案。" } };
const ACCEPTED = { id: "coin-law", target: "world:w1#laws", accepted_at: "2026-12-16T01:00:00Z", content: { statement: "沉默可以抵債。" } };
const REJECTED = { id: "mute-trade", target: "world:w1#laws", rejected_at: "2026-12-16T02:00:00Z", reason: "與現行的沉默法重複", content: { statement: "一切以硬幣計價。" } };

/**
 * 把一份 Candidate.Accepted / Candidate.Rejected 形狀的條目寫成落盤的 Decision。
 * 鍵是它認領的候選 slug，沒有候選的作者直寫決定用自己的 id；`seq` 保留原本的順序。
 */
function decisionOf(entry, seq, key) {
  const accept = entry.accepted_at !== undefined;
  const decision = {
    id: entry.id,
    outcome: accept ? "accept" : "reject",
    decided_at: accept ? entry.accepted_at : entry.rejected_at,
    target: entry.target,
    content: entry.content,
    seq,
  };
  if (key === undefined) key = entry.candidate_slug ?? entry.id;
  if (entry.volume !== undefined) decision.volume = entry.volume;
  if (!accept) decision.reason = entry.reason;
  return [key, decision];
}
/** 依序把條目寫成 decisions 映射：seq 就是傳入的順序。 */
const decisionMap = (...items) => Object.fromEntries(items.map((item, index) => decisionOf(item, index + 1)));

/** 一份空帳本：create 的產物，也是追加前的起點。 */
const emptyLedger = (overrides = {}) => ({
  schema_version: 1,
  kind: "review",
  id: LEDGER_ID,
  subject: SUBJECT,
  raw_inputs: [],
  candidates: [],
  decisions: {},
  ...overrides,
});
/** 候選與兩份決定都落盤的帳本：一個候選、一份接受、一份否決。 */
const fullLedger = () => emptyLedger({
  candidates: [CANDIDATE],
  decisions: decisionMap(ACCEPTED, REJECTED),
});
/** 建立一份帳本，再把 item 檔放進去；回傳工作目錄。 */
function withLedger(files = {}) {
  const dir = workspace(files);
  const result = run(dir, createArgs());
  assert.equal(result.status, 0, result.stderr);
  return dir;
}

after(() => {
  for (const dir of workspaces) rmSync(dir, { recursive: true, force: true });
});

describe("Review.Document is the ledger file", () => {
  const validate = (defName, value) => jsonSchema.validate(reviewModule.$defs[defName], value, reviewModule, "$", refs);

  it("a filled and an empty ledger both validate as Review.Document", () => {
    assert.deepEqual(validate("Review.Document", emptyLedger()), []);
    assert.deepEqual(validate("Review.Document", fullLedger()), []);
  });

  it("Review.Document requires the envelope and the subject, and is not the bare fragment", () => {
    for (const key of ["schema_version", "kind", "id", "subject", "raw_inputs", "candidates", "decisions"]) {
      assert.ok(missing("Review.Document", fullLedger(), key).some((item) => new RegExp(key).test(item)), key + " 缺了該被擋下");
    }
    assert.ok(validate("Review.Document", { ...fullLedger(), kind: "review-ledger" }).some((item) => /kind/.test(item)));
    assert.ok(validate("Review.Document", { ...fullLedger(), schema_version: 2 }).some((item) => /schema_version/.test(item)));
    assert.ok(validate("Review.Document", { ...fullLedger(), id: "大寫 ID" }).some((item) => /id/.test(item)));
    assert.ok(validate("Review.Document", { ...fullLedger(), subject: "world w1" }).some((item) => /subject/.test(item)));
    // 沒有 envelope 的舊片段不再是一份主帳。
    assert.ok(validate("Review.Document", { raw_inputs: [], candidates: [], decisions: {} }).length > 0);
    // 片段本身仍是開放的：Snapshot 要在卷邊界內嵌唯讀副本。
    assert.deepEqual(validate("Review", fullLedger()), []);
    assert.equal(reviewModule.$defs.Review["x-fragment"], true);
  });

  it("the stored lists keep the entry rules", () => {
    // 落盤的兩份清單：候選照 Candidate，決定映射的值照 Decision。
    assert.equal(reviewModule.$defs.Review.properties.candidates.items.$ref, "oh-story/module/review/v1#/$defs/Candidate");
    assert.ok(typeof reviewModule.$defs.Review.properties.candidates.description === "string");
    assert.equal(reviewModule.$defs.Review.properties.decisions.additionalProperties.$ref, "oh-story/module/review/v1#/$defs/Review.Decision");
    assert.ok(typeof reviewModule.$defs.Review.properties.decisions.description === "string");
    // accepted／rejected 不再是 Review 片段的欄位：它們只是視圖。
    assert.equal(reviewModule.$defs.Review.properties.accepted, undefined);
    assert.equal(reviewModule.$defs.Review.properties.rejected, undefined);
    assert.ok(!(reviewModule.$defs.Review.required ?? []).includes("accepted"));
    assert.ok(!(reviewModule.$defs.Review.required ?? []).includes("rejected"));
    // 決定只存一份：reject 一定要有 reason；accept 也寫不出第二種表態。
    const acceptedDecision = fullLedger().decisions[ACCEPTED.id];
    const rejectedDecision = fullLedger().decisions[REJECTED.id];
    assert.deepEqual(validate("Review.Decision", acceptedDecision), []);
    assert.deepEqual(validate("Review.Decision", rejectedDecision), []);
    assert.ok(validate("Review.Decision", { ...rejectedDecision, reason: undefined }).some((item) => /reason/.test(item)), "reject 缺 reason 該被擋下");
    assert.ok(validate("Review.Decision", { ...rejectedDecision, reason: "" }).some((item) => /reason/.test(item)));
    assert.ok(validate("Review.Decision", { ...acceptedDecision, reason: undefined }).length > 0, "accept 的決定也寫不出第二種表態");
    for (const key of ["outcome", "decided_at", "target", "content", "seq"]) {
      assert.ok(missing("Review.Decision", rejectedDecision, key).some((item) => new RegExp(key).test(item)), key + " 缺了該被擋下");
    }
    assert.ok(validate("Review.Decision", { ...acceptedDecision, outcome: "maybe" }).length > 0, "outcome 只有 accept／reject");
    assert.ok(validate("Review.Decision", { ...rejectedDecision, extra: 1 }).length > 0, "Decision 不接受額外欄位");
    // 視圖的 $defs 還在，形狀不變：讀者看到的仍是已接受／已否決的條目。
    assert.deepEqual(validate("Candidate.Accepted", ACCEPTED), []);
    assert.deepEqual(validate("Candidate.Rejected", REJECTED), []);
    assert.deepEqual(reviewModule.$defs["Candidate.Accepted"].properties.target.$ref, "oh-story/core/v1#/$defs/Ref");
    // 否決要留住原文與理由：那是下一次生成的輸入。
    for (const key of ["reason", "content", "rejected_at"]) {
      assert.ok(missing("Candidate.Rejected", REJECTED, key).some((item) => new RegExp(key).test(item)), key + " 缺了該被擋下");
    }
    assert.ok(jsonSchema.validate(reviewModule.$defs["Candidate.Rejected"], { ...REJECTED, reason: "" }, reviewModule, "$", refs).length > 0);
    assert.ok(missing("Candidate.Accepted", ACCEPTED, "content").some((item) => /content/.test(item)));
    // 視圖就是決定投影出的那個形狀：兩邊同一個 id、target、content、理由與時刻。
    const views = listsOf(fullLedger());
    assert.deepEqual(validate("Candidate.Accepted", views.accepted[0]), []);
    assert.deepEqual(validate("Candidate.Rejected", views.rejected[0]), []);
  });
});

describe("adopters point at the ledger instead of embedding it", () => {
  it("world, scene-plan, faction, premise, synopsis, prose-style, visual-setting, image-prompt-set, book-outline and volume-outline carry sections.review_id as a Ref naming the ledger file", () => {
    for (const [label, schema] of [["world", world], ["scene-plan", scenePlan], ["faction", faction], ["premise", premise], ["synopsis", synopsis], ["prose-style", proseStyle], ["visual-setting", visualSetting], ["image-prompt-set", imagePromptSet], ["book-outline", bookOutline], ["volume-outline", volumeOutline]]) {
      const sections = schema.properties.sections.properties;
      assert.equal(sections.review, undefined, label + " 不該再有內嵌的 sections.review");
      assert.equal(sections.review_id.$ref, "oh-story/core/v1#/$defs/Ref", label);
      assert.match(sections.review_id.description, /\.story\/reviews\/<kind>\/<id>\.json/u, label);
    }
  });

  it("the character profile in core carries review_id and no embedded review", () => {
    const profile = characterModule.$defs["Character.Profile"].properties.sections.properties;
    assert.equal(profile.review, undefined);
    assert.equal(profile.review_id.$ref, "oh-story/core/v1#/$defs/Ref");
    assert.ok(typeof profile.review_id.description === "string");
    // Character.State 的 review_id 是選填的 Ref。
    assert.equal(characterModule.$defs["Character.State"].properties.review_id.$ref, "oh-story/core/v1#/$defs/Ref");
    assert.ok(!(characterModule.$defs["Character.State"].required ?? []).includes("review_id"));
  });

  it("every adopter stays valid with and without review_id", () => {
    const withRef = (document) => ({ ...document, sections: { ...document.sections, review_id: REVIEW_REF } });
    for (const [label, schema, document] of [["world", world, WORLD()], ["scene-plan", scenePlan, SCENE_DOC()], ["character", character, CHARACTER_DOC()], ["faction", faction, FACTION_DOC()], ["premise", premise, PREMISE_DOC()], ["synopsis", synopsis, SYNOPSIS_DOC()], ["prose-style", proseStyle, PROSE_STYLE_DOC()], ["visual-setting", visualSetting, VISUAL_SETTING_DOC()], ["image-prompt-set", imagePromptSet, IMAGE_PROMPT_SET_DOC()], ["book-outline", bookOutline, BOOK_OUTLINE_DOC()], ["volume-outline", volumeOutline, VOLUME_OUTLINE_DOC()]]) {
      assert.deepEqual(jsonSchema.validate(schema, document, schema, "$", refs), [], label + " 沒有帳本也要有效");
      assert.deepEqual(jsonSchema.validate(schema, withRef(document), schema, "$", refs), [], label + " 指向帳本後也要有效");
    }
  });

  it("an embedded ledger is no longer accepted by an adopter", () => {
    const embedded = { ...WORLD(), sections: { ...WORLD().sections, review: fullLedger() } };
    assert.ok(jsonSchema.validate(world, embedded, world, "$", refs).length > 0);
  });
});

describe("review CLI: create writes the ledger file", () => {
  it("writes an empty Review.Document at .story/reviews/<kind>/<id>.json", () => {
    const dir = workspace();
    const result = run(dir, createArgs());
    assert.equal(result.status, 0, result.stderr);
    const text = textOf(dir, LEDGER_FILE);
    assert.ok(text.endsWith("}\n") && !text.endsWith("\n\n"), "結尾只有一個換行");
    assert.ok(text.includes('\n  "kind": "review",'), "縮排兩格");
    const ledger = JSON.parse(text);
    assert.deepEqual(ledger, emptyLedger());
    assert.deepEqual(ledger.decisions, {}, "空帳本的決定是一份空映射，不是两份空清單");
    assert.deepEqual(jsonSchema.validate(reviewModule.$defs["Review.Document"], ledger, core, "$", refs), []);
  });

  it("refuses a ledger id that is not the file name", () => {
    const dir = workspace();
    const result = run(dir, createArgs({ id: "other-id" }));
    assert.equal(result.status, 1, "檔名必須是 <id>.json");
    assert.match(result.stderr, /other-id\.json/u);
    assert.equal(readdirSync(dir).length, 0, "被拒後不該留下檔案");
  });

  it("refuses an existing file and an unusable id or subject", () => {
    const dir = workspace();
    assert.equal(run(dir, createArgs()).status, 0);
    const bytes = textOf(dir, LEDGER_FILE);
    const again = run(dir, createArgs());
    assert.equal(again.status, 1);
    assert.match(again.stderr, /已存在/u);
    assert.equal(textOf(dir, LEDGER_FILE), bytes, "已存在的帳本一個字都不動");

    assert.equal(run(dir, createArgs({ id: "W1", review: ".story/reviews/W1.json" })).status, 1, "id 要是 slug");
    assert.equal(run(dir, createArgs({ id: "w-2", review: ".story/reviews/w-2.json", subject: "world w1" })).status, 1, "subject 要是 Ref");
    assert.deepEqual(readdirSync(join(dir, LEDGER_DIR)), [LEDGER_ID + ".json"], "被拒的 create 不該留下檔案");
  });
});

describe("review CLI: append only", () => {
  it("appends a candidate, an accepted and a rejected entry and keeps the text result", () => {
    const dir = withLedger({ "item-c.json": CANDIDATE, "item-a.json": ACCEPTED, "item-r.json": REJECTED });
    for (const [to, item, total] of [["candidate", "item-c.json", 1], ["accepted", "item-a.json", 1], ["rejected", "item-r.json", 1]]) {
      const result = run(dir, appendArgs(item, to));
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, new RegExp(`^appended ${to} \\(${total} total\\)$`, "m"));
    }
    const ledger = readFrom(dir, LEDGER_FILE);
    assert.deepEqual(ledger.candidates, [CANDIDATE]);
    // 三份清單只有一份是落盤的：決定按追加順序寫進 decisions，seq 記錄先後。
    assert.deepEqual(Object.keys(ledger.decisions), [ACCEPTED.id, REJECTED.id]);
    assert.deepEqual(ledger.decisions[ACCEPTED.id], {
      id: ACCEPTED.id, outcome: "accept", decided_at: ACCEPTED.accepted_at,
      target: ACCEPTED.target, content: ACCEPTED.content, seq: 1,
    });
    assert.deepEqual(ledger.decisions[REJECTED.id], {
      id: REJECTED.id, outcome: "reject", decided_at: REJECTED.rejected_at,
      target: REJECTED.target, content: REJECTED.content, seq: 2, reason: REJECTED.reason,
    });
    assert.deepEqual(listsOf(ledger).accepted, [ACCEPTED], "接受視圖與原條目逐欄相同");
    assert.deepEqual(listsOf(ledger).rejected, [REJECTED], "否決視圖與原條目逐欄相同");
    assert.deepEqual(jsonSchema.validate(reviewModule.$defs["Review.Document"], ledger, core, "$", refs), [], "追加後的帳本要是有效的 Review.Document");
  });

  it("appends the author's raw words and a candidate that cites them", () => {
    const raw = { id: "raw-1", at: "2026-12-20T00:00:00Z", text: "露乳是敬意的表現，不是羞辱。", source: "雜項_發想.md 行 36" };
    const citing = { ...CANDIDATE, id: "cite-raw", from_raw_input_ids: ["raw-1"], reason: "作者原話的直接推論" };
    const dir = withLedger({ "raw.json": raw, "cite.json": citing });
    assert.equal(run(dir, appendArgs("raw.json", "raw-input")).status, 0);
    assert.equal(run(dir, appendArgs("cite.json", "candidate")).status, 0);
    const ledger = readFrom(dir, LEDGER_FILE);
    assert.deepEqual(ledger.raw_inputs, [raw]);
    assert.deepEqual(ledger.candidates, [citing]);
    assert.deepEqual(jsonSchema.validate(reviewModule.$defs["Review.Document"], ledger, core, "$", refs), []);
  });

  it("refuses a raw input without text or with an unknown key", () => {
    const dir = withLedger({
      "no-text.json": { id: "raw-2", at: "2026-12-20T00:00:00Z" },
      "extra.json": { id: "raw-3", at: "2026-12-20T00:00:00Z", text: "原文", mood: "calm" },
    });
    assert.equal(run(dir, appendArgs("no-text.json", "raw-input")).status, 1);
    assert.equal(run(dir, appendArgs("extra.json", "raw-input")).status, 1);
    assert.deepEqual(readFrom(dir, LEDGER_FILE).raw_inputs, []);
  });

  it("keeps every entry already in the file and only adds one", () => {
    const dir = withLedger({ "item-c.json": CANDIDATE, "item-a.json": ACCEPTED, "item-r.json": REJECTED });
    assert.equal(run(dir, appendArgs("item-a.json", "accepted")).status, 0);
    assert.equal(run(dir, appendArgs("item-r.json", "rejected")).status, 0);
    const before = readFrom(dir, LEDGER_FILE);
    const result = run(dir, [...appendArgs("item-c.json", "candidate"), "--json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      file: LEDGER_FILE,
      id: LEDGER_ID,
      to: "candidate",
      appended: 1,
      counts: { candidate: 1, accepted: 1, rejected: 1, "raw-input": 0 },
    });
    const after = readFrom(dir, LEDGER_FILE);
    // 決定只存在 decisions 裡：追加候選不能動到任何一份決定。
    assert.deepEqual(after.decisions, before.decisions, "決定一份都不動");
    assert.deepEqual(listsOf(after).accepted, listsOf(before).accepted);
    assert.deepEqual(listsOf(after).rejected, listsOf(before).rejected);
    assert.deepEqual(after.candidates, [CANDIDATE]);
    // 帳本的身分段落也沒被改寫。
    for (const key of ["schema_version", "kind", "id", "subject", "raw_inputs"]) {
      assert.deepEqual(after[key], before[key], key);
    }
  });

  it("one ledger serves a world, scene-plan or character subject", () => {
    for (const subject of ["world:w1", "scene-plan:1", "character:0123456789abcdef"]) {
      const dir = workspace({ "item-a.json": ACCEPTED });
      assert.equal(run(dir, createArgs({ subject })).status, 0, subject);
      assert.equal(run(dir, appendArgs("item-a.json", "accepted")).status, 0, subject);
      const ledger = readFrom(dir, LEDGER_FILE);
      assert.deepEqual(Object.keys(ledger.decisions), [ACCEPTED.id], subject);
      assert.deepEqual(listsOf(ledger).accepted, [ACCEPTED], subject);
      assert.equal(ledger.subject, subject);
    }
  });

  it("refuses an id that already sits in another list and leaves the file alone", () => {
    const dir = withLedger({ "item-a.json": ACCEPTED });
    assert.equal(run(dir, appendArgs("item-a.json", "accepted")).status, 0);
    const bytes = textOf(dir, LEDGER_FILE);
    for (const to of ["rejected", "candidate"]) {
      const result = run(dir, appendArgs("item-a.json", to));
      assert.equal(result.status, 1, to);
      assert.match(result.stderr, new RegExp("decisions\\[" + ACCEPTED.id + "\\]"), to + " 要點名它在哪裡");
      assert.equal(textOf(dir, LEDGER_FILE), bytes, to + " 被拒後檔案該一個字都不動");
    }
  });

  it("refuses a rejected entry with no reason, and --reason fills it in", () => {
    const noReason = { ...REJECTED };
    delete noReason.reason;
    const dir = withLedger({ "item-r.json": noReason });
    const bytes = textOf(dir, LEDGER_FILE);
    const refused = run(dir, appendArgs("item-r.json", "rejected"));
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /reason/u);
    assert.equal(textOf(dir, LEDGER_FILE), bytes);

    const filled = run(dir, appendArgs("item-r.json", "rejected", ["--reason", "與現行的沉默法重複"]));
    assert.equal(filled.status, 0, filled.stderr);
    const stored = readFrom(dir, LEDGER_FILE).decisions[REJECTED.id];
    // 否決要留住原文與理由。
    assert.deepEqual(stored, {
      id: noReason.id, outcome: "reject", decided_at: noReason.rejected_at,
      target: noReason.target, content: noReason.content, seq: 1, reason: "與現行的沉默法重複",
    });
  });

  it("refuses an item that is not a valid entry", () => {
    const dir = withLedger({
      "item-no-time.json": { id: "keep-silent", target: "world:w1#laws", content: {} },
      "item-text.json": "這不是一個物件",
    });
    const missingTime = run(dir, appendArgs("item-no-time.json", "accepted"));
    assert.equal(missingTime.status, 1);
    assert.match(missingTime.stderr, /accepted_at/u);
    assert.equal(run(dir, appendArgs("item-text.json", "candidate")).status, 1);
    assert.deepEqual(readFrom(dir, LEDGER_FILE), emptyLedger(), "被拒的追加不該動到帳本");
  });

  it("refuses a missing ledger with exit 1", () => {
    const dir = workspace({ "item-c.json": CANDIDATE });
    const result = run(dir, appendArgs("item-c.json", "candidate"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /讀不到/u);
  });

  it("uses exit 2 for usage errors and writes nothing", () => {
    const dir = withLedger({ "item-c.json": CANDIDATE });
    const bytes = textOf(dir, LEDGER_FILE);
    const cases = [
      ["unknown --to", appendArgs("item-c.json", "final")],
      ["missing --review", ["append", "--item", "item-c.json", "--to", "candidate"]],
      ["missing --item", ["append", "--review", LEDGER_FILE, "--to", "candidate"]],
      ["missing --to", ["append", "--review", LEDGER_FILE, "--item", "item-c.json"]],
      ["no subcommand", ["--review", LEDGER_FILE, "--item", "item-c.json", "--to", "candidate"]],
      ["unknown subcommand", ["withdraw", "--review", LEDGER_FILE, "--item", "item-c.json", "--to", "accepted"]],
      ["unknown flag", [...appendArgs("item-c.json", "candidate"), "--withdraw-first"]],
      ["--reason on a non-rejected target", [...appendArgs("item-c.json", "accepted"), "--reason", "不該用在 accepted"]],
      ["create missing --id", ["create", "--review", ".story/reviews/new.json", "--subject", SUBJECT]],
      ["create missing --subject", ["create", "--review", ".story/reviews/new.json", "--id", LEDGER_ID]],
    ];
    for (const [label, args] of cases) {
      const result = run(dir, args);
      assert.equal(result.status, 2, label + " 該是參數錯誤：" + result.stderr);
      assert.match(result.stderr, /用法：node review\.js/u);
    }
    assert.equal(textOf(dir, LEDGER_FILE), bytes);
    assert.deepEqual(readdirSync(join(dir, LEDGER_DIR)), [LEDGER_ID + ".json"]);
  });

  it("writes atomically: parseable, two-space indent, one trailing newline, no temporary file", () => {
    const dir = withLedger({ "item-a.json": ACCEPTED });
    assert.equal(run(dir, appendArgs("item-a.json", "accepted")).status, 0);
    const text = textOf(dir, LEDGER_FILE);
    assert.ok(text.endsWith("}\n") && !text.endsWith("\n\n"), "結尾只有一個換行");
    assert.ok(text.includes('\n  "subject": ' + JSON.stringify(SUBJECT) + ","), "縮排兩格");
    assert.ok(text.includes('\n    "' + ACCEPTED.id + '": {'), "決定落在 decisions 的鍵下");
    const ledger = JSON.parse(text);
    assert.deepEqual(ledger.decisions[ACCEPTED.id], {
      id: ACCEPTED.id, outcome: "accept", decided_at: ACCEPTED.accepted_at,
      target: ACCEPTED.target, content: ACCEPTED.content, seq: 1,
    });
    assert.deepEqual(readdirSync(join(dir, LEDGER_DIR)), [LEDGER_ID + ".json"]);
  });
});

const VIEW_KEYS = ["subject", "outcome", "reason", "at", "content", "extra"];

describe("list reads the ledger as Decision views", () => {
  it("--json prints one view per entry, in candidates/accepted/rejected order", () => {
    const dir = workspace({ [LEDGER_FILE]: fullLedger() });
    const bytes = textOf(dir, LEDGER_FILE);
    const result = run(dir, listArgs(["--json"]));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const views = JSON.parse(result.stdout);
    assert.deepEqual(views.map((view) => view.outcome), ["pending", "accepted", "rejected"]);
    for (const view of views) assert.deepEqual(Object.keys(view), VIEW_KEYS);
    assert.deepEqual(views[0], {
      subject: CANDIDATE.target, outcome: "pending", reason: null, at: CANDIDATE.created_at,
      content: CANDIDATE.content, extra: { id: CANDIDATE.id, source: CANDIDATE.source },
    });
    assert.deepEqual(views[1], {
      subject: ACCEPTED.target, outcome: "accepted", reason: null, at: ACCEPTED.accepted_at,
      content: ACCEPTED.content, extra: { id: ACCEPTED.id },
    });
    assert.deepEqual(views[2], {
      subject: REJECTED.target, outcome: "rejected", reason: REJECTED.reason, at: REJECTED.rejected_at,
      content: REJECTED.content, extra: { id: REJECTED.id },
    });
    // list 只讀：檔案一個字都不動。
    assert.equal(textOf(dir, LEDGER_FILE), bytes);
  });

  it("prints one line per decision in text mode: outcome subject reason, with - for no reason", () => {
    const result = run(workspace({ [LEDGER_FILE]: fullLedger() }), listArgs());
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trimEnd().split("\n"), [
      "pending " + CANDIDATE.target + " -",
      "accepted " + ACCEPTED.target + " -",
      "rejected " + REJECTED.target + " " + REJECTED.reason,
    ]);
  });

  it("a decided candidate keeps its pending entry but the view names the decision", () => {
    const dir = workspace({
      [LEDGER_FILE]: emptyLedger({
        candidates: [CANDIDATE],
        decisions: decisionMap({ ...ACCEPTED, candidate_slug: CANDIDATE.id }),
      }),
    });
    const views = JSON.parse(run(dir, listArgs(["--json"])).stdout);
    const candidateView = views.find((view) => view.outcome === "pending");
    assert.deepEqual(candidateView.extra.decided_by, { id: ACCEPTED.id, outcome: "accepted" });
  });

  it("an empty ledger prints an empty list, not an error", () => {
    const json = run(workspace({ [LEDGER_FILE]: emptyLedger() }), listArgs(["--json"]));
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), []);
    const text = run(workspace({ [LEDGER_FILE]: emptyLedger() }), listArgs());
    assert.equal(text.status, 0, text.stderr);
    assert.equal(text.stdout, "");
  });

  it("names the place of a broken entry", () => {
    const broken = { id: "x", target: "", outcome: "accept", decided_at: "2026-12-16T00:00:00Z", content: {}, seq: 1 };
    const result = run(workspace({ [LEDGER_FILE]: emptyLedger({ decisions: { x: broken } }) }), listArgs());
    assert.equal(result.status, 1);
    // 壞的決定從 decisions 投影成 accepted 視圖的第一筆：報錯點名的是那個位置與坏處。
    assert.match(result.stderr, /accepted\[0\]/u);
    assert.match(result.stderr, /target/u);
  });

  it("refuses a missing ledger with exit 1", () => {
    const result = run(workspace(), listArgs());
    assert.equal(result.status, 1);
    assert.match(result.stderr, /讀不到/u);
  });

  it("refuses other commands' flags on list with exit 2", () => {
    const dir = workspace({ [LEDGER_FILE]: fullLedger() });
    for (const extra of [["--to", "accepted"], ["--item", "item-x.json"], ["--reason", "x"], ["--id", LEDGER_ID], ["--subject", SUBJECT]]) {
      const result = run(dir, listArgs(extra));
      assert.equal(result.status, 2, extra.join(" "));
      assert.match(result.stderr, /用法：node review\.js/u);
    }
  });
});

describe("review CLI: context and check", () => {
  const RAW_OLD = { id: "raw-1", at: "2026-12-15T00:00:00Z", text: "舊方向", source: null };
  const RAW_NEW = { id: "raw-2", at: "2026-12-16T00:00:00Z", text: "新方向", source: "chat" };
  const ledger = () => emptyLedger({
    raw_inputs: [RAW_OLD, RAW_NEW],
    candidates: [{ ...CANDIDATE, from_raw_input_ids: ["raw-2"] }],
    decisions: decisionMap(ACCEPTED, REJECTED),
  });

  it("splits the author's words into previous and current, and includes accepted and rejected", () => {
    const dir = workspace({ [LEDGER_FILE]: ledger() });
    const json = run(dir, ["context", "--review", LEDGER_FILE, "--json"]);
    assert.equal(json.status, 0, json.stderr);
    const context = JSON.parse(json.stdout);
    assert.deepEqual(context.raw_inputs.previous.map((entry) => entry.id), ["raw-1"]);
    assert.equal(context.raw_inputs.current.id, "raw-2");
    assert.equal(context.accepted.length, 1);
    assert.equal(context.rejected.length, 1);
    const text = run(dir, ["context", "--review", LEDGER_FILE]);
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /不要重提/u);
    assert.match(text.stdout, /與現行的沉默法重複/u);
  });

  it("selects a named raw input and caps history with --limit", () => {
    const dir = workspace({ [LEDGER_FILE]: ledger() });
    const named = JSON.parse(run(dir, ["context", "--review", LEDGER_FILE, "--raw-input", "raw-1", "--json"]).stdout);
    assert.equal(named.raw_inputs.current.id, "raw-1");
    assert.deepEqual(named.raw_inputs.previous.map((entry) => entry.id), ["raw-2"]);
    const capped = JSON.parse(run(dir, ["context", "--review", LEDGER_FILE, "--limit", "1", "--json"]).stdout);
    assert.equal(capped.raw_inputs.previous.length, 1);
    assert.equal(run(dir, ["context", "--review", LEDGER_FILE, "--raw-input", "nope"]).status, 1);
    assert.equal(run(dir, ["context", "--review", LEDGER_FILE, "--limit", "0"]).status, 2);
  });

  it("check passes a well-formed ledger and names what is broken", () => {
    const dir = workspace({ [LEDGER_FILE]: ledger() });
    const ok = run(dir, ["check", "--review", LEDGER_FILE, "--json"]);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.equal(JSON.parse(ok.stdout).ok, true);

    // 同一個 id 跨清單：手改檔案時 append 的防線不會跑。
    const duplicateEntries = decisionMap(ACCEPTED, REJECTED);
    duplicateEntries[REJECTED.id] = { ...duplicateEntries[REJECTED.id], id: ACCEPTED.id };
    writeFileSync(join(dir, LEDGER_FILE), JSON.stringify(emptyLedger({ decisions: duplicateEntries }), null, 2));
    const duplicate = run(dir, ["check", "--review", LEDGER_FILE, "--json"]);
    assert.equal(duplicate.status, 1);
    assert.ok(JSON.parse(duplicate.stdout).errors.some((line) => /id 重複/u.test(line)));

    // 決定重覆用了同一個 seq：投影順序會不確定，也要被點名。
    const sameSeq = decisionMap(ACCEPTED, REJECTED);
    sameSeq[REJECTED.id] = { ...sameSeq[REJECTED.id], seq: 1 };
    writeFileSync(join(dir, LEDGER_FILE), JSON.stringify(emptyLedger({ decisions: sameSeq }), null, 2));
    const seqClash = run(dir, ["check", "--review", LEDGER_FILE, "--json"]);
    assert.equal(seqClash.status, 1);
    assert.ok(JSON.parse(seqClash.stdout).errors.some((line) => /seq 重複/u.test(line)));

    // 候選指回不存在的原話。
    writeFileSync(join(dir, LEDGER_FILE), JSON.stringify(emptyLedger({ candidates: [{ ...CANDIDATE, from_raw_input_ids: ["ghost"] }] }), null, 2));
    const dangling = run(dir, ["check", "--review", LEDGER_FILE, "--json"]);
    assert.equal(dangling.status, 1);
    assert.ok(JSON.parse(dangling.stdout).errors.some((line) => /from_raw_input_ids/u.test(line)));
  });
});

describe("review CLI: a decision settles a candidate", () => {
  const DECISION = {
    id: "dec-silence",
    target: CANDIDATE.target,
    accepted_at: "2026-12-16T03:00:00Z",
    candidate_slug: CANDIDATE.id,
    content: { statement: "沉默法通過。" },
  };

  it("accept keeps the candidate and appends a decision that points at it", () => {
    const dir = withLedger({ "item-c.json": CANDIDATE, "item-d.json": DECISION });
    assert.equal(run(dir, appendArgs("item-c.json", "candidate")).status, 0);
    const accepted = run(dir, appendArgs("item-d.json", "accepted"));
    assert.equal(accepted.status, 0, accepted.stderr);
    const ledger = readFrom(dir, LEDGER_FILE);
    assert.equal(ledger.candidates.length, 1, "候選不被搬走或改寫");
    // 檔裡只有一份決定，鍵就是它表態的候選 slug。
    assert.deepEqual(Object.keys(ledger.decisions), [CANDIDATE.id]);
    assert.equal(ledger.decisions[CANDIDATE.id].id, DECISION.id);
    assert.equal(ledger.decisions[CANDIDATE.id].outcome, "accept");
    // 被候選認領這件事由鍵推出來，所以視圖仍然點名候選。
    assert.equal(listsOf(ledger).accepted[0].candidate_slug, CANDIDATE.id);
    assert.equal(run(dir, ["check", "--review", LEDGER_FILE]).status, 0);
  });

  it("refuses a second decision for the same candidate", () => {
    const dir = withLedger({
      "item-c.json": CANDIDATE,
      "item-d.json": DECISION,
      "item-r.json": { ...REJECTED, id: "dec-2", candidate_slug: CANDIDATE.id, target: CANDIDATE.target },
    });
    assert.equal(run(dir, appendArgs("item-c.json", "candidate")).status, 0);
    assert.equal(run(dir, appendArgs("item-d.json", "accepted")).status, 0);
    const again = run(dir, appendArgs("item-r.json", "rejected"));
    assert.equal(again.status, 1);
    assert.match(again.stderr, /已經有決定/u);
  });

  it("refuses a decision whose target differs from its candidate", () => {
    const dir = withLedger({ "item-c.json": CANDIDATE, "item-d.json": { ...DECISION, target: "world:w1#other" } });
    assert.equal(run(dir, appendArgs("item-c.json", "candidate")).status, 0);
    assert.equal(run(dir, appendArgs("item-d.json", "accepted")).status, 1);
  });

  it("flags a hand-edited dangling decision, and a duplicate decision cannot be written at all", () => {
    // 一個候選最多一個決定：decisions 的鍵就是它表態的候選，同一份物件裡寫不出第二筆。
    const settling = decisionOf(DECISION, 1, CANDIDATE.id);
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ candidates: [CANDIDATE], decisions: Object.fromEntries([settling]) }) });
    const single = JSON.parse(run(dir, ["check", "--review", LEDGER_FILE, "--json"]).stdout);
    assert.deepEqual(single.errors, [], "一筆決定認領一個候選是乾淨的帳本");
    const second = decisionOf({ ...REJECTED, id: "dec-2", target: CANDIDATE.target }, 2, CANDIDATE.id);
    const overwritten = JSON.parse(JSON.stringify(emptyLedger({ candidates: [CANDIDATE], decisions: Object.fromEntries([settling, second]) })));
    assert.equal(Object.keys(overwritten.decisions).length, 1, "同一個候選的第二次決定寫不出第二個鍵");
    assert.deepEqual(overwritten.decisions[CANDIDATE.id], second[1], "手改只能覆寫那一個鍵，不會多出重複決定");

    // 一個指向不存在候選的決定：鍵既不是候選 slug，也不等於決定 id。
    const danglingDecision = decisionOf(DECISION, 1, "ghost");
    writeFileSync(join(dir, LEDGER_FILE), JSON.stringify(emptyLedger({ decisions: Object.fromEntries([danglingDecision]) }), null, 2));
    const dangling = JSON.parse(run(dir, ["check", "--review", LEDGER_FILE, "--json"]).stdout);
    assert.ok(dangling.errors.some((line) => /decisions\[ghost\] 既不是候選 slug，鍵也不等於決定 id/u.test(line)), JSON.stringify(dangling.errors));
  });
});

describe("review CLI: decide writes the decision for a candidate", () => {
  function withCandidate() {
    const dir = withLedger({ "item-c.json": CANDIDATE });
    assert.equal(run(dir, appendArgs("item-c.json", "candidate")).status, 0);
    return dir;
  }
  const decideArgs = (extra = []) => ["decide", "--review", LEDGER_FILE, "--candidate", CANDIDATE.id, "--id", "dec-1", ...extra];

  it("accept copies target and content, keeps the candidate, and passes check", () => {
    const dir = withCandidate();
    const result = run(dir, decideArgs(["--decision", "accept"]));
    assert.equal(result.status, 0, result.stderr);
    const ledger = readFrom(dir, LEDGER_FILE);
    assert.equal(ledger.candidates.length, 1, "候選留在原處");
    const stored = ledger.decisions[CANDIDATE.id];
    assert.equal(stored.id, "dec-1");
    assert.equal(stored.outcome, "accept");
    assert.equal(stored.target, CANDIDATE.target);
    assert.deepEqual(stored.content, CANDIDATE.content);
    assert.equal(typeof stored.decided_at, "string");
    assert.equal(stored.seq, 1);
    assert.equal(listsOf(ledger).accepted[0].candidate_slug, CANDIDATE.id);
    assert.equal(run(dir, ["check", "--review", LEDGER_FILE]).status, 0);
  });

  it("reject needs a reason and keeps it with the content", () => {
    const dir = withCandidate();
    assert.equal(run(dir, decideArgs(["--decision", "reject"])).status, 2, "沒有理由就是參數錯誤");
    const rejected = run(dir, decideArgs(["--decision", "reject", "--reason", "與沉默法重複"]));
    assert.equal(rejected.status, 0, rejected.stderr);
    const stored = readFrom(dir, LEDGER_FILE).decisions[CANDIDATE.id];
    assert.equal(stored.outcome, "reject");
    assert.equal(stored.reason, "與沉默法重複");
    assert.deepEqual(stored.content, CANDIDATE.content);
  });

  it("refuses an unknown candidate, a second decision and an accept with a reason", () => {
    const dir = withCandidate();
    assert.equal(run(dir, ["decide", "--review", LEDGER_FILE, "--candidate", "ghost", "--id", "dec-x", "--decision", "accept"]).status, 1);
    assert.equal(run(dir, decideArgs(["--decision", "accept"])).status, 0);
    assert.equal(run(dir, decideArgs(["--decision", "accept", "--id", "dec-2"])).status, 1, "一個候選只有一個決定");
    assert.equal(run(dir, decideArgs(["--decision", "accept", "--id", "dec-3", "--reason", "x"])).status, 2, "accept 不收 reason");
  });
});

describe("review CLI: pool projects the accepted value per target", () => {
  const SECOND = { id: "coin-law-2", target: "world:w1#laws", accepted_at: "2026-12-16T02:00:00Z", content: { statement: "第二版。" } };
  const OTHER = { id: "heir-law", target: "world:w1#heirs", accepted_at: "2026-12-16T03:00:00Z", content: { statement: "繼承法。" } };

  it("groups by target and current is the last of accepted and undecided candidates", () => {
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ candidates: [CANDIDATE], decisions: decisionMap(ACCEPTED, SECOND, OTHER, REJECTED) }) });
    const result = run(dir, ["pool", "--review", LEDGER_FILE, "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const pool = JSON.parse(result.stdout).targets;
    assert.deepEqual(Object.keys(pool), ["world:w1#laws", "world:w1#heirs"]);
    assert.equal(pool["world:w1#laws"].accepted_pool.length, 2);
    // 投影先排 accepted 再排未決候選，所以待決候選是 current，直到被否決。
    assert.deepEqual(pool["world:w1#laws"].current, CANDIDATE.content);
    assert.equal(pool["world:w1#laws"].current_source, "candidate");
    assert.equal(pool["world:w1#laws"].candidates.length, 1);
    assert.equal(pool["world:w1#laws"].rejected.length, 1);
    assert.deepEqual(pool["world:w1#heirs"].current, OTHER.content);
    assert.equal(pool["world:w1#heirs"].current_source, "accepted");
  });

  it("a decided candidate moves from candidates to decided", () => {
    const dir = workspace({
      [LEDGER_FILE]: emptyLedger({
        candidates: [CANDIDATE],
        decisions: decisionMap({ ...ACCEPTED, candidate_slug: CANDIDATE.id }),
      }),
    });
    const section = JSON.parse(run(dir, ["pool", "--review", LEDGER_FILE, "--json"]).stdout).targets[CANDIDATE.target];
    assert.deepEqual(section.candidates, []);
    assert.deepEqual(section.decided, [{ candidate: CANDIDATE.id, decision: ACCEPTED.id, outcome: "accepted" }]);
    assert.deepEqual(section.current, ACCEPTED.content);
  });

  it("filters one target and prints the empty case", () => {
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ decisions: decisionMap(ACCEPTED, OTHER) }) });
    const one = JSON.parse(run(dir, ["pool", "--review", LEDGER_FILE, "--target", ACCEPTED.target, "--json"]).stdout).targets;
    assert.deepEqual(Object.keys(one), [ACCEPTED.target]);
    const none = JSON.parse(run(dir, ["pool", "--review", LEDGER_FILE, "--target", "world:ghost", "--json"]).stdout).targets;
    assert.deepEqual(none, {});
    const empty = run(workspace({ [LEDGER_FILE]: emptyLedger() }), ["pool", "--review", LEDGER_FILE]);
    assert.equal(empty.status, 0);
    assert.match(empty.stdout, /沒有條目/u);
  });
});

describe("review CLI: project builds a document from the ledger", () => {
  const LAW = { id: "law-1", target: "world:w1#laws", accepted_at: "2026-12-16T01:00:00Z", content: [{ id: "law-a", text: "沉默可以抵債。" }] };
  const PENDING = { id: "mechanic-1", target: "world:w1#mechanics", created_at: "2026-12-16T02:00:00Z", source: null, content: { text: "候選機制" } };
  const REJECTED_LAW = { id: "law-2", target: "world:w1#laws", rejected_at: "2026-12-16T03:00:00Z", reason: "重複", content: [{ id: "law-b", text: "不要這個" }] };

  it("projects the last entry per section and keeps base sections that have none", () => {
    const base = { schema_version: 1, kind: "world", id: "w1", sections: { logline: { text: "一句話" }, laws: [{ id: "old" }] } };
    const dir = workspace({
      [LEDGER_FILE]: emptyLedger({ candidates: [PENDING], decisions: decisionMap(LAW, REJECTED_LAW) }),
      "base.json": base,
    });
    const result = run(dir, ["project", "--review", LEDGER_FILE, "--base", "base.json", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const { document, source } = JSON.parse(result.stdout);
    assert.equal(document.kind, "world");
    assert.equal(document.id, "w1");
    assert.deepEqual(document.sections.laws, LAW.content);
    assert.deepEqual(document.sections.mechanics, PENDING.content);
    assert.deepEqual(document.sections.logline, base.sections.logline);
    assert.deepEqual(source, { laws: "accepted", mechanics: "candidate" });
  });

  it("does not project a candidate that already has a decision", () => {
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ candidates: [CANDIDATE], decisions: decisionMap({ ...ACCEPTED, candidate_slug: CANDIDATE.id }) }) });
    const { document, source } = JSON.parse(run(dir, ["project", "--review", LEDGER_FILE, "--json"]).stdout);
    assert.deepEqual(source, { laws: "accepted" });
    assert.deepEqual(document.sections.laws, ACCEPTED.content);
  });

  it("--out writes the projected document", () => {
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ decisions: decisionMap(LAW) }) });
    const result = run(dir, ["project", "--review", LEDGER_FILE, "--out", "world.json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(readFrom(dir, "world.json").sections.laws, LAW.content);
  });

  it("--out materializes accepted and undecided candidates, skipping only rejected", () => {
    const base = { schema_version: 1, kind: "world", id: "w1", sections: { mechanics: { text: "舊值" } } };
    const dir = workspace({
      [LEDGER_FILE]: emptyLedger({ candidates: [PENDING], decisions: decisionMap(LAW) }),
      "base.json": base,
    });
    const result = run(dir, ["project", "--review", LEDGER_FILE, "--base", "base.json", "--out", "world.json"]);
    assert.equal(result.status, 0, result.stderr);
    const written = readFrom(dir, "world.json");
    assert.deepEqual(written.sections.laws, LAW.content);
    assert.deepEqual(written.sections.mechanics, PENDING.content, "未決候選就是現在的工作值");
  });
});

describe("review CLI: volume summary and batch settle", () => {
  const V1 = { ...CANDIDATE, id: "law-v1", volume: 1 };
  const V1B = { ...CANDIDATE, id: "law-v1b", volume: 1 };
  const V2 = { ...CANDIDATE, id: "law-v2", volume: 2 };
  const ACC = { ...ACCEPTED, id: "acc-v1", volume: 1, candidate_slug: "law-v1" };
  const REJ = { ...REJECTED, id: "rej-v2", volume: 2 };

  it("summary filters by the entry's own volume", () => {
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ candidates: [V1, V1B, V2], decisions: decisionMap(ACC, REJ) }) });
    const all = JSON.parse(run(dir, ["summary", "--review", LEDGER_FILE, "--json"]).stdout);
    assert.deepEqual(all.totals, { pending: 2, accepted: 1, rejected: 1 });
    const one = JSON.parse(run(dir, ["summary", "--review", LEDGER_FILE, "--volume", "1", "--json"]).stdout);
    assert.deepEqual(one.totals, { pending: 1, accepted: 1, rejected: 0 });
    const text = run(dir, ["summary", "--review", LEDGER_FILE]);
    assert.match(text.stdout, /卷末摘要/u);
    assert.match(text.stdout, /law-v1b/u);
  });

  it("settle accepts every pending candidate on one target and keeps the ledger valid", () => {
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ candidates: [V1, V1B, V2] }) });
    const result = run(dir, ["settle", "--review", LEDGER_FILE, "--target", CANDIDATE.target, "--decision", "accept", "--volume", "1", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.settled, 2);
    assert.deepEqual(output.ids, ["acc-law-v1", "acc-law-v1b"]);
    const ledger = readFrom(dir, LEDGER_FILE);
    assert.equal(ledger.candidates.length, 3, "候選不被搬走");
    assert.deepEqual(Object.keys(ledger.decisions), ["law-v1", "law-v1b"], "每個被接受的候選一份決定");
    assert.equal(listsOf(ledger).accepted.length, 2);
    assert.equal(run(dir, ["check", "--review", LEDGER_FILE]).status, 0);
    assert.equal(run(dir, ["settle", "--review", LEDGER_FILE, "--target", CANDIDATE.target, "--decision", "accept", "--volume", "1"]).status, 1, "這個卷沒有待決候選就拒絕");
  });

  it("settle rejects with a reason and writes the rejected pool", () => {
    const dir = workspace({ [LEDGER_FILE]: emptyLedger({ candidates: [V2] }) });
    assert.equal(run(dir, ["settle", "--review", LEDGER_FILE, "--target", CANDIDATE.target, "--decision", "reject"]).status, 2);
    const result = run(dir, ["settle", "--review", LEDGER_FILE, "--target", CANDIDATE.target, "--decision", "reject", "--reason", "與既有法重複"]);
    assert.equal(result.status, 0, result.stderr);
    const stored = readFrom(dir, LEDGER_FILE).decisions[V2.id];
    assert.equal(stored.outcome, "reject");
    assert.equal(stored.reason, "與既有法重複");
    assert.equal(stored.volume, 2);
    assert.deepEqual(listsOf(readFrom(dir, LEDGER_FILE)).rejected[0].candidate_slug, "law-v2");
  });
});

describe("review CLI: seed a ledger from an existing document", () => {
  const BASE = {
    schema_version: 1,
    kind: "tracking-character",
    id: "d14a0345d6a41c15",
    sections: {
      identity: { name: "淺倉悠真" },
      state: { location: "教室" },
      notes: { text: "備註" },
      review_id: "review:old",
    },
  };
  const ledgerId = mintXTag("reviews.id", "tracking-character:" + BASE.id);
  const ledgerRel = ".story/reviews/tracking-character/" + ledgerId + ".json";

  it("turns every section into a baseline accepted entry and projects back", () => {
    const dir = workspace({ "base.json": BASE });
    const result = run(dir, ["seed", "--review", ledgerRel, "--base", "base.json", "--json"]);
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout);
    assert.equal(output.subject, "tracking-character:" + BASE.id);
    assert.equal(output.counts.accepted, 3);

    const ledger = readFrom(dir, ledgerRel);
    // 基準線是一份份作者直寫的決定：沒有候選，所以鍵就是決定自己的 id。
    assert.deepEqual(Object.keys(ledger.decisions), ["base-1", "base-2", "base-3"]);
    assert.deepEqual(
      listsOf(ledger).accepted.map((entry) => entry.target),
      [
        "tracking-character:" + BASE.id + "#identity",
        "tracking-character:" + BASE.id + "#state",
        "tracking-character:" + BASE.id + "#notes",
      ]
    );
    assert.equal(listsOf(ledger).accepted.some((entry) => /review_id/u.test(entry.target)), false, "review_id 不是內容");

    const { review_id, ...sections } = BASE.sections;
    const projected = JSON.parse(run(dir, ["project", "--review", ledgerRel, "--json"]).stdout);
    assert.deepEqual(projected.document.sections, sections);
    assert.equal(run(dir, ["seed", "--review", ledgerRel, "--base", "base.json"]).status, 1, "既有帳本不覆寫");
  });
});
