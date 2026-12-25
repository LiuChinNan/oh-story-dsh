import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

const require = createRequire(import.meta.url);
const { XTAG_PATTERN, isXTagId, mintXTag, mintUniqueXTag } = require(resolve("packages/knowledge/oh-story/shared/scripts/x-tag.js"));
const jsonSchema = require(resolve("packages/knowledge/oh-story/shared/scripts/json-schema.js"));
const { validate } = jsonSchema;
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

  it("keeps one x-tag identity across schemas and scripts", () => {
    assert.equal(XTAG_PATTERN, "^[0-9a-f]{16}$");
    for (const [id, schema] of schemas) {
      for (const [name, def] of Object.entries(schema.$defs ?? {})) {
        if (name.startsWith("XTag")) assert.equal(def.pattern, XTAG_PATTERN, id + ' ' + name);
      }
    }
    assert.equal(
      schemas.get("oh-story/chronicle/v1").$defs["Chronicle.Entry"].properties.concept_id.$ref,
      "oh-story/core/v1#/$defs/XTagId",
    );
    assert.equal(isXTagId("0123456789abcdef"), true);
    assert.equal(isXTagId("0123456789ABCDEF"), false);
    assert.equal(isXTagId("fedcba98"), false);
  });

  it("mints a stable x-tag from a key path and slug", () => {
    const first = mintXTag("factions.id", "kendo");
    assert.equal(first, mintXTag("factions.id", "kendo"));
    assert.equal(isXTagId(first), true);
    assert.notEqual(first, mintXTag("places.id", "kendo"));
    assert.notEqual(first, mintXTag("factions.id", "literature"));
    assert.equal(mintUniqueXTag("factions.id", "kendo", new Set([first])), mintXTag("factions.id", "kendo#2"));
    assert.notEqual(mintUniqueXTag("factions.id", "kendo", new Set([first])), first);
  });

  it("types every x-tag reference as XTagId", () => {
    const allowed = new Set(["oh-story/story-concept-input/v1 $.properties.args.properties.concept"]); // 路徑或 x-tag id 的聯合
    const findings = [];
    const visit = (node, id, path) => {
      if (Array.isArray(node)) {
        node.forEach((item, index) => visit(item, id, path + "[" + index + "]"));
        return;
      }
      if (!node || typeof node !== "object") return;
      for (const [key, child] of Object.entries(node)) {
        if (key === "properties" && child && typeof child === "object") {
          for (const [name, prop] of Object.entries(child)) {
            if (prop && typeof prop.description === "string" && /x-tag/.test(prop.description)) {
              const ref = typeof prop.$ref === "string" ? prop.$ref.split("/").pop() : (typeof prop.items?.$ref === "string" ? prop.items.$ref.split("/").pop() : "");
              if (!/XTagId$/.test(ref) && !allowed.has(id + " " + path + ".properties." + name)) {
                findings.push(id + " " + path + ".properties." + name + " ref=" + (prop.$ref || prop.type));
              }
            }
          }
        }
        visit(child, id, path + "." + key);
      }
    };
    for (const [id, schema] of schemas) visit(schema, id, "$");
    assert.deepEqual(findings, []);
  });

  it("shares one Settings.LogEntry definition", () => {
    for (const id of ["oh-story/settings-log/v1"]) {
      const schema = schemas.get(id);
      assert.match(JSON.stringify(schema), /oh-story\/module\/tracking\/v1#\/\$defs\/Settings\.LogEntry/);
      assert.equal(schema.$defs?.["Settings.LogEntry"], undefined);
    }
  });

  it("checks the settings log entry id by shape, not by prose", () => {
    // 形狀不能只寫在 description 裡：id 要有可檢查的 pattern。
    const core = schemas.get("oh-story/core/v1");
    const tracking = schemas.get("oh-story/module/tracking/v1");
    const entryDef = tracking.$defs["Settings.LogEntry"];
    assert.equal(entryDef.properties.id.$ref, "oh-story/core/v1#/$defs/SettingsLogId");
    assert.equal(core.$defs.SettingsLogId.type, "string");
    assert.equal(core.$defs.SettingsLogId.pattern, "^sc-[0-9a-f]{16}$");

    const refs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": core };
    const check = (id) => validate(entryDef, { id, date: "2026-01-02", why: "雨季來臨", effect: "河階地改期", source: null }, core, "$", refs);
    assert.deepEqual(check("sc-0123456789abcdef"), []);
    for (const bad of ["sc-XYZ", "abc", "sc-0123456789ABCDEF", "sc-0123456789abcde", "sc-0123456789abcdef0", "0123456789abcdef"]) {
      const errors = check(bad);
      assert.equal(errors.length, 1, bad);
      assert.match(errors[0], /\.id/, bad);
    }
  });


  it("keeps the ledger and its projection on the same Position field names", () => {
    const context = schemas.get("oh-story/tracking-context/v1").$defs["TrackingContext.Position"];
    const state = schemas.get("oh-story/tracking-checkpoint/v1").$defs["TrackingState.Position"];
    assert.deepEqual(Object.keys(context.properties).sort(), Object.keys(state.properties).sort());
    // The ledger requires the chapter anchor; the projection may omit it, so they stay separate defs.
    assert.deepEqual(state.required, ["volume_start_chapter"]);
    assert.equal(context.required, undefined);
  });
});

