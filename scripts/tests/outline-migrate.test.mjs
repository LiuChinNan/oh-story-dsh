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

// 以 schema 判定产出：章卡与切点表都要各自合格，迁移才算没把字段搬到没人认的地方。
function validateAgainst(kind, value) {
  const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
  const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
  const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", kind + ".schema.json"), "utf8"));
  return jsonSchema.validate(schema, value, undefined, "$", refs);
}

// 遷移現在一次做完，所以這些 Markdown 必須全部映射得到段落；映射不到的文件會被拒絕。
const SOURCES = {
  "outline/outline.md": "## 摘要\n全書總綱。\n",
  "outline/volume-01.md": "## 章節範圍\n第 1–10 章\n",
  "outline/chapter-001.md": "## 本章目標\n拿到密信。\n",
  "outline/storyboard-001.md": "## 場景\n- 林晚：她在戲台找到信\n",
};

const DOCUMENTS = {
  "book-outline": { file: "outline/outline.json", schema: "book-outline.schema.json" },
  "volume-outline": { file: "outline/volume-01.json", schema: "volume-outline.schema.json" },
  "chapter-card": { file: "outline/chapter-001.json", schema: "chapter-card.schema.json" },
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

  it("moves a legacy chapter card's planning fields onto its cut row", () => withBook((book) => {
    // 舊產物：章卡還帶著章級欄位。structure 把它們搬到那一章的切點列，章卡只留敘事結構。
    const cardFile = write(book, "outline/chapter-001.json", JSON.stringify({
      schema_version: 1,
      kind: "chapter-card",
      id: "1",
      sections: {
        summary: "拿到密信。",
        goal: "保住密信不被搜走",
        beats: [{ beat: "發現密信", serial_id: "B1" }, { beat: "被追", serial_id: "B2" }],
        title: "密信",
        word_range: { min: 2000, max: 2500 },
        word_basis: "可見字元",
        stop_point: "門外有人。",
        hook: "信裡寫了什麼",
        stage: "開篇",
        notes: { text: "作者手記。" },
        cast: ["character:林晚"],
      },
    }, null, 2) + "\n");

    const rows = outline.structureOutline(book, { targets: ["chapter-card:1"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["structured"]);
    assert.equal(rows[0].cutFile, "outline/chapter-cuts.json");

    const card = JSON.parse(readFileSync(cardFile, "utf8"));
    assert.deepEqual(Object.keys(card.sections).sort(), ["beats", "goal", "summary"]);
    // 分邊用的暫存鍵不外溢：章卡檔裡只有章卡的文件形狀。
    assert.equal(card.chapter_cut, undefined);
    assert.deepEqual(validateAgainst("chapter-card", card), []);

    const cuts = JSON.parse(readFileSync(join(book, "outline/chapter-cuts.json"), "utf8"));
    assert.deepEqual(cuts.cuts, [{
      cut_slug: "cut-001",
      chapter: 1,
      // 章卡已帶 serial_id 就沿用：那些 id 是正本與切點表已经在指的東西。
      beat_ids: ["B1", "B2"],
      status: "draft",
      display_name: "密信",
      cast: ["character:林晚"],
      word_range: { min: 2000, max: 2500 },
      word_basis: "可見字元",
      stop_point: "門外有人。",
      hook: "信裡寫了什麼",
      stage: "開篇",
      notes: { text: "作者手記。" },
    }]);
    assert.deepEqual(validateAgainst("chapter-cuts", cuts), []);

    // 冪等：章卡與切點表都不再變動，也不会生出第二列。
    assert.deepEqual(outline.structureOutline(book, { targets: ["chapter-card:1"], apply: true }).map((row) => row.action), ["unchanged"]);
    assert.deepEqual(outline.structureOutline(book, { targets: ["chapter-card:1"] }).map((row) => row.action), ["unchanged"]);
    const again = JSON.parse(readFileSync(join(book, "outline/chapter-cuts.json"), "utf8"));
    assert.deepEqual(again, cuts);
  }));

  it("keeps an existing cut row's identity, status and revision when its chapter is migrated again", () => withBook((book) => {
    write(book, "outline/chapter-cuts.json", JSON.stringify({
      schema_version: 1,
      kind: "chapter-cuts",
      id: "cuts",
      revision: 4,
      cuts: [
        { cut_slug: "cut-009", chapter: 9, beat_ids: ["beat-01"], status: "approved", display_name: "第九章" },
        { cut_slug: "cut-001", chapter: 1, beat_ids: ["beat-01"], status: "approved", prose_path: "chapters/第001章.md" },
      ],
    }, null, 2) + "\n");
    write(book, "outline/chapter-001.md", [
      "## 本章目標", "拿到密信。",
      "## 節拍", "- 發現密信",
      "## 停筆點", "門外有人。", "",
    ].join("\n"));

    outline.migrateOutline(book, { apply: true });
    const cuts = JSON.parse(readFileSync(join(book, "outline/chapter-cuts.json"), "utf8"));
    // 表的版本與工作流程狀態都是作者的決定，遷移不動它們。
    assert.equal(cuts.revision, 4);
    assert.equal(cuts.id, "cuts");
    assert.deepEqual(cuts.cuts.map((row) => row.chapter), [1, 9]);
    assert.equal(cuts.cuts.length, 2);
    const first = cuts.cuts[0];
    assert.equal(first.cut_slug, "cut-001");
    assert.equal(first.status, "approved");
    // 別的工具寫的欄位留著，遷移只換自己那幾欄。
    assert.equal(first.prose_path, "chapters/第001章.md");
    assert.deepEqual(first.beat_ids, ["beat-01"]);
    assert.equal(first.stop_point, "門外有人。");
    assert.deepEqual(validateAgainst("chapter-cuts", cuts), []);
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

    // 遷移已經一次做完，structure 指令對既有 JSON 是冪等的 no-op。
    const rows = outline.structureOutline(book, { targets: ["book-outline", "chapter-card:1", "scene-plan:1"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["unchanged", "unchanged", "unchanged"]);

    const bookOutline = JSON.parse(readFileSync(join(book, "outline/outline.json"), "utf8"));
    assert.equal(bookOutline.sections.summary, "全書總綱。");
    assert.deepEqual(bookOutline.sections.volumes[1], { number: 2, title: "承", premise: "反派現身", chapter_range: "11-20" });
    assert.deepEqual(bookOutline.sections.threads, [{ id: "P01", promise: "母親的手稿", payoff: "第20章" }]);
    assert.equal(bookOutline.sections.notes.text, "作者手記。");

    const card = JSON.parse(readFileSync(join(book, "outline/chapter-001.json"), "utf8"));
    assert.equal(card.sections.goal, "拿到密信。");
    assert.deepEqual(card.sections.beats, [{ beat: "發現密信", is_turn: false }, { beat: "被追", is_turn: true }]);
    assert.deepEqual(card.sections.emotion, { start: "不安" });
    assert.deepEqual(card.sections.foreshadow, [{ promise_id: "F001", move: "plant", note: "埋" }]);
    // 章級的規劃欄位不留在章卡：章名、字數、停筆點都是那一章切點列的欄位。
    for (const moved of ["title", "display_name", "word_range", "word_basis", "stop_point", "hook", "stage", "notes", "cast"]) {
      assert.equal(card.sections[moved], undefined, moved);
    }

    const cuts = JSON.parse(readFileSync(join(book, "outline/chapter-cuts.json"), "utf8"));
    assert.equal(cuts.kind, "chapter-cuts");
    assert.equal(cuts.schema_version, 1);
    assert.equal(cuts.revision, 0);
    // 章卡的節拍沒有 id，切點表按章內順序鑄 beat-01、beat-02；章名成了 display_name。
    assert.deepEqual(cuts.cuts, [{
      cut_slug: "cut-001",
      chapter: 1,
      beat_ids: ["beat-01", "beat-02"],
      status: "draft",
      display_name: "密信",
      word_range: { min: 2000, max: 2500 },
      stop_point: "門外有人。",
    }]);
    const chapterRow = migrated.find((row) => row.kind === "chapter-card");
    assert.equal(chapterRow.cutFile, "outline/chapter-cuts.json");

    const plan = JSON.parse(readFileSync(join(book, "outline/scene-plan-001.json"), "utf8"));
    assert.deepEqual(plan.sections.scenes, [{ viewpoint_id: "character:林晚", want: "她在戲台找到信" }]);
    assert.deepEqual(plan.sections.reveal_order, ["先看到信", "再看到人"]);
    assert.equal(plan.sections.sound, "雨聲。");
    assert.equal(plan.sections.cuts, undefined);
    assert.equal(plan.sections.notes.text, "## 剪接\n- 信的特寫切到臉");
    for (const file of ["outline/outline.json", "outline/chapter-001.json", "outline/scene-plan-001.json"]) {
      assert.equal(JSON.parse(readFileSync(join(book, file), "utf8")).md_body, undefined, file);
    }

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    for (const [kind, file] of [["book-outline", "outline/outline.json"], ["chapter-card", "outline/chapter-001.json"], ["chapter-cuts", "outline/chapter-cuts.json"], ["scene-plan", "outline/scene-plan-001.json"]]) {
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

    const dry = outline.migrateOutline(book);
    assert.equal(dry.length, 4);
    assert.ok(dry.every((row) => row.action === "create"));
    assert.equal(existsSync(join(book, "outline/outline.json")), false);

    const applied = outline.migrateOutline(book, { apply: true });
    assert.equal(applied.length, 4);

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
    // 那一章只有本章目標：沒有章級欄位也沒有節拍可搬，所以不生出切點表。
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

  it("keeps unmappable chapter card headings in notes too", () => withBook((book) => {
    // demo fixture 的實際形狀：`## 細綱（第 N 章）` 不是可映射的段落標題。
    write(book, "outline/chapter-001.md", [
      "## 細綱（第 1 章）",
      "- 場景： rehearsal room",
      "- 目的： 站穩位置",
      "",
    ].join("\n"));

    const rows = outline.migrateOutline(book, { apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["create"]);
    // notes 是切點的欄位：章卡裡不再有它，未對應的說明跟著那一章的切點列走。
    const card = JSON.parse(readFileSync(join(book, "outline/chapter-001.json"), "utf8"));
    assert.equal(card.md_body, undefined);
    assert.equal(card.sections.notes, undefined);
    const cuts = JSON.parse(readFileSync(join(book, "outline/chapter-cuts.json"), "utf8"));
    assert.equal(cuts.cuts.length, 1);
    assert.equal(cuts.cuts[0].cut_slug, "cut-001");
    assert.match(cuts.cuts[0].notes.text, /^## 細綱（第 1 章）/u);
    assert.ok(cuts.cuts[0].notes.text.includes("- 場景： rehearsal room"));
    assert.ok(cuts.cuts[0].notes.text.includes("- 目的： 站穩位置"));
  }));

  it("migrates a cast heading into character references", () => withBook((book) => {
    // `cast` 是角色清單，所以遷移出来的名字要写成 `character:<名字>`，
    // 與分鏡場景的 present_ids 用同一種邏輯身分；只有已带前綴的值不重複加。
    write(book, "outline/chapter-001.md", [
      "## 本章目標", "拿到密信。",
      "## 出場角色", "- 江晨", "- 周薄森", "",
    ].join("\n"));

    assert.deepEqual(outline.migrateOutline(book, { apply: true }).map((row) => row.action), ["create"]);
    const card = JSON.parse(readFileSync(join(book, "outline/chapter-001.json"), "utf8"));
    // cast 是那一章切點的欄位：章卡裡不再有它，名字的寫法不變。
    assert.equal(card.sections.cast, undefined);
    const cuts = JSON.parse(readFileSync(join(book, "outline/chapter-cuts.json"), "utf8"));
    assert.deepEqual(cuts.cuts[0].cast, ["character:江晨", "character:周薄森"]);

    const core = JSON.parse(readFileSync(join(resolve("packages/knowledge/oh-story"), "shared", "references", "data", "core.schema.json"), "utf8"));
    const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "chapter-card.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(schema, card, undefined, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core }), []);

    // 真實書的角色條目名就是中文（`settings/characters/江晨.md`），所以 CharacterRef 的 id 段
    // 沿用 Ref 的規則：上面遷移出来的 `character:江晨` 必須合格，而不是被擋。
    const checkRef = (value) => jsonSchema.validate(core.$defs.CharacterRef, value, core, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core });
    for (const good of ["character:江晨", "character:周薄森", "character:aya-2"]) {
      assert.deepEqual(checkRef(good), [], good);
    }
    // 只有 kind 不對、id 段為空或含空白才擋。
    for (const bad of ["character:", "character:江 晨", "place:江晨", "江晨"]) {
      assert.ok(checkRef(bad).length > 0, bad);
    }
  }));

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
});

/**
 * 章卡與切點表的欄位分界。寫在這一節是为了讓兩份欄位清單是被斷言的契約，
 * 而不是只存在註解裡的說明；搬到切點那側的只有清單裡那幾欄，其他欄位留在章卡。
 */
describe("chapter card and cut field split", () => {
  it("keeps the card fields on the card and moves the cut fields, renaming only the title", () => {
    const { card, cut } = outline.splitCardSections({
      summary: "概括",
      goal: "目標",
      beats: [],
      triggers_before: [],
      triggers_after: [],
      emotion: { start: "不安" },
      foreshadow: [],
      core_events: [],
      intimate: {},
      storyboard: { storyboard_slug: "ch1-board", revision: 1 },
      title: "章名",
      word_range: { min: 2000, max: 2500 },
      word_basis: "可見字元",
      stop_point: "門外有人。",
      hook: "信裡寫了什麼",
      stage: "開篇",
      notes: { text: "手記" },
      review_id: "review:abc123",
      cast: ["character:林晚"],
    });
    assert.deepEqual(Object.keys(card).sort(), [...outline.CARD_LEVEL_FIELDS].sort());
    assert.deepEqual(Object.keys(cut).sort(), ["cast", "display_name", "hook", "notes", "review_id", "stage", "stop_point", "word_basis", "word_range"]);
    assert.equal(cut.display_name, "章名");
    assert.equal(cut.title, undefined);
    // 章級欄位清單就是上面那些名字；兩份清單相加就是解析可能产出的全部欄位。
    assert.deepEqual([...outline.CUT_LEVEL_FIELDS].sort(), ["cast", "hook", "notes", "review_id", "stage", "stop_point", "title", "word_basis", "word_range"].sort());
  });

  it("leaves a key that is in neither list on the card", () => {
    // 在這裡憑空新增一個切點欄位，等於另立一份契約；所以未列名的欄位留在原處。
    const { card, cut } = outline.splitCardSections({ hand_written: "作者自己加的欄位" });
    assert.deepEqual(card, { hand_written: "作者自己加的欄位" });
    assert.deepEqual(cut, {});
  });

  it("carries the split part aside, so the card document never holds it", () => {
    const structured = outline.structureChapterCard({
      schema_version: 1,
      kind: "chapter-card",
      id: "1",
      sections: { summary: "概括", stop_point: "門外有人。" },
    });
    assert.deepEqual(structured.sections, { summary: "概括" });
    assert.deepEqual(structured.chapter_cut, { stop_point: "門外有人。" });
  });
});
