import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const outline = require(join(scripts, "outline_migrate.js"));
const schemasRoot = resolve("packages/knowledge/oh-story/skills/story-proposal");
const jsonSchema = require(join(schemasRoot, "scripts", "json-schema.js"));

function makeBook() {
  return mkdtempSync(join(tmpdir(), "outline-migrate-"));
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

const SOURCES = {
  "outline/outline.md": "# 全書大綱\n第一卷 起。\n",
  "outline/volume-01.md": "## 核心信息\n| 章節範圍 | 1-10 |\n",
  "outline/chapter-001.md": "# 第1章\n開場。\n",
  "outline/storyboard-001.md": "## 場景\n- 戲台\n",
};

const DOCUMENTS = {
  "book-outline": { file: "outline/outline.json", schema: "book-outline.schema.json" },
  "volume-outline": { file: "outline/volume-01.json", schema: "volume-outline.schema.json" },
  "chapter-card": { file: "outline/chapter-001.json", schema: "chapter-card.schema.json" },
  "scene-plan": { file: "outline/storyboard-001.json", schema: "scene-plan.schema.json" },
};

describe("outline structure", () => {
  it("maps volume headings and table rows into sections", () => withBook((book) => {
    write(book, "outline/volume-01.md", [
      "## 核心信息",
      "| 項目 | 內容 |",
      "|---|---|",
      "| 章節範圍 | 第 1–10 章 |",
      "| 本卷定位 | 開篇鋪墊 |",
      "| 情緒基調 | 漸進 |",
      "| 字數目標 | 約 6 萬字 |",
      "## 事件排程",
      "- E001 戲台失火",
      "## 情節落點",
      "| 歸一化位置 | 本卷章 | 關鍵情節 | 類型 |",
      "|---|---|---|---|",
      "| 1/4 | 第 6 章 | 記者登門 | 激勵 |",
      "",
    ].join("\n"));
    outline.migrateOutline(book, { apply: true });

    const rows = outline.structureOutline(book, { targets: ["volume-outline:1"], apply: true });
    assert.equal(rows[0].action, "structured");

    const document = JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8"));
    assert.equal(document.sections.chapter_range, "第 1–10 章");
    assert.equal(document.sections.intent, "開篇鋪墊");
    assert.equal(document.sections.emotional_arc, "漸進");
    assert.equal(document.sections.event_plan, "- E001 戲台失火");
    assert.equal(document.sections.word_target, "約 6 萬字");
    assert.equal(document.sections.chapter_list, "第 6 章：記者登門");
    assert.equal(document.sections.key_points[0].chapter_ref, "第 6 章");
    assert.equal(document.sections.key_points[0].chapter, undefined);
    assert.equal(document.md_body, undefined);

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "volume-outline.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", { "oh-story/core/v1": core }), []);

    assert.equal(outline.structureOutline(book, { targets: ["volume-outline:1"] })[0].action, "unchanged");
  }));

  it("moves a legacy key point chapter to chapter_ref", () => withBook((book) => {
    write(book, "outline/volume-01.md", "## 章節範圍\n第 1–10 章\n");
    outline.migrateOutline(book, { apply: true });
    const file = join(book, "outline/volume-01.json");
    const document = JSON.parse(readFileSync(file, "utf8"));
    document.sections.key_points = [{ position: "1/4", chapter: "第 6 章", plot: "記者登門", type: "激勵" }];
    writeFileSync(file, JSON.stringify(document, null, 2) + "\n");

    outline.structureOutline(book, { targets: ["volume-outline:1"], apply: true });

    const next = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(next.sections.key_points[0].chapter_ref, "第 6 章");
    assert.equal(next.sections.key_points[0].chapter, undefined);
  }));

  it("structures book outline, chapter card and scene plan", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "林晚\n");
    write(book, "outline/outline.md", [
      "## 摘要", "全書總綱。",
      "## 分卷", "| 卷號 | 標題 | 前提 | 章節 |", "|---|---|---|---|", "| 1 | 起 | 主角入局 | 1-10 |", "| 2 | 承 | 反派現身 | 11-20 |",
      "## 主線", "- P01：母親的手稿｜第20章",
      "## 備註", "作者手記。", "",
    ].join("\n"));
    write(book, "outline/chapter-001.md", [
      "## 本章目標", "拿到密信。",
      "## 節拍", "- 發現密信", "- 被追（轉）",
      "## 情緒", "不安",
      "## 伏筆", "- F001：埋",
      "## 字數", "2000-2500",
      "## 停筆點", "門外有人。", "",
    ].join("\n"));
    write(book, "outline/storyboard-001.md", [
      "## 場景", "- 林晚：她在戲台找到信", "- 路人：路過",
      "## 揭露順序", "- 先看到信", "- 再看到人",
      "## 聲音", "雨聲。",
      "## 剪接", "- 信的特寫切到臉", "",
    ].join("\n"));
    outline.migrateOutline(book, { apply: true });

    const rows = outline.structureOutline(book, { targets: ["book-outline", "chapter-card:1", "scene-plan:1"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["structured", "structured", "structured"]);

    const bookOutline = JSON.parse(readFileSync(join(book, "outline/outline.json"), "utf8"));
    assert.equal(bookOutline.sections.summary, "全書總綱。");
    assert.deepEqual(bookOutline.sections.volumes[1], { number: 2, title: "承", premise: "反派現身", chapter_range: "11-20" });
    assert.deepEqual(bookOutline.sections.threads, [{ id: "P01", promise: "母親的手稿", payoff: "第20章" }]);
    assert.equal(bookOutline.sections.notes.text, "作者手記。");

    const card = JSON.parse(readFileSync(join(book, "outline/chapter-001.json"), "utf8"));
    assert.equal(card.sections.goal, "拿到密信。");
    assert.deepEqual(card.sections.beats, [{ beat: "發現密信", is_turn: false }, { beat: "被追", is_turn: true }]);
    assert.deepEqual(card.sections.emotion, { start: "不安" });
    assert.deepEqual(card.sections.foreshadow, [{ promise_id: "F001", action: "plant", note: "埋" }]);
    assert.deepEqual(card.sections.word_range, { min: 2000, max: 2500 });
    assert.equal(card.sections.stop_point, "門外有人。");

    const plan = JSON.parse(readFileSync(join(book, "outline/storyboard-001.json"), "utf8"));
    assert.deepEqual(plan.sections.scenes, [{ viewpoint_id: "character:林晚", want: "她在戲台找到信" }]);
    assert.deepEqual(plan.sections.reveal_order, ["先看到信", "再看到人"]);
    assert.equal(plan.sections.sound, "雨聲。");
    assert.deepEqual(plan.sections.cuts, ["信的特寫切到臉"]);
    assert.match(plan.md_body, /路人/);

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const refs = { "oh-story/core/v1": core };
    for (const [kind, file] of [["book-outline", "outline/outline.json"], ["chapter-card", "outline/chapter-001.json"], ["scene-plan", "outline/storyboard-001.json"]]) {
      const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", kind + ".schema.json"), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, JSON.parse(readFileSync(join(book, file), "utf8")), undefined, "$", refs), [], kind);
    }

    assert.ok(outline.structureOutline(book, { targets: ["book-outline", "chapter-card:1", "scene-plan:1"] }).every((row) => row.action === "unchanged"));
  }));
  it("structures character arc tables with their direction", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "林晚\n");
    write(book, "outline/volume-01.md", [
      "| 階段 | 狀態 | 章節 |",
      "|---|---|---|",
      "| 登場 | 陌生 | 第 1 章 |",
      "| 成長 | 學會承擔 | 第 2–5 章 |",
      "**本卷弧線方向**：從工具人到創作者，林晚改變。",
      "",
    ].join("\n"));
    outline.migrateOutline(book, { apply: true });
    outline.structureOutline(book, { targets: ["volume-outline:1"], apply: true });

    const document = JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8"));
    assert.deepEqual(document.sections.character_arcs[0].stages[1], { stage: "成長", state: "學會承擔", chapters: "第 2–5 章" });
    assert.equal(document.sections.character_arcs[0].character_id, null);
    assert.deepEqual(document.sections.arc_directions, ["從工具人到創作者，林晚改變。"]);
  }));
});

