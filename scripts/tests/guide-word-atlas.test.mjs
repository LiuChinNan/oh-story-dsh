#!/usr/bin/env node
/**
 * Guide-word atlas contract: domain / persona / realism are derived, never hand-written.
 * Run: node --test scripts/tests/guide-word-atlas.test.mjs
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { resolve } from "node:path";
import {
  DOMAIN_ORDER, KIND_PERSONA, REALISM_ORDER, atlasFindings, buildAtlas, loadAtlasContexts,
} from "../guide-word-atlas.mjs";

const glossaryPath = resolve(import.meta.dirname, "../../packages/knowledge/oh-story/shared/references/data/field-glossary.json");
const glossary = JSON.parse(readFileSync(glossaryPath, "utf8"));
const ctx = loadAtlasContexts();

test("persona-map covers every owned module $defs with one master each", () => {
  const owned = Object.keys(ctx.moduleOfDef);
  const unmapped = owned.filter((def) => !ctx.departmentOfDef[def]);
  assert.deepEqual(unmapped, [], "module $defs 缺少主責部門: " + unmapped.join(", "));
  assert.equal(Object.keys(ctx.departmentOfDef).length, new Set(Object.keys(ctx.departmentOfDef)).size);
});

test("atlas matches deterministic derivation for every full key path", () => {
  assert.equal(glossary.schemaVersion, 3);
  assert.deepEqual(atlasFindings(glossary, ctx), []);
  assert.deepEqual(glossary.domain_order, DOMAIN_ORDER);
  assert.deepEqual(glossary.realism_order, REALISM_ORDER);
  const knownPersonas = new Set([
    ...Object.values(ctx.personaOfDepartment),
    ...Object.values(KIND_PERSONA),
  ]);
  const entries = Object.entries(glossary.fields ?? {});
  assert.ok(entries.length > 1800, "glossary 條數異常偏少");
  for (const [path, entry] of entries) {
    assert.ok(DOMAIN_ORDER.includes(entry.domain), path + " 未知 domain");
    assert.ok(REALISM_ORDER.includes(entry.realism), path + " 未知 realism");
    assert.ok(entry.persona === null || knownPersonas.has(entry.persona),
      path + " 未知 persona: " + entry.persona);
    if (entry.layer === "identity") {
      assert.equal(entry.persona, null, path + " identity 不進部門問題池");
      assert.equal(entry.realism, "identity");
    }
  }
});

test("realism taxonomy explains what and why for every realism class", () => {
  assert.deepEqual(Object.keys(glossary.realism_taxonomy ?? {}).sort(), [...REALISM_ORDER].sort());
  for (const [key, value] of Object.entries(glossary.realism_taxonomy)) {
    assert.equal(typeof value.what, "string");
    assert.ok(value.what.length > 10, key + " what 太短");
    assert.equal(typeof value.why, "string");
    assert.ok(value.why.length > 20, key + " why 太短");
    assert.match(value.what + value.why, /[\u3400-\u9fff]/u, key + " 說明須為中文");
  }
});

test("buildAtlas is deterministic and detects a hand-edited drift", () => {
  const stripped = {
    ...glossary,
    fields: Object.fromEntries(Object.entries(glossary.fields).map(([path, entry]) => {
      const rest = { ...entry };
      delete rest.domain;
      delete rest.persona;
      delete rest.realism;
      return [path, rest];
    })),
  };
  assert.deepEqual(buildAtlas(stripped, ctx), glossary);
  const first = Object.keys(glossary.fields)[0];
  const drifted = JSON.parse(JSON.stringify(glossary));
  drifted.fields[first].persona = drifted.fields[first].persona === null ? "監製" : null;
  assert.ok(atlasFindings(drifted, ctx).some((line) => line.includes(first)));
});
