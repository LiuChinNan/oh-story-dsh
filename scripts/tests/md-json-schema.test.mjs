import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { parseMarkdown } from "../md-data-to-json.mjs";

const require = createRequire(import.meta.url);

// Validates every converted data file against scripts/formal/md-json-node.schema.json with a
// small 2020-12 subset validator, and proves the schema is neither vacuous nor too loose by
// checking fixtures and corrupted copies of the real outputs.
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const bundleRoot = join(repoRoot, "packages/knowledge/oh-story");
const schema = JSON.parse(readFileSync(join(repoRoot, "scripts", "formal", "md-json-node.schema.json"), "utf8"));
const conversion = JSON.parse(readFileSync(join(repoRoot, "scripts", "data-md-inventory.json"), "utf8"));
const dataFiles = conversion.files.filter((entry) => entry.classification === "data");

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name)]
  );
}

function resolveRef(ref, root) {
  assert.ok(ref.startsWith("#/"), `unsupported $ref: ${ref}`);
  return ref.slice(2).split("/").reduce((node, part) => node[part], root);
}

/** Subset of JSON Schema 2020-12 used by the schema: $ref, type, enum, pattern, not, oneOf, allOf, anyOf, properties, additionalProperties, required, items, minLength. */
function validate(node, value, root = node, path = "$") {
  if (node === true) return [];
  if (node === false) return [`${path}: no value allowed`];
  if (node.$ref !== undefined) return validate(resolveRef(node.$ref, root), value, root, path);
  const errors = [];
  if (node.type !== undefined) {
    const types = Array.isArray(node.type) ? node.type : [node.type];
    const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
    const matches = types.some((type) =>
      type === actual || (type === "integer" && actual === "number" && Number.isInteger(value))
    );
    if (!matches) return [`${path}: expected ${types.join("|")}, got ${actual}`];
  }
  if (node.enum !== undefined && !node.enum.some((option) => JSON.stringify(option) === JSON.stringify(value))) {
    errors.push(`${path}: not one of ${JSON.stringify(node.enum)}`);
  }
  if (node.pattern !== undefined && typeof value === "string" && !new RegExp(node.pattern, "u").test(value)) {
    errors.push(`${path}: does not match ${node.pattern}`);
  }
  if (node.minLength !== undefined && typeof value === "string" && value.length < node.minLength) {
    errors.push(`${path}: shorter than ${node.minLength}`);
  }
  if (node.not !== undefined && validate(node.not, value, root, path).length === 0) {
    errors.push(`${path}: matches a forbidden schema`);
  }
  if (node.oneOf !== undefined) {
    const matches = node.oneOf.filter((option) => validate(option, value, root, path).length === 0);
    if (matches.length !== 1) errors.push(`${path}: oneOf matched ${matches.length} alternatives, expected 1`);
  }
  if (node.anyOf !== undefined && !node.anyOf.some((option) => validate(option, value, root, path).length === 0)) {
    errors.push(`${path}: anyOf matched nothing`);
  }
  if (node.allOf !== undefined) {
    for (const option of node.allOf) errors.push(...validate(option, value, root, path));
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    for (const key of node.required ?? []) {
      if (!(key in value)) errors.push(`${path}: missing required ${key}`);
    }
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      if (key in value) errors.push(...validate(child, value[key], root, `${path}.${key}`));
    }
    if (node.additionalProperties !== undefined) {
      const known = new Set(Object.keys(node.properties ?? {}));
      for (const [key, child] of Object.entries(value)) {
        if (!known.has(key)) errors.push(...validate(node.additionalProperties, child, root, `${path}.${key}`));
      }
    }
  }
  if (Array.isArray(value) && node.items !== undefined) {
    value.forEach((item, index) => errors.push(...validate(node.items, item, root, `${path}[${index}]`)));
  }
  return errors;
}

function corruptFirstString(node) {
  if (Array.isArray(node)) {
    for (let index = 0; index < node.length; index += 1) {
      if (typeof node[index] === "string") {
        node[index] = 42;
        return true;
      }
      if (corruptFirstString(node[index])) return true;
    }
    return false;
  }
  if (node !== null && typeof node === "object") {
    for (const key of Object.keys(node)) {
      if (typeof node[key] === "string") {
        node[key] = 42;
        return true;
      }
      if (corruptFirstString(node[key])) return true;
    }
  }
  return false;
}

