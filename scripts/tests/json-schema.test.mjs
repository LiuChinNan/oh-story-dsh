import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const shared = resolve("packages/knowledge/oh-story/shared/scripts");
const { SchemaError, assertValid, validate } = require(join(shared, "json-schema.js"));

const schema = {
  $id: "test/v1",
  type: "object",
  additionalProperties: false,
  required: ["kind", "items"],
  properties: {
    kind: { enum: ["a", "b"] },
    count: { type: "integer", minimum: 1, maximum: 3 },
    name: { type: "string", minLength: 2, pattern: "^[a-z]+$" },
    items: { type: "array", minItems: 1, items: { $ref: "#/$defs/item" } },
    maybe: { type: ["string", "null"] },
  },
  $defs: {
    item: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: { type: "string" },
        role: { enum: ["change", "finding"] },
      },
    },
  },
};

describe("json-schema validator", () => {
  it("accepts a value that matches every keyword", () => {
    assert.deepEqual(validate(schema, { kind: "a", count: 2, name: "abc", items: [{ id: "i1", role: "finding" }], maybe: null }), []);
  });

  it("reports required, unknown key, type, enum, pattern, bounds and $ref", () => {
    const errors = validate(schema, { kind: "c", count: 9, name: "A", items: [{ id: 1, extra: true }], extra: 1 });
    const text = errors.join("\n");
    assert.match(text, /kind/);
    assert.match(text, /count/);
    assert.match(text, /name/);
    assert.match(text, /items\[0\]\.id/);
    assert.match(text, /items\[0\]\.extra/);
    assert.match(validate(schema, {}).join("\n"), /缺少必填/);
  });

  it("supports oneOf, anyOf, allOf and not", () => {
    const choice = {
      allOf: [{ type: "object" }],
      oneOf: [{ required: ["a"] }, { required: ["b"] }],
      anyOf: [{ properties: { a: { type: "string" } } }, { properties: { b: { type: "string" } } }],
      not: { required: ["c"] },
    };
    assert.deepEqual(validate(choice, { a: "x" }), []);
    assert.equal(validate(choice, { a: "x", b: "y" }).length, 1);
    assert.equal(validate(choice, { a: "x", c: 1 }).length, 1);
  });

  it("resolves external refs from a registry", () => {
    const core = { $id: "oh-story/core/v1", $defs: { Text: { type: "string", minLength: 2 } } };
    const schema = {
      type: "object",
      additionalProperties: false,
      properties: { name: { $ref: "oh-story/core/v1#/$defs/Text" } },
    };
    const refs = { "oh-story/core/v1": core };
    assert.deepEqual(validate(schema, { name: "ab" }, schema, "$", refs), []);
    assert.equal(validate(schema, { name: "a" }, schema, "$", refs).length, 1);
    assert.throws(() => validate(schema, { name: "ab" }, schema, "$", {}), /未知的 \$ref/);
  });

  it("throws SchemaError with every error attached", () => {
    assert.throws(() => assertValid(schema, { kind: "c" }, "提案"), (error) => {
      assert.ok(error instanceof SchemaError);
      assert.match(error.message, /提案 不符合 schema/);
      assert.ok(error.errors.length >= 2);
      return true;
    });
  });
});
