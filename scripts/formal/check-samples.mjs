#!/usr/bin/env node
/* global console, process */

// Concrete companion to the TLA+ model in MdJsonConversion.tla.
//
// The model proves the conversion rule over every bounded abstract document. This script
// checks the four files that were actually converted, at full content:
//   1. the original Markdown (read from git history) parses to the same tree as the JSON
//      sibling: same section paths, same key order, same leaf values;
//   2. rendering the JSON tree back to Markdown and reparsing it reproduces the tree
//      (structure round-trip);
//   3. the only metadata differences are the intentional .md -> .json reference updates.
//
// Usage: node scripts/formal/check-samples.mjs

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { classifyMarkdown, parseMarkdown } from "../md-data-to-json.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const bundleRoot = join(repoRoot, "packages/knowledge/oh-story");
function walkMarkdown(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walkMarkdown(join(dir, entry.name)) : entry.name.endsWith(".md") ? [join(dir, entry.name)] : []
  );
}

/** Data catalogs are the Markdown files the classifier still marks as data, computed from the tree. */
const converted = walkMarkdown(bundleRoot).map((file) => {
  const rel = relative(bundleRoot, file).split("\\").join("/");
  return { path: rel, jsonPath: rel.replace(/\.md$/u, ".json"), ...classifyMarkdown(rel, parseMarkdown(readFileSync(file, "utf8"))) };
}).filter((entry) => entry.classification === "data");

function git(args) {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** Newest committed version of a path, also after the conversion is committed and the .md deleted. */
function originalMarkdown(relPath) {
  const fullPath = `packages/knowledge/oh-story/${relPath}`;
  try {
    return git(["show", `HEAD:${fullPath}`]);
  } catch {
    // Deleted in a later commit: take the newest commit that still contains the file.
  }
  const commits = git(["rev-list", "--all", "--", fullPath]).trim().split("\n").filter(Boolean);
  for (const commit of commits) {
    try {
      return git(["show", `${commit}:${fullPath}`]);
    } catch {
      // The path is absent in this commit; try the next older one.
    }
  }
  throw new Error(`no committed version of ${fullPath}`);
}

function compare(left, right, path, differences) {
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right)) {
      differences.push(`${path}: array vs non-array`);
      return;
    }
    if (left.length !== right.length) {
      differences.push(`${path}: array length ${left.length} vs ${right.length}`);
      return;
    }
    left.forEach((value, index) => compare(value, right[index], `${path}[${index}]`, differences));
    return;
  }
  if (left !== null && right !== null && typeof left === "object" && typeof right === "object") {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (JSON.stringify(leftKeys) !== JSON.stringify(rightKeys)) {
      differences.push(`${path}: key order/content ${JSON.stringify(leftKeys)} vs ${JSON.stringify(rightKeys)}`);
      return;
    }
    for (const key of leftKeys) compare(left[key], right[key], `${path}.${key}`, differences);
    return;
  }
  if (left !== right) differences.push(`${path}: ${JSON.stringify(left)} vs ${JSON.stringify(right)}`);
}

function renderNode(node, depth, lines) {
  for (const [key, value] of Object.entries(node)) {
    if (key === "md_meta") continue;
    if (key === "md_text") {
      for (const text of value) lines.push(text, "");
    } else if (key === "md_list") {
      for (const item of value) lines.push(`- ${item}`);
      lines.push("");
    } else if (key === "md_table") {
      const escape = (cell) => String(cell).replace(/\|/gu, "\\|");
      for (const table of value) {
        const header = table.length > 0 ? Object.keys(table[0]) : [];
        if (header.length === 0) continue;
        lines.push(`| ${header.map(escape).join(" | ")} |`);
        lines.push(`| ${header.map(() => "---").join(" | ")} |`);
        for (const row of table) {
          lines.push(`| ${header.map((name) => escape(row[name] === undefined ? "" : row[name])).join(" | ")} |`);
        }
        lines.push("");
      }
    } else if (key === "md_code") {
      for (const block of value) lines.push("```" + block.lang, block.text, "```", "");
    } else if (Array.isArray(value)) {
      lines.push(`${key}：${value.join("、")}`, "");
    } else if (value !== null && typeof value === "object") {
      lines.push(`${"#".repeat(depth)} ${key}`, "");
      renderNode(value, depth + 1, lines);
    } else {
      lines.push(`${key}：${value}`, "");
    }
  }
}

