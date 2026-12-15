import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const trackingCommit = require(join(scripts, "tracking_commit.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const trackingProject = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/tracking_project.js"));

const BOOK = resolve("scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网");
const CHARACTER_SCHEMA = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-character.schema.json"), "utf8"));
const CORE_SCHEMA = JSON.parse(readFileSync(
  resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/core.schema.json"), "utf8"));

describe("tracking commit views", () => {
  it("writes a tracking-character entry file next to every character view", () => {
    const state = trackingCommit.loadState(BOOK);
    const views = trackingCommit.renderViews(state);
    for (const name of Object.keys(state.characters)) {
      assert.ok(views[`characters/${name}.md`], name);
      const document = JSON.parse(views[`characters/${name}.json`]);
      assert.equal(document.kind, "tracking-character");
      assert.equal(document.id, name);
      assert.deepEqual(document.sections.beliefs, state.characters[name].beliefs);
      assert.deepEqual(document.sections.open_threads, state.characters[name].open_threads);
      assert.equal(document.sections.header.through_chapter, state.last_committed_chapter);
      assert.equal(document.sections.header.state_revision, state.state_revision);
      assert.deepEqual(
        jsonSchema.validate(CHARACTER_SCHEMA, document, CHARACTER_SCHEMA, "$", { "oh-story/core/v1": CORE_SCHEMA }),
        []
      );
    }
  });

  it("renders secret holder lists as x-tag ids, never Ref strings", () => {
    const state = trackingCommit.loadState(BOOK);
    const views = trackingCommit.renderViews(state);
    const xTag = /^[0-9a-f]{16}$/;
    const offending = [];
    const collect = (node, where) => {
      if (Array.isArray(node)) { node.forEach((item, index) => collect(item, `${where}[${index}]`)); return; }
      if (node === null || typeof node !== "object") return;
      for (const [key, child] of Object.entries(node)) {
        if (key === "holder_ids" || key === "hidden_from_ids") {
          const values = Array.isArray(child) ? child : [child];
          for (const [index, value] of values.entries()) {
            if (typeof value !== "string" || !xTag.test(value)) offending.push(`${where}.${key}[${index}]=${JSON.stringify(value)}`);
          }
        }
        collect(child, `${where}.${key}`);
      }
    };
    for (const [relative, text] of Object.entries(views)) {
      if (!relative.endsWith(".json")) continue;
      collect(JSON.parse(text), relative);
    }
    assert.deepEqual(offending, [], `holder_ids／hidden_from_ids 必須是 16 位十六進位 x-tag，找到：${offending.join(", ")}`);
  });

  it("trusts only entry files the commit writer produced", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking/characters"), { recursive: true });
      copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
      const state = trackingCommit.loadState(book);
      const name = Object.keys(state.characters).sort()[0];
      const snapshot = state.characters[name];
      const document = JSON.parse(trackingCommit.renderViews(state)[`characters/${name}.json`]);
      assert.equal(document.origin, "tracking-commit");
      document.sections.beliefs = ["條目檔優先"];
      const entry = join(book, "tracking/characters", `${name}.json`);
      writeFileSync(entry, JSON.stringify(document, null, 2) + "\n");

      assert.deepEqual(trackingCommit.loadState(book).characters[name].beliefs, ["條目檔優先"]);

      delete document.origin;
      writeFileSync(entry, JSON.stringify(document, null, 2) + "\n");
      assert.deepEqual(trackingCommit.loadState(book).characters[name].beliefs, snapshot.beliefs);

      document.origin = "tracking-commit";
      writeFileSync(entry, "{broken");
      assert.throws(() => trackingCommit.loadState(book), /not valid JSON/);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("round-trips foreshadow and timeline entry files through loadState", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
      const state = trackingCommit.loadState(book);
      const views = trackingCommit.renderViews(state);
      for (const [relative, text] of Object.entries(views)) {
        if (!relative.endsWith(".json")) continue;
        const file = join(book, "tracking", relative);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
      }

      const promiseSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-promise.schema.json"), "utf8"));
      const eventSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-event.schema.json"), "utf8"));
      for (const id of Object.keys(state.foreshadow)) {
        assert.deepEqual(jsonSchema.validate(promiseSchema, JSON.parse(views[`foreshadow/${id}.json`]), promiseSchema, "$", { "oh-story/core/v1": CORE_SCHEMA }), [], id);
      }
      for (const id of Object.keys(state.timeline)) {
        assert.deepEqual(jsonSchema.validate(eventSchema, JSON.parse(views[`timeline/${id}.json`]), eventSchema, "$", { "oh-story/core/v1": CORE_SCHEMA }), [], id);
      }

      const reloaded = trackingCommit.loadState(book);
      assert.deepEqual(reloaded.foreshadow, state.foreshadow);
      assert.deepEqual(reloaded.timeline, state.timeline);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("keeps living state out of the ledger and reloads it from entry files", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
      const state = trackingCommit.loadState(book);
      const payload = JSON.parse(trackingCommit.ledgerPayload(state));
      assert.equal(payload.characters, undefined);
      assert.equal(payload.foreshadow, undefined);
      assert.equal(payload.timeline, undefined);
      assert.ok(payload.context);

      writeFileSync(join(book, "tracking/_tracking-state.json"), trackingCommit.ledgerPayload(state));
      for (const [relative, text] of Object.entries(trackingCommit.renderViews(state))) {
        if (!relative.endsWith(".json")) continue;
        const file = join(book, "tracking", relative);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
      }
      const reloaded = trackingCommit.loadState(book);
      assert.deepEqual(reloaded.characters, state.characters);
      assert.deepEqual(reloaded.foreshadow, state.foreshadow);
      assert.deepEqual(reloaded.timeline, state.timeline);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("passes a strict check after the ledger is shrunk", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      const ledger = {
        schema_version: 4,
        book_title: "測試書",
        last_committed_chapter: 0,
        imported_through_chapter: 0,
        state_revision: 0,
        context: {
          position: { volume: "第一卷", volume_start_chapter: 1, story_time: "第一天", scene: "書房" },
          long_term_constraints: [],
          active_character_names: ["林晚"],
          continuity_risks: []
        },
        characters: {
          林晚: {
            identity: "劍客", location: "書房", goal: "找劍", state: "清醒",
            abilities_resources: [], relationships: [], beliefs: ["知道 A"], open_threads: []
          }
        },
        foreshadow: {},
        timeline: {},
        wordcount_records: {}
      };
      writeFileSync(join(book, "tracking/_tracking-state.json"), JSON.stringify(ledger, null, 2) + "\n");
      const state = trackingCommit.loadState(book);
      for (const [relative, text] of Object.entries(trackingCommit.renderViews(state))) {
        const file = join(book, "tracking", relative);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
      }
      writeFileSync(join(book, "tracking/_tracking-state.json"), trackingCommit.ledgerPayload(state));

      trackingCommit.checkProject(book, { strict: true });
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("agrees with the migration projection byte for byte", () => {
    // A book with only the ledger: no entry files may override the snapshot.
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
      const state = trackingCommit.loadState(book);
      const views = trackingCommit.renderViews(state);
      const ledger = JSON.parse(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"));
      const snapshots = ledger.character_snapshots ?? ledger.characters ?? {};
      for (const name of Object.keys(state.characters)) {
        const projected = trackingProject.characterDocument(name, snapshots[name], ledger);
        const written = JSON.parse(views[`characters/${name}.json`]);
        delete projected.origin;
        delete written.origin;
        assert.deepEqual(projected, written, name);
      }
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("plans stale views without writing in dry-run", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
      writeFileSync(join(book, "tracking/foreshadow.md"), "stale\n");

      const result = trackingCommit.syncViews(book);

      assert.equal(result.apply, false);
      assert.deepEqual(
        result.rows.find((row) => row.path === "foreshadow.md"),
        { path: "foreshadow.md", action: "update" }
      );
      assert.equal(readFileSync(join(book, "tracking/foreshadow.md"), "utf8"), "stale\n");
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("rewrites every planned view on apply and is idempotent", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
      writeFileSync(join(book, "tracking/foreshadow.md"), "stale\n");

      const first = trackingCommit.syncViews(book, { apply: true });
      assert.ok(first.changed > 0);
      const expected = trackingCommit.renderViews(trackingCommit.loadState(book));
      for (const [relative, text] of Object.entries(expected)) {
        assert.equal(readFileSync(join(book, "tracking", relative), "utf8"), text, relative);
      }

      const second = trackingCommit.syncViews(book, { apply: true });
      assert.equal(second.changed, 0);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });
});
