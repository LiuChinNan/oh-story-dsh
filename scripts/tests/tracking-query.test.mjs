import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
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