function renderMarkdown(tree) {
  const lines = [];
  const meta = tree.md_meta;
  if (meta !== undefined) {
    lines.push("---");
    for (const [key, value] of Object.entries(meta)) {
      if (key === "md_lines") for (const line of value) lines.push(line);
      else lines.push(`${key}: ${value}`);
    }
    lines.push("---", "");
  }
  renderNode(tree, 1, lines);
  return `${lines.join("\n")}\n`;
}

function countNodes(node) {
  if (node === null || typeof node !== "object") return 0;
  if (Array.isArray(node)) return node.reduce((sum, value) => sum + countNodes(value), 0);
  let count = 0;
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith("$")) {
      count += countNodes(value);
    } else {
      count += 1;
      count += countNodes(value);
    }
  }
  return count;
}

let failures = 0;
for (const entry of converted) {
  const jsonText = readFileSync(join(bundleRoot, entry.jsonPath), "utf8");
  const jsonTree = JSON.parse(jsonText);
  const mdText = originalMarkdown(entry.path);
  const parsed = parseMarkdown(mdText);
  if (!parsed.ok) {
    console.log(`${entry.path}: FAIL original markdown does not parse: ${parsed.reason}`);
    failures += 1;
    continue;
  }

  // 1. Full-content comparison. md_meta is compared separately because reference updates are
  //    expected there; every other key must match exactly, including key order.
  const mdBody = { ...parsed.tree };
  const jsonBody = { ...jsonTree };
  delete mdBody.md_meta;
  delete jsonBody.md_meta;
  const differences = [];
  compare(mdBody, jsonBody, "body", differences);

  // 2. The intentional metadata edits: a reference value may only gain .json for its .md.
  const metaUpdates = [];
  const metaDiffs = [];
  const mdMeta = parsed.tree.md_meta ?? {};
  const jsonMeta = jsonTree.md_meta ?? {};
  compare(mdMeta, jsonMeta, "md_meta", metaDiffs);
  for (const line of metaDiffs) {
    const match = /^md_meta\.([^:]+): (".*") vs (".*")$/u.exec(line);
    if (match !== null && JSON.parse(match[3]) === JSON.parse(match[2]).replaceAll(".md", ".json")) {
      metaUpdates.push(`${match[1]}: .md -> .json`);
    } else {
      differences.push(line);
    }
  }

  // 3. Structure round-trip: JSON tree -> Markdown -> parse -> same tree.
  const reparsed = parseMarkdown(renderMarkdown(jsonTree));
  const roundTrip = [];
  if (!reparsed.ok) roundTrip.push(`rendered markdown does not parse: ${reparsed.reason}`);
  else compare(jsonTree, reparsed.tree, "roundtrip", roundTrip);

  const ok = differences.length === 0 && roundTrip.length === 0;
  if (!ok) failures += 1;
  console.log(
    `${entry.path}: ${ok ? "OK" : "FAIL"} ${countNodes(jsonBody)} nodes; `
    + `content diff ${differences.length}; meta reference updates ${metaUpdates.length}; round-trip diff ${roundTrip.length}`
  );
  for (const line of [...differences, ...roundTrip]) console.log(`  ${line}`);
  for (const line of metaUpdates) console.log(`  intentional md_meta update: ${line}`);
}

const label = failures === 0 ? `ALL ${converted.length} CONVERTED FILES EQUIVALENT` : `${failures} FILE(S) FAILED`;
console.log(label);
process.exitCode = failures === 0 ? 0 : 1;
