import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const project = require(join(scripts, "tracking_project.js"));
const jsonSchema = require(join(scripts, "json-schema.js"));

const LEDGER = {
  schema_version: 2,
  book_title: "測試書",
  last_committed_chapter: 2,
  state_revision: 3,
  context: { position: { volume: "第一卷", volume_start_chapter: 1 } },
  character_snapshots: {
    林晚: {
      identity: "林家家主",
      location: "戲台",
      goal: "找出真兇",
      state: "受傷",
      abilities_resources: ["過目不忘"],
      relationships: ["與江晨互相利用"],
      knowledge: ["知道密信"],
      open_threads: ["找兇手"]
    }
  },
  foreshadow: [],
  timeline_events: []
};

function makeBook(ledger = LEDGER) {
  const book = mkdtempSync(join(tmpdir(), "tracking-project-"));
  const file = join(book, "tracking/_tracking-state.json");
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(ledger, null, 2) + "\n", "utf8");
  return book;
}

function withBook(run, ledger = LEDGER) {
  const book = makeBook(ledger);
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

const TARGET = "tracking-character-state:林晚";
const TARGET_PATH = "tracking/characters/林晚.json";

function readTarget(book) {
  return readFileSync(join(book, TARGET_PATH), "utf8");
}

describe("tracking project", () => {
  it("plans one character document without writing", () => withBook((book) => {
    const rows = project.projectBookTracking(book, { target: TARGET });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].action, "create");
    assert.equal(rows[0].path, TARGET_PATH);
    assert.equal(rows[0].sections, 9);
    assert.throws(() => readTarget(book), /ENOENT/);
  }));

  it("writes a schema-valid document, leaves the ledger untouched and is idempotent", () => withBook((book) => {
    const ledgerBefore = readFileSync(join(book, "tracking/_tracking-state.json"), "utf8");
    project.projectBookTracking(book, { target: TARGET, apply: true });
    const document = JSON.parse(readTarget(book));
    assert.equal(document.kind, "tracking-character");
    assert.equal(document.id, "林晚");
    assert.equal(document.sections.identity, "林家家主");
    assert.deepEqual(document.sections.knowledge, ["知道密信"]);
    assert.equal(document.sections.header.state_revision, 3);
    assert.equal(document.sections.header.through_chapter, 2);

    const schema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-character.schema.json"), "utf8"));
    const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/core.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(schema, document, schema, "$", { "oh-story/core/v1": core }), []);

    const first = readTarget(book);
    assert.equal(project.projectBookTracking(book, { target: TARGET, apply: true })[0].action, "unchanged");
    assert.equal(readTarget(book), first);
    assert.equal(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"), ledgerBefore);
  }));

  it("refuses to overwrite a changed document unless forced", () => withBook((book) => {
    project.projectBookTracking(book, { target: TARGET, apply: true });
    writeFileSync(join(book, TARGET_PATH), "{\n  \"edited\": true\n}\n", "utf8");

    assert.equal(project.projectBookTracking(book, { target: TARGET })[0].action, "conflict");
    assert.equal(project.projectBookTracking(book, { target: TARGET, force: true, apply: true })[0].action, "update");
    assert.equal(JSON.parse(readTarget(book)).kind, "tracking-character");
  }));

  it("reads the legacy characters key", () => withBook((book) => {
    const rows = project.projectBookTracking(book, { target: TARGET });
    assert.equal(rows[0].sections, 9);
  }, { ...LEDGER, character_snapshots: undefined, characters: LEDGER.character_snapshots }));

  it("projects every character with --all and flags conflicts with --strict", () => withBook((book) => {
    const ledger = {
      ...LEDGER,
      character_snapshots: {
        ...LEDGER.character_snapshots,
        江晨: { identity: "劍客", location: "渡口", goal: "", state: "", abilities_resources: [], relationships: [], knowledge: [], open_threads: [] }
      }
    };
    writeFileSync(join(book, "tracking/_tracking-state.json"), JSON.stringify(ledger, null, 2) + "\n", "utf8");

    const rows = project.projectBookTracking(book, { all: true });
    assert.deepEqual(rows.map((row) => row.target), ["tracking-character-state:江晨", "tracking-character-state:林晚"]);
    assert.ok(rows.every((row) => row.action === "create"));

    project.projectBookTracking(book, { target: TARGET, apply: true });
    writeFileSync(join(book, TARGET_PATH), "{\n  \"edited\": true\n}\n", "utf8");
    assert.equal(project.main(["project", "--book", book, "--all", "--strict"]), 1);
    assert.equal(project.main(["project", "--book", book, "--all"]), 0);
  }));

  it("refuses a missing character, missing ledger or unknown target", () => withBook((book) => {
    assert.throws(() => project.projectBookTracking(book, { target: "tracking-character-state:不存在" }), /找不到/);
    assert.throws(() => project.projectBookTracking(book, { target: "character:林晚" }), /不支援/);
    assert.throws(() => project.projectBookTracking(book, { target: "tracking-character-state:../x" }), /id/);
  }));

  it("refuses when the ledger is absent", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-project-empty-"));
    try {
      assert.throws(() => project.projectBookTracking(book, { target: TARGET }), /主帳/);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("runs from the CLI", () => withBook((book) => {
    assert.equal(project.main(["project", "--book", book, "--target", TARGET, "--apply", "--json"]), 0);
    assert.equal(JSON.parse(readTarget(book)).id, "林晚");
    assert.equal(project.main(["project", "--book", book]), 2);
    assert.equal(project.main(["nope"]), 2);
  }));
});
