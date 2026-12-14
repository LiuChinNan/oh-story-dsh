import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const bundle = resolve("packages/knowledge/oh-story");

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

/** One entry per unique $id; deployment copies collapse. */
function uniqueSchemas() {
  const byId = new Map();
  for (const file of walk(bundle).filter((name) => name.endsWith(".schema.json")).sort()) {
    let schema;
    try {
      schema = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    if (typeof schema.$id !== "string" || byId.has(schema.$id)) continue;
    byId.set(schema.$id, schema);
  }
  return byId;
}

/** $defs name -> the property-name set each schema gives it. */
function repeatedDefs(schemas) {
  const owners = new Map();
  for (const [id, schema] of schemas) {
    for (const [name, def] of Object.entries(schema.$defs ?? {})) {
      if (!owners.has(name)) owners.set(name, []);
      owners.get(name).push({ id, fields: Object.keys(def.properties ?? {}).sort(), required: [...(def.required ?? [])].sort() });
    }
  }
  return [...owners.entries()].filter(([, list]) => list.length > 1);
}

describe("schema consistency", () => {
  const schemas = uniqueSchemas();
  const repeated = repeatedDefs(schemas);

  it("gives every repeated $defs name the same field names", () => {
    for (const [name, list] of repeated) {
      const first = list[0];
      for (const item of list.slice(1)) {
        assert.deepEqual(item.fields, first.fields, `${name}: ${item.id} 與 ${first.id} 的欄位名不同；請改名或統一`);
      }
    }
  });

  it("keeps the two SettingsLogEntry definitions aligned", () => {
    const [bookId, book] = [...schemas].find(([id]) => id === "oh-story/settings-log/v1");
    assert.ok(bookId);
    const sim = schemas.get("oh-story/story-sim/v1");
    assert.deepEqual(Object.keys(book.$defs.SettingsLogEntry.properties).sort(), Object.keys(sim.$defs.SettingsLogEntry.properties).sort());
  });

  it("keeps the two Position definitions aligned", () => {
    const context = schemas.get("oh-story/tracking-context/v1");
    const state = schemas.get("oh-story/tracking-state/v1");
    assert.deepEqual(Object.keys(context.$defs.Position.properties).sort(), Object.keys(state.$defs.Position.properties).sort());
  });
});
