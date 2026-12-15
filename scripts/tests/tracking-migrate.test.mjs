import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const tracking = require(join(scripts, "tracking_migrate.js"));
const schemasRoot = resolve("packages/knowledge/oh-story/skills/story-proposal");
const jsonSchema = require(join(schemasRoot, "scripts", "json-schema.js"));

function makeBook() {
  return mkdtempSync(join(tmpdir(), "tracking-migrate-"));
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

const BOOK = resolve("scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网");

const SOURCES = {
  "tracking/context.md": "## 當前位置\n- 第2章\n",
  "tracking/foreshadow.md": "| ID | 內容 |\n|---|---|\n| F001 | 密信 |\n",
  "tracking/records/ch-001.md": "# 第1章記錄\n事件。\n",
  "tracking/characters/林晚.md": "# 林晚\n- 位置：戲台\n",
  "tracking/timeline/作者真相.md": "| ID | 事實 |\n|---|---|\n| E001 | 失火 |\n",
};

const DOCUMENTS = {
  "tracking-context": { file: "tracking/context.json", schema: "tracking-context.schema.json", id: "context" },
  "tracking-foreshadow": { file: "tracking/foreshadow.json", schema: "tracking-foreshadow.schema.json", id: "foreshadow" },
  "tracking-record": { file: "tracking/records/ch-001.json", schema: "tracking-record.schema.json", id: "1" },
  "tracking-character": { file: "tracking/characters/林晚.json", schema: "tracking-character.schema.json", id: "林晚" },
  "tracking-timeline": { file: "tracking/timeline/作者真相.json", schema: "tracking-timeline.schema.json", id: "作者真相" },
};

describe("tracking structure", () => {
  it("maps a rendered character snapshot into sections", () => withBook((book) => {
    write(book, "tracking/characters/林晚.md", [
      "# 林晚｜当前状态",
      "",
      "- 状态修订：2",
      "- 截至章节：第5章",
      "- 身份：剧团继承人",
      "- 位置：戏台",
      "- 当前目标：拿回产权",
      "- 身心状态：疲惫",
      "",
      "## 能力与资源",
      "- 会唱戏",
      "- 无",
      "",
      "## 关键关系",
      "- 江晨：互相利用",
      "",
      "## 已知信息",
      "- 知道密信",
      "",
      "## 未结事项",
      "- 找凶手",
      "",
    ].join("\n"));
    tracking.migrateTracking(book, { apply: true });

    const rows = tracking.structureTracking(book, { targets: ["tracking-character:林晚"], apply: true });
    assert.equal(rows[0].action, "structured");

    const document = JSON.parse(readFileSync(join(book, "tracking/characters/林晚.json"), "utf8"));
    assert.equal(document.sections.identity, "剧团继承人");
    assert.equal(document.sections.location, "戏台");
    assert.equal(document.sections.goal, "拿回产权");
    assert.equal(document.sections.state, "疲惫");
    assert.deepEqual(document.sections.abilities_resources, ["会唱戏"]);
    assert.deepEqual(document.sections.relationships, ["江晨：互相利用"]);
    assert.deepEqual(document.sections.beliefs, ["知道密信"]);
    assert.deepEqual(document.sections.open_threads, ["找凶手"]);
    assert.deepEqual(document.sections.header, { title: "林晚", state_revision: 2, through_chapter: 5 });

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "tracking-character.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", { "oh-story/core/v1": core }), []);

    assert.equal(tracking.structureTracking(book, { targets: ["tracking-character:林晚"] })[0].action, "unchanged");
  }));
});

