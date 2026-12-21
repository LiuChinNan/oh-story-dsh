import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * DATA-CONTRACT §四 names the types that live in core and in each module
 * schema. That inventory drifts the same way the target-registry mirror did: a
 * type moves into a module schema and the document still says "core". This test
 * reads the section, pairs every named type with the schema file its own bullet
 * names, and fails when that file does not define it.
 */

const SHARED = "packages/knowledge/oh-story/shared/references/data";

const section = (() => {
  const md = readFileSync(resolve("docs/DATA-CONTRACT.md"), "utf8");
  const start = md.indexOf("## 四、Core 與 module 的分工");
  const end = md.indexOf("## 五、Kind 家族");
  assert.ok(start !== -1 && end > start, "DATA-CONTRACT §四 must keep its two headings");
  return md.slice(start, end).split("\n");
})();

const defsCache = new Map();
function defsOf(path) {
  if (!defsCache.has(path)) {
    const schema = JSON.parse(readFileSync(resolve(path), "utf8"));
    defsCache.set(path, Object.keys(schema.$defs ?? {}));
  }
  return defsCache.get(path);
}

const TYPE_NAME = /`([A-Z][A-Za-z0-9]*(?:\.[A-Za-z0-9*]+)?)`/gu;
const namesIn = (text) => [...text.matchAll(TYPE_NAME)].map((match) => match[1]);

/** A bullet that assigns its names to one schema file. */
const MODULE_BULLET = /^- `([a-z][a-z.-]*\.schema\.json)`：(.*)$/u;
/** A bullet for a domain schema shipped by the skill that owns the kind. */
const SKIPPED = /只由|完整清單/;

const coreBullet = (line) => /^- [^`]/u.test(line) && line.includes("：") && !SKIPPED.test(line);

const claims = [];
const coreClaims = [];
let inCoreBlock = false;
for (const line of section) {
  if (line.includes("core.schema.json")) inCoreBlock = true;
  const moduleMatch = MODULE_BULLET.exec(line);
  if (moduleMatch !== null) {
    const [, file, rest] = moduleMatch;
    claims.push({ path: `${SHARED}/${file}`, names: namesIn(rest), label: file, text: rest });
    inCoreBlock = false;
    continue;
  }
  const domainMatch = /^- `oh-story\/[a-z-]+\/v1`（`([^)]+\.schema\.json)`）：(.*)$/u.exec(line);
  if (domainMatch !== null) {
    claims.push({ path: `packages/knowledge/oh-story/${domainMatch[1]}`, names: namesIn(domainMatch[2]), label: domainMatch[1], text: domainMatch[2] });
    inCoreBlock = false;
    continue;
  }
  if (inCoreBlock && coreBullet(line)) coreClaims.push(...namesIn(line));
}

/** A bare scope such as `Character.*` must still have at least one real member. */
function defined(path, name) {
  const defs = defsOf(path);
  if (name.endsWith(".*")) {
    const scope = name.slice(0, -2);
    return defs.some((def) => def.startsWith(`${scope}.`));
  }
  return defs.includes(name);
}

describe("DATA-CONTRACT core and module inventory", () => {
  it("names a non-empty core and module inventory", () => {
    assert.ok(coreClaims.length >= 20, `expected the core bullets to name at least 20 defs, got ${String(coreClaims.length)}`);
    const moduleNames = claims.flatMap((claim) => claim.names);
    assert.ok(claims.length >= 10, `expected at least 10 module bullets, got ${String(claims.length)}`);
    assert.ok(moduleNames.length >= 40, `expected the module bullets to name at least 40 defs, got ${String(moduleNames.length)}`);
  });

  it("names only core definitions that core actually has", () => {
    const missing = coreClaims.filter((name) => !defined(`${SHARED}/core.schema.json`, name));
    assert.deepEqual(missing, [], "§四 lists a core type that core.schema.json does not define");
  });

  it("pairs every named type with a schema file that defines it", () => {
    const drift = claims
      .flatMap(({ path, names, label }) => names.filter((name) => !defined(path, name)).map((name) => `${name} is not defined by ${label}`));
    assert.deepEqual(drift, [], "§四 attributes a type to a schema file that does not define it");
  });

  it("does not present a deleted type as still owned", () => {
    const retired = ["Domain.Document", "Story.Document", "Manuscript.Document", "Json.Document", "Target", "HoldingSecret", "HoldingKnowledge"];
    const body = section.filter((line) => !/已刪除|不是 core|不再有|已在 2026-12-17/u.test(line)).join("\n");
    const claimed = namesIn(body).filter((name) => retired.includes(name));
    assert.deepEqual(claimed, [], "§四 still owns a type the schema layer deleted");
  });

  it("names every definition of a bullet that does not say 等", () => {
    const drift = claims
      .filter(({ text }) => !text.includes("等"))
      .flatMap(({ path, names, label }) =>
        defsOf(path)
          .filter((def) => !names.some((name) => (name.endsWith(".*") ? def.startsWith(`${name.slice(0, -2)}.`) : name === def)))
          .map((def) => `${label} defines ${def} but §四 never names it`)
      );
    assert.deepEqual(drift, [], "§四 omits a definition without saying 等");
  });
});