describe("shared skill envelope", () => {
  const schemas = uniqueSchemas();

  it("never declares a kind without a schema_version", () => {
    for (const [id, schema] of schemas) {
      const props = schema.properties ?? {};
      if (!("kind" in props)) continue;
      assert.ok("schema_version" in props, `${id} 有 kind 卻缺 schema_version`);
    }
  });

  it("uses run_status, never status, in every skill output", () => {
    for (const [id, schema] of schemas) {
      if (!id.includes("-output/v1")) continue;
      const props = schema.properties ?? {};
      if (Object.keys(props).length === 0) continue;
      assert.ok(!("status" in props), `${id} 仍在用 status`);
      assert.ok("run_status" in props, `${id} 缺 run_status`);
    }
  });

  it("keeps the tracking address envelope aligned", () => {
    const foreshadow = schemas.get("oh-story/tracking-foreshadow/v1");
    assert.ok(foreshadow, "tracking-foreshadow schema is missing");
    assert.deepEqual(Object.keys(foreshadow.properties).sort(), ["id", "kind", "schema_version", "sections"]);
  });
});

describe("field glossary", () => {
  it("keeps one reviewed entry per full JSON key path, in four-layer order", () => {
    const schemas = uniqueSchemas();
    const used = new Set();
    const visit = (node, pointer, $id) => {
      if (Array.isArray(node)) { node.forEach((v, i) => visit(v, pointer + "[" + i + "]", $id)); return; }
      if (node === null || typeof node !== "object") return;
      for (const [key, child] of Object.entries(node.properties ?? {})) {
        used.add($id + "#" + pointer + "/properties/" + key);
        visit(child, pointer + "/properties/" + key, $id);
      }
      for (const [name, def] of Object.entries(node.$defs ?? {})) visit(def, "/$defs/" + name, $id);
      for (const branch of ["allOf", "anyOf", "oneOf", "items"]) {
        if (node[branch]) visit(node[branch], pointer + "/" + branch, $id);
      }
    };
    for (const [$id, schema] of schemas) visit(schema, "", $id);
    const glossary = JSON.parse(readFileSync(resolve("packages/knowledge/oh-story/shared/references/data/field-glossary.json"), "utf8"));
    assert.equal(glossary.schemaVersion, 3);
    assert.deepEqual(glossary.layer_order, ["identity", "dramaturgy", "r18", "ck3_shape"]);
    assert.deepEqual(glossary.domain_order, ["fiction", "narrative", "simulation", "intimacy", "tracking", "review", "shared", "protocol"]);
    assert.deepEqual(glossary.realism_order, [
      "identity", "physical_continuity", "social_power", "asymmetric_information",
      "embodied_consent", "dramatic_causality", "simulated_disposition", "auditability", "protocol",
    ]);
    const entries = Object.entries(glossary.fields ?? {});
    const stale = entries.map(([key]) => key).filter((key) => !used.has(key)).sort();
    const missing = [...used].filter((key) => !(key in (glossary.fields ?? {}))).sort();
    assert.deepEqual(stale, [], "glossary 有 schema 不再使用的完整鍵路徑");
    assert.deepEqual(missing, [], "glossary 少了 schema 使用的完整鍵路徑");
    const order = glossary.layer_order;
    let lastRank = -1;
    for (const [, entry] of entries) {
      const rank = order.indexOf(entry.layer);
      assert.ok(rank >= 0, "未知層級 " + entry.layer);
      assert.ok(rank >= lastRank, "glossary 條目未按身分 → 戲劇 → R-18 → CK3 形狀排序");
      assert.equal(typeof entry.zh, "string");
      assert.ok(entry.zh.length > 0);
      lastRank = rank;
    }
  });
});