describe("Oh Story Markdown-to-JSON schema", () => {
  it("declares the shared node classes for JSON Schema 2020-12", () => {
    assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
    assert.equal(schema.$ref, "#/$defs/ObjectNode");
    for (const name of ["ObjectNode", "ListNode", "TextNode", "TableNode", "CellNode", "ScalarNode"]) {
      assert.ok(schema.$defs[name] !== undefined, `missing $defs.${name}`);
    }
    // No dead definitions: every $def is reachable from the root.
    const reachable = new Set();
    const visit = (node) => {
      if (node === null || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(visit);
        return;
      }
      if (typeof node.$ref === "string") {
        const name = node.$ref.replace("#/$defs/", "");
        if (!reachable.has(name)) {
          reachable.add(name);
          visit(schema.$defs[name]);
        }
      }
      Object.values(node).forEach(visit);
    };
    visit(schema);
    assert.deepEqual([...reachable].sort(), Object.keys(schema.$defs).sort());
  });

  it("has a validator that accepts valid nodes and rejects invalid ones", () => {
    assert.deepEqual(validate(schema, {}), []);
    assert.deepEqual(validate(schema, { 主分类: { 规则: "必选。", 候选值: ["a", "b"] } }), []);
    assert.deepEqual(validate(schema, { md_text: ["a"], md_list: ["b"], md_code: [{ lang: "bash", text: "x" }] }), []);
    assert.deepEqual(validate(schema, { md_table: [[{ a: "x", n: 18, f: 1.5, b: true, z: null }]] }), []);
    assert.deepEqual(validate(schema, { md_table: [[]] }), []);
    assert.notDeepEqual(validate(schema, 42), []);
    assert.notDeepEqual(validate(schema, { md_text: [1] }), []);
    assert.notDeepEqual(validate(schema, { md_list: [{}] }), []);
    assert.notDeepEqual(validate(schema, { md_table: [{ a: "x" }] }), []);
    assert.notDeepEqual(validate(schema, { md_table: [[{ a: {} }]] }), []);
    assert.notDeepEqual(validate(schema, { md_code: [{ lang: "bash" }] }), []);
    assert.notDeepEqual(validate(schema, { section: 1.5 }), []);
    assert.notDeepEqual(validate(schema, { md_meta: { key: 7 } }), []);
  });

  it("accepts every converted data file", () => {
    assert.ok(dataFiles.length > 0);
    for (const entry of dataFiles) {
      const data = JSON.parse(readFileSync(join(bundleRoot, entry.jsonPath), "utf8"));
      assert.deepEqual(validate(schema, data), [], entry.path);
    }
  });

  it("rejects a corrupted copy of every converted data file", () => {
    for (const entry of dataFiles) {
      const data = JSON.parse(readFileSync(join(bundleRoot, entry.jsonPath), "utf8"));
      assert.ok(corruptFirstString(data), `${entry.path}: no string leaf to corrupt`);
      assert.notDeepEqual(validate(schema, data), [], `${entry.path}: schema accepted a corrupted copy`);
    }
  });

  it("accepts every parsed markdown tree, including every table", () => {
    const keys = JSON.parse(readFileSync(join(repoRoot, "scripts", "data-md-keys.json"), "utf8"));
    let tables = 0;
    let parsedFiles = 0;
    for (const path of walk(bundleRoot).filter((file) => file.endsWith(".md"))) {
      const parsed = parseMarkdown(readFileSync(path, "utf8"));
      if (!parsed.ok) continue;
      parsedFiles += 1;
      assert.deepEqual(validate(schema, parsed.tree), [], path);
      const visit = (node) => {
        if (node === null || typeof node !== "object") return;
        if (Array.isArray(node)) {
          node.forEach(visit);
          return;
        }
        for (const [key, value] of Object.entries(node)) {
          if (key === "md_table") tables += value.length;
          visit(value);
        }
      };
      visit(parsed.tree);
    }
    assert.ok(parsedFiles > 0);
    assert.ok(tables > 0);
    // Same tables the key register counted: columns/rows and schema agree on the corpus.
    assert.equal(tables, keys.totals.tables);
  });
});

