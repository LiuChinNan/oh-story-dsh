import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { copyFixtureBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const tracking = require(join(scripts, "tracking_migrate.js"));
const knowledgeMigrate = require(join(scripts, "knowledge_migrate.js"));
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

const SOURCES = {
  // 遷移現在一次做完，所以這些視圖必須全部映射得到段落；映射不到的會被拒絕。
  "tracking/context.md": "# 上下文｜當前狀態\n## 當前位置\n- 卷：第一卷\n- 場景：戲台\n",
  "tracking/foreshadow.md": [
    "# 伏筆當前狀態",
    "| ID | 內容 | 埋設章 | 計劃回收章 | 狀態 | 重要度 | 最近變更章 |",
    "|---|---|---:|---:|---|---|---:|",
    "| F001 | 密信 | 第3章 | 第12章 | 已埋 | 高 | 第5章 |", "",
  ].join("\n"),
  "tracking/records/ch-001.md": "# 第001章 · 開場\n- 結果：主角入局\n",
  "tracking/characters/林晚.md": "# 林晚｜當前狀態\n- 狀態修訂：2\n- 位置：戲台\n",
  "tracking/timeline/作者真相.md": [
    "# 作者真相時間線",
    "| ID | 首次登記章 | 故事時間 | 客觀事實 | 讀者當前認知 | 揭示狀態 | 實際揭示章 |",
    "|---|---:|---|---|---|---|---:|",
    "| E001 | 第3章 | 第一天 | 戲台失火 | 看到火光 | 已揭示 | 第5章 |", "",
  ].join("\n"),
};

const DOCUMENTS = {
  "tracking-context": { file: "tracking/context.json", schema: "tracking-context.schema.json", id: "context" },
  "tracking-foreshadow": { file: "tracking/foreshadow.json", schema: "tracking-foreshadow.schema.json", id: "foreshadow" },
  "tracking-record": { file: "tracking/records/ch-001.json", schema: "tracking-record.schema.json", id: "1" },
  "tracking-character": { file: `tracking/characters/${mintXTag("characters.id", "林晚")}.json`, schema: "tracking-character.schema.json", id: mintXTag("characters.id", "林晚"), slug: "林晚" },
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
      "## 未结事项",
      "- 找凶手",
      "",
    ].join("\n"));
    tracking.migrateTracking(book, { apply: true });

    // 遷移已經一次做完，structure 指令對既有 JSON 是冪等的 no-op。
    const rows = tracking.structureTracking(book, { targets: ["tracking-character:林晚"], apply: true });
    assert.equal(rows[0].action, "unchanged");

    const document = JSON.parse(readFileSync(join(book, `tracking/characters/${mintXTag("characters.id", "林晚")}.json`), "utf8"));
    assert.equal(document.md_body, undefined);
    assert.equal(document.sections.identity, "剧团继承人");
    assert.equal(document.sections.location, "戏台");
    assert.equal(document.sections.goal, "拿回产权");
    assert.equal(document.sections.state, "疲惫");
    assert.deepEqual(document.sections.abilities_resources, ["会唱戏"]);
    assert.deepEqual(document.sections.relationships, ["江晨：互相利用"]);
    assert.deepEqual(document.sections.open_threads, ["找凶手"]);
    assert.deepEqual(document.sections.header, { title: "林晚", state_revision: 2, through_chapter: 5 });

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "tracking-character.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core }), []);

    assert.equal(tracking.structureTracking(book, { targets: ["tracking-character:林晚"] })[0].action, "unchanged");
  }));

  it("structures a JSON document still carrying md_body from the old two-pass output", () => withBook((book) => {
    // 舊兩段式留下的 JSON：md_body 還在。structure 指令仍要能把段落拆出來。
    write(book, `tracking/characters/${mintXTag("characters.id", "江晨")}.json`, JSON.stringify({
      schema_version: 1,
      kind: "tracking-character",
      id: "江晨",
      md_body: "- 位置：後台\n",
      sections: {},
    }, null, 2) + "\n");

    const rows = tracking.structureTracking(book, { targets: ["tracking-character:江晨"], apply: true });
    assert.deepEqual(rows.map((row) => row.action), ["structured"]);
    const document = JSON.parse(readFileSync(join(book, "tracking", `characters/${mintXTag("characters.id", "江晨")}.json`), "utf8"));
    assert.equal(document.md_body, undefined);
    assert.equal(document.sections.location, "後台");
  }));
});

