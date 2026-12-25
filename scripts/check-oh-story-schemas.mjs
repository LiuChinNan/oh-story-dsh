#!/usr/bin/env node
/* global process */
/**
 * Lint every Oh Story JSON Schema for one naming and shape contract.
 *
 * Rules:
 *   L001 $id is oh-story/<kind>/v1
 *   L002 $defs keys are PascalCase, optionally <Scope>.<Local> where Scope names the owning domain
 *   L003 property keys are snake_case
 *   L004 no bare generic words (data, info, content, value, meta, payload, manager, helper)
 *   L005 an object with properties declares additionalProperties
 *   L006 a schema with a `kind` property requires schema_version and kind
 *   L007 every local $ref resolves
 *   L008 every property has a description
 *   L009 full-key-path guide words stay soft (diff-scoped by --base); inside a
 *       document envelope, a required object container (e.g. `sections`) is
 *       protocol wiring and stays exempt
 *
 * Usage:
 *   node scripts/check-oh-story-schemas.mjs [--json] [--base <rev>] [--report] [--layer-report] [root]
 */

import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { defaultDiffBase, diffScope, guideFindings, layerMismatches, loadGuideGlossary } from "./schema-guide-rules.mjs";

const BANNED = new Set(["data", "info", "content", "value", "meta", "payload", "manager", "helper"]);
const PASCAL = /^[A-Z][A-Za-z0-9]*(\.[A-Z][A-Za-z0-9]*)?$/;
const SNAKE = /^[a-z][a-z0-9_]*$/;
const ID = /^oh-story\/[a-z0-9-]+\/v1$/;
const FRAGMENT_ID = /^oh-story\/module\/[a-z0-9-]+\/v1$/;

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function refs(node, out = []) {
  if (Array.isArray(node)) {
    for (const item of node) refs(item, out);
  } else if (node !== null && typeof node === "object") {
    if (typeof node.$ref === "string") out.push(node.$ref);
    for (const value of Object.values(node)) refs(value, out);
  }
  return out;
}

function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) return false;
  let node = root;
  for (const part of ref.slice(2).split("/")) {
    if (node === null || typeof node !== "object" || !(part in node)) return false;
    node = node[part];
  }
  return true;
}

/** Lint one parsed schema. Returns [{rule, path, message}]. */
export function lintSchema(schema, file = "<schema>", options = {}) {
  const findings = [];
  const add = (rule, path, message) => findings.push({ file, rule, path, message });
  const namingExempt = typeof schema["x-naming-exception"] === "string" && schema["x-naming-exception"].trim() !== "";
  const allowed = schema["x-naming-allow"] ?? {};
  const permits = (rule) => typeof allowed[rule] === "string";

  const fragmentId = schema["x-fragment"] === true && typeof schema.$id === "string" && FRAGMENT_ID.test(schema.$id);
  if (!namingExempt && !fragmentId && (typeof schema.$id !== "string" || !ID.test(schema.$id))) {
    add("L001", "$.$id", "$id must match oh-story/<kind>/v1: " + JSON.stringify(schema.$id));
  }

  if (!namingExempt) {
    for (const key of Object.keys(schema.$defs ?? {})) {
      if (!PASCAL.test(key)) add("L002", "$.$defs." + key, "$defs key must be PascalCase");
    }
  }

  const visit = (node, path, closedByAncestor = false) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, path + "[" + index + "]", closedByAncestor));
      return;
    }
    if (node === null || typeof node !== "object") return;
    if (node.properties !== undefined && typeof node.properties === "object") {
      const closed = node.additionalProperties !== undefined || node.unevaluatedProperties !== undefined
        || node["x-fragment"] === true || closedByAncestor;
      if (!closed) {
        add("L005", path, "object with properties must declare additionalProperties or unevaluatedProperties");
      }
      for (const key of Object.keys(node.properties)) {
        if (!namingExempt && !permits("L003") && !SNAKE.test(key)) add("L003", path + ".properties." + key, "property must be snake_case");
        if (!namingExempt && !permits("L004") && BANNED.has(key)) add("L004", path + ".properties." + key, "generic property name: " + key);
        if (!namingExempt && node.properties[key]?.description === undefined) add("L008", path + ".properties." + key, "property needs a description");
        visit(node.properties[key], path + ".properties." + key);
      }
    }
    if (node.properties?.kind?.const !== undefined && (path === "$" || node.properties?.schema_version !== undefined)) {
      const required = new Set(node.required ?? []);
      if (!required.has("schema_version")) add("L006", path, "kind schema must require schema_version");
      if (!required.has("kind")) add("L006", path, "kind schema must require kind");
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === "properties") continue;
      const isBranch = key === "allOf" || key === "anyOf" || key === "oneOf";
      const closesBranches = isBranch && node.unevaluatedProperties !== undefined;
      visit(value, path + "." + key, closesBranches);
    }
  };
  visit(schema, "$");

  for (const ref of refs(schema)) {
    if (!ref.startsWith("#/")) continue;
    if (!resolveRef(schema, ref)) add("L007", "$", "unresolved $ref: " + ref);
  }
  if (options.glossary) {
    findings.push(...guideFindings(schema, file, options.glossary, options.scope ?? null, options.debt ?? null));
  }
  return findings;
}