describe("tracking structure passes", () => {
  it("structures context, foreshadow, record and timeline", () => withBook((book) => {
    write(book, "tracking/context.md", [
      "# 上下文｜當前狀態",
      "- 故事時間：第二天",
      "- 江晨｜宣傳兵",
      "- F001｜密信｜埋第1章",
      "## 當前位置", "- 卷：第一卷", "- 場景：戲台",
      "## 長期約束", "- 不得寫死主角結局",
      "## 近三章速記", "- 第3章｜主角拿到密信",
      "## 下一章承諾", "- 找到兇手",
      "## 連貫性風險", "- 第21章尚無細綱", "",
    ].join("\n"));
    write(book, "tracking/foreshadow.md", [
      "# 伏筆當前狀態",
      "| ID | 內容 | 埋設章 | 計劃回收章 | 狀態 | 重要度 | 最近變更章 |",
      "|---|---|---:|---:|---|---|---:|",
      "| F001 | 密信 | 第3章 | 第12章 | 已埋 | 高 | 第5章 |", "",
    ].join("\n"));
    write(book, "tracking/records/ch-001.md", [
      "# 第001章 · 開場",
      "- 結果：主角入局",
      "- 下一章承諾：找兇手；守住戲台",
      "## 角色變化", "- 林晚｜核心｜拿到密信",
      "## 伏筆變化", "- F001｜已埋｜密信｜回收第12章",
      "## 時間與揭示", "- E001｜第一天｜事實：戲台失火｜讀者：看到火光｜已揭示",
      "## 連貫性約束", "- 戲台不能重建", "",
    ].join("\n"));
    write(book, "tracking/timeline/作者真相.md", [
      "# 作者真相時間線",
      "| ID | 首次登記章 | 故事時間 | 客觀事實 | 讀者當前認知 | 揭示狀態 | 實際揭示章 |",
      "|---|---:|---|---|---|---|---:|",
      "| E001 | 第3章 | 第一天 | 戲台失火 | 看到火光 | 已揭示 | 第5章 |", "",
    ].join("\n"));
    tracking.migrateTracking(book, { apply: true });

    const targets = ["tracking-context:context", "tracking-foreshadow:foreshadow", "tracking-record:1", "tracking-timeline:作者真相"];
    assert.deepEqual(tracking.structureTracking(book, { targets, apply: true }).map((row) => row.action), ["structured", "structured", "structured", "structured"]);

    const context = JSON.parse(readFileSync(join(book, "tracking/context.json"), "utf8"));
    assert.deepEqual(context.sections.position, { volume: "第一卷", scene: "戲台", story_time: "第二天" });
    assert.deepEqual(context.sections.long_term_constraints, ["不得寫死主角結局"]);
    assert.deepEqual(context.sections.recent_chapters, [{ chapter: 3, summary: "主角拿到密信" }]);
    assert.deepEqual(context.sections.next_chapter_commitments, ["找到兇手"]);
    assert.deepEqual(context.sections.continuity_risks, ["第21章尚無細綱"]);
    assert.deepEqual(context.sections.character_states, ["江晨｜宣傳兵"]);
    assert.deepEqual(context.sections.active_promises, ["F001｜密信｜埋第1章"]);

    const foreshadow = JSON.parse(readFileSync(join(book, "tracking/foreshadow.json"), "utf8"));
    assert.deepEqual(foreshadow.sections.entries.F001, {
      id: "F001", summary: "密信", planted_chapter: 3, planned_resolution_chapter: 12,
      status: "已埋", importance: "高", updated_chapter: 5,
    });

    const record = JSON.parse(readFileSync(join(book, "tracking/records/ch-001.json"), "utf8"));
    assert.equal(record.sections.title, "開場");
    assert.equal(record.sections.result, "主角入局");
    assert.deepEqual(record.sections.next_chapter_commitments, ["找兇手", "守住戲台"]);
    assert.deepEqual(record.sections.character_changes, ["林晚｜核心｜拿到密信"]);
    assert.equal(record.sections.timeline_events.length, 1);
    assert.deepEqual(record.sections.constraints, ["戲台不能重建"]);

    const timeline = JSON.parse(readFileSync(join(book, "tracking/timeline/作者真相.json"), "utf8"));
    assert.equal(timeline.sections.entries.E001.first_recorded_chapter, 3);
    assert.equal(timeline.sections.entries.E001.reveal_chapter, 5);
    assert.equal(timeline.sections.entries.E001.updated_chapter, 5);
    assert.equal(timeline.sections.entries.E001.reveal_status, "已揭示");

    const files = {
      "tracking-context": { file: "tracking/context.json", schema: "tracking-context.schema.json" },
      "tracking-foreshadow": { file: "tracking/foreshadow.json", schema: "tracking-foreshadow.schema.json" },
      "tracking-record": { file: "tracking/records/ch-001.json", schema: "tracking-record.schema.json" },
      "tracking-timeline": { file: "tracking/timeline/作者真相.json", schema: "tracking-timeline.schema.json" },
    };
    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const trackingDefs = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "tracking.schema.json"), "utf8"));
    const refs = { "oh-story/core/v1": core, "oh-story/tracking/v1": trackingDefs };
    for (const [kind, spec] of Object.entries(files)) {
      const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", spec.schema), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, JSON.parse(readFileSync(join(book, spec.file), "utf8")), undefined, "$", refs), [], kind);
    }

    assert.ok(tracking.structureTracking(book, { targets }).every((row) => row.action === "unchanged"));
  }));
});

