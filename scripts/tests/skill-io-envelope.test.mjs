import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The shared skill I/O envelope (oh-story/skill-io/v1) is the single source of
 * the cross-skill envelope fields. Every standard *-input.schema.json is a thin
 * file: it keeps schema_version, kind and request at the top level (so the
 * schema-consistency envelope checks still see them per file) and pulls the
 * rest via allOf -> InputCommon, closed by unevaluatedProperties: false.
 * Outputs mirror that with OutputCommon. This test pins the composition and
 * names every exception with its reason; the exception list is never empty.
 */

const root = resolve(import.meta.dirname, "..", "..");
const skillsRoot = join(root, "packages", "knowledge", "oh-story", "skills");
const INPUT_REF = "oh-story/skill-io/v1#/$defs/InputCommon";
const OUTPUT_REF = "oh-story/skill-io/v1#/$defs/OutputCommon";

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function load(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

const skillDirs = readdirSync(skillsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

/**
 * Documented exceptions. Each entry names the file and why it stays standalone.
 * The lists below are assertions too: an unexpected file in either group fails.
 */
const INPUT_EXCEPTIONS = new Map([
  // args 在本檔被收窄成有 properties 的物件（concept/world-builder 的專屬參數）。
  // InputCommon 的 args 是寬鬆 object；若改用 allOf 組合，寬鬆分支會使窄化的
  // additionalProperties: false 不再排除未知參數，契約會變寬，所以保留原樣。
  ["story-concept/references/data/story-concept-input.schema.json", "args 在本檔收窄為 closed object，allOf 組合會放寬契約"],
  ["story-world-builder/references/data/story-world-builder-input.schema.json", "args 在本檔收窄為 closed object，allOf 組合會放寬契約"],
  // proposal-input 是提案條目結構（schema_version 2，沒有 kind/request），
  // 由 proposal.js 直接載入；它不是 skill 請求封套，不适用 InputCommon。
  ["story-proposal/references/data/proposal-input.schema.json", "非 skill 請求封套：無 kind/request，是 proposal 條目契约（schema_version 2）"],
]);

const OUTPUT_EXCEPTIONS = new Map([
  // bible-output 只有 $defs（工具回傳的 list/check/index/migrate 形状），
  // 沒有 top-level 封套欄位；由 bible.js 直接載入，不适用 OutputCommon。
  ["story-bible/references/data/bible-output.schema.json", "只有 $defs 的工具回傳形状，無 top-level 封套，不适用 OutputCommon"],
  // story-concept-output 把 artifacts 收窄為 minLength 1。OutputCommon 的
  // artifacts 允許空字串；allOf 組合會放寬契約，所以保留原樣。
  ["story-concept/references/data/story-concept-output.schema.json", "artifacts 在本檔收窄為 minLength 1，allOf 組合會放寬契約"],
  // world-builder-output 與 story-concept-output 同樣把 artifacts 收窄為
  // minLength 1（run_status 與 summary 的描述措辭也不同於標準封套），
  // 與保留原樣的 story-world-builder-input 成對處理。
  ["story-world-builder/references/data/story-world-builder-output.schema.json", "artifacts 在本檔收窄為 minLength 1，allOf 組合會放寬契約；與保留原樣的 world-builder-input 成對"],
]);

function relativeToSkills(file) {
  return file.slice(skillsRoot.length + 1);
}

const inputs = [], outputs = [];
for (const dir of skillDirs) {
  const dataDir = join(skillsRoot, dir, "references", "data");
  if (!existsSync(dataDir)) continue;
  for (const file of walk(dataDir)) {
    if (file.endsWith("-input.schema.json")) inputs.push(file);
    else if (file.endsWith("-output.schema.json")) outputs.push(file);
  }
}
inputs.sort();
outputs.sort();

describe("skill-io envelope", () => {
  it("the shared source exists and its fragments are declared", () => {
    const source = join(root, "packages", "knowledge/oh-story/shared/references/data/skill-io.schema.json");
    assert.ok(existsSync(source), "shared source missing");
    const doc = load(source);
    assert.equal(doc.$id, "oh-story/skill-io/v1");
    for (const name of ["InputCommon", "OutputCommon"]) {
      const fragment = doc.$defs?.[name];
      assert.equal(fragment?.type, "object", `${name} missing`);
      assert.equal(fragment["x-fragment"], true, `${name} must declare x-fragment`);
      for (const [field, prop] of Object.entries(fragment.properties)) {
        assert.equal(typeof prop.description, "string", `${name}.${field} needs a description`);
      }
    }
    assert.ok(doc.$defs.InputCommon.properties.request === undefined, "request stays in thin files");
    assert.ok(doc.$defs.InputCommon.properties.schema_version === undefined);
    assert.ok(doc.$defs.InputCommon.properties.kind === undefined);
    assert.ok(doc.$defs.OutputCommon.properties.schema_version === undefined);
    assert.ok(doc.$defs.OutputCommon.properties.kind === undefined);
  });

  it("every input is thin or a named exception", () => {
    for (const file of inputs) {
      const rel = relativeToSkills(file);
      if (INPUT_EXCEPTIONS.has(rel)) continue;
      const doc = load(file);
      const refs = (doc.allOf ?? []).map((branch) => branch.$ref);
      assert.deepEqual(refs, [INPUT_REF], `${rel} must allOf exactly ${INPUT_REF}`);
      assert.equal(doc.unevaluatedProperties, false, `${rel} must close with unevaluatedProperties: false`);
      assert.ok(doc.properties?.schema_version, `${rel} must keep schema_version at top level`);
      assert.ok(doc.properties?.request, `${rel} must keep request at top level`);
    }
    // the exception list is exact: new or removed exceptions must be re-justified
    const actual = inputs.map(relativeToSkills).filter((rel) => !isThin(load(join(skillsRoot, rel))));
    assert.deepEqual(actual.sort(), [...INPUT_EXCEPTIONS.keys()].sort(), "exception list drifted");
  });

  it("every output is thin or a named exception", () => {
    for (const file of outputs) {
      const rel = relativeToSkills(file);
      if (OUTPUT_EXCEPTIONS.has(rel)) continue;
      const doc = load(file);
      const refs = (doc.allOf ?? []).map((branch) => branch.$ref);
      assert.deepEqual(refs, [OUTPUT_REF], `${rel} must allOf exactly ${OUTPUT_REF}`);
      assert.equal(doc.unevaluatedProperties, false, `${rel} must close with unevaluatedProperties: false`);
      assert.ok(doc.properties?.run_status, `${rel} must keep run_status at top level (shared envelope test reads it per file)`);
      assert.ok(doc.properties?.summary, `${rel} must keep summary at top level`);
    }
    const actual = outputs.map(relativeToSkills).filter((rel) => !isThin(load(join(skillsRoot, rel))));
    assert.deepEqual(actual.sort(), [...OUTPUT_EXCEPTIONS.keys()].sort(), "exception list drifted");
  });

  it("inputs keep their kind const and required envelope", () => {
    for (const file of inputs) {
      const rel = relativeToSkills(file);
      if (INPUT_EXCEPTIONS.has(rel)) continue;
      const doc = load(file);
      const skill = rel.split("/")[0];
      assert.equal(doc.properties.kind.const, `${skill}-input`, rel);
      assert.equal(doc.properties.schema_version.const, 1, rel);
      const required = new Set(doc.required ?? []);
      for (const field of ["schema_version", "kind", "request"]) {
        assert.ok(required.has(field), `${rel} required must include ${field}`);
      }
    }
  });

  it("outputs keep their kind const and required envelope", () => {
    for (const file of outputs) {
      const rel = relativeToSkills(file);
      if (OUTPUT_EXCEPTIONS.has(rel)) continue;
      const doc = load(file);
      const skill = rel.split("/")[0];
      assert.equal(doc.properties.kind.const, `${skill}-output`, rel);
      assert.equal(doc.properties.schema_version.const, 1, rel);
      const required = new Set(doc.required ?? []);
      for (const field of ["schema_version", "kind", "run_status", "summary"]) {
        assert.ok(required.has(field), `${rel} required must include ${field}`);
      }
    }
  });

  it("no schema pairs allOf with top-level additionalProperties:false", () => {
    // additionalProperties:false at top level ignores allOf branches and would
    // cut every field the shared fragment supplies. Closing must use
    // unevaluatedProperties:false instead.
    const findings = [];
    for (const file of walk(skillsRoot).filter((name) => name.endsWith(".schema.json"))) {
      const doc = load(file);
      if (doc.allOf !== undefined && doc.additionalProperties === false) {
        findings.push(file.slice(root.length + 1));
      }
    }
    assert.deepEqual(findings, []);
  });
});

function isThin(doc) {
  return Array.isArray(doc.allOf) && doc.allOf.some((branch) => typeof branch?.$ref === "string" && branch.$ref.startsWith("oh-story/skill-io/v1#/"));
}
