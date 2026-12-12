import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseMarkdown } from "../md-data-to-json.mjs";

// A heading that skips a level is attached to its nearest shallower ancestor and keeps its
// original level under md_level, so a document with a jump is parsed instead of rejected and
// nothing about the source heading is lost.

/** Render a parsed tree back to Markdown, restoring each heading's original level. */
function render(tree) {
  const lines = [];
  if (tree.md_meta !== undefined) {
    lines.push("---");
    for (const [key, value] of Object.entries(tree.md_meta)) {
      if (key === "md_lines") for (const line of value) lines.push(line);
      else lines.push(`${key}: ${value}`);
    }
    lines.push("---", "");
  }
  renderNode(tree, 0, lines);
  return `${lines.join("\n")}\n`;
}

function renderNode(node, parentLevel, lines) {
  for (const [key, value] of Object.entries(node)) {
    if (key === "md_meta" || key === "md_level") continue;
    if (key === "md_text") {
      for (const text of value) lines.push(text, "");
      continue;
    }
    if (key === "md_list") {
      for (const item of value) {
        const [first, ...rest] = item.split("\n");
        lines.push(`- ${first}`);
        for (const line of rest) lines.push(`  ${line}`);
      }
      continue;
    }
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const level = Object.prototype.hasOwnProperty.call(value, "md_level") ? value.md_level : parentLevel + 1;
      lines.push(`${"#".repeat(level)} ${key}`, "");
      renderNode(value, level, lines);
      continue;
    }
    lines.push(`${key}：${value}`, "");
  }
}

/** Original level of every heading, reconstructed from md_level or the parent level. */
function originalLevels(node, parentLevel, found) {
  for (const [key, value] of Object.entries(node)) {
    if (key === "md_meta" || key.startsWith("$") || value === null || typeof value !== "object" || Array.isArray(value)) continue;
    const level = Object.prototype.hasOwnProperty.call(value, "md_level") ? value.md_level : parentLevel + 1;
    found.push({ key, level });
    originalLevels(value, level, found);
  }
  return found;
}

describe("heading level jumps", () => {
  it("attaches a jumped heading to the nearest shallower ancestor and records md_level", () => {
    const parsed = parseMarkdown("# A\n\n## B\n\n#### D\n\ntext\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree, { A: { B: { D: { md_level: 4, md_text: ["text"] } } } });
  });

  it("records the original level for a first heading that starts below level 1", () => {
    const parsed = parseMarkdown("## A\n\nbody\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree, { A: { md_level: 2, md_text: ["body"] } });
  });

  it("pops a jumped heading when a shallower sibling follows", () => {
    const parsed = parseMarkdown("## A\n\n#### B\n\n### C\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree, { A: { md_level: 2, B: { md_level: 4 }, C: {} } });
  });

  it("keeps the level hierarchy after a jump instead of flattening it", () => {
    const parsed = parseMarkdown("# A\n\n### C\n\n## B\n\n#### D\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree, { A: { C: { md_level: 3 }, B: { D: { md_level: 4 } } } });
  });

  it("records no md_level when the levels are consecutive", () => {
    const parsed = parseMarkdown("# A\n\n## B\n\n### C\n");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.tree, { A: { B: { C: {} } } });
  });

  it("round-trips a jumped document through the recorded levels", () => {
    const source = [
      "---",
      "title: Test",
      "---",
      "",
      "## A",
      "",
      "body",
      "",
      "#### B",
      "",
      "- item",
      "  continued",
      "",
      "### C",
      "",
      "text",
      ""
    ].join("\n");
    const parsed = parseMarkdown(source);
    assert.equal(parsed.ok, true);
    const reparsed = parseMarkdown(render(parsed.tree));
    assert.equal(reparsed.ok, true);
    assert.deepEqual(reparsed.tree, parsed.tree);
    assert.deepEqual(
      originalLevels(parsed.tree, 0, []),
      [{ key: "A", level: 2 }, { key: "B", level: 4 }, { key: "C", level: 3 }]
    );
  });

  it("still rejects an empty heading", () => {
    const parsed = parseMarkdown("# \n");
    assert.equal(parsed.ok, false);
    assert.match(parsed.reason, /empty heading/u);
  });

  it("still rejects an unclosed code fence", () => {
    const parsed = parseMarkdown("```bash\necho hi\n");
    assert.equal(parsed.ok, false);
    assert.match(parsed.reason, /not closed/u);
  });

  it("still rejects unclosed frontmatter", () => {
    const parsed = parseMarkdown("---\ntitle: Test\n");
    assert.equal(parsed.ok, false);
    assert.match(parsed.reason, /frontmatter/u);
  });
});