describe("tracking migrate", () => {
  it("wraps every tracking view as JSON and keeps the Markdown", () => withBook((book) => {
    for (const [rel, text] of Object.entries(SOURCES)) write(book, rel, text);

    const dry = tracking.migrateTracking(book);
    assert.equal(dry.length, 5);
    assert.ok(dry.every((row) => row.action === "create"));
    assert.equal(existsSync(join(book, "tracking/context.json")), false);

    tracking.migrateTracking(book, { apply: true });

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const trackingDefs = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "tracking.schema.json"), "utf8"));
    const refs = { "oh-story/core/v1": core, "oh-story/tracking/v1": trackingDefs };
    for (const [kind, spec] of Object.entries(DOCUMENTS)) {
      const document = JSON.parse(readFileSync(join(book, spec.file), "utf8"));
      assert.equal(document.kind, kind);
      assert.equal(document.id, spec.id);
      assert.equal(document.md_body, SOURCES[spec.file.replace(/\.json$/u, ".md")]);
      const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", spec.schema), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", refs), [], kind);
      assert.equal(readFileSync(join(book, spec.file.replace(/\.json$/u, ".md")), "utf8"), SOURCES[spec.file.replace(/\.json$/u, ".md")]);
    }

    assert.ok(tracking.migrateTracking(book).every((row) => row.action === "unchanged"));
  }));

  it("reports a conflict instead of overwriting", () => withBook((book) => {
    write(book, "tracking/context.md", "第一版\n");
    tracking.migrateTracking(book, { apply: true });
    write(book, "tracking/context.md", "第二版\n");

    assert.equal(tracking.migrateTracking(book)[0].action, "conflict");
    assert.equal(JSON.parse(readFileSync(join(book, "tracking/context.json"), "utf8")).md_body, "第一版\n");

    assert.equal(tracking.migrateTracking(book, { apply: true, force: true })[0].action, "update");
    assert.equal(JSON.parse(readFileSync(join(book, "tracking/context.json"), "utf8")).md_body, "第二版\n");
  }));

  it("leaves views owned by the tracking commit writer to that writer", () => withBook((book) => {
    mkdirSync(join(book, "tracking"), { recursive: true });
    copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
    write(book, "tracking/foreshadow.md", "過期的視圖\n");
    write(book, "tracking/timeline/作者真相.md", "舊名的視圖\n");
    write(book, "tracking/records/ch-001.md", "# 第1章記錄\n事件。\n");

    const rows = tracking.migrateTracking(book, { apply: true });

    assert.deepEqual(rows.map((row) => row.kind), ["tracking-record"]);
    assert.equal(existsSync(join(book, "tracking/foreshadow.json")), false);
    assert.equal(readFileSync(join(book, "tracking/foreshadow.md"), "utf8"), "過期的視圖\n");
  }));
});
