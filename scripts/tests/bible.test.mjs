import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const bible = require(join(scripts, "bible.js"));
const { mintXTag } = require(join(scripts, "x-tag.js"));
const PROPOSAL_SCRIPT = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js");

function makeBook() {
  return mkdtempSync(join(tmpdir(), "bible-"));
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

/** 走 story-proposal 的正式入口留下一份已接受的提案：structure --apply 需要這個決定。 */
function acceptProposal(book, items, node = "opening.settings") {
  const input = write(book, "proposal-input.json", JSON.stringify({ node, items }));
  const created = spawnSync(execPath, [PROPOSAL_SCRIPT, "create", "--book", book, "--input", input], { encoding: "utf8" });
  assert.equal(created.status, 0, created.stderr);
  const id = created.stdout.trim().split("\n").pop();
  const done = spawnSync(execPath, [PROPOSAL_SCRIPT, "accept", "--book", book, "--id", id, "--all"], { encoding: "utf8" });
  assert.equal(done.status, 0, done.stderr);
  return id;
}

function withBook(run) {
  const book = makeBook();
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

describe("frontmatter", () => {
  it("reads name and aliases and keeps the body", () => {
    const { data, body } = bible.parseFrontmatter("---\nname: 林晚\naliases: [晚晚, 阿晚]\n---\n第一行\n第二行\n");
    assert.equal(data.name, "林晚");
    assert.deepEqual(data.aliases, ["晚晚", "阿晚"]);
    assert.equal(body.trim(), "第一行\n第二行");
  });

  it("splits a comma or ideographic-comma alias string", () => {
    assert.deepEqual(bible.parseFrontmatter("---\naliases: 晚晚、阿晚\n---\n").data.aliases, ["晚晚", "阿晚"]);
  });

  it("returns an empty object when there is no frontmatter", () => {
    assert.deepEqual(bible.parseFrontmatter("# 標題\n內文\n"), { data: {}, body: "# 標題\n內文\n" });
  });
});

describe("settings entries", () => {
  it("lists formal entries by group and counts drafts separately", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\naliases: [晚晚]\n---\n一句話\n");
    write(book, "settings/factions/門派.md", "# 門派\n");
    write(book, "settings/world/金手指.md", "世界觀第一行\n");
    write(book, "settings/_index.md", "# 索引\n");
    write(book, ".story/candidates/草稿.md", "草稿\n");

    const entries = bible.readEntries(book);
    assert.deepEqual(
      entries.formal.map((entry) => [entry.group, entry.name]).sort(),
      [["characters", "林晚"], ["factions", "門派"], ["world", "金手指"]],
    );
    assert.equal(entries.counts.characters, 1);
    assert.equal(entries.counts.factions, 1);
    assert.equal(entries.counts.world, 1);
    assert.equal(entries.drafts, 1);
    assert.deepEqual(entries.formal.find((entry) => entry.name === "林晚").aliases, ["晚晚"]);
    assert.equal(entries.formal.find((entry) => entry.name === "金手指").summary, "世界觀第一行");
  }));

  it("prefers a JSON setting document over its Markdown legacy file", () => withBook((book) => {
    write(book, "settings/characters/林晚.json", JSON.stringify({
      schema_version: 1,
      kind: "character",
      id: "0123456789abcdef",
      sections: { logline: "主角", psyche: "護短" },
    }, null, 2) + "\n");
    write(book, "settings/characters/林晚.md", "---\nname: 舊林晚\n---\n舊的\n");

    const entries = bible.readEntries(book);
    const found = entries.formal.filter((entry) => entry.name === "林晚");
    assert.equal(found.length, 1);
    assert.equal(found[0].path, "settings/characters/林晚.json");
    assert.equal(found[0].summary, "主角");
  }));
});

describe("duplicates", () => {
  it("groups strict and loose name variants", () => withBook((book) => {
    write(book, "settings/characters/艾爾特雷門多.md", "---\nname: 艾爾特雷門多\n---\n");
    write(book, "settings/characters/艾爾・特雷門多.md", "---\nname: 艾爾・特雷門多\n---\n");
    write(book, "settings/world/凱利姆.md", "---\nname: 凱利姆\n---\n");
    write(book, "settings/world/凱利姆星域.md", "---\nname: 凱利姆星域\n---\n");

    const groups = bible.findDuplicates(bible.readEntries(book).formal);
    assert.equal(groups.length, 2);
    assert.deepEqual(groups.map((group) => group.loose).sort(), [false, true]);
  }));
});

