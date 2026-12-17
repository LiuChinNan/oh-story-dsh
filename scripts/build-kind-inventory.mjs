#!/usr/bin/env node
/* global process */
/**
 * Generate docs/reference/kinds.md from every Oh Story JSON Schema $id.
 *
 * One kind may have several copies (a shared schema is deployed into each
 * consumer skill). The inventory collapses copies of the same kind and shows
 * how many there are, so a second, differently named schema for one kind is
 * visible rather than silently winning.
 *
 * Usage:
 *   node scripts/build-kind-inventory.mjs          # write docs/reference/kinds.md
 *   node scripts/build-kind-inventory.mjs --check  # exit 1 when the file drifts
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const bundle = join(root, "packages", "knowledge", "oh-story");
const output = join(root, "docs", "reference", "kinds.md");
const ID = /^oh-story\/([a-z0-9-]+)\/v1$/;

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const byKind = new Map();
const badIds = [];
for (const file of walk(bundle).filter((name) => name.endsWith(".schema.json")).sort()) {
  let schema;
  try {
    schema = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    badIds.push({ file: relative(bundle, file), reason: "invalid JSON: " + error.message });
    continue;
  }
  if (schema["x-fragment"] === true) continue; // module fragment, not a kind document
  const match = ID.exec(schema.$id ?? "");
  if (!match) {
    badIds.push({ file: relative(bundle, file), reason: "$id 不符 oh-story/<kind>/v1: " + JSON.stringify(schema.$id) });
    continue;
  }
  const kind = match[1];
  if (!byKind.has(kind)) byKind.set(kind, new Map());
  const copies = byKind.get(kind);
  const key = relative(bundle, file);
  copies.set(key, (copies.get(key) ?? 0) + 1);
}

const kinds = [...byKind.keys()].sort();
const lines = [
  "# Kind 清單",
  "",
  "> 本檔由 `node scripts/build-kind-inventory.mjs` 從所有 `*.schema.json` 的 `$id` 產生；不要手改，`--check` 會抓漂移。",
  "> 家族與用途見 `docs/DATA-CONTRACT.md`。",
  "",
  `共 ${kinds.length} 個 kind。`,
  "",
];
for (const kind of kinds) {
  const copies = byKind.get(kind);
  const paths = [...copies.keys()].sort();
  const suffix = paths.length > 1 ? `（${paths.length} 份副本）` : "";
  const detail = paths.length > 3
    ? `\`${paths[0]}\` 等 ${paths.length} 份`
    : paths.map((item) => `\`${item}\``).join("、");
  lines.push(`- \`${kind}\`${suffix}：${detail}`);
}
if (badIds.length) {
  lines.push("", "## $id 不符的 schema", "");
  for (const item of badIds) lines.push(`- \`${item.file}\`：${item.reason}`);
}
const text = lines.join("\n") + "\n";

if (process.argv.includes("--check")) {
  if (!existsSync(output)) {
    process.stderr.write("missing " + relative(root, output) + "; run node scripts/build-kind-inventory.mjs\n");
    process.exit(1);
  }
  if (readFileSync(output, "utf8") !== text) {
    process.stderr.write("drift in " + relative(root, output) + "; run node scripts/build-kind-inventory.mjs\n");
    process.exit(1);
  }
  process.stdout.write("kind inventory OK (" + kinds.length + " kinds)\n");
} else {
  mkdirSync(resolve(output, ".."), { recursive: true });
  writeFileSync(output, text);
  process.stdout.write("wrote " + relative(root, output) + " (" + kinds.length + " kinds)\n");
}
