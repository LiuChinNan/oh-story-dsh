import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import process from "node:process";
import { after, describe, it } from "node:test";

/**
 * The chronicle slice of the antqueen demo fixture: a Concept.Document compiles into a
 * topic chronicle and a dated chronicle, and a date range projects them. The committed
 * outputs must be reproducible from the concept alone, byte for byte.
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-chronicle");
const COMPILE = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/settings-compile.js");
const require = createRequire(import.meta.url);
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const read = (relativePath) => JSON.parse(readFileSync(join(FIXTURE, relativePath), "utf8"));
const dataOf = (skill, file) =>
  JSON.parse(
    readFileSync(resolve("packages/knowledge/oh-story/skills", skill, "references/data", file), "utf8")
  );

const core = JSON.parse(
  readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8")
);
const conceptSchema = dataOf("story-concept", "concept.schema.json");
const chronicleSchema = dataOf("story-long-write", "chronicle.schema.json");
const topicSchema = dataOf("story-long-write", "topic-chronicle.schema.json");
const projectionSchema = dataOf("story-long-write", "chronicle-projection.schema.json");
const refs = {
  ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")),
  "oh-story/core/v1": core,
  "oh-story/chronicle/v1": chronicleSchema,
};

const validate = (schema, value) => jsonSchema.validate(schema, value, schema, "$", refs);
const workdirs = [];
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

describe("demo fixture: the trimmed chronicle", () => {
  it("validates the concept and both compiled chronicles", () => {
    assert.deepEqual(validate(conceptSchema, read("settings/world/concept/母權社會_0000_氏族制度.json")), []);
    const topic = read("settings/world/chronicle/母權社會.json");
    assert.deepEqual(validate(topicSchema, topic), []);
    for (const entry of topic.entries) assert.deepEqual(validate(chronicleSchema.$defs["Chronicle.Entry"], entry), []);
    assert.deepEqual(validate(chronicleSchema, read("settings/world/chronicle/YEAR_MON_DATE.json")), []);
  });

  it("validates the projection over the recorded range", () => {
    const projection = read("outline/volume-01.chronicle.json");
    assert.deepEqual(validate(projectionSchema, projection), []);
    assert.equal(projection.range.active_from, "2034");
    assert.equal(projection.range.active_until, "2039");
    const full = new Set(read("settings/world/chronicle/YEAR_MON_DATE.json").entries.map((entry) => entry.effect_id ?? entry.text));
    for (const entry of projection.entries) assert.ok(full.has(entry.effect_id ?? entry.text));
  });

  it("reproduces the committed outputs from the concept", () => {
    const dir = mkdtempSync(join(tmpdir(), "antqueen-chronicle-"));
    workdirs.push(dir);
    cpSync(FIXTURE, dir, { recursive: true });
    const compile = spawnSync(process.execPath, [COMPILE, "compile", "--book", "."], { cwd: dir, encoding: "utf8" });
    assert.equal(compile.status, 0, compile.stderr);
    const project = spawnSync(
      process.execPath,
      [COMPILE, "project", "--book", ".", "--from", "2034", "--to", "2039", "--out", "outline/volume-01.chronicle.json"],
      { cwd: dir, encoding: "utf8" }
    );
    assert.equal(project.status, 0, project.stderr);
    for (const file of ["settings/world/chronicle/母權社會.json", "settings/world/chronicle/YEAR_MON_DATE.json", "outline/volume-01.chronicle.json"]) {
      assert.equal(readFileSync(join(dir, file), "utf8"), readFileSync(join(FIXTURE, file), "utf8"), file);
    }
  });
});
