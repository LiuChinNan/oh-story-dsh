import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { trackingInitDocument } from "./helpers/book-fixtures.mjs";

const require = createRequire(import.meta.url);
const snapshot = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/snapshot.js"));
const trackingCommit = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/tracking_commit.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));

const DATA = resolve("packages/knowledge/oh-story/skills/story-proposal/references/data");
const SNAPSHOT_SCHEMA = JSON.parse(readFileSync(resolve(DATA, "snapshot.schema.json"), "utf8"));
const CORE_SCHEMA = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/core.schema.json"), "utf8"));
const REFS = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": CORE_SCHEMA };


// A minimal Character.State stand-in for the build/plan tests. The full personal-state
// fixtures live in demo-fixture-sub-module-character and demo-fixture-tracking-replay;
// these flow tests only need one readable state, so no demo fixture is borrowed here.
const SAMPLE_PERSON = {
  schema_version: 1,
  character_id: "d14a0345d6a41c15",
  character_slug: "asakura-yuma",
  name: "淺倉悠真",
  age: 18,
  health: 100,
  stress: 30,
  dynamic_traits: [{ kind: "skill", target_slug: "japanese", level: 1, since_chapter: 0 }],
  static_traits: [{ trait_slug: "brave" }],
  relations: [],
  history: [],
  through_chapter: 7,
};

const check = (document) => jsonSchema.validate(SNAPSHOT_SCHEMA, document, SNAPSHOT_SCHEMA, "$", REFS);

function faction() {
  return {
    schema_version: 1,
    kind: "tracking-faction",
    id: "kendo",
    origin: "tracking-commit",
    sections: {
      stance: ["對學生會：公開敵對"],
      influence: 42,
      members: ["character:淺倉悠真:隊長"],
      secrets: ["暗中借用場地"],
      header: { title: "劍道社｜目前狀態", state_revision: 3, through_chapter: 12 },
      notes: { text: "作者備註" },
    },
  };
}

function characterEntry() {
  return {
    schema_version: 1,
    kind: "tracking-character",
    id: "林晚",
    origin: "tracking-commit",
    sections: {
      identity: "劍客",
      location: "書房",
      goal: "找劍",
      state: "清醒",
      abilities_resources: [],
      relationships: [],
      beliefs: ["知道 A"],
      open_threads: ["未結 C"],
      header: { title: "林晚｜目前狀態", through_chapter: 5, state_revision: 2 },
      notes: { text: "作者備註" },
    },
  };
}

function world() {  return {
    schema_version: 1,
    kind: "tracking-world",
    id: "main",
    origin: "tracking-commit",
    sections: {
      facts: [{ id: "W1", statement: "魔法存在", reveal_status: "已揭示", reveal_chapter: 2 }],
      institutions: ["王立學院"],
      header: { title: "世界｜目前狀態", state_revision: 7, through_chapter: 12 },
    },
  };
}

describe("snapshot subjects", () => {
  it("projects a character entry into Character.Current", () => {
    const document = snapshot.projectSubjectSnapshot(characterEntry(), { volume: 1 });
    assert.equal(document.subject, "character:林晚");
    assert.equal(document.chapter, 5);
    assert.equal(document.revision, 2);
    assert.equal(document.state[0].class_name, "Character.Current");
    assert.deepEqual(document.state[0].value.beliefs, ["知道 A"]);
    assert.equal(document.state[0].value.header, undefined);
    assert.equal(document.state[0].value.notes, undefined);
    assert.deepEqual(check(document), []);
  });

  it("projects a faction entry into Faction.State", () => {
    const document = snapshot.projectSubjectSnapshot(faction(), { volume: 1 });
    assert.equal(document.subject, "faction:kendo");
    assert.equal(document.volume, 1);
    assert.equal(document.chapter, 12);
    assert.equal(document.revision, 3);
    assert.equal(document.state.length, 1);
    assert.equal(document.state[0].class_name, "Faction.State");
    assert.equal(document.state[0].value.influence, 42);
    assert.equal(document.state[0].value.header, undefined);
    assert.equal(document.state[0].value.notes, undefined);
    assert.deepEqual(check(document), []);
  });

  it("projects a world entry into World.State", () => {
    const document = snapshot.projectSubjectSnapshot(world(), { volume: 2, chapter: 20 });
    assert.equal(document.subject, "world:main");
    assert.equal(document.volume, 2);
    assert.equal(document.chapter, 20);
    assert.equal(document.revision, 7);
    assert.equal(document.state[0].class_name, "World.State");
    assert.equal(document.state[0].value.facts[0].id, "W1");
    assert.deepEqual(check(document), []);
  });

  it("refuses an unsupported document and a missing chapter", () => {
    assert.throws(() => snapshot.projectSubjectSnapshot({ kind: "tracking-record", id: "a", sections: {} }, { volume: 1 }), /不支援/);
    const withoutHeader = faction();
    delete withoutHeader.sections.header;
    assert.throws(() => snapshot.projectSubjectSnapshot(withoutHeader, { volume: 1 }), /through_chapter/);
  });

  it("carries the point fields and validates them", () => {
    const document = snapshot.projectSubjectSnapshot(faction(), {
      volume: 1, phase: "during", sequence_id: "seq-1", beat_id: "B2",
    });
    assert.equal(document.phase, "during");
    assert.equal(document.sequence_id, "seq-1");
    assert.equal(document.beat_id, "B2");
    assert.deepEqual(check(document), []);
    assert.throws(() => snapshot.projectSubjectSnapshot(faction(), { volume: 1, phase: "midpoint" }), /phase/);
  });
});

