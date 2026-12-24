import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const migrate = require(resolve("packages/knowledge/oh-story/skills/story-long-write/scripts/knowledge_migrate.js"));
const { mintXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));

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
  write(book, "tracking/personal/aaaa.json", { character_slug: "akari", name: "明里" });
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
      assert.equal(dry.facts.length, 4);
      assert.equal(dry.beliefs.length, 4);
      assert.equal(dry.skipped.length, 3);
      assert.deepEqual(readdirSync(join(book, "tracking")).sort(), ["_tracking-state.json", "characters", "personal", "secret", "snapshots"]);

      const applied = migrate.migrate(book, { apply: true });
      assert.equal(applied.removed.length, 7);
      const edges = beliefMap(book)["character:akari"];
      assert.equal(edges.length, 4);
      assert.ok(edges.includes("F1"));
      assert.equal(read(book, "tracking/secret/S001.json").sections.holder_ids, undefined);
      assert.deepEqual(read(book, "tracking/personal/aaaa.json"), { character_slug: "akari", name: "明里" });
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

// ---------------------------------------------------------------------------
// The personal lane: tracking is the only writer of tracking/personal
// (2026-12-24 ruling). knowledge_migrate may only move a legacy `secrets`
// file through tracking's personal flow — propose (Review candidate) →
// requireProjectable → apply (checkpoint projection) — never with writeJson.
// ---------------------------------------------------------------------------

const PERSON_TAG = mintXTag("characters.id", "knowledge-migrate-personal");

function modernBook() {
  const book = mkdtempSync(join(tmpdir(), "knowledge-migrate-personal-"));
  write(book, "tracking/_tracking-state.json", {
    schema_version: 4, book_title: "舊書", last_committed_chapter: 3,
    imported_through_chapter: 0, state_revision: 1,
    context: {
      position: { volume: "第一卷", volume_start_chapter: 1, story_time: "第三天", scene: "戲台" },
      active_character_names: [],
    },
    characters: {},
    manifest: [],
  });
  return book;
}

function legacyPerson(overrides = {}) {
  return {
    schema_version: 1,
    character_slug: "akari",
    name: "明里",
    character_id: PERSON_TAG,
    through_chapter: 2,
    history: [],
    secrets: ["她讀過遺囑"],
    ...overrides,
  };
}

describe("knowledge migrate personal lane", () => {
  it("applies a legacy personal file through Review: candidate in the ledger, digest in the checkpoint", () => {
    const book = modernBook();
    try {
      const legacy = legacyPerson();
      write(book, "tracking/personal/aaaa.json", legacy);

      const applied = migrate.migrate(book, { apply: true });
      assert.ok(
        applied.removed.some((item) => item.at === "personal/aaaa.json" && item.fields.includes("secrets")),
        "遷移計畫要如實回報 secrets 的移除",
      );

      // The legacy-named file is gone; the state lives at its x-tag name.
      assert.ok(!existsSync(join(book, "tracking/personal/aaaa.json")));
      const migrated = read(book, `tracking/personal/${PERSON_TAG}.json`);
      assert.equal(migrated.secrets, undefined);
      assert.equal(migrated.character_id, PERSON_TAG);
      assert.equal(migrated.character_slug, "akari");
      assert.equal(migrated.name, "明里");
      assert.equal(migrated.through_chapter, 2);

      // The candidate is in this person's Review ledger.
      const { state, transaction } = expectedPersonalProposal(migrated);
      const ledgerId = mintXTag("reviews.id", "tracking-personal:" + PERSON_TAG);
      const ledger = read(book, `.story/reviews/tracking-personal/${ledgerId}.json`);
      assert.equal(ledger.subject, `tracking-personal:${PERSON_TAG}`);
      const candidate = ledger.candidates.find((item) => item.id === `${transaction}-personal-${PERSON_TAG}`);
      assert.ok(candidate, "遷移後的角色狀態必須以候選進到本人的 Review 帳本");
      assert.deepEqual(candidate.content, state);

      // The checkpoint manifest names the migrated bytes.
      const checkpoint = read(book, "tracking/_tracking-state.json");
      const row = checkpoint.manifest.find((item) => item.path === `personal/${PERSON_TAG}.json`);
      assert.ok(row, "apply 必須把人格態寫入 checkpoint manifest");
      assert.equal(row.kind, "tracking-personal");
      assert.equal(row.md5, createHash("md5").update(readFileSync(join(book, `tracking/personal/${PERSON_TAG}.json`))).digest("hex"));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("refuses a legacy person state that fails tracking's structural checks, writing nothing", () => {
    const book = modernBook();
    try {
      const stateFile = join(book, "tracking/_tracking-state.json");
      const checkpointBefore = readFileSync(stateFile);
      // A legacy file without character_id / through_chapter / history: this
      // tool must not invent those fields.
      const legacy = { character_slug: "akari", name: "明里", secrets: ["她讀過遺囑"] };
      write(book, "tracking/personal/aaaa.json", legacy);
      const legacyBytes = readFileSync(join(book, "tracking/personal/aaaa.json"));

      assert.throws(() => migrate.migrate(book, { apply: true }), (error) => {
        assert.match(error.message, /移除 secrets 後不是合法的角色狀態/u);
        assert.match(error.message, /character_id/u);
        return true;
      });

      assert.deepEqual(readFileSync(join(book, "tracking/personal/aaaa.json")), legacyBytes, "拒絕時連原檔都不動");
      assert.deepEqual(readFileSync(stateFile), checkpointBefore, "拒絕時不寫 checkpoint");
      assert.ok(!existsSync(join(book, "tracking/facts")), "拒絕發生在任何寫入之前");
      assert.ok(!existsSync(join(book, ".story")), "拒絕時不生 Review 帳本");
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("dry-runs the personal migration: the plan is reported without any write", () => {
    const book = modernBook();
    try {
      write(book, "tracking/personal/aaaa.json", legacyPerson());
      const personBytes = readFileSync(join(book, "tracking/personal/aaaa.json"));
      const stateFile = join(book, "tracking/_tracking-state.json");
      const checkpointBefore = readFileSync(stateFile);

      const dry = migrate.migrate(book, { apply: false });
      assert.equal(dry.applied, false);
      assert.equal(dry.facts.length, 1);
      assert.equal(dry.beliefs.length, 1);

      assert.deepEqual(readFileSync(join(book, "tracking/personal/aaaa.json")), personBytes, "乾跑不改任何 personal 檔");
      assert.deepEqual(readFileSync(stateFile), checkpointBefore, "乾跑不寫 checkpoint");
      assert.ok(!existsSync(join(book, "tracking/facts")));
      assert.ok(!existsSync(join(book, ".story")));
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});

function expectedPersonalProposal(migrated) {
  const digest = createHash("md5").update(JSON.stringify(migrated)).digest("hex").slice(0, 8);
  return { state: migrated, transaction: `p${migrated.through_chapter}-${digest}` };
}