describe("tracking structure passes", () => {
  it("structures context, foreshadow and record, and leaves timeline entries to the commit writer", () => withBook((book) => {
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
    assert.equal(existsSync(join(book, "tracking/timeline/作者真相.json")), false, "timeline 只由 tracking_commit 寫");

    const targets = ["tracking-context:context", "tracking-foreshadow:foreshadow", "tracking-record:1"];
    // 遷移已經一次做完，這裡是冪等的 no-op。
    assert.deepEqual(tracking.structureTracking(book, { targets, apply: true }).map((row) => row.action), ["unchanged", "unchanged", "unchanged"]);

    const context = JSON.parse(readFileSync(join(book, "tracking/context.json"), "utf8"));
    assert.equal(context.md_body, undefined);
    assert.deepEqual(context.sections.position, { volume: "第一卷", scene: "戲台", story_time: "第二天" });
    assert.deepEqual(context.sections.long_term_constraints, ["不得寫死主角結局"]);
    assert.deepEqual(context.sections.recent_chapters, [{ chapter: 3, summary: "主角拿到密信" }]);
    assert.deepEqual(context.sections.next_chapter_commitments, ["找到兇手"]);
    assert.deepEqual(context.sections.continuity_risks, ["第21章尚無細綱"]);
    assert.deepEqual(context.sections.character_states, ["江晨｜宣傳兵"]);
    assert.deepEqual(context.sections.active_promises, ["F001｜密信｜埋第1章"]);

    const foreshadow = JSON.parse(readFileSync(join(book, "tracking/foreshadow.json"), "utf8"));
    assert.equal(foreshadow.md_body, undefined);
    assert.deepEqual(foreshadow.sections.entries.F001, {
      id: "F001", summary: "密信", opened_at_chapter: 3, planned_at_chapter: 12,
      status: "已埋", importance: "高", updated_at_chapter: 5,
    });

    const record = JSON.parse(readFileSync(join(book, "tracking/records/ch-001.json"), "utf8"));
    assert.equal(record.md_body, undefined);
    assert.equal(record.sections.title, "開場");
    assert.equal(record.sections.result, "主角入局");
    assert.deepEqual(record.sections.next_chapter_commitments, ["找兇手", "守住戲台"]);
    assert.deepEqual(record.sections.character_changes, ["林晚｜核心｜拿到密信"]);
    assert.equal(record.sections.timeline_events.length, 1);
    assert.deepEqual(record.sections.constraints, ["戲台不能重建"]);


    const files = {
      "tracking-context": { file: "tracking/context.json", schema: "tracking-context.schema.json" },
      "tracking-foreshadow": { file: "tracking/foreshadow.json", schema: "tracking-foreshadow.schema.json" },
      "tracking-record": { file: "tracking/records/ch-001.json", schema: "tracking-record.schema.json" },
    };
    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const trackingDefs = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "tracking.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core, "oh-story/tracking/v1": trackingDefs };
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
    assert.equal(dry.length, 4);
    assert.ok(dry.every((row) => row.action === "create"));
    assert.equal(existsSync(join(book, "tracking/context.json")), false);

    tracking.migrateTracking(book, { apply: true });

    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const trackingDefs = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "tracking.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core, "oh-story/tracking/v1": trackingDefs };
    for (const [kind, spec] of Object.entries(DOCUMENTS)) {
      const document = JSON.parse(readFileSync(join(book, spec.file), "utf8"));
      assert.equal(document.kind, kind);
      assert.equal(document.id, spec.id);
      if (spec.slug !== undefined) assert.equal(document.slug, spec.slug);
      // 一次做完：不寫 md_body，段落已經在同一份 JSON 裡。
      assert.equal(document.md_body, undefined, kind);
      assert.ok(Object.keys(document.sections ?? {}).length >= 1, kind);
      const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", spec.schema), "utf8"));
      assert.deepEqual(jsonSchema.validate(schema, document, undefined, "$", refs), [], kind);
      const mdFile = kind === "tracking-character" ? "tracking/characters/林晚.md" : spec.file.replace(/\.json$/u, ".md");
      assert.equal(readFileSync(join(book, mdFile), "utf8"), SOURCES[mdFile]);
    }

    assert.ok(tracking.migrateTracking(book).every((row) => row.action === "unchanged"));
  }));

  it("reports a conflict instead of overwriting", () => withBook((book) => {
    write(book, "tracking/context.md", "# 上下文｜當前狀態\n## 當前位置\n- 卷：第一卷\n");
    tracking.migrateTracking(book, { apply: true });
    write(book, "tracking/context.md", "# 上下文｜當前狀態\n## 當前位置\n- 卷：第二卷\n");

    assert.equal(tracking.migrateTracking(book)[0].action, "conflict");
    const first = JSON.parse(readFileSync(join(book, "tracking/context.json"), "utf8"));
    assert.equal(first.md_body, undefined);
    assert.deepEqual(first.sections.position, { volume: "第一卷" });

    assert.equal(tracking.migrateTracking(book, { apply: true, force: true })[0].action, "update");
    const second = JSON.parse(readFileSync(join(book, "tracking/context.json"), "utf8"));
    assert.equal(second.md_body, undefined);
    assert.deepEqual(second.sections.position, { volume: "第二卷" });
  }));

  it("refuses a view whose text maps to no section", () => withBook((book) => {
    // 這五種 kind 的 schema 都沒有 notes 段落：寧可拒絕，也不寫出 schema 不接受的 JSON。
    const text = "過期的視圖\n";
    write(book, "tracking/foreshadow.md", text);

    assert.throws(() => tracking.migrateTracking(book, { apply: true }), (error) => {
      assert.match(error.message, /tracking-foreshadow/u);
      assert.match(error.message, /tracking\/foreshadow\.md/u);
      assert.match(error.message, /過期的視圖/u);
      return error.name === "TrackingMigrateError";
    });
    assert.equal(existsSync(join(book, "tracking/foreshadow.json")), false);
    assert.equal(readFileSync(join(book, "tracking/foreshadow.md"), "utf8"), text);
    // 不帶 apply 也照樣檢查：不會先規劃、之後才發現寫不下去。
    assert.throws(() => tracking.migrateTracking(book), /過期的視圖/u);
  }));

  it("truncates the reported remainder to its first 80 characters", () => withBook((book) => {
    write(book, "tracking/foreshadow.md", "頭" + "長".repeat(200) + "尾\n");
    assert.throws(() => tracking.migrateTracking(book), (error) => {
      const shown = JSON.parse(/剩下：(.*)$/u.exec(error.message)[1]);
      assert.equal(shown.length, 80);
      assert.ok(!shown.includes("尾"));
      return true;
    });
  }));

  it("leaves views owned by the tracking commit writer to that writer", () => withBook((book) => {
    copyFixtureBook(book);
    // demo 書自帶逐章記錄視圖；原測試的 fixture 沒有 records/。
    // 先清掉副本帶來的記錄，讓本測試只寫自己要的那一章，斷言口徑不變。
    rmSync(join(book, "tracking", "records"), { recursive: true, force: true });
    write(book, "tracking/foreshadow.md", "過期的視圖\n");
    write(book, "tracking/timeline/作者真相.md", "舊名的視圖\n");
    rmSync(join(book, "tracking/timeline/作者真相.json"), { force: true });
    write(book, "tracking/records/ch-001.md", "# 第001章 · 開場\n- 結果：主角入局\n");

    const rows = tracking.migrateTracking(book, { apply: true });

    assert.deepEqual(rows.map((row) => row.kind), ["tracking-record"]);
    assert.equal(rows[0].action, "create");
    assert.equal(existsSync(join(book, "tracking/foreshadow.json")), false);
    assert.equal(readFileSync(join(book, "tracking/foreshadow.md"), "utf8"), "過期的視圖\n");
    // 被讓給 tracking_commit 的視圖連檢查都不做，壞內容也不會讓整批失敗。
    assert.equal(existsSync(join(book, "tracking/timeline/作者真相.json")), false);
    const record = JSON.parse(readFileSync(join(book, "tracking/records/ch-001.json"), "utf8"));
    assert.equal(record.md_body, undefined);
    assert.equal(record.sections.result, "主角入局");
  }));

  it("lands leftover text in notes with a blank line, never overwriting notes", () => {
    // 今天五種視圖的 schema 都還沒有 notes 段落，所以 notes 落腳點在公開指令上不會被走到。
    // 把結構表的 notes 能力暫時打開，測的就是 schema 補上 notes 之後的實際行為。
    const entry = tracking.TRACKING_STRUCTURERS["tracking-character"];
    entry.notes = true;
    try {
      const merged = tracking.keepAsNotes(
        { md_body: "舊的", sections: { notes: { text: "既有的 notes。" } } },
        "這段沒有對應段落。",
        "tracking-character",
      );
      assert.equal(merged.md_body, undefined);
      assert.equal(merged.sections.notes.text, "既有的 notes。\n\n這段沒有對應段落。");
      assert.equal(
        tracking.keepAsNotes({ md_body: "", sections: {} }, "這段沒有對應段落。", "tracking-character").md_body,
        undefined,
      );
    } finally {
      entry.notes = false;
    }
    // 沒有殘留就不該憑空生出 notes。
    assert.deepEqual(tracking.keepAsNotes({ md_body: "舊的", sections: {} }, "", "tracking-character").sections, {});
    // schema 沒有 notes 的 kind：文字留在 md_body，由呼叫端拒絕，不會寫出非法 JSON。
    const refused = tracking.keepAsNotes({ md_body: "", sections: {} }, "這段沒有對應段落。", "tracking-record");
    assert.equal(refused.sections.notes, undefined);
    assert.equal(refused.md_body, "這段沒有對應段落。");
  });
});

