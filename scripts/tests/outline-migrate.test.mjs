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

// 遷移現在一次做完，所以這些 Markdown 必須全部映射得到段落；映射不到的文件會被拒絕。
const SOURCES = {
  "outline/outline.md": "## 摘要\n全書總綱。\n",
  "outline/volume-01.md": "## 章節範圍\n第 1–10 章\n",
  "outline/storyboard-001.md": "## 場景\n- 林晚：她在戲台找到信\n",
};

const DOCUMENTS = {
  "book-outline": { file: "outline/outline.json", schema: "book-outline.schema.json" },
  "volume-outline": { file: "outline/volume-01.json", schema: "volume-outline.schema.json" },
  "scene-plan": { file: "outline/scene-plan-001.json", schema: "scene-plan.schema.json" },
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

    // 遷移已經一次做完，structure 指令對既有 JSON 是冪等的 no-op。
    const rows = outline.structureOutline(book, { targets: ["volume-outline:1"], apply: true });
    assert.equal(rows[0].action, "unchanged");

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
    assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core }), []);

    assert.equal(outline.structureOutline(book, { targets: ["volume-outline:1"] })[0].action, "unchanged");
  }));

  it("moves a legacy key point chapter to chapter_ref", () => withBook((book) => {
    // 舊兩段式的產物：md_body 還在，key_points 用的是舊鍵名 chapter。
    write(book, "outline/volume-01.json", JSON.stringify({
      schema_version: 1,
      kind: "volume-outline",
      id: "1",
      md_body: "## 章節範圍\n第 1–10 章\n",
      sections: { key_points: [{ position: "1/4", chapter: "第 6 章", plot: "記者登門", type: "激勵" }] },
    }, null, 2) + "\n");

    const file = join(book, "outline/volume-01.json");
    const rows = outline.structureOutline(book, { targets: ["volume-outline:1"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["structured"]);

    const next = JSON.parse(readFileSync(file, "utf8"));
    assert.equal(next.sections.key_points[0].chapter_ref, "第 6 章");
    assert.equal(next.sections.key_points[0].chapter, undefined);
    // 舊產物的 md_body 也被拆掉，不會留在檔裡。
    assert.equal(next.md_body, undefined);
  }));

  it("structures book outline and scene plan, and leaves a chapter outline alone", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "林晚\n");
    write(book, "outline/outline.md", [
      "## 摘要", "全書總綱。",
      "## 分卷", "| 卷號 | 標題 | 前提 | 章節 |", "|---|---|---|---|", "| 1 | 起 | 主角入局 | 1-10 |", "| 2 | 承 | 反派現身 | 11-20 |",
      "## 主線", "- P01：母親的手稿｜第20章",
      "## 備註", "作者手記。", "",
    ].join("\n"));
    write(book, "outline/chapter-001.md", [
      "# 第 1 章：密信",
      "## 本章目標", "拿到密信。",
      "## 節拍", "- 發現密信", "- 被追（轉）",
      "## 情緒", "不安",
      "## 伏筆", "- F001：埋",
      "## 字數", "2000-2500",
      "## 停筆點", "門外有人。", "",
    ].join("\n"));
    write(book, "outline/storyboard-001.md", [
      "## 場景", "- 林晚：她在戲台找到信",
      "## 揭露順序", "- 先看到信", "- 再看到人",
      "## 聲音", "雨聲。",
      "## 剪接", "- 信的特寫切到臉", "",
    ].join("\n"));
    const migrated = outline.migrateOutline(book, { apply: true });
    // 章綱 Markdown 沒有文件可以包：章級欄位在切點表、節拍在正本，兩邊都不是這個腳本寫的。
    assert.equal(migrated.some((row) => row.kind === "chapter-card"), false);
    assert.equal(existsSync(join(book, "outline/chapter-001.json")), false);
    assert.equal(existsSync(join(book, "outline/chapter-cuts.json")), false);

    // 章卡這個 kind 已經不存在，點名它只會得到 unsupported。
    assert.deepEqual(outline.structureOutline(book, { targets: ["chapter-card:1"] }).map((row) => row.action), ["unsupported"]);

    // 遷移已經一次做完，structure 指令對既有 JSON 是冪等的 no-op。
    const rows = outline.structureOutline(book, { targets: ["book-outline", "scene-plan:1"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["unchanged", "unchanged"]);

    const bookOutline = JSON.parse(readFileSync(join(book, "outline/outline.json"), "utf8"));
    assert.equal(bookOutline.sections.summary, "全書總綱。");
    assert.deepEqual(bookOutline.sections.volumes[1], { number: 2, title: "承", premise: "反派現身", chapter_range: "11-20" });
    assert.deepEqual(bookOutline.sections.threads, [{ id: "P01", promise: "母親的手稿", payoff: "第20章" }]);
    assert.equal(bookOutline.sections.notes.text, "作者手記。");
    // 大綱也接審核帳本：文件只存 ref，帳本是獨立檔案。
    assert.match(bookOutline.sections.review_id, /^review:[0-9a-f]{16}$/u);
    const bookLedger = JSON.parse(readFileSync(join(book, ".story/reviews/book-outline/" + bookOutline.sections.review_id.slice("review:".length) + ".json"), "utf8"));
    assert.equal(bookLedger.subject, "book-outline:main");

    const plan = JSON.parse(readFileSync(join(book, "outline/scene-plan-001.json"), "utf8"));
    assert.deepEqual(plan.sections.scenes, [{ viewpoint_id: "character:林晚", want: "她在戲台找到信" }]);
    assert.deepEqual(plan.sections.reveal_order, ["先看到信", "再看到人"]);
    assert.equal(plan.sections.sound, "雨聲。");
    assert.equal(plan.sections.cuts, undefined);
    assert.equal(plan.sections.notes.text, "## 剪接\n- 信的特寫切到臉");
    for (const file of ["outline/outline.json", "outline/scene-plan-001.json"]) {
      assert.equal(JSON.parse(readFileSync(join(book, file), "utf8")).md_body, undefined, file);
    }

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    for (const [kind, file] of [["book-outline", "outline/outline.json"], ["scene-plan", "outline/scene-plan-001.json"]]) {
      const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", kind + ".schema.json"), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, JSON.parse(readFileSync(join(book, file), "utf8")), undefined, "$", refs), [], kind);
    }

    assert.ok(outline.structureOutline(book, { targets: ["book-outline", "scene-plan:1"] }).every((row) => row.action === "unchanged"));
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
    assert.match(document.sections.review_id, /^review:[0-9a-f]{16}$/u);
    const ledger = JSON.parse(readFileSync(join(book, ".story/reviews/volume-outline/" + document.sections.review_id.slice("review:".length) + ".json"), "utf8"));
    assert.equal(ledger.subject, "volume-outline:1");
    assert.equal(document.sections.character_arcs[0].character_id, null);
    assert.deepEqual(document.sections.arc_directions, ["從工具人到創作者，林晚改變。"]);
  }));
});

