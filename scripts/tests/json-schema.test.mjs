import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const shared = resolve("packages/knowledge/oh-story/shared/scripts");
const jsonSchema = require(join(shared, "json-schema.js"));
const { SchemaError, assertValid, validate } = jsonSchema;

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

  it("reports the branch a discriminated union names when nothing matches", () => {
    const union = {
      oneOf: [
        { properties: { kind: { const: "a" }, a: { type: "string" } }, required: ["kind", "a"] },
        { properties: { kind: { const: "b" }, b: { type: "integer" } }, required: ["kind", "b"] },
      ],
    };
    const errors = validate(union, { kind: "b", b: "x" });
    assert.ok(errors.some((item) => /oneOf/u.test(item)));
    assert.ok(errors.some((item) => /\.b: 需要 integer/u.test(item)), errors.join("\n"));
  });

  it("resolves external refs from a registry", () => {
    const core = { $id: "oh-story/core/v1", $defs: { Text: { type: "string", minLength: 2 } } };
    const schema = {
      type: "object",
      additionalProperties: false,
      properties: { name: { $ref: "oh-story/core/v1#/$defs/Text" } },
    };
    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    assert.deepEqual(validate(schema, { name: "ab" }, schema, "$", refs), []);
    assert.equal(validate(schema, { name: "a" }, schema, "$", refs).length, 1);
    assert.throws(() => validate(schema, { name: "ab" }, schema, "$", {}), /未知的 \$ref/);
  });

  it("supports dependentRequired", () => {
    const dependent = { type: "object", properties: { a: { type: "string" }, b: { type: "string" } }, dependentRequired: { b: ["a"] } };
    assert.deepEqual(validate(dependent, { a: "x", b: "y" }), []);
    assert.equal(validate(dependent, { b: "y" }).length, 1);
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

describe("unevaluatedProperties", () => {
  const composed = {
    $id: "test/composed/v1",
    allOf: [
      { type: "object", required: ["schema_version"], properties: { schema_version: { const: 1 } } },
      { type: "object", properties: { kind: { const: "x" }, sections: { type: "object" } } }
    ],
    unevaluatedProperties: false
  };

  it("closes only after every allOf branch has evaluated its properties", () => {
    assert.deepEqual(validate(composed, { schema_version: 1, kind: "x", sections: {} }), []);
    const errors = validate(composed, { schema_version: 1, kind: "x", extra: 1 });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /extra/);
  });

  it("applies a schema to the leftovers instead of only rejecting them", () => {
    const schema = {
      allOf: [{ type: "object", properties: { known: { type: "string" } } }],
      unevaluatedProperties: { type: "integer" }
    };
    assert.deepEqual(validate(schema, { known: "a", other: 1 }), []);
    assert.equal(validate(schema, { known: "a", other: "b" }).length, 1);
  });

  it("sees through a $ref branch", () => {
    const base = { $id: "test/base/v1", type: "object", properties: { name: { type: "string" } } };
    const schema = { allOf: [{ $ref: "test/base/v1" }], unevaluatedProperties: false };
    const refs = { "test/base/v1": base };
    assert.deepEqual(validate(schema, { name: "a" }, schema, "$", refs), []);
    assert.equal(validate(schema, { name: "a", extra: true }, schema, "$", refs).length, 1);
  });

  it("counts the matching anyOf branch as evaluated", () => {
    const schema = {
      anyOf: [
        { type: "object", properties: { a: { type: "string" } }, required: ["a"] },
        { type: "object", properties: { b: { type: "integer" } }, required: ["b"] }
      ],
      unevaluatedProperties: false
    };
    assert.deepEqual(validate(schema, { b: 1 }), []);
    assert.equal(validate(schema, { b: 1, c: 2 }).length, 1);
  });
});

describe("nested documents", () => {
  it("resolves local refs inside the document an external $ref points into", () => {
    const base = {
      $id: "test/base-nested/v1",
      type: "object",
      properties: { inner: { $ref: "#/$defs/Inner" } },
      $defs: { Inner: { type: "object", required: ["a"], properties: { a: { type: "string" } } } }
    };
    const doc = { allOf: [{ $ref: "test/base-nested/v1" }], unevaluatedProperties: false };
    const refs = { "test/base-nested/v1": base };
    assert.deepEqual(validate(doc, { inner: { a: "x" } }, doc, "$", refs), []);
    assert.equal(validate(doc, { inner: {} }, doc, "$", refs).length, 1);
  });
});
