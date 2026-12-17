#!/usr/bin/env node
/* global process */

// Matches Joern string literals from the two CPGs against the keys registered in
// scripts/data-md-keys.json and writes scripts/joern-key-evidence.json.
//
// Joern only understands code. Markdown prose sites stay in the key register (grep-based);
// this file is the separate code evidence: per key, the exact string-literal sites in the
// plugin and scripts, so a key's definition (prose) and its consumers (code) can be compared.
//
// Usage:
//   node scripts/joern-key-evidence.mjs
//   node scripts/joern-key-evidence.mjs --literals <dump.txt> [--literals <dump.txt> ...]
//
// With --literals, the LIT dumps are reused instead of running Joern again. The default
// queries both CPGs in JOERN_CPGS with scripts/formal/key-literals.sc; JOERN_CPGS may be
// overridden with a path-delimited list of CPG files.
//
// Producing the CPGs (once, with Joern installed):
//   joern-parse packages > packages-cpg.bin
//   joern-parse scripts  > scripts-cpg.bin
// The packages CPG is rooted at packages/ (it contains dsh-plugin/... and knowledge/...);
// the scripts CPG is rooted at scripts/. Generated copies under packages/dsh-plugin/lib/
// are build output and are skipped, so every recorded site points at source.

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, delimiter, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { JOERN_CPGS, normalizeHeading } from "./md-data-to-json.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const joern = process.env.JOERN ?? "joern";
const cpgql = join(repoRoot, "scripts", "formal", "key-literals.sc");
const outputPath = join(repoRoot, "scripts", "joern-key-evidence.json");
const cpgFiles = process.env.JOERN_CPGS === undefined ? [...JOERN_CPGS] : process.env.JOERN_CPGS.split(delimiter).filter(Boolean);

export function toRepoPath(file) {
  if (file === "") return "";
  if (file.startsWith("packages/") || file.startsWith("scripts/")) return file;
  // Each CPG is rooted at a source directory: scripts-cpg at scripts/, packages-cpg at
  // packages/ (it contains both dsh-plugin/... and knowledge/...).
  if (file.startsWith("dsh-plugin/") || file.startsWith("knowledge/")) return `packages/${file}`;
  return `scripts/${file}`;
}

/** Joern reports a string literal with its source quotes; the key is the content. */
export function unquote(code) {
  const text = code.trim();
  const quote = text[0];
  if (text.length >= 2 && (quote === "\"" || quote === "'" || quote === "`") && text[text.length - 1] === quote) {
    return text.slice(1, -1).replace(/\\(["'`\\])/gu, "$1");
  }
  return text;
}

export function parseLiterals(text) {
  const literals = [];
  for (const source of text.split("\n")) {
    if (!source.startsWith("LIT\t")) continue;
    const [, file, lineNumber, method, ...rest] = source.split("\t");
    literals.push({ file: toRepoPath(file), line: Number(lineNumber), method, code: rest.join("\t") });
  }
  return literals;
}

function runJoern(cpgFile) {
  return parseLiterals(
    execFileSync(joern, ["--script", cpgql, "--param", `cpgFile=${cpgFile}`], {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024
    })
  );
}

function main() {
  const literals = [];
  for (let index = 2; index < process.argv.length; index += 1) {
    if (process.argv[index] === "--literals") {
      index += 1;
      literals.push(...parseLiterals(readFileSync(resolve(process.argv[index]), "utf8")));
    } else {
      process.stderr.write(`Unknown argument: ${process.argv[index]}\n`);
      process.exitCode = 2;
      return;
    }
  }
  if (literals.length === 0) {
    for (const cpgFile of cpgFiles) literals.push(...runJoern(cpgFile));
  }

  const register = JSON.parse(readFileSync(join(repoRoot, "scripts", "data-md-keys.json"), "utf8"));
  const byRaw = new Map();
  for (const [name, raws] of Object.entries(register.normalization.aliases)) {
    for (const raw of raws) byRaw.set(raw, name);
  }

  const keys = {};
  const seen = new Set();
  for (const literal of literals) {
    // packages/dsh-plugin/lib/ is generated from source; keep evidence on the source tree.
    if (literal.file.startsWith("packages/dsh-plugin/lib/")) continue;
    const value = unquote(literal.code);
    const exact = byRaw.get(value.trim());
    const normalized = exact === undefined ? normalizeHeading(value) : undefined;
    const name = exact ?? (register.normalization.aliases[normalized] === undefined ? undefined : normalized);
    if (name === undefined) continue;
    const match = exact === undefined ? "normalized" : "exact";
    const id = `${name}\t${literal.file}\t${String(literal.line)}\t${value}`;
    if (seen.has(id)) continue;
    seen.add(id);
    (keys[name] ??= []).push({ file: literal.file, line: literal.line, method: literal.method, code: value, match });
  }

  const sortedKeys = {};
  for (const name of Object.keys(keys).sort()) {
    sortedKeys[name] = keys[name].sort((left, right) =>
      left.file.localeCompare(right.file) || left.line - right.line || left.code.localeCompare(right.code)
    );
  }

  const evidence = {
    schemaVersion: 1,
    generatedBy: "scripts/joern-key-evidence.mjs",
    tool: "Joern CPGQL (scripts/formal/key-literals.sc)",
    cpgFiles: cpgFiles.map((file) => basename(file)),
    note:
      "Code evidence only. Joern sees string literals in the CPGs, not Markdown prose; prose sites of a key live in the key register's definitions/references and are read line by line. A match is exact when a literal equals a raw spelling, normalized when it only matches after key normalization.",
    totals: { literals: literals.length, keys: Object.keys(sortedKeys).length, usages: seen.size },
    keys: sortedKeys
  };
  writeFileSync(outputPath, `${JSON.stringify(evidence, null, 2)}\n`);
  process.stdout.write(
    `Joern key evidence: ${String(evidence.totals.literals)} literals, ${String(evidence.totals.keys)} keys, ${String(evidence.totals.usages)} usages -> ${relative(repoRoot, outputPath)}\n`
  );
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
