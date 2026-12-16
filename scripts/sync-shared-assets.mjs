#!/usr/bin/env node
/* global process */
/**
 * Keep the per-skill copies of shared scripts byte-identical to one source.
 *
 * Skills deploy independently, so runtime code cannot live in one shared
 * folder. The source of truth is packages/knowledge/oh-story/shared/; every
 * consumer skill carries a copy. This script is the only writer of those
 * copies.
 *
 * Usage:
 *   node scripts/sync-shared-assets.mjs            # dry run, print the plan
 *   node scripts/sync-shared-assets.mjs --check    # exit 1 on drift or orphan
 *   node scripts/sync-shared-assets.mjs --apply    # copy source over consumers
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

// OH_STORY_SYNC_ROOT is a test seam; production always resolves the repo root.
const root = resolve(process.env.OH_STORY_SYNC_ROOT ?? join(import.meta.dirname, ".."));
const sharedRoot = join(root, "packages", "knowledge", "oh-story", "shared");
const skillsRoot = join(root, "packages", "knowledge", "oh-story", "skills");
const manifestPath = join(sharedRoot, "manifest.json");

const args = new Set(process.argv.slice(2));
if (args.has("--apply") && args.has("--check")) {
  process.stderr.write("choose either --check or --apply\n");
  process.exit(2);
}
const apply = args.has("--apply");
const check = args.has("--check");

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.assets)) {
  process.stderr.write("unsupported shared manifest: " + manifestPath + "\n");
  process.exit(2);
}

const findings = [];
const planned = [];

for (const asset of manifest.assets) {
  const source = join(sharedRoot, asset.file);
  if (!existsSync(source)) {
    findings.push({ kind: "missing-source", file: asset.file });
    continue;
  }
  const sourceBytes = readFileSync(source);
  const consumers = new Set(asset.consumers);
  for (const consumer of consumers) {
    const target = join(skillsRoot, consumer, asset.file);
    if (!existsSync(target)) {
      findings.push({ kind: "missing-copy", file: asset.file, consumer });
      planned.push({ source, target });
      continue;
    }
    if (!sourceBytes.equals(readFileSync(target))) {
      findings.push({ kind: "drift", file: asset.file, consumer });
      planned.push({ source, target });
    }
  }
  // A copy that exists but is not declared would escape the source of truth.
  const scriptDir = dirname(asset.file);
  const name = basename(asset.file);
  for (const skill of readdirSync(skillsRoot, { withFileTypes: true })) {
    if (!skill.isDirectory()) continue;
    const copy = join(skillsRoot, skill.name, scriptDir, name);
    if (existsSync(copy) && !consumers.has(skill.name)) {
      findings.push({ kind: "orphan-copy", file: asset.file, consumer: skill.name });
    }
  }
}

for (const finding of findings) {
  process.stdout.write([finding.kind, finding.file, finding.consumer ?? ""].join("  ").trimEnd() + "\n");
}

if (apply) {
  for (const { source, target } of planned) {
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
    process.stdout.write("copied  " + target.replace(root + "/", "") + "\n");
  }
}

if (check && findings.length > 0) process.exit(1);
if (!check && !apply) process.stdout.write("dry run: " + planned.length + " copy(ies) planned\n");
