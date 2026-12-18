import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * target-registry.md is the human mirror of the executable TARGETS and NODES.
 * The spike showed the mirror had drifted: old kind names and a fraction of the
 * section lists. This test keeps the document->schema mapping honest.
 */

const require = createRequire(import.meta.url);
const proposal = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/proposal.js"));
const md = readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/target-registry.md"), "utf8");

const between = (start, end) => md.slice(md.indexOf(start), md.indexOf(end));

const kindsBlock = between("## 二、Target kinds", "## 三、Node 對照");
const docKinds = new Set(
  [...kindsBlock.matchAll(/`([^`]+)`/g)]
    .map((match) => match[1].split(/[:<（(]/u)[0].trim())
    .filter((token) => /^[a-z][a-z0-9.-]*$/u.test(token))
    .filter((token) => token !== "settings" && token !== "outline"),
);

const allKinds = new Set([...proposal.TARGET_KINDS, ...docKinds]);
const docSections = {};
const sectionsBlock = between("## 六、段落與 accepted pool", "## 七、物化");
for (const line of sectionsBlock.split("\n")) {
  const match = /^- `([a-z][a-z0-9.-]*)`：(.*)$/u.exec(line.trim());
  if (match === null || !allKinds.has(match[1])) continue;
  docSections[match[1]] = [...match[2].matchAll(/`([a-z0-9_-]+)`/g)].map((item) => item[1]);
}

const targets = require(resolve("packages/knowledge/oh-story/skills/story-proposal/scripts/targets.js"));

describe("target registry mirrors the executable registry", () => {
  it("lists exactly the target kinds the code knows", () => {
    assert.deepEqual([...docKinds].sort(), [...proposal.TARGET_KINDS].sort());
  });

  it("lists exactly the sections each kind declares", () => {
    const drift = [];
    for (const [kind, sections] of Object.entries(proposal.KIND_SECTIONS)) {
      const documented = docSections[kind] ?? [];
      if (JSON.stringify([...documented].sort()) !== JSON.stringify([...sections].sort())) {
        drift.push({ kind, documented, code: sections });
      }
    }
    assert.deepEqual(drift, []);
  });

  it("names every kind whose accepted value is written somewhere else", () => {
    const elsewhere = Object.entries(targets.TARGETS)
      .filter(([, entry]) => (entry.tracking === true ? "tracking" : entry.apply ?? "file") !== "file")
      .map(([kind]) => kind);
    assert.ok(elsewhere.length >= 6, `expected the executable registry to mark at least 6 kinds as written elsewhere, got ${String(elsewhere.length)}`);
    const materializeBlock = between("## 七、物化", "## 八、JSON 慣例");
    const line = materializeBlock.split("\n").find((candidate) => candidate.trim().startsWith("- 不支援物化："));
    assert.ok(line !== undefined, "target-registry.md must keep the 不支援物化 line");
    const named = [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1]);
    const covered = (kind) => named.some((token) => (token.endsWith(".*") ? kind.startsWith(token.slice(0, -2)) : token === kind));
    const missing = elsewhere.filter((kind) => !covered(kind));
    assert.deepEqual(missing, [], "target-registry.md hides kinds that materialize never writes");
  });
});
