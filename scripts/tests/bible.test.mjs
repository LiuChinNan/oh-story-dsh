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
    assert.equal(dry.kind, "bible-index");
    assert.equal(dry.counts.settings, 2);
    assert.equal(existsSync(join(book, "settings/_index.json")), false);
    assert.equal(existsSync(join(book, "settings/_index.md")), false);

    bible.writeIndex(book);
    const first = readFileSync(join(book, "settings/_index.json"), "utf8");
    const document = JSON.parse(first);
    assert.equal(document.kind, "bible-index");
    assert.equal(document.entries.length, 2);
    assert.ok(document.entries.some((entry) => entry.name === "林晚"));

    const jsonSchema = require(join(scripts, "json-schema.js"));
    const schemaFile = resolve("packages/knowledge/oh-story/skills/story-bible/references/data/bible-index.schema.json");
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

describe("cli", () => {
  it("lists, checks and refuses unknown commands", () => withBook((book) => {
    write(book, "settings/characters/甲.md", "甲\n");
    assert.equal(bible.main(["list", "--book", book]), 0);
    assert.equal(bible.main(["check", "--book", book]), 0);
    assert.equal(bible.main(["nope"]), 2);
  }));
});
