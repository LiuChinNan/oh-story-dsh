import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const bible = require(join(scripts, "bible.js"));

function makeBook() {
  return mkdtempSync(join(tmpdir(), "bible-"));
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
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
      id: "林晚",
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
    assert.deepEqual(jsonSchema.validate(JSON.parse(readFileSync(schemaFile, "utf8")), document), []);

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
    assert.equal(premise.body, "題材\n");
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
    assert.equal(document.id, "林晚");
    assert.equal(document.body, source);
    assert.equal(readFileSync(join(book, "settings/characters/林晚.md"), "utf8"), source);

    const schemaFile = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json");
    const jsonSchema = require(join(scripts, "json-schema.js"));
    assert.deepEqual(jsonSchema.validate(JSON.parse(readFileSync(schemaFile, "utf8")), document), []);

    assert.deepEqual(bible.migrateSettings(book).map((row) => row.action), ["unchanged"]);
    assert.equal(bible.readEntries(book).formal.length, 1);
  }));

  it("reports a conflict instead of overwriting", () => withBook((book) => {
    write(book, "settings/world/金手指.md", "第一版\n");
    bible.migrateSettings(book, { apply: true });
    write(book, "settings/world/金手指.md", "第二版\n");

    assert.deepEqual(bible.migrateSettings(book).map((row) => row.action), ["conflict"]);
    assert.equal(JSON.parse(readFileSync(join(book, "settings/world/金手指.json"), "utf8")).body, "第一版\n");

    assert.equal(bible.migrateSettings(book, { apply: true, force: true })[0].action, "update");
    assert.equal(JSON.parse(readFileSync(join(book, "settings/world/金手指.json"), "utf8")).body, "第二版\n");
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

    const rows = bible.structureSettings(book, { targets: ["character:林晚"], apply: true });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].action, "structured");

    const document = JSON.parse(readFileSync(join(book, "settings/characters/林晚.json"), "utf8"));
    assert.deepEqual(document.sections.logline, { text: "嘴硬心軟的劇團繼承人。" });
    assert.deepEqual(document.sections.appearance, { summary: "短髮，左手舊傷。" });
    assert.deepEqual(document.sections.psyche, { summary: "護短，害怕被看穿。" });
    assert.deepEqual(document.sections.voice, { register: "短句，少形容詞。" });
    assert.equal(document.sections.relations[0].target_id, "character:江晨");
    assert.deepEqual(document.sections.arc[1], { beat: "承認害怕", chapter: 12 });

    const flat = JSON.stringify(document);
    for (const text of ["江晨", "陌生路人", "作者手記", "未分類的內容", "守住戲台"]) {
      assert.ok(flat.includes(text), text);
    }
    assert.equal(readFileSync(join(book, "settings/characters/林晚.md"), "utf8"), source);

    const schemaFile = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/character.schema.json");
    const coreFile = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/core.schema.json");
    const refs = { "oh-story/core/v1": JSON.parse(readFileSync(coreFile, "utf8")) };
    assert.deepEqual(require(join(scripts, "json-schema.js")).validate(JSON.parse(readFileSync(schemaFile, "utf8")), document, undefined, "$", refs), []);

    assert.equal(bible.structureSettings(book, { targets: ["character:林晚"] })[0].action, "unchanged");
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
    assert.deepEqual(faction.sections.norms, [{ rule: "不得外嫁" }]);
    assert.deepEqual(faction.sections.stance, { reason: "敵對" });

    const world = JSON.parse(readFileSync(join(book, "settings/world/蜘蛛魔法.json"), "utf8"));
    assert.deepEqual(world.sections.laws, [{ statement: "需獻血" }, { statement: "日光下失效" }]);
    assert.deepEqual(world.sections.cost, { price: "會失憶" });
    assert.deepEqual(world.sections.reveal, { method: "第3章" });
    assert.deepEqual(world.sections.dramatic_role, { function: "主角的底牌" });
  }));
});

describe("structure singletons", () => {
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
    assert.deepEqual(rows.map((row) => row.action), ["structured", "structured", "structured"]);

    const synopsis = JSON.parse(readFileSync(join(book, "settings/synopsis.json"), "utf8"));
    assert.deepEqual(synopsis.sections.arc[0], { id: "A01", act: "第一幕", turn: "主角入局" });
    assert.deepEqual(synopsis.sections.ending, { text: "她拿回劇團。" });
    assert.deepEqual(synopsis.sections.threads, [{ id: "P01", promise: "母親的手稿", payoff: "第20章" }]);

    const visual = JSON.parse(readFileSync(join(book, "settings/visual-assets.json"), "utf8"));
    assert.deepEqual(visual.sections.characters, [{ id: "林晚", name: "林晚", description: "短髮，左手舊傷" }]);
    assert.deepEqual(visual.sections.places, [{ id: "戲台", name: "戲台", description: "木造，靠河" }]);

    const prompts = JSON.parse(readFileSync(join(book, "settings/visual-prompts.json"), "utf8"));
    assert.deepEqual(prompts.sections.entries, [{ id: "IMG-0001", prompt: "林晚站在戲台中央，逆光" }]);
    assert.deepEqual(prompts.sections.style, { summary: "寫實電影感" });

    const jsonSchema = require(join(scripts, "json-schema.js"));
    for (const [file, schemaFile] of [
      ["settings/synopsis.json", "synopsis.schema.json"],
      ["settings/visual-assets.json", "visual-setting.schema.json"],
      ["settings/visual-prompts.json", "image-prompt-set.schema.json"],
    ]) {
      const schema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data", schemaFile), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, JSON.parse(readFileSync(join(book, file), "utf8"))), [], schemaFile);
    }
  }));
});

describe("cli", () => {
  it("lists, checks and refuses unknown commands", () => withBook((book) => {
    write(book, "settings/characters/甲.md", "甲\n");
    assert.equal(bible.main(["list", "--book", book]), 0);
    assert.equal(bible.main(["check", "--book", book]), 0);
    assert.equal(bible.main(["nope"]), 2);
  }));
});