describe("outline migrate", () => {
  it("wraps every outline document as JSON and keeps the Markdown", () => withBook((book) => {
    for (const [rel, text] of Object.entries(SOURCES)) write(book, rel, text);

    const dry = outline.migrateOutline(book);
    assert.equal(dry.length, 4);
    assert.ok(dry.every((row) => row.action === "create"));
    assert.equal(existsSync(join(book, "outline/outline.json")), false);

    const applied = outline.migrateOutline(book, { apply: true });
    assert.equal(applied.length, 4);

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const refs = { "oh-story/core/v1": core };
    for (const [kind, spec] of Object.entries(DOCUMENTS)) {
      const document = JSON.parse(readFileSync(join(book, spec.file), "utf8"));
      assert.equal(document.kind, kind);
      assert.equal(document.md_body, SOURCES[`outline/${spec.file.split("/")[1].replace(".json", ".md")}`]);
      const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", spec.schema), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", refs), [], kind);
    }

    assert.equal(readFileSync(join(book, "outline/volume-01.md"), "utf8"), SOURCES["outline/volume-01.md"]);
    assert.ok(outline.migrateOutline(book).every((row) => row.action === "unchanged"));
  }));

  it("reports a conflict instead of overwriting", () => withBook((book) => {
    write(book, "outline/volume-01.md", "第一版\n");
    outline.migrateOutline(book, { apply: true });
    write(book, "outline/volume-01.md", "第二版\n");

    assert.equal(outline.migrateOutline(book)[0].action, "conflict");
    assert.equal(JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8")).md_body, "第一版\n");

    assert.equal(outline.migrateOutline(book, { apply: true, force: true })[0].action, "update");
    assert.equal(JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8")).md_body, "第二版\n");
  }));
});
