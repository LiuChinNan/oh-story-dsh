import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-bible/scripts");
const { checkBible } = require(`${scripts}/bible-check.js`);

const dirs = [];
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

describe("bible check", () => {
  it("warns about a book without a settings index", () => {
    const book = mkdtempSync(join(tmpdir(), "bible-check-"));
    dirs.push(book);
    mkdirSync(join(book, "settings"), { recursive: true });
    const findings = checkBible(book);
    assert.ok(Array.isArray(findings));
    assert.deepEqual(findings.map((item) => item.rule), ["index-missing"]);
    assert.equal(findings[0].severity, "warning");
    assert.equal(findings[0].path, "settings/_index.json");
  });
});
