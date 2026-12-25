#!/usr/bin/env node
/* global process */
/**
 * Full-key-path guide-word rules driven solely by field-glossary.json (schemaVersion 3).
 *
 * This repo produces and consumes the whole JSON key set as guide words: every
 * key in a schema, settings or tracking document is a guide word consumed as a
 * complete key:value package by the AI writer; projections reuse the schema's
 * existing JSON paths or keys, Chinese domain words are descriptions only.
 *
 * The glossary's `layer` separates identity/protocol paths from creative guide
 * words (dramaturgy, r18, ck3_shape). L009 keeps guide words optional and open
 * containers open, and permits reviewed enum vocabularies on guide values per
 * the 2026-12-26 producer decision; the lexical layer report is report-only.
 * Exemption: inside a document envelope (declares `kind` + `schema_version`),
 * a required object *container* (e.g. `sections`) is protocol wiring, not a
 * creative guide word, so L009 does not flag it; its contents stay governed.
 *
 * Scope: `diffScope(root, base)` computes which full paths changed since `base`,
 * so L009 protects newly added or edited keys while legacy debt is burned down
 * separately via `--report`.
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const GLOSSARY_PATH = resolve(import.meta.dirname, "..",
  "packages/knowledge/oh-story/shared/references/data/field-glossary.json");

const HARD_KEYWORDS = ["const", "pattern", "minLength", "minItems", "minimum", "maximum"];
const IDENTITY_TAIL = new Set(["id", "ids", "ref", "refs", "slug", "slugs"]);
const IDENTITY_EXACT = new Set(["id", "schema_version", "kind", "md5", "before_md5", "after_md5", "fingerprint", "manifest"]);
const IDENTITY_DEF = /(^|\.)(XTag\w*|Ref|Slug|SettingsLogId|ChapterMark|Identifier|Catalog\.SchemaVersion)$/;

const R18 = new Set([
  "adult", "aftercare", "climax", "consent", "ero", "explicitness", "fetish",
  "intimate", "intimacy", "intensity", "nudity", "orgasm", "prostitution",
  "sensitivity", "sexual", "warnings", "cautions", "taboos", "banned", "r18",
  "explicit", "sex", "public", "arousal", "sensation", "libido", "fertility",
]);

const CK3_SHAPE = new Set([
  "holder", "scope", "trigger", "triggers", "effect", "effects", "condition",
  "conditions", "grant", "grants", "chance", "chanced", "weight", "weights",
  "targets", "scale", "scales", "decision", "decisions", "desire", "desires",
  "succession", "standing", "slot", "slots", "capacity", "cooldown", "range",
  "level", "levels", "attributes", "abilities", "traits", "skills", "trait",
  "skill", "apply", "applied", "override", "rite", "rites", "tenet", "tenets",
]);

export function loadGuideGlossary(path = GLOSSARY_PATH) {
  const glossary = JSON.parse(readFileSync(path, "utf8"));
  if (glossary.schemaVersion !== 3) throw new Error("field-glossary.json must be schemaVersion 3");
  return glossary;
}

export function fullPathOf($id, pointer, key) {
  return $id + "#" + pointer + "/properties/" + key;
}

/** Report-only check that a glossary entry's layer follows the four-layer precedence. */
export function lexicalLayerOf(leaf, defName) {
  const tokens = leaf.split("_");
  const last = tokens[tokens.length - 1];
  if (IDENTITY_EXACT.has(leaf) || IDENTITY_TAIL.has(last) || (defName && IDENTITY_DEF.test(defName))) return "identity";
  if (leaf === "age_min" || tokens.some((t) => R18.has(t))) return "r18";
  if (tokens.some((t) => CK3_SHAPE.has(t))) return "ck3_shape";
  return "dramaturgy";
}

export function layerMismatches(glossary) {
  const out = [];
  for (const [fullPath, entry] of Object.entries(glossary.fields ?? {})) {
    const tail = fullPath.split("#")[1] ?? "";
    const parts = tail.split("/");
    const leaf = parts[parts.length - 1];
    const defIndex = parts.indexOf("$defs");
    const defName = defIndex >= 0 ? parts[defIndex + 1] : undefined;
    const expected = lexicalLayerOf(leaf, defName);
    if (entry.layer !== expected) out.push({ full_path: fullPath, declared: entry.layer, lexical: expected });
  }
  return out;
}

function collectSignatures(node, pointer, out) {
  if (!node || typeof node !== "object" || Array.isArray(node)) return;
  if (node.properties !== undefined && typeof node.properties === "object") {
    out.set(pointer + "#propertyKeys", Object.keys(node.properties).sort().join(","));
    for (const [key, prop] of Object.entries(node.properties)) {
      out.set(pointer + "/properties/" + key, JSON.stringify(prop));
      collectSignatures(prop, pointer + "/properties/" + key, out);
    }
  }
  if (Array.isArray(node.required)) out.set(pointer + "#required", JSON.stringify(node.required));
  if (node.additionalProperties !== undefined) {
    out.set(pointer + "#additionalProperties", JSON.stringify(node.additionalProperties));
  }
  if (node.unevaluatedProperties !== undefined) {
    out.set(pointer + "#unevaluatedProperties", JSON.stringify(node.unevaluatedProperties));
  }
  for (const [name, def] of Object.entries(node.$defs ?? {})) {
    collectSignatures(def, "/$defs/" + name, out);
  }
  for (const branch of ["allOf", "anyOf", "oneOf", "items"]) {
    if (node[branch]) collectSignatures(node[branch], pointer + "/" + branch, out);
  }
}

