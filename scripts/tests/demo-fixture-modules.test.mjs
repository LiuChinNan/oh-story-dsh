import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";

/**
 * 整合用的 trimmed book fixture：從蟻后的前夜裁剪、以現行 JSON 契約儲存。
 * 它不驗證劇情，只驗證「這是一本各模組都在的最小書」與「裁切沒有超預算」。
 */

const FIXTURE = resolve("scripts/demo-fixtures/story/antqueen-modules");
const LIMIT_BYTES = 150 * 1024;

const REQUIRED = [
  ".story/config.json",
  "outline/volume-01.json",
  "outline/chapter-021.json",
  "outline/sequence-021.json",
  "tracking/_tracking-state.json",
];

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

describe("demo fixture: antqueen-modules", () => {
  it("is a book with every module represented", () => {
    assert.equal(existsSync(FIXTURE), true, "fixture 不存在：" + FIXTURE);
    for (const path of REQUIRED) assert.equal(existsSync(join(FIXTURE, path)), true, path);
    for (const dir of ["settings/characters", "settings/factions", "settings/world", "tracking/personal", "chapters"]) {
      assert.equal(existsSync(join(FIXTURE, dir)), true, dir);
    }
  });

  it("stays inside the trim budget", () => {
    const files = walk(FIXTURE);
    const total = files.reduce((sum, file) => sum + statSync(file).size, 0);
    assert.ok(total <= LIMIT_BYTES, `${total} bytes > ${LIMIT_BYTES}`);
  });

  it("parses every JSON file and keeps the Markdown chapters as prose", () => {
    for (const file of walk(FIXTURE)) {
      if (file.endsWith(".json")) JSON.parse(readFileSync(file, "utf8"));
      if (file.endsWith(".md")) assert.ok(readFileSync(file, "utf8").trim().length > 0, file);
    }
  });

  it("names where it came from and what was cut", () => {
    const readme = readFileSync(join(FIXTURE, "README.md"), "utf8");
    assert.match(readme, /蟻后的前夜/u);
    assert.match(readme, /裁剪|裁切|trim/iu);
  });
});
