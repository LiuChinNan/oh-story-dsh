import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * target-registry.md section 七 lists every materialized output path as a
 * literal pattern. The executable authority is targets.js: every kind whose
 * apply resolves to 'file' writes through document() or path(). The path list
 * drifted before (the sequence gap), so this test mirrors the document against
 * the builders: build each file kind's real output path from a minimal layout,
 * then require that section 七 covers it with a directory+filename pattern.
 */

const require = createRequire(import.meta.url);
const scriptsDir = resolve("packages/knowledge/oh-story/skills/story-proposal/scripts");
const { TARGETS } = require(join(scriptsDir, "targets.js"));
const { resolveBookLayout } = require(join(scriptsDir, "layout.js"));
const md = readFileSync(resolve("packages/knowledge/oh-story/skills/story-proposal/references/target-registry.md"), "utf8");

const section = md.slice(md.indexOf("## 七、物化"), md.indexOf("## 八、"));

// Same resolution as resolveTarget(): apply = tracking ? 'tracking' : entry.apply || 'file'.
const fileKinds = Object.entries(TARGETS)
  .filter(([, entry]) => entry.tracking !== true && entry.apply !== "external")
  .map(([kind]) => kind);

// Numeric ids use 3; string ids use realistic slugs. plot-event ids are <卷號>/<slot>.
const SAMPLE_IDS = {
  "volume-outline": "3",
  "chapter-card": "3",
  "scene-plan": "3",
  chapter: "3",
  "plot-event": "3/evt-1",
  character: "lin-wan",
  faction: "ink-guild",
  world: "hundred-isles",
};

// Doc placeholders: {id} is one path segment, {NN}/{NNN} are digit groups.
function patternSource(literal) {
  return literal
    .split(/\{([A-Za-z]+)\}/u)
    .map((part, index) => index % 2 === 1
      ? (part === "id" ? "[^/]+" : "\\d+")
      : part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("");
}

const docPatterns = [...section.matchAll(/`([^`\s]*\/[^`\s]*\.(?:json|md))`/gu)]
  .map((match) => ({ literal: match[1], source: patternSource(match[1]) }));

describe("target registry section 七 mirrors the write paths", () => {
  it("covers every file kind's real output path with a documented pattern", () => {
    const root = mkdtempSync(join(tmpdir(), "target-registry-paths-"));
    const layout = resolveBookLayout(root);
    const missing = [];
    for (const kind of fileKinds) {
      const entry = TARGETS[kind];
      const build = entry.document ?? entry.path;
      if (build === undefined) {
        missing.push({ kind, built: null, covered: false });
        continue;
      }
      const id = entry.singleton ? undefined : SAMPLE_IDS[kind];
      const relative = layout.rel(build(layout, id));
      const covered = docPatterns.some((pattern) => new RegExp("^" + pattern.source + "$", "u").test(relative));
      if (!covered) missing.push({ kind, built: relative, covered });
    }
    assert.deepEqual(missing, [], "以下 file kind 的輸出路徑沒有出現在 target-registry.md 第七節");
  });

  it("states the document shape with the fields the writers actually write", () => {
    const shapeLine = section.split("\n").find((line) => line.includes("文件形狀"));
    assert.ok(shapeLine !== undefined, "第七節缺少文件形狀條目");
    for (const field of ["schema_version", "kind", "id", "sections"]) {
      assert.ok(shapeLine.includes(field), "文件形狀條目缺少欄位名：" + field);
    }
    // The writers are proposal.js materialize() and proposal-accept.js mergeDocument().
    const writers = [
      readFileSync(join(scriptsDir, "proposal.js"), "utf8"),
      readFileSync(join(scriptsDir, "proposal-accept.js"), "utf8"),
    ];
    assert.ok(writers.some((source) => source.includes("schema_version: 1, kind, id:")), "寫檔程式沒有寫 schema_version/kind/id");
    assert.ok(writers.some((source) => source.includes("document.sections")), "寫檔程式沒有寫 sections");
    // No writer emits a top-level body field; the doc must not claim one either.
    assert.ok(writers.every((source) => !/^\s*document\.body\b|body:\s/mu.test(source)), "寫檔程式其實沒有 body 欄位");
    assert.ok(!shapeLine.includes("body"), "文件形狀條目列了程式其實不寫的 body 欄位");
  });
});
