import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

import { copyFixtureBook } from "./helpers/book-fixtures.mjs";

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
      assert.equal(views[`characters/${name}.md`], undefined, `${name} 不再有 .md 視圖`);
      const document = JSON.parse(views[`characters/${name}.json`]);
      assert.equal(document.kind, "tracking-character");
      assert.equal(document.id, name);
      assert.equal(document.slug, name);
      assert.equal(document.sections.beliefs, undefined);
      assert.deepEqual(document.sections.open_threads, state.characters[name].open_threads);
      assert.equal(document.sections.header.through_chapter, state.last_committed_chapter);
      assert.equal(document.sections.header.state_revision, state.state_revision);
      assert.deepEqual(
        jsonSchema.validate(CHARACTER_SCHEMA, document, CHARACTER_SCHEMA, "$", { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": CORE_SCHEMA }),
        []
      );
    }
  });

  it("renders no holder list beside the belief edges", () => {
    const state = trackingCommit.loadState(BOOK);
    const views = trackingCommit.renderViews(state);
    const offending = [];
    const collect = (node, where) => {
      if (Array.isArray(node)) { node.forEach((item, index) => collect(item, `${where}[${index}]`)); return; }
      if (node === null || typeof node !== "object") return;
      for (const [key, child] of Object.entries(node)) {
        if (key === "holder_ids" || key === "hidden_from_ids") offending.push(`${where}.${key}`);
        collect(child, `${where}.${key}`);
      }
    };
    for (const [relative, text] of Object.entries(views)) {
      if (!relative.endsWith(".json")) continue;
      collect(JSON.parse(text), relative);
    }
    assert.deepEqual(offending, [], `持有者只由 belief 邊表示，視圖不得再輸出：${offending.join(", ")}`);
  });

  it("trusts only entry files the checkpoint manifest committed", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    const checkpointPath = join(book, "tracking/_tracking-state.json");
    try {
      copyFixtureBook(book, { book: BOOK });
      const digest = (text) => createHash("md5").update(text).digest("hex");
      const commitDigest = (relative, text) => {
        const checkpoint = JSON.parse(readFileSync(checkpointPath, "utf8"));
        checkpoint.manifest.find((row) => row.path === relative).md5 = digest(text);
        writeFileSync(checkpointPath, JSON.stringify(checkpoint, null, 2) + "\n");
      };
      const state = trackingCommit.loadState(book);
      const active = new Set(state.context.active_character_names);
      const name = Object.keys(state.characters).sort().find((key) => !active.has(key));
      const relative = `characters/${name}.json`;
      const entry = join(book, "tracking", relative);
      const document = JSON.parse(trackingCommit.renderViews(state)[relative]);
      document.sections.goal = "條目檔優先";
      const modified = JSON.stringify(document, null, 2) + "\n";
      writeFileSync(entry, modified);

      assert.equal(trackingCommit.loadState(book).characters[name], undefined);
      commitDigest(relative, modified);
      assert.equal(trackingCommit.loadState(book).characters[name].goal, "條目檔優先");

      delete document.origin;
      const withoutOrigin = JSON.stringify(document, null, 2) + "\n";
      writeFileSync(entry, withoutOrigin);
      commitDigest(relative, withoutOrigin);
      assert.equal(trackingCommit.loadState(book).characters[name].goal, "條目檔優先");

      writeFileSync(entry, "{broken");
      commitDigest(relative, "{broken");
      assert.throws(() => trackingCommit.loadState(book), /not valid JSON/);
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("round-trips foreshadow and timeline entry files through loadState", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFixtureBook(book, { book: BOOK });
      const state = trackingCommit.loadState(book);
      const views = trackingCommit.renderViews(state);
      for (const [relative, text] of Object.entries(views)) {
        if (!relative.endsWith(".json")) continue;
        // 這個測試只驗 foreshadow／timeline 的 round-trip；角色視圖的檔名與 manifest 條目相同，
        // 覆寫它會讓 manifest 摘要對不上，反而測不到原本要測的東西。
        if (relative.startsWith("characters/") || relative.startsWith("factions/") || relative.startsWith("world/")) continue;
        const file = join(book, "tracking", relative);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, text);
      }

      const promiseSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-promise.schema.json"), "utf8"));
      const eventSchema = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/data/tracking-event.schema.json"), "utf8"));
      const viewFor = (prefix, id) => Object.entries(views).find(([key, text]) => {
        if (!key.startsWith(prefix)) return false;
        try {
          return JSON.parse(text).slug === id;
        } catch {
          return false;
        }
      })?.[1];
      const viewRefs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": CORE_SCHEMA };
      for (const id of Object.keys(state.foreshadow)) {
        const text = viewFor("foreshadow/", id);
        assert.ok(text, id);
        assert.deepEqual(jsonSchema.validate(promiseSchema, JSON.parse(text), promiseSchema, "$", viewRefs), [], id);
      }
      for (const id of Object.keys(state.timeline)) {
        const eventText = viewFor("timeline/", id);
        assert.ok(eventText, id);
        assert.deepEqual(jsonSchema.validate(eventSchema, JSON.parse(eventText), eventSchema, "$", viewRefs), [], id);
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
      copyFixtureBook(book, { book: BOOK });
      const state = trackingCommit.loadState(book);
      const payload = JSON.parse(trackingCommit.ledgerPayload(state));
      assert.equal(payload.characters, undefined);
      assert.equal(payload.foreshadow, undefined);
      assert.equal(payload.timeline, undefined);
      assert.ok(payload.context);

      writeFileSync(join(book, "tracking/_tracking-state.json"), trackingCommit.ledgerPayload(state));
      for (const [relative, text] of Object.entries(trackingCommit.renderViews(state))) {
        if (!relative.endsWith(".json")) continue;
        // 角色／派閥／世界的視圖檔名就是 manifest 條目；覆寫會讓摘要對不上，與這個測試無關。
        if (relative.startsWith("characters/") || relative.startsWith("factions/") || relative.startsWith("world/")) continue;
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
          active_character_names: ["aaaaaaaaaaaaaaaa"],
          continuity_risks: []
        },
        characters: {
          aaaaaaaaaaaaaaaa: {
            identity: "劍客", location: "書房", goal: "找劍", state: "清醒",
            abilities_resources: [], relationships: [], open_threads: []
          }
        },
        foreshadow: {},
        timeline: {},
        wordcount_records: {}
      };
      writeFileSync(join(book, "tracking/_tracking-state.json"), JSON.stringify(ledger, null, 2) + "\n");
      trackingCommit.syncViews(book, { apply: true });

      trackingCommit.checkProject(book, { strict: true });
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("agrees with the migration projection byte for byte", () => {
    // The entry files are the living state; the migration projection must agree byte for byte.
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFixtureBook(book, { book: BOOK });
      const state = trackingCommit.loadState(book);
      const views = trackingCommit.renderViews(state);
      const ledger = JSON.parse(readFileSync(join(book, "tracking/_tracking-state.json"), "utf8"));
      for (const name of Object.keys(state.characters)) {
        const projected = trackingProject.characterDocument(name, state.characters[name], ledger);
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
      copyFixtureBook(book, { book: BOOK });
      const ledgerPath = join(book, "tracking/_tracking-state.json");
      const checkpoint = JSON.parse(readFileSync(ledgerPath, "utf8"));
      checkpoint.state_revision += 1;
      writeFileSync(ledgerPath, JSON.stringify(checkpoint, null, 2) + "\n");
      const before = readFileSync(join(book, "tracking", `characters/${Object.keys(trackingCommit.loadState(book).characters)[0]}.json`), "utf8");

      const result = trackingCommit.syncViews(book);

      assert.equal(result.apply, false);
      assert.ok(result.rows.length > 0);
      assert.ok(result.rows.every((row) => row.action === "update"));
      assert.equal(
        readFileSync(join(book, "tracking", `characters/${Object.keys(trackingCommit.loadState(book).characters)[0]}.json`), "utf8"),
        before
      );
    } finally {
      rmSync(book, { recursive: true, force: true });
    }
  });

  it("rewrites every planned view on apply and is idempotent", () => {
    const book = mkdtempSync(join(tmpdir(), "tracking-commit-"));
    try {
      mkdirSync(join(book, "tracking"), { recursive: true });
      copyFixtureBook(book, { book: BOOK });
      const ledgerPath = join(book, "tracking/_tracking-state.json");
      const checkpoint = JSON.parse(readFileSync(ledgerPath, "utf8"));
      checkpoint.state_revision += 1;
      writeFileSync(ledgerPath, JSON.stringify(checkpoint, null, 2) + "\n");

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
