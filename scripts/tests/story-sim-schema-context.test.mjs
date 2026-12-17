import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { after, describe, it } from "node:test";

/**
 * The schema context is the only part of story-sim that knows how to resolve
 * $ref across sibling schema documents. A temporary bundle proves the boundary
 * without touching the real skill tree.
 */

const require = createRequire(import.meta.url);
const scripts = resolve("packages/knowledge/oh-story/skills/story-long-write/scripts");
const { checkSchema, createDataSchemaContext } = require(`${scripts}/schema-context.js`);

const workdirs = [];
after(() => {
  for (const dir of workdirs) rmSync(dir, { recursive: true, force: true });
});

function bundle() {
  const root = mkdtempSync(join(tmpdir(), "schema-context-"));
  workdirs.push(root);
  const data = join(root, "references", "data");
  mkdirSync(join(data, "story-sim"), { recursive: true });
  writeFileSync(join(data, "core.schema.json"), JSON.stringify({
    $id: "oh-story/core/v1",
    $defs: { K: { type: "string" } },
  }));
  writeFileSync(join(data, "x.module.schema.json"), JSON.stringify({
    $id: "oh-story/module/x/v1",
    "x-fragment": true,
    $defs: { X: { $ref: "oh-story/core/v1#/$defs/K" } },
  }));
  writeFileSync(join(data, "story-sim", "catalog.schema.json"), JSON.stringify({
    $id: "oh-story/sim-catalog/v1",
    $defs: { C: { $ref: "oh-story/module/x/v1#/$defs/X" } },
  }));
  return createDataSchemaContext({ $id: "test/root/v1" }, "root.json", join(data, "story-sim"));
}

describe("schema context", () => {
  it("resolves a cross-file $id and the target document's local refs", () => {
    const context = bundle();
    const errors = [];
    checkSchema("ok", { $ref: "oh-story/module/x/v1#/$defs/X" }, context, "doc.json", errors);
    assert.deepEqual(errors, []);
  });

  it("reports a value that the resolved schema rejects", () => {
    const context = bundle();
    const errors = [];
    checkSchema(1, { $ref: "oh-story/module/x/v1#/$defs/X" }, context, "doc.json", errors);
    assert.ok(errors.some((item) => item.code === "schema" && item.where === "doc.json"), JSON.stringify(errors));
  });

  it("reports an unknown document as a schema-ref error, not a throw", () => {
    const context = bundle();
    const errors = [];
    checkSchema("ok", { $ref: "oh-story/missing/v1#/$defs/X" }, context, "doc.json", errors);
    assert.ok(errors.some((item) => item.code === "schema-ref"), JSON.stringify(errors));
  });
});