describe("publish reference option catalogs", () => {
  const publish = require(join(bundleRoot, "skills", "story-publish", "scripts", "check-publish-format.js"));

  it("reads every converted catalog as candidate options", () => {
    for (const entry of dataFiles) {
      const name = entry.jsonPath.split("/").pop();
      const options = publish.loadOptions(name);
      assert.ok(options.size > 0, `${name}: no options`);
    }
  });

  it("keeps the long-form spec in fanqie.md but no longer reads options from Markdown", () => {
    assert.ok(publish.loadSpec("番茄小说", "长篇").basics.length > 0);
    assert.throws(() => publish.loadOptions("fanqie.md"));
  });
});

describe("Markdown table nodes", () => {
  it("normalizes the header and turns every row into an object", () => {
    const parsed = parseMarkdown("# T\n\n| 名称 | `值` |\n| --- | --- |\n| a | 1 |\n| b | 2 |\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree.T.md_table, [
      [{ 名称: "a", 值: 1 }, { 名称: "b", 值: 2 }]
    ]);
  });

  it("keeps an escaped pipe as cell content instead of a column break", () => {
    const parsed = parseMarkdown("| a | b |\n| --- | --- |\n| x \\| y | z |\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree.md_table[0][0], { a: "x | y", b: "z" });
  });

  it("does not split a pipe inside inline code", () => {
    const parsed = parseMarkdown("| a | b |\n| --- | --- |\n| `x | y` | z |\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree.md_table[0][0], { a: "`x | y`", b: "z" });
  });

  it("types an unambiguous cell literal and keeps anything else a string", () => {
    const parsed = parseMarkdown(
      "| n | f | b | z | d | t | s |\n| --- | --- | --- | --- | --- | --- | --- |\n| 18 | 1.5 | true | null | 2026-10-25 | 007 | 最多选4个 |\n"
    );
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree.md_table[0][0], {
      n: 18,
      f: 1.5,
      b: true,
      z: null,
      d: "2026-10-25",
      t: "007",
      s: "最多选4个"
    });
  });

  it("keeps a table without data rows as an empty row array", () => {
    const parsed = parseMarkdown("| a | b |\n| --- | --- |\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree.md_table, [[]]);
  });

  it("keeps a table under its child heading instead of flattening it", () => {
    const parsed = parseMarkdown("# T\n\n## C\n\n| a |\n| --- |\n| x |\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree.T.C.md_table, [[{ a: "x" }]]);
    assert.equal(parsed.tree.T.md_table, undefined);
  });

  it("keeps a table next to a list in the same section", () => {
    const parsed = parseMarkdown("# S\n\n- item\n\n| a |\n| --- |\n| x |\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree.S.md_list, ["item"]);
    assert.deepEqual(parsed.tree.S.md_table, [[{ a: "x" }]]);
  });

  it("is unparsable without a separator row", () => {
    const parsed = parseMarkdown("| a | b |\n| c | d |\n");
    assert.equal(parsed.ok, false);
    assert.match(parsed.reason, /separator/u);
  });

  it("is unparsable with duplicate headers after normalization", () => {
    const parsed = parseMarkdown("| a | `a` |\n| --- | --- |\n| 1 | 2 |\n");
    assert.equal(parsed.ok, false);
    assert.match(parsed.reason, /duplicate header/u);
  });

  it("is unparsable when a row does not match the header width", () => {
    const parsed = parseMarkdown("| a | b |\n| --- | --- |\n| 1 |\n");
    assert.equal(parsed.ok, false);
    assert.match(parsed.reason, /cells for/u);
  });

  it("is unparsable with an empty header cell", () => {
    const parsed = parseMarkdown("| a |  |\n| --- | --- |\n| 1 | 2 |\n");
    assert.equal(parsed.ok, false);
    assert.match(parsed.reason, /empty header/u);
  });
});