function git(args) {
  return execFileSync("git", args, { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

/** Full paths touched between `base` and the current tree, across all schema files under `root`. */
export function diffScope(root, base) {
  const scope = new Set();
  const changedFiles = git(["diff", "--name-only", base, "--", root]).split("\n").filter(Boolean);
  for (const file of changedFiles) {
    if (!file.endsWith(".schema.json")) continue;
    let before;
    try {
      before = JSON.parse(git(["show", base + ":" + file]));
    } catch {
      // New schema file: every property in `after` is in scope.
    }
    let after;
    try {
      after = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    const $id = after?.$id ?? before?.$id;
    if (typeof $id !== "string") continue;
    const a = new Map();
    const b = new Map();
    if (before) collectSignatures(before, "", a);
    collectSignatures(after, "", b);
    for (const [key, value] of b) {
      if (a.get(key) === value) continue;
      if (key.endsWith("#required")) {
        for (const name of JSON.parse(value)) scope.add($id + "#" + key.slice(0, -"#required".length) + "/properties/" + name);
      } else if (key.endsWith("#propertyKeys")) {
        const pointer = key.slice(0, -"#propertyKeys".length);
        const beforeKeys = new Set((a.get(key) ?? "").split(",").filter(Boolean));
        for (const name of value.split(",").filter(Boolean)) {
          if (!beforeKeys.has(name)) scope.add($id + "#" + pointer + "/properties/" + name);
        }
        scope.add($id + "#" + pointer);
      } else if (key.endsWith("#additionalProperties") || key.endsWith("#unevaluatedProperties")) {
        scope.add($id + "#" + key.slice(0, key.indexOf("#")));
      } else {
        scope.add($id + "#" + key);
        const cut = key.lastIndexOf("/properties/");
        if (cut > 0) scope.add($id + "#" + key.slice(0, cut));
      }
    }
  }
  return { scope, changedFiles };
}

/** Auto-select a diff base: working tree changes use HEAD, clean tree uses HEAD~1. */
export function defaultDiffBase() {
  const dirty = git(["status", "--porcelain"]).trim().length > 0;
  return dirty ? "HEAD" : "HEAD~1";
}

/**
 * L009 over one schema. When `scope` is provided, only touched full paths are
 * enforced; `debt` collects every violation for the report regardless of scope.
 */
export function guideFindings(schema, file, glossary, scope = null, debt = null) {
  const findings = [];
  const $id = schema.$id;
  if (typeof $id !== "string") return findings;
  const fields = glossary.fields ?? {};

  const scan = (node, pointer, defName) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return;
    if (node.properties !== undefined && typeof node.properties === "object") {
      const entries = Object.entries(node.properties);
      const guideEntries = entries.filter(([key]) => {
        const layer = fields[fullPathOf($id, pointer, key)]?.layer;
        return layer !== undefined && layer !== "identity";
      });
      const pureGuide = entries.length > 0 && guideEntries.length === entries.length;
      const objPath = $id + "#" + pointer;
      if (pureGuide && node.additionalProperties !== true) {
        const item = { file, rule: "L009", path: pointer || "$", message: "pure guide object must declare additionalProperties: true: " + objPath };
        if (scope === null || scope.has(objPath)) findings.push(item);
        if (debt) debt.push(item);
      }
      const required = new Set(node.required ?? []);
      // Document envelope exemption: inside an envelope (declares kind and
      // schema_version), a required *container* property is protocol wiring,
      // not a creative guide word — its contents keep the guide rules. This is
      // what lets every document def keep `sections` in `required` (the
      // established envelope convention) without turning a guide word into a
      // hard validation gate on creative values.
      const envelope = node.properties.kind !== undefined && node.properties.schema_version !== undefined;
      const containerProp = (prop) => prop !== null && typeof prop === "object" && prop.properties !== undefined;
      for (const [key, prop] of guideEntries) {
        const fp = fullPathOf($id, pointer, key);
        const inScope = scope === null || scope.has(fp);
        const add = (message) => {
          const item = { file, rule: "L009", path: (pointer || "$") + ".properties." + key, message: message + ": " + fp };
          if (inScope) findings.push(item);
          if (debt) debt.push(item);
        };
        if (required.has(key) && !(envelope && containerProp(prop))) add("guide path must not be required");
        for (const keyword of HARD_KEYWORDS) {
          if (prop && typeof prop === "object" && prop[keyword] !== undefined) {
            add("guide path must not declare " + keyword);
          }
        }
      }
      for (const [key, prop] of entries) {
        scan(prop, pointer + "/properties/" + key, defName);
      }
    }
    for (const [name, def] of Object.entries(node.$defs ?? {})) {
      scan(def, "/$defs/" + name, name);
    }
    for (const branch of ["allOf", "anyOf", "oneOf", "items"]) {
      if (node[branch]) scan(node[branch], pointer + "/" + branch, defName);
    }
  };
  scan(schema, "", undefined);
  return findings;
}
