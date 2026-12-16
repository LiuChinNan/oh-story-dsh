import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";
import { tmpdir } from "node:os";

/**
 * 一份契約、一個工具、三個採用者：world 設定、角色檔案、場景計畫都在自己的
 * sections.review 裡帶同一份 core Review 帳本。兩條作者定的規則：
 *   1. 生成前要讀 rejected 與它的 reason，同一個壞點子不提第二次。
 *   2. accepted 只追加；只有作者能編輯或撤回。
 */

const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const CLI = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/review.js");

const read = (rel) => JSON.parse(readFileSync(resolve(rel), "utf8"));
const core = read("packages/knowledge/oh-story/shared/references/data/core.schema.json");
const world = read("packages/knowledge/oh-story/skills/story-proposal/references/data/world.schema.json");
const character = read("packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json");
const scenePlan = read("packages/knowledge/oh-story/skills/story-proposal/references/data/scene-plan.schema.json");
const refs = { "oh-story/core/v1": core };

/** Validate a copy of `value` with one key removed, so "required" rules are really tested. */
const missing = (defName, value, key) => {
  const copy = JSON.parse(JSON.stringify(value));
  delete copy[key];
  return jsonSchema.validate(core.$defs[defName], copy, core, "$", refs);
};

const workspaces = [];
function workspace(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), "review-contract-"));
  workspaces.push(dir);
  for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + "\n");
  return dir;
}
function run(dir, args) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd: dir, encoding: "utf8" });
}
const readFrom = (dir, name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const reviewOf = (document) => (document.sections ?? {}).review ?? {};
const appendArgs = (docFile, itemFile, to, extra = []) => ["append", "--file", docFile, "--item", itemFile, "--to", to, ...extra];

// --- 三份採用者的文件骨架（都要能通過自己的 schema，才看得出加 review 段落有沒有破坏它們） ---
const WORLD = () => ({
  schema_version: 1,
  kind: "world",
  id: "w1",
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

// --- 帳本條目 ---
const CANDIDATE = { id: "silence-law", target: "world:w1#laws", created_at: "2026-12-16T00:00:00Z", source: "prompt/01.md" };
const ACCEPTED = { id: "coin-law", target: "world:w1#laws", accepted_at: "2026-12-16T01:00:00Z", content: { statement: "沉默可以抵債。" } };
const REJECTED = { id: "mute-trade", target: "world:w1#laws", rejected_at: "2026-12-16T02:00:00Z", reason: "與現行的沉默法重複", content: { statement: "一切以硬幣計價。" } };

after(() => {
  for (const dir of workspaces) rmSync(dir, { recursive: true, force: true });
});

describe("one review contract, three adopters", () => {
  it("world and scene-plan point their sections.review at the core Review", () => {
    assert.equal(world.properties.sections.properties.review.$ref, "oh-story/core/v1#/$defs/Review");
    assert.ok(typeof world.properties.sections.properties.review.description === "string");
    assert.equal(scenePlan.properties.sections.properties.review.$ref, "oh-story/core/v1#/$defs/Review");
    assert.ok(typeof scenePlan.properties.sections.properties.review.description === "string");
  });

  it("the character profile carries the same review section in core", () => {
    const profile = core.$defs["Character.Profile"].properties.sections.properties;
    assert.equal(profile.review.$ref, "#/$defs/Review");
    assert.ok(typeof profile.review.description === "string");
  });

  it("the ledger is optional: every adopter still validates without it", () => {
    for (const [label, schema, document] of [["world", world, WORLD()], ["scene-plan", scenePlan, SCENE_DOC()], ["character", character, CHARACTER_DOC()]]) {
      assert.deepEqual(jsonSchema.validate(schema, document, schema, "$", refs), [], label);
    }
  });

  it("a filled review section keeps every adopter valid", () => {
    const withReview = (document) => ({
      ...document,
      sections: { ...document.sections, review: { candidates: [CANDIDATE], accepted: [ACCEPTED], rejected: [REJECTED] } },
    });
    for (const [label, schema, document] of [["world", world, WORLD()], ["scene-plan", scenePlan, SCENE_DOC()], ["character", character, CHARACTER_DOC()]]) {
      assert.deepEqual(jsonSchema.validate(schema, withReview(document), schema, "$", refs), [], label);
    }
  });
});

describe("core review $defs", () => {
  const validateAgainst = (defName, value) => jsonSchema.validate(core.$defs[defName], value, core, "$", refs);

  it("Review accepts an empty object and is an open fragment", () => {
    assert.deepEqual(validateAgainst("Review", {}), []);
    assert.equal(core.$defs.Review["x-fragment"], true);
    assert.equal(core.$defs.Review.additionalProperties, undefined);
    for (const [property, def] of [["candidates", "Candidate.Metadata"], ["accepted", "Candidate.Accepted"], ["rejected", "Candidate.Rejected"]]) {
      assert.equal(core.$defs.Review.properties[property].items.$ref, "#/$defs/" + def);
      assert.ok(typeof core.$defs.Review.properties[property].description === "string", property);
    }
    assert.equal(validateAgainst("Review", { candidates: [CANDIDATE], accepted: [ACCEPTED], rejected: [REJECTED] })[0], undefined);
  });

  it("Candidate.Accepted needs the content itself, not only the metadata", () => {
    assert.deepEqual(validateAgainst("Candidate.Accepted", ACCEPTED), []);
    assert.ok(missing("Candidate.Accepted", ACCEPTED, "content").some((item) => /content/.test(item)));
    assert.ok(missing("Candidate.Accepted", ACCEPTED, "accepted_at").some((item) => /accepted_at/.test(item)));
    assert.ok(validateAgainst("Candidate.Accepted", { ...ACCEPTED, id: "大寫 ID" }).some((item) => /id/.test(item)));
    assert.ok(validateAgainst("Candidate.Accepted", { ...ACCEPTED, reason: "不該出現在這裡" }).length > 0);
    assert.deepEqual(core.$defs["Candidate.Accepted"].properties.target.$ref, "#/$defs/Identifier");
  });

  it("Candidate.Rejected keeps the reason and the original content", () => {
    assert.deepEqual(validateAgainst("Candidate.Rejected", REJECTED), []);
    for (const key of ["reason", "content", "rejected_at"]) {
      assert.ok(missing("Candidate.Rejected", REJECTED, key).some((item) => new RegExp(key).test(item)), key + " 缺了該被擋下");
    }
    assert.ok(validateAgainst("Candidate.Rejected", { ...REJECTED, reason: "" }).length > 0);
  });
});

describe("review CLI: append only", () => {
  it("appends a candidate, an accepted and a rejected entry and keeps the text result", () => {
    const dir = workspace({ "doc.json": WORLD(), "item-c.json": CANDIDATE, "item-a.json": ACCEPTED, "item-r.json": REJECTED });
    for (const [to, item, total] of [["candidate", "item-c.json", 1], ["accepted", "item-a.json", 1], ["rejected", "item-r.json", 1]]) {
      const result = run(dir, appendArgs("doc.json", item, to));
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, new RegExp(`^appended ${to} \\(${total} total\\)$`, "m"));
    }
    const review = reviewOf(readFrom(dir, "doc.json"));
    assert.deepEqual(review.candidates, [CANDIDATE]);
    assert.deepEqual(review.accepted, [ACCEPTED]);
    assert.deepEqual(review.rejected, [REJECTED]);
  });

  it("keeps every entry already in the file and only adds one", () => {
    const started = { ...WORLD(), sections: { ...WORLD().sections, review: { candidates: [], accepted: [ACCEPTED], rejected: [REJECTED] } } };
    const dir = workspace({ "doc.json": started, "item-c.json": CANDIDATE });
    const before = readFrom(dir, "doc.json");
    const result = run(dir, [...appendArgs("doc.json", "item-c.json", "candidate"), "--json"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      file: "doc.json",
      to: "candidate",
      list: "sections.review.candidates",
      appended: 1,
      counts: { candidate: 1, accepted: 1, rejected: 1 },
    });
    const after = readFrom(dir, "doc.json");
    assert.deepEqual(after.sections.review.accepted, before.sections.review.accepted);
    assert.deepEqual(after.sections.review.rejected, before.sections.review.rejected);
    assert.deepEqual(after.sections.review.candidates, [CANDIDATE]);
    // 其他段落也沒被改寫。
    assert.deepEqual(after.sections.logline, before.sections.logline);
    assert.deepEqual(after.sections.notes, before.sections.notes);
  });

  it("the same tool serves scene-plan and character documents", () => {
    const dir = workspace({
      "scene.json": SCENE_DOC(),
      "character.json": CHARACTER_DOC(),
      "item-a.json": ACCEPTED,
    });
    for (const doc of ["scene.json", "character.json"]) {
      const result = run(dir, appendArgs(doc, "item-a.json", "accepted"));
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(reviewOf(readFrom(dir, doc)).accepted, [ACCEPTED], doc);
    }
  });

  it("refuses an id that already sits in another list and leaves the file alone", () => {
    const dir = workspace({ "doc.json": WORLD(), "item-a.json": ACCEPTED });
    assert.equal(run(dir, appendArgs("doc.json", "item-a.json", "accepted")).status, 0);
    const bytes = readFileSync(join(dir, "doc.json"), "utf8");
    for (const to of ["rejected", "candidate"]) {
      const result = run(dir, appendArgs("doc.json", "item-a.json", to));
      assert.equal(result.status, 1, to);
      assert.match(result.stderr, new RegExp(`sections\\.review\\.accepted\\[0\\]`, "u"), to + " 要點名它在哪裡");
      assert.equal(readFileSync(join(dir, "doc.json"), "utf8"), bytes, to + " 被拒後檔案該一個字都不動");
    }
  });

  it("refuses a rejected entry with no reason, and --reason fills it in", () => {
    const noReason = { ...REJECTED };
    delete noReason.reason;
    const dir = workspace({ "doc.json": WORLD(), "item-r.json": noReason });
    const bytes = readFileSync(join(dir, "doc.json"), "utf8");
    const refused = run(dir, appendArgs("doc.json", "item-r.json", "rejected"));
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /reason/u);
    assert.equal(readFileSync(join(dir, "doc.json"), "utf8"), bytes);

    const filled = run(dir, appendArgs("doc.json", "item-r.json", "rejected", ["--reason", "與現行的沉默法重複"]));
    assert.equal(filled.status, 0, filled.stderr);
    const stored = reviewOf(readFrom(dir, "doc.json")).rejected;
    assert.deepEqual(stored, [{ ...noReason, reason: "與現行的沉默法重複" }]);
  });

  it("refuses an item that is not a valid entry", () => {
    const dir = workspace({
      "doc.json": WORLD(),
      "item-no-time.json": { id: "keep-silent", target: "world:w1#laws", content: {} },
      "item-text.json": "這不是一個物件",
    });
    assert.equal(run(dir, appendArgs("doc.json", "item-no-time.json", "accepted")).status, 1);
    const missing = run(dir, appendArgs("doc.json", "item-no-time.json", "accepted"));
    assert.match(missing.stderr, /accepted_at/u);
    assert.equal(run(dir, appendArgs("doc.json", "item-text.json", "candidate")).status, 1);
  });

  it("uses exit 2 for usage errors and writes nothing", () => {
    const dir = workspace({ "doc.json": WORLD(), "item-c.json": CANDIDATE });
    const bytes = readFileSync(join(dir, "doc.json"), "utf8");
    const cases = [
      ["unknown --to", appendArgs("doc.json", "item-c.json", "final")],
      ["missing --file", ["append", "--item", "item-c.json", "--to", "candidate"]],
      ["missing --item", ["append", "--file", "doc.json", "--to", "candidate"]],
      ["missing --to", ["append", "--file", "doc.json", "--item", "item-c.json"]],
      ["no subcommand", ["--file", "doc.json", "--item", "item-c.json", "--to", "candidate"]],
      ["unknown subcommand", ["withdraw", "--file", "doc.json", "--item", "item-c.json", "--to", "accepted"]],
      ["unknown flag", [...appendArgs("doc.json", "item-c.json", "candidate"), "--withdraw-first"]],
      ["--reason on a non-rejected target", [...appendArgs("doc.json", "item-c.json", "accepted"), "--reason", "不該用在 accepted"]],
    ];
    for (const [label, args] of cases) {
      const result = run(dir, args);
      assert.equal(result.status, 2, label + " 該是參數錯誤：" + result.stderr);
      assert.match(result.stderr, /用法：node review\.js append/u);
    }
    assert.equal(readFileSync(join(dir, "doc.json"), "utf8"), bytes);
  });

  it("refuses a missing document file with exit 1", () => {
    const dir = workspace({ "doc.json": WORLD(), "item-c.json": CANDIDATE });
    const result = run(dir, ["append", "--file", "nope.json", "--item", "item-c.json", "--to", "candidate"]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /讀不到文件/u);
  });

  it("writes atomically: parseable, two-space indent, one trailing newline, no temporary file", () => {
    const dir = workspace({ "doc.json": WORLD(), "item-a.json": ACCEPTED });
    assert.equal(run(dir, appendArgs("doc.json", "item-a.json", "accepted")).status, 0);
    const text = readFileSync(join(dir, "doc.json"), "utf8");
    assert.ok(text.endsWith("}\n") && !text.endsWith("\n\n"), "結尾只有一個換行");
    assert.ok(text.includes('\n  "sections": {'), "縮排兩格");
    const document = JSON.parse(text);
    assert.deepEqual(document.sections.review.accepted, [ACCEPTED]);
    assert.deepEqual(readdirSync(dir).filter((name) => name !== "doc.json" && name !== "item-a.json"), []);
  });
});

const withLedger = () => ({
  ...WORLD(),
  sections: { ...WORLD().sections, review: { candidates: [CANDIDATE], accepted: [ACCEPTED], rejected: [REJECTED] } },
});
const listArgs = (docFile, extra = []) => ["list", "--file", docFile, ...extra];
const VIEW_KEYS = ["subject", "outcome", "reason", "at", "content", "extra"];

describe("list reads the ledger as Decision views", () => {
  it("--json prints one view per entry, in candidates/accepted/rejected order", () => {
    const dir = workspace({ "doc.json": withLedger() });
    const bytes = readFileSync(join(dir, "doc.json"), "utf8");
    const result = run(dir, listArgs("doc.json", ["--json"]));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    const views = JSON.parse(result.stdout);
    assert.deepEqual(views.map((view) => view.outcome), ["pending", "accepted", "rejected"]);
    for (const view of views) assert.deepEqual(Object.keys(view), VIEW_KEYS);
    assert.deepEqual(views[0], {
      subject: CANDIDATE.target, outcome: "pending", reason: null, at: CANDIDATE.created_at,
      content: null, extra: { id: CANDIDATE.id, source: CANDIDATE.source },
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
    assert.equal(readFileSync(join(dir, "doc.json"), "utf8"), bytes);
  });

  it("prints one line per decision in text mode: outcome subject reason, with - for no reason", () => {
    const result = run(workspace({ "doc.json": withLedger() }), listArgs("doc.json"));
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trimEnd().split("\n"), [
      "pending " + CANDIDATE.target + " -",
      "accepted " + ACCEPTED.target + " -",
      "rejected " + REJECTED.target + " " + REJECTED.reason,
    ]);
  });

  it("an empty ledger prints an empty list, not an error", () => {
    const json = run(workspace({ "doc.json": WORLD() }), listArgs("doc.json", ["--json"]));
    assert.equal(json.status, 0, json.stderr);
    assert.deepEqual(JSON.parse(json.stdout), []);
    const text = run(workspace({ "doc.json": WORLD() }), listArgs("doc.json"));
    assert.equal(text.status, 0, text.stderr);
    assert.equal(text.stdout, "");
  });

  it("names the place of a broken entry", () => {
    const broken = { ...WORLD(), sections: { ...WORLD().sections, review: { accepted: [{ id: "x", target: "" }] } } };
    const result = run(workspace({ "doc.json": broken }), listArgs("doc.json"));
    assert.equal(result.status, 1);
    assert.match(result.stderr, /sections\.review\.accepted\[0\]/);
  });

  it("refuses append's flags on list with exit 2", () => {
    const dir = workspace({ "doc.json": withLedger() });
    for (const extra of [["--to", "accepted"], ["--item", "item-x.json"], ["--reason", "x"]]) {
      const result = run(dir, listArgs("doc.json", extra));
      assert.equal(result.status, 2, extra.join(" "));
      assert.match(result.stderr, /用法：node review\.js append/);
    }
  });
});