describe("legacy knowledge migration order", () => {
  it("turns a 已知信息 section into facts and edges in the documented two steps", () => withBook((book) => {
    write(book, "tracking/characters/林晚.md", [
      "# 林晚｜當前狀態",
      "- 身份：劇團繼承人",
      "## 已知信息",
      "- 密信藏在戲台",
      "- 火災是人為",
      "",
    ].join("\n"));

    tracking.migrateTracking(book, { apply: true });
    const characterFile = join(book, `tracking/characters/${mintXTag("characters.id", "林晚")}.json`);
    const intermediate = JSON.parse(readFileSync(characterFile, "utf8"));
    assert.deepEqual(intermediate.sections.beliefs, ["密信藏在戲台", "火災是人為"]);

    // 中間態是文件寫明的預期紅：tracking-character schema 不接受 beliefs。
    const core = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "core.schema.json"), "utf8"));
    const schema = JSON.parse(readFileSync(join(schemasRoot, "references", "data", "tracking-character.schema.json"), "utf8"));
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    assert.notDeepEqual(jsonSchema.validate(schema, intermediate, undefined, "$", refs), []);

    knowledgeMigrate.migrate(book, { apply: true });

    const finalDocument = JSON.parse(readFileSync(characterFile, "utf8"));
    assert.equal(finalDocument.sections.beliefs, undefined);
    assert.deepEqual(jsonSchema.validate(schema, finalDocument, undefined, "$", refs), []);
    const facts = readdirSync(join(book, "tracking/facts"))
      .map((name) => JSON.parse(readFileSync(join(book, "tracking/facts", name), "utf8")));
    assert.deepEqual(facts.map((document) => document.sections.statement).sort(), ["密信藏在戲台", "火災是人為"].sort());
    const edges = readdirSync(join(book, "tracking/knowledge"))
      .map((name) => JSON.parse(readFileSync(join(book, "tracking/knowledge", name), "utf8")));
    assert.equal(edges.length, 2);
    assert.ok(edges.every((edge) => edge.sections.holder_id.startsWith("character:")
      && edge.sections.belief_state === "believes_true"));
  }));
});