describe("character reference type", () => {
  const schemas = uniqueSchemas();
  const coreRefs = { ...jsonSchema.loadSchemaDirectory(resolve("packages/knowledge/oh-story/shared/references/data")), "oh-story/core/v1": schemas.get("oh-story/core/v1") };
  const CHARACTER_REF = "oh-story/core/v1#/$defs/CharacterRef";
  const GENERAL_REF = "oh-story/core/v1#/$defs/Ref";
  const OK_REFS = ["character:aya", "character:lin-wan", "character:江晨", "character:Upper", "character:aya-2"];
  const BAD_REFS = ["character:", "character:Bad Slug", "place:aya", "aya", "Character:aya"];

  it("defines CharacterRef in core as a checkable pattern", () => {
    const core = schemas.get("oh-story/core/v1");
    assert.equal(core.$defs.CharacterRef.type, "string");
    assert.equal(core.$defs.CharacterRef.pattern, "^character:[^\\s/\\\\]+$");
    // 泛用的 Ref 沒有跟著變嚴：它仍然接受任何 <kind>:<id>。
    assert.equal(core.$defs.Ref.pattern, "^[a-z][a-z0-9-]*(\\.[a-z0-9-]+)*:[^\\s/\\\\]+$");
  });

  it("types every character-only field as CharacterRef, and nothing else", () => {
    const roleFields = [
      ["oh-story/chapter-cuts/v1", (s) => s.$defs["ChapterCut"].properties.cast.items],
      ["oh-story/storyboard/v1", (s) => s.$defs["Storyboard.Scene"].properties.present_ids.items],
      ["oh-story/storyboard/v1", (s) => s.$defs["Storyboard.Scene"].properties.viewpoint_id],
      ["oh-story/sequence/v1", (s) => s.$defs["Sequence.Scene"].properties.viewpoint_id],
      ["oh-story/scene-plan/v1", (s) => s.$defs["ScenePlan.Scene"].properties.viewpoint_id],
    ];
    // 這些欄位的描述都寫了「人物／視點人物」，型別必須真的把關，而不是靠文字說明。
    for (const [id, pick] of roleFields) {
      const schema = schemas.get(id);
      const field = pick(schema);
      assert.equal(field.$ref, CHARACTER_REF, id);
      for (const good of OK_REFS) assert.deepEqual(validate(field, good, schema, "$", coreRefs), [], id + " " + good);
      for (const bad of BAD_REFS) assert.ok(validate(field, bad, schema, "$", coreRefs).length > 0, id + " " + bad);
    }

    const generalFields = [
      ["oh-story/sequence/v1", (s) => s.$defs["Sequence.Scene"].properties.snapshot_query.properties.subjects.items],
      ["oh-story/sequence/v1", (s) => s.properties.plot_event_ref],
    ];
    for (const [id, pick] of generalFields) assert.equal(pick(schemas.get(id)).$ref, GENERAL_REF, id);
  });
});
