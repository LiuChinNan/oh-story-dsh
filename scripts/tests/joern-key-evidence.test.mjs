import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";

import { parseLiterals, toRepoPath, unquote } from "../joern-key-evidence.mjs";
import { normalizeHeading } from "../md-data-to-json.mjs";

test("toRepoPath maps CPG-relative paths to repo paths", () => {
  assert.equal(toRepoPath(""), "");
  assert.equal(toRepoPath("packages/dsh-plugin/src/a.ts"), "packages/dsh-plugin/src/a.ts");
  assert.equal(toRepoPath("scripts/build-kind-inventory.mjs"), "scripts/build-kind-inventory.mjs");
  assert.equal(toRepoPath("dsh-plugin/src/a.ts"), "packages/dsh-plugin/src/a.ts");
  assert.equal(toRepoPath("knowledge/oh-story/shared/scripts/x.js"), "packages/knowledge/oh-story/shared/scripts/x.js");
  assert.equal(toRepoPath("build-kind-inventory.mjs"), "scripts/build-kind-inventory.mjs");
});

test("unquote strips one matching quote pair and unescapes it", () => {
  assert.equal(unquote('"abc"'), "abc");
  assert.equal(unquote("'a\\'b'"), "a'b");
  assert.equal(unquote("`x`"), "x");
  assert.equal(unquote('"a\\\\b"'), "a\\b");
  assert.equal(unquote("plain"), "plain");
  assert.equal(unquote('"'), '"');
  assert.equal(unquote('""'), "");
});

test("the alias table is normalized and every raw spelling maps back to its key", () => {
  const table = JSON.parse(readFileSync(resolve("scripts/md-key-aliases.json"), "utf8"));
  assert.equal(table.schemaVersion, 1);
  assert.ok(Object.keys(table.aliases).length > 0);
  for (const [name, raws] of Object.entries(table.aliases)) {
    assert.equal(normalizeHeading(name), name, `key is not normalized: ${name}`);
    assert.ok(Array.isArray(raws) && raws.length > 0, `no raw spellings: ${name}`);
    for (const raw of raws) assert.equal(normalizeHeading(raw), name, `raw does not map back: ${raw}`);
  }
});

test("parseLiterals keeps LIT lines and their tab-separated code", () => {
  const text = [
    "executing key-literals.sc with params=Map(cpgFile -> packages-cpg.bin)",
    "LIT\tdsh-plugin/src/a.ts\t12\tmethod\t\"key\"",
    "LIT\tknowledge/oh-story/b.js\t3\t:\t\"a\tb\"",
    "done"
  ].join("\n");
  assert.deepEqual(parseLiterals(text), [
    { file: "packages/dsh-plugin/src/a.ts", line: 12, method: "method", code: '"key"' },
    { file: "packages/knowledge/oh-story/b.js", line: 3, method: ":", code: '"a\tb"' }
  ]);
});
