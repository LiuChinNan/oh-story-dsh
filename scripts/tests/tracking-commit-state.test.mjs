import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const shared = resolve("packages/knowledge/oh-story/shared/scripts");
const state = require(`${shared}/tracking-state.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("tracking state", () => {
  it("lists only JSON entry files, sorted, and an absent directory is empty", () => {
    const dir = mkdtempSync(join(tmpdir(), "tracking-state-"));
    dirs.push(dir);
    for (const name of ["b.json", "a.json", "note.txt"]) writeFileSync(join(dir, name), "{}");
    assert.deepEqual(state.entryNames(dir), ["a.json", "b.json"]);
    assert.deepEqual(state.entryNames(join(dir, "missing")), []);
  });

  it("moves the live sections out of the ledger payload", () => {
    const payload = JSON.parse(state.ledgerPayload({
      book_title: "書",
      characters: { a: {} },
      foreshadow: [],
      timeline: [],
      factions: {},
      world: {},
      context: { position: {} },
      wordcount_records: {},
    }, { revision: 2 }));
    assert.equal(payload.book_title, "書");
    assert.deepEqual(payload.context, { position: {} });
    assert.deepEqual(payload.manifest, { revision: 2 });
    for (const key of ["characters", "foreshadow", "timeline", "factions", "world"]) {
      assert.equal(key in payload, false, key);
    }
  });

  it("exports the read and overlay path", () => {
    for (const name of ["loadState", "overlayEntryFiles", "checkEntryManifest", "entryManifest"]) {
      assert.equal(typeof state[name], "function", name);
    }
  });
});