describe("index", () => {
  it("builds and writes settings/_index.json idempotently and schema-valid", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\naliases: [晚晚]\n---\n主角\n");
    write(book, "settings/world/金手指.md", "系統\n");

    const dry = bible.buildIndex(book);
    assert.equal(dry.kind, "setting-index");
    assert.equal(dry.counts.settings, 2);
    assert.equal(existsSync(join(book, "settings/_index.json")), false);
    assert.equal(existsSync(join(book, "settings/_index.md")), false);

    bible.writeIndex(book);
    const first = readFileSync(join(book, "settings/_index.json"), "utf8");
    const document = JSON.parse(first);
    assert.equal(document.kind, "setting-index");
    assert.equal(document.entries.length, 2);
    assert.ok(document.entries.some((entry) => entry.name === "林晚"));

    const jsonSchema = require(join(scripts, "json-schema.js"));
    const schemaFile = resolve("packages/knowledge/oh-story/skills/story-bible/references/data/setting-index.schema.json");
    const bibleDefs = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-bible/references/data/bible.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(JSON.parse(readFileSync(schemaFile, "utf8")), document, undefined, "$", { "oh-story/bible/v1": bibleDefs }), []);

    bible.writeIndex(book);
    assert.equal(readFileSync(join(book, "settings/_index.json"), "utf8"), first);
  }));
});

describe("check", () => {
  it("reports name mismatch, duplicates and a missing or stale index", () => withBook((book) => {
    write(book, "settings/characters/甲.md", "---\nname: 乙\n---\n");
    write(book, "settings/characters/乙.md", "---\nname: 乙\n---\n");

    const before = bible.checkBible(book);
    assert.ok(before.some((finding) => finding.rule === "name-mismatch"));
    assert.ok(before.some((finding) => finding.rule === "duplicate-name"));
    assert.ok(before.some((finding) => finding.rule === "index-missing"));

    bible.writeIndex(book);
    assert.ok(!bible.checkBible(book).some((finding) => finding.rule === "index-missing"));

    write(book, "settings/world/新條目.md", "新\n");
    assert.ok(bible.checkBible(book).some((finding) => finding.rule === "index-stale"));
  }));
});

