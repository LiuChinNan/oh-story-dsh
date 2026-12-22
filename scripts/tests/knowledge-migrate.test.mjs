import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const migrate = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_migrate.js"));

function write(book, rel, value) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function read(book, rel) {
  return JSON.parse(readFileSync(join(book, rel), "utf8"));
}

function oldBook() {
  const book = mkdtempSync(join(tmpdir(), "knowledge-migrate-"));
  write(book, "tracking/_tracking-state.json", {
    schema_version: 4, book_title: "舊書", last_committed_chapter: 3,
    context: { active_character_names: ["akari"] },
    characters: { akari: { identity: "明里", beliefs: ["她知道遺囑"] } },
    timeline: {
      E001: {
        id: "E001", story_time: "第一天", objective_fact: "館長倒下",
        reader_belief: "讀者以為是戲班遺物", reveals: [], reveal_status: "未揭示",
        reveal_chapter: null, characters: [], first_recorded_at_chapter: 1, updated_at_chapter: 1,
      },
    },
    manifest: [{ path: "characters/akari.json", kind: "tracking-character", id: "akari", md5: "0".repeat(32) }],
  });
  write(book, "tracking/secret/S001.json", {
    schema_version: 1, kind: "tracking-secret", id: "S001",
    sections: { fact_id: "F1", holder_ids: ["akari"], hidden_from_ids: ["yuma"], notes: { text: "館長已死" } },
  });
  write(book, "tracking/personal/aaaa.json", { character_slug: "akari", name: "明里", secrets: ["她讀過遺囑"] });
  write(book, "tracking/characters/akari.json", {
    schema_version: 1, kind: "tracking-character", id: "akari", origin: "tracking-commit",
    sections: {
      holding_knowledge: [{ fact_id: "F1", confidence: 80, learned_at_chapter: 2 }],
      beliefs: ["她知道遺囑", "館長沒死"],
    },
  });
  write(book, "settings/world/總綱.json", {
    schema_version: 1, kind: "world", id: "總綱",
    sections: { logline: "館內夜間封閉", reveal: { reader_at_chapter: 2, characters_at_chapter: 2, method: "document" } },
  });
  write(book, "tracking/snapshots/vol-01.json", {
    character_id: "akari",
    entries: [
      { class_name: "Character.HoldingSecret", value: { fact_id: "F1" } },
      { class_name: "Character.Wish", value: { wish: "留下" } },
    ],
  });
  return book;
}

function beliefMap(book) {
  const map = {};
  for (const name of readdirSync(join(book, "tracking/knowledge"))) {
    const doc = read(book, `tracking/knowledge/${name}`);
    (map[doc.sections.holder_id] ??= []).push(doc.sections.fact_id);
  }
  for (const key of Object.keys(map)) map[key].sort();
  return map;
}

describe("knowledge migrate", () => {
  it("dry-runs without writing, then converts old holder lists into belief edges", () => {
    const book = oldBook();
    try {
      const dry = migrate.migrate(book, { apply: false });
      assert.equal(dry.facts.length, 5);
      assert.equal(dry.beliefs.length, 5);
      assert.equal(dry.skipped.length, 3);
      assert.deepEqual(readdirSync(join(book, "tracking")).sort(), ["_tracking-state.json", "characters", "personal", "secret", "snapshots"]);

      const applied = migrate.migrate(book, { apply: true });
      assert.equal(applied.removed.length, 8);
      const edges = beliefMap(book)["character:akari"];
      assert.equal(edges.length, 5);
      assert.ok(edges.includes("F1"));
      assert.equal(read(book, "tracking/secret/S001.json").sections.holder_ids, undefined);
      assert.equal(read(book, "tracking/personal/aaaa.json").secrets, undefined);
      assert.equal(read(book, "tracking/characters/akari.json").sections.holding_knowledge, undefined);
      assert.equal(read(book, "tracking/characters/akari.json").sections.beliefs, undefined);
      const ledger = read(book, "tracking/_tracking-state.json");
      assert.equal(ledger.characters.akari.beliefs, undefined);
      assert.equal(ledger.timeline.E001.reader_belief, undefined);
      assert.equal(ledger.timeline.E001.reader_note, "讀者以為是戲班遺物");
      assert.equal(read(book, "settings/world/總綱.json").sections.reveal, undefined);
      assert.deepEqual(read(book, "tracking/snapshots/vol-01.json").entries.map((entry) => entry.class_name), ["Character.Wish"]);
      const manifest = read(book, "tracking/_tracking-state.json").manifest;
      const actual = createHash("md5").update(readFileSync(join(book, "tracking/characters/akari.json"))).digest("hex");
      assert.equal(manifest.find((item) => item.path === "characters/akari.json").md5, actual);

      const again = migrate.migrate(book, { apply: true });
      assert.equal(again.beliefs.length, 0);
      assert.deepEqual(beliefMap(book)["character:akari"], edges);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});
