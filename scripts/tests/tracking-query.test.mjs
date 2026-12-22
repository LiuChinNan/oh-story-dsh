import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execPath } from "node:process";
import { spawnSync } from "node:child_process";
import { describe, it } from "node:test";

import { BASE_BOOK, fixtureBook } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { createQuery, TrackingQueryError } = require(join(scripts, "tracking-query.js"));
const { renderFieldRecord } = require(join(scripts, "field-block.js"));
const CLI = join(scripts, "tracking_query.js");

describe("tracking query", () => {
  it("answers one event by id and refuses an unknown id with near matches", () => {
    const query = createQuery(BASE_BOOK, { chapter: 13 });
    const id = Object.keys(query.state.timeline)[0];
    const record = query.event(id);
    assert.equal(record.title, `event ${id}`);
    assert.ok(record.fields.some((field) => field.label === "客觀事實"));
    const wrong = `${id}9`;
    assert.throws(() => query.event(wrong), (error) => error instanceof TrackingQueryError && /相近的 id/.test(error.message));
  });

  it("lists open promises without inventing a due date", () => {
    const query = createQuery(BASE_BOOK, { chapter: 13 });
    const records = query.openPromises();
    assert.ok(records.length > 0);
    for (const record of records) {
      const fields = Object.fromEntries(record.fields.map((field) => [field.label, field.value]));
      assert.equal(fields["狀態"], "已埋");
      if (fields["到期"] !== undefined) assert.ok(Number.isInteger(fields["計劃回收章"]) && fields["計劃回收章"] <= 13);
    }
  });

  it("answers who knows a fact from the typed edges at a chapter", () => {
    const book = fixtureBook("antqueen-sub-knowledge-demo");
    const dir = join(book, "tracking/knowledge");
    const edge = JSON.parse(readFileSync(join(dir, readdirSync(dir).filter((name) => name.endsWith(".json")).sort()[0]), "utf8"));
    const query = createQuery(book, { chapter: 13 });
    const records = query.whoKnows(edge.sections.fact_id);
    assert.ok(records.some((record) => record.title.includes(edge.sections.holder_id)));
    for (const record of records) {
      assert.ok(record.fields.some((field) => field.label === "認知程度"));
    }
    assert.deepEqual(query.whoKnows(edge.sections.fact_id), records);
  });

  it("answers the context and the character list as field records", () => {
    const query = createQuery(BASE_BOOK, { chapter: 13 });
    const context = query.context();
    const fields = Object.fromEntries(context.fields.map((field) => [field.label, field.value]));
    assert.equal(fields["章"], 13);
    assert.equal(typeof fields["狀態修訂"], "number");
    assert.ok(Array.isArray(fields["活躍角色"]));
    assert.equal(query.characters().length, Object.keys(query.state.characters).length);
    assert.ok(query.characters().every((record) => record.title.startsWith("character ")));
  });

  it("answers one promise by id and refuses an unknown id with near matches", () => {
    const query = createQuery(BASE_BOOK, { chapter: 13 });
    const id = Object.keys(query.state.foreshadow)[0];
    const record = query.promise(id);
    assert.equal(record.title, `promise ${id}`);
    assert.ok(record.fields.some((field) => field.label === "內容"));
    assert.throws(
      () => query.promise(`${id}9`),
      (error) => error instanceof TrackingQueryError && /相近的 id/.test(error.message)
    );
  });

  it("filters belief edges by learned_at chapter", () => {
    const book = fixtureBook("antqueen-sub-knowledge-demo");
    const dir = join(book, "tracking/knowledge");
    const edges = readdirSync(dir)
      .filter((name) => name.endsWith(".json"))
      .map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")))
      .filter((edge) => Number.isInteger(edge.sections?.learned_at?.chapter) && edge.sections.learned_at.chapter > 1);
    assert.ok(edges.length > 0, "fixture needs an edge learned after chapter 1");
    const edge = edges[0];
    const chapter = edge.sections.learned_at.chapter;
    const holder = edge.sections.holder_id;
    const earlier = createQuery(book, { chapter: chapter - 1 }).whoKnows(edge.sections.fact_id);
    assert.ok(!earlier.some((record) => record.title.endsWith(holder)), "learned after the queried chapter must not count");
    const later = createQuery(book, { chapter }).whoKnows(edge.sections.fact_id);
    assert.ok(later.some((record) => record.title.endsWith(holder)));
  });

  it("filters the reader reveal by reveal_chapter", () => {
    const source = fixtureBook("antqueen-sub-knowledge-demo");
    const book = mkdtempSync(join(tmpdir(), "tracking-query-reveal-"));
    try {
      cpSync(source, book, { recursive: true });
      const knowledgeDir = join(book, "tracking/knowledge");
      const edge = JSON.parse(readFileSync(join(knowledgeDir, readdirSync(knowledgeDir).filter((name) => name.endsWith(".json")).sort()[0]), "utf8"));
      const factFile = join(book, "tracking/facts", `${edge.sections.fact_id}.json`);
      const fact = JSON.parse(readFileSync(factFile, "utf8"));
      fact.sections.reader = { reveal_state: "revealed", reveal_chapter: 5, method: null };
      writeFileSync(factFile, `${JSON.stringify(fact, null, 2)}\n`);
      const before = createQuery(book, { chapter: 4 }).whoKnows(edge.sections.fact_id);
      const after = createQuery(book, { chapter: 5 }).whoKnows(edge.sections.fact_id);
      const readerField = (records) => Object.fromEntries(records.map((record) => [record.title, record.fields.find((field) => field.label === "讀者已知")?.value]));
      assert.ok(Object.values(readerField(before)).every((value) => value === "否"));
      assert.ok(Object.values(readerField(after)).every((value) => value === "是"));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("renders records as labelled fields, never a pipe table", () => {
    const text = renderFieldRecord({ title: "event E001", fields: [{ label: "客觀事實", value: "劍斷了" }, { label: "讀者註記", value: "" }] });
    assert.equal(text, "## event E001\n- 客觀事實：劍斷了");
    assert.ok(!text.includes("|"));
  });

  it("prints JSON for programs and field blocks for people", () => {
    const json = spawnSync(execPath, [CLI, "--project", BASE_BOOK, "--chapter", "13", "--limit", "2", "--json", "timeline"], { encoding: "utf8" });
    assert.equal(json.status, 0, json.stderr);
    assert.equal(JSON.parse(json.stdout).length, 2);
    const text = spawnSync(execPath, [CLI, "--project", BASE_BOOK, "--chapter", "13", "--limit", "2", "timeline"], { encoding: "utf8" });
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /^## event /u);
    assert.ok(!text.stdout.includes("|"));
  });

  it("exits 1 on an unknown record and 2 on a usage error", () => {
    const missing = spawnSync(execPath, [CLI, "--project", BASE_BOOK, "event", "E99999"], { encoding: "utf8" });
    assert.equal(missing.status, 1);
    const usage = spawnSync(execPath, [CLI, "--project", BASE_BOOK, "--nope", "timeline"], { encoding: "utf8" });
    assert.equal(usage.status, 2);
  });
});
