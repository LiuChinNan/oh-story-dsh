#!/usr/bin/env node
/* global process */
/**
 * Generate docs/reference/adult-template.md from the real schemas, so every
 * field description and enum in the doc is the one the validator uses.
 *
 * Usage:
 *   node scripts/build-adult-template-doc.mjs          # write the doc
 *   node scripts/build-adult-template-doc.mjs --check  # exit 1 on drift
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const dataDir = join(root, "packages", "knowledge", "oh-story", "skills", "story-proposal", "references", "data");
const sharedDir = join(root, "packages", "knowledge", "oh-story", "shared", "references", "data");
const output = join(root, "docs", "reference", "adult-template.md");

const SOURCES = [
  { title: "書籍層：premise.sections.adult_profile", file: join(dataDir, "premise.schema.json"), pointer: ["properties", "sections", "properties", "adult_profile"] },
  { title: "角色層：character.sections.adult", file: join(dataDir, "character.schema.json"), pointer: ["properties", "sections", "properties", "adult"] },
  { title: "世界層：world.sections.adult", file: join(dataDir, "world.schema.json"), pointer: ["properties", "sections", "properties", "adult"] },
  { title: "章節層：chapter-card.sections.adult", file: join(dataDir, "chapter-card.schema.json"), pointer: ["properties", "sections", "properties", "adult"] },
  { title: "章節層：chapter-card.beats[].adult", file: join(dataDir, "chapter-card.schema.json"), pointer: ["$defs", "Beat", "properties", "adult"] },
  { title: "動態修飾：core.$defs.FetishEntry", file: join(sharedDir, "core.schema.json"), pointer: ["$defs", "FetishEntry"] },
];

function readSchema(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function at(document, pointer) {
  return pointer.reduce((node, key) => node?.[key], document);
}

function typeOf(node) {
  const parts = [];
  if (node.const !== undefined) parts.push(`const ${JSON.stringify(node.const)}`);
  if (Array.isArray(node.enum)) parts.push(`enum: ${node.enum.join(" | ")}`);
  if (node.type !== undefined) parts.push(Array.isArray(node.type) ? node.type.join(" | ") : node.type);
  if (node.$ref !== undefined) parts.push(`$ref ${node.$ref}`);
  if (node.oneOf !== undefined) parts.push(`oneOf ${node.oneOf.map((item) => item.$ref ?? item.type ?? "?").join(" | ")}`);
  if (node.anyOf !== undefined) parts.push(`anyOf ${node.anyOf.map((item) => item.$ref ?? item.type ?? "?").join(" | ")}`);
  if (node.items !== undefined) parts.push(`items ${typeOf(node.items)}`);
  for (const key of ["minimum", "maximum", "minItems", "maxItems", "minLength", "pattern"]) {
    if (node[key] !== undefined) parts.push(`${key} ${String(node[key])}`);
  }
  return parts.length ? parts.join(", ") : "any";
}

function render(node, document, depth, required, out, showDescription = true) {
  if (node === undefined || depth > 8) return;
  if (node.$ref !== undefined && node.$ref.startsWith("#/")) {
    const target = node.$ref.slice(2).split("/").reduce((value, key) => value?.[key], document);
    out.push(`${"  ".repeat(depth)}- 型別：${node.$ref}${node.description ? `：${node.description}` : ""}`);
    render(target, document, depth + 1, new Set(target?.required ?? []), out);
    return;
  }
  if (showDescription && node.description !== undefined) out.push(`${"  ".repeat(depth)}- 說明：${node.description}`);
  const properties = node.properties;
  if (properties !== undefined) {
    const requiredSet = new Set(node.required ?? required);
    for (const [name, child] of Object.entries(properties)) {
      const flag = requiredSet.has(name) ? "必填" : "選填";
      out.push(`${"  ".repeat(depth)}- \`${name}\`（${flag}）：${typeOf(child)}`);
      render(child, document, depth + 1, new Set(child.required ?? []), out);
    }
  }
  if (node.items !== undefined && node.items.properties !== undefined) {
    out.push(`${"  ".repeat(depth)}- 陣列元素：`);
    render(node.items, document, depth + 1, new Set(node.items.required ?? []), out);
  }
  if (node.additionalProperties !== undefined && typeof node.additionalProperties === "object") {
    out.push(`${"  ".repeat(depth)}- 動態鍵值：${typeOf(node.additionalProperties)}`);
    render(node.additionalProperties, document, depth + 1, new Set(), out);
  }
}

const lines = [
  "# 成人向模板欄位參考",
  "",
  "> 本檔由 `node scripts/build-adult-template-doc.mjs` 從實際 schema 產生；不要手改，`--check` 會抓漂移。",
  "> 成年門檻是硬規則：任何親密場景的參與者都必須是年滿 18 歲的成年虛構角色。",
  "",
];

for (const source of SOURCES) {
  const document = readSchema(source.file);
  const node = at(document, source.pointer);
  const id = source.pointer.length === 0 ? document.$id : document.$id;
  lines.push(`## ${source.title}`, "");
  lines.push(`- Schema：\`${id}\`（\`${source.file.slice(root.length + 1)}\`）`);
  if (source.pointer.length) lines.push(`- 路徑：\`${source.pointer.join(".")}\``);
  if (node?.description !== undefined) lines.push(`- 說明：${node.description}`);
  lines.push("");
  const out = [];
  render(node, document, 0, new Set(node?.required ?? []), out, source.pointer.length === 0);
  lines.push(...out, "");
}

const text = `${lines.join("\n").replace(/\n+$/, "")}\n`;

if (process.argv.includes("--check")) {
  if (!existsSync(output)) {
    process.stderr.write(`missing ${output.slice(root.length + 1)}; run node scripts/build-adult-template-doc.mjs\n`);
    process.exit(1);
  }
  if (readFileSync(output, "utf8") !== text) {
    process.stderr.write(`drift in ${output.slice(root.length + 1)}; run node scripts/build-adult-template-doc.mjs\n`);
    process.exit(1);
  }
  process.stdout.write("adult template doc OK\n");
} else {
  mkdirSync(resolve(output, ".."), { recursive: true });
  writeFileSync(output, text);
  process.stdout.write(`wrote ${output.slice(root.length + 1)} (${lines.length} lines)\n`);
}
