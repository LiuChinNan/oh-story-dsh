import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * artifact-layout.md section 九 names, per skill, which scripts are wired to
 * layout.js. The list drifted once (a script was attributed to a skill that
 * never held it), so every named script must exist either in that skill's
 * scripts directory or in shared/scripts.
 */

const md = readFileSync(resolve("packages/knowledge/oh-story/skills/story-long-write/references/artifact-layout.md"), "utf8");
const block = md.slice(md.indexOf("## 九、腳本接線現況"), md.indexOf("文档层："));
const rows = [];
for (const line of block.split("\n")) {
  const match = /^- ([a-z0-9-]+(?:／[a-z0-9-]+)?)：(.+)$/u.exec(line.trim());
  if (match === null) continue;
  for (const skill of match[1].split("／")) {
    for (const script of [...match[2].matchAll(/`([A-Za-z0-9_.-]+\.js)`/gu)].map((item) => item[1])) {
      rows.push([skill, script]);
    }
  }
}

describe("artifact layout names real scripts", () => {
  it("has a non-empty wiring list", () => {
    assert.ok(rows.length > 10);
  });

  it("attributes every script to a directory that holds it", () => {
    const missing = rows.filter(([skill, script]) =>
      !existsSync(join("packages/knowledge/oh-story/skills", skill, "scripts", script))
      && !existsSync(join("packages/knowledge/oh-story/shared/scripts", script)));
    assert.deepEqual(missing, []);
  });
});