export function lintTree(root, options = {}) {
  const base = resolve(root);
  const files = walk(base).filter((file) => file.endsWith(".schema.json")).sort();
  return files.flatMap((file) => {
    const shown = relative(base, file);
    let schema;
    try {
      schema = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      return [{ file: shown, rule: "L000", path: "$", message: "invalid JSON: " + error.message }];
    }
    return lintSchema(schema, shown, options);
  });
}

function main(argv) {
  const json = argv.includes("--json");
  const report = argv.includes("--report");
  const layerReport = argv.includes("--layer-report");
  const baseIndex = argv.indexOf("--base");
  const baseArg = baseIndex >= 0 ? argv[baseIndex + 1] : undefined;
  const rootArg = argv.find((arg) => !arg.startsWith("--") && (baseIndex < 0 || arg !== baseArg));
  const root = rootArg ?? "packages/knowledge/oh-story";
  const glossary = loadGuideGlossary();

  if (report) {
    const debt = [];
    lintTree(root, { glossary, debt });
    const counts = {};
    for (const item of debt) counts[item.rule] = (counts[item.rule] ?? 0) + 1;
    const mismatches = layerMismatches(glossary);
    if (json) {
      process.stdout.write(JSON.stringify({
        schema: "story-guide-debt/v1",
        glossary_entries: Object.keys(glossary.fields ?? {}).length,
        counts,
        layer_mismatch_count: mismatches.length,
        layer_mismatches: mismatches,
        debt,
      }, null, 2) + "\n");
    } else {
      process.stdout.write("guide debt: " + debt.length + " sites, layer mismatches: " + mismatches.length + "\n");
      for (const item of debt) {
        process.stdout.write([item.file, item.rule, item.path, item.message].join("  ") + "\n");
      }
    }
    return 0;
  }

  const base = baseArg ?? defaultDiffBase();
  let scope = null;
  try {
    scope = diffScope(root, base).scope;
  } catch {
    if (baseArg) throw new Error("cannot diff against " + base);
  }
  const findings = scope ? lintTree(root, { glossary, scope }) : lintTree(root);
  const extra = layerReport ? { layer_mismatches: layerMismatches(glossary) } : {};
  if (json) {
    process.stdout.write(JSON.stringify({ schema: "story-schema-lint/v1", base, scoped_paths: scope?.size ?? 0, ok: findings.length === 0, findings, ...extra }, null, 2) + "\n");
  } else if (findings.length === 0) {
    process.stdout.write("schema lint OK (base " + base + ", scoped " + (scope?.size ?? 0) + ")\n");
  } else {
    for (const finding of findings) {
      process.stdout.write([finding.file, finding.rule, finding.path, finding.message].join("  ") + "\n");
    }
  }
  return findings.length === 0 ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  process.exitCode = main(process.argv.slice(2));
}
