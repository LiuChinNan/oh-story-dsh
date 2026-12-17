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
});