describe("migrate", () => {
  it("migrates singleton setting files", () => withBook((book) => {
    write(book, "settings/premise.md", "題材\n");
    write(book, "settings/style.md", "文風\n");

    const rows = bible.migrateSettings(book, { apply: true });
    assert.deepEqual(rows.map((row) => [row.kind, row.id, row.action]), [["premise", null, "create"], ["prose-style", null, "create"]]);
    const premise = JSON.parse(readFileSync(join(book, "settings/premise.json"), "utf8"));
    assert.equal(premise.kind, "premise");
    // 一次做完：原始正文不落地 md_body，拆不进欄位的文字進 notes。
    assert.equal(premise.md_body, undefined);
    assert.deepEqual(premise.sections.notes, { text: "## 前言\n題材" });
    assert.equal(readFileSync(join(book, "settings/premise.md"), "utf8"), "題材\n");
  }));

  it("wraps a Markdown entry as JSON and keeps the .md", () => withBook((book) => {
    const source = "---\nname: 林晚\n---\n主角\n";
    write(book, "settings/characters/林晚.md", source);

    const dry = bible.migrateSettings(book);
    assert.deepEqual(dry.map((row) => [row.kind, row.id, row.action]), [["character", "林晚", "create"]]);
    assert.equal(existsSync(join(book, "settings/characters/林晚.json")), false);

    const applied = bible.migrateSettings(book, { apply: true });
    assert.equal(applied[0].action, "create");
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.equal(document.kind, "character");
    assert.equal(document.id, mintXTag("characters.id", "林晚"));
    assert.equal(document.md_body, undefined);
    assert.deepEqual(document.sections.notes, { text: "主角" });
    assert.deepEqual(document.sections.identity, { name: "林晚" });
    assert.equal(readFileSync(join(book, "settings/characters/林晚.md"), "utf8"), source);

    const schemaFile = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json");
    const jsonSchema = require(join(scripts, "json-schema.js"));
    const coreSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(JSON.parse(readFileSync(schemaFile, "utf8")), document, undefined, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": coreSchema }), []);

    assert.deepEqual(bible.migrateSettings(book).map((row) => row.action), ["unchanged"]);
    assert.equal(bible.readEntries(book).formal.length, 1);
  }));

  it("never persists md_body and never drops the text for any migrated kind", () => withBook((book) => {
    // 每一種 kind 都给一段映射不到欄位的文字：既不能留在 md_body，也不能被丟掉。
    const sources = [
      ["settings/characters/甲.md", "# 只有標題\n這段沒有對應段落。\n"],
      ["settings/factions/乙.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
      ["settings/world/丙.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
      ["settings/premise.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
      ["settings/synopsis.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
      ["settings/style.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
      ["settings/relationships.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
      ["settings/visual-assets.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
      ["settings/visual-prompts.md", "## 沒見過的段落\n這段沒有對應段落。\n"],
    ];
    for (const [rel, text] of sources) write(book, rel, text);
    const rows = bible.migrateSettings(book, { apply: true });
    assert.equal(rows.filter((row) => row.action === "create").length, sources.length);

    for (const [rel] of sources) {
      const json = join(book, rel.replace(/\.md$/, ".json"));
      const text = readFileSync(json, "utf8");
      assert.equal(JSON.parse(text).md_body, undefined, rel);
      assert.ok(text.includes("這段沒有對應段落。"), rel);
    }
  }));

  it("reports a conflict instead of overwriting", () => withBook((book) => {
    write(book, "settings/world/金手指.md", "第一版\n");
    bible.migrateSettings(book, { apply: true });
    write(book, "settings/world/金手指.md", "第二版\n");

    assert.deepEqual(bible.migrateSettings(book).map((row) => row.action), ["conflict"]);
    const first = JSON.parse(readFileSync(join(book, "settings/world/金手指.json"), "utf8"));
    assert.equal(first.md_body, undefined);
    assert.equal(first.sections.notes.text, "## 前言\n第一版");

    assert.equal(bible.migrateSettings(book, { apply: true, force: true })[0].action, "update");
    const second = JSON.parse(readFileSync(join(book, "settings/world/金手指.json"), "utf8"));
    assert.equal(second.md_body, undefined);
    assert.equal(second.sections.notes.text, "## 前言\n第二版");
  }));
});

describe("structure", () => {
  it("extracts a character body into declared sections without losing text", () => withBook((book) => {
    const source = [
      "---",
      "name: 林晚",
      "---",
      "## 一句話",
      "嘴硬心軟的劇團繼承人。",
      "## 外在",
      "短髮，左手舊傷。",
      "## 內在",
      "護短，害怕被看穿。",
      "## 說話方式",
      "短句，少形容詞。",
      "## 關係",
      "- 江晨：互相利用",
      "- 陌生路人：點頭之交",
      "## 角色弧線",
      "- 第1章：守住戲台",
      "- 第12章：承認害怕",
      "## 備註",
      "作者手記。",
      "## 其他",
      "未分類的內容。",
      "",
    ].join("\n");
    write(book, "settings/characters/林晚.md", source);
    write(book, "settings/characters/江晨.md", "江晨\n");
    bible.migrateSettings(book, { apply: true });

    // 遷移已經一次做完，structure 指令對既有 JSON 是冪等的 no-op。
    const rows = bible.structureSettings(book, { targets: ["character:林晚"], apply: true });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].action, "unchanged");

    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.equal(document.md_body, undefined);
    assert.deepEqual(document.sections.body, { summary: "短髮，左手舊傷。" });
    assert.deepEqual(document.sections.psyche, { summary: "護短，害怕被看穿。" });
    assert.deepEqual(document.sections.voice, { register: "短句，少形容詞。" });
    assert.equal(document.sections.relations, undefined);

    const flat = JSON.stringify(document);
    for (const text of ["江晨", "陌生路人", "作者手記", "未分類的內容", "守住戲台", "嘴硬心軟的劇團繼承人。"]) {
      assert.ok(flat.includes(text), text);
    }
    assert.equal(readFileSync(join(book, "settings/characters/林晚.md"), "utf8"), source);

    const schemaFile = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json");
    const coreFile = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/core.schema.json");
    const jsonSchema = require(join(scripts, "json-schema.js"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": JSON.parse(readFileSync(coreFile, "utf8")) };
    assert.deepEqual(jsonSchema.validate(JSON.parse(readFileSync(schemaFile, "utf8")), document, undefined, "$", refs), []);

    assert.equal(bible.structureSettings(book, { targets: ["character:林晚"] })[0].action, "unchanged");
  }));
  it("structures a JSON document still carrying md_body from the old two-pass output", () => withBook((book) => {
    const legacy = JSON.stringify({
      schema_version: 1,
      kind: "character",
      id: mintXTag("characters.id", "林晚"),
      md_body: "## 內在\n護短，害怕被看穿。\n",
      sections: {},
    }, null, 2) + "\n";
    write(book, "settings/characters/林晚.json", legacy);
    // 改寫設定文件的位元組是對這本書的決定：先經 story-proposal 的正式入口接受，
    // 才准落盤。接受後把那份仍帶 md_body 的舊兩段式輸出放回原位：要驗的是門，
    // 而已經被投影重寫過的檔從來不會走到這條路。
    acceptProposal(book, [
      { item_id: "i1", target: "character:林晚", section: "psyche", op: "replace", after: { summary: "護短，害怕被看穿。" } },
    ]);
    write(book, "settings/characters/林晚.json", legacy);

    const rows = bible.structureSettings(book, { targets: ["character:林晚"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["structured"]);
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.equal(document.md_body, undefined);
    assert.deepEqual(document.sections.psyche, { summary: "護短，害怕被看穿。" });
    assert.deepEqual(bible.structureSettings(book, { targets: ["character:林晚"] }).map((row) => row.action), ["unchanged"]);
  }));

  it("structures faction and world documents", () => withBook((book) => {
    write(book, "settings/factions/巴恩爾家.md", [
      "## 一句話",
      "母系家族。",
      "## 目標",
      "- 奪回席位",
      "- 保住女兒",
      "## 內部規矩",
      "- 不得外嫁",
      "## 對主角的態度",
      "敵對",
      "## 備註",
      "手記",
      "",
    ].join("\n"));
    write(book, "settings/world/蜘蛛魔法.md", [
      "## 一句話",
      "以血驅動。",
      "## 規則",
      "- 需獻血",
      "- 日光下失效",
      "## 代價與限制",
      "會失憶",
      "## 讀者何時知道",
      "第3章",
      "## 與劇情的關係",
      "主角的底牌",
      "",
    ].join("\n"));
    bible.migrateSettings(book, { apply: true });
    bible.structureSettings(book, { targets: ["faction:巴恩爾家", "world:蜘蛛魔法"], apply: true });

    const faction = JSON.parse(readFileSync(join(book, "settings/factions/巴恩爾家.json"), "utf8"));
    assert.deepEqual(faction.sections.goals, [{ goal: "奪回席位" }, { goal: "保住女兒" }]);
    assert.deepEqual(faction.sections.norms, [{ id: "norm-001", statement: "不得外嫁" }]);
    assert.deepEqual(faction.sections.stance, { reason: "敵對" });

    const world = JSON.parse(readFileSync(join(book, "settings/world/蜘蛛魔法.json"), "utf8"));
    assert.deepEqual(world.sections.laws.map((law) => law.statement), ["需獻血", "日光下失效"]);
    assert.ok(world.sections.laws.every((law) => /^[0-9a-f]{16}$/u.test(law.id)));
    assert.deepEqual(world.sections.cost, { price: "會失憶" });
    assert.deepEqual(world.sections.reveal, { method: "第3章" });
    assert.deepEqual(world.sections.dramatic_role, { function: "主角的底牌" });
  }));

  it("emits faction norms as core Norm entries that validate against the faction schema", () => withBook((book) => {
    // faction.schema.json 的 sections.norms 引用 core $defs.Norm（必填 id 與 statement）。
    // 遷移輸出必須是那份形狀：文件內穩定 id（norm-001 起，依原文順序）加逐字 statement。
    write(book, "settings/factions/巴恩爾家.md", [
      "## 內部規矩",
      "- 不得外嫁",
      "- 年長者先發言",
      "## 內部規矩",
      "- 會議不得帶兵器", "",
    ].join("\n"));
    bible.migrateSettings(book, { apply: true });

    const document = JSON.parse(readFileSync(join(book, "settings/factions/巴恩爾家.json"), "utf8"));
    assert.deepEqual(document.sections.norms, [
      { id: "norm-001", statement: "不得外嫁" },
      { id: "norm-002", statement: "年長者先發言" },
      { id: "norm-003", statement: "會議不得帶兵器" },
    ]);

    const jsonSchema = require(join(scripts, "json-schema.js"));
    const schema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/faction.schema.json"), "utf8"));
    const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-bible/references/data/core.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(schema, document, schema, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core }), []);

    // 冪等：同一份 Markdown 再遷移一次，id 與位階一個位元都不動。
    assert.deepEqual(bible.migrateSettings(book).map((row) => row.action), ["unchanged"]);
  }));
});

describe("review ledger", () => {
  const ledgerIdOf = (ref) => {
    assert.match(ref, /^review:[0-9a-f]{16}$/u);
    return ref.slice("review:".length);
  };

  it("maps character frontmatter into identity instead of notes", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\nage: 21\ngender: female\n---\n主角\n");
    bible.migrateSettings(book, { apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.equal(document.sections.identity.name, "林晚");
    assert.equal(document.sections.identity.age, 21);
    assert.equal(document.sections.identity.gender, "female");
    assert.equal(document.sections.notes.text.includes("gender:"), false, "frontmatter 不進 notes");
  }));

  it("a character document gets a minted ledger ref and its empty ledger", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\n---\n主角\n");
    bible.migrateSettings(book, { apply: true });

    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    const expectedLedgerId = mintXTag("reviews.id", "character:" + document.id);
    assert.equal(document.sections.review_id, "review:" + expectedLedgerId);
    assert.notEqual(document.sections.review_id, "review:" + document.id);

    const ledger = JSON.parse(readFileSync(join(book, ".story/reviews/character/" + expectedLedgerId + ".json"), "utf8"));
    assert.equal(ledger.kind, "review");
    assert.equal(ledger.id, expectedLedgerId);
    assert.equal(ledger.subject, "character:" + document.id);
    assert.deepEqual([ledger.raw_inputs, ledger.candidates, ledger.decisions], [[], [], {}]);
    assert.ok(!bible.checkBible(book).some((finding) => finding.rule.startsWith("review-")));
  }));

  it("a world document with a Chinese handle gets an x-tag id and a slug-shaped ledger id", () => withBook((book) => {
    write(book, "settings/world/世界觀.md", "## 一句話\n血統決定一切。\n");
    bible.migrateSettings(book, { apply: true });

    const document = JSON.parse(readFileSync(join(book, "settings/world/世界觀.json"), "utf8"));
    const ledgerId = ledgerIdOf(document.sections.review_id);
    assert.equal(existsSync(join(book, ".story/reviews/world/世界觀.json")), false);

    const ledgerFile = join(book, ".story/reviews/world/" + ledgerId + ".json");
    assert.ok(existsSync(ledgerFile));
    const ledger = JSON.parse(readFileSync(ledgerFile, "utf8"));
    assert.equal(ledger.id, ledgerId);
    assert.equal(ledger.subject, "world:" + mintXTag("world.id", "世界觀"));

    const jsonSchema = require(join(scripts, "json-schema.js"));
    const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(core.$defs["Review.Document"], ledger, core, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core }), []);
    assert.ok(!bible.checkBible(book).some((finding) => finding.rule.startsWith("review-")));
  }));

  it("the same run twice creates no second ledger and changes no bytes", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\n---\n主角\n");
    bible.migrateSettings(book, { apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    const documentText = readFileSync(join(book, "settings/characters/林晚.json"), "utf8");
    const ledgerRel = ".story/reviews/character/" + ledgerIdOf(document.sections.review_id) + ".json";
    const ledgerText = readFileSync(join(book, ledgerRel), "utf8");

    assert.deepEqual(bible.migrateSettings(book, { apply: true }).map((row) => row.action), ["unchanged"]);
    assert.deepEqual(readdirSync(join(book, ".story/reviews")), ["character"]);
    assert.deepEqual(readdirSync(join(book, ".story/reviews/character")), [ledgerRel.split("/").pop()]);
    assert.equal(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"), documentText);
    assert.equal(readFileSync(join(book, ledgerRel), "utf8"), ledgerText);
  }));

  it("check rejects a ledger whose subject does not match", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\n---\n主角\n");
    bible.migrateSettings(book, { apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    const rel = ".story/reviews/character/" + ledgerIdOf(document.sections.review_id) + ".json";
    const ledger = JSON.parse(readFileSync(join(book, rel), "utf8"));
    write(book, rel, JSON.stringify({ ...ledger, subject: "world:別的" }, null, 2) + "\n");

    assert.ok(bible.checkBible(book).some((finding) => finding.rule === "review-ledger-mismatch"));
  }));

  it("check rejects a document whose ledger file is missing", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\n---\n主角\n");
    bible.migrateSettings(book, { apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    rmSync(join(book, ".story/reviews/character/" + ledgerIdOf(document.sections.review_id) + ".json"));

    assert.ok(bible.checkBible(book).some((finding) => finding.rule === "review-ledger-missing"));
  }));

  it("refuses to append to an existing ledger that is not a Review.Document and leaves it untouched", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "---\nname: 林晚\n---\n主角\n");
    bible.migrateSettings(book, { apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    const rel = ".story/reviews/character/" + ledgerIdOf(document.sections.review_id) + ".json";
    const broken = JSON.stringify({
      schema_version: 1,
      kind: "review",
      id: ledgerIdOf(document.sections.review_id),
      subject: "character:" + document.id,
    }, null, 2) + "\n";
    write(book, rel, broken);

    assert.throws(() => bible.migrateSettings(book, { apply: true }), (error) => error instanceof bible.BibleError);
    assert.equal(readFileSync(join(book, rel), "utf8"), broken);
  }));

  it("a faction document gets a minted ledger ref and its empty ledger", () => withBook((book) => {
    write(book, "settings/factions/門派.md", "## 一句話\n母系家族。\n");
    const rows = bible.migrateSettings(book, { apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["create"]);

    const document = JSON.parse(readFileSync(join(book, "settings/factions/門派.json"), "utf8"));
    const ledgerId = ledgerIdOf(document.sections.review_id);
    const ledger = JSON.parse(readFileSync(join(book, ".story/reviews/faction/" + ledgerId + ".json"), "utf8"));
    assert.equal(ledger.subject, "faction:" + document.id);
    assert.ok(!bible.checkBible(book).some((finding) => finding.rule.startsWith("review-")));
  }));
});

describe("structure singletons", () => {
  it("collects a multi-line labelled block into its field", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", [
      "## 內在分析",
      "**秘密**",
      "她知道戲台會倒。",
      "**目標**：拿回劇團", "",
    ].join("\n"));
    bible.migrateSettings(book, { apply: true });
    bible.structureSettings(book, { targets: ["character:林晚"], apply: true });

    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.equal(document.sections.dramaturgy.secret, "她知道戲台會倒。");
    assert.equal(document.sections.dramaturgy.want, "拿回劇團");
  }));

  it("links character relations to relationship edge ids", () => withBook((book) => {
    write(book, "settings/relationships.md", [
      "## 關係總覽",
      "| 角色 A | 角色 B | 關係類型 |",
      "|---|---|---|",
      "| 林晚 | 江晨 | 盟友 |", "",
    ].join("\n"));
    write(book, "settings/characters/林晚.md", "## 關係\n- rel-0001\n- 江晨：互相利用\n");
    bible.migrateSettings(book, { apply: true });
    bible.structureSettings(book, { targets: ["relationship-map", "character:林晚"], apply: true });

    const map = JSON.parse(readFileSync(join(book, "settings/relationships.json"), "utf8"));
    assert.equal(map.sections.edges[0].id, "rel-0001");
    const character = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.deepEqual(character.sections.relations, ["rel-0001"]);
    assert.ok(!bible.checkBible(book).some((finding) => finding.rule === "relation-edge-missing"));

    character.sections.relations = ["rel-9999"];
    write(book, "settings/characters/林晚.json", JSON.stringify(character, null, 2) + "\n");
    assert.ok(bible.checkBible(book).some((finding) => finding.rule === "relation-edge-missing"));
  }));

  it("keeps only the character dramaturgy fields and sends the rest to notes", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", [
      "## 追求", "拿回劇團",
      "## 手段", "學生會、名單",
      "## 代價", "不能為任何人破例",
      "## 轉折", "她交出表決權", "",
    ].join("\n"));
    bible.migrateSettings(book, { apply: true });
    bible.structureSettings(book, { targets: ["character:林晚"], apply: true });

    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.deepEqual(document.sections.dramaturgy, { want: "拿回劇團" });
    const flat = JSON.stringify(document);
    for (const text of ["學生會、名單", "不能為任何人破例", "她交出表決權"]) assert.ok(flat.includes(text), text);
  }));

  it("builds one law from a concept file", () => withBook((book) => {
    write(book, "settings/world/蜘蛛魔法.md", [
      "## 發想原文", "以血驅動的魔法。",
      "## 生效", "第3章起。",
      "## 失效", "第20章。",
      "## 效果 Reviewed（AI Read-Only）", "- 施法者失去記憶。", "",
    ].join("\n"));
    bible.migrateSettings(book, { apply: true });
    bible.structureSettings(book, { targets: ["world:蜘蛛魔法"], apply: true });

    const document = JSON.parse(readFileSync(join(book, "settings/world/蜘蛛魔法.json"), "utf8"));
    assert.equal(document.sections.laws.length, 1);
    assert.equal(document.sections.laws[0].statement, "以血驅動的魔法。");
    assert.equal(document.sections.laws[0].active_from, "第3章起。");
    assert.equal(document.sections.laws[0].active_until, "第20章。");
    assert.deepEqual(document.sections.laws[0].effects, ["- 施法者失去記憶。"]);
  }));

  it("reads a numeric rhythm rule from prose", () => withBook((book) => {
    write(book, "settings/style.md", "## 標點\n破折號每千字不超過 0.5 處，其餘改逗號。\n");
    bible.migrateSettings(book, { apply: true });
    bible.structureSettings(book, { targets: ["prose-style"], apply: true });
    const document = JSON.parse(readFileSync(join(book, "settings/style.json"), "utf8"));
    assert.equal(document.sections.rhythm.dash_per_1k, 0.5);
  }));

  it("records an explicit empty benchmark list and parses a benchmark table", () => withBook((book) => {
    write(book, "settings/premise.md", "## 文風參考\n本書自續寫，無外部對標書。\n");
    bible.migrateSettings(book, { apply: true });
    bible.structureSettings(book, { targets: ["premise"], apply: true });
    const empty = JSON.parse(readFileSync(join(book, "settings/premise.json"), "utf8"));
    assert.deepEqual(empty.sections.benchmarks, []);

    write(book, "settings/premise.md", "## 對標\n- 某作品：爽點節律\n");
    bible.migrateSettings(book, { apply: true, force: true });
    bible.structureSettings(book, { targets: ["premise"], apply: true });
    const parsed = JSON.parse(readFileSync(join(book, "settings/premise.json"), "utf8"));
    assert.deepEqual(parsed.sections.benchmarks, [{ work_id: "某作品", why: "爽點節律" }]);
  }));

  it("structures synopsis, visual setting and image prompts", () => withBook((book) => {
    write(book, "settings/synopsis.md", [
      "## 故事線", "- 第一幕：主角入局", "- 第二幕：反轉",
      "## 結局", "她拿回劇團。",
      "## 伏筆", "- P01：母親的手稿｜第20章", "",
    ].join("\n"));
    write(book, "settings/visual-assets.md", [
      "## 角色", "- 林晚：短髮，左手舊傷",
      "## 地點", "- 戲台：木造，靠河", "",
    ].join("\n"));
    write(book, "settings/visual-prompts.md", [
      "## 提示詞", "- IMG-0001：林晚站在戲台中央，逆光",
      "## 風格", "寫實電影感", "",
    ].join("\n"));
    bible.migrateSettings(book, { apply: true });

    const rows = bible.structureSettings(book, { targets: ["synopsis", "visual-setting", "image-prompt-set"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["unchanged", "unchanged", "unchanged"]);
    for (const rel of ["settings/synopsis.json", "settings/visual-assets.json", "settings/visual-prompts.json"]) {
      assert.equal(JSON.parse(readFileSync(join(book, rel), "utf8")).md_body, undefined, rel);
    }

    const synopsis = JSON.parse(readFileSync(join(book, "settings/synopsis.json"), "utf8"));
    assert.deepEqual(synopsis.sections.arc[0], { id: "A01", act: "第一幕", turn: "主角入局" });
    assert.deepEqual(synopsis.sections.ending, { text: "她拿回劇團。" });
    assert.deepEqual(synopsis.sections.threads, [{ id: "P01", promise: "母親的手稿", payoff: "第20章" }]);

    const visual = JSON.parse(readFileSync(join(book, "settings/visual-assets.json"), "utf8"));
    assert.deepEqual(visual.sections.characters, [{ id: "林晚", name: "林晚", description: "短髮，左手舊傷" }]);
    assert.deepEqual(visual.sections.places, [{ id: "戲台", name: "戲台", description: "木造，靠河" }]);

    const prompts = JSON.parse(readFileSync(join(book, "settings/visual-prompts.json"), "utf8"));
    assert.deepEqual(prompts.sections.entries, [{ serial_id: "IMG-0001", prompt: "林晚站在戲台中央，逆光" }]);
    assert.deepEqual(prompts.sections.style, { summary: "寫實電影感" });

    const jsonSchema = require(join(scripts, "json-schema.js"));
    const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", "core.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    for (const [file, schemaFile] of [
      ["settings/synopsis.json", "synopsis.schema.json"],
      ["settings/visual-assets.json", "visual-setting.schema.json"],
      ["settings/visual-prompts.json", "image-prompt-set.schema.json"],
    ]) {
      const schema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", schemaFile), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, JSON.parse(readFileSync(join(book, file), "utf8")), undefined, "$", refs), [], schemaFile);
    }
  }));
});

