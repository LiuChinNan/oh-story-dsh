import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  KEY_COLONS,
  KEY_LANGUAGES,
  KEY_SHAPES,
  VALUE_TYPES,
  buildKeyInventory,
  headingColon,
  headingLanguage,
  inferValueTypes,
  normalizeHeading
} from "../md-data-to-json.mjs";

// Guards scripts/data-md-keys.json: every key of every .md carries the recorded fields, the
// mapping table is complete, the cross-file trace is consistent, and the totals are re-derived
// from the tree.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const bundleRoot = join(repoRoot, "packages/knowledge/oh-story");
const inventory = JSON.parse(readFileSync(join(repoRoot, "scripts", "data-md-keys.json"), "utf8"));
const occurrences = inventory.files.flatMap((file) => file.keys.map((key) => ({ ...key, path: file.path })));

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]
  );
}

/** Independent fence-aware heading count, so completeness does not trust the tool. */
function countHeadings(text) {
  let count = 0;
  let inFence = false;
  for (const line of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s{0,3}(`{3,}|~{3,})/u.test(line)) {
      inFence = !inFence;
    } else if (!inFence && /^#{1,6}\s+/u.test(line)) {
      count += 1;
    }
  }
  return count;
}

/** Independent fence-aware count of single-line `key: value` paragraphs. */
function countFields(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let inFence = false;
  let paragraph = [];
  let count = 0;
  const flush = () => {
    if (paragraph.length === 1 && /^[^：:\n]{1,16}[：:]\s*\S/u.test(paragraph[0])) count += 1;
    paragraph = [];
  };
  for (const line of lines) {
    if (/^\s{0,3}(`{3,}|~{3,})/u.test(line)) {
      flush();
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (
      line.trim() === ""
      || /^#{1,6}\s/u.test(line)
      || /^\s*\|/u.test(line)
      || /^\s*([-*+]|\d+\.)\s+/u.test(line)
      || /^\s*>/u.test(line)
      || /^\s*(-{3,}|\*{3,}|_{3,})\s*$/u.test(line)
    ) {
      flush();
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return count;
}

describe("Oh Story key inventory", () => {
  it("records every required field for every key", () => {
    assert.ok(inventory.files.length > 0);
    for (const file of inventory.files) {
      assert.equal(typeof file.path, "string");
      const lines = file.keys.map((key) => key.line);
      assert.deepEqual(lines, [...lines].sort((left, right) => left - right), `${file.path}: keys must be in document order`);
      for (const key of file.keys) {
        assert.ok(["heading", "field"].includes(key.kind), `${file.path}: kind ${key.kind}`);
        assert.ok(Number.isInteger(key.line) && key.line > 0, `${file.path}: line`);
        assert.ok(typeof key.raw === "string" && key.raw.length > 0, `${file.path}: raw`);
        assert.ok(typeof key.normalized === "string" && key.normalized.length > 0, `${file.path}: normalized`);
        assert.ok(KEY_LANGUAGES.includes(key.language), `${file.path}: language ${key.language}`);
        assert.ok(KEY_COLONS.includes(key.colon), `${file.path}: colon ${key.colon}`);
        assert.ok(Array.isArray(key.shapes) && key.shapes.every((shape) => KEY_SHAPES.includes(shape)), `${file.path}: shapes`);
        assert.equal(new Set(key.shapes).size, key.shapes.length, `${file.path}: duplicate shapes`);
        assert.ok(Array.isArray(key.types) && key.types.every((type) => VALUE_TYPES.includes(type)), `${file.path}: types`);
        assert.equal(new Set(key.types).size, key.types.length, `${file.path}: duplicate types`);
        if (key.kind === "field") assert.deepEqual(key.shapes, ["single"], `${file.path}: a field is a single-line value`);
      }
    }
  });

  it("normalizes each raw key deterministically and idempotently", () => {
    for (const key of occurrences) {
      assert.equal(normalizeHeading(key.raw), key.normalized, key.raw);
      assert.equal(normalizeHeading(key.normalized), key.normalized, key.normalized);
      assert.equal(headingLanguage(key.raw), key.language, key.raw);
      if (key.kind === "heading") assert.equal(headingColon(key.raw), key.colon, key.raw);
    }
    assert.equal(normalizeHeading("1. 故事线设计"), "故事线设计");
    assert.equal(normalizeHeading("（一）黄金三章怎么写"), "黄金三章怎么写");
    assert.equal(normalizeHeading("Step 2：拿到原文"), "拿到原文");
    assert.equal(normalizeHeading("  AI   Writer "), "ai writer");
    // A marker is noise only when something remains.
    assert.equal(normalizeHeading("**第一步"), "第一步");
    assert.equal(normalizeHeading("第一步"), "第一步");
    // Script variants are not folded: there is no conversion dictionary in the repository.
    assert.equal(normalizeHeading("作者記憶協議"), "作者記憶協議");
    assert.notEqual(normalizeHeading("作者記憶協議"), normalizeHeading("作者记忆协议"));
    assert.equal(headingLanguage("R18男凝通用"), "mixed");
    assert.equal(headingLanguage("story-sim"), "en");
    assert.equal(headingLanguage("資料模型"), "zh");
    assert.equal(headingColon("第一步：接收查询"), "fullwidth");
    assert.equal(headingColon("maxTurns: 20"), "halfwidth");
    assert.equal(headingColon("什么时候用"), "none");
  });

  it("covers every heading and field in every .md on disk", () => {
    const markdown = walk(bundleRoot).filter((path) => path.endsWith(".md"));
    assert.equal(inventory.files.length, markdown.length);
    for (const path of markdown) {
      const relPath = relative(bundleRoot, path).split("\\").join("/");
      const entry = inventory.files.find((file) => file.path === relPath);
      assert.ok(entry, `not inventoried: ${relPath}`);
      const text = readFileSync(path, "utf8");
      assert.equal(entry.keys.filter((key) => key.kind === "heading").length, countHeadings(text), `${relPath}: headings`);
      assert.equal(entry.keys.filter((key) => key.kind === "field").length, countFields(text), `${relPath}: fields`);
    }
  });

  it("keeps a complete raw-to-normalized mapping table", () => {
    const aliases = inventory.normalization.aliases;
    for (const key of occurrences) {
      assert.ok(aliases[key.normalized]?.includes(key.raw), `${key.raw} missing from ${key.normalized}`);
    }
    for (const [name, raws] of Object.entries(aliases)) {
      assert.ok(raws.length > 0, name);
      assert.deepEqual(raws, [...raws].sort(), `${name}: not sorted`);
      assert.equal(new Set(raws).size, raws.length, `${name}: duplicate spellings`);
      for (const raw of raws) assert.equal(normalizeHeading(raw), name, raw);
      assert.ok(occurrences.some((key) => key.normalized === name), `${name}: no occurrence`);
    }
    // Same-meaning spellings really collapse: numbering and colon variants share one name.
    assert.deepEqual(aliases["黄金三章怎么写"], ["黄金三章怎么写", "（一）黄金三章怎么写"]);
  });

  it("traces every key across files and flags the orphans", () => {
    const trace = inventory.trace;
    assert.equal(trace.joern.available, false);
    assert.ok(trace.joern.reason.length > 0, "joern unavailability needs an exact reason");
    assert.equal(trace.joern.cpgFiles.length, 2);
    for (const cpg of trace.joern.cpgFiles) assert.ok(cpg.endsWith("-cpg.bin"), cpg);

    const names = Object.keys(trace.keys).sort();
    assert.deepEqual(names, Object.keys(inventory.normalization.aliases).sort());
    const categoryNames = ["skill", "reference", "data", "script", "other"];
    for (const [name, entry] of Object.entries(trace.keys)) {
      assert.ok(entry.definitions.length > 0, `${name}: no definition`);
      assert.deepEqual(entry.spellings, inventory.normalization.aliases[name], name);
      for (const site of entry.definitions) {
        assert.ok(typeof site.file === "string" && site.file.length > 0, name);
        assert.ok(Number.isInteger(site.line) && site.line > 0, name);
        assert.ok(["heading", "field"].includes(site.kind), `${name}: definition kind ${site.kind}`);
        assert.ok(typeof site.raw === "string" && site.raw.length > 0, name);
      }
      for (const site of entry.references) {
        assert.ok(typeof site.file === "string" && site.file.length > 0, name);
        assert.ok(Number.isInteger(site.line) && site.line > 0, name);
        assert.ok(categoryNames.includes(site.category), `${name}: reference category ${site.category}`);
      }
      for (const category of categoryNames) {
        assert.ok(Number.isInteger(entry.categories[category]) && entry.categories[category] >= 0, `${name}: ${category}`);
      }
      const orphan = entry.categories.reference === 0 && entry.categories.data === 0;
      assert.equal(entry.orphan, orphan, `${name}: orphan flag must match the categories`);
      if (entry.orphan) {
        assert.equal(entry.categories.reference + entry.categories.data, 0, name);
      }
    }
    assert.equal(trace.totals.keys, names.length);
    assert.equal(trace.totals.definitions, occurrences.length);
    assert.equal(trace.totals.orphans, Object.values(trace.keys).filter((entry) => entry.orphan).length);
    assert.equal(trace.totals.references, Object.values(trace.keys).reduce((sum, entry) => sum + entry.references.length, 0));
  });

  it("finds the definition and reference sites of a known key", () => {
    const entry = inventory.trace.keys["黄金三章怎么写"];
    assert.ok(entry.definitions.length >= 2);
    assert.ok(entry.definitions.every((site) => site.file.endsWith(".md") && site.kind === "heading"));
    assert.equal(entry.orphan, false);
    assert.ok(entry.categories.reference > 0);
  });

  it("infers value types from descriptive text without guessing", () => {
    assert.deepEqual(inferValueTypes("18"), ["integer"]);
    assert.deepEqual(inferValueTypes("-3"), ["integer"]);
    assert.deepEqual(inferValueTypes("1.5"), ["float"]);
    assert.deepEqual(inferValueTypes("true"), ["boolean"]);
    assert.deepEqual(inferValueTypes("null"), ["null"]);
    assert.deepEqual(inferValueTypes("2026-10-25"), ["date"]);
    assert.deepEqual(inferValueTypes("007"), ["integer", "string"]);
    assert.deepEqual(inferValueTypes("是"), ["string"]);
    assert.deepEqual(inferValueTypes("一個發佈時間"), ["string"]);
    // Descriptive text carries its embedded literals: 「最多选4个」 is an integer constraint.
    assert.deepEqual(inferValueTypes("0..100"), ["integer"]);
    assert.deepEqual(inferValueTypes("≥8.8"), ["float"]);
    assert.deepEqual(inferValueTypes("最多选4个"), ["integer"]);
    assert.deepEqual(inferValueTypes("每类取前 20 本，最多 3 页"), ["integer"]);
    assert.deepEqual(inferValueTypes("1.5 倍"), ["float"]);
    assert.deepEqual(inferValueTypes("2024-01-01 左右"), ["date"]);
    // Not a number: the digits are part of a word.
    assert.deepEqual(inferValueTypes("R18"), ["string"]);
    // Several embedded types is ambiguous, so the value stays a string too.
    assert.deepEqual(inferValueTypes("3 到 4.5"), ["float", "integer", "string"]);
    assert.deepEqual(inferValueTypes(""), ["unknown"]);
  });

  it("derives its totals and mapping from the analyzed files", () => {
    const derived = buildKeyInventory(bundleRoot);
    assert.deepEqual(inventory.totals, derived.totals);
    assert.deepEqual(inventory.normalization.aliases, derived.normalization.aliases);
    assert.deepEqual(inventory.nodeClasses, derived.nodeClasses);
    assert.deepEqual(inventory.trace.keys, derived.trace.keys);
    assert.deepEqual(inventory.trace.totals, derived.trace.totals);

    const totals = inventory.totals;
    assert.equal(totals.files, inventory.files.length);
    assert.equal(totals.keys, inventory.files.reduce((sum, file) => sum + file.keys.length, 0));
    assert.equal(totals.headings + totals.fields, totals.keys);
    assert.equal(totals.headings, occurrences.filter((key) => key.kind === "heading").length);
    assert.equal(totals.fields, occurrences.filter((key) => key.kind === "field").length);
    assert.equal(totals.uniqueKeys, Object.keys(inventory.normalization.aliases).length);
    for (const form of KEY_COLONS) {
      assert.equal(totals.colon[form], occurrences.filter((key) => key.colon === form).length, form);
    }
    for (const language of KEY_LANGUAGES) {
      assert.equal(totals.language[language], occurrences.filter((key) => key.language === language).length, language);
    }
    for (const shape of KEY_SHAPES) {
      assert.equal(totals.shapes[shape], occurrences.filter((key) => key.shapes.includes(shape)).length, shape);
    }
    const shapesSum = Object.values(totals.shapeSets).reduce((sum, count) => sum + count, 0);
    assert.equal(shapesSum, totals.keys);
    const typeSetsSum = Object.values(totals.typeSets).reduce((sum, count) => sum + count, 0);
    assert.equal(typeSetsSum, totals.values);
  });
});