describe("outline migrate", () => {
  it("writes the scene plan under its own name, not the director's storyboard", () => withBook((book) => {
    // 分鏡（director 的來源文件）是 outline/storyboard-{NNN}.json；場景計畫是另一回事，
    // 它用自己的名字。舊的 `.md` 檔名仍然是讀取來源，不做舊 JSON 路徑的相容讀取。
    write(book, "settings/characters/林晚.md", "林晚\n");
    for (const [rel, text] of Object.entries(SOURCES)) write(book, rel, text);

    const mapped = outline.matchKind("storyboard-001.md");
    assert.equal(mapped.kind, "scene-plan");
    assert.equal(mapped.id, "1");
    assert.equal(mapped.file, "scene-plan-001");

    const rows = outline.migrateOutline(book, { apply: true });
    const sceneRow = rows.find((row) => row.from === "outline/storyboard-001.md");
    assert.equal(sceneRow.action, "create");
    assert.equal(sceneRow.to, "outline/scene-plan-001.json");

    const document = JSON.parse(readFileSync(join(book, "outline/scene-plan-001.json"), "utf8"));
    assert.equal(document.kind, "scene-plan");
    assert.deepEqual(document.sections.scenes, [{ viewpoint_id: "character:林晚", want: "她在戲台找到信" }]);
    // 場景計畫不再寫 outline/storyboard-001.json：那個名字留給分鏡，兩邊不會撞檔。
    assert.equal(existsSync(join(book, "outline/storyboard-001.json")), false);
    // 原始 Markdown 保持原樣；沒有遷移器，也不新增舊路徑的相容讀取。
    assert.equal(readFileSync(join(book, "outline/storyboard-001.md"), "utf8"), SOURCES["outline/storyboard-001.md"]);
    assert.deepEqual(outline.structureOutline(book, { targets: ["scene-plan:1"] }).map((row) => row.action), ["unchanged"]);
  }));

  it("wraps every outline document as JSON and keeps the Markdown", () => withBook((book) => {
    write(book, "settings/characters/林晚.md", "林晚\n");
    for (const [rel, text] of Object.entries(SOURCES)) write(book, rel, text);
    // 章綱 Markdown 照舊留在原處：沒有章卡這種文件會接住它。
    write(book, "outline/chapter-001.md", "## 本章目標\n拿到密信。\n");

    const dry = outline.migrateOutline(book);
    assert.equal(dry.length, 3);
    assert.ok(dry.every((row) => row.action === "create"));
    assert.equal(existsSync(join(book, "outline/outline.json")), false);

    const applied = outline.migrateOutline(book, { apply: true });
    assert.equal(applied.length, 3);

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    for (const [kind, spec] of Object.entries(DOCUMENTS)) {
      const document = JSON.parse(readFileSync(join(book, spec.file), "utf8"));
      assert.equal(document.kind, kind);
      // 一次做完：不寫 md_body，段落已經在同一份 JSON 裡。
      assert.equal(document.md_body, undefined, kind);
      assert.ok(Object.keys(document.sections ?? {}).length >= 1, kind);
      const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", spec.schema), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", refs), [], kind);
    }

    assert.equal(readFileSync(join(book, "outline/volume-01.md"), "utf8"), SOURCES["outline/volume-01.md"]);
    assert.ok(outline.migrateOutline(book).every((row) => row.action === "unchanged"));
    assert.equal(existsSync(join(book, "outline/chapter-001.json")), false);
    // 切點表是細綱的切點，由分鏡投影寫，遷移不替它生檔。
    assert.equal(existsSync(join(book, "outline/chapter-cuts.json")), false);
  }));

  it("keeps text that maps to no section in sections.notes without aborting the batch", () => withBook((book) => {
    // 沒有 settings/characters，分鏡的視角對不上；卷綱那行也不是段落標題。兩者都不准中止整批。
    const sceneSource = "## 場景\n- 路人：路過\n";
    write(book, "outline/storyboard-001.md", sceneSource);
    write(book, "outline/volume-01.md", "這段映射不到\n\n## 章節範圍\n第 1–10 章\n");

    const rows = outline.migrateOutline(book, { apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["create", "create"]);

    const plan = JSON.parse(readFileSync(join(book, "outline/scene-plan-001.json"), "utf8"));
    assert.equal(plan.md_body, undefined);
    assert.equal(plan.sections.notes.text, "路人：路過");
    const volume = JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8"));
    assert.equal(volume.md_body, undefined);
    assert.equal(volume.sections.chapter_range, "第 1–10 章");
    assert.equal(volume.sections.notes.text, "這段映射不到");
    // 原 Markdown 原封不動。
    assert.equal(readFileSync(join(book, "outline/storyboard-001.md"), "utf8"), sceneSource);
  }));

  it("accepts a real character entry name as a character reference", () => {
    // 真實書的角色條目名就是中文（`settings/characters/江晨.md`），所以 CharacterRef 的 id 段
    // 沿用 Ref 的規則：中文名字必須合格，而不是被擋。只有 kind 不對、id 段為空或含空白才擋。
    const core = JSON.parse(readFileSync(join(resolve("packages/knowledge/oh-story"), "shared", "references", "data", "core.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    const checkRef = (value) => jsonSchema.validate(core.$defs.CharacterRef, value, core, "$", refs);
    for (const good of ["character:江晨", "character:周薄森", "character:aya-2"]) {
      assert.deepEqual(checkRef(good), [], good);
    }
    for (const bad of ["character:", "character:江 晨", "place:江晨", "江晨"]) {
      assert.ok(checkRef(bad).length > 0, bad);
    }
  });

  it("checks every document even without apply", () => withBook((book) => {
    // 沒有 apply 也照樣跑結構函式與段落檢查：不會先規劃、之後才發現寫不下去。
    write(book, "outline/volume-01.md", "## 章節範圍\n第 1–10 章\n");
    assert.deepEqual(outline.migrateOutline(book).map((row) => row.action), ["create"]);
    assert.equal(existsSync(join(book, "outline/volume-01.json")), false);
  }));

  it("appends leftover text to notes that already exist", () => withBook((book) => {
    // 舊兩段式的產物：md_body 還在，且 notes 已經有內容。兩邊都要留下來。
    write(book, "outline/outline.json", JSON.stringify({
      schema_version: 1,
      kind: "book-outline",
      id: null,
      md_body: "這段映射不到\n",
      sections: { notes: { text: "既有的 notes。" } },
    }, null, 2) + "\n");

    const rows = outline.structureOutline(book, { targets: ["book-outline"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["structured"]);

    const document = JSON.parse(readFileSync(join(book, "outline/outline.json"), "utf8"));
    assert.equal(document.md_body, undefined);
    assert.equal(document.sections.notes.text, "既有的 notes。\n\n這段映射不到");
  }));

  it("reports a conflict instead of overwriting", () => withBook((book) => {
    write(book, "outline/volume-01.md", "## 章節範圍\n第 1–10 章\n");
    outline.migrateOutline(book, { apply: true });
    write(book, "outline/volume-01.md", "## 章節範圍\n第 11–20 章\n");

    assert.equal(outline.migrateOutline(book)[0].action, "conflict");
    const first = JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8"));
    assert.equal(first.md_body, undefined);
    assert.equal(first.sections.chapter_range, "第 1–10 章");

    assert.equal(outline.migrateOutline(book, { apply: true, force: true })[0].action, "update");
    const second = JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8"));
    assert.equal(second.md_body, undefined);
    assert.equal(second.sections.chapter_range, "第 11–20 章");
  }));

  it("does not create a ledger for a document it refused to write", () => withBook((book) => {
    write(book, "outline/volume-01.md", "## 章節範圍\n第 1–10 章\n");
    outline.migrateOutline(book, { apply: true });
    const document = JSON.parse(readFileSync(join(book, "outline/volume-01.json"), "utf8"));
    const ledgerFile = join(book, ".story/reviews/volume-outline/" + document.sections.review_id.slice("review:".length) + ".json");
    rmSync(ledgerFile);

    write(book, "outline/volume-01.md", "## 章節範圍\n第 11–20 章\n");
    assert.equal(outline.migrateOutline(book, { apply: true })[0].action, "conflict");
    assert.equal(existsSync(ledgerFile), false, "沒寫文件就不該建帳本");
  }));
});
