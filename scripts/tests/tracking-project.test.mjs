import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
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
      beliefs: ["知道密信"],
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

/** 分割後的 checkpoint 主帳：只有位置、修訂與帳簿，沒有角色快照。 */
const CHECKPOINT = {
  schema_version: 4,
  book_title: "測試書",
  last_committed_chapter: 5,
  imported_through_chapter: 0,
  state_revision: 9,
  context: { position: { volume: "第一卷", volume_start_chapter: 1 } }
};

/** 由 tracking_commit.js 寫出的條目檔：origin 是信任標記。 */
function entryText(name) {
  return JSON.stringify({
    schema_version: 1,
    kind: "tracking-character",
    id: mintXTag("characters.id", name),
    slug: name,
    origin: "tracking-commit",
    sections: {
      identity: "劍客",
      location: "渡口",
      goal: "等一個人",
      state: "警戒",
      abilities_resources: ["快劍"],
      relationships: ["與林晚舊識"],
      beliefs: ["知道密信"],
      open_threads: ["等的人未至"],
      header: { title: name + "｜当前状态", state_revision: 9, through_chapter: 5 }
    }
  }, null, 2) + "\n";
}

function writeEntry(book, name, text = entryText(name)) {
  const file = join(book, "tracking", `characters/${mintXTag("characters.id", name)}.json`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

const TARGET = "tracking-character-state:林晚";
const TARGET_PATH = `tracking/characters/${mintXTag("characters.id", "林晚")}.json`;
const ENTRY_ONLY = "tracking-character-state:江晨";
const ENTRY_ONLY_PATH = `tracking/characters/${mintXTag("characters.id", "江晨")}.json`;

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
    assert.equal(document.id, mintXTag("characters.id", "林晚"));
    assert.equal(document.slug, "林晚");
    assert.equal(document.sections.identity, "林家家主");
    assert.deepEqual(document.sections.beliefs, ["知道密信"]);
    assert.equal(document.sections.header.state_revision, 3);
    assert.equal(document.sections.header.through_chapter, 2);

    const schema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-character.schema.json"), "utf8"));
    const core = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/core.schema.json"), "utf8"));
    assert.deepEqual(jsonSchema.validate(schema, document, schema, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core }), []);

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
        江晨: { identity: "劍客", location: "渡口", goal: "", state: "", abilities_resources: [], relationships: [], beliefs: [], open_threads: [] }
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

  it("treats a trusted entry file as the authority when the ledger is a checkpoint", () => withBook((book) => {
    writeEntry(book, "江晨");

    const rows = project.projectBookTracking(book, { all: true });
    assert.deepEqual(rows.map((row) => row.target), [ENTRY_ONLY]);
    assert.equal(rows[0].action, "unchanged");
    assert.equal(rows[0].path, ENTRY_ONLY_PATH);
    assert.equal(rows[0].sections, 9);

    const before = readFileSync(join(book, ENTRY_ONLY_PATH), "utf8");
    for (const options of [{ all: true, apply: true }, { all: true, apply: true, force: true }]) {
      assert.equal(project.projectBookTracking(book, options)[0].action, "unchanged");
      assert.equal(readFileSync(join(book, ENTRY_ONLY_PATH), "utf8"), before);
    }
  }, CHECKPOINT));

  it("does not throw for one name that only exists in a trusted entry file", () => withBook((book) => {
    writeEntry(book, "江晨");
    const rows = project.projectBookTracking(book, { target: ENTRY_ONLY });
    assert.deepEqual(rows, [{ target: ENTRY_ONLY, path: ENTRY_ONLY_PATH, action: "unchanged", sections: 9 }]);
    assert.equal(project.main(["project", "--book", book, "--target", ENTRY_ONLY]), 0);
  }, CHECKPOINT));

  it("still ignores an entry file the commit writer did not sign", () => withBook((book) => {
    const unsigned = JSON.parse(entryText("江晨"));
    delete unsigned.origin;
    writeEntry(book, "江晨", JSON.stringify(unsigned, null, 2) + "\n");
    const wrongOrigin = JSON.parse(entryText("江晨"));
    wrongOrigin.origin = "tracking-migrate";
    writeEntry(book, "沈青", JSON.stringify(wrongOrigin, null, 2) + "\n");
    const noSections = JSON.parse(entryText("紀霜"));
    delete noSections.sections;
    writeEntry(book, "紀霜", JSON.stringify(noSections, null, 2) + "\n");

    assert.deepEqual(project.projectBookTracking(book, { all: true }), []);
    assert.throws(() => project.projectBookTracking(book, { target: ENTRY_ONLY }), /找不到角色快照：江晨/);
  }, CHECKPOINT));

  it("unions ledger snapshots and trusted entry files for --all", () => withBook((book) => {
    writeEntry(book, "江晨");
    const rows = project.projectBookTracking(book, { all: true });
    assert.deepEqual(rows.map((row) => [row.target, row.action]), [
      [ENTRY_ONLY, "unchanged"],
      [TARGET, "create"]
    ]);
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
    assert.equal(JSON.parse(readTarget(book)).id, mintXTag("characters.id", "林晚"));
    assert.equal(JSON.parse(readTarget(book)).slug, "林晚");
    assert.equal(project.main(["project", "--book", book]), 2);
    assert.equal(project.main(["nope"]), 2);
  }));
});
