import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * The docs and READMEs name repo files, scripts, and agent notes by path. Those
 * references rot silently: a note moves from proposed/ to implemented/, a script
 * is renamed, and the document keeps pointing at the old address. This test
 * resolves every path a document cites, in the roots a reader would try, and
 * fails on the ones nothing resolves to.
 */

const KNOWLEDGE = "packages/knowledge/oh-story";

const DOCUMENTS = [
  "README.md",
  "README_EN.md",
  "README_ZH_TW.md",
  "DESIGN.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "AGENTS.md",
  "docs/ARCHITECTURE.md",
  "docs/DATA-CONTRACT.md",
  "docs/VALIDATION.md",
  "docs/RELEASING.md",
  "docs/reference/repo-map.md",
  "docs/reference/schema-contexts.md",
  "docs/reference/kinds.md",
  "docs/reference/adult-template.md",
  "packages/dsh-plugin/README.md"
].filter(existsSync);

/** Roots a reader may reasonably resolve a cited path against. */
function resolutionRoots(document) {
  // A relative Markdown link resolves against the document that contains it.
  const roots = [".", dirname(document), document === "packages/dsh-plugin/README.md" ? "packages/dsh-plugin" : "."];
  if (document !== "packages/dsh-plugin/README.md") {
    roots.push(KNOWLEDGE, `packages/knowledge/oh-story/shared`);
    for (const entry of readdirSync(join(KNOWLEDGE, "skills"))) roots.push(join(KNOWLEDGE, "skills", entry));
  }
  return [...new Set(roots)];
}

/** Backticked paths a document cites; globs, placeholders, and prose are skipped. */
function citedPaths(text) {
  const found = new Set();
  for (const match of text.matchAll(/`([^`\s]+)`/gu)) {
    const token = match[1].replace(/[.,;:!?)]+$/u, "");
    if (!/^(?:\.?\/)?(?:packages|scripts|docs|skills|shared|\.agents|\.ael|\.github)\/[A-Za-z0-9_\-./]+$/u.test(token)) continue;
    if (/[*<>{}$…]/u.test(token) || token.endsWith("/") || token.includes("//")) continue;
    found.add(token.replace(/^\.\//u, ""));
  }
  for (const match of text.matchAll(/\]\((?!https?:\/\/|#)([^)\s]+)\)/gu)) {
    const token = match[1].replace(/^\.\//u, "").replace(/#.*$/u, "");
    // Any relative link target counts, not only ASCII ones: a fixture directory
    // named in Chinese is still a path a reader clicks, and skipping it let a
    // dead README link survive (tracking/context.md under a Chinese book name).
    if (token !== "" && !token.startsWith("/") && !/^[a-z]+:/iu.test(token)) found.add(token);
  }
  return [...found];
}

function resolves(path, roots) {
  return roots.some((root) => existsSync(resolve(root, path)));
}

// `docs/VALIDATION.md` is dated release evidence: it names files that lived in
// upstream or neighbouring checkouts that no longer exist here, so its path
// citations are history, not current claims. Its agent-note links are still checked.
const CURRENT_DOCUMENTS = DOCUMENTS.filter((document) => document !== "docs/VALIDATION.md");

describe("documents cite paths that exist", () => {
  const knowledgeRoot = resolve(KNOWLEDGE);
  assert.ok(existsSync(knowledgeRoot), "the Oh Story knowledge set must exist for this check to mean anything");

  for (const document of CURRENT_DOCUMENTS) {
    it(`${document} cites only existing paths`, () => {
      const roots = resolutionRoots(document);
      const text = readFileSync(document, "utf8");
      const broken = citedPaths(text)
        .filter((path) => !resolves(path, roots))
        .filter((path) => !(document.includes("docs/reference") && path.startsWith("skills/")));
      assert.deepEqual(broken, [], `${document} cites paths that resolve to nothing`);
    });
  }

  it("cites agent notes by their current directory", () => {
    const broken = [];
    for (const document of DOCUMENTS) {
      for (const match of readFileSync(document, "utf8").matchAll(/\.agents\/notes\/[A-Za-z0-9_\-./]+\.md/gu)) {
        if (!existsSync(resolve(match[0]))) broken.push(`${document} → ${match[0]}`);
      }
    }
    assert.deepEqual(broken, [], "a document points at an agent note that has moved or never existed");
  });
});