describe("snapshot storage", () => {
  it("names the derived cache by subject and point", () => {
    const document = snapshot.projectSubjectSnapshot(faction(), {
      volume: 1, phase: "during", sequence_id: "seq-1", beat_id: "B2",
    });
    assert.equal(
      snapshot.snapshotPath("/tmp/book", document),
      "/tmp/book/.story/work/snapshots/faction-kendo/v001-during-ch012-seq-seq-1-beat-B2.json"
    );
    const start = snapshot.projectSubjectSnapshot(faction(), { volume: 1, phase: "chapter-start" });
    const entered = snapshot.projectSubjectSnapshot(faction(), { volume: 1, phase: "chapter-entered" });
    assert.notEqual(snapshot.snapshotPath("/tmp/book", start), snapshot.snapshotPath("/tmp/book", entered));
  });

  it("writes the snapshot and reads it back", () => {
    const book = mkdtempSync(join(tmpdir(), "snapshot-store-"));
    try {
      const document = snapshot.projectSubjectSnapshot(faction(), { volume: 1, phase: "chapter-end" });
      const file = snapshot.writeSnapshot(book, document);
      assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), document);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("refuses to store a snapshot without a phase", () => {
    const document = snapshot.projectSubjectSnapshot(faction(), { volume: 1 });
    assert.throws(() => snapshot.snapshotPath("/tmp/book", document), /phase/);
  });
});

describe("snapshot build", () => {
  it("projects every faction and world row of a state at one point", () => {
    const documents = snapshot.snapshotsForState({
      factions: { kendo: { influence: 42 } },
      world: { main: { institutions: ["王立學院"] } },
    }, { volume: 1, chapter: 12, phase: "chapter-end" });
    assert.deepEqual(documents.map((document) => document.subject), ["faction:kendo", "world:main"]);
    for (const document of documents) assert.equal(document.phase, "chapter-end");
  });

  it("requires the container a phase lives in", () => {
    assert.equal(snapshot.validatePoint({ phase: "during", beat_id: "B1" }), true);
    assert.throws(() => snapshot.validatePoint({ phase: "during" }), /beat_id/);
    assert.throws(() => snapshot.validatePoint({ phase: "chapter-end", beat_id: "B1" }), /beat_id/);
    assert.throws(() => snapshot.validatePoint({ phase: "sequence-start" }), /sequence_id/);
  });

  it("builds and stores the personal-state snapshots of a book", () => {
    const book = mkdtempSync(join(tmpdir(), "snapshot-build-"));
    try {
      trackingCommit.initialize(book, trackingInitDocument());
      const personal = join(book, "tracking/personal");
      mkdirSync(personal, { recursive: true });
      writeFileSync(join(personal, "asakura-yuma.json"), `${JSON.stringify(SAMPLE_PERSON, null, 2)}\n`);
      const rows = snapshot.buildSnapshots(book, { volume: 1, phase: "chapter-end", chapter: 7 });
      assert.equal(rows.length, 1);
      assert.equal(rows[0].subject, "character:d14a0345d6a41c15");
      assert.ok(rows[0].path.endsWith("v001-chapter-end-ch007.json"));
      assert.ok(existsSync(rows[0].path));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});

describe("snapshot plan", () => {
  it("reports create, unchanged and update against the work cache", () => {
    const book = mkdtempSync(join(tmpdir(), "snapshot-plan-"));
    try {
      trackingCommit.initialize(book, trackingInitDocument());
      const personal = join(book, "tracking/personal");
      mkdirSync(personal, { recursive: true });
      writeFileSync(join(personal, "asakura-yuma.json"), `${JSON.stringify(SAMPLE_PERSON, null, 2)}\n`);
      const point = { volume: 1, phase: "chapter-end", chapter: 7 };
      assert.deepEqual(snapshot.planSnapshots(book, point).map((row) => row.action), ["create"]);

      snapshot.buildSnapshots(book, point);
      assert.deepEqual(snapshot.planSnapshots(book, point).map((row) => row.action), ["unchanged"]);

      const file = snapshot.planSnapshots(book, point)[0].path;
      writeFileSync(file, "{}\n");
      assert.deepEqual(snapshot.planSnapshots(book, point).map((row) => row.action), ["update"]);

      rmSync(file);
      assert.deepEqual(snapshot.planSnapshots(book, point).map((row) => row.action), ["create"]);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});