describe("adult template", () => {
  it("accepts one gating field on the book profile", () => {
    const jsonSchema = require(join(scripts, "json-schema.js"));
    const dataDir = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
    const premise = JSON.parse(readFileSync(join(dataDir, "premise.schema.json"), "utf8"));
    const profile = {
      schema_version: 1,
      kind: "premise",
      id: null,
      sections: { adult_profile: { content_rating: "r18", adult_only: true, warnings: ["explicit_sexual_content"] } },
    };
    assert.deepEqual(jsonSchema.validate(premise, profile), []);
    assert.ok(jsonSchema.validate(premise, {
      ...profile,
      sections: { adult_profile: { content_rating: "r18", adult_only: false } },
    }).length > 0);
    assert.ok(jsonSchema.validate(premise, {
      ...profile,
      sections: { adult_profile: { content_rating: "r18", all_actors_adult: true } },
    }).length > 0);
  });
});

describe("cli", () => {
  it("lists, checks and refuses unknown commands", () => withBook((book) => {
    write(book, "settings/characters/甲.md", "甲\n");
    assert.equal(bible.main(["list", "--book", book]), 0);
    assert.equal(bible.main(["check", "--book", book]), 0);
    assert.equal(bible.main(["nope"]), 2);
  }));
});

describe("adult body projection", () => {
  it("reports a measurement that disagrees with the personal appearance", () => withBook((book) => {
    write(book, "settings/characters/甲.json", JSON.stringify({
      schema_version: 1,
      kind: "character",
      id: "0123456789abcdef",
      sections: {
        identity: { name: "甲", age: 20 },
        body: { height_cm: 170 },
      },
    }, null, 2) + "\n");
    const personal = (height) => JSON.stringify({
      schema_version: 1, character: "甲", name: "甲", age: 20, body: { height_cm: height },
    }) + "\n";

    write(book, "tracking/personal/甲.json", personal(165));
    assert.ok(bible.checkBible(book).some((finding) => finding.rule === "adult-body-mismatch"));

    write(book, "tracking/personal/甲.json", personal(170));
    assert.ok(!bible.checkBible(book).some((finding) => finding.rule === "adult-body-mismatch"));
  }));
});
