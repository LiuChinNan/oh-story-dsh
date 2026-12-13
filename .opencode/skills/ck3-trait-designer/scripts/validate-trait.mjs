#!/usr/bin/env node
/* global process */
/**
 * Validate one or more draft traits against a throwaway copy of the live
 * story-sim catalog, so nothing is written to the repository.
 *
 * Usage:
 *   node validate-trait.mjs <draft.json> [--keep]
 *
 * draft.json is a trait object, an array of traits, or { "traits": [...] }.
 * Exit codes follow story-sim validate: 0 clean, 1 catalog errors, 2 usage.
 */

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const SIM_RELATIVE = join("packages", "knowledge", "oh-story", "skills", "story-long-write", "scripts", "story-sim.js");
const DATA_RELATIVE = join("packages", "knowledge", "oh-story", "skills", "story-long-write", "references", "data", "story-sim");

function repositoryRoot(from) {
  let current = resolve(from);
  while (true) {
    try {
      readFileSync(join(current, SIM_RELATIVE));
      return current;
    } catch {
      const parent = dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

function draftsOf(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.traits)) return value.traits;
  return [value];
}

const args = process.argv.slice(2);
const keep = args.includes("--keep");
const file = args.find((arg) => !arg.startsWith("--"));
if (!file) {
  process.stderr.write("用法：node validate-trait.mjs <draft.json> [--keep]\n");
  process.exit(2);
}
const root = repositoryRoot(process.cwd());
if (!root) {
  process.stderr.write("找不到 oh-story 專案根目錄（從 " + process.cwd() + " 往上找）\n");
  process.exit(2);
}

let drafts;
try {
  drafts = draftsOf(JSON.parse(readFileSync(file, "utf8")));
} catch (error) {
  process.stderr.write("讀不到草稿：" + error.message + "\n");
  process.exit(2);
}

const work = mkdtempSync(join(tmpdir(), "trait-designer-"));
const dataDir = join(work, "story-sim");
cpSync(join(root, DATA_RELATIVE), dataDir, { recursive: true });
const catalogFile = join(dataDir, "traits.json");
const catalog = JSON.parse(readFileSync(catalogFile, "utf8"));
const existing = new Set(catalog.traits.map((item) => item.id));
for (const draft of drafts) {
  if (!draft || typeof draft.id !== "string") {
    process.stderr.write("每個草稿都必須有字串 id\n");
    process.exit(2);
  }
  if (existing.has(draft.id)) {
    process.stderr.write("id 已存在於 catalog：" + draft.id + "（要改既有特質請直接編輯，不要新增）\n");
    process.exit(1);
  }
  existing.add(draft.id);
  catalog.traits.push(draft);
}
writeFileSync(catalogFile, JSON.stringify(catalog, null, 2) + "\n");

const result = spawnSync(process.execPath, [join(root, SIM_RELATIVE), "validate", "--data", dataDir], {
  encoding: "utf8",
});
process.stdout.write(result.stdout ?? "");
process.stderr.write(result.stderr ?? "");
if (keep) process.stdout.write("暫存目錄保留在 " + work + "\n");
else rmSync(work, { recursive: true, force: true });
process.exit(result.status ?? 1);
