import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { describe, it } from "node:test";

/**
 * The architecture and schema documents carry Mermaid diagrams so a new reader
 * can see the runtime shape and the context map. Mermaid is only checked by the
 * viewer, so a half-written block silently stops rendering. This test keeps the
 * blocks structurally sound: balanced subgraph/alt/loop/end, balanced brackets
 * on every line, and no empty label or dangling arrow.
 */

const DOCUMENTS = ["docs/ARCHITECTURE.md", "docs/reference/schema-contexts.md"].filter(existsSync);

function blocks(text, document) {
  const found = [];
  let current = null;
  for (const [index, line] of text.split("\n").entries()) {
    if (line.trim() === "```mermaid") {
      current = { start: index + 1, lines: [] };
      continue;
    }
    if (current !== null && line.trim() === "```") {
      found.push({ ...current, end: index + 1, document });
      current = null;
      continue;
    }
    if (current !== null) current.lines.push(line);
  }
  assert.ok(found.length > 0, `${document} must contain a mermaid block for this check to mean anything`);
  return found;
}

const isDirective = (line) => /^(flowchart|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|journey)\b/.test(line.trim());
const opensBlock = (line) => /^\s*(subgraph|alt|loop|opt|par|critical|break)\b/.test(line);
const closesBlock = (line) => /^\s*end\b\s*$/u.test(line);

function balanceErrors(lines) {
  const errors = [];
  let depth = 0;
  for (const [offset, line] of lines.entries()) {
    if (opensBlock(line)) depth += 1;
    if (closesBlock(line)) {
      depth -= 1;
      if (depth < 0) errors.push(`line ${String(offset + 1)}: end without an opening block`);
    }
    for (const [open, close] of [["[", "]"], ["(", ")"], ["{", "}"]]) {
      const difference = (line.match(new RegExp(`\\${open}`, "gu")) ?? []).length
        - (line.match(new RegExp(`\\${close}`, "gu")) ?? []).length;
      if (difference !== 0) errors.push(`line ${String(offset + 1)}: unbalanced ${open}${close} — ${line.trim()}`);
    }
    if (/\[\s*\]/u.test(line)) errors.push(`line ${String(offset + 1)}: empty label`);
    if (/-->?\s*$/u.test(line.trim())) errors.push(`line ${String(offset + 1)}: arrow with no target`);
  }
  if (depth !== 0) errors.push(`${String(depth)} block(s) opened without a matching end`);
  return errors;
}

describe("documentation diagrams stay renderable", () => {
  it("documents with diagrams exist", () => {
    assert.ok(DOCUMENTS.length >= 2, "expected the architecture and context documents to carry diagrams");
  });

  for (const document of DOCUMENTS) {
    it(`${document} has structurally sound mermaid blocks`, () => {
      const found = blocks(readFileSync(document, "utf8"), document);
      const problems = found.flatMap((block) => {
        const local = balanceErrors(block.lines);
        if (!block.lines.some(isDirective)) local.push("block has no diagram type on its first line");
        return local.map((problem) => `${document}:${String(block.start)}-${String(block.end)}: ${problem}`);
      });
      assert.deepEqual(problems, [], "a mermaid block in the documentation cannot render");
    });
  }

  it("the runtime diagram keeps every participant the boundary depends on", () => {
    const architecture = readFileSync("docs/ARCHITECTURE.md", "utf8");
    const missing = ["oh_story_role", "oh_story_bundled_reference", "/api/oh-story/*", "replaceIfVersion", "tools/pre-execute"]
      .filter((required) => !architecture.includes(required));
    assert.deepEqual(missing, [], "the runtime description dropped a contribution DSH loads");
  });

  it("the context diagram shows every context exactly once", () => {
    const contextMap = readFileSync("docs/reference/schema-contexts.md", "utf8");
    const declared = new Set(
      [...readFileSync("scripts/schema-modules.json", "utf8").matchAll(/"(fiction|narrative|simulation|intimacy|tracking|review|shared)":\s*\[/gu)].map((match) => match[1])
    );
    const drawn = new Set(
      [...contextMap.matchAll(/^\s+(fiction|narrative|simulation|intimacy|tracking|review|shared)\[/gmu)].map((match) => match[1])
    );
    assert.deepEqual([...drawn].sort(), [...declared].sort(), "the diagram and scripts/schema-modules.json must list the same contexts");
  });

  it("the context diagram labels each node with the modules that context owns", () => {
    const registry = JSON.parse(readFileSync("scripts/schema-modules.json", "utf8"));
    const contextMap = readFileSync("docs/reference/schema-contexts.md", "utf8");
    const drawn = new Map(
      [...contextMap.matchAll(/^\s+([a-z]+)\["[^"]*<br\/>([^"]*)"\]/gmu)]
        .map((match) => [match[1], match[2].split(",").map((item) => item.trim()).filter(Boolean)])
    );
    const drift = Object.entries(registry.contexts ?? {}).flatMap(([context, modules]) => {
      const listed = drawn.get(context);
      if (listed === undefined) return [`${context} is missing from the diagram`];
      if (JSON.stringify([...listed].sort()) !== JSON.stringify([...modules].sort())) {
        return [`${context}: diagram lists ${listed.join(", ")}, registry lists ${modules.join(", ")}`];
      }
      return [];
    });
    assert.deepEqual(drift, [], "the context diagram no longer matches scripts/schema-modules.json");
  });
});
