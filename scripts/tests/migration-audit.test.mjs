import assert from "node:assert/strict";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const auditScript = require(join(scripts, "migration_audit.js"));
const BOOK = resolve("scripts/demo-fixtures/story/让你管账号，你高燃混剪炸全网");

function makeBook() {
  return mkdtempSync(join(tmpdir(), "migration-audit-"));
}

function write(book, rel, text) {
  const file = join(book, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
  return file;
}

function withBook(run) {
  const book = makeBook();
  try {
    run(book);
  } finally {
    rmSync(book, { recursive: true, force: true });
  }
}

describe("migration audit", () => {
  it("lists Markdown artifacts without a JSON sibling", () => withBook((book) => {
    write(book, "settings/premise.md", "題材\n");
    write(book, "settings/characters/林晚.md", "林晚\n");
    write(book, "settings/characters/林晚.json", JSON.stringify({
      schema_version: 1,
      kind: "character",
      id: "林晚",
      sections: { logline: { text: "主角" } },
    }) + "\n");
    write(book, "outline/outline.md", "大綱\n");
    write(book, "tracking/context.md", "上下文\n");

    const rows = auditScript.audit(book);
    const byPath = Object.fromEntries(rows.map((row) => [row.markdown, row.status]));
    assert.equal(byPath["settings/premise.md"], "missing");
    assert.equal(byPath["settings/characters/林晚.md"], "migrated");
    assert.equal(byPath["outline/outline.md"], "missing");
    assert.equal(byPath["tracking/context.md"], "missing");
    assert.deepEqual(auditScript.summary(rows), { markdown: 4, migrated: 1, missing: 3, unstructured: 0, unresolved: 0, body_unaccounted: 0 });
  }));

  it("flags a migrated document that misses a required section", () => withBook((book) => {
    write(book, "outline/volume-01.md", "卷綱\n");
    write(book, "outline/volume-01.json", "{}\n");

    const rows = auditScript.audit(book);
    assert.equal(rows[0].structure, "empty");
    assert.equal(rows[0].sections.filled, 0);
    assert.deepEqual(rows[0].sections.unfilled, ["chapter_range"]);
    assert.equal(auditScript.summary(rows).unstructured, 1);
  }));

  it("ignores derived tracking views when the ledger owns them", () => withBook((book) => {
    mkdirSync(join(book, "tracking"), { recursive: true });
    copyFileSync(join(BOOK, "tracking/_tracking-state.json"), join(book, "tracking/_tracking-state.json"));
    for (const sub of ["characters", "foreshadow", "timeline"]) {
      cpSync(join(BOOK, "tracking", sub), join(book, "tracking", sub), { recursive: true });
    }
    write(book, "tracking/foreshadow.md", "視圖\n");
    write(book, "tracking/records/ch-001.md", "記錄\n");

    const paths = auditScript.audit(book).map((row) => row.markdown);

    assert.equal(paths.includes("tracking/foreshadow.md"), false);
    assert.equal(paths.includes("tracking/records/ch-001.md"), true);
  }));
});
